import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { makePdf } from "../../../javascript/ui-tests/pdf-fixture";
import { captureMedia, captureStates, frame } from "./hydration/interactions";
import { extra, type Framework, frameworks, names, type Scenario } from "./hydration/widgets";

// Web components upgrade light DOM. Other bindings retain the server content unless
// a viewer, media load or signed-in session replaces a read-only preview.
const enhanced = new Set<Scenario>([
  ...(Object.keys(extra) as Scenario[]),
  "CalmLensMediaPicker",
  "CalmLensSpreadsheet",
  "CalmLensDocument",
  "SignedComments",
  "AssetDocument",
  "AssetSpreadsheet",
  "AssetImage",
  "AssetWebsite",
  // Its length shows once the file has loaded
  "CalmLensAudio",
  "AssetAudio",
]);

async function screenshots(page: Page, scenarios: Scenario[]) {
  const shots = new Map<string, Buffer>();

  for (const name of scenarios) {
    const root = page.locator(`#${name}`);
    await frame(root);
    // Lazy images and responsive sources can swap while a viewer mounts.
    await expect
      .poll(() =>
        root.evaluate((el) =>
          Array.from(el.querySelectorAll("img"))
            .filter((img) => img.currentSrc || img.src)
            .every((img) => img.complete && img.naturalWidth > 0),
        ),
      )
      .toBe(true);
    await expect
      .poll(() =>
        root.evaluate((el) =>
          Array.from(el.querySelectorAll("video,audio")).every(
            (media) => (media as HTMLMediaElement).readyState >= 1,
          ),
        ),
      )
      .toBe(true);
    await root.evaluate(async (el) => {
      await Promise.all(
        Array.from(el.querySelectorAll("img"))
          .filter((img) => img.naturalWidth > 0)
          .map((img) => img.decode().catch(() => {})),
      );
    });
    // Hiding the caret would leave style attributes on inputs before hydration.
    shots.set(name, await root.screenshot({ caret: "initial", animations: "disabled" }));
  }
  return shots;
}
async function mounted(page: Page, framework: Framework, fresh: boolean) {
  const failures = await page.evaluate(
    async ({ framework, fresh }) => {
      const path = "/e2e/hydration/client.ts";
      return (await import(path)).start(framework, fresh);
    },
    { framework, fresh },
  );
  expect(failures).toEqual([]);
  const signed = page.locator("#SignedComments");
  await expect(
    signed.getByText("Thanks, Ada!", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page.locator("#CalmLensSpreadsheet").getByText("Apples", { exact: true }),
  ).toBeVisible();
  const picker = page.locator("#CalmLensMediaPicker");

  await expect(signed.getByRole("textbox").first()).toBeVisible();
  await expect(picker.getByRole("option")).toHaveCount(2);
  await expect(page.locator("#AssetWebsite").getByRole("link")).toBeVisible();
  await expect(page.locator("#AssetRestricted").getByText("Restricted preview")).toBeVisible();
  const shots = await screenshots(
    page,
    names.filter((name) => !(name in extra)),
  );
  if (framework !== "elements") {
    const loads = await page.evaluate(async () => {
      const path = "/e2e/hydration/client.ts";
      return (await import(path)).mediaLoads;
    });
    expect(loads).toEqual({ AssetAudio: 1, AssetVideo: 1 });
  }
  await captureMedia(page, shots, false);
  const uploader = page.locator("#CalmLensUploader");
  await uploader
    .locator('input[type="file"]')
    .first()
    .setInputFiles({ name: "Studio.txt", mimeType: "text/plain", buffer: Buffer.from("studio") });
  await expect(uploader.getByRole("progressbar")).toHaveAttribute("value", "50");
  await frame(uploader);
  shots.set("Uploading", await uploader.screenshot());
  await page.evaluate(() => window.dispatchEvent(new Event("interrupt-upload")));
  await expect(uploader.getByRole("button", { name: "Retry upload" })).toBeVisible();
  shots.set("FailedUpload", await uploader.screenshot());
  await captureStates(page, shots);
  return shots;
}

for (const [colorScheme, width] of [
  ["light", 1280],
  ["dark", 375],
  ["dark", 1280],
  ["light", 375],
] as const) {
  test.describe(`${colorScheme} at ${width}px`, () => {
    test.use({ colorScheme, viewport: { width, height: 800 }, reducedMotion: "reduce" });
    for (const framework of frameworks) {
      test(`${framework} preserves widget appearance when hydrating`, async ({
        page,
      }, testInfo) => {
        test.setTimeout(240000);
        page.setDefaultTimeout(8000);
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("console", (message) => {
          // Strip Firefox's trailing `{file: ".../hydration?..."}` source tag so URL paths don't
          // match hydration warnings.
          const text = message.text().replace(/\{file:\s*"[^"]*"[^}]*\}/g, "");
          if (
            ["warning", "error"].includes(message.type()) &&
            /\b(?:hydrat\w*|mismatch\w*)\b/i.test(text)
          )
            errors.push(message.text());
        });
        const thumb = await readFile(
          new URL("../../../javascript/test-files/test_small.png", import.meta.url),
        );
        const image = await readFile(new URL("./hydration/bars.png", import.meta.url));
        const video = await readFile(new URL("./hydration/clip.webm", import.meta.url));
        const audio = await readFile(new URL("./hydration/silence.mp3", import.meta.url));
        // Hold the attachment upload in flight until the reader removes it.
        await page.route("https://upload.invalid/**", () => {});
        await page.route("https://cdn.calmlens.com/**", (route) => {
          const url = new URL(route.request().url());
          if (url.pathname.endsWith("/embed/human-check"))
            return route.fulfill({
              contentType: "text/html",
              body: '<script>parent.postMessage({calmlensHumanCheck:1,type:"not-required"},"*")</script>',
            });
          if (
            url.pathname.endsWith("/placeholder") ||
            (url.pathname.endsWith("/preview") && !url.pathname.endsWith("_thumb/preview"))
          )
            return route.fulfill({ contentType: "image/png", body: image });
          if (url.pathname.endsWith("_pending/info") || url.pathname.includes("_waiting/")) return;
          const headers = { "access-control-allow-origin": "*" };
          if (url.pathname.endsWith("_broken/info"))
            return route.fulfill({
              headers,
              json: {
                projectId: "proj_8fK2mQx7Lp4NvB3tRz9Y",
                id: "asset_1_broken",
                type: "image",
                availability: "unavailable",
                content: { rendered: { kind: "image", width: 640, height: 360 } },
              },
            });
          if (url.pathname.includes("_broken/") || url.pathname.includes("_expired/"))
            return route.fulfill({ headers, status: 403, body: "" });
          if (url.pathname.includes("_report/"))
            return route.fulfill({
              headers,
              contentType: "application/pdf",
              body: Buffer.from(makePdf(["Studio notes", "Second page"])),
            });
          const body = url.pathname.endsWith("_video/rendered")
            ? video
            : url.pathname.endsWith("_audio/rendered")
              ? audio
              : null;
          if (url.pathname.endsWith("_thumb/preview"))
            return route.fulfill({ contentType: "image/png", body: thumb });
          if (!body) return route.fulfill({ contentType: "image/png", body: image });
          const contentType = body === video ? "video/webm" : "audio/mpeg";
          const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range ?? "");
          if (!range) return route.fulfill({ contentType, body });
          const start = Number(range[1]);
          const end = Math.min(Number(range[2] || body.length - 1), body.length - 1);
          return route.fulfill({
            contentType,
            status: 206,
            headers: {
              "content-range": `bytes ${start}-${end}/${body.length}`,
              "accept-ranges": "bytes",
            },
            body: body.subarray(start, end + 1),
          });
        });
        const url = `/hydration?framework=${framework}`;
        const open = async (path: string) => {
          const response = await page.goto(path, { waitUntil: "domcontentloaded" });
          expect(response?.status()).toBe(200);
          await page.evaluate(async () => {
            await document.fonts.ready;
            for (const fragment of document.querySelectorAll<HTMLTemplateElement>(
              "template[data-defer]",
            ))
              fragment.replaceWith(document.importNode(fragment.content, true));
          });
        };
        await open(url);
        const stable = names.filter((name) => framework !== "elements" && !enhanced.has(name));
        const before = await screenshots(page, stable);
        if (framework !== "elements") {
          await captureMedia(page, before, true);
          // Guarantee the original image failed before any handlers were attached.
          const expired = page.locator("#AssetRecovered img[alt=Landscape]");
          await expired.scrollIntoViewIfNeeded();
          await expect
            .poll(() =>
              expired.evaluate((node) => {
                const image = node as HTMLImageElement;
                return image.complete && image.naturalWidth === 0;
              }),
            )
            .toBe(true);
        }
        const after = await mounted(page, framework, false);
        await page.evaluate(() => localStorage.clear());
        await open(`${url}&fresh`);
        const client = await mounted(page, framework, true);
        expect(errors).toEqual([]);
        for (const [phase, reference] of [
          ["server", before],
          ["client", client],
        ] as const) {
          for (const [name, expected] of reference) {
            const shot = after.get(name)!;
            const matches = shot.equals(expected);
            if (!matches) {
              await testInfo.attach(`${name}-${phase}`, {
                body: expected,
                contentType: "image/png",
              });
              await testInfo.attach(`${name}-hydrated`, { body: shot, contentType: "image/png" });
            }
            expect.soft(matches, `${name} differs from ${phase}`).toBe(true);
          }
        }
      });
    }
  });
}
