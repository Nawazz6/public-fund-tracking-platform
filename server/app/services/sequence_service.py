from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.system_state import SystemState


async def allocate_on_chain_id(
    db: AsyncSession,
    *,
    entity_key: str,
    model_cls: type[Any],
) -> int:
    """Allocate the next monotonic positive BIGINT `on_chain_id` for a blockchain entity.

    Guarantees uniqueness even when seed data or tests inserted explicit `on_chain_id`
    values by advancing beyond `MAX(model_cls.on_chain_id)` and storing the watermark
    in `system_state`.
    """
    state_key = f"seq_{entity_key}"

    existing_max = (
        await db.execute(select(func.coalesce(func.max(model_cls.on_chain_id), 0)))
    ).scalar_one()
    existing_max_int = int(existing_max or 0)

    state_row = (
        await db.execute(
            select(SystemState)
            .where(SystemState.key == state_key)
            .with_for_update()
        )
    ).scalar_one_or_none()

    current_counter = (
        int(state_row.value_int)
        if state_row is not None and state_row.value_int is not None
        else 0
    )
    next_id = max(current_counter, existing_max_int) + 1

    upsert = (
        pg_insert(SystemState)
        .values(key=state_key, value_int=next_id)
        .on_conflict_do_update(
            index_elements=["key"],
            set_={"value_int": next_id, "updated_at": func.now()},
        )
    )
    await db.execute(upsert)
    return next_id
