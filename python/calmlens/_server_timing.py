"""The ``Server-Timing`` header CalmLens sends with every API response, read into :class:`ServerTiming`."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Mapping

_DURATION = re.compile(r"[0-9]+(\.[0-9]+)?")
_SPACE = " \t"


@dataclass(frozen=True)
class ServerTiming:
    """How long CalmLens spent on one response, from its ``Server-Timing`` header. The rest of an
    attempt's time (network, TLS, sending the body, the caller's machine) is its
    ``client_overhead_ms``."""
    #: Milliseconds the API spent handling the request, from receiving it to answering.
    total_ms: float
    #: Milliseconds of each named part of that time, such as ``db``, ``moderation`` or ``upload-body``.
    phases: Mapping[str, float] = field(default_factory=dict)
    #: True when the request was the first one a freshly started API instance handled.
    cold: bool = False

    def __post_init__(self) -> None:
        # Keep a plain dict so dataclasses.asdict() works without failing on MappingProxyType.
        object.__setattr__(self, "phases", dict(self.phases))


def _split(value: str, separator: str) -> list[str]:
    """Splits on ``separator`` outside quoted strings."""
    parts: list[str] = []
    current: list[str] = []
    quoted = escaped = False
    for character in value:
        if escaped:
            escaped = False
        elif quoted and character == "\\":
            escaped = True
        elif character == '"':
            quoted = not quoted
        elif character == separator and not quoted:
            parts.append("".join(current))
            current = []
            continue
        current.append(character)
    parts.append("".join(current))
    return parts


def parse_server_timing(value: str | None) -> ServerTiming | None:
    """The timing a ``Server-Timing`` header value holds, or ``None`` when it is missing or empty or
    has no ``total`` with a valid ``dur``. Never raises: metrics it can't read are left out."""
    if not isinstance(value, str):
        return None
    total: float | None = None
    phases: dict[str, float] = {}
    cold = False
    seen: set[str] = set()
    for metric in _split(value, ","):
        name, *params = (part.strip(_SPACE) for part in _split(metric, ";"))
        if not name or name in seen:
            continue
        seen.add(name)
        duration: float | None = None
        seen_params: set[str] = set()
        for param in params:
            key, _, raw = param.partition("=")
            key = key.strip(_SPACE).lower()
            if key in seen_params:
                continue
            seen_params.add(key)
            raw = raw.strip(_SPACE)
            if key == "dur" and _DURATION.fullmatch(raw):
                duration = float(raw)
        if name == "cold":
            cold = True
        elif name == "total":
            total = duration
        elif duration is not None:
            phases[name] = duration
    if total is None:
        return None
    return ServerTiming(total, phases, cold)


def client_overhead_ms(duration_ms: float, timing: ServerTiming | None) -> float | None:
    """The part of an attempt spent outside CalmLens, never negative, or ``None`` without timing."""
    return None if timing is None else max(0.0, duration_ms - timing.total_ms)
