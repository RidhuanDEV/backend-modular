"""Bounded diagnostics for isolated runtime checks. Never record request data."""

from contextlib import contextmanager
from contextvars import ContextVar
from functools import wraps
import os
import time
from urllib.error import URLError


_current = ContextVar("runtime_diagnostics", default=None)
_routes = frozenset(("/live", "/ready", "/health", "/api/auth/login",
                     "/api/auth/me", "/api/upload", "/api/notifications"))


def _elapsed(start):
    return max(0, int((time.monotonic() - start) * 1000))


def _failure(error):
    reason = error.reason if isinstance(error, URLError) else error
    if isinstance(reason, TimeoutError):
        return "timeout"
    if isinstance(reason, ConnectionRefusedError):
        return "refused"
    if isinstance(reason, ValueError):
        return "invalid-response"
    return "transport"


@contextmanager
def observe(result):
    """Enter once per application probe, including all subsequent HTTP checks."""
    record = {"schemaVersion": 1, "attempts": 0, "retries": {},
              "outcome": "pending", "httpRequests": 0, "maxHttpMs": 0}
    result["diagnostics"] = record
    token = _current.set(record)
    start = time.monotonic()
    try:
        yield
    finally:
        _current.reset(token)
        record["probeMs"] = _elapsed(start)
        try:
            record["load1"] = round(os.getloadavg()[0], 2)
        except (AttributeError, OSError):
            pass


def trace_http(request):
    @wraps(request)
    def wrapped(origin, endpoint, *args, **kwargs):
        record = _current.get()
        if record is None or record["outcome"] != "ready":
            return request(origin, endpoint, *args, **kwargs)
        start = time.monotonic()
        record["httpRequests"] += 1
        route = endpoint if endpoint in _routes else "other"
        try:
            status, body = request(origin, endpoint, *args, **kwargs)
            if isinstance(status, int) and 100 <= status <= 599:
                record["lastHttp"] = {"route": route, "status": int(status)}
            else:
                record["lastHttp"] = {"route": route, "failure": "invalid-response"}
            return status, body
        except (OSError, ValueError) as error:
            record["lastHttp"] = {"route": route, "failure": _failure(error)}
            raise
        finally:
            record["maxHttpMs"] = max(record["maxHttpMs"], _elapsed(start))
    return wrapped


def wait_ready(child, origin, request):
    """Keep the existing 90 second polling budget and caller's HTTP timeout."""
    record = _current.get()
    if record is None:
        raise RuntimeError("Readiness requires an observation scope")
    start = time.monotonic()
    try:
        while child.poll() is None and time.monotonic() < start + 90:
            record["attempts"] += 1
            try:
                status, _ = request(origin, "/ready")
                if status == 200:
                    record["outcome"] = "ready"
                    return
                reason = "http-" + str(int(status)) if isinstance(status, int) and 100 <= status <= 599 else "invalid-response"
            except (OSError, ValueError) as error:
                reason = _failure(error)
            counts = record["retries"]
            counts[reason] = counts.get(reason, 0) + 1
            time.sleep(0.25)
        record["outcome"] = "deadline" if child.returncode is None else "exited"
        if child.returncode is not None:
            record["exitCode"] = child.returncode
        raise RuntimeError("application readiness failed; app.log")
    finally:
        record["readyMs"] = _elapsed(start)


@contextmanager
def script_timer(timings, name):
    """Rust scripts own their HTTP probes. Measure the complete subprocess only."""
    if name not in ("smoke", "modules") or name in timings:
        raise ValueError("Unexpected script or duplicate timing")
    start = time.monotonic()
    try:
        yield
    finally:
        timings[name] = _elapsed(start)
