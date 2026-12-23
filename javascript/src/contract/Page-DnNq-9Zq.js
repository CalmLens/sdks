import { n as metaStore } from "./esm-EXxDXn3p.js";
import { i as docPropertyInfo } from "./ZodUtils-CvOgVkQa.js";
import { t as lazySchema } from "./LazySchema-DaupBqqA.js";
import * as zod from "zod";
/** The longest cursor any public list accepts. */
const MAX_CURSOR_LENGTH = 8192;
/** Public collections use a stable position rather than an offset into a changing list. */
const CURSOR_PAGE_QUERY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.strictObject({
	cursor: zod.string().min(1).max(MAX_CURSOR_LENGTH).optional().describe("The previous page’s nextCursor; omit for the first page"),
	pageSize: zod.number().int().min(1).max(100).optional().describe(`Items per page, 1 to 100 (default 50)`)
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
export { createCursorPageSchema as n, CURSOR_PAGE_QUERY_SCHEMA as t };
