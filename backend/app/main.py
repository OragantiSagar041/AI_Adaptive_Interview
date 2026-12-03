"""
app/main.py — FastAPI application factory.

This is the only place that:
  - Creates the FastAPI instance
  - Registers all middleware
  - Mounts all routers
  - Wires up startup/shutdown events

All business logic lives in services.py, routes.py, and tasks.py.
"""

import sys
import os
from dotenv import load_dotenv

_env_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env")
if os.path.exists(_env_path):
    load_dotenv(dotenv_path=_env_path)
else:
    load_dotenv()

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

import time
import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
import firebase_admin
from firebase_admin import auth
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
import traceback
from datetime import datetime, timezone
from starlette.middleware.base import BaseHTTPMiddleware

# ---------------------------------------------------------------------------
# Internal routers & modules
# ---------------------------------------------------------------------------
from app.routes.admin_dashboard import router as admin_dashboard_router
from app.routes.ai_calls import router as ai_calls_router
from app.routes.auth import router as auth_router
from app.routes.candidates import router as candidates_router
from app.routes.projects import router as projects_router
from app.routes.coding_chat import router as coding_chat_router
from app.routes.credits import router as credits_router
from app.routes.demo import router as demo_router
from app.routes.interview import router as interview_router
from app.routes.jobs import router as jobs_router
from app.routes.livekit_routes import router as livekit_router
from app.routes.master import router as master_router
from app.routes.master_admins import router as master_admins_router
from app.routes.notes_superadmin2 import router as notes_superadmin2_router
from app.routes.notifications import router as notifications_router
from app.routes.payments import router as payments_router
from app.routes.session_complete import router as session_complete_router
from app.routes.superadmin import router as superadmin_router
from app.routes.voice_tts import router as voice_tts_router
from app.routes.ws_dashboard import router as ws_dashboard_router
from app.routes.debug_routes import router as debug_router
from app.routes.plans_routes import router as plans_router
from app.routes.platform import router as platform_router

from app.routes.conversation_flow import router as conversation_flow_router
from app.routes.omni_sync import router as omni_sync_router
from app.routes.translation import router as translation_router
import app.services.transcription as transcription                # Voice transcription sub-router
from app.routes import voice_routes     # WebRTC voice routes
from app.core import config

# ---------------------------------------------------------------------------
# Application factory
# ---------------------------------------------------------------------------
from pymongo import ASCENDING, DESCENDING
from app.db.mongo_db import (
    interview_sessions_collection,
    security_logs_collection,
    security_policies_collection,
    crash_logs_collection,
)

from app.core.config import init_firebase_admin
init_firebase_admin()

# ---------------------------------------------------------------------------
# Redis singleton — created ONCE at module load, reused by every request.
# Creating Redis.from_url() inside dispatch() was adding connection overhead
# on every single API call. A module-level client is thread-safe for read/write.
# ---------------------------------------------------------------------------
import os
import redis as _redis_module

_REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6379/0")
_TRUST_PROXY_HEADERS = os.environ.get("TRUST_PROXY_HEADERS", "false").lower() == "true"
_last_rate_limit_cleanup = 0.0
try:
    # socket_connect_timeout: max seconds to wait for TCP connection
    # socket_timeout: max seconds to wait for any command response (incl. PING)
    import ssl as _ssl
    _redis_kwargs = {
        "socket_connect_timeout": 2,
        "socket_timeout": 2,
        "protocol": 2,
    }
    if _REDIS_URL.startswith("rediss://"):
        _redis_kwargs["ssl_cert_reqs"] = _ssl.CERT_NONE

    _redis_client = _redis_module.Redis.from_url(_REDIS_URL, **_redis_kwargs)
    _redis_client.ping()  # verify Redis is reachable at startup
except Exception as _re_err:
    # Catch any Redis error or timeout without crashing startup.
    print(f"WARNING: Redis unavailable at startup ({_re_err}) — falling back to in-memory rate limiting.")
    _redis_client = None

from app.core.routes_core import startup_event_cloudinary, startup_event_db_and_email

@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Initializing MongoDB Indexes...")
    try:
        interview_sessions_collection.create_index([("company_id", ASCENDING), ("status", ASCENDING)])
        interview_sessions_collection.create_index([("company_id", ASCENDING), ("created_at", DESCENDING)])
        interview_sessions_collection.create_index([("company_id", ASCENDING), ("created_by", ASCENDING), ("status", ASCENDING)])
        interview_sessions_collection.create_index([("company_id", ASCENDING), ("created_by", ASCENDING), ("created_at", DESCENDING)])
        interview_sessions_collection.create_index([("company_id", ASCENDING), ("is_deactivated", ASCENDING), ("created_at", DESCENDING)])
        interview_sessions_collection.create_index([("company_id", ASCENDING), ("created_by", ASCENDING), ("is_deactivated", ASCENDING), ("created_at", DESCENDING)])
        interview_sessions_collection.create_index([("omni_call_id", ASCENDING)], sparse=True)
        interview_sessions_collection.create_index([("candidate_name", ASCENDING), ("company_id", ASCENDING)])
        interview_sessions_collection.create_index([("company_id", ASCENDING), ("decision", ASCENDING), ("created_at", DESCENDING)])
        interview_sessions_collection.create_index([("company_id", ASCENDING), ("created_by", ASCENDING), ("decision", ASCENDING), ("created_at", DESCENDING)])
        interview_sessions_collection.create_index([("link_id", ASCENDING)], unique=True)
        # Security indexes for fast queries
        security_logs_collection.create_index([("timestamp", DESCENDING)])
        security_logs_collection.create_index([("event_type", ASCENDING), ("timestamp", DESCENDING)])
        security_policies_collection.create_index([("_id", ASCENDING)])
        print("MongoDB Indexes Initialized Successfully!")
    except Exception as e:
        print(f"Failed to initialize indexes: {e}")
        
    startup_event_cloudinary()
    await startup_event_db_and_email()
    await voice_routes.start_realtime_services()

    # Automatically recover and score any past delayed answers in the background
    try:
        import threading
        from app.tasks import requeue_delayed_answer_scoring
        threading.Thread(target=requeue_delayed_answer_scoring, daemon=True).start()
    except Exception as _e:
        print(f"Warning: Failed to launch answer scoring recovery thread: {_e}")
    try:
        yield
    finally:
        await voice_routes.stop_realtime_services()

app = FastAPI(
    title="HireIQ AI Interview Platform",
    description="Backend API for HireIQ AI-powered interviews",
    version="2.0.0",
    lifespan=lifespan,
    root_path=os.getenv("FASTAPI_ROOT_PATH", ""),
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    error_details = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "method": request.method,
        "url": str(request.url),
        "error_type": type(exc).__name__,
        "error_message": str(exc),
        "stack_trace": traceback.format_exc(),
        "status": "unresolved"
    }
    try:
        crash_logs_collection.insert_one(error_details)
    except:
        pass
    
    origin = request.headers.get("origin")
    cors_headers = {}
    if origin:
        cors_headers["Access-Control-Allow-Origin"] = origin
        cors_headers["Access-Control-Allow-Credentials"] = "true"
        cors_headers["Access-Control-Allow-Methods"] = "*"
        cors_headers["Access-Control-Allow-Headers"] = "*"

    # We still want to raise the normal HTTPException if it was one
    from fastapi.exceptions import HTTPException
    if isinstance(exc, HTTPException):
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail}, headers=cors_headers)
        
    return JSONResponse(status_code=500, content={"detail": "Internal Server Error"}, headers=cors_headers)


import re
_API_PREFIX_RE = re.compile(r"^(?:/api)+(?=/|$)")


class RateLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        global _last_rate_limit_cleanup
        # Live monitor polling/heartbeats are intentionally frequent and low-risk.
        norm_path = _API_PREFIX_RE.sub("", request.url.path) or "/"
        if norm_path in config.RATE_LIMIT_EXEMPT_PATHS or norm_path.startswith(config.RATE_LIMIT_EXEMPT_PREFIXES):
            return await call_next(request)

        x_forwarded_for = request.headers.get("x-forwarded-for")
        client_ip = x_forwarded_for.split(",")[0].strip() if x_forwarded_for else (request.client.host if request.client else "unknown")
        if _TRUST_PROXY_HEADERS:
            real_ip = request.headers.get("x-real-ip", "").strip()
            forwarded_for = request.headers.get("x-forwarded-for", "")
            # ALB/AWS uses X-Forwarded-For as the source of truth, prioritize it over X-Real-IP which is often poisoned by local proxies.
            extracted_ff = forwarded_for.split(",")[0].strip() if forwarded_for else ""
            client_ip = extracted_ff or real_ip or client_ip

        # Normalize a trailing slash so duplicate FastAPI route spellings cannot
        # bypass the stricter bucket (for example /start-interview/).
        path = request.url.path.rstrip("/") or "/"
        if path == "/api/public/jobs/parse-resume":
            request_limit = config.PUBLIC_RESUME_RATE_LIMIT
            bucket = "public-resume"
        elif path in config.EXPENSIVE_RATE_LIMIT_PATHS:
            request_limit = config.EXPENSIVE_RATE_LIMIT
            bucket = "expensive"
        else:
            request_limit = config.RATE_LIMIT
            bucket = "general"

        try:
            if _redis_client is None:
                raise _redis_module.exceptions.ConnectionError("Redis not available")
            key = f"rl:{bucket}:{client_ip}"
            def _pipeline_rate_limit():
                count = _redis_client.incr(key)
                if count == 1:
                    _redis_client.expire(key, config.RATE_LIMIT_WINDOW)
                return count
            count = await asyncio.to_thread(_pipeline_rate_limit)
            if count > request_limit:
                return JSONResponse(status_code=429, content={"detail": "Too many requests. Please slow down."})
        except _redis_module.exceptions.RedisError:
            # Fallback: in-memory rate limiting (local dev / Redis down)
            now = time.time()
            if now - _last_rate_limit_cleanup >= config.RATE_LIMIT_WINDOW:
                cutoff = now - config.RATE_LIMIT_WINDOW
                for existing_key, timestamps in list(config.request_counts.items()):
                    recent = [timestamp for timestamp in timestamps if timestamp >= cutoff]
                    if recent:
                        config.request_counts[existing_key] = recent
                    else:
                        config.request_counts.pop(existing_key, None)
                _last_rate_limit_cleanup = now
            memory_key = f"{bucket}:{client_ip}"
            if memory_key not in config.request_counts and len(config.request_counts) >= 50_000:
                return JSONResponse(status_code=429, content={"detail": "Rate limiter is at capacity. Please retry shortly."})
            if memory_key not in config.request_counts:
                config.request_counts[memory_key] = []
            config.request_counts[memory_key] = [ts for ts in config.request_counts[memory_key] if now - ts < config.RATE_LIMIT_WINDOW]
            if len(config.request_counts[memory_key]) >= request_limit:
                return JSONResponse(status_code=429, content={"detail": "Too many requests. Please slow down. (Local Mode)"})
            config.request_counts[memory_key].append(now)
        return await call_next(request)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        if not request.url.path.startswith("/api/public/"):
            response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault(
            "Permissions-Policy",
            "camera=(self), microphone=(self), display-capture=(self), geolocation=()",
        )
        if os.getenv("ENV", "local").lower() == "production":
            response.headers.setdefault(
                "Strict-Transport-Security",
                "max-age=31536000; includeSubDomains",
            )
        return response

from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware
from starlette.types import ASGIApp, Scope, Receive, Send

class ApiNormalizationMiddleware:
    """
    Normalizes request paths to guarantee seamless routing between frontend and backend:
    1. Collapses duplicate /api prefixes (/api/api/... -> /api/...) caused by
       combining API_BASE_URL (https://hireiq.co.in/api) with /api/... endpoints.
    2. Works for both HTTP and WebSocket connections.
    """
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket"):
            path = scope.get("path", "")
            if "/api/api" in path:
                while "/api/api" in path:
                    path = path.replace("/api/api", "/api")
                scope["path"] = path
                if "raw_path" in scope:
                    scope["raw_path"] = path.encode("utf-8")
        await self.app(scope, receive, send)

# --- Middleware ---
# Middlewares are executed top-down. We want CORSMiddleware to be the outermost (last added)
app.add_middleware(ProxyHeadersMiddleware, trusted_hosts="*")
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(RateLimitMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(ApiNormalizationMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "https://localhost:3000",
        "http://127.0.0.1:3000",
        "https://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "https://ai-adaptive-interview.vercel.app",
        "https://www.hireiq.co.in",
        "https://hireiq.co.in",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "https://hire-ai-iq.netlify.app",
        "http://sb-lb-1304167006.us-east-1.elb.amazonaws.com",
    ],
    allow_origin_regex=os.getenv("CORS_ORIGIN_REGEX") or r"^https?://.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Local uploads are a development fallback only. Production recordings are
# private Cloudinary assets and must never be exposed by an unauthenticated
# static-file mount.
import os as _os
_backend_dir = _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))
_uploads_dir = _os.path.join(_backend_dir, "uploads")
if not _os.path.isdir(_uploads_dir) and _os.path.isdir("uploads"):
    _uploads_dir = _os.path.abspath("uploads")

if _os.getenv("ENV", "local") != "production" and _os.path.isdir(_uploads_dir):
    app.mount("/uploads", StaticFiles(directory=_uploads_dir), name="uploads")

# Subscription Management — dedicated modular router
from app.routes.subscription import router as subscription_router
from app.routes.subscription import router_superadmin as subscription_superadmin_router

# --- Routers ---
# Mount routers with both default and /api prefixes so all routes are reachable
# whether requested locally or via reverse proxy in production (e.g. AWS ALB).
_dual_prefix_routers = [
    admin_dashboard_router,
    ai_calls_router,
    auth_router,
    candidates_router,
    coding_chat_router,
    credits_router,
    demo_router,
    interview_router,
    jobs_router,
    livekit_router,
    master_router,
    master_admins_router,
    notes_superadmin2_router,
    notifications_router,
    payments_router,
    session_complete_router,
    superadmin_router,
    voice_tts_router,
    ws_dashboard_router,
    debug_router,
    plans_router,
    conversation_flow_router,
    omni_sync_router,
    transcription.router,
    voice_routes.router,
    translation_router,
    subscription_router,
    subscription_superadmin_router,
]

for _r in _dual_prefix_routers:
    app.include_router(_r)
    if not getattr(_r, "prefix", "").startswith("/api"):
        app.include_router(_r, prefix="/api")

app.include_router(projects_router, prefix="/api/projects", tags=["Projects"])
app.include_router(projects_router, prefix="/projects", tags=["Projects"])
app.include_router(platform_router, prefix="/api/platform", tags=["Platform Settings"])
app.include_router(platform_router, prefix="/platform", tags=["Platform Settings"])

from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError

@app.exception_handler(RequestValidationError)
def validation_exception_handler(request, exc):
    config.LAST_422_ERROR = {"errors": exc.errors(), "path": request.url.path}
    print(f"Validation error on {request.url.path}: {exc.errors()}")
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(exc.errors())})

# ---------------------------------------------------------------------------
# Health / root
# ---------------------------------------------------------------------------

@app.get("/")
def root():
    return {"status": "ok", "service": "HireIQ Backend"}


@app.get("/api/health")
@app.get("/health")
def health():
    return {"status": "healthy"}
