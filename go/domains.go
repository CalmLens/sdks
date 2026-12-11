package calmlens

import (
	"context"
	"encoding/json"
)

// ---- Custom domains -------------------------------------------------------------------------

// CustomDomainStatus is where a custom domain is in its setup.
type CustomDomainStatus string

// Custom domain statuses.
const (
	// CustomDomainStatusPendingDNS waits for the TXT record that proves the hostname is yours,
	// then for the CNAME record to point it at CalmLens.
	CustomDomainStatusPendingDNS CustomDomainStatus = "pending-dns"
	// CustomDomainStatusPendingCertificate waits for the domain's certificate to be issued.
	CustomDomainStatusPendingCertificate CustomDomainStatus = "pending-certificate"
	// CustomDomainStatusActive serves the project's assets.
	CustomDomainStatusActive CustomDomainStatus = "active"
	// CustomDomainStatusFailed couldn't complete verification or its certificate; Problems says
	// why.
	CustomDomainStatusFailed CustomDomainStatus = "failed"
)

// DNSRecordType is the type of a DNS record to add.
type DNSRecordType string

// DNS record types.
const (
	DNSRecordTypeCNAME DNSRecordType = "CNAME"
	DNSRecordTypeTXT   DNSRecordType = "TXT"
)

// CustomDomainDNSRecord is a DNS record to add at the domain's DNS provider.
type CustomDomainDNSRecord struct {
	responseJSON
	Type DNSRecordType `json:"type"`
	// Name is the record's name.
	Name string `json:"name"`
	// Value is the record's value.
	Value string `json:"value"`
}

// CustomDomain is a hostname of your own, such as "images.example.com", that serves the
// project's assets. Add its VerificationRecord and DNSRecord at your DNS provider; nothing is
// served until the TXT record is found, and it becomes active once the hostname points at
// CalmLens and its certificate is issued.
type CustomDomain struct {
	responseJSON
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	// SiteID is the site the domain belongs to, or nil for the project as a whole.
	SiteID   *string            `json:"siteId"`
	Hostname string             `json:"hostname"`
	Status   CustomDomainStatus `json:"status"`
	// DNSRecord is the CNAME record that points the hostname at CalmLens.
	DNSRecord CustomDomainDNSRecord `json:"dnsRecord"`
	// VerificationRecord is the TXT record that proves the hostname is yours. A domain whose
	// record isn't found within 3 days is removed. Keep it in place.
	VerificationRecord CustomDomainDNSRecord `json:"verificationRecord"`
	// Problems are what is holding up verification or the certificate; empty when nothing is.
	Problems []string `json:"problems"`
	// CloudinaryPaths is whether the domain also serves Cloudinary-style delivery paths
	// (/image/upload/w_400/folder/name.jpg), finding each asset by its external ID.
	CloudinaryPaths bool `json:"cloudinaryPaths"`
	// CheckedAt is when the domain's status was last checked, in unix milliseconds.
	CheckedAt *int64 `json:"checkedAt"`
	CreatedAt int64  `json:"createdAt"`
	UpdatedAt *int64 `json:"updatedAt"`
	APIResource
}

// CustomDomainPage is one page of a project's custom domains.
type CustomDomainPage struct {
	responseJSON
	Items      []CustomDomain `json:"items"`
	HasMore    bool           `json:"hasMore"`
	NextCursor *string        `json:"nextCursor"`
	APIResource
}

// ListDomainsOptions selects a page of a project's custom domains, newest first. SiteID keeps
// only that site's domains. Cursor is the previous page's NextCursor; PageSize is 1 to 100 (0
// for the API's default of 50).
type ListDomainsOptions struct {
	Cursor   string `json:"cursor,omitempty"`
	PageSize int    `json:"pageSize,omitempty"`
	SiteID   string `json:"siteId,omitempty"`
	Params   `json:"-"`
}

// CreateDomainOptions adds a custom domain. Hostname is a subdomain such as
// "images.example.com"; apex domains can't have the CNAME record it needs. SiteID makes it a
// site's domain (nil for the project as a whole), and CloudinaryPaths also serves
// Cloudinary-style delivery paths (false when nil).
type CreateDomainOptions struct {
	Hostname        string  `json:"hostname"`
	SiteID          *string `json:"siteId,omitempty"`
	CloudinaryPaths *bool   `json:"cloudinaryPaths,omitempty"`
	Params          `json:"-"`
}

// DomainIDOptions identifies a custom domain.
type DomainIDOptions struct {
	DomainID string
	Params   `json:"-"`
}

// UpdateDomainOptions changes a custom domain. Fields left unset are unchanged;
// calmlens.Null clears SiteID, making it the project's domain as a whole.
type UpdateDomainOptions struct {
	DomainID        string        `json:"domainId"`
	SiteID          Patch[string] `json:"siteId"`
	CloudinaryPaths *bool         `json:"cloudinaryPaths"`
	Params          `json:"-"`
}

// MarshalJSON encodes the request body: only the fields that are set, without DomainID.
func (o UpdateDomainOptions) MarshalJSON() ([]byte, error) {
	body := map[string]any{}
	o.SiteID.put(body, "siteId")
	if o.CloudinaryPaths != nil {
		body["cloudinaryPaths"] = *o.CloudinaryPaths
	}
	return json.Marshal(body)
}

// DomainsService manages the project's custom domains: hostnames of your own that serve its
// assets.
type DomainsService struct{ c *ServerClient }

// List returns one page of the project's custom domains, newest first. Use ListAll to iterate
// over every page.
func (s *DomainsService) List(ctx context.Context, options ListDomainsOptions) (*CustomDomainPage, error) {
	ctx, paramsErr := withCall(ctx, "domains.list", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	params, err := query(options)
	if err != nil {
		return nil, err
	}
	var result CustomDomainPage
	if err := s.c.request(ctx, "GET", s.c.project("domains"), params, nil, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Create adds a domain of your own to serve the project's assets from. Add the returned
// DNSRecord at your DNS provider; the domain becomes active once it points at CalmLens and its
// certificate is issued. A project has up to 10 custom domains.
func (s *DomainsService) Create(ctx context.Context, options CreateDomainOptions) (*CustomDomain, error) {
	ctx, paramsErr := withCall(ctx, "domains.create", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	var result CustomDomain
	if err := s.c.request(ctx, "POST", s.c.project("domains"), nil, options, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

// Retrieve returns a custom domain with its current status.
func (s *DomainsService) Retrieve(ctx context.Context, options DomainIDOptions) (*CustomDomain, error) {
	ctx, paramsErr := withCall(ctx, "domains.retrieve", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.domainRequest(ctx, "GET", options.DomainID, nil)
}

// Update changes a custom domain's site, or whether it serves Cloudinary-style paths.
func (s *DomainsService) Update(ctx context.Context, options UpdateDomainOptions) (*CustomDomain, error) {
	ctx, paramsErr := withCall(ctx, "domains.update", options.Params)
	if paramsErr != nil {
		return nil, paramsErr
	}
	return s.domainRequest(ctx, "PATCH", options.DomainID, options)
}

// Delete stops serving assets from a custom domain and removes its certificate. Links on the
// domain stop working; the assets stay.
func (s *DomainsService) Delete(ctx context.Context, options DomainIDOptions) error {
	ctx, paramsErr := withCall(ctx, "domains.delete", options.Params)
	if paramsErr != nil {
		return paramsErr
	}
	path, err := resourcePath("domains", options.DomainID, "")
	if err != nil {
		return err
	}
	return s.c.request(ctx, "DELETE", path, nil, nil, nil)
}

func (s *DomainsService) domainRequest(ctx context.Context, method, id string, body any) (*CustomDomain, error) {
	path, err := resourcePath("domains", id, "")
	if err != nil {
		return nil, err
	}
	var result CustomDomain
	if err = s.c.request(ctx, method, path, nil, body, &result); err != nil {
		return nil, err
	}
	return &result, nil
}
