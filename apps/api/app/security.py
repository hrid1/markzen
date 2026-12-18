import hashlib
import hmac
import secrets
from datetime import timedelta
from ipaddress import IPv6Address, ip_address
from typing import Annotated, Any
from urllib.parse import urlsplit, urlunsplit

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import Depends, HTTPException, Request
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import Connection, RowMapping

from app.config import settings
from app.db import DB, engine, now
from app.schema import limits, tokens, users

COOKIE = "markzen_session"
REFRESH = "markzen_refresh"
passwords = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
dummy_hash = passwords.hash("dummy-validation-password-for-missing-user")


def hash_password(value: str) -> str:
    return passwords.hash(value)


def check_password(stored: str | None, value: str) -> bool:
    try:
        passwords.verify(stored or dummy_hash, value)
    except VerificationError:
        return False
    return stored is not None


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def issue(
    db: Connection,
    user_id: str,
    purpose: str,
    ttl: int,
    *,
    family: str | None = None,
    details: dict[str, Any] | None = None,
) -> str:
    token = secrets.token_urlsafe(32)
    db.execute(
        tokens.insert().values(
            digest=digest(token),
            user_id=user_id,
            purpose=purpose,
            expires_at=now() + timedelta(seconds=ttl),
            family=family,
            details=details or {},
        )
    )
    return token


def token_row(
    db: Connection, value: str | None, purpose: str, *, lock: bool = False
) -> RowMapping | None:
    if not value or len(value) > 180:
        return None
    query = select(tokens).where(
        tokens.c.digest == digest(value), tokens.c.purpose == purpose, tokens.c.expires_at > now()
    )
    return db.execute(query.with_for_update() if lock else query).mappings().first()


def consume(db: Connection, value: str, purpose: str) -> RowMapping:
    token = token_row(db, value, purpose, lock=True)
    if token is None or token["used_at"] is not None:
        raise HTTPException(400, "Code expired or already used")
    db.execute(update(tokens).where(tokens.c.digest == token["digest"]).values(used_at=now()))
    return token


def bearer(request: Request) -> str | None:
    authorization = request.headers.get("authorization", "")
    return authorization[7:] if authorization.startswith("Bearer ") else None


def account(db: Connection, value: str | None, purpose: str) -> RowMapping:
    session = token_row(db, value, purpose)
    if session is not None and session["used_at"] is None:
        result = (
            db.execute(select(users).where(users.c.id == session["user_id"])).mappings().first()
        )
        if result is not None and result["email_verified_at"] is not None:
            return result
    raise HTTPException(401, "Sign in to continue")


def dashboard_user(db: DB, request: Request) -> RowMapping:
    return account(db, request.cookies.get(COOKIE), "session")


def feedback_user(db: DB, request: Request) -> RowMapping:
    token = bearer(request)
    return account(db, token, "extension") if token else dashboard_user(db, request)


User = Annotated[RowMapping, Depends(dashboard_user)]
FeedbackUser = Annotated[RowMapping, Depends(feedback_user)]


def rate_limit(key: str, maximum: int, seconds: int) -> None:
    rate_limits([(key, maximum)], seconds)


def rate_limits(budgets: list[tuple[str, int]], seconds: int) -> None:
    current = now()
    bucket = int(current.timestamp()) // seconds
    blocked = False
    with engine.begin() as connection:
        connection.execute(limits.delete().where(limits.c.expires_at < current))
        for key, maximum in budgets:
            statement = insert(limits).values(
                key=digest(f"{key}:{bucket}"),
                hits=1,
                expires_at=current + timedelta(seconds=seconds * 2),
            )
            hits = connection.execute(
                statement.on_conflict_do_update(
                    index_elements=[limits.c.key], set_={"hits": limits.c.hits + 1}
                ).returning(limits.c.hits)
            ).scalar_one()
            if hits > maximum:
                blocked = True
                break
    if blocked:
        raise HTTPException(429, "Too many requests. Try again later.")


def dashboard_client_ip(request: Request) -> str | None:
    secret = settings.dashboard_proxy_secret
    address = request.headers.get("x-markzen-client-ip", "")
    timestamp = request.headers.get("x-markzen-client-time", "")
    signature = request.headers.get("x-markzen-client-signature", "")
    if (
        not secret
        or len(address) > 45
        or len(timestamp) != 10
        or not timestamp.isascii()
        or not timestamp.isdecimal()
    ):
        return None
    if len(signature) != 64 or abs(int(now().timestamp()) - int(timestamp)) > 30:
        return None
    message = f"{timestamp}\n{request.method}\n{request.url.path}\n{address}"
    expected = hmac.new(
        secret.get_secret_value().encode(), message.encode(), hashlib.sha256
    ).hexdigest()
    if not signature.isascii() or not hmac.compare_digest(expected, signature):
        return None
    try:
        ip = ip_address(address)
    except ValueError:
        return None
    if isinstance(ip, IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.compressed


def limit_dashboard_auth(
    request: Request, action: str, email: str, per_account: int, per_ip: int
) -> None:
    address = dashboard_client_ip(request)
    if settings.production and address is None:
        raise HTTPException(403, "Authentication requires a verified dashboard request")
    budgets = [(f"auth:{action}:account:{email}", per_account)]
    if address is not None:
        budgets.append((f"auth:{action}:ip:{address}", per_ip))
    rate_limits(budgets, 900)


def client_key(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def clean_url(value: str, *, origin_only: bool = False) -> str:
    try:
        parsed = urlsplit(value)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname or "\\" in value:
            raise ValueError("Invalid URL")
        host = parsed.hostname.encode("idna").decode("ascii")
        if ":" in host:
            host = f"[{host}]"
        port = parsed.port
        standard_port = 443 if parsed.scheme == "https" else 80
        authority = f"{host}:{port}" if port is not None and port != standard_port else host
        return urlunsplit(
            (parsed.scheme, authority, "" if origin_only else parsed.path or "/", "", "")
        )
    except (ValueError, UnicodeError) as exc:
        raise HTTPException(422, "Enter a valid HTTP or HTTPS website address") from exc


def slug(value: str) -> str:
    import re

    base = re.sub("[^a-z0-9]+", "-", value.lower()).strip("-")[:100] or "workspace"
    return f"{base}-{secrets.token_hex(4)}"
