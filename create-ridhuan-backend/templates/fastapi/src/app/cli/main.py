import argparse
import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import uvicorn
from alembic import command
from alembic.config import Config
from alembic.script import Script

from app.cli.generate import generate_module
from app.core.logging import configure_logging
from app.core.settings import Settings
from app.main import create_app

# isort: off
# @feature:uploads || otel && auth || otel && audit || otel && email-worker:start
import asyncio

# @feature:uploads || otel && auth || otel && audit || otel && email-worker:end
# @feature:uploads:start
from datetime import timedelta
from sqlalchemy import select
from app.core.clock import now
from app.modules.uploads.models import StoredFile
from app.platform.storage.service import Storage

# @feature:uploads:end
# @feature:auth || redis:start
from app.cli.seed import seed

# @feature:auth || redis:end
# @feature:auth || redis || audit || uploads || email-worker:start
from app.core.event_loop import run

# @feature:auth || redis || audit || uploads || email-worker:end
# @feature:auth || audit || uploads || email-worker:start
from app.database.engine import create_database, sessions
from app.platform.jobs.cleanup import cleanup_rows

# @feature:auth || audit || uploads || email-worker:end
# @feature:email-worker:start
from app.platform.jobs.worker import worker

# @feature:email-worker:end
# @feature:otel && auth || otel && audit || otel && uploads || otel && email-worker:start
from app.platform.telemetry import setup, shutdown

# @feature:otel && auth || otel && audit || otel && uploads || otel && email-worker:end
# @feature:otel && uploads:start
from app.platform.telemetry import cleanup_items
# @feature:otel && uploads:end
# isort: on


class Arguments(argparse.Namespace):
    command: str
    apply: bool
    dry_run: bool
    name: str | None
    revision: str


def migration_config(settings: Settings) -> Config:
    config = Config("alembic.ini")
    config.set_main_option(
        "version_locations", str(Path("migrations") / settings.db_provider / "versions")
    )
    return config


# @feature:auth || audit || uploads || email-worker:start
async def cleanup(settings: Settings, apply: bool) -> None:
    # @feature:otel:start
    setup(settings)
    # @feature:otel:end
    engine = create_database(settings)
    # @feature:uploads:start
    storage = Storage(settings)
    cutoff = now() - timedelta(hours=settings.upload_orphan_grace_hours)
    # @feature:uploads:end
    try:
        await cleanup_rows(sessions(engine), settings, apply)
        # @feature:uploads:start
        # Inventory is bounded by storage paging. Recheck metadata immediately before deletion.
        iterator = storage.objects()
        candidates = 0
        while True:
            if candidates >= settings.cleanup_batch_size:
                break
            item = await asyncio.to_thread(next, iterator, None)
            if item is None:
                break
            if item.modified >= cutoff:
                continue
            async with sessions(engine)() as session:
                if (
                    await session.scalar(
                        select(StoredFile.id).where(StoredFile.object_key == item.key)
                    )
                    is None
                ):
                    print(f"{'delete' if apply else 'candidate'}: {item.key}")
                    candidates += 1
                    if apply:
                        # A fresh query immediately before touching storage prevents stale inventory decisions.
                        async with sessions(engine)() as check:
                            if (
                                await check.scalar(
                                    select(StoredFile.id).where(
                                        StoredFile.object_key == item.key
                                    )
                                )
                                is None
                            ):
                                await storage.delete(item.key)
                                # @feature:otel:start
                                cleanup_items("upload", 1, True)
                                # @feature:otel:end
                    # @feature:otel:start
                    else:
                        cleanup_items("upload", 1, False)
                    # @feature:otel:end
        # @feature:uploads:end
    finally:
        await engine.dispose()
        # @feature:uploads:start
        await storage.close()
        # @feature:uploads:end
        # @feature:otel:start
        await asyncio.to_thread(shutdown)
        # @feature:otel:end


# @feature:auth || audit || uploads || email-worker:end


def main() -> None:
    parser = argparse.ArgumentParser(description="Explicit backend operations")
    parser.add_argument(
        "command",
        choices=[
            "serve",
            # @feature:email-worker:start
            "worker",
            # @feature:email-worker:end
            "migrate",
            # @feature:auth || redis:start
            "seed",
            # @feature:auth || redis:end
            # @feature:auth || audit || uploads || email-worker:start
            "cleanup",
            # @feature:auth || audit || uploads || email-worker:end
            "openapi",
            "check-migrations",
            "generate-module",
            "revision",
        ],
    )
    parser.add_argument("name", nargs="?")
    parser.add_argument(
        "--revision", default="head", help="migrate up to an Alembic revision"
    )
    cleanup_mode = parser.add_mutually_exclusive_group()
    cleanup_mode.add_argument("--apply", action="store_true")
    cleanup_mode.add_argument("--dry-run", action="store_true")
    args = Arguments()
    parser.parse_args(namespace=args)
    if args.command == "generate-module":
        if args.name is None:
            parser.error("generate-module requires a snake_case module name")
        generate_module(args.name)
        return
    settings = Settings()
    configure_logging()
    if args.command == "serve":
        uvicorn.run(
            "app.main:create_app",
            factory=True,
            host="0.0.0.0",
            port=settings.port,
            # Uvicorn takes the rightmost address not in the trusted list, so clients cannot spoof it.
            proxy_headers=bool(settings.forwarded_allow_ips),
            forwarded_allow_ips=settings.forwarded_allow_ips or None,
            access_log=False,
            log_config=None,
            loop="app.core.event_loop:loop_factory",
        )
    elif args.command == "migrate":
        command.upgrade(migration_config(settings), args.revision)
    elif args.command == "revision":
        if not args.name:
            parser.error("revision requires a migration message")
        if importlib.util.find_spec("ruff") is None:
            parser.error(
                "revision requires development tools; run uv sync --locked --extra "
                + settings.db_provider
            )
        revision = command.revision(
            migration_config(settings), message=args.name, autogenerate=True
        )
        if not isinstance(revision, Script):
            raise RuntimeError("Expected one migration revision")
        subprocess.run(
            [sys.executable, "-m", "ruff", "check", revision.path, "--fix"], check=True
        )
        subprocess.run(
            [sys.executable, "-m", "ruff", "format", revision.path], check=True
        )
    elif args.command == "check-migrations":
        command.check(migration_config(settings))
    # @feature:auth || redis:start
    elif args.command == "seed":
        run(seed(settings))
    # @feature:auth || redis:end
    # @feature:auth || audit || uploads || email-worker:start
    elif args.command == "cleanup":
        run(cleanup(settings, args.apply))
    # @feature:auth || audit || uploads || email-worker:end
    # @feature:email-worker:start
    elif args.command == "worker":
        run(worker(settings))
    # @feature:email-worker:end
    elif args.command == "openapi":
        print(json.dumps(create_app(settings).openapi(), indent=2))


if __name__ == "__main__":
    main()
