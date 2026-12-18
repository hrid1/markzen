import secrets
from datetime import timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select, update
from sqlalchemy.engine import Connection, RowMapping

from app.contracts import (
    AccessToken,
    Appearance,
    Comment,
    CommentInput,
    FeedbackInput,
    GuestLogin,
    Pin,
    Task,
)
from app.db import DB, now, required, uid
from app.modules.projects import allowed_origin
from app.modules.tasks import add_comment, feedback_pins, save_feedback
from app.schema import comments, guests, invitations, projects, tasks
from app.security import bearer, clean_url, client_key, digest, rate_limit

router = APIRouter(prefix="/widget", tags=["Widget"])
ProjectKey = Annotated[str, Query(alias="project", min_length=12, max_length=64)]


def public_project(db: Connection, key: str) -> RowMapping | None:
    return (
        db.execute(
            select(projects).where(
                projects.c.public_project_key == key, projects.c.status == "active"
            )
        )
        .mappings()
        .first()
    )


def widget_project(db: DB, project: ProjectKey, request: Request) -> RowMapping:
    row = public_project(db, project)
    if row is None or not allowed_origin(db, row, request.headers.get("origin")):
        raise HTTPException(403, "This site is not allowed to use this Markzen widget")
    return row


WidgetProject = Annotated[RowMapping, Depends(widget_project)]


def guest_session(db: DB, project: WidgetProject, request: Request) -> RowMapping:
    token = bearer(request)
    if not token or len(token) > 180:
        raise HTTPException(401, "Open a valid guest invitation")
    result = (
        db.execute(
            select(guests).where(
                guests.c.digest == digest(token),
                guests.c.project_id == project["id"],
                guests.c.expires_at > now(),
                guests.c.origin == request.headers.get("origin"),
            )
        )
        .mappings()
        .first()
    )
    if result is None:
        raise HTTPException(401, "Guest session expired or invalid")
    return result


Guest = Annotated[RowMapping, Depends(guest_session)]


@router.get("/config", response_model=Appearance)
def configuration(project: WidgetProject) -> Appearance:
    return Appearance.model_validate(project["appearance"])


@router.post("/session", response_model=AccessToken)
def open_session(data: GuestLogin, db: DB, project: WidgetProject, request: Request) -> AccessToken:
    rate_limit(f"guest:{client_key(request)}:{project['id']}", 15, 300)
    invitation = (
        db.execute(
            select(invitations)
            .where(
                invitations.c.digest == digest(data.token),
                invitations.c.role == "guest",
                invitations.c.project_id == project["id"],
                invitations.c.expires_at > now(),
            )
            .with_for_update()
        )
        .mappings()
        .first()
    )
    if invitation is None:
        raise HTTPException(400, "Invitation expired or invalid")
    token = secrets.token_urlsafe(32)
    origin = request.headers["origin"]
    ttl = min(3600, int((invitation["expires_at"] - now()).total_seconds()))
    if ttl < 1:
        raise HTTPException(400, "Invitation expired or invalid")
    values = dict(digest=digest(token), expires_at=now() + timedelta(seconds=ttl), name=data.name)
    existing = db.execute(
        select(guests.c.id).where(
            guests.c.invitation_id == invitation["id"], guests.c.origin == origin
        )
    ).scalar_one_or_none()
    if existing:
        db.execute(update(guests).where(guests.c.id == existing).values(**values))
    else:
        db.execute(
            guests.insert().values(
                id=uid(),
                project_id=project["id"],
                invitation_id=invitation["id"],
                origin=origin,
                **values,
            )
        )
    return AccessToken(access_token=token, expires_in=ttl)


@router.post("/feedback", response_model=Task, status_code=201)
def submit(data: FeedbackInput, db: DB, guest: Guest, request: Request) -> Task:
    rate_limit(f"widget-feedback:{guest['id']}", 40, 3600)
    if (
        data.context
        and clean_url(data.context.pageUrl, origin_only=True) != request.headers["origin"]
    ):
        raise HTTPException(422, "Feedback page is outside the website origin")
    return save_feedback(db, guest["project_id"], data, source="widget", guest_id=guest["id"])


@router.get("/pins", response_model=list[Pin])
def pins(db: DB, guest: Guest, page_url: str = Query(max_length=2048)) -> list[Pin]:
    return feedback_pins(db, guest["project_id"], page_url, guest["id"])


def guest_task(db: Connection, guest: RowMapping, task_id: UUID) -> RowMapping:
    return required(
        db.execute(
            select(tasks).where(
                tasks.c.id == str(task_id),
                tasks.c.project_id == guest["project_id"],
                tasks.c.reporter_guest_id == guest["id"],
                tasks.c.archived_at.is_(None),
            )
        )
        .mappings()
        .first()
    )


@router.get("/tasks/{task_id}/comments", response_model=list[Comment])
def thread(task_id: UUID, db: DB, guest: Guest) -> list[Comment]:
    guest_task(db, guest, task_id)
    return [
        Comment.model_validate(row)
        for row in db.execute(
            select(comments)
            .where(
                comments.c.task_id == str(task_id),
                comments.c.visibility == "public",
            )
            .order_by(comments.c.created_at)
            .limit(150)
        ).mappings()
    ]


@router.post("/tasks/{task_id}/comments", response_model=Comment, status_code=201)
def comment(task_id: UUID, data: CommentInput, db: DB, guest: Guest) -> Comment:
    rate_limit(f"widget-comment:{guest['id']}", 40, 3600)
    task = guest_task(db, guest, task_id)
    return add_comment(db, task, CommentInput(content=data.content), guest_id=guest["id"])
