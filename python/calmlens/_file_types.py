"""File types, the names an uploader's ``allowed_content_types`` and ``by_type`` and an ``accept`` list tell
files apart by: an asset type (``image``), a MIME type (``image/png``, ``image/*``) or a file extension
(``.pdf``), all lower-case. Matched as the API does (packages/shared/src/FileTypes.ts).
"""
from __future__ import annotations

import re
from collections.abc import Iterable

from ._upload_mime_types import (FILE_EXTENSIONS, MIME_ALIASES, UPLOAD_MIME_DOCUMENTS, UPLOAD_MIME_SUFFIXES,
                                 UPLOAD_MIME_TYPES)

_MEDIA_TYPES = ("image", "video", "audio")
_ASSET_TYPES = (*_MEDIA_TYPES, "plaintext-document", "multimedia-document")
_MIME_PATTERN = re.compile(r"[a-z0-9][a-z0-9!#$&^_.+-]*/(\*|[a-z0-9][a-z0-9!#$&^_.+-]*)")


def is_file_type(value: str) -> bool:
    """Whether ``value``, lower-cased, names a file type."""
    return value in _ASSET_TYPES or value in FILE_EXTENSIONS or _MIME_PATTERN.fullmatch(value) is not None


def _canonical_mime_type(mime_type: str) -> str:
    """A MIME type lower-cased, without parameters, by its usual name."""
    normalized = mime_type.split(";", 1)[0].strip().lower()
    return MIME_ALIASES.get(normalized, normalized)


def _asset_type(mime_type: str) -> str | None:
    """The asset type of a canonical MIME type, or ``None`` for a website or a type of no asset type."""
    family = mime_type.split("/", 1)[0]
    if family in _MEDIA_TYPES:
        return family
    if mime_type in UPLOAD_MIME_DOCUMENTS:
        return "multimedia-document"
    if mime_type.startswith("text/html"):
        return None
    plain = family == "text" or mime_type.endswith(UPLOAD_MIME_SUFFIXES) or mime_type in UPLOAD_MIME_TYPES
    return "plaintext-document" if plain else None


def matches_file_type(file_type: str, mime_type: str) -> bool:
    """Whether a file of this MIME type is of the file type."""
    canonical = _canonical_mime_type(mime_type)
    if file_type in _ASSET_TYPES:
        return _asset_type(canonical) == file_type
    if file_type.endswith("/*"):
        return canonical.split("/", 1)[0] == file_type[:-2]
    return (FILE_EXTENSIONS.get(file_type) or _canonical_mime_type(file_type)) == canonical


def largest_by_file_type(values: Iterable[tuple[str, int | None]], mime_type: str) -> int | None:
    """The setting for a file of this MIME type, among settings by file type: that of the closest type
    with one (an extension or MIME type, then ``image/*``, then ``image``), and the largest where two are
    as close."""
    matching = [(0 if file_type in _ASSET_TYPES else 1 if file_type.endswith("/*") else 2, value)
                for file_type, value in values if value is not None and matches_file_type(file_type, mime_type)]
    return max(matching)[1] if matching else None
