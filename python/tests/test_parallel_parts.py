"""Uploads with checksums, and whose parts are sent several at once."""
import asyncio
import base64
import hashlib
import io
import json
import threading
import unittest
from urllib.parse import parse_qsl, urlsplit

import calmlens
from calmlens import CalmLensAPIError, CalmLensInvalidArgumentError, CalmLensServerClient, error_codes
from calmlens.testing import MockCalmLensServerClient
from test_client import ASSET, Response
from upload_form import read_upload_form

MIB = 1024 * 1024
PART = 5 * MIB


def checksum(data):
    return hashlib.sha256(data).hexdigest()


def file_of(size):
    return b"".join(number.to_bytes(4, "big") for number in range(-(-size // 4)))[:size]


class PartsAPI:
    """Answers one upload as the API does for ``parallelParts``: parts arrive in any order, and the one
    that makes the file whole completes it."""

    def __init__(self, count):
        self.count, self.parts, self.keys, self.sent, self.listed = count, {}, {}, [], 0
        #: The part answered with an error instead of being stored.
        self.refuse = None
        #: A barrier that parts 2 to 5 wait at, so none is answered until all four have been sent.
        self.together = None
        self.lock = threading.Lock()

    def asset(self):
        done = len(self.parts) == self.count
        return {**ASSET, "id": "a1", "upload": {"status": "completed" if done else "uploading",
                                                "partsReceived": None if done else len(self.parts),
                                                "expiresAt": None if done else 1}}

    def __call__(self, request, timeout):
        body = request.body.read() if hasattr(request.body, "read") else request.body
        url = urlsplit(request.url)
        query = dict(parse_qsl(url.query))
        if request.method == "GET" and url.path.endswith("/parts"):
            self.listed += 1
            return Response({"assetId": "a1", "parts": [
                {"partNumber": number, "sizeInBytes": len(part), "sha256": checksum(part)}
                for number, part in self.parts.items()]})
        if request.method == "GET" or request.get_header("Idempotency-Replay-Only") == "true":
            return Response(self.asset())
        number = int(query["partNumber"])
        if number == 1:
            body = read_upload_form(body, request.get_header("Content-type"))["bytes"]
            self.first = query
        elif self.together is not None and number <= 5:
            self.together.wait(10)
        if query["sha256"] != checksum(body):
            raise AssertionError(f"part {number} was sent with another checksum")
        if number == self.refuse:
            return Response({"code": error_codes.UPLOAD_CHECKSUM_MISMATCH}, 400)
        with self.lock:
            self.sent.append(number)
            self.parts[number], self.keys[number] = body, request.get_header("Idempotency-key")
            return Response(self.asset())

    def stored(self):
        return b"".join(part for _, part in sorted(self.parts.items()))


def client_of(api):
    return CalmLensServerClient(api_key="key", project_id="p", part_size_bytes=PART, transport=api)


class ParallelPartsTests(unittest.TestCase):
    def test_later_parts_are_sent_together_with_their_checksums(self):
        file = file_of(27 * MIB)
        for name in ("sync", "async"):
            with self.subTest(client=name):
                api = PartsAPI(6)
                api.together = threading.Barrier(4)
                content = {"data": io.BytesIO(file), "type": "video/mp4", "sha256": checksum(file)}
                client = client_of(api)
                if name == "sync":
                    asset = client.assets.create(name="v.mp4", content=content, options={"idempotency_key": "K"})
                else:
                    asset = asyncio.run(calmlens.AsyncCalmLensServerClient.from_client(client).assets.create(
                        name="v.mp4", content=content, options={"idempotency_key": "K"}))
                self.assertEqual(asset.upload.status, "completed")
                self.assertEqual(api.stored(), file)
                self.assertEqual(api.keys, {1: "K", **{n: f"K:part-{n}" for n in range(2, 7)}})
                self.assertEqual((api.first["parallelParts"], api.first["totalSha256"]), ("true", checksum(file)))

    def test_a_resumed_upload_lists_its_parts_and_sends_only_the_missing_ones(self):
        file, api = file_of(27 * MIB), PartsAPI(6)
        api.refuse = 3
        client = client_of(api)
        options = {"name": "v.mp4", "content": {"data": file, "type": "video/mp4"}, "options": {"idempotency_key": "K"}}
        with self.assertRaises(CalmLensAPIError) as raised:
            client.assets.create(**options)
        self.assertEqual((raised.exception.code, api.listed), (error_codes.UPLOAD_CHECKSUM_MISMATCH, 0))
        had = set(api.parts)
        api.refuse, api.sent = None, []
        self.assertEqual(client.assets.create(**options).upload.status, "completed")
        self.assertEqual((sorted(api.sent), api.listed), (sorted(set(range(1, 7)) - had), 1))
        self.assertEqual(api.stored(), file)

    def test_checksums_and_parallel_parts_on_uploads_sent_by_hand(self):
        calls = []

        def transport(request, timeout):
            calls.append(dict(parse_qsl(urlsplit(request.url).query)))
            return Response({**ASSET, "upload": {"status": "uploading", "expiresAt": 5}})
        client = CalmLensServerClient(api_key="key", project_id="p", transport=transport)
        asset = client.assets.create(name="a", part={"data": b"first", "type": "image/png", "sha256": "aa"},
                                     total_size_in_bytes=7, total_sha256="bb", parallel_parts=True)
        self.assertEqual(asset.upload.expires_at, 5)
        self.assertEqual({key: calls[0][key] for key in ("sha256", "totalSha256", "parallelParts")},
                         {"sha256": "aa", "totalSha256": "bb", "parallelParts": "true"})
        client.assets.upload_part(asset_id="a", part={"data": b"ab", "part_number": 2, "sha256": "cc"})
        client.assets.create(name="a", content={"data": b"whole", "type": "image/png", "sha256": "dd"})
        self.assertEqual([call["sha256"] for call in calls[1:]], ["cc", "dd"])
        refused = (
            lambda: client.assets.create(name="a", content={"data": b"x", "type": "image/png"}, parallel_parts=True),
            lambda: client.assets.create(name="a", content={"data": b"x", "type": "image/png"}, total_sha256="aa"),
            lambda: client.assets.create(name="a", content={"plain_text": "x", "sha256": "aa"}),
            lambda: client.assets.upload_part(asset_id="a", part={"plain_text": "x", "part_number": 2, "sha256": "aa"}),
        )
        for call in refused:
            with self.assertRaises(CalmLensInvalidArgumentError) as raised:
                call()
            self.assertEqual(raised.exception.code, error_codes.SDK_INVALID_ARGUMENT)
        self.assertEqual(len(calls), 3)


class MockPartsTests(unittest.TestCase):
    def setUp(self):
        self.client = MockCalmLensServerClient(part_size_bytes=PART)
        self.file = file_of(11 * MIB)

    def start(self, whole):
        first = self.file[:PART]
        return self.client.assets.create(
            name="v.mp4", part={"data": first, "type": "video/mp4", "sha256": checksum(first)},
            total_size_in_bytes=len(self.file), total_sha256=whole, parallel_parts=True)

    def send(self, asset, number, data, sha256=None):
        part = {"data": data, "part_number": number, **({"sha256": sha256} if sha256 else {})}
        return self.client.assets.upload_part(asset_id=asset.id, part=part)

    def refused(self, code, call):
        with self.assertRaises(CalmLensAPIError) as raised:
            call()
        self.assertEqual(raised.exception.code, code)

    def test_parts_of_a_parallel_upload_arrive_in_any_order(self):
        file, last = self.file, self.file[2 * PART:]
        asset = self.start(checksum(file))
        self.assertGreater(asset.upload.expires_at, asset.created_at)
        self.refused(error_codes.UPLOAD_CHECKSUM_MISMATCH, lambda: self.send(asset, 3, last, checksum(file)))
        third = self.send(asset, 3, last, checksum(last))
        self.assertEqual((third.upload.status, third.upload.parts_received), ("uploading", 2))
        other = b"x" * len(last)
        self.refused(error_codes.UPLOAD_PART_CONFLICT, lambda: self.send(asset, 3, other, checksum(other)))
        done = self.send(asset, 2, file[PART:2 * PART])
        self.assertEqual((done.upload.status, done.upload.expires_at, done.content.size_in_bytes),
                         ("completed", None, len(file)))

    def test_a_file_that_is_not_the_one_declared_is_removed(self):
        asset = self.start(checksum(b"another file"))
        self.send(asset, 2, self.file[PART:2 * PART])
        self.refused(error_codes.UPLOAD_CHECKSUM_MISMATCH, lambda: self.send(asset, 3, self.file[2 * PART:]))
        self.refused(error_codes.ASSET_NOT_FOUND, lambda: self.client.assets.retrieve(asset_id=asset.id))

    def test_large_content_is_sent_in_parts_and_resumed(self):
        self.client.fail_next_request("transport-error", operation="assets.uploadPart")
        options = {"name": "v.mp4", "content": {"data": self.file, "type": "video/mp4", "sha256": checksum(self.file)},
                   "options": {"idempotency_key": "K"}}
        with self.assertRaises(calmlens.CalmLensError):
            self.client.with_options(max_retries=0).assets.create(**options)
        asset = self.client.assets.create(**options)
        self.assertEqual((asset.upload.status, asset.content.size_in_bytes), ("completed", len(self.file)))
        self.assertEqual([item.id for item in self.client.assets.list().items], [asset.id])


class UploadTokenTests(unittest.TestCase):
    def sign(self, **upload):
        client = CalmLensServerClient(api_key="key", project_id="p", transport=PartsAPI(1))
        return client.client_tokens.sign(upload={"uploader_id": "uploader-1", "single_use": False, **upload})

    def test_an_upload_token_fixes_its_asset(self):
        token = self.sign(name="photo.jpg", visibility="private", processing_options={"retain_content": True},
                          max_size_in_bytes=1024, allowed_content_types=["image/jpeg", "image/png"],
                          metadata={"order_id": 7}, tags=["source"], policy_id="pol_1").token
        body = token.removeprefix("clct_").split(".")[0]
        claims = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        self.assertEqual(claims["u"], {
            "u": "uploader-1", "l": "photo.jpg", "v": "private", "o": {"retainContent": True}, "s": 1024,
            "c": "image/jpeg,image/png", "m": {"order_id": 7}, "g": ["source"], "y": "pol_1"})

    def test_an_upload_token_the_api_would_refuse_is_not_signed(self):
        for upload in ({"name": " "}, {"name": "x" * 1025}, {"visibility": "hidden"}, {"processing_options": []},
                       {"max_size_in_bytes": 0}, {"allowed_content_types": []},
                       {"allowed_content_types": ["not a type"]}, {"metadata": {"a": "x" * 8192}},
                       {"metadata": [{"key": "a", "value": 1}]}, {"tags": [""]}, {"tags": ["a"] * 101},
                       {"policy_id": " "}, {"policy_id": "p" * 65}):
            with self.subTest(upload=upload), self.assertRaises(CalmLensInvalidArgumentError) as raised:
                self.sign(**upload)
            self.assertEqual(raised.exception.code, error_codes.SDK_INVALID_ARGUMENT)

    def test_the_mock_moderates_an_upload_with_its_tokens_policy(self):
        mock = MockCalmLensServerClient()
        policy = mock.policies.create(preset_id="children-platform")
        uploader = mock.uploaders.ensure(uploaders=[{"key": "photos", "name": "Photos", "access": "token"}]).uploaders[0]

        def upload(policy_id):
            token = mock.client_tokens.sign(upload={"uploader_id": uploader.id, "policy_id": policy_id}).token
            return mock.receive_uploader_upload(uploader.id, b"png", name="photo.png", content_type="image/png", client_token=token)
        self.assertEqual(upload(policy.id).policy_id, policy.id)
        with self.assertRaises(CalmLensAPIError) as raised:
            upload("pol_" + "0" * 20)
        self.assertEqual(raised.exception.code, error_codes.POLICY_NOT_FOUND)
