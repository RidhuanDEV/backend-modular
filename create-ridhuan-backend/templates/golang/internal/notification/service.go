package notification

import (
	"context"
	"database/sql"
	"errors"
	// @feature:audit:start
	"github.com/RidhuanDEV/golang-backend/internal/audit"
	// @feature:audit:end
	"github.com/RidhuanDEV/golang-backend/internal/config"
	"github.com/RidhuanDEV/golang-backend/internal/db"
	"github.com/RidhuanDEV/golang-backend/internal/db/sqlc"
	"github.com/RidhuanDEV/golang-backend/internal/model"
	"github.com/google/uuid"
	// @feature:email-worker:start
	mail "github.com/wneessen/go-mail"
	"log/slog"
	// @feature:email-worker:end
	"strings"
	"time"
)

type Item struct {
	ID          string     `json:"id" format:"uuid"`
	RecipientID string     `json:"recipientId" format:"uuid"`
	Title       string     `json:"title"`
	Body        string     `json:"body"`
	EmailStatus string     `json:"emailStatus"`
	ReadAt      *time.Time `json:"readAt"`
	CreatedAt   time.Time  `json:"createdAt"`
}
type CreateInput struct {
	RecipientID string `json:"recipientId" format:"uuid"`
	Title       string `json:"title" minLength:"1" maxLength:"160"`
	Body        string `json:"body" minLength:"1" maxLength:"4000"`
	SendEmail   bool   `json:"sendEmail" required:"false"`
}
type Service struct {
	Pool db.Connection
	// @feature:audit:start
	Audit *audit.Writer
	// @feature:audit:end
	SMTP config.Config
}

var ErrRecipient = errors.New("recipient not found")
var ErrItem = errors.New("notification not found")
var ErrInvalid = errors.New("invalid notification")

func project(row sqlc.Notification) Item {
	var read *time.Time
	if row.ReadAt.Valid {
		value := row.ReadAt.Time.UTC()
		read = &value
	}
	return Item{ID: row.ID, RecipientID: row.RecipientID, Title: row.Title, Body: row.Body, EmailStatus: row.EmailStatus, ReadAt: read, CreatedAt: row.CreatedAt.Time.UTC()}
}
func (s *Service) Create(
	ctx context.Context,
	// @feature:audit:start
	policy audit.Policy,
	// @feature:audit:end
	actor *model.Actor,
	input CreateInput,
) (Item, error) {
	if strings.TrimSpace(input.Title) == "" || strings.TrimSpace(input.Body) == "" || len(input.Title) > 160 || len(input.Body) > 4000 || strings.ContainsAny(input.Title, "\r\n\x00") {
		return Item{}, ErrInvalid
	}
	_, err := s.Pool.Queries().FindActiveUserByID(ctx, input.RecipientID)
	if errors.Is(err, sql.ErrNoRows) {
		return Item{}, ErrRecipient
	}
	if err != nil {
		return Item{}, err
	}
	status := "NOT_REQUESTED"
	if input.SendEmail {
		status = "FAILED"
		// @feature:email-worker:start
		if s.SMTP.SMTPEnabled {
			status = "PENDING"
		}
		// @feature:email-worker:end
	}
	run := func(q sqlc.Querier) (Item, error) {
		locked, err := q.LockUser(ctx, input.RecipientID)
		if errors.Is(err, sql.ErrNoRows) || (err == nil && locked.DeletedAt.Valid) {
			return Item{}, ErrRecipient
		}
		if err != nil {
			return Item{}, err
		}
		if err = q.EnsureNotificationCounter(ctx, input.RecipientID); err != nil {
			return Item{}, err
		}
		if err = q.IncrementNotificationCounter(ctx, input.RecipientID); err != nil {
			return Item{}, err
		}
		sequence, err := q.NotificationSequence(ctx, input.RecipientID)
		if err != nil {
			return Item{}, err
		}
		id := uuid.NewString()
		err = q.CreateNotification(ctx, sqlc.CreateNotificationParams{ID: id, RecipientID: input.RecipientID, ActorID: &actor.ID, Title: strings.TrimSpace(input.Title), Body: strings.TrimSpace(input.Body), EmailStatus: status, Sequence: sequence})
		if err != nil {
			return Item{}, err
		}
		// @feature:email-worker:start
		if input.SendEmail && s.SMTP.SMTPEnabled {
			if err = q.EnqueueEmail(ctx, sqlc.EnqueueEmailParams{ID: uuid.NewString(), NotificationID: id, Recipient: locked.Email, Title: strings.TrimSpace(input.Title), Body: strings.TrimSpace(input.Body)}); err != nil {
				return Item{}, err
			}
		}
		// @feature:email-worker:end
		row, err := q.FindNotification(ctx, id)
		if err != nil {
			return Item{}, err
		}
		return project(row), nil
	}
	// @feature:audit:start
	if s.Audit != nil {
		return audit.Mutate(ctx, s.Audit, policy, actor, "CREATE", func(q sqlc.Querier) (Item, audit.Change, error) {
			value, err := run(q)
			if err != nil {
				return Item{}, audit.Change{}, err
			}
			change, err := audit.Capture(value.ID, (*Item)(nil), &value)
			return value, change, err
		})
	}
	// @feature:audit:end
	var value Item
	if err = s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
		var txErr error
		value, txErr = run(q)
		return txErr
	}); err != nil {
		return Item{}, err
	}
	return value, nil
}

// @feature:email-worker:start
func nonProdRecipientAllowed(cfg config.Config, recipient string) bool {
	switch strings.ToLower(strings.TrimSpace(cfg.SMTPHost)) {
	case "localhost", "127.0.0.1", "::1", "mailhog", "mailpit", "mailcatcher":
		return true
	}
	normalized := strings.ToLower(strings.TrimSpace(recipient))
	_, domain, ok := strings.Cut(normalized, "@")
	if ok {
		switch domain {
		case "example.com", "example.org", "example.net":
			return true
		}
		for _, suffix := range []string{".test", ".example", ".invalid", ".localhost"} {
			if strings.HasSuffix(domain, suffix) {
				return true
			}
		}
	}
	for _, raw := range strings.Split(cfg.SMTPAllowlist, ",") {
		entry := strings.ToLower(strings.TrimSpace(raw))
		if entry == "" {
			continue
		}
		if strings.HasPrefix(entry, "@") {
			if ok && domain == entry[1:] {
				return true
			}
		} else if normalized == entry {
			return true
		}
	}
	return false
}

func (s *Service) Send(ctx context.Context, to, title, body string) error {
	if strings.ContainsAny(s.SMTP.SMTPFrom, "\r\n\x00") || strings.ContainsAny(to, "\r\n\x00") || strings.ContainsAny(title, "\r\n\x00") {
		return ErrInvalid
	}
	if s.SMTP.Environment != "production" && !nonProdRecipientAllowed(s.SMTP, to) {
		slog.Warn("email suppressed by non-production sink guard")
		return nil
	}
	options := []mail.Option{mail.WithPort(s.SMTP.SMTPPort), mail.WithTimeout(25 * time.Second)}
	if s.SMTP.SMTPSecure {
		options = append(options, mail.WithSSL())
	} else {
		options = append(options, mail.WithTLSPolicy(mail.TLSMandatory))
	}
	if s.SMTP.SMTPUser != "" {
		options = append(options, mail.WithSMTPAuth(mail.SMTPAuthPlain), mail.WithUsername(s.SMTP.SMTPUser), mail.WithPassword(s.SMTP.SMTPPassword))
	}
	client, err := mail.NewClient(s.SMTP.SMTPHost, options...)
	if err != nil {
		return err
	}
	message := mail.NewMsg()
	if err = message.From(s.SMTP.SMTPFrom); err != nil {
		return err
	}
	if err = message.To(to); err != nil {
		return err
	}
	message.Subject(title)
	message.SetBodyString(mail.TypeTextPlain, body)
	bounded, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	return client.DialAndSendWithContext(bounded, message)
}

// @feature:email-worker:end

func (s *Service) List(ctx context.Context, recipient string, unread bool) ([]Item, error) {
	rows, err := s.Pool.Queries().ListOwnNotifications(ctx, sqlc.ListOwnNotificationsParams{RecipientID: recipient, Unread: unread})
	items := make([]Item, 0, len(rows))
	for _, row := range rows {
		items = append(items, project(row))
	}
	return items, err
}
func (s *Service) Read(
	ctx context.Context,
	// @feature:audit:start
	policy audit.Policy,
	// @feature:audit:end
	actor *model.Actor,
	id string,
) (Item, error) {
	run := func(q sqlc.Querier) (Item, Item, error) {
		prior, err := q.LockOwnNotification(ctx, sqlc.LockOwnNotificationParams{ID: id, RecipientID: actor.ID})
		if errors.Is(err, sql.ErrNoRows) {
			return Item{}, Item{}, ErrItem
		}
		if err != nil {
			return Item{}, Item{}, err
		}
		if err = q.ReadNotification(ctx, id); err != nil {
			return Item{}, Item{}, err
		}
		row, err := q.FindNotification(ctx, id)
		if err != nil {
			return Item{}, Item{}, err
		}
		return project(prior), project(row), nil
	}
	// @feature:audit:start
	if s.Audit != nil {
		return audit.Mutate(ctx, s.Audit, policy, actor, "UPDATE", func(q sqlc.Querier) (Item, audit.Change, error) {
			before, value, err := run(q)
			if err != nil {
				return Item{}, audit.Change{}, err
			}
			change, err := audit.Capture(id, &before, &value)
			return value, change, err
		})
	}
	// @feature:audit:end
	var value Item
	if err := s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
		var err error
		_, value, err = run(q)
		return err
	}); err != nil {
		return Item{}, err
	}
	return value, nil
}

// Cursor validates recipient ownership before a stream starts.
func (s *Service) Cursor(ctx context.Context, recipient, id string) (int64, bool, error) {
	if id == "" {
		return 0, false, nil
	}
	if _, err := uuid.Parse(id); err != nil {
		return 0, false, ErrInvalid
	}
	value, err := s.Pool.Queries().NotificationCursor(ctx, sqlc.NotificationCursorParams{ID: id, RecipientID: recipient})
	if errors.Is(err, sql.ErrNoRows) {
		return 0, false, ErrInvalid
	}
	return value, true, err
}
func (s *Service) Page(ctx context.Context, recipient, id string) ([]Item, string, error) {
	sequence, has, err := s.Cursor(ctx, recipient, id)
	if err != nil {
		return nil, "", err
	}
	rows, err := s.Pool.Queries().NotificationPage(ctx, sqlc.NotificationPageParams{RecipientID: recipient, HasCursor: has, Sequence: sequence})
	next := ""
	if len(rows) > 50 {
		next = rows[49].ID
		rows = rows[:50]
	}
	values := make([]Item, 0, len(rows))
	for _, row := range rows {
		values = append(values, project(row))
	}
	return values, next, err
}

type StreamItem struct {
	Item     Item
	Sequence int64
}

func (s *Service) Backlog(ctx context.Context, recipient string, sequence int64, has bool, unreadOnly bool) ([]StreamItem, bool, error) {
	_, err := s.Pool.Queries().FindActiveUserByID(ctx, recipient)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	rows, err := s.Pool.Queries().NotificationBacklog(ctx, sqlc.NotificationBacklogParams{RecipientID: recipient, HasCursor: has, Sequence: sequence, UnreadOnly: unreadOnly})
	values := make([]StreamItem, 0, len(rows))
	for _, row := range rows {
		values = append(values, StreamItem{Item: project(row), Sequence: row.Sequence})
	}
	return values, true, err
}
