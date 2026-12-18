import base64
import hashlib
import secrets
from typing import Annotated
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert

from app.config import settings
from app.contracts import (
    AccessToken,
    CodeInput,
    EmailInput,
    ExtensionAuthorization,
    ExtensionCode,
    Login,
    Ok,
    Profile,
    ProfileInput,
    RedirectResult,
    Register,
    Reset,
)
from app.db import DB, now, uid
from app.mail import send_mail
from app.schema import tokens, users
from app.security import (
    COOKIE,
    REFRESH,
    User,
    bearer,
    check_password,
    client_key,
    consume,
    hash_password,
    issue,
    limit_dashboard_auth,
    rate_limit,
    token_row,
)

router = APIRouter(tags=["Accounts"])
session_age = 900
refresh_age = 30 * 24 * 60 * 60
extension_age = 8 * 60 * 60


def set_session(db: DB, response: Response, user_id: str, family: str) -> None:
    for name, purpose, duration in (
        (COOKIE, "session", session_age),
        (REFRESH, "refresh", refresh_age),
    ):
        value = issue(db, user_id, purpose, duration, family=family)
        response.set_cookie(
            name,
            value,
            max_age=duration,
            secure=settings.secure_cookies,
            httponly=True,
            samesite="lax",
            path="/",
        )


def clear_session(response: Response) -> None:
    for name in (COOKIE, REFRESH):
        response.delete_cookie(
            name, path="/", secure=settings.secure_cookies, httponly=True, samesite="lax"
        )


def send_code(db: DB, email: str, user_id: str, purpose: str, subject: str) -> None:
    token = issue(db, user_id, purpose, 3600)
    link = f"{settings.dashboard_origin}/?{urlencode({'action': purpose, 'token': token})}"
    send_mail(email, subject, link)


def limit_register(data: Register, request: Request) -> Register:
    limit_dashboard_auth(request, "register", data.email, 4, 15)
    return data


def limit_login(data: Login, request: Request) -> Login:
    limit_dashboard_auth(request, "login", data.email, 12, 60)
    return data


def limit_resend(data: EmailInput, request: Request) -> EmailInput:
    limit_dashboard_auth(request, "verify", data.email, 4, 30)
    return data


def limit_reset_request(data: EmailInput, request: Request) -> EmailInput:
    limit_dashboard_auth(request, "reset", data.email, 4, 30)
    return data


def limit_extension_exchange(request: Request) -> None:
    rate_limit(f"exchange:{client_key(request)}", 30, 300)


@router.post("/auth/register", response_model=Ok, status_code=202)
def register(data: Annotated[Register, Depends(limit_register)], db: DB) -> Ok:
    identifier = uid()
    inserted = db.execute(
        insert(users)
        .values(
            id=identifier,
            name=data.name,
            email=data.email,
            password_hash=hash_password(data.password),
        )
        .on_conflict_do_nothing(index_elements=[users.c.email])
        .returning(users.c.id)
    ).scalar_one_or_none()
    if inserted:
        send_code(db, data.email, identifier, "verify", "Verify your Markzen email")
    return Ok()


@router.post("/auth/verify", response_model=Ok)
def verify(data: CodeInput, db: DB) -> Ok:
    code = consume(db, data.token, "verify")
    db.execute(update(users).where(users.c.id == code["user_id"]).values(email_verified_at=now()))
    return Ok()


@router.post("/auth/resend-verification", response_model=Ok, status_code=202)
def resend(data: Annotated[EmailInput, Depends(limit_resend)], db: DB) -> Ok:
    user = db.execute(select(users).where(users.c.email == data.email)).mappings().first()
    if user is not None and user["email_verified_at"] is None:
        send_code(db, data.email, user["id"], "verify", "Verify your Markzen email")
    return Ok()


@router.post("/auth/login", response_model=Profile)
def login(data: Annotated[Login, Depends(limit_login)], db: DB, response: Response) -> Profile:
    user = db.execute(select(users).where(users.c.email == data.email)).mappings().first()
    if not check_password(user["password_hash"] if user else None, data.password) or user is None:
        raise HTTPException(401, "Incorrect email or password")
    if user["email_verified_at"] is None:
        raise HTTPException(403, "Verify your email before signing in")
    set_session(db, response, user["id"], uid())
    return Profile.model_validate(user)


@router.post("/auth/refresh", response_model=Ok)
def refresh(db: DB, request: Request, response: Response) -> Ok | Response:
    token = token_row(db, request.cookies.get(REFRESH), "refresh", lock=True)
    if token is None or token["used_at"] is not None:
        if token is not None:
            db.execute(
                update(tokens).where(tokens.c.family == token["family"]).values(used_at=now())
            )
        denied = Response(status_code=401)
        clear_session(denied)
        return denied
    db.execute(
        update(tokens)
        .where(tokens.c.family == token["family"], tokens.c.used_at.is_(None))
        .values(used_at=now())
    )
    set_session(db, response, token["user_id"], token["family"])
    return Ok()


@router.post("/auth/logout", response_model=Ok)
def logout(db: DB, request: Request, response: Response) -> Ok:
    token = token_row(db, request.cookies.get(REFRESH), "refresh", lock=True)
    if token:
        db.execute(update(tokens).where(tokens.c.family == token["family"]).values(used_at=now()))
    clear_session(response)
    return Ok()


@router.post("/auth/forgot-password", response_model=Ok, status_code=202)
def forgot(data: Annotated[EmailInput, Depends(limit_reset_request)], db: DB) -> Ok:
    user = db.execute(
        select(users.c.id).where(
            users.c.email == data.email, users.c.email_verified_at.is_not(None)
        )
    ).scalar_one_or_none()
    if user:
        send_code(db, data.email, user, "reset", "Reset your Markzen password")
    return Ok()


@router.post("/auth/reset-password", response_model=Ok)
def reset(data: Reset, db: DB) -> Ok:
    code = consume(db, data.token, "reset")
    user_id = code["user_id"]
    db.execute(
        update(users)
        .where(users.c.id == user_id)
        .values(password_hash=hash_password(data.password), updated_at=now())
    )
    db.execute(
        update(tokens)
        .where(tokens.c.user_id == user_id, tokens.c.used_at.is_(None))
        .values(used_at=now())
    )
    return Ok()


@router.get("/auth/me", response_model=Profile)
def profile(user: User) -> Profile:
    return Profile.model_validate(user)


@router.patch("/auth/me", response_model=Profile)
def update_profile(data: ProfileInput, db: DB, user: User) -> Profile:
    updated = (
        db.execute(
            update(users)
            .where(users.c.id == user["id"])
            .values(name=data.name, notifications_email=data.notifications_email, updated_at=now())
            .returning(users)
        )
        .mappings()
        .one()
    )
    return Profile.model_validate(updated)


@router.post("/extension/authorize", response_model=RedirectResult)
def authorize(data: ExtensionAuthorization, db: DB, user: User) -> RedirectResult:
    if not settings.extension_redirect or data.redirect_uri != settings.extension_redirect:
        raise HTTPException(400, "Extension redirect is not configured")
    code = issue(db, user["id"], "extension_code", 120, details={"challenge": data.challenge})
    return RedirectResult(
        url=f"{data.redirect_uri}?{urlencode({'code': code, 'state': data.state})}"
    )


@router.post(
    "/extension/exchange",
    response_model=AccessToken,
    dependencies=[Depends(limit_extension_exchange)],
)
def exchange(data: ExtensionCode, db: DB) -> AccessToken:
    if not settings.extension_redirect or data.redirect_uri != settings.extension_redirect:
        raise HTTPException(400, "Extension redirect is not configured")
    code = consume(db, data.code, "extension_code")
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(data.verifier.encode()).digest())
        .decode()
        .rstrip("=")
    )
    if not secrets.compare_digest(challenge, code["details"]["challenge"]):
        raise HTTPException(400, "Invalid extension code verifier")
    return AccessToken(
        access_token=issue(db, code["user_id"], "extension", extension_age),
        expires_in=extension_age,
        account_id=code["user_id"],
    )


@router.post("/extension/revoke", response_model=Ok)
def revoke_extension(db: DB, request: Request) -> Ok:
    session = token_row(db, bearer(request), "extension", lock=True)
    if session is not None:
        db.execute(update(tokens).where(tokens.c.digest == session["digest"]).values(used_at=now()))
    return Ok()
