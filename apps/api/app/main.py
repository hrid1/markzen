from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

from app.config import settings
from app.db import engine
from app.modules import attachments, auth, projects, tasks, widget
from app.security import COOKIE, REFRESH

app = FastAPI(title="Markzen API", version="1.0.0")
SAFE = {"GET", "HEAD", "OPTIONS"}


def widget_origin(key: str, origin: str) -> bool:
    with engine.connect() as db:
        project = widget.public_project(db, key)
        return project is not None and projects.allowed_origin(db, project, origin)


@app.middleware("http")
async def request_policy(
    request: Request, call: Callable[[Request], Awaitable[Response]]
) -> Response:
    path = request.url.path
    origin = request.headers.get("origin", "")
    widget_route = path.startswith("/api/v1/widget/")
    dashboard = origin == settings.dashboard_origin
    allowed = dashboard
    if widget_route:
        key = request.query_params.get("project", "")
        allowed = bool(
            origin and 12 <= len(key) <= 64 and await run_in_threadpool(widget_origin, key, origin)
        )
    if request.method == "OPTIONS" and request.headers.get("access-control-request-method"):
        response = Response(status_code=204 if allowed else 403)
    elif (
        request.method not in SAFE
        and not widget_route
        and (
            COOKIE in request.cookies
            or REFRESH in request.cookies
            or path.startswith("/api/v1/auth/")
        )
        and not dashboard
    ):
        response = JSONResponse({"detail": "Untrusted request origin"}, status_code=403)
    else:
        limit = 9 * 1024 * 1024 if path.startswith("/api/v1/attachments/local/") else 128 * 1024
        length = request.headers.get("content-length")
        if (length and (not length.isdecimal() or len(length) > 10 or int(length) > limit)) or (
            not length
            and request.headers.get("transfer-encoding")
            and not path.startswith("/api/v1/attachments/local/")
        ):
            response = JSONResponse({"detail": "Request body too large"}, status_code=413)
        else:
            response = await call(request)
    if allowed:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, PUT, DELETE, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
        if dashboard and not widget_route:
            response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Vary"] = "Origin"
    response.headers.setdefault("Cache-Control", "no-store")
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


for router in (auth.router, projects.router, tasks.router, widget.router, attachments.router):
    app.include_router(router, prefix="/api/v1")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready")
def readiness() -> Response:
    try:
        with engine.connect() as db:
            db.execute(text("SELECT 1 FROM alembic_version LIMIT 1")).scalar_one()
    except Exception:
        return JSONResponse({"status": "not_ready"}, status_code=503)
    return JSONResponse({"status": "ready"})
