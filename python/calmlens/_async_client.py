"""The asynchronous client: :class:`AsyncCalmLensServerClient`.

It has the same resources, methods and options as :class:`~calmlens.CalmLensServerClient`, with
awaitable methods, ``async for`` iterators, ``async with`` CDN downloads and ``async with`` for
the client itself. It needs no extra packages: each call runs the thread-safe synchronous client
in a worker thread (``asyncio.to_thread``), so the event loop never blocks and both share one
connection pool, retries, errors and request options. Cancelling the awaiting task raises
``asyncio.CancelledError`` at once; a request already on the wire finishes in its thread.
"""
from __future__ import annotations

import asyncio
import contextvars
import logging
import threading
import ssl
from collections.abc import AsyncIterator, Callable, Iterator, Mapping
from typing import Any, List, Literal, TypeVar

from . import client as _client
from . import error_codes
from .errors import CalmLensCancelledError
from .client import (_UNSET, DEFAULT_CONNECT_TIMEOUT, DEFAULT_MAX_RESPONSE_BYTES, DEFAULT_MAX_RETRIES,
                     DEFAULT_PART_SIZE_BYTES, DEFAULT_TIMEOUT, AppInfo, CalmLensServerClient, CDNResponse,
                     RequestAttempt, RequestOptions, ServedAssetInfo, Transport)
from .types import *  # noqa: F403  (the types the methods take and return)
from .webhooks import parse_webhook_event, verify_webhook_signature

__all__ = ["AsyncCalmLensServerClient", "AsyncCDNResponse"]

_Result = TypeVar("_Result")
_Item = TypeVar("_Item")
#: Marks an exhausted iterator without raising StopIteration through ``asyncio.to_thread``.
_DONE: Any = object()


async def _run(call: Callable[[], _Result]) -> _Result:
    """Run a blocking call in a worker thread, in the caller's context (its request options).
    Cancelling the awaiting task stops the call before its next request or retry and raises
    :class:`~calmlens.CalmLensCancelledError`; a request already sent finishes in its thread."""
    cancelled = threading.Event()
    context = contextvars.copy_context()
    context.run(_client._CANCELLED.set, cancelled)
    future = asyncio.get_running_loop().run_in_executor(None, context.run, call)
    try:
        return await future
    except asyncio.CancelledError as error:
        cancelled.set()
        raise CalmLensCancelledError(error_codes.SDK_CANCELLED, "The call was cancelled") from error


async def _aiter(start: Callable[[], Iterator[_Item]]) -> AsyncIterator[_Item]:
    """A blocking iterator as an async one: each item is fetched in a worker thread."""
    iterator = await _run(start)
    while True:
        item = await _run(lambda: next(iterator, _DONE))
        if item is _DONE:
            return
        yield item


class AsyncCDNResponse:
    """A streamed CDN response, as :meth:`AsyncCDN.serve` returns it: ``await response.read()``,
    ``async for chunk in response.aiter_bytes()`` and ``async with``."""

    def __init__(self, response: CDNResponse):
        self._response = response
        self.status = response.status
        #: Response headers with lower-case names.
        self.headers = response.headers

    def __repr__(self) -> str:
        return f"Async{self._response!r}"

    @property
    def ok(self) -> bool:
        return self._response.ok

    @property
    def content_type(self) -> str | None:
        return self._response.content_type

    @property
    def request_id(self) -> str | None:
        return self._response.request_id

    def get_asset_info(self) -> ServedAssetInfo | None:
        """Read served image dimensions from the headers without consuming the body."""
        return self._response.get_asset_info()

    async def read(self, amount: int | None = None) -> bytes:
        return await _run(lambda: self._response.read(amount))

    def aiter_bytes(self, chunk_size: int = 64 * 1024) -> AsyncIterator[bytes]:
        return _aiter(lambda: self._response.iter_bytes(chunk_size))

    def __aiter__(self) -> AsyncIterator[bytes]:
        return self.aiter_bytes()

    async def close(self) -> None:
        await _run(self._response.close)

    async def __aenter__(self) -> AsyncCDNResponse:
        return self

    async def __aexit__(self, *args: object) -> None:
        await self.close()


class AsyncAssets:
    """``client.assets`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Assets`, awaitable."""

    def __init__(self, sync: _client.Assets):
        self._sync = sync

    async def search(self, *, query: str, page_size: int = _UNSET, mode: SearchMode = _UNSET, uploader_id: str = _UNSET, folder_id: str = _UNSET, accept: str = _UNSET, decision: Literal["pending", "allowed", "limited", "age-restricted", "blocked", "purged"] = _UNSET, cursor: str = _UNSET, options: RequestOptions | None = None) -> AssetSearchResponse:
        """Like :meth:`calmlens.client.Assets.search`, awaitable."""
        return await _run(lambda: self._sync.search(query=query, page_size=page_size, mode=mode, uploader_id=uploader_id, folder_id=folder_id, accept=accept, decision=decision, cursor=cursor, options=options))

    async def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, filter: str = _UNSET, folder_id: str | None = _UNSET, accept: str = _UNSET, uploader_id: str = _UNSET, trashed: bool = _UNSET, options: RequestOptions | None = None) -> AssetPage:
        """Like :meth:`calmlens.client.Assets.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, page_size=page_size, sort=sort, filter=filter, folder_id=folder_id, accept=accept, uploader_id=uploader_id, trashed=trashed, options=options))

    def iter(self, *, page_size: int = _UNSET, sort: str = _UNSET, filter: str = _UNSET, folder_id: str | None = _UNSET, accept: str = _UNSET, uploader_id: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[Asset]:
        """Like :meth:`calmlens.client.Assets.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(page_size=page_size, sort=sort, filter=filter, folder_id=folder_id, accept=accept, uploader_id=uploader_id, options=options))

    async def retrieve(self, *, asset_id: str, wait_for: Literal["decision"] = _UNSET, wait_timeout: int = _UNSET, include_trashed: bool = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(asset_id=asset_id, wait_for=wait_for, wait_timeout=wait_timeout, include_trashed=include_trashed, options=options))

    async def retrieve_by_external_id(self, *, external_id: str, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.retrieve_by_external_id`, awaitable."""
        return await _run(lambda: self._sync.retrieve_by_external_id(external_id=external_id, options=options))

    async def wait_for_delivery(self, *, asset_id: str, resource: Literal["rendered", "preview", "hls"],
                                timeout: float = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Wait for a prepared asset resource."""
        return await _run(lambda: self._sync.wait_for_delivery(asset_id=asset_id, resource=resource, timeout=timeout, options=options))

    async def wait_for_decision(self, *, asset_id: str = _UNSET, timeout: float = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.wait_for_decision`, awaitable."""
        return await _run(lambda: self._sync.wait_for_decision(asset_id=asset_id, timeout=timeout, options=options))

    async def update(self, *, asset_id: str, name: str = _UNSET, tags: List[str] | None = _UNSET, metadata: MetadataInput | None = _UNSET, external_id: str | None = _UNSET, external_url: str | None = _UNSET, visibility: Visibility | None = _UNSET, auto_tags: List[str] | None = _UNSET, alt_text: str | None = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.update`, awaitable."""
        return await _run(lambda: self._sync.update(asset_id=asset_id, name=name, tags=tags, metadata=metadata, external_id=external_id, external_url=external_url, visibility=visibility, auto_tags=auto_tags, alt_text=alt_text, options=options))

    async def list_children(self, *, asset_id: str, cursor: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> AssetPage:
        """Like :meth:`calmlens.client.Assets.list_children`, awaitable."""
        return await _run(lambda: self._sync.list_children(asset_id=asset_id, cursor=cursor, page_size=page_size, sort=sort, options=options))

    async def find_similar(self, *, asset_id: str, mode: SimilarAssetsMode = _UNSET, page_size: int = _UNSET, options: RequestOptions | None = None) -> SimilarAssets:
        """Like :meth:`calmlens.client.Assets.find_similar`, awaitable."""
        return await _run(lambda: self._sync.find_similar(asset_id=asset_id, mode=mode, page_size=page_size, options=options))

    def iter_children(self, *, asset_id: str, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[Asset]:
        """Like :meth:`calmlens.client.Assets.iter_children`, for ``async for``."""
        return _aiter(lambda: self._sync.iter_children(asset_id=asset_id, page_size=page_size, sort=sort, options=options))

    async def list_versions(self, *, asset_id: str, cursor: str = _UNSET, page_size: int = _UNSET, options: RequestOptions | None = None) -> AssetPage:
        """Like :meth:`calmlens.client.Assets.list_versions`, awaitable."""
        return await _run(lambda: self._sync.list_versions(asset_id=asset_id, cursor=cursor, page_size=page_size, options=options))

    def iter_versions(self, *, asset_id: str, page_size: int = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[Asset]:
        """Like :meth:`calmlens.client.Assets.iter_versions`, for ``async for``."""
        return _aiter(lambda: self._sync.iter_versions(asset_id=asset_id, page_size=page_size, options=options))

    async def list_timeline(self, *, asset_id: str, cursor: str = _UNSET, page_size: int = _UNSET, options: RequestOptions | None = None) -> AssetTimelinePage:
        """Like :meth:`calmlens.client.Assets.list_timeline`, awaitable."""
        return await _run(lambda: self._sync.list_timeline(asset_id=asset_id, cursor=cursor, page_size=page_size, options=options))

    def iter_timeline(self, *, asset_id: str, page_size: int = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[AssetTimelineSegment]:
        """Like :meth:`calmlens.client.Assets.iter_timeline`, for ``async for``."""
        return _aiter(lambda: self._sync.iter_timeline(asset_id=asset_id, page_size=page_size, options=options))

    async def create(self, *, name: str, content: Content = _UNSET, part: Content = _UNSET, url: str = _UNSET, type: Literal["bundle"] = _UNSET, processing_options: ProcessingParams = _UNSET, visibility: Visibility = _UNSET, metadata: MetadataInput | None = _UNSET, tags: List[str] = _UNSET, alt_text: str | None = _UNSET, author_id: str = _UNSET, context: ModerationContextParams = _UNSET, external_id: str = _UNSET, external_url: str = _UNSET, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET, uploader_id: str = _UNSET, policy_id: str = _UNSET, total_size_in_bytes: int = _UNSET, total_sha256: str = _UNSET, parallel_parts: bool = _UNSET, overwrite: bool = _UNSET, return_existing: bool = _UNSET, parent_id: str | None = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.create`, awaitable."""
        return await _run(lambda: self._sync.create(name=name, content=content, part=part, url=url, type=type, processing_options=processing_options, visibility=visibility, metadata=metadata, tags=tags, alt_text=alt_text, author_id=author_id, context=context, external_id=external_id, external_url=external_url, folder_id=folder_id, folder=folder, uploader_id=uploader_id, policy_id=policy_id, total_size_in_bytes=total_size_in_bytes, total_sha256=total_sha256, parallel_parts=parallel_parts, overwrite=overwrite, return_existing=return_existing, parent_id=parent_id, options=options))

    async def create_version(self, *, name: str, content: Content = _UNSET, part: Content = _UNSET, url: str = _UNSET, type: Literal["bundle"] = _UNSET, processing_options: ProcessingParams = _UNSET, visibility: Visibility = _UNSET, metadata: MetadataInput | None = _UNSET, tags: List[str] = _UNSET, alt_text: str | None = _UNSET, author_id: str = _UNSET, context: ModerationContextParams = _UNSET, external_id: str, external_url: str = _UNSET, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET, uploader_id: str = _UNSET, policy_id: str = _UNSET, total_size_in_bytes: int = _UNSET, total_sha256: str = _UNSET, parallel_parts: bool = _UNSET, parent_id: str | None = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.create_version`, awaitable."""
        return await _run(lambda: self._sync.create_version(name=name, content=content, part=part, url=url, type=type, processing_options=processing_options, visibility=visibility, metadata=metadata, tags=tags, alt_text=alt_text, author_id=author_id, context=context, external_id=external_id, external_url=external_url, folder_id=folder_id, folder=folder, uploader_id=uploader_id, policy_id=policy_id, total_size_in_bytes=total_size_in_bytes, total_sha256=total_sha256, parallel_parts=parallel_parts, parent_id=parent_id, options=options))

    async def classify(self, *, name: str = _UNSET, content: Content = _UNSET, part: Content = _UNSET, url: str = _UNSET, processing_options: ProcessingParams = _UNSET, visibility: Visibility = _UNSET, metadata: MetadataInput | None = _UNSET, tags: List[str] = _UNSET, alt_text: str | None = _UNSET, author_id: str = _UNSET, context: ModerationContextParams = _UNSET, external_id: str = _UNSET, external_url: str = _UNSET, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET, uploader_id: str = _UNSET, policy_id: str = _UNSET, total_size_in_bytes: int = _UNSET, total_sha256: str = _UNSET, parallel_parts: bool = _UNSET, overwrite: bool = _UNSET, return_existing: bool = _UNSET, parent_id: str | None = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.classify`, awaitable."""
        return await _run(lambda: self._sync.classify(name=name, content=content, part=part, url=url, processing_options=processing_options, visibility=visibility, metadata=metadata, tags=tags, alt_text=alt_text, author_id=author_id, context=context, external_id=external_id, external_url=external_url, folder_id=folder_id, folder=folder, uploader_id=uploader_id, policy_id=policy_id, total_size_in_bytes=total_size_in_bytes, total_sha256=total_sha256, parallel_parts=parallel_parts, overwrite=overwrite, return_existing=return_existing, parent_id=parent_id, options=options))

    async def upload_part(self, *, asset_id: str, part: PartContent = _UNSET, wait: bool = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.upload_part`, awaitable."""
        return await _run(lambda: self._sync.upload_part(asset_id=asset_id, part=part, wait=wait, options=options))

    async def move(self, *, asset_id: str, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.move`, awaitable."""
        return await _run(lambda: self._sync.move(asset_id=asset_id, folder_id=folder_id, folder=folder, options=options))

    async def classify_features(self, *, asset_id: str, features: DetectionFeaturesParams,
                                options: RequestOptions | None = None) -> Asset:
        """Run missing person or face detection on a stored image."""
        return await _run(lambda: self._sync.classify_features(asset_id=asset_id, features=features, options=options))

    async def retry(self, *, asset_id: str, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.retry`, awaitable."""
        return await _run(lambda: self._sync.retry(asset_id=asset_id, options=options))

    async def complete_bundle(self, *, asset_id: str, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.complete_bundle`, awaitable."""
        return await _run(lambda: self._sync.complete_bundle(asset_id=asset_id, options=options))

    async def create_bundle(self, *, name: str, sub_assets: List[BundleSubAssetParams], processing_options: ProcessingParams = _UNSET, visibility: Visibility = _UNSET, metadata: MetadataInput = _UNSET, tags: List[str] = _UNSET, author_id: str = _UNSET, context: ModerationContextParams = _UNSET, external_id: str = _UNSET, external_url: str = _UNSET, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET, uploader_id: str = _UNSET, policy_id: str = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.create_bundle`, awaitable. Cancelling it stops before
        the next step, leaving the bundle open until it expires."""
        return await _run(lambda: self._sync.create_bundle(name=name, sub_assets=sub_assets, processing_options=processing_options, visibility=visibility, metadata=metadata, tags=tags, author_id=author_id, context=context, external_id=external_id, external_url=external_url, folder_id=folder_id, folder=folder, uploader_id=uploader_id, policy_id=policy_id, options=options))

    async def decide(self, *, asset_id: str, decision: Literal["allowed", "limited", "age-restricted", "blocked", "purged"], note: str, categories: List[ModerationCategory] = _UNSET, reason: DecisionReason = _UNSET, confirm_purge: Literal[True] = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.decide`, awaitable."""
        return await _run(lambda: self._sync.decide(asset_id=asset_id, decision=decision, note=note, categories=categories, reason=reason, confirm_purge=confirm_purge, options=options))

    async def request_review(self, *, asset_id: str, note: str = _UNSET, reporter_id: str = _UNSET, options: RequestOptions | None = None) -> AssetReviewRequest:
        """Like :meth:`calmlens.client.Assets.request_review`, awaitable."""
        return await _run(lambda: self._sync.request_review(asset_id=asset_id, note=note, reporter_id=reporter_id, options=options))

    async def remove_content(self, *, asset_id: str, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.remove_content`, awaitable."""
        return await _run(lambda: self._sync.remove_content(asset_id=asset_id, options=options))

    async def delete(self, *, asset_id: str, permanent: bool = _UNSET,
                     options: RequestOptions | None = None) -> DeleteAssetResult:
        """Like :meth:`calmlens.client.Assets.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(asset_id=asset_id, permanent=permanent, options=options))

    async def restore(self, *, asset_id: str, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.restore`, awaitable."""
        return await _run(lambda: self._sync.restore(asset_id=asset_id, options=options))

    async def rollback(self, *, asset_id: str, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Assets.rollback`, awaitable."""
        return await _run(lambda: self._sync.rollback(asset_id=asset_id, options=options))

    async def batch(self, *, asset_ids: List[str], operation: AssetBatchOperation, tags: List[str] = _UNSET, folder_id: str | None = _UNSET, visibility: Visibility = _UNSET, metadata: MetadataInput = _UNSET, options: RequestOptions | None = None) -> BatchAssetsResponse:
        """Like :meth:`calmlens.client.Assets.batch`, awaitable."""
        return await _run(lambda: self._sync.batch(asset_ids=asset_ids, operation=operation, tags=tags, folder_id=folder_id, visibility=visibility, metadata=metadata, options=options))


class AsyncFolders:
    """``client.folders`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Folders`, awaitable."""

    def __init__(self, sync: _client.Folders):
        self._sync = sync

    async def list(self, *, parent_id: str = _UNSET, cursor: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, search: str = _UNSET, options: RequestOptions | None = None) -> FolderPage:
        """Like :meth:`calmlens.client.Folders.list`, awaitable."""
        return await _run(lambda: self._sync.list(parent_id=parent_id, cursor=cursor, page_size=page_size, sort=sort, search=search, options=options))

    def iter(self, *, parent_id: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, search: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[Folder]:
        """Like :meth:`calmlens.client.Folders.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(parent_id=parent_id, page_size=page_size, sort=sort, search=search, options=options))

    async def retrieve(self, *, folder_id: str, options: RequestOptions | None = None) -> Folder:
        """Like :meth:`calmlens.client.Folders.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(folder_id=folder_id, options=options))

    async def create(self, *, name: str, parent_id: str | None = _UNSET, options: RequestOptions | None = None) -> Folder:
        """Like :meth:`calmlens.client.Folders.create`, awaitable."""
        return await _run(lambda: self._sync.create(name=name, parent_id=parent_id, options=options))

    async def update(self, *, folder_id: str, name: str = _UNSET, options: RequestOptions | None = None) -> Folder:
        """Like :meth:`calmlens.client.Folders.update`, awaitable."""
        return await _run(lambda: self._sync.update(folder_id=folder_id, name=name, options=options))

    async def move(self, *, folder_id: str, parent_id: str | None, options: RequestOptions | None = None) -> Folder:
        """Like :meth:`calmlens.client.Folders.move`, awaitable."""
        return await _run(lambda: self._sync.move(folder_id=folder_id, parent_id=parent_id, options=options))

    async def delete(self, *, folder_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.Folders.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(folder_id=folder_id, options=options))


class AsyncAuthors:
    """``client.authors`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Authors`, awaitable."""

    def __init__(self, sync: _client.Authors):
        self._sync = sync

    async def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, status: AuthorStatus = _UNSET, sort: str = _UNSET, email: str = _UNSET, options: RequestOptions | None = None) -> AuthorPage:
        """Like :meth:`calmlens.client.Authors.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, page_size=page_size, status=status, sort=sort, email=email, options=options))

    async def retrieve(self, *, author_id: str, options: RequestOptions | None = None) -> Author:
        """Like :meth:`calmlens.client.Authors.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(author_id=author_id, options=options))

    async def update(self, *, author_id: str, status: AuthorStatus, status_until: int | None = _UNSET, reason: str | None = _UNSET, revision: int = _UNSET, options: RequestOptions | None = None) -> Author:
        """Like :meth:`calmlens.client.Authors.update`, awaitable."""
        return await _run(lambda: self._sync.update(author_id=author_id, status=status, status_until=status_until, reason=reason, revision=revision, options=options))

    async def list_signals(self, *, author_id: str, page_size: int = _UNSET, options: RequestOptions | None = None) -> AuthorSignalList:
        """Like :meth:`calmlens.client.Authors.list_signals`, awaitable."""
        return await _run(lambda: self._sync.list_signals(author_id=author_id, page_size=page_size, options=options))

    async def delete(self, *, author_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.Authors.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(author_id=author_id, options=options))

    async def export(self, *, author_id: str, options: RequestOptions | None = None) -> AuthorExport:
        """Like :meth:`calmlens.client.Authors.export`, awaitable."""
        return await _run(lambda: self._sync.export(author_id=author_id, options=options))

    async def delete_avatar(self, *, author_id: str, options: RequestOptions | None = None) -> Author:
        """Like :meth:`calmlens.client.Authors.delete_avatar`, awaitable."""
        return await _run(lambda: self._sync.delete_avatar(author_id=author_id, options=options))

    async def update_profile(self, *, author_id: str, reply_emails: bool, options: RequestOptions | None = None) -> Author:
        """Like :meth:`calmlens.client.Authors.update_profile`, awaitable."""
        return await _run(lambda: self._sync.update_profile(author_id=author_id, reply_emails=reply_emails, options=options))

    async def end_sessions(self, *, author_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.Authors.end_sessions`, awaitable."""
        return await _run(lambda: self._sync.end_sessions(author_id=author_id, options=options))


class AsyncHashLists:
    """``client.hash_lists`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.HashLists`, awaitable."""

    def __init__(self, sync: _client.HashLists):
        self._sync = sync

    async def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> HashListPage:
        """Like :meth:`calmlens.client.HashLists.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, page_size=page_size, sort=sort, options=options))

    def iter(self, *, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[HashList]:
        """Like :meth:`calmlens.client.HashLists.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(page_size=page_size, sort=sort, options=options))

    async def retrieve(self, *, hash_list_id: str, options: RequestOptions | None = None) -> HashList:
        """Like :meth:`calmlens.client.HashLists.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(hash_list_id=hash_list_id, options=options))

    async def create(self, *, name: str, action: HashListAction, description: str | None = _UNSET, options: RequestOptions | None = None) -> HashList:
        """Like :meth:`calmlens.client.HashLists.create`, awaitable."""
        return await _run(lambda: self._sync.create(name=name, action=action, description=description, options=options))

    async def update(self, *, hash_list_id: str, name: str = _UNSET, description: str | None = _UNSET, action: HashListAction = _UNSET, options: RequestOptions | None = None) -> HashList:
        """Like :meth:`calmlens.client.HashLists.update`, awaitable."""
        return await _run(lambda: self._sync.update(hash_list_id=hash_list_id, name=name, description=description, action=action, options=options))

    async def delete(self, *, hash_list_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.HashLists.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(hash_list_id=hash_list_id, options=options))

    async def list_entries(self, *, hash_list_id: str, cursor: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> HashListEntryPage:
        """Like :meth:`calmlens.client.HashLists.list_entries`, awaitable."""
        return await _run(lambda: self._sync.list_entries(hash_list_id=hash_list_id, cursor=cursor, page_size=page_size, sort=sort, options=options))

    def iter_entries(self, *, hash_list_id: str, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[HashListEntry]:
        """Like :meth:`calmlens.client.HashLists.iter_entries`, for ``async for``."""
        return _aiter(lambda: self._sync.iter_entries(hash_list_id=hash_list_id, page_size=page_size, sort=sort, options=options))

    async def add_entry(self, *, hash_list_id: str, hash: str = _UNSET, quality: int | None = _UNSET, asset_id: str = _UNSET, label: str | None = _UNSET, options: RequestOptions | None = None) -> HashListEntry:
        """Like :meth:`calmlens.client.HashLists.add_entry`, awaitable."""
        return await _run(lambda: self._sync.add_entry(hash_list_id=hash_list_id, hash=hash, quality=quality, asset_id=asset_id, label=label, options=options))

    async def remove_entry(self, *, hash_list_id: str, entry_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.HashLists.remove_entry`, awaitable."""
        return await _run(lambda: self._sync.remove_entry(hash_list_id=hash_list_id, entry_id=entry_id, options=options))


class AsyncClientTokens:
    """``client.client_tokens`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.ClientTokens`."""

    def __init__(self, sync: _client.ClientTokens):
        self._sync = sync

    def sign(self, *, read: bool | SignClientTokenReadOptions = _UNSET,
             upload: SignClientTokenUploadOptions = _UNSET,
             author: SignClientTokenAuthorOptions = _UNSET,
             expires_in: int = _UNSET,
             skip_human_check: bool = _UNSET,
             update: bool = _UNSET,
             delete: bool = _UNSET,
             options: RequestOptions | None = None) -> SignedClientToken:
        """:meth:`calmlens.client.ClientTokens.sign`; it sends nothing, so it isn't awaited."""
        return self._sync.sign(read=read, upload=upload, author=author, expires_in=expires_in,
                               skip_human_check=skip_human_check, update=update, delete=delete,
                               options=options)


class AsyncProjects:
    """``client.projects`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Projects`, awaitable."""

    def __init__(self, sync: _client.Projects):
        self._sync = sync

    async def retrieve_settings(self, *, options: RequestOptions | None = None) -> ProjectSettingsResource:
        """Like :meth:`calmlens.client.Projects.retrieve_settings`, awaitable."""
        return await _run(lambda: self._sync.retrieve_settings(options=options))

    async def retrieve_usage(self, *, period: UsagePeriod = _UNSET, options: RequestOptions | None = None) -> ProjectUsage:
        """Like :meth:`calmlens.client.Projects.retrieve_usage`, awaitable."""
        return await _run(lambda: self._sync.retrieve_usage(period=period, options=options))

    async def replace_settings(self, *, settings: PublicProjectSettingsInput, revision: int = _UNSET, search_indexing_budget_units: float = _UNSET, options: RequestOptions | None = None) -> ProjectSettingsResource:
        """Like :meth:`calmlens.client.Projects.replace_settings`, awaitable."""
        return await _run(lambda: self._sync.replace_settings(settings=settings, revision=revision, search_indexing_budget_units=search_indexing_budget_units, options=options))

    async def update_settings(self, *, settings: PublicProjectSettingsPatch, revision: int = _UNSET, search_indexing_budget_units: float = _UNSET, options: RequestOptions | None = None) -> ProjectSettingsResource:
        """Like :meth:`calmlens.client.Projects.update_settings`, awaitable."""
        return await _run(lambda: self._sync.update_settings(settings=settings, revision=revision, search_indexing_budget_units=search_indexing_budget_units, options=options))


class AsyncDiscussions:
    """``client.discussions`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Discussions`, awaitable."""

    def __init__(self, sync: _client.Discussions):
        self._sync = sync

    async def import_posts(self, *, posts: List[DiscussionImportLineParams], classify: bool = _UNSET, update: bool = _UNSET, options: RequestOptions | None = None) -> DiscussionImportResult:
        """Like :meth:`calmlens.client.Discussions.import_posts`, awaitable."""
        return await _run(lambda: self._sync.import_posts(posts=posts, classify=classify, update=update, options=options))


class AsyncDomains:
    """``client.domains`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Domains`, awaitable."""

    def __init__(self, sync: _client.Domains):
        self._sync = sync

    async def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, options: RequestOptions | None = None) -> CustomDomainPage:
        """Like :meth:`calmlens.client.Domains.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, page_size=page_size, options=options))

    def iter(self, *, page_size: int = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[CustomDomain]:
        """Like :meth:`calmlens.client.Domains.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(page_size=page_size, options=options))

    async def create(self, *, hostname: str, cloudinary_paths: bool = _UNSET, shared_pages: bool = _UNSET, options: RequestOptions | None = None) -> CustomDomain:
        """Like :meth:`calmlens.client.Domains.create`, awaitable."""
        return await _run(lambda: self._sync.create(hostname=hostname, cloudinary_paths=cloudinary_paths, shared_pages=shared_pages, options=options))

    async def retrieve(self, *, domain_id: str, options: RequestOptions | None = None) -> CustomDomain:
        """Like :meth:`calmlens.client.Domains.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(domain_id=domain_id, options=options))

    async def update(self, *, domain_id: str, cloudinary_paths: bool = _UNSET, shared_pages: bool = _UNSET, options: RequestOptions | None = None) -> CustomDomain:
        """Like :meth:`calmlens.client.Domains.update`, awaitable."""
        return await _run(lambda: self._sync.update(domain_id=domain_id, cloudinary_paths=cloudinary_paths, shared_pages=shared_pages, options=options))

    async def delete(self, *, domain_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.Domains.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(domain_id=domain_id, options=options))


class AsyncSharedPages:
    """``client.shared_pages`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.SharedPages`, awaitable."""

    def __init__(self, sync: _client.SharedPages):
        self._sync = sync

    async def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, folder_id: str = _UNSET, options: RequestOptions | None = None) -> SharedPagePage:
        """Like :meth:`calmlens.client.SharedPages.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, page_size=page_size, folder_id=folder_id, options=options))

    def iter(self, *, page_size: int = _UNSET, folder_id: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[SharedPage]:
        """Like :meth:`calmlens.client.SharedPages.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(page_size=page_size, folder_id=folder_id, options=options))

    async def create(self, *, sections: List[SharedPageSectionParams] = _UNSET, collect: SharedPageCollectionParams = _UNSET, title: str = _UNSET, message: str = _UNSET, slug: str = _UNSET, cover_asset_id: str = _UNSET, allow_download: bool = _UNSET, max_downloads: int | None = _UNSET, notify_creator: bool = _UNSET, exclude_ai_safety_flagged: bool = _UNSET, allowed_emails: List[str] = _UNSET, allow_access_requests: bool = _UNSET, password: str = _UNSET, expires_at: int | None = _UNSET, options: RequestOptions | None = None) -> SharedPage:
        """Like :meth:`calmlens.client.SharedPages.create`, awaitable."""
        return await _run(lambda: self._sync.create(sections=sections, collect=collect, title=title, message=message, slug=slug, cover_asset_id=cover_asset_id, allow_download=allow_download, max_downloads=max_downloads, notify_creator=notify_creator, exclude_ai_safety_flagged=exclude_ai_safety_flagged, allowed_emails=allowed_emails, allow_access_requests=allow_access_requests, password=password, expires_at=expires_at, options=options))

    async def retrieve(self, *, shared_page_id: str, options: RequestOptions | None = None) -> SharedPage:
        """Like :meth:`calmlens.client.SharedPages.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(shared_page_id=shared_page_id, options=options))

    async def update(self, *, shared_page_id: str, sections: List[SharedPageSectionParams] = _UNSET, collect: SharedPageCollectionParams | None = _UNSET, title: str | None = _UNSET, message: str | None = _UNSET, slug: str | None = _UNSET, cover_asset_id: str | None = _UNSET, allow_download: bool = _UNSET, max_downloads: int | None = _UNSET, notify_creator: bool = _UNSET, exclude_ai_safety_flagged: bool = _UNSET, allowed_emails: List[str] | None = _UNSET, allow_access_requests: bool = _UNSET, password: str | None = _UNSET, expires_at: int | None = _UNSET, options: RequestOptions | None = None) -> SharedPage:
        """Like :meth:`calmlens.client.SharedPages.update`, awaitable."""
        return await _run(lambda: self._sync.update(shared_page_id=shared_page_id, sections=sections, collect=collect, title=title, message=message, slug=slug, cover_asset_id=cover_asset_id, allow_download=allow_download, max_downloads=max_downloads, notify_creator=notify_creator, exclude_ai_safety_flagged=exclude_ai_safety_flagged, allowed_emails=allowed_emails, allow_access_requests=allow_access_requests, password=password, expires_at=expires_at, options=options))

    async def delete(self, *, shared_page_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.SharedPages.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(shared_page_id=shared_page_id, options=options))


class AsyncThreads:
    """``client.threads`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Threads`, awaitable."""

    def __init__(self, sync: _client.Threads):
        self._sync = sync

    async def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, status: DiscussionThreadStatus = _UNSET, key: str = _UNSET, keys: List[str] = _UNSET, namespace: str = _UNSET, visibility: DiscussionThreadVisibility = _UNSET, member_id: str = _UNSET, options: RequestOptions | None = None) -> DiscussionThreadPage:
        """Like :meth:`calmlens.client.Threads.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, page_size=page_size, status=status, key=key, keys=keys, namespace=namespace, visibility=visibility, member_id=member_id, options=options))

    def iter(self, *, page_size: int = _UNSET, status: DiscussionThreadStatus = _UNSET, key: str = _UNSET, keys: List[str] = _UNSET, namespace: str = _UNSET, visibility: DiscussionThreadVisibility = _UNSET, member_id: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[DiscussionThread]:
        """Like :meth:`calmlens.client.Threads.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(page_size=page_size, status=status, key=key, keys=keys, namespace=namespace, visibility=visibility, member_id=member_id, options=options))

    async def create(self, *, key: str, namespace: str = _UNSET, visibility: DiscussionThreadVisibility = _UNSET, members: List[str] = _UNSET, title: str | None = _UNSET, url: str | None = _UNSET, premoderation: DiscussionPremoderation | None = _UNSET, options: RequestOptions | None = None) -> DiscussionThread:
        """Like :meth:`calmlens.client.Threads.create`, awaitable."""
        return await _run(lambda: self._sync.create(key=key, namespace=namespace, visibility=visibility, members=members, title=title, url=url, premoderation=premoderation, options=options))

    async def retrieve(self, *, thread_id: str, options: RequestOptions | None = None) -> DiscussionThread:
        """Like :meth:`calmlens.client.Threads.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(thread_id=thread_id, options=options))

    async def update(self, *, thread_id: str, status: DiscussionThreadStatus = _UNSET, premoderation: DiscussionPremoderation | None = _UNSET, title: str | None = _UNSET, url: str | None = _UNSET, revision: int = _UNSET, members: List[str] = _UNSET, options: RequestOptions | None = None) -> DiscussionThread:
        """Like :meth:`calmlens.client.Threads.update`, awaitable."""
        return await _run(lambda: self._sync.update(thread_id=thread_id, status=status, premoderation=premoderation, title=title, url=url, revision=revision, members=members, options=options))

    async def delete(self, *, thread_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.Threads.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(thread_id=thread_id, options=options))


class AsyncPosts:
    """``client.posts`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Posts`, awaitable."""

    def __init__(self, sync: _client.Posts):
        self._sync = sync

    async def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, thread_id: str = _UNSET, author_id: str = _UNSET, status: DiscussionPostStatus = _UNSET, options: RequestOptions | None = None) -> DiscussionPostPage:
        """Like :meth:`calmlens.client.Posts.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, page_size=page_size, thread_id=thread_id, author_id=author_id, status=status, options=options))

    def iter(self, *, page_size: int = _UNSET, thread_id: str = _UNSET, author_id: str = _UNSET, status: DiscussionPostStatus = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[DiscussionPost]:
        """Like :meth:`calmlens.client.Posts.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(page_size=page_size, thread_id=thread_id, author_id=author_id, status=status, options=options))

    async def retrieve(self, *, post_id: str, options: RequestOptions | None = None) -> DiscussionPost:
        """Like :meth:`calmlens.client.Posts.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(post_id=post_id, options=options))

    async def update(self, *, post_id: str, featured: bool = _UNSET, revision: int = _UNSET, options: RequestOptions | None = None) -> DiscussionPost:
        """Like :meth:`calmlens.client.Posts.update`, awaitable."""
        return await _run(lambda: self._sync.update(post_id=post_id, featured=featured, revision=revision, options=options))

    async def decide(self, *, post_id: str, decision: Literal["allowed", "limited", "age-restricted", "blocked"], note: str, categories: List[ModerationCategory] = _UNSET, reason: DecisionReason = _UNSET, options: RequestOptions | None = None) -> DiscussionPost:
        """Like :meth:`calmlens.client.Posts.decide`, awaitable."""
        return await _run(lambda: self._sync.decide(post_id=post_id, decision=decision, note=note, categories=categories, reason=reason, options=options))


class AsyncPolicies:
    """``client.policies`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Policies`, awaitable."""

    def __init__(self, sync: _client.Policies):
        self._sync = sync

    async def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> PolicyPage:
        """Like :meth:`calmlens.client.Policies.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, page_size=page_size, sort=sort, options=options))

    def iter(self, *, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[Policy]:
        """Like :meth:`calmlens.client.Policies.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(page_size=page_size, sort=sort, options=options))

    async def retrieve(self, *, policy_id: str, options: RequestOptions | None = None) -> Policy:
        """Like :meth:`calmlens.client.Policies.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(policy_id=policy_id, options=options))

    async def create(self, *, name: str = _UNSET, description: str = _UNSET, settings: PolicySettingsParams = _UNSET, preset_id: KnownPolicyPresetId = _UNSET, options: RequestOptions | None = None) -> Policy:
        """Like :meth:`calmlens.client.Policies.create`, awaitable."""
        return await _run(lambda: self._sync.create(name=name, description=description, settings=settings, preset_id=preset_id, options=options))

    async def update(self, *, policy_id: str, revision: int, name: str = _UNSET, description: str = _UNSET, settings: PolicySettingsPatch = _UNSET, options: RequestOptions | None = None) -> Policy:
        """Like :meth:`calmlens.client.Policies.update`, awaitable."""
        return await _run(lambda: self._sync.update(policy_id=policy_id, revision=revision, name=name, description=description, settings=settings, options=options))

    async def reset(self, *, policy_id: str, revision: int, preset_version: int, options: RequestOptions | None = None) -> Policy:
        """Like :meth:`calmlens.client.Policies.reset`, awaitable."""
        return await _run(lambda: self._sync.reset(policy_id=policy_id, revision=revision, preset_version=preset_version, options=options))

    async def upgrade(self, *, policy_id: str, revision: int, preset_version: int, options: RequestOptions | None = None) -> Policy:
        """Like :meth:`calmlens.client.Policies.upgrade`, awaitable."""
        return await _run(lambda: self._sync.upgrade(policy_id=policy_id, revision=revision, preset_version=preset_version, options=options))

    async def set_automatic_updates(self, *, policy_id: str, enabled: bool, revision: int, preset_version: int, options: RequestOptions | None = None) -> Policy:
        """Like :meth:`calmlens.client.Policies.set_automatic_updates`, awaitable."""
        return await _run(lambda: self._sync.set_automatic_updates(policy_id=policy_id, enabled=enabled, revision=revision, preset_version=preset_version, options=options))

    async def delete(self, *, policy_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.Policies.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(policy_id=policy_id, options=options))

    async def retrieve_assigned(self, *, options: RequestOptions | None = None) -> Policy:
        """Like :meth:`calmlens.client.Policies.retrieve_assigned`, awaitable."""
        return await _run(lambda: self._sync.retrieve_assigned(options=options))

    async def assign(self, *, policy_id: str, options: RequestOptions | None = None) -> Policy:
        """Like :meth:`calmlens.client.Policies.assign`, awaitable."""
        return await _run(lambda: self._sync.assign(policy_id=policy_id, options=options))


class AsyncLenses:
    """``client.lenses`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Lenses`, awaitable."""

    def __init__(self, sync: _client.Lenses):
        self._sync = sync

    async def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> LensPage:
        """Like :meth:`calmlens.client.Lenses.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, page_size=page_size, sort=sort, options=options))

    def iter(self, *, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[Lens]:
        """Like :meth:`calmlens.client.Lenses.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(page_size=page_size, sort=sort, options=options))

    async def create(self, *, identifier: str, name: str, type: LensType, description: str | None = _UNSET, active: bool = _UNSET, render_on_upload: bool = _UNSET, transform: ImageTransformOptions | None = _UNSET, options: RequestOptions | None = None) -> Lens:
        """Like :meth:`calmlens.client.Lenses.create`, awaitable."""
        return await _run(lambda: self._sync.create(identifier=identifier, name=name, type=type, description=description, active=active, render_on_upload=render_on_upload, transform=transform, options=options))

    async def retrieve(self, *, lens_id: str, options: RequestOptions | None = None) -> Lens:
        """Like :meth:`calmlens.client.Lenses.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(lens_id=lens_id, options=options))

    async def update(self, *, lens_id: str, name: str = _UNSET, description: str | None = _UNSET, type: LensType = _UNSET, active: bool = _UNSET, render_on_upload: bool = _UNSET, transform: ImageTransformOptions | None = _UNSET, options: RequestOptions | None = None) -> Lens:
        """Like :meth:`calmlens.client.Lenses.update`, awaitable."""
        return await _run(lambda: self._sync.update(lens_id=lens_id, name=name, description=description, type=type, active=active, render_on_upload=render_on_upload, transform=transform, options=options))

    async def ensure(self, *, lenses: List[LensDefinition], options: RequestOptions | None = None) -> List[Lens]:
        """Like :meth:`calmlens.client.Lenses.ensure`, awaitable."""
        return await _run(lambda: self._sync.ensure(lenses=lenses, options=options))

    async def delete(self, *, lens_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.Lenses.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(lens_id=lens_id, options=options))


class AsyncUploaders:
    """``client.uploaders`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Uploaders`, awaitable."""

    def __init__(self, sync: _client.Uploaders):
        self._sync = sync

    async def list(self, *, cursor: str = _UNSET, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> UploaderPage:
        """Like :meth:`calmlens.client.Uploaders.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, page_size=page_size, sort=sort, options=options))

    def iter(self, *, page_size: int = _UNSET, sort: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[Uploader]:
        """Like :meth:`calmlens.client.Uploaders.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(page_size=page_size, sort=sort, options=options))

    async def retrieve(self, *, uploader_id: str, options: RequestOptions | None = None) -> Uploader:
        """Like :meth:`calmlens.client.Uploaders.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(uploader_id=uploader_id, options=options))

    async def create(self, *, key: str, name: str, access: UploaderAccess = _UNSET, enabled: bool = _UNSET, allowed_content_types: List[str] | None = _UNSET, max_size_in_bytes: int | None = _UNSET, by_type: Mapping[str, UploaderTypeSettingsParams] | None = _UNSET, folder_id: str | None = _UNSET, policy_id: str | None = _UNSET, visibility: Visibility = _UNSET, processing_options: ProcessingParams | None = _UNSET, reveal_decision: bool = _UNSET, allow_overwrite: bool = _UNSET, daily_upload_limit: int | None = _UNSET, options: RequestOptions | None = None) -> Uploader:
        """Like :meth:`calmlens.client.Uploaders.create`, awaitable."""
        return await _run(lambda: self._sync.create(key=key, name=name, access=access, enabled=enabled, allowed_content_types=allowed_content_types, max_size_in_bytes=max_size_in_bytes, by_type=by_type, folder_id=folder_id, policy_id=policy_id, visibility=visibility, processing_options=processing_options, reveal_decision=reveal_decision, allow_overwrite=allow_overwrite, daily_upload_limit=daily_upload_limit, options=options))

    async def update(self, *, uploader_id: str, revision: int = _UNSET, name: str = _UNSET, access: UploaderAccess = _UNSET, enabled: bool = _UNSET, allowed_content_types: List[str] | None = _UNSET, max_size_in_bytes: int | None = _UNSET, by_type: Mapping[str, UploaderTypeSettingsParams] | None = _UNSET, folder_id: str | None = _UNSET, policy_id: str | None = _UNSET, visibility: Visibility = _UNSET, processing_options: ProcessingParams | None = _UNSET, reveal_decision: bool = _UNSET, allow_overwrite: bool = _UNSET, daily_upload_limit: int | None = _UNSET, options: RequestOptions | None = None) -> Uploader:
        """Like :meth:`calmlens.client.Uploaders.update`, awaitable."""
        return await _run(lambda: self._sync.update(uploader_id=uploader_id, revision=revision, name=name, access=access, enabled=enabled, allowed_content_types=allowed_content_types, max_size_in_bytes=max_size_in_bytes, by_type=by_type, folder_id=folder_id, policy_id=policy_id, visibility=visibility, processing_options=processing_options, reveal_decision=reveal_decision, allow_overwrite=allow_overwrite, daily_upload_limit=daily_upload_limit, options=options))

    async def ensure(self, *, uploaders: List[UploaderDefinition], options: RequestOptions | None = None) -> EnsureUploadersResponse:
        """Like :meth:`calmlens.client.Uploaders.ensure`, awaitable."""
        return await _run(lambda: self._sync.ensure(uploaders=uploaders, options=options))

    async def delete(self, *, uploader_id: str, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.Uploaders.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(uploader_id=uploader_id, options=options))


class AsyncMetadataFields:
    """``client.metadata_fields`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.MetadataFields`, awaitable."""

    def __init__(self, sync: _client.MetadataFields):
        self._sync = sync

    async def list(self, *, options: RequestOptions | None = None) -> MetadataFieldsResource:
        """Like :meth:`calmlens.client.MetadataFields.list`, awaitable."""
        return await _run(lambda: self._sync.list(options=options))

    async def retrieve(self, *, field_id: str, options: RequestOptions | None = None) -> MetadataField:
        """Like :meth:`calmlens.client.MetadataFields.retrieve`, awaitable."""
        return await _run(lambda: self._sync.retrieve(field_id=field_id, options=options))

    async def create(self, *, id: str, title: str, type: MetadataFieldType, description: str = _UNSET, allowed_values: List[str] = _UNSET, icon: MetadataFieldIcon = _UNSET, color: str = _UNSET, revision: int = _UNSET, options: RequestOptions | None = None) -> MetadataField:
        """Like :meth:`calmlens.client.MetadataFields.create`, awaitable."""
        return await _run(lambda: self._sync.create(id=id, title=title, type=type, description=description, allowed_values=allowed_values, icon=icon, color=color, revision=revision, options=options))

    async def update(self, *, field_id: str, revision: int = _UNSET, title: str = _UNSET, description: str | None = _UNSET, type: MetadataFieldType = _UNSET, allowed_values: List[str] = _UNSET, icon: MetadataFieldIcon = _UNSET, color: str = _UNSET, options: RequestOptions | None = None) -> MetadataField:
        """Like :meth:`calmlens.client.MetadataFields.update`, awaitable."""
        return await _run(lambda: self._sync.update(field_id=field_id, revision=revision, title=title, description=description, type=type, allowed_values=allowed_values, icon=icon, color=color, options=options))

    async def ensure(self, *, fields: List[MetadataFieldDefinition], revision: int = _UNSET, options: RequestOptions | None = None) -> MetadataFieldsResource:
        """Like :meth:`calmlens.client.MetadataFields.ensure`, awaitable."""
        return await _run(lambda: self._sync.ensure(fields=fields, revision=revision, options=options))

    async def delete(self, *, field_id: str, revision: int = _UNSET, options: RequestOptions | None = None) -> None:
        """Like :meth:`calmlens.client.MetadataFields.delete`, awaitable."""
        return await _run(lambda: self._sync.delete(field_id=field_id, revision=revision, options=options))


class AsyncText:
    """``client.text`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Text`, awaitable."""

    def __init__(self, sync: _client.Text):
        self._sync = sync

    async def classify(self, *, text: str = _UNSET, name: str = _UNSET, processing_options: ProcessingParams = _UNSET, visibility: Visibility = _UNSET, metadata: MetadataInput | None = _UNSET, tags: List[str] = _UNSET, alt_text: str | None = _UNSET, author_id: str = _UNSET, context: ModerationContextParams = _UNSET, external_id: str = _UNSET, external_url: str = _UNSET, folder_id: str | None = _UNSET, folder: UploadFolder | None = _UNSET, uploader_id: str = _UNSET, policy_id: str = _UNSET, overwrite: bool = _UNSET, return_existing: bool = _UNSET, parent_id: str | None = _UNSET, options: RequestOptions | None = None) -> Asset:
        """Like :meth:`calmlens.client.Text.classify`, awaitable."""
        return await _run(lambda: self._sync.classify(text=text, name=name, processing_options=processing_options, visibility=visibility, metadata=metadata, tags=tags, alt_text=alt_text, author_id=author_id, context=context, external_id=external_id, external_url=external_url, folder_id=folder_id, folder=folder, uploader_id=uploader_id, policy_id=policy_id, overwrite=overwrite, return_existing=return_existing, parent_id=parent_id, options=options))


class AsyncEvents:
    """``client.events`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.Events`, awaitable."""

    def __init__(self, sync: _client.Events):
        self._sync = sync

    async def list(self, *, cursor: str = _UNSET, since: int = _UNSET, page_size: int = _UNSET, types: List[KnownEventType] = _UNSET, asset_id: str = _UNSET, options: RequestOptions | None = None) -> EventsPage:
        """Like :meth:`calmlens.client.Events.list`, awaitable."""
        return await _run(lambda: self._sync.list(cursor=cursor, since=since, page_size=page_size, types=types, asset_id=asset_id, options=options))

    def iter_pages(self, *, cursor: str = _UNSET, since: int = _UNSET, page_size: int = _UNSET, types: List[KnownEventType] = _UNSET, asset_id: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[EventsPage]:
        """Like :meth:`calmlens.client.Events.iter_pages`, for ``async for``."""
        return _aiter(lambda: self._sync.iter_pages(cursor=cursor, since=since, page_size=page_size, types=types, asset_id=asset_id, options=options))

    def iter(self, *, cursor: str = _UNSET, since: int = _UNSET, page_size: int = _UNSET, types: List[KnownEventType] = _UNSET, asset_id: str = _UNSET, options: RequestOptions | None = None) -> AsyncIterator[Event]:
        """Like :meth:`calmlens.client.Events.iter`, for ``async for``."""
        return _aiter(lambda: self._sync.iter(cursor=cursor, since=since, page_size=page_size, types=types, asset_id=asset_id, options=options))

    async def retrieve_asset(self, event: Event | WebhookEventPayload | Mapping[str, Any], *, options: RequestOptions | None = None) -> Asset | None:
        """Like :meth:`calmlens.client.Events.retrieve_asset`, awaitable."""
        return await _run(lambda: self._sync.retrieve_asset(event, options=options))


class AsyncCDN:
    """``client.cdn`` of :class:`AsyncCalmLensServerClient`: :class:`calmlens.client.CDN`, awaitable."""

    def __init__(self, sync: _client.CDN):
        self._sync = sync

    def get_asset_url(self, *, project_id: str = _UNSET, asset_id: str = _UNSET, external_id: str = _UNSET, resource: CdnResource = _UNSET, lens: str = _UNSET, transform: CdnTransform = _UNSET, viewer_claims: ViewerClaims = _UNSET, options: RequestOptions | None = None) -> str:
        """:meth:`calmlens.client.CDN.get_asset_url`; it sends nothing, so it isn't awaited."""
        return self._sync.get_asset_url(project_id=project_id, asset_id=asset_id, external_id=external_id, resource=resource, lens=lens, transform=transform, viewer_claims=viewer_claims, options=options)

    def sign_asset_url(self, *, project_id: str = _UNSET, asset_id: str = _UNSET, external_id: str = _UNSET, expires_in: int = _UNSET, resource: CdnResource = _UNSET, lens: str = _UNSET, transform: CdnTransform = _UNSET, viewer_claims: ViewerClaims = _UNSET, options: RequestOptions | None = None) -> SignedAssetUrl:
        """:meth:`calmlens.client.CDN.sign_asset_url`; it sends nothing, so it isn't awaited."""
        return self._sync.sign_asset_url(project_id=project_id, asset_id=asset_id, external_id=external_id, expires_in=expires_in, resource=resource, lens=lens, transform=transform, viewer_claims=viewer_claims, options=options)

    def sign_transform_url(self, *, project_id: str = _UNSET, asset_id: str = _UNSET, external_id: str = _UNSET, resource: CdnResource = _UNSET, lens: str = _UNSET, transform: CdnTransform = _UNSET, viewer_claims: ViewerClaims = _UNSET, options: RequestOptions | None = None) -> str:
        """:meth:`calmlens.client.CDN.sign_transform_url`; it sends nothing, so it isn't awaited."""
        return self._sync.sign_transform_url(project_id=project_id, asset_id=asset_id, external_id=external_id, resource=resource, lens=lens, transform=transform, viewer_claims=viewer_claims, options=options)

    async def get_asset_info(self, url: str, *, viewer_claims: ViewerClaims = _UNSET, options: RequestOptions | None = None) -> AssetInfo:
        """Like :meth:`calmlens.client.CDN.get_asset_info`, awaitable."""
        return await _run(lambda: self._sync.get_asset_info(url, viewer_claims=viewer_claims, options=options))

    async def serve(self, *, project_id: str = _UNSET, asset_id: str = _UNSET, external_id: str = _UNSET, resource: CdnResource = _UNSET, lens: str = _UNSET, transform: CdnTransform = _UNSET, viewer_claims: ViewerClaims = _UNSET, init: ServeInit = _UNSET, options: RequestOptions | None = None) -> AsyncCDNResponse:
        """Like :meth:`calmlens.client.CDN.serve`, awaitable."""
        return AsyncCDNResponse(await _run(lambda: self._sync.serve(project_id=project_id, asset_id=asset_id, external_id=external_id, resource=resource, lens=lens, transform=transform, viewer_claims=viewer_claims, init=init, options=options)))


class AsyncCalmLensServerClient:
    """Asynchronous CalmLens API client, with the arguments of
    :class:`~calmlens.CalmLensServerClient`::

        async with AsyncCalmLensServerClient() as client:
            asset = await client.assets.retrieve(asset_id="asset_...")
            async for event in client.events.iter(cursor=cursor):
                ...
    """

    verify_webhook_signature = staticmethod(verify_webhook_signature)
    parse_webhook_event = staticmethod(parse_webhook_event)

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
        self._bind(CalmLensServerClient(
            api_key=api_key, project_id=project_id, base_url=base_url, cdn_base_url=cdn_base_url, timeout=timeout,
            upload_timeout=upload_timeout, connect_timeout=connect_timeout, max_retries=max_retries,
            max_response_bytes=max_response_bytes, part_size_bytes=part_size_bytes, transport=transport,
            app_info=app_info, logger=logger, on_attempt=on_attempt, default_headers=default_headers,
            ssl_context=ssl_context, proxy=proxy))

    @classmethod
    def from_client(cls, client: CalmLensServerClient) -> AsyncCalmLensServerClient:
        """An async client for an existing client (such as a
        :class:`~calmlens.testing.MockCalmLensServerClient`), sharing its connections and settings."""
        instance = cls.__new__(cls)
        instance._bind(client)
        return instance

    def _bind(self, sync: CalmLensServerClient) -> None:
        self._sync = sync
        self.assets, self.folders = AsyncAssets(sync.assets), AsyncFolders(sync.folders)
        self.hash_lists, self.client_tokens = AsyncHashLists(sync.hash_lists), AsyncClientTokens(sync.client_tokens)
        self.authors = AsyncAuthors(sync.authors)
        self.projects, self.discussions = AsyncProjects(sync.projects), AsyncDiscussions(sync.discussions)
        self.domains = AsyncDomains(sync.domains)
        self.shared_pages = AsyncSharedPages(sync.shared_pages)
        self.threads = AsyncThreads(sync.threads)
        self.posts = AsyncPosts(sync.posts)
        self.policies, self.lenses = AsyncPolicies(sync.policies), AsyncLenses(sync.lenses)
        self.uploaders = AsyncUploaders(sync.uploaders)
        self.metadata_fields = AsyncMetadataFields(sync.metadata_fields)
        self.text, self.events, self.cdn = AsyncText(sync.text), AsyncEvents(sync.events), AsyncCDN(sync.cdn)

    @property
    def sync_client(self) -> CalmLensServerClient:
        """The synchronous client this one runs."""
        return self._sync

    @property
    def project_id(self) -> str:
        return self._sync.project_id

    @property
    def base_url(self) -> str:
        return self._sync.base_url

    @property
    def cdn_base_url(self) -> str:
        return self._sync.cdn_base_url

    def __repr__(self) -> str:
        # Never include the API key.
        return f"{type(self).__name__}(project_id={self.project_id!r}, base_url={self.base_url!r})"

    def with_options(self, *, timeout: float | None = None, upload_timeout: float | None = None,
                     max_retries: int | None = None, max_response_bytes: int | None = None) -> AsyncCalmLensServerClient:
        """Like :meth:`calmlens.CalmLensServerClient.with_options`."""
        return AsyncCalmLensServerClient.from_client(self._sync.with_options(
            timeout=timeout, upload_timeout=upload_timeout, max_retries=max_retries,
            max_response_bytes=max_response_bytes))

    async def close(self) -> None:
        """Close the owned connection pool."""
        await _run(self._sync.close)

    async def __aenter__(self) -> AsyncCalmLensServerClient:
        return self

    async def __aexit__(self, *args: object) -> None:
        await self.close()

    async def request(self, method: str, path: str, *, query: Mapping[str, Any] | None = None, body: Any = None, headers: Mapping[str, str] | None = None, options: RequestOptions | None = None) -> Any:
        """Like :meth:`calmlens.client.CalmLensServerClient.request`, awaitable."""
        return await _run(lambda: self._sync.request(method, path, query=query, body=body, headers=headers, options=options))
