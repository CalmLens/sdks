import { n as metaStore } from "./esm-EXxDXn3p.js";
import { t as PUBLIC_ERROR_CODES } from "./PublicErrorCodes-gT10Y-YF.js";
import { t as docPropertyInfo } from "./DocMetaTypes-Cu9F_Rmr.js";
import { n as idField, o as primaryIdField } from "./Ids-RyCMfowI.js";
import { t as lazySchema } from "./LazySchema-BKMpWIaF.js";
import { t as msg } from "./Messages-CAx0COI8.js";
import "./SharedConstants-CaKnY4P4.js";
import { i as updatedAtField, t as createdAtField } from "./ZodUtils-iPuRE4Kh.js";
import * as zod from "zod";
/** The longest cursor any public list accepts. */
const MAX_CURSOR_LENGTH = 8192;
/** Public collections use a stable position rather than an offset into a changing list. */
const CURSOR_PAGE_QUERY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.strictObject({
	cursor: zod.string().min(1).max(MAX_CURSOR_LENGTH).optional().describe("The previous page’s nextCursor; omit for the first page"),
	pageSize: zod.number().int().min(1).max(100).optional().describe(`Items per page, 1 to 100 (default 50)`)
}));
const SORT_FIELD_PATTERN = /^-?[A-Za-z][A-Za-z0-9.]*$/;
/**
* A list's `sort` query parameter: a comma-separated list of fields, each ascending unless it
* starts with `-`, such as `-createdAt` or `name`. Parses to the fields in order.
*/
const sortQueryField = (fields, options) => zod.string().max(200).transform((value, context) => {
	const parts = value.split(",").map((part) => part.trim());
	const orders = [];
	for (const part of parts) {
		const field = part.startsWith("-") ? part.slice(1) : part;
		if (!SORT_FIELD_PATTERN.test(part) || !fields.includes(field)) {
			context.addIssue({
				code: "custom",
				message: `Sort by ${fields.map((name) => `\`${name}\``).join(" or ")}`
			});
			return zod.NEVER;
		}
		if (orders.some((order) => order.field === field)) {
			context.addIssue({
				code: "custom",
				message: `\`${field}\` is listed twice`
			});
			return zod.NEVER;
		}
		orders.push({
			field,
			direction: part.startsWith("-") ? "desc" : "asc"
		});
	}
	if (orders.length > options.max) {
		context.addIssue({
			code: "custom",
			message: `Sort by at most ${options.max} field${options.max === 1 ? "" : "s"}`
		});
		return zod.NEVER;
	}
	return orders;
}).optional().meta(metaStore([docPropertyInfo({
	description: `Sort order: ${options.max === 1 ? "a field" : "a comma-separated list of fields"} from ${fields.map((name) => `\`${name}\``).join(", ")}, each ascending unless prefixed with \`-\`. The default is \`${options.defaultValue}\`.${fields.includes("id") ? " An `id` tie-breaker in the first field's direction is added." : ""}`,
	defaultValue: options.defaultValue,
	example: options.defaultValue
})]));
/** The `sort` of lists ordered by when their items were created, newest first by default. */
const CREATED_SORT_QUERY_FIELD = /* @__PURE__ */ lazySchema(() => sortQueryField(["createdAt", "id"], {
	max: 2,
	defaultValue: "-createdAt"
}));
const createCursorPageSchema = (itemSchema, name, extra) => zod.object({
	items: zod.array(itemSchema).describe("The items on this page"),
	nextCursor: zod.string().nullable().describe("Pass as cursor for the next page; null when no more items remain"),
	hasMore: zod.boolean().describe("Whether another page follows this one"),
	...extra ?? {}
}).meta(metaStore([docPropertyInfo({
	description: "A page of a list",
	namedType: name
})]));
// packages/shared/src/CustomDomain.ts
/**
* Custom domains: a hostname of the customer's own, such as `images.example.com`, that serves the
* project's assets in place of the CalmLens CDN's. The customer points it at CalmLens with a CNAME
* record; CalmLens then verifies it and issues its certificate. It serves the same paths as the CDN,
* and optionally Cloudinary-style delivery paths, so links made for another media service keep
* working once the domain points here.
*/
const CUSTOM_DOMAINS_MAX_PER_PROJECT = 10;
/**
* Where a domain is in its setup: waiting for its DNS record, waiting for its certificate, serving,
* or failed (its verification or certificate could not complete; `problems` says why).
*/
const CUSTOM_DOMAIN_STATUSES = [
	"pending-dns",
	"pending-certificate",
	"active",
	"failed"
];
/** A subdomain: at least three labels, ending in an alphabetic top-level domain. */
const HOSTNAME_PATTERN = new RegExp(`^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.){2,}[a-z]{2,63}$`);
/** Whether `hostname` is one of CalmLens's own, which no customer can claim. */
const isCalmLensHostname = (hostname) => hostname === "calmlens.com" || hostname.endsWith(`.calmlens.com`);
const CUSTOM_DOMAIN_HOSTNAME_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.string().trim().toLowerCase().max(253).regex(HOSTNAME_PATTERN, msg("Use a subdomain such as images.example.com, without a scheme, path or port")).refine((hostname) => !isCalmLensHostname(hostname), { message: msg("Use a domain of your own") }).meta(metaStore([docPropertyInfo({
	description: "The hostname, a subdomain such as `images.example.com`. Apex domains (`example.com`) aren't supported, because they can't have a CNAME record.",
	example: "images.dailybugle.example"
})])));
const CUSTOM_DOMAIN_STATUS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(CUSTOM_DOMAIN_STATUSES).describe("`pending-dns` until the DNS record points the hostname at CalmLens, `pending-certificate` while its certificate is issued, `active` once it serves assets, and `failed` when verification or the certificate can't complete (see `problems`)"));
const CUSTOM_DOMAIN_DNS_RECORD_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	type: zod.literal("CNAME").describe("The record type"),
	name: zod.string().describe("The record's name: the domain's hostname"),
	value: zod.string().describe("What the record points to")
}).describe("The DNS record to add at the domain's DNS provider"));
const CUSTOM_DOMAIN_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	id: primaryIdField("dom").describe("Unique custom domain ID"),
	projectId: idField("proj").describe("ID of the project whose assets the domain serves"),
	siteId: idField("site").nullable().describe("ID of the site the domain belongs to, or `null` for the project as a whole"),
	hostname: CUSTOM_DOMAIN_HOSTNAME_SCHEMA,
	status: CUSTOM_DOMAIN_STATUS_SCHEMA,
	dnsRecord: CUSTOM_DOMAIN_DNS_RECORD_SCHEMA,
	problems: zod.array(zod.string()).describe("What is holding up verification or the certificate, as reported while checking it; empty when nothing is"),
	cloudinaryPaths: zod.boolean().describe("Whether the domain also serves Cloudinary-style delivery paths (`/image/upload/w_400/folder/name.jpg`), finding each asset by its external ID"),
	checkedAt: zod.number().int().nullable().describe("When the domain's status was last checked, in milliseconds since the Unix epoch"),
	createdAt: createdAtField().describe("When the domain was added, in milliseconds since the Unix epoch"),
	updatedAt: updatedAtField().describe("When the domain was last updated, in milliseconds since the Unix epoch")
}).meta(metaStore([docPropertyInfo({
	description: "A domain of the customer's own that serves the project's assets",
	namedType: "CustomDomain"
})])));
const CUSTOM_DOMAIN_CREATE_BODY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	hostname: CUSTOM_DOMAIN_HOSTNAME_SCHEMA,
	siteId: idField("site").nullish().describe("ID of a site in the project the domain belongs to; leave out for the project"),
	cloudinaryPaths: zod.boolean().optional().describe("Also serve Cloudinary-style delivery paths, finding each asset by its external ID (default `false`)")
}).strict());
const CUSTOM_DOMAIN_UPDATE_BODY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	siteId: CUSTOM_DOMAIN_CREATE_BODY_SCHEMA.shape.siteId,
	cloudinaryPaths: CUSTOM_DOMAIN_CREATE_BODY_SCHEMA.shape.cloudinaryPaths
}).strict());
const CUSTOM_DOMAIN_PROJECT_PARAMS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ projectId: idField("proj") }));
const CUSTOM_DOMAIN_ID_PARAMS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({ domainId: idField("dom") }));
const GET_CUSTOM_DOMAINS_QUERY_SCHEMA = /* @__PURE__ */ lazySchema(() => CURSOR_PAGE_QUERY_SCHEMA.extend({ siteId: idField("site").optional().describe("Only the domains of this site") }));
const GET_CUSTOM_DOMAINS_RESPONSE_SCHEMA = /* @__PURE__ */ lazySchema(() => createCursorPageSchema(CUSTOM_DOMAIN_SCHEMA, "CustomDomainPage"));
const DELETE_CUSTOM_DOMAIN_RESPONSE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({}));
const CUSTOM_DOMAIN_REQUESTS = [
	{
		name: "List Custom Domains",
		id: "list-custom-domains",
		method: "GET",
		preview: true,
		path: "/projects/:projectId/domains",
		description: "Get a page of the project's custom domains, newest first",
		auth: "API Key",
		sdkPath: ["domains", "list"],
		example: { query: { pageSize: 20 } },
		agent: {
			tool: "list_custom_domains",
			access: "read"
		},
		schemas: {
			params: CUSTOM_DOMAIN_PROJECT_PARAMS_SCHEMA,
			query: GET_CUSTOM_DOMAINS_QUERY_SCHEMA,
			response: GET_CUSTOM_DOMAINS_RESPONSE_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND]
	},
	{
		name: "Add Custom Domain",
		id: "create-custom-domain",
		method: "POST",
		preview: true,
		path: "/projects/:projectId/domains",
		description: "Add a domain of your own to serve the project's assets from. Add the returned `dnsRecord` at your DNS provider; the domain becomes `active` once it points here and its certificate is issued.",
		auth: "API Key",
		sdkPath: ["domains", "create"],
		example: { body: {
			hostname: "images.dailybugle.example",
			cloudinaryPaths: true
		} },
		agent: {
			tool: "create_custom_domain",
			access: "write"
		},
		schemas: {
			params: CUSTOM_DOMAIN_PROJECT_PARAMS_SCHEMA,
			body: CUSTOM_DOMAIN_CREATE_BODY_SCHEMA,
			response: CUSTOM_DOMAIN_SCHEMA
		},
		errorCodes: [
			PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND,
			PUBLIC_ERROR_CODES.SITE_NOT_FOUND,
			PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_HOSTNAME_TAKEN,
			PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_LIMIT_REACHED,
			PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_UNAVAILABLE
		]
	},
	{
		name: "Get Custom Domain",
		id: "get-custom-domain",
		method: "GET",
		preview: true,
		path: "/domains/:domainId",
		description: "Get a custom domain by ID, with its current status",
		auth: "API Key",
		sdkPath: ["domains", "retrieve"],
		agent: {
			tool: "get_custom_domain",
			access: "read"
		},
		schemas: {
			params: CUSTOM_DOMAIN_ID_PARAMS_SCHEMA,
			response: CUSTOM_DOMAIN_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_NOT_FOUND]
	},
	{
		name: "Update Custom Domain",
		id: "update-custom-domain",
		method: "PATCH",
		preview: true,
		path: "/domains/:domainId",
		description: "Change a custom domain's site, or whether it serves Cloudinary-style paths",
		auth: "API Key",
		sdkPath: ["domains", "update"],
		example: { body: { cloudinaryPaths: false } },
		agent: {
			tool: "update_custom_domain",
			access: "write"
		},
		schemas: {
			params: CUSTOM_DOMAIN_ID_PARAMS_SCHEMA,
			body: CUSTOM_DOMAIN_UPDATE_BODY_SCHEMA,
			response: CUSTOM_DOMAIN_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_NOT_FOUND, PUBLIC_ERROR_CODES.SITE_NOT_FOUND]
	},
	{
		name: "Delete Custom Domain",
		id: "delete-custom-domain",
		method: "DELETE",
		preview: true,
		path: "/domains/:domainId",
		description: "Stop serving assets from a custom domain and remove its certificate. Links on the domain stop working; the assets stay.",
		auth: "API Key",
		sdkPath: ["domains", "delete"],
		agent: {
			tool: "delete_custom_domain",
			access: "destructive"
		},
		schemas: {
			params: CUSTOM_DOMAIN_ID_PARAMS_SCHEMA,
			response: DELETE_CUSTOM_DOMAIN_RESPONSE_SCHEMA
		},
		errorCodes: [PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_NOT_FOUND, PUBLIC_ERROR_CODES.CUSTOM_DOMAIN_UNAVAILABLE]
	}
];
export { CURSOR_PAGE_QUERY_SCHEMA as a, sortQueryField as c, CREATED_SORT_QUERY_FIELD as i, CUSTOM_DOMAIN_REQUESTS as n, MAX_CURSOR_LENGTH as o, isCalmLensHostname as r, createCursorPageSchema as s, CUSTOM_DOMAINS_MAX_PER_PROJECT as t };
