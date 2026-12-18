from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import insert, or_, select, update
from sqlalchemy.engine import Connection, RowMapping

from app.config import settings
from app.contracts import (
    Activity,
    Comment,
    CommentInput,
    FeedbackDetail,
    FeedbackInput,
    Move,
    Notice,
    Ok,
    Pin,
    Task,
    TaskInput,
    TaskPatch,
)
from app.db import DB, now, required, uid
from app.modules.projects import privileged, project_access, workspace_role
from app.schema import (
    activity,
    comments,
    feedback,
    members,
    notices,
    project_members,
    projects,
    submissions,
    tasks,
    users,
)
from app.security import FeedbackUser, User, clean_url

router = APIRouter(tags=["Tasks and feedback"])


def log(db: Connection, task_id: str, actor_id: str | None, action: str) -> None:
    db.execute(
        activity.insert().values(id=uid(), task_id=task_id, actor_id=actor_id, action=action)
    )


def notify(
    db: Connection, task_id: str, user_id: str | None, actor_id: str | None, kind: str
) -> None:
    if user_id and user_id != actor_id:
        db.execute(notices.insert().values(id=uid(), task_id=task_id, user_id=user_id, type=kind))
        email = db.execute(
            select(users.c.email).where(
                users.c.id == user_id,
                users.c.notifications_email.is_(True),
                users.c.email_verified_at.is_not(None),
            )
        ).scalar_one_or_none()
        if email is not None:
            db.info.get("markzen_notice_mail", []).append(
                (
                    email,
                    "Markzen task update",
                    f"Open your Markzen inbox: {settings.dashboard_origin}/",
                )
            )


def task_access(db: Connection, task_id: str, user_id: str, *, write: bool = False) -> RowMapping:
    task = required(db.execute(select(tasks).where(tasks.c.id == task_id)).mappings().first())
    project_access(db, task["project_id"], user_id, write=write)
    return task


def locked_project(db: Connection, project_id: str) -> RowMapping:
    row = required(
        db.execute(select(projects).where(projects.c.id == project_id).with_for_update())
        .mappings()
        .first()
    )
    if row["status"] != "active":
        raise HTTPException(409, "Archived projects are read-only")
    return row


def normalize_assignee(db: Connection, project_id: str, values: dict[str, object]) -> None:
    assignee = values.get("assignee_id")
    if assignee:
        try:
            project_access(db, project_id, str(assignee))
        except HTTPException as error:
            raise HTTPException(422, "Choose a project member as assignee") from error
        values["assignee_id"] = str(assignee)


def create_task(
    db: Connection,
    project: RowMapping,
    data: TaskInput,
    source: str,
    user_id: str | None,
    guest_id: str | None = None,
) -> RowMapping:
    values: dict[str, object] = data.model_dump()
    normalize_assignee(db, project["id"], values)
    number = (
        db.execute(
            update(projects)
            .where(projects.c.id == project["id"])
            .values(
                next_task=projects.c.next_task + 1,
            )
            .returning(projects.c.next_task)
        ).scalar_one()
        - 1
    )
    task_id = uid()
    row = (
        db.execute(
            tasks.insert()
            .values(
                **values,
                id=task_id,
                workspace_id=project["workspace_id"],
                project_id=project["id"],
                task_number=number,
                position=number * 1024,
                source=source,
                reporter_user_id=user_id,
                reporter_guest_id=guest_id,
                resolved_at=now() if data.status == "Done" else None,
            )
            .returning(tasks)
        )
        .mappings()
        .one()
    )
    log(db, task_id, user_id, "created")
    notify(db, task_id, row["assignee_id"], user_id, "assigned")
    return row


def save_feedback(
    db: Connection,
    project_id: str,
    data: FeedbackInput,
    *,
    source: Literal["extension", "widget"],
    user_id: str | None = None,
    guest_id: str | None = None,
) -> Task:
    project = locked_project(db, project_id)
    actor = f"user:{user_id}" if user_id else f"guest:{guest_id}"
    existing = (
        db.execute(
            select(tasks)
            .join(submissions)
            .where(
                submissions.c.project_id == project_id,
                submissions.c.actor == actor,
                submissions.c.client_id == data.client_id,
            )
        )
        .mappings()
        .first()
    )
    if existing is not None:
        return Task.model_validate(existing)
    row = create_task(
        db,
        project,
        TaskInput(
            title=data.title or f"{data.category} feedback",
            description=data.description,
            priority=data.priority,
            category=data.category,
        ),
        source,
        user_id,
        guest_id,
    )
    context = data.context.model_dump() if data.context else None
    page_url = clean_url(data.context.pageUrl) if data.context else None
    if context is not None:
        context["pageUrl"] = page_url
    db.execute(
        feedback.insert().values(id=uid(), task_id=row["id"], page_url=page_url, context=context)
    )
    db.execute(
        submissions.insert().values(
            id=uid(),
            project_id=project_id,
            task_id=row["id"],
            actor=actor,
            client_id=data.client_id,
        )
    )
    if guest_id:
        managers = select(members.c.user_id).where(
            members.c.workspace_id == project["workspace_id"],
            members.c.role.in_(privileged),
        )
        collaborators = select(project_members.c.user_id).where(
            project_members.c.project_id == project_id
        )
        for member_id in db.execute(managers.union(collaborators)).scalars():
            notify(db, row["id"], member_id, None, "feedback_received")
    return Task.model_validate(row)


def feedback_pins(
    db: Connection, project_id: str, page_url: str | None, guest_id: str | None = None
) -> list[Pin]:
    query = (
        select(tasks.c.id.label("task_id"), tasks.c.task_number, tasks.c.title, feedback.c.context)
        .join(feedback)
        .where(
            tasks.c.project_id == project_id,
            tasks.c.archived_at.is_(None),
            feedback.c.context.is_not(None),
            feedback.c.page_url.is_not(None),
        )
    )
    if page_url:
        query = query.where(feedback.c.page_url == clean_url(page_url))
    if guest_id:
        query = query.where(tasks.c.reporter_guest_id == guest_id)
    return [
        Pin.model_validate(row)
        for row in db.execute(query.order_by(tasks.c.task_number).limit(250)).mappings()
    ]


@router.get("/projects/{project_id}/tasks", response_model=list[Task])
def list_tasks(
    project_id: UUID,
    db: DB,
    user: User,
    q: str = Query("", max_length=120),
    archived: bool = False,
    mine: bool = False,
    limit: int = Query(100, ge=1, le=250),
    offset: int = Query(0, ge=0),
) -> list[Task]:
    project_access(db, str(project_id), user["id"])
    query = select(tasks).where(tasks.c.project_id == str(project_id))
    query = query.where(
        tasks.c.archived_at.is_not(None) if archived else tasks.c.archived_at.is_(None)
    )
    if mine:
        query = query.where(tasks.c.assignee_id == user["id"])
    if q.strip():
        query = query.where(
            or_(
                tasks.c.title.icontains(q.strip(), autoescape=True),
                tasks.c.description.icontains(q.strip(), autoescape=True),
            )
        )
    rows = db.execute(
        query.order_by(tasks.c.position, tasks.c.task_number).limit(limit).offset(offset)
    ).mappings()
    return [Task.model_validate(row) for row in rows]


@router.post("/projects/{project_id}/tasks", response_model=Task, status_code=201)
def add_task(project_id: UUID, data: TaskInput, db: DB, user: User) -> Task:
    project_access(db, str(project_id), user["id"], write=True)
    return Task.model_validate(
        create_task(db, locked_project(db, str(project_id)), data, "dashboard", user["id"])
    )


@router.get("/tasks/{task_id}", response_model=Task)
def get_task(task_id: UUID, db: DB, user: User) -> Task:
    return Task.model_validate(task_access(db, str(task_id), user["id"]))


@router.get("/tasks/{task_id}/feedback-context", response_model=FeedbackDetail)
def get_feedback_context(task_id: UUID, db: DB, user: User) -> FeedbackDetail:
    task_access(db, str(task_id), user["id"])
    context = db.execute(
        select(feedback.c.context).where(feedback.c.task_id == str(task_id))
    ).scalar_one_or_none()
    return FeedbackDetail.model_validate({"context": context})


@router.patch("/tasks/{task_id}", response_model=Task)
def edit_task(task_id: UUID, data: TaskPatch, db: DB, user: User) -> Task:
    task = task_access(db, str(task_id), user["id"], write=True)
    locked_project(db, task["project_id"])
    task = required(
        db.execute(select(tasks).where(tasks.c.id == str(task_id)).with_for_update())
        .mappings()
        .first()
    )
    if task["updated_at"] != data.expected_updated_at:
        raise HTTPException(
            409, "This task changed while you were editing it. Reload the task before saving."
        )
    values: dict[str, object] = data.model_dump(exclude_unset=True, exclude={"expected_updated_at"})
    if not values:
        return Task.model_validate(task)
    normalize_assignee(db, task["project_id"], values)
    if "status" in values and task["status"] != values["status"]:
        values["resolved_at"] = now() if values["status"] == "Done" else None
        values["position"] = task["task_number"] * 1024
        notify(db, task["id"], task["reporter_user_id"], user["id"], "status_updated")
    if "assignee_id" in values and task["assignee_id"] != values["assignee_id"]:
        notify(
            db,
            task["id"],
            str(data.assignee_id) if data.assignee_id else None,
            user["id"],
            "assigned",
        )
    row = (
        db.execute(
            update(tasks)
            .where(tasks.c.id == str(task_id))
            .values(**values, updated_at=now())
            .returning(tasks)
        )
        .mappings()
        .one()
    )
    log(db, task["id"], user["id"], "updated")
    return Task.model_validate(row)


@router.post("/tasks/{task_id}/move", response_model=Task)
def move_task(task_id: UUID, data: Move, db: DB, user: User) -> Task:
    task = task_access(db, str(task_id), user["id"], write=True)
    locked_project(db, task["project_id"])
    if task["archived_at"]:
        raise HTTPException(409, "Restore this task before moving it")
    siblings = list(
        db.execute(
            select(tasks.c.id)
            .where(
                tasks.c.project_id == task["project_id"],
                tasks.c.id != str(task_id),
                tasks.c.status == data.status,
                tasks.c.archived_at.is_(None),
            )
            .order_by(tasks.c.position, tasks.c.task_number)
        ).scalars()
    )
    target = str(data.before_id) if data.before_id else None
    if target and target not in siblings:
        raise HTTPException(409, "Target task has moved. Refresh the board.")
    siblings.insert(siblings.index(target) if target else len(siblings), str(task_id))
    for index, identifier in enumerate(siblings, 1):
        db.execute(update(tasks).where(tasks.c.id == identifier).values(position=index * 1024))
    row = (
        db.execute(
            update(tasks)
            .where(tasks.c.id == str(task_id))
            .values(
                status=data.status,
                updated_at=now(),
                resolved_at=now() if data.status == "Done" else None,
            )
            .returning(tasks)
        )
        .mappings()
        .one()
    )
    log(db, str(task_id), user["id"], "moved")
    if task["status"] != data.status:
        notify(db, str(task_id), task["reporter_user_id"], user["id"], "status_updated")
    return Task.model_validate(row)


def set_archived(db: Connection, task_id: UUID, user: RowMapping, archived: bool) -> Task:
    task_access(db, str(task_id), user["id"], write=True)
    row = (
        db.execute(
            update(tasks)
            .where(tasks.c.id == str(task_id))
            .values(
                archived_at=now() if archived else None,
                updated_at=now(),
            )
            .returning(tasks)
        )
        .mappings()
        .one()
    )
    log(db, str(task_id), user["id"], "archived" if archived else "restored")
    return Task.model_validate(row)


@router.post("/tasks/{task_id}/archive", response_model=Task)
def archive_task(task_id: UUID, db: DB, user: User) -> Task:
    return set_archived(db, task_id, user, True)


@router.post("/tasks/{task_id}/restore", response_model=Task)
def restore_task(task_id: UUID, db: DB, user: User) -> Task:
    return set_archived(db, task_id, user, False)


@router.post("/projects/{project_id}/feedback", response_model=Task, status_code=201)
def submit_feedback(project_id: UUID, data: FeedbackInput, db: DB, user: FeedbackUser) -> Task:
    project_access(db, str(project_id), user["id"], write=True)
    return save_feedback(db, str(project_id), data, source="extension", user_id=user["id"])


@router.get("/projects/{project_id}/feedback", response_model=list[Task])
def list_feedback(project_id: UUID, db: DB, user: User) -> list[Task]:
    project_access(db, str(project_id), user["id"])
    rows = db.execute(
        select(tasks)
        .join(feedback)
        .where(tasks.c.project_id == str(project_id))
        .order_by(
            tasks.c.task_number.desc(),
        )
        .limit(250)
    ).mappings()
    return [Task.model_validate(row) for row in rows]


@router.get("/projects/{project_id}/feedback/pins", response_model=list[Pin])
def list_pins(
    project_id: UUID,
    db: DB,
    user: FeedbackUser,
    page_url: str | None = Query(None, max_length=2048),
) -> list[Pin]:
    project_access(db, str(project_id), user["id"])
    return feedback_pins(db, str(project_id), page_url)


@router.get("/tasks/{task_id}/comments", response_model=list[Comment])
def list_comments(task_id: UUID, db: DB, user: User) -> list[Comment]:
    task_access(db, str(task_id), user["id"])
    return [
        Comment.model_validate(row)
        for row in db.execute(
            select(comments)
            .where(
                comments.c.task_id == str(task_id),
            )
            .order_by(comments.c.created_at)
            .limit(250)
        ).mappings()
    ]


def add_comment(
    db: Connection,
    task: RowMapping,
    data: CommentInput,
    *,
    user_id: str | None = None,
    guest_id: str | None = None,
) -> Comment:
    row = (
        db.execute(
            insert(comments)
            .values(
                **data.model_dump(),
                id=uid(),
                task_id=task["id"],
                author_user_id=user_id,
                author_guest_id=guest_id,
            )
            .returning(comments)
        )
        .mappings()
        .one()
    )
    log(db, task["id"], user_id, "commented" if data.visibility == "public" else "internal_note")
    for user in {task["assignee_id"], task["reporter_user_id"]}:
        notify(db, task["id"], user, user_id, "commented")
    return Comment.model_validate(row)


@router.post("/tasks/{task_id}/comments", response_model=Comment, status_code=201)
def create_comment(task_id: UUID, data: CommentInput, db: DB, user: User) -> Comment:
    return add_comment(
        db, task_access(db, str(task_id), user["id"], write=True), data, user_id=user["id"]
    )


def editable_comment(db: Connection, comment_id: UUID, user_id: str) -> RowMapping:
    row = required(
        db.execute(select(comments).where(comments.c.id == str(comment_id))).mappings().first()
    )
    task = task_access(db, row["task_id"], user_id, write=True)
    role = workspace_role(db, task["workspace_id"], user_id)
    if row["author_user_id"] != user_id and role not in privileged:
        raise HTTPException(403, "Only the author or an administrator can edit this comment")
    return row


@router.patch("/comments/{comment_id}", response_model=Comment)
def edit_comment(comment_id: UUID, data: CommentInput, db: DB, user: User) -> Comment:
    editable_comment(db, comment_id, user["id"])
    changed = (
        db.execute(
            update(comments)
            .where(comments.c.id == str(comment_id))
            .values(
                **data.model_dump(),
                updated_at=now(),
            )
            .returning(comments)
        )
        .mappings()
        .one()
    )
    return Comment.model_validate(changed)


@router.delete("/comments/{comment_id}", response_model=Ok)
def delete_comment(comment_id: UUID, db: DB, user: User) -> Ok:
    editable_comment(db, comment_id, user["id"])
    db.execute(comments.delete().where(comments.c.id == str(comment_id)))
    return Ok()


@router.get("/tasks/{task_id}/activity", response_model=list[Activity])
def task_activity(task_id: UUID, db: DB, user: User) -> list[Activity]:
    task_access(db, str(task_id), user["id"])
    return [
        Activity.model_validate(row)
        for row in db.execute(
            select(activity)
            .where(
                activity.c.task_id == str(task_id),
            )
            .order_by(activity.c.created_at.desc())
            .limit(150)
        ).mappings()
    ]


@router.get("/notifications", response_model=list[Notice])
def notifications(db: DB, user: User) -> list[Notice]:
    return [
        Notice.model_validate(row)
        for row in db.execute(
            select(notices)
            .where(
                notices.c.user_id == user["id"],
            )
            .order_by(notices.c.created_at.desc())
            .limit(100)
        ).mappings()
    ]


@router.post("/notifications/read-all", response_model=Ok)
def read_all(db: DB, user: User) -> Ok:
    db.execute(
        update(notices)
        .where(notices.c.user_id == user["id"], notices.c.read_at.is_(None))
        .values(read_at=now())
    )
    return Ok()


@router.patch("/notifications/{notice_id}/read", response_model=Ok)
def read_notice(notice_id: UUID, db: DB, user: User) -> Ok:
    db.execute(
        update(notices)
        .where(notices.c.id == str(notice_id), notices.c.user_id == user["id"])
        .values(read_at=now())
    )
    return Ok()
