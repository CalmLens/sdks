"""A Synapse module that checks messages and media with CalmLens before the homeserver accepts
them."""

from __future__ import annotations

import io
import logging
from collections import OrderedDict
from typing import Any, Callable, Literal, Mapping, Union

from calmlens import CalmLensServerClient, RequestOptions
from calmlens.errors import CalmLensError
from synapse.module_api import NOT_SPAM, EventBase, ModuleApi
from synapse.module_api.errors import Codes
from synapse.module_api.errors import ConfigError as SynapseConfigError

from .config import DECISIONS, Config, ConfigError, parse_config

logger = logging.getLogger(__name__)

#: What a spam-checker callback returns: accept, or refuse with an error code and extra fields.
Result = Union[Literal["NOT_SPAM"], Codes, "tuple[Codes, dict[str, Any]]"]

#: Message types whose ``body`` is something someone wrote.
TEXT_MSGTYPES = frozenset({"m.text", "m.notice", "m.emote"})
#: Media types CalmLens checks, by their first bytes.
_SIGNATURES: tuple[tuple[bytes, str], ...] = (
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"GIF87a", "image/gif"),
    (b"GIF89a", "image/gif"),
)
#: The most media the module reads into memory to check.
MAX_MEDIA_BYTES = 20 * 1024 * 1024


def media_type(head: bytes) -> str | None:
    """The image type of a file from its first bytes, or None for anything else."""
    for signature, mime in _SIGNATURES:
        if head.startswith(signature):
            return mime
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    return None


class ConversationMemory:
    """The latest accepted messages of each room or thread, as CalmLens asset IDs, oldest first."""

    def __init__(self, per_conversation: int, max_conversations: int = 10_000) -> None:
        self.per_conversation = per_conversation
        self.max_conversations = max_conversations
        self._conversations: OrderedDict[str, list[str]] = OrderedDict()

    def context(self, conversation: str) -> list[str]:
        return list(self._conversations.get(conversation, []))

    def remember(self, conversation: str, asset_id: str) -> None:
        if self.per_conversation == 0:
            return
        items = self._conversations.pop(conversation, [])
        if asset_id not in items:
            items = (items + [asset_id])[-self.per_conversation:]
        self._conversations[conversation] = items
        while len(self._conversations) > self.max_conversations:
            self._conversations.popitem(last=False)


class CalmLensModule:
    """Registers ``check_event_for_spam`` and ``check_media_file_for_spam`` with Synapse."""

    def __init__(self, config: Config, api: ModuleApi, client: Any = None) -> None:
        self._config = config
        self._api = api
        if client is not None:
            self._client = client
        elif config.base_url:
            self._client = CalmLensServerClient(
                api_key=config.api_key,
                project_id=config.project_id,
                base_url=config.base_url,
            )
        else:
            self._client = CalmLensServerClient(
                api_key=config.api_key,
                project_id=config.project_id,
            )
        self._memory = ConversationMemory(config.context_messages)
        api.register_spam_checker_callbacks(
            check_event_for_spam=self.check_event_for_spam,
            check_media_file_for_spam=self.check_media_file_for_spam,
        )

    @staticmethod
    def parse_config(config: Mapping[str, Any] | None) -> Config:
        try:
            return parse_config(config)
        except ConfigError as error:
            raise SynapseConfigError(str(error)) from error

    # ---- Synapse callbacks ---------------------------------------------------------------

    async def check_event_for_spam(self, event: EventBase) -> Result:
        """Checks a message's text before Synapse accepts it. Refusing a local user's message
        answers their client with 403; a refused event from another homeserver is soft-failed."""
        if event.type != "m.room.message" or not self._moderates(event.sender):
            return NOT_SPAM
        content: Mapping[str, Any] = event.content
        relation = content.get("m.relates_to") or {}
        # An edit carries its new text in m.new_content.
        if relation.get("rel_type") == "m.replace" and isinstance(content.get("m.new_content"), Mapping):
            content = content["m.new_content"]
        if content.get("msgtype") not in TEXT_MSGTYPES:
            return NOT_SPAM
        text = content.get("body")
        if not isinstance(text, str) or not text.strip():
            return NOT_SPAM

        thread = relation.get("event_id") if relation.get("rel_type") == "m.thread" else None
        conversation = f"{event.room_id}/{thread}" if thread else event.room_id
        context = self._memory.context(conversation)
        external_id = f"matrix:{event.event_id}"
        if context and self._config.context_messages > 0 and self._config.uploader_id:
            def call(request: RequestOptions) -> Any:
                return self._client.text.classify(
                    text=text,
                    author_id=event.sender,
                    external_id=external_id,
                    context={"items": [{"asset_id": asset_id} for asset_id in context]},
                    processing_options={"retain_content": True},
                    uploader_id=self._config.uploader_id,
                    options=request,
                )
        else:
            def call(request: RequestOptions) -> Any:
                kwargs: dict[str, Any] = {
                    "text": text,
                    "author_id": event.sender,
                    "external_id": external_id,
                }
                if context:
                    kwargs["context"] = {"items": [{"asset_id": asset_id} for asset_id in context]}
                if self._config.context_messages > 0:
                    kwargs["processing_options"] = {"retain_content": True}
                if self._config.uploader_id:
                    kwargs["uploader_id"] = self._config.uploader_id
                return self._client.text.classify(**kwargs, options=request)

        asset = await self._check(call, external_id)
        if asset is None:
            return self._failure(event.event_id)
        refusal = self._refusal(asset)
        if refusal is not None:
            return refusal
        self._memory.remember(conversation, asset.id)
        return NOT_SPAM

    async def check_media_file_for_spam(self, file_wrapper: Any, file_info: Any) -> Result:
        """Checks an image when Synapse stores it, before anyone can download it. Synapse doesn't
        say who uploaded a file, so media is checked without an author or context."""
        if not self._config.moderate_media or file_info.thumbnail or file_info.url_cache:
            return NOT_SPAM
        if file_info.server_name is not None and not self._config.moderate_federated:
            return NOT_SPAM
        buffer = io.BytesIO()
        await file_wrapper.write_chunks_to(buffer.write)
        data = buffer.getvalue()
        mime = media_type(data[:16])
        if mime is None or len(data) > MAX_MEDIA_BYTES:
            return NOT_SPAM
        server = file_info.server_name or self._api.server_name
        external_id = f"matrix:media:{server}:{file_info.file_id}"
        def call_media(request: RequestOptions) -> Any:
            if self._config.uploader_id:
                return self._client.assets.classify(
                    name=file_info.file_id,
                    content={"data": data, "type": mime},
                    external_id=external_id,
                    uploader_id=self._config.uploader_id,
                    options=request,
                )
            return self._client.assets.classify(
                name=file_info.file_id,
                content={"data": data, "type": mime},
                external_id=external_id,
                options=request,
            )

        asset = await self._check(call_media, external_id)
        if asset is None:
            return self._failure(file_info.file_id)
        return self._refusal(asset) or NOT_SPAM

    # ---- Checks ----------------------------------------------------------------------------

    def _moderates(self, sender: str) -> bool:
        if sender in self._config.exempt_users:
            return False
        local = sender.endswith(f":{self._api.server_name}")
        return local or self._config.moderate_federated

    async def _check(self, upload: Callable[[RequestOptions], Any], external_id: str) -> Any:
        """Runs an upload on Synapse's thread pool within the timeout. Returns the asset, or None
        when the check failed or ran out of time."""
        request: RequestOptions = {"deadline_ms": self._config.timeout_ms, "timeout": self._config.timeout_ms / 1000}

        def run() -> Any:
            try:
                return upload(request)
            except CalmLensError as error:
                # Checked before, such as an event Synapse saw twice: reuse its decision.
                if error.code != "asset/duplicate-external-id":
                    raise
                return self._client.assets.retrieve_by_external_id(external_id=external_id, options=request)

        try:
            return await self._api.defer_to_thread(run)
        except Exception:
            logger.warning("CalmLens couldn't check %s", external_id, exc_info=True)
            return None

    def _refusal(self, asset: Any) -> Result | None:
        moderation = asset.classification.moderation
        decision = moderation.decision
        author = getattr(asset, "author", None)
        details = {"calmlens_asset_id": asset.id, "calmlens_decision": decision}
        if author is not None and author.status in ("suspended", "banned"):
            return Codes.FORBIDDEN, {**details, "error": self._config.error_message}
        if decision is None:
            # Still being classified after the wait: the failure mode decides.
            return self._failure(asset.id)
        if decision in self._config.remove_decisions or decision not in DECISIONS:
            return Codes.FORBIDDEN, {**details, "error": self._config.error_message}
        return None

    def _failure(self, subject: str) -> Result:
        if self._config.failure_mode == "closed":
            logger.warning("Refusing %s: CalmLens couldn't check it", subject)
            return Codes.FORBIDDEN, {"error": self._config.error_message}
        return NOT_SPAM
