//! Share links in the in-memory API, as the API keeps them (ShareLinks.ts). The mock serves no
//! share pages: a link's `url` has the API's shape and opens nothing.
use super::discussions::{check_integer, check_string, is_id, reject_unknown_keys, utf16_len};
use super::{check_asset_ids, fail, unknown_route, validation, Backend, IssueCode, Outcome};
use crate::error::ErrorCode;
use serde_json::{json, Map, Value};
use std::collections::HashMap;

/// The most share links a project has (`SHARE_LINKS_MAX_PER_PROJECT`).
const SHARE_LINKS_MAX_PER_PROJECT: usize = 1000;
/// The most assets a link shares (`SHARE_LINK_MAX_ASSETS`).
const SHARE_LINK_MAX_ASSETS: usize = 100;
/// How long a link opens without an `expiresAt` (`SHARE_LINK_DEFAULT_LIFETIME_MS`).
const DEFAULT_LIFETIME_MS: u64 = 7 * 24 * 60 * 60_000;
/// The most downloads a link can be limited to (`SHARE_LINK_MAX_DOWNLOAD_LIMIT`).
const MAX_DOWNLOAD_LIMIT: f64 = 1_000_000.0;
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

const CREATE_KEYS: [&str; 11] = [
    "folderId",
    "includeSubfolders",
    "assetIds",
    "title",
    "message",
    "allowDownload",
    "maxDownloads",
    "notifyCreator",
    "excludeAiSafetyFlagged",
    "password",
    "expiresAt",
];
const UPDATE_KEYS: [&str; 8] = [
    "title",
    "message",
    "allowDownload",
    "maxDownloads",
    "notifyCreator",
    "excludeAiSafetyFlagged",
    "password",
    "expiresAt",
];

/// The mock's share links, oldest first, without their `status`.
#[derive(Default)]
pub(super) struct ShareLinks {
    links: Vec<Value>,
}

/// A stored link with its status at `now`.
fn show(link: &Value, now: u64) -> Value {
    let mut shown = link.clone();
    let expired = link["expiresAt"].as_u64().is_some_and(|at| at <= now);
    shown["status"] = if expired { "expired" } else { "active" }.into();
    shown
}

/// A boolean field; `None` when left out.
fn check_boolean(body: &Map<String, Value>, key: &str) -> Outcome<Option<bool>> {
    match body.get(key) {
        None => Ok(None),
        Some(Value::Bool(value)) => Ok(Some(*value)),
        value => Err(validation(IssueCode::InvalidType, key, value)),
    }
}

fn check_password(value: &Value) -> Outcome<()> {
    let code = match value.as_str().map(utf16_len) {
        None => IssueCode::InvalidType,
        Some(length) if length < 6 => IssueCode::TooSmall,
        Some(length) if length > 128 => IssueCode::TooBig,
        Some(_) => return Ok(()),
    };
    Err(validation(code, "password", Some(value)))
}

/// The settings a new link and an update share. Only an update takes `null` for the text and
/// password.
fn check_settings(body: &Map<String, Value>, nullable: bool) -> Outcome<Map<String, Value>> {
    let mut settings = Map::new();
    for (key, max) in [("title", 120), ("message", 1000)] {
        match body.get(key) {
            None => {}
            Some(Value::Null) if nullable => {
                settings.insert(key.to_owned(), Value::Null);
            }
            value => {
                settings.insert(key.to_owned(), check_string(value, key, 1, max)?.into());
            }
        }
    }
    if let Some(allowed) = check_boolean(body, "allowDownload")? {
        settings.insert("allowDownload".to_owned(), allowed.into());
    }
    if let Some(limit) = body.get("maxDownloads") {
        if !limit.is_null() {
            check_integer(Some(limit), "maxDownloads", 1.0, MAX_DOWNLOAD_LIMIT)?;
        }
        settings.insert("maxDownloads".to_owned(), limit.clone());
    }
    // Checked but not kept: an API key has nobody to email.
    check_boolean(body, "notifyCreator")?;
    if let Some(excluded) = check_boolean(body, "excludeAiSafetyFlagged")? {
        settings.insert("excludeAiSafetyFlagged".to_owned(), excluded.into());
    }
    if let Some(password) = body.get("password") {
        if !(nullable && password.is_null()) {
            check_password(password)?;
        }
        settings.insert("passwordProtected".to_owned(), (!password.is_null()).into());
    }
    if let Some(expires_at) = body.get("expiresAt") {
        if !expires_at.is_null() {
            check_integer(Some(expires_at), "expiresAt", 1.0, MAX_SAFE_INTEGER)?;
        }
        settings.insert("expiresAt".to_owned(), expires_at.clone());
    }
    Ok(settings)
}

fn require_future_expiry(settings: &Map<String, Value>, now: u64) -> Outcome<()> {
    match settings.get("expiresAt").and_then(Value::as_u64) {
        Some(expires_at) if expires_at <= now => Err(fail(
            ErrorCode::ShareLinkExpiryInvalid,
            "The expiry has passed",
        )),
        _ => Ok(()),
    }
}

/// A folder ID of the form the API's schema accepts.
fn check_folder_id(value: &Value) -> Outcome<&str> {
    let Some(id) = value.as_str() else {
        return Err(validation(IssueCode::InvalidType, "folderId", Some(value)));
    };
    if !is_id(id, "fldr") {
        return Err(validation(
            IssueCode::InvalidFormat,
            "folderId",
            Some(value),
        ));
    }
    Ok(id)
}

impl Backend {
    fn share_link_index(&self, share_link_id: &str) -> Outcome<usize> {
        self.share_links
            .links
            .iter()
            .position(|link| link["id"] == share_link_id)
            .ok_or_else(|| fail(ErrorCode::ShareLinkNotFound, "Share link not found"))
    }

    /// `GET /projects/:projectId/share-links`: newest first, or only a folder's with `folderId`.
    pub(super) fn list_share_links(&self, q: &HashMap<String, String>, now: u64) -> Outcome<Value> {
        let size = Self::cursor_page_size(q, &["folderId"])?;
        let folder_id = q.get("folderId").map(String::as_str);
        if let Some(folder_id) = folder_id {
            self.folder(check_folder_id(&Value::from(folder_id))?)?;
        }
        let links = self
            .share_links
            .links
            .iter()
            .filter(|link| folder_id.is_none_or(|folder_id| link["folderId"] == folder_id))
            .collect();
        let scope = format!(
            "share-links:{}:{}",
            self.options.project_id,
            folder_id.unwrap_or_default()
        );
        self.newest_first_page(links, q, &scope, size, |_, link| show(link, now))
    }

    /// Whether the asset can be shared: it exists outside the trash, and isn't a child, which is
    /// shared with its parent.
    fn can_share_asset(&self, asset_id: &str) -> bool {
        self.owned(&self.storage.assets, asset_id)
            .is_some_and(|asset| asset["trashedAt"].is_null() && asset["parentId"].is_null())
    }

    /// `POST /projects/:projectId/share-links`: shares one of the project's folders, or up to 100
    /// of its assets, for seven days unless `expiresAt` says otherwise.
    pub(super) fn create_share_link(
        &mut self,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &CREATE_KEYS)?;
        let folder_id = body.get("folderId").map(check_folder_id).transpose()?;
        let include_subfolders = check_boolean(&body, "includeSubfolders")?.unwrap_or(true);
        let asset_ids = match body.contains_key("assetIds") {
            true => Some(check_asset_ids(&body, SHARE_LINK_MAX_ASSETS)?),
            false => None,
        };
        let settings = check_settings(&body, false)?;
        if folder_id.is_some() == asset_ids.is_some() {
            let sent = Value::Object(body);
            return Err(validation(IssueCode::InvalidValue, "", Some(&sent)));
        }
        if let Some(folder_id) = folder_id {
            self.folder(folder_id)?;
        }
        let missing: Vec<&String> = asset_ids
            .iter()
            .flatten()
            .filter(|id| !self.can_share_asset(id))
            .collect();
        if !missing.is_empty() {
            let mut failure = fail(ErrorCode::AssetNotFound, "Asset not found");
            failure.details = json!({ "assetIds": missing });
            return Err(failure);
        }
        require_future_expiry(&settings, now)?;
        if self.share_links.links.len() >= SHARE_LINKS_MAX_PER_PROJECT {
            let mut failure = fail(
                ErrorCode::ShareLinkLimitReached,
                "This project has the most share links it can have",
            );
            failure.details = json!({ "limit": SHARE_LINKS_MAX_PER_PROJECT });
            return Err(failure);
        }
        let id = self.create_id("shr");
        let mut link = json!({
            "id": id,
            "projectId": self.options.project_id,
            "url": format!("https://mock.calmlens.page/{}", id.trim_start_matches("shr_")),
            "title": null,
            "message": null,
            "folderId": folder_id,
            "includeSubfolders": folder_id.is_some() && include_subfolders,
            "assetIds": asset_ids,
            "allowDownload": true,
            "maxDownloads": null,
            "notifyCreator": false,
            "excludeAiSafetyFlagged": false,
            "viewCount": 0,
            "downloadCount": 0,
            "lastViewedAt": null,
            "passwordProtected": false,
            "expiresAt": now + DEFAULT_LIFETIME_MS,
            "createdAt": now,
            "updatedAt": now,
        });
        for (key, value) in settings {
            link[key] = value;
        }
        let shown = show(&link, now);
        self.share_links.links.push(link);
        Ok(shown)
    }

    /// `/share-links/:shareLinkId`: retrieve, update or delete one of the project's links.
    pub(super) fn share_link_route(
        &mut self,
        method: &str,
        share_link_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        match method {
            "GET" => {
                let index = self.share_link_index(share_link_id)?;
                Ok(show(&self.share_links.links[index], now))
            }
            "PATCH" => {
                reject_unknown_keys(&body, "", &UPDATE_KEYS)?;
                let settings = check_settings(&body, true)?;
                let index = self.share_link_index(share_link_id)?;
                require_future_expiry(&settings, now)?;
                let link = &mut self.share_links.links[index];
                for (key, value) in settings {
                    link[key] = value;
                }
                link["updatedAt"] = now.into();
                Ok(show(link, now))
            }
            "DELETE" => {
                let index = self.share_link_index(share_link_id)?;
                self.share_links.links.remove(index);
                Ok(json!({}))
            }
            _ => Err(unknown_route()),
        }
    }
}
