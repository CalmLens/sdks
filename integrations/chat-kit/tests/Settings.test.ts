import { describe, expect, test } from "bun:test";
import { readModerationSettings, SettingsError } from "../src/index.ts";

const defaults = { timeoutMs: 1_200, maxTimeoutMs: 5_000, failureMode: "open" as const };
const base = { CALMLENS_API_KEY: "key", CALMLENS_PROJECT_ID: "project" };

const errorVariable = (env: Record<string, string>): string | undefined => {
  try {
    readModerationSettings(env, defaults);
  } catch (error) {
    if (error instanceof SettingsError) return error.variable;
    throw error;
  }
  return undefined;
};

describe("readModerationSettings", () => {
  test("uses the integration's defaults when only the key and project are set", () => {
    const settings = readModerationSettings(base, defaults);
    expect(settings).toMatchObject({ timeoutMs: 1_200, failureMode: "open", contextMessages: 5 });
    expect([...settings.removeDecisions].sort()).toEqual(["age-restricted", "blocked", "purged"]);
  });

  test("reads every setting from the environment", () => {
    const settings = readModerationSettings(
      {
        ...base,
        CALMLENS_TIMEOUT_MS: "800",
        CALMLENS_FAILURE_MODE: "Closed",
        CALMLENS_REMOVE_DECISIONS: "blocked, limited",
        CALMLENS_CONTEXT_MESSAGES: "0",
        CALMLENS_MODERATE_IMAGES: "false",
        CALMLENS_UPLOADER_ID: "upl_1",
      },
      defaults,
    );
    expect(settings).toMatchObject({
      timeoutMs: 800,
      failureMode: "closed",
      contextMessages: 0,
      moderateImages: false,
      uploaderId: "upl_1",
    });
    expect([...settings.removeDecisions].sort()).toEqual(["blocked", "limited"]);
  });

  test("names the variable that is missing or invalid", () => {
    expect(errorVariable({ CALMLENS_PROJECT_ID: "p" })).toBe("CALMLENS_API_KEY");
    expect(errorVariable({ ...base, CALMLENS_TIMEOUT_MS: "9000" })).toBe("CALMLENS_TIMEOUT_MS");
    expect(errorVariable({ ...base, CALMLENS_FAILURE_MODE: "maybe" })).toBe(
      "CALMLENS_FAILURE_MODE",
    );
    expect(errorVariable({ ...base, CALMLENS_REMOVE_DECISIONS: "spam" })).toBe(
      "CALMLENS_REMOVE_DECISIONS",
    );
  });
});
