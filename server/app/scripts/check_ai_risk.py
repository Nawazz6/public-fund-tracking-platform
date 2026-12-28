"""Preview AI risk scores for Active projects: `python -m app.scripts.check_ai_risk`

Nothing is saved unless `--create-flags` is given. That option runs the normal analysis, so a
high score creates a flag, writes a permanent blockchain record and notifies the Auditors.
"""

import argparse
import asyncio
import sys

from sqlalchemy import select

from app.ai.inference import analyze_project, assess_project
from app.ai.model_loader import load_risk_model
from app.blockchain.relayer import get_blockchain_relayer
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.logging import configure_logging
from app.db.session import AsyncSessionLocal, dispose_engine
from app.models.enums import ProjectStatus
from app.models.project import Project


async def _run(project_code: str | None, create_flags: bool) -> int:
    cfg = get_settings()
    configure_logging(cfg)
    load_risk_model(cfg)
    failures = 0
    try:
        async with AsyncSessionLocal() as db:
            query = (
                select(Project.id, Project.project_code, Project.name)
                .where(
                    Project.status == ProjectStatus.ACTIVE.value,
                    Project.on_chain_id.is_not(None),
                )
                .order_by(Project.project_code)
            )
            if project_code:
                query = query.where(Project.project_code == project_code)
            projects = (await db.execute(query)).all()
            if not projects:
                print("[ai-risk] No matching Active project.")
                return 1

            for project_id, code, name in projects:
                if create_flags:
                    try:
                        result = await analyze_project(
                            db,
                            project_id=project_id,
                            trigger_event="ManualCheck",
                            relayer=get_blockchain_relayer(),
                        )
                    except AppError as exc:
                        failures += 1
                        print(f"[ai-risk] {code} ({name}): failed, nothing saved. {exc.detail}")
                        continue
                    assessment, outcome = result.assessment, result.outcome
                else:
                    assessment = await assess_project(db, await db.get(Project, project_id))
                    high = assessment.risk_score >= cfg.AI_RISK_THRESHOLD
                    outcome = "at or above threshold" if high else "below threshold"
                print(
                    f"[ai-risk] {code} ({name}): {assessment.risk_score}/100, {outcome} "
                    f"({cfg.AI_RISK_THRESHOLD})"
                )
                for factor in assessment.factors:
                    print(f"    {factor.severity}: {factor.name} - {factor.metric_observed}")
    finally:
        await dispose_engine()
    if not create_flags:
        print("[ai-risk] Preview only: nothing was saved.")
    return 1 if failures else 0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--project", metavar="CODE", help="check one project code only")
    parser.add_argument(
        "--create-flags",
        action="store_true",
        help="save flags for high scores (permanent blockchain record, notifies Auditors)",
    )
    args = parser.parse_args()
    sys.exit(asyncio.run(_run(args.project, args.create_flags)))


if __name__ == "__main__":
    main()
