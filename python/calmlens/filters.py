"""Typed expressions for assets.list and assets.iter."""
from typing import Generic, Literal, TypeVar
import math
import re

Decision = Literal["allowed", "limited", "age-restricted", "blocked", "purged"]
T = TypeVar("T")

def _value(value: object) -> str:
    if value is None:
        return "null"
    if isinstance(value, str):
        return '"' + value.replace('\\', '\\\\').replace('"', '\\"') + '"'
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("Filter numbers must be finite")
    return str(value).lower()

class _ListField(Generic[T]):
    def __init__(self, name: str):
        self._name = name

    def one_of(self, first: T, *rest: T) -> str:
        return self._name + "=in=(" + ",".join(map(_value, (first, *rest))) + ")"

    def none_of(self, first: T, *rest: T) -> str:
        return self._name + "=out=(" + ",".join(map(_value, (first, *rest))) + ")"

class _Field(_ListField[T]):
    def eq(self, value: T) -> str:
        return self._name + "==" + _value(value)

    def ne(self, value: T) -> str:
        return self._name + "!=" + _value(value)

    def lt(self, value: T) -> str:
        return self._name + "<" + _value(value)

    def lte(self, value: T) -> str:
        return self._name + "<=" + _value(value)

    def gt(self, value: T) -> str:
        return self._name + ">" + _value(value)

    def gte(self, value: T) -> str:
        return self._name + ">=" + _value(value)

class AssetFilter:
    """Join expressions with all_of (AND) and any_of (OR)."""
    # BEGIN GENERATED ASSET FIELDS
    id = _Field[str]("id")
    parent_id = _Field[str | None]("parentId")
    folder_id = _Field[str | None]("folderId")
    uploader_id = _Field[str | None]("uploaderId")
    created_at = _Field[int]("createdAt")
    updated_at = _Field[int]("updatedAt")
    type = _Field[str]("type")
    name = _Field[str]("name")
    external_id = _Field[str | None]("externalId")
    external_url = _Field[str | None]("externalUrl")
    author_id = _Field[str | None]("authorId")
    tags = _ListField[str]("tags")
    auto_tags = _ListField[str]("autoTags")
    alt_text = _Field[str | None]("altText")
    auto_tagging_status = _Field[str | None]("autoTaggingStatus")
    visibility = _Field[str | None]("visibility")
    upload_status = _Field[str]("upload.status")
    upload_updated_at = _Field[int | None]("upload.updatedAt")
    classification_status = _Field[str]("classification.status")
    classification_updated_at = _Field[int | None]("classification.updatedAt")
    classification_completed_at = _Field[int | None]("classification.completedAt")
    decision = _Field[Decision | None]("classification.moderation.decision")
    content_status = _Field[str]("content.status")
    content_removal_reason = _Field[str | None]("content.removalReason")
    content_updated_at = _Field[int | None]("content.updatedAt")
    content_format = _Field[str | None]("content.format")
    content_extension = _Field[str | None]("content.extension")
    content_size_in_bytes = _Field[int | None]("content.sizeInBytes")
    trashed_at = _Field[int | None]("trashedAt")
    previous_asset_id = _Field[str | None]("previousAssetId")
    version_external_id = _Field[str | None]("versionExternalId")
    # END GENERATED ASSET FIELDS

    @staticmethod
    def metadata(field_id: str) -> _Field[str | int | float | bool | None]:
        if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9._-]{0,127}", field_id):
            raise ValueError("Invalid metadata field ID")
        return _Field("metadata." + field_id)

    @staticmethod
    def all_of(a: str, b: str, *rest: str) -> str:
        return "(" + ";".join((a,b,*rest)) + ")"

    @staticmethod
    def any_of(a: str, b: str, *rest: str) -> str:
        return "(" + ",".join((a,b,*rest)) + ")"
