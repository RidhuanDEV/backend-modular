# Contributing

1. Branch from `main` and keep changes focused. Use the Python version pinned in `.python-version` with `uv` and read `AGENTS.md` before changing module boundaries or contracts.
2. For API changes, update `src/app/api/registry.py`, Pydantic v2 DTOs (`extra="forbid"`), and routers, then regenerate OpenAPI output (`uv run --locked backend openapi`).
3. For database changes, keep PostgreSQL (`migrations/postgresql/versions/`) and MySQL (`migrations/mysql/versions/`) Alembic histories independent; never edit released revisions.
4. Keep strict static typing (`pyright`) and `ruff` checks clean, and add or update unit, contract, and integration tests as appropriate.
5. Run the service-free verification gates (`uv run --locked ruff format --check src tests scripts`, `uv run --locked ruff check .`, `uv run --locked pyright`, `uv run --locked python scripts/verify.py`). Database and service integration checks (`uv run --locked backend check-migrations`, `uv run --locked pytest`) require disposable services; note any gate you could not run in your pull request.
6. Never commit `.env`, credentials, uploaded files, or build artifacts.

See [README.md](README.md), [docs/REFERENCE.md](docs/REFERENCE.md), and [docs/OPERATIONS.md](docs/OPERATIONS.md) for setup, contract, and operational details.
