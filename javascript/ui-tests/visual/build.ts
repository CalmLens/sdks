// Makes what the visual tests compare: each case's HTML, as a server with no DOM or network renders
// it, and the script that runs the same cases live.
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as ui from "../../src/ui";
import { CASES, type VisualCase } from "./cases";
import { NOW } from "./pages";

if (typeof document !== "undefined" || typeof window !== "undefined")
  throw Error("Expected a server runtime");
globalThis.fetch = (() => {
  throw Error("Rendering made a request");
}) as unknown as typeof fetch;
// The browser's clock is stopped at the same time
Date.now = () => NOW;
globalThis.Date = class extends Date {
  constructor(...given: unknown[]) {
    super(...((given.length ? given : [NOW]) as [number]));
  }
} as DateConstructor;

const out = `${tmpdir()}/calmlens-visual`;
await mkdir(out, { recursive: true });

const widgets = Object.entries(ui)
  // The viewers' earlier names are the same widgets
  .filter(([name, value]) => /^[a-z].*(?<!Viewer)Widget$/.test(name) && typeof value === "object")
  .map(([name]) => name);
const html: Record<string, string> = {};
const states: Record<string, Record<string, VisualCase["exceptions"]>> = {};
for (const [widget, cases] of Object.entries(CASES)) {
  states[widget] = {};
  for (const [name, { widget: token, options, exceptions }] of Object.entries(cases)) {
    states[widget][name] = exceptions ?? {};
    html[`${widget}/${name}`] = ui.renderWidget(token, options as never, { id: "host" });
  }
}

const { outputs } = await Bun.build({
  entrypoints: [`${import.meta.dir}/client.ts`],
  target: "browser",
  splitting: true,
  outdir: `${out}/client`,
});
if (!outputs.length) throw Error("The client wasn't built");
await Bun.write(`${out}/styles.css`, ui.CALMLENS_STYLES);
await Bun.write(`${out}/server.json`, JSON.stringify({ widgets, states, html }));
