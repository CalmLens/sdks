import json
import unittest

from calmlens import (CalmLensWebhookVerificationError, error_codes, parse_webhook_event,
                      to_webhook_event_payload, verify_webhook_signature)
from calmlens.webhooks import create_webhook_signature_header

# Shared test vector (packages/sdk-contract/README.md).
SECRET, TIMESTAMP, BODY = "key", "1700000000", "{}"
SIGNATURE = "v1=9d713ed406bb7076d4123f0dc2c39d2df5c654ed4b0cd56b52c8b4c940bd63ae"
NOW = 1700000000


def verify(payload=BODY, signature=SIGNATURE, timestamp=TIMESTAMP, secret=SECRET, **options):
    options.setdefault("now", NOW)
    return verify_webhook_signature(payload, signature=signature, timestamp=timestamp, secret=secret, **options)


class WebhookTests(unittest.TestCase):
    def test_accepts_bytes_payloads_and_integer_timestamps(self):
        self.assertTrue(verify(payload=b"{}", timestamp=1700000000))
        self.assertTrue(verify(payload=bytearray(b"{}")))
        self.assertTrue(verify(payload=memoryview(b"{}")))

    def test_rejects_python_values_that_are_not_headers(self):
        # Python values the shared verification cases cannot express.
        for options in (
            {"signature": None}, {"signature": "v1=" + "é" * 64}, {"timestamp": None}, {"timestamp": True},
            # Digits from other scripts, which int() would accept.
            {"timestamp": "١٧٠٠٠٠٠٠٠٠"},
            {"timestamp": "１７００００００００"},
        ):
            with self.subTest(**{k: repr(v) for k, v in options.items()}):
                self.assertFalse(verify(**options))

    def test_parsed_payloads_are_rejected(self):
        # Re-serialising parsed JSON changes bytes (Python writes 1e-07 where JS wrote 1e-7).
        body = '{"score":1e-7}'
        signature = create_webhook_signature_header(body, TIMESTAMP, SECRET)
        self.assertTrue(verify(payload=body, signature=signature))
        for parsed in ({}, json.loads(body), [1], None, 5):
            with self.subTest(parsed=parsed), self.assertRaises(TypeError):
                verify(payload=parsed, signature=signature)
        with self.assertRaises(TypeError):
            parse_webhook_event(json.loads(body), signature=signature, timestamp=TIMESTAMP, secret=SECRET, now=NOW)

    def test_arguments_after_the_payload_are_keyword_only(self):
        with self.assertRaises(TypeError):
            verify_webhook_signature(BODY, SIGNATURE, TIMESTAMP, SECRET)  # type: ignore[misc]

    def test_payload_is_the_listed_event_without_other_fields(self):
        event = {"id": "evt_1", "projectId": "project-1", "type": "asset.allowed", "severity": "low",
                 "title": "Asset allowed", "description": None, "resource": {"kind": "asset", "id": "asset_1", "sequence": 3},
                 "actor": {"type": "automated", "id": None},
                 "facts": [{"key": "flagged-categories", "value": []}], "createdAt": 1760000000000}
        # Events carry no asset: a stored row's own ``asset`` stays out of the payload too.
        stored = {**event, "asset": {"id": "asset_1"}, "userId": "user-1", "notify": True, "readAt": 1, "updatedAt": 2}
        self.assertEqual(to_webhook_event_payload(stored), event)  # type: ignore[arg-type]

    def test_parse_webhook_event_names_missing_or_invalid_fields(self) -> None:
        base = {
            "id": "evt_1",
            "projectId": "project-1",
            "type": "asset.allowed",
            "severity": "low",
            "title": "Asset allowed",
            "description": None,
            "resource": {"kind": "asset", "id": "asset_1", "sequence": 3},
            "facts": [{"key": "flagged-categories", "value": []}],
            "createdAt": 1760000000000,
        }
        cases: list[tuple[str, object, str]] = [
            ("non-object", [], "event object"),
            ("missing-id", {k: v for k, v in base.items() if k != "id"}, "'id'"),
            ("invalid-id", {**base, "id": 1}, "'id'"),
            ("missing-type", {k: v for k, v in base.items() if k != "type"}, "'type'"),
            ("missing-projectId", {k: v for k, v in base.items() if k != "projectId"}, "'projectId'"),
            ("missing-createdAt", {k: v for k, v in base.items() if k != "createdAt"}, "'createdAt'"),
            ("bool-createdAt", {**base, "createdAt": True}, "'createdAt'"),
            ("invalid-severity", {**base, "severity": None}, "'severity'"),
            ("invalid-title", {**base, "title": 1}, "'title'"),
            ("invalid-description", {**base, "description": 1}, "'description'"),
            ("invalid-resource", {**base, "resource": "asset_1"}, "'resource'"),
            ("missing-resource-id", {**base, "resource": {"kind": "asset", "sequence": 3}}, "'resource.id'"),
            ("invalid-resource-sequence", {**base, "resource": {"kind": "asset", "id": "a", "sequence": "3"}}, "'resource.sequence'"),
            ("invalid-facts", {**base, "facts": {"key": "k", "value": 1}}, "'facts'"),
            ("invalid-fact-entry", {**base, "facts": ["k"]}, "'facts[0]'"),
            ("missing-fact-key", {**base, "facts": [{"value": 1}]}, "'facts[0].key'"),
            ("missing-fact-value", {**base, "facts": [{"key": "k"}]}, "'facts[0].value'"),
            ("invalid-fact-url", {**base, "facts": [{"key": "k", "value": 1, "url": 1}]}, "'facts[0].url'"),
        ]
        for name, payload, expected_field in cases:
            raw = json.dumps(payload)
            sig = create_webhook_signature_header(raw, TIMESTAMP, SECRET)
            with self.subTest(name=name):
                with self.assertRaises(CalmLensWebhookVerificationError) as raised:
                    parse_webhook_event(raw, signature=sig, timestamp=TIMESTAMP, secret=SECRET, now=NOW)
                self.assertEqual(raised.exception.code, error_codes.SDK_INVALID_WEBHOOK_PAYLOAD)
                self.assertIn(expected_field, str(raised.exception))


if __name__ == "__main__":
    unittest.main()
