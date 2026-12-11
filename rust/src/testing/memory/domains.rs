//! Custom domains in the in-memory API, as the API keeps them (CustomDomains.ts). The mock has no
//! edge provider: a new domain waits for its DNS record (`pending-dns`) and is never checked, so
//! it stays there. Deleting a site leaves its domains alone, as the API does.
use super::comments::{is_id, reject_unknown_keys};
use super::{fail, query_validation, unknown_route, validation, Backend, IssueCode, Outcome};
use crate::error::ErrorCode;
use regex_lite::Regex;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::OnceLock;

/// The most custom domains a project has (`CUSTOM_DOMAINS_MAX_PER_PROJECT`).
const CUSTOM_DOMAINS_MAX_PER_PROJECT: usize = 10;
/// The longest hostname the API takes.
const HOSTNAME_MAX_LENGTH: usize = 253;
/// CalmLens's own domain, which no customer can claim, nor any of its subdomains.
const CALMLENS_DOMAIN: &str = "calmlens.com";
/// What every domain's CNAME record points to (CustomDomains.ts, `customDomainCnameTarget`).
const CNAME_TARGET: &str = "domains.calmlens.com";

const DOMAIN_CREATE_KEYS: [&str; 3] = ["hostname", "siteId", "cloudinaryPaths"];
const DOMAIN_UPDATE_KEYS: [&str; 2] = ["siteId", "cloudinaryPaths"];

/// The mock's custom domains, oldest first.
#[derive(Default)]
pub(super) struct Domains {
    domains: Vec<Value>,
}

/// A custom domain's hostname, trimmed and lowercased: a subdomain of up to 253 characters,
/// ending in an alphabetic top-level domain, that isn't one of CalmLens's own.
fn check_hostname(value: Option<&Value>) -> Outcome<String> {
    static HOSTNAME: OnceLock<Regex> = OnceLock::new();
    let Some(text) = value.and_then(Value::as_str) else {
        return Err(validation(IssueCode::InvalidType, "hostname", value));
    };
    let hostname = text.trim().to_lowercase();
    let sent = Value::from(hostname.as_str());
    if hostname.encode_utf16().count() > HOSTNAME_MAX_LENGTH {
        return Err(validation(IssueCode::TooBig, "hostname", Some(&sent)));
    }
    let pattern = HOSTNAME.get_or_init(|| {
        Regex::new(r"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}$")
            .expect("a valid pattern")
    });
    if !pattern.is_match(&hostname) {
        return Err(validation(
            IssueCode::InvalidFormat,
            "hostname",
            Some(&sent),
        ));
    }
    if hostname == CALMLENS_DOMAIN || hostname.ends_with(&format!(".{CALMLENS_DOMAIN}")) {
        return Err(validation(IssueCode::InvalidValue, "hostname", Some(&sent)));
    }
    Ok(hostname)
}

/// A body's `siteId`: a site ID, or `null` for the project as a whole; `None` when left out.
fn check_site_id(value: Option<&Value>) -> Outcome<Option<Value>> {
    match value {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(Value::Null)),
        Some(Value::String(id)) if is_id(id, "site") => Ok(Some(id.as_str().into())),
        Some(Value::String(_)) => Err(validation(IssueCode::InvalidFormat, "siteId", value)),
        Some(_) => Err(validation(IssueCode::InvalidType, "siteId", value)),
    }
}

/// A body's `cloudinaryPaths`: a boolean; `None` when left out.
fn check_cloudinary_paths(value: Option<&Value>) -> Outcome<Option<bool>> {
    match value {
        None => Ok(None),
        Some(Value::Bool(paths)) => Ok(Some(*paths)),
        Some(_) => Err(validation(IssueCode::InvalidType, "cloudinaryPaths", value)),
    }
}

impl Backend {
    fn domain_index(&self, domain_id: &str) -> Outcome<usize> {
        let project = self.options.project_id.as_str();
        self.domains
            .domains
            .iter()
            .position(|domain| domain["id"] == domain_id && domain["projectId"] == project)
            .ok_or_else(|| fail(ErrorCode::CustomDomainNotFound, "Custom domain not found"))
    }

    /// `GET /projects/:projectId/domains`: newest first, or only a site's with `siteId`.
    pub(super) fn list_domains(&self, q: &HashMap<String, String>) -> Outcome<Value> {
        let size = Self::cursor_page_size(q, &["siteId"])?;
        let site_id = q.get("siteId");
        if let Some(site_id) = site_id.filter(|site_id| !is_id(site_id, "site")) {
            return Err(query_validation(
                IssueCode::InvalidFormat,
                "siteId",
                Some(site_id),
            ));
        }
        let project = self.options.project_id.as_str();
        let domains = self
            .domains
            .domains
            .iter()
            .filter(|domain| domain["projectId"] == project)
            .filter(|domain| site_id.is_none_or(|site_id| domain["siteId"] == site_id.as_str()))
            .collect();
        let scope = format!("domains:{project}:{}", site_id.map_or("", String::as_str));
        self.newest_first_page(domains, q, &scope, size, |_, domain| domain.clone())
    }

    /// `POST /projects/:projectId/domains`: the site must be the project's, the 11th domain is
    /// `custom-domain/limit-reached` and a hostname already added is
    /// `custom-domain/hostname-taken`.
    pub(super) fn create_domain(&mut self, body: Map<String, Value>, now: u64) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &DOMAIN_CREATE_KEYS)?;
        let hostname = check_hostname(body.get("hostname"))?;
        let site_id = check_site_id(body.get("siteId"))?.unwrap_or(Value::Null);
        let cloudinary_paths = check_cloudinary_paths(body.get("cloudinaryPaths"))?;
        if let Some(site_id) = site_id.as_str() {
            self.site_index(site_id)?;
        }
        let project = self.options.project_id.clone();
        let count = self
            .domains
            .domains
            .iter()
            .filter(|domain| domain["projectId"] == project.as_str())
            .count();
        if count >= CUSTOM_DOMAINS_MAX_PER_PROJECT {
            let mut failure = fail(
                ErrorCode::CustomDomainLimitReached,
                "This project has the most custom domains it can have",
            );
            failure.details = json!({ "limit": CUSTOM_DOMAINS_MAX_PER_PROJECT });
            return Err(failure);
        }
        if self
            .domains
            .domains
            .iter()
            .any(|domain| domain["hostname"] == hostname.as_str())
        {
            let mut failure = fail(
                ErrorCode::CustomDomainHostnameTaken,
                "This hostname is already added to a CalmLens project",
            );
            failure.details = json!({ "hostname": hostname });
            return Err(failure);
        }
        let id = self.create_id("dom");
        let domain = json!({
            "id": id,
            "projectId": project,
            "siteId": site_id,
            "hostname": hostname,
            "status": "pending-dns",
            "verificationRecord": {
                "type": "TXT",
                "name": format!("_calmlens-verification.{hostname}"),
                "value": format!("calmlens-verification={id}"),
            },
            "dnsRecord": { "type": "CNAME", "name": hostname, "value": CNAME_TARGET },
            "problems": [],
            "cloudinaryPaths": cloudinary_paths.unwrap_or(false),
            "checkedAt": null,
            "createdAt": now,
            "updatedAt": now,
        });
        self.domains.domains.push(domain.clone());
        Ok(domain)
    }

    /// `/domains/:domainId`: retrieve, update or delete one of the project's domains.
    pub(super) fn domain_route(
        &mut self,
        method: &str,
        domain_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        match method {
            "GET" => Ok(self.domains.domains[self.domain_index(domain_id)?].clone()),
            "PATCH" => self.update_domain(domain_id, body, now),
            "DELETE" => {
                let index = self.domain_index(domain_id)?;
                self.domains.domains.remove(index);
                Ok(json!({}))
            }
            _ => Err(unknown_route()),
        }
    }

    /// `PATCH /domains/:domainId`: changes only what the body holds; `siteId: null` clears it.
    fn update_domain(
        &mut self,
        domain_id: &str,
        body: Map<String, Value>,
        now: u64,
    ) -> Outcome<Value> {
        reject_unknown_keys(&body, "", &DOMAIN_UPDATE_KEYS)?;
        let site_id = check_site_id(body.get("siteId"))?;
        let cloudinary_paths = check_cloudinary_paths(body.get("cloudinaryPaths"))?;
        let index = self.domain_index(domain_id)?;
        if let Some(site_id) = site_id.as_ref().and_then(Value::as_str) {
            self.site_index(site_id)?;
        }
        let domain = &mut self.domains.domains[index];
        if let Some(site_id) = site_id {
            domain["siteId"] = site_id;
        }
        if let Some(cloudinary_paths) = cloudinary_paths {
            domain["cloudinaryPaths"] = cloudinary_paths.into();
        }
        domain["updatedAt"] = now.into();
        Ok(domain.clone())
    }
}
