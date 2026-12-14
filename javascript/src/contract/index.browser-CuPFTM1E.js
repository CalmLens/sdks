import { r as __commonJSMin, t as createMetaType } from "./esm-EXxDXn3p.js";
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
export { updatedAt as n, primaryKey as t };
