from datetime import timedelta
from typing import Annotated

import pytest
from fastapi import Depends, FastAPI
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import require_role
from app.core.exceptions import AppError
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.models.enums import UserRole
from app.models.user import User
from app.services.bootstrap import ensure_initial_platform_admin


async def _seed_user(
    db: AsyncSession,
    *,
    email: str,
    password: str = "SecurePass@123",
    full_name: str = "Test User",
    role: UserRole = UserRole.GOVERNMENT_ADMIN,
    wallet_address: str | None = None,
    is_active: bool = True,
) -> User:
    user = User(
        email=email,
        password_hash=hash_password(password),
        full_name=full_name,
        role=role.value,
        wallet_address=wallet_address,
        is_active=is_active,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


def test_bcrypt_password_hashing_and_verification() -> None:
    hashed = hash_password("MyStrongPass#2026")
    assert hashed.startswith("$2b$12$")
    assert verify_password("MyStrongPass#2026", hashed) is True
    assert verify_password("WrongPassword", hashed) is False
    assert verify_password("", hashed) is False
    assert verify_password("MyStrongPass#2026", "not-a-valid-bcrypt-hash") is False


def test_jwt_create_decode_and_expiry() -> None:
    token, expires_in = create_access_token(
        user_id="00000000-0000-0000-0000-000000000001",
        email="officer@gov.local",
        role=UserRole.DEPARTMENT_OFFICER.value,
        full_name="Rajesh Sharma",
    )
    assert expires_in == 3600
    claims = decode_access_token(token)
    assert claims["sub"] == "00000000-0000-0000-0000-000000000001"
    assert claims["email"] == "officer@gov.local"
    assert claims["role"] == "DEPARTMENT_OFFICER"
    assert claims["name"] == "Rajesh Sharma"
    assert "jti" in claims

    expired_token, _ = create_access_token(
        user_id="00000000-0000-0000-0000-000000000001",
        email="officer@gov.local",
        role=UserRole.DEPARTMENT_OFFICER.value,
        full_name="Rajesh Sharma",
        expires_delta=timedelta(seconds=-5),
    )
    with pytest.raises(AppError) as exc_info:
        decode_access_token(expired_token)
    assert exc_info.value.status_code == 401
    assert exc_info.value.error_code == "TOKEN_EXPIRED"

    with pytest.raises(AppError) as tampered_exc:
        decode_access_token(token + "corrupted")
    assert tampered_exc.value.status_code == 401
    assert tampered_exc.value.error_code == "INVALID_TOKEN"


async def test_login_valid_invalid_and_deactivated_user(
    api_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await _seed_user(
        db_session,
        email="gov.admin@publicfunds.local",
        password="GovPassword@123",
        full_name="Meera Patel",
        role=UserRole.GOVERNMENT_ADMIN,
    )
    await _seed_user(
        db_session,
        email="inactive@publicfunds.local",
        password="GovPassword@123",
        full_name="Former Officer",
        role=UserRole.DEPARTMENT_OFFICER,
        is_active=False,
    )

    # Valid login
    res = await api_client.post(
        "/api/v1/auth/login",
        json={"email": "GOV.ADMIN@publicfunds.local", "password": "GovPassword@123"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 3600
    assert body["role"] == "GOVERNMENT_ADMIN"
    assert body["user"]["email"] == "gov.admin@publicfunds.local"
    assert "password_hash" not in body["user"]

    # Wrong password -> 401 RFC 7807
    bad_pw = await api_client.post(
        "/api/v1/auth/login",
        json={"email": "gov.admin@publicfunds.local", "password": "WrongPassword!"},
    )
    assert bad_pw.status_code == 401
    assert bad_pw.headers["content-type"].startswith("application/problem+json")
    assert bad_pw.json()["error_code"] == "INVALID_CREDENTIALS"

    # Unknown email -> 401
    bad_email = await api_client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@publicfunds.local", "password": "GovPassword@123"},
    )
    assert bad_email.status_code == 401
    assert bad_email.json()["error_code"] == "INVALID_CREDENTIALS"

    # Deactivated account -> 403
    deactivated = await api_client.post(
        "/api/v1/auth/login",
        json={"email": "inactive@publicfunds.local", "password": "GovPassword@123"},
    )
    assert deactivated.status_code == 403
    assert deactivated.json()["error_code"] == "ACCOUNT_DEACTIVATED"


async def test_live_db_deactivation_and_role_change_take_effect_immediately(
    test_app: FastAPI,
    api_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    @test_app.get("/api/v1/_test/gov-only")
    async def _gov_only(
        user: Annotated[User, Depends(require_role(UserRole.GOVERNMENT_ADMIN))],
    ) -> dict[str, str]:
        return {"email": user.email, "role": user.role}

    gov_user = await _seed_user(
        db_session,
        email="live.check@publicfunds.local",
        role=UserRole.GOVERNMENT_ADMIN,
    )
    contractor = await _seed_user(
        db_session,
        email="contractor@publicfunds.local",
        role=UserRole.CONTRACTOR,
    )

    gov_token, _ = create_access_token(
        user_id=gov_user.id,
        email=gov_user.email,
        role=gov_user.role,
        full_name=gov_user.full_name,
    )
    contractor_token, _ = create_access_token(
        user_id=contractor.id,
        email=contractor.email,
        role=contractor.role,
        full_name=contractor.full_name,
    )

    # Missing token -> 401
    no_auth = await api_client.get("/api/v1/auth/me")
    assert no_auth.status_code == 401
    assert no_auth.json()["error_code"] == "AUTH_REQUIRED"

    # require_role(GOVERNMENT_ADMIN) allows Gov Admin and blocks Contractor
    ok_res = await api_client.get(
        "/api/v1/_test/gov-only",
        headers={"Authorization": f"Bearer {gov_token}"},
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["role"] == "GOVERNMENT_ADMIN"

    blocked_res = await api_client.get(
        "/api/v1/_test/gov-only",
        headers={"Authorization": f"Bearer {contractor_token}"},
    )
    assert blocked_res.status_code == 403
    assert blocked_res.json()["error_code"] == "FORBIDDEN_ROLE"

    # Change gov_user role in PostgreSQL while the original JWT is still valid
    gov_user.role = UserRole.CONTRACTOR.value
    await db_session.commit()

    # Very next request with old JWT sees live DB role immediately
    me_after_role_change = await api_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {gov_token}"},
    )
    assert me_after_role_change.status_code == 200
    assert me_after_role_change.json()["role"] == "CONTRACTOR"

    gov_only_after_demotion = await api_client.get(
        "/api/v1/_test/gov-only",
        headers={"Authorization": f"Bearer {gov_token}"},
    )
    assert gov_only_after_demotion.status_code == 403
    assert gov_only_after_demotion.json()["error_code"] == "FORBIDDEN_ROLE"

    # Deactivate user in PostgreSQL while JWT is still valid -> immediate 403
    gov_user.is_active = False
    await db_session.commit()

    me_after_deactivate = await api_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {gov_token}"},
    )
    assert me_after_deactivate.status_code == 403
    assert me_after_deactivate.json()["error_code"] == "ACCOUNT_DEACTIVATED"


async def test_platform_admin_user_crud_and_guardrails(
    api_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    admin = await _seed_user(
        db_session,
        email="root.admin@publicfunds.local",
        full_name="Root Admin",
        role=UserRole.PLATFORM_ADMIN,
    )
    non_admin = await _seed_user(
        db_session,
        email="officer.check@publicfunds.local",
        full_name="Officer Check",
        role=UserRole.DEPARTMENT_OFFICER,
    )

    admin_token, _ = create_access_token(
        user_id=admin.id,
        email=admin.email,
        role=admin.role,
        full_name=admin.full_name,
    )
    officer_token, _ = create_access_token(
        user_id=non_admin.id,
        email=non_admin.email,
        role=non_admin.role,
        full_name=non_admin.full_name,
    )
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # Non-admin blocked from /api/v1/admin/users
    forbidden = await api_client.get(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {officer_token}"},
    )
    assert forbidden.status_code == 403
    assert forbidden.json()["error_code"] == "FORBIDDEN_ROLE"

    # Create Contractor with valid wallet address
    create_res = await api_client.post(
        "/api/v1/admin/users",
        headers=admin_headers,
        json={
            "email": "builder@infra.local",
            "password": "BuilderPass@123",
            "full_name": "Apex Infrastructure Ltd",
            "role": "CONTRACTOR",
            "wallet_address": "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["email"] == "builder@infra.local"
    assert created["role"] == "CONTRACTOR"
    assert created["wallet_address"] == "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
    assert created["is_active"] is True
    assert "password_hash" not in created

    # Duplicate email -> 409
    dup_res = await api_client.post(
        "/api/v1/admin/users",
        headers=admin_headers,
        json={
            "email": "BUILDER@infra.local",
            "password": "AnotherPass@123",
            "full_name": "Duplicate Builder",
            "role": "CONTRACTOR",
        },
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["error_code"] == "EMAIL_ALREADY_EXISTS"

    # Cannot create PLATFORM_ADMIN via standard creation API (FRD-ASS-06)
    no_admin_create = await api_client.post(
        "/api/v1/admin/users",
        headers=admin_headers,
        json={
            "email": "second.admin@publicfunds.local",
            "password": "AdminPass@123",
            "full_name": "Second Admin",
            "role": "PLATFORM_ADMIN",
        },
    )
    assert no_admin_create.status_code == 400
    assert no_admin_create.json()["error_code"] == "ROLE_NOT_CREATABLE"

    # List & filter users by role and search
    list_res = await api_client.get(
        "/api/v1/admin/users",
        headers=admin_headers,
        params={"role": "CONTRACTOR", "search": "Apex"},
    )
    assert list_res.status_code == 200
    list_body = list_res.json()
    assert list_body["total"] == 1
    assert list_body["items"][0]["id"] == created["id"]

    # Update role and clear wallet address
    patch_res = await api_client.patch(
        f"/api/v1/admin/users/{created['id']}",
        headers=admin_headers,
        json={"role": "AUDITOR", "wallet_address": None},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["role"] == "AUDITOR"
    assert patch_res.json()["wallet_address"] is None

    # Deactivate and reactivate via /status endpoint
    deactivate_res = await api_client.patch(
        f"/api/v1/admin/users/{created['id']}/status",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert deactivate_res.status_code == 200
    assert deactivate_res.json()["is_active"] is False

    # Self-deactivation blocked
    self_deactivate = await api_client.patch(
        f"/api/v1/admin/users/{admin.id}/status",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert self_deactivate.status_code == 400
    assert self_deactivate.json()["error_code"] == "CANNOT_DEACTIVATE_SELF"

    # Demoting the only remaining active Platform Admin blocked
    demote_last_admin = await api_client.patch(
        f"/api/v1/admin/users/{admin.id}",
        headers=admin_headers,
        json={"role": "GOVERNMENT_ADMIN"},
    )
    assert demote_last_admin.status_code == 400
    assert demote_last_admin.json()["error_code"] == "LAST_ADMIN_REQUIRED"

    # Logout endpoint returns 200
    logout_res = await api_client.post("/api/v1/auth/logout", headers=admin_headers)
    assert logout_res.status_code == 200


async def test_bootstrap_initial_platform_admin_is_idempotent(
    db_session: AsyncSession,
) -> None:
    admin_first, created_first = await ensure_initial_platform_admin(db_session)
    assert created_first is True
    assert admin_first.role == UserRole.PLATFORM_ADMIN.value
    assert admin_first.is_active is True

    admin_second, created_second = await ensure_initial_platform_admin(db_session)
    assert created_second is False
    assert admin_second.id == admin_first.id
