import { MOCK_VALIDATION_MESSAGE_INDEX, MOCK_VALIDATION_MESSAGES } from "./MockValidationMessages";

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

/**
 * The message the API's validation gives for one issue: `operation` is the SDK operation whose
 * request it refuses (such as `assets.decide`), `path` the field (`.`-separated, array items by
 * index, empty for the whole request), `value` what was sent there (`undefined` when it was left
 * out) and `key` an unknown field's name. A field the table doesn't hold gets zod's "Invalid
 * input".
 */
export const mockValidationMessage = (
  operation: string,
  path: string,
  code: string,
  value: unknown,
  key?: string,
): string => {
  const pattern = path === "" ? "" : path.replace(/(^|\.)\d+(?=\.|$)/g, "$1*");
  const index = MOCK_VALIDATION_MESSAGE_INDEX[`${operation} ${pattern} ${code}`];
  if (index === undefined) return "Invalid input";
  return MOCK_VALIDATION_MESSAGES[index]!.replaceAll("{received}", receivedType(value))
    .replaceAll(
      "{number}",
      typeof value === "number" && Number.isFinite(value) && !Number.isInteger(value)
        ? "int"
        : "number",
    )
    .replaceAll("{key}", key ?? "");
};
