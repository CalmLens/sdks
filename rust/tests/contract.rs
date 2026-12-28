//! Replays the shared SDK contract fixtures in `testdata/` (packages/sdk-contract/README.md):
//! requests, paths, webhooks, client tokens, transform options, mock behaviour scenarios, the
//! capability surface (its capabilities, errorResponse and retryable errors), refused requests and
//! declared types (`contract/declared_types.rs`). `client_cases.rs` replays the client cases, errors and surface defaults; each fixture is replayed
//! in one of the two, read through `common::fixture`. Each fixture case runs on its own and a
//! failure names the case.
mod common;
#[path = "contract/declared_types.rs"]
mod declared_types;
use calmlens::models::*;
use calmlens::testing::{
    self, MockDecision, MockModerationInput, MockModerationTrigger, MockOptions, MockOutcome,
    MockResponse, MockServerClient,
};
use calmlens::{
    AssetsClient, AuthorsClient, CdnClient, ClientTokensClient, DiscussionsClient, DomainsClient,
    ErrorCode, EventsClient, FoldersClient, HashListsClient, LensesClient, MetadataFieldsClient,
    PoliciesClient, PostsClient, ProjectsClient, ServerClient, SharedPagesClient, TextClient,
    ThreadsClient, UploadersClient,
};
use common::{compare_typed, fixture, input, invoke, iterator, typed, whole_numbers};
use futures_util::FutureExt;
use serde_json::{json, Map, Value};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    future::Future,
    io::{Read, Write},
    net::TcpListener,
    panic::AssertUnwindSafe,
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};

/// Runs every named case, so one failure doesn't hide the others, then fails naming each failed case.
async fn each_case<'a, F, Fut>(
    group: &str,
    cases: impl IntoIterator<Item = (String, &'a Value)>,
    run: F,
) where
    F: Fn(&'a Value) -> Fut,
    Fut: Future<Output = ()>,
{
    let mut count = 0;
    let mut failed = Vec::new();
    for (name, case) in cases {
        count += 1;
        if AssertUnwindSafe(run(case)).catch_unwind().await.is_err() {
            failed.push(name);
        }
    }
    println!("{group}: {count} cases");
    assert!(count > 0, "{group} has no cases");
    assert_eq!(failed, Vec::<String>::new(), "failed {group} cases");
}

/// Cases named by their index and a field of each.
fn named<'a>(cases: &'a Value, field: &'a str) -> impl Iterator<Item = (String, &'a Value)> + 'a {
    cases
        .as_array()
        .unwrap()
        .iter()
        .enumerate()
        .map(move |(i, case)| (format!("{i}: {}", case[field]), case))
}

// requests.json

/// Serves one fixture response on a local port and returns the request it received.
fn serve_once(listener: TcpListener, response: String) -> thread::JoinHandle<Value> {
    thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(std::time::Duration::from_secs(5)))
            .unwrap();
        let mut bytes = Vec::new();
        let mut buffer = [0; 4096];
        let end = loop {
            let n = stream.read(&mut buffer).unwrap();
            assert!(n > 0);
            bytes.extend_from_slice(&buffer[..n]);
            if let Some(index) = bytes.windows(4).position(|v| v == b"\r\n\r\n") {
                break index + 4;
            }
        };
        let headers = String::from_utf8(bytes[..end].to_vec()).unwrap();
        let mut parts = headers.lines().next().unwrap().split_whitespace();
        let method = parts.next().unwrap().to_string();
        let path = parts.next().unwrap();
        let url = reqwest::Url::parse(&format!("http://localhost{path}")).unwrap();
        let query = Value::Object(
            url.query_pairs()
                .map(|(k, v)| (k.into_owned(), json!(v.into_owned())))
                .collect(),
        );
        let length = headers
            .lines()
            .find_map(|line| {
                line.to_lowercase()
                    .strip_prefix("content-length: ")
                    .and_then(|v| v.parse::<usize>().ok())
            })
            .unwrap_or(0);
        while bytes.len() < end + length {
            let n = stream.read(&mut buffer).unwrap();
            assert!(n > 0);
            bytes.extend_from_slice(&buffer[..n]);
        }
        let body = &bytes[end..end + length];
        let lower = headers.to_lowercase();
        let body = if length == 0 {
            Value::Null
        } else if lower.contains("content-type: application/json") {
            serde_json::from_slice(body).unwrap()
        } else {
            json!(String::from_utf8(body.to_vec()).unwrap())
        };
        assert!(lower.contains("x-api-key: key"));
        write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", response.len(), response).unwrap();
        json!({"method": method, "path": url.path(), "query": query, "body": body})
    })
}

/// The result a request fixture's operation returns: its `result` when the method returns
/// something other than the response, `null` for deletes other than `assets.delete`, the lenses
/// for `lenses.ensure`, else the response.
fn expected_result(fixture: &Value) -> Value {
    if let Some(result) = fixture.get("result") {
        return result.clone();
    }
    match fixture["operation"].as_str().unwrap() {
        "lenses.ensure" => fixture["response"]["lenses"].clone(),
        "hashLists.removeEntry" | "authors.endSessions" => Value::Null,
        operation if operation.ends_with(".delete") && operation != "assets.delete" => Value::Null,
        _ => fixture["response"].clone(),
    }
}

/// The request a fixture's options send. `MoveAsset` can't name no destination at all: without a
/// folder it moves the asset to the project's root, so it sends `folderId: null`, where the API's
/// smallest request (which it refuses) is an empty body.
fn expected_request(fixture: &Value) -> Value {
    let mut request = fixture["request"].clone();
    if fixture["operation"] == "assets.move" && request["body"] == json!({}) {
        request["body"] = json!({ "folderId": null });
    }
    request
}

#[tokio::test]
async fn request_contracts() {
    let fixtures = fixture("requests");
    each_case(
        "requests",
        named(&fixtures, "operation"),
        |fixture| async move {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            let server = serve_once(listener, fixture["response"].to_string());
            let client = calmlens::ServerClient::builder("key", "project-1")
                .base_url(format!("http://127.0.0.1:{port}/v1"))
                .build()
                .unwrap();
            let result = invoke(
                &client,
                fixture["operation"].as_str().unwrap(),
                fixture["options"].clone(),
            )
            .await
            .unwrap();
            assert_eq!(
                whole_numbers(expected_request(fixture)),
                whole_numbers(server.join().unwrap())
            );
            compare_typed(&result, &expected_result(fixture))
                .unwrap_or_else(|path| panic!("{}: {path}", fixture["operation"]));
        },
    )
    .await;
}

/// The JSON paths in `value` holding object key `key` (`by_key`) or the string `key`.
fn json_paths(value: &Value, key: &str, by_key: bool, path: &str, found: &mut Vec<String>) {
    match value {
        Value::Object(map) => {
            for (name, child) in map {
                let here = format!("{path}.{name}");
                if by_key && name == key {
                    found.push(here.clone());
                }
                json_paths(child, key, by_key, &here, found);
            }
        }
        Value::Array(items) => {
            for (index, child) in items.iter().enumerate() {
                json_paths(child, key, by_key, &format!("{path}.{index}"), found);
            }
        }
        Value::String(text) if !by_key && text == key => found.push(path.to_owned()),
        _ => {}
    }
}

/// Decodes `response` through the client, as `operation` does, and returns what the typed models
/// kept untyped (an `extra` field or an `Unknown` enum value), each with where it is in
/// `response`, sorted. `extra` maps and `Unknown` round-trip, so `compare_typed` cannot see them.
async fn untyped_in(operation: &str, options: Value, response: &Value) -> Vec<String> {
    use calmlens::models::strict::{self, Finding};
    let mock = MockServerClient::new().unwrap();
    mock.enqueue(200, response.clone());
    strict::start();
    let decoded = invoke(&mock, operation, options).await;
    let findings = strict::finish();
    decoded.unwrap();
    let mut untyped: Vec<String> = findings
        .into_iter()
        .map(|(model, finding)| {
            let (what, text, by_key) = match &finding {
                Finding::Field(key) => ("field", key, true),
                Finding::Value(value) => ("value", value, false),
            };
            let mut paths = Vec::new();
            json_paths(response, text, by_key, "$", &mut paths);
            format!("{model}: {what} `{text}` at {}", paths.join(", "))
        })
        .collect();
    untyped.sort();
    untyped.dedup();
    untyped
}

/// Full-model fixtures hold every field and value the API can send, so decoding them must leave
/// nothing in an `extra` map or an `Unknown` variant.
#[tokio::test]
async fn full_model_contracts_are_fully_typed() {
    let fixtures = fixture("requests");
    let full = fixtures
        .as_array()
        .unwrap()
        .iter()
        .enumerate()
        .filter(|(_, case)| case["fullModel"] == true)
        .map(|(i, case)| (format!("{i}: {}", case["operation"]), case));
    each_case("full models", full, |f| async move {
        let untyped = untyped_in(
            f["operation"].as_str().unwrap(),
            f["options"].clone(),
            &f["response"],
        )
        .await;
        assert_eq!(untyped, Vec::<String>::new(), "{}", f["operation"]);
    })
    .await;
}

/// The check above sees a field no model types and an enum value no variant covers, with paths.
#[tokio::test]
async fn untyped_fields_and_values_are_found() {
    let fixtures = fixture("requests");
    let case = fixtures
        .as_array()
        .unwrap()
        .iter()
        .find(|case| case["fullModel"] == true && case["operation"] == "assets.retrieve")
        .unwrap();
    let mut response = case["response"].clone();
    response["classification"]["moderation"]["futureField"] = json!(1);
    response["classification"]["moderation"]["decision"] = json!("future-status");
    assert_eq!(
        untyped_in("assets.retrieve", case["options"].clone(), &response).await,
        vec![
            "AssetModeration: field `futureField` at $.classification.moderation.futureField",
            "AssetModerationDecision: value `future-status` at $.classification.moderation.decision",
        ]
    );
}

/// Queued responses still pass through the real client, so every request contract holds against the mock.
#[tokio::test]
async fn request_contracts_through_the_mock() {
    let fixtures = fixture("requests");
    each_case(
        "mock requests",
        named(&fixtures, "operation"),
        |f| async move {
            let mock = MockServerClient::new().unwrap();
            mock.enqueue(200, f["response"].clone());
            let result = invoke(
                &mock,
                f["operation"].as_str().unwrap(),
                f["options"].clone(),
            )
            .await
            .unwrap();
            compare_typed(&result, &expected_result(f))
                .unwrap_or_else(|path| panic!("{}: {path}", f["operation"]));
            let requests = mock.requests();
            assert_eq!(requests.len(), 1);
            assert_eq!(
                whole_numbers(expected_request(f)),
                whole_numbers(common::describe(&requests[0]))
            );
            assert_eq!(mock.remaining_responses(), 0);
        },
    )
    .await;
}

// paths.json

#[tokio::test]
async fn path_safety_contracts() {
    let paths = fixture("paths");
    let mock = &MockServerClient::new().unwrap();
    each_case(
        "path rejections",
        named(&paths["rejections"], "operation"),
        |rejection| async move {
            let error = invoke(
                mock,
                rejection["operation"].as_str().unwrap(),
                rejection["options"].clone(),
            )
            .await
            .unwrap_err();
            assert_eq!(rejection["error"], error.code().as_str(), "{rejection}");
        },
    )
    .await;
    assert_eq!(mock.requests().len(), 0);
}

/// Fixture transforms a Rust type cannot hold, so `CdnTransform` already refuses them.
const TRANSFORMS_REJECTED_BY_TYPE: [(&str, &str); 3] = [
    ("[]", "CdnTransform is a selector or one set of options"),
    (
        "[{\"width\":1}]",
        "CdnTransform is a selector or one set of options",
    ),
    ("{\"width\":[10]}", "ImageTransformOptions::width is a u32"),
];

#[tokio::test]
async fn cdn_url_contracts() {
    let paths = fixture("paths");
    let client = &calmlens::ServerClient::new("key", "project-1").unwrap();
    each_case(
        "CDN URLs",
        named(&paths["cdnUrls"], "options"),
        |cdn| async move {
            let request = match serde_json::from_value::<CdnRequest>(cdn["options"].clone()) {
                Ok(request) => request,
                Err(cause) => {
                    let transform = &cdn["options"]["transform"];
                    let reason = TRANSFORMS_REJECTED_BY_TYPE
                        .iter()
                        .find(|(case, _)| {
                            serde_json::from_str::<Value>(case).unwrap() == *transform
                        })
                        .unwrap_or_else(|| panic!("{cdn}: {cause}"))
                        .1;
                    assert_eq!(cdn["error"], "sdk/invalid-argument", "{cdn}: {reason}");
                    return;
                }
            };
            // Every fixture option must reach the request; serde would otherwise ignore one silently.
            // An invalid transform cannot be re-encoded, so it is checked by presence.
            let mut without_transform = request.clone();
            without_transform.transform = None;
            let decoded = serde_json::to_value(without_transform).unwrap();
            for key in cdn["options"].as_object().unwrap().keys() {
                let kept = match key.as_str() {
                    "transform" => request.transform.is_some(),
                    _ => decoded.get(key).is_some(),
                };
                assert!(kept, "unsupported CDN option {key}: {cdn}");
            }
            let result = client.cdn().get_asset_url(&request);
            match cdn["url"].as_str() {
                Some(url) => assert_eq!(url, result.unwrap(), "{cdn}"),
                None => assert_eq!(cdn["error"], result.unwrap_err().code().as_str(), "{cdn}"),
            }
        },
    )
    .await;
}

// webhooks.json

#[tokio::test]
async fn webhook_verification_contracts() {
    let fixtures = fixture("webhooks");
    each_case(
        "webhook verification",
        named(&fixtures["verification"], "name"),
        |v| async move {
            assert_eq!(
                v["valid"].as_bool().unwrap(),
                calmlens::verify_webhook_signature(
                    v["body"].as_str().unwrap(),
                    v["signature"].as_str().unwrap(),
                    v["timestamp"].as_str().unwrap(),
                    v["secret"].as_str().unwrap(),
                    v["now"].as_u64().unwrap(),
                    v.get("toleranceSeconds")
                        .and_then(Value::as_u64)
                        .unwrap_or(calmlens::WEBHOOK_SIGNATURE_TOLERANCE_SECONDS)
                )
            );
        },
    )
    .await;
}

#[tokio::test]
async fn webhook_signature_contracts() {
    let fixtures = fixture("webhooks");
    each_case(
        "webhook signatures",
        named(&fixtures["signatures"], "timestamp"),
        |v| async move {
            let (body, timestamp, secret) = (
                v["body"].as_str().unwrap(),
                v["timestamp"].as_str().unwrap(),
                v["secret"].as_str().unwrap(),
            );
            let signature = calmlens::create_webhook_signature_header(body, timestamp, secret);
            assert_eq!(signature, v["signature"].as_str().unwrap());
            assert!(calmlens::verify_webhook_signature(
                body,
                &signature,
                timestamp,
                secret,
                timestamp.parse().unwrap(),
                300
            ));
        },
    )
    .await;
}

#[test]
fn a_signed_webhook_can_omit_severity_and_title() {
    let body = serde_json::to_vec(&serde_json::json!({
        "id": "evt_example", "type": "asset.allowed", "projectId": "proj_example",
        "createdAt": 1_700_000_000_000_u64
    }))
    .unwrap();
    let timestamp = "1700000000";
    let signature = calmlens::create_webhook_signature_header(&body, timestamp, "secret");
    let parsed = calmlens::construct_webhook_event_at(
        &body,
        &signature,
        timestamp,
        "secret",
        1_700_000_000,
        300,
    )
    .unwrap();
    assert_eq!(parsed.id, "evt_example");
    assert_eq!(parsed.severity, None);
    assert_eq!(parsed.title, None);
}

#[tokio::test]
async fn webhook_payload_contracts() {
    let fixtures = fixture("webhooks");
    each_case(
        "webhook payloads",
        fixtures["payloads"]
            .as_array()
            .unwrap()
            .iter()
            .enumerate()
            .map(|(i, item)| (format!("{i}: {}", item["event"]["type"]), item)),
        |item| async move {
            let expected = &item["payload"];
            let parsed =
                calmlens::parse_webhook_event(serde_json::to_vec(expected).unwrap()).unwrap();
            assert_eq!(parsed.id, expected["id"].as_str().unwrap());
            assert_eq!(serde_json::to_value(&parsed).unwrap(), *expected);
            // The same conversion CalmLens applies to a stored event before delivering it.
            // An event built in code may leave out what the API always sets, such as its actor.
            let event: Event = typed(common::complete::<Event>(item["event"].clone()));
            assert_eq!(
                serde_json::to_value(WebhookEventPayload::from_event(&event)).unwrap(),
                *expected
            );
        },
    )
    .await;
}

#[tokio::test]
async fn future_webhook_fields_and_types_are_accepted() {
    let fixtures = fixture("webhooks");
    each_case(
        "webhook parsing",
        named(&fixtures["parsing"], "expectedType"),
        |f| async move {
            let event = calmlens::construct_webhook_event_at(
                f["body"].as_str().unwrap(),
                f["signature"].as_str().unwrap(),
                f["timestamp"].as_str().unwrap(),
                f["secret"].as_str().unwrap(),
                f["now"].as_u64().unwrap(),
                300,
            )
            .unwrap();
            assert_eq!(
                event.event_type.as_str(),
                f["expectedType"].as_str().unwrap()
            );
            assert_eq!(event.facts[0].key, f["expectedFactKey"].as_str().unwrap());
            assert_eq!(event.facts[0].value, serde_json::json!({"count": 3}));
        },
    )
    .await;
}

/// The fixture's headers as an `http::HeaderMap`, with a list as a repeated header.
fn header_map(headers: &Value) -> http::HeaderMap {
    let mut map = http::HeaderMap::new();
    for (name, value) in headers.as_object().unwrap() {
        let name = http::HeaderName::from_bytes(name.as_bytes()).unwrap();
        let values = match value {
            Value::Array(values) => values.clone(),
            single => vec![single.clone()],
        };
        for value in values {
            map.append(&name, value.as_str().unwrap().parse().unwrap());
        }
    }
    map
}

#[tokio::test]
async fn webhook_header_contracts() {
    let fixtures = fixture("webhooks");
    each_case(
        "webhook headers",
        named(&fixtures["headerCases"], "name"),
        |c| async move {
            let headers = header_map(&c["headers"]);
            let valid = calmlens::verify_webhook_headers(
                c["body"].as_str().unwrap(),
                &headers,
                c["secret"].as_str().unwrap(),
                c["now"].as_u64().unwrap(),
                calmlens::WEBHOOK_SIGNATURE_TOLERANCE_SECONDS,
            );
            assert_eq!(c["valid"].as_bool().unwrap(), valid, "{}", c["name"]);
        },
    )
    .await;
}

fn construct(case: &Value) -> calmlens::Result<WebhookEventPayload> {
    calmlens::construct_webhook_event_at(
        case["body"].as_str().unwrap(),
        case["signature"].as_str().unwrap(),
        case["timestamp"].as_str().unwrap(),
        case["secret"].as_str().unwrap(),
        case["now"].as_u64().unwrap(),
        calmlens::WEBHOOK_SIGNATURE_TOLERANCE_SECONDS,
    )
}

#[tokio::test]
async fn webhook_parse_error_contracts() {
    let fixtures = fixture("webhooks");
    each_case(
        "webhook parse errors",
        named(&fixtures["parseErrors"], "name"),
        |c| async move {
            let error = construct(c).unwrap_err();
            assert_eq!(error.code().as_str(), c["error"], "{}", c["name"]);
        },
    )
    .await;
}

#[tokio::test]
async fn webhook_parsed_contracts() {
    let fixtures = fixture("webhooks");
    each_case(
        "webhook parsed",
        named(&fixtures["parsed"], "name"),
        |c| async move {
            let expected = &c["expected"];
            let event = construct(c).unwrap();
            assert_eq!(event.json(), *expected, "{}", c["name"]);
            assert_eq!(
                (
                    event.id.as_str(),
                    event.event_type.as_str(),
                    event.created_at
                ),
                (
                    expected["id"].as_str().unwrap(),
                    expected["type"].as_str().unwrap(),
                    expected["createdAt"].as_u64().unwrap()
                )
            );
            assert_eq!(event.project_id, expected["projectId"].as_str().unwrap());
            assert_eq!(
                event.resource.as_ref().map(|resource| (
                    resource.kind.as_str(),
                    resource.id.as_str(),
                    resource.sequence
                )),
                expected["resource"].as_object().map(|resource| (
                    resource["kind"].as_str().unwrap(),
                    resource["id"].as_str().unwrap(),
                    resource["sequence"].as_u64().unwrap()
                ))
            );
            assert_eq!(event.is_test(), c["isTest"].as_bool().unwrap());
        },
    )
    .await;
}

#[tokio::test]
async fn webhook_test_fact_contracts() {
    let fixtures = fixture("webhooks");
    each_case(
        "webhook test facts",
        named(&fixtures["testFacts"], "name"),
        |c| async move {
            let event: WebhookEventPayload = typed(c["event"].clone());
            assert_eq!(
                event.is_test(),
                c["isTest"].as_bool().unwrap(),
                "{}",
                c["name"]
            );
        },
    )
    .await;
}

// webhooks.json `factLookups` and `factObjects`: an event's facts by key, the first value of a
// repeated key.

#[tokio::test]
async fn webhook_fact_contracts() {
    let fixtures = fixture("webhooks");
    each_case(
        "event fact lookups",
        named(&fixtures["factLookups"], "name"),
        |c| async move {
            let event: WebhookEventPayload = typed(c["event"].clone());
            let key = c["key"].as_str().unwrap();
            let value = calmlens::get_event_fact(&event, key).cloned();
            // A fact whose value is null is present; a key the event lacks is not.
            let present = event.facts.iter().any(|fact| fact.key == key);
            assert_eq!(value.is_some(), present, "{}", c["name"]);
            assert_eq!(value.unwrap_or(Value::Null), c["value"], "{}", c["name"]);
        },
    )
    .await;
    each_case(
        "event fact objects",
        named(&fixtures["factObjects"], "name"),
        |c| async move {
            let event: WebhookEventPayload = typed(c["event"].clone());
            assert_eq!(
                Value::Object(calmlens::get_event_facts(&event)),
                c["facts"],
                "{}",
                c["name"]
            );
        },
    )
    .await;
}

#[tokio::test]
async fn webhook_resource_sequence_contracts() {
    let fixtures = fixture("webhooks");
    each_case(
        "webhook resource sequences",
        named(&fixtures["resourceSequences"], "name"),
        |c| async move {
            let event: WebhookEventPayload = typed(c["event"].clone());
            let last_sequence = c["lastSequence"].as_u64();
            assert!(c["lastSequence"].is_null() || last_sequence.is_some());
            assert_eq!(
                calmlens::is_newer_event(&event, last_sequence),
                c["newer"].as_bool().unwrap(),
                "{}",
                c["name"]
            );
        },
    )
    .await;
}

#[tokio::test]
async fn webhook_round_trip_contracts() {
    let fixtures = fixture("webhooks");
    each_case(
        "webhook round trips",
        named(&fixtures["roundTrips"], "name"),
        |c| async move {
            // An event built in code may leave out what the API always sets, such as its actor.
            let event: Event = typed(common::complete::<Event>(c["event"].clone()));
            let payload = WebhookEventPayload::from_event(&event);
            assert_eq!(serde_json::to_value(&payload).unwrap(), c["payload"]);
            let body = c["body"].as_str().unwrap();
            let timestamp = c["timestampSeconds"].as_u64().unwrap();
            let secret = c["secret"].as_str().unwrap();
            let headers = calmlens::create_webhook_headers(
                body,
                c["deliveryId"].as_str().unwrap(),
                timestamp,
                secret,
            )
            .unwrap();
            assert_eq!(headers, header_map(&c["headers"]));
            let parsed = calmlens::construct_webhook_event_at(
                body,
                headers[calmlens::WEBHOOK_SIGNATURE_HEADER]
                    .to_str()
                    .unwrap(),
                headers[calmlens::WEBHOOK_TIMESTAMP_HEADER]
                    .to_str()
                    .unwrap(),
                secret,
                timestamp,
                calmlens::WEBHOOK_SIGNATURE_TOLERANCE_SECONDS,
            )
            .unwrap();
            assert_eq!(parsed.json(), c["payload"]);
            assert_eq!(parsed.is_test(), c["isTest"].as_bool().unwrap());
        },
    )
    .await;
}

#[test]
fn webhook_verification_uses_exact_raw_bytes() {
    // 0xff is not valid UTF-8, so this body cannot be passed through a `&str`.
    let body: &[u8] = b"{\"a\":\"\xff\"}";
    let header = calmlens::create_webhook_signature_header(body, "1700000000", "key");
    let verify = |body: &[u8]| {
        calmlens::verify_webhook_signature(body, &header, "1700000000", "key", 1_700_000_000, 300)
    };
    assert!(verify(body));
    assert!(!verify(String::from_utf8_lossy(body).as_bytes()));
    let mut tampered = body.to_vec();
    tampered[6] = 0xfe;
    assert!(!verify(&tampered));
}

/// `construct_webhook_event` reads the real clock, which the fixtures cannot fix.
#[test]
fn construct_webhook_event_checks_against_the_current_time() {
    let body = r#"{"id":"event-1","type":"asset.blocked","createdAt":1,"projectId":"p"}"#;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let fresh = calmlens::create_webhook_headers(body, "delivery-1", now, "secret").unwrap();
    let event = calmlens::construct_webhook_event(body, &fresh, "secret").unwrap();
    assert_eq!(event.id, "event-1");
    let stale = calmlens::create_webhook_headers(
        body,
        "delivery-1",
        now - calmlens::WEBHOOK_SIGNATURE_TOLERANCE_SECONDS - 60,
        "secret",
    )
    .unwrap();
    let error = calmlens::construct_webhook_event(body, &stale, "secret").unwrap_err();
    assert_eq!(error.code(), &"sdk/invalid-webhook-signature");
}

#[test]
fn create_webhook_headers_refuses_a_delivery_id_a_header_cannot_hold() {
    let invalid = calmlens::create_webhook_headers("{}", "bad\nid", 0, "secret").unwrap_err();
    assert_eq!(invalid.code().as_str(), "sdk/invalid-argument");
}

// client-tokens.json

fn client_token_options(options: &Value) -> Result<SignClientToken, serde_json::Error> {
    let mut normalized = options.clone();
    if let Some(obj) = normalized.as_object_mut() {
        if obj.get("read") == Some(&Value::Bool(true)) {
            obj.insert("read".into(), json!({}));
        } else if obj.get("read") == Some(&Value::Bool(false)) {
            obj.remove("read");
        }
    }
    serde_json::from_value(normalized)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn hmac_hex(key: &str, message: &str) -> String {
    use hmac::{Hmac, Mac};
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(key.as_bytes()).unwrap();
    mac.update(message.as_bytes());
    hex(&mac.finalize().into_bytes())
}

/// The claims of a well-formed `clct_<body>.<signature>` token, its body and its signature.
fn decode_token(token: &str, prefix: &str) -> Option<(Map<String, Value>, String, String)> {
    use base64::Engine;
    let (body, signature) = token.strip_prefix(prefix)?.split_once('.')?;
    if signature.contains('.') || body.is_empty() {
        return None;
    }
    let claims = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(body)
        .ok()?;
    let claims: Map<String, Value> = serde_json::from_slice(&claims).ok()?;
    Some((claims, body.into(), signature.into()))
}

/// Asset URLs are signed locally exactly as the shared reference signs them, and refused
/// options are `sdk/invalid-argument` (or, for a fractional lifetime, not representable).
#[test]
fn asset_url_signing_contracts() {
    let file = fixture("signed-asset-urls");
    let cases = file["signing"].as_array().unwrap();
    for c in cases {
        let options: SignAssetUrlOptions = serde_json::from_value(c["options"].clone()).unwrap();
        let signed = testing::sign_asset_url(
            c["apiKey"].as_str().unwrap(),
            c["clientProjectId"].as_str().unwrap(),
            c["cdnBaseUrl"].as_str().unwrap(),
            options,
            c["now"].as_u64().unwrap(),
        )
        .unwrap();
        let expected = &c["expected"];
        assert_eq!(
            signed.url,
            expected["url"].as_str().unwrap(),
            "{}",
            c["name"]
        );
        assert_eq!(
            signed.expires_at,
            expected["expiresAt"].as_u64().unwrap(),
            "{}",
            c["name"]
        );
    }
    for c in file["transformSigning"].as_array().unwrap() {
        let options: CdnRequest = serde_json::from_value(c["options"].clone()).unwrap();
        let client = calmlens::ServerClient::builder(
            c["apiKey"].as_str().unwrap(),
            c["clientProjectId"].as_str().unwrap(),
        )
        .cdn_base_url(c["cdnBaseUrl"].as_str().unwrap())
        .build()
        .unwrap();
        assert_eq!(
            client.cdn().sign_transform_url(&options).unwrap(),
            c["expected"]["url"].as_str().unwrap(),
            "{}",
            c["name"]
        );
    }
    let first = &cases[0];
    for c in file["rejections"].as_array().unwrap() {
        let Ok(options) = serde_json::from_value::<SignAssetUrlOptions>(c["options"].clone())
        else {
            assert_eq!(
                c["name"], "fractional lifetime",
                "only a fractional lifetime can't decode"
            );
            continue;
        };
        let error = testing::sign_asset_url(
            first["apiKey"].as_str().unwrap(),
            first["clientProjectId"].as_str().unwrap(),
            first["cdnBaseUrl"].as_str().unwrap(),
            options,
            first["now"].as_u64().unwrap(),
        )
        .unwrap_err();
        assert_eq!(
            error.code().as_str(),
            c["error"].as_str().unwrap(),
            "{}",
            c["name"]
        );
    }
}

/// Client tokens are signed locally exactly as the shared reference signs them: the same
/// token at the same time and nonce, and from the real client the same claims, body encoding, key
/// hash and signature with the real clock and a fresh nonce.
#[tokio::test]
async fn client_token_signing_contracts() {
    use base64::Engine;
    use sha2::Digest;
    let file = &fixture("client-tokens");
    let (prefix, context) = (
        file["prefix"].as_str().unwrap(),
        file["signingContext"].as_str().unwrap(),
    );
    each_case(
        "client token signing",
        named(&file["signing"], "name"),
        |c| async move {
            let api_key = c["apiKey"].as_str().unwrap();
            let project_id = c["projectId"].as_str().unwrap();
            let expected = &c["expected"];
            let options = client_token_options(&c["options"]).unwrap();
            let signed = testing::sign_client_token(
                api_key,
                project_id,
                options.clone(),
                c["now"].as_u64().unwrap(),
                c["nonce"].as_str().unwrap(),
            )
            .unwrap();
            assert_eq!(signed.token, expected["token"].as_str().unwrap());
            assert_eq!(signed.expires_at, expected["expiresAt"].as_u64().unwrap());
            let (claims, body, signature) = decode_token(&signed.token, prefix).unwrap();
            assert_eq!(&Value::Object(claims), &expected["claims"]);
            assert_eq!(body, expected["body"].as_str().unwrap());
            let body_json = base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(&body)
                .unwrap();
            assert_eq!(
                String::from_utf8(body_json).unwrap(),
                expected["bodyJson"].as_str().unwrap()
            );
            assert_eq!(signature, expected["signature"].as_str().unwrap());

            // The real client: the same claims with a fresh nonce (when single-use) and the real clock.
            let before = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_millis() as u64;
            let client = ServerClient::new(api_key, project_id).unwrap();
            let live = client.client_tokens().sign(options).unwrap();
            let (claims, body, signature) = decode_token(&live.token, prefix).unwrap();
            let mut wanted = expected["claims"].as_object().unwrap().clone();
            wanted.remove("e");
            let mut compared = claims.clone();
            compared.remove("e");
            if let (Some(Value::Object(got_u)), Some(Value::Object(want_u))) =
                (compared.get_mut("u"), wanted.get_mut("u"))
            {
                if want_u.contains_key("n") {
                    assert_ne!(got_u.get("n"), want_u.get("n"));
                    assert!(got_u
                        .get("n")
                        .and_then(Value::as_str)
                        .is_some_and(|n| !n.is_empty()));
                    got_u.remove("n");
                    want_u.remove("n");
                }
            }
            assert_eq!(compared, wanted);
            let lifetime = c["options"]["expiresIn"]
                .as_u64()
                .unwrap_or(file["defaultExpiresInSeconds"].as_u64().unwrap())
                .min(file["maxExpiresInSeconds"].as_u64().unwrap())
                * 1000;
            let expiry = claims["e"].as_u64().unwrap();
            assert_eq!(live.expires_at, expiry);
            assert!((before + lifetime..before + lifetime + 5_000).contains(&expiry));
            let secret = hex(&sha2::Sha256::digest(api_key.as_bytes()));
            assert_eq!(secret, expected["signingSecret"].as_str().unwrap());
            assert_eq!(signature, hmac_hex(&secret, &format!("{context}{body}")));
        },
    )
    .await;
}

/// Lifetimes a `u32` cannot hold, so `SignClientToken` cannot express them.
const CLIENT_TOKEN_OPTIONS_REFUSED_BY_TYPE: [(&str, &str); 2] = [
    ("negative lifetime", "SignClientToken::expires_in is a u32"),
    (
        "fractional lifetime",
        "SignClientToken::expires_in is a u32",
    ),
];

/// Options the reference refuses are `sdk/invalid-argument` from the client and the testing
/// signer alike, or can't be expressed in the options' types.
#[tokio::test]
async fn client_token_rejection_contracts() {
    let file = &fixture("client-tokens");
    each_case(
        "client token rejections",
        named(&file["rejections"], "name"),
        |c| async move {
            let name = c["name"].as_str().unwrap();
            let options = client_token_options(&c["options"]);
            if let Some((_, reason)) = CLIENT_TOKEN_OPTIONS_REFUSED_BY_TYPE
                .iter()
                .find(|(case, _)| *case == name)
            {
                assert!(options.is_err(), "{name}: {reason}, yet it decoded");
                return;
            }
            let api_key = c["apiKey"].as_str().unwrap();
            let project_id = c["options"]["projectId"].as_str().unwrap();
            let client = ServerClient::new(api_key, project_id).unwrap();
            let error = client.client_tokens().sign(options.unwrap()).unwrap_err();
            assert_eq!(error.code().as_str(), c["error"], "{name}");
            let error = testing::sign_client_token(
                api_key,
                project_id,
                client_token_options(&c["options"]).unwrap(),
                0,
                "n",
            )
            .unwrap_err();
            assert_eq!(error.code().as_str(), c["error"], "{name}");
        },
    )
    .await;
}

/// A lifetime over an hour is refused rather than shortened, and an email must be an email
/// address.
#[test]
fn client_token_limits() {
    let author = || ClientTokenAuthor::new("user-1").name("Priya");
    let sign = |options: SignClientToken| {
        testing::sign_client_token("clsk_test_key", "project-1", options, 0, "n")
    };
    let hour = sign(SignClientToken::new().author(author()).expires_in(3600)).unwrap();
    assert_eq!(hour.expires_at, 3_600_000);
    let client = ServerClient::new("clsk_test_key", "project-1").unwrap();
    for ttl in [3601, 7200] {
        let options = SignClientToken::new().author(author()).expires_in(ttl);
        let error = client.client_tokens().sign(options.clone()).unwrap_err();
        assert_eq!(error.code().as_str(), "sdk/invalid-argument", "{ttl}");
        let error = sign(options).unwrap_err();
        assert_eq!(error.code().as_str(), "sdk/invalid-argument", "{ttl}");
    }
    let long = format!("{}@example.com", "a".repeat(310));
    for email in [
        "priya",
        "priya@",
        "@example.com",
        "pri ya@example.com",
        "a@b@c",
        &long,
    ] {
        let error = sign(SignClientToken::new().author(author().email(email))).unwrap_err();
        assert_eq!(error.code().as_str(), "sdk/invalid-argument", "{email}");
    }
    let signed = sign(SignClientToken::new().author(author().email("priya@example.com"))).unwrap();
    assert_eq!(signed.expires_at, 600_000);
}

/// `read.accept` takes any mix of file types, at most 20 different ones and 500 characters.
#[test]
fn client_token_accept_takes_file_types() {
    let distinct = |count: usize| {
        let types: Vec<String> = (0..count).map(|n| format!("image/x-{n}")).collect();
        types.join(",")
    };
    let of_length = |length: usize| format!("image/{}", "a".repeat(length - "image/".len()));
    for (accept, valid) in [
        ("image, Video/MP4,.PDF".to_owned(), true),
        ("plaintext-document".to_owned(), true),
        (distinct(20), true),
        (distinct(20) + ",image/x-0", true),
        (distinct(21), false),
        (of_length(500), true),
        (of_length(501), false),
        ("image,.zip".to_owned(), false),
        ("images".to_owned(), false),
        ("*/*".to_owned(), false),
        (" , ".to_owned(), false),
    ] {
        let options = SignClientToken::new().read(ClientTokenRead::new().accept(&accept));
        let signed = testing::sign_client_token("clsk_test_key", "project-1", options, 0, "n");
        match signed {
            Ok(_) => assert!(valid, "{accept:?} was signed"),
            Err(error) => {
                assert!(!valid, "{accept:?} was refused");
                assert_eq!(error.code(), &ErrorCode::InvalidArgument);
            }
        }
    }
}

/// The server's check that a token is well formed and its signature verifies with the key's
/// hash; the Rust SDK signs tokens but never decodes them, so this documents the rules the
/// tokens it signs must meet.
#[tokio::test]
async fn client_token_verification_contracts() {
    use sha2::Digest;
    let file = &fixture("client-tokens");
    let (prefix, context) = (
        file["prefix"].as_str().unwrap(),
        file["signingContext"].as_str().unwrap(),
    );
    each_case(
        "client token verification",
        named(&file["verification"], "name"),
        |c| async move {
            let secret = hex(&sha2::Sha256::digest(
                c["apiKey"].as_str().unwrap().as_bytes(),
            ));
            let verified = decode_token(c["token"].as_str().unwrap(), prefix).is_some_and(
                |(claims, body, signature)| {
                    let non_empty = |obj: &Map<String, Value>, key: &str| {
                        obj.get(key)
                            .and_then(Value::as_str)
                            .is_some_and(|s| !s.is_empty())
                    };
                    let opt_str = |obj: &Map<String, Value>, key: &str| {
                        obj.get(key).is_none_or(Value::is_string)
                    };
                    let valid_sig = signature.len() == 64
                        && signature
                            .bytes()
                            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
                    let has_cap = claims.contains_key("r")
                        || claims.contains_key("u")
                        || claims.contains_key("a");
                    let valid_u = claims.get("u").is_none_or(|u| {
                        u.as_object().is_some_and(|obj| {
                            non_empty(obj, "u")
                                && obj
                                    .get("n")
                                    .is_none_or(|n| n.as_str().is_some_and(|s| !s.is_empty()))
                                && opt_str(obj, "x")
                                && opt_str(obj, "p")
                        })
                    });
                    let valid_r = claims.get("r").is_none_or(|r| {
                        r.as_object().is_some_and(|obj| {
                            obj.get("f")
                                .is_none_or(|f| f.as_str().is_some_and(|s| !s.is_empty()))
                                && opt_str(obj, "t")
                        })
                    });
                    let valid_a = claims.get("a").is_none_or(|a| {
                        a.as_object().is_some_and(|obj| {
                            non_empty(obj, "u")
                                && obj["u"].as_str().unwrap().encode_utf16().count() <= 256
                                && opt_str(obj, "n")
                                && opt_str(obj, "a")
                                && opt_str(obj, "m")
                        })
                    });
                    let well_formed = valid_sig
                        && claims.get("v") == Some(&json!(1))
                        && non_empty(&claims, "p")
                        && non_empty(&claims, "k")
                        && claims.get("e").is_some_and(|e| e.is_u64())
                        && has_cap
                        && valid_u
                        && valid_r
                        && valid_a;
                    well_formed && signature == hmac_hex(&secret, &format!("{context}{body}"))
                },
            );
            assert_eq!(verified, c["decodesAndVerifies"].as_bool().unwrap());
        },
    )
    .await;
}

// transform-options.json

/// Every transform option, decoded into `ImageTransformOptions` and serialized, gives the selector
/// the CDN writes for it: an option the type doesn't know lands in `extra` and fails here.
#[tokio::test]
async fn transform_option_contracts() {
    let fixture = fixture("transform-options");
    each_case(
        "transform options",
        named(&fixture["cases"], "selector"),
        |case| async move {
            let options: ImageTransformOptions =
                serde_json::from_value(case["options"].clone()).unwrap();
            assert!(
                options.extra.is_empty(),
                "{}: {:?}",
                case["options"],
                options.extra
            );
            let selector = CdnTransform::from(options).selector().unwrap();
            assert_eq!(selector, case["selector"].as_str().unwrap());
        },
    )
    .await;
}

/// Which transform options and values are valid is the CDN's to decide: every option set
/// transform-options.json lists as invalid is sent in the URL as given, and the mock CDN's check
/// refuses it with `transform-options/invalid`, as the CDN does. Only an option name that can't be
/// a selector key is refused, before a URL is built.
#[tokio::test]
async fn transform_options_are_left_to_the_cdn() {
    let client = calmlens::ServerClient::new("key", "project-1").unwrap();
    let mock = MockServerClient::in_memory(MockOptions::new()).unwrap();
    let image = mock
        .assets()
        .classify(
            SubmitAsset::new("x.png", Content::bytes(&b"png"[..], "image/png"))
                .processing_options(ProcessingOptions::new().retain_content(true))
                .visibility(Visibility::Public),
        )
        .await
        .unwrap();
    let mut sent = 0;
    for case in fixture("transform-options")["invalid"].as_array().unwrap() {
        // ImageTransformOptions holds unknown options in `extra`; a case whose values it can't
        // hold, or whose keys it drops, can't be built with this SDK.
        let Ok(options) = serde_json::from_value::<ImageTransformOptions>(case["options"].clone())
        else {
            continue;
        };
        if serde_json::to_value(&options).unwrap() != case["options"] {
            continue;
        }
        let transform = CdnTransform::from(options);
        let selector = transform.selector().unwrap();
        assert_eq!(
            client
                .cdn()
                .get_asset_url(
                    &CdnRequest::asset("asset-1")
                        .resource(CdnResource::Rendered)
                        .transform(transform.clone())
                )
                .unwrap(),
            format!("https://cdn.calmlens.com/v1/assets/project-1/asset-1/rendered/{selector}"),
            "{case}"
        );
        let response = mock
            .cdn()
            .serve(
                CdnRequest::new()
                    .asset_id(image.id.clone())
                    .transform(transform),
            )
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 400, "{case}");
        let body: Value = serde_json::from_slice(&response.bytes().await.unwrap()).unwrap();
        assert_eq!(body["code"], "transform-options/invalid", "{case}");
        sent += 1;
    }
    assert_ne!(sent, 0, "no invalid case could be built");
    let named = serde_json::from_value::<ImageTransformOptions>(json!({"Not/AName": 1})).unwrap();
    let error = client
        .cdn()
        .get_asset_url(&CdnRequest::asset("asset-1").transform(named))
        .unwrap_err();
    assert_eq!(error.code(), &ErrorCode::InvalidArgument);
}

// upload-mime-types.json

/// Which upload types are accepted is the API's to decide: each type upload-mime-types.json lists
/// as refused is sent and the API's refusal raised, and the mock API's check refuses it as the API
/// does. Only content without a type is refused, with `upload/unsupported-type`, before anything
/// is sent.
#[tokio::test]
async fn upload_mime_types_are_left_to_the_api() {
    let in_memory = MockServerClient::in_memory(MockOptions::new()).unwrap();
    let mock = MockServerClient::new().unwrap();
    let refused = fixture("upload-mime-types")["refused"].clone();
    let refused = refused.as_array().unwrap();
    assert!(
        !refused.is_empty(),
        "upload-mime-types.json has no refused types"
    );
    for kind in refused {
        let kind = kind.as_str().unwrap();
        let upload = || SubmitAsset::new("x", Content::bytes(b"hello".to_vec(), kind));
        mock.enqueue_api_error("upload/unsupported-type", "Unsupported");
        let error = mock.assets().create(upload()).await.unwrap_err();
        assert_eq!(
            (error.code(), error.status().map(|status| status.as_u16())),
            (&ErrorCode::UploadUnsupportedType, Some(415)),
            "{kind}"
        );
        assert_eq!(
            mock.last_request().unwrap().query_param("contentType"),
            Some(kind)
        );
        let error = in_memory.assets().create(upload()).await.unwrap_err();
        assert_eq!(error.code(), &ErrorCode::UploadUnsupportedType, "{kind}");
    }
    let sent = mock.requests().len();
    assert_eq!(sent, refused.len());
    for kind in ["", " "] {
        let error = mock
            .assets()
            .create(SubmitAsset::new(
                "x",
                Content::bytes(b"hello".to_vec(), kind),
            ))
            .await
            .unwrap_err();
        assert_eq!(error.code(), &ErrorCode::UploadUnsupportedType, "{kind:?}");
        assert_eq!(error.status(), None, "{kind:?}");
    }
    assert_eq!(mock.requests().len(), sent);
}

#[tokio::test]
async fn validation_and_urls() {
    let client = calmlens::ServerClient::new("key", "project-1").unwrap();
    let invalid_base64 = SubmitAsset::new(
        "x",
        Content {
            mime_type: "text/plain".into(),
            payload: Payload::Base64("!".into()),
            ..Default::default()
        },
    );
    assert_eq!(
        client
            .assets()
            .create(invalid_base64)
            .await
            .unwrap_err()
            .code(),
        &ErrorCode::UploadPayloadInvalid
    );
    let both = CdnRequest::asset("x")
        .resource(CdnResource::Rendered)
        .lens("one")
        .transform("format=avif");
    assert_eq!(
        client.cdn().get_asset_url(&both).unwrap(),
        "https://cdn.calmlens.com/v1/assets/project-1/x/rendered/@one,format=avif"
    );
    // Which resource takes a lens is the CDN's to decide.
    let original = CdnRequest::asset("x")
        .resource(CdnResource::Original)
        .lens("one");
    assert_eq!(
        client.cdn().get_asset_url(&original).unwrap(),
        "https://cdn.calmlens.com/v1/assets/project-1/x/original/@one"
    );
    // A resource this version doesn't know is one encoded path segment.
    let unknown = CdnRequest::asset("x").resource("content/x");
    assert_eq!(
        client.cdn().get_asset_url(&unknown).unwrap(),
        "https://cdn.calmlens.com/v1/assets/project-1/x/content%2Fx"
    );
    for resource in ["", ".", ".."] {
        let error = client
            .cdn()
            .get_asset_url(&CdnRequest::asset("x").resource(resource))
            .unwrap_err();
        assert_eq!(error.code(), &ErrorCode::InvalidArgument, "{resource:?}");
    }
    // A region is sent as a JSON string, whatever it holds.
    let claimed = CdnRequest::asset("x").viewer_claims(ViewerClaims::new().region("X\"Y"));
    assert_eq!(
        client.cdn().get_asset_url(&claimed).unwrap(),
        "https://cdn.calmlens.com/v1/assets/project-1/x/rendered?viewerClaims=%7B%22region%22%3A%22X%5C%22Y%22%7D"
    );
}

#[test]
fn structured_transform_numbers_format_like_javascript() {
    for (number, text) in [
        (json!(1e21), "1e%2B21"),
        (json!(1.5e-7), "1.5e-7"),
        (json!(0.000001), "0.000001"),
        (json!(123456789012345680000.0), "123456789012345680000"),
        (json!(-2.5), "-2.5"),
        (json!(-0.0), "0"),
        (json!(-3), "-3"),
    ] {
        let options: ImageTransformOptions =
            serde_json::from_value(json!({ "blur": number })).unwrap();
        assert_eq!(
            CdnTransform::from(options).selector().unwrap(),
            format!("blur={text}"),
            "{number}"
        );
    }
}

// mock-scenarios.json: replayed against `MockServerClient::in_memory`.

/// Follows a dotted path: numeric segments index arrays, `length` is an array's length.
fn at(value: &Value, path: &str) -> Value {
    path.split('.')
        .fold(value.clone(), |current, segment| match current {
            Value::Array(items) if segment == "length" => json!(items.len()),
            Value::Array(items) => segment
                .parse::<usize>()
                .ok()
                .and_then(|index| items.get(index).cloned())
                .unwrap_or(Value::Null),
            Value::Object(map) => map.get(segment).cloned().unwrap_or(Value::Null),
            _ => Value::Null,
        })
}

/// `value` with its markers replaced: `$ref` (a saved result or a path in it), `$concat`,
/// `$withoutSuffix` and `$base64Repeat`.
fn resolve(value: &Value, saved: &HashMap<String, Value>) -> Value {
    use base64::Engine;
    match value {
        Value::Object(map) if map.contains_key("$ref") => {
            let reference = map["$ref"].as_str().unwrap();
            match reference.split_once('.') {
                Some((name, rest)) => at(&saved[name], rest),
                None => saved[reference].clone(),
            }
        }
        Value::Object(map) if map.contains_key("$concat") => {
            let parts = map["$concat"].as_array().unwrap();
            json!(parts
                .iter()
                .map(|part| match resolve(part, saved) {
                    Value::String(text) => text,
                    other => other.to_string(),
                })
                .collect::<String>())
        }
        Value::Object(map) if map.contains_key("$withoutSuffix") => {
            let spec = &map["$withoutSuffix"];
            let text = match resolve(&spec["value"], saved) {
                Value::String(text) => text,
                other => other.to_string(),
            };
            let suffix = spec["suffix"].as_str().unwrap();
            json!(text.strip_suffix(suffix).unwrap_or(&text))
        }
        Value::Object(map) if map.contains_key("$base64Repeat") => {
            let spec = &map["$base64Repeat"];
            let text = spec["text"]
                .as_str()
                .unwrap()
                .repeat(spec["count"].as_u64().unwrap() as usize);
            json!(base64::engine::general_purpose::STANDARD.encode(text))
        }
        Value::Object(map) => Value::Object(
            map.iter()
                .map(|(key, item)| (key.clone(), resolve(item, saved)))
                .collect(),
        ),
        Value::Array(items) => {
            Value::Array(items.iter().map(|item| resolve(item, saved)).collect())
        }
        other => other.clone(),
    }
}

/// Collects an iterator's items, as scenarios expect them.
async fn collect<T: serde::Serialize>(
    stream: futures_util::stream::BoxStream<'static, calmlens::Result<T>>,
) -> calmlens::Result<Value> {
    use futures_util::TryStreamExt;
    let items: Vec<T> = stream.try_collect().await?;
    Ok(serde_json::to_value(items).unwrap())
}

/// `mock.failNext` and `mock.failRequests` arguments as failure options.
fn failure_options(args: &Value) -> testing::MockFailureOptions {
    let mut options = testing::MockFailureOptions::new();
    if let Some(operation) = args["operation"].as_str() {
        options = options.operation(operation);
    }
    if let Some(times) = args["times"].as_u64() {
        options = options.times(times as u32);
    }
    if let Some(details) = args["details"].as_object() {
        options = options.details(details.clone());
    }
    if let Some(seconds) = args["retryAfter"].as_u64() {
        options = options.retry_after(seconds as u32);
    }
    options
}

/// A scenario failure for `mock.failNext`.
fn failure(name: &str) -> testing::MockFailure {
    match name {
        "transport-error" => testing::MockFailure::TransportError,
        "timeout" => testing::MockFailure::Timeout,
        code => testing::MockFailure::Api(ErrorCode::parse(code)),
    }
}

/// Builds a decision spec with the decision builder, in the order the fixture lists its calls.
fn build_decision(spec: &Value) -> calmlens::Result<MockDecision> {
    if let Some(status) = spec.as_str() {
        return Ok(MockDecision::new(status.parse()?));
    }
    let mut decision = MockDecision::new(spec["status"].as_str().unwrap().parse()?);
    for flag in spec["flags"].as_array().into_iter().flatten() {
        let qualifiers: Vec<(&str, f64)> = flag["qualifiers"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(qualifier, score)| (qualifier.as_str(), score.as_f64().unwrap()))
            .collect();
        let category = flag["category"].as_str().unwrap();
        decision = decision.flag(category, flag["score"].as_f64().unwrap(), &qualifiers)?;
    }
    for category in spec["notEvaluated"].as_array().into_iter().flatten() {
        decision = decision.not_evaluated(category.as_str().unwrap())?;
    }
    for region in spec["regions"].as_array().into_iter().flatten() {
        decision = decision.region(
            region["region"].as_str().unwrap(),
            region["status"].as_str().unwrap(),
            region["rule"].as_str().unwrap(),
            region["category"].as_str(),
        )?;
    }
    if let Some(review) = spec.get("pendingReview") {
        let categories: Vec<&str> = review["uncertainCategories"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|category| category.as_str().unwrap())
            .collect();
        decision = decision.pending_review(review["reason"].as_str().unwrap(), &categories)?;
    }
    if let Some(ocr) = spec.get("ocr") {
        let regions: Vec<calmlens::models::TextRegion> =
            serde_json::from_value(ocr["textRegions"].clone()).unwrap_or_default();
        decision = decision.with_ocr(ocr["text"].as_str(), &regions);
    }
    if let Some(found) = spec.get("linkDetection") {
        let qr_codes: Vec<calmlens::models::DetectedQrCode> =
            serde_json::from_value(found["qrCodes"].clone()).unwrap_or_default();
        let links: Vec<calmlens::models::DetectedLink> =
            serde_json::from_value(found["links"].clone()).unwrap_or_default();
        decision = decision.with_link_detection(&qr_codes, &links);
    }
    if let Some(found) = spec.get("personDetection") {
        let people: Vec<calmlens::models::DetectedPerson> =
            serde_json::from_value(found["people"].clone()).unwrap();
        decision = decision.with_person_detection(&people);
    }
    if let Some(found) = spec.get("faceDetection") {
        let faces: Vec<calmlens::models::DetectedFace> =
            serde_json::from_value(found["faces"].clone()).unwrap();
        decision = decision.with_face_detection(&faces);
    }
    Ok(decision)
}

/// What the scenario's `moderate` callback received, oldest first.
type ModerateCalls = Arc<Mutex<Vec<Value>>>;

/// A `moderate` callback that records what it receives and answers `byName[asset.name]`, else
/// `queued` or `analyzed` for an upload, else the mock's default.
fn recording_moderate(
    spec: Value,
    calls: ModerateCalls,
) -> impl Fn(&MockModerationInput) -> calmlens::Result<MockDecision> + Send + Sync + 'static {
    move |input| {
        use base64::Engine;
        let name = input.asset.name.clone();
        calls.lock().unwrap().push(json!({
            "trigger": input.trigger.as_str(), "queued": input.queued,
            "assetId": input.asset.id, "name": name, "text": input.content.text,
            "bytesBase64": input.content.bytes.as_ref()
                .map(|bytes| base64::engine::general_purpose::STANDARD.encode(bytes)),
        }));
        let by_name = spec["byName"].get(name.as_str());
        let by_queue = (input.trigger == MockModerationTrigger::Upload)
            .then(|| spec.get(if input.queued { "queued" } else { "analyzed" }))
            .flatten();
        match by_name.or(by_queue) {
            Some(answer) => build_decision(answer),
            None => Ok(input.default_decision()),
        }
    }
}

/// Runs a step: `mock.*` helpers on `mock`, client calls through `client` (the mock's client with
/// the step's request options).
async fn run_step(
    mock: &MockServerClient,
    client: &ServerClient,
    operation: &str,
    args: Value,
    moderate_calls: &ModerateCalls,
) -> calmlens::Result<Value> {
    match operation {
        "mock.completeProcessing" => {
            let decision = match args.get("decision") {
                Some(spec) => Some(build_decision(spec)?),
                None => None,
            };
            let asset = mock.complete_processing(args["assetId"].as_str().unwrap(), decision)?;
            Ok(serde_json::to_value(asset).unwrap())
        }
        "mock.moderateCalls" => Ok(json!(*moderate_calls.lock().unwrap())),
        "mock.buildDecision" => build_decision(&args).map(|_| Value::Null),
        "mock.requests" => Ok(mock
            .requests()
            .into_iter()
            .map(|request| {
                let query: Map<String, Value> = request
                    .query
                    .into_iter()
                    .map(|(key, value)| (key, json!(value)))
                    .collect();
                json!({
                    "method": request.method, "path": request.path, "query": query,
                    "status": request.response_status,
                })
            })
            .collect()),
        "mock.clearRequests" => {
            mock.clear_requests();
            Ok(Value::Null)
        }
        "mock.decide" => {
            let decision: AssetModerationDecision = typed(args["outcome"].clone());
            let asset = mock.decide(args["assetId"].as_str().unwrap(), decision)?;
            Ok(serde_json::to_value(asset).unwrap())
        }
        "mock.enqueueEvent" => {
            // The rest of the event (ID, time, actor, severity) is the mock's to fill in.
            // `assetId` names the asset the event is about; the mock numbers it.
            let mut args = args.clone();
            let asset_id = args
                .as_object_mut()
                .unwrap()
                .remove("assetId")
                .filter(|id| !id.is_null());
            let mut event = common::complete::<Event>(args);
            event["id"] = json!("");
            event["resource"] = match asset_id {
                Some(id) => json!({ "kind": "asset", "id": id, "sequence": 0 }),
                None => Value::Null,
            };
            Ok(serde_json::to_value(mock.enqueue_event(typed(event))).unwrap())
        }
        "mock.grant" => {
            let grants: Vec<testing::MockApiKeyGrant> = typed(args["grants"].clone());
            mock.set_api_key_grants(&grants);
            Ok(Value::Null)
        }
        "mock.failNext" => {
            let failure = failure(args["failure"].as_str().unwrap());
            mock.fail_next_request(failure, failure_options(&args))?;
            Ok(Value::Null)
        }
        "mock.failRequests" => {
            let failure = failure(args["failure"].as_str().unwrap());
            mock.fail_requests(failure, failure_options(&args))?;
            Ok(Value::Null)
        }
        "mock.clearFailures" => {
            mock.clear_failures();
            Ok(Value::Null)
        }
        "mock.serveUrl" => {
            use base64::Engine;
            let content = &args["content"];
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(content["base64"].as_str().unwrap())
                .unwrap();
            let served = testing::MockServedUrl::new(bytes, content["type"].as_str().unwrap());
            mock.serve_url(args["url"].as_str().unwrap(), served)?;
            Ok(Value::Null)
        }
        "mock.receiveUploaderUpload" => {
            use base64::Engine;
            let content = &args["content"];
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(content["base64"].as_str().unwrap())
                .unwrap();
            let mut upload = testing::MockUploaderUpload::new(
                args["uploaderId"].as_str().unwrap(),
                args["name"].as_str().unwrap(),
                content["type"].as_str().unwrap(),
                bytes,
            );
            if args["wait"] == json!(false) {
                upload = upload.queue();
            }
            Ok(serde_json::to_value(mock.receive_uploader_upload(upload).await?).unwrap())
        }
        "cdn.serve" => cdn_result(client.cdn().serve(input(args)?).await?).await,
        "mock.fetchCdn" => cdn_result(mock.fetch_cdn(args["url"].as_str().unwrap()).await?).await,
        "assets.waitForDecision" => {
            let mut request = WaitForDecision::new(args["assetId"].as_str().unwrap());
            if let Some(timeout) = args["timeoutMs"].as_u64() {
                request = request.timeout(Duration::from_millis(timeout));
            }
            Ok(serde_json::to_value(client.assets().wait_for_decision(request).await?).unwrap())
        }
        // The event is the helper's only argument, not an options object.
        "events.retrieveAsset" => {
            let event: Event = typed(args["event"].clone());
            Ok(serde_json::to_value(client.events().retrieve_asset(&event).await?).unwrap())
        }
        _ => match iterator(client, operation, args.clone()) {
            // Iterators yield every item (or, for events, every page) in order.
            Some(stream) => collect(stream?).await,
            None => invoke(client, operation, args).await,
        },
    }
}

/// A CDN response as scenarios expect it: its status, error code, body and headers.
async fn cdn_result(response: calmlens::CdnResponse) -> calmlens::Result<Value> {
    use base64::Engine;
    let status = response.status().as_u16();
    // HTTP header names are lowercase; expectations name them case-insensitively.
    let headers: Map<String, Value> = response
        .headers()
        .iter()
        .map(|(name, value)| (name.as_str().to_owned(), json!(value.to_str().unwrap())))
        .collect();
    let json = response
        .headers()
        .get("content-type")
        .is_some_and(|value| value == "application/json");
    let body = response.bytes().await?;
    let code = if json {
        serde_json::from_slice::<Value>(&body).unwrap()["code"].clone()
    } else {
        Value::Null
    };
    Ok(json!({
        "status": status, "code": code, "body": String::from_utf8_lossy(&body),
        "bodyBase64": base64::engine::general_purpose::STANDARD.encode(&body),
        "headers": headers,
    }))
}

/// Whether `actual` holds every key of `wanted` with deep-equal values (other keys are free).
/// Whether `actual` holds each of the `wanted` details. Objects in them (such as each of a
/// validation error's `issues`) list only the fields to compare.
fn has_details(actual: &Map<String, Value>, wanted: &Value) -> bool {
    fn matches(actual: &Value, wanted: &Value) -> bool {
        match (actual, wanted) {
            (Value::Object(actual), Value::Object(wanted)) => wanted
                .iter()
                .all(|(key, value)| actual.get(key).is_some_and(|got| matches(got, value))),
            (Value::Array(actual), Value::Array(wanted)) => {
                actual.len() == wanted.len()
                    && actual
                        .iter()
                        .zip(wanted)
                        .all(|(got, value)| matches(got, value))
            }
            _ => actual == wanted,
        }
    }
    matches(&Value::Object(actual.clone()), wanted)
}

/// Steps a Rust type cannot express, so the type refuses what the scenario expects refused.
fn step_refused_by_type(operation: &str, args: &Value) -> Option<&'static str> {
    if operation == "assets.waitForDecision"
        && args
            .get("timeoutMs")
            .is_some_and(|timeout| timeout.as_u64().is_none())
    {
        return Some("WaitForDecision::timeout is a Duration, which cannot be negative");
    }
    if operation == "events.list"
        && args
            .get("since")
            .is_some_and(|since| since.as_u64().is_none())
    {
        return Some("ListEvents::since is a u64, which is a whole number and never negative");
    }
    (operation == "mock.failNext"
        && args
            .get("times")
            .is_some_and(|times| times.as_u64().is_none()))
    .then_some("MockFailureOptions::times is a u32, which is a whole number and never negative")
}

async fn check_step(
    mock: &MockServerClient,
    scenario: &str,
    step: &Value,
    saved: &mut HashMap<String, Value>,
    moderate_calls: &ModerateCalls,
) {
    let operation = step["operation"].as_str().unwrap();
    let label = format!("{scenario}: {operation} {}", step["args"]);
    let args = resolve(step.get("args").unwrap_or(&json!({})), saved);
    if let Some(reason) = step_refused_by_type(operation, &args) {
        assert!(step["expect"].get("error").is_some(), "{label}");
        println!("refused by type: {label}: {reason}");
        return;
    }
    let empty = Value::Object(Map::new());
    let expect = resolve(step.get("expect").unwrap_or(&empty), saved);
    let sent = mock.requests().len();
    let client = match step.get("requestOptions") {
        Some(options) => mock.with_options(common::request_options(options)),
        None => mock.client(),
    };
    let outcome = run_step(mock, &client, operation, args, moderate_calls).await;
    if let Some(wanted) = expect.get("error") {
        let error = outcome.expect_err(&label);
        assert_eq!(
            json!({"code": error.code().as_str(), "status": error.status().map(|status| status.as_u16())}),
            json!({"code": wanted["code"], "status": wanted["status"]}),
            "{label}"
        );
        if let Some(kind) = wanted["kind"].as_str() {
            common::check_kind(&error, kind, &label);
        }
        if let Some(message) = wanted["message"].as_str() {
            assert_eq!(error.message(), message, "{label}: message");
        }
        if let Some(details) = wanted.get("details") {
            assert!(
                has_details(error.details(), details),
                "{label}: details {:?} lack {details}",
                error.details()
            );
        }
        if let Some(seconds) = wanted.get("retryAfter") {
            let actual = error.retry_after().map(|delay| delay.as_secs());
            assert_eq!(
                actual.map(Value::from).as_ref(),
                Some(seconds),
                "{label}: retryAfter"
            );
        }
        return;
    }
    let result = whole_numbers(outcome.unwrap_or_else(|error| panic!("{label}: {error:?}")));
    if let Some(wanted) = expect.get("httpStatus") {
        let last = mock.requests()[sent..]
            .last()
            .and_then(|request| request.response_status);
        assert_eq!(
            last.map(Value::from).as_ref(),
            Some(wanted),
            "{label}: final response status"
        );
    }
    if let Some(Value::Object(cdn)) = expect.get("cdn") {
        for (key, wanted) in cdn {
            match key.as_str() {
                "headers" => {
                    for (name, value) in wanted.as_object().unwrap() {
                        let served = &result["headers"][name.to_ascii_lowercase()];
                        assert_eq!(served, value, "{label}: cdn header {name}");
                    }
                }
                "headersPresent" => {
                    for name in wanted.as_array().unwrap() {
                        let name = name.as_str().unwrap().to_ascii_lowercase();
                        assert!(
                            result["headers"].get(&name).is_some(),
                            "{label}: cdn header {name} missing"
                        );
                    }
                }
                "bodyPrefixBase64" => {
                    use base64::Engine;
                    let engine = base64::engine::general_purpose::STANDARD;
                    let body = engine
                        .decode(result["bodyBase64"].as_str().unwrap())
                        .unwrap();
                    let prefix = engine.decode(wanted.as_str().unwrap()).unwrap();
                    assert!(body.starts_with(&prefix), "{label}: cdn body prefix");
                }
                _ => assert_eq!(result[key], *wanted, "{label}: cdn {key}"),
            }
        }
    }
    if let Some(name) = expect["sameAs"].as_str() {
        let first = saved
            .get(name)
            .unwrap_or_else(|| panic!("{label}: nothing saved as {name}"));
        assert_eq!(result, *first, "{label}: same as {name}");
    }
    if let Some(Value::Object(paths)) = expect.get("result") {
        for (path, wanted) in paths {
            let actual = at(&result, path);
            if let Some(member) = wanted.get("$contains") {
                let items = actual
                    .as_array()
                    .unwrap_or_else(|| panic!("{label}: {path} is not an array"));
                assert!(
                    items.contains(member),
                    "{label}: {path} {actual} lacks {member}"
                );
            } else if let Some(Value::Object(params)) = wanted.get("$queryJson") {
                let url = reqwest::Url::parse(actual.as_str().unwrap_or_default())
                    .unwrap_or_else(|_| panic!("{label}: {path} {actual} is not a URL"));
                for (name, value) in params {
                    let param = url
                        .query_pairs()
                        .find(|(key, _)| key == name.as_str())
                        .map(|(_, param)| param.into_owned())
                        .unwrap_or_else(|| panic!("{label}: {path} lacks ?{name}"));
                    let decoded: Value = serde_json::from_str(&param)
                        .unwrap_or_else(|_| panic!("{label}: {path} ?{name} is not JSON"));
                    assert_eq!(&decoded, value, "{label}: {path} ?{name}");
                }
            } else if let Some(prefix) = wanted.get("$id").and_then(Value::as_str) {
                let id = actual.as_str().unwrap_or_default();
                let body = id
                    .strip_prefix(prefix)
                    .and_then(|rest| rest.strip_prefix('_'));
                assert!(
                    body.is_some_and(|body| body.len() == 20
                        && body.bytes().all(|byte| byte.is_ascii_alphanumeric())),
                    "{label}: {path} {actual} is not a new {prefix}_ ID"
                );
            } else if let Err(difference) = compare_typed(&actual, wanted) {
                // Typed models write the fields they declare, unset ones empty.
                panic!("{label}: {path}: {difference}");
            }
        }
    }
    if let Some(name) = step["save"].as_str() {
        saved.insert(name.to_owned(), result);
    }
}

/// Runs every scenario in one future, whose frame outgrows a test thread's default 2 MB stack, so
/// it runs on a thread of its own with room to spare.
#[test]
fn mock_scenarios() {
    std::thread::Builder::new()
        .stack_size(16 * 1024 * 1024)
        .spawn(|| {
            tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .expect("runtime")
                .block_on(run_mock_scenarios())
        })
        .expect("scenario thread")
        .join()
        .unwrap();
}

async fn run_mock_scenarios() {
    let file = fixture("mock-scenarios");
    each_case(
        "mock scenarios",
        named(&file["scenarios"], "name"),
        |scenario| async move {
            let name = scenario["name"].as_str().unwrap();
            // Arguments the SDK's option types can't hold, such as metadata that isn't a list.
            if let Some(reason) = scenario["untypedArgs"].as_str() {
                println!("skipped, untyped arguments: {name}: {reason}");
                return;
            }
            let options = &scenario["mock"];
            let grants: Vec<testing::MockApiKeyGrant> =
                typed(options.get("apiKeyGrants").cloned().unwrap_or(json!([])));
            let mut mock_options =
                MockOptions::new().api_key(testing::create_mock_api_key(&grants));
            // Without `defaultProject`, pass the project the mock would otherwise default to.
            if options["defaultProject"] != json!(true) {
                mock_options = mock_options.project_id("project-1");
            }
            if let Some(retries) = options["maxRetries"].as_u64() {
                mock_options = mock_options.max_retries(retries as u32);
            }
            if options["completeProcessing"] == json!(true) {
                mock_options = mock_options.complete_processing(true);
            }
            let moderate_calls = ModerateCalls::default();
            if let Some(spec) = options.get("moderate") {
                let moderate = recording_moderate(spec.clone(), moderate_calls.clone());
                mock_options = mock_options.moderate(moderate);
            }
            let mock = MockServerClient::in_memory(mock_options).unwrap();
            let started = std::time::Instant::now();
            let mut saved = HashMap::new();
            for step in scenario["steps"].as_array().unwrap() {
                for _ in 0..step["repeat"].as_u64().unwrap_or(1) {
                    check_step(&mock, name, step, &mut saved, &moderate_calls).await;
                }
            }
            // Mock waits take no real time.
            assert!(started.elapsed() < Duration::from_secs(5), "{name}");
        },
    )
    .await;
}

// surface.json: every capability a server SDK must offer exists under its Rust name. Names are
// compile-time references below.

/// Items that exist when this file compiles, by their surface.json name.
macro_rules! references {
    ($($name:literal => $($item:expr),+;)*) => {{
        $( let _ = ($($item,)+); )*
        BTreeSet::from([$($name),*])
    }};
}

fn references() -> BTreeSet<&'static str> {
    references! {
        "folders().list" => ServerClient::folders, FoldersClient::list;
        "folders().retrieve" => ServerClient::folders, FoldersClient::retrieve;
        "folders().create" => ServerClient::folders, FoldersClient::create;
        "folders().update" => ServerClient::folders, FoldersClient::update;
        "folders().delete" => ServerClient::folders, FoldersClient::delete;
        "folders().move_folder" => ServerClient::folders, FoldersClient::move_folder;
        "authors().list" => ServerClient::authors, AuthorsClient::list;
        "authors().retrieve" => ServerClient::authors, AuthorsClient::retrieve;
        "authors().update" => ServerClient::authors, AuthorsClient::update;
        "authors().list_signals" => ServerClient::authors, AuthorsClient::list_signals;
        "authors().delete" => ServerClient::authors, AuthorsClient::delete;
        "authors().export" => ServerClient::authors, AuthorsClient::export;
        "authors().delete_avatar" => ServerClient::authors, AuthorsClient::delete_avatar;
        "authors().update_profile" => ServerClient::authors, AuthorsClient::update_profile;
        "authors().end_sessions" => ServerClient::authors, AuthorsClient::end_sessions;
        "discussions().import" => ServerClient::discussions, DiscussionsClient::import;
        "domains().list" => ServerClient::domains, DomainsClient::list;
        "domains().iterate" => ServerClient::domains, DomainsClient::iterate;
        "domains().create" => ServerClient::domains, DomainsClient::create;
        "domains().retrieve" => ServerClient::domains, DomainsClient::retrieve;
        "domains().update" => ServerClient::domains, DomainsClient::update;
        "domains().delete" => ServerClient::domains, DomainsClient::delete;
        "shared_pages().list" => ServerClient::shared_pages, SharedPagesClient::list;
        "shared_pages().iterate" => ServerClient::shared_pages, SharedPagesClient::iterate;
        "shared_pages().create" => ServerClient::shared_pages, SharedPagesClient::create;
        "shared_pages().retrieve" => ServerClient::shared_pages, SharedPagesClient::retrieve;
        "shared_pages().update" => ServerClient::shared_pages, SharedPagesClient::update;
        "shared_pages().delete" => ServerClient::shared_pages, SharedPagesClient::delete;
        "threads().list" => ServerClient::threads, ThreadsClient::list;
        "threads().iterate" => ServerClient::threads, ThreadsClient::iterate;
        "threads().create" => ServerClient::threads, ThreadsClient::create;
        "threads().retrieve" => ServerClient::threads, ThreadsClient::retrieve;
        "threads().update" => ServerClient::threads, ThreadsClient::update;
        "threads().delete" => ServerClient::threads, ThreadsClient::delete;
        "posts().list" => ServerClient::posts, PostsClient::list;
        "posts().iterate" => ServerClient::posts, PostsClient::iterate;
        "posts().retrieve" => ServerClient::posts, PostsClient::retrieve;
        "posts().update" => ServerClient::posts, PostsClient::update;
        "posts().decide" => ServerClient::posts, PostsClient::decide;
        "hash_lists().list" => ServerClient::hash_lists, HashListsClient::list;
        "hash_lists().retrieve" => ServerClient::hash_lists, HashListsClient::retrieve;
        "hash_lists().create" => ServerClient::hash_lists, HashListsClient::create;
        "hash_lists().update" => ServerClient::hash_lists, HashListsClient::update;
        "hash_lists().delete" => ServerClient::hash_lists, HashListsClient::delete;
        "hash_lists().list_entries" => ServerClient::hash_lists, HashListsClient::list_entries;
        "hash_lists().add_entry" => ServerClient::hash_lists, HashListsClient::add_entry;
        "hash_lists().remove_entry" => ServerClient::hash_lists, HashListsClient::remove_entry;
        "policies().list" => ServerClient::policies, PoliciesClient::list;
        "policies().retrieve" => ServerClient::policies, PoliciesClient::retrieve;
        "policies().create" => ServerClient::policies, PoliciesClient::create;
        "policies().update" => ServerClient::policies, PoliciesClient::update;
        "policies().reset" => ServerClient::policies, PoliciesClient::reset;
        "policies().upgrade" => ServerClient::policies, PoliciesClient::upgrade;
        "policies().retrieve_assigned" => ServerClient::policies, PoliciesClient::retrieve_assigned;
        "policies().iterate" => ServerClient::policies, PoliciesClient::iterate;
        "lenses().ensure" => ServerClient::lenses, LensesClient::ensure;
        "lenses().list" => ServerClient::lenses, LensesClient::list;
        "lenses().iterate" => ServerClient::lenses, LensesClient::iterate;
        "lenses().create" => ServerClient::lenses, LensesClient::create;
        "lenses().retrieve" => ServerClient::lenses, LensesClient::retrieve;
        "lenses().update" => ServerClient::lenses, LensesClient::update;
        "lenses().delete" => ServerClient::lenses, LensesClient::delete;
        "uploaders().list" => ServerClient::uploaders, UploadersClient::list;
        "uploaders().iterate" => ServerClient::uploaders, UploadersClient::iterate;
        "uploaders().retrieve" => ServerClient::uploaders, UploadersClient::retrieve;
        "uploaders().create" => ServerClient::uploaders, UploadersClient::create;
        "uploaders().update" => ServerClient::uploaders, UploadersClient::update;
        "uploaders().ensure" => ServerClient::uploaders, UploadersClient::ensure;
        "uploaders().delete" => ServerClient::uploaders, UploadersClient::delete;
        "projects().retrieve_settings" => ServerClient::projects, ProjectsClient::retrieve_settings;
        "projects().retrieve_usage" => ServerClient::projects, ProjectsClient::retrieve_usage;
        "projects().replace_settings" => ServerClient::projects, ProjectsClient::replace_settings;
        "projects().update_settings" => ServerClient::projects, ProjectsClient::update_settings;
        "metadata_fields().list" => ServerClient::metadata_fields, MetadataFieldsClient::list;
        "metadata_fields().retrieve" => ServerClient::metadata_fields, MetadataFieldsClient::retrieve;
        "metadata_fields().create" => ServerClient::metadata_fields, MetadataFieldsClient::create;
        "metadata_fields().update" => ServerClient::metadata_fields, MetadataFieldsClient::update;
        "metadata_fields().ensure" => ServerClient::metadata_fields, MetadataFieldsClient::ensure;
        "metadata_fields().delete" => ServerClient::metadata_fields, MetadataFieldsClient::delete;
        "folders().iterate" => ServerClient::folders, FoldersClient::iterate;
        "hash_lists().iterate" => ServerClient::hash_lists, HashListsClient::iterate;
        "hash_lists().iterate_entries" => ServerClient::hash_lists, HashListsClient::iterate_entries;
        "assets().iterate_timeline" => ServerClient::assets, AssetsClient::iterate_timeline;
        "policies().set_automatic_updates" => ServerClient::policies, PoliciesClient::set_automatic_updates;
        "policies().delete" => ServerClient::policies, PoliciesClient::delete;
        "policies().assign" => ServerClient::policies, PoliciesClient::assign;
        "assets().create" => ServerClient::assets, AssetsClient::create;
        "assets().upload_part" => ServerClient::assets, AssetsClient::upload_part;
        "assets().list" => ServerClient::assets, AssetsClient::list;
        "assets().search" => ServerClient::assets, AssetsClient::search;
        "assets().retrieve" => ServerClient::assets, AssetsClient::retrieve;
        "assets().list_children" => ServerClient::assets, AssetsClient::list_children;
        "assets().list_versions" => ServerClient::assets, AssetsClient::list_versions;
        "assets().find_similar" => ServerClient::assets, AssetsClient::find_similar;
        "assets().list_timeline" => ServerClient::assets, AssetsClient::list_timeline;
        "assets().remove_content" => ServerClient::assets, AssetsClient::remove_content;
        "assets().delete" => ServerClient::assets, AssetsClient::delete;
        "assets().restore" => ServerClient::assets, AssetsClient::restore;
        "assets().rollback" => ServerClient::assets, AssetsClient::rollback;
        "assets().move_asset" => ServerClient::assets, AssetsClient::move_asset;
        "assets().batch" => ServerClient::assets, AssetsClient::batch;
        "assets().classify_features" => ServerClient::assets, AssetsClient::classify_features;
        "assets().retry" => ServerClient::assets, AssetsClient::retry;
        "assets().complete_bundle" => ServerClient::assets, AssetsClient::complete_bundle;
        "assets().create_bundle" => ServerClient::assets, AssetsClient::create_bundle;
        "assets().decide" => ServerClient::assets, AssetsClient::decide;
        "assets().retrieve_by_external_id" => ServerClient::assets, AssetsClient::retrieve_by_external_id;
        "assets().request_review" => ServerClient::assets, AssetsClient::request_review;
        "assets().classify" => ServerClient::assets, AssetsClient::classify;
        "assets().update" => ServerClient::assets, AssetsClient::update;
        "assets().wait_for_decision" => ServerClient::assets, AssetsClient::wait_for_decision;
        "assets().wait_for_delivery" => ServerClient::assets, AssetsClient::wait_for_delivery;
        "assets().create_version" => ServerClient::assets, AssetsClient::create_version;
        "assets().iterate" => ServerClient::assets, AssetsClient::iterate;
        "assets().iterate_children" => ServerClient::assets, AssetsClient::iterate_children;
        "assets().iterate_versions" => ServerClient::assets, AssetsClient::iterate_versions;
        "request" => ServerClient::request;
        "events().list" => ServerClient::events, EventsClient::list;
        "events().iterate" => ServerClient::events, EventsClient::iterate;
        "events().retrieve_asset" => ServerClient::events, |events: &EventsClient<'_>, event: &Event| drop(events.retrieve_asset(event));
        "text().classify" => ServerClient::text, TextClient::classify;
        "client_tokens().sign" => ServerClient::client_tokens, ClientTokensClient::sign;
        "cdn().get_asset_url" => ServerClient::cdn, CdnClient::get_asset_url;
        "cdn().sign_asset_url" => ServerClient::cdn, CdnClient::sign_asset_url;
        "cdn().sign_transform_url" => ServerClient::cdn, CdnClient::sign_transform_url;
        "cdn().get_asset_info" => ServerClient::cdn, CdnClient::get_asset_info;
        "cdn().serve" => ServerClient::cdn, CdnClient::serve;
        "verify_webhook_signature" => |body: &[u8]| calmlens::verify_webhook_signature(body, "", "", "", 0, 0);
        "construct_webhook_event" => |body: &[u8], headers: &http::HeaderMap| calmlens::construct_webhook_event(body, headers, "");
        "create_webhook_signature_header" => |body: &[u8]| calmlens::create_webhook_signature_header(body, "", "");
        "create_webhook_headers" => |body: &[u8]| calmlens::create_webhook_headers(body, "", 0, "");
        "is_newer_event" => |event: &WebhookEventPayload| calmlens::is_newer_event(event, None);
        "get_event_fact" => |event: &WebhookEventPayload| calmlens::get_event_fact(event, "").cloned();
        "get_event_facts" => |event: &WebhookEventPayload| calmlens::get_event_facts(event);
        "models::WebhookEventPayload::from_event" => WebhookEventPayload::from_event;
        "models::WebhookEventPayload::is_test" => WebhookEventPayload::is_test;
        "testing::sign_client_token" => testing::sign_client_token;
        "testing::sign_asset_url" => testing::sign_asset_url;
        "CdnRequest::viewer_claims" => |request: &CdnRequest| request.viewer_claims.clone();
        "CdnRequest::external_id" => |request: &CdnRequest| request.external_id.clone();
        "testing::MockServerClient::in_memory" => MockServerClient::in_memory;
        "MockOptions::moderate" => MockOptions::moderate::<fn(&MockModerationInput) -> MockOutcome, MockOutcome>;
        "testing::MockDecision::new" => MockDecision::new;
        "complete_processing" => MockServerClient::complete_processing;
        "fail_next_request" => MockServerClient::fail_next_request;
        "fail_requests" => MockServerClient::fail_requests;
        "clear_failures" => MockServerClient::clear_failures;
        "serve_url" => MockServerClient::serve_url;
        "decide" => MockServerClient::decide;
        "enqueue_event" => MockServerClient::enqueue_event;
        "testing::create_mock_api_key" => testing::create_mock_api_key;
    }
}

/// Constants and CDN resources with their values.
fn values() -> BTreeMap<&'static str, String> {
    BTreeMap::from([
        (
            "WEBHOOK_DELIVERY_HEADER",
            calmlens::WEBHOOK_DELIVERY_HEADER.to_owned(),
        ),
        (
            "WEBHOOK_TIMESTAMP_HEADER",
            calmlens::WEBHOOK_TIMESTAMP_HEADER.to_owned(),
        ),
        (
            "WEBHOOK_SIGNATURE_HEADER",
            calmlens::WEBHOOK_SIGNATURE_HEADER.to_owned(),
        ),
        (
            "testing::MOCK_API_KEY_ID",
            testing::MOCK_API_KEY_ID.to_owned(),
        ),
        (
            "ErrorCode::AssetNotFound",
            ErrorCode::AssetNotFound.as_str().to_owned(),
        ),
        (
            "ErrorCode::InvalidArgument",
            ErrorCode::InvalidArgument.as_str().to_owned(),
        ),
        (
            "ErrorCode::TransportError",
            ErrorCode::TransportError.as_str().to_owned(),
        ),
        ("ErrorCode::Timeout", ErrorCode::Timeout.as_str().to_owned()),
        (
            "ErrorCode::InvalidResponse",
            ErrorCode::InvalidResponse.as_str().to_owned(),
        ),
        (
            "ErrorCode::HttpError",
            ErrorCode::HttpError.as_str().to_owned(),
        ),
        (
            "ErrorCode::ResponseTooLarge",
            ErrorCode::ResponseTooLarge.as_str().to_owned(),
        ),
        (
            "ErrorCode::InvalidConfig",
            ErrorCode::InvalidConfig.as_str().to_owned(),
        ),
        (
            "ErrorCode::InvalidWebhookSignature",
            ErrorCode::InvalidWebhookSignature.as_str().to_owned(),
        ),
        (
            "ErrorCode::InvalidWebhookPayload",
            ErrorCode::InvalidWebhookPayload.as_str().to_owned(),
        ),
        (
            "CdnResource::Original",
            CdnResource::Original.as_str().to_owned(),
        ),
        (
            "CdnResource::Rendered",
            CdnResource::Rendered.as_str().to_owned(),
        ),
        (
            "CdnResource::Preview",
            CdnResource::Preview.as_str().to_owned(),
        ),
        ("CdnResource::Hls", CdnResource::Hls.as_str().to_owned()),
        ("CdnResource::Dash", CdnResource::Dash.as_str().to_owned()),
        (
            "CdnResource::Captions",
            CdnResource::Captions.as_str().to_owned(),
        ),
        ("CdnResource::Embed", CdnResource::Embed.as_str().to_owned()),
        (
            "CdnResource::Placeholder",
            CdnResource::Placeholder.as_str().to_owned(),
        ),
        ("CdnResource::Info", CdnResource::Info.as_str().to_owned()),
    ])
}

type Field = fn(&calmlens::Error) -> Value;

/// Error accessors, as the JSON value surface.json expects.
fn error_fields() -> BTreeMap<&'static str, Field> {
    BTreeMap::from([
        ("code()", (|e| json!(e.code().as_str())) as Field),
        ("status()", |e| {
            json!(e.status().map(|status| status.as_u16()))
        }),
        ("request_id()", |e| json!(e.request_id())),
        ("trace_id()", |e| json!(e.trace_id())),
        ("retry_after()", |e| {
            json!(e.retry_after().map(|d| d.as_secs()))
        }),
    ])
}

/// The error surface.json's `errorResponse` raises.
async fn surface_error(spec: &Value) -> calmlens::Error {
    let mock = MockServerClient::new().unwrap();
    let mut response = MockResponse::json(spec["status"].as_u64().unwrap() as u16, &spec["body"]);
    for (name, value) in spec["headers"].as_object().unwrap() {
        response = response.header(name, value.as_str().unwrap());
    }
    mock.enqueue_response(response);
    mock.client()
        .with_max_retries(0)
        .assets()
        .retrieve(serde_json::from_value(spec["options"].clone()).unwrap())
        .await
        .unwrap_err()
}

#[tokio::test]
async fn offers_every_capability() {
    let surface = fixture("surface");
    let spec = &surface["errorResponse"];
    let error = &surface_error(spec).await;
    let expected = &spec["expected"];
    let want = |id: &str| match id {
        "errors.code" => expected["code"].clone(),
        "errors.status" => expected["status"].clone(),
        "errors.requestId" => expected["requestId"].clone(),
        "errors.traceId" => expected["traceId"].clone(),
        "errors.retryAfter" => expected["retryAfterSeconds"].clone(),
        other => panic!("unknown error field {other}"),
    };
    let want = &want;
    let client = &ServerClient::new("key", "project-1").unwrap();
    let (references, values, fields) = (&references(), &values(), &error_fields());
    each_case(
        "capabilities",
        named(&surface["capabilities"], "id"),
        |capability| async move {
            let id = capability["id"].as_str().unwrap();
            let name = capability["names"]["rust"].as_str().unwrap();
            if let Some(reason) = capability["notApplicable"]["rust"].as_str() {
                println!("not applicable to Rust: {id} ({name}): {reason}");
                return;
            }
            let value = capability["value"].as_str();
            let present = match capability["kind"].as_str().unwrap() {
                "constant" => values.get(name).map(String::as_str) == value,
                "cdn-resource" => {
                    let request = {
                        let mut options = CdnRequest::asset("asset-1");
                        options.resource = value.map(CdnResource::from);
                        options
                    };
                    values.get(name).map(String::as_str) == value
                        && client.cdn().get_asset_url(&request).is_ok_and(|url| {
                            url.ends_with(&format!(
                                "/asset-1/{}",
                                capability["path"].as_str().unwrap_or_default()
                            ))
                        })
                }
                "error-field" => fields
                    .get(name)
                    .is_some_and(|field| field(error) == want(id)),
                _ => references.contains(name),
            };
            assert!(present, "missing capability {id} ({name})");
        },
    )
    .await;
    let used: BTreeSet<&str> = surface["capabilities"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|capability| capability["notApplicable"]["rust"].is_null())
        .map(|capability| capability["names"]["rust"].as_str().unwrap())
        .collect();
    let known: BTreeSet<&str> = references
        .iter()
        .copied()
        .chain(values.keys().copied())
        .chain(fields.keys().copied())
        .collect();
    let stale: Vec<_> = known.difference(&used).collect();
    assert!(
        stale.is_empty(),
        "references not in surface.json: {stale:?}"
    );
}

// surface.json `retryable`: whether an error is retryable follows from its code and status alone.

#[tokio::test]
async fn retryable_follows_code_and_status() {
    let surface = fixture("surface");
    each_case(
        "retryable",
        surface["retryable"]
            .as_array()
            .unwrap()
            .iter()
            .map(|case| (format!("{} {}", case["code"], case["status"]), case)),
        |case| async move {
            let code = case["code"].as_str().unwrap();
            let status = case["status"].as_u64().map(|status| status as u16);
            let expected = case["retryable"].as_bool().unwrap();
            let mut built = calmlens::Error::new(ErrorCode::parse(code), "message");
            if let Some(status) = status {
                built = built.with_status(http::StatusCode::from_u16(status).unwrap());
            }
            assert_eq!(
                built.is_retryable(),
                expected,
                "Error::new {code} {status:?}"
            );
            assert_eq!(
                built.is_local(),
                case["local"].as_bool().unwrap(),
                "Error::new {code} {status:?}"
            );
            // Another SDK's own codes, such as JavaScript's `sdk/no-fetch`, have no kind here.
            #[allow(deprecated)]
            let foreign = matches!(ErrorCode::parse(code), ErrorCode::Unknown(_));
            if !foreign {
                common::check_kind(
                    &built,
                    case["kind"].as_str().unwrap(),
                    &format!("Error::new {code} {status:?}"),
                );
            }
            // The error a client raises for an API response with this code and status.
            if let Some(status) = status {
                let mock = MockServerClient::new().unwrap();
                mock.enqueue_response(MockResponse::json(
                    status,
                    json!({"code": code, "message": "message"}),
                ));
                let raised = mock
                    .client()
                    .with_max_retries(0)
                    .assets()
                    .retrieve(RetrieveAsset::new("asset-1"))
                    .await
                    .unwrap_err();
                assert_eq!(
                    (
                        raised.code().as_str(),
                        raised.status().map(|status| status.as_u16())
                    ),
                    (code, Some(status))
                );
                assert_eq!(raised.is_retryable(), expected, "raised {code} {status}");
                assert!(!raised.is_local(), "raised {code} {status}");
            }
        },
    )
    .await;
}

// rejections.json: every request the API would reject is refused before anything is sent.

/// Fixture options a Rust type cannot hold, so the type already refuses the request.
const REJECTED_BY_TYPE: [(&str, &str); 2] = [
    (
        "signed URL lifetime of a fraction of a second",
        "SignAssetUrlOptions::expires_in is a u64",
    ),
    (
        "batch with an unknown operation",
        "BatchAssets::operation is an AssetBatchOperation, which has no unknown values",
    ),
];

async fn reject(
    client: &ServerClient,
    operation: &str,
    options: Value,
) -> Result<calmlens::Result<()>, serde_json::Error> {
    fn decode<T: serde::de::DeserializeOwned>(options: Value) -> Result<T, serde_json::Error> {
        serde_json::from_value(options)
    }
    Ok(match operation {
        "cdn.signAssetUrl" => client.cdn().sign_asset_url(decode(options)?).map(drop),
        "text.classify" => client.text().classify(decode(options)?).await.map(drop),
        "assets.retrieve" => client.assets().retrieve(decode(options)?).await.map(drop),
        "assets.waitForDecision" => client
            .assets()
            .wait_for_decision(WaitForDecision::new(decode::<AssetId>(options)?.asset_id))
            .await
            .map(drop),
        "assets.delete" => client.assets().delete(decode(options)?).await.map(drop),
        "assets.batch" => client.assets().batch(decode(options)?).await.map(drop),
        "folders.retrieve" => client.folders().retrieve(decode(options)?).await.map(drop),
        "cdn.serve" => client.cdn().serve(decode(options)?).await.map(drop),
        "assets.create" => client.assets().create(decode(options)?).await.map(drop),
        "assets.classify" => client.assets().classify(decode(options)?).await.map(drop),
        other => panic!("unhandled operation {other}"),
    })
}

#[tokio::test]
async fn refuses_rejected_requests_before_sending() {
    let rejections = fixture("rejections");
    let mock = &MockServerClient::new().unwrap();
    each_case(
        "rejections",
        named(&rejections, "name"),
        |rejection| async move {
            let name = rejection["name"].as_str().unwrap();
            let operation = rejection["operation"].as_str().unwrap();
            let result = reject(mock, operation, rejection["options"].clone()).await;
            match REJECTED_BY_TYPE.iter().find(|(case, _)| *case == name) {
                Some((_, reason)) => assert!(result.is_err(), "{name}: {reason}, yet it decoded"),
                None => {
                    let error = result
                        .unwrap_or_else(|cause| panic!("{name}: {cause}"))
                        .expect_err(name);
                    assert_eq!(rejection["error"], error.code().as_str(), "{name}");
                    common::check_kind(&error, rejection["kind"].as_str().unwrap(), name);
                    assert!(error.is_local(), "{name}");
                    assert_eq!((error.status(), error.request_id()), (None, None), "{name}");
                }
            }
        },
    )
    .await;
    assert_eq!(mock.requests().len(), 0);
}

/// surface.json `errorKinds`: every kind's Rust name resolves to an `ErrorKind` whose parent is
/// the kind's parent, and `ErrorKind` has no kind the contract lacks.
#[test]
fn error_kinds_match_the_surface() {
    let surface = fixture("surface");
    let kinds = surface["errorKinds"].as_array().unwrap();
    let mut resolved = Vec::new();
    for entry in kinds {
        let id = entry["id"].as_str().unwrap();
        let Some(kind) = common::error_kind(id) else {
            assert_eq!(
                entry["names"]["rust"], "Error",
                "{id}: the root kind is Error"
            );
            continue;
        };
        let parent = entry["parent"].as_str().and_then(common::error_kind);
        assert_eq!(kind.parent(), parent, "{id}: parent");
        resolved.push(kind);
    }
    assert_eq!(
        resolved,
        common::ERROR_KINDS,
        "every ErrorKind, in surface.json order"
    );
}

/// Public client methods that are language plumbing rather than API capabilities, with the
/// reason, as the README's "Stale public methods" allows.
const PLUMBING_METHODS: &[(&str, &str)] = &[
    ("new", "Creates the client with the default options."),
    ("builder", "Creates the client builder for its options."),
    ("from_env", "Creates the client from the CALMLENS_* environment variables."),
    ("with_timeout", "A handle of the same client with another timeout."),
    ("with_max_retries", "A handle of the same client with another retry limit."),
    ("with_options", "A handle of the same client with per-call request options."),
    ("project_id", "Reads the project the client was configured for."),
    (
        "events().pages",
        "Yields the event pages behind events().iterate, so a poller can persist each page's cursor.",
    ),
];

/// surface.json `method` capabilities name every public method of the client and its
/// sub-clients, read from `src/client.rs` since Rust has no reflection; anything else is listed
/// in `PLUMBING_METHODS` with its reason.
#[test]
fn every_public_client_method_is_a_capability() {
    let surface = fixture("surface");
    let names: BTreeSet<&str> = surface["capabilities"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|capability| capability["names"]["rust"].as_str())
        .collect();
    let source =
        std::fs::read_to_string(format!("{}/src/client.rs", env!("CARGO_MANIFEST_DIR"))).unwrap();
    let accessor = regex_lite::Regex::new(r"pub fn (\w+)\(&self\) -> (\w+Client)<'_>").unwrap();
    let accessors: HashMap<String, String> = accessor
        .captures_iter(&source)
        .map(|captures| (captures[2].to_owned(), captures[1].to_owned()))
        .collect();
    let block = regex_lite::Regex::new(r"^impl (\w+)(?:<'_>)? \{").unwrap();
    let method = regex_lite::Regex::new(r"^    pub (?:async )?fn (\w+)").unwrap();
    let (mut current, mut found) = (None::<String>, BTreeSet::new());
    for line in source.lines() {
        if let Some(captures) = block.captures(line) {
            current = Some(captures[1].to_owned());
        } else if line.starts_with('}') {
            current = None;
        } else if let (Some(owner), Some(captures)) = (&current, method.captures(line)) {
            let name = &captures[1];
            let full = match accessors.get(owner) {
                Some(prefix) => format!("{prefix}().{name}"),
                None if owner == "ServerClient" => name.to_owned(),
                None => continue,
            };
            // The sub-client accessors themselves, such as `assets()`.
            if owner == "ServerClient" && accessors.values().any(|prefix| prefix == name) {
                continue;
            }
            found.insert(full);
        }
    }
    let allowed: BTreeSet<&str> = PLUMBING_METHODS.iter().map(|(name, _)| *name).collect();
    let stale: Vec<&String> = found
        .iter()
        .filter(|name| !names.contains(name.as_str()) && !allowed.contains(name.as_str()))
        .collect();
    assert!(
        stale.is_empty(),
        "public methods no capability names: {stale:?}"
    );
    let unused: Vec<&&str> = allowed
        .iter()
        .filter(|name| !found.contains(**name))
        .collect();
    assert!(
        unused.is_empty(),
        "PLUMBING_METHODS lists methods that don't exist: {unused:?}"
    );
    assert!(
        found.contains("assets().retrieve"),
        "the source scan found the methods"
    );
}
