//! Shared pages in the in-memory API, as the API keeps them (SharedPages.ts). The mock serves none
//! of them: a page's `url` has the API's shape and opens nothing, and no files arrive through it.
use super::discussions::{
    check_integer, check_object, check_string, is_id, reject_unknown_keys, utf16_len,
};
use super::{check_asset_ids, fail, unknown_route, validation, Backend, IssueCode, Outcome};
use crate::error::ErrorCode;
use regex_lite::Regex;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::OnceLock;

// The API's limits (SharedPage.ts).
const MAX_PER_PROJECT: usize = 1000;
const MAX_SECTIONS: usize = 12;
const SECTION_MAX_ASSETS: usize = 100;
const MAX_ALLOWED_EMAILS: usize = 500;
/// The most downloads a page can be limited to.
const MAX_DOWNLOAD_LIMIT: f64 = 1_000_000.0;
/// How long a page opens without an `expiresAt`.
const DEFAULT_LIFETIME_MS: u64 = 7 * 24 * 60 * 60_000;
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

const PAGE_KEYS: [&str; 14] = [
    "sections",
    "collect",
    "title",
    "message",
    "slug",
    "coverAssetId",
    "allowDownload",
    "maxDownloads",
    "notifyCreator",
    "excludeAiSafetyFlagged",
    "allowedEmails",
    "allowAccessRequests",
    "password",
    "expiresAt",
];
const SECTION_KEYS: [&str; 4] = ["title", "folderId", "includeSubfolders", "assetIds"];
/// The settings that take `null`, and those that take it only on an update.
const NULLABLE_KEYS: [&str; 4] = ["collect", "maxDownloads", "allowedEmails", "expiresAt"];
const CLEARABLE_KEYS: [&str; 5] = ["title", "message", "slug", "coverAssetId", "password"];
/// Paths a page's host uses for something else.
const RESERVED_SLUGS: [&str; 5] = ["share-assets", "favicon", "robots", "sitemap", "well-known"];

/// The mock's shared pages, oldest first, without their `url` and `status`.
#[derive(Default)]
pub(super) struct SharedPages {
    pages: Vec<Value>,
}

/// A stored page with its address and status at `now`.
fn show(page: &Value, now: u64) -> Value {
    let mut shown = page.clone();
    let id = page["id"].as_str().unwrap_or_default();
    let ending = page["slug"]
        .as_str()
        .unwrap_or_else(|| id.trim_start_matches("shr_"));
    shown["url"] = format!("https://mock.calmlens.page/{ending}").into();
    let expired = page["expiresAt"].as_u64().is_some_and(|at| at <= now);
    shown["status"] = if expired { "expired" } else { "active" }.into();
    shown
}

/// An on or off member of the object at `parent`, which is empty for the whole body; `None` when
/// left out.
pub(super) fn check_boolean(
    object: &Map<String, Value>,
    key: &str,
    parent: &str,
) -> Outcome<Option<bool>> {
    match object.get(key) {
        None => Ok(None),
        Some(Value::Bool(value)) => Ok(Some(*value)),
        value => Err(validation(
            IssueCode::InvalidType,
            &format!("{parent}{key}"),
            value,
        )),
    }
}

fn check_id(value: Option<&Value>, prefix: &str, path: &str) -> Outcome<()> {
    match value.and_then(Value::as_str) {
        None => Err(validation(IssueCode::InvalidType, path, value)),
        Some(id) if !is_id(id, prefix) => Err(validation(IssueCode::InvalidFormat, path, value)),
        Some(_) => Ok(()),
    }
}

fn check_list<'a>(value: &'a Value, path: &str, max: usize) -> Outcome<&'a Vec<Value>> {
    match value.as_array() {
        None => Err(validation(IssueCode::InvalidType, path, Some(value))),
        Some(list) if list.len() > max => Err(validation(IssueCode::TooBig, path, Some(value))),
        Some(list) => Ok(list),
    }
}

/// A section, which shows a folder or assets, never both or neither.
fn check_section(value: &Value, path: &str) -> Outcome<Value> {
    let section = check_object(Some(value), path)?;
    let set = |key: &str| section.get(key).filter(|value| !value.is_null());
    let title = set("title")
        .map(|title| check_string(Some(title), &format!("{path}.title"), 1, 120))
        .transpose()?;
    let folder_id = set("folderId");
    if folder_id.is_some() {
        check_id(folder_id, "fldr", &format!("{path}.folderId"))?;
    }
    let include_subfolders = check_boolean(section, "includeSubfolders", &format!("{path}."))?;
    let asset_ids = set("assetIds")
        .map(|ids| check_asset_ids(Some(ids), &format!("{path}.assetIds"), SECTION_MAX_ASSETS))
        .transpose()?;
    reject_unknown_keys(section, path, &SECTION_KEYS)?;
    if folder_id.is_some() == asset_ids.is_some() {
        return Err(validation(IssueCode::InvalidValue, path, Some(value)));
    }
    Ok(json!({
        "title": title,
        "folderId": folder_id,
        "includeSubfolders": folder_id.is_some() && include_subfolders.unwrap_or(true),
        "assetIds": asset_ids,
    }))
}

fn check_sections(value: &Value) -> Outcome<Value> {
    check_list(value, "sections", MAX_SECTIONS)?
        .iter()
        .enumerate()
        .map(|(index, section)| check_section(section, &format!("sections.{index}")))
        .collect()
}

fn check_collection(value: &Value) -> Outcome<Value> {
    let collect = check_object(Some(value), "collect")?;
    let folder_id = collect.get("folderId").filter(|id| !id.is_null());
    if folder_id.is_some() {
        check_id(folder_id, "fldr", "collect.folderId")?;
    }
    reject_unknown_keys(collect, "collect", &["folderId"])?;
    Ok(json!({ "folderId": folder_id }))
}

/// A readable address: words joined by hyphens, never one that could be a page's random address.
fn check_slug(value: &Value) -> Outcome<Value> {
    static SLUG: OnceLock<Regex> = OnceLock::new();
    let Some(text) = value.as_str() else {
        return Err(validation(IssueCode::InvalidType, "slug", Some(value)));
    };
    let slug = text.trim().to_lowercase();
    let pattern =
        SLUG.get_or_init(|| Regex::new("^[a-z0-9]+(?:-[a-z0-9]+)*$").expect("a valid pattern"));
    let random = slug.len() == 22 && !slug.contains('-');
    let valid = (3..=60).contains(&slug.len())
        && pattern.is_match(&slug)
        && !random
        && !RESERVED_SLUGS.contains(&slug.as_str());
    let slug = Value::from(slug);
    if !valid {
        return Err(validation(IssueCode::InvalidValue, "slug", Some(&slug)));
    }
    Ok(slug)
}

/// Who may open a page, each once: an address, or `@example.com` for everyone at a domain.
fn check_emails(value: &Value) -> Outcome<Value> {
    static EMAIL: OnceLock<Regex> = OnceLock::new();
    let pattern = EMAIL.get_or_init(|| {
        Regex::new(r#"^[^\s@,;<>"]*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$"#)
            .expect("a valid pattern")
    });
    let mut emails: Vec<Value> = Vec::new();
    for (index, sent) in check_list(value, "allowedEmails", MAX_ALLOWED_EMAILS)?
        .iter()
        .enumerate()
    {
        let path = format!("allowedEmails.{index}");
        let Some(text) = sent.as_str() else {
            return Err(validation(IssueCode::InvalidType, &path, Some(sent)));
        };
        let email = text.trim().to_lowercase();
        let valid = utf16_len(&email) <= 254 && pattern.is_match(&email);
        let email = Value::from(email);
        if !valid {
            return Err(validation(IssueCode::InvalidValue, &path, Some(&email)));
        }
        if !emails.contains(&email) {
            emails.push(email);
        }
    }
    Ok(emails.into())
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

fn check_field(body: &Map<String, Value>, key: &str, value: &Value) -> Outcome<Value> {
    match key {
        "sections" => return check_sections(value),
        "collect" => return check_collection(value),
        "title" => return check_string(Some(value), key, 1, 120).map(Value::from),
        "message" => return check_string(Some(value), key, 1, 1000).map(Value::from),
        "slug" => return check_slug(value),
        "allowedEmails" => return check_emails(value),
        "coverAssetId" => check_id(Some(value), "asset", key)?,
        "password" => check_password(value)?,
        "maxDownloads" => check_integer(Some(value), key, 1.0, MAX_DOWNLOAD_LIMIT)?,
        "expiresAt" => check_integer(Some(value), key, 1.0, MAX_SAFE_INTEGER)?,
        _ => {
            check_boolean(body, key, "")?;
        }
    }
    Ok(value.clone())
}

/// The settings a body holds, as a page keeps them. Only an update takes `null` to clear the
/// text, cover and password.
fn check_body(body: &Map<String, Value>, update: bool) -> Outcome<Map<String, Value>> {
    reject_unknown_keys(body, "", &PAGE_KEYS)?;
    let mut settings = Map::new();
    for key in PAGE_KEYS {
        let Some(value) = body.get(key) else {
            continue;
        };
        let clears = value.is_null()
            && (NULLABLE_KEYS.contains(&key) || update && CLEARABLE_KEYS.contains(&key));
        let kept = if clears {
            Value::Null
        } else {
            check_field(body, key, value)?
        };
        settings.insert(key.to_owned(), kept);
    }
    if let Some(password) = settings.remove("password") {
        settings.insert("passwordProtected".to_owned(), (!password.is_null()).into());
    }
    // Checked but not kept: an API key has nobody to email.
    settings.remove("notifyCreator");
    Ok(settings)
}

/// Every folder, and every asset, that `sections` show.
fn content(sections: Option<&Value>) -> (Vec<&str>, Vec<&str>) {
    let (mut folders, mut assets) = (Vec::new(), Vec::new());
    for section in sections.and_then(Value::as_array).into_iter().flatten() {
        folders.extend(section["folderId"].as_str());
        let ids = section["assetIds"].as_array().into_iter().flatten();
        for id in ids.filter_map(Value::as_str) {
            if !assets.contains(&id) {
                assets.push(id);
            }
        }
    }
    (folders, assets)
}

/// A refusal with `details`.
fn refuse(code: ErrorCode, message: &str, details: Value) -> super::Failure {
    let mut failure = fail(code, message);
    failure.details = details;
    failure
}

impl Backend {
    fn shared_page_index(&self, shared_page_id: &str) -> Outcome<usize> {
        self.shared_pages
            .pages
            .iter()
            .position(|page| page["id"] == shared_page_id)
            .ok_or_else(|| fail(ErrorCode::SharedPageNotFound, "Shared page not found"))
    }

    /// `GET /projects/:projectId/shared-pages`: newest first, or only those showing `folderId`.
    pub(super) fn list_shared_pages(
        &self,
        q: &HashMap<String, String>,
        now: u64,
    ) -> Outcome<Value> {
        let size = Self::cursor_page_size(q, &["folderId"])?;
        let folder_id = q.get("folderId").map(String::as_str);
        if let Some(id) = folder_id {
            check_id(Some(&id.into()), "fldr", "folderId")?;
            self.folder(id)?;
        }
        let pages = self
            .shared_pages
            .pages
            .iter()
            .filter(|page| folder_id.is_none_or(|id| content(page.get("sections")).0.contains(&id)))
            .collect();
        let scope = format!(
            "shared-pages:{}:{}",
            self.options.project_id,
            folder_id.unwrap_or_default()
        );
        self.newest_first_page(pages, q, &scope, size, |_, page| show(page, now))
    }

    /// One of the project's assets that a page can show: not a child asset, nor in the trash.
    fn shared_asset(&self, asset_id: &str) -> Option<&Value> {
        self.owned(&self.storage.assets, asset_id)
            .filter(|asset| asset["trashedAt"].is_null() && asset["parentId"].is_null())
    }

    /// Refuses folders and assets the project doesn't have, unless the page showed them already.
    fn check_shared_page_content(
        &self,
        page: &Value,
        settings: &Map<String, Value>,
    ) -> Outcome<()> {
        let (folders, assets) = content(settings.get("sections"));
        let (kept_folders, kept_assets) = content(page.get("sections"));
        for id in folders {
            if !kept_folders.contains(&id) {
                self.folder(id)?;
            }
        }
        let mut missing: Vec<&str> = assets
            .into_iter()
            .filter(|id| !kept_assets.contains(id) && self.shared_asset(id).is_none())
            .collect();
        if let Some(cover) = settings.get("coverAssetId").and_then(Value::as_str) {
            let is_image = |asset: &Value| asset["type"] == "image";
            if missing.is_empty()
                && page["coverAssetId"] != cover
                && !self.shared_asset(cover).is_some_and(is_image)
            {
                missing.push(cover);
            }
        }
        if missing.is_empty() {
            return Ok(());
        }
        Err(refuse(
            ErrorCode::AssetNotFound,
            "Asset not found",
            json!({ "assetIds": missing }),
        ))
    }

    /// `page` with `settings`, checked in the order the API checks them. `index` is where the page
    /// is kept, or `None` for a new one.
    fn put_shared_page(
        &mut self,
        index: Option<usize>,
        page: Value,
        settings: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        self.check_shared_page_content(&page, &settings)?;
        if settings
            .get("expiresAt")
            .and_then(Value::as_u64)
            .is_some_and(|expires_at| expires_at <= now)
        {
            return Err(fail(
                ErrorCode::SharedPageExpiryInvalid,
                "The expiry has passed",
            ));
        }
        let mut updated = page.clone();
        for (key, value) in &settings {
            updated[key] = value.clone();
        }
        if updated["sections"].as_array().is_none_or(Vec::is_empty) && updated["collect"].is_null()
        {
            return Err(fail(
                ErrorCode::SharedPageEmpty,
                "A shared page needs something to show or somewhere to collect files",
            ));
        }
        if index.is_none() && self.shared_pages.pages.len() >= MAX_PER_PROJECT {
            return Err(refuse(
                ErrorCode::SharedPageLimitReached,
                "This project has the most shared pages it can have",
                json!({ "limit": MAX_PER_PROJECT }),
            ));
        }
        if let Some(slug) = settings.get("slug").filter(|slug| !slug.is_null()) {
            let taken = |other: &Value| other["slug"] == *slug && other["id"] != page["id"];
            if self.shared_pages.pages.iter().any(taken) {
                return Err(refuse(
                    ErrorCode::SharedPageSlugTaken,
                    "Another shared page has this address",
                    json!({ "slug": slug }),
                ));
            }
        }
        if let Some(collect) = settings.get("collect").filter(|value| !value.is_null()) {
            // Files come through an uploader, which refuses a folder the project doesn't have.
            if let Some(folder_id) = collect["folderId"].as_str() {
                self.folder(folder_id).map_err(|_| {
                    fail(ErrorCode::UploaderInvalidFolder, "Upload folder not found")
                })?;
            }
            updated["collect"] = json!({
                "folderId": collect["folderId"],
                "fileCount": page["collect"]["fileCount"].as_u64().unwrap_or(0),
                "lastFileAt": page["collect"]["lastFileAt"],
            });
        }
        updated["updatedAt"] = now.into();
        let shown = show(&updated, now);
        match index {
            Some(index) => self.shared_pages.pages[index] = updated,
            None => self.shared_pages.pages.push(updated),
        }
        Ok(shown)
    }

    /// `POST /projects/:projectId/shared-pages`: a page that shows folders and assets, collects
    /// files, or both, for seven days unless `expiresAt` says otherwise.
    pub(super) fn create_shared_page(
        &mut self,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        let settings = check_body(&body, false)?;
        let page = json!({
            "id": self.create_id("shr"),
            "projectId": self.options.project_id,
            "slug": null,
            "title": null,
            "message": null,
            "coverAssetId": null,
            "sections": [],
            "collect": null,
            "allowDownload": true,
            "maxDownloads": null,
            "notifyCreator": false,
            "excludeAiSafetyFlagged": false,
            "allowedEmails": null,
            "allowAccessRequests": false,
            "viewCount": 0,
            "downloadCount": 0,
            "lastViewedAt": null,
            "passwordProtected": false,
            "expiresAt": now + DEFAULT_LIFETIME_MS,
            "createdAt": now,
        });
        self.put_shared_page(None, page, settings, now)
    }

    /// `/shared-pages/:sharedPageId`: retrieve, update or delete one of the project's pages.
    pub(super) fn shared_page_route(
        &mut self,
        method: &str,
        shared_page_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        match method {
            "GET" => {
                let index = self.shared_page_index(shared_page_id)?;
                Ok(show(&self.shared_pages.pages[index], now))
            }
            "PATCH" => {
                let settings = check_body(&body, true)?;
                let index = self.shared_page_index(shared_page_id)?;
                let page = self.shared_pages.pages[index].clone();
                self.put_shared_page(Some(index), page, settings, now)
            }
            "DELETE" => {
                let index = self.shared_page_index(shared_page_id)?;
                self.shared_pages.pages.remove(index);
                Ok(json!({}))
            }
            _ => Err(unknown_route()),
        }
    }
}
