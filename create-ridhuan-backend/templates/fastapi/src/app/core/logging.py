import json
import logging
import os
import sys
import traceback

from app.core.clock import now

# isort: off
# @feature:otel:start
from app.platform.telemetry import trace_fields
# @feature:otel:end
# isort: on


def origin(error: BaseException) -> str:
    """Names the application line that failed. Messages stay out: they can hold user data."""
    frames = traceback.extract_tb(error.__traceback__)
    application = [
        frame
        for frame in frames
        if "site-packages" not in frame.filename
        and not frame.filename.startswith(sys.base_prefix)
    ]
    if not (application or frames):
        return "unknown"
    frame = (application or frames)[-1]
    return f"{os.path.basename(frame.filename)}:{frame.lineno} {frame.name}"


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        # Do not serialize arbitrary LogRecord extra fields or exception messages from drivers.
        payload: dict[str, str | int | float] = {
            "time": now().isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            # @feature:otel:start
            **trace_fields(),
            # @feature:otel:end
        }
        for key in (
            "request_id",
            "endpoint_id",
            "method",
            "status",
            "duration_ms",
            "notification_id",
            "job_id",
            "attempt",
            "error_type",
            "origin",
        ):
            value: object = getattr(record, key, None)
            if isinstance(value, (str, int, float)):
                payload[key] = value
        return json.dumps(payload)


def configure_logging() -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=logging.INFO, handlers=[handler], force=True)
