import { describe, expect, test } from "bun:test";
import { CATEGORIES, composeUploadName, getSubmissionState } from "./feedback.js";

describe("composeUploadName", () => {
  test("carries the category, the trimmed message, the reply address and the file name", () => {
    const name = composeUploadName({
      category: "idea",
      message: "  Dark mode for the dashboard  ",
      email: " sam@example.com ",
      fileName: "dashboard.png",
    });
    expect(name.startsWith(CATEGORIES.idea)).toBe(true);
    expect(name).toContain("Dark mode for the dashboard");
    expect(name).not.toContain("  Dark mode");
    expect(name).toContain("sam@example.com");
    expect(name).not.toContain(" sam@example.com ");
    expect(name.split("\n").at(-1)).toContain("dashboard.png");
  });

  test("leaves the reply address out when none was given", () => {
    const fileName = "broken.png";
    const withEmail = composeUploadName({
      category: "bug",
      message: "Broken",
      email: "a@b.co",
      fileName,
    });
    const withoutEmail = composeUploadName({
      category: "bug",
      message: "Broken",
      email: "  ",
      fileName,
    });
    expect(withEmail).toContain("a@b.co");
    expect(withoutEmail).not.toContain("a@b.co");
    expect(withoutEmail.length).toBeLessThan(withEmail.length);
  });

  test("files an unknown category as other", () => {
    expect(
      composeUploadName({ category: "spam", message: "Hi", fileName: "a.png" }).startsWith(
        CATEGORIES.other,
      ),
    ).toBe(true);
  });
});

describe("getSubmissionState", () => {
  const complete = (status) => ({ stage: "complete", status, assetId: "asset-1" });

  test("is a draft with no screenshot or one waiting to be sent", () => {
    expect(getSubmissionState(undefined).state).toBe("draft");
    expect(getSubmissionState({ stage: "selected" }).state).toBe("draft");
  });

  test.each(["queued", "uploading", "checking"])("is sending while %s", (stage) => {
    expect(getSubmissionState({ stage }).state).toBe("sending");
  });

  test.each(["allowed", "limited", "age-restricted", "pending", undefined])(
    "accepts a screenshot whose status is %s",
    (status) => {
      expect(getSubmissionState(complete(status))).toEqual({
        state: "sent",
        status,
        assetId: "asset-1",
      });
    },
  );

  test.each(["blocked", "purged"])("refuses a %s screenshot", (status) => {
    expect(getSubmissionState(complete(status))).toEqual({ state: "refused", status });
  });

  test("lets an upload error be retried", () => {
    expect(
      getSubmissionState({ stage: "failed", errorCode: "upload-preset/daily-limit-reached" }),
    ).toEqual({ state: "failed", errorCode: "upload-preset/daily-limit-reached", retryable: true });
  });

  test("needs a different file when the uploader refused it before sending", () => {
    expect(getSubmissionState({ stage: "failed", errorCode: "file/too-large" })).toEqual({
      state: "failed",
      errorCode: "file/too-large",
      retryable: false,
    });
  });
});
