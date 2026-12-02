//! Signed asset URLs and the info resource in the in-memory API and CDN.
use super::{cdn_response, custom, fail, text, validation, Backend, Outcome};
use crate::error::ErrorCode;
use crate::testing::decision::REGIONAL_STATUSES;
use crate::testing::jurisdictions::{EU_COUNTRIES, OPTIONAL_JURISDICTIONS};
use crate::{DEFAULT_SIGNED_URL_EXPIRES_IN, MAX_SIGNED_URL_EXPIRES_IN};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

/// The asset segment of a URL that names the asset by its external ID starts with this.
pub(super) const EXTERNAL_ID_PREFIX: &str = "ext:";

/// What a signed asset URL from the mock grants: one asset, original access or not, until
/// `expires_at` (milliseconds since the Unix epoch).
pub(super) struct MockGrant {
    pub(super) asset_id: String,
    pub(super) original: bool,
    pub(super) expires_at: u64,
}
impl MockGrant {
    /// The grant's asset segment: `sig_` and the lowercase hex of the UTF-8 string
    /// `{assetId}.{1|0}.{expiresAt}`. Every SDK's mock writes it the same way. It is readable,
    /// not signed, as the mock has no secret to keep.
    fn encode(&self) -> String {
        let text = format!(
            "{}.{}.{}",
            self.asset_id,
            u8::from(self.original),
            self.expires_at
        );
        let hex: String = text.bytes().map(|byte| format!("{byte:02x}")).collect();
        format!("sig_{hex}")
    }
    /// Reads a grant segment, or `None` for one the mock didn't sign.
    pub(super) fn decode(segment: &str) -> Option<Self> {
        let hex = segment.strip_prefix("sig_")?;
        if hex.is_empty()
            || hex.len() % 2 != 0
            || !hex
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
        {
            return None;
        }
        let bytes = (0..hex.len())
            .step_by(2)
            .map(|index| u8::from_str_radix(&hex[index..index + 2], 16).ok())
            .collect::<Option<Vec<u8>>>()?;
        let text = String::from_utf8(bytes).ok()?;
        let (rest, expires_at) = text.rsplit_once('.')?;
        let (asset_id, original) = rest.rsplit_once('.')?;
        if asset_id.is_empty()
            || expires_at.is_empty()
            || !expires_at.bytes().all(|byte| byte.is_ascii_digit())
        {
            return None;
        }
        let original = match original {
            "1" => true,
            "0" => false,
            _ => return None,
        };
        Some(Self {
            asset_id: asset_id.to_owned(),
            original,
            expires_at: expires_at.parse().ok()?,
        })
    }
}

/// Percent-encodes like JavaScript's `encodeURIComponent`.
fn encode_component(value: &str) -> String {
    value
        .bytes()
        .map(|byte| {
            if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
                (byte as char).to_string()
            } else {
                format!("%{byte:02X}")
            }
        })
        .collect()
}

/// Where the API's signed URL for each resource ends.
const SIGNED_RESOURCE_PATHS: [(&str, &str); 7] = [
    ("original", "original"),
    ("rendered", "rendered"),
    ("preview", "preview"),
    ("placeholder", "placeholder"),
    ("hls", "hls/index.m3u8"),
    ("embed", "embed"),
    ("info", "info"),
];

impl Backend {
    /// Signs an asset URL like the API (`POST /projects/:projectId/signed-asset-urls`): a grant to
    /// one asset, by ID or external ID, until it expires, ending in the resource it was signed for
    /// and serving the original only when signed for it. Only the mock's CDN accepts the grant.
    pub(super) fn sign_asset_url(&self, body: Map<String, Value>, now: u64) -> Outcome<Value> {
        // Like the API's schema, it takes only these fields, and none of them takes null.
        const FIELDS: [&str; 4] = ["assetId", "externalId", "expiresIn", "resource"];
        if let Some(unknown) = body.keys().find(|key| !FIELDS.contains(&key.as_str())) {
            return Err(validation("unknown-field", unknown));
        }
        for key in FIELDS {
            if body.get(key).is_some_and(Value::is_null) {
                return Err(validation("invalid-type", key));
            }
        }
        let (asset_id, external_id) = (body.get("assetId"), body.get("externalId"));
        if asset_id.is_some() == external_id.is_some() {
            let mut failure = fail(
                ErrorCode::InvalidRequest,
                "Send either assetId or externalId",
            );
            failure.details = json!({
                "issues": [{"path": "", "message": "Send either assetId or externalId", "code": "custom"}],
            });
            return Err(failure);
        }
        for (key, value) in [("assetId", asset_id), ("externalId", external_id)] {
            if value.is_some_and(|value| !value.is_string()) {
                return Err(validation("invalid-type", key));
            }
        }
        let expires_in = match body.get("expiresIn") {
            None => DEFAULT_SIGNED_URL_EXPIRES_IN as f64,
            Some(value) => match value.as_f64() {
                Some(seconds) if seconds.fract() == 0.0 => seconds,
                _ => return Err(validation("invalid-type", "expiresIn")),
            },
        };
        if expires_in < 1.0 {
            return Err(validation("too-small", "expiresIn"));
        }
        if expires_in > MAX_SIGNED_URL_EXPIRES_IN as f64 {
            return Err(validation("too-big", "expiresIn"));
        }
        let resource_path = match body.get("resource") {
            None => None,
            Some(value) => Some(
                SIGNED_RESOURCE_PATHS
                    .iter()
                    .find(|(name, _)| Some(*name) == value.as_str())
                    .ok_or_else(|| validation("invalid-value", "resource"))?,
            ),
        };
        let original = resource_path.is_some_and(|(name, _)| *name == "original");
        let project = self.options.project_id.as_str();
        let asset =
            match external_id {
                Some(external_id) => self.storage.assets.values().find(|asset| {
                    asset["projectId"] == project && asset["externalId"] == *external_id
                }),
                None => self.owned(&self.storage.assets, text(asset_id.unwrap_or(&Value::Null))),
            }
            .ok_or_else(|| fail(ErrorCode::AssetNotFound, "Asset not found"))?;
        if !asset["content"]["safetyHold"].is_null() {
            let mut failure = fail(ErrorCode::AssetHeld, "This asset is under a safety hold");
            failure.details = json!({ "hold": "safety" });
            return Err(failure);
        }
        let expires_at = now + expires_in as u64 * 1000;
        let grant = MockGrant {
            asset_id: text(&asset["id"]).to_owned(),
            original,
            expires_at,
        };
        let url = format!(
            "{}/assets/{}/{}{}",
            self.options.cdn_base_url,
            encode_component(project),
            grant.encode(),
            resource_path.map_or(String::new(), |(_, path)| format!("/{path}"))
        );
        Ok(json!({"url": url, "expiresAt": expires_at}))
    }
}

/// Whether the CDN withholds an asset that is still being moderated, like the CDN
/// (AssetAvailability.ts): while the project's `blockUnmoderatedAssets` setting is on, a queued
/// or processing asset is not available.
pub(super) fn withheld_unmoderated(asset: &Value, settings: &Value) -> bool {
    settings["blockUnmoderatedAssets"] == true
        && matches!(
            text(&asset["classification"]["status"]),
            "queued" | "processing"
        )
}

/// How strict a moderation status is: `allowed` (or none) 0, then the regional statuses in order.
fn strictness(status: &str) -> usize {
    REGIONAL_STATUSES
        .iter()
        .position(|known| *known == status)
        .map_or(0, |index| index + 1)
}

/// Why the CDN refuses a viewer an asset for their region.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum RegionalRefusal {
    /// The asset's outcome depends on the region and the viewer claims name none.
    RegionRequired,
    /// A regional outcome blocks or purges the asset for the viewer's region.
    NotAvailable,
}
impl RegionalRefusal {
    pub(super) fn response(self) -> super::MockResponse {
        match self {
            Self::RegionRequired => custom(
                "viewer/region-required",
                403,
                "This asset needs the viewer's region",
            ),
            Self::NotAvailable => custom("asset/not-available", 403, "Asset is not available"),
        }
        .response()
    }
}

/// The moderation status in force for the viewer the claims describe, like the CDN: a decision's
/// regional outcomes (`classification.moderation.regions`) in a jurisdiction the project serves
/// apply to viewers whose `region` claim falls under it (a country's own, or `EU` for an EU member
/// country), and the strictest one stricter than the asset's own status wins. An asset with such
/// an outcome needs the claim. A refused viewer gets the reason instead.
pub(super) fn viewer_status<'a>(
    asset: &'a Value,
    settings: &Value,
    claims: &Value,
) -> Result<&'a str, RegionalRefusal> {
    let moderation = &asset["classification"]["moderation"];
    let base = text(&moderation["decision"]);
    // A project serves every jurisdiction except the optional ones it opted out of.
    let opted_out = settings["optOutJurisdictions"].as_array();
    let served = |region: &str| {
        !OPTIONAL_JURISDICTIONS.contains(&region)
            || !opted_out
                .into_iter()
                .flatten()
                .any(|opted_out| opted_out == region)
    };
    let stricter: Vec<(&str, &str)> = moderation["regions"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|entry| (text(&entry["region"]), text(&entry["status"])))
        .filter(|(region, status)| served(region) && strictness(status) > strictness(base))
        .collect();
    if stricter.is_empty() {
        return Ok(base);
    }
    let Some(viewer) = claims["region"].as_str() else {
        return Err(RegionalRefusal::RegionRequired);
    };
    let in_eu = EU_COUNTRIES.contains(&viewer);
    let strictest = stricter
        .into_iter()
        .filter(|(region, _)| *region == viewer || (*region == "EU" && in_eu))
        .map(|(_, status)| status)
        .max_by_key(|status| strictness(status));
    match strictest {
        Some("blocked" | "purged") => Err(RegionalRefusal::NotAvailable),
        Some(status) => Ok(status),
        None => Ok(base),
    }
}

/// The info resource, like the CDN's (AssetInfo.ts): the allowlisted fields and whether the
/// viewer the claims describe can see the content, decided as the other resources decide it. A
/// private asset's info needs a grant or an API key with `assets:download`.
pub(super) fn serve_info(
    asset: &Value,
    authorised: bool,
    q: &HashMap<String, String>,
    settings: &Value,
) -> super::MockResponse {
    let private = asset["visibility"] != "public";
    if private && !authorised {
        return custom("asset/not-found", 404, "Asset not found").response();
    }
    let claims = match q.get("viewerClaims") {
        None => Value::Null,
        Some(raw) => match serde_json::from_str::<Value>(raw) {
            Ok(claims) => claims,
            Err(_) => {
                return fail(ErrorCode::InvalidViewerClaims, "Invalid viewer claims").response()
            }
        },
    };
    let content = &asset["content"];
    let classification = &asset["classification"];
    let status = text(&classification["moderation"]["decision"]);
    let restricted = private || status == "blocked" || status == "purged";
    if restricted && !authorised {
        return custom("asset/not-available", 403, "Asset is not available").response();
    }
    let availability = if !content["safetyHold"].is_null()
        || asset["upload"]["status"] == "uploading"
        || status == "blocked"
        || status == "purged"
        || classification["status"] == "failed"
        || withheld_unmoderated(asset, settings)
        || content["status"] == "removed"
    {
        "unavailable"
    } else {
        match viewer_status(asset, settings, &claims) {
            Err(_) => "unavailable",
            Ok("age-restricted") if claims["ageConfirmed"] != true => "age-restricted",
            Ok(_) => "available",
        }
    };
    let info = json!({
        "id": asset["id"], "projectId": asset["projectId"], "type": asset["type"],
        "externalUrl": asset["externalUrl"],
        "content": {
            "format": content["format"], "width": content["width"], "height": content["height"],
            "durationSeconds": content["durationSeconds"], "pageCount": content["pageCount"],
            "rendered": content["rendered"], "preview": content["preview"], "hls": content["hls"],
        },
        "availability": availability,
    });
    let cache = if restricted {
        "private, no-store"
    } else {
        "public, no-cache"
    };
    cdn_response(
        info.to_string().into_bytes(),
        &[
            ("content-type", "application/json".into()),
            ("cache-control", cache.into()),
            ("cache-tag", format!("asset-{}", text(&asset["id"]))),
        ],
    )
}
