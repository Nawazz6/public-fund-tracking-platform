import asyncio

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import AsyncSessionLocal, dispose_engine
from app.services.bootstrap import ensure_initial_platform_admin


async def _run() -> None:
    cfg = get_settings()
    configure_logging(cfg)
    try:
        async with AsyncSessionLocal() as session:
            admin, created = await ensure_initial_platform_admin(session, app_settings=cfg)
            status_label = "Created" if created else "Already exists"
            print(
                f"[bootstrap] {status_label}: {admin.email} "
                f"(role={admin.role}, active={admin.is_active})"
            )
    finally:
        await dispose_engine()


def main() -> None:
    asyncio.run(_run())


if __name__ == "__main__":
    main()
