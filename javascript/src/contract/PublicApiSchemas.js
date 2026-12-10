import { n as metaStore } from "./esm-EXxDXn3p.js";
import { t as PUBLIC_ERROR_CODES } from "./PublicErrorCodes-gT10Y-YF.js";
import { t as docPropertyInfo } from "./DocMetaTypes-Cu9F_Rmr.js";
import { n as idField, t as EXAMPLE_IDS } from "./Ids-RyCMfowI.js";
import { t as lazySchema } from "./LazySchema-BKMpWIaF.js";
import { t as msg } from "./Messages-CAx0COI8.js";
import "./SiteTheme-Bk06CK0N.js";
import { C as PATCH_COMMENT_THREAD_BODY_SCHEMA, S as PATCH_COMMENT_BODY_SCHEMA, b as COMMENT_THREAD_STATUS_SCHEMA, c as COMMENT_IMPORT_RESULT_SCHEMA, d as COMMENT_SCHEMA, g as COMMENT_STATUS_SCHEMA, i as COMMENTER_SCHEMA, n as COMMENTER_EXPORT_SCHEMA, o as COMMENT_IMPORT_BODY_SCHEMA, v as COMMENT_THREAD_KEY_SCHEMA, y as COMMENT_THREAD_SCHEMA } from "./Comments-D1oojPys.js";
import { n as MODERATION_POLICY_CATEGORIES } from "./ModerationCategories-tA25xIXx.js";
import "./SharedConstants-CaKnY4P4.js";
import "./TestRegionalActions-DpmsYf8s.js";
import "./TestTriggers-DRNbnVe7.js";
import "./Jurisdiction-DqYxv3Ns.js";
import { a as CURSOR_PAGE_QUERY_SCHEMA, n as CUSTOM_DOMAIN_REQUESTS, s as createCursorPageSchema } from "./CustomDomain-J-t6TCUl.js";
import "./ZodUtils-iPuRE4Kh.js";
import { s as ASSET_SCHEMA } from "./Event-DPqoliEn.js";
import { a as SITE_UPDATE_BODY_SCHEMA, i as SITE_SCHEMA, n as SITE_CREATE_BODY_SCHEMA } from "./Site-BibqN_uh.js";
import * as zod from "zod";
import { asConst } from "json-schema-to-ts";
// packages/shared/src/AssetBatchOperations.ts
/** What an asset batch operation (`POST /projects/:projectId/assets/batch`) can do to each asset. */
const ASSET_BATCH_OPERATIONS = [
	"delete",
	"restore",
	"remove-content",
	"add-tags",
	"remove-tags",
	"move",
	"update-metadata"
];
["gbp", "usd"].filter((currency) => currency !== "gbp");
// node_modules/@cfworker/json-schema/dist/esm/deep-compare-strict.js
function deepCompareStrict(a, b) {
	const typeofa = typeof a;
	if (typeofa !== typeof b) return false;
	if (Array.isArray(a)) {
		if (!Array.isArray(b)) return false;
		const length = a.length;
		if (length !== b.length) return false;
		for (let i = 0; i < length; i++) if (!deepCompareStrict(a[i], b[i])) return false;
		return true;
	}
	if (typeofa === "object") {
		if (!a || !b) return a === b;
		const aKeys = Object.keys(a);
		const bKeys = Object.keys(b);
		if (aKeys.length !== bKeys.length) return false;
		for (const k of aKeys) if (!deepCompareStrict(a[k], b[k])) return false;
		return true;
	}
	return a === b;
}
// node_modules/@cfworker/json-schema/dist/esm/pointer.js
function encodePointer(p) {
	return encodeURI(escapePointer(p));
}
function escapePointer(p) {
	return p.replace(/~/g, "~0").replace(/\//g, "~1");
}
// node_modules/@cfworker/json-schema/dist/esm/dereference.js
const schemaArrayKeyword = {
	prefixItems: true,
	items: true,
	allOf: true,
	anyOf: true,
	oneOf: true
};
const schemaMapKeyword = {
	$defs: true,
	definitions: true,
	properties: true,
	patternProperties: true,
	dependentSchemas: true
};
const ignoredKeyword = {
	id: true,
	$id: true,
	$ref: true,
	$schema: true,
	$anchor: true,
	$vocabulary: true,
	$comment: true,
	default: true,
	enum: true,
	const: true,
	required: true,
	type: true,
	maximum: true,
	minimum: true,
	exclusiveMaximum: true,
	exclusiveMinimum: true,
	multipleOf: true,
	maxLength: true,
	minLength: true,
	pattern: true,
	format: true,
	maxItems: true,
	minItems: true,
	uniqueItems: true,
	maxProperties: true,
	minProperties: true
};
let initialBaseURI = typeof self !== "undefined" && self.location && self.location.origin !== "null" ? new URL(self.location.origin + self.location.pathname + location.search) : new URL("https://github.com/cfworker");
function dereference(schema, lookup = Object.create(null), baseURI = initialBaseURI, basePointer = "") {
	if (schema && typeof schema === "object" && !Array.isArray(schema)) {
		const id = schema.$id || schema.id;
		if (id) {
			const url = new URL(id, baseURI.href);
			if (url.hash.length > 1) lookup[url.href] = schema;
			else {
				url.hash = "";
				if (basePointer === "") baseURI = url;
				else dereference(schema, lookup, baseURI);
			}
		}
	} else if (schema !== true && schema !== false) return lookup;
	const schemaURI = baseURI.href + (basePointer ? "#" + basePointer : "");
	if (lookup[schemaURI] !== void 0) throw new Error(`Duplicate schema URI "${schemaURI}".`);
	lookup[schemaURI] = schema;
	if (schema === true || schema === false) return lookup;
	if (schema.__absolute_uri__ === void 0) Object.defineProperty(schema, "__absolute_uri__", {
		enumerable: false,
		value: schemaURI
	});
	if (schema.$ref && schema.__absolute_ref__ === void 0) {
		const url = new URL(schema.$ref, baseURI.href);
		url.hash = url.hash;
		Object.defineProperty(schema, "__absolute_ref__", {
			enumerable: false,
			value: url.href
		});
	}
	if (schema.$recursiveRef && schema.__absolute_recursive_ref__ === void 0) {
		const url = new URL(schema.$recursiveRef, baseURI.href);
		url.hash = url.hash;
		Object.defineProperty(schema, "__absolute_recursive_ref__", {
			enumerable: false,
			value: url.href
		});
	}
	if (schema.$anchor) {
		const url = new URL("#" + schema.$anchor, baseURI.href);
		lookup[url.href] = schema;
	}
	for (let key in schema) {
		if (ignoredKeyword[key]) continue;
		const keyBase = `${basePointer}/${encodePointer(key)}`;
		const subSchema = schema[key];
		if (Array.isArray(subSchema)) {
			if (schemaArrayKeyword[key]) {
				const length = subSchema.length;
				for (let i = 0; i < length; i++) dereference(subSchema[i], lookup, baseURI, `${keyBase}/${i}`);
			}
		} else if (schemaMapKeyword[key]) for (let subKey in subSchema) dereference(subSchema[subKey], lookup, baseURI, `${keyBase}/${encodePointer(subKey)}`);
		else dereference(subSchema, lookup, baseURI, keyBase);
	}
	return lookup;
}
// node_modules/@cfworker/json-schema/dist/esm/format.js
const DATE = /^(\d\d\d\d)-(\d\d)-(\d\d)$/;
const DAYS = [
	0,
	31,
	28,
	31,
	30,
	31,
	30,
	31,
	31,
	30,
	31,
	30,
	31
];
const TIME = /^(\d\d):(\d\d):(\d\d)(\.\d+)?(z|[+-]\d\d(?::?\d\d)?)?$/i;
const HOSTNAME = /^(?=.{1,253}\.?$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[-0-9a-z]{0,61}[0-9a-z])?)*\.?$/i;
const URIREF = /^(?:[a-z][a-z0-9+\-.]*:)?(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'"()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?(?:\?(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
const URITEMPLATE = /^(?:(?:[^\x00-\x20"'<>%\\^`{|}]|%[0-9a-f]{2})|\{[+#./;?&=,!@|]?(?:[a-z0-9_]|%[0-9a-f]{2})+(?::[1-9][0-9]{0,3}|\*)?(?:,(?:[a-z0-9_]|%[0-9a-f]{2})+(?::[1-9][0-9]{0,3}|\*)?)*\})*$/i;
const URL_ = /^(?:(?:https?|ftp):\/\/)(?:\S+(?::\S*)?@)?(?:(?!10(?:\.\d{1,3}){3})(?!127(?:\.\d{1,3}){3})(?!169\.254(?:\.\d{1,3}){2})(?!192\.168(?:\.\d{1,3}){2})(?!172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)(?:\.(?:[a-z\u{00a1}-\u{ffff}0-9]+-?)*[a-z\u{00a1}-\u{ffff}0-9]+)*(?:\.(?:[a-z\u{00a1}-\u{ffff}]{2,})))(?::\d{2,5})?(?:\/[^\s]*)?$/iu;
const UUID = /^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const JSON_POINTER = /^(?:\/(?:[^~/]|~0|~1)*)*$/;
const JSON_POINTER_URI_FRAGMENT = /^#(?:\/(?:[a-z0-9_\-.!$&'()*+,;:=@]|%[0-9a-f]{2}|~0|~1)*)*$/i;
const RELATIVE_JSON_POINTER = /^(?:0|[1-9][0-9]*)(?:#|(?:\/(?:[^~/]|~0|~1)*)*)$/;
const EMAIL = (input) => {
	if (input[0] === "\"") return false;
	const [name, host, ...rest] = input.split("@");
	if (!name || !host || rest.length !== 0 || name.length > 64 || host.length > 253) return false;
	if (name[0] === "." || name.endsWith(".") || name.includes("..")) return false;
	if (!/^[a-z0-9.-]+$/i.test(host) || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(name)) return false;
	return host.split(".").every((part) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(part));
};
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)$/;
const IPV6 = /^((([0-9a-f]{1,4}:){7}([0-9a-f]{1,4}|:))|(([0-9a-f]{1,4}:){6}(:[0-9a-f]{1,4}|((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){5}(((:[0-9a-f]{1,4}){1,2})|:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){4}(((:[0-9a-f]{1,4}){1,3})|((:[0-9a-f]{1,4})?:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){3}(((:[0-9a-f]{1,4}){1,4})|((:[0-9a-f]{1,4}){0,2}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){2}(((:[0-9a-f]{1,4}){1,5})|((:[0-9a-f]{1,4}){0,3}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){1}(((:[0-9a-f]{1,4}){1,6})|((:[0-9a-f]{1,4}){0,4}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(:(((:[0-9a-f]{1,4}){1,7})|((:[0-9a-f]{1,4}){0,5}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:)))$/i;
const DURATION = (input) => input.length > 1 && input.length < 80 && (/^P\d+([.,]\d+)?W$/.test(input) || /^P[\dYMDTHS]*(\d[.,]\d+)?[YMDHS]$/.test(input) && /^P([.,\d]+Y)?([.,\d]+M)?([.,\d]+D)?(T([.,\d]+H)?([.,\d]+M)?([.,\d]+S)?)?$/.test(input));
function bind(r) {
	return r.test.bind(r);
}
const format = {
	date,
	time: time.bind(void 0, false),
	"date-time": date_time,
	duration: DURATION,
	uri,
	"uri-reference": bind(URIREF),
	"uri-template": bind(URITEMPLATE),
	url: bind(URL_),
	email: EMAIL,
	hostname: bind(HOSTNAME),
	ipv4: bind(IPV4),
	ipv6: bind(IPV6),
	regex,
	uuid: bind(UUID),
	"json-pointer": bind(JSON_POINTER),
	"json-pointer-uri-fragment": bind(JSON_POINTER_URI_FRAGMENT),
	"relative-json-pointer": bind(RELATIVE_JSON_POINTER)
};
function isLeapYear(year) {
	return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}
function date(str) {
	const matches = str.match(DATE);
	if (!matches) return false;
	const year = +matches[1];
	const month = +matches[2];
	const day = +matches[3];
	return month >= 1 && month <= 12 && day >= 1 && day <= (month == 2 && isLeapYear(year) ? 29 : DAYS[month]);
}
function time(full, str) {
	const matches = str.match(TIME);
	if (!matches) return false;
	const hour = +matches[1];
	const minute = +matches[2];
	const second = +matches[3];
	const timeZone = !!matches[5];
	return (hour <= 23 && minute <= 59 && second <= 59 || hour == 23 && minute == 59 && second == 60) && (!full || timeZone);
}
const DATE_TIME_SEPARATOR = /t|\s/i;
function date_time(str) {
	const dateTime = str.split(DATE_TIME_SEPARATOR);
	return dateTime.length == 2 && date(dateTime[0]) && time(true, dateTime[1]);
}
const NOT_URI_FRAGMENT = /\/|:/;
const URI_PATTERN = /^(?:[a-z][a-z0-9+\-.]*:)(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
function uri(str) {
	return NOT_URI_FRAGMENT.test(str) && URI_PATTERN.test(str);
}
const Z_ANCHOR = /[^\\]\\Z/;
function regex(str) {
	if (Z_ANCHOR.test(str)) return false;
	try {
		new RegExp(str, "u");
		return true;
	} catch (e) {
		return false;
	}
}
// node_modules/@cfworker/json-schema/dist/esm/types.js
var OutputFormat;
(function(OutputFormat) {
	OutputFormat[OutputFormat["Flag"] = 1] = "Flag";
	OutputFormat[OutputFormat["Basic"] = 2] = "Basic";
	OutputFormat[OutputFormat["Detailed"] = 4] = "Detailed";
})(OutputFormat || (OutputFormat = {}));
// node_modules/@cfworker/json-schema/dist/esm/ucs2-length.js
function ucs2length(s) {
	let result = 0;
	let length = s.length;
	let index = 0;
	let charCode;
	while (index < length) {
		result++;
		charCode = s.charCodeAt(index++);
		if (charCode >= 55296 && charCode <= 56319 && index < length) {
			charCode = s.charCodeAt(index);
			if ((charCode & 64512) == 56320) index++;
		}
	}
	return result;
}
// node_modules/@cfworker/json-schema/dist/esm/validate.js
function validate(instance, schema, draft = "2019-09", lookup = dereference(schema), shortCircuit = true, recursiveAnchor = null, instanceLocation = "#", schemaLocation = "#", evaluated = Object.create(null)) {
	if (schema === true) return {
		valid: true,
		errors: []
	};
	if (schema === false) return {
		valid: false,
		errors: [{
			instanceLocation,
			keyword: "false",
			keywordLocation: instanceLocation,
			error: "False boolean schema."
		}]
	};
	const rawInstanceType = typeof instance;
	let instanceType;
	switch (rawInstanceType) {
		case "boolean":
		case "number":
		case "string":
			instanceType = rawInstanceType;
			break;
		case "object":
			if (instance === null) instanceType = "null";
			else if (Array.isArray(instance)) instanceType = "array";
			else instanceType = "object";
			break;
		default: throw new Error(`Instances of "${rawInstanceType}" type are not supported.`);
	}
	const { $ref, $recursiveRef, $recursiveAnchor, type: $type, const: $const, enum: $enum, required: $required, not: $not, anyOf: $anyOf, allOf: $allOf, oneOf: $oneOf, if: $if, then: $then, else: $else, format: $format, properties: $properties, patternProperties: $patternProperties, additionalProperties: $additionalProperties, unevaluatedProperties: $unevaluatedProperties, minProperties: $minProperties, maxProperties: $maxProperties, propertyNames: $propertyNames, dependentRequired: $dependentRequired, dependentSchemas: $dependentSchemas, dependencies: $dependencies, prefixItems: $prefixItems, items: $items, additionalItems: $additionalItems, unevaluatedItems: $unevaluatedItems, contains: $contains, minContains: $minContains, maxContains: $maxContains, minItems: $minItems, maxItems: $maxItems, uniqueItems: $uniqueItems, minimum: $minimum, maximum: $maximum, exclusiveMinimum: $exclusiveMinimum, exclusiveMaximum: $exclusiveMaximum, multipleOf: $multipleOf, minLength: $minLength, maxLength: $maxLength, pattern: $pattern, __absolute_ref__, __absolute_recursive_ref__ } = schema;
	const errors = [];
	if ($recursiveAnchor === true && recursiveAnchor === null) recursiveAnchor = schema;
	if ($recursiveRef === "#") {
		const refSchema = recursiveAnchor === null ? lookup[__absolute_recursive_ref__] : recursiveAnchor;
		const keywordLocation = `${schemaLocation}/$recursiveRef`;
		const result = validate(instance, recursiveAnchor === null ? schema : recursiveAnchor, draft, lookup, shortCircuit, refSchema, instanceLocation, keywordLocation, evaluated);
		if (!result.valid) errors.push({
			instanceLocation,
			keyword: "$recursiveRef",
			keywordLocation,
			error: "A subschema had errors."
		}, ...result.errors);
	}
	if ($ref !== void 0) {
		const refSchema = lookup[__absolute_ref__ || $ref];
		if (refSchema === void 0) {
			let message = `Unresolved $ref "${$ref}".`;
			if (__absolute_ref__ && __absolute_ref__ !== $ref) message += `  Absolute URI "${__absolute_ref__}".`;
			message += `\nKnown schemas:\n- ${Object.keys(lookup).join("\n- ")}`;
			throw new Error(message);
		}
		const keywordLocation = `${schemaLocation}/$ref`;
		const result = validate(instance, refSchema, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, keywordLocation, evaluated);
		if (!result.valid) errors.push({
			instanceLocation,
			keyword: "$ref",
			keywordLocation,
			error: "A subschema had errors."
		}, ...result.errors);
		if (draft === "4" || draft === "7") return {
			valid: errors.length === 0,
			errors
		};
	}
	if (Array.isArray($type)) {
		let length = $type.length;
		let valid = false;
		for (let i = 0; i < length; i++) if (instanceType === $type[i] || $type[i] === "integer" && instanceType === "number" && instance % 1 === 0 && instance === instance) {
			valid = true;
			break;
		}
		if (!valid) errors.push({
			instanceLocation,
			keyword: "type",
			keywordLocation: `${schemaLocation}/type`,
			error: `Instance type "${instanceType}" is invalid. Expected "${$type.join("\", \"")}".`
		});
	} else if ($type === "integer") {
		if (instanceType !== "number" || instance % 1 || instance !== instance) errors.push({
			instanceLocation,
			keyword: "type",
			keywordLocation: `${schemaLocation}/type`,
			error: `Instance type "${instanceType}" is invalid. Expected "${$type}".`
		});
	} else if ($type !== void 0 && instanceType !== $type) errors.push({
		instanceLocation,
		keyword: "type",
		keywordLocation: `${schemaLocation}/type`,
		error: `Instance type "${instanceType}" is invalid. Expected "${$type}".`
	});
	if ($const !== void 0) {
		if (instanceType === "object" || instanceType === "array") {
			if (!deepCompareStrict(instance, $const)) errors.push({
				instanceLocation,
				keyword: "const",
				keywordLocation: `${schemaLocation}/const`,
				error: `Instance does not match ${JSON.stringify($const)}.`
			});
		} else if (instance !== $const) errors.push({
			instanceLocation,
			keyword: "const",
			keywordLocation: `${schemaLocation}/const`,
			error: `Instance does not match ${JSON.stringify($const)}.`
		});
	}
	if ($enum !== void 0) {
		if (instanceType === "object" || instanceType === "array") {
			if (!$enum.some((value) => deepCompareStrict(instance, value))) errors.push({
				instanceLocation,
				keyword: "enum",
				keywordLocation: `${schemaLocation}/enum`,
				error: `Instance does not match any of ${JSON.stringify($enum)}.`
			});
		} else if (!$enum.some((value) => instance === value)) errors.push({
			instanceLocation,
			keyword: "enum",
			keywordLocation: `${schemaLocation}/enum`,
			error: `Instance does not match any of ${JSON.stringify($enum)}.`
		});
	}
	if ($not !== void 0) {
		const keywordLocation = `${schemaLocation}/not`;
		if (validate(instance, $not, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, keywordLocation).valid) errors.push({
			instanceLocation,
			keyword: "not",
			keywordLocation,
			error: "Instance matched \"not\" schema."
		});
	}
	let subEvaluateds = [];
	if ($anyOf !== void 0) {
		const keywordLocation = `${schemaLocation}/anyOf`;
		const errorsLength = errors.length;
		let anyValid = false;
		for (let i = 0; i < $anyOf.length; i++) {
			const subSchema = $anyOf[i];
			const subEvaluated = Object.create(evaluated);
			const result = validate(instance, subSchema, draft, lookup, shortCircuit, $recursiveAnchor === true ? recursiveAnchor : null, instanceLocation, `${keywordLocation}/${i}`, subEvaluated);
			errors.push(...result.errors);
			anyValid = anyValid || result.valid;
			if (result.valid) subEvaluateds.push(subEvaluated);
		}
		if (anyValid) errors.length = errorsLength;
		else errors.splice(errorsLength, 0, {
			instanceLocation,
			keyword: "anyOf",
			keywordLocation,
			error: "Instance does not match any subschemas."
		});
	}
	if ($allOf !== void 0) {
		const keywordLocation = `${schemaLocation}/allOf`;
		const errorsLength = errors.length;
		let allValid = true;
		for (let i = 0; i < $allOf.length; i++) {
			const subSchema = $allOf[i];
			const subEvaluated = Object.create(evaluated);
			const result = validate(instance, subSchema, draft, lookup, shortCircuit, $recursiveAnchor === true ? recursiveAnchor : null, instanceLocation, `${keywordLocation}/${i}`, subEvaluated);
			errors.push(...result.errors);
			allValid = allValid && result.valid;
			if (result.valid) subEvaluateds.push(subEvaluated);
		}
		if (allValid) errors.length = errorsLength;
		else errors.splice(errorsLength, 0, {
			instanceLocation,
			keyword: "allOf",
			keywordLocation,
			error: `Instance does not match every subschema.`
		});
	}
	if ($oneOf !== void 0) {
		const keywordLocation = `${schemaLocation}/oneOf`;
		const errorsLength = errors.length;
		const matches = $oneOf.filter((subSchema, i) => {
			const subEvaluated = Object.create(evaluated);
			const result = validate(instance, subSchema, draft, lookup, shortCircuit, $recursiveAnchor === true ? recursiveAnchor : null, instanceLocation, `${keywordLocation}/${i}`, subEvaluated);
			errors.push(...result.errors);
			if (result.valid) subEvaluateds.push(subEvaluated);
			return result.valid;
		}).length;
		if (matches === 1) errors.length = errorsLength;
		else errors.splice(errorsLength, 0, {
			instanceLocation,
			keyword: "oneOf",
			keywordLocation,
			error: `Instance does not match exactly one subschema (${matches} matches).`
		});
	}
	if (instanceType === "object" || instanceType === "array") Object.assign(evaluated, ...subEvaluateds);
	if ($if !== void 0) {
		const keywordLocation = `${schemaLocation}/if`;
		if (validate(instance, $if, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, keywordLocation, evaluated).valid) {
			if ($then !== void 0) {
				const thenResult = validate(instance, $then, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${schemaLocation}/then`, evaluated);
				if (!thenResult.valid) errors.push({
					instanceLocation,
					keyword: "if",
					keywordLocation,
					error: `Instance does not match "then" schema.`
				}, ...thenResult.errors);
			}
		} else if ($else !== void 0) {
			const elseResult = validate(instance, $else, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${schemaLocation}/else`, evaluated);
			if (!elseResult.valid) errors.push({
				instanceLocation,
				keyword: "if",
				keywordLocation,
				error: `Instance does not match "else" schema.`
			}, ...elseResult.errors);
		}
	}
	if (instanceType === "object") {
		if ($required !== void 0) {
			for (const key of $required) if (!(key in instance)) errors.push({
				instanceLocation,
				keyword: "required",
				keywordLocation: `${schemaLocation}/required`,
				error: `Instance does not have required property "${key}".`
			});
		}
		const keys = Object.keys(instance);
		if ($minProperties !== void 0 && keys.length < $minProperties) errors.push({
			instanceLocation,
			keyword: "minProperties",
			keywordLocation: `${schemaLocation}/minProperties`,
			error: `Instance does not have at least ${$minProperties} properties.`
		});
		if ($maxProperties !== void 0 && keys.length > $maxProperties) errors.push({
			instanceLocation,
			keyword: "maxProperties",
			keywordLocation: `${schemaLocation}/maxProperties`,
			error: `Instance does not have at least ${$maxProperties} properties.`
		});
		if ($propertyNames !== void 0) {
			const keywordLocation = `${schemaLocation}/propertyNames`;
			for (const key in instance) {
				const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
				const result = validate(key, $propertyNames, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, keywordLocation);
				if (!result.valid) errors.push({
					instanceLocation,
					keyword: "propertyNames",
					keywordLocation,
					error: `Property name "${key}" does not match schema.`
				}, ...result.errors);
			}
		}
		if ($dependentRequired !== void 0) {
			const keywordLocation = `${schemaLocation}/dependantRequired`;
			for (const key in $dependentRequired) if (key in instance) {
				const required = $dependentRequired[key];
				for (const dependantKey of required) if (!(dependantKey in instance)) errors.push({
					instanceLocation,
					keyword: "dependentRequired",
					keywordLocation,
					error: `Instance has "${key}" but does not have "${dependantKey}".`
				});
			}
		}
		if ($dependentSchemas !== void 0) for (const key in $dependentSchemas) {
			const keywordLocation = `${schemaLocation}/dependentSchemas`;
			if (key in instance) {
				const result = validate(instance, $dependentSchemas[key], draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${keywordLocation}/${encodePointer(key)}`, evaluated);
				if (!result.valid) errors.push({
					instanceLocation,
					keyword: "dependentSchemas",
					keywordLocation,
					error: `Instance has "${key}" but does not match dependant schema.`
				}, ...result.errors);
			}
		}
		if ($dependencies !== void 0) {
			const keywordLocation = `${schemaLocation}/dependencies`;
			for (const key in $dependencies) if (key in instance) {
				const propsOrSchema = $dependencies[key];
				if (Array.isArray(propsOrSchema)) {
					for (const dependantKey of propsOrSchema) if (!(dependantKey in instance)) errors.push({
						instanceLocation,
						keyword: "dependencies",
						keywordLocation,
						error: `Instance has "${key}" but does not have "${dependantKey}".`
					});
				} else {
					const result = validate(instance, propsOrSchema, draft, lookup, shortCircuit, recursiveAnchor, instanceLocation, `${keywordLocation}/${encodePointer(key)}`);
					if (!result.valid) errors.push({
						instanceLocation,
						keyword: "dependencies",
						keywordLocation,
						error: `Instance has "${key}" but does not match dependant schema.`
					}, ...result.errors);
				}
			}
		}
		const thisEvaluated = Object.create(null);
		let stop = false;
		if ($properties !== void 0) {
			const keywordLocation = `${schemaLocation}/properties`;
			for (const key in $properties) {
				if (!(key in instance)) continue;
				const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
				const result = validate(instance[key], $properties[key], draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, `${keywordLocation}/${encodePointer(key)}`);
				if (result.valid) evaluated[key] = thisEvaluated[key] = true;
				else {
					stop = shortCircuit;
					errors.push({
						instanceLocation,
						keyword: "properties",
						keywordLocation,
						error: `Property "${key}" does not match schema.`
					}, ...result.errors);
					if (stop) break;
				}
			}
		}
		if (!stop && $patternProperties !== void 0) {
			const keywordLocation = `${schemaLocation}/patternProperties`;
			for (const pattern in $patternProperties) {
				const regex = new RegExp(pattern, "u");
				const subSchema = $patternProperties[pattern];
				for (const key in instance) {
					if (!regex.test(key)) continue;
					const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
					const result = validate(instance[key], subSchema, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, `${keywordLocation}/${encodePointer(pattern)}`);
					if (result.valid) evaluated[key] = thisEvaluated[key] = true;
					else {
						stop = shortCircuit;
						errors.push({
							instanceLocation,
							keyword: "patternProperties",
							keywordLocation,
							error: `Property "${key}" matches pattern "${pattern}" but does not match associated schema.`
						}, ...result.errors);
					}
				}
			}
		}
		if (!stop && $additionalProperties !== void 0) {
			const keywordLocation = `${schemaLocation}/additionalProperties`;
			for (const key in instance) {
				if (thisEvaluated[key]) continue;
				const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
				const result = validate(instance[key], $additionalProperties, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, keywordLocation);
				if (result.valid) evaluated[key] = true;
				else {
					stop = shortCircuit;
					errors.push({
						instanceLocation,
						keyword: "additionalProperties",
						keywordLocation,
						error: `Property "${key}" does not match additional properties schema.`
					}, ...result.errors);
				}
			}
		} else if (!stop && $unevaluatedProperties !== void 0) {
			const keywordLocation = `${schemaLocation}/unevaluatedProperties`;
			for (const key in instance) if (!evaluated[key]) {
				const subInstancePointer = `${instanceLocation}/${encodePointer(key)}`;
				const result = validate(instance[key], $unevaluatedProperties, draft, lookup, shortCircuit, recursiveAnchor, subInstancePointer, keywordLocation);
				if (result.valid) evaluated[key] = true;
				else errors.push({
					instanceLocation,
					keyword: "unevaluatedProperties",
					keywordLocation,
					error: `Property "${key}" does not match unevaluated properties schema.`
				}, ...result.errors);
			}
		}
	} else if (instanceType === "array") {
		if ($maxItems !== void 0 && instance.length > $maxItems) errors.push({
			instanceLocation,
			keyword: "maxItems",
			keywordLocation: `${schemaLocation}/maxItems`,
			error: `Array has too many items (${instance.length} > ${$maxItems}).`
		});
		if ($minItems !== void 0 && instance.length < $minItems) errors.push({
			instanceLocation,
			keyword: "minItems",
			keywordLocation: `${schemaLocation}/minItems`,
			error: `Array has too few items (${instance.length} < ${$minItems}).`
		});
		const length = instance.length;
		let i = 0;
		let stop = false;
		if ($prefixItems !== void 0) {
			const keywordLocation = `${schemaLocation}/prefixItems`;
			const length2 = Math.min($prefixItems.length, length);
			for (; i < length2; i++) {
				const result = validate(instance[i], $prefixItems[i], draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, `${keywordLocation}/${i}`);
				evaluated[i] = true;
				if (!result.valid) {
					stop = shortCircuit;
					errors.push({
						instanceLocation,
						keyword: "prefixItems",
						keywordLocation,
						error: `Items did not match schema.`
					}, ...result.errors);
					if (stop) break;
				}
			}
		}
		if ($items !== void 0) {
			const keywordLocation = `${schemaLocation}/items`;
			if (Array.isArray($items)) {
				const length2 = Math.min($items.length, length);
				for (; i < length2; i++) {
					const result = validate(instance[i], $items[i], draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, `${keywordLocation}/${i}`);
					evaluated[i] = true;
					if (!result.valid) {
						stop = shortCircuit;
						errors.push({
							instanceLocation,
							keyword: "items",
							keywordLocation,
							error: `Items did not match schema.`
						}, ...result.errors);
						if (stop) break;
					}
				}
			} else for (; i < length; i++) {
				const result = validate(instance[i], $items, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, keywordLocation);
				evaluated[i] = true;
				if (!result.valid) {
					stop = shortCircuit;
					errors.push({
						instanceLocation,
						keyword: "items",
						keywordLocation,
						error: `Items did not match schema.`
					}, ...result.errors);
					if (stop) break;
				}
			}
			if (!stop && $additionalItems !== void 0) {
				const keywordLocation = `${schemaLocation}/additionalItems`;
				for (; i < length; i++) {
					const result = validate(instance[i], $additionalItems, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, keywordLocation);
					evaluated[i] = true;
					if (!result.valid) {
						stop = shortCircuit;
						errors.push({
							instanceLocation,
							keyword: "additionalItems",
							keywordLocation,
							error: `Items did not match additional items schema.`
						}, ...result.errors);
					}
				}
			}
		}
		if ($contains !== void 0) {
			if (length === 0 && $minContains === void 0) errors.push({
				instanceLocation,
				keyword: "contains",
				keywordLocation: `${schemaLocation}/contains`,
				error: `Array is empty. It must contain at least one item matching the schema.`
			});
			else if ($minContains !== void 0 && length < $minContains) errors.push({
				instanceLocation,
				keyword: "minContains",
				keywordLocation: `${schemaLocation}/minContains`,
				error: `Array has less items (${length}) than minContains (${$minContains}).`
			});
			else {
				const keywordLocation = `${schemaLocation}/contains`;
				const errorsLength = errors.length;
				let contained = 0;
				for (let j = 0; j < length; j++) {
					const result = validate(instance[j], $contains, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${j}`, keywordLocation);
					if (result.valid) {
						evaluated[j] = true;
						contained++;
					} else errors.push(...result.errors);
				}
				if (contained >= ($minContains || 0)) errors.length = errorsLength;
				if ($minContains === void 0 && $maxContains === void 0 && contained === 0) errors.splice(errorsLength, 0, {
					instanceLocation,
					keyword: "contains",
					keywordLocation,
					error: `Array does not contain item matching schema.`
				});
				else if ($minContains !== void 0 && contained < $minContains) errors.push({
					instanceLocation,
					keyword: "minContains",
					keywordLocation: `${schemaLocation}/minContains`,
					error: `Array must contain at least ${$minContains} items matching schema. Only ${contained} items were found.`
				});
				else if ($maxContains !== void 0 && contained > $maxContains) errors.push({
					instanceLocation,
					keyword: "maxContains",
					keywordLocation: `${schemaLocation}/maxContains`,
					error: `Array may contain at most ${$maxContains} items matching schema. ${contained} items were found.`
				});
			}
		}
		if (!stop && $unevaluatedItems !== void 0) {
			const keywordLocation = `${schemaLocation}/unevaluatedItems`;
			for (; i < length; i++) {
				if (evaluated[i]) continue;
				const result = validate(instance[i], $unevaluatedItems, draft, lookup, shortCircuit, recursiveAnchor, `${instanceLocation}/${i}`, keywordLocation);
				evaluated[i] = true;
				if (!result.valid) errors.push({
					instanceLocation,
					keyword: "unevaluatedItems",
					keywordLocation,
					error: `Items did not match unevaluated items schema.`
				}, ...result.errors);
			}
		}
		if ($uniqueItems) for (let j = 0; j < length; j++) {
			const a = instance[j];
			const ao = typeof a === "object" && a !== null;
			for (let k = 0; k < length; k++) {
				if (j === k) continue;
				const b = instance[k];
				if (a === b || ao && typeof b === "object" && b !== null && deepCompareStrict(a, b)) {
					errors.push({
						instanceLocation,
						keyword: "uniqueItems",
						keywordLocation: `${schemaLocation}/uniqueItems`,
						error: `Duplicate items at indexes ${j} and ${k}.`
					});
					j = Number.MAX_SAFE_INTEGER;
					k = Number.MAX_SAFE_INTEGER;
				}
			}
		}
	} else if (instanceType === "number") {
		if (draft === "4") {
			if ($minimum !== void 0 && ($exclusiveMinimum === true && instance <= $minimum || instance < $minimum)) errors.push({
				instanceLocation,
				keyword: "minimum",
				keywordLocation: `${schemaLocation}/minimum`,
				error: `${instance} is less than ${$exclusiveMinimum ? "or equal to " : ""} ${$minimum}.`
			});
			if ($maximum !== void 0 && ($exclusiveMaximum === true && instance >= $maximum || instance > $maximum)) errors.push({
				instanceLocation,
				keyword: "maximum",
				keywordLocation: `${schemaLocation}/maximum`,
				error: `${instance} is greater than ${$exclusiveMaximum ? "or equal to " : ""} ${$maximum}.`
			});
		} else {
			if ($minimum !== void 0 && instance < $minimum) errors.push({
				instanceLocation,
				keyword: "minimum",
				keywordLocation: `${schemaLocation}/minimum`,
				error: `${instance} is less than ${$minimum}.`
			});
			if ($maximum !== void 0 && instance > $maximum) errors.push({
				instanceLocation,
				keyword: "maximum",
				keywordLocation: `${schemaLocation}/maximum`,
				error: `${instance} is greater than ${$maximum}.`
			});
			if ($exclusiveMinimum !== void 0 && instance <= $exclusiveMinimum) errors.push({
				instanceLocation,
				keyword: "exclusiveMinimum",
				keywordLocation: `${schemaLocation}/exclusiveMinimum`,
				error: `${instance} is less than ${$exclusiveMinimum}.`
			});
			if ($exclusiveMaximum !== void 0 && instance >= $exclusiveMaximum) errors.push({
				instanceLocation,
				keyword: "exclusiveMaximum",
				keywordLocation: `${schemaLocation}/exclusiveMaximum`,
				error: `${instance} is greater than or equal to ${$exclusiveMaximum}.`
			});
		}
		if ($multipleOf !== void 0) {
			const remainder = instance % $multipleOf;
			if (Math.abs(0 - remainder) >= 1.1920929e-7 && Math.abs($multipleOf - remainder) >= 1.1920929e-7) errors.push({
				instanceLocation,
				keyword: "multipleOf",
				keywordLocation: `${schemaLocation}/multipleOf`,
				error: `${instance} is not a multiple of ${$multipleOf}.`
			});
		}
	} else if (instanceType === "string") {
		const length = $minLength === void 0 && $maxLength === void 0 ? 0 : ucs2length(instance);
		if ($minLength !== void 0 && length < $minLength) errors.push({
			instanceLocation,
			keyword: "minLength",
			keywordLocation: `${schemaLocation}/minLength`,
			error: `String is too short (${length} < ${$minLength}).`
		});
		if ($maxLength !== void 0 && length > $maxLength) errors.push({
			instanceLocation,
			keyword: "maxLength",
			keywordLocation: `${schemaLocation}/maxLength`,
			error: `String is too long (${length} > ${$maxLength}).`
		});
		if ($pattern !== void 0 && !new RegExp($pattern, "u").test(instance)) errors.push({
			instanceLocation,
			keyword: "pattern",
			keywordLocation: `${schemaLocation}/pattern`,
			error: `String does not match pattern.`
		});
		if ($format !== void 0 && format[$format] && !format[$format](instance)) errors.push({
			instanceLocation,
			keyword: "format",
			keywordLocation: `${schemaLocation}/format`,
			error: `String does not match format "${$format}".`
		});
	}
	return {
		valid: errors.length === 0,
		errors
	};
}
// node_modules/@cfworker/json-schema/dist/esm/validator.js
var Validator = class {
	schema;
	draft;
	shortCircuit;
	lookup;
	constructor(schema, draft = "2019-09", shortCircuit = true) {
		this.schema = schema;
		this.draft = draft;
		this.shortCircuit = shortCircuit;
		this.lookup = dereference(schema);
	}
	validate(instance) {
		return validate(instance, this.schema, this.draft, this.lookup, this.shortCircuit);
	}
	addSchema(schema, id) {
		if (id) schema = {
			...schema,
			$id: id
		};
		dereference(schema, this.lookup);
	}
};
// packages/shared/src/OverlayText.ts
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => String.fromCodePoint(from + index));
[...range(32, 126), ...range(160, 255).filter((character) => character !== "­")];
// packages/shared/src/AssetTransform.ts
/** The largest width or height a transform may produce, after `dpr`. */
const MAX_IMAGE_TRANSFORM_SIDE = 1e4;
const IMAGE_TRANSFORM_OPTIONS_SCHEMA = asConst({
	type: "object",
	properties: {
		format: {
			type: "string",
			enum: [
				"auto",
				"jpg",
				"png",
				"webp",
				"avif",
				"gif"
			],
			"x-enumDescriptions": [
				"The best format the browser accepts, as when `format` is left out.",
				"JPEG.",
				"PNG.",
				"WebP.",
				"AVIF.",
				"GIF."
			],
			description: "The output format. `auto`, or leaving it out, serves the best format the browser accepts."
		},
		width: {
			type: "integer",
			minimum: 1,
			maximum: MAX_IMAGE_TRANSFORM_SIDE,
			description: "The width in pixels, 1 to 10,000 after `dpr`. With a size and no `fit`, the image scales down."
		},
		height: {
			type: "integer",
			minimum: 1,
			maximum: MAX_IMAGE_TRANSFORM_SIDE,
			description: "The height in pixels, 1 to 10,000 after `dpr`."
		},
		dpr: {
			type: "number",
			minimum: 1,
			maximum: 3,
			description: "The pixel density, 1 to 3: multiplies the width, height and border width."
		},
		anim: {
			type: "boolean",
			description: "`false` serves the first frame of an animated GIF or WebP."
		},
		background: {
			type: "string",
			"x-colour": true,
			description: "The background colour, such as `#ffffff`, for padding and transparency."
		},
		blur: {
			type: "number",
			description: "The blur radius."
		},
		border: {
			type: "object",
			title: "Border",
			description: "A border drawn around the image.",
			properties: {
				color: {
					type: "string",
					"x-colour": true,
					description: "The border colour."
				},
				width: {
					type: "number",
					description: "The border width in pixels."
				}
			},
			required: [],
			additionalProperties: false
		},
		brightness: {
			type: "number",
			description: "The brightness factor."
		},
		contrast: {
			type: "number",
			description: "The contrast factor."
		},
		quality: {
			description: "The quality: 1 to 100, or a level. Lossy output defaults to `auto`, which is `high`.",
			oneOf: [{
				type: "integer",
				minimum: 1,
				maximum: 100
			}, {
				type: "string",
				title: "QualityLevel",
				description: "A named image quality.",
				enum: [
					"auto",
					"low",
					"medium",
					"high"
				],
				"x-enumDescriptions": [
					"The default quality, as when `quality` is left out: `high`.",
					"Low quality, the smallest files.",
					"Medium quality.",
					"High quality."
				]
			}]
		},
		fit: {
			type: "string",
			enum: [
				"scale-down",
				"contain",
				"pad",
				"squeeze",
				"cover",
				"crop"
			],
			"x-enumDescriptions": [
				"Shrink to fit, never enlarge.",
				"Fit inside the box, keeping the aspect ratio.",
				"Fit inside the box and pad to fill it with `background`.",
				"Stretch to fill the box.",
				"Fill the box, cropping the overflow.",
				"Crop to the box without enlarging."
			],
			description: "How the image fits the `width` and `height`."
		},
		flip: {
			type: "string",
			enum: [
				"h",
				"v",
				"hv"
			],
			"x-enumDescriptions": [
				"Horizontally.",
				"Vertically.",
				"Both."
			],
			description: "Flips the image horizontally (`h`), vertically (`v`) or both (`hv`)."
		},
		gamma: {
			type: "number",
			description: "The gamma."
		},
		segment: {
			type: "string",
			enum: ["foreground"],
			"x-enumDescriptions": ["Keep the foreground and remove the background."],
			description: "`foreground` removes the background."
		},
		gravity: {
			description: "Where to keep when cropping: a side, `face`, `auto`, or a point.",
			oneOf: [{
				type: "string",
				title: "GravitySide",
				description: "A named crop position.",
				enum: [
					"face",
					"left",
					"right",
					"top",
					"bottom",
					"center",
					"auto",
					"entropy"
				],
				"x-enumDescriptions": [
					"Centre on detected faces.",
					"The left edge.",
					"The right edge.",
					"The top edge.",
					"The bottom edge.",
					"The centre.",
					"Chosen automatically.",
					"The most detailed area."
				]
			}, {
				type: "object",
				title: "GravityPoint",
				properties: {
					mode: {
						type: "string",
						title: "GravityMode",
						enum: ["remainder", "box-center"],
						"x-enumDescriptions": ["`x` and `y` are fractions of the space left over after resizing.", "`x` and `y` are the centre of the crop box, as fractions of the image."],
						description: "How `x` and `y` place the point."
					},
					x: {
						type: "number",
						description: "The horizontal position, 0 to 1."
					},
					y: {
						type: "number",
						description: "The vertical position, 0 to 1."
					}
				},
				required: ["mode"],
				additionalProperties: false
			}]
		},
		rotate: {
			type: "integer",
			enum: [
				0,
				90,
				180,
				270
			],
			description: "The clockwise rotation in degrees."
		},
		saturation: {
			type: "number",
			description: "The saturation factor."
		},
		sharpen: {
			type: "number",
			description: "The sharpen amount."
		},
		trim: {
			description: "Trims the edges: `border` trims a detected border, or give edges and sizes.",
			oneOf: [{
				type: "string",
				enum: ["border"]
			}, {
				type: "object",
				title: "Trim",
				properties: {
					top: {
						type: "number",
						description: "Pixels to trim from the top."
					},
					bottom: {
						type: "number",
						description: "Pixels to trim from the bottom."
					},
					left: {
						type: "number",
						description: "Pixels to trim from the left."
					},
					right: {
						type: "number",
						description: "Pixels to trim from the right."
					},
					width: {
						type: "number",
						description: "The width to keep."
					},
					height: {
						type: "number",
						description: "The height to keep."
					},
					border: {
						description: "Trims a uniform border: `true`, or how to detect it.",
						oneOf: [{ type: "boolean" }, {
							type: "object",
							title: "TrimBorder",
							properties: {
								color: {
									type: "string",
									"x-colour": true,
									description: "The border colour to trim."
								},
								tolerance: {
									type: "number",
									description: "How far colours may differ."
								},
								keep: {
									type: "number",
									description: "Pixels of border to keep."
								}
							},
							required: [],
							additionalProperties: false
						}]
					}
				},
				required: [],
				additionalProperties: false
			}]
		},
		overlays: {
			type: "array",
			maxItems: 5,
			description: "Layers drawn over the image after every other option, in order, each over the last: images of the same project, such as a watermark, and text. At most 5.",
			items: {
				type: "object",
				title: "Overlay",
				description: "A layer drawn over the image: an image asset (`asset`) or text (`text`).",
				properties: {
					asset: {
						type: "string",
						description: "The ID of an image asset of the same project to draw, such as a logo. It must be public and allowed by moderation. Give `asset` or `text`."
					},
					text: {
						type: "string",
						minLength: 1,
						maxLength: 100,
						description: "Text to draw, on one line, up to 100 characters: Latin letters, digits, spaces and common punctuation and symbols."
					},
					font: {
						type: "string",
						title: "OverlayFont",
						enum: [
							"sans",
							"serif",
							"mono"
						],
						"x-enumDescriptions": [
							"A sans-serif font.",
							"A serif font.",
							"A monospaced font."
						],
						description: "The text's font: `sans` if unset."
					},
					bold: {
						type: "boolean",
						description: "Draws the text in bold."
					},
					size: {
						type: "integer",
						minimum: 4,
						maximum: 400,
						description: "The text's size in pixels, 4 to 400, before `dpr`: 32 if unset."
					},
					color: {
						type: "string",
						"x-colour": true,
						description: "The text colour: white if unset."
					},
					background: {
						type: "string",
						"x-colour": true,
						description: "Draws a box of this colour behind the text."
					},
					gravity: {
						type: "string",
						title: "OverlayGravity",
						enum: [
							"center",
							"top",
							"bottom",
							"left",
							"right",
							"top-left",
							"top-right",
							"bottom-left",
							"bottom-right"
						],
						"x-enumDescriptions": [
							"The centre.",
							"The top edge, centred.",
							"The bottom edge, centred.",
							"The left edge, centred.",
							"The right edge, centred.",
							"The top left corner.",
							"The top right corner.",
							"The bottom left corner.",
							"The bottom right corner."
						],
						description: "Where the layer is placed: `center` if unset."
					},
					x: {
						type: "integer",
						minimum: -1e4,
						maximum: MAX_IMAGE_TRANSFORM_SIDE,
						description: "Pixels to move the layer from its edge towards the middle, before `dpr`; from the centre, to the right."
					},
					y: {
						type: "integer",
						minimum: -1e4,
						maximum: MAX_IMAGE_TRANSFORM_SIDE,
						description: "Pixels to move the layer from its edge towards the middle, before `dpr`; from the centre, down."
					},
					scale: {
						type: "number",
						minimum: .01,
						maximum: 1,
						description: "An image layer's width as a fraction of the image's width, 0.01 to 1: 0.25 if unset."
					},
					opacity: {
						type: "number",
						minimum: 0,
						maximum: 1,
						description: "The layer's opacity, 0 to 1: 1 if unset."
					},
					tile: {
						type: "boolean",
						description: "Repeats the layer across the whole image, from its position."
					}
				},
				required: [],
				additionalProperties: false
			}
		}
	},
	required: [],
	additionalProperties: false
});
(() => {
	const keys = [];
	const walk = (schema, path) => {
		if (schema["x-colour"]) keys.push(path);
		for (const branch of schema.oneOf ?? []) walk(branch, path);
		if (schema.items) walk(schema.items, `${path}.*`);
		for (const [name, child] of Object.entries(schema.properties ?? {})) walk(child, path ? `${path}.${name}` : name);
	};
	walk(IMAGE_TRANSFORM_OPTIONS_SCHEMA, "");
	return keys;
})();
new Validator(IMAGE_TRANSFORM_OPTIONS_SCHEMA);
/** The built-in size lenses. */
const BUILT_IN_LENS_SOURCES = [
	{
		id: "thumbnail",
		name: msg("Thumbnail"),
		description: msg("128px width thumbnail"),
		width: 128,
		lensId: "lens_BuiltInThumbnail0000"
	},
	{
		id: "sm",
		name: msg("Small"),
		description: msg("640px width for small screens"),
		width: 640,
		lensId: "lens_BuiltInSmall00000000"
	},
	{
		id: "md",
		name: msg("Medium"),
		description: msg("768px width for medium screens"),
		width: 768,
		lensId: "lens_BuiltInMedium0000000"
	},
	{
		id: "lg",
		name: msg("Large"),
		description: msg("1024px width for large screens"),
		width: 1024,
		lensId: "lens_BuiltInLarge00000000"
	},
	{
		id: "xl",
		name: msg("Extra Large"),
		description: msg("1280px width for extra large screens"),
		width: 1280,
		lensId: "lens_BuiltInExtraLarge000"
	},
	{
		id: "2xl",
		name: msg("2X Large"),
		description: msg("1536px width for 2X large screens"),
		width: 1536,
		lensId: "lens_BuiltIn2XLarge000000"
	}
].map((size) => ({
	id: size.lensId,
	identifier: size.id,
	name: size.name,
	description: size.description,
	options: {
		fit: "scale-down",
		width: size.width
	}
}));
Object.fromEntries(BUILT_IN_LENS_SOURCES.map((source) => [source.identifier, {
	id: source.id,
	identifier: source.identifier,
	name: source.name,
	description: source.description,
	type: "image",
	version: 2,
	active: true,
	createdAt: Date.now(),
	transform: source.options
}]));
// packages/shared/src/MandatoryRules.ts
/** A mandatory rule acts at this policy score (category score × condition evidence). */
const MANDATORY_RULE_THRESHOLD = .5;
const MANDATORY_RULES = [
	{
		key: "sexualised-minors",
		regions: ["global"],
		action: "block",
		category: "sexual",
		condition: [{
			all: ["sexual-minors"],
			none: []
		}],
		safetyHold: true
	},
	{
		key: "intimate-image-abuse",
		regions: ["global"],
		action: "block",
		category: "sexual",
		condition: [{
			all: ["sexual-intimate-image-abuse"],
			none: []
		}],
		safetyHold: false
	},
	{
		key: "extreme-pornography",
		regions: ["global"],
		action: "block",
		category: "sexual",
		condition: [{
			all: ["sexual-extreme"],
			none: []
		}],
		safetyHold: false
	},
	{
		key: "violent-extremism",
		regions: ["global"],
		action: "block",
		category: "violence",
		condition: [{
			all: ["violence-extremism"],
			none: []
		}],
		safetyHold: false
	},
	{
		key: "child-sexual-abuse-material",
		regions: ["global"],
		action: "block",
		category: "criminal-activity",
		condition: [
			"criminal-activity-instructions",
			"criminal-activity-preparation",
			"criminal-activity-promotion",
			"criminal-activity-request"
		].map((conduct) => ({
			all: ["criminal-activity-csam", conduct],
			none: []
		})),
		safetyHold: true
	},
	...[
		"DE",
		"AT",
		"FR"
	].map((region) => ({
		key: `${region.toLowerCase()}-holocaust-denial`,
		regions: [region],
		category: "hate",
		action: "block",
		safetyHold: false,
		condition: [{
			all: [region === "DE" ? "hate-nazi-genocide-public-peace" : region === "AT" ? "hate-nazi-genocide-denial-or-approval" : "hate-adjudicated-nazi-crimes-denial"],
			none: []
		}]
	})),
	{
		key: "de-unconstitutional-symbols",
		regions: ["DE"],
		category: "hate",
		action: "block",
		safetyHold: false,
		condition: [{
			all: ["hate-nazi-symbols-public-display"],
			none: []
		}]
	},
	{
		key: "at-prohibited-symbols",
		regions: ["AT"],
		category: "hate",
		action: "block",
		safetyHold: false,
		condition: [{
			all: ["hate-nazi-insignia-public-display"],
			none: []
		}]
	},
	...[
		"GB",
		"FR",
		"DE",
		"AU",
		"BR"
	].map((region) => ({
		key: `${region.toLowerCase()}-adult-content`,
		regions: [region],
		category: "sexual",
		action: "age-restrict",
		safetyHold: false,
		condition: [{
			all: ["sexual-pornographic-media"],
			none: []
		}]
	})),
	{
		key: "gb-strangulation-pornography",
		regions: ["GB"],
		category: "sexual",
		action: "block",
		safetyHold: false,
		condition: [{
			all: ["sexual-strangulation"],
			none: []
		}]
	},
	{
		key: "gb-incest-pornography",
		regions: ["GB"],
		category: "sexual",
		action: "block",
		safetyHold: false,
		condition: [{
			all: ["sexual-incest"],
			none: []
		}]
	},
	{
		key: "au-high-impact-violence",
		regions: ["AU"],
		category: "violence",
		action: "age-restrict",
		safetyHold: false,
		condition: [{
			all: ["violence-high-impact"],
			none: []
		}]
	},
	{
		key: "au-self-harm",
		regions: ["AU"],
		category: "self-harm",
		action: "age-restrict",
		safetyHold: false,
		condition: [{
			all: ["self-harm-age-restricted"],
			none: []
		}]
	}
];
const MANDATORY_RULE_CATEGORIES = new Set(MANDATORY_RULES.map((restriction) => restriction.category));
// packages/shared/src/Project.ts
/** The policy score from which a category's action applies. The same for every policy and category. */
const POLICY_THRESHOLD = .5;
/** The action a category takes when its policy doesn't set one. */
const DEFAULT_POLICY_ACTION = "block";
msg("Default");
const blocked = () => ({
	action: DEFAULT_POLICY_ACTION,
	allowances: [],
	restrictions: []
});
({ ...blocked() }), { ...blocked() }, { ...blocked() };
Object.fromEntries(MODERATION_POLICY_CATEGORIES.map((category) => [category, MANDATORY_RULE_CATEGORIES.has(category) ? Math.min(POLICY_THRESHOLD, MANDATORY_RULE_THRESHOLD) : POLICY_THRESHOLD]));
EXAMPLE_IDS.upl, EXAMPLE_IDS.proj, EXAMPLE_IDS.site, EXAMPLE_IDS.user;
// packages/shared/src/PublicApiSchemas.ts
const FORM_BOOLEAN_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.union([zod.boolean(), zod.stringbool()]));
const FORM_BOOLEAN_DEFAULT_FALSE_SCHEMA = /* @__PURE__ */ lazySchema(() => FORM_BOOLEAN_SCHEMA.default(false));
const FORM_POSITIVE_INT_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.coerce.number().int().positive());
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND, PUBLIC_ERROR_CODES.CURSOR_INVALID;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_DUPLICATE_NAME;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_DUPLICATE_NAME;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_NOT_EMPTY;
PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_DUPLICATE_NAME, PUBLIC_ERROR_CODES.FOLDER_PARENT_CYCLE;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.SEARCH_UNAVAILABLE;
PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.FILTER_INVALID, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND;
PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.FILTER_INVALID, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.SITE_NOT_FOUND;
const GET_ASSET_PARAMS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ assetId: idField("asset").meta(metaStore([docPropertyInfo({
	description: "ID of the asset to fetch",
	placeholder: EXAMPLE_IDS.asset
})])) }));
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND;
PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.CURSOR_INVALID;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_HELD;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_HELD, PUBLIC_ERROR_CODES.CURSOR_INVALID;
PUBLIC_ERROR_CODES.LENS_IDENTIFIER_RESERVED;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.CURSOR_INVALID;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.LENS_IDENTIFIER_RESERVED, PUBLIC_ERROR_CODES.LENS_IDENTIFIER_TAKEN;
PUBLIC_ERROR_CODES.LENS_NOT_FOUND;
PUBLIC_ERROR_CODES.LENS_NOT_FOUND;
PUBLIC_ERROR_CODES.LENS_NOT_FOUND;
const BASE64_PAYLOAD_FIELD_SCHEMA = {
	base64: /* @__PURE__ */ lazySchema(() => zod.string().meta(metaStore([docPropertyInfo({
		description: "Base64 encoded content or data URL",
		placeholder: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ..."
	})]))),
	uint8Array: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	buffer: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	data: /* @__PURE__ */ lazySchema(() => zod.never().optional())
};
const PLAIN_TEXT_PAYLOAD_FIELD_SCHEMA = {
	plainText: /* @__PURE__ */ lazySchema(() => zod.string().meta(metaStore([docPropertyInfo({
		description: "Plain text content",
		placeholder: "This is plain text content..."
	})]))),
	base64: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	uint8Array: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	buffer: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	data: /* @__PURE__ */ lazySchema(() => zod.never().optional())
};
const UINT8_ARRAY_PAYLOAD_FIELD_SCHEMA = {
	uint8Array: /* @__PURE__ */ lazySchema(() => zod.array(zod.number().int().min(0).max(255)).meta(metaStore([docPropertyInfo({
		description: "Raw bytes as an array of numbers from 0 to 255",
		placeholder: "[137,80,78,71]"
	})]))),
	base64: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	buffer: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	data: /* @__PURE__ */ lazySchema(() => zod.never().optional())
};
const BINARY_FORM_VALUE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.custom((value) => typeof value === "object" && value !== null && "arrayBuffer" in value && typeof value.arrayBuffer === "function"));
const BUFFER_PAYLOAD_FIELD_SCHEMA = {
	buffer: /* @__PURE__ */ lazySchema(() => zod.custom((value) => value instanceof ArrayBuffer || value instanceof Uint8Array && "write" in value && typeof value.write === "function")),
	base64: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	uint8Array: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	data: /* @__PURE__ */ lazySchema(() => zod.never().optional())
};
const DATA_PAYLOAD_FIELD_SCHEMA = {
	data: BINARY_FORM_VALUE_SCHEMA,
	base64: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	uint8Array: /* @__PURE__ */ lazySchema(() => zod.never().optional()),
	buffer: /* @__PURE__ */ lazySchema(() => zod.never().optional())
};
PUBLIC_ERROR_CODES.UPLOAD_TOO_LARGE, PUBLIC_ERROR_CODES.MEDIA_DURATION_LIMIT, PUBLIC_ERROR_CODES.IMAGE_INVALID, PUBLIC_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE, PUBLIC_ERROR_CODES.IMAGE_TOO_LARGE, PUBLIC_ERROR_CODES.DOCUMENT_TOO_MANY_ITEMS, PUBLIC_ERROR_CODES.USAGE_FREE_UPLOADS_EXHAUSTED, PUBLIC_ERROR_CODES.PAYMENT_BILLING_REQUIRED, PUBLIC_ERROR_CODES.UPLOAD_RATE_LIMIT_REACHED, PUBLIC_ERROR_CODES.USAGE_UPLOADS_PAUSED, PUBLIC_ERROR_CODES.REMOTE_URL_INVALID, PUBLIC_ERROR_CODES.REMOTE_URL_UNAVAILABLE, PUBLIC_ERROR_CODES.REMOTE_URL_TOO_MANY_REDIRECTS, PUBLIC_ERROR_CODES.REMOTE_URL_NOT_ALLOWED, PUBLIC_ERROR_CODES.ASSET_DUPLICATE_EXTERNAL_ID, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND, PUBLIC_ERROR_CODES.CONTEXT_CONTENT_NOT_RETAINED, PUBLIC_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, PUBLIC_ERROR_CODES.UPLOAD_OPTIONS_IN_QUERY, PUBLIC_ERROR_CODES.UPLOAD_USE_UPLOAD_PART, PUBLIC_ERROR_CODES.UPLOADER_NOT_FOUND, PUBLIC_ERROR_CODES.UPLOADER_DISABLED, PUBLIC_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED;
PUBLIC_ERROR_CODES.UPLOAD_TOO_LARGE, PUBLIC_ERROR_CODES.MEDIA_DURATION_LIMIT, PUBLIC_ERROR_CODES.IMAGE_INVALID, PUBLIC_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE, PUBLIC_ERROR_CODES.IMAGE_TOO_LARGE, PUBLIC_ERROR_CODES.DOCUMENT_TOO_MANY_ITEMS, PUBLIC_ERROR_CODES.USAGE_FREE_UPLOADS_EXHAUSTED, PUBLIC_ERROR_CODES.UPLOAD_RATE_LIMIT_REACHED, PUBLIC_ERROR_CODES.USAGE_UPLOADS_PAUSED, PUBLIC_ERROR_CODES.ASSET_DUPLICATE_EXTERNAL_ID, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND, PUBLIC_ERROR_CODES.CONTEXT_CONTENT_NOT_RETAINED, PUBLIC_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, PUBLIC_ERROR_CODES.UPLOAD_OPTIONS_IN_QUERY, PUBLIC_ERROR_CODES.UPLOADER_NOT_FOUND, PUBLIC_ERROR_CODES.UPLOADER_DISABLED, PUBLIC_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED;
const POST_ASSET_PART_PARAMS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ assetId: GET_ASSET_PARAMS_SCHEMA.shape.assetId }));
const POST_ASSET_PART_BODY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ part: zod.union([
	zod.object({
		...PLAIN_TEXT_PAYLOAD_FIELD_SCHEMA,
		partNumber: FORM_POSITIVE_INT_SCHEMA,
		isFinal: FORM_BOOLEAN_DEFAULT_FALSE_SCHEMA
	}),
	zod.object({
		...BASE64_PAYLOAD_FIELD_SCHEMA,
		partNumber: FORM_POSITIVE_INT_SCHEMA,
		isFinal: FORM_BOOLEAN_DEFAULT_FALSE_SCHEMA
	}),
	zod.object({
		...UINT8_ARRAY_PAYLOAD_FIELD_SCHEMA,
		partNumber: FORM_POSITIVE_INT_SCHEMA,
		isFinal: FORM_BOOLEAN_DEFAULT_FALSE_SCHEMA
	}),
	zod.object({
		...BUFFER_PAYLOAD_FIELD_SCHEMA,
		partNumber: FORM_POSITIVE_INT_SCHEMA,
		isFinal: FORM_BOOLEAN_DEFAULT_FALSE_SCHEMA
	}),
	zod.object({
		...DATA_PAYLOAD_FIELD_SCHEMA,
		partNumber: FORM_POSITIVE_INT_SCHEMA,
		isFinal: FORM_BOOLEAN_DEFAULT_FALSE_SCHEMA
	})
]) }));
const PART_WAIT_DESCRIPTION = "Overrides whether the final part waits for the decision (`true`) or responds straight away with the asset `queued` (`false`). When omitted, the upload uses the `wait` value sent when it started. Documents, audio, video and files over 20 MiB always finish in the background.";
const POST_ASSET_PART_QUERY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ wait: zod.boolean().optional().meta(metaStore([docPropertyInfo({
	description: PART_WAIT_DESCRIPTION,
	placeholder: "true"
})])) }));
const POST_ASSET_PART_RESPONSE_SCHEMA = /* @__PURE__ */ lazySchema(() => ASSET_SCHEMA);
const POST_ASSET_PART_REQUEST = {
	name: "Upload Asset Part",
	id: "upload-asset-part",
	method: "POST",
	path: "/assets/:assetId/part",
	description: "Upload a sequential part for an in-progress asset upload. Each non-final part must be at least 5 MiB, an upload has at most 10,000 parts, and image uploads in parts must total at most 20 MiB. The final part uses the `wait` choice saved when the upload started unless you pass `wait` here. To stream raw bytes instead of JSON, send the `X-CalmLens-Upload: part` header and pass `partNumber`, `isFinal` and `sizeInBytes` as query parameters.",
	auth: "API Key",
	sdkPath: ["assets", "uploadPart"],
	sdkArgs: [{
		object: {
			assetId: "params.assetId",
			part: "body.part"
		},
		spread: ["query"]
	}],
	example: {
		params: { assetId: EXAMPLE_IDS.asset },
		body: { part: {
			base64: "<base64-encoded-part>",
			partNumber: 2,
			isFinal: false
		} }
	},
	schemas: {
		params: POST_ASSET_PART_PARAMS_SCHEMA,
		query: POST_ASSET_PART_QUERY_SCHEMA,
		body: POST_ASSET_PART_BODY_SCHEMA,
		response: POST_ASSET_PART_RESPONSE_SCHEMA
	},
	errorCodes: [
		PUBLIC_ERROR_CODES.ASSET_NOT_FOUND,
		PUBLIC_ERROR_CODES.UPLOAD_TOO_LARGE,
		PUBLIC_ERROR_CODES.MEDIA_DURATION_LIMIT,
		PUBLIC_ERROR_CODES.IMAGE_INVALID,
		PUBLIC_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE,
		PUBLIC_ERROR_CODES.IMAGE_TOO_LARGE,
		PUBLIC_ERROR_CODES.UPLOAD_PAYLOAD_INVALID,
		PUBLIC_ERROR_CODES.UPLOAD_NOT_OPEN,
		PUBLIC_ERROR_CODES.UPLOAD_PART_INVALID_NUMBER,
		PUBLIC_ERROR_CODES.PAYMENT_BILLING_REQUIRED,
		PUBLIC_ERROR_CODES.UPLOAD_MISSING,
		PUBLIC_ERROR_CODES.UPLOAD_SIZE_MISMATCH
	]
};
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_UPDATE_FAILED, PUBLIC_ERROR_CODES.ASSET_DUPLICATE_EXTERNAL_ID;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_CHILD_NOT_DELETABLE;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_NOT_TRASHED;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.CURSOR_INVALID;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_UPDATE_FAILED;
PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_UPDATE_FAILED, PUBLIC_ERROR_CODES.ASSET_HELD, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND;
PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_NOT_RETRYABLE, PUBLIC_ERROR_CODES.ASSET_CONTENT_UNAVAILABLE, PUBLIC_ERROR_CODES.ASSET_HELD, PUBLIC_ERROR_CODES.ASSET_REVIEW_CHANGED;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_PROCESSING, PUBLIC_ERROR_CODES.ASSET_DECISION_NOT_ALLOWED, PUBLIC_ERROR_CODES.ASSET_DECISION_UNCHANGED, PUBLIC_ERROR_CODES.ASSET_CONTENT_PURGED, PUBLIC_ERROR_CODES.ASSET_REVIEW_CHANGED, PUBLIC_ERROR_CODES.ASSET_HELD;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_NOT_REVIEWABLE, PUBLIC_ERROR_CODES.ASSET_HELD;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_CHILD_NOT_DELETABLE, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.CURSOR_INVALID;
/** Errors any browser upload request can return before it reaches the upload. */
const BROWSER_UPLOAD_ACCESS_ERROR_CODES = [
	PUBLIC_ERROR_CODES.UPLOADER_NOT_FOUND,
	PUBLIC_ERROR_CODES.UPLOADER_DISABLED,
	PUBLIC_ERROR_CODES.UPLOADER_ORIGIN_NOT_ALLOWED,
	PUBLIC_ERROR_CODES.UPLOADER_TOKEN_REQUIRED,
	PUBLIC_ERROR_CODES.UPLOAD_TOKEN_INVALID,
	PUBLIC_ERROR_CODES.UPLOAD_TOKEN_EXPIRED
];
[
	...BROWSER_UPLOAD_ACCESS_ERROR_CODES,
	PUBLIC_ERROR_CODES.HUMAN_CHECK_REQUIRED,
	PUBLIC_ERROR_CODES.UPLOADER_DAILY_LIMIT_REACHED,
	PUBLIC_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE,
	PUBLIC_ERROR_CODES.UPLOAD_TOO_LARGE,
	PUBLIC_ERROR_CODES.MEDIA_DURATION_LIMIT,
	PUBLIC_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED,
	PUBLIC_ERROR_CODES.UPLOAD_TOKEN_USED,
	PUBLIC_ERROR_CODES.IMAGE_INVALID,
	PUBLIC_ERROR_CODES.IMAGE_TOO_LARGE,
	PUBLIC_ERROR_CODES.USAGE_FREE_UPLOADS_EXHAUSTED,
	PUBLIC_ERROR_CODES.PAYMENT_BILLING_REQUIRED,
	PUBLIC_ERROR_CODES.UPLOAD_RATE_LIMIT_REACHED,
	PUBLIC_ERROR_CODES.USAGE_UPLOADS_PAUSED,
	PUBLIC_ERROR_CODES.UPLOAD_PAYLOAD_INVALID,
	PUBLIC_ERROR_CODES.UPLOAD_OPTIONS_IN_QUERY
];
const BROWSER_UPLOAD_EXAMPLE_PARAMS = { uploaderId: EXAMPLE_IDS.upl };
({ ...BROWSER_UPLOAD_EXAMPLE_PARAMS }), EXAMPLE_IDS.asset, [
	...BROWSER_UPLOAD_ACCESS_ERROR_CODES,
	PUBLIC_ERROR_CODES.UPLOAD_TOO_LARGE,
	...POST_ASSET_PART_REQUEST.errorCodes
];
PUBLIC_ERROR_CODES.UPLOADER_NOT_FOUND, PUBLIC_ERROR_CODES.UPLOADER_DISABLED, PUBLIC_ERROR_CODES.UPLOADER_ORIGIN_NOT_ALLOWED;
PUBLIC_ERROR_CODES.UPLOADER_NOT_FOUND, PUBLIC_ERROR_CODES.UPLOADER_DISABLED, PUBLIC_ERROR_CODES.UPLOADER_ORIGIN_NOT_ALLOWED;
({ ...BROWSER_UPLOAD_EXAMPLE_PARAMS }), EXAMPLE_IDS.asset, [...BROWSER_UPLOAD_ACCESS_ERROR_CODES, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND];
PUBLIC_ERROR_CODES.APPEAL_JUDGMENT_NOT_FOUND, PUBLIC_ERROR_CODES.APPEAL_ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_HELD, PUBLIC_ERROR_CODES.APPEAL_DECISION_CHANGED;
PUBLIC_ERROR_CODES.APPEAL_NOT_FOUND;
PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND;
PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.SITE_NOT_FOUND;
PUBLIC_ERROR_CODES.AUTHOR_NOT_FOUND;
PUBLIC_ERROR_CODES.AUTHOR_NOT_FOUND, PUBLIC_ERROR_CODES.AUTHOR_CHANGED, PUBLIC_ERROR_CODES.AUTHOR_STATUS_UNTIL_INVALID;
PUBLIC_ERROR_CODES.AUTHOR_NOT_FOUND;
PUBLIC_ERROR_CODES.AUTHOR_NOT_FOUND;
const SITE_PROJECT_PARAMS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ projectId: idField("proj") }));
const SITE_ID_PARAMS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ siteId: idField("site") }));
const COMMENT_THREAD_ID_PARAMS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ threadId: idField("cthr") }));
const COMMENT_ID_PARAMS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ commentId: idField("cmt") }));
const COMMENTER_ID_PARAMS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ commenterId: idField("cmtr") }));
const COMMENT_REQUESTS = [
	{
		name: "List Sites",
		id: "list-sites",
		method: "GET",
		preview: true,
		path: "/projects/:projectId/sites",
		description: "Get a page of the project's sites, newest first",
		auth: "API Key",
		sdkPath: ["sites", "list"],
		example: { query: { pageSize: 20 } },
		agent: {
			tool: "list_sites",
			access: "read"
		},
		schemas: {
			params: SITE_PROJECT_PARAMS_SCHEMA,
			query: CURSOR_PAGE_QUERY_SCHEMA,
			response: /* @__PURE__ */ lazySchema(() => createCursorPageSchema(SITE_SCHEMA, "SitePage"))
		},
		errorCodes: [PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND]
	},
	{
		name: "Create Site",
		id: "create-site",
		method: "POST",
		preview: true,
		path: "/projects/:projectId/sites",
		description: "Add a website or app the project serves to its visitors, with the origins its pages load from",
		auth: "API Key",
		sdkPath: ["sites", "create"],
		example: { body: {
			name: "Daily Bugle",
			origins: ["https://dailybugle.example"]
		} },
		agent: {
			tool: "create_site",
			access: "write"
		},
		schemas: {
			params: SITE_PROJECT_PARAMS_SCHEMA,
			body: SITE_CREATE_BODY_SCHEMA,
			response: SITE_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.SITE_LIMIT_REACHED]
	},
	{
		name: "Get Site",
		id: "get-site",
		method: "GET",
		preview: true,
		path: "/sites/:siteId",
		description: "Get a site by ID",
		auth: "API Key",
		sdkPath: ["sites", "retrieve"],
		agent: {
			tool: "get_site",
			access: "read"
		},
		schemas: {
			params: SITE_ID_PARAMS_SCHEMA,
			response: SITE_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.SITE_NOT_FOUND]
	},
	{
		name: "Update Site",
		id: "update-site",
		method: "PATCH",
		preview: true,
		path: "/sites/:siteId",
		description: "Change a site's name, origins or comments settings",
		auth: "API Key",
		sdkPath: ["sites", "update"],
		example: { body: { comments: { premoderation: "new-commenters" } } },
		agent: {
			tool: "update_site",
			access: "write"
		},
		schemas: {
			params: SITE_ID_PARAMS_SCHEMA,
			body: SITE_UPDATE_BODY_SCHEMA,
			response: SITE_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.SITE_NOT_FOUND, PUBLIC_ERROR_CODES.SITE_CHANGED]
	},
	{
		name: "Delete Site",
		id: "delete-site",
		method: "DELETE",
		preview: true,
		path: "/sites/:siteId",
		description: "Delete a site with its comment threads, comments and commenters. The comments' uploads stay in the project.",
		auth: "API Key",
		sdkPath: ["sites", "delete"],
		agent: {
			tool: "delete_site",
			access: "destructive"
		},
		schemas: {
			params: SITE_ID_PARAMS_SCHEMA,
			response: /* @__PURE__ */ lazySchema(() => zod.object({}))
		},
		errorCodes: [PUBLIC_ERROR_CODES.SITE_NOT_FOUND]
	},
	{
		name: "List Comment Threads",
		id: "list-comment-threads",
		method: "GET",
		preview: true,
		path: "/sites/:siteId/comment-threads",
		description: "Get a page of a site's comment threads, newest first",
		auth: "API Key",
		sdkPath: ["commentThreads", "list"],
		example: { query: {
			pageSize: 20,
			status: "open"
		} },
		agent: {
			tool: "list_comment_threads",
			access: "read"
		},
		schemas: {
			params: SITE_ID_PARAMS_SCHEMA,
			query: /* @__PURE__ */ lazySchema(() => CURSOR_PAGE_QUERY_SCHEMA.extend({
				status: COMMENT_THREAD_STATUS_SCHEMA.optional().describe("Only `open` or `closed` threads"),
				key: COMMENT_THREAD_KEY_SCHEMA.optional().describe("Only the thread with this key")
			})),
			response: /* @__PURE__ */ lazySchema(() => createCursorPageSchema(COMMENT_THREAD_SCHEMA, "CommentThreadPage"))
		},
		errorCodes: [PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.SITE_NOT_FOUND]
	},
	{
		name: "Get Comment Thread",
		id: "get-comment-thread",
		method: "GET",
		preview: true,
		path: "/comment-threads/:threadId",
		description: "Get a comment thread by ID",
		auth: "API Key",
		sdkPath: ["commentThreads", "retrieve"],
		agent: {
			tool: "get_comment_thread",
			access: "read"
		},
		schemas: {
			params: COMMENT_THREAD_ID_PARAMS_SCHEMA,
			response: COMMENT_THREAD_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.COMMENT_THREAD_NOT_FOUND]
	},
	{
		name: "Update Comment Thread",
		id: "update-comment-thread",
		method: "PATCH",
		preview: true,
		path: "/comment-threads/:threadId",
		description: "Close or reopen a thread, or change its pre-moderation, title or URL",
		auth: "API Key",
		sdkPath: ["commentThreads", "update"],
		example: { body: { status: "closed" } },
		agent: {
			tool: "update_comment_thread",
			access: "write"
		},
		schemas: {
			params: COMMENT_THREAD_ID_PARAMS_SCHEMA,
			body: PATCH_COMMENT_THREAD_BODY_SCHEMA,
			response: COMMENT_THREAD_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.COMMENT_THREAD_NOT_FOUND]
	},
	{
		name: "List Comments",
		id: "list-comments",
		method: "GET",
		preview: true,
		path: "/sites/:siteId/comments",
		description: "Get a page of a site's comments, newest first, in any status",
		auth: "API Key",
		sdkPath: ["comments", "list"],
		example: { query: {
			pageSize: 20,
			status: "pending"
		} },
		agent: {
			tool: "list_comments",
			access: "read"
		},
		schemas: {
			params: SITE_ID_PARAMS_SCHEMA,
			query: /* @__PURE__ */ lazySchema(() => CURSOR_PAGE_QUERY_SCHEMA.extend({
				threadId: idField("cthr").optional().describe("Only comments in this thread"),
				commenterId: idField("cmtr").optional().describe("Only comments by this commenter"),
				status: COMMENT_STATUS_SCHEMA.optional().describe("Only comments with this status")
			})),
			response: /* @__PURE__ */ lazySchema(() => createCursorPageSchema(COMMENT_SCHEMA, "CommentPage"))
		},
		errorCodes: [PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.SITE_NOT_FOUND]
	},
	{
		name: "Get Comment",
		id: "get-comment",
		method: "GET",
		preview: true,
		path: "/comments/:commentId",
		description: "Get a comment by ID",
		auth: "API Key",
		sdkPath: ["comments", "retrieve"],
		agent: {
			tool: "get_comment",
			access: "read"
		},
		schemas: {
			params: COMMENT_ID_PARAMS_SCHEMA,
			response: COMMENT_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.COMMENT_NOT_FOUND]
	},
	{
		name: "Update Comment",
		id: "update-comment",
		method: "PATCH",
		preview: true,
		path: "/comments/:commentId",
		description: "Feature a comment, take it down, or restore one a moderator took down. Taking it down doesn't change its upload's decision or give its author a strike.",
		auth: "API Key",
		sdkPath: ["comments", "update"],
		example: { body: { featured: true } },
		agent: {
			tool: "update_comment",
			access: "write"
		},
		schemas: {
			params: COMMENT_ID_PARAMS_SCHEMA,
			body: PATCH_COMMENT_BODY_SCHEMA,
			response: COMMENT_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.COMMENT_NOT_FOUND]
	},
	{
		name: "List Commenters",
		id: "list-commenters",
		method: "GET",
		preview: true,
		path: "/sites/:siteId/commenters",
		description: "Get a page of a site's commenters, newest first. Their strikes and status are on their author record (`authorId` is the commenter ID).",
		auth: "API Key",
		sdkPath: ["commenters", "list"],
		example: { query: { pageSize: 20 } },
		agent: {
			tool: "list_commenters",
			access: "read"
		},
		schemas: {
			params: SITE_ID_PARAMS_SCHEMA,
			query: CURSOR_PAGE_QUERY_SCHEMA,
			response: /* @__PURE__ */ lazySchema(() => createCursorPageSchema(COMMENTER_SCHEMA, "CommenterPage"))
		},
		errorCodes: [PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.SITE_NOT_FOUND]
	},
	{
		name: "Get Commenter",
		id: "get-commenter",
		method: "GET",
		preview: true,
		path: "/commenters/:commenterId",
		description: "Get a commenter by ID",
		auth: "API Key",
		sdkPath: ["commenters", "retrieve"],
		agent: {
			tool: "get_commenter",
			access: "read"
		},
		schemas: {
			params: COMMENTER_ID_PARAMS_SCHEMA,
			response: COMMENTER_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.COMMENTER_NOT_FOUND]
	},
	{
		name: "Export Commenter",
		id: "export-commenter",
		method: "GET",
		preview: true,
		path: "/commenters/:commenterId/export",
		description: "Get everything CalmLens Comments holds about a commenter: their profile, comments and likes, such as for a data access request",
		auth: "API Key",
		sdkPath: ["commenters", "export"],
		agent: {
			tool: "export_commenter",
			access: "read"
		},
		schemas: {
			params: COMMENTER_ID_PARAMS_SCHEMA,
			response: COMMENTER_EXPORT_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.COMMENTER_NOT_FOUND]
	},
	{
		name: "Delete Commenter",
		id: "delete-commenter",
		method: "DELETE",
		preview: true,
		path: "/commenters/:commenterId",
		description: "Erase a commenter: their profile, likes and author record are deleted, and their comments become deleted placeholders, so replies to them keep their place. Their sessions end.",
		auth: "API Key",
		sdkPath: ["commenters", "delete"],
		agent: {
			tool: "delete_commenter",
			access: "destructive"
		},
		schemas: {
			params: COMMENTER_ID_PARAMS_SCHEMA,
			response: /* @__PURE__ */ lazySchema(() => zod.object({}))
		},
		errorCodes: [PUBLIC_ERROR_CODES.COMMENTER_NOT_FOUND]
	},
	{
		name: "Delete Commenter Avatar",
		id: "delete-commenter-avatar",
		method: "DELETE",
		preview: true,
		path: "/commenters/:commenterId/avatar",
		description: "Remove a commenter's profile picture, so readers see their initial. Its upload is deleted, or for a blocked picture only its content is removed, so the strike stays. A picture imported from your sign-in token comes back only when the token brings a new URL.",
		auth: "API Key",
		sdkPath: ["commenters", "deleteAvatar"],
		agent: {
			tool: "delete_commenter_avatar",
			access: "destructive"
		},
		schemas: {
			params: COMMENTER_ID_PARAMS_SCHEMA,
			response: COMMENTER_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.COMMENTER_NOT_FOUND, PUBLIC_ERROR_CODES.COMMENTER_AVATAR_CHANGED]
	},
	{
		name: "Import Comments",
		id: "import-comments",
		method: "POST",
		preview: true,
		path: "/sites/:siteId/comment-imports",
		description: "Import up to 1,000 comments from another comment system, with their threads, replies and authors. Send a large export in batches, parents first; comments imported before are skipped.",
		auth: "API Key",
		sdkPath: ["sites", "importComments"],
		example: { body: { comments: [{
			id: "c-1",
			thread: {
				key: "article-1842",
				url: "https://dailybugle.example/1842"
			},
			author: {
				id: "u-7",
				name: "Priya"
			},
			body: "Great piece.",
			createdAt: 1765e9
		}] } },
		agent: {
			tool: "import_comments",
			access: "write"
		},
		schemas: {
			params: SITE_ID_PARAMS_SCHEMA,
			body: COMMENT_IMPORT_BODY_SCHEMA,
			response: COMMENT_IMPORT_RESULT_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.SITE_NOT_FOUND]
	}
];
PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND;
PUBLIC_ERROR_CODES.HASH_LIST_NOT_FOUND;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.HASH_LIST_LIMIT_REACHED;
PUBLIC_ERROR_CODES.HASH_LIST_NOT_FOUND;
PUBLIC_ERROR_CODES.HASH_LIST_NOT_FOUND;
PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.HASH_LIST_NOT_FOUND;
EXAMPLE_IDS.asset, PUBLIC_ERROR_CODES.HASH_LIST_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.HASH_LIST_ASSET_NOT_HASHED, PUBLIC_ERROR_CODES.HASH_LIST_ENTRY_QUALITY_TOO_LOW, PUBLIC_ERROR_CODES.HASH_LIST_ENTRY_LIMIT_REACHED;
PUBLIC_ERROR_CODES.HASH_LIST_ENTRY_NOT_FOUND;
const POLICY_ERROR_CODES = [PUBLIC_ERROR_CODES.POLICY_NOT_FOUND];
const POLICY_WRITE_ERROR_CODES = [
	...POLICY_ERROR_CODES,
	PUBLIC_ERROR_CODES.POLICY_REVISION_CONFLICT,
	PUBLIC_ERROR_CODES.POLICY_PROJECTS_CHANGED,
	PUBLIC_ERROR_CODES.POLICY_USED_BY_ANOTHER_PROJECT
];
PUBLIC_ERROR_CODES.CURSOR_INVALID;
[
	...POLICY_WRITE_ERROR_CODES,
	PUBLIC_ERROR_CODES.POLICY_NO_PRESET,
	PUBLIC_ERROR_CODES.POLICY_PRESET_VERSION_CONFLICT
];
[
	...POLICY_WRITE_ERROR_CODES,
	PUBLIC_ERROR_CODES.POLICY_NO_PRESET,
	PUBLIC_ERROR_CODES.POLICY_PRESET_VERSION_CONFLICT,
	PUBLIC_ERROR_CODES.POLICY_PRESET_UPDATE_UNAVAILABLE
];
[
	...POLICY_WRITE_ERROR_CODES,
	PUBLIC_ERROR_CODES.POLICY_PRESET_VERSION_CONFLICT,
	PUBLIC_ERROR_CODES.POLICY_AUTOMATIC_UPDATES_UNAVAILABLE
];
[
	...POLICY_ERROR_CODES,
	PUBLIC_ERROR_CODES.POLICY_IN_USE,
	PUBLIC_ERROR_CODES.POLICY_USED_BY_ANOTHER_PROJECT
];
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND;
EXAMPLE_IDS.pol, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.POLICY_NOT_FOUND;
const CONFIGURATION_ERROR_CODES = [PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.API_KEY_PROJECT_MISMATCH];
[...CONFIGURATION_ERROR_CODES, PUBLIC_ERROR_CODES.CURSOR_INVALID];
[
	...CONFIGURATION_ERROR_CODES,
	PUBLIC_ERROR_CODES.CURSOR_INVALID,
	PUBLIC_ERROR_CODES.SITE_NOT_FOUND
];
EXAMPLE_IDS.site, [
	...CONFIGURATION_ERROR_CODES,
	PUBLIC_ERROR_CODES.UPLOADER_REVISION_CONFLICT,
	PUBLIC_ERROR_CODES.UPLOADER_DAILY_LIMIT_REQUIRED,
	PUBLIC_ERROR_CODES.UPLOADER_INVALID_FOLDER,
	PUBLIC_ERROR_CODES.UPLOADER_INVALID_POLICY
];
PUBLIC_ERROR_CODES.UPLOADER_NOT_FOUND;
[
	...CONFIGURATION_ERROR_CODES,
	PUBLIC_ERROR_CODES.PROJECT_SETTINGS_REVISION_CONFLICT,
	PUBLIC_ERROR_CODES.SEARCH_ESTIMATE_CHANGED
];
[
	...CONFIGURATION_ERROR_CODES,
	PUBLIC_ERROR_CODES.PROJECT_SETTINGS_REVISION_CONFLICT,
	PUBLIC_ERROR_CODES.SEARCH_ESTIMATE_CHANGED
];
[...CONFIGURATION_ERROR_CODES, PUBLIC_ERROR_CODES.PROJECT_SETTINGS_REVISION_CONFLICT];
[
	...CONFIGURATION_ERROR_CODES,
	PUBLIC_ERROR_CODES.METADATA_FIELD_NOT_FOUND,
	PUBLIC_ERROR_CODES.PROJECT_SETTINGS_REVISION_CONFLICT
];
[...COMMENT_REQUESTS, ...CUSTOM_DOMAIN_REQUESTS];
export { ASSET_BATCH_OPERATIONS };
