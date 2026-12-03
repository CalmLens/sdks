package calmlenstest

import (
	"context"
	"fmt"
	"net/http"
	"strings"
)

// externalIDPrefix starts the asset segment of a URL that names the asset by its external ID.
const externalIDPrefix = "ext:"

// escapeComponent percent-encodes like encodeURIComponent.
func escapeComponent(value string) string {
	var out strings.Builder
	for _, b := range []byte(value) {
		if b >= 'a' && b <= 'z' || b >= 'A' && b <= 'Z' || b >= '0' && b <= '9' || strings.IndexByte("-_.!~*'()", b) >= 0 {
			out.WriteByte(b)
		} else {
			fmt.Fprintf(&out, "%%%02X", b)
		}
	}
	return out.String()
}

// FetchCDN fetches a mock CDN URL as a browser would, with a GET and without the API key: a
// signed URL from CDN.SignAssetURL, or a public one from
// CDN.GetAssetURL. Without a grant, a private asset answers 404 asset/not-found whatever its state,
// including its placeholder and info. The request is recorded like any other. The caller must close the
// body.
func (m *MockServerClient) FetchCDN(ctx context.Context, url string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	return transport{m}.RoundTrip(req)
}
