import hashlib
import hmac
import secrets
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlencode
from uuid import UUID

import boto3
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse
from sqlalchemy import select, update
from sqlalchemy.engine import RowMapping

from app.config import settings
from app.contracts import Attachment, Ok, SignedAttachment, UploadRequest
from app.db import DB, engine, now, required, uid
from app.modules.tasks import task_access
from app.schema import attachments
from app.security import FeedbackUser, User

router = APIRouter(tags=["Attachments"])
key = settings.signing_key.encode() if settings.signing_key else secrets.token_bytes(32)
cloud = (
    boto3.client(
        "s3",
        endpoint_url=settings.r2_endpoint,
        region_name="auto",
        aws_access_key_id=settings.r2_access_key,
        aws_secret_access_key=settings.r2_secret_key,
    )
    if settings.r2_bucket
    else None
)
max_size = 8 * 1024 * 1024


def local_path(row: RowMapping) -> Path:
    return settings.state_dir / "attachments" / row["storage_key"]


def signature(identifier: str, action: str, timestamp: int) -> str:
    return hmac.new(key, f"{identifier}:{action}:{timestamp}".encode(), hashlib.sha256).hexdigest()


def signed_url(row: RowMapping, action: str) -> str:
    if cloud is not None:
        params = {"Bucket": settings.r2_bucket, "Key": row["storage_key"]}
        if action == "put":
            params["Key"] = "staging/" + row["storage_key"]
            params["ContentType"] = row["content_type"]
        return cloud.generate_presigned_url(
            "put_object" if action == "put" else "get_object",
            Params=params,
            ExpiresIn=300,
        )
    expires = int(now().timestamp()) + 300
    query = urlencode({"expires": expires, "sig": signature(row["id"], action, expires)})
    return f"{settings.api_origin}/api/v1/attachments/local/{row['id']}?{query}"


def validate_signature(identifier: UUID, action: str, expires: int, sig: str) -> None:
    if expires < int(now().timestamp()) or not hmac.compare_digest(
        signature(str(identifier), action, expires), sig
    ):
        raise HTTPException(403, "Upload or download link has expired")
    if cloud is not None:
        raise HTTPException(404, "Local storage is disabled")


def signature_matches_type(data: bytes, kind: str) -> bool:
    return (
        (kind == "image/png" and data.startswith(b"\x89PNG\r\n\x1a\n"))
        or (kind == "image/jpeg" and data.startswith(b"\xff\xd8\xff"))
        or (kind == "image/webp" and data[:4] == b"RIFF" and data[8:12] == b"WEBP")
    )


def get_record(db: DB, attachment_id: UUID, *, lock: bool = False) -> RowMapping:
    query = select(attachments).where(attachments.c.id == str(attachment_id))
    return required(db.execute(query.with_for_update() if lock else query).mappings().first())


@router.get("/tasks/{task_id}/attachments", response_model=list[Attachment])
def get_attachments(task_id: UUID, db: DB, user: User) -> list[Attachment]:
    task_access(db, str(task_id), user["id"])
    return [
        Attachment.model_validate(row)
        for row in db.execute(
            select(attachments).where(
                attachments.c.task_id == str(task_id),
                attachments.c.completed.is_(True),
            )
        ).mappings()
    ]


@router.post("/attachments/upload-url", response_model=SignedAttachment)
def upload_url(data: UploadRequest, task_id: UUID, db: DB, user: FeedbackUser) -> SignedAttachment:
    task_access(db, str(task_id), user["id"], write=True)
    row = (
        db.execute(
            attachments.insert()
            .values(
                **data.model_dump(),
                id=uid(),
                task_id=str(task_id),
                storage_key=secrets.token_hex(24),
                uploaded_by=user["id"],
            )
            .returning(attachments)
        )
        .mappings()
        .one()
    )
    return SignedAttachment(attachment=Attachment.model_validate(row), url=signed_url(row, "put"))


@router.put("/attachments/local/{attachment_id}", status_code=204)
async def upload_local(
    attachment_id: UUID, expires: int, sig: str, request: Request, db: DB
) -> Response:
    validate_signature(attachment_id, "put", expires, sig)
    row = (
        db.execute(
            select(attachments).where(attachments.c.id == str(attachment_id)).with_for_update()
        )
        .mappings()
        .first()
    )
    row = required(row)
    if row["completed"] or row["content_type"] != request.headers.get("content-type"):
        raise HTTPException(409, "Upload has already completed or the image type has changed")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > min(max_size, row["file_size"]):
            raise HTTPException(413, "File exceeds expected size")
        data.extend(chunk)
    if len(data) != row["file_size"] or not signature_matches_type(
        bytes(data[:12]), row["content_type"]
    ):
        raise HTTPException(422, "Image bytes do not match the expected size and type")
    path = local_path(row)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(f".{secrets.token_hex(8)}.tmp")
    try:
        temp.write_bytes(data)
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)
    return Response(status_code=204)


@router.post("/attachments/complete", response_model=Attachment)
def complete(attachment_id: UUID, db: DB, user: FeedbackUser) -> Attachment:
    row = get_record(db, attachment_id, lock=True)
    task_access(db, row["task_id"], user["id"], write=True)
    if row["uploaded_by"] != user["id"]:
        raise HTTPException(403, "Only the uploader can complete this attachment")
    if row["completed"]:
        return Attachment.model_validate(row)
    if cloud is not None:
        try:
            staged_key = "staging/" + row["storage_key"]
            obj = cloud.head_object(Bucket=settings.r2_bucket, Key=staged_key)
            if (obj["ContentLength"], obj["ContentType"]) != (
                row["file_size"],
                row["content_type"],
            ):
                raise HTTPException(422, "Upload size or type does not match")
            stream = cloud.get_object(
                Bucket=settings.r2_bucket, Key=staged_key, Range="bytes=0-11", IfMatch=obj["ETag"]
            )["Body"]
            try:
                if not signature_matches_type(stream.read(12), row["content_type"]):
                    raise HTTPException(422, "Image bytes do not match the expected type")
            finally:
                stream.close()
            cloud.copy_object(
                Bucket=settings.r2_bucket,
                Key=row["storage_key"],
                CopySource={"Bucket": settings.r2_bucket, "Key": staged_key},
                CopySourceIfMatch=obj["ETag"],
            )
        except cloud.exceptions.ClientError as exc:
            raise HTTPException(409, "Upload is not available") from exc
    elif not local_path(row).is_file() or local_path(row).stat().st_size != row["file_size"]:
        raise HTTPException(409, "Upload is not available")
    changed = (
        db.execute(
            update(attachments)
            .where(attachments.c.id == str(attachment_id))
            .values(completed=True)
            .returning(attachments)
        )
        .mappings()
        .one()
    )
    return Attachment.model_validate(changed)


@router.get("/attachments/{attachment_id}/download-url", response_model=SignedAttachment)
def download_url(attachment_id: UUID, db: DB, user: User) -> SignedAttachment:
    row = get_record(db, attachment_id)
    task_access(db, row["task_id"], user["id"])
    if not row["completed"]:
        raise HTTPException(404, "Attachment not available")
    return SignedAttachment(attachment=Attachment.model_validate(row), url=signed_url(row, "get"))


@router.get("/attachments/local/{attachment_id}")
def download_local(attachment_id: UUID, expires: int, sig: str, db: DB) -> FileResponse:
    validate_signature(attachment_id, "get", expires, sig)
    row = get_record(db, attachment_id)
    if not row["completed"] or not local_path(row).is_file():
        raise HTTPException(404, "Attachment not available")
    return FileResponse(
        local_path(row),
        media_type=row["content_type"],
        filename=row["file_name"],
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


def delete_blob(row: RowMapping) -> None:
    if cloud is not None:
        cloud.delete_object(Bucket=settings.r2_bucket, Key=row["storage_key"])
        cloud.delete_object(Bucket=settings.r2_bucket, Key="staging/" + row["storage_key"])
    else:
        local_path(row).unlink(missing_ok=True)


@router.delete("/attachments/{attachment_id}", response_model=Ok)
def remove_attachment(attachment_id: UUID, db: DB, user: User) -> Ok:
    row = get_record(db, attachment_id)
    task = task_access(db, row["task_id"], user["id"], write=True)
    if row["uploaded_by"] != user["id"] and task["reporter_user_id"] != user["id"]:
        raise HTTPException(403, "Attachment belongs to another user")
    delete_blob(row)
    db.execute(attachments.delete().where(attachments.c.id == str(attachment_id)))
    return Ok()


def clean_abandoned() -> None:
    with engine.begin() as db:
        statement = select(attachments).where(attachments.c.created_at < now() - timedelta(days=1))
        for row in db.execute(statement.with_for_update(skip_locked=True)).mappings():
            if not row["completed"]:
                delete_blob(row)
                db.execute(attachments.delete().where(attachments.c.id == row["id"]))
            elif cloud is not None:
                cloud.delete_object(Bucket=settings.r2_bucket, Key="staging/" + row["storage_key"])


if __name__ == "__main__":
    clean_abandoned()
