"""
app/routes_split/ws_dashboard.py — WebSocket dashboard + admin dash
Auto-split from routes.py lines 9167–9591.
"""

# ---------------------------------------------------------------------------
# Standard library
# ---------------------------------------------------------------------------
import os, sys, io, json, hmac, math, uuid, html, time, random
import base64, shutil, hashlib, textwrap, asyncio, subprocess, tempfile
import threading, traceback, logging
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Union

# ---------------------------------------------------------------------------
# Third-party
# ---------------------------------------------------------------------------
import bcrypt, jwt, requests
import cloudinary, cloudinary.uploader, cloudinary.api, cloudinary.utils
import edge_tts
import pypdf
from bson import ObjectId
from bson.errors import InvalidId
from docx import Document
from dotenv import load_dotenv
from groq import AsyncGroq
from pydantic import BaseModel, validator, Field
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from fastapi import (
    APIRouter, Depends, File, Form, HTTPException, Request, UploadFile,
    WebSocket, WebSocketDisconnect, BackgroundTasks, Header
)
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

# ---------------------------------------------------------------------------
# Internal / project
# ---------------------------------------------------------------------------
from app.ai.ai_client import chat_completion, extract_json, current_session_id
from app.ai.analyze_answer import analyze_answer
from app.data.coding_graph import generate_coding_task, observe_coding_intent, run_coding_round
from app.data.industry_fallback_data import INDUSTRY_TECHNICAL_QUESTIONS, INDUSTRY_CASE_STUDIES
from app.db.redis_manager import manager
import app.services.transcription as transcription
from app.db.mongo_db import client as mongo_client
from app.services.services import *
from app.services.services import parse_iso_datetime
from app.core.session_store import get_session, set_session, delete_session as delete_cached_session
from app.schemas.models import *
from app.db.database import *
from app.core.config import *
from app.ai import omni_dimension_client
from app.services.live_monitoring_security import (
    MONITORING_SCOPE, admin_can_access_session,
    create_monitoring_token, decode_monitoring_token,
    validate_snapshot_dataurl, admin_can_receive_dashboard_event,
)
from app.services.candidate_auth import require_active_candidate
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from app.data.interview_graphs import run_followup_graph

# Re-import shared helpers from routes_core
from app.schemas.routes_models import *
from app.core.routes_core import (
    get_current_admin, get_current_admin_details, require_master_user,
    _create_candidate_monitoring_token, _validate_candidate_monitoring_token,
    _require_candidate_session, _require_admin_session_access,
    _get_authorized_live_session, _get_authorized_creator_ids,
    _decode_dashboard_websocket_admin,
    sync_session_status, get_or_create_candidate,
    load_interview_from_db, get_interview_or_404,
    get_answer_history, build_answer_summary,
    persist_coding_round, build_coding_test_payload,
    process_temp_cloudinary_upload, broadcast_profile_update,
    startup_event_cloudinary, candidate_monitoring_security,
    RazorpayOrderRequest, MAIN_LOOP,
)

from app.routes.admin_dashboard import get_dashboard_stats, invalidate_dashboard_stats_cache
from app.routes.session_complete import _load_live_snapshots

load_dotenv()
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

router = APIRouter()

_LOCAL_DASH_AGG_CACHE: Dict[str, tuple[float, Dict[str, Any]]] = {}
_LOCAL_DASH_AGG_CACHE_TTL = 5.0

DASHBOARD_CANDIDATE_PROJECTION = {
    "link_id": 1,
    "candidate_name": 1,
    "candidate_email": 1,
    "candidate_phone": 1,
    "interview_title": 1,
    "job_title": 1,
    "score": 1,
    "avg_score": 1,
    "round1_score": 1,
    "round2_score": 1,
    "status": 1,
    "decision": 1,
    "created_at": 1,
    "expires_at": 1,
    "started_at": 1,
    "completed_at": 1,
    "last_heartbeat_at": 1,
    "interview_duration": 1,
    "is_deactivated": 1,
    "company_id": 1,
    "created_by": 1,
    "created_by_name": 1,
    "talent_pool_status": 1,
    "rejection_reason": 1,
    "decision_at": 1,
    "rejected_at": 1,
    "decision_by_name": 1,
    "decision_by_id": 1,
    "approved_by": 1,
    "approved_by_id": 1,
    "approved_at": 1,
    "rejected_by": 1,
    "rejected_by_id": 1,
    "pending_by": 1,
    "pending_by_id": 1,
    "pending_at": 1,
    "assigned_reviewer_name": 1,
    "assigned_recruiter_name": 1,
    "last_action_by_name": 1,
    "admin_name": 1,
    "recording_path": 1,
    "screen_recording_path": 1,
    "interview_id": 1,
    "record_video": 1,
    "interview_type": 1,
    "interview_format": 1,
    "interview_mode": 1,
    "overall_recommendation": 1,
}


def _build_dashboard_session_filter(current_admin: dict, admin_id: Optional[str] = None) -> Dict[str, Any]:
    """Build MongoDB session filter matching get_dashboard_stats role/company isolation."""
    query_filter: Dict[str, Any] = {"is_deactivated": {"$ne": True}}
    role = current_admin.get("role")
    if role != "master":
        query_filter["company_id"] = current_admin.get("company_id")
    if role in ["admin", "recruiter", "subadmin"]:
        query_filter["created_by"] = current_admin["admin_id"]
    elif role in ["super_admin", "superadmin"] and not admin_id:
        query_filter["created_by"] = {"$in": _get_authorized_creator_ids(current_admin)}
    elif admin_id:
        if role in ["super_admin", "superadmin"]:
            allowed_ids = _get_authorized_creator_ids(current_admin)
            if admin_id not in allowed_ids:
                raise HTTPException(status_code=403, detail="Not authorized to view this admin's data")
        query_filter["created_by"] = admin_id
    return query_filter


def _build_admin_prefix_map(admins_in_company: List[Dict[str, Any]]) -> tuple[Dict[str, Dict[str, Any]], str]:
    admin_map = {str(a["_id"]): a for a in admins_in_company}
    super_admin = next((a for a in admins_in_company if a.get("role") == "super_admin"), None)
    sa_prefix = (super_admin.get("name") or super_admin.get("username") or "SA")[:2].upper() if super_admin else "SA"
    return admin_map, sa_prefix


def _format_dashboard_candidate(
    c: Dict[str, Any],
    admin_map: Dict[str, Dict[str, Any]],
    sa_prefix: str,
    email_counts: Optional[Dict[str, int]],
    now: datetime,
    sync_status: bool = True,
) -> tuple[Dict[str, Any], bool]:
    email = c.get("candidate_email") or c.get("email")
    clean_em = email.strip().lower() if email else ""
    original_status = c.get("status")
    if sync_status:
        c["status"] = sync_session_status(c, now)
    status_changed = bool(sync_status and c.get("status") != original_status)

    if email_counts is not None:
        c["interview_count"] = email_counts.get(clean_em, 1) if clean_em else 1
        c["interviews_count"] = c["interview_count"]

    db_avg = c.get("avg_score")
    db_score = c.get("score")
    if db_avg is not None and db_score != db_avg:
        c["score"] = db_avg
        try:
            raw_id = c.get("_id")
            if raw_id and not isinstance(raw_id, str):
                interview_sessions_collection.update_one({"_id": raw_id}, {"$set": {"score": db_avg}})
        except Exception:
            pass
    elif db_score is not None and db_avg is None:
        c["avg_score"] = db_score

    creator_id = c.get("created_by")
    creator = admin_map.get(str(creator_id)) if creator_id else None
    if creator and not c.get("created_by_name"):
        c["created_by_name"] = creator.get("name") or creator.get("username") or ""
    su_prefix = (creator.get("name") or creator.get("username") or "AD")[:2].upper() if creator else sa_prefix
    c_name = c.get("candidate_name") or "CA"
    ca_prefix = c_name[:2].upper()
    base_id = str(c["_id"])
    c["candidate_id"] = f"{sa_prefix}{su_prefix}{ca_prefix}{base_id[-4:] if len(base_id) >= 4 else base_id}"
    c["id"] = base_id
    c["_id"] = base_id
    return c, status_changed


async def _invalidate_dash_agg_cache(current_admin: dict, admin_id: Optional[str] = None) -> None:
    from app.db.redis_manager import manager
    for summ in (True, False):
        for adm in (admin_id or "none", "none"):
            key = f"dash_agg:{current_admin.get('company_id')}:{current_admin.get('admin_id')}:{adm}:{summ}"
            _LOCAL_DASH_AGG_CACHE.pop(key, None)
            if manager.redis:
                try:
                    await manager.redis.delete(key)
                except Exception:
                    pass


def invalidate_company_dash_caches_sync(company_id: Optional[str]) -> None:
    """Synchronously clear company-scoped dashboard caches after decision mutations."""
    prefix = f"dash_agg:{company_id or ''}:"
    for key in [k for k in list(_LOCAL_DASH_AGG_CACHE.keys()) if k.startswith(prefix)]:
        _LOCAL_DASH_AGG_CACHE.pop(key, None)

    async def _clear_redis():
        from app.db.redis_manager import manager
        if not manager.redis:
            return
        try:
            async for k in manager.redis.scan_iter(match=f"{prefix}*"):
                await manager.redis.delete(k)
        except Exception:
            pass

    if MAIN_LOOP and MAIN_LOOP.is_running():
        try:
            asyncio.run_coroutine_threadsafe(_clear_redis(), MAIN_LOOP)
        except Exception:
            pass


@router.websocket("/api/ws/dashboard")
@router.websocket("/ws/dashboard")
async def dashboard_websocket(websocket: WebSocket, token: Optional[str] = None):
    from app.db.redis_manager import manager
    if not token:
        await websocket.close(code=1008)
        return
    try:
        auth_context = await run_in_threadpool(_decode_dashboard_websocket_admin, token)
    except HTTPException:
        await websocket.close(code=1008)
        return

    await websocket.accept()

    # Track in local manager for local dev / in-memory broadcast fallback
    manager.dashboard_connections.append({"websocket": websocket, **auth_context})

    # Dedicated Redis PubSub connection for this dashboard websocket
    await manager.connect_redis()
    pubsub = None
    if manager.redis:
        try:
            pubsub = manager.redis.pubsub()
            await pubsub.subscribe("interview:events", "dashboard:updates")
        except Exception as e:
            logger.warning(f"Redis pubsub subscribe failed: {e}. Using in-memory fallback.")
            pubsub = None

    async def _redis_listener():
        if not pubsub:
            return
        try:
            async for message in pubsub.listen():
                if message.get("type") == "message":
                    raw_data = message.get("data")
                    if raw_data:
                        try:
                            data = json.loads(raw_data) if isinstance(raw_data, str) else raw_data
                            # Multi-tenant isolation: check admin permission
                            if admin_can_receive_dashboard_event(auth_context, data):
                                text_msg = raw_data if isinstance(raw_data, str) else json.dumps(raw_data)
                                await websocket.send_text(text_msg)
                        except Exception as send_err:
                            logger.error(f"Error forwarding Redis pubsub message to dashboard: {send_err}")
                            break
        except asyncio.CancelledError:
            pass
        except Exception as e:
            logger.warning(f"Redis pubsub listener error: {e}")

    async def _client_listener():
        try:
            while True:
                await websocket.receive_text()
        except (WebSocketDisconnect, asyncio.CancelledError):
            pass
        except Exception:
            pass

    client_task = asyncio.create_task(_client_listener())
    redis_task = asyncio.create_task(_redis_listener()) if pubsub else None

    try:
        wait_tasks = [client_task]
        if redis_task:
            wait_tasks.append(redis_task)
        done, pending = await asyncio.wait(wait_tasks, return_when=asyncio.FIRST_COMPLETED)
        for t in pending:
            t.cancel()
    except Exception as e:
        logger.warning(f"Dashboard WS session ended: {e}")
    finally:
        client_task.cancel()
        if redis_task:
            redis_task.cancel()
        manager.disconnect_dashboard(websocket)
        if pubsub:
            try:
                await pubsub.unsubscribe("interview:events", "dashboard:updates")
                await pubsub.close()
            except Exception:
                pass

async def compute_live_sessions_summary(
    current_admin: dict,
    admin_id: Optional[str] = None,
    limit: int = 500,
) -> Dict[str, Any]:
    """Compute active/live interview sessions & snapshot metrics with role/tenant isolation."""
    live_sessions = []
    ongoing_monitored_count = 0
    ongoing_live_count = 0
    ongoing_alert_count = 0
    ongoing_speaking_count = 0
    ongoing_coding_count = 0

    admin_user_doc = await asyncio.to_thread(
        admins_collection.find_one, {"_id": ObjectId(current_admin["admin_id"])}
    )
    plan_ctx = get_admin_plan_context(admin_user_doc) if admin_user_doc else None
    has_live = plan_ctx.get("capabilities", {}).get("live_monitoring", False) if plan_ctx else False
    role = str(current_admin.get("role") or "").strip().lower()

    if has_live or role in ["master", "super_admin", "superadmin"]:
        query_filter = _build_dashboard_session_filter(current_admin, admin_id)
        query_filter["status"] = {"$in": ["started", "completed"]}

        safe_limit = min(max(1, int(limit or 500)), 1000)
        rows = await asyncio.to_thread(
            lambda: list(
                interview_sessions_collection.find(
                    query_filter,
                    {
                        "link_id": 1,
                        "candidate_name": 1,
                        "candidate_email": 1,
                        "created_at": 1,
                        "interview_id": 1,
                        "interview_title": 1,
                        "started_at": 1,
                        "interview_duration": 1,
                        "status": 1,
                        "completed_at": 1,
                    },
                )
                .sort("created_at", -1)
                .limit(safe_limit)
            )
        )
        rows = [
            row
            for row in rows
            if not row.get("completed_at") and sync_session_status(row) == "started"
        ]

        unique_rows = {}
        for row in rows:
            link_id = row.get("link_id")
            if link_id and link_id not in unique_rows:
                unique_rows[link_id] = row
        rows = list(unique_rows.values())

        unique_candidates = {}
        for row in rows:
            candidate_key = (row.get("candidate_email") or row.get("candidate_name") or "").strip().lower()
            if candidate_key and candidate_key not in unique_candidates:
                unique_candidates[candidate_key] = row
        rows = list(unique_candidates.values()) if unique_candidates else rows

        ongoing_monitored_count = len(rows)
        snapshots = await _load_live_snapshots([row.get("link_id", "") for row in rows])
        now = datetime.now(timezone.utc)

        for row in rows:
            link_id = row.get("link_id", "")
            snap = snapshots.get(link_id, {})
            online = False
            if snap.get("ts"):
                try:
                    ts_dt = datetime.fromisoformat(snap["ts"].replace("Z", "+00:00"))
                    age_secs = (now - ts_dt).total_seconds()
                    online = age_secs < 60
                except Exception:
                    pass

            audio_level = snap.get("audio_level", 0)
            current_question = snap.get("current_question", "")

            session_item = {
                "online": online,
                "audio_level": audio_level,
                "current_question": current_question,
                "proctoring_alerts": snap.get("proctoring_alerts", 0),
                "alert_types": snap.get("alert_types", []),
                "last_alert_type": snap.get("last_alert_type"),
                "face_visible": snap.get("face_visible"),
                "face_count": snap.get("face_count", 0),
                "multi_face": snap.get("multi_face", False),
                "phone_detected": snap.get("phone_detected", False),
                "eye_contact_lost": snap.get("eye_contact_lost", False),
                "round_type": snap.get("round_type"),
                "question_text": snap.get("question_text", ""),
                "link_id": row.get("link_id", ""),
                "candidate_name": row.get("candidate_name", ""),
                "candidate_email": row.get("candidate_email", ""),
                "interview_title": row.get("interview_title", ""),
                "session_id": str(row.get("_id", "")),
            }
            live_sessions.append(session_item)

            if online:
                ongoing_live_count += 1
            if snap.get("proctoring_alerts", 0) > 0:
                ongoing_alert_count += 1
            if audio_level > 5:
                ongoing_speaking_count += 1
            if snap.get("round_type") == "coding":
                ongoing_coding_count += 1

    return {
        "liveSessions": live_sessions,
        "ongoingMonitoredCount": ongoing_monitored_count,
        "ongoingLiveCount": ongoing_live_count,
        "ongoingAlertCount": ongoing_alert_count,
        "ongoingSpeakingCount": ongoing_speaking_count,
        "ongoingCodingCount": ongoing_coding_count,
    }


@router.get("/live-sessions")
async def get_live_sessions(
    adminId: Optional[str] = None,
    admin_id: Optional[str] = None,
    limit: int = 500,
    current_admin: dict = Depends(get_current_admin_details),
):
    """Fast role-scoped endpoint returning up to 500 active live sessions with snapshot telemetry."""
    target_admin = admin_id or adminId
    return await compute_live_sessions_summary(current_admin, admin_id=target_admin, limit=limit)


@router.get("/dashboard")
@router.get("/api/dashboard")
async def get_dashboard_aggregated_data(
    admin_id: Optional[str] = None,
    summary_only: bool = False,
    current_admin: dict = Depends(get_current_admin_details),
):
    try:
        from app.db.redis_manager import manager
        import json, time

        # Fast cache check (5-second TTL drastically speeds up tab switching)
        cache_key = f"dash_agg:{current_admin.get('company_id')}:{current_admin.get('admin_id')}:{admin_id or 'none'}:{summary_only}"
        if manager.redis:
            try:
                cached = await manager.redis.get(cache_key)
                if cached:
                    return json.loads(cached)
            except Exception:
                pass
        else:
            cached = _LOCAL_DASH_AGG_CACHE.get(cache_key)
            if cached and (time.monotonic() - cached[0] < _LOCAL_DASH_AGG_CACHE_TTL):
                return cached[1]

        # Define queries and parallelize independent database operations
        c_query_filter = await asyncio.to_thread(_build_dashboard_session_filter, current_admin, admin_id)
        
        def _load_dashboard_candidates():
            cursor = interview_sessions_collection.find(c_query_filter, DASHBOARD_CANDIDATE_PROJECTION).sort("created_at", -1)
            if summary_only:
                cursor = cursor.limit(8)
            else:
                cursor = cursor.batch_size(500)
            return list(cursor)

        def _load_jobs():
            if summary_only:
                return []
            jobs_query = {}
            role = current_admin.get("role")
            if role != "master":
                jobs_query["company_id"] = current_admin.get("company_id")
            if role in ["admin", "recruiter", "subadmin"]:
                jobs_query["admin_id"] = current_admin["admin_id"]
            elif admin_id:
                jobs_query["admin_id"] = admin_id
            elif role in ["super_admin", "superadmin"]:
                jobs_query["admin_id"] = {"$in": _get_authorized_creator_ids(current_admin)}
            return list(jobs_collection.find(jobs_query, {"job_id": 1}))

        def _load_admins():
            return list(admins_collection.find(
                {"company_id": current_admin.get("company_id")},
                {"name": 1, "username": 1, "role": 1}
            ))

        # Parallelize independent database queries to cut latency by >50%
        stats_data, candidates_cursor, jobs, admins_in_company = await asyncio.gather(
            get_dashboard_stats(admin_id=admin_id, current_admin=current_admin),
            asyncio.to_thread(_load_dashboard_candidates),
            asyncio.to_thread(_load_jobs),
            asyncio.to_thread(_load_admins)
        )
        
        # Get AI Calling interested candidates
        apps = []
        job_ids = [j.get("job_id") for j in jobs if j.get("job_id")]
        if job_ids and not summary_only:
            try:
                apps = await asyncio.to_thread(lambda: list(job_applications_collection.find(
                    {"job_id": {"$in": job_ids}, "interest": {"$regex": "interested", "$options": "i"}},
                    {
                        "_id": 1, "job_id": 1, "name": 1, "email": 1, "score": 1, "phone": 1,
                        "status": 1, "decision": 1, "talent_pool_status": 1, "job_title": 1,
                        "applied_at": 1, "updated_at": 1, "created_at": 1,
                        "decision_by_name": 1, "decision_by_id": 1, "decision_at": 1,
                        "approved_by": 1, "approved_by_id": 1, "approved_at": 1,
                        "rejected_by": 1, "rejected_by_id": 1, "rejected_at": 1,
                        "pending_by": 1, "pending_by_id": 1, "pending_at": 1,
                        "last_action_by_name": 1, "created_by_name": 1,
                    }
                )))
            except Exception as e:
                logger.warning(f"Error fetching AI Calling candidates: {e}")
            
        admin_map, sa_prefix = _build_admin_prefix_map(admins_in_company)
        
        # Precompute session counts by candidate email
        email_counts = defaultdict(int)
        for cand_item in candidates_cursor:
            em = (cand_item.get("candidate_email") or cand_item.get("email") or "").strip().lower()
            if em:
                email_counts[em] += 1

        seen_emails = set()
        candidates_list = []
        now = datetime.now(timezone.utc)

        # Batch composite score synchronization for all completed candidates
        from app.db.mongo_db import interviews_collection, answers_collection
        from app.ai.score_rounds import compute_session_composite_score
        import json

        initial_statuses = {str(c.get("_id")): c.get("status") for c in candidates_cursor}
        all_completed_candidates = []
        needed_interview_ids = set()

        def _collect_completed_needing_scores():
            for c in candidates_cursor:
                computed_status = sync_session_status(c, now)
                if c.get("interview_mode") == "recruiter_led" or str(c.get("interview_format") or "").lower() in ("recruiter-led", "recruiter_led"):
                    continue
                if (computed_status in ("completed", "qualified") or c.get("started_at")) and (c.get("score") is None or c.get("avg_score") is None):
                    all_completed_candidates.append(c)
                    if c.get("interview_id"):
                        needed_interview_ids.add(c["interview_id"])
                    if c.get("link_id"):
                        needed_interview_ids.add(c["link_id"])

        await asyncio.to_thread(_collect_completed_needing_scores)

        if all_completed_candidates and needed_interview_ids:
            try:
                needed_ids_list = list(needed_interview_ids)
                iv_list = await asyncio.to_thread(lambda: list(interviews_collection.find(
                    {"$or": [{"id": {"$in": needed_ids_list}}, {"link_id": {"$in": needed_ids_list}}]},
                    {"id": 1, "link_id": 1, "questions": 1, "coding_round": 1, "case_study_round": 1, "interview_type": 1, "language": 1, "profile_text": 1}
                )))
                iv_map = {}
                for doc in iv_list:
                    if doc.get("id"):
                        iv_map[doc["id"]] = doc
                    if doc.get("link_id"):
                        iv_map[doc["link_id"]] = doc

                ans_list = await asyncio.to_thread(lambda: list(answers_collection.find(
                    {"interview_id": {"$in": needed_ids_list}},
                    {"interview_id": 1, "question_id": 1, "ai_score": 1}
                )))
                ans_map = defaultdict(list)
                for a in ans_list:
                    if a.get("interview_id"):
                        ans_map[a["interview_id"]].append(a)

                for c in all_completed_candidates:
                    c_link = c.get("link_id")
                    c_iv_id = c.get("interview_id")
                    iv_doc = iv_map.get(c_iv_id) or iv_map.get(c_link) or {}
                    iv_ans = ans_map.get(c_iv_id) or ans_map.get(c_link) or []

                    coding_rd = c.get("coding_round") or iv_doc.get("coding_round")
                    case_std = iv_doc.get("case_study_round")
                    iv_type = iv_doc.get("interview_type") or c.get("interview_type") or "Technical"

                    questions = iv_doc.get("questions")
                    if isinstance(questions, str):
                        try:
                            questions = json.loads(questions)
                        except Exception:
                            questions = []
                    if not questions and c.get("pre_generated_questions"):
                        try:
                            questions = json.loads(c["pre_generated_questions"])
                        except Exception:
                            questions = []

                    ctx_cs = f"Candidate's {iv_doc.get('profile_text', '')}"
                    lang_cs = iv_doc.get("language", "English")
                    fallback_s = c.get("avg_score") if c.get("avg_score") is not None else (c.get("score") or 0.0)

                    r1_s, r2_s, final_s = compute_session_composite_score(
                        interview_type=iv_type,
                        questions=questions,
                        answers=iv_ans,
                        coding_round=coding_rd,
                        case_study_round=case_std,
                        context=ctx_cs,
                        language=lang_cs,
                        fallback_score=fallback_s
                    )

                    c["round1_score"] = r1_s
                    c["round2_score"] = r2_s
                    c["avg_score"] = final_s
                    c["score"] = final_s

                    # Update MongoDB in background if db values differed
                    raw_id = c.get("_id")
                    if raw_id:
                        asyncio.create_task(asyncio.to_thread(
                            interview_sessions_collection.update_one,
                            {"_id": raw_id},
                            {"$set": {
                                "score": final_s,
                                "avg_score": final_s,
                                "round1_score": r1_s,
                                "round2_score": r2_s
                            }}
                        ))
            except Exception as sync_e:
                logger.warning(f"Error in batch composite score sync: {sync_e}")

        def _format_batch_candidates():
            mutated = False
            formatted_items = []
            for item in candidates_cursor:
                email = item.get("candidate_email") or item.get("email")
                clean_em = email.strip().lower() if email else ""
                if clean_em:
                    seen_emails.add(clean_em)
                raw_key = str(item.get("_id"))
                formatted_item, changed = _format_dashboard_candidate(item, admin_map, sa_prefix, email_counts, now, sync_status=False)
                if changed or formatted_item.get("status") != initial_statuses.get(raw_key):
                    mutated = True
                formatted_items.append(formatted_item)
            return formatted_items, mutated

        formatted_batch, status_mutated = await asyncio.to_thread(_format_batch_candidates)
        candidates_list.extend(formatted_batch)
        if status_mutated:
            await invalidate_dashboard_stats_cache(current_admin, admin_id=admin_id)
            stats_data = await get_dashboard_stats(admin_id=admin_id, current_admin=current_admin)
            
        for app in apps:
            email = app.get("email")
            if email:
                email_lower = email.strip().lower()
                if email_lower in seen_emails:
                    continue
                seen_emails.add(email_lower)
            
            app_id = str(app.get("_id"))
            score = app.get("score") or 0.0
            
            su_prefix = sa_prefix 
            c_name = app.get("name") or "CA"
            ca_prefix = c_name[:2].upper()
            cand_id = f"{sa_prefix}{su_prefix}{ca_prefix}{app_id[-4:] if len(app_id) >= 4 else app_id}"
            
            test_session = {
                "id": f"ai_call_{app_id}",
                "_id": f"ai_call_{app_id}",
                "link_id": f"ai_call_{app_id}",
                "candidate_id": cand_id,
                "candidate_name": app.get("name") or "Candidate",
                "candidate_email": app.get("email") or "",
                "candidate_phone": app.get("phone") or "",
                "interview_title": app.get("job_title") or "",
                "score": score,
                "avg_score": score,
                "created_at": app.get("applied_at") or app.get("updated_at") or datetime.now(timezone.utc).isoformat(),
                "decision": app.get("decision") or "selected",
                "decision_by_name": app.get("decision_by_name"),
                "decision_by_id": app.get("decision_by_id"),
                "decision_at": app.get("decision_at"),
                "approved_by": app.get("approved_by"),
                "approved_by_id": app.get("approved_by_id"),
                "approved_at": app.get("approved_at"),
                "rejected_by": app.get("rejected_by"),
                "rejected_by_id": app.get("rejected_by_id"),
                "rejected_at": app.get("rejected_at"),
                "pending_by": app.get("pending_by"),
                "pending_by_id": app.get("pending_by_id"),
                "pending_at": app.get("pending_at"),
                "last_action_by_name": app.get("last_action_by_name"),
                "created_by_name": app.get("created_by_name"),
                "talent_pool_status": app.get("talent_pool_status"),
                "status": "completed",
                "application_id": app_id,
                "is_deactivated": False
            }
            candidates_list.append(test_session)
            
        # ── Fetch AI calling logs from Omni Dimension API safely with Redis Caching ──
        omni_test_sessions = []
        omni_stats = {"total_calls": 0, "status": "ok"}
        
        company_id_str = str(current_admin.get("company_id") or current_admin.get("admin_id") or "master")
        omni_cache_key = f"omni:dashboard:sessions:{company_id_str}:{'summary' if summary_only else 'full'}"
        CACHE_TTL = 60  # seconds

        # 1. Check Redis cache first (avoids calling OmniDimension on every page load)
        cached_omni_data = None
        try:
            if manager.redis:
                raw_cached = await manager.redis.get(omni_cache_key)
                if raw_cached:
                    cached_omni_data = json.loads(raw_cached)
            if cached_omni_data is None:
                from app.ai.omni_dimension_client import _get_omni_cache
                c = _get_omni_cache()
                if c:
                    raw_cached = c.get(omni_cache_key)
                    if raw_cached:
                        cached_omni_data = json.loads(raw_cached)
        except Exception as cache_read_err:
            logger.debug(f"[dashboard] Omni cache read error: {cache_read_err}")
            cached_omni_data = None

        if cached_omni_data is not None and isinstance(cached_omni_data, list):
            omni_test_sessions = cached_omni_data
            omni_stats = {"total_calls": len(omni_test_sessions), "status": "cached"}
            candidates_list.extend(omni_test_sessions)
        else:
            # 2. Cache miss: Fetch from OmniDimension with strict 3.0s timeout
            try:
                def _fetch_raw_omni_logs():
                    try:
                        from app.ai.omni_dimension_client import get_omni_client
                        omni_client = get_omni_client()
                    except Exception as client_init_err:
                        logger.warning(f"[dashboard] OmniDimension client not configured or failed to init: {client_init_err}")
                        return []

                    # Get owned call IDs from local DB
                    allowed_ids = _get_authorized_creator_ids(current_admin)
                    db_query = {}
                    sess_query = {"omni_call_id": {"$exists": True, "$ne": None}}
                    if current_admin.get("role") != "master":
                        if current_admin.get("company_id"):
                            db_query["$or"] = [
                                {"company_id": str(current_admin.get("company_id"))},
                                {"admin_id": {"$in": allowed_ids}}
                            ]
                            sess_query["$or"] = [
                                {"company_id": str(current_admin.get("company_id"))},
                                {"created_by": {"$in": allowed_ids}}
                            ]
                        else:
                            db_query["admin_id"] = {"$in": allowed_ids}
                            sess_query["created_by"] = {"$in": allowed_ids}

                    try:
                        company_log_docs = list(omni_call_logs_collection.find(db_query, {"call_id": 1}))
                        owned_call_ids = {str(doc["call_id"]) for doc in company_log_docs if doc.get("call_id")}

                        session_docs = list(interview_sessions_collection.find(sess_query, {"omni_call_id": 1, "ai_call_id": 1}))
                        for doc in session_docs:
                            if doc.get("omni_call_id"):
                                owned_call_ids.add(str(doc["omni_call_id"]))
                            if doc.get("ai_call_id"):
                                owned_call_ids.add(str(doc["ai_call_id"]))
                    except Exception as db_err:
                        logger.warning(f"[dashboard] Error retrieving owned call IDs from Mongo: {db_err}")
                        owned_call_ids = set()

                    raw_calls = []
                    omni_page = 1
                    omni_page_size = 100
                    omni_max_pages = 2 if summary_only else 4

                    try:
                        while omni_page <= omni_max_pages:
                            omni_res = omni_client.call.get_call_logs(page=omni_page, page_size=omni_page_size)
                            omni_data = omni_res.get("json", omni_res) if isinstance(omni_res, dict) else {}
                            omni_page_calls = (
                                omni_data.get("call_log_data")
                                or omni_data.get("calls")
                                or omni_data.get("call_logs")
                                or omni_data.get("data")
                                or omni_data.get("results")
                                or []
                            )
                            if not isinstance(omni_page_calls, list) or not omni_page_calls:
                                break

                            for call in omni_page_calls:
                                cid = str(call.get("id") or call.get("call_id") or "")
                                if cid in owned_call_ids or current_admin.get("role") == "master":
                                    raw_calls.append(call)

                            total_omni = omni_data.get("total_records") or 0
                            if len(raw_calls) >= total_omni or len(omni_page_calls) < omni_page_size:
                                break
                            omni_page += 1

                        if summary_only:
                            raw_calls = raw_calls[:8]
                    except Exception as fetch_err:
                        logger.warning(f"[dashboard] OmniDimension get_call_logs failed: {fetch_err}")
                        return []

                    return raw_calls

                # Strict 3.0s timeout to never block request threads
                omni_calls = await asyncio.wait_for(asyncio.to_thread(_fetch_raw_omni_logs), timeout=3.0)
                omni_stats["total_calls"] = len(omni_calls)

                if omni_calls:
                    all_omni_call_ids = [str(o.get("id") or o.get("call_id") or "") for o in omni_calls if isinstance(o, dict)]
                    matching_sessions = list(interview_sessions_collection.find({"omni_call_id": {"$in": all_omni_call_ids}}))
                    session_map = {str(s["omni_call_id"]): s for s in matching_sessions if s.get("omni_call_id")}

                    api_names = [o.get("candidate_name") for o in omni_calls if isinstance(o, dict) and o.get("candidate_name")]
                    name_sessions = list(interview_sessions_collection.find({
                        "candidate_name": {"$in": api_names},
                        "company_id": current_admin.get("company_id")
                    }))
                    name_map = {
                        s["candidate_name"].lower(): s
                        for s in sorted(name_sessions, key=lambda x: x.get("created_at", ""), reverse=True)
                        if s.get("candidate_name")
                    }

                    for o_call in omni_calls:
                        if not isinstance(o_call, dict):
                            continue
                        try:
                            call_id = str(o_call.get("id") or o_call.get("call_id") or o_call.get("_id") or "")

                            extracted = o_call.get("extracted_variables") or {}
                            if isinstance(extracted, str):
                                try:
                                    import json as _json
                                    extracted = _json.loads(extracted)
                                except Exception:
                                    extracted = {}
                            c_name = (
                                extracted.get("full_name")
                                or o_call.get("candidate_name")
                                or o_call.get("user_name")
                                or o_call.get("to_number")
                                or "CA"
                            )

                            creator_id = o_call.get("admin_id")
                            creator = admin_map.get(str(creator_id)) if (creator_id and admin_map) else None
                            su_prefix = (creator.get("name") or creator.get("username") or "AD")[:2].upper() if creator else sa_prefix
                            ca_prefix = c_name[:2].upper()
                            cand_id = f"{sa_prefix}{su_prefix}{ca_prefix}{call_id[-4:] if len(call_id) >= 4 else call_id}"

                            matched_session = session_map.get(call_id) or name_map.get(c_name.lower())
                            cand_email = matched_session.get("candidate_email") or matched_session.get("email") if matched_session else o_call.get("phone_number", "")
                            cand_phone = matched_session.get("candidate_phone") or matched_session.get("phone") if matched_session else o_call.get("to_number", "")
                            int_title = matched_session.get("job_title") or matched_session.get("interview_title") if matched_session else extracted.get("current_role") or ""

                            raw_score = o_call.get("cqs_score")
                            try:
                                score = float(raw_score) if raw_score else 0.0
                            except (ValueError, TypeError):
                                score = 0.0

                            raw_status = o_call.get("call_status") or o_call.get("status") or "initiated"
                            status_remap = {"initiated": "pending", "completed": "completed", "failed": "expired", "no-answer": "expired"}
                            mapped_status = status_remap.get(raw_status, "pending")

                            raw_created = o_call.get("time_of_call") or o_call.get("created_at")
                            if raw_created and isinstance(raw_created, str) and "/" in raw_created:
                                try:
                                    parsed_dt = datetime.strptime(raw_created, "%m/%d/%Y %H:%M:%S").replace(tzinfo=timezone.utc)
                                    created_at_iso = parsed_dt.isoformat()
                                except Exception:
                                    created_at_iso = datetime.now(timezone.utc).isoformat()
                            else:
                                created_at_iso = raw_created if isinstance(raw_created, str) else datetime.now(timezone.utc).isoformat()

                            test_session = {
                                "id": f"ai_call_omni_{call_id}",
                                "_id": f"ai_call_omni_{call_id}",
                                "link_id": f"ai_call_omni_{call_id}",
                                "candidate_id": cand_id,
                                "candidate_name": c_name if c_name not in ("CA", "Unknown") else "AI Calling Profile",
                                "candidate_email": cand_email or "",
                                "candidate_phone": cand_phone or "",
                                "interview_title": int_title,
                                "score": score,
                                "avg_score": score,
                                "created_at": created_at_iso,
                                "created_by": creator_id,
                                "decision": "selected" if score > 50 else "rejected",
                                "status": mapped_status,
                                "is_deactivated": False
                            }
                            omni_test_sessions.append(test_session)
                        except Exception as item_err:
                            logger.warning(f"[dashboard] Skipping malformed Omni call: {item_err}")
                            continue

                candidates_list.extend(omni_test_sessions)

                # Store in Redis cache for 60 seconds
                try:
                    if manager.redis:
                        await manager.redis.setex(omni_cache_key, CACHE_TTL, json.dumps(omni_test_sessions))
                    else:
                        from app.ai.omni_dimension_client import _get_omni_cache
                        c = _get_omni_cache()
                        if c:
                            c.setex(omni_cache_key, CACHE_TTL, json.dumps(omni_test_sessions))
                except Exception as cache_write_err:
                    logger.debug(f"[dashboard] Omni cache write error: {cache_write_err}")

            except asyncio.TimeoutError:
                logger.warning("[dashboard] OmniDimension fetch timed out (3.0s limit) — caching empty result and returning local dashboard data")
                omni_stats = {"total_calls": 0, "status": "timeout"}
                # Cache empty list for 30s to prevent hammering a slow Omni API on every refresh
                try:
                    if manager.redis:
                        await manager.redis.setex(omni_cache_key, 30, json.dumps([]))
                except Exception:
                    pass
            except Exception as omni_err:
                logger.warning(f"[dashboard] OmniDimension fetch failed: {omni_err} — returning empty stats")
                omni_stats = {"total_calls": 0, "status": "unavailable", "error": str(omni_err)}



        live_summary = await compute_live_sessions_summary(current_admin, admin_id=admin_id)
        live_sessions = live_summary["liveSessions"]
        ongoing_monitored_count = live_summary["ongoingMonitoredCount"]
        ongoing_live_count = live_summary["ongoingLiveCount"]
        ongoing_alert_count = live_summary["ongoingAlertCount"]
        ongoing_speaking_count = live_summary["ongoingSpeakingCount"]
        ongoing_coding_count = live_summary["ongoingCodingCount"]

        credit_reqs = []
        if current_admin.get("role") in ["master", "super_admin"]:
            credit_filter = {"status": "pending"}
            if current_admin.get("role") != "master":
                credit_filter["company_id"] = current_admin.get("company_id")
            reqs = await asyncio.to_thread(
                lambda: list(credit_requests_collection.find(credit_filter).sort("created_at", -1))
            )
            for r in reqs:
                r["id"] = str(r["_id"])
                r["_id"] = str(r["_id"])
                credit_reqs.append(r)
                
        res_payload = {
            "dbStats": stats_data,
            "candidates": candidates_list,
            "omni_stats": omni_stats,
            "liveSessions": live_sessions,
            "ongoingMonitoredCount": ongoing_monitored_count,
            "ongoingLiveCount": ongoing_live_count,
            "ongoingAlertCount": ongoing_alert_count,
            "ongoingSpeakingCount": ongoing_speaking_count,
            "ongoingCodingCount": ongoing_coding_count,
            "creditRequests": credit_reqs
        }

        # Cache response for 5 seconds to eliminate lag on page navigation
        if manager.redis:
            try:
                await manager.redis.set(cache_key, json.dumps(res_payload), ex=5)
            except Exception:
                pass
        else:
            _LOCAL_DASH_AGG_CACHE[cache_key] = (time.monotonic(), res_payload)

        return jsonable_encoder(res_payload)
    except Exception as e:
        logger.error(f"[dashboard] Unexpected error in get_dashboard_aggregated_data: {e}", exc_info=True)
        if "stats_data" in locals():
            return jsonable_encoder({
                "dbStats": stats_data,
                "candidates": locals().get("candidates_list", []),
                "omni_stats": locals().get("omni_stats", {}),
                "liveSessions": locals().get("liveSessions", []),
                "ongoingMonitoredCount": 0,
                "ongoingLiveCount": 0,
                "ongoingAlertCount": 0,
                "ongoingSpeakingCount": 0,
                "ongoingCodingCount": 0,
                "creditRequests": []
            })
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/admin/dashboard-records")
@router.get("/api/admin/dashboard-records")
async def get_dashboard_records(
    filter_type: str,
    admin_id: Optional[str] = None,
    current_admin: dict = Depends(get_current_admin_details),
):
    """Return all matching dashboard KPI/action-item records without the 1000-row overview cap."""
    normalized_filter = (filter_type or "").strip().lower()
    valid_filters = {"pending", "expired", "live", "started", "completed", "rejected", "high_scores", "alerts"}
    if normalized_filter not in valid_filters:
        raise HTTPException(status_code=400, detail=f"Unsupported filter_type: {filter_type}")

    base_filter = await asyncio.to_thread(_build_dashboard_session_filter, current_admin, admin_id)
    now = datetime.now(timezone.utc)

    query: Dict[str, Any] = {**base_filter}
    if normalized_filter == "pending":
        query["status"] = "pending"
    elif normalized_filter == "expired":
        query["$or"] = [
            {"status": "expired"},
            {"status": "pending", "expires_at": {"$ne": None}},
            {"status": "pending", "last_heartbeat_at": {"$ne": None}},
        ]
    elif normalized_filter in ("live", "started", "alerts"):
        query["status"] = "started"
    elif normalized_filter == "completed":
        query["status"] = "completed"
    elif normalized_filter == "rejected":
        query["decision"] = "rejected"
    elif normalized_filter == "high_scores":
        query["$or"] = [{"score": {"$gte": 80}}, {"avg_score": {"$gte": 80}}]

    def _load_and_format():
        rows = list(interview_sessions_collection.find(query, DASHBOARD_CANDIDATE_PROJECTION).sort("created_at", -1))
        admins_in_company = list(admins_collection.find(
            {"company_id": current_admin.get("company_id")},
            {"name": 1, "username": 1, "role": 1},
        ))
        admin_map, sa_prefix = _build_admin_prefix_map(admins_in_company)
        mutated = False
        formatted = []
        for row in rows:
            item, changed = _format_dashboard_candidate(row, admin_map, sa_prefix, None, now, sync_status=True)
            if changed:
                mutated = True
            formatted.append(item)
        return formatted, mutated

    records, status_mutated = await asyncio.to_thread(_load_and_format)

    if normalized_filter in ("live", "alerts"):
        snapshots = await _load_live_snapshots([r.get("link_id", "") for r in records if r.get("link_id")])
        enriched = []
        for r in records:
            snap = snapshots.get(r.get("link_id", ""), {})
            online = False
            if snap.get("ts"):
                try:
                    ts_dt = datetime.fromisoformat(snap["ts"].replace("Z", "+00:00"))
                    online = (now - ts_dt).total_seconds() < 60
                except Exception:
                    pass
            alerts_count = int(snap.get("proctoring_alerts", 0) or 0)
            r["online"] = online
            r["proctoring_alerts"] = alerts_count
            st = (r.get("status") or "").lower()
            if normalized_filter == "alerts" and alerts_count > 0:
                enriched.append(r)
            elif normalized_filter == "live" and (st == "started" or online):
                enriched.append(r)
        records = enriched
    elif normalized_filter == "pending":
        records = [r for r in records if (r.get("status") or "").lower() == "pending"]
    elif normalized_filter == "expired":
        records = [r for r in records if (r.get("status") or "").lower() == "expired"]
    elif normalized_filter == "started":
        records = [r for r in records if (r.get("status") or "").lower() == "started"]
    elif normalized_filter == "completed":
        records = [r for r in records if (r.get("status") or "").lower() == "completed"]
    elif normalized_filter == "rejected":
        records = [r for r in records if (r.get("decision") or "").lower() == "rejected"]
    elif normalized_filter == "high_scores":
        records = [r for r in records if float(r.get("score") or r.get("avg_score") or 0) >= 80]

    if status_mutated:
        await invalidate_dashboard_stats_cache(current_admin, admin_id=admin_id)
        await _invalidate_dash_agg_cache(current_admin, admin_id=admin_id)

    return jsonable_encoder({
        "records": records,
        "total": len(records),
        "status_updated": status_mutated,
    })

