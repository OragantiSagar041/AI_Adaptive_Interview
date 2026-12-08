"""
app/routes/livekit_routes.py — LiveKit SFU token issuance & health endpoints.

Provides role-scoped JWT tokens (candidate publisher, admin subscriber,
spectator read-only subscriber) for 1-to-Many Live Monitoring across 100-500
concurrent sessions and 2-20+ concurrent viewers.
"""

import json
import logging
import os
import re
import uuid
from datetime import timedelta
from typing import Any, Dict, Literal, Optional
from urllib.parse import urlparse

import jwt
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from livekit import api as livekit_api
from pydantic import BaseModel, Field

from app.core.config import ALGORITHM, JWT_SECRET_KEY
from app.core.routes_core import (
    _decode_dashboard_websocket_admin,
    _get_authorized_live_session,
    _validate_candidate_monitoring_token,
)
from app.db.mongo_db import interview_sessions_collection
from app.services.live_monitoring_security import decode_spectator_token
from app.services.services import require_admin_capability

logger = logging.getLogger(__name__)
router = APIRouter()
bearer_scheme = HTTPBearer(auto_error=False)


class LiveKitTokenRequest(BaseModel):
    link_id: str = Field(..., min_length=4, max_length=128)
    role: Literal["candidate", "admin", "spectator"]


def _clean_env_str(value: Any) -> str:
    return str(value or "").strip().strip('"').strip("'").strip("`").strip()


def _normalize_livekit_url(raw_url: Any) -> str:
    cleaned = _clean_env_str(raw_url).rstrip(",; ")
    cleaned = re.sub(r"^(?:VITE_LIVEKIT_URL|LIVEKIT_URL)\s*=\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = _clean_env_str(cleaned)
    if not cleaned:
        return ""
    if cleaned.startswith("https://"):
        cleaned = "wss://" + cleaned[len("https://"):]
    elif cleaned.startswith("http://"):
        cleaned = "ws://" + cleaned[len("http://"):]
    elif "://" not in cleaned:
        cleaned = "wss://" + cleaned
    return cleaned.rstrip("/")


def _is_valid_livekit_url(url: str) -> bool:
    if not url:
        return False
    try:
        parsed = urlparse(url)
        return parsed.scheme in {"ws", "wss"} and bool(parsed.netloc) and not any(ch.isspace() for ch in url)
    except Exception:
        return False


def _get_livekit_config() -> Dict[str, str]:
    """Read LiveKit credentials from environment or JSON Secrets Manager payloads."""
    url = _normalize_livekit_url(os.getenv("LIVEKIT_URL"))
    api_key = _clean_env_str(os.getenv("LIVEKIT_API_KEY"))
    api_secret = _clean_env_str(os.getenv("LIVEKIT_API_SECRET"))

    if not (url and api_key and api_secret):
        for env_key in ("SECRETS", "APP_SECRETS", "SECRET_STRING", "SECRET_JSON", "LIVEKIT_CONFIG"):
            raw = (os.getenv(env_key) or "").strip()
            if not raw.startswith("{"):
                continue
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, dict):
                    url = url or _normalize_livekit_url(parsed.get("LIVEKIT_URL"))
                    api_key = api_key or _clean_env_str(parsed.get("LIVEKIT_API_KEY"))
                    api_secret = api_secret or _clean_env_str(parsed.get("LIVEKIT_API_SECRET"))
                    if url and api_key and api_secret:
                        break
            except Exception:
                pass

    return {
        "url": url,
        "api_key": api_key,
        "api_secret": api_secret,
    }


def _resolve_session_by_identifier(link_id: str) -> Optional[Dict[str, Any]]:
    query_conditions: list[Dict[str, Any]] = [
        {"link_id": link_id},
        {"interview_id": link_id},
        {"session_id": link_id},
    ]
    if ObjectId.is_valid(link_id):
        query_conditions.append({"_id": ObjectId(link_id)})
    return interview_sessions_collection.find_one(
        {"$or": query_conditions},
        {"link_id": 1, "status": 1, "is_deactivated": 1},
    )


@router.get("/livekit/health")
def livekit_health():
    """Return non-sensitive configuration status for LiveKit SFU."""
    cfg = _get_livekit_config()
    url_valid = _is_valid_livekit_url(cfg["url"])
    configured = bool(url_valid and cfg["api_key"] and cfg["api_secret"])
    return {
        "status": "ok" if configured else "unconfigured",
        "configured": configured,
        "url_configured": bool(cfg["url"]),
        "url_valid": url_valid,
    }


@router.post("/livekit/token")
def issue_livekit_token(
    data: LiveKitTokenRequest,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
):
    """Issue a scoped LiveKit room JWT using link_id as the isolated room name."""
    if not credentials or not credentials.credentials:
        raise HTTPException(status_code=401, detail="Authorization token is required")

    cfg = _get_livekit_config()
    if not (_is_valid_livekit_url(cfg["url"]) and cfg["api_key"] and cfg["api_secret"]):
        raise HTTPException(
            status_code=503,
            detail="LiveKit SFU is not properly configured on the server (missing or invalid LIVEKIT_URL/API_KEY/API_SECRET)",
        )

    raw_token = credentials.credentials
    link_id = data.link_id.strip()

    if data.role == "candidate":
        candidate_session = _validate_candidate_monitoring_token(raw_token, link_id)
        canonical_link_id = str(
            candidate_session.get("link_id") or candidate_session.get("_id") or link_id
        )
        identity = f"candidate_{canonical_link_id}"
        grants = livekit_api.VideoGrants(
            room_join=True,
            room=canonical_link_id,
            can_publish=True,
            can_subscribe=False,
            can_publish_data=True,
        )
    elif data.role == "admin":
        auth_context = _decode_dashboard_websocket_admin(raw_token)
        if auth_context.get("role") not in {"master", "super_admin", "superadmin"}:
            require_admin_capability(
                auth_context["admin_id"],
                "live_monitoring",
                "Live monitoring is required to view live streams.",
            )
        live_session = _get_authorized_live_session(link_id, auth_context)
        canonical_link_id = str(
            live_session.get("link_id") or live_session.get("_id") or link_id
        )
        identity = f"admin_{auth_context['admin_id']}_{uuid.uuid4().hex[:8]}"
        grants = livekit_api.VideoGrants(
            room_join=True,
            room=canonical_link_id,
            can_publish=False,
            can_subscribe=True,
            can_publish_data=True,
        )
    else:
        # role == "spectator"
        try:
            decode_spectator_token(JWT_SECRET_KEY, ALGORITHM, raw_token, link_id)
        except (jwt.PyJWTError, ValueError) as exc:
            raise HTTPException(status_code=401, detail="Invalid or expired spectator token") from exc

        session_doc = _resolve_session_by_identifier(link_id)
        if (
            not session_doc
            or session_doc.get("is_deactivated")
            or session_doc.get("status") in ("terminated", "cancelled", "expired")
        ):
            raise HTTPException(status_code=403, detail="Spectator session is no longer active")

        canonical_link_id = str(session_doc.get("link_id") or session_doc.get("_id") or link_id)
        identity = f"spectator_{uuid.uuid4().hex[:8]}"
        grants = livekit_api.VideoGrants(
            room_join=True,
            room=canonical_link_id,
            can_publish=False,
            can_subscribe=True,
            can_publish_data=False,
        )

    jwt_token = (
        livekit_api.AccessToken(cfg["api_key"], cfg["api_secret"])
        .with_identity(identity)
        .with_grants(grants)
        .with_ttl(timedelta(hours=4))
        .to_jwt()
    )

    return {
        "token": jwt_token,
        "url": cfg["url"],
        "wsUrl": cfg["url"],
        "room_name": canonical_link_id,
        "identity": identity,
        "role": data.role,
    }
