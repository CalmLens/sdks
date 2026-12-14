import { invalidArgument } from "../client/CalmLensError";
import type { Asset, AssetSearchResponse } from "../client/CalmLensTypes";
import type { CursorPage } from "../contract/Page.js";
import { MOCK_ASSET_FILTER_FIELDS } from "./MockAssetFilters";

/** A list's sort, as the API reads its `sort` query value: fields in order, each with a direction. */
export type MockSort = Array<{ field: string; direction: "asc" | "desc" }>;

export interface MockMetadataField {
  id: string;
  type: "string" | "number" | "boolean" | "date" | "url";
}

export const METADATA_SELECTOR_PREFIX = "metadata.";
const METADATA_SORT_FIELD_PATTERN = /^metadata\.[a-zA-Z][a-zA-Z0-9._-]{0,127}$/;

/** Extracts `<fieldId>` from a `metadata.<fieldId>` selector, or `undefined` for other selectors. */
export const parseMetadataSelector = (selector: string): string | undefined =>
  selector.startsWith(METADATA_SELECTOR_PREFIX) && selector.length > METADATA_SELECTOR_PREFIX.length
    ? selector.slice(METADATA_SELECTOR_PREFIX.length)
    : undefined;

/**
 * Extracts the canonical metadata sort/filter value for `field` from an asset's `metadata`,
 * matching `readAssetMetadataSortValue` in `packages/shared-backend/src/AssetMetadataRsql.ts`.
 */
export const readMetadataValue = (
  asset: { metadata?: ReadonlyArray<{ id: string; value: unknown }> | null },
  field: MockMetadataField,
): string | number | null => {
  const entry = asset.metadata?.find((item) => item.id === field.id);
  const raw = entry?.value;
  if (raw === null || raw === undefined) return null;
  if (field.type === "number") {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
    if (typeof raw === "string" && /^-?[0-9]+(\.[0-9]+)?$/.test(raw)) {
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }
  if (field.type === "boolean") {
    if (raw === true) return "true";
    if (raw === false) return "false";
    if (typeof raw === "string") {
      const lowered = raw.toLowerCase();
      return lowered === "true" || lowered === "false" ? lowered : null;
    }
    return null;
  }
  if (typeof raw === "string") return raw;
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw);
  return JSON.stringify(raw);
};

/**
 * A `sort` query value as the API parses it (`sortQueryField` in shared/Page.ts): comma-separated
 * fields from `fields` (or `metadata.<fieldId>` when `allowMetadata` is set), descending when
 * prefixed with `-`, none repeated and at most `max`. Undefined for a list that sends none;
 * `undefined`'s default applies. `fail` is told why: an unknown field (no reason), a field listed
 * twice (`duplicate`, naming it) or too many fields.
 */
export const parseSort = (
  value: string | null,
  fields: readonly string[],
  max: number,
  fail: (reason?: "duplicate" | "too-many", field?: string) => Error,
  options?: { allowMetadata?: boolean },
): MockSort | undefined => {
  if (value === null) return undefined;
  const sort: MockSort = [];
  for (const part of value.split(",").map((item) => item.trim())) {
    const field = part.startsWith("-") ? part.slice(1) : part;
    const isBuiltIn = /^-?[A-Za-z][A-Za-z0-9.]*$/.test(part) && fields.includes(field);
    const isMetadata =
      Boolean(options?.allowMetadata) && Boolean(part) && METADATA_SORT_FIELD_PATTERN.test(field);
    if (!isBuiltIn && !isMetadata) throw fail();
    if (sort.some((rule) => rule.field === field)) throw fail("duplicate", field);
    sort.push({ field, direction: part.startsWith("-") ? "desc" : "asc" });
  }
  if (sort.length > max) throw fail("too-many");
  return sort;
};

const toBase64Utf8 = (value: string) =>
  btoa(Array.from(new TextEncoder().encode(value), (byte) => String.fromCharCode(byte)).join(""));
const fromBase64Utf8 = (value: string) =>
  new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(atob(value), (char) => char.charCodeAt(0)),
  );

/**
 * Why a page request is refused, like the API: `validation/too-small` or `validation/too-big` for
 * a page size outside 1 to 100 (with the query field as `path`), and `cursor/invalid`
 * for a cursor that does not decode or came from another query.
 */
export type PageRequestFailure = (
  code: "validation/too-small" | "validation/too-big" | "cursor/invalid",
  path?: string,
) => Error;

/** Every API cursor list returns this many items unless `pageSize` says otherwise. */
export const DEFAULT_PAGE_SIZE = 50;

/** A cursor page request: the API's `cursor` and `pageSize` query values, and its parsed `sort`. */
export interface PageRequest {
  cursor?: string;
  pageSize?: number;
  sort?: MockSort;
}

/** A custom sort field resolver (e.g. `metadata.<fieldId>`), matching `CursorSortField`. */
export interface MockSortField<T> {
  /** Sort NULL values last regardless of direction. */
  nullable?: boolean;
  isCursorValue: (value: unknown) => boolean;
  readValue: (item: T) => unknown;
}

/**
 * One keyset page like the API's (packages/shared-backend/src/CursorPagination.ts): ordered by
 * `sort` (newest first by default) with an `id` tie-breaker added, starting after the cursor's
 * values. The cursor is tied to `scope` (the filter, folder or parent) and the sort, so it only
 * continues the query it came from. `name` and `id` are compared by code point, like the database.
 */
export const createPage = <T extends { id: string }>(
  items: T[],
  query: PageRequest,
  {
    scope,
    fail,
    defaultPageSize = DEFAULT_PAGE_SIZE,
    defaultSort = [{ field: "createdAt", direction: "desc" }],
    resolveSortField,
  }: {
    scope: string;
    fail: PageRequestFailure;
    defaultPageSize?: number;
    defaultSort?: MockSort;
    resolveSortField?: (field: string) => MockSortField<T> | undefined;
  },
): CursorPage<T> => {
  const pageSize = query.pageSize ?? defaultPageSize;
  if (typeof pageSize !== "number" || !Number.isFinite(pageSize) || pageSize < 1)
    throw fail("validation/too-small", "pageSize");
  if (pageSize > 100) throw fail("validation/too-big", "pageSize");
  if (!Number.isInteger(pageSize)) throw invalidArgument("Invalid page size");
  const ordering: MockSort = query.sort?.length ? [...query.sort] : [...defaultSort];
  if (!ordering.some(({ field }) => field === "id"))
    ordering.push({ field: "id", direction: ordering[0]!.direction });
  const sortFields = ordering.map((order): MockSortField<T> => {
    const resolved = resolveSortField?.(order.field);
    if (resolved) return resolved;
    return {
      nullable: false,
      isCursorValue: (value) =>
        STRING_FIELDS.has(order.field)
          ? typeof value === "string"
          : typeof value === "number" && Number.isFinite(value),
      readValue: (item) => item[order.field as keyof T],
    };
  });
  const signature = JSON.stringify([scope, ordering]);
  let remaining = orderItems(items, ordering, resolveSortField);
  if (query.cursor) {
    let values: unknown[];
    try {
      const parsed = JSON.parse(fromBase64Utf8(query.cursor));
      values = parsed?.values;
      if (
        parsed?.scope !== signature ||
        !Array.isArray(values) ||
        values.length !== ordering.length ||
        values.some((value, i) => !sortFields[i]!.isCursorValue(value))
      )
        throw new Error();
    } catch {
      throw fail("cursor/invalid");
    }
    remaining = remaining.filter((item) => {
      for (const [i, rule] of ordering.entries()) {
        const field = sortFields[i]!;
        const itemValue = field.readValue(item);
        const target = values[i];
        if (field.nullable) {
          const itemNull = itemValue === null || itemValue === undefined;
          if (target === null) {
            if (itemNull) continue;
            return false;
          }
          if (itemNull) return true;
        }
        const result = compareValues(itemValue, target);
        if (result) return rule.direction === "desc" ? result < 0 : result > 0;
      }
      return false;
    });
  }
  const pageItems = remaining.slice(0, pageSize);
  const hasMore = remaining.length > pageSize;
  const last = pageItems.at(-1);
  return {
    items: pageItems,
    hasMore,
    nextCursor:
      hasMore && last
        ? toBase64Utf8(
            JSON.stringify({
              scope: signature,
              values: sortFields.map((field) => field.readValue(last)),
            }),
          )
        : null,
  };
};

const STRING_FIELDS = new Set(["id", "name"]);

const compareValues = (left: unknown, right: unknown): number => {
  if (left === right) return 0;
  if (left === undefined || left === null) return -1;
  if (right === undefined || right === null) return 1;
  if (typeof left === "number" && typeof right === "number") return left - right;
  // Like the database: text compares by code point, so case matters.
  const [a, b] = [String(left), String(right)];
  return a < b ? -1 : a > b ? 1 : 0;
};

/** Sorts like the API's `sort`; without one, newest first. */
export const orderItems = <T>(
  items: T[],
  ordering: MockSort | null | undefined,
  resolveSortField?: (field: string) => MockSortField<T> | undefined,
): T[] => {
  const rules: MockSort = ordering?.length ? ordering : [{ field: "createdAt", direction: "desc" }];
  const resolved = rules.map((rule) => ({
    ...rule,
    meta: resolveSortField?.(rule.field),
  }));
  return [...items].sort((a, b) => {
    for (const rule of resolved) {
      const left = rule.meta ? rule.meta.readValue(a) : (a as Record<string, unknown>)[rule.field];
      const right = rule.meta ? rule.meta.readValue(b) : (b as Record<string, unknown>)[rule.field];
      if (rule.meta?.nullable) {
        const leftNull = left === null || left === undefined;
        const rightNull = right === null || right === undefined;
        if (leftNull && rightNull) continue;
        if (leftNull) return 1;
        if (rightNull) return -1;
      }
      const result = compareValues(left, right);
      if (result !== 0) return rule.direction === "desc" ? -result : result;
    }
    return 0;
  });
};

/** Thrown for a filter the API refuses with `filter/invalid`. */
export class MockInvalidFilter extends Error {}

type FilterValue = string | number | null;
type FilterNode =
  | { type: "and" | "or"; nodes: FilterNode[] }
  | {
      type: "comparison";
      field: string;
      operator: string;
      values: FilterValue[];
      metadataField?: MockMetadataField;
    };
type FilterToken = { kind: "word" | "quoted" | "operator" | "paren" | "logic"; text: string };

const RSQL_OPERATOR_ALIASES: Record<string, string> = {
  "=gt=": ">",
  "=ge=": ">=",
  "=lt=": "<",
  "=le=": "<=",
};
const METADATA_OPERATORS = [
  "==",
  "!=",
  ">",
  ">=",
  "<",
  "<=",
  "=gt=",
  "=ge=",
  "=lt=",
  "=le=",
  "=in=",
  "=out=",
];
const BOOLEAN_METADATA_OPERATORS = ["==", "!=", "=in=", "=out="];

/** The characters that end an unquoted word, as in @rsql/parser. */
const RESERVED = "\"'();,=!~<> \n\t\r";
const LOGIC_WORDS = ["and", "or"];

/** Splits a filter into tokens like @rsql/parser's lexer. */
const tokenize = (filter: string): FilterToken[] => {
  const tokens: FilterToken[] = [];
  let i = 0;
  while (i < filter.length) {
    const char = filter[i]!;
    if (" \n\t\r".includes(char)) {
      i++;
    } else if (char === '"' || char === "'") {
      let text = "";
      let j = i + 1;
      for (; j < filter.length && filter[j] !== char; j++) {
        if (filter[j] === "\\" && j + 1 < filter.length) j++;
        text += filter[j];
      }
      if (j >= filter.length) throw new MockInvalidFilter();
      tokens.push({ kind: "quoted", text });
      i = j + 1;
    } else if (char === "(" || char === ")") {
      tokens.push({ kind: "paren", text: char });
      i++;
    } else if (char === ";" || char === ",") {
      tokens.push({ kind: "logic", text: char === ";" ? "and" : "or" });
      i++;
    } else if ("=!~<>".includes(char)) {
      const operator = /^(==|!=|<=|>=|<|>|=[a-z]*=)/.exec(filter.slice(i))?.[0];
      if (!operator) throw new MockInvalidFilter();
      tokens.push({ kind: "operator", text: operator });
      i += operator.length;
    } else {
      const word = LOGIC_WORDS.find((logic) => filter.startsWith(`${logic} `, i));
      if (word) {
        tokens.push({ kind: "logic", text: word });
        i += word.length;
        continue;
      }
      let j = i + 1;
      while (j < filter.length && !RESERVED.includes(filter[j]!)) j++;
      tokens.push({ kind: "word", text: filter.slice(i, j) });
      i = j;
    }
  }
  return tokens;
};

/**
 * A field's value as the API reads it (zodbase/rsql): `null` is a missing value only on a
 * nullable field, and a number field's value must be a finite number.
 */
const readFilterValue = (field: string, text: string): FilterValue => {
  const { kind, nullable } = MOCK_ASSET_FILTER_FIELDS[field]!;
  if (text === "null" && nullable) return null;
  if (kind !== "number") return text;
  const number = Number(text);
  if (text === "" || !Number.isFinite(number)) throw new MockInvalidFilter();
  return number;
};

const readMetadataFilterValue = (
  field: MockMetadataField,
  text: string,
  operator: string,
): FilterValue => {
  if (text === "null") {
    if (operator === ">" || operator === ">=" || operator === "<" || operator === "<=") {
      throw new MockInvalidFilter();
    }
    return null;
  }
  if (field.type === "number") {
    const number = Number(text);
    if (text.trim() === "" || !Number.isFinite(number)) throw new MockInvalidFilter();
    return number;
  }
  if (field.type === "boolean") {
    const lowered = text.toLowerCase();
    if (lowered !== "true" && lowered !== "false") throw new MockInvalidFilter();
    return lowered;
  }
  return text;
};

/** Parses a filter: `;` (and) binds tighter than `,` (or), and parentheses group. */
const parseFilter = (
  filter: string,
  metadataById: ReadonlyMap<string, MockMetadataField>,
): FilterNode => {
  const tokens = tokenize(filter);
  let position = 0;
  const peek = () => tokens[position];
  const next = () => {
    const token = tokens[position++];
    if (!token) throw new MockInvalidFilter();
    return token;
  };
  const value = () => {
    const token = next();
    if (token.kind !== "word" && token.kind !== "quoted") throw new MockInvalidFilter();
    return token.text;
  };
  const term = (): FilterNode => {
    const token = next();
    if (token.kind === "paren" && token.text === "(") {
      const node = alternatives();
      if (next().text !== ")") throw new MockInvalidFilter();
      return node;
    }
    if (token.kind !== "word") throw new MockInvalidFilter();
    const field = token.text;
    const metadataFieldId = parseMetadataSelector(field);
    const metadataField =
      metadataFieldId !== undefined ? metadataById.get(metadataFieldId) : undefined;
    if (metadataFieldId !== undefined && !metadataField) throw new MockInvalidFilter();
    if (metadataFieldId === undefined && !Object.hasOwn(MOCK_ASSET_FILTER_FIELDS, field))
      throw new MockInvalidFilter();
    const operator = next();
    const allowedOperators = metadataField
      ? metadataField.type === "boolean"
        ? BOOLEAN_METADATA_OPERATORS
        : METADATA_OPERATORS
      : MOCK_ASSET_FILTER_FIELDS[field]!.operators;
    if (operator.kind !== "operator" || !allowedOperators.includes(operator.text))
      throw new MockInvalidFilter();
    const normalizedOperator = metadataField
      ? (RSQL_OPERATOR_ALIASES[operator.text] ?? operator.text)
      : operator.text;
    let texts: string[];
    if (peek()?.kind === "paren" && peek()?.text === "(") {
      next();
      texts = [value()];
      while (peek()?.kind === "logic" && peek()?.text === "or") {
        next();
        texts.push(value());
      }
      if (next().text !== ")") throw new MockInvalidFilter();
    } else {
      texts = [value()];
    }
    if (texts.length > 1 && normalizedOperator !== "=in=" && normalizedOperator !== "=out=")
      throw new MockInvalidFilter();
    return {
      type: "comparison",
      field,
      operator: normalizedOperator,
      metadataField,
      values: texts.map((text) =>
        metadataField
          ? readMetadataFilterValue(metadataField, text, normalizedOperator)
          : readFilterValue(field, text),
      ),
    };
  };
  const conjunction = (): FilterNode => {
    const nodes = [term()];
    while (peek()?.kind === "logic" && peek()?.text === "and") {
      next();
      nodes.push(term());
    }
    return nodes.length === 1 ? nodes[0]! : { type: "and", nodes };
  };
  const alternatives = (): FilterNode => {
    const nodes = [conjunction()];
    while (peek()?.kind === "logic" && peek()?.text === "or") {
      next();
      nodes.push(conjunction());
    }
    return nodes.length === 1 ? nodes[0]! : { type: "or", nodes };
  };
  const node = alternatives();
  if (position !== tokens.length) throw new MockInvalidFilter();
  return node;
};

const readField = (item: Record<string, unknown>, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined,
      item,
    );

/** `*` matches any run of characters, regardless of case; every other character itself. */
const wildcard = (pattern: string) =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`,
    "isu",
  );

const matchesMetadataComparison = (
  item: Record<string, unknown>,
  field: MockMetadataField,
  operator: string,
  values: FilterValue[],
): boolean => {
  const actual = readMetadataValue(
    item as { metadata?: ReadonlyArray<{ id: string; value: unknown }> | null },
    field,
  );
  const [value] = values;
  if (actual === null) {
    if (operator === "==") return value === null;
    if (operator === "=in=") return values.includes(null);
    return false;
  }
  const isStringLike = field.type === "string" || field.type === "date" || field.type === "url";
  if (
    (operator === "==" || operator === "!=") &&
    isStringLike &&
    typeof value === "string" &&
    value.includes("*")
  ) {
    const matched = wildcard(value).test(String(actual));
    return operator === "==" ? matched : !matched;
  }
  switch (operator) {
    case "==":
      return actual === value;
    case "!=":
      return value === null ? true : actual !== value;
    case "=in=":
      return values.some((expected) => expected !== null && actual === expected);
    case "=out=":
      return !values.some((expected) => expected !== null && actual === expected);
  }
  if (value === null) return false;
  const order = compareValues(actual, value);
  switch (operator) {
    case ">":
      return order > 0;
    case ">=":
      return order >= 0;
    case "<":
      return order < 0;
    default:
      return order <= 0;
  }
};

/** Compares like SQL: a missing value never matches, except `== null`. */
const matchesComparison = (
  item: Record<string, unknown>,
  { field, operator, values, metadataField }: Extract<FilterNode, { type: "comparison" }>,
): boolean => {
  if (metadataField) return matchesMetadataComparison(item, metadataField, operator, values);
  const actual = readField(item, field) ?? null;
  const [value] = values;
  // An asset without tags has none of them.
  if (actual === null && MOCK_ASSET_FILTER_FIELDS[field]!.kind === "list")
    return operator === "=out=";
  if (actual === null) return operator === "==" && value === null;
  if (operator === "!=" && value === null) return true;
  // Each tag counts as the asset's value.
  const actuals = Array.isArray(actual) ? actual : [actual];
  const equals = (expected: FilterValue) => actuals.some((each) => each === expected);
  if (
    (operator === "==" || operator === "!=") &&
    typeof value === "string" &&
    value.includes("*")
  ) {
    const pattern = wildcard(value);
    const matched = actuals.some((each) => typeof each === "string" && pattern.test(each));
    return operator === "==" ? matched : !matched;
  }
  switch (operator) {
    case "==":
      return equals(value!);
    case "!=":
      return !equals(value!);
    case "=in=":
      return values.some(equals);
    case "=out=":
      return !values.includes(null) && !values.some(equals);
  }
  if (value === null) return false;
  const order = compareValues(actual, value);
  switch (operator) {
    case ">":
      return order > 0;
    case ">=":
      return order >= 0;
    case "<":
      return order < 0;
    default:
      return order <= 0;
  }
};

const matchesNode = (item: Record<string, unknown>, node: FilterNode): boolean =>
  node.type === "comparison"
    ? matchesComparison(item, node)
    : node.type === "and"
      ? node.nodes.every((child) => matchesNode(item, child))
      : node.nodes.some((child) => matchesNode(item, child));

/**
 * Applies an RSQL `filter` like the API (zodbase/rsql with MOCK_ASSET_FILTER_FIELDS): only the
 * listed fields, each with its own operators, `;` (and) binding tighter than `,` (or), and parentheses. Throws
 * `MockInvalidFilter` for any filter the API refuses with `filter/invalid`.
 */
export const filterAssets = <T>(
  items: T[],
  filter: string | null | undefined,
  metadataFields: readonly MockMetadataField[] = [],
): T[] => {
  if (!filter) return items;
  const metadataById = new Map(metadataFields.map((field) => [field.id, field]));
  const node = parseFilter(filter, metadataById);
  return items.filter((item) => matchesNode(item as Record<string, unknown>, node));
};

const MAX_SEARCH_TOKENS = 8;
type AssetSearchResult = AssetSearchResponse["items"][number];
type SearchField = AssetSearchResult["matchedFields"][number];

/**
 * The keyword fields the API searches, in the order it reports matches. `extractedText` is the
 * asset's retained text: empty unless its content is stored.
 */
const searchFieldValues = (asset: Asset, extractedText: string): Array<[SearchField, string]> => [
  ["name", asset.name],
  ["id", asset.id],
  ["externalId", asset.externalId ?? ""],
  ["tags", asset.tags?.join(" ") ?? ""],
  // The API leaves these out while the content is withheld, as the asset's own fields are then.
  ["autoTags", asset.autoTags?.join(" ") ?? ""],
  ["altText", asset.altText ?? ""],
  ["type", asset.type],
  ["content.format", asset.content?.format ?? ""],
  ["content.extension", asset.content?.extension ?? ""],
  ["classification.moderation.decision", asset.classification.moderation.decision ?? "pending"],
  ["content.extractedText", extractedText],
];

/** The API's keyword score for the whole lowercased query. */
const keywordScore = (values: Map<SearchField, string>, query: string): number => {
  const id = values.get("id")!;
  const externalId = values.get("externalId")!;
  const name = values.get("name")!;
  if (id === query) return 1000;
  if (externalId === query) return 950;
  if (name === query) return 900;
  if (id.startsWith(query)) return 800;
  if (externalId.startsWith(query)) return 750;
  if (name.startsWith(query)) return 700;
  if (startsWord(name, query)) return 600;
  if (startsWord(values.get("tags")!, query)) return 500;
  if (startsWord(values.get("autoTags")!, query)) return 450;
  return 100;
};

/** The fields a token matches only at the start of a word, like the API's (AssetSearch.ts). */
const WORD_FIELDS: ReadonlySet<SearchField> = new Set(["name", "tags", "autoTags", "altText"]);

/** Whether `token` starts a word of `value`: at its start, or after a space, `-`, `_`, `.`, `/` or `"`. */
const startsWord = (value: string, token: string): boolean => {
  for (let index = value.indexOf(token); index >= 0; index = value.indexOf(token, index + 1))
    if (index === 0 || ' -_./"'.includes(value[index - 1]!)) return true;
  return false;
};

/** Whether `token` matches the field: at the start of a word of a word field, anywhere in others. */
const matchesField = (field: SearchField, value: string, token: string): boolean =>
  WORD_FIELDS.has(field) ? startsWord(value, token) : value.includes(token);

/**
 * Keyword search as the API runs it: every whitespace-separated token (case-insensitive, at
 * most 8) must match some searchable field (name, tags, autoTags and altText at the start of a
 * word, the others anywhere), including the asset's retained text, which
 * `extractedTexts` maps by asset ID. Results are ranked by the API's score, then newest first.
 */
export const searchAssets = (
  assets: Asset[],
  extractedTexts: ReadonlyMap<string, string>,
  query: string,
  limit: number,
): AssetSearchResult[] => {
  const normalized = query.trim().toLowerCase();
  const tokens = [...new Set(normalized.split(/\s+/).filter(Boolean))].slice(0, MAX_SEARCH_TOKENS);
  if (tokens.length === 0) return [];
  return assets
    .map((asset) => {
      const fields = searchFieldValues(asset, extractedTexts.get(asset.id) ?? "").map(
        ([field, value]) => [field, value.toLowerCase()] as [SearchField, string],
      );
      const matches = tokens.every((token) =>
        fields.some(([field, value]) => matchesField(field, value, token)),
      );
      return {
        asset,
        matches,
        score: keywordScore(new Map(fields), normalized),
        matchedFields: fields
          .filter(([field, value]) => tokens.some((token) => matchesField(field, value, token)))
          .map(([field]) => field),
      };
    })
    .filter((result) => result.matches)
    .sort((a, b) => b.score - a.score || b.asset.createdAt - a.asset.createdAt)
    .slice(0, limit)
    .map(({ asset, score, matchedFields }) => ({ asset, score, matchedFields }));
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `target` with `patch` applied as a JSON Merge Patch (RFC 7396), like the API's PATCH endpoints:
 * objects merge member by member, `null` removes a member, and anything else (arrays included)
 * replaces it.
 */
export const applyMergePatch = (target: unknown, patch: unknown): unknown => {
  if (!isPlainObject(patch)) return structuredClone(patch);
  const result: Record<string, unknown> = isPlainObject(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];
    else if (value !== undefined) result[key] = applyMergePatch(result[key], value);
  }
  return result;
};
