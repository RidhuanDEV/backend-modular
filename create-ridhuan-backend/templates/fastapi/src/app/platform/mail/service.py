import logging
from email.message import EmailMessage

import aiosmtplib

from app.core.settings import Settings

logger = logging.getLogger(__name__)

_LOCAL_SINKS = frozenset(
    {"localhost", "127.0.0.1", "::1", "mailhog", "mailpit", "mailcatcher"}
)
_SAFE_TEST_DOMAINS = frozenset({"example.com", "example.org", "example.net"})
_SAFE_TEST_SUFFIXES = (".test", ".example", ".invalid", ".localhost")


def _reject_header_injection(field: str, value: str) -> None:
    if "\r" in value or "\n" in value or "\0" in value:
        raise ValueError(f"Invalid characters in email {field}")


def _non_prod_recipient_allowed(settings: Settings, recipient: str) -> bool:
    if settings.smtp_host.strip().lower() in _LOCAL_SINKS:
        return True
    normalized = recipient.strip().lower()
    _, _, domain = normalized.rpartition("@")
    if domain in _SAFE_TEST_DOMAINS or domain.endswith(_SAFE_TEST_SUFFIXES):
        return True
    for raw in settings.smtp_allowlist.split(","):
        entry = raw.strip().lower()
        if not entry:
            continue
        if entry.startswith("@"):
            if domain == entry[1:]:
                return True
        elif normalized == entry:
            return True
    return False


async def send_notification(
    settings: Settings, recipient: str, title: str, body: str
) -> None:
    if not settings.smtp_enabled:
        raise RuntimeError("SMTP is disabled")
    _reject_header_injection("from", settings.smtp_from)
    _reject_header_injection("recipient", recipient)
    _reject_header_injection("subject", title)
    if settings.environment != "production" and not _non_prod_recipient_allowed(
        settings, recipient
    ):
        logger.warning("Email suppressed by non-production sink guard")
        return
    message = EmailMessage()
    message["From"] = settings.smtp_from
    message["To"] = recipient
    message["Subject"] = title
    message.set_content(body)
    await aiosmtplib.send(
        message,
        hostname=settings.smtp_host,
        port=settings.smtp_port,
        username=settings.smtp_user or None,
        password=(
            settings.smtp_password.get_secret_value()
            if settings.smtp_user and settings.smtp_password
            else None
        ),
        use_tls=settings.smtp_secure,
        start_tls=not settings.smtp_secure,
        validate_certs=True,
        timeout=25,
    )
