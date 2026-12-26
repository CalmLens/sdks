// Compares each state of each widget as a server renders it with the same widget running, pixel for
// pixel. No difference is allowed: a state that can't match says why in `exceptions`.
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { expect, type Page, type TestInfo, test } from "@playwright/test";
import { ORIGIN, OUT, serve } from "./fixtures";
import { ENVIRONMENTS, type Environment, pageHtml } from "./pages";

const { widgets, states, html } = JSON.parse(readFileSync(`${OUT}/server.json`, "utf8")) as {
  widgets: string[];
  /** By widget and state, what can't match in an environment and why. */
  states: Record<string, Record<string, Partial<Record<Environment, string>>>>;
  html: Record<string, string>;
};
const SCRIPT = '<script type="module" src="/client/client.js"></script>';

/** Chromium now and then can't take one on a busy machine. */
const screenshot = async (page: Page) => {
  for (let tries = 1; ; tries++) {
    try {
      return await page.screenshot({ fullPage: true });
    } catch (error) {
      if (tries === 3 || !String(error).includes("Unable to capture screenshot")) throw error;
      await page.waitForTimeout(250);
    }
  }
};

/** The page once nothing in it is loading and it has stopped changing. */
const capture = async (page: Page) => {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const loading = () =>
      [...document.images].some((image) => !image.complete) ||
      [...document.querySelectorAll("video, audio")].some((node) => {
        const media = node as HTMLMediaElement;
        // Not a stream, which is left loading
        const file = /^https:.*(?<!_waiting)\/rendered/.test(media.src);
        return file && !media.error && media.readyState < 2;
      });
    while (loading()) await new Promise((resolve) => setTimeout(resolve, 20));
    // A narrow player fits its duration in or not by when the file loaded, so it starts from
    // one it does fit
    for (const audio of document.querySelectorAll<HTMLAudioElement>("audio[controls]")) {
      audio.style.cssText = "inline-size: 600px; max-inline-size: none";
      await new Promise((resolve) => setTimeout(resolve, 100));
      audio.style.cssText = "";
    }
    // Focus moves into a dialog only when script opens it
    (document.activeElement as HTMLElement | null)?.blur();
  });
  let shot = await screenshot(page);
  for (let tries = 0; tries < 20; tries++) {
    await page.waitForTimeout(60);
    const next = await screenshot(page);
    if (next.equals(shot)) break;
    shot = next;
  }
  const [box, busy] = await page.evaluate(() => {
    const host = document.getElementById("host")!;
    // The server's widget is inside the element `attach` finds it by
    const widget = host.hasAttribute("data-cl-attach") ? host.firstElementChild! : host;
    const { x, y, width, height } = widget.getBoundingClientRect();
    const busy = ':is([aria-busy=""], [aria-busy="true"])';
    const loading = host.matches(busy) || host.querySelector(busy) !== null;
    return [{ x, y, width, height }, loading] as const;
  });
  return { shot, box, busy };
};

/** How many pixels differ, with an image of where. */
const difference = (page: Page, first: Buffer, second: Buffer) =>
  page.evaluate(
    async (images) => {
      const bitmaps = await Promise.all(
        images.map(async (data) =>
          createImageBitmap(
            new Blob([Uint8Array.from(atob(data), (character) => character.charCodeAt(0))]),
          ),
        ),
      );
      const width = Math.max(...bitmaps.map((bitmap) => bitmap.width));
      const height = Math.max(...bitmaps.map((bitmap) => bitmap.height));
      const [a, b] = bitmaps.map((bitmap) => {
        const context = new OffscreenCanvas(width, height).getContext("2d")!;
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, width, height).data;
      }) as [Uint8ClampedArray, Uint8ClampedArray];
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d")!;
      const output = context.createImageData(width, height);
      let count = 0;
      for (let index = 0; index < a.length; index += 4) {
        const same = [0, 1, 2, 3].every((offset) => a[index + offset] === b[index + offset]);
        if (!same) count++;
        const grey = 200 + (a[index]! / 255) * 55;
        output.data.set(same ? [grey, grey, grey, 255] : [255, 0, 0, 255], index);
      }
      context.putImageData(output, 0, 0);
      const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
      return {
        count,
        image: btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")),
      };
    },
    [first.toString("base64"), second.toString("base64")],
  );

type Capture = Awaited<ReturnType<typeof capture>>;

const expectSame = async (
  page: Page,
  info: TestInfo,
  [firstName, first]: [string, Capture],
  [secondName, second]: [string, Capture],
) => {
  expect.soft(first.box, `${firstName} and ${secondName} are the same size`).toEqual(second.box);
  if (first.shot.equals(second.shot)) return;
  const { count, image } = await difference(page, first.shot, second.shot);
  if (!count) return;
  const images = [
    [firstName, first.shot],
    [secondName, second.shot],
    [`${firstName}-${secondName}-diff`, Buffer.from(image, "base64")],
  ] as const;
  const paths = images.map(([name]) => info.outputPath(`${name}.png`));
  await Promise.all(images.map(([, body], index) => writeFile(paths[index]!, body)));
  expect.soft(count, `Pixels that differ. See:\n${paths.join("\n")}`).toBe(0);
};

test("covers every widget calmlens/ui exports, in every state it's given", () => {
  expect(Object.keys(states).sort()).toEqual([...widgets].sort());
  for (const [widget, cases] of Object.entries(states)) {
    expect(Object.keys(cases).length, `${widget} has cases`).toBeGreaterThan(0);
    for (const name of Object.keys(cases)) expect(html[`${widget}/${name}`]).toBeTruthy();
  }
});

for (const [widget, cases] of Object.entries(states)) {
  test.describe(widget, () => {
    for (const [name, exceptions] of Object.entries(cases)) {
      for (const environment of Object.keys(ENVIRONMENTS) as (keyof typeof ENVIRONMENTS)[]) {
        test(`${name}, ${environment}`, async ({ page }, info) => {
          test.skip(Boolean(exceptions[environment]), exceptions[environment]);
          const { width, ...rest } = ENVIRONMENTS[environment];
          await page.setViewportSize({ width, height: 700 });
          await page.emulateMedia({ colorScheme: "dark" in rest ? "dark" : "light" });
          let body = "";
          let script = "";
          const unknown = await serve(page, () => pageHtml(environment, body, script));
          const open = async (nextBody: string, nextScript = "") => {
            [body, script] = [nextBody, nextScript];
            await page.goto(ORIGIN);
          };
          const show = () =>
            page.evaluate(([w, n]) => window.show(w!, n!), [widget, name] as const);
          const served = html[`${widget}/${name}`]!;

          await open(served);
          const server = await capture(page);

          await open('<div id="host"></div>', SCRIPT);
          await show();
          const live = await capture(page);
          await expectSame(page, info, ["server", server], ["live", live]);

          await open(served, SCRIPT);
          await show();
          // The widget waits, hidden, until it has loaded. One that never does leaves the server's
          await page.waitForFunction(
            (busy) => Boolean(document.querySelector("#host > [hidden]")) === busy,
            live.busy,
          );
          const attached = await capture(page);
          await expectSame(page, info, ["attached", attached], ["live", live]);
          expect(unknown, "requests nothing answers").toEqual([]);
        });
      }
    }
  });
}
