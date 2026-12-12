"""The module's settings, from its ``config`` block in ``homeserver.yaml``."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Any, Mapping

DECISIONS = ("allowed", "limited", "age-restricted", "blocked", "purged")


class ConfigError(Exception):
    """A setting that is missing or invalid, named by its key."""

    def __init__(self, key: str, message: str) -> None:
        super().__init__(f"calmlens_synapse: {key} {message}")
        self.key = key


@dataclass(frozen=True)
class Config:
    api_key: str
    project_id: str
    base_url: str | None = None
    #: How long one message's check may take; the sender waits for it.
    timeout_ms: int = 3_000
    #: ``open`` accepts, ``closed`` refuses a message CalmLens couldn't check in time.
    failure_mode: str = "open"
    remove_decisions: frozenset[str] = frozenset({"age-restricted", "blocked", "purged"})
    #: Earlier messages of the room or thread sent as context, 0 to 20.
    context_messages: int = 5
    moderate_media: bool = True
    #: Also check events and media from other homeservers, not only this one's users.
    moderate_federated: bool = False
    exempt_users: frozenset[str] = field(default_factory=frozenset)
    uploader_id: str | None = None
    #: What a refused sender's client is told.
    error_message: str = "This message wasn't sent because it breaks the community rules."


def _string(config: Mapping[str, Any], key: str, env: str | None = None) -> str | None:
    value = config.get(key)
    if value is None and env is not None:
        value = os.environ.get(env)
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise ConfigError(key, "must be a string")
    return value


def _integer(config: Mapping[str, Any], key: str, default: int, low: int, high: int) -> int:
    value = config.get(key, default)
    if type(value) is not int or not low <= value <= high:
        raise ConfigError(key, f"must be a whole number from {low} to {high}")
    return value


def _boolean(config: Mapping[str, Any], key: str, default: bool) -> bool:
    value = config.get(key, default)
    if not isinstance(value, bool):
        raise ConfigError(key, "must be true or false")
    return value


def _strings(config: Mapping[str, Any], key: str, default: frozenset[str]) -> frozenset[str]:
    value = config.get(key)
    if value is None:
        return default
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise ConfigError(key, "must be a list of strings")
    return frozenset(value)


def parse_config(config: Mapping[str, Any] | None) -> Config:
    """Reads the module's settings. The API key and project may come from the
    ``CALMLENS_API_KEY`` and ``CALMLENS_PROJECT_ID`` environment variables instead, so the key
    stays out of ``homeserver.yaml``."""
    config = config or {}
    api_key = _string(config, "api_key", "CALMLENS_API_KEY")
    project_id = _string(config, "project_id", "CALMLENS_PROJECT_ID")
    if api_key is None:
        raise ConfigError("api_key", "is required (or set CALMLENS_API_KEY)")
    if project_id is None:
        raise ConfigError("project_id", "is required (or set CALMLENS_PROJECT_ID)")
    failure_mode = config.get("failure_mode", "open")
    if failure_mode not in ("open", "closed"):
        raise ConfigError("failure_mode", "must be open or closed")
    remove_decisions = _strings(config, "remove_decisions", Config.remove_decisions)
    unknown = sorted(remove_decisions - set(DECISIONS))
    if unknown:
        raise ConfigError("remove_decisions", f"has {unknown[0]}, which isn't a decision")
    return Config(
        api_key=api_key,
        project_id=project_id,
        base_url=_string(config, "base_url", "CALMLENS_BASE_URL"),
        timeout_ms=_integer(config, "timeout_ms", Config.timeout_ms, 100, 60_000),
        failure_mode=failure_mode,
        remove_decisions=remove_decisions,
        context_messages=_integer(config, "context_messages", Config.context_messages, 0, 20),
        moderate_media=_boolean(config, "moderate_media", Config.moderate_media),
        moderate_federated=_boolean(config, "moderate_federated", Config.moderate_federated),
        exempt_users=_strings(config, "exempt_users", frozenset()),
        uploader_id=_string(config, "uploader_id"),
        error_message=_string(config, "error_message") or Config.error_message,
    )
