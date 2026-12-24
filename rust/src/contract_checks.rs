//! The API's and CDN's checks the in-memory mock makes: transform options against the image
//! transform schema, CDN selectors as the CDN reads them, and the upload MIME types the API
//! accepts. The real client leaves them to the API and CDN.

use serde_json::{Map, Value};
use std::sync::OnceLock;

use crate::models::{is_transform_colour_key, is_transform_index, is_transform_text_key};
use crate::transform_schema::TRANSFORM_OPTIONS_SCHEMA;

fn schema() -> &'static Value {
    static SCHEMA: OnceLock<Value> = OnceLock::new();
    SCHEMA.get_or_init(|| {
        serde_json::from_str(TRANSFORM_OPTIONS_SCHEMA).expect("generated transform schema")
    })
}

/// A schema rule's `type`.
fn rule_type(rule: &Value) -> Option<&str> {
    rule.get("type").and_then(Value::as_str)
}

/// Whether `value` has the schema type `kind`; a rule without a type takes any value.
fn has_rule_type(kind: Option<&str>, value: &Value) -> bool {
    match kind {
        Some("object") => value.is_object(),
        Some("array") => value.is_array(),
        Some("string") => value.is_string(),
        Some("boolean") => value.is_boolean(),
        Some("number") => value.as_f64().is_some_and(f64::is_finite),
        Some("integer") => {
            value.is_i64()
                || value.is_u64()
                || value
                    .as_f64()
                    .is_some_and(|number| number.is_finite() && number.fract() == 0.0)
        }
        _ => true,
    }
}

/// JSON equality with numbers compared by value, so `90` and `90.0` are the same option.
fn same(left: &Value, right: &Value) -> bool {
    match (left.as_f64(), right.as_f64()) {
        (Some(left), Some(right)) => left == right,
        _ => left == right,
    }
}

/// The dotted keys of transform options the schema doesn't know, and of those whose values it
/// refuses (or that are required and missing), as the CDN checks them. `null` options are left
/// out of a selector, so they are not checked.
pub(crate) fn check_transform_options(options: &Value) -> (Vec<String>, Vec<String>) {
    fn check(
        schema: &Value,
        value: &Value,
        key: &str,
        unknown: &mut Vec<String>,
        invalid: &mut Vec<String>,
    ) {
        let rule = match schema.get("oneOf").and_then(Value::as_array) {
            Some(branches) => branches
                .iter()
                .find(|branch| has_rule_type(rule_type(branch), value)),
            None => Some(schema),
        };
        let bound = |name: &str| rule.and_then(|rule| rule.get(name)).and_then(Value::as_f64);
        let number = value.as_f64();
        let Some(rule) = rule.filter(|rule| {
            has_rule_type(rule_type(rule), value)
                && rule
                    .get("enum")
                    .and_then(Value::as_array)
                    .is_none_or(|allowed| allowed.iter().any(|item| same(item, value)))
                && bound("minimum").is_none_or(|low| number.is_some_and(|n| n >= low))
                && bound("maximum").is_none_or(|high| number.is_some_and(|n| n <= high))
                && bound("maxItems").is_none_or(|most| {
                    value
                        .as_array()
                        .is_some_and(|items| items.len() as f64 <= most)
                })
        }) else {
            invalid.push(key.to_owned());
            return;
        };
        if let (Some(items), Some(item_rule)) = (value.as_array(), rule.get("items")) {
            // Each item is checked under its index (`overlays.0.asset`).
            for (index, item) in items.iter().enumerate() {
                check(item_rule, item, &format!("{key}.{index}"), unknown, invalid);
            }
            return;
        }
        let Some(object) = value
            .as_object()
            .filter(|_| rule_type(rule) == Some("object"))
        else {
            return;
        };
        let path = |name: &str| {
            if key.is_empty() {
                name.to_owned()
            } else {
                format!("{key}.{name}")
            }
        };
        for name in rule
            .get("required")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
        {
            if object.get(name).is_none_or(Value::is_null) {
                invalid.push(path(name));
            }
        }
        let mut names: Vec<&String> = object.keys().collect();
        // Option names are ASCII, so byte order is JavaScript's UTF-16 order.
        names.sort();
        for name in names {
            let child = &object[name];
            if child.is_null() {
                continue;
            }
            match rule
                .get("properties")
                .and_then(|properties| properties.get(name))
            {
                Some(child_rule) => check(child_rule, child, &path(name), unknown, invalid),
                None => unknown.push(path(name)),
            }
        }
    }
    let (mut unknown, mut invalid) = (Vec::new(), Vec::new());
    check(schema(), options, "", &mut unknown, &mut invalid);
    for key in unreadable_transform_values(options) {
        if !invalid.contains(&key) {
            invalid.push(key);
        }
    }
    (unknown, invalid)
}

/// The dotted keys of transform options the schema takes but the renderers can't use, as the API
/// and CDN refuse them (`validateTransformOptions`): a colour option that isn't a hex colour of
/// 3, 4, 6 or 8 digits (with an optional `#`) or `transparent`, and overlay text with a character
/// the overlay fonts can't draw.
pub(crate) fn unreadable_transform_values(options: &Value) -> Vec<String> {
    fn walk(value: &Value, key: &str, found: &mut Vec<String>) {
        let path = |name: &str| {
            if key.is_empty() {
                name.to_owned()
            } else {
                format!("{key}.{name}")
            }
        };
        match value {
            Value::Object(object) => {
                let mut names: Vec<&String> = object.keys().collect();
                names.sort();
                for name in names {
                    walk(&object[name], &path(name), found);
                }
            }
            Value::Array(items) => {
                for (index, item) in items.iter().enumerate() {
                    walk(item, &path(&index.to_string()), found);
                }
            }
            Value::String(text) if is_transform_colour_key(key) && !is_colour(text) => {
                found.push(key.to_owned());
            }
            Value::String(text)
                if is_overlay_text_key(key) && !text.chars().all(is_overlay_character) =>
            {
                found.push(key.to_owned());
            }
            _ => {}
        }
    }
    let mut found = Vec::new();
    walk(options, "", &mut found);
    found
}

/// Whether `value` is `transparent` or a hex colour of 3, 4, 6 or 8 digits with an optional `#`.
fn is_colour(value: &str) -> bool {
    let digits = value.strip_prefix('#').unwrap_or(value);
    value == "transparent"
        || (matches!(digits.len(), 3 | 4 | 6 | 8) && digits.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// Whether `key` is an overlay's text (`overlays.0.text`).
fn is_overlay_text_key(key: &str) -> bool {
    let parts: Vec<&str> = key.split('.').collect();
    matches!(parts.as_slice(), ["overlays", index, "text"] if is_transform_index(index))
}

/// Central/Eastern European Latin Extended-A letters every overlay font draws (`OVERLAY_CHARACTERS`).
const LATIN_EXT_A_CHARACTERS: &str = "ĀāĂăĄąĆćČčĎďĒēĘęĚěĞğĪīİıŁłŃńŇňŌōŐőŒœŘřŚśŞşŠšŤťŪūŮůŰűŹźŻżŽž";

/// Whether every overlay font draws `character`: line breaks, printable ASCII, Latin-1 less the
/// soft hyphen, Latin Extended-A, and common punctuation (`OVERLAY_CHARACTERS`).
fn is_overlay_character(character: char) -> bool {
    character == '\n'
        || matches!(character, '\u{20}'..='\u{7e}' | '\u{a0}'..='\u{ff}') && character != '\u{ad}'
        || LATIN_EXT_A_CHARACTERS.contains(character)
        || "‘’‚“”„–—…•€™‹›".contains(character)
}

/// Whether the API accepts an upload of this MIME type: an image, audio, video, text, document
/// or website type, not a container such as `application/octet-stream`. It refuses any other
/// type with `upload/unsupported-type`.
pub(crate) fn is_accepted_upload_mime_type(mime_type: &str) -> bool {
    use crate::upload_mime_types::{
        UPLOAD_MIME_PREFIXES, UPLOAD_MIME_REJECTED, UPLOAD_MIME_SUFFIXES, UPLOAD_MIME_TYPES,
    };
    let kind = normalize_upload_mime_type(mime_type);
    if UPLOAD_MIME_REJECTED.contains(&kind.as_str()) {
        return false;
    }
    UPLOAD_MIME_PREFIXES
        .iter()
        .any(|prefix| kind.starts_with(prefix))
        || UPLOAD_MIME_SUFFIXES
            .iter()
            .any(|suffix| kind.ends_with(suffix))
        || UPLOAD_MIME_TYPES.contains(&kind.as_str())
}

/// A MIME type in lower case, without parameters.
pub(crate) fn normalize_upload_mime_type(mime_type: &str) -> String {
    mime_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_lowercase()
}

/// The `upload/unsupported-type` error for an upload of `mime_type`, with it and the `calmlens`
/// source in the details.
pub(crate) fn invalid_upload_mime_type(mime_type: &str) -> crate::Error {
    let mut details = Map::new();
    details.insert("mimeType".into(), mime_type.into());
    details.insert("source".into(), "calmlens".into());
    crate::Error::new(
        crate::ErrorCode::UploadUnsupportedType,
        format!(
            "{} is not a valid upload file type. Uploads must use a concrete file MIME type that \
             CalmLens can store and process, such as image/png, image/jpeg, application/pdf, or \
             text/plain.",
            normalize_upload_mime_type(mime_type)
        ),
    )
    .with_details(details)
}

/// A CDN selector's lens and options.
pub(crate) struct TransformSelector {
    pub(crate) lens: Option<String>,
    pub(crate) options: Option<Map<String, Value>>,
}

/// Reads a CDN selector, the path after the resource as sent (still percent-encoded), as the
/// CDN does: an optional first `@lens`, then `key=value` options with dotted keys for nested
/// ones and a list item's index for an item of a list (`overlays.0.asset`, numbered from 0 with
/// none missing; a bare key is `true`). Values are numbers, `true`, `false`, hex colours (`#` added)
/// for colour options, or text. `None` for anything the CDN refuses as
/// `transform/invalid`.
pub(crate) fn parse_transform_selector(selector: &str) -> Option<TransformSelector> {
    let mut parsed = TransformSelector {
        lens: None,
        options: None,
    };
    if selector.is_empty() {
        return Some(parsed);
    }
    if selector.contains('/') {
        return None;
    }
    let decode = |text: &str| decode_component(text);
    let mut entries: Vec<&str> = selector.split(',').collect();
    if let Some(lens) = entries[0].strip_prefix('@') {
        let lens = decode(lens)?;
        let valid = (1..=50).contains(&lens.len())
            && lens
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if !valid {
            return None;
        }
        parsed.lens = Some(lens);
        entries.remove(0);
    }
    if entries.is_empty() {
        return Some(parsed);
    }
    let mut options = Map::new();
    for entry in entries {
        if entry.is_empty() || entry.starts_with('@') {
            return None;
        }
        let (key, text) = match entry.split_once('=') {
            Some((key, text)) => (key, Some(text)),
            None => (entry, None),
        };
        let parts: Vec<&str> = key.split('.').collect();
        if !is_option_name(parts[0])
            || !parts
                .iter()
                .all(|part| is_option_name(part) || is_transform_index(part))
        {
            return None;
        }
        let value = match text {
            None => Value::Bool(true),
            Some(text) => {
                let text = decode(text)?;
                if text.is_empty() {
                    return None;
                }
                selector_value(key, text)
            }
        };
        let (last, parents) = parts.split_last()?;
        let mut target = &mut options;
        for part in parents {
            target = target
                .entry(part.to_string())
                .or_insert_with(|| Value::Object(Map::new()))
                .as_object_mut()?;
        }
        if target.contains_key(*last) {
            return None;
        }
        target.insert(last.to_string(), value);
    }
    parsed.options = Some(selector_lists(options)?);
    Some(parsed)
}

/// The options with each object keyed by indexes made a list: indexes only, numbered from 0,
/// each item an object. `None` when an object breaks those rules.
fn selector_lists(options: Map<String, Value>) -> Option<Map<String, Value>> {
    options
        .into_iter()
        .map(|(name, value)| {
            let Value::Object(object) = value else {
                return Some((name, value));
            };
            let object = selector_lists(object)?;
            if !object.keys().any(|child| is_transform_index(child)) {
                return Some((name, Value::Object(object)));
            }
            let mut object = object;
            let count = object.len();
            let items = (0..count)
                .map(|index| object.remove(&index.to_string()).filter(Value::is_object))
                .collect::<Option<Vec<Value>>>()?;
            Some((name, Value::Array(items)))
        })
        .collect()
}

fn is_option_name(name: &str) -> bool {
    let mut bytes = name.bytes();
    bytes.next().is_some_and(|b| b.is_ascii_lowercase()) && bytes.all(|b| b.is_ascii_alphanumeric())
}

/// A selector value as the CDN reads it.
fn selector_value(key: &str, text: String) -> Value {
    if is_transform_text_key(key) {
        return Value::String(text);
    }
    let hex = matches!(text.len(), 3 | 4 | 6 | 8) && text.bytes().all(|b| b.is_ascii_hexdigit());
    if is_transform_colour_key(key) && hex {
        return Value::String(format!("#{}", text.to_ascii_lowercase()));
    }
    if is_selector_number(&text) {
        if let Ok(number) = serde_json::from_str::<serde_json::Number>(&text) {
            return Value::Number(number);
        }
    }
    match text.as_str() {
        "true" => Value::Bool(true),
        "false" => Value::Bool(false),
        _ => Value::String(text),
    }
}

/// Whether `text` matches `^-?(?:0|[1-9]\d*)(?:\.\d+)?$`.
fn is_selector_number(text: &str) -> bool {
    let unsigned = text.strip_prefix('-').unwrap_or(text);
    let (whole, fraction) = match unsigned.split_once('.') {
        Some((whole, fraction)) => (whole, Some(fraction)),
        None => (unsigned, None),
    };
    let digits = |part: &str| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
    digits(whole) && (whole == "0" || !whole.starts_with('0')) && fraction.is_none_or(digits)
}

/// Percent-decodes a selector component as `decodeURIComponent` does, or `None` for a malformed
/// escape or bytes that aren't UTF-8.
fn decode_component(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let hex = text.get(index + 1..index + 3)?;
            if !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                return None;
            }
            out.push(u8::from_str_radix(hex, 16).ok()?);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    use super::parse_transform_selector;
    use crate::models::{CdnTransform, ImageTransformOptions};
    use serde_json::{json, Value};

    /// The mock CDN reads each selector of `testdata/transform-options.json` back to options
    /// that write the same selector.
    #[test]
    fn reads_every_selector_back() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/testdata/transform-options.json"
        );
        let fixture: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        for case in fixture["cases"].as_array().unwrap() {
            let selector = case["selector"].as_str().unwrap();
            let options = parse_transform_selector(selector).unwrap().options.unwrap();
            let options: ImageTransformOptions =
                serde_json::from_value(Value::Object(options)).unwrap();
            assert_eq!(CdnTransform::from(options).selector().unwrap(), selector);
        }
    }

    /// List items (`overlays.0.asset`) become a list in index order; gaps, leading zeros, an
    /// index mixed with names, an item that isn't an object and an index first are refused.
    #[test]
    fn reads_list_items_into_a_list() {
        let parsed =
            parse_transform_selector("overlays.1.text=Hi,overlays.0.asset=a,overlays.1.color=FFF")
                .unwrap();
        assert_eq!(
            Value::Object(parsed.options.unwrap()),
            json!({"overlays": [{"asset": "a"}, {"color": "#fff", "text": "Hi"}]})
        );
        for selector in [
            "overlays.1.asset=a",
            "overlays.0.asset=a,overlays.2.asset=b",
            "overlays.00.asset=a",
            "overlays.0.asset=a,overlays.name=b",
            "overlays.0=a",
            "0.asset=a",
        ] {
            assert!(parse_transform_selector(selector).is_none(), "{selector}");
        }
    }
}
