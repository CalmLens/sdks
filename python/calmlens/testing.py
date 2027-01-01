"""In-memory integration fake for tests. It does not classify content or apply transforms.

``MockCalmLensServerClient`` is the real :class:`~calmlens.CalmLensServerClient` with an in-memory
transport: every call goes through the real client's validation, encoding, response
handling, errors and retries, and the fake API answers with the real routes' status codes,
JSON error bodies and headers (``X-Request-Id``, ``Retry-After``, ``Idempotent-Replayed``).
Keep this module out of production code paths.

It also generates signed test inputs (``generate_test_text_code``, ``paint_test_image`` and
``generate_media_test_code``): content that CalmLens answers with the scenario it describes
instead of classifying it when the content is signed with the project's test input key. Submit a text code as the whole text and a test image
as the whole image.
"""
from __future__ import annotations

import base64
import builtins
import copy
import dataclasses
import hashlib
import hmac
import io
import json
import logging
import math
import re
import secrets
import threading
import time
import uuid
import zlib
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Literal, Optional, TypedDict, Union, cast
from urllib.parse import parse_qsl, quote, unquote, urlsplit

from . import error_codes
from ._asset_filters import ASSET_FILTER_FIELDS
from ._jurisdictions import JURISDICTIONS
from ._mock_classification import CATEGORIES, QUALIFIERS
from ._mock_text_links import text_links
from ._mock_url_asset_types import MOCK_URL_EXTENSION_TYPES
from ._file_types import is_file_type, largest_by_file_type, matches_file_type
from ._upload_mime_types import UPLOAD_MIME_DOCUMENTS
from ._mock_validation_messages import MOCK_VALIDATION_COERCED, MOCK_VALIDATION_MESSAGE_INDEX, MOCK_VALIDATION_MESSAGES
from .client import (AppInfo, RequestAttempt, TransportRequest, DEFAULT_CONNECT_TIMEOUT, DEFAULT_MAX_RESPONSE_BYTES, DEFAULT_PART_SIZE_BYTES,
                     DEFAULT_TIMEOUT, MAX_SIGNED_URL_EXPIRES_IN, USER_AGENT,
                     CalmLensServerClient, CDNResponse, _CDN_RESOURCE_PATHS,
                     _HEX_COLOUR, _TRANSFORM_INDEX_PART, _UNSET, _check_transform_options, _invalid, _invalid_upload_mime_type,
                     _transform_colour_key, _transform_drawing_issues,
                     _is_accepted_upload_mime_type, _json, _merge, _normalize_upload_mime_type,
                     _CLIENT_TOKEN_ACCEPT_MAX_LENGTH, _asset_grant_transform_hash, _parse_client_token_accept,
                     _sign_asset_grant, _sign_client_token,
                     _signed_transform_selector)
from ._signed_test_inputs import (MEDIA_TEST_SIGNALS, TEST_INPUT_PRESETS, TEST_INPUT_QUALIFIER_ERRORS, TEXT_TEST_SIGNALS,
                                  ClassificationTestSignal, TestInputSignal,
                                  PaintedTestImage, SignedTestAction, SignedTestDetectedFace,
                                  SignedTestDetectedPerson, SignedTestDetections, SignedTestFaceAge,
                                  SignedTestFaceAgePreset, SignedTestFaceAgeRange, SignedTestInput, SignedTestInstance,
                                  SignedTestRegion, SignedTestRegionalAction, SignedTestRegionalActionName,
                                  SignedTestReview, SignedTestReviewReason,
                                  generate_media_test_code, generate_test_text_code, paint_test_image,
                                  signal_test_input, allowed_test_input_qualifiers, generate_compact_test_code,
                                  COMPACT_TEST_CODE_ALIASES, COMPACT_TEST_CODE_LENGTH, TEST_LINKS)
from .errors import CalmLensError, _error
from .types import (IMAGE_TRANSFORM_COLOUR_KEYS, Asset, CdnResource, CdnTransform, Event, EventSeverity, EventType,
                    SignClientTokenAuthorOptions, SignClientTokenReadOptions, SignClientTokenUploadOptions,
                    SignedAssetUrl, SignedClientToken, ViewerClaims)

__all__ = ["MockCalmLensServerClient", "MOCK_PROJECT_ID", "MockRequest", "MockOptions", "MockAssetOutcome",
           "MockDecision", "MockPendingReviewReason", "MockRegionalStatus", "MockModerationContent", "MockModerationInput", "MockModerationTrigger", "MockModerate",
           "MockApiKeyGrant", "MockFailure", "StoredContent", "MOCK_API_KEY_ID",
           "InMemoryMockDatabaseStorage", "InMemoryMockImageStorage", "create_mock_api_key", "default_moderate",
           "mock_decision", "sign_client_token", "sign_asset_url",
           "ClassificationTestSignal", "TestInputSignal", "SignedTestInput", "SignedTestInstance", "SignedTestAction",
           "SignedTestRegionalAction", "SignedTestRegion", "SignedTestRegionalActionName",
           "SignedTestReview", "SignedTestReviewReason",
           "SignedTestDetections", "SignedTestDetectedPerson", "SignedTestDetectedFace", "SignedTestFaceAge",
           "SignedTestFaceAgePreset", "SignedTestFaceAgeRange", "TEST_INPUT_PRESETS",
           "TEST_INPUT_QUALIFIER_ERRORS", "allowed_test_input_qualifiers",
           "TEXT_TEST_SIGNALS", "MEDIA_TEST_SIGNALS", "generate_test_text_code",
           "generate_media_test_code", "signal_test_input", "paint_test_image", "PaintedTestImage",
           "generate_compact_test_code", "COMPACT_TEST_CODE_ALIASES", "COMPACT_TEST_CODE_LENGTH", "TEST_LINKS"]

_MOCK_OPTIONS = {"database_storage", "image_storage", "create_id", "now", "moderate", "complete_processing"}
_MOCK_OUTCOMES = ("pending", "failed", "allowed", "limited", "age-restricted", "blocked", "purged")

#: Where the mock's moderation leaves an upload: ``pending`` (still processing), ``failed``
#: (processing failed, retryable), or a decision with that moderation status (``purged`` also
#: removes the content).
MockAssetOutcome = Literal["pending", "failed", "allowed", "limited", "age-restricted", "blocked", "purged"]
#: Why the mock is moderating an asset: ``upload`` (``assets.create``, ``assets.classify``,
#: ``text.classify`` or a final multipart part), ``retry`` (``assets.retry``) or ``complete``
#: (``complete_processing`` without a decision of its own).
MockModerationTrigger = Literal["upload", "retry", "complete"]

#: The status a regional rule puts in force in its region, stricter than the decision.
MockRegionalStatus = Literal["limited", "age-restricted", "blocked", "purged"]

#: How strict each status is: a regional status applies only where it is stricter than the decision.
_STATUS_RANK = {"allowed": 0, "limited": 1, "age-restricted": 2, "blocked": 3, "purged": 4}

#: Why a decision waits for human review: ``sampled``, or ``uncertain`` about some categories.
MockPendingReviewReason = Literal["sampled", "uncertain"]

#: The policy action that gives each decided status.
_STATUS_ACTION = {"allowed": "allow", "limited": "limit", "age-restricted": "age-restrict", "blocked": "block",
                  "purged": "purge"}


def _score_to_likelihood(score: float) -> str:
    """The likelihood the API reports for a score."""
    if score >= 0.8:
        return "very-likely"
    if score >= 0.6:
        return "likely"
    if score >= 0.4:
        return "possible"
    if score >= 0.2:
        return "unlikely"
    return "very-unlikely"


def _is_score(score: object) -> bool:
    return isinstance(score, (int, float)) and not isinstance(score, bool) and math.isfinite(score) \
        and 0 <= score <= 1


class MockDecision:
    """A moderation decision for ``mock_options["moderate"]`` or ``complete_processing``, built
    with ``mock_decision(status)``: flag the categories it found, with their scores and
    qualifiers, mark the categories it couldn't assess, and leave it waiting for human review with
    :meth:`pending_review`. Each call checks its names and scores and raises
    ``sdk/invalid-argument`` for one CalmLens doesn't have."""

    def __init__(self, status: MockAssetOutcome):
        if status not in _MOCK_OUTCOMES:
            raise _invalid(f"status must be one of {', '.join(_MOCK_OUTCOMES)}")
        self.status: MockAssetOutcome = status
        self._flags: dict[str, tuple[float, list[tuple[str, float]]]] = {}
        self._not_evaluated: set[str] = set()
        self._regions: list[dict[str, Any]] = []
        self._pending_review: tuple[str, list[str]] | None = None
        self._ocr: dict[str, Any] | None = None
        self._link_detection: dict[str, Any] | None = None
        self._people: list[dict[str, Any]] | None = None
        self._faces: list[dict[str, Any]] | None = None

    def flag(self, category: str, score: float,
             qualifiers: Mapping[str, float] | Sequence[str] | None = None) -> MockDecision:
        """Record findings in ``category`` with its ``score`` (0 to 1) and, optionally, its
        qualifiers: scores by name, such as ``{"violence-threat": 0.9}``, or a list of names, such
        as ``["violence-threat"]``, each scored 1. The policy acts on a category at 0.5 and above,
        so ``automated.flaggedCategories`` lists it there unless the status is ``allowed``."""
        self._check_finding(category)
        if not _is_score(score):
            raise _invalid(f"{category}'s score must be from 0 to 1")
        if qualifiers is None:
            scored: list[tuple[str, float]] = []
        elif isinstance(qualifiers, Mapping):
            scored = list(qualifiers.items())
        elif isinstance(qualifiers, Sequence) and not isinstance(qualifiers, (str, bytes)):
            scored = [(qualifier, 1.0) for qualifier in qualifiers]
        else:
            raise _invalid("qualifiers must be a dict of scores by name or a list of names")
        known = QUALIFIERS[category]
        for qualifier, qualifier_score in scored:
            if not isinstance(qualifier, str) or qualifier not in known:
                # The same details as a test input's unknown qualifier.
                error = _invalid(f"Unknown {category} qualifier {qualifier!r}: choose from {', '.join(known)}")
                error.details.update({"category": category, "qualifier": qualifier,
                                      "reason": "unknown-qualifier", "allowed": list(known)})
                raise error
            if not _is_score(qualifier_score):
                raise _invalid(f"{qualifier}'s score must be from 0 to 1")
        if len({qualifier for qualifier, _ in scored}) != len(scored):
            raise _invalid("each qualifier can be given once")
        self._flags[category] = (score, scored)
        return self

    def not_evaluated(self, category: str) -> MockDecision:
        """Mark ``category`` as not assessed (``not-evaluated`` for reason ``not-supported``)."""
        self._check_finding(category)
        self._not_evaluated.add(category)
        return self

    def region(self, region: str, status: MockRegionalStatus, rule: str, category: str | None = None) -> MockDecision:
        """Add a regional outcome, as ``classification.moderation.regions`` reports it: in
        ``region`` (a jurisdiction such as ``DE`` or ``FR``), the mandatory ``rule`` puts
        ``status`` (``limited``, ``age-restricted``, ``blocked`` or ``purged``) in force, optionally
        for ``category``'s findings. Entries are reported in call order. The mock CDN applies them
        for the viewer's ``region`` claim. Raises ``sdk/invalid-argument`` for an unknown
        jurisdiction or ``global``, another status, an unknown category, and on a ``pending`` or
        ``failed`` decision."""
        if self.status in ("pending", "failed"):
            raise _invalid(f"a {self.status} decision has no regional outcomes")
        if region == "global" or region not in JURISDICTIONS:
            raise _invalid(f"region must be one of {', '.join(j for j in JURISDICTIONS if j != 'global')}")
        if status not in ("limited", "age-restricted", "blocked", "purged"):
            raise _invalid("status must be limited, age-restricted, blocked or purged")
        if not isinstance(rule, str) or not rule:
            raise _invalid("rule must be a non-empty string")
        if category is not None and category not in CATEGORIES:
            raise _invalid(f"{category} is not a CalmLens category")
        entry: dict[str, Any] = {"region": region, "status": status, "rule": rule}
        if category is not None:
            entry["category"] = category
        self._regions.append(entry)
        return self

    def pending_review(self, reason: MockPendingReviewReason, uncertain_categories: Sequence[str] = ()) -> MockDecision:
        """Leave the decision waiting for human review, as ``classification.moderation.pendingReview``
        reports: ``sampled``, or ``uncertain`` with the ``uncertain_categories`` that made it so. The
        queue's decision (``decide`` on the mock) clears it; ``assets.decide`` doesn't, as with the
        API. Raises ``sdk/invalid-argument`` on a ``pending`` or ``failed`` decision, for another
        reason, for a ``sampled`` review with uncertain categories and for an unknown category."""
        if self.status in ("pending", "failed"):
            raise _invalid(f"a {self.status} decision can't wait for review")
        if reason not in ("sampled", "uncertain"):
            raise _invalid("reason must be sampled or uncertain")
        categories = list(uncertain_categories)
        if reason == "sampled" and categories:
            raise _invalid("a sampled review has no uncertain categories")
        for category in categories:
            if category not in CATEGORIES:
                raise _invalid(f"{category} is not a CalmLens category")
        self._pending_review = (reason, categories)
        return self

    def with_ocr(self, text: str | None, text_regions: Sequence[Mapping[str, Any]] = ()) -> MockDecision:
        """The text OCR finds in an image, for an upload that turns OCR on: ``classification.ocr``
        reports ``text_regions`` (each ``{"box": {"left", "top", "width", "height"},
        "personalInformation"}``), and ``content.extractedText`` holds ``text`` when the upload
        keeps its content."""
        self._ocr = {"text": text, "textRegions": copy.deepcopy([dict(region) for region in text_regions])}
        return self

    def with_link_detection(self, qr_codes: Sequence[Mapping[str, Any]] = (),
                            links: Sequence[Mapping[str, Any]] = ()) -> MockDecision:
        """The QR codes (``{"value", "box"}``) and links (``{"url", "source"}``, ``source`` being
        ``text`` or ``qr-code``) link detection finds in an image or a text asset, reported as
        ``classification.linkDetection`` unless the upload turns link detection off. QR codes apply
        only to images: a text asset reports these links, in place of the ones the mock reads in its
        text as the API does, and no QR codes."""
        self._link_detection = {"qrCodes": copy.deepcopy([dict(code) for code in qr_codes]),
                                "links": copy.deepcopy([dict(link) for link in links])}
        return self

    def with_person_detection(self, people: Sequence[Mapping[str, Any]]) -> MockDecision:
        """The people that person detection finds in an image (each ``{"box": {"left", "top", "width",
        "height"}, "confidence"}``, as fractions from 0 to 1), reported as
        ``classification.personDetection`` when the upload turns person detection on. Without
        them, it finds nobody."""
        self._people = copy.deepcopy([dict(person) for person in people])
        return self

    def with_face_detection(self, faces: Sequence[Mapping[str, Any]]) -> MockDecision:
        """The faces that face detection finds in an image (each ``{"box", "confidence"}`` with an
        optional ``"ageRange": {"low", "high"}``), reported as ``classification.faceDetection``
        when the upload turns face detection on; ``ageRange`` only when the upload also asks for
        age estimation. Without them, it finds no faces."""
        self._faces = copy.deepcopy([dict(face) for face in faces])
        return self

    def _check_finding(self, category: str) -> None:
        if category not in CATEGORIES:
            raise _invalid(f"{category} is not a CalmLens category")
        if self.status in ("pending", "failed"):
            raise _invalid(f"a {self.status} decision has no findings")
        if category in self._flags or category in self._not_evaluated:
            raise _invalid(f"{category} is already in this decision")

    def report(self, requested_at: int = 0) -> dict[str, Any] | None:
        """The moderation fields a decided asset gets, as the API sends them: the ``automated``
        decision with every category (unflagged ones evaluated with score 0), the policy's actions
        and its ``flaggedCategories``, which the decision in force repeats, decided by
        ``automated``. ``requested_at`` is when a pending review joined the queue. ``None`` for
        ``pending`` and ``failed``."""
        status = self.status
        if status in ("pending", "failed"):
            return None

        def action(score: float) -> str:
            return _STATUS_ACTION[status] if status != "allowed" and score >= 0.5 else "allow"
        evaluated = [(category, self._flags[category][0] if category in self._flags else 0)
                     for category in CATEGORIES if category not in self._not_evaluated]
        categories: dict[str, Any] = {}
        for category in CATEGORIES:
            if category in self._not_evaluated:
                categories[category] = {"status": "not-evaluated", "reason": "not-supported"}
                continue
            value, qualifiers = self._flags.get(category, (0, []))
            categories[category] = {"status": "evaluated", "likelihood": _score_to_likelihood(value), "score": value}
            if qualifiers:
                categories[category]["qualifiers"] = {
                    qualifier: {"status": "evaluated", "someScore": some, "likelihood": _score_to_likelihood(some)}
                    for qualifier, some in qualifiers}
        flagged = [category for category, value in evaluated if action(value) != "allow"]
        return {"raw": {"categories": categories, "hashMatches": []},
            "decidedBy": "automated", "flaggedCategories": list(flagged), "masked": False, "review": None,
            "automated": {"decision": status, "categories": {category: {
                "score": value, "action": action(value),
                "source": {"kind": "default" if value >= 0.5 else "below-threshold"},
                # The mock keeps no policies: the category's setting is the decision's own action.
                "settings": {"action": _STATUS_ACTION[status], "allowances": [], "restrictions": []},
            } for category, value in evaluated},
                # The mock keeps no policies, so no policy is named.
                "explanationComplete": True, "policy": None, "source": "policy", "rule": None,
                "flaggedCategories": flagged},
            "pendingReview": None if self._pending_review is None else {
                "requestedAt": requested_at, "reason": self._pending_review[0],
                "uncertainCategories": list(self._pending_review[1])},
            # The mock analyses no audio or video, so a decision has no findings timeline.
            "regions": copy.deepcopy(self._regions), "timeline": None}



def mock_decision(status: MockAssetOutcome) -> MockDecision:
    """Start a moderation decision with this status; see :class:`MockDecision`."""
    return MockDecision(status)


@dataclass(frozen=True)
class MockModerationContent:
    """An asset's content as ``moderate`` receives it: the uploaded ``bytes`` (multipart parts
    joined in order; ``None`` without stored content, such as a website or removed content) and
    the ``text`` of a ``plaintext-document`` (``None`` otherwise)."""
    bytes: builtins.bytes | None
    text: str | None


@dataclass(frozen=True)
class MockModerationInput:
    """What ``mock_options["moderate"]`` receives for each asset the mock moderates."""
    #: A copy of the asset as stored, still processing.
    asset: Asset
    content: MockModerationContent
    trigger: MockModerationTrigger
    #: True when the API would queue the work rather than answer with the decision: queued
    #: uploads, uploads of audio, video, documents, websites and plain text over 4 MiB (always
    #: moderated in the background, even when the caller waits), retries and
    #: ``complete_processing``.
    queued: bool


#: Decides an asset the mock moderates: a status or a ``mock_decision(...)``.
MockModerate = Callable[[MockModerationInput], Union[MockAssetOutcome, MockDecision]]


def default_moderate(moderation: MockModerationInput) -> MockAssetOutcome:
    """The default ``moderate``: queued work stays ``pending`` until ``complete_processing``,
    which allows it, and everything else is ``allowed``."""
    return "pending" if moderation.queued and moderation.trigger != "complete" else "allowed"


def _to_decision(value: object) -> MockDecision:
    """A ``moderate`` answer or ``complete_processing`` decision as a checked ``MockDecision``."""
    if isinstance(value, MockDecision):
        return value
    if isinstance(value, str):
        return MockDecision(cast(MockAssetOutcome, value))
    raise _invalid("a decision must be a status or a mock_decision(...)")


#: Like the API: an upload has at most this many parts.
_MAX_UPLOAD_PARTS = 10_000
# Like the API, a reply's context uses the latest earlier posts within these limits, reading at most
# _CONTEXT_MAX_ITEM_CHARACTERS (Unicode code points) of each.
_CONTEXT_USED_ITEMS = 10
#: The longest description of the content.
_CONTEXT_MAX_DESCRIPTION = 1_000
_CONTEXT_USED_CHARACTERS = 8_000
_CONTEXT_MAX_ITEM_CHARACTERS = 2_000
_INT_QUERY = {"pageSize", "partNumber", "sizeInBytes", "totalSizeInBytes", "revision", "since", "waitTimeout"}
_BOOL_QUERY = {"wait", "isFinal", "parallelParts", "trashed", "includeTrashed", "permanent"}
#: How long an unfinished multipart upload takes parts. The mock reports it, but keeps uploads open.
_UPLOAD_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000
#: The asset fields an upload carries in its body: the API refuses them in the query string.
_UPLOAD_OPTION_KEYS = ("name", "processingOptions", "visibility", "metadata", "tags", "altText", "authorId",
                       "context", "externalId", "overwrite", "returnExisting", "parentId", "externalUrl",
                       "folderId", "folder", "uploaderId", "policyId")
_MIB = 1024 * 1024
#: Like the API (BUNDLE_OPEN_MS): how long a bundle stays open for sub-assets, in milliseconds.
_BUNDLE_OPEN_MS = 60 * 60 * 1000
#: Like the API (MAX_BUNDLE_SUB_ASSETS): the most sub-assets a bundle takes.
_MAX_BUNDLE_SUB_ASSETS = 20
#: Like the API (MAX_FOLDER_PATH_DEPTH): the most folder names in an upload's ``folder`` path.
_MAX_FOLDER_PATH_DEPTH = 10


def _classifies_in_background(asset: Mapping[str, Any]) -> bool:
    """Like the API: audio, video, documents, websites and plain text over 4 MiB are always
    moderated in the background, even when the caller waits."""
    return asset["type"] in ("audio", "video", "multimedia-document", "website") or (
        asset["type"] == "plaintext-document" and (asset["content"]["sizeInBytes"] or 0) > 4 * _MIB)


class MockApiKeyGrant(TypedDict):
    """A CDN download grant carried by a fake API key."""
    #: Granted actions, such as ``"assets:download"``.
    actions: list[str]
    #: Folder the grant covers; ``None`` covers the whole project.
    folder_id: Union[str, None]
    include_subfolders: bool


def sign_client_token(api_key: str, *, project_id: str, now: int, nonce: str | None = None,
                      read: bool | SignClientTokenReadOptions = _UNSET,
                      upload: SignClientTokenUploadOptions = _UNSET,
                      author: SignClientTokenAuthorOptions = _UNSET,
                      expires_in: int = _UNSET,
                      skip_human_check: bool = _UNSET,
                      update: bool = _UNSET,
                      delete: bool = _UNSET) -> SignedClientToken:
    """Sign a client token like ``client.client_tokens.sign``, with the same validation, at a
    fixed ``now`` (milliseconds since the epoch) with a fixed ``nonce``, so the token is the
    same every time, for comparing with known tokens in tests. ``project_id`` is the client's
    project; the other options are the same keyword arguments as ``client_tokens.sign``."""
    if isinstance(now, bool) or not isinstance(now, int):
        raise _invalid("now must be an int")
    if nonce is None:
        nonce = str(uuid.uuid4())
    elif not isinstance(nonce, str):
        raise _invalid("nonce must be a string")
    merged = _merge("clientTokens.sign", read=read, upload=upload, author=author, expires_in=expires_in,
                    skip_human_check=skip_human_check, update=update, delete=delete)
    return _sign_client_token(api_key, {**merged, "projectId": project_id}, now, nonce)


def sign_asset_url(api_key: str, *, project_id: str, now: int, cdn_base_url: str = "https://cdn.calmlens.com/v1",
                   asset_id: str = _UNSET, external_id: str = _UNSET, expires_in: int = _UNSET,
                   resource: CdnResource = _UNSET, lens: str = _UNSET, transform: CdnTransform = _UNSET,
                   viewer_claims: ViewerClaims = _UNSET) -> SignedAssetUrl:
    """Sign an asset URL like ``client.cdn.sign_asset_url``, with the same validation, at a fixed
    ``now`` (milliseconds since the epoch), so the URL is the same every time, for comparing with
    known URLs in tests. ``project_id`` is the client's project; the other options are the same
    keyword arguments as ``cdn.sign_asset_url``. It sends nothing."""
    if isinstance(now, bool) or not isinstance(now, int):
        raise _invalid("now must be an int")
    client = CalmLensServerClient(api_key=api_key, project_id=project_id, cdn_base_url=cdn_base_url)
    client._wall_clock_ms = lambda: now
    return client.cdn.sign_asset_url(asset_id=asset_id, external_id=external_id, expires_in=expires_in,
                                     resource=resource, lens=lens, transform=transform, viewer_claims=viewer_claims)


def create_mock_api_key(grants: list[MockApiKeyGrant] | None = None) -> str:
    """A fake API key carrying CDN download ``grants`` such as
    ``[{"actions": ["assets:download"], "folder_id": None, "include_subfolders": True}]``."""
    return "sk_test_" + base64.urlsafe_b64encode(_json(_wire_grants(grants or [])).encode()).decode().rstrip("=")


def _wire_grants(grants: list[MockApiKeyGrant]) -> list[dict[str, Any]]:
    return [{"actions": list(grant["actions"]), "folderId": grant["folder_id"],
             "includeSubfolders": grant["include_subfolders"]} for grant in grants]


class InMemoryMockDatabaseStorage:
    """Assets, folders, hash lists, hash list entries and events by ID, and authors by project and
    author ID; inspect or seed them between calls."""

    def __init__(self) -> None:
        #: Each record is the API's JSON (camelCase keys), as ``to_dict()`` returns it.
        self.assets: dict[str, dict[str, Any]] = {}
        self.folders: dict[str, dict[str, Any]] = {}
        self.hash_lists: dict[str, dict[str, Any]] = {}
        self.hash_list_entries: dict[str, dict[str, Any]] = {}
        #: Author records by project ID, then author ID. A record's ``createdAt`` is when it began
        #: (its ``firstSeenAt``); its strikes are counted from the uploads when it is read.
        self.authors: dict[str, dict[str, dict[str, Any]]] = {}
        self.events: list[dict[str, Any]] = []


class StoredContent(TypedDict):
    """Upload bytes of one asset: its MIME ``type`` and ``parts`` by part number."""
    type: str
    parts: dict[int, bytes]


class InMemoryMockImageStorage:
    """Stored upload bytes by asset ID: ``{"type": mime, "parts": {part_number: bytes}}``."""

    def __init__(self) -> None:
        self.content: dict[str, StoredContent] = {}


class _Response(io.BytesIO):
    def __init__(self, body: bytes, status: int = 200, headers: Mapping[str, str] | None = None):
        super().__init__(body)
        self.status = status
        self.headers = dict(headers or {})


class _Answer:
    """A fake API result with a success status other than the operation's usual one."""

    def __init__(self, status: int, body: Any):
        self.status, self.body = status, body


class _Failure(Exception):
    """An API error the fake answers with. A validation refusal made by ``_invalid_field`` keeps its
    ``issue`` (code, path, value sent and unknown key) until the operation answering it is known,
    when ``for_operation`` words it as the API does."""

    def __init__(self, code: str, message: str | None = None, status: int | None = None,
                 details: Mapping[str, Any] | None = None, issue: _Issue | None = None):
        super().__init__(code)
        self.code, self.message = code, message
        self.status = status or error_codes.STATUS_BY_CODE.get(code, 400)
        self.details = dict(details or {})
        self.issue = issue

    def for_operation(self, operation: str) -> _Failure:
        """This failure as the API words it for ``operation``: a validation refusal gets the issue
        message the API's schema gives; any other failure is returned as it is."""
        return self if self.issue is None else _invalid_field(*self.issue, operation=operation)


def _duplicate_external_id(holder: Mapping[str, Any]) -> _Failure:
    """``asset/duplicate-external-id``, naming the stored asset that holds the external ID in
    ``details["assetId"]``, like the API."""
    return _Failure(error_codes.ASSET_DUPLICATE_EXTERNAL_ID, details={"assetId": holder["id"]})


#: The project settings' author rules and signals by default (Author.ts, DEFAULT_AUTHOR_RULES and
#: DEFAULT_AUTHOR_SIGNAL_RULES).
_DEFAULT_AUTHOR_RULES: dict[str, Any] = {"enabled": False, "strikes": 3, "windowDays": 30, "status": "watched",
                                         "durationDays": 7}
_DEFAULT_AUTHOR_SIGNALS: dict[str, Any] = {
    "velocity": {"enabled": False, "uploads": 30, "windowMinutes": 10, "effect": "watch", "durationDays": 1},
    "repetition": {"enabled": True, "copies": 5, "windowHours": 24, "acrossAuthors": False, "effect": "watch",
                   "durationDays": 7}}


def _merge_patch(target: Any, patch: Any) -> Any:
    """``patch`` applied to ``target`` as a JSON Merge Patch (RFC 7396): objects merge member by
    member at every level, ``None`` removes a member and anything else replaces it."""
    if not isinstance(patch, dict):
        return copy.deepcopy(patch)
    merged = copy.deepcopy(target) if isinstance(target, dict) else {}
    for key, value in patch.items():
        if value is None:
            merged.pop(key, None)
        else:
            merged[key] = _merge_patch(merged.get(key), value)
    return merged


def _normalize_patched_project_settings(value: Any) -> Any:
    """Restore ``None`` on nested nullable fields after RFC 7396 ``_merge_patch``."""
    if not isinstance(value, dict):
        return value
    copy_value = dict(value)
    discussions = copy_value.get("discussions")
    if isinstance(discussions, dict):
        copy_value["discussions"] = {**discussions, "closeAfterDays": discussions.get("closeAfterDays")}
    theme = copy_value.get("theme")
    if isinstance(theme, dict):
        next_theme: dict[str, Any] = {
            **theme,
            "radius": theme.get("radius"),
            "fontFamily": theme.get("fontFamily"),
        }
        for scheme in _SITE_THEME_SCHEMES:
            if isinstance(theme.get(scheme), dict):
                next_theme[scheme] = {"primary": None, "surface": None, **theme[scheme]}
        copy_value["theme"] = next_theme
    return copy_value


def _not_restorable(reason: str) -> _Failure:
    """``asset/version-not-restorable``, with why in ``details["reason"]``, like the API."""
    return _Failure(error_codes.ASSET_VERSION_NOT_RESTORABLE, details={"reason": reason})


@dataclass(frozen=True)
class MockRequest:
    """A request received by ``MockCalmLensServerClient``.

    ``path`` is relative to ``base_url`` for API calls and to ``cdn_base_url`` for
    ``cdn.serve``, with each segment decoded, such as ``/projects/<id>/assets`` or
    ``/assets/<id>``. ``query`` holds the decoded query values (numbers and booleans decoded);
    ``body`` is the JSON body as Python objects (text uploads among them), ``{"options": ...,
    "file": bytes}`` for an upload form, the raw bytes of a later multipart part, or None.
    ``headers`` holds the headers sent by lowercase name, such as ``headers["idempotency-key"]``,
    with the API key redacted from ``repr``. ``status`` is the HTTP status the mock answered
    with, or None when the request failed without a response.
    """
    method: str
    url: str
    path: str
    # Recorded for every route, so the shapes vary: decoded JSON values or upload bytes.
    query: dict[str, Any] = field(default_factory=dict)
    body: Any = None
    headers: dict[str, str] = field(default_factory=dict, repr=False)
    status: int | None = None

    def get_header(self, name: str) -> str | None:
        """A header's value, whatever the case of its name, or ``None``."""
        return next((value for key, value in self.headers.items() if key.lower() == name.lower()), None)


@dataclass
class _PendingFailure:
    """A failure queued with ``fail_next_request`` or ``fail_requests``, failing ``remaining`` more
    requests (``math.inf`` for ``fail_requests``)."""
    failure: MockFailure
    operation: str | None
    details: dict[str, Any]
    retry_after: int | None
    remaining: float


def _decode_query(pairs: Iterable[tuple[str, str]]) -> dict[str, Any]:
    query: dict[str, Any] = {}
    for key, value in pairs:
        if key in _INT_QUERY and re.fullmatch(r"-?[0-9]+", value):
            query[key] = int(value)
        elif key in _BOOL_QUERY and value in ("true", "false"):
            query[key] = value == "true"
        else:
            query[key] = value
    return query


#: A ``sort`` field, as the API's ``sortQueryField`` reads it: an optional ``-`` and a field name.
_SORT_FIELD = re.compile(r"-?[A-Za-z][A-Za-z0-9.]*")


def _parse_sort(value: Any, fields: tuple[str, ...], most: int) -> list[dict[str, str]] | None:
    """A ``sort`` query value as the API parses it: comma-separated fields from ``fields``, each
    descending when prefixed with ``-``, none repeated and at most ``most``. ``None`` when the list
    sends none, so its default applies; anything else is ``validation/invalid-value`` at ``sort``."""
    if value is None:
        return None
    sort: list[dict[str, str]] = []
    for part in (item.strip() for item in str(value).split(",")):
        field = part.removeprefix("-")
        if not _SORT_FIELD.fullmatch(part) or field not in fields:
            raise _invalid_field(error_codes.VALIDATION_INVALID_VALUE, "sort", value)
        if any(rule["field"] == field for rule in sort):
            raise _invalid_field(error_codes.VALIDATION_INVALID_VALUE, "sort", value, field, variant="duplicate")
        sort.append({"field": field, "direction": "desc" if part.startswith("-") else "asc"})
    if len(sort) > most:
        raise _invalid_field(error_codes.VALIDATION_INVALID_VALUE, "sort", value, variant="too-many")
    return sort


def _mock_preset_settings() -> dict[str, Any]:
    """The settings of the mock's presets: every category with its default action (``allow`` for
    personal information and profanity, ``block`` otherwise) and no rules. The mock holds no
    built-in preset settings, and uploads are never decided by a policy."""
    return {"categorySettings": {
        category: {"action": "allow" if category in ("personal-information", "profanity") else "block",
                   "allowances": [], "restrictions": []} for category in CATEGORIES}}


def _check_policy_settings(settings: Any) -> None:
    """Refuse settings the API refuses: every category, each with an ``action`` and its
    ``allowances`` and ``restrictions`` lists and no other field, and no other category. The first
    problem is the ``validation/invalid-request`` issue."""
    if not isinstance(settings, dict):
        raise _invalid_field("validation/invalid-type", "settings", settings)
    categories = settings.get("categorySettings", _ABSENT)
    if not isinstance(categories, dict):
        raise _invalid_field("validation/invalid-type", "settings.categorySettings", categories)
    # Like the API, settings without ``ai-safety`` allow it.
    categories.setdefault("ai-safety", {"action": "allow", "allowances": [], "restrictions": []})
    for category in CATEGORIES:
        path = f"settings.categorySettings.{category}"
        value = categories.get(category, _ABSENT)
        if not isinstance(value, dict):
            raise _invalid_field("validation/invalid-type", path, value)
        action = value.get("action", _ABSENT)
        if action not in _STATUS_ACTION.values():
            raise _invalid_field("validation/invalid-value", f"{path}.action", action)
        for key in ("allowances", "restrictions"):
            rules = value.get(key, _ABSENT)
            if not isinstance(rules, list):
                raise _invalid_field("validation/invalid-type", f"{path}.{key}", rules)
        unknown = next((key for key in value if key not in ("action", "allowances", "restrictions", "review")), None)
        if unknown is not None:
            raise _invalid_field("validation/unknown-field", path, value, unknown)
    unknown = next((key for key in categories if key not in CATEGORIES), None)
    if unknown is not None:
        raise _invalid_field("validation/unknown-field", "settings.categorySettings", categories, unknown)


def _split_top_level(text: str, separator: str) -> list[str]:
    """Split on ``separator`` outside quotes and parentheses."""
    parts: list[str] = []
    depth, quote, current = 0, "", ""
    for char in text:
        if quote:
            if char == quote:
                quote = ""
        elif char in "\"'":
            quote = char
        elif char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
        elif char == separator and depth == 0:
            parts.append(current)
            current = ""
            continue
        current += char
    parts.append(current)
    return parts


def _unwrap_group(text: str) -> str | None:
    """The expression inside ``( … )`` when the parentheses enclose all of ``text``."""
    if not (text.startswith("(") and text.endswith(")")):
        return None
    depth, quote = 0, ""
    for index, char in enumerate(text):
        if quote:
            if char == quote:
                quote = ""
        elif char in "\"'":
            quote = char
        elif char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
            if depth == 0:
                return text[1:-1] if index == len(text) - 1 else None
    return None


class _InvalidFilter(Exception):
    """A filter the API refuses with ``filter/invalid``."""


def _wildcard(pattern: str) -> re.Pattern[str]:
    """``*`` matches any run of characters, ignoring case; every other character matches itself."""
    return re.compile("".join(".*" if part == "*" else re.escape(part) for part in re.split(r"(\*)", pattern)),
                      re.S | re.I)


def _rsql(expression: str) -> Callable[[Mapping[str, Any]], bool]:
    """An asset list filter like the API's: ``;`` (and), which binds tighter than ``,`` (or),
    ``( … )`` groups and quoted values, naming only the fields in ``ASSET_FILTER_FIELDS``, each with
    its own operators. A number field's value must be a number, and ``null`` is a
    missing value only on a nullable field. ``*`` in an ``==`` or ``!=`` value matches any run of
    characters, ignoring case; without it ``==`` is exact. As in SQL, a comparison never matches a
    missing value. Anything else raises ``_InvalidFilter``."""

    def comparison(text: str) -> Callable[[Mapping[str, Any]], bool]:
        found = re.fullmatch(r"\s*([\w.]+)\s*(==|!=|<=|>=|<|>|=[a-z]*=)\s*(.*?)\s*", text, re.S)
        if not found:
            raise _InvalidFilter(text)
        name, operator, raw = found.groups()
        if name not in ASSET_FILTER_FIELDS or operator not in ASSET_FILTER_FIELDS[name][2]:
            raise _InvalidFilter(text)
        kind, nullable, _ = ASSET_FILTER_FIELDS[name]
        listed = operator in ("=in=", "=out=")
        if listed:
            if not (raw.startswith("(") and raw.endswith(")")):
                raise _InvalidFilter(text)
            raws = _split_top_level(raw[1:-1], ",")
        else:
            raws = [raw]

        def read(value: str) -> Any:
            value = value.strip()
            if value[:1] in "\"'":
                if len(value) < 2 or value[-1] != value[0]:
                    raise _InvalidFilter(text)
                value = re.sub(r"\\(.)", r"\1", value[1:-1], flags=re.S)
            elif not value or re.search(r"[\s\"'();,=!~<>]", value):
                raise _InvalidFilter(text)
            if value == "null" and nullable:
                return None
            if kind == "number":
                try:
                    number = float(value)
                except ValueError:
                    raise _InvalidFilter(text) from None
                if not math.isfinite(number):
                    raise _InvalidFilter(text)
                return number
            return value

        values = [read(value) for value in raws]
        first = values[0]
        pattern = _wildcard(first) if not listed and isinstance(first, str) and "*" in first else None

        def same(actual: Any, value: Any) -> bool:
            if isinstance(actual, list):
                return value in actual
            if isinstance(actual, bool) or isinstance(value, bool):
                return False
            return bool(actual == value)

        def matches(asset: Mapping[str, Any]) -> bool:
            actual: Any = asset
            for key in name.split("."):
                actual = actual.get(key) if isinstance(actual, Mapping) else None
            if kind == "list":
                # A list holds any of the values (=in=) or none of them (=out=); a missing list
                # holds none.
                held = any(value in (actual or []) for value in values)
                return held == (operator == "=in=")
            if pattern is not None:
                texts = [item for item in actual if isinstance(item, str)] if isinstance(actual, list) else [actual]
                if not texts or not all(isinstance(item, str) for item in texts):
                    return False
                return any(pattern.fullmatch(item) for item in texts) == (operator == "==")
            if operator == "==":
                return actual is None if first is None else actual is not None and same(actual, first)
            if actual is None:
                return False
            if operator == "!=":
                return first is None or not same(actual, first)
            if operator == "=in=":
                return any(value is not None and same(actual, value) for value in values)
            if operator == "=out=":
                return all(value is not None and not same(actual, value) for value in values)
            if first is None or isinstance(actual, (list, bool)):
                return False
            if kind == "number":
                if not isinstance(actual, (int, float)):
                    return False
                order = (float(actual) > float(first)) - (float(actual) < float(first))
            else:
                order = (str(actual) > str(first)) - (str(actual) < str(first))
            return {">": order > 0, ">=": order >= 0, "<": order < 0, "<=": order <= 0}[operator]
        return matches

    def parse(text: str) -> Callable[[Mapping[str, Any]], bool]:
        alternatives: list[list[Callable[[Mapping[str, Any]], bool]]] = []
        for alternative in _split_top_level(text, ","):
            terms = []
            for term in _split_top_level(alternative, ";"):
                term = term.strip()
                if not term:
                    raise _InvalidFilter(expression)
                group = _unwrap_group(term)
                terms.append(comparison(term) if group is None else parse(group))
            alternatives.append(terms)
        return lambda asset: any(all(test(asset) for test in terms) for terms in alternatives)

    return parse(expression)


_MAX_SEARCH_TOKENS = 8


def _keyword_score(values: Mapping[str, str], query: str) -> int:
    """The API's keyword score for the whole lowercased query."""
    identifier, external_id, name = values["id"], values["externalId"], values["name"]
    if identifier == query:
        return 1000
    if external_id == query:
        return 950
    if name == query:
        return 900
    if identifier.startswith(query):
        return 800
    if external_id.startswith(query):
        return 750
    if name.startswith(query):
        return 700
    if _starts_word(name, query):
        return 600
    if _starts_word(values["tags"], query):
        return 500
    if _starts_word(values["autoTags"], query):
        return 450
    return 100


#: The fields a token matches only at the start of a word, like the API's (AssetSearch.ts).
_WORD_FIELDS = frozenset(("name", "tags", "autoTags", "altText"))


def _starts_word(value: str, token: str) -> bool:
    """Whether ``token`` starts a word of ``value``: at its start, or after a space, ``-``, ``_``,
    ``.``, ``/`` or ``"``."""
    index = value.find(token)
    while index >= 0:
        if index == 0 or value[index - 1] in ' -_./"':
            return True
        index = value.find(token, index + 1)
    return False


def _matches_field(field: str, value: str, token: str) -> bool:
    """Whether ``token`` matches the field: at the start of a word of a word field, anywhere in others."""
    return _starts_word(value, token) if field in _WORD_FIELDS else token in value


def _monotonic_clock() -> Callable[[], int]:
    """The system clock in epoch milliseconds, moved on by at least 1 ms per reading."""
    last = 0
    lock = threading.Lock()

    def now() -> int:
        nonlocal last
        with lock:
            last = max(int(time.time() * 1000), last + 1)
            return last
    return now


class MockOptions(TypedDict, total=False):
    """``mock_options`` for :class:`MockCalmLensServerClient`."""
    database_storage: InMemoryMockDatabaseStorage
    image_storage: InMemoryMockImageStorage
    #: Returns a new ID for an object of the kind its prefix names: ``asset``, ``fldr``, ``hl``,
    #: ``hle``, ``lens``, ``evt`` or ``rev``. The default is like the API's: the prefix, ``_`` and
    #: 20 random base62 characters, such as ``asset_e5Gm2Rk8XqT3wLp9VbN4``.
    create_id: Callable[[str], str]
    #: Returns the current time in milliseconds since the Unix epoch. The default is the
    #: system clock, moved on by at least a millisecond per reading, so assets created in a row
    #: have increasing ``createdAt`` values and orderings by ``createdAt`` don't depend on IDs.
    #: A clock you pass is used as is.
    now: Callable[[], int]
    #: Decides each asset the mock moderates, given a :class:`MockModerationInput`: return a
    #: status or a ``mock_decision(...)``. Called when an upload completes (trigger ``upload``),
    #: on ``assets.retry`` (``retry``) and ``complete_processing`` without a decision
    #: (``complete``). Defaults to :func:`default_moderate`: queued work stays ``pending`` and
    #: everything else is ``allowed``.
    moderate: MockModerate
    #: Finish processing queued work before answering each request: every uploaded asset still
    #: ``processing`` is decided as :meth:`MockCalmLensServerClient.complete_processing` would
    #: decide it without a decision. The upload itself still answers ``processing``; the next
    #: request sees its decision. Off by default.
    complete_processing: bool


#: The ThumbHash the mock gives every processed asset's preview, standing in for one computed from
#: its pixels. The ``placeholder`` resource serves it as a PNG, like the CDN.
_MOCK_THUMBHASH = "1QcSHQRnh493V4dIh4eXh1h4kJUI"
_MAX_SEARCH_LIMIT = 20
_MAX_SEARCH_QUERY_LENGTH = 200
_REVIEW_DECISIONS = ("allowed", "limited", "age-restricted", "blocked", "purged")
_DECISION_REASONS = ("fake", "off-topic", "duplicate", "misleading", "legal", "other")
_MAX_DECISION_NOTE_LENGTH = 1499
#: The ID of every mock API key, as the ``id`` of the ``actor`` and ``decidedBy`` its requests
#: record, where CalmLens gives your key's own ID.
MOCK_API_KEY_ID = "key_mock0000000000000000"
#: The name of every mock API key, as the ``name`` of the history entries its requests record.
#: The reviewer name ``asset.review-completed`` and decision events give for a decision through
#: the API; history entries name no API key.
_API_KEY_REVIEWER_NAME = "An API key"
#: The actor of events the mock's API key causes.
_MOCK_API_KEY_ACTOR: dict[str, Any] = {"type": "api-key", "id": MOCK_API_KEY_ID}
#: Hashes with a lower PDQ quality never match, and an asset records at most this many matches.
_HASH_MATCH_MIN_QUALITY = 50
_MAX_RECORDED_HASH_MATCHES = 10
#: Hashes this many bits apart or fewer match; a block list blocks only matches this close and
#: flags looser ones.
_HASH_MATCH_MAX_DISTANCE = 31
_HASH_BLOCK_MAX_DISTANCE = 16
#: The actor of a reviewer's decision through the ``decide`` test hook.
_MOCK_REVIEWER_ACTOR: dict[str, Any] = {"type": "user", "id": None}
#: The actor of the events the pipeline's automated decisions cause.
_AUTOMATED_ACTOR: dict[str, Any] = {"type": "automated", "id": None}
#: The actors of history entries: automated moderation, the mock's API key and the ``decide`` hook's reviewer.
_AUTOMATED_HISTORY_ACTOR: dict[str, Any] = {"type": "automated", "id": None, "name": None}
_MOCK_API_KEY_HISTORY_ACTOR: dict[str, Any] = {"type": "api-key", "id": MOCK_API_KEY_ID, "name": None}
_MOCK_REVIEWER_HISTORY_ACTOR: dict[str, Any] = {"type": "user", "id": None, "name": None}
#: The most entries an asset's history keeps.
_MAX_HISTORY_ENTRIES = 500
#: An event type's shape (``resource.action``), as the mock checks ``types`` without the catalog.
_EVENT_TYPE_PATTERN = re.compile(r"[a-z][a-z-]*\.[a-z][a-z-]*")
#: Every API cursor list returns this many items unless ``pageSize`` says otherwise.
_DEFAULT_PAGE_SIZE = 50
_MAX_PAGE_SIZE = 100
#: Like the API: 1 to 255 printable ASCII characters, once HTTP has trimmed the header value.
_IDEMPOTENCY_KEY = re.compile(r"[\x21-\x7e](?:[\x20-\x7e]{0,253}[\x21-\x7e])?")
#: A PDQ hash, as the API accepts it once trimmed and lowercased.
_PDQ_HASH = re.compile(r"[0-9a-f]{64}")
_HASH_LIST_ACTIONS = ("flag", "block")
#: The statuses an author can have (Author.ts, AUTHOR_STATUSES).
_AUTHOR_STATUSES = ("active", "watched", "suspended", "banned")
#: The fields an author update takes (AUTHOR_UPDATE_BODY_SCHEMA, a strict schema).
_AUTHOR_UPDATE_KEYS = ("status", "statusUntil", "reason", "revision")
#: The fields ``PATCH /assets/:assetId`` takes (PATCH_ASSET_BODY_SCHEMA, which is strict).
_ASSET_UPDATE_KEYS = ("name", "externalId", "externalUrl", "metadata", "tags", "autoTags", "altText", "visibility")
#: The longest reason an author update takes, once trimmed (AUTHOR_STATUS_REASON_MAX_LENGTH).
_AUTHOR_REASON_MAX_LENGTH = 500
_SITE_ORIGINS_MAX = 20
#: An origin as the API accepts it once trimmed and lowercased: a scheme and host, with no path. An
#: ``http(s)`` host may name a port, and ``localhost`` or ``127.0.0.1`` any port (``:*``); an app's
#: ``capacitor``, ``ionic`` or ``tauri`` scheme names a host only.
_SITE_ORIGIN = re.compile(
    r"https?://(?:[a-z0-9.-]+(?::[0-9]{1,5})?|(?:localhost|127\.0\.0\.1):\*)|(?:capacitor|ionic|tauri)://[a-z0-9.-]+")
#: How a project checks visitors are people (HumanCheck.ts); ``invisible`` when a new project leaves it out.
_HUMAN_CHECK_MODES = ("off", "invisible", "always")
_STREAM_MAX_RESOLUTIONS = ("1080p", "1440p", "2160p")
#: The most custom domains a project can have (CustomDomain.ts, CUSTOM_DOMAINS_MAX_PER_PROJECT).
_CUSTOM_DOMAINS_MAX_PER_PROJECT = 10
_DOMAIN_CREATE_KEYS = ("hostname", "cloudinaryPaths", "sharedPages")
_DOMAIN_UPDATE_KEYS = ("cloudinaryPaths", "sharedPages")
#: A custom domain's hostname once trimmed and lowercased: a subdomain, ending in an alphabetic
#: top-level domain (CustomDomain.ts), of up to 253 characters.
_DOMAIN_HOSTNAME = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}")
_DOMAIN_HOSTNAME_MAX_LENGTH = 253
#: What every domain's CNAME record points to (CustomDomains.ts, customDomainCnameTarget).
_DOMAIN_CNAME_TARGET = "domains.calmlens.com"
#: A shared page's limits (SharedPage.ts), and the fields its requests take.
_SHARED_PAGES_MAX_PER_PROJECT = 1000
_SHARED_PAGE_MAX_SECTIONS = 12
_SHARED_PAGE_SECTION_MAX_ASSETS = 100
_SHARED_PAGE_MAX_ALLOWED_EMAILS = 500
_SHARED_PAGE_DEFAULT_LIFETIME_MS = 7 * 24 * 60 * 60_000
_SHARED_PAGE_MAX_DOWNLOAD_LIMIT = 1_000_000
_SHARED_PAGE_KEYS = ("sections", "collect", "title", "message", "slug", "coverAssetId", "allowDownload",
                     "maxDownloads", "notifyCreator", "excludeAiSafetyFlagged", "allowedEmails",
                     "allowAccessRequests", "password", "expiresAt")
_SHARED_PAGE_SECTION_KEYS = ("title", "folderId", "includeSubfolders", "assetIds")
#: A page's readable address: words joined by hyphens, never one that could be a page's random
#: address or a path its host uses for something else.
_SHARED_PAGE_SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
_SHARED_PAGE_TOKEN = re.compile(r"[0-9A-Za-z]{22}")
_SHARED_PAGE_RESERVED_SLUGS = ("share-assets", "favicon", "robots", "sitemap", "well-known")
#: Who may open a page: an address, or ``@example.com`` for everyone at a domain.
_SHARED_PAGE_ALLOWED_EMAIL = re.compile(
    r'(?:[^\s@,;<>"]+)?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}')
_DISCUSSION_PREMODERATIONS = ("off", "new-authors", "all")
_DISCUSSION_SORTS = ("newest", "oldest", "top")
_POST_STATUSES = ("published", "limited", "pending", "removed", "deleted")
_DISCUSSION_SETTING_BOOLEANS = ("enabled", "reactions", "replyEmails", "avatarUploads", "attachments", "branding")
#: A theme palette's colours, one palette per colour scheme (SiteTheme.ts, SITE_THEME_PALETTE_SCHEMA).
_SITE_THEME_COLORS = ("primary", "surface")
_SITE_THEME_SCHEMES = ("light", "dark")
#: A new project's discussions settings (Discussions.ts, DEFAULT_DISCUSSION_SETTINGS).
_DEFAULT_DISCUSSION_SETTINGS: dict[str, Any] = {
    "enabled": True, "signIn": {"sso": True, "email": True}, "premoderation": "off", "newAuthorPosts": 3,
    "sort": "newest", "reactions": True, "replyEmails": True, "avatarUploads": True, "attachments": False,
    "closeAfterDays": None, "branding": True}
#: A new project's theme (SiteTheme.ts, DEFAULT_SITE_THEME).
_DEFAULT_SITE_THEME: dict[str, Any] = {"colorScheme": "auto", "light": {"primary": None, "surface": None},
                                       "dark": {"primary": None, "surface": None}, "radius": None,
                                       "fontFamily": None}
#: The longest project origin, page URL, thread title and key, source ID, author name and post
#: body the API takes (ProjectPlatformSettings.ts, Discussions.ts), and the most lines an import takes.
_SITE_ORIGIN_MAX_LENGTH = 253
_HTTP_URL_MAX_LENGTH = 2048
_THREAD_TITLE_MAX_LENGTH = 300
_THREAD_KEY_MAX_LENGTH = 256
_AUTHOR_ID_MAX_LENGTH = 256
_PRIVATE_THREAD_MAX_MEMBERS = 100
_THREAD_VISIBILITIES = ("public", "private")
_IMPORT_ID_MAX_LENGTH = 256
_AUTHOR_NAME_MAX_LENGTH = 64
_POST_BODY_MAX_LENGTH = 5_000
_POST_ATTACHMENTS_MAX = 4
_DISCUSSION_IMPORT_MAX_LINES = 1_000
# The earliest time an imported post may have, 1990 (DISCUSSION_IMPORT_EARLIEST_CREATED_AT), and how far
# ahead of the clock it may be (DISCUSSION_IMPORT_CLOCK_SKEW_MS).
_DISCUSSION_IMPORT_EARLIEST_CREATED_AT = 631_152_000_000
_DISCUSSION_IMPORT_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000
_HEX_COLOR = re.compile(r"#[0-9a-fA-F]{6}")
_EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")
_THREAD_ID = re.compile(r"thr_[0-9A-Za-z]{20}")
#: Content a browser could run as a document, which the CDN serves as a download.
_ACTIVE_CONTENT_TYPES = {"image/svg+xml", "application/xhtml+xml", "text/html", "application/xml", "text/xml"}

#: The project ID a :class:`MockCalmLensServerClient` uses without ``project_id``.
MOCK_PROJECT_ID = "project-1"

#: What :meth:`MockCalmLensServerClient.fail_next_request` makes a request fail with:
#: ``transport-error`` (``sdk/transport-error``), ``timeout`` (``sdk/timeout``), an API error code
#: such as ``usage/free-uploads-exhausted`` (that error with its HTTP status) or an exception to raise.
MockFailure = Union[str, BaseException]

#: The client methods ``fail_next_request`` can target, as JavaScript-style method paths.
_OPERATIONS = frozenset({
    "assets.list", "assets.iterate", "assets.search", "assets.retrieve", "assets.retrieveByExternalId",
    "assets.waitForDecision", "assets.update",
    "assets.listChildren", "assets.iterateChildren", "assets.findSimilar", "assets.listTimeline", "assets.iterateTimeline", "assets.create",
    "assets.classify", "assets.uploadPart",
    "assets.move", "assets.classifyFeatures", "assets.retry", "assets.completeBundle", "assets.decide", "assets.requestReview",
    "assets.removeContent", "assets.delete", "assets.restore", "assets.listVersions", "assets.iterateVersions",
    "assets.rollback", "assets.batch", "text.classify", "cdn.serve", "cdn.getAssetInfo", "events.list",
    "events.pages", "events.retrieveAsset", "folders.list", "folders.iterate", "folders.retrieve", "folders.create", "folders.update",
    "folders.delete", "folders.move", "authors.list", "authors.retrieve", "authors.update", "authors.listSignals",
    "authors.delete", "authors.export", "authors.deleteAvatar", "authors.updateProfile", "authors.endSessions",
    "hashLists.list", "hashLists.iterate", "hashLists.retrieve", "hashLists.create",
    "hashLists.update", "hashLists.delete", "hashLists.listEntries", "hashLists.iterateEntries", "hashLists.addEntry",
    "hashLists.removeEntry", "discussions.import",
    "domains.list", "domains.iterate", "domains.create", "domains.retrieve", "domains.update", "domains.delete",
    "sharedPages.list", "sharedPages.iterate", "sharedPages.create", "sharedPages.retrieve", "sharedPages.update",
    "sharedPages.delete",
    "threads.list", "threads.iterate", "threads.retrieve", "threads.create",
    "threads.update", "threads.delete", "posts.list", "posts.iterate", "posts.retrieve", "posts.update", "posts.decide",
    "policies.list", "policies.iterate", "policies.retrieve", "policies.create",
    "policies.update", "policies.reset", "policies.upgrade", "policies.setAutomaticUpdates", "policies.delete",
    "policies.retrieveAssigned", "policies.assign", "lenses.list", "lenses.iterate", "lenses.create",
    "lenses.retrieve", "lenses.update", "lenses.delete", "lenses.ensure", "uploaders.list",
    "uploaders.iterate", "uploaders.retrieve", "uploaders.create", "uploaders.update", "uploaders.ensure",
    "uploaders.delete", "projects.retrieveSettings", "projects.replaceSettings", "projects.updateSettings",
    "projects.retrieveUsage",
    "metadataFields.list", "metadataFields.retrieve", "metadataFields.create", "metadataFields.update",
    "metadataFields.ensure", "metadataFields.delete"})


#: The built-in presets the mock knows, by display name.
_MOCK_PRESET_NAMES = {"general-community": "General", "children-platform": "Kids",
                      "education-support": "Learning and support", "wholesome-community": "Teen-safe",
                      "dating-app": "Dating"}


def _thumbhash_png(hash_base64: str) -> bytes:
    """The PNG the CDN renders from a ThumbHash for the ``placeholder`` resource
    (``packages/shared/src/PlaceholderHashDecode.ts``)."""
    data = base64.b64decode(hash_base64)

    def at(index: int) -> int:
        return data[index] if index < len(data) else 0
    header24 = at(0) | at(1) << 8 | at(2) << 16
    header16 = at(3) | at(4) << 8
    l_dc, p_dc, q_dc = (header24 & 63) / 63, (header24 >> 6 & 63) / 31.5 - 1, (header24 >> 12 & 63) / 31.5 - 1
    l_scale, has_alpha = (header24 >> 18 & 31) / 31, bool(header24 >> 23)
    p_scale, q_scale, landscape = (header16 >> 3 & 63) / 63, (header16 >> 9 & 63) / 63, bool(header16 >> 15)
    lx = max(3, (5 if has_alpha else 7) if landscape else header16 & 7)
    ly = max(3, header16 & 7 if landscape else (5 if has_alpha else 7))
    a_dc = (at(5) & 15) / 15 if has_alpha else 1.0
    a_scale = (at(5) >> 4) / 15
    ac_start = 6 if has_alpha else 5
    ac_index = 0

    def channel(nx: int, ny: int, scale: float) -> list[float]:
        nonlocal ac_index
        ac = []
        for cy in range(ny):
            cx = 0 if cy else 1
            while cx * ny < nx * (ny - cy):
                ac.append(((at(ac_start + (ac_index >> 1)) >> ((ac_index & 1) << 2) & 15) / 7.5 - 1) * scale)
                ac_index += 1
                cx += 1
        return ac
    l_ac, p_ac, q_ac = channel(lx, ly, l_scale), channel(3, 3, p_scale * 1.25), channel(3, 3, q_scale * 1.25)
    a_ac = channel(5, 5, a_scale) if has_alpha else []
    ratio = ((5 if has_alpha else 7) if landscape else at(3) & 7) / (at(3) & 7 if landscape else (5 if has_alpha else 7))
    width, height = round(32 if ratio > 1 else 32 * ratio), round(32 / ratio if ratio > 1 else 32)

    def terms(n: int) -> list[tuple[int, int]]:
        return [(cx, cy) for cy in range(n) for cx in range(0 if cy else 1, n - cy)]
    rows = []
    for y in range(height):
        row = bytearray([0])  # PNG filter: none
        fy = [math.cos(math.pi / height * (y + 0.5) * cy) for cy in range(max(ly, 5 if has_alpha else 3))]
        for x in range(width):
            fx = [math.cos(math.pi / width * (x + 0.5) * cx) for cx in range(max(lx, 5 if has_alpha else 3))]
            lum, p, q, a = l_dc, p_dc, q_dc, a_dc
            j = 0
            for cy in range(ly):
                cx = 0 if cy else 1
                while cx * ly < lx * (ly - cy):
                    lum += l_ac[j] * fx[cx] * fy[cy] * 2
                    cx, j = cx + 1, j + 1
            for j, (cx, cy) in enumerate(terms(3)):
                f = fx[cx] * fy[cy] * 2
                p, q = p + p_ac[j] * f, q + q_ac[j] * f
            if has_alpha:
                for j, (cx, cy) in enumerate(terms(5)):
                    a += a_ac[j] * fx[cx] * fy[cy] * 2
            b = lum - 2 / 3 * p
            r = (3 * lum - b + q) / 2
            row += bytes(int(max(0.0, 255 * min(1.0, v))) for v in (r, r - q, b, a))
        rows.append(bytes(row))

    def chunk(kind: bytes, body: bytes) -> bytes:
        return len(body).to_bytes(4, "big") + kind + body + zlib.crc32(kind + body).to_bytes(4, "big")
    header = width.to_bytes(4, "big") + height.to_bytes(4, "big") + bytes([8, 6, 0, 0, 0])
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"".join(rows)))
            + chunk(b"IEND", b""))


#: The page the mock serves at ``/embed``, standing in for the CDN's embed page.
_MOCK_EMBED_HTML = (b'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Embed</title></head>'
                    b'<body></body></html>')
#: Removing or withholding content removes its rendered file, adaptive stream, captions and
#: preview, as the API does.
_NO_RENDERING: dict[str, Any] = {"rendered": None, "hls": None, "captions": None, "preview": None}
#: The size of the waveform the API makes as an audio asset's preview.
_WAVEFORM_SIZE = {"width": 1200, "height": 300}
#: Audio and video formats browsers play as uploaded, so the API serves them as stored.
_BROWSER_SAFE_MEDIA_FORMATS = ("video/mp4", "audio/mpeg", "audio/aac", "audio/mp4", "audio/x-m4a", "audio/ogg")
#: Spreadsheets, which have no rendered file or preview.
_SPREADSHEET_MIME_TYPES = ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                           "application/vnd.ms-excel.sheet.macroenabled.12", "application/vnd.ms-excel",
                           "application/vnd.oasis.opendocument.spreadsheet")


def _mock_rendering(asset: Mapping[str, Any], processed: bool) -> dict[str, Any]:
    """The rendered file, adaptive stream (never one: the mock prepares none), captions (never any:
    the mock transcribes nothing) and preview the API reports for an asset with its content held."""
    return {**_mock_rendered_file(asset, processed), "hls": None, "captions": None}


def _mock_rendered_file(asset: Mapping[str, Any], processed: bool) -> dict[str, Any]:
    """The rendered file and preview the API reports for an asset with its content held. Once
    uploaded, an image renders as itself with a preview that has no ThumbHash yet, and a PDF and
    browser-safe audio and video render as uploaded. Once processed, a website renders as its
    screenshot; a document or presentation as a PDF, with its first page as the preview; video and
    audio as a browser-safe file (MP4 or M4A unless browsers play the upload), audio with a waveform
    preview and video with no poster; and every preview has its ThumbHash. Text, spreadsheets and
    other files have neither. The mock decodes nothing, so sizes are unknown, audio has no peaks, and
    audio and video never get an adaptive stream."""
    fmt = asset["content"].get("format")
    mime = _normalize_upload_mime_type(fmt or "")
    browser_safe = mime in _BROWSER_SAFE_MEDIA_FORMATS
    kind = asset["type"]
    unsized: dict[str, Any] = {"width": None, "height": None}

    def preview(size: Mapping[str, Any]) -> dict[str, Any]:
        return {**size, "thumbhash": _MOCK_THUMBHASH if processed else None,
                "averageColor": "#7f7f7f" if processed else None}
    renders_on_upload = (kind == "image" or mime == "application/pdf"
                         or (kind in ("video", "audio") and browser_safe))
    if not processed and not renders_on_upload:
        return dict(_NO_RENDERING)
    if kind == "image":
        return {"rendered": {"kind": "image", "format": fmt or "image/png", **unsized}, "preview": preview(unsized)}
    if kind == "website":
        return {"rendered": {"kind": "image", "format": "image/png", **unsized}, "preview": preview(unsized)}
    if kind == "multimedia-document":
        if mime in _SPREADSHEET_MIME_TYPES:
            return dict(_NO_RENDERING)
        return {"rendered": {"kind": "pdf", "format": "application/pdf", **unsized},
                "preview": preview(unsized) if processed else None}
    if kind == "video":
        return {"rendered": {"kind": "video", "format": fmt if browser_safe else "video/mp4", **unsized},
                "preview": None}
    if kind == "audio":
        rendered: dict[str, Any] = {"kind": "audio", "format": fmt if browser_safe else "audio/mp4", **unsized}
        if processed:
            rendered["peaks"] = []
        return {"rendered": rendered, "preview": preview(_WAVEFORM_SIZE) if processed else None}
    return dict(_NO_RENDERING)


def _is_asset(value: object) -> bool:
    """Whether a value in a response body is an asset: an object with an ID and its states."""
    return isinstance(value, dict) and isinstance(value.get("id"), str) \
        and all(key in value for key in ("projectId", "upload", "classification", "content"))


def _asset_name_fact(asset: Mapping[str, Any]) -> dict[str, Any]:
    """An asset's portal link, as event facts carry it."""
    return {"key": "asset-name", "value": asset["name"], "url": f"https://calmlens.com/go/asset/{asset['id']}"}


def _grants_of(api_key: str) -> list[dict[str, Any]]:
    try:
        raw = api_key.removeprefix("sk_test_")
        grants = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)))
        return grants if isinstance(grants, list) else []
    except (ValueError, TypeError):
        return []


#: An asset ID as the API's schema accepts it: ``asset_`` and 20 base62 characters.
_ASSET_ID_PATTERN = re.compile(r"asset_[0-9A-Za-z]{20}")

_BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"


def _new_id(prefix: str) -> str:
    """A new ID like the API's: ``prefix``, ``_`` and 20 base62 characters from a CSPRNG (bytes 248
    to 255 are drawn again, so every character is equally likely)."""
    body = ""
    while len(body) < 20:
        body += "".join(_BASE62[byte % 62] for byte in secrets.token_bytes(40) if byte < 248)
    return f"{prefix}_{body[:20]}"


def _upload_form(raw: bytes | None, content_type: str) -> tuple[str, bytes]:
    """A raw upload's ``multipart/form-data`` body read like the API: an ``options`` part, then a
    ``file`` part, then the closing boundary; anything else is refused. Returns the options part's
    text and the file's bytes."""
    media_type = content_type.split(";")[0].strip()
    if media_type.lower() != "multipart/form-data":
        raise _Failure(error_codes.REQUEST_UNSUPPORTED_CONTENT_TYPE,
                       "Send a raw upload as multipart/form-data: an options part, then a file part.", 415,
                       {"contentType": media_type or None})
    boundary = re.search(r';\s*boundary=(?:"([^"]+)"|([^;\s]+))', content_type, re.I)
    if boundary is None:
        raise _Failure(error_codes.UPLOAD_PAYLOAD_INVALID, "The multipart/form-data Content-Type needs a boundary")
    delimiter = b"\r\n--" + (boundary.group(1) or boundary.group(2)).encode()
    body = b"\r\n" + (raw or b"")
    parts: list[tuple[str | None, bytes]] = []
    at = body.find(delimiter)
    while at != -1:
        start = at + len(delimiter)
        if body[start:start + 2] == b"--":
            break
        header_end = body.find(b"\r\n\r\n", start)
        following = -1 if header_end == -1 else body.find(delimiter, header_end + 4)
        if following == -1:
            at = -1
            break
        headers = body[start:header_end].decode("utf-8", "replace")
        name = re.search(r'content-disposition:\s*form-data\s*;[^\r\n]*?\bname="([^"]*)"', headers, re.I)
        parts.append((name.group(1) if name else None, body[header_end + 4:following]))
        at = following
    if at == -1:
        raise _Failure(error_codes.UPLOAD_PAYLOAD_INVALID, "The upload body ended before its closing boundary")
    if [name for name, _ in parts] != ["options", "file"]:
        raise _Failure(error_codes.UPLOAD_PAYLOAD_INVALID, "The upload form must hold an options part, then a file part")
    return parts[0][1].decode("utf-8", "replace"), parts[1][1]


class _Absent:
    """A field the request leaves out, which zod reports as ``undefined``."""

    def __repr__(self) -> str:
        return "ABSENT"


#: The value of a field the request leaves out, for ``_validation_message``.
_ABSENT: Any = _Absent()

#: A validation issue before it is worded: its code, path, the value sent there, the key it names
#: (an unknown field, or a field a sort lists twice) and the reason it has a message of its own.
_Issue = tuple[str, str, Any, Optional[str], Optional[str]]

#: The SDK operations the API's request table lists under another operation sending the same
#: request, whose validation messages they share.
_VALIDATION_OPERATIONS = {"assets.classify": "assets.create", "text.classify": "assets.create"}


def _received_type(value: Any) -> str:
    """zod's name for the type of a JSON value: ``undefined`` for one left out."""
    if value is _ABSENT:
        return "undefined"
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "NaN" if isinstance(value, float) and math.isnan(value) else "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, (list, tuple)):
        return "array"
    return "object"


def _js_number(value: Any) -> Any:
    """A value as JavaScript's ``Number`` reads it, as ``z.coerce.number()`` does: text as a number
    (blank is 0, anything else not a number is NaN), ``True`` 1, ``False`` and ``None`` 0, a number
    as it is and anything else NaN."""
    if isinstance(value, bool):
        return int(value)
    if value is None:
        return 0
    if isinstance(value, (int, float)):
        return value
    if not isinstance(value, str):
        return math.nan
    text = value.strip()
    if not text:
        return 0
    if not _JS_NUMBER.fullmatch(text):
        return math.nan
    number = float(int(text, 0)) if text[:2].lower() in ("0x", "0o", "0b") else float(text)
    return int(number) if math.isfinite(number) and number.is_integer() else number


def _validation_message(operation: str, path: str, code: str, value: Any = _ABSENT, key: str | None = None,
                        variant: str | None = None) -> str:
    """The message the API's schema gives for an issue: ``operation`` is the SDK operation (a
    JavaScript method path such as ``assets.decide``), ``path`` the field (``.``-separated, array
    items by index, empty for the whole request), ``value`` what was sent there (``_ABSENT`` when
    nothing was), ``key`` the unknown field's name for ``validation/unknown-field`` or the field a
    sort lists twice, and ``variant`` the reason when the field has a message per reason (such as
    ``too-long``). A field the API converts with ``z.coerce.number()`` reads ``value`` as a number
    first. A field the table doesn't list gets ``Invalid input``."""
    pattern = ".".join("*" if part.isdigit() else part for part in path.split(".")) if path else ""
    field = f"{_VALIDATION_OPERATIONS.get(operation, operation)} {pattern}"
    if field in MOCK_VALIDATION_COERCED:
        value = _js_number(value)
    index = MOCK_VALIDATION_MESSAGE_INDEX.get(f"{field} {code} {variant}") if variant is not None else None
    if index is None:
        index = MOCK_VALIDATION_MESSAGE_INDEX.get(f"{field} {code}")
    if index is None:
        return "Invalid input"
    fraction = (isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
                and not float(value).is_integer())
    return (MOCK_VALIDATION_MESSAGES[index].replace("{received}", _received_type(value))
            .replace("{number}", "int" if fraction else "number").replace("{key}", key or ""))


def _is_whole_number(value: Any) -> bool:
    """Whether a JSON value is a whole number, as JavaScript's ``Number.isInteger`` reads it."""
    return not isinstance(value, bool) and (isinstance(value, int) or (
        isinstance(value, float) and math.isfinite(value) and value.is_integer()))


def _invalid_field(code: str, path: str, value: Any = _ABSENT, key: str | None = None,
                   variant: str | None = None, *, operation: str = "") -> _Failure:
    """A request the API's schema refuses: ``validation/invalid-request`` with HTTP 400, listing the
    issue ``code`` (such as ``validation/too-big``) at ``path`` in ``details.issues``. ``value`` is
    what was sent at ``path`` (``_ABSENT`` when nothing was), ``key`` the unknown field's name (with
    ``path`` its object's) or the field a sort lists twice, and ``variant`` the reason the field
    refuses it, for a field with a message per reason. The message is the API's for ``operation``;
    the fake fills that in when it answers (``_Failure.for_operation``)."""
    issue = _validation_message(operation, path, code, value, key, variant)
    return _Failure(error_codes.VALIDATION_INVALID_REQUEST, f"{path}: {issue}" if path else issue, 400,
                    {"issues": [{"path": path, "message": issue, "code": code}]}, (code, path, value, key, variant))


#: A number as JavaScript's ``Number`` reads a string: decimal, exponent, ``Infinity`` or a
#: ``0x``/``0o``/``0b`` integer.
_JS_NUMBER = re.compile(r"[+-]?(?:(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?|Infinity)|0[xX][0-9a-fA-F]+"
                        r"|0[oO][0-7]+|0[bB][01]+")


def _query_number(value: Any, coerce: bool = False) -> Any:
    """A query value as the API reads it for a field its schema wants a whole number for: a string
    JavaScript reads as a finite whole number becomes that ``int``. Any other value stays as it is:
    the API puts a converted value back as the string sent when the field still refuses its type,
    as it does a number that isn't whole. A field the schema converts itself (``coerce``, the
    fields ``MOCK_VALIDATION_COERCED`` lists) reads the value as ``_js_number`` does."""
    if coerce:
        return _js_number(value)
    if not isinstance(value, str):
        return value
    text = value.strip()
    if not _JS_NUMBER.fullmatch(text):
        return value
    number = float(int(text, 0)) if text[:2].lower() in ("0x", "0o", "0b") else float(text)
    return int(number) if math.isfinite(number) and number.is_integer() else value


def _served_url_key(url: object) -> str | None:
    """``url`` parsed and normalised as a browser's ``URL.href`` would be (lower-case scheme and host,
    no default port, ``/`` for an empty path), or ``None`` when it isn't an absolute URL."""
    if not isinstance(url, str):
        return None
    try:
        parts = urlsplit(url.strip())
        port = parts.port
    except ValueError:
        return None
    if not parts.scheme or not parts.hostname:
        return None
    scheme = parts.scheme.lower()
    host = parts.hostname.lower()
    if ":" in host:
        host = f"[{host}]"
    if port is not None and port != {"http": 80, "https": 443}.get(scheme):
        host += f":{port}"
    credentials = parts.netloc.rpartition("@")[0]
    netloc = f"{credentials}@{host}" if credentials else host
    return (f"{scheme}://{netloc}{parts.path or '/'}" + (f"?{parts.query}" if parts.query else "")
            + (f"#{parts.fragment}" if parts.fragment else ""))


def _infer_asset_type(content_type: str) -> str:
    """An asset's type from its content type, as the API types an upload: an HTML page is a
    website, then by the type's family."""
    kind = content_type.lower().split(";", 1)[0].strip()
    if kind in ("text/html", "application/xhtml+xml"):
        return "website"
    for family in ("image", "video", "audio"):
        if kind.startswith(family + "/"):
            return family
    if kind.startswith("text/"):
        return "plaintext-document"
    return "multimedia-document" if "pdf" in kind or "document" in kind else "file"


def _url_asset_type(url: Any) -> str:
    """A URL upload's type: the type of its path's file extension (``MOCK_URL_EXTENSION_TYPES``),
    compared lower-case without the query or fragment, or ``website`` for any other extension or
    none. The mock fetches nothing, so the extension stands in for the fetched content's type."""
    segment = urlsplit(url).path.rsplit("/", 1)[-1] if isinstance(url, str) else ""
    _, dot, extension = segment.rpartition(".")
    return MOCK_URL_EXTENSION_TYPES.get(extension.lower(), "website") if dot else "website"


def _folder_name(name: Any) -> str:
    """A folder name as the API's schema reads it: trimmed, 1 to 100 characters, not ``.`` or
    ``..`` and without ``/``."""
    if not isinstance(name, str):
        raise _invalid_field("validation/invalid-type", "name", name)
    trimmed = name.strip()
    if not trimmed:
        raise _invalid_field("validation/too-small", "name", trimmed)
    if len(trimmed) > 100:
        raise _invalid_field("validation/too-big", "name", trimmed)
    if trimmed in (".", ".."):
        raise _invalid_field("validation/invalid-value", "name", trimmed, variant="reserved")
    if "/" in trimmed:
        raise _invalid_field("validation/invalid-value", "name", trimmed, variant="slash")
    return trimmed


def _check_upload_folder(options: Mapping[str, Any]) -> None:
    """An upload's ``folder`` as the API reads it: up to 10 folder names separated by slashes, sent
    instead of ``folderId``."""
    folder = options.get("folder")
    if folder is None:
        return
    if not isinstance(folder, dict):
        raise _invalid_field("validation/invalid-type", "folder", folder)
    path = folder.get("path", _ABSENT)
    if not isinstance(path, str):
        raise _invalid_field("validation/invalid-type", "folder.path", path)
    if "createIfMissing" in folder and not isinstance(folder["createIfMissing"], bool):
        raise _invalid_field("validation/invalid-type", "folder.createIfMissing", folder["createIfMissing"])
    names = [name.strip() for name in path.split("/")]
    if len(names) > _MAX_FOLDER_PATH_DEPTH or any(not name or len(name) > 100 or name in (".", "..") for name in names):
        raise _invalid_field("validation/invalid-value", "folder.path", path)
    if options.get("folderId"):
        raise _Failure(error_codes.VALIDATION_INVALID_REQUEST, "Send either folderId or folder")


def _sane_name(name: Any, path: str) -> str:
    """A name the API's schema reads as a medium ``saneStringField``: a string, trimmed, at least
    one and fewer than 200 characters."""
    if not isinstance(name, str):
        raise _invalid_field("validation/invalid-type", path, name)
    trimmed = name.strip()
    if not trimmed:
        raise _invalid_field("validation/invalid-value", path, name)
    if len(trimmed) >= 200:
        raise _invalid_field("validation/invalid-value", path, name, variant="too-long")
    return trimmed


_ISO_DATE_PATTERN = re.compile(
    r"^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$", re.IGNORECASE)


def _is_valid_iso_date(value: str) -> bool:
    if not _ISO_DATE_PATTERN.fullmatch(value):
        return False
    normalized = value.replace(" ", "T", 1)
    if normalized.endswith(("Z", "z")):
        normalized = f"{normalized[:-1]}+00:00"
    else:
        normalized = re.sub(r"([+-]\d{2})(\d{2})$", r"\1:\2", normalized)
    try:
        datetime.fromisoformat(normalized)
        return True
    except ValueError:
        return False


def _is_valid_http_url(value: str) -> bool:
    try:
        parsed = urlsplit(value)
    except ValueError:
        return False
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def _encode_search_cursor(offset: int, query: str, mode: str, uploader_id: str | None,
                          folder_id: str | None, accept: str | None, decision: str | None = None) -> str:
    payload_items: list[Any] = [offset, query, mode, uploader_id, folder_id, accept]
    if decision is not None:
        payload_items.append(decision)
    payload = json.dumps(payload_items, separators=(",", ":"))
    return base64.urlsafe_b64encode(payload.encode("utf-8")).decode("ascii").rstrip("=")


def _decode_search_cursor(token: str, query: str, mode: str, uploader_id: str | None,
                          folder_id: str | None, accept: str | None, decision: str | None = None) -> int | None:
    try:
        padded = token + "=" * (-len(token) % 4)
        parsed = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(parsed, list) or len(parsed) not in (6, 7):
        return None
    offset, c_query, c_mode, c_uploader, c_folder, c_accept = parsed[:6]
    c_decision = parsed[6] if len(parsed) == 7 else None
    if (isinstance(offset, bool) or not isinstance(offset, int) or offset < 1
            or c_query != query or c_mode != mode
            or c_uploader != uploader_id or c_folder != folder_id or c_accept != accept
            or c_decision != decision):
        return None
    return offset


_MAX_METADATA_BYTES = 16_384


def _metadata_entries_dict(metadata: Any) -> dict[str, Any]:
    """Normalize an input metadata dict or legacy ``[{ id, value }]`` list into a plain dict."""
    if isinstance(metadata, dict):
        return dict(metadata)
    if not isinstance(metadata, list):
        return {}
    result: dict[str, Any] = {}
    for item in metadata:
        if isinstance(item, dict) and isinstance(item.get("id"), str):
            result[item["id"]] = item.get("value")
    return result


def _metadata_json_bytes(metadata: Any) -> int:
    return len(json.dumps(metadata, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def _check_metadata(metadata: Any) -> None:
    """Refuse ``metadata`` the API's schema refuses: ``None``, a plain dict, or a legacy
    ``[{ id, value }]`` list of at most 100 entries and 16 KiB as JSON."""
    if metadata is None:
        return
    if isinstance(metadata, list):
        for index, item in enumerate(metadata):
            if not isinstance(item, dict):
                raise _invalid_field("validation/invalid-type", f"metadata.{index}", item)
            item_id = item.get("id", _ABSENT)
            if not isinstance(item_id, str):
                raise _invalid_field("validation/invalid-type", f"metadata.{index}.id", item_id)
            if not item_id or len(item_id) >= 200:
                raise _invalid_field("validation/invalid-value", f"metadata.{index}.id", item_id)
            if "value" not in item:
                raise _invalid_field("validation/invalid-value", f"metadata.{index}.value", _ABSENT)
        if len(metadata) > 100 or _metadata_json_bytes(metadata) > _MAX_METADATA_BYTES:
            raise _invalid_field("validation/too-big", "metadata", metadata)
        return
    if not isinstance(metadata, dict):
        raise _invalid_field("validation/invalid-value", "metadata", metadata)
    if len(metadata) > 100 or _metadata_json_bytes(metadata) > _MAX_METADATA_BYTES:
        raise _invalid_field("validation/too-big", "metadata", metadata)


def _clean_metadata(metadata: Any) -> dict[str, Any]:
    """Normalize input metadata map or legacy item list into stored public metadata (``None`` entries omitted)."""
    if not isinstance(metadata, (dict, list)):
        return {}
    return {k: copy.deepcopy(v) for k, v in _metadata_entries_dict(metadata).items() if v is not None}


#: The operations ``assets.batch`` takes (ASSET_BATCH_OPERATIONS).
_BATCH_OPERATIONS = ("delete", "delete-permanently", "restore", "remove-content", "add-tags", "remove-tags", "move",
                     "set-visibility", "update-metadata", "auto-tag")
#: The argument each batch operation needs (POST_ASSET_BATCH_OPERATION_BODY_SCHEMA).
_BATCH_ARGUMENTS = {"add-tags": "tags", "remove-tags": "tags", "move": "folderId",
                    "set-visibility": "visibility", "update-metadata": "metadata"}
_FOLDER_ID_PATTERN = re.compile(r"fldr_[0-9A-Za-z]{20}")

#: The characters ``encodeURIComponent`` leaves as they are, besides letters and digits.
_COMPONENT_SAFE = "~!*'()-._"


def _check_batch_arguments(body: Mapping[str, Any]) -> None:
    """Check a batch's ``tags``, ``folderId``, ``visibility`` and ``metadata`` as the API's schema does, when sent."""
    if "tags" in body:
        tags = body["tags"]
        if not isinstance(tags, list):
            raise _invalid_field("validation/invalid-type", "tags", tags)
        for index, tag in enumerate(tags):
            if not isinstance(tag, str):
                raise _invalid_field("validation/invalid-type", f"tags.{index}", tag)
            if len(tag.strip()) >= 200:
                raise _invalid_field("validation/invalid-value", f"tags.{index}", tag)
        if not tags:
            raise _invalid_field("validation/too-small", "tags", tags)
        if len(tags) > 50:
            raise _invalid_field("validation/too-big", "tags", tags)
    folder_id = body.get("folderId")
    if folder_id is not None:
        if not isinstance(folder_id, str):
            raise _invalid_field("validation/invalid-type", "folderId", folder_id)
        if not _FOLDER_ID_PATTERN.fullmatch(folder_id):
            raise _invalid_field("validation/invalid-format", "folderId", folder_id)
    if "visibility" in body and body["visibility"] not in ("public", "private"):
        raise _invalid_field("validation/invalid-value", "visibility", body["visibility"])
    if "metadata" in body:
        metadata = body["metadata"]
        if metadata is None:
            raise _invalid_field("validation/invalid-value", "metadata", metadata)
        _check_metadata(metadata)
        if not _metadata_entries_dict(metadata):
            raise _invalid_field("validation/too-small", "metadata", metadata)


def _batch_edited_values(asset: Mapping[str, Any], operation: str, body: Mapping[str, Any]) -> dict[str, Any] | None:
    """What a batch edit changes on an asset, as the API applies it (editedValues), or ``None``
    when it changes nothing: tags added or removed keep the asset's others, and metadata keys are
    updated individually, a ``None`` value removing a key."""
    tags = list(asset.get("tags") or [])
    if operation == "add-tags":
        added = list(dict.fromkeys([*tags, *(tag.strip() for tag in body["tags"])]))
        return None if len(added) == len(tags) else {"tags": added}
    if operation == "remove-tags":
        removing = {tag.strip() for tag in body["tags"]}
        kept = [tag for tag in tags if tag not in removing]
        return None if len(kept) == len(tags) else {"tags": kept}
    if operation == "set-visibility":
        return None if asset.get("visibility") == body["visibility"] else {"visibility": body["visibility"]}
    if operation == "update-metadata":
        next_meta = dict(asset.get("metadata") or {})
        for key, value in _metadata_entries_dict(body["metadata"]).items():
            if value is None:
                next_meta.pop(key, None)
            else:
                next_meta[key] = copy.deepcopy(value)
        return {"metadata": next_meta}
    return None


#: How far ahead of the mock's clock a signing clock may run, as the CDN allows.
_GRANT_CLOCK_SKEW_MS = 60_000
#: The longest a client token may last, as the API allows.
_CLIENT_TOKEN_MAX_TTL_SECONDS = 3600
#: A key-signed grant's payload: ``k1.<key ID>.<expiry, base 36>.<scope>.<asset>``, the scope
#: nothing (everything but the original), ``o`` (the original too), ``@<lens>`` (only that
#: lens's images) or ``t:<hash>`` (only that resource and normalized transform selector).
_API_KEY_GRANT = re.compile(r"k1\.([0-9A-Za-z_-]+)\.([0-9a-z]+)\.(o?|@[a-z0-9-]{1,50}|t:[0-9A-Za-z_-]{16})\.(.+)", re.S)


def _grant_covers(scope: str, resource: str, selector_string: str, lens: str | None, transform_options: Any) -> bool:
    """Whether a grant's scope (as its payload carries it) serves the resource and selector asked
    for, as the CDN decides: ``o`` serves everything, nothing everything but the original, a
    ``t:`` scope only that resource with matching normalized transform options, and a lens's scope
    only that lens's ``rendered`` and ``preview`` images, with no overlays of the URL's own; the
    info stays readable."""
    if scope == "o":
        return True
    if scope == "":
        return resource != "original"
    if resource == "info":
        return True
    if scope.startswith("t:"):
        return (resource != "original"
                and bool(selector_string)
                and _signed_transform_selector(selector_string) != ""
                and _asset_grant_transform_hash(resource, selector_string) == scope[2:])
    return (resource in ("rendered", "preview") and lens == scope[1:]
            and (transform_options or {}).get("overlays") is None)


def _read_asset_grant(api_key: str, project_id: str, segment: str
                      ) -> tuple[dict[str, str], str, int] | None:
    """The asset, scope and expiry of a grant ``cdn.sign_asset_url`` signed with
    ``api_key`` for ``project_id`` (``sig_…``), checked as the CDN checks it, or None for one this
    key didn't sign: a grant naming another key, a changed one, or one outliving the longest a URL
    may last."""
    try:
        signed = base64.urlsafe_b64decode(segment.removeprefix("sig_") + "=" * (-len(segment) % 4))
        payload = signed[:-16].decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return None
    match = _API_KEY_GRANT.fullmatch(payload)
    if match is None or len(signed) <= 16:
        return None
    asset_text = match.group(4)
    asset = ({"externalId": asset_text[4:]} if asset_text.startswith("ext:") and len(asset_text) > 4
             else {"assetId": asset_text} if _ASSET_ID_PATTERN.fullmatch(asset_text) else None)
    if asset is None:
        return None
    expires_at = int(match.group(2), 36) * 1000
    expected = _sign_asset_grant(api_key, project_id, asset, match.group(3), expires_at)
    if not hmac.compare_digest(expected, segment):
        return None
    return asset, match.group(3), expires_at


#: The ISO 3166-1 alpha-2 countries a viewer's ``region`` can be, as the CDN accepts them.
_VIEWER_COUNTRIES: frozenset[str] = frozenset(
    "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ "
    "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO "
    "FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE "
    "JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO "
    "MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW "
    "PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM "
    "TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split())


def _viewer_claims(text: str | None) -> dict[str, Any] | None:
    """A ``viewerClaims`` query value as the CDN reads it: a JSON object with an optional ``region``
    (a country) and boolean ``ageConfirmed``, ``{}`` when none is sent, or None when the CDN refuses
    it with ``viewer-claims/invalid``."""
    try:
        claims = {} if text is None else json.loads(text)
    except ValueError:
        return None
    if not isinstance(claims, dict) or ("region" in claims and claims["region"] not in _VIEWER_COUNTRIES) \
            or ("ageConfirmed" in claims and not isinstance(claims["ageConfirmed"], bool)):
        return None
    return claims


def _grant_expiry(segment: str) -> int | None:
    """The expiry, in milliseconds, a key-signed grant (``sig_…``) names, read before its MAC is
    checked, or None when it names none."""
    try:
        signed = base64.urlsafe_b64decode(segment.removeprefix("sig_") + "=" * (-len(segment) % 4))
        match = _API_KEY_GRANT.fullmatch(signed[:-16].decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    return int(match.group(2), 36) * 1000 if match is not None and len(signed) > 16 else None


#: The resources the CDN serves under an asset; any other path is ``request/route-not-found``.
_CDN_RESOURCES = ("original", "hls", "captions.vtt", "embed", "rendered", "preview", "info", "placeholder")

_SELECTOR_LENS = re.compile(r"[a-z0-9-]{1,50}")
_SELECTOR_NAME = re.compile(r"[a-z][a-zA-Z0-9]*")
_SELECTOR_NUMBER = re.compile(r"-?(?:0|[1-9]\d*)(?:\.\d+)?")


class _InvalidSelector(Exception):
    """A CDN selector the CDN refuses as ``transform/invalid``."""


def _decode_selector_text(text: str) -> str:
    # Like decodeURIComponent: a malformed escape or invalid UTF-8 is refused.
    if re.search(r"%(?![0-9a-fA-F]{2})", text):
        raise _InvalidSelector(text)
    try:
        return unquote(text, errors="strict")
    except UnicodeDecodeError:
        raise _InvalidSelector(text) from None


# Options that are text even when it reads as a number, such as ``aspectRatio=1.5``.
_SELECTOR_TEXT_KEYS = frozenset({"overlays.*.text", "pages", "aspectRatio"})


def _parse_transform_selector(selector: str) -> tuple[str | None, dict[str, Any] | None]:
    """Read a CDN selector, the path after the resource as sent (still percent-encoded), as the CDN
    does: an optional first ``@lens``, then ``key=value`` options with dotted keys for nested ones
    and a list item's index for an item of a list (``overlays.0.asset``, numbered from 0 with none
    missing; a bare key is ``True``). Values are numbers, ``true``, ``false``, hex colours (``#`` added)
    for colour options, or text. Raises ``_InvalidSelector`` on anything the CDN refuses as
    ``transform/invalid``. Returns the lens and the options (each None when absent)."""
    if not selector:
        return None, None
    if "/" in selector:
        raise _InvalidSelector(selector)
    entries = selector.split(",")
    lens: str | None = None
    if entries[0].startswith("@"):
        lens = _decode_selector_text(entries.pop(0)[1:])
        if not _SELECTOR_LENS.fullmatch(lens):
            raise _InvalidSelector(selector)
    if not entries:
        return lens, None
    options: dict[str, Any] = {}
    for entry in entries:
        if not entry or entry.startswith("@"):
            raise _InvalidSelector(selector)
        key, separator, text = entry.partition("=")
        parts = key.split(".")
        if not _SELECTOR_NAME.fullmatch(parts[0]) or not all(
                _SELECTOR_NAME.fullmatch(part) or _TRANSFORM_INDEX_PART.fullmatch(part) for part in parts):
            raise _InvalidSelector(selector)
        value: Any = True
        if separator:
            text = _decode_selector_text(text)
            if text == "":
                raise _InvalidSelector(selector)
            if _transform_colour_key(key) in _SELECTOR_TEXT_KEYS:
                value = text
            elif _transform_colour_key(key) in IMAGE_TRANSFORM_COLOUR_KEYS and _HEX_COLOUR.fullmatch("#" + text):
                value = "#" + text.lower()
            elif _SELECTOR_NUMBER.fullmatch(text):
                value = float(text) if "." in text else int(text)
            elif text in ("true", "false"):
                value = text == "true"
            else:
                value = text
        target = options
        for part in parts[:-1]:
            child = target.setdefault(part, {})
            if not isinstance(child, dict):
                raise _InvalidSelector(selector)
            target = child
        if parts[-1] in target:
            raise _InvalidSelector(selector)
        target[parts[-1]] = value
    _selector_lists(options, selector)
    return lens, options


def _selector_lists(options: dict[str, Any], selector: str) -> None:
    """Makes each object keyed by indexes a list: indexes only, numbered from 0, each item an object."""
    for name, value in list(options.items()):
        if not isinstance(value, dict):
            continue
        _selector_lists(value, selector)
        if not any(_TRANSFORM_INDEX_PART.fullmatch(child) for child in value):
            continue
        if not all(_TRANSFORM_INDEX_PART.fullmatch(child) for child in value):
            raise _InvalidSelector(selector)
        indexes = sorted(int(child) for child in value)
        if indexes != list(range(len(indexes))):
            raise _InvalidSelector(selector)
        items = [value[str(index)] for index in indexes]
        if not all(isinstance(item, dict) for item in items):
            raise _InvalidSelector(selector)
        options[name] = items


def _sent_sha256(query: Mapping[str, Any], name: str) -> str | None:
    """The checksum the query sends as ``name``, in lower case, or ``None``."""
    value = query.get(name)
    if value is None:
        return None
    if not isinstance(value, str) or re.fullmatch(r"[0-9a-fA-F]{64}", value) is None:
        raise _invalid_field("validation/invalid-format", name, value)
    return value.lower()


def _check_sha256(expected: str | None, scope: Literal["part", "file"], data: bytes) -> None:
    """Refuse bytes that don't have the checksum sent with them, when one was."""
    received = hashlib.sha256(data).hexdigest() if expected is not None else None
    if received != expected:
        raise _Failure(error_codes.UPLOAD_CHECKSUM_MISMATCH,
                       details={"scope": scope, "expected": expected, "received": received})


def _bounded_int(value: Any, path: str, maximum: int | None, coerce: bool = False, minimum: int = 1) -> int:
    """A query integer from ``minimum`` to ``maximum`` (no upper limit when None), refused like the
    API's schema: a whole number first, then its range. ``coerce`` for a field the schema converts
    itself (``_query_number``)."""
    number = _query_number(value, coerce)
    if isinstance(number, bool) or not isinstance(number, (int, float)) or not math.isfinite(number) \
            or not float(number).is_integer():
        raise _invalid_field("validation/invalid-type", path, number)
    if number < minimum:
        raise _invalid_field("validation/too-small", path, number)
    if maximum is not None and number > maximum:
        raise _invalid_field("validation/too-big", path, number)
    return int(number)


def _parse_accept(value: Any) -> list[str] | None:
    """The file types of an ``accept`` query, or ``None`` when it is left out."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise _invalid_field("validation/invalid-type", "accept", value)
    if _js_length(value) > _CLIENT_TOKEN_ACCEPT_MAX_LENGTH:
        raise _invalid_field("validation/too-big", "accept", value)
    types = _parse_client_token_accept(value)
    if types is None:
        raise _invalid_field("validation/invalid-format", "accept", value)
    return types


def _is_file_accepted(content_type: str | None, accepted: Iterable[str]) -> bool:
    """Whether a file of a MIME type is of any of the file types."""
    return any(matches_file_type(file_type, content_type or "") for file_type in accepted)


def _code_points(value: str) -> list[int]:
    # Like the database: names compare by code point (UTF-16 code units in JavaScript), so case matters.
    return [ord(char) for char in value]


def _js_length(value: str) -> int:
    """A string's length as JavaScript counts it: UTF-16 code units."""
    return len(value.encode("utf-16-le", "surrogatepass")) // 2


def _is_visible_post(post: Mapping[str, Any]) -> bool:
    """Whether readers can see a post, so it counts."""
    return post["status"] in ("published", "limited")


def _reject_unknown_keys(body: Mapping[str, Any], path: str, keys: Iterable[str]) -> None:
    """A strict schema's check: the first key it doesn't take is ``validation/unknown-field``."""
    allowed = set(keys)
    unknown = next((key for key in body if key not in allowed), None)
    if unknown is not None:
        raise _invalid_field("validation/unknown-field", path, body, unknown)


def _face_requirement_result(rule: Mapping[str, Any], faces: list[dict[str, Any]]) -> dict[str, str]:
    """Like the API's evaluateFaceRequirement: how the detected faces compare with the upload's rule.
    A face counts from 0.9 confidence and a tenth of the image's width."""
    count = sum(1 for face in faces if face["confidence"] >= 0.9 and face["box"]["width"] >= 0.1)
    if rule.get("min") is not None and count < rule["min"]:
        return {"requirement": "not-met", "unmetReason": "too-few"}
    if rule.get("max") is not None and count > rule["max"]:
        return {"requirement": "not-met", "unmetReason": "too-many"}
    return {"requirement": "met"}


def _misses_requirement(asset: Mapping[str, Any]) -> bool:
    """Whether the asset's image doesn't meet its upload's face rule."""
    faces = asset["classification"].get("faceDetection") or {}
    return bool(faces.get("requirement") == "not-met")


def _decision_event(asset: Mapping[str, Any], status: str) -> tuple[str, str, list[dict[str, Any]]]:
    """The type, severity and leading facts of the event for a decision. Like the API, an image that
    misses its upload's rule isn't reported as allowed."""
    if _misses_requirement(asset) and status not in ("blocked", "purged"):
        return "asset.requirement-not-met", "low", [
            {"key": "feature", "value": "face-detection"},
            {"key": "unmet-reason", "value": asset["classification"]["faceDetection"]["unmetReason"]},
            {"key": "moderation-status", "value": status}]
    # Like the event catalog: only allowing and limiting are low severity.
    return "asset." + status, "low" if status in ("allowed", "limited") else "high", []


def _check_processing_options(value: Any, path: str = "processingOptions") -> None:
    if value is not None:
        _reject_unknown_keys(_check_object(value, path), path, ("retainContent", "storeSensitiveMetadata", "detectRepeats", "features"))


def _uploader_file_types(value: Any) -> list[str] | None:
    """An uploader's accepted file types as the API stores them: lower-case, and none is ``None``."""
    if not isinstance(value, list):
        return None
    return list(dict.fromkeys(item.strip().lower() if isinstance(item, str) else item for item in value)) or None


def _uploader_by_type(value: Any, path: str) -> dict[str, Any] | None:
    """An uploader's settings by file type as the API stores them: types in lower case, those with no
    settings dropped, and none at all is ``None``."""
    if value is None:
        return None
    for name, settings in _check_object(value, path).items():
        if not is_file_type(name.strip().lower()):
            raise _invalid_field("validation/invalid-value", f"{path}.{name}", settings)
        _reject_unknown_keys(_check_object(settings, f"{path}.{name}"), f"{path}.{name}", ("maxSizeInBytes",))
    return {name.strip().lower(): settings for name, settings in value.items() if settings} or None


def _check_object(value: Any, path: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise _invalid_field("validation/invalid-type", path, value)
    return value


def _check_enum(value: Any, path: str, values: Iterable[str]) -> None:
    if not isinstance(value, str) or value not in values:
        raise _invalid_field("validation/invalid-value", path, value)


def _check_string(value: Any, path: str, minimum: int, maximum: int) -> str:
    """A string the schema trims, of ``minimum`` to ``maximum`` characters."""
    if not isinstance(value, str):
        raise _invalid_field("validation/invalid-type", path, value)
    trimmed = value.strip()
    if _js_length(trimmed) < minimum:
        raise _invalid_field("validation/too-small", path, trimmed)
    if _js_length(trimmed) > maximum:
        raise _invalid_field("validation/too-big", path, trimmed)
    return trimmed


def _check_allowed_values(value: Any, path: str) -> list[str]:
    """The values a ``select`` metadata field takes: 1 to 100, each once."""
    if not isinstance(value, list):
        raise _invalid_field("validation/invalid-type", path, value)
    values = [_check_string(item, f"{path}.{index}", 1, 100) for index, item in enumerate(value)]
    if not values:
        raise _invalid_field("validation/too-small", path, values)
    if len(values) > 100:
        raise _invalid_field("validation/too-big", path, values)
    if len(set(values)) != len(values):
        raise _invalid_field("validation/invalid-value", path, values)
    return values


def _check_boolean(value: Any, path: str) -> bool:
    if not isinstance(value, bool):
        raise _invalid_field("validation/invalid-type", path, value)
    return value


def _check_id(value: Any, pattern: re.Pattern[str], path: str) -> str:
    """The ID of an asset or folder, by its ``pattern``."""
    if not isinstance(value, str):
        raise _invalid_field("validation/invalid-type", path, value)
    if not pattern.fullmatch(value):
        raise _invalid_field("validation/invalid-format", path, value)
    return value


def _check_integer(value: Any, path: str, minimum: int, maximum: int) -> int:
    if not _is_whole_number(value):
        raise _invalid_field("validation/invalid-type", path, value)
    if value < minimum:
        raise _invalid_field("validation/too-small", path, value)
    if value > maximum:
        raise _invalid_field("validation/too-big", path, value)
    return int(value)


def _check_domain_hostname(hostname: Any) -> str:
    """A custom domain's hostname, trimmed and lowercased: a subdomain of up to 253 characters
    that isn't one of CalmLens's own."""
    if not isinstance(hostname, str):
        raise _invalid_field("validation/invalid-type", "hostname", hostname)
    normalized = hostname.strip().lower()
    if _js_length(normalized) > _DOMAIN_HOSTNAME_MAX_LENGTH:
        raise _invalid_field("validation/too-big", "hostname", normalized)
    if not _DOMAIN_HOSTNAME.fullmatch(normalized):
        raise _invalid_field("validation/invalid-format", "hostname", normalized)
    if normalized == "calmlens.com" or normalized.endswith(".calmlens.com"):
        raise _invalid_field("validation/invalid-value", "hostname", normalized)
    return normalized


def _check_site_origins(origins: Any, path: str = "origins") -> list[str]:
    """A project's origins: up to 20, each trimmed and lowercased, a scheme and host with no path."""
    if not isinstance(origins, list):
        raise _invalid_field("validation/invalid-type", path, origins)
    checked: list[str] = []
    for index, origin in enumerate(origins):
        item_path = f"{path}.{index}"
        if not isinstance(origin, str):
            raise _invalid_field("validation/invalid-type", item_path, origin)
        normalized = origin.strip().lower()
        if _js_length(normalized) > _SITE_ORIGIN_MAX_LENGTH:
            raise _invalid_field("validation/too-big", item_path, normalized)
        if not _SITE_ORIGIN.fullmatch(normalized):
            raise _invalid_field("validation/invalid-format", item_path, normalized)
        checked.append(normalized)
    if len(checked) > _SITE_ORIGINS_MAX:
        raise _invalid_field("validation/too-big", path, origins)
    return checked


def _check_http_url(url: Any, path: str) -> str | None:
    """An http or https URL of up to 2,048 characters, or ``None``."""
    if url is None:
        return None
    if not isinstance(url, str):
        raise _invalid_field("validation/invalid-type", path, url)
    trimmed = url.strip()
    if _js_length(trimmed) > _HTTP_URL_MAX_LENGTH:
        raise _invalid_field("validation/too-big", path, trimmed)
    if not re.match(r"https?://", trimmed):
        raise _invalid_field("validation/invalid-format", path, trimmed)
    return trimmed


def _check_thread_title(title: Any, path: str) -> str | None:
    """A thread title of up to 300 characters, or ``None``."""
    return None if title is None else _check_string(title, path, 0, _THREAD_TITLE_MAX_LENGTH)


def _check_author_id(value: Any, path: str) -> str:
    """An author ID, kept as given."""
    if not isinstance(value, str):
        raise _invalid_field("validation/invalid-type", path, value)
    if not value:
        raise _invalid_field("validation/too-small", path, value)
    if _js_length(value) > _AUTHOR_ID_MAX_LENGTH:
        raise _invalid_field("validation/too-big", path, value)
    return value


def _check_thread_members(members: Any, least: int) -> list[str]:
    """A private thread's members: up to 100 author IDs, each listed once, and at least ``least``."""
    if not isinstance(members, list):
        raise _invalid_field("validation/invalid-type", "members", members)
    ids = [_check_author_id(member, f"members.{index}") for index, member in enumerate(members)]
    if len(ids) < least:
        raise _invalid_field("validation/too-small", "members", members)
    if len(ids) > _PRIVATE_THREAD_MAX_MEMBERS:
        raise _invalid_field("validation/too-big", "members", members)
    if len(set(ids)) != len(ids):
        raise _invalid_field("validation/invalid-value", "members", members)
    return ids


def _check_discussion_settings(value: Any, path: str, *, patch: bool = False) -> dict[str, Any] | None:
    """Discussions settings to change: every key optional. ``None`` when left out (or reset on patch)."""
    if value is _ABSENT or (patch and value is None):
        return None
    settings = dict(_check_object(value, path))
    _reject_unknown_keys(settings, path, _DEFAULT_DISCUSSION_SETTINGS)
    for key in _DISCUSSION_SETTING_BOOLEANS:
        if key in settings and not (patch and settings[key] is None) and not isinstance(settings[key], bool):
            raise _invalid_field("validation/invalid-type", f"{path}.{key}", settings[key])
    if "signIn" in settings and not (patch and settings["signIn"] is None):
        sign_in = _check_object(settings["signIn"], f"{path}.signIn")
        _reject_unknown_keys(sign_in, f"{path}.signIn", ("sso", "email"))
        for key in ("sso", "email"):
            if patch and (key not in sign_in or sign_in[key] is None):
                continue
            if not isinstance(sign_in.get(key), bool):
                raise _invalid_field("validation/invalid-type", f"{path}.signIn.{key}", sign_in.get(key, _ABSENT))
    if "premoderation" in settings and not (patch and settings["premoderation"] is None):
        _check_enum(settings["premoderation"], f"{path}.premoderation", _DISCUSSION_PREMODERATIONS)
    if "newAuthorPosts" in settings and not (patch and settings["newAuthorPosts"] is None):
        _check_integer(settings["newAuthorPosts"], f"{path}.newAuthorPosts", 1, 50)
    if "sort" in settings and not (patch and settings["sort"] is None):
        _check_enum(settings["sort"], f"{path}.sort", _DISCUSSION_SORTS)
    if settings.get("closeAfterDays") is not None:
        _check_integer(settings["closeAfterDays"], f"{path}.closeAfterDays", 1, 3650)
    return settings


def _resolve_discussion_settings(settings: Mapping[str, Any] | None,
                                 base: Mapping[str, Any] = _DEFAULT_DISCUSSION_SETTINGS) -> dict[str, Any]:
    """``settings`` merged over ``base``, ``signIn`` key by key (ProjectPlatformSettings.ts)."""
    given = settings or {}
    return copy.deepcopy({**base, **given, "signIn": {**base["signIn"], **given.get("signIn", {})}})


def _check_site_theme(value: Any, path: str, *, patch: bool = False) -> dict[str, Any] | None:
    """Theme values to change: every key optional, and on replace a palette given is a whole
    palette. ``None`` when left out (or reset on patch)."""
    if value is _ABSENT or (patch and value is None):
        return None
    theme = dict(_check_object(value, path))
    _reject_unknown_keys(theme, path, _DEFAULT_SITE_THEME)
    if "colorScheme" in theme and not (patch and theme["colorScheme"] is None):
        _check_enum(theme["colorScheme"], f"{path}.colorScheme", ("auto", "light", "dark"))
    # On replace, a palette given is a whole palette: both colours, each a hex colour or None.
    for scheme in _SITE_THEME_SCHEMES:
        if scheme not in theme or (patch and theme[scheme] is None):
            continue
        palette = dict(_check_object(theme[scheme], f"{path}.{scheme}"))
        _reject_unknown_keys(palette, f"{path}.{scheme}", _SITE_THEME_COLORS)
        for key in _SITE_THEME_COLORS:
            if patch and key not in palette:
                continue
            color = palette.get(key, _ABSENT)
            if color is None:
                continue
            if not isinstance(color, str):
                raise _invalid_field("validation/invalid-type", f"{path}.{scheme}.{key}", color)
            if not _HEX_COLOR.fullmatch(color.strip()):
                raise _invalid_field("validation/invalid-format", f"{path}.{scheme}.{key}", color.strip())
            palette[key] = color.strip()
        theme[scheme] = palette
    if theme.get("radius") is not None:
        _check_integer(theme["radius"], f"{path}.radius", 0, 24)
    if theme.get("fontFamily") is not None:
        # The API also refuses a family missing from Google Fonts; the mock takes any name.
        theme["fontFamily"] = _check_string(theme["fontFamily"], f"{path}.fontFamily", 1, 100)
    return theme


def _resolve_site_theme(theme: Mapping[str, Any] | None) -> dict[str, Any]:
    given = theme or {}
    return copy.deepcopy({
        **_DEFAULT_SITE_THEME, **given,
        "light": {**_DEFAULT_SITE_THEME["light"], **(given.get("light") or {})},
        "dark": {**_DEFAULT_SITE_THEME["dark"], **(given.get("dark") or {})},
    })


def _check_source_id(value: Any, path: str) -> str:
    """A source system's ID: a string of 1 to 256 characters."""
    if not isinstance(value, str):
        raise _invalid_field("validation/invalid-type", path, value)
    if _js_length(value) < 1:
        raise _invalid_field("validation/too-small", path, value)
    if _js_length(value) > _IMPORT_ID_MAX_LENGTH:
        raise _invalid_field("validation/too-big", path, value)
    return value


def _check_import_lines(lines: Any, now: int) -> list[dict[str, Any]]:
    """An import's lines, as DISCUSSION_IMPORT_BODY_SCHEMA reads them: 1 to 1,000."""
    if not isinstance(lines, list):
        raise _invalid_field("validation/invalid-type", "posts", lines)
    if len(lines) < 1:
        raise _invalid_field("validation/too-small", "posts", lines)
    if len(lines) > _DISCUSSION_IMPORT_MAX_LINES:
        raise _invalid_field("validation/too-big", "posts", lines)
    checked: list[dict[str, Any]] = []
    for index, value in enumerate(lines):
        path = f"posts.{index}"
        line = _check_object(value, path)
        _reject_unknown_keys(line, path, ("id", "parentId", "thread", "author", "body", "title", "rating", "verified", "attachments", "createdAt", "status"))
        line_id = _check_source_id(line.get("id", _ABSENT), f"{path}.id")
        # The mock fetches and moderates no attachments, so it only checks them.
        if "attachments" in line:
            attachments = line["attachments"]
            if not isinstance(attachments, list):
                raise _invalid_field("validation/invalid-type", f"{path}.attachments", attachments)
            if len(attachments) > _POST_ATTACHMENTS_MAX:
                raise _invalid_field("validation/too-big", f"{path}.attachments", attachments)
            for at, attachment in enumerate(attachments):
                entry = _check_object(attachment, f"{path}.attachments.{at}")
                _reject_unknown_keys(entry, f"{path}.attachments.{at}", ("url",))
                attachment_url = entry.get("url", _ABSENT)
                if attachment_url is _ABSENT or attachment_url is None:
                    raise _invalid_field("validation/invalid-type", f"{path}.attachments.{at}.url", attachment_url)
                _check_http_url(attachment_url, f"{path}.attachments.{at}.url")
        parent_id = line.get("parentId")
        parent_id = None if parent_id is None else _check_source_id(parent_id, f"{path}.parentId")
        thread = _check_object(line.get("thread", _ABSENT), f"{path}.thread")
        _reject_unknown_keys(thread, f"{path}.thread", ("key", "url", "title", "namespace", "status"))
        key = _check_string(thread.get("key", _ABSENT), f"{path}.thread.key", 1, _THREAD_KEY_MAX_LENGTH)
        url = _check_http_url(thread["url"], f"{path}.thread.url") if "url" in thread else None
        title = _check_thread_title(thread["title"], f"{path}.thread.title") if "title" in thread else None
        thread_status = thread.get("status")
        if thread_status is not None:
            _check_enum(thread_status, f"{path}.thread.status", ("open", "closed"))
        author = _check_object(line.get("author", _ABSENT), f"{path}.author")
        _reject_unknown_keys(author, f"{path}.author", ("id", "name", "email"))
        author_id = None if author.get("id") is None else _check_source_id(author["id"], f"{path}.author.id")
        name = _check_string(author.get("name", _ABSENT), f"{path}.author.name", 0, _AUTHOR_NAME_MAX_LENGTH)
        email = None
        if author.get("email") is not None:
            email = _check_string(author["email"], f"{path}.author.email", 0, 320).lower()
            if not _EMAIL.fullmatch(email):
                raise _invalid_field("validation/invalid-format", f"{path}.author.email", email)
        # A guest known only by their email address belongs to whoever signs in with it.
        if author_id is None and email is None:
            raise _invalid_field("validation/invalid-value", f"{path}.author.id", author.get("id", _ABSENT))
        body = line.get("body", _ABSENT)
        if not isinstance(body, str):
            raise _invalid_field("validation/invalid-type", f"{path}.body", body)
        if _js_length(body) > _POST_BODY_MAX_LENGTH:
            raise _invalid_field("validation/too-big", f"{path}.body", body)
        post_title = None
        if "title" in line and line["title"] is not None:
            post_title = _check_string(line["title"], f"{path}.title", 1, 140)
        rating = None
        if "rating" in line:
            raw_rating = line["rating"]
            if not _is_whole_number(raw_rating):
                raise _invalid_field("validation/invalid-type", f"{path}.rating", raw_rating)
            if raw_rating < 1:
                raise _invalid_field("validation/too-small", f"{path}.rating", raw_rating)
            if raw_rating > 5:
                raise _invalid_field("validation/too-big", f"{path}.rating", raw_rating)
            rating = int(raw_rating)
        verified = False
        if "verified" in line:
            raw_verified = line["verified"]
            if not isinstance(raw_verified, bool):
                raise _invalid_field("validation/invalid-type", f"{path}.verified", raw_verified)
            verified = raw_verified
        created_at = line.get("createdAt", _ABSENT)
        if not _is_whole_number(created_at):
            raise _invalid_field("validation/invalid-type", f"{path}.createdAt", created_at)
        if created_at < _DISCUSSION_IMPORT_EARLIEST_CREATED_AT:
            raise _invalid_field("validation/too-small", f"{path}.createdAt", created_at)
        if created_at > now + _DISCUSSION_IMPORT_CLOCK_SKEW_MS:
            raise _invalid_field("validation/invalid-value", f"{path}.createdAt", created_at)
        status = line.get("status")
        status = "published" if status is None else status
        _check_enum(status, f"{path}.status", ("published", "removed", "deleted"))
        # A line with no text is a deleted placeholder, whatever its status.
        if not body.strip():
            status = "deleted"
        checked.append({"id": line_id, "parentId": parent_id, "thread": {"namespace": _check_string(thread.get("namespace", "default"), f"{path}.thread.namespace", 1, 64), "key": key, "url": url, "title": title, "status": thread_status},
                        "author": {"id": author_id, "name": name, "email": email},
                        "body": body, "title": post_title, "rating": rating, "verified": verified, "createdAt": int(created_at), "status": status})
    return checked


class MockCalmLensServerClient(CalmLensServerClient):
    """Stateful offline client accepting the real client's configuration (without
    ``transport``). Retries are off by default (``max_retries=0``) so enqueued failures
    surface; pass ``max_retries`` to exercise retry handling. Waits take no real time:
    ``assets.wait_for_decision`` checks ``database_storage`` and returns a settled asset, or
    raises ``sdk/timeout`` at once for one that stays ``queued`` or ``processing``.

    ``assets.search`` is the API's keyword search: every whitespace-separated word (at most 8,
    case-insensitive) must match a searchable field (``name``, ``tags``, ``autoTags`` and ``altText`` at the
    start of a word, the others anywhere), and results carry the API's keyword
    ``score`` and ``matchedFields``, ranked by score and then newest first. Asset list filters take
    the API's fields and operators, with ``( … )`` groups and ``;`` binding tighter than ``,``, and
    refuse others with ``filter/invalid``; list cursors resume after the last
    item returned and only continue the query they came from."""

    def __init__(self, *, api_key: str | None = None, project_id: str = MOCK_PROJECT_ID,
                 base_url: str = "https://api.calmlens.invalid/v1",
                 cdn_base_url: str = "https://mock.calmlens.invalid/v1",
                 timeout: float = DEFAULT_TIMEOUT, upload_timeout: float | None = None,
                 connect_timeout: float = DEFAULT_CONNECT_TIMEOUT, max_retries: int = 0,
                 max_response_bytes: int = DEFAULT_MAX_RESPONSE_BYTES, part_size_bytes: int = DEFAULT_PART_SIZE_BYTES,
                 mock_options: MockOptions | None = None, app_info: AppInfo | None = None,
                 logger: logging.Logger | None = None, on_attempt: Callable[[RequestAttempt], None] | None = None):
        options: MockOptions = mock_options if mock_options is not None else {}
        unknown = set(options) - _MOCK_OPTIONS
        if unknown:
            raise _invalid("Unknown mock options: " + ", ".join(sorted(unknown)), error_codes.SDK_INVALID_CONFIG)
        super().__init__(api_key=api_key or create_mock_api_key(), project_id=project_id, base_url=base_url,
                         cdn_base_url=cdn_base_url, timeout=timeout, upload_timeout=upload_timeout,
                         connect_timeout=connect_timeout, max_retries=max_retries,
                         max_response_bytes=max_response_bytes, part_size_bytes=part_size_bytes,
                         transport=self._serve, app_info=app_info, logger=logger, on_attempt=on_attempt)
        self._state_lock = threading.RLock()
        self._requests: list[MockRequest] = []
        self._errors: list[BaseException] = []
        self._pending_failures: list[_PendingFailure] = []
        # Each served URL's content and type, by its parsed URL (see ``serve_url``).
        self._served_urls: dict[str, tuple[bytes, str]] = {}
        # Each image's declared perceptual hash and quality, by its bytes (see ``set_perceptual_hash``).
        self._perceptual_hashes: dict[bytes, tuple[str, int]] = {}
        # The review the queue holds for each asset waiting for one, by asset ID.
        self._pending_reviews: dict[str, dict[str, Any]] = {}
        # The reviews reported before their asset's decision, by asset ID: each joins the queue
        # once the decision lands.
        self._early_reviews: dict[str, dict[str, Any]] = {}
        self._grants = _grants_of(self.api_key)
        self._idempotent: dict[str, tuple[str, int, bytes]] = {}
        self._uploads: dict[str, dict[str, Any]] = {}
        # The processing options each asset was uploaded with, which the API keeps but doesn't return.
        self._processing_options: dict[str, dict[str, Any]] = {}
        # Each asset's latest ``resource.sequence``, which the API keeps on the asset row.
        self._asset_event_sequences: dict[str, int] = {}
        self._mock_lenses: dict[str, dict[str, Any]] = {}
        # Stored policies (the API's shape without ``projectIds`` and ``preset.latestVersion``, plus
        # their reset ``baseline``) and the one the project moderates with.
        self._policies: dict[str, dict[str, Any]] = {}
        self._project_policy_id: str | None = None
        self._uploaders: dict[str, dict[str, Any]] = {}
        # Nonces of the client tokens ``receive_uploader_upload`` has used.
        self._used_client_tokens: set[str] = set()
        self._settings_revision = 1
        self._project_settings_values: dict[str, Any] = {}
        self._metadata_field_list: list[dict[str, Any]] = []
        # Custom domains by ID. The mock has no edge provider: a new domain waits for its DNS
        # record (``pending-dns``) and is never checked, so it stays there.
        self._domains: dict[str, dict[str, Any]] = {}
        # Shared pages by ID, without their ``status``.
        self._shared_pages: dict[str, dict[str, Any]] = {}
        self._threads: dict[str, dict[str, Any]] = {}
        self._posts: dict[str, dict[str, Any]] = {}
        self.database_storage = options.get("database_storage") or InMemoryMockDatabaseStorage()
        if not hasattr(self.database_storage, "events"):
            self.database_storage.events = []
        self.image_storage = options.get("image_storage") or InMemoryMockImageStorage()
        self.create_id: Callable[[str], str] = options.get("create_id", _new_id)
        self.now: Callable[[], int] = options.get("now") or _monotonic_clock()
        self.moderate: MockModerate = options.get("moderate") or default_moderate
        if not callable(self.moderate):
            raise _invalid("mock_options['moderate'] must be a function", error_codes.SDK_INVALID_CONFIG)
        self._completes_processing = options.get("complete_processing", False)
        if not isinstance(self._completes_processing, bool):
            raise _invalid("mock_options['complete_processing'] must be a boolean", error_codes.SDK_INVALID_CONFIG)
        # Waits (retry backoff, ``assets.wait_for_decision``) take no real time: sleeping only
        # advances this client's clock, so an unsettled asset times out at once.
        self._elapsed = 0.0
        self._sleep = self._advance
        self._clock = lambda: self._elapsed
        # It signs asset URLs on its own clock, which its CDN checks them against.
        self._wall_clock_ms = lambda: self.now()

    def _advance(self, seconds: float) -> None:
        with self._state_lock:
            self._elapsed += seconds

    @property
    def requests(self) -> list[MockRequest]:
        """Copies of every request received since the mock was created or last cleared, oldest
        first."""
        with self._state_lock:
            return copy.deepcopy(self._requests)

    def clear_requests(self) -> None:
        """Forget the requests recorded so far."""
        with self._state_lock:
            self._requests.clear()

    def fetch_cdn(self, url: str) -> CDNResponse:
        """Fetch a URL of the mock's CDN as a browser would, with a GET and without the API key: a
        signed asset URL from ``cdn.sign_asset_url`` (with a resource appended), or a public one
        from ``cdn.get_asset_url``. Without a grant, a private asset answers ``404``
        ``asset/not-found`` whatever its state, like an unknown one. The request is recorded like
        any other. Close the response, or use it as a context manager."""
        if not isinstance(url, str) or not url.startswith(self.cdn_base_url + "/"):
            raise _invalid(f"url must be beneath the mock's CDN base URL, {self.cdn_base_url}")
        return CDNResponse(self.transport(TransportRequest("GET", url, {"User-Agent": self.user_agent}),
                                          self.timeout))

    def enqueue_error(self, error: BaseException) -> MockCalmLensServerClient:
        """Fail the next request (API call or ``cdn.serve``) with ``error``. Queued errors are
        used in order and leave storage unchanged.

        * A ``CalmLensError`` becomes an HTTP error response: its ``status`` (or the API's
          status for its ``code``), a JSON ``{code, message, details}`` body and a
          ``Retry-After`` header when it has ``retry_after``. The client raises it as the
          real API error would be (``CalmLensAPIError`` with ``request_id`` and headers).
        * Network exceptions are raised by the transport: ``TimeoutError()`` surfaces as
          ``sdk/timeout``; ``ConnectionResetError()``, ``ssl.SSLError()`` or
          ``http.client.IncompleteRead(b"")`` as ``sdk/transport-error``, each with the
          exception as ``__cause__``. Other exceptions propagate unchanged.
        """
        with self._state_lock:
            self._errors.append(error)
        return self

    def fail_next_request(self, failure: MockFailure = "transport-error", *, operation: str | None = None,
                          times: int = 1, details: Mapping[str, Any] | None = None,
                          retry_after: int | None = None) -> MockCalmLensServerClient:
        """Make the next request (or the next one to ``operation``, a JavaScript-style method path
        such as ``assets.create`` or ``cdn.serve``), or the next ``times`` of them, fail without
        running, as if it never completed. ``failure`` is ``transport-error``
        (``sdk/transport-error``), ``timeout`` (``sdk/timeout``), an API error code (that error
        with its HTTP status, ``details`` as its details and ``retry_after`` whole seconds as its
        ``Retry-After`` header) or an exception to raise. A request takes the oldest queued
        failure that matches it, using up one of its ``times``, so a client retry takes it again
        until it is used up, then the next queued failure or the API.

        A request counts for every method that sends it: ``assets.waitForDecision`` polls
        and ``events.retrieveAsset`` as ``assets.retrieve``, and ``assets.iterate`` pages as ``assets.list``. A text upload is
        ``text.classify``'s request alone, and a file or URL upload ``assets.classify``'s. An unknown
        operation, ``times`` that isn't a positive whole number, or ``details`` or ``retry_after``
        with a transport error, timeout or exception, raises ``sdk/invalid-argument``."""
        if isinstance(times, bool) or not isinstance(times, int) or times < 1:
            raise _invalid("times must be a positive whole number")
        return self._queue_failure(failure, operation, details, retry_after, times)

    def fail_requests(self, failure: MockFailure = "transport-error", *, operation: str | None = None,
                      details: Mapping[str, Any] | None = None,
                      retry_after: int | None = None) -> MockCalmLensServerClient:
        """Make every request (or every one to ``operation``) fail as :meth:`fail_next_request`
        would, until :meth:`clear_failures`. Queued after other failures, it fails the requests
        they don't."""
        return self._queue_failure(failure, operation, details, retry_after, math.inf)

    def clear_failures(self) -> None:
        """Drop every failure :meth:`fail_next_request` and :meth:`fail_requests` queued, so
        requests reach the mock API again."""
        with self._state_lock:
            self._pending_failures.clear()

    def _queue_failure(self, failure: MockFailure, operation: str | None, details: Mapping[str, Any] | None,
                       retry_after: int | None, times: float) -> MockCalmLensServerClient:
        if isinstance(failure, str) and failure not in ("transport-error", "timeout") \
                and failure not in error_codes.STATUS_BY_CODE:
            raise _invalid(f"Unknown failure {failure!r}: use transport-error, timeout or an API error code")
        if operation is not None and operation not in _OPERATIONS:
            raise _invalid(f"Unknown operation {operation!r}: use a client method path such as assets.create")
        if not (isinstance(failure, str) and failure in error_codes.STATUS_BY_CODE) \
                and (details is not None or retry_after is not None):
            raise _invalid("details and retry_after apply only to an API error code")
        if retry_after is not None and (isinstance(retry_after, bool) or not isinstance(retry_after, int)
                                        or retry_after < 0):
            raise _invalid("retry_after must be a whole number of seconds")
        with self._state_lock:
            self._pending_failures.append(_PendingFailure(failure, operation, dict(details or {}), retry_after, times))
        return self

    def serve_url(self, url: str, *, content: bytes | str, type: str) -> None:
        """Make ``url`` answer with ``content`` (bytes, or text sent as UTF-8) and the content type
        ``type`` when a URL upload fetches it. The upload then stores that content and is typed by
        ``type``, as an upload of the bytes would be: ``image/png`` is an image, and ``text/html``
        a website, which stores nothing. A URL not served this way is typed by its path's
        extension, and has no content. Registering a URL again replaces its content; URLs are
        compared once parsed, so ``https://Example.com`` is ``https://example.com/``."""
        key = _served_url_key(url)
        if key is None:
            raise _invalid("url must be an absolute URL")
        if not isinstance(type, str) or not type.strip():
            raise _invalid("type must be a content type, such as image/png")
        if isinstance(content, str):
            data = content.encode("utf-8")
        elif isinstance(content, (bytes, bytearray, memoryview)):
            data = bytes(content)
        else:
            raise _invalid("content must be bytes or a string")
        with self._state_lock:
            self._served_urls[key] = (data, type.strip())

    def set_perceptual_hash(self, content: bytes | str, hash: str, quality: int = 100) -> None:
        """Hash an image upload of exactly ``content`` (bytes, or text as UTF-8) as ``hash``, a PDQ
        hash of 64 hexadecimal characters, with ``quality`` (0 to 100), instead of the SHA-256 of its
        bytes. Hash list entries match hashes up to 31 bits away, as in CalmLens, so a test can make
        a resized or recompressed copy a near match of a listed image: declare the copy's hash a few
        bits from the entry's. Raises ``sdk/invalid-argument`` for an invalid hash or quality."""
        if isinstance(content, str):
            data = content.encode("utf-8")
        elif isinstance(content, (bytes, bytearray, memoryview)):
            data = bytes(content)
        else:
            raise _invalid("content must be bytes or a string")
        if not isinstance(hash, str) or re.fullmatch(r"[0-9a-fA-F]{64}", hash.strip()) is None:
            raise _invalid("hash must be a PDQ hash of 64 hexadecimal characters")
        if isinstance(quality, bool) or not isinstance(quality, int) or not 0 <= quality <= 100:
            raise _invalid("quality must be a whole number from 0 to 100")
        with self._state_lock:
            self._perceptual_hashes[data] = (hash.strip().lower(), quality)

    def complete_processing(self, asset_id: str, decision: MockAssetOutcome | MockDecision | None = None) -> Asset:
        """Finish processing an asset as the pipeline would: with ``decision`` (a status or a
        ``mock_decision(...)``), or else what ``moderate`` returns for the ``complete`` trigger.
        A decided asset gets its report and the ``asset.classified`` and ``asset.<status>``
        events; ``failed`` records ``asset.failed``. No manual review is recorded. Raises
        ``asset/not-found`` for an unknown asset and ``sdk/invalid-argument`` for one that isn't
        processing."""
        with self._state_lock:
            asset = self.database_storage.assets.get(asset_id)
            if not asset or asset["projectId"] != self.project_id:
                raise _error(error_codes.ASSET_NOT_FOUND, "Asset not found",
                                    status=error_codes.STATUS_BY_CODE[error_codes.ASSET_NOT_FOUND])
            if asset["classification"]["status"] != "processing":
                raise _invalid(f"asset {asset_id} isn't processing")
            settled = None if decision is None else _to_decision(decision)
            if settled is None and asset["type"] == "bundle":
                self._complete_bundle_children(asset["id"])
            self._moderate_stored(asset, "complete", settled)
            return Asset(self._published(asset))

    def receive_uploader_upload(self, uploader_id: str, content: bytes | str, *, name: str,
                              content_type: str | None = None, client_token: str | None = None,
                              wait: bool = True) -> Asset:
        """Receive an upload through an uploader as if a browser sent it, for testing what
        your server does with uploads it never makes itself (its ``asset.*`` events, webhooks or
        lookups). ``client_token`` is a token from ``client_tokens.sign``: like the API, an uploader
        with ``access: "token"`` needs one, single-use tokens upload one asset, and the asset takes
        the token's external ID and author ID, and joins the bundle named by the token as a sub-asset.
        The uploader's folder, visibility, processing options, accepted types and size limit apply.
        It arrives as a file, as browsers send them: ``content`` as a string is a ``text/plain``
        file unless ``content_type`` says otherwise. ``wait=False`` queues it, as ``?wait=false``
        does. Raises the API's errors, such as ``client-token/required`` or ``client-token/used``."""
        if not isinstance(name, str) or not name:
            raise _invalid("name is required")
        data = content.encode("utf-8") if isinstance(content, str) else content
        if not isinstance(data, bytes):
            raise _invalid("content must be bytes or a string")
        mime = content_type or ("text/plain" if isinstance(content, str) else "application/octet-stream")
        with self._state_lock:
            try:
                return Asset(self._published(self._receive_uploader_upload(
                    uploader_id, data, name, mime, client_token, wait)))
            except _Failure as failure:
                raise _error(failure.code, failure.message or failure.code, failure.details,
                             status=failure.status) from None

    def _receive_uploader_upload(self, uploader_id: str, content: bytes, name: str, mime: str,
                               token: str | None, wait: bool) -> dict[str, Any]:
        """Like the API's uploader upload route: the uploader, then the token, then the upload."""
        uploader = next((uploader for uploader in self._uploaders.values() if uploader["id"] == uploader_id), None)
        if uploader is None:
            raise _Failure(error_codes.UPLOADER_NOT_FOUND)
        if not uploader["enabled"]:
            raise _Failure(error_codes.UPLOADER_DISABLED)
        if uploader["access"] == "token" and token is None:
            raise _Failure("client-token/required", status=401)
        claims = self._read_client_upload_token(token, uploader_id) if token is not None else None
        options: dict[str, Any] = {"name": name, "uploaderId": uploader_id}
        upload_claims = claims.get("u") if claims is not None else None
        author_claims = claims.get("a") if claims is not None else None
        if isinstance(upload_claims, dict) and upload_claims.get("x") is not None:
            options["externalId"] = upload_claims["x"]
        if isinstance(author_claims, dict) and author_claims.get("u") is not None:
            options["authorId"] = author_claims["u"]
        if isinstance(upload_claims, dict) and upload_claims.get("p") is not None:
            # Like the API, the bundle the server signed into the token takes the upload as a sub-asset.
            options["parentId"] = upload_claims["p"]
        if isinstance(upload_claims, dict) and upload_claims.get("y") is not None:
            options["policyId"] = upload_claims["y"]
        # The upload form a browser sends: the options part, then the file.
        boundary = f"calmlens-mock-{uuid.uuid4().hex}"
        form = (f'--{boundary}\r\nContent-Disposition: form-data; name="options"\r\n'
                f"Content-Type: application/json\r\n\r\n{_json(options)}\r\n--{boundary}\r\n"
                f'Content-Disposition: form-data; name="file"; filename="file"\r\n'
                f"Content-Type: {mime}\r\n\r\n").encode("utf-8") + content + f"\r\n--{boundary}--\r\n".encode()
        asset = self._create_asset("content", f"multipart/form-data; boundary={boundary}",
                                   {"wait": wait, "contentType": mime}, {}, form, self.now())
        if isinstance(upload_claims, dict) and isinstance(upload_claims.get("n"), str):
            # Like the API, a single-use token is used once its upload is stored.
            self._used_client_tokens.add(upload_claims["n"])
        return asset

    def _read_client_upload_token(self, token: str, uploader_id: str) -> dict[str, Any]:
        """A client token's claims, checked as the API checks them for an uploader upload: signed
        with the mock's key for this project and uploader, unexpired and unused."""
        match = re.fullmatch(r"clct_([A-Za-z0-9_-]+)\.([0-9a-f]{64})", token)
        if match is None:
            raise _Failure("client-token/invalid", status=401)
        body, signature = match.groups()
        secret = hashlib.sha256(self.api_key.encode("utf-8")).hexdigest().encode("ascii")
        expected = hmac.new(secret, f"calmlens-client-token:v1:{body}".encode("utf-8"), hashlib.sha256).hexdigest()
        try:
            claims = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        except ValueError:
            claims = None
        if (not isinstance(claims, dict) or claims.get("v") != 1
                or claims.get("p") != self.project_id
                or not isinstance(claims.get("k"), str) or not claims["k"]):
            raise _Failure("client-token/invalid", status=401)
        upload = claims.get("u")
        if not isinstance(upload, dict) or upload.get("u") != uploader_id:
            raise _Failure("client-token/invalid", status=401)
        exp = claims.get("e")
        if isinstance(exp, bool) or not isinstance(exp, (int, float)) or not math.isfinite(exp):
            raise _Failure("client-token/invalid", status=401)
        if exp <= self.now():
            raise _Failure("client-token/expired", status=401)
        if exp > self.now() + _CLIENT_TOKEN_MAX_TTL_SECONDS * 1000 + _GRANT_CLOCK_SKEW_MS:
            raise _Failure("client-token/invalid",
                           f"The client token lasts longer than {_CLIENT_TOKEN_MAX_TTL_SECONDS} seconds, the longest a "
                           "client token may last. Sign it with a shorter expiresIn.",
                           details={"maxExpiresInSeconds": _CLIENT_TOKEN_MAX_TTL_SECONDS},
                           status=401)
        if not hmac.compare_digest(signature, expected):
            raise _Failure("client-token/invalid", status=401)
        nonce = upload.get("n")
        if nonce is not None:
            if not isinstance(nonce, str) or not nonce:
                raise _Failure("client-token/invalid", status=401)
            if nonce in self._used_client_tokens:
                raise _Failure("client-token/used", status=409)
        return claims

    def set_api_key_grants(self, grants: list[MockApiKeyGrant]) -> None:
        """Change the grants of the mock's API key, as editing the key in the portal would: later
        requests, such as ``cdn.serve``, use them. The key itself stays the same, so idempotency
        keys it used still replay."""
        with self._state_lock:
            self._grants = _wire_grants(grants)

    def enqueue_event(self, type: EventType, *, facts: Sequence[Mapping[str, Any]] | None = None,
                      severity: EventSeverity = "low", title: str | None = None, description: str | None = None,
                      asset_id: str | None = None, actor: Mapping[str, Any] | None = None) -> Event:
        """Add an event to the feed returned by ``events.list`` (and ``events.iter``).
        ``facts`` are ``{"key", "value", "url"?}`` entries registered for ``type``. ``actor`` is who
        caused it, by default the mock's API key (``{"type": "api-key", "id": MOCK_API_KEY_ID}``). With
        ``asset_id`` the event is about that asset: its ``resource`` is ``{"kind": "asset", "id",
        "sequence"}`` with the asset's next number, which the asset's ``sequence`` then reports; it
        changes nothing else about the asset. Without one its ``resource`` is ``None``."""
        return self._record_event(type, facts=facts, severity=severity, title=title, description=description,
                                  asset_id=asset_id, actor=actor)

    def _record_event(self, type: EventType, *, facts: Sequence[Mapping[str, Any]] | None = None,
                      severity: EventSeverity = "low", title: str | None = None, description: str | None = None,
                      asset_id: str | None = None, actor: Mapping[str, Any] | None = None,
                      resource: Mapping[str, Any] | None = None) -> Event:
        with self._state_lock:
            now = self.now()
            # Like the API: each event about an asset takes the asset's next number; others have none.
            event_resource: dict[str, Any] | None = copy.deepcopy(dict(resource)) if resource is not None else None
            if asset_id:
                sequence = self._asset_event_sequences.get(asset_id, 0) + 1
                self._asset_event_sequences[asset_id] = sequence
                asset = self.database_storage.assets.get(asset_id)
                event_resource = {
                    "kind": "asset",
                    "id": asset_id,
                    "externalId": asset.get("externalId") if asset else None,
                    "sequence": sequence,
                }
            event: dict[str, Any] = {"id": self.create_id("evt"), "projectId": self.project_id,
                            "actor": copy.deepcopy(_MOCK_API_KEY_ACTOR if actor is None else actor),
                            "type": type,
                            "severity": severity, "title": title or type, "description": description,
                            "resource": event_resource, "facts": copy.deepcopy([dict(fact) for fact in facts or []]),
                            "createdAt": now}
            self.database_storage.events.append(event)
            return Event(event)

    def decide(self, asset_id: str, decision: Literal["allowed", "limited", "age-restricted", "blocked", "purged"]) -> Asset:
        """Apply a reviewer's decision to a stored asset, as the portal or API would: the
        moderation status changes (``purged`` also removes the content, with reason
        ``requested`` and an ``asset.content-removed`` event), a ``decided`` entry joins
        ``classification.moderation.history``, a ``pendingReview`` is settled, and an ``asset.<decision>`` event whose
        ``actor`` is a ``user`` joins the events feed. When the asset's review waits in the queue
        (``pendingReview``), the reviewer settles it as the queue does: a decision the asset already
        has (or one it can't take yet) only records the review, with no ``asset.<decision>`` event,
        and either way ``asset.review-completed`` follows. Raises ``asset/not-found`` for an unknown
        asset."""
        if decision not in _REVIEW_DECISIONS:
            raise _invalid(f"Unknown review decision {decision!r}")
        with self._state_lock:
            asset = self.database_storage.assets.get(asset_id)
            if not asset or asset["projectId"] != self.project_id:
                raise _error(error_codes.ASSET_NOT_FOUND, "Asset not found",
                                    status=error_codes.STATUS_BY_CODE[error_codes.ASSET_NOT_FOUND])
            waiting = self._pending_review_of(asset)
            if waiting is None:
                self._record_decision(asset, decision, None, False)
                return Asset(self._published(asset))
            # Like the review queue (HumanReviewApi.ts): agreeing with the asset's decision, or deciding
            # one still undecided, only records the review; a purge or a changed decision applies.
            status = asset["classification"]["moderation"]["decision"]
            applied = decision == "purged" or (status is not None and decision != status)
            if applied:
                self._record_decision(asset, decision, None, False)
            else:
                asset["classification"]["moderation"]["pendingReview"] = None
                self._append_history(asset, {
                    "type": "decided", "at": self.now(), "actor": dict(_MOCK_REVIEWER_HISTORY_ACTOR),
                    "decision": decision, "previousDecision": status, "applied": False, "note": None,
                    "categories": [], "reviewId": waiting["id"], "appealId": None})
            self._review_completed(asset, waiting, decision, applied, [], None, by_reviewer=True)
            self._settle_version(asset)
            return Asset(self._published(asset))

    def _published(self, asset: Mapping[str, Any]) -> dict[str, Any]:
        """A stored asset as the API returns it, with its ``sequence`` as it is now: the
        ``resource.sequence`` of its latest event, or 0 before its first. The mock keeps each asset's
        sequence itself rather than in ``database_storage``, so every asset leaving the mock passes
        through here or :meth:`_publish_assets`."""
        return {**asset, "sequence": self._asset_event_sequences.get(asset["id"], 0)}

    def _publish_assets(self, value: Any) -> None:
        """Give every asset in a response body, at any depth (such as a page's items or a search
        result's ``asset``), its current ``sequence``. The body is the response's own copy."""
        if isinstance(value, list):
            for item in value:
                self._publish_assets(item)
        elif isinstance(value, dict):
            for item in value.values():
                self._publish_assets(item)
            if _is_asset(value):
                value["sequence"] = self._asset_event_sequences.get(value["id"], 0)

    def _record_decision(self, record: dict[str, Any], decision: str, note: str | None, by_api_key: bool,
                         categories: list[str] | None = None, reason: str | None = None) -> None:
        """Apply a reviewer's decision like ``decideAssetManually`` in the API: the status, a
        ``decided`` history entry and the ``review`` that repeats it, then (for ``purged``) the content removal, its history entry and
        its event, then ``asset.<decision>``. A decision through the API is the API key's and
        settles a waiting review, sending ``asset.review-completed``; the test hook's is a
        reviewer's."""
        moderation = record["classification"]["moderation"]
        previous = moderation["decision"]
        # The review a decision settles; the test hook's caller sends its own asset.review-completed.
        waiting = self._pending_review_of(record)
        self._apply_outcome(record, decision, "requested")
        now = self.now()
        # Allowing records no categories or reason.
        categories = [] if decision == "allowed" else list(dict.fromkeys(categories or []))
        reason = None if decision == "allowed" else reason
        given = {"reason": reason} if reason else {}
        actor = _MOCK_API_KEY_ACTOR if by_api_key else _MOCK_REVIEWER_ACTOR
        history_actor = _MOCK_API_KEY_HISTORY_ACTOR if by_api_key else _MOCK_REVIEWER_HISTORY_ACTOR
        # Like the API: the human review queue's decision settles its review, and so does the app's
        # own decision through the API.
        moderation["pendingReview"] = None
        # A decision made before processing finishes settles a review reported before it.
        self._early_reviews.pop(record["id"], None)
        if not by_api_key:
            self._pending_reviews.pop(record["id"], None)
        entry = {"type": "decided", "at": now, "actor": dict(history_actor), "decision": decision,
                 "previousDecision": previous, "applied": True, "note": note, "categories": categories,
                 **given, "reviewId": waiting["id"] if waiting else None, "appealId": None}
        self._append_history(record, entry)
        # Like the API: the applied decision is the reviewer's, and its categories say why it applies.
        moderation.update(decidedBy="reviewer", flaggedCategories=list(categories), review={
            "decision": decision, "categories": list(categories), **given, "note": note, "at": now,
            "actor": dict(history_actor), "reviewId": entry["reviewId"], "appealId": None})
        if decision == "purged":
            self._append_history(record, {"type": "content-removed", "at": now, "actor": dict(history_actor),
                                          "reason": "policy"})
            self._lifecycle_event("asset.content-removed", record, actor=actor)
        event_type, severity, requirement_facts = _decision_event(record, decision)
        self.enqueue_event(event_type, asset_id=record["id"], actor=actor, severity=severity,
                           facts=([
                               *requirement_facts,
                               {"key": "asset-type", "value": record["type"]},
                               {"key": "asset-name", "value": record["name"],
                                "url": f"https://calmlens.com/go/asset/{record['id']}"},
                               *([{"key": "reviewer-name", "value": _API_KEY_REVIEWER_NAME}] if by_api_key else []),
                               *([{"key": "reviewer-categories", "value": categories}] if categories else []),
                               *([{"key": "reason", "value": reason}] if reason else []),
                               {"key": "note", "value": note}]))
        if by_api_key and waiting is not None:
            self._review_completed(record, waiting, decision, True, categories, note, reason=reason)
        self._settle_version(record)

    def _review_completed(self, record: dict[str, Any], review: dict[str, Any], decision: str, applied: bool,
                          categories: list[str], note: str | None, by_reviewer: bool = False,
                          reason: str | None = None) -> None:
        """Settle the waiting review like the API, with ``asset.review-completed``: by the API key,
        or by a reviewer in the queue, who has no name in the mock."""
        self._pending_reviews.pop(record["id"], None)
        self.enqueue_event("asset.review-completed", asset_id=record["id"],
                           actor=_MOCK_REVIEWER_ACTOR if by_reviewer else None, facts=[
            _asset_name_fact(record), {"key": "asset-type", "value": record["type"]},
            {"key": "review-id", "value": review["id"]}, {"key": "decision", "value": decision},
            {"key": "applied-to-asset", "value": applied}, {"key": "reviewer-name", "value": None if by_reviewer else _API_KEY_REVIEWER_NAME},
            *([{"key": "reviewer-categories", "value": categories}] if categories else []),
            *([{"key": "reason", "value": reason}] if reason else []),
            {"key": "note", "value": note}])

    @staticmethod
    def _read_decision(body: dict[str, Any], decisions: Sequence[str]) -> tuple[str, str, list[str] | None, str | None]:
        """A decision on an asset or a post as the API's schema reads it: the decision, note,
        categories and reason."""
        decision = body.get("decision", _ABSENT)
        if decision not in decisions:
            raise _invalid_field("validation/invalid-value", "decision", decision)
        note = body.get("note", _ABSENT)
        if not isinstance(note, str):
            raise _invalid_field("validation/invalid-type", "note", note)
        note = note.strip()
        if not note:
            raise _invalid_field("validation/too-small", "note", note)
        if len(note) > _MAX_DECISION_NOTE_LENGTH:
            raise _invalid_field("validation/too-big", "note", note)
        categories = body.get("categories")
        if categories is not None:
            if not isinstance(categories, list):
                raise _invalid_field("validation/invalid-type", "categories", categories)
            if len(categories) > len(CATEGORIES):
                raise _invalid_field("validation/too-big", "categories", categories)
            for index, category in enumerate(categories):
                if category not in CATEGORIES:
                    raise _invalid_field("validation/invalid-value", f"categories.{index}", category)
            if len(set(categories)) != len(categories):
                raise _invalid_field("validation/invalid-value", "categories", categories)
        reason = body.get("reason", _ABSENT)
        if reason is not _ABSENT:
            _check_enum(reason, "reason", _DECISION_REASONS)
        if decision == "purged" and body.get("confirmPurge") is not True:
            raise _invalid_field("validation/invalid-value", "confirmPurge", body.get("confirmPurge", _ABSENT))
        return decision, note, categories, None if reason is _ABSENT else reason

    def _decide_request(self, asset: dict[str, Any], body: dict[str, Any]) -> dict[str, Any]:
        """``POST /assets/:id/decisions`` as the API validates and applies it. An asset still
        uploading or processing is refused with ``asset/processing``."""
        decision, note, categories, reason = self._read_decision(body, _REVIEW_DECISIONS)
        if asset["upload"]["status"] == "uploading" or asset["classification"]["status"] == "processing":
            raise _Failure(error_codes.ASSET_PROCESSING)
        status = asset["classification"]["moderation"]["decision"]
        if status is None and decision not in ("blocked", "purged"):
            raise _Failure(error_codes.ASSET_DECISION_NOT_ALLOWED)
        if status == decision:
            # Like the API: agreeing with the decision a queued review waits on settles the review,
            # recorded in the history with its note, leaving the decision as it is.
            waiting = self._pending_review_of(asset)
            if waiting is None:
                raise _Failure(error_codes.ASSET_DECISION_UNCHANGED)
            recorded = [] if decision == "allowed" else list(dict.fromkeys(categories or []))
            reason = None if decision == "allowed" else reason
            asset["classification"]["moderation"]["pendingReview"] = None
            self._append_history(asset, {
                "type": "decided", "at": self.now(), "actor": dict(_MOCK_API_KEY_HISTORY_ACTOR),
                "decision": decision, "previousDecision": decision, "applied": False, "note": note,
                "categories": recorded, **({"reason": reason} if reason else {}), "reviewId": waiting["id"], "appealId": None})
            self._review_completed(asset, waiting, decision, False, recorded, note, reason=reason)
            self._settle_version(asset)
            return asset
        if status == "purged" and decision != "blocked":
            raise _Failure(error_codes.ASSET_CONTENT_PURGED)
        self._record_decision(asset, decision, note, True, categories, reason)
        return asset

    def _external_id_holder(self, external_id: str, except_id: str | None = None) -> dict[str, Any] | None:
        """Like the API: the project's asset outside the trash that holds ``external_id``. A trashed
        asset keeps its ``externalId`` but no longer reserves it."""
        return next((a for a in self._project_assets() if a.get("externalId") == external_id
                     and not a.get("trashedAt") and a["id"] != except_id), None)

    def _find_by_external_id(self, external_id: str) -> dict[str, Any]:
        """``GET /projects/:projectId/assets/by-external-id/:externalId``: the asset outside the
        trash with exactly that external ID."""
        asset = self._external_id_holder(external_id)
        if asset is None:
            raise _Failure(error_codes.ASSET_NOT_FOUND)
        return asset

    @staticmethod
    def _review_note(body: Mapping[str, Any]) -> str | None:
        """A review request's ``note`` as the API's schema reads it: trimmed, 1 to 1499 characters."""
        if "note" not in body:
            return None
        note = body["note"]
        if not isinstance(note, str):
            raise _invalid_field("validation/invalid-type", "note", note)
        note = note.strip()
        if not note:
            raise _invalid_field("validation/too-small", "note", note)
        if len(note) > _MAX_DECISION_NOTE_LENGTH:
            raise _invalid_field("validation/too-big", "note", note)
        return note

    @staticmethod
    def _reporter_id(body: Mapping[str, Any]) -> str | None:
        """A report's ``reporterId`` as the API's schema reads it: trimmed, 1 to 256 characters."""
        if "reporterId" not in body:
            return None
        reporter = body["reporterId"]
        if not isinstance(reporter, str):
            raise _invalid_field("validation/invalid-type", "reporterId", reporter)
        reporter = reporter.strip()
        if not reporter:
            raise _invalid_field("validation/too-small", "reporterId", reporter)
        if len(reporter) > 256:
            raise _invalid_field("validation/too-big", "reporterId", reporter)
        return reporter

    def _pending_review_of(self, asset: Mapping[str, Any]) -> dict[str, Any] | None:
        """The review the queue holds for an asset, or ``None`` when none is waiting. A review a
        decision left waiting (``pendingReview``) gets its ID the first time it is read."""
        pending = asset["classification"]["moderation"].get("pendingReview")
        if not pending:
            self._pending_reviews.pop(asset["id"], None)
            return None
        review = self._pending_reviews.get(asset["id"])
        if review is None:
            review = {"id": self.create_id("rev"), "assetId": asset["id"], "reason": pending["reason"],
                      "status": "pending", "note": None, "createdAt": pending["requestedAt"]}
            self._pending_reviews[asset["id"]] = review
        return review

    def _request_review(self, asset: dict[str, Any], note: str | None, reporter_id: str | None,
                        now: int) -> _Answer:
        """``POST /assets/:assetId/review-requests``, like the API: a held asset is ``asset/held``; a
        child asset, and a purged one or one whose content is gone, are ``asset/not-reviewable``
        with that ``reason``. Every report records a ``reported`` history entry and
        ``asset.reported``. A review already waiting (or already reported for an asset with no
        decision yet) is returned with 200 and this report's note; otherwise a ``reported`` review
        is returned with 201. For a decided asset it joins the queue at once: ``pendingReview`` is
        set and a ``review-requested`` entry and ``asset.review-requested`` are recorded, all with
        the API key as their actor. For an asset still uploading, processing or failed, it joins
        only once a decision lands (see :meth:`_queue_early_review`)."""
        if asset["content"].get("safetyHold"):
            raise _Failure(error_codes.ASSET_HELD, details={"hold": "safety"})
        decision = asset["classification"]["moderation"].get("decision")
        undecided = (asset["upload"]["status"] == "uploading"
                     or asset["classification"]["status"] in ("queued", "processing", "failed"))
        reason = ("child-asset" if asset.get("parentId")
                  else None if undecided
                  else "content-unavailable" if decision == "purged" or asset["content"]["status"] == "removed"
                  else None)
        if reason is not None:
            raise _Failure(error_codes.ASSET_NOT_REVIEWABLE, details={"reason": reason})
        waiting = self._early_reviews.get(asset["id"]) if undecided else self._pending_review_of(asset)
        review = waiting or {"id": self.create_id("rev"), "assetId": asset["id"], "reason": "reported",
                             "status": "pending", "note": note, "createdAt": now}
        self._append_history(asset, {"type": "reported", "at": now, "actor": dict(_MOCK_API_KEY_HISTORY_ACTOR),
                                     "reviewId": review["id"], "note": note, "reporterId": reporter_id})
        self.enqueue_event("asset.reported", asset_id=asset["id"], facts=[
            _asset_name_fact(asset), {"key": "asset-type", "value": asset["type"]},
            {"key": "review-id", "value": review["id"]}, {"key": "note", "value": note},
            {"key": "reporter-id", "value": reporter_id}])
        if waiting is not None:
            return _Answer(200, {**waiting, "note": note})
        if undecided:
            # Nothing is queued before the decision: pendingReview stays null.
            self._early_reviews[asset["id"]] = review
            return _Answer(201, review)
        self._pending_reviews[asset["id"]] = review
        asset["classification"]["moderation"]["pendingReview"] = {
            "requestedAt": now, "reason": "reported", "uncertainCategories": []}
        self._append_history(asset, {"type": "review-requested", "at": now,
                                     "actor": dict(_MOCK_API_KEY_HISTORY_ACTOR), "reviewId": review["id"],
                                     "reason": "reported", "uncertainCategories": []})
        self.enqueue_event("asset.review-requested", asset_id=asset["id"], facts=[
            _asset_name_fact(asset), {"key": "asset-type", "value": asset["type"]},
            {"key": "review-id", "value": review["id"]}, {"key": "automated-status", "value": decision},
            {"key": "review-reason", "value": "reported"}, {"key": "uncertain-categories", "value": []}])
        return _Answer(201, review)

    def _lifecycle_event(self, type: str, asset: Mapping[str, Any], *, batch_id: str | None = None,
                         actor: Mapping[str, Any] = _MOCK_API_KEY_ACTOR,
                         replaced_by_asset_id: str | None = None) -> None:
        """An ``asset.trashed``, ``asset.restored``, ``asset.deleted``, ``asset.replaced``,
        ``asset.content-removed`` or ``asset.retried`` event, like the API, with the ``batch-id``
        fact when a batch caused it and ``replaced-by-asset-id`` naming a newer version."""
        name: dict[str, Any] = {"key": "asset-name", "value": asset["name"]}
        if type != "asset.deleted":  # A deleted asset has no portal page to link to.
            name["url"] = f"https://calmlens.com/go/asset/{asset['id']}"
        facts: list[dict[str, Any]] = [name, {"key": "asset-type", "value": asset["type"]}]
        if batch_id is not None:
            facts.append({"key": "batch-id", "value": batch_id})
        if replaced_by_asset_id is not None:
            facts.append({"key": "replaced-by-asset-id", "value": replaced_by_asset_id,
                          "url": f"https://calmlens.com/go/asset/{replaced_by_asset_id}"})
        self.enqueue_event(type, asset_id=asset["id"], actor=actor, facts=(facts))

    # Transport -------------------------------------------------------------------------

    @staticmethod
    def _request_id() -> str:
        return "req_mock_" + uuid.uuid4().hex[:16]

    def _respond(self, status: int, payload: Any = None, headers: Mapping[str, str] | None = None,
                 body: bytes | None = None) -> _Response:
        sent = {"X-Request-Id": self._request_id(), **(headers or {})}
        if body is None:
            body = b"" if payload is None else _json(payload).encode("utf-8")
            if payload is not None:
                sent.setdefault("Content-Type", "application/json")
        sent.setdefault("Content-Length", str(len(body)))
        return _Response(body, status, sent)

    def _failure_response(self, failure: _Failure | CalmLensError, retry_after: float | None = None) -> _Response:
        status = failure.status or error_codes.STATUS_BY_CODE.get(failure.code, 400)
        # Like the API's error body: ``requestId`` is the ``X-Request-Id`` header, and ``details``
        # is always an object.
        request_id = self._request_id()
        headers = {"X-Request-Id": request_id}
        if retry_after is not None:
            headers["Retry-After"] = str(int(retry_after))
        body = {"code": failure.code, "message": failure.message or failure.code, "requestId": request_id,
                "traceId": f"mock-trace-{failure.code}",
                "details": failure.details or {}}
        return self._respond(status, body, headers)

    @staticmethod
    def _operations(method: str, parts: list[str], query: Mapping[str, Any], body: Any, cdn: bool) -> list[str]:
        """The JavaScript client methods that send a request, the one it is recorded under first,
        for ``fail_next_request``."""
        if cdn:
            return ["cdn.getAssetInfo"] if len(parts) >= 4 and parts[3] == "info" else ["cdn.serve"]
        if parts[0] == "projects":
            route = "/".join(parts[2:])
            if route == "events":
                return ["events.list", "events.pages"]
            if route == "lenses":
                return {"GET": ["lenses.list", "lenses.iterate"], "POST": ["lenses.create"]}.get(
                    method, ["lenses.ensure"])
            if route in ("folders", "hash-lists"):
                kind = {"folders": "folders", "hash-lists": "hashLists"}[route]
                return [f"{kind}.list", f"{kind}.iterate"] if method == "GET" else [f"{kind}.create"]
            if route == "authors":
                return ["authors.list"]
            if route == "discussion-imports":
                return ["discussions.import"]
            if route == "posts":
                return ["posts.list", "posts.iterate"]
            if route == "threads":
                return {"GET": ["threads.list", "threads.iterate"], "POST": ["threads.create"]}.get(method, [])
            if route == "domains":
                return ["domains.list", "domains.iterate"] if method == "GET" else ["domains.create"]
            if route == "shared-pages":
                return ["sharedPages.list", "sharedPages.iterate"] if method == "GET" else ["sharedPages.create"]
            if len(parts) == 5 and parts[2] == "authors":
                return {"signals": ["authors.listSignals"], "export": ["authors.export"],
                        "avatar": ["authors.deleteAvatar"], "profile": ["authors.updateProfile"],
                        "sessions": ["authors.endSessions"]}.get(parts[4], [])
            if len(parts) == 4 and parts[2] == "authors":
                return ["authors." + {"GET": "retrieve", "PATCH": "update", "DELETE": "delete"}.get(method, "")]
            if route == "policy":
                return ["policies.retrieveAssigned"] if method == "GET" else ["policies.assign"]
            if route == "uploaders":
                return {"GET": ["uploaders.list", "uploaders.iterate"], "POST": ["uploaders.create"]}.get(
                    method, ["uploaders.ensure"])
            if route == "settings":
                return {"GET": ["projects.retrieveSettings"], "PATCH": ["projects.updateSettings"]}.get(
                    method, ["projects.replaceSettings"])
            if route == "usage":
                return ["projects.retrieveUsage"] if method == "GET" else []
            if route == "metadata-fields":
                return {"GET": ["metadataFields.list"], "POST": ["metadataFields.create"]}.get(
                    method, ["metadataFields.ensure"])
            if len(parts) == 4 and parts[2] == "metadata-fields":
                return ["metadataFields." + {"GET": "retrieve", "PATCH": "update", "DELETE": "delete"}.get(method, "")]
            if route in ("assets/search", "assets/batch"):
                return ["assets." + parts[3]]
            if len(parts) == 5 and parts[2] == "assets" and parts[3] == "by-external-id":
                return ["assets.retrieveByExternalId"]
            if route == "assets":
                if method == "GET":
                    return ["assets.list", "assets.iterate"]
                if query.get("wait") is False:
                    return ["assets.create"]
                content = body.get("content") if isinstance(body, dict) else None
                text = isinstance(content, dict) and "plainText" in content and content.get("type") == "text/plain"
                return ["text.classify"] if text else ["assets.classify"]
            return []
        resource = parts[0]
        suffix = parts[2] if len(parts) > 2 else ""
        by_method = {"GET": "retrieve", "PATCH": "update", "DELETE": "delete"}
        if resource == "policies":
            if len(parts) == 1:
                return ["policies.list", "policies.iterate"] if method == "GET" else ["policies.create"]
            if suffix:
                return {"reset": ["policies.reset"], "upgrade": ["policies.upgrade"],
                        "automatic-updates": ["policies.setAutomaticUpdates"]}.get(suffix, [])
            return ["policies." + by_method.get(method, "")]
        if len(parts) < 2:
            return []
        if resource == "lenses":
            return [] if suffix else ["lenses." + by_method.get(method, "")]
        if resource == "uploaders":
            return [] if suffix else ["uploaders." + by_method.get(method, "")]
        if resource == "domains":
            return [] if suffix else ["domains." + by_method.get(method, "")]
        if resource == "shared-pages":
            return [] if suffix else ["sharedPages." + by_method.get(method, "")]
        if resource == "folders":
            return ["folders.move"] if suffix == "move" else ["folders." + by_method.get(method, "")]
        if resource == "hash-lists":
            if suffix == "entries":
                if len(parts) == 4 and method == "DELETE":
                    return ["hashLists.removeEntry"]
                if len(parts) == 3:
                    return ["hashLists.listEntries", "hashLists.iterateEntries"] if method == "GET" else ["hashLists.addEntry"]
                return []
            return ["hashLists." + by_method.get(method, "")]
        if resource == "posts" and suffix == "decisions":
            return ["posts.decide"] if method == "POST" else []
        if resource in ("threads", "posts"):
            return [] if suffix else [f"{resource}." + by_method.get(method, "")]
        if resource != "assets":
            return []
        if not suffix:
            return ["assets.retrieve", "assets.waitForDecision", "events.retrieveAsset"] if method == "GET" \
                else ["assets." + by_method.get(method, "")]
        return {"content": ["assets.removeContent"], "restore": ["assets.restore"], "rollback": ["assets.rollback"],
                "versions": ["assets.listVersions", "assets.iterateVersions"],
                "children": ["assets.listChildren", "assets.iterateChildren"],
                "timeline": ["assets.listTimeline", "assets.iterateTimeline"],
                "similar": ["assets.findSimilar"], "parts": ["assets.uploadPart"], "move": ["assets.move"],
                "classify-features": ["assets.classifyFeatures"], "retry": ["assets.retry"], "complete": ["assets.completeBundle"],
                "decisions": ["assets.decide"], "review-requests": ["assets.requestReview"]}.get(suffix, [])

    def _serve(self, request: TransportRequest, timeout: float) -> _Response:
        if self._completes_processing:
            with self._state_lock:
                self._complete_queued()
        started = time.monotonic()
        data: Any = request.body
        raw: bytes | None = data.read() if hasattr(data, "read") else data
        headers = {name.lower(): value for name, value in request.headers.items()}
        cdn = request.url.startswith(self.cdn_base_url + "/")
        relative = request.url.removeprefix(self.cdn_base_url if cdn else self.base_url)
        url = urlsplit(relative)
        query = _decode_query(parse_qsl(url.query, keep_blank_values=True))
        content_type = headers.get("content-type", "")
        upload = headers.get("x-calmlens-upload", "")
        body: Any = raw
        if raw is not None and content_type == "application/json" and upload not in ("content", "part"):
            body = json.loads(raw)
        elif raw is not None and content_type.lower().startswith("multipart/form-data"):
            # An upload form is recorded as its options and file, when it is one the API can read.
            try:
                options_text, file = _upload_form(raw, content_type)
                body = {"options": json.loads(options_text), "file": file}
            except (_Failure, ValueError):
                pass
        parts = [unquote(p) for p in url.path.strip("/").split("/")]
        operations = self._operations(request.method, parts, query, body, cdn)
        recorded = MockRequest(method=request.method, url=request.url, path="/" + "/".join(parts),
                               query=copy.deepcopy(query), body=copy.deepcopy(body), headers=copy.deepcopy(headers))
        with self._state_lock:
            self._requests.append(recorded)
            error = self._errors.pop(0) if self._errors else None
            pending: _PendingFailure | None = None
            if error is None:
                # The oldest queued failure that matches fails the request, using up one of its times.
                index = next((i for i, queued in enumerate(self._pending_failures)
                              if queued.operation is None or queued.operation in operations), None)
                if index is not None:
                    pending = self._pending_failures[index]
                    pending.remaining -= 1
                    if pending.remaining <= 0:
                        del self._pending_failures[index]
        if isinstance(error, CalmLensError):
            response = self._failure_response(error, error.retry_after)
        elif error is not None:
            raise error
        elif pending is not None:
            failure = pending.failure
            if failure == "transport-error":
                raise ConnectionResetError("Simulated network failure")
            if failure == "timeout":
                raise TimeoutError("The operation timed out.")
            if not isinstance(failure, str):
                raise failure
            response = self._failure_response(_Failure(failure, details=pending.details), pending.retry_after)
        elif cdn:
            api_key = next((v for k, v in headers.items() if k.lower() == "x-api-key"), None)
            response = self._serve_cdn(request.method, url.path, query, api_key == self.api_key)
        else:
            response = self._answer(request, raw, headers, url.path, query, body, parts,
                                    operations[0] if operations else "")
        if not cdn:
            # Like the API's responses, with the time the in-memory API took as its total, so
            # attempts and errors get ``server_timing`` and ``client_overhead_ms`` as live ones do.
            response.headers["Server-Timing"] = f"total;dur={(time.monotonic() - started) * 1000:.3f}"
        with self._state_lock:
            # The recorded request gets the status it was answered with, unless it was cleared.
            for index, sent in enumerate(self._requests):
                if sent is recorded:
                    self._requests[index] = dataclasses.replace(recorded, status=response.status)
        return response

    def _complete_queued(self) -> None:
        """Finish processing every uploaded asset still processing, as :meth:`complete_processing`
        would without a decision, for the ``complete_processing`` mock option. Decides child assets
        before parent bundles so bundles aggregate their children's settled decisions."""
        queued = [asset for asset in self._project_assets()
                  if asset["classification"]["status"] == "processing" and asset["upload"]["status"] == "completed"]
        queued.sort(key=lambda asset: (1 if asset["type"] == "bundle" else 0, asset["createdAt"], asset["id"]))
        for asset in queued:
            if asset["classification"]["status"] == "processing" and asset["upload"]["status"] == "completed":
                self._moderate_stored(asset, "complete")

    def _answer(self, request: TransportRequest, raw: bytes | None, headers: Mapping[str, str], path: str,
                query: dict[str, Any], body: Any, parts: list[str], operation: str) -> _Response:
        """Answer an API request: idempotency, then the route."""
        content_type = next((v for k, v in headers.items() if k.lower() == "content-type"), "")
        upload = next((v for k, v in headers.items() if k.lower() == "x-calmlens-upload"), "")
        # Like the API, every write (POST, PUT, PATCH, DELETE) runs under its key; reads ignore it.
        key = next((v for k, v in headers.items() if k.lower() == "idempotency-key"), None) \
            if request.method not in ("GET", "HEAD") else None
        if key is not None:
            # HTTP stacks trim header values, so the API sees the key without surrounding whitespace.
            key = key.strip(" \t\r\n")
        # Like the API: raw uploads are told apart by their query, type and length, not their bytes,
        # and an upload form by its options and query (which declares its size), not its body.
        form = bool(upload) and content_type.lower().startswith("multipart/form-data")
        options_text: str | None = None
        if form and parts[-1] != "parts":
            try:
                options_text = _upload_form(raw, content_type)[0]
            except _Failure:
                pass  # The route refuses it below.
        fingerprint = _json([request.method, path, sorted(([k, v] for k, v in query.items()), key=str),
                             "multipart/form-data" if form else content_type, upload,
                             None if form else len(raw or b"") if upload else body, options_text])
        # A first part's replay-only check sends the original options with an empty file: it reads
        # the asset that key started, as it is now, and never starts an upload.
        replay_only = next((v for k, v in headers.items() if k.lower() == "idempotency-replay-only"), "") == "true"
        if replay_only and (key is None or upload != "part" or not form or parts[-1] == "parts"
                            or str(query.get("partNumber")) != "1"):
            return self._failure_response(_Failure(error_codes.VALIDATION_INVALID_REQUEST))
        with self._state_lock:
            if key is not None:
                if not _IDEMPOTENCY_KEY.fullmatch(key):
                    return self._failure_response(_Failure(error_codes.IDEMPOTENCY_INVALID_KEY))
                saved = self._idempotent.get(key)
                if saved is not None:
                    if saved[0] != fingerprint:
                        return self._failure_response(_Failure(error_codes.IDEMPOTENCY_KEY_REUSED))
                    if replay_only:
                        stored = self.database_storage.assets.get(json.loads(saved[2])["id"])
                        if stored is None:
                            return self._respond(204)
                        current = copy.deepcopy(stored)
                        self._publish_assets(current)
                        return self._respond(200, current, headers={"Idempotent-Replayed": "true"})
                    return self._respond(saved[1], body=saved[2], headers={
                        "Idempotent-Replayed": "true", "Content-Type": "application/json"})
            if replay_only:
                return self._respond(204)
            try:
                result = copy.deepcopy(self._dispatch(request.method, parts, query,
                                                      body if isinstance(body, dict) and not form else {}, raw,
                                                      upload, content_type))
            except _Failure as failure_response:
                # A failed request frees its idempotency key.
                return self._failure_response(failure_response.for_operation(operation))
            # Like the API: a new folder or hash list is 201 Created, a queued batch 202 Accepted,
            # and deletes answer 200 with an empty object.
            status = {"folders.create": 201, "hashLists.create": 201, "domains.create": 201, "policies.create": 201,
                      "sharedPages.create": 201, "threads.create": 201,
                      "lenses.create": 201, "uploaders.create": 201, "metadataFields.create": 201,
                      "assets.batch": 202}.get(operation, 200)
            if isinstance(result, _Answer):
                status, result = result.status, result.body
            self._publish_assets(result)
            response = self._respond(status, {} if result is None else result)
            if key is not None:
                self._idempotent[key] = (fingerprint, response.status, response.getvalue())
            return response

    # Fake API ----------------------------------------------------------------------------

    # The fake edits stored records as plain dicts.
    def _folder(self, folder_id: str) -> dict[str, Any]:
        folder = self.database_storage.folders.get(folder_id)
        if not folder or folder["projectId"] != self.project_id:
            raise _Failure(error_codes.FOLDER_NOT_FOUND)
        return folder

    def _create_folder(self, name: str, parent_id: str | None, now: int) -> dict[str, Any]:
        folder: dict[str, Any] = {"id": self.create_id("fldr"), "projectId": self.project_id,
                                  "parentId": parent_id, "name": name, "createdAt": now, "updatedAt": now}
        self.database_storage.folders[folder["id"]] = folder
        return folder

    def _folder_at_path(self, folder: Mapping[str, Any], now: int) -> str:
        """The ID of the folder at a checked path from the root, made with those above it when
        ``createIfMissing`` says so."""
        parent_id: str | None = None
        for part in folder["path"].split("/"):
            name = part.strip()
            found = next((item for item in self._project_folders()
                          if item.get("parentId") == parent_id and item["name"] == name), None)
            if found is None:
                if not folder.get("createIfMissing"):
                    raise _Failure(error_codes.FOLDER_NOT_FOUND)
                found = self._create_folder(name, parent_id, now)
            parent_id = found["id"]
        return cast(str, parent_id)

    def _asset(self, asset_id: str, include_trashed: bool = False) -> dict[str, Any]:
        """The project's asset with this ID. Like the API (uzeAssetWithAccessOrThrow), an asset in
        the trash acts as deleted unless ``include_trashed`` asks for it: only the trash's own
        operations (retrieving with ``includeTrashed``, restoring, deleting for good) see it, and
        they check ``assets:trash`` with ``_require_grant``."""
        asset = self.database_storage.assets.get(asset_id)
        if not asset or asset["projectId"] != self.project_id or (asset.get("trashedAt") and not include_trashed):
            raise _Failure(error_codes.ASSET_NOT_FOUND)
        return asset

    def _require_grant(self, action: str, folder_id: str | None) -> None:
        """``auth/permission-denied`` unless the API key holds ``action`` in the folder, as the API's
        permission check refuses it. The mock's default key has no grants and holds every
        permission, as a full-access key does; give it grants to check what a narrower key may do."""
        if self._grants and not self._permits(action, folder_id):
            raise _Failure(error_codes.AUTH_PERMISSION_DENIED, details={"permission": action})

    def _unique(self, name: str, parent_id: str | None, exclude: str | None = None) -> None:
        for folder in self.database_storage.folders.values():
            if folder["projectId"] == self.project_id and folder["id"] != exclude and folder["name"] == name \
                    and folder.get("parentId") == parent_id:
                raise _Failure(error_codes.FOLDER_DUPLICATE_NAME,
                               f'A folder named "{name}" already exists in this location.')

    def _project_assets(self) -> list[dict[str, Any]]:
        return [a for a in self.database_storage.assets.values()
                if a["projectId"] == self.project_id]

    def _project_folders(self) -> list[dict[str, Any]]:
        return [f for f in self.database_storage.folders.values()
                if f["projectId"] == self.project_id]

    def _dispatch(self, method: str, parts: list[str], query: dict[str, Any], body: dict[str, Any],
                  raw: bytes | None, upload: str, content_type: str = "") -> Any:
        if parts[0] == "projects":
            if parts[1] != self.project_id:
                raise _Failure(error_codes.PROJECT_NOT_FOUND)
            return self._dispatch_project(method, parts[2:], query, body, raw, upload, content_type)
        if parts[0] == "policies":
            return self._dispatch_policy(method, parts, query, body)
        resource, identifier = parts[0], parts[1]
        suffix = parts[2] if len(parts) > 2 else ""
        if resource == "assets":
            return self._dispatch_asset(method, identifier, suffix, query, body, raw)
        if resource == "hash-lists":
            if len(parts) > 4 or (len(parts) == 4 and (suffix != "entries" or method != "DELETE")):
                raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")
            return self._dispatch_hash_list(method, identifier, suffix, query, body,
                                            parts[3] if len(parts) == 4 else None)
        if resource in ("threads", "posts"):
            return self._dispatch_discussions(method, parts, query, body)
        if resource == "domains":
            if suffix or method not in ("GET", "PATCH", "DELETE"):
                raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")
            if method == "GET":
                return self._domain(identifier)
            return self._update_domain(identifier, body) if method == "PATCH" else self._delete_domain(identifier)
        if resource == "shared-pages":
            if suffix or method not in ("GET", "PATCH", "DELETE"):
                raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")
            if method == "GET":
                return self._shared_page_view(self._shared_page(identifier))
            return (self._update_shared_page(identifier, body) if method == "PATCH"
                    else self._delete_shared_page(identifier))
        if resource == "lenses" and not suffix:
            return self._dispatch_lens(method, identifier, body)
        if resource == "uploaders":
            if suffix or method not in ("GET", "PATCH", "DELETE"):
                raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")
            if method == "GET":
                return self._find_uploader(identifier)
            return self._update_uploader(identifier, body) if method == "PATCH" else self._delete_uploader(identifier)
        return self._dispatch_folder(method, identifier, suffix, body)

    def _dispatch_project(self, method: str, parts: list[str], query: dict[str, Any], body: dict[str, Any],
                          raw: bytes | None, upload: str, content_type: str = "") -> Any:
        now = self.now()
        resource = parts[0]
        if resource == "events":
            return self._events(query)
        if resource == "lenses":
            if method == "GET":
                return self._page(list(self._mock_lenses.values()), query, ["lenses", self.project_id])
            if method == "POST":
                return self._create_lens(body, now)
            return self._lenses_put(body, now)
        if resource == "uploaders":
            if method == "GET":
                return self._list_uploaders(query)
            if method == "POST":
                return self._create_uploader(body)
            return self._ensure_uploaders(body)
        if resource == "settings":
            if method == "PATCH":
                return self._update_project_settings(body)
            return self._project_settings_view() if method == "GET" else self._replace_project_settings(body)
        if resource == "usage":
            if method != "GET" or len(parts) > 1:
                raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")
            return self._project_usage_view(query, now)
        if resource == "metadata-fields":
            if len(parts) > 1:
                if len(parts) > 2 or method not in ("GET", "PATCH", "DELETE"):
                    raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")
                if method == "GET":
                    return self._get_metadata_field(parts[1])
                if method == "PATCH":
                    return self._update_metadata_field(parts[1], body)
                return self._delete_metadata_field(parts[1], query)
            if method == "GET":
                return self._metadata_fields_view()
            if method == "POST":
                return self._create_metadata_field(body)
            return self._ensure_metadata_fields(body)
        if resource == "folders":
            if method == "GET":
                return self._folders_list(query)
            name = _folder_name(body.get("name", _ABSENT))
            if body.get("parentId"):
                self._folder(body["parentId"])
            self._unique(name, body.get("parentId"))
            return self._create_folder(name, body.get("parentId"), now)
        if resource == "policy":
            self._ensure_policies()
            if method == "GET":
                return self._policy_view(self._find_policy(cast(str, self._project_policy_id)))
            policy = self._find_policy(str(body.get("policyId")))
            self._project_policy_id = policy["id"]
            return self._policy_view(policy)
        if resource == "authors":
            if len(parts) == 1:
                if method != "GET":
                    raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /authors")
                return self._list_authors(query)
            if len(parts) == 3 and parts[2] == "signals" and method == "GET":
                # The mock records no bot or spam signals: a known author has none.
                _bounded_int(query.get("pageSize", 50), "pageSize", 100, coerce=True)
                self._author(parts[1])
                return {"items": []}
            if len(parts) == 3 and parts[2] == "export" and method == "GET":
                return self._export_author(parts[1])
            if len(parts) == 3 and parts[2] == "avatar" and method == "DELETE":
                # The mock keeps no pictures, so there is none to remove.
                return self._author_view(self._author(parts[1]))
            if len(parts) == 3 and parts[2] == "profile" and method == "PATCH":
                return self._update_author_profile(parts[1], body)
            if len(parts) == 3 and parts[2] == "sessions" and method == "DELETE":
                # The mock keeps no comments sessions, so there is none to end.
                self._author(parts[1])
                return {}
            if len(parts) > 2 or method not in ("GET", "PATCH", "DELETE"):
                raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")
            if method == "GET":
                return self._author_view(self._author(parts[1]))
            if method == "PATCH":
                return self._update_author(parts[1], body)
            self._delete_author(parts[1])
            return None
        if len(parts) == 1:
            if resource == "discussion-imports" and method == "POST":
                return self._import_discussions(self.project_id, body)
            if resource == "posts" and method == "GET":
                return self._list_posts(self.project_id, query)
            if resource == "threads" and method == "GET":
                return self._list_threads(self.project_id, query)
            if resource == "threads" and method == "POST":
                return self._create_thread(self.project_id, body)
        if resource == "domains":
            if len(parts) > 1 or method not in ("GET", "POST"):
                raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")
            return self._list_domains(query) if method == "GET" else self._create_domain(body)
        if resource == "shared-pages":
            if len(parts) > 1 or method not in ("GET", "POST"):
                raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")
            return self._list_shared_pages(query) if method == "GET" else self._create_shared_page(body)
        if resource == "hash-lists":
            if method == "GET":
                lists = [h for h in self.database_storage.hash_lists.values()
                         if h["projectId"] == self.project_id]
                return self._page(lists, query, ["hash-lists", self.project_id])
            return self._create_hash_list(body, now)
        suffix = parts[1] if len(parts) > 1 else ""
        if len(parts) == 3 and suffix == "by-external-id" and method == "GET":
            return self._find_by_external_id(parts[2])
        if suffix == "batch":
            return self._batch(body, now)
        if suffix == "search":
            return self._search(query)
        if not suffix and method == "GET":
            return self._list_assets(query)
        return self._create_asset(upload, content_type, query, body, raw, now)

    def _list_assets(self, query: dict[str, Any]) -> dict[str, Any]:
        uploader_id = query.get("uploaderId")
        # Like the API (listedAssetCondition): the trash is left out unless ``trashed=true`` lists
        # only it, and previous versions, replaced by a newer upload with their external ID, never are.
        trashed = query.get("trashed", False)
        if not isinstance(trashed, bool):
            raise _invalid_field("validation/invalid-type", "trashed", trashed)
        has_folder_filter = "folderId" in query
        raw_folder_id = query.get("folderId")
        folder_filter: str | None = None
        if has_folder_filter:
            if raw_folder_id not in (None, "null", ""):
                if not isinstance(raw_folder_id, str):
                    raise _invalid_field("validation/invalid-type", "folderId", raw_folder_id)
                if not _FOLDER_ID_PATTERN.fullmatch(raw_folder_id):
                    raise _invalid_field("validation/invalid-format", "folderId", raw_folder_id)
                self._folder(raw_folder_id)
                folder_filter = raw_folder_id
        accept = _parse_accept(query.get("accept"))
        # Like the API (trashListCondition): the trash lists only the folders where the key holds
        # ``assets:trash``, and is refused when it holds it nowhere.
        if trashed and self._grants and not any("assets:trash" in g["actions"] for g in self._grants):
            raise _Failure(error_codes.AUTH_PERMISSION_DENIED, details={"permission": "assets:trash"})
        assets = [a for a in self._project_assets()
                  if bool(a.get("trashedAt")) == trashed and not a.get("replacedByAssetId")
                  and (not trashed or not self._grants or self._permits("assets:trash", a.get("folderId")))
                  and (not uploader_id or a.get("uploaderId") == uploader_id)
                  and (not has_folder_filter or a.get("folderId") == folder_filter)
                  and (accept is None or _is_file_accepted((a.get("content") or {}).get("format"), accept))]
        page_query = {k: v for k, v in query.items() if k not in ("uploaderId", "trashed", "folderId", "accept")}
        return self._page(assets, page_query, [self.project_id, query.get("filter"), uploader_id, trashed,
                                               [has_folder_filter, folder_filter], accept])

    def _list_uploaders(self, query: dict[str, Any]) -> dict[str, Any]:
        return self._page(list(self._uploaders.values()), query, ["uploaders", self.project_id],
                          default=[{"field": "createdAt", "direction": "asc"}])

    def _folders_list(self, query: dict[str, Any]) -> dict[str, Any]:
        """Like the API: one keyset page of a parent's child folders, optionally matching ``search``,
        by ``name`` ascending unless ``sort`` (one field, ``name`` or ``createdAt``) says otherwise,
        with an ``id`` tie-breaker, and the ancestors of the listed folders."""
        everything = self._project_folders()
        search = query.get("search")
        found = [f for f in everything
                 if f.get("parentId") == query.get("parentId")
                 and (not search or str(search).lower() in f["name"].lower())]
        result = self._page(found, query, [self.project_id, query.get("parentId"), search],
                            fields=("name", "createdAt"), most=1, default=[{"field": "name", "direction": "asc"}])
        page = result["items"]
        ids = list(dict.fromkeys([*([query["parentId"]] if query.get("parentId") else []),
                                  *(f["id"] for f in page)]))
        by_id = {f["id"]: f for f in everything}
        for identifier in ids:  # Grows while it runs, adding each ancestor.
            parent = by_id.get(identifier, {}).get("parentId")
            if parent and parent not in ids:
                ids.append(parent)
        page_ids = {f["id"] for f in page}
        result["ancestors"] = [f for f in everything if f["id"] in ids and f["id"] not in page_ids]
        return result

    @staticmethod
    def _upload_fields(upload: str, content_type: str, query: dict[str, Any], body: dict[str, Any],
                       raw: bytes | None) -> tuple[dict[str, Any], bytes | None, bool, bool, Any]:
        """The fields of ``POST .../assets`` like the API reads them: from the JSON body (text and
        URLs) or an upload form's options (files), refusing asset fields in the query. Returns the
        fields with ``contentType``, the content's bytes (None for a URL), whether it is a first
        part, whether it is final and the declared total size."""
        in_query = [key for key in _UPLOAD_OPTION_KEYS if key in query]
        if in_query:
            raise _Failure(error_codes.UPLOAD_OPTIONS_IN_QUERY, "Send the asset's fields in the request body", 400,
                           {"fields": in_query})
        # The X-CalmLens-Upload header picks the mode: absent is a JSON body, "content" an upload
        # form with the whole file and "part" one with the first part of a multipart upload.
        if upload not in ("content", "part"):
            fields = {k: v for k, v in body.items() if k not in ("content", "part", "sizeInBytes", "totalSizeInBytes")}
            text = body.get("content", body.get("part"))
            if text is None:
                if not isinstance(body.get("name", _ABSENT), str):
                    raise _invalid_field("validation/invalid-type", "name", body.get("name", _ABSENT))
                return fields, None, False, True, None
            # As the API does, ``content`` text without a type is ``text/plain``; a part needs its type.
            mime = text.get("type", "text/plain" if "content" in body else _ABSENT) if isinstance(text, dict) else None
            where = "content" if "content" in body else "part"
            if not isinstance(text, dict):
                raise _invalid_field("validation/invalid-value", where, text)
            if not isinstance(text.get("plainText", _ABSENT), str):
                raise _invalid_field("validation/invalid-type", f"{where}.plainText", text.get("plainText", _ABSENT))
            if not isinstance(mime, str):
                raise _invalid_field("validation/invalid-type", f"{where}.type", mime)
            if where == "content" and not re.search(r"\S", text["plainText"]):
                raise _invalid_field("validation/invalid-format", "content.plainText", text["plainText"])
            if not isinstance(body.get("name", _ABSENT), str):
                raise _invalid_field("validation/invalid-type", "name", body.get("name", _ABSENT))
            part = body.get("part")
            final = not isinstance(part, dict) or part.get("isFinal") is True
            return ({**fields, "contentType": mime}, text["plainText"].encode("utf-8"), part is not None,
                    final, body.get("totalSizeInBytes"))
        options_text, file = _upload_form(raw, content_type)
        try:
            options = json.loads(options_text)
        except ValueError:
            options = None
        if not isinstance(options, dict):
            raise _Failure(error_codes.UPLOAD_PAYLOAD_INVALID, "The options part must be a JSON object with the asset's fields")
        unknown = next((key for key in options if key not in _UPLOAD_OPTION_KEYS), None)
        if unknown is not None:
            raise _invalid_field("validation/unknown-field", "", options, unknown)
        if not isinstance(options.get("name", _ABSENT), str):
            raise _invalid_field("validation/invalid-type", "name", options.get("name", _ABSENT))
        if "altText" in options and options["altText"] is not None and not isinstance(options["altText"], str):
            raise _invalid_field("validation/invalid-type", "altText", options["altText"])
        multipart = upload == "part"
        return ({**options, "contentType": query.get("contentType", "")}, file, multipart,
                not multipart or bool(query.get("isFinal")), query.get("totalSizeInBytes"))

    def _assert_valid_metadata(self, metadata: Any) -> None:
        _check_metadata(metadata)
        if not isinstance(metadata, (dict, list)) or not self._metadata_field_list:
            return
        fields_by_id = {field["id"]: field for field in self._metadata_field_list}
        issues: list[dict[str, str]] = []
        for key, value in _clean_metadata(metadata).items():
            field = fields_by_id.get(key)
            if field is None:
                continue
            path = f"metadata.{key}"
            kind = field["type"]
            if kind == "string":
                if not isinstance(value, str):
                    issues.append({"path": path, "message": f"Expected a string for {key}",
                                   "code": "validation/invalid-type"})
            elif kind == "number":
                if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
                    issues.append({"path": path, "message": f"Expected a finite number for {key}",
                                   "code": "validation/invalid-type"})
            elif kind == "boolean":
                if not isinstance(value, bool):
                    issues.append({"path": path, "message": f"Expected a boolean for {key}",
                                   "code": "validation/invalid-type"})
            elif kind == "date":
                if not isinstance(value, str):
                    issues.append({"path": path, "message": f"Expected an ISO-8601 date string for {key}",
                                   "code": "validation/invalid-type"})
                elif not _is_valid_iso_date(value):
                    issues.append({"path": path, "message": f"Expected a valid ISO-8601 date for {key}",
                                   "code": "validation/invalid-value"})
            elif kind == "select":
                if not isinstance(value, str):
                    issues.append({"path": path, "message": f"Expected a string for {key}",
                                   "code": "validation/invalid-type"})
                elif value not in field["allowedValues"]:
                    allowed = ", ".join(field["allowedValues"])
                    issues.append({"path": path,
                                   "message": f"Expected one of the allowed values for {key}: {allowed}",
                                   "code": "validation/invalid-value"})
            elif kind == "url":
                if not isinstance(value, str):
                    issues.append({"path": path, "message": f"Expected a URL string for {key}",
                                   "code": "validation/invalid-type"})
                elif not _is_valid_http_url(value):
                    issues.append({"path": path, "message": f"Expected an HTTP or HTTPS URL for {key}",
                                   "code": "validation/invalid-value"})
        if issues:
            message = f"{issues[0]['path']}: {issues[0]['message']}" if len(issues) == 1 \
                else f"The request has {len(issues)} problems; details.issues lists each."
            raise _Failure(error_codes.VALIDATION_INVALID_REQUEST, message, details={"issues": issues})

    def _create_asset(self, upload: str, content_type: str, query: dict[str, Any], body: dict[str, Any],
                      raw: bytes | None, now: int) -> dict[str, Any]:
        options, content, multipart, final, total = self._upload_fields(upload, content_type, query, body, raw)
        _check_processing_options(options.get("processingOptions"))
        _check_upload_folder(options)
        # Like the API's schema, the sizes and a first part's number are whole numbers from 1, read
        # as numbers (in the query of an upload form, or the JSON body).
        sizes = query if upload in ("content", "part") else body
        for name in ("sizeInBytes", "totalSizeInBytes"):
            if sizes.get(name) is not None:
                checked = _bounded_int(sizes[name], name, None, coerce=True)
                if name == "totalSizeInBytes":
                    total = checked
        if multipart:
            # Like the API, a first part must be part 1: later parts go to uploadPart.
            part = body.get("part") if upload not in ("content", "part") else None
            where, sent = (("part.partNumber", part.get("partNumber", 1)) if isinstance(part, dict)
                           else ("partNumber", query.get("partNumber", 1)))
            if _bounded_int(sent, where, None, coerce=True) != 1:
                raise _Failure(error_codes.UPLOAD_USE_UPLOAD_PART)
        parent_id = options.get("parentId")
        if parent_id is not None:
            # Like the API's schema, parentId is an asset ID.
            if not isinstance(parent_id, str):
                raise _invalid_field("validation/invalid-type", "parentId", parent_id)
            if not _ASSET_ID_PATTERN.fullmatch(parent_id):
                raise _invalid_field("validation/invalid-format", "parentId", parent_id)
        is_bundle = "type" in options
        if is_bundle and options["type"] != "bundle":
            raise _invalid_field("validation/invalid-value", "type", options["type"])
        sent = options
        options = self._apply_uploader(options, total if total is not None or content is None else len(content))
        if options.get("policyId") and parent_id is None:
            self._find_policy(options["policyId"])
        existing = self._existing_asset(options, whole=not multipart and not is_bundle)
        if existing is not None:
            return existing
        if is_bundle and parent_id is not None:
            # Like the API (privatePostUploadAsset.ts), a bundle can't be a sub-asset of another.
            raise _Failure(error_codes.BUNDLE_NESTED)
        if parent_id is not None:
            options = self._as_bundle_sub_asset(sent, options)
        # A URL upload fetches the URL: a served URL's content is stored and typed by its content
        # type, as an upload of those bytes would be; an HTML page is a website, as any other URL.
        served = self._served_urls.get(_served_url_key(options["url"]) or "") if "url" in options else None
        if served is not None and _infer_asset_type(served[1]) != "website":
            content = served[0]
            options = {**options, "contentType": served[1]}
        self._assert_valid_metadata(options.get("metadata"))
        if "altText" in options and options["altText"] is not None and not isinstance(options["altText"], str):
            raise _invalid_field("validation/invalid-type", "altText", options["altText"])
        mime = options.get("contentType", "")
        if content is not None and not (isinstance(mime, str) and _is_accepted_upload_mime_type(mime)):
            # Like the API: an upload of a type CalmLens can't moderate is refused before it is stored.
            refused = _invalid_upload_mime_type(mime)
            raise _Failure(refused.code, refused.message, details=refused.details)
        kind = ("bundle" if is_bundle else _infer_asset_type(served[1]) if served is not None
                else _url_asset_type(options["url"]) if "url" in options else _infer_asset_type(mime))
        size = None if content is None else len(content)
        if size is not None:
            # Like the API, the type's limit applies to the declared total of an upload in parts, or
            # else to what has arrived.
            limited = self._type_size_failure(mime, total if multipart and total is not None else size, multipart)
            if limited is not None:
                raise limited
        if multipart:
            # Like the API, a declared total is checked before anything is stored, then a single
            # final part is checked as the whole upload.
            failure = (self._image_size_error(kind, total) if total is not None else None) or (
                (self._total_size_error(total, cast(int, size), True) or self._image_size_error(kind, cast(int, size)))
                if final else self._total_size_error(total, cast(int, size), False))
            if failure:
                raise self._size_failure(failure)
        if content is not None:
            declared = body.get("sizeInBytes") if upload not in ("content", "part") else query.get("sizeInBytes")
            self._check_payload_size(_query_number(declared), len(content), multipart, final)
        checksum = total_checksum = part_size = None
        if content is not None and upload in ("content", "part"):
            checksum, total_checksum = _sent_sha256(query, "sha256"), _sent_sha256(query, "totalSha256")
            _check_sha256(checksum, "part", content)
            if multipart and final:
                _check_sha256(total_checksum, "file", content)
            elif multipart and query.get("parallelParts") is True:
                if total is None or query.get("sizeInBytes") is None:
                    raise _Failure(error_codes.UPLOAD_PAYLOAD_INVALID)
                if total <= len(content):
                    raise _Failure(error_codes.UPLOAD_SIZE_MISMATCH)
                part_size = len(content)
        if options.get("folder") and parent_id is None:
            options = {**options, "folderId": self._folder_at_path(options["folder"], now)}
        elif options.get("folderId"):
            self._folder(options["folderId"])
        external_id, version_external_id = self._resolve_overwrite_external_id(options)
        # ``wait=false`` queues the upload; ``wait=true`` waits for its decision. A bundle's sub-assets are
        # always queued: their bundle answers for them.
        queue = query.get("wait") is False or parent_id is not None
        processing_options = options.get("processingOptions")
        if not isinstance(processing_options, dict):
            processing_options = {}
        if processing_options.get("retainContent") is None:
            processing_options = {**processing_options, "retainContent": self._project_settings_view()["settings"]["retainContent"]}
        keep = processing_options.get("retainContent") is True
        context = options.get("context")
        context_items = self._select_context(
            context["items"] if isinstance(context, dict) and isinstance(context.get("items"), list) else [],
            context.get("description") if isinstance(context, dict) else None)
        # Fields the API returns as null when they are not set.
        asset: dict[str, Any] = {
            "id": self.create_id("asset"), "projectId": self.project_id, "parentId": parent_id, "parentPages": [],
            "folderId": options.get("folderId"), "uploaderId": options.get("uploaderId"),
            "policyId": options.get("policyId"),
            "createdAt": now, "updatedAt": now, "name": options.get("name"),
            "externalId": external_id, "externalUrl": options.get("url", options.get("externalUrl")), "type": kind,
            "trashedAt": None, "versionExternalId": version_external_id, "previousAssetId": None,
            "replacedByAssetId": None,
            "metadata": _clean_metadata(options.get("metadata")), "authorId": options.get("authorId"),
            # Like the API, only the posts CalmLens uses are kept, and only while the content is held.
            "context": context_items,
            "tags": options.get("tags") or [],
            # Like the API, automatic tags and alt text are empty until automatic tagging runs, when
            # the asset is decided (see :meth:`_with_auto_tags`), unless supplied on upload.
            "autoTags": [],
            "altText": options["altText"].strip() or None if isinstance(options.get("altText"), str) else None,
            "autoTaggingStatus": "pending" if self._asks_for_auto_tagging(processing_options) else None,
            "visibility": options.get("visibility") or "private",
            # Like the API, an open bundle takes sub-assets for an hour; every other asset has no bundle state.
            "bundle": {"status": "open", "expiresAt": now + _BUNDLE_OPEN_MS} if is_bundle else None,
            "content": {"status": "stored" if keep else "temporary", "removalReason": None, "updatedAt": now,
                        "safetyHold": None, "format": mime or None, "extension": None, "sizeInBytes": size,
                        "checksums": None,
                        # The mock decodes nothing, so the file's own details are unknown.
                        "width": None, "height": None, "durationSeconds": None, "pageCount": None,
                        "perceptualHash": None, "perceptualHashQuality": None, "metadata": None,
                        # Like the API, the rendered file and preview come with processing.
                        "extractedText": None, "maskedText": None, **_NO_RENDERING},
            "upload": {"status": "completed" if final else "uploading", "updatedAt": now,
                       "partsReceived": None if final else 1,
                       "expiresAt": None if final else now + _UPLOAD_EXPIRY_MS},
            # An open bundle waits until it is completed.
            "classification": {"status": "processing" if final and not is_bundle else "queued",
                               "failureReason": None, "updatedAt": now,
                               # The mock never reads test inputs.
                               "completedAt": None, "progress": None, "testInput": False,
                               # Like the API, every moderation field is null until moderation decides.
                               "moderation": {"decision": None, "history": [], "decidedBy": None,
                                              "flaggedCategories": [], "masked": False, "automated": None, "review": None,
                                              "pendingReview": None, "regions": [],
                                              "raw": None, "timeline": None},
                               # A feature's result is null until it has run.
                               "ocr": None, "personDetection": None, "faceDetection": None,
                               "linkDetection": None},
        }
        self._processing_options[asset["id"]] = processing_options
        # Like the API (UploadAuthor.ts), the response reports the author's status as the upload
        # arrived: ``active`` for an author not seen before, and once a status's ``statusUntil`` passes.
        author = self._upload_author(asset["authorId"]) if asset["authorId"] else None

        def with_author(response: dict[str, Any]) -> dict[str, Any]:
            return {**response, "author": author} if author is not None else response
        if asset["authorId"]:
            self._touch_author(asset["authorId"], now)
        if is_bundle:
            self.database_storage.assets[asset["id"]] = asset
            self._record_uploaded(asset)
            return with_author(asset)
        if not final:
            self._uploads[asset["id"]] = {"queue": queue, "total": total, "totalSha256": total_checksum,
                                          "partSize": part_size, "checksums": {1: checksum}}
            self.database_storage.assets[asset["id"]] = asset
            self.image_storage.content[asset["id"]] = {"type": mime, "parts": {1: content or b""}}
            return with_author(asset)
        if content is not None:
            asset["content"].update(_mock_rendering(asset, False))
        # Like the API: moderated as uploaded, then stored and recorded as uploaded and decided.
        decision = self._decision_for(asset, "upload", queue, content)
        self.database_storage.assets[asset["id"]] = asset
        if content is not None:
            self.image_storage.content[asset["id"]] = {"type": mime, "parts": {1: content}}
        if decision.status != "pending":
            self._decided(asset, decision)
        self._record_uploaded(asset)
        self._record_processing_events(asset, decision)
        self._settle_version(asset)
        return with_author(asset)

    def _as_bundle_sub_asset(self, sent: Mapping[str, Any], options: dict[str, Any]) -> dict[str, Any]:
        """An upload joining the open bundle ``parentId`` names, as the API takes one (Bundles.ts,
        resolveBundleForSubAsset, and privatePostUploadAsset.ts): one of the project's bundles, still
        open, with room for another sub-asset; the fields the upload sent (``sent``) may not set its
        external ID, overwrite, returnExisting, folder, visibility or policy. The sub-asset takes the bundle's
        folder, visibility and policy, and its author unless it names its own."""
        parent_id = options["parentId"]
        bundle = self.database_storage.assets.get(parent_id)
        if bundle is None or bundle["projectId"] != self.project_id or bundle.get("trashedAt"):
            raise _Failure(error_codes.ASSET_NOT_FOUND, details={"assetId": parent_id})
        if bundle["type"] != "bundle":
            raise _Failure(error_codes.BUNDLE_NOT_A_BUNDLE)
        status = (bundle.get("bundle") or {}).get("status")
        if status != "open":
            raise _Failure(error_codes.BUNDLE_CLOSED, details={"status": status})
        if sum(1 for asset in self._project_assets() if asset.get("parentId") == bundle["id"]) >= _MAX_BUNDLE_SUB_ASSETS:
            raise _Failure(error_codes.BUNDLE_TOO_MANY_SUB_ASSETS, details={"limit": _MAX_BUNDLE_SUB_ASSETS})
        for name in ("externalId", "overwrite", "returnExisting", "folderId", "folder", "visibility", "policyId"):
            value = sent.get(name)
            if value is not None and value is not False:
                raise _Failure(error_codes.BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, details={"field": name})
        return {**options, "folderId": bundle.get("folderId"), "visibility": bundle["visibility"],
                "policyId": bundle.get("policyId"), "authorId": options.get("authorId") or bundle.get("authorId")}

    def _complete_bundle(self, bundle: dict[str, Any], now: int) -> dict[str, Any]:
        """``POST /assets/:assetId/complete``, as the API completes a bundle (Bundles.ts,
        completeBundle): one that is still open and has a sub-asset. It takes no more sub-assets and is
        ``processing`` until its decision; the mock decides it as any processing asset, with
        :meth:`complete_processing` or the ``complete_processing`` mock option."""
        if bundle["type"] != "bundle":
            raise _Failure(error_codes.BUNDLE_NOT_A_BUNDLE)
        status = (bundle.get("bundle") or {}).get("status")
        if status != "open":
            raise _Failure(error_codes.BUNDLE_CLOSED, details={"status": status})
        if not any(asset.get("parentId") == bundle["id"] for asset in self._project_assets()):
            raise _Failure(error_codes.BUNDLE_EMPTY)
        bundle["bundle"] = {**bundle["bundle"], "status": "completed"}
        bundle["classification"] = {**bundle["classification"], "status": "processing", "updatedAt": now}
        bundle["updatedAt"] = now
        if self._completes_processing:
            self._complete_bundle_children(bundle["id"])
            self._moderate_stored(bundle, "complete")
        return bundle

    def _upload_author(self, author_id: str) -> dict[str, Any]:
        """The status an upload's response reports for its author (UploadAuthor.ts, ``statusOf``)."""
        author = self._project_authors().get(author_id)
        if author is None or (author["statusUntil"] is not None and author["statusUntil"] <= self.now()):
            return {"status": "active", "statusUntil": None}
        return {"status": author["status"], "statusUntil": author["statusUntil"]}

    def _apply_uploader(self, options: dict[str, Any], size: int | None) -> dict[str, Any]:
        """An API-key upload through an uploader, as the API applies it: the uploader gives the folder and
        visibility, which the upload can't change, and the processing options unless the upload sets
        its own, and refuses types and sizes it doesn't accept."""
        uploader_id = options.get("uploaderId")
        if not uploader_id:
            return options
        uploader = next((uploader for uploader in self._uploaders.values() if uploader["id"] == uploader_id), None)
        if uploader is None:
            raise _Failure(error_codes.UPLOADER_NOT_FOUND)
        if not uploader["enabled"]:
            raise _Failure(error_codes.UPLOADER_DISABLED)
        # An upload through an uploader takes its project.
        settings = self._project_settings_view()["settings"]
        if uploader["folderId"] and options.get("folderId") and options["folderId"] != uploader["folderId"]:
            raise _Failure(error_codes.UPLOADER_FIELD_NOT_ALLOWED, details={"field": "folderId"})
        if uploader["folderId"] and options.get("folder"):
            raise _Failure(error_codes.UPLOADER_FIELD_NOT_ALLOWED, details={"field": "folder"})
        if options.get("visibility") and options["visibility"] != uploader["visibility"]:
            raise _Failure(error_codes.UPLOADER_FIELD_NOT_ALLOWED, details={"field": "visibility"})
        # Like the API, replacing an asset by external ID is the uploader's to allow.
        if options.get("overwrite") and not uploader["allowOverwrite"]:
            raise _Failure(error_codes.UPLOADER_FIELD_NOT_ALLOWED, details={"field": "overwrite"})
        allowed = uploader["allowedContentTypes"]
        mime = options.get("contentType")
        if allowed and mime is not None and not _is_file_accepted(mime, allowed):
            raise _Failure(error_codes.UPLOAD_UNSUPPORTED_TYPE, details={
                "source": "uploader", "contentType": mime, "allowedContentTypes": allowed})
        limits = [(kind, own.get("maxSizeInBytes")) for kind, own in (uploader["byType"] or {}).items()]
        limit = largest_by_file_type(limits, mime or "") or uploader["maxSizeInBytes"]
        if limit and size is not None and size > limit:
            raise _Failure(error_codes.UPLOAD_TOO_LARGE, details={"limitBytes": limit, "source": "uploader"})
        own = options.get("processingOptions")
        processing = _merge_patch(uploader["processingOptions"], _merge_patch({}, own or {}))
        # Like the API: the uploader's folder, else the one the upload names, else the project's default.
        return {**options,
                "folderId": uploader["folderId"] or options.get("folderId") or settings.get("defaultFolderId"),
                "visibility": uploader["visibility"],
                "processingOptions": processing}

    @staticmethod
    def _check_payload_size(declared: Any, received: int, multipart: bool, final: bool) -> None:
        """Like the API: a declared ``sizeInBytes`` must be the size of the payload that came with
        it, and a part other than the final one must be at least 5 MiB. Refused before anything is
        stored."""
        if declared is not None and declared != received:
            raise _Failure(error_codes.UPLOAD_PAYLOAD_INVALID, "sizeInBytes must match the upload payload size")
        if multipart and not final and received < 5 * _MIB:
            raise _Failure(error_codes.UPLOAD_PAYLOAD_INVALID,
                           "Multipart upload parts must be at least 5MiB except the final part.")

    @staticmethod
    def _type_size_failure(mime: Any, size: int, in_parts: bool) -> _Failure | None:
        """``upload/too-large`` for content over the API's limit for its type: in one request, images
        up to 10 MiB, audio and video up to 50 MiB and other files up to 5,000 MiB; in parts, audio
        and video up to 2 GiB (images in parts are held to 20 MiB by ``_image_size_error``). However
        it is sent, a PDF can be up to 2,000 MiB and another document up to 50 MiB."""
        normalized = _normalize_upload_mime_type(mime) if isinstance(mime, str) else ""
        if normalized == "application/pdf":
            limit, message = 2000 * _MIB, "PDFs can be at most 2,000 MiB"
        elif normalized in UPLOAD_MIME_DOCUMENTS:
            limit, message = 50 * _MIB, "Documents other than PDFs can be at most 50 MiB"
        elif normalized.startswith("image/"):
            if in_parts:
                return None
            limit, message = 10 * _MIB, "Images uploaded in one request can be at most 10 MiB; upload larger images in parts"
        elif normalized.startswith(("audio/", "video/")):
            limit = (2 * 1024 if in_parts else 50) * _MIB
            message = "Audio and video files can be at most 50 MiB in one request, or 2 GiB in parts"
        else:
            limit, message = 5000 * _MIB, "Files can be at most 5,000 MiB"
        if size <= limit:
            return None
        return _Failure(error_codes.UPLOAD_TOO_LARGE, message, details={"limitBytes": limit, "source": "plan"})

    @staticmethod
    def _image_size_error(kind: str, size: int) -> str | None:
        """Like the API: image uploads in parts total at most 20 MiB."""
        return error_codes.UPLOAD_TOO_LARGE if kind == "image" and size > 20 * _MIB else None

    @staticmethod
    def _size_failure(code: str) -> _Failure:
        """The failure for a size error code, with the limit ``upload/too-large`` carries."""
        if code == error_codes.UPLOAD_TOO_LARGE:
            return _Failure(code, details={"limitBytes": 20 * _MIB, "source": "plan"})
        return _Failure(code)

    @staticmethod
    def _total_size_error(total: int | None, received: int, final: bool) -> str | None:
        """Like the API: the parts may not overshoot a declared total, and must reach it at the end."""
        if total is None:
            return None
        return error_codes.UPLOAD_SIZE_MISMATCH if received > total or (final and received != total) else None

    def _decision_for(self, asset: dict[str, Any], trigger: MockModerationTrigger, queued: bool,
                      data: bytes | None | Literal[False] = False) -> MockDecision:
        """Ask ``moderate`` how to decide ``asset``, with its content: ``data`` when the caller has
        it, otherwise the stored parts in order (none once the content is removed)."""
        if data is False:
            stored = None if asset["content"]["status"] == "removed" else self.image_storage.content.get(asset["id"])
            data = b"".join(part for _, part in sorted(stored["parts"].items())) if stored else None
        text = data.decode("utf-8", "replace") if data is not None and asset["type"] == "plaintext-document" else None
        # Like the API, an upload that is always moderated in the background is queued even when
        # the caller waits.
        background = trigger == "upload" and _classifies_in_background(asset)
        moderation = MockModerationInput(asset=Asset(self._published(asset)),
                                         content=MockModerationContent(bytes=data, text=text),
                                         trigger=trigger, queued=queued or background)
        return _to_decision(self.moderate(moderation))

    def _decided(self, asset: dict[str, Any], decision: MockDecision) -> None:
        """Decide ``asset`` as ``decision`` says, with its findings (:meth:`_decided_with_findings`),
        then tag it if it asks for automatic tagging (:meth:`_with_auto_tags`)."""
        self._decided_with_findings(asset, decision)
        self._with_auto_tags(asset)

    def _asks_for_auto_tagging(self, processing_options: Mapping[str, Any]) -> bool:
        """Whether an upload asks for automatic tagging: by its own option, else the project's
        setting."""
        features = processing_options.get("features")
        auto_tagging = features.get("autoTagging") if isinstance(features, dict) else None
        own = auto_tagging.get("enabled") if isinstance(auto_tagging, dict) else None
        if isinstance(own, bool):
            return own
        return self._project_settings_view()["settings"]["autoTaggingEnabled"] is True

    @staticmethod
    def _with_auto_tags(asset: dict[str, Any]) -> None:
        """Like the API's automatic tagging, at once instead of in a job: a decided asset that asks
        for it gets fake tags (``mock`` and its type) and alt text (``A mock description of <name>``)
        when it is shown, is a type tagging describes and keeps its content; otherwise its tagging is
        ``skipped``."""
        if asset.get("autoTaggingStatus") != "pending" or asset.get("parentId"):
            return
        taggable = (asset["type"] in ("image", "audio", "video", "plaintext-document", "multimedia-document")
                    and asset["classification"]["moderation"]["decision"] in ("allowed", "limited", "age-restricted")
                    and asset["content"]["status"] == "stored")
        if taggable:
            asset.update(autoTags=["mock", asset["type"]],
                         altText=asset["altText"] if asset.get("altText") is not None else f"A mock description of {asset['name']}",
                         autoTaggingStatus="done")
        else:
            asset["autoTaggingStatus"] = "skipped"

    def _request_auto_tagging(self, asset: dict[str, Any], now: int) -> None:
        """The ``auto-tag`` batch operation, like the API's requestAutoTagging: an asset not described
        yet asks for automatic tagging from now on and is tagged in place, as :meth:`_with_auto_tags`
        tags an upload once it is decided; one still being processed stays ``pending`` until then. A
        child asset, or one already described, is left as it is."""
        if asset.get("parentId") or asset.get("autoTaggingStatus") == "done" or asset.get("autoTags"):
            return
        options = self._processing_options.get(asset["id"], {})
        own = options.get("features")
        features: dict[str, Any] = own if isinstance(own, dict) else {}
        self._processing_options[asset["id"]] = {**options, "features": {**features, "autoTagging": {"enabled": True}}}
        asset.update(autoTaggingStatus="pending", updatedAt=now)
        if asset["classification"]["moderation"]["decision"] is not None:
            self._with_auto_tags(asset)

    def _decided_with_findings(self, asset: dict[str, Any], decision: MockDecision) -> None:
        """Decide ``asset`` as ``decision`` says, with its report. A decided image or text asset
        reports link detection unless its upload turned it off (a text asset the links in its text,
        read as the API reads them, or the decision's instead, never QR codes), and a decided image
        the OCR and person and face detection its upload turned on: the findings from :meth:`MockDecision.with_ocr`,
        :meth:`MockDecision.with_link_detection`, :meth:`MockDecision.with_person_detection` and
        :meth:`MockDecision.with_face_detection`, and no people or faces without them. Like the API,
        a face has its ``ageRange`` only when the upload asked for age estimation. A decided image is
        matched against the project's hash lists (see :meth:`_match_hash_lists`)."""
        # Read before the outcome removes content kept only for processing.
        image = self._stored_bytes(asset) if asset["type"] == "image" else None
        text = (self._stored_bytes(asset) or b"").decode("utf-8", "replace") \
            if asset["type"] == "plaintext-document" else ""
        self._apply_outcome(asset, decision.status, "policy", decision.report(self.now()))
        classification = asset["classification"]
        if classification["status"] != "completed" or asset["type"] not in ("image", "plaintext-document"):
            return
        features = self._processing_options.get(asset["id"], {}).get("features") or {}
        link_detection = (features.get("linkDetection") or {}).get("enabled") is not False
        if asset["type"] == "plaintext-document":
            # Like the API, link detection runs on text too: it lists the links in the text, unless
            # the decision supplies its own. A text has no QR codes.
            if link_detection:
                links = (decision._link_detection["links"] if decision._link_detection is not None
                         else [{"url": url, "source": "text"} for url in text_links(text)])
                classification["linkDetection"] = {"status": "evaluated", "qrCodes": [],
                                                   "links": copy.deepcopy(links)}
            return
        if image is not None:
            self._match_hash_lists(asset, image)
        # The mock reads nothing in an image: features find only what the decision supplies.
        if (features.get("ocr") or {}).get("enabled") is True:
            ocr = copy.deepcopy(decision._ocr) or {"text": None, "textRegions": []}
            classification["ocr"] = {"status": "evaluated", "textRegions": ocr["textRegions"]}
            if ocr["text"] is not None and asset["content"]["status"] == "stored":
                asset["content"]["extractedText"] = {"type": "string", "content": ocr["text"]}
        if link_detection:
            found = decision._link_detection or {"qrCodes": [], "links": []}
            classification["linkDetection"] = {"status": "evaluated", **copy.deepcopy(found)}
        if (features.get("personDetection") or {}).get("enabled") is True:
            classification["personDetection"] = {"status": "evaluated",
                                                 "people": copy.deepcopy(decision._people or [])}
        face_detection = features.get("faceDetection") or {}
        if face_detection.get("enabled") is True:
            ages = face_detection.get("ageEstimation") is True
            faces = [{key: value for key, value in face.items() if ages or key != "ageRange"}
                     for face in copy.deepcopy(decision._faces or [])]
            rule = face_detection.get("require")
            classification["faceDetection"] = {"status": "evaluated", "faces": faces,
                                               **(_face_requirement_result(rule, faces) if rule else {})}

    def _select_context(self, items: list[Any], description: Any = None) -> dict[str, Any] | None:
        """Like the API, a reply's context references the project's own assets, each read for its
        text: a text asset's own text or the text found in it. Only the references CalmLens uses are
        kept: the most recent ones, newest first, while at most 10 posts and 8,000 characters allow,
        returned oldest first. The newest is always kept. A reference to an asset the project
        doesn't have counts for nothing and is listed in ``missingItems``; one to an asset whose
        content isn't retained is refused with ``context/content-not-retained``. ``None`` when
        nothing was sent, or nothing sent counts."""
        described = {}
        if description is not None:
            if not isinstance(description, str):
                raise _invalid_field("validation/invalid-type", "context.description", description)
            if not description.strip():
                raise _invalid_field("validation/too-small", "context.description", description)
            # The API counts UTF-16 units.
            if len(description.strip().encode("utf-16-le")) // 2 > _CONTEXT_MAX_DESCRIPTION:
                raise _invalid_field("validation/too-big", "context.description", description)
            described = {"description": description.strip()}
        # Like the API's schema, a reference that isn't an asset ID is refused before any lookup.
        for index, item in enumerate(items):
            asset_id = item.get("assetId") if isinstance(item, Mapping) else None
            if not isinstance(asset_id, str) or not _ASSET_ID_PATTERN.fullmatch(asset_id):
                raise _invalid_field("validation/invalid-format", f"context.items.{index}.assetId", asset_id)
        posts = []
        missing: list[dict[str, Any]] = []
        for item in items:
            asset_id = item["assetId"]
            asset = self.database_storage.assets.get(asset_id)
            if not asset or asset["projectId"] != self.project_id:
                missing.append({"assetId": asset_id})
                continue
            content = asset["content"]
            if content["status"] == "temporary" or (content["status"] == "removed"
                                                    and content.get("removalReason") == "retention"):
                raise _Failure(error_codes.CONTEXT_CONTENT_NOT_RETAINED, details={"assetId": asset_id})
            posts.append(({"assetId": asset_id}, self._context_text(asset)))
        selected: list[dict[str, Any]] = []
        characters = 0
        for item, text in reversed(posts):
            if len(selected) == _CONTEXT_USED_ITEMS or (selected and characters + len(text) > _CONTEXT_USED_CHARACTERS):
                break
            selected.insert(0, item)
            characters += len(text)
        if not selected and not missing and not described:
            return None
        return {**described, "items": selected, **({"missingItems": missing} if missing else {})}

    def _context_text(self, asset: Mapping[str, Any]) -> str:
        """An earlier post's text, to the most CalmLens reads of one post; empty once its content is gone."""
        data = self._stored_bytes(asset) if asset["type"] == "plaintext-document" else None
        extracted = asset["content"].get("extractedText")
        text = data.decode("utf-8", "replace") if data else (
            extracted["content"] if isinstance(extracted, Mapping) and extracted.get("type") == "string" else "")
        return text.strip()[:_CONTEXT_MAX_ITEM_CHARACTERS]

    def _retained_text(self, asset: Mapping[str, Any]) -> str:
        """The text CalmLens keeps for an asset while its content is stored: a text upload's bytes,
        or its extracted text (such as OCR); empty once the content is gone or was never kept."""
        if asset["content"]["status"] != "stored":
            return ""
        data = self._stored_bytes(asset) if asset["type"] == "plaintext-document" else None
        extracted = asset["content"].get("extractedText")
        return data.decode("utf-8", "replace") if data else (
            extracted["content"] if isinstance(extracted, Mapping) and extracted.get("type") == "string" else "")

    def _stored_bytes(self, asset: Mapping[str, Any]) -> bytes | None:
        """An asset's stored content, its parts in order, or ``None`` once it is removed."""
        stored = None if asset["content"]["status"] == "removed" else self.image_storage.content.get(asset["id"])
        return b"".join(part for _, part in sorted(stored["parts"].items())) if stored else None

    def _match_hash_lists(self, asset: dict[str, Any], image: bytes) -> None:
        """Give a decided image its hash and the project's hash list matches, as the API records
        them. The mock computes no PDQ hash: an image's ``content.perceptualHash`` is the SHA-256 of
        its bytes in lowercase hex, with quality 100, unless ``set_perceptual_hash`` declared one for
        those bytes. An entry matches a hash up to 31 bits away, so different images' SHA-256 stand-ins
        never match, and an entry taken from an image matches the same bytes at distance 0. Hashes
        below quality 50 never match. A match takes its list's action, except that a block list only
        flags matches more than 16 bits away; blocking matches come first, then the closest. A block
        raises an allowed, limited or age-restricted decision to ``blocked``, with
        ``source: "hash-list"``, and a flag only records the match."""
        digest, quality = self._perceptual_hashes.get(image) or (hashlib.sha256(image).hexdigest(), 100)
        asset["content"].update(perceptualHash=digest, perceptualHashQuality=quality)
        lists = self.database_storage.hash_lists
        matches = []
        for entry in self.database_storage.hash_list_entries.values():
            if entry["projectId"] != self.project_id or entry["hashListId"] not in lists \
                    or quality < _HASH_MATCH_MIN_QUALITY \
                    or (entry.get("quality") is not None and entry["quality"] < _HASH_MATCH_MIN_QUALITY):
                continue
            distance = (int(digest, 16) ^ int(entry["hash"], 16)).bit_count()
            if distance > _HASH_MATCH_MAX_DISTANCE:
                continue
            action = lists[entry["hashListId"]]["action"]
            matches.append({"source": "hash-list", "hashListId": entry["hashListId"], "hashListEntryId": entry["id"],
                            "distance": distance,
                            "action": "block" if action == "block" and distance <= _HASH_BLOCK_MAX_DISTANCE else "flag"})
        # A stable sort: blocking matches first, then the closest, then in the order the entries were added.
        matches = sorted(matches, key=lambda match: (match["action"] != "block", match["distance"]))
        matches = matches[:_MAX_RECORDED_HASH_MATCHES]
        if not matches:
            return
        moderation = asset["classification"]["moderation"]
        moderation["raw"] = {**(moderation.get("raw") or {}), "hashMatches": matches}
        if any(match["action"] == "block" for match in matches) \
                and moderation["decision"] in ("allowed", "limited", "age-restricted"):
            moderation["decision"] = "blocked"
            if moderation.get("automated") is not None:
                moderation["automated"].update(decision="blocked", source="hash-list")

    _BUNDLE_OUTCOME_RANK: dict[str, int] = {
        "purged": 6,
        "blocked": 5,
        "failed": 4,
        "pending": 3,
        "age-restricted": 2,
        "limited": 1,
        "allowed": 0,
    }

    def _bundle_children(self, bundle_id: str) -> list[dict[str, Any]]:
        children = [asset for asset in self._project_assets() if asset.get("parentId") == bundle_id]
        children.sort(key=lambda asset: (asset["createdAt"], asset["id"]))
        return children

    def _complete_bundle_children(self, bundle_id: str) -> None:
        for child in self._bundle_children(bundle_id):
            if child["classification"]["status"] == "processing" and child["upload"]["status"] == "completed":
                self._moderate_stored(child, "complete")

    def _bundle_decision(self, bundle: dict[str, Any], trigger: MockModerationTrigger) -> MockDecision:
        children = self._bundle_children(bundle["id"])
        if not children:
            return self._decision_for(bundle, trigger, True)
        winning = "allowed"
        child_outcomes: list[str] = []
        for child in children:
            cls_status = child["classification"]["status"]
            child_decision = (child["classification"].get("moderation") or {}).get("decision")
            if child_decision == "purged":
                effective = "purged"
            elif child_decision == "blocked":
                effective = "blocked"
            elif cls_status == "failed":
                effective = "failed"
            elif cls_status == "completed" and child_decision and child_decision != "pending":
                effective = str(child_decision)
            else:
                effective = "pending"
            child_outcomes.append(effective)
            if self._BUNDLE_OUTCOME_RANK.get(effective, 0) > self._BUNDLE_OUTCOME_RANK.get(winning, 0):
                winning = effective
        if winning in ("pending", "failed"):
            return mock_decision(cast(MockAssetOutcome, winning))
        decision = mock_decision(cast(MockAssetOutcome, winning))
        if winning != "allowed":
            flag_scores: dict[str, float] = {}
            for idx, child in enumerate(children):
                if child_outcomes[idx] != winning:
                    continue
                mod = child["classification"]["moderation"]
                raw_cats = (mod.get("raw") or {}).get("categories") or {}
                for cat in mod.get("flaggedCategories") or ():
                    raw_score = (raw_cats.get(cat) or {}).get("score")
                    score = float(raw_score) if isinstance(raw_score, (int, float)) and not isinstance(raw_score, bool) and raw_score >= 0.5 else 1.0
                    if cat not in flag_scores or score > flag_scores[cat]:
                        flag_scores[cat] = score
            for cat, score in flag_scores.items():
                decision.flag(cat, score)
        best_regions: dict[str, dict[str, Any]] = {}
        winning_rank = self._BUNDLE_OUTCOME_RANK.get(winning, 0)
        for child in children:
            for entry in (child["classification"].get("moderation") or {}).get("regions") or ():
                reg = entry.get("region")
                rank = self._BUNDLE_OUTCOME_RANK.get(entry.get("status") or "", 0)
                if not reg or rank <= winning_rank:
                    continue
                prev = best_regions.get(reg)
                if prev is None or rank > self._BUNDLE_OUTCOME_RANK.get(prev.get("status") or "", 0):
                    best_regions[reg] = entry
        for reg in sorted(best_regions):
            entry = best_regions[reg]
            decision.region(entry["region"], cast(MockRegionalStatus, entry["status"]), entry["rule"], entry.get("category"))
        uncertain_categories: set[str] = set()
        has_uncertain = False
        has_sampled = False
        for child in children:
            review = (child["classification"].get("moderation") or {}).get("pendingReview")
            if not review:
                continue
            if review.get("reason") == "uncertain":
                has_uncertain = True
                for cat in review.get("uncertainCategories") or ():
                    uncertain_categories.add(str(cat))
            elif review.get("reason") == "sampled":
                has_sampled = True
        if has_uncertain:
            decision.pending_review("uncertain", [cat for cat in CATEGORIES if cat in uncertain_categories])
        elif has_sampled:
            decision.pending_review("sampled")
        return decision

    def _moderate_stored(self, asset: dict[str, Any], trigger: MockModerationTrigger,
                         decision: MockDecision | None = None) -> None:
        """Ask ``moderate`` (unless ``decision`` is given) and settle a processing asset: a decision
        gets its report and events, and ``pending`` leaves it processing."""
        if decision is not None:
            settled = decision
        elif asset["type"] == "bundle":
            settled = self._bundle_decision(asset, trigger)
        else:
            settled = self._decision_for(asset, trigger, True)
        if settled.status == "pending":
            return
        self._decided(asset, settled)
        self._record_processing_events(asset, settled)
        self._settle_version(asset)

    def _record_uploaded(self, asset: Mapping[str, Any]) -> None:
        """``asset.uploaded``, as the API records it when an upload completes."""
        self.enqueue_event("asset.uploaded", asset_id=asset["id"], facts=([
            {"key": "asset-type", "value": asset["type"]}, _asset_name_fact(asset),
            {"key": "file-format", "value": asset["content"].get("format")}]))

    def _record_processing_events(self, asset: dict[str, Any], decision: MockDecision) -> None:
        """The events the pipeline records when it settles an asset: ``asset.classified`` and the
        automated ``asset.<status>``, or ``asset.failed``."""
        status = decision.status
        if status == "pending":
            return
        if status == "failed":
            self.enqueue_event("asset.failed", asset_id=asset["id"], actor=_AUTOMATED_ACTOR, severity="high", facts=([
                _asset_name_fact(asset), {"key": "asset-type", "value": asset["type"]},
                {"key": "previous-status", "value": "processing"},
                {"key": "failure-reason", "value": asset["classification"].get("failureReason") or "processing-error"}]))
            self._queue_early_review(asset)
            return
        report = decision.report() or {}
        flagged = list(report["automated"]["flaggedCategories"]) if report else []
        # A hash list match can block what the decision allowed.
        status = asset["classification"]["moderation"].get("decision") or status
        self.enqueue_event("asset.classified", asset_id=asset["id"], actor=_AUTOMATED_ACTOR, facts=([
            {"key": "flagged-categories", "value": flagged}, {"key": "moderation-status", "value": status},
            {"key": "asset-type", "value": asset["type"]}, _asset_name_fact(asset)]))
        event_type, severity, requirement_facts = _decision_event(asset, status)
        self.enqueue_event(event_type, asset_id=asset["id"], actor=_AUTOMATED_ACTOR, severity=severity,
                           facts=([
                               *requirement_facts,
                               {"key": "flagged-categories", "value": list(flagged)},
                               {"key": "asset-type", "value": asset["type"]}, _asset_name_fact(asset)]))
        # Like the API: the closest hash list match, after the decision.
        match = next(iter(((asset["classification"]["moderation"].get("raw") or {}).get("hashMatches") or [])), None)
        if match is not None:
            hash_list = self.database_storage.hash_lists.get(match["hashListId"])
            self.enqueue_event("asset.hash-matched", asset_id=asset["id"], actor=_AUTOMATED_ACTOR, severity="high",
                               facts=[
                                   {"key": "hash-list-id", "value": match["hashListId"]},
                                   {"key": "hash-list-name", "value": hash_list["name"] if hash_list else "",
                                    "url": f"https://calmlens.com/go/hash-list/{quote(match['hashListId'], safe=_COMPONENT_SAFE)}"},
                                   {"key": "distance", "value": match["distance"]},
                                   {"key": "match-action", "value": match["action"]},
                                   {"key": "asset-type", "value": asset["type"]}, _asset_name_fact(asset)])
        self._queue_early_review(asset)

    def _queue_early_review(self, asset: dict[str, Any]) -> None:
        """Once a decision lands, queue the review reported before it, like the API: under the same
        ID, with ``pendingReview`` set to the report's ``requestedAt``, reason ``reported`` and no
        uncertain categories, a ``review-requested`` entry with the reporter's actor and
        ``asset.review-requested``. A decision that is itself sampled or uncertain queues no other
        review. Failed processing, a purged decision or content that is gone queues nothing and
        leaves ``pendingReview`` null; the reports stay in the history."""
        review = self._early_reviews.pop(asset["id"], None)
        if review is None:
            return
        moderation = asset["classification"]["moderation"]
        decision = moderation.get("decision")
        if decision is None or decision == "purged" or asset["content"]["status"] == "removed" \
                or asset["content"].get("safetyHold"):
            moderation["pendingReview"] = None
            self._pending_reviews.pop(asset["id"], None)
            return
        self._pending_reviews[asset["id"]] = review
        moderation["pendingReview"] = {"requestedAt": review["createdAt"], "reason": "reported",
                                       "uncertainCategories": []}
        self._append_history(asset, {"type": "review-requested", "at": self.now(),
                                     "actor": dict(_MOCK_API_KEY_HISTORY_ACTOR), "reviewId": review["id"],
                                     "reason": "reported", "uncertainCategories": []})
        self.enqueue_event("asset.review-requested", asset_id=asset["id"], facts=[
            _asset_name_fact(asset), {"key": "asset-type", "value": asset["type"]},
            {"key": "review-id", "value": review["id"]}, {"key": "automated-status", "value": decision},
            {"key": "review-reason", "value": "reported"}, {"key": "uncertain-categories", "value": []}])

    def _apply_outcome(self, asset: dict[str, Any], outcome: str, purge_reason: str = "policy",
                       report: Mapping[str, Any] | None = None) -> None:
        """Move ``asset`` to ``outcome`` like the pipeline would: a decision finishes processing,
        ``purged`` deletes the content (``purge_reason``: ``policy`` for the pipeline, ``requested``
        for a reviewer), and finished processing removes content kept only temporarily. A decided
        asset gets its rendered file and preview (with a ThumbHash for its placeholder), which go
        with its content."""
        now = self.now()
        decided = outcome not in ("pending", "failed")
        status = "completed" if decided else "failed" if outcome == "failed" else "processing"
        content = asset["content"]
        purge = outcome == "purged" and content["status"] != "removed"
        remove = purge or (status == "completed" and content["status"] == "temporary")
        # Like the API, an asset whose content is held has its rendered file and preview, completed
        # by its decision, and removing content (when processing finishes or by purging) removes
        # them with it, so no placeholder outlives the content. A safety hold withholds them.
        content.update(_mock_rendering(asset, decided)
                       if content["status"] != "removed" and not purge and not content.get("safetyHold")
                       else _NO_RENDERING)
        if remove:
            self.image_storage.content.pop(asset["id"], None)
            content.update(status="removed", removalReason=purge_reason if purge else "retention", updatedAt=now,
                           extractedText=None, maskedText=None, metadata=None, **_NO_RENDERING)
            asset["context"] = None
        asset["classification"].update(status=status, updatedAt=now, completedAt=now if decided else None,
                                       failureReason="processing-error" if outcome == "failed" else None)
        moderation = asset["classification"]["moderation"]
        moderation.update(decision=outcome if decided else None, **(report or {}))
        if report is not None:
            self._record_automated(asset, report, now)
        asset["upload"].update(status="completed", updatedAt=now)
        asset["updatedAt"] = now

    def _record_automated(self, asset: dict[str, Any], report: Mapping[str, Any], now: int) -> None:
        """Like the API, the history's first entry is the asset's one automated decision (a retry
        replaces it), and a decision left waiting for review records the queue entry after it."""
        history = [entry for entry in asset["classification"]["moderation"]["history"]
                   if entry["type"] != "moderated"]
        entries = [{"type": "moderated", "at": now, "actor": dict(_AUTOMATED_HISTORY_ACTOR),
                    "decision": report["automated"]["decision"], "source": report["automated"]["source"],
                    "categories": list(report["automated"]["flaggedCategories"])}]
        pending = report.get("pendingReview")
        # A review reported before the decision is the asset's one review (see _queue_early_review).
        if pending and asset["id"] not in self._early_reviews:
            review = {"id": self.create_id("rev"), "assetId": asset["id"], "reason": pending["reason"],
                      "status": "pending", "note": None, "createdAt": pending["requestedAt"]}
            self._pending_reviews[asset["id"]] = review
            entries.append({"type": "review-requested", "at": pending["requestedAt"],
                            "actor": dict(_AUTOMATED_HISTORY_ACTOR), "reviewId": review["id"],
                            "reason": pending["reason"],
                            "uncertainCategories": list(pending["uncertainCategories"])})
        # The queue entry follows the decision it waits on, whenever the review was requested.
        keyed = [(entry["at"], entry) for entry in history] + [(now, entry) for entry in entries]
        asset["classification"]["moderation"]["history"] = [entry for _, entry in sorted(keyed, key=lambda pair: pair[0])]

    def _append_history(self, asset: dict[str, Any], *entries: dict[str, Any]) -> None:
        """Add entries to the asset's history, like the API: at most 500, where reports and queue
        entries stop once it is full and decisions and content removals are always added."""
        history = asset["classification"]["moderation"]["history"]
        for entry in entries:
            if entry["type"] in ("decided", "content-removed") or len(history) < _MAX_HISTORY_ENTRIES:
                history.append(entry)

    @staticmethod
    def _has_parallel_part(upload: dict[str, Any], parts: dict[int, bytes], number: int, size: int,
                           checksum: str | None) -> bool:
        """Check a part of an upload started with ``parallelParts``, whose parts come in any order, and
        return whether the upload has it already."""
        total, part_size = upload["total"], upload["partSize"]
        count = -(-total // part_size)
        if number > count:
            raise _Failure(error_codes.UPLOAD_PART_INVALID_NUMBER,
                           details={"partCount": count, "receivedPartNumber": number})
        expected = part_size if number < count else total - (count - 1) * part_size
        if size != expected:
            raise _Failure(error_codes.UPLOAD_SIZE_MISMATCH,
                           details={"expectedSizeInBytes": expected, "receivedSizeInBytes": size})
        if number not in parts:
            return False
        if checksum is not None and upload["checksums"][number] not in (None, checksum):
            raise _Failure(error_codes.UPLOAD_PART_CONFLICT, details={"partNumber": number})
        return True

    def _list_parts(self, asset: dict[str, Any]) -> dict[str, Any]:
        """What an unfinished multipart upload has received."""
        upload = self._uploads.get(asset["id"])
        if upload is None:
            raise _Failure(error_codes.UPLOAD_NOT_OPEN)
        parts = sorted(self.image_storage.content[asset["id"]]["parts"].items())
        return {"assetId": asset["id"], "parallel": upload["partSize"] is not None, "partSizeInBytes": len(parts[0][1]),
                "totalSizeInBytes": upload["total"], "expiresAt": asset["upload"]["expiresAt"],
                "parts": [{"partNumber": number, "sizeInBytes": len(part), "sha256": upload["checksums"][number]}
                          for number, part in parts]}

    def _upload_part(self, asset: dict[str, Any], query: dict[str, Any], raw: bytes | None, now: int) -> None:
        # In the API's order: the upload must be open, parts arrive in order (or in any order for one
        # started with ``parallelParts``), image totals and the declared total are checked, then the part
        # itself.
        # Like the API's query schema, the part number and size are whole numbers from 1.
        number = _bounded_int(query.get("partNumber", _ABSENT), "partNumber", None, coerce=True)
        if "sizeInBytes" in query:
            _bounded_int(query["sizeInBytes"], "sizeInBytes", None, coerce=True)
        upload = self._uploads.get(asset["id"])
        if upload is None or asset["upload"]["status"] != "uploading":
            raise _Failure(error_codes.UPLOAD_NOT_OPEN)
        checksum = _sent_sha256(query, "sha256")
        parts, final = self.image_storage.content[asset["id"]]["parts"], bool(query.get("isFinal"))
        if upload["partSize"] is not None:
            if self._has_parallel_part(upload, parts, number, len(raw or b""), checksum):
                return
            final = len(parts) + 1 == -(-upload["total"] // upload["partSize"])
        else:
            expected = (asset["upload"].get("partsReceived") or 0) + 1
            if number != expected or number > _MAX_UPLOAD_PARTS:
                raise _Failure(error_codes.UPLOAD_PART_INVALID_NUMBER, f"Expected part {expected}",
                               details={"expectedPartNumber": expected, "receivedPartNumber": number})
        _check_sha256(checksum, "part", raw or b"")
        received = (asset["content"].get("sizeInBytes") or 0) + len(raw or b"")
        failure = (self._image_size_error(asset["type"], received)
                   or self._total_size_error(upload["total"], received, final))
        if failure:
            raise self._size_failure(failure)
        self._check_payload_size(_query_number(query.get("sizeInBytes")), len(raw or b""), True,
                                 final or upload["partSize"] is not None)
        parts[number] = raw or b""
        upload["checksums"][number] = checksum
        if final:
            try:
                _check_sha256(upload["totalSha256"], "file", b"".join(part for _, part in sorted(parts.items())))
            except _Failure:
                # Like the API, a file that isn't the one declared is removed.
                for stored in (self._uploads, self.image_storage.content, self.database_storage.assets):
                    stored.pop(asset["id"], None)
                raise
        asset["content"]["sizeInBytes"] = received
        # Like the API, a completed upload no longer counts parts.
        asset["upload"].update(updatedAt=now, partsReceived=None if final else len(parts))
        if final:
            asset["upload"]["expiresAt"] = None
        asset["updatedAt"] = now
        if final:
            # ``wait=false`` queues the final part; without ``wait``, the upload's saved choice applies.
            queue = query["wait"] is False if "wait" in query else upload["queue"]
            del self._uploads[asset["id"]]
            self._apply_outcome(asset, "pending")
            decision = self._decision_for(asset, "upload", queue)
            if decision.status != "pending":
                self._decided(asset, decision)
            self._record_uploaded(asset)
            self._record_processing_events(asset, decision)
            self._settle_version(asset)

    def _dispatch_asset(self, method: str, identifier: str, suffix: str, query: dict[str, Any],
                        body: dict[str, Any], raw: bytes | None) -> Any:
        assets = self.database_storage.assets
        now = self.now()
        # Like the API, the request schema is checked before the asset is looked up.
        if method == "PATCH" and not suffix:
            # Like the API's strict schema: a field the asset can't be updated with is refused.
            _reject_unknown_keys(body, "", _ASSET_UPDATE_KEYS)
            self._assert_valid_metadata(body.get("metadata"))
            if "name" in body and body["name"] is None:
                raise _invalid_field("validation/invalid-type", "name", None)
            if "altText" in body and body["altText"] is not None and not isinstance(body["altText"], str):
                raise _invalid_field("validation/invalid-type", "altText", body["altText"])
        note = self._review_note(body) if suffix == "review-requests" else None
        reporter_id = self._reporter_id(body) if suffix == "review-requests" else None
        retrieving = method == "GET" and not suffix
        include_trashed = query.get("includeTrashed", False) if retrieving else False
        if not isinstance(include_trashed, bool):
            raise _invalid_field("validation/invalid-type", "includeTrashed", include_trashed)
        deleting = method == "DELETE" and not suffix
        permanent = query.get("permanent", False) if deleting else False
        if not isinstance(permanent, bool):
            raise _invalid_field("validation/invalid-type", "permanent", permanent)
        # Like the API, only the trash's own operations see an asset in the trash: retrieving with
        # ``includeTrashed``, restoring and deleting for good with ``permanent``. Otherwise an
        # asset in the trash acts as deleted.
        if ((retrieving) or (method == "POST" and suffix == "decisions")) \
                and not _ASSET_ID_PATTERN.fullmatch(identifier):
            raise _invalid_field(error_codes.VALIDATION_INVALID_FORMAT, "assetId", identifier)
        restoring = method == "POST" and suffix == "restore"
        asset = self._asset(identifier, include_trashed or permanent or restoring)
        if include_trashed or restoring:
            # ``includeTrashed`` needs ``assets:trash`` whether or not the asset is in the trash.
            self._require_grant("assets:trash", asset.get("folderId"))
        if method == "DELETE":
            if suffix == "content":
                return self._remove_content(asset, now)
            if asset.get("parentId"):
                raise _Failure(error_codes.ASSET_CHILD_NOT_DELETABLE)
            # Deleting for good bypasses the trash, so it needs the trash's permission even out of it.
            if permanent:
                self._require_grant("assets:trash", asset.get("folderId"))
            return {"asset": self._delete_or_trash(asset, permanent=permanent)}
        if restoring:
            if not asset.get("trashedAt"):
                raise _Failure(error_codes.ASSET_NOT_TRASHED)
            # Like the API: an asset whose externalId a live asset took while it was in the trash
            # stays there until that externalId is free again.
            holder = self._external_id_holder(asset["externalId"], asset["id"]) if asset.get("externalId") else None
            if holder is not None:
                raise _Failure(error_codes.ASSET_EXTERNAL_ID_TAKEN, details={"assetId": holder["id"]})
            return self._restore_trashed(asset)
        if method == "POST" and suffix == "rollback":
            return self._rollback_version(asset)
        if method == "GET":
            if suffix == "versions":
                return self._list_versions(asset, query)
            if suffix == "children":
                return self._page([a for a in self._project_assets() if a.get("parentId") == identifier], query,
                                  identifier)
            if suffix == "timeline":
                return self._timeline(asset, query)
            if suffix == "similar":
                return self._find_similar(query)
            if suffix == "parts":
                return self._list_parts(asset)
            return self._wait_for_decision(asset, query)
        if suffix == "complete" and method == "POST":
            return self._complete_bundle(asset, now)
        if suffix == "classify-features":
            result = asset["classification"]
            features = body.get("features", {})
            if asset["type"] != "image" or result["status"] != "completed" or not features:
                raise _Failure(error_codes.VALIDATION_INVALID_REQUEST)
            if asset["content"]["status"] != "stored":
                raise _Failure(error_codes.ASSET_CONTENT_UNAVAILABLE)
            for key, field in (("personDetection", "people"), ("faceDetection", "faces")):
                if features.get(key, {}).get("enabled") and (result.get(key) or {}).get("status") != "evaluated":
                    result[key] = {"status": "evaluated", field: []}
            return asset
        if suffix == "retry":
            if asset["classification"]["status"] != "failed" or \
                    asset["classification"]["moderation"]["decision"] != None:
                raise _Failure(error_codes.ASSET_NOT_RETRYABLE)
            if asset["content"]["status"] == "removed":
                raise _Failure(error_codes.ASSET_CONTENT_UNAVAILABLE)
            # Like the API: back to processing, to be moderated again, with an asset.retried event.
            self._apply_outcome(asset, "pending")
            self._lifecycle_event("asset.retried", asset)
            self._moderate_stored(asset, "retry")
            return asset
        if suffix == "decisions":
            return self._decide_request(asset, body)
        if suffix == "review-requests":
            return self._request_review(asset, note, reporter_id, now)
        if suffix == "move":
            # Like the API, a child asset stays in its parent's folder, moving only with it.
            if asset.get("parentId"):
                raise _Failure(error_codes.ASSET_CHILD_NOT_MOVABLE)
            folder, folder_id = body.get("folder"), body.get("folderId")
            if folder_id if folder is not None else "folderId" not in body:
                raise _Failure(error_codes.VALIDATION_INVALID_REQUEST, "Send either folderId or folder",
                               details={"field": "folderId"})
            if folder is not None:
                _check_upload_folder({"folder": folder})
                folder_id = self._folder_at_path(folder, now)
            elif folder_id:
                self._folder(folder_id)
            self._move_with_children(asset, folder_id, now)
        elif suffix == "parts":
            self._upload_part(asset, query, raw, now)
            return asset
        elif method == "PATCH":
            # Like the API: an externalId stays unique in the project; null clears a field.
            holder = self._external_id_holder(body["externalId"], identifier) if body.get("externalId") else None
            if holder is not None:
                raise _duplicate_external_id(holder)
            asset.update({k: v for k, v in body.items() if k != "metadata"})
            if "metadata" in body:
                asset["metadata"] = {} if body["metadata"] is None else _clean_metadata(body["metadata"])
            # Like the API, null tags are empty lists, and a null visibility is private.
            for key in ("tags", "autoTags"):
                if key in body and body[key] is None:
                    asset[key] = []
            if "visibility" in body and body["visibility"] is None:
                asset["visibility"] = "private"
        asset["updatedAt"] = now
        return asset

    @staticmethod
    def _find_similar(query: dict[str, Any]) -> dict[str, Any]:
        """``GET /assets/:assetId/similar``: the mock keeps no search index or perceptual hashes, so it
        finds no similar assets and says so with ``status: "unavailable"``, as the API does where
        similarity search isn't available."""
        mode = query.get("mode", "similar")
        if mode not in ("similar", "duplicates"):
            raise _invalid_field("validation/invalid-value", "mode", mode)
        _bounded_int(query.get("pageSize", 10), "pageSize", 20, coerce=True)
        return {"mode": mode, "items": [], "status": "unavailable"}

    def _batch(self, body: dict[str, Any], now: int) -> dict[str, Any]:
        """``POST /projects/:id/assets/batch``: the schema needs 1 to 500 asset IDs, a known operation
        and the one argument it takes (``tags``, ``folderId`` or ``metadata``), and every asset must
        exist before anything changes (a child asset named to ``delete``, ``delete-permanently`` or
        ``restore`` is ``asset/child-not-deletable`` and to ``move`` ``asset/child-not-movable``, a
        ``move`` to an unknown folder ``folder/not-found``). Only ``restore`` and
        ``delete-permanently`` find assets in the trash, and both need ``assets:trash`` for each
        asset; to the others an asset in the trash is ``asset/not-found``. The mock then applies the
        operation at once, in request order, instead of in the background: ``delete`` trashes or
        deletes each asset as ``assets.delete`` does, and ``delete-permanently`` deletes it for good
        as ``assets.delete`` with ``permanent`` does; ``restore`` restores each trashed asset;
        ``auto-tag`` has each asset ask for automatic tagging and describes it in place
        (:meth:`_request_auto_tagging`); ``remove-content`` removes the content like
        ``remove_content``; ``add-tags``, ``remove-tags``, ``move`` and ``update-metadata`` edit each
        asset and record no event. Each event carries the batch's ``batch-id`` fact. Mock assets
        carry no safety holds, so none is skipped."""
        asset_ids = body.get("assetIds", _ABSENT)
        if not isinstance(asset_ids, list):
            raise _invalid_field("validation/invalid-type", "assetIds", asset_ids)
        if not asset_ids:
            raise _invalid_field("validation/too-small", "assetIds", asset_ids)
        if len(asset_ids) > 500:
            raise _invalid_field("validation/too-big", "assetIds", asset_ids)
        for index, asset_id in enumerate(asset_ids):
            if not isinstance(asset_id, str):
                raise _invalid_field("validation/invalid-type", f"assetIds.{index}", asset_id)
            if not _ASSET_ID_PATTERN.fullmatch(asset_id):
                raise _invalid_field("validation/invalid-format", f"assetIds.{index}", asset_id)
        operation = body.get("operation", _ABSENT)
        if operation not in _BATCH_OPERATIONS:
            raise _invalid_field("validation/invalid-value", "operation", operation)
        _check_batch_arguments(body)
        # Like the API's schema, each operation takes the one argument it needs and no other.
        needed = _BATCH_ARGUMENTS.get(operation)
        if needed is not None and needed not in body:
            raise _invalid_field("validation/invalid-value", needed)
        for field in ("tags", "folderId", "visibility", "metadata"):
            if field != needed and field in body:
                raise _invalid_field("validation/invalid-value", field, body[field])
        if operation == "update-metadata":
            self._assert_valid_metadata(body["metadata"])
        if operation == "move" and isinstance(body["folderId"], str):
            self._folder(body["folderId"])
        assets = []
        # Like the API, only restoring and deleting for good see assets in the trash, and both need
        # ``assets:trash``: deleting for good bypasses the trash, so wherever the asset is.
        include_trashed = operation in ("delete-permanently", "restore")
        for asset_id in dict.fromkeys(asset_ids):
            asset = self._asset(asset_id, include_trashed)
            if include_trashed:
                self._require_grant("assets:trash", asset.get("folderId"))
            # A child is part of its parent's one decision: deleted and restored only with it.
            if operation in ("delete", "delete-permanently", "restore") and asset.get("parentId"):
                raise _Failure(error_codes.ASSET_CHILD_NOT_DELETABLE)
            if operation == "move" and asset.get("parentId"):
                raise _Failure(error_codes.ASSET_CHILD_NOT_MOVABLE)
            assets.append(asset)
        batch_id = self.create_id("batch")
        for asset in assets:
            if operation == "delete":
                self._delete_or_trash(asset, batch_id)
            elif operation == "delete-permanently":
                self._delete_or_trash(asset, batch_id, permanent=True)
            elif operation == "auto-tag":
                self._request_auto_tagging(asset, now)
            elif operation == "restore":
                # Like the API, an asset whose externalId a live asset holds stays in the trash.
                if asset.get("trashedAt") and not (
                        asset.get("externalId") and self._external_id_holder(asset["externalId"], asset["id"])):
                    self._restore_trashed(asset, batch_id)
            elif operation == "remove-content":
                self._remove_content(asset, now, batch_id)
            elif operation == "move":
                # Its children move with it.
                self._move_with_children(asset, body["folderId"], now)
            else:
                edited = _batch_edited_values(asset, operation, body)
                if edited is not None:
                    asset.update(edited, updatedAt=now)
        return {"batchId": batch_id, "status": "queued", "assetCount": len(assets)}

    def _delete_or_trash(self, asset: dict[str, Any], batch_id: str | None = None,
                         permanent: bool = False) -> dict[str, Any] | None:
        """Like the API (deleteOrTrashAsset): into the project's trash, with its child assets,
        recording ``asset.trashed``; or for good, recording ``asset.deleted``, with ``permanent``
        (from the trash or not) or when the project keeps no trash (``trashRetentionDays`` 0).
        Returns the trashed asset, or ``None`` once it is deleted for good."""
        if permanent or self._project_settings_view()["settings"]["trashRetentionDays"] == 0:
            for asset_id in [asset["id"], *self._descendant_ids(asset)]:
                self.image_storage.content.pop(asset_id, None)
                self.database_storage.assets.pop(asset_id, None)
                self._pending_reviews.pop(asset_id, None)
                self._early_reviews.pop(asset_id, None)
                self._uploads.pop(asset_id, None)
                self._processing_options.pop(asset_id, None)
            self._unlink_deleted_version(asset)
            self._lifecycle_event("asset.deleted", asset, batch_id=batch_id)
            return None
        self._set_trashed_at(asset, self.now())
        self._lifecycle_event("asset.trashed", asset, batch_id=batch_id)
        return asset

    def _restore_trashed(self, asset: dict[str, Any], batch_id: str | None = None) -> dict[str, Any]:
        """Bring a trashed asset back with its child assets, recording ``asset.restored``."""
        self._set_trashed_at(asset, None)
        self._lifecycle_event("asset.restored", asset, batch_id=batch_id)
        return asset

    def _set_trashed_at(self, asset: dict[str, Any], trashed_at: int | None) -> None:
        """Set ``trashedAt`` on the asset and its child assets, as the API's trash does."""
        now = self.now()
        for asset_id in [*self._descendant_ids(asset), asset["id"]]:
            stored = self.database_storage.assets.get(asset_id)
            if stored is not None:
                stored.update(trashedAt=trashed_at, updatedAt=now)

    def _move_with_children(self, asset: dict[str, Any], folder_id: str | None, now: int) -> None:
        """File the asset and every asset extracted from it, at any depth, in ``folder_id``."""
        for asset_id in [asset["id"], *self._descendant_ids(asset)]:
            self.database_storage.assets[asset_id].update(folderId=folder_id, updatedAt=now)

    def _descendant_ids(self, asset: Mapping[str, Any]) -> list[str]:
        """The IDs of the asset's descendants: its child assets, theirs, and so on."""
        found = {asset["id"]}
        added = True
        while added:
            added = False
            for other in self._project_assets():
                if other.get("parentId") in found and other["id"] not in found:
                    found.add(other["id"])
                    added = True
        found.discard(asset["id"])
        return list(found)

    def _existing_asset(self, options: Mapping[str, Any], whole: bool) -> dict[str, Any] | None:
        """The asset an upload with ``returnExisting`` returns instead of being stored, if there is
        one. ``whole`` is false for a first part and a bundle, which can't ask for it."""
        return_existing, external_id = options.get("returnExisting"), options.get("externalId")
        if return_existing is not None and not isinstance(return_existing, bool):
            raise _invalid_field("validation/invalid-type", "returnExisting", return_existing)
        # A bundle's sub-asset is refused for it by ``_as_bundle_sub_asset``.
        if not return_existing or options.get("parentId"):
            return None
        if not external_id or options.get("overwrite") or not whole:
            raise _Failure(error_codes.VALIDATION_INVALID_REQUEST,
                           "returnExisting needs an externalId, and one whole upload that isn't an overwrite",
                           details={"field": "returnExisting"})
        return self._external_id_holder(external_id)

    def _resolve_overwrite_external_id(self, options: Mapping[str, Any]) -> tuple[str | None, str | None]:
        """The ``externalId`` and ``versionExternalId`` an upload is stored with, as the API resolves
        them (resolveOverwriteExternalId): without ``overwrite``, an external ID another asset holds
        is refused with ``asset/duplicate-external-id``; with it, that external ID is only claimed,
        for :meth:`_settle_version` to take over once the upload is approved."""
        external_id, overwrite = options.get("externalId"), options.get("overwrite")
        if overwrite is not None and not isinstance(overwrite, bool):
            raise _invalid_field("validation/invalid-type", "overwrite", overwrite)
        if overwrite and not external_id:
            raise _Failure(error_codes.VALIDATION_INVALID_REQUEST,
                           "overwrite needs the externalId of the asset to replace", details={"field": "overwrite"})
        if not external_id:
            return None, None
        holder = self._external_id_holder(external_id)
        if holder is None:
            return external_id, None
        if not overwrite:
            raise _duplicate_external_id(holder)
        return None, external_id

    def _settle_version(self, asset: dict[str, Any]) -> None:
        """Like the API (settleAssetVersion), after every decision: an overwrite upload still
        claiming its external ID takes it over once it is approved (allowed or limited, and not held
        for a person to decide). The earlier holder gives it up, keeping ``versionExternalId`` and
        recording ``replacedByAssetId`` and ``asset.replaced``; the new asset records
        ``previousAssetId``. A refused upload keeps waiting, so a reviewer who later allows it moves
        the external ID then."""
        moderation = asset["classification"]["moderation"]
        claiming = (asset.get("versionExternalId") and not asset.get("externalId") and not asset.get("previousAssetId")
                    and not asset.get("replacedByAssetId") and not asset.get("parentId") and not asset.get("trashedAt"))
        pending = moderation.get("pendingReview") or {}
        approved = (moderation["decision"] in ("allowed", "limited") and not _misses_requirement(asset)
                    and pending.get("reason") not in ("held", "uncertain"))
        if not claiming or not approved or asset["content"]["status"] == "removed":
            return
        external_id = asset["versionExternalId"]
        now = self.now()
        previous = self._external_id_holder(external_id, asset["id"])
        if previous is not None:
            # The event names the external ID the earlier version held.
            self._lifecycle_event("asset.replaced", previous, actor=_AUTOMATED_ACTOR,
                                  replaced_by_asset_id=asset["id"])
            previous.update(externalId=None, versionExternalId=external_id, replacedByAssetId=asset["id"],
                            updatedAt=now)
        asset.update(externalId=external_id, previousAssetId=previous["id"] if previous else None, updatedAt=now)

    def _rollback_version(self, asset: dict[str, Any]) -> dict[str, Any]:
        """``POST /assets/:assetId/rollback``, as the API makes an earlier version current again
        (rollbackAssetVersion): the versions after it leave the chain as standalone assets without
        an external ID, and it takes the external ID back. The current version is returned as it
        is."""
        if asset.get("externalId") and not asset.get("replacedByAssetId"):
            return asset
        external_id = asset.get("versionExternalId")
        if not asset.get("replacedByAssetId") or not external_id:
            raise _not_restorable("not-a-version")
        if asset["content"]["status"] == "removed":
            raise _not_restorable("content-removed")
        moderation = asset["classification"]["moderation"]
        pending = moderation.get("pendingReview") or {}
        if (moderation.get("decision") not in ("allowed", "limited") or _misses_requirement(asset)
                or pending.get("reason") in ("held", "uncertain")):
            raise _not_restorable("not-approved")
        now = self.now()
        holder: dict[str, Any] | None = None
        seen = {asset["id"]}
        newer = self.database_storage.assets.get(asset["replacedByAssetId"])
        while newer is not None and newer["id"] not in seen:
            seen.add(newer["id"])
            if newer.get("externalId") == external_id and not newer.get("trashedAt"):
                holder = newer
            following = newer.get("replacedByAssetId")
            newer.update(externalId=None, versionExternalId=None, previousAssetId=None, replacedByAssetId=None,
                         updatedAt=now)
            newer = self.database_storage.assets.get(following) if following else None
        asset.update(externalId=external_id, versionExternalId=None, replacedByAssetId=None, updatedAt=now)
        if holder is not None:
            self._lifecycle_event("asset.replaced", holder, replaced_by_asset_id=asset["id"])
        return asset

    def _unlink_deleted_version(self, asset: Mapping[str, Any]) -> None:
        """Keep a version chain whole when a version is deleted for good, as the API does
        (unlinkDeletedVersion): its newer version now replaces its older one."""
        now = self.now()
        older = self.database_storage.assets.get(asset.get("previousAssetId") or "")
        newer = self.database_storage.assets.get(asset.get("replacedByAssetId") or "")
        if older is not None:
            older.update(replacedByAssetId=asset.get("replacedByAssetId"), updatedAt=now)
        if newer is not None:
            newer.update(previousAssetId=asset.get("previousAssetId"), updatedAt=now)

    def _list_versions(self, asset: dict[str, Any], query: dict[str, Any]) -> dict[str, Any]:
        """``GET /assets/:assetId/versions``, as the API lists them (listAssetVersions): newest
        first, from the version holding the external ID back through each one it replaced.
        ``cursor`` is the ID of the next, older version, as ``nextCursor`` gave it."""
        page_size = _bounded_int(query.get("pageSize", _DEFAULT_PAGE_SIZE), "pageSize", _MAX_PAGE_SIZE, coerce=True)

        def in_project(asset_id: Any) -> dict[str, Any] | None:
            found = self.database_storage.assets.get(asset_id) if asset_id else None
            return found if found is not None and found["projectId"] == self.project_id else None

        if query.get("cursor"):
            following = in_project(query["cursor"])
        else:
            following, seen = asset, {asset["id"]}
            newer = in_project(asset.get("replacedByAssetId"))
            while newer is not None and newer["id"] not in seen:
                seen.add(newer["id"])
                following = newer
                newer = in_project(newer.get("replacedByAssetId"))
        items: list[dict[str, Any]] = []
        listed: set[str] = set()
        while following is not None and len(items) < page_size and following["id"] not in listed:
            listed.add(following["id"])
            items.append(following)
            following = in_project(following.get("previousAssetId"))
        next_cursor = following["id"] if following is not None and following["id"] not in listed else None
        return {"items": items, "nextCursor": next_cursor, "hasMore": next_cursor is not None}

    def _remove_content(self, asset: dict[str, Any], now: int, batch_id: str | None = None) -> dict[str, Any]:
        # Like the API: the record and report stay; stored content, extracted text and the
        # placeholder go. Content already removed keeps its reason, and an asset.content-removed
        # event is recorded either way.
        self.image_storage.content.pop(asset["id"], None)
        content = asset["content"]
        if content["status"] == "removed":
            content.update(_NO_RENDERING)
        else:
            content.update(status="removed", removalReason="requested", updatedAt=now, extractedText=None, maskedText=None,
                           metadata=None, **_NO_RENDERING)
            asset["context"] = None
            asset["updatedAt"] = now
        self._lifecycle_event("asset.content-removed", asset, batch_id=batch_id)
        return asset

    def _dispatch_folder(self, method: str, identifier: str, suffix: str, body: dict[str, Any]) -> Any:
        folders = self.database_storage.folders
        # Like the API, a new name is checked against the schema before the folder is looked up.
        name = _folder_name(body["name"]) if method == "PATCH" and not suffix and "name" in body else None
        folder = self._folder(identifier)
        if method == "GET":
            return folder
        if method == "DELETE":
            has_assets = any(a.get("folderId") == identifier for a in self._project_assets())
            has_children = any(f.get("parentId") == identifier for f in self._project_folders())
            if has_assets or has_children:
                raise _Failure(error_codes.FOLDER_NOT_EMPTY,
                               details={"hasAssets": has_assets, "hasChildren": has_children})
            del folders[identifier]
            return None
        if suffix == "move":
            parent = body["parentId"]
            current, visited = parent, set()
            while current:
                if current == identifier or current in visited:
                    raise _Failure(error_codes.FOLDER_PARENT_CYCLE)
                visited.add(current)
                current = self._folder(current).get("parentId")
            if parent != folder.get("parentId"):
                self._unique(folder["name"], parent, identifier)
            folder["parentId"] = parent
        elif name is not None and name != folder["name"]:
            self._unique(name, folder.get("parentId"), identifier)
            folder["name"] = name
        folder["updatedAt"] = self.now()
        return folder

    # Platform settings, discussion threads, posts and authors live in memory, as the API keeps
    # them. Posts come only from imports: the mock has no widget. Counts (``postCount``,
    # ``replyCount``, ``publishedPosts``) are counted when read; a post counts when readers can
    # see it (``published`` or ``limited``). Imports ignore ``classify``, keep each line's status
    # and record no likes.

    def _thread(self, thread_id: str) -> dict[str, Any]:
        thread = self._threads.get(thread_id)
        if thread is None:
            raise _Failure(error_codes.THREAD_NOT_FOUND)
        return thread

    def _post(self, post_id: str) -> dict[str, Any]:
        post = self._posts.get(post_id)
        if post is None:
            raise _Failure(error_codes.POST_NOT_FOUND)
        return post

    @staticmethod
    def _cursor_page_query(query: Mapping[str, Any], filters: tuple[str, ...] = ()) -> None:
        """Refuse a list query the schema refuses: keys other than ``cursor``, ``pageSize`` and
        ``filters``, then ``pageSize``. The page itself checks the cursor."""
        unknown = next((key for key in query if key not in ("cursor", "pageSize", *filters)), None)
        if unknown is not None:
            raise _invalid_field("validation/unknown-field", "", {}, unknown)
        _bounded_int(query.get("pageSize", _DEFAULT_PAGE_SIZE), "pageSize", _MAX_PAGE_SIZE)

    def _dispatch_discussions(self, method: str, parts: list[str], query: dict[str, Any], body: dict[str, Any]) -> Any:
        """The routes under ``/threads`` and ``/posts``."""
        resource, identifier, rest = parts[0], parts[1], parts[2:]
        route = f"{method} {resource}/{'/'.join(rest)}"
        if route == "GET threads/":
            return self._thread_view(self._thread(identifier))
        if route == "PATCH threads/":
            return self._update_thread(identifier, body)
        if route == "DELETE threads/":
            return self._delete_thread(identifier)
        if route == "GET posts/":
            return self._post_view(self._post(identifier))
        if route == "PATCH posts/":
            return self._update_post(identifier, body)
        if route == "POST posts/decisions":
            return self._decide_post(identifier, body)
        raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")

    def _site_folder_id(self, folder_id: Any, path: str = "settings.defaultFolderId") -> str | None:
        """A project's default folder: ``None`` (the project's root) or one of the project's folders."""
        if folder_id is None:
            return None
        if not isinstance(folder_id, str):
            raise _invalid_field("validation/invalid-type", path, folder_id)
        return cast(str, self._folder(folder_id)["id"])

    # Custom domains live in memory, as CustomDomains.ts keeps them, and are never checked: each
    # stays ``pending-dns``. Deleting a project leaves its domains.

    def _domain(self, domain_id: str) -> dict[str, Any]:
        domain = self._domains.get(domain_id)
        if domain is None:
            raise _Failure(error_codes.CUSTOM_DOMAIN_NOT_FOUND)
        return domain


    @staticmethod
    def _check_domain_options(body: dict[str, Any]) -> dict[str, Any]:
        """What a domain serves, of the options the body holds."""
        return {field: _check_boolean(body[field], field)
                for field in ("cloudinaryPaths", "sharedPages") if field in body}

    def _list_domains(self, query: dict[str, Any]) -> dict[str, Any]:
        self._cursor_page_query(query)
        return self._page(list(self._domains.values()),query,f"domains:{self.project_id}")

    def _create_domain(self, body: dict[str, Any]) -> dict[str, Any]:
        """``POST /projects/:projectId/domains``: the project must be the project's, the 11th domain
        is ``custom-domain/limit-reached`` and a hostname already added is
        ``custom-domain/hostname-taken``."""
        _reject_unknown_keys(body, "", _DOMAIN_CREATE_KEYS)
        hostname = _check_domain_hostname(body.get("hostname", _ABSENT))
        options = self._check_domain_options(body)
        if len(self._domains) >= _CUSTOM_DOMAINS_MAX_PER_PROJECT:
            raise _Failure(error_codes.CUSTOM_DOMAIN_LIMIT_REACHED, details={"limit": _CUSTOM_DOMAINS_MAX_PER_PROJECT})
        if any(domain["hostname"] == hostname for domain in self._domains.values()):
            raise _Failure(error_codes.CUSTOM_DOMAIN_HOSTNAME_TAKEN, details={"hostname": hostname})
        now = self.now()
        domain_id = self.create_id("dom")
        domain: dict[str, Any] = {
            "id": domain_id, "projectId": self.project_id,
            "hostname": hostname, "status": "pending-dns",
            "verificationRecord": {"type": "TXT", "name": f"_calmlens-verification.{hostname}", "value": f"calmlens-verification={domain_id}"},
            "dnsRecord": {"type": "CNAME", "name": hostname, "value": _DOMAIN_CNAME_TARGET}, "problems": [],
            "cloudinaryPaths": False, "sharedPages": False, "checkedAt": None,
            "createdAt": now, "updatedAt": now, **options}
        self._domains[domain["id"]] = domain
        return domain

    def _update_domain(self, domain_id: str, body: dict[str, Any]) -> dict[str, Any]:
        """``PATCH /domains/:domainId``: changes only what the body holds; ``projectId: null`` clears it."""
        _reject_unknown_keys(body, "", _DOMAIN_UPDATE_KEYS)
        options = self._check_domain_options(body)
        domain = self._domain(domain_id)
        domain.update(options, updatedAt=self.now())
        return domain

    def _delete_domain(self, domain_id: str) -> None:
        """``DELETE /domains/:domainId``: the domain stops serving; its assets stay."""
        self._domain(domain_id)
        del self._domains[domain_id]

    # Shared pages live in memory, as SharedPages.ts keeps them. The mock serves none of them:
    # ``url`` is a link of the API's shape that opens nothing, and no files arrive through it.

    def _shared_page(self, shared_page_id: str) -> dict[str, Any]:
        page = self._shared_pages.get(shared_page_id)
        if page is None:
            raise _Failure(error_codes.SHARED_PAGE_NOT_FOUND)
        return page

    def _shared_page_view(self, page: dict[str, Any]) -> dict[str, Any]:
        expired = page["expiresAt"] is not None and page["expiresAt"] <= self.now()
        return {**page, "url": f"https://mock.calmlens.page/{page['slug'] or page['id'][len('shr_'):]}",
                "status": "expired" if expired else "active"}

    @staticmethod
    def _check_shared_page_section(value: Any, path: str) -> dict[str, Any]:
        section = _check_object(value, path)
        title, folder_id, asset_ids = (section.get(key) for key in ("title", "folderId", "assetIds"))
        if title is not None:
            title = _check_string(title, f"{path}.title", 1, 120)
        if folder_id is not None:
            _check_id(folder_id, _FOLDER_ID_PATTERN, f"{path}.folderId")
        include_subfolders = _check_boolean(section.get("includeSubfolders", True), f"{path}.includeSubfolders")
        if asset_ids is not None:
            assets_path = f"{path}.assetIds"
            if not isinstance(asset_ids, list):
                raise _invalid_field("validation/invalid-type", assets_path, asset_ids)
            if not asset_ids:
                raise _invalid_field("validation/too-small", assets_path, asset_ids)
            if len(asset_ids) > _SHARED_PAGE_SECTION_MAX_ASSETS:
                raise _invalid_field("validation/too-big", assets_path, asset_ids)
            for index, asset_id in enumerate(asset_ids):
                _check_id(asset_id, _ASSET_ID_PATTERN, f"{assets_path}.{index}")
        _reject_unknown_keys(section, path, _SHARED_PAGE_SECTION_KEYS)
        if (folder_id is None) == (asset_ids is None):
            raise _invalid_field("validation/invalid-value", path, section)
        return {"title": title, "folderId": folder_id,
                "includeSubfolders": folder_id is not None and include_subfolders,
                "assetIds": None if asset_ids is None else list(dict.fromkeys(asset_ids))}

    @staticmethod
    def _check_shared_page_emails(value: Any) -> list[str]:
        if not isinstance(value, list):
            raise _invalid_field("validation/invalid-type", "allowedEmails", value)
        if len(value) > _SHARED_PAGE_MAX_ALLOWED_EMAILS:
            raise _invalid_field("validation/too-big", "allowedEmails", value)
        entries: dict[str, None] = {}
        for index, email in enumerate(value):
            path = f"allowedEmails.{index}"
            if not isinstance(email, str):
                raise _invalid_field("validation/invalid-type", path, email)
            entry = email.strip().lower()
            if _js_length(entry) > 254 or not _SHARED_PAGE_ALLOWED_EMAIL.fullmatch(entry):
                raise _invalid_field("validation/invalid-value", path, entry)
            entries[entry] = None
        return list(entries)

    def _check_shared_page_body(self, body: dict[str, Any], update: bool) -> dict[str, Any]:
        """The settings a request holds, as a page keeps them. Only an update takes ``null`` to clear
        the text, cover and password."""
        _reject_unknown_keys(body, "", _SHARED_PAGE_KEYS)
        settings: dict[str, Any] = {}
        #: What the body holds, with what an update clears already settled.
        given: dict[str, Any] = {}
        for field, value in body.items():
            if value is None and (
                    field in ("collect", "maxDownloads", "allowedEmails", "expiresAt")
                    or update and field in ("title", "message", "slug", "coverAssetId", "password")):
                settings["passwordProtected" if field == "password" else field] = (
                    False if field == "password" else None)
            else:
                given[field] = value
        if "sections" in given:
            sections = given["sections"]
            if not isinstance(sections, list):
                raise _invalid_field("validation/invalid-type", "sections", sections)
            if len(sections) > _SHARED_PAGE_MAX_SECTIONS:
                raise _invalid_field("validation/too-big", "sections", sections)
            settings["sections"] = [self._check_shared_page_section(section, f"sections.{index}")
                                    for index, section in enumerate(sections)]
        if "collect" in given:
            collect = _check_object(given["collect"], "collect")
            if collect.get("folderId") is not None:
                _check_id(collect["folderId"], _FOLDER_ID_PATTERN, "collect.folderId")
            _reject_unknown_keys(collect, "collect", ("folderId",))
            settings["collect"] = {"folderId": collect.get("folderId")}
        for field, most in (("title", 120), ("message", 1000)):
            if field in given:
                settings[field] = _check_string(given[field], field, 1, most)
        if "slug" in given:
            if not isinstance(given["slug"], str):
                raise _invalid_field("validation/invalid-type", "slug", given["slug"])
            slug = given["slug"].strip().lower()
            if (not 3 <= len(slug) <= 60 or not _SHARED_PAGE_SLUG.fullmatch(slug)
                    or _SHARED_PAGE_TOKEN.fullmatch(slug) or slug in _SHARED_PAGE_RESERVED_SLUGS):
                raise _invalid_field("validation/invalid-value", "slug", slug)
            settings["slug"] = slug
        if "coverAssetId" in given:
            settings["coverAssetId"] = _check_id(given["coverAssetId"], _ASSET_ID_PATTERN, "coverAssetId")
        for field in ("allowDownload", "excludeAiSafetyFlagged", "allowAccessRequests"):
            if field in given:
                settings[field] = _check_boolean(given[field], field)
        # Checked but not kept: an API key has nobody to email.
        if "notifyCreator" in given:
            _check_boolean(given["notifyCreator"], "notifyCreator")
        if "maxDownloads" in given:
            settings["maxDownloads"] = _check_integer(given["maxDownloads"], "maxDownloads", 1,
                                                      _SHARED_PAGE_MAX_DOWNLOAD_LIMIT)
        if "allowedEmails" in given:
            settings["allowedEmails"] = self._check_shared_page_emails(given["allowedEmails"])
        if "password" in given:
            password = given["password"]
            if not isinstance(password, str):
                raise _invalid_field("validation/invalid-type", "password", password)
            if _js_length(password) < 6:
                raise _invalid_field("validation/too-small", "password", password)
            if _js_length(password) > 128:
                raise _invalid_field("validation/too-big", "password", password)
            settings["passwordProtected"] = True
        if "expiresAt" in given:
            settings["expiresAt"] = _check_integer(given["expiresAt"], "expiresAt", 1, 2 ** 53 - 1)
        return settings

    def _shared_asset(self, asset_id: str) -> dict[str, Any] | None:
        """One of the project's assets that a page can show: not a child asset, nor in the trash."""
        asset = self.database_storage.assets.get(asset_id)
        return (asset if asset and asset["projectId"] == self.project_id and not asset.get("trashedAt")
                and not asset.get("parentId") else None)

    def _put_shared_page(self, page: dict[str, Any], settings: dict[str, Any], new: bool) -> dict[str, Any]:
        """Keeps ``page`` with ``settings``, in the order the API checks them: what it shows must
        exist unless it showed it already, and it must show or collect something."""
        kept_folders = {section["folderId"] for section in page["sections"]}
        kept_assets = {asset_id for section in page["sections"] for asset_id in section["assetIds"] or ()}
        sections = settings.get("sections", [])
        for section in sections:
            if section["folderId"] and section["folderId"] not in kept_folders:
                self._folder(section["folderId"])
        named = dict.fromkeys(asset_id for section in sections for asset_id in section["assetIds"] or ())
        missing = [asset_id for asset_id in named
                   if asset_id not in kept_assets and not self._shared_asset(asset_id)]
        if missing:
            raise _Failure(error_codes.ASSET_NOT_FOUND, details={"assetIds": missing})
        cover = settings.get("coverAssetId")
        if cover and cover != page["coverAssetId"]:
            if (self._shared_asset(cover) or {}).get("type") != "image":
                raise _Failure(error_codes.ASSET_NOT_FOUND, details={"assetIds": [cover]})
        expires_at = settings.get("expiresAt")
        if expires_at is not None and expires_at <= self.now():
            raise _Failure(error_codes.SHARED_PAGE_EXPIRY_INVALID)
        collect = settings.get("collect")
        if collect:
            settings = {**settings, "collect": {"fileCount": 0, "lastFileAt": None,
                                                **(page["collect"] or {}), **collect}}
        updated = {**page, **settings}
        if not updated["sections"] and not updated["collect"]:
            raise _Failure(error_codes.SHARED_PAGE_EMPTY)
        if new and len(self._shared_pages) >= _SHARED_PAGES_MAX_PER_PROJECT:
            raise _Failure(error_codes.SHARED_PAGE_LIMIT_REACHED, details={"limit": _SHARED_PAGES_MAX_PER_PROJECT})
        slug = settings.get("slug")
        if slug and any(other["slug"] == slug and other["id"] != page["id"]
                        for other in self._shared_pages.values()):
            raise _Failure(error_codes.SHARED_PAGE_SLUG_TAKEN, details={"slug": slug})
        # Files come through an uploader, which refuses a folder the project doesn't have.
        if collect and collect["folderId"] and collect["folderId"] not in self.database_storage.folders:
            raise _Failure(error_codes.UPLOADER_INVALID_FOLDER)
        self._shared_pages[page["id"]] = updated
        return self._shared_page_view(updated)

    def _list_shared_pages(self, query: dict[str, Any]) -> dict[str, Any]:
        """``GET /projects/:projectId/shared-pages``: newest first, or only those showing ``folderId``."""
        self._cursor_page_query(query, ("folderId",))
        folder_id = query.get("folderId")
        if folder_id is not None:
            self._folder(_check_id(folder_id, _FOLDER_ID_PATTERN, "folderId"))
        pages = [self._shared_page_view(page) for page in self._shared_pages.values()
                 if folder_id is None or any(section["folderId"] == folder_id for section in page["sections"])]
        return self._page(pages, query, f"shared-pages:{self.project_id}:{folder_id or ''}")

    def _create_shared_page(self, body: dict[str, Any]) -> dict[str, Any]:
        """``POST /projects/:projectId/shared-pages``: a page that shows folders and assets, collects
        files, or both, for seven days unless ``expiresAt`` says otherwise."""
        settings = self._check_shared_page_body(body, False)
        now = self.now()
        return self._put_shared_page({
            "id": self.create_id("shr"), "projectId": self.project_id, "slug": None,
            "title": None, "message": None, "coverAssetId": None, "sections": [], "collect": None,
            "allowDownload": True, "maxDownloads": None, "notifyCreator": False,
            "excludeAiSafetyFlagged": False, "allowedEmails": None, "allowAccessRequests": False,
            "viewCount": 0, "downloadCount": 0, "lastViewedAt": None, "passwordProtected": False,
            "expiresAt": now + _SHARED_PAGE_DEFAULT_LIFETIME_MS,
            "createdAt": now, "updatedAt": now}, settings, new=True)

    def _update_shared_page(self, shared_page_id: str, body: dict[str, Any]) -> dict[str, Any]:
        """``PATCH /shared-pages/:sharedPageId``: changes only what the body holds."""
        settings = self._check_shared_page_body(body, True)
        page = self._shared_page(shared_page_id)
        return self._put_shared_page({**page, "updatedAt": self.now()}, settings, new=False)

    def _delete_shared_page(self, shared_page_id: str) -> None:
        """``DELETE /shared-pages/:sharedPageId``: the page stops opening; its assets stay."""
        self._shared_page(shared_page_id)
        del self._shared_pages[shared_page_id]

    def _import_discussions(self, project_id: str, body: dict[str, Any]) -> dict[str, Any]:
        """``POST /projects/:projectId/discussion-imports``, line by line in order, like DiscussionServerApi.ts:
        a line imported before is skipped, or with ``update`` corrected; a
        line with no text is a deleted placeholder; otherwise its thread is found by key (or created), and a
        reply whose parent isn't imported in that thread fails with ``post/parent-not-found``."""
        _reject_unknown_keys(body, "", ("posts", "classify", "update"))
        lines = _check_import_lines(body.get("posts", _ABSENT), self.now())
        for flag in ("classify", "update"):
            if flag in body and not isinstance(body[flag], bool):
                raise _invalid_field("validation/invalid-type", flag, body[flag])
        update = body.get("update") is True
        result: dict[str, Any] = {"imported": 0, "updated": 0, "skipped": 0, "failed": []}
        seen: set[str] = set()
        for line in lines:
            existing = self._imported_post(project_id, line["id"])
            first = line["id"] not in seen
            seen.add(line["id"])
            if existing is not None:
                if update and first and self._update_imported_post(existing, line):
                    result["updated"] += 1
                else:
                    result["skipped"] += 1
                continue
            thread = self._import_thread(project_id, line["thread"], line["createdAt"])
            parent = self._imported_post(project_id, cast(str, line["parentId"])) if line["parentId"] else None
            if line["parentId"] and (parent is None or parent["threadId"] != thread["id"]):
                result["failed"].append({"id": line["id"], "code": error_codes.POST_PARENT_NOT_FOUND})
                continue
            author = self._import_discussion_author(line["author"], line["createdAt"])
            post = {"id": self.create_id("post"), "projectId": project_id, "threadId": thread["id"],
                    "parentId": parent["id"] if parent else None, "depth": parent["depth"] + 1 if parent else 0,
                    "authorId": author["authorId"], "body": "" if line["status"] == "deleted" else line["body"],
                    "title": None if line["status"] == "deleted" else line["title"],
                    "rating": line["rating"],
                    "verified": False if line["status"] == "deleted" else line["verified"],
                    "status": line["status"], "removedBy": "moderator" if line["status"] == "removed" else None,
                    "removal": None,
                    "featured": False, "likes": 0, "source": "imported", "importId": line["id"],
                    "createdAt": line["createdAt"], "editedAt": None, "revision": 1, "updatedAt": self.now()}
            self._posts[post["id"]] = post
            if _is_visible_post(post):
                thread["lastPostAt"] = max(thread["lastPostAt"] or 0, post["createdAt"])
            result["imported"] += 1
        return result

    def _update_imported_post(self, post: dict[str, Any], line: Mapping[str, Any]) -> bool:
        """Corrects a post imported before from its line again, and says whether it changed: an
        import takes a post down or deletes it but never brings one back, and a deleted post stays
        as it is."""
        current = post["status"]
        if current == "deleted":
            return False
        status = line["status"] if line["status"] in ("deleted", "removed") else current
        text = "" if status == "deleted" else line["body"]
        if status == current and text == post["body"]:
            return False
        if status == "removed":
            post["removedBy"] = post["removedBy"] or "moderator"
        elif status == "deleted":
            post["removedBy"] = None
            post["removal"] = None
        post.update(status=status, body=text, revision=post["revision"] + 1, updatedAt=self.now())
        return True

    def _imported_post(self, project_id: str, import_id: str) -> dict[str, Any] | None:
        return next((post for post in self._posts.values()
                     if post["projectId"] == project_id and post["importId"] == import_id), None)

    def _import_thread(self, project_id: str, line_thread: Mapping[str, Any], created_at: int) -> dict[str, Any]:
        """The project's thread for the line's key, created at ``created_at`` on first use; the line's
        URL and title, when it has them, replace the thread's."""
        thread = next((candidate for candidate in self._threads.values()
                       if candidate["projectId"] == project_id and candidate["key"] == line_thread["key"] and candidate["namespace"] == line_thread["namespace"]), None)
        if thread is None:
            thread = {"id": self.create_id("thr"), "projectId": self.project_id, "namespace": line_thread["namespace"],
                      "key": line_thread["key"], "url": None, "title": None, "status": line_thread.get("status") or "open",
                      "visibility": "public", "members": [],
                      "premoderation": None, "createdAt": created_at, "lastPostAt": None, "revision": 1}
            self._threads[thread["id"]] = thread
        elif line_thread.get("status"):
            thread["status"] = line_thread["status"]
        if line_thread["url"]:
            thread["url"] = line_thread["url"]
        if line_thread["title"]:
            thread["title"] = line_thread["title"]
        return thread

    def _import_discussion_author(self, line_author: Mapping[str, Any], seen_at: int) -> dict[str, Any]:
        """Finds or creates the unified ``Author`` for an imported post's author. SSO users share
        their project ``authorId``; email-only guests get a generated ``athr_`` ID keyed by
        ``subject``."""
        subject = f"sso:{line_author['id']}" if line_author["id"] is not None else f"email:{line_author['email']}"
        name = line_author["name"] or "Reader"
        authors = self._project_authors()
        existing = (authors.get(line_author["id"]) if line_author["id"] is not None
                    else next((candidate for candidate in authors.values() if candidate.get("subject") == subject), None))
        if existing is not None:
            existing["subject"] = subject
            existing["name"] = name
            if line_author["email"]:
                existing["email"] = line_author["email"]
            existing["lastSeenAt"] = max(existing["lastSeenAt"], seen_at)
            return existing
        author_id = cast(str, line_author["id"]) if line_author["id"] is not None else self.create_id("athr")
        self._touch_author(author_id, seen_at)
        created = authors[author_id]
        created["subject"] = subject
        created["name"] = name
        created["email"] = line_author["email"]
        return created

    def _thread_view(self, thread: Mapping[str, Any]) -> dict[str, Any]:
        count = 0
        buckets = [0, 0, 0, 0, 0]
        rating_total = 0
        rating_sum = 0
        for post in self._posts.values():
            if post["threadId"] == thread["id"] and _is_visible_post(post):
                count += 1
                rating = post.get("rating")
                if post["parentId"] is None and isinstance(rating, int) and 1 <= rating <= 5:
                    buckets[rating - 1] += 1
                    rating_total += 1
                    rating_sum += rating
        average = round(rating_sum / rating_total, 1) if rating_total > 0 else 0
        return {**thread, "postCount": count, "ratingSummary": {
            "count": rating_total,
            "average": average,
            "counts": {"1": buckets[0], "2": buckets[1], "3": buckets[2], "4": buckets[3], "5": buckets[4]},
        }}

    def _list_threads(self, project_id: str, query: dict[str, Any]) -> dict[str, Any]:
        """``GET /projects/:projectId/threads``: newest first, by ``status``, ``key``/``keys``,
        ``namespace``, ``visibility`` and ``memberId``."""
        self._cursor_page_query(query, ("status", "key", "keys", "namespace", "visibility", "memberId"))
        status = query.get("status")
        if status is not None and status not in ("open", "closed"):
            raise _invalid_field("validation/invalid-value", "status", status)
        key = str(query["key"]).strip() if "key" in query else None
        if key is not None and not key:
            raise _invalid_field("validation/too-small", "key", key)
        keys: list[str] | None = None
        if "keys" in query:
            raw_keys = query["keys"]
            if isinstance(raw_keys, str):
                keys = raw_keys.split(",")
            elif isinstance(raw_keys, (list, tuple)):
                keys = list(raw_keys)
            else:
                keys = [raw_keys]
            if not keys:
                raise _invalid_field("validation/too-small", "keys", keys)
            if len(keys) > 50:
                raise _invalid_field("validation/too-big", "keys", keys)
            keys = [_check_string(entry.strip() if isinstance(entry, str) else entry, f"keys.{index}", 1, _THREAD_KEY_MAX_LENGTH)
                    for index, entry in enumerate(keys)]
        namespace = _check_string(query["namespace"], "namespace", 1, 64) if "namespace" in query else None
        visibility = query.get("visibility")
        if visibility is not None:
            _check_enum(visibility, "visibility", _THREAD_VISIBILITIES)
        member_id = _check_author_id(query["memberId"], "memberId") if "memberId" in query else None
        threads = [thread for thread in self._threads.values() if thread["projectId"] == project_id and (namespace is None or thread["namespace"] == namespace)
                   and (status is None or thread["status"] == status) and (key is None or thread["key"] == key)
                   and (keys is None or thread["key"] in keys)
                   and (visibility is None or thread["visibility"] == visibility)
                   and (member_id is None or member_id in thread["members"])]
        sorted_keys = ",".join(sorted(keys)) if keys is not None else ""
        page = self._page(threads, query, f"threads:{project_id}:{namespace}:{status or ''}:{key or ''}:{sorted_keys}"
                                          f":{visibility or ''}:{member_id or ''}")
        page["items"] = [self._thread_view(thread) for thread in page["items"]]
        return page

    @staticmethod
    def _check_positive_revision(body: Mapping[str, Any]) -> int | None:
        if "revision" not in body:
            return None
        revision = body["revision"]
        if not _is_whole_number(revision):
            raise _invalid_field("validation/invalid-type", "revision", revision)
        if revision < 1:
            raise _invalid_field("validation/too-small", "revision", revision)
        return int(revision)

    def _create_thread(self, project_id: str, body: dict[str, Any]) -> dict[str, Any]:
        """``POST /projects/:projectId/threads``: a thread with no posts yet, public unless
        ``visibility`` says ``private``, which needs ``members``."""
        namespace = _check_string(body["namespace"], "namespace", 1, 64) if "namespace" in body else "default"
        key = _check_string(body.get("key", _ABSENT), "key", 1, _THREAD_KEY_MAX_LENGTH)
        visibility = body.get("visibility", "public")
        _check_enum(visibility, "visibility", _THREAD_VISIBILITIES)
        members = _check_thread_members(body["members"], 1) if "members" in body else None
        title = _check_thread_title(body.get("title"), "title")
        url = _check_http_url(body.get("url"), "url")
        premoderation = body.get("premoderation")
        if premoderation is not None:
            _check_enum(premoderation, "premoderation", _DISCUSSION_PREMODERATIONS)
        _reject_unknown_keys(body, "", ("namespace", "key", "visibility", "members", "title", "url", "premoderation"))
        if (visibility == "private") != (members is not None):
            raise _invalid_field("validation/invalid-value", "members", body.get("members", _ABSENT))
        existing = next((thread for thread in self._threads.values() if thread["projectId"] == project_id
                         and thread["namespace"] == namespace and thread["key"] == key), None)
        if existing is not None:
            raise _Failure(error_codes.THREAD_ALREADY_EXISTS, details={"threadId": existing["id"]})
        thread = {"id": self.create_id("thr"), "projectId": project_id, "namespace": namespace, "key": key,
                  "url": url, "title": title, "status": "open", "visibility": visibility, "members": members or [],
                  "premoderation": premoderation, "createdAt": self.now(), "lastPostAt": None, "revision": 1}
        self._threads[thread["id"]] = thread
        return self._thread_view(thread)

    def _update_thread(self, thread_id: str, body: dict[str, Any]) -> dict[str, Any]:
        """``PATCH /threads/:threadId``: each field given changes, and the revision moves on."""
        _reject_unknown_keys(body, "", ("status", "premoderation", "title", "url", "members", "revision"))
        members = _check_thread_members(body["members"], 0) if "members" in body else None
        if "status" in body and body["status"] not in ("open", "closed"):
            raise _invalid_field("validation/invalid-value", "status", body["status"])
        if body.get("premoderation") is not None:
            _check_enum(body["premoderation"], "premoderation", _DISCUSSION_PREMODERATIONS)
        changes: dict[str, Any] = {key: body[key] for key in ("status", "premoderation") if key in body}
        if "title" in body:
            changes["title"] = _check_thread_title(body["title"], "title")
        if "url" in body:
            changes["url"] = _check_http_url(body["url"], "url")
        if members is not None:
            changes["members"] = members
        revision = self._check_positive_revision(body)
        thread = self._thread(thread_id)
        if members is not None and thread["visibility"] != "private":
            raise _Failure(error_codes.THREAD_NOT_PRIVATE)
        if revision is not None and revision != thread["revision"]:
            raise _Failure(error_codes.THREAD_CHANGED)
        if changes:
            thread.update(changes, revision=thread["revision"] + 1)
        return self._thread_view(thread)

    def _delete_thread(self, thread_id: str) -> dict[str, Any]:
        """``DELETE /threads/:threadId``: the thread goes, and its posts with it."""
        self._thread(thread_id)
        del self._threads[thread_id]
        self._posts = {post_id: post for post_id, post in self._posts.items() if post["threadId"] != thread_id}
        return {}

    def _post_view(self, post: Mapping[str, Any]) -> dict[str, Any]:
        author = self._project_authors().get(post["authorId"])
        replies = sum(1 for reply in self._posts.values()
                      if reply["parentId"] == post["id"] and _is_visible_post(reply))
        return {"id": post["id"], "projectId": post["projectId"], "threadId": post["threadId"],
                "parentId": post["parentId"], "depth": post["depth"],
                "author": {"authorId": post["authorId"],
                           "name": author["name"] if author and author.get("name") is not None else "",
                           "avatarUrl": None},
                "body": post["body"], "title": post.get("title"), "rating": post.get("rating"),
                "verified": bool(post.get("verified", False)), "attachments": [], "status": post["status"],
                "removedBy": post["removedBy"], "removal": copy.deepcopy(post["removal"]),
                # The mock masks no words.
                "maskedBody": None, "maskedTitle": None,
                "assetId": None, "featured": post["featured"], "likes": post["likes"], "replyCount": replies,
                "source": post["source"], "createdAt": post["createdAt"], "editedAt": post["editedAt"],
                "revision": post["revision"]}

    def _list_posts(self, project_id: str, query: dict[str, Any]) -> dict[str, Any]:
        """``GET /projects/:projectId/posts``: newest first, in any status, by thread, author or status."""
        self._cursor_page_query(query, ("threadId", "authorId", "status"))
        thread_id, author_id, status = query.get("threadId"), query.get("authorId"), query.get("status")
        if thread_id is not None and not _THREAD_ID.fullmatch(str(thread_id)):
            raise _invalid_field("validation/invalid-format", "threadId", thread_id)
        if author_id is not None:
            _check_string(author_id, "authorId", 1, 256)
        if status is not None:
            _check_enum(status, "status", _POST_STATUSES)
        posts = [post for post in self._posts.values() if post["projectId"] == project_id
                 and (thread_id is None or post["threadId"] == thread_id)
                 and (author_id is None or post["authorId"] == author_id)
                 and (status is None or post["status"] == status)]
        page = self._page(posts, query,
                          f"posts:{project_id}:{thread_id or ''}:{author_id or ''}:{status or ''}")
        page["items"] = [self._post_view(post) for post in page["items"]]
        return page

    def _decide_post(self, post_id: str, body: dict[str, Any]) -> dict[str, Any]:
        """``POST /posts/:postId/decisions``: the mock's posts are imported without an asset, so the
        decision is kept on the post itself."""
        decision, note, categories, reason = self._read_decision(
            body, [option for option in _REVIEW_DECISIONS if option != "purged"])
        post = self._post(post_id)
        if post["status"] == "deleted":
            raise _Failure(error_codes.POST_NOT_FOUND)
        status = {"allowed": "published", "limited": "limited"}.get(decision, "removed")
        if status == post["status"]:
            raise _Failure(error_codes.ASSET_DECISION_UNCHANGED)
        removed = status == "removed"
        post.update(status=status, removedBy="moderator" if removed else None,
                    removal={"reason": reason, "categories": list(categories or []), "note": note} if removed else None,
                    revision=post["revision"] + 1, updatedAt=self.now())
        return self._post_view(post)

    def _update_post(self, post_id: str, body: dict[str, Any]) -> dict[str, Any]:
        """``PATCH /posts/:postId``: ``featured`` features it."""
        _reject_unknown_keys(body, "", ("featured", "revision"))
        if "featured" in body and not isinstance(body["featured"], bool):
            raise _invalid_field("validation/invalid-type", "featured", body["featured"])
        revision = self._check_positive_revision(body)
        post = self._post(post_id)
        if revision is not None and revision != post["revision"]:
            raise _Failure(error_codes.POST_CHANGED)
        if body.get("featured") is True and post["status"] not in ("published", "limited"):
            raise _Failure(error_codes.POST_NOT_VISIBLE)
        was_featured = post["featured"]
        if "featured" in body:
            post.update(featured=body["featured"], revision=post["revision"] + 1, updatedAt=self.now())
        if post["featured"] != was_featured:
            thread = self._threads.get(post["threadId"])
            self._record_event(
                "post.featured" if post["featured"] else "post.unfeatured",
                facts=[
                    {"key": "thread-namespace", "value": thread["namespace"] if thread else "default"},
                    {"key": "thread-id", "value": post["threadId"]},
                    {"key": "thread-key", "value": thread["key"] if thread else ""},
                    {"key": "post-id", "value": post["id"]},
                    {"key": "author-id", "value": post["authorId"]},
                ],
            )
        return self._post_view(post)

    def _profile_of(self, author: Mapping[str, Any]) -> dict[str, Any] | None:
        """The Discussions profile stored on an author who signed in or was imported, or ``None``
        for an author only uploads name."""
        if author.get("name") is None:
            return None
        published = sum(1 for post in self._posts.values()
                        if post["authorId"] == author["authorId"] and _is_visible_post(post))
        # The mock imports and moderates no pictures.
        return {"name": author["name"], "avatar": None, "email": author.get("email"),
                "replyEmails": author.get("replyEmails", True), "publishedPosts": published,
                "createdAt": author["createdAt"]}

    def _export_author(self, author_id: str) -> dict[str, Any]:
        """``GET /projects/:projectId/authors/:authorId/export``: the author, and their discussion
        posts except deleted ones, oldest first. The mock records no likes."""
        author = self._author_view(self._author(author_id))
        posts = sorted((post for post in self._posts.values()
                        if post["authorId"] == author_id and post["status"] != "deleted"),
                       key=lambda post: (post["createdAt"], post["id"]))
        exported = []
        for post in posts:
            thread = self._threads.get(post["threadId"])
            exported.append({"id": post["id"], "threadNamespace": thread["namespace"] if thread else "default",
                             "threadKey": thread["key"] if thread else "",
                             "threadUrl": thread["url"] if thread else None, "parentId": post["parentId"],
                             "body": post["body"], "title": post.get("title"), "rating": post.get("rating"),
                "verified": bool(post.get("verified", False)), "attachments": [], "status": post["status"],
                             "createdAt": post["createdAt"], "editedAt": post["editedAt"], "revision": post["revision"]})
        return {"author": author, "posts": exported, "likes": []}

    def _delete_author(self, author_id: str) -> None:
        """``DELETE /projects/:projectId/authors/:authorId``: the author goes, and their discussion
        posts become deleted placeholders with no text."""
        self._author(author_id)
        del self._project_authors()[author_id]
        now = self.now()
        for post in self._posts.values():
            if post["authorId"] == author_id and post["status"] != "deleted":
                post.update(status="deleted", body="", removedBy=None, removal=None, updatedAt=now)

    # Hash lists: kept in memory for the mock's lifetime. Uploads aren't matched against them.

    # Authors: like AuthorModel.ts, an upload naming an ``authorId`` creates or touches its author,
    # and the author's strikes are their uploads whose current decision blocks or purges them. The
    # mock counts strikes when it reads an author, from the uploads since the author's record began,
    # so a deleted author's earlier uploads don't count again; ``lastStrikeAt`` is the latest such
    # upload's ``updatedAt``. The mock has no author rule, and a watched author's uploads aren't held.

    def _project_authors(self) -> dict[str, dict[str, Any]]:
        return self.database_storage.authors.setdefault(self.project_id, {})

    def _touch_author(self, author_id: str, seen_at: int) -> None:
        authors = self._project_authors()
        author = authors.get(author_id)
        if author is not None:
            author["lastSeenAt"] = max(author["lastSeenAt"], seen_at)
            return
        authors[author_id] = {"id": author_id, "authorId": author_id, "status": "active", "statusUntil": None,
                              "statusReason": None, "statusActor": None, "statusChangedAt": None, "strikes": 0,
                              "lastStrikeAt": None, "createdAt": seen_at, "lastSeenAt": seen_at, "revision": 1,
                              "subject": None, "name": None, "email": None, "replyEmails": True}

    def _author(self, author_id: str) -> dict[str, Any]:
        author = self._project_authors().get(author_id)
        if author is None:
            raise _Failure(error_codes.AUTHOR_NOT_FOUND)
        return author

    def _count_strikes(self) -> None:
        """Count every author's strikes from the project's uploads, as the API keeps them."""
        authors = self._project_authors()
        for author in authors.values():
            author["strikes"], author["lastStrikeAt"] = 0, None
        for asset in self._project_assets():
            owner = authors.get(asset.get("authorId") or "")
            decision = asset["classification"]["moderation"]["decision"]
            if owner is None or asset.get("parentId") or asset["createdAt"] < owner["createdAt"] \
                    or decision not in ("blocked", "purged"):
                continue
            # A reviewer's reason alone, except a fake, is about the content rather than the author.
            review = asset["classification"]["moderation"].get("review") or {}
            if review.get("reason") not in (None, "fake") and not review["categories"]:
                continue
            owner["strikes"] += 1
            owner["lastStrikeAt"] = max(owner["lastStrikeAt"] or 0, asset.get("updatedAt") or asset["createdAt"])

    def _author_view(self, author: dict[str, Any], counted: bool = False) -> dict[str, Any]:
        """The author as the API returns it: a status whose ``statusUntil`` has passed has ended."""
        if not counted:
            self._count_strikes()
        ended = author["statusUntil"] is not None and author["statusUntil"] <= self.now()
        return {"authorId": author["authorId"], "status": "active" if ended else author["status"],
                "statusUntil": None if ended else author["statusUntil"],
                "statusReason": None if ended else author["statusReason"],
                "statusActor": None if ended else copy.deepcopy(author["statusActor"]),
                "statusChangedAt": author["statusUntil"] if ended else author["statusChangedAt"],
                "strikes": author["strikes"], "lastStrikeAt": author["lastStrikeAt"],
                "firstSeenAt": author["createdAt"], "lastSeenAt": author["lastSeenAt"], "revision": author["revision"],
                "profile": self._profile_of(author)}

    def _list_authors(self, query: dict[str, Any]) -> dict[str, Any]:
        """``GET /projects/:projectId/authors``: most recently seen first unless ``sort`` says
        otherwise, filtered by stored status and/or email."""
        status = query.get("status")
        if status is not None and status not in _AUTHOR_STATUSES:
            raise _invalid_field(error_codes.VALIDATION_INVALID_VALUE, "status", status)
        email = query["email"].strip().lower() if query.get("email") is not None else None
        if email is not None and not _EMAIL.fullmatch(email):
            raise _invalid_field(error_codes.VALIDATION_INVALID_FORMAT, "email", email)
        if email is not None and _js_length(email) > 320:
            raise _invalid_field(error_codes.VALIDATION_TOO_BIG, "email", email)

        def matches(author: Mapping[str, Any]) -> bool:
            if email is None:
                return True
            return author.get("name") is not None and author.get("email") == email

        self._count_strikes()
        authors = [a for a in self._project_authors().values()
                   if (status is None or a["status"] == status) and matches(a)]
        rows = authors
        page_query = {k: v for k, v in query.items() if k != "email"}
        page = self._page(rows, page_query,
                          f"authors:{self.project_id}:{status or ''}:{email or ''}",
                          fields=("lastSeenAt", "createdAt", "strikes", "id"),
                          default=[{"field": "lastSeenAt", "direction": "desc"}])
        page["items"] = [self._author_view(self._project_authors()[row["authorId"]], counted=True) for row in page["items"]]
        return page

    def _update_author_profile(self, author_id: str, body: dict[str, Any]) -> dict[str, Any]:
        """``PATCH /projects/:projectId/authors/:authorId/profile``: sets an author's
        ``replyEmails``. An author without a profile (one only uploads name) is
        ``author/not-found``."""
        unknown = next((key for key in body if key != "replyEmails"), None)
        if unknown is not None:
            raise _invalid_field(error_codes.VALIDATION_UNKNOWN_FIELD, "", body, unknown)
        reply_emails = body.get("replyEmails", _ABSENT)
        if not isinstance(reply_emails, bool):
            raise _invalid_field(error_codes.VALIDATION_INVALID_TYPE, "replyEmails", reply_emails)
        author = self._author(author_id)
        if author.get("name") is None:
            raise _Failure(error_codes.AUTHOR_NOT_FOUND)
        author["replyEmails"] = reply_emails
        return self._author_view(author)

    def _update_author(self, author_id: str, body: dict[str, Any]) -> dict[str, Any]:
        """``PATCH /projects/:projectId/authors/:authorId``, like AuthorApi.ts: the body is checked
        first, then a ``revision`` other than the author's is ``author/changed``, then
        ``statusUntil`` must be a future time for ``suspended``, may be one for ``watched`` and is
        refused for ``active`` and ``banned``. A change of status or ``statusUntil`` records
        ``author.status-changed``."""
        unknown = next((key for key in body if key not in _AUTHOR_UPDATE_KEYS), None)
        if unknown is not None:
            raise _invalid_field(error_codes.VALIDATION_UNKNOWN_FIELD, "", body, unknown)
        status = body.get("status", _ABSENT)
        if not isinstance(status, str) or status not in _AUTHOR_STATUSES:
            raise _invalid_field(error_codes.VALIDATION_INVALID_VALUE, "status", status)
        until = body.get("statusUntil")
        if until is not None and not _is_whole_number(until):
            raise _invalid_field(error_codes.VALIDATION_INVALID_TYPE, "statusUntil", until)
        reason = body.get("reason")
        if reason is not None and not isinstance(reason, str):
            raise _invalid_field(error_codes.VALIDATION_INVALID_TYPE, "reason", reason)
        trimmed = reason.strip() if isinstance(reason, str) else None
        if trimmed is not None and len(trimmed) > _AUTHOR_REASON_MAX_LENGTH:
            raise _invalid_field(error_codes.VALIDATION_TOO_BIG, "reason", reason)
        revision = body.get("revision", _ABSENT)
        if revision is not _ABSENT and not _is_whole_number(revision):
            raise _invalid_field(error_codes.VALIDATION_INVALID_TYPE, "revision", revision)
        now = self.now()
        author = self._project_authors().get(author_id)
        if author is None:
            if re.fullmatch(r"athr_[A-Za-z0-9]+", author_id):
                raise _Failure(error_codes.AUTHOR_NOT_FOUND)
            self._touch_author(author_id, now)
            author = self._project_authors()[author_id]
        if revision is not _ABSENT and revision != author["revision"]:
            raise _Failure(error_codes.AUTHOR_CHANGED)
        until = None if until is None else int(until)
        invalid_until = (until is None or until <= now if status == "suspended"
                         else until is not None and until <= now if status == "watched"
                         else until is not None)
        if invalid_until:
            raise _Failure(error_codes.AUTHOR_STATUS_UNTIL_INVALID)
        previous = self._author_view(author)["status"]
        changed = previous != status or author["statusUntil"] != until
        author.update(status=status, statusUntil=until, statusReason=trimmed or None,
                      statusActor=dict(_MOCK_API_KEY_ACTOR), statusChangedAt=now, revision=author["revision"] + 1)
        if changed:
            self._record_event(
                "author.status-changed", severity="high",
                resource={"kind": "author", "id": author["authorId"], "sequence": author["revision"]},
                facts=[
                    {"key": "author-id", "value": author["authorId"]}, {"key": "status", "value": status},
                    {"key": "previous-status", "value": previous}, {"key": "status-until", "value": until},
                    {"key": "reason", "value": author["statusReason"]}, {"key": "strikes", "value": author["strikes"]},
                    {"key": "revision", "value": author["revision"]}])
        return self._author_view(author, counted=True)

    def _hash_list(self, hash_list_id: str) -> dict[str, Any]:
        hash_list = self.database_storage.hash_lists.get(hash_list_id)
        if not hash_list or hash_list["projectId"] != self.project_id:
            raise _Failure(error_codes.HASH_LIST_NOT_FOUND)
        return hash_list

    def _create_hash_list(self, body: dict[str, Any], now: int) -> dict[str, Any]:
        description, action = body.get("description"), body.get("action", _ABSENT)
        name = _sane_name(body.get("name", _ABSENT), "name")
        if action not in _HASH_LIST_ACTIONS:
            raise _invalid_field("validation/invalid-value", "action", action)
        hash_list = {"id": self.create_id("hl"), "projectId": self.project_id, "name": name,
                     "description": description if isinstance(description, str) else None, "action": action,
                     "createdAt": now, "updatedAt": now}
        self.database_storage.hash_lists[hash_list["id"]] = hash_list
        return hash_list

    def _dispatch_hash_list(self, method: str, identifier: str, suffix: str, query: dict[str, Any],
                            body: dict[str, Any], entry_id: str | None = None) -> Any:
        # Like the API, an update is checked against the schema before the list is looked up.
        name = None
        if method == "PATCH" and not suffix:
            if "name" in body:
                name = _sane_name(body["name"], "name")
            if "action" in body and body["action"] not in _HASH_LIST_ACTIONS:
                raise _invalid_field("validation/invalid-value", "action", body["action"])
        hash_list = self._hash_list(identifier)
        entries = self.database_storage.hash_list_entries
        if suffix == "entries":
            if entry_id is not None:
                entry = entries.get(entry_id)
                if not entry or entry["projectId"] != self.project_id or entry["hashListId"] != hash_list["id"]:
                    raise _Failure(error_codes.HASH_LIST_ENTRY_NOT_FOUND)
                del entries[entry_id]
                return None
            if method == "GET":
                items = [e for e in entries.values() if e["hashListId"] == identifier]
                return self._page(items, query, [identifier])
            return self._add_hash_list_entry(hash_list, body)
        if method == "GET":
            return hash_list
        if method == "DELETE":
            del self.database_storage.hash_lists[identifier]
            for entry_id in [i for i, e in entries.items() if e["hashListId"] == identifier]:
                del entries[entry_id]
            return None
        if name is not None:
            hash_list["name"] = name
        if "description" in body:
            hash_list["description"] = body["description"]
        if body.get("action") in _HASH_LIST_ACTIONS:
            hash_list["action"] = body["action"]
        hash_list["updatedAt"] = self.now()
        return hash_list

    def _add_hash_list_entry(self, hash_list: dict[str, Any], body: dict[str, Any]) -> Any:
        """Like the API: a new entry is 201 Created; a hash already in the list answers 200 with
        its entry. ``assetId`` takes the asset's perceptual hash and its quality."""
        # Like the API's schema: each field, then that exactly one of hash and assetId is sent.
        for key in ("hash", "assetId"):
            if body.get(key) is not None and not isinstance(body[key], str):
                raise _invalid_field("validation/invalid-type", key, body[key])
        hash_value = body["hash"].strip().lower() if isinstance(body.get("hash"), str) else None
        if hash_value is not None and not _PDQ_HASH.fullmatch(hash_value):
            raise _invalid_field("validation/invalid-format", "hash", body["hash"])
        asset_id = body.get("assetId")
        if asset_id is not None and not _ASSET_ID_PATTERN.fullmatch(asset_id):
            raise _invalid_field("validation/invalid-format", "assetId", asset_id)
        quality = body.get("quality")
        if quality is not None:
            if isinstance(quality, bool) or not isinstance(quality, (int, float)) or not float(quality).is_integer():
                raise _invalid_field("validation/invalid-type", "quality", quality)
            if quality < 0:
                raise _invalid_field("validation/too-small", "quality", quality)
            if quality > 100:
                raise _invalid_field("validation/too-big", "quality", quality)
        if (hash_value is None) == (asset_id is None):
            raise _invalid_field("validation/invalid-value", "", body)
        if asset_id is not None:
            content = self._asset(asset_id)["content"]
            if not content.get("perceptualHash"):
                raise _Failure(error_codes.HASH_LIST_ASSET_NOT_HASHED)
            hash_value, quality = content["perceptualHash"], content.get("perceptualHashQuality")
        entries = self.database_storage.hash_list_entries
        existing = next((e for e in entries.values() if e["hashListId"] == hash_list["id"] and e["hash"] == hash_value),
                        None)
        if existing is not None:
            return existing
        entry = {"id": self.create_id("hle"), "projectId": self.project_id, "hashListId": hash_list["id"],
                 "hash": hash_value, "quality": quality,
                 "label": body["label"] if isinstance(body.get("label"), str) else None,
                 "assetId": asset_id, "createdAt": self.now()}
        entries[entry["id"]] = entry
        return _Answer(201, entry)

    # Policies: the project starts on the organisation's own General preset policy, following
    # automatic updates (mode ``live``). The mock's presets have one release, version 1, with
    # ``_mock_preset_settings``, and uploads are never decided by a policy.

    def _new_policy(self, name: str, settings: dict[str, Any], *, description: str = "",
                    follows_preset: bool = False, preset: dict[str, Any] | None = None) -> dict[str, Any]:
        now = self.now()
        # ``followsPreset`` (mode ``live``) and ``baseline`` (the reset settings) are the mock's own.
        policy: dict[str, Any] = {"id": self.create_id("pol"), "name": name, "description": description,
                                  "settings": settings, "revision": 1, "preset": preset,
                                  "followsPreset": follows_preset, "baseline": copy.deepcopy(settings),
                                  "createdAt": now, "updatedAt": now}
        self._policies[policy["id"]] = policy
        return policy

    def _ensure_policies(self) -> None:
        if self._project_policy_id is None:
            general = self._new_policy(_MOCK_PRESET_NAMES["general-community"], _mock_preset_settings(),
                                       follows_preset=True,
                                       preset={"id": "general-community", "version": 1, "own": True})
            self._project_policy_id = general["id"]

    def _policy_view(self, policy: dict[str, Any]) -> dict[str, Any]:
        """A stored policy as the API shows it."""
        shown = {key: value for key, value in policy.items() if key not in ("baseline", "followsPreset")}
        preset = policy["preset"]
        if preset is not None:
            mode = ("live" if policy["followsPreset"] else "pinned") if preset["own"] else "copy"
            shown["preset"] = {"id": preset["id"], "version": preset["version"], "latestVersion": 1, "mode": mode}
        shown["projectIds"] = [self.project_id] if policy["id"] == self._project_policy_id else []
        return shown

    def _find_policy(self, policy_id: str) -> dict[str, Any]:
        self._ensure_policies()
        policy = self._policies.get(policy_id)
        if policy is None:
            raise _Failure(error_codes.POLICY_NOT_FOUND)
        return policy

    def _save_policy(self, policy: dict[str, Any], revision: Any, values: Mapping[str, Any]) -> dict[str, Any]:
        """Saves new values under the next revision, once ``revision`` is the current one."""
        if revision != policy["revision"] or isinstance(revision, bool):
            raise _Failure(error_codes.POLICY_REVISION_CONFLICT)
        policy.update(values, revision=policy["revision"] + 1, updatedAt=self.now())
        return self._policy_view(policy)

    def _dispatch_policy(self, method: str, parts: list[str], query: dict[str, Any], body: dict[str, Any]) -> Any:
        """``/policies`` and ``/policies/:policyId[/reset|upgrade|automatic-updates]``: the API key's
        organisation's policies."""
        self._ensure_policies()
        if len(parts) == 1:
            if method == "GET":
                policies = [self._policy_view(p) for p in self._policies.values()]
                return self._page(policies, query, ["policies", self.project_id],
                                  default=[{"field": "createdAt", "direction": "asc"}])
            return self._create_policy(body)
        policy = self._find_policy(parts[1])
        action = parts[2] if len(parts) > 2 else ""
        if action in ("reset", "upgrade"):
            preset = policy["preset"]
            if preset is None or policy["followsPreset"]:
                raise _Failure(error_codes.POLICY_NO_PRESET)
            if body.get("presetVersion") != preset["version"]:
                raise _Failure(error_codes.POLICY_PRESET_VERSION_CONFLICT)
            # The mock's presets have one release, so an upgrade never has a newer one to apply.
            if action == "upgrade":
                raise _Failure(error_codes.POLICY_PRESET_UPDATE_UNAVAILABLE)
            return self._save_policy(policy, body.get("revision"), {"settings": copy.deepcopy(policy["baseline"])})
        if action == "automatic-updates":
            enabled = body.get("enabled") is True
            preset = policy["preset"]
            if preset is None or not preset["own"] or policy["followsPreset"] == enabled:
                raise _Failure(error_codes.POLICY_AUTOMATIC_UPDATES_UNAVAILABLE)
            if body.get("revision") != policy["revision"]:
                raise _Failure(error_codes.POLICY_REVISION_CONFLICT)
            if body.get("presetVersion") != 1:
                raise _Failure(error_codes.POLICY_PRESET_VERSION_CONFLICT)
            values: dict[str, Any] = {"followsPreset": enabled}
            if enabled:
                values.update(name=_MOCK_PRESET_NAMES[preset["id"]], description="",
                              settings=copy.deepcopy(policy["baseline"]))
            return self._save_policy(policy, body.get("revision"), values)
        if action:
            raise _Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, f"No route for {method} /{'/'.join(parts)}")
        if method == "GET":
            return self._policy_view(policy)
        if method == "DELETE":
            if policy["id"] == self._project_policy_id:
                raise _Failure(error_codes.POLICY_IN_USE)
            del self._policies[policy["id"]]
            return None
        if "settings" in body:
            _check_policy_settings(body["settings"])
        values = {key: body[key].strip() if key == "name" else body[key]
                  for key in ("name", "description") if isinstance(body.get(key), str)}
        if "settings" in body:
            values["settings"] = body["settings"]
        # Saving a ``live`` policy pins it.
        values["followsPreset"] = False
        return self._save_policy(policy, body.get("revision"), values)

    def _create_policy(self, body: dict[str, Any]) -> dict[str, Any]:
        name, preset_id, settings = body.get("name"), body.get("presetId"), body.get("settings")
        # Like the API's schema: each field, then the request as a whole.
        if name is not None and not isinstance(name, str):
            raise _invalid_field("validation/invalid-type", "name", name)
        if isinstance(name, str) and not name.strip():
            raise _invalid_field("validation/too-small", "name", name)
        if preset_id is not None and preset_id not in _MOCK_PRESET_NAMES:
            raise _invalid_field("validation/invalid-value", "presetId", preset_id)
        if settings is not None:
            _check_policy_settings(settings)
        if (settings is None) == (preset_id is None):
            raise _invalid_field("validation/invalid-value", "settings", body.get("settings", _ABSENT))
        named = isinstance(name, str)
        if preset_id is None and not named:
            raise _invalid_field("validation/invalid-value", "name", body.get("name", _ABSENT))
        description = body["description"] if isinstance(body.get("description"), str) else ""
        if preset_id is not None:
            policy = self._new_policy(cast(str, name).strip() if named else _MOCK_PRESET_NAMES[preset_id],
                                      _mock_preset_settings(), description=description,
                                      preset={"id": preset_id, "version": 1, "own": False})
        else:
            policy = self._new_policy(cast(str, name).strip(), cast(dict[str, Any], settings), description=description)
        return self._policy_view(policy)

    # Configuration: uploaders by key in ``_uploaders``. Project settings and metadata fields share
    # one revision, which only a real change moves.

    def _find_uploader(self, uploader_id: str) -> dict[str, Any]:
        uploader = next((u for u in self._uploaders.values() if u["id"] == uploader_id), None)
        if uploader is None:
            raise _Failure(error_codes.UPLOADER_NOT_FOUND)
        return uploader

    @staticmethod
    def _parse_uploader_definition(definition: Any, path: str, *, allow_revision: bool = True) -> dict[str, Any]:
        if not isinstance(definition, dict):
            raise _invalid_field("validation/invalid-type", path, definition)
        allowed = (
            ("revision",) if allow_revision else ()
        ) + (
            "key", "name", "access", "enabled", "allowedContentTypes", "maxSizeInBytes", "byType",
            "folderId", "policyId", "visibility", "processingOptions", "revealDecision",
            "allowOverwrite", "dailyUploadLimit",
        )
        _reject_unknown_keys(definition, path, allowed)
        _check_processing_options(definition.get("processingOptions"), f"{path}.processingOptions" if path else "processingOptions")
        key = definition.get("key", _ABSENT)
        if not isinstance(key, str):
            raise _invalid_field("validation/invalid-type", f"{path}.key" if path else "key", key)
        if not key:
            raise _invalid_field("validation/too-small", f"{path}.key" if path else "key", key)
        _sane_name(definition.get("name", _ABSENT), f"{path}.name" if path else "name")
        values = {
            "key": key, "name": definition["name"],
            "access": definition.get("access", "token"),
            "enabled": definition.get("enabled", True),
            "allowedContentTypes": _uploader_file_types(definition.get("allowedContentTypes")),
            "maxSizeInBytes": definition.get("maxSizeInBytes"),
            "byType": _uploader_by_type(definition.get("byType"), f"{path}.byType" if path else "byType"),
            "folderId": definition.get("folderId"),
            "policyId": definition.get("policyId"),
            "visibility": definition.get("visibility", "private"),
            "processingOptions": definition.get("processingOptions"),
            "revealDecision": definition.get("revealDecision", False),
            "allowOverwrite": definition.get("allowOverwrite", False),
            "dailyUploadLimit": definition.get("dailyUploadLimit"),
        }
        if values["access"] == "anyone" and not values["dailyUploadLimit"]:
            raise _Failure(error_codes.UPLOADER_DAILY_LIMIT_REQUIRED)
        return values

    def _create_uploader(self, body: dict[str, Any]) -> dict[str, Any]:
        values = self._parse_uploader_definition(body, "", allow_revision=False)
        if values["key"] in self._uploaders:
            raise _Failure(error_codes.UPLOADER_KEY_TAKEN, details={"key": values["key"]})
        now = self.now()
        uploader = {
            "id": self.create_id("upl"), "projectId": self.project_id,
            "createdByUserId": None, **values, "revision": 1,
            "createdAt": now, "updatedAt": now,
        }
        self._uploaders[uploader["key"]] = uploader
        return uploader

    def _update_uploader(self, uploader_id: str, body: dict[str, Any]) -> dict[str, Any]:
        existing = self._find_uploader(uploader_id)
        _reject_unknown_keys(body, "", (
            "revision", "name", "access", "enabled", "allowedContentTypes", "maxSizeInBytes", "byType",
            "folderId", "policyId", "visibility", "processingOptions", "revealDecision",
            "allowOverwrite", "dailyUploadLimit",
        ))
        if "revision" in body and body["revision"] is not None and body["revision"] != existing["revision"]:
            raise _Failure(error_codes.UPLOADER_REVISION_CONFLICT,
                           details={"key": existing["key"], "revision": existing["revision"]})
        merged = {
            "key": existing["key"],
            "name": body["name"] if "name" in body else existing["name"],
            "access": body["access"] if "access" in body else existing["access"],
            "enabled": body["enabled"] if "enabled" in body else existing["enabled"],
            "allowedContentTypes": body["allowedContentTypes"] if "allowedContentTypes" in body else existing["allowedContentTypes"],
            "maxSizeInBytes": body["maxSizeInBytes"] if "maxSizeInBytes" in body else existing["maxSizeInBytes"],
            "byType": body["byType"] if "byType" in body else existing["byType"],
            "folderId": body["folderId"] if "folderId" in body else existing["folderId"],
            "policyId": body["policyId"] if "policyId" in body else existing["policyId"],
            "visibility": body["visibility"] if "visibility" in body else existing["visibility"],
            "processingOptions": body["processingOptions"] if "processingOptions" in body else existing["processingOptions"],
            "revealDecision": body["revealDecision"] if "revealDecision" in body else existing["revealDecision"],
            "allowOverwrite": body["allowOverwrite"] if "allowOverwrite" in body else existing["allowOverwrite"],
            "dailyUploadLimit": body["dailyUploadLimit"] if "dailyUploadLimit" in body else existing["dailyUploadLimit"],
        }
        values = self._parse_uploader_definition(merged, "", allow_revision=False)
        if all(existing[k] == v for k, v in values.items()):
            return existing
        uploader = {**existing, **values, "revision": existing["revision"] + 1, "updatedAt": self.now()}
        self._uploaders[uploader["key"]] = uploader
        return uploader

    def _ensure_uploaders(self, body: dict[str, Any]) -> dict[str, Any]:
        """Like the API: every uploader's revision and settings are checked before any is saved."""
        definitions = body.get("uploaders", _ABSENT)
        if not isinstance(definitions, list):
            raise _invalid_field("validation/invalid-type", "uploaders", definitions)
        if not definitions:
            raise _invalid_field("validation/too-small", "uploaders", definitions)

        plans: list[tuple[dict[str, Any] | None, dict[str, Any]]] = []
        for index, definition in enumerate(definitions):
            values = self._parse_uploader_definition(definition, f"uploaders.{index}", allow_revision=True)
            existing = self._uploaders.get(values["key"])
            current = existing["revision"] if existing else 0
            if "revision" in definition and definition["revision"] != current:
                raise _Failure(error_codes.UPLOADER_REVISION_CONFLICT,
                               details={"key": values["key"], "revision": current})
            plans.append((existing, values))

        def save(existing: dict[str, Any] | None, values: dict[str, Any]) -> dict[str, Any]:
            if existing and all(existing[key] == value for key, value in values.items()):
                return existing
            now = self.now()
            uploader = {"id": existing["id"] if existing else self.create_id("upl"), "projectId": self.project_id,
                        "createdByUserId": None, **values, "revision": (existing["revision"] if existing else 0) + 1,
                        "createdAt": existing["createdAt"] if existing else now, "updatedAt": now}
            self._uploaders[uploader["key"]] = uploader
            return uploader
        return {"uploaders": [save(existing, values) for existing, values in plans]}

    def _delete_uploader(self, uploader_id: str) -> None:
        uploader = self._find_uploader(uploader_id)
        del self._uploaders[uploader["key"]]

    def _project_settings_view(self) -> dict[str, Any]:
        stored = self._project_settings_values
        return {
            "projectId": self.project_id, "revision": self._settings_revision,
            "avatarUploaderId": None, "attachmentUploaderId": None,
            "settings": {
                "retainContent": True, "blockUnmoderatedAssets": True, "storeSensitiveMetadata": False,
                "streamingEnabled": False, "streamingMaxResolution": "2160p",
                "autoTaggingEnabled": False, "aiMediaSearchEnabled": False,
                "remoteUrlRule": None, "trashRetentionDays": 30,
                "origins": [], "defaultFolderId": None, "humanCheck": "invisible", "nativeApps": False, "allowUploadsFromAnyOrigin": False,
                **stored,
                "discussions": _resolve_discussion_settings(stored.get("discussions")),
                "theme": _resolve_site_theme(stored.get("theme")),
                # Like the API, which merges what is stored with the defaults member by member.
                "authorRules": _merge_patch(_DEFAULT_AUTHOR_RULES, stored.get("authorRules") or {}),
                "authorSignals": _merge_patch(_DEFAULT_AUTHOR_SIGNALS, stored.get("authorSignals") or {}),
                "humanReview": {"allowedSamplePercent": 0, "restrictedSamplePercent": 0, "uncertaintyMarginPercent": 0,
                                "reviewMissingEvidence": False, **(stored.get("humanReview") or {})}}}

    def _check_settings_revision(self, revision: Any) -> None:
        if revision is not None and revision != self._settings_revision:
            raise _Failure(error_codes.PROJECT_SETTINGS_REVISION_CONFLICT)

    def _replace_project_settings(self, body: dict[str, Any]) -> dict[str, Any]:
        """Replace the settings: those left out return to their defaults."""
        self._check_settings_revision(body.get("revision"))
        settings = body.get("settings", _ABSENT)
        if not isinstance(settings, dict):
            raise _invalid_field("validation/invalid-type", "settings", settings)
        checked_origins = _check_site_origins(settings["origins"], "settings.origins") if "origins" in settings else None
        if "defaultFolderId" in settings:
            self._site_folder_id(settings["defaultFolderId"], "settings.defaultFolderId")
        if "humanCheck" in settings:
            _check_enum(settings["humanCheck"], "settings.humanCheck", _HUMAN_CHECK_MODES)
        if "streamingMaxResolution" in settings:
            _check_enum(settings["streamingMaxResolution"], "settings.streamingMaxResolution", _STREAM_MAX_RESOLUTIONS)
        if "nativeApps" in settings and not isinstance(settings["nativeApps"], bool):
            raise _invalid_field("validation/invalid-type", "settings.nativeApps", settings["nativeApps"])
        if "allowUploadsFromAnyOrigin" in settings and not isinstance(settings["allowUploadsFromAnyOrigin"], bool):
            raise _invalid_field("validation/invalid-type", "settings.allowUploadsFromAnyOrigin", settings["allowUploadsFromAnyOrigin"])
        checked_discussions = _check_discussion_settings(settings.get("discussions", _ABSENT), "settings.discussions")
        checked_theme = _check_site_theme(settings.get("theme", _ABSENT), "settings.theme")
        next_stored = dict(settings)
        if checked_origins is not None:
            next_stored["origins"] = checked_origins
        if checked_discussions is not None:
            next_stored["discussions"] = _resolve_discussion_settings(checked_discussions)
        if checked_theme is not None:
            next_stored["theme"] = _resolve_site_theme(checked_theme)
        before, previous = self._project_settings_view()["settings"], self._project_settings_values
        self._project_settings_values = next_stored
        if self._project_settings_view()["settings"] == before:
            self._project_settings_values = previous
        else:
            self._settings_revision += 1
        return self._project_settings_view()

    def _update_project_settings(self, body: dict[str, Any]) -> dict[str, Any]:
        """Like the API: the merge patch applies to the current settings, defaults included, and
        ``None`` returns a setting to its default."""
        self._check_settings_revision(body.get("revision"))
        settings = body.get("settings", _ABSENT)
        if not isinstance(settings, dict):
            raise _invalid_field("validation/invalid-type", "settings", settings)
        if settings.get("origins") is not None:
            _check_site_origins(settings["origins"], "settings.origins")
        if "defaultFolderId" in settings:
            self._site_folder_id(settings["defaultFolderId"], "settings.defaultFolderId")
        if settings.get("humanCheck") is not None:
            _check_enum(settings["humanCheck"], "settings.humanCheck", _HUMAN_CHECK_MODES)
        if settings.get("streamingMaxResolution") is not None:
            _check_enum(settings["streamingMaxResolution"], "settings.streamingMaxResolution", _STREAM_MAX_RESOLUTIONS)
        if settings.get("nativeApps") is not None and not isinstance(settings["nativeApps"], bool):
            raise _invalid_field("validation/invalid-type", "settings.nativeApps", settings["nativeApps"])
        if settings.get("allowUploadsFromAnyOrigin") is not None and not isinstance(settings["allowUploadsFromAnyOrigin"], bool):
            raise _invalid_field("validation/invalid-type", "settings.allowUploadsFromAnyOrigin", settings["allowUploadsFromAnyOrigin"])
        if "discussions" in settings:
            _check_discussion_settings(settings["discussions"], "settings.discussions", patch=True)
        if "theme" in settings:
            _check_site_theme(settings["theme"], "settings.theme", patch=True)
        current = self._project_settings_view()["settings"]
        merged = _normalize_patched_project_settings(_merge_patch(current, settings))
        return self._replace_project_settings({**body, "settings": merged})

    def _project_usage_view(self, query: Mapping[str, Any], now: int) -> dict[str, Any]:
        _reject_unknown_keys(query, "", ("period",))
        raw_period = query.get("period", _ABSENT)
        period_kind = "month" if raw_period is _ABSENT else raw_period
        if raw_period is not _ABSENT:
            _check_enum(raw_period, "period", ("month", "year"))
        current = datetime.fromtimestamp(now / 1000, tz=timezone.utc)
        if period_kind == "year":
            try:
                start_dt = datetime(current.year - 1, current.month, current.day, tzinfo=timezone.utc)
            except ValueError:
                start_dt = datetime(current.year - 1, 3, 1, tzinfo=timezone.utc)
            end = now
        else:
            start_dt = datetime(current.year, current.month, 1, tzinfo=timezone.utc)
            next_month = datetime(current.year + 1, 1, 1, tzinfo=timezone.utc) if current.month == 12 \
                else datetime(current.year, current.month + 1, 1, tzinfo=timezone.utc)
            end = int(next_month.timestamp() * 1000) - 1
        start = int(start_dt.timestamp() * 1000)
        today = current.strftime("%Y-%m-%d")
        assets = self._project_assets()
        image_count = sum(1 for asset in assets if asset["type"] == "image")
        text_count = sum(1 for asset in assets if asset["type"] == "text")

        def meter(name: str, quantity: int) -> dict[str, Any]:
            return {
                "meter": name,
                "quantity": quantity,
                "daily": [{"date": today, "quantity": quantity}] if quantity > 0 else [],
            }

        return {
            "projectId": self.project_id,
            "period": {"kind": period_kind, "start": start, "end": end},
            "updatedAt": now,
            "meters": [
                meter("asset_search", 0),
                meter("asset_media_search_indexing", 0),
                meter("asset_storage_mb_hours", 0),
                meter("asset_read", 0),
                meter("image_transformed", 0),
                meter("website_ingestion", 0),
                meter("text_classification_tokens", text_count),
                meter("image_classification", image_count),
                meter("ocr_classification", 0),
                meter("stream_encoding_minutes", 0),
            ],
        }

    @staticmethod
    def _normalize_metadata_field(raw: Any, path: str = "") -> dict[str, Any]:
        if not isinstance(raw, dict):
            raise _invalid_field("validation/invalid-type", path, raw)
        prefix = f"{path}." if path else ""
        field_id = _check_string(raw.get("id", _ABSENT), f"{prefix}id", 1, 128)
        if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9._-]*", field_id):
            raise _invalid_field("validation/invalid-format", f"{prefix}id", field_id)
        title = _check_string(raw.get("title", _ABSENT), f"{prefix}title", 1, 100)
        description = None if raw.get("description") is None else _check_string(
            raw["description"], f"{prefix}description", 0, 500)
        field_type = raw.get("type", _ABSENT)
        _check_enum(field_type, f"{prefix}type", ("string", "number", "boolean", "date", "url", "select"))
        allowed_values = _check_allowed_values(raw["allowedValues"], f"{prefix}allowedValues") \
            if raw.get("allowedValues") is not None else None
        icon = "tag" if raw.get("icon") is None else raw.get("icon")
        _check_enum(icon, f"{prefix}icon", ("tag", "hash", "user", "folder", "layers", "photo", "link"))
        color = "#64748b" if raw.get("color") is None else raw.get("color")
        if not isinstance(color, str):
            raise _invalid_field("validation/invalid-type", f"{prefix}color", color)
        if not _HEX_COLOR.fullmatch(color):
            raise _invalid_field("validation/invalid-format", f"{prefix}color", color)
        # Only a ``select`` field lists its allowed values, and it must.
        if (field_type == "select") != (allowed_values is not None):
            raise _invalid_field("validation/invalid-value", f"{prefix}allowedValues",
                                 _ABSENT if allowed_values is None else allowed_values)
        result: dict[str, Any] = {"id": field_id, "title": title, "type": field_type, "icon": icon, "color": color}
        if description is not None:
            result["description"] = description
        if allowed_values is not None:
            result["allowedValues"] = allowed_values
        return result

    def _metadata_fields_view(self) -> dict[str, Any]:
        return {"projectId": self.project_id, "revision": self._settings_revision, "fields": self._metadata_field_list}

    def _get_metadata_field(self, field_id: str) -> dict[str, Any]:
        field = next((item for item in self._metadata_field_list if item["id"] == field_id), None)
        if field is None:
            raise _Failure(error_codes.METADATA_FIELD_NOT_FOUND, details={"fieldId": field_id})
        return field

    def _create_metadata_field(self, body: dict[str, Any]) -> dict[str, Any]:
        _reject_unknown_keys(body, "", ("revision", "id", "title", "description", "type", "allowedValues", "icon", "color"))
        self._check_settings_revision(body.get("revision"))
        created = self._normalize_metadata_field(body)
        if any(field["id"] == created["id"] for field in self._metadata_field_list):
            raise _Failure(error_codes.METADATA_FIELD_ALREADY_EXISTS, details={"fieldId": created["id"]})
        self._metadata_field_list = [*self._metadata_field_list, created]
        self._settings_revision += 1
        return created

    def _update_metadata_field(self, field_id: str, body: dict[str, Any]) -> dict[str, Any]:
        _reject_unknown_keys(body, "", ("revision", "title", "description", "type", "allowedValues", "icon", "color"))
        index = next((i for i, item in enumerate(self._metadata_field_list) if item["id"] == field_id), None)
        if index is None:
            raise _Failure(error_codes.METADATA_FIELD_NOT_FOUND, details={"fieldId": field_id})
        self._check_settings_revision(body.get("revision"))
        existing = self._metadata_field_list[index]
        raw_merged: dict[str, Any] = {
            # A field that stops being a ``select`` loses its list.
            **{k: v for k, v in existing.items()
               if k != "allowedValues" or body.get("type", existing["type"]) == "select"},
            **{k: body[k] for k in ("title", "type", "allowedValues", "icon", "color") if k in body},
            "description": None if body.get("description") is None and "description" in body
            else body.get("description", existing.get("description")),
        }
        merged = self._normalize_metadata_field(raw_merged)
        if merged != existing:
            self._metadata_field_list = [merged if i == index else entry
                                         for i, entry in enumerate(self._metadata_field_list)]
            self._settings_revision += 1
        return merged

    def _ensure_metadata_fields(self, body: dict[str, Any]) -> dict[str, Any]:
        """Create or replace fields by ID, keeping the others in order."""
        self._check_settings_revision(body.get("revision"))
        raw_fields = body.get("fields", _ABSENT)
        if not isinstance(raw_fields, list):
            raise _invalid_field("validation/invalid-type", "fields", raw_fields)
        if not raw_fields:
            raise _invalid_field("validation/too-small", "fields", raw_fields)
        fields = [self._normalize_metadata_field(field, f"fields.{index}") for index, field in enumerate(raw_fields)]
        by_id = {field["id"]: field for field in fields}
        known = {field["id"] for field in self._metadata_field_list}
        merged = [by_id.get(field["id"], field) for field in self._metadata_field_list]
        merged += [field for field in fields if field["id"] not in known]
        if merged != self._metadata_field_list:
            self._metadata_field_list = merged
            self._settings_revision += 1
        return self._metadata_fields_view()

    def _delete_metadata_field(self, field_id: str, query: Mapping[str, Any]) -> dict[str, Any]:
        # Like the API, the query's schema is checked first.
        revision = query.get("revision")
        revision = None if revision is None else _bounded_int(revision, "revision", None, coerce=True)
        if not any(field["id"] == field_id for field in self._metadata_field_list):
            raise _Failure(error_codes.METADATA_FIELD_NOT_FOUND, details={"fieldId": field_id})
        self._check_settings_revision(revision)
        self._metadata_field_list = [field for field in self._metadata_field_list if field["id"] != field_id]
        self._settings_revision += 1
        return self._metadata_fields_view()

    # Lenses: by identifier in ``_mock_lenses``. A changed definition is saved in place.

    def _save_lens(self, definition: Mapping[str, Any], now: int) -> dict[str, Any]:
        """Save a lens definition like the API: a new lens, the lens unchanged when its definition
        is, or the lens changed to it. Like the API, a definition without ``active`` is served."""
        active = definition.get("active")
        definition = {**definition, "active": True if active is None else active}
        old = self._mock_lenses.get(definition["identifier"])
        # Left out, a lens keeps the setting it has, and a new one has it off.
        definition = {"renderOnUpload": old["renderOnUpload"] if old else False, **definition}
        if old is None:
            lens = {"id": self.create_id("lens"), "projectId": self.project_id, **definition,
                    "createdAt": now, "updatedAt": now}
        elif all(old.get(k) == definition.get(k) 
                 for k in ("name", "description", "type", "active", "renderOnUpload", "transform")):
            lens = old
        else:
            lens = {**old, **definition, "updatedAt": now}
        self._mock_lenses[lens["identifier"]] = lens
        return lens

    @staticmethod
    def _check_lens_transform(transform: Any, path: str) -> None:
        """Like the API's lens schema (``IMAGE_TRANSFORM_SCHEMA``), refuse a transform the CDN
        couldn't draw: overlay text with a character the overlay fonts lack, or a colour that isn't
        a hex colour or ``transparent``. ``path`` is the transform's field, such as ``transform``."""
        if not isinstance(transform, Mapping):
            return
        for field in _transform_drawing_issues(transform):
            value: Any = transform
            for part in field.split("."):
                value = value[int(part)] if isinstance(value, list) else value[part]
            raise _invalid_field("validation/invalid-value", f"{path}.{field}", value)

    def _lenses_put(self, body: dict[str, Any], now: int) -> dict[str, Any]:
        lenses = body.get("lenses", _ABSENT)
        if not isinstance(lenses, list):
            raise _invalid_field("validation/invalid-type", "lenses", lenses)
        if not lenses:
            raise _invalid_field("validation/too-small", "lenses", lenses)
        for index, definition in enumerate(lenses):
            if isinstance(definition, Mapping):
                self._check_lens_transform(definition.get("transform"), f"lenses.{index}.transform")
        return {"lenses": [copy.deepcopy(self._save_lens(definition, now)) for definition in body["lenses"]]}

    def _create_lens(self, body: dict[str, Any], now: int) -> dict[str, Any]:
        identifier = body.get("identifier", _ABSENT)
        if not isinstance(identifier, str):
            raise _invalid_field("validation/invalid-type", "identifier", identifier)
        if not identifier:
            raise _invalid_field("validation/too-small", "identifier", identifier)
        self._check_lens_transform(body.get("transform"), "transform")
        if identifier in self._mock_lenses:
            raise _Failure(error_codes.LENS_IDENTIFIER_TAKEN, details={"identifier": identifier})
        return copy.deepcopy(self._save_lens(body, now))

    def _dispatch_lens(self, method: str, lens_id: str, body: dict[str, Any]) -> Any:
        """``/lenses/:lensId``: one of the project's lenses by ID."""
        if method == "PATCH":
            # Like the API, an update is checked against the schema before the lens is looked up.
            self._check_lens_transform(body.get("transform"), "transform")
        lens = next((lens for lens in self._mock_lenses.values() if lens["id"] == lens_id), None)
        if lens is None:
            raise _Failure(error_codes.LENS_NOT_FOUND)
        if method == "GET":
            return copy.deepcopy(lens)
        if method == "DELETE":
            del self._mock_lenses[lens["identifier"]]
            return None
        changes = {key: value for key, value in body.items() if key != "identifier"}
        return copy.deepcopy(self._save_lens({**lens, **changes}, self.now()))

    def _wait_for_decision(self, asset: dict[str, Any], query: dict[str, Any]) -> dict[str, Any]:
        """``GET /assets/:assetId`` with ``waitFor=decision``: the API holds the answer until the
        decision is made or ``waitTimeout`` (1 to 30 seconds, default 30) passes. The mock decides
        nothing while it waits, so an unsettled asset advances the client's clock by the wait, takes
        no real time, and is returned as it is."""
        wait_for = query.get("waitFor")
        if wait_for is not None and wait_for != "decision":
            raise _invalid_field("validation/invalid-value", "waitFor", wait_for)
        wait = _query_number(query.get("waitTimeout", 30))
        if "waitTimeout" in query:
            if isinstance(wait, bool) or not isinstance(wait, (int, float)) or not float(wait).is_integer():
                raise _invalid_field("validation/invalid-type", "waitTimeout", wait)
            if wait < 1:
                raise _invalid_field("validation/too-small", "waitTimeout", wait)
            if wait > 30:
                raise _invalid_field("validation/too-big", "waitTimeout", wait)
            wait = int(wait)
        if wait_for is not None and asset["classification"]["status"] not in ("completed", "failed"):
            self._advance(wait)
        return asset

    def _events(self, query: dict[str, Any]) -> dict[str, Any]:
        # Cursors are positions in the feed (``mock_<n>~<filters>``), so events added later reach
        # cursors taken before them. Like the API, ``nextCursor`` is never null and a cursor belongs
        # to the filters it was issued with. The mock's key holds every permission, so no event
        # type is excluded.
        size = _bounded_int(query.get("pageSize", _DEFAULT_PAGE_SIZE), "pageSize", _MAX_PAGE_SIZE)
        # ``types`` is a comma-separated list of event types and ``assetId`` an asset ID, as the API takes.
        types_value = query.get("types")
        types = [] if types_value is None else str(types_value).split(",")
        refused = next((index for index, type in enumerate(types) if not _EVENT_TYPE_PATTERN.fullmatch(type)), None)
        if refused is not None:
            raise _invalid_field("validation/invalid-value", f"types.{refused}", types[refused])
        asset_id = query.get("assetId")
        if asset_id is not None and not _ASSET_ID_PATTERN.fullmatch(str(asset_id)):
            raise _invalid_field("validation/invalid-format", "assetId", asset_id)
        filters = base64.urlsafe_b64encode(json.dumps([sorted(set(types)), asset_id]).encode()).decode()

        def matches(event: Mapping[str, Any]) -> bool:
            resource = event["resource"]
            return (not types or event["type"] in types) and (
                asset_id is None or (resource is not None and resource["kind"] == "asset" and resource["id"] == asset_id))

        events = [e for e in self.database_storage.events if e["projectId"] == self.project_id]
        cursor = query.get("cursor")
        since = _query_number(query.get("since"))
        if since is not None and (isinstance(since, bool) or not isinstance(since, (int, float))
                                  or not float(since).is_integer()):
            raise _invalid_field("validation/invalid-type", "since", since)
        if since is not None and since < 0:
            raise _invalid_field("validation/too-small", "since", since)
        if since is not None and cursor:
            raise _invalid_field("validation/invalid-value", "since", since)
        if since is not None:
            since = int(since)
        if since is not None:
            # Like the API: from the first event created at ``since`` or later, oldest first.
            following = next((index for index, event in enumerate(events) if event["createdAt"] >= since),
                             len(events))
        elif not cursor:
            following = 0
        else:
            found = re.fullmatch(r"mock_([0-9]+)~(.*)", str(cursor))
            if not found or found.group(2) != filters or int(found.group(1)) > len(events):
                raise _Failure(error_codes.CURSOR_INVALID)
            following = int(found.group(1))
        page: list[Any] = []
        while following < len(events) and len(page) < size:
            event = events[following]
            following += 1
            if matches(event):
                page.append(event)
        return {"items": page, "nextCursor": f"mock_{following}~{filters}",
                "hasMore": any(matches(event) for event in events[following:]), "excludedTypes": []}

    @staticmethod
    def _timeline(asset: dict[str, Any], query: dict[str, Any]) -> dict[str, Any]:
        # An asset's findings timeline, as the API lists it: refused while a safety hold is on.
        # The mock analyses no audio or video, so it keeps no segments: every timeline is empty,
        # and no cursor continues one.
        size = _bounded_int(query.get("pageSize", _DEFAULT_PAGE_SIZE), "pageSize", _MAX_PAGE_SIZE)
        if asset["content"].get("safetyHold"):
            raise _Failure(error_codes.ASSET_HELD, details={"hold": "safety"})
        if query.get("cursor") is not None:
            raise _Failure(error_codes.CURSOR_INVALID)
        return {"items": [], "nextCursor": None, "hasMore": False}

    def _search(self, query: dict[str, Any]) -> dict[str, Any]:
        # Keyword search like the API's; the mock has no semantic index, so every mode is
        # keyword matching. Like the API's query schema: a trimmed query of 1 to 200 characters
        # and a page size of 1 to 20.
        if "query" not in query:
            raise _invalid_field("validation/invalid-type", "query")
        if not isinstance(query["query"], str):
            raise _invalid_field("validation/invalid-type", "query", query["query"])
        text = query["query"].strip()
        if not text:
            raise _invalid_field("validation/too-small", "query", text)
        if len(text) > _MAX_SEARCH_QUERY_LENGTH:
            raise _invalid_field("validation/too-big", "query", text)
        limit = _bounded_int(query.get("pageSize", 10), "pageSize", _MAX_SEARCH_LIMIT, coerce=True)
        mode = query.get("mode", "hybrid")
        if mode not in ("keyword", "semantic", "hybrid"):
            raise _invalid_field("validation/invalid-value", "mode", mode)
        uploader_id = query.get("uploaderId")
        if uploader_id is not None:
            if not isinstance(uploader_id, str):
                raise _invalid_field("validation/invalid-type", "uploaderId", uploader_id)
            if not re.fullmatch(r"upl_[0-9A-Za-z]{20}", uploader_id):
                raise _invalid_field("validation/invalid-format", "uploaderId", uploader_id)
        folder_id = query.get("folderId")
        filter_subtree: set[str] | None = None
        if folder_id is not None:
            if not isinstance(folder_id, str):
                raise _invalid_field("validation/invalid-type", "folderId", folder_id)
            if not _FOLDER_ID_PATTERN.fullmatch(folder_id):
                raise _invalid_field("validation/invalid-format", "folderId", folder_id)
            self._folder(folder_id)
            all_folders = self._project_folders()
            subtree = {folder_id}
            growing = True
            while growing:
                growing = False
                for f in all_folders:
                    if f.get("parentId") in subtree and f["id"] not in subtree:
                        subtree.add(f["id"])
                        growing = True
            filter_subtree = subtree
        raw_accept = query.get("accept")
        accept = _parse_accept(raw_accept)
        decision = query.get("decision")
        if decision is not None and decision not in (
            "pending", "allowed", "limited", "age-restricted", "blocked", "purged"
        ):
            raise _invalid_field("validation/invalid-value", "decision", decision)
        raw_cursor = query.get("cursor")
        offset = 0
        if raw_cursor is not None:
            if not isinstance(raw_cursor, str):
                raise _invalid_field("validation/invalid-type", "cursor", raw_cursor)
            if not raw_cursor:
                raise _invalid_field("validation/too-small", "cursor", raw_cursor)
            if len(raw_cursor) > 2048:
                raise _invalid_field("validation/too-big", "cursor", raw_cursor)
            decoded = _decode_search_cursor(raw_cursor, text, mode, uploader_id, folder_id, raw_accept, decision)
            if decoded is None:
                raise _Failure(error_codes.CURSOR_INVALID)
            offset = decoded
        normalized = text.lower()
        tokens = list(dict.fromkeys(normalized.split()))[:_MAX_SEARCH_TOKENS]
        items: list[dict[str, Any]] = []
        for asset in self._project_assets():
            if uploader_id and asset.get("uploaderId") != uploader_id:
                continue
            if filter_subtree is not None and asset.get("folderId") not in filter_subtree:
                continue
            content = asset.get("content") or {}
            if accept is not None and not _is_file_accepted(content.get("format"), accept):
                continue
            asset_decision = asset["classification"]["moderation"].get("decision") or "pending"
            if decision is not None and asset_decision != decision:
                continue
            fields = {
                "name": asset.get("name"), "id": asset.get("id"), "externalId": asset.get("externalId"),
                "tags": " ".join(asset.get("tags") or []),
                # The API leaves these out while the content is withheld, as the asset's own fields are then.
                "autoTags": " ".join(asset.get("autoTags") or []), "altText": asset.get("altText"),
                "type": asset.get("type"), "content.format": content.get("format"),
                "content.extension": content.get("extension"),
                # The API searches the stored moderation status, which is ``pending`` until a decision.
                "classification.moderation.decision": asset["classification"]["moderation"].get("decision") or "pending",
                "content.extractedText": self._retained_text(asset),
            }
            values = {name: str(value or "").lower() for name, value in fields.items()}
            if not all(any(_matches_field(name, value, token) for name, value in values.items()) for token in tokens):
                continue
            matched = [name for name, value in values.items()
                       if any(_matches_field(name, value, token) for token in tokens)]
            items.append({"asset": asset, "score": _keyword_score(values, normalized), "matchedFields": matched})
        items.sort(key=lambda item: (-item["score"], -item["asset"]["createdAt"]))
        page = items[offset:offset + limit]
        has_more = offset + limit < len(items)
        next_cursor = _encode_search_cursor(offset + limit, text, mode, uploader_id, folder_id, raw_accept, decision) if has_more else None
        return {"query": text, "items": page, "semanticStatus": "disabled", "nextCursor": next_cursor, "hasMore": has_more}

    @staticmethod
    def _page(items: list[dict[str, Any]], query: dict[str, Any], scope: Any,
              fields: tuple[str, ...] = ("createdAt", "id"), most: int = 2,
              default: list[dict[str, str]] | None = None) -> dict[str, Any]:
        """One keyset page like the API's: ordered by ``sort`` (at most ``most`` of ``fields``;
        ``default``, or ``createdAt`` descending, without one; an ``id`` tie-breaker is added),
        after the cursor's values. The cursor is tied to ``scope`` (the list, filter, folder or
        parent) and the sort, so it only continues the query it came from."""
        size = _bounded_int(query.get("pageSize", _DEFAULT_PAGE_SIZE), "pageSize", _MAX_PAGE_SIZE)
        ordering = [dict(order) for order in _parse_sort(query.get("sort"), fields, most)
                    or default or [{"field": "createdAt", "direction": "desc"}]]
        if query.get("filter"):
            try:
                matches = _rsql(query["filter"])
            except _InvalidFilter:
                raise _Failure(error_codes.FILTER_INVALID, "Invalid filter") from None
            items = [item for item in items if matches(item)]
        if not any(o["field"] == "id" for o in ordering):
            ordering.append({"field": "id", "direction": ordering[0]["direction"]})
        signature = _json([scope, ordering])
        for order in reversed(ordering):
            field_name = str(order["field"])
            items = sorted(items, key=lambda item: cast(Any, item[field_name]),
                           reverse=order["direction"] == "desc")
        if query.get("cursor"):
            try:
                decoded = json.loads(base64.b64decode(query["cursor"], validate=True).decode("utf-8"))
                values = decoded.get("values") if isinstance(decoded, dict) else None
                if decoded.get("scope") != signature or not isinstance(values, list) or len(values) != len(ordering) \
                        or any(not isinstance(value, str) if o["field"] in ("id", "name") else
                               isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value)
                               for o, value in zip(ordering, values)):
                    raise ValueError("Invalid cursor")
            except (ValueError, TypeError, AttributeError):
                raise _Failure(error_codes.CURSOR_INVALID) from None

            def follows(item: dict[str, Any]) -> bool:
                for order, boundary in zip(ordering, values):
                    if item[order["field"]] != boundary:
                        return bool(item[order["field"]] < boundary) if order["direction"] == "desc" \
                            else bool(item[order["field"]] > boundary)
                return False
            items = [item for item in items if follows(item)]
        selected = items[:size]
        more = len(items) > size
        cursor = base64.b64encode(_json({"scope": signature, "values": [selected[-1][o["field"]] for o in ordering]})
                                  .encode("utf-8")).decode() if more else None
        return {"items": selected, "nextCursor": cursor, "hasMore": more}

    # CDN ---------------------------------------------------------------------------------

    def _serve_cdn(self, method: str, path: str, query: Mapping[str, Any], with_api_key: bool) -> _Response:
        segments = path.strip("/").split("/")
        if len(segments) < 4 or segments[0] != "assets":
            return self._failure_response(_Failure(error_codes.ASSET_NOT_FOUND, "Asset not found", 404))
        project, segment, resource = unquote(segments[1]), segments[2], segments[3]
        selector_path = segments[4:]
        # Like the CDN's router: an unknown resource, and the captions, info or placeholder with
        # anything after it, is a path no route serves. The captions are served at ``captions.vtt``.
        if resource not in _CDN_RESOURCES or (resource in ("captions.vtt", "info", "placeholder") and selector_path):
            return self._failure_response(_Failure(error_codes.REQUEST_ROUTE_NOT_FOUND, "Route not found", 404))
        no_rendered_version = _Failure("asset/no-rendered-version", "This asset has no such resource", 404)
        invalid_transform = _Failure(error_codes.TRANSFORM_INVALID, "Invalid transform selector", 400)
        # Like the CDN, the adaptive stream's files sit beneath ``/hls/`` (its master playlist is
        # ``/hls/index.m3u8``); the mock prepares no stream, so it has none. Otherwise the selector
        # after the resource is read; the original, the embed page and the info take none.
        is_hls = resource == "hls"
        if resource == "captions.vtt":
            resource = "captions"
        try:
            lens, transform_options = _parse_transform_selector("" if is_hls else "/".join(selector_path))
        except _InvalidSelector:
            return self._failure_response(invalid_transform)
        has_selector = lens is not None or transform_options is not None
        if resource in ("original", "embed") and has_selector:
            return self._failure_response(invalid_transform)
        # Like the CDN, the viewer's claims are read before the asset (the info reads its own).
        claims = _viewer_claims(query.get("viewerClaims"))
        if claims is None and resource not in ("info", "placeholder"):
            return self._failure_response(_Failure(error_codes.VIEWER_CLAIMS_INVALID, "Invalid viewer claims", 400))
        not_available = _Failure("asset/not-available", "Asset is not available", 403)
        with self._state_lock:
            def find(match: Callable[[dict[str, Any]], bool]) -> dict[str, Any] | None:
                if project != self.project_id:
                    return None
                return next((a for a in self._project_assets() if match(a)), None)
            # Like the CDN (CdnUtils.ts), the asset is ``ext:`` and its URL-encoded external ID, a
            # grant (``sig_…``) or its ID.
            grant: tuple[dict[str, str], str, int] | None = None
            if segment.startswith("sig_"):
                # Like the CDN, a grant lasting longer than a signed URL may is refused for its
                # lifetime before its signature is checked: the URL carries the expiry.
                expiry = _grant_expiry(segment)
                if expiry is not None and expiry > self.now() + MAX_SIGNED_URL_EXPIRES_IN * 1000 + _GRANT_CLOCK_SKEW_MS:
                    return self._failure_response(_Failure(
                        error_codes.SIGNED_URL_INVALID,
                        f"The signed URL lasts longer than {MAX_SIGNED_URL_EXPIRES_IN} seconds (24 hours), the longest "
                        "a signed URL may last. Sign it with a shorter expiresIn.", 403,
                        {"maxExpiresInSeconds": MAX_SIGNED_URL_EXPIRES_IN}))
                grant = _read_asset_grant(self.api_key, project, segment) if project == self.project_id else None
                if grant is None:
                    return self._failure_response(_Failure(
                        error_codes.SIGNED_URL_INVALID, "The signed asset URL's grant is invalid", 403))
                if grant[2] <= self.now():
                    return self._failure_response(_Failure(error_codes.SIGNED_URL_EXPIRED, "The signed URL has expired", 403))
                granted = grant[0]
                # Lookups by external ID skip the trash, as the API's do.
                asset = find(lambda a: a["id"] == granted["assetId"] if "assetId" in granted
                             else a.get("externalId") == granted["externalId"] and not a.get("trashedAt"))
            elif segment.startswith("ext:"):
                try:
                    external_id = _decode_selector_text(segment.removeprefix("ext:"))
                except _InvalidSelector:
                    external_id = ""
                asset = find(lambda a: a.get("externalId") == external_id and not a.get("trashedAt")) \
                    if external_id else None
            else:
                identifier = unquote(segment)
                asset = find(lambda a: a["id"] == identifier)
            # Like the CDN, a trashed asset isn't delivered, as if it were deleted, until it is restored.
            if asset is None or asset.get("trashedAt"):
                return self._failure_response(_Failure(error_codes.ASSET_NOT_FOUND, "Asset not found", 404))
            # Like the CDN, a grant works only while its key may share the asset's folder. The mock's
            # default key has no grants and may share every asset, as a server integration's key can.
            if grant is not None and self._grants and not self._permits("assets:share", asset.get("folderId")):
                return self._failure_response(_Failure(
                    error_codes.SIGNED_URL_SIGNER_CANNOT_SHARE, "The API key that signed this URL can't share the asset", 403))
            # Like the CDN (isGrantScopeCovering): the original only with an original grant, a
            # transform grant only that resource with matching normalized options, and under
            # a lens's grant only that lens's rendered and preview images, without overlays of the
            # URL's own.
            selector_string = "/".join(selector_path)
            if grant is not None and not _grant_covers(grant[1], resource, selector_string, lens, transform_options):
                return self._failure_response(_Failure(
                    error_codes.SIGNED_URL_NOT_GRANTED, "This signed asset URL doesn't grant this resource", 403))
            # Like the CDN (isAssetContentNotKept), removed content answers everyone as an unknown
            # asset does, before any access check and on every resource but /info, which reports it
            # unavailable.
            if resource != "info" and asset["content"]["status"] == "removed":
                return self._failure_response(_Failure(error_codes.ASSET_NOT_FOUND, "Asset not found", 404))
            # A grant authorises a private asset without the API key.
            authorised = grant is not None or (with_api_key and self._can_download(asset.get("folderId")))
            # Like the CDN, a private asset answers anyone without a grant or the project's API key
            # as an unknown asset does, whatever its state. Its placeholder requires download access.
            if (asset["visibility"] != "public" and grant is None and not with_api_key
                    and resource != "info"):
                return self._failure_response(_Failure(error_codes.ASSET_NOT_FOUND, "Asset not found", 404))
            if resource == "info":
                return self._serve_info(method, asset, query, authorised)
            status = asset["classification"]["moderation"].get("decision")
            rendered = cast(Optional[dict[str, Any]], asset["content"].get("rendered"))
            preview = cast(Optional[dict[str, Any]], asset["content"].get("preview"))
            # Like the CDN, a safety hold refuses every resource.
            if asset["content"].get("safetyHold"):
                return self._failure_response(not_available)
            if resource == "placeholder":
                # Like the CDN, a public asset's placeholder stands in for it whatever its decision, a
                # block included; a private one needs a grant or download access. It disappears with
                # its content.
                if asset["visibility"] != "public" and not authorised:
                    return self._failure_response(_Failure("asset/not-found", "Asset not found", 404))
                thumbhash = (preview or {}).get("thumbhash")
                if not thumbhash or status == "purged":
                    return self._failure_response(not_available)
                return self._cdn_response(method, _thumbhash_png(thumbhash), {
                    "Content-Type": "image/png", "Cache-Control": "private, no-store"
                    if asset["visibility"] != "public" else "public, no-cache",
                    "Cache-Tag": f"asset-{asset['id']}", "ETag": f'"{thumbhash}"'})
            # Like the CDN, delivery checks come first and refuse everyone: content still uploading,
            # blocked or purged, failed processing, and an original with no bytes.
            stored = self.image_storage.content.get(asset["id"])
            if (asset["upload"]["status"] == "uploading" or status in ("blocked", "purged")
                    or asset["classification"]["status"] == "failed"
                    or (resource == "original" and stored is None)):
                return self._failure_response(not_available)
            # Like the CDN (AssetAvailability.ts), an asset still being moderated is withheld while
            # the project blocks unmoderated assets.
            if self._withholds_unmoderated(asset):
                return self._failure_response(not_available)
            # An image that misses its upload's face rule is refused whatever its decision.
            if _misses_requirement(asset):
                return self._failure_response(not_available)
            # Then the regional outcomes for the viewer's region: one stricter than the decision
            # needs a region claim, a regional block withholds the asset, and a regional age
            # restriction makes it age-restricted for this viewer.
            effective = self._viewer_status(asset, status, cast(dict[str, Any], claims))
            if effective == "region-required":
                return self._failure_response(_Failure(error_codes.VIEWER_REGION_REQUIRED, "Viewer region required", 403))
            if effective in ("blocked", "purged"):
                return self._failure_response(not_available)
            # Then access: age-restricted assets need ``viewerClaims.ageConfirmed=true`` whatever
            # the key, and private assets need the download permission for the asset's folder.
            if effective == "age-restricted" and cast(dict[str, Any], claims).get("ageConfirmed") is not True:
                return self._failure_response(_Failure("viewer/age-confirmation-required", "Age confirmation required", 403))
            private = asset["visibility"] != "public"
            if private and not authorised:
                return self._failure_response(_Failure(
                    error_codes.AUTH_PERMISSION_DENIED,
                    "This API key needs assets:download permission for this asset’s folder.", 403))
            # The embed page shows any asset that may be delivered, as its viewer for the asset's
            # type or a notice that the type has none.
            if resource == "embed":
                return self._cdn_response(method, _MOCK_EMBED_HTML, {
                    "Content-Type": "text/html; charset=utf-8",
                    "Cache-Control": "private, no-store",
                    "Cache-Tag": f"asset-{asset['id']}", "X-Content-Type-Options": "nosniff"})
            # Then whether the asset has the resource, and whether it is a still image that takes a
            # lens or transform: the preview always is, the rendered file only when it is an image.
            # The mock prepares no stream and transcribes nothing, so it has no HLS files or captions.
            rendered_plaintext = asset["type"] == "plaintext-document" and stored is not None
            if ((resource == "rendered" and not rendered and not rendered_plaintext)
                    or (resource == "preview" and not preview) or is_hls or resource == "captions"):
                return self._failure_response(no_rendered_version)
            still_image = resource == "preview" or (resource == "rendered" and (rendered or {}).get("kind") == "image")
            if not still_image and has_selector:
                return self._failure_response(invalid_transform)
            # Then the options, checked against the transform schema once the asset may be served.
            if transform_options is not None:
                unknown_keys, invalid_keys = _check_transform_options(transform_options)
                if unknown_keys or invalid_keys:
                    return self._failure_response(_Failure(
                        error_codes.TRANSFORM_OPTIONS_INVALID,
                        f"Invalid transform options: {', '.join([*unknown_keys, *invalid_keys])}", 400))
            # The bytes: the upload, which stands in for its own rendered file and an image's
            # preview, or the placeholder PNG for a still the mock doesn't make.
            serves_upload = (resource == "original" or (resource == "rendered" and (rendered or {}).get("kind") != "image")
                             or asset["type"] == "image")
            if serves_upload:
                if stored is None:
                    return self._failure_response(not_available)
                content = b"".join(v for _, v in sorted(stored["parts"].items()))
                if resource == "rendered" and rendered_plaintext:
                    mime = _normalize_upload_mime_type(stored["type"] or "")
                    content_type = f"{mime or 'text/plain'}; charset=utf-8"
                else:
                    content_type = (rendered["format"] if resource == "rendered" and rendered
                                    else stored["type"] or "application/octet-stream")
            else:
                content = _thumbhash_png((preview or {}).get("thumbhash") or _MOCK_THUMBHASH)
                content_type = "image/png"
            image_response = still_image or (resource == "original" and asset["type"] == "image")
            if "viewerClaims" in query:
                cache_control = "private, no-store"
            elif private and grant is None:
                cache_control = "private, no-cache"
            else:
                max_age = 86400 if grant is None else max(0, min(86400, (grant[2] - self.now()) // 1000))
                cache_control = f"{'private' if private else 'public'}, max-age={max_age}, must-revalidate"
            headers = {"Content-Type": content_type, "Cache-Control": cache_control,
                       "Cache-Tag": f"asset-{asset['id']}"}
            if image_response:
                headers["ETag"] = f'"{asset["id"]}"'
            headers.update({"X-Content-Type-Options": "nosniff",
                            "Content-Security-Policy": "sandbox; default-src 'none'"})
            normalized = content_type.lower().split(";", 1)[0].strip()
            if normalized in _ACTIVE_CONTENT_TYPES or normalized.endswith("+xml"):
                headers["Content-Disposition"] = "attachment"
        return self._cdn_response(method, content, headers)

    def _serve_info(self, method: str, asset: dict[str, Any], query: Mapping[str, Any], authorised: bool) -> _Response:
        """The display info at ``/info``, like the CDN's (AssetInfo.ts): the allowlisted fields and
        whether the viewer the claims describe can see the content, decided as the other resources
        decide it. A private asset's info needs a grant or an API key with ``assets:download``."""
        private = asset["visibility"] != "public"
        if private and not authorised:
            return self._failure_response(_Failure("asset/not-found", "Asset not found", 404))
        claims = _viewer_claims(query.get("viewerClaims"))
        if claims is None:
            return self._failure_response(_Failure(error_codes.VIEWER_CLAIMS_INVALID, "Invalid viewer claims", 400))
        content, classification = asset["content"], asset["classification"]
        status = classification["moderation"].get("decision")
        restricted = private or status in ("blocked", "purged")
        if restricted and not authorised:
            return self._failure_response(_Failure("asset/not-available", "Asset is not available", 403))
        if (content.get("safetyHold") or asset["upload"]["status"] == "uploading" or status in ("blocked", "purged")
                or classification["status"] == "failed" or content["status"] == "removed"
                or self._withholds_unmoderated(asset) or _misses_requirement(asset)):
            availability = "unavailable"
        else:
            effective = self._viewer_status(asset, status, claims if isinstance(claims, dict) else {})
            if effective in ("region-required", "blocked", "purged"):
                availability = "unavailable"
            elif effective == "age-restricted" and not (isinstance(claims, dict) and claims.get("ageConfirmed") is True):
                availability = "age-restricted"
            else:
                availability = "available"
        info = {"id": asset["id"], "projectId": asset["projectId"], "type": asset["type"],
                "externalUrl": asset.get("externalUrl"),
                "content": {key: content.get(key) for key in (
                    "format", "width", "height", "durationSeconds", "pageCount", "rendered", "preview", "hls", "captions")},
                "availability": availability,
                # One whose moderation failed waits for nothing.
                "moderationPending": (availability == "unavailable" and asset["upload"]["status"] != "uploading"
                                      and not content.get("safetyHold") and self._withholds_unmoderated(asset))}
        return self._cdn_response(method, _json(info).encode("utf-8"), {
            "Content-Type": "application/json", "Cache-Control": "private, no-store" if restricted else "public, no-cache",
            "Cache-Tag": f"asset-{asset['id']}"})

    def _withholds_unmoderated(self, asset: dict[str, Any]) -> bool:
        """Whether the CDN withholds ``asset`` because it is still being moderated: queued or
        processing while the project's ``blockUnmoderatedAssets`` is on."""
        return (asset["classification"]["status"] in ("queued", "processing")
                and self._project_settings_view()["settings"]["blockUnmoderatedAssets"] is True)

    def _viewer_status(self, asset: dict[str, Any], status: str | None, claims: Mapping[str, Any]) -> str | None:
        """The status in force for the viewer ``claims`` describe, like the CDN: the decision, or
        the strictest regional status stricter than it in the viewer's region.
        ``region-required`` when a regional status is stricter than the decision and the claims
        have no region."""
        regions = asset["classification"]["moderation"].get("regions") or []
        if status not in ("allowed", "limited", "age-restricted") or not regions:
            return status
        base = _STATUS_RANK[status]
        stricter = [entry for entry in regions
                    if entry["region"] in JURISDICTIONS and _STATUS_RANK[entry["status"]] > base]
        if not stricter:
            return status
        viewer = claims.get("region")
        if not isinstance(viewer, str) or not viewer:
            return "region-required"
        applicable = [entry["status"] for entry in stricter if entry["region"] == viewer]
        return max(applicable, key=_STATUS_RANK.__getitem__, default=status)

    def _cdn_response(self, method: str, content: bytes, headers: dict[str, str]) -> _Response:
        return self._respond(200, headers={**headers, "Content-Length": str(len(content))},
                             body=b"" if method == "HEAD" else content)

    def _can_download(self, folder_id: str | None) -> bool:
        return self._permits("assets:download", folder_id)

    def _permits(self, action: str, folder_id: str | None) -> bool:
        """Whether the mock API key's grants give ``action`` for ``folder_id``."""
        try:
            for grant in self._grants:
                if action not in grant["actions"]:
                    continue
                if grant["folderId"] is None:
                    return True
                current, seen = folder_id, set()
                while current and current not in seen:
                    if current == grant["folderId"]:
                        return True
                    if not grant["includeSubfolders"]:
                        break
                    seen.add(current)
                    current = self._folder(current).get("parentId")
        except (KeyError, TypeError, _Failure):
            return False
        return False
