from collections.abc import Iterator
from datetime import datetime, timezone
from typing import Annotated, Any
from uuid import uuid4

from fastapi import BackgroundTasks, Depends, HTTPException
from sqlalchemy import RowMapping, create_engine
from sqlalchemy.engine import Connection

from app.config import settings
from app.mail import send_notice

engine = create_engine(settings.database_url, pool_pre_ping=True)


def database(background: BackgroundTasks) -> Iterator[Connection]:
    queued: list[tuple[str, str, str]] = []
    with engine.begin() as connection:
        connection.info["markzen_notice_mail"] = queued
        try:
            yield connection
        finally:
            connection.info.pop("markzen_notice_mail", None)
    for message in queued:
        background.add_task(send_notice, *message)


DB = Annotated[Connection, Depends(database, scope="function")]


def now() -> datetime:
    return datetime.now(timezone.utc)


def uid() -> str:
    return str(uuid4())


def required(row: RowMapping | None, detail: str = "Resource not found") -> RowMapping:
    if row is None:
        raise HTTPException(404, detail)
    return row


def mapping(row: RowMapping) -> dict[str, Any]:
    return dict(row)
