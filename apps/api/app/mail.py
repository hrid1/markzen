import logging
import smtplib
from email.message import EmailMessage
from uuid import uuid4

from app.config import settings


def send_mail(recipient: str, subject: str, content: str) -> None:
    message = EmailMessage()
    message["To"] = recipient
    message["From"] = settings.mail_from
    message["Subject"] = subject
    message.set_content(content)
    if settings.mail_host:
        with smtplib.SMTP(settings.mail_host, settings.mail_port, timeout=5) as smtp:
            smtp.send_message(message)
    else:
        outbox = settings.state_dir / "mail"
        outbox.mkdir(parents=True, exist_ok=True)
        with (outbox / f"{uuid4()}.eml").open("xb") as target:
            target.write(message.as_bytes())


def send_notice(recipient: str, subject: str, content: str) -> None:
    try:
        send_mail(recipient, subject, content)
    except (OSError, smtplib.SMTPException):
        logging.getLogger("markzen.mail").warning("Notification email delivery failed")
