package calmlenstest

// Replays testdata/text-links.json (packages/sdk-contract/mockTextLinks.ts): the links the API's
// own link detection found in each text, which the mock lists for a text asset.

import (
	"reflect"
	"testing"

	"calmlens.com/go/calmlens/internal/fixtures"
)

func TestTextLinksMatchTheAPI(t *testing.T) {
	cases := fixtures.Read[struct {
		Cases []struct {
			Text  string   `json:"text"`
			Links []string `json:"links"`
		} `json:"cases"`
	}](t, "text-links.json").Cases
	if len(cases) == 0 {
		t.Fatal("text-links.json has no cases")
	}
	for _, c := range cases {
		if got := textLinks(c.Text); !reflect.DeepEqual(got, c.Links) {
			t.Errorf("textLinks(%q) = %q, want %q", c.Text, got, c.Links)
		}
	}
}
