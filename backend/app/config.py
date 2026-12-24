"""Application settings loaded from environment variables / backend/.env."""
from __future__ import annotations

import logging
import secrets
from pathlib import Path
from typing import Literal

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
log = logging.getLogger("civiclens")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore"
    )

    app_env: Literal["development", "production", "test"] = "development"
    secret_key: SecretStr = SecretStr("")
    access_token_minutes: int = 480
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'civiclens.db').as_posix()}"
    upload_dir: Path = BACKEND_DIR / "uploads"
    max_upload_mb: int = 8
    cors_origins: str = (
        "http://localhost:5173,"
        "http://127.0.0.1:5173,"
        "https://quantumaryan-ops.github.io"
    )

    ai_mode: Literal["live", "mock"] = "live"
    gemini_api_key: SecretStr = SecretStr("")
    gemini_model: str = "auto"
    gemini_embedding_model: str = "gemini-embedding-001"
    embedding_dimensions: int = 768
    ai_timeout_seconds: int = 60

    duplicate_radius_m: int = 100
    duplicate_similarity_threshold: float = 0.80
    duplicate_possible_threshold: float = 0.72
    duplicate_window_days: int = 45

    demo_center_lat: float = 19.0760
    demo_center_lng: float = 72.8777
    demo_password: SecretStr = SecretStr("CivicLens#Demo1")

    # Throttles (requests per window)
    login_attempts_per_15min: int = 8
    ai_drafts_per_minute: int = 6
    ai_drafts_per_day: int = 60
    ai_briefs_per_hour: int = 6

    @model_validator(mode="after")
    def _check_secret(self) -> "Settings":
        key = self.secret_key.get_secret_value()
        if self.app_env == "production":
            if len(key) < 32:
                raise ValueError("SECRET_KEY must be at least 32 characters in production.")
        elif not key:
            self.secret_key = SecretStr(secrets.token_urlsafe(48))
            log.warning("SECRET_KEY not set: using a temporary key (logins reset on restart).")
        self.upload_dir = Path(self.upload_dir)
        if not self.upload_dir.is_absolute():
            self.upload_dir = (BACKEND_DIR / self.upload_dir).resolve()
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024
