from fastapi import APIRouter

from app.api.v1.ai_risk import router as ai_risk_router
from app.api.v1.audit_trail import router as audit_trail_router
from app.api.v1.auth import router as auth_router
from app.api.v1.dashboard import router as dashboard_router
from app.api.v1.documents import router as documents_router
from app.api.v1.fund_releases import router as fund_releases_router
from app.api.v1.health import router as health_router
from app.api.v1.investigations import router as investigations_router
from app.api.v1.milestones import router as milestones_router
from app.api.v1.notifications import router as notifications_router
from app.api.v1.projects import router as projects_router
from app.api.v1.public import router as public_router
from app.api.v1.users import router as users_router

v1_router = APIRouter()
v1_router.include_router(health_router)
v1_router.include_router(auth_router)
v1_router.include_router(users_router)
v1_router.include_router(projects_router)
v1_router.include_router(milestones_router)
v1_router.include_router(documents_router)
v1_router.include_router(fund_releases_router)
v1_router.include_router(audit_trail_router)
v1_router.include_router(notifications_router)
v1_router.include_router(ai_risk_router)
v1_router.include_router(investigations_router)
v1_router.include_router(dashboard_router)
v1_router.include_router(public_router)

__all__ = ["v1_router"]
