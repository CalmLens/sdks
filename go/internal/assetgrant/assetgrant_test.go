package assetgrant

import "testing"

// The tokens packages/shared/src/AssetUrlSigning.ts signAssetGrant gives for the same claims and key.
func TestSignMatchesTheSharedSigner(t *testing.T) {
	const key = "cl_test_key_0123456789abcdef"
	cases := []struct {
		claims Claims
		token  string
	}{
		{Claims{ProjectID: "proj_abc123", AssetID: "asset_XyZ789", ExpiresAt: 1796330109104}, "sig_azEuWWdWU1J0eDI5RGl1LnRwaGw2bS4uYXNzZXRfWHlaNzg5lPcwWn4sx-omM82rqVmrog"},
		{Claims{ProjectID: "proj_abc123", ExternalID: "user/42.avatar.png", Scope: ScopeOriginal, ExpiresAt: 1796330109000}, "sig_azEuWWdWU1J0eDI5RGl1LnRwaGw2bC5vLmV4dDp1c2VyLzQyLmF2YXRhci5wbmewEfpi8AfZkEZK90V0Ksev"},
	}
	for _, c := range cases {
		if got := Sign(c.claims, key); got != c.token {
			t.Fatalf("Sign(%+v) = %s, want %s", c.claims, got, c.token)
		}
		claims, ok := Verify(c.token, c.claims.ProjectID, key)
		want := c.claims
		want.ExpiresAt = ExpirySeconds(c.claims.ExpiresAt) * 1000
		if !ok || claims != want {
			t.Fatalf("Verify(%s) = %+v, %v; want %+v", c.token, claims, ok, want)
		}
		if _, ok := Verify(c.token, "proj_other", key); ok {
			t.Fatal("a grant verified for another project")
		}
		if _, ok := Verify(c.token, c.claims.ProjectID, key+"x"); ok {
			t.Fatal("a grant verified with another key")
		}
	}
}
