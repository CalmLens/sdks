import hashlib
import hmac
import http.client
import json
import threading
import unittest
from pathlib import Path
from urllib.parse import urlencode
from calmlens.client import TransportRequest

from calmlens import CalmLensAPIError, CalmLensError, CalmLensTimeoutError, CalmLensConnectionError, error_codes
from calmlens import Asset, AssetHistoryDecided, CalmLensBadRequestError, CalmLensInvalidArgumentError
from calmlens.testing import MOCK_API_KEY_ID, MockCalmLensServerClient, create_mock_api_key, default_moderate, mock_decision, sign_client_token
from calmlens.testing import generate_test_text_code, allowed_test_input_qualifiers
from wire import to_json

DOWNLOAD = create_mock_api_key([{"actions": ["assets:download"], "folder_id": None, "include_subfolders": True}])
#: A key that may share assets, as signed asset URLs need.
SHARE = create_mock_api_key([{"actions": ["assets:share"], "folder_id": None, "include_subfolders": True}])

_BOUNDARY = "test-boundary"


def _upload_form(options, mime_type, data):
    """An upload form as the API reads it: the ``options`` part, then the ``file`` part."""
    return (f'--{_BOUNDARY}\r\nContent-Disposition: form-data; name="options"\r\nContent-Type: application/json\r\n\r\n'
            f'{json.dumps(options)}\r\n--{_BOUNDARY}\r\nContent-Disposition: form-data; name="file"\r\n'
            f'Content-Type: {mime_type}\r\n\r\n').encode() + data + f"\r\n--{_BOUNDARY}--\r\n".encode()


class MockTests(unittest.TestCase):
    def test_filtered_versions(self):
        from calmlens import AssetFilter
        assets = self.client.assets
        first = assets.classify(name="one", external_id="post", content={"plain_text": "one", "type": "text/plain"})
        next_asset = assets.create_version(name="two", external_id="post", content={"plain_text": "two", "type": "text/plain"})
        self.assertNotEqual(first.id, next_asset.id)
        self.assertTrue(next_asset.is_processing)
        self.assertEqual(first.decision, "allowed")
        page = assets.list(filter=AssetFilter.decision.eq("allowed"))
        self.assertEqual([a.id for a in page.items], [first.id])
        with self.assertRaises(CalmLensTimeoutError):
            assets.wait_for_delivery(asset_id=first.id, resource="preview", timeout=0)


    def setUp(self):
        self.client = MockCalmLensServerClient(mock_options={"now": lambda: 123})

    def test_a_policy_keeps_review_on_a_categorys_action_and_on_its_rules(self):
        policy = self.client.policies.create(preset_id="general-community")
        categories = policy.settings.to_dict()["categorySettings"]
        categories["spam"].update(
            review=True, restrictions=[{"when": ["spam-promotion"], "action": "block", "review": True}])
        categories["profanity"]["review"] = True
        created = self.client.policies.create(name="Reviewed", settings={"category_settings": categories})
        spam = created.settings.category_settings.spam
        self.assertIs(spam.review, True)
        self.assertIs(spam.restrictions[0].review, True)
        self.assertIs(created.settings.category_settings.profanity.review, True)
        self.assertIsNone(created.settings.category_settings.violence.review)

    def test_a_pending_review_is_requested_when_the_decision_is_applied(self):
        clock = [1000]
        c = MockCalmLensServerClient(mock_options={"now": lambda: clock[0], "moderate": lambda m: "pending"})
        asset = c.assets.create(name="a.png", content={"data": b"png", "type": "image/png"})
        clock[0] = 2000
        decided = c.complete_processing(asset["id"], mock_decision("allowed").pending_review("sampled"))
        self.assertEqual(to_json(decided["classification"]["moderation"]["pendingReview"]),
                         {"requestedAt": 2000, "reason": "sampled", "uncertainCategories": []})

    def test_a_flag_takes_its_qualifiers_as_a_list_of_names_each_scored_one(self):
        decision = mock_decision("blocked").flag("violence", 0.9, ["violence-threat", "violence-attack"])
        qualifiers = decision.report()["raw"]["categories"]["violence"]["qualifiers"]
        self.assertEqual({name: value["someScore"] for name, value in qualifiers.items()},
                         {"violence-threat": 1.0, "violence-attack": 1.0})

    def test_a_flag_refuses_a_qualifier_of_another_name_with_the_same_details_as_a_test_input(self):
        # ``harassment.insult`` is a test input signal; the qualifier it declares is harassment-abuse.
        with self.assertRaises(CalmLensError) as raised:
            mock_decision("blocked").flag("harassment", 0.93, {"harassment-insult": 0.91})
        error = raised.exception
        self.assertEqual(error.code, "sdk/invalid-argument")
        self.assertEqual({key: error.details[key] for key in ("category", "qualifier", "reason")},
                         {"category": "harassment", "qualifier": "harassment-insult", "reason": "unknown-qualifier"})
        self.assertIn("harassment-abuse", error.details["allowed"])

    def test_a_flag_refuses_qualifiers_that_are_neither_scores_by_name_nor_a_list_of_names(self):
        for qualifiers in ("violence-threat", 1, {"violence-threat"}, ["violence-threat", 2], ["sexual-nudity"]):
            with self.subTest(qualifiers=qualifiers), self.assertRaises(CalmLensError) as raised:
                mock_decision("blocked").flag("violence", 0.9, qualifiers)
            self.assertEqual(raised.exception.code, error_codes.SDK_INVALID_ARGUMENT)

    def test_plain_text_without_a_type_is_stored_as_a_text_document(self):
        asset = self.client.assets.create(name="comment", content={"plain_text": "Hello"})
        self.assertEqual(asset["type"], "plaintext-document")

    def test_each_qualifier_mistake_in_a_test_input_has_its_own_reason(self):
        key = "01234567012345670123456701234567"
        cases = [("harassment", ["harassment-insult"], "unknown-qualifier", "harassment-insult"),
                 ("harassment", ["harassment-abuse", "hate-symbol"], "unknown-qualifier", "hate-symbol"),
                 ("sexual", ["sexual-text"], "input-type-qualifier", "sexual-text"),
                 ("harassment", ["sexual-text"], "input-type-qualifier", "sexual-text"),
                 ("harassment", ["harassment-threat", "harassment-threat"], "repeated-qualifier", "harassment-threat")]
        for category, qualifiers, reason, qualifier in cases:
            with self.subTest(qualifiers=qualifiers), self.assertRaises(CalmLensError) as raised:
                generate_test_text_code({"instances": [{"category": category, "qualifiers": qualifiers}]}, key)
            self.assertEqual((raised.exception.code, raised.exception.details["reason"],
                              raised.exception.details["qualifier"]),
                             (error_codes.SDK_INVALID_ARGUMENT, reason, qualifier))
        with self.assertRaises(CalmLensError) as raised:
            generate_test_text_code({"instances": [{"category": "harassment", "qualifiers": ["harassment-insult"]}]}, key)
        self.assertIn("harassment-abuse", raised.exception.details["allowed"])
        self.assertNotIn("sexual-text", allowed_test_input_qualifiers("sexual"))

    def test_each_page_of_an_iterator_gets_the_calls_deadline(self):
        c = MockCalmLensServerClient()
        for name in ("a.txt", "b.txt"):
            c.assets.create(name=name, content={"plainText": name, "type": "text/plain"})
        pages = c.assets.list(page_size=1, options={"deadline_ms": 1000}).auto_paging_iter()
        first = next(pages)
        # More time than the deadline passes before the next page, which has a deadline of its own.
        c._advance(5)
        self.assertEqual([first["name"], next(pages)["name"]], ["b.txt", "a.txt"])

    def test_a_calls_deadline_stops_its_retries(self):
        c = MockCalmLensServerClient(max_retries=10)
        c.fail_requests("timeout", operation="assets.list")
        with self.assertRaises(CalmLensTimeoutError):
            c.assets.list(options={"deadline_ms": 2000})
        # Retries wait 0.25-0.5, 0.5-1 and 1-2 seconds, so the 2-second deadline allows 2 to 4 of the
        # 11 attempts.
        self.assertIn(len(c.requests), (2, 3, 4))

    def test_a_first_part_declaring_more_than_its_preset_allows_is_refused(self):
        preset = self.client.uploaders.ensure(
            uploaders=[{"key": "tiny", "name": "Tiny", "maxSizeInBytes": 4}])["uploaders"][0]
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.assets.create(name="a.png", uploader_id=preset["id"], total_size_in_bytes=5,
                                      part={"data": b"png", "type": "image/png", "isFinal": False})
        self.assertEqual((raised.exception.code, raised.exception.status, raised.exception.details),
                         (error_codes.UPLOAD_TOO_LARGE, 413, {"limitBytes": 4, "source": "uploader"}))

    def test_signs_client_tokens_with_the_mock_key_without_a_request(self):
        signed = self.client.client_tokens.sign(upload={"uploader_id": "preset-1"})
        body, signature = signed["token"][len("clct_"):].split(".")
        secret = hashlib.sha256(self.client.api_key.encode()).hexdigest().encode()
        expected = hmac.new(secret, f"calmlens-client-token:v1:{body}".encode(), hashlib.sha256).hexdigest()
        self.assertEqual(signature, expected)

    def test_results_are_copies_of_the_stored_records(self):
        c = self.client
        a = c.assets.classify(name='text', content={'plain_text': 'hello', 'type': 'text/plain'})
        copied = a.to_dict()
        copied["classification"]["moderation"]["decision"] = "blocked"
        self.assertEqual(c.assets.retrieve(asset_id=a['id']).classification.moderation.decision, "allowed")
        listed = c.assets.list().items[0].to_dict()
        listed["name"] = "changed"
        self.assertEqual(c.database_storage.assets[a.id]["name"], "text")
        with self.assertRaises(AttributeError):
            setattr(a, "name", "changed")

    def test_stores_the_tags_an_upload_is_created_with_from_a_raw_upload_or_a_url(self):
        c = self.client
        uploaded = c.assets.create(name="photo.txt", content={"plainText": "hi", "type": "text/plain"},
                                   tags=["catalogue", "backpacks"])
        project = c.assets.create(name="project", url="https://example.com", tags=["landing"])
        self.assertEqual(uploaded["tags"], ["catalogue", "backpacks"])
        self.assertEqual(c.assets.retrieve(asset_id=project["id"])["tags"], ["landing"])

    def test_a_decision_through_the_api_records_the_api_key_and_no_personal_data(self):
        c = self.client
        asset = c.assets.classify(name="text", content={"plainText": "hello", "type": "text/plain"})
        blocked = c.assets.decide(asset_id=asset["id"], decision="blocked", note="  Spam  ",
                                  categories=["spam", "harassment"])
        moderated, decided = to_json(blocked.classification.moderation.history)
        self.assertEqual(moderated, {"type": "moderated", "at": 123, "decision": "allowed", "source": "policy",
                                     "categories": [], "actor": {"type": "automated", "id": None, "name": None}})
        self.assertEqual(decided, {"type": "decided", "at": 123, "decision": "blocked", "previousDecision": "allowed",
                                   "applied": True, "note": "Spam", "categories": ["spam", "harassment"],
                                   "reviewId": None, "appealId": None,
                                   "actor": {"type": "api-key", "id": MOCK_API_KEY_ID, "name": None}})
        self.assertIsInstance(blocked.classification.moderation.history[1], AssetHistoryDecided)
        event = c.events.list(since=0, types=["asset.blocked"]).items[0]
        self.assertEqual({fact["key"]: fact["value"] for fact in to_json(event["facts"])}["reviewer-categories"],
                         ["spam", "harassment"])
        # The reviewer's decision is in force, with its categories; the automated one stays as
        # moderation made it.
        moderation = blocked.classification.moderation
        self.assertEqual((moderation.decided_by, moderation.flagged_categories), ("reviewer", ["spam", "harassment"]))
        self.assertEqual(to_json(moderation["review"]), {
            "decision": "blocked", "categories": ["spam", "harassment"], "note": "Spam", "at": 123,
            "actor": {"type": "api-key", "id": MOCK_API_KEY_ID, "name": None}, "reviewId": None, "appealId": None})
        self.assertEqual((moderation.automated.decision, moderation.automated.flagged_categories), ("allowed", []))

    def test_processing_options_are_kept_for_features_but_not_returned(self):
        c = self.client
        asset = c.assets.classify(name="photo.png", content={"data": b"png", "type": "image/png"},
                                  processing_options={"features": {"personDetection": {"enabled": True}}})
        self.assertNotIn("processingOptions", asset)
        self.assertEqual(to_json(asset["classification"]["personDetection"]), {"status": "evaluated", "people": []})
        # Features it didn't turn on report nothing, apart from link detection, which is on by default.
        self.assertEqual((asset["classification"]["faceDetection"], asset["classification"]["ocr"]), (None, None))
        self.assertEqual(to_json(asset["classification"]["linkDetection"]), {"status": "evaluated", "qrCodes": [], "links": []})

    def test_hash_list_entries_come_from_assets_once_and_go_with_their_list(self):
        c = MockCalmLensServerClient()
        statuses = []
        serve = c.transport

        def recording(request, timeout):
            response = serve(request, timeout)
            statuses.append(response.status)
            return response
        c.transport = recording
        hashed = c.assets.classify(name="a.png", content={"data": b"png", "type": "image/png"})
        unhashed = c.assets.classify(name="b.txt", content={"data": b"text", "type": "text/plain"})
        c.database_storage.assets[hashed["id"]]["content"].update(perceptualHash="ab" * 32,
                                                                   perceptualHashQuality=87)
        hash_list = c.hash_lists.create(name="Removed", action="block")
        added = c.hash_lists.add_entry(hash_list_id=hash_list["id"], asset_id=hashed["id"], label="Report 1")
        self.assertEqual((statuses[-1], added["hash"], added["quality"], added["assetId"], added["label"]),
                         (201, "ab" * 32, 87, hashed["id"], "Report 1"))
        again = c.hash_lists.add_entry(hash_list_id=hash_list["id"], hash="AB" * 32)
        self.assertEqual((statuses[-1], again["id"]), (200, added["id"]))
        with self.assertRaises(CalmLensAPIError) as raised:
            c.hash_lists.add_entry(hash_list_id=hash_list["id"], asset_id=unhashed["id"])
        self.assertEqual((raised.exception.code, raised.exception.status), (error_codes.HASH_LIST_ASSET_NOT_HASHED, 409))

        second = c.hash_lists.add_entry(hash_list_id=hash_list["id"], hash="cd" * 32)
        first_page = c.hash_lists.list_entries(hash_list_id=hash_list["id"], page_size=1)
        last_page = c.hash_lists.list_entries(hash_list_id=hash_list["id"], page_size=1,
                                              cursor=first_page["nextCursor"])
        self.assertEqual(([e["id"] for e in first_page["items"]], first_page["hasMore"],
                          [e["id"] for e in last_page["items"]], last_page["hasMore"]),
                         ([second["id"]], True, [added["id"]], False))

        other = c.hash_lists.create(name="Other", action="flag")
        kept = c.hash_lists.add_entry(hash_list_id=other["id"], hash="ef" * 32)
        c.hash_lists.delete(hash_list_id=hash_list["id"])
        self.assertEqual(list(c.database_storage.hash_list_entries), [kept["id"]])
        with self.assertRaises(CalmLensAPIError) as raised:
            c.hash_lists.remove_entry(hash_list_id=other["id"], entry_id=added["id"])
        self.assertEqual(raised.exception.code, error_codes.HASH_LIST_ENTRY_NOT_FOUND)
        with self.assertRaises(CalmLensAPIError) as raised:
            c.hash_lists.remove_entry(hash_list_id=hash_list["id"], entry_id=added["id"])
        self.assertEqual(raised.exception.code, error_codes.HASH_LIST_NOT_FOUND)

    def test_a_declared_perceptual_hash_makes_a_copy_a_near_match_of_a_listed_image(self):
        def flip(value, bits):
            return format(int(value, 16) ^ (((1 << bits) - 1) << (256 - bits)), "064x")

        c = MockCalmLensServerClient()
        keep = {"retainContent": True}
        original = c.assets.classify(name="a.png", content={"data": b"original", "type": "image/png"},
                                     processing_options=keep)
        listed = original["content"]["perceptualHash"]
        block_list = c.hash_lists.create(name="Removed", action="block")
        entry = c.hash_lists.add_entry(hash_list_id=block_list["id"], asset_id=original["id"])

        def upload_copy():
            copy = c.assets.classify(name="b.png", content={"data": b"resized", "type": "image/png"},
                                     processing_options=keep)
            return copy, copy["classification"]["moderation"]

        c.set_perceptual_hash(b"resized", flip(listed, 12))
        copy, moderation = upload_copy()
        self.assertEqual((copy["content"]["perceptualHash"], moderation["decision"], moderation["automated"]["source"]),
                         (flip(listed, 12), "blocked", "hash-list"))
        self.assertEqual(to_json(moderation["raw"]["hashMatches"]),
                         [{"source": "hash-list", "hashListId": block_list["id"], "hashListEntryId": entry["id"],
                           "distance": 12, "action": "block"}])
        # A block list only flags a looser match, and ignores one more than 31 bits away.
        c.set_perceptual_hash("resized", flip(listed, 20))
        _, moderation = upload_copy()
        self.assertEqual((moderation["decision"], [(m["distance"], m["action"]) for m in moderation["raw"]["hashMatches"]]),
                         ("allowed", [(20, "flag")]))
        c.set_perceptual_hash(b"resized", flip(listed, 32))
        self.assertEqual(upload_copy()[1]["raw"]["hashMatches"], [])
        # A hash below quality 50 matches nothing.
        c.set_perceptual_hash(b"resized", listed, quality=40)
        copy, moderation = upload_copy()
        self.assertEqual((copy["content"]["perceptualHashQuality"], moderation["raw"]["hashMatches"]), (40, []))
        for hash_value, quality in (("abc", 100), ("0" * 64, 101)):
            with self.assertRaises(CalmLensError) as raised:
                c.set_perceptual_hash(b"resized", hash_value, quality)
            self.assertEqual(raised.exception.code, error_codes.SDK_INVALID_ARGUMENT)

    def test_previews_get_their_thumbhash_at_decision_and_media_renders_as_processing_makes_it(self):
        c = MockCalmLensServerClient()
        keep = {"retainContent": True}
        image = c.assets.create(name="a.png", content={"data": b"png", "type": "image/png"}, processing_options=keep)
        self.assertEqual(to_json((image["content"]["rendered"], image["content"]["preview"])),
                         ({"kind": "image", "format": "image/png", "width": None, "height": None},
                          {"width": None, "height": None, "thumbhash": None, "averageColor": None}))
        decided = c.complete_processing(image["id"])
        self.assertEqual((decided["content"]["preview"]["thumbhash"] is not None,
                          decided["content"]["preview"]["averageColor"]), (True, "#7f7f7f"))
        audio = c.assets.create(name="a.wav", content={"data": b"wav", "type": "audio/wav"}, processing_options=keep,
                                visibility="public")
        self.assertEqual((audio["content"]["rendered"], audio["content"]["preview"]), (None, None))
        audio = c.complete_processing(audio["id"])
        self.assertEqual((audio["content"]["rendered"]["format"], audio["content"]["rendered"]["peaks"],
                          audio["content"]["preview"]["width"], audio["content"]["preview"]["height"]),
                         ("audio/mp4", [], 1200, 300))
        with c.cdn.serve(asset_id=audio["id"], resource="rendered") as rendered:
            self.assertEqual((rendered.status, rendered.content_type, rendered.read()), (200, "audio/mp4", b"wav"))
        with c.cdn.serve(asset_id=audio["id"], resource="preview", transform={"width": 10}) as preview:
            self.assertEqual((preview.status, preview.content_type), (200, "image/png"))
        removed = c.assets.remove_content(asset_id=image["id"])
        self.assertEqual((removed["content"]["rendered"], removed["content"]["preview"], removed["content"]["metadata"]),
                         (None, None, None))

    def test_a_safety_hold_withholds_every_resource_and_the_timeline(self):
        c = MockCalmLensServerClient()
        asset = c.assets.classify(name="a.png", content={"data": b"png", "type": "image/png"},
                                  processing_options={"retainContent": True}, visibility="public")
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.list_timeline(asset_id=asset["id"], cursor="anything")
        self.assertEqual(raised.exception.code, error_codes.CURSOR_INVALID)
        c.database_storage.assets[asset["id"]]["content"]["safetyHold"] = {"placedAt": 1, "reason": "suspected-illegal-content"}
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.list_timeline(asset_id=asset["id"])
        self.assertEqual((raised.exception.code, raised.exception.details), (error_codes.ASSET_HELD, {"hold": "safety"}))
        for resource in ("original", "rendered", "preview", "hls", "captions", "embed", "placeholder"):
            with c.cdn.serve(asset_id=asset["id"], resource=resource) as response:
                self.assertEqual((resource, response.status, json.loads(response.read())["code"]),
                                 (resource, 403, "asset/not-available"))

    def test_the_mock_prepares_no_hls_stream_and_the_embed_page_takes_no_selector_and_shows_any_asset(self):
        c = MockCalmLensServerClient()
        keep = {"retainContent": True}
        video = c.assets.classify(name="clip.mp4", content={"data": b"mp4", "type": "video/mp4"},
                                  processing_options=keep, visibility="public")
        # Video is moderated in the background; once allowed, the CDN may deliver it.
        c.complete_processing(video["id"])
        self.assertIsNone(video["content"]["hls"])
        self.assertIsNone(video["content"]["captions"])
        base = f"{c.cdn_base_url}/assets/{c.project_id}"
        # The client builds only the master playlist's URL and refuses a selector on the embed page,
        # so these requests go straight to the mock's transport. The selector is refused before the
        # asset is looked up; the stream has neither a master nor a media playlist.
        cases = [(f"{base}/missing/embed/@thumbnail", 400, "transform/invalid"),
                 (f"{base}/{video['id']}/hls/index.m3u8", 404, "asset/no-rendered-version"),
                 (f"{base}/{video['id']}/hls/video-720p.m3u8", 404, "asset/no-rendered-version"),
                 # The mock transcribes nothing, so it has no captions; no route serves a path beneath them.
                 (f"{base}/{video['id']}/captions.vtt", 404, "asset/no-rendered-version"),
                 (f"{base}/{video['id']}/captions.vtt/@thumbnail", 404, "request/route-not-found")]
        for url, status, code in cases:
            with self.subTest(url=url), c.transport(TransportRequest("GET", url), 1) as response:
                self.assertEqual((response.status, json.loads(response.read())["code"]), (status, code))
        # Unlike the stream, the embed page serves every asset type that may be delivered.
        sheet = c.assets.classify(name="sheet.csv", content={"data": b"a,b", "type": "text/csv"},
                                  processing_options=keep, visibility="public")
        for asset in (video, sheet):
            with c.cdn.serve(asset_id=asset["id"], resource="embed", init={"method": "HEAD"}) as embed:
                self.assertEqual((embed.status, embed.content_type, embed.read()),
                                 (200, "text/html; charset=utf-8", b""))

    def test_a_signed_asset_url_is_signed_with_the_key_and_its_cdn_checks_it(self):
        clock = [1000]
        c = MockCalmLensServerClient(mock_options={"now": lambda: clock[0]}, api_key=SHARE)
        asset = c.assets.classify(name="a.png", content={"data": b"png", "type": "image/png"},
                                  processing_options={"retainContent": True}, visibility="private",
                                  external_id="post.42")
        requests = len(c.requests)
        signed = c.cdn.sign_asset_url(asset_id=asset["id"], expires_in=2, resource="original")
        # Signed locally, on the mock's clock, ending in the resource it was signed for.
        self.assertEqual(len(c.requests), requests)
        self.assertEqual(signed["expiresAt"], 3000)
        self.assertTrue(signed["url"].startswith(f"{c.cdn_base_url}/assets/{c.project_id}/sig_"))
        self.assertTrue(signed["url"].endswith("/original"))
        with c.fetch_cdn(signed["url"]) as response:
            self.assertEqual((response.status, response.read()), (200, b"png"))
        by_external_id = c.cdn.sign_asset_url(external_id="post.42", expires_in=2)
        with c.fetch_cdn(by_external_id["url"].removesuffix("/rendered") + "/info") as response:
            self.assertEqual(response.status, 200)
        # Only a URL signed for the original serves it.
        rendered = c.cdn.sign_asset_url(asset_id=asset["id"], expires_in=2, resource="rendered")
        with c.fetch_cdn(rendered["url"].removesuffix("/rendered") + "/original") as response:
            self.assertEqual(json.loads(response.read())["code"], error_codes.SIGNED_URL_NOT_GRANTED)
        # Another key's grant, and a changed grant, are refused.
        other = MockCalmLensServerClient(mock_options={"now": lambda: clock[0]}, project_id=c.project_id,
                                         api_key=c.api_key + "x")
        foreign = other.cdn.sign_asset_url(asset_id=asset["id"], expires_in=2)["url"]
        token = signed["url"].split("/")[-2]
        tampered = signed["url"].replace(token, token[:-2] + ("AA" if token[-2:] != "AA" else "BB"))
        for url in (foreign, tampered):
            with c.fetch_cdn(url) as response:
                self.assertEqual((response.status, json.loads(response.read())["code"]),
                                 (403, error_codes.SIGNED_URL_INVALID))
        clock[0] = 3000
        with c.fetch_cdn(signed["url"]) as response:
            self.assertEqual((response.status, json.loads(response.read())["code"]),
                             (403, error_codes.SIGNED_URL_EXPIRED))
        with self.assertRaises(CalmLensAPIError) as raised:
            c.cdn.get_asset_info(signed['url'])
        self.assertEqual((raised.exception.code, raised.exception.status), (error_codes.SIGNED_URL_EXPIRED, 403))

    def test_a_signed_transform_url_locks_transform_options_while_allowing_format_dpr_and_info(self):
        c = MockCalmLensServerClient(api_key=SHARE)
        asset = c.assets.classify(name="a.png", content={"data": b"png", "type": "image/png"},
                                  processing_options={"retainContent": True}, visibility="private")
        signed = c.cdn.sign_asset_url(
            asset_id=asset["id"],
            transform="width=640,overlays.0.text=Sample,format=avif",
        )
        base = signed["url"].split("/rendered/", 1)[0]
        with c.fetch_cdn(signed["url"]) as response:
            self.assertEqual((response.status, response.read()), (200, b"png"))
        with c.fetch_cdn(signed["url"].replace("format=avif", "format=webp,dpr=2")) as response:
            self.assertEqual((response.status, response.read()), (200, b"png"))
        with c.fetch_cdn(f"{base}/info") as response:
            self.assertEqual(response.status, 200)
        for blocked in (
            f"{base}/rendered/width=640",
            f"{base}/rendered",
            f"{base}/rendered/@sm",
            f"{base}/original",
            f"{base}/preview/width=640,overlays.0.text=Sample,format=avif",
        ):
            with self.subTest(blocked=blocked), c.fetch_cdn(blocked) as response:
                self.assertEqual((response.status, json.loads(response.read())["code"]),
                                 (403, error_codes.SIGNED_URL_NOT_GRANTED))

    def test_a_signed_grant_outliving_a_day_is_refused_with_the_longest_lifetime(self):
        clock = [1000]
        c = MockCalmLensServerClient(mock_options={"now": lambda: clock[0]})
        asset = c.assets.classify(name="a.png", content={"data": b"png", "type": "image/png"},
                                  processing_options={"retainContent": True}, visibility="private")
        # Signed by a clock running two minutes ahead of the CDN's, past the skew it allows, and
        # signed for two days.
        clock[0] = 121_000
        ahead = c.cdn.sign_asset_url(asset_id=asset["id"], expires_in=86400)["url"]
        clock[0] = 1000
        for url in (ahead, c.cdn.sign_asset_url(asset_id=asset["id"], expires_in=2 * 86400)["url"]):
            with c.fetch_cdn(url) as response:
                body = json.loads(response.read())
                self.assertEqual((response.status, body["code"], body["details"]),
                                 (403, error_codes.SIGNED_URL_INVALID, {"maxExpiresInSeconds": 86400}))

    def test_the_cdn_refuses_unknown_resources_and_viewer_regions_that_are_not_countries(self):
        c = MockCalmLensServerClient(api_key=DOWNLOAD)
        asset = c.assets.classify(name="a.png", content={"data": b"png", "type": "image/png"},
                                  processing_options={"retainContent": True}, visibility="public")
        with c.cdn.serve(asset_id=asset["id"], resource="content") as response:
            self.assertEqual((response.status, json.loads(response.read())["code"]),
                             (404, error_codes.REQUEST_ROUTE_NOT_FOUND))
        for claims in ({"region": "XX"}, {"region": "EU"}):
            with self.subTest(claims=claims), c.cdn.serve(asset_id=asset["id"], resource="original",
                                                          viewer_claims=claims) as response:
                self.assertEqual((response.status, json.loads(response.read())["code"]),
                                 (400, error_codes.VIEWER_CLAIMS_INVALID))
        with c.cdn.serve(asset_id=asset["id"], resource="original", viewer_claims={"region": "DE"}) as response:
            self.assertEqual((response.status, response.read()), (200, b"png"))

    def test_uploads_the_api_refuses_are_refused_before_anything_is_stored(self):
        # Parts as large as the client allows, so content up to 64 MiB goes in one request.
        c = MockCalmLensServerClient(part_size_bytes=64 * 1024 * 1024)
        text = {"plainText": "x", "type": "text/plain"}
        cases = [
            (lambda: c.assets.classify(name="a.png", content={"data": b"\0" * (10 * 1024 * 1024 + 1), "type": "image/png"}),
             error_codes.UPLOAD_TOO_LARGE, {"limitBytes": 10 * 1024 * 1024, "source": "plan"}),
            (lambda: c.assets.classify(name="a.mp4", content={"data": b"\0" * (50 * 1024 * 1024 + 1), "type": "video/mp4"}),
             error_codes.UPLOAD_TOO_LARGE, {"limitBytes": 50 * 1024 * 1024, "source": "plan"}),
            (lambda: c.assets.create(name="a.txt", part={**text, "partNumber": 2, "isFinal": True}),
             error_codes.UPLOAD_USE_UPLOAD_PART, {}),
            (lambda: c.assets.create(name="a.txt", part={**text, "isFinal": False}), error_codes.UPLOAD_PAYLOAD_INVALID, {}),
            (lambda: c.assets.create(name="a.txt", part={**text, "isFinal": True, "sizeInBytes": 2}),
             error_codes.UPLOAD_PAYLOAD_INVALID, {}),
            (lambda: c.assets.classify(name="a.txt", content={"plainText": " \n", "type": "text/plain"}),
             error_codes.VALIDATION_INVALID_REQUEST, {"issues": [{
                 "path": "content.plainText", "message": "Must contain text other than whitespace",
                 "code": "validation/invalid-format"}]}),
            (lambda: c.assets.classify(content=text), error_codes.VALIDATION_INVALID_REQUEST, {"issues": [{
                "path": "name", "message": "Invalid input: expected string, received undefined",
                "code": "validation/invalid-type"}]}),
        ]
        for index, (send, code, details) in enumerate(cases):
            with self.subTest(index):
                with self.assertRaises(CalmLensAPIError) as raised:
                    send()
                self.assertEqual((raised.exception.code, raised.exception.details), (code, details))
        self.assertEqual((c.database_storage.assets, c.image_storage.content), ({}, {}))

    def test_a_held_asset_is_unavailable_at_its_signed_url(self):
        c = MockCalmLensServerClient(api_key=SHARE)
        asset = c.assets.classify(name="a.png", content={"data": b"png", "type": "image/png"},
                                  processing_options={"retainContent": True}, visibility="public")
        c.database_storage.assets[asset["id"]]["content"]["safetyHold"] = {"placedAt": 1, "reason": "suspected-illegal-content"}
        signed = c.cdn.sign_asset_url(asset_id=asset["id"])
        self.assertEqual(c.cdn.get_asset_info(signed["url"])["availability"], "unavailable")

    def test_unknown_mock_options_and_a_moderate_that_is_not_a_function_are_configuration_errors(self):
        for options in ({"moderate": "blocked"}, {"queued_outcome": "pending"}):
            with self.assertRaises(CalmLensError) as raised:
                MockCalmLensServerClient(mock_options=options)
            self.assertEqual(raised.exception.code, error_codes.SDK_INVALID_CONFIG)

    def test_a_moderate_answer_that_is_not_a_decision_fails_the_upload_and_stores_nothing(self):
        c = MockCalmLensServerClient(mock_options={"moderate": lambda moderation: "maybe"})
        with self.assertRaises(CalmLensError) as raised:
            c.assets.classify(name="a.txt", content={"plainText": "x", "type": "text/plain"})
        self.assertEqual(raised.exception.code, error_codes.SDK_INVALID_ARGUMENT)
        self.assertEqual((c.database_storage.assets, c.database_storage.events), ({}, []))

    def test_fail_next_request_refuses_fractional_retry_after_and_details_for_an_exception(self):
        for failure, options in (("asset/not-found", {"retry_after": 1.5}),
                                 (ConnectionResetError(), {"details": {"reason": "reset"}}),
                                 (ConnectionResetError(), {"retry_after": 1})):
            with self.assertRaises(CalmLensError) as raised:
                self.client.fail_next_request(failure, **options)
            self.assertEqual(raised.exception.code, error_codes.SDK_INVALID_ARGUMENT)
        # Nothing was queued, so the next request reaches the API.
        self.assertEqual(self.client.events.list()["items"], [])

    def test_events_name_who_caused_them(self):
        c = self.client
        cursor = c.events.list()["nextCursor"]
        asset = c.assets.classify(name="a.txt", content={"plainText": "hi", "type": "text/plain"})
        c.decide(asset["id"], "blocked")
        c.assets.decide(asset_id=asset["id"], decision="allowed", note="Fine")
        c.enqueue_event("api-key.created")
        c.enqueue_event("project.member-joined", actor={"type": "user", "id": "user-1"})
        actors = [(event["type"], event["actor"]) for event in c.events.iter(cursor=cursor)]
        self.assertEqual(to_json(actors), [
            ("asset.uploaded", {"type": "api-key", "id": MOCK_API_KEY_ID}),
            ("asset.classified", {"type": "automated", "id": None}),
            ("asset.allowed", {"type": "automated", "id": None}),
            ("asset.blocked", {"type": "user", "id": None}),
            ("asset.allowed", {"type": "api-key", "id": MOCK_API_KEY_ID}),
            ("api-key.created", {"type": "api-key", "id": MOCK_API_KEY_ID}),
            ("project.member-joined", {"type": "user", "id": "user-1"})])

    def test_every_asset_it_returns_has_the_sequence_of_its_latest_event(self):
        moderated = []

        def moderate(moderation):
            moderated.append(moderation.asset["sequence"])
            return "pending"

        c = MockCalmLensServerClient(mock_options={"moderate": moderate})
        start = c.events.list()["nextCursor"]

        def latest():
            return list(c.events.iter(cursor=start))[-1]

        # asset.uploaded only: processing hasn't settled. moderate saw the asset before its first event.
        uploaded = c.assets.create(name="photo.png", content={"data": b"png", "type": "image/png"})
        self.assertEqual((uploaded.sequence, moderated), (1, [0]))
        # asset.classified and asset.allowed follow.
        processed = c.complete_processing(uploaded.id, "allowed")
        self.assertEqual((latest()["resource"]["sequence"], processed.sequence), (3, 3))
        decided = c.decide(uploaded.id, "blocked")
        self.assertEqual((latest()["type"], latest()["resource"]["sequence"], decided.sequence),
                         ("asset.blocked", 4, 4))
        self.assertEqual(c.assets.retrieve(asset_id=uploaded.id).sequence, 4)
        self.assertEqual([asset.sequence for asset in c.assets.list().items], [4])
        self.assertEqual([match.asset.sequence for match in c.assets.search(query="photo").items], [4])
        # A decision through the API answers with the sequence of the event it recorded.
        self.assertEqual(c.assets.decide(asset_id=uploaded.id, decision="allowed", note="Fine").sequence, 5)
        self.assertNotIn("sequence", c.database_storage.assets[uploaded.id])

        # An enqueued event changes no stored state but still takes the asset's next number.
        queued = c.enqueue_event("asset.review-requested", asset_id=uploaded.id)
        c.clear_requests()
        retrieved = c.events.retrieve_asset(queued)
        self.assertEqual((retrieved.id, retrieved.sequence, queued.resource.to_dict()), (uploaded.id, 6, {"kind": "asset", "id": uploaded.id, "externalId": None, "sequence": 6}))
        self.assertEqual([request.path for request in c.requests], [f"/assets/{uploaded.id}"])
        # A webhook delivery's JSON works as well as a listed event.
        self.assertEqual(c.events.retrieve_asset(queued.to_dict()).id, uploaded.id)
        # It sends assets.retrieve's request, so a failure aimed at the helper reaches it.
        c.fail_next_request(error_codes.UPLOAD_RATE_LIMIT_REACHED, operation="events.retrieveAsset")
        with self.assertRaises(CalmLensAPIError) as raised:
            c.events.retrieve_asset(queued)
        self.assertEqual(raised.exception.code, error_codes.UPLOAD_RATE_LIMIT_REACHED)

    def test_events_retrieve_asset_returns_none_for_an_event_not_about_an_asset_and_sends_nothing(self):
        c = self.client
        event = c.enqueue_event("api-key.created")
        self.assertIsNone(event.resource)
        c.clear_requests()
        self.assertIsNone(c.events.retrieve_asset(event))
        # An event about another kind of resource isn't about an asset either.
        member_event = {**event.to_dict(), "resource": {"kind": "member", "id": "mem_1", "sequence": 1}}
        self.assertIsNone(c.events.retrieve_asset(member_event))
        self.assertEqual(c.requests, [])

    def test_a_replys_context_keeps_the_latest_posts_whose_text_fits(self):
        def post(text: str) -> str:
            return self.client.text.classify(text=text, processing_options={"retain_content": True}).id
        # The newest four posts' text fills 8,000 characters, so the oldest is left out.
        ids = [post("first"), post("🌍" * 2_000), post("x" * 2_000), post("y" * 2_000), post("z" * 2_000)]
        reply = self.client.assets.create(name="reply.png", content={"base64": "aGVsbG8=", "type": "image/png"},
                                          context={"items": [{"asset_id": i} for i in ids]},
                                          processing_options={"retain_content": True})
        self.assertEqual([item.asset_id for item in reply.context.items], ids[1:])
        self.assertNotIn("missingItems", reply.context)
        # At most the latest 10 posts are used.
        short = [post(f"post {n}") for n in range(12)]
        reply = self.client.text.classify(text="reply", context={"items": [{"asset_id": i} for i in short]})
        self.assertEqual([item.asset_id for item in reply.context.items], short[2:])

    def test_a_replys_context_lists_missing_posts_and_refuses_unretained_ones(self):
        kept = self.client.text.classify(text="kept", processing_options={"retain_content": True}).id
        gone = self.client.text.classify(text="gone", processing_options={"retain_content": True}).id
        self.client.assets.delete(asset_id=gone, permanent=True)
        unknown = "asset_" + "0" * 20
        reply = self.client.text.classify(text="reply", context={"items": [{"asset_id": i} for i in (gone, kept, unknown)]})
        self.assertEqual(to_json(reply.context), {"items": [{"assetId": kept}],
                                                  "missingItems": [{"assetId": gone}, {"assetId": unknown}]})
        unretained = self.client.text.classify(text="not kept", processing_options={"retain_content": False}).id
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.text.classify(text="reply", context={"items": [{"asset_id": unretained}]})
        self.assertEqual((raised.exception.code, raised.exception.details),
                         (error_codes.CONTEXT_CONTENT_NOT_RETAINED, {"assetId": unretained}))

    def test_a_text_asset_is_named_after_its_external_id(self):
        self.assertEqual(self.client.text.classify(text="hi", external_id="post-7").name, "post-7")
        self.assertEqual(self.client.text.classify(text="hi").name, "text")
        self.assertEqual(self.client.text.classify(text="hi", external_id="post-8", name="n").name, "n")

    def test_every_report_joins_the_history_and_a_matching_decision_settles_the_review(self):
        c = self.client
        asset = c.assets.classify(name="text", content={"plainText": "hello", "type": "text/plain"})
        first = c.assets.request_review(asset_id=asset["id"], note="Rude", reporter_id=" member-1 ")
        second = c.assets.request_review(asset_id=asset["id"], note="Again")
        self.assertEqual((first.last_response.status, second.last_response.status, second.id, second.note),
                         (201, 200, first.id, "Again"))
        settled = c.assets.decide(asset_id=asset["id"], decision="allowed", note="Fine", categories=["harassment"])
        history = to_json(settled.classification.moderation.history)
        self.assertEqual([(e["type"], e.get("reporterId"), e.get("note")) for e in history],
                         [("moderated", None, None), ("reported", "member-1", "Rude"), ("review-requested", None, None),
                          ("reported", None, "Again"), ("decided", None, "Fine")])
        # The same status is recorded without changing it, settling the review, and allowing keeps no categories.
        self.assertEqual({k: history[-1][k] for k in ("applied", "previousDecision", "categories", "reviewId")},
                         {"applied": False, "previousDecision": "allowed", "categories": [], "reviewId": first.id})
        self.assertIsNone(settled.classification.moderation.pending_review)
        events = [e["type"] for e in c.events.list(since=0).items]
        self.assertEqual([t for t in events if t.startswith("asset.re")],
                         ["asset.reported", "asset.review-requested", "asset.reported", "asset.review-completed"])
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.request_review(asset_id=asset["id"], reporter_id="  ")
        self.assertEqual(raised.exception.code, error_codes.VALIDATION_INVALID_REQUEST)

    def test_events_since_start_from_that_time_and_continue_by_cursor(self):
        clock = [1000]
        c = MockCalmLensServerClient(mock_options={"now": lambda: clock[0]})
        for name, at in (("a.txt", 1000), ("b.txt", 2000), ("c.txt", 3000)):
            clock[0] = at
            c.assets.classify(name=name, content={"plainText": "hi", "type": "text/plain"})
        page = c.events.list(since=2000, types=["asset.uploaded"], page_size=1)
        self.assertEqual(([e["createdAt"] for e in page.items], page.has_more), ([2000], True))
        self.assertEqual([e["createdAt"] for e in c.events.iter(since=2000, types=["asset.uploaded"], page_size=1)],
                         [2000, 3000])
        with self.assertRaises(CalmLensBadRequestError) as raised:
            c.events.list(since=0, cursor=page.next_cursor)
        self.assertEqual(raised.exception.code, error_codes.VALIDATION_INVALID_REQUEST)

    def test_retrieve_waiting_for_a_decision_waits_out_the_time_for_a_pending_asset(self):
        c = MockCalmLensServerClient(mock_options={"moderate": lambda *_: "pending"})
        asset = c.assets.create(name="a.txt", content={"plainText": "hi", "type": "text/plain"})
        started = c._clock()
        self.assertEqual(c.assets.retrieve(asset_id=asset["id"], wait_for="decision", wait_timeout=7)
                         .classification.status, "processing")
        self.assertEqual(c._clock() - started, 7)

    def test_a_duplicate_external_id_names_the_asset_holding_it(self):
        c = self.client
        holder = c.assets.classify(name="a", content={"plainText": "a", "type": "text/plain"}, external_id="post-1")
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.classify(name="b", content={"plainText": "b", "type": "text/plain"}, external_id="post-1")
        self.assertEqual((raised.exception.code, raised.exception.status, raised.exception.details),
                         (error_codes.ASSET_DUPLICATE_EXTERNAL_ID, 409, {"assetId": holder.id}))
        other = c.assets.classify(name="c", content={"plainText": "c", "type": "text/plain"})
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.update(asset_id=other.id, external_id="post-1")
        self.assertEqual((raised.exception.code, raised.exception.details),
                         (error_codes.ASSET_DUPLICATE_EXTERNAL_ID, {"assetId": holder.id}))

    def test_deleting_a_version_for_good_links_the_versions_on_either_side(self):
        c = self.client
        first = c.text.classify(text="one", external_id="post-1")
        middle = c.text.classify(text="two", external_id="post-1", overwrite=True)
        last = c.text.classify(text="three", external_id="post-1", overwrite=True)
        self.assertEqual([v.id for v in c.assets.iter_versions(asset_id=first.id)], [last.id, middle.id, first.id])
        c.assets.delete(asset_id=middle.id, permanent=True)
        self.assertEqual([v.id for v in c.assets.list_versions(asset_id=last.id).items], [last.id, first.id])
        self.assertEqual(c.assets.retrieve(asset_id=first.id).replaced_by_asset_id, last.id)
        self.assertEqual(c.assets.retrieve(asset_id=last.id).previous_asset_id, first.id)
        self.assertEqual(c.assets.retrieve_by_external_id(external_id="post-1").id, last.id)

    def test_the_trash_takes_child_assets_with_their_parent_and_batches_refuse_children(self):
        c = self.client
        parent = c.text.classify(text="page")
        child = c.text.classify(text="extracted")
        # The mock extracts no children itself, so this one is linked as the pipeline would link it.
        c.database_storage.assets[child.id]["parentId"] = parent.id
        for operation in ("delete", "delete-permanently", "restore"):
            with self.assertRaises(CalmLensAPIError) as raised:
                c.assets.batch(asset_ids=[child.id], operation=operation)
            self.assertEqual(raised.exception.code, error_codes.ASSET_CHILD_NOT_DELETABLE)
        c.assets.delete(asset_id=parent.id)
        # The child is in the trash with its parent, so it acts as deleted unless asked for with include_trashed.
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.retrieve(asset_id=child.id)
        self.assertEqual(raised.exception.code, error_codes.ASSET_NOT_FOUND)
        self.assertEqual(c.assets.retrieve(asset_id=child.id, include_trashed=True).trashed_at, 123)
        self.assertEqual({a.id for a in c.assets.list(trashed=True).items}, {parent.id, child.id})
        restored = c.assets.restore(asset_id=parent.id)
        self.assertIsNone(restored.trashed_at)
        self.assertIsNone(c.assets.retrieve(asset_id=child.id).trashed_at)
        c.assets.delete(asset_id=parent.id)
        # An asset in the trash acts as deleted: deleting it again finds nothing, and only
        # ``permanent`` deletes it for good.
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.delete(asset_id=parent.id)
        self.assertEqual(raised.exception.code, error_codes.ASSET_NOT_FOUND)
        self.assertIsNone(c.assets.delete(asset_id=parent.id, permanent=True).asset)
        for gone in (parent.id, child.id):
            with self.assertRaises(CalmLensAPIError) as raised:
                c.assets.retrieve(asset_id=gone)
            self.assertEqual(raised.exception.code, error_codes.ASSET_NOT_FOUND)

    def test_child_assets_move_with_their_parent_and_never_on_their_own(self):
        c = self.client
        folder = c.folders.create(name="Pages")["id"]
        parent = c.text.classify(text="page")
        child = c.text.classify(text="extracted")
        grandchild = c.text.classify(text="nested")
        # The mock extracts no children itself, so these are linked as the pipeline would link them.
        c.database_storage.assets[child.id]["parentId"] = parent.id
        c.database_storage.assets[grandchild.id]["parentId"] = child.id
        self.assertEqual(c.assets.move(asset_id=parent.id, folder_id=folder).folder_id, folder)
        self.assertEqual([c.assets.retrieve(asset_id=a.id).folder_id for a in (child, grandchild)], [folder, folder])
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.move(asset_id=child.id, folder_id=None)
        self.assertEqual(raised.exception.code, error_codes.ASSET_CHILD_NOT_MOVABLE)
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.batch(asset_ids=[parent.id, child.id], operation="move", folder_id=None)
        self.assertEqual(raised.exception.code, error_codes.ASSET_CHILD_NOT_MOVABLE)
        # The refused batch changed nothing, not even the parent named before the child.
        self.assertEqual(c.assets.retrieve(asset_id=parent.id).folder_id, folder)
        c.assets.batch(asset_ids=[parent.id], operation="move", folder_id=None)
        self.assertEqual([c.assets.retrieve(asset_id=a.id).folder_id for a in (parent, child, grandchild)],
                         [None, None, None])

    def test_an_upload_names_its_folder_by_path(self):
        c = self.client
        upload = {"name": "a.png", "content": {"data": b"png", "type": "image/png"}}
        made = c.assets.create(**upload, folder={"path": " users / 123 ", "create_if_missing": True})
        self.assertEqual(c.folders.retrieve(folder_id=made.folder_id).name, "123")
        # Text, a bundle and the first part of an upload find the same folder.
        folder = {"path": "users/123"}
        self.assertEqual(c.text.classify(text="hi", folder=folder).folder_id, made.folder_id)
        bundle = c.assets.create(name="post", type="bundle", folder=folder)
        self.assertEqual(bundle.folder_id, made.folder_id)
        part = c.assets.create(name="a.png", part={**upload["content"], "isFinal": True}, folder=folder)
        self.assertEqual(part.folder_id, made.folder_id)
        whole = c.assets.create_bundle(name="post", folder={"path": "posts", "create_if_missing": True},
                                       sub_assets=[upload])
        self.assertEqual(c.folders.retrieve(folder_id=whole.folder_id).name, "posts")
        uploader = c.uploaders.create(key="avatars", name="Avatars", folder_id=made.folder_id)
        for options, code, field in (
                ({"parent_id": bundle.id}, error_codes.BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, "folder"),
                ({"uploader_id": uploader.id}, error_codes.UPLOADER_FIELD_NOT_ALLOWED, "folder"),
                ({"folder": {"path": "/".join("a" * 11), "create_if_missing": True}},
                 error_codes.VALIDATION_INVALID_REQUEST, None)):
            with self.subTest(code=code), self.assertRaises(CalmLensAPIError) as raised:
                c.assets.create(**{**upload, "folder": folder, **options})
            self.assertEqual((raised.exception.code, raised.exception.details.get("field")), (code, field))

    def test_an_upload_can_return_the_asset_its_external_id_already_has(self):
        c = self.client
        upload = {"name": "a.png", "content": {"data": b"png", "type": "image/png"}, "return_existing": True}
        first = c.assets.create(**upload, external_id="post-1")
        self.assertEqual(c.assets.classify(**{**upload, "name": "b.png"}, external_id="post-1").name, "a.png")
        self.assertEqual(c.text.classify(text="hi", external_id="post-1", return_existing=True).id, first.id)
        self.assertEqual([asset.id for asset in c.assets.list().items], [first.id])
        bundle = c.assets.create(name="post", type="bundle")
        part = {"name": "a.png", "part": {**upload["content"], "isFinal": True}, "return_existing": True}
        invalid = error_codes.VALIDATION_INVALID_REQUEST
        for options, code in (
                (upload, invalid),
                ({**upload, "external_id": "post-1", "overwrite": True}, invalid),
                ({**part, "external_id": "post-1"}, invalid),
                ({"name": "post", "type": "bundle", "external_id": "post-1", "return_existing": True}, invalid),
                ({**upload, "parent_id": bundle.id}, error_codes.BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED)):
            with self.subTest(options=options), self.assertRaises(CalmLensAPIError) as raised:
                c.assets.create(**options)
            self.assertEqual((raised.exception.code, raised.exception.details.get("field")), (code, "returnExisting"))
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.create(**{**upload, "return_existing": "yes"}, external_id="post-1")
        self.assertEqual(raised.exception.details["issues"][0]["code"], "validation/invalid-type")

    def test_a_move_names_one_folder_by_id_or_path(self):
        c = self.client
        asset = c.text.classify(text="page")
        moved = c.assets.move(asset_id=asset.id, folder={"path": "users/123", "create_if_missing": True})
        self.assertEqual(c.folders.retrieve(folder_id=moved.folder_id).name, "123")
        for body in ({}, {"folderId": moved.folder_id, "folder": {"path": "users"}}):
            with self.subTest(body=body), self.assertRaises(CalmLensAPIError) as raised:
                c.request("POST", f"/assets/{asset.id}/move", body=body)
            self.assertEqual((raised.exception.code, raised.exception.details),
                             (error_codes.VALIDATION_INVALID_REQUEST, {"field": "folderId"}))
        self.assertIsNone(c.assets.move(asset_id=asset.id, folder_id=None).folder_id)

    def test_find_similar_finds_nothing_and_refuses_what_the_api_refuses(self):
        c = self.client
        asset = c.assets.classify(name="a", content={"plainText": "a", "type": "text/plain"})
        self.assertEqual((asset.auto_tags, asset.alt_text), ([], None))
        result = c.assets.find_similar(asset_id=asset.id, mode="duplicates")
        self.assertEqual((result.mode, result.items, result.status), ("duplicates", [], "unavailable"))
        for options, path, code in (({"mode": "nearby"}, "mode", "validation/invalid-value"),
                                    ({"page_size": 0}, "pageSize", "validation/too-small"),
                                    ({"page_size": 21}, "pageSize", "validation/too-big")):
            with self.subTest(**options), self.assertRaises(CalmLensAPIError) as raised:
                c.assets.find_similar(asset_id=asset.id, **options)
            self.assertEqual((raised.exception.code,
                              [(issue["path"], issue["code"]) for issue in raised.exception.details["issues"]]),
                             (error_codes.VALIDATION_INVALID_REQUEST, [(path, code)]))
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.find_similar(asset_id="asset_missing")
        self.assertEqual(raised.exception.code, error_codes.ASSET_NOT_FOUND)

    def test_update_sets_and_clears_automatic_tags_and_alt_text(self):
        c = self.client
        asset = c.assets.classify(name="a", content={"plainText": "a", "type": "text/plain"})
        updated = c.assets.update(asset_id=asset.id, auto_tags=["beach"], alt_text="A beach")
        self.assertEqual((updated.auto_tags, updated.alt_text), (["beach"], "A beach"))
        cleared = c.assets.update(asset_id=asset.id, auto_tags=None, alt_text=None)
        self.assertEqual((cleared.auto_tags, cleared.alt_text), ([], None))

    def test_filtered_event_pages_follow_their_filters_and_refuse_malformed_ones(self):
        c = self.client
        cursor = c.events.list(types=["asset.uploaded"])["nextCursor"]
        for name in ("a.txt", "b.txt", "c.txt"):
            c.assets.classify(name=name, content={"plainText": "hi", "type": "text/plain"})
        pages = list(c.events.iter_pages(cursor=cursor, types=["asset.uploaded"], page_size=1))
        self.assertEqual([([e["type"] for e in page["items"]], page["hasMore"]) for page in pages],
                         [(["asset.uploaded"], True), (["asset.uploaded"], True), (["asset.uploaded"], False)])
        for query, path, code in (({"types": ["blocked"]}, "types.0", "validation/invalid-value"),
                                  ({"asset_id": "fldr_7Nc4Wq2Lm8Xt5Rk9Bv3P"}, "assetId", "validation/invalid-format")):
            with self.subTest(**query), self.assertRaises(CalmLensAPIError) as raised:
                c.events.list(cursor=cursor, **query)
            self.assertEqual((raised.exception.code,
                              [(issue["path"], issue["code"]) for issue in raised.exception.details["issues"]]),
                             (error_codes.VALIDATION_INVALID_REQUEST, [(path, code)]))

    def test_refuses_raw_uploads_of_types_the_api_refuses_and_stores_nothing(self):
        # The client refuses these before sending, so the request goes straight to the mock's transport.
        fixture = Path(__file__).resolve().parents[2] / "go" / "testdata" / "upload-mime-types.json"
        for mime_type in json.loads(fixture.read_text())["refused"]:
            with self.subTest(mime_type):
                query = urlencode({"wait": "false", "contentType": mime_type, "sizeInBytes": 5})
                request = TransportRequest(
                    "POST", f"{self.client.base_url}/projects/{self.client.project_id}/assets?{query}",
                    {"Content-Type": "multipart/form-data; boundary=" + _BOUNDARY, "X-CalmLens-Upload": "content"},
                    _upload_form({"name": "x"}, mime_type, b"hello"))
                with self.client.transport(request, 1) as response:
                    self.assertEqual(response.status, 415)
                    body = json.loads(response.read())
                self.assertEqual(body["code"], error_codes.UPLOAD_UNSUPPORTED_TYPE)
                self.assertEqual(body["details"], {"mimeType": mime_type, "source": "calmlens"})
                self.assertEqual(self.client.database_storage.assets, {})

    def test_refuses_upload_fields_in_the_query_and_raw_uploads_that_are_not_forms(self):
        """Like the API: asset fields in a create's query are refused whatever the body, and a raw
        upload must be an upload form. Nothing is stored either way."""
        assets = f"{self.client.base_url}/projects/{self.client.project_id}/assets"
        form = {"Content-Type": "multipart/form-data; boundary=" + _BOUNDARY, "X-CalmLens-Upload": "content"}
        cases = [
            (urlencode({"wait": "false", "contentType": "application/pdf", "authorId": "pupil-7", "visibility": "public"}),
             _upload_form({"name": "x.pdf"}, "application/pdf", b"%PDF"), form,
             400, error_codes.UPLOAD_OPTIONS_IN_QUERY, {"fields": ["visibility", "authorId"]}),
            (urlencode({"wait": "false", "context": '{"items":[{"text":"hi"}]}'}),
             json.dumps({"name": "x.txt", "content": {"plainText": "hi", "type": "text/plain"}}).encode(),
             {"Content-Type": "application/json"}, 400, error_codes.UPLOAD_OPTIONS_IN_QUERY, {"fields": ["context"]}),
            (urlencode({"wait": "false", "contentType": "application/pdf", "sizeInBytes": 4}), b"%PDF",
             {"Content-Type": "application/pdf", "X-CalmLens-Upload": "content"},
             415, error_codes.REQUEST_UNSUPPORTED_CONTENT_TYPE, {"contentType": "application/pdf"}),
        ]
        for query, data, headers, status, code, details in cases:
            with self.subTest(code=code, query=query):
                request = TransportRequest("POST", f"{assets}?{query}", headers, data)
                with self.client.transport(request, 1) as response:
                    self.assertEqual(response.status, status)
                    body = json.loads(response.read())
                self.assertEqual((body["code"], body["details"]), (code, details))
                self.assertEqual(self.client.database_storage.assets, {})

    def test_an_upload_form_is_told_apart_by_its_options_not_its_boundary(self):
        c = MockCalmLensServerClient()
        first = c.assets.create(name="a.pdf", content={"data": b"%PDF", "type": "application/pdf"}, options={"idempotency_key": "k"})
        # The retry is a new form with a new boundary: it replays the first result.
        again = c.assets.create(name="a.pdf", content={"data": b"%PDF", "type": "application/pdf"}, options={"idempotency_key": "k"})
        self.assertEqual(again["id"], first["id"])
        self.assertEqual(len(c.database_storage.assets), 1)
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.create(name="b.pdf", content={"data": b"%PDF", "type": "application/pdf"}, options={"idempotency_key": "k"})
        self.assertEqual(raised.exception.code, error_codes.IDEMPOTENCY_KEY_REUSED)

    def test_an_asset_update_refuses_a_field_it_does_not_take_and_changes_nothing(self):
        asset = self.client.text.classify(text="hello", name="before")
        # The client sends only the fields it takes, so the request goes straight to the mock's transport.
        request = TransportRequest("PATCH", f"{self.client.base_url}/assets/{asset.id}",
                                   {"Content-Type": "application/json"},
                                   json.dumps({"name": "after", "folderId": None}).encode())
        with self.client.transport(request, 1) as response:
            self.assertEqual(response.status, 400)
            answer = json.loads(response.read())
        self.assertEqual((answer["code"], [(issue["path"], issue["code"]) for issue in answer["details"]["issues"]]),
                         (error_codes.VALIDATION_INVALID_REQUEST, [("", "validation/unknown-field")]))
        self.assertEqual(self.client.assets.retrieve(asset_id=asset.id).name, "before")

    def test_refuses_null_and_invalid_fields_where_the_api_does_before_the_asset_lookup(self):
        # The client refuses these first, so the requests go straight to the mock's transport.
        cases = [("PATCH", "assets/missing", {"name": None}, "validation/invalid-type", "name")]
        for method, route, body, code, path in cases:
            with self.subTest(method=method, body=body):
                request = TransportRequest(method, f"{self.client.base_url}/{route}",
                                           {"Content-Type": "application/json"}, json.dumps(body).encode())
                with self.client.transport(request, 1) as response:
                    self.assertEqual(response.status, 400)
                    answer = json.loads(response.read())
                self.assertEqual((answer["code"], [(issue["path"], issue["code"]) for issue in answer["details"]["issues"]]),
                                 (error_codes.VALIDATION_INVALID_REQUEST, [(path, code)]))

    def test_errors_have_the_real_status_and_request_id(self):
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.assets.retrieve(asset_id="asset_00000000000000000000")
        error = raised.exception
        self.assertEqual((error.code, error.status), (error_codes.ASSET_NOT_FOUND, 404))
        self.assertTrue(error.is_not_found)
        self.assertTrue(error.request_id.startswith("req_mock_"))
        self.assertEqual(error.headers["x-request-id"], error.request_id)
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.folders.retrieve(folder_id="missing")
        self.assertEqual((raised.exception.code, raised.exception.status), (error_codes.FOLDER_NOT_FOUND, 404))

class MockConfigurationAndCaptureTests(unittest.TestCase):
    def test_accepts_real_client_configuration(self):
        c = MockCalmLensServerClient(project_id="p1", base_url="https://api.example.test/v2/", cdn_base_url="https://cdn.example.test/v2",
                               timeout=5, mock_options={"create_id": lambda prefix: "a1"})
        self.assertEqual((c.project_id, c.base_url, c.cdn_base_url, c.timeout), ("p1", "https://api.example.test/v2", "https://cdn.example.test/v2", 5))
        self.assertEqual(c.cdn.get_asset_url(asset_id='a1', resource='rendered'), "https://cdn.example.test/v2/assets/p1/a1/rendered")
        with self.assertRaises(CalmLensError):
            MockCalmLensServerClient(timeout=0)
        with self.assertRaises(CalmLensError):
            MockCalmLensServerClient(mock_options={"cdn_base_url": "https://x.test"})

    def test_accepts_upload_timeout_and_response_size_limit(self):
        c = MockCalmLensServerClient(upload_timeout=90, max_response_bytes=64,
                                     mock_options={"create_id": lambda prefix: "a1"})
        self.assertEqual(c.upload_timeout, 90)
        # The limit applies to the mock's answers as to the API's.
        with self.assertRaises(CalmLensError) as raised:
            c.assets.create(name="a", content={"plainText": "a", "type": "text/plain"})
        self.assertEqual(raised.exception.code, "sdk/response-too-large")
        with self.assertRaises(CalmLensError) as invalid:
            MockCalmLensServerClient(upload_timeout=0)
        self.assertEqual(invalid.exception.code, "sdk/invalid-config")

    def test_captures_requests(self):
        c = MockCalmLensServerClient(project_id="p1", mock_options={"create_id": lambda prefix: "a1"})
        cursor = c.events.list()["nextCursor"]
        c.clear_requests()
        c.assets.classify(name="note", external_id="e1", content={"plain_text": "hi", "type": "text/plain"})
        c.assets.update(asset_id='a1', tags=['x'])
        c.events.list(cursor=cursor, page_size=5)
        c.cdn.serve(asset_id='a1', lens='thumb').close()
        upload, update, events, serve = c.requests
        self.assertEqual((upload.method, upload.path, upload.status), ("POST", "/projects/p1/assets", 200))
        self.assertIsNone(upload.get_header("X-calmlens-upload"))
        self.assertEqual(upload.query, {"wait": True})
        self.assertEqual(upload.body, {"name": "note", "externalId": "e1",
                                       "content": {"plainText": "hi", "type": "text/plain"}})
        self.assertEqual(upload.get_header("Content-type"), "application/json")
        self.assertIsNotNone(upload.get_header("Idempotency-Key"))
        self.assertNotIn(c.api_key, repr(upload))
        self.assertTrue(upload.url.startswith(c.base_url + "/projects/p1/assets?"))
        self.assertEqual((update.method, update.path, update.body), ("PATCH", "/assets/a1", {"tags": ["x"]}))
        self.assertEqual(events.query, {"cursor": cursor, "pageSize": 5})
        self.assertEqual((serve.method, serve.path), ("GET", "/assets/p1/a1/rendered/@thumb"))
        c.requests[0].body["externalId"] = "changed"
        self.assertEqual(c.requests[0].body["externalId"], "e1")
        c.clear_requests()
        c.assets.create(name="doc.pdf", author_id="pupil-7", content={"data": b"%PDF", "type": "application/pdf"})
        (form,) = c.requests
        self.assertEqual(form.get_header("X-calmlens-upload"), "content")
        self.assertEqual(form.query, {"wait": False, "contentType": "application/pdf", "sizeInBytes": 4})
        self.assertEqual(form.body, {"options": {"name": "doc.pdf", "authorId": "pupil-7"}, "file": b"%PDF"})

    def test_enqueued_errors_match_real_failures(self):
        c = MockCalmLensServerClient(mock_options={"create_id": lambda prefix: "a1"})
        timeout, reset = TimeoutError("slow"), ConnectionResetError("reset")
        api = CalmLensError("usage/free-uploads-exhausted", status=429, retry_after=3)
        c.enqueue_error(timeout).enqueue_error(reset).enqueue_error(api).enqueue_error(http.client.IncompleteRead(b""))
        for expected, cause in ((CalmLensTimeoutError, timeout), (CalmLensConnectionError, reset)):
            with self.assertRaises(expected) as raised:
                c.text.classify(text="hello")
            self.assertIs(raised.exception.__cause__, cause)
        with self.assertRaises(CalmLensAPIError) as raised:
            c.events.list()
        error = raised.exception
        self.assertEqual((error.code, error.status, error.retry_after), ("usage/free-uploads-exhausted", 429, 3.0))
        self.assertTrue(error.request_id)
        with self.assertRaises(CalmLensConnectionError):
            c.cdn.serve(asset_id='a1')
        self.assertEqual(c.database_storage.assets, {})
        self.assertEqual(c.text.classify(text="hello")["classification"]["moderation"]["decision"], "allowed")
        self.assertEqual(len(c.requests), 5)
        c.enqueue_error(CalmLensError(error_codes.ASSET_NOT_FOUND))
        with self.assertRaises(CalmLensAPIError) as raised:
            c.assets.retrieve(asset_id="a1")
        self.assertEqual(raised.exception.status, 404)

    def test_retries_resend_the_idempotency_key(self):
        c = MockCalmLensServerClient(max_retries=1, mock_options={"create_id": lambda prefix: "a1"})
        c.enqueue_error(CalmLensError("server/unavailable", status=503))
        c.assets.create(name="x", content={"plainText": "hi", "type": "text/plain"}, options={"idempotency_key": "key-1"})
        self.assertEqual([r.get_header("Idempotency-key") for r in c.requests], ["key-1", "key-1"])
        # Recorded by lowercase name, whatever case the client sent.
        self.assertEqual([r.headers["idempotency-key"] for r in c.requests], ["key-1", "key-1"])
        self.assertEqual(len(c.database_storage.assets), 1)

    def test_every_write_replays_a_repeated_key(self):
        c = MockCalmLensServerClient()
        first = c.folders.create(name="Uploads", options={"idempotency_key": "folder-1"})
        again = c.folders.create(name="Uploads", options={"idempotency_key": "folder-1"})
        self.assertEqual(again["id"], first["id"])
        self.assertEqual(again.last_response.headers.get("idempotent-replayed"), "true")
        self.assertIsNone(first.last_response.headers.get("idempotent-replayed"))
        self.assertEqual(list(c.database_storage.folders), [first["id"]])
        with self.assertRaises(CalmLensAPIError) as raised:
            c.folders.create(name="Other", options={"idempotency_key": "folder-1"})
        self.assertEqual(raised.exception.code, error_codes.IDEMPOTENCY_KEY_REUSED)
        c.folders.delete(folder_id=first["id"], options={"idempotency_key": "delete-1"})
        # The repeated delete replays its first answer instead of finding no folder.
        c.folders.delete(folder_id=first["id"], options={"idempotency_key": "delete-1"})
        self.assertEqual(c.requests[-1].status, 200)
        self.assertEqual(c.database_storage.folders, {})
        # Reads ignore the key, as the API's do.
        with self.assertRaises(CalmLensAPIError) as missing:
            c.folders.retrieve(folder_id=first["id"], options={"idempotency_key": "delete-1"})
        self.assertEqual(missing.exception.code, error_codes.FOLDER_NOT_FOUND)

    def test_a_keyed_write_is_retried(self):
        c = MockCalmLensServerClient(max_retries=1)
        c.enqueue_error(CalmLensError("search/unavailable", status=503))
        c.hash_lists.create(name="Known", action="flag", options={"idempotency_key": "list-1"})
        self.assertEqual([(r.get_header("Idempotency-Key"), r.status) for r in c.requests],
                         [("list-1", 503), ("list-1", 201)])
        self.assertEqual(len(c.database_storage.hash_lists), 1)
        c.enqueue_error(CalmLensError("search/unavailable", status=503))
        with self.assertRaises(CalmLensAPIError):
            c.hash_lists.create(name="Unkeyed", action="flag")
        self.assertEqual(len(c.requests), 3)

    def test_ensure_lenses_gives_each_request_of_a_keyed_call_its_own_key(self):
        c = MockCalmLensServerClient()
        lenses = [{"identifier": f"lens-{n}", "name": f"Lens {n}", "type": "image",
                   "transform": {"width": 100 + n}} for n in range(101)]
        ensured = c.lenses.ensure(lenses=lenses, options={"idempotency_key": "lenses-1"})
        self.assertEqual(len(ensured), 101)
        self.assertEqual([r.get_header("Idempotency-Key") for r in c.requests], ["lenses-1:chunk-1", "lenses-1:chunk-2"])
        more = [{**lens, "identifier": f"other-{n}"} for n, lens in enumerate(lenses)]
        with self.assertRaises(CalmLensError) as raised:
            c.lenses.ensure(lenses=more, options={"idempotency_key": "k" * 241})
        self.assertEqual(raised.exception.code, error_codes.SDK_INVALID_ARGUMENT)
        self.assertEqual(len(c.requests), 2)

    def test_small_images_complete_as_one_final_part(self):
        c = MockCalmLensServerClient()
        asset = c.assets.classify(name="a.png", part={"data": b"png", "isFinal": True, "type": "image/png"})
        self.assertEqual((asset["type"], asset["upload"]["status"], asset["content"]["sizeInBytes"]),
                         ("image", "completed", 3))

    def test_large_content_is_uploaded_in_parts_and_resumes_with_the_same_key(self):
        mib = 1024 * 1024
        moderated = []

        def moderate(moderation):
            moderated.append(moderation.content.bytes)
            return default_moderate(moderation)
        c = MockCalmLensServerClient(part_size_bytes=5 * mib, mock_options={"moderate": moderate})
        data = b"a" * (5 * mib) + b"b" * (5 * mib) + b"c" * 7
        serve, stored = c.transport, threading.Event()

        def losing_the_connection(request, timeout):
            if request.get_header("Idempotency-Key") == "K:part-3":
                stored.wait(5)
                raise ConnectionResetError("part 3 never arrived")
            response = serve(request, timeout)
            if request.get_header("Idempotency-Key") == "K:part-2":
                stored.set()
                raise ConnectionResetError("the response was lost")
            return response
        c.transport = losing_the_connection
        with self.assertRaises(CalmLensConnectionError):
            c.assets.classify(name="a.png", content={"data": data, "type": "image/png"}, options={"idempotency_key": "K"})
        c.transport, before = serve, len(c.requests)
        asset = c.assets.classify(name="a.png", content={"data": data, "type": "image/png"}, options={"idempotency_key": "K"})
        self.assertEqual((asset["type"], asset["upload"]["status"], asset["content"]["sizeInBytes"]),
                         ("image", "completed", len(data)))
        self.assertEqual(len(c.database_storage.assets), 1)
        self.assertEqual(moderated, [data])
        # The resume asks for K's upload with an empty file, lists the parts it has, then sends only
        # part 3: parts 1 and 2 (whose response was lost) aren't sent again.
        resumed = c.requests[before:]
        self.assertEqual([(r.query.get("partNumber"), r.get_header("Idempotency-key"),
                           r.get_header("Idempotency-Replay-Only"), r.status) for r in resumed],
                         [(1, "K", "true", 200), (None, None, None, 200), (3, "K:part-3", None, 200)])
        self.assertEqual((resumed[1].method, resumed[1].path), ("GET", f"/assets/{asset['id']}/parts"))
        self.assertEqual(resumed[0].body["file"], b"")
        self.assertEqual(c.assets.retrieve(asset_id=asset["id"]), asset)

class MockProjectConfigurationTests(unittest.TestCase):
    """What the shared mock scenario leaves to each SDK: resets on replace, paging and targeted failures."""

    def setUp(self) -> None:
        self.client = MockCalmLensServerClient()

    def test_replacing_an_uploader_resets_the_fields_left_out(self) -> None:
        first = self.client.uploaders.ensure(uploaders=[{
            "key": "avatars", "name": "Avatars", "visibility": "public",
            "maxSizeInBytes": 10}])["uploaders"][0]
        self.assertEqual(first["id"][:4], "upl_")
        replaced = self.client.uploaders.ensure(
            uploaders=[{"key": "avatars", "name": "Avatars"}])["uploaders"][0]
        self.assertEqual((replaced["id"], replaced["revision"]), (first["id"], 2))
        self.assertEqual((replaced["visibility"], replaced["maxSizeInBytes"]), ("private", None))

    def test_an_imported_guest_with_only_an_email_is_an_author_by_that_email(self) -> None:
        line = {"id": "c1", "thread": {"key": "post-1"}, "body": "Hello", "created_at": 1_700_000_000_000,
                "author": {"name": "Guest", "email": "Guest@Example.com"}}
        self.assertEqual(self.client.discussions.import_posts(posts=[line])["imported"], 1)
        authors = self.client.authors.list(email="guest@example.com")["items"]
        self.assertEqual([(author["authorId"].startswith("athr_"), author["profile"]["name"]) for author in authors],
                         [(True, "Guest")])
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.discussions.import_posts(posts=[
                {**line, "id": "c2", "author": {"name": "Nobody"}}])
        self.assertEqual([(issue["path"], issue["code"]) for issue in raised.exception.details["issues"]],
                         [("posts.0.author.id", "validation/invalid-value")])

    def test_site_theme_palettes_are_validated_and_replaced_whole(self) -> None:
        theme = self.client.projects.update_settings(
            settings={"theme": {"dark": {"primary": " #A1B2C3 ", "surface": None}}}).settings.theme
        self.assertEqual(theme.dark.to_dict(), {"primary": "#A1B2C3", "surface": None})
        self.assertEqual(theme.light.to_dict(), {"primary": None, "surface": None})
        theme_cases: list[tuple[Any, str, str]] = [
            ({"dark": {"primary": "#a1b2c3", "surface": "#12345"}}, "settings.theme.dark.surface", "validation/invalid-format"),
            ({"light": {"primary": "#a1b2c3"}}, "settings.theme.light.surface", "validation/invalid-type"),
            ({"light": {"primary": 1, "surface": None}}, "settings.theme.light.primary", "validation/invalid-type"),
            ({"dark": {"primary": None, "surface": None, "background": None}}, "settings.theme.dark",
             "validation/unknown-field"),
            ({"dark": "black"}, "settings.theme.dark", "validation/invalid-type"),
            ({"background": "#ffffff"}, "settings.theme", "validation/unknown-field"),
        ]
        for value, path, code in theme_cases:
            with self.subTest(theme=value):
                with self.assertRaises(CalmLensAPIError) as raised:
                    self.client.projects.replace_settings(settings={"theme": value})
                self.assertIn((path, code), [(i["path"], i["code"]) for i in raised.exception.details["issues"]])
        self.assertEqual(self.client.projects.retrieve_settings().settings.theme.dark.primary, "#A1B2C3")

    def test_project_settings_and_discussion_imports_handle_attachments(self) -> None:
        created = self.client.projects.retrieve_settings()
        self.assertIsNone(created.avatar_uploader_id)
        self.assertIsNone(created.attachment_uploader_id)
        self.assertFalse(created.settings.discussions.attachments)
        updated = self.client.projects.update_settings(settings={"discussions": {"attachments": True}})
        self.assertTrue(updated.settings.discussions.attachments)
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.projects.update_settings(settings={"discussions": {"attachments": "yes"}})  # type: ignore[typeddict-item]
        self.assertEqual([(i["path"], i["code"]) for i in raised.exception.details["issues"]],
                         [("settings.discussions.attachments", "validation/invalid-type")])

        base = {"id": "c1", "thread": {"key": "post-1"}, "body": "Look", "created_at": 1_700_000_000_000,
                "author": {"id": "u-1", "name": "Ada"}}
        self.assertEqual(self.client.discussions.import_posts(
            posts=[{**base, "attachments": [{"url": f"https://example.com/{n}.jpg"} for n in range(4)]}])["imported"], 1)
        post = self.client.posts.list().items[0]
        self.assertEqual(post.attachments, [])
        exported = self.client.authors.export(author_id=post.author.author_id)
        self.assertEqual(exported.posts[0].attachments, [])

        bad_cases: list[tuple[Any, str, str]] = [
            ("not-a-list", "posts.0.attachments", "validation/invalid-type"),
            ([{"url": f"https://example.com/{n}.jpg"} for n in range(5)], "posts.0.attachments", "validation/too-big"),
            (["https://example.com/0.jpg"], "posts.0.attachments.0", "validation/invalid-type"),
            ([{"url": "https://example.com/0.jpg", "extra": 1}], "posts.0.attachments.0", "validation/unknown-field"),
            ([{}], "posts.0.attachments.0.url", "validation/invalid-type"),
            ([{"url": None}], "posts.0.attachments.0.url", "validation/invalid-type"),
            ([{"url": "ftp://example.com/0.jpg"}], "posts.0.attachments.0.url", "validation/invalid-format"),
        ]
        for attachments, expected_path, expected_code in bad_cases:
            with self.subTest(attachments=attachments), self.assertRaises(CalmLensAPIError) as raised:
                self.client.discussions.import_posts(posts=[{**base, "id": "c2", "attachments": attachments}])
            self.assertEqual([(i["path"], i["code"]) for i in raised.exception.details["issues"]],
                             [(expected_path, expected_code)])

    def test_a_revision_conflict_gives_the_key_and_current_revision_and_saves_nothing(self) -> None:
        self.client.uploaders.ensure(uploaders=[{"key": "avatars", "name": "Avatars"}])
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.uploaders.ensure(uploaders=[
                {"key": "banners", "name": "Banners"},
                {"key": "avatars", "revision": 7, "name": "Changed"}])
        self.assertEqual(raised.exception.code, error_codes.UPLOADER_REVISION_CONFLICT)
        self.assertEqual(raised.exception.details, {"key": "avatars", "revision": 1})
        self.assertEqual([preset["name"] for preset in self.client.uploaders.iter()], ["Avatars"])

    def test_a_browser_upload_through_a_token_preset_arrives_once_per_token(self) -> None:
        preset = self.client.uploaders.ensure(uploaders=[{
            "key": "avatars", "name": "Avatars", "visibility": "public",
            "access": "token"}])["uploaders"][0]
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.receive_uploader_upload(preset["id"], b"\x89PNG", name="a.png", content_type="image/png")
        self.assertEqual((raised.exception.code, raised.exception.status), ("client-token/required", 401))
        token = self.client.client_tokens.sign(
            upload={"uploader_id": preset["id"], "external_id": "user-7"},
            author={"id": "author-7"},
        )["token"]
        asset = self.client.receive_uploader_upload(preset["id"], b"\x89PNG", name="a.png", content_type="image/png",
                                                  client_token=token)
        stored = self.client.assets.retrieve_by_external_id(external_id="user-7")
        self.assertEqual((stored["id"], stored["uploaderId"], stored["visibility"], stored["type"], stored["authorId"]),
                         (asset["id"], preset["id"], "public", "image", "author-7"))
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.receive_uploader_upload(preset["id"], b"\x89PNG", name="b.png", content_type="image/png",
                                              client_token=token)
        self.assertEqual((raised.exception.code, raised.exception.status), ("client-token/used", 409))
        reusable = self.client.client_tokens.sign(
            upload={"uploader_id": preset["id"], "single_use": False},
        )["token"]
        self.client.receive_uploader_upload(preset["id"], "one", name="1.txt", client_token=reusable)
        self.client.receive_uploader_upload(preset["id"], "two", name="2.txt", client_token=reusable)
        foreign = MockCalmLensServerClient(api_key=self.client.api_key + "x").client_tokens.sign(
            upload={"uploader_id": preset["id"]})["token"]
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.receive_uploader_upload(preset["id"], "hello", name="c.txt", client_token=foreign)
        self.assertEqual((raised.exception.code, raised.exception.status), ("client-token/invalid", 401))
        other_project = MockCalmLensServerClient(api_key=self.client.api_key, project_id="other-proj").client_tokens.sign(
            upload={"uploader_id": preset["id"]})["token"]
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.receive_uploader_upload(preset["id"], "hello", name="d.txt", client_token=other_project)
        self.assertEqual((raised.exception.code, raised.exception.status), ("client-token/invalid", 401))

    def test_a_browser_upload_joins_the_bundle_its_token_names(self) -> None:
        preset = self.client.uploaders.ensure(uploaders=[{
            "key": "posts", "name": "Posts", "visibility": "public",
            "access": "token"}])["uploaders"][0]
        bundle = self.client.assets.create(type="bundle", name="Post", author_id="user-7")
        token = self.client.client_tokens.sign(upload={"uploader_id": preset["id"], "parent_id": bundle["id"]})["token"]
        sub_asset = self.client.receive_uploader_upload(
            preset["id"], b"\x89PNG", name="a.png", content_type="image/png", client_token=token)
        stored = self.client.assets.retrieve(asset_id=sub_asset["id"])
        # The sub-asset takes the bundle's author and visibility, not the uploader's.
        self.assertEqual((stored["parentId"], stored["authorId"], stored["visibility"]),
                         (bundle["id"], "user-7", "private"))
        self.assertEqual(self.client.assets.complete_bundle(asset_id=bundle["id"])["bundle"]["status"], "completed")
        late = self.client.client_tokens.sign(upload={"uploader_id": preset["id"], "parent_id": bundle["id"]})["token"]
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.receive_uploader_upload(preset["id"], b"\x89PNG", name="b.png", content_type="image/png",
                                                client_token=late)
        self.assertEqual((raised.exception.code, raised.exception.details),
                         (error_codes.BUNDLE_CLOSED, {"status": "completed"}))

    def test_a_bundle_stays_open_for_an_hour(self) -> None:
        bundle = MockCalmLensServerClient(mock_options={"now": lambda: 1_700_000_000_000}).assets.create(
            type="bundle", name="Post")
        self.assertEqual(to_json(bundle["bundle"]), {"status": "open", "expiresAt": 1_700_000_000_000 + 3_600_000})

    def test_a_client_token_lasting_over_an_hour_or_expired_is_refused(self) -> None:
        now = [1_700_000_000_000]
        client = MockCalmLensServerClient(mock_options={"now": lambda: now[0]})
        preset = client.uploaders.ensure(uploaders=[{
            "key": "avatars", "name": "Avatars", "access": "token"}])["uploaders"][0]
        expired = sign_client_token(
            client.api_key, project_id=client.project_id, now=now[0] - 700_000,
            upload={"uploader_id": preset["id"]}, expires_in=600)["token"]
        with self.assertRaises(CalmLensAPIError) as raised:
            client.receive_uploader_upload(preset["id"], "hi", name="a.txt", client_token=expired)
        self.assertEqual((raised.exception.code, raised.exception.status), ("client-token/expired", 401))
        long_lived = sign_client_token(
            client.api_key, project_id=client.project_id, now=now[0] + 120_000,
            upload={"uploader_id": preset["id"]}, expires_in=3600)["token"]
        with self.assertRaises(CalmLensAPIError) as raised:
            client.receive_uploader_upload(preset["id"], "hi", name="a.txt", client_token=long_lived)
        self.assertEqual((raised.exception.code, raised.exception.status, raised.exception.details),
                         ("client-token/invalid", 401, {"maxExpiresInSeconds": 3600}))
        self.assertEqual(client.database_storage.assets, {})

    def test_a_browser_upload_follows_the_presets_rules(self) -> None:
        preset = self.client.uploaders.ensure(uploaders=[{
            "key": "notes", "name": "Notes", "access": "anyone", "dailyUploadLimit": 10, "maxSizeInBytes": 4,
            "allowedContentTypes": ["text/plain"]}])["uploaders"][0]
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.receive_uploader_upload(preset["id"], "too long", name="a.txt")
        self.assertEqual((raised.exception.code, raised.exception.details["source"]),
                         (error_codes.UPLOAD_TOO_LARGE, "uploader"))
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.receive_uploader_upload(preset["id"], b"\x89PNG", name="a.png", content_type="image/png")
        self.assertEqual(raised.exception.code, error_codes.UPLOAD_UNSUPPORTED_TYPE)
        queued = self.client.receive_uploader_upload(preset["id"], "hi", name="a.txt", wait=False)
        self.assertEqual((queued["type"], queued["uploaderId"]), ("plaintext-document", preset["id"]))
        uploaded = [event for event in self.client.events.iter(since=0) if event["type"] == "asset.uploaded"]
        self.assertEqual([event["resource"]["id"] for event in uploaded], [queued["id"]])

    def test_an_uploaders_settings_by_type_are_stored_without_empty_ones(self) -> None:
        by_type = {"image": {"max_size_in_bytes": 4}, "audio": {"max_size_in_bytes": 8}, "video": {}}
        created = self.client.uploaders.create(key="media", name="Media", by_type=by_type)
        self.assertEqual(created.to_dict()["byType"], {"image": {"maxSizeInBytes": 4}, "audio": {"maxSizeInBytes": 8}})
        self.assertEqual(created.by_type["image"].max_size_in_bytes, 4)
        # The same settings in another order are no change.
        reordered = dict(reversed(by_type.items()))
        self.assertEqual(self.client.uploaders.update(uploader_id=created.id, by_type=reordered).revision, 1)
        self.assertEqual(self.client.uploaders.update(uploader_id=created.id, name="Files").by_type, created.by_type)
        self.assertIsNone(self.client.uploaders.update(uploader_id=created.id, by_type={}).by_type)
        for refused, code in (({"website": {}}, "validation/invalid-value"), ({".pdf": {"maxSize": 4}}, "validation/unknown-field")):
            with self.assertRaises(CalmLensAPIError) as raised:
                self.client.uploaders.update(uploader_id=created.id, by_type=refused)
            self.assertEqual(raised.exception.details["issues"][0]["code"], code)
        # JSON is held to the plain text limit, and an Office file to the document one.
        self.client.uploaders.update(uploader_id=created.id, by_type={
            "plaintext-document": {"max_size_in_bytes": 4}, "multimedia-document": {"max_size_in_bytes": 6}})
        for mime, limit in (("application/json", 4), ("application/msword", 6)):
            with self.assertRaises(CalmLensAPIError) as raised:
                self.client.assets.create(name="file", content={"data": b"12345678", "type": mime}, uploader_id=created.id)
            self.assertEqual((raised.exception.code, raised.exception.details),
                             (error_codes.UPLOAD_TOO_LARGE, {"limitBytes": limit, "source": "uploader"}))

    def test_an_uploader_takes_file_types_and_the_closest_ones_limit(self) -> None:
        uploader = self.client.uploaders.create(key="files", name="Files", allowed_content_types=["image", ".PDF"], by_type={
            "multimedia-document": {"max_size_in_bytes": 4}, ".pdf": {"max_size_in_bytes": 8}})

        def upload(mime: str, data: bytes) -> Asset:
            # The name says nothing of the type: the content type decides.
            return self.client.assets.create(name="file.pdf", content={"data": data, "type": mime}, uploader_id=uploader.id)
        pdf = upload("application/pdf", b"12345678")
        image = upload("image/png", b"123456789")
        with self.assertRaises(CalmLensAPIError) as raised:
            upload("application/vnd.openxmlformats-officedocument.wordprocessingml.document", b"1234")
        self.assertEqual((raised.exception.code, raised.exception.details["source"]), (error_codes.UPLOAD_UNSUPPORTED_TYPE, "uploader"))
        with self.assertRaises(CalmLensAPIError) as raised:
            upload("application/pdf", b"123456789")
        self.assertEqual((raised.exception.code, raised.exception.details["limitBytes"]), (error_codes.UPLOAD_TOO_LARGE, 8))
        for accept, listed in ((".pdf", {pdf.id}), ("image,application/pdf", {pdf.id, image.id}), ("video", set())):
            with self.subTest(accept):
                self.assertEqual({asset.id for asset in self.client.assets.iter(accept=accept)}, listed)
                found = self.client.assets.search(query="file", accept=accept).items
                self.assertEqual({item.asset.id for item in found}, listed)
        for refused in ("images", ",".join(f"image/x{index}" for index in range(21))):
            with self.assertRaises(CalmLensAPIError):
                self.client.assets.list(accept=refused)
            with self.assertRaises(CalmLensInvalidArgumentError):
                self.client.client_tokens.sign(read={"accept": refused})
        self.assertTrue(self.client.client_tokens.sign(read={"accept": "image,video/mp4,.pdf"}).token)

    def test_presets_page_oldest_first_unless_sorted(self) -> None:
        keys = ["first", "second", "third"]
        for key in keys:
            self.client.uploaders.ensure(uploaders=[{"key": key, "name": key}])
        self.assertEqual([preset["key"] for preset in self.client.uploaders.iter(page_size=1)], keys)
        newest = self.client.uploaders.list(sort="-createdAt", page_size=2)
        self.assertEqual([preset["key"] for preset in newest["items"]], ["third", "second"])
        self.assertTrue(newest["hasMore"])

    def test_settings_left_out_return_to_their_defaults_and_unchanged_settings_keep_the_revision(self) -> None:
        projects = self.client.projects
        changed = projects.replace_settings(settings={"blockUnmoderatedAssets": False, "humanReview": {"allowedSamplePercent": 5}})
        self.assertEqual((changed["revision"], changed["settings"]["blockUnmoderatedAssets"]), (2, False))
        self.assertEqual(changed["settings"]["humanReview"]["allowedSamplePercent"], 5)
        self.assertEqual(changed["settings"]["humanReview"]["restrictedSamplePercent"], 0)
        self.assertEqual(projects.replace_settings(settings=changed["settings"])["revision"], 2)
        reset = projects.replace_settings(settings={})
        self.assertEqual((reset["revision"], reset["settings"]["blockUnmoderatedAssets"]), (3, True))
        self.assertEqual(reset["settings"]["humanReview"]["allowedSamplePercent"], 0)

    def test_author_rules_and_signals_patch_member_by_member_onto_their_defaults(self) -> None:
        projects = self.client.projects
        initial = to_json(projects.retrieve_settings()["settings"])
        self.assertEqual(initial["authorRules"], {"enabled": False, "strikes": 3, "windowDays": 30,
                                                  "status": "watched", "durationDays": 7})
        self.assertEqual(initial["authorSignals"], {
            "velocity": {"enabled": False, "uploads": 30, "windowMinutes": 10, "effect": "watch", "durationDays": 1},
            "repetition": {"enabled": True, "copies": 5, "windowHours": 24, "acrossAuthors": False,
                           "effect": "watch", "durationDays": 7}})
        projects.update_settings(settings={"author_rules": {"enabled": True, "strikes": 2}})
        patched = projects.update_settings(settings={"author_signals": {"velocity": {"enabled": True, "uploads": 5}}})
        self.assertEqual(self.client.requests[-1].body,
                         {"settings": {"authorSignals": {"velocity": {"enabled": True, "uploads": 5}}}})
        expected = json.loads(json.dumps(initial))
        expected["authorRules"].update(enabled=True, strikes=2)
        expected["authorSignals"]["velocity"].update(enabled=True, uploads=5)
        self.assertEqual((patched["revision"], to_json(patched["settings"])), (3, expected))
        # ``None`` returns them to their defaults.
        cleared = projects.update_settings(settings={"author_rules": None, "author_signals": None})
        self.assertEqual((cleared["revision"], to_json(cleared["settings"])), (4, initial))

    def test_the_indexing_budget_is_sent_beside_the_settings(self) -> None:
        self.client.projects.replace_settings(settings={"aiMediaSearchEnabled": True}, search_indexing_budget_units=12)
        self.assertEqual(self.client.requests[-1].body, {"settings": {"aiMediaSearchEnabled": True},
                                                         "searchIndexingBudgetUnits": 12})

    def test_retrieve_usage_returns_period_totals_validates_period_and_records_requests(self) -> None:
        clock = [1_760_000_000_000]  # 2025-10-09T08:53:20Z
        mock = MockCalmLensServerClient(mock_options={"now": lambda: clock[0]})
        mock.assets.classify(name="pic.png", content={"data": b"png", "type": "image/png"})

        month = mock.projects.retrieve_usage()
        self.assertEqual(month.project_id, mock.project_id)
        self.assertEqual(month.period.kind, "month")
        self.assertEqual(month.updated_at, clock[0])
        by_meter = {m.meter: m for m in month.meters}
        self.assertEqual(by_meter["image_classification"].quantity, 1)
        self.assertEqual(by_meter["image_classification"].daily[0].date, "2025-10-09")
        self.assertEqual(by_meter["image_classification"].daily[0].quantity, 1)

        year = mock.projects.retrieve_usage(period="year")
        self.assertEqual((year.period.kind, year.period.end), ("year", clock[0]))
        self.assertLess(year.period.start, month.period.start)
        self.assertEqual(mock.requests[-1].path, f"/projects/{mock.project_id}/usage")
        self.assertEqual(mock.requests[-1].query, {"period": "year"})

        with self.assertRaises(CalmLensAPIError) as invalid:
            mock.projects.retrieve_usage(period="week")  # type: ignore[arg-type]
        self.assertEqual(invalid.exception.code, error_codes.VALIDATION_INVALID_REQUEST)
        self.assertEqual([(i["path"], i["code"]) for i in invalid.exception.details["issues"]],
                         [("period", "validation/invalid-value")])

        with self.assertRaises(CalmLensAPIError) as unknown:
            mock.projects.retrieve_usage(options={"extra_query": {"extra": "1"}})
        self.assertEqual(unknown.exception.code, error_codes.VALIDATION_INVALID_REQUEST)
        self.assertEqual([(i["path"], i["code"]) for i in unknown.exception.details["issues"]],
                         [("", "validation/unknown-field")])

        mock.fail_next_request("transport-error", operation="projects.retrieveUsage")
        with self.assertRaises(CalmLensConnectionError) as failed:
            mock.projects.retrieve_usage()
        self.assertEqual(failed.exception.code, error_codes.SDK_TRANSPORT_ERROR)

    def test_overlay_text_allows_latin_extended_a_and_newlines(self) -> None:
        url = self.client.cdn.get_asset_url(
            asset_id="ast_1",
            transform={"overlays": [{"text": "Łódź\nLine 2"}]},
        )
        self.assertIn("overlays.0.text=", url)

    def test_ensuring_fields_replaces_by_id_and_keeps_the_others_in_order(self) -> None:
        fields = self.client.metadata_fields
        user = {"id": "userId", "title": "User", "type": "string", "icon": "user", "color": "#2563eb"}
        order = {"id": "orderId", "title": "Order", "type": "string", "icon": "tag", "color": "#16a34a"}
        self.assertEqual(fields.ensure(fields=[user, order])["revision"], 2)
        renamed = {**user, "title": "Account"}
        region = {"id": "region", "title": "Region", "type": "string", "icon": "tag", "color": "#16a34a"}
        result = fields.ensure(fields=[region, renamed])
        self.assertEqual(to_json(result["fields"]), [renamed, order, region])
        self.assertEqual(result["revision"], 3)
        self.assertEqual(fields.ensure(fields=[order])["revision"], 3)

    def test_deleting_a_field_with_a_stale_revision_keeps_it(self) -> None:
        fields = self.client.metadata_fields
        fields.ensure(fields=[{"id": "userId", "title": "User", "type": "string", "icon": "user", "color": "#2563eb"}])
        with self.assertRaises(CalmLensAPIError) as raised:
            fields.delete(field_id="userId", revision=1)
        self.assertEqual(raised.exception.code, error_codes.PROJECT_SETTINGS_REVISION_CONFLICT)
        self.assertEqual([field["id"] for field in fields.list()["fields"]], ["userId"])
        self.assertIsNone(fields.delete(field_id="userId", revision=2))
        self.assertEqual(fields.list()["fields"], [])

    def test_failures_target_the_configuration_operations(self) -> None:
        self.client.fail_next_request("usage/free-uploads-exhausted", operation="metadataFields.delete")
        self.assertEqual(self.client.metadata_fields.list()["fields"], [])
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.metadata_fields.delete(field_id="userId")
        self.assertEqual(raised.exception.code, "usage/free-uploads-exhausted")

    def test_uploaders_and_metadata_fields_crud_and_defaults(self) -> None:
        # Uploader create, retrieve, update, duplicate key & revision conflict.
        created = self.client.uploaders.create(key="avatars", name="Avatars")
        self.assertEqual((created.last_response.status, created.revision, created.key), (201, 1, "avatars"))
        self.assertEqual(self.client.uploaders.retrieve(uploader_id=created.id).id, created.id)
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.uploaders.create(key="avatars", name="Duplicate")
        self.assertEqual((raised.exception.code, raised.exception.status), (error_codes.UPLOADER_KEY_TAKEN, 409))
        updated = self.client.uploaders.update(uploader_id=created.id, revision=1, name="Member avatars")
        self.assertEqual((updated.revision, updated.name), (2, "Member avatars"))
        # Unchanged update keeps revision.
        self.assertEqual(self.client.uploaders.update(uploader_id=created.id, name="Member avatars").revision, 2)
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.uploaders.update(uploader_id=created.id, revision=1, name="Stale")
        self.assertEqual(raised.exception.code, error_codes.UPLOADER_REVISION_CONFLICT)

        # Metadata field create (defaults icon/color), retrieve, update, duplicate.
        field = self.client.metadata_fields.create(id="count", title="Count", type="number", description="Items")
        self.assertEqual((field.last_response.status, field.icon, field.color, field.description),
                         (201, "tag", "#64748b", "Items"))
        self.assertEqual(self.client.metadata_fields.retrieve(field_id="count").title, "Count")
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.metadata_fields.create(id="count", title="Dup", type="number")
        self.assertEqual((raised.exception.code, raised.exception.status),
                         (error_codes.METADATA_FIELD_ALREADY_EXISTS, 409))
        patched_field = self.client.metadata_fields.update(field_id="count", title="Total", description=None)
        self.assertEqual(patched_field.title, "Total")
        self.assertIsNone(patched_field.description)
        self.assertIsNone(self.client.metadata_fields.retrieve(field_id="count").description)

    def test_metadata_map_validation_alt_text_batch_visibility_search_cursor_events_and_signals(self) -> None:
        self.client.metadata_fields.ensure(fields=[
            {"id": "title", "title": "Title", "type": "string"},
            {"id": "views", "title": "Views", "type": "number"},
            {"id": "verified", "title": "Verified", "type": "boolean"},
            {"id": "publishedAt", "title": "Published", "type": "date"},
            {"id": "sourceUrl", "title": "Source", "type": "url"},
        ])

        # Asset create with valid metadata map and alt_text.
        a1 = self.client.assets.create(
            name="hero.png",
            content={"data": b"png", "type": "image/png"},
            alt_text="  Hero banner  ",
            metadata={"title": "Main", "views": 42, "verified": True,
                      "publishedAt": "2026-01-15T10:30:00Z", "sourceUrl": "https://example.com/a",
                      "ignored": None},
        )
        a2 = self.client.assets.classify(
            name="hero-two.png",
            content={"data": b"png2", "type": "image/png"},
            alt_text="Second hero",
            metadata={"title": "Alt"},
        )
        self.assertEqual((a1.alt_text, a2.alt_text), ("Hero banner", "Second hero"))
        self.assertEqual(a1.metadata, {"title": "Main", "views": 42, "verified": True,
                                       "publishedAt": "2026-01-15T10:30:00Z", "sourceUrl": "https://example.com/a"})

        # Declared field type enforcement on create, update, and batch update-metadata.
        bad_metadata_cases = [
            ({"views": "42"}, "validation/invalid-type"),
            ({"views": True}, "validation/invalid-type"),
            ({"verified": "true"}, "validation/invalid-type"),
            ({"publishedAt": "not-a-date"}, "validation/invalid-value"),
            ({"sourceUrl": "ftp://example.com/file"}, "validation/invalid-value"),
        ]
        for bad_meta, expected_code in bad_metadata_cases:
            with self.subTest(bad_meta=bad_meta), self.assertRaises(CalmLensAPIError) as raised:
                self.client.assets.create(name="bad.txt", content={"plainText": "hi"}, metadata=bad_meta)
            self.assertEqual(raised.exception.details["issues"][0]["code"], expected_code)
            with self.subTest(update=bad_meta), self.assertRaises(CalmLensAPIError) as raised:
                self.client.assets.update(asset_id=a1.id, metadata=bad_meta)
            self.assertEqual(raised.exception.details["issues"][0]["code"], expected_code)

        # Batch update-metadata with None deletes key; set-visibility changes visibility.
        self.client.assets.batch(asset_ids=[a1.id], operation="update-metadata",
                                 metadata={"views": 99, "verified": None})
        self.client.assets.batch(asset_ids=[a1.id, a2.id], operation="set-visibility", visibility="public")
        refreshed = self.client.assets.retrieve(asset_id=a1.id)
        self.assertEqual(refreshed.visibility, "public")
        self.assertEqual(refreshed.metadata, {"title": "Main", "views": 99,
                                              "publishedAt": "2026-01-15T10:30:00Z", "sourceUrl": "https://example.com/a"})
        self.assertEqual(self.client.assets.update(asset_id=a1.id, metadata=None).metadata, {})

        # Legacy [{ id, value }] metadata arrays normalize on create (raw & multipart), update, and batch.
        legacy = self.client.assets.create(
            name="legacy.txt",
            content={"plainText": "hello"},
            metadata=[
                {"id": "title", "value": "First"},
                {"id": "title", "value": "Legacy"},
                {"id": "views", "value": 7},
                {"id": "ignored", "value": None},
            ],
        )
        self.assertEqual(legacy.metadata, {"title": "Legacy", "views": 7})

        part_legacy = self.client.assets.create(
            name="legacy-part.txt",
            part={"data": b"part", "type": "text/plain", "isFinal": True},
            metadata=[{"id": "title", "value": "Part"}, {"id": "ignored", "value": None}],
        )
        self.assertEqual(part_legacy.metadata, {"title": "Part"})

        legacy_updated = self.client.assets.update(
            asset_id=legacy.id,
            metadata=[{"id": "title", "value": "Updated"}, {"id": "views", "value": None}],
        )
        self.assertEqual(legacy_updated.metadata, {"title": "Updated"})

        self.client.assets.batch(
            asset_ids=[legacy.id],
            operation="update-metadata",
            metadata=[{"id": "title", "value": None}, {"id": "views", "value": 12}],
        )
        self.assertEqual(self.client.assets.retrieve(asset_id=legacy.id).metadata, {"views": 12})

        # Declared field type enforcement applies to normalized legacy metadata arrays too.
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.assets.create(
                name="bad-legacy.txt",
                content={"plainText": "hi"},
                metadata=[{"id": "views", "value": "not-a-number"}],
            )
        self.assertEqual(raised.exception.details["issues"][0], {
            "path": "metadata.views",
            "message": "Expected a finite number for views",
            "code": "validation/invalid-type",
        })

        # Structural validation for metadata maps, legacy arrays, and batch update-metadata.
        invalid_shapes: list[tuple[Any, str, str]] = [
            ("x", "metadata", "validation/invalid-value"),
            (5, "metadata", "validation/invalid-value"),
            (True, "metadata", "validation/invalid-value"),
            (["x"], "metadata.0", "validation/invalid-type"),
            ([{"value": 1}], "metadata.0.id", "validation/invalid-type"),
            ([{"id": 1, "value": 1}], "metadata.0.id", "validation/invalid-type"),
            ([{"id": "", "value": 1}], "metadata.0.id", "validation/invalid-value"),
            ([{"id": "a" * 256, "value": 1}], "metadata.0.id", "validation/invalid-value"),
            ([{"id": "ok"}], "metadata.0.value", "validation/invalid-value"),
            ([{"id": f"k{i}", "value": i} for i in range(101)], "metadata", "validation/too-big"),
            ({f"k{i}": i for i in range(101)}, "metadata", "validation/too-big"),
            ([{"id": "big", "value": "x" * 16_500}], "metadata", "validation/too-big"),
            ({"big": "x" * 16_500}, "metadata", "validation/too-big"),
        ]
        for bad_shape, expected_path, expected_code in invalid_shapes:
            with self.subTest(shape=expected_path, code=expected_code), self.assertRaises(CalmLensAPIError) as raised:
                self.client.assets.create(name="bad-shape.txt", content={"plainText": "hi"}, metadata=bad_shape)
            self.assertEqual(raised.exception.details["issues"][0]["path"], expected_path)
            self.assertEqual(raised.exception.details["issues"][0]["code"], expected_code)

        for batch_bad, expected_code in [(None, "validation/invalid-value"), ([], "validation/too-small"), ({}, "validation/too-small")]:
            with self.subTest(batch_bad=batch_bad), self.assertRaises(CalmLensAPIError) as raised:
                self.client.assets.batch(asset_ids=[legacy.id], operation="update-metadata", metadata=batch_bad)  # type: ignore[arg-type]
            self.assertEqual(raised.exception.details["issues"][0]["path"], "metadata")
            self.assertEqual(raised.exception.details["issues"][0]["code"], expected_code)

        # Unscoped timeline route works & fail_next_request targets assets.listTimeline.
        self.assertEqual(self.client.assets.list_timeline(asset_id=a1.id).items, [])
        self.client.fail_next_request("usage/free-uploads-exhausted", operation="assets.listTimeline")
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.assets.list_timeline(asset_id=a1.id)
        self.assertEqual(raised.exception.code, "usage/free-uploads-exhausted")

        # Search cursor pagination & filters.
        page1 = self.client.assets.search(query="hero", page_size=1, accept="image/*")
        self.assertEqual((len(page1.items), page1.has_more, page1.next_cursor is not None), (1, True, True))
        page2 = self.client.assets.search(query="hero", page_size=1, accept="image/*", cursor=page1.next_cursor)  # type: ignore[arg-type]
        self.assertEqual((len(page2.items), page2.has_more, page2.next_cursor), (1, False, None))
        self.assertNotEqual(page1.items[0].asset.id, page2.items[0].asset.id)
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.assets.search(query="other", cursor=page1.next_cursor)  # type: ignore[arg-type]
        self.assertEqual(raised.exception.code, error_codes.CURSOR_INVALID)

        # Search decision filter & cursor isolation.
        pending_a = self.client.assets.create(name="dec-pending-1", content={"plainText": "decfilter"})
        pending_b = self.client.assets.create(name="dec-pending-2", content={"plainText": "decfilter"})
        allowed_a = self.client.assets.classify(name="dec-allowed", content={"plainText": "decfilter"})
        self.assertEqual([item.asset.id for item in self.client.assets.search(query="decfilter", decision="allowed").items], [allowed_a.id])
        self.assertEqual(self.client.assets.search(query="decfilter", decision="blocked").items, [])
        dec_p1 = self.client.assets.search(query="decfilter", decision="pending", page_size=1)
        self.assertEqual((len(dec_p1.items), dec_p1.has_more, dec_p1.next_cursor is not None), (1, True, True))
        dec_p2 = self.client.assets.search(query="decfilter", decision="pending", page_size=1, cursor=dec_p1.next_cursor)  # type: ignore[arg-type]
        self.assertEqual({dec_p1.items[0].asset.id, dec_p2.items[0].asset.id}, {pending_a.id, pending_b.id})
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.assets.search(query="decfilter", decision="allowed", page_size=1, cursor=dec_p1.next_cursor)  # type: ignore[arg-type]
        self.assertEqual(raised.exception.code, error_codes.CURSOR_INVALID)
        with self.assertRaises(CalmLensAPIError) as raised:
            self.client.assets.search(query="decfilter", decision="invalid")  # type: ignore[arg-type]
        self.assertEqual(raised.exception.details["issues"][0]["code"], "validation/invalid-value")

        # events.list defaults to since=0 when neither cursor nor since is supplied.
        self.assertGreaterEqual(len(self.client.events.list().items), 2)

        # authors.list_signals validates page_size 1..100.
        self.client.assets.classify(name="authored.txt", content={"plainText": "hi"}, author_id="author-1")
        self.assertEqual(self.client.authors.list_signals(author_id="author-1", page_size=10).items, [])
        for bad_limit, code in ((0, "validation/too-small"), (101, "validation/too-big")):
            with self.assertRaises(CalmLensAPIError) as raised:
                self.client.authors.list_signals(author_id="author-1", page_size=bad_limit)
            self.assertEqual(raised.exception.details["issues"][0]["code"], code)

    def test_bundle_aggregates_child_decisions_and_regions(self) -> None:
        from calmlens.testing import mock_decision

        def moderate(inp):
            if inp.asset.name == "bad.png":
                return mock_decision("blocked").flag("sexual", 0.91).region("DE", "purged", "de-netzwerk")
            return mock_decision("allowed").region("DE", "limited", "de-soft")

        mock = MockCalmLensServerClient(mock_options={"moderate": moderate})
        bundle = mock.assets.create(type="bundle", name="post")
        mock.assets.create(parent_id=bundle.id, name="ok.png", content={"data": b"ok", "type": "image/png"})
        mock.assets.create(parent_id=bundle.id, name="bad.png", content={"data": b"bad", "type": "image/png"})
        mock.assets.complete_bundle(asset_id=bundle.id)
        settled = mock.complete_processing(bundle.id)
        self.assertEqual(settled.classification.moderation.decision, "blocked")
        self.assertEqual(settled.classification.moderation.flagged_categories, ["sexual"])
        self.assertEqual([(r.region, r.status) for r in settled.classification.moderation.regions], [("DE", "purged")])

        auto_mock = MockCalmLensServerClient(mock_options={"complete_processing": True, "moderate": moderate})
        auto_bundle = auto_mock.assets.create(type="bundle", name="post")
        auto_mock.assets.create(parent_id=auto_bundle.id, name="ok.png", content={"data": b"ok", "type": "image/png"})
        auto_mock.assets.create(parent_id=auto_bundle.id, name="bad.png", content={"data": b"bad", "type": "image/png"})
        done = auto_mock.assets.complete_bundle(asset_id=auto_bundle.id)
        self.assertEqual(done.classification.moderation.decision, "blocked")
        self.assertEqual(done.classification.moderation.flagged_categories, ["sexual"])

    def test_bundle_propagates_pending_review(self) -> None:
        from calmlens.testing import mock_decision

        def moderate_mixed(inp):
            if inp.asset.name == "sampled.png":
                return mock_decision("allowed").pending_review("sampled")
            if inp.asset.name == "spam.png":
                return mock_decision("limited").flag("spam", 0.7).pending_review("uncertain", ["spam"])
            if inp.asset.name == "hate-sexual.png":
                return mock_decision("limited").flag("hate", 0.7).pending_review("uncertain", ["hate", "sexual"])
            return mock_decision("allowed")

        mock = MockCalmLensServerClient(mock_options={"complete_processing": True, "moderate": moderate_mixed})
        bundle = mock.assets.create(type="bundle", name="post")
        mock.assets.create(parent_id=bundle.id, name="sampled.png", content={"data": b"a", "type": "image/png"})
        mock.assets.create(parent_id=bundle.id, name="spam.png", content={"data": b"b", "type": "image/png"})
        mock.assets.create(parent_id=bundle.id, name="hate-sexual.png", content={"data": b"c", "type": "image/png"})
        done = mock.assets.complete_bundle(asset_id=bundle.id)
        review = done.classification.moderation.pending_review
        assert review is not None
        self.assertEqual(review.reason, "uncertain")
        self.assertEqual(review.uncertain_categories, ["sexual", "hate", "spam"])

        def moderate_sampled(inp):
            if inp.asset.name == "sampled.png":
                return mock_decision("allowed").pending_review("sampled")
            return mock_decision("allowed")

        sampled_mock = MockCalmLensServerClient(mock_options={"moderate": moderate_sampled})
        sampled_bundle = sampled_mock.assets.create(type="bundle", name="post")
        sampled_mock.assets.create(parent_id=sampled_bundle.id, name="ok.png", content={"data": b"a", "type": "image/png"})
        sampled_mock.assets.create(parent_id=sampled_bundle.id, name="sampled.png", content={"data": b"b", "type": "image/png"})
        sampled_mock.assets.complete_bundle(asset_id=sampled_bundle.id)
        settled = sampled_mock.complete_processing(sampled_bundle.id)
        sampled_review = settled.classification.moderation.pending_review
        assert sampled_review is not None
        self.assertEqual(sampled_review.reason, "sampled")
        self.assertEqual(sampled_review.uncertain_categories, [])

    def test_cdn_normalizes_leading_at_in_lens(self) -> None:
        mock = MockCalmLensServerClient(mock_options={"now": lambda: 1_700_000_000_000})
        bare = mock.cdn.get_asset_url(asset_id="ast_1", lens="thumb")
        prefixed = mock.cdn.get_asset_url(asset_id="ast_1", lens="@thumb")
        self.assertEqual(bare, prefixed)
        self.assertTrue(bare.endswith("/rendered/@thumb"))

        bare_signed = mock.cdn.sign_asset_url(asset_id="ast_1", lens="thumb", expires_in=60)
        at_signed = mock.cdn.sign_asset_url(asset_id="ast_1", lens="@thumb", expires_in=60)
        self.assertEqual(bare_signed.url, at_signed.url)

        for bad in ("@", ""):
            with self.assertRaises(CalmLensInvalidArgumentError):
                mock.cdn.get_asset_url(asset_id="ast_1", lens=bad)
            with self.assertRaises(CalmLensInvalidArgumentError):
                mock.cdn.sign_asset_url(asset_id="ast_1", lens=bad)

    def test_threads_list_keys_and_import_thread_status(self) -> None:
        mock = MockCalmLensServerClient()
        mock.discussions.import_posts(posts=[
            {"id": "p1", "thread": {"key": "alpha", "status": "closed"},
             "author": {"id": "u1", "name": "A"}, "body": "one", "createdAt": 1_700_000_000_000},
            {"id": "p2", "thread": {"key": "beta"},
             "author": {"id": "u1", "name": "A"}, "body": "two", "createdAt": 1_700_000_001_000},
            {"id": "p3", "thread": {"key": "gamma", "status": "open"},
             "author": {"id": "u1", "name": "A"}, "body": "three", "createdAt": 1_700_000_002_000},
        ])
        page = mock.threads.list(keys=["alpha", "gamma"])
        self.assertEqual({t.key: t.status for t in page.items}, {"gamma": "open", "alpha": "closed"})
        self.assertEqual(mock.requests[-1].query, {"keys": "alpha,gamma"})
        self.assertEqual([(t.visibility, t.members) for t in page.items], [("public", []), ("public", [])])

    def test_thread_conflicts_name_the_thread_and_check_privacy_before_the_revision(self) -> None:
        mock = MockCalmLensServerClient()
        chat = mock.threads.create(key="chat-1", visibility="private", members=["ada", "ben"])
        mock.threads.create(key="chat-2", visibility="private", members=["ada"])
        article = mock.threads.create(key="article-1")
        with self.assertRaises(CalmLensError) as raised:
            mock.threads.create(key="chat-1")
        self.assertEqual((raised.exception.code, raised.exception.details["threadId"]), ("thread/already-exists", chat.id))
        with self.assertRaises(CalmLensError) as raised:
            mock.threads.update(thread_id=article.id, members=["ada"], revision=9)
        self.assertEqual(raised.exception.code, "thread/not-private")
        with self.assertRaises(CalmLensError) as raised:
            mock.threads.update(thread_id=chat.id, members=["ada"], revision=9)
        self.assertEqual(raised.exception.code, "thread/changed")
        cursor = mock.threads.list(member_id="ada", page_size=1).next_cursor
        assert cursor is not None
        self.assertEqual([t.id for t in mock.threads.list(member_id="ada", page_size=1, cursor=cursor).items], [chat.id])
        with self.assertRaises(CalmLensError) as raised:
            mock.threads.list(member_id="ben", page_size=1, cursor=cursor)
        self.assertEqual(raised.exception.code, "cursor/invalid")

    def test_plaintext_document_serves_rendered_utf8_without_model_rendered_field(self) -> None:
        mock = MockCalmLensServerClient()
        note = mock.assets.classify(
            name="note.md",
            content={"plain_text": "Hello, world!", "type": "text/markdown; charset=iso-8859-1"},
            processing_options={"retainContent": True},
            visibility="private",
        )
        self.assertEqual(note.type, "plaintext-document")
        self.assertIsNone(note.content.rendered)

        signed = mock.cdn.sign_asset_url(asset_id=note.id, resource="rendered")
        with mock.fetch_cdn(signed.url) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.content_type, "text/markdown; charset=utf-8")
            self.assertEqual(response.read(), b"Hello, world!")

        public_note = mock.assets.classify(
            name="public.txt",
            content={"plain_text": "Public note", "type": "text/plain"},
            processing_options={"retainContent": True},
            visibility="public",
        )
        with mock.cdn.serve(asset_id=public_note.id, resource="rendered") as served:
            self.assertEqual(served.status, 200)
            self.assertEqual(served.content_type, "text/plain; charset=utf-8")
            self.assertEqual(served.read(), b"Public note")

        with mock.cdn.serve(asset_id=public_note.id, resource="rendered", transform="width=10") as rejected:
            self.assertEqual(rejected.status, 400)
            self.assertEqual(json.loads(rejected.read())["code"], error_codes.TRANSFORM_INVALID)

        with mock.cdn.serve(asset_id=public_note.id, resource="preview") as preview:
            self.assertEqual(preview.status, 404)
            self.assertEqual(json.loads(preview.read())["code"], error_codes.ASSET_NO_RENDERED_VERSION)


if __name__ == "__main__":
    unittest.main()
