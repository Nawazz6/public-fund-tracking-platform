from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.models.enums import UserRole
from app.schemas.user import UserPublic, normalize_email


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=1, max_length=72)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return normalize_email(value)


class LoginResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    role: UserRole
    user: UserPublic


class LogoutResponse(BaseModel):
    message: str = "Signed out successfully."
