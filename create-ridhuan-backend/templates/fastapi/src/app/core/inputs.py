from typing import Annotated

from email_validator import EmailNotValidError, validate_email
from pydantic import AfterValidator, BeforeValidator, Field, StringConstraints


def normalize_email(value: object) -> object:
    return value.strip().lower() if isinstance(value, str) else value


def email_address(value: str) -> str:
    try:
        # HTTP format validation; no DNS dependency. Reserved .test is accepted for
        # generated fixtures and developer projects, as in the reference templates.
        return validate_email(
            value, check_deliverability=False, test_environment=True
        ).normalized
    except EmailNotValidError as error:
        raise ValueError("Invalid email") from error


Email = Annotated[
    str,
    BeforeValidator(normalize_email),
    AfterValidator(email_address),
    Field(max_length=255, json_schema_extra={"format": "email"}),
]


def within_shared_limit(value: str) -> str:
    # Every backend in this family accepts the same passwords. Argon2 has no such limit itself.
    if len(value.encode()) > 72:
        raise ValueError("Password must be at most 72 bytes")
    return value


NewPassword = Annotated[
    str, AfterValidator(within_shared_limit), Field(min_length=6, max_length=72)
]


def text(maximum: int) -> StringConstraints:
    """Trims first, so text made only of spaces is refused as empty."""
    return StringConstraints(strip_whitespace=True, min_length=1, max_length=maximum)


RoleName = Annotated[str, text(64)]
PermissionName = Annotated[str, text(128)]
