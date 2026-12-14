package calmlens

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestWebhookTimestampFarInTheFutureDoesNotOverflow(t *testing.T) {
	// 18446744074 seconds is 2^64 nanoseconds plus 0.29s: as a time.Duration it wraps to 0.29s.
	body := []byte("{}")
	timestamp := "20146744074"
	signature := SignWebhookPayload(body, 20146744074, "key")
	if VerifyWebhookSignature(body, signature, timestamp, "key", WithNow(time.Unix(1700000000, 0))) {
		t.Fatal("timestamp thousands of years away accepted")
	}
}

func signedRequest(t *testing.T, body string, now time.Time) *http.Request {
	t.Helper()
	req := httptest.NewRequest("POST", "/webhooks", strings.NewReader(body))
	req.Header.Set(WebhookTimestampHeader, strconv.FormatInt(now.Unix(), 10))
	req.Header.Set(WebhookSignatureHeader, SignWebhookPayload([]byte(body), now.Unix(), "secret"))
	return req
}

func TestParseAndVerifyWebhookRequest(t *testing.T) {
	now := time.Unix(1760000000, 0)
	body := `{"id": "event-1", "type": "asset.blocked", "createdAt": 1760000000000, "projectId": "p", "severity": "low", "title": "t", "description": null, "resource": {"kind": "asset", "id": "a", "sequence": 2}, "facts": [{"key": "limit", "value": 9007199254740993}, {"key": "test", "value": true}]}`
	req := signedRequest(t, body, now)
	event, err := VerifyWebhookRequest(req, "secret", WithNow(now))
	if err != nil || event.ID != "event-1" || event.Resource.Kind != EventResourceKindAsset || event.Resource.ID != "a" || event.Resource.Sequence != 2 || !event.Facts.IsTest() {
		t.Fatal(event, err)
	}
	if limit, ok := event.Facts[0].Int64(); !ok || limit != 9007199254740993 {
		t.Fatal("fact lost integer precision", event.Facts[0])
	}
	if again, _ := io.ReadAll(req.Body); string(again) != body {
		t.Fatal("body not restored for later handlers")
	}
	tampered := signedRequest(t, body, now)
	tampered.Body = io.NopCloser(strings.NewReader(strings.Replace(body, "event-1", "event-2", 1)))
	if _, err = VerifyWebhookRequest(tampered, "secret", WithNow(now)); CodeOf(err) != CodeSDKInvalidWebhookSignature {
		t.Fatal(err)
	}
	if _, err = VerifyWebhookRequest(signedRequest(t, body, now), "secret", WithNow(now), WithMaxBodyBytes(10)); CodeOf(err) != CodeSDKInvalidWebhookPayload {
		t.Fatal("oversized body accepted", err)
	}
	notEvent := signedRequest(t, `{"hello":1}`, now)
	if _, err = VerifyWebhookRequest(notEvent, "secret", WithNow(now)); CodeOf(err) != CodeSDKInvalidWebhookPayload {
		t.Fatal(err)
	}
	if _, err = ParseWebhookEvent([]byte(body), "", "", "", WithNow(now)); CodeOf(err) != CodeSDKInvalidWebhookSignature {
		t.Fatal("empty secret accepted", err)
	}
}

func TestToWebhookEventPayloadNormalizesNilFactsForVerification(t *testing.T) {
	now := time.Unix(1760000000, 0)
	built := Event{
		ID:        "evt_123",
		ProjectID: "proj_123",
		Type:      EventAssetAllowed,
		CreatedAt: now.UnixMilli(),
		Resource: &EventResource{
			Kind:     EventResourceKindAsset,
			ID:       "asset_123",
			Sequence: 1,
		},
	}
	payload := ToWebhookEventPayload(built)
	ts := strconv.FormatInt(now.Unix(), 10)
	sig := SignWebhookPayload(payload.RawJSON(), now.Unix(), "secret")
	parsed, err := ParseWebhookEvent(payload.RawJSON(), sig, ts, "secret", WithNow(now))
	if err != nil {
		t.Fatalf("ToWebhookEventPayload produced unverifiable payload (%s): %v", string(payload.RawJSON()), err)
	}
	if parsed.ID != built.ID || len(parsed.Facts) != 0 {
		t.Fatalf("unexpected parsed event: %+v", parsed)
	}
}

func TestEventMarshalJSONNilAndPopulatedFactsRoundTripThroughVerifyWebhookRequest(t *testing.T) {
	now := time.Unix(1760000000, 0)
	built := Event{
		ID:        "evt_marshal_1",
		ProjectID: "proj_123",
		Type:      EventAssetAllowed,
		CreatedAt: now.UnixMilli(),
		Resource: &EventResource{
			Kind:     EventResourceKindAsset,
			ID:       "asset_123",
			Sequence: 1,
		},
	}

	for _, candidate := range []any{built, &built} {
		encoded, err := json.Marshal(candidate)
		if err != nil {
			t.Fatalf("json.Marshal(%T) failed: %v", candidate, err)
		}
		if !bytes.Contains(encoded, []byte(`"facts":[]`)) || bytes.Contains(encoded, []byte(`"facts":null`)) {
			t.Fatalf("expected \"facts\":[] in marshaled JSON, got: %s", string(encoded))
		}
		req := httptest.NewRequest("POST", "/webhooks", bytes.NewReader(encoded))
		for k, values := range CreateWebhookHeaders(encoded, "dlv_1", now.Unix(), "secret") {
			for _, v := range values {
				req.Header.Add(k, v)
			}
		}
		parsed, err := VerifyWebhookRequest(req, "secret", WithNow(now))
		if err != nil {
			t.Fatalf("VerifyWebhookRequest failed for %T (%s): %v", candidate, string(encoded), err)
		}
		if parsed.ID != built.ID || parsed.ProjectID != built.ProjectID || parsed.Type != built.Type || len(parsed.Facts) != 0 {
			t.Fatalf("unexpected round-tripped event: %+v", parsed)
		}
	}

	built.Facts = EventFacts{{Key: FactTest, Value: true}}
	withFacts, err := json.Marshal(built)
	if err != nil {
		t.Fatalf("json.Marshal with facts failed: %v", err)
	}
	req := httptest.NewRequest("POST", "/webhooks", bytes.NewReader(withFacts))
	for k, values := range CreateWebhookHeaders(withFacts, "dlv_2", now.Unix(), "secret") {
		for _, v := range values {
			req.Header.Add(k, v)
		}
	}
	parsed, err := VerifyWebhookRequest(req, "secret", WithNow(now))
	if err != nil {
		t.Fatalf("VerifyWebhookRequest with facts failed: %v", err)
	}
	if !parsed.Facts.IsTest() || len(parsed.Facts) != 1 {
		t.Fatalf("expected test fact after round-trip, got: %+v", parsed.Facts)
	}
}
