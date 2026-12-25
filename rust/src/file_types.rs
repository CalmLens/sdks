//! File types: an asset type (`image`), a MIME type (`image/png`, `image/*`) or a file extension
//! (`.pdf`), lower-case, as in an uploader's `allowed_content_types` and `by_type`. Client tokens
//! check theirs with [`is_file_type`]; only the in-memory mock matches files against them, as the
//! API does.

use crate::upload_mime_types::FILE_EXTENSIONS;
#[cfg(feature = "testing")]
use crate::{
    contract_checks::{is_accepted_upload_mime_type, normalize_upload_mime_type},
    upload_mime_types::{MIME_ALIASES, UPLOAD_MIME_DOCUMENTS},
};

/// The asset types that are file types.
const FILE_ASSET_TYPES: [&str; 5] = [
    "image",
    "video",
    "audio",
    "plaintext-document",
    "multimedia-document",
];

fn is_mime_segment(segment: &str) -> bool {
    segment.starts_with(|first: char| matches!(first, 'a'..='z' | '0'..='9'))
        && segment
            .chars()
            .all(|c| matches!(c, 'a'..='z' | '0'..='9') || "!#$&^_.+-".contains(c))
}

/// The MIME type of a file extension that can name a file type.
fn extension_mime_type(extension: &str) -> Option<&'static str> {
    FILE_EXTENSIONS
        .iter()
        .find(|(known, _)| *known == extension)
        .map(|(_, mime)| *mime)
}

/// Whether `value`, lower-cased, names a file type.
pub(crate) fn is_file_type(value: &str) -> bool {
    FILE_ASSET_TYPES.contains(&value)
        || extension_mime_type(value).is_some()
        || value.split_once('/').is_some_and(|(kind, subtype)| {
            is_mime_segment(kind) && (subtype == "*" || is_mime_segment(subtype))
        })
}

/// The distinct entries of a comma-separated list of file types, lower-cased.
pub(crate) fn split_file_types(accept: &str) -> Vec<String> {
    let mut types = Vec::new();
    for part in accept.split(',') {
        let file_type = part.trim().to_lowercase();
        if !file_type.is_empty() && !types.contains(&file_type) {
            types.push(file_type);
        }
    }
    types
}

/// A MIME type lower-cased, without parameters, by its usual name.
#[cfg(feature = "testing")]
fn canonical_mime_type(mime_type: &str) -> String {
    let mime = normalize_upload_mime_type(mime_type);
    MIME_ALIASES
        .iter()
        .find(|(alias, _)| *alias == mime)
        .map_or(mime, |(_, usual)| (*usual).to_owned())
}

/// The asset type of files of a canonical MIME type, or `None` when it is none of
/// [`FILE_ASSET_TYPES`]: a web page, or a type the API refuses.
#[cfg(feature = "testing")]
fn mime_asset_type(mime: &str) -> Option<&'static str> {
    if mime.starts_with("text/html") {
        return None;
    }
    match mime.split('/').next() {
        Some("image") => Some("image"),
        Some("video") => Some("video"),
        Some("audio") => Some("audio"),
        _ if UPLOAD_MIME_DOCUMENTS.contains(&mime) => Some("multimedia-document"),
        _ => is_accepted_upload_mime_type(mime).then_some("plaintext-document"),
    }
}

/// Whether a file of this MIME type is of the file type.
#[cfg(feature = "testing")]
pub(crate) fn matches_file_type(file_type: &str, mime_type: &str) -> bool {
    let mime = canonical_mime_type(mime_type);
    if FILE_ASSET_TYPES.contains(&file_type) {
        return mime_asset_type(&mime) == Some(file_type);
    }
    if let Some(family) = file_type.strip_suffix("/*") {
        return mime.split('/').next() == Some(family);
    }
    match extension_mime_type(file_type) {
        Some(extension_mime) => extension_mime == mime,
        None => canonical_mime_type(file_type) == mime,
    }
}

/// How closely a file type names a file: an extension or MIME type, then `image/*`, then `image`.
#[cfg(feature = "testing")]
fn specificity(file_type: &str) -> u8 {
    if FILE_ASSET_TYPES.contains(&file_type) {
        0
    } else if file_type.ends_with("/*") {
        1
    } else {
        2
    }
}

/// The value that applies to a file of this MIME type, among values by file type: that of the
/// closest type with one, and the largest where two are as close.
#[cfg(feature = "testing")]
pub(crate) fn largest_by_file_type<'a>(
    values: impl IntoIterator<Item = (&'a str, Option<u64>)>,
    mime_type: &str,
) -> Option<u64> {
    values
        .into_iter()
        .filter(|(file_type, _)| matches_file_type(file_type, mime_type))
        .filter_map(|(file_type, value)| Some((specificity(file_type), value?)))
        .max()
        .map(|(_, value)| value)
}

#[cfg(all(test, feature = "testing"))]
mod tests {
    use super::*;
    use serde_json::Value;

    fn texts(value: &Value) -> Vec<&str> {
        let texts: Vec<&str> = value
            .as_array()
            .unwrap()
            .iter()
            .map(|item| item.as_str().unwrap())
            .collect();
        assert!(!texts.is_empty());
        texts
    }

    /// The shared cases of upload-mime-types.json, which the API's own matching wrote.
    #[test]
    fn file_types_match_and_limit_as_the_api_does() {
        let fixture: Value =
            serde_json::from_str(include_str!("../testdata/upload-mime-types.json")).unwrap();
        let cases = &fixture["fileTypes"];
        let content_types = texts(&cases["contentTypes"]);
        for case in cases["matches"].as_array().unwrap() {
            let file_type = case["type"].as_str().unwrap();
            assert!(is_file_type(file_type), "{file_type}");
            let matched: Vec<&str> = content_types
                .iter()
                .copied()
                .filter(|content_type| matches_file_type(file_type, content_type))
                .collect();
            assert_eq!(matched, texts(&case["contentTypes"]), "{file_type}");
        }
        for value in texts(&cases["invalid"]) {
            assert!(!is_file_type(value), "{value:?}");
        }
        let limits = cases["limits"].as_object().unwrap();
        for content_type in content_types {
            let limits = limits
                .iter()
                .map(|(kind, limit)| (kind.as_str(), limit.as_u64()));
            // A closer type without a value is skipped.
            let limits = limits.chain([(content_type, None)]);
            assert_eq!(
                largest_by_file_type(limits, content_type),
                cases["limitByContentType"][content_type].as_u64(),
                "{content_type}"
            );
        }
    }
}
