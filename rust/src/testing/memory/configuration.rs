//! Uploaders, project settings and metadata fields in the in-memory API. An API-key upload
//! naming an uploader takes its settings and keeps to its limits; otherwise the mock keeps these
//! definitions only: it doesn't check that an uploader's folder and policy exist when saving it, or
//! apply the settings to assets.
use super::discussions::{
    check_discussion_settings, check_enum, check_human_check, check_native_apps,
    check_site_origins, check_site_theme, check_string, default_discussion_settings,
    default_site_theme, is_integer, regex, reject_unknown_keys, resolve_discussion_settings,
    resolve_site_theme,
};
use super::Backend;
use super::{
    bounded, check_sane_name, check_upload_folder, cursor_ordering, fail, keyset_page, merge_patch,
    query_validation, text, unknown_field, validation, IssueCode, Outcome,
};
use crate::error::ErrorCode;
use crate::file_types::{largest_by_file_type, matches_file_type};
use regex_lite::Regex;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

const CREATE_UPLOADER_KEYS: [&str; 14] = [
    "key",
    "name",
    "access",
    "enabled",
    "allowedContentTypes",
    "maxSizeInBytes",
    "byType",
    "folderId",
    "policyId",
    "visibility",
    "processingOptions",
    "revealDecision",
    "allowOverwrite",
    "dailyUploadLimit",
];
const UPDATE_UPLOADER_KEYS: [&str; 14] = [
    "revision",
    "name",
    "access",
    "enabled",
    "allowedContentTypes",
    "maxSizeInBytes",
    "byType",
    "folderId",
    "policyId",
    "visibility",
    "processingOptions",
    "revealDecision",
    "allowOverwrite",
    "dailyUploadLimit",
];
const METADATA_FIELD_TYPES: [&str; 6] = ["string", "number", "boolean", "date", "url", "select"];
const METADATA_FIELD_ICONS: [&str; 7] =
    ["tag", "hash", "user", "folder", "layers", "photo", "link"];
const CREATE_METADATA_FIELD_KEYS: [&str; 8] = [
    "revision",
    "id",
    "title",
    "description",
    "type",
    "allowedValues",
    "icon",
    "color",
];
const UPDATE_METADATA_FIELD_KEYS: [&str; 7] = [
    "revision",
    "title",
    "description",
    "type",
    "allowedValues",
    "icon",
    "color",
];

/// The project's configuration. Settings and metadata fields share one revision.
#[derive(Debug)]
pub(super) struct Configuration {
    /// The uploaders, oldest first.
    uploaders: Vec<Value>,
    revision: u64,
    /// The settings the last update sent; those it left out hold their defaults.
    settings: Map<String, Value>,
    /// The metadata fields, in display order.
    fields: Vec<Value>,
}
impl Default for Configuration {
    fn default() -> Self {
        Self {
            uploaders: Vec::new(),
            revision: 1,
            settings: Map::new(),
            fields: Vec::new(),
        }
    }
}

/// A file type as the API stores it: trimmed and lower-case.
fn normal_file_type(value: &str) -> String {
    value.trim().to_lowercase()
}

/// A list of file types as the API stores it: without repeats, and `null` when empty.
fn unique_file_types(value: Option<&Value>) -> Value {
    let Some(items) = value
        .and_then(Value::as_array)
        .filter(|items| !items.is_empty())
    else {
        return Value::Null;
    };
    let mut seen = HashSet::new();
    items
        .iter()
        .map(|item| normal_file_type(text(item)))
        .filter(|file_type| seen.insert(file_type.clone()))
        .collect()
}

/// An uploader's settings by file type as the API stores them: types without settings are
/// dropped, and none at all is `null`.
fn settings_by_type(value: &Value) -> Value {
    let Some(types) = value.as_object() else {
        return value.clone();
    };
    let kept: Map<String, Value> = types
        .iter()
        .filter(|(_, settings)| settings.as_object().is_none_or(|object| !object.is_empty()))
        .map(|(kind, settings)| (normal_file_type(kind), settings.clone()))
        .collect();
    if kept.is_empty() {
        Value::Null
    } else {
        Value::Object(kept)
    }
}

/// The largest upload of type `content_type` the uploader accepts: the limit of the closest file type
/// with one, else the uploader's own.
fn uploader_size_limit(uploader: &Value, content_type: Option<&str>) -> Option<u64> {
    let by_type = uploader["byType"].as_object();
    let limits = by_type.into_iter().flatten().map(|(file_type, settings)| {
        let limit = settings["maxSizeInBytes"].as_u64();
        (file_type.as_str(), limit)
    });
    content_type
        .and_then(|content_type| largest_by_file_type(limits, content_type))
        .or_else(|| uploader["maxSizeInBytes"].as_u64())
}

fn check_processing_options(value: Option<&Value>, path: &str) -> Outcome<()> {
    let Some(value) = value.filter(|v| !v.is_null()) else {
        return Ok(());
    };
    let object = value
        .as_object()
        .ok_or_else(|| validation(IssueCode::InvalidType, path, Some(value)))?;
    reject_unknown_keys(
        object,
        path,
        &["retainContent", "storeSensitiveMetadata", "features"],
    )
}

/// A definition's whole set of stored values: fields left out take their defaults. Refuses what
/// the API refuses before saving anything.
fn uploader_values(definition: &Value, index: Option<usize>) -> Outcome<Map<String, Value>> {
    let path = index.map_or_else(String::new, |index| format!("uploaders.{index}"));
    let at = |name: &str| {
        if path.is_empty() {
            name.to_owned()
        } else {
            format!("{path}.{name}")
        }
    };
    if !definition.is_object() {
        return Err(validation(IssueCode::InvalidType, &path, Some(definition)));
    }
    check_processing_options(
        definition.get("processingOptions"),
        &at("processingOptions"),
    )?;
    let key = definition.get("key");
    match key {
        Some(Value::String(value)) if value.is_empty() => {
            return Err(validation(IssueCode::TooSmall, &at("key"), key))
        }
        Some(Value::String(_)) => {}
        _ => return Err(validation(IssueCode::InvalidType, &at("key"), key)),
    }
    check_sane_name(&at("name"), definition.get("name"))?;
    let or = |key: &str, default: Value| match &definition[key] {
        Value::Null => default,
        value => value.clone(),
    };
    let values = json!({
        "key": definition["key"],
        "name": definition["name"],
        "access": or("access", "token".into()),
        "enabled": or("enabled", true.into()),
        "allowedContentTypes": unique_file_types(definition.get("allowedContentTypes")),
        "maxSizeInBytes": definition["maxSizeInBytes"],
        "byType": settings_by_type(&definition["byType"]),
        "folderId": definition["folderId"],
        "policyId": definition["policyId"],
        "visibility": or("visibility", "private".into()),
        "processingOptions": definition["processingOptions"],
        "revealDecision": or("revealDecision", false.into()),
        "allowOverwrite": or("allowOverwrite", false.into()),
        "dailyUploadLimit": definition["dailyUploadLimit"],
    });
    if values["access"] == "anyone" && values["dailyUploadLimit"].as_u64().unwrap_or(0) == 0 {
        return Err(fail(
            ErrorCode::UploaderDailyLimitRequired,
            "An uploader that anyone can upload to needs a daily upload limit.",
        ));
    }
    let Value::Object(values) = values else {
        unreachable!("the values are an object");
    };
    Ok(values)
}

/// Whether `content_type` is of one of an uploader's allowed file types.
fn allows_type(allowed: &Value, content_type: &str) -> bool {
    let mut allowed = allowed.as_array().into_iter().flatten();
    allowed.any(|file_type| matches_file_type(text(file_type), content_type))
}

/// What an upload token sets for the upload it starts.
#[derive(Default)]
pub(crate) struct TokenClaims {
    /// The asset's external ID (claim `x`).
    pub(crate) external_id: Option<String>,
    /// The asset's author ID (claim `a`).
    pub(crate) author_id: Option<String>,
    /// The open bundle the upload joins as a sub-asset (claim `p`).
    pub(crate) parent_id: Option<String>,
    /// The moderation policy the asset is moderated with (claim `y`).
    pub(crate) policy_id: Option<String>,
}

fn project_allows_origin(origins: &[Value], origin: &str) -> bool {
    origins.iter().filter_map(Value::as_str).any(|allowed| {
        if allowed == origin {
            return true;
        }
        if let Some(base) = allowed.strip_suffix(":*") {
            return origin == base
                || origin
                    .strip_prefix(base)
                    .and_then(|rest| rest.strip_prefix(':'))
                    .is_some_and(|port| {
                        (1..=5).contains(&port.len())
                            && port.bytes().all(|byte| byte.is_ascii_digit())
                    });
        }
        false
    })
}

impl Backend {
    /// Checks a browser upload through uploader `uploader_id` before it is created, as the API does:
    /// the uploader must exist and be enabled, the origin must be accepted by the project's
    /// `origins`/`nativeApps` settings, and one whose access is `token` (or any upload sending a
    /// token) needs `token`, signed with the mock's key for this uploader, unexpired and unused.
    /// Returns what the token sets and its nonce.
    pub(crate) fn check_uploader_upload(
        &self,
        uploader_id: &str,
        token: Option<&str>,
        origin: Option<&str>,
    ) -> crate::Result<(TokenClaims, Option<String>)> {
        let error = |code: ErrorCode| {
            let status = code.http_status().map_or(400, |status| status.as_u16());
            crate::Error::new(code.clone(), code.as_str()).with_http_status(status)
        };
        let uploader = self
            .configuration
            .uploaders
            .iter()
            .find(|uploader| uploader["id"] == uploader_id)
            .ok_or_else(|| error(ErrorCode::UploaderNotFound))?;
        if uploader["enabled"] != true {
            return Err(error(ErrorCode::UploaderDisabled));
        }
        let settings = self.full_settings();
        if let Some(origins) = settings.get("origins").and_then(Value::as_array) {
            let native_apps = settings["nativeApps"].as_bool() == Some(true);
            let allowed = match origin {
                None => native_apps,
                Some(origin) => {
                    settings["allowUploadsFromAnyOrigin"] == true
                        || project_allows_origin(origins, &origin.to_lowercase())
                }
            };
            if !allowed {
                return Err(error(ErrorCode::UploaderOriginNotAllowed));
            }
        }
        if token.is_none() && uploader["access"] != "token" {
            return Ok((TokenClaims::default(), None));
        }
        let raw_token = match token {
            Some(raw) if !raw.is_empty() => raw,
            _ => return Err(error(ErrorCode::ClientTokenRequired)),
        };
        let claims = read_client_token(raw_token, &self.options.api_key)
            .filter(|claims| {
                claims["v"] == 1
                    && claims["p"] == self.options.project_id
                    && claims["u"].is_object()
                    && claims["u"]["u"] == uploader_id
                    && claims["u"]
                        .get("n")
                        .is_none_or(|n| n.as_str().is_some_and(|value| !value.is_empty()))
            })
            .ok_or_else(|| error(ErrorCode::ClientTokenInvalid))?;
        let expires = claims["e"].as_u64();
        if expires.is_none_or(|expires| expires <= self.now()) {
            return Err(error(ErrorCode::ClientTokenExpired));
        }
        // Like the API: a token lasts at most an hour, with a minute of clock skew.
        if expires
            .is_some_and(|expires| expires > self.now() + (CLIENT_TOKEN_MAX_EXPIRES_IN + 60) * 1000)
        {
            let mut details = Map::new();
            details.insert(
                "maxExpiresInSeconds".into(),
                CLIENT_TOKEN_MAX_EXPIRES_IN.into(),
            );
            return Err(crate::Error::new(
                ErrorCode::ClientTokenInvalid,
                format!(
                    "The client token lasts longer than {CLIENT_TOKEN_MAX_EXPIRES_IN} seconds, the longest a client token may last. Sign it with a shorter expiresIn."
                ),
            )
            .with_details(details)
            .with_http_status(
                ErrorCode::ClientTokenInvalid
                    .http_status()
                    .map_or(400, |status| status.as_u16()),
            ));
        }
        let nonce = claims["u"]
            .get("n")
            .and_then(Value::as_str)
            .map(str::to_owned);
        if let Some(nonce) = &nonce {
            if self.used_upload_tokens.contains(nonce) {
                return Err(error(ErrorCode::ClientTokenUsed));
            }
        }
        let claimed = TokenClaims {
            external_id: claims["u"]["x"].as_str().map(str::to_owned),
            author_id: claims["a"]["u"].as_str().map(str::to_owned),
            parent_id: claims["u"]["p"].as_str().map(str::to_owned),
            policy_id: claims["u"]["y"].as_str().map(str::to_owned),
        };
        Ok((claimed, nonce))
    }

    /// An API-key upload through an uploader, as the API applies it: the uploader gives the
    /// folder (else its project's default folder) and visibility, which the upload can't change, and
    /// the processing options unless the upload sets its own, and refuses types and sizes it
    /// doesn't accept.
    /// `content_type` and `size` are `None` for an upload without content of its own.
    pub(super) fn apply_uploader(
        &self,
        options: &mut Map<String, Value>,
        content_type: Option<&str>,
        size: Option<u64>,
    ) -> Outcome<()> {
        check_processing_options(options.get("processingOptions"), "processingOptions")?;
        check_upload_folder(options)?;
        let Some(id) = options.get("uploaderId").and_then(Value::as_str) else {
            return Ok(());
        };
        let uploader = self
            .configuration
            .uploaders
            .iter()
            .find(|uploader| uploader["id"] == id)
            .ok_or_else(|| fail(ErrorCode::UploaderNotFound, "Uploader not found"))?;
        if uploader["enabled"] != true {
            return Err(fail(
                ErrorCode::UploaderDisabled,
                "This uploader is disabled",
            ));
        }
        let differs = |field: &str| {
            options
                .get(field)
                .is_some_and(|sent| !sent.is_null() && *sent != uploader[field])
        };
        let site = self.full_settings();
        let not_allowed = ["folderId", "visibility"]
            .into_iter()
            .filter(|field| !uploader[*field].is_null())
            .find(|field| differs(field))
            .or_else(|| {
                let named = options
                    .get("folder")
                    .is_some_and(|folder| !folder.is_null());
                (named && !uploader["folderId"].is_null()).then_some("folder")
            })
            // Like the API, replacing an asset by external ID is the uploader's to allow.
            .or_else(|| {
                (options.get("overwrite") == Some(&Value::Bool(true))
                    && uploader["allowOverwrite"] != true)
                    .then_some("overwrite")
            });
        if let Some(field) = not_allowed {
            let mut failure = fail(
                ErrorCode::UploaderFieldNotAllowed,
                "This uploader sets this field",
            );
            failure.details = json!({ "field": field });
            return Err(failure);
        }
        let allowed = &uploader["allowedContentTypes"];
        if let Some(content_type) = content_type {
            if !allowed.is_null() && !allows_type(allowed, content_type) {
                let mut failure = fail(
                    ErrorCode::UploadUnsupportedType,
                    "This uploader doesn't accept this type of file",
                );
                failure.details = json!({
                    "source": "uploader", "contentType": content_type,
                    "allowedContentTypes": allowed,
                });
                return Err(failure);
            }
        }
        if let Some(limit) = uploader_size_limit(uploader, content_type) {
            if size.is_some_and(|size| size > limit) {
                let mut failure = fail(
                    ErrorCode::UploadTooLarge,
                    "The upload is larger than this uploader accepts",
                );
                failure.details = json!({ "limitBytes": limit, "source": "uploader" });
                return Err(failure);
            }
        }
        if !uploader["folderId"].is_null() {
            options.insert("folderId".into(), uploader["folderId"].clone());
        } else if options.get("folderId").is_none_or(Value::is_null)
            && !site["defaultFolderId"].is_null()
        {
            options.insert("folderId".into(), site["defaultFolderId"].clone());
        }
        options.insert("visibility".into(), uploader["visibility"].clone());
        let mut overrides = json!({});
        if let Some(own) = options.get("processingOptions").filter(|v| v.is_object()) {
            merge_patch(&mut overrides, own);
        }
        let mut processing = uploader["processingOptions"].clone();
        merge_patch(&mut processing, &overrides);
        options.insert("processingOptions".into(), processing);
        Ok(())
    }

    /// Project uploaders, oldest first unless `sort` says otherwise.
    pub(super) fn list_uploaders(&self, q: &HashMap<String, String>) -> Outcome<Value> {
        let size = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
        let ordering = cursor_ordering(q, ("createdAt", true))?;
        let scope = json!(["uploaders", self.options.project_id]).to_string();
        keyset_page(
            self.configuration.uploaders.iter().collect(),
            &ordering,
            q.get("cursor"),
            &scope,
            size,
        )
    }

    /// Reads one uploader.
    pub(super) fn retrieve_uploader(&self, id: &str) -> Outcome<Value> {
        self.configuration
            .uploaders
            .iter()
            .find(|uploader| uploader["id"] == id)
            .cloned()
            .ok_or_else(|| fail(ErrorCode::UploaderNotFound, "Uploader not found"))
    }

    /// Creates one uploader, failing with `uploader/key-taken` if the key already exists.
    pub(super) fn create_uploader(
        &mut self,
        body: &Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        reject_unknown_keys(body, "", &CREATE_UPLOADER_KEYS)?;
        let values = uploader_values(&Value::Object(body.clone()), None)?;
        if self
            .configuration
            .uploaders
            .iter()
            .any(|uploader| uploader["key"] == values["key"])
        {
            let mut failure = fail(
                ErrorCode::UploaderKeyTaken,
                "An uploader with this key already exists in this project.",
            );
            failure.details = json!({ "key": values["key"] });
            return Err(failure);
        }
        let mut uploader = values;
        uploader.insert("id".into(), self.create_id("upl").into());
        uploader.insert("projectId".into(), self.options.project_id.clone().into());
        uploader.insert("createdByUserId".into(), Value::Null);
        uploader.insert("revision".into(), 1.into());
        uploader.insert("createdAt".into(), now.into());
        uploader.insert("updatedAt".into(), now.into());
        let uploader = Value::Object(uploader);
        self.configuration.uploaders.push(uploader.clone());
        Ok(uploader)
    }

    /// Updates an uploader's fields, checking `revision` when sent.
    pub(super) fn update_uploader(
        &mut self,
        id: &str,
        body: &Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        reject_unknown_keys(body, "", &UPDATE_UPLOADER_KEYS)?;
        let Some(index) = self
            .configuration
            .uploaders
            .iter()
            .position(|uploader| uploader["id"] == id)
        else {
            return Err(fail(ErrorCode::UploaderNotFound, "Uploader not found"));
        };
        let existing = self.configuration.uploaders[index].clone();
        let revision = existing["revision"].as_u64().unwrap_or_default();
        if let Some(sent) = body.get("revision").filter(|v| !v.is_null()) {
            if !is_integer(Some(sent)) {
                return Err(validation(IssueCode::InvalidType, "revision", Some(sent)));
            }
            if sent.as_u64() != Some(revision) {
                let mut failure = fail(
                    ErrorCode::UploaderRevisionConflict,
                    "The uploader changed, or was created or deleted, since you read it. Retrieve it again and retry with its current revision.",
                );
                failure.details = json!({ "key": existing["key"], "revision": revision });
                return Err(failure);
            }
        }
        let mut merged = existing
            .as_object()
            .cloned()
            .expect("uploader is an object");
        for key in UPDATE_UPLOADER_KEYS {
            if key == "revision" {
                continue;
            }
            if let Some(val) = body.get(key) {
                merged.insert(key.to_owned(), val.clone());
            }
        }
        let values = uploader_values(&Value::Object(merged), None)?;
        if values.iter().all(|(key, value)| existing[key] == *value) {
            return Ok(existing);
        }
        let mut uploader = values;
        uploader.insert("id".into(), existing["id"].clone());
        uploader.insert("projectId".into(), self.options.project_id.clone().into());
        uploader.insert("createdByUserId".into(), Value::Null);
        uploader.insert("revision".into(), (revision + 1).into());
        uploader.insert("createdAt".into(), existing["createdAt"].clone());
        uploader.insert("updatedAt".into(), now.into());
        let uploader = Value::Object(uploader);
        self.configuration.uploaders[index] = uploader.clone();
        Ok(uploader)
    }

    /// Like the API: every uploader's revision and settings are checked before any is saved.
    pub(super) fn ensure_uploaders(
        &mut self,
        body: &Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        let sent = body.get("uploaders");
        let definitions = sent
            .and_then(Value::as_array)
            .ok_or_else(|| validation(IssueCode::InvalidType, "uploaders", sent))?;
        if definitions.is_empty() {
            return Err(validation(IssueCode::TooSmall, "uploaders", sent));
        }
        let mut plans = Vec::with_capacity(definitions.len());
        for (index, definition) in definitions.iter().enumerate() {
            let values = uploader_values(definition, Some(index))?;
            let existing = self
                .configuration
                .uploaders
                .iter()
                .find(|uploader| uploader["key"] == values["key"])
                .cloned();
            let revision = existing.as_ref().map_or(0, |uploader| {
                uploader["revision"].as_u64().unwrap_or_default()
            });
            if let Some(sent) = definition.get("revision") {
                if sent.as_u64() != Some(revision) {
                    let mut failure = fail(
                        ErrorCode::UploaderRevisionConflict,
                        "The uploader changed, or was created or deleted, since you read it. Retrieve it again and retry with its current revision.",
                    );
                    failure.details = json!({ "key": values["key"], "revision": revision });
                    return Err(failure);
                }
            }
            plans.push((existing, values, revision));
        }
        let mut saved = Vec::with_capacity(plans.len());
        for (existing, values, revision) in plans {
            if let Some(existing) = &existing {
                if values.iter().all(|(key, value)| existing[key] == *value) {
                    saved.push(existing.clone());
                    continue;
                }
            }
            let mut uploader = values;
            let id = existing
                .as_ref()
                .map_or_else(|| self.create_id("upl").into(), |old| old["id"].clone());
            let created_at = existing
                .as_ref()
                .map_or_else(|| now.into(), |old| old["createdAt"].clone());
            uploader.insert("id".into(), id);
            uploader.insert("projectId".into(), self.options.project_id.clone().into());
            uploader.insert("createdByUserId".into(), Value::Null);
            uploader.insert("revision".into(), (revision + 1).into());
            uploader.insert("createdAt".into(), created_at);
            uploader.insert("updatedAt".into(), now.into());
            let uploader = Value::Object(uploader);
            let uploaders = &mut self.configuration.uploaders;
            match uploaders
                .iter_mut()
                .find(|old| old["key"] == uploader["key"])
            {
                Some(old) => *old = uploader.clone(),
                None => uploaders.push(uploader.clone()),
            }
            saved.push(uploader);
        }
        Ok(json!({ "uploaders": saved }))
    }

    pub(super) fn delete_uploader(&mut self, id: &str) -> Outcome<Value> {
        let uploaders = &mut self.configuration.uploaders;
        let Some(index) = uploaders.iter().position(|uploader| uploader["id"] == id) else {
            return Err(fail(ErrorCode::UploaderNotFound, "Uploader not found"));
        };
        uploaders.remove(index);
        Ok(json!({}))
    }

    /// The settings with every default filled in.
    pub(super) fn full_settings(&self) -> Value {
        let mut settings = json!({
            "retainContent": true,
            "blockUnmoderatedAssets": true,
            "trashRetentionDays": 30,
            "storeSensitiveMetadata": false,
            "streamingEnabled": false,
            "streamingMaxResolution": "2160p",
            "autoTaggingEnabled": false,
            "aiMediaSearchEnabled": false,
            "remoteUrlRule": null,
            "humanReview": {
                "allowedSamplePercent": 0,
                "restrictedSamplePercent": 0,
                "uncertaintyMarginPercent": 0,
                "reviewMissingEvidence": false,
            },
            "authorRules": {
                "enabled": false,
                "strikes": 3,
                "windowDays": 30,
                "status": "watched",
                "durationDays": 7,
            },
            "authorSignals": {
                "velocity": {
                    "enabled": false,
                    "uploads": 30,
                    "windowMinutes": 10,
                    "effect": "watch",
                    "durationDays": 1,
                },
                "repetition": {
                    "enabled": true,
                    "copies": 5,
                    "windowHours": 24,
                    "acrossAuthors": false,
                    "effect": "watch",
                    "durationDays": 7,
                },
            },
            "origins": [],
            "defaultFolderId": null,
            "humanCheck": "invisible",
            "nativeApps": false, "allowUploadsFromAnyOrigin": false,
            "discussions": default_discussion_settings(),
            "theme": default_site_theme(),
        });
        for (key, value) in &self.configuration.settings {
            if key == "humanReview" {
                for (key, value) in value.as_object().into_iter().flatten() {
                    settings["humanReview"][key] = value.clone();
                }
            } else if key == "authorRules" || key == "authorSignals" {
                // Like the API, which merges a patch with the settings' defaults: what is stored
                // changes the defaults member by member.
                merge_patch(&mut settings[key], value);
            } else if key == "discussions" {
                settings["discussions"] =
                    resolve_discussion_settings(value.as_object(), &settings["discussions"]);
            } else if key == "theme" {
                settings["theme"] = resolve_site_theme(value.as_object(), &settings["theme"]);
            } else {
                settings[key] = value.clone();
            }
        }
        settings
    }

    pub(super) fn project_settings_json(&self) -> Value {
        json!({
            "projectId": self.options.project_id,
            "revision": self.configuration.revision,
            "avatarUploaderId": null,
            "attachmentUploaderId": null,
            "settings": self.full_settings(),
        })
    }

    fn check_settings_revision(&self, sent: Option<u64>) -> Outcome<()> {
        if sent.is_some_and(|sent| sent != self.configuration.revision) {
            return Err(fail(
                ErrorCode::ProjectSettingsRevisionConflict,
                "The project's settings or metadata fields changed since you read them. Retrieve them again and retry with the current revision.",
            ));
        }
        Ok(())
    }

    /// Replaces the settings: those left out return to their defaults. A real change moves the
    /// revision.
    pub(super) fn update_project_settings(&mut self, body: &Map<String, Value>) -> Outcome<Value> {
        self.check_settings_revision(body.get("revision").and_then(Value::as_u64))?;
        let mut settings = body
            .get("settings")
            .and_then(Value::as_object)
            .ok_or_else(|| validation(IssueCode::InvalidType, "settings", body.get("settings")))?
            .clone();
        if let Some(origins) = settings.get("origins") {
            let checked = check_site_origins(Some(origins), "settings.origins")?;
            settings.insert("origins".into(), checked.into());
        }
        if let Some(folder) = settings.get("defaultFolderId") {
            let checked = self.check_site_folder_id(Some(folder), "settings.defaultFolderId")?;
            if let Some(value) = checked {
                settings.insert("defaultFolderId".into(), value);
            }
        }
        if let Some(human_check) = settings.get("humanCheck") {
            if let Some(checked) = check_human_check(Some(human_check), "settings.humanCheck")? {
                settings.insert("humanCheck".into(), checked);
            }
        }
        if let Some(max_resolution) = settings.get("streamingMaxResolution") {
            check_enum(
                Some(max_resolution),
                "settings.streamingMaxResolution",
                &["1080p", "1440p", "2160p"],
            )?;
        }
        if let Some(native_apps) = settings.get("nativeApps") {
            if let Some(checked) = check_native_apps(Some(native_apps), "settings.nativeApps")? {
                settings.insert("nativeApps".into(), checked.into());
            }
        }
        if let Some(native_apps) = settings.get("allowUploadsFromAnyOrigin") {
            if let Some(checked) =
                check_native_apps(Some(native_apps), "settings.allowUploadsFromAnyOrigin")?
            {
                settings.insert("allowUploadsFromAnyOrigin".into(), checked.into());
            }
        }
        if let Some(discussions) = settings.get("discussions") {
            if let Some(checked) =
                check_discussion_settings(Some(discussions), "settings.discussions", false)?
            {
                let resolved =
                    resolve_discussion_settings(Some(&checked), &default_discussion_settings());
                settings.insert("discussions".into(), resolved);
            }
        }
        if let Some(theme) = settings.get("theme") {
            if let Some(checked) = check_site_theme(Some(theme), "settings.theme", false)? {
                let resolved = resolve_site_theme(Some(&checked), &default_site_theme());
                settings.insert("theme".into(), resolved);
            }
        }
        let before = self.full_settings();
        let previous = std::mem::replace(&mut self.configuration.settings, settings);
        if self.full_settings() == before {
            self.configuration.settings = previous;
        } else {
            self.configuration.revision += 1;
        }
        Ok(self.project_settings_json())
    }

    /// Changes some settings like the API (`PATCH`): `settings` is a JSON Merge Patch of the
    /// stored settings, where `null` returns a setting to its default, and the patched settings
    /// are checked whole. A real change moves the revision.
    pub(super) fn patch_project_settings(&mut self, body: &Map<String, Value>) -> Outcome<Value> {
        self.check_settings_revision(body.get("revision").and_then(Value::as_u64))?;
        let mut patch = body
            .get("settings")
            .and_then(Value::as_object)
            .ok_or_else(|| validation(IssueCode::InvalidType, "settings", body.get("settings")))?
            .clone();
        if let Some(origins) = patch.get("origins").filter(|v| !v.is_null()) {
            let checked = check_site_origins(Some(origins), "settings.origins")?;
            patch.insert("origins".into(), checked.into());
        }
        if let Some(folder) = patch.get("defaultFolderId") {
            self.check_site_folder_id(Some(folder), "settings.defaultFolderId")?;
        }
        if let Some(human_check) = patch.get("humanCheck").filter(|v| !v.is_null()) {
            check_human_check(Some(human_check), "settings.humanCheck")?;
        }
        if let Some(max_resolution) = patch.get("streamingMaxResolution").filter(|v| !v.is_null()) {
            check_enum(
                Some(max_resolution),
                "settings.streamingMaxResolution",
                &["1080p", "1440p", "2160p"],
            )?;
        }
        if let Some(native_apps) = patch.get("nativeApps").filter(|v| !v.is_null()) {
            check_native_apps(Some(native_apps), "settings.nativeApps")?;
        }
        if let Some(native_apps) = patch
            .get("allowUploadsFromAnyOrigin")
            .filter(|v| !v.is_null())
        {
            check_native_apps(Some(native_apps), "settings.allowUploadsFromAnyOrigin")?;
        }
        if let Some(discussions) = patch.get("discussions").filter(|v| !v.is_null()) {
            check_discussion_settings(Some(discussions), "settings.discussions", true)?;
        }
        if let Some(theme) = patch.get("theme").filter(|v| !v.is_null()) {
            if let Some(checked) = check_site_theme(Some(theme), "settings.theme", true)? {
                patch.insert("theme".into(), Value::Object(checked));
            }
        }
        let mut merged = self.full_settings();
        merge_patch(&mut merged, &Value::Object(patch));
        normalize_patched_project_settings(&mut merged);
        let Value::Object(settings) = merged else {
            unreachable!("a patch of an object is an object");
        };
        if let Some(rule) = settings.get("remoteUrlRule").filter(|rule| !rule.is_null()) {
            // A missing mode is not one of the modes; missing domains are not a list.
            for (key, code) in [
                ("mode", IssueCode::InvalidValue),
                ("domains", IssueCode::InvalidType),
            ] {
                if rule[key].is_null() {
                    return Err(validation(
                        code,
                        &format!("settings.remoteUrlRule.{key}"),
                        rule.get(key),
                    ));
                }
            }
        }
        let before = self.full_settings();
        let previous = std::mem::replace(&mut self.configuration.settings, settings);
        if self.full_settings() == before {
            self.configuration.settings = previous;
        } else {
            self.configuration.revision += 1;
        }
        Ok(self.project_settings_json())
    }

    pub(super) fn retrieve_project_usage(
        &self,
        q: &HashMap<String, String>,
        now: u64,
    ) -> Outcome<Value> {
        if let Some(unknown) = q.keys().filter(|key| key.as_str() != "period").min() {
            return Err(unknown_field("", unknown));
        }
        let period_kind = match q.get("period") {
            None => "month",
            Some(value) if value == "month" || value == "year" => value.as_str(),
            Some(value) => {
                return Err(query_validation(
                    IssueCode::InvalidValue,
                    "period",
                    Some(value),
                ));
            }
        };
        let days = (now / 86_400_000) as i64;
        let (year, month, day) = civil_from_days(days);
        let (start, end) = if period_kind == "year" {
            (
                days_from_civil(year - 1, month, day) * 86_400_000,
                now as i64,
            )
        } else {
            let (next_year, next_month) = if month == 12 {
                (year + 1, 1)
            } else {
                (year, month + 1)
            };
            (
                days_from_civil(year, month, 1) * 86_400_000,
                days_from_civil(next_year, next_month, 1) * 86_400_000 - 1,
            )
        };
        let today = format!("{year:04}-{month:02}-{day:02}");
        let mut image_count = 0usize;
        let mut text_count = 0usize;
        for asset in self.storage.assets.values() {
            if asset["projectId"] != self.options.project_id {
                continue;
            }
            match asset["type"].as_str() {
                Some("image") => image_count += 1,
                Some("plaintext-document") => text_count += 1,
                _ => {}
            }
        }
        let meter = |name: &str, quantity: usize| -> Value {
            let daily = if quantity > 0 {
                json!([{ "date": today, "quantity": quantity }])
            } else {
                json!([])
            };
            json!({ "meter": name, "quantity": quantity, "daily": daily })
        };
        Ok(json!({
            "projectId": self.options.project_id,
            "period": { "kind": period_kind, "start": start, "end": end },
            "updatedAt": now,
            "meters": [
                meter("asset_search", 0),
                meter("asset_media_search_indexing", 0),
                meter("asset_storage_mb_hours", 0),
                meter("asset_read", 0),
                meter("image_transformed", 0),
                meter("website_ingestion", 0),
                meter("text_classification_tokens", text_count),
                meter("image_classification", image_count),
                meter("ocr_classification", 0),
                meter("stream_encoding_minutes", 0),
            ],
        }))
    }

    pub(super) fn metadata_fields(&self) -> &[Value] {
        &self.configuration.fields
    }

    pub(super) fn metadata_fields_json(&self) -> Value {
        json!({
            "projectId": self.options.project_id,
            "revision": self.configuration.revision,
            "fields": self.configuration.fields,
        })
    }

    /// Reads one metadata field.
    pub(super) fn retrieve_metadata_field(&self, id: &str) -> Outcome<Value> {
        self.configuration
            .fields
            .iter()
            .find(|field| field["id"] == id)
            .cloned()
            .ok_or_else(|| {
                let mut failure = fail(
                    ErrorCode::MetadataFieldNotFound,
                    "The project has no metadata field with this ID.",
                );
                failure.details = json!({ "fieldId": id });
                failure
            })
    }

    /// Creates one metadata field.
    pub(super) fn create_metadata_field(&mut self, body: &Map<String, Value>) -> Outcome<Value> {
        reject_unknown_keys(body, "", &CREATE_METADATA_FIELD_KEYS)?;
        self.check_settings_revision(body.get("revision").and_then(Value::as_u64))?;
        let created = normalize_metadata_field(&Value::Object(body.clone()), "")?;
        if self
            .configuration
            .fields
            .iter()
            .any(|field| field["id"] == created["id"])
        {
            let mut failure = fail(
                ErrorCode::MetadataFieldAlreadyExists,
                "A metadata field with this ID already exists in this project.",
            );
            failure.details = json!({ "fieldId": created["id"] });
            return Err(failure);
        }
        self.configuration.fields.push(created.clone());
        self.configuration.revision += 1;
        Ok(created)
    }

    /// Updates one metadata field.
    pub(super) fn update_metadata_field(
        &mut self,
        id: &str,
        body: &Map<String, Value>,
    ) -> Outcome<Value> {
        reject_unknown_keys(body, "", &UPDATE_METADATA_FIELD_KEYS)?;
        let Some(index) = self
            .configuration
            .fields
            .iter()
            .position(|field| field["id"] == id)
        else {
            let mut failure = fail(
                ErrorCode::MetadataFieldNotFound,
                "The project has no metadata field with this ID.",
            );
            failure.details = json!({ "fieldId": id });
            return Err(failure);
        };
        self.check_settings_revision(body.get("revision").and_then(Value::as_u64))?;
        let existing = self.configuration.fields[index].clone();
        let mut merged = existing.as_object().cloned().expect("field is an object");
        // A field that stops being a `select` loses its list.
        if body.get("type").unwrap_or(&existing["type"]) != "select" {
            merged.remove("allowedValues");
        }
        for key in ["title", "type", "allowedValues", "icon", "color"] {
            if let Some(val) = body.get(key) {
                merged.insert(key.to_owned(), val.clone());
            }
        }
        if let Some(desc) = body.get("description") {
            if desc.is_null() {
                merged.remove("description");
            } else {
                merged.insert("description".into(), desc.clone());
            }
        }
        let updated = normalize_metadata_field(&Value::Object(merged), "")?;
        if updated != existing {
            self.configuration.fields[index] = updated.clone();
            self.configuration.revision += 1;
        }
        Ok(updated)
    }

    /// Creates or replaces fields by ID, keeping the others in order.
    pub(super) fn ensure_metadata_fields(&mut self, body: &Map<String, Value>) -> Outcome<Value> {
        self.check_settings_revision(body.get("revision").and_then(Value::as_u64))?;
        let sent = body.get("fields");
        let raw_fields = sent
            .and_then(Value::as_array)
            .ok_or_else(|| validation(IssueCode::InvalidType, "fields", sent))?;
        if raw_fields.is_empty() {
            return Err(validation(IssueCode::TooSmall, "fields", sent));
        }
        let mut fields = Vec::with_capacity(raw_fields.len());
        for (index, raw) in raw_fields.iter().enumerate() {
            fields.push(normalize_metadata_field(raw, &format!("fields.{index}"))?);
        }
        let current = &self.configuration.fields;
        let replaced = current.iter().map(|field| {
            fields
                .iter()
                .find(|sent| sent["id"] == field["id"])
                .unwrap_or(field)
        });
        let added = fields
            .iter()
            .filter(|sent| !current.iter().any(|field| field["id"] == sent["id"]));
        let merged: Vec<Value> = replaced.chain(added).cloned().collect();
        if merged != self.configuration.fields {
            self.configuration.fields = merged;
            self.configuration.revision += 1;
        }
        Ok(self.metadata_fields_json())
    }

    pub(super) fn delete_metadata_field(
        &mut self,
        id: &str,
        q: &HashMap<String, String>,
    ) -> Outcome<Value> {
        // Like the API, the query's schema is checked before the field is looked up.
        let sent = super::query_count(q, "revision", false)?;
        let Some(index) = self
            .configuration
            .fields
            .iter()
            .position(|field| field["id"] == id)
        else {
            let mut failure = fail(
                ErrorCode::MetadataFieldNotFound,
                "The project has no metadata field with this ID.",
            );
            failure.details = json!({ "fieldId": id });
            return Err(failure);
        };
        self.check_settings_revision(sent)?;
        self.configuration.fields.remove(index);
        self.configuration.revision += 1;
        Ok(self.metadata_fields_json())
    }
}

/// The longest a client token may last, in seconds, as the API allows.
const CLIENT_TOKEN_MAX_EXPIRES_IN: u64 = 3600;

/// The claims of a client token signed with `api_key`, or `None` when it isn't one or its
/// signature doesn't match.
fn read_client_token(token: &str, api_key: &str) -> Option<Value> {
    use base64::Engine;
    use hmac::{Hmac, Mac};
    use sha2::{Digest, Sha256};
    let (body, signature) = token.strip_prefix("clct_")?.split_once('.')?;
    if signature.len() != 64
        || !signature
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    {
        return None;
    }
    let signature: Vec<u8> = (0..signature.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(signature.get(at..at + 2)?, 16).ok())
        .collect::<Option<_>>()?;
    let secret: String = Sha256::digest(api_key.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).ok()?;
    mac.update(format!("calmlens-client-token:v1:{body}").as_bytes());
    mac.verify_slice(&signature).ok()?;
    let claims = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(body)
        .ok()?;
    serde_json::from_slice(&claims).ok()
}

fn civil_from_days(days_since_epoch: i64) -> (i64, u32, u32) {
    let z = days_since_epoch + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (y + i64::from(m <= 2), m as u32, d as u32)
}

fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = year - i64::from(month <= 2);
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let m = i64::from(month);
    let d = i64::from(day);
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn normalize_patched_project_settings(value: &mut Value) {
    let Some(settings) = value.as_object_mut() else {
        return;
    };
    if let Some(discussions) = settings
        .get_mut("discussions")
        .and_then(Value::as_object_mut)
    {
        if !discussions.contains_key("closeAfterDays") {
            discussions.insert("closeAfterDays".into(), Value::Null);
        }
    }
    if let Some(theme) = settings.get_mut("theme").and_then(Value::as_object_mut) {
        for key in ["radius", "fontFamily"] {
            if !theme.contains_key(key) {
                theme.insert(key.into(), Value::Null);
            }
        }
        for scheme in ["light", "dark"] {
            if let Some(palette) = theme.get_mut(scheme).and_then(Value::as_object_mut) {
                for color in ["primary", "surface"] {
                    if !palette.contains_key(color) {
                        palette.insert(color.into(), Value::Null);
                    }
                }
            }
        }
    }
}

/// The values a `select` metadata field takes: 1 to 100, each once.
fn check_allowed_values(value: &Value, path: &str) -> Outcome<Vec<String>> {
    let Some(items) = value.as_array() else {
        return Err(validation(IssueCode::InvalidType, path, Some(value)));
    };
    let mut values = Vec::with_capacity(items.len());
    let mut unique = true;
    for (index, item) in items.iter().enumerate() {
        let text = check_string(Some(item), &format!("{path}.{index}"), 1, 100)?;
        unique &= !values.contains(&text);
        values.push(text);
    }
    let code = match values.len() {
        0 => IssueCode::TooSmall,
        101.. => IssueCode::TooBig,
        _ if !unique => IssueCode::InvalidValue,
        _ => return Ok(values),
    };
    Err(validation(code, path, Some(value)))
}

fn normalize_metadata_field(raw: &Value, prefix: &str) -> Outcome<Value> {
    static ID: OnceLock<Regex> = OnceLock::new();
    static COLOR: OnceLock<Regex> = OnceLock::new();
    if !raw.is_object() {
        return Err(validation(IssueCode::InvalidType, prefix, Some(raw)));
    }
    let at = |name: &str| {
        if prefix.is_empty() {
            name.to_owned()
        } else {
            format!("{prefix}.{name}")
        }
    };
    let id = match raw.get("id") {
        Some(Value::String(text)) => {
            if text.is_empty() {
                return Err(validation(IssueCode::TooSmall, &at("id"), raw.get("id")));
            }
            if text.encode_utf16().count() > 128 {
                return Err(validation(IssueCode::TooBig, &at("id"), raw.get("id")));
            }
            if !regex(&ID, r"^[a-zA-Z][a-zA-Z0-9._-]*$").is_match(text) {
                return Err(validation(
                    IssueCode::InvalidFormat,
                    &at("id"),
                    raw.get("id"),
                ));
            }
            text.clone()
        }
        other => return Err(validation(IssueCode::InvalidType, &at("id"), other)),
    };
    let title = check_string(raw.get("title"), &at("title"), 1, 100)?;
    let description = match raw.get("description") {
        None | Some(Value::Null) => None,
        Some(value) => Some(check_string(Some(value), &at("description"), 0, 500)?),
    };
    check_enum(raw.get("type"), &at("type"), &METADATA_FIELD_TYPES)?;
    let allowed_values = match raw.get("allowedValues") {
        None | Some(Value::Null) => None,
        Some(value) => Some(check_allowed_values(value, &at("allowedValues"))?),
    };
    let icon = match raw.get("icon") {
        None | Some(Value::Null) => Value::String("tag".into()),
        Some(value) => {
            check_enum(Some(value), &at("icon"), &METADATA_FIELD_ICONS)?;
            value.clone()
        }
    };
    let color = match raw.get("color") {
        None | Some(Value::Null) => "#64748b".to_owned(),
        Some(Value::String(text)) => {
            let trimmed = text.trim();
            let sent = Value::from(trimmed);
            if !regex(&COLOR, r"^#[0-9a-fA-F]{6}$").is_match(trimmed) {
                return Err(validation(
                    IssueCode::InvalidFormat,
                    &at("color"),
                    Some(&sent),
                ));
            }
            trimmed.to_owned()
        }
        other => return Err(validation(IssueCode::InvalidType, &at("color"), other)),
    };
    // Only a `select` field lists its allowed values, and it must.
    if (raw["type"] == "select") != allowed_values.is_some() {
        return Err(validation(
            IssueCode::InvalidValue,
            &at("allowedValues"),
            raw.get("allowedValues"),
        ));
    }
    let mut field = json!({
        "id": id,
        "title": title,
        "type": raw["type"],
        "icon": icon,
        "color": color,
    });
    if let Some(allowed_values) = allowed_values {
        field["allowedValues"] = json!(allowed_values);
    }
    if let Some(description) = description {
        field["description"] = Value::String(description);
    }
    Ok(field)
}
