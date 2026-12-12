//! Uploaders, project settings and metadata fields in the in-memory API. An API-key upload
//! naming an uploader takes its settings and keeps to its limits; otherwise the mock keeps these
//! definitions only: it doesn't check that an uploader's folder and policy exist when saving it, or
//! apply the settings to assets.
use super::Backend;
use super::{
    bounded, check_sane_name, cursor_ordering, fail, keyset_page, merge_patch, text, validation,
    IssueCode, Outcome,
};
use crate::error::ErrorCode;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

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

/// An uploader's list field as the API stores it: without repeats, and `null` when empty.
fn unique_list(value: Option<&Value>) -> Value {
    let Some(items) = value
        .and_then(Value::as_array)
        .filter(|items| !items.is_empty())
    else {
        return Value::Null;
    };
    let mut seen = HashSet::new();
    Value::Array(
        items
            .iter()
            .filter(|item| seen.insert(item.to_string()))
            .cloned()
            .collect(),
    )
}

/// A definition's whole set of stored values: fields left out take their defaults. Refuses what
/// the API refuses before saving anything.
fn uploader_values(definition: &Value, index: usize) -> Outcome<Map<String, Value>> {
    let path = format!("uploaders.{index}");
    if !definition.is_object() {
        return Err(validation(IssueCode::InvalidType, &path, Some(definition)));
    }
    let key = definition.get("key");
    match key {
        Some(Value::String(value)) if value.is_empty() => {
            return Err(validation(IssueCode::TooSmall, &format!("{path}.key"), key))
        }
        Some(Value::String(_)) => {}
        _ => {
            return Err(validation(
                IssueCode::InvalidType,
                &format!("{path}.key"),
                key,
            ))
        }
    }
    check_sane_name(&format!("{path}.name"), definition.get("name"))?;
    let site_id = definition.get("siteId");
    match site_id {
        Some(Value::String(id)) if super::comments::is_id(id, "site") => {}
        Some(Value::String(_)) => {
            return Err(validation(
                IssueCode::InvalidFormat,
                &format!("{path}.siteId"),
                site_id,
            ))
        }
        _ => {
            return Err(validation(
                IssueCode::InvalidType,
                &format!("{path}.siteId"),
                site_id,
            ))
        }
    }
    let or = |key: &str, default: Value| match &definition[key] {
        Value::Null => default,
        value => value.clone(),
    };
    let values = json!({
        "key": definition["key"],
        "name": definition["name"],
        "siteId": definition["siteId"],
        "access": or("access", "token".into()),
        "enabled": or("enabled", true.into()),
        "allowedContentTypes": unique_list(definition.get("allowedContentTypes")),
        "maxSizeInBytes": definition["maxSizeInBytes"],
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

/// Whether an upload named `name` of type `content_type` matches an allowed type: a type, a
/// wildcard such as `image/*`, or a file extension such as `.pdf`.
fn allows_type(allowed: &Value, name: &str, content_type: &str) -> bool {
    let (name, content_type) = (name.to_lowercase(), content_type.to_lowercase());
    allowed.as_array().into_iter().flatten().any(|pattern| {
        let pattern = text(pattern).trim().to_lowercase();
        if pattern == "*" || pattern == "*/*" {
            true
        } else if let Some(prefix) = pattern.strip_suffix('*').filter(|p| p.ends_with('/')) {
            content_type.starts_with(prefix)
        } else if pattern.starts_with('.') {
            name.ends_with(&pattern)
        } else {
            content_type == pattern
        }
    })
}

/// What an upload token sets for the upload it starts.
#[derive(Default)]
pub(crate) struct TokenClaims {
    /// The asset's external ID (claim `x`).
    pub(crate) external_id: Option<String>,
    /// The asset's author ID (claim `a`).
    pub(crate) author_id: Option<String>,
    /// The open bundle the upload joins as a part (claim `p`).
    pub(crate) parent_id: Option<String>,
}

impl Backend {
    /// Checks a browser upload through uploader `uploader_id` before it is created, as the API does:
    /// the uploader must exist, and one whose access is `token` (or any upload sending a token)
    /// needs `token`, signed with the mock's key for this uploader, unexpired and unused. Returns
    /// what the token sets and its nonce.
    pub(crate) fn check_uploader_upload(
        &self,
        uploader_id: &str,
        token: Option<&str>,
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
        if token.is_none() && uploader["access"] != "token" {
            return Ok((TokenClaims::default(), None));
        }
        let claims = read_upload_token(token.unwrap_or(""), &self.options.api_key)
            .filter(|claims| {
                claims["v"] == 1 && claims["u"] == uploader_id && !text(&claims["n"]).is_empty()
            })
            .ok_or_else(|| error(ErrorCode::UploadTokenInvalid))?;
        let expires = claims["e"].as_u64();
        if expires.is_none_or(|expires| expires <= self.now()) {
            return Err(error(ErrorCode::UploadTokenExpired));
        }
        // Like the API: a token lasts at most an hour, with a minute of clock skew.
        if expires
            .is_some_and(|expires| expires > self.now() + (UPLOAD_TOKEN_MAX_EXPIRES_IN + 60) * 1000)
        {
            let mut details = Map::new();
            details.insert(
                "maxExpiresInSeconds".into(),
                UPLOAD_TOKEN_MAX_EXPIRES_IN.into(),
            );
            return Err(crate::Error::new(
                ErrorCode::UploadTokenInvalid,
                format!(
                    "The upload token lasts longer than {UPLOAD_TOKEN_MAX_EXPIRES_IN} seconds, the longest an upload token may last. Sign it with a shorter expiresIn."
                ),
            )
            .with_details(details)
            .with_http_status(
                ErrorCode::UploadTokenInvalid
                    .http_status()
                    .map_or(400, |status| status.as_u16()),
            ));
        }
        let nonce = text(&claims["n"]).to_owned();
        if self.used_upload_tokens.contains(&nonce) {
            return Err(error(ErrorCode::UploadTokenUsed));
        }
        let claimed = TokenClaims {
            external_id: claims["x"].as_str().map(str::to_owned),
            author_id: claims["a"].as_str().map(str::to_owned),
            parent_id: claims["p"].as_str().map(str::to_owned),
        };
        Ok((claimed, Some(nonce)))
    }

    /// An API-key upload through an uploader, as the API applies it: the uploader gives the site,
    /// folder (else its site's default folder) and visibility, which the upload can't change, and
    /// the processing options unless the upload sets its own, and refuses types and sizes it
    /// doesn't accept. Without an uploader, a `siteId` must name one of the project's sites.
    /// `content_type` and `size` are `None` for an upload without content of its own.
    pub(super) fn apply_uploader(
        &self,
        options: &mut Map<String, Value>,
        content_type: Option<&str>,
        size: Option<u64>,
    ) -> Outcome<()> {
        let Some(id) = options.get("uploaderId").and_then(Value::as_str) else {
            match options.get("siteId") {
                None | Some(Value::Null) => {}
                Some(Value::String(site_id)) if super::comments::is_id(site_id, "site") => {
                    self.site_index(site_id)?;
                }
                Some(Value::String(_)) => {
                    return Err(validation(
                        IssueCode::InvalidFormat,
                        "siteId",
                        options.get("siteId"),
                    ))
                }
                sent => return Err(validation(IssueCode::InvalidType, "siteId", sent)),
            }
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
        // Like the API, uploads stop once the uploader's site is deleted.
        let site = self
            .site(uploader["siteId"].as_str().unwrap_or_default())
            .cloned()
            .map_err(|_| fail(ErrorCode::UploaderNotFound, "Uploader not found"))?;
        let not_allowed = ["siteId", "folderId", "visibility"]
            .into_iter()
            .filter(|field| !uploader[*field].is_null())
            .find(|field| differs(field))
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
            let name = options.get("name").map_or("", text);
            if !allowed.is_null() && !allows_type(allowed, name, content_type) {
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
        if let Some(limit) = uploader["maxSizeInBytes"].as_u64() {
            if size.is_some_and(|size| size > limit) {
                let mut failure = fail(
                    ErrorCode::UploadTooLarge,
                    "The upload is larger than this uploader accepts",
                );
                failure.details = json!({ "limitBytes": limit, "source": "uploader" });
                return Err(failure);
            }
        }
        options.insert("siteId".into(), site["id"].clone());
        if !uploader["folderId"].is_null() {
            options.insert("folderId".into(), uploader["folderId"].clone());
        } else if options.get("folderId").is_none_or(Value::is_null)
            && !site["defaultFolderId"].is_null()
        {
            options.insert("folderId".into(), site["defaultFolderId"].clone());
        }
        options.insert("visibility".into(), uploader["visibility"].clone());
        let own_options = options
            .get("processingOptions")
            .is_some_and(|processing| !processing.is_null());
        if !own_options && !uploader["processingOptions"].is_null() {
            options.insert(
                "processingOptions".into(),
                uploader["processingOptions"].clone(),
            );
        }
        let mut processing = options
            .get("processingOptions")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        if processing.get("retainContent").is_none_or(Value::is_null) {
            processing.insert(
                "retainContent".into(),
                uploader["processingOptions"]["retainContent"].clone(),
            );
        }
        options.insert("processingOptions".into(), Value::Object(processing));
        Ok(())
    }

    /// A page of the project's uploaders, oldest first unless `sort` says otherwise; with
    /// `siteId` (or a site route's `site`), only the site's.
    pub(super) fn list_uploaders(
        &self,
        q: &HashMap<String, String>,
        site: Option<&String>,
    ) -> Outcome<Value> {
        let size = bounded(q.get("pageSize"), 50, 1, 100, "pageSize")?;
        let ordering = cursor_ordering(q, ("createdAt", true))?;
        let site_id = self.site_filter(q, site)?;
        let scope = json!(["uploaders", self.options.project_id, site_id]).to_string();
        keyset_page(
            self.configuration
                .uploaders
                .iter()
                .filter(|uploader| site_id.is_none_or(|site| uploader["siteId"] == site.as_str()))
                .collect(),
            &ordering,
            q.get("cursor"),
            &scope,
            size,
        )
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
            let values = uploader_values(definition, index)?;
            if self
                .site_index(values["siteId"].as_str().unwrap_or_default())
                .is_err()
            {
                return Err(fail(
                    ErrorCode::UploaderInvalidSite,
                    "The site isn't in this project. Choose one of the project's sites and try again.",
                ));
            }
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

    /// Deletes the uploaders of site `site_id`, as deleting the site does.
    pub(super) fn delete_site_uploaders(&mut self, site_id: &str) {
        self.configuration
            .uploaders
            .retain(|uploader| uploader["siteId"] != site_id);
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
            "unsignedTransforms": { "widths": [320, 640, 960, 1280, 1920, 2560], "heights": [] },
            "storeSensitiveMetadata": false,
            "streamingEnabled": false,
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
        let settings = body
            .get("settings")
            .and_then(Value::as_object)
            .ok_or_else(|| validation(IssueCode::InvalidType, "settings", body.get("settings")))?;
        let before = self.full_settings();
        let previous = std::mem::replace(&mut self.configuration.settings, settings.clone());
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
        let patch = body
            .get("settings")
            .filter(|patch| patch.is_object())
            .ok_or_else(|| validation(IssueCode::InvalidType, "settings", body.get("settings")))?;
        let mut settings = Value::Object(self.configuration.settings.clone());
        merge_patch(&mut settings, patch);
        let Value::Object(settings) = settings else {
            unreachable!("a patch of an object is an object");
        };
        if let Some(rule) = settings.get("remoteUrlRule") {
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

    pub(super) fn metadata_fields_json(&self) -> Value {
        json!({
            "projectId": self.options.project_id,
            "revision": self.configuration.revision,
            "fields": self.configuration.fields,
        })
    }

    /// Creates or replaces fields by ID, keeping the others in order.
    pub(super) fn ensure_metadata_fields(&mut self, body: &Map<String, Value>) -> Outcome<Value> {
        self.check_settings_revision(body.get("revision").and_then(Value::as_u64))?;
        let sent = body.get("fields");
        let fields = sent
            .and_then(Value::as_array)
            .ok_or_else(|| validation(IssueCode::InvalidType, "fields", sent))?;
        if fields.is_empty() {
            return Err(validation(IssueCode::TooSmall, "fields", sent));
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

/// The longest an upload token may last, in seconds, as the API allows.
const UPLOAD_TOKEN_MAX_EXPIRES_IN: u64 = 3600;

/// The claims of an upload token signed with `api_key`, or `None` when it isn't one or its
/// signature doesn't match.
fn read_upload_token(token: &str, api_key: &str) -> Option<Value> {
    use base64::Engine;
    use hmac::{Hmac, Mac};
    use sha2::{Digest, Sha256};
    let (body, signature) = token.strip_prefix("clut_")?.split_once('.')?;
    let signature: Vec<u8> = (0..signature.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(signature.get(at..at + 2)?, 16).ok())
        .collect::<Option<_>>()?;
    let secret: String = Sha256::digest(api_key.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).ok()?;
    mac.update(format!("calmlens-upload-token:v1:{body}").as_bytes());
    mac.verify_slice(&signature).ok()?;
    let claims = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(body)
        .ok()?;
    serde_json::from_slice(&claims).ok()
}
