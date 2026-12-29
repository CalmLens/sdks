//! The in-memory API behind [`MockServerClient::in_memory`](super::MockServerClient::in_memory).
use super::asset_filters;
use super::decision::{
    IntoMockDecision, MockDecision, MockModerationContent, MockModerationInput,
    MockModerationTrigger, MockOutcome,
};
use super::text_links::text_links;
use super::url_asset_types::MOCK_URL_EXTENSION_TYPES;
use super::validation;
use super::MockResponse;
use crate::contract_checks::{
    check_transform_options, invalid_upload_mime_type, is_accepted_upload_mime_type,
    parse_transform_selector, unreadable_transform_values,
};
use crate::error::ErrorCode;
use crate::file_types::{matches_file_type, split_file_types};
use crate::models::{EventType, ModerationContext, ModerationContextItem};
use base64::Engine;
use http::{HeaderMap, Method};
use serde_json::{json, Map, Value};
use std::{
    cmp::Ordering,
    collections::{BTreeMap, HashMap, HashSet},
    fmt,
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

mod cdn;
mod configuration;
mod discussions;
mod domains;
mod policies;
mod shared_pages;

use cdn::{
    invalid_viewer_claims, read_viewer_claims, serve_info, viewer_status, withheld_unmoderated,
    EXTERNAL_ID_PREFIX,
};

pub(super) const API_BASE_URL: &str = "https://api.calmlens.invalid/v1";
pub(super) const CDN_BASE_URL: &str = "https://cdn.calmlens.invalid/v1";

/// One permission grant of a key made by [`create_mock_api_key`].
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MockApiKeyGrant {
    /// Actions, e.g. `assets:download` for CDN access to private and age-restricted assets.
    pub actions: Vec<String>,
    /// The folder the grant covers, or every folder when `None`.
    pub folder_id: Option<String>,
    /// Whether the grant also covers the folder's subfolders.
    pub include_subfolders: bool,
}
impl MockApiKeyGrant {
    /// `assets:download` for every asset.
    pub fn download() -> Self {
        Self {
            actions: vec!["assets:download".into()],
            ..Self::default()
        }
    }

    /// `assets:share` for every asset.
    pub fn share() -> Self {
        Self {
            actions: vec!["assets:share".into()],
            ..Self::default()
        }
    }
}

/// A mock API key carrying `grants`, for [`MockOptions::api_key`]. A key without an
/// `assets:download` grant (the default) cannot fetch private or age-restricted assets from the CDN.
pub fn create_mock_api_key(grants: &[MockApiKeyGrant]) -> String {
    let json = serde_json::to_vec(grants).expect("serializable grants");
    format!(
        "sk_test_{}",
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(json)
    )
}

type CreateId = Arc<dyn Fn(&str) -> String + Send + Sync>;
type Now = Arc<dyn Fn() -> u64 + Send + Sync>;
type Moderate = Arc<dyn Fn(&MockModerationInput) -> crate::Result<MockDecision> + Send + Sync>;

/// How [`MockServerClient::fail_next_request`](super::MockServerClient::fail_next_request)
/// fails a request.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum MockFailure {
    /// The connection fails before a response: `sdk/transport-error`.
    TransportError,
    /// No response arrives in time: `sdk/timeout`.
    Timeout,
    /// The API answers with this error code and its HTTP status.
    Api(ErrorCode),
}

/// Which requests [`MockServerClient::fail_next_request`](super::MockServerClient::fail_next_request)
/// and [`fail_requests`](super::MockServerClient::fail_requests) fail, how many, and the details
/// of an API error.
#[derive(Clone, Debug, Default, PartialEq)]
#[non_exhaustive]
pub struct MockFailureOptions {
    /// Fail requests of this operation only, by its API name, such as `assets.create`.
    pub operation: Option<String>,
    /// How many requests `fail_next_request` fails, at least 1; 1 when `None`.
    pub times: Option<u32>,
    /// The API error's `details`.
    pub details: Option<Map<String, Value>>,
    /// The API error's `Retry-After` header, in seconds.
    pub retry_after: Option<u32>,
}
impl MockFailureOptions {
    /// Fails the next request, with no details or `Retry-After`.
    pub fn new() -> Self {
        Self::default()
    }
    /// Fails only requests of `operation`: its API operation name, as
    /// [`on_attempt`](crate::ServerClientBuilder::on_attempt) reports it, such as
    /// `assets.create`, `assets.uploadPart`, `cdn.serve` or `lenses.ensure`.
    pub fn operation(mut self, operation: impl Into<String>) -> Self {
        self.operation = Some(operation.into());
        self
    }
    /// Fails the next `times` matching requests rather than one (at least 1).
    pub fn times(mut self, times: u32) -> Self {
        self.times = Some(times);
        self
    }
    /// The API error's `details`, such as `{"reason": "spend-limit"}`.
    pub fn details(mut self, details: Map<String, Value>) -> Self {
        self.details = Some(details);
        self
    }
    /// Sends the API error with a `Retry-After` header of `seconds`.
    pub fn retry_after(mut self, seconds: u32) -> Self {
        self.retry_after = Some(seconds);
        self
    }
}

/// The content a URL answers with when a URL upload fetches it, for
/// [`MockServerClient::serve_url`](super::MockServerClient::serve_url).
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub struct MockServedUrl {
    /// The bytes the URL answers with.
    pub content: Vec<u8>,
    /// The `Content-Type` it answers with, such as `image/png`.
    pub content_type: String,
}
impl MockServedUrl {
    /// `content` (bytes, or text as UTF-8) served as `content_type`.
    pub fn new(content: impl Into<Vec<u8>>, content_type: impl Into<String>) -> Self {
        Self {
            content: content.into(),
            content_type: content_type.into(),
        }
    }
}

/// A failure queued by `fail_next_request` or `fail_requests`.
pub(super) struct QueuedFailure {
    pub(super) failure: MockFailure,
    pub(super) options: MockFailureOptions,
    /// How many more requests it fails; `None` fails every one until `clear_failures`.
    pub(super) remaining: Option<u32>,
}

/// The operation names [`MockServerClient::fail_next_request`](super::MockServerClient::fail_next_request)
/// takes: the API operation names, as [`on_attempt`](crate::ServerClientBuilder::on_attempt)
/// reports them (`assets.create`, `assets.uploadPart`, `lenses.ensure`), and as every SDK's mock
/// names them, plus the helpers that send their requests (`assets.waitForDecision`,
/// `assets.iterate`).
pub(super) const OPERATIONS: [&str; 119] = [
    "assets.create",
    "assets.classify",
    "text.classify",
    "assets.uploadPart",
    "assets.list",
    "assets.iterate",
    "assets.search",
    "assets.retrieve",
    "assets.retrieveByExternalId",
    "assets.waitForDecision",
    "assets.update",
    "assets.delete",
    "assets.restore",
    "assets.rollback",
    "assets.listChildren",
    "assets.iterateChildren",
    "assets.listVersions",
    "assets.iterateVersions",
    "assets.findSimilar",
    "assets.listTimeline",
    "assets.iterateTimeline",
    "assets.removeContent",
    "assets.classifyFeatures",
    "assets.retry",
    "assets.completeBundle",
    "assets.move",
    "assets.decide",
    "assets.requestReview",
    "assets.batch",
    "folders.list",
    "folders.iterate",
    "folders.create",
    "folders.retrieve",
    "folders.update",
    "folders.delete",
    "folders.move",
    "authors.list",
    "authors.retrieve",
    "authors.update",
    "authors.listSignals",
    "authors.delete",
    "authors.export",
    "authors.deleteAvatar",
    "authors.updateProfile",
    "authors.endSessions",
    "discussions.import",
    "domains.list",
    "domains.iterate",
    "domains.create",
    "domains.retrieve",
    "domains.update",
    "domains.delete",
    "sharedPages.list",
    "sharedPages.iterate",
    "sharedPages.create",
    "sharedPages.retrieve",
    "sharedPages.update",
    "sharedPages.delete",
    "threads.list",
    "threads.iterate",
    "threads.create",
    "threads.retrieve",
    "threads.update",
    "threads.delete",
    "posts.list",
    "posts.iterate",
    "posts.retrieve",
    "posts.update",
    "posts.decide",
    "hashLists.list",
    "hashLists.iterate",
    "hashLists.retrieve",
    "hashLists.create",
    "hashLists.update",
    "hashLists.delete",
    "hashLists.listEntries",
    "hashLists.iterateEntries",
    "hashLists.addEntry",
    "hashLists.removeEntry",
    "policies.list",
    "policies.iterate",
    "policies.retrieve",
    "policies.create",
    "policies.update",
    "policies.reset",
    "policies.upgrade",
    "policies.setAutomaticUpdates",
    "policies.delete",
    "policies.retrieveAssigned",
    "policies.assign",
    "lenses.list",
    "lenses.iterate",
    "lenses.create",
    "lenses.retrieve",
    "lenses.update",
    "lenses.delete",
    "uploaders.list",
    "uploaders.iterate",
    "uploaders.retrieve",
    "uploaders.create",
    "uploaders.update",
    "uploaders.ensure",
    "uploaders.delete",
    "projects.retrieveSettings",
    "projects.retrieveUsage",
    "projects.replaceSettings",
    "projects.updateSettings",
    "metadataFields.list",
    "metadataFields.retrieve",
    "metadataFields.create",
    "metadataFields.update",
    "metadataFields.ensure",
    "metadataFields.delete",
    "events.list",
    "events.pages",
    "events.retrieveAsset",
    "lenses.ensure",
    "cdn.serve",
    "cdn.getAssetInfo",
];

/// Options for [`MockServerClient::in_memory`](super::MockServerClient::in_memory).
///
/// Defaults: project `project-1`, `create_mock_api_key(&[])`, no retries, random IDs, the
/// system clock, the default moderation ([`MockModerationInput::default_decision`]) and the base
/// URLs `https://api.calmlens.invalid/v1` and
/// `https://cdn.calmlens.invalid/v1`.
#[derive(Clone)]
pub struct MockOptions {
    pub(super) api_key: String,
    pub(super) project_id: String,
    pub(super) max_retries: u32,
    pub(super) api_base_url: String,
    pub(super) cdn_base_url: String,
    pub(super) upload_timeout: Option<Duration>,
    pub(super) max_response_bytes: Option<usize>,
    pub(super) part_size_bytes: Option<u64>,
    pub(super) app_info: Option<(String, Option<String>, Option<String>)>,
    pub(super) on_attempt: Option<crate::observe::AttemptHook>,
    moderate: Option<Moderate>,
    complete_processing: bool,
    create_id: CreateId,
    now: Now,
}
impl Default for MockOptions {
    fn default() -> Self {
        Self {
            api_key: create_mock_api_key(&[]),
            project_id: "project-1".into(),
            max_retries: 0,
            api_base_url: API_BASE_URL.into(),
            cdn_base_url: CDN_BASE_URL.into(),
            upload_timeout: None,
            max_response_bytes: None,
            part_size_bytes: None,
            app_info: None,
            on_attempt: None,
            moderate: None,
            complete_processing: false,
            create_id: Arc::new(crate::transport::new_id),
            now: monotonic_clock(),
        }
    }
}
/// The system clock, moved on by at least a millisecond per reading, so assets created in a
/// row get increasing `createdAt` values.
fn monotonic_clock() -> Now {
    let last = Mutex::new(0u64);
    Arc::new(move || {
        let system = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_millis() as u64);
        let mut last = last.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        *last = system.max(*last + 1);
        *last
    })
}
impl fmt::Debug for MockOptions {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("MockOptions")
            .field("project_id", &self.project_id)
            .field("max_retries", &self.max_retries)
            .field("api_base_url", &self.api_base_url)
            .field("cdn_base_url", &self.cdn_base_url)
            .field("upload_timeout", &self.upload_timeout)
            .field("max_response_bytes", &self.max_response_bytes)
            .field("part_size_bytes", &self.part_size_bytes)
            .field("app_info", &self.app_info)
            .field("on_attempt", &self.on_attempt.is_some())
            .field("complete_processing", &self.complete_processing)
            .finish_non_exhaustive()
    }
}
impl MockOptions {
    /// The default options.
    pub fn new() -> Self {
        Self::default()
    }
    /// The API key, e.g. `create_mock_api_key(&[MockApiKeyGrant::download()])`.
    pub fn api_key(mut self, value: impl Into<String>) -> Self {
        self.api_key = value.into();
        self
    }
    /// The project ID.
    pub fn project_id(mut self, value: impl Into<String>) -> Self {
        self.project_id = value.into();
        self
    }
    /// Retries of repeatable requests (0 by default, so a queued failure fails one call).
    pub fn max_retries(mut self, value: u32) -> Self {
        self.max_retries = value;
        self
    }
    /// The API base URL the mock client uses and the in-memory API answers.
    pub fn api_base_url(mut self, value: impl Into<String>) -> Self {
        self.api_base_url = value.into();
        self
    }
    /// The CDN base URL the mock client uses and the in-memory CDN answers. It must differ
    /// from the API base URL. `cdn().sign_asset_url` signs asset URLs beneath it, which the
    /// in-memory CDN checks against the mock's API key.
    pub fn cdn_base_url(mut self, value: impl Into<String>) -> Self {
        self.cdn_base_url = value.into();
        self
    }
    /// The mock client's binary upload timeout, as
    /// [`ServerClientBuilder::upload_timeout`](crate::ServerClientBuilder::upload_timeout).
    pub fn upload_timeout(mut self, value: Duration) -> Self {
        self.upload_timeout = Some(value);
        self
    }
    /// The largest response body the mock client reads, as
    /// [`ServerClientBuilder::max_response_bytes`](crate::ServerClientBuilder::max_response_bytes).
    pub fn max_response_bytes(mut self, value: usize) -> Self {
        self.max_response_bytes = Some(value);
        self
    }
    /// The mock client's part size, as
    /// [`ServerClientBuilder::part_size_bytes`](crate::ServerClientBuilder::part_size_bytes):
    /// content larger than it is uploaded in parts to the in-memory API.
    pub fn part_size_bytes(mut self, value: u64) -> Self {
        self.part_size_bytes = Some(value);
        self
    }
    /// Names your application in the mock client's `User-Agent`, as
    /// [`ServerClientBuilder::app_info`](crate::ServerClientBuilder::app_info).
    pub fn app_info(
        mut self,
        name: impl Into<String>,
        version: Option<&str>,
        url: Option<&str>,
    ) -> Self {
        self.app_info = Some((
            name.into(),
            version.map(str::to_owned),
            url.map(str::to_owned),
        ));
        self
    }
    /// Calls `hook` after every attempt the mock client makes, as
    /// [`ServerClientBuilder::on_attempt`](crate::ServerClientBuilder::on_attempt), with the
    /// same operations (such as `text.classify`), paths, statuses and retries, so request
    /// logging and metrics can be tested offline. `CALMLENS_LOG` and the `tracing` feature
    /// report the mock's attempts as the real client's.
    pub fn on_attempt(
        mut self,
        hook: impl Fn(&crate::AttemptEvent) + Send + Sync + 'static,
    ) -> Self {
        self.on_attempt = Some(Arc::new(hook));
        self
    }
    /// Decides each asset the mock moderates: when an upload completes (`assets().create`,
    /// `assets().classify`, `text().classify` or a final part), when `assets().retry` moderates
    /// an asset again, and when
    /// [`complete_processing`](super::MockServerClient::complete_processing) is called without a
    /// decision. It receives the stored asset, its content, the trigger and whether the API
    /// would queue the work, and returns a [`MockOutcome`] or a [`MockDecision`] (or a
    /// `calmlens::Result` of either; an error fails the request that triggered it). `pending`
    /// leaves the asset processing. Without it, queued work other than `complete` stays
    /// `pending` and everything else is `allowed`.
    ///
    /// The callback runs while the mock handles the request, so it must not call the mock.
    pub fn moderate<F, R>(mut self, moderate: F) -> Self
    where
        F: Fn(&MockModerationInput) -> R + Send + Sync + 'static,
        R: IntoMockDecision,
    {
        self.moderate = Some(Arc::new(move |input| moderate(input).into_mock_decision()));
        self
    }
    /// `true`: queued uploads and retries finish processing before the mock answers the next
    /// request, as [`complete_processing`](super::MockServerClient::complete_processing) would
    /// finish them without a decision, so `wait_for_decision` and polling see their decision
    /// without a call to it. The upload itself still answers `processing`. Off by default.
    pub fn complete_processing(mut self, value: bool) -> Self {
        self.complete_processing = value;
        self
    }
    /// Creates the ID of a new object of the kind its prefix names (`asset`, `fldr`, `hl`, `hle`,
    /// `lens`, `evt`, `rev` or `batch`). The default is like the API's: the prefix, `_` and 20 random
    /// base62 characters, such as `asset_e5Gm2Rk8XqT3wLp9VbN4`.
    pub fn create_id(mut self, value: impl Fn(&str) -> String + Send + Sync + 'static) -> Self {
        self.create_id = Arc::new(value);
        self
    }
    /// The clock, in milliseconds since the Unix epoch.
    pub fn now(mut self, value: impl Fn() -> u64 + Send + Sync + 'static) -> Self {
        self.now = Arc::new(value);
        self
    }
}

/// An asset's uploaded content, by part number.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct StoredContent {
    /// The upload's MIME type.
    pub content_type: String,
    /// The parts received, by part number.
    pub parts: BTreeMap<u32, Vec<u8>>,
}
impl StoredContent {
    /// The parts joined in order.
    pub fn bytes(&self) -> Vec<u8> {
        self.parts
            .values()
            .map(Vec::as_slice)
            .collect::<Vec<_>>()
            .concat()
    }
}

/// The mock's storage, in the API's JSON shape, for
/// [`MockServerClient::with_storage`](super::MockServerClient::with_storage). Seed or change it
/// between calls, e.g. `storage.assets["id"]["visibility"] = "public".into()`.
#[derive(Clone, Debug, Default)]
#[non_exhaustive]
pub struct MockStorage {
    /// Assets by ID.
    pub assets: HashMap<String, Value>,
    /// Folders by ID.
    pub folders: HashMap<String, Value>,
    /// Authors, in the order uploads first named them: the API's author with the author ID as
    /// `id`, its `projectId`, `createdAt` in place of `firstSeenAt` and no strikes, which the
    /// mock counts from the assets when it reads an author.
    pub authors: Vec<Value>,
    /// Hash lists, oldest first.
    pub hash_lists: Vec<Value>,
    /// Hash list entries, oldest first.
    pub hash_list_entries: Vec<Value>,
    /// Uploaded content by asset ID; removed content is absent.
    pub content: HashMap<String, StoredContent>,
    /// The events feed, oldest first.
    pub events: Vec<Value>,
}

/// The statuses an author can have (Author.ts, `AUTHOR_STATUSES`).
const AUTHOR_STATUSES: [&str; 4] = ["active", "watched", "suspended", "banned"];
/// The fields an author update takes (`AUTHOR_UPDATE_BODY_SCHEMA`, a strict schema).
const AUTHOR_UPDATE_KEYS: [&str; 4] = ["status", "statusUntil", "reason", "revision"];
/// The fields `PATCH /assets/:assetId` takes (`PATCH_ASSET_BODY_SCHEMA`, a strict schema).
const ASSET_UPDATE_KEYS: [&str; 8] = [
    "name",
    "externalId",
    "externalUrl",
    "metadata",
    "tags",
    "autoTags",
    "altText",
    "visibility",
];
/// The longest reason an author update takes (`AUTHOR_STATUS_REASON_MAX_LENGTH`).
const AUTHOR_REASON_MAX_LENGTH: usize = 500;

/// The most recent earlier posts CalmLens uses, as the API.
const CONTEXT_USED_ITEMS: usize = 10;
/// The most characters (Unicode code points) of earlier posts CalmLens uses, as the API.
const CONTEXT_USED_CHARACTERS: usize = 8_000;
/// The most characters of one earlier post's text CalmLens reads, as the API.
const CONTEXT_MAX_ITEM_CHARACTERS: usize = 2_000;

struct Failure {
    code: String,
    status: u16,
    message: String,
    details: Value,
    /// An error the request fails with instead of an API response, such as one a `moderate`
    /// callback returned.
    raised: Option<crate::Error>,
    /// The field a `validation/invalid-request` refusal names, whose message is filled in for
    /// the operation the request belongs to.
    issue: Option<Box<Issue>>,
}
fn fail(code: ErrorCode, message: &str) -> Failure {
    custom(
        code.as_str(),
        code.http_status().map_or(400, |status| status.as_u16()),
        message,
    )
}
fn custom(code: &str, status: u16, message: &str) -> Failure {
    Failure {
        code: code.to_owned(),
        status,
        message: message.to_owned(),
        details: json!({}),
        raised: None,
        issue: None,
    }
}
/// A failure that fails the request with `error` rather than an API response.
fn raised(error: crate::Error) -> Failure {
    let mut failure = custom(error.code().as_str(), 0, "");
    failure.raised = Some(error);
    failure
}
fn invalid(message: &str) -> Failure {
    fail(ErrorCode::UploadPayloadInvalid, message)
}
/// Whether `value` is an asset ID as the API's schema accepts it: `asset_` and 20 base62
/// characters.
fn is_asset_id(value: &str) -> bool {
    value.strip_prefix("asset_").is_some_and(|body| {
        body.len() == 20 && body.bytes().all(|byte| byte.is_ascii_alphanumeric())
    })
}
/// A list of asset IDs at `path`: one to `max`, each kept once.
fn check_asset_ids(value: Option<&Value>, path: &str, max: usize) -> Outcome<Vec<String>> {
    let Some(ids) = value.and_then(Value::as_array) else {
        return Err(validation(IssueCode::InvalidType, path, value));
    };
    if ids.is_empty() {
        return Err(validation(IssueCode::TooSmall, path, value));
    }
    if ids.len() > max {
        return Err(validation(IssueCode::TooBig, path, value));
    }
    let mut unique: Vec<String> = Vec::new();
    for (index, sent) in ids.iter().enumerate() {
        let path = format!("{path}.{index}");
        let Some(id) = sent.as_str() else {
            return Err(validation(IssueCode::InvalidType, &path, Some(sent)));
        };
        if !is_asset_id(id) {
            return Err(validation(IssueCode::InvalidFormat, &path, Some(sent)));
        }
        if !unique.iter().any(|seen| seen == id) {
            unique.push(id.to_owned());
        }
    }
    Ok(unique)
}
/// The asset fields the API always sets: `metadata` is an object, `tags` and `autoTags` are lists,
/// empty when there are none, and `visibility` is `private` unless the asset is public.
fn always_set(asset: &mut Value) {
    if asset["metadata"].is_null() {
        asset["metadata"] = json!({});
    }
    for key in ["tags", "autoTags"] {
        if asset[key].is_null() {
            asset[key] = json!([]);
        }
    }
    if asset["visibility"].is_null() {
        asset["visibility"] = "private".into();
    }
}

/// Applies `patch` to `target` as a JSON Merge Patch (RFC 7396): objects merge member by
/// member, `null` removes a member and anything else replaces it.
pub(super) fn merge_patch(target: &mut Value, patch: &Value) {
    let Some(members) = patch.as_object() else {
        *target = patch.clone();
        return;
    };
    if !target.is_object() {
        *target = json!({});
    }
    let object = target.as_object_mut().expect("an object");
    for (key, value) in members {
        if value.is_null() {
            object.remove(key);
        } else {
            merge_patch(object.entry(key.clone()).or_insert(Value::Null), value);
        }
    }
}

/// The issue codes the API's validation reports.
#[derive(Clone, Copy, Debug)]
enum IssueCode {
    InvalidType,
    TooSmall,
    TooBig,
    InvalidFormat,
    InvalidValue,
    UnknownField,
}
impl IssueCode {
    fn as_str(self) -> &'static str {
        match self {
            Self::InvalidType => "validation/invalid-type",
            Self::TooSmall => "validation/too-small",
            Self::TooBig => "validation/too-big",
            Self::InvalidFormat => "validation/invalid-format",
            Self::InvalidValue => "validation/invalid-value",
            Self::UnknownField => "validation/unknown-field",
        }
    }
}
/// The field a validation refusal names: its path (`.`-separated, array indexes as numbers,
/// empty for the whole request), issue code, the value sent there (`None` when missing), for an
/// unknown field its name (or the field a sort lists twice), and the reason when the API words the
/// refusal by reason (such as `too-long`).
struct Issue {
    path: String,
    code: IssueCode,
    value: Option<Value>,
    key: Option<String>,
    variant: Option<&'static str>,
}
/// A request the API's schema refuses: `validation/invalid-request` with HTTP 400, its message
/// `<path>: <issue message>` (the issue message alone for the whole request) and the issue in
/// `details.issues`, with the API's message for the operation the request belongs to (filled in
/// by [`Failure::for_operation`]).
fn validation(code: IssueCode, path: &str, value: Option<&Value>) -> Failure {
    issue_failure(Issue {
        path: path.to_owned(),
        code,
        value: value.cloned(),
        key: None,
        variant: None,
    })
}
/// Like [`validation`], for a refusal the API words by its reason `variant`, such as `too-long`.
fn validation_for(
    code: IssueCode,
    path: &str,
    value: Option<&Value>,
    variant: &'static str,
) -> Failure {
    issue_failure(Issue {
        path: path.to_owned(),
        code,
        value: value.cloned(),
        key: None,
        variant: Some(variant),
    })
}
/// A query parameter the API's schema refuses, with its value as the API's query schema reads it:
/// a numeric string is a number, but it stays the string sent when the field refuses its type.
/// Whether `text` is an email address as the API's schema reads one: no whitespace, one `@`,
/// and a dot with text either side in the domain.
fn is_email_address(text: &str) -> bool {
    let Some((local, domain)) = text.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !text.chars().any(char::is_whitespace)
        && !domain.contains('@')
        && domain
            .char_indices()
            .any(|(at, c)| c == '.' && at > 0 && at + 1 < domain.len())
}

fn query_validation(code: IssueCode, path: &str, value: Option<&String>) -> Failure {
    let read = value.map(|value| match code {
        IssueCode::InvalidType => Value::String(value.clone()),
        _ => validation::query_value(value),
    });
    validation(code, path, read.as_ref())
}
/// An unknown field `key` in the object at `parent` (empty for the request itself), which the
/// API's strict schemas refuse.
fn unknown_field(parent: &str, key: &str) -> Failure {
    issue_failure(Issue {
        path: parent.to_owned(),
        code: IssueCode::UnknownField,
        value: None,
        key: Some(key.to_owned()),
        variant: None,
    })
}
fn issue_failure(issue: Issue) -> Failure {
    let mut failure = fail(ErrorCode::ValidationInvalidRequest, "");
    failure.issue = Some(Box::new(issue));
    failure.for_operation(None)
}
/// Refuses a lens transform at `path` whose colours or overlay text the renderers can't use, as
/// the API's lens schema does (`validateTransformOptions`), naming the first such option.
fn check_lens_transform(path: &str, transform: &Value) -> Outcome<()> {
    match unreadable_transform_values(transform).first() {
        Some(key) => {
            let pointer = format!("/{}", key.replace('.', "/"));
            Err(validation(
                IssueCode::InvalidValue,
                &format!("{path}.{key}"),
                transform.pointer(&pointer),
            ))
        }
        None => Ok(()),
    }
}
/// Refuses a display name the API's schema (`saneStringField` with a minimum width of 1) refuses:
/// text, at least one character once trimmed (else "Not long enough") and under 200 UTF-16 code
/// units (else `too-long`). Returns the trimmed name.
fn check_sane_name<'a>(path: &str, value: Option<&'a Value>) -> Outcome<&'a str> {
    let Some(name) = value.and_then(Value::as_str) else {
        return Err(validation(IssueCode::InvalidType, path, value));
    };
    let name = name.trim();
    if name.is_empty() {
        return Err(validation(IssueCode::InvalidValue, path, value));
    }
    if name.encode_utf16().count() >= 200 {
        return Err(validation_for(
            IssueCode::InvalidValue,
            path,
            value,
            "too-long",
        ));
    }
    Ok(name)
}
/// Refuses a folder name the API's schema refuses: text of 1 to 100 characters once trimmed, not
/// `.` or `..` (`reserved`) and without `/` (`slash`). Returns the trimmed name.
fn check_folder_name(value: Option<&Value>) -> Outcome<&str> {
    let Some(name) = value.and_then(Value::as_str) else {
        return Err(validation(IssueCode::InvalidType, "name", value));
    };
    let name = name.trim();
    let count = name.encode_utf16().count();
    if count < 1 {
        return Err(validation(IssueCode::TooSmall, "name", value));
    }
    if count > 100 {
        return Err(validation(IssueCode::TooBig, "name", value));
    }
    if name == "." || name == ".." {
        return Err(validation_for(
            IssueCode::InvalidValue,
            "name",
            value,
            "reserved",
        ));
    }
    if name.contains('/') {
        return Err(validation_for(
            IssueCode::InvalidValue,
            "name",
            value,
            "slash",
        ));
    }
    Ok(name)
}
/// Refuses an upload's `folder` the API's schema refuses: a `path` of up to 10 folder names
/// separated by slashes, sent instead of `folderId`.
fn check_upload_folder(options: &Map<String, Value>) -> Outcome<()> {
    let Some(folder) = options.get("folder").filter(|folder| !folder.is_null()) else {
        return Ok(());
    };
    if !folder.is_object() {
        return Err(validation(IssueCode::InvalidType, "folder", Some(folder)));
    }
    let sent = folder.get("path");
    let Some(path) = sent.and_then(Value::as_str) else {
        return Err(validation(IssueCode::InvalidType, "folder.path", sent));
    };
    let create = folder.get("createIfMissing");
    if create.is_some_and(|create| !create.is_boolean()) {
        return Err(validation(
            IssueCode::InvalidType,
            "folder.createIfMissing",
            create,
        ));
    }
    let names: Vec<&str> = path.split('/').map(str::trim).collect();
    if names.len() > 10
        || names.iter().any(|&name| {
            name.is_empty() || name.encode_utf16().count() > 100 || name == "." || name == ".."
        })
    {
        return Err(validation(IssueCode::InvalidValue, "folder.path", sent));
    }
    if options
        .get("folderId")
        .and_then(Value::as_str)
        .is_some_and(|id| !id.is_empty())
    {
        return Err(fail(
            ErrorCode::ValidationInvalidRequest,
            "Send either folderId or folder",
        ));
    }
    Ok(())
}
/// [`coerced_count`] for query parameter `key`: `None` when it isn't sent, unless `required`.
fn query_count(q: &HashMap<String, String>, key: &str, required: bool) -> Outcome<Option<u64>> {
    match q.get(key) {
        None if !required => Ok(None),
        sent => coerced_count(key, sent.map(|text| Value::String(text.clone())).as_ref()),
    }
}
/// A whole number above 0 at `path` that the API's schema reads with `z.coerce.number()`, as
/// JavaScript's `Number` reads `sent` (empty text is 0, other text NaN): `None` for `null`, and
/// invalid-type or too-small otherwise.
fn coerced_count(path: &str, sent: Option<&Value>) -> Outcome<Option<u64>> {
    if sent.is_some_and(Value::is_null) {
        return Ok(None);
    }
    let number = validation::coerced_number(sent);
    if number.is_nan() || number.fract() != 0.0 {
        return Err(validation(IssueCode::InvalidType, path, sent));
    }
    if number < 1.0 {
        return Err(validation(IssueCode::TooSmall, path, sent));
    }
    Ok(Some(number as u64))
}
const MAX_ASSET_METADATA_ITEMS: usize = 100;
const MAX_METADATA_BYTES: usize = 16_384;

/// Normalizes a `{ [fieldId]: value }` object or legacy `[{ id, value }]` array into a plain map.
fn normalize_metadata(metadata: &Value) -> Map<String, Value> {
    match metadata {
        Value::Object(entries) => entries.clone(),
        Value::Array(items) => {
            let mut out = Map::new();
            for item in items {
                if let Some(obj) = item.as_object() {
                    if let Some(id) = obj.get("id").and_then(Value::as_str) {
                        let value = obj.get("value").cloned().unwrap_or(Value::Null);
                        out.insert(id.to_owned(), value);
                    }
                }
            }
            out
        }
        _ => Map::new(),
    }
}

/// Refuses `metadata` the API's schema refuses: `null`, a JSON object, or a legacy
/// `[{ id, value }]` array of up to 100 entries taking up to 16 KiB as JSON.
fn check_metadata(metadata: Option<&Value>) -> Outcome<()> {
    let Some(metadata) = metadata.filter(|metadata| !metadata.is_null()) else {
        return Ok(());
    };
    let exceeds_bytes =
        || !serde_json::to_vec(metadata).is_ok_and(|bytes| bytes.len() <= MAX_METADATA_BYTES);
    match metadata {
        Value::Array(items) => {
            for (index, item) in items.iter().enumerate() {
                let Some(obj) = item.as_object() else {
                    return Err(validation(
                        IssueCode::InvalidType,
                        &format!("metadata.{index}"),
                        Some(item),
                    ));
                };
                let id_value = obj.get("id");
                let Some(id) = id_value.and_then(Value::as_str) else {
                    return Err(validation(
                        IssueCode::InvalidType,
                        &format!("metadata.{index}.id"),
                        id_value,
                    ));
                };
                if id.is_empty()
                    || id.encode_utf16().count() >= 256
                    || id.bytes().any(|b| b < 0x20 || b == 0x7f)
                {
                    return Err(validation(
                        IssueCode::InvalidValue,
                        &format!("metadata.{index}.id"),
                        id_value,
                    ));
                }
                if !obj.contains_key("value") {
                    return Err(validation(
                        IssueCode::InvalidValue,
                        &format!("metadata.{index}.value"),
                        None,
                    ));
                }
            }
            if items.len() > MAX_ASSET_METADATA_ITEMS || exceeds_bytes() {
                return Err(validation(IssueCode::TooBig, "metadata", Some(metadata)));
            }
            Ok(())
        }
        Value::Object(entries) => {
            if entries.len() > MAX_ASSET_METADATA_ITEMS || exceeds_bytes() {
                return Err(validation(IssueCode::TooBig, "metadata", Some(metadata)));
            }
            Ok(())
        }
        _ => Err(validation(
            IssueCode::InvalidValue,
            "metadata",
            Some(metadata),
        )),
    }
}

/// Normalizes input metadata into stored public metadata (`null` entries omitted).
fn clean_metadata(metadata: &Value) -> Value {
    let cleaned: Map<String, Value> = normalize_metadata(metadata)
        .into_iter()
        .filter(|(_, value)| !value.is_null())
        .collect();
    Value::Object(cleaned)
}

fn is_valid_iso_date(value: &str) -> bool {
    static DATE: std::sync::OnceLock<regex_lite::Regex> = std::sync::OnceLock::new();
    let re = DATE.get_or_init(|| {
        regex_lite::Regex::new(
            r"(?i)^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|([+-])(\d{2}):?(\d{2}))?)?$",
        )
        .expect("valid ISO date regex")
    });
    let Some(caps) = re.captures(value) else {
        return false;
    };
    let year: u32 = caps[1].parse().unwrap_or(0);
    let month: u32 = caps[2].parse().unwrap_or(0);
    let day: u32 = caps[3].parse().unwrap_or(0);
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            let divisible_by = |divisor: u32| matches!(year % divisor, 0);
            if (divisible_by(4) && !divisible_by(100)) || divisible_by(400) {
                29
            } else {
                28
            }
        }
        _ => return false,
    };
    if day == 0 || day > max_day {
        return false;
    }
    if let (Some(hour), Some(minute)) = (caps.get(4), caps.get(5)) {
        let h: u32 = hour.as_str().parse().unwrap_or(99);
        let m: u32 = minute.as_str().parse().unwrap_or(99);
        let s: u32 = caps
            .get(6)
            .map_or(0, |sec| sec.as_str().parse().unwrap_or(99));
        if h > 23 || m > 59 || s > 59 {
            return false;
        }
    }
    if let (Some(oh), Some(om)) = (caps.get(8), caps.get(9)) {
        let h: u32 = oh.as_str().parse().unwrap_or(99);
        let m: u32 = om.as_str().parse().unwrap_or(99);
        if h > 23 || m > 59 {
            return false;
        }
    }
    true
}

fn trim_alt_text(sent: Option<&Value>) -> Outcome<Option<Value>> {
    match sent {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(Value::Null)),
        Some(Value::String(text)) => {
            let trimmed = text.trim();
            if trimmed.encode_utf16().count() > 500 {
                let sent = Value::from(trimmed);
                return Err(validation(IssueCode::TooBig, "altText", Some(&sent)));
            }
            if trimmed.is_empty() {
                Ok(Some(Value::Null))
            } else {
                Ok(Some(Value::String(trimmed.to_owned())))
            }
        }
        Some(other) => Err(validation(IssueCode::InvalidType, "altText", Some(other))),
    }
}
/// Refuses a moderation `context` the API's schema refuses: an object holding only `items`, a
/// list of at most 20 objects holding only a string `assetId`.
fn check_context(context: &Value) -> Outcome<()> {
    let fields = context
        .as_object()
        .ok_or_else(|| validation(IssueCode::InvalidType, "context", Some(context)))?;
    if let Some(key) = fields
        .keys()
        .find(|key| *key != "items" && *key != "description")
    {
        return Err(unknown_field("context", key));
    }
    match fields.get("description") {
        None | Some(Value::Null) => {}
        Some(Value::String(text)) if text.trim().is_empty() => {
            return Err(validation(
                IssueCode::TooSmall,
                "context.description",
                fields.get("description"),
            ));
        }
        // The API counts UTF-16 units.
        Some(Value::String(text)) if text.trim().encode_utf16().count() > 1_000 => {
            return Err(validation(
                IssueCode::TooBig,
                "context.description",
                fields.get("description"),
            ));
        }
        Some(Value::String(_)) => {}
        other => {
            return Err(validation(
                IssueCode::InvalidType,
                "context.description",
                other,
            ));
        }
    }
    let items = match fields.get("items") {
        None => return Ok(()),
        Some(Value::Array(items)) => items,
        other => return Err(validation(IssueCode::InvalidType, "context.items", other)),
    };
    if items.len() > 20 {
        return Err(validation(
            IssueCode::TooBig,
            "context.items",
            fields.get("items"),
        ));
    }
    for (index, item) in items.iter().enumerate() {
        let path = format!("context.items.{index}");
        let item_fields = item
            .as_object()
            .ok_or_else(|| validation(IssueCode::InvalidType, &path, Some(item)))?;
        if let Some(key) = item_fields.keys().find(|key| *key != "assetId") {
            return Err(unknown_field(&path, key));
        }
        if !item_fields.get("assetId").is_some_and(Value::is_string) {
            return Err(validation(
                IssueCode::InvalidType,
                &format!("{path}.assetId"),
                item_fields.get("assetId"),
            ));
        }
    }
    Ok(())
}
/// A whole number from `low` to `high` in query parameter `path`, or the schema's error.
/// An asset's findings timeline, as the API lists it: refused while a safety hold is on. The
/// mock analyses no audio or video, so it keeps no segments: every timeline is empty, and no
/// cursor continues one.
fn timeline_page(asset: &Value, q: &HashMap<String, String>) -> Outcome<Value> {
    bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
    if !asset["content"]["safetyHold"].is_null() {
        let mut failure = fail(ErrorCode::AssetHeld, "This asset is under a safety hold");
        failure.details = json!({ "hold": "safety" });
        return Err(failure);
    }
    if q.contains_key("cursor") {
        return Err(fail(ErrorCode::CursorInvalid, "Invalid cursor"));
    }
    Ok(json!({ "items": [], "nextCursor": null, "hasMore": false }))
}

/// `GET /assets/{id}/similar` for an asset that exists. The mock keeps no search index or
/// perceptual hashes, so after checking the query it finds nothing and says so with status
/// `unavailable`, as the API does where similarity search isn't available.
fn find_similar(q: &HashMap<String, String>) -> Outcome<Value> {
    let mode = q.get("mode").map_or("similar", String::as_str);
    if !matches!(mode, "similar" | "duplicates") {
        return Err(query_validation(
            IssueCode::InvalidValue,
            "mode",
            q.get("mode"),
        ));
    }
    bounded_coerced(q.get("pageSize"), 10, 1, MAX_SIMILAR_ASSETS, "pageSize")?;
    Ok(json!({ "mode": mode, "items": [], "status": "unavailable" }))
}
/// The most assets one `GET /assets/{id}/similar` returns.
const MAX_SIMILAR_ASSETS: usize = 20;

fn bounded(
    value: Option<&String>,
    default: usize,
    low: usize,
    high: usize,
    path: &str,
) -> Outcome<usize> {
    bounded_query(value, default, (low, high), path, false)
}
/// Like [`bounded`], for a field the API's schema coerces (`z.coerce.number()`): a numeric
/// string it refuses is reported as the number it read, not the string sent.
fn bounded_coerced(
    value: Option<&String>,
    default: usize,
    low: usize,
    high: usize,
    path: &str,
) -> Outcome<usize> {
    bounded_query(value, default, (low, high), path, true)
}
fn bounded_query(
    value: Option<&String>,
    default: usize,
    (low, high): (usize, usize),
    path: &str,
    coerced: bool,
) -> Outcome<usize> {
    let Some(value) = value else {
        return Ok(default);
    };
    let refused = |code| query_validation(code, path, Some(value));
    // Like the API's schema: a whole number is checked first, then its range. A coerced field
    // reads the text as JavaScript's `Number` does, so empty text is 0.
    let number = if coerced {
        Some(validation::js_number(value))
    } else {
        validation::query_value(value).as_f64()
    }
    .filter(|number| number.fract() == 0.0)
    .ok_or_else(|| refused(IssueCode::InvalidType))?;
    if number < low as f64 {
        return Err(refused(IssueCode::TooSmall));
    }
    if number > high as f64 {
        return Err(refused(IssueCode::TooBig));
    }
    Ok(number as usize)
}
/// Like the API: 1 to 255 printable ASCII characters, once HTTP has trimmed the header value.
fn valid_idempotency_key(key: &str) -> bool {
    let printable = |byte: &u8| (0x20..=0x7e).contains(byte);
    let bytes = key.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 255
        && bytes.iter().all(printable)
        && bytes[0] != b' '
        && bytes[bytes.len() - 1] != b' '
}
fn unknown_route() -> Failure {
    custom(
        "mock/unknown-route",
        404,
        "The in-memory mock does not emulate this route; enqueue a response for it",
    )
}
impl Failure {
    /// A validation refusal's message and issue as the API gives them for a request of
    /// `operation` (`"Invalid input"` for an unknown operation or field); other failures as they
    /// are.
    fn for_operation(mut self, operation: Option<&str>) -> Self {
        let Some(issue) = &self.issue else {
            return self;
        };
        // Every upload, text or file, is the same request, which the table names `assets.create`.
        let operation = match operation {
            Some("assets.classify" | "text.classify") => "assets.create",
            Some(operation) => operation,
            None => "",
        };
        let message = validation::issue_message(
            operation,
            &issue.path,
            issue.code.as_str(),
            issue.value.as_ref(),
            issue.key.as_deref(),
            issue.variant,
        );
        self.message = if issue.path.is_empty() {
            message.clone()
        } else {
            format!("{}: {message}", issue.path)
        };
        self.details = json!({
            "issues": [{ "path": issue.path, "message": message, "code": issue.code.as_str() }],
        });
        self
    }
    /// The client error this failure gives, as the client would map the API's response.
    fn into_error(self) -> crate::Error {
        match self.raised {
            Some(error) => error,
            None => {
                crate::Error::new(self.code.as_str(), self.message).with_http_status(self.status)
            }
        }
    }
    fn response(&self) -> MockResponse {
        MockResponse::api_error_body(
            self.status,
            &self.code,
            self.message.clone(),
            self.details.clone(),
        )
    }
}
type Outcome<T> = std::result::Result<T, Failure>;

struct Upload {
    queue: bool,
    total_size: Option<u64>,
    total_sha256: Option<String>,
    /// The first part's size, when the upload takes its later parts in any order.
    parallel_part_size: Option<u64>,
    /// The checksum each part was sent with, by part number.
    checksums: BTreeMap<u32, Option<String>>,
}

/// How long an unfinished multipart upload takes parts, in milliseconds. The mock reports it, but
/// keeps uploads open.
const UPLOAD_EXPIRY_MS: u64 = 7 * 24 * 60 * 60 * 1000;

/// The checksum the query sends as `key`, in lower case.
fn query_sha256(q: &HashMap<String, String>, key: &str) -> Outcome<Option<String>> {
    let Some(sent) = q.get(key) else {
        return Ok(None);
    };
    if sent.len() != 64 || !sent.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(query_validation(IssueCode::InvalidFormat, key, Some(sent)));
    }
    Ok(Some(sent.to_ascii_lowercase()))
}

/// Refuses `bytes` (one `part`, or the whole `file`) that don't have the checksum sent with them.
fn check_sha256(expected: Option<&str>, scope: &str, bytes: &[u8]) -> Outcome<()> {
    use sha2::Digest;
    let Some(expected) = expected else {
        return Ok(());
    };
    let received: String = sha2::Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    if received == expected {
        return Ok(());
    }
    let mut failure = fail(
        ErrorCode::UploadChecksumMismatch,
        "The bytes don't have the checksum sent with them",
    );
    failure.details = json!({ "scope": scope, "expected": expected, "received": received });
    Err(failure)
}

fn normalize_mime(mime: &str) -> String {
    mime.split(';').next().unwrap_or("").trim().to_lowercase()
}
/// The asset type the API infers from a content type.
/// A URL upload's type: the type of its path's file extension
/// ([`MOCK_URL_EXTENSION_TYPES`]), compared lower-case without the query or fragment, or `website`
/// for any other extension or none. The mock fetches nothing, so the extension stands in for the
/// fetched content's type.
fn url_asset_type(url: &str) -> &'static str {
    let path = reqwest::Url::parse(url).map_or_else(
        |_| url.split(['?', '#']).next().unwrap_or("").to_owned(),
        |parsed| parsed.path().to_owned(),
    );
    let segment = path.rsplit('/').next().unwrap_or("");
    segment
        .rsplit_once('.')
        .and_then(|(_, extension)| {
            let extension = extension.to_ascii_lowercase();
            MOCK_URL_EXTENSION_TYPES
                .iter()
                .find(|(known, _)| *known == extension)
                .map(|(_, kind)| *kind)
        })
        .unwrap_or("website")
}

fn asset_type(mime: &str) -> &'static str {
    let mime = mime
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if mime == "text/html" || mime == "application/xhtml+xml" {
        "website"
    } else if mime.starts_with("image/") {
        "image"
    } else if mime.starts_with("video/") {
        "video"
    } else if mime.starts_with("audio/") {
        "audio"
    } else if mime.starts_with("text/") {
        "plaintext-document"
    } else if mime.contains("pdf") || mime.contains("document") {
        "multimedia-document"
    } else {
        "file"
    }
}
/// Whether the asset's content is of one of these file types.
fn is_of_file_types(asset: &Value, types: &[String]) -> bool {
    let format = text(&asset["content"]["format"]);
    types
        .iter()
        .any(|file_type| matches_file_type(file_type, format))
}
const MIB: u64 = 1024 * 1024;

/// Like the API: audio, video, documents, websites and plain text over 4 MiB are always moderated
/// in the background, even when the caller waits.
fn classifies_in_background(asset: &Value) -> bool {
    match asset["type"].as_str() {
        Some("audio" | "video" | "multimedia-document" | "website") => true,
        Some("plaintext-document") => asset["content"]["sizeInBytes"]
            .as_u64()
            .is_some_and(|size| size > 4 * MIB),
        _ => false,
    }
}
/// How long a bundle stays open, in milliseconds (Asset.ts, `BUNDLE_OPEN_MS`).
const BUNDLE_OPEN_MS: u64 = 60 * 60 * 1000;
/// The most sub-assets a bundle takes (Asset.ts, `MAX_BUNDLE_SUB_ASSETS`).
const MAX_BUNDLE_SUB_ASSETS: usize = 20;
/// Hashes with a lower PDQ quality never match (HashList.ts, `HASH_MATCH_MIN_QUALITY`).
const HASH_MATCH_MIN_QUALITY: f64 = 50.0;
/// Hashes this many bits apart or fewer match (HashList.ts, `HASH_MATCH_MAX_DISTANCE`).
const HASH_MATCH_MAX_DISTANCE: u32 = 31;
/// A block list blocks only matches this close and flags looser ones (`HASH_BLOCK_MAX_DISTANCE`).
const HASH_BLOCK_MAX_DISTANCE: u32 = 16;
/// The most hash matches an asset records (HashList.ts).
const MAX_RECORDED_HASH_MATCHES: usize = 10;
/// Like the API: image uploads in parts total at most 20 MiB, at any size below that.
fn image_size_error(kind: &str, size: u64, _is_final: bool) -> Option<ErrorCode> {
    (kind == "image" && size > MAX_IMAGE_PARTS_BYTES).then_some(ErrorCode::UploadTooLarge)
}
/// The most an image uploaded in parts may total.
const MAX_IMAGE_PARTS_BYTES: u64 = 20 * MIB;
/// The failure for a size error `code`, with the plan's limit that `upload/too-large` carries.
fn size_failure(code: ErrorCode, message: &str) -> Failure {
    let too_large = code == ErrorCode::UploadTooLarge;
    let mut failure = fail(code, message);
    if too_large {
        failure.details = json!({ "limitBytes": MAX_IMAGE_PARTS_BYTES, "source": "plan" });
    }
    failure
}
/// Like the API: the parts may not overshoot a declared total, and must reach it at the end.
fn total_size_error(total: Option<u64>, received: u64, is_final: bool) -> Option<ErrorCode> {
    let total = total?;
    (received > total || (is_final && received != total)).then_some(ErrorCode::UploadSizeMismatch)
}
/// Like the API: `upload/too-large` for content over the limit for its type. In one request, images
/// can be up to 10 MiB (larger ones are uploaded in parts, see [`image_size_error`]), audio and
/// video up to 50 MiB and other files up to 5,000 MiB. In parts (`in_parts`), audio and video can
/// be up to 2 GiB. However it is sent, a PDF can be up to 2,000 MiB and another document up to
/// 50 MiB.
fn upload_size_failure(mime: &str, size: u64, in_parts: bool) -> Option<Failure> {
    let (limit, message) = if mime == "application/pdf" {
        (2000 * MIB, "PDFs can be at most 2,000 MiB")
    } else if crate::upload_mime_types::UPLOAD_MIME_DOCUMENTS.contains(&mime) {
        (50 * MIB, "Documents other than PDFs can be at most 50 MiB")
    } else if mime.starts_with("image/") {
        if in_parts {
            return None;
        }
        (
            10 * MIB,
            "Images uploaded in one request can be at most 10 MiB; upload larger images in parts",
        )
    } else if mime.starts_with("audio/") || mime.starts_with("video/") {
        (
            if in_parts { 2048 } else { 50 } * MIB,
            "Audio and video files can be at most 50 MiB in one request, or 2 GiB in parts",
        )
    } else {
        (5000 * MIB, "Files can be at most 5,000 MiB")
    };
    (size > limit).then(|| {
        let mut failure = fail(ErrorCode::UploadTooLarge, message);
        failure.details = json!({ "limitBytes": limit, "source": "plan" });
        failure
    })
}
/// Like the API: an upload has at most this many parts.
const MAX_UPLOAD_PARTS: u64 = 10_000;
/// Like the API: every part but the last is at least 5 MiB.
fn check_part_size(size: u64, is_final: bool) -> Outcome<()> {
    if !is_final && size < 5 * MIB {
        return Err(invalid(
            "Multipart upload parts must be at least 5MiB except the final part.",
        ));
    }
    Ok(())
}

pub(super) struct Backend {
    pub(super) storage: MockStorage,
    options: MockOptions,
    /// The mock API key's grants; `set_api_key_grants` replaces them.
    grants: Vec<MockApiKeyGrant>,
    /// Failures queued by `fail_next_request`, each for any request or one operation.
    failures: Vec<QueuedFailure>,
    uploads: HashMap<String, Upload>,
    lenses: HashMap<String, Value>,
    replays: HashMap<String, (String, MockResponse)>,
    policies: policies::Policies,
    /// Platform settings, discussion threads, posts and author profiles.
    discussions: discussions::Discussions,
    /// Custom domains.
    domains: domains::Domains,
    /// Shared pages.
    shared_pages: shared_pages::SharedPages,
    configuration: configuration::Configuration,
    /// The `resource.sequence` of each asset's latest event, which the API keeps on the asset.
    asset_sequences: HashMap<String, u64>,
    /// The processing options each asset was uploaded with, which the API keeps but doesn't
    /// return.
    processing_options: HashMap<String, Value>,
    /// The review the queue holds for each asset waiting for one, by asset ID.
    pending_reviews: HashMap<String, Value>,
    /// The review a report made before an asset's decision opened, by asset ID: it isn't in
    /// the queue (and `pendingReview` stays `null`) until a decision lands.
    early_reports: HashMap<String, Value>,
    /// Whether the request being answered queued a new review (201 rather than 200).
    created_review: bool,
    /// The content each URL [`serve_url`](super::MockServerClient::serve_url) registered
    /// answers with, by its parsed URL.
    served_urls: HashMap<String, MockServedUrl>,
    /// Each image's perceptual hash and quality
    /// [`set_perceptual_hash`](super::MockServerClient::set_perceptual_hash) declared, by its bytes.
    perceptual_hashes: HashMap<Vec<u8>, (String, u8)>,
    /// The nonces of the upload tokens that have uploaded an asset through an uploader: each
    /// uploads one.
    pub(super) used_upload_tokens: std::collections::HashSet<String>,
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or("")
}
fn display(value: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}
/// The object at `key`, created when missing.
fn section<'a>(value: &'a mut Value, key: &str) -> &'a mut Map<String, Value> {
    if !value[key].is_object() {
        value[key] = json!({});
    }
    value[key].as_object_mut().expect("object")
}
fn lookup<'a>(value: &'a Value, path: &str) -> &'a Value {
    path.split('.').fold(value, |value, key| &value[key])
}
fn header<'a>(headers: &'a HeaderMap, name: &str) -> &'a str {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
}
/// The path of `url` below `base` (still percent-encoded), when `url` is under `base`.
pub(super) fn under<'a>(url: &'a reqwest::Url, base: &str) -> Option<&'a str> {
    let base = reqwest::Url::parse(base).ok()?;
    if url.origin() != base.origin() {
        return None;
    }
    let rest = url.path().strip_prefix(base.path().trim_end_matches('/'))?;
    (rest.is_empty() || rest.starts_with('/')).then_some(rest)
}
/// The asset fields an upload carries in its body: the API refuses them in the query string.
const UPLOAD_OPTION_KEYS: [&str; 17] = [
    "name",
    "altText",
    "processingOptions",
    "visibility",
    "metadata",
    "tags",
    "authorId",
    "context",
    "externalId",
    "overwrite",
    "returnExisting",
    "parentId",
    "externalUrl",
    "folderId",
    "folder",
    "uploaderId",
    "policyId",
];

/// Refuses a create that names asset fields in its query, like the API.
fn check_no_upload_options_in_query(q: &HashMap<String, String>) -> Outcome<()> {
    let fields: Vec<&str> = UPLOAD_OPTION_KEYS
        .into_iter()
        .filter(|key| q.contains_key(*key))
        .collect();
    if fields.is_empty() {
        return Ok(());
    }
    let mut failure = fail(
        ErrorCode::UploadOptionsInQuery,
        "Send the asset's name and fields in the request body, not in the query string",
    );
    failure.details = json!({ "fields": fields });
    Err(failure)
}

/// An upload form as the API reads it: the `options` part's JSON text, then the `file` part.
struct UploadForm {
    options: String,
    file: Vec<u8>,
}

fn find_bytes(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    // Steps between the needle's first byte rather than comparing at every offset, so a test
    // build, which is unoptimized, reads a large upload's body quickly.
    let (&first, rest) = needle.split_first()?;
    let mut at = from;
    loop {
        let found = at + haystack.get(at..)?.iter().position(|&byte| byte == first)?;
        if haystack.get(found + 1..found + needle.len())? == rest {
            return Some(found);
        }
        at = found + 1;
    }
}

/// Reads a raw upload's `multipart/form-data` body like the API: an `options` part, then a
/// `file` part, then the closing boundary. Anything else is refused.
fn read_upload_form(content_type: &str, raw: &[u8]) -> Outcome<UploadForm> {
    let media_type = content_type.split(';').next().unwrap_or("").trim();
    if !media_type.eq_ignore_ascii_case("multipart/form-data") {
        let mut failure = fail(
            ErrorCode::RequestUnsupportedContentType,
            "Send a raw upload as multipart/form-data: an options part, then a file part.",
        );
        failure.details = json!({
            "contentType": if media_type.is_empty() { Value::Null } else { media_type.into() },
        });
        return Err(failure);
    }
    let boundary = content_type.split(';').skip(1).find_map(|param| {
        let (name, value) = param.split_once('=')?;
        name.trim()
            .eq_ignore_ascii_case("boundary")
            .then(|| value.trim().trim_matches('"').to_owned())
    });
    let Some(boundary) = boundary.filter(|boundary| !boundary.is_empty()) else {
        return Err(invalid(
            "The multipart/form-data Content-Type needs a boundary",
        ));
    };
    let delimiter = format!("\r\n--{boundary}").into_bytes();
    let body = [b"\r\n".as_slice(), raw].concat();
    let ended = || invalid("The upload body ended before its closing boundary");
    let mut parts: Vec<(Option<String>, Vec<u8>)> = Vec::new();
    let mut at = find_bytes(&body, &delimiter, 0).ok_or_else(ended)?;
    loop {
        let start = at + delimiter.len();
        if body.get(start..start + 2) == Some(b"--") {
            break;
        }
        let header_end = find_bytes(&body, b"\r\n\r\n", start).ok_or_else(ended)?;
        let next = find_bytes(&body, &delimiter, header_end + 4).ok_or_else(ended)?;
        let headers = String::from_utf8_lossy(&body[start..header_end]);
        let name = headers.split("\r\n").find_map(|line| {
            let (header, value) = line.split_once(':')?;
            if !header.trim().eq_ignore_ascii_case("content-disposition") {
                return None;
            }
            value.split(';').skip(1).find_map(|param| {
                let (key, value) = param.split_once('=')?;
                (key.trim() == "name").then(|| value.trim().trim_matches('"').to_owned())
            })
        });
        parts.push((name, body[header_end + 4..next].to_vec()));
        at = next;
    }
    match <[_; 2]>::try_from(parts) {
        Ok([(Some(options), options_part), (Some(file), file_part)])
            if options == "options" && file == "file" =>
        {
            Ok(UploadForm {
                options: String::from_utf8_lossy(&options_part).into_owned(),
                file: file_part,
            })
        }
        _ => Err(invalid(
            "The upload form must hold an options part, then a file part",
        )),
    }
}

pub(super) fn percent_decode(segment: &str) -> String {
    let bytes = segment.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        let hex = segment
            .get(index + 1..index + 3)
            .and_then(|hex| u8::from_str_radix(hex, 16).ok());
        match (bytes[index], hex) {
            (b'%', Some(byte)) => {
                out.push(byte);
                index += 3;
            }
            (byte, _) => {
                out.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The ThumbHash the mock gives every processed asset's preview, standing in for one computed
/// from its pixels. The `placeholder` resource serves it as a PNG, like the CDN.
const MOCK_THUMBHASH: &str = "1QcSHQRnh493V4dIh4eXh1h4kJUI";

/// The size of the waveform the API makes as an audio asset's preview.
const WAVEFORM_SIZE: (u32, u32) = (1200, 300);

/// Audio and video formats browsers play as uploaded, so the API serves them as stored.
const BROWSER_SAFE_MEDIA_FORMATS: [&str; 6] = [
    "video/mp4",
    "audio/mpeg",
    "audio/aac",
    "audio/mp4",
    "audio/x-m4a",
    "audio/ogg",
];

/// Spreadsheets, which have no rendered file or preview.
const SPREADSHEET_MIME_TYPES: [&str; 4] = [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel.sheet.macroenabled.12",
    "application/vnd.ms-excel",
    "application/vnd.oasis.opendocument.spreadsheet",
];

/// The ID of every mock API key: the `id` of the `actor` of the events its requests record and
/// of the `decided_by` of its [`decide`](crate::AssetsClient::decide) reviews, where CalmLens
/// gives your key's own ID.
pub const MOCK_API_KEY_ID: &str = "key_mock0000000000000000";

/// The actor of events and reviews the mock's API key causes.
fn api_key_actor() -> Value {
    json!({"type": "api-key", "id": MOCK_API_KEY_ID})
}
/// The actor of a reviewer's decision through [`MockServerClient::decide`](super::MockServerClient::decide).
fn reviewer_actor() -> Value {
    json!({"type": "user", "id": null})
}
/// The actor of the events the pipeline records.
fn automated_actor() -> Value {
    json!({"type": "automated", "id": null})
}
/// An event actor as an asset's history names it: mock actors have no name.
fn history_actor(actor: Value) -> Value {
    let mut actor = actor;
    actor["name"] = Value::Null;
    actor
}
/// The reviewer name decision events give a decision through the API: mock keys have no name.
const API_KEY_REVIEWER_NAME: &str = "An API key";

/// Appends `entries` to a stored asset's `classification.moderation.history`.
fn append_history(asset: &mut Value, entries: impl IntoIterator<Item = Value>) {
    let moderation = &mut asset["classification"]["moderation"];
    if !moderation["history"].is_array() {
        moderation["history"] = json!([]);
    }
    moderation["history"]
        .as_array_mut()
        .expect("array")
        .extend(entries);
}

/// The page the mock serves at `/embed`, standing in for the CDN's embed page.
const MOCK_EMBED_HTML: &str = r#"<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Embed</title></head><body></body></html>"#;

/// The rendered file and preview the API reports for an asset with its content held, as
/// `(rendered, preview)`. Once uploaded, an image renders as itself with a preview that has no
/// ThumbHash yet, and a PDF and browser-safe audio and video render as uploaded. Once processed,
/// a website renders as its screenshot; a document or presentation as a PDF, with its first page
/// as the preview; video and audio as a browser-safe file (MP4 or M4A unless browsers play the
/// upload), audio with a waveform preview and video with no poster; and every preview has its
/// ThumbHash. Text, spreadsheets and other files have neither. The mock decodes nothing, so sizes
/// are unknown, audio has no peaks, and audio and video never get an adaptive stream.
fn mock_rendering(asset: &Value, processed: bool) -> (Value, Value) {
    let format = asset["content"]["format"].as_str();
    let mime = normalize_mime(format.unwrap_or(""));
    let browser_safe = BROWSER_SAFE_MEDIA_FORMATS.contains(&mime.as_str());
    let preview = |width: Value, height: Value| {
        json!({
            "width": width,
            "height": height,
            "thumbhash": if processed { json!(MOCK_THUMBHASH) } else { Value::Null },
            "averageColor": if processed { json!("#7f7f7f") } else { Value::Null },
        })
    };
    let rendered = |kind: &str, format: &str| json!({"kind": kind, "format": format, "width": null, "height": null});
    let kind = text(&asset["type"]);
    let renders_on_upload = kind == "image"
        || mime == "application/pdf"
        || ((kind == "video" || kind == "audio") && browser_safe);
    if !processed && !renders_on_upload {
        return (Value::Null, Value::Null);
    }
    let media_format = |fallback: &str| {
        if browser_safe {
            format.unwrap_or(fallback).to_owned()
        } else {
            fallback.to_owned()
        }
    };
    match kind {
        "image" => (
            rendered("image", format.unwrap_or("image/png")),
            preview(Value::Null, Value::Null),
        ),
        "website" => (
            rendered("image", "image/png"),
            preview(Value::Null, Value::Null),
        ),
        "multimedia-document" if SPREADSHEET_MIME_TYPES.contains(&mime.as_str()) => {
            (Value::Null, Value::Null)
        }
        "multimedia-document" => (
            rendered("pdf", "application/pdf"),
            if processed {
                preview(Value::Null, Value::Null)
            } else {
                Value::Null
            },
        ),
        "video" => (rendered("video", &media_format("video/mp4")), Value::Null),
        "audio" => {
            let mut audio = rendered("audio", &media_format("audio/mp4"));
            if processed {
                audio["peaks"] = json!([]);
            }
            (
                audio,
                if processed {
                    preview(WAVEFORM_SIZE.0.into(), WAVEFORM_SIZE.1.into())
                } else {
                    Value::Null
                },
            )
        }
        _ => (Value::Null, Value::Null),
    }
}

/// Sets an asset's rendered file and preview. The mock never prepares an HLS stream, and
/// transcribes nothing, so it makes no captions.
fn set_rendering(content: &mut Map<String, Value>, (rendered, preview): (Value, Value)) {
    content.insert("rendered".into(), rendered);
    content.insert("hls".into(), Value::Null);
    content.insert("captions".into(), Value::Null);
    content.insert("preview".into(), preview);
}

/// A decision made through the API: its note, its categories and the queued review it settles.
#[derive(Clone)]
struct ApiReview {
    note: String,
    categories: Vec<String>,
    reason: Option<String>,
    review_id: Option<String>,
}

/// `entry` with the reviewer's `reason`, when they gave one.
fn with_reason(mut entry: Value, reason: Option<&str>) -> Value {
    if let Some(reason) = reason {
        entry["reason"] = reason.into();
    }
    entry
}

/// The decisions a post can be given: every one but a purge.
const POST_DECISIONS: &[&str] = &["allowed", "limited", "age-restricted", "blocked"];
const ASSET_DECISIONS: &[&str] = &["allowed", "limited", "age-restricted", "blocked", "purged"];
const DECISION_REASONS: &[&str] = &[
    "fake",
    "off-topic",
    "duplicate",
    "misleading",
    "legal",
    "other",
];

/// Reads a decision on an asset or a post as the API's schema does: the decision, note, categories
/// and reason. Allowing records no categories or reason.
fn read_decision(
    body: &Map<String, Value>,
    decisions: &[&str],
) -> Outcome<(String, String, Vec<String>, Option<String>)> {
    let decision = body.get("decision").and_then(Value::as_str).unwrap_or("");
    if !decisions.contains(&decision) {
        return Err(validation(
            IssueCode::InvalidValue,
            "decision",
            body.get("decision"),
        ));
    }
    let Some(note) = body.get("note").and_then(Value::as_str).map(str::trim) else {
        return Err(validation(IssueCode::InvalidType, "note", body.get("note")));
    };
    if note.is_empty() {
        return Err(validation(IssueCode::TooSmall, "note", body.get("note")));
    }
    // JavaScript counts string length in UTF-16 code units.
    if note.encode_utf16().count() > 1499 {
        return Err(validation(IssueCode::TooBig, "note", body.get("note")));
    }
    if decision == "purged" && body.get("confirmPurge") != Some(&Value::Bool(true)) {
        return Err(validation(
            IssueCode::InvalidValue,
            "confirmPurge",
            body.get("confirmPurge"),
        ));
    }
    // Known categories, each listed once; like the API, allowing records none.
    let categories = match body.get("categories") {
        None => Vec::new(),
        Some(Value::Array(listed)) => {
            let mut categories: Vec<String> = Vec::new();
            for (index, sent) in listed.iter().enumerate() {
                let Some(category) = sent
                    .as_str()
                    .filter(|category| super::classification::CATEGORIES.contains(category))
                else {
                    return Err(validation(
                        IssueCode::InvalidValue,
                        &format!("categories.{index}"),
                        Some(sent),
                    ));
                };
                categories.push(category.to_owned());
            }
            if listed.len() > super::classification::CATEGORIES.len() {
                return Err(validation(
                    IssueCode::TooBig,
                    "categories",
                    body.get("categories"),
                ));
            }
            let mut unique = categories.clone();
            unique.sort_unstable();
            unique.dedup();
            if unique.len() < categories.len() {
                return Err(validation(
                    IssueCode::InvalidValue,
                    "categories",
                    body.get("categories"),
                ));
            }
            categories
        }
        Some(other) => {
            return Err(validation(
                IssueCode::InvalidType,
                "categories",
                Some(other),
            ))
        }
    };
    let reason = body.get("reason");
    if reason.is_some() {
        discussions::check_enum(reason, "reason", DECISION_REASONS)?;
    }
    let (categories, reason) = if decision == "allowed" {
        (Vec::new(), None)
    } else {
        (categories, reason.and_then(Value::as_str))
    };
    Ok((
        decision.to_owned(),
        note.to_owned(),
        categories,
        reason.map(str::to_owned),
    ))
}

/// Moves `asset` to `outcome` like the pipeline: a decision completes processing, `purged`
/// removes the content (with `purge_reason`), and completed processing removes content held
/// only temporarily (reason `retention`). An asset whose content is held has its rendered file
/// and preview, completed by its decision (with a ThumbHash for its placeholder); removing the
/// content removes them with it, and a safety hold withholds them.
/// Like the API's automatic tagging, at once instead of in a job: a decided asset that asks for
/// it (`autoTaggingStatus` `pending`, not a child asset) gets fake tags (`mock` and its type) and
/// alt text (`A mock description of <name>`) when it is shown, is a type tagging describes and
/// keeps its content; otherwise its tagging is `skipped`.
fn with_auto_tags(asset: &mut Value) {
    if asset["autoTaggingStatus"] != "pending" || !asset["parentId"].is_null() {
        return;
    }
    let kind = text(&asset["type"]).to_owned();
    let taggable = matches!(
        kind.as_str(),
        "image" | "audio" | "video" | "plaintext-document" | "multimedia-document"
    ) && matches!(
        asset["classification"]["moderation"]["decision"].as_str(),
        Some("allowed" | "limited" | "age-restricted")
    ) && asset["content"]["status"] == "stored";
    if !taggable {
        asset["autoTaggingStatus"] = "skipped".into();
        return;
    }
    asset["autoTags"] = json!(["mock", kind]);
    if asset["altText"].is_null() {
        asset["altText"] = format!("A mock description of {}", text(&asset["name"])).into();
    }
    asset["autoTaggingStatus"] = "done".into();
}

/// A face counts towards an upload's rule from this confidence and share of the image's width.
const COUNTED_FACE_CONFIDENCE: f64 = 0.9;
const COUNTED_FACE_WIDTH: f64 = 0.1;

/// Like the API: how detected faces compare with the upload's rule. The mock always runs face
/// detection, so `ifNotEvaluated` never applies.
fn apply_face_rule(result: &mut Value, rule: &Value) {
    let count = result["faces"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|face| {
            face["confidence"].as_f64().unwrap_or(0.0) >= COUNTED_FACE_CONFIDENCE
                && face["box"]["width"].as_f64().unwrap_or(0.0) >= COUNTED_FACE_WIDTH
        })
        .count() as u64;
    let reason = if count < rule["min"].as_u64().unwrap_or(0) {
        Some("too-few")
    } else if count > rule["max"].as_u64().unwrap_or(u64::MAX) {
        Some("too-many")
    } else {
        None
    };
    match reason {
        Some(reason) => {
            result["requirement"] = json!("not-met");
            result["unmetReason"] = json!(reason);
        }
        None => result["requirement"] = json!("met"),
    }
}

fn face_rule_unmet(asset: &Value) -> bool {
    asset["classification"]["faceDetection"]["requirement"] == "not-met"
}

/// The type, severity and leading facts of a decision's event. Like the API, an image short of
/// its upload's rule isn't reported as allowed.
fn decision_event(asset: &Value, status: &str) -> (String, &'static str, Vec<Value>) {
    if face_rule_unmet(asset) && !matches!(status, "blocked" | "purged") {
        let reason = &asset["classification"]["faceDetection"]["unmetReason"];
        let facts = vec![
            json!({"key": "feature", "value": "face-detection"}),
            json!({"key": "unmet-reason", "value": reason}),
            json!({"key": "moderation-status", "value": status}),
        ];
        return ("asset.requirement-not-met".to_owned(), "low", facts);
    }
    // Like the event catalog: only allowing and limiting are low severity.
    let severity = if matches!(status, "allowed" | "limited") {
        "low"
    } else {
        "high"
    };
    (format!("asset.{status}"), severity, Vec::new())
}

fn apply_outcome(
    asset: &mut Value,
    content: &mut HashMap<String, StoredContent>,
    outcome: &str,
    purge_reason: &str,
    now: u64,
) {
    let decided = outcome != "pending" && outcome != "failed";
    let status = match outcome {
        "pending" => "processing",
        "failed" => "failed",
        _ => "completed",
    };
    let removed = asset["content"]["status"] == "removed";
    let purge = outcome == "purged" && !removed;
    let remove = purge || (status == "completed" && asset["content"]["status"] == "temporary");
    let rendering = if !removed && !purge && asset["content"]["safetyHold"].is_null() {
        mock_rendering(asset, decided)
    } else {
        (Value::Null, Value::Null)
    };
    let stored = section(asset, "content");
    if remove {
        stored.insert("status".into(), "removed".into());
        stored.insert(
            "removalReason".into(),
            if purge { purge_reason } else { "retention" }.into(),
        );
        stored.insert("updatedAt".into(), now.into());
        stored.insert("extractedText".into(), Value::Null);
        stored.insert("maskedText".into(), Value::Null);
        stored.insert("metadata".into(), Value::Null);
        set_rendering(stored, (Value::Null, Value::Null));
    } else {
        set_rendering(stored, rendering);
    }
    if remove {
        content.remove(text(&asset["id"]));
        asset["context"] = Value::Null;
    }
    let classification = section(asset, "classification");
    classification.insert("status".into(), status.into());
    // The mock has no content checks, so a failure is always a `processing-error`.
    classification.insert(
        "failureReason".into(),
        if status == "failed" {
            "processing-error".into()
        } else {
            Value::Null
        },
    );
    classification.insert("updatedAt".into(), now.into());
    classification.insert(
        "completedAt".into(),
        if decided { now.into() } else { Value::Null },
    );
    let moderation = classification.entry("moderation").or_insert_with(|| {
        json!({
            "history": [], "decidedBy": null, "flaggedCategories": [], "masked": false,
            "automated": null, "review": null, "regions": [], "timeline": null,
        })
    });
    moderation["decision"] = if decided { outcome.into() } else { Value::Null };
    let upload = section(asset, "upload");
    upload.insert("status".into(), "completed".into());
    upload.insert("updatedAt".into(), now.into());
    asset["updatedAt"] = now.into();
}
/// A batch's `tags` as the API's schema checks them, trimmed: 1 to 50 texts, each under 200
/// UTF-16 code units once trimmed. Empty when none are sent.
fn check_batch_tags(sent: Option<&Value>) -> Outcome<Vec<String>> {
    let tags = match sent {
        None => return Ok(Vec::new()),
        Some(Value::Array(tags)) => tags,
        sent => return Err(validation(IssueCode::InvalidType, "tags", sent)),
    };
    let mut trimmed = Vec::with_capacity(tags.len());
    for (index, tag) in tags.iter().enumerate() {
        let path = format!("tags.{index}");
        let Some(tag) = tag.as_str() else {
            return Err(validation(IssueCode::InvalidType, &path, Some(tag)));
        };
        if tag.trim().encode_utf16().count() >= 200 {
            return Err(validation(
                IssueCode::InvalidValue,
                &path,
                Some(&tags[index]),
            ));
        }
        trimmed.push(tag.trim().to_owned());
    }
    if tags.is_empty() {
        return Err(validation(IssueCode::TooSmall, "tags", sent));
    }
    if tags.len() > 50 {
        return Err(validation(IssueCode::TooBig, "tags", sent));
    }
    Ok(trimmed)
}
/// Applies a batch edit to `asset` as the API does (editedValues): tags added or removed keep the
/// asset's others, and metadata entries are merged by key, a `null` value removing one. Returns
/// whether anything changed.
fn batch_edit(
    asset: &mut Value,
    operation: &str,
    tags: &[String],
    visibility: Option<&str>,
    metadata: Option<&Map<String, Value>>,
) -> bool {
    let current: Vec<String> = asset["tags"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|tag| tag.as_str().map(str::to_owned))
        .collect();
    match operation {
        "add-tags" => {
            let mut added = current.clone();
            for tag in tags {
                if !added.contains(tag) {
                    added.push(tag.clone());
                }
            }
            let changed = added.len() != current.len();
            asset["tags"] = json!(added);
            changed
        }
        "remove-tags" => {
            let kept: Vec<&String> = current.iter().filter(|tag| !tags.contains(tag)).collect();
            let changed = kept.len() != current.len();
            asset["tags"] = json!(kept);
            changed
        }
        "set-visibility" => {
            let Some(visibility) = visibility else {
                return false;
            };
            if asset["visibility"].as_str() == Some(visibility) {
                false
            } else {
                asset["visibility"] = Value::String(visibility.to_owned());
                true
            }
        }
        "update-metadata" => {
            let mut entries: Map<String, Value> =
                asset["metadata"].as_object().cloned().unwrap_or_default();
            for (key, value) in metadata.into_iter().flatten() {
                if value.is_null() {
                    entries.remove(key);
                } else {
                    entries.insert(key.clone(), value.clone());
                }
            }
            let updated = Value::Object(entries);
            let changed = updated != asset["metadata"];
            asset["metadata"] = updated;
            changed
        }
        _ => false,
    }
}
/// An asset's portal link, as event facts carry it.
fn asset_name_fact(asset: &Value) -> Value {
    json!({
        "key": "asset-name", "value": asset["name"],
        "url": format!("https://calmlens.com/go/asset/{}", text(&asset["id"])),
    })
}

impl Backend {
    pub(super) fn new(options: MockOptions) -> Self {
        Self {
            storage: MockStorage::default(),
            grants: grants_of(&options.api_key),
            failures: Vec::new(),
            options,
            uploads: HashMap::new(),
            lenses: HashMap::new(),
            replays: HashMap::new(),
            policies: policies::Policies::default(),
            discussions: discussions::Discussions::default(),
            domains: domains::Domains::default(),
            shared_pages: shared_pages::SharedPages::default(),
            configuration: configuration::Configuration::default(),
            asset_sequences: HashMap::new(),
            processing_options: HashMap::new(),
            pending_reviews: HashMap::new(),
            early_reports: HashMap::new(),
            created_review: false,
            served_urls: HashMap::new(),
            perceptual_hashes: HashMap::new(),
            used_upload_tokens: std::collections::HashSet::new(),
        }
    }
    /// The `resource.sequence` of the next event about `asset_id`, like the API: 1 for its first
    /// event, then one more for each later one.
    pub(super) fn next_asset_sequence(&mut self, asset_id: &str) -> u64 {
        let sequence = self.asset_sequences.entry(asset_id.to_owned()).or_default();
        *sequence += 1;
        *sequence
    }
    /// Gives every asset in `value`, at any depth (such as a page's items or a search result's
    /// `asset`), the `resource.sequence` of its latest event as `sequence`, or 0 before its
    /// first. The sequence lives in `asset_sequences`, not on stored assets, so every asset
    /// leaving the mock passes through here.
    pub(super) fn publish(&self, mut value: Value) -> Value {
        self.publish_in(&mut value);
        value
    }
    fn publish_in(&self, value: &mut Value) {
        match value {
            Value::Object(object) => {
                let is_asset = object.get("id").is_some_and(Value::is_string)
                    && ["upload", "classification", "content"]
                        .iter()
                        .all(|key| object.get(*key).is_some_and(Value::is_object));
                if is_asset {
                    let sequence = self
                        .asset_sequences
                        .get(text(&object["id"]))
                        .copied()
                        .unwrap_or(0);
                    object.insert("sequence".into(), sequence.into());
                }
                object.values_mut().for_each(|value| self.publish_in(value));
            }
            Value::Array(items) => items.iter_mut().for_each(|value| self.publish_in(value)),
            _ => {}
        }
    }
    pub(super) fn create_id(&self, prefix: &str) -> String {
        (self.options.create_id)(prefix)
    }
    pub(super) fn now(&self) -> u64 {
        (self.options.now)()
    }
    pub(super) fn project_id(&self) -> &str {
        &self.options.project_id
    }

    /// Records a reviewer decision on a stored asset and adds the matching `asset.<status>` event
    /// (after an `asset.content-removed` event for a purge).
    pub(super) fn decide(&mut self, asset_id: &str, decision: &str) -> Option<Value> {
        let asset = self.owned(&self.storage.assets, asset_id)?.clone();
        let Some(waiting) = self
            .pending_review_of(&asset)
            .map(|review| text(&review["id"]).to_owned())
        else {
            let asset = self.record_review(asset_id, decision, None, None);
            return Some(self.publish(asset));
        };
        // Like the review queue (HumanReviewApi.ts): agreeing with the asset's decision, or
        // deciding one still undecided, only records the review; a purge or a changed decision
        // applies. Either way the review is complete.
        let status = asset["classification"]["moderation"]["decision"].clone();
        let applied = decision == "purged" || (!status.is_null() && status != decision);
        let stored = if applied {
            self.record_review(asset_id, decision, None, Some(waiting.clone()))
        } else {
            self.pending_reviews.remove(asset_id);
            let now = self.now();
            let stored = self.storage.assets.get_mut(asset_id).expect("stored asset");
            stored["classification"]["moderation"]["pendingReview"] = Value::Null;
            append_history(
                stored,
                [json!({
                    "type": "decided", "at": now, "actor": history_actor(reviewer_actor()),
                    "decision": decision, "previousDecision": status, "applied": false,
                    "note": null, "categories": [], "reviewId": waiting, "appealId": null,
                })],
            );
            stored.clone()
        };
        self.record_review_completed(&stored, &waiting, decision, applied, None);
        let stored = self.settle_version(stored);
        Some(self.publish(stored))
    }

    /// Applies a reviewer's decision to stored asset `asset_id`, like the API: the moderation
    /// status changes (purged also removes the content with removal reason `requested`,
    /// recording an `asset.content-removed` event first), a `decided` entry (and a
    /// `content-removed` one for a purge) joins the history, and an `asset.<decision>` event joins
    /// the feed. `review` is the API decision's note, categories and the queued review it settles,
    /// or `None` for [`decide`](Self::decide), with the queued review it settles in `queued`. A
    /// decision through the API is the API key's; the test hook's is a reviewer's, whose events
    /// and history name a `user`.
    fn record_review(
        &mut self,
        asset_id: &str,
        decision: &str,
        review: Option<ApiReview>,
        queued: Option<String>,
    ) -> Value {
        let now = self.now();
        let actor = if review.is_some() {
            api_key_actor()
        } else {
            reviewer_actor()
        };
        let (note, categories, review_id) = match &review {
            Some(review) => (
                Value::from(review.note.clone()),
                review.categories.clone(),
                review.review_id.clone().map_or(Value::Null, Value::from),
            ),
            None => (
                Value::Null,
                Vec::new(),
                queued.map_or(Value::Null, Value::from),
            ),
        };
        let reason = review.as_ref().and_then(|review| review.reason.as_deref());
        let storage = &mut self.storage;
        let asset = storage.assets.get_mut(asset_id).expect("stored asset");
        let previous = asset["classification"]["moderation"]["decision"].clone();
        apply_outcome(asset, &mut storage.content, decision, "requested", now);
        // Like the API: the human review queue's decision settles its review, and so does the
        // app's own decision through the API. A purge's content removal follows the decision.
        asset["classification"]["moderation"]["pendingReview"] = Value::Null;
        // Like the API: the latest applied reviewer's decision is the one in force, copied into
        // `review`, and its categories are why it applies.
        let moderation = &mut asset["classification"]["moderation"];
        moderation["decidedBy"] = "reviewer".into();
        moderation["flaggedCategories"] = json!(categories);
        moderation["review"] = with_reason(
            json!({
                "decision": decision, "categories": categories, "note": note, "at": now,
                "actor": history_actor(actor.clone()), "reviewId": review_id, "appealId": null,
            }),
            reason,
        );
        let mut entries = vec![with_reason(
            json!({
                "type": "decided", "at": now, "actor": history_actor(actor.clone()),
                "decision": decision, "previousDecision": previous, "applied": true, "note": note,
                "categories": categories, "reviewId": review_id, "appealId": null,
            }),
            reason,
        )];
        if decision == "purged" {
            entries.push(json!({
                "type": "content-removed", "at": now, "actor": history_actor(actor.clone()),
                "reason": "policy",
            }));
        }
        append_history(asset, entries);
        let asset = asset.clone();
        self.pending_reviews.remove(asset_id);
        if decision == "purged" {
            self.record_lifecycle_event("asset.content-removed", &asset, actor.clone(), None);
        }
        let (event_type, severity, mut facts) = decision_event(&asset, decision);
        facts.extend([
            json!({"key": "asset-type", "value": asset["type"]}),
            json!({"key": "asset-name", "value": asset["name"], "url": format!("https://calmlens.com/go/asset/{asset_id}")}),
        ]);
        if review.is_some() {
            facts.push(json!({"key": "reviewer-name", "value": API_KEY_REVIEWER_NAME}));
        }
        if !categories.is_empty() {
            facts.push(json!({"key": "reviewer-categories", "value": categories}));
        }
        if let Some(reason) = reason {
            facts.push(json!({"key": "reason", "value": reason}));
        }
        facts.push(json!({"key": "note", "value": note}));
        self.push_event(&event_type, severity, &asset, actor, facts.into());
        self.settle_version(asset)
    }

    /// `asset.review-completed`, like the API: the app's own decision through the API (`review`)
    /// or a reviewer in the queue (`None`, whose name the mock doesn't know) settled a queued
    /// review, confirming the asset's decision (`applied` false) or changing it.
    fn record_review_completed(
        &mut self,
        asset: &Value,
        review_id: &str,
        decision: &str,
        applied: bool,
        review: Option<&ApiReview>,
    ) {
        let mut facts = vec![
            asset_name_fact(asset),
            json!({"key": "asset-type", "value": asset["type"]}),
            json!({"key": "review-id", "value": review_id}),
            json!({"key": "decision", "value": decision}),
            json!({"key": "applied-to-asset", "value": applied}),
            json!({"key": "reviewer-name", "value": review.map(|_| API_KEY_REVIEWER_NAME)}),
        ];
        if let Some(review) = review.filter(|review| !review.categories.is_empty()) {
            facts.push(json!({"key": "reviewer-categories", "value": review.categories}));
        }
        if let Some(reason) = review.and_then(|review| review.reason.as_deref()) {
            facts.push(json!({"key": "reason", "value": reason}));
        }
        facts.push(json!({"key": "note", "value": review.map(|review| &review.note)}));
        let actor = if review.is_some() {
            api_key_actor()
        } else {
            reviewer_actor()
        };
        self.push_event("asset.review-completed", "low", asset, actor, facts.into());
    }

    /// Answers `POST /assets/:id/decisions` like the API: the body is validated first (a known
    /// decision, a trimmed note of 1 to 1499 characters, `confirmPurge: true` to purge), then the
    /// asset must exist and have finished uploading and processing (`asset/processing`). An
    /// undecided asset (whose processing failed) can only be blocked or purged, and purged
    /// content can only be blocked. A decision matching the current status settles a review the
    /// asset is waiting for, leaving the decision as it is, and is refused as unchanged only when
    /// no review is waiting. Mock assets carry no safety holds and the mock key may make every
    /// decision.
    fn decide_asset(&mut self, id: &str, body: Map<String, Value>) -> Outcome<Value> {
        if !is_asset_id(id) {
            return Err(validation(
                IssueCode::InvalidFormat,
                "assetId",
                Some(&Value::String(id.to_owned())),
            ));
        }
        let (decision, note, categories, reason) = read_decision(&body, ASSET_DECISIONS)?;
        let asset = self.own_asset(id, false)?;
        let status = text(&asset["classification"]["moderation"]["decision"]).to_owned();
        let undecided = !matches!(decision.as_str(), "blocked" | "purged");
        if asset["upload"]["status"] == "uploading"
            || matches!(
                text(&asset["classification"]["status"]),
                "queued" | "processing"
            )
        {
            return Err(fail(
                ErrorCode::AssetProcessing,
                "The asset is still processing",
            ));
        }
        if status.is_empty() && undecided {
            return Err(fail(
                ErrorCode::AssetDecisionNotAllowed,
                "An asset pending moderation can only be blocked or purged",
            ));
        }
        let purged = content_purged(asset);
        let asset = asset.clone();
        let waiting = self
            .pending_review_of(&asset)
            .map(|review| text(&review["id"]).to_owned());
        let review = ApiReview {
            note,
            categories,
            reason,
            review_id: waiting.clone(),
        };
        let decision = decision.as_str();
        if status == decision {
            // Like the API: agreeing with the decision a queued review waits on settles the
            // review, leaving the decision as it is, recorded in the history and sent as
            // `asset.review-completed`.
            let Some(review_id) = waiting else {
                return Err(fail(
                    ErrorCode::AssetDecisionUnchanged,
                    "The asset already has this status",
                ));
            };
            self.pending_reviews.remove(id);
            let now = self.now();
            let stored = self.storage.assets.get_mut(id).expect("stored asset");
            stored["classification"]["moderation"]["pendingReview"] = Value::Null;
            append_history(
                stored,
                [with_reason(
                    json!({
                        "type": "decided", "at": now, "actor": history_actor(api_key_actor()),
                        "decision": decision, "previousDecision": decision, "applied": false,
                        "note": review.note, "categories": review.categories,
                        "reviewId": review_id, "appealId": null,
                    }),
                    review.reason.as_deref(),
                )],
            );
            let stored = stored.clone();
            self.record_review_completed(&stored, &review_id, decision, false, Some(&review));
            return Ok(self.settle_version(stored));
        }
        if undecided && purged {
            return Err(fail(
                ErrorCode::AssetContentPurged,
                "This asset's content was purged, so it can only be blocked",
            ));
        }
        let stored = self.record_review(id, decision, Some(review.clone()), None);
        if let Some(review_id) = &waiting {
            self.record_review_completed(&stored, review_id, decision, true, Some(&review));
        }
        Ok(stored)
    }

    /// Answers `GET /projects/:projectId/assets/by-external-id/:externalId`: the project's asset
    /// outside the trash with exactly that external ID.
    fn find_by_external_id(&self, external_id: &str) -> Outcome<Value> {
        self.external_id_holder(external_id, None)
            .cloned()
            .ok_or_else(|| fail(ErrorCode::AssetNotFound, "Asset not found"))
    }

    /// The project's asset outside the trash, other than `except`, that holds `external_id`, like
    /// the API: a trashed asset keeps its externalId but no longer reserves it, and lookups by
    /// external ID skip it.
    fn external_id_holder(&self, external_id: &str, except: Option<&str>) -> Option<&Value> {
        if external_id.is_empty() {
            return None;
        }
        self.storage.assets.values().find(|other| {
            other["projectId"] == self.options.project_id.as_str()
                && other["externalId"] == external_id
                && other["trashedAt"].is_null()
                && except.is_none_or(|id| other["id"] != id)
        })
    }

    /// The review the queue holds for `asset`, or `None` when none is waiting. A review a
    /// decision left waiting (`pendingReview`) gets its ID the first time it is read.
    fn pending_review_of(&mut self, asset: &Value) -> Option<Value> {
        let id = text(&asset["id"]).to_owned();
        let pending = &asset["classification"]["moderation"]["pendingReview"];
        if !pending.is_object() {
            self.pending_reviews.remove(&id);
            return None;
        }
        if !self.pending_reviews.contains_key(&id) {
            let review = json!({
                "id": self.create_id("rev"), "assetId": id, "reason": pending["reason"],
                "status": "pending", "note": null, "createdAt": pending["requestedAt"],
            });
            self.pending_reviews.insert(id.clone(), review);
        }
        self.pending_reviews.get(&id).cloned()
    }

    /// Answers `POST /assets/:assetId/review-requests` like the API: the note is checked first
    /// (trimmed, 1 to 1499 characters), then the asset must exist, a held asset is `asset/held`,
    /// and a child asset and one whose content is gone are `asset/not-reviewable` with that
    /// `reason`. A review already waiting is returned with this report's note (200); otherwise a
    /// `reported` review is created (201). A decided asset's review joins the queue at once,
    /// setting `pendingReview` and recording `asset.review-requested` with the API key as its
    /// actor; one still uploading, queued or processing, or whose processing failed, joins when a
    /// decision lands, with `pendingReview` `null` until then.
    fn request_review(&mut self, id: &str, body: Map<String, Value>, now: u64) -> Outcome<Value> {
        // Like the API's schema: a trimmed reporter ID of 1 to 256 characters.
        let reporter_id = match body.get("reporterId") {
            None => None,
            Some(Value::String(reporter)) => Some(reporter.trim().to_owned()),
            Some(other) => {
                return Err(validation(
                    IssueCode::InvalidType,
                    "reporterId",
                    Some(other),
                ))
            }
        };
        let sent_reporter = body.get("reporterId");
        if reporter_id.as_deref().is_some_and(str::is_empty) {
            return Err(validation(IssueCode::TooSmall, "reporterId", sent_reporter));
        }
        if reporter_id
            .as_deref()
            .is_some_and(|reporter| reporter.encode_utf16().count() > 256)
        {
            return Err(validation(IssueCode::TooBig, "reporterId", sent_reporter));
        }
        let note = match body.get("note") {
            None => None,
            Some(Value::String(note)) => Some(note.trim().to_owned()),
            Some(other) => return Err(validation(IssueCode::InvalidType, "note", Some(other))),
        };
        if note.as_deref().is_some_and(str::is_empty) {
            return Err(validation(IssueCode::TooSmall, "note", body.get("note")));
        }
        // JavaScript counts string length in UTF-16 code units.
        if note
            .as_deref()
            .is_some_and(|note| note.encode_utf16().count() > 1499)
        {
            return Err(validation(IssueCode::TooBig, "note", body.get("note")));
        }
        let asset = self.own_asset(id, false)?.clone();
        if !asset["content"]["safetyHold"].is_null() {
            let mut failure = fail(ErrorCode::AssetHeld, "The asset is held");
            failure.details = json!({"hold": "safety"});
            return Err(failure);
        }
        let moderation = &asset["classification"]["moderation"];
        let decision = moderation["decision"].clone();
        // Like the API, an asset still uploading, queued or processing, or whose processing
        // failed, takes a report, which joins the queue once a decision lands.
        let undecided = asset["upload"]["status"] == "uploading"
            || matches!(
                asset["classification"]["status"].as_str(),
                Some("queued" | "processing" | "failed")
            )
            || decision.is_null();
        let reason = if asset["parentId"].is_string() {
            Some("child-asset")
        } else if !undecided && (decision == "purged" || asset["content"]["status"] == "removed") {
            Some("content-unavailable")
        } else {
            None
        };
        if let Some(reason) = reason {
            let mut failure = fail(
                ErrorCode::AssetNotReviewable,
                "The human review queue can't take this asset",
            );
            failure.details = json!({ "reason": reason });
            return Err(failure);
        }
        let reported = |review_id: &Value| {
            json!({
                "type": "reported", "at": now, "actor": history_actor(api_key_actor()),
                "reviewId": review_id, "note": note, "reporterId": reporter_id,
            })
        };
        // Like the API, every report is recorded and sent, also one joining a review already
        // waiting or opened by an earlier report before the decision.
        let waiting = match self.early_reports.get(id) {
            Some(early) if undecided => Some(early.clone()),
            _ => self.pending_review_of(&asset),
        };
        if let Some(mut waiting) = waiting {
            let entry = reported(&waiting["id"]);
            let stored = self.storage.assets.get_mut(id).expect("stored asset");
            append_history(stored, [entry.clone()]);
            let stored = stored.clone();
            self.record_reported(&stored, &entry);
            waiting["note"] = note.into();
            return Ok(waiting);
        }
        let review = json!({
            "id": self.create_id("rev"), "assetId": id, "reason": "reported",
            "status": "pending", "note": note, "createdAt": now,
        });
        self.created_review = true;
        let entry = reported(&review["id"]);
        if undecided {
            // The review joins the queue when a decision lands (`apply_decision`).
            self.early_reports.insert(id.to_owned(), review.clone());
            let stored = self.storage.assets.get_mut(id).expect("stored asset");
            append_history(stored, [entry.clone()]);
            let stored = stored.clone();
            self.record_reported(&stored, &entry);
            return Ok(review);
        }
        self.pending_reviews.insert(id.to_owned(), review.clone());
        let stored = self.storage.assets.get_mut(id).expect("stored asset");
        stored["classification"]["moderation"]["pendingReview"] =
            json!({"requestedAt": now, "reason": "reported", "uncertainCategories": []});
        // The report, then the queue entry it caused, at the same time.
        append_history(
            stored,
            [
                entry.clone(),
                json!({
                    "type": "review-requested", "at": now, "actor": history_actor(api_key_actor()),
                    "reviewId": review["id"], "reason": "reported", "uncertainCategories": [],
                }),
            ],
        );
        let stored = stored.clone();
        self.record_reported(&stored, &entry);
        self.record_review_requested(&stored, &review["id"]);
        Ok(review)
    }

    /// `asset.review-requested` for a report's review `review_id` joining the queue, with the
    /// API key as its actor, as the API records it.
    fn record_review_requested(&mut self, asset: &Value, review_id: &Value) {
        let facts = json!([
            asset_name_fact(asset),
            {"key": "asset-type", "value": asset["type"]},
            {"key": "review-id", "value": review_id},
            {"key": "automated-status", "value": asset["classification"]["moderation"]["decision"]},
            {"key": "review-reason", "value": "reported"},
            {"key": "uncertain-categories", "value": []},
        ]);
        self.push_event(
            "asset.review-requested",
            "low",
            asset,
            api_key_actor(),
            facts,
        );
    }

    /// `asset.reported`, like the API: a report from a `reported` history `entry`.
    fn record_reported(&mut self, asset: &Value, entry: &Value) {
        let facts = json!([
            asset_name_fact(asset),
            {"key": "asset-type", "value": asset["type"]},
            {"key": "review-id", "value": entry["reviewId"]},
            {"key": "note", "value": entry["note"]},
            {"key": "reporter-id", "value": entry["reporterId"]},
        ]);
        self.push_event("asset.reported", "low", asset, api_key_actor(), facts);
    }

    /// Adds an event `actor` caused to the feed, as the API records it.
    fn push_event(
        &mut self,
        event_type: &str,
        severity: &str,
        asset: &Value,
        actor: Value,
        facts: Value,
    ) {
        let now = self.now();
        let sequence = self.next_asset_sequence(text(&asset["id"]));
        let event = json!({
            "id": self.create_id("evt"), "projectId": self.options.project_id, "type": event_type,
            "severity": severity, "title": event_type, "description": null,
            "resource": {
                "kind": "asset",
                "id": asset["id"],
                "externalId": asset.get("externalId").cloned().unwrap_or(Value::Null),
                "sequence": sequence,
            },
            "actor": actor, "facts": facts, "createdAt": now,
        });
        self.storage.events.push(event);
    }

    /// Removes an asset's content like the API: the record and report stay; stored content,
    /// extracted text, metadata, the rendered file and the preview go. Content already removed keeps its reason, and an
    /// `asset.content-removed` event is recorded either way, with the `batch-id` fact of the
    /// batch that removed it, if any.
    fn remove_content(&mut self, mut asset: Value, now: u64, batch_id: Option<&str>) -> Value {
        let id = text(&asset["id"]).to_owned();
        self.storage.content.remove(&id);
        if asset["content"]["status"] != "removed" {
            let content = section(&mut asset, "content");
            content.insert("status".into(), "removed".into());
            content.insert("removalReason".into(), "requested".into());
            content.insert("updatedAt".into(), now.into());
            content.insert("extractedText".into(), Value::Null);
            content.insert("maskedText".into(), Value::Null);
            content.insert("metadata".into(), Value::Null);
            asset["updatedAt"] = now.into();
            append_history(
                &mut asset,
                [json!({
                    "type": "content-removed", "at": now,
                    "actor": history_actor(api_key_actor()), "reason": "requested",
                })],
            );
        }
        set_rendering(section(&mut asset, "content"), (Value::Null, Value::Null));
        asset["context"] = Value::Null;
        self.storage.assets.insert(id, asset.clone());
        self.record_lifecycle_event("asset.content-removed", &asset, api_key_actor(), batch_id);
        asset
    }

    /// Deletes an asset, its stored child assets and their content.
    fn delete_asset_tree(&mut self, id: &str) {
        let mut deleting = vec![id.to_owned()];
        let mut index = 0;
        while index < deleting.len() {
            let parent = deleting[index].clone();
            for (child, asset) in &self.storage.assets {
                if asset["parentId"] == parent.as_str() && !deleting.contains(child) {
                    deleting.push(child.clone());
                }
            }
            index += 1;
        }
        for id in deleting {
            self.storage.assets.remove(&id);
            self.storage.content.remove(&id);
            self.uploads.remove(&id);
        }
    }

    /// Like the API (deleteOrTrashAsset): into the project's trash with its child assets,
    /// recording `asset.trashed`; or for good, recording `asset.deleted` with the asset as it
    /// was, when `permanent` asks for it or the project keeps no trash (`trashRetentionDays` 0).
    /// Returns the trashed asset, or `null` once it is deleted for good.
    fn delete_or_trash(
        &mut self,
        asset: Value,
        now: u64,
        batch_id: Option<&str>,
        permanent: bool,
    ) -> Value {
        let keeps_no_trash = self.full_settings()["trashRetentionDays"] == 0;
        if permanent || keeps_no_trash {
            self.delete_asset_tree(text(&asset["id"]));
            self.unlink_deleted_version(&asset, now);
            self.record_lifecycle_event("asset.deleted", &asset, api_key_actor(), batch_id);
            return Value::Null;
        }
        let trashed = self.set_trashed_at(&asset, now.into(), now);
        self.record_lifecycle_event("asset.trashed", &trashed, api_key_actor(), batch_id);
        trashed
    }

    /// Brings a trashed asset back with its child assets, recording `asset.restored`.
    fn restore_trashed(&mut self, asset: &Value, now: u64, batch_id: Option<&str>) -> Value {
        let restored = self.set_trashed_at(asset, Value::Null, now);
        self.record_lifecycle_event("asset.restored", &restored, api_key_actor(), batch_id);
        restored
    }

    /// Sets `trashedAt` on the asset and its child assets, theirs and so on, as the API's trash
    /// does. Returns the asset as stored.
    fn set_trashed_at(&mut self, asset: &Value, trashed_at: Value, now: u64) -> Value {
        let ids = self.asset_tree(asset);
        for id in &ids {
            if let Some(stored) = self.storage.assets.get_mut(id) {
                stored["trashedAt"] = trashed_at.clone();
                stored["updatedAt"] = now.into();
            }
        }
        self.storage.assets[&ids[0]].clone()
    }

    /// Files the asset and every asset extracted from it, at any depth, in `folder`. Returns the
    /// asset as stored.
    fn move_with_children(&mut self, asset: &Value, folder: Value, now: u64) -> Value {
        let ids = self.asset_tree(asset);
        for id in &ids {
            if let Some(stored) = self.storage.assets.get_mut(id) {
                stored["folderId"] = folder.clone();
                stored["updatedAt"] = now.into();
            }
        }
        self.storage.assets[&ids[0]].clone()
    }

    /// The IDs of the asset, first, and its child assets, theirs and so on.
    fn asset_tree(&self, asset: &Value) -> Vec<String> {
        let mut ids = vec![text(&asset["id"]).to_owned()];
        let mut index = 0;
        while index < ids.len() {
            let parent = ids[index].clone();
            for (child, other) in &self.storage.assets {
                if other["parentId"] == parent.as_str() && !ids.contains(child) {
                    ids.push(child.clone());
                }
            }
            index += 1;
        }
        ids
    }

    /// The asset an upload with `returnExisting` returns instead of being stored, if there is one.
    /// `whole` is `false` for a multipart part or a bundle, which can't ask for it.
    fn find_existing_asset(
        &self,
        options: &Map<String, Value>,
        whole: bool,
    ) -> Outcome<Option<Value>> {
        let return_existing = match options.get("returnExisting") {
            None | Some(Value::Null) => false,
            Some(Value::Bool(return_existing)) => *return_existing,
            sent => return Err(validation(IssueCode::InvalidType, "returnExisting", sent)),
        };
        // A bundle's sub-asset is refused for it by `join_bundle`.
        if !return_existing || options.get("parentId").is_some_and(|id| !id.is_null()) {
            return Ok(None);
        }
        let external_id = options
            .get("externalId")
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty());
        let overwrite = options.get("overwrite") == Some(&Value::Bool(true));
        match external_id {
            Some(external_id) if whole && !overwrite => {
                Ok(self.external_id_holder(external_id, None).cloned())
            }
            _ => {
                let mut failure = fail(
                    ErrorCode::ValidationInvalidRequest,
                    "returnExisting needs an externalId, and one whole upload that isn't an overwrite",
                );
                failure.details = json!({ "field": "returnExisting" });
                Err(failure)
            }
        }
    }

    /// The `externalId` and `versionExternalId` an upload is stored with, as the API resolves
    /// them (resolveOverwriteExternalId): `overwrite` needs `externalId`
    /// (`validation/invalid-request` naming the field); without `overwrite`, an external ID
    /// another asset holds is `asset/duplicate-external-id`; with it, that external ID is only
    /// claimed, for [`settle_version`](Self::settle_version) to take over once the upload is
    /// approved.
    fn resolve_overwrite_external_id(
        &self,
        options: &Map<String, Value>,
    ) -> Outcome<(Value, Value)> {
        let overwrite = match options.get("overwrite") {
            None | Some(Value::Null) => false,
            Some(Value::Bool(overwrite)) => *overwrite,
            sent => return Err(validation(IssueCode::InvalidType, "overwrite", sent)),
        };
        let external_id = options
            .get("externalId")
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty());
        if overwrite && external_id.is_none() {
            let mut failure = fail(
                ErrorCode::ValidationInvalidRequest,
                "overwrite needs the externalId of the asset to replace",
            );
            failure.details = json!({ "field": "overwrite" });
            return Err(failure);
        }
        let Some(external_id) = external_id else {
            return Ok((
                options.get("externalId").cloned().unwrap_or(Value::Null),
                Value::Null,
            ));
        };
        if !overwrite {
            self.check_external_id(external_id, None)?;
            return Ok((external_id.into(), Value::Null));
        }
        let held = self.external_id_holder(external_id, None).is_some();
        Ok(if held {
            (Value::Null, external_id.into())
        } else {
            (external_id.into(), Value::Null)
        })
    }

    /// Like the API (settleAssetVersion), after every decision: an overwrite upload still
    /// claiming its external ID takes it over once it is approved (allowed or limited, and not
    /// held for a person to decide). The earlier holder gives it up, keeping
    /// `versionExternalId` and recording `replacedByAssetId` and `asset.replaced`; the new asset
    /// records `previousAssetId`. A refused upload keeps waiting, so a reviewer who later allows
    /// it moves the external ID then. Returns the asset as stored.
    fn settle_version(&mut self, asset: Value) -> Value {
        let moderation = &asset["classification"]["moderation"];
        let claiming = asset["versionExternalId"].is_string()
            && asset["externalId"].is_null()
            && asset["previousAssetId"].is_null()
            && asset["replacedByAssetId"].is_null()
            && asset["parentId"].is_null()
            && asset["trashedAt"].is_null();
        let held = matches!(
            moderation["pendingReview"]["reason"].as_str(),
            Some("held" | "uncertain")
        );
        let approved = matches!(moderation["decision"].as_str(), Some("allowed" | "limited"))
            && !held
            && !face_rule_unmet(&asset);
        if !claiming || !approved || asset["content"]["status"] == "removed" {
            return asset;
        }
        let external_id = asset["versionExternalId"].clone();
        let id = text(&asset["id"]).to_owned();
        let now = self.now();
        let previous = self
            .external_id_holder(text(&external_id), Some(id.as_str()))
            .cloned();
        if let Some(previous) = &previous {
            let stored = self
                .storage
                .assets
                .get_mut(text(&previous["id"]))
                .expect("stored asset");
            stored["externalId"] = Value::Null;
            stored["versionExternalId"] = external_id.clone();
            stored["replacedByAssetId"] = id.as_str().into();
            stored["updatedAt"] = now.into();
        }
        let stored = self.storage.assets.get_mut(&id).expect("stored asset");
        stored["externalId"] = external_id;
        stored["previousAssetId"] = previous
            .as_ref()
            .map_or(Value::Null, |previous| previous["id"].clone());
        stored["updatedAt"] = now.into();
        let current = stored.clone();
        if let Some(mut previous) = previous {
            // Recorded from the holder as it was, so the event's resource keeps its external ID.
            previous["replacedByAssetId"] = id.as_str().into();
            self.record_lifecycle_event("asset.replaced", &previous, automated_actor(), None);
        }
        current
    }

    /// `POST /assets/:assetId/rollback`, as the API makes an earlier version current again
    /// (rollbackAssetVersion): the versions after it leave the chain as standalone assets without
    /// an external ID, and it takes the external ID back. The current version is returned as it is.
    fn rollback_version(&mut self, asset: Value, now: u64) -> Outcome<Value> {
        if !asset["externalId"].is_null() && asset["replacedByAssetId"].is_null() {
            return Ok(asset);
        }
        let not_restorable = |reason: &str| {
            let mut failure = fail(
                ErrorCode::AssetVersionNotRestorable,
                "This version can't be made current",
            );
            failure.details = json!({ "reason": reason });
            failure
        };
        let external_id = text(&asset["versionExternalId"]).to_owned();
        if asset["replacedByAssetId"].is_null() || external_id.is_empty() {
            return Err(not_restorable("not-a-version"));
        }
        if asset["content"]["status"] == "removed" {
            return Err(not_restorable("content-removed"));
        }
        let moderation = &asset["classification"]["moderation"];
        let held = matches!(
            moderation["pendingReview"]["reason"].as_str(),
            Some("held" | "uncertain")
        );
        if !matches!(moderation["decision"].as_str(), Some("allowed" | "limited"))
            || held
            || face_rule_unmet(&asset)
        {
            return Err(not_restorable("not-approved"));
        }
        let id = text(&asset["id"]).to_owned();
        let mut holder = None;
        let mut seen = HashSet::from([id.clone()]);
        let mut next = text(&asset["replacedByAssetId"]).to_owned();
        while let Some(newer) = self.storage.assets.get_mut(&next) {
            if !seen.insert(next.clone()) {
                break;
            }
            if newer["externalId"] == external_id.as_str() && newer["trashedAt"].is_null() {
                holder = Some(newer.clone());
            }
            next = text(&newer["replacedByAssetId"]).to_owned();
            newer["externalId"] = Value::Null;
            newer["versionExternalId"] = Value::Null;
            newer["previousAssetId"] = Value::Null;
            newer["replacedByAssetId"] = Value::Null;
            newer["updatedAt"] = now.into();
        }
        let stored = self.storage.assets.get_mut(&id).expect("stored asset");
        stored["externalId"] = external_id.into();
        stored["versionExternalId"] = Value::Null;
        stored["replacedByAssetId"] = Value::Null;
        stored["updatedAt"] = now.into();
        let current = stored.clone();
        if let Some(mut holder) = holder {
            // Recorded from the holder as it was, so the event's resource keeps its external ID.
            holder["replacedByAssetId"] = id.as_str().into();
            self.record_lifecycle_event("asset.replaced", &holder, api_key_actor(), None);
        }
        Ok(current)
    }

    /// Keeps a version chain whole when a version is deleted for good, as the API does
    /// (unlinkDeletedVersion): its newer version now replaces its older one.
    fn unlink_deleted_version(&mut self, asset: &Value, now: u64) {
        if let Some(older) = asset["previousAssetId"].as_str() {
            if let Some(older) = self.storage.assets.get_mut(older) {
                older["replacedByAssetId"] = asset["replacedByAssetId"].clone();
                older["updatedAt"] = now.into();
            }
        }
        if let Some(newer) = asset["replacedByAssetId"].as_str() {
            if let Some(newer) = self.storage.assets.get_mut(newer) {
                newer["previousAssetId"] = asset["previousAssetId"].clone();
                newer["updatedAt"] = now.into();
            }
        }
    }

    /// `GET /assets/:assetId/versions`, as the API lists them (listAssetVersions): newest first,
    /// from the version holding the external ID back through each one it replaced. `cursor` is
    /// the ID of the next, older version, as `nextCursor` gave it; an unknown one gives an empty
    /// page.
    fn list_versions(&self, asset: &Value, q: &HashMap<String, String>) -> Outcome<Value> {
        let size = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
        let in_project = |id: &Value| {
            id.as_str()
                .and_then(|id| self.owned(&self.storage.assets, id))
        };
        let mut next = match q.get("cursor") {
            Some(cursor) => in_project(&Value::from(cursor.as_str())),
            None => {
                let mut newest = asset;
                let mut seen = vec![text(&asset["id"]).to_owned()];
                while let Some(newer) = in_project(&newest["replacedByAssetId"]) {
                    if seen.iter().any(|id| newer["id"] == id.as_str()) {
                        break;
                    }
                    seen.push(text(&newer["id"]).to_owned());
                    newest = newer;
                }
                Some(newest)
            }
        };
        let mut items: Vec<Value> = Vec::new();
        let seen =
            |items: &[Value], asset: &Value| items.iter().any(|item| item["id"] == asset["id"]);
        while let Some(version) = next {
            if items.len() >= size || seen(&items, version) {
                break;
            }
            items.push(version.clone());
            next = in_project(&version["previousAssetId"]);
        }
        let next_cursor = next
            .filter(|version| !seen(&items, version))
            .map_or(Value::Null, |version| version["id"].clone());
        Ok(json!({ "items": items, "hasMore": !next_cursor.is_null(), "nextCursor": next_cursor }))
    }

    /// `POST /projects/:id/assets/batch`: the schema (1 to 500 asset IDs, a known operation and
    /// the one argument it takes: `tags` for `add-tags` and `remove-tags`, `folderId` for `move`,
    /// `metadata` for `update-metadata`, and no other), the target folder of a `move` and every
    /// asset are checked before anything changes (a child asset named to `delete` or `restore` is
    /// `asset/child-not-deletable` and to `move` `asset/child-not-movable`), then the operation is applied at once, in request order,
    /// instead of in the background, and the response names the batch. `delete` trashes or
    /// deletes each asset as `assets.delete` does, `delete-permanently` deletes each for good as
    /// `assets.delete` with `permanent` does, `restore` restores each trashed one and skips the
    /// others, `auto-tag` has each ask for automatic tagging ([`Self::request_auto_tagging`]), and
    /// `remove-content` removes the content; each event they record carries the batch's
    /// `batch-id` fact. The edits and `auto-tag` record no events. Mock assets carry no safety
    /// holds.
    fn batch(&mut self, body: Map<String, Value>, now: u64) -> Outcome<Value> {
        let unique = check_asset_ids(
            body.get("assetIds"),
            "assetIds",
            crate::ASSET_BATCH_MAX_ASSETS,
        )?;
        let operation = match body.get("operation").and_then(Value::as_str) {
            Some(
                operation @ ("delete" | "delete-permanently" | "restore" | "remove-content"
                | "add-tags" | "remove-tags" | "move" | "set-visibility"
                | "update-metadata" | "auto-tag"),
            ) => operation.to_owned(),
            _ => {
                return Err(validation(
                    IssueCode::InvalidValue,
                    "operation",
                    body.get("operation"),
                ))
            }
        };
        let tags = check_batch_tags(body.get("tags"))?;
        let folder_id = match body.get("folderId") {
            None | Some(Value::Null) => None,
            Some(Value::String(folder)) if discussions::is_id(folder, "fldr") => {
                Some(folder.clone())
            }
            Some(Value::String(_)) => {
                return Err(validation(
                    IssueCode::InvalidFormat,
                    "folderId",
                    body.get("folderId"),
                ))
            }
            sent => return Err(validation(IssueCode::InvalidType, "folderId", sent)),
        };
        let visibility = match body.get("visibility") {
            None => None,
            Some(Value::String(vis)) if vis == "public" || vis == "private" => Some(vis.clone()),
            sent => return Err(validation(IssueCode::InvalidValue, "visibility", sent)),
        };
        let metadata = match body.get("metadata") {
            None => None,
            Some(sent @ Value::Null) => {
                return Err(validation(IssueCode::InvalidValue, "metadata", Some(sent)));
            }
            Some(sent) => {
                self.assert_valid_metadata(Some(sent))?;
                let normalized = normalize_metadata(sent);
                if normalized.is_empty() {
                    return Err(validation(
                        IssueCode::TooSmall,
                        "metadata",
                        body.get("metadata"),
                    ));
                }
                Some(normalized)
            }
        };
        // Like the API's schema, each operation takes the one argument it needs and no other.
        let needed = match operation.as_str() {
            "add-tags" | "remove-tags" => Some("tags"),
            "move" => Some("folderId"),
            "set-visibility" => Some("visibility"),
            "update-metadata" => Some("metadata"),
            _ => None,
        };
        if let Some(needed) = needed.filter(|needed| !body.contains_key(*needed)) {
            return Err(validation(IssueCode::InvalidValue, needed, None));
        }
        for field in ["tags", "folderId", "visibility", "metadata"] {
            if Some(field) != needed && body.contains_key(field) {
                return Err(validation(IssueCode::InvalidValue, field, body.get(field)));
            }
        }
        if let Some(folder) = &folder_id {
            self.folder(folder)?;
        }
        let mut assets = Vec::with_capacity(unique.len());
        // Like the API, only restoring and deleting for good see assets in the trash, and both
        // need `assets:trash`: deleting for good bypasses the trash, so wherever the asset is.
        let include_trashed = matches!(operation.as_str(), "delete-permanently" | "restore");
        for id in &unique {
            let asset = self.own_asset(id, include_trashed)?;
            if include_trashed {
                self.require_grant("assets:trash", text(&asset["folderId"]))?;
            }
            if operation == "set-visibility" {
                self.require_grant("assets:share", text(&asset["folderId"]))?;
            }
            // A child is part of its parent's one decision: deleted and restored only with it.
            if matches!(
                operation.as_str(),
                "delete" | "delete-permanently" | "restore"
            ) && !asset["parentId"].is_null()
            {
                return Err(fail(
                    ErrorCode::AssetChildNotDeletable,
                    "Child assets are deleted and restored with the asset they were extracted from",
                ));
            }
            if operation == "move" && !asset["parentId"].is_null() {
                return Err(fail(
                    ErrorCode::AssetChildNotMovable,
                    "Child assets move with the asset they were extracted from",
                ));
            }
            assets.push(asset.clone());
        }
        let batch_id = self.create_id("batch");
        let asset_count = assets.len();
        for mut asset in assets {
            match operation.as_str() {
                "delete" => {
                    self.delete_or_trash(asset, now, Some(&batch_id), false);
                }
                "delete-permanently" => {
                    self.delete_or_trash(asset, now, Some(&batch_id), true);
                }
                "auto-tag" => self.request_auto_tagging(asset, now),
                "restore" => {
                    // Like the API, an asset whose externalId a live asset holds stays in the trash.
                    let taken = self
                        .external_id_holder(text(&asset["externalId"]), Some(text(&asset["id"])))
                        .is_some();
                    if !asset["trashedAt"].is_null() && !taken {
                        self.restore_trashed(&asset, now, Some(&batch_id));
                    }
                }
                "remove-content" => {
                    self.remove_content(asset, now, Some(&batch_id));
                }
                "move" => {
                    // Its children move with it.
                    let folder = folder_id.as_deref().map_or(Value::Null, Value::from);
                    self.move_with_children(&asset, folder, now);
                }
                edit => {
                    if batch_edit(
                        &mut asset,
                        edit,
                        &tags,
                        visibility.as_deref(),
                        metadata.as_ref(),
                    ) {
                        asset["updatedAt"] = now.into();
                        self.storage
                            .assets
                            .insert(text(&asset["id"]).to_owned(), asset);
                    }
                }
            }
        }
        Ok(json!({ "batchId": batch_id, "status": "queued", "assetCount": asset_count }))
    }

    /// The `auto-tag` batch operation, like the API's requestAutoTagging: an asset not described
    /// yet asks for automatic tagging from now on (its processing options'
    /// `features.autoTagging.enabled`) and is tagged in place, as [`with_auto_tags`] tags an
    /// upload once it is decided; one still undecided stays `pending` until then. A child asset,
    /// or one already described, is left as it is.
    fn request_auto_tagging(&mut self, mut asset: Value, now: u64) {
        let described = asset["autoTaggingStatus"] == "done"
            || asset["autoTags"]
                .as_array()
                .is_some_and(|tags| !tags.is_empty());
        if !asset["parentId"].is_null() || described {
            return;
        }
        let id = text(&asset["id"]).to_owned();
        let options = self
            .processing_options
            .entry(id.clone())
            .or_insert_with(|| json!({}));
        if !options.is_object() {
            *options = json!({});
        }
        if !options["features"].is_object() {
            options["features"] = json!({});
        }
        options["features"]["autoTagging"] = json!({ "enabled": true });
        asset["autoTaggingStatus"] = "pending".into();
        if !asset["classification"]["moderation"]["decision"].is_null() {
            with_auto_tags(&mut asset);
        }
        asset["updatedAt"] = now.into();
        self.storage.assets.insert(id, asset);
    }

    /// Adds an `asset.deleted`, `asset.trashed`, `asset.restored`, `asset.replaced` (with the
    /// `replaced-by-asset-id` fact naming the asset's `replacedByAssetId`), `asset.content-removed`
    /// or `asset.retried` event `actor` caused, like the API, with the `batch-id` fact of the
    /// batch that caused it, if any.
    fn record_lifecycle_event(
        &mut self,
        event_type: &str,
        asset: &Value,
        actor: Value,
        batch_id: Option<&str>,
    ) {
        let mut name = json!({"key": "asset-name", "value": asset["name"]});
        // A deleted asset has no portal page to link to.
        if event_type != "asset.deleted" {
            name["url"] = format!("https://calmlens.com/go/asset/{}", text(&asset["id"])).into();
        }
        let mut facts = vec![name, json!({"key": "asset-type", "value": asset["type"]})];
        if let Some(batch_id) = batch_id {
            facts.push(json!({"key": "batch-id", "value": batch_id}));
        }
        if event_type == "asset.replaced" {
            let newer = &asset["replacedByAssetId"];
            facts.push(json!({
                "key": "replaced-by-asset-id", "value": newer,
                "url": format!("https://calmlens.com/go/asset/{}", text(newer)),
            }));
        }
        self.push_event(event_type, "low", asset, actor, facts.into());
    }

    pub(super) fn handle(
        &mut self,
        method: &Method,
        url: &reqwest::Url,
        headers: &HeaderMap,
        raw: &[u8],
    ) -> crate::Result<MockResponse> {
        if self.options.complete_processing {
            self.complete_queued().map_err(Failure::into_error)?;
        }
        let cdn = under(url, &self.options.cdn_base_url);
        let Some(rest) = cdn.or_else(|| under(url, &self.options.api_base_url)) else {
            return Ok(unknown_route().response());
        };
        let parts: Vec<String> = rest
            .split('/')
            .filter(|part| !part.is_empty())
            .map(percent_decode)
            .collect();
        let mut query = HashMap::new();
        for (key, value) in url.query_pairs().into_owned() {
            query.entry(key).or_insert(value);
        }
        if cdn.is_some() {
            let raw_parts: Vec<&str> = rest.split('/').filter(|part| !part.is_empty()).collect();
            let response = self.serve(&parts, &raw_parts, &query, headers);
            return Ok(if method == Method::HEAD {
                response.body(Vec::new())
            } else {
                response
            });
        }
        if header(headers, "x-api-key") != self.options.api_key {
            return Ok(fail(ErrorCode::ApiKeyInvalid, "The API key is invalid").response());
        }
        let content_type = header(headers, "content-type");
        let is_json = content_type == "application/json";
        let operation = self.operation(method, url, headers, raw);
        // Every write (POST, PUT, PATCH or DELETE) reads the header, as the API's do; reads
        // ignore it entirely.
        let raw_key = headers
            .get("idempotency-key")
            .filter(|_| *method != Method::GET && *method != Method::HEAD);
        // A key that is not ASCII text reads as invalid, not as missing. HTTP stacks trim header
        // values, so the API sees the key without surrounding whitespace.
        let key = raw_key.map_or("", |value| {
            value
                .to_str()
                .unwrap_or("\u{0}")
                .trim_matches([' ', '\t', '\r', '\n'])
        });
        // Like the API, raw uploads are compared by query, content type and length, not bytes,
        // and an upload form by its options and query (which declares its size), not its body.
        let form = (!header(headers, "x-calmlens-upload").is_empty()
            && !url.path().ends_with("/parts"))
        .then(|| read_upload_form(content_type, raw).ok())
        .flatten();
        let fingerprint = format!(
            "{method}\n{}\n{}\n{}\n{}\n{}",
            url.path(),
            url.query().unwrap_or(""),
            if form.is_some() {
                "multipart/form-data"
            } else {
                content_type
            },
            if form.is_some() { 0 } else { raw.len() },
            match &form {
                Some(form) => form.options.as_str().into(),
                None if is_json => String::from_utf8_lossy(raw),
                None => "".into(),
            }
        );
        // A first part's replay-only check sends the original options with an empty file: it
        // reads the asset that key started, as it is now, and never starts an upload.
        let replay_only = header(headers, "idempotency-replay-only") == "true";
        if replay_only
            && (raw_key.is_none()
                || header(headers, "x-calmlens-upload") != "part"
                || form.is_none()
                || query.get("partNumber").map(String::as_str) != Some("1"))
        {
            return Ok(invalid("A replay-only check must be an upload's first part").response());
        }
        if raw_key.is_some() {
            if !valid_idempotency_key(key) {
                return Ok(
                    fail(ErrorCode::IdempotencyInvalidKey, "Invalid Idempotency-Key").response(),
                );
            }
            if let Some((saved, response)) = self.replays.get(key) {
                if *saved != fingerprint {
                    return Ok(fail(
                        ErrorCode::IdempotencyKeyReused,
                        "Idempotency-Key used for another request",
                    )
                    .response());
                }
                if replay_only {
                    let id = serde_json::from_slice::<Value>(&response.body)
                        .ok()
                        .and_then(|saved| saved["id"].as_str().map(str::to_owned));
                    return Ok(match id.and_then(|id| self.storage.assets.get(&id)) {
                        Some(asset) => MockResponse::json(200, self.publish(asset.clone()))
                            .header("idempotent-replayed", "true"),
                        None => MockResponse::new(204),
                    });
                }
                return Ok(response.clone().header("idempotent-replayed", "true"));
            }
        }
        if replay_only {
            return Ok(MockResponse::new(204));
        }
        // Raw uploads carry their content's own type, which may be JSON: only other requests
        // have a JSON body.
        let raw_upload = matches!(header(headers, "x-calmlens-upload"), "content" | "part");
        let body = if is_json && !raw_upload && !raw.is_empty() {
            match serde_json::from_slice::<Value>(raw) {
                Ok(Value::Object(body)) => body,
                _ => return Ok(invalid("The body is not a JSON object").response()),
            }
        } else {
            Map::new()
        };
        // Like the API: a new folder, hash list, entry, policy, domain or thread is 201 Created, a queued batch 202
        // Accepted. Adding a hash a list already holds returns the entry with 200.
        let entries = self.storage.hash_list_entries.len();
        self.created_review = false;
        let outcome = self.dispatch(method, &parts, &query, body, raw, headers);
        let status = match operation {
            Some(
                "folders.create"
                | "hashLists.create"
                | "policies.create"
                | "lenses.create"
                | "domains.create"
                | "sharedPages.create"
                | "threads.create"
                | "uploaders.create"
                | "metadataFields.create",
            ) => 201,
            Some("hashLists.addEntry") if self.storage.hash_list_entries.len() > entries => 201,
            // A new review; the one already waiting is 200.
            Some("assets.requestReview") if self.created_review => 201,
            Some("assets.batch") => 202,
            _ => 200,
        };
        match outcome {
            Ok(value) => {
                let response = MockResponse::json(status, self.publish(value));
                if !key.is_empty() {
                    self.replays
                        .insert(key.to_owned(), (fingerprint, response.clone()));
                }
                Ok(response)
            }
            // An error a `moderate` callback returned fails the request as it is.
            Err(Failure {
                raised: Some(error),
                ..
            }) => Err(error),
            Err(failure) => Ok(failure.for_operation(operation).response()),
        }
    }

    fn dispatch(
        &mut self,
        method: &Method,
        parts: &[String],
        q: &HashMap<String, String>,
        body: Map<String, Value>,
        raw: &[u8],
        headers: &HeaderMap,
    ) -> Outcome<Value> {
        let now = self.now();
        let method = method.as_str();
        match parts {
            [scope, project, route @ ..] if scope == "projects" && !route.is_empty() => {
                if *project != self.options.project_id {
                    return Err(fail(
                        ErrorCode::ApiKeyProjectMismatch,
                        "This API key belongs to a different project",
                    ));
                }
                match (method, route.join("/").as_str()) {
                    ("GET", "events") => self.list_events(q),
                    ("PUT", "lenses") => self.ensure_lenses(body, now),
                    ("GET", "lenses") => self.list_lenses(q),
                    ("POST", "lenses") => self.create_lens(body, now),
                    ("GET", "folders") => self.list_folders(q),
                    ("POST", "folders") => self.create_folder(body, now),
                    ("GET", "hash-lists") => {
                        // Like the API: newest first unless sort says otherwise, 50 to a page.
                        let size = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
                        let ordering = cursor_ordering(q, NEWEST_FIRST)?;
                        let lists = self.own_hash_lists().collect();
                        let scope = json!(["hash-lists", self.options.project_id]).to_string();
                        keyset_page(lists, &ordering, q.get("cursor"), &scope, size)
                    }
                    ("POST", "hash-lists") => self.create_hash_list(body, now),
                    ("GET", "authors") => self.list_authors(q),
                    ("POST", "discussion-imports") => {
                        self.import_discussions(&self.options.project_id.clone(), body)
                    }
                    ("GET", "threads") => self.list_threads(&self.options.project_id, q),
                    ("POST", "threads") => self.create_thread(&body, now),
                    ("GET", "posts") => self.list_posts(&self.options.project_id, q),
                    ("GET", "domains") => self.list_domains(q),
                    ("POST", "domains") => self.create_domain(body, now),
                    ("GET", "shared-pages") => self.list_shared_pages(q, now),
                    ("POST", "shared-pages") => self.create_shared_page(body, now),
                    ("GET", _) if matches!(route, [authors, _, signals] if authors == "authors" && signals == "signals") => {
                        self.list_author_signals(&route[1], q)
                    }
                    ("GET", _) if matches!(route, [authors, _, export] if authors == "authors" && export == "export") => {
                        self.export_author(&route[1])
                    }
                    // The mock keeps no pictures, so there is none to remove.
                    ("DELETE", _) if matches!(route, [authors, _, avatar] if authors == "authors" && avatar == "avatar") =>
                    {
                        let index = self.author_index(&route[1])?;
                        Ok(self.author_json(&self.storage.authors[index]))
                    }
                    ("PATCH", _) if matches!(route, [authors, _, profile] if authors == "authors" && profile == "profile") => {
                        self.update_author_profile(&route[1], body)
                    }
                    // The mock keeps no comments sessions, so there is none to end.
                    ("DELETE", _) if matches!(route, [authors, _, sessions] if authors == "authors" && sessions == "sessions") =>
                    {
                        self.author_index(&route[1])?;
                        Ok(json!({}))
                    }
                    (_, _) if matches!(route, [authors, _] if authors == "authors") => {
                        self.author_route(method, &route[1], body, now)
                    }
                    ("GET", "assets") => self.list_assets(q),
                    ("GET", "assets/search") => self.search(q),
                    ("GET", _) if matches!(route, [assets, by, _] if assets == "assets" && by == "by-external-id") => {
                        self.find_by_external_id(&route[2])
                    }
                    ("POST", "assets/batch") => self.batch(body, now),
                    (_, "policy") => self.project_policy_route(method, body),
                    ("GET", "uploaders") => self.list_uploaders(q),
                    ("POST", "uploaders") => self.create_uploader(&body, now),
                    ("PUT", "uploaders") => self.ensure_uploaders(&body, now),
                    ("GET", "settings") => Ok(self.project_settings_json()),
                    ("GET", "usage") => self.retrieve_project_usage(q, now),
                    ("PUT", "settings") => self.update_project_settings(&body),
                    ("PATCH", "settings") => self.patch_project_settings(&body),
                    ("GET", "metadata-fields") => Ok(self.metadata_fields_json()),
                    ("POST", "metadata-fields") => self.create_metadata_field(&body),
                    ("PUT", "metadata-fields") => self.ensure_metadata_fields(&body),
                    ("GET", _) if matches!(route, [fields, _] if fields == "metadata-fields") => {
                        self.retrieve_metadata_field(&route[1])
                    }
                    ("PATCH", _) if matches!(route, [fields, _] if fields == "metadata-fields") => {
                        self.update_metadata_field(&route[1], &body)
                    }
                    ("DELETE", _) if matches!(route, [fields, _] if fields == "metadata-fields") => {
                        self.delete_metadata_field(&route[1], q)
                    }
                    ("POST", "assets") => self.create_asset(
                        (
                            header(headers, "x-calmlens-upload"),
                            header(headers, "content-type"),
                        ),
                        body,
                        q,
                        raw,
                        now,
                    ),
                    _ => Err(unknown_route()),
                }
            }
            [scope, id, suffix] if scope == "assets" && method == "GET" && suffix == "timeline" => {
                timeline_page(self.own_asset(id, false)?, q)
            }
            [scope, id, suffix]
                if scope == "assets" && method == "POST" && suffix == "decisions" =>
            {
                self.decide_asset(id, body)
            }
            [scope, id, suffix]
                if scope == "assets" && method == "POST" && suffix == "review-requests" =>
            {
                self.request_review(id, body, now)
            }
            [scope, id, suffix @ ..] if scope == "assets" => {
                self.asset_route(method, id, &suffix.join("/"), body, q, raw, now)
            }
            [scope, id, suffix @ ..] if scope == "folders" => {
                self.folder_route(method, id, &suffix.join("/"), body, now)
            }
            [scope, route @ ..] if scope == "policies" => self.policy_route(method, route, q, body),
            [scope, id] if scope == "lenses" => self.lens_route(method, id, body, now),
            [scope, id] if scope == "domains" => self.domain_route(method, id, body, now),
            [scope, id] if scope == "shared-pages" => self.shared_page_route(method, id, body, now),
            [scope, id] if scope == "threads" => self.thread_route(method, id, body),
            [scope, id] if scope == "posts" => self.post_route(method, id, body, now),
            [scope, id, suffix]
                if scope == "posts" && method == "POST" && suffix == "decisions" =>
            {
                self.decide_post(id, &body, now)
            }
            [scope, id] if scope == "uploaders" && method == "GET" => self.retrieve_uploader(id),
            [scope, id] if scope == "uploaders" && method == "PATCH" => {
                self.update_uploader(id, &body, now)
            }
            [scope, id] if scope == "uploaders" && method == "DELETE" => self.delete_uploader(id),
            [scope, id, suffix @ ..] if scope == "hash-lists" => {
                self.hash_list_route(method, id, &suffix.join("/"), body, q, now)
            }
            _ => Err(unknown_route()),
        }
    }

    fn owned<'a>(&self, map: &'a HashMap<String, Value>, id: &str) -> Option<&'a Value> {
        map.get(id)
            .filter(|value| value["projectId"] == self.options.project_id.as_str())
    }
    /// The project's asset with this ID. Like the API (uzeAssetWithAccessOrThrow), an asset in the
    /// trash acts as deleted unless `include_trashed` asks for it: only the trash's own operations
    /// (retrieving with `includeTrashed`, restoring, deleting for good) see it, and they check
    /// `assets:trash` with [`Self::require_grant`].
    fn own_asset(&self, id: &str, include_trashed: bool) -> Outcome<&Value> {
        self.owned(&self.storage.assets, id)
            .filter(|asset| include_trashed || asset["trashedAt"].is_null())
            .ok_or_else(|| fail(ErrorCode::AssetNotFound, "Asset not found"))
    }
    /// `auth/permission-denied` unless the mock API key holds `permission` in `folder`, as the
    /// API's permission check refuses it. The default key has no grants and holds every
    /// permission, as a full-access key does; give it grants to check what a narrower key may do.
    fn require_grant(&self, permission: &str, folder: &str) -> Outcome<()> {
        if self.grants.is_empty() || self.can(folder, &self.options.api_key, permission) {
            return Ok(());
        }
        let mut failure = fail(
            ErrorCode::AuthPermissionDenied,
            &format!("This API key needs {permission} permission for this asset's folder."),
        );
        failure.details = json!({ "permission": permission });
        Err(failure)
    }
    fn folder(&self, id: &str) -> Outcome<&Value> {
        self.owned(&self.storage.folders, id)
            .ok_or_else(|| fail(ErrorCode::FolderNotFound, "Folder not found"))
    }
    fn unique(&self, name: &Value, parent: &Value, exclude: Option<&str>) -> Outcome<()> {
        let taken = self.storage.folders.iter().any(|(id, folder)| {
            Some(id.as_str()) != exclude
                && folder["projectId"] == self.options.project_id.as_str()
                && folder["name"] == *name
                && folder["parentId"] == *parent
        });
        if taken {
            return Err(fail(
                ErrorCode::FolderDuplicateName,
                "A folder with this name already exists in this location",
            ));
        }
        Ok(())
    }
    /// Asks `moderate` how to decide `asset`, with its stored content (the parts in order;
    /// none once the content is removed). A stored asset that does not decode as an [`Asset`]
    /// fails with `sdk/invalid-response` rather than reaching the callback.
    ///
    /// [`Asset`]: crate::models::Asset
    fn decision_for(
        &self,
        asset: &Value,
        trigger: MockModerationTrigger,
        queued: bool,
    ) -> Outcome<MockDecision> {
        let id = text(&asset["id"]);
        let bytes = (asset["content"]["status"] != "removed")
            .then(|| self.storage.content.get(id).map(StoredContent::bytes))
            .flatten();
        let text = bytes
            .as_ref()
            .filter(|_| asset["type"] == "plaintext-document")
            .map(|bytes| String::from_utf8_lossy(bytes).into_owned());
        let typed = serde_json::from_value(self.publish(asset.clone())).map_err(|cause| {
            raised(crate::Error::new(
                ErrorCode::InvalidResponse,
                format!("The stored asset {id} is not a valid asset: {cause}"),
            ))
        })?;
        let input = MockModerationInput {
            asset: typed,
            content: MockModerationContent { bytes, text },
            trigger,
            queued,
        };
        match &self.options.moderate {
            Some(moderate) => moderate(&input).map_err(raised),
            None => Ok(input.default_decision()),
        }
    }

    /// `asset` decided as `decision` says (which must not be `pending`), with its report. Like the
    /// API for an image with nobody in it, a decided image reports the person and face detection
    /// its upload turned on.
    ///
    /// A report made before the decision (see `request_review`) joins the queue under its own
    /// review, reason `reported` with no uncertain categories, also when the decision itself is
    /// sampled or uncertain. The report's review is returned, so its `asset.review-requested`
    /// follows the decision's events. Failed processing or a decision that purged the content
    /// queues none; a report made after the failure joins once a retry decides the asset.
    fn apply_decision(
        &mut self,
        asset: &mut Value,
        decision: &MockDecision,
        now: u64,
    ) -> Option<Value> {
        let id = text(&asset["id"]).to_owned();
        self.apply_findings(asset, decision, now);
        with_auto_tags(asset);
        if matches!(
            decision.status(),
            MockOutcome::Pending | MockOutcome::Failed
        ) {
            // Like the API, failed processing drops a report made before it; one made after it
            // waits for a retry's decision.
            if decision.status() == MockOutcome::Failed {
                self.early_reports.remove(&id);
            }
            return None;
        }
        let early = self.early_reports.remove(&id);
        // The automated decision opens the history; a hash list match can block what the
        // decision allowed.
        let moderation = &asset["classification"]["moderation"];
        let entry = json!({
            "type": "moderated", "at": now, "actor": history_actor(automated_actor()),
            "decision": moderation["automated"]["decision"],
            "source": moderation["automated"]["source"],
            "categories": decision.flagged_categories(),
        });
        // Reports made before the decision stay ahead of it.
        let mut entries = asset["classification"]["moderation"]["history"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let reports = entries
            .iter()
            .take_while(|entry| entry["type"] == "reported")
            .count();
        entries.insert(reports, entry);
        asset["classification"]["moderation"]["history"] = entries.into();
        if let Some(review) = early {
            if asset["classification"]["moderation"]["decision"] == "purged"
                || asset["content"]["status"] == "removed"
            {
                asset["classification"]["moderation"]["pendingReview"] = Value::Null;
                return None;
            }
            // The report's review, also when the decision itself is sampled or uncertain.
            asset["classification"]["moderation"]["pendingReview"] = json!({
                "requestedAt": review["createdAt"], "reason": "reported",
                "uncertainCategories": [],
            });
            self.pending_reviews.insert(id, review.clone());
            append_history(
                asset,
                [json!({
                    "type": "review-requested", "at": now, "actor": history_actor(api_key_actor()),
                    "reviewId": review["id"], "reason": "reported", "uncertainCategories": [],
                })],
            );
            return Some(review);
        }
        // A decision that leaves the asset waiting for human review queues it.
        if let Some(review) = self.pending_review_of(asset) {
            let pending = &asset["classification"]["moderation"]["pendingReview"];
            let entry = json!({
                "type": "review-requested", "at": pending["requestedAt"],
                "actor": history_actor(automated_actor()), "reviewId": review["id"],
                "reason": pending["reason"], "uncertainCategories": pending["uncertainCategories"],
            });
            append_history(asset, [entry]);
        }
        None
    }

    /// Whether an upload asks for automatic tagging: by its own option
    /// (`features.autoTagging.enabled`), else the project's `autoTaggingEnabled`.
    fn asks_for_auto_tagging(&self, processing: &Value) -> bool {
        match &processing["features"]["autoTagging"]["enabled"] {
            Value::Bool(own) => *own,
            _ => self.full_settings()["autoTaggingEnabled"] == true,
        }
    }

    /// The decision's report and the features' findings on a settling asset.
    fn apply_findings(&mut self, asset: &mut Value, decision: &MockDecision, now: u64) {
        let status = decision.status().as_str();
        // Read before the outcome removes content kept only for processing.
        let image = (asset["type"] == "image")
            .then(|| self.stored_bytes(asset))
            .flatten();
        let written = (asset["type"] == "plaintext-document")
            .then(|| self.stored_bytes(asset))
            .flatten()
            .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
            .unwrap_or_default();
        apply_outcome(asset, &mut self.storage.content, status, "policy", now);
        if let Some(report) = decision.report(now) {
            let moderation = &mut asset["classification"]["moderation"];
            for (key, value) in report {
                moderation[key] = value;
            }
        }
        let features = self
            .processing_options
            .get(text(&asset["id"]))
            .map_or(Value::Null, |options| options["features"].clone());
        // Like the API, link detection lists the links in a text asset's own text, read as the API
        // reads them, with no QR codes; links the decision supplies (`with_link_detection`) take
        // their place.
        if asset["type"] == "plaintext-document"
            && asset["classification"]["status"] == "completed"
            && features["linkDetection"]["enabled"] != false
        {
            let links = decision.link_findings().map_or_else(
                || {
                    text_links(&written)
                        .into_iter()
                        .map(|url| json!({"url": url, "source": "text"}))
                        .collect()
                },
                |found| found["links"].clone(),
            );
            asset["classification"]["linkDetection"] =
                json!({"status": "evaluated", "qrCodes": [], "links": links});
        }
        if asset["type"] != "image" || asset["classification"]["status"] != "completed" {
            return;
        }
        if let Some(image) = image {
            self.match_hash_lists(asset, &image);
        }
        // The mock reads nothing in an image: features find only what the decision supplies
        // (`with_ocr`, `with_link_detection`, `with_person_detection`, `with_face_detection`).
        // Like the API, a face has its `ageRange` only when the upload asked for age estimation.
        if features["ocr"]["enabled"] == true {
            let (text, regions) = decision
                .ocr_findings()
                .cloned()
                .unwrap_or((None, json!([])));
            if let Some(text) = text.filter(|_| asset["content"]["status"] == "stored") {
                asset["content"]["extractedText"] = json!({"type": "string", "content": text});
            }
            asset["classification"]["ocr"] = json!({"status": "evaluated", "textRegions": regions});
        }
        let classification = &mut asset["classification"];
        if features["linkDetection"]["enabled"] != false {
            let mut found = decision
                .link_findings()
                .cloned()
                .unwrap_or_else(|| json!({"qrCodes": [], "links": []}));
            found["status"] = json!("evaluated");
            classification["linkDetection"] = found;
        }
        if features["personDetection"]["enabled"] == true {
            let people = decision.person_findings().cloned().unwrap_or(json!([]));
            classification["personDetection"] = json!({"status": "evaluated", "people": people});
        }
        if features["faceDetection"]["enabled"] == true {
            let mut faces = decision.face_findings().cloned().unwrap_or(json!([]));
            if features["faceDetection"]["ageEstimation"] != true {
                for face in faces.as_array_mut().into_iter().flatten() {
                    if let Some(face) = face.as_object_mut() {
                        face.remove("ageRange");
                    }
                }
            }
            let mut result = json!({"status": "evaluated", "faces": faces});
            let rule = &features["faceDetection"]["require"];
            if rule.is_object() {
                apply_face_rule(&mut result, rule);
            }
            classification["faceDetection"] = result;
        }
    }

    /// Like the API, a reply's context references the project's own assets, each read for its
    /// text; only the references CalmLens uses are kept: the most recent
    /// [`CONTEXT_USED_ITEMS`] within [`CONTEXT_USED_CHARACTERS`] characters (Unicode code points),
    /// returned oldest first, the newest always kept. A reference to an asset the project doesn't
    /// have counts for nothing and is listed in `missingItems`, in the order sent. One to an asset
    /// whose content isn't retained fails with `context/content-not-retained` (`details.assetId`),
    /// and, as the API's schema refuses it before any lookup, one that isn't an asset ID with
    /// `validation/invalid-format` at `context.items.<index>.assetId`. `None` when nothing sent
    /// counts and none is missing.
    fn used_context(&self, sent: &ModerationContext) -> Outcome<Option<Value>> {
        let items = &sent.items;
        if let Some(index) = items.iter().position(|item| !is_asset_id(&item.asset_id)) {
            return Err(validation(
                IssueCode::InvalidFormat,
                &format!("context.items.{index}.assetId"),
                Some(&Value::String(items[index].asset_id.clone())),
            ));
        }
        let (mut found, mut missing) = (Vec::new(), Vec::new());
        for item in items {
            let asset = self
                .storage
                .assets
                .get(&item.asset_id)
                .filter(|asset| asset["projectId"] == self.options.project_id.as_str());
            let Some(asset) = asset else {
                missing.push(item.clone());
                continue;
            };
            let retained = self
                .processing_options
                .get(&item.asset_id)
                .is_some_and(|options| options["retainContent"] == true);
            if !retained {
                let mut failure = custom(
                    ErrorCode::ContextContentNotRetained.as_str(),
                    400,
                    "A context item names an asset whose content isn't retained",
                );
                failure.details = json!({ "assetId": item.asset_id });
                return Err(failure);
            }
            found.push((item.clone(), self.context_text(asset).chars().count()));
        }
        let (mut kept, mut characters) = (0, 0);
        for (_, length) in found.iter().rev() {
            if kept == CONTEXT_USED_ITEMS
                || (kept > 0 && characters + length > CONTEXT_USED_CHARACTERS)
            {
                break;
            }
            kept += 1;
            characters += length;
        }
        let used: Vec<&ModerationContextItem> = found[found.len() - kept..]
            .iter()
            .map(|(item, _)| item)
            .collect();
        if used.is_empty() && missing.is_empty() && sent.description.is_none() {
            return Ok(None);
        }
        let mut context = json!({ "items": used });
        if let Some(description) = &sent.description {
            context["description"] = json!(description.trim());
        }
        if !missing.is_empty() {
            context["missingItems"] = json!(missing);
        }
        Ok(Some(context))
    }

    /// An earlier post's text, to the most CalmLens reads of one post: a text asset's own text or
    /// the text found in it, and empty once its content is gone.
    fn context_text(&self, asset: &Value) -> String {
        let text = match self
            .stored_bytes(asset)
            .filter(|_| asset["type"] == "plaintext-document")
        {
            Some(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
            None => match &asset["content"]["extractedText"] {
                extracted if extracted["type"] == "string" => {
                    extracted["content"].as_str().unwrap_or_default().to_owned()
                }
                _ => String::new(),
            },
        };
        text.trim()
            .chars()
            .take(CONTEXT_MAX_ITEM_CHARACTERS)
            .collect()
    }

    /// The text keyword search reads from an asset, like the API: a text asset's own words while
    /// its content is stored, or the text found in it, and empty once its content is gone.
    fn retained_text(&self, asset: &Value) -> String {
        match self.stored_bytes(asset).filter(|_| {
            asset["type"] == "plaintext-document" && asset["content"]["status"] == "stored"
        }) {
            Some(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
            None => match &asset["content"]["extractedText"] {
                extracted if extracted["type"] == "string" => {
                    extracted["content"].as_str().unwrap_or_default().to_owned()
                }
                _ => String::new(),
            },
        }
    }

    /// An asset's stored content, its parts in order, or `None` once it is removed.
    fn stored_bytes(&self, asset: &Value) -> Option<Vec<u8>> {
        if asset["content"]["status"] == "removed" {
            return None;
        }
        let stored = self.storage.content.get(text(&asset["id"]))?;
        Some(stored.bytes())
    }

    /// Gives a decided image its hash and the project's hash list matches, as the API records
    /// them. The mock computes no PDQ hash: an image's `content.perceptualHash` is the SHA-256
    /// of its bytes in lowercase hex, with quality 100, unless `set_perceptual_hash` declared one
    /// for those bytes. An entry matches a hash up to 31 bits away, so different images' SHA-256
    /// stand-ins never match, and an entry taken from an image matches the same bytes at distance
    /// 0. Hashes below quality 50 never match. A match takes its list's action, except that a
    /// block list only flags matches more than 16 bits away; blocking matches come first, then the
    /// closest, at most 10. A block raises an allowed, limited or age-restricted decision to
    /// `blocked` with `source: "hash-list"`, and a flag only records the match.
    fn match_hash_lists(&self, asset: &mut Value, bytes: &[u8]) {
        use sha2::Digest;
        let (hash, quality) = self
            .perceptual_hashes
            .get(bytes)
            .cloned()
            .unwrap_or_else(|| {
                let digest = sha2::Sha256::digest(bytes)
                    .iter()
                    .map(|byte| format!("{byte:02x}"))
                    .collect();
                (digest, 100)
            });
        asset["content"]["perceptualHash"] = hash.as_str().into();
        asset["content"]["perceptualHashQuality"] = quality.into();
        let mut matches: Vec<Value> = if f64::from(quality) < HASH_MATCH_MIN_QUALITY {
            Vec::new()
        } else {
            self.storage
                .hash_list_entries
                .iter()
                .filter(|entry| {
                    entry["quality"]
                        .as_f64()
                        .is_none_or(|quality| quality >= HASH_MATCH_MIN_QUALITY)
                })
                .filter_map(|entry| {
                    let distance = hash_distance(&hash, text(&entry["hash"]))?;
                    if distance > HASH_MATCH_MAX_DISTANCE {
                        return None;
                    }
                    let list = self
                        .own_hash_lists()
                        .find(|list| list["id"] == entry["hashListId"])?;
                    let action = if list["action"] == "block" && distance <= HASH_BLOCK_MAX_DISTANCE
                    {
                        "block"
                    } else {
                        "flag"
                    };
                    Some(json!({
                        "source": "hash-list", "hashListId": entry["hashListId"],
                        "hashListEntryId": entry["id"], "distance": distance, "action": action,
                    }))
                })
                .collect()
        };
        // A stable sort: blocking matches first, then the closest, then in the order the entries
        // were added.
        matches.sort_by_key(|found| (found["action"] != "block", found["distance"].as_u64()));
        matches.truncate(MAX_RECORDED_HASH_MATCHES);
        if matches.is_empty() {
            return;
        }
        let moderation = &mut asset["classification"]["moderation"];
        let raised = matches.iter().any(|found| found["action"] == "block")
            && matches!(
                text(&moderation["decision"]),
                "allowed" | "limited" | "age-restricted"
            );
        if raised {
            moderation["decision"] = "blocked".into();
            moderation["automated"]["decision"] = "blocked".into();
            moderation["automated"]["source"] = "hash-list".into();
        }
        if !moderation["raw"].is_object() {
            moderation["raw"] = json!({});
        }
        moderation["raw"]["hashMatches"] = matches.into();
    }

    /// Stores a processing asset's `decision` and records its events; a `pending` decision
    /// leaves it processing.
    fn settle(&mut self, mut asset: Value, decision: &MockDecision, now: u64) -> Value {
        if decision.status() == MockOutcome::Pending {
            return asset;
        }
        let reported = self.apply_decision(&mut asset, decision, now);
        self.storage
            .assets
            .insert(text(&asset["id"]).to_owned(), asset.clone());
        self.record_processing_events(&asset, decision);
        if let Some(review) = reported {
            self.record_review_requested(&asset, &review["id"]);
        }
        self.settle_version(asset)
    }

    /// Asks `moderate` (unless `decision` is given) and settles a stored processing asset.
    fn moderate_stored(
        &mut self,
        asset: Value,
        trigger: MockModerationTrigger,
        decision: Option<MockDecision>,
        now: u64,
    ) -> Outcome<Value> {
        let decision = match decision {
            Some(decision) => decision,
            None if asset["type"] == "bundle" => self.bundle_decision(&asset, trigger)?,
            None => self.decision_for(&asset, trigger, true)?,
        };
        Ok(self.settle(asset, &decision, now))
    }

    fn bundle_children(&self, bundle_id: &str) -> Vec<Value> {
        let mut children: Vec<Value> = self
            .storage
            .assets
            .values()
            .filter(|asset| {
                asset["projectId"] == self.options.project_id.as_str()
                    && asset["parentId"] == bundle_id
            })
            .cloned()
            .collect();
        children.sort_by(|a, b| {
            (a["createdAt"].as_u64(), text(&a["id"]))
                .cmp(&(b["createdAt"].as_u64(), text(&b["id"])))
        });
        children
    }

    fn complete_bundle_children(&mut self, bundle_id: &str) -> Outcome<()> {
        for child in self.bundle_children(bundle_id) {
            if child["classification"]["status"] == "processing"
                && child["upload"]["status"] == "completed"
            {
                let now = self.now();
                self.moderate_stored(child, MockModerationTrigger::Complete, None, now)?;
            }
        }
        Ok(())
    }

    fn bundle_outcome_rank(status: &str) -> u8 {
        match status {
            "purged" => 6,
            "blocked" => 5,
            "failed" => 4,
            "pending" => 3,
            "age-restricted" => 2,
            "limited" => 1,
            _ => 0,
        }
    }

    fn bundle_decision(
        &self,
        bundle: &Value,
        trigger: MockModerationTrigger,
    ) -> Outcome<MockDecision> {
        let children = self.bundle_children(text(&bundle["id"]));
        if children.is_empty() {
            return self.decision_for(bundle, trigger, true);
        }
        let mut winning = "allowed";
        let mut child_outcomes = Vec::with_capacity(children.len());
        for child in &children {
            let cls_status = text(&child["classification"]["status"]);
            let child_decision = child["classification"]["moderation"]["decision"].as_str();
            let effective = match (cls_status, child_decision) {
                (_, Some("purged")) => "purged",
                (_, Some("blocked")) => "blocked",
                ("failed", _) => "failed",
                ("completed", Some(d)) if d != "pending" => d,
                _ => "pending",
            };
            child_outcomes.push(effective);
            if Self::bundle_outcome_rank(effective) > Self::bundle_outcome_rank(winning) {
                winning = effective;
            }
        }
        let outcome = match winning {
            "purged" => MockOutcome::Purged,
            "blocked" => MockOutcome::Blocked,
            "failed" => return Ok(MockDecision::new(MockOutcome::Failed)),
            "pending" => return Ok(MockDecision::new(MockOutcome::Pending)),
            "age-restricted" => MockOutcome::AgeRestricted,
            "limited" => MockOutcome::Limited,
            _ => MockOutcome::Allowed,
        };
        let mut decision = MockDecision::new(outcome);
        if winning != "allowed" {
            let mut flag_scores: BTreeMap<String, f64> = BTreeMap::new();
            for (child, child_outcome) in children.iter().zip(child_outcomes.iter()) {
                if *child_outcome != winning {
                    continue;
                }
                let moderation = &child["classification"]["moderation"];
                let raw_cats = moderation["raw"]["categories"].as_object();
                if let Some(flagged) = moderation["flaggedCategories"].as_array() {
                    for cat in flagged.iter().filter_map(Value::as_str) {
                        let raw_score = raw_cats
                            .and_then(|cats| cats.get(cat))
                            .and_then(|entry| entry.get("score"))
                            .and_then(Value::as_f64);
                        let score = raw_score.filter(|s| *s >= 0.5).unwrap_or(1.0);
                        flag_scores
                            .entry(cat.to_owned())
                            .and_modify(|prev| {
                                if score > *prev {
                                    *prev = score;
                                }
                            })
                            .or_insert(score);
                    }
                }
            }
            for (cat, score) in flag_scores {
                decision = decision
                    .flag(&cat, score, &[])
                    .map_err(|err| fail(ErrorCode::InvalidArgument, err.message()))?;
            }
        }
        let mut best_regions: BTreeMap<String, (String, String, String, Option<String>)> =
            BTreeMap::new();
        let winning_rank = Self::bundle_outcome_rank(winning);
        for child in &children {
            if let Some(regions) = child["classification"]["moderation"]["regions"].as_array() {
                for entry in regions {
                    let Some(reg) = entry.get("region").and_then(Value::as_str) else {
                        continue;
                    };
                    let Some(reg_status) = entry.get("status").and_then(Value::as_str) else {
                        continue;
                    };
                    let rank = Self::bundle_outcome_rank(reg_status);
                    if rank <= winning_rank {
                        continue;
                    }
                    let rule = entry.get("rule").and_then(Value::as_str).unwrap_or("");
                    let category = entry
                        .get("category")
                        .and_then(Value::as_str)
                        .map(str::to_owned);
                    let replace = best_regions
                        .get(reg)
                        .is_none_or(|prev| rank > Self::bundle_outcome_rank(&prev.1));
                    if replace {
                        best_regions.insert(
                            reg.to_owned(),
                            (
                                reg.to_owned(),
                                reg_status.to_owned(),
                                rule.to_owned(),
                                category,
                            ),
                        );
                    }
                }
            }
        }
        for (_, (reg, reg_status, rule, category)) in best_regions {
            decision = decision
                .region(&reg, &reg_status, &rule, category.as_deref())
                .map_err(|err| fail(ErrorCode::InvalidArgument, err.message()))?;
        }
        let mut uncertain_categories: HashSet<String> = HashSet::new();
        let mut has_uncertain = false;
        let mut has_sampled = false;
        for child in &children {
            let review = &child["classification"]["moderation"]["pendingReview"];
            let Some(reason) = review.get("reason").and_then(Value::as_str) else {
                continue;
            };
            if reason == "uncertain" {
                has_uncertain = true;
                if let Some(cats) = review.get("uncertainCategories").and_then(Value::as_array) {
                    for cat in cats.iter().filter_map(Value::as_str) {
                        uncertain_categories.insert(cat.to_owned());
                    }
                }
            } else if reason == "sampled" {
                has_sampled = true;
            }
        }
        if has_uncertain {
            let ordered: Vec<&str> = super::classification::CATEGORIES
                .iter()
                .copied()
                .filter(|cat| uncertain_categories.contains(*cat))
                .collect();
            decision = decision
                .pending_review("uncertain", &ordered)
                .map_err(|err| fail(ErrorCode::InvalidArgument, err.message()))?;
        } else if has_sampled {
            decision = decision
                .pending_review("sampled", &[])
                .map_err(|err| fail(ErrorCode::InvalidArgument, err.message()))?;
        }
        Ok(decision)
    }

    /// Moderates a completed upload (`asset`, still processing and not yet stored), stores it and records `asset.uploaded` and the processing events.
    fn finish_upload(&mut self, mut asset: Value, queued: bool, now: u64) -> Outcome<Value> {
        let queued = queued || classifies_in_background(&asset);
        let decision = self.decision_for(&asset, MockModerationTrigger::Upload, queued)?;
        let uploaded = asset.clone();
        let reported = if decision.status() != MockOutcome::Pending {
            self.apply_decision(&mut asset, &decision, now)
        } else {
            None
        };
        self.storage
            .assets
            .insert(text(&asset["id"]).to_owned(), asset.clone());
        self.record_uploaded(&uploaded);
        self.record_processing_events(&asset, &decision);
        if let Some(review) = reported {
            self.record_review_requested(&asset, &review["id"]);
        }
        Ok(self.settle_version(asset))
    }

    /// Finishes processing a stored asset as the pipeline would: with `decision`, or else what
    /// `moderate` returns for the `complete` trigger.
    pub(super) fn complete_processing(
        &mut self,
        asset_id: &str,
        decision: Option<MockDecision>,
    ) -> crate::Result<Value> {
        let asset = self
            .owned(&self.storage.assets, asset_id)
            .ok_or_else(|| {
                crate::Error::new(ErrorCode::AssetNotFound, "Asset not found").with_http_status(404)
            })?
            .clone();
        if asset["classification"]["status"] != "processing" {
            return Err(crate::Error::new(
                ErrorCode::InvalidArgument,
                format!("asset {asset_id} isn't processing"),
            ));
        }
        if decision.is_none() && asset["type"] == "bundle" {
            self.complete_bundle_children(asset_id)
                .map_err(Failure::into_error)?;
        }
        let now = self.now();
        self.moderate_stored(asset, MockModerationTrigger::Complete, decision, now)
            .map(|asset| self.publish(asset))
            .map_err(Failure::into_error)
    }

    /// Finishes processing every uploaded asset still processing, as
    /// [`complete_processing`](Self::complete_processing) would without a decision, for the
    /// `complete_processing` option. Decides child assets before parent bundles so bundles
    /// aggregate their children's settled decisions.
    fn complete_queued(&mut self) -> Outcome<()> {
        let mut queued: Vec<Value> = self
            .storage
            .assets
            .values()
            .filter(|asset| {
                asset["projectId"] == self.options.project_id.as_str()
                    && asset["classification"]["status"] == "processing"
                    && asset["upload"]["status"] == "completed"
            })
            .cloned()
            .collect();
        queued.sort_by(|a, b| {
            (
                u8::from(a["type"] == "bundle"),
                a["createdAt"].as_u64(),
                text(&a["id"]),
            )
                .cmp(&(
                    u8::from(b["type"] == "bundle"),
                    b["createdAt"].as_u64(),
                    text(&b["id"]),
                ))
        });
        for asset in queued {
            let asset_id = text(&asset["id"]).to_owned();
            let current = match self.storage.assets.get(&asset_id) {
                Some(current)
                    if current["classification"]["status"] == "processing"
                        && current["upload"]["status"] == "completed" =>
                {
                    current.clone()
                }
                _ => continue,
            };
            let now = self.now();
            self.moderate_stored(current, MockModerationTrigger::Complete, None, now)?;
        }
        Ok(())
    }

    /// `asset.uploaded`, as the API records it when an upload completes.
    fn record_uploaded(&mut self, asset: &Value) {
        let facts = json!([
            {"key": "asset-type", "value": asset["type"]},
            asset_name_fact(asset),
            {"key": "file-format", "value": asset["content"]["format"]},
        ]);
        self.push_event("asset.uploaded", "low", asset, api_key_actor(), facts);
    }

    /// The events the pipeline records when it settles an asset: `asset.classified` and the
    /// automated `asset.<status>`, or `asset.failed`.
    fn record_processing_events(&mut self, asset: &Value, decision: &MockDecision) {
        let status = decision.status();
        match status {
            MockOutcome::Pending => {}
            MockOutcome::Failed => {
                let reason = match &asset["classification"]["failureReason"] {
                    Value::Null => json!("processing-error"),
                    reason => reason.clone(),
                };
                let facts = json!([
                    asset_name_fact(asset),
                    {"key": "asset-type", "value": asset["type"]},
                    {"key": "previous-status", "value": "processing"},
                    {"key": "failure-reason", "value": reason},
                ]);
                self.push_event("asset.failed", "high", asset, automated_actor(), facts);
            }
            _ => {
                let flagged = decision.flagged_categories();
                // A hash list match can block what the decision allowed.
                let status = match asset["classification"]["moderation"]["decision"].as_str() {
                    Some(decided) => decided.to_owned(),
                    None => status.as_str().to_owned(),
                };
                let facts = json!([
                    {"key": "flagged-categories", "value": flagged},
                    {"key": "moderation-status", "value": status},
                    {"key": "asset-type", "value": asset["type"]},
                    asset_name_fact(asset),
                ]);
                self.push_event("asset.classified", "low", asset, automated_actor(), facts);
                let (event_type, severity, mut facts) = decision_event(asset, &status);
                facts.extend([
                    json!({"key": "flagged-categories", "value": flagged}),
                    json!({"key": "asset-type", "value": asset["type"]}),
                    asset_name_fact(asset),
                ]);
                self.push_event(
                    &event_type,
                    severity,
                    asset,
                    automated_actor(),
                    facts.into(),
                );
                // Like the API: the closest match, after the decision.
                let found = &asset["classification"]["moderation"]["raw"]["hashMatches"][0];
                if found.is_object() {
                    let list_id = text(&found["hashListId"]);
                    let name = self
                        .own_hash_lists()
                        .find(|list| list["id"] == list_id)
                        .map_or(Value::from(""), |list| list["name"].clone());
                    let facts = json!([
                        {"key": "hash-list-id", "value": list_id},
                        {
                            "key": "hash-list-name", "value": name,
                            "url": format!("https://calmlens.com/go/hash-list/{}", crate::client::id(list_id).unwrap_or_default()),
                        },
                        {"key": "distance", "value": found["distance"]},
                        {"key": "match-action", "value": found["action"]},
                        {"key": "asset-type", "value": asset["type"]},
                        asset_name_fact(asset),
                    ]);
                    self.push_event(
                        "asset.hash-matched",
                        "high",
                        asset,
                        automated_actor(),
                        facts,
                    );
                }
            }
        }
    }

    /// A page of the events feed, like the API: `types` (a comma-separated list of known event
    /// types) and `assetId` narrow it, a cursor belongs to the filters it was issued with, and
    /// `since` (in place of a cursor) starts from the events created at or after that time.
    fn list_events(&self, q: &HashMap<String, String>) -> Outcome<Value> {
        let events = &self.storage.events;
        // Like the API's query schema: an integer from 1 to 100, 50 by default.
        let size = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
        let mut types: Vec<&str> = match q.get("types") {
            None => Vec::new(),
            Some(types) => types.split(',').collect(),
        };
        // Like the API's query schema, which reads `types` as a list.
        if let Some(index) = types
            .iter()
            .position(|kind| !EventType::from(*kind).is_known())
        {
            return Err(validation(
                IssueCode::InvalidValue,
                &format!("types.{index}"),
                Some(&Value::String(types[index].to_owned())),
            ));
        }
        let asset_id = q.get("assetId").map(String::as_str);
        if asset_id.is_some_and(|id| !is_asset_id(id)) {
            return Err(query_validation(
                IssueCode::InvalidFormat,
                "assetId",
                q.get("assetId"),
            ));
        }
        types.sort_unstable();
        types.dedup();
        let matches = |event: &Value| {
            (types.is_empty() || types.contains(&text(&event["type"])))
                && asset_id.is_none_or(|id| {
                    event["resource"]["kind"] == "asset" && event["resource"]["id"] == id
                })
        };
        // Cursors are `<n>_mock` and the filters they were issued with: `n` events are behind
        // the cursor. Without one (or `since`), the page is empty and its cursor marks now. `nextCursor` is
        // never null: it is where to keep polling from. The mock's key holds every permission,
        // so no event type is excluded.
        let filters = if types.is_empty() && asset_id.is_none() {
            String::new()
        } else {
            format!("~{}~{}", types.join(","), asset_id.unwrap_or_default())
        };
        // Like the API's query schema: `since` is a whole number of milliseconds, 0 or more, and
        // it can't be sent with a cursor.
        let since = match q.get("since") {
            None => None,
            Some(since) => {
                let refused = |code| query_validation(code, "since", Some(since));
                let number = validation::query_value(since)
                    .as_f64()
                    .filter(|number| number.fract() == 0.0)
                    .ok_or_else(|| refused(IssueCode::InvalidType))?;
                if number < 0.0 {
                    return Err(refused(IssueCode::TooSmall));
                }
                if q.contains_key("cursor") {
                    return Err(refused(IssueCode::InvalidValue));
                }
                Some(number as u64)
            }
        };
        let start = match q.get("cursor") {
            // Events are kept in the order they were created: start at the first at or after it,
            // defaulting to 0 (`since = 0`) when both `cursor` and `since` are omitted.
            None => since.map_or(0, |since| {
                events
                    .iter()
                    .position(|event| event["createdAt"].as_u64() >= Some(since))
                    .unwrap_or(events.len())
            }),
            Some(cursor) => cursor
                .strip_suffix(&format!("_mock{filters}"))
                .and_then(|n| n.parse::<usize>().ok())
                .filter(|n| *n <= events.len())
                .ok_or_else(|| fail(ErrorCode::CursorInvalid, "Invalid cursor"))?,
        };
        let mut items = Vec::new();
        let mut next = start;
        while next < events.len() && items.len() < size {
            if matches(&events[next]) {
                items.push(events[next].clone());
            }
            next += 1;
        }
        Ok(json!({
            "items": items, "nextCursor": format!("{next}_mock{filters}"),
            "hasMore": events[next..].iter().any(matches), "excludedTypes": [],
        }))
    }

    /// Saves each definition in turn, like the API: a new lens, or a changed definition. A lens
    /// saved before a later one fails stays saved.
    fn ensure_lenses(&mut self, body: Map<String, Value>, now: u64) -> Outcome<Value> {
        let definitions = body
            .get("lenses")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        // The request's schema refuses an unusable transform before any lens is saved.
        for (index, definition) in definitions.iter().enumerate() {
            check_lens_transform(
                &format!("lenses.{index}.transform"),
                &definition["transform"],
            )?;
        }
        let mut result = Vec::new();
        for definition in definitions {
            result.push(self.save_lens(definition, now));
        }
        Ok(json!({ "lenses": result }))
    }

    /// Saves a lens definition by its identifier: a new lens, the stored one unchanged when the
    /// definition matches it, or the stored one changed to the definition. Like the API, a lens
    /// is active unless the definition says otherwise.
    fn save_lens(&mut self, mut definition: Value, now: u64) -> Value {
        if definition["active"].is_null() {
            definition["active"] = true.into();
        }
        let identifier = text(&definition["identifier"]).to_owned();
        let old = self.lenses.get(&identifier);
        // Left out, a lens keeps the setting it has, and a new one has it off.
        if definition["renderOnUpload"].is_null() {
            definition["renderOnUpload"] =
                old.map_or(false.into(), |old| old["renderOnUpload"].clone());
        }
        let same = old.is_some_and(|old| {
            [
                "name",
                "description",
                "type",
                "active",
                "renderOnUpload",
                "transform",
            ]
            .iter()
            .all(|key| old[key] == definition[key])
        });
        let lens = match old {
            Some(old) if same => old.clone(),
            _ => {
                definition["id"] =
                    old.map_or_else(|| self.create_id("lens").into(), |old| old["id"].clone());
                definition["createdAt"] = old.map_or(now.into(), |old| old["createdAt"].clone());
                definition["projectId"] = self.options.project_id.clone().into();
                definition["updatedAt"] = now.into();
                definition
            }
        };
        self.lenses.insert(identifier, lens.clone());
        lens
    }

    /// A page of the project's lenses, newest first unless `sort` says otherwise.
    fn list_lenses(&self, q: &HashMap<String, String>) -> Outcome<Value> {
        let size = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
        let ordering = cursor_ordering(q, NEWEST_FIRST)?;
        let scope = json!(["lenses", self.options.project_id]).to_string();
        keyset_page(
            self.lenses.values().collect(),
            &ordering,
            q.get("cursor"),
            &scope,
            size,
        )
    }

    /// Creates a lens whose identifier is new to the project.
    fn create_lens(&mut self, body: Map<String, Value>, now: u64) -> Outcome<Value> {
        let sent = body.get("identifier");
        let identifier = match sent {
            Some(Value::String(identifier)) => identifier.as_str(),
            other => return Err(validation(IssueCode::InvalidType, "identifier", other)),
        };
        if identifier.is_empty() {
            return Err(validation(IssueCode::TooSmall, "identifier", sent));
        }
        check_lens_transform("transform", body.get("transform").unwrap_or(&Value::Null))?;
        if self.lenses.contains_key(identifier) {
            let mut failure = fail(
                ErrorCode::LensIdentifierTaken,
                "The project already has a lens with this identifier",
            );
            failure.details = json!({ "identifier": identifier });
            return Err(failure);
        }
        Ok(self.save_lens(Value::Object(body), now))
    }

    /// `/lenses/:lensId`: retrieve, update or delete one of the project's lenses.
    fn lens_route(
        &mut self,
        method: &str,
        id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        if method == "PATCH" {
            check_lens_transform("transform", body.get("transform").unwrap_or(&Value::Null))?;
        }
        let lens = self
            .lenses
            .values()
            .find(|lens| lens["id"] == id)
            .cloned()
            .ok_or_else(|| fail(ErrorCode::LensNotFound, "Lens not found"))?;
        match method {
            "GET" => Ok(lens),
            "PATCH" => {
                let mut changed = lens;
                for (key, value) in body {
                    // A lens keeps its identifier.
                    if key != "identifier" {
                        changed[key.as_str()] = value;
                    }
                }
                Ok(self.save_lens(changed, now))
            }
            "DELETE" => {
                self.lenses.remove(text(&lens["identifier"]));
                Ok(json!({}))
            }
            _ => Err(unknown_route()),
        }
    }

    fn list_folders(&self, q: &HashMap<String, String>) -> Outcome<Value> {
        let get = |key: &str| q.get(key).map_or("", String::as_str);
        let search = get("search").trim().to_lowercase();
        let folders: Vec<&Value> = self
            .storage
            .folders
            .values()
            .filter(|folder| folder["projectId"] == self.options.project_id.as_str())
            .filter(|folder| text(&folder["parentId"]) == get("parentId"))
            .filter(|folder| text(&folder["name"]).to_lowercase().contains(&search))
            .collect();
        // Like the API: sorted by one field, name (the default, ascending) or createdAt, then the
        // ID in the same direction. Names compare by code point, so case matters.
        let (field, ascending) = parse_sort(q, &["name", "createdAt"], 1)?
            .and_then(|sort| sort.into_iter().next())
            .unwrap_or_else(|| ("name".to_owned(), true));
        let ordering = [(field, ascending), ("id".to_owned(), ascending)];
        let size = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
        let scope = json!([self.options.project_id, get("parentId"), search]).to_string();
        let mut result = keyset_page(folders, &ordering, q.get("cursor"), &scope, size)?;
        let page: Vec<Value> = result["items"].as_array().cloned().unwrap_or_default();
        // Ancestors: the folders on the paths to the parent and to the page's folders.
        let mut pending = vec![get("parentId").to_owned()];
        pending.extend(
            page.iter()
                .map(|folder| text(&folder["parentId"]).to_owned()),
        );
        let in_page: HashSet<&str> = page.iter().map(|folder| text(&folder["id"])).collect();
        let mut seen = HashSet::new();
        let mut ancestors = Vec::new();
        while let Some(id) = pending.pop() {
            if id.is_empty() || !seen.insert(id.clone()) {
                continue;
            }
            if let Ok(folder) = self.folder(&id) {
                pending.push(text(&folder["parentId"]).to_owned());
                if !in_page.contains(id.as_str()) {
                    ancestors.push(folder.clone());
                }
            }
        }
        result["ancestors"] = ancestors.into();
        Ok(result)
    }

    fn create_folder(&mut self, mut body: Map<String, Value>, now: u64) -> Outcome<Value> {
        let name = check_folder_name(body.get("name"))?.to_owned();
        body.insert("name".into(), name.into());
        let parent = body.get("parentId").cloned().unwrap_or(Value::Null);
        if let Some(parent) = parent.as_str() {
            self.folder(parent)?;
        }
        self.unique(
            &body.get("name").cloned().unwrap_or_default(),
            &parent,
            None,
        )?;
        let id = self.create_id("fldr");
        body.insert("id".into(), id.clone().into());
        body.insert("parentId".into(), parent);
        body.insert("projectId".into(), self.options.project_id.clone().into());
        body.insert("createdAt".into(), now.into());
        body.insert("updatedAt".into(), now.into());
        let folder = Value::Object(body);
        self.storage.folders.insert(id, folder.clone());
        Ok(folder)
    }

    /// The ID of the folder at an upload `folder`'s path from the root, made with those above it
    /// when its `createIfMissing` says so.
    fn find_folder_path(&mut self, folder: &Value, now: u64) -> Outcome<Value> {
        let mut parent = Value::Null;
        for name in text(&folder["path"]).split('/').map(str::trim) {
            let existing = self.storage.folders.iter().find(|(_, stored)| {
                stored["projectId"] == self.options.project_id.as_str()
                    && stored["name"] == name
                    && stored["parentId"] == parent
            });
            parent = match existing {
                Some((id, _)) => id.as_str().into(),
                None if folder["createIfMissing"] == true => {
                    let body = Map::from_iter([
                        ("name".to_owned(), name.into()),
                        ("parentId".to_owned(), parent),
                    ]);
                    self.create_folder(body, now)?["id"].clone()
                }
                None => return Err(fail(ErrorCode::FolderNotFound, "Folder not found")),
            };
        }
        Ok(parent)
    }

    fn folder_route(
        &mut self,
        method: &str,
        id: &str,
        suffix: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        let folder = self.folder(id)?.clone();
        match (method, suffix) {
            ("GET", "") => return Ok(folder),
            ("DELETE", "") => {
                let has_assets = self.storage.assets.values().any(|a| a["folderId"] == id);
                let has_children = self.storage.folders.values().any(|f| f["parentId"] == id);
                if has_assets || has_children {
                    let mut failure = fail(ErrorCode::FolderNotEmpty, "Folder is not empty");
                    failure.details = json!({"hasAssets": has_assets, "hasChildren": has_children});
                    return Err(failure);
                }
                self.storage.folders.remove(id);
                return Ok(json!({}));
            }
            ("POST", "move") => {
                let parent = body.get("parentId").cloned().unwrap_or(Value::Null);
                let mut seen = HashSet::from([id.to_owned()]);
                let mut current = parent.as_str().map(str::to_owned);
                while let Some(next) = current {
                    if !seen.insert(next.clone()) {
                        return Err(fail(
                            ErrorCode::FolderParentCycle,
                            "A folder cannot move inside itself",
                        ));
                    }
                    current = self.folder(&next)?["parentId"].as_str().map(str::to_owned);
                }
                self.unique(&folder["name"], &parent, Some(id))?;
                self.storage.folders.get_mut(id).expect("folder")["parentId"] = parent;
            }
            ("PATCH", "") => {
                if body.contains_key("name") {
                    let name = Value::from(check_folder_name(body.get("name"))?);
                    let name = &name;
                    self.unique(name, &folder["parentId"], Some(id))?;
                    self.storage.folders.get_mut(id).expect("folder")["name"] = name.clone();
                }
            }
            _ => return Err(unknown_route()),
        }
        let folder = self.storage.folders.get_mut(id).expect("folder");
        folder["updatedAt"] = now.into();
        Ok(folder.clone())
    }

    // ---- Authors ----
    // Like AuthorModel.ts: an upload naming an `authorId` creates or touches its author, and the
    // author's strikes are their uploads whose current decision blocks or purges them. The mock
    // counts strikes when it reads an author, from the uploads since the author's record began, so
    // a deleted author's earlier uploads don't count again; `lastStrikeAt` is the latest such
    // upload's `updatedAt`. The mock has no author rule, and a watched author's uploads aren't held.

    /// The status an upload's response reports for its author at `now` (UploadAuthor.ts,
    /// `statusOf`): `active` for an author not seen before or whose `statusUntil` has passed.
    fn upload_author(&self, author_id: &str, now: u64) -> Value {
        let project = self.options.project_id.as_str();
        let stored = self
            .storage
            .authors
            .iter()
            .find(|author| author["projectId"] == project && author["id"] == author_id);
        match stored {
            Some(author)
                if author["statusUntil"]
                    .as_u64()
                    .is_none_or(|until| until > now) =>
            {
                json!({"status": author["status"], "statusUntil": author["statusUntil"]})
            }
            _ => json!({"status": "active", "statusUntil": null}),
        }
    }

    /// Records that an upload named `author_id` at `seen_at`: a new author, or a later
    /// `lastSeenAt`.
    fn touch_author(&mut self, author_id: &str, seen_at: u64) {
        let project = self.options.project_id.clone();
        if let Some(author) = self
            .storage
            .authors
            .iter_mut()
            .find(|author| author["projectId"] == project.as_str() && author["id"] == author_id)
        {
            let last = author["lastSeenAt"].as_u64().unwrap_or_default();
            author["lastSeenAt"] = last.max(seen_at).into();
            return;
        }
        self.storage.authors.push(json!({
            "id": author_id, "projectId": project, "authorId": author_id, "status": "active",
            "statusUntil": null, "statusReason": null, "statusActor": null,
            "statusChangedAt": null, "createdAt": seen_at, "lastSeenAt": seen_at, "revision": 1,
        }));
    }
    /// The position of this project's author `author_id` in storage, else `author/not-found`.
    fn author_index(&self, author_id: &str) -> Outcome<usize> {
        let project = self.options.project_id.as_str();
        self.storage
            .authors
            .iter()
            .position(|author| author["projectId"] == project && author["id"] == author_id)
            .ok_or_else(|| fail(ErrorCode::AuthorNotFound, "Author not found"))
    }
    /// The author's strikes and `lastStrikeAt`: the project's uploads naming them since their
    /// record began whose decision blocks or purges them.
    fn author_strikes(&self, author: &Value) -> (u64, Value) {
        let since = author["createdAt"].as_u64().unwrap_or_default();
        let mut strikes = 0;
        let mut last: Option<u64> = None;
        for asset in self.storage.assets.values() {
            let decision = &asset["classification"]["moderation"]["decision"];
            if asset["projectId"] != self.options.project_id.as_str()
                || asset["authorId"] != author["authorId"]
                || !asset["parentId"].is_null()
                || asset["createdAt"].as_u64().unwrap_or_default() < since
                || !(decision == "blocked" || decision == "purged")
            {
                continue;
            }
            // A reviewer's reason alone, except a fake, is about the content rather than the author.
            let review = &asset["classification"]["moderation"]["review"];
            if !matches!(review["reason"].as_str(), None | Some("fake"))
                && review["categories"].as_array().is_some_and(Vec::is_empty)
            {
                continue;
            }
            strikes += 1;
            let at = asset["updatedAt"]
                .as_u64()
                .or_else(|| asset["createdAt"].as_u64())
                .unwrap_or_default();
            last = Some(last.map_or(at, |last| last.max(at)));
        }
        (strikes, last.map_or(Value::Null, Value::from))
    }
    /// The author as the API returns it: a status whose `statusUntil` has passed has ended.
    fn author_json(&self, author: &Value) -> Value {
        let (strikes, last_strike_at) = self.author_strikes(author);
        let ended = author["statusUntil"]
            .as_u64()
            .is_some_and(|until| until <= self.now());
        let current = |key: &str| {
            if ended {
                Value::Null
            } else {
                author[key].clone()
            }
        };
        json!({
            "authorId": author["authorId"],
            "status": if ended { "active".into() } else { author["status"].clone() },
            "statusUntil": current("statusUntil"),
            "statusReason": current("statusReason"),
            "statusActor": current("statusActor"),
            "statusChangedAt": if ended {
                author["statusUntil"].clone()
            } else {
                author["statusChangedAt"].clone()
            },
            "strikes": strikes,
            "lastStrikeAt": last_strike_at,
            "firstSeenAt": author["createdAt"],
            "lastSeenAt": author["lastSeenAt"],
            "revision": author["revision"],
            "profile": self.author_profile(author["authorId"].as_str().unwrap_or_default()),
        })
    }
    fn list_assets(&self, q: &HashMap<String, String>) -> Outcome<Value> {
        let uploader_id = q.get("uploaderId");
        if uploader_id.is_some_and(|id| !discussions::is_id(id, "upl")) {
            return Err(query_validation(
                IssueCode::InvalidFormat,
                "uploaderId",
                uploader_id,
            ));
        }
        let raw_folder_id = q.get("folderId").map(String::as_str);
        let folder_filter: Option<Option<&str>> = match raw_folder_id {
            None => None,
            Some("null" | "") => Some(None),
            Some(id) => {
                self.folder(id)?;
                Some(Some(id))
            }
        };
        let raw_accept = q.get("accept").filter(|value| !value.is_empty());
        let accept: Option<Vec<String>> = raw_accept.map(|raw| split_file_types(raw));
        // Like the API (listedAssetCondition): the trash is left out unless `trashed=true` lists
        // only it, and earlier versions, replaced by a newer upload, are never listed.
        let trashed = match q.get("trashed").map(String::as_str) {
            None | Some("false") => false,
            Some("true") => true,
            Some(_) => {
                return Err(query_validation(
                    IssueCode::InvalidType,
                    "trashed",
                    q.get("trashed"),
                ))
            }
        };
        // Like the API (trashListCondition): the trash lists only the folders where the key holds
        // `assets:trash`, and is refused when it holds it nowhere.
        let holds_trash =
            |grant: &MockApiKeyGrant| grant.actions.iter().any(|a| a == "assets:trash");
        if trashed && !self.grants.is_empty() && !self.grants.iter().any(holds_trash) {
            let mut failure = fail(
                ErrorCode::AuthPermissionDenied,
                "This API key needs assets:trash permission.",
            );
            failure.details = json!({ "permission": "assets:trash" });
            return Err(failure);
        }
        let scope = json!([
            self.options.project_id,
            uploader_id,
            folder_filter,
            raw_accept,
            q.get("filter"),
            trashed
        ])
        .to_string();
        self.page(q, &scope, |asset| {
            asset["trashedAt"].is_null() != trashed
                && (!trashed
                    || self
                        .require_grant("assets:trash", text(&asset["folderId"]))
                        .is_ok())
                && asset["replacedByAssetId"].is_null()
                && uploader_id.is_none_or(|uploader| asset["uploaderId"] == uploader.as_str())
                && folder_filter.is_none_or(|want| asset["folderId"].as_str() == want)
                && accept
                    .as_ref()
                    .is_none_or(|types| is_of_file_types(asset, types))
        })
    }
    /// `GET /projects/:projectId/authors`: most recently seen first unless `sort` says
    /// otherwise, filtered by stored `status` and `email`, 50 to a page.
    fn list_authors(&self, q: &HashMap<String, String>) -> Outcome<Value> {
        let status = q.get("status");
        if status.is_some_and(|status| !AUTHOR_STATUSES.contains(&status.as_str())) {
            return Err(query_validation(IssueCode::InvalidValue, "status", status));
        }
        let email = q.get("email").map(|email| email.trim().to_lowercase());
        if email.as_ref().is_some_and(|email| !is_email_address(email)) {
            return Err(query_validation(
                IssueCode::InvalidFormat,
                "email",
                email.as_ref(),
            ));
        }
        if email
            .as_ref()
            .is_some_and(|email| email.encode_utf16().count() > 320)
        {
            return Err(query_validation(IssueCode::TooBig, "email", email.as_ref()));
        }
        let matches = |author_id: &str| {
            let Some(email) = email.as_ref() else {
                return true;
            };
            let profile = self.author_profile(author_id);
            !profile.is_null() && profile["email"] == email.as_str()
        };
        let size = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
        let mut ordering = parse_sort(q, &["lastSeenAt", "createdAt", "strikes", "id"], 2)?
            .filter(|sort| !sort.is_empty())
            .unwrap_or_else(|| vec![("lastSeenAt".to_owned(), false)]);
        if !ordering.iter().any(|(field, _)| field == "id") {
            ordering.push(("id".into(), ordering[0].1));
        }
        let project = self.options.project_id.as_str();
        // The stored record with its strikes, which the page sorts by, and its public view.
        let authors: Vec<Value> = self
            .storage
            .authors
            .iter()
            .filter(|author| {
                author["projectId"] == project
                    && status.is_none_or(|status| author["status"] == status.as_str())
                    && matches(author["authorId"].as_str().unwrap_or_default())
            })
            .map(|author| {
                let mut sortable = author.clone();
                sortable["strikes"] = self.author_strikes(author).0.into();
                sortable["public"] = self.author_json(author);
                sortable
            })
            .collect();
        let scope = format!(
            "authors:{project}:{}:{}",
            status.map(String::as_str).unwrap_or_default(),
            email.as_deref().unwrap_or_default()
        );
        let mut page = keyset_page(
            authors.iter().collect(),
            &ordering,
            q.get("cursor"),
            &scope,
            size,
        )?;
        for item in page["items"].as_array_mut().into_iter().flatten() {
            *item = item["public"].take();
        }
        Ok(page)
    }
    /// `/projects/:projectId/authors/:authorId`.
    fn author_route(
        &mut self,
        method: &str,
        author_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        match method {
            "GET" => {
                let index = self.author_index(author_id)?;
                Ok(self.author_json(&self.storage.authors[index]))
            }
            "PATCH" => self.update_author(author_id, body, now),
            "DELETE" => {
                let index = self.author_index(author_id)?;
                self.storage.authors.remove(index);
                self.erase_author(author_id, now);
                Ok(json!({}))
            }
            _ => Err(unknown_route()),
        }
    }
    /// `PATCH /projects/:projectId/authors/:authorId/profile`: sets a reader's `replyEmails`. An
    /// author without a profile (one only uploads name) is `author/not-found`.
    fn update_author_profile(
        &mut self,
        author_id: &str,
        body: Map<String, Value>,
    ) -> Outcome<Value> {
        if let Some(unknown) = body.keys().find(|key| key.as_str() != "replyEmails") {
            return Err(unknown_field("", unknown));
        }
        let Some(reply_emails) = body.get("replyEmails").and_then(Value::as_bool) else {
            return Err(validation(
                IssueCode::InvalidType,
                "replyEmails",
                body.get("replyEmails"),
            ));
        };
        let index = self.author_index(author_id)?;
        if !self.set_reply_emails(author_id, reply_emails) {
            return Err(fail(ErrorCode::AuthorNotFound, "Author not found"));
        }
        Ok(self.author_json(&self.storage.authors[index]))
    }
    /// `GET /projects/:projectId/authors/:authorId/signals`: the mock records no bot or spam
    /// signals, so a known author's list is empty.
    fn list_author_signals(&self, author_id: &str, q: &HashMap<String, String>) -> Outcome<Value> {
        let _limit = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
        self.author_index(author_id)?;
        Ok(json!({ "items": [] }))
    }
    /// `PATCH /projects/:projectId/authors/:authorId`, like AuthorApi.ts: the body is checked
    /// first, then a `revision` other than the author's is `author/changed`, then `statusUntil`
    /// must be a future time for `suspended`, may be one for `watched` and is refused for `active`
    /// and `banned`. A change of status or `statusUntil` records `author.status-changed`.
    fn update_author(
        &mut self,
        author_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        if let Some(unknown) = body
            .keys()
            .find(|key| !AUTHOR_UPDATE_KEYS.contains(&key.as_str()))
        {
            return Err(unknown_field("", unknown));
        }
        let status = match body.get("status").and_then(Value::as_str) {
            Some(status) if AUTHOR_STATUSES.contains(&status) => status,
            _ => {
                return Err(validation(
                    IssueCode::InvalidValue,
                    "status",
                    body.get("status"),
                ))
            }
        };
        let is_integer = |value: &Value| value.as_f64().is_some_and(|number| number.fract() == 0.0);
        let until = body.get("statusUntil").filter(|value| !value.is_null());
        if until.is_some_and(|value| !is_integer(value)) {
            return Err(validation(IssueCode::InvalidType, "statusUntil", until));
        }
        let reason = body.get("reason").filter(|value| !value.is_null());
        let trimmed = match reason {
            None => None,
            Some(Value::String(reason)) => Some(reason.trim()),
            Some(_) => return Err(validation(IssueCode::InvalidType, "reason", reason)),
        };
        if trimmed.is_some_and(|reason| reason.encode_utf16().count() > AUTHOR_REASON_MAX_LENGTH) {
            return Err(validation(IssueCode::TooBig, "reason", reason));
        }
        let revision = body.get("revision");
        if revision.is_some_and(|value| !is_integer(value)) {
            return Err(validation(IssueCode::InvalidType, "revision", revision));
        }
        let index = match self.author_index(author_id) {
            Ok(index) => index,
            Err(err) => {
                if author_id.strip_prefix("athr_").is_some_and(|rest| {
                    !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_alphanumeric())
                }) {
                    return Err(err);
                }
                self.touch_author(author_id, now);
                self.author_index(author_id)?
            }
        };
        let stored = self.storage.authors[index].clone();
        if revision.is_some_and(|revision| revision.as_f64() != stored["revision"].as_f64()) {
            return Err(fail(
                ErrorCode::AuthorChanged,
                "The author changed after you read it",
            ));
        }
        let until_at = until.and_then(Value::as_f64);
        let invalid_until = match status {
            "suspended" => until_at.is_none_or(|until| until <= now as f64),
            "watched" => until_at.is_some_and(|until| until <= now as f64),
            _ => until_at.is_some(),
        };
        if invalid_until {
            return Err(fail(
                ErrorCode::AuthorStatusUntilInvalid,
                "The status can't end then",
            ));
        }
        let until = until.cloned().unwrap_or(Value::Null);
        let previous = self.author_json(&stored)["status"].clone();
        let changed = previous != status || stored["statusUntil"] != until;
        let reason = trimmed
            .filter(|reason| !reason.is_empty())
            .map_or(Value::Null, Value::from);
        let author = &mut self.storage.authors[index];
        author["status"] = status.into();
        author["statusUntil"] = until.clone();
        author["statusReason"] = reason.clone();
        author["statusActor"] = api_key_actor();
        author["statusChangedAt"] = now.into();
        let new_revision = stored["revision"].as_u64().unwrap_or_default() + 1;
        author["revision"] = new_revision.into();
        let author = author.clone();
        let public = self.author_json(&author);
        if changed {
            let facts = json!([
                {"key": "author-id", "value": author["authorId"]},
                {"key": "status", "value": status},
                {"key": "previous-status", "value": previous},
                {"key": "status-until", "value": until},
                {"key": "reason", "value": reason},
                {"key": "strikes", "value": public["strikes"]},
                {"key": "revision", "value": new_revision},
            ]);
            let event = json!({
                "id": self.create_id("evt"), "projectId": self.options.project_id,
                "type": "author.status-changed", "severity": "high",
                "title": "author.status-changed", "description": null,
                "resource": {
                    "kind": "author",
                    "id": author["authorId"],
                    "sequence": new_revision,
                },
                "actor": api_key_actor(), "facts": facts, "createdAt": now,
            });
            self.storage.events.push(event);
        }
        Ok(public)
    }

    /// This project's hash lists, in the order they were created.
    fn own_hash_lists(&self) -> impl DoubleEndedIterator<Item = &Value> {
        let project = self.options.project_id.as_str();
        self.storage
            .hash_lists
            .iter()
            .filter(move |list| list["projectId"] == project)
    }
    fn hash_list(&self, id: &str) -> Outcome<Value> {
        self.own_hash_lists()
            .find(|list| list["id"] == id)
            .cloned()
            .ok_or_else(|| fail(ErrorCode::HashListNotFound, "Hash list not found"))
    }
    fn create_hash_list(&mut self, body: Map<String, Value>, now: u64) -> Outcome<Value> {
        let name = check_sane_name("name", body.get("name"))?;
        let action = match body.get("action").and_then(Value::as_str) {
            Some(action @ ("flag" | "block")) => action,
            _ => {
                return Err(validation(
                    IssueCode::InvalidValue,
                    "action",
                    body.get("action"),
                ))
            }
        };
        let list = json!({
            "id": self.create_id("hl"),
            "projectId": self.options.project_id,
            "name": name,
            "description": body.get("description").filter(|value| value.is_string()),
            "action": action,
            "createdAt": now,
            "updatedAt": now,
        });
        self.storage.hash_lists.push(list.clone());
        Ok(list)
    }
    /// `/hash-lists/:id` and its entries.
    fn hash_list_route(
        &mut self,
        method: &str,
        id: &str,
        suffix: &str,
        body: Map<String, Value>,
        q: &HashMap<String, String>,
        now: u64,
    ) -> Outcome<Value> {
        let list = self.hash_list(id)?;
        let position = |storage: &MockStorage| {
            storage
                .hash_lists
                .iter()
                .position(|stored| {
                    stored["id"] == list["id"] && stored["projectId"] == list["projectId"]
                })
                .expect("hash list")
        };
        match (method, suffix) {
            ("GET", "") => Ok(list),
            ("PATCH", "") => {
                let name = match body.get("name") {
                    None => None,
                    sent => Some(check_sane_name("name", sent)?),
                };
                let index = position(&self.storage);
                let stored = &mut self.storage.hash_lists[index];
                if let Some(name) = name {
                    stored["name"] = name.into();
                }
                if let Some(description) = body.get("description") {
                    stored["description"] = description.clone();
                }
                if let Some(action @ ("flag" | "block")) =
                    body.get("action").and_then(Value::as_str)
                {
                    stored["action"] = action.into();
                }
                stored["updatedAt"] = now.into();
                Ok(stored.clone())
            }
            ("DELETE", "") => {
                let index = position(&self.storage);
                self.storage.hash_lists.remove(index);
                self.storage
                    .hash_list_entries
                    .retain(|entry| entry["hashListId"] != id);
                Ok(json!({}))
            }
            ("GET", "entries") => {
                // Like the API: newest first unless sort says otherwise, 50 to a page.
                let size = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
                let ordering = cursor_ordering(q, NEWEST_FIRST)?;
                let entries: Vec<&Value> = self
                    .storage
                    .hash_list_entries
                    .iter()
                    .filter(|entry| entry["hashListId"] == id)
                    .collect();
                let scope = json!(["hash-list-entries", id]).to_string();
                keyset_page(entries, &ordering, q.get("cursor"), &scope, size)
            }
            ("POST", "entries") => self.add_hash_list_entry(id, body, now),
            ("DELETE", suffix)
                if suffix
                    .strip_prefix("entries/")
                    .is_some_and(|entry| !entry.is_empty() && !entry.contains('/')) =>
            {
                let entry_id = suffix.strip_prefix("entries/").expect("entries prefix");
                let project = self.options.project_id.as_str();
                let before = self.storage.hash_list_entries.len();
                self.storage.hash_list_entries.retain(|entry| {
                    !(entry["id"] == entry_id
                        && entry["hashListId"] == id
                        && entry["projectId"] == project)
                });
                if self.storage.hash_list_entries.len() == before {
                    return Err(fail(
                        ErrorCode::HashListEntryNotFound,
                        "Hash list entry not found",
                    ));
                }
                Ok(json!({}))
            }
            _ => Err(unknown_route()),
        }
    }
    fn add_hash_list_entry(
        &mut self,
        list_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        let mut hash = body
            .get("hash")
            .and_then(Value::as_str)
            .map(|hash| hash.trim().to_ascii_lowercase());
        let mut quality = body
            .get("quality")
            .filter(|value| value.is_number())
            .cloned();
        let asset_id = body.get("assetId").and_then(Value::as_str);
        let is_pdq = |hash: &str| {
            hash.len() == 64 && hash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        };
        if hash.as_deref().is_some_and(|hash| !is_pdq(hash)) {
            return Err(validation(
                IssueCode::InvalidFormat,
                "hash",
                body.get("hash"),
            ));
        }
        if hash.is_some() == asset_id.is_some() {
            return Err(validation(
                IssueCode::InvalidValue,
                "",
                Some(&Value::Object(body.clone())),
            ));
        }
        if let Some(asset_id) = asset_id {
            let asset = self.own_asset(asset_id, false)?;
            let content = &asset["content"];
            let Some(perceptual) = content["perceptualHash"].as_str() else {
                return Err(fail(
                    ErrorCode::HashListAssetNotHashed,
                    "This asset has no perceptual hash",
                ));
            };
            hash = Some(perceptual.to_owned());
            quality = content
                .get("perceptualHashQuality")
                .filter(|value| value.is_number())
                .cloned();
        }
        let hash = hash.unwrap_or_default();
        if let Some(existing) = self
            .storage
            .hash_list_entries
            .iter()
            .find(|entry| entry["hashListId"] == list_id && entry["hash"] == hash.as_str())
        {
            return Ok(existing.clone());
        }
        let entry = json!({
            "id": self.create_id("hle"),
            "projectId": self.options.project_id,
            "hashListId": list_id,
            "hash": hash,
            "quality": quality,
            "label": body.get("label").filter(|value| value.is_string()),
            "assetId": asset_id,
            "createdAt": now,
        });
        self.storage.hash_list_entries.push(entry.clone());
        Ok(entry)
    }

    fn assert_valid_metadata(&self, metadata: Option<&Value>) -> Outcome<()> {
        check_metadata(metadata)?;
        let Some(metadata) = metadata.filter(|value| value.is_object() || value.is_array()) else {
            return Ok(());
        };
        let entries = normalize_metadata(metadata);
        let fields = self.metadata_fields();
        if fields.is_empty() {
            return Ok(());
        }
        for (key, value) in &entries {
            if value.is_null() {
                continue;
            }
            let Some(field) = fields.iter().find(|field| field["id"] == key.as_str()) else {
                continue;
            };
            let path = format!("metadata.{key}");
            match field["type"].as_str() {
                Some("string") => {
                    if !value.is_string() {
                        return Err(validation(IssueCode::InvalidType, &path, Some(value)));
                    }
                }
                Some("number") => {
                    if !value.as_f64().is_some_and(f64::is_finite) {
                        return Err(validation(IssueCode::InvalidType, &path, Some(value)));
                    }
                }
                Some("boolean") => {
                    if !value.is_boolean() {
                        return Err(validation(IssueCode::InvalidType, &path, Some(value)));
                    }
                }
                Some("date") => {
                    let Some(text) = value.as_str() else {
                        return Err(validation(IssueCode::InvalidType, &path, Some(value)));
                    };
                    if !is_valid_iso_date(text) {
                        return Err(validation(IssueCode::InvalidValue, &path, Some(value)));
                    }
                }
                Some("select") => {
                    if !value.is_string() {
                        return Err(validation(IssueCode::InvalidType, &path, Some(value)));
                    }
                    if !field["allowedValues"]
                        .as_array()
                        .is_some_and(|allowed| allowed.contains(value))
                    {
                        return Err(validation(IssueCode::InvalidValue, &path, Some(value)));
                    }
                }
                Some("url") => {
                    let Some(text) = value.as_str() else {
                        return Err(validation(IssueCode::InvalidType, &path, Some(value)));
                    };
                    let ok = reqwest::Url::parse(text)
                        .is_ok_and(|parsed| matches!(parsed.scheme(), "http" | "https"));
                    if !ok {
                        return Err(validation(IssueCode::InvalidValue, &path, Some(value)));
                    }
                }
                _ => {}
            }
        }
        Ok(())
    }

    /// `POST /projects/:id/assets`. `x-calmlens-upload` is empty for a JSON body (plain text in
    /// `content` or `part`, or a URL), `content` for an upload form with the whole file and
    /// `part` for one with the first part of a multipart upload. Like the API, asset fields in
    /// the query are refused. An upload naming an uploader takes its settings and keeps to its limits.
    fn create_asset(
        &mut self,
        (mode, content_type): (&str, &str),
        body: Map<String, Value>,
        q: &HashMap<String, String>,
        raw: &[u8],
        now: u64,
    ) -> Outcome<Value> {
        check_no_upload_options_in_query(q)?;
        let mut options = body;
        let (multipart, mime, bytes, part_number, is_final, total);
        let (mut checksum, mut total_checksum, mut parallel_part_size) = (None, None, None);
        if mode == "content" || mode == "part" {
            let form = read_upload_form(content_type, raw)?;
            let parsed = serde_json::from_str::<Value>(&form.options);
            let Ok(Value::Object(form_options)) = parsed else {
                return Err(invalid(
                    "The options part must be a JSON object with the asset's fields",
                ));
            };
            if let Some(unknown) = form_options
                .keys()
                .find(|key| !UPLOAD_OPTION_KEYS.contains(&key.as_str()))
            {
                return Err(unknown_field("", unknown));
            }
            if !form_options.get("name").is_some_and(Value::is_string) {
                return Err(validation(
                    IssueCode::InvalidType,
                    "name",
                    form_options.get("name"),
                ));
            }
            options = form_options;
            let declared_size = query_count(q, "sizeInBytes", false)?;
            part_number = query_count(q, "partNumber", false)?.unwrap_or(1);
            total = query_count(q, "totalSizeInBytes", false)?;
            checksum = query_sha256(q, "sha256")?;
            total_checksum = query_sha256(q, "totalSha256")?;
            if declared_size.is_some_and(|size| size != form.file.len() as u64) {
                return Err(invalid("sizeInBytes does not match the body"));
            }
            multipart = mode == "part";
            check_sha256(checksum.as_deref(), "part", &form.file)?;
            mime = q.get("contentType").cloned().unwrap_or_default();
            bytes = form.file;
            is_final = q.get("isFinal").is_some_and(|value| value == "true");
            if multipart && is_final {
                check_sha256(total_checksum.as_deref(), "file", &bytes)?;
            }
            if multipart && !is_final && q.get("parallelParts").is_some_and(|sent| sent == "true") {
                // Like the API, parts in any order need the file's size and the first part's, and
                // more than one part.
                let (Some(size), Some(total)) = (declared_size, total) else {
                    return Err(invalid(
                        "parallelParts needs totalSizeInBytes and sizeInBytes",
                    ));
                };
                if total <= size {
                    return Err(fail(
                        ErrorCode::UploadSizeMismatch,
                        "An upload in parallel parts needs more than one part",
                    ));
                }
                parallel_part_size = Some(size);
            }
        } else {
            // Plain text arrives as `content` or `part` in the JSON body.
            let content = options.remove("content");
            let part = options.remove("part");
            let declared_size = options.remove("sizeInBytes");
            let declared_total = options.remove("totalSizeInBytes");
            multipart = part.is_some();
            match content.or(part) {
                None => {
                    (mime, bytes, part_number, is_final, total) =
                        (String::new(), Vec::new(), 1, false, None);
                }
                Some(text) => {
                    let field = if multipart { "part" } else { "content" };
                    // The API defaults content's type to text/plain; a part needs one.
                    let kind = match &text["type"] {
                        Value::Null if !multipart => Some("text/plain"),
                        kind => kind.as_str(),
                    };
                    // Like the API's schema: content without text matches none of its forms.
                    if text.get("plainText").is_none() {
                        return Err(validation(IssueCode::InvalidValue, field, Some(&text)));
                    }
                    let Some(plain_text) = text["plainText"].as_str() else {
                        return Err(validation(
                            IssueCode::InvalidType,
                            &format!("{field}.plainText"),
                            text.get("plainText"),
                        ));
                    };
                    let Some(kind) = kind else {
                        return Err(validation(
                            IssueCode::InvalidType,
                            &format!("{field}.type"),
                            text.get("type"),
                        ));
                    };
                    if plain_text.trim().is_empty() {
                        return Err(validation(
                            IssueCode::InvalidFormat,
                            &format!("{field}.plainText"),
                            text.get("plainText"),
                        ));
                    }
                    if declared_size
                        .as_ref()
                        .is_some_and(|size| size.as_u64() != Some(plain_text.len() as u64))
                    {
                        return Err(invalid("sizeInBytes does not match the body"));
                    }
                    mime = kind.to_owned();
                    bytes = plain_text.as_bytes().to_vec();
                    part_number = match text.get("partNumber") {
                        Some(sent) if multipart => {
                            coerced_count("part.partNumber", Some(sent))?.unwrap_or(1)
                        }
                        _ => 1,
                    };
                    is_final = text["isFinal"] == true;
                    total = match declared_total {
                        None | Some(Value::Null) => None,
                        Some(total) => Some(total.as_u64().ok_or_else(|| {
                            validation(IssueCode::InvalidType, "totalSizeInBytes", Some(&total))
                        })?),
                    };
                }
            }
        }
        // A URL upload fetches the URL: a served URL's content is stored and typed by its content
        // type, as an upload of those bytes would be; an HTML page is a website, as any other URL.
        let url = options.get("url").map(|url| text(url).to_owned());
        let served = url.as_deref().and_then(|url| self.served_content(url));
        let fetched = served
            .clone()
            .filter(|served| asset_type(&served.content_type) != "website");
        let (mime, bytes) = match &fetched {
            Some(fetched) => (fetched.content_type.clone(), fetched.content.clone()),
            None => (mime, bytes),
        };
        let mime = mime.as_str();
        let raw = bytes.as_slice();
        self.assert_valid_metadata(options.get("metadata"))?;
        let alt_text = trim_alt_text(options.get("altText"))?;
        if !options.get("name").is_some_and(Value::is_string) {
            return Err(validation(
                IssueCode::InvalidType,
                "name",
                options.get("name"),
            ));
        }
        // `type: bundle` creates an open bundle, which has no content of its own.
        let is_bundle = match options.get("type") {
            None | Some(Value::Null) => false,
            Some(kind) if kind == "bundle" && url.is_none() && !multipart && raw.is_empty() => true,
            sent => return Err(validation(IssueCode::InvalidValue, "type", sent)),
        };
        let parent_id = match options.get("parentId") {
            None | Some(Value::Null) => None,
            Some(Value::String(parent_id)) => Some(parent_id.clone()),
            sent => return Err(validation(IssueCode::InvalidType, "parentId", sent)),
        };
        // A URL upload without fetched content stores nothing, nor does a bundle.
        let website = url.is_some() && fetched.is_none();
        let contentless = website || is_bundle;
        let sent = options.clone();
        self.apply_uploader(
            &mut options,
            (!contentless && !mime.is_empty()).then_some(mime),
            (!contentless).then(|| total.unwrap_or(raw.len() as u64)),
        )?;
        if parent_id.is_none() {
            if let Some(policy_id) = options.get("policyId").and_then(Value::as_str) {
                self.find_policy(policy_id)?;
            }
        }
        if let Some(existing) = self.find_existing_asset(&options, !multipart && !is_bundle)? {
            return Ok(existing);
        }
        // Like the API (privatePostUploadAsset.ts), a bundle can't be a sub-asset of another, and an
        // upload naming a bundle joins it as a sub-asset.
        if is_bundle && parent_id.is_some() {
            return Err(fail(
                ErrorCode::BundleNested,
                "A bundle can't be a sub-asset of another bundle",
            ));
        }
        let is_sub_asset = match &parent_id {
            Some(parent_id) => {
                self.join_bundle(parent_id, &sent, &mut options)?;
                true
            }
            None => false,
        };
        if options.get("name").map_or("", text).is_empty() {
            return Err(invalid("Asset name is required"));
        }
        if !contentless && !is_accepted_upload_mime_type(mime) {
            let mut failure = fail(
                ErrorCode::UploadUnsupportedType,
                invalid_upload_mime_type(mime).message(),
            );
            failure.details = json!({ "mimeType": mime, "source": "calmlens" });
            return Err(failure);
        }
        // Later parts go to `POST /assets/:id/parts`.
        if multipart && part_number != 1 {
            return Err(fail(
                ErrorCode::UploadUseUploadPart,
                "Use uploadPart for multipart upload parts after the first part",
            ));
        }
        if !contentless {
            // In parts, the declared total (or a single final part) is what counts.
            let size = if multipart {
                total.or(is_final.then_some(raw.len() as u64))
            } else {
                Some(raw.len() as u64)
            };
            if let Some(failure) =
                size.and_then(|size| upload_size_failure(&normalize_mime(mime), size, multipart))
            {
                return Err(failure);
            }
        }
        let kind = match (&served, &url) {
            _ if is_bundle => "bundle",
            (Some(served), _) => asset_type(&served.content_type),
            (None, Some(url)) => url_asset_type(url),
            (None, None) => asset_type(mime),
        };
        if multipart {
            // Like the API: a declared total is checked before anything is stored, then a
            // single final part as the whole upload, then the part itself.
            let size = raw.len() as u64;
            let error = total
                .and_then(|total| image_size_error(kind, total, true))
                .or_else(|| {
                    is_final
                        .then(|| {
                            total_size_error(total, size, true)
                                .or_else(|| image_size_error(kind, size, true))
                        })
                        .flatten()
                });
            if let Some(code) = error {
                return Err(size_failure(code, "The upload's size is not accepted"));
            }
            check_part_size(size, is_final || parallel_part_size.is_some())?;
            if !is_final {
                if let Some(code) = total_size_error(total, size, false) {
                    return Err(fail(code, "The parts exceed totalSizeInBytes"));
                }
            }
        }
        if let Some(folder) = options.remove("folder").filter(|folder| !folder.is_null()) {
            options.insert("folderId".into(), self.find_folder_path(&folder, now)?);
        } else if let Some(folder) = options.get("folderId").and_then(Value::as_str) {
            self.folder(folder)?;
        }
        let (external_id, version_external_id) = self.resolve_overwrite_external_id(&options)?;
        // `wait=false` queues the work; without `wait`, the upload waits for its decision. A
        // bundle's sub-assets are always queued: their bundle answers for them.
        let queue = is_sub_asset || q.get("wait").is_some_and(|value| value == "false");
        let open = multipart && !is_final;
        let mut processing = options
            .get("processingOptions")
            .cloned()
            .unwrap_or_else(|| json!({}));
        if processing["retainContent"].is_null() {
            processing["retainContent"] = self.full_settings()["retainContent"].clone();
        }
        let keep = processing["retainContent"] == true;
        // Like the API, only the posts CalmLens uses are kept, and only while the content is held.
        let context = match options.get("context") {
            None | Some(Value::Null) => None,
            Some(context) => {
                check_context(context)?;
                let context: ModerationContext = serde_json::from_value(context.clone())
                    .map_err(|_| validation(IssueCode::InvalidType, "context", Some(context)))?;
                self.used_context(&context)?
            }
        };
        let id = self.create_id("asset");
        // Fields the API returns as `null` when they are not set.
        let mut asset = json!({
            "id": id, "projectId": self.options.project_id, "parentId": null, "parentPages": [],
            "folderId": null, "uploaderId": null, "createdAt": now, "updatedAt": now,
            "name": null, "externalId": null, "externalUrl": null,
            "type": kind, "metadata": {}, "authorId": null, "context": null, "tags": [],
            "autoTags": [], "altText": null, "visibility": "private",
            // Set as the asset leaves the mock (`publish`).
            "sequence": 0,
            "content": {
                "status": if keep { "stored" } else { "temporary" }, "removalReason": null,
                "updatedAt": now, "safetyHold": null, "format": null, "extension": null,
                "sizeInBytes": null, "checksums": null,
                // The mock decodes nothing, so the file's own details are unknown.
                "width": null, "height": null, "durationSeconds": null, "pageCount": null,
                "perceptualHash": null, "perceptualHashQuality": null, "metadata": null,
                "extractedText": null, "maskedText": null,
                // Like the API, the rendered file and preview come with processing.
                "rendered": null, "hls": null, "preview": null,
            },
            "upload": {
                "status": if open { "uploading" } else { "completed" }, "updatedAt": now,
                "partsReceived": if open { json!(part_number) } else { Value::Null },
                "expiresAt": if open { json!(now + UPLOAD_EXPIRY_MS) } else { Value::Null },
            },
            "classification": {
                "status": if open { "queued" } else { "processing" }, "failureReason": null,
                "updatedAt": now, "completedAt": null, "progress": null,
                // The mock never reads test inputs.
                "testInput": false,
                "moderation": {
                    "decision": null, "history": [], "decidedBy": null,
                    "flaggedCategories": [], "masked": false, "automated": null, "review": null,
                    "regions": [],
                    "raw": null, "timeline": null,
                },
                // Like the API, a feature's result is `null` until it has run.
                "ocr": null, "personDetection": null, "faceDetection": null,
                "linkDetection": null,
            },
        });
        // Like the API, no policy is named and no review waits before a decision; set apart from
        // the literal above, which is at the macro's recursion limit.
        asset["classification"]["moderation"]["policy"] = Value::Null;
        asset["classification"]["moderation"]["pendingReview"] = Value::Null;
        // The mock transcribes nothing, so it makes no captions.
        asset["content"]["captions"] = Value::Null;
        // An open bundle takes sub-assets until it is completed; the mock doesn't expire it.
        asset["bundle"] = if is_bundle {
            json!({ "status": "open", "expiresAt": now + BUNDLE_OPEN_MS })
        } else {
            Value::Null
        };
        if let Some(parent_id) = &parent_id {
            asset["parentId"] = parent_id.as_str().into();
        }
        for key in [
            "policyId",
            "trashedAt",
            "previousAssetId",
            "replacedByAssetId",
        ] {
            asset[key] = Value::Null;
        }
        // Written when the asset is decided, when it asks for automatic tagging (`with_auto_tags`).
        asset["autoTaggingStatus"] = if self.asks_for_auto_tagging(&processing) {
            "pending".into()
        } else {
            Value::Null
        };
        self.processing_options.insert(id.clone(), processing);
        for key in [
            "name",
            "tags",
            "authorId",
            "externalUrl",
            "folderId",
            "visibility",
            "uploaderId",
            "policyId",
        ] {
            if let Some(value) = options.get(key) {
                asset[key] = value.clone();
            }
        }
        if let Some(metadata) = options.get("metadata") {
            asset["metadata"] = clean_metadata(metadata);
        }
        if let Some(alt_text) = alt_text {
            asset["altText"] = alt_text;
        }
        asset["externalId"] = external_id;
        asset["versionExternalId"] = version_external_id;
        always_set(&mut asset);
        // Like the API (UploadAuthor.ts), the response reports the author's status as the upload
        // arrived: `active` for an author not seen before, and once a status's `statusUntil` passes.
        let author = match asset["authorId"].as_str().filter(|id| !id.is_empty()) {
            Some(author_id) => {
                let author = self.upload_author(author_id, now);
                self.touch_author(author_id, now);
                Some(author)
            }
            None => None,
        };
        let with_author = |mut response: Value| {
            if let Some(author) = &author {
                response["author"] = author.clone();
            }
            response
        };
        if let Some(context) = context {
            asset["context"] = context;
        }
        if let Some(url) = &url {
            asset["externalUrl"] = url.as_str().into();
        }
        if is_bundle {
            // An open bundle waits, queued, until it is completed.
            asset["classification"]["status"] = "queued".into();
            self.storage.assets.insert(id, asset.clone());
            self.record_uploaded(&asset);
            return Ok(with_author(asset));
        }
        if !website {
            if !mime.is_empty() {
                asset["content"]["format"] = mime.into();
            }
            asset["content"]["sizeInBytes"] = raw.len().into();
            self.storage.content.insert(
                id.clone(),
                StoredContent {
                    content_type: mime.to_owned(),
                    parts: BTreeMap::from([(1, raw.to_vec())]),
                },
            );
        }
        if !open {
            if !website {
                let rendering = mock_rendering(&asset, false);
                set_rendering(section(&mut asset, "content"), rendering);
            }
            return self
                .finish_upload(asset, queue, now)
                .map(with_author)
                .inspect_err(|_| {
                    self.storage.content.remove(&id);
                });
        }
        self.uploads.insert(
            id.clone(),
            Upload {
                queue,
                total_size: total,
                total_sha256: total_checksum,
                parallel_part_size,
                checksums: BTreeMap::from([(1, checksum)]),
            },
        );
        self.storage.assets.insert(id, asset.clone());
        Ok(with_author(asset))
    }

    /// The number of sub-assets bundle `bundle_id` has.
    fn bundle_sub_assets(&self, bundle_id: &str) -> usize {
        self.storage
            .assets
            .values()
            .filter(|asset| {
                asset["projectId"] == self.options.project_id.as_str()
                    && asset["parentId"] == bundle_id
            })
            .count()
    }

    /// An upload joining the open bundle `parent_id` as a sub-asset, as the API takes one (Bundles.ts,
    /// resolveBundleForSubAsset): one of the project's bundles, still open, with room for another
    /// sub-asset, while the fields the upload `sent` don't set its external ID, overwrite,
    /// returnExisting, folder or visibility. The sub-asset (`options`) takes the bundle's folder and
    /// visibility, and its author unless it names its own.
    fn join_bundle(
        &self,
        parent_id: &str,
        sent: &Map<String, Value>,
        options: &mut Map<String, Value>,
    ) -> Outcome<()> {
        let bundle = self.own_asset(parent_id, false).map_err(|_| {
            let mut failure = fail(ErrorCode::AssetNotFound, "Asset not found");
            failure.details = json!({ "assetId": parent_id });
            failure
        })?;
        if bundle["type"] != "bundle" {
            return Err(fail(
                ErrorCode::BundleNotABundle,
                "The parentId names an asset that isn't a bundle",
            ));
        }
        let status = &bundle["bundle"]["status"];
        if status != "open" {
            let mut failure = fail(ErrorCode::BundleClosed, "The bundle is no longer open");
            failure.details = json!({ "status": status });
            return Err(failure);
        }
        if self.bundle_sub_assets(parent_id) >= MAX_BUNDLE_SUB_ASSETS {
            let mut failure = fail(
                ErrorCode::BundleTooManySubAssets,
                "The bundle already has the most sub-assets a bundle takes",
            );
            failure.details = json!({ "limit": MAX_BUNDLE_SUB_ASSETS });
            return Err(failure);
        }
        let set = |field: &str| {
            sent.get(field)
                .is_some_and(|value| !value.is_null() && *value != false)
        };
        if let Some(field) = [
            "externalId",
            "overwrite",
            "returnExisting",
            "folderId",
            "folder",
            "visibility",
            "policyId",
        ]
        .into_iter()
        .find(|field| set(field))
        {
            let mut failure = fail(
                ErrorCode::BundleSubAssetFieldNotAllowed,
                "A bundle's sub-asset can't have this field",
            );
            failure.details = json!({ "field": field });
            return Err(failure);
        }
        options.insert("folderId".into(), bundle["folderId"].clone());
        options.insert("visibility".into(), bundle["visibility"].clone());
        options.insert("policyId".into(), bundle["policyId"].clone());
        if options.get("authorId").is_none_or(Value::is_null) {
            options.insert("authorId".into(), bundle["authorId"].clone());
        }
        Ok(())
    }

    /// `POST /assets/:assetId/complete`, as the API completes a bundle (Bundles.ts,
    /// completeBundle): one that is still open and has a sub-asset. It takes no more sub-assets and is
    /// `processing` until its decision; the mock decides it as any processing asset.
    fn complete_bundle(&mut self, mut bundle: Value, now: u64) -> Outcome<Value> {
        if bundle["type"] != "bundle" {
            return Err(fail(
                ErrorCode::BundleNotABundle,
                "Only bundles can be completed",
            ));
        }
        let status = bundle["bundle"]["status"].clone();
        if status != "open" {
            let mut failure = fail(ErrorCode::BundleClosed, "The bundle is no longer open");
            failure.details = json!({ "status": status });
            return Err(failure);
        }
        let id = text(&bundle["id"]).to_owned();
        if self.bundle_sub_assets(&id) == 0 {
            return Err(fail(ErrorCode::BundleEmpty, "The bundle has no sub-assets"));
        }
        bundle["updatedAt"] = now.into();
        bundle["bundle"]["status"] = "completed".into();
        bundle["classification"]["status"] = "processing".into();
        bundle["classification"]["updatedAt"] = now.into();
        self.storage.assets.insert(id.clone(), bundle.clone());
        if self.options.complete_processing {
            self.complete_bundle_children(&id)?;
            return self.moderate_stored(bundle, MockModerationTrigger::Complete, None, self.now());
        }
        Ok(bundle)
    }

    /// Like the API: `asset/duplicate-external-id` when another asset of the project than
    /// `except` already has `external_id`, naming that asset in `details.assetId`.
    fn check_external_id(&self, external_id: &str, except: Option<&str>) -> Outcome<()> {
        match self.external_id_holder(external_id, except) {
            Some(holder) => {
                let mut failure = fail(
                    ErrorCode::AssetDuplicateExternalId,
                    "An asset with this externalId already exists",
                );
                failure.details = json!({ "assetId": holder["id"] });
                Err(failure)
            }
            None => Ok(()),
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn asset_route(
        &mut self,
        method: &str,
        id: &str,
        suffix: &str,
        body: Map<String, Value>,
        q: &HashMap<String, String>,
        raw: &[u8],
        now: u64,
    ) -> Outcome<Value> {
        // Like the API's query schema: `waitFor` is `decision`, and `waitTimeout` a whole number
        // of seconds from 1 to 30. The mock settles assets only through its test hooks, so it
        // answers at once rather than holding the response.
        if (method, suffix) == ("GET", "") {
            if !is_asset_id(id) {
                return Err(validation(
                    IssueCode::InvalidFormat,
                    "assetId",
                    Some(&Value::String(id.to_owned())),
                ));
            }
            if q.get("waitFor").is_some_and(|wait| wait != "decision") {
                return Err(query_validation(
                    IssueCode::InvalidValue,
                    "waitFor",
                    q.get("waitFor"),
                ));
            }
            bounded(
                q.get("waitTimeout"),
                1,
                1,
                crate::MAX_RETRIEVE_WAIT_SECONDS as usize,
                "waitTimeout",
            )?;
            if q.get("includeTrashed")
                .is_some_and(|value| value != "true" && value != "false")
            {
                return Err(query_validation(
                    IssueCode::InvalidType,
                    "includeTrashed",
                    q.get("includeTrashed"),
                ));
            }
        }
        if (method, suffix) == ("DELETE", "")
            && q.get("permanent")
                .is_some_and(|value| value != "true" && value != "false")
        {
            return Err(query_validation(
                IssueCode::InvalidType,
                "permanent",
                q.get("permanent"),
            ));
        }
        // Like the API, the body's schema is checked before the asset is looked up.
        if (method, suffix) == ("PATCH", "") {
            // A strict schema: a field the asset can't be updated with is refused.
            if let Some(unknown) = body
                .keys()
                .find(|key| !ASSET_UPDATE_KEYS.contains(&key.as_str()))
            {
                return Err(unknown_field("", unknown));
            }
            self.assert_valid_metadata(body.get("metadata"))?;
            trim_alt_text(body.get("altText"))?;
            if body.get("name").is_some_and(Value::is_null) {
                return Err(validation(IssueCode::InvalidType, "name", body.get("name")));
            }
        }
        // Like the API, a trashed asset acts as deleted except to the trash's own operations:
        // retrieving with `includeTrashed=true`, deleting for good with `permanent=true` and
        // restoring it.
        let include_trashed = match (method, suffix) {
            ("GET", "") => q.get("includeTrashed").is_some_and(|value| value == "true"),
            ("DELETE", "") => q.get("permanent").is_some_and(|value| value == "true"),
            ("POST", "restore") => true,
            _ => false,
        };
        let mut asset = self.own_asset(id, include_trashed)?.clone();
        let folder = text(&asset["folderId"]).to_owned();
        let storage = &mut self.storage;
        match (method, suffix) {
            ("GET", "") => {
                // `includeTrashed` needs `assets:trash` whether or not the asset is in the trash.
                if include_trashed {
                    self.require_grant("assets:trash", &folder)?;
                }
                return Ok(asset);
            }
            ("DELETE", "") => {
                // A child is part of its parent's one decision: deleted only with it.
                if !asset["parentId"].is_null() {
                    return Err(fail(
                        ErrorCode::AssetChildNotDeletable,
                        "Child assets are deleted with the asset they were extracted from",
                    ));
                }
                // Deleting for good (`permanent`) bypasses the trash, so it needs the trash's
                // permission wherever the asset is.
                let permanent = include_trashed;
                if permanent {
                    self.require_grant("assets:trash", &folder)?;
                }
                return Ok(json!({ "asset": self.delete_or_trash(asset, now, None, permanent) }));
            }
            ("POST", "restore") => {
                self.require_grant("assets:trash", &folder)?;
                if asset["trashedAt"].is_null() {
                    return Err(fail(
                        ErrorCode::AssetNotTrashed,
                        "The asset isn't in the trash",
                    ));
                }
                // Like the API: an asset whose externalId a live asset took while it was in the
                // trash stays there until that externalId is free again.
                if let Some(holder) =
                    self.external_id_holder(text(&asset["externalId"]), Some(text(&asset["id"])))
                {
                    let mut failure = fail(
                        ErrorCode::AssetExternalIdTaken,
                        "Another asset now has this asset's externalId",
                    );
                    failure.details = json!({ "assetId": holder["id"] });
                    return Err(failure);
                }
                return Ok(self.restore_trashed(&asset, now, None));
            }
            ("POST", "rollback") => return self.rollback_version(asset, now),
            ("POST", "complete") => return self.complete_bundle(asset, now),
            ("GET", "children") => {
                return self.page(q, id, |child| child["parentId"] == id);
            }
            ("GET", "versions") => return self.list_versions(&asset, q),
            ("GET", "similar") => return find_similar(q),
            ("POST", "classify-features") => {
                let features = body.get("features").and_then(Value::as_object);
                if asset["type"] != "image"
                    || asset["classification"]["status"] != "completed"
                    || features.is_none_or(|f| f.is_empty())
                {
                    return Err(fail(
                        ErrorCode::ValidationInvalidRequest,
                        "Choose a completed image and at least one feature",
                    ));
                }
                if asset["content"]["status"] != "stored" {
                    return Err(fail(
                        ErrorCode::AssetContentUnavailable,
                        "The content is no longer stored",
                    ));
                }
                for (key, field) in [("personDetection", "people"), ("faceDetection", "faces")] {
                    if features
                        .and_then(|f| f.get(key))
                        .is_some_and(|v| v["enabled"] == true)
                        && asset["classification"][key]["status"] != "evaluated"
                    {
                        asset["classification"][key] = json!({"status":"evaluated",(field):[]});
                    }
                }
                storage.assets.insert(id.to_owned(), asset.clone());
                return Ok(asset);
            }
            ("POST", "retry") => {
                if asset["classification"]["status"] != "failed"
                    || asset["classification"]["moderation"]["decision"] != Value::Null
                {
                    return Err(fail(
                        ErrorCode::AssetNotRetryable,
                        "Only failed assets can be retried",
                    ));
                }
                if asset["content"]["status"] == "removed" {
                    return Err(fail(
                        ErrorCode::AssetContentUnavailable,
                        "The content is no longer stored",
                    ));
                }
                // Back to processing, to be moderated again, with an `asset.retried` event.
                apply_outcome(&mut asset, &mut storage.content, "pending", "policy", now);
                storage.assets.insert(id.to_owned(), asset.clone());
                self.record_lifecycle_event("asset.retried", &asset, api_key_actor(), None);
                return self.moderate_stored(asset, MockModerationTrigger::Retry, None, now);
            }
            ("POST", "move") => {
                // Like the API, a child asset stays in its parent's folder, moving only with it.
                if !asset["parentId"].is_null() {
                    return Err(fail(
                        ErrorCode::AssetChildNotMovable,
                        "Child assets move with the asset they were extracted from",
                    ));
                }
                let folder = body.get("folder").filter(|folder| !folder.is_null());
                let folder_id = body.get("folderId");
                let refused = match folder {
                    Some(_) => folder_id
                        .and_then(Value::as_str)
                        .is_some_and(|id| !id.is_empty()),
                    None => folder_id.is_none(),
                };
                if refused {
                    let mut failure = fail(
                        ErrorCode::ValidationInvalidRequest,
                        "Send either folderId or folder",
                    );
                    failure.details = json!({ "field": "folderId" });
                    return Err(failure);
                }
                let folder_id = if let Some(folder) = folder {
                    check_upload_folder(&body)?;
                    self.find_folder_path(folder, now)?
                } else {
                    if let Some(folder) = folder_id.and_then(Value::as_str) {
                        self.folder(folder)?;
                    }
                    folder_id.cloned().unwrap_or(Value::Null)
                };
                return Ok(self.move_with_children(&asset, folder_id, now));
            }
            ("PATCH", "") => {
                // An externalId stays unique in the project; `null` clears a field.
                if let Some(external) = body.get("externalId").and_then(Value::as_str) {
                    self.check_external_id(external, Some(id))?;
                }
                for (key, value) in body {
                    if key == "metadata" {
                        asset["metadata"] = clean_metadata(&value);
                    } else if key == "altText" {
                        if let Some(trimmed) = trim_alt_text(Some(&value))? {
                            asset["altText"] = trimmed;
                        }
                    } else {
                        asset[key] = value;
                    }
                }
                always_set(&mut asset);
                asset["updatedAt"] = now.into();
            }
            ("DELETE", "content") => return Ok(self.remove_content(asset, now, None)),
            ("GET", "parts") => return self.list_parts(&asset),
            ("POST", "parts") => {
                let Some((received, is_final)) = self.check_part(&asset, q, raw)? else {
                    return Ok(asset);
                };
                let part: u64 = q["partNumber"].parse().unwrap_or(0);
                let upload = self.uploads.get_mut(id).expect("open upload");
                upload
                    .checksums
                    .insert(part as u32, query_sha256(q, "sha256")?);
                // `wait=false` queues the final part; without `wait`, the upload's saved choice
                // applies.
                let queue = q.get("wait").map_or(upload.queue, |value| value == "false");
                let storage = &mut self.storage;
                let parts = &mut storage.content.get_mut(id).expect("content").parts;
                parts.insert(part as u32, raw.to_vec());
                let count = parts.len();
                if is_final && upload.total_sha256.is_some() {
                    let whole = storage.content[id].bytes();
                    let checked = check_sha256(upload.total_sha256.as_deref(), "file", &whole);
                    if checked.is_err() {
                        // Like the API, a file that isn't the one declared is removed.
                        storage.content.remove(id);
                        storage.assets.remove(id);
                        self.uploads.remove(id);
                    }
                    checked?;
                }
                asset["updatedAt"] = now.into();
                asset["content"]["sizeInBytes"] = received.into();
                asset["upload"]["updatedAt"] = now.into();
                // Like the API, a completed upload no longer counts parts.
                asset["upload"]["partsReceived"] =
                    if is_final { Value::Null } else { count.into() };
                if is_final {
                    asset["upload"]["expiresAt"] = Value::Null;
                    self.uploads.remove(id);
                    apply_outcome(
                        &mut asset,
                        &mut self.storage.content,
                        "pending",
                        "policy",
                        now,
                    );
                    return self.finish_upload(asset, queue, now);
                }
            }
            _ => return Err(unknown_route()),
        }
        self.storage.assets.insert(id.to_owned(), asset.clone());
        Ok(asset)
    }

    /// What an unfinished multipart upload has received.
    fn list_parts(&self, asset: &Value) -> Outcome<Value> {
        let id = text(&asset["id"]);
        let (Some(upload), Some(content)) = (self.uploads.get(id), self.storage.content.get(id))
        else {
            return Err(fail(ErrorCode::UploadNotOpen, "The upload is not open"));
        };
        let parts: Vec<Value> = content
            .parts
            .iter()
            .map(|(number, bytes)| {
                json!({ "partNumber": number, "sizeInBytes": bytes.len(),
                        "sha256": upload.checksums.get(number).cloned().flatten() })
            })
            .collect();
        Ok(json!({
            "assetId": id, "parallel": upload.parallel_part_size.is_some(),
            "partSizeInBytes": parts.first().map(|part| part["sizeInBytes"].clone()),
            "totalSizeInBytes": upload.total_size, "expiresAt": asset["upload"]["expiresAt"],
            "parts": parts,
        }))
    }

    /// Checks a part of an upload whose parts come in any order: `None` when the upload has it
    /// already, otherwise whether it is the last one missing.
    fn check_parallel_part(
        &self,
        id: &str,
        (number, size): (u64, u64),
        checksum: Option<&str>,
    ) -> Outcome<Option<bool>> {
        let upload = &self.uploads[id];
        let part_size = upload.parallel_part_size.unwrap_or(1);
        let total = upload.total_size.unwrap_or(0);
        let count = total.div_ceil(part_size);
        if number > count {
            let mut failure = fail(ErrorCode::UploadPartInvalidNumber, "No such part");
            failure.details = json!({ "partCount": count, "receivedPartNumber": number });
            return Err(failure);
        }
        let expected = if number == count {
            total - (count - 1) * part_size
        } else {
            part_size
        };
        if size != expected {
            let mut failure = fail(
                ErrorCode::UploadSizeMismatch,
                "The part's size is not accepted",
            );
            failure.details =
                json!({ "expectedSizeInBytes": expected, "receivedSizeInBytes": size });
            return Err(failure);
        }
        let Some(stored) = upload.checksums.get(&(number as u32)) else {
            return Ok(Some(upload.checksums.len() as u64 + 1 == count));
        };
        if let (Some(stored), Some(checksum)) = (stored, checksum) {
            if stored != checksum {
                let mut failure = fail(
                    ErrorCode::UploadPartConflict,
                    "The upload has this part with other bytes",
                );
                failure.details = json!({ "partNumber": number });
                return Err(failure);
            }
        }
        Ok(None)
    }

    /// Checks a later part in the API's order: the upload must be open, parts arrive in order (in
    /// any order when it started with `parallelParts`), image totals and the declared total hold,
    /// then the part itself (5 MiB unless it is the last). Returns the size received with it and
    /// whether it is the last, or `None` for a part the upload already has.
    fn check_part(
        &self,
        asset: &Value,
        q: &HashMap<String, String>,
        raw: &[u8],
    ) -> Outcome<Option<(u64, bool)>> {
        // Like the API, the query's schema comes first: a part number from 1 and, when sent, a
        // size above 0, each a whole number.
        query_count(q, "partNumber", true)?;
        query_count(q, "sizeInBytes", false)?;
        let checksum = query_sha256(q, "sha256")?;
        let id = text(&asset["id"]);
        let upload = self.uploads.get(id);
        if upload.is_none() || asset["upload"]["status"] != "uploading" {
            return Err(fail(ErrorCode::UploadNotOpen, "The upload is not open"));
        }
        if q.get("sizeInBytes")
            .is_some_and(|size| *size != raw.len().to_string())
        {
            return Err(invalid("sizeInBytes does not match the body"));
        }
        let expected = asset["upload"]["partsReceived"].as_u64().unwrap_or(0) + 1;
        let received_number = q.get("partNumber").and_then(|n| n.parse::<u64>().ok());
        let parallel = upload.is_some_and(|upload| upload.parallel_part_size.is_some());
        let mut is_final = q.get("isFinal").is_some_and(|value| value == "true");
        // Like the API: an upload has at most 10,000 parts.
        if parallel {
            let part = (received_number.unwrap_or(0), raw.len() as u64);
            match self.check_parallel_part(id, part, checksum.as_deref())? {
                Some(last) => is_final = last,
                None => return Ok(None),
            }
        } else if received_number != Some(expected) || expected > MAX_UPLOAD_PARTS {
            let mut failure = fail(
                ErrorCode::UploadPartInvalidNumber,
                &format!("Expected part {expected}"),
            );
            failure.details = json!({
                "expectedPartNumber": expected, "receivedPartNumber": received_number,
            });
            return Err(failure);
        }
        check_sha256(checksum.as_deref(), "part", raw)?;
        let received = asset["content"]["sizeInBytes"].as_u64().unwrap_or(0) + raw.len() as u64;
        let total = upload.and_then(|upload| upload.total_size);
        let error = image_size_error(text(&asset["type"]), received, is_final)
            .or_else(|| total_size_error(total, received, is_final));
        if let Some(code) = error {
            return Err(size_failure(code, "The parts' size is not accepted"));
        }
        check_part_size(raw.len() as u64, is_final || parallel)?;
        Ok(Some((received, is_final)))
    }

    /// Project assets accepted by `include`, filtered, sorted and paged like the API. A cursor
    /// is tied to `scope` (the filter or parent) and the sort, so it only continues the query it
    /// came from.
    fn page(
        &self,
        q: &HashMap<String, String>,
        scope: &str,
        include: impl Fn(&Value) -> bool,
    ) -> Outcome<Value> {
        // In the API's order: the query schema (page size, then sort), then the filter.
        let size = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
        let ordering = cursor_ordering(q, NEWEST_FIRST)?;
        let filter = q
            .get("filter")
            .map(|expression| parse_filter(expression))
            .transpose()?;
        let items: Vec<&Value> = self
            .storage
            .assets
            .values()
            .filter(|asset| asset["projectId"] == self.options.project_id.as_str())
            .filter(|asset| include(asset))
            .filter(|asset| filter.as_ref().is_none_or(|filter| filter.matches(asset)))
            .collect();
        keyset_page(items, &ordering, q.get("cursor"), scope, size)
    }

    /// Keyword search like the API: every whitespace-separated query token (case-insensitive, at
    /// most 8 distinct) must match some searchable field: name, tags, autoTags and altText at the
    /// start of a word, the others anywhere. Results rank by the API's keyword score, then newest
    /// first. Semantic search is not simulated.
    fn search(&self, q: &HashMap<String, String>) -> Outcome<Value> {
        use base64::Engine;
        // Like the API's query schema: a trimmed query of 1 to 200 characters, 1 to 20 results.
        let Some(sent) = q.get("query") else {
            return Err(validation(IssueCode::InvalidType, "query", None));
        };
        let query = sent.trim();
        if query.is_empty() {
            return Err(query_validation(IssueCode::TooSmall, "query", Some(sent)));
        }
        // JavaScript counts string length in UTF-16 code units.
        if query.encode_utf16().count() > 200 {
            return Err(query_validation(IssueCode::TooBig, "query", Some(sent)));
        }
        let page_size = bounded_coerced(q.get("pageSize"), 10, 1, 20, "pageSize")?;
        let mode = match q.get("mode").map(String::as_str) {
            None => "hybrid",
            Some(mode @ ("keyword" | "semantic" | "hybrid")) => mode,
            Some(_) => {
                return Err(query_validation(
                    IssueCode::InvalidValue,
                    "mode",
                    q.get("mode"),
                ))
            }
        };
        let uploader_id = q.get("uploaderId");
        if uploader_id.is_some_and(|id| !discussions::is_id(id, "upl")) {
            return Err(query_validation(
                IssueCode::InvalidFormat,
                "uploaderId",
                uploader_id,
            ));
        }
        let folder_id = q.get("folderId").filter(|id| !id.is_empty());
        let filter_subtree = match folder_id {
            None => None,
            Some(root) => {
                self.folder(root)?;
                let mut subtree = std::collections::HashSet::new();
                subtree.insert(root.clone());
                loop {
                    let before = subtree.len();
                    for (id, folder) in &self.storage.folders {
                        if folder["projectId"] == self.options.project_id.as_str()
                            && folder["parentId"]
                                .as_str()
                                .is_some_and(|parent| subtree.contains(parent))
                        {
                            subtree.insert(id.clone());
                        }
                    }
                    if subtree.len() == before {
                        break;
                    }
                }
                Some(subtree)
            }
        };
        let raw_accept = q.get("accept").filter(|value| !value.is_empty());
        let accept: Option<Vec<String>> = raw_accept.map(|raw| split_file_types(raw));
        let decision = q.get("decision");
        if let Some(value) = decision {
            if !matches!(
                value.as_str(),
                "pending" | "allowed" | "limited" | "age-restricted" | "blocked" | "purged"
            ) {
                return Err(query_validation(
                    IssueCode::InvalidValue,
                    "decision",
                    decision,
                ));
            }
        }
        let offset = match q.get("cursor") {
            None => 0usize,
            Some(raw_cursor) => {
                if raw_cursor.is_empty() || raw_cursor.len() > 2048 {
                    return Err(fail(ErrorCode::CursorInvalid, "Invalid cursor"));
                }
                let parsed = base64::engine::general_purpose::URL_SAFE_NO_PAD
                    .decode(raw_cursor)
                    .ok()
                    .and_then(|bytes| String::from_utf8(bytes).ok())
                    .and_then(|text| serde_json::from_str::<Vec<Value>>(&text).ok())
                    .filter(|arr| arr.len() == 7);
                let Some(arr) = parsed else {
                    return Err(fail(ErrorCode::CursorInvalid, "Invalid cursor"));
                };
                let valid_offset = arr[0]
                    .as_u64()
                    .filter(|&n| n >= 1)
                    .and_then(|n| usize::try_from(n).ok());
                let matches_filter = valid_offset.is_some()
                    && arr[1].as_str() == Some(query)
                    && arr[2].as_str() == Some(mode)
                    && arr[3].as_str() == uploader_id.map(String::as_str)
                    && arr[4].as_str() == folder_id.map(String::as_str)
                    && arr[5].as_str() == raw_accept.map(String::as_str)
                    && arr[6].as_str() == decision.map(String::as_str);
                if !matches_filter {
                    return Err(fail(ErrorCode::CursorInvalid, "Invalid cursor"));
                }
                valid_offset.expect("checked above")
            }
        };
        let normalized = query.to_lowercase();
        let mut tokens: Vec<&str> = Vec::new();
        for token in normalized.split_whitespace() {
            if tokens.len() < SEARCH_TOKENS && !tokens.contains(&token) {
                tokens.push(token);
            }
        }
        let mut matches: Vec<(u32, Vec<&str>, &Value)> = Vec::new();
        for asset in self.storage.assets.values() {
            if asset["projectId"] != self.options.project_id.as_str() {
                continue;
            }
            if uploader_id.is_some_and(|uploader| asset["uploaderId"] != uploader.as_str()) {
                continue;
            }
            if let Some(subtree) = &filter_subtree {
                if !asset["folderId"]
                    .as_str()
                    .is_some_and(|folder| subtree.contains(folder))
                {
                    continue;
                }
            }
            if accept
                .as_ref()
                .is_some_and(|types| !is_of_file_types(asset, types))
            {
                continue;
            }
            if let Some(want) = decision {
                let status = asset["classification"]["moderation"]["decision"]
                    .as_str()
                    .unwrap_or("pending");
                if status != want.as_str() {
                    continue;
                }
            }
            let values = SEARCH_FIELDS.map(|field| {
                match lookup(asset, field) {
                    _ if field == "content.extractedText" => self.retained_text(asset),
                    Value::Array(tags) => tags.iter().map(display).collect::<Vec<_>>().join(" "),
                    // Like the API, an undecided asset is found by its internal status.
                    Value::Null if field == "classification.moderation.decision" => {
                        "pending".to_owned()
                    }
                    value => display(value),
                }
                .to_lowercase()
            });
            if !tokens.iter().all(|token| {
                SEARCH_FIELDS
                    .iter()
                    .zip(&values)
                    .any(|(field, value)| matches_search_field(field, value, token))
            }) {
                continue;
            }
            let fields: Vec<&str> = SEARCH_FIELDS
                .iter()
                .zip(&values)
                .filter(|(field, value)| {
                    tokens
                        .iter()
                        .any(|token| matches_search_field(field, value, token))
                })
                .map(|(field, _)| *field)
                .collect();
            let [name, id, external_id, tags, auto_tags, ..] = &values;
            let score = if *id == normalized {
                1000
            } else if *external_id == normalized {
                950
            } else if *name == normalized {
                900
            } else if id.starts_with(&normalized) {
                800
            } else if external_id.starts_with(&normalized) {
                750
            } else if name.starts_with(&normalized) {
                700
            } else if starts_word(name, &normalized) {
                600
            } else if starts_word(tags, &normalized) {
                500
            } else if starts_word(auto_tags, &normalized) {
                450
            } else {
                100
            };
            matches.push((score, fields, asset));
        }
        matches.sort_by(|a, b| {
            b.0.cmp(&a.0)
                .then_with(|| compare(&b.2["createdAt"], &a.2["createdAt"]))
                .then_with(|| compare(&b.2["id"], &a.2["id"]))
        });
        let total = matches.len();
        let has_more = offset.saturating_add(page_size) < total;
        let next_cursor = if has_more {
            Some(
                base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(
                    json!([
                        offset + page_size,
                        query,
                        mode,
                        uploader_id,
                        folder_id,
                        raw_accept,
                        decision
                    ])
                    .to_string(),
                ),
            )
        } else {
            None
        };
        let items: Vec<Value> = matches
            .into_iter()
            .skip(offset)
            .take(page_size)
            .map(|(score, fields, asset)| json!({"asset": asset, "score": score, "matchedFields": fields}))
            .collect();
        Ok(json!({
            "query": query,
            "items": items,
            "semanticStatus": "disabled",
            "nextCursor": next_cursor,
            "hasMore": has_more,
        }))
    }

    /// A CDN request, served like the CDN: `200` with `Content-Type`, `Content-Length`,
    /// `Cache-Control`, `Cache-Tag`, the protection headers and, for still images, `ETag` and
    /// `Expires`; or a JSON error with `400`, `403` or `404`. `original` is the upload;
    /// `rendered` the image, PDF, video or audio file `content.rendered` describes; `preview` the
    /// still `content.preview` describes; and `placeholder` its ThumbHash as a PNG. A safety hold
    /// refuses every resource; delivery checks then refuse everyone (content uploading or
    /// removed, blocked, purged or failed assets), and private and age-restricted assets need the
    /// download permission. The mock converts nothing: an upload stands in for its rendered file
    /// and an image for its own preview, and the placeholder PNG for a screenshot, page or
    /// waveform.
    fn serve(
        &self,
        parts: &[String],
        raw_parts: &[&str],
        q: &HashMap<String, String>,
        headers: &HeaderMap,
    ) -> MockResponse {
        let not_found =
            || custom(ErrorCode::AssetNotFound.as_str(), 404, "Asset not found").response();
        let not_available =
            || custom("asset/not-available", 403, "Asset is not available").response();
        let no_rendered_version = || {
            custom(
                ErrorCode::AssetNoRenderedVersion.as_str(),
                404,
                "This asset has no such resource",
            )
            .response()
        };
        let invalid_transform = || {
            custom(
                ErrorCode::TransformInvalid.as_str(),
                400,
                "Invalid transform selector",
            )
            .response()
        };
        // The captions are served at `captions.vtt`.
        let resource = match parts.get(3).map_or("", String::as_str) {
            "captions.vtt" => "captions",
            resource => resource,
        };
        let selector_parts = raw_parts.get(4..).unwrap_or_default();
        // Like the CDN, the selector after the resource (as sent, still percent-encoded) is read;
        // the original, the captions and the embed page take none. Beneath `/hls/` are the stream's playlists
        // and segments, not a selector.
        let selector_text = if resource == "hls" {
            String::new()
        } else {
            selector_parts.join("/")
        };
        let Some(selector) = parse_transform_selector(&selector_text) else {
            return invalid_transform();
        };
        let has_selector = selector.lens.is_some() || selector.options.is_some();
        if matches!(resource, "original" | "captions" | "embed" | "info") && has_selector {
            return invalid_transform();
        }
        let [scope, project, _, _, ..] = parts else {
            return not_found();
        };
        if scope != "assets"
            || *project != self.options.project_id
            || ![
                "original",
                "rendered",
                "preview",
                "hls",
                "captions",
                "embed",
                "placeholder",
                "info",
            ]
            .contains(&resource)
        {
            return not_found();
        }
        // Like the CDN (CdnUtils.ts), the asset is `ext:` and its URL-encoded external ID, a
        // grant (`sig_…`) or its ID.
        let find = |field: &str, value: &str| {
            self.storage
                .assets
                .values()
                // Lookups by external ID skip the trash, as the API's do.
                .find(|asset| {
                    asset["projectId"] == project.as_str()
                        && asset[field] == value
                        && (field != "externalId" || asset["trashedAt"].is_null())
                })
        };
        let segment = raw_parts[2];
        let mut grant = None;
        let found = if segment.starts_with("sig_") {
            // Like the CDN, a grant must be signed by the key for this project, and expire no
            // more than 24 hours (and a minute of clock skew) after now.
            let now = self.now();
            let longest = (crate::MAX_SIGNED_URL_EXPIRES_IN + 60) * 1000;
            let Some(decoded) = crate::asset_grant::verify(segment, project, &self.options.api_key)
            else {
                return custom(
                    ErrorCode::SignedUrlInvalid.as_str(),
                    403,
                    "The signed asset URL's grant is invalid",
                )
                .response();
            };
            if decoded.expires_at > now + longest {
                let mut failure = custom(
                    ErrorCode::SignedUrlInvalid.as_str(),
                    403,
                    &format!(
                        "The signed URL lasts longer than {} seconds (24 hours), the longest a signed URL may last. Sign it with a shorter expiresIn.",
                        crate::MAX_SIGNED_URL_EXPIRES_IN
                    ),
                );
                failure.details =
                    json!({ "maxExpiresInSeconds": crate::MAX_SIGNED_URL_EXPIRES_IN });
                return failure.response();
            }
            if decoded.expires_at <= now {
                return custom(
                    ErrorCode::SignedUrlExpired.as_str(),
                    403,
                    "The signed URL has expired",
                )
                .response();
            }
            let found = match &decoded.asset {
                crate::asset_grant::GrantAsset::Id(id) => find("id", id),
                crate::asset_grant::GrantAsset::ExternalId(external) => {
                    find("externalId", external)
                }
            };
            grant = Some(decoded);
            found
        } else if let Some(external) = segment.strip_prefix(EXTERNAL_ID_PREFIX) {
            Some(percent_decode(external))
                .filter(|external| !external.is_empty())
                .and_then(|external| find("externalId", &external))
        } else {
            find("id", &parts[2])
        };
        // Like the CDN, a trashed asset isn't delivered, as if it were deleted, until it is
        // restored.
        let Some(asset) = found.filter(|asset| asset["trashedAt"].is_null()) else {
            return not_found();
        };
        // Like the CDN, the key that signed a grant must be able to share the asset. The mock's
        // default key has no grants and may share every asset, as a server integration's key can.
        if grant.is_some()
            && !self.grants.is_empty()
            && !self.can(
                text(&asset["folderId"]),
                &self.options.api_key,
                "assets:share",
            )
        {
            return custom(
                ErrorCode::SignedUrlSignerCannotShare.as_str(),
                403,
                "The API key that signed this URL can't share the asset",
            )
            .response();
        }
        // Like the CDN (isGrantScopeCovering): the original only with an original grant, a
        // transform grant only with matching normalized transform options on that resource, and
        // under a lens's grant only that lens's rendered and preview images, without overlays of
        // the URL's own.
        let selector_string = selector_parts.join("/");
        if grant
            .as_ref()
            .is_some_and(|grant| !grant_covers(&grant.scope, resource, &selector_string, &selector))
        {
            return custom(
                ErrorCode::SignedUrlNotGranted.as_str(),
                403,
                "This signed asset URL doesn't grant this resource",
            )
            .response();
        }
        let id = text(&asset["id"]);
        let status = text(&asset["classification"]["moderation"]["decision"]);
        let public = asset["visibility"] == "public";
        // Like the CDN (isAssetContentNotKept), removed content answers everyone as an unknown
        // asset does, before any access check and on every resource but /info, which reports it
        // unavailable.
        if resource != "info" && asset["content"]["status"] == "removed" {
            return not_found();
        }
        // A grant authorises a private asset without the API key.
        let can_download = || {
            grant.is_some()
                || self.can_download(text(&asset["folderId"]), header(headers, "x-api-key"))
        };
        // Like the CDN, a private asset answers anyone without a grant or an API key as an unknown
        // asset does, whatever its state. Its placeholder requires download access, and its info has this rule of
        // its own.
        if !public
            && grant.is_none()
            && header(headers, "x-api-key").is_empty()
            && resource != "info"
        {
            return not_found();
        }
        if resource == "info" {
            return serve_info(asset, can_download(), q, &self.full_settings());
        }
        let rendered = &asset["content"]["rendered"];
        let preview = &asset["content"]["preview"];
        // Like the CDN, a safety hold refuses every resource.
        if !asset["content"]["safetyHold"].is_null() {
            return not_available();
        }
        if resource == "placeholder" {
            // Like the CDN, a public asset's placeholder stands in for it whatever its decision, a
            // block included; a private one needs a grant or download access.
            if !public && !can_download() {
                return not_found();
            }
            // It disappears with its content.
            let thumbhash = text(&preview["thumbhash"]);
            if thumbhash.is_empty() || status == "purged" {
                return not_available();
            }
            let Some(png) = super::placeholder::placeholder_png(thumbhash) else {
                return not_available();
            };
            return cdn_response(
                png,
                &[
                    ("content-type", "image/png".into()),
                    (
                        "cache-control",
                        if !public {
                            "private, no-store"
                        } else {
                            "public, no-cache"
                        }
                        .into(),
                    ),
                    ("cache-tag", format!("asset-{id}")),
                    ("etag", format!("\"{thumbhash}\"")),
                ],
            );
        }
        let stored = self.storage.content.get(id);
        let settings = self.full_settings();
        if asset["upload"]["status"] == "uploading"
            || status == "blocked"
            || status == "purged"
            || asset["classification"]["status"] == "failed"
            || withheld_unmoderated(asset, &settings)
            || (resource == "original" && stored.is_none())
        {
            return not_available();
        }
        let Some(claims) = read_viewer_claims(q) else {
            return invalid_viewer_claims();
        };
        // Then the decision's regional outcomes for the viewer's region, which may block the asset
        // or age-restrict it for this viewer.
        let status = match viewer_status(asset, &claims) {
            Ok(status) => status,
            Err(refusal) => return refusal.response(),
        };
        if status == "age-restricted" && claims["ageConfirmed"] != true {
            return custom(
                "viewer/age-confirmation-required",
                403,
                "Age confirmation required",
            )
            .response();
        }
        let restricted = !public;
        if restricted && !can_download() {
            let mut failure = fail(
                ErrorCode::AuthPermissionDenied,
                "This API key needs assets:download permission for this asset's folder.",
            );
            failure.details = json!({ "permission": "assets:download", "role": "viewer" });
            return failure.response();
        }
        // The embed page shows any asset that may be delivered, as its viewer for the asset's type
        // or a notice that the type has none.
        if resource == "embed" {
            return cdn_response(
                MOCK_EMBED_HTML.as_bytes().to_vec(),
                &[
                    ("content-type", "text/html; charset=utf-8".into()),
                    ("cache-control", "private, no-store".into()),
                    ("cache-tag", format!("asset-{id}")),
                    ("x-content-type-options", "nosniff".into()),
                ],
            );
        }
        // Then whether the asset has the resource, and whether it is a still image that takes a
        // lens or transform: the preview always is, the rendered file only when it is an image.
        let rendered_plaintext = asset["type"] == "plaintext-document" && stored.is_some();
        if (resource == "rendered" && rendered.is_null() && !rendered_plaintext)
            || (resource == "preview" && preview.is_null())
        {
            return no_rendered_version();
        }
        // The mock prepares no HLS stream and makes no captions.
        if matches!(resource, "hls" | "captions") {
            return no_rendered_version();
        }
        let still_image =
            resource == "preview" || (resource == "rendered" && rendered["kind"] == "image");
        if !still_image && has_selector {
            return invalid_transform();
        }
        // Then the options, checked against the transform schema once the asset may be served.
        // A lens's own options are checked as the URL's are.
        let lens_options = selector
            .lens
            .as_deref()
            .and_then(|lens| self.lenses.get(lens))
            .map(|lens| lens["transform"].clone())
            .filter(Value::is_object);
        for options in lens_options
            .into_iter()
            .chain(selector.options.map(Value::Object))
        {
            let (unknown, invalid) = check_transform_options(&options);
            if !unknown.is_empty() || !invalid.is_empty() {
                let keys = [unknown, invalid].concat().join(", ");
                return custom(
                    ErrorCode::TransformOptionsInvalid.as_str(),
                    400,
                    &format!("Invalid transform options: {keys}"),
                )
                .response();
            }
        }
        // The bytes: the upload, which stands in for its own rendered file and an image's
        // preview, or the placeholder PNG for a still the mock doesn't make.
        let serves_upload = resource == "original"
            || (resource == "rendered" && rendered["kind"] != "image")
            || asset["type"] == "image";
        let (body, content_type) = if serves_upload {
            let Some(stored) = stored else {
                return not_available();
            };
            let content_type = if resource == "rendered" && rendered_plaintext {
                let mime = normalize_mime(&stored.content_type);
                let essence = if mime.is_empty() {
                    "text/plain"
                } else {
                    mime.as_str()
                };
                format!("{essence}; charset=utf-8")
            } else {
                match rendered["format"].as_str() {
                    Some(format) if resource == "rendered" => format.to_owned(),
                    _ => stored.content_type.clone(),
                }
            };
            (stored.bytes(), content_type)
        } else {
            let thumbhash = preview["thumbhash"].as_str().unwrap_or(MOCK_THUMBHASH);
            let Some(png) = super::placeholder::placeholder_png(thumbhash) else {
                return not_available();
            };
            (png, "image/png".to_owned())
        };
        let image_response = still_image || (resource == "original" && asset["type"] == "image");
        let access = if restricted { "private" } else { "public" };
        let cache_control = if q.contains_key("viewerClaims") {
            "private, no-store".into()
        } else if restricted && grant.is_none() {
            "private, no-cache".into()
        } else {
            let max_age = grant.as_ref().map_or(86_400, |grant| {
                (grant.expires_at.saturating_sub(self.now()) / 1000).min(86_400)
            });
            format!("{access}, max-age={max_age}, must-revalidate")
        };
        let mut response_headers = vec![
            ("content-type", content_type.clone()),
            ("cache-control", cache_control),
            ("cache-tag", format!("asset-{id}")),
        ];
        if image_response {
            response_headers.push(("etag", format!("\"{id}\"")));
        }
        response_headers.push(("x-content-type-options", "nosniff".into()));
        response_headers.push((
            "content-security-policy",
            "sandbox; default-src 'none'".into(),
        ));
        if is_active_content_type(&content_type) {
            response_headers.push(("content-disposition", "attachment".into()));
        }
        cdn_response(body, &response_headers)
    }

    fn can_download(&self, folder: &str, api_key: &str) -> bool {
        self.can(folder, api_key, "assets:download")
    }

    /// Whether `api_key`'s grants allow `permission` on assets in `folder`.
    fn can(&self, folder: &str, api_key: &str, permission: &str) -> bool {
        let grants = if api_key == self.options.api_key {
            self.grants.clone()
        } else {
            grants_of(api_key)
        };
        grants
            .iter()
            .filter(|grant| grant.actions.iter().any(|action| action == permission))
            .any(|grant| {
                let Some(granted) = &grant.folder_id else {
                    return true;
                };
                let mut seen = HashSet::new();
                let mut current = folder.to_owned();
                while !current.is_empty() && seen.insert(current.clone()) {
                    if current == *granted {
                        return true;
                    }
                    if !grant.include_subfolders {
                        break;
                    }
                    current = self
                        .folder(&current)
                        .map_or(String::new(), |f| text(&f["parentId"]).to_owned());
                }
                false
            })
    }
}

impl Backend {
    /// Replaces the mock API key's grants; the key itself stays the same.
    pub(super) fn set_grants(&mut self, grants: &[MockApiKeyGrant]) {
        self.grants = grants.to_vec();
    }
    pub(super) fn queue_failure(&mut self, failure: QueuedFailure) {
        self.failures.push(failure);
    }
    pub(super) fn clear_failures(&mut self) {
        self.failures.clear();
    }
    /// Registers `url`'s content, replacing any registered before; see
    /// [`MockServerClient::serve_url`](super::MockServerClient::serve_url).
    pub(super) fn serve_url(&mut self, url: &str, served: MockServedUrl) -> crate::Result<()> {
        let key = reqwest::Url::parse(url).map_err(|_| {
            crate::Error::new(ErrorCode::InvalidArgument, "url must be an absolute URL")
        })?;
        let content_type = served.content_type.trim();
        if content_type.is_empty() {
            return Err(crate::Error::new(
                ErrorCode::InvalidArgument,
                "content_type must be a content type, such as image/png",
            ));
        }
        let served = MockServedUrl::new(served.content, content_type);
        self.served_urls.insert(key.to_string(), served);
        Ok(())
    }
    pub(super) fn set_perceptual_hash(
        &mut self,
        content: Vec<u8>,
        hash: &str,
        quality: u8,
    ) -> crate::Result<()> {
        let hash = hash.trim().to_ascii_lowercase();
        if hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Err(crate::Error::new(
                ErrorCode::InvalidArgument,
                "hash must be a PDQ hash of 64 hexadecimal characters",
            ));
        }
        if quality > 100 {
            return Err(crate::Error::new(
                ErrorCode::InvalidArgument,
                "quality must be from 0 to 100",
            ));
        }
        self.perceptual_hashes.insert(content, (hash, quality));
        Ok(())
    }
    /// The content a URL upload fetches from `url`, when `serve_url` registered it.
    fn served_content(&self, url: &str) -> Option<MockServedUrl> {
        let key = reqwest::Url::parse(url).ok()?;
        self.served_urls.get(key.as_str()).cloned()
    }
    /// The oldest queued failure for this request, using up one of its times (and leaving the
    /// queue once it has none left).
    pub(super) fn take_failure(
        &mut self,
        method: &Method,
        url: &reqwest::Url,
        headers: &HeaderMap,
        body: &[u8],
    ) -> Option<QueuedFailure> {
        let operation = self.operation(method, url, headers, body);
        let index = self.failures.iter().position(|queued| {
            queued
                .options
                .operation
                .as_deref()
                .is_none_or(|target| operation.is_some_and(|op| covers(target, op)))
        })?;
        let queued = &mut self.failures[index];
        match &mut queued.remaining {
            Some(remaining) if *remaining > 1 => *remaining -= 1,
            Some(_) => return Some(self.failures.remove(index)),
            None => {}
        }
        let queued = &self.failures[index];
        Some(QueuedFailure {
            failure: queued.failure.clone(),
            options: queued.options.clone(),
            remaining: queued.remaining,
        })
    }
    /// The operation a request belongs to, by its route: an operation name in [`OPERATIONS`]. A
    /// text upload (a JSON body with `content.plainText`) is `text.classify`'s request alone, and
    /// a file or URL upload `assets.classify`'s.
    fn operation(
        &self,
        method: &Method,
        url: &reqwest::Url,
        headers: &HeaderMap,
        body: &[u8],
    ) -> Option<&'static str> {
        if let Some(rest) = under(url, &self.options.cdn_base_url) {
            let info = rest.split('/').filter(|part| !part.is_empty()).nth(3) == Some("info");
            return Some(if info {
                "cdn.getAssetInfo"
            } else {
                "cdn.serve"
            });
        }
        let rest = under(url, &self.options.api_base_url)?;
        let parts: Vec<&str> = rest.split('/').filter(|part| !part.is_empty()).collect();
        let no_wait = url
            .query_pairs()
            .any(|(key, value)| key == "wait" && value == "false");
        Some(match (method.as_str(), parts.as_slice()) {
            ("GET", ["projects", _, "events"]) => "events.list",
            ("PUT", ["projects", _, "lenses"]) => "lenses.ensure",
            ("GET", ["projects", _, "lenses"]) => "lenses.list",
            ("POST", ["projects", _, "lenses"]) => "lenses.create",
            ("GET", ["lenses", _]) => "lenses.retrieve",
            ("PATCH", ["lenses", _]) => "lenses.update",
            ("DELETE", ["lenses", _]) => "lenses.delete",
            ("GET", ["projects", _, "folders"]) => "folders.list",
            ("POST", ["projects", _, "folders"]) => "folders.create",
            ("GET", ["projects", _, "assets"]) => "assets.list",
            ("GET", ["projects", _, "assets", "search"]) => "assets.search",
            ("GET", ["projects", _, "assets", "by-external-id", _]) => {
                "assets.retrieveByExternalId"
            }
            ("POST", ["projects", _, "assets", "batch"]) => "assets.batch",
            ("POST", ["projects", _, "assets"]) if no_wait => "assets.create",
            ("POST", ["projects", _, "assets"]) if is_text_upload(headers, body) => "text.classify",
            ("POST", ["projects", _, "assets"]) => "assets.classify",
            ("GET", ["assets", _]) => "assets.retrieve",
            ("GET", ["assets", _, "timeline"]) => "assets.listTimeline",
            ("PATCH", ["assets", _]) => "assets.update",
            ("DELETE", ["assets", _]) => "assets.delete",
            ("POST", ["assets", _, "restore"]) => "assets.restore",
            ("POST", ["assets", _, "rollback"]) => "assets.rollback",
            ("GET", ["assets", _, "children"]) => "assets.listChildren",
            ("GET", ["assets", _, "versions"]) => "assets.listVersions",
            ("GET", ["assets", _, "similar"]) => "assets.findSimilar",
            ("DELETE", ["assets", _, "content"]) => "assets.removeContent",
            ("POST", ["assets", _, "classify-features"]) => "assets.classifyFeatures",
            ("POST", ["assets", _, "retry"]) => "assets.retry",
            ("POST", ["assets", _, "complete"]) => "assets.completeBundle",
            ("POST", ["assets", _, "decisions"]) => "assets.decide",
            ("POST", ["assets", _, "review-requests"]) => "assets.requestReview",
            ("POST", ["assets", _, "move"]) => "assets.move",
            ("GET" | "POST", ["assets", _, "parts"]) => "assets.uploadPart",
            ("GET", ["folders", _]) => "folders.retrieve",
            ("PATCH", ["folders", _]) => "folders.update",
            ("DELETE", ["folders", _]) => "folders.delete",
            ("POST", ["folders", _, "move"]) => "folders.move",
            ("GET", ["projects", _, "authors"]) => "authors.list",
            ("GET", ["projects", _, "authors", _]) => "authors.retrieve",
            ("PATCH", ["projects", _, "authors", _]) => "authors.update",
            ("GET", ["projects", _, "authors", _, "signals"]) => "authors.listSignals",
            ("DELETE", ["projects", _, "authors", _]) => "authors.delete",
            ("GET", ["projects", _, "authors", _, "export"]) => "authors.export",
            ("DELETE", ["projects", _, "authors", _, "avatar"]) => "authors.deleteAvatar",
            ("PATCH", ["projects", _, "authors", _, "profile"]) => "authors.updateProfile",
            ("DELETE", ["projects", _, "authors", _, "sessions"]) => "authors.endSessions",
            ("POST", ["projects", _, "discussion-imports"]) => "discussions.import",
            ("GET", ["projects", _, "domains"]) => "domains.list",
            ("POST", ["projects", _, "domains"]) => "domains.create",
            ("GET", ["domains", _]) => "domains.retrieve",
            ("PATCH", ["domains", _]) => "domains.update",
            ("DELETE", ["domains", _]) => "domains.delete",
            ("GET", ["projects", _, "shared-pages"]) => "sharedPages.list",
            ("POST", ["projects", _, "shared-pages"]) => "sharedPages.create",
            ("GET", ["shared-pages", _]) => "sharedPages.retrieve",
            ("PATCH", ["shared-pages", _]) => "sharedPages.update",
            ("DELETE", ["shared-pages", _]) => "sharedPages.delete",
            ("GET", ["projects", _, "threads"]) => "threads.list",
            ("POST", ["projects", _, "threads"]) => "threads.create",
            ("GET", ["projects", _, "posts"]) => "posts.list",
            ("GET", ["threads", _]) => "threads.retrieve",
            ("PATCH", ["threads", _]) => "threads.update",
            ("DELETE", ["threads", _]) => "threads.delete",
            ("GET", ["posts", _]) => "posts.retrieve",
            ("PATCH", ["posts", _]) => "posts.update",
            ("POST", ["posts", _, "decisions"]) => "posts.decide",
            ("GET", ["projects", _, "hash-lists"]) => "hashLists.list",
            ("POST", ["projects", _, "hash-lists"]) => "hashLists.create",
            ("GET", ["hash-lists", _]) => "hashLists.retrieve",
            ("PATCH", ["hash-lists", _]) => "hashLists.update",
            ("DELETE", ["hash-lists", _]) => "hashLists.delete",
            ("GET", ["hash-lists", _, "entries"]) => "hashLists.listEntries",
            ("POST", ["hash-lists", _, "entries"]) => "hashLists.addEntry",
            ("DELETE", ["hash-lists", _, "entries", _]) => "hashLists.removeEntry",
            ("GET", ["policies"]) => "policies.list",
            ("POST", ["policies"]) => "policies.create",
            ("GET", ["policies", _]) => "policies.retrieve",
            ("PATCH", ["policies", _]) => "policies.update",
            ("DELETE", ["policies", _]) => "policies.delete",
            ("POST", ["policies", _, "reset"]) => "policies.reset",
            ("POST", ["policies", _, "upgrade"]) => "policies.upgrade",
            ("PUT", ["policies", _, "automatic-updates"]) => "policies.setAutomaticUpdates",
            ("GET", ["projects", _, "policy"]) => "policies.retrieveAssigned",
            ("PUT", ["projects", _, "policy"]) => "policies.assign",
            ("GET", ["projects", _, "uploaders"]) => "uploaders.list",
            ("POST", ["projects", _, "uploaders"]) => "uploaders.create",
            ("PUT", ["projects", _, "uploaders"]) => "uploaders.ensure",
            ("GET", ["uploaders", _]) => "uploaders.retrieve",
            ("PATCH", ["uploaders", _]) => "uploaders.update",
            ("DELETE", ["uploaders", _]) => "uploaders.delete",
            ("GET", ["projects", _, "settings"]) => "projects.retrieveSettings",
            ("GET", ["projects", _, "usage"]) => "projects.retrieveUsage",
            ("PUT", ["projects", _, "settings"]) => "projects.replaceSettings",
            ("PATCH", ["projects", _, "settings"]) => "projects.updateSettings",
            ("GET", ["projects", _, "metadata-fields"]) => "metadataFields.list",
            ("POST", ["projects", _, "metadata-fields"]) => "metadataFields.create",
            ("PUT", ["projects", _, "metadata-fields"]) => "metadataFields.ensure",
            ("GET", ["projects", _, "metadata-fields", _]) => "metadataFields.retrieve",
            ("PATCH", ["projects", _, "metadata-fields", _]) => "metadataFields.update",
            ("DELETE", ["projects", _, "metadata-fields", _]) => "metadataFields.delete",
            _ => return None,
        })
    }
}

/// Whether a request is a text upload: a JSON body (not a raw upload) whose `content.plainText` is
/// text, as `text.classify` sends.
fn is_text_upload(headers: &HeaderMap, body: &[u8]) -> bool {
    header(headers, "x-calmlens-upload").is_empty()
        && serde_json::from_slice::<Value>(body)
            .is_ok_and(|body| body["content"]["plainText"].is_string())
}

/// Whether a failure queued for operation `target` applies to a request of `operation`:
/// conveniences fail with the request they send.
fn covers(target: &str, operation: &str) -> bool {
    target == operation
        || matches!(
            (target, operation),
            (
                "assets.waitForDecision" | "events.retrieveAsset",
                "assets.retrieve"
            ) | ("assets.iterate", "assets.list")
                | ("assets.iterateChildren", "assets.listChildren")
                | ("assets.iterateVersions", "assets.listVersions")
                | ("assets.iterateTimeline", "assets.listTimeline")
                | ("folders.iterate", "folders.list")
                | ("domains.iterate", "domains.list")
                | ("sharedPages.iterate", "sharedPages.list")
                | ("threads.iterate", "threads.list")
                | ("posts.iterate", "posts.list")
                | ("hashLists.iterate", "hashLists.list")
                | ("hashLists.iterateEntries", "hashLists.listEntries")
                | ("policies.iterate", "policies.list")
                | ("lenses.iterate", "lenses.list")
                | ("uploaders.iterate", "uploaders.list")
                | ("events.pages", "events.list")
        )
}

/// The grants a key made by [`create_mock_api_key`] carries; none for any other key.
fn grants_of(api_key: &str) -> Vec<MockApiKeyGrant> {
    api_key
        .strip_prefix("sk_test_")
        .and_then(|raw| {
            base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(raw)
                .ok()
        })
        .and_then(|raw| serde_json::from_slice(&raw).ok())
        .unwrap_or_default()
}

/// A successful CDN response with `headers` and `Content-Length`.
fn cdn_response(body: Vec<u8>, headers: &[(&str, String)]) -> MockResponse {
    let mut response = MockResponse::new(200);
    for (name, value) in headers {
        response = response.header(name, value);
    }
    response
        .header("content-length", &body.len().to_string())
        .body(body)
}

/// Like the CDN, content a browser could run as a document is served as a download.
fn is_active_content_type(content_type: &str) -> bool {
    let normalized = normalize_mime(content_type);
    [
        "image/svg+xml",
        "application/xhtml+xml",
        "text/html",
        "application/xml",
        "text/xml",
    ]
    .contains(&normalized.as_str())
        || normalized.ends_with("+xml")
}

/// Keyword search fields, in the order matches are reported.
const SEARCH_FIELDS: [&str; 11] = [
    "name",
    "id",
    "externalId",
    "tags",
    // The API leaves these out while the content is withheld, as the asset's own fields are then.
    "autoTags",
    "altText",
    "type",
    "content.format",
    "content.extension",
    "classification.moderation.decision",
    "content.extractedText",
];
/// The most distinct query tokens a keyword search uses.
const SEARCH_TOKENS: usize = 8;
/// The fields a search token matches only at the start of a word, like the API's (AssetSearch.ts).
const SEARCH_WORD_FIELDS: [&str; 4] = ["name", "tags", "autoTags", "altText"];

/// Whether `token` starts a word of `value`: at its start, or after a space, `-`, `_`, `.`, `/`
/// or `"`.
fn starts_word(value: &str, token: &str) -> bool {
    value.match_indices(token).any(|(index, _)| {
        value[..index]
            .chars()
            .next_back()
            .is_none_or(|before| " -_./\"".contains(before))
    })
}

/// Whether a search `token` matches `field`: at the start of a word of a word field, anywhere in
/// the others.
fn matches_search_field(field: &str, value: &str, token: &str) -> bool {
    if SEARCH_WORD_FIELDS.contains(&field) {
        starts_word(value, token)
    } else {
        value.contains(token)
    }
}

/// Whether an asset's content was purged, like the API: a reviewer purged it, or it was removed
/// by policy or disposed of.
fn content_purged(asset: &Value) -> bool {
    let moderation = &asset["classification"]["moderation"];
    moderation["decision"] == "purged"
        || (asset["content"]["status"] == "removed"
            && matches!(
                text(&asset["content"]["removalReason"]),
                "policy" | "disposed"
            ))
        || moderation["history"].as_array().is_some_and(|entries| {
            entries.iter().any(|entry| {
                entry["type"] == "decided"
                    && entry["decision"] == "purged"
                    && entry["applied"] == true
            })
        })
}

/// A list's `sort` query value as the API parses it: comma-separated fields from `fields`,
/// each descending when prefixed with `-`, none repeated and at most `max`, as
/// `(field, ascending)`. `None` when the request sends none.
fn parse_sort(
    q: &HashMap<String, String>,
    fields: &[&str],
    max: usize,
) -> Outcome<Option<Vec<(String, bool)>>> {
    let Some(value) = q.get("sort") else {
        return Ok(None);
    };
    let sent = Value::String(value.clone());
    let mut sort: Vec<(String, bool)> = Vec::new();
    for part in value.split(',').map(str::trim) {
        let field = part.strip_prefix('-').unwrap_or(part);
        let well_formed = field
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic())
            && field.chars().all(|c| c.is_ascii_alphanumeric() || c == '.');
        if !well_formed || !fields.contains(&field) {
            return Err(validation(IssueCode::InvalidValue, "sort", Some(&sent)));
        }
        if sort.iter().any(|(f, _)| f == field) {
            return Err(issue_failure(Issue {
                path: "sort".into(),
                code: IssueCode::InvalidValue,
                value: Some(sent),
                key: Some(field.to_owned()),
                variant: Some("duplicate"),
            }));
        }
        sort.push((field.to_owned(), !part.starts_with('-')));
    }
    if sort.len() > max {
        return Err(validation_for(
            IssueCode::InvalidValue,
            "sort",
            Some(&sent),
            "too-many",
        ));
    }
    Ok(Some(sort))
}

/// A cursor list's ordering by `createdAt` or `id` from its `sort`, as `(field, ascending)`:
/// `default` without one, with the `id` tie-breaker added like the API.
fn cursor_ordering(
    q: &HashMap<String, String>,
    default: (&str, bool),
) -> Outcome<Vec<(String, bool)>> {
    let mut ordering = parse_sort(q, &["createdAt", "id"], 2)?
        .filter(|sort| !sort.is_empty())
        .unwrap_or_else(|| vec![(default.0.to_owned(), default.1)]);
    if !ordering.iter().any(|(field, _)| field == "id") {
        ordering.push(("id".into(), ordering[0].1));
    }
    Ok(ordering)
}

/// Newest first: the default order of most cursor lists.
const NEWEST_FIRST: (&str, bool) = ("createdAt", false);

/// Sorts `items` by `ordering` (which ends with the `id` tie-breaker) and returns the page of up
/// to `size` items after `cursor`, like the API's cursor lists. A cursor holds the ordering
/// values of the last item it follows and continues only the query (`scope` and ordering) it
/// came from; `id` and `name` values are text, the others numbers.
fn keyset_page(
    mut items: Vec<&Value>,
    ordering: &[(String, bool)],
    cursor: Option<&String>,
    scope: &str,
    size: usize,
) -> Outcome<Value> {
    let order = |a: &Value, b: &Value| {
        ordering
            .iter()
            .map(|(field, ascending)| {
                let order = compare(&a[field], &b[field]);
                if *ascending {
                    order
                } else {
                    order.reverse()
                }
            })
            .find(|order| order.is_ne())
            .unwrap_or(Ordering::Equal)
    };
    items.sort_by(|a, b| order(a, b));
    let ordering_json: Vec<Value> = ordering
        .iter()
        .map(|(field, ascending)| {
            json!({"field": field, "direction": if *ascending { "asc" } else { "desc" }})
        })
        .collect();
    let signature = json!([scope, ordering_json]).to_string();
    let engine = base64::engine::general_purpose::STANDARD;
    if let Some(cursor) = cursor {
        let values: Vec<Value> = engine
            .decode(cursor)
            .ok()
            .and_then(|raw| serde_json::from_slice::<Value>(&raw).ok())
            .filter(|parsed| parsed["scope"] == signature.as_str())
            .and_then(|parsed| parsed["values"].as_array().cloned())
            .filter(|values| {
                values.len() == ordering.len()
                    && values.iter().zip(ordering).all(|(value, (field, _))| {
                        if field == "id" || field == "name" {
                            value.is_string()
                        } else {
                            value.is_number()
                        }
                    })
            })
            .ok_or_else(|| fail(ErrorCode::CursorInvalid, "Invalid cursor"))?;
        let boundary: Map<String, Value> = ordering
            .iter()
            .map(|(field, _)| field.clone())
            .zip(values)
            .collect();
        let boundary = Value::Object(boundary);
        items.retain(|item| order(item, &boundary).is_gt());
    }
    let has_more = items.len() > size;
    items.truncate(size);
    let next_cursor = match items.last() {
        Some(last) if has_more => {
            let values: Vec<Value> = ordering
                .iter()
                .map(|(field, _)| last[field].clone())
                .collect();
            let cursor = json!({"scope": signature, "values": values});
            Value::from(engine.encode(cursor.to_string()))
        }
        _ => Value::Null,
    };
    Ok(json!({ "items": items, "nextCursor": next_cursor, "hasMore": has_more }))
}

/// Orders JSON values: null first, then numbers numerically, then everything else as text.
fn compare(a: &Value, b: &Value) -> Ordering {
    match (a, b) {
        (Value::Null, Value::Null) => Ordering::Equal,
        (Value::Null, _) => Ordering::Less,
        (_, Value::Null) => Ordering::Greater,
        _ => match (a.as_f64(), b.as_f64()) {
            (Some(a), Some(b)) => a.total_cmp(&b),
            _ => display(a).cmp(&display(b)),
        },
    }
}

/// An asset list filter as the API reads it (zodbase/rsql with @rsql/parser): `;` (and), which
/// binds tighter than `,` (or), `( … )` groups, quoted or unquoted values, and only the fields
/// and operators in `asset_filters`. Anything else is `filter/invalid`.
/// Alternatives (`,`) of terms (`;`) that must all hold.
struct Filter(Vec<Vec<Term>>);
enum Term {
    Comparison(Comparison),
    Group(Filter),
}
struct Comparison {
    field: &'static str,
    /// Whether the field holds a list, such as tags.
    list: bool,
    operator: &'static str,
    values: Vec<Operand>,
}
/// A filter value read by its field's type: `null` only on a nullable field, a number on a
/// number field, and text otherwise.
enum Operand {
    Null,
    Number(f64),
    Text(String),
}
/// Characters that end an unquoted selector or value (@rsql/ast ReservedChars).
const RESERVED: &[char] = &[
    '"', '\'', '(', ')', ';', ',', '=', '!', '~', '<', '>', ' ', '\n', '\t', '\r',
];
fn invalid_filter() -> Failure {
    fail(ErrorCode::FilterInvalid, "Invalid filter")
}
/// Walks `text` outside quotes (honouring `\` escapes), calling `visit` with each character's
/// index, the character and the parenthesis depth before it.
fn scan(text: &str, mut visit: impl FnMut(usize, char, i32) -> bool) -> Option<i32> {
    let (mut depth, mut quote, mut escaped) = (0i32, None, false);
    for (index, c) in text.char_indices() {
        if let Some(q) = quote {
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == q {
                quote = None;
            }
            continue;
        }
        if !visit(index, c, depth) {
            return None;
        }
        match c {
            '"' | '\'' => quote = Some(c),
            '(' => depth += 1,
            ')' => depth -= 1,
            _ => {}
        }
    }
    quote.is_none().then_some(depth)
}
/// The expression inside `( … )` when the parentheses enclose all of `text`.
fn unwrap_group(text: &str) -> Option<&str> {
    if !text.starts_with('(') || !text.ends_with(')') {
        return None;
    }
    let mut closes_early = false;
    scan(text, |index, c, depth| {
        if c == ')' && depth == 1 && index != text.len() - 1 {
            closes_early = true;
        }
        true
    })?;
    (!closes_early).then(|| &text[1..text.len() - 1])
}
fn split_top(expression: &str, separator: char) -> Outcome<Vec<&str>> {
    let (mut parts, mut start) = (Vec::new(), 0);
    let depth = scan(expression, |index, c, depth| {
        if c == separator && depth == 0 {
            parts.push(&expression[start..index]);
            start = index + 1;
        }
        depth >= 0
    });
    if depth != Some(0) {
        return Err(invalid_filter());
    }
    parts.push(&expression[start..]);
    Ok(parts)
}
/// One value token: a quoted string with `\` escapes, or unquoted text without reserved
/// characters.
fn value_token(value: &str) -> Outcome<String> {
    let value = value.trim();
    match value.chars().next() {
        Some(q @ ('"' | '\'')) => {
            let mut out = String::new();
            let mut chars = value[1..].chars();
            while let Some(c) = chars.next() {
                match c {
                    '\\' => out.push(chars.next().ok_or_else(invalid_filter)?),
                    c if c == q => {
                        return chars
                            .as_str()
                            .is_empty()
                            .then_some(out)
                            .ok_or_else(invalid_filter)
                    }
                    c => out.push(c),
                }
            }
            Err(invalid_filter())
        }
        _ if value.is_empty() || value.contains(RESERVED) => Err(invalid_filter()),
        _ => Ok(value.to_owned()),
    }
}
fn parse_filter(expression: &str) -> Outcome<Filter> {
    if expression.trim().is_empty() {
        return Err(invalid_filter());
    }
    parse_group(expression)
}
fn parse_group(expression: &str) -> Outcome<Filter> {
    let mut alternatives = Vec::new();
    for alternative in split_top(expression, ',')? {
        let mut terms = Vec::new();
        for term in split_top(alternative, ';')? {
            let term = term.trim();
            if let Some(group) = unwrap_group(term) {
                terms.push(Term::Group(parse_group(group)?));
                continue;
            }
            terms.push(Term::Comparison(parse_comparison(term)?));
        }
        alternatives.push(terms);
    }
    Ok(Filter(alternatives))
}
fn parse_comparison(term: &str) -> Outcome<Comparison> {
    let selector_end = term.find(RESERVED).unwrap_or(term.len());
    let (selector, rest) = term.split_at(selector_end);
    let rest = rest.trim_start();
    // A canonical operator, or a FIQL-style `=word=` the API then refuses.
    let operator_len = ["==", "!=", "<=", ">=", "<", ">"]
        .into_iter()
        .find(|operator| rest.starts_with(operator))
        .map(str::len)
        .or_else(|| {
            let word = rest.strip_prefix('=')?;
            let letters = word.bytes().take_while(u8::is_ascii_lowercase).count();
            word[letters..].starts_with('=').then_some(letters + 2)
        })
        .ok_or_else(invalid_filter)?;
    let (field, kind, nullable, operators) = *asset_filters::ASSET_FILTER_FIELDS
        .iter()
        .find(|(name, _, _, _)| *name == selector)
        .ok_or_else(invalid_filter)?;
    let operator = *operators
        .iter()
        .find(|operator| **operator == &rest[..operator_len])
        .ok_or_else(invalid_filter)?;
    let raw = rest[operator_len..].trim();
    let tokens = match raw.strip_prefix('(') {
        Some(list) => {
            let list = list.strip_suffix(')').ok_or_else(invalid_filter)?;
            split_top(list, ',')?
        }
        None => vec![raw],
    };
    let mut values = Vec::new();
    for token in tokens {
        let text = value_token(token)?;
        values.push(if nullable && text == "null" {
            Operand::Null
        } else if kind == "number" {
            text.trim()
                .parse::<f64>()
                .ok()
                .filter(|number| number.is_finite() && !text.trim().is_empty())
                .map(Operand::Number)
                .ok_or_else(invalid_filter)?
        } else {
            Operand::Text(text)
        });
    }
    Ok(Comparison {
        field,
        list: kind == "list",
        operator,
        values,
    })
}
fn wildcard(pattern: &str, value: &str) -> bool {
    match pattern.split_once('*') {
        None => pattern == value,
        Some((prefix, rest)) => {
            let Some(value) = value.strip_prefix(prefix) else {
                return false;
            };
            (0..=value.len())
                .filter(|index| value.is_char_boundary(*index))
                .any(|index| wildcard(rest, &value[index..]))
        }
    }
}
impl Operand {
    /// Whether a present value equals this one, as SQL `=` compares them (case-sensitively).
    fn equals(&self, actual: &Value) -> bool {
        match self {
            Operand::Null => false,
            Operand::Number(number) => actual.as_f64() == Some(*number),
            Operand::Text(text) => actual.as_str() == Some(text.as_str()),
        }
    }
    /// A `*` pattern, matched regardless of case, when this is text that holds one.
    fn pattern(&self) -> Option<String> {
        match self {
            Operand::Text(text) if text.contains('*') => Some(text.to_lowercase()),
            _ => None,
        }
    }
    fn order(&self, actual: &Value) -> Option<Ordering> {
        match self {
            Operand::Null => None,
            Operand::Number(number) => actual.as_f64().map(|left| left.total_cmp(number)),
            Operand::Text(text) => actual.as_str().map(|left| left.cmp(text.as_str())),
        }
    }
}
impl Filter {
    fn matches(&self, asset: &Value) -> bool {
        self.0.iter().any(|terms| {
            terms.iter().all(|term| match term {
                Term::Group(group) => group.matches(asset),
                Term::Comparison(comparison) => comparison.matches(asset),
            })
        })
    }
}
impl Comparison {
    /// Like SQL, a comparison never matches a missing value, except `==null`.
    fn matches(&self, asset: &Value) -> bool {
        let actual = lookup(asset, self.field);
        let first = &self.values[0];
        if self.list {
            // A list holds any of the values (=in=) or none of them (=out=); a missing list holds
            // none. Its other operators are refused when the filter is parsed.
            let items = actual.as_array().map(Vec::as_slice).unwrap_or_default();
            let held = self
                .values
                .iter()
                .any(|operand| items.iter().any(|item| operand.equals(item)));
            return held == (self.operator == "=in=");
        }
        if actual.is_null() {
            return self.operator == "==" && matches!(first, Operand::Null);
        }
        let items = [actual];
        let equals = |operand: &Operand| match operand.pattern() {
            Some(pattern) => items.iter().any(|item| {
                item.as_str()
                    .is_some_and(|text| wildcard(&pattern, &text.to_lowercase()))
            }),
            None => items.iter().any(|item| operand.equals(item)),
        };
        let listed = |operand: &Operand| items.iter().any(|item| operand.equals(item));
        let order = |test: fn(Ordering) -> bool| {
            items.iter().any(|item| first.order(item).is_some_and(test))
        };
        match self.operator {
            "==" => equals(first),
            "!=" => matches!(first, Operand::Null) || !equals(first),
            // Lists compare exactly: `*` is a wildcard only in `==` and `!=`.
            "=in=" => self.values.iter().any(listed),
            "=out=" => {
                !self
                    .values
                    .iter()
                    .any(|value| matches!(value, Operand::Null))
                    && !self.values.iter().any(listed)
            }
            ">" => order(Ordering::is_gt),
            ">=" => order(Ordering::is_ge),
            "<" => order(Ordering::is_lt),
            _ => order(Ordering::is_le),
        }
    }
}

/// How many bits two hex hashes of 64 characters differ by; `None` for a hash that isn't one.
fn hash_distance(a: &str, b: &str) -> Option<u32> {
    if a.len() != 64 || b.len() != 64 {
        return None;
    }
    (0..64).step_by(16).try_fold(0, |distance, start| {
        let x = u64::from_str_radix(&a[start..start + 16], 16).ok()?;
        let y = u64::from_str_radix(&b[start..start + 16], 16).ok()?;
        Some(distance + (x ^ y).count_ones())
    })
}

/// Whether a grant's scope serves the resource and selector asked for, as the CDN decides: the
/// original's scope serves everything, `All` everything but the original, a transform grant only
/// that resource with matching normalized transform options, and a lens's scope only that lens's
/// `rendered` and `preview` images, with no overlays of the URL's own; info stays readable.
fn grant_covers(
    scope: &crate::asset_grant::GrantScope,
    resource: &str,
    selector_string: &str,
    selector: &crate::contract_checks::TransformSelector,
) -> bool {
    use crate::asset_grant::{signed_transform_selector, transform_hash, GrantScope};
    match scope {
        GrantScope::Original => true,
        GrantScope::All => resource != "original",
        GrantScope::Lens(_) | GrantScope::Transform(_) if resource == "info" => true,
        GrantScope::Transform(hash) => {
            resource != "original"
                && !signed_transform_selector(selector_string).is_empty()
                && transform_hash(resource, selector_string) == *hash
        }
        GrantScope::Lens(lens) => {
            matches!(resource, "rendered" | "preview")
                && selector.lens.as_deref() == Some(lens.as_str())
                && !selector
                    .options
                    .as_ref()
                    .is_some_and(|options| options.contains_key("overlays"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Backend;
    use crate::testing::MockOptions;
    use reqwest::{header::HeaderMap, Method};
    use serde_json::Value;

    /// Like the CDN, a lens or transform after the embed page is refused before the asset is
    /// looked up. The SDK refuses such selectors itself, so the path is sent directly.
    #[test]
    fn refuses_selectors_after_the_embed_page_before_the_asset_lookup() {
        let options = MockOptions::new();
        let base = format!(
            "{}/assets/{}/missing",
            options.cdn_base_url, options.project_id
        );
        let mut backend = Backend::new(options);
        for (path, status, code) in [
            ("embed/width=10", 400, "transform/invalid"),
            ("embed/@thumbnail", 400, "transform/invalid"),
        ] {
            let url = reqwest::Url::parse(&format!("{base}/{path}")).unwrap();
            let response = backend
                .handle(&Method::GET, &url, &HeaderMap::new(), &[])
                .unwrap();
            let body: Value = serde_json::from_slice(&response.body).unwrap();
            assert_eq!(
                (response.status, body["code"].as_str()),
                (status, Some(code)),
                "{path}"
            );
        }
    }

    /// The metadata scenario in `testdata/mock-scenarios.json` passes metadata the SDK's types
    /// can't hold, so its runner skips it: each step's metadata gets the step's outcome here.
    #[test]
    fn metadata_is_checked_like_the_api_schema() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/testdata/mock-scenarios.json");
        let file: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        let scenario = file["scenarios"]
            .as_array()
            .unwrap()
            .iter()
            .find(|scenario| {
                scenario["steps"].as_array().unwrap().iter().any(|step| {
                    step["expect"]["error"]["details"]["issues"][0]["path"] == "metadata"
                })
            })
            .expect("a metadata scenario");
        let mut backend = Backend::new(MockOptions::default());
        let (mut refused, mut accepted) = (0, 0);
        for step in scenario["steps"].as_array().unwrap() {
            if step["operation"] == "metadataFields.create" {
                let body = step["args"].as_object().unwrap();
                if let Err(err) = backend.create_metadata_field(body) {
                    panic!(
                        "create_metadata_field failed: {}: {}",
                        err.code, err.message
                    );
                }
                continue;
            }
            let Some(metadata) = step["args"].get("metadata") else {
                continue;
            };
            let outcome = backend.assert_valid_metadata(Some(metadata));
            match step["expect"].get("error") {
                Some(error) => {
                    refused += 1;
                    let failure = outcome.expect_err(&metadata.to_string());
                    assert_eq!(failure.code, error["code"], "{metadata}");
                    assert_eq!(failure.status, error["status"], "{metadata}");
                    if let Some(want) = error["details"]["issues"]
                        .as_array()
                        .and_then(|i| i.first())
                    {
                        let issue = &failure.details["issues"][0];
                        assert_eq!(issue["path"], want["path"], "{metadata}");
                        assert_eq!(issue["code"], want["code"], "{metadata}");
                    }
                }
                None => {
                    accepted += 1;
                    assert!(outcome.is_ok(), "{metadata}");
                }
            }
        }
        assert!(
            refused > 0 && accepted > 0,
            "the scenario refuses and accepts metadata"
        );
    }

    /// A backend and a request to `POST /projects/project-1/assets?<query>` with `headers`.
    fn upload(
        backend: &mut Backend,
        query: &str,
        headers: &[(&'static str, &str)],
        body: &[u8],
    ) -> (u16, Value, HeaderMap) {
        let url = reqwest::Url::parse(&format!(
            "{}/projects/project-1/assets?{query}",
            backend.options.api_base_url
        ))
        .unwrap();
        let mut map = HeaderMap::new();
        map.insert("x-api-key", backend.options.api_key.parse().unwrap());
        for (name, value) in headers {
            map.insert(*name, value.parse().unwrap());
        }
        let response = backend.handle(&Method::POST, &url, &map, body).unwrap();
        let body = serde_json::from_slice(&response.body).unwrap();
        (response.status, body, response.headers)
    }

    fn form(boundary: &str, options: &str, file: &[u8]) -> Vec<u8> {
        [
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n{options}\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"file\"\r\nContent-Type: image/png\r\n\r\n").as_bytes(),
            file,
            format!("\r\n--{boundary}--\r\n").as_bytes(),
        ]
        .concat()
    }

    /// Like the API, a create that names asset fields in its query is refused with the fields,
    /// before anything is stored, whether its body is JSON or an upload form.
    #[test]
    fn refuses_upload_options_in_the_query() {
        let mut backend = Backend::new(MockOptions::new());
        let text = br#"{"name":"note.txt","content":{"plainText":"hello","type":"text/plain"}}"#;
        let (status, body, _) = upload(
            &mut backend,
            "wait=false&externalId=d&authorId=pupil-7&context=%7B%7D",
            &[("content-type", "application/json")],
            text,
        );
        assert_eq!(
            (status, body["code"].as_str()),
            (400, Some("upload/options-in-query"))
        );
        assert_eq!(
            body["details"]["fields"],
            serde_json::json!(["authorId", "context", "externalId"])
        );
        let (status, body, _) = upload(
            &mut backend,
            "wait=false&contentType=image%2Fpng&name=cat.png",
            &[
                ("content-type", "multipart/form-data; boundary=b"),
                ("x-calmlens-upload", "content"),
            ],
            &form("b", r#"{"name":"cat.png"}"#, b"png"),
        );
        assert_eq!(
            (status, body["code"].as_str()),
            (400, Some("upload/options-in-query"))
        );
        assert_eq!(body["details"]["fields"], serde_json::json!(["name"]));
        assert!(backend.storage.assets.is_empty());
    }

    /// Like the API's strict schema, an asset update naming a field it can't update is refused
    /// with `validation/unknown-field` at the request's root, and the asset is left unchanged.
    #[test]
    fn asset_updates_refuse_unknown_fields() {
        let mut backend = Backend::new(MockOptions::new());
        let (status, created, _) = upload(
            &mut backend,
            "",
            &[("content-type", "application/json")],
            br#"{"name":"note.txt","content":{"plainText":"hello","type":"text/plain"}}"#,
        );
        assert!(status < 300, "{created}");
        let id = created["id"].as_str().unwrap().to_owned();
        let url =
            reqwest::Url::parse(&format!("{}/assets/{id}", backend.options.api_base_url)).unwrap();
        let mut headers = HeaderMap::new();
        headers.insert("x-api-key", backend.options.api_key.parse().unwrap());
        headers.insert("content-type", "application/json".parse().unwrap());
        let response = backend
            .handle(
                &Method::PATCH,
                &url,
                &headers,
                br#"{"name":"renamed.txt","folderId":null}"#,
            )
            .unwrap();
        let body: Value = serde_json::from_slice(&response.body).unwrap();
        assert_eq!(
            (response.status, body["code"].as_str()),
            (400, Some("validation/invalid-request"))
        );
        assert_eq!(body["details"]["issues"][0]["path"], "");
        assert_eq!(
            body["details"]["issues"][0]["code"],
            "validation/unknown-field"
        );
        assert_eq!(backend.storage.assets[&id]["name"], "note.txt");
        // The fields an update takes are accepted.
        let response = backend
            .handle(&Method::PATCH, &url, &headers, br#"{"name":"renamed.txt"}"#)
            .unwrap();
        assert_eq!(response.status, 200);
        assert_eq!(backend.storage.assets[&id]["name"], "renamed.txt");
    }

    /// A raw upload must be an upload form: its file's own type is refused with 415.
    #[test]
    fn refuses_a_raw_upload_that_is_not_a_form() {
        let mut backend = Backend::new(MockOptions::new());
        let (status, body, _) = upload(
            &mut backend,
            "wait=false&contentType=image%2Fpng",
            &[
                ("content-type", "image/png"),
                ("x-calmlens-upload", "content"),
            ],
            b"png",
        );
        assert_eq!(
            (status, body["code"].as_str()),
            (415, Some("request/unsupported-content-type"))
        );
        assert!(backend.storage.assets.is_empty());
    }

    /// A retried upload form with a new boundary replays the first response; the same key with
    /// other options is refused as reused.
    #[test]
    fn upload_form_fingerprints_ignore_the_boundary_but_not_the_options() {
        let mut backend = Backend::new(MockOptions::new());
        let send = |backend: &mut Backend, boundary: &str, options: &str| {
            upload(
                backend,
                "wait=false&contentType=image%2Fpng&sizeInBytes=3",
                &[
                    (
                        "content-type",
                        &format!("multipart/form-data; boundary={boundary}"),
                    ),
                    ("x-calmlens-upload", "content"),
                    ("idempotency-key", "upload-1"),
                ],
                &form(boundary, options, b"png"),
            )
        };
        let (status, first, _) = send(&mut backend, "first", r#"{"name":"cat.png"}"#);
        assert_eq!((status, first["name"].as_str()), (200, Some("cat.png")));
        let (status, replay, headers) = send(&mut backend, "second", r#"{"name":"cat.png"}"#);
        assert_eq!((status, &replay), (200, &first));
        assert_eq!(headers.get("idempotent-replayed").unwrap(), "true");
        let (status, reused, _) = send(&mut backend, "third", r#"{"name":"dog.png"}"#);
        assert_eq!(
            (status, reused["code"].as_str()),
            (409, Some("idempotency/key-reused"))
        );
        assert_eq!(backend.storage.assets.len(), 1);
    }

    #[test]
    fn legacy_metadata_arrays_and_non_map_metadata_follow_the_api_schema() {
        use serde_json::json;
        let mut backend = Backend::new(MockOptions::new());
        if let Err(err) = backend.create_metadata_field(
            json!({ "id": "views", "title": "Views", "type": "number" })
                .as_object()
                .unwrap(),
        ) {
            panic!(
                "create_metadata_field failed: {}: {}",
                err.code, err.message
            );
        }

        let request = |backend: &mut Backend, method: Method, path: &str, body: &Value| {
            let url =
                reqwest::Url::parse(&format!("{}{path}", backend.options.api_base_url)).unwrap();
            let mut headers = HeaderMap::new();
            headers.insert("x-api-key", backend.options.api_key.parse().unwrap());
            headers.insert("content-type", "application/json".parse().unwrap());
            let response = backend
                .handle(&method, &url, &headers, &serde_json::to_vec(body).unwrap())
                .unwrap();
            let parsed: Value = serde_json::from_slice(&response.body).unwrap();
            (response.status, parsed)
        };

        // Non-object / non-array values fail with validation/invalid-value at "metadata".
        for bad in [json!("x"), json!(5), json!(true)] {
            let (status, body) = request(
                &mut backend,
                Method::POST,
                "/projects/project-1/assets?wait=true",
                &json!({ "name": "x", "url": "https://example.com", "metadata": bad }),
            );
            assert_eq!(status, 400);
            assert_eq!(body["details"]["issues"][0]["path"], "metadata");
            assert_eq!(
                body["details"]["issues"][0]["code"],
                "validation/invalid-value"
            );
        }

        // Invalid legacy array items report per-item/per-field paths and codes.
        let long_id = "a".repeat(256);
        let item_cases = vec![
            (json!([123]), "metadata.0", "validation/invalid-type"),
            (json!([{}]), "metadata.0.id", "validation/invalid-type"),
            (
                json!([{"id": 123, "value": "x"}]),
                "metadata.0.id",
                "validation/invalid-type",
            ),
            (
                json!([{"id": "", "value": "x"}]),
                "metadata.0.id",
                "validation/invalid-value",
            ),
            (
                json!([{"id": long_id, "value": "x"}]),
                "metadata.0.id",
                "validation/invalid-value",
            ),
            (
                json!([{"id": "a\nb", "value": "x"}]),
                "metadata.0.id",
                "validation/invalid-value",
            ),
            (
                json!([{"id": "a"}]),
                "metadata.0.value",
                "validation/invalid-value",
            ),
        ];
        for (meta, want_path, want_code) in item_cases {
            let (status, body) = request(
                &mut backend,
                Method::POST,
                "/projects/project-1/assets?wait=true",
                &json!({ "name": "x", "url": "https://example.com", "metadata": meta }),
            );
            assert_eq!(status, 400, "{meta}");
            assert_eq!(body["details"]["issues"][0]["path"], want_path, "{meta}");
            assert_eq!(body["details"]["issues"][0]["code"], want_code, "{meta}");
        }

        // > 100 entries or > 16384 JSON bytes fail with validation/too-big.
        let too_many: Vec<Value> = (0..101)
            .map(|i| json!({ "id": format!("k{i}"), "value": i }))
            .collect();
        let (status, body) = request(
            &mut backend,
            Method::POST,
            "/projects/project-1/assets?wait=true",
            &json!({ "name": "x", "url": "https://example.com", "metadata": too_many }),
        );
        assert_eq!(status, 400);
        assert_eq!(body["details"]["issues"][0]["path"], "metadata");
        assert_eq!(body["details"]["issues"][0]["code"], "validation/too-big");

        let too_large = json!([{ "id": "big", "value": "x".repeat(16_385) }]);
        let (status, body) = request(
            &mut backend,
            Method::POST,
            "/projects/project-1/assets?wait=true",
            &json!({ "name": "x", "url": "https://example.com", "metadata": too_large }),
        );
        assert_eq!(status, 400);
        assert_eq!(body["details"]["issues"][0]["path"], "metadata");
        assert_eq!(body["details"]["issues"][0]["code"], "validation/too-big");

        // Declared metadata field types are validated after normalizing [{ id, value }].
        let (status, body) = request(
            &mut backend,
            Method::POST,
            "/projects/project-1/assets?wait=true",
            &json!({ "name": "bad", "url": "https://example.com", "metadata": [{ "id": "views", "value": "nope" }] }),
        );
        assert_eq!(status, 400);
        assert_eq!(body["details"]["issues"][0]["path"], "metadata.views");

        // JSON create normalizes legacy array and omits null values.
        let (status, created) = request(
            &mut backend,
            Method::POST,
            "/projects/project-1/assets?wait=true",
            &json!({
                "name": "one",
                "url": "https://example.com",
                "metadata": [{ "id": "views", "value": 12 }, { "id": "drop", "value": null }]
            }),
        );
        assert_eq!(status, 200, "{created}");
        assert_eq!(created["metadata"], json!({ "views": 12 }));
        let asset_id = created["id"].as_str().unwrap().to_owned();

        // Raw/multipart upload normalizes legacy array too.
        let (status, raw_created, _) = upload(
            &mut backend,
            "wait=false&contentType=image%2Fpng&sizeInBytes=3",
            &[
                ("content-type", "multipart/form-data; boundary=b"),
                ("x-calmlens-upload", "content"),
            ],
            &form(
                "b",
                r#"{"name":"raw.png","metadata":[{"id":"views","value":7},{"id":"drop","value":null}]}"#,
                b"png",
            ),
        );
        assert_eq!(status, 200, "{raw_created}");
        assert_eq!(raw_created["metadata"], json!({ "views": 7 }));

        // PATCH replaces metadata and omits null values.
        let (status, updated) = request(
            &mut backend,
            Method::PATCH,
            &format!("/assets/{asset_id}"),
            &json!({
                "metadata": [
                    { "id": "views", "value": 20 },
                    { "id": "author", "value": "Ada" },
                    { "id": "gone", "value": null }
                ]
            }),
        );
        assert_eq!(status, 200, "{updated}");
        assert_eq!(updated["metadata"], json!({ "views": 20, "author": "Ada" }));

        // Batch update-metadata rejects null with invalid-value and [] / {} with too-small.
        let (status, body) = request(
            &mut backend,
            Method::POST,
            "/projects/project-1/assets/batch",
            &json!({ "assetIds": [asset_id], "operation": "update-metadata", "metadata": null }),
        );
        assert_eq!(status, 400);
        assert_eq!(body["details"]["issues"][0]["path"], "metadata");
        assert_eq!(
            body["details"]["issues"][0]["code"],
            "validation/invalid-value"
        );
        for empty in [json!([]), json!({})] {
            let (status, body) = request(
                &mut backend,
                Method::POST,
                "/projects/project-1/assets/batch",
                &json!({ "assetIds": [asset_id], "operation": "update-metadata", "metadata": empty }),
            );
            assert_eq!(status, 400, "{empty}");
            assert_eq!(body["details"]["issues"][0]["path"], "metadata");
            assert_eq!(body["details"]["issues"][0]["code"], "validation/too-small");
        }

        // Batch update-metadata with legacy array merges and deletes keys with value: null.
        let (status, batch_resp) = request(
            &mut backend,
            Method::POST,
            "/projects/project-1/assets/batch",
            &json!({
                "assetIds": [asset_id],
                "operation": "update-metadata",
                "metadata": [
                    { "id": "views", "value": 99 },
                    { "id": "author", "value": null }
                ]
            }),
        );
        assert_eq!(status, 202, "{batch_resp}");
        assert_eq!(
            backend.storage.assets[&asset_id]["metadata"],
            json!({ "views": 99 })
        );
    }
}
