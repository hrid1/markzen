import secrets
from datetime import timedelta
from urllib.parse import urlencode
from uuid import UUID

from fastapi import APIRouter, HTTPException
from sqlalchemy import and_, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import Connection, RowMapping

from app.config import settings
from app.contracts import (
    CodeInput,
    Invitation,
    InvitationInput,
    Member,
    NameInput,
    Ok,
    Project,
    ProjectInput,
    RoleInput,
    Workspace,
)
from app.db import DB, now, required, uid
from app.mail import send_mail
from app.schema import invitations, members, origins, project_members, projects, users, workspaces
from app.security import FeedbackUser, User, clean_url, digest, slug

router = APIRouter(tags=["Workspaces and projects"])
privileged = {"owner", "admin"}


def workspace_role(db: Connection, workspace_id: str, user_id: str) -> str:
    role = db.execute(
        select(members.c.role).where(
            members.c.workspace_id == workspace_id,
            members.c.user_id == user_id,
        )
    ).scalar_one_or_none()
    if role is None:
        raise HTTPException(404, "Workspace not found")
    return role


def project_access(
    db: Connection, project_id: str, user_id: str, *, manage: bool = False, write: bool = False
) -> RowMapping:
    project = required(
        db.execute(select(projects).where(projects.c.id == project_id)).mappings().first()
    )
    role = workspace_role(db, project["workspace_id"], user_id)
    allowed = (
        role in privileged
        or db.execute(
            select(project_members.c.id).where(
                project_members.c.project_id == project_id,
                project_members.c.user_id == user_id,
            )
        ).scalar_one_or_none()
        is not None
    )
    if not allowed:
        raise HTTPException(404, "Project not found")
    if manage and role not in privileged:
        raise HTTPException(403, "Workspace administrator access is required")
    if write and project["status"] != "active":
        raise HTTPException(409, "Archived projects are read-only")
    return project


def require_admin(db: DB, workspace_id: UUID, user: User) -> None:
    if workspace_role(db, str(workspace_id), user["id"]) not in privileged:
        raise HTTPException(403, "Workspace administrator access is required")


def render_project(db: Connection, row: RowMapping) -> Project:
    allowed = (
        db.execute(
            select(origins.c.origin)
            .where(origins.c.project_id == row["id"])
            .order_by(origins.c.origin)
        )
        .scalars()
        .all()
    )
    return Project.model_validate({**row, "origins": list(allowed)})


def save_origins(db: Connection, project_id: str, data: ProjectInput) -> None:
    allowed = sorted(
        {clean_url(value, origin_only=True) for value in data.origins}
        or {clean_url(data.website_url, origin_only=True)}
    )
    db.execute(origins.delete().where(origins.c.project_id == project_id))
    db.execute(
        origins.insert(),
        [{"id": uid(), "project_id": project_id, "origin": item} for item in allowed],
    )


def allowed_origin(db: Connection, project: RowMapping, origin: str | None) -> bool:
    if not origin or project["status"] != "active":
        return False
    return (
        db.execute(
            select(origins.c.id).where(
                origins.c.project_id == project["id"],
                origins.c.origin == origin,
            )
        ).scalar_one_or_none()
        is not None
    )


@router.get("/workspaces", response_model=list[Workspace])
def list_workspaces(db: DB, user: User) -> list[Workspace]:
    rows = db.execute(
        select(workspaces, members.c.role)
        .join(members)
        .where(
            members.c.user_id == user["id"],
        )
        .order_by(workspaces.c.name)
    ).mappings()
    return [Workspace.model_validate(row) for row in rows]


@router.post("/workspaces", response_model=Workspace, status_code=201)
def add_workspace(data: NameInput, db: DB, user: User) -> Workspace:
    row = (
        db.execute(
            workspaces.insert()
            .values(
                id=uid(),
                name=data.name,
                slug=slug(data.name),
            )
            .returning(workspaces)
        )
        .mappings()
        .one()
    )
    db.execute(
        members.insert().values(id=uid(), workspace_id=row["id"], user_id=user["id"], role="owner")
    )
    return Workspace.model_validate({**row, "role": "owner"})


@router.get("/workspaces/{workspace_id}", response_model=Workspace)
def get_workspace(workspace_id: UUID, db: DB, user: User) -> Workspace:
    role = workspace_role(db, str(workspace_id), user["id"])
    row = required(
        db.execute(select(workspaces).where(workspaces.c.id == str(workspace_id)))
        .mappings()
        .first()
    )
    return Workspace.model_validate({**row, "role": role})


@router.patch("/workspaces/{workspace_id}", response_model=Workspace)
def edit_workspace(workspace_id: UUID, data: NameInput, db: DB, user: User) -> Workspace:
    require_admin(db, workspace_id, user)
    role = workspace_role(db, str(workspace_id), user["id"])
    row = (
        db.execute(
            update(workspaces)
            .where(workspaces.c.id == str(workspace_id))
            .values(
                name=data.name,
            )
            .returning(workspaces)
        )
        .mappings()
        .one()
    )
    return Workspace.model_validate({**row, "role": role})


@router.get("/workspaces/{workspace_id}/members", response_model=list[Member])
def list_members(workspace_id: UUID, db: DB, user: User) -> list[Member]:
    workspace_role(db, str(workspace_id), user["id"])
    rows = db.execute(
        select(members.c.user_id, members.c.role, users.c.name, users.c.email)
        .join(users)
        .where(
            members.c.workspace_id == str(workspace_id),
        )
        .order_by(users.c.name)
    ).mappings()
    return [Member.model_validate(row) for row in rows]


@router.patch("/workspaces/{workspace_id}/members/{member_id}", response_model=Ok)
def change_member(workspace_id: UUID, member_id: UUID, data: RoleInput, db: DB, user: User) -> Ok:
    if workspace_role(db, str(workspace_id), user["id"]) != "owner":
        raise HTTPException(403, "Workspace owner access is required")
    member_role = workspace_role(db, str(workspace_id), str(member_id))
    if member_role == "owner":
        raise HTTPException(409, "The owner role cannot be edited here")
    db.execute(
        update(members)
        .where(members.c.workspace_id == str(workspace_id), members.c.user_id == str(member_id))
        .values(role=data.role)
    )
    return Ok()


def accessible_projects(
    db: Connection, user_id: str, workspace_id: str | None = None
) -> list[Project]:
    query = (
        select(projects)
        .join(members, members.c.workspace_id == projects.c.workspace_id)
        .outerjoin(
            project_members,
            and_(
                project_members.c.project_id == projects.c.id, project_members.c.user_id == user_id
            ),
        )
        .where(
            members.c.user_id == user_id,
            or_(members.c.role.in_(privileged), project_members.c.id.is_not(None)),
        )
    )
    if workspace_id:
        query = query.where(projects.c.workspace_id == workspace_id)
    return [
        render_project(db, row) for row in db.execute(query.order_by(projects.c.name)).mappings()
    ]


@router.get("/workspaces/{workspace_id}/projects", response_model=list[Project])
def list_projects(workspace_id: UUID, db: DB, user: User) -> list[Project]:
    workspace_role(db, str(workspace_id), user["id"])
    return accessible_projects(db, user["id"], str(workspace_id))


@router.get("/extension/projects", response_model=list[Project])
def extension_projects(db: DB, user: FeedbackUser) -> list[Project]:
    return [item for item in accessible_projects(db, user["id"]) if item.status == "active"]


@router.post("/workspaces/{workspace_id}/projects", response_model=Project, status_code=201)
def add_project(workspace_id: UUID, data: ProjectInput, db: DB, user: User) -> Project:
    require_admin(db, workspace_id, user)
    row = (
        db.execute(
            insert(projects)
            .values(
                id=uid(),
                workspace_id=str(workspace_id),
                name=data.name,
                description=data.description,
                website_url=clean_url(data.website_url),
                task_prefix=data.task_prefix,
                public_project_key=secrets.token_urlsafe(20),
                appearance=data.appearance.model_dump(),
            )
            .on_conflict_do_nothing(
                index_elements=[projects.c.workspace_id, projects.c.task_prefix]
            )
            .returning(projects)
        )
        .mappings()
        .first()
    )
    if row is None:
        raise HTTPException(409, "This workspace already uses that task prefix")
    save_origins(db, row["id"], data)
    return render_project(db, row)


@router.get("/projects/{project_id}", response_model=Project)
def get_project(project_id: UUID, db: DB, user: User) -> Project:
    return render_project(db, project_access(db, str(project_id), user["id"]))


@router.patch("/projects/{project_id}", response_model=Project)
def edit_project(project_id: UUID, data: ProjectInput, db: DB, user: User) -> Project:
    project_access(db, str(project_id), user["id"], manage=True, write=True)
    row = (
        db.execute(
            update(projects)
            .where(projects.c.id == str(project_id))
            .values(
                name=data.name,
                description=data.description,
                website_url=clean_url(data.website_url),
                appearance=data.appearance.model_dump(),
            )
            .returning(projects)
        )
        .mappings()
        .one()
    )
    save_origins(db, str(project_id), data)
    return render_project(db, row)


@router.post("/projects/{project_id}/archive", response_model=Project)
def archive_project(project_id: UUID, db: DB, user: User) -> Project:
    project_access(db, str(project_id), user["id"], manage=True)
    row = (
        db.execute(
            update(projects)
            .where(projects.c.id == str(project_id))
            .values(status="archived")
            .returning(projects)
        )
        .mappings()
        .one()
    )
    return render_project(db, row)


@router.put("/projects/{project_id}/members/{member_id}", response_model=Ok)
def grant_project(project_id: UUID, member_id: UUID, db: DB, user: User) -> Ok:
    project = project_access(db, str(project_id), user["id"], manage=True, write=True)
    workspace_role(db, project["workspace_id"], str(member_id))
    db.execute(
        insert(project_members)
        .values(id=uid(), project_id=str(project_id), user_id=str(member_id), role="member")
        .on_conflict_do_nothing(
            index_elements=[project_members.c.project_id, project_members.c.user_id]
        )
    )
    return Ok()


@router.delete("/projects/{project_id}/members/{member_id}", response_model=Ok)
def remove_project_member(project_id: UUID, member_id: UUID, db: DB, user: User) -> Ok:
    project_access(db, str(project_id), user["id"], manage=True, write=True)
    db.execute(
        project_members.delete().where(
            project_members.c.project_id == str(project_id),
            project_members.c.user_id == str(member_id),
        )
    )
    return Ok()


@router.post("/workspaces/{workspace_id}/invitations", response_model=Invitation, status_code=201)
def invite(workspace_id: UUID, data: InvitationInput, db: DB, user: User) -> Invitation:
    require_admin(db, workspace_id, user)
    project_id = str(data.project_id) if data.project_id else None
    if data.role == "guest" and project_id is None:
        raise HTTPException(422, "Choose a project for guest access")
    project = None
    if project_id:
        project = project_access(db, project_id, user["id"], manage=True, write=True)
        if project["workspace_id"] != str(workspace_id):
            raise HTTPException(404, "Project not found in this workspace")
    token = secrets.token_urlsafe(32)
    invitation_id, expires = uid(), now() + timedelta(days=7)
    db.execute(
        invitations.insert().values(
            id=invitation_id,
            workspace_id=str(workspace_id),
            project_id=project_id,
            digest=digest(token),
            email=data.email,
            role=data.role,
            expires_at=expires,
        )
    )
    if data.role == "guest" and project is not None:
        url = f"{project['website_url']}#markzen-invite={token}"
    else:
        url = f"{settings.dashboard_origin}/?{urlencode({'action': 'invite', 'token': token})}"
    send_mail(data.email, "You are invited to Markzen", url)
    return Invitation(id=UUID(invitation_id), url=url, expires_at=expires)


@router.post("/invitations/accept", response_model=Ok)
def accept(data: CodeInput, db: DB, user: User) -> Ok:
    row = (
        db.execute(
            select(invitations)
            .where(
                invitations.c.digest == digest(data.token),
                invitations.c.email == user["email"],
                invitations.c.role != "guest",
                invitations.c.expires_at > now(),
                invitations.c.used_at.is_(None),
            )
            .with_for_update()
        )
        .mappings()
        .first()
    )
    if row is None:
        raise HTTPException(400, "Invitation is invalid or expired")
    db.execute(
        insert(members)
        .values(id=uid(), workspace_id=row["workspace_id"], user_id=user["id"], role=row["role"])
        .on_conflict_do_nothing(index_elements=[members.c.workspace_id, members.c.user_id])
    )
    if row["project_id"]:
        db.execute(
            insert(project_members)
            .values(id=uid(), project_id=row["project_id"], user_id=user["id"], role="member")
            .on_conflict_do_nothing(
                index_elements=[project_members.c.project_id, project_members.c.user_id]
            )
        )
    db.execute(update(invitations).where(invitations.c.id == row["id"]).values(used_at=now()))
    return Ok()
