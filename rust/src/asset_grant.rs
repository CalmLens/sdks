//! Asset grants signed with an API key, as `packages/shared/src/AssetUrlSigning.ts` signs them:
//! the segment of a signed asset URL that takes the asset's place. The CDN finds the key the grant
//! names among the project's keys and checks the signature against the key's stored hash.
use base64::Engine;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};

/// The prefix of a grant's token.
const TOKEN_PREFIX: &str = "sig_";
/// A key-signed grant's payload starts with this version marker.
const VERSION: &str = "k1";
/// Bytes of the HMAC-SHA256 a grant keeps: 128 bits.
const MAC_BYTES: usize = 16;
/// Bytes of the key ID: 72 bits, 12 base64url characters.
const KEY_ID_BYTES: usize = 9;
// Domain-separate these hashes and signatures from every other made with the same secret.
const KEY_ID_CONTEXT: &str = "calmlens-asset-grant-key-id:v1:";
const MAC_CONTEXT: &str = "calmlens-asset-grant-key:v1";
const TRANSFORM_GRANT_CONTEXT: &str = "calmlens-asset-grant-transform:v1";
const TRANSFORM_GRANT_HASH_BYTES: usize = 12;

/// The asset a grant names: by ID, or by the external ID it was uploaded with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum GrantAsset {
    Id(String),
    ExternalId(String),
}

/// What a grant serves of its asset.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum GrantScope {
    /// Every resource but the original.
    All,
    /// Every resource, the original too.
    Original,
    /// Only this lens's `rendered` and `preview` images.
    Lens(String),
    /// Only one resource with matching normalized transform options (`t:<hash>`).
    Transform(String),
}

impl GrantScope {
    /// The scope as a grant's payload carries it: nothing, `o`, `@<lens>`, or `t:<hash>`.
    fn encode(&self) -> String {
        match self {
            GrantScope::All => String::new(),
            GrantScope::Original => "o".into(),
            GrantScope::Lens(lens) => format!("@{lens}"),
            GrantScope::Transform(hash) => format!("t:{hash}"),
        }
    }

    /// A scope from its payload field, or `None` when it is not one: a lens as the lens API
    /// allows its identifier, or a 16-character transform hash.
    #[cfg(feature = "testing")]
    fn decode(field: &str) -> Option<GrantScope> {
        match field {
            "" => Some(GrantScope::All),
            "o" => Some(GrantScope::Original),
            _ => {
                if let Some(hash) = field.strip_prefix("t:") {
                    let valid = hash.len() == 16
                        && hash
                            .bytes()
                            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_');
                    return valid.then(|| GrantScope::Transform(hash.to_owned()));
                }
                let lens = field.strip_prefix('@')?;
                let valid = (1..=50).contains(&lens.len())
                    && lens.bytes().all(|byte| {
                        byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-'
                    });
                valid.then(|| GrantScope::Lens(lens.to_owned()))
            }
        }
    }
}

/// What a grant grants: one asset of one project, for its scope's resources, until it expires.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GrantClaims {
    pub project_id: String,
    pub asset: GrantAsset,
    pub scope: GrantScope,
    /// Milliseconds since the Unix epoch; the grant carries it rounded up to the second.
    pub expires_at: u64,
}

/// The signing secret: the lowercase hex SHA-256 of the API key, which CalmLens stores.
fn signing_secret(api_key: &str) -> String {
    hex(&Sha256::digest(api_key.as_bytes()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// The ID a grant names its key by: a hash of the key's signing secret.
fn key_id(secret: &str) -> String {
    let digest = Sha256::digest(format!("{KEY_ID_CONTEXT}{secret}").as_bytes());
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&digest[..KEY_ID_BYTES])
}

fn mac(secret: &str, project_id: &str, payload: &str) -> [u8; MAC_BYTES] {
    let mut mac =
        Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("HMAC accepts any key length");
    mac.update(format!("{MAC_CONTEXT}\n{project_id}\n{payload}").as_bytes());
    let mut truncated = [0; MAC_BYTES];
    truncated.copy_from_slice(&mac.finalize().into_bytes()[..MAC_BYTES]);
    truncated
}

/// Base 36, lowercase, as JavaScript's `Number.prototype.toString(36)` writes a whole number.
fn base36(mut value: u64) -> String {
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = Vec::new();
    loop {
        out.push(DIGITS[(value % 36) as usize]);
        value /= 36;
        if value == 0 {
            break;
        }
    }
    out.reverse();
    String::from_utf8(out).expect("ASCII digits")
}

/// Signs `claims` with `api_key` and returns the grant's token: `sig_` and the base64url of the
/// payload `k1.<key ID>.<expiry in seconds, base 36>.<scope>.<asset>` followed by its MAC, the
/// scope nothing, `o` or `@` and a lens.
pub(crate) fn sign(claims: &GrantClaims, api_key: &str) -> String {
    let secret = signing_secret(api_key);
    let asset = match &claims.asset {
        GrantAsset::Id(id) => id.clone(),
        GrantAsset::ExternalId(external_id) => format!("ext:{external_id}"),
    };
    let payload = [
        VERSION,
        &key_id(&secret),
        &base36(claims.expires_at.div_ceil(1000)),
        &claims.scope.encode(),
        &asset,
    ]
    .join(".");
    let mut signed = payload.clone().into_bytes();
    signed.extend_from_slice(&mac(&secret, &claims.project_id, &payload));
    format!(
        "{TOKEN_PREFIX}{}",
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(signed)
    )
}

/// Reads and checks a grant token for `project_id` signed with `api_key`, as the CDN does:
/// `None` when it isn't one, names another key, or its signature doesn't match. The expiry is
/// returned for the caller to check.
#[cfg(feature = "testing")]
pub(crate) fn verify(token: &str, project_id: &str, api_key: &str) -> Option<GrantClaims> {
    let encoded = token.strip_prefix(TOKEN_PREFIX)?;
    let signed = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(encoded)
        .ok()?;
    let split = signed.len().checked_sub(MAC_BYTES)?;
    let (payload, given) = signed.split_at(split);
    let payload = std::str::from_utf8(payload).ok()?;
    let mut parts = payload.splitn(5, '.');
    let (version, key, expiry, scope, asset) = (
        parts.next()?,
        parts.next()?,
        parts.next()?,
        parts.next()?,
        parts.next()?,
    );
    let secret = signing_secret(api_key);
    if version != VERSION || key != key_id(&secret) {
        return None;
    }
    let scope = GrantScope::decode(scope)?;
    if expiry.is_empty()
        || !expiry
            .bytes()
            .all(|byte| byte.is_ascii_digit() || byte.is_ascii_lowercase())
    {
        return None;
    }
    let expires_at = u64::from_str_radix(expiry, 36).ok()?.checked_mul(1000)?;
    let asset = match asset.strip_prefix("ext:") {
        Some("") => return None,
        Some(external_id) => GrantAsset::ExternalId(external_id.to_owned()),
        None if asset.starts_with("asset_") => GrantAsset::Id(asset.to_owned()),
        None => return None,
    };
    let expected = mac(&secret, project_id, payload);
    // Compare in constant time, as the CDN does.
    if given.len() != expected.len()
        || given
            .iter()
            .zip(expected)
            .fold(0, |diff, (a, b)| diff | (a ^ b))
            != 0
    {
        return None;
    }
    Some(GrantClaims {
        project_id: project_id.to_owned(),
        asset,
        scope,
        expires_at,
    })
}

/// The query parameter that carries a transform's signature.
pub(crate) const TRANSFORM_SIGNATURE_PARAM: &str = "s";
const TRANSFORM_MAC_CONTEXT: &str = "calmlens-transform:v1";
/// Bytes of the HMAC-SHA256 a transform signature keeps: 96 bits.
const TRANSFORM_MAC_BYTES: usize = 12;

/// Omits `format=` and integer `dpr` (1, 2, 3) entries from `selector`.
pub(crate) fn signed_transform_selector(selector: &str) -> String {
    selector
        .split(',')
        .filter(|entry| {
            !entry.starts_with("format=") && !matches!(*entry, "dpr=1" | "dpr=2" | "dpr=3")
        })
        .collect::<Vec<_>>()
        .join(",")
}

/// 16-char base64url hash of `(resource, signed_transform_selector(selector))` for `t:` grants.
pub(crate) fn transform_hash(resource: &str, selector: &str) -> String {
    let protected = signed_transform_selector(selector);
    let digest = Sha256::digest(
        format!("{TRANSFORM_GRANT_CONTEXT}\n{resource}\n{protected}").as_bytes(),
    );
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&digest[..TRANSFORM_GRANT_HASH_BYTES])
}

/// Signs a transform with `api_key`: the key's ID, then the first 12 bytes of an HMAC-SHA256
/// under its signing secret over the project, asset segment, resource and filtered selector, each as the
/// URL's path writes it, base64url-encoded: 28 characters. It never expires.
pub(crate) fn sign_transform(
    api_key: &str,
    project_id: &str,
    asset_segment: &str,
    resource: &str,
    selector: &str,
) -> String {
    let secret = signing_secret(api_key);
    let mut mac =
        Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("HMAC accepts any key length");
    let protected = signed_transform_selector(selector);
    mac.update(
        [
            TRANSFORM_MAC_CONTEXT,
            project_id,
            asset_segment,
            resource,
            &protected,
        ]
        .join("\n")
        .as_bytes(),
    );
    let digest = mac.finalize().into_bytes();
    format!(
        "{}{}",
        key_id(&secret),
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&digest[..TRANSFORM_MAC_BYTES])
    )
}

/// `url` with its transform signed (the [`TRANSFORM_SIGNATURE_PARAM`] query parameter): the asset
/// segment, resource and filtered selector after `/assets/{project}/`. A URL without a
/// selector is returned as it is.
pub(crate) fn sign_transformed_url(
    url: &str,
    project: &str,
    project_id: &str,
    api_key: &str,
) -> String {
    let (path, query) = url.split_once('?').unwrap_or((url, ""));
    let prefix = format!("/assets/{project}/");
    let Some(at) = path.find(&prefix) else {
        return url.to_owned();
    };
    let parts: Vec<&str> = path[at + prefix.len()..].split('/').collect();
    if parts.len() < 3 {
        return url.to_owned();
    }
    let signature = sign_transform(
        api_key,
        project_id,
        parts[0],
        parts[1],
        &parts[2..].join("/"),
    );
    let separator = if query.is_empty() { "" } else { "&" };
    format!("{path}?{query}{separator}{TRANSFORM_SIGNATURE_PARAM}={signature}")
}

#[cfg(test)]
mod tests {
    use super::*;

    const API_KEY: &str = "clsk_test_0123456789abcdefghijklmnopqrstuv";
    const PROJECT: &str = "proj_test1234567890abcd";

    // Tokens from `signAssetGrant` in packages/shared/src/AssetUrlSigning.ts with these inputs.
    #[test]
    fn signs_as_the_shared_reference_does() {
        let by_id = GrantClaims {
            project_id: PROJECT.into(),
            asset: GrantAsset::Id("asset_e5Gm2Rk8XqT3wLp9VbN4".into()),
            scope: GrantScope::All,
            expires_at: 1_767_225_600_123,
        };
        assert_eq!(
            sign(&by_id, API_KEY),
            "sig_azEuZGtGMW9iaVBKSkhxLnQ4NXMwMS4uYXNzZXRfZTVHbTJSazhYcVQzd0xwOVZiTjRD9LDa-KsXMOUjzGydcus2"
        );
        let by_external_id = GrantClaims {
            project_id: PROJECT.into(),
            asset: GrantAsset::ExternalId("posts/9.v2 ünï".into()),
            scope: GrantScope::Original,
            expires_at: 1_767_225_600_000,
        };
        assert_eq!(
            sign(&by_external_id, API_KEY),
            "sig_azEuZGtGMW9iaVBKSkhxLnQ4NXMwMC5vLmV4dDpwb3N0cy85LnYyIMO8bsOvVyAmMtBvQMNQhVhBUIpgZA"
        );
    }

    #[cfg(feature = "testing")]
    #[test]
    fn verifies_only_its_own_key_and_project() {
        let claims = GrantClaims {
            project_id: PROJECT.into(),
            asset: GrantAsset::ExternalId("a.b".into()),
            scope: GrantScope::Original,
            expires_at: 1_767_225_601_000,
        };
        let token = sign(&claims, API_KEY);
        assert_eq!(verify(&token, PROJECT, API_KEY), Some(claims));
        assert_eq!(verify(&token, "proj_other", API_KEY), None);
        assert_eq!(verify(&token, PROJECT, "clsk_test_other"), None);
    }
}
