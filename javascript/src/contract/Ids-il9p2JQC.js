import { n as metaStore, r as __commonJSMin, t as createMetaType } from "./esm-EXxDXn3p.js";
import { t as ASSET_ID_REGION_CODES } from "./DataRegion-D0DeZ7K6.js";
import * as zod from "zod";
(/* @__PURE__ */ __commonJSMin(((exports, module) => {
	const CHARS_GLOBAL_BACKSLASH_SUPPORTED_RX = /[\0\b\t\n\r\x1a"'\\]/g;
	const CHARS_ESCAPE_BACKSLASH_SUPPORTED_MAP = {
		"\0": "\\0",
		"\b": "\\b",
		"	": "\\t",
		"\n": "\\n",
		"\r": "\\r",
		"": "\\Z",
		"\"": "\\\"",
		"'": "\\'",
		"\\": "\\\\"
	};
	/**
	* Escapes the given string to protect against SQL injection attacks.
	*
	* By default it assumes that backslashes are not supported as they are not part of the standard SQL spec.
	* Quoting from the [SQLlite web site](https://sqlite.org/lang_expr.html):
	*
	* > C-style escapes using the backslash character are not supported because they are not standard SQL.
	*
	* This means three things:
	*
	* - backslashes and double quotes `"` are not escaped by default
	* - single quotes are escaped via `''` instead of `\'`
	* - your sql engine should throw an error when encountering a backslash escape
	*   as part of a string, unless it is a literal backslash, i.e. `'backslash: \\'`.
	*
	* It is recommended to set the `backslashSupported` option `true` if your SQL
	* engine supports it. In that case backslash sequences are escaped and single
	* and double quotes are escaped via a backslash, i.e. `'\''`.
	*
	* @param {String} val the original string to be used in a SQL query
	* @param {Object} $0 opts
	* @param {Boolean} [$0.backslashSupported = false] if `true` backslashes are supported
	* @returns {String} the original string escaped wrapped in single quotes, i.e. `'mystring'`
	*/
	function escapeString(val, opts) {
		if (val == null) throw new Error("Need to pass a valid string");
		opts = opts || {};
		if (!!!opts.backslashSupported) return "'" + val.replace(/'/g, "''") + "'";
		const charsRx = CHARS_GLOBAL_BACKSLASH_SUPPORTED_RX;
		const charsEscapeMap = CHARS_ESCAPE_BACKSLASH_SUPPORTED_MAP;
		var chunkIndex = charsRx.lastIndex = 0;
		var escapedVal = "";
		var match;
		while (match = charsRx.exec(val)) {
			escapedVal += val.slice(chunkIndex, match.index) + charsEscapeMap[match[0]];
			chunkIndex = charsRx.lastIndex;
		}
		if (chunkIndex === 0) return "'" + val + "'";
		if (chunkIndex < val.length) return "'" + escapedVal + val.slice(chunkIndex) + "'";
		return "'" + escapedVal + "'";
	}
	module.exports = escapeString;
})))();
// packages/zodbase/src/ZodUtils.ts
const isZodTypeExtends = (type, zodType) => {
	if (type instanceof zodType) return type;
	if (type.def.type === "union") {
		for (const option of type.def.options) if (isZodTypeExtends(option, zodType)) return option;
		return false;
	}
	const rootType = type.def.innerType ?? type.def.in;
	if (rootType) return isZodTypeExtends(rootType, zodType);
	return false;
};
createMetaType({
	id: "foreignKey",
	check: (type) => {
		if (isZodTypeExtends(type, zod.ZodString) || isZodTypeExtends(type, zod.ZodNumber)) return { success: true };
		return {
			success: false,
			message: "Foreign key must be a string or number"
		};
	}
});
createMetaType({
	id: "primaryKey",
	check: (type) => {
		if (isZodTypeExtends(type, zod.ZodString) || isZodTypeExtends(type, zod.ZodNumber)) return { success: true };
		return {
			success: false,
			message: "Primary key must be a string or number"
		};
	}
});
createMetaType({ id: "updatedAt" });
createMetaType({ id: "monotonicTimestamp" });
createMetaType({ id: "backfill" });
createMetaType({ id: "computed" });
// packages/zodbase/src/index.browser.ts
const noop = () => {};
const primaryKey = noop;
const updatedAt = noop;
// packages/shared/src/Ids.ts
/**
* The prefix of every kind of object customers can see, so an ID says what it identifies:
* `proj_8fK2mQx7Lp4NvB3tRz9Y` is a project. Rows that never leave the backend (usage meters, upload
* token uses, retained variants, terms acceptances, notices) keep their own internal IDs.
*/
const ID_PREFIXES = {
	organisation: "org",
	project: "proj",
	asset: "asset",
	folder: "fldr",
	lens: "lens",
	apiKey: "key",
	uploader: "upl",
	connector: "conn",
	connectorDelivery: "dlv",
	hashList: "hl",
	hashListEntry: "hle",
	policy: "pol",
	event: "evt",
	user: "user",
	member: "mem",
	invitation: "inv",
	transfer: "xfer",
	assetBatch: "batch",
	ticket: "tkt",
	ticketMessage: "msg",
	humanReview: "rev",
	appeal: "apl",
	safetyHold: "hold",
	creditPurchase: "cp",
	oauthClient: "oac",
	waitlistEntry: "wl",
	site: "site",
	commentThread: "cthr",
	comment: "cmt",
	commenter: "cmtr",
	commentImport: "cimp",
	customDomain: "dom",
	connection: "cnx"
};
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const ID_BODY = `[0-9A-Za-z]{20}`;
const ID_PREFIX_VALUES = new Set(Object.values(ID_PREFIXES));
const patterns = /* @__PURE__ */ new Map();
/** Matches one ID with `prefix`, or any registered prefix when none is given. */
const idPattern = (prefix) => {
	const key = prefix ?? "";
	let pattern = patterns.get(key);
	if (!pattern) {
		const prefixes = prefix ? prefix : [...ID_PREFIX_VALUES].join("|");
		pattern = new RegExp(`^(?:${prefixes})_${ID_BODY}$`);
		patterns.set(key, pattern);
	}
	return pattern;
};
/** Base62 characters from a CSPRNG, without modulo bias (bytes 248-255 are redrawn). */
const randomBase62 = (length) => {
	let result = "";
	while (result.length < length) {
		const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
		for (const byte of bytes) {
			if (byte >= 248) continue;
			result += ALPHABET[byte % 62];
			if (result.length === length) break;
		}
	}
	return result;
};
/**
* A new random ID, such as `newId("proj")` → `proj_8fK2mQx7Lp4NvB3tRz9Y`. Assets take theirs from
* `newAssetId`, which names their region.
*/
const newId = (prefix) => `${prefix}_${randomBase62(20)}`;
/**
* A new asset ID for an asset that lives in `region`: its first character after `asset_` is the
* region's code (`ASSET_ID_REGION_CODES`), then 19 random characters (about 113 bits).
*/
const newAssetId = (region) => `asset_${ASSET_ID_REGION_CODES[region]}${randomBase62(19)}`;
/** Whether `value` is an ID with `prefix` (or with any registered prefix). */
const isId = (value, prefix) => typeof value === "string" && idPattern(prefix).test(value);
/** Example IDs for docs, OpenAPI and SDK fixtures: fixed, so generated output stays stable. */
const EXAMPLE_IDS = {
	org: "org_3hQ7tLk2Vb9XpR4mWc8N",
	proj: "proj_8fK2mQx7Lp4NvB3tRz9Y",
	asset: "asset_e5Gm2Rk8XqT3wLp9VbN4",
	fldr: "fldr_7Nc4Wq2Lm8Xt5Rk9Bv3P",
	lens: "lens_2Xr9Lp4Vm7Qk3Tb8Nw5C",
	key: "key_9Pt3Wm6Rk2Lx8Qv4Nb7C",
	upl: "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P",
	conn: "conn_6Rb2Xk9Lm4Qt7Wp3Nv8C",
	dlv: "dlv_3Vm8Qk2Xt7Lp9Rb4Nw6C",
	hl: "hl_5Xk3Rm9Lq2Vt8Wb4Np7C",
	hle: "hle_8Qm4Xk2Rt9Lv3Wb7Np5C",
	pol: "pol_2Wk7Rm4Xq9Lt3Vb8Np6C",
	evt: "evt_7Lm3Xq8Rk2Vt9Wb4Np5C",
	user: "user_4Rk9Xm2Lq7Vt3Wb8Np6C",
	mem: "mem_9Xm4Rk7Lq2Vt8Wb3Np5C",
	inv: "inv_3Qk8Xm2Rt9Lv4Wb7Np6C",
	xfer: "xfer_6Lq2Xm8Rk4Vt9Wb3Np7C",
	batch: "batch_5Rt8Xm3Lq9Vk2Wb7Np4C",
	tkt: "tkt_6Xm2Rk9Lq4Vt7Wb3Np8C",
	msg: "msg_2Rk7Xm4Lq9Vt3Wb8Np5C",
	rev: "rev_8Xm3Rk2Lq7Vt9Wb4Np6C",
	apl: "apl_4Qk9Xm7Rt2Lv8Wb3Np5C",
	hold: "hold_3Rk8Xm2Lq7Vt4Wb9Np5C",
	cp: "cp_9Qk4Xm7Rt3Lv8Wb2Np6C",
	oac: "oac_5Xm9Rk3Lq2Vt7Wb4Np8C",
	wl: "wl_2Qk7Xm4Rt9Lv3Wb8Np5C",
	site: "site_7Wb3Xm9Rk2Lq4Vt8Np6C",
	cthr: "cthr_4Np8Xm2Rk7Lq9Vt3Wb5C",
	cmt: "cmt_9Vt2Xm7Rk4Lq3Wb8Np6C",
	cmtr: "cmtr_3Lq8Xm4Rk9Vt2Wb7Np5C",
	cimp: "cimp_6Rk2Xm9Lq4Vt7Wb3Np8C",
	dom: "dom_8Vt4Xm2Rk9Lq7Wb3Np5C",
	cnx: "cnx_5Rk8Xm3Lq7Vt2Wb9Np4C"
};
/**
* A string field holding an ID with `prefix`: a string schema with a pattern, so OpenAPI and the
* docs show the pattern and the example. Parsed values are typed `string`, not `Id<P>`: typing
* every stored model's IDs by prefix is a separate change (it surfaces about a thousand call sites
* across the packages that build records from plain strings).
*/
const idField = (prefix) => zod.string().regex(idPattern(prefix), { message: `Must be a valid ID: "${prefix}_" followed by 20 letters or digits` }).meta({ examples: [EXAMPLE_IDS[prefix]] });
/** The primary key of a table whose rows have IDs with `prefix`. */
const primaryIdField = (prefix) => idField(prefix).meta({
	...metaStore([primaryKey()]),
	examples: [EXAMPLE_IDS[prefix]]
});
export { newId as a, newAssetId as i, idField as n, primaryIdField as o, isId as r, updatedAt as s, EXAMPLE_IDS as t };
