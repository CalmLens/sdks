import { invalidArgument } from "./CalmLensError";

type FilterDecision = "allowed" | "limited" | "age-restricted" | "blocked" | "purged";
type Value = string | number | boolean | null;
declare const expression: unique symbol;
export type AssetFilterExpression = string & { readonly [expression]: true };

function encode(value: Value) {
  if (typeof value === "number" && !Number.isFinite(value))
    throw invalidArgument("Filter numbers must be finite");
  return typeof value === "string"
    ? `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
    : String(value);
}
function listField<T extends Value>(name: string) {
  const list = (op: string, values: readonly T[]) => {
    if (!values.length) throw invalidArgument("A filter list needs a value");
    return `${name}=${op}=(${values.map(encode).join(",")})` as AssetFilterExpression;
  };
  return {
    oneOf: (...values: [T, ...T[]]) => list("in", values),
    noneOf: (...values: [T, ...T[]]) => list("out", values),
  };
}
function field<T extends Value>(name: string) {
  const compare = (op: string) => (value: T) =>
    `${name}${op}${encode(value)}` as AssetFilterExpression;
  return {
    ...listField<T>(name),
    eq: compare("=="),
    ne: compare("!="),
    lt: compare("<"),
    lte: compare("<="),
    gt: compare(">"),
    gte: compare(">="),
  };
}
/** Build an assets.list filter. String equality supports the API's * wildcard. */
export const AssetFilter = {
  // BEGIN GENERATED ASSET FIELDS
  id: field<string>("id"),
  parentId: field<string | null>("parentId"),
  folderId: field<string | null>("folderId"),
  uploaderId: field<string | null>("uploaderId"),
  createdAt: field<number>("createdAt"),
  updatedAt: field<number>("updatedAt"),
  type: field<string>("type"),
  name: field<string>("name"),
  externalId: field<string | null>("externalId"),
  externalUrl: field<string | null>("externalUrl"),
  authorId: field<string | null>("authorId"),
  tags: listField<string>("tags"),
  autoTags: listField<string>("autoTags"),
  altText: field<string | null>("altText"),
  autoTaggingStatus: field<string | null>("autoTaggingStatus"),
  visibility: field<string | null>("visibility"),
  uploadStatus: field<string>("upload.status"),
  uploadUpdatedAt: field<number | null>("upload.updatedAt"),
  classificationStatus: field<string>("classification.status"),
  classificationUpdatedAt: field<number | null>("classification.updatedAt"),
  classificationCompletedAt: field<number | null>("classification.completedAt"),
  decision: field<FilterDecision | null>("classification.moderation.decision"),
  contentStatus: field<string>("content.status"),
  contentRemovalReason: field<string | null>("content.removalReason"),
  contentUpdatedAt: field<number | null>("content.updatedAt"),
  contentFormat: field<string | null>("content.format"),
  contentExtension: field<string | null>("content.extension"),
  contentSizeInBytes: field<number | null>("content.sizeInBytes"),
  trashedAt: field<number | null>("trashedAt"),
  previousAssetId: field<string | null>("previousAssetId"),
  versionExternalId: field<string | null>("versionExternalId"),
  // END GENERATED ASSET FIELDS
  metadata(id: string) {
    if (!/^[a-zA-Z][a-zA-Z0-9._-]{0,127}$/.test(id))
      throw invalidArgument("Invalid metadata field ID");
    return field<Value>(`metadata.${id}`);
  },
  and: (...terms: [AssetFilterExpression, AssetFilterExpression, ...AssetFilterExpression[]]) =>
    `(${terms.join(";")})` as AssetFilterExpression,
  or: (...terms: [AssetFilterExpression, AssetFilterExpression, ...AssetFilterExpression[]]) =>
    `(${terms.join(",")})` as AssetFilterExpression,
};
export function assetSort(
  field: "createdAt" | "id" | { metadata: string },
  direction: "asc" | "desc" = "asc",
) {
  if (typeof field !== "string") AssetFilter.metadata(field.metadata);
  return (
    (direction === "desc" ? "-" : "") +
    (typeof field === "string" ? field : `metadata.${field.metadata}`)
  );
}
