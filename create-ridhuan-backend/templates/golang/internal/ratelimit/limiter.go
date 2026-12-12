package ratelimit

import (
	"context"
	"fmt"
	// @feature:otel:start
	"github.com/RidhuanDEV/golang-backend/internal/telemetry"
	// @feature:otel:end
	"sync"
	"time"

	"github.com/RidhuanDEV/golang-backend/internal/config"
	// @feature:redis:start
	"github.com/redis/go-redis/v9"
	// @feature:redis:end
)

type bucket struct {
	Count   int64
	Expires time.Time
}
type Limiter struct {
	// @feature:redis:start
	redis *redis.Client
	// @feature:redis:end
	namespace string
	now       func() time.Time
	mu        sync.Mutex
	memory    map[string]bucket
}

func New(
	// @feature:redis:start
	client *redis.Client,
	// @feature:redis:end
	namespace string,
) *Limiter {
	return &Limiter{
		// @feature:redis:start
		redis: client,
		// @feature:redis:end
		namespace: namespace,
		now:       time.Now,
		memory:    map[string]bucket{},
	}
}

// @feature:redis:start
var fixedWindow = redis.NewScript(`local count=redis.call('INCR', KEYS[1]); if count == 1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return count`)

// @feature:redis:end

func (l *Limiter) Allow(ctx context.Context, group, key string, rate config.Rate) (bool, error) {
	// @feature:otel:start
	ctx, span := telemetry.Start(ctx, "redis")
	defer span.End()
	// @feature:otel:end
	_ = ctx
	window := time.Duration(rate.WindowMS) * time.Millisecond
	windowID := l.now().UnixMilli() / rate.WindowMS
	fullKey := fmt.Sprintf("%s:ratelimit:%s:%s:%d", l.namespace, group, key, windowID)
	// @feature:redis:start
	if l.redis != nil {
		count, err := fixedWindow.Run(ctx, l.redis, []string{fullKey}, rate.WindowMS).Int64()
		if err != nil {
			return false, err
		}
		return count <= rate.Max, nil
	}
	// @feature:redis:end
	l.mu.Lock()
	defer l.mu.Unlock()
	l.prune()
	b := l.memory[fullKey]
	if b.Count == 0 {
		b.Expires = l.now().Add(window)
	}
	b.Count++
	l.memory[fullKey] = b
	return b.Count <= rate.Max, nil
}

const maxMemoryBuckets = 10000

// prune bounds the memory store: drop expired buckets, then arbitrary ones down
// to 90% of the cap, so the O(n) sweep runs once per batch instead of on every
// request. A flood of distinct keys can therefore reset some counters early;
// the shared Redis store is required for production limits anyway.
func (l *Limiter) prune() {
	if len(l.memory) < maxMemoryBuckets {
		return
	}
	now := l.now()
	for k, v := range l.memory {
		if now.After(v.Expires) {
			delete(l.memory, k)
		}
	}
	target := maxMemoryBuckets * 9 / 10
	for k := range l.memory {
		if len(l.memory) <= target {
			break
		}
		delete(l.memory, k)
	}
}
