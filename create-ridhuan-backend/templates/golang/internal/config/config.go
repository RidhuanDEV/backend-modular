package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type Rate struct {
	WindowMS int64
	Max      int64
}
type PolicyOverride struct {
	Audit     string `json:"audit"`
	RateLimit string `json:"rateLimit"`
	Cache     string `json:"cache"`
}
type Config struct {
	Operations          Operations
	Environment         string
	Port                int
	DatabaseURL         string
	DatabaseProvider    string
	JWTSecret           string
	JWTIssuer           string
	JWTAudience         string
	RefreshIdleDays     int
	RefreshAbsoluteDays int
	CORSOrigins         map[string]struct{}
	RedisURL            string
	RedisNamespace      string
	CacheEnabled        bool
	// AccessCacheTTL bounds stale access if clearing the cache fails after a change.
	AccessCacheTTL time.Duration
	RateStore      string
	Rates          map[string]Rate
	InstanceCount  int
	TrustProxyHops int
	Policies       map[string]PolicyOverride
	UploadEnabled  bool
	DocsDisabled   bool
	// RefreshTransport is body (JSON, default) or cookie (httpOnly refresh cookie).
	RefreshTransport       string
	RefreshCookieName      string
	RefreshCookieSameSite  http.SameSite
	RefreshCookieDomain    string
	RefreshCookieSecure    bool
	UploadStorage          string
	UploadLocalDir         string
	UploadMaxBytes         int64
	UploadAllowedMIME      map[string]struct{}
	UploadOrphanGraceHours int
	S3Endpoint             string
	S3Region               string
	S3Bucket               string
	S3AccessKey            string
	S3SecretKey            string
	S3PathStyle            bool
	OTelEnabled            bool
	OTelServiceName        string
	OTelEndpoint           string
	SMTPEnabled            bool
	SMTPHost               string
	SMTPPort               int
	SMTPSecure             bool
	SMTPUser               string
	SMTPPassword           string
	SMTPFrom               string
	SMTPAllowlist          string
}

var (
	cookieName   = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	cookieDomain = regexp.MustCompile(`^\.?[A-Za-z0-9.-]+$`)
)

func getenv(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok {
		return v
	}
	return fallback
}
func integer(key string, fallback int) (int, error) {
	v, err := strconv.Atoi(getenv(key, strconv.Itoa(fallback)))
	if err != nil {
		return 0, fmt.Errorf("%s: %w", key, err)
	}
	return v, nil
}
func boolean(key string, fallback bool) (bool, error) {
	v := strconv.FormatBool(fallback)
	return strconv.ParseBool(getenv(key, v))
}

func Load() (Config, error) {
	c := Config{
		Environment:       getenv("NODE_ENV", "development"),
		Port:              8080,
		DatabaseURL:       os.Getenv("DATABASE_URL"),
		DatabaseProvider:  getenv("DB_PROVIDER", "postgresql"),
		JWTSecret:         os.Getenv("JWT_SECRET"),
		JWTIssuer:         os.Getenv("JWT_ISSUER"),
		JWTAudience:       os.Getenv("JWT_AUDIENCE"),
		CORSOrigins:       map[string]struct{}{},
		RedisURL:          os.Getenv("REDIS_URL"),
		RedisNamespace:    getenv("REDIS_NAMESPACE", "modular-golang"),
		RateStore:         getenv("RATE_LIMIT_STORE", "memory"),
		Rates:             map[string]Rate{},
		Policies:          map[string]PolicyOverride{},
		UploadStorage:     getenv("UPLOAD_STORAGE", "local"),
		UploadLocalDir:    getenv("UPLOAD_LOCAL_DIR", "./uploads"),
		UploadAllowedMIME: map[string]struct{}{},
		S3Endpoint:        os.Getenv("S3_ENDPOINT"),
		S3Region:          os.Getenv("S3_REGION"),
		S3Bucket:          os.Getenv("S3_BUCKET"),
		S3AccessKey:       os.Getenv("S3_ACCESS_KEY_ID"),
		S3SecretKey:       os.Getenv("S3_SECRET_ACCESS_KEY"),
		OTelServiceName:   getenv("OTEL_SERVICE_NAME", "modular-golang"),
		OTelEndpoint:      getenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://localhost:4318"),
		SMTPHost:          os.Getenv("SMTP_HOST"),
		SMTPUser:          os.Getenv("SMTP_USER"),
		SMTPPassword:      os.Getenv("SMTP_PASSWORD"),
		SMTPFrom:          os.Getenv("SMTP_FROM"),
		SMTPAllowlist:     os.Getenv("SMTP_ALLOWLIST"),
	}
	var err error
	if c.Port, err = integer("PORT", 8080); err != nil {
		return c, err
	}
	if c.SMTPPort, err = integer("SMTP_PORT", 587); err != nil {
		return c, err
	}
	if c.SMTPEnabled, err = boolean("SMTP_ENABLED", false); err != nil {
		return c, fmt.Errorf("SMTP_ENABLED: %w", err)
	}
	if c.SMTPSecure, err = boolean("SMTP_SECURE", false); err != nil {
		return c, fmt.Errorf("SMTP_SECURE: %w", err)
	}
	if c.SMTPEnabled && (c.SMTPHost == "" || c.SMTPFrom == "" || c.SMTPPort < 1 || c.SMTPPort > 65535 || (c.SMTPUser == "") != (c.SMTPPassword == "")) {
		return c, errors.New("SMTP requires host, sender, valid port, and matching username/password")
	}
	if c.SMTPEnabled {
		address, parseErr := mail.ParseAddress(c.SMTPFrom)
		if parseErr != nil || address.Address != c.SMTPFrom {
			return c, errors.New("SMTP_FROM must be a valid email address")
		}
	}
	if c.InstanceCount, err = integer("APP_INSTANCE_COUNT", 1); err != nil {
		return c, err
	}
	if c.TrustProxyHops, err = integer("TRUST_PROXY_HOPS", 0); err != nil {
		return c, err
	}
	if c.RefreshIdleDays, err = integer("REFRESH_TOKEN_IDLE_DAYS", 30); err != nil {
		return c, err
	}
	if c.RefreshAbsoluteDays, err = integer("REFRESH_TOKEN_ABSOLUTE_DAYS", 90); err != nil {
		return c, err
	}
	if c.RefreshIdleDays < 1 || c.RefreshAbsoluteDays > 3650 || c.RefreshAbsoluteDays < c.RefreshIdleDays {
		return c, errors.New("REFRESH_TOKEN_IDLE_DAYS and REFRESH_TOKEN_ABSOLUTE_DAYS must be 1-3650 with absolute >= idle")
	}
	if c.UploadOrphanGraceHours, err = integer("UPLOAD_ORPHAN_GRACE_HOURS", 24); err != nil {
		return c, err
	}
	maxBytes, err := integer("UPLOAD_MAX_BYTES", 10485760)
	if err != nil {
		return c, err
	}
	c.UploadMaxBytes = int64(maxBytes)
	if c.CacheEnabled, err = boolean("CACHE_ENABLED", false); err != nil {
		return c, fmt.Errorf("CACHE_ENABLED: %w", err)
	}
	accessSeconds, err := integer("ACCESS_CACHE_TTL_SECONDS", 60)
	if err != nil {
		return c, err
	}
	if accessSeconds < 1 || accessSeconds > 300 {
		return c, errors.New("ACCESS_CACHE_TTL_SECONDS must be between 1 and 300")
	}
	c.AccessCacheTTL = time.Duration(accessSeconds) * time.Second
	if c.UploadEnabled, err = boolean("UPLOAD_ENABLED", true); err != nil {
		return c, fmt.Errorf("UPLOAD_ENABLED: %w", err)
	}
	// API docs reveal every route and schema; off in production unless explicitly enabled.
	docsEnabled, err := boolean("DOCS_ENABLED", c.Environment != "production")
	if err != nil {
		return c, fmt.Errorf("DOCS_ENABLED: %w", err)
	}
	c.DocsDisabled = !docsEnabled
	c.RefreshTransport = getenv("REFRESH_TOKEN_TRANSPORT", "body")
	if c.RefreshTransport != "body" && c.RefreshTransport != "cookie" {
		return c, errors.New("REFRESH_TOKEN_TRANSPORT must be body or cookie")
	}
	c.RefreshCookieName = getenv("REFRESH_COOKIE_NAME", "refresh_token")
	if !cookieName.MatchString(c.RefreshCookieName) {
		return c, errors.New("REFRESH_COOKIE_NAME must match [A-Za-z0-9_-]{1,64}")
	}
	// lax/strict for same-site frontends (including sibling subdomains); none for cross-site.
	switch getenv("REFRESH_COOKIE_SAMESITE", "lax") {
	case "lax":
		c.RefreshCookieSameSite = http.SameSiteLaxMode
	case "strict":
		c.RefreshCookieSameSite = http.SameSiteStrictMode
	case "none":
		c.RefreshCookieSameSite = http.SameSiteNoneMode
	default:
		return c, errors.New("REFRESH_COOKIE_SAMESITE must be lax, strict or none")
	}
	c.RefreshCookieDomain = os.Getenv("REFRESH_COOKIE_DOMAIN")
	if c.RefreshCookieDomain != "" && !cookieDomain.MatchString(c.RefreshCookieDomain) {
		return c, errors.New("REFRESH_COOKIE_DOMAIN is invalid")
	}
	if c.RefreshCookieSecure, err = boolean("REFRESH_COOKIE_SECURE", true); err != nil {
		return c, fmt.Errorf("REFRESH_COOKIE_SECURE: %w", err)
	}
	if c.RefreshCookieSameSite == http.SameSiteNoneMode && !c.RefreshCookieSecure {
		return c, errors.New("SameSite=None cookies must be Secure")
	}
	if c.Environment == "production" && !c.RefreshCookieSecure {
		return c, errors.New("REFRESH_COOKIE_SECURE must be true in production")
	}
	if c.S3PathStyle, err = boolean("S3_FORCE_PATH_STYLE", true); err != nil {
		return c, fmt.Errorf("S3_FORCE_PATH_STYLE: %w", err)
	}
	if c.OTelEnabled, err = boolean("OTEL_ENABLED", false); err != nil {
		return c, fmt.Errorf("OTEL_ENABLED: %w", err)
	}
	for _, group := range []string{"AUTH", "PUBLIC", "INTERNAL"} {
		window, e := integer("RATE_LIMIT_"+group+"_WINDOW_MS", 900000)
		if e != nil {
			return c, e
		}
		maximum, e := integer("RATE_LIMIT_"+group+"_MAX", map[string]int{"AUTH": 20, "PUBLIC": 100, "INTERNAL": 300}[group])
		if e != nil {
			return c, e
		}
		if window <= 0 || maximum <= 0 {
			return c, fmt.Errorf("rate %s must be positive", group)
		}
		c.Rates[strings.ToLower(group)] = Rate{int64(window), int64(maximum)}
	}
	corsDefault := "http://localhost:5173,http://localhost:3000"
	if c.Environment == "production" {
		corsDefault = ""
	}
	for _, item := range strings.Split(getenv("CORS_ORIGINS", corsDefault), ",") {
		origin := strings.TrimSpace(item)
		if origin == "" {
			continue
		}
		u, e := url.Parse(origin)
		if e != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.String() != origin || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.User != nil {
			return c, fmt.Errorf("invalid CORS origin %q", origin)
		}
		c.CORSOrigins[origin] = struct{}{}
	}
	for _, item := range strings.Split(getenv("UPLOAD_ALLOWED_MIME", "image/png,image/jpeg,application/pdf"), ",") {
		if v := strings.TrimSpace(item); v != "" {
			c.UploadAllowedMIME[v] = struct{}{}
		}
	}
	policyDecoder := json.NewDecoder(strings.NewReader(getenv("ENDPOINT_POLICIES_JSON", "{}")))
	policyDecoder.DisallowUnknownFields()
	if err = policyDecoder.Decode(&c.Policies); err != nil {
		return c, fmt.Errorf("ENDPOINT_POLICIES_JSON: %w", err)
	}
	if c.Policies == nil {
		return c, errors.New("ENDPOINT_POLICIES_JSON must be an object")
	}
	if c.Port < 1 || c.Port > 65535 || c.InstanceCount < 1 || c.TrustProxyHops < 0 || c.UploadMaxBytes < 1 || c.UploadMaxBytes > 104857600 || c.UploadOrphanGraceHours < 1 {
		return c, errors.New("invalid numeric configuration")
	}
	if c.DatabaseURL == "" {
		return c, errors.New("DATABASE_URL is required")
	}
	// @feature:auth:start
	if len(c.JWTSecret) < 32 {
		return c, errors.New("DATABASE_URL and JWT_SECRET (minimum 32 characters) are required")
	}
	if c.Environment == "production" {
		lowerSecret := strings.ToLower(c.JWTSecret)
		for _, marker := range []string{"replace", "change", "secret", "example"} {
			if strings.Contains(lowerSecret, marker) {
				return c, errors.New("JWT_SECRET must be a generated secret in production")
			}
		}
	}
	// @feature:auth:end
	if c.DatabaseProvider != "postgresql" && c.DatabaseProvider != "mysql" {
		return c, errors.New("DB_PROVIDER must be postgresql or mysql")
	}
	parsedDatabase, parseError := url.Parse(c.DatabaseURL)
	if parseError != nil || c.DatabaseProvider == "mysql" && parsedDatabase.Scheme != "mysql" || c.DatabaseProvider == "postgresql" && parsedDatabase.Scheme != "postgresql" && parsedDatabase.Scheme != "postgres" {
		return c, errors.New("DATABASE_URL does not match DB_PROVIDER")
	}
	username := ""
	if parsedDatabase.User != nil {
		username = parsedDatabase.User.Username()
	}
	maximum := 63
	dbMaximum := 63
	if c.DatabaseProvider == "mysql" {
		maximum = 32
		dbMaximum = 64
	}
	identifier := regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	if !identifier.MatchString(username) || len(username) > maximum {
		return c, fmt.Errorf("%s username must be an ASCII SQL identifier (maximum %d characters)", c.DatabaseProvider, maximum)
	}
	databaseName := strings.TrimPrefix(parsedDatabase.Path, "/")
	if !identifier.MatchString(databaseName) || len(databaseName) > dbMaximum {
		return c, fmt.Errorf("%s database must be an ASCII SQL identifier (maximum %d characters)", c.DatabaseProvider, dbMaximum)
	}
	if data, readError := os.ReadFile("backend-template.json"); readError == nil {
		var marker struct {
			DatabaseProvider string `json:"databaseProvider"`
		}
		if json.Unmarshal(data, &marker) != nil || marker.DatabaseProvider != c.DatabaseProvider {
			return c, errors.New("DB_PROVIDER does not match generated project")
		}
	} else if !errors.Is(readError, os.ErrNotExist) {
		return c, readError
	}
	if c.Environment != "development" && c.Environment != "production" && c.Environment != "test" {
		return c, errors.New("NODE_ENV must be development, production, or test")
	}
	if c.Environment == "production" && len(c.CORSOrigins) == 0 {
		return c, errors.New("CORS_ORIGINS is required in production")
	}
	if !regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`).MatchString(c.RedisNamespace) {
		return c, errors.New("invalid REDIS_NAMESPACE")
	}
	if c.RateStore != "memory" && c.RateStore != "redis" {
		return c, errors.New("RATE_LIMIT_STORE must be memory or redis")
	}
	if c.InstanceCount > 1 && c.RateStore == "memory" {
		return c, errors.New("Redis rate store is required for multiple app instances")
	}
	if (c.CacheEnabled || c.RateStore == "redis") && c.RedisURL == "" {
		return c, errors.New("REDIS_URL is required when Redis is enabled")
	}
	if c.UploadStorage != "local" && c.UploadStorage != "s3" {
		return c, errors.New("UPLOAD_STORAGE must be local or s3")
	}
	if c.UploadEnabled && c.UploadStorage == "s3" && (c.S3Region == "" || c.S3Bucket == "" || c.S3AccessKey == "" || c.S3SecretKey == "") {
		return c, errors.New("S3 region, bucket and credentials are required")
	}
	if c.OTelEnabled {
		if !regexp.MustCompile(`^[A-Za-z0-9._-]{1,80}$`).MatchString(c.OTelServiceName) {
			return c, errors.New("Invalid OTEL_SERVICE_NAME")
		}
		u, e := url.Parse(c.OTelEndpoint)
		if e != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Scheme != "http" && u.Scheme != "https") {
			return c, errors.New("OTEL_EXPORTER_OTLP_ENDPOINT must be an HTTP URL when OTel is enabled")
		}
	}
	c.Operations, err = loadOperations()
	if err != nil {
		return c, err
	}
	return c, nil
}
