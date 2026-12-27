import uuid

from fastapi import BackgroundTasks

from app.core.logging import get_stream_logger

_ai_logger = get_stream_logger("app.ai")


def _noop_ai_analysis_task(project_id: uuid.UUID, trigger_event: str) -> None:
    """Placeholder background hook replaced by hybrid AI/ML inference in Phase 13."""
    _ai_logger.info(
        "AI analysis hook triggered (Phase 13 placeholder): project=%s event=%s",
        project_id,
        trigger_event,
    )


def enqueue_project_ai_analysis(
    background_tasks: BackgroundTasks | None,
    *,
    project_id: uuid.UUID,
    trigger_event: str,
) -> None:
    """Schedule non-blocking AI anomaly analysis for a project lifecycle event."""
    if background_tasks is None:
        return
    background_tasks.add_task(_noop_ai_analysis_task, project_id, trigger_event)
