package cache

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	"golang.org/x/sync/singleflight"
)

const (
	accessReadTimeout  = 200 * time.Millisecond
	accessClearTimeout = time.Second
	accessLoadTimeout  = 5 * time.Second
	accessPause        = time.Second
	accessClearTries   = 3
	// Markers outlive every entry written under an older marker.
	markerGrace = 5 * time.Minute
)

// Access caches access facts until they change. Every entry stores the marker that
// was current before its database read, and Clear replaces the marker. A slow request
// therefore cannot write old access back after an administrator's change. The lifetime
// only matters when Clear cannot reach Redis. A nil client reads the database every time.
type Access[T any] struct {
	client   *redis.Client
	prefix   string
	lifetime time.Duration
	// shared uses one marker for all entries, for changes that can affect any of them.
	shared  bool
	logger  *slog.Logger
	loading singleflight.Group
	paused  atomic.Int64
}

type accessEntry[T any] struct {
	Marker string `json:"marker"`
	Value  *T     `json:"value"`
}

func NewAccess[T any](client *redis.Client, prefix string, lifetime time.Duration, shared bool, logger *slog.Logger) *Access[T] {
	return &Access[T]{client: client, prefix: prefix, lifetime: lifetime, shared: shared, logger: logger}
}

// Get returns the cached value or loads it. Errors from load, including a missing user, are never cached.
func (a *Access[T]) Get(ctx context.Context, id string, load func(context.Context) (T, error)) (T, error) {
	if a.client == nil || time.Now().UnixNano() < a.paused.Load() {
		return load(ctx)
	}
	marker, cached, err := a.read(ctx, id)
	if err != nil {
		if ctx.Err() == nil {
			// Never grant access from a failed read. Skip Redis briefly so an outage adds no delay.
			a.paused.Store(time.Now().Add(accessPause).UnixNano())
			a.logger.Warn("access cache unavailable; using database", "error", err)
		}
		return load(ctx)
	}
	if cached != nil {
		return *cached, nil
	}
	// The marker is part of the key, so nobody joins a read that began before a change.
	// The shared read must survive the first caller's cancellation.
	result := a.loading.DoChan(id+":"+marker, func() (any, error) {
		shared, cancel := context.WithTimeout(context.WithoutCancel(ctx), accessLoadTimeout)
		defer cancel()
		value, err := load(shared)
		if err != nil {
			return nil, err
		}
		a.write(shared, id, marker, value)
		return value, nil
	})
	var zero T
	select {
	case <-ctx.Done():
		return zero, ctx.Err()
	case outcome := <-result:
		if outcome.Err != nil {
			return zero, outcome.Err
		}
		value, ok := outcome.Val.(T)
		if !ok {
			return zero, fmt.Errorf("access cache returned %T", outcome.Val)
		}
		return value, nil
	}
}

// Clear must run after the transaction commits. The change is already saved, so failures are logged, not returned.
func (a *Access[T]) Clear(ctx context.Context, id string) {
	if a.client == nil {
		return
	}
	for attempt := 1; attempt <= accessClearTries; attempt++ {
		// The change stands even if the caller disconnects, so the clear must still happen.
		bounded, cancel := context.WithTimeout(context.WithoutCancel(ctx), accessClearTimeout)
		err := a.client.Set(bounded, a.markerKey(id), uuid.NewString(), a.lifetime+markerGrace).Err()
		cancel()
		if err == nil {
			return
		}
		a.logger.Error("access cache could not be cleared", "attempt", attempt, "staleForAtMost", a.lifetime, "error", err)
	}
}

func (a *Access[T]) read(ctx context.Context, id string) (string, *T, error) {
	bounded, cancel := context.WithTimeout(ctx, accessReadTimeout)
	defer cancel()
	found, err := a.client.MGet(bounded, a.markerKey(id), a.valueKey(id)).Result()
	if err != nil {
		return "", nil, err
	}
	marker, _ := found[0].(string)
	raw, ok := found[1].(string)
	var entry accessEntry[T]
	// A damaged entry is a miss, not an error.
	if !ok || json.Unmarshal([]byte(raw), &entry) != nil || entry.Marker != marker {
		return marker, nil, nil
	}
	return marker, entry.Value, nil
}

func (a *Access[T]) write(ctx context.Context, id, marker string, value T) {
	raw, err := json.Marshal(accessEntry[T]{Marker: marker, Value: &value})
	if err == nil {
		bounded, cancel := context.WithTimeout(ctx, accessReadTimeout)
		defer cancel()
		spread := time.Duration(rand.Int64N(int64(a.lifetime)/10 + 1))
		err = a.client.Set(bounded, a.valueKey(id), raw, a.lifetime-spread).Err()
	}
	if err != nil {
		a.logger.Warn("access cache write failed", "error", err)
	}
}

func (a *Access[T]) markerKey(id string) string {
	if a.shared {
		id = "all"
	}
	return a.prefix + ":marker:" + id
}

func (a *Access[T]) valueKey(id string) string { return a.prefix + ":value:" + id }
