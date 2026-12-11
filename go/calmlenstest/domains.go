package calmlenstest

import (
	"net/url"
	"regexp"
	"strings"

	"calmlens.com/go/calmlens"
)

// ---- Custom domains -------------------------------------------------------------------------
// Domains live in memory, as CustomDomains.ts keeps them. The mock has no edge provider: a new
// domain waits for its DNS record (pending-dns) and is never checked, so it stays there.

const (
	// customDomainsMaxPerProject is the API's limit (CUSTOM_DOMAINS_MAX_PER_PROJECT).
	customDomainsMaxPerProject = 10
	// domainHostnameMaxLength is the longest hostname the API takes.
	domainHostnameMaxLength = 253
	// domainCNAMETarget is what every domain's CNAME record points to (customDomainCnameTarget).
	domainCNAMETarget = "domains.calmlens.com"
	// calmLensDomain is CalmLens's own domain, which no customer can claim.
	calmLensDomain = "calmlens.com"
)

var (
	// domainHostname is a custom domain's hostname: a subdomain, ending in an alphabetic
	// top-level domain (CustomDomain.ts).
	domainHostname = regexp.MustCompile(`^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}$`)
	siteIDValue    = regexp.MustCompile(`^site_[0-9A-Za-z]{20}$`)

	domainCreateKeys = []string{"hostname", "siteId", "cloudinaryPaths"}
	domainUpdateKeys = []string{"siteId", "cloudinaryPaths"}
)

// checkDomainHostname checks a custom domain's hostname, returning it trimmed and lowercased: a
// subdomain of up to 253 characters that isn't one of CalmLens's own.
func checkDomainHostname(value any) (string, error) {
	hostname, ok := value.(string)
	if !ok {
		return "", validation("validation/invalid-type", "hostname", value)
	}
	normalized := strings.ToLower(strings.TrimSpace(hostname))
	switch {
	case utf16Length(normalized) > domainHostnameMaxLength:
		return "", validation("validation/too-big", "hostname", normalized)
	case !domainHostname.MatchString(normalized):
		return "", validation("validation/invalid-format", "hostname", normalized)
	case normalized == calmLensDomain || strings.HasSuffix(normalized, "."+calmLensDomain):
		return "", validation("validation/invalid-value", "hostname", normalized)
	}
	return normalized, nil
}

// checkDomainSiteID checks a body's siteId: a site ID, or null for the project as a whole.
func checkDomainSiteID(value any) error {
	if value == absent || value == nil {
		return nil
	}
	siteID, ok := value.(string)
	if !ok {
		return validation("validation/invalid-type", "siteId", value)
	}
	if !siteIDValue.MatchString(siteID) {
		return validation("validation/invalid-format", "siteId", siteID)
	}
	return nil
}

func checkDomainCloudinaryPaths(value any) error {
	if _, ok := value.(bool); !ok && value != absent {
		return validation("validation/invalid-type", "cloudinaryPaths", value)
	}
	return nil
}

func (m *MockServerClient) findDomain(id string) (calmlens.JSON, error) {
	domain := m.domains[id]
	if domain == nil {
		return nil, fail(calmlens.CodeCustomDomainNotFound)
	}
	return domain, nil
}

// listDomains pages the project's custom domains, newest first, or only a site's with siteId.
func (m *MockServerClient) listDomains(q url.Values) (any, error) {
	size, err := cursorPageQuery(q, "siteId")
	if err != nil {
		return nil, err
	}
	siteID := q.Get("siteId")
	if q.Has("siteId") && !siteIDValue.MatchString(siteID) {
		return nil, validation("validation/invalid-format", "siteId", siteID)
	}
	items := []calmlens.JSON{}
	for _, domain := range m.domains {
		if !q.Has("siteId") || domain["siteId"] == siteID {
			items = append(items, domain)
		}
	}
	return keysetPage(items, newestFirstOrdering, q.Get("cursor"), "domains:"+m.options.ProjectID+":"+siteID, size)
}

// createDomain adds a custom domain like the API: the site must be the project's, the 11th
// domain is custom-domain/limit-reached and a hostname already added is
// custom-domain/hostname-taken.
func (m *MockServerClient) createDomain(body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", domainCreateKeys); err != nil {
		return nil, err
	}
	hostname, err := checkDomainHostname(field(body, "hostname"))
	if err != nil {
		return nil, err
	}
	siteID := field(body, "siteId")
	if err = checkDomainSiteID(siteID); err != nil {
		return nil, err
	}
	cloudinaryPaths := field(body, "cloudinaryPaths")
	if err = checkDomainCloudinaryPaths(cloudinaryPaths); err != nil {
		return nil, err
	}
	if id, ok := siteID.(string); ok {
		if _, err = m.findSite(id); err != nil {
			return nil, err
		}
	} else {
		siteID = nil
	}
	if len(m.domains) >= customDomainsMaxPerProject {
		return nil, failWith(calmlens.CodeCustomDomainLimitReached, calmlens.JSON{"limit": customDomainsMaxPerProject})
	}
	for _, domain := range m.domains {
		if domain["hostname"] == hostname {
			return nil, failWith(calmlens.CodeCustomDomainHostnameTaken, calmlens.JSON{"hostname": hostname})
		}
	}
	if cloudinaryPaths == absent {
		cloudinaryPaths = false
	}
	id := m.options.CreateID("dom")
	// The mock has no DNS to look in, so the domain never leaves pending-dns.
	domain := calmlens.JSON{
		"id": id, "projectId": m.options.ProjectID, "siteId": siteID, "hostname": hostname,
		"status": "pending-dns", "dnsRecord": calmlens.JSON{"type": "CNAME", "name": hostname, "value": domainCNAMETarget},
		"verificationRecord": calmlens.JSON{"type": "TXT", "name": "_calmlens-verification." + hostname, "value": "calmlens-verification=" + id},
		"problems":           []any{}, "cloudinaryPaths": cloudinaryPaths, "checkedAt": nil, "createdAt": now, "updatedAt": now,
	}
	m.domains[text(domain["id"])] = domain
	return domain, nil
}

func (m *MockServerClient) domainRoute(method, id, suffix string, body calmlens.JSON, now int64) (any, error) {
	switch {
	case method == "GET" && suffix == "":
		return m.findDomain(id)
	case method == "PATCH" && suffix == "":
		return m.updateDomain(id, body, now)
	case method == "DELETE" && suffix == "":
		if _, err := m.findDomain(id); err != nil {
			return nil, err
		}
		delete(m.domains, id)
		return calmlens.JSON{}, nil
	}
	return nil, errUnknownRoute
}

// updateDomain changes only what the body holds; siteId null clears it.
func (m *MockServerClient) updateDomain(id string, body calmlens.JSON, now int64) (any, error) {
	if err := rejectUnknownKeys(body, "", domainUpdateKeys); err != nil {
		return nil, err
	}
	siteID := field(body, "siteId")
	if err := checkDomainSiteID(siteID); err != nil {
		return nil, err
	}
	cloudinaryPaths := field(body, "cloudinaryPaths")
	if err := checkDomainCloudinaryPaths(cloudinaryPaths); err != nil {
		return nil, err
	}
	domain, err := m.findDomain(id)
	if err != nil {
		return nil, err
	}
	if id, ok := siteID.(string); ok {
		if _, err = m.findSite(id); err != nil {
			return nil, err
		}
	}
	if siteID != absent {
		domain["siteId"] = siteID
	}
	if cloudinaryPaths != absent {
		domain["cloudinaryPaths"] = cloudinaryPaths
	}
	domain["updatedAt"] = now
	return domain, nil
}

// failWith is fail with the error's details.
func failWith(code calmlens.ErrorCode, details calmlens.JSON) error {
	err := fail(code).(*apiError)
	err.details = details
	return err
}
