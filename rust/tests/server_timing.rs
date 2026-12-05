//! Replays the `parse` cases of `testdata/server-timing.json` (packages/sdk-contract/serverTiming.ts)
//! and checks that attempts and errors carry the parsed `Server-Timing` of their response.
mod common;
use calmlens::{testing::MockServerClient, AttemptEvent, ErrorCode, ServerClient, ServerTiming};
use std::{
    io::{Read, Write},
    net::TcpListener,
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};

fn millis(value: &serde_json::Value) -> Duration {
    Duration::from_secs_f64(value.as_f64().unwrap() / 1000.0)
}

#[test]
fn server_timing_parses_the_shared_fixture() {
    let fixture = common::fixture("server-timing");
    for case in fixture["parse"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let parsed = ServerTiming::parse(case["header"].as_str().unwrap_or(""));
        let expected = &case["expected"];
        if expected.is_null() {
            assert_eq!(parsed, None, "{name}");
            continue;
        }
        let parsed = parsed.unwrap_or_else(|| panic!("{name}: not parsed"));
        assert_eq!(parsed.total, millis(&expected["totalMs"]), "{name}");
        assert_eq!(parsed.cold, expected["cold"].as_bool().unwrap(), "{name}");
        let phases: Vec<_> = expected["phases"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(phase, ms)| (phase.clone(), millis(ms)))
            .collect();
        assert_eq!(
            parsed.phases.into_iter().collect::<Vec<_>>(),
            phases,
            "{name}"
        );
    }
}

/// Serves one connection with `status`, `body` and the given extra header lines.
fn serve(status: &'static str, body: &'static str, headers: &'static str) -> String {
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/v1", server.local_addr().unwrap());
    thread::spawn(move || {
        let (mut stream, _) = server.accept().unwrap();
        let mut head = Vec::new();
        let mut byte = [0];
        while !head.ends_with(b"\r\n\r\n") {
            stream.read_exact(&mut byte).unwrap();
            head.push(byte[0]);
        }
        let _ = write!(
            stream,
            "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nX-Request-Id: req_1\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
    });
    url
}

fn recording(url: &str) -> (ServerClient, Arc<Mutex<Vec<AttemptEvent>>>) {
    let events: Arc<Mutex<Vec<AttemptEvent>>> = Arc::default();
    let seen = events.clone();
    let client = ServerClient::builder("key", "project")
        .base_url(url)
        .max_retries(0)
        .timeout(Duration::from_millis(300))
        .on_attempt(move |event| seen.lock().unwrap().push(event.clone()))
        .build()
        .unwrap();
    (client, events)
}

#[tokio::test]
async fn attempts_and_errors_carry_the_server_timing() {
    // The metrics may be split over several Server-Timing headers.
    let url = serve(
        "404 Not Found",
        r#"{"code":"folder/not-found","message":"No folder"}"#,
        "Server-Timing: total;dur=380.5;desc=\"1\", db;dur=120;desc=\"4\"\r\nServer-Timing: moderation;dur=210, cold;dur=0\r\n",
    );
    let (client, events) = recording(&url);
    let error = client
        .folders()
        .retrieve(calmlens::models::FolderId::new("fldr_1"))
        .await
        .unwrap_err();
    let event = events.lock().unwrap()[0].clone();
    let timing = event.server_timing.clone().expect("parsed timing");
    assert_eq!(timing.total, Duration::from_micros(380_500));
    assert!(timing.cold);
    assert_eq!(
        timing.phases.into_iter().collect::<Vec<_>>(),
        [
            ("db".to_owned(), Duration::from_millis(120)),
            ("moderation".to_owned(), Duration::from_millis(210))
        ]
    );
    assert_eq!(
        event.client_overhead,
        Some(
            event
                .duration
                .saturating_sub(Duration::from_micros(380_500))
        )
    );
    assert_eq!(error.code(), &ErrorCode::parse("folder/not-found"));
    assert_eq!(error.server_timing(), event.server_timing.as_ref());
    assert_eq!(error.client_overhead(), event.client_overhead);
}

#[tokio::test]
async fn timeouts_and_responses_without_the_header_have_no_server_timing() {
    // A server that accepts the connection and never answers.
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/v1", server.local_addr().unwrap());
    let held = thread::spawn(move || server.accept().map(|(stream, _)| stream));
    let (client, events) = recording(&url);
    let error = client
        .folders()
        .retrieve(calmlens::models::FolderId::new("fldr_1"))
        .await
        .unwrap_err();
    assert!(error.is_timeout());
    assert_eq!(
        (error.server_timing(), error.client_overhead()),
        (None, None)
    );
    let event = events.lock().unwrap()[0].clone();
    assert_eq!((event.server_timing, event.client_overhead), (None, None));
    drop(held);

    let url = serve("200 OK", r#"{"code":"x"}"#, "Server-Timing: db;dur=4\r\n");
    let (client, events) = recording(&url);
    let _ = client
        .folders()
        .retrieve(calmlens::models::FolderId::new("fldr_1"))
        .await;
    let event = events.lock().unwrap()[0].clone();
    assert_eq!(event.status, Some(http::StatusCode::OK));
    assert_eq!((event.server_timing, event.client_overhead), (None, None));
}

/// The in-memory mock's API answers carry server timing as live ones do, and a response a test
/// scripts is read as it would be from the network.
#[tokio::test]
async fn mock_attempts_and_errors_carry_server_timing_as_live_ones_do() {
    let events: Arc<Mutex<Vec<AttemptEvent>>> = Arc::default();
    let seen = events.clone();
    let mock = MockServerClient::in_memory(
        calmlens::testing::MockOptions::new()
            .on_attempt(move |event| seen.lock().unwrap().push(event.clone())),
    )
    .unwrap();
    let error = mock
        .folders()
        .retrieve(calmlens::models::FolderId::new("fldr_1"))
        .await
        .unwrap_err();
    assert_eq!(error.status(), Some(http::StatusCode::NOT_FOUND));
    // No time passes on the mock's virtual clock while it answers.
    let zero = |timing: Option<&ServerTiming>| {
        timing.map(|timing| (timing.total, timing.phases.is_empty(), timing.cold))
    };
    assert_eq!(
        (zero(error.server_timing()), error.client_overhead()),
        (Some((Duration::ZERO, true, false)), Some(Duration::ZERO))
    );
    mock.fail_next_request(
        calmlens::testing::MockFailure::TransportError,
        calmlens::testing::MockFailureOptions::new(),
    )
    .unwrap();
    let failed = mock
        .folders()
        .retrieve(calmlens::models::FolderId::new("fldr_1"))
        .await
        .unwrap_err();
    assert_eq!(failed.code(), &ErrorCode::TransportError);
    let events = events.lock().unwrap().clone();
    assert_eq!(
        (
            zero(events[0].server_timing.as_ref()),
            events[0].client_overhead
        ),
        (Some((Duration::ZERO, true, false)), Some(Duration::ZERO))
    );
    // A simulated network failure gets no response, so no timing, as live.
    assert_eq!(
        (events[1].server_timing.as_ref(), events[1].client_overhead),
        (None, None)
    );

    let scripted = MockServerClient::new().unwrap();
    scripted.enqueue_response(
        calmlens::testing::MockResponse::json(
            404,
            serde_json::json!({"code": "folder/not-found", "message": "No folder"}),
        )
        .header("server-timing", "total;dur=12"),
    );
    let error = scripted
        .folders()
        .retrieve(calmlens::models::FolderId::new("fldr_1"))
        .await
        .unwrap_err();
    assert_eq!(
        error.server_timing().map(|timing| timing.total),
        Some(Duration::from_millis(12))
    );
}
