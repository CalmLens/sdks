//! The async [`ServerClient`].
use crate::error::{invalid_argument, invalid_config, invalid_payload, ErrorCode};
use crate::file_types::{is_file_type, split_file_types};
use crate::models::*;
use crate::transport::{
    decode, execute, read_file_range, stream_error, upload_body, uuid, CallOptions, Deadline,
    Exchange, Prepared, RequestBody, Transport, DEFAULT_MAX_RESPONSE_BYTES,
};
use crate::{Error, ResourceEvent, Result};
use bytes::Bytes;
use futures_util::{stream::BoxStream, StreamExt, TryStreamExt};
use http::{HeaderMap, HeaderValue, Method, StatusCode};
use serde::Serialize;
use std::{
    collections::{HashMap, VecDeque},
    fmt,
    sync::{Arc, Mutex},
    time::Duration,
};

/// The production API base URL.
pub const DEFAULT_BASE_URL: &str = "https://api.calmlens.com/v1";
/// The production CDN base URL.
pub const DEFAULT_CDN_BASE_URL: &str = "https://cdn.calmlens.com/v1";
/// The most lens definitions [`LensesClient::ensure`] sends in one request.
pub const ENSURE_LENSES_MAX_PER_REQUEST: usize = 100;
/// The longest signed asset URL lifetime the API accepts, in seconds: 24 hours.
pub const MAX_SIGNED_URL_EXPIRES_IN: u64 = 24 * 60 * 60;
/// The default timeout of each API call attempt.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(120);
/// The default timeout of each binary upload attempt: none.
pub const DEFAULT_UPLOAD_TIMEOUT: Option<Duration> = None;
/// How many times a repeatable request is retried by default.
pub const DEFAULT_MAX_RETRIES: u32 = 2;
/// A signed asset URL's lifetime in seconds when the options give none: 15 minutes.
pub const DEFAULT_SIGNED_URL_EXPIRES_IN: u64 = 15 * 60;
/// A client token's lifetime in seconds when the options give none: 10 minutes.
pub const DEFAULT_CLIENT_TOKEN_SECONDS: u32 = 10 * 60;
/// Content larger than this many bytes is uploaded in parts of this size by default: 8 MiB.
pub const DEFAULT_PART_SIZE_BYTES: u64 = 8 * 1024 * 1024;
/// The smallest `part_size_bytes`: every part but the last is at least 5 MiB.
pub const MIN_PART_SIZE_BYTES: u64 = 5 * 1024 * 1024;
/// The largest `part_size_bytes`: 64 MiB.
pub const MAX_PART_SIZE_BYTES: u64 = 64 * 1024 * 1024;
/// The longest `idempotency_key` of an upload sent in parts: each part's key adds `:part-<n>`.
const MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH: usize = 240;
/// How long [`AssetsClient::wait_for_decision`] waits by default.
pub const DEFAULT_DECISION_TIMEOUT: Duration = Duration::from_secs(60);
/// The pause before [`AssetsClient::wait_for_decision`]'s next check when the API answered a
/// check without waiting for the decision.
pub const DECISION_POLL_FIRST_INTERVAL: Duration = Duration::from_millis(500);
/// How much longer each such pause between decision checks is than the one before.
pub const DECISION_POLL_INTERVAL_FACTOR: f64 = 1.5;
/// The longest pause between decision checks.
pub const DECISION_POLL_MAX_INTERVAL: Duration = Duration::from_secs(2);
/// The longest `wait_timeout` of [`AssetsClient::retrieve`], in seconds: the API holds a
/// response for its decision at most this long.
pub const MAX_RETRIEVE_WAIT_SECONDS: u32 = 30;
/// How much longer than its `wait_timeout` a waiting retrieve's attempt may take, for the API to
/// answer once the wait is over.
pub const RETRIEVE_WAIT_TIMEOUT_MARGIN: Duration = Duration::from_secs(10);

/// Configures a [`ServerClient`]. Create it with [`ServerClient::builder`].
///
/// Defaults: a 120-second `timeout` for API calls (and for the response headers of CDN
/// downloads), no `upload_timeout` for binary uploads, a 10-second `connect_timeout`, a
/// 120-second `read_timeout` between response bytes, 2 retries of repeatable requests, a
/// 32 MiB `max_response_bytes` and an 8 MiB `part_size_bytes`.
#[derive(Clone)]
pub struct ServerClientBuilder {
    api_key: String,
    project_id: String,
    base_url: String,
    cdn_base_url: String,
    timeout: Duration,
    upload_timeout: Option<Duration>,
    connect_timeout: Duration,
    read_timeout: Duration,
    max_retries: u32,
    max_response_bytes: usize,
    part_size_bytes: u64,
    proxy: Option<String>,
    root_certificates: Vec<Vec<u8>>,
    app_info: Option<AppInfo>,
    on_attempt: Option<crate::observe::AttemptHook>,
}

/// Your application's name, version and URL, appended to the SDK's `User-Agent` by
/// [`ServerClientBuilder::app_info`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct AppInfo {
    name: String,
    version: Option<String>,
    url: Option<String>,
}
impl AppInfo {
    /// Whether each part keeps the user agent's ` name/version (url)` shape: printable ASCII,
    /// a name without spaces, slashes or parentheses, a version without spaces or parentheses,
    /// and a URL without parentheses.
    fn check(&self) -> Result<()> {
        let printable = |value: &str, space: bool, slash: bool| {
            value.chars().all(|c| {
                matches!(c, '!'..='~' | ' ')
                    && (space || c != ' ')
                    && (slash || c != '/')
                    && c != '('
                    && c != ')'
            })
        };
        let ok = !self.name.is_empty()
            && printable(&self.name, false, false)
            && self
                .version
                .as_deref()
                .is_none_or(|v| !v.is_empty() && printable(v, false, true))
            && self.url.as_deref().is_none_or(|u| printable(u, true, true));
        if ok {
            Ok(())
        } else {
            Err(invalid_config(
                "app_info needs a name without spaces, slashes or parentheses, a version without spaces or parentheses, and a url without parentheses, in printable ASCII",
            ))
        }
    }
    /// ` name/version (url)`, as appended to the user agent.
    fn suffix(&self) -> String {
        let mut suffix = format!(" {}", self.name);
        if let Some(version) = &self.version {
            suffix.push('/');
            suffix.push_str(version);
        }
        if let Some(url) = &self.url {
            suffix.push_str(&format!(" ({url})"));
        }
        suffix
    }
}

impl fmt::Debug for ServerClientBuilder {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ServerClientBuilder")
            .field("api_key", &"[redacted]")
            .field("project_id", &self.project_id)
            .field("base_url", &self.base_url)
            .field("cdn_base_url", &self.cdn_base_url)
            .field("timeout", &self.timeout)
            .field("upload_timeout", &self.upload_timeout)
            .field("connect_timeout", &self.connect_timeout)
            .field("read_timeout", &self.read_timeout)
            .field("max_retries", &self.max_retries)
            .field("max_response_bytes", &self.max_response_bytes)
            .field("part_size_bytes", &self.part_size_bytes)
            .field("proxy", &self.proxy.as_ref().map(|_| "[set]"))
            .field("root_certificates", &self.root_certificates.len())
            .field("app_info", &self.app_info)
            .field("on_attempt", &self.on_attempt.is_some())
            .finish()
    }
}

impl ServerClientBuilder {
    pub(crate) fn new(api_key: String, project_id: String) -> Self {
        Self {
            api_key,
            project_id,
            base_url: DEFAULT_BASE_URL.into(),
            cdn_base_url: DEFAULT_CDN_BASE_URL.into(),
            timeout: DEFAULT_TIMEOUT,
            upload_timeout: DEFAULT_UPLOAD_TIMEOUT,
            connect_timeout: Duration::from_secs(10),
            read_timeout: Duration::from_secs(120),
            max_retries: DEFAULT_MAX_RETRIES,
            max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES,
            part_size_bytes: DEFAULT_PART_SIZE_BYTES,
            proxy: None,
            root_certificates: Vec::new(),
            app_info: None,
            on_attempt: None,
        }
    }
    /// A builder from the environment: `CALMLENS_API_KEY` and `CALMLENS_PROJECT_ID` (both
    /// required, else `sdk/invalid-config`) and `CALMLENS_BASE_URL` when it is set.
    pub fn from_env() -> Result<Self> {
        let var = |name: &str| std::env::var(name).ok().filter(|value| !value.is_empty());
        let (Some(api_key), Some(project_id)) =
            (var("CALMLENS_API_KEY"), var("CALMLENS_PROJECT_ID"))
        else {
            return Err(invalid_config(
                "Set CALMLENS_API_KEY and CALMLENS_PROJECT_ID, or pass the API key and project ID",
            ));
        };
        let mut builder = Self::new(api_key, project_id);
        if let Some(base_url) = var("CALMLENS_BASE_URL") {
            builder.base_url = base_url;
        }
        Ok(builder)
    }
    /// The API base URL, e.g. `http://localhost:6110/v1` for a local CalmLens.
    pub fn base_url(mut self, value: impl Into<String>) -> Self {
        self.base_url = value.into();
        self
    }
    /// The CDN base URL.
    pub fn cdn_base_url(mut self, value: impl Into<String>) -> Self {
        self.cdn_base_url = value.into();
        self
    }
    /// The timeout of each API call attempt, response body included (120 seconds by default).
    /// It also covers text uploads and the wait for a CDN download's response headers; binary
    /// uploads use [`upload_timeout`](Self::upload_timeout) instead, and a CDN body streams for
    /// as long as it takes.
    pub fn timeout(mut self, value: Duration) -> Self {
        self.timeout = value;
        self
    }
    /// The timeout of each binary upload attempt (none by default, so large files are not cut
    /// off; `read_timeout` still bounds a stalled connection).
    pub fn upload_timeout(mut self, value: Duration) -> Self {
        self.upload_timeout = Some(value);
        self
    }
    /// The largest API response body the client reads, in bytes (32 MiB by default). A larger
    /// one, or a larger declared `Content-Length`, fails with `sdk/response-too-large` before
    /// it is read. CDN downloads stream and have no limit.
    pub fn max_response_bytes(mut self, value: usize) -> Self {
        self.max_response_bytes = value;
        self
    }
    /// Content larger than this many bytes that the client holds in memory ([`Payload::Bytes`]
    /// and [`Payload::Base64`]) is uploaded by [`AssetsClient::create`] and
    /// [`AssetsClient::classify`] as a multipart upload in parts of this size (8 MiB by default,
    /// from 5 MiB to 64 MiB; anything else fails [`build`](Self::build) with
    /// `sdk/invalid-config`). Each part is retried on its own, and calling again with the same
    /// `idempotency_key` resumes an interrupted upload. Readers, streams and text go in one
    /// request.
    pub fn part_size_bytes(mut self, value: u64) -> Self {
        self.part_size_bytes = value;
        self
    }
    /// The timeout for establishing a connection (10 seconds by default).
    pub fn connect_timeout(mut self, value: Duration) -> Self {
        self.connect_timeout = value;
        self
    }
    /// The longest wait for the next response bytes, for every request including CDN streams
    /// (120 seconds by default).
    pub fn read_timeout(mut self, value: Duration) -> Self {
        self.read_timeout = value;
        self
    }
    /// How many times to retry a repeatable request (2 by default; 0 disables retries).
    ///
    /// GET and HEAD requests and writes carrying an `Idempotency-Key` (uploads, parts, and any
    /// write sent with [`RequestOptions::idempotency_key`]) are retried after transport failures and timeouts, `429`, `500`, `502`, `503`, `504` and
    /// `idempotency/request-in-progress`, waiting for `Retry-After` when the server sends one
    /// and otherwise for a jittered exponential backoff. Uploads from readers and streams are
    /// sent once.
    pub fn max_retries(mut self, value: u32) -> Self {
        self.max_retries = value;
        self
    }
    /// Sends every request through this HTTP(S) or SOCKS proxy URL, such as
    /// `http://proxy.internal:3128`. Credentials may be given in the URL.
    pub fn proxy(mut self, url: impl Into<String>) -> Self {
        self.proxy = Some(url.into());
        self
    }
    /// Also trusts the PEM certificates in `pem` (one or more), e.g. a corporate proxy's root.
    /// The operating system's (rustls) or platform library's (native-tls) roots still apply.
    pub fn add_root_certificate(mut self, pem: impl Into<Vec<u8>>) -> Self {
        self.root_certificates.push(pem.into());
        self
    }
    /// Names your application in the `User-Agent` the SDK sends, as ` name/version (url)`
    /// after the SDK's own entry, so CalmLens support can tell integrations apart.
    pub fn app_info(
        mut self,
        name: impl Into<String>,
        version: Option<&str>,
        url: Option<&str>,
    ) -> Self {
        self.app_info = Some(AppInfo {
            name: name.into(),
            version: version.map(str::to_owned),
            url: url.map(str::to_owned),
        });
        self
    }
    /// Calls `hook` after every HTTP attempt, retries included, with its operation, method,
    /// path, attempt number, the delay before it, status, request ID and duration, e.g. to
    /// record metrics. The event never holds the API key, tokens, signed URL grants or bodies.
    /// `CALMLENS_LOG=info` (failures and retries) or `debug` (every attempt) also writes these
    /// to standard error, and the `tracing` feature emits them as `tracing` events with the
    /// target `calmlens`: failed attempts at `INFO` without a hook, and every attempt at `DEBUG`
    /// once a hook is set, so an application that logs from its hook doesn't log failures twice.
    pub fn on_attempt(
        mut self,
        hook: impl Fn(&crate::AttemptEvent) + Send + Sync + 'static,
    ) -> Self {
        self.on_attempt = Some(Arc::new(hook));
        self
    }
    /// Validates the options and creates the client. Fails with `sdk/invalid-config`.
    pub fn build(self) -> Result<ServerClient> {
        let config = self.validate()?;
        // Redirects are never followed: a redirected API call would resend the API key.
        let mut http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(self.connect_timeout)
            .read_timeout(self.read_timeout)
            .no_proxy();
        if let Some(url) = &self.proxy {
            let proxy = reqwest::Proxy::all(url.as_str()).map_err(|cause| {
                invalid_config("proxy must be an HTTP(S) or SOCKS proxy URL").with_source(cause)
            })?;
            http = http.proxy(proxy);
        }
        for pem in &self.root_certificates {
            let certificates = reqwest::Certificate::from_pem_bundle(pem).map_err(|cause| {
                invalid_config("add_root_certificate needs PEM certificates").with_source(cause)
            })?;
            if certificates.is_empty() {
                return Err(invalid_config(
                    "add_root_certificate needs PEM certificates",
                ));
            }
            for certificate in certificates {
                http = http.add_root_certificate(certificate);
            }
        }
        let http = http.build().map_err(|cause| {
            invalid_config(format!("Could not create the HTTP client: {cause}")).with_source(cause)
        })?;
        Ok(ServerClient::from_parts(config, Transport::Http(http)))
    }
    /// The API and CDN base URLs, for the mock's recorded request paths.
    #[cfg(feature = "testing")]
    pub(crate) fn base_urls(&self) -> [String; 2] {
        [&self.base_url, &self.cdn_base_url].map(|url| url.trim_end_matches('/').to_owned())
    }
    #[cfg(feature = "testing")]
    pub(crate) fn build_mock(
        self,
        mock: Arc<crate::testing::MockTransport>,
    ) -> Result<ServerClient> {
        Ok(ServerClient::from_parts(
            self.validate()?,
            Transport::Mock(mock),
        ))
    }
    fn validate(&self) -> Result<Config> {
        for (name, value) in [
            ("timeout", Some(self.timeout)),
            ("upload_timeout", self.upload_timeout),
            ("connect_timeout", Some(self.connect_timeout)),
            ("read_timeout", Some(self.read_timeout)),
        ] {
            if value.is_some_and(|value| value.is_zero()) {
                return Err(invalid_config(format!("{name} must be positive")));
            }
        }
        if self.max_response_bytes == 0 {
            return Err(invalid_config("max_response_bytes must be positive"));
        }
        if !(MIN_PART_SIZE_BYTES..=MAX_PART_SIZE_BYTES).contains(&self.part_size_bytes) {
            return Err(invalid_config(format!(
                "part_size_bytes must be from {MIN_PART_SIZE_BYTES} (5 MiB) to {MAX_PART_SIZE_BYTES} (64 MiB)"
            )));
        }
        if self.api_key.is_empty() || self.project_id.is_empty() {
            return Err(invalid_config("API key and project ID are required"));
        }
        id(&self.project_id).map_err(|_| invalid_config("Invalid project ID"))?;
        // Only what can be sent as a header is checked: the API decides whether a key is real.
        if !self.api_key.bytes().all(|byte| matches!(byte, 0x21..=0x7e)) {
            return Err(invalid_config(
                "The API key must be printable ASCII without spaces",
            ));
        }
        let api_key = HeaderValue::from_str(&self.api_key)
            .map_err(|_| invalid_config("The API key contains characters a header cannot"))?;
        let mut api_key = api_key;
        api_key.set_sensitive(true);
        let mut urls = Vec::new();
        for url in [&self.base_url, &self.cdn_base_url] {
            let parsed = reqwest::Url::parse(url).ok().filter(|url| {
                ["http", "https"].contains(&url.scheme())
                    && url.query().is_none()
                    && url.fragment().is_none()
            });
            if parsed.is_none() {
                return Err(invalid_config(format!(
                    "Base URLs must be absolute HTTP(S) URLs without a query: {url:?}"
                )));
            }
            urls.push(url.trim_end_matches('/').to_owned());
        }
        if let Some(info) = &self.app_info {
            info.check()?;
        }
        let user_agent = format!(
            "{}{}",
            crate::user_agent(),
            self.app_info
                .as_ref()
                .map(AppInfo::suffix)
                .unwrap_or_default()
        );
        let user_agent = HeaderValue::from_str(&user_agent)
            .map_err(|_| invalid_config("app_info must be printable ASCII"))?;
        Ok(Config {
            observer: crate::observe::Observer {
                hook: self.on_attempt.clone(),
                log: crate::observe::LogLevel::from_env(),
            },
            user_agent,
            api_key,
            project_id: self.project_id.clone(),
            cdn_base_url: urls.pop().unwrap_or_default(),
            base_url: urls.pop().unwrap_or_default(),
            timeout: self.timeout,
            upload_timeout: self.upload_timeout,
            max_retries: self.max_retries,
            max_response_bytes: self.max_response_bytes,
            part_size_bytes: self.part_size_bytes,
        })
    }
}

struct Config {
    observer: crate::observe::Observer,
    user_agent: HeaderValue,
    api_key: HeaderValue,
    project_id: String,
    base_url: String,
    cdn_base_url: String,
    timeout: Duration,
    upload_timeout: Option<Duration>,
    max_retries: u32,
    max_response_bytes: usize,
    part_size_bytes: u64,
}

struct Inner {
    config: Config,
    transport: Transport,
    user_agent: HeaderValue,
    lenses: Mutex<HashMap<String, Lens>>,
    /// Held while lenses are ensured, so concurrent calls for the same definitions send one
    /// request and the others answer from the cache it fills.
    ensuring: tokio::sync::Mutex<()>,
    /// The keys of split uploads this client started with a key the caller chose that didn't
    /// finish, most recent last, so a later call with the same key checks which parts the API
    /// has before sending any. At most [`INTERRUPTED_UPLOADS`].
    interrupted_uploads: Mutex<VecDeque<String>>,
}

/// How many interrupted split uploads a client remembers.
const INTERRUPTED_UPLOADS: usize = 1000;

/// Remembers a split upload's key as interrupted when dropped, unless it [`completed`]. Held
/// from the first part's request, so an error or a cancelled call leaves the key remembered.
///
/// [`completed`]: InterruptedUpload::completed
struct InterruptedUpload<'a> {
    uploads: &'a Mutex<VecDeque<String>>,
    key: Option<String>,
}
impl InterruptedUpload<'_> {
    /// The upload finished: a later call with its key starts afresh.
    fn completed(mut self) {
        if let Some(key) = self.key.take() {
            let mut uploads = self.uploads.lock().unwrap_or_else(|e| e.into_inner());
            uploads.retain(|remembered| *remembered != key);
        }
    }
}
impl Drop for InterruptedUpload<'_> {
    fn drop(&mut self) {
        if let Some(key) = self.key.take() {
            let mut uploads = self.uploads.lock().unwrap_or_else(|e| e.into_inner());
            uploads.retain(|remembered| *remembered != key);
            if uploads.len() >= INTERRUPTED_UPLOADS {
                uploads.pop_front();
            }
            uploads.push_back(key);
        }
    }
}

/// The async CalmLens client.
///
/// Create one client and reuse it: clones are cheap and share the connection pool and lens
/// cache, so hold it in your application state (or an `Arc`) rather than creating one per
/// request. All methods are `Send`, so they work in Tokio tasks, axum and actix-web handlers.
#[derive(Clone)]
pub struct ServerClient {
    inner: Arc<Inner>,
    timeout: Option<Duration>,
    max_retries: Option<u32>,
    request_options: Option<Arc<RequestOptions>>,
    /// When the current call's [`RequestOptions::deadline`] passes, on the transport's clock,
    /// once a call that sends several requests has started it.
    deadline_at: Option<tokio::time::Instant>,
}

/// Options for the calls made through a [`ServerClient::with_options`] handle, such as
/// `client.with_options(RequestOptions::new().header("X-Trace", "1")).assets().retrieve(id)`.
#[derive(Clone, Debug, Default, PartialEq)]
#[non_exhaustive]
pub struct RequestOptions {
    /// The timeout of each attempt, replacing the client's `timeout` (and `upload_timeout`).
    pub timeout: Option<Duration>,
    /// The deadline of each whole call made through the handle, from when the call starts:
    /// every attempt, the waits between retries (`Retry-After` included), a multipart upload's
    /// parts and [`AssetsClient::wait_for_decision`]'s checks. Once it passes, the call fails
    /// with `sdk/timeout` and makes no further attempt; a retry whose wait would reach it isn't
    /// made, so the last attempt's error is returned instead. An iterator's deadline covers each
    /// page. It must be positive: a zero deadline fails each call with `sdk/invalid-argument`.
    pub deadline: Option<Duration>,
    /// How many times to retry a repeatable request, replacing the client's `max_retries`.
    pub max_retries: Option<u32>,
    /// The `Idempotency-Key` of writes (POST, PUT, PATCH and DELETE requests) that have none of
    /// their own, which also makes them retryable: every write honours the key, and CalmLens runs
    /// a repeated key once and returns the first response. Uploads use their `idempotency_key`
    /// option first. When [`LensesClient::ensure`] sends several requests, request `n`
    /// carries `<key>:chunk-<n>`, so the key can be at most 240 characters.
    pub idempotency_key: Option<String>,
    /// Extra request headers. The SDK's `X-Api-Key`, `User-Agent`, `X-CalmLens-Client` and
    /// `Authorization` can't be replaced.
    pub headers: Vec<(String, String)>,
    /// Extra query parameters, added after the SDK's own.
    pub extra_query: Vec<(String, String)>,
    /// Extra top-level properties for a JSON request body, e.g. an option this SDK version does
    /// not have yet. They replace properties of the same name.
    pub extra_body: serde_json::Map<String, serde_json::Value>,
}
impl RequestOptions {
    /// Options with nothing set.
    pub fn new() -> Self {
        Self::default()
    }
    /// Sets the per-attempt timeout.
    pub fn timeout(mut self, value: Duration) -> Self {
        self.timeout = Some(value);
        self
    }
    /// Sets the retry limit.
    pub fn max_retries(mut self, value: u32) -> Self {
        self.max_retries = Some(value);
        self
    }
    /// Sets the deadline of each whole call.
    pub fn deadline(mut self, value: Duration) -> Self {
        self.deadline = Some(value);
        self
    }
    /// Sets the `Idempotency-Key`.
    pub fn idempotency_key(mut self, value: impl Into<String>) -> Self {
        self.idempotency_key = Some(value.into());
        self
    }
    /// Adds a request header.
    pub fn header(mut self, name: impl Into<String>, value: impl Into<String>) -> Self {
        self.headers.push((name.into(), value.into()));
        self
    }
    /// Adds a query parameter.
    pub fn query(mut self, name: impl Into<String>, value: impl Into<String>) -> Self {
        self.extra_query.push((name.into(), value.into()));
        self
    }
    /// Adds a top-level JSON body property.
    pub fn body_field(
        mut self,
        name: impl Into<String>,
        value: impl Into<serde_json::Value>,
    ) -> Self {
        self.extra_body.insert(name.into(), value.into());
        self
    }
}

impl fmt::Debug for ServerClient {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let config = &self.inner.config;
        f.debug_struct("ServerClient")
            .field("api_key", &"[redacted]")
            .field("project_id", &config.project_id)
            .field("base_url", &config.base_url)
            .field("cdn_base_url", &config.cdn_base_url)
            .field("timeout", &self.timeout.unwrap_or(config.timeout))
            .field(
                "max_retries",
                &self.max_retries.unwrap_or(config.max_retries),
            )
            .finish_non_exhaustive()
    }
}

impl ServerClient {
    /// A client for the production API with default options.
    pub fn new(api_key: impl Into<String>, project_id: impl Into<String>) -> Result<Self> {
        Self::builder(api_key, project_id).build()
    }
    /// A client from the environment; see [`ServerClientBuilder::from_env`].
    pub fn from_env() -> Result<Self> {
        ServerClientBuilder::from_env()?.build()
    }
    /// A builder for a client with custom URLs, timeouts, retries, proxy or certificates.
    pub fn builder(
        api_key: impl Into<String>,
        project_id: impl Into<String>,
    ) -> ServerClientBuilder {
        ServerClientBuilder::new(api_key.into(), project_id.into())
    }
    fn from_parts(config: Config, transport: Transport) -> Self {
        let user_agent = config.user_agent.clone();
        Self {
            inner: Arc::new(Inner {
                config,
                transport,
                user_agent,
                lenses: Mutex::new(HashMap::new()),
                ensuring: tokio::sync::Mutex::new(()),
                interrupted_uploads: Mutex::new(VecDeque::new()),
            }),
            timeout: None,
            max_retries: None,
            request_options: None,
            deadline_at: None,
        }
    }
    /// A handle whose calls, including uploads and CDN downloads, time out after `timeout`.
    /// It shares this client's connections.
    pub fn with_timeout(&self, timeout: Duration) -> Self {
        Self {
            timeout: Some(timeout),
            ..self.clone()
        }
    }
    /// A handle whose API calls use `options`: a timeout, retry limit, idempotency key, extra
    /// headers, query parameters and body properties. It shares this client's connections. The
    /// timeout and retry limit also apply to CDN downloads.
    pub fn with_options(&self, options: RequestOptions) -> Self {
        Self {
            timeout: options.timeout.or(self.timeout),
            max_retries: options.max_retries.or(self.max_retries),
            request_options: Some(Arc::new(options)),
            ..self.clone()
        }
    }
    /// Sends any API request with the client's API key, retries and error mapping, for an
    /// endpoint this SDK version has no method for. `path` is relative to the base URL, such
    /// as `/projects/{project_id}/assets`, and may carry a query. A JSON response body is
    /// returned parsed; any other body, such as the `text/plain` `OK` of `GET /health-check`
    /// (or a JSON body that doesn't parse), is returned as its text in a
    /// [`serde_json::Value::String`], and an empty body as `null`.
    pub async fn request(
        &self,
        method: Method,
        path: &str,
        body: Option<&serde_json::Value>,
    ) -> Result<serde_json::Value> {
        if !path.starts_with('/') || path.starts_with("//") {
            return Err(invalid_argument("path must start with a single /"));
        }
        let mut request = self.prepare(method, path, &[])?;
        if let Some(body) = body {
            request = request.json(body)?;
        }
        let (_, headers, body) = self.send(request).await?;
        if body.is_empty() {
            return Ok(serde_json::Value::Null);
        }
        let is_json = headers
            .get(http::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split(';').next())
            .map(|essence| {
                let essence = essence.trim().to_ascii_lowercase();
                essence == "application/json" || essence.ends_with("+json")
            })
            .unwrap_or(false);
        if is_json {
            if let Ok(value) = serde_json::from_slice(&body) {
                return Ok(value);
            }
        }
        Ok(serde_json::Value::String(
            String::from_utf8_lossy(&body).into_owned(),
        ))
    }
    /// A handle that retries repeatable requests up to `max_retries` times.
    pub fn with_max_retries(&self, max_retries: u32) -> Self {
        Self {
            max_retries: Some(max_retries),
            ..self.clone()
        }
    }
    /// The project this client works in.
    pub fn project_id(&self) -> &str {
        &self.inner.config.project_id
    }
    /// Asset operations.
    pub fn assets(&self) -> AssetsClient<'_> {
        AssetsClient(self)
    }
    /// Folder operations.
    pub fn folders(&self) -> FoldersClient<'_> {
        FoldersClient(self)
    }
    /// Author operations: the project's record of each `author_id` its uploads name and of each
    /// reader of hosted Comments, with their profile.
    pub fn authors(&self) -> AuthorsClient<'_> {
        AuthorsClient(self)
    }
    /// Project settings operations.
    pub fn projects(&self) -> ProjectsClient<'_> {
        ProjectsClient(self)
    }
    /// Discussion import operations.
    pub fn discussions(&self) -> DiscussionsClient<'_> {
        DiscussionsClient(self)
    }
    /// Custom domain operations: hostnames of your own that serve the project's assets.
    pub fn domains(&self) -> DomainsClient<'_> {
        DomainsClient(self)
    }
    /// Shared page operations: pages that show files, collect them, or both, without an account.
    pub fn shared_pages(&self) -> SharedPagesClient<'_> {
        SharedPagesClient(self)
    }
    /// Discussion thread operations: one thread per key.
    pub fn threads(&self) -> ThreadsClient<'_> {
        ThreadsClient(self)
    }
    /// Discussion post operations, in any status, for moderators.
    pub fn posts(&self) -> PostsClient<'_> {
        PostsClient(self)
    }
    /// Hash list operations.
    pub fn hash_lists(&self) -> HashListsClient<'_> {
        HashListsClient(self)
    }
    /// Moderation policy operations.
    pub fn policies(&self) -> PoliciesClient<'_> {
        PoliciesClient(self)
    }
    /// The project's uploaders: the rules for uploads from browsers and apps.
    pub fn uploaders(&self) -> UploadersClient<'_> {
        UploadersClient(self)
    }
    /// The project's metadata fields.
    pub fn metadata_fields(&self) -> MetadataFieldsClient<'_> {
        MetadataFieldsClient(self)
    }
    /// Lens operations: the project's named CDN transforms.
    pub fn lenses(&self) -> LensesClient<'_> {
        LensesClient(self)
    }
    /// The project's events feed.
    pub fn events(&self) -> EventsClient<'_> {
        EventsClient(self)
    }
    /// CDN URLs and downloads.
    pub fn cdn(&self) -> CdnClient<'_> {
        CdnClient(self)
    }
    /// Text moderation.
    pub fn text(&self) -> TextClient<'_> {
        TextClient(self)
    }
    /// Scoped client tokens (`clct_…`) for browsers and apps, signed locally.
    pub fn client_tokens(&self) -> ClientTokensClient<'_> {
        ClientTokensClient(self)
    }

    async fn ensure_lenses_in_call(&self, options: EnsureLenses) -> Result<Vec<Lens>> {
        if options.lenses.is_empty() {
            return Err(invalid_argument("At least one lens is required"));
        }
        let _ensuring = self.inner.ensuring.lock().await;
        let mut keys = Vec::with_capacity(options.lenses.len());
        let mut missing: Vec<(String, &LensDefinition)> = Vec::new();
        let mut resolved = HashMap::new();
        {
            let cache = self.inner.lenses.lock().unwrap_or_else(|e| e.into_inner());
            for lens in &options.lenses {
                id(&lens.identifier)?;
                // A lens sent without `active` is active, so both spellings share a cache entry.
                let key = serde_json::to_string(&LensDefinition {
                    active: Some(lens.active.unwrap_or(true)),
                    ..lens.clone()
                })
                .map_err(|cause| invalid_argument(cause.to_string()).with_source(cause))?;
                match cache.get(&key) {
                    Some(cached) => {
                        resolved.insert(key.clone(), cached.clone());
                    }
                    None if !missing.iter().any(|(k, _)| *k == key) => {
                        missing.push((key.clone(), lens))
                    }
                    None => {}
                }
                keys.push(key);
            }
        }
        #[derive(Serialize)]
        struct Body<'a> {
            lenses: Vec<&'a LensDefinition>,
        }
        #[derive(serde::Deserialize)]
        struct Response {
            lenses: Vec<Lens>,
        }
        impl crate::models::Responded for Response {}
        // A key belongs to one request: when the lenses take several, request n carries
        // `<key>:chunk-<n>`.
        let base_key = self.call_idempotency_key();
        let split = missing.len() > ENSURE_LENSES_MAX_PER_REQUEST;
        if split
            && base_key
                .as_ref()
                .is_some_and(|key| key.chars().count() > MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH)
        {
            return Err(invalid_argument(format!(
                "idempotency_key can be at most {MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH} characters for lenses sent in several requests"
            )));
        }
        for (index, chunk) in missing.chunks(ENSURE_LENSES_MAX_PER_REQUEST).enumerate() {
            let mut request = self.prepare_for(
                "lenses.ensure",
                Method::PUT,
                &self.project_path("lenses")?,
                &[],
            )?;
            if let Some(key) = &base_key {
                let key = match split {
                    true => format!("{key}:chunk-{}", index + 1),
                    false => key.clone(),
                };
                request = request.header("idempotency-key", &key)?;
            }
            let request = request.json(&Body {
                lenses: chunk.iter().map(|(_, lens)| *lens).collect(),
            })?;
            let response: Response = self.call(request).await?;
            if response.lenses.len() != chunk.len() {
                return Err(Error::new(
                    ErrorCode::InvalidResponse,
                    format!(
                        "Expected {} lenses but CalmLens returned {}",
                        chunk.len(),
                        response.lenses.len()
                    ),
                ));
            }
            let mut cache = self.inner.lenses.lock().unwrap_or_else(|e| e.into_inner());
            for ((key, definition), lens) in chunk.iter().zip(response.lenses) {
                if lens.identifier != definition.identifier {
                    return Err(Error::new(
                        ErrorCode::InvalidResponse,
                        format!("Expected lens {:?} at its position", definition.identifier),
                    ));
                }
                cache.retain(|_, cached| cached.identifier != lens.identifier);
                cache.insert(key.clone(), lens.clone());
                resolved.insert(key.clone(), lens);
            }
        }
        Ok(keys
            .iter()
            .filter_map(|key| resolved.get(key).cloned())
            .collect())
    }

    /// This handle's per-call settings. A call that has not started its deadline yet (one that
    /// sends a single request) starts it now.
    fn options(&self) -> Result<CallOptions> {
        let config = &self.inner.config;
        Ok(CallOptions {
            timeout: config.timeout,
            upload_timeout: config.upload_timeout,
            timeout_override: self.timeout,
            max_retries: self.max_retries.unwrap_or(config.max_retries),
            max_response_bytes: config.max_response_bytes,
            deadline_at: match self.deadline_at {
                Some(deadline_at) => Some(deadline_at),
                None => self.start_deadline()?,
            },
        })
    }
    /// When a call starting now must end, from the handle's [`RequestOptions::deadline`]. A
    /// deadline too large to add to the clock never passes.
    fn start_deadline(&self) -> Result<Option<tokio::time::Instant>> {
        let Some(deadline) = self
            .request_options
            .as_ref()
            .and_then(|options| options.deadline)
        else {
            return Ok(None);
        };
        if deadline.is_zero() {
            return Err(invalid_argument("deadline must be positive"));
        }
        Ok(self.inner.transport.now().checked_add(deadline))
    }
    /// This handle for one call that sends several requests (a multipart upload, [`LensesClient::ensure`]'s
    /// batches, `wait_for_decision`'s checks): its deadline starts now, once, and a call made
    /// within another keeps the earlier one.
    fn for_call(&self) -> Result<Self> {
        let deadline_at = match self.deadline_at {
            Some(deadline_at) => Some(deadline_at),
            None => self.start_deadline()?,
        };
        Ok(Self {
            deadline_at,
            ..self.clone()
        })
    }
    fn project_path(&self, path: &str) -> Result<String> {
        Ok(format!(
            "/projects/{}/{path}",
            id(&self.inner.config.project_id)?
        ))
    }
    /// An API request for `operation`, which accepts JSON.
    fn prepare_for(
        &self,
        operation: &'static str,
        method: Method,
        path: &str,
        query: &[(String, String)],
    ) -> Result<Prepared> {
        let mut request = self.prepare(method, path, query)?;
        request.operation = Some(operation);
        Ok(request)
    }
    fn prepare_url_for(
        &self,
        operation: &'static str,
        method: Method,
        url: &str,
        query: &[(String, String)],
    ) -> Result<Prepared> {
        let mut request = self.prepare_url(method, url, query)?;
        request.operation = Some(operation);
        Ok(request)
    }
    /// The handle's [`RequestOptions::idempotency_key`], for uploads without their own.
    fn call_idempotency_key(&self) -> Option<String> {
        self.request_options
            .as_ref()
            .and_then(|options| options.idempotency_key.clone())
    }
    /// Adds the handle's [`RequestOptions`] to an API request.
    fn with_request_options(&self, mut request: Prepared) -> Result<Prepared> {
        let Some(options) = &self.request_options else {
            return Ok(request);
        };
        for (name, value) in &options.headers {
            let name = http::HeaderName::from_bytes(name.as_bytes())
                .map_err(|_| invalid_argument(format!("Invalid header name {name:?}")))?;
            if [http::header::USER_AGENT, http::header::AUTHORIZATION].contains(&name)
                || name == "x-api-key"
                || name == "x-calmlens-client"
            {
                continue;
            }
            let value = HeaderValue::from_str(value)
                .map_err(|_| invalid_argument(format!("Invalid {name} header value")))?;
            request.headers.append(name, value);
        }
        if !options.extra_query.is_empty() {
            request
                .url
                .query_pairs_mut()
                .extend_pairs(&options.extra_query);
        }
        if let Some(key) = &options.idempotency_key {
            let write = !matches!(request.method, Method::GET | Method::HEAD);
            if write && !request.headers.contains_key("idempotency-key") {
                request = request.header("idempotency-key", key)?;
            }
        }
        if !options.extra_body.is_empty() {
            request = request.merge_json(&options.extra_body)?;
        }
        Ok(request)
    }
    /// An API request, which accepts JSON.
    fn prepare(&self, method: Method, path: &str, query: &[(String, String)]) -> Result<Prepared> {
        let url = format!("{}{path}", self.inner.config.base_url);
        let mut request = self.prepare_url(method, &url, query)?;
        request.headers.insert(
            http::header::ACCEPT,
            HeaderValue::from_static("application/json"),
        );
        Ok(request)
    }
    fn prepare_url(
        &self,
        method: Method,
        url: &str,
        query: &[(String, String)],
    ) -> Result<Prepared> {
        let mut url = reqwest::Url::parse(url).map_err(|cause| {
            invalid_argument(format!("Invalid URL: {cause}")).with_source(cause)
        })?;
        if !query.is_empty() {
            url.query_pairs_mut().extend_pairs(query);
        }
        let mut request = Prepared::new(method, url);
        request
            .headers
            .insert("x-api-key", self.inner.config.api_key.clone());
        request
            .headers
            .insert(http::header::USER_AGENT, self.inner.user_agent.clone());
        request.headers.insert(
            "x-calmlens-client",
            HeaderValue::from_static(crate::CLIENT_HEADER),
        );
        Ok(request)
    }
    async fn send(&self, request: Prepared) -> Result<(u16, HeaderMap, Bytes)> {
        self.send_keyed(request)
            .await
            .map(|(status, headers, body, _)| (status, headers, body))
    }
    /// [`send`](Self::send), with the `Idempotency-Key` the request carried.
    async fn send_keyed(
        &self,
        request: Prepared,
    ) -> Result<(u16, HeaderMap, Bytes, Option<String>)> {
        let options = self.options()?;
        let request = self.with_request_options(request)?;
        let key = request
            .headers
            .get("idempotency-key")
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned);
        let exchange = execute(
            &self.inner.transport,
            request,
            options,
            true,
            &self.inner.config.observer,
        )
        .await?;
        let (status, headers) = (exchange.status, exchange.headers.clone());
        let body = exchange.read(options.max_response_bytes).await?;
        Ok((status, headers, body, key))
    }
    async fn call<T: serde::de::DeserializeOwned + crate::models::Responded>(
        &self,
        request: Prepared,
    ) -> Result<T> {
        let (status, headers, body, key) = self.send_keyed(request).await?;
        let mut value: T = decode(status, &headers, &body)?;
        value.set_last_response(crate::transport::last_response(status, &headers, key));
        Ok(value)
    }
    async fn call_empty(&self, request: Prepared) -> Result<()> {
        self.send(request).await.map(|_| ())
    }
    /// An upload's response, which must be an asset with an ID.
    async fn call_upload(&self, request: Prepared) -> Result<Asset> {
        let (status, headers, body, key) = self.send_keyed(request).await?;
        uploaded_asset(status, &headers, &body, key)
    }

    /// A resume check's response: the asset its key started, or `None` (`204`) when none did.
    async fn call_replay_only(&self, request: Prepared) -> Result<Option<Asset>> {
        let (status, headers, body, key) = self.send_keyed(request).await?;
        if status == 204 {
            return Ok(None);
        }
        uploaded_asset(status, &headers, &body, key).map(Some)
    }

    /// Uploads an asset, reporting its attempts under `operation`: `assets.create`,
    /// `assets.classify` or `text.classify`. An error carries the upload's external ID, so the
    /// caller can look up whether it landed.
    async fn submit(
        &self,
        options: SubmitAsset,
        wait: bool,
        operation: &'static str,
    ) -> Result<Asset> {
        let external_id = options.external_id.clone();
        self.submit_upload(options, wait, operation)
            .await
            .map_err(|error| match external_id {
                Some(external_id) if !external_id.is_empty() => error.with_external_id(external_id),
                _ => error,
            })
    }

    async fn submit_upload(
        &self,
        options: SubmitAsset,
        wait: bool,
        operation: &'static str,
    ) -> Result<Asset> {
        let sources = [
            options.content.is_some(),
            options.part.is_some(),
            options.url.is_some(),
        ];
        let present = sources.iter().filter(|present| **present).count();
        if options.asset_type.is_some() && present > 0 {
            return Err(invalid_payload(
                "An asset created with a type, such as a bundle, has no content, part or url",
            ));
        }
        if options.asset_type.is_none() && present != 1 {
            return Err(invalid_payload(
                "Supply exactly one of content, part, or url; isFinal belongs in part",
            ));
        }
        let whole_file = options.total_sha256.is_some() || options.parallel_parts.is_some();
        if whole_file && options.part.is_none() {
            return Err(invalid_argument(
                "total_sha256 and parallel_parts are only used with part",
            ));
        }
        let plain_text = [&options.content, &options.part]
            .into_iter()
            .flatten()
            .any(|content| matches!(content.payload, Payload::Text(_)));
        if options.sha256.is_some() && options.content.is_none() && options.part.is_none() {
            return Err(invalid_argument("sha256 is only used with content or part"));
        }
        if plain_text && (whole_file || options.sha256.is_some()) {
            return Err(text_checksum());
        }
        let explicit_key = options
            .idempotency_key
            .clone()
            .or_else(|| self.call_idempotency_key());
        // Only a key the caller chose can have started an upload an earlier call can resume.
        let explicit = explicit_key.is_some();
        let idempotency_key = explicit_key.unwrap_or_else(uuid);
        // The asset's fields go in the body (the JSON body, or an upload form's options part),
        // never the query, which proxies and servers log. Null and unset values are left out.
        let fields = serde_json::to_value(UploadFields {
            name: &options.name,
            alt_text: options.alt_text.as_ref(),
            processing_options: options.processing_options.as_ref(),
            visibility: options.visibility.as_ref(),
            metadata: options.metadata.as_ref(),
            tags: options.tags.as_ref(),
            author_id: options.author_id.as_ref(),
            context: options.context.as_ref(),
            external_id: options.external_id.as_ref(),
            overwrite: options.overwrite,
            return_existing: options.return_existing,
            parent_id: options.parent_id.as_ref(),
            external_url: options.external_url.as_ref(),
            folder_id: match &options.folder_id {
                Patch::Value(folder) => Some(folder),
                _ => None,
            },
            folder: options.folder.as_ref(),
            uploader_id: options.uploader_id.as_ref(),
            policy_id: options.policy_id.as_ref(),
        })
        .map_err(|cause| invalid_argument(cause.to_string()).with_source(cause))?;
        let serde_json::Value::Object(mut fields) = fields else {
            unreachable!("upload fields serialize as an object")
        };
        if let Some(asset_type) = &options.asset_type {
            // A bundle has no content of its own: its sub-assets are uploaded next, with its ID as
            // their parent ID.
            fields.insert("type".into(), asset_type.as_str().into());
            let request = self
                .prepare_for(
                    operation,
                    Method::POST,
                    &self.project_path("assets")?,
                    &[("wait".into(), wait.to_string())],
                )?
                .header("idempotency-key", &idempotency_key)?
                .json(&fields)?;
            return self.call_upload(request).await;
        }
        // The query holds only transport values.
        let mut query = Query::default();
        query.push("wait", wait);
        if let Some(url) = &options.url {
            #[derive(Serialize)]
            #[serde(rename_all = "camelCase")]
            struct UrlBody<'a> {
                name: &'a str,
                url: &'a str,
                #[serde(skip_serializing_if = "Option::is_none")]
                alt_text: Option<&'a String>,
                #[serde(skip_serializing_if = "Option::is_none")]
                processing_options: Option<&'a ProcessingOptions>,
                #[serde(skip_serializing_if = "Option::is_none")]
                visibility: Option<&'a Visibility>,
                #[serde(skip_serializing_if = "Option::is_none")]
                metadata: Option<&'a serde_json::Map<String, serde_json::Value>>,
                #[serde(skip_serializing_if = "Option::is_none")]
                tags: Option<&'a Vec<String>>,
                #[serde(skip_serializing_if = "Option::is_none")]
                author_id: Option<&'a String>,
                #[serde(skip_serializing_if = "Option::is_none")]
                context: Option<&'a ModerationContext>,
                #[serde(skip_serializing_if = "Option::is_none")]
                external_id: Option<&'a String>,
                #[serde(skip_serializing_if = "Option::is_none")]
                overwrite: Option<bool>,
                #[serde(skip_serializing_if = "Option::is_none")]
                return_existing: Option<bool>,
                #[serde(skip_serializing_if = "Option::is_none")]
                parent_id: Option<&'a String>,
                #[serde(skip_serializing_if = "Option::is_none")]
                external_url: Option<&'a String>,
                #[serde(skip_serializing_if = "Patch::is_missing")]
                folder_id: &'a Patch<String>,
                #[serde(skip_serializing_if = "Option::is_none")]
                folder: Option<&'a UploadFolder>,
                #[serde(skip_serializing_if = "Option::is_none")]
                uploader_id: Option<&'a String>,
                #[serde(skip_serializing_if = "Option::is_none")]
                policy_id: Option<&'a String>,
            }
            let request = self
                .prepare_for(
                    operation,
                    Method::POST,
                    &self.project_path("assets")?,
                    &[("wait".into(), wait.to_string())],
                )?
                .header("idempotency-key", &idempotency_key)?
                .json(&UrlBody {
                    name: &options.name,
                    url,
                    alt_text: options.alt_text.as_ref(),
                    processing_options: options.processing_options.as_ref(),
                    visibility: options.visibility.as_ref(),
                    metadata: options.metadata.as_ref(),
                    tags: options.tags.as_ref(),
                    author_id: options.author_id.as_ref(),
                    context: options.context.as_ref(),
                    external_id: options.external_id.as_ref(),
                    overwrite: options.overwrite,
                    return_existing: options.return_existing,
                    parent_id: options.parent_id.as_ref(),
                    external_url: options.external_url.as_ref(),
                    folder_id: &options.folder_id,
                    folder: options.folder.as_ref(),
                    uploader_id: options.uploader_id.as_ref(),
                    policy_id: options.policy_id.as_ref(),
                })?;
            return self.call_upload(request).await;
        }
        let multipart = options.part.is_some();
        let mut content = match (options.content, options.part) {
            (Some(content), _) | (None, Some(content)) => content,
            (None, None) => return Err(invalid_payload("Content is required")),
        };
        if !multipart && content.mime_type.is_empty() && matches!(content.payload, Payload::Text(_))
        {
            // Like the API, plain text content without a type is text/plain.
            content.mime_type = "text/plain".into();
        }
        if content.mime_type.trim().is_empty() {
            return Err(missing_upload_mime_type());
        }
        let is_final = content.is_final.unwrap_or(false);
        let deadline = upload_deadline(&content.payload);
        // Bytes in memory and files can be cut into parts and read again; readers and streams
        // cannot, and text stays one request.
        let part_size = self.inner.config.part_size_bytes;
        let mut text = None;
        let (source, body, size) = match content.payload {
            Payload::Text(value) => {
                let size = value.len() as u64;
                text = Some(value);
                (None, RequestBody::Empty, Some(size))
            }
            Payload::File { path, size } if !multipart && size > part_size => {
                (Some(PartSource::File(path)), RequestBody::Empty, Some(size))
            }
            payload => {
                let splittable =
                    !multipart && matches!(payload, Payload::Bytes(_) | Payload::Base64(_));
                match upload_body(payload, multipart, content.size_in_bytes)? {
                    (RequestBody::Bytes(bytes), size)
                        if splittable && bytes.len() as u64 > part_size =>
                    {
                        (Some(PartSource::Bytes(bytes)), RequestBody::Empty, size)
                    }
                    (body, size) => (None, body, size),
                }
            }
        };
        if let (Some(source), Some(total)) = (source, size) {
            if idempotency_key.chars().count() > MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH {
                return Err(invalid_argument(format!(
                    "idempotency_key can be at most {MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH} characters for an upload sent in parts"
                )));
            }
            query.opt("totalSha256", options.sha256);
            return self
                .submit_in_parts(
                    operation,
                    (query, &fields),
                    &content.mime_type,
                    (source, total),
                    (idempotency_key, explicit),
                )
                .await;
        }
        if let Some(plain_text) = text {
            // Plain text is one JSON body, with the fields beside it.
            let mut body = fields;
            let mut text = serde_json::Map::new();
            text.insert("plainText".into(), plain_text.into());
            text.insert("type".into(), content.mime_type.into());
            if multipart {
                if let Some(number) = content.part_number {
                    text.insert("partNumber".into(), number.into());
                }
                text.insert("isFinal".into(), is_final.into());
                body.insert("part".into(), text.into());
                if let Some(size) = content.size_in_bytes {
                    body.insert("sizeInBytes".into(), size.into());
                }
                if let Some(total) = options.total_size_in_bytes {
                    body.insert("totalSizeInBytes".into(), total.into());
                }
            } else {
                body.insert("content".into(), text.into());
            }
            let mut request = self
                .prepare_for(
                    operation,
                    Method::POST,
                    &self.project_path("assets")?,
                    &query.0,
                )?
                .header("idempotency-key", &idempotency_key)?
                .json(&body)?;
            request.deadline = deadline;
            return self.call_upload(request).await;
        }
        query.push("contentType", &content.mime_type);
        query.opt("sizeInBytes", size);
        query.opt("sha256", options.sha256);
        if multipart {
            query.push("partNumber", content.part_number.unwrap_or(1));
            query.push("isFinal", is_final);
            query.opt("totalSizeInBytes", options.total_size_in_bytes);
            query.opt("totalSha256", options.total_sha256);
            query.opt(
                "parallelParts",
                options.parallel_parts.filter(|parallel| *parallel),
            );
        }
        let (form_type, body) = upload_form(&fields, &content.mime_type, body)?;
        let mut request = self
            .prepare_for(
                operation,
                Method::POST,
                &self.project_path("assets")?,
                &query.0,
            )?
            .header("content-type", &form_type)?
            .header(
                "x-calmlens-upload",
                if multipart { "part" } else { "content" },
            )?
            .header("idempotency-key", &idempotency_key)?;
        request.body = body;
        request.deadline = deadline;
        self.call_upload(request).await
    }

    /// `POST /assets/:assetId/complete`, with `idempotency_key` when it is set.
    async fn complete_bundle(
        &self,
        asset_id: &str,
        idempotency_key: Option<&str>,
    ) -> Result<Asset> {
        let path = format!("/assets/{}/complete", id(asset_id)?);
        let mut request = self.prepare_for("assets.completeBundle", Method::POST, &path, &[])?;
        if let Some(key) = idempotency_key {
            request = request.header("idempotency-key", key)?;
        }
        self.call(request).await
    }

    async fn upload_part(&self, options: UploadPart) -> Result<Asset> {
        let path = format!("/assets/{}/parts", id(&options.asset_id)?);
        let part_number = options.part.part_number.unwrap_or(0);
        let is_final = options.part.is_final.unwrap_or(false);
        if options.sha256.is_some() && matches!(options.part.payload, Payload::Text(_)) {
            return Err(text_checksum());
        }
        let deadline = upload_deadline(&options.part.payload);
        let (body, size) = upload_body(options.part.payload, true, options.part.size_in_bytes)?;
        let idempotency_key = options
            .idempotency_key
            .or_else(|| self.call_idempotency_key())
            .unwrap_or_else(uuid);
        self.send_part(
            &path,
            (part_number, is_final),
            (body, size, options.sha256),
            options.wait,
            &idempotency_key,
            deadline,
        )
        .await
    }

    /// Sends part `number` of a multipart upload to `path` (`/assets/{id}/parts`).
    async fn send_part(
        &self,
        path: &str,
        (part_number, is_final): (u32, bool),
        (body, size, sha256): (RequestBody, Option<u64>, Option<String>),
        wait: Option<bool>,
        idempotency_key: &str,
        deadline: Deadline,
    ) -> Result<Asset> {
        let mut query = Query::default();
        query.push("partNumber", part_number);
        query.push("isFinal", is_final);
        query.opt("wait", wait);
        query.opt("sizeInBytes", size);
        query.opt("sha256", sha256);
        // Later parts carry no Content-Type: the API reads the upload's saved type.
        let mut request = self
            .prepare_for("assets.uploadPart", Method::POST, path, &query.0)?
            .header("x-calmlens-upload", "part")?
            .header("idempotency-key", idempotency_key)?;
        request.body = body;
        request.deadline = deadline;
        self.call_upload(request).await
    }

    /// Uploads `bytes` as a multipart upload in `part_size_bytes` parts and returns the final
    /// part's asset. The first part goes as an upload form with the upload's `fields` and the
    /// transport values in `query`; part `n` after it carries the key `<key>:part-<n>`, so each
    /// is retried safely. With `explicit` (the caller chose the key), a call that doesn't finish
    /// leaves the key remembered on this client, and a later call with it first asks which parts
    /// the interrupted upload stored, with the first part's options and an empty file
    /// (`Idempotency-Replay-Only`), and sends only the missing parts. A fresh key sends part 1
    /// straight away; resending it with a key the API knows is safe, as the API replays it. A part
    /// the API already has is skipped, and a final part that finds the upload completed reads it
    /// back. The first part asks for the later ones in any order, each with its checksum: an API
    /// that takes them so says when the upload expires, and gets several parts at once.
    async fn submit_in_parts(
        &self,
        operation: &'static str,
        (mut query, fields): (Query, &serde_json::Map<String, serde_json::Value>),
        mime_type: &str,
        (source, total): (PartSource, u64),
        (key, explicit): (String, bool),
    ) -> Result<Asset> {
        let part_size = self.inner.config.part_size_bytes;
        let count = u32::try_from(total.div_ceil(part_size))
            .map_err(|_| invalid_payload("The content has too many parts"))?;
        let piece = |number: u32| {
            let start = u64::from(number - 1) * part_size;
            let end = (u64::from(number) * part_size).min(total);
            source.read(start, (end - start) as usize)
        };
        query.push("contentType", mime_type);
        query.push("sizeInBytes", part_size.min(total));
        query.push("partNumber", 1);
        query.push("isFinal", false);
        query.push("totalSizeInBytes", total);
        let first = piece(1).await?;
        query.push("sha256", sha256(first.clone()).await?);
        query.push("parallelParts", true);
        let first_part = |file: Bytes| -> Result<Prepared> {
            let (form_type, body) = upload_form(fields, mime_type, RequestBody::Bytes(file))?;
            let mut request = self
                .prepare_for(
                    operation,
                    Method::POST,
                    &self.project_path("assets")?,
                    &query.0,
                )?
                .header("content-type", &form_type)?
                .header("x-calmlens-upload", "part")?
                .header("idempotency-key", &key)?;
            request.body = body;
            request.deadline = Deadline::Upload;
            Ok(request)
        };
        let uploads = &self.inner.interrupted_uploads;
        let resumes = explicit
            && uploads
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .contains(&key);
        let interrupted = explicit.then(|| InterruptedUpload {
            uploads,
            key: Some(key.clone()),
        });
        let uploaded = async {
            // The check declares the first part's size but sends none of its bytes.
            let existing = if resumes {
                let check = first_part(Bytes::new())?.header("idempotency-replay-only", "true")?;
                self.call_replay_only(check).await?
            } else {
                None
            };
            let resumed = existing.is_some();
            let asset = match existing {
                Some(asset) => asset,
                None => self.call_upload(first_part(first)?).await?,
            };
            if resumed && asset.upload.status == AssetUploadStatus::Completed {
                return Ok(asset);
            }
            if asset.upload.expires_at.is_some()
                && asset.upload.status != AssetUploadStatus::Completed
            {
                return self
                    .send_parts_together(&asset.id, &key, count, &piece, resumed)
                    .await;
            }
            self.send_later_parts(asset, &key, count, &piece).await
        }
        .await;
        if let (Ok(_), Some(interrupted)) = (&uploaded, interrupted) {
            interrupted.completed();
        }
        uploaded
    }

    /// Sends parts 2 to `count` of the split upload `asset` started with `key`, after the last
    /// part the API has, and returns the final part's asset.
    async fn send_later_parts<F, P>(
        &self,
        mut asset: Asset,
        key: &str,
        count: u32,
        piece: &F,
    ) -> Result<Asset>
    where
        F: Fn(u32) -> P,
        P: std::future::Future<Output = Result<Bytes>>,
    {
        let path = format!("/assets/{}/parts", id(&asset.id)?);
        // Part 1 is stored by now: carry on after the last part the API has.
        let mut number = match asset.upload.parts_received {
            Some(received) if (2..count).contains(&received) => received + 1,
            _ => 2,
        };
        while number <= count {
            let is_final = number == count;
            let part = piece(number).await?;
            let size = part.len() as u64;
            let sent = self
                .send_part(
                    &path,
                    (number, is_final),
                    (RequestBody::Bytes(part), Some(size), None),
                    None,
                    &format!("{key}:part-{number}"),
                    Deadline::Upload,
                )
                .await;
            match sent {
                Ok(next) => {
                    asset = next;
                    number += 1;
                }
                Err(error) => {
                    let expected = error
                        .details()
                        .get("expectedPartNumber")
                        .and_then(serde_json::Value::as_u64);
                    if *error.code() == ErrorCode::UploadPartInvalidNumber {
                        // The parts before `expected` arrived, but their responses were lost.
                        if let Some(expected) = expected
                            .filter(|expected| *expected > u64::from(number))
                            .and_then(|expected| u32::try_from(expected).ok())
                            .filter(|expected| *expected <= count)
                        {
                            number = expected;
                            continue;
                        }
                    }
                    if is_final && *error.code() == ErrorCode::UploadNotOpen {
                        // The final part completed the upload, but its response was lost.
                        return AssetsClient(self)
                            .retrieve(RetrieveAsset::new(asset.id))
                            .await;
                    }
                    // The whole upload resumes with its own key, not the part's.
                    return Err(error.with_idempotency_key(key.to_owned()));
                }
            }
        }
        Ok(asset)
    }

    /// Sends parts 2 to `count` of an upload that takes them in any order, [`PARALLEL_PARTS`] at
    /// once and each with its checksum, and returns the completed asset. A `resumed` upload sends
    /// only the parts the API doesn't have. The first failure stops the parts not sent yet.
    async fn send_parts_together<F, P>(
        &self,
        asset_id: &str,
        key: &str,
        count: u32,
        piece: &F,
        resumed: bool,
    ) -> Result<Asset>
    where
        F: Fn(u32) -> P,
        P: std::future::Future<Output = Result<Bytes>>,
    {
        let path = format!("/assets/{}/parts", id(asset_id)?);
        let retrieve = || async {
            AssetsClient(self)
                .retrieve(RetrieveAsset::new(asset_id))
                .await
        };
        let (mut completed, mut failure) = (None, None);
        let stored = if resumed {
            self.stored_parts(&path).await
        } else {
            Ok(HashMap::new())
        };
        match stored {
            Err(error) => failure = Some(error),
            Ok(stored) => {
                let stopped = std::sync::atomic::AtomicBool::new(false);
                let (path, stored, stopped) = (&path, &stored, &stopped);
                let send = |number: u32| async move {
                    let part = piece(number).await?;
                    let checksum = sha256(part.clone()).await?;
                    // A part the API has without its checksum can't be compared.
                    if let Some(known) = stored.get(&number) {
                        if known.as_ref().is_none_or(|known| *known == checksum) {
                            return Ok(None);
                        }
                    }
                    let size = part.len() as u64;
                    self.send_part(
                        path,
                        (number, number == count),
                        (RequestBody::Bytes(part), Some(size), Some(checksum)),
                        None,
                        &format!("{key}:part-{number}"),
                        Deadline::Upload,
                    )
                    .await
                    .map(Some)
                };
                let mut sending = futures_util::stream::iter(2..=count)
                    .map(|number| async move {
                        if stopped.load(std::sync::atomic::Ordering::Relaxed) {
                            return Ok(None);
                        }
                        send(number).await
                    })
                    .buffer_unordered(PARALLEL_PARTS);
                while let Some(sent) = sending.next().await {
                    match sent {
                        Ok(Some(asset)) if asset.upload.status == AssetUploadStatus::Completed => {
                            completed = Some(asset);
                        }
                        Ok(_) => {}
                        Err(error) => {
                            stopped.store(true, std::sync::atomic::Ordering::Relaxed);
                            failure.get_or_insert(error);
                        }
                    }
                }
            }
        }
        match (completed, failure) {
            (Some(asset), _) => Ok(asset),
            // Every part arrived, but the response that completed the upload was lost.
            (None, None) => retrieve().await,
            (None, Some(error)) => {
                if *error.code() == ErrorCode::UploadNotOpen {
                    let asset = retrieve().await?;
                    if asset.upload.status == AssetUploadStatus::Completed {
                        return Ok(asset);
                    }
                }
                // The whole upload resumes with its own key, not the part's.
                Err(error.with_idempotency_key(key.to_owned()))
            }
        }
    }

    /// The checksums of the parts an unfinished upload has at `path` (`/assets/{id}/parts`), by
    /// number: `None` for a part sent without one.
    async fn stored_parts(&self, path: &str) -> Result<HashMap<u32, Option<String>>> {
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct StoredPart {
            part_number: u32,
            sha256: Option<String>,
        }
        #[derive(serde::Deserialize)]
        struct StoredParts {
            parts: Vec<StoredPart>,
        }
        let request = self.prepare_for("assets.uploadPart", Method::GET, path, &[])?;
        let (status, headers, body, _) = self.send_keyed(request).await?;
        let stored: StoredParts = decode(status, &headers, &body)?;
        Ok(stored
            .parts
            .into_iter()
            .map(|part| (part.part_number, part.sha256))
            .collect())
    }

    async fn list_page(&self, options: &ListAssets) -> Result<AssetPage> {
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_deref());
        query.opt("pageSize", options.page_size);
        query.opt("filter", options.filter.as_ref());
        query.opt("sort", options.sort.as_ref());
        query.opt("trashed", options.trashed);
        query.opt("uploaderId", options.uploader_id.as_ref());
        query.opt("folderId", options.folder_id.as_deref());
        query.opt("accept", options.accept.as_deref());
        self.call(self.prepare_for(
            "assets.list",
            Method::GET,
            &self.project_path("assets")?,
            &query.0,
        )?)
        .await
    }
    async fn children_page(&self, options: &ListChildren) -> Result<AssetPage> {
        let path = format!("/assets/{}/children", id(&options.asset_id)?);
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_deref());
        query.opt("pageSize", options.page_size);
        query.opt("sort", options.sort.as_ref());
        self.call(self.prepare_for("assets.listChildren", Method::GET, &path, &query.0)?)
            .await
    }
    async fn versions_page(&self, options: &ListVersions) -> Result<AssetPage> {
        let path = format!("/assets/{}/versions", id(&options.asset_id)?);
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_deref());
        query.opt("pageSize", options.page_size);
        self.call(self.prepare_for("assets.listVersions", Method::GET, &path, &query.0)?)
            .await
    }
    async fn timeline_page(&self, options: &ListTimeline) -> Result<AssetTimelinePage> {
        let path = format!("/assets/{}/timeline", id(&options.asset_id)?);
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_deref());
        query.opt("pageSize", options.page_size);
        self.call(self.prepare_for("assets.listTimeline", Method::GET, &path, &query.0)?)
            .await
    }
    async fn events_page(&self, options: &ListEvents) -> Result<EventsPage> {
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        // The API takes the types as one comma-separated value.
        if let Some(types) = options.types.as_deref().filter(|types| !types.is_empty()) {
            let types: Vec<&str> = types.iter().map(EventType::as_str).collect();
            query.push("types", types.join(","));
        }
        query.opt("assetId", options.asset_id.as_ref());
        query.opt("since", options.since);
        self.call(self.prepare_for(
            "events.list",
            Method::GET,
            &self.project_path("events")?,
            &query.0,
        )?)
        .await
    }
}

/// An upload's response, which must be an asset with an ID.
fn uploaded_asset(
    status: u16,
    headers: &HeaderMap,
    body: &[u8],
    key: Option<String>,
) -> Result<Asset> {
    let value: serde_json::Value = decode(status, headers, body)?;
    if value["id"].as_str().is_none_or(|id| id.is_empty()) {
        return Err(Error::new(
            ErrorCode::InvalidResponse,
            "Expected an uploaded asset response",
        )
        .with_http_status(status));
    }
    let mut asset: Asset = serde_json::from_value(value).map_err(|cause| {
        Error::new(
            ErrorCode::InvalidResponse,
            format!("Invalid asset response: {cause}"),
        )
        .with_http_status(status)
        .with_source(cause)
    })?;
    asset.set_last_response(crate::transport::last_response(status, headers, key));
    Ok(asset)
}

/// How many parts of one upload are sent at once, to an API that takes them in any order.
const PARALLEL_PARTS: usize = 4;

/// The SHA-256 checksum of `bytes` in hexadecimal, computed on Tokio's blocking thread pool.
async fn sha256(bytes: Bytes) -> Result<String> {
    use sha2::{Digest, Sha256};
    tokio::task::spawn_blocking(move || {
        Sha256::digest(&bytes)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    })
    .await
    .map_err(|cause| invalid_payload(format!("Could not read the content: {cause}")))
}

/// The `sdk/invalid-argument` error for a checksum or `parallel_parts` with plain text.
fn text_checksum() -> Error {
    invalid_argument(
        "Checksums and parallel_parts need the text as bytes: use Content::bytes instead of Content::text",
    )
}

/// Content an upload in parts reads each part from, so a part can be sent again.
enum PartSource {
    Bytes(Bytes),
    File(std::path::PathBuf),
}
impl PartSource {
    /// `length` bytes from `offset`.
    async fn read(&self, offset: u64, length: usize) -> Result<Bytes> {
        match self {
            Self::Bytes(bytes) => Ok(bytes.slice(offset as usize..offset as usize + length)),
            Self::File(path) => read_file_range(path.clone(), offset, length).await,
        }
    }
}

/// The `upload/unsupported-type` error for content without a MIME type: the request needs one to
/// name its content. Which types are accepted is the API's to decide.
fn missing_upload_mime_type() -> Error {
    let mut details = serde_json::Map::new();
    details.insert("mimeType".into(), "".into());
    details.insert("source".into(), "calmlens".into());
    Error::new(
        ErrorCode::UploadUnsupportedType,
        "The upload has no type: set a MIME type such as image/png, application/pdf or \
         text/plain",
    )
    .with_details(details)
}

/// Text is small, so it keeps the API timeout; binary files may be arbitrarily large.
fn upload_deadline(payload: &Payload) -> Deadline {
    match payload {
        Payload::Text(_) => Deadline::Api,
        _ => Deadline::Upload,
    }
}

/// The asset fields an upload of content or a first part carries in its body: a plain-text
/// upload's JSON body, or an upload form's `options` part. The API refuses them in the query.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UploadFields<'a> {
    name: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    alt_text: Option<&'a String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    processing_options: Option<&'a ProcessingOptions>,
    #[serde(skip_serializing_if = "Option::is_none")]
    visibility: Option<&'a Visibility>,
    #[serde(skip_serializing_if = "Option::is_none")]
    metadata: Option<&'a serde_json::Map<String, serde_json::Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tags: Option<&'a Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    author_id: Option<&'a String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    context: Option<&'a ModerationContext>,
    #[serde(skip_serializing_if = "Option::is_none")]
    external_id: Option<&'a String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    overwrite: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    return_existing: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent_id: Option<&'a String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    external_url: Option<&'a String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    folder_id: Option<&'a String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    folder: Option<&'a UploadFolder>,
    #[serde(skip_serializing_if = "Option::is_none")]
    uploader_id: Option<&'a String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    policy_id: Option<&'a String>,
}

/// An upload form: `multipart/form-data` with the asset's `fields` as the JSON `options` part,
/// then the file as the `file` part with its `mime_type`. Returns the form's Content-Type and
/// body. Bytes are joined with the envelope, so the request can still be retried; a stream is
/// still sent as it is read, with its length grown by the envelope's when it is known.
fn upload_form(
    fields: &serde_json::Map<String, serde_json::Value>,
    mime_type: &str,
    file: RequestBody,
) -> Result<(String, RequestBody)> {
    let boundary = format!("calmlens-{}", uuid());
    let options = serde_json::to_string(fields)
        .map_err(|cause| invalid_argument(cause.to_string()).with_source(cause))?;
    let mime_type: String = mime_type
        .chars()
        .filter(|c| *c != '\r' && *c != '\n')
        .collect();
    let head = Bytes::from(format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n{options}\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"file\"\r\nContent-Type: {mime_type}\r\n\r\n"
    ));
    let tail = Bytes::from(format!("\r\n--{boundary}--\r\n"));
    let envelope = (head.len() + tail.len()) as u64;
    let body = match file {
        RequestBody::Empty => RequestBody::Bytes([head, tail].concat().into()),
        RequestBody::Bytes(bytes) => RequestBody::Bytes([head, bytes, tail].concat().into()),
        RequestBody::Stream(stream, size) => {
            let stream = stream.map(|stream| -> crate::ByteStream {
                Box::pin(
                    futures_util::stream::once(async move { Ok(head) })
                        .chain(stream)
                        .chain(futures_util::stream::once(async move { Ok(tail) })),
                )
            });
            RequestBody::Stream(stream, size.map(|size| size + envelope))
        }
    };
    Ok((format!("multipart/form-data; boundary={boundary}"), body))
}

#[derive(Default)]
struct Query(Vec<(String, String)>);
impl Query {
    fn push(&mut self, key: &str, value: impl fmt::Display) {
        self.0.push((key.into(), value.to_string()));
    }
    fn opt(&mut self, key: &str, value: Option<impl fmt::Display>) {
        if let Some(value) = value {
            self.push(key, value);
        }
    }
}

fn percent_encode(value: &str, keep: &[u8]) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || keep.contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}
/// Encodes an identifier as one path segment. "." and ".." are rejected because URL
/// resolution treats them as relative segments, which would reach another route.
/// The most assets one [`AssetsClient::batch`] request takes.
pub const ASSET_BATCH_MAX_ASSETS: usize = 500;

pub(crate) fn id(value: &str) -> Result<String> {
    if value.is_empty() {
        return Err(invalid_argument("Identifier is required"));
    }
    if value == "." || value == ".." {
        return Err(invalid_argument("Identifier cannot be \".\" or \"..\""));
    }
    Ok(percent_encode(value, b"-_.!~*'()"))
}
fn normalize_lens(lens: &str) -> Result<&str> {
    let trimmed = lens.strip_prefix('@').unwrap_or(lens);
    if trimmed.is_empty() {
        return Err(invalid_argument("A lens must be a non-empty string"));
    }
    Ok(trimmed)
}
/// Encodes a CDN transform selector like JavaScript's encodeURI, keeping its separators and
/// the literal `[` and `]` the CDN matches.
fn encode_selector(value: &str) -> String {
    percent_encode(value, b"-_.!~*'();/:@&=+$,")
}

/// Asset operations. Get it from [`ServerClient::assets`].
#[derive(Debug, Clone, Copy)]
pub struct AssetsClient<'a>(&'a ServerClient);
impl AssetsClient<'_> {
    /// Uploads an asset and returns without waiting for its decision
    /// (`POST /projects/:projectId/assets?wait=false`), with classification status `queued`.
    /// Retries reuse one `Idempotency-Key`, so a retried upload never creates a second asset.
    pub async fn create(&self, options: SubmitAsset) -> Result<Asset> {
        self.0
            .for_call()?
            .submit(options, false, "assets.create")
            .await
    }
    /// Uploads an asset and waits for its moderation decision.
    pub async fn classify(&self, options: SubmitAsset) -> Result<Asset> {
        self.0
            .for_call()?
            .submit(options, true, "assets.classify")
            .await
    }
    /// Sends a later multipart part. Whether the final part waits for the decision was chosen
    /// when the upload started; `options.wait` overrides it.
    pub async fn upload_part(&self, options: UploadPart) -> Result<Asset> {
        self.0.upload_part(options).await
    }
    /// Searches accessible assets in natural language, returning the best `page_size` matches.
    pub async fn search(&self, options: SearchAssets) -> Result<AssetSearchResponse> {
        let mut query = Query::default();
        query.push("query", &options.query);
        query.opt("mode", options.mode.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("uploaderId", options.uploader_id.as_ref());
        query.opt("folderId", options.folder_id.as_deref());
        query.opt("accept", options.accept.as_deref());
        query.opt("decision", options.decision.as_ref());
        query.opt("cursor", options.cursor.as_deref());
        self.0
            .call(self.0.prepare_for(
                "assets.search",
                Method::GET,
                &self.0.project_path("assets/search")?,
                &query.0,
            )?)
            .await
    }
    /// One page of assets.
    pub async fn list(&self, options: ListAssets) -> Result<AssetPage> {
        self.0.list_page(&options).await
    }
    /// Every asset from `options.cursor` on, fetching pages as the stream is read. It ends
    /// at a page without a next cursor, with `has_more: false` or without items, and fails with
    /// `sdk/invalid-response` (`details.cursor`) instead of yielding a page that hands back a
    /// cursor it already sent.
    pub fn iterate(&self, options: ListAssets) -> BoxStream<'static, Result<Asset>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.list_page(&options).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListAssets {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// One page of an asset's children.
    pub async fn list_children(&self, options: ListChildren) -> Result<AssetPage> {
        self.0.children_page(&options).await
    }
    /// The project's assets most like the given one, closest first: by what the content shows,
    /// says or reads ([`SimilarAssetsMode::Similar`], the default), or images that are the same
    /// picture ([`SimilarAssetsMode::Duplicates`]). `status` says whether the comparison could run.
    pub async fn find_similar(&self, options: FindSimilar) -> Result<SimilarAssets> {
        let path = format!("/assets/{}/similar", id(&options.asset_id)?);
        let mut query = Query::default();
        query.opt("mode", options.mode.as_ref());
        query.opt("pageSize", options.page_size);
        self.0
            .call(
                self.0
                    .prepare_for("assets.findSimilar", Method::GET, &path, &query.0)?,
            )
            .await
    }
    /// One page of an audio or video asset's findings timeline, in time order, in the client's
    /// project. `classification.moderation.timeline.segment_count` says how many segments there
    /// are; pass each page's `next_cursor` back unchanged, as cursors are opaque.
    pub async fn list_timeline(&self, options: ListTimeline) -> Result<AssetTimelinePage> {
        self.0.timeline_page(&options).await
    }
    /// Every segment of an audio or video asset's findings timeline from `options.cursor` on, in
    /// time order, ending and failing like [`iterate`](Self::iterate).
    pub fn iterate_timeline(
        &self,
        options: ListTimeline,
    ) -> BoxStream<'static, Result<MediaClassificationSegment>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.timeline_page(&options).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListTimeline {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Every child of an asset from `options.cursor` on, ending and failing like
    /// [`iterate`](Self::iterate).
    pub fn iterate_children(&self, options: ListChildren) -> BoxStream<'static, Result<Asset>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.children_page(&options).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListChildren {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// One page of an asset's versions, newest first: the current version, which holds the
    /// external ID, then each earlier one it replaced, by uploads with the same `external_id`
    /// and `overwrite`. Name any version of the chain; `next_cursor` is the next, older version.
    pub async fn list_versions(&self, options: ListVersions) -> Result<AssetPage> {
        self.0.versions_page(&options).await
    }
    /// Every version of an asset from `options.cursor` on, newest first, ending and failing
    /// like [`iterate`](Self::iterate).
    pub fn iterate_versions(&self, options: ListVersions) -> BoxStream<'static, Result<Asset>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.versions_page(&options).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListVersions {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Retrieves an asset's current state. With `wait_for` [`AssetWaitFor::Decision`] the API
    /// holds the response until the asset's classification completes or fails, or until
    /// `wait_timeout` seconds (the API takes 1 to [`MAX_RETRIEVE_WAIT_SECONDS`], 30 by default)
    /// have passed, when it returns the asset as it then is, still pending. Each attempt's
    /// timeout is then at least the wait plus [`RETRIEVE_WAIT_TIMEOUT_MARGIN`], so the client doesn't give up
    /// before the API answers. An asset in the project's trash is `asset/not-found`, as if
    /// deleted, unless `include_trashed` is `true`, which needs the `assets:trash` permission.
    pub async fn retrieve(&self, options: RetrieveAsset) -> Result<Asset> {
        let path = format!("/assets/{}", id(&options.asset_id)?);
        let mut query = Query::default();
        query.opt("waitFor", options.wait_for.as_ref());
        query.opt("waitTimeout", options.wait_timeout);
        query.opt("includeTrashed", options.include_trashed);
        let mut client = self.0.clone();
        if options.wait_for.is_some() {
            let wait = Duration::from_secs(
                options
                    .wait_timeout
                    .unwrap_or(MAX_RETRIEVE_WAIT_SECONDS)
                    .into(),
            );
            let needed = wait + RETRIEVE_WAIT_TIMEOUT_MARGIN;
            if client.timeout.unwrap_or(client.inner.config.timeout) < needed {
                client.timeout = Some(needed);
            }
        }
        client
            .call(client.prepare_for("assets.retrieve", Method::GET, &path, &query.0)?)
            .await
    }
    /// Retrieves the project's asset that has this `external_id`, such as the one an
    /// `asset/duplicate-external-id` error names in `details.assetId`. Fails with
    /// `asset/not-found` when no asset in the project has it.
    pub async fn retrieve_by_external_id(&self, options: RetrieveByExternalId) -> Result<Asset> {
        let path = self.0.project_path(&format!(
            "assets/by-external-id/{}",
            id(&options.external_id)?
        ))?;
        self.0
            .call(
                self.0
                    .prepare_for("assets.retrieveByExternalId", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Retrieves the asset until it is settled ([`Asset::is_decided`]: classification status
    /// `completed`, with its decision in `classification.moderation.decision`, or `failed`) and
    /// returns it. A `queued` or `processing` asset is still waiting, even when a reviewer has
    /// already decided it. Each check is a [`retrieve`](Self::retrieve) that waits on the API
    /// for the decision (`wait_for` [`AssetWaitFor::Decision`]) for the time left, at most
    /// [`MAX_RETRIEVE_WAIT_SECONDS`] at a time, so the decision arrives as soon as it is made. A
    /// check the API answers before its wait is over without a decision is followed by a pause:
    /// 0.5 seconds, 1.5 times longer each time up to 2 seconds. A zero `options.timeout` checks
    /// once, without waiting. It fails with `sdk/timeout` and details
    /// `{assetId, classificationStatus, moderationDecision}` (the last answer's, both `null` when
    /// no check answered in time) when `options.timeout` (60 seconds by default) passes before it
    /// is settled, or at once when the next check would start after the handle's
    /// [`RequestOptions::deadline`]. Drop the future to stop waiting. Webhooks report
    /// decisions without a request held open.
    pub async fn wait_for_decision(&self, options: WaitForDecision) -> Result<Asset> {
        self.wait_for_asset(options, None).await
    }

    /// Wait for a rendered file, preview or adaptive stream, with one shared timeout.
    pub async fn wait_for_delivery(
        &self,
        options: WaitForDecision,
        resource: DeliveryResource,
    ) -> Result<Asset> {
        self.wait_for_asset(options, Some(resource)).await
    }

    /// Queue a replacement for the external ID provided in the upload options.
    pub async fn create_version(&self, mut options: SubmitAsset) -> Result<Asset> {
        if options
            .external_id
            .as_deref()
            .unwrap_or_default()
            .is_empty()
        {
            return Err(invalid_argument("An external ID is required"));
        }
        options.overwrite = Some(true);
        self.create(options).await
    }

    async fn wait_for_asset(
        &self,
        options: WaitForDecision,
        resource: Option<DeliveryResource>,
    ) -> Result<Asset> {
        let timeout = options.timeout.unwrap_or(DEFAULT_DECISION_TIMEOUT);
        let options_asset_id = options.asset_id;
        // Every check is a retrieve within this call's deadline.
        let client = self.0.for_call()?;
        let assets = AssetsClient(&client);
        // A timeout too large to add to the clock never runs out.
        let transport = &client.inner.transport;
        let deadline = transport.now().checked_add(timeout);
        let mut delay = DECISION_POLL_FIRST_INTERVAL;
        let mut details = serde_json::Map::new();
        details.insert("assetId".into(), options_asset_id.clone().into());
        details.insert("classificationStatus".into(), serde_json::Value::Null);
        details.insert("moderationDecision".into(), serde_json::Value::Null);
        let remaining =
            || deadline.map(|deadline| deadline.saturating_duration_since(transport.now()));
        loop {
            let left = remaining();
            if !timeout.is_zero() && left == Some(Duration::ZERO) {
                break;
            }
            // Wait on the API for no longer than this call, and the handle's deadline, have left.
            let call_left = client
                .deadline_at
                .map(|deadline_at| deadline_at.saturating_duration_since(transport.now()));
            let mut retrieve = RetrieveAsset::new(options_asset_id.clone());
            let wait = [left, call_left]
                .into_iter()
                .flatten()
                .min()
                .unwrap_or(Duration::from_secs(MAX_RETRIEVE_WAIT_SECONDS.into()));
            // The whole seconds left, up to the API's limit; with less than a second left, a plain
            // retrieve.
            let seconds = wait.as_secs().min(MAX_RETRIEVE_WAIT_SECONDS.into()) as u32;
            if !timeout.is_zero() && seconds >= 1 {
                retrieve = retrieve
                    .wait_for(AssetWaitFor::Decision)
                    .wait_timeout(seconds);
            }
            let started = transport.now();
            let request = assets.retrieve(retrieve.clone());
            let result = match left {
                Some(left) if !timeout.is_zero() => {
                    match tokio::time::timeout(left, request).await {
                        Ok(result) => result,
                        Err(_) => break,
                    }
                }
                _ => request.await,
            };
            let left = remaining();
            if !timeout.is_zero() && left == Some(Duration::ZERO) {
                break;
            }
            let asset = result?;
            if let Some(resource) = resource {
                let c = &asset.content;
                let hls = c.hls.as_ref().map(|h| h.status.as_str());
                if asset.classification.status.as_str() == "failed"
                    || c.status.as_str() == "removed"
                    || matches!(
                        asset.decision().map(|d| d.as_str()),
                        Some("blocked" | "purged")
                    )
                    || matches!(resource, DeliveryResource::Hls) && hls == Some("unavailable")
                {
                    return Err(Error::new(
                        ErrorCode::AssetContentUnavailable,
                        "Requested asset resource is unavailable",
                    ));
                }
                if match resource {
                    DeliveryResource::Rendered => c.rendered.is_some(),
                    DeliveryResource::Preview => c.preview.is_some(),
                    DeliveryResource::Hls => hls == Some("ready"),
                } {
                    return Ok(asset);
                }
            } else if asset.is_decided() {
                return Ok(asset);
            }
            details.insert(
                "classificationStatus".into(),
                asset.classification.status.as_str().into(),
            );
            details.insert(
                "moderationDecision".into(),
                serde_json::json!(asset.classification.moderation.decision),
            );
            if left == Some(Duration::ZERO) {
                break;
            }
            // A check that held for its whole wait goes again at once; one answered sooner
            // pauses first, so a proxy or mock that doesn't wait isn't asked in a tight loop.
            let waited = retrieve.wait_timeout.is_some_and(|seconds| {
                transport.now() - started >= Duration::from_secs(seconds.into())
            });
            let pause = if waited {
                Duration::ZERO
            } else {
                left.map_or(delay, |left| left.min(delay))
            };
            // The next check must start before the call's deadline, too.
            if client
                .deadline_at
                .is_some_and(|deadline_at| transport.now() + pause >= deadline_at)
            {
                break;
            }
            if !pause.is_zero() {
                transport.sleep(pause).await;
                delay = delay
                    .mul_f64(DECISION_POLL_INTERVAL_FACTOR)
                    .min(DECISION_POLL_MAX_INTERVAL);
            }
        }
        Err(Error::new(
            ErrorCode::Timeout,
            format!("No moderation decision within {timeout:?}"),
        )
        .with_details(details))
    }
    /// Updates an asset; [`Patch::Missing`] fields are left unchanged.
    pub async fn update(&self, options: UpdateAsset) -> Result<Asset> {
        let path = format!("/assets/{}", id(&options.asset_id)?);
        let request = self
            .0
            .prepare_for("assets.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Completes an open bundle: it takes no more sub-assets, and CalmLens moderates its sub-assets
    /// together and gives the bundle one decision. Returns the bundle, still pending: wait for
    /// its decision with [`wait_for_decision`](Self::wait_for_decision) or its decision event.
    /// Refused with `bundle/empty` before any sub-asset is uploaded, and `bundle/closed` once
    /// completed or expired.
    pub async fn complete_bundle(&self, options: AssetId) -> Result<Asset> {
        self.0.complete_bundle(&options.asset_id, None).await
    }
    /// Creates a bundle, uploads each of `options.sub_assets` in order as one of its sub-assets and
    /// completes it, so CalmLens moderates the sub-assets together and gives the bundle one
    /// decision. Returns the completed bundle, still pending; its sub-assets are its children
    /// ([`list_children`](Self::list_children)). Refuses an empty `sub_assets` with
    /// `sdk/invalid-argument` before sending anything. A failed step returns its error at once,
    /// leaving the bundle open until it expires an hour after it was created. With an
    /// `idempotency_key`, each step sends a key derived from it, so the whole call can be
    /// retried safely.
    pub async fn create_bundle(&self, options: CreateBundle) -> Result<Asset> {
        if options.sub_assets.is_empty() {
            return Err(invalid_argument(
                "sub_assets must list at least one sub-asset",
            ));
        }
        let client = self.0.for_call()?;
        let key = options
            .idempotency_key
            .clone()
            .or_else(|| client.call_idempotency_key());
        let step = |suffix: &str| key.as_ref().map(|key| format!("{key}:{suffix}"));
        let mut bundle = options.bundle();
        bundle.idempotency_key = step("bundle");
        let bundle = client.submit(bundle, false, "assets.create").await?;
        for (index, sub_asset) in options.sub_assets.into_iter().enumerate() {
            let mut upload = sub_asset.into_upload(&bundle.id);
            upload.idempotency_key = step(&format!("part-{}", index + 1));
            client.submit(upload, false, "assets.create").await?;
        }
        client
            .complete_bundle(&bundle.id, step("complete").as_deref())
            .await
    }
    /// Classifies an asset whose processing failed (status `error`) again.
    pub async fn retry(&self, options: AssetId) -> Result<Asset> {
        let path = format!("/assets/{}/retry", id(&options.asset_id)?);
        self.0
            .call(
                self.0
                    .prepare_for("assets.retry", Method::POST, &path, &[])?,
            )
            .await
    }
    /// Records a reviewer's decision, replacing the policy's: the asset's moderation decision
    /// becomes `options.decision`, the decision, note and `categories` join its
    /// [`history`](crate::models::AssetModeration::history) and the matching `asset.<status>`
    /// event is sent, with the API key as its `actor`. It also settles a review the asset is
    /// waiting for, sending `asset.review-completed`; a decision matching the current status then
    /// settles the review and is recorded without changing the decision, and with no review
    /// waiting it fails with `asset/decision-unchanged`. An asset still pending moderation can
    /// only be blocked or purged. Purging needs `confirm_purge` and the `assets:delete`
    /// permission, and permanently deletes the stored content.
    pub async fn decide(&self, options: DecideAsset) -> Result<Asset> {
        let path = format!("/assets/{}/decisions", id(&options.asset_id)?);
        let request = self
            .0
            .prepare_for("assets.decide", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Sends an asset to the project's human review queue, such as when one of your app's users
    /// reports it, with an optional note reviewers see and your `reporter_id` for who reported
    /// it. It doesn't change how the asset is delivered: a reviewer's decision does. Every report
    /// joins the asset's [`history`](crate::models::AssetModeration::history) and sends
    /// `asset.reported`. Returns the review: a new one (HTTP 201, reason `reported`, also sending
    /// `asset.review-requested`), or the one already waiting for the asset (HTTP 200), which the
    /// report joins; [`AssetReviewRequest::last_response`] has the status. An asset with no
    /// decision yet (still uploading or being moderated, or whose processing failed) takes the
    /// report, and its review joins the queue (sending `asset.review-requested` and setting
    /// `pending_review`) once a decision lands. Fails with `asset/not-reviewable`
    /// (`details.reason`: `child-asset` or `content-unavailable`) and `asset/held`. Retried only
    /// with a
    /// [`RequestOptions::idempotency_key`](crate::RequestOptions::idempotency_key).
    pub async fn request_review(&self, options: RequestAssetReview) -> Result<AssetReviewRequest> {
        let path = format!("/assets/{}/review-requests", id(&options.asset_id)?);
        let request = self
            .0
            .prepare_for("assets.requestReview", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Removes the stored content (`DELETE /assets/:assetId/content`), including the content
    /// derived from it in child assets, keeping the asset record, metadata and classification
    /// results. The returned asset's `content.status` is `Removed` with `removal_reason`
    /// `Requested`; the CDN no longer serves it.
    pub async fn remove_content(&self, options: AssetId) -> Result<Asset> {
        let path = format!("/assets/{}/content", id(&options.asset_id)?);
        self.0
            .call(
                self.0
                    .prepare_for("assets.removeContent", Method::DELETE, &path, &[])?,
            )
            .await
    }
    /// Deletes an asset with its child assets (`DELETE /assets/:assetId`). It goes into the
    /// project's trash for `trash_retention_days` (30 by default), where it is neither delivered
    /// nor listed but can be brought back with [`restore`](Self::restore), and is then deleted for
    /// good. An asset in the trash acts as deleted, so deleting it again fails with
    /// `asset/not-found` and changes nothing. [`DeleteAsset::permanent`] deletes the asset for good
    /// at once, from the trash or not, and needs the `assets:trash` permission too; in a project
    /// whose `trash_retention_days` is 0, every deletion is for good. An asset extracted from
    /// another (one with a `parent_id`) fails with `asset/child-not-deletable`: delete its parent
    /// instead. Returns the trashed asset, or `None` once it is deleted for good.
    pub async fn delete(&self, options: DeleteAsset) -> Result<DeleteAssetResult> {
        let path = format!("/assets/{}", id(&options.asset_id)?);
        let mut query = Query::default();
        query.opt("permanent", options.permanent);
        self.0
            .call(
                self.0
                    .prepare_for("assets.delete", Method::DELETE, &path, &query.0)?,
            )
            .await
    }
    /// Restores an asset from the project's trash with its child assets
    /// (`POST /assets/:assetId/restore`): it is delivered and listed again. Needs the
    /// `assets:trash` permission. Fails with `asset/not-trashed` for an asset that isn't in the trash.
    pub async fn restore(&self, options: AssetId) -> Result<Asset> {
        let path = format!("/assets/{}/restore", id(&options.asset_id)?);
        self.0
            .call(
                self.0
                    .prepare_for("assets.restore", Method::POST, &path, &[])?,
            )
            .await
    }
    /// Makes an earlier version of an asset current again (`POST /assets/:assetId/rollback`): it
    /// takes back the `external_id`, and the versions uploaded after it leave the chain as
    /// standalone assets. The current version is returned as it is. A version in the trash is
    /// `asset/not-found`: restore it first. Fails with `asset/version-not-restorable` (its
    /// details' `reason` says why) for an asset that was never a version, had its content removed
    /// or isn't approved for everyone.
    pub async fn rollback(&self, options: AssetId) -> Result<Asset> {
        let path = format!("/assets/{}/rollback", id(&options.asset_id)?);
        self.0
            .call(
                self.0
                    .prepare_for("assets.rollback", Method::POST, &path, &[])?,
            )
            .await
    }
    /// Runs one [`AssetBatchOperation`] on up to 500 assets in one request
    /// (`POST /projects/:projectId/assets/batch`): delete (into the trash, or for good), delete
    /// for good at once, restore, remove content, add or remove `tags`, move to `folder_id`, set
    /// `metadata`, or ask for automatic tagging. Every asset must exist in the project (only
    /// delete-permanently and restore take assets in the trash, which the others treat as not
    /// found) and the key needs `assets:delete` (`assets:trash` to restore, both to delete for
    /// good, or `assets:update` to tag, move, describe or edit metadata) for its folder, and a
    /// deletion or restore can't name an asset extracted from another
    /// (`asset/child-not-deletable`), or nothing is queued. Returns the operation's `batch_id`
    /// once queued; the work runs in the background and records `asset.trashed`, `asset.deleted`,
    /// `asset.restored` or `asset.content-removed` for each asset it deletes, restores or empties,
    /// with a `batch-id` fact naming `batch_id`. Assets under a safety hold are skipped. Not
    /// retried: it carries no `Idempotency-Key`.
    pub async fn batch(&self, options: BatchAssets) -> Result<BatchAssetsResponse> {
        let path = self.0.project_path("assets/batch")?;
        let request = self
            .0
            .prepare_for("assets.batch", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Adds missing person or face detection to a stored image.
    pub async fn classify_features(&self, options: ClassifyFeatures) -> Result<Asset> {
        let path = format!("/assets/{}/classify-features", id(&options.asset_id)?);
        let request = self
            .0
            .prepare_for("assets.classifyFeatures", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Moves an asset to a folder, by its ID or its path ([`MoveAsset::folder`]), or to the project
    /// root.
    pub async fn move_asset(&self, options: MoveAsset) -> Result<Asset> {
        let path = format!("/assets/{}/move", id(&options.asset_id)?);
        // Without a folder the ID is always sent: `null` is the project's root.
        let body = match &options.folder {
            Some(folder) => serde_json::json!({ "folder": folder }),
            None => serde_json::json!({ "folderId": options.folder_id }),
        };
        let request = self
            .0
            .prepare_for("assets.move", Method::POST, &path, &[])?
            .json(&body)?;
        self.0.call(request).await
    }
}

/// The cursor of the page after a page of `items`, or `None` when the iteration ends there.
fn next_cursor<T>(items: &[T], has_more: bool, next_cursor: &Option<String>) -> Option<String> {
    let more = has_more && !items.is_empty();
    next_cursor.clone().filter(|_| more)
}

/// The error for a page that hands back a cursor the iteration already sent, which would
/// otherwise repeat pages forever.
fn repeated_cursor(cursor: &str) -> Error {
    let mut details = serde_json::Map::new();
    details.insert("cursor".into(), cursor.into());
    Error::new(
        ErrorCode::InvalidResponse,
        "The API returned a cursor it had already returned, with more pages to follow",
    )
    .with_details(details)
}

/// Yields the pages `fetch` returns, each with the next page's options; `cursor` reads the
/// cursor options send. A page whose next cursor was already sent fails, and is not yielded.
fn pages<O, P, C, F, Fut>(first: O, cursor: C, fetch: F) -> BoxStream<'static, Result<P>>
where
    O: Send + 'static,
    P: Send + 'static,
    C: Fn(&O) -> Option<String> + Send + Sync + 'static,
    F: Fn(O) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = Result<(P, Option<O>)>> + Send + 'static,
{
    let mut sent = std::collections::HashSet::new();
    if let Some(first) = cursor(&first) {
        sent.insert(first);
    }
    let cursor = Arc::new(cursor);
    futures_util::stream::try_unfold((Some(first), sent), move |(next, mut sent)| {
        let page = next.map(&fetch);
        let cursor = cursor.clone();
        let checked = page.map(|page| async move {
            let (page, next) = page.await?;
            if let Some(next_cursor) = next.as_ref().and_then(|next| cursor(next)) {
                if !sent.insert(next_cursor.clone()) {
                    return Err(repeated_cursor(&next_cursor));
                }
            }
            Ok((page, (next, sent)))
        });
        async move {
            match checked {
                None => Ok(None),
                Some(checked) => checked.await.map(Some),
            }
        }
    })
    .boxed()
}

/// Yields the items of successive pages, as [`pages`] fetches them.
fn paginate<O, C, F, Fut, T>(first: O, cursor: C, fetch: F) -> BoxStream<'static, Result<T>>
where
    O: Send + 'static,
    T: Send + 'static,
    C: Fn(&O) -> Option<String> + Send + Sync + 'static,
    F: Fn(O) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = Result<(Vec<T>, Option<O>)>> + Send + 'static,
{
    pages(first, cursor, fetch)
        .map_ok(|items| futures_util::stream::iter(items.into_iter().map(Ok)))
        .try_flatten()
        .boxed()
}

/// Folder operations. Get it from [`ServerClient::folders`].
#[derive(Debug, Clone, Copy)]
pub struct FoldersClient<'a>(&'a ServerClient);
impl FoldersClient<'_> {
    /// One page of child folders, sorted by name unless `sort` says otherwise. Pass the page's
    /// `next_cursor` as `cursor` for the next page.
    pub async fn list(&self, options: ListFolders) -> Result<FolderPage> {
        let mut query = Query::default();
        query.opt("parentId", options.parent_id.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("sort", options.sort.as_ref());
        query.opt("cursor", options.cursor.as_ref());
        query.opt("search", options.search.as_ref());
        let request = self.0.prepare_for(
            "folders.list",
            Method::GET,
            &self.0.project_path("folders")?,
            &query.0,
        )?;
        self.0.call(request).await
    }
    /// Every child folder of `options.parent_id` (or the project root) from `options.cursor` on,
    /// ending and failing like [`AssetsClient::iterate`].
    pub fn iterate(&self, options: ListFolders) -> BoxStream<'static, Result<Folder>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.folders().list(options.clone()).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListFolders {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Creates a folder.
    pub async fn create(&self, options: CreateFolder) -> Result<Folder> {
        let request = self
            .0
            .prepare_for(
                "folders.create",
                Method::POST,
                &self.0.project_path("folders")?,
                &[],
            )?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Retrieves a folder.
    pub async fn retrieve(&self, options: FolderId) -> Result<Folder> {
        let path = format!("/folders/{}", id(&options.folder_id)?);
        self.0
            .call(
                self.0
                    .prepare_for("folders.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Renames a folder.
    pub async fn update(&self, options: UpdateFolder) -> Result<Folder> {
        let path = format!("/folders/{}", id(&options.folder_id)?);
        let request = self
            .0
            .prepare_for("folders.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Moves a folder under another folder, or to the project root.
    pub async fn move_folder(&self, options: MoveFolder) -> Result<Folder> {
        let path = format!("/folders/{}/move", id(&options.folder_id)?);
        let request = self
            .0
            .prepare_for("folders.move", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Deletes an empty folder.
    pub async fn delete(&self, options: FolderId) -> Result<()> {
        let path = format!("/folders/{}", id(&options.folder_id)?);
        self.0
            .call_empty(
                self.0
                    .prepare_for("folders.delete", Method::DELETE, &path, &[])?,
            )
            .await
    }
}

/// Author operations. Get it from [`ServerClient::authors`].
///
/// Authors are the project's record of each `author_id` its uploads and Discussions name: when
/// CalmLens first and last saw them, their strikes (uploads whose current decision blocks or purges
/// them), a status, and an optional Discussions `profile` (display name, picture and reply-email
/// setting). Refuse new content from `suspended` and `banned` authors in your app.
#[derive(Debug, Clone, Copy)]
pub struct AuthorsClient<'a>(&'a ServerClient);
impl AuthorsClient<'_> {
    fn path(&self, author_id: &str) -> Result<String> {
        self.0.project_path(&format!("authors/{}", id(author_id)?))
    }
    /// One page of the project's authors, most recently seen first unless `sort` says
    /// otherwise. `status` matches the stored status. Pass the
    /// page's `next_cursor` as `cursor` for the next page.
    pub async fn list(&self, options: ListAuthors) -> Result<AuthorPage> {
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("status", options.status.as_ref().map(AuthorStatus::as_str));
        query.opt("sort", options.sort.as_ref());
        query.opt("email", options.email.as_ref());
        let request = self.0.prepare_for(
            "authors.list",
            Method::GET,
            &self.0.project_path("authors")?,
            &query.0,
        )?;
        self.0.call(request).await
    }
    /// Retrieves an author by the `author_id` your uploads name. Fails with `author/not-found`
    /// when no upload has named them.
    pub async fn retrieve(&self, options: AuthorId) -> Result<Author> {
        let path = self.path(&options.author_id)?;
        self.0
            .call(
                self.0
                    .prepare_for("authors.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Watches, suspends, bans or reinstates an author. Their later uploads follow the new
    /// status; uploads already decided don't change. Records an `author.status-changed` event.
    pub async fn update(&self, options: UpdateAuthor) -> Result<Author> {
        let path = self.path(&options.author_id)?;
        let request = self
            .0
            .prepare_for("authors.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Lists the bot and spam signals CalmLens recorded on the author, newest first: posting
    /// faster than a person could, or the same content again and again, with what each did.
    /// Signals never change an upload's decision. Fails with `author/not-found` when no upload
    /// has named them.
    pub async fn list_signals(&self, options: ListAuthorSignals) -> Result<AuthorSignalList> {
        let path = format!("{}/signals", self.path(&options.author_id)?);
        let mut query = Query::default();
        query.opt("pageSize", options.page_size);
        self.0
            .call(
                self.0
                    .prepare_for("authors.listSignals", Method::GET, &path, &query.0)?,
            )
            .await
    }
    /// Deletes the author's record and strikes. Their assets stay; a later upload naming the
    /// author starts a new record. A reader of hosted Comments is erased: their profile,
    /// picture and likes go, and their comments read as deleted. Records an `author.deleted`
    /// event.
    pub async fn delete(&self, options: AuthorId) -> Result<()> {
        let path = self.path(&options.author_id)?;
        self.0
            .call_empty(
                self.0
                    .prepare_for("authors.delete", Method::DELETE, &path, &[])?,
            )
            .await
    }
    /// Everything CalmLens holds about the author: their record and profile, and their posts
    /// (oldest first) and likes, such as for a data access request.
    pub async fn export(&self, options: AuthorId) -> Result<AuthorExport> {
        let path = format!("{}/export", self.path(&options.author_id)?);
        self.0
            .call(
                self.0
                    .prepare_for("authors.export", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Removes an author's profile picture, so readers see their initial. A picture from your
    /// author token comes back only when the token brings a new `avatar_url`. Records an
    /// `author.profile-changed` event.
    pub async fn delete_avatar(&self, options: AuthorId) -> Result<Author> {
        let path = format!("{}/avatar", self.path(&options.author_id)?);
        self.0
            .call(
                self.0
                    .prepare_for("authors.deleteAvatar", Method::DELETE, &path, &[])?,
            )
            .await
    }
    /// Turns an author's reply emails on or off, such as from your site's own notification
    /// settings. Turn them on only with their consent. Only authors with a Discussions
    /// profile support this; another author fails with `author/not-found`. Records an
    /// `author.profile-changed` event when the setting changes.
    pub async fn update_profile(&self, options: UpdateAuthorProfile) -> Result<Author> {
        let path = format!("{}/profile", self.path(&options.author_id)?);
        let request = self
            .0
            .prepare_for("authors.updateProfile", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Signs an author out of Discussions everywhere, such as when they sign out of your site or
    /// their account is suspended: every discussion session they hold ends at once, and they can
    /// sign in again. An author without active sessions leaves nothing to end.
    pub async fn end_sessions(&self, options: AuthorId) -> Result<()> {
        let path = format!("{}/sessions", self.path(&options.author_id)?);
        self.0
            .call_empty(
                self.0
                    .prepare_for("authors.endSessions", Method::DELETE, &path, &[])?,
            )
            .await
    }
}

/// Project settings operations. Get them from [`ServerClient::projects`].
#[derive(Debug, Clone, Copy)]
pub struct ProjectsClient<'a>(&'a ServerClient);
impl ProjectsClient<'_> {
    /// The project's settings, with every default filled in, and the revision to send back with
    /// a change.
    pub async fn retrieve_settings(&self) -> Result<ProjectSettingsResource> {
        let path = self.0.project_path("settings")?;
        self.0
            .call(
                self.0
                    .prepare_for("projects.retrieveSettings", Method::GET, &path, &[])?,
            )
            .await
    }
    /// The project's usage totals and daily counts for the current billing period (`month`) or the
    /// past year (`year`).
    pub async fn retrieve_usage(&self, options: RetrieveProjectUsage) -> Result<ProjectUsage> {
        let path = self.0.project_path("usage")?;
        let mut query = Vec::new();
        if let Some(period) = &options.period {
            query.push(("period".to_owned(), period.as_str().to_owned()));
        }
        self.0
            .call(
                self.0
                    .prepare_for("projects.retrieveUsage", Method::GET, &path, &query)?,
            )
            .await
    }
    /// Replaces the project's settings: settings left out return to their defaults. Unchanged
    /// settings keep their revision. Send the `revision` you read to refuse a change made since.
    pub async fn replace_settings(
        &self,
        options: ReplaceProjectSettings,
    ) -> Result<ProjectSettingsResource> {
        let path = self.0.project_path("settings")?;
        let request = self
            .0
            .prepare_for("projects.replaceSettings", Method::PUT, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Changes some of the project's settings, as a JSON Merge Patch (`PATCH`): settings you
    /// leave [`Patch::Missing`] keep their values, [`Patch::Null`] returns one to its default,
    /// objects such as `human_review` merge member by member and lists are replaced whole. The
    /// patched settings are checked whole, and the response is the same as
    /// [`retrieve_settings`](Self::retrieve_settings)'s. Send the `revision` you read to refuse a
    /// change made since.
    pub async fn update_settings(
        &self,
        options: UpdateProjectSettings,
    ) -> Result<ProjectSettingsResource> {
        let path = self.0.project_path("settings")?;
        let request = self
            .0
            .prepare_for("projects.updateSettings", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
}

/// Discussion import operations. Get them from [`ServerClient::discussions`].
#[derive(Debug, Clone, Copy)]
pub struct DiscussionsClient<'a>(&'a ServerClient);
impl DiscussionsClient<'_> {
    /// Imports up to 1,000 posts from another system, with their threads, replies
    /// and authors, parents before their replies. Posts imported before are skipped, so a
    /// failed import can be sent again, or corrected with `update`.
    pub async fn import(&self, options: ImportDiscussions) -> Result<DiscussionImportResult> {
        let path = self.0.project_path("discussion-imports")?;
        let request = self
            .0
            .prepare_for("discussions.import", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
}

/// Custom domain operations. Get it from [`ServerClient::domains`].
///
/// A custom domain is a hostname of your own, such as `images.example.com`, that serves the
/// project's assets in place of the CalmLens CDN's. Add the returned `verification_record` (TXT)
/// and `dns_record` (CNAME) at your DNS provider; the domain becomes `active` once both are found
/// and its certificate is issued.
#[derive(Debug, Clone, Copy)]
pub struct DomainsClient<'a>(&'a ServerClient);
impl DomainsClient<'_> {
    fn path(domain_id: &str) -> Result<String> {
        Ok(format!("/domains/{}", id(domain_id)?))
    }
    /// One page of the project's custom domains, newest first. Pass
    /// the page's `next_cursor` as `cursor` for the next page.
    pub async fn list(&self, options: ListCustomDomains) -> Result<CustomDomainPage> {
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        let request = self.0.prepare_for(
            "domains.list",
            Method::GET,
            &self.0.project_path("domains")?,
            &query.0,
        )?;
        self.0.call(request).await
    }
    /// Every custom domain of the project from `options.cursor` on, ending and failing like
    /// [`AssetsClient::iterate`].
    pub fn iterate(&self, options: ListCustomDomains) -> BoxStream<'static, Result<CustomDomain>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.domains().list(options.clone()).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListCustomDomains {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Adds a domain of your own to serve the project's assets from. Add the returned
    /// `verification_record` and `dns_record` at your DNS provider. A project has at most 10 custom domains
    /// (`custom-domain/limit-reached`), and a hostname can be added once
    /// (`custom-domain/hostname-taken`).
    pub async fn create(&self, options: CreateCustomDomain) -> Result<CustomDomain> {
        let request = self
            .0
            .prepare_for(
                "domains.create",
                Method::POST,
                &self.0.project_path("domains")?,
                &[],
            )?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Retrieves a custom domain, with its current status.
    pub async fn retrieve(&self, options: CustomDomainId) -> Result<CustomDomain> {
        let path = Self::path(&options.domain_id)?;
        self.0
            .call(
                self.0
                    .prepare_for("domains.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Changes whether a custom domain serves Cloudinary-style paths; fields left
    /// out stay.
    pub async fn update(&self, options: UpdateCustomDomain) -> Result<CustomDomain> {
        let path = Self::path(&options.domain_id)?;
        let request = self
            .0
            .prepare_for("domains.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Stops serving assets from a custom domain and removes its certificate. Links on the
    /// domain stop working; the assets stay.
    pub async fn delete(&self, options: CustomDomainId) -> Result<()> {
        let path = Self::path(&options.domain_id)?;
        self.0
            .call_empty(
                self.0
                    .prepare_for("domains.delete", Method::DELETE, &path, &[])?,
            )
            .await
    }
}

/// Shared page operations. Get it from [`ServerClient::shared_pages`].
///
/// A shared page shows files to people without an account, collects files from them, or both. It
/// shows only content that passed moderation. Send its `url` to people, and delete the page to
/// take it down.
#[derive(Debug, Clone, Copy)]
pub struct SharedPagesClient<'a>(&'a ServerClient);
impl SharedPagesClient<'_> {
    fn path(shared_page_id: &str) -> Result<String> {
        Ok(format!("/shared-pages/{}", id(shared_page_id)?))
    }
    /// One page of the project's shared pages, newest first. Pass the page's `next_cursor` as
    /// `cursor` for the next page.
    pub async fn list(&self, options: ListSharedPages) -> Result<SharedPagePage> {
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("folderId", options.folder_id.as_ref());
        let request = self.0.prepare_for(
            "sharedPages.list",
            Method::GET,
            &self.0.project_path("shared-pages")?,
            &query.0,
        )?;
        self.0.call(request).await
    }
    /// Every shared page of the project from `options.cursor` on, ending and failing like
    /// [`AssetsClient::iterate`].
    pub fn iterate(&self, options: ListSharedPages) -> BoxStream<'static, Result<SharedPage>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.shared_pages().list(options.clone()).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListSharedPages {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Creates a page, open for seven days unless the options say otherwise. A project has at most 1,000 shared pages (`shared-page/limit-reached`).
    pub async fn create(&self, options: CreateSharedPage) -> Result<SharedPage> {
        let request = self
            .0
            .prepare_for(
                "sharedPages.create",
                Method::POST,
                &self.0.project_path("shared-pages")?,
                &[],
            )?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Retrieves a shared page, with its current status.
    pub async fn retrieve(&self, options: SharedPageId) -> Result<SharedPage> {
        let path = Self::path(&options.shared_page_id)?;
        self.0
            .call(
                self.0
                    .prepare_for("sharedPages.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Changes only what the options hold. The page's URL stays the same unless its slug changes.
    pub async fn update(&self, options: UpdateSharedPage) -> Result<SharedPage> {
        let path = Self::path(&options.shared_page_id)?;
        let request = self
            .0
            .prepare_for("sharedPages.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Takes a page down: it and its files no longer open. The assets stay.
    pub async fn delete(&self, options: SharedPageId) -> Result<()> {
        let path = Self::path(&options.shared_page_id)?;
        self.0
            .call_empty(
                self.0
                    .prepare_for("sharedPages.delete", Method::DELETE, &path, &[])?,
            )
            .await
    }
}

/// Discussion thread operations. Get it from [`ServerClient::threads`].
///
/// A project's discussion threads: one per key.
#[derive(Debug, Clone, Copy)]
pub struct ThreadsClient<'a>(&'a ServerClient);
impl ThreadsClient<'_> {
    fn path(thread_id: &str) -> Result<String> {
        Ok(format!("/threads/{}", id(thread_id)?))
    }
    /// One page of a project's threads, newest first. Pass the page's `next_cursor` as `cursor`
    /// for the next page.
    pub async fn list(&self, options: ListThreads) -> Result<DiscussionThreadPage> {
        let path = self.0.project_path("threads")?;
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("status", options.status.as_ref());
        query.opt("namespace", options.namespace.as_ref());
        query.opt("key", options.key.as_ref());
        if let Some(keys) = options.keys.as_ref().filter(|keys| !keys.is_empty()) {
            query.push("keys", keys.join(","));
        }
        query.opt("visibility", options.visibility.as_ref());
        query.opt("memberId", options.member_id.as_ref());
        let request = self
            .0
            .prepare_for("threads.list", Method::GET, &path, &query.0)?;
        self.0.call(request).await
    }
    /// Every thread of a project from `options.cursor` on, ending and failing like
    /// [`AssetsClient::iterate`].
    pub fn iterate(&self, options: ListThreads) -> BoxStream<'static, Result<DiscussionThread>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.threads().list(options.clone()).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListThreads {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Creates a thread: a public one, or a private one only its members can read and post in.
    pub async fn create(&self, options: CreateThread) -> Result<DiscussionThread> {
        let path = self.0.project_path("threads")?;
        let request = self
            .0
            .prepare_for("threads.create", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Retrieves a thread.
    pub async fn retrieve(&self, options: ThreadId) -> Result<DiscussionThread> {
        let path = Self::path(&options.thread_id)?;
        self.0
            .call(
                self.0
                    .prepare_for("threads.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Closes or reopens a thread, changes its pre-moderation, title or URL, or replaces a private
    /// thread's members.
    pub async fn update(&self, options: UpdateThread) -> Result<DiscussionThread> {
        let path = Self::path(&options.thread_id)?;
        let request = self
            .0
            .prepare_for("threads.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Deletes a thread for good, with its posts, their likes and their uploads. Nobody can read it
    /// or post in it once this returns; what it held is deleted in the background soon after.
    pub async fn delete(&self, options: ThreadId) -> Result<()> {
        let path = Self::path(&options.thread_id)?;
        self.0
            .call_empty(
                self.0
                    .prepare_for("threads.delete", Method::DELETE, &path, &[])?,
            )
            .await
    }
}

/// Discussion post operations. Get it from [`ServerClient::posts`].
///
/// A project's discussion posts, in any status, for moderators.
#[derive(Debug, Clone, Copy)]
pub struct PostsClient<'a>(&'a ServerClient);
impl PostsClient<'_> {
    fn path(post_id: &str) -> Result<String> {
        Ok(format!("/posts/{}", id(post_id)?))
    }
    /// One page of a project's posts in any status, newest first. Pass the page's
    /// `next_cursor` as `cursor` for the next page.
    pub async fn list(&self, options: ListPosts) -> Result<DiscussionPostPage> {
        let path = self.0.project_path("posts")?;
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("threadId", options.thread_id.as_ref());
        query.opt("authorId", options.author_id.as_ref());
        query.opt("status", options.status.as_ref());
        let request = self
            .0
            .prepare_for("posts.list", Method::GET, &path, &query.0)?;
        self.0.call(request).await
    }
    /// Every post of a project from `options.cursor` on, ending and failing like
    /// [`AssetsClient::iterate`].
    pub fn iterate(&self, options: ListPosts) -> BoxStream<'static, Result<DiscussionPost>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.posts().list(options.clone()).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListPosts {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Retrieves a post.
    pub async fn retrieve(&self, options: PostId) -> Result<DiscussionPost> {
        let path = Self::path(&options.post_id)?;
        self.0
            .call(
                self.0
                    .prepare_for("posts.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Features a post, or stops featuring it.
    pub async fn update(&self, options: UpdatePost) -> Result<DiscussionPost> {
        let path = Self::path(&options.post_id)?;
        let request = self
            .0
            .prepare_for("posts.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Takes a post down, limits it or brings it back, by recording a reviewer's decision on its
    /// asset as [`AssetsClient::decide`] does. The post's `status` follows the decision.
    pub async fn decide(&self, options: DecidePost) -> Result<DiscussionPost> {
        let path = format!("{}/decisions", Self::path(&options.post_id)?);
        let request = self
            .0
            .prepare_for("posts.decide", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
}

/// Hash list operations. Get it from [`ServerClient::hash_lists`].
///
/// Hash lists hold PDQ hashes of images the project never wants again. Image uploads are
/// compared with every list: `flag` lists record matches, `block` lists also block close ones.
#[derive(Debug, Clone, Copy)]
pub struct HashListsClient<'a>(&'a ServerClient);
impl HashListsClient<'_> {
    /// One page of the project's hash lists, newest first unless `sort` says otherwise. Pass
    /// the page's `next_cursor` as `cursor` for the next page.
    pub async fn list(&self, options: ListHashLists) -> Result<HashListPage> {
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("sort", options.sort.as_ref());
        let request = self.0.prepare_for(
            "hashLists.list",
            Method::GET,
            &self.0.project_path("hash-lists")?,
            &query.0,
        )?;
        self.0.call(request).await
    }
    /// Every hash list from `options.cursor` on, ending and failing like
    /// [`AssetsClient::iterate`].
    pub fn iterate(&self, options: ListHashLists) -> BoxStream<'static, Result<HashList>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.hash_lists().list(options.clone()).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListHashLists {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Retrieves a hash list.
    pub async fn retrieve(&self, options: HashListId) -> Result<HashList> {
        let path = format!("/hash-lists/{}", id(&options.hash_list_id)?);
        self.0
            .call(
                self.0
                    .prepare_for("hashLists.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Creates a hash list.
    pub async fn create(&self, options: CreateHashList) -> Result<HashList> {
        let request = self
            .0
            .prepare_for(
                "hashLists.create",
                Method::POST,
                &self.0.project_path("hash-lists")?,
                &[],
            )?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Renames a hash list or changes what its matches do; the new action applies to later
    /// uploads.
    pub async fn update(&self, options: UpdateHashList) -> Result<HashList> {
        let path = format!("/hash-lists/{}", id(&options.hash_list_id)?);
        let request = self
            .0
            .prepare_for("hashLists.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Deletes a hash list and every entry in it.
    pub async fn delete(&self, options: HashListId) -> Result<()> {
        let path = format!("/hash-lists/{}", id(&options.hash_list_id)?);
        self.0
            .call_empty(
                self.0
                    .prepare_for("hashLists.delete", Method::DELETE, &path, &[])?,
            )
            .await
    }
    /// One page of a hash list's entries, newest first unless `sort` says otherwise.
    pub async fn list_entries(&self, options: ListHashListEntries) -> Result<HashListEntryPage> {
        let path = format!("/hash-lists/{}/entries", id(&options.hash_list_id)?);
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("sort", options.sort.as_ref());
        self.0
            .call(
                self.0
                    .prepare_for("hashLists.listEntries", Method::GET, &path, &query.0)?,
            )
            .await
    }
    /// Every entry of a hash list from `options.cursor` on, ending and failing like
    /// [`AssetsClient::iterate`].
    pub fn iterate_entries(
        &self,
        options: ListHashListEntries,
    ) -> BoxStream<'static, Result<HashListEntry>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.hash_lists().list_entries(options.clone()).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListHashListEntries {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Adds a hash, or an image asset's perceptual hash, to a hash list. A hash the list
    /// already holds returns its existing entry.
    pub async fn add_entry(&self, options: AddHashListEntry) -> Result<HashListEntry> {
        let path = format!("/hash-lists/{}/entries", id(&options.hash_list_id)?);
        let request = self
            .0
            .prepare_for("hashLists.addEntry", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Removes a hash from its hash list.
    pub async fn remove_entry(&self, options: HashListEntryId) -> Result<()> {
        let path = format!(
            "/hash-lists/{}/entries/{}",
            id(&options.hash_list_id)?,
            id(&options.entry_id)?
        );
        self.0
            .call_empty(
                self.0
                    .prepare_for("hashLists.removeEntry", Method::DELETE, &path, &[])?,
            )
            .await
    }
}

/// Moderation policy operations. Get it from [`ServerClient::policies`].
///
/// Policies belong to the API key's organisation and its projects share them. Every change sends
/// the policy's `revision`, so a policy changed since is refused. Through a project's key you can
/// change only policies no other project uses.
#[derive(Debug, Clone, Copy)]
pub struct PoliciesClient<'a>(&'a ServerClient);
impl PoliciesClient<'_> {
    fn path(policy_id: &str, suffix: &str) -> Result<String> {
        Ok(format!("/policies/{}{suffix}", id(policy_id)?))
    }
    /// One page of the organisation's policies, oldest first unless `sort` says otherwise. Pass
    /// the page's `next_cursor` as `cursor` for the next page.
    pub async fn list(&self, options: ListPolicies) -> Result<PolicyPage> {
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("sort", options.sort.as_ref());
        self.0
            .call(
                self.0
                    .prepare_for("policies.list", Method::GET, "/policies", &query.0)?,
            )
            .await
    }
    /// Every policy of the organisation from `options.cursor` on, ending and failing like
    /// [`AssetsClient::iterate`].
    pub fn iterate(&self, options: ListPolicies) -> BoxStream<'static, Result<Policy>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.policies().list(options.clone()).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListPolicies {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Retrieves a policy.
    pub async fn retrieve(&self, options: PolicyId) -> Result<Policy> {
        let path = Self::path(&options.policy_id, "")?;
        self.0
            .call(
                self.0
                    .prepare_for("policies.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Creates a policy from settings, or a copy of a built-in preset. It moderates nothing until
    /// you assign it to a project or name it on an uploader.
    pub async fn create(&self, options: CreatePolicy) -> Result<Policy> {
        let request = self
            .0
            .prepare_for("policies.create", Method::POST, "/policies", &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Changes a policy's name, description or settings; later moderation uses them. `settings`
    /// is a JSON Merge Patch: only the members you set change, a category's settings merge
    /// member by member and its lists are replaced whole; the patched settings are checked whole
    /// and must still define every category. Saving a `live` policy makes it `pinned` at its
    /// preset version, under the same ID.
    pub async fn update(&self, options: UpdatePolicy) -> Result<Policy> {
        let path = Self::path(&options.policy_id, "")?;
        let request = self
            .0
            .prepare_for("policies.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Restores the settings of the preset release a `pinned` or `copy` policy is pinned to,
    /// discarding its edits.
    pub async fn reset(&self, options: ResetPolicy) -> Result<Policy> {
        let path = Self::path(&options.policy_id, "/reset")?;
        let request = self
            .0
            .prepare_for("policies.reset", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Moves a `pinned` or `copy` policy whose settings are unchanged from its preset release to
    /// the latest release of the preset.
    pub async fn upgrade(&self, options: UpgradePolicy) -> Result<Policy> {
        let path = Self::path(&options.policy_id, "/upgrade")?;
        let request = self
            .0
            .prepare_for("policies.upgrade", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Switches automatic updates on (`live`) or off (`pinned`) for the organisation's own
    /// preset policy.
    pub async fn set_automatic_updates(
        &self,
        options: SetPolicyAutomaticUpdates,
    ) -> Result<Policy> {
        let path = Self::path(&options.policy_id, "/automatic-updates")?;
        let request = self
            .0
            .prepare_for("policies.setAutomaticUpdates", Method::PUT, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Deletes a policy that no project or uploader uses.
    pub async fn delete(&self, options: PolicyId) -> Result<()> {
        let path = Self::path(&options.policy_id, "")?;
        self.0
            .call_empty(
                self.0
                    .prepare_for("policies.delete", Method::DELETE, &path, &[])?,
            )
            .await
    }
    /// The policy the project moderates with. Uploads through an uploader that names its
    /// own policy use that one instead.
    pub async fn retrieve_assigned(&self) -> Result<Policy> {
        let path = self.0.project_path("policy")?;
        self.0
            .call(
                self.0
                    .prepare_for("policies.retrieveAssigned", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Chooses the policy the project moderates with.
    pub async fn assign(&self, options: AssignPolicy) -> Result<Policy> {
        let path = self.0.project_path("policy")?;
        let request = self
            .0
            .prepare_for("policies.assign", Method::PUT, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
}

/// The project's uploaders: the rules for uploads from browsers and apps. Get it from
/// [`ServerClient::uploaders`]. Each uploader belongs to a project, and browser uploads through it are
/// accepted only from the project's origins. [`UploadersClient::ensure`] creates or replaces
/// uploaders by key, for deploys that declare them in code; send each uploader's `revision` to
/// refuse a change made since you read it.
#[derive(Debug, Clone, Copy)]
pub struct UploadersClient<'a>(&'a ServerClient);
impl UploadersClient<'_> {
    /// One page of the project's uploaders, oldest first unless `sort` says otherwise. Pass
    /// the page's `next_cursor` as `cursor` for the next page.
    pub async fn list(&self, options: ListUploaders) -> Result<UploaderPage> {
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("sort", options.sort.as_ref());
        let path = self.0.project_path("uploaders")?;
        self.0
            .call(
                self.0
                    .prepare_for("uploaders.list", Method::GET, &path, &query.0)?,
            )
            .await
    }
    /// Every uploader of the project from `options.cursor` on, ending and failing like
    /// [`AssetsClient::iterate`].
    pub fn iterate(&self, options: ListUploaders) -> BoxStream<'static, Result<Uploader>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.uploaders().list(options.clone()).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListUploaders {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Reads one uploader.
    pub async fn retrieve(&self, options: UploaderId) -> Result<Uploader> {
        let path = format!("/uploaders/{}", id(&options.uploader_id)?);
        self.0
            .call(
                self.0
                    .prepare_for("uploaders.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Creates an uploader; its `key` must be unique in the project.
    pub async fn create(&self, options: CreateUploader) -> Result<Uploader> {
        let path = self.0.project_path("uploaders")?;
        let request = self
            .0
            .prepare_for("uploaders.create", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Updates an uploader's fields. Pass the `revision` you read to refuse concurrent edits.
    pub async fn update(&self, options: UpdateUploader) -> Result<Uploader> {
        let path = format!("/uploaders/{}", id(&options.uploader_id)?);
        let request = self
            .0
            .prepare_for("uploaders.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Creates each uploader, or replaces it with the definition sent, by key. Fields left out
    /// take their defaults. An unchanged uploader is returned as it is, with the same revision, so
    /// deploys can send their uploaders every time. Every uploader is checked before any is saved.
    pub async fn ensure(&self, options: EnsureUploaders) -> Result<EnsureUploadersResponse> {
        let path = self.0.project_path("uploaders")?;
        let request = self
            .0
            .prepare_for("uploaders.ensure", Method::PUT, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Deletes an uploader. Browsers can no longer upload through it; assets already
    /// uploaded stay.
    pub async fn delete(&self, options: UploaderId) -> Result<()> {
        let path = format!("/uploaders/{}", id(&options.uploader_id)?);
        self.0
            .call_empty(
                self.0
                    .prepare_for("uploaders.delete", Method::DELETE, &path, &[])?,
            )
            .await
    }
}

/// The project's metadata fields, which share the project settings' `revision`. Get it from
/// [`ServerClient::metadata_fields`].
#[derive(Debug, Clone, Copy)]
pub struct MetadataFieldsClient<'a>(&'a ServerClient);
impl MetadataFieldsClient<'_> {
    /// The project's metadata fields in display order, and the revision to send back with a
    /// change.
    pub async fn list(&self) -> Result<MetadataFieldsResource> {
        let path = self.0.project_path("metadata-fields")?;
        self.0
            .call(
                self.0
                    .prepare_for("metadataFields.list", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Reads one metadata field.
    pub async fn retrieve(&self, options: MetadataFieldId) -> Result<MetadataField> {
        let path = self
            .0
            .project_path(&format!("metadata-fields/{}", id(&options.field_id)?))?;
        self.0
            .call(
                self.0
                    .prepare_for("metadataFields.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Creates a metadata field. Pass the `revision` you read to refuse concurrent edits.
    pub async fn create(&self, options: CreateMetadataField) -> Result<MetadataField> {
        let path = self.0.project_path("metadata-fields")?;
        let request = self
            .0
            .prepare_for("metadataFields.create", Method::POST, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Updates a metadata field. Pass the `revision` you read to refuse concurrent edits.
    pub async fn update(&self, options: UpdateMetadataField) -> Result<MetadataField> {
        let path = self
            .0
            .project_path(&format!("metadata-fields/{}", id(&options.field_id)?))?;
        let request = self
            .0
            .prepare_for("metadataFields.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Creates each field, or replaces it with the definition sent, by ID. Other fields are kept,
    /// and new ones are added at the end. Unchanged fields keep their revision.
    pub async fn ensure(&self, options: EnsureMetadataFields) -> Result<MetadataFieldsResource> {
        let path = self.0.project_path("metadata-fields")?;
        let request = self
            .0
            .prepare_for("metadataFields.ensure", Method::PUT, &path, &[])?
            .json(&options)?;
        self.0.call(request).await
    }
    /// Deletes a metadata field definition. Assets keep the metadata values they hold.
    pub async fn delete(&self, options: DeleteMetadataField) -> Result<()> {
        let path = self
            .0
            .project_path(&format!("metadata-fields/{}", id(&options.field_id)?))?;
        let mut query = Query::default();
        query.opt("revision", options.revision);
        self.0
            .call_empty(self.0.prepare_for(
                "metadataFields.delete",
                Method::DELETE,
                &path,
                &query.0,
            )?)
            .await
    }
}

/// The project's lenses: named image transforms the CDN applies at `/@<identifier>`. Get it from
/// [`ServerClient::lenses`]. The CDN serves files made with each lens's current definition;
/// [`LensesClient::ensure`] creates or changes lenses by identifier, for applications that declare
/// theirs in code.
#[derive(Debug, Clone, Copy)]
pub struct LensesClient<'a>(&'a ServerClient);
impl LensesClient<'_> {
    fn path(lens_id: &str) -> Result<String> {
        Ok(format!("/lenses/{}", id(lens_id)?))
    }
    /// Drops the lenses [`ensure`](Self::ensure) cached that `changed` matches: a lens changed
    /// here no longer has the definition cached for it.
    fn forget(&self, changed: impl Fn(&Lens) -> bool) {
        let mut cache = self
            .0
            .inner
            .lenses
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        cache.retain(|_, cached| !changed(cached));
    }
    /// Creates each named lens, or changes it to the definition sent, by identifier, and returns
    /// them in request order. An unchanged lens is returned as it is, so applications can send
    /// their lenses every time they start. Definitions this client has already ensured are
    /// answered from its cache without a request, and concurrent calls wait for each other, so one
    /// definition is sent once. More than [`ENSURE_LENSES_MAX_PER_REQUEST`] new definitions are
    /// sent in consecutive requests, in order; with [`RequestOptions::idempotency_key`], request
    /// `n` of those carries `<key>:chunk-<n>`. A response that does not return each definition's
    /// lens at its position fails with `sdk/invalid-response`.
    pub async fn ensure(&self, options: EnsureLenses) -> Result<Vec<Lens>> {
        self.0.for_call()?.ensure_lenses_in_call(options).await
    }
    /// One page of the project's lenses, newest first unless `sort` says otherwise. The
    /// built-in lenses are always available and aren't listed.
    pub async fn list(&self, options: ListLenses) -> Result<LensPage> {
        let mut query = Query::default();
        query.opt("cursor", options.cursor.as_ref());
        query.opt("pageSize", options.page_size);
        query.opt("sort", options.sort.as_ref());
        let request = self.0.prepare_for(
            "lenses.list",
            Method::GET,
            &self.0.project_path("lenses")?,
            &query.0,
        )?;
        self.0.call(request).await
    }
    /// Every lens of the project from `options.cursor` on, ending and failing like
    /// [`AssetsClient::iterate`].
    pub fn iterate(&self, options: ListLenses) -> BoxStream<'static, Result<Lens>> {
        let client = self.0.clone();
        paginate(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.lenses().list(options.clone()).await?;
                    let next =
                        next_cursor(&page.items, page.has_more, &page.next_cursor).map(|cursor| {
                            ListLenses {
                                cursor: Some(cursor),
                                ..options
                            }
                        });
                    Ok((page.items, next))
                }
            },
        )
    }
    /// Creates a lens; its identifier must be new to the project (`lens/identifier-taken`).
    pub async fn create(&self, options: LensDefinition) -> Result<Lens> {
        id(&options.identifier)?;
        let request = self
            .0
            .prepare_for(
                "lenses.create",
                Method::POST,
                &self.0.project_path("lenses")?,
                &[],
            )?
            .json(&options)?;
        let lens: Lens = self.0.call(request).await?;
        self.forget(|cached| cached.identifier == lens.identifier);
        Ok(lens)
    }
    /// Retrieves one of the project's lenses by ID.
    pub async fn retrieve(&self, options: LensId) -> Result<Lens> {
        let path = Self::path(&options.lens_id)?;
        self.0
            .call(
                self.0
                    .prepare_for("lenses.retrieve", Method::GET, &path, &[])?,
            )
            .await
    }
    /// Changes a lens's name, description, type, transform or whether the CDN serves it. The CDN
    /// serves the new transform from then on.
    pub async fn update(&self, options: UpdateLens) -> Result<Lens> {
        let path = Self::path(&options.lens_id)?;
        let request = self
            .0
            .prepare_for("lenses.update", Method::PATCH, &path, &[])?
            .json(&options)?;
        let lens: Lens = self.0.call(request).await?;
        self.forget(|cached| !cached.id.is_empty() && cached.id == lens.id);
        Ok(lens)
    }
    /// Deletes a lens. URLs that select it stop being served; files the CDN already delivered may
    /// stay in caches until they expire.
    pub async fn delete(&self, options: LensId) -> Result<()> {
        let path = Self::path(&options.lens_id)?;
        self.0
            .call_empty(
                self.0
                    .prepare_for("lenses.delete", Method::DELETE, &path, &[])?,
            )
            .await?;
        self.forget(|cached| cached.id == options.lens_id);
        Ok(())
    }
}

/// The events feed. Get it from [`ServerClient::events`].
#[derive(Debug, Clone, Copy)]
pub struct EventsClient<'a>(&'a ServerClient);
impl EventsClient<'_> {
    /// One page of events after `options.cursor`, oldest first. Without `cursor` the page is
    /// empty and its `next_cursor` marks now, unless `since` starts the feed at an earlier time
    /// (`0` reads every event still kept, 90 days); send one of `cursor` and `since`. `types` and `asset_id` narrow the feed to some event
    /// types or one asset's events; a cursor belongs to the filters it was issued with, so pass
    /// the same ones with each `cursor`.
    pub async fn list(&self, options: ListEvents) -> Result<EventsPage> {
        self.0.events_page(&options).await
    }
    /// Pages of events from `options.cursor`, following each page's `next_cursor` until a page
    /// has `has_more: false`. Store the last page's `next_cursor` and continue from it later. A page
    /// with more to follow that hands back a cursor already sent fails with
    /// `sdk/invalid-response` (`details.cursor`) and is not yielded.
    /// Yields every event from `options.cursor` on, fetching each page as its first event is
    /// read, until a page has `has_more: false`; see [`pages`](Self::pages) to read the pages and
    /// their cursors.
    pub fn iterate(&self, options: ListEvents) -> BoxStream<'static, Result<Event>> {
        self.pages(options)
            .map_ok(|page| futures_util::stream::iter(page.items.into_iter().map(Ok)))
            .try_flatten()
            .boxed()
    }
    /// Yields each page of the events feed from `options.cursor` on.
    pub fn pages(&self, options: ListEvents) -> BoxStream<'static, Result<EventsPage>> {
        let client = self.0.clone();
        pages(
            options,
            |options| options.cursor.clone(),
            move |options| {
                let client = client.clone();
                async move {
                    let page = client.events_page(&options).await?;
                    // The cursor continues from `since`, and the API takes only one of them.
                    let next = page.has_more.then(|| ListEvents {
                        cursor: Some(page.next_cursor.clone()),
                        since: None,
                        ..options
                    });
                    Ok((page, next))
                }
            },
        )
    }
    /// Retrieves the asset `event` is about, as it is now, such as an event from
    /// [`list`](Self::list) or a parsed webhook delivery; events carry only the asset's ID, in
    /// their [`resource`](Event::resource). Returns `None`, sending no request, for an event that
    /// isn't about an asset (its resource is of another kind, or it has none), and fails with
    /// `asset/not-found` once the asset is deleted. The asset's [`sequence`](Asset::sequence)
    /// orders it against events: an event with a higher `resource.sequence` happened after this
    /// state, one with an equal or lower one is reflected in it.
    pub async fn retrieve_asset(&self, event: &impl ResourceEvent) -> Result<Option<Asset>> {
        match event.event_resource() {
            Some(resource) if resource.kind == EventResourceKind::Asset => self
                .0
                .assets()
                .retrieve(RetrieveAsset::new(resource.id.clone()))
                .await
                .map(Some),
            _ => Ok(None),
        }
    }
}

/// Signs scoped client tokens (`clct_…`) for browsers and apps without sharing an API key.
/// Get it from [`ServerClient::client_tokens`]. Signing happens locally with the API key; no
/// request is made.
#[derive(Debug, Clone, Copy)]
pub struct ClientTokensClient<'a>(&'a ServerClient);
impl ClientTokensClient<'_> {
    /// Signs a `clct_…` client token locally with the client's API key and project ID.
    pub fn sign(&self, options: SignClientToken) -> Result<SignedClientToken> {
        let api_key = String::from_utf8_lossy(self.0.inner.config.api_key.as_bytes()).into_owned();
        let now = self.0.inner.transport.epoch_millis();
        sign_client_token(&api_key, self.0.project_id(), options, now, &uuid())
    }
}

/// Signs an asset URL for `api_key` at `now` (epoch milliseconds): the URL of the CDN base,
/// the project and the grant, then the resource and any lens, transform and viewer claims.
pub(crate) fn sign_asset_url(
    api_key: &str,
    client_project_id: &str,
    cdn_base_url: &str,
    options: SignAssetUrlOptions,
    now: u64,
) -> Result<SignedAssetUrl> {
    use crate::asset_grant::{
        sign, signed_transform_selector, transform_hash, GrantAsset, GrantClaims, GrantScope,
    };

    let expires_in = options.expires_in.unwrap_or(DEFAULT_SIGNED_URL_EXPIRES_IN);
    if expires_in < 1 {
        return Err(invalid_argument(
            "expires_in must be a whole number of seconds, at least 1",
        ));
    }
    asset_segment(options.asset_id.as_deref(), options.external_id.as_deref())?;
    let asset = match (options.asset_id, options.external_id) {
        (Some(asset_id), _) => GrantAsset::Id(asset_id),
        (_, external_id) => GrantAsset::ExternalId(external_id.unwrap_or_default()),
    };
    let normalized_lens = options.lens.as_deref().map(normalize_lens).transpose()?;
    let location = AssetLocation {
        resource: options.resource.as_ref(),
        lens: normalized_lens,
        transform: options.transform.as_ref(),
        viewer_claims: options.viewer_claims.as_ref(),
    };
    let resource = location.resource();
    if location.lens.is_some()
        && resource != CdnResource::Rendered.as_str()
        && resource != CdnResource::Preview.as_str()
        && resource != "hls"
        && resource != "dash"
    {
        return Err(invalid_argument(
            "A URL signed for a lens serves only its rendered or preview file, or its stream",
        ));
    }
    let resource_path = location.append("")?;
    let path_without_query = resource_path.split('?').next().unwrap_or("");
    let res_path = location.resource_path()?;
    let selector = path_without_query
        .strip_prefix(&format!("/{res_path}"))
        .and_then(|after| after.strip_prefix('/'))
        .unwrap_or("");
    let has_transform = location.transform.is_some_and(|value| !value.is_empty());
    let scope = match location.lens {
        Some(lens) => GrantScope::Lens(lens.to_owned()),
        None if resource == CdnResource::Original.as_str() => GrantScope::Original,
        None if has_transform
            && !selector.is_empty()
            && !signed_transform_selector(selector).is_empty() =>
        {
            GrantScope::Transform(transform_hash(resource, selector))
        }
        None => GrantScope::All,
    };
    let project_id = options.project_id.as_deref().unwrap_or(client_project_id);
    let project = id(project_id)?;
    // Like the CDN's grants, the expiry is whole seconds, rounded up.
    let expires_at = now
        .saturating_add(expires_in.saturating_mul(1000))
        .div_ceil(1000)
        .saturating_mul(1000);
    let token = sign(
        &GrantClaims {
            project_id: project_id.to_owned(),
            asset,
            scope,
            expires_at,
        },
        api_key,
    );
    let url = format!("{cdn_base_url}/assets/{project}/{token}{resource_path}");
    Ok(SignedAssetUrl {
        url: if location.transform.is_some() {
            crate::asset_grant::sign_transformed_url(&url, &project, project_id, api_key)
        } else {
            url
        },
        expires_at,
    })
}

/// The longest lifetime a client token signs for, in seconds; longer ones are refused.
const MAX_CLIENT_TOKEN_SECONDS: u32 = 60 * 60;
/// The longest `read.accept` a client token takes, in UTF-16 code units.
const CLIENT_TOKEN_ACCEPT_MAX_LENGTH: usize = 500;
/// The most file types `read.accept` takes.
const CLIENT_TOKEN_ACCEPT_MAX_TYPES: usize = 20;
/// The longest user ID a client token's author capability takes, in UTF-16 code units.
const CLIENT_TOKEN_AUTHOR_ID_MAX_LENGTH: usize = 256;
/// The longest email address a client token's author capability takes, in UTF-16 code units.
const CLIENT_TOKEN_EMAIL_MAX_LENGTH: usize = 320;

fn is_client_token_accept(accept: &str) -> bool {
    if accept.encode_utf16().count() > CLIENT_TOKEN_ACCEPT_MAX_LENGTH {
        return false;
    }
    let types = split_file_types(accept);
    !types.is_empty()
        && types.len() <= CLIENT_TOKEN_ACCEPT_MAX_TYPES
        && types.iter().all(|file_type| is_file_type(file_type))
}

/// Whether `text` is one `@` with text either side, no whitespace and at most 320 UTF-16 code units.
fn is_email_address(text: &str) -> bool {
    let Some((local, domain)) = text.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !domain.is_empty()
        && !domain.contains('@')
        && text.encode_utf16().count() <= CLIENT_TOKEN_EMAIL_MAX_LENGTH
        && !text.chars().any(char::is_whitespace)
}

/// Refuses what the API wouldn't take from a token that fixes its asset or limits its file.
fn check_token_asset(upload: &ClientTokenUpload) -> Result<()> {
    let is_text = |text: &str, longest: usize| {
        !text.trim().is_empty() && text.encode_utf16().count() <= longest
    };
    let problem = if upload
        .name
        .as_deref()
        .is_some_and(|name| !is_text(name, 1024))
    {
        "upload.name must be a string of 1 to 1024 characters"
    } else if upload.max_size_in_bytes == Some(0) {
        "upload.max_size_in_bytes must be at least 1"
    } else if upload
        .allowed_content_types
        .as_ref()
        .is_some_and(|types| !is_client_token_accept(&types.join(",")))
    {
        "upload.allowed_content_types must be 1 to 20 file types such as image, video/mp4 or .pdf"
    } else if upload.metadata.as_ref().is_some_and(|metadata| {
        metadata.len() > 100
            || metadata.keys().any(|key| key.trim().is_empty())
            || serde_json::to_vec(metadata).map_or(true, |json| json.len() > 8192)
    }) {
        "upload.metadata must have at most 100 named fields and 8192 bytes as JSON"
    } else if upload
        .tags
        .as_ref()
        .is_some_and(|tags| tags.len() > 100 || tags.iter().any(|tag| !is_text(tag, 256)))
    {
        "upload.tags must be at most 100 tags of 1 to 256 characters"
    } else if upload
        .policy_id
        .as_deref()
        .is_some_and(|policy_id| !is_text(policy_id, 64))
    {
        "upload.policy_id must be a string of 1 to 64 characters"
    } else {
        return Ok(());
    };
    Err(invalid_argument(problem))
}

/// Signs a client token for `api_key` and `project_id` at `now` (epoch milliseconds) with `nonce`.
pub(crate) fn sign_client_token(
    api_key: &str,
    project_id: &str,
    options: SignClientToken,
    now: u64,
    nonce: &str,
) -> Result<SignedClientToken> {
    use base64::Engine;
    use hmac::{Hmac, Mac};
    use sha2::{Digest, Sha256};

    if project_id.is_empty() {
        return Err(invalid_argument("project_id is required"));
    }
    let ttl = options.expires_in.unwrap_or(DEFAULT_CLIENT_TOKEN_SECONDS);
    if !(1..=MAX_CLIENT_TOKEN_SECONDS).contains(&ttl) {
        return Err(invalid_argument(
            "expires_in must be a whole number of seconds, 1 to 3600",
        ));
    }
    if options.read.is_none() && options.upload.is_none() && options.author.is_none() {
        return Err(invalid_argument(
            "Pass at least one capability: read, upload, or author",
        ));
    }

    if options.read.is_none() && (options.update == Some(true) || options.delete == Some(true)) {
        return Err(invalid_argument(
            "update and delete need read, which sets the files they reach",
        ));
    }
    if let Some(read) = &options.read {
        if let Some(folder_id) = &read.folder_id {
            id(folder_id)?;
        }
        if let Some(accept) = &read.accept {
            if !is_client_token_accept(accept) {
                return Err(invalid_argument(
                    "read.accept must be comma-separated file types such as image, video/mp4 or .pdf",
                ));
            }
        }
    }
    let generated_nonce;
    let upload_nonce = if let Some(upload) = &options.upload {
        id(&upload.uploader_id).map_err(|_| invalid_argument("Uploader ID is required"))?;
        if upload.external_id.as_deref() == Some("") {
            return Err(invalid_argument(
                "upload.external_id must be a non-empty string",
            ));
        }
        if upload.parent_id.as_deref() == Some("") {
            return Err(invalid_argument(
                "upload.parent_id must be a non-empty string",
            ));
        }
        check_token_asset(upload)?;
        if upload.single_use == Some(false) {
            None
        } else if nonce.is_empty() {
            generated_nonce = uuid();
            Some(generated_nonce.as_str())
        } else {
            Some(nonce)
        }
    } else {
        None
    };
    if let Some(author) = &options.author {
        let id_length = author.id.encode_utf16().count();
        if id_length == 0 || id_length > CLIENT_TOKEN_AUTHOR_ID_MAX_LENGTH {
            return Err(invalid_argument(
                "author.id must be a string of 1 to 256 characters",
            ));
        }
        let email = author.email.as_deref().filter(|email| !email.is_empty());
        if email.is_some_and(|email| !is_email_address(email)) {
            return Err(invalid_argument("author.email must be an email address"));
        }
        if let Some(ClientTokenAuthorVerified::Threads(threads)) = &author.verified {
            if threads.is_empty() || threads.len() > 50 || threads.iter().any(|key| key.is_empty())
            {
                return Err(invalid_argument(
                    "author.verified must be a boolean or an array of 1 to 50 non-empty thread keys",
                ));
            }
        }
    }

    let prefix_length = if api_key.starts_with("clsk_") { 13 } else { 8 };
    let prefix: String = api_key.chars().take(prefix_length).collect();
    let expires_at = now + u64::from(ttl) * 1000;

    // Field order and escaping as JavaScript's JSON.stringify writes them, which serde_json
    // matches: no whitespace, raw UTF-8, and only quotes, backslashes and control characters
    // escaped.
    #[derive(Serialize)]
    struct ReadClaims<'a> {
        #[serde(skip_serializing_if = "Option::is_none")]
        f: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        t: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        s: Option<bool>,
    }
    #[derive(Serialize)]
    struct UploadClaims<'a> {
        u: &'a str,
        #[serde(skip_serializing_if = "Option::is_none")]
        n: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        x: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        p: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        l: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        v: Option<&'a Visibility>,
        #[serde(skip_serializing_if = "Option::is_none")]
        o: Option<&'a ProcessingOptions>,
        #[serde(skip_serializing_if = "Option::is_none")]
        s: Option<u64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        c: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        m: Option<&'a serde_json::Map<String, serde_json::Value>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        g: Option<&'a [String]>,
        #[serde(skip_serializing_if = "Option::is_none")]
        y: Option<&'a str>,
    }
    #[derive(Serialize)]
    struct AuthorClaims<'a> {
        u: &'a str,
        #[serde(skip_serializing_if = "Option::is_none")]
        n: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        a: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        m: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        g: Option<bool>,
        #[serde(skip_serializing_if = "Option::is_none")]
        v: Option<&'a ClientTokenAuthorVerified>,
    }
    #[derive(Serialize)]
    struct Claims<'a> {
        v: u8,
        p: &'a str,
        k: &'a str,
        e: u64,
        #[serde(skip_serializing_if = "Option::is_none")]
        r: Option<ReadClaims<'a>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        u: Option<UploadClaims<'a>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        a: Option<AuthorClaims<'a>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        h: Option<bool>,
        #[serde(skip_serializing_if = "Option::is_none")]
        w: Option<bool>,
        #[serde(skip_serializing_if = "Option::is_none")]
        d: Option<bool>,
    }

    let claims = Claims {
        v: 1,
        p: project_id,
        k: &prefix,
        e: expires_at,
        r: options.read.as_ref().map(|read| ReadClaims {
            f: read.folder_id.as_deref(),
            t: read.accept.as_deref(),
            s: read.include_unavailable.filter(|include| *include),
        }),
        u: options.upload.as_ref().map(|upload| UploadClaims {
            u: &upload.uploader_id,
            n: upload_nonce,
            x: upload.external_id.as_deref(),
            p: upload.parent_id.as_deref(),
            l: upload.name.as_deref(),
            v: upload.visibility.as_ref(),
            o: upload.processing_options.as_ref(),
            s: upload.max_size_in_bytes,
            c: upload
                .allowed_content_types
                .as_ref()
                .map(|types| types.join(",")),
            m: upload.metadata.as_ref(),
            g: upload.tags.as_deref(),
            y: upload.policy_id.as_deref(),
        }),
        a: options.author.as_ref().map(|author| AuthorClaims {
            u: &author.id,
            n: author.name.as_deref(),
            a: author.avatar_url.as_deref().filter(|url| !url.is_empty()),
            m: author.email.as_deref().filter(|email| !email.is_empty()),
            g: author.age_confirmed.filter(|confirmed| *confirmed),
            v: author.verified.as_ref(),
        }),
        h: options.skip_human_check.filter(|skip| *skip),
        w: options.update.filter(|allowed| *allowed),
        d: options.delete.filter(|allowed| *allowed),
    };
    let body = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(serde_json::to_vec(&claims).map_err(|e| invalid_argument(e.to_string()))?);
    let secret: String = Sha256::digest(api_key.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes())
        .map_err(|e| invalid_argument(e.to_string()))?;
    mac.update(format!("calmlens-client-token:v1:{body}").as_bytes());
    let signature: String = mac
        .finalize()
        .into_bytes()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    Ok(SignedClientToken {
        token: format!("clct_{body}.{signature}"),
        expires_at,
    })
}

/// Text moderation. Get it from [`ServerClient::text`].
#[derive(Debug, Clone, Copy)]
pub struct TextClient<'a>(&'a ServerClient);
impl TextClient<'_> {
    /// Moderates text as a `text/plain` asset named `name`, else its `external_id`, else
    /// `text`.
    pub async fn classify(&self, options: ClassifyText) -> Result<Asset> {
        let name = options
            .name
            .or_else(|| options.external_id.clone().filter(|id| !id.is_empty()))
            .unwrap_or_else(|| "text".into());
        let options = SubmitAsset {
            name,
            content: Some(Content::text(options.text)),
            alt_text: options.alt_text,
            visibility: options.visibility,
            processing_options: options.processing_options,
            metadata: options.metadata,
            tags: options.tags,
            author_id: options.author_id,
            context: options.context,
            external_id: options.external_id,
            overwrite: options.overwrite,
            return_existing: options.return_existing,
            parent_id: options.parent_id,
            external_url: options.external_url,
            folder_id: options.folder_id,
            folder: options.folder,
            uploader_id: options.uploader_id,
            policy_id: options.policy_id,
            idempotency_key: options.idempotency_key,
            ..SubmitAsset::blank()
        };
        self.0
            .for_call()?
            .submit(options, true, "text.classify")
            .await
    }
}

/// The resources beneath an asset URL, in the order messages list them, with the path each is
/// served at. The adaptive stream is its HLS master playlist; its media playlists and segments
/// are the other files beneath `hls/`.
/// The asset URL of `url`, without its query: an asset URL (`…/assets/{projectId}/{asset}`) as
/// it is, and a resource URL beneath one, such as a URL signed for the original, cut back to the
/// asset URL its resources are paths beneath.
fn asset_url_of(url: &str) -> String {
    let path = url
        .split('?')
        .next()
        .unwrap_or_default()
        .trim_end_matches('/');
    let parts: Vec<&str> = path.split('/').collect();
    match parts.iter().rposition(|part| *part == "assets") {
        Some(assets) if assets >= 3 && parts.len() > assets + 3 => parts[..assets + 3].join("/"),
        _ => path.to_owned(),
    }
}

const CDN_RESOURCE_PATHS: [(&str, &str); 9] = [
    ("original", "original"),
    ("rendered", "rendered"),
    ("preview", "preview"),
    ("placeholder", "placeholder"),
    ("hls", "hls/index.m3u8"),
    ("dash", "dash/manifest.mpd"),
    ("captions", "captions.vtt"),
    ("embed", "embed"),
    ("info", "info"),
];

/// The asset segment that names an asset by its external ID starts with this.
const EXTERNAL_ID_SEGMENT_PREFIX: &str = "ext:";

/// The asset segment of an asset URL: the path-encoded asset ID, or `ext:` and the URL-encoded
/// external ID. Exactly one of them must be given.
fn asset_segment(asset_id: Option<&str>, external_id: Option<&str>) -> Result<String> {
    match (asset_id, external_id) {
        (Some(asset_id), None) => id(asset_id),
        (None, Some("")) => Err(invalid_argument("External ID is required")),
        (None, Some(external_id)) => Ok(format!(
            "{EXTERNAL_ID_SEGMENT_PREFIX}{}",
            percent_encode(external_id, b"-_.!~*'()")
        )),
        _ => Err(invalid_argument("Pass either asset_id or external_id")),
    }
}

/// The `?viewerClaims=` query of a URL with these claims, or an empty string for the defaults:
/// no region and an unconfirmed age are left out, so default URLs stay cacheable.
fn viewer_claims_query(claims: Option<&ViewerClaims>) -> Result<String> {
    let Some(claims) = claims else {
        return Ok(String::new());
    };
    let mut sent = Vec::new();
    if let Some(region) = &claims.region {
        // Which regions are valid is the CDN's to decide; the region is sent as a JSON string.
        let region = serde_json::to_string(region)
            .map_err(|cause| invalid_argument(cause.to_string()).with_source(cause))?;
        sent.push(format!("\"region\":{region}"));
    }
    if claims.age_confirmed == Some(true) {
        sent.push("\"ageConfirmed\":true".to_owned());
    }
    if sent.is_empty() {
        return Ok(String::new());
    }
    let json = format!("{{{}}}", sent.join(","));
    Ok(format!("?viewerClaims={}", percent_encode(&json, b"-._~")))
}

/// What follows an asset URL: a resource, its selector and the viewer claims.
struct AssetLocation<'a> {
    resource: Option<&'a CdnResource>,
    lens: Option<&'a str>,
    transform: Option<&'a CdnTransform>,
    viewer_claims: Option<&'a ViewerClaims>,
}
impl AssetLocation<'_> {
    /// The resource, [`CdnResource::Rendered`] unless one is given.
    fn resource(&self) -> &str {
        self.resource.map_or("rendered", CdnResource::as_str)
    }
    /// The path the resource is served at beneath the asset URL. A resource this version doesn't
    /// know is passed through as one encoded path segment, for the CDN to judge.
    fn resource_path(&self) -> Result<String> {
        let resource = self.resource();
        match CDN_RESOURCE_PATHS
            .iter()
            .find(|(name, _)| *name == resource)
        {
            Some((_, path)) => Ok((*path).to_owned()),
            None if resource.is_empty() => Err(invalid_argument("Resource is required")),
            None => {
                id(resource).map_err(|_| invalid_argument("Resource cannot be \".\" or \"..\""))
            }
        }
    }
    /// The asset URL (public or signed) with the location appended: the resource (`rendered`
    /// unless one is given), its selector and the viewer claims.
    fn append(&self, asset_url: &str) -> Result<String> {
        let mut path = self.resource_path()?;
        let mut selector = Vec::new();
        if let Some(lens) = self.lens {
            let lens = format!("@{}", id(normalize_lens(lens)?)?);
            if matches!(self.resource(), "hls" | "dash") {
                // A lens's stream has files of its own, so its name comes before the playlist or
                // manifest.
                path = path.replacen('/', &format!("/{lens}/"), 1);
            } else {
                selector.push(lens);
            }
        }
        let mut url = format!("{asset_url}/{path}");
        if let Some(value) = self.transform.filter(|value| !value.is_empty()) {
            selector.push(match value {
                CdnTransform::Selector(_) => encode_selector(&value.selector()?),
                // Already path-safe: unreserved characters, percent escapes, `=`, `,` and `.`.
                CdnTransform::Options(_) => value.selector()?,
            });
        }
        if !selector.is_empty() {
            url.push('/');
            url.push_str(&selector.join(","));
        }
        url.push_str(&viewer_claims_query(self.viewer_claims)?);
        Ok(url)
    }
}

/// CDN URLs, signed asset URLs, display info and downloads. Get it from [`ServerClient::cdn`].
///
/// Every asset has one URL, `{cdn_base_url}/assets/{projectId}/{asset}`, and each resource
/// ([`CdnResource`]) is a path beneath it. The asset segment is the asset ID, or `ext:` and the
/// URL-encoded external ID, for a public asset, or a signed grant for a private one: use
/// [`sign_asset_url`](Self::sign_asset_url) if the asset is private and
/// [`get_asset_url`](Self::get_asset_url) otherwise, and add viewer claims to either.
#[derive(Debug, Clone, Copy)]
pub struct CdnClient<'a>(&'a ServerClient);
impl CdnClient<'_> {
    /// The path-encoded project, the client's when `project_id` is `None`.
    fn project_segment(&self, project_id: Option<&str>) -> Result<String> {
        id(project_id.unwrap_or(&self.0.inner.config.project_id))
    }
    /// Builds an asset's CDN URL without sending a request: the URL of [`CdnRequest::resource`]
    /// ([`CdnResource::Rendered`] unless one is set) beneath the asset URL, with its lens or
    /// transform and the viewer claims, ready to fetch. Use it for public assets; private ones need
    /// [`sign_asset_url`](Self::sign_asset_url). `Rendered` and `Preview` take a lens or
    /// transform (the CDN refuses them on rendered audio with `transform/invalid`). Transforms
    /// beyond the project's unsigned options require signing with
    /// [`sign_transform_url`](Self::sign_transform_url). Viewer claims are assertions from your
    /// app; CalmLens doesn't verify them.
    pub fn get_asset_url(&self, options: &CdnRequest) -> Result<String> {
        let project = self.project_segment(options.project_id.as_deref())?;
        let asset = asset_segment(options.asset_id.as_deref(), options.external_id.as_deref())?;
        let location = AssetLocation {
            resource: options.resource.as_ref(),
            lens: options.lens.as_deref(),
            transform: options.transform.as_ref(),
            viewer_claims: options.viewer_claims.as_ref(),
        };
        location.append(&format!(
            "{}/assets/{project}/{asset}",
            self.0.inner.config.cdn_base_url
        ))
    }
    /// Signs a transform locally with your API key. You can change format and dpr (1, 2 or 3)
    /// without signing again. The signature works while the key is active. Sign on your server.
    pub fn sign_transform_url(&self, options: &CdnRequest) -> Result<String> {
        let url = self.get_asset_url(options)?;
        let project_id = options
            .project_id
            .as_deref()
            .unwrap_or(&self.0.inner.config.project_id);
        let project = id(project_id)?;
        let api_key = String::from_utf8_lossy(self.0.inner.config.api_key.as_bytes()).into_owned();
        Ok(crate::asset_grant::sign_transformed_url(
            &url, &project, project_id, &api_key,
        ))
    }
    /// Signs a private asset's URL on your server with the client's API key, as
    /// [`ClientTokensClient::sign`] signs client tokens: it sends no request. Browsers and apps
    /// can load the URL without an API key until it expires (15 minutes by default, at most 24
    /// hours). It is signed for `resource` ([`CdnResource::Rendered`] unless one is set) and
    /// ends in it; only a URL signed for the original serves the exact upload, and any other
    /// serves every other resource beneath its grant. The CDN serves it only while the key is
    /// active, belongs to the URL's project and has the `assets:share` permission for the
    /// asset's folder; revoking the key stops every URL it signed. An asset named by
    /// `external_id` is found when the URL is loaded, so the URL works once an asset with that
    /// external ID exists.
    pub fn sign_asset_url(&self, options: SignAssetUrlOptions) -> Result<SignedAssetUrl> {
        let now = self.0.inner.transport.epoch_millis();
        let api_key = String::from_utf8_lossy(self.0.inner.config.api_key.as_bytes()).into_owned();
        sign_asset_url(
            &api_key,
            &self.0.inner.config.project_id,
            &self.0.inner.config.cdn_base_url,
            options,
            now,
        )
    }
    /// Fetches the display info of an asset URL, public or signed (`{url}/info`): its type,
    /// size, rendered file, preview and stream, and whether the viewer its claims describe can see
    /// it ([`AssetInfo::availability`]). The claims are `options.viewer_claims`, else those the
    /// URL carries. It sends no API key, as a browser would. A refusal fails with the CDN's code,
    /// such as `signed-url/expired` or `asset/not-available`.
    pub async fn get_asset_info(
        &self,
        url: &str,
        options: GetAssetInfoOptions,
    ) -> Result<AssetInfo> {
        let parsed = reqwest::Url::parse(url)
            .ok()
            .filter(|parsed| parsed.has_host())
            .ok_or_else(|| invalid_argument("url must be an absolute asset URL"))?;
        let without_fragment = url.split('#').next().unwrap_or_default();
        let base = without_fragment.split('?').next().unwrap_or_default();
        let claims = match options.viewer_claims {
            Some(claims) => Some(claims),
            None => match parsed.query_pairs().find(|(key, _)| key == "viewerClaims") {
                Some((_, raw)) => {
                    Some(serde_json::from_str::<ViewerClaims>(&raw).map_err(|cause| {
                        invalid_argument("The asset URL's viewerClaims are not valid JSON")
                            .with_source(cause)
                    })?)
                }
                None => None,
            },
        };
        let info_url = format!(
            "{}/info{}",
            asset_url_of(base),
            viewer_claims_query(claims.as_ref())?
        );
        let mut request =
            self.0
                .prepare_url_for("cdn.getAssetInfo", Method::GET, &info_url, &[])?;
        request.headers.remove("x-api-key");
        request.headers.insert(
            http::header::ACCEPT,
            HeaderValue::from_static("application/json"),
        );
        let options = self.0.options()?;
        let exchange = execute(
            &self.0.inner.transport,
            request,
            options,
            true,
            &self.0.inner.config.observer,
        )
        .await?;
        let (status, headers) = (exchange.status, exchange.headers.clone());
        let body = exchange.read(options.max_response_bytes).await?;
        let mut info: AssetInfo = decode(status, &headers, &body)?;
        info.set_last_response(crate::transport::last_response(status, &headers, None));
        if info.id.is_empty() || info.project_id.is_empty() || !info.availability.is_known() {
            return Err(
                Error::new(ErrorCode::InvalidResponse, "The CDN returned no asset info")
                    .with_http_status(status),
            );
        }
        Ok(info)
    }
    /// Fetches an asset through the CDN with the API key, returning the response whatever
    /// its status. The resource defaults to [`CdnResource::Rendered`]. The body streams; it is
    /// not subject to the API call timeout.
    pub async fn serve(&self, options: CdnRequest) -> Result<CdnResponse> {
        let url = self.get_asset_url(&options)?;
        let init = options.init.unwrap_or_default();
        let method = Method::from_bytes(init.method.as_deref().unwrap_or("GET").as_bytes())
            .map_err(|_| invalid_argument("Invalid HTTP method"))?;
        let mut request = self.0.prepare_url_for("cdn.serve", method, &url, &[])?;
        for (name, value) in &init.headers {
            if name.eq_ignore_ascii_case("x-api-key") {
                continue;
            }
            let name = http::HeaderName::from_bytes(name.as_bytes())
                .map_err(|_| invalid_argument(format!("Invalid header name {name:?}")))?;
            let value = HeaderValue::from_str(value)
                .map_err(|_| invalid_argument(format!("Invalid {name} header value")))?;
            request.headers.insert(name, value);
        }
        self.fetch(request).await
    }
    /// Fetches a CDN URL with a GET and without the API key, as a browser would.
    #[cfg(feature = "testing")]
    pub(crate) async fn fetch_unauthenticated(&self, url: &str) -> Result<CdnResponse> {
        let mut request =
            self.0
                .prepare_url_for("cdn.fetchUnauthenticated", Method::GET, url, &[])?;
        request.headers.remove("x-api-key");
        self.fetch(request).await
    }
    async fn fetch(&self, mut request: Prepared) -> Result<CdnResponse> {
        request.deadline = Deadline::Headers;
        let exchange: Exchange = execute(
            &self.0.inner.transport,
            request,
            self.0.options()?,
            false,
            &self.0.inner.config.observer,
        )
        .await?;
        Ok(CdnResponse {
            status: StatusCode::from_u16(exchange.status)
                .map_err(|_| Error::new(ErrorCode::InvalidResponse, "Invalid status"))?,
            headers: exchange.headers.clone(),
            body: exchange.stream(),
        })
    }
}

/// A streaming CDN response. Drop it to close an unfinished download.
pub struct CdnResponse {
    status: StatusCode,
    headers: HeaderMap,
    body: crate::ByteStream,
}
impl fmt::Debug for CdnResponse {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("CdnResponse")
            .field("status", &self.status)
            .field("headers", &self.headers)
            .finish_non_exhaustive()
    }
}
impl CdnResponse {
    /// The HTTP status.
    pub fn status(&self) -> StatusCode {
        self.status
    }
    /// The response headers.
    pub fn headers(&self) -> &HeaderMap {
        &self.headers
    }
    /// Reads served image dimensions from the headers without consuming the body.
    pub fn get_asset_info(&self) -> Option<crate::ServedAssetInfo> {
        crate::ServedAssetInfo::from_headers(&self.headers)
    }
    /// The next chunk of the body, or `None` at the end.
    pub async fn chunk(&mut self) -> Result<Option<Bytes>> {
        match self.body.next().await {
            None => Ok(None),
            Some(chunk) => chunk.map(Some).map_err(stream_error),
        }
    }
    /// The whole body in memory. Prefer [`CdnResponse::chunk`] or
    /// [`CdnResponse::into_stream`] for large files.
    pub async fn bytes(mut self) -> Result<Bytes> {
        let mut body = Vec::new();
        while let Some(chunk) = self.chunk().await? {
            body.extend_from_slice(&chunk);
        }
        Ok(body.into())
    }
    /// The whole body as UTF-8 text.
    pub async fn text(self) -> Result<String> {
        String::from_utf8(self.bytes().await?.to_vec()).map_err(|cause| {
            Error::new(ErrorCode::InvalidResponse, "Invalid UTF-8 response").with_source(cause)
        })
    }
    /// The body as a stream of chunks.
    pub fn into_stream(self) -> BoxStream<'static, Result<Bytes>> {
        self.body.map_err(stream_error).boxed()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn interrupt(uploads: &Mutex<VecDeque<String>>, key: &str) {
        drop(InterruptedUpload {
            uploads,
            key: Some(key.to_owned()),
        });
    }

    #[test]
    fn interrupted_uploads_keep_the_most_recent_keys() {
        let uploads = Mutex::new(VecDeque::new());
        for index in 0..=INTERRUPTED_UPLOADS {
            interrupt(&uploads, &format!("key-{index}"));
        }
        // Interrupting key-1 again makes it the most recent, so key-2 is the oldest left.
        interrupt(&uploads, "key-1");
        let remembered = uploads.lock().unwrap();
        assert_eq!(remembered.len(), INTERRUPTED_UPLOADS);
        assert!(!remembered.contains(&"key-0".to_owned()));
        assert_eq!(remembered.front().map(String::as_str), Some("key-2"));
        assert_eq!(remembered.back().map(String::as_str), Some("key-1"));
    }
}
