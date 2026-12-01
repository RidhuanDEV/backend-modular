from email.message import EmailMessage

import pytest
from pydantic import SecretStr

from app.core.settings import Settings
from app.platform.mail.service import send_notification


@pytest.mark.parametrize("secure", [False, True])
async def test_empty_smtp_credentials_do_not_request_authentication(
    monkeypatch: pytest.MonkeyPatch, secure: bool
) -> None:
    captured: dict[str, object] = {}

    async def capture(message: EmailMessage, **kwargs: object) -> None:
        assert message["To"] == "recipient@example.test"
        captured.update(kwargs)

    monkeypatch.setattr("app.platform.mail.service.aiosmtplib.send", capture)
    settings = Settings(
        jwt_secret=SecretStr("fixture-only-secret-000000000000000000"),
        smtp_enabled=True,
        smtp_host="mailfixture",
        smtp_from="sender@example.test",
        smtp_user="",
        smtp_password=SecretStr(""),
        smtp_secure=secure,
    )
    await send_notification(settings, "recipient@example.test", "Title", "Body")
    assert captured["username"] is None
    assert captured["password"] is None
    assert captured["validate_certs"] is True
    assert captured["use_tls"] is secure
    assert captured["start_tls"] is not secure


async def test_mail_rejects_crlf_and_guards_non_prod_external_recipients(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sent: list[str] = []

    async def capture(message: EmailMessage, **_kwargs: object) -> None:
        sent.append(str(message["To"]))

    monkeypatch.setattr("app.platform.mail.service.aiosmtplib.send", capture)
    settings = Settings(
        jwt_secret=SecretStr("fixture-only-secret-000000000000000000"),
        smtp_enabled=True,
        smtp_host="smtp.external.invalid",
        smtp_from="sender@example.test",
    )
    with pytest.raises(ValueError, match="subject"):
        await send_notification(
            settings, "recipient@example.test", "Bad\r\nBcc: evil@example.test", "Body"
        )
    # Non-production external recipient is suppressed when not allowlisted.
    await send_notification(settings, "real.user@gmail.com", "Title", "Body")
    assert sent == []
    # Allowlisted domain is permitted in non-production.
    allowed = settings.model_copy(update={"smtp_allowlist": "@gmail.com"})
    await send_notification(allowed, "real.user@gmail.com", "Title", "Body")
    assert sent == ["real.user@gmail.com"]
