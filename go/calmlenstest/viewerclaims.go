package calmlenstest

import (
	"encoding/json"
	"net/url"
	"strings"
)

// viewerCountries are the ISO 3166-1 alpha-2 countries a viewer's region claim can be, as the
// CDN's schema lists them (packages/shared/src/Jurisdiction.ts): EU is not a viewer country.
var viewerCountries = func() map[string]bool {
	countries := map[string]bool{}
	for _, code := range strings.Fields("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW") {
		countries[code] = true
	}
	return countries
}()

// readViewerClaims reads a request's viewerClaims as the CDN does (ViewerClaims.ts): absent, or a
// JSON object with only an optional region, one of viewerCountries, and an optional boolean
// ageConfirmed. ok is false for anything else, which the CDN refuses with viewer-claims/invalid.
func readViewerClaims(query url.Values) (claims map[string]any, ok bool) {
	claims = map[string]any{}
	if !query.Has("viewerClaims") {
		return claims, true
	}
	if json.Unmarshal([]byte(query.Get("viewerClaims")), &claims) != nil || claims == nil {
		return map[string]any{}, false
	}
	for key, value := range claims {
		switch key {
		case "region":
			if region, isText := value.(string); !isText || !viewerCountries[region] {
				return claims, false
			}
		case "ageConfirmed":
			if _, isBool := value.(bool); !isBool {
				return claims, false
			}
		default:
			return claims, false
		}
	}
	return claims, true
}
