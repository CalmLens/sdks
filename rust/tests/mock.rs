mod common;
use calmlens::{
    models::*,
    testing::{create_mock_api_key, MockApiKeyGrant, MockOptions, MockResponse, MockServerClient},
    AttemptEvent, ErrorCode, ServerClient,
};
use common::{complete, typed};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

#[tokio::test]
async fn api_errors_have_a_message_and_queued_api_errors_their_status() {
    let mock = MockServerClient::new().unwrap();
    mock.enqueue_response(
        MockResponse::json(
            404,
            json!({"code":"asset/not-found","message":"Missing","requestId":"request-7","details":{"field":"id"}}),
        )
        .header("x-request-id", "request-7"),
    );
    let error = mock
        .assets()
        .retrieve(RetrieveAsset::new("missing"))
        .await
        .unwrap_err();
    // The fields themselves are in the shared client cases; these are the Rust accessors.
    assert!(error.is_not_found());
    assert_eq!(error.message(), "Missing");
    assert_eq!(error.to_string(), "[calmlens] Missing");

    // A queued API error uses the status the API sends with that code.
    mock.enqueue_api_error("folder/not-empty", "Folder is not empty");
    let error = mock
        .folders()
        .delete(FolderId::new("folder-1"))
        .await
        .unwrap_err();
    assert_eq!(
        (error.code(), error.status().map(|status| status.as_u16())),
        (&ErrorCode::FolderNotEmpty, Some(409))
    );
    assert_eq!(error.request_id(), Some("mock-request-2"));

    // Its body is the API's error body, whose requestId is the response's X-Request-Id.
    mock.enqueue_api_error("asset/not-found", "Asset not found");
    let response = mock
        .cdn()
        .serve(CdnRequest::new().asset_id("asset-1"))
        .await
        .unwrap();
    let request_id = response.headers()["x-request-id"]
        .to_str()
        .unwrap()
        .to_owned();
    let body: Value = serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
    assert_eq!(request_id, "mock-request-3");
    assert_eq!(
        (&body["code"], &body["requestId"], &body["details"]),
        (&json!("asset/not-found"), &json!(request_id), &json!({}))
    );

    // Codes this SDK does not know are kept as they are.
    mock.enqueue_api_error("billing/new-code", "New");
    let error = mock
        .folders()
        .list(ListFolders::default())
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::from("billing/new-code"));
    assert_eq!(error.status().map(|status| status.as_u16()), Some(400));

    // A known code parsed from its string gets its own status and is its variant.
    mock.enqueue_api_error(ErrorCode::from("server/internal-error"), "Internal");
    let error = mock
        .folders()
        .list(ListFolders::default())
        .await
        .unwrap_err();
    assert_eq!(error.status().map(|status| status.as_u16()), Some(500));
    assert_eq!(error.code(), &ErrorCode::ServerInternalError);
}

#[tokio::test]
async fn validation_happens_before_the_transport() {
    let mock = MockServerClient::new().unwrap();
    mock.enqueue(200, json!({"id":"one"}));
    // Content without a MIME type has nothing to name it by.
    let untyped = mock
        .assets()
        .create(SubmitAsset::new(
            "file.bin",
            Content::bytes(vec![1, 2, 3], ""),
        ))
        .await
        .unwrap_err();
    assert_eq!(untyped.code(), &ErrorCode::UploadUnsupportedType);
    assert_eq!(untyped.details().get("source"), Some(&json!("calmlens")));
    // A base64 part that doesn't decode on its own.
    let split = mock
        .assets()
        .upload_part(UploadPart::new(
            "asset-1",
            Content {
                payload: Payload::Base64("aGVsbG".into()),
                ..Content::text("")
            }
            .part(2, true),
        ))
        .await
        .unwrap_err();
    assert_eq!(split.code(), &ErrorCode::UploadPayloadInvalid);
    assert!(mock.requests().is_empty());
    assert_eq!(mock.remaining_responses(), 1);
}

/// Rules the API owns (names, text, types, part numbers and sizes) are left to it: each such
/// request is sent as given, for the API to answer.
#[tokio::test]
async fn upload_rules_the_api_owns_are_sent_to_it() {
    const MIB: usize = 1024 * 1024;
    let mock = MockServerClient::new().unwrap();
    for _ in 0..7 {
        mock.enqueue(
            200,
            Asset::new("one", AssetClassificationStatus::Queued, None),
        );
    }
    mock.assets()
        .classify(SubmitAsset::text(" "))
        .await
        .unwrap();
    assert_eq!(
        mock.last_request().unwrap().json().unwrap()["content"]["plainText"],
        json!(" ")
    );
    mock.assets()
        .create(SubmitAsset::new(
            "",
            Content::bytes(vec![1, 2, 3], "application/octet-stream"),
        ))
        .await
        .unwrap();
    let request = mock.last_request().unwrap();
    assert_eq!(
        request.query_param("contentType"),
        Some("application/octet-stream")
    );
    assert_eq!(common::upload_form(&request).0["name"], json!(""));
    mock.assets()
        .upload_part(UploadPart::new("asset-1", Content::text("x")))
        .await
        .unwrap();
    assert_eq!(
        mock.last_request().unwrap().query_param("partNumber"),
        Some("0")
    );
    // A first part numbered after 1.
    mock.assets()
        .create(SubmitAsset::multipart(
            "clip.mp4",
            Content::bytes(vec![0; 8], "video/mp4").part(2, false),
        ))
        .await
        .unwrap();
    assert_eq!(
        mock.last_request().unwrap().query_param("partNumber"),
        Some("2")
    );
    // A part under 5 MiB that is not the last.
    mock.assets()
        .upload_part(UploadPart::new(
            "asset-1",
            Content::bytes(vec![0; MIB], "video/mp4").part(2, false),
        ))
        .await
        .unwrap();
    let request = mock.last_request().unwrap();
    assert_eq!(
        (
            request.query_param("sizeInBytes"),
            request.query_param("isFinal")
        ),
        (Some("1048576"), Some("false"))
    );
    // An image part over 20 MiB.
    mock.assets()
        .create(SubmitAsset::multipart(
            "large.png",
            Content::bytes(vec![0; 21 * MIB], "image/png").part(1, false),
        ))
        .await
        .unwrap();
    assert_eq!(
        mock.last_request().unwrap().query_param("sizeInBytes"),
        Some("22020096")
    );
    // A declared PDF total over the API's limit for documents.
    mock.assets()
        .create(
            SubmitAsset::multipart(
                "doc.pdf",
                Content::bytes(vec![0; 8], "application/pdf").part(1, false),
            )
            .total_size_in_bytes(2001 * MIB as u64),
        )
        .await
        .unwrap();
    assert_eq!(
        mock.last_request().unwrap().query_param("totalSizeInBytes"),
        Some("2098200576")
    );
    assert_eq!(mock.requests().len(), 7);
    assert_eq!(mock.remaining_responses(), 0);
}

/// In-memory content is sent at its own length, leaving a differing declared size to the API; a
/// reader is sent at the size it was given, so a declared size must match it.
#[tokio::test]
async fn declared_payload_sizes_are_checked_for_first_and_later_parts() {
    let mock = MockServerClient::new().unwrap();
    for continuation in [false, true] {
        for declared in [5, 6] {
            for payload in [
                Payload::Text("hello".into()),
                Payload::Bytes(bytes::Bytes::from_static(b"hello")),
                Payload::Base64("aGVsbG8=".into()),
                Payload::Reader {
                    reader: Box::new(std::io::Cursor::new(b"hello")),
                    size: 5,
                },
            ] {
                let before = mock.requests().len();
                let reader = matches!(payload, Payload::Reader { .. });
                let sent = declared == 5 || !reader;
                if sent {
                    mock.enqueue(
                        200,
                        Asset::new(
                            "asset-1",
                            AssetClassificationStatus::Completed,
                            Some(AssetModerationDecision::Allowed),
                        ),
                    );
                }
                let part = Content {
                    payload,
                    size_in_bytes: Some(declared),
                    ..Content::text("")
                }
                .part(if continuation { 2 } else { 1 }, true);
                let result = if continuation {
                    mock.assets()
                        .upload_part(UploadPart::new("asset-1", part))
                        .await
                } else {
                    mock.assets()
                        .create(SubmitAsset::multipart("note.txt", part))
                        .await
                };
                if sent {
                    assert_eq!(result.unwrap().id, "asset-1");
                    let request = mock.last_request().unwrap();
                    if continuation {
                        assert_eq!(request.query_param("sizeInBytes"), Some("5"));
                        assert_eq!(request.body, b"hello");
                    } else if request.header("x-calmlens-upload").is_none() {
                        // A first text part is JSON, with its declared size beside it.
                        let body = request.json().unwrap();
                        assert_eq!(
                            (&body["part"]["plainText"], &body["sizeInBytes"]),
                            (&json!("hello"), &json!(declared))
                        );
                    } else {
                        assert_eq!(request.query_param("sizeInBytes"), Some("5"));
                        assert_eq!(common::upload_form(&request).1.body, b"hello");
                    }
                } else {
                    assert_eq!(result.unwrap_err().code(), &ErrorCode::UploadPayloadInvalid);
                    assert_eq!(mock.requests().len(), before);
                }
            }
        }
    }
    assert_eq!(mock.requests().len(), 14);
    assert_eq!(mock.remaining_responses(), 0);
}

/// Base64 content may be a data URL and may hold whitespace, ASCII or Unicode, which is dropped
/// before it is decoded.
#[tokio::test]
async fn base64_parts_drop_whitespace_and_a_data_url_prefix() {
    let mock = MockServerClient::new().unwrap();
    for encoded in [
        "aGVsbG8=",
        "data:text/plain;base64,aGVsbG8=",
        "aGVs bG8=",
        "aGVs\tbG8=",
        "aGVs\r\nbG8=\n",
        "aGVs\u{0B}bG8=",
        "aGVs\u{0C}bG8=",
        "aGVs\u{A0}bG8=",
        "aGVs\u{2028}bG8=",
    ] {
        mock.enqueue(
            200,
            Asset::new(
                "asset-1",
                AssetClassificationStatus::Completed,
                Some(AssetModerationDecision::Allowed),
            ),
        );
        let part = Content {
            payload: Payload::Base64(encoded.into()),
            ..Content::text("")
        }
        .part(2, true);
        mock.assets()
            .upload_part(UploadPart::new("asset-1", part))
            .await
            .unwrap_or_else(|error| panic!("{encoded:?}: {error}"));
        assert_eq!(mock.last_request().unwrap().body, b"hello", "{encoded:?}");
    }
}

#[tokio::test]
async fn mock_simulates_transport_failures() {
    let mock = MockServerClient::new().unwrap();
    mock.enqueue_timeout();
    mock.enqueue_transport_error("connection reset by peer");
    mock.enqueue(200, EventsPage::new(vec![], "c", false));
    let timeout = mock.events().list(ListEvents::default()).await.unwrap_err();
    assert!(timeout.is_timeout());
    let cause = std::error::Error::source(&timeout)
        .unwrap()
        .downcast_ref::<std::io::Error>()
        .unwrap();
    assert_eq!(cause.kind(), std::io::ErrorKind::TimedOut);
    let reset = mock
        .cdn()
        .serve(CdnRequest::new().asset_id("a"))
        .await
        .unwrap_err();
    assert_eq!(reset.code(), &ErrorCode::TransportError);
    assert!(mock.events().list(ListEvents::default()).await.is_ok());
    assert_eq!(mock.requests().len(), 3);
    assert_eq!(
        mock.events()
            .list(ListEvents::default())
            .await
            .unwrap_err()
            .code(),
        &"sdk/transport-error",
        "an empty queue never falls back to the network"
    );
}

#[tokio::test]
async fn binary_reader_and_stream_content_arrive_unchanged() {
    let data: Vec<u8> = (0..=255).collect();
    let mock = MockServerClient::new().unwrap();
    for _ in 0..3 {
        mock.enqueue(
            200,
            Asset::new("asset-1", AssetClassificationStatus::Processing, None),
        );
    }
    mock.assets()
        .create(SubmitAsset::new(
            "all-bytes.png",
            Content::bytes(data.clone(), "image/png"),
        ))
        .await
        .unwrap();
    mock.assets()
        .create(SubmitAsset::new(
            "reader.png",
            Content::reader(std::io::Cursor::new(data.clone()), 256, "image/png"),
        ))
        .await
        .unwrap();
    let chunks = data
        .chunks(100)
        .map(|chunk| Ok::<_, std::io::Error>(bytes::Bytes::copy_from_slice(chunk)))
        .collect::<Vec<_>>();
    mock.assets()
        .create(SubmitAsset::new(
            "stream.png",
            Content::stream(futures_util::stream::iter(chunks), 256, "image/png"),
        ))
        .await
        .unwrap();
    let names = ["all-bytes.png", "reader.png", "stream.png"];
    assert_eq!(mock.requests().len(), names.len());
    for (sent, name) in mock.requests().iter().zip(names) {
        let (options, file) = common::upload_form(sent);
        assert_eq!(options, json!({ "name": name }));
        assert_eq!(
            (file.content_type.as_str(), file.body),
            ("image/png", data.clone())
        );
        assert_eq!(sent.query_param("sizeInBytes"), Some("256"));
        assert_eq!(sent.query_param("contentType"), Some("image/png"));
        assert_eq!(sent.query_param("wait"), Some("false"));
    }

    // A reader that yields fewer bytes than declared fails instead of sending a short body.
    mock.enqueue(
        200,
        Asset::new("asset-2", AssetClassificationStatus::Processing, None),
    );
    let short = mock
        .assets()
        .create(SubmitAsset::new(
            "short.png",
            Content::reader(std::io::Cursor::new(vec![1, 2, 3]), 10, "image/png"),
        ))
        .await
        .unwrap_err();
    assert_eq!(short.code(), &ErrorCode::TransportError);
}

#[tokio::test]
async fn files_stream_from_disk() {
    let path = std::env::temp_dir().join(format!("calmlens-sdk-{}.txt", std::process::id()));
    std::fs::write(&path, b"from disk").unwrap();
    let mock = MockServerClient::new().unwrap();
    mock.enqueue(
        200,
        Asset::new("asset-1", AssetClassificationStatus::Processing, None),
    );
    mock.assets()
        .create(SubmitAsset::new(
            "disk.txt",
            Content::file(&path, "text/plain").unwrap(),
        ))
        .await
        .unwrap();
    std::fs::remove_file(&path).unwrap();
    let sent = mock.last_request().unwrap();
    assert_eq!(common::upload_form(&sent).1.body, b"from disk");
    assert_eq!(sent.query_param("sizeInBytes"), Some("9"));
}

#[tokio::test]
async fn owned_clients_share_the_mock_queue_and_request_log() {
    let mock = MockServerClient::from_builder(
        calmlens::ServerClient::builder("key", "project-7").base_url("http://localhost:6110/v1"),
    )
    .unwrap();
    let owned = mock.client();
    mock.enqueue(
        200,
        Asset::new(
            "first",
            AssetClassificationStatus::Completed,
            Some(AssetModerationDecision::Allowed),
        ),
    );
    mock.enqueue(
        200,
        Asset::new(
            "second",
            AssetClassificationStatus::Completed,
            Some(AssetModerationDecision::Blocked),
        ),
    );
    let first = owned
        .assets()
        .retrieve(RetrieveAsset::new("a"))
        .await
        .unwrap();
    let second = mock
        .assets()
        .retrieve(RetrieveAsset::new("b"))
        .await
        .unwrap();
    assert_eq!(first.id, "first");
    assert_eq!(
        second.classification.moderation.decision,
        Some(AssetModerationDecision::Blocked)
    );
    let requests = mock.requests();
    assert_eq!(requests[0].url, "http://localhost:6110/v1/assets/a");
    assert_eq!(requests[1].path, "/assets/b");
    assert_eq!(requests[0].header("x-api-key"), Some("key"));
}

/// The shared client cases cover a one-shot stream; a blocking reader is sent once too.
#[tokio::test]
async fn reader_uploads_are_sent_once() {
    let mock = MockServerClient::from_builder(
        calmlens::ServerClient::builder("key", "project-1").max_retries(2),
    )
    .unwrap();
    mock.enqueue_response(MockResponse::json(503, json!({})).header("retry-after", "0"));
    let error = mock
        .assets()
        .create(SubmitAsset::new(
            "a.txt",
            Content::reader(std::io::Cursor::new(b"hello".to_vec()), 5, "text/plain"),
        ))
        .await
        .unwrap_err();
    assert_eq!(error.status().map(|status| status.as_u16()), Some(503));
    assert_eq!(mock.requests().len(), 1);
}

fn lens(identifier: &str, name: &str) -> LensDefinition {
    LensDefinition::new(identifier, name, "image").active(true)
}

#[tokio::test]
async fn a_lens_without_active_leaves_it_out_and_shares_a_cache_entry_with_active_true() {
    let mock = MockServerClient::in_memory(MockOptions::new()).unwrap();
    let mut omitted = lens("thumb", "Thumb");
    omitted.active = None;
    mock.lenses()
        .ensure(EnsureLenses::new(vec![omitted]))
        .await
        .unwrap();
    let body = mock.last_request().unwrap().json().unwrap();
    assert_eq!(
        body["lenses"][0].as_object().unwrap().get("active"),
        None,
        "{body}"
    );
    mock.lenses()
        .ensure(EnsureLenses::new(vec![lens("thumb", "Thumb")]))
        .await
        .unwrap();
    assert_eq!(mock.requests().len(), 1);
}

#[tokio::test]
async fn a_captured_requests_debug_output_leaves_out_the_api_key() {
    let mock = MockServerClient::from_builder(
        ServerClient::builder("clsk_private_key", "project-1")
            .base_url("https://api.example.test/v1")
            .max_retries(0),
    )
    .unwrap();
    mock.enqueue(200, json!({"id": "asset-1"}));
    let _ = mock.assets().retrieve(RetrieveAsset::new("asset-1")).await;
    let request = mock.last_request().unwrap();
    assert_eq!(request.header("x-api-key"), Some("clsk_private_key"));
    assert!(!format!("{request:?}").contains("clsk_private_key"));
}

#[tokio::test]
async fn ensure_lenses_keeps_request_order_and_caches() {
    let mock = MockServerClient::new().unwrap();
    let response = |ids: &[&str]| json!({"lenses": ids.iter().map(|id| complete::<Lens>(json!({"id": format!("lens-{id}"), "identifier": id, "name": id, "type": "image"}))).collect::<Vec<_>>()});
    mock.enqueue(200, response(&["zeta", "alpha", "mid"]));
    let lenses = mock
        .lenses()
        .ensure(EnsureLenses::new(vec![
            lens("zeta", "Zeta"),
            lens("alpha", "Alpha"),
            lens("mid", "Mid"),
        ]))
        .await
        .unwrap();
    let identifiers: Vec<_> = lenses.iter().map(|l| l.identifier.as_str()).collect();
    assert_eq!(identifiers, ["zeta", "alpha", "mid"]);
    let sent: Vec<_> = mock.last_request().unwrap().json().unwrap()["lenses"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["identifier"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(sent, ["zeta", "alpha", "mid"]);

    // Cached definitions need no request; a changed one is sent alone and keeps its position.
    mock.enqueue(200, response(&["alpha"]));
    let lenses = mock
        .lenses()
        .ensure(EnsureLenses::new(vec![
            lens("mid", "Mid"),
            lens("alpha", "Alpha 2"),
            lens("zeta", "Zeta"),
        ]))
        .await
        .unwrap();
    let ids: Vec<_> = lenses.iter().map(|l| l.identifier.as_str()).collect();
    assert_eq!(ids, ["mid", "alpha", "zeta"]);
    assert_eq!(mock.requests().len(), 2);
    assert_eq!(
        mock.last_request().unwrap().json().unwrap()["lenses"][0]["name"],
        "Alpha 2"
    );

    // A response for another lens is refused.
    mock.enqueue(200, response(&["other"]));
    let error = mock
        .lenses()
        .ensure(EnsureLenses::new(vec![lens("new", "New")]))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::InvalidResponse);
}

#[tokio::test]
async fn a_lens_changed_through_the_lenses_client_is_ensured_again() {
    let mock = MockServerClient::new().unwrap();
    let thumb = complete::<Lens>(
        json!({"id": "lens-thumb", "identifier": "thumb", "name": "Thumb", "type": "image"}),
    );
    let ensured = json!({ "lenses": [thumb.clone()] });
    mock.enqueue(200, ensured.clone());
    mock.lenses()
        .ensure(EnsureLenses::new(vec![lens("thumb", "Thumb")]))
        .await
        .unwrap();
    mock.lenses()
        .ensure(EnsureLenses::new(vec![lens("thumb", "Thumb")]))
        .await
        .unwrap();
    assert_eq!(mock.requests().len(), 1);

    mock.enqueue(
        200,
        complete::<Lens>(
            json!({"id": "lens-thumb", "identifier": "thumb", "name": "Renamed", "type": "image"}),
        ),
    );
    mock.lenses()
        .update(UpdateLens::new("lens-thumb").name("Renamed"))
        .await
        .unwrap();
    mock.enqueue(200, ensured.clone());
    mock.lenses()
        .ensure(EnsureLenses::new(vec![lens("thumb", "Thumb")]))
        .await
        .unwrap();
    let methods: Vec<_> = mock.requests().iter().map(|r| r.method.clone()).collect();
    assert_eq!(methods, ["PUT", "PATCH", "PUT"]);

    // Deleting a lens, or creating one with its identifier, forgets it too.
    mock.enqueue(200, json!({}));
    mock.lenses()
        .delete(LensId::new("lens-thumb"))
        .await
        .unwrap();
    mock.enqueue(200, ensured.clone());
    mock.lenses()
        .ensure(EnsureLenses::new(vec![lens("thumb", "Thumb")]))
        .await
        .unwrap();
    mock.enqueue(201, thumb);
    mock.lenses().create(lens("thumb", "Thumb")).await.unwrap();
    mock.enqueue(200, ensured);
    mock.lenses()
        .ensure(EnsureLenses::new(vec![lens("thumb", "Thumb")]))
        .await
        .unwrap();
    let methods: Vec<_> = mock.requests().iter().map(|r| r.method.clone()).collect();
    assert_eq!(
        methods,
        ["PUT", "PATCH", "PUT", "DELETE", "PUT", "POST", "PUT"]
    );
}

#[tokio::test]
async fn patch_clear_is_distinct_from_omission() {
    let mock = MockServerClient::new().unwrap();
    mock.enqueue(
        200,
        Asset::new(
            "asset",
            AssetClassificationStatus::Completed,
            Some(AssetModerationDecision::Allowed),
        ),
    );
    mock.assets()
        .update(UpdateAsset::new("asset").clear_external_id().tags(vec![]))
        .await
        .unwrap();
    assert_eq!(
        mock.last_request().unwrap().json(),
        Some(json!({"tags": [], "externalId": null}))
    );
}

#[tokio::test]
async fn find_similar_sends_its_query_to_the_asset_path_and_decodes_the_matches() {
    let mock = MockServerClient::new().unwrap();
    let mut match_ = Asset::new(
        "asset-2",
        AssetClassificationStatus::Completed,
        Some(AssetModerationDecision::Allowed),
    );
    match_.auto_tags = vec!["beach".into()];
    match_.alt_text = Some("A beach".into());
    mock.enqueue(
        200,
        json!({
            "mode": "duplicates",
            "status": "ready",
            "items": [{ "asset": match_, "score": null, "distance": 3 }],
        }),
    );
    let found = mock
        .assets()
        .find_similar(
            FindSimilar::new("a/b")
                .mode(SimilarAssetsMode::Duplicates)
                .page_size(5),
        )
        .await
        .unwrap();
    let request = mock.last_request().unwrap();
    assert_eq!(
        (request.method.as_str(), request.path.as_str()),
        ("GET", "/assets/a/b/similar")
    );
    assert!(
        request.url.contains("/assets/a%2Fb/similar?"),
        "{}",
        request.url
    );
    assert_eq!(
        request.query,
        vec![
            ("mode".to_owned(), "duplicates".to_owned()),
            ("pageSize".to_owned(), "5".to_owned()),
        ]
    );
    assert_eq!(found.mode, SimilarAssetsMode::Duplicates);
    assert_eq!(found.status, SimilarAssetsStatus::Ready);
    assert_eq!(found.items.len(), 1);
    assert_eq!(found.items[0].asset.id, "asset-2");
    assert_eq!(found.items[0].asset.auto_tags, vec!["beach".to_string()]);
    assert_eq!(found.items[0].asset.alt_text.as_deref(), Some("A beach"));
    assert_eq!(
        (found.items[0].score, found.items[0].distance),
        (None, Some(3))
    );

    // Left unset, the options send no query: the API applies its defaults.
    mock.enqueue(
        200,
        json!({ "mode": "similar", "status": "indexing", "items": [] }),
    );
    mock.assets()
        .find_similar(FindSimilar::new("asset-1"))
        .await
        .unwrap();
    assert!(mock.last_request().unwrap().query.is_empty());
}

#[tokio::test]
async fn auto_tags_and_alt_text_are_set_and_cleared_like_other_fields() {
    let mock = MockServerClient::new().unwrap();
    for _ in 0..2 {
        mock.enqueue(
            200,
            Asset::new(
                "asset",
                AssetClassificationStatus::Completed,
                Some(AssetModerationDecision::Allowed),
            ),
        );
    }
    mock.assets()
        .update(
            UpdateAsset::new("asset")
                .auto_tags(vec!["beach".to_string()])
                .alt_text("A beach"),
        )
        .await
        .unwrap();
    assert_eq!(
        mock.last_request().unwrap().json(),
        Some(json!({"autoTags": ["beach"], "altText": "A beach"}))
    );
    mock.assets()
        .update(UpdateAsset::new("asset").clear_auto_tags().clear_alt_text())
        .await
        .unwrap();
    assert_eq!(
        mock.last_request().unwrap().json(),
        Some(json!({"autoTags": null, "altText": null}))
    );
}

#[test]
fn json_content_options_decode_to_native_payloads() {
    let options: SubmitAsset =
        typed(json!({"name":"x","content":{"base64":"aGk=","type":"text/plain"}}));
    assert!(matches!(
        options.content.unwrap().payload,
        Payload::Base64(ref encoded) if encoded == "aGk="
    ));
    let both = common::input::<SubmitAsset>(
        json!({"name":"x","content":{"base64":"aGk=","plainText":"hi","type":"text/plain"}}),
    );
    assert_eq!(both.unwrap_err().code(), &ErrorCode::UploadPayloadInvalid);
}

fn enqueue_status(
    mock: &MockServerClient,
    processing: AssetClassificationStatus,
    moderation: Option<AssetModerationDecision>,
    count: usize,
) {
    for _ in 0..count {
        mock.enqueue(
            200,
            Asset::new("asset-1", processing.clone(), moderation.clone()),
        );
    }
}

#[tokio::test]
async fn wait_for_decision_retrieves_with_growing_delays_until_decided() {
    let mock = MockServerClient::new().unwrap();
    enqueue_status(&mock, AssetClassificationStatus::Processing, None, 7);
    enqueue_status(
        &mock,
        AssetClassificationStatus::Completed,
        Some(AssetModerationDecision::Blocked),
        1,
    );
    let started = std::time::Instant::now();
    let asset = mock
        .assets()
        .wait_for_decision(WaitForDecision::new("asset-1"))
        .await
        .unwrap();
    // The waits advance the mock's virtual clock and take no real time.
    assert!(started.elapsed() < std::time::Duration::from_secs(1));
    let waited = mock.elapsed();
    assert_eq!(asset.id, "asset-1");
    assert_eq!(
        asset.classification.moderation.decision,
        Some(AssetModerationDecision::Blocked)
    );
    let requests: Vec<_> = mock
        .requests()
        .into_iter()
        .map(|request| (request.method, request.path))
        .collect();
    assert_eq!(
        requests,
        vec![("GET".to_string(), "/assets/asset-1".to_string()); 8]
    );
    // 0.5s, then 1.5 times longer each time (0.75, 1.125, 1.6875), capped at 2s (2, 2, 2).
    assert_eq!(waited, std::time::Duration::from_secs_f64(10.0625));
}

/// An asset is settled only once its processing is completed or failed: a queued or processing
/// asset a reviewer has already decided is still waited for.
#[tokio::test]
async fn wait_for_decision_keeps_waiting_while_a_decided_asset_is_unsettled() {
    let mock = MockServerClient::new().unwrap();
    enqueue_status(
        &mock,
        AssetClassificationStatus::Queued,
        Some(AssetModerationDecision::Blocked),
        1,
    );
    enqueue_status(
        &mock,
        AssetClassificationStatus::Processing,
        Some(AssetModerationDecision::Blocked),
        1,
    );
    enqueue_status(
        &mock,
        AssetClassificationStatus::Completed,
        Some(AssetModerationDecision::Blocked),
        1,
    );
    let asset = mock
        .assets()
        .wait_for_decision(WaitForDecision::new("asset-1"))
        .await
        .unwrap();
    assert_eq!(
        asset.classification.status,
        AssetClassificationStatus::Completed
    );
    assert_eq!(mock.requests().len(), 3);
}

#[tokio::test]
async fn wait_for_decision_times_out_at_the_deadline_with_the_last_status() {
    let mock = MockServerClient::new().unwrap();
    enqueue_status(&mock, AssetClassificationStatus::Processing, None, 10);
    let error = mock
        .assets()
        .wait_for_decision(
            WaitForDecision::new("asset-1").timeout(std::time::Duration::from_secs(3)),
        )
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::Timeout);
    assert_eq!(
        Value::Object(error.details().clone()),
        json!({"assetId": "asset-1", "classificationStatus": "processing", "moderationDecision": null})
    );
    // Checks at 0, 0.5, 1.25 and 2.375s, then stop at the 3s deadline.
    assert_eq!(mock.requests().len(), 4);
    assert_eq!(mock.elapsed(), std::time::Duration::from_secs(3));
}

#[tokio::test]
async fn dropping_wait_for_decision_stops_retrieving() {
    let mock = MockServerClient::new().unwrap();
    enqueue_status(&mock, AssetClassificationStatus::Processing, None, 10);
    let assets = mock.assets();
    use std::future::Future;
    let mut waiting = Box::pin(assets.wait_for_decision(WaitForDecision::new("asset-1")));
    let mut context = std::task::Context::from_waker(std::task::Waker::noop());
    // The first poll retrieves once, then yields while it waits for the next check.
    assert!(waiting.as_mut().poll(&mut context).is_pending());
    drop(waiting);
    tokio::task::yield_now().await;
    // Nothing runs after the future is dropped.
    assert_eq!(mock.requests().len(), 1);
}

/// `get_asset_info` reads `{url}/info` without the API key, keeping only the viewer claims of the
/// URL's query unless the options give their own, and refuses a body that isn't asset info.
#[tokio::test]
async fn asset_info_is_read_without_the_api_key_and_with_the_urls_viewer_claims() {
    let mock = MockServerClient::new().unwrap();
    let info = json!({
        "id": "asset-1", "projectId": "project-1", "type": "image", "externalUrl": null,
        "content": {}, "availability": "age-restricted",
    });
    let signed = "https://cdn.calmlens.com/v1/assets/project-1/sig_ab/?viewerClaims=%7B%22region%22%3A%22DE%22%7D&other=1#top";
    mock.enqueue(200, &info);
    let read = mock
        .cdn()
        .get_asset_info(signed, GetAssetInfoOptions::default())
        .await
        .unwrap();
    assert_eq!(read.availability, AssetAvailability::AgeRestricted);
    // An older response leaves it out.
    assert!(!read.moderation_pending);
    let request = mock.last_request().unwrap();
    assert_eq!(request.header("x-api-key"), None);
    assert_eq!(
        request.url,
        "https://cdn.calmlens.com/v1/assets/project-1/sig_ab/info?viewerClaims=%7B%22region%22%3A%22DE%22%7D"
    );

    mock.enqueue(200, &info);
    let claims = ViewerClaims::new().age_confirmed(true);
    let options = GetAssetInfoOptions::new().viewer_claims(claims);
    mock.cdn().get_asset_info(signed, options).await.unwrap();
    assert_eq!(
        mock.last_request().unwrap().query,
        vec![(
            "viewerClaims".to_owned(),
            "{\"ageConfirmed\":true}".to_owned()
        )]
    );

    mock.enqueue(
        200,
        json!({"id": "asset-1", "projectId": "project-1", "type": "image"}),
    );
    let error = mock
        .cdn()
        .get_asset_info(signed, GetAssetInfoOptions::default())
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::InvalidResponse);
    assert_eq!(mock.requests().len(), 3);

    let error = mock
        .cdn()
        .get_asset_info("/assets/project-1/asset-1", GetAssetInfoOptions::default())
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::InvalidArgument);
    assert_eq!(mock.requests().len(), 3);
}

/// Each upload method's attempts carry its own operation, the name `fail_next_request` matches.
#[tokio::test]
async fn upload_attempts_are_reported_under_the_method_called() {
    let events: Arc<Mutex<Vec<AttemptEvent>>> = Arc::default();
    let seen = events.clone();
    let mock = MockServerClient::from_builder(
        ServerClient::builder("key", "project-1")
            .on_attempt(move |event| seen.lock().unwrap().push(event.clone())),
    )
    .unwrap();
    for _ in 0..3 {
        mock.enqueue_response(MockResponse::json(
            200,
            complete::<Asset>(json!({"id": "a1"})),
        ));
    }
    mock.text()
        .classify(ClassifyText::new("hello"))
        .await
        .unwrap();
    mock.assets()
        .classify(SubmitAsset::new("a.txt", Content::text("hello")))
        .await
        .unwrap();
    mock.assets()
        .create(SubmitAsset::new("a.txt", Content::text("hello")))
        .await
        .unwrap();
    let operations: Vec<_> = events
        .lock()
        .unwrap()
        .iter()
        .map(|event| event.operation)
        .collect();
    assert_eq!(
        operations,
        [
            Some("text.classify"),
            Some("assets.classify"),
            Some("assets.create")
        ]
    );
}

#[tokio::test]
async fn bundle_aggregates_child_decisions_and_regions() {
    use calmlens::testing::{MockDecision, MockModerationInput, MockOutcome};

    let moderate = |input: &MockModerationInput| -> MockDecision {
        if input.asset.name == "bad.png" {
            MockDecision::new(MockOutcome::Blocked)
                .flag("sexual", 0.91, &[])
                .unwrap()
                .region("DE", "purged", "de-netzwerk", None)
                .unwrap()
        } else {
            MockDecision::new(MockOutcome::Allowed)
                .region("DE", "limited", "de-soft", None)
                .unwrap()
        }
    };

    let mock = MockServerClient::in_memory(MockOptions::new().moderate(moderate)).unwrap();
    let bundle = mock
        .assets()
        .create(SubmitAsset::bundle("post"))
        .await
        .unwrap();
    mock.assets()
        .create(
            SubmitAsset::new("ok.png", Content::bytes(b"ok".to_vec(), "image/png"))
                .parent_id(bundle.id.clone()),
        )
        .await
        .unwrap();
    mock.assets()
        .create(
            SubmitAsset::new("bad.png", Content::bytes(b"bad".to_vec(), "image/png"))
                .parent_id(bundle.id.clone()),
        )
        .await
        .unwrap();
    mock.assets()
        .complete_bundle(AssetId::new(bundle.id.clone()))
        .await
        .unwrap();

    let settled = mock.complete_processing(&bundle.id, None).unwrap();
    let mod_result = settled.classification.moderation;
    assert_eq!(mod_result.decision, Some(AssetModerationDecision::Blocked));
    assert_eq!(
        mod_result.flagged_categories,
        vec![ClassificationCategory::Sexual]
    );
    assert_eq!(mod_result.regions.len(), 1);
    assert_eq!(
        serde_json::to_value(mod_result.regions[0].region.clone()).unwrap(),
        json!("DE")
    );
    assert_eq!(mod_result.regions[0].status, RegionalDecisionStatus::Purged);

    let auto_mock = MockServerClient::in_memory(
        MockOptions::new()
            .complete_processing(true)
            .moderate(moderate),
    )
    .unwrap();
    let auto_bundle = auto_mock
        .assets()
        .create(SubmitAsset::bundle("post"))
        .await
        .unwrap();
    auto_mock
        .assets()
        .create(
            SubmitAsset::new("ok.png", Content::bytes(b"ok".to_vec(), "image/png"))
                .parent_id(auto_bundle.id.clone()),
        )
        .await
        .unwrap();
    auto_mock
        .assets()
        .create(
            SubmitAsset::new("bad.png", Content::bytes(b"bad".to_vec(), "image/png"))
                .parent_id(auto_bundle.id.clone()),
        )
        .await
        .unwrap();
    let done = auto_mock
        .assets()
        .complete_bundle(AssetId::new(auto_bundle.id))
        .await
        .unwrap();
    let auto_mod = done.classification.moderation;
    assert_eq!(auto_mod.decision, Some(AssetModerationDecision::Blocked));
    assert_eq!(
        auto_mod.flagged_categories,
        vec![ClassificationCategory::Sexual]
    );

    let review_mock = MockServerClient::in_memory(MockOptions::new().moderate(
        |input: &MockModerationInput| -> MockDecision {
            match input.asset.name.as_str() {
                "sampled.png" => MockDecision::new(MockOutcome::Allowed)
                    .pending_review("sampled", &[])
                    .unwrap(),
                "uncertain-profanity.png" => MockDecision::new(MockOutcome::Limited)
                    .pending_review("uncertain", &["profanity"])
                    .unwrap(),
                "uncertain-violence.png" => MockDecision::new(MockOutcome::Limited)
                    .pending_review("uncertain", &["violence"])
                    .unwrap(),
                _ => MockDecision::new(MockOutcome::Allowed),
            }
        },
    ))
    .unwrap();
    let sampled_bundle = review_mock
        .assets()
        .create(SubmitAsset::bundle("sampled"))
        .await
        .unwrap();
    review_mock
        .assets()
        .create(
            SubmitAsset::new("sampled.png", Content::bytes(b"s".to_vec(), "image/png"))
                .parent_id(sampled_bundle.id.clone()),
        )
        .await
        .unwrap();
    review_mock
        .assets()
        .create(
            SubmitAsset::new("clean.png", Content::bytes(b"c".to_vec(), "image/png"))
                .parent_id(sampled_bundle.id.clone()),
        )
        .await
        .unwrap();
    review_mock
        .assets()
        .complete_bundle(AssetId::new(sampled_bundle.id.clone()))
        .await
        .unwrap();
    let sampled_done = review_mock
        .complete_processing(&sampled_bundle.id, None)
        .unwrap();
    let sampled_review = sampled_done
        .classification
        .moderation
        .pending_review
        .unwrap();
    assert_eq!(sampled_review.reason, PendingReviewReason::Sampled);
    assert!(sampled_review.uncertain_categories.is_empty());

    let uncertain_bundle = review_mock
        .assets()
        .create(SubmitAsset::bundle("uncertain"))
        .await
        .unwrap();
    review_mock
        .assets()
        .create(
            SubmitAsset::new("sampled.png", Content::bytes(b"s".to_vec(), "image/png"))
                .parent_id(uncertain_bundle.id.clone()),
        )
        .await
        .unwrap();
    review_mock
        .assets()
        .create(
            SubmitAsset::new(
                "uncertain-profanity.png",
                Content::bytes(b"p".to_vec(), "image/png"),
            )
            .parent_id(uncertain_bundle.id.clone()),
        )
        .await
        .unwrap();
    review_mock
        .assets()
        .create(
            SubmitAsset::new(
                "uncertain-violence.png",
                Content::bytes(b"v".to_vec(), "image/png"),
            )
            .parent_id(uncertain_bundle.id.clone()),
        )
        .await
        .unwrap();
    review_mock
        .assets()
        .complete_bundle(AssetId::new(uncertain_bundle.id.clone()))
        .await
        .unwrap();
    let uncertain_done = review_mock
        .complete_processing(&uncertain_bundle.id, None)
        .unwrap();
    assert_eq!(
        uncertain_done.classification.moderation.decision,
        Some(AssetModerationDecision::Limited)
    );
    let uncertain_review = uncertain_done
        .classification
        .moderation
        .pending_review
        .unwrap();
    assert_eq!(uncertain_review.reason, PendingReviewReason::Uncertain);
    assert_eq!(
        uncertain_review.uncertain_categories,
        vec![
            ClassificationCategory::Violence,
            ClassificationCategory::Profanity
        ]
    );
}

#[test]
fn cdn_normalizes_leading_at_in_lens() {
    let mock = MockServerClient::in_memory(MockOptions::new().now(|| 1_700_000_000_000)).unwrap();
    let bare = mock
        .cdn()
        .get_asset_url(&CdnRequest::new().asset_id("ast_1").lens("thumb"))
        .unwrap();
    let at_url = mock
        .cdn()
        .get_asset_url(&CdnRequest::new().asset_id("ast_1").lens("@thumb"))
        .unwrap();
    assert_eq!(bare, at_url);
    assert!(bare.ends_with("/rendered/@thumb"));

    let bare_signed = mock
        .cdn()
        .sign_asset_url(
            SignAssetUrlOptions::new()
                .asset_id("ast_1")
                .lens("thumb")
                .expires_in(60),
        )
        .unwrap();
    let at_signed = mock
        .cdn()
        .sign_asset_url(
            SignAssetUrlOptions::new()
                .asset_id("ast_1")
                .lens("@thumb")
                .expires_in(60),
        )
        .unwrap();
    assert_eq!(bare_signed.url, at_signed.url);

    for bad in ["@", ""] {
        assert_eq!(
            mock.cdn()
                .get_asset_url(&CdnRequest::new().asset_id("ast_1").lens(bad))
                .unwrap_err()
                .code(),
            &ErrorCode::InvalidArgument
        );
        assert_eq!(
            mock.cdn()
                .sign_asset_url(SignAssetUrlOptions::new().asset_id("ast_1").lens(bad))
                .unwrap_err()
                .code(),
            &ErrorCode::InvalidArgument
        );
    }
}

#[tokio::test]
async fn threads_list_keys_import_thread_status_and_event_resource_kinds() {
    let mock = MockServerClient::in_memory(MockOptions::new()).unwrap();
    mock.discussions()
        .import(ImportDiscussions::new(vec![
            DiscussionImportLine::new(
                "p1",
                DiscussionImportThread::new("alpha").status(DiscussionThreadStatus::Closed),
                DiscussionImportAuthor::new("u1", "A"),
                "one",
                1_700_000_000_000,
            ),
            DiscussionImportLine::new(
                "p2",
                DiscussionImportThread::new("beta"),
                DiscussionImportAuthor::new("u1", "A"),
                "two",
                1_700_000_001_000,
            ),
            DiscussionImportLine::new(
                "p3",
                DiscussionImportThread::new("gamma").status(DiscussionThreadStatus::Open),
                DiscussionImportAuthor::new("u1", "A"),
                "three",
                1_700_000_002_000,
            ),
        ]))
        .await
        .unwrap();

    let page = mock
        .threads()
        .list(ListThreads::new().keys(["alpha", "gamma"]))
        .await
        .unwrap();
    let mut got: std::collections::BTreeMap<String, DiscussionThreadStatus> = Default::default();
    for thread in page.items {
        got.insert(thread.key, thread.status);
    }
    assert_eq!(got.len(), 2);
    assert_eq!(got["alpha"], DiscussionThreadStatus::Closed);
    assert_eq!(got["gamma"], DiscussionThreadStatus::Open);

    let last = mock.requests().pop().unwrap();
    let keys_param = last
        .query
        .iter()
        .find(|(k, _)| k == "keys")
        .map(|(_, v)| v.as_str());
    assert_eq!(keys_param, Some("alpha,gamma"));
    assert_eq!(
        serde_json::to_value(EventResourceKind::Post).unwrap(),
        json!("post")
    );
    assert_eq!(
        serde_json::to_value(EventResourceKind::Thread).unwrap(),
        json!("thread")
    );
}

#[tokio::test]
async fn threads_create_refusals_and_list_scope() {
    let mock = MockServerClient::in_memory(MockOptions::new()).unwrap();
    let threads = mock.threads();
    let chat = threads
        .create(CreateThread::private("chat-1", ["ada", "ben"]))
        .await
        .unwrap();
    threads
        .create(CreateThread::private("chat-2", ["ada", "ben"]))
        .await
        .unwrap();
    let error = threads
        .create(CreateThread::new("chat-1"))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ThreadAlreadyExists);
    assert_eq!(error.details().get("threadId"), Some(&json!(chat.id)));

    // A public thread refuses members whatever revision the update names.
    let article = threads
        .create(CreateThread::new("article-1"))
        .await
        .unwrap();
    let error = threads
        .update(UpdateThread::new(article.id).members(["ada"]).revision(9))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::ThreadNotPrivate);

    // A cursor only continues the list it came from.
    let list = |member: &str| ListThreads::new().member_id(member).page_size(1);
    let cursor = threads
        .list(list("ada"))
        .await
        .unwrap()
        .next_cursor
        .unwrap();
    threads
        .list(list("ada").cursor(cursor.clone()))
        .await
        .unwrap();
    for other in [
        list("ben"),
        list("ada").visibility(DiscussionThreadVisibility::Private),
    ] {
        let error = threads
            .list(other.cursor(cursor.clone()))
            .await
            .unwrap_err();
        assert_eq!(error.status().map(|status| status.as_u16()), Some(400));
    }
}

#[tokio::test]
async fn mock_api_key_grant_download_and_share_allow_cdn_serve_and_fetch_cdn() {
    let api_key = create_mock_api_key(&[MockApiKeyGrant::download(), MockApiKeyGrant::share()]);
    let mock = MockServerClient::in_memory(MockOptions::new().api_key(api_key)).unwrap();
    let asset = mock
        .assets()
        .classify(
            SubmitAsset::new(
                "photo.png",
                Content::bytes(b"png-bytes".as_slice(), "image/png"),
            )
            .visibility(Visibility::Private)
            .processing_options(ProcessingOptions::new().retain_content(true)),
        )
        .await
        .unwrap();

    let served = mock
        .cdn()
        .serve(
            CdnRequest::new()
                .asset_id(&asset.id)
                .resource(CdnResource::Original),
        )
        .await
        .unwrap();
    assert_eq!(served.status(), 200);
    assert_eq!(served.bytes().await.unwrap().as_ref(), b"png-bytes");

    let signed = mock
        .cdn()
        .sign_asset_url(
            SignAssetUrlOptions::new()
                .asset_id(&asset.id)
                .resource(CdnResource::Original),
        )
        .unwrap();
    let fetched = mock.fetch_cdn(&signed.url).await.unwrap();
    assert_eq!(fetched.status(), 200);
    assert_eq!(fetched.bytes().await.unwrap().as_ref(), b"png-bytes");
}
