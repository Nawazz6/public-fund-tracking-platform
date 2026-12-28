import uuid

from fastapi import BackgroundTasks

from app.ai.inference import run_ai_analysis
from app.blockchain.relayer import BlockchainRelayer


def enqueue_project_ai_analysis(
    background_tasks: BackgroundTasks | None,
    *,
    project_id: uuid.UUID,
    trigger_event: str,
    relayer: BlockchainRelayer,
) -> None:
    """Schedule AI risk analysis to run after the lifecycle response has been sent."""
    if background_tasks is None:
        return
    background_tasks.add_task(run_ai_analysis, project_id, trigger_event, relayer)
