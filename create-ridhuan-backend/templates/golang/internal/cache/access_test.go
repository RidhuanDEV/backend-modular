package cache

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"os"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

func accessPair(t *testing.T, lifetime time.Duration) (*Access[[]string], *Access[[]string]) {
	t.Helper()
	url := os.Getenv("REDIS_URL")
	if url == "" {
		t.Skip("REDIS_URL is not set")
	}
	options, err := redis.ParseURL(url)
	if err != nil {
		t.Fatal(err)
	}
	prefix := "test:" + uuid.NewString()
	build := func() *Access[[]string] {
		client := redis.NewClient(options)
		t.Cleanup(func() { _ = client.Close() })
		return NewAccess[[]string](client, prefix, lifetime, true, slog.New(slog.NewTextHandler(io.Discard, nil)))
	}
	return build(), build()
}

func grants(names ...string) func(context.Context) ([]string, error) {
	return func(context.Context) ([]string, error) { return names, nil }
}

func expectGrants(t *testing.T, a *Access[[]string], load func(context.Context) ([]string, error), want ...string) {
	t.Helper()
	got, err := a.Get(t.Context(), "r1", load)
	if err != nil || !slices.Equal(got, want) {
		t.Fatalf("got %v, %v; want %v", got, err, want)
	}
}

func TestAccessClearReachesOtherInstances(t *testing.T) {
	first, second := accessPair(t, time.Minute)
	expectGrants(t, first, grants("manage_users"), "manage_users")
	expectGrants(t, second, grants("not read"), "manage_users")
	first.Clear(t.Context(), "")
	expectGrants(t, second, grants())
}

func TestAccessSlowReadCannotRestoreRevokedAccess(t *testing.T) {
	first, second := accessPair(t, time.Minute)
	reading, release := make(chan struct{}), make(chan struct{})
	var slow sync.WaitGroup
	slow.Go(func() {
		_, _ = first.Get(context.Background(), "r1", func(context.Context) ([]string, error) {
			close(reading)
			<-release
			return []string{"manage_users"}, nil
		})
	})
	<-reading
	second.Clear(t.Context(), "")
	// A request after the change must not join the read that began before it.
	expectGrants(t, first, grants())
	close(release)
	slow.Wait()
	expectGrants(t, second, grants())
}

func TestAccessSharesReadsAndSurvivesCancelledCallers(t *testing.T) {
	first, _ := accessPair(t, time.Minute)
	cancelled, cancel := context.WithCancel(t.Context())
	started := make(chan struct{})
	var loads atomic.Int32
	load := func(ctx context.Context) ([]string, error) {
		if loads.Add(1) == 1 {
			close(started)
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(50 * time.Millisecond):
			return []string{"manage_users"}, nil
		}
	}
	var callers sync.WaitGroup
	callers.Go(func() {
		if _, err := first.Get(cancelled, "r1", load); !errors.Is(err, context.Canceled) {
			t.Errorf("cancelled caller got %v", err)
		}
	})
	<-started
	for range 20 {
		callers.Go(func() {
			if got, err := first.Get(t.Context(), "r1", load); err != nil || len(got) != 1 {
				t.Errorf("got %v, %v", got, err)
			}
		})
	}
	time.Sleep(10 * time.Millisecond)
	cancel()
	callers.Wait()
	if loads.Load() != 1 {
		t.Fatalf("loaded %d times", loads.Load())
	}
}

func TestAccessFallsBackWithoutRedis(t *testing.T) {
	client := redis.NewClient(&redis.Options{Addr: "127.0.0.1:1", MaxRetries: -1, DialTimeout: 100 * time.Millisecond})
	defer client.Close()
	down := NewAccess[[]string](client, "test", time.Minute, true, slog.New(slog.NewTextHandler(io.Discard, nil)))
	started := time.Now()
	for range 20 {
		expectGrants(t, down, grants())
	}
	if elapsed := time.Since(started); elapsed > time.Second {
		t.Fatalf("an outage slowed every check: %s", elapsed)
	}
	missing := errors.New("unavailable")
	if _, err := down.Get(t.Context(), "r1", func(context.Context) ([]string, error) { return nil, missing }); !errors.Is(err, missing) {
		t.Fatalf("got %v", err)
	}
}
