import base64
import hashlib
import hmac
import os
import re
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from threading import Barrier
from urllib.parse import urlsplit

import pytest
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import create_engine, text

from alembic import command

test_url = os.environ.get("MARKZEN_TEST_DATABASE_URL", "")
if not test_url or not urlsplit(test_url).path.endswith("_test"):
    pytest.skip(
        "Set MARKZEN_TEST_DATABASE_URL to a dedicated PostgreSQL database ending in _test",
        allow_module_level=True,
    )

os.environ["MARKZEN_DATABASE_URL"] = test_url
os.environ["MARKZEN_MIGRATION_DATABASE_URL"] = test_url

from app import db, security  # noqa: E402
from app.config import settings  # noqa: E402
from app.db import engine  # noqa: E402
from app.main import app  # noqa: E402

origin = settings.dashboard_origin
widget_origin = "http://127.0.0.1:4173"
password = "valid-password-example"
prefix = "/api/v1"

context = {
    "pageUrl": widget_origin + "/?secret=credential#secret",
    "pageTitle": "Demo",
    "browser": "Chrome",
    "operatingSystem": "Windows",
    "viewport": {"width": 800, "height": 600},
    "screen": {"width": 800, "height": 600},
    "devicePixelRatio": 1,
    "scroll": {"x": 0, "y": 0},
    "viewportPoint": {"x": 18, "y": 37},
    "documentPoint": {"x": 18, "y": 37},
    "tag": "button",
    "selector": '[id="demo"]',
    "identifier": "id: demo",
    "bounds": {"x": 14, "y": 32, "width": 20, "height": 30},
    "relativePoint": {"x": 4, "y": 5},
}


@pytest.fixture(autouse=True)
def clean(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    command.upgrade(Config("alembic.ini"), "head")
    with engine.begin() as connection:
        connection.execute(text("TRUNCATE users, workspaces, request_limits CASCADE"))
    monkeypatch.setattr(settings, "state_dir", tmp_path)
    monkeypatch.setattr(settings, "mail_host", "")
    monkeypatch.setattr(
        settings,
        "extension_redirect",
        "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/markzen",
    )
    yield


def response(client: TestClient, method: str, path: str, expected: int = 200, **kwargs: object):
    value = client.request(method, prefix + path, **kwargs)
    assert value.status_code == expected, value.text
    return value.json() if value.content else None


def mail_token(action: str) -> str:
    files = sorted(
        (settings.state_dir / "mail").glob("*.eml"),
        key=lambda path: path.stat().st_mtime_ns,
        reverse=True,
    )
    for path in files:
        mail = path.read_text(encoding="utf-8").replace("=\n", "").replace("=3D", "=")
        token = re.search(rf"action={action}&token=([A-Za-z0-9_-]+)", mail)
        if token:
            return token[1]
    raise AssertionError(f"Missing {action} email")


def account(email: str) -> TestClient:
    client = TestClient(app, headers={"Origin": origin}, base_url=origin)
    response(
        client,
        "POST",
        "/auth/register",
        202,
        json={"name": email.split("@")[0], "email": email, "password": password},
    )
    response(client, "POST", "/auth/login", 403, json={"email": email, "password": password})
    response(client, "POST", "/auth/verify", json={"token": mail_token("verify")})
    response(client, "POST", "/auth/login", json={"email": email, "password": password})
    return client


def project_for(client: TestClient):
    workspace = response(client, "POST", "/workspaces", 201, json={"name": "Web team"})
    project = response(
        client,
        "POST",
        f"/workspaces/{workspace['id']}/projects",
        201,
        json={
            "name": "Marketing",
            "website_url": widget_origin,
            "task_prefix": "WEB",
            "origins": [widget_origin],
        },
    )
    return workspace, project


def test_session_rotation_csrf_password_reset_and_extension_pkce() -> None:
    owner = account("owner@example.test")
    previous_refresh = owner.cookies["markzen_refresh"]
    response(
        owner,
        "PATCH",
        "/auth/me",
        403,
        headers={"Origin": "https://elsewhere.test"},
        json={"name": "Forbidden"},
    )
    response(owner, "POST", "/auth/refresh")
    assert owner.cookies["markzen_refresh"] != previous_refresh
    response(owner, "GET", "/auth/me")

    verifier = "a" * 64
    redirect_uri = settings.extension_redirect
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    )
    auth = response(
        owner,
        "POST",
        "/extension/authorize",
        json={"redirect_uri": redirect_uri, "challenge": challenge, "state": "a" * 32},
    )
    code = re.search(r"code=([A-Za-z0-9_-]+)", auth["url"])[1]
    outsider = TestClient(app)
    data = {"code": code, "verifier": verifier, "redirect_uri": redirect_uri}
    response(outsider, "POST", "/extension/exchange", 400, json={**data, "verifier": "b" * 64})
    ext = response(outsider, "POST", "/extension/exchange", json=data)
    headers = {"Authorization": "Bearer " + ext["access_token"]}
    response(outsider, "POST", "/extension/exchange", 400, json=data)
    response(outsider, "GET", "/extension/projects", headers=headers)
    response(outsider, "GET", "/auth/me", 401, headers=headers)

    response(owner, "POST", "/auth/forgot-password", 202, json={"email": "owner@example.test"})
    response(
        owner,
        "POST",
        "/auth/reset-password",
        json={"token": mail_token("reset"), "password": "replacement-password"},
    )
    response(owner, "GET", "/auth/me", 401)
    response(outsider, "GET", "/extension/projects", 401, headers=headers)
    response(
        owner,
        "POST",
        "/auth/login",
        json={"email": "owner@example.test", "password": "replacement-password"},
    )


def test_feedback_task_order_attachment_and_tenant_isolation() -> None:
    owner, outsider = account("owner@example.test"), account("other@example.test")
    workspace, project = project_for(owner)
    path = f"/projects/{project['id']}"
    draft = {"client_id": "f" * 32, "description": "Navigation buttons align", "context": context}
    first = response(owner, "POST", path + "/feedback", 201, json=draft)
    assert response(owner, "POST", path + "/feedback", 201, json=draft)["id"] == first["id"]
    assert response(outsider, "GET", f"/workspaces/{workspace['id']}", 404) is not None
    response(outsider, "GET", path + "/tasks", 404)
    response(outsider, "GET", f"/tasks/{first['id']}/comments", 404)
    second = response(owner, "POST", path + "/tasks", 201, json={"title": "Fix spacing"})
    assert (first["task_number"], second["task_number"]) == (1, 2)
    response(
        owner,
        "POST",
        f"/tasks/{second['id']}/move",
        json={"status": "Backlog", "before_id": first["id"]},
    )
    assert [task["id"] for task in response(owner, "GET", path + "/tasks")] == [
        second["id"],
        first["id"],
    ]
    pins = response(owner, "GET", path + "/feedback/pins", params={"page_url": context["pageUrl"]})
    assert len(pins) == 1 and pins[0]["context"]["pageUrl"] == widget_origin + "/"

    image = base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHigAAAAASUVORK5CYII="
    )
    upload = response(
        owner,
        "POST",
        "/attachments/upload-url",
        params={"task_id": first["id"]},
        json={
            "file_name": "preview.png",
            "content_type": "image/png",
            "file_size": len(image),
        },
    )
    id_value = upload["attachment"]["id"]
    assert (
        owner.put(upload["url"], content=image, headers={"Content-Type": "image/png"}).status_code
        == 204
    )
    response(owner, "POST", "/attachments/complete", params={"attachment_id": id_value})
    response(outsider, "GET", f"/attachments/{id_value}/download-url", 404)
    signed = response(owner, "GET", f"/attachments/{id_value}/download-url")
    assert owner.get(signed["url"]).content == image
    response(owner, "POST", f"/tasks/{first['id']}/archive")
    assert response(owner, "GET", path + "/feedback/pins") == []
    response(owner, "POST", f"/tasks/{first['id']}/restore")
    response(owner, "DELETE", f"/attachments/{id_value}")


def test_guest_origin_private_comments_and_project_membership() -> None:
    owner = account("owner@example.test")
    member = account("member@example.test")
    response(owner, "PATCH", "/auth/me", json={"name": "Owner", "notifications_email": True})
    workspace, project = project_for(owner)
    path = f"/workspaces/{workspace['id']}/invitations"
    member_invite = response(
        owner,
        "POST",
        path,
        201,
        json={
            "email": "member@example.test",
            "role": "member",
            "project_id": project["id"],
        },
    )
    token = member_invite["url"].split("token=")[-1]
    response(member, "POST", "/invitations/accept", json={"token": token})
    assert response(member, "GET", f"/projects/{project['id']}")["name"] == "Marketing"
    guest_invite = response(
        owner,
        "POST",
        path,
        201,
        json={
            "email": "guest@example.test",
            "role": "guest",
            "project_id": project["id"],
        },
    )
    guest = TestClient(app, headers={"Origin": widget_origin})
    query = {"project": project["public_project_key"]}
    guest_input = {"name": "Client", "token": guest_invite["url"].split("markzen-invite=")[-1]}
    response(
        guest,
        "POST",
        "/widget/session",
        403,
        headers={"Origin": "https://blocked.test"},
        params=query,
        json=guest_input,
    )
    session = response(guest, "POST", "/widget/session", params=query, json=guest_input)
    guest.headers["Authorization"] = "Bearer " + session["access_token"]
    entry = response(
        guest,
        "POST",
        "/widget/feedback",
        201,
        params=query,
        json={
            "client_id": "4" * 32,
            "description": "Client feedback",
            "context": context,
        },
    )
    task = f"/tasks/{entry['id']}"
    response(
        owner,
        "POST",
        task + "/comments",
        201,
        json={"content": "Private", "visibility": "internal"},
    )
    response(
        guest,
        "POST",
        "/widget" + task + "/comments",
        201,
        params=query,
        json={"content": "My reply"},
    )
    comments = response(guest, "GET", "/widget" + task + "/comments", params=query)
    assert [item["content"] for item in comments] == ["My reply"]
    assert "feedback_received" in {
        notice["type"] for notice in response(owner, "GET", "/notifications")
    }
    assert any(
        "Subject: Markzen task update" in message.read_text(encoding="utf-8")
        for message in (settings.state_dir / "mail").glob("*.eml")
    )
    response(guest, "GET", task, 401)
    response(
        owner,
        "DELETE",
        f"/projects/{project['id']}/members/{response(member, 'GET', '/auth/me')['id']}",
    )
    response(member, "GET", f"/projects/{project['id']}", 404)


def test_concurrent_feedback_reuses_task_and_preserves_task_numbering() -> None:
    owner = account("owner@example.test")
    _, project = project_for(owner)
    project_path = f"/projects/{project['id']}"
    session = dict(owner.cookies)

    def send(client_id: str) -> dict:
        with TestClient(
            app, base_url=origin, cookies=session, headers={"Origin": origin}
        ) as client:
            return response(
                client,
                "POST",
                project_path + "/feedback",
                201,
                json={"client_id": client_id, "description": "Concurrent feedback"},
            )

    with ThreadPoolExecutor(max_workers=3) as workers:
        first, repeated, distinct = list(workers.map(send, ["x" * 32, "x" * 32, "y" * 32]))
    assert first["id"] == repeated["id"] != distinct["id"]
    assert {first["task_number"], distinct["task_number"]} == {1, 2}


def test_partial_task_edits_preserve_fields_and_reject_stale_writers() -> None:
    owner = account("owner@example.test")
    _, project = project_for(owner)
    user_id = response(owner, "GET", "/auth/me")["id"]
    task = response(
        owner,
        "POST",
        f"/projects/{project['id']}/tasks",
        201,
        json={
            "title": "Original",
            "description": "Keep the context",
            "status": "In Review",
            "priority": "High",
            "category": "Bug",
            "labels": ["triage"],
            "assignee_id": user_id,
            "due_date": "2030-06-01",
        },
    )
    route = f"/tasks/{task['id']}"
    patch = {"expected_updated_at": task["updated_at"]}
    response(owner, "PATCH", route, 422, json={"title": "Missing revision"})
    response(owner, "PATCH", route, 422, json={**patch, "description": None})
    start = Barrier(2)
    cookies = dict(owner.cookies)

    def rename(title: str):
        with TestClient(
            app, base_url=origin, cookies=cookies, headers={"Origin": origin}
        ) as client:
            start.wait(timeout=5)
            return client.patch(prefix + route, json={**patch, "title": title})

    with ThreadPoolExecutor(max_workers=2) as workers:
        replies = list(workers.map(rename, ["Edit A", "Edit B"]))
    assert sorted(reply.status_code for reply in replies) == [200, 409]
    saved = response(owner, "GET", route)
    assert saved["title"] == next(reply.json()["title"] for reply in replies if reply.is_success)
    for field in (
        "description",
        "status",
        "priority",
        "category",
        "labels",
        "assignee_id",
        "due_date",
    ):
        assert saved[field] == task[field]
    cleared = response(
        owner,
        "PATCH",
        route,
        json={
            "expected_updated_at": saved["updated_at"],
            "assignee_id": None,
            "due_date": None,
            "labels": [],
        },
    )
    assert cleared["assignee_id"] is None and cleared["due_date"] is None
    assert cleared["labels"] == [] and cleared["description"] == task["description"]


def test_auth_rates_use_verified_client_and_do_not_reenter_a_full_pool(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    email = "owner@example.test"
    owner = account(email)
    secret = "audit-only-dashboard-proxy-signing-secret"
    monkeypatch.setattr(settings, "dashboard_proxy_secret", SecretStr(secret))
    monkeypatch.setattr(settings, "production", True)
    timestamp = str(int(db.now().timestamp()))
    route = "/api/v1/auth/login"
    blocked_ip, other_ip = "192.0.2.10", "192.0.2.11"

    def headers(ip: str) -> dict[str, str]:
        message = f"{timestamp}\nPOST\n{route}\n{ip}"
        return {
            "Origin": origin,
            "x-markzen-client-ip": ip,
            "x-markzen-client-time": timestamp,
            "x-markzen-client-signature": hmac.new(
                secret.encode(), message.encode(), hashlib.sha256
            ).hexdigest(),
        }

    current = db.now()
    ip_bucket = security.digest(f"auth:login:ip:{blocked_ip}:{int(current.timestamp()) // 900}")
    with engine.begin() as connection:
        connection.execute(
            text("INSERT INTO request_limits VALUES (:key, 60, :expiry)"),
            {
                "key": ip_bucket,
                "expiry": current + timedelta(minutes=30),
            },
        )

    small = create_engine(test_url, pool_size=1, max_overflow=0, pool_timeout=1)
    monkeypatch.setattr(db, "engine", small)
    monkeypatch.setattr(security, "engine", small)
    try:
        credentials = {"email": email, "password": password}
        response(owner, "POST", "/auth/login", 429, headers=headers(blocked_ip), json=credentials)
        forged = {
            **headers(blocked_ip),
            "x-markzen-client-ip": other_ip,
            "X-Forwarded-For": other_ip,
        }
        response(owner, "POST", "/auth/login", 403, headers=forged, json=credentials)
        response(
            owner,
            "POST",
            "/auth/login",
            403,
            headers={"X-Forwarded-For": other_ip},
            json=credentials,
        )
        allowed = response(
            owner, "POST", "/auth/login", headers=headers(other_ip), json=credentials
        )
        assert allowed["email"] == email and small.pool.checkedin() == 1
    finally:
        small.dispose()
