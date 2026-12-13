import asyncio
import os
import unittest
from typing import Any, Callable

from calmlens.testing import MockCalmLensServerClient
from synapse.api.room_versions import RoomVersions
from synapse.events import make_event_from_dict
from synapse.media._base import FileInfo
from synapse.module_api import NOT_SPAM
from synapse.module_api.errors import Codes
from synapse.module_api.errors import ConfigError as SynapseConfigError

from calmlens_synapse import CalmLensModule, parse_config

SERVER = "example.org"
PNG = b"\x89PNG\r\n\x1a\n" + b"forbidden pixels"


def moderate(input: Any) -> str:
    content = input.content.text or (input.content.bytes or b"").decode("latin-1")
    if "forbidden" in content:
        return "blocked"
    if "limit" in content:
        return "limited"
    return "allowed"


class FakeModuleApi:
    """The ModuleApi methods the module calls. Synapse runs ``defer_to_thread`` work on its
    thread pool; here it runs at once."""

    server_name = SERVER

    def __init__(self) -> None:
        self.callbacks: dict[str, Callable[..., Any]] = {}

    def register_spam_checker_callbacks(self, **callbacks: Callable[..., Any]) -> None:
        self.callbacks.update(callbacks)

    async def defer_to_thread(self, f: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
        return f(*args, **kwargs)


class FakeFileWrapper:
    def __init__(self, data: bytes) -> None:
        self.data = data

    async def write_chunks_to(self, callback: Callable[[bytes], object]) -> None:
        for start in range(0, len(self.data), 4):
            callback(self.data[start:start + 4])


def message(body: str, *, sender: str = f"@alice:{SERVER}", event_id_suffix: str = "1",
            relates_to: dict[str, Any] | None = None, extra: dict[str, Any] | None = None) -> Any:
    content: dict[str, Any] = {"msgtype": "m.text", "body": body, **(extra or {})}
    if relates_to:
        content["m.relates_to"] = relates_to
    return make_event_from_dict(
        {
            "type": "m.room.message",
            "room_id": f"!room:{SERVER}",
            "sender": sender,
            "content": content,
            "origin_server_ts": 1_800_000_000_000 + int(event_id_suffix),
            "auth_events": [],
            "prev_events": [],
            "depth": 1,
            "hashes": {"sha256": event_id_suffix},
            "signatures": {},
        },
        RoomVersions.V10,
    )


class ModuleTest(unittest.TestCase):
    def setUp(self) -> None:
        self.client = MockCalmLensServerClient(mock_options={"moderate": moderate})
        self.api = FakeModuleApi()

    def module(self, **config: Any) -> CalmLensModule:
        return CalmLensModule(
            parse_config({"api_key": "key", "project_id": "project", **config}), self.api, self.client)

    def check(self, event: Any) -> Any:
        return asyncio.run(self.api.callbacks["check_event_for_spam"](event))

    def text_requests(self) -> list[Any]:
        return [request.body for request in self.client.requests
                if request.method == "POST" and isinstance(request.body, dict) and "content" in request.body]

    def test_registers_both_callbacks(self) -> None:
        self.module()
        self.assertEqual(set(self.api.callbacks), {"check_event_for_spam", "check_media_file_for_spam"})

    def test_refuses_a_blocked_message_and_accepts_others(self) -> None:
        self.module()
        self.assertEqual(self.check(message("hello", event_id_suffix="1")), NOT_SPAM)
        refusal = self.check(message("forbidden words", event_id_suffix="2"))

        self.assertEqual(refusal[0], Codes.FORBIDDEN)
        self.assertEqual(refusal[1]["calmlens_decision"], "blocked")
        self.assertIn("calmlens_asset_id", refusal[1])

    def test_remove_decisions_decide_what_is_refused(self) -> None:
        self.module(remove_decisions=["limited"])
        self.assertEqual(self.check(message("forbidden", event_id_suffix="1")), NOT_SPAM)
        self.assertEqual(self.check(message("limit", event_id_suffix="2"))[0], Codes.FORBIDDEN)

    def test_sends_author_and_earlier_messages_of_the_same_thread(self) -> None:
        self.module(context_messages=2)
        root = message("root", event_id_suffix="1")
        self.check(root)
        self.check(message("in thread", event_id_suffix="2",
                           relates_to={"rel_type": "m.thread", "event_id": root.event_id}))
        self.check(message("main timeline", event_id_suffix="3"))
        self.check(message("thread reply", event_id_suffix="4",
                           relates_to={"rel_type": "m.thread", "event_id": root.event_id}))

        bodies = self.text_requests()
        self.assertEqual(bodies[0]["authorId"], f"@alice:{SERVER}")
        self.assertEqual(bodies[0]["externalId"], f"matrix:{root.event_id}")
        self.assertEqual(bodies[0]["processingOptions"], {"retainContent": True})
        self.assertNotIn("context", bodies[1])
        self.assertEqual(len(bodies[2]["context"]["items"]), 1)
        self.assertEqual(len(bodies[3]["context"]["items"]), 1)

    def test_checks_an_edit_by_its_new_text(self) -> None:
        self.module()
        edit = message("* fine", event_id_suffix="2", relates_to={"rel_type": "m.replace", "event_id": "$x"},
                       extra={"m.new_content": {"msgtype": "m.text", "body": "forbidden"}})
        self.assertEqual(self.check(edit)[0], Codes.FORBIDDEN)

    def test_leaves_other_servers_and_exempt_users_alone_unless_asked(self) -> None:
        self.module(exempt_users=[f"@mod:{SERVER}"])
        self.assertEqual(self.check(message("forbidden", sender="@eve:remote.test")), NOT_SPAM)
        self.assertEqual(self.check(message("forbidden", sender=f"@mod:{SERVER}")), NOT_SPAM)
        self.assertEqual(self.text_requests(), [])

        self.api = FakeModuleApi()
        self.module(moderate_federated=True)
        self.assertEqual(self.check(message("forbidden", sender="@eve:remote.test"))[0], Codes.FORBIDDEN)

    def test_failure_mode_decides_when_calmlens_fails(self) -> None:
        self.client.fail_requests("transport-error")
        self.module(failure_mode="open")
        self.assertEqual(self.check(message("hello", event_id_suffix="1")), NOT_SPAM)

        self.api = FakeModuleApi()
        self.module(failure_mode="closed")
        self.assertEqual(self.check(message("hello", event_id_suffix="2"))[0], Codes.FORBIDDEN)

    def test_refuses_a_blocked_image_when_it_is_stored(self) -> None:
        self.module()
        check = self.api.callbacks["check_media_file_for_spam"]

        refusal = asyncio.run(check(FakeFileWrapper(PNG), FileInfo(None, "media1")))
        self.assertEqual(refusal[0], Codes.FORBIDDEN)
        upload = next(request for request in self.client.requests if request.method == "POST")
        self.assertEqual(upload.body["file"], PNG)
        self.assertEqual(upload.body["options"]["externalId"], f"matrix:media:{SERVER}:media1")

    def test_skips_thumbnails_other_files_and_remote_media(self) -> None:
        self.module()
        check = self.api.callbacks["check_media_file_for_spam"]
        self.assertEqual(asyncio.run(check(FakeFileWrapper(b"%PDF forbidden"), FileInfo(None, "doc"))), NOT_SPAM)
        self.assertEqual(asyncio.run(check(FakeFileWrapper(PNG), FileInfo("remote.test", "r1"))), NOT_SPAM)
        self.assertEqual(self.client.requests, [])


class ConfigTest(unittest.TestCase):
    def test_reads_the_key_from_the_environment(self) -> None:
        os.environ["CALMLENS_API_KEY"] = "from-env"
        try:
            config = parse_config({"project_id": "p"})
        finally:
            del os.environ["CALMLENS_API_KEY"]
        self.assertEqual(config.api_key, "from-env")
        self.assertEqual(config.failure_mode, "open")

    def test_synapse_is_told_which_setting_is_wrong(self) -> None:
        with self.assertRaises(SynapseConfigError) as raised:
            CalmLensModule.parse_config({"api_key": "k", "project_id": "p", "failure_mode": "sometimes"})
        self.assertIn("failure_mode", str(raised.exception))


if __name__ == "__main__":
    unittest.main()
