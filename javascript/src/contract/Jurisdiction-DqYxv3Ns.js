import { t as lazySchema } from "./LazySchema-BKMpWIaF.js";
import * as z from "zod";
// packages/shared/src/Jurisdiction.ts
/**
* Jurisdictions with legal rules, all of which apply to every project. A jurisdiction that requires
* a reliable age check for age-restricted content has the `verified` standard.
*/
const JURISDICTIONS = {
	global: {
		name: "Global",
		ageCheckStandard: "any"
	},
	DE: {
		name: "Germany",
		ageCheckStandard: "verified"
	},
	AT: {
		name: "Austria",
		ageCheckStandard: "any"
	},
	FR: {
		name: "France",
		ageCheckStandard: "verified"
	},
	GB: {
		name: "United Kingdom",
		ageCheckStandard: "verified"
	},
	AU: {
		name: "Australia",
		ageCheckStandard: "verified"
	},
	BR: {
		name: "Brazil",
		ageCheckStandard: "verified"
	}
};
const JURISDICTION_SCHEMA = /* @__PURE__ */ lazySchema(() => z.enum(Object.keys(JURISDICTIONS)));
/** The jurisdictions every project serves, in catalogue order. */
const LEGAL_JURISDICTIONS = Object.keys(JURISDICTIONS);
const SERVED_JURISDICTIONS_SCHEMA = /* @__PURE__ */ lazySchema(() => JURISDICTION_SCHEMA.array().min(1).refine((regions) => regions.includes("global") && new Set(regions).size === regions.length, { message: "jurisdiction/global-required-or-duplicate" }));
const COUNTRIES = new Set("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" "));
const VIEWER_REGION_SCHEMA = /* @__PURE__ */ lazySchema(() => z.enum([...COUNTRIES]).describe("Viewer's ISO 3166-1 alpha-2 country, supplied by your integration; not the proxy server's country."));
/** Customer assertions used only for this CDN request. */
const VIEWER_CLAIMS_SCHEMA = /* @__PURE__ */ lazySchema(() => z.object({
	region: VIEWER_REGION_SCHEMA.optional().describe("Viewer country. Defaults to the country of the connection reaching CalmLens; proxies should forward the viewer country explicitly."),
	ageConfirmed: z.boolean().optional().describe("Your platform's confirmation that the viewer passed its age check, so age-restricted content may be delivered. Defaults to false. Your platform confirms the viewer's age. Viewer claims are assertions from your application; CalmLens doesn't verify them. To restrict who can load an age-restricted asset, make it private and issue signed URLs only to viewers who passed your age check.")
}).strict());
export { VIEWER_CLAIMS_SCHEMA as i, LEGAL_JURISDICTIONS as n, SERVED_JURISDICTIONS_SCHEMA as r, JURISDICTION_SCHEMA as t };
