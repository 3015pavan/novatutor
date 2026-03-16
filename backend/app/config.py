import logging
from functools import lru_cache

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    supabase_url: str
    supabase_key: str
    aws_access_key_id: str
    aws_secret_access_key: str
    aws_region: str = "us-east-1"
    bedrock_mode: str = "auto"
    nova_pro_model_id: str = "amazon.nova-pro-v1:0"
    nova_reel_model_id: str = "amazon.nova-reel-v1:1"
    nova_embeddings_model_id: str = "amazon.nova-2-multimodal-embeddings-v1:0"
    use_live_nova_reel: bool = False
    use_live_nova_sonic: bool = False
    use_live_nova_act: bool = False
    nova_reel_output_s3_uri: str | None = None
    nova_reel_poll_seconds: int = 10
    nova_reel_timeout_seconds: int = 900
    multimodal_index_limit_pages: int = 8
    polly_voice_id: str = "Matthew"
    cors_origins: str = "http://localhost:3000"
    log_level: str = "INFO"

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}


@lru_cache
def get_settings() -> Settings:
    return Settings()


def setup_logging(level: str = "INFO") -> None:
    logging.basicConfig(
        level=getattr(logging, level.upper(), logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
