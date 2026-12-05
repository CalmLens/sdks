//! The API's validation messages for the mock's `validation/invalid-request` refusals, read from
//! the generated table (`validation_messages.rs`) as every SDK's mock reads it.

use serde_json::Value;

use super::validation_messages::{MOCK_VALIDATION_MESSAGES, MOCK_VALIDATION_MESSAGE_INDEX};

/// The message the API gives for an issue `code` (such as `validation/invalid-type`) at `path`
/// (`.`-separated, array indexes as numbers, empty for the whole request) of `operation`'s request
/// (an SDK operation as a JavaScript method path, such as `assets.decide`), where `value` was sent
/// (`None` when the field is missing) and `key` is an unknown field's name. "Invalid input" when
/// the table has no message for it.
pub(crate) fn issue_message(
    operation: &str,
    path: &str,
    code: &str,
    value: Option<&Value>,
    key: Option<&str>,
) -> String {
    let pattern = path
        .split('.')
        .filter(|_| !path.is_empty())
        .map(|segment| {
            if !segment.is_empty() && segment.bytes().all(|byte| byte.is_ascii_digit()) {
                "*"
            } else {
                segment
            }
        })
        .collect::<Vec<_>>()
        .join(".");
    let wanted = format!("{operation} {pattern} {code}");
    let Ok(found) =
        MOCK_VALIDATION_MESSAGE_INDEX.binary_search_by(|(candidate, _)| candidate.cmp(&&*wanted))
    else {
        return "Invalid input".to_owned();
    };
    let fractional = value
        .and_then(Value::as_f64)
        .is_some_and(|number| number.fract() != 0.0);
    MOCK_VALIDATION_MESSAGES[MOCK_VALIDATION_MESSAGE_INDEX[found].1]
        .replace("{received}", received_type(value))
        .replace("{number}", if fractional { "int" } else { "number" })
        .replace("{key}", key.unwrap_or(""))
}

/// zod's name for the type of a JSON value, `undefined` for a missing one.
fn received_type(value: Option<&Value>) -> &'static str {
    match value {
        None => "undefined",
        Some(Value::Null) => "null",
        Some(Value::Bool(_)) => "boolean",
        Some(Value::Number(_)) => "number",
        Some(Value::String(_)) => "string",
        Some(Value::Array(_)) => "array",
        Some(Value::Object(_)) => "object",
    }
}

/// A query parameter's value as the API's query schemas see it: a numeric string is that number,
/// anything else stays a string.
pub(crate) fn query_value(value: &str) -> Value {
    value
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|number| number.is_finite() && !value.trim().is_empty())
        .and_then(serde_json::Number::from_f64)
        .map_or_else(|| Value::String(value.to_owned()), Value::Number)
}

#[cfg(test)]
mod tests {
    use super::issue_message;
    use serde_json::Value;

    /// Every SDK resolves the table's messages the same way: these cases' messages are the
    /// API's own, from parsing each input with the real schema.
    #[test]
    fn resolves_the_api_messages() {
        let fixture: Value =
            serde_json::from_str(include_str!("../../testdata/mock-validation.json")).unwrap();
        let cases = fixture["cases"].as_array().unwrap();
        assert!(!cases.is_empty());
        for case in cases {
            let message = issue_message(
                case["operation"].as_str().unwrap(),
                case["path"].as_str().unwrap(),
                case["code"].as_str().unwrap(),
                case.get("value"),
                case["key"].as_str(),
            );
            assert_eq!(message, case["message"].as_str().unwrap(), "{case}");
        }
    }
}
