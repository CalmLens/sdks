import { afterEach, describe, expect, it } from "bun:test";
import { tokenRequestHeaders } from "../src/ui/TokenRequest";

describe("tokenRequestHeaders", () => {
  afterEach(() => {
    for (const meta of document.querySelectorAll('meta[name="csrf-token"]')) meta.remove();
  });

  const declareCsrf = (token: string) => {
    const meta = document.createElement("meta");
    meta.name = "csrf-token";
    meta.content = token;
    document.head.append(meta);
  };

  it("sends the page's CSRF token to its own origin", () => {
    declareCsrf("csrf_1");
    expect(tokenRequestHeaders("/api/upload-token")["x-csrf-token"]).toBe("csrf_1");
    expect(tokenRequestHeaders(`${location.origin}/api/upload-token`)["x-csrf-token"]).toBe(
      "csrf_1",
    );
  });

  it("never sends it to another origin", () => {
    declareCsrf("csrf_1");
    expect(tokenRequestHeaders("https://tokens.example/upload-token")).toEqual({
      "content-type": "application/json",
    });
  });

  it("sends JSON alone when the page declares no CSRF token", () => {
    expect(tokenRequestHeaders("/api/upload-token")).toEqual({
      "content-type": "application/json",
    });
  });
});
