"""Standard-library HTTP client. Options and responses keep the API's camelCase keys."""
from __future__ import annotations

import base64
import contextvars
import copy
import functools
import inspect
import logging
import hashlib
import hmac
import http.client
import io
import json
import math
import os
import platform
import queue
import random
import re
import select
import socket
import ssl
import threading
import time
import uuid
import zlib
from collections.abc import Iterator, Mapping
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor
from concurrent.futures import wait as wait_for_futures
from dataclasses import dataclass, field
from decimal import Decimal
from types import TracebackType
from typing import Any, BinaryIO, Callable, List, Literal, Protocol, TypedDict, TypeVar, cast
from urllib.parse import parse_qs, quote, unquote, urlencode, urlsplit
from urllib.request import getproxies, proxy_bypass

from . import error_codes
from ._option_keys import NULLABLE_OPTION_KEYS
from ._server_timing import ServerTiming, client_overhead_ms, parse_server_timing
from ._transform_schema import TRANSFORM_OPTIONS_SCHEMA
from ._file_types import is_file_type
from ._upload_mime_types import UPLOAD_MIME_PREFIXES, UPLOAD_MIME_REJECTED, UPLOAD_MIME_SUFFIXES, UPLOAD_MIME_TYPES
from ._version import __version__
from .errors import (CalmLensAPIError, CalmLensCancelledError, CalmLensConfigurationError, CalmLensConnectionError, CalmLensError,
                     CalmLensInvalidArgumentError, CalmLensInvalidResponseError, CalmLensTimeoutError, _error,
                     _parse_retry_after, api_error_class, MAX_ERROR_BODY_CHARACTERS)
from ._object import CalmLensObject, CalmLensResponse, ListObject
from .types import (IMAGE_TRANSFORM_COLOUR_KEYS, Asset, AssetBatchOperation, BundleSubAssetParams, DeleteAssetResult, AssetPage, AssetReviewRequest, AssetTimelinePage,
                    AssetSearchResponse, AssetInfo, CdnResource, CdnTransform, Content, Event, EventType, WebhookEventPayload,
                    EventsPage, Folder, FolderPage, Lens, ImageTransformOptions, LensDefinition, LensType,
                    BatchAssetsResponse, KnownEventType, KnownPolicyPresetId, ModerationContext,
                    PartContent, DetectionFeaturesParams, ProcessingOptions, SearchMode, ServeInit, SignedAssetUrl, SignedClientToken,
                    HashList, HashListAction, HashListEntry, HashListEntryPage, HashListPage, Policy, PolicyPage,
                    Author, AuthorExport, AuthorPage, AuthorSignalList, AuthorStatus, HumanCheckMode,
                    DiscussionPost, SignClientTokenAuthorOptions, SignClientTokenReadOptions, SignClientTokenUploadOptions,
                    DiscussionImportLineParams,
                    DiscussionImportResult, DiscussionPostPage, DiscussionPremoderation, DiscussionSettingsParams, DiscussionPostStatus, SiteThemeParams,
                    DiscussionThread, DiscussionThreadPage, DiscussionThreadStatus, DiscussionThreadVisibility,
                    CustomDomain, CustomDomainPage, SharedPage, SharedPageCollectionParams, SharedPagePage, SharedPageSectionParams,
                    PolicySettings, LensPage, AssetTimelineSegment, EnsureUploadersResponse,
                    MetadataField, MetadataFieldDefinition, MetadataFieldIcon, MetadataFieldsResource, MetadataFieldType,
                    MetadataInput,
                    ProjectSettingsResource, ProjectUsage, UsagePeriod,
                    PublicProjectSettingsInput, Uploader, UploaderAccess, UploaderDefinition,
                    UploaderPage, UploaderTypeSettingsParams,
                    ViewerClaims, Visibility, ModerationContextParams, PolicySettingsParams, PolicySettingsPatch,
                    PublicProjectSettingsPatch, ClassificationCategory, DecisionReason, ModerationCategory,
                    ProcessingParams, SimilarAssets, SimilarAssetsMode, UploadFolder)
from .webhooks import parse_webhook_event, verify_webhook_signature

__all__ = ["CalmLensServerClient", "CDNResponse", "Transport", "TransportRequest", "TransportResponse",
           "RequestOptions", "AppInfo", "CalmLensResponse", "RequestAttempt", "ServerTiming", "DEFAULT_TIMEOUT", "CDN_RESOURCES",
           "DEFAULT_SIGNED_URL_EXPIRES_IN", "MAX_SIGNED_URL_EXPIRES_IN",
           "DEFAULT_CONNECT_TIMEOUT", "DEFAULT_MAX_RETRIES", "DEFAULT_MAX_RESPONSE_BYTES", "DEFAULT_PART_SIZE_BYTES",
           "MIN_PART_SIZE_BYTES", "MAX_PART_SIZE_BYTES", "USER_AGENT"]


@dataclass(frozen=True)
class TransportRequest:
    """One HTTP request for a :data:`Transport` to send, exactly as given: the client has already
    added every header (``User-Agent``, ``X-CalmLens-Client``, ``X-Api-Key``, ``Content-Type``,
    ``Idempotency-Key``). A
    ``body`` that is a binary file is streamed and can be read only once."""
    method: str
    url: str
    headers: Mapping[str, str] = field(default_factory=dict)
    body: bytes | BinaryIO | None = None

    def get_header(self, name: str) -> str | None:
        """A header's value, whatever the case of its name, or ``None``."""
        return next((value for key, value in self.headers.items() if key.lower() == name.lower()), None)

    def __repr__(self) -> str:
        """The request with its API key redacted, safe to log."""
        headers = {key: "[redacted]" if key.lower() == "x-api-key" else value for key, value in self.headers.items()}
        return (f"TransportRequest(method={self.method!r}, url={self.url!r}, headers={headers!r}, "
                f"body={self.body!r})")


class TransportResponse(Protocol):
    """The context-managed response a custom ``transport`` returns. A ``headers`` attribute (a
    mapping or ``(name, value)`` pairs) is read when present."""
    status: int

    def read(self, amount: int | None = ..., /) -> bytes: ...

    def close(self) -> None: ...

    def __enter__(self) -> TransportResponse: ...

    def __exit__(self, exc_type: type[BaseException] | None, exc: BaseException | None,
                 traceback: TracebackType | None, /) -> object: ...


#: ``transport(request, timeout)``: sends ``request`` and returns its response. ``timeout`` is the
#: seconds the connection may stay silent. Adapters for ``requests``, ``httpx`` or ``urllib3`` take
#: the :class:`TransportRequest` and return an object with ``status``, ``headers`` and ``read()``.
Transport = Callable[[TransportRequest, float], TransportResponse]

class RequestOptions(TypedDict, total=False):
    """Options for one call, as its ``options`` keyword argument, such as
    ``client.assets.retrieve(asset_id=..., options={"timeout": 5, "max_retries": 0})``. Every
    request the call sends uses them: the parts of an upload, the checks of ``wait_for_decision``
    and the later pages of an iterator."""
    #: Seconds the connection may stay silent, instead of the client's ``timeout``.
    timeout: float
    #: Milliseconds the whole call may take, a positive whole number: every attempt, the waits
    #: between retries (``Retry-After`` included) and ``wait_for_decision``'s polling. Once it
    #: passes, the call raises ``sdk/timeout`` and makes no further attempt; a retry whose wait would
    #: reach it isn't made, so the last attempt's error is raised. A list call's deadline covers
    #: each page.
    deadline_ms: int
    #: Retries instead of the client's ``max_retries``.
    max_retries: int
    #: Makes a write safe to retry: every write (POST, PUT, PATCH, DELETE) honours it, and the
    #: API answers a repeat with the first result. Uploads generate one when it is left out.
    idempotency_key: str
    #: Extra request headers. The API key header can't be replaced.
    headers: Mapping[str, str]
    #: Query parameters the SDK doesn't know, sent as given.
    extra_query: Mapping[str, Any]
    #: JSON body fields the SDK doesn't know, sent as given.
    extra_body: Mapping[str, Any]


class _AppInfoRequired(TypedDict):
    name: str


class AppInfo(_AppInfoRequired, total=False):
    """Your application, added to the ``User-Agent`` header as `` name/version (url)``."""
    version: str
    url: str


@dataclass(frozen=True)
class RequestAttempt:
    """One attempt at a request, as the client's ``on_attempt`` hook receives it. It never holds the
    API key, bodies, upload tokens or signed URLs."""
    #: The SDK operation, such as ``assets.retrieve``, or ``None`` for :meth:`CalmLensServerClient.request`.
    operation: str | None
    method: str
    #: The URL path, without the query.
    path: str
    #: 1 for the first attempt, 2 for the first retry and so on.
    attempt: int
    #: Milliseconds the client waits before retrying, or ``None`` when it doesn't retry.
    delay_ms: float | None
    #: The response's HTTP status, or ``None`` when no response arrived.
    status: int | None
    request_id: str | None
    #: Milliseconds the attempt took. Every duration the hook receives is in milliseconds.
    duration_ms: float
    #: The error code the attempt failed with, such as ``sdk/http-error`` or
    #: ``sdk/transport-error``, or ``None`` when it succeeded.
    error_code: str | None = None
    #: How long CalmLens spent on the attempt, from the response's ``Server-Timing`` header, or
    #: ``None`` when no response arrived or the header was missing or unreadable.
    server_timing: ServerTiming | None = None
    #: Milliseconds of the attempt spent outside CalmLens (network, TLS, sending the body, this
    #: machine): ``duration_ms`` less ``server_timing.total_ms``, never negative; ``None`` without
    #: ``server_timing``.
    client_overhead_ms: float | None = None


#: The operation the current call runs and its :class:`RequestOptions`.
_CALL: contextvars.ContextVar[tuple[str | None, RequestOptions]] = contextvars.ContextVar(
    "calmlens_call", default=(None, {}))
#: The response of the last request the current context sent, for the result it becomes.
_LAST_RESPONSE: contextvars.ContextVar[CalmLensResponse | None] = contextvars.ContextVar(
    "calmlens_last_response", default=None)
#: Set when the asynchronous call this context runs for is cancelled (see ``_async_client._run``).
_CANCELLED: contextvars.ContextVar[threading.Event | None] = contextvars.ContextVar(
    "calmlens_cancelled", default=None)
_REQUEST_OPTION_KEYS = frozenset(RequestOptions.__annotations__)

_Sent = TypeVar("_Sent")


def _as_operation(operation: str, send: Callable[[], _Sent]) -> _Sent:
    """Send a request of the current call as ``operation``, such as the parts of an upload as
    ``assets.uploadPart``, so the attempt hook, logs and mock name it as they name that method."""
    token = _CALL.set((operation, _CALL.get()[1]))
    try:
        return send()
    finally:
        _CALL.reset(token)


def _timing_summary(timing: ServerTiming | None, overhead: float | None) -> str:
    """`` (server 380 ms: db 120, moderation 210; client 860 ms)``: the server's total, its three
    largest phases and the client overhead, or nothing without timing."""
    if timing is None or overhead is None:
        return ""
    largest = sorted(timing.phases.items(), key=lambda phase: -phase[1])[:3]
    phases = ": " + ", ".join(f"{name} {duration:.0f}" for name, duration in largest) if largest else ""
    return f" (server {timing.total_ms:.0f} ms{phases}; client {overhead:.0f} ms{', cold start' if timing.cold else ''})"


@dataclass(frozen=True)
class _Deadline:
    """When the current call's ``deadline_ms`` passes, on its client's clock."""
    clock: Callable[[], float]
    at: float

    def remaining(self) -> float:
        return self.at - self.clock()


#: The current call's deadline, set when a call with ``deadline_ms`` starts. A call made inside
#: another keeps the earlier of the two.
_DEADLINE: contextvars.ContextVar[_Deadline | None] = contextvars.ContextVar("calmlens_deadline", default=None)


def _check_cancelled() -> None:
    """Stop a cancelled call before it sends another request or retries."""
    cancelled = _CANCELLED.get()
    if cancelled is not None and cancelled.is_set():
        raise CalmLensCancelledError(error_codes.SDK_CANCELLED, "The call was cancelled")


class _StopSending(threading.Event):
    """Set once an upload's other parts should stop: on its own, or when its call is cancelled."""

    def __init__(self, cancelled: threading.Event | None) -> None:
        super().__init__()
        self._cancelled = cancelled

    def is_set(self) -> bool:
        return super().is_set() or (self._cancelled is not None and self._cancelled.is_set())


_Function = TypeVar("_Function", bound=Callable[..., Any])


def _request_options(value: object) -> RequestOptions:
    if value is None:
        return {}
    if not isinstance(value, Mapping):
        raise _invalid("options must be a dict of request options")
    unknown = sorted(str(key) for key in value if key not in _REQUEST_OPTION_KEYS)
    if unknown:
        raise _invalid(f"Unknown request option{'s' if len(unknown) > 1 else ''}: {', '.join(unknown)}")
    options = cast(RequestOptions, dict(value))
    if "timeout" in options:
        _positive_number("options.timeout", options["timeout"])
    if "deadline_ms" in options:
        deadline_ms = options["deadline_ms"]
        if type(deadline_ms) is not int or deadline_ms < 1:
            raise _invalid("options.deadline_ms must be a positive whole number of milliseconds")
    if "max_retries" in options:
        _max_retries(options["max_retries"])
    for key in ("headers", "extra_query", "extra_body"):
        if key in options and not isinstance(options.get(key), Mapping):
            raise _invalid(f"options.{key} must be a dict")
    return options


def _call_options() -> RequestOptions:
    return _CALL.get()[1]


def _earlier(first: _Deadline | None, second: _Deadline) -> _Deadline:
    return second if first is None or second.at < first.at else first


def _for_page(fetch: Callable[[], Any]) -> Any:
    """Fetch a list page with a deadline of its own: a list call's ``deadline_ms`` covers each page."""
    deadline, deadline_ms = _DEADLINE.get(), _call_options().get("deadline_ms")
    if deadline is None or deadline_ms is None:
        return fetch()
    token = _DEADLINE.set(_Deadline(deadline.clock, deadline.clock() + deadline_ms / 1000))
    try:
        return fetch()
    finally:
        _DEADLINE.reset(token)


def _call_deadline_passed() -> CalmLensTimeoutError:
    return CalmLensTimeoutError(error_codes.SDK_TIMEOUT, "The call's deadline passed")


def _in_context(context: contextvars.Context, iterator: Iterator[_Item]) -> Iterator[_Item]:
    """``iterator`` run in ``context``: a lazy iterator sends its requests with its call's options."""
    while True:
        try:
            item = context.run(next, iterator)
        except StopIteration:
            return
        yield item


def _operation(operation: str | None) -> Callable[[_Function], _Function]:
    """Run a public method as ``operation`` with its ``options`` keyword: every request it sends,
    now or as its iterator is consumed, uses them. A call made inside another keeps the outer
    call's operation and options unless it is given its own."""
    def decorate(method: _Function) -> _Function:
        @functools.wraps(method)
        def call(*args: Any, **keywords: Any) -> Any:
            outer_operation, outer_options = _CALL.get()
            given = keywords.get("options")
            options = _request_options(given) if given is not None else outer_options
            token = _CALL.set((outer_operation or operation, options))
            deadline_token = None
            if given is not None and "deadline_ms" in options:
                # The deadline starts with the call; one made within another keeps the earlier one.
                owner = args[0]
                clock = (owner if isinstance(owner, CalmLensServerClient) else owner._c)._clock
                deadline_token = _DEADLINE.set(_earlier(_DEADLINE.get(), _Deadline(
                    clock, clock() + options["deadline_ms"] / 1000)))
            try:
                result = method(*args, **keywords)
                if inspect.isgenerator(result):
                    return _in_context(contextvars.copy_context(), result)
                return result
            finally:
                if deadline_token is not None:
                    _DEADLINE.reset(deadline_token)
                _CALL.reset(token)
        setattr(call, "_operation", operation)
        return cast(_Function, call)
    return decorate


def _resource(namespace: str) -> Callable[[_Resource], _Resource]:
    """Give every public method of a resource class its operation (``assets.listChildren``)."""
    def decorate(cls: _Resource) -> _Resource:
        for name, value in list(vars(cls).items()):
            if not name.startswith("_") and inspect.isfunction(value) and not hasattr(value, "_operation"):
                setattr(cls, name, _operation(f"{namespace}.{_camel(name)}")(value))
        return cls
    return decorate


_Resource = TypeVar("_Resource", bound=type)

#: Seconds a connection may stay silent (no bytes sent or received) before ``sdk/timeout``.
#: It is not a limit on the whole transfer, so large uploads and downloads are not cut off.
DEFAULT_TIMEOUT = 120.0
#: Seconds allowed to open a connection (TCP, proxy CONNECT and TLS handshake).
DEFAULT_CONNECT_TIMEOUT = 10.0
#: Retries after the first attempt for requests that are safe to resend.
DEFAULT_MAX_RETRIES = 2
#: Default largest API response body the client reads (CDN downloads are streamed and unlimited).
DEFAULT_MAX_RESPONSE_BYTES = 32 * 1024 * 1024
#: Content larger than ``part_size_bytes`` is uploaded automatically in parts of this many bytes.
DEFAULT_PART_SIZE_BYTES = 8 * 1024 * 1024
#: The smallest and largest ``part_size_bytes`` (every part but the last is at least 5 MiB).
MIN_PART_SIZE_BYTES = 5 * 1024 * 1024
MAX_PART_SIZE_BYTES = 64 * 1024 * 1024
#: The longest ``idempotency_key`` of an upload that is split: each part's key adds ``:part-<n>``.
_MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH = 240
#: How many parts of one upload are sent at once, by an API that takes them in any order.
_PARALLEL_PARTS = 4
#: How many interrupted split uploads' keys a client remembers, the most recent kept.
_MAX_INTERRUPTED_UPLOADS = 1000


class _InterruptedUploads:
    """The idempotency keys of split uploads this client started that didn't finish, so a later
    call with the same key asks which parts the API stored before sending any. Thread-safe and
    bounded to the most recent ``_MAX_INTERRUPTED_UPLOADS`` keys."""

    def __init__(self) -> None:
        self._keys: dict[str, None] = {}
        self._lock = threading.Lock()

    def add(self, key: str) -> None:
        with self._lock:
            self._keys.pop(key, None)
            self._keys[key] = None
            while len(self._keys) > _MAX_INTERRUPTED_UPLOADS:
                del self._keys[next(iter(self._keys))]

    def discard(self, key: str) -> None:
        with self._lock:
            self._keys.pop(key, None)

    def __contains__(self, key: object) -> bool:
        with self._lock:
            return key in self._keys


#: Seconds before the first retry; each later retry waits twice as long, up to ``_RETRY_MAX_DELAY``.
#: Half of each wait is fixed and half random.
_RETRY_BASE_DELAY = 0.5
_RETRY_MAX_DELAY = 8.0
#: ``Retry-After`` values above this are not waited for; the error is raised instead.
_MAX_RETRY_AFTER_SECONDS = 60.0
USER_AGENT = f"calmlens-python/{__version__} ({platform.python_implementation().lower()}/{platform.python_version()})"
#: The ``X-CalmLens-Client`` header every request sends: the SDK's name and version, as in ``USER_AGENT``.
CLIENT_HEADER = f"calmlens-python/{__version__}"

#: The API base URL when neither ``base_url`` nor ``CALMLENS_BASE_URL`` gives one.
DEFAULT_BASE_URL = "https://api.calmlens.com/v1"
_ENV_BASE_URL, _ENV_LOG = "CALMLENS_BASE_URL", "CALMLENS_LOG"
_LOGGER = logging.getLogger("calmlens")
_LOGGER.addHandler(logging.NullHandler())
_logging_configured = False


def _default_logger() -> logging.Logger:
    """The ``calmlens`` logger, printing to standard error at the ``CALMLENS_LOG`` level (``info`` or
    ``debug``) when it is set."""
    global _logging_configured
    level = {"info": logging.INFO, "debug": logging.DEBUG}.get(os.environ.get(_ENV_LOG, "").strip().lower())
    if level is not None and not _logging_configured:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("calmlens %(levelname)s %(message)s"))
        _LOGGER.addHandler(handler)
        _LOGGER.setLevel(level)
        _logging_configured = True
    return _LOGGER


def _app_info(app_info: object) -> str:
    """The ``User-Agent`` suffix for ``app_info``: `` name/version (url)``."""
    if app_info is None:
        return ""
    if not isinstance(app_info, Mapping) or not isinstance(app_info.get("name"), str) or not app_info["name"] \
            or any(key not in ("name", "version", "url") for key in app_info) \
            or any(not isinstance(app_info[key], str) for key in app_info):
        raise _invalid("app_info must be {\"name\": str, \"version\"?: str, \"url\"?: str}",
                       error_codes.SDK_INVALID_CONFIG)
    name, version, url = app_info["name"], app_info.get("version"), app_info.get("url")
    if not _APP_NAME.fullmatch(name) or (version is not None and not _APP_VERSION.fullmatch(version)) \
            or (url is not None and not _APP_URL.fullmatch(url)):
        raise _invalid("app_info needs a name without spaces, slashes or parentheses, a version without spaces or "
                       "parentheses, and a url without parentheses, in printable ASCII", error_codes.SDK_INVALID_CONFIG)
    suffix = " " + name + (f"/{version}" if version else "")
    if url:
        suffix += f" ({url})"
    return str(suffix)


_APP_NAME = re.compile(r"[!-'*-.0-~]+")
_APP_VERSION = re.compile(r"[!-'*-~]+")
_APP_URL = re.compile(r"[ -'*-~]*")


_RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
_ENV_API_KEY, _ENV_PROJECT_ID = "CALMLENS_API_KEY", "CALMLENS_PROJECT_ID"
# Only what can be sent as a header is checked: the API decides whether a key is real.
_API_KEY_HEADER_VALUE = re.compile(r"[\x21-\x7e]+")


class _Unset:
    def __repr__(self) -> str:
        return "UNSET"


#: Default for keyword arguments: distinguishes "not given" from an explicit ``None``.
_UNSET: Any = _Unset()


def _is_json_type(content_type: str | None) -> bool:
    """Whether a ``Content-Type`` names JSON: ``application/json`` or a ``+json`` type. A response
    without one counts as JSON, as the API always sends it."""
    if content_type is None:
        return True
    media_type = content_type.split(";", 1)[0].strip().lower()
    return media_type == "application/json" or media_type.endswith("+json")


def _json(value: Any) -> str:
    try:
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    except (TypeError, ValueError) as error:
        raise CalmLensInvalidArgumentError(error_codes.SDK_INVALID_ARGUMENT, f"Value is not JSON serialisable: {error}") from error


def _invalid(message: str, code: str = error_codes.SDK_INVALID_ARGUMENT) -> CalmLensInvalidArgumentError:
    return cast(CalmLensInvalidArgumentError, _error(code, message))


def _id(value: object, name: str = "Identifier") -> str:
    """Encode an identifier as one path segment, like JavaScript's encodeURIComponent."""
    if not isinstance(value, str) or not value:
        raise _invalid(f"{name} is required")
    # URL resolution treats these as relative segments, which would reach another route.
    if value in (".", ".."):
        raise _invalid(f'{name} cannot be "." or ".."')
    return quote(value, safe="~!*'()-._")


_TRANSFORM_OPTION_NAME = re.compile(r"[a-z][a-zA-Z0-9]*")
_HEX_COLOUR = re.compile(r"#((?:[0-9a-fA-F]{3}){1,2}|(?:[0-9a-fA-F]{4}){1,2})")
# A list item's index in a selector key (``overlays.0.asset``): no leading zeros.
_TRANSFORM_INDEX_PART = re.compile(r"0|[1-9][0-9]{0,2}")


def _transform_colour_key(key: str) -> str:
    """The key as ``IMAGE_TRANSFORM_COLOUR_KEYS`` writes it: a list item's index as ``*``."""
    return ".".join("*" if _TRANSFORM_INDEX_PART.fullmatch(part) else part for part in key.split("."))


def _transform_component(value: str) -> str:
    """Percent-encode everything except RFC 3986 unreserved characters (``A-Z a-z 0-9 - . _ ~``)."""
    try:
        return quote(value, safe="-._~")
    except UnicodeEncodeError as error:
        raise _invalid("Transform options must be valid Unicode") from error


def _js_number(value: float) -> str:
    """Format a finite number like JavaScript's ``String(number)``."""
    if value == 0:
        return "0"
    sign, digits, exponent = Decimal(repr(value)).normalize().as_tuple()
    text = "".join(map(str, digits))
    point = len(text) + cast(int, exponent)  # Digits before the decimal point.
    if len(text) <= point <= 21:
        out = text + "0" * (point - len(text))
    elif 0 < point <= 21:
        out = text[:point] + "." + text[point:]
    elif -6 < point <= 0:
        out = "0." + "0" * -point + text
    else:
        power = point - 1
        out = text[0] + ("." + text[1:] if len(text) > 1 else "") + ("e+" if power >= 0 else "e-") + str(abs(power))
    return ("-" if sign else "") + out


def _transform_options(pairs: list[str], key: str, value: Any) -> None:
    if value is None:
        return
    if isinstance(value, (list, tuple)):
        # A list's items keep their order, each under its index.
        for index, item in enumerate(value):
            if not isinstance(item, Mapping):
                raise _invalid(f'Item {index} of transform option "{key}" must be a mapping')
            count = len(pairs)
            _transform_options(pairs, f"{key}.{index}", item)
            if len(pairs) == count:
                raise _invalid(f'Item {index} of transform option "{key}" has no options')
        return
    if isinstance(value, Mapping):
        for child in _sorted_keys(value, f"{key}."):
            _transform_options(pairs, f"{key}.{child}", value[child])
        return
    if isinstance(value, str):
        hex_colour = _HEX_COLOUR.fullmatch(value) if _transform_colour_key(key) in IMAGE_TRANSFORM_COLOUR_KEYS else None
        text = hex_colour.group(1).lower() if hex_colour else value
    elif isinstance(value, bool):
        text = "true" if value else "false"
    elif isinstance(value, int) and abs(value) < 10 ** 21:
        text = str(value)
    elif isinstance(value, (int, float)):
        try:
            number = float(value)
        except OverflowError:
            number = math.inf
        if not math.isfinite(number):
            raise _invalid(f'Transform option "{key}" must be a finite number')
        text = _js_number(number)
    else:
        raise _invalid(f'Transform option "{key}" must be a string, number, boolean, mapping or list')
    pairs.append(key + "=" + _transform_component(text))


def _sorted_keys(options: Mapping[Any, Any], prefix: str = "") -> list[str]:
    for key in options:
        if not isinstance(key, str) or not _TRANSFORM_OPTION_NAME.fullmatch(key):
            raise _invalid(f'Transform option "{prefix}{key}" is not a valid name')
    return sorted(options)


def _has_rule_type(type: Any, value: Any) -> bool:
    if type == "object":
        return isinstance(value, Mapping)
    if type == "array":
        return isinstance(value, (list, tuple))
    if type == "string":
        return isinstance(value, str)
    if type == "boolean":
        return isinstance(value, bool)
    if type in ("number", "integer"):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return False
        try:
            if not math.isfinite(value):
                return False
        except OverflowError:
            return False
        return type == "number" or float(value).is_integer()
    return True


def _check_transform_options(options: Mapping[str, Any]) -> tuple[list[str], list[str]]:
    """Check transform options against the image transform schema, as the CDN does: the dotted
    keys it doesn't know and those whose values it refuses (or that are required and missing).
    ``None`` options are left out of a selector, so they are not checked. Only the mock CDN
    (``calmlens.testing``) uses it: the real client leaves these checks to the CDN, which answers
    ``transform-options/invalid``."""
    unknown_keys: list[str] = []
    invalid_keys: list[str] = []

    def check(schema: Mapping[str, Any], value: Any, key: str) -> None:
        branches = schema.get("oneOf")
        rule = next((branch for branch in branches if _has_rule_type(branch.get("type"), value)), None) \
            if branches is not None else schema
        if (rule is None or not _has_rule_type(rule.get("type"), value)
                or ("enum" in rule and not any(type(value) is type(item) and value == item for item in rule["enum"]))
                or ("minimum" in rule and value < rule["minimum"])
                or ("maximum" in rule and value > rule["maximum"])
                or ("maxItems" in rule and len(value) > rule["maxItems"])):
            invalid_keys.append(key)
            return
        if rule.get("type") == "array":
            for index, item in enumerate(value):
                check(rule["items"], item, f"{key}.{index}")
            return
        if rule.get("type") != "object":
            return

        def path(name: str) -> str:
            return f"{key}.{name}" if key else name
        for name in rule.get("required", []):
            if value.get(name) is None:
                invalid_keys.append(path(name))
        properties = rule.get("properties", {})
        for name in sorted(str(name) for name in value):
            if value.get(name) is None:
                continue
            if name in properties:
                check(properties[name], value[name], path(name))
            else:
                unknown_keys.append(path(name))

    check(TRANSFORM_OPTIONS_SCHEMA, options, "")
    invalid_keys.extend(key for key in _transform_drawing_issues(options) if key not in invalid_keys)
    return unknown_keys, invalid_keys


#: A transform colour as the CDN reads it: hex RGB or RGBA (3, 4, 6 or 8 digits), the ``#``
#: optional, or ``transparent`` (``HEX_COLOUR`` and ``isColour`` in AssetTransform.ts).
_TRANSFORM_COLOUR = re.compile(r"#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})")

#: Polish, Czech/Slovak, Turkish, Hungarian, Romanian, Baltic, Croatian/Slovenian, and OE ligatures.
_LATIN_EXT_A_CHARACTERS = "ĀāĂăĄąĆćČčĎďĒēĘęĚěĞğĪīİıŁłŃńŇňŌōŐőŒœŘřŚśŞşŠšŤťŪūŮůŰűŹźŻżŽž"
#: The characters overlay text may use, which every overlay font draws (``OVERLAY_CHARACTERS`` in
#: OverlayText.ts): printable ASCII, Latin-1 less the soft hyphen, Central/Eastern European
#: Latin Extended-A letters, common punctuation, and ``\n`` line breaks.
_OVERLAY_CHARACTERS = frozenset(
    ["\n"]
    + [chr(code) for code in range(0x20, 0x7F)]
    + [chr(code) for code in range(0xA0, 0x100) if code != 0xAD]
    + list(_LATIN_EXT_A_CHARACTERS)
    + list("‘’‚“”„–—…•€™‹›"))


def _transform_values(options: Any, parts: list[str], path: list[str]) -> list[tuple[str, Any]]:
    """The values under a dotted key of ``IMAGE_TRANSFORM_COLOUR_KEYS`` (``*`` for a list's items),
    each with its dotted field, such as ``overlays.0.color``."""
    if not parts:
        return [(".".join(path), options)]
    part, rest = parts[0], parts[1:]
    if part == "*":
        if not isinstance(options, (list, tuple)):
            return []
        items = [(str(index), item) for index, item in enumerate(options)]
    elif isinstance(options, Mapping) and part in options:
        items = [(part, options[part])]
    else:
        return []
    return [found for name, item in items for found in _transform_values(item, rest, [*path, name])]


def _transform_drawing_issues(options: Mapping[str, Any]) -> list[str]:
    """The fields the CDN refuses beyond the schema (``validateTransformOptions``): overlay text with
    a character the overlay fonts can't draw, and colours that aren't hex colours or
    ``transparent``. Each is a dotted field such as ``overlays.0.text``."""
    fields: list[str] = []
    overlays = options.get("overlays")
    if isinstance(overlays, (list, tuple)):
        for index, overlay in enumerate(overlays):
            text = overlay.get("text") if isinstance(overlay, Mapping) else None
            if isinstance(text, str) and any(character not in _OVERLAY_CHARACTERS for character in text):
                fields.append(f"overlays.{index}.text")
    for key in sorted(IMAGE_TRANSFORM_COLOUR_KEYS):
        for field, value in _transform_values(options, key.split("."), []):
            if isinstance(value, str) and value != "transparent" and not _TRANSFORM_COLOUR.fullmatch(value):
                fields.append(field)
    return fields


def _serialize_transform(transform: Any) -> str:
    """Serialize structured transform options as a CDN selector, such as ``fit=cover,width=640``.

    Option keys are sorted so equal transforms share a URL, nested keys are dotted
    (``border.color``), a list's items are written in order under their index
    (``overlays.0.asset``), hex colours are written without ``#`` and values are percent-encoded, so
    the result is already path-safe.
    """
    if not isinstance(transform, Mapping):
        raise _invalid("Transform options must be a mapping")
    pairs: list[str] = []
    for key in _sorted_keys(transform):
        _transform_options(pairs, key, transform[key])
    if not pairs:
        raise _invalid("A transform needs at least one option")
    return ",".join(pairs)


def _transform_selector(transform: Any) -> Any:
    """The selector string the API and CDN accept for a string or structured transform."""
    if transform is None:
        return None
    if not isinstance(transform, str):
        return _serialize_transform(transform)
    # A transform is one path segment of options: it must not add a segment, lens, query or fragment.
    if any(c in transform for c in "/?#") or ".." in transform or transform.startswith("@"):
        raise _invalid('Transform cannot contain "/", "..", "?" or "#", or start with "@"')
    return transform


def _has_transform(transform: Any) -> bool:
    return transform is not None and transform != ""


def _url_viewer_claims(claims: Any) -> dict[str, Any] | None:
    """The viewer claims a URL carries: ``region`` when set and ``ageConfirmed`` only when true, in
    that order. No region and an unconfirmed age are the CDN's defaults, left out so default URLs
    stay cacheable (``None`` when nothing is left)."""
    if claims is None:
        return None
    if not isinstance(claims, Mapping) or any(key not in ("region", "ageConfirmed") for key in claims):
        raise _invalid("viewer_claims takes only region and ageConfirmed")
    region, age_confirmed = claims.get("region"), claims.get("ageConfirmed")
    if "region" in claims and not isinstance(region, str):
        raise _invalid("viewer_claims region must be a string, such as DE")
    if "ageConfirmed" in claims and not isinstance(age_confirmed, bool):
        raise _invalid("viewer_claims ageConfirmed must be a boolean")
    sent = {**({"region": region} if region else {}), **({"ageConfirmed": True} if age_confirmed is True else {})}
    return sent or None


def _viewer_claims_query(claims: Any) -> str:
    """The ``?viewerClaims=`` query of a URL with these claims, or an empty string for the defaults."""
    sent = _url_viewer_claims(claims)
    return "?" + urlencode({"viewerClaims": json.dumps(sent, separators=(",", ":"))}) if sent else ""


def _transform_path(value: Any) -> str:
    """A transform as a URL path selector: structured options serialized, strings checked and
    encoded like JavaScript's encodeURI."""
    selector: str = _transform_selector(value)
    if not isinstance(value, str):
        return selector
    try:
        return quote(selector, safe=";/:@&=+$,~!*'()-._")
    except UnicodeEncodeError as error:
        raise _invalid("Transform must be valid Unicode") from error


def _header_value(name: str, value: object) -> str:
    """Reject header values that http.client would refuse (or that would split headers)."""
    if not isinstance(value, str) or any(c in value for c in "\r\n\0"):
        raise _invalid(f"Header {name} must be a string without line breaks")
    return value


_IDEMPOTENCY_KEY = re.compile(r"[\x20-\x7e]{1,255}")


def _idempotency_key(value: object) -> str:
    """Refuse, before sending, a key the API would refuse: it takes 1 to 255 printable ASCII
    characters once HTTP has trimmed spaces and tabs at either end. The error has the API's code,
    ``idempotency/invalid-key``."""
    if not isinstance(value, str):
        raise _invalid("An idempotency key must be a string")
    if not _IDEMPOTENCY_KEY.fullmatch(value.strip(" \t")):
        raise _invalid("An idempotency key must be 1 to 255 printable ASCII characters, such as a UUID.",
                       error_codes.IDEMPOTENCY_INVALID_KEY)
    return value


# Failures raised while sending a request or reading its response: sockets, TLS, DNS, HTTP
# protocol errors, truncated bodies and decompression errors. ValueError is deliberately
# absent: it signals a bug or invalid input, never a network problem.
_TRANSPORT_ERRORS = (OSError, http.client.HTTPException, EOFError, zlib.error)


def _transport_error(error: BaseException) -> CalmLensError:
    """Wrap a transport failure; callers raise it ``from error`` to keep the native cause."""
    if isinstance(error, TimeoutError) or isinstance(getattr(error, "reason", None), TimeoutError):
        return CalmLensTimeoutError(error_codes.SDK_TIMEOUT, str(error) or type(error).__name__)
    return CalmLensConnectionError(error_codes.SDK_TRANSPORT_ERROR, str(error) or type(error).__name__)


def _response_headers(response: Any) -> dict[str, str]:
    headers = getattr(response, "headers", None)
    if headers is None:
        return {}
    items = headers.items() if hasattr(headers, "items") else headers
    return {str(k).lower(): str(v) for k, v in items}


def _read_body(response: Any, headers: Mapping[str, str], limit: int) -> bytes | None:
    """Read an API response body; None when it exceeds ``limit`` bytes (a body that declares a
    larger ``Content-Length`` is not read at all)."""
    declared = headers.get("content-length", "")
    if declared.isascii() and declared.isdigit():
        if int(declared) > limit:
            return None
        # read() without a size raises IncompleteRead when the connection ends early.
        content = cast(bytes, response.read())
    else:
        content = cast(bytes, response.read(limit + 1))
    return None if len(content) > limit else content


def _is_redirect(status: int, headers: Mapping[str, str]) -> bool:
    """A redirect the SDK must not follow: it would send the API key to another origin."""
    return 300 <= status < 400 and "location" in headers


def _redirect_error(status: int, headers: dict[str, str]) -> CalmLensAPIError:
    # An HTTP failure like any other non-2xx: repeating the request redirects again.
    return api_error_class(status)(error_codes.SDK_HTTP_ERROR, f"Unexpected redirect (HTTP {status})",
                                   status=status, headers=headers)


def _too_large(status: int, headers: dict[str, str], limit: int) -> CalmLensError:
    return CalmLensInvalidResponseError(error_codes.SDK_RESPONSE_TOO_LARGE, f"Response body exceeds {limit} bytes",
                                        status=status, headers=headers)


def _retry_delay(attempt: int) -> float:
    """Seconds to wait before retry ``attempt`` (0-based): half of the exponential delay is fixed,
    the other half random, rounded to milliseconds like the JavaScript SDK."""
    delay = min(_RETRY_MAX_DELAY, _RETRY_BASE_DELAY * float(2 ** attempt))
    return round((delay / 2 + random.random() * delay / 2) * 1000) / 1000


class _PooledResponse:
    def __init__(self, response: http.client.HTTPResponse, connection: http.client.HTTPConnection,
                 pool: _ConnectionPool, stop_deadline: Callable[[], bool] | None = None):
        self._response: http.client.HTTPResponse = response
        self._stop_deadline = stop_deadline
        self._connection: http.client.HTTPConnection | None = connection
        self._pool = pool
        self.status, self.headers = response.status, response.headers

    def read(self, amount: int | None = None) -> bytes:
        try:
            data = self._response.read(amount)
        except BaseException:
            self.close()
            raise
        if self._response.isclosed() and self._connection is not None:
            connection, self._connection = self._connection, None
            expired = self._stop_deadline is not None and self._stop_deadline()
            self._pool.release(connection, not expired and not self._response.will_close
                               and not self._response.length)
            if expired:
                raise TimeoutError("Decision deadline expired")
        return data

    def close(self) -> None:
        self._response.close()
        if self._connection is not None:
            connection, self._connection = self._connection, None
            if self._stop_deadline is not None:
                self._stop_deadline()
            self._pool.release(connection, False)

    def __enter__(self) -> _PooledResponse:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()


# Servers and proxies close idle keep-alive connections, often after a few seconds, so
# connections idle for longer are not reused.
_MAX_IDLE_SECONDS = 4.0
# Errors a reused connection raises when the server closed it before reading the request.
_STALE_CONNECTION_ERRORS = (http.client.RemoteDisconnected, http.client.BadStatusLine,
                            ConnectionResetError, ConnectionAbortedError, BrokenPipeError)


def _closed_by_server(connection: http.client.HTTPConnection) -> bool:
    """An idle HTTP connection is readable only when the server closed it (or sent junk)."""
    if connection.sock is None:
        return True
    try:
        return bool(select.select([connection.sock], [], [], 0)[0])
    except (OSError, ValueError):
        return True


class _ConnectionPool:
    def __init__(self) -> None:
        self.idle: queue.Queue[tuple[http.client.HTTPConnection, float]] = queue.Queue(maxsize=8)
        self.closed = False
        self.lock = threading.Lock()

    def acquire(self) -> http.client.HTTPConnection | None:
        """Return an idle connection that still looks usable, or None."""
        while True:
            try:
                connection, released_at = self.idle.get_nowait()
            except queue.Empty:
                return None
            if time.monotonic() - released_at <= _MAX_IDLE_SECONDS and not _closed_by_server(connection):
                return connection
            connection.close()

    def release(self, connection: http.client.HTTPConnection, reusable: bool) -> None:
        with self.lock:
            if not self.closed and reusable:
                try:
                    self.idle.put_nowait((connection, time.monotonic()))
                    return
                except queue.Full:
                    pass
        connection.close()

    def close(self) -> None:
        with self.lock:
            self.closed = True
            while not self.idle.empty():
                self.idle.get_nowait()[0].close()


class _Transport:
    """One pooled connection per in-flight request; safe to share between threads.

    Redirects are not followed, so the API key never leaves the configured endpoint. A
    request is resent here only when a reused idle connection turns out to have been closed
    by the server; other retries are the client's. After ``os.fork()`` the child starts with
    an empty pool instead of sharing the parent's sockets.
    """

    def __init__(self, connect_timeout: float = DEFAULT_CONNECT_TIMEOUT, *, ssl_context: ssl.SSLContext | None = None,
                 proxy: str | None = None):
        self.connect_timeout = connect_timeout
        self.ssl_context = ssl_context
        self.pools: dict[tuple[Any, ...], _ConnectionPool] = {}
        # ``proxy`` replaces the environment's proxies (``HTTPS_PROXY``, ``HTTP_PROXY``, ``NO_PROXY``).
        self.proxies = {"http": proxy, "https": proxy} if proxy else getproxies()
        self.fixed_proxy = bool(proxy)
        # Proxy bypass decisions per host. Cached because they can query the OS (macOS
        # system configuration), which is also unsafe to call in a forked child.
        self.bypass: dict[str, bool] = {}
        self.lock = threading.Lock()
        self.closed = False
        self.pid = os.getpid()

    def _after_fork(self) -> None:
        # Sockets inherited from the parent belong to the parent's requests. Drop them
        # without closing (closing a TLS socket could disturb the parent's session).
        if self.pid != os.getpid():
            self.lock = threading.Lock()
            self.pools = {}
            self.pid = os.getpid()

    def __call__(self, request: TransportRequest, timeout: float, *,
                 decision_budget: float | None = None) -> _PooledResponse:
        deadline = None if decision_budget is None else time.monotonic() + decision_budget
        self._after_fork()
        url = urlsplit(request.url)
        if url.scheme not in ("http", "https") or not url.hostname:
            raise _invalid("Expected an HTTP(S) URL", error_codes.SDK_INVALID_CONFIG)
        proxy_url = self.proxies.get(url.scheme)
        if proxy_url and not self.fixed_proxy:
            bypass = self.bypass.get(url.hostname)
            if bypass is None:
                bypass = self.bypass[url.hostname] = bool(proxy_bypass(url.hostname))
            if bypass:
                proxy_url = None
        proxy = urlsplit(proxy_url if proxy_url and "://" in proxy_url else "http://" + proxy_url) if proxy_url else None
        if proxy and proxy.scheme == "https" and url.scheme == "https":
            # http.client cannot run TLS to the target inside a TLS connection to the proxy.
            raise _invalid("HTTPS requests cannot use an https:// proxy URL; set HTTPS_PROXY to the "
                           "proxy's http:// address (the connection to CalmLens is still encrypted end to end)",
                           error_codes.SDK_INVALID_CONFIG)
        origin = (url.scheme, url.hostname, url.port, proxy_url)
        headers = dict(request.headers)
        target = url.path + ("?" + url.query if url.query else "")
        proxy_headers = {}
        if proxy and proxy.username:
            credentials = unquote(proxy.username) + ":" + unquote(proxy.password or "")
            proxy_headers["Proxy-Authorization"] = "Basic " + base64.b64encode(credentials.encode()).decode()
        if proxy and url.scheme == "http":
            target = request.url
            headers.update(proxy_headers)
        with self.lock:
            if self.closed:
                raise CalmLensConfigurationError(error_codes.SDK_INVALID_CONFIG, "Client is closed")
            pool = self.pools.setdefault(origin, _ConnectionPool())

        def connect() -> http.client.HTTPConnection:
            cls = (http.client.HTTPSConnection if url.scheme == "https" or (proxy and proxy.scheme == "https")
                   else http.client.HTTPConnection)
            host: str | None
            port: int | None
            if proxy:
                host, port = proxy.hostname, proxy.port or (443 if proxy.scheme == "https" else 80)
            else:
                host, port = url.hostname, url.port
            if cls is http.client.HTTPSConnection:
                connection: http.client.HTTPConnection = http.client.HTTPSConnection(
                    host, port, timeout=self.connect_timeout, context=self.ssl_context)  # type: ignore[arg-type]
            else:
                connection = cls(host, port, timeout=self.connect_timeout)  # type: ignore[arg-type]
            if proxy and url.scheme == "https":
                connection.set_tunnel(url.hostname, url.port or 443, headers=proxy_headers)  # type: ignore[arg-type]
            return connection

        def remaining() -> float:
            if deadline is None:
                return math.inf
            left = deadline - time.monotonic()
            if left <= 0:
                raise TimeoutError("Decision deadline expired")
            return left

        def send(connection: http.client.HTTPConnection) -> _PooledResponse:
            timer = None
            expired = threading.Event()

            def stop_deadline() -> bool:
                if timer is not None:
                    timer.cancel()
                    timer.join()
                return expired.is_set()

            try:
                if connection.sock is None:
                    connection.timeout = min(self.connect_timeout, remaining())
                    connection.connect()
                connection.timeout = timeout
                sock = connection.sock
                sock.settimeout(min(timeout, remaining()))
                if deadline is not None:
                    def interrupt() -> None:
                        expired.set()
                        try:
                            sock.shutdown(socket.SHUT_RDWR)
                        except OSError:
                            pass

                    # Interrupt a drip-fed response. Stop the timer before returning this socket to the pool.
                    timer = threading.Timer(remaining(), interrupt)
                    timer.daemon = True
                    timer.start()
                connection.request(request.method, target, body=request.body, headers=headers)
                return _PooledResponse(connection.getresponse(), connection, pool,
                                       stop_deadline if timer is not None else None)
            except BaseException:
                timed_out = stop_deadline()
                pool.release(connection, False)
                if timed_out:
                    raise TimeoutError("Decision deadline expired") from None
                raise

        # A stream body cannot be sent twice, so it always gets a new connection.
        reused = pool.acquire() if request.body is None or isinstance(request.body, (bytes, bytearray)) else None
        if reused is None:
            return send(connect())
        try:
            return send(reused)
        except _STALE_CONNECTION_ERRORS:
            # The server may have closed the idle connection before reading the request, or after
            # acting on it: only a request that is safe to repeat is sent once more.
            if request.method not in ("GET", "HEAD") and request.get_header("Idempotency-Key") is None:
                raise
            return send(connect())

    def close(self) -> None:
        with self.lock:
            self.closed = True
            for pool in self.pools.values():
                pool.close()


class _LimitedReader(io.RawIOBase):
    """Streams exactly ``size`` bytes of a binary file object, so a stream that is longer
    than declared cannot corrupt the HTTP request and a shorter one fails clearly. Without a
    ``size`` it streams until the end (the request is then sent with chunked encoding)."""

    def __init__(self, stream: BinaryIO, size: int | None):
        super().__init__()
        self._stream, self._remaining, self._size = stream, size, size

    def readable(self) -> bool:
        return True

    def read(self, amount: int | None = -1) -> bytes:
        if amount is None or amount < 0:
            chunks: list[bytes] = []
            while True:
                chunk = self.read(1024 * 1024)
                if not chunk:
                    return b"".join(chunks)
                chunks.append(chunk)
        if self._remaining is not None and self._remaining <= 0:
            return b""
        wanted = amount if self._remaining is None else min(amount, self._remaining)
        data = self._stream.read(wanted)
        if not isinstance(data, (bytes, bytearray)):
            raise CalmLensInvalidArgumentError(error_codes.UPLOAD_PAYLOAD_INVALID,
                                          "Upload streams must be opened in binary mode")
        if self._remaining is None:
            return bytes(data)
        if not data:
            raise CalmLensInvalidArgumentError(
                error_codes.UPLOAD_PAYLOAD_INVALID,
                f"The stream ended after {cast(int, self._size) - self._remaining} of {self._size} bytes "
                "(sizeInBytes)")
        self._remaining -= len(data)
        return bytes(data)


def _stream_size(stream: Any) -> int | None:
    """Bytes left in a seekable stream (from its current position), or None."""
    try:
        if not stream.seekable():
            return None
        position = stream.tell()
        end = stream.seek(0, io.SEEK_END)
        stream.seek(position)
        return max(0, int(end) - int(position))
    except (AttributeError, OSError, ValueError):
        return None


class _Body:
    """An upload body that can be rewound for a retry when its source allows it."""

    def __init__(self, data: bytes | None = None, stream: Any = None, size: int | None = 0):
        self.data, self.stream, self.size = data, stream, size
        self.start: int | None = None
        if stream is not None and _stream_size(stream) is not None:
            self.start = stream.tell()

    @property
    def rewindable(self) -> bool:
        return self.stream is None or self.start is not None

    def slice(self, offset: int, size: int) -> _Body:
        """``size`` bytes from ``offset``, re-read from the source on every attempt (rewindable
        bodies only)."""
        if self.stream is None:
            return _Body(cast(bytes, self.data)[offset:offset + size], size=size)
        piece = _Body(size=size)
        piece.stream, piece.start = self.stream, cast(int, self.start) + offset
        return piece

    def open(self) -> bytes | BinaryIO:
        if self.stream is None:
            return cast(bytes, self.data)
        if self.start is not None:
            self.stream.seek(self.start)
        return cast(BinaryIO, _LimitedReader(self.stream, self.size))

    def read(self) -> bytes:
        """The whole body, in memory (for one part of an upload)."""
        data = self.open()
        return data if isinstance(data, bytes) else data.read()


class _ConcatReader(io.RawIOBase):
    """Reads several binary sources one after another, so a form's file part is streamed."""

    def __init__(self, sources: list[Any]):
        super().__init__()
        self._sources = sources

    def readable(self) -> bool:
        return True

    def read(self, amount: int | None = -1) -> bytes:
        if amount is None or amount < 0:
            return b"".join(iter(lambda: self.read(1024 * 1024), b""))
        while self._sources:
            chunk = self._sources[0].read(amount)
            if chunk:
                return bytes(chunk)
            self._sources.pop(0)
        return b""


class _FormBody:
    """An upload form (``multipart/form-data``): the asset's fields as the JSON ``options`` part,
    then the file's bytes as the ``file`` part. Asset fields never go in the URL, which proxies and
    servers log. The file is read from its source as the form is sent, so a stream stays streamed
    and the form can be resent only when its file can be."""

    def __init__(self, options: Mapping[str, Any], mime: str, file: _Body):
        boundary = "calmlens-" + uuid.uuid4().hex
        self.content_type = "multipart/form-data; boundary=" + boundary
        self.head = (f'--{boundary}\r\nContent-Disposition: form-data; name="options"\r\n'
                     f"Content-Type: application/json\r\n\r\n{_json(options)}\r\n"
                     f'--{boundary}\r\nContent-Disposition: form-data; name="file"\r\n'
                     f"Content-Type: {_header_value('type', mime)}\r\n\r\n").encode("utf-8")
        self.tail = f"\r\n--{boundary}--\r\n".encode("ascii")
        self.file = file
        self.size = None if file.size is None else len(self.head) + file.size + len(self.tail)

    @property
    def rewindable(self) -> bool:
        return self.file.rewindable

    def open(self) -> bytes | BinaryIO:
        data = self.file.open()
        if isinstance(data, bytes):
            return self.head + data + self.tail
        return cast(BinaryIO, _ConcatReader([io.BytesIO(self.head), data, io.BytesIO(self.tail)]))


_PAYLOAD_KEYS = ("plainText", "base64", "data")


def _payload(payload: object, multipart: bool = False) -> _Body:
    if not isinstance(payload, Mapping):
        raise _invalid("content must be a dict")
    legacy = [k for k in ("uint8Array", "buffer", "bytes") if k in payload]
    if legacy:
        raise _invalid(f"Use data= for raw bytes or a binary file (not {legacy[0]})", error_codes.UPLOAD_PAYLOAD_INVALID)
    keys = [k for k in _PAYLOAD_KEYS if k in payload]
    if len(keys) != 1:
        raise _invalid("Supply exactly one of plainText, base64 or data", error_codes.UPLOAD_PAYLOAD_INVALID)
    key = keys[0]
    value = payload[key]
    declared = payload.get("sizeInBytes")
    if declared is not None and (type(declared) is not int or declared < 0):
        raise _invalid("sizeInBytes must be a non-negative integer", error_codes.UPLOAD_PAYLOAD_INVALID)
    body: _Body
    if key in ("plainText", "base64") and not isinstance(value, str):
        raise _invalid(f"{key} must be a string", error_codes.UPLOAD_PAYLOAD_INVALID)
    if key == "plainText":
        body = _Body(value.encode("utf-8"))
    elif key == "base64":
        raw = "".join(value.split(";base64,", 1)[-1].split())
        if multipart and len(raw) % 4:
            raise _invalid("Split bytes before base64-encoding each part", error_codes.UPLOAD_PAYLOAD_INVALID)
        try:
            body = _Body(base64.b64decode(raw + "=" * (-len(raw) % 4), validate=True))
        except (ValueError, TypeError) as error:
            raise _invalid("Invalid base64", error_codes.UPLOAD_PAYLOAD_INVALID) from error
    elif isinstance(value, (bytes, bytearray, memoryview)):
        body = _Body(bytes(value))
    elif hasattr(value, "read"):
        if isinstance(value, io.TextIOBase):
            raise _invalid("Open upload files in binary mode ('rb')", error_codes.UPLOAD_PAYLOAD_INVALID)
        available = _stream_size(value)
        if declared is None and available is None and multipart:
            raise _invalid("sizeInBytes is required for multipart parts from streams that cannot seek (pipes, "
                           "sockets, generators)", error_codes.UPLOAD_PAYLOAD_INVALID)
        # A stream of unknown length is sent with chunked encoding and no sizeInBytes.
        size = declared if declared is not None else available
        if available is not None and size is not None and available < size:
            raise _invalid(f"sizeInBytes is {size} but the stream has {available} bytes left",
                           error_codes.UPLOAD_PAYLOAD_INVALID)
        body = _Body(stream=value, size=size)
    else:
        raise _invalid(f"data must be bytes, bytearray, memoryview or a binary file, not {type(value).__name__}",
                       error_codes.UPLOAD_PAYLOAD_INVALID)
    if body.stream is None:
        # In-memory content is sent with its measured length, whatever ``sizeInBytes`` says.
        body.size = len(cast(bytes, body.data))
    return body


def _normalize_upload_mime_type(mime_type: str) -> str:
    return mime_type.lower().split(";", 1)[0].strip()


def _is_accepted_upload_mime_type(mime_type: str) -> bool:
    """Whether the API accepts an upload of this MIME type: an image, audio, video, text, document
    or website type, not a container such as ``application/octet-stream``. It refuses any other
    type with ``upload/unsupported-type``. Only the mock API (``calmlens.testing``) uses it: the
    real client sends any type and leaves this check to the API."""
    normalized = _normalize_upload_mime_type(mime_type)
    if normalized in UPLOAD_MIME_REJECTED:
        return False
    return (normalized.startswith(UPLOAD_MIME_PREFIXES) or normalized.endswith(UPLOAD_MIME_SUFFIXES)
            or normalized in UPLOAD_MIME_TYPES)


def _invalid_upload_mime_type(mime_type: object) -> CalmLensInvalidArgumentError:
    """The API's ``upload/unsupported-type`` for this type, as the mock API (``calmlens.testing``) answers it."""
    normalized = _normalize_upload_mime_type(mime_type) if isinstance(mime_type, str) else ""
    return CalmLensInvalidArgumentError(
        error_codes.UPLOAD_UNSUPPORTED_TYPE,
        f"{normalized or 'A missing type'} is not a valid upload file type. Uploads must use a concrete file "
        "MIME type that CalmLens can store and process, such as image/png, image/jpeg, application/pdf, or "
        "text/plain.", {"mimeType": mime_type, "source": "calmlens"})


def _camel(key: str) -> str:
    head, *tail = key.split("_")
    return head + "".join(word[:1].upper() + word[1:] for word in tail)


def _convert(value: Any) -> Any:
    if isinstance(value, CalmLensObject):
        return value.to_dict()
    if isinstance(value, Mapping):
        # Metadata values are user data and transform options are CDN names: their keys are never renamed.
        return {
            _camel(k) if isinstance(k, str) else k:
                dict(item) if k == "metadata" and isinstance(item, Mapping)
                else item if k in ("metadata", "transform")
                else _convert(item)
            for k, item in value.items()
        }
    if isinstance(value, list):
        return [_convert(item) for item in value]
    return value


def _validate_batch(options: Mapping[str, Any]) -> None:
    """Refuse a batch whose ``assetIds`` is not a list of strings. The API checks its size, the IDs
    and the operation."""
    asset_ids = options.get("assetIds")
    if not isinstance(asset_ids, list) or any(not isinstance(asset_id, str) for asset_id in asset_ids):
        raise _invalid("assetIds must be a list of asset ID strings")


def _merge(operation: str, /, **keywords: Any) -> dict[str, Any]:
    """The snake_case keyword arguments of ``operation`` (its camelCase name, such as
    ``cdn.signAssetUrl``) as the API's camelCase options. An option given as ``None`` is left out,
    as if omitted, unless the API takes ``null`` for it (``NULLABLE_OPTION_KEYS``)."""
    nullable = NULLABLE_OPTION_KEYS.get(operation, frozenset())
    merged = _merge_options(**keywords)
    return {key: value for key, value in merged.items() if value is not None or key in nullable}


def _merge_options(**keywords: Any) -> dict[str, Any]:
    """The keyword arguments given, as the API's camelCase options. A result object (such as a
    policy's ``settings``) is sent as its API JSON."""
    return cast(dict[str, Any], _convert({k: v for k, v in keywords.items() if v is not _UNSET}))


def _positive_number(name: str, value: object, allow_zero: bool = False) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) \
            or value < 0 or (value == 0 and not allow_zero):
        raise _invalid(f"{name} must be a positive number of seconds", error_codes.SDK_INVALID_CONFIG)
    return float(value)


def _max_retries(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise _invalid("max_retries must be a non-negative integer", error_codes.SDK_INVALID_CONFIG)
    return value


def _part_size_bytes(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not MIN_PART_SIZE_BYTES <= value <= MAX_PART_SIZE_BYTES:
        raise _invalid(f"part_size_bytes must be an integer from {MIN_PART_SIZE_BYTES} (5 MiB) to "
                       f"{MAX_PART_SIZE_BYTES} (64 MiB)", error_codes.SDK_INVALID_CONFIG)
    return value


def _max_response_bytes(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise _invalid("max_response_bytes must be a positive integer", error_codes.SDK_INVALID_CONFIG)
    return value


def _is_asset(data: Any) -> bool:
    """Whether a response is an asset: a non-empty ``id`` and string upload, classification and
    moderation statuses."""
    if not isinstance(data, dict) or not isinstance(data.get("id"), str) or not data["id"]:
        return False
    classification, upload = data.get("classification"), data.get("upload")
    return (isinstance(classification, dict) and isinstance(classification.get("status"), str)
            and isinstance(upload, dict) and isinstance(upload.get("status"), str)
            and isinstance(classification.get("moderation"), dict)
            and "decision" in classification["moderation"]
            and (classification["moderation"]["decision"] is None
                 or isinstance(classification["moderation"]["decision"], str)))


def _expect_asset(data: Any) -> Asset:
    if not _is_asset(data):
        raise _error(error_codes.SDK_INVALID_RESPONSE, "Expected an asset response", status=200)
    return _load(Asset, data)


_Model = TypeVar("_Model", bound=CalmLensObject)
_Page = TypeVar("_Page", bound=ListObject[Any])


def _load(model: type[_Model], data: Any) -> _Model:
    """A response body as its result object."""
    if not isinstance(data, dict):
        raise _error(error_codes.SDK_INVALID_RESPONSE, f"Expected a JSON object for {model.__name__}",
                            status=200)
    loaded = model(data)
    object.__setattr__(loaded, "_last_response", _LAST_RESPONSE.get())
    return loaded


def _page(model: type[_Page], fetch: Callable[[str | None], Any], cursor: str | None) -> _Page:
    """The list page at ``cursor``, able to fetch the pages after it (``auto_paging_iter``)."""
    data = _for_page(lambda: fetch(cursor))
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise _error(error_codes.SDK_INVALID_RESPONSE, f"Expected a list page for {model.__name__}",
                            status=200)
    context = contextvars.copy_context()
    page = model(data, lambda after: context.run(_page, model, fetch, after))
    object.__setattr__(page, "_last_response", _LAST_RESPONSE.get())
    return page


_Item = TypeVar("_Item")


def _at_cursor(query: Mapping[str, Any], cursor: str | None) -> dict[str, Any]:
    """A list request's query at another page."""
    moved = dict(query)
    if cursor is None:
        moved.pop("cursor", None)
    else:
        moved["cursor"] = cursor
    return moved


def _lazy(start: Callable[[], Iterator[_Item]]) -> Iterator[_Item]:
    """An iterator that sends its first request when iteration starts."""
    yield from start()


def _new_cursor(sent: set[str], cursor: str) -> None:
    """Iterators stop rather than loop: a page that says more follow must not hand back a cursor
    the iteration has already sent, which would repeat the same pages forever."""
    if cursor in sent:
        raise _error(error_codes.SDK_INVALID_RESPONSE,
                            "The API returned a cursor it had already returned, with more pages to follow",
                            {"cursor": cursor})
    sent.add(cursor)


class CalmLensServerClient:
    """Synchronous CalmLens API client.

    Thread-safe: share one client between threads (and with ``asyncio.to_thread``) to reuse
    pooled connections. After ``os.fork()`` the child process opens its own connections.

    Args:
        api_key: Project API key. Defaults to the ``CALMLENS_API_KEY`` environment variable.
        project_id: Project ID. Defaults to ``CALMLENS_PROJECT_ID``.
        base_url: API base URL.
        cdn_base_url: CDN base URL.
        timeout: Seconds without any bytes sent or received before a request fails with
            ``sdk/timeout`` (an inactivity limit, not a limit on the whole transfer).
        upload_timeout: The ``timeout`` of binary uploads (file content and multipart parts);
            ``None`` (the default) uses ``timeout``.
        connect_timeout: Seconds allowed to open a connection.
        max_retries: Retries for requests that are safe to resend (``GET`` and writes sent
            with an ``Idempotency-Key``) after network failures, timeouts, 429, 500, 502, 503, 504 and
            ``idempotency/request-in-progress``; 0 disables retries.
        max_response_bytes: The largest API response body the client reads; a larger one fails
            with ``sdk/response-too-large``. CDN downloads are not limited.
        part_size_bytes: Content larger than this (bytes, base64 or a seekable binary file) is
            uploaded automatically as a multipart upload in parts of this size, from 5 MiB to
            64 MiB (default 8 MiB). Each part is retried on its own and an interrupted upload
            resumes when the call is repeated with the same ``idempotency_key``.
        transport: Optional ``transport(request, timeout)`` callable that sends a
            :class:`TransportRequest` and returns a context-managed response with ``status``,
            ``headers`` and ``read()``, such as an adapter for ``requests`` or ``httpx``.
        app_info: Your application, ``{"name": ..., "version": ..., "url": ...}``, added to the
            ``User-Agent`` header.
        logger: Where the client logs each request: one ``INFO`` line per request and a
            ``DEBUG`` line per retried attempt, never with the API key, bodies, upload tokens or
            signed URLs. Defaults to the ``calmlens`` logger; setting ``CALMLENS_LOG`` to ``info``
            or ``debug`` prints it to standard error.
        on_attempt: Called with a :class:`RequestAttempt` after every attempt at a request,
            retries included.
        default_headers: Headers sent with every API request; a call's ``options["headers"]``
            take precedence. The API key header can't be replaced.
        ssl_context: The ``ssl.SSLContext`` the built-in transport verifies the API with, such as one
            loading a corporate CA bundle or a client certificate.
        proxy: The proxy the built-in transport sends every request through, instead of the
            ``HTTPS_PROXY``/``HTTP_PROXY``/``NO_PROXY`` environment variables.

    Raises:
        CalmLensInvalidArgumentError: ``sdk/invalid-config`` for invalid options, before any
            state (such as a connection pool) is created.
    """

    def __init__(self, *, api_key: str | None = None, project_id: str | None = None,
                 base_url: str | None = None,
                 cdn_base_url: str = "https://cdn.calmlens.com/v1",
                 timeout: float = DEFAULT_TIMEOUT, upload_timeout: float | None = None,
                 connect_timeout: float = DEFAULT_CONNECT_TIMEOUT,
                 max_retries: int = DEFAULT_MAX_RETRIES, max_response_bytes: int = DEFAULT_MAX_RESPONSE_BYTES,
                 part_size_bytes: int = DEFAULT_PART_SIZE_BYTES, transport: Transport | None = None,
                 app_info: AppInfo | None = None, logger: logging.Logger | None = None,
                 on_attempt: Callable[[RequestAttempt], None] | None = None,
                 default_headers: Mapping[str, str] | None = None, ssl_context: ssl.SSLContext | None = None,
                 proxy: str | None = None):
        # Validate every option before creating any state (connection pools, caches).
        api_key = os.environ.get(_ENV_API_KEY) if api_key is None else api_key
        project_id = os.environ.get(_ENV_PROJECT_ID) if project_id is None else project_id
        if base_url is None:
            base_url = os.environ.get(_ENV_BASE_URL) or DEFAULT_BASE_URL
        timeout = _positive_number("timeout", timeout)
        upload = None if upload_timeout is None else _positive_number("upload_timeout", upload_timeout)
        connect_timeout = _positive_number("connect_timeout", connect_timeout)
        if not isinstance(api_key, str) or not api_key:
            raise _invalid(f"api_key is required (or set {_ENV_API_KEY})", error_codes.SDK_INVALID_CONFIG)
        if not _API_KEY_HEADER_VALUE.fullmatch(api_key):
            raise _invalid("api_key must be printable ASCII without spaces", error_codes.SDK_INVALID_CONFIG)
        if not isinstance(project_id, str) or not project_id or project_id in (".", ".."):
            raise _invalid(f"project_id is required (or set {_ENV_PROJECT_ID})", error_codes.SDK_INVALID_CONFIG)
        for name, url in (("base_url", base_url), ("cdn_base_url", cdn_base_url)):
            if not isinstance(url, str) or urlsplit(url).scheme not in ("http", "https") or not urlsplit(url).netloc:
                raise _invalid(f"{name} must be an HTTP(S) URL", error_codes.SDK_INVALID_CONFIG)
        max_retries = _max_retries(max_retries)
        max_response_bytes = _max_response_bytes(max_response_bytes)
        part_size_bytes = _part_size_bytes(part_size_bytes)
        if transport is not None and not callable(transport):
            raise _invalid("transport must be callable", error_codes.SDK_INVALID_CONFIG)
        if on_attempt is not None and not callable(on_attempt):
            raise _invalid("on_attempt must be callable", error_codes.SDK_INVALID_CONFIG)
        if logger is not None and not isinstance(logger, logging.Logger):
            raise _invalid("logger must be a logging.Logger", error_codes.SDK_INVALID_CONFIG)
        user_agent = USER_AGENT + _app_info(app_info)
        if default_headers is not None and (not isinstance(default_headers, Mapping) or any(
                not isinstance(name, str) or not isinstance(value, str) for name, value in default_headers.items())):
            raise _invalid("default_headers must be a dict of strings", error_codes.SDK_INVALID_CONFIG)
        if ssl_context is not None and not isinstance(ssl_context, ssl.SSLContext):
            raise _invalid("ssl_context must be an ssl.SSLContext", error_codes.SDK_INVALID_CONFIG)
        if proxy is not None and (not isinstance(proxy, str) or urlsplit(proxy if "://" in proxy else "http://" + proxy).scheme
                                  not in ("http", "https")):
            raise _invalid("proxy must be an http:// or https:// URL", error_codes.SDK_INVALID_CONFIG)
        if transport is not None and (ssl_context is not None or proxy is not None):
            raise _invalid("ssl_context and proxy configure the built-in transport; set them on your transport instead",
                           error_codes.SDK_INVALID_CONFIG)
        self.api_key, self.project_id = api_key, project_id
        self.base_url, self.cdn_base_url = base_url.rstrip("/"), cdn_base_url.rstrip("/")
        self.timeout, self.upload_timeout, self.connect_timeout = timeout, upload, connect_timeout
        self.max_retries, self.max_response_bytes = max_retries, max_response_bytes
        self.part_size_bytes = part_size_bytes
        self.user_agent = user_agent
        self.logger = logger if logger is not None else _default_logger()
        self.on_attempt = on_attempt
        self.default_headers: dict[str, str] = dict(default_headers or {})
        self.transport: Transport = (transport if transport is not None
                                     else _Transport(connect_timeout, ssl_context=ssl_context, proxy=proxy))
        self._lenses: dict[str, dict[str, Any]] = {}
        self._lens_lock = threading.RLock()
        # Shared with ``with_options`` copies, as the lens cache is.
        self._interrupted_uploads = _InterruptedUploads()
        self._sleep: Callable[[float], None] = time.sleep
        self._clock: Callable[[], float] = time.monotonic
        # Milliseconds since the epoch, for the expiry of the asset URLs it signs.
        self._wall_clock_ms: Callable[[], int] = lambda: int(time.time() * 1000)
        self._bind()

    def _bind(self) -> None:
        self.assets, self.folders, self.hash_lists = Assets(self), Folders(self), HashLists(self)
        self.client_tokens, self.authors = ClientTokens(self), Authors(self)
        self.projects, self.discussions = Projects(self), Discussions(self)
        self.domains = Domains(self)
        self.shared_pages = SharedPages(self)
        self.threads, self.posts = Threads(self), Posts(self)
        self.policies, self.lenses = Policies(self), Lenses(self)
        self.uploaders = Uploaders(self)
        self.metadata_fields = MetadataFields(self)
        self.text, self.events, self.cdn = Text(self), Events(self), CDN(self)

    def __repr__(self) -> str:
        # Never include the API key.
        return f"{type(self).__name__}(project_id={self.project_id!r}, base_url={self.base_url!r})"

    def with_options(self, *, timeout: float | None = None, upload_timeout: float | None = None,
                     max_retries: int | None = None, max_response_bytes: int | None = None) -> CalmLensServerClient:
        """A client sharing this one's connections and lens cache with other per-call settings,
        e.g. ``client.with_options(timeout=300).cdn.serve(...)`` or ``max_retries=0``. Options
        left out (``None``) keep this client's values."""
        clone = copy.copy(self)
        if timeout is not None:
            clone.timeout = _positive_number("timeout", timeout)
        if upload_timeout is not None:
            clone.upload_timeout = _positive_number("upload_timeout", upload_timeout)
        if max_retries is not None:
            clone.max_retries = _max_retries(max_retries)
        if max_response_bytes is not None:
            clone.max_response_bytes = _max_response_bytes(max_response_bytes)
        clone._bind()
        return clone

    def close(self) -> None:
        """Close the owned connection pool (shared with ``with_options`` copies). Injected
        transports remain caller-owned."""
        if isinstance(self.transport, _Transport):
            self.transport.close()

    def __enter__(self) -> CalmLensServerClient:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    verify_webhook_signature = staticmethod(verify_webhook_signature)
    parse_webhook_event = staticmethod(parse_webhook_event)

    def _project(self, path: str) -> str:
        return f"/projects/{_id(self.project_id)}/{path}"

    def _url(self, path: str, query: Mapping[str, Any] | None = None) -> str:
        params = {k: v if isinstance(v, str) else _json(v) for k, v in (query or {}).items() if v is not None}
        return self.base_url + path + ("?" + urlencode(params) if params else "")

    def _headers(self, extra: Mapping[str, str] | None = None, *, api: bool = True) -> dict[str, str]:
        headers = {"User-Agent": self.user_agent}
        if api:
            headers["Accept"] = "application/json"
        for name, value in {**self.default_headers, **(extra or {})}.items():
            # One value per header name, whatever its case.
            for existing in [key for key in headers if key.lower() == name.lower()]:
                del headers[existing]
            headers[name] = value
        for existing in [key for key in headers if key.lower() in ("x-api-key", "x-calmlens-client")]:
            del headers[existing]
        headers["X-CalmLens-Client"] = CLIENT_HEADER
        headers["X-Api-Key"] = _header_value("X-Api-Key", self.api_key)
        return headers

    def _attempted(self, operation: str | None, method: str, url: str, attempt: int, delay: float | None,
                   status: int | None, request_id: str | None, started: float,
                   error_code: str | None = None, headers: Mapping[str, str] | None = None,
                   error: CalmLensError | None = None) -> None:
        """Report one attempt to the ``on_attempt`` hook and the logger, without the API key, the
        query, bodies or signed URLs, and give ``error`` the attempt's timing."""
        duration_ms = (time.monotonic() - started) * 1000
        timing = parse_server_timing((headers or {}).get("server-timing"))
        overhead = client_overhead_ms(duration_ms, timing)
        if error is not None:
            error.server_timing, error.client_overhead_ms = timing, overhead
        event = RequestAttempt(operation, method, urlsplit(url).path, attempt,
                               None if delay is None else delay * 1000, status, request_id,
                               duration_ms, error_code, timing, overhead)
        if self.logger.isEnabledFor(logging.DEBUG if delay is not None else logging.INFO):
            outcome = f"HTTP {status}" if status is not None else "no response"
            self.logger.log(logging.DEBUG if delay is not None else logging.INFO,
                            "%s %s %s: %s%s in %.0f ms%s%s", operation or "request", event.method, event.path,
                            outcome, f" (request {request_id})" if request_id else "", event.duration_ms,
                            _timing_summary(timing, overhead),
                            f", retrying in {delay:.2f}s (attempt {attempt + 1})" if delay is not None else "")
        if self.on_attempt is not None:
            self.on_attempt(event)

    def _request(self, method: str, path: str, *, query: Mapping[str, Any] | None = None, body: Any = None,
                 raw: _Body | _FormBody | None = None, headers: Mapping[str, str] | None = None,
                 idempotency_key: str | None = None, timeout: float | None = None,
                 deadline: float | None = None, text_fallback: bool = False) -> Any:
        operation, call = _CALL.get()
        request_headers = self._headers({**(headers or {}), **call.get("headers", {})})
        if idempotency_key is None and method not in ("GET", "HEAD"):
            # A key makes a write safe to repeat; the reads a call makes (such as an upload reading
            # its asset back) don't send it.
            idempotency_key = call.get("idempotency_key")
        if idempotency_key is not None:
            request_headers["Idempotency-Key"] = _idempotency_key(idempotency_key)
        if "extra_body" in call and isinstance(body, Mapping):
            body = {**body, **call["extra_body"]}
        if body is not None:
            raw = _Body(_json(body).encode("utf-8"))
            request_headers["Content-Type"] = "application/json"
        if "extra_query" in call:
            query = {**(query or {}), **call["extra_query"]}
        url = self._url(path, query)
        retryable = (method in ("GET", "HEAD") or idempotency_key is not None) and (raw is None or raw.rewindable)
        limit = self.max_response_bytes
        timeout = call.get("timeout", timeout)
        max_retries = call.get("max_retries", self.max_retries)
        call_deadline = _DEADLINE.get()

        def remaining() -> float:
            if deadline is None:
                return math.inf
            left = deadline - self._clock()
            if left <= 0:
                raise CalmLensTimeoutError(error_codes.SDK_TIMEOUT, "Decision deadline expired")
            return left

        def starts_in_time(delay: float) -> bool:
            """Whether a retry after ``delay`` seconds would still start before the call's deadline."""
            return call_deadline is None or delay < call_deadline.remaining()

        def pause(delay: float) -> None:
            self._sleep(min(delay, remaining()))

        attempt = 0
        while True:
            _check_cancelled()
            # No attempt starts once the call's deadline has passed, and none runs past it.
            call_left = math.inf if call_deadline is None else call_deadline.remaining()
            if call_left <= 0:
                raise _call_deadline_passed()
            budget = min(remaining(), call_left)
            attempt_timeout = min(self.timeout if timeout is None else timeout, budget)
            can_retry = retryable and attempt < max_retries
            request = TransportRequest(method, url, dict(request_headers), raw.open() if raw is not None else None)
            error: CalmLensError | None = None
            content: bytes | None = None
            started = time.monotonic()
            try:
                exchange = (self.transport(request, attempt_timeout, decision_budget=budget)
                            if math.isfinite(budget) and isinstance(self.transport, _Transport)
                            else self.transport(request, attempt_timeout))
                with exchange as response:
                    status, response_headers = response.status, _response_headers(response)
                    if _is_redirect(status, response_headers):
                        error = _redirect_error(status, response_headers)
                    else:
                        content = _read_body(response, response_headers, limit)
            except _TRANSPORT_ERRORS as cause:
                failure = _transport_error(cause)
                delay = _retry_delay(attempt) if can_retry else None
                if delay is not None and not starts_in_time(delay):
                    delay = None
                self._attempted(operation, method, url, attempt + 1, delay, None, None, started, failure.code,
                                error=failure)
                _check_cancelled()
                remaining()
                if delay is None:
                    raise failure from cause
                pause(delay)
                attempt += 1
                continue
            request_id = response_headers.get("x-request-id")
            if error is None:
                if content is None:
                    error = _too_large(status, response_headers, limit)
                elif 200 <= status < 300:
                    self._attempted(operation, method, url, attempt + 1, None, status, request_id, started,
                                    headers=response_headers)
                    remaining()
                    _LAST_RESPONSE.set(CalmLensResponse(status, response_headers, request_id, idempotency_key))
                    if not content and (status == 204 or method == "DELETE"):
                        return None
                    if text_fallback and not _is_json_type(response_headers.get("content-type")):
                        return content.decode("utf-8", "replace")
                    try:
                        return json.loads(content)
                    except (ValueError, UnicodeDecodeError) as cause:
                        if text_fallback:
                            return content.decode("utf-8", "replace")
                        raise _error(error_codes.SDK_INVALID_RESPONSE, f"Invalid JSON response (HTTP {status})",
                                     status=status, headers=response_headers) from cause
                else:
                    error = self._api_error(status, response_headers, content)
            wait = error.retry_after if error.retry_after is not None else _retry_delay(attempt)
            retry = can_retry and error.is_retryable and wait <= _MAX_RETRY_AFTER_SECONDS and starts_in_time(wait)
            self._attempted(operation, method, url, attempt + 1, wait if retry else None, status, request_id, started,
                            error.code, response_headers, error)
            _check_cancelled()
            remaining()
            if not retry:
                raise error
            pause(wait)
            attempt += 1

    @_operation(None)
    def request(self, method: str, path: str, *, query: Mapping[str, Any] | None = None, body: Any = None,
                headers: Mapping[str, str] | None = None, options: RequestOptions | None = None) -> Any:
        """Send a request the SDK has no method for, such as an endpoint newer than this version,
        with the client's API key, retries (for ``GET`` and requests with an idempotency key) and
        errors. ``path`` is relative to ``base_url``, such as ``/projects/<id>/assets``. A JSON
        object comes back as a :class:`~calmlens.CalmLensObject` (with ``last_response``), other
        JSON as it is, a body that isn't JSON (its ``Content-Type`` isn't JSON, or it doesn't parse
        as JSON), such as ``GET /health-check``'s ``OK``, as its text (a ``str``), and an empty
        response as ``None``."""
        if not isinstance(method, str) or method.upper() not in ("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"):
            raise _invalid("method must be GET, HEAD, POST, PUT, PATCH or DELETE")
        if not isinstance(path, str) or not path.startswith("/") or "//" in path or "?" in path or "#" in path:
            raise _invalid("path must be an absolute path such as /assets/<id>, without a query")
        result = self._request(method.upper(), path, query=query, body=body, headers=headers, text_fallback=True)
        return _load(CalmLensObject, result) if isinstance(result, dict) else result

    @staticmethod
    def _api_error(status: int, headers: dict[str, str], content: bytes) -> CalmLensAPIError:
        try:
            data = json.loads(content) if content else None
        except (ValueError, UnicodeDecodeError):
            data = None
        # The raw body is kept, cut to size, so a proxy's error page isn't lost.
        body = content[:MAX_ERROR_BODY_CHARACTERS * 4].decode("utf-8", "replace") if content else None
        cls = api_error_class(status)
        if isinstance(data, dict) and isinstance(data.get("code"), str):
            details = data["details"] if isinstance(data.get("details"), dict) else {}
            message = data.get("message") if isinstance(data.get("message"), str) else None
            body_request_id = data.get("requestId") if isinstance(data.get("requestId"), str) else None
            return cls(data["code"], message, details, status, headers=headers,
                       request_id=headers.get("x-request-id") or body_request_id, body=body,
                       trace_id=data.get("traceId") if isinstance(data.get("traceId"), str) else None)
        return cls(error_codes.SDK_HTTP_ERROR, f"HTTP {status}", status=status, headers=headers, body=body)

    def _forget_lenses(self, field: Literal["id", "identifier"], value: object) -> None:
        """Drop the cached ensure results of the lens whose ``field`` is ``value``, so a lens changed
        another way is sent again by ``lenses.ensure``."""
        with self._lens_lock:
            for key in [key for key, lens in self._lenses.items() if lens.get(field) == value]:
                del self._lenses[key]


#: The most lens definitions :meth:`Lenses.ensure` sends in one request.
ENSURE_LENSES_MAX_PER_REQUEST = 100

_CLIENT_TOKEN_PREFIX = "clct_"
_CLIENT_TOKEN_CONTEXT = "calmlens-client-token:v1:"
#: ``client_tokens.sign``'s lifetime in seconds when ``expires_in`` is omitted: 10 minutes.
DEFAULT_CLIENT_TOKEN_EXPIRES_IN = 600
#: The longest a client token may last: 1 hour.
MAX_CLIENT_TOKEN_EXPIRES_IN = 3600
_CLIENT_TOKEN_ACCEPT_MAX_LENGTH = 500
_CLIENT_TOKEN_ACCEPT_MAX_TYPES = 20
_CLIENT_TOKEN_MAX_AUTHOR_ID_LENGTH = 256
_CLIENT_TOKEN_MAX_EMAIL_LENGTH = 320
_CLIENT_TOKEN_MAX_NAME_LENGTH = 1024
_CLIENT_TOKEN_MAX_POLICY_ID_LENGTH = 64
_CLIENT_TOKEN_MAX_METADATA_ITEMS = 100
_CLIENT_TOKEN_MAX_METADATA_BYTES = 8_192
_CLIENT_TOKEN_MAX_TAGS = 100
_CLIENT_TOKEN_MAX_TAG_LENGTH = 256


def _parse_client_token_accept(accept: str) -> list[str] | None:
    """The file types of a ``read.accept`` list, lower-cased, or ``None`` when invalid."""
    if len(accept.encode("utf-16-le", "surrogatepass")) // 2 > _CLIENT_TOKEN_ACCEPT_MAX_LENGTH:
        return None
    types = list(dict.fromkeys(part.strip().lower() for part in accept.split(",") if part.strip()))
    if not types or len(types) > _CLIENT_TOKEN_ACCEPT_MAX_TYPES:
        return None
    return types if all(is_file_type(item) for item in types) else None


def _key_prefix(api_key: str) -> str:
    """The part of the API key a token names, so the API can find the key that signed it."""
    return api_key[:13 if api_key.startswith("clsk_") else 8]


def _signed_claims(prefix: str, context: str, api_key: str, claims: Mapping[str, Any]) -> str:
    """``prefix``, the claims as base64url JSON and ``.`` with their HMAC-SHA256 under ``context``,
    keyed by the hex SHA-256 of the API key."""
    # The claims as JSON.stringify writes them: no whitespace, raw UTF-8, "/" and "<>&" unescaped.
    body = base64.urlsafe_b64encode(_json(claims).encode("utf-8")).rstrip(b"=").decode("ascii")
    secret = hashlib.sha256(api_key.encode("utf-8")).hexdigest().encode("ascii")
    signature = hmac.new(secret, (context + body).encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{prefix}{body}.{signature}"


def _is_email_address(text: str) -> bool:
    """One ``@`` with text either side, no whitespace, at most 320 characters."""
    local, at, domain = text.partition("@")
    return (bool(at) and bool(local) and bool(domain) and "@" not in domain
            and len(text) <= _CLIENT_TOKEN_MAX_EMAIL_LENGTH and not any(c.isspace() for c in text))


def _optional_text(value: object, name: str) -> str | None:
    """An optional string option: ``None`` when it is left out, ``None`` or empty."""
    if value is None or value is _UNSET or value == "":
        return None
    if not isinstance(value, str):
        raise _invalid(f"{name} must be a string")
    return value


def _is_text(value: object, longest: int) -> bool:
    """Whether ``value`` is a string with more than whitespace, at most ``longest`` UTF-16 units."""
    return isinstance(value, str) and bool(value.strip()) and len(value.encode("utf-16-le", "surrogatepass")) // 2 <= longest


def _fixed_asset_claims(upload: Mapping[str, Any]) -> dict[str, Any]:
    """The claims for what an upload token fixes for its asset, whatever the app sends."""
    claims: dict[str, Any] = {}
    name = upload.get("name")
    if name is not None:
        if not _is_text(name, _CLIENT_TOKEN_MAX_NAME_LENGTH):
            raise _invalid(f"upload.name must be a string of 1 to {_CLIENT_TOKEN_MAX_NAME_LENGTH} characters")
        claims["l"] = name
    visibility = upload.get("visibility")
    if visibility is not None:
        if visibility not in ("public", "private"):
            raise _invalid("upload.visibility must be public or private")
        claims["v"] = visibility
    processing_options = upload.get("processingOptions")
    if processing_options is not None:
        if not isinstance(processing_options, Mapping):
            raise _invalid("upload.processing_options must be a mapping")
        claims["o"] = processing_options
    max_size = upload.get("maxSizeInBytes")
    if max_size is not None:
        if type(max_size) is not int or max_size < 1:
            raise _invalid("upload.max_size_in_bytes must be a positive integer")
        claims["s"] = max_size
    content_types = upload.get("allowedContentTypes")
    if content_types is not None:
        if (not isinstance(content_types, (list, tuple)) or not all(isinstance(item, str) for item in content_types)
                or _parse_client_token_accept(",".join(content_types)) is None):
            raise _invalid(f"upload.allowed_content_types must be 1 to {_CLIENT_TOKEN_ACCEPT_MAX_TYPES} file types such "
                           "as image, video/mp4 or .pdf")
        claims["c"] = ",".join(content_types)
    metadata = upload.get("metadata")
    if metadata is not None:
        if (not isinstance(metadata, Mapping) or len(metadata) > _CLIENT_TOKEN_MAX_METADATA_ITEMS
                or not all(isinstance(key, str) and key.strip() for key in metadata)
                or len(_json(metadata).encode("utf-8")) > _CLIENT_TOKEN_MAX_METADATA_BYTES):
            raise _invalid(f"upload.metadata must be a mapping of at most {_CLIENT_TOKEN_MAX_METADATA_ITEMS} fields and "
                           f"{_CLIENT_TOKEN_MAX_METADATA_BYTES} bytes as JSON")
        claims["m"] = metadata
    tags = upload.get("tags")
    if tags is not None:
        if (not isinstance(tags, list) or len(tags) > _CLIENT_TOKEN_MAX_TAGS
                or not all(_is_text(tag, _CLIENT_TOKEN_MAX_TAG_LENGTH) for tag in tags)):
            raise _invalid(f"upload.tags must be a list of at most {_CLIENT_TOKEN_MAX_TAGS} tags of 1 to "
                           f"{_CLIENT_TOKEN_MAX_TAG_LENGTH} characters")
        claims["g"] = tags
    policy_id = upload.get("policyId")
    if policy_id is not None:
        if not _is_text(policy_id, _CLIENT_TOKEN_MAX_POLICY_ID_LENGTH):
            raise _invalid(f"upload.policy_id must be a string of 1 to {_CLIENT_TOKEN_MAX_POLICY_ID_LENGTH} characters")
        claims["y"] = policy_id
    return claims


def _sign_client_token(api_key: str, options: Mapping[str, Any], now: int, nonce: str) -> SignedClientToken:
    """Sign a ``clct_…`` client token at ``now`` (milliseconds since the epoch) with ``nonce``."""
    project_id = options.get("projectId")
    if not isinstance(project_id, str) or not project_id:
        raise _invalid("project_id is required")
    ttl = options.get("expiresIn", DEFAULT_CLIENT_TOKEN_EXPIRES_IN)
    if isinstance(ttl, bool) or not isinstance(ttl, int) or not 1 <= ttl <= MAX_CLIENT_TOKEN_EXPIRES_IN:
        raise _invalid(f"expires_in must be a whole number of seconds, 1 to {MAX_CLIENT_TOKEN_EXPIRES_IN}")

    skip_human_check = options.get("skipHumanCheck")
    if skip_human_check is not None and not isinstance(skip_human_check, bool):
        raise _invalid("skip_human_check must be a boolean")
    update, delete = options.get("update"), options.get("delete")
    for name, value in (("update", update), ("delete", delete)):
        if value is not None and not isinstance(value, bool):
            raise _invalid(f"{name} must be a boolean")

    read_claims: dict[str, Any] | None = None
    read = options.get("read", _UNSET)
    if read is not _UNSET and read is not None and read is not False:
        if read is True:
            read_claims = {}
        elif isinstance(read, Mapping):
            read_claims = {}
            if "folderId" in read and read["folderId"] is not None:
                _id(read["folderId"], "Folder ID")
                read_claims["f"] = read["folderId"]
            if "accept" in read and read["accept"] is not None:
                accept = read["accept"]
                if not isinstance(accept, str) or _parse_client_token_accept(accept) is None:
                    raise _invalid("read.accept must be comma-separated file types such as image, video/mp4 or .pdf")
                read_claims["t"] = accept
            include_unavailable = read.get("includeUnavailable")
            if include_unavailable is not None and not isinstance(include_unavailable, bool):
                raise _invalid("read.include_unavailable must be a boolean")
            if include_unavailable:
                read_claims["s"] = True
        else:
            raise _invalid("read must be True or a mapping")
    if read_claims is None and (update or delete):
        raise _invalid("update and delete need read, which sets the files they reach")

    upload_claims: dict[str, Any] | None = None
    upload = options.get("upload", _UNSET)
    if upload is not _UNSET and upload is not None:
        if not isinstance(upload, Mapping):
            raise _invalid("upload must be a mapping")
        uploader_id = upload.get("uploaderId")
        _id(uploader_id, "Uploader ID")
        single_use = True
        if "singleUse" in upload and upload["singleUse"] is not None:
            if not isinstance(upload["singleUse"], bool):
                raise _invalid("upload.single_use must be a boolean")
            single_use = upload["singleUse"]
        external_id: str | None = None
        if "externalId" in upload and upload["externalId"] is not None:
            if not isinstance(upload["externalId"], str) or not upload["externalId"]:
                raise _invalid("upload.external_id must be a non-empty string")
            external_id = upload["externalId"]
        parent_id: str | None = None
        if "parentId" in upload and upload["parentId"] is not None:
            if not isinstance(upload["parentId"], str) or not upload["parentId"]:
                raise _invalid("upload.parent_id must be a non-empty string")
            parent_id = upload["parentId"]
        upload_claims = {"u": uploader_id}
        if single_use is not False:
            upload_claims["n"] = nonce
        if external_id is not None:
            upload_claims["x"] = external_id
        if parent_id is not None:
            upload_claims["p"] = parent_id
        upload_claims.update(_fixed_asset_claims(upload))

    author_claims: dict[str, Any] | None = None
    author = options.get("author", _UNSET)
    if author is not _UNSET and author is not None:
        if not isinstance(author, Mapping):
            raise _invalid("author must be a mapping")
        author_id = author.get("id")
        if (not isinstance(author_id, str) or not author_id
                or len(author_id.encode("utf-16-le", "surrogatepass")) // 2 > _CLIENT_TOKEN_MAX_AUTHOR_ID_LENGTH):
            raise _invalid(f"author['id'] must be a string of 1 to {_CLIENT_TOKEN_MAX_AUTHOR_ID_LENGTH} characters")
        author_claims = {"u": author_id}
        if "name" in author and author["name"] is not None:
            if not isinstance(author["name"], str):
                raise _invalid("author['name'] must be a string")
            author_claims["n"] = author["name"]
        avatar_url = _optional_text(author.get("avatarUrl"), "author['avatar_url']")
        if avatar_url is not None:
            author_claims["a"] = avatar_url
        email = _optional_text(author.get("email"), "author['email']")
        if email is not None:
            if not _is_email_address(email):
                raise _invalid("author['email'] must be an email address")
            author_claims["m"] = email
        if author.get("ageConfirmed") is not None:
            if not isinstance(author["ageConfirmed"], bool):
                raise _invalid("author['age_confirmed'] must be a boolean")
            if author["ageConfirmed"]:
                author_claims["g"] = True
        if "verified" in author and author["verified"] is not None:
            verified = author["verified"]
            if isinstance(verified, bool):
                author_claims["v"] = verified
            elif (isinstance(verified, list) and 1 <= len(verified) <= 50
                  and all(isinstance(key, str) and key for key in verified)):
                author_claims["v"] = list(verified)
            else:
                raise _invalid("author['verified'] must be a boolean or a list of 1 to 50 non-empty thread keys")

    if read_claims is None and upload_claims is None and author_claims is None:
        raise _invalid("Pass at least one capability: read, upload, or author")

    expires_at = now + ttl * 1000
    claims: dict[str, Any] = {"v": 1, "p": project_id, "k": _key_prefix(api_key), "e": expires_at}
    if read_claims is not None:
        claims["r"] = read_claims
    if upload_claims is not None:
        claims["u"] = upload_claims
    if author_claims is not None:
        claims["a"] = author_claims
    if skip_human_check:
        claims["h"] = True
    if update:
        claims["w"] = True
    if delete:
        claims["d"] = True
    return SignedClientToken({"token": _signed_claims(_CLIENT_TOKEN_PREFIX, _CLIENT_TOKEN_CONTEXT, api_key, claims),
                              "expiresAt": expires_at})


@_resource("clientTokens")
class ClientTokens:
    """``client.client_tokens``: sign unified ``clct_…`` client tokens for browser and native widgets."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def sign(self, *, read: bool | SignClientTokenReadOptions = _UNSET,
             upload: SignClientTokenUploadOptions = _UNSET,
             author: SignClientTokenAuthorOptions = _UNSET,
             expires_in: int = _UNSET,
             skip_human_check: bool = _UNSET,
             update: bool = _UNSET,
             delete: bool = _UNSET,
             options: RequestOptions | None = None) -> SignedClientToken:
        """Sign a client token (``clct_…``) scoped to ``read``, ``upload``, and/or ``author``
        for this project. Makes no request.

        ``skip_human_check=True`` lets uploads with the token, and posts by the author it signs in,
        skip the project's human check. For automated tests only: never set it on tokens for real
        visitors.

        ``update=True`` allows renaming the files ``read`` lists and changing their alt text, and
        ``delete=True`` deleting them. The API key needs ``assets:update`` and ``assets:delete``.

        Returns ``{"token": ..., "expiresAt": <ms since epoch>}``."""
        merged = _merge("clientTokens.sign", read=read, upload=upload, author=author, expires_in=expires_in,
                        skip_human_check=skip_human_check, update=update, delete=delete)
        return _sign_client_token(self._c.api_key, {**merged, "projectId": self._c.project_id},
                                  int(time.time() * 1000), str(uuid.uuid4()))


_ASSET_GRANT_KEY_ID_CONTEXT = "calmlens-asset-grant-key-id:v1:"
_ASSET_GRANT_MAC_CONTEXT = "calmlens-asset-grant-key:v1"
_ASSET_GRANT_TRANSFORM_CONTEXT = "calmlens-asset-grant-transform:v1"
_ASSET_GRANT_TRANSFORM_HASH_BYTES = 12
_BASE36 = "0123456789abcdefghijklmnopqrstuvwxyz"


def _base64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _base36(value: int) -> str:
    digits = ""
    while True:
        value, digit = divmod(value, 36)
        digits = _BASE36[digit] + digits
        if not value:
            return digits


def _grant_expiry(expires_at: int) -> int:
    """A grant's expiry as it carries it: rounded up to the second, in milliseconds."""
    return -(-expires_at // 1000) * 1000


def _signed_transform_selector(selector: str) -> str:
    """Keep every transform option except the top-level ``format`` and integer ``dpr`` variants
    that viewers may choose without re-signing."""
    return ",".join(
        entry for entry in selector.split(",")
        if not entry.startswith("format=") and entry not in ("dpr=1", "dpr=2", "dpr=3")
    )


def _asset_grant_transform_hash(resource: str, selector: str) -> str:
    """Hash of ``(resource, _signed_transform_selector(selector))``, 16 base64url characters,
    for ``t:`` grants."""
    message = f"{_ASSET_GRANT_TRANSFORM_CONTEXT}\n{resource}\n{_signed_transform_selector(selector)}"
    return _base64url(hashlib.sha256(message.encode("utf-8")).digest()[:_ASSET_GRANT_TRANSFORM_HASH_BYTES])


def _asset_grant_scope(resource: str, lens: str | None, selector: str = "", *, has_transform: bool = True) -> str:
    """A grant's scope as its payload carries it: ``@<lens>`` for only that lens's ``rendered`` and
    ``preview`` images, ``o`` for every resource including the original, ``t:<hash>`` when bound
    to a resource and normalized transform selector, else nothing for every resource but the
    original."""
    if lens is not None:
        return "@" + lens
    if resource == "original":
        return "o"
    if has_transform and selector and _signed_transform_selector(selector) != "":
        return "t:" + _asset_grant_transform_hash(resource, selector)
    return ""


def _sign_asset_grant(api_key: str, project_id: str, asset: Mapping[str, str], scope: str,
                      expires_at: int) -> str:
    """The token of an asset URL signed with ``api_key``, the URL segment in the asset's place:
    ``sig_`` and, base64url-encoded, the payload ``k1.<key ID>.<expiry>.<scope>.<asset>`` followed
    by the first 16 bytes of its HMAC-SHA256 under the key's signing secret, keyed to the project.
    ``scope`` is as :func:`_asset_grant_scope` writes it. The CDN checks it against the key, as it
    checks upload tokens."""
    secret = hashlib.sha256(api_key.encode("utf-8")).hexdigest()
    key_id = _base64url(hashlib.sha256((_ASSET_GRANT_KEY_ID_CONTEXT + secret).encode("utf-8")).digest()[:9])
    reference = asset["assetId"] if "assetId" in asset else "ext:" + asset["externalId"]
    payload = ".".join(["k1", key_id, _base36(expires_at // 1000 + (expires_at % 1000 > 0)),
                        scope, reference])
    mac = hmac.new(secret.encode("utf-8"), f"{_ASSET_GRANT_MAC_CONTEXT}\n{project_id}\n{payload}".encode("utf-8"),
                   hashlib.sha256).digest()[:16]
    return "sig_" + _base64url(payload.encode("utf-8") + mac)


_TRANSFORM_MAC_CONTEXT = "calmlens-transform:v1"
#: The query parameter that carries a transform's signature.
TRANSFORM_SIGNATURE_PARAM = "s"


def _sign_transform(api_key: str, project_id: str, asset_segment: str, resource: str, selector: str) -> str:
    """A transform's signature with ``api_key``: the key's grant ID, then the first 12 bytes of an
    HMAC-SHA256 under its signing secret over the project, asset segment, resource and filtered selector,
    each as the URL's path writes it, base64url-encoded: 28 characters. It never expires."""
    secret = hashlib.sha256(api_key.encode("utf-8")).hexdigest()
    key_id = _base64url(hashlib.sha256((_ASSET_GRANT_KEY_ID_CONTEXT + secret).encode("utf-8")).digest()[:9])
    protected = _signed_transform_selector(selector)
    message = "\n".join([_TRANSFORM_MAC_CONTEXT, project_id, asset_segment, resource, protected])
    return key_id + _base64url(hmac.new(secret.encode("utf-8"), message.encode("utf-8"), hashlib.sha256).digest()[:12])


def _sign_transformed_url(url: str, project_id: str, api_key: str) -> str:
    """``url`` with its transform signed (the ``s`` query parameter), so the CDN serves options
    beyond the project's unsigned transforms; a URL without a selector is returned as it is."""
    path, _, query = url.partition("?")
    prefix = f"/assets/{_id(project_id, 'projectId')}/"
    at = path.find(prefix)
    if at < 0:
        return url
    parts = path[at + len(prefix):].split("/")
    if len(parts) < 3:
        return url
    signature = _sign_transform(api_key, str(project_id), parts[0], parts[1], "/".join(parts[2:]))
    params = [part for part in query.split("&") if part and not part.startswith(TRANSFORM_SIGNATURE_PARAM + "=")]
    return f"{path}?{'&'.join([*params, f'{TRANSFORM_SIGNATURE_PARAM}={signature}'])}"


#: The longest ``assets.retrieve`` asks the API to hold its answer for a decision, in seconds.
MAX_DECISION_WAIT = 30
#: A held request (``assets.retrieve`` with ``wait_for``) waits for its response at least its
#: ``wait_timeout`` plus this many seconds, whatever the client's ``timeout``.
HELD_RESPONSE_TIMEOUT_MARGIN = 10.0
#: When a ``wait_for_decision`` check comes back pending before its wait passed (a proxy that doesn't
#: hold, or a mock), the next waits this many seconds, then ``DECISION_POLL_DELAY_FACTOR`` times
#: longer each time, up to ``DECISION_POLL_MAX_DELAY``.
DECISION_POLL_FIRST_DELAY = 0.5
DECISION_POLL_DELAY_FACTOR = 1.5
DECISION_POLL_MAX_DELAY = 2.0
#: Seconds ``wait_for_decision`` polls before ``sdk/timeout`` when ``timeout`` is omitted.
DEFAULT_DECISION_TIMEOUT = 60.0
#: A signed asset URL's lifetime in seconds when ``expires_in`` is omitted: 15 minutes.
DEFAULT_SIGNED_URL_EXPIRES_IN = 900
#: The longest signed asset URL lifetime the API accepts, in seconds: 24 hours.
MAX_SIGNED_URL_EXPIRES_IN = 86400
#: Where each CDN resource is served beneath an asset's URL. The adaptive stream is its HLS master
#: playlist; its media playlists and segments are the other files beneath ``hls/``.
_CDN_RESOURCE_PATHS: dict[CdnResource, str] = {
    "original": "original", "rendered": "rendered", "preview": "preview", "placeholder": "placeholder",
    "hls": "hls/index.m3u8", "dash": "dash/manifest.mpd", "captions": "captions.vtt", "embed": "embed", "info": "info"}
def _asset_url_of(url: str) -> str:
    """The asset URL of ``url``, without its query: an asset URL (``…/assets/{projectId}/{asset}``)
    as it is, and a resource URL beneath one, such as a URL signed for ``original``, cut back to
    the asset URL its resources are paths beneath."""
    path = url.split("?", 1)[0].rstrip("/")
    parts = path.split("/")
    assets = len(parts) - 1 - parts[::-1].index("assets") if "assets" in parts else -1
    return "/".join(parts[:assets + 3]) if assets >= 3 and len(parts) > assets + 3 else path


#: Every resource beneath an asset URL, as ``cdn.get_asset_url`` and ``cdn.sign_asset_url`` accept them.
CDN_RESOURCES: tuple[CdnResource, ...] = tuple(_CDN_RESOURCE_PATHS)
#: The asset segment of a URL that names the asset by its external ID starts with this.
_EXTERNAL_ID_SEGMENT_PREFIX = "ext:"


def _asset_segment(options: Mapping[str, Any]) -> str:
    """The asset segment of a CDN URL: the asset ID, or ``ext:`` and the URL-encoded external ID.
    Exactly one of them must be given."""
    asset_id, external_id = options.get("assetId"), options.get("externalId")
    if (asset_id is None) == (external_id is None):
        raise _invalid("Pass either asset_id or external_id")
    if asset_id is not None:
        return _id(asset_id, "assetId")
    if not isinstance(external_id, str) or not external_id:
        raise _invalid("externalId is required")
    try:
        return _EXTERNAL_ID_SEGMENT_PREFIX + quote(external_id, safe="~!*'()-._")
    except UnicodeEncodeError as error:
        raise _invalid("externalId must be valid Unicode") from error


def _cdn_resource_path(resource: Any) -> str:
    """The path of a CDN resource beneath its asset URL: a known resource's path (``hls`` is its
    master playlist), and any other name as one encoded segment, for the CDN to answer."""
    if isinstance(resource, str) and resource in _CDN_RESOURCE_PATHS:
        return _CDN_RESOURCE_PATHS[resource]
    return _id(resource, "resource")


def _normalize_lens(lens: Any) -> str:
    if not isinstance(lens, str):
        raise _invalid("A lens must be a non-empty string")
    normalized = lens[1:] if lens.startswith("@") else lens
    if not normalized:
        raise _invalid("A lens must be a non-empty string")
    return normalized


def _append_asset_location(asset_url: str, options: Mapping[str, Any]) -> str:
    """Append a resource (``rendered`` unless one is given), its ``@lens`` and transform selector,
    and the viewer claims to an asset URL (public or signed)."""
    resource, lens, transform = options.get("resource", "rendered"), options.get("lens"), options.get("transform")
    path = _cdn_resource_path(resource)
    selector = [] if lens is None else ["@" + _id(_normalize_lens(lens), "lens")]
    if selector and resource in ("hls", "dash"):
        # A lens's stream has files of its own, so its name comes before the playlist or manifest.
        path = path.replace("/", f"/{selector.pop()}/", 1)
    url = asset_url + "/" + path
    if _has_transform(transform):
        selector.append(_transform_path(transform))
    if selector:
        url += "/" + ",".join(selector)
    return url + _viewer_claims_query(options.get("viewerClaims"))


def _explain_upload_timeout(timeout: CalmLensTimeoutError, key: str, external_id: object) -> None:
    """Add to an upload's ``sdk/timeout`` how to find out whether the upload landed: the client
    stopped waiting, but CalmLens may still create, moderate and bill it. Calling again with
    ``details["idempotencyKey"]`` replays it if it did, and ``details["externalId"]`` (when it had
    one) finds it with ``assets.retrieve_by_external_id``."""
    timeout.details["idempotencyKey"] = key
    lookup = "call again with options={'idempotency_key': details['idempotencyKey']}"
    if isinstance(external_id, str):
        timeout.details["externalId"] = external_id
        lookup += " or look it up with assets.retrieve_by_external_id"
    timeout.message = f"{timeout.message}. The upload may still have been created: {lookup}"
    timeout.args = (f"[calmlens] {timeout.message}",)


def _is_asset_info(data: Any) -> bool:
    return (isinstance(data, dict) and all(isinstance(data.get(key), str) for key in ("id", "projectId", "type"))
            and isinstance(data.get("content"), dict)
            and data.get("availability") in ("available", "age-restricted", "unavailable"))


#: The asset fields an upload carries in its body (the JSON body or the form's ``options`` part):
#: the API refuses them in the query string.
_UPLOAD_OPTION_KEYS = ("name", "processingOptions", "visibility", "metadata", "tags", "altText", "authorId",
                       "context", "externalId", "overwrite", "returnExisting", "parentId", "externalUrl",
                       "folderId", "folder", "uploaderId", "policyId")


@_resource("assets")
class Assets:
    """``client.assets``: upload, classify, list and manage assets."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def search(self, *, query: str,
               page_size: int = _UNSET, mode: SearchMode = _UNSET, uploader_id: str = _UNSET,
               folder_id: str = _UNSET, accept: str = _UNSET,
               decision: Literal["pending", "allowed", "limited", "age-restricted", "blocked", "purged"] = _UNSET,
               cursor: str = _UNSET,
               options: RequestOptions | None = None) -> AssetSearchResponse:
        """Search the project's assets by keyword and/or meaning (``mode``: ``keyword``,
        ``semantic`` or ``hybrid``), returning the best ``page_size`` matches (1 to 20, default 10).
        Pass ``next_cursor`` as ``cursor`` to fetch the next page."""
        merged = _merge("assets.search", query=query, page_size=page_size, mode=mode,
                        uploader_id=uploader_id, folder_id=folder_id, accept=accept,
                        decision=decision, cursor=cursor)
        return _load(AssetSearchResponse, self._c._request("GET", self._c._project("assets/search"), query=merged))

    def list(self, *, cursor: str = _UNSET,
             page_size: int = _UNSET, sort: str = _UNSET, filter: str = _UNSET,
             folder_id: str | None = _UNSET, accept: str = _UNSET,
             uploader_id: str = _UNSET, trashed: bool = _UNSET, options: RequestOptions | None = None) -> AssetPage:
        """One page of the project's assets (``cursor`` resumes a previous page). ``filter`` is RSQL,
        such as ``classification.moderation.decision==allowed`` or ``folderId==fldr_…`` (``folderId==null``
        for the project root). ``folder_id`` filters by folder (``None`` for the project root), and
        ``accept`` by comma-separated file types such as ``image,video/mp4,.pdf``. ``sort`` is
        comma-separated ``createdAt`` and ``id``, each descending when prefixed with ``-``; the default is ``-createdAt``. ``project_id`` and ``uploader_id`` keep
        to assets from that project or uploaded through that uploader. ``trashed=True`` lists only the
        assets in the project's trash, which are otherwise left out; previous versions are never
        listed (see :meth:`list_versions`). Use :meth:`iter` to walk every page."""
        merged = _merge("assets.list", cursor=cursor, page_size=page_size, sort=sort, filter=filter,
                        folder_id=folder_id, accept=accept, uploader_id=uploader_id, trashed=trashed)
        if "folderId" in merged and merged["folderId"] is None:
            merged["folderId"] = "null"
        query = merged
        return _page(AssetPage, lambda cursor: self._c._request("GET", self._c._project("assets"), query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter(self, *, page_size: int = _UNSET,
             sort: str = _UNSET, filter: str = _UNSET, folder_id: str | None = _UNSET,
             accept: str = _UNSET, uploader_id: str = _UNSET,
             options: RequestOptions | None = None) -> Iterator[Asset]:
        """Yield every matching asset, requesting pages lazily as you iterate."""
        merged = _merge("assets.each", page_size=page_size, sort=sort, filter=filter,
                        folder_id=folder_id, accept=accept, uploader_id=uploader_id)
        return _lazy(lambda: self.list(page_size=page_size, sort=sort, filter=filter,
                                       folder_id=folder_id, accept=accept,
                                       uploader_id=uploader_id).auto_paging_iter())

    def retrieve(self, *, asset_id: str, wait_for: Literal["decision"] = _UNSET, wait_timeout: int = _UNSET,
                 include_trashed: bool = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Fetch an asset by ID. ``wait_for="decision"`` holds the response until its
        classification completes or fails, up to ``wait_timeout`` seconds (1 to 30, default 30),
        then returns the asset as it is, settled or still pending. The request waits for its
        response at least ``wait_timeout`` plus 10 seconds, whatever the client's ``timeout``.
        ``include_trashed=True`` also returns the asset while it is in the project's trash, with its
        ``trashedAt``, and needs the ``assets:trash`` permission; otherwise a trashed asset is
        ``asset/not-found``, as if deleted."""
        merged = _merge("assets.retrieve", asset_id=asset_id, wait_for=wait_for, wait_timeout=wait_timeout,
                        include_trashed=include_trashed)
        path = "/assets/" + _id(merged.pop("assetId", None), "assetId")
        return _load(Asset, self._retrieve(path, merged))

    def _retrieve(self, path: str, query: Mapping[str, Any], deadline: float | None = None) -> Any:
        wait = query.get("waitTimeout", MAX_DECISION_WAIT if query.get("waitFor") is not None else 0)
        if "waitTimeout" in query and (isinstance(wait, bool) or not isinstance(wait, int)):
            raise _invalid("wait_timeout must be a whole number of seconds")
        timeout = max(_call_options().get("timeout", self._c.timeout), wait + HELD_RESPONSE_TIMEOUT_MARGIN) \
            if wait else None
        return self._c._request("GET", path, query=dict(query) or None, timeout=timeout, deadline=deadline)

    def retrieve_by_external_id(self, *, external_id: str, options: RequestOptions | None = None) -> Asset:
        """Fetch the project's asset that has this ``external_id``, such as the one an
        ``asset/duplicate-external-id`` error names in ``details["assetId"]``. Raises
        ``asset/not-found`` when no asset has it."""
        merged = _merge("assets.retrieveByExternalId", external_id=external_id)
        return _load(Asset, self._c._request(
            "GET", self._c._project("assets/by-external-id/" + _id(merged.get("externalId"), "externalId"))))

    def wait_for_decision(self, *, asset_id: str = _UNSET,
                          timeout: float = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Retrieve an asset until it is settled, its ``classification.status`` ``completed`` (with
        its decision in ``classification.moderation.decision``) or ``failed``, and return that asset.
        A ``queued`` or ``processing`` asset is still waiting, even when a reviewer has already
        decided it.

        Each check asks the API to hold its answer until the decision is made
        (``wait_for="decision"``), for the whole seconds left, at most 30, so the decision arrives
        as soon as it is made; with under a second left it checks plainly. A check that comes back
        pending sooner is followed by a wait of 0.5 seconds, then 1.5 times longer each time, up to
        2 seconds. Raises :class:`CalmLensError` with ``sdk/timeout`` and ``details``
        ``{"assetId", "classificationStatus", "moderationDecision"}`` (the last statuses seen) when
        it is not settled within ``timeout`` seconds (default 60), or before a check that would
        start after the call's ``deadline_ms``. With ``timeout=0`` it checks once. Webhooks report
        decisions without polling.
        """
        return self._poll_asset(asset_id, timeout, None)

    def wait_for_delivery(self, *, asset_id: str, resource: Literal["rendered", "preview", "hls"],
                          timeout: float = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Wait for resource preparation. The caller still needs the right viewer permissions."""
        if resource not in ("rendered", "preview", "hls"):
            raise _invalid("Choose rendered, preview or hls")
        return self._poll_asset(asset_id, timeout, resource)

    def _poll_asset(self, asset_id: str, timeout: float, resource: str | None) -> Asset:
        merged = _merge("assets.waitForDecision", asset_id=asset_id, timeout=timeout)
        requested_id = merged.get("assetId")
        path = "/assets/" + _id(requested_id, "assetId")
        limit = merged.get("timeout", DEFAULT_DECISION_TIMEOUT)
        if isinstance(limit, bool) or not isinstance(limit, (int, float)) or not math.isfinite(limit) or limit < 0:
            raise _invalid("timeout must be a non-negative number of seconds")
        started = self._c._clock()
        deadline = started + limit
        call_deadline = _DEADLINE.get()
        delay = DECISION_POLL_FIRST_DELAY
        classification_status = moderation_status = None
        while True:
            left = deadline - self._c._clock()
            if call_deadline is not None:
                left = min(left, call_deadline.remaining())
            wait = min(MAX_DECISION_WAIT, math.floor(left)) if left >= 1 else None
            checked = self._c._clock()
            try:
                asset = self._retrieve(path, {} if wait is None else {"waitFor": "decision", "waitTimeout": wait},
                                       deadline if limit else None)
            except CalmLensTimeoutError:
                if not limit or self._c._clock() < deadline:
                    raise
                break
            classification_status = asset["classification"]["status"]
            moderation_status = asset["classification"]["moderation"]["decision"]
            if resource is not None:
                content = asset["content"]
                stream = (content.get("hls") or {}).get("status")
                if (classification_status == "failed" or content["status"] == "removed"
                        or moderation_status in ("blocked", "purged")
                        or (resource == "hls" and stream == "unavailable")):
                    raise CalmLensError(error_codes.ASSET_CONTENT_UNAVAILABLE, "Requested asset resource is unavailable")
                if (stream == "ready" if resource == "hls" else content.get(resource) is not None):
                    return _load(Asset, asset)
            elif classification_status in ("completed", "failed"):
                return _load(Asset, asset)
            held = wait is not None and self._c._clock() - checked >= wait
            remaining = deadline - self._c._clock()
            pause = 0 if held else min(delay, remaining)
            # The next check must start before the call's deadline, too.
            if remaining <= 0 or (call_deadline is not None and pause >= call_deadline.remaining()):
                break
            if held:
                continue
            self._c._sleep(pause)
            delay = min(DECISION_POLL_MAX_DELAY, delay * DECISION_POLL_DELAY_FACTOR)
        raise CalmLensTimeoutError(
            error_codes.SDK_TIMEOUT,
            f"Asset {requested_id} had no moderation decision after {self._c._clock() - started:g}s "
            f"(classification status: {classification_status}, moderation decision: {moderation_status})",
            {"assetId": requested_id, "classificationStatus": classification_status,
             "moderationDecision": moderation_status})

    def update(self, *, asset_id: str, name: str = _UNSET, tags: List[str] | None = _UNSET,
               metadata: MetadataInput | None = _UNSET, external_id: str | None = _UNSET,
               external_url: str | None = _UNSET, visibility: Visibility | None = _UNSET,
               auto_tags: List[str] | None = _UNSET, alt_text: str | None = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Change asset fields. Omitted fields are unchanged; ``None`` clears a nullable field
        (``name=None`` is left out, as the API takes no ``null`` name)."""
        merged = _merge("assets.update", asset_id=asset_id, name=name, tags=tags,
                        metadata=metadata, external_id=external_id, external_url=external_url, visibility=visibility,
                        auto_tags=auto_tags, alt_text=alt_text)
        return _load(Asset, self._c._request("PATCH", "/assets/" + _id(merged.get("assetId"), "assetId"),
                                            body={k: v for k, v in merged.items() if k != "assetId"}))

    def list_children(self, *, asset_id: str,
                      cursor: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> AssetPage:
        """One page of the assets extracted from an asset (pages of a document, a website's
        text and images, ...), sorted like :meth:`list`. Use :meth:`iter_children` to walk every page."""
        merged = _merge("assets.listChildren", asset_id=asset_id, cursor=cursor, page_size=page_size, sort=sort)
        query = {k: v for k, v in merged.items() if k != "assetId"}
        return _page(AssetPage, lambda cursor: self._c._request("GET", "/assets/" + _id(merged.get("assetId"), "assetId") + "/children", query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def find_similar(self, *, asset_id: str, mode: SimilarAssetsMode = _UNSET,
                     page_size: int = _UNSET, options: RequestOptions | None = None) -> SimilarAssets:
        """The project's assets most like this one, closest first: by what they show, say or read
        (``mode="similar"``, the default), or images that are the same picture (``"duplicates"``).
        ``project_id`` keeps those from one project; ``page_size`` is 1 to 20 (default 10). ``status``
        says why the list may be empty: ``indexing``, ``not-supported`` or ``unavailable``."""
        merged = _merge("assets.findSimilar", asset_id=asset_id, mode=mode, page_size=page_size)
        query = {k: v for k, v in merged.items() if k != "assetId"}
        return _load(SimilarAssets, self._c._request(
            "GET", "/assets/" + _id(merged.get("assetId"), "assetId") + "/similar", query=query))

    def iter_children(self, *, asset_id: str,
                      page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> Iterator[Asset]:
        """Yield every child of an asset, requesting pages lazily."""
        merged = _merge("assets.eachChild", asset_id=asset_id, page_size=page_size, sort=sort)
        _id(merged.get("assetId"), "assetId")
        return _lazy(lambda: self.list_children(asset_id=asset_id, page_size=page_size, sort=sort).auto_paging_iter())

    def list_versions(self, *, asset_id: str,
                      cursor: str = _UNSET, page_size: int = _UNSET, options: RequestOptions | None = None) -> AssetPage:
        """One page of the versions of an asset uploaded with the same ``externalId`` and
        ``overwrite=True``, newest first: the current version, then each earlier one it replaced.
        Name any version of the chain. Use :meth:`iter_versions` to walk every page."""
        merged = _merge("assets.listVersions", asset_id=asset_id, cursor=cursor, page_size=page_size)
        query = {k: v for k, v in merged.items() if k != "assetId"}
        return _page(AssetPage, lambda cursor: self._c._request("GET", "/assets/" + _id(merged.get("assetId"), "assetId") + "/versions", query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter_versions(self, *, asset_id: str,
                      page_size: int = _UNSET, options: RequestOptions | None = None) -> Iterator[Asset]:
        """Yield every version of an asset, newest first, requesting pages lazily."""
        merged = _merge("assets.eachVersion", asset_id=asset_id, page_size=page_size)
        _id(merged.get("assetId"), "assetId")
        return _lazy(lambda: self.list_versions(asset_id=asset_id, page_size=page_size).auto_paging_iter())

    def list_timeline(self, *, asset_id: str,
                      cursor: str = _UNSET, page_size: int = _UNSET, options: RequestOptions | None = None) -> AssetTimelinePage:
        """One page of an audio or video asset's findings timeline, in time order.
        ``classification.moderation.timeline.segmentCount`` says how many segments there are. Pass
        each page's ``nextCursor`` back unchanged; cursors are opaque."""
        merged = _merge("assets.listTimeline", asset_id=asset_id, cursor=cursor, page_size=page_size)
        query = {k: v for k, v in merged.items() if k != "assetId"}
        return _page(AssetTimelinePage, lambda cursor: self._c._request("GET", "/assets/" + _id(merged.get("assetId"), "assetId") + "/timeline", query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter_timeline(self, *, asset_id: str,
                      page_size: int = _UNSET, options: RequestOptions | None = None) -> Iterator[AssetTimelineSegment]:
        """Yield every segment of an audio or video asset's findings timeline, in time order,
        requesting pages lazily."""
        merged = _merge("assets.eachTimelineSegment", asset_id=asset_id, page_size=page_size)
        _id(merged.get("assetId"), "assetId")
        return _lazy(lambda: self.list_timeline(asset_id=asset_id, page_size=page_size).auto_paging_iter())

    def create_version(self, *, name: str, content: Content = _UNSET,
               part: Content = _UNSET, url: str = _UNSET, type: Literal["bundle"] = _UNSET,
               processing_options: ProcessingParams = _UNSET, visibility: Visibility = _UNSET,
               metadata: MetadataInput | None = _UNSET, tags: List[str] = _UNSET, alt_text: str | None = _UNSET,
               author_id: str = _UNSET, context: ModerationContextParams = _UNSET, external_id: str,
               external_url: str = _UNSET, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET,
               uploader_id: str = _UNSET, policy_id: str = _UNSET, total_size_in_bytes: int = _UNSET, total_sha256: str = _UNSET,
               parallel_parts: bool = _UNSET, parent_id: str | None = _UNSET,
               options: RequestOptions | None = None) -> Asset:
        """Queue a replacement under an existing external ID."""
        if not external_id:
            raise _invalid("An external ID is required")
        return self.create(name=name, content=content, part=part, url=url, type=type, processing_options=processing_options,
                           visibility=visibility, metadata=metadata, tags=tags, alt_text=alt_text, author_id=author_id,
                           context=context, external_id=external_id, external_url=external_url, folder_id=folder_id,
                           folder=folder, uploader_id=uploader_id, policy_id=policy_id,
                           total_size_in_bytes=total_size_in_bytes, total_sha256=total_sha256,
                           parallel_parts=parallel_parts,
                           overwrite=True, parent_id=parent_id, options=options)

    def create(self, *, name: str, content: Content = _UNSET,
               part: Content = _UNSET, url: str = _UNSET, type: Literal["bundle"] = _UNSET,
               processing_options: ProcessingParams = _UNSET, visibility: Visibility = _UNSET,
               metadata: MetadataInput | None = _UNSET, tags: List[str] = _UNSET, alt_text: str | None = _UNSET,
               author_id: str = _UNSET, context: ModerationContextParams = _UNSET, external_id: str = _UNSET,
               external_url: str = _UNSET, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET,
               uploader_id: str = _UNSET, policy_id: str = _UNSET, total_size_in_bytes: int = _UNSET, total_sha256: str = _UNSET,
               parallel_parts: bool = _UNSET, overwrite: bool = _UNSET,
               return_existing: bool = _UNSET, parent_id: str | None = _UNSET,
               options: RequestOptions | None = None) -> Asset:
        """Upload content (or submit a ``url``) and return without waiting for its decision
        (``wait=false``): the asset's ``classification.status`` is ``queued``.

        Supply exactly one of ``content``, ``part`` (first part of a multipart upload) or
        ``url``. ``options={"idempotency_key": ...}`` makes retries safe; one is generated per call when
        omitted, and reused for the client's own retries.

        ``sha256`` in ``content`` or ``part`` is the SHA-256 checksum of its bytes, in hexadecimal: the
        API refuses bytes that don't have it (``upload/checksum-mismatch``). With ``part``,
        ``total_sha256`` is the whole file's, checked once every part has arrived, and
        ``parallel_parts=True`` takes the later parts in any order and several at once; it needs
        ``total_size_in_bytes``, and every part but the last the size of the first.

        ``content`` larger than the client's ``part_size_bytes`` (bytes, base64 or a seekable
        binary file) is sent as a multipart upload in parts of that size, each retried on its own;
        calling again with the same idempotency key (at most 240 characters) resumes an
        interrupted upload instead of starting a new one.

        ``tags`` are strings the asset keeps in ``tags``, such as ``["catalogue", "backpacks"]``.

        ``author_id`` is your label for who wrote the content. ``context`` holds earlier posts in
        the conversation, oldest first (``{"items": [{"text": ..., "authorId": ...}]}``); CalmLens
        moderates only the content and uses them to read it in context. Only the posts CalmLens
        uses are sent: the most recent 5 that fit in 2,000 characters.

        ``project_id`` names the project's project the content came from, so the project's lists include it;
        an upload through an uploader takes the uploader's project.

        ``policy_id`` is one of your organisation's moderation policies to moderate this upload with,
        instead of the uploader's and the project's. An unknown policy is refused with
        ``policy/not-found``.

        ``folder`` (``{"path": "users/123", "create_if_missing": True}``) is the folder to put the
        asset in, by its path from the project's root, instead of ``folder_id``. With
        ``create_if_missing``, the folders that don't exist yet are created, which needs
        ``folders:create``; without it, a missing folder is refused with ``folder/not-found``.

        ``overwrite=True`` uploads a new version of the asset that holds ``external_id`` instead of
        raising ``asset/duplicate-external-id``. The upload is a new asset; once it is approved it
        takes over the external ID and the earlier asset becomes a previous version
        (``replacedByAssetId``). Needs ``external_id``.

        ``return_existing=True``: when an asset already has this ``external_id``, return that asset
        instead of being refused with ``asset/duplicate-external-id``. Nothing is uploaded, moderated
        or charged for, and the asset isn't changed. Uploads sent at the same moment return the same
        asset. Needs ``external_id``, and ``assets:read`` in the asset's folder.

        ``type="bundle"`` creates an open bundle instead, with no content of its own (no
        ``content``, ``part`` or ``url``): upload its sub-assets with ``parent_id`` set to its ID, then
        complete it with :meth:`complete_bundle`, or do all three with :meth:`create_bundle`. A
        bundle not completed within an hour expires.

        ``parent_id`` adds the upload to that open bundle as one of its sub-assets. A sub-asset takes the
        bundle's folder and visibility, and its author unless it names its own; it can't set
        ``external_id``, ``overwrite``, ``return_existing``, ``folder_id``, ``folder`` or ``visibility``
        (``bundle/sub-asset-field-not-allowed``). It is decided with the bundle once the bundle is
        completed.
        """
        merged = _merge("assets.create", name=name, content=content, part=part, url=url, type=type,
                        processing_options=processing_options, visibility=visibility, metadata=metadata, tags=tags,
                        alt_text=alt_text, author_id=author_id, context=context, external_id=external_id,
                        external_url=external_url, folder_id=folder_id, folder=folder, uploader_id=uploader_id, policy_id=policy_id,
                        total_size_in_bytes=total_size_in_bytes, total_sha256=total_sha256,
                        parallel_parts=parallel_parts, overwrite=overwrite,
                        return_existing=return_existing, parent_id=parent_id)
        return self._submit(merged, False, _call_options().get("idempotency_key"))

    def classify(self, *, name: str = _UNSET, content: Content = _UNSET,
                 part: Content = _UNSET, url: str = _UNSET,
                 processing_options: ProcessingParams = _UNSET, visibility: Visibility = _UNSET,
                 metadata: MetadataInput | None = _UNSET, tags: List[str] = _UNSET, alt_text: str | None = _UNSET,
                 author_id: str = _UNSET, context: ModerationContextParams = _UNSET, external_id: str = _UNSET,
                 external_url: str = _UNSET, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET,
                 uploader_id: str = _UNSET, policy_id: str = _UNSET, total_size_in_bytes: int = _UNSET, total_sha256: str = _UNSET,
               parallel_parts: bool = _UNSET, overwrite: bool = _UNSET,
                 return_existing: bool = _UNSET, parent_id: str | None = _UNSET,
                 options: RequestOptions | None = None) -> Asset:
        """Like :meth:`create`, but waits for the decision where supported (audio and video
        are always asynchronous and return before moderation decides them). A bundle's sub-asset
        (``parent_id``) is always queued: it is decided with its bundle."""
        merged = _merge("assets.classify", name=name, content=content, part=part, url=url,
                        processing_options=processing_options, visibility=visibility, metadata=metadata, tags=tags,
                        alt_text=alt_text, author_id=author_id, context=context, external_id=external_id,
                        external_url=external_url, folder_id=folder_id, folder=folder, uploader_id=uploader_id, policy_id=policy_id,
                        total_size_in_bytes=total_size_in_bytes, total_sha256=total_sha256,
                        parallel_parts=parallel_parts, overwrite=overwrite,
                        return_existing=return_existing, parent_id=parent_id)
        return self._classify(merged, _call_options().get("idempotency_key"))

    def _classify(self, merged: dict[str, Any], idempotency_key: str | None) -> Asset:
        return self._submit(merged, True, idempotency_key)

    def _submit(self, options: dict[str, Any], wait: bool, idempotency_key: str | None) -> Asset:
        key = idempotency_key if idempotency_key is not None else str(uuid.uuid4())
        try:
            return self._send_upload(options, wait, key, idempotency_key is not None)
        except CalmLensTimeoutError as timeout:
            _explain_upload_timeout(timeout, key, options.get("externalId"))
            raise

    def _send_upload(self, options: dict[str, Any], wait: bool, key: str, resume: bool) -> Asset:
        if "type" in options:
            # A bundle has no content of its own: its sub-assets are uploaded next, with its ID as parentId.
            if any(k in options for k in ("content", "part", "url")):
                raise _invalid("A bundle has no content, part or url: upload its sub-assets with parent_id",
                               error_codes.UPLOAD_PAYLOAD_INVALID)
            return _expect_asset(self._c._request("POST", self._c._project("assets"), query={"wait": wait},
                                                  body=options, idempotency_key=key))
        if sum(k in options for k in ("content", "part", "url")) != 1 or "isFinal" in options:
            raise _invalid("Supply exactly one of content, part, or url; isFinal belongs in part",
                           error_codes.UPLOAD_PAYLOAD_INVALID)
        if "url" in options:
            return _expect_asset(self._c._request("POST", self._c._project("assets"), query={"wait": wait},
                                                  body=options, idempotency_key=key))
        multipart = "part" in options
        payload = options["part" if multipart else "content"]
        if not isinstance(payload, Mapping):
            raise _invalid("content must be a dict")
        # As the API does, ``content`` text without a type is ``text/plain``.
        mime = payload.get("type", "text/plain" if not multipart and "plainText" in payload else "")
        # The form part needs a type; which types are accepted is the API's to say.
        if not isinstance(mime, str) or not mime.strip():
            raise _invalid("The upload has no type: pass a MIME type such as image/png, application/pdf or text/plain",
                           error_codes.UPLOAD_UNSUPPORTED_TYPE)
        part_number = payload.get("partNumber", 1)
        if multipart and type(part_number) is not int:
            raise _invalid("partNumber must be an integer", error_codes.UPLOAD_PAYLOAD_INVALID)
        total = options.get("totalSizeInBytes")
        if total is not None and not multipart:
            raise _invalid("total_size_in_bytes belongs with a part", error_codes.UPLOAD_PAYLOAD_INVALID)
        if total is not None and type(total) is not int:
            raise _invalid("total_size_in_bytes must be an integer", error_codes.UPLOAD_PAYLOAD_INVALID)
        checksum, total_checksum, parallel = payload.get("sha256"), options.get("totalSha256"), options.get("parallelParts")
        if not multipart and (total_checksum is not None or parallel is not None):
            raise _invalid("total_sha256 and parallel_parts belong with a part")
        if "plainText" in payload and (checksum is not None or total_checksum is not None or parallel):
            raise _invalid("Checksums and parallel_parts need the text as bytes: pass data instead of plain_text")
        body = _payload(payload, multipart)
        fields = {k: options[k] for k in _UPLOAD_OPTION_KEYS if options.get(k) is not None}
        # The query holds only transport values; the asset's fields go in the body.
        query: dict[str, Any] = {"wait": wait, "contentType": mime, "sizeInBytes": body.size}
        # Content the client can read again is split into parts when it is larger than one part.
        split = (not multipart and "plainText" not in payload and body.rewindable and body.size is not None
                 and body.size > self._c.part_size_bytes)
        if split:
            if len(key) > _MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH:
                raise _invalid(f"idempotency_key can have at most {_MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH} characters "
                               "for content uploaded in parts")
            return self._upload_in_parts(fields, {**query, "totalSha256": checksum}, mime, body, key, resume=resume)
        if "plainText" in payload:
            # Text is a JSON body, with only ``wait`` in the query, sent with the API timeout.
            text: dict[str, Any] = {"plainText": payload["plainText"], "type": mime}
            sent: dict[str, Any] = dict(fields)
            if multipart:
                sent["part"] = {**text, **({"partNumber": payload["partNumber"]} if "partNumber" in payload else {}),
                                "isFinal": bool(payload.get("isFinal", False))}
                if payload.get("sizeInBytes") is not None:
                    sent["sizeInBytes"] = payload["sizeInBytes"]
                if total is not None:
                    sent["totalSizeInBytes"] = total
            else:
                sent["content"] = text
            return _expect_asset(self._c._request("POST", self._c._project("assets"), query={"wait": wait},
                                                  body=sent, idempotency_key=key))
        query["sha256"] = checksum
        if multipart:
            query.update(partNumber=part_number, isFinal=payload.get("isFinal", False), totalSizeInBytes=total,
                         totalSha256=total_checksum, parallelParts=parallel or None)
        form = _FormBody(fields, mime, body)
        headers = {"Content-Type": form.content_type, "X-CalmLens-Upload": "part" if multipart else "content"}
        if form.size is not None:
            headers["Content-Length"] = str(form.size)
        # Binary content is sent with the upload timeout when one is set.
        return _expect_asset(self._c._request(
            "POST", self._c._project("assets"), query=query, raw=form, headers=headers, idempotency_key=key,
            timeout=self._c.upload_timeout))

    def _upload_in_parts(self, fields: dict[str, Any], query: dict[str, Any], mime: str, body: _Body,
                         key: str, *, resume: bool) -> Asset:
        """Upload ``body`` as a multipart upload of ``part_size_bytes`` parts and return the final
        part's asset. Part ``n`` after the first carries the key ``<key>:part-<n>``. With ``resume``
        (the caller chose the key), a call whose key an earlier call on this client started and
        didn't finish first asks which parts that call stored, with the first part's options and an
        empty file (``Idempotency-Replay-Only``), and sends only the missing parts. Any other call
        sends part 1 at once: resent with the same key (from another process, say), it is
        replayed, not stored twice. Each part has its checksum, and the parts after the first go
        several at once to an API that takes them in any order."""
        total, part_size = cast(int, body.size), self._c.part_size_bytes
        count = -(-total // part_size)

        def piece(number: int) -> _Body:
            offset = (number - 1) * part_size
            return body.slice(offset, min(part_size, total - offset))

        first = piece(1)
        query = {**query, "sizeInBytes": first.size, "partNumber": 1, "isFinal": False, "totalSizeInBytes": total,
                 "sha256": hashlib.sha256(first.read()).hexdigest(), "parallelParts": True}

        def send_first(file: _Body, extra: dict[str, str]) -> Any:
            form = _FormBody(fields, mime, file)
            headers = {"Content-Type": form.content_type, "X-CalmLens-Upload": "part",
                       "Content-Length": str(form.size), **extra}
            return self._c._request("POST", self._c._project("assets"), query=query, raw=form, headers=headers,
                                    idempotency_key=key, timeout=self._c.upload_timeout)

        interrupted = self._c._interrupted_uploads
        try:
            asset = self._send_parts(key, count, piece, first, send_first, probe=resume and key in interrupted)
        except BaseException:
            # Remembered whatever stopped it, so a repeated call resumes instead of resending.
            if resume:
                interrupted.add(key)
            raise
        interrupted.discard(key)
        return asset

    def _send_parts(self, key: str, count: int, piece: Callable[[int], _Body], first: _Body,
                    send_first: Callable[[_Body, dict[str, str]], Any], *, probe: bool) -> Asset:
        """Send the parts of :meth:`_upload_in_parts`'s upload, first asking which the API has
        when ``probe`` is set."""
        # The check declares the first part's size but sends none of it; a 204 means no upload
        # has that key yet.
        existing = send_first(_Body(b"", size=0), {"Idempotency-Replay-Only": "true"}) if probe else None
        asset = _expect_asset(existing if existing is not None else send_first(first, {}))
        asset_id = asset["id"]
        if existing is not None and asset.upload.status == "completed":
            return asset
        # An API that takes parts in any order says when the upload expires; another takes them in turn.
        if asset.upload.expires_at is not None:
            return self._send_parts_together(asset_id, key, count, piece, resumed=existing is not None)
        received = asset.upload.parts_received
        # Part 1 is stored by now: carry on after the last part the API has.
        number = received + 1 if type(received) is int and 2 <= received < count else 2
        while number <= count:
            final = number == count
            try:
                asset = _as_operation("assets.uploadPart", lambda: self._send_part(
                    asset_id, number, final, piece(number), None, f"{key}:part-{number}"))
            except CalmLensAPIError as error:
                expected = error.details.get("expectedPartNumber")
                if (error.code == error_codes.UPLOAD_PART_INVALID_NUMBER and type(expected) is int
                        and number < expected <= count):
                    # The parts before ``expected`` arrived, but their responses were lost.
                    number = expected
                    continue
                if final and error.code == error_codes.UPLOAD_NOT_OPEN:
                    # The final part completed the upload, but its response was lost.
                    return _as_operation("assets.retrieve", lambda: self.retrieve(asset_id=asset_id))
                raise
            number += 1
        return asset

    def _send_parts_together(self, asset_id: str, key: str, count: int, piece: Callable[[int], _Body],
                             *, resumed: bool) -> Asset:
        """Send parts 2 and later of an upload started with ``parallelParts``, up to
        ``_PARALLEL_PARTS`` at once, and return the completed asset. A resumed upload sends only the
        parts the API doesn't have. The first failure stops the rest."""
        stored: dict[int, str | None] = {}
        if resumed:
            try:
                listed = _as_operation("assets.uploadPart", lambda: self._c._request(
                    "GET", "/assets/" + _id(asset_id, "assetId") + "/parts"))
            except CalmLensAPIError as error:
                return self._finished_upload(asset_id, error)
            stored = {part["partNumber"]: part.get("sha256") for part in listed.get("parts", ())}
        reading = threading.Lock()
        stop = _StopSending(_CANCELLED.get())

        def send(number: int) -> tuple[Asset, CalmLensResponse | None] | None:
            _CANCELLED.set(cast(threading.Event, stop))
            _check_cancelled()
            # A file has one position, so parts are read one at a time.
            with reading:
                data = piece(number).read()
            checksum = hashlib.sha256(data).hexdigest()
            if number in stored and stored[number] in (None, checksum):
                return None
            sent = _as_operation("assets.uploadPart", lambda: self._send_part(
                asset_id, number, number == count, _Body(data, size=len(data)), None, f"{key}:part-{number}", checksum))
            return sent, _LAST_RESPONSE.get()

        completed: tuple[Asset, CalmLensResponse | None] | None = None
        failure: BaseException | None = None
        numbers = iter(range(2, count + 1))
        with ThreadPoolExecutor(min(_PARALLEL_PARTS, count - 1), "calmlens-upload") as pool:
            sending: set[Future[tuple[Asset, CalmLensResponse | None] | None]] = set()
            try:
                while True:
                    while failure is None and len(sending) < _PARALLEL_PARTS and (number := next(numbers, 0)):
                        # Each part has its own copy of the call's options, deadline and cancellation.
                        sending.add(pool.submit(contextvars.copy_context().run, send, number))
                    if not sending:
                        break
                    done, sending = wait_for_futures(sending, return_when=FIRST_COMPLETED)
                    for part in done:
                        stopped = part.exception()
                        if stopped is not None:
                            failure = failure or stopped
                            stop.set()
                        elif (result := part.result()) is not None and result[0].upload.status == "completed":
                            completed = result
            finally:
                stop.set()
        if completed is not None:
            _LAST_RESPONSE.set(completed[1])
            return completed[0]
        if failure is not None:
            return self._finished_upload(asset_id, failure)
        # Every part arrived, but the response that completed the upload was lost.
        return _as_operation("assets.retrieve", lambda: self.retrieve(asset_id=asset_id))

    def _finished_upload(self, asset_id: str, error: BaseException) -> Asset:
        """The asset of an upload that takes no more parts because it completed, or raise ``error``."""
        if isinstance(error, CalmLensAPIError) and error.code == error_codes.UPLOAD_NOT_OPEN:
            asset = _as_operation("assets.retrieve", lambda: self.retrieve(asset_id=asset_id))
            if asset.upload.status == "completed":
                return asset
        raise error

    def _send_part(self, asset_id: str, number: int, final: bool, body: _Body, wait: bool | None,
                   idempotency_key: str, checksum: str | None = None) -> Asset:
        query: dict[str, Any] = {"partNumber": number, "isFinal": final, "sizeInBytes": body.size, "sha256": checksum}
        if wait is not None:
            query["wait"] = wait
        headers = {"X-CalmLens-Upload": "part", "Content-Length": str(body.size)}
        return _expect_asset(self._c._request(
            "POST", "/assets/" + _id(asset_id, "assetId") + "/parts", raw=body, headers=headers, query=query,
            idempotency_key=idempotency_key, timeout=self._c.upload_timeout))

    def upload_part(self, *, asset_id: str,
                    part: PartContent = _UNSET, wait: bool = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Send the next part of a multipart upload (``partNumber`` 2, 3, ...; parts are
        sequential, unless the upload was started with ``parallel_parts``, and the API takes all but
        the final one only when they are at least 5 MiB). ``sha256`` in ``part`` is the checksum of
        its bytes.

        Whether the final part waits for the decision was chosen when the upload started
        (``classify`` waits, ``create`` doesn't); pass ``wait`` only to override it.
        """
        merged = _merge("assets.uploadPart", asset_id=asset_id, part=part, wait=wait)
        asset = merged.get("assetId")
        _id(asset, "assetId")
        payload = merged.get("part")
        if not isinstance(payload, Mapping):
            raise _invalid("part must be a dict")
        if type(payload.get("partNumber")) is not int:
            raise CalmLensInvalidArgumentError(error_codes.UPLOAD_PART_INVALID_NUMBER, "partNumber must be an integer")
        if "plainText" in payload and payload.get("sha256") is not None:
            raise _invalid("sha256 needs the text as bytes: pass data instead of plain_text")
        body = _payload(payload, True)
        return self._send_part(cast(str, asset), payload["partNumber"], bool(payload.get("isFinal", False)), body,
                               None if merged.get("wait") is None else bool(merged["wait"]),
                               _call_options().get("idempotency_key") or str(uuid.uuid4()), payload.get("sha256"))

    def move(self, *, asset_id: str, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET,
             options: RequestOptions | None = None) -> Asset:
        """Move an asset into a folder, by its ID or its path (``folder={"path": "users/123"}``, with
        ``create_if_missing`` to make it), or to the project root with ``folder_id=None``."""
        merged = _merge("assets.move", asset_id=asset_id, folder_id=folder_id, folder=folder)
        # Without either, the API refuses the empty body with ``validation/invalid-request``.
        sent = "folder" if merged.get("folder") is not None else "folderId"
        body = {sent: merged[sent]} if sent in merged else {}
        return _load(Asset, self._c._request("POST", "/assets/" + _id(merged.get("assetId"), "assetId") + "/move",
                                            body=body))

    def classify_features(self, *, asset_id: str, features: DetectionFeaturesParams,
                          options: RequestOptions | None = None) -> Asset:
        """Run missing person or face detection on a stored image."""
        merged = _merge("assets.classifyFeatures", asset_id=asset_id, features=features)
        return _load(Asset, self._c._request("POST", "/assets/" + _id(merged.get("assetId"), "assetId") + "/classify-features",
                                            body={"features": merged["features"]}))

    def retry(self, *, asset_id: str, options: RequestOptions | None = None) -> Asset:
        """Reprocess an asset whose ``classification.status`` is ``failed`` and whose content is
        still held (``content.status`` is not ``removed``)."""
        merged = _merge("assets.retry", asset_id=asset_id)
        return _load(Asset, self._c._request("POST", "/assets/" + _id(merged.get("assetId"), "assetId") + "/retry"))

    def complete_bundle(self, *, asset_id: str, options: RequestOptions | None = None) -> Asset:
        """Complete an open bundle: it takes no more sub-assets, and CalmLens moderates its sub-assets
        together and gives the bundle one decision. Returns the bundle, still ``pending``: wait for
        its decision with :meth:`wait_for_decision` or its decision event. Raises
        ``bundle/empty`` before any sub-asset is uploaded, and ``bundle/closed`` once it is completed or
        expired."""
        merged = _merge("assets.completeBundle", asset_id=asset_id)
        return self._complete_bundle(merged.get("assetId"), None)

    def _complete_bundle(self, asset_id: object, idempotency_key: str | None) -> Asset:
        return _load(Asset, self._c._request("POST", "/assets/" + _id(asset_id, "assetId") + "/complete",
                                            idempotency_key=idempotency_key))

    def create_bundle(self, *, name: str, sub_assets: List[BundleSubAssetParams],
                      processing_options: ProcessingParams = _UNSET, visibility: Visibility = _UNSET,
                      metadata: MetadataInput = _UNSET, tags: List[str] = _UNSET, author_id: str = _UNSET,
                      context: ModerationContextParams = _UNSET, external_id: str = _UNSET, external_url: str = _UNSET,
                      folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET,
                      uploader_id: str = _UNSET, policy_id: str = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Create a bundle, upload ``sub_assets`` in order and complete it,
        so CalmLens moderates the sub-assets together and gives the bundle one decision. Returns the
        completed bundle, still ``pending``; its sub-assets are its children (:meth:`list_children`).

        ``sub_assets`` lists 1 to 20 sub-assets, each a dict with ``name`` and exactly one of ``content`` or
        ``url``, and optionally ``processing_options``, ``metadata``, ``tags``, ``author_id``,
        ``context`` and ``external_url``. A sub-asset takes the bundle's folder and visibility, and its
        author unless it names its own.

        A failed step raises its error and sends nothing more, leaving the bundle open until it
        expires an hour after it was created. With ``options={"idempotency_key": key}`` the steps
        send ``<key>:bundle``, ``<key>:part-<n>`` and ``<key>:complete``, so the whole call can be
        retried safely; without one, each upload gets its own key.
        """
        merged = _merge("assets.createBundle", name=name, sub_assets=sub_assets, processing_options=processing_options,
                        visibility=visibility, metadata=metadata, tags=tags, author_id=author_id, context=context,
                        external_id=external_id, external_url=external_url, folder_id=folder_id,
                        folder=folder, uploader_id=uploader_id, policy_id=policy_id)
        bundle_sub_assets = merged.pop("subAssets", None)
        if not isinstance(bundle_sub_assets, list) or not bundle_sub_assets:
            raise _invalid("sub_assets must list at least one sub-asset")
        if not all(isinstance(sub_asset, Mapping) for sub_asset in bundle_sub_assets):
            raise _invalid("each sub-asset must be a dict")
        key = _call_options().get("idempotency_key")

        def step(suffix: str) -> str | None:
            return None if key is None else f"{key}:{suffix}"
        bundle = _as_operation("assets.create", lambda: self._submit({**merged, "type": "bundle"}, False,
                                                                      step("bundle")))
        for number, sub_asset in enumerate(bundle_sub_assets, 1):
            fields = {**sub_asset, "parentId": bundle.id}
            _as_operation("assets.create", lambda: self._submit(fields, False, step(f"part-{number}")))
        return _as_operation("assets.completeBundle", lambda: self._complete_bundle(bundle.id, step("complete")))

    def decide(self, *, asset_id: str,
               decision: Literal["allowed", "limited", "age-restricted", "blocked", "purged"],
               note: str, categories: List[ModerationCategory] = _UNSET, reason: DecisionReason = _UNSET,
               confirm_purge: Literal[True] = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Record a reviewer's decision, replacing the policy's: ``classification.moderation.decision``
        becomes ``decision``, a ``decided`` entry with ``note`` and ``categories`` (those the reviewer
        says the asset breaks, each once) and ``reason`` (why, when no category says it) joins ``classification.moderation.history`` and the
        matching ``asset.<status>`` event is sent with the API key as its ``actor``. The same status
        while a review waits is recorded without changing it, and settles the review. An asset still
        pending moderation can only be ``blocked`` or ``purged``. Purging needs ``confirm_purge=True``
        and the ``assets:delete`` permission, and permanently deletes the stored content. Retried
        safely with ``options={"idempotency_key": ...}``; not retried without one."""
        merged = _merge("assets.decide", asset_id=asset_id, decision=decision, note=note, categories=categories,
                        reason=reason, confirm_purge=confirm_purge)
        path = "/assets/" + _id(merged.get("assetId"), "assetId") + "/decisions"
        return _load(Asset, self._c._request("POST", path, body={k: v for k, v in merged.items() if k != "assetId"}))

    def request_review(self, *, asset_id: str, note: str = _UNSET, reporter_id: str = _UNSET,
                       options: RequestOptions | None = None) -> AssetReviewRequest:
        """Report an asset to the project's human review queue, such as when one of your app's users
        reports it, with an optional ``note`` reviewers see and ``reporter_id``, your identifier for
        who reported it. It doesn't change how the asset is delivered: a reviewer's decision does.

        Every report joins ``classification.moderation.history`` and sends ``asset.reported``.
        Returns the review: a new one (HTTP 201, reason ``reported``, sending
        ``asset.review-requested``), or the one already waiting for the asset (HTTP 200), with this
        report's ``note``; ``last_response.status`` tells them apart. An asset with no decision yet
        (still uploading or processing, or failed) takes the report too: its review joins the queue,
        setting ``pending_review`` and sending ``asset.review-requested``, only once a decision
        lands. Raises ``asset/not-reviewable``
        (``details["reason"]``: ``child-asset`` or ``content-unavailable``) and ``asset/held``. Retried safely with ``options={"idempotency_key": ...}``; not retried
        without one."""
        merged = _merge("assets.requestReview", asset_id=asset_id, note=note, reporter_id=reporter_id)
        path = "/assets/" + _id(merged.get("assetId"), "assetId") + "/review-requests"
        return _load(AssetReviewRequest, self._c._request(
            "POST", path, body={k: v for k, v in merged.items() if k != "assetId"}))

    def remove_content(self, *, asset_id: str, options: RequestOptions | None = None) -> Asset:
        """Remove stored content (source, preview and retained extracted text) but keep the
        asset record, metadata and classification results. The returned asset's ``content.status`` is
        ``removed`` and the CDN no longer serves its content."""
        merged = _merge("assets.removeContent", asset_id=asset_id)
        return _load(Asset, self._c._request("DELETE", "/assets/" + _id(merged.get("assetId"), "assetId") + "/content"))

    def delete(self, *, asset_id: str, permanent: bool = _UNSET,
               options: RequestOptions | None = None) -> DeleteAssetResult:
        """Delete an asset with its child assets. It goes into the project's trash for
        ``trashRetentionDays`` (30 by default), where it is no longer delivered or listed but can be
        brought back with :meth:`restore`, and is then deleted for good. An asset in the trash acts
        as deleted: deleting it again raises ``asset/not-found``. ``permanent=True`` deletes the
        asset for good at once, from the trash or not, and needs the ``assets:trash`` permission
        too; in a project whose ``trashRetentionDays`` is 0, every deletion is for good. An asset
        extracted from another (one with a ``parentId``) raises ``asset/child-not-deletable``:
        delete its parent instead. Returns the asset in the trash, with its ``trashed_at``, or
        ``asset`` ``None`` once it is deleted for good."""
        merged = _merge("assets.delete", asset_id=asset_id, permanent=permanent)
        path = "/assets/" + _id(merged.pop("assetId", None), "assetId")
        return _load(DeleteAssetResult, self._c._request("DELETE", path, query=merged or None))

    def restore(self, *, asset_id: str, options: RequestOptions | None = None) -> Asset:
        """Restore an asset from the project's trash, with its child assets: it is delivered and
        listed again. Raises ``asset/not-trashed`` for an asset that isn't in the trash."""
        merged = _merge("assets.restore", asset_id=asset_id)
        return _load(Asset, self._c._request("POST", "/assets/" + _id(merged.get("assetId"), "assetId") + "/restore"))

    def rollback(self, *, asset_id: str, options: RequestOptions | None = None) -> Asset:
        """Make an earlier version of an asset current again: it takes back the ``externalId``, and
        the versions uploaded after it leave the chain as standalone assets. The current version is
        returned as it is. Raises ``asset/version-not-restorable`` (its ``details["reason"]`` says
        why) for an asset that was never a version, had its content removed or isn't approved for
        everyone. An asset in the trash is ``asset/not-found``."""
        merged = _merge("assets.rollback", asset_id=asset_id)
        return _load(Asset, self._c._request("POST", "/assets/" + _id(merged.get("assetId"), "assetId") + "/rollback"))

    def batch(self, *, asset_ids: List[str], operation: AssetBatchOperation,
              tags: List[str] = _UNSET, folder_id: str | None = _UNSET,
              visibility: Visibility = _UNSET,
              metadata: MetadataInput = _UNSET, options: RequestOptions | None = None) -> BatchAssetsResponse:
        """Run one operation on up to 500 assets: ``delete`` (into the trash, or for good),
        ``delete-permanently`` (for good at once, from the trash or not), ``restore``,
        ``remove-content``, ``add-tags`` or ``remove-tags`` (with ``tags``), ``move`` (with
        ``folder_id``, ``None`` for the project's root), ``set-visibility`` (with ``visibility``),
        ``update-metadata`` (with ``metadata``, keys whose value is ``None`` removed) or ``auto-tag``
        (each asset not yet described asks for automatic tagging and is described once it is
        decided). Every asset must exist in the project and the key needs ``assets:delete`` (or
        ``assets:update`` to tag, move, change visibility or edit metadata) for its folder; only
        ``restore`` and ``delete-permanently`` find assets in the trash, and both also need
        ``assets:trash``. ``delete``, ``delete-permanently`` and ``restore`` can't name an asset
        extracted from another (``asset/child-not-deletable``). If any asset fails these checks,
        nothing is queued. Returns ``{"batchId", "status": "queued", "assetCount"}`` once queued;
        the work runs in the background and records ``asset.trashed``, ``asset.deleted``,
        ``asset.restored`` or ``asset.content-removed`` for each asset it deletes, restores or
        empties, with a ``batch-id`` fact naming ``batchId``. Assets under a safety hold are
        skipped. Retried safely with ``options={"idempotency_key": ...}``; not retried without
        one."""
        merged = _merge("assets.batch", asset_ids=asset_ids, operation=operation, tags=tags,
                        folder_id=folder_id, visibility=visibility, metadata=metadata)
        _validate_batch(merged)
        return _load(BatchAssetsResponse, self._c._request(
            "POST", self._c._project("assets/batch"), body=merged))


@_resource("folders")
class Folders:
    """``client.folders``: organise assets in nested folders."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def list(self, *, parent_id: str = _UNSET, cursor: str = _UNSET,
             page_size: int = _UNSET, sort: str = _UNSET, search: str = _UNSET, options: RequestOptions | None = None) -> FolderPage:
        """One page of child folders (of ``parent_id``, or the project root), with ``ancestors`` for
        showing their paths. ``sort`` is ``name`` (the default) or ``createdAt``, descending when
        prefixed with ``-``. Pass the page's ``nextCursor`` as ``cursor`` for the next page."""
        merged = _merge("folders.list", parent_id=parent_id, cursor=cursor, page_size=page_size, sort=sort,
                        search=search)
        query = merged
        return _page(FolderPage, lambda cursor: self._c._request("GET", self._c._project("folders"), query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter(self, *, parent_id: str = _UNSET, page_size: int = _UNSET,
             sort: str = _UNSET, search: str = _UNSET, options: RequestOptions | None = None) -> Iterator[Folder]:
        """Yield every child folder of ``parent_id`` (or the project root), requesting pages lazily."""
        merged = _merge("folders.each", parent_id=parent_id, page_size=page_size, sort=sort, search=search)
        return _lazy(lambda: self.list(parent_id=parent_id, page_size=page_size, sort=sort, search=search).auto_paging_iter())

    def retrieve(self, *, folder_id: str, options: RequestOptions | None = None) -> Folder:
        """Fetch a folder by ID."""
        merged = _merge("folders.retrieve", folder_id=folder_id)
        return _load(Folder, self._c._request("GET", "/folders/" + _id(merged.get("folderId"), "folderId")))

    def create(self, *, name: str,
               parent_id: str | None = _UNSET, options: RequestOptions | None = None) -> Folder:
        """Create a folder, at the project root or inside ``parent_id``."""
        merged = _merge("folders.create", name=name, parent_id=parent_id)
        return _load(Folder, self._c._request("POST", self._c._project("folders"), body=merged))

    def update(self, *, folder_id: str,
               name: str = _UNSET, options: RequestOptions | None = None) -> Folder:
        """Rename a folder."""
        merged = _merge("folders.update", folder_id=folder_id, name=name)
        return _load(Folder, self._c._request("PATCH", "/folders/" + _id(merged.get("folderId"), "folderId"),
                                             body={k: v for k, v in merged.items() if k != "folderId"}))

    def move(self, *, folder_id: str,
             parent_id: str | None, options: RequestOptions | None = None) -> Folder:
        """Move a folder inside another, or to the root with ``parent_id=None``."""
        merged = _merge("folders.move", folder_id=folder_id, parent_id=parent_id)
        if "parentId" not in merged:
            raise _invalid("parentId is required (None moves the folder to the project root)")
        return _load(Folder, self._c._request("POST", "/folders/" + _id(merged.get("folderId"), "folderId") + "/move",
                                             body={"parentId": merged["parentId"]}))

    def delete(self, *, folder_id: str, options: RequestOptions | None = None) -> None:
        """Delete an empty folder."""
        merged = _merge("folders.delete", folder_id=folder_id)
        self._c._request("DELETE", "/folders/" + _id(merged.get("folderId"), "folderId"))


@_resource("authors")
class Authors:
    """``client.authors``: the project's record of each ``authorId`` its uploads name, with when
    CalmLens first and last saw them, their strikes (uploads whose current decision blocks or purges
    them) and a status. Refuse new content from ``suspended`` and ``banned`` authors in your app; a
    ``watched`` author's uploads are held for review. A reader of hosted Comments is an author too,
    with a ``profile``: their display name, picture and reply-email setting."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def _path(self, author_id: object) -> str:
        # Any text, sent as one encoded path segment.
        return self._c._project("authors/" + _id(author_id, "authorId"))

    def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, status: AuthorStatus = _UNSET,
             sort: str = _UNSET, email: str = _UNSET,
             options: RequestOptions | None = None) -> AuthorPage:
        """One page of the project's authors, most recently seen first unless ``sort``
        (comma-separated ``lastSeenAt``, ``createdAt``, ``strikes`` and ``id``, descending when
        prefixed with ``-``) says otherwise. ``status`` matches the stored status, so check each
        author's status. ``email`` filters to authors with that email address in their profile.
        Pass the previous page's ``nextCursor`` as ``cursor`` for the next."""
        merged = _merge("authors.list", cursor=cursor, page_size=page_size, status=status, sort=sort,
                        email=email)
        query = merged
        return _page(AuthorPage, lambda cursor: self._c._request("GET", self._c._project("authors"), query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def retrieve(self, *, author_id: str, options: RequestOptions | None = None) -> Author:
        """Fetch an author by the ``authorId`` your uploads name."""
        merged = _merge("authors.retrieve", author_id=author_id)
        return _load(Author, self._c._request("GET", self._path(merged.get("authorId"))))

    def update(self, *, author_id: str, status: AuthorStatus, status_until: int | None = _UNSET,
               reason: str | None = _UNSET, revision: int = _UNSET, options: RequestOptions | None = None) -> Author:
        """Watch, suspend, ban or reinstate an author. Their later uploads follow the new status;
        uploads already decided don't change. ``status_until`` (epoch milliseconds) is required for
        ``suspended``, optional for ``watched`` and refused otherwise. Pass the ``revision`` you
        last read to refuse the update if the author changed since."""
        merged = _merge("authors.update", author_id=author_id, status=status, status_until=status_until,
                        reason=reason, revision=revision)
        return _load(Author, self._c._request("PATCH", self._path(merged.get("authorId")),
                                             body={k: v for k, v in merged.items() if k != "authorId"}))

    def list_signals(self, *, author_id: str, page_size: int = _UNSET, options: RequestOptions | None = None) -> AuthorSignalList:
        """Lists the bot and spam signals CalmLens recorded on the author, newest first: posting
        faster than a person could, or the same content again and again, with what each did.
        Signals never change an upload's decision."""
        merged = _merge("authors.listSignals", author_id=author_id, page_size=page_size)
        return _load(AuthorSignalList, self._c._request("GET", self._path(merged.get("authorId")) + "/signals",
                                                        query=_without(merged, "authorId") or None))

    def delete(self, *, author_id: str, options: RequestOptions | None = None) -> None:
        """Delete the author's record and strikes. Their assets stay; a later upload naming the
        author starts a new record. A reader of hosted Comments is erased: their profile, picture
        and likes go, and their comments read as deleted."""
        merged = _merge("authors.delete", author_id=author_id)
        self._c._request("DELETE", self._path(merged.get("authorId")))

    def export(self, *, author_id: str, options: RequestOptions | None = None) -> AuthorExport:
        """Everything CalmLens holds about the author: their record and profile, and a reader's
        comments and likes, such as for a data access request."""
        merged = _merge("authors.export", author_id=author_id)
        return _load(AuthorExport, self._c._request("GET", self._path(merged.get("authorId")) + "/export"))

    def delete_avatar(self, *, author_id: str, options: RequestOptions | None = None) -> Author:
        """Remove a reader's profile picture, so readers see their initial. A picture from your
        sign-in token comes back only when the token brings a new ``avatar_url``."""
        merged = _merge("authors.deleteAvatar", author_id=author_id)
        return _load(Author, self._c._request("DELETE", self._path(merged.get("authorId")) + "/avatar"))

    def update_profile(self, *, author_id: str, reply_emails: bool, options: RequestOptions | None = None) -> Author:
        """Turn a reader's reply emails on or off, such as from your project's own notification
        settings. Turn them on only with the reader's consent. Only readers of hosted Comments have
        a profile; another author is ``author/not-found``."""
        merged = _merge("authors.updateProfile", author_id=author_id, reply_emails=reply_emails)
        return _load(Author, self._c._request("PATCH", self._path(merged.get("authorId")) + "/profile",
                                             body={k: v for k, v in merged.items() if k != "authorId"}))

    def end_sessions(self, *, author_id: str, options: RequestOptions | None = None) -> None:
        """Sign a reader of hosted Comments out everywhere, such as when they sign out of your project
        or their account is suspended: every comments session they hold ends at once, and they can
        sign in again. An author who isn't a reader has no sessions, so nothing changes."""
        merged = _merge("authors.endSessions", author_id=author_id)
        self._c._request("DELETE", self._path(merged.get("authorId")) + "/sessions")


def _without(merged: Mapping[str, Any], key: str) -> dict[str, Any]:
    """The options other than the path's ID: a request's query or body."""
    return {k: v for k, v in merged.items() if k != key}


@_resource("projects")
class Projects:
    """``client.projects``: the project's settings, with defaults filled in. Its policy and metadata
    fields have their own resources."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def retrieve_settings(self, *, options: RequestOptions | None = None) -> ProjectSettingsResource:
        """The project's settings and the revision to send back with a change. It takes no options."""
        _merge("projects.retrieveSettings")
        return _load(ProjectSettingsResource, self._c._request("GET", self._c._project("settings")))

    def retrieve_usage(self, *, period: UsagePeriod = _UNSET,
                       options: RequestOptions | None = None) -> ProjectUsage:
        """Get the project's usage totals and daily counts for the current billing period (``month``,
        default) or the past year (``year``)."""
        merged = _merge("projects.retrieveUsage", period=period)
        return _load(ProjectUsage, self._c._request("GET", self._c._project("usage"), query=merged))

    def replace_settings(self, *,
                         settings: PublicProjectSettingsInput, revision: int = _UNSET,
                         search_indexing_budget_units: float = _UNSET, options: RequestOptions | None = None) -> ProjectSettingsResource:
        """Replace the settings: those left out return to their defaults. Send the ``revision`` you
        read to refuse a change made since; unchanged settings keep their revision. Turning on
        ``aiMediaSearchEnabled`` needs ``search_indexing_budget_units``."""
        merged = _merge("projects.replaceSettings", settings=settings, revision=revision,
                        search_indexing_budget_units=search_indexing_budget_units)
        return _load(ProjectSettingsResource, self._c._request("PUT", self._c._project("settings"), body=merged))

    def update_settings(self, *,
                        settings: PublicProjectSettingsPatch, revision: int = _UNSET,
                        search_indexing_budget_units: float = _UNSET, options: RequestOptions | None = None) -> ProjectSettingsResource:
        """Change some settings: ``settings`` is a JSON Merge Patch, so settings left out are
        unchanged, ``None`` returns one to its default, objects (such as ``human_review``) merge
        member by member and a list replaces the whole list. The patched settings are checked
        whole. Send the ``revision`` you read to refuse a change made since. Turning on
        ``aiMediaSearchEnabled`` needs ``search_indexing_budget_units``."""
        merged = _merge("projects.updateSettings", settings=settings, revision=revision,
                        search_indexing_budget_units=search_indexing_budget_units)
        return _load(ProjectSettingsResource, self._c._request("PATCH", self._c._project("settings"), body=merged))


@_resource("discussions")
class Discussions:
    """``client.discussions``: comment imports."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    @_operation("discussions.import")
    def import_posts(self, *, posts: List[DiscussionImportLineParams], classify: bool = _UNSET,
                     update: bool = _UNSET, options: RequestOptions | None = None) -> DiscussionImportResult:
        """Import up to 1,000 posts from another discussion system, parents before their replies.
        Posts imported before are skipped, so a failed import can be sent again, or corrected
        with ``update``, which applies their text and status again (an import never brings back a
        post that is down). ``classify`` moderates each one as an upload, billed as one."""
        merged = _merge("discussions.import", posts=posts, classify=classify, update=update)
        return _load(DiscussionImportResult, self._c._request(
            "POST", self._c._project("discussion-imports"), body=merged))


@_resource("domains")
class Domains:
    """``client.domains``: hostnames of your own, such as ``images.example.com``, that serve the
    project's assets. Add a domain's ``verification_record`` and ``dns_record`` at your DNS
    provider; it becomes ``active`` once both are found and its certificate is issued."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    @staticmethod
    def _path(domain_id: object) -> str:
        return "/domains/" + _id(domain_id, "domainId")

    def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET,
             options: RequestOptions | None = None) -> CustomDomainPage:
        """One page of the project's custom domains, newest first, or only a project's with
        ``project_id``; pass the previous page's ``nextCursor`` as ``cursor`` for the next."""
        query = _merge("domains.list", cursor=cursor, page_size=page_size)
        return _page(CustomDomainPage,
                     lambda cursor: self._c._request("GET", self._c._project("domains"), query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter(self, *, page_size: int = _UNSET,
             options: RequestOptions | None = None) -> Iterator[CustomDomain]:
        """Yield every custom domain of the project (or of a project, ``project_id``), requesting pages lazily."""
        return _lazy(lambda: self.list(page_size=page_size).auto_paging_iter())

    def create(self, *, hostname: str, cloudinary_paths: bool = _UNSET, shared_pages: bool = _UNSET,
               options: RequestOptions | None = None) -> CustomDomain:
        """Add a domain of your own, a subdomain such as ``images.example.com``, to serve the
        project's assets from. ``cloudinary_paths`` also serves Cloudinary-style delivery paths,
        finding each asset by its external ID. ``shared_pages`` serves the project's shared pages
        instead of its assets. The new domain waits for its ``dns_record``."""
        merged = _merge("domains.create", hostname=hostname, cloudinary_paths=cloudinary_paths,
                        shared_pages=shared_pages)
        return _load(CustomDomain, self._c._request("POST", self._c._project("domains"), body=merged))

    def retrieve(self, *, domain_id: str, options: RequestOptions | None = None) -> CustomDomain:
        """Fetch a custom domain with its current status."""
        merged = _merge("domains.retrieve", domain_id=domain_id)
        return _load(CustomDomain, self._c._request("GET", self._path(merged.get("domainId"))))

    def update(self, *, domain_id: str, cloudinary_paths: bool = _UNSET, shared_pages: bool = _UNSET,
               options: RequestOptions | None = None) -> CustomDomain:
        """Change whether a domain serves Cloudinary-style paths, or the project's shared pages
        instead of its assets; options left out stay."""
        merged = _merge("domains.update", domain_id=domain_id, cloudinary_paths=cloudinary_paths,
                        shared_pages=shared_pages)
        return _load(CustomDomain, self._c._request("PATCH", self._path(merged.get("domainId")),
                                                    body=_without(merged, "domainId")))

    def delete(self, *, domain_id: str, options: RequestOptions | None = None) -> None:
        """Stop serving assets from a domain and remove its certificate. The assets stay."""
        merged = _merge("domains.delete", domain_id=domain_id)
        self._c._request("DELETE", self._path(merged.get("domainId")))


@_resource("sharedPages")
class SharedPages:
    """``client.shared_pages``: pages that show folders and chosen assets to people without
    an account, collect files from them, or both. They show only content that passed moderation.
    Send a page's ``url`` to people, and delete the page to take it down."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    @staticmethod
    def _path(shared_page_id: object) -> str:
        return "/shared-pages/" + _id(shared_page_id, "sharedPageId")

    def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, folder_id: str = _UNSET,
             options: RequestOptions | None = None) -> SharedPagePage:
        """One page of the project's shared pages, newest first, or only those with a section for
        ``folder_id``; pass the previous page's ``nextCursor`` as ``cursor`` for the next."""
        query = _merge("sharedPages.list", cursor=cursor, page_size=page_size, folder_id=folder_id)
        return _page(SharedPagePage,
                     lambda cursor: self._c._request("GET", self._c._project("shared-pages"), query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter(self, *, page_size: int = _UNSET, folder_id: str = _UNSET,
             options: RequestOptions | None = None) -> Iterator[SharedPage]:
        """Yield every shared page of the project (or those showing ``folder_id``), requesting pages lazily."""
        return _lazy(lambda: self.list(page_size=page_size, folder_id=folder_id).auto_paging_iter())

    def create(self, *, sections: List[SharedPageSectionParams] = _UNSET,
               collect: SharedPageCollectionParams = _UNSET, title: str = _UNSET, message: str = _UNSET,
               slug: str = _UNSET, cover_asset_id: str = _UNSET, allow_download: bool = _UNSET,
               max_downloads: int | None = _UNSET, notify_creator: bool = _UNSET,
               exclude_ai_safety_flagged: bool = _UNSET, allowed_emails: List[str] = _UNSET,
               allow_access_requests: bool = _UNSET, password: str = _UNSET,
               expires_at: int | None = _UNSET, options: RequestOptions | None = None) -> SharedPage:
        """Create a page that shows ``sections``, collects files (``collect``) or both. Each section
        shows a folder (``folder_id``) or up to 100 assets (``asset_ids``); ``collect={}`` puts the
        files people send in the project's root. The page opens for seven days unless ``expires_at``
        (milliseconds since the Unix epoch) says otherwise; ``None`` keeps it open until it is
        deleted. ``slug`` gives it a readable address, such as ``press-kit``. ``allowed_emails`` limits
        it to those addresses and domains (``@example.com``), and ``allow_access_requests`` lets
        others ask. ``max_downloads`` limits how many downloads it allows, up to 1,000,000.
        ``notify_creator`` is ignored with an API key, which has nobody to email.
        ``exclude_ai_safety_flagged`` leaves out files flagged for the ``ai-safety`` category, for
        pages an AI will read."""
        merged = _merge("sharedPages.create", sections=sections, collect=collect,
                        title=title, message=message, slug=slug, cover_asset_id=cover_asset_id,
                        allow_download=allow_download, max_downloads=max_downloads,
                        notify_creator=notify_creator, exclude_ai_safety_flagged=exclude_ai_safety_flagged,
                        allowed_emails=allowed_emails, allow_access_requests=allow_access_requests,
                        password=password, expires_at=expires_at)
        return _load(SharedPage, self._c._request("POST", self._c._project("shared-pages"), body=merged))

    def retrieve(self, *, shared_page_id: str, options: RequestOptions | None = None) -> SharedPage:
        """Fetch a shared page with its current status."""
        merged = _merge("sharedPages.retrieve", shared_page_id=shared_page_id)
        return _load(SharedPage, self._c._request("GET", self._path(merged.get("sharedPageId"))))

    def update(self, *, shared_page_id: str, sections: List[SharedPageSectionParams] = _UNSET,
               collect: SharedPageCollectionParams | None = _UNSET, title: str | None = _UNSET, message: str | None = _UNSET,
               slug: str | None = _UNSET, cover_asset_id: str | None = _UNSET, allow_download: bool = _UNSET,
               max_downloads: int | None = _UNSET, notify_creator: bool = _UNSET,
               exclude_ai_safety_flagged: bool = _UNSET, allowed_emails: List[str] | None = _UNSET,
               allow_access_requests: bool = _UNSET, password: str | None = _UNSET,
               expires_at: int | None = _UNSET, options: RequestOptions | None = None) -> SharedPage:
        """Change a page; options left out stay. ``None`` stops it collecting files, or removes the
        title, message, readable address, cover, download limit, email list, password or expiry.
        ``sections`` replaces them all. The URL stays the same unless ``slug`` changes."""
        merged = _merge("sharedPages.update", shared_page_id=shared_page_id, sections=sections, collect=collect,
                        title=title, message=message, slug=slug, cover_asset_id=cover_asset_id,
                        allow_download=allow_download, max_downloads=max_downloads,
                        notify_creator=notify_creator, exclude_ai_safety_flagged=exclude_ai_safety_flagged,
                        allowed_emails=allowed_emails, allow_access_requests=allow_access_requests,
                        password=password, expires_at=expires_at)
        return _load(SharedPage, self._c._request("PATCH", self._path(merged.get("sharedPageId")),
                                                 body=_without(merged, "sharedPageId")))

    def delete(self, *, shared_page_id: str, options: RequestOptions | None = None) -> None:
        """Take a page down: it and its files no longer open. The assets stay."""
        merged = _merge("sharedPages.delete", shared_page_id=shared_page_id)
        self._c._request("DELETE", self._path(merged.get("sharedPageId")))


@_resource("threads")
class Threads:
    """``client.threads``: a project's discussion threads, one per page or topic,
    found by its ``key``."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    @staticmethod
    def _path(thread_id: object) -> str:
        return "/threads/" + _id(thread_id, "threadId")

    def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET,
             status: DiscussionThreadStatus = _UNSET, key: str = _UNSET,
             keys: List[str] = _UNSET, namespace: str = _UNSET,
             visibility: DiscussionThreadVisibility = _UNSET, member_id: str = _UNSET,
             options: RequestOptions | None = None) -> DiscussionThreadPage:
        """One page of a project's threads, newest first, by ``status``, a page's ``key``, or up to 50 ``keys``;
        ``visibility`` keeps only public or private threads, and ``member_id`` only the private
        threads with that author as a member. Pass the previous page's ``nextCursor`` as ``cursor`` for the next."""
        merged = _merge("threads.list", cursor=cursor, page_size=page_size, status=status,
                        key=key, keys=keys, namespace=namespace, visibility=visibility, member_id=member_id)
        keys_given = merged.pop("keys", None)
        if keys_given is not None:
            if isinstance(keys_given, str) or not isinstance(keys_given, (list, tuple)) \
                    or not all(isinstance(k, str) for k in keys_given):
                raise _invalid("keys must be a list of thread keys")
            if keys_given:
                merged["keys"] = ",".join(keys_given)
        path = self._c._project("threads")
        query = merged
        return _page(DiscussionThreadPage, lambda cursor: self._c._request("GET", path, query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter(self, *, page_size: int = _UNSET, status: DiscussionThreadStatus = _UNSET,
             key: str = _UNSET, keys: List[str] = _UNSET, namespace: str = _UNSET,
             visibility: DiscussionThreadVisibility = _UNSET, member_id: str = _UNSET,
             options: RequestOptions | None = None) -> Iterator[DiscussionThread]:
        """Yield every thread of a project, requesting pages lazily."""
        return _lazy(lambda: self.list(page_size=page_size, status=status, key=key, keys=keys, namespace=namespace,
                                       visibility=visibility, member_id=member_id).auto_paging_iter())

    def create(self, *, key: str, namespace: str = _UNSET, visibility: DiscussionThreadVisibility = _UNSET,
               members: List[str] = _UNSET, title: str | None = _UNSET, url: str | None = _UNSET,
               premoderation: DiscussionPremoderation | None = _UNSET,
               options: RequestOptions | None = None) -> DiscussionThread:
        """Create a thread before anyone posts in it, such as a ``private`` one for its ``members``:
        1 to 100 author IDs, the ones you sign author tokens for. Its visibility can't change later.
        A public thread doesn't need this: its first post creates it."""
        merged = _merge("threads.create", key=key, namespace=namespace, visibility=visibility, members=members,
                        title=title, url=url, premoderation=premoderation)
        return _load(DiscussionThread, self._c._request("POST", self._c._project("threads"), body=merged))

    def retrieve(self, *, thread_id: str, options: RequestOptions | None = None) -> DiscussionThread:
        """Fetch a thread by ID."""
        merged = _merge("threads.retrieve", thread_id=thread_id)
        return _load(DiscussionThread, self._c._request("GET", self._path(merged.get("threadId"))))

    def update(self, *, thread_id: str, status: DiscussionThreadStatus = _UNSET,
               premoderation: DiscussionPremoderation | None = _UNSET, title: str | None = _UNSET, url: str | None = _UNSET,
               revision: int = _UNSET, members: List[str] = _UNSET,
               options: RequestOptions | None = None) -> DiscussionThread:
        """Close or reopen a thread, or change its pre-moderation (``None`` uses the project's),
        title or page ``url``. ``members`` replaces a private thread's members; an empty list
        leaves nobody who can read it or post in it but your server."""
        merged = _merge("threads.update", thread_id=thread_id, status=status, premoderation=premoderation,
                        title=title, url=url, revision=revision, members=members)
        return _load(DiscussionThread, self._c._request("PATCH", self._path(merged.get("threadId")),
                                                        body=_without(merged, "threadId")))

    def delete(self, *, thread_id: str, options: RequestOptions | None = None) -> None:
        """Delete a thread for good, with its posts, their likes and their uploads. Nobody can read
        it or post in it once this returns; what it held is deleted in the background soon after."""
        merged = _merge("threads.delete", thread_id=thread_id)
        self._c._request("DELETE", self._path(merged.get("threadId")))


@_resource("posts")
class Posts:
    """``client.posts``: a project's discussion posts, in any status, for moderators."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    @staticmethod
    def _path(post_id: object) -> str:
        return "/posts/" + _id(post_id, "postId")

    def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, thread_id: str = _UNSET,
             author_id: str = _UNSET, status: DiscussionPostStatus = _UNSET,
             options: RequestOptions | None = None) -> DiscussionPostPage:
        """One page of a project's posts in any status, newest first, by thread, author or
        status; pass the previous page's ``nextCursor`` as ``cursor`` for the next."""
        merged = _merge("posts.list", cursor=cursor, page_size=page_size, thread_id=thread_id,
                        author_id=author_id, status=status)
        path = self._c._project("posts")
        query = merged
        return _page(DiscussionPostPage, lambda cursor: self._c._request("GET", path, query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter(self, *, page_size: int = _UNSET, thread_id: str = _UNSET, author_id: str = _UNSET,
             status: DiscussionPostStatus = _UNSET, options: RequestOptions | None = None) -> Iterator[DiscussionPost]:
        """Yield every post of a project, requesting pages lazily."""
        return _lazy(lambda: self.list(page_size=page_size, thread_id=thread_id,
                                       author_id=author_id, status=status).auto_paging_iter())

    def retrieve(self, *, post_id: str, options: RequestOptions | None = None) -> DiscussionPost:
        """Fetch a post by ID."""
        merged = _merge("posts.retrieve", post_id=post_id)
        return _load(DiscussionPost, self._c._request("GET", self._path(merged.get("postId"))))

    def update(self, *, post_id: str, featured: bool = _UNSET, revision: int = _UNSET,
               options: RequestOptions | None = None) -> DiscussionPost:
        """Feature a post, or stop featuring it."""
        merged = _merge("posts.update", post_id=post_id, featured=featured, revision=revision)
        return _load(DiscussionPost, self._c._request("PATCH", self._path(merged.get("postId")),
                                                      body=_without(merged, "postId")))

    def decide(self, *, post_id: str, decision: Literal["allowed", "limited", "age-restricted", "blocked"],
               note: str, categories: List[ModerationCategory] = _UNSET, reason: DecisionReason = _UNSET,
               options: RequestOptions | None = None) -> DiscussionPost:
        """Take a post down, limit it or bring it back, by recording a reviewer's decision on its
        asset as :meth:`Assets.decide` does. The post's ``status`` follows the decision."""
        merged = _merge("posts.decide", post_id=post_id, decision=decision, note=note, categories=categories,
                        reason=reason)
        return _load(DiscussionPost, self._c._request("POST", self._path(merged.get("postId")) + "/decisions",
                                                      body=_without(merged, "postId")))


@_resource("hashLists")
class HashLists:
    """``client.hash_lists``: perceptual hashes that image uploads are compared with. A ``flag``
    list reports matches; a ``block`` list also blocks close matches."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def list(self, *, cursor: str = _UNSET,
             page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> HashListPage:
        """One page of the project's hash lists, newest first unless ``sort`` (comma-separated
        ``createdAt`` and ``id``, descending when prefixed with ``-``) says otherwise; pass the
        previous page's ``nextCursor`` as ``cursor`` for the next."""
        merged = _merge("hashLists.list", cursor=cursor, page_size=page_size, sort=sort)
        query = merged
        return _page(HashListPage, lambda cursor: self._c._request("GET", self._c._project("hash-lists"), query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter(self, *, page_size: int = _UNSET,
             sort: str = _UNSET, options: RequestOptions | None = None) -> Iterator[HashList]:
        """Yield every hash list of the project, requesting pages lazily."""
        merged = _merge("hashLists.each", page_size=page_size, sort=sort)
        return _lazy(lambda: self.list(page_size=page_size, sort=sort).auto_paging_iter())

    def retrieve(self, *, hash_list_id: str, options: RequestOptions | None = None) -> HashList:
        """Fetch a hash list by ID."""
        merged = _merge("hashLists.retrieve", hash_list_id=hash_list_id)
        return _load(HashList, self._c._request("GET", "/hash-lists/" + _id(merged.get("hashListId"), "hashListId")))

    def create(self, *, name: str,
               action: HashListAction, description: str | None = _UNSET, options: RequestOptions | None = None) -> HashList:
        """Create a hash list. ``action`` is ``flag`` (report matches) or ``block`` (also block
        close matches)."""
        merged = _merge("hashLists.create", name=name, action=action, description=description)
        return _load(HashList, self._c._request("POST", self._c._project("hash-lists"), body=merged))

    def update(self, *, hash_list_id: str,
               name: str = _UNSET, description: str | None = _UNSET, action: HashListAction = _UNSET, options: RequestOptions | None = None) -> HashList:
        """Rename a list or change what its matches do; the new action applies to later uploads.
        ``description=None`` clears the description."""
        merged = _merge("hashLists.update", hash_list_id=hash_list_id, name=name, description=description, action=action)
        return _load(HashList, self._c._request("PATCH", "/hash-lists/" + _id(merged.get("hashListId"), "hashListId"),
                                               body={k: v for k, v in merged.items() if k != "hashListId"}))

    def delete(self, *, hash_list_id: str, options: RequestOptions | None = None) -> None:
        """Delete a hash list and every entry in it."""
        merged = _merge("hashLists.delete", hash_list_id=hash_list_id)
        self._c._request("DELETE", "/hash-lists/" + _id(merged.get("hashListId"), "hashListId"))

    def list_entries(self, *, hash_list_id: str,
                     cursor: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> HashListEntryPage:
        """One page of a list's entries, newest first unless ``sort`` says otherwise, as for
        :meth:`list`; pass the previous page's ``nextCursor`` as ``cursor`` for the next."""
        merged = _merge("hashLists.listEntries", hash_list_id=hash_list_id, cursor=cursor, page_size=page_size,
                        sort=sort)
        path = "/hash-lists/" + _id(merged.get("hashListId"), "hashListId") + "/entries"
        query = {k: v for k, v in merged.items() if k != "hashListId"}
        return _page(HashListEntryPage, lambda cursor: self._c._request("GET", path, query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter_entries(self, *, hash_list_id: str,
                     page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> Iterator[HashListEntry]:
        """Yield every entry of a list, requesting pages lazily."""
        merged = _merge("hashLists.eachEntry", hash_list_id=hash_list_id, page_size=page_size, sort=sort)
        _id(merged.get("hashListId"), "hashListId")
        return _lazy(lambda: self.list_entries(hash_list_id=hash_list_id, page_size=page_size, sort=sort).auto_paging_iter())

    def add_entry(self, *, hash_list_id: str,
                  hash: str = _UNSET, quality: int | None = _UNSET, asset_id: str = _UNSET,
                  label: str | None = _UNSET, options: RequestOptions | None = None) -> HashListEntry:
        """Add a PDQ ``hash`` (with its ``quality`` when known), or the hash of the image asset
        ``asset_id``. A hash already in the list returns its existing entry."""
        merged = _merge("hashLists.addEntry", hash_list_id=hash_list_id, hash=hash, quality=quality, asset_id=asset_id,
                        label=label)
        path = "/hash-lists/" + _id(merged.get("hashListId"), "hashListId") + "/entries"
        return _load(HashListEntry, self._c._request(
            "POST", path, body={k: v for k, v in merged.items() if k != "hashListId"}))

    def remove_entry(self, *, hash_list_id: str, entry_id: str, options: RequestOptions | None = None) -> None:
        """Remove one entry from its list."""
        merged = _merge("hashLists.removeEntry", hash_list_id=hash_list_id, entry_id=entry_id)
        path = "/hash-lists/" + _id(merged.get("hashListId"), "hashListId") + "/entries/" + _id(
            merged.get("entryId"), "entryId")
        self._c._request("DELETE", path)


@_resource("policies")
class Policies:
    """``client.policies``: moderation policies. Policies belong to the API key's organisation and
    its projects share them. Every change sends the policy's ``revision``, so a policy changed since
    is refused with ``policy/revision-conflict``. Through a project's key you can change only
    policies no other project uses."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    @staticmethod
    def _path(policy_id: object) -> str:
        return "/policies/" + _id(policy_id, "policyId")

    def list(self, *, cursor: str = _UNSET,
             page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> PolicyPage:
        """One page of the organisation's policies, oldest first unless ``sort`` (comma-separated
        ``createdAt`` and ``id``, descending when prefixed with ``-``) says otherwise. Use
        :meth:`retrieve_assigned` for the one the project moderates with."""
        merged = _merge("policies.list", cursor=cursor, page_size=page_size, sort=sort)
        query = merged
        return _page(PolicyPage, lambda cursor: self._c._request("GET", "/policies", query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter(self, *, page_size: int = _UNSET,
             sort: str = _UNSET, options: RequestOptions | None = None) -> Iterator[Policy]:
        """Yield every policy of the organisation, requesting pages lazily."""
        merged = _merge("policies.each", page_size=page_size, sort=sort)
        return _lazy(lambda: self.list(page_size=page_size, sort=sort).auto_paging_iter())

    def retrieve(self, *, policy_id: str, options: RequestOptions | None = None) -> Policy:
        """Fetch one of the organisation's policies by ID."""
        merged = _merge("policies.retrieve", policy_id=policy_id)
        return _load(Policy, self._c._request("GET", self._path(merged.get("policyId"))))

    def create(self, *, name: str = _UNSET,
               description: str = _UNSET, settings: PolicySettingsParams = _UNSET, preset_id: KnownPolicyPresetId = _UNSET, options: RequestOptions | None = None) -> Policy:
        """Create a policy from ``settings`` (defining every category) with a ``name``, or a copy of
        the latest release of a built-in preset with ``preset_id``. It moderates nothing until it is
        assigned to a project or named on an uploader."""
        merged = _merge("policies.create", name=name, description=description, settings=settings, preset_id=preset_id)
        return _load(Policy, self._c._request("POST", "/policies", body=merged))

    def update(self, *, policy_id: str,
               revision: int, name: str = _UNSET, description: str = _UNSET,
               settings: PolicySettingsPatch = _UNSET, options: RequestOptions | None = None) -> Policy:
        """Change the name, description or settings; later moderation uses them. ``settings`` is a
        JSON Merge Patch: objects merge member by member, a list (such as a category's
        ``allowances``) replaces the whole list and members left out are unchanged, so
        ``{"category_settings": {"profanity": {"action": "allow"}}}`` changes one action. The
        patched settings are checked whole. Saving a ``live`` policy pins it under the same ID."""
        merged = _merge("policies.update", policy_id=policy_id, revision=revision, name=name, description=description,
                        settings=settings)
        return _load(Policy, self._c._request("PATCH", self._path(merged.get("policyId")),
                                             body={k: v for k, v in merged.items() if k != "policyId"}))

    def reset(self, *, policy_id: str,
              revision: int, preset_version: int, options: RequestOptions | None = None) -> Policy:
        """Restore the settings of the preset release a ``pinned`` or ``copy`` policy is pinned to,
        discarding its edits. Send the pinned ``preset.version`` you reviewed."""
        merged = _merge("policies.reset", policy_id=policy_id, revision=revision, preset_version=preset_version)
        return _load(Policy, self._c._request("POST", self._path(merged.get("policyId")) + "/reset",
                                             body={k: v for k, v in merged.items() if k != "policyId"}))

    def upgrade(self, *, policy_id: str,
                revision: int, preset_version: int, options: RequestOptions | None = None) -> Policy:
        """Move an unchanged ``pinned`` or ``copy`` policy to the latest release of its preset. Send
        the ``preset.latestVersion`` you reviewed."""
        merged = _merge("policies.upgrade", policy_id=policy_id, revision=revision, preset_version=preset_version)
        return _load(Policy, self._c._request("POST", self._path(merged.get("policyId")) + "/upgrade",
                                             body={k: v for k, v in merged.items() if k != "policyId"}))

    def set_automatic_updates(self, *,
                              policy_id: str, enabled: bool, revision: int,
                              preset_version: int, options: RequestOptions | None = None) -> Policy:
        """Switch automatic updates on (``live``) or off (``pinned``) for the organisation's own
        preset policy. Switching on replaces its settings with the latest preset settings under the
        same ID; switching off pins the current preset version with unchanged settings."""
        merged = _merge("policies.setAutomaticUpdates", policy_id=policy_id, enabled=enabled, revision=revision,
                        preset_version=preset_version)
        return _load(Policy, self._c._request("PUT", self._path(merged.get("policyId")) + "/automatic-updates",
                                             body={k: v for k, v in merged.items() if k != "policyId"}))

    def delete(self, *, policy_id: str, options: RequestOptions | None = None) -> None:
        """Delete a policy that no project or uploader uses."""
        merged = _merge("policies.delete", policy_id=policy_id)
        self._c._request("DELETE", self._path(merged.get("policyId")))

    def retrieve_assigned(self, *, options: RequestOptions | None = None) -> Policy:
        """The policy the project moderates with. It takes no options."""
        _merge("policies.retrieveAssigned")
        return _load(Policy, self._c._request("GET", self._c._project("policy")))

    def assign(self, *, policy_id: str, options: RequestOptions | None = None) -> Policy:
        """Choose the policy the project moderates with. Later uploads use it, except those through
        an uploader that names its own policy."""
        merged = _merge("policies.assign", policy_id=policy_id)
        return _load(Policy, self._c._request("PUT", self._c._project("policy"), body=merged))


@_resource("uploaders")
class Uploaders:
    """``client.uploaders``: the project's uploaders, the rules for uploads from browsers
    and apps, each belonging to one of the project's projects. :meth:`ensure` creates or replaces
    uploaders by key, for deploys that declare them in code; send each uploader's ``revision`` to
    refuse a change made since you read it."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def list(self, *, cursor: str = _UNSET,
             page_size: int = _UNSET, sort: str = _UNSET,
             options: RequestOptions | None = None) -> UploaderPage:
        """One page of the project's uploaders, oldest first unless ``sort`` (comma-separated
        ``createdAt`` and ``id``, descending when prefixed with ``-``) says otherwise. ``project_id``
        keeps to that project's uploaders."""
        merged = _merge("uploaders.list", cursor=cursor, page_size=page_size, sort=sort)
        query = merged
        return _page(UploaderPage, lambda cursor: self._c._request("GET", self._c._project("uploaders"), query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter(self, *, page_size: int = _UNSET,
             sort: str = _UNSET, options: RequestOptions | None = None) -> Iterator[Uploader]:
        """Yield every uploader of the project, requesting pages lazily."""
        merged = _merge("uploaders.each", page_size=page_size, sort=sort)
        return _lazy(lambda: self.list(page_size=page_size, sort=sort).auto_paging_iter())

    def retrieve(self, *, uploader_id: str, options: RequestOptions | None = None) -> Uploader:
        """Retrieve an uploader by ID."""
        merged = _merge("uploaders.retrieve", uploader_id=uploader_id)
        return _load(Uploader, self._c._request("GET", "/uploaders/" + _id(merged.get("uploaderId"), "uploaderId")))

    def create(self, *, key: str, name: str, access: UploaderAccess = _UNSET,
               enabled: bool = _UNSET, allowed_content_types: List[str] | None = _UNSET,
               max_size_in_bytes: int | None = _UNSET,
               by_type: Mapping[str, UploaderTypeSettingsParams] | None = _UNSET,
               folder_id: str | None = _UNSET,
               policy_id: str | None = _UNSET, visibility: Visibility = _UNSET,
               processing_options: ProcessingParams | None = _UNSET, reveal_decision: bool = _UNSET,
               allow_overwrite: bool = _UNSET, daily_upload_limit: int | None = _UNSET,
               options: RequestOptions | None = None) -> Uploader:
        """Create a new uploader in the project. ``key`` must be unique within the project. ``by_type``
        gives file types settings of their own, such as ``{"video": {"max_size_in_bytes": 52428800},
        ".pdf": {"max_size_in_bytes": 10485760}}``, and the closest type to the file applies."""
        merged = _merge("uploaders.create", key=key, name=name, access=access, enabled=enabled,
                        allowed_content_types=allowed_content_types, max_size_in_bytes=max_size_in_bytes,
                        by_type=by_type, folder_id=folder_id, policy_id=policy_id, visibility=visibility,
                        processing_options=processing_options, reveal_decision=reveal_decision,
                        allow_overwrite=allow_overwrite, daily_upload_limit=daily_upload_limit)
        return _load(Uploader, self._c._request("POST", self._c._project("uploaders"), body=merged))

    def update(self, *, uploader_id: str, revision: int = _UNSET, name: str = _UNSET,
               access: UploaderAccess = _UNSET, enabled: bool = _UNSET,
               allowed_content_types: List[str] | None = _UNSET,
               max_size_in_bytes: int | None = _UNSET,
               by_type: Mapping[str, UploaderTypeSettingsParams] | None = _UNSET,
               folder_id: str | None = _UNSET,
               policy_id: str | None = _UNSET, visibility: Visibility = _UNSET,
               processing_options: ProcessingParams | None = _UNSET, reveal_decision: bool = _UNSET,
               allow_overwrite: bool = _UNSET, daily_upload_limit: int | None = _UNSET,
               options: RequestOptions | None = None) -> Uploader:
        """Update an existing uploader. Send ``revision`` to guard against concurrent edits. ``by_type``
        replaces the whole stored value."""
        merged = _merge("uploaders.update", uploader_id=uploader_id, revision=revision, name=name, access=access,
                        enabled=enabled, allowed_content_types=allowed_content_types,
                        max_size_in_bytes=max_size_in_bytes, by_type=by_type, folder_id=folder_id, policy_id=policy_id,
                        visibility=visibility, processing_options=processing_options,
                        reveal_decision=reveal_decision, allow_overwrite=allow_overwrite,
                        daily_upload_limit=daily_upload_limit)
        return _load(Uploader, self._c._request("PATCH", "/uploaders/" + _id(merged.get("uploaderId"), "uploaderId"),
                                                body=_without(merged, "uploaderId")))

    def ensure(self, *,
               uploaders: List[UploaderDefinition], options: RequestOptions | None = None) -> EnsureUploadersResponse:
        """Create each uploader, or replace it with the definition sent, by key; fields left out take
        their defaults. Each names the ``project_id`` it belongs to. Every uploader is checked before
        any is saved, and an unchanged uploader keeps its revision. Returns the stored uploaders in
        the order sent."""
        merged = _merge("uploaders.ensure", uploaders=uploaders)
        return _load(EnsureUploadersResponse, self._c._request("PUT", self._c._project("uploaders"), body=merged))

    def delete(self, *, uploader_id: str, options: RequestOptions | None = None) -> None:
        """Delete an uploader; assets already uploaded through it stay."""
        merged = _merge("uploaders.delete", uploader_id=uploader_id)
        self._c._request("DELETE", "/uploaders/" + _id(merged.get("uploaderId"), "uploaderId"))


@_resource("metadataFields")
class MetadataFields:
    """``client.metadata_fields``: the project's metadata fields. They share the project settings'
    ``revision``."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def list(self, *, options: RequestOptions | None = None) -> MetadataFieldsResource:
        """The project's fields in display order and the revision to send back with a change. It
        takes no options."""
        _merge("metadataFields.list")
        return _load(MetadataFieldsResource, self._c._request("GET", self._c._project("metadata-fields")))

    def retrieve(self, *, field_id: str, options: RequestOptions | None = None) -> MetadataField:
        """Retrieve a metadata field definition by ID."""
        merged = _merge("metadataFields.retrieve", field_id=field_id)
        path = self._c._project("metadata-fields/" + _id(merged.get("fieldId"), "fieldId"))
        return _load(MetadataField, self._c._request("GET", path))

    def create(self, *, id: str, title: str, type: MetadataFieldType,
               description: str = _UNSET, allowed_values: List[str] = _UNSET,
               icon: MetadataFieldIcon = _UNSET,
               color: str = _UNSET, revision: int = _UNSET,
               options: RequestOptions | None = None) -> MetadataField:
        """Create a metadata field definition. Raises ``metadata-field/already-exists`` if a field
        with ``id`` already exists. A ``select`` field needs ``allowed_values``, the values it takes."""
        merged = _merge("metadataFields.create", id=id, title=title, type=type,
                        description=description, allowed_values=allowed_values, icon=icon, color=color,
                        revision=revision)
        return _load(MetadataField, self._c._request("POST", self._c._project("metadata-fields"), body=merged))

    def update(self, *, field_id: str, revision: int = _UNSET, title: str = _UNSET,
               description: str | None = _UNSET, type: MetadataFieldType = _UNSET,
               allowed_values: List[str] = _UNSET,
               icon: MetadataFieldIcon = _UNSET, color: str = _UNSET,
               options: RequestOptions | None = None) -> MetadataField:
        """Update an existing metadata field definition. ``allowed_values`` replaces the values a
        ``select`` field takes; assets keep the values they hold."""
        merged = _merge("metadataFields.update", field_id=field_id, revision=revision, title=title,
                        description=description, type=type, allowed_values=allowed_values, icon=icon,
                        color=color)
        path = self._c._project("metadata-fields/" + _id(merged.get("fieldId"), "fieldId"))
        return _load(MetadataField, self._c._request("PATCH", path, body=_without(merged, "fieldId")))

    def ensure(self, *,
               fields: List[MetadataFieldDefinition], revision: int = _UNSET, options: RequestOptions | None = None) -> MetadataFieldsResource:
        """Create or replace fields by ID. Other fields are kept, new ones are added at the end, and
        unchanged fields keep the revision. Send the ``revision`` you read to refuse a change made
        since."""
        merged = _merge("metadataFields.ensure", fields=fields, revision=revision)
        return _load(MetadataFieldsResource, self._c._request("PUT", self._c._project("metadata-fields"), body=merged))

    def delete(self, *, field_id: str,
               revision: int = _UNSET, options: RequestOptions | None = None) -> None:
        """Delete a field definition; assets keep their values. Send the ``revision`` you read to
        refuse a change made since."""
        merged = _merge("metadataFields.delete", field_id=field_id, revision=revision)
        path = self._c._project("metadata-fields/" + _id(merged.get("fieldId"), "fieldId"))
        self._c._request("DELETE", path, query={k: v for k, v in merged.items() if k != "fieldId"})


@_resource("lenses")
class Lenses:
    """``client.lenses``: the project's lenses, named image transforms the CDN applies at
    ``/@<identifier>``. The CDN serves files made with each lens's current definition.
    :meth:`ensure` creates or changes lenses by identifier, for applications that declare theirs
    in code."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    @staticmethod
    def _path(lens_id: object) -> str:
        return "/lenses/" + _id(lens_id, "lensId")

    def list(self, *, cursor: str = _UNSET,
             page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> LensPage:
        """One page of the project's lenses, newest first unless ``sort`` (comma-separated
        ``createdAt`` and ``id``, descending when prefixed with ``-``) says otherwise. The built-in
        lenses are always available and aren't listed."""
        merged = _merge("lenses.list", cursor=cursor, page_size=page_size, sort=sort)
        query = merged
        return _page(LensPage, lambda cursor: self._c._request("GET", self._c._project("lenses"), query=_at_cursor(query, cursor)),
                     query.get("cursor"))

    def iter(self, *, page_size: int = _UNSET,
             sort: str = _UNSET, options: RequestOptions | None = None) -> Iterator[Lens]:
        """Yield every lens of the project, requesting pages lazily."""
        merged = _merge("lenses.each", page_size=page_size, sort=sort)
        return _lazy(lambda: self.list(page_size=page_size, sort=sort).auto_paging_iter())

    def create(self, *, identifier: str, name: str,
               type: LensType, description: str | None = _UNSET, active: bool = _UNSET,
               render_on_upload: bool = _UNSET, transform: ImageTransformOptions | None = _UNSET, options: RequestOptions | None = None) -> Lens:
        """Create a lens, served unless ``active`` is false. ``render_on_upload`` renders each image
        through it as soon as it is uploaded and allowed. Its identifier must be new to the
        project (``lens/identifier-taken`` otherwise); use :meth:`ensure` to create or change
        lenses by identifier."""
        merged = _merge("lenses.create", identifier=identifier, name=name, type=type, description=description,
                        active=active, render_on_upload=render_on_upload, transform=transform)
        lens = _load(Lens, self._c._request("POST", self._c._project("lenses"), body=merged))
        self._c._forget_lenses("identifier", lens.identifier)
        return lens

    def ensure(self, *, lenses: List[LensDefinition], options: RequestOptions | None = None) -> List[Lens]:
        """Create each named lens, or change it to the definition sent, by identifier. Sending the
        same definition again returns the lens unchanged, from the client's lens cache once it has
        seen it, so applications can send their lenses every time they start. A definition without
        ``active`` is served.

        Identical concurrent calls share one request; a changed definition replaces the cached one
        for that identifier. More than ``ENSURE_LENSES_MAX_PER_REQUEST`` new definitions are sent in
        consecutive requests, in order; with an ``idempotency_key``, request ``n`` of those carries
        ``<key>:chunk-<n>``, so the key can be at most 240 characters.
        """
        merged = _merge("lenses.ensure", lenses=lenses)
        definitions = merged.get("lenses")
        if not isinstance(definitions, list) or not definitions or any(
                not isinstance(lens, Mapping) or not lens.get("identifier") for lens in definitions):
            raise _invalid("At least one lens with an identifier is required")

        def cache_key(lens: Mapping[str, Any]) -> str:
            # Absent ``active`` is the API's default, true.
            return json.dumps({**{k: lens.get(k) for k in
                                  ("identifier", "name", "description", "type", "renderOnUpload", "transform")},
                               "active": lens.get("active", True)}, sort_keys=True, separators=(",", ":"))
        keys = [cache_key(lens) for lens in definitions]
        # Serialize ensure calls so identical concurrent definitions use one request.
        with self._c._lens_lock:
            missing = {k: lens for k, lens in zip(keys, definitions) if k not in self._c._lenses}
            pending = list(missing.items())
            resolved = dict(self._c._lenses)
            # A key belongs to one request: when the lenses take several, request n carries
            # ``<key>:chunk-<n>``.
            call_key = _call_options().get("idempotency_key")
            split = len(pending) > ENSURE_LENSES_MAX_PER_REQUEST
            if split and call_key is not None and len(call_key) > _MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH:
                raise _invalid(f"idempotency_key can have at most {_MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH} characters "
                               "for lenses sent in several requests")
            for start in range(0, len(pending), ENSURE_LENSES_MAX_PER_REQUEST):
                chunk = dict(pending[start:start + ENSURE_LENSES_MAX_PER_REQUEST])
                key = f"{call_key}:chunk-{start // ENSURE_LENSES_MAX_PER_REQUEST + 1}" \
                    if split and call_key is not None else call_key
                result = self._c._request("PUT", self._c._project("lenses"), body={"lenses": list(chunk.values())},
                                          idempotency_key=key)
                returned = result.get("lenses", []) if isinstance(result, dict) else []
                if len(returned) != len(chunk):
                    raise _error(error_codes.SDK_INVALID_RESPONSE, "Unexpected lens response")
                for key, lens in zip(chunk, returned):
                    if lens.get("identifier") != chunk[key]["identifier"]:
                        raise _error(error_codes.SDK_INVALID_RESPONSE, "Unexpected lens identifier")
                resolved.update(zip(chunk, returned))
                for key, lens in zip(chunk, returned):
                    self._c._forget_lenses("identifier", lens["identifier"])
                    self._c._lenses[key] = copy.deepcopy(lens)
            return [_load(Lens, resolved[key]) for key in keys]

    def retrieve(self, *, lens_id: str, options: RequestOptions | None = None) -> Lens:
        """Fetch one of the project's lenses by ID."""
        merged = _merge("lenses.retrieve", lens_id=lens_id)
        return _load(Lens, self._c._request("GET", self._path(merged.get("lensId"))))

    def update(self, *, lens_id: str, name: str = _UNSET,
               description: str | None = _UNSET, type: LensType = _UNSET, active: bool = _UNSET,
               render_on_upload: bool = _UNSET, transform: ImageTransformOptions | None = _UNSET, options: RequestOptions | None = None) -> Lens:
        """Change a lens's name, description, type, transform or whether the CDN serves it
        (``active``) or renders each image as soon as it is uploaded and allowed
        (``render_on_upload``); what you leave out stays as it is. ``description=None`` and ``transform=None``
        clear them. The CDN serves the new transform from then on."""
        merged = _merge("lenses.update", lens_id=lens_id, name=name, description=description, type=type,
                        active=active, render_on_upload=render_on_upload, transform=transform)
        lens = _load(Lens, self._c._request("PATCH", self._path(merged.get("lensId")),
                                           body={k: v for k, v in merged.items() if k != "lensId"}))
        self._c._forget_lenses("id", lens.id)
        return lens

    def delete(self, *, lens_id: str, options: RequestOptions | None = None) -> None:
        """Delete a lens. URLs that select it stop being served; files the CDN already delivered
        may stay in caches until they expire."""
        merged = _merge("lenses.delete", lens_id=lens_id)
        self._c._request("DELETE", self._path(merged.get("lensId")))
        self._c._forget_lenses("id", merged["lensId"])


@_resource("events")
class Events:
    """``client.events``: poll the project's event feed (the events webhooks deliver)."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def list(self, *, cursor: str = _UNSET, since: int = _UNSET,
             page_size: int = _UNSET, types: List[KnownEventType] = _UNSET, asset_id: str = _UNSET, options: RequestOptions | None = None) -> EventsPage:
        """Events created after ``cursor`` (a previous response's ``nextCursor``), oldest first.
        ``since`` (Unix milliseconds, 0 for all 90 days the feed keeps) starts from that time
        instead, returning its first page at once; continue with its ``nextCursor``. With neither it
        returns no events and a ``nextCursor`` for now. The API refuses ``cursor`` and ``since``
        together (``validation/invalid-request``). ``types`` and ``asset_id`` narrow the feed to some event types or one asset's
        events; a cursor belongs to the filters it was issued with, so pass the same ones with each
        ``cursor``."""
        merged = _merge("events.list", cursor=cursor, since=since, page_size=page_size, types=types, asset_id=asset_id)
        types_given = merged.pop("types", None)
        if types_given is not None:
            if isinstance(types_given, str) or not isinstance(types_given, (list, tuple)) \
                    or not all(isinstance(t, str) for t in types_given):
                raise _invalid("types must be a list of event types")
            # The API takes the types as one comma-separated value.
            if types_given:
                merged["types"] = ",".join(types_given)
        # The pages after a ``since`` page continue from their cursor alone.
        first = merged.get("cursor")
        return _page(EventsPage, lambda cursor: self._c._request(
            "GET", self._c._project("events"),
            query=_at_cursor({k: v for k, v in merged.items() if cursor == first or k != "since"}, cursor)),
            first)

    def iter_pages(self, *, cursor: str = _UNSET, since: int = _UNSET,
                   page_size: int = _UNSET, types: List[KnownEventType] = _UNSET,
                   asset_id: str = _UNSET, options: RequestOptions | None = None) -> Iterator[EventsPage]:
        """Yield pages from ``cursor``, or from the time ``since``, until one reports
        ``hasMore=False``. Persist the last page's ``nextCursor`` to resume later. With neither it
        yields one empty page whose ``nextCursor`` is now. Raises ``sdk/invalid-response``
        (``details.cursor``) instead of looping when a page with more to follow returns a cursor
        already sent."""
        _merge("events.eachPage", cursor=cursor, since=since, page_size=page_size, types=types, asset_id=asset_id)
        sent = {cursor} if isinstance(cursor, str) else set()
        page = self.list(cursor=cursor, since=since, page_size=page_size, types=types, asset_id=asset_id)
        while True:
            if page.has_more:
                _new_cursor(sent, page.next_cursor)
            yield page
            if not page.has_more:
                return
            page = self.list(cursor=page.next_cursor, page_size=page_size, types=types, asset_id=asset_id)

    def iter(self, *, cursor: str = _UNSET, since: int = _UNSET,
             page_size: int = _UNSET, types: List[KnownEventType] = _UNSET, asset_id: str = _UNSET, options: RequestOptions | None = None) -> Iterator[Event]:
        """Yield every event currently waiting after ``cursor`` or from ``since`` (see :meth:`iter_pages`)."""
        for page in self.iter_pages(cursor=cursor, since=since, page_size=page_size, types=types, asset_id=asset_id):
            yield from page.items

    def retrieve_asset(self, event: Event | WebhookEventPayload | Mapping[str, Any], *,
                       options: RequestOptions | None = None) -> Asset | None:
        """Retrieve the asset ``event`` is about, as it is now, such as for an event from
        :meth:`list` or a parsed webhook delivery; events carry only the asset's ID, in
        ``resource``. Returns ``None``, sending nothing, for an event that isn't about an asset, and
        raises ``asset/not-found`` once the asset is deleted. The asset's ``sequence`` orders it
        against events: an event with a higher ``resource.sequence`` happened after this state, one
        with an equal or lower one is reflected in it."""
        if isinstance(event, CalmLensObject):
            wire: Mapping[str, Any] = event.to_dict()
        elif isinstance(event, Mapping):
            wire = event
        else:
            raise _invalid("event must be an event, such as one from events.list or a webhook delivery")
        resource = wire.get("resource")
        if not isinstance(resource, Mapping) or resource.get("kind") != "asset":
            return None
        return self._c.assets.retrieve(asset_id=resource["id"], options=options)


@_resource("cdn")
class CDN:
    """``client.cdn``: build CDN URLs and download content."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def get_asset_url(self, *, project_id: str = _UNSET,
                      asset_id: str = _UNSET, external_id: str = _UNSET, resource: CdnResource = _UNSET,
                      lens: str = _UNSET, transform: CdnTransform = _UNSET,
                      viewer_claims: ViewerClaims = _UNSET, options: RequestOptions | None = None) -> str:
        """An asset's CDN URL, built without a request: the URL of ``resource`` (``rendered`` unless
        one is given) beneath the asset URL, with its lens or transform and the viewer claims,
        ready to fetch.

        Name the asset by exactly one of ``asset_id`` and ``external_id``; ``project_id`` defaults
        to the client's. Use it for public assets: private ones need :meth:`sign_asset_url`.
        ``preview``, and ``rendered`` when it is an image, optionally go through a named ``lens``, a
        ``transform``, or both (the lens runs first); the other resources take neither. Transform
        options beyond ``format`` and integer ``dpr`` (1, 2 or 3) require :meth:`sign_transform_url`.

        ``viewer_claims`` are assertions from your app about the viewer, such as
        ``{"ageConfirmed": True}``, which the CDN requires before it serves an age-restricted
        asset. CalmLens doesn't verify them: set
        ``ageConfirmed`` only where your app has already decided the viewer may see age-restricted
        content."""
        merged = _merge("cdn.getAssetUrl", project_id=project_id, asset_id=asset_id,
                        external_id=external_id, resource=resource, lens=lens, transform=transform,
                        viewer_claims=viewer_claims)
        return self._asset_url(merged)

    def _asset_url(self, options: Mapping[str, Any]) -> str:
        project = _id(options.get("projectId", self._c.project_id), "projectId")
        return _append_asset_location(f"{self._c.cdn_base_url}/assets/{project}/{_asset_segment(options)}", options)

    def sign_asset_url(self, *, project_id: str = _UNSET,
                       asset_id: str = _UNSET, external_id: str = _UNSET, expires_in: int = _UNSET,
                       resource: CdnResource = _UNSET, lens: str = _UNSET,
                       transform: CdnTransform = _UNSET, viewer_claims: ViewerClaims = _UNSET, options: RequestOptions | None = None) -> SignedAssetUrl:
        """Sign a private asset's URL with the client's API key, so browsers and apps can load it
        without an API key until it expires (``expires_in`` seconds, 1 to 86400, default 900).
        Makes no request. The CDN serves it while the key is active and may share the asset
        (``assets:share`` on its folder); revoking the key stops every URL it signed.

        The URL is signed for ``resource`` (``rendered`` unless one is given) and ends in it. Only a
        URL signed for ``original`` serves the exact uploaded file; any other serves every other resource beneath
        its grant. With a ``lens``, the grant serves only that lens's ``rendered`` and ``preview``
        files and its stream, with its overlays drawn: not the clean image, another lens or the original; a
        ``lens`` with any other ``resource`` raises ``sdk/invalid-argument``. ``transform`` is
        bound into the grant when set (matching :meth:`sign_transform_url`), while
        ``viewer_claims`` stay outside the grant and are appended like :meth:`get_asset_url` so
        viewers can vary without re-signing."""
        merged = _merge("cdn.signAssetUrl", project_id=project_id, asset_id=asset_id,
                        external_id=external_id, expires_in=expires_in, resource=resource,
                        lens=lens, transform=transform, viewer_claims=viewer_claims)
        expires = merged.get("expiresIn", DEFAULT_SIGNED_URL_EXPIRES_IN)
        if isinstance(expires, bool) or not isinstance(expires, (int, float)) or not math.isfinite(expires) \
                or not float(expires).is_integer() or expires < 1:
            raise _invalid("expires_in must be a whole number of seconds, 1 or more")
        _asset_segment(merged)
        resource = merged.get("resource", "rendered")
        raw_lens = merged.get("lens")
        grant_lens = None if raw_lens is None else _normalize_lens(raw_lens)
        if grant_lens is not None and resource not in ("rendered", "preview", "hls", "dash"):
            raise _invalid("A URL signed for a lens serves only its rendered or preview file, or its stream")
        # The location is appended to the signed URL: check it before signing.
        resource_path = _append_asset_location("", merged)
        resource_path_without_query = resource_path.split("?", 1)[0]
        has_transform = _has_transform(merged.get("transform"))
        selector = "/".join(resource_path_without_query.split("/")[2:]) if has_transform else ""
        project_id = merged.get("projectId", self._c.project_id)
        project = _id(project_id, "projectId")
        expires_at = _grant_expiry(self._c._wall_clock_ms() + int(expires) * 1000)
        asset = {"assetId": merged["assetId"]} if "assetId" in merged else {"externalId": merged["externalId"]}
        # The grant signs the project ID itself; the URL carries it encoded.
        scope = _asset_grant_scope(resource, grant_lens, selector,
                                   has_transform=has_transform)
        token = _sign_asset_grant(self._c.api_key, project_id, asset, scope, expires_at)
        url = f"{self._c.cdn_base_url}/assets/{project}/{token}{resource_path}"
        if _has_transform(merged.get("transform")):
            url = _sign_transformed_url(url, project_id, self._c.api_key)
        return _load(SignedAssetUrl, {"url": url, "expiresAt": expires_at})

    def sign_transform_url(self, *, project_id: str = _UNSET,
                           asset_id: str = _UNSET, external_id: str = _UNSET, resource: CdnResource = _UNSET,
                           lens: str = _UNSET, transform: CdnTransform = _UNSET,
                           viewer_claims: ViewerClaims = _UNSET, options: RequestOptions | None = None) -> str:
        """Signs a transform locally with your API key. You can change format and dpr (1, 2 or 3)
        without signing again. The signature works while the key is active. Sign on your server."""
        merged = _merge("cdn.signTransformUrl", project_id=project_id, asset_id=asset_id,
                        external_id=external_id, resource=resource, lens=lens, transform=transform,
                        viewer_claims=viewer_claims)
        return _sign_transformed_url(self._asset_url(merged), merged.get("projectId", self._c.project_id),
                                     self._c.api_key)

    def get_asset_info(self, url: str, *,
                       viewer_claims: ViewerClaims = _UNSET, options: RequestOptions | None = None) -> AssetInfo:
        """The display info of an asset URL, public or signed (its ``info`` resource): the asset's
        type, size, rendered file, preview and stream, and whether the viewer its claims describe
        can see it now (``availability``).

        The viewer claims are ``viewer_claims``, else those the URL carries. The request is sent
        without the API key, as a browser would send it. A refusal raises
        :class:`CalmLensAPIError` with the CDN's code, such as ``signed-url/expired`` or
        ``asset/not-available``."""
        merged = _merge("cdn.getAssetInfo", viewer_claims=viewer_claims)
        parts = urlsplit(url) if isinstance(url, str) else None
        if parts is None or parts.scheme not in ("http", "https") or not parts.netloc:
            raise _invalid("url must be an absolute http(s) asset URL")
        path, _, query = url.split("#", 1)[0].partition("?")
        claims = merged.get("viewerClaims")
        if claims is None and query:
            raw = parse_qs(query, keep_blank_values=True).get("viewerClaims")
            if raw:
                try:
                    claims = json.loads(raw[0])
                except ValueError as error:
                    raise _invalid("The asset URL's viewerClaims are not JSON") from error
        request = TransportRequest("GET", _asset_url_of(path) + "/info" + _viewer_claims_query(claims),
                                   {"User-Agent": self._c.user_agent, "X-CalmLens-Client": CLIENT_HEADER,
                                    "Accept": "application/json"})
        limit = self._c.max_response_bytes
        try:
            with self._c.transport(request, self._c.timeout) as response:
                status, headers = response.status, _response_headers(response)
                if _is_redirect(status, headers):
                    raise _redirect_error(status, headers)
                content = _read_body(response, headers, limit)
        except _TRANSPORT_ERRORS as error:
            raise _transport_error(error) from error
        if content is None:
            raise _too_large(status, headers, limit)
        if not 200 <= status < 300:
            raise self._c._api_error(status, headers, content)
        try:
            data = json.loads(content)
        except (ValueError, UnicodeDecodeError):
            data = None
        if not _is_asset_info(data):
            raise _error(error_codes.SDK_INVALID_RESPONSE, "The CDN returned no asset info", status=status,
                                headers=headers)
        return _load(AssetInfo, data)

    def serve(self, *, project_id: str = _UNSET, asset_id: str = _UNSET,
              external_id: str = _UNSET, resource: CdnResource = _UNSET, lens: str = _UNSET,
              transform: CdnTransform = _UNSET, viewer_claims: ViewerClaims = _UNSET,
              init: ServeInit = _UNSET, options: RequestOptions | None = None) -> CDNResponse:
        """Request an asset's resource (default ``rendered``) from the CDN with the client's API key.

        Returns a streaming :class:`CDNResponse`, including for non-2xx responses (check
        ``status``); close it, or use it as a context manager. Transport failures, timeouts, 429,
        500, 502, 503 and 504 are retried like API reads (``Retry-After`` replaces the backoff), and the
        last response is returned once retries run out. A redirect is not followed: it raises
        ``sdk/http-error``. The timeout is an inactivity limit, so large downloads are not cut off.
        """
        merged = _merge("cdn.serve", project_id=project_id, asset_id=asset_id, external_id=external_id,
                        resource=resource, lens=lens, transform=transform, viewer_claims=viewer_claims, init=init)
        settings = merged.get("init") or {}
        method = settings.get("method", "GET")
        if method not in ("GET", "HEAD"):
            raise _invalid("init.method must be GET or HEAD")
        extra = {k: _header_value(k, v) for k, v in (settings.get("headers") or {}).items() if k.lower() != "x-api-key"}
        url = self._asset_url({k: v for k, v in merged.items() if k != "init"})
        operation, call = _CALL.get()
        headers = self._c._headers({**extra, **call.get("headers", {})}, api=False)
        timeout = call.get("timeout", self._c.timeout)
        max_retries = call.get("max_retries", self._c.max_retries)
        deadline = _DEADLINE.get()
        attempt = 0
        while True:
            can_retry = attempt < max_retries
            # Like the API's requests: nothing starts after the call's deadline or runs past it, and
            # a retry that would wait until it isn't made.
            left = math.inf if deadline is None else deadline.remaining()
            if left <= 0:
                raise _call_deadline_passed()
            started = time.monotonic()
            try:
                response = CDNResponse(self._c.transport(TransportRequest(method, url, dict(headers)),
                                                         min(timeout, left)), method=method)
            except _TRANSPORT_ERRORS as error:
                failure = _transport_error(error)
                delay = _retry_delay(attempt) if can_retry else None
                if delay is not None and deadline is not None and delay >= deadline.remaining():
                    delay = None
                self._c._attempted(operation, method, url, attempt + 1, delay, None, None, started, failure.code,
                                   error=failure)
                if delay is None:
                    raise failure from error
                self._c._sleep(delay)
                attempt += 1
                continue
            request_id = response.headers.get("x-request-id")
            if _is_redirect(response.status, response.headers):
                response.close()
                redirect = _redirect_error(response.status, response.headers)
                self._c._attempted(operation, method, url, attempt + 1, None, response.status, request_id, started,
                                   redirect.code, response.headers, redirect)
                raise redirect
            delay = None
            if can_retry and not response.ok and response.status in _RETRY_STATUSES:
                retry_after = _parse_retry_after(response.headers.get("retry-after"))
                delay = retry_after if retry_after is not None else _retry_delay(attempt)
                if delay > _MAX_RETRY_AFTER_SECONDS or (deadline is not None and delay >= deadline.remaining()):
                    delay = None
            # A non-2xx response is returned, not raised, so the attempt carries no error code.
            self._c._attempted(operation, method, url, attempt + 1, delay, response.status, request_id, started,
                               headers=response.headers)
            if delay is None:
                return response
            response.close()
            self._c._sleep(delay)
            attempt += 1


@dataclass(frozen=True)
class ServedAssetInfo:
    """Pixel dimensions of the representation served by the CDN."""

    width: int
    height: int


_ASSET_INFO_DELIMITER = re.compile(r'"(?:[^"\\]|\\.)*"|[",]')
_ASSET_INFO_DIMENSION = re.compile(r"(width|height)=([0-9]{1,15})")


class CDNResponse:
    """A streamed CDN response. ``read()`` and iteration raise ``CalmLensConnectionError``
    (``sdk/transport-error`` or ``sdk/timeout``, with the native ``__cause__``) when the
    body cannot be read."""

    def __init__(self, response: TransportResponse, *, method: str = "GET"):
        self._response = response
        self.status: int = response.status
        #: Response headers with lower-case names.
        self.headers: dict[str, str] = _response_headers(response)
        length = self.headers.get("content-length", "")
        has_body = method != "HEAD" and self.status not in (204, 205, 304)
        self._remaining = (int(length) if has_body and not self.headers.get("transfer-encoding")
                           and length.isascii() and length.isdecimal() and len(length) <= 20 else None)

    def __repr__(self) -> str:
        return f"CDNResponse(status={self.status}, content_type={self.content_type!r})"

    @property
    def ok(self) -> bool:
        """True for 2xx responses."""
        return 200 <= self.status < 300

    @property
    def content_type(self) -> str | None:
        return self.headers.get("content-type")

    @property
    def request_id(self) -> str | None:
        return self.headers.get("x-request-id")

    def get_asset_info(self) -> ServedAssetInfo | None:
        """Read served image dimensions from the headers without consuming the body."""
        header = self.headers.get("x-calmlens-asset-info", "") + ","
        dimensions: dict[str, int] = {}
        start = 0
        for delimiter in _ASSET_INFO_DELIMITER.finditer(header):
            if delimiter[0] == '"':
                return None
            if delimiter[0] != ",":
                continue
            member = header[start:delimiter.start()].strip()
            start = delimiter.end()
            key = re.split(r"[=; \t]", member, maxsplit=1)[0]
            if key not in ("width", "height"):
                continue
            match = _ASSET_INFO_DIMENSION.fullmatch(member)
            if match is None or key in dimensions or int(match[2]) == 0:
                return None
            dimensions[key] = int(match[2])
        if "width" in dimensions and "height" in dimensions:
            return ServedAssetInfo(dimensions["width"], dimensions["height"])
        return None

    def read(self, amount: int | None = None) -> bytes:
        """Read the rest of the body, or at most ``amount`` bytes."""
        try:
            data = self._response.read() if amount is None else self._response.read(amount)
            if self._remaining is not None:
                self._remaining -= len(data)
                if self._remaining > 0 and (amount is None or amount < 0 or amount > 0 and not data):
                    raise http.client.IncompleteRead(data, self._remaining)
            return data
        except _TRANSPORT_ERRORS as error:
            self.close()
            raise _transport_error(error) from error

    def iter_bytes(self, chunk_size: int = 64 * 1024) -> Iterator[bytes]:
        """Yield the body in chunks without holding it all in memory."""
        while True:
            chunk = self.read(chunk_size)
            if not chunk:
                return
            yield chunk

    def __iter__(self) -> Iterator[bytes]:
        return self.iter_bytes()

    def close(self) -> None:
        self._response.close()

    def __enter__(self) -> CDNResponse:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()


@_resource("text")
class Text:
    """``client.text``: classify plain text."""

    def __init__(self, client: CalmLensServerClient):
        self._c = client

    def classify(self, *, text: str = _UNSET, name: str = _UNSET,
                 processing_options: ProcessingParams = _UNSET, visibility: Visibility = _UNSET,
                 metadata: MetadataInput | None = _UNSET, tags: List[str] = _UNSET, alt_text: str | None = _UNSET,
                 author_id: str = _UNSET, context: ModerationContextParams = _UNSET, external_id: str = _UNSET,
                 external_url: str = _UNSET, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET,
                 uploader_id: str = _UNSET, policy_id: str = _UNSET, overwrite: bool = _UNSET, return_existing: bool = _UNSET,
                 parent_id: str | None = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Classify UTF-8 text and wait for the decision. The asset's name defaults to its
        ``external_id``, else ``text``.
        ``author_id``, ``context``, ``uploader_id``, ``policy_id``, ``project_id``, ``overwrite``, ``return_existing``
        and ``parent_id`` work as in :meth:`Assets.create`; a bundle's sub-asset is queued, to be decided with its bundle."""
        merged = _merge("text.classify", text=text, name=name, processing_options=processing_options,
                        visibility=visibility, metadata=metadata, tags=tags, alt_text=alt_text, author_id=author_id,
                        context=context, external_id=external_id, external_url=external_url, folder_id=folder_id,
                        folder=folder, uploader_id=uploader_id, policy_id=policy_id, overwrite=overwrite,
                        return_existing=return_existing, parent_id=parent_id)
        value = merged.pop("text", None)
        if not isinstance(value, str):
            raise _invalid("text must be a string")
        if "name" not in merged:
            merged["name"] = merged.get("externalId") or "text"
        merged["content"] = {"plainText": value, "type": "text/plain"}
        return self._c.assets._classify(merged, _call_options().get("idempotency_key"))
