//! Uploads with checksums, and whose parts are sent several at once.
use base64::Engine;
use calmlens::{models::*, testing::*, ErrorCode, ServerClient};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

const MIB: usize = 1024 * 1024;
const PART: usize = 5 * MIB;

/// Distinct bytes, so a part sent from the wrong offset shows.
fn file_of(length: usize) -> Vec<u8> {
    (0..length).map(|index| (index * 7 % 251) as u8).collect()
}

fn sum(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[derive(Default)]
struct Received {
    parts: BTreeMap<u32, Vec<u8>>,
    keys: BTreeMap<u32, String>,
    first: Vec<(String, String)>,
    in_flight: usize,
    most_in_flight: usize,
}

/// An API that takes an upload of `count` parts in any order. It answers no later part until
/// `together` of them are in flight, or two seconds have passed.
fn api(count: u32, together: usize) -> (String, Arc<(Mutex<Received>, Condvar)>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let received = Arc::new((Mutex::new(Received::default()), Condvar::new()));
    let shared = received.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let (mut stream, shared) = (stream.unwrap(), shared.clone());
            std::thread::spawn(move || {
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                let target = line.split(' ').nth(1).unwrap_or("/").to_owned();
                let (mut length, mut key) = (0, String::new());
                loop {
                    let mut header = String::new();
                    reader.read_line(&mut header).unwrap();
                    let Some((name, value)) = header.trim().split_once(": ") else {
                        break;
                    };
                    match name.to_ascii_lowercase().as_str() {
                        "content-length" => length = value.parse().unwrap(),
                        "idempotency-key" => key = value.to_owned(),
                        _ => {}
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let query: Vec<(String, String)> = target
                    .split_once('?')
                    .map_or("", |(_, query)| query)
                    .split('&')
                    .filter_map(|pair| pair.split_once('='))
                    .map(|(name, value)| (name.to_owned(), value.to_owned()))
                    .collect();
                let param = |name: &str| {
                    let found = query.iter().find(|(key, _)| key == name);
                    found.map(|(_, value)| value.clone()).unwrap_or_default()
                };
                let number: u32 = param("partNumber").parse().unwrap();
                let checksum = param("sha256");
                let (lock, changed) = &*shared;
                let mut state = lock.lock().unwrap();
                if number == 1 {
                    state.first = query;
                    // The form holds the options, then the file.
                    let start = body.windows(4).enumerate();
                    let start = start
                        .filter(|(_, bytes)| bytes == b"\r\n\r\n")
                        .nth(1)
                        .unwrap();
                    body = body[start.0 + 4..start.0 + 4 + PART].to_vec();
                } else {
                    state.in_flight += 1;
                    state.most_in_flight = state.most_in_flight.max(state.in_flight);
                    changed.notify_all();
                    let wait = Duration::from_secs(2);
                    let enough = |state: &mut Received| state.most_in_flight < together;
                    state = changed.wait_timeout_while(state, wait, enough).unwrap().0;
                    state.in_flight -= 1;
                }
                let matches = sum(&body) == checksum;
                state.parts.insert(number, body);
                state.keys.insert(number, key);
                let done = state.parts.len() as u32 == count;
                let mut asset = Asset::new("asset-1", AssetClassificationStatus::Queued, None);
                if !done {
                    asset.upload.status = "uploading".into();
                    asset.upload.expires_at = Some(1);
                }
                let (status, answer) = if matches {
                    ("200 OK", serde_json::to_string(&asset).unwrap())
                } else {
                    (
                        "400 Bad Request",
                        json!({"code": "upload/checksum-mismatch", "message": ""}).to_string(),
                    )
                };
                drop(state);
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}",
                    answer.len()
                );
            });
        }
    });
    (url, received)
}

#[tokio::test]
async fn later_parts_are_sent_four_at_once_with_their_checksums() {
    let (url, received) = api(6, 4);
    let client = ServerClient::builder("key", "p")
        .base_url(url)
        .part_size_bytes(PART as u64)
        .build()
        .unwrap();
    let file = file_of(27 * MIB);
    let options = SubmitAsset::new("clip.mp4", Content::bytes(file.clone(), "video/mp4"))
        .sha256(sum(&file))
        .idempotency_key("K");
    // Spawned, so the upload's future must be `Send`.
    let asset = tokio::spawn(async move { client.assets().create(options).await })
        .await
        .unwrap()
        .unwrap();
    assert_eq!(asset.upload.status, AssetUploadStatus::Completed);
    let received = received.0.lock().unwrap();
    let joined: Vec<u8> = received.parts.values().flatten().copied().collect();
    assert_eq!(sum(&joined), sum(&file));
    assert_eq!(
        received.keys.values().collect::<Vec<_>>(),
        ["K", "K:part-2", "K:part-3", "K:part-4", "K:part-5", "K:part-6"]
    );
    for (name, value) in [
        ("parallelParts", "true".to_owned()),
        ("totalSha256", sum(&file)),
    ] {
        assert!(received.first.contains(&(name.to_owned(), value)), "{name}");
    }
    assert_eq!(received.most_in_flight, 4);
}

#[tokio::test]
async fn checksums_and_parallel_parts_on_uploads_sent_by_hand() {
    let mock = MockServerClient::new().unwrap();
    let mut open = Asset::new("a", AssetClassificationStatus::Queued, None);
    open.upload.expires_at = Some(5);
    for _ in 0..3 {
        mock.enqueue(200, &open);
    }
    let bytes = |text: &'static str| Content::bytes(text.as_bytes(), "image/png");
    let asset = mock
        .assets()
        .create(
            SubmitAsset::multipart("a", bytes("first").part(1, false))
                .sha256("aa")
                .total_sha256("bb")
                .total_size_in_bytes(7)
                .parallel_parts(true),
        )
        .await
        .unwrap();
    assert_eq!(asset.upload.expires_at, Some(5));
    mock.assets()
        .upload_part(UploadPart::new("a", bytes("ab").part(2, true)).sha256("cc"))
        .await
        .unwrap();
    mock.assets()
        .create(SubmitAsset::new("a", bytes("whole")).sha256("dd"))
        .await
        .unwrap();
    let requests = mock.requests();
    let sent: Vec<_> = requests
        .iter()
        .map(|request| request.query_param("sha256"))
        .collect();
    assert_eq!(sent, [Some("aa"), Some("cc"), Some("dd")]);
    assert_eq!(requests[0].query_param("totalSha256"), Some("bb"));
    assert_eq!(requests[0].query_param("parallelParts"), Some("true"));
    for refused in [
        SubmitAsset::new("a", bytes("x")).parallel_parts(true),
        SubmitAsset::new("a", bytes("x")).total_sha256("aa"),
        SubmitAsset::text("x").sha256("aa"),
        SubmitAsset::from_url("a", "https://example.com/a.png").sha256("aa"),
    ] {
        let error = mock.assets().create(refused).await.unwrap_err();
        assert_eq!(error.code(), &ErrorCode::InvalidArgument);
    }
    let text = UploadPart::new("a", Content::text("x").part(2, true)).sha256("aa");
    let error = mock.assets().upload_part(text).await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::InvalidArgument);
    assert_eq!(mock.requests().len(), 3);
}

async fn start(mock: &MockServerClient, file: &[u8], whole: &str) -> Asset {
    let first = file[..PART].to_vec();
    let checksum = sum(&first);
    mock.assets()
        .create(
            SubmitAsset::multipart(
                "clip.mp4",
                Content::bytes(first, "video/mp4").part(1, false),
            )
            .sha256(checksum)
            .total_sha256(whole)
            .total_size_in_bytes(file.len() as u64)
            .parallel_parts(true),
        )
        .await
        .unwrap()
}

#[tokio::test]
async fn the_mock_takes_parts_of_a_parallel_upload_in_any_order() {
    let mock = MockServerClient::in_memory(MockOptions::new()).unwrap();
    let file = file_of(11 * MIB);
    let last = &file[2 * PART..];
    let asset = start(&mock, &file, &sum(&file)).await;
    assert!(asset.upload.expires_at > Some(asset.created_at));
    let send = |number: u32, bytes: Vec<u8>, checksum: String| {
        let part = Content::bytes(bytes, "").part(number, false);
        let options = UploadPart::new(asset.id.clone(), part).sha256(checksum);
        let mock = &mock;
        async move { mock.assets().upload_part(options).await }
    };
    let error = send(3, last.to_vec(), sum(&file)).await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::UploadChecksumMismatch);
    let third = send(3, last.to_vec(), sum(last)).await.unwrap();
    assert_eq!(third.upload.status, AssetUploadStatus::Uploading);
    assert_eq!(third.upload.parts_received, Some(2));
    let other = vec![b'x'; last.len()];
    let error = send(3, other.clone(), sum(&other)).await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::UploadPartConflict);
    let middle = file[PART..2 * PART].to_vec();
    let done = send(2, middle.clone(), sum(&middle)).await.unwrap();
    assert_eq!(done.upload.status, AssetUploadStatus::Completed);
    assert_eq!(done.upload.expires_at, None);
    assert_eq!(done.content.size_in_bytes, Some(file.len() as u64));
}

#[tokio::test]
async fn the_mock_removes_a_file_that_is_not_the_one_declared() {
    let mock = MockServerClient::in_memory(MockOptions::new()).unwrap();
    let file = file_of(11 * MIB);
    let asset = start(&mock, &file, &sum(b"another file")).await;
    let send = |number: u32, bytes: &[u8]| {
        let part = Content::bytes(bytes.to_vec(), "").part(number, false);
        let options = UploadPart::new(asset.id.clone(), part);
        let mock = &mock;
        async move { mock.assets().upload_part(options).await }
    };
    send(2, &file[PART..2 * PART]).await.unwrap();
    let error = send(3, &file[2 * PART..]).await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::UploadChecksumMismatch);
    let error = mock
        .assets()
        .retrieve(RetrieveAsset::new(asset.id.clone()))
        .await
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::AssetNotFound);
}

fn sign(upload: ClientTokenUpload) -> calmlens::Result<SignedClientToken> {
    let client = ServerClient::new("clsk_test_key", "p").unwrap();
    client
        .client_tokens()
        .sign(SignClientToken::new().upload(upload))
}

fn metadata(value: Value) -> serde_json::Map<String, Value> {
    value.as_object().unwrap().clone()
}

#[test]
fn an_upload_token_fixes_its_asset() {
    let signed = sign(
        ClientTokenUpload::new("uploader-1")
            .single_use(false)
            .name("photo.jpg")
            .visibility(Visibility::Private)
            .processing_options(ProcessingOptions::new().retain_content(true))
            .max_size_in_bytes(1024)
            .allowed_content_types(["image/jpeg".to_owned(), "image/png".to_owned()])
            .metadata(metadata(json!({ "orderId": 7 })))
            .tags(["source".to_owned()])
            .policy_id("pol_1"),
    )
    .unwrap();
    let body = signed.token[5..].split('.').next().unwrap();
    let claims = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(body)
        .unwrap();
    let claims: Value = serde_json::from_slice(&claims).unwrap();
    assert_eq!(
        claims["u"],
        json!({
            "u": "uploader-1", "l": "photo.jpg", "v": "private", "o": { "retainContent": true },
            "s": 1024, "c": "image/jpeg,image/png", "m": { "orderId": 7 }, "g": ["source"],
            "y": "pol_1",
        })
    );
}

#[test]
fn an_upload_token_the_api_would_refuse_is_not_signed() {
    let upload = || ClientTokenUpload::new("uploader-1");
    for refused in [
        upload().name(" "),
        upload().name("x".repeat(1025)),
        upload().max_size_in_bytes(0),
        upload().allowed_content_types([]),
        upload().allowed_content_types(["not a type".to_owned()]),
        upload().metadata(metadata(json!({ "a": "x".repeat(8192) }))),
        upload().tags([String::new()]),
        upload().tags(vec!["a".to_owned(); 101]),
        upload().policy_id(" "),
        upload().policy_id("p".repeat(65)),
    ] {
        let error = sign(refused.clone()).unwrap_err();
        assert_eq!(error.code(), &ErrorCode::InvalidArgument, "{refused:?}");
    }
}

#[tokio::test]
async fn the_mock_moderates_an_upload_with_its_tokens_policy() {
    let mock = MockServerClient::in_memory(MockOptions::default()).unwrap();
    mock.projects()
        .update_settings(UpdateProjectSettings::new(
            ProjectSettingsPatch::new().native_apps(true),
        ))
        .await
        .unwrap();
    let policy = mock
        .policies()
        .create(CreatePolicy::new().preset_id(PolicyPresetId::Kids))
        .await
        .unwrap();
    let uploaders = mock
        .uploaders()
        .ensure(EnsureUploaders::new(vec![UploaderDefinition::new(
            "photos", "Photos",
        )]))
        .await
        .unwrap();
    let uploader = &uploaders.uploaders[0].id;
    let upload = |policy_id: &str| {
        let token = mock
            .client_tokens()
            .sign(
                SignClientToken::new()
                    .upload(ClientTokenUpload::new(uploader).policy_id(policy_id)),
            )
            .unwrap();
        let photo = MockUploaderUpload::new(uploader, "photo.png", "image/png", b"png".to_vec());
        mock.receive_uploader_upload(photo.client_token(token.token))
    };
    assert_eq!(
        upload(&policy.id).await.unwrap().policy_id,
        Some(policy.id.clone())
    );
    let error = upload("pol_00000000000000000000").await.unwrap_err();
    assert_eq!(error.code(), &ErrorCode::PolicyNotFound);
}
