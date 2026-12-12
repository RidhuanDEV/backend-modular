package ratelimit

import (
	"context"
	"fmt"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/RidhuanDEV/golang-backend/internal/config"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

func fixedLimiters(client *redis.Client, now *time.Time) (*Limiter, *Limiter) {
	first, second := New(client, "test-rate"), New(client, "test-rate")
	clock := func() time.Time { return *now }
	first.now, second.now = clock, clock
	return first, second
}

func TestRedisLimitSharedAcrossInstances(t *testing.T) {
	url := os.Getenv("REDIS_URL")
	if url == "" {
		t.Skip("REDIS_URL is not set")
	}
	options, err := redis.ParseURL(url)
	if err != nil {
		t.Fatal(err)
	}
	client := redis.NewClient(options)
	defer client.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err = client.Ping(ctx).Err(); err != nil {
		t.Fatal(err)
	}
	key := uuid.NewString()
	rate := config.Rate{WindowMS: 60000, Max: 2}
	now := time.UnixMilli(59999)
	first, second := fixedLimiters(client, &now)
	for index, limiter := range []*Limiter{first, second, first} {
		allowed, e := limiter.Allow(ctx, "auth", key, rate)
		if e != nil {
			t.Fatal(e)
		}
		if allowed != (index < 2) {
			t.Fatalf("attempt %d allowed=%t", index, allowed)
		}
	}
}
func TestRedisConcurrentLimitsAndExpiry(t *testing.T) {
	url := os.Getenv("REDIS_URL")
	if url == "" {
		t.Skip("REDIS_URL is not set")
	}
	options, err := redis.ParseURL(url)
	if err != nil {
		t.Fatal(err)
	}
	client := redis.NewClient(options)
	defer client.Close()
	now := time.UnixMilli(59999)
	first, second := fixedLimiters(client, &now)
	key := uuid.NewString()
	rate := config.Rate{WindowMS: 60000, Max: 7}
	var accepted atomic.Int32
	var group sync.WaitGroup
	failures := make(chan error, 30)
	for i := 0; i < 30; i++ {
		group.Add(1)
		go func(i int) {
			defer group.Done()
			limiter := first
			if i%2 == 0 {
				limiter = second
			}
			allowed, err := limiter.Allow(t.Context(), "auth", key, rate)
			if err != nil {
				failures <- err
			} else if allowed {
				accepted.Add(1)
			}
		}(i)
	}
	group.Wait()
	close(failures)
	for err := range failures {
		t.Fatal(err)
	}
	if accepted.Load() != 7 {
		t.Fatal("non-atomic quota", accepted.Load())
	}
	bucket := fmt.Sprintf("test-rate:ratelimit:auth:%s:0", key)
	ttl, err := client.PTTL(t.Context(), bucket).Result()
	if err != nil || ttl <= 0 || ttl > time.Duration(rate.WindowMS)*time.Millisecond {
		t.Fatalf("invalid bucket TTL %v: %v", ttl, err)
	}
	if allowed, err := second.Allow(t.Context(), "auth", key, rate); err != nil || allowed {
		t.Fatal("quota reset before boundary", allowed, err)
	}
	now = now.Add(time.Millisecond)
	if allowed, err := second.Allow(t.Context(), "auth", key, rate); err != nil || !allowed {
		t.Fatal("window did not expire", allowed, err)
	}
}
