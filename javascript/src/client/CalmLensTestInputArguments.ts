import * as z from "zod";
import { TEST_INPUT_KEY_PATTERN } from "../contract/TestTriggers.js";
import { invalidArgument } from "./CalmLensError";

/**
 * Runs a test input generator with the caller's scenario and key, reporting an invalid one as an
 * `sdk/invalid-argument` CalmLensError (naming the offending scenario field) instead of the
 * contract's raw validation error.
 */
export async function withValidTestInputArguments<Result>(
  key: string,
  generate: () => Promise<Result>,
): Promise<Result> {
  if (!TEST_INPUT_KEY_PATTERN.test(key))
    throw invalidArgument("key must be a test input key: 32 lowercase hexadecimal characters");
  try {
    return await generate();
  } catch (error) {
    if (error instanceof z.ZodError) {
      const [issue] = error.issues;
      const path = (issue?.path ?? []).map((segment) =>
        typeof segment === "number" ? segment : String(segment),
      );
      // A refused qualifier says why: `unknown-qualifier`, `input-type-qualifier` or
      // `repeated-qualifier` (TEST_INPUT_QUALIFIER_ERRORS).
      const reason =
        issue?.code === "custom" && typeof issue.params?.reason === "string"
          ? issue.params.reason
          : undefined;
      throw invalidArgument(
        `Invalid test scenario at ${path.length ? path.join(".") : "scenario"}: ${issue?.message ?? error.message}`,
        reason ? { path, reason } : { path },
      );
    }
    // The contract's generators throw RangeError only for an argument they can't encode: an
    // unsupported signal or a scenario too large to sign.
    if (error instanceof RangeError) throw invalidArgument(error.message);
    throw error;
  }
}
