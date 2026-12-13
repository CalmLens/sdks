import { expect, test } from "bun:test";
import { defaultConfig, validateConfig } from "../src/server/config";

const valid = { ...defaultConfig, apiKey: "clsk_x", projectId: "p" };

test("valid settings pass", () => {
  expect(() => validateConfig(valid)).not.toThrow();
});

test.each([
  ["apiKey", { apiKey: "" }],
  ["projectId", { projectId: undefined }],
  ["contentTypes", { contentTypes: { "api::a.a": { fields: "title" } } }],
  ["ageRestricted", { ageRestricted: "maybe" }],
  ["onError", { onError: "retry" }],
])("a bad %s stops startup", (field, change) => {
  expect(() => validateConfig({ ...valid, ...change })).toThrow(field);
});
