import {
  MOCK_VALIDATION_COERCED,
  MOCK_VALIDATION_MESSAGE_INDEX,
  MOCK_VALIDATION_MESSAGES,
} from "./MockValidationMessages";

/** Why a field is refused, where the API's message for a field and code depends on it. */
export type MockValidationVariant = "too-long" | "reserved" | "slash" | "duplicate" | "too-many";

/** zod's name for the type of a value, as the API's messages give it. */
const receivedType = (value: unknown) =>
  value === undefined
    ? "undefined"
    : value === null
      ? "null"
      : Array.isArray(value)
        ? "array"
        : typeof value === "number" && Number.isNaN(value)
          ? "NaN"
          : typeof value;

/** A value as `z.coerce.number()` reads it, with JavaScript's `Number`. */
const coerced = (value: unknown): number =>
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean" ||
  value === null
    ? Number(value)
    : Number.NaN;

/**
 * The message the API's validation gives for one issue: `operation` is the SDK operation whose
 * request it refuses (such as `assets.decide`), `path` the field (`.`-separated, array items by
 * index, empty for the whole request), `value` what was sent there (`undefined` when it was left
 * out), `key` an unknown field's name or a sort's repeated field, and `variant` the reason, where
 * the API words one field's refusals differently. A field the table doesn't hold gets zod's
 * "Invalid input". A field the API coerces to a number is read as a number first.
 */
export const mockValidationMessage = (
  operation: string,
  path: string,
  code: string,
  value: unknown,
  key?: string,
  variant?: MockValidationVariant,
): string => {
  const pattern = path === "" ? "" : path.replace(/(^|\.)\d+(?=\.|$)/g, "$1*");
  const base = `${operation} ${pattern} ${code}`;
  const index =
    (variant === undefined ? undefined : MOCK_VALIDATION_MESSAGE_INDEX[`${base} ${variant}`]) ??
    MOCK_VALIDATION_MESSAGE_INDEX[base];
  if (index === undefined) return "Invalid input";
  const read = MOCK_VALIDATION_COERCED.has(`${operation} ${pattern}`) ? coerced(value) : value;
  return MOCK_VALIDATION_MESSAGES[index]!.replaceAll("{received}", receivedType(read))
    .replaceAll(
      "{number}",
      typeof read === "number" && Number.isFinite(read) && !Number.isInteger(read)
        ? "int"
        : "number",
    )
    .replaceAll("{key}", key ?? "");
};
