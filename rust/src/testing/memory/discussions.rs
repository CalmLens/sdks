//! Platform settings, discussion threads, posts and author profiles in the in-memory API, as
//! the API keeps them (DiscussionModel.ts, AuthorModel.ts). Posts come only from imports: the mock
//! has no discussions widget. Counts (`postCount`, `replyCount`, `publishedPosts`) are counted when
//! read; a post counts when readers can see it (`published` or `limited`). Imports ignore
//! `classify`, keep each line's status and record no likes.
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

/// The most origins a project has (`SITE_ORIGINS_MAX`).
const SITE_ORIGINS_MAX: usize = 20;
/// The longest project origin, page URL, thread title and key, source ID, author name, email and
/// post body the API takes (Site.ts, Discussions.ts).
const SITE_ORIGIN_MAX_LENGTH: usize = 253;
const HTTP_URL_MAX_LENGTH: usize = 2048;
const THREAD_TITLE_MAX_LENGTH: usize = 300;
const THREAD_KEY_MAX_LENGTH: usize = 256;
const IMPORT_ID_MAX_LENGTH: usize = 256;
const AUTHOR_ID_MAX_LENGTH: usize = 256;
const AUTHOR_NAME_MAX_LENGTH: usize = 64;
const AUTHOR_EMAIL_MAX_LENGTH: usize = 320;
const POST_BODY_MAX_LENGTH: usize = 5_000;
/// The most pictures and videos one post may carry (`POST_ATTACHMENTS_MAX`).
const POST_ATTACHMENTS_MAX: usize = 4;
/// The most posts one import takes (`DISCUSSION_IMPORT_MAX_LINES`).
const DISCUSSION_IMPORT_MAX_LINES: usize = 1_000;
/// The earliest time an imported post may have, 1990 (`DISCUSSION_IMPORT_EARLIEST_CREATED_AT`).
const DISCUSSION_IMPORT_EARLIEST_CREATED_AT: i64 = 631_152_000_000;
/// How far ahead of the clock an imported post's time may be (`DISCUSSION_IMPORT_CLOCK_SKEW_MS`).
const DISCUSSION_IMPORT_CLOCK_SKEW_MS: i64 = 24 * 60 * 60 * 1000;
/// The name an imported author without one gets, as the API gives it.
const DEFAULT_AUTHOR_NAME: &str = "Reader";

/// How a project can check visitors are people (`humanCheck`).
pub(super) const HUMAN_CHECK_MODES: [&str; 3] = ["off", "invisible", "always"];
const DISCUSSION_SETTING_KEYS: [&str; 11] = [
    "enabled",
    "signIn",
    "premoderation",
    "newAuthorPosts",
    "sort",
    "reactions",
    "replyEmails",
    "avatarUploads",
    "attachments",
    "closeAfterDays",
    "branding",
];
const SITE_THEME_KEYS: [&str; 5] = ["colorScheme", "light", "dark", "radius", "fontFamily"];
/// A theme's palettes, one per colour scheme.
const SITE_THEME_SCHEMES: [&str; 2] = ["light", "dark"];
/// A palette's colours.
const SITE_THEME_COLORS: [&str; 2] = ["primary", "surface"];
const DISCUSSION_SETTING_BOOLEANS: [&str; 6] = [
    "enabled",
    "reactions",
    "replyEmails",
    "avatarUploads",
    "attachments",
    "branding",
];
const DISCUSSION_PREMODERATIONS: [&str; 3] = ["off", "new-authors", "all"];
const DISCUSSION_SORTS: [&str; 3] = ["newest", "oldest", "top"];
const POST_STATUSES: [&str; 5] = ["published", "limited", "pending", "removed", "deleted"];
const THREAD_STATUSES: [&str; 2] = ["open", "closed"];
const THREAD_VISIBILITIES: [&str; 2] = ["public", "private"];
const THREAD_NAMESPACE_MAX_LENGTH: usize = 64;
/// The most members a private thread takes.
const THREAD_MEMBERS_MAX: usize = 100;

/// The mock's discussion threads, posts and discussion profiles, oldest first. Threads
/// keep their stored fields (no `postCount`); posts keep `authorId`, `importId` and `updatedAt`;
/// profiles keep `authorId`, `subject` (`sso:<id>` or `email:<sha256>`), `name`, `email`,
/// `replyEmails`, `createdAt`, `lastSeenAt`.
#[derive(Default)]
pub(super) struct Discussions {
    threads: Vec<Value>,
    posts: Vec<Value>,
    profiles: Vec<Value>,
}

/// The settings a new project starts with (`DEFAULT_DISCUSSION_SETTINGS`).
pub(super) fn default_discussion_settings() -> Value {
    json!({
        "enabled": true,
        "signIn": { "sso": true, "email": true },
        "premoderation": "off",
        "newAuthorPosts": 3,
        "sort": "newest",
        "reactions": true,
        "replyEmails": true,
        "avatarUploads": true,
        "attachments": false,
        "closeAfterDays": null,
        "branding": true,
    })
}

/// The theme a new project starts with (`DEFAULT_SITE_THEME`).
pub(super) fn default_site_theme() -> Value {
    json!({
        "colorScheme": "auto",
        "light": { "primary": null, "surface": null },
        "dark": { "primary": null, "surface": null },
        "radius": null, "fontFamily": null,
    })
}

/// `theme` over `base` (`resolveSiteTheme`).
pub(super) fn resolve_site_theme(theme: Option<&Map<String, Value>>, base: &Value) -> Value {
    let mut resolved = base.clone();
    for (key, value) in theme.into_iter().flatten() {
        match (key.as_str(), value) {
            ("light" | "dark", Value::Object(members)) => {
                for (member, val) in members {
                    resolved[key][member] = val.clone();
                }
            }
            _ => resolved[key] = value.clone(),
        }
    }
    resolved
}

/// `settings` over `base` (`resolveDiscussionSettings`): `signIn` merges one level.
pub(super) fn resolve_discussion_settings(
    settings: Option<&Map<String, Value>>,
    base: &Value,
) -> Value {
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

/// Whether readers can see a post with this status, so it counts.
fn is_visible(status: &Value) -> bool {
    status == "published" || status == "limited"
}

pub(super) fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

pub(super) fn is_integer(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_f64)
        .is_some_and(|number| number.fract() == 0.0)
}

pub(super) fn is_id(value: &str, prefix: &str) -> bool {
    value
        .strip_prefix(prefix)
        .and_then(|rest| rest.strip_prefix('_'))
        .is_some_and(|body| body.len() == 20 && body.bytes().all(|b| b.is_ascii_alphanumeric()))
}

pub(super) fn regex(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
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

pub(super) fn check_object<'a>(
    value: Option<&'a Value>,
    path: &str,
) -> Outcome<&'a Map<String, Value>> {
    value
        .and_then(Value::as_object)
        .ok_or_else(|| validation(IssueCode::InvalidType, path, value))
}

pub(super) fn check_enum(value: Option<&Value>, path: &str, values: &[&str]) -> Outcome<()> {
    match value.and_then(Value::as_str) {
        Some(text) if values.contains(&text) => Ok(()),
        _ => Err(validation(IssueCode::InvalidValue, path, value)),
    }
}

/// A body's `nativeApps`: a boolean; `None` when left out.
pub(super) fn check_native_apps(sent: Option<&Value>, path: &str) -> Outcome<Option<bool>> {
    match sent {
        None => Ok(None),
        Some(Value::Bool(value)) => Ok(Some(*value)),
        Some(_) => Err(validation(IssueCode::InvalidType, path, sent)),
    }
}

/// A body's `humanCheck`: one of [`HUMAN_CHECK_MODES`]; `None` when left out.
pub(super) fn check_human_check(sent: Option<&Value>, path: &str) -> Outcome<Option<Value>> {
    match sent {
        None => Ok(None),
        Some(value) => {
            check_enum(sent, path, &HUMAN_CHECK_MODES)?;
            Ok(Some(value.clone()))
        }
    }
}

/// A string the schema trims, of `min` to `max` characters.
pub(super) fn check_string(
    value: Option<&Value>,
    path: &str,
    min: usize,
    max: usize,
) -> Outcome<String> {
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

/// An author ID, kept as given.
fn check_author_id(value: &Value, path: &str) -> Outcome<()> {
    let code = match value.as_str() {
        None => IssueCode::InvalidType,
        Some("") => IssueCode::TooSmall,
        Some(id) if utf16_len(id) > AUTHOR_ID_MAX_LENGTH => IssueCode::TooBig,
        Some(_) => return Ok(()),
    };
    Err(validation(code, path, Some(value)))
}

/// A private thread's members: up to 100 author IDs, each once, and at least `min`.
fn check_thread_members(members: &Value, min: usize) -> Outcome<()> {
    let refuse = |code| Err(validation(code, "members", Some(members)));
    let Some(list) = members.as_array() else {
        return refuse(IssueCode::InvalidType);
    };
    for (index, member) in list.iter().enumerate() {
        check_author_id(member, &format!("members.{index}"))?;
    }
    if list.len() < min {
        return refuse(IssueCode::TooSmall);
    }
    if list.len() > THREAD_MEMBERS_MAX {
        return refuse(IssueCode::TooBig);
    }
    if (1..list.len()).any(|index| list[..index].contains(&list[index])) {
        return refuse(IssueCode::InvalidValue);
    }
    Ok(())
}

/// An integer field of `min` to `max`.
pub(super) fn check_integer(value: Option<&Value>, path: &str, min: f64, max: f64) -> Outcome<()> {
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

/// A project's origins: up to 20, each trimmed and lowercased, a scheme and host with no path.
pub(super) fn check_site_origins(
    origins: Option<&Value>,
    field_path: &str,
) -> Outcome<Vec<String>> {
    static ORIGIN: OnceLock<Regex> = OnceLock::new();
    let Some(list) = origins.and_then(Value::as_array) else {
        return Err(validation(IssueCode::InvalidType, field_path, origins));
    };
    let mut checked = Vec::with_capacity(list.len());
    for (index, origin) in list.iter().enumerate() {
        let path = format!("{field_path}.{index}");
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
        return Err(validation(IssueCode::TooBig, field_path, origins));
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

/// Discussions settings to validate: every key optional, `signIn` checked recursively.
/// When `partial` is true (JSON Merge Patch), `null` resets any member back to its default.
pub(super) fn check_discussion_settings(
    value: Option<&Value>,
    path: &str,
    partial: bool,
) -> Outcome<Option<Map<String, Value>>> {
    let Some(value) = value else {
        return Ok(None);
    };
    let settings = check_object(Some(value), path)?.clone();
    reject_unknown_keys(&settings, path, &DISCUSSION_SETTING_KEYS)?;
    let at = |key: &str| format!("{path}.{key}");
    for key in DISCUSSION_SETTING_BOOLEANS {
        if let Some(flag) = settings
            .get(key)
            .filter(|flag| !(flag.is_boolean() || partial && flag.is_null()))
        {
            return Err(validation(IssueCode::InvalidType, &at(key), Some(flag)));
        }
    }
    if let Some(sign_in) = settings
        .get("signIn")
        .filter(|sign_in| !(partial && sign_in.is_null()))
    {
        let sign_in_path = at("signIn");
        let sign_in = check_object(Some(sign_in), &sign_in_path)?;
        reject_unknown_keys(sign_in, &sign_in_path, &["sso", "email"])?;
        for key in ["sso", "email"] {
            if let Some(flag) = sign_in
                .get(key)
                .filter(|flag| !(flag.is_boolean() || partial && flag.is_null()))
            {
                return Err(validation(
                    IssueCode::InvalidType,
                    &format!("{sign_in_path}.{key}"),
                    Some(flag),
                ));
            }
        }
    }
    if let Some(premoderation) = settings
        .get("premoderation")
        .filter(|value| !(partial && value.is_null()))
    {
        check_enum(
            Some(premoderation),
            &at("premoderation"),
            &DISCUSSION_PREMODERATIONS,
        )?;
    }
    if let Some(count) = settings
        .get("newAuthorPosts")
        .filter(|value| !(partial && value.is_null()))
    {
        check_integer(Some(count), &at("newAuthorPosts"), 1.0, 50.0)?;
    }
    if let Some(sort) = settings
        .get("sort")
        .filter(|value| !(partial && value.is_null()))
    {
        check_enum(Some(sort), &at("sort"), &DISCUSSION_SORTS)?;
    }
    if let Some(days) = settings
        .get("closeAfterDays")
        .filter(|days| !days.is_null())
    {
        check_integer(Some(days), &at("closeAfterDays"), 1.0, 3650.0)?;
    }
    Ok(Some(settings))
}

/// Theme values to validate: every key optional. When `partial` is true (JSON Merge Patch),
/// `null` resets any member back to its default.
pub(super) fn check_site_theme(
    value: Option<&Value>,
    path: &str,
    partial: bool,
) -> Outcome<Option<Map<String, Value>>> {
    static COLOR: OnceLock<Regex> = OnceLock::new();
    let Some(value) = value else {
        return Ok(None);
    };
    let mut theme = check_object(Some(value), path)?.clone();
    reject_unknown_keys(&theme, path, &SITE_THEME_KEYS)?;
    let at = |key: &str| format!("{path}.{key}");
    if let Some(scheme) = theme
        .get("colorScheme")
        .filter(|scheme| !(partial && scheme.is_null()))
    {
        check_enum(Some(scheme), &at("colorScheme"), &["auto", "light", "dark"])?;
    }
    for scheme in SITE_THEME_SCHEMES {
        let Some(palette) = theme
            .get(scheme)
            .filter(|palette| !(partial && palette.is_null()))
        else {
            continue;
        };
        let palette_path = at(scheme);
        let mut palette = check_object(Some(palette), &palette_path)?.clone();
        reject_unknown_keys(&palette, &palette_path, &SITE_THEME_COLORS)?;
        for key in SITE_THEME_COLORS {
            let color_path = format!("{palette_path}.{key}");
            let color = match palette.get(key) {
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
            palette.insert(key.to_owned(), color.into());
        }
        theme.insert(scheme.to_owned(), palette.into());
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

/// An import line as DISCUSSION_IMPORT_LINE_SCHEMA reads it.
struct ImportLine {
    id: String,
    parent_id: Option<String>,
    namespace: String,
    key: String,
    thread_status: Option<String>,
    url: Value,
    title: Value,
    /// `None` for an author with only an email.
    author_id: Option<String>,
    name: String,
    email: Value,
    body: String,
    post_title: Value,
    rating: Value,
    verified: bool,
    created_at: i64,
    status: String,
}

/// An import's lines, as DISCUSSION_IMPORT_BODY_SCHEMA reads them: 1 to 1,000. A line with no text
/// is a deleted placeholder, whatever its status.
fn check_import_lines(value: Option<&Value>, now: i64) -> Outcome<Vec<ImportLine>> {
    static EMAIL: OnceLock<Regex> = OnceLock::new();
    let Some(lines) = value.and_then(Value::as_array) else {
        return Err(validation(IssueCode::InvalidType, "posts", value));
    };
    if lines.is_empty() {
        return Err(validation(IssueCode::TooSmall, "posts", value));
    }
    if lines.len() > DISCUSSION_IMPORT_MAX_LINES {
        return Err(validation(IssueCode::TooBig, "posts", value));
    }
    let mut checked = Vec::with_capacity(lines.len());
    for (index, value) in lines.iter().enumerate() {
        let path = format!("posts.{index}");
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
                "title",
                "rating",
                "verified",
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
            if list.len() > POST_ATTACHMENTS_MAX {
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
        reject_unknown_keys(
            thread,
            &thread_path,
            &["key", "url", "title", "namespace", "status"],
        )?;
        let namespace = if thread.contains_key("namespace") {
            check_string(
                thread.get("namespace"),
                &format!("{thread_path}.namespace"),
                1,
                64,
            )?
        } else {
            "default".to_owned()
        };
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
        let thread_status = match thread.get("status") {
            None | Some(Value::Null) => None,
            Some(value) => {
                check_enum(
                    Some(value),
                    &format!("{thread_path}.status"),
                    &THREAD_STATUSES,
                )?;
                value.as_str().map(str::to_owned)
            }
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
            AUTHOR_NAME_MAX_LENGTH,
        )?;
        let email = match author.get("email") {
            None | Some(Value::Null) => Value::Null,
            sent => {
                let email_path = format!("{author_path}.email");
                let email =
                    check_string(sent, &email_path, 0, AUTHOR_EMAIL_MAX_LENGTH)?.to_lowercase();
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
        if utf16_len(body) > POST_BODY_MAX_LENGTH {
            return Err(validation(IssueCode::TooBig, &at("body"), line.get("body")));
        }
        let post_title = match line.get("title") {
            None | Some(Value::Null) => Value::Null,
            Some(raw) => Value::from(check_string(Some(raw), &at("title"), 1, 140)?),
        };
        let rating = match line.get("rating") {
            None => Value::Null,
            Some(raw) => {
                if !is_integer(Some(raw)) {
                    return Err(validation(IssueCode::InvalidType, &at("rating"), Some(raw)));
                }
                let value = raw.as_f64().unwrap_or_default();
                if value < 1.0 {
                    return Err(validation(IssueCode::TooSmall, &at("rating"), Some(raw)));
                }
                if value > 5.0 {
                    return Err(validation(IssueCode::TooBig, &at("rating"), Some(raw)));
                }
                Value::from(value as u64)
            }
        };
        let verified = match line.get("verified") {
            None => false,
            Some(Value::Bool(flag)) => *flag,
            Some(raw) => {
                return Err(validation(
                    IssueCode::InvalidType,
                    &at("verified"),
                    Some(raw),
                ))
            }
        };
        if !is_integer(line.get("createdAt")) {
            return Err(validation(
                IssueCode::InvalidType,
                &at("createdAt"),
                line.get("createdAt"),
            ));
        }
        let created_at = line["createdAt"].as_f64().unwrap_or_default() as i64;
        if created_at < DISCUSSION_IMPORT_EARLIEST_CREATED_AT {
            return Err(validation(
                IssueCode::TooSmall,
                &at("createdAt"),
                line.get("createdAt"),
            ));
        }
        if created_at > now + DISCUSSION_IMPORT_CLOCK_SKEW_MS {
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
            namespace,
            key,
            thread_status,
            url,
            title,
            author_id,
            name,
            email,
            body: body.to_owned(),
            post_title,
            rating,
            verified,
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

/// Corrects a post imported before from its line again, like importedPostChange, and says
/// whether it changed: an import takes a post down or deletes it but never brings one back,
/// and a deleted post stays as it is.
fn update_imported_post(post: &mut Value, line: &ImportLine, now: u64) -> bool {
    let current = post["status"].as_str().unwrap_or_default().to_owned();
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
    if status == current && post["body"] == body {
        return false;
    }
    match status.as_str() {
        "removed" if post["removedBy"].is_null() => post["removedBy"] = "moderator".into(),
        "deleted" => {
            post["removedBy"] = Value::Null;
            post["removal"] = Value::Null;
        }
        _ => {}
    }
    post["status"] = status.into();
    post["body"] = body.into();
    post["revision"] = (post["revision"].as_u64().unwrap_or_default() + 1).into();
    post["updatedAt"] = now.into();
    true
}

impl Backend {
    fn thread_index(&self, thread_id: &str) -> Outcome<usize> {
        self.discussions
            .threads
            .iter()
            .position(|thread| thread["id"] == thread_id)
            .ok_or_else(|| fail(ErrorCode::ThreadNotFound, "Thread not found"))
    }
    fn post_index(&self, post_id: &str) -> Outcome<usize> {
        self.discussions
            .posts
            .iter()
            .position(|post| post["id"] == post_id)
            .ok_or_else(|| fail(ErrorCode::PostNotFound, "Post not found"))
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

    /// A body's `defaultFolderId`: one of the project's folders (`folder/not-found` otherwise),
    /// or `null` for the project's root; `None` when left out.
    pub(super) fn check_site_folder_id(
        &self,
        sent: Option<&Value>,
        path: &str,
    ) -> Outcome<Option<Value>> {
        match sent {
            None => Ok(None),
            Some(Value::Null) => Ok(Some(Value::Null)),
            Some(Value::String(id)) if is_id(id, "fldr") => {
                self.folder(id)?;
                Ok(Some(id.as_str().into()))
            }
            Some(Value::String(_)) => Err(validation(IssueCode::InvalidFormat, path, sent)),
            Some(_) => Err(validation(IssueCode::InvalidType, path, sent)),
        }
    }

    fn imported_post(&self, project_id: &str, import_id: &str) -> Option<usize> {
        self.discussions
            .posts
            .iter()
            .position(|post| post["projectId"] == project_id && post["importId"] == import_id)
    }

    /// `POST /projects/:projectId/discussion-imports`, line by line in order, like
    /// DiscussionServerApi.ts: a line imported before is skipped, or with `update` corrected
    /// (importedPostChange); a line with no text is a deleted placeholder; otherwise its thread is
    /// found by key (or created), and a reply whose parent isn't imported in that thread fails
    /// with `post/parent-not-found`.
    /// Each source author becomes a consolidated project author: SSO authors keep their `id`
    /// directly as `authorId`, and email-only guest authors get an `athr_` ID.
    pub(super) fn import_discussions(
        &mut self,
        project_id: &str,
        body: Map<String, Value>,
    ) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &["posts", "classify", "update"])?;
        let lines = check_import_lines(body.get("posts"), self.now() as i64)?;
        for flag in ["classify", "update"] {
            if let Some(value) = body.get(flag).filter(|value| !value.is_boolean()) {
                return Err(validation(IssueCode::InvalidType, flag, Some(value)));
            }
        }
        let update = body.get("update") == Some(&Value::Bool(true));
        let (mut imported, mut updated, mut skipped, mut failed) = (0, 0, 0, Vec::new());
        let mut seen = std::collections::HashSet::new();
        for line in lines {
            let first = seen.insert(line.id.clone());
            if let Some(index) = self.imported_post(project_id, &line.id) {
                let now = self.now();
                if update
                    && first
                    && update_imported_post(&mut self.discussions.posts[index], &line, now)
                {
                    updated += 1;
                } else {
                    skipped += 1;
                }
                continue;
            }
            let thread = self.import_thread(project_id, &line);
            let thread_id = self.discussions.threads[thread]["id"].clone();
            let parent = match &line.parent_id {
                None => None,
                Some(parent_id) => {
                    match self
                        .imported_post(project_id, parent_id)
                        .map(|index| &self.discussions.posts[index])
                        .filter(|parent| parent["threadId"] == thread_id)
                    {
                        Some(parent) => Some(parent.clone()),
                        None => {
                            failed.push(json!({
                                "id": line.id,
                                "code": ErrorCode::PostParentNotFound.as_str(),
                            }));
                            continue;
                        }
                    }
                }
            };
            let author_id = self.import_author(project_id, &line);
            let deleted = line.status == "deleted";
            let post = json!({
                "id": self.create_id("post"),
                "projectId": project_id,
                "threadId": thread_id,
                "parentId": parent.as_ref().map_or(Value::Null, |parent| parent["id"].clone()),
                "depth": parent
                    .as_ref()
                    .map_or(0, |parent| parent["depth"].as_u64().unwrap_or_default() + 1),
                "authorId": author_id,
                "body": if deleted { "" } else { line.body.as_str() },
                "title": if deleted { Value::Null } else { line.post_title.clone() },
                "rating": line.rating.clone(),
                "verified": if deleted { false } else { line.verified },
                "status": line.status,
                "removedBy": if line.status == "removed" { "moderator".into() } else { Value::Null },
                "removal": null,
                "featured": false,
                "likes": 0,
                "source": "imported",
                "importId": line.id,
                "createdAt": line.created_at,
                "editedAt": null,
                "updatedAt": self.now(),
                "revision": 1,
            });
            if is_visible(&post["status"]) {
                let stored = &mut self.discussions.threads[thread];
                let last = stored["lastPostAt"].as_i64().unwrap_or_default();
                stored["lastPostAt"] = last.max(line.created_at).into();
            }
            self.discussions.posts.push(post);
            imported += 1;
        }
        Ok(
            json!({ "imported": imported, "updated": updated, "skipped": skipped, "failed": failed }),
        )
    }

    /// The position of the project's thread for the line's key, created at the line's `createdAt`
    /// on first use; the line's URL and title, when it has them, replace the thread's.
    fn import_thread(&mut self, project_id: &str, line: &ImportLine) -> usize {
        let found = self.discussions.threads.iter().position(|thread| {
            thread["projectId"] == project_id
                && thread["key"] == line.key.as_str()
                && thread["namespace"] == line.namespace.as_str()
        });
        let index = match found {
            Some(index) => {
                if let Some(status) = line.thread_status.as_deref() {
                    self.discussions.threads[index]["status"] = Value::from(status);
                }
                index
            }
            None => {
                let thread = json!({
                    "id": self.create_id("thr"),
                    "projectId": self.options.project_id,
                    "namespace": line.namespace,
                    "key": line.key,
                    "url": null,
                    "title": null,
                    "status": line.thread_status.as_deref().unwrap_or("open"),
                    "premoderation": null,
                    "createdAt": line.created_at,
                    "lastPostAt": null,
                    "revision": 1,
                    "visibility": "public",
                    "members": [],
                });
                self.discussions.threads.push(thread);
                self.discussions.threads.len() - 1
            }
        };
        let thread = &mut self.discussions.threads[index];
        for (key, value) in [("url", &line.url), ("title", &line.title)] {
            if value.as_str().is_some_and(|text| !text.is_empty()) {
                thread[key] = value.clone();
            }
        }
        index
    }

    /// The ID of the project's author for an imported post, by `sso:<author ID>` (using
    /// `<author ID>` directly as `authorId`), or `email:<lowercase hex SHA-256 of the email>`
    /// (generating an `athr_` ID) for an author with no ID: created on first use, with an author
    /// record seen at the line's `createdAt`, else their name is replaced, their email when the
    /// line has one, and `lastSeenAt` rises.
    fn import_author(&mut self, project_id: &str, line: &ImportLine) -> Value {
        let subject = match &line.author_id {
            Some(id) => format!("sso:{id}"),
            None => {
                let digest = Sha256::digest(line.email.as_str().unwrap_or_default().as_bytes());
                let hex: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
                format!("email:{hex}")
            }
        };
        let name = if line.name.is_empty() {
            DEFAULT_AUTHOR_NAME
        } else {
            line.name.as_str()
        };
        if let Some(existing) = self.discussions.profiles.iter_mut().find(|profile| {
            profile["projectId"] == project_id && profile["subject"] == subject.as_str()
        }) {
            existing["name"] = name.into();
            if line.email.as_str().is_some_and(|email| !email.is_empty()) {
                existing["email"] = line.email.clone();
            }
            let last = existing["lastSeenAt"].as_i64().unwrap_or_default();
            existing["lastSeenAt"] = last.max(line.created_at).into();
            let author_id = existing["authorId"].as_str().unwrap_or_default().to_owned();
            self.touch_author(
                &author_id,
                u64::try_from(line.created_at).unwrap_or_default(),
            );
            return Value::from(author_id);
        }
        let author_id = match &line.author_id {
            Some(id) => id.clone(),
            None => self.create_id("athr"),
        };
        self.discussions.profiles.push(json!({
            "authorId": author_id,
            "projectId": project_id,
            "subject": subject,
            "name": name,
            "avatar": null,
            "email": line.email,
            "replyEmails": true,
            "createdAt": line.created_at,
            "lastSeenAt": line.created_at,
        }));
        self.touch_author(
            &author_id,
            u64::try_from(line.created_at).unwrap_or_default(),
        );
        author_id.into()
    }

    /// The thread as the API returns it, with its visible posts counted.
    fn thread_json(&self, thread: &Value) -> Value {
        let mut count = 0u64;
        let mut buckets = [0u64; 5];
        let mut rating_total = 0u64;
        let mut rating_sum = 0u64;
        for post in &self.discussions.posts {
            if post["threadId"] == thread["id"] && is_visible(&post["status"]) {
                count += 1;
                if post["parentId"].is_null() {
                    if let Some(rating) = post["rating"].as_u64() {
                        if (1..=5).contains(&rating) {
                            buckets[(rating - 1) as usize] += 1;
                            rating_total += 1;
                            rating_sum += rating;
                        }
                    }
                }
            }
        }
        let average = if rating_total > 0 {
            ((rating_sum as f64 / rating_total as f64) * 10.0).round() / 10.0
        } else {
            0.0
        };
        let mut thread = thread.clone();
        thread["postCount"] = count.into();
        thread["ratingSummary"] = json!({
            "count": rating_total,
            "average": average,
            "counts": {
                "1": buckets[0],
                "2": buckets[1],
                "3": buckets[2],
                "4": buckets[3],
                "5": buckets[4],
            }
        });
        thread
    }

    /// `GET /projects/:projectId/threads`: newest first, by `status`, `namespace`, `key`,
    /// `visibility` and `memberId`.
    pub(super) fn list_threads(
        &self,
        project_id: &str,
        q: &HashMap<String, String>,
    ) -> Outcome<Value> {
        let size = Self::cursor_page_size(
            q,
            &[
                "status",
                "key",
                "keys",
                "namespace",
                "visibility",
                "memberId",
            ],
        )?;
        let status = q.get("status");
        if status.is_some_and(|status| !THREAD_STATUSES.contains(&status.as_str())) {
            return Err(query_validation(IssueCode::InvalidValue, "status", status));
        }
        let key = q.get("key").map(|key| key.trim().to_owned());
        if key.as_deref() == Some("") {
            return Err(query_validation(IssueCode::TooSmall, "key", key.as_ref()));
        }
        let keys: Option<Vec<String>> = match q.get("keys") {
            None => None,
            Some(raw) => {
                let parts: Vec<&str> = raw.split(',').collect();
                if parts.is_empty() {
                    return Err(query_validation(IssueCode::TooSmall, "keys", Some(raw)));
                }
                if parts.len() > 50 {
                    return Err(query_validation(IssueCode::TooBig, "keys", Some(raw)));
                }
                let mut parsed = Vec::with_capacity(parts.len());
                for (index, entry) in parts.into_iter().enumerate() {
                    parsed.push(check_string(
                        Some(&Value::from(entry.trim())),
                        &format!("keys.{index}"),
                        1,
                        THREAD_KEY_MAX_LENGTH,
                    )?);
                }
                Some(parsed)
            }
        };
        let namespace = q
            .get("namespace")
            .map(|v| {
                check_string(
                    Some(&Value::from(v.as_str())),
                    "namespace",
                    1,
                    THREAD_NAMESPACE_MAX_LENGTH,
                )
            })
            .transpose()?;
        let visibility = q.get("visibility");
        if visibility.is_some_and(|value| !THREAD_VISIBILITIES.contains(&value.as_str())) {
            return Err(query_validation(
                IssueCode::InvalidValue,
                "visibility",
                visibility,
            ));
        }
        let member_id = q.get("memberId").map(|id| Value::from(id.as_str()));
        if let Some(id) = &member_id {
            check_author_id(id, "memberId")?;
        }
        let threads = self
            .discussions
            .threads
            .iter()
            .filter(|thread| {
                thread["projectId"] == project_id
                    && status.is_none_or(|status| thread["status"] == status.as_str())
                    && namespace
                        .as_deref()
                        .is_none_or(|ns| thread["namespace"] == ns)
                    && key.as_deref().is_none_or(|key| thread["key"] == key)
                    && visibility.is_none_or(|value| thread["visibility"] == value.as_str())
                    && member_id.as_ref().is_none_or(|id| {
                        thread["members"]
                            .as_array()
                            .is_some_and(|members| members.contains(id))
                    })
                    && keys.as_ref().is_none_or(|list| {
                        thread["key"]
                            .as_str()
                            .is_some_and(|tk| list.iter().any(|candidate| candidate == tk))
                    })
            })
            .collect();
        let mut sorted_keys = keys.unwrap_or_default();
        sorted_keys.sort();
        let scope = format!(
            "threads:{project_id}:{namespace:?}:{}:{}:{}:{}:{}",
            status.map(String::as_str).unwrap_or_default(),
            key.as_deref().unwrap_or_default(),
            sorted_keys.join(","),
            visibility.map(String::as_str).unwrap_or_default(),
            member_id
                .as_ref()
                .and_then(Value::as_str)
                .unwrap_or_default()
        );
        self.newest_first_page(threads, q, &scope, size, Self::thread_json)
    }

    /// `POST /projects/:projectId/threads`: a public thread, or a private one for its members.
    pub(super) fn create_thread(&mut self, body: &Map<String, Value>, now: u64) -> Outcome<Value> {
        let namespace = match body.get("namespace") {
            None => "default".to_owned(),
            sent => check_string(sent, "namespace", 1, THREAD_NAMESPACE_MAX_LENGTH)?,
        };
        let key = check_string(body.get("key"), "key", 1, THREAD_KEY_MAX_LENGTH)?;
        let visibility = match body.get("visibility").filter(|value| !value.is_null()) {
            None => Value::from("public"),
            Some(visibility) => {
                check_enum(Some(visibility), "visibility", &THREAD_VISIBILITIES)?;
                visibility.clone()
            }
        };
        let members = body.get("members");
        if let Some(members) = members {
            check_thread_members(members, 1)?;
        }
        let title = match body.get("title") {
            None => Value::Null,
            Some(title) => check_thread_title(title, "title")?,
        };
        let url = match body.get("url") {
            None => Value::Null,
            Some(url) => check_http_url(url, "url")?,
        };
        let premoderation = body.get("premoderation").filter(|value| !value.is_null());
        if premoderation.is_some() {
            check_enum(premoderation, "premoderation", &DISCUSSION_PREMODERATIONS)?;
        }
        reject_unknown_keys(
            body,
            "",
            &[
                "namespace",
                "key",
                "visibility",
                "members",
                "title",
                "url",
                "premoderation",
            ],
        )?;
        if (visibility == "private") != members.is_some() {
            return Err(validation(IssueCode::InvalidValue, "members", members));
        }
        if let Some(existing) = self.discussions.threads.iter().find(|thread| {
            thread["projectId"] == self.options.project_id.as_str()
                && thread["namespace"] == namespace.as_str()
                && thread["key"] == key.as_str()
        }) {
            let mut failure = fail(
                ErrorCode::ThreadAlreadyExists,
                "This project already has a thread with this key. `details.threadId` is its ID.",
            );
            failure.details = json!({ "threadId": existing["id"] });
            return Err(failure);
        }
        let thread = json!({
            "id": self.create_id("thr"),
            "projectId": self.options.project_id,
            "namespace": namespace,
            "key": key,
            "url": url,
            "title": title,
            "status": "open",
            "visibility": visibility,
            "members": members.cloned().unwrap_or_else(|| json!([])),
            "premoderation": premoderation,
            "createdAt": now,
            "lastPostAt": null,
            "revision": 1,
        });
        self.discussions.threads.push(thread.clone());
        Ok(self.thread_json(&thread))
    }

    /// `/threads/:threadId`.
    pub(super) fn thread_route(
        &mut self,
        method: &str,
        thread_id: &str,
        body: Map<String, Value>,
    ) -> Outcome<Value> {
        match method {
            "GET" => {
                let index = self.thread_index(thread_id)?;
                Ok(self.thread_json(&self.discussions.threads[index]))
            }
            "PATCH" => self.update_thread(thread_id, body),
            "DELETE" => {
                let index = self.thread_index(thread_id)?;
                self.discussions.threads.remove(index);
                self.discussions
                    .posts
                    .retain(|post| post["threadId"] != thread_id);
                Ok(json!({}))
            }
            _ => Err(unknown_route()),
        }
    }

    /// `PATCH /threads/:threadId`: each field given changes, and the revision moves on.
    fn update_thread(&mut self, thread_id: &str, body: Map<String, Value>) -> Outcome<Value> {
        reject_unknown_keys(
            &body,
            "",
            &[
                "status",
                "premoderation",
                "title",
                "url",
                "members",
                "revision",
            ],
        )?;
        if let Some(status) = body.get("status") {
            check_enum(Some(status), "status", &THREAD_STATUSES)?;
        }
        if let Some(premoderation) = body.get("premoderation").filter(|value| !value.is_null()) {
            check_enum(
                Some(premoderation),
                "premoderation",
                &DISCUSSION_PREMODERATIONS,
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
        let members = body.get("members");
        if let Some(members) = members {
            check_thread_members(members, 0)?;
        }
        let revision = body.get("revision");
        if revision.is_some() {
            check_integer(revision, "revision", 1.0, f64::INFINITY)?;
        }
        let index = self.thread_index(thread_id)?;
        let thread = &mut self.discussions.threads[index];
        if members.is_some() && thread["visibility"] != "private" {
            return Err(fail(
                ErrorCode::ThreadNotPrivate,
                "Only a private thread has members.",
            ));
        }
        if revision.is_some_and(|revision| revision.as_f64() != thread["revision"].as_f64()) {
            return Err(fail(
                ErrorCode::ThreadChanged,
                "The thread changed after you read it. Read the thread again and retry with its new `revision`.",
            ));
        }
        let mut changed = false;
        for key in ["status", "premoderation", "members"] {
            if let Some(value) = body.get(key) {
                thread[key] = value.clone();
                changed = true;
            }
        }
        if let Some(title) = title {
            thread["title"] = title;
            changed = true;
        }
        if let Some(url) = url {
            thread["url"] = url;
            changed = true;
        }
        if changed {
            thread["revision"] = (thread["revision"].as_u64().unwrap_or_default() + 1).into();
        }
        let thread = thread.clone();
        Ok(self.thread_json(&thread))
    }

    /// The post as the API returns it: its author from its profile (blank once they are
    /// erased) and its visible direct replies counted.
    fn post_json(&self, post: &Value) -> Value {
        let profile = self
            .discussions
            .profiles
            .iter()
            .find(|profile| profile["authorId"] == post["authorId"]);
        let replies = self
            .discussions
            .posts
            .iter()
            .filter(|reply| reply["parentId"] == post["id"] && is_visible(&reply["status"]))
            .count();
        json!({
            "id": post["id"],
            "projectId": post["projectId"],
            "threadId": post["threadId"],
            "parentId": post["parentId"],
            "depth": post["depth"],
            "author": {
                "authorId": post["authorId"],
                "name": profile.map_or(Value::from(""), |profile| profile["name"].clone()),
                "avatarUrl": null,
            },
            "body": post["body"],
            "title": post["title"],
            "rating": post["rating"],
            "verified": post["verified"],
            "attachments": [],
            "status": post["status"],
            "removedBy": post["removedBy"],
            "removal": post["removal"],
            // The mock masks no words.
            "maskedBody": null,
            "maskedTitle": null,
            "assetId": null,
            "featured": post["featured"],
            "likes": post["likes"],
            "replyCount": replies,
            "source": post["source"],
            "createdAt": post["createdAt"],
            "editedAt": post["editedAt"],
            "revision": post["revision"],
        })
    }

    /// `GET /projects/:projectId/posts`: newest first, in any status, by thread, author or status.
    pub(super) fn list_posts(
        &self,
        project_id: &str,
        q: &HashMap<String, String>,
    ) -> Outcome<Value> {
        let size = Self::cursor_page_size(q, &["threadId", "authorId", "status"])?;
        let thread_id = q.get("threadId");
        if thread_id.is_some_and(|id| !is_id(id, "thr")) {
            return Err(query_validation(
                IssueCode::InvalidFormat,
                "threadId",
                thread_id,
            ));
        }
        let author_id = q.get("authorId");
        if let Some(id) = author_id {
            if id.is_empty() {
                return Err(query_validation(IssueCode::TooSmall, "authorId", author_id));
            }
            if utf16_len(id) > AUTHOR_ID_MAX_LENGTH {
                return Err(query_validation(IssueCode::TooBig, "authorId", author_id));
            }
        }
        let status = q.get("status");
        if status.is_some_and(|status| !POST_STATUSES.contains(&status.as_str())) {
            return Err(query_validation(IssueCode::InvalidValue, "status", status));
        }
        let matches = |field: &Value, wanted: Option<&String>| {
            wanted.is_none_or(|wanted| field == wanted.as_str())
        };
        let posts = self
            .discussions
            .posts
            .iter()
            .filter(|post| {
                post["projectId"] == project_id
                    && matches(&post["threadId"], thread_id)
                    && matches(&post["authorId"], author_id)
                    && matches(&post["status"], status)
            })
            .collect();
        fn part(value: Option<&String>) -> &str {
            value.map_or("", String::as_str)
        }
        let scope = format!(
            "posts:{project_id}:{}:{}:{}",
            part(thread_id),
            part(author_id),
            part(status)
        );
        self.newest_first_page(posts, q, &scope, size, Self::post_json)
    }

    /// `/posts/:postId`.
    pub(super) fn post_route(
        &mut self,
        method: &str,
        post_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        match method {
            "GET" => {
                let index = self.post_index(post_id)?;
                Ok(self.post_json(&self.discussions.posts[index]))
            }
            "PATCH" => self.update_post(post_id, body, now),
            _ => Err(unknown_route()),
        }
    }

    /// `PATCH /posts/:postId`: `featured` features it.
    fn update_post(&mut self, post_id: &str, body: Map<String, Value>, now: u64) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &["featured", "revision"])?;
        let featured = body.get("featured");
        if featured.is_some_and(|featured| !featured.is_boolean()) {
            return Err(validation(IssueCode::InvalidType, "featured", featured));
        }
        let revision = body.get("revision");
        if revision.is_some() {
            check_integer(revision, "revision", 1.0, f64::INFINITY)?;
        }
        let index = self.post_index(post_id)?;
        let post = &mut self.discussions.posts[index];
        if revision.is_some_and(|revision| revision.as_f64() != post["revision"].as_f64()) {
            return Err(fail(
                ErrorCode::PostChanged,
                "The post changed after you read it. Read the post again and retry with its new `revision`.",
            ));
        }
        let previous_featured = post["featured"].as_bool().unwrap_or(false);
        if featured == Some(&Value::Bool(true)) && !is_visible(&post["status"]) {
            return Err(fail(
                ErrorCode::PostNotVisible,
                "Only a post readers can see can be featured",
            ));
        }
        if let Some(featured) = featured {
            post["featured"] = featured.clone();
            post["revision"] = (post["revision"].as_u64().unwrap_or_default() + 1).into();
            post["updatedAt"] = now.into();
        }
        let now_featured = post["featured"].as_bool().unwrap_or(false);
        let post = post.clone();
        if now_featured && !previous_featured {
            self.record_post_feature_event("post.featured", &post, now);
        } else if !now_featured && previous_featured {
            self.record_post_feature_event("post.unfeatured", &post, now);
        }
        Ok(self.post_json(&post))
    }

    /// `POST /posts/:postId/decisions`: the mock's posts are imported without an asset, so the
    /// decision is kept on the post itself.
    pub(super) fn decide_post(
        &mut self,
        post_id: &str,
        body: &Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        let (decision, note, categories, reason) =
            super::read_decision(body, super::POST_DECISIONS)?;
        let index = self.post_index(post_id)?;
        let post = &mut self.discussions.posts[index];
        if post["status"] == "deleted" {
            return Err(fail(ErrorCode::PostNotFound, "Post not found"));
        }
        let status = match decision.as_str() {
            "allowed" => "published",
            "limited" => "limited",
            _ => "removed",
        };
        if post["status"] == status {
            return Err(fail(
                ErrorCode::AssetDecisionUnchanged,
                "The post already has this status",
            ));
        }
        let removed = status == "removed";
        post["status"] = status.into();
        post["removedBy"] = if removed {
            "moderator".into()
        } else {
            Value::Null
        };
        post["removal"] = if removed {
            json!({"reason": reason, "categories": categories, "note": note})
        } else {
            Value::Null
        };
        post["revision"] = (post["revision"].as_u64().unwrap_or_default() + 1).into();
        post["updatedAt"] = now.into();
        let post = post.clone();
        Ok(self.post_json(&post))
    }

    fn record_post_feature_event(&mut self, event_type: &str, post: &Value, now: u64) {
        let thread = self
            .discussions
            .threads
            .iter()
            .find(|thread| thread["id"] == post["threadId"]);
        let thread_namespace = thread.map_or("default", |thread| super::text(&thread["namespace"]));
        let thread_key = thread.map_or("", |thread| super::text(&thread["key"]));
        let facts = json!([
            {"key": "thread-namespace", "value": thread_namespace},
            {"key": "thread-id", "value": post["threadId"]},
            {"key": "thread-key", "value": thread_key},
            {"key": "post-id", "value": post["id"]},
            {"key": "author-id", "value": post["authorId"]},
        ]);
        let event = json!({
            "id": self.create_id("evt"),
            "projectId": self.options.project_id,
            "type": event_type,
            "severity": "low",
            "title": event_type,
            "description": null,
            "resource": null,
            "actor": super::api_key_actor(),
            "facts": facts,
            "createdAt": now,
        });
        self.storage.events.push(event);
    }

    /// The profile CalmLens Discussions keeps for an author, as the API returns it with their
    /// visible posts counted; `null` for an author only uploads name.
    pub(super) fn author_profile(&self, author_id: &str) -> Value {
        let Some(profile) = self
            .discussions
            .profiles
            .iter()
            .find(|profile| profile["authorId"] == author_id)
        else {
            return Value::Null;
        };
        let published = self
            .discussions
            .posts
            .iter()
            .filter(|post| post["authorId"] == author_id && is_visible(&post["status"]))
            .count();
        json!({
            "name": profile["name"],
            // The mock imports and moderates no pictures.
            "avatar": null,
            "email": profile["email"],
            "replyEmails": profile["replyEmails"],
            "publishedPosts": published,
            "createdAt": profile["createdAt"],
        })
    }

    /// Sets the author `author_id`'s `replyEmails`; false when the author has no profile.
    pub(super) fn set_reply_emails(&mut self, author_id: &str, reply_emails: bool) -> bool {
        let Some(profile) = self
            .discussions
            .profiles
            .iter_mut()
            .find(|profile| profile["authorId"] == author_id)
        else {
            return false;
        };
        profile["replyEmails"] = reply_emails.into();
        true
    }

    /// Erases the discussion profile for `author_id`, if they have one, as deleting their author
    /// does: their profile goes and their posts become deleted placeholders with no text.
    pub(super) fn erase_author(&mut self, author_id: &str, now: u64) {
        let before = self.discussions.profiles.len();
        self.discussions
            .profiles
            .retain(|profile| profile["authorId"] != author_id);
        if self.discussions.profiles.len() == before {
            return;
        }
        for post in &mut self.discussions.posts {
            if post["authorId"] != author_id || post["status"] == "deleted" {
                continue;
            }
            post["status"] = "deleted".into();
            post["body"] = "".into();
            post["removedBy"] = Value::Null;
            post["removal"] = Value::Null;
            post["updatedAt"] = now.into();
        }
    }

    /// `GET /projects/:projectId/authors/:authorId/export`: the author with their profile, and
    /// their posts except deleted ones, oldest first. The mock records no likes.
    pub(super) fn export_author(&self, author_id: &str) -> Outcome<Value> {
        let author = self.author_json(&self.storage.authors[self.author_index(author_id)?]);
        let mut posts: Vec<&Value> = self
            .discussions
            .posts
            .iter()
            .filter(|post| post["authorId"] == author_id && post["status"] != "deleted")
            .collect();
        posts.sort_by(|a, b| {
            let created = |post: &Value| post["createdAt"].as_i64().unwrap_or_default();
            created(a)
                .cmp(&created(b))
                .then_with(|| a["id"].as_str().cmp(&b["id"].as_str()))
        });
        let posts: Vec<Value> = posts
            .into_iter()
            .map(|post| {
                let thread = self
                    .discussions
                    .threads
                    .iter()
                    .find(|thread| thread["id"] == post["threadId"]);
                json!({
                    "id": post["id"],
                    "threadNamespace": thread.map_or(Value::from("default"), |thread| thread["namespace"].clone()),
                    "threadKey": thread.map_or(Value::from(""), |thread| thread["key"].clone()),
                    "threadUrl": thread.map_or(Value::Null, |thread| thread["url"].clone()),
                    "parentId": post["parentId"],
                    "body": post["body"],
                    "attachments": [],
                    "status": post["status"],
                    "createdAt": post["createdAt"],
                    "editedAt": post["editedAt"],
                    "revision": post["revision"],
                })
            })
            .collect();
        Ok(json!({ "author": author, "posts": posts, "likes": [] }))
    }
}
