from pathlib import Path

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="MARKZEN_", extra="ignore")

    database_url: str = "postgresql+psycopg://markzen:markzen@127.0.0.1:5432/markzen"
    migration_database_url: SecretStr | None = None
    dashboard_proxy_secret: SecretStr | None = None
    dashboard_origin: str = "http://127.0.0.1:3100"
    api_origin: str = "http://127.0.0.1:8000"
    widget_url: str = "http://127.0.0.1:4300/markzen.js"
    secure_cookies: bool = False
    production: bool = False
    state_dir: Path = Path(".state")
    mail_host: str = ""
    mail_port: int = 1025
    mail_from: str = "Markzen <markzen@localhost>"
    extension_redirect: str = ""
    signing_key: str = ""
    r2_endpoint: str = ""
    r2_bucket: str = ""
    r2_access_key: str = ""
    r2_secret_key: str = ""

    @model_validator(mode="after")
    def validate_production(self) -> "Settings":
        if self.production and (
            not self.secure_cookies
            or not self.dashboard_origin.startswith("https://")
            or not self.api_origin.startswith("https://")
            or len(self.signing_key) < 32
            or not self.mail_host
            or self.dashboard_proxy_secret is None
            or len(self.dashboard_proxy_secret.get_secret_value()) < 32
        ):
            raise ValueError(
                "Production requires HTTPS origins, secure cookies, mail, and signing and dashboard proxy keys"
            )
        if any(
            (self.r2_endpoint, self.r2_bucket, self.r2_access_key, self.r2_secret_key)
        ) and not all((self.r2_endpoint, self.r2_bucket, self.r2_access_key, self.r2_secret_key)):
            raise ValueError("Set all four R2 configuration values")
        return self


settings = Settings()
