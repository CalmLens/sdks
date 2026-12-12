//! Sites, comment threads, comments and readers in the in-memory API, as the API keeps them
//! (CommentModel.ts). Comments come only from imports: the mock has no comments widget. Counts
//! (`commentCount`, `replyCount`, `publishedComments`) are counted when read; a comment counts
//! when readers can see it (`published` or `limited`). Imports ignore `classify`, keep each line's
//! status and record no likes.
use super::{
    bounded, fail, keyset_page, query_validation, unknown_field, unknown_route, validation,
    Backend, IssueCode, Outcome,
};
use crate::error::ErrorCode;
use regex_lite::Regex;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::OnceLock;

/// The most sites a project has (`SITES_MAX_PER_PROJECT`).
const SITES_MAX_PER_PROJECT: usize = 50;
/// The most origins a site has (`SITE_ORIGINS_MAX`).
const SITE_ORIGINS_MAX: usize = 20;
/// The longest site origin, page URL, thread title and key, source ID, commenter name and
/// comment body the API takes (Site.ts, Comments.ts).
const SITE_ORIGIN_MAX_LENGTH: usize = 253;
const HTTP_URL_MAX_LENGTH: usize = 2048;
const THREAD_TITLE_MAX_LENGTH: usize = 300;
const THREAD_KEY_MAX_LENGTH: usize = 256;
const IMPORT_ID_MAX_LENGTH: usize = 256;
const COMMENTER_NAME_MAX_LENGTH: usize = 64;
const COMMENTER_EMAIL_MAX_LENGTH: usize = 320;
const COMMENT_BODY_MAX_LENGTH: usize = 5_000;
/// The most pictures and videos one comment may carry (`COMMENT_ATTACHMENTS_MAX`).
const COMMENT_ATTACHMENTS_MAX: usize = 4;
/// The most comments one import takes (`COMMENT_IMPORT_MAX_LINES`).
const COMMENT_IMPORT_MAX_LINES: usize = 1_000;
/// The earliest time an imported comment may have, 1990 (`COMMENT_IMPORT_EARLIEST_CREATED_AT`).
const COMMENT_IMPORT_EARLIEST_CREATED_AT: i64 = 631_152_000_000;
/// How far ahead of the clock an imported comment's time may be (`COMMENT_IMPORT_CLOCK_SKEW_MS`).
const COMMENT_IMPORT_CLOCK_SKEW_MS: i64 = 24 * 60 * 60 * 1000;
/// The name an imported author without one gets, as the API gives it.
const DEFAULT_COMMENTER_NAME: &str = "Reader";

const SITE_CREATE_KEYS: [&str; 7] = [
    "name",
    "origins",
    "defaultFolderId",
    "humanCheck",
    "nativeApps",
    "comments",
    "theme",
];
const SITE_UPDATE_KEYS: [&str; 8] = [
    "name",
    "origins",
    "defaultFolderId",
    "humanCheck",
    "nativeApps",
    "comments",
    "theme",
    "revision",
];
/// How a site can check visitors are people (`humanCheck`).
const HUMAN_CHECK_MODES: [&str; 3] = ["off", "invisible", "always"];
const COMMENT_SETTING_KEYS: [&str; 11] = [
    "enabled",
    "signIn",
    "premoderation",
    "newCommenterComments",
    "sort",
    "reactions",
    "replyEmails",
    "avatarUploads",
    "attachments",
    "closeAfterDays",
    "branding",
];
const SITE_THEME_KEYS: [&str; 6] = [
    "colorScheme",
    "primary",
    "background",
    "surface",
    "radius",
    "fontFamily",
];
const SITE_THEME_COLORS: [&str; 3] = ["primary", "background", "surface"];
const COMMENT_SETTING_BOOLEANS: [&str; 6] = [
    "enabled",
    "reactions",
    "replyEmails",
    "avatarUploads",
    "attachments",
    "branding",
];
const COMMENT_PREMODERATIONS: [&str; 3] = ["off", "new-commenters", "all"];
const COMMENT_SORTS: [&str; 3] = ["newest", "oldest", "top"];
const COMMENT_STATUSES: [&str; 5] = ["published", "limited", "pending", "removed", "deleted"];
const THREAD_STATUSES: [&str; 2] = ["open", "closed"];

/// The mock's sites, threads, comments and readers, oldest first. Threads keep their stored
/// fields (no `commentCount`); comments keep `commenterId`, `importId` and `updatedAt`;
/// commenters keep their `subject`, `sso:<user ID>`.
#[derive(Default)]
pub(super) struct Comments {
    sites: Vec<Value>,
    threads: Vec<Value>,
    comments: Vec<Value>,
    commenters: Vec<Value>,
}

/// The settings a new site starts with (`DEFAULT_COMMENT_SETTINGS`).
fn default_comment_settings() -> Value {
    json!({
        "enabled": true,
        "signIn": { "sso": true, "email": true },
        "premoderation": "off",
        "newCommenterComments": 3,
        "sort": "newest",
        "reactions": true,
        "replyEmails": true,
        "avatarUploads": true,
        "attachments": false,
        "closeAfterDays": null,
        "branding": true,
    })
}

/// The theme a new site starts with (`DEFAULT_SITE_THEME`).
fn default_site_theme() -> Value {
    json!({
        "colorScheme": "auto", "primary": null, "background": null, "surface": null,
        "radius": null, "fontFamily": null,
    })
}

/// `theme` over `base` (`resolveSiteTheme`).
fn resolve_site_theme(theme: Option<&Map<String, Value>>, base: &Value) -> Value {
    let mut resolved = base.clone();
    for (key, value) in theme.into_iter().flatten() {
        resolved[key] = value.clone();
    }
    resolved
}

/// `settings` over `base` (`resolveCommentSettings`): `signIn` merges one level.
fn resolve_comment_settings(settings: Option<&Map<String, Value>>, base: &Value) -> Value {
    let mut resolved = base.clone();
    for (key, value) in settings.into_iter().flatten() {
        match (key.as_str(), value) {
            ("signIn", Value::Object(members)) => {
                for (member, value) in members {
                    resolved[key][member] = value.clone();
                }
            }
            _ => resolved[key] = value.clone(),
        }
    }
    resolved
}

/// Whether readers can see a comment with this status, so it counts.
fn is_visible(status: &Value) -> bool {
    status == "published" || status == "limited"
}

fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

fn is_integer(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_f64)
        .is_some_and(|number| number.fract() == 0.0)
}

/// Whether `value` is a well-formed ID with `prefix`: `<prefix>_` and 20 base62 characters.
const PICKER_TOKEN_DEFAULT_TTL_SECONDS: u64 = 600;
const PICKER_TOKEN_MAX_TTL_SECONDS: u64 = 3600;
const PICKER_ACCEPT_MAX_LENGTH: usize = 500;
const PICKER_ACCEPT_MAX_TYPES: usize = 20;

/// Whether `accept` lists 1 to 20 MIME types or patterns (`image/*`, `video/mp4`), comma-separated,
/// like the API's picker tokens; file extensions such as `.jpg` aren't taken.
fn is_picker_accept(accept: &str) -> bool {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    let pattern = PATTERN.get_or_init(|| {
        Regex::new(r"^[a-z0-9][a-z0-9!#$&^_.+-]*/(\*|[a-z0-9][a-z0-9!#$&^_.+-]*)$")
            .expect("the MIME pattern compiles")
    });
    let mut types: Vec<String> = Vec::new();
    for part in accept.split(',') {
        let kind = part.trim().to_lowercase();
        if !kind.is_empty() && !types.contains(&kind) {
            types.push(kind);
        }
    }
    !types.is_empty()
        && types.len() <= PICKER_ACCEPT_MAX_TYPES
        && types.iter().all(|kind| pattern.is_match(kind))
}

pub(super) fn is_id(value: &str, prefix: &str) -> bool {
    value
        .strip_prefix(prefix)
        .and_then(|rest| rest.strip_prefix('_'))
        .is_some_and(|body| body.len() == 20 && body.bytes().all(|b| b.is_ascii_alphanumeric()))
}

fn regex(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("a valid pattern"))
}

/// A strict schema's check: the first key it doesn't take is `validation/unknown-field`.
pub(super) fn reject_unknown_keys(
    body: &Map<String, Value>,
    path: &str,
    keys: &[&str],
) -> Outcome<()> {
    match body.keys().find(|key| !keys.contains(&key.as_str())) {
        Some(unknown) => Err(unknown_field(path, unknown)),
        None => Ok(()),
    }
}

fn check_object<'a>(value: Option<&'a Value>, path: &str) -> Outcome<&'a Map<String, Value>> {
    value
        .and_then(Value::as_object)
        .ok_or_else(|| validation(IssueCode::InvalidType, path, value))
}

fn check_enum(value: Option<&Value>, path: &str, values: &[&str]) -> Outcome<()> {
    match value.and_then(Value::as_str) {
        Some(text) if values.contains(&text) => Ok(()),
        _ => Err(validation(IssueCode::InvalidValue, path, value)),
    }
}

/// A body's `nativeApps`: a boolean; `None` when left out.
fn check_native_apps(sent: Option<&Value>) -> Outcome<Option<bool>> {
    match sent {
        None => Ok(None),
        Some(Value::Bool(value)) => Ok(Some(*value)),
        Some(_) => Err(validation(IssueCode::InvalidType, "nativeApps", sent)),
    }
}

/// A body's `humanCheck`: one of [`HUMAN_CHECK_MODES`]; `None` when left out.
fn check_human_check(sent: Option<&Value>) -> Outcome<Option<Value>> {
    match sent {
        None => Ok(None),
        Some(value) => {
            check_enum(sent, "humanCheck", &HUMAN_CHECK_MODES)?;
            Ok(Some(value.clone()))
        }
    }
}

/// A string the schema trims, of `min` to `max` characters.
fn check_string(value: Option<&Value>, path: &str, min: usize, max: usize) -> Outcome<String> {
    let Some(text) = value.and_then(Value::as_str) else {
        return Err(validation(IssueCode::InvalidType, path, value));
    };
    let trimmed = text.trim();
    let sent = Value::from(trimmed);
    if utf16_len(trimmed) < min {
        return Err(validation(IssueCode::TooSmall, path, Some(&sent)));
    }
    if utf16_len(trimmed) > max {
        return Err(validation(IssueCode::TooBig, path, Some(&sent)));
    }
    Ok(trimmed.to_owned())
}

/// An integer field of `min` to `max`.
fn check_integer(value: Option<&Value>, path: &str, min: f64, max: f64) -> Outcome<()> {
    if !is_integer(value) {
        return Err(validation(IssueCode::InvalidType, path, value));
    }
    let number = value.and_then(Value::as_f64).unwrap_or_default();
    if number < min {
        return Err(validation(IssueCode::TooSmall, path, value));
    }
    if number > max {
        return Err(validation(IssueCode::TooBig, path, value));
    }
    Ok(())
}

/// A site's origins: up to 20, each trimmed and lowercased, a scheme and host with no path.
fn check_site_origins(origins: Option<&Value>) -> Outcome<Vec<String>> {
    static ORIGIN: OnceLock<Regex> = OnceLock::new();
    let Some(list) = origins.and_then(Value::as_array) else {
        return Err(validation(IssueCode::InvalidType, "origins", origins));
    };
    let mut checked = Vec::with_capacity(list.len());
    for (index, origin) in list.iter().enumerate() {
        let path = format!("origins.{index}");
        let Some(text) = origin.as_str() else {
            return Err(validation(IssueCode::InvalidType, &path, Some(origin)));
        };
        let normalized = text.trim().to_lowercase();
        let sent = Value::from(normalized.as_str());
        if utf16_len(&normalized) > SITE_ORIGIN_MAX_LENGTH {
            return Err(validation(IssueCode::TooBig, &path, Some(&sent)));
        }
        if !regex(
            &ORIGIN,
            r"^(?:https?://(?:[a-z0-9.-]+(?::\d{1,5})?|(?:localhost|127\.0\.0\.1):\*)|(?:capacitor|ionic|tauri)://[a-z0-9.-]+)$",
        )
        .is_match(&normalized)
        {
            return Err(validation(IssueCode::InvalidFormat, &path, Some(&sent)));
        }
        checked.push(normalized);
    }
    if checked.len() > SITE_ORIGINS_MAX {
        return Err(validation(IssueCode::TooBig, "origins", origins));
    }
    Ok(checked)
}

/// An http or https URL of up to 2,048 characters, or `null`.
fn check_http_url(url: &Value, path: &str) -> Outcome<Value> {
    if url.is_null() {
        return Ok(Value::Null);
    }
    let Some(text) = url.as_str() else {
        return Err(validation(IssueCode::InvalidType, path, Some(url)));
    };
    let trimmed = text.trim();
    let sent = Value::from(trimmed);
    if utf16_len(trimmed) > HTTP_URL_MAX_LENGTH {
        return Err(validation(IssueCode::TooBig, path, Some(&sent)));
    }
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err(validation(IssueCode::InvalidFormat, path, Some(&sent)));
    }
    Ok(sent)
}

/// A thread title of up to 300 characters, or `null`.
fn check_thread_title(title: &Value, path: &str) -> Outcome<Value> {
    if title.is_null() {
        return Ok(Value::Null);
    }
    check_string(Some(title), path, 0, THREAD_TITLE_MAX_LENGTH).map(Value::from)
}

/// Comments settings to change, as COMMENT_SETTINGS_UPDATE_SCHEMA reads them: every key
/// optional, `signIn` a whole object of its own. `None` when left out.
fn check_comment_settings(
    value: Option<&Value>,
    path: &str,
) -> Outcome<Option<Map<String, Value>>> {
    let Some(value) = value else {
        return Ok(None);
    };
    let settings = check_object(Some(value), path)?.clone();
    reject_unknown_keys(&settings, path, &COMMENT_SETTING_KEYS)?;
    let at = |key: &str| format!("{path}.{key}");
    for key in COMMENT_SETTING_BOOLEANS {
        if let Some(flag) = settings.get(key).filter(|flag| !flag.is_boolean()) {
            return Err(validation(IssueCode::InvalidType, &at(key), Some(flag)));
        }
    }
    if let Some(sign_in) = settings.get("signIn") {
        let sign_in_path = at("signIn");
        let sign_in = check_object(Some(sign_in), &sign_in_path)?;
        reject_unknown_keys(sign_in, &sign_in_path, &["sso", "email"])?;
        for key in ["sso", "email"] {
            if !sign_in.get(key).is_some_and(Value::is_boolean) {
                return Err(validation(
                    IssueCode::InvalidType,
                    &format!("{sign_in_path}.{key}"),
                    sign_in.get(key),
                ));
            }
        }
    }
    if let Some(premoderation) = settings.get("premoderation") {
        check_enum(
            Some(premoderation),
            &at("premoderation"),
            &COMMENT_PREMODERATIONS,
        )?;
    }
    if let Some(count) = settings.get("newCommenterComments") {
        check_integer(Some(count), &at("newCommenterComments"), 1.0, 50.0)?;
    }
    if let Some(sort) = settings.get("sort") {
        check_enum(Some(sort), &at("sort"), &COMMENT_SORTS)?;
    }
    if let Some(days) = settings
        .get("closeAfterDays")
        .filter(|days| !days.is_null())
    {
        check_integer(Some(days), &at("closeAfterDays"), 1.0, 3650.0)?;
    }
    Ok(Some(settings))
}

/// Theme values to change, as SITE_THEME_UPDATE_SCHEMA reads them: every key optional. `None`
/// when left out.
fn check_site_theme(value: Option<&Value>, path: &str) -> Outcome<Option<Map<String, Value>>> {
    static COLOR: OnceLock<Regex> = OnceLock::new();
    let Some(value) = value else {
        return Ok(None);
    };
    let mut theme = check_object(Some(value), path)?.clone();
    reject_unknown_keys(&theme, path, &SITE_THEME_KEYS)?;
    let at = |key: &str| format!("{path}.{key}");
    if let Some(scheme) = theme.get("colorScheme") {
        check_enum(Some(scheme), &at("colorScheme"), &["auto", "light", "dark"])?;
    }
    for key in SITE_THEME_COLORS {
        let color_path = at(key);
        let color = match theme.get(key) {
            None | Some(Value::Null) => continue,
            Some(Value::String(color)) => color.trim().to_owned(),
            other => return Err(validation(IssueCode::InvalidType, &color_path, other)),
        };
        if !regex(&COLOR, r"^#[0-9a-fA-F]{6}$").is_match(&color) {
            let sent = Value::from(color);
            return Err(validation(
                IssueCode::InvalidFormat,
                &color_path,
                Some(&sent),
            ));
        }
        theme.insert(key.to_owned(), color.into());
    }
    if let Some(radius) = theme.get("radius").filter(|radius| !radius.is_null()) {
        check_integer(Some(radius), &at("radius"), 0.0, 24.0)?;
    }
    if let Some(font) = theme.get("fontFamily").filter(|font| !font.is_null()) {
        // The API also refuses a family missing from Google Fonts; the mock takes any name.
        let font = check_string(Some(font), &at("fontFamily"), 1, 100)?;
        theme.insert("fontFamily".into(), font.into());
    }
    Ok(Some(theme))
}

/// A source ID: a string of 1 to 256 characters.
fn check_source_id(value: Option<&Value>, path: &str) -> Outcome<String> {
    let Some(text) = value.and_then(Value::as_str) else {
        return Err(validation(IssueCode::InvalidType, path, value));
    };
    if text.is_empty() {
        return Err(validation(IssueCode::TooSmall, path, value));
    }
    if utf16_len(text) > IMPORT_ID_MAX_LENGTH {
        return Err(validation(IssueCode::TooBig, path, value));
    }
    Ok(text.to_owned())
}

/// An import line as COMMENT_IMPORT_LINE_SCHEMA reads it.
struct ImportLine {
    id: String,
    parent_id: Option<String>,
    key: String,
    url: Value,
    title: Value,
    /// `None` for an author with only an email.
    author_id: Option<String>,
    name: String,
    email: Value,
    body: String,
    created_at: i64,
    status: String,
}

/// An import's lines, as COMMENT_IMPORT_BODY_SCHEMA reads them: 1 to 1,000. A line with no text
/// is a deleted placeholder, whatever its status.
fn check_import_lines(value: Option<&Value>, now: i64) -> Outcome<Vec<ImportLine>> {
    static EMAIL: OnceLock<Regex> = OnceLock::new();
    let Some(lines) = value.and_then(Value::as_array) else {
        return Err(validation(IssueCode::InvalidType, "comments", value));
    };
    if lines.is_empty() {
        return Err(validation(IssueCode::TooSmall, "comments", value));
    }
    if lines.len() > COMMENT_IMPORT_MAX_LINES {
        return Err(validation(IssueCode::TooBig, "comments", value));
    }
    let mut checked = Vec::with_capacity(lines.len());
    for (index, value) in lines.iter().enumerate() {
        let path = format!("comments.{index}");
        let at = |key: &str| format!("{path}.{key}");
        let line = check_object(Some(value), &path)?;
        reject_unknown_keys(
            line,
            &path,
            &[
                "id",
                "parentId",
                "thread",
                "author",
                "body",
                "attachments",
                "createdAt",
                "status",
            ],
        )?;
        let id = check_source_id(line.get("id"), &at("id"))?;
        // The mock fetches and moderates no attachments, so it only checks them.
        if let Some(attachments) = line.get("attachments") {
            let attachments_path = at("attachments");
            let Some(list) = attachments.as_array() else {
                return Err(validation(
                    IssueCode::InvalidType,
                    &attachments_path,
                    Some(attachments),
                ));
            };
            if list.len() > COMMENT_ATTACHMENTS_MAX {
                return Err(validation(
                    IssueCode::TooBig,
                    &attachments_path,
                    Some(attachments),
                ));
            }
            for (at_index, attachment) in list.iter().enumerate() {
                let entry_path = format!("{attachments_path}.{at_index}");
                let entry = check_object(Some(attachment), &entry_path)?;
                reject_unknown_keys(entry, &entry_path, &["url"])?;
                let url_path = format!("{entry_path}.url");
                match entry.get("url") {
                    None | Some(Value::Null) => {
                        return Err(validation(
                            IssueCode::InvalidType,
                            &url_path,
                            entry.get("url"),
                        ));
                    }
                    Some(url) => {
                        check_http_url(url, &url_path)?;
                    }
                }
            }
        }
        let parent_id = match line.get("parentId") {
            None | Some(Value::Null) => None,
            sent => Some(check_source_id(sent, &at("parentId"))?),
        };
        let thread_path = at("thread");
        let thread = check_object(line.get("thread"), &thread_path)?;
        reject_unknown_keys(thread, &thread_path, &["key", "url", "title"])?;
        let key = check_string(
            thread.get("key"),
            &format!("{thread_path}.key"),
            1,
            THREAD_KEY_MAX_LENGTH,
        )?;
        let url = match thread.get("url") {
            None => Value::Null,
            Some(url) => check_http_url(url, &format!("{thread_path}.url"))?,
        };
        let title = match thread.get("title") {
            None => Value::Null,
            Some(title) => check_thread_title(title, &format!("{thread_path}.title"))?,
        };
        let author_path = at("author");
        let author = check_object(line.get("author"), &author_path)?;
        reject_unknown_keys(author, &author_path, &["id", "name", "email"])?;
        let author_id = match author.get("id") {
            None | Some(Value::Null) => None,
            id => Some(check_source_id(id, &format!("{author_path}.id"))?),
        };
        let name = check_string(
            author.get("name"),
            &format!("{author_path}.name"),
            0,
            COMMENTER_NAME_MAX_LENGTH,
        )?;
        let email = match author.get("email") {
            None | Some(Value::Null) => Value::Null,
            sent => {
                let email_path = format!("{author_path}.email");
                let email =
                    check_string(sent, &email_path, 0, COMMENTER_EMAIL_MAX_LENGTH)?.to_lowercase();
                if !regex(&EMAIL, r"^[^\s@]+@[^\s@]+\.[^\s@]+$").is_match(&email) {
                    let sent = Value::from(email);
                    return Err(validation(
                        IssueCode::InvalidFormat,
                        &email_path,
                        Some(&sent),
                    ));
                }
                email.into()
            }
        };
        // A guest known only by their email address belongs to whoever signs in with it.
        if author_id.is_none() && email.is_null() {
            return Err(validation(
                IssueCode::InvalidValue,
                &format!("{author_path}.id"),
                author.get("id"),
            ));
        }
        let Some(body) = line.get("body").and_then(Value::as_str) else {
            return Err(validation(
                IssueCode::InvalidType,
                &at("body"),
                line.get("body"),
            ));
        };
        if utf16_len(body) > COMMENT_BODY_MAX_LENGTH {
            return Err(validation(IssueCode::TooBig, &at("body"), line.get("body")));
        }
        if !is_integer(line.get("createdAt")) {
            return Err(validation(
                IssueCode::InvalidType,
                &at("createdAt"),
                line.get("createdAt"),
            ));
        }
        let created_at = line["createdAt"].as_f64().unwrap_or_default() as i64;
        if created_at < COMMENT_IMPORT_EARLIEST_CREATED_AT {
            return Err(validation(
                IssueCode::TooSmall,
                &at("createdAt"),
                line.get("createdAt"),
            ));
        }
        if created_at > now + COMMENT_IMPORT_CLOCK_SKEW_MS {
            return Err(validation(
                IssueCode::InvalidValue,
                &at("createdAt"),
                line.get("createdAt"),
            ));
        }
        let status = line.get("status").cloned().unwrap_or("published".into());
        check_enum(
            Some(&status),
            &at("status"),
            &["published", "removed", "deleted"],
        )?;
        checked.push(ImportLine {
            id,
            parent_id,
            key,
            url,
            title,
            author_id,
            name,
            email,
            body: body.to_owned(),
            created_at,
            status: if body
                .trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
                .is_empty()
            {
                "deleted".to_owned()
            } else {
                status.as_str().unwrap_or_default().to_owned()
            },
        });
    }
    Ok(checked)
}

/// Corrects a comment imported before from its line again, like importedCommentChange, and says
/// whether it changed: an import takes a comment down or deletes it but never brings one back,
/// and a deleted comment stays as it is.
fn update_imported_comment(comment: &mut Value, line: &ImportLine, now: u64) -> bool {
    let current = comment["status"].as_str().unwrap_or_default().to_owned();
    if current == "deleted" {
        return false;
    }
    let status = match line.status.as_str() {
        "deleted" | "removed" => line.status.clone(),
        _ => current.clone(),
    };
    let body = if status == "deleted" {
        ""
    } else {
        line.body.as_str()
    };
    if status == current && comment["body"] == body {
        return false;
    }
    match status.as_str() {
        "removed" if comment["removedBy"].is_null() => comment["removedBy"] = "moderator".into(),
        "deleted" => comment["removedBy"] = Value::Null,
        _ => {}
    }
    comment["status"] = status.into();
    comment["body"] = body.into();
    comment["updatedAt"] = now.into();
    true
}

impl Backend {
    /// The project's site `site_id`, else `site/not-found`.
    pub(super) fn site(&self, site_id: &str) -> Outcome<&Value> {
        Ok(&self.comments.sites[self.site_index(site_id)?])
    }
    pub(super) fn site_index(&self, site_id: &str) -> Outcome<usize> {
        let project = self.options.project_id.as_str();
        self.comments
            .sites
            .iter()
            .position(|site| site["id"] == site_id && site["projectId"] == project)
            .ok_or_else(|| fail(ErrorCode::SiteNotFound, "Site not found"))
    }
    fn thread_index(&self, thread_id: &str) -> Outcome<usize> {
        self.comments
            .threads
            .iter()
            .position(|thread| thread["id"] == thread_id)
            .ok_or_else(|| fail(ErrorCode::CommentThreadNotFound, "Comment thread not found"))
    }
    fn comment_index(&self, comment_id: &str) -> Outcome<usize> {
        self.comments
            .comments
            .iter()
            .position(|comment| comment["id"] == comment_id)
            .ok_or_else(|| fail(ErrorCode::CommentNotFound, "Comment not found"))
    }

    /// A page size from a list query that takes only `cursor`, `pageSize` and `filters`.
    pub(super) fn cursor_page_size(
        q: &HashMap<String, String>,
        filters: &[&str],
    ) -> Outcome<usize> {
        if let Some(unknown) = q
            .keys()
            .filter(|key| {
                key.as_str() != "cursor"
                    && key.as_str() != "pageSize"
                    && !filters.contains(&key.as_str())
            })
            .min()
        {
            return Err(unknown_field("", unknown));
        }
        bounded(q.get("pageSize"), 50, 1, 100, "pageSize")
    }

    /// A page of `items`, newest first (`createdAt`, then `id`), with each item as `view` shows
    /// it.
    pub(super) fn newest_first_page(
        &self,
        items: Vec<&Value>,
        q: &HashMap<String, String>,
        scope: &str,
        size: usize,
        view: impl Fn(&Self, &Value) -> Value,
    ) -> Outcome<Value> {
        let ordering = [("createdAt".to_owned(), false), ("id".to_owned(), false)];
        let mut page = keyset_page(items, &ordering, q.get("cursor"), scope, size)?;
        for item in page["items"].as_array_mut().into_iter().flatten() {
            *item = view(self, item);
        }
        Ok(page)
    }

    /// `GET /projects/:projectId/sites`: newest first.
    pub(super) fn list_sites(&self, q: &HashMap<String, String>) -> Outcome<Value> {
        let size = Self::cursor_page_size(q, &[])?;
        let project = self.options.project_id.as_str();
        let sites = self
            .comments
            .sites
            .iter()
            .filter(|site| site["projectId"] == project)
            .collect();
        let scope = format!("sites:{project}");
        self.newest_first_page(sites, q, &scope, size, |_, site| site.clone())
    }

    /// A body's `defaultFolderId`: one of the project's folders (`folder/not-found` otherwise),
    /// or `null` for the project's root; `None` when left out.
    fn check_site_folder_id(&self, sent: Option<&Value>) -> Outcome<Option<Value>> {
        match sent {
            None => Ok(None),
            Some(Value::Null) => Ok(Some(Value::Null)),
            Some(Value::String(id)) if is_id(id, "fldr") => {
                self.folder(id)?;
                Ok(Some(id.as_str().into()))
            }
            Some(Value::String(_)) => Err(validation(
                IssueCode::InvalidFormat,
                "defaultFolderId",
                sent,
            )),
            Some(_) => Err(validation(IssueCode::InvalidType, "defaultFolderId", sent)),
        }
    }

    /// `POST /projects/:projectId/sites`: the 51st site is `site/limit-reached`.
    pub(super) fn create_site(&mut self, body: Map<String, Value>, now: u64) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &SITE_CREATE_KEYS)?;
        let name = super::check_sane_name("name", body.get("name"))?.to_owned();
        let origins = check_site_origins(body.get("origins"))?;
        let default_folder_id = self
            .check_site_folder_id(body.get("defaultFolderId"))?
            .unwrap_or(Value::Null);
        let human_check =
            check_human_check(body.get("humanCheck"))?.unwrap_or_else(|| "invisible".into());
        let native_apps = check_native_apps(body.get("nativeApps"))?.unwrap_or(false);
        let settings = check_comment_settings(body.get("comments"), "comments")?;
        let theme = check_site_theme(body.get("theme"), "theme")?;
        let project = self.options.project_id.clone();
        let count = self
            .comments
            .sites
            .iter()
            .filter(|site| site["projectId"] == project.as_str())
            .count();
        if count >= SITES_MAX_PER_PROJECT {
            return Err(fail(
                ErrorCode::SiteLimitReached,
                "This project has the most sites it can have",
            ));
        }
        let site = json!({
            "id": self.create_id("site"),
            "projectId": project,
            "name": name,
            "origins": origins,
            "defaultFolderId": default_folder_id,
            "humanCheck": human_check,
            "nativeApps": native_apps,
            "comments": resolve_comment_settings(settings.as_ref(), &default_comment_settings()),
            "theme": resolve_site_theme(theme.as_ref(), &default_site_theme()),
            // The mock makes no avatar or attachment uploader: its commenters never have pictures or attachments.
            "avatarUploaderId": null,
            "attachmentUploaderId": null,
            "createdAt": now,
            "updatedAt": now,
            "revision": 1,
        });
        self.comments.sites.push(site.clone());
        Ok(site)
    }

    /// `/sites/:siteId` and the routes under it.
    pub(super) fn site_route(
        &mut self,
        method: &str,
        site_id: &str,
        suffix: &str,
        body: Map<String, Value>,
        q: &HashMap<String, String>,
        now: u64,
    ) -> Outcome<Value> {
        match (method, suffix) {
            ("GET", "") => Ok(self.comments.sites[self.site_index(site_id)?].clone()),
            ("PATCH", "") => self.update_site(site_id, body, now),
            ("DELETE", "") => {
                let index = self.site_index(site_id)?;
                self.comments.sites.remove(index);
                // Like the API, the site's uploaders go with it.
                self.delete_site_uploaders(site_id);
                let comments = &mut self.comments;
                for records in [
                    &mut comments.threads,
                    &mut comments.comments,
                    &mut comments.commenters,
                ] {
                    records.retain(|record| record["siteId"] != site_id);
                }
                Ok(json!({}))
            }
            ("POST", "picker-tokens") => self.create_picker_token(site_id, body, now),
            ("POST", "comment-imports") => self.import_comments(site_id, body),
            ("GET", "comment-threads") => self.list_comment_threads(site_id, q),
            ("GET", "comments") => self.list_comments(site_id, q),
            _ => Err(unknown_route()),
        }
    }

    /// `PATCH /sites/:siteId`: a `revision` other than the site's is `site/changed`; `comments`
    /// and `theme` change only the values they hold, `signIn` included.
    fn update_site(&mut self, site_id: &str, body: Map<String, Value>, now: u64) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &SITE_UPDATE_KEYS)?;
        let name = match body.get("name") {
            None => None,
            sent => Some(super::check_sane_name("name", sent)?.to_owned()),
        };
        let origins = match body.get("origins") {
            None => None,
            sent => Some(check_site_origins(sent)?),
        };
        let default_folder_id = self.check_site_folder_id(body.get("defaultFolderId"))?;
        let human_check = check_human_check(body.get("humanCheck"))?;
        let native_apps = check_native_apps(body.get("nativeApps"))?;
        let settings = check_comment_settings(body.get("comments"), "comments")?;
        let theme = check_site_theme(body.get("theme"), "theme")?;
        let revision = body.get("revision");
        if revision.is_some() && !is_integer(revision) {
            return Err(validation(IssueCode::InvalidType, "revision", revision));
        }
        let index = self.site_index(site_id)?;
        let site = &mut self.comments.sites[index];
        if revision.is_some_and(|revision| revision.as_f64() != site["revision"].as_f64()) {
            return Err(fail(
                ErrorCode::SiteChanged,
                "The site changed after you read it",
            ));
        }
        if let Some(name) = name {
            site["name"] = name.into();
        }
        if let Some(origins) = origins {
            site["origins"] = origins.into();
        }
        if let Some(default_folder_id) = default_folder_id {
            site["defaultFolderId"] = default_folder_id;
        }
        if let Some(human_check) = human_check {
            site["humanCheck"] = human_check;
        }
        if let Some(native_apps) = native_apps {
            site["nativeApps"] = native_apps.into();
        }
        site["comments"] = resolve_comment_settings(settings.as_ref(), &site["comments"]);
        site["theme"] = resolve_site_theme(theme.as_ref(), &site["theme"]);
        site["updatedAt"] = now.into();
        site["revision"] = (site["revision"].as_u64().unwrap_or_default() + 1).into();
        Ok(site.clone())
    }

    /// `POST /sites/:siteId/picker-tokens`: a read-only token for the site's media picker, for
    /// `expiresInSeconds` (1 to 3,600, ten minutes by default), in one of the project's folders
    /// when `folderId` is sent and for the MIME patterns `accept` lists.
    fn create_picker_token(
        &mut self,
        site_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &["expiresInSeconds", "folderId", "accept"])?;
        let lifetime = body.get("expiresInSeconds");
        let seconds = match lifetime {
            None => PICKER_TOKEN_DEFAULT_TTL_SECONDS,
            Some(_) if !is_integer(lifetime) => {
                return Err(validation(
                    IssueCode::InvalidType,
                    "expiresInSeconds",
                    lifetime,
                ))
            }
            Some(value) => {
                let seconds = value.as_f64().unwrap_or_default();
                if seconds < 1.0 {
                    return Err(validation(
                        IssueCode::TooSmall,
                        "expiresInSeconds",
                        lifetime,
                    ));
                }
                if seconds > PICKER_TOKEN_MAX_TTL_SECONDS as f64 {
                    return Err(validation(IssueCode::TooBig, "expiresInSeconds", lifetime));
                }
                seconds as u64
            }
        };
        let folder_id = body.get("folderId");
        match folder_id {
            None => {}
            Some(Value::String(id)) if is_id(id, "fldr") => {}
            Some(Value::String(_)) => {
                return Err(validation(IssueCode::InvalidFormat, "folderId", folder_id))
            }
            Some(_) => return Err(validation(IssueCode::InvalidType, "folderId", folder_id)),
        }
        let accept = body.get("accept");
        match accept {
            None => {}
            Some(Value::String(text)) if text.chars().count() > PICKER_ACCEPT_MAX_LENGTH => {
                return Err(validation(IssueCode::TooBig, "accept", accept))
            }
            Some(Value::String(text)) if !is_picker_accept(text) => {
                return Err(validation(IssueCode::InvalidFormat, "accept", accept))
            }
            Some(Value::String(_)) => {}
            Some(_) => return Err(validation(IssueCode::InvalidType, "accept", accept)),
        }
        self.site_index(site_id)?;
        if let Some(Value::String(id)) = folder_id {
            self.folder(id)?;
        }
        let id = self.create_id("clpt");
        let random = id.split_once('_').map_or(id.as_str(), |(_, rest)| rest);
        Ok(json!({
            "token": format!("clpt_mock.{random}"),
            "expiresAt": now + seconds * 1000,
        }))
    }

    fn imported_comment(&self, site_id: &str, import_id: &str) -> Option<usize> {
        self.comments
            .comments
            .iter()
            .position(|comment| comment["siteId"] == site_id && comment["importId"] == import_id)
    }

    /// `POST /sites/:siteId/comment-imports`, line by line in order, like CommentServerApi.ts: a
    /// line imported before is skipped, or with `update` corrected (importedCommentChange); a line
    /// with no text is a deleted placeholder; otherwise its thread is found by key (or created),
    /// and a reply whose parent isn't imported in that thread fails with
    /// `comment/parent-not-found`.
    /// Each source author is a reader of the site for their ID, as if they had signed in with
    /// it, and so an author.
    fn import_comments(&mut self, site_id: &str, body: Map<String, Value>) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &["comments", "classify", "update"])?;
        let lines = check_import_lines(body.get("comments"), self.now() as i64)?;
        for flag in ["classify", "update"] {
            if let Some(value) = body.get(flag).filter(|value| !value.is_boolean()) {
                return Err(validation(IssueCode::InvalidType, flag, Some(value)));
            }
        }
        self.site_index(site_id)?;
        let update = body.get("update") == Some(&Value::Bool(true));
        let (mut imported, mut updated, mut skipped, mut failed) = (0, 0, 0, Vec::new());
        let mut seen = std::collections::HashSet::new();
        for line in lines {
            let first = seen.insert(line.id.clone());
            if let Some(index) = self.imported_comment(site_id, &line.id) {
                let now = self.now();
                if update
                    && first
                    && update_imported_comment(&mut self.comments.comments[index], &line, now)
                {
                    updated += 1;
                } else {
                    skipped += 1;
                }
                continue;
            }
            let thread = self.import_thread(site_id, &line);
            let thread_id = self.comments.threads[thread]["id"].clone();
            let parent = match &line.parent_id {
                None => None,
                Some(parent_id) => {
                    match self
                        .imported_comment(site_id, parent_id)
                        .map(|index| &self.comments.comments[index])
                        .filter(|parent| parent["threadId"] == thread_id)
                    {
                        Some(parent) => Some(parent.clone()),
                        None => {
                            failed.push(json!({
                                "id": line.id,
                                "code": ErrorCode::CommentParentNotFound.as_str(),
                            }));
                            continue;
                        }
                    }
                }
            };
            let commenter_id = self.import_commenter(site_id, &line);
            let deleted = line.status == "deleted";
            let comment = json!({
                "id": self.create_id("cmt"),
                "siteId": site_id,
                "threadId": thread_id,
                "parentId": parent.as_ref().map_or(Value::Null, |parent| parent["id"].clone()),
                "depth": parent
                    .as_ref()
                    .map_or(0, |parent| parent["depth"].as_u64().unwrap_or_default() + 1),
                "commenterId": commenter_id,
                "body": if deleted { "" } else { line.body.as_str() },
                "status": line.status,
                "removedBy": if line.status == "removed" { "moderator".into() } else { Value::Null },
                "featured": false,
                "likes": 0,
                "source": "imported",
                "importId": line.id,
                "createdAt": line.created_at,
                "editedAt": null,
                "updatedAt": self.now(),
            });
            if is_visible(&comment["status"]) {
                let stored = &mut self.comments.threads[thread];
                let last = stored["lastCommentAt"].as_i64().unwrap_or_default();
                stored["lastCommentAt"] = last.max(line.created_at).into();
            }
            self.comments.comments.push(comment);
            imported += 1;
        }
        Ok(
            json!({ "imported": imported, "updated": updated, "skipped": skipped, "failed": failed }),
        )
    }

    /// The position of the site's thread for the line's key, created at the line's `createdAt`
    /// on first use; the line's URL and title, when it has them, replace the thread's.
    fn import_thread(&mut self, site_id: &str, line: &ImportLine) -> usize {
        let found =
            self.comments.threads.iter().position(|thread| {
                thread["siteId"] == site_id && thread["key"] == line.key.as_str()
            });
        let index = match found {
            Some(index) => index,
            None => {
                let thread = json!({
                    "id": self.create_id("cthr"),
                    "projectId": self.options.project_id,
                    "siteId": site_id,
                    "key": line.key,
                    "url": null,
                    "title": null,
                    "status": "open",
                    "premoderation": null,
                    "createdAt": line.created_at,
                    "lastCommentAt": null,
                    "revision": 1,
                });
                self.comments.threads.push(thread);
                self.comments.threads.len() - 1
            }
        };
        let thread = &mut self.comments.threads[index];
        for (key, value) in [("url", &line.url), ("title", &line.title)] {
            if value.as_str().is_some_and(|text| !text.is_empty()) {
                thread[key] = value.clone();
            }
        }
        index
    }

    /// The ID of the site's reader for an imported author, by `sso:<author ID>`, or
    /// `email:<lowercase hex SHA-256 of the email>` for an author with no ID: created on
    /// first use, with an author record seen at the line's `createdAt`, else their name is
    /// replaced, their email when the line has one, and `lastSeenAt` rises.
    fn import_commenter(&mut self, site_id: &str, line: &ImportLine) -> Value {
        let subject = match &line.author_id {
            Some(id) => format!("sso:{id}"),
            None => {
                let digest = Sha256::digest(line.email.as_str().unwrap_or_default().as_bytes());
                let hex: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
                format!("email:{hex}")
            }
        };
        let name = if line.name.is_empty() {
            DEFAULT_COMMENTER_NAME
        } else {
            line.name.as_str()
        };
        if let Some(existing) = self.comments.commenters.iter_mut().find(|commenter| {
            commenter["siteId"] == site_id && commenter["subject"] == subject.as_str()
        }) {
            existing["name"] = name.into();
            if line.email.as_str().is_some_and(|email| !email.is_empty()) {
                existing["email"] = line.email.clone();
            }
            let last = existing["lastSeenAt"].as_i64().unwrap_or_default();
            existing["lastSeenAt"] = last.max(line.created_at).into();
            return existing["id"].clone();
        }
        let id = self.create_id("cmtr");
        self.comments.commenters.push(json!({
            "id": id,
            "siteId": site_id,
            "subject": subject,
            "name": name,
            "avatar": null,
            "email": line.email,
            "replyEmails": true,
            "createdAt": line.created_at,
            "lastSeenAt": line.created_at,
        }));
        self.touch_author(&id, u64::try_from(line.created_at).unwrap_or_default());
        id.into()
    }

    /// The thread as the API returns it, with its visible comments counted.
    fn thread_json(&self, thread: &Value) -> Value {
        let count = self
            .comments
            .comments
            .iter()
            .filter(|comment| comment["threadId"] == thread["id"] && is_visible(&comment["status"]))
            .count();
        let mut thread = thread.clone();
        thread["commentCount"] = count.into();
        thread
    }

    /// `GET /sites/:siteId/comment-threads`: newest first, by `status` and `key`.
    fn list_comment_threads(&self, site_id: &str, q: &HashMap<String, String>) -> Outcome<Value> {
        let size = Self::cursor_page_size(q, &["status", "key"])?;
        let status = q.get("status");
        if status.is_some_and(|status| !THREAD_STATUSES.contains(&status.as_str())) {
            return Err(query_validation(IssueCode::InvalidValue, "status", status));
        }
        let key = q.get("key").map(|key| key.trim().to_owned());
        if key.as_deref() == Some("") {
            return Err(query_validation(IssueCode::TooSmall, "key", key.as_ref()));
        }
        self.site_index(site_id)?;
        let threads = self
            .comments
            .threads
            .iter()
            .filter(|thread| {
                thread["siteId"] == site_id
                    && status.is_none_or(|status| thread["status"] == status.as_str())
                    && key.as_deref().is_none_or(|key| thread["key"] == key)
            })
            .collect();
        let scope = format!(
            "comment-threads:{site_id}:{}:{}",
            status.map(String::as_str).unwrap_or_default(),
            key.as_deref().unwrap_or_default()
        );
        self.newest_first_page(threads, q, &scope, size, Self::thread_json)
    }

    /// `/comment-threads/:threadId`.
    pub(super) fn thread_route(
        &mut self,
        method: &str,
        thread_id: &str,
        body: Map<String, Value>,
    ) -> Outcome<Value> {
        match method {
            "GET" => {
                let index = self.thread_index(thread_id)?;
                Ok(self.thread_json(&self.comments.threads[index]))
            }
            "PATCH" => self.update_comment_thread(thread_id, body),
            _ => Err(unknown_route()),
        }
    }

    /// `PATCH /comment-threads/:threadId`: each field given changes, and the revision moves on.
    fn update_comment_thread(
        &mut self,
        thread_id: &str,
        body: Map<String, Value>,
    ) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &["status", "premoderation", "title", "url"])?;
        if let Some(status) = body.get("status") {
            check_enum(Some(status), "status", &THREAD_STATUSES)?;
        }
        if let Some(premoderation) = body.get("premoderation").filter(|value| !value.is_null()) {
            check_enum(
                Some(premoderation),
                "premoderation",
                &COMMENT_PREMODERATIONS,
            )?;
        }
        let title = match body.get("title") {
            None => None,
            Some(title) => Some(check_thread_title(title, "title")?),
        };
        let url = match body.get("url") {
            None => None,
            Some(url) => Some(check_http_url(url, "url")?),
        };
        let index = self.thread_index(thread_id)?;
        let thread = &mut self.comments.threads[index];
        for key in ["status", "premoderation"] {
            if let Some(value) = body.get(key) {
                thread[key] = value.clone();
            }
        }
        if let Some(title) = title {
            thread["title"] = title;
        }
        if let Some(url) = url {
            thread["url"] = url;
        }
        thread["revision"] = (thread["revision"].as_u64().unwrap_or_default() + 1).into();
        let thread = thread.clone();
        Ok(self.thread_json(&thread))
    }

    /// The comment as the API returns it: its author from its commenter (blank once they are
    /// erased) and its visible direct replies counted.
    fn comment_json(&self, comment: &Value) -> Value {
        let commenter = self
            .comments
            .commenters
            .iter()
            .find(|commenter| commenter["id"] == comment["commenterId"]);
        let replies = self
            .comments
            .comments
            .iter()
            .filter(|reply| reply["parentId"] == comment["id"] && is_visible(&reply["status"]))
            .count();
        json!({
            "id": comment["id"],
            "siteId": comment["siteId"],
            "threadId": comment["threadId"],
            "parentId": comment["parentId"],
            "depth": comment["depth"],
            "author": {
                "id": comment["commenterId"],
                "name": commenter.map_or(Value::from(""), |commenter| commenter["name"].clone()),
                "avatarUrl": null,
            },
            "body": comment["body"],
            "attachments": [],
            "status": comment["status"],
            "removedBy": comment["removedBy"],
            "assetId": null,
            "featured": comment["featured"],
            "likes": comment["likes"],
            "replyCount": replies,
            "source": comment["source"],
            "createdAt": comment["createdAt"],
            "editedAt": comment["editedAt"],
        })
    }

    /// `GET /sites/:siteId/comments`: newest first, in any status, by thread, author or status.
    fn list_comments(&self, site_id: &str, q: &HashMap<String, String>) -> Outcome<Value> {
        let size = Self::cursor_page_size(q, &["threadId", "authorId", "status"])?;
        let thread_id = q.get("threadId");
        if thread_id.is_some_and(|id| !is_id(id, "cthr")) {
            return Err(query_validation(
                IssueCode::InvalidFormat,
                "threadId",
                thread_id,
            ));
        }
        let author_id = q.get("authorId");
        if author_id.is_some_and(|id| !is_id(id, "cmtr")) {
            return Err(query_validation(
                IssueCode::InvalidFormat,
                "authorId",
                author_id,
            ));
        }
        let status = q.get("status");
        if status.is_some_and(|status| !COMMENT_STATUSES.contains(&status.as_str())) {
            return Err(query_validation(IssueCode::InvalidValue, "status", status));
        }
        self.site_index(site_id)?;
        let matches = |field: &Value, wanted: Option<&String>| {
            wanted.is_none_or(|wanted| field == wanted.as_str())
        };
        let comments = self
            .comments
            .comments
            .iter()
            .filter(|comment| {
                comment["siteId"] == site_id
                    && matches(&comment["threadId"], thread_id)
                    && matches(&comment["commenterId"], author_id)
                    && matches(&comment["status"], status)
            })
            .collect();
        fn part(value: Option<&String>) -> &str {
            value.map_or("", String::as_str)
        }
        let scope = format!(
            "comments:{site_id}:{}:{}:{}",
            part(thread_id),
            part(author_id),
            part(status)
        );
        self.newest_first_page(comments, q, &scope, size, Self::comment_json)
    }

    /// `/comments/:commentId`.
    pub(super) fn comment_route(
        &mut self,
        method: &str,
        comment_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        match method {
            "GET" => {
                let index = self.comment_index(comment_id)?;
                Ok(self.comment_json(&self.comments.comments[index]))
            }
            "PATCH" => self.update_comment(comment_id, body, now),
            _ => Err(unknown_route()),
        }
    }

    /// `PATCH /comments/:commentId`: `featured` features it; `removed` takes it down as a
    /// moderator, and `published` restores only a comment a moderator took down.
    fn update_comment(
        &mut self,
        comment_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &["featured", "status"])?;
        let featured = body.get("featured");
        if featured.is_some_and(|featured| !featured.is_boolean()) {
            return Err(validation(IssueCode::InvalidType, "featured", featured));
        }
        let status = body.get("status");
        if status.is_some() {
            check_enum(status, "status", &["removed", "published"])?;
        }
        let index = self.comment_index(comment_id)?;
        let comment = &mut self.comments.comments[index];
        if let Some(featured) = featured {
            comment["featured"] = featured.clone();
        }
        match status.and_then(Value::as_str) {
            Some("removed") if comment["status"] != "deleted" => {
                comment["status"] = "removed".into();
                comment["removedBy"] = "moderator".into();
            }
            Some("published") if comment["removedBy"] == "moderator" => {
                comment["status"] = "published".into();
                comment["removedBy"] = Value::Null;
            }
            _ => {}
        }
        comment["updatedAt"] = now.into();
        let comment = comment.clone();
        Ok(self.comment_json(&comment))
    }

    /// The profile hosted Comments keeps for a reader, whose author ID is their reader ID, as
    /// the API returns it with their visible comments counted; `null` for an author only uploads
    /// name.
    pub(super) fn author_profile(&self, author_id: &str) -> Value {
        let Some(reader) = self
            .comments
            .commenters
            .iter()
            .find(|reader| reader["id"] == author_id)
        else {
            return Value::Null;
        };
        let published = self
            .comments
            .comments
            .iter()
            .filter(|comment| comment["commenterId"] == author_id && is_visible(&comment["status"]))
            .count();
        let external_id = reader["subject"]
            .as_str()
            .and_then(|subject| subject.strip_prefix("sso:"))
            .map_or(Value::Null, Value::from);
        json!({
            "siteId": reader["siteId"],
            "externalId": external_id,
            "name": reader["name"],
            // The mock imports and moderates no pictures.
            "avatar": null,
            "email": reader["email"],
            "replyEmails": reader["replyEmails"],
            "publishedComments": published,
            "createdAt": reader["createdAt"],
        })
    }

    /// Sets the reader `author_id`'s `replyEmails`; false when the author isn't a reader.
    pub(super) fn set_reply_emails(&mut self, author_id: &str, reply_emails: bool) -> bool {
        let Some(reader) = self
            .comments
            .commenters
            .iter_mut()
            .find(|reader| reader["id"] == author_id)
        else {
            return false;
        };
        reader["replyEmails"] = reply_emails.into();
        true
    }

    /// When the reader `author_id` of site `site_id` signed in or was imported, if they are one.
    pub(super) fn site_reader_created_at(
        &self,
        author_id: Option<&str>,
        site_id: &str,
    ) -> Option<u64> {
        let author_id = author_id?;
        self.comments
            .commenters
            .iter()
            .find(|reader| reader["id"] == author_id && reader["siteId"] == site_id)
            .and_then(|reader| reader["createdAt"].as_u64())
    }

    /// Erases the reader `author_id`, if they are one, as deleting their author does: their
    /// profile goes and their comments become deleted placeholders with no text.
    pub(super) fn erase_reader(&mut self, author_id: &str, now: u64) {
        let before = self.comments.commenters.len();
        self.comments
            .commenters
            .retain(|reader| reader["id"] != author_id);
        if self.comments.commenters.len() == before {
            return;
        }
        for comment in &mut self.comments.comments {
            if comment["commenterId"] != author_id || comment["status"] == "deleted" {
                continue;
            }
            comment["status"] = "deleted".into();
            comment["body"] = "".into();
            comment["removedBy"] = Value::Null;
            comment["updatedAt"] = now.into();
        }
    }

    /// `GET /projects/:projectId/authors/:authorId/export`: the author with their profile, and a
    /// reader's comments but deleted ones, oldest first. The mock records no likes.
    pub(super) fn export_author(&self, author_id: &str) -> Outcome<Value> {
        let author = self.author_json(&self.storage.authors[self.author_index(author_id)?]);
        let mut comments: Vec<&Value> = self
            .comments
            .comments
            .iter()
            .filter(|comment| comment["commenterId"] == author_id && comment["status"] != "deleted")
            .collect();
        comments.sort_by(|a, b| {
            let created = |comment: &Value| comment["createdAt"].as_i64().unwrap_or_default();
            created(a)
                .cmp(&created(b))
                .then_with(|| a["id"].as_str().cmp(&b["id"].as_str()))
        });
        let comments: Vec<Value> = comments
            .into_iter()
            .map(|comment| {
                let thread = self
                    .comments
                    .threads
                    .iter()
                    .find(|thread| thread["id"] == comment["threadId"]);
                json!({
                    "id": comment["id"],
                    "threadKey": thread.map_or(Value::from(""), |thread| thread["key"].clone()),
                    "threadUrl": thread.map_or(Value::Null, |thread| thread["url"].clone()),
                    "parentId": comment["parentId"],
                    "body": comment["body"],
                    "attachments": [],
                    "status": comment["status"],
                    "createdAt": comment["createdAt"],
                    "editedAt": comment["editedAt"],
                })
            })
            .collect();
        Ok(json!({ "author": author, "comments": comments, "likes": [] }))
    }
}
