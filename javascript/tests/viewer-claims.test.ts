import { describe, expect, test } from "bun:test";
import { parseViewerClaims } from "../src/client/CalmLensViewerClaims";

describe("viewer claims without zod", () => {
  test("keep a string region and boolean ageConfirmed, leaving which regions exist to the CDN", () => {
    expect(parseViewerClaims({ ageConfirmed: false, region: "GB" })).toEqual({
      region: "GB",
      ageConfirmed: false,
    });
    // Not a country the CDN serves today: the CDN answers viewer-region/invalid, not the SDK.
    expect(parseViewerClaims({ region: "XX" })).toEqual({ region: "XX" });
  });

  test("refuse what can't be sent as claims", () => {
    for (const value of [
      { region: 49 },
      { ageConfirmed: "yes" },
      { region: "DE", extra: 1 },
      [],
      null,
      "DE",
    ]) {
      expect(parseViewerClaims(value), JSON.stringify(value)).toBeUndefined();
    }
  });
});
