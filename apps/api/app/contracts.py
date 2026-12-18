from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, field_validator

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Email = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_lower=True, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$"
    ),
]
Password = Annotated[str, StringConstraints(min_length=10, max_length=128)]
BodyText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
UrlText = Annotated[str, StringConstraints(min_length=1, max_length=2048)]
Token = Annotated[str, StringConstraints(min_length=16, max_length=180)]
Priority = Literal["Low", "Medium", "High", "Urgent"]
Category = Literal[
    "Bug", "UI issue", "UX issue", "Content change", "Feature request", "General feedback"
]
Status = Literal["Backlog", "To Do", "In Progress", "In Review", "Done"]
Role = Literal["owner", "admin", "member"]
Visibility = Literal["public", "internal"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Ok(BaseModel):
    ok: bool = True


class Profile(BaseModel):
    id: UUID
    name: str
    email: str
    email_verified_at: datetime | None
    notifications_email: bool


class NameInput(Input):
    name: Name


class ProfileInput(NameInput):
    notifications_email: bool = False


class Login(Input):
    email: Email
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class Register(Input):
    email: Email
    password: Password
    name: Name


class EmailInput(Input):
    email: Email


class CodeInput(Input):
    token: Token


class Reset(CodeInput):
    password: Password


class Workspace(BaseModel):
    id: UUID
    name: str
    slug: str
    role: Role


class Member(BaseModel):
    user_id: UUID
    name: str
    email: str
    role: Role


class RoleInput(Input):
    role: Literal["admin", "member"]


class Appearance(Input):
    button_label: Name = "Send feedback"
    color: Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")] = "#6366F1"


class ProjectInput(Input):
    name: Name
    description: Annotated[str, StringConstraints(max_length=1000)] = ""
    website_url: UrlText
    task_prefix: Annotated[str, StringConstraints(to_upper=True, pattern=r"^[A-Z][A-Z0-9]{1,7}$")]
    origins: list[UrlText] = Field(default_factory=list, max_length=20)
    appearance: Appearance = Field(default_factory=Appearance)


class Project(ProjectInput):
    model_config = ConfigDict(extra="ignore")

    id: UUID
    workspace_id: UUID
    public_project_key: str
    status: Literal["active", "archived"]


class InvitationInput(Input):
    email: Email
    role: Literal["admin", "member", "guest"]
    project_id: UUID | None = None


class Invitation(BaseModel):
    id: UUID
    url: str
    expires_at: datetime


class TaskInput(Input):
    title: Name
    description: Annotated[str, StringConstraints(max_length=4000)] = ""
    status: Status = "Backlog"
    priority: Priority = "Medium"
    category: Category = "General feedback"
    assignee_id: UUID | None = None
    due_date: date | None = None
    labels: list[Name] = Field(default_factory=list, max_length=12)


class TaskPatch(Input):
    expected_updated_at: AwareDatetime
    title: Name | None = None
    description: Annotated[str, StringConstraints(max_length=4000)] | None = None
    status: Status | None = None
    priority: Priority | None = None
    category: Category | None = None
    assignee_id: UUID | None = None
    due_date: date | None = None
    labels: Annotated[list[Name], Field(max_length=12)] | None = None

    @field_validator("title", "description", "status", "priority", "category", "labels")
    @classmethod
    def require_value_when_set(cls, value: object) -> object:
        if value is None:
            raise ValueError("Omit this field to keep its current value")
        return value


class Task(TaskInput):
    model_config = ConfigDict(extra="ignore")

    id: UUID
    project_id: UUID
    workspace_id: UUID
    task_number: int
    source: Literal["dashboard", "extension", "widget"]
    position: int
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None


class Move(Input):
    status: Status
    before_id: UUID | None = None


class Point(Input):
    x: float = Field(allow_inf_nan=False)
    y: float = Field(allow_inf_nan=False)


class Size(Input):
    width: float = Field(ge=0, allow_inf_nan=False)
    height: float = Field(ge=0, allow_inf_nan=False)


class Bounds(Point, Size):
    pass


class Context(Input):
    pageUrl: UrlText
    pageTitle: Annotated[str, StringConstraints(max_length=512)]
    browser: Annotated[str, StringConstraints(max_length=80)]
    operatingSystem: Annotated[str, StringConstraints(max_length=80)]
    viewport: Size
    screen: Size
    devicePixelRatio: float = Field(gt=0, allow_inf_nan=False)
    scroll: Point
    viewportPoint: Point
    documentPoint: Point
    tag: Annotated[str, StringConstraints(max_length=64)]
    selector: Annotated[str, StringConstraints(max_length=2048)]
    identifier: Annotated[str, StringConstraints(max_length=80)] | None
    bounds: Bounds
    relativePoint: Point


class FeedbackInput(Input):
    client_id: Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9-]{16,80}$")]
    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    description: BodyText
    priority: Priority = "Medium"
    category: Category = "General feedback"
    context: Context | None = None


class Pin(BaseModel):
    task_id: UUID
    task_number: int
    title: str
    context: Context


class FeedbackDetail(BaseModel):
    context: Context | None = None


class CommentInput(Input):
    content: BodyText
    visibility: Visibility = "public"


class Comment(CommentInput):
    model_config = ConfigDict(extra="ignore")

    id: UUID
    task_id: UUID
    author_user_id: UUID | None
    author_guest_id: UUID | None
    created_at: datetime
    updated_at: datetime


class Activity(BaseModel):
    id: UUID
    actor_id: UUID | None
    action: str
    created_at: datetime


class Notice(BaseModel):
    id: UUID
    task_id: UUID
    type: str
    created_at: datetime
    read_at: datetime | None


class ExtensionAuthorization(Input):
    redirect_uri: UrlText
    challenge: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]
    state: Token


class ExtensionCode(Input):
    code: Token
    verifier: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._~-]{43,128}$")]
    redirect_uri: UrlText


class RedirectResult(BaseModel):
    url: str


class AccessToken(BaseModel):
    access_token: str
    expires_in: int
    account_id: UUID | None = None


class GuestLogin(Input):
    token: Token
    name: Name


class UploadRequest(Input):
    file_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
    ]
    content_type: Literal["image/png", "image/jpeg", "image/webp"]
    file_size: int = Field(gt=0, le=8 * 1024 * 1024)


class Attachment(UploadRequest):
    model_config = ConfigDict(extra="ignore")

    id: UUID
    task_id: UUID
    completed: bool


class SignedAttachment(BaseModel):
    attachment: Attachment
    url: str
