// Renders every widget as a server does: no DOM, and no requests.
import { renderWidget } from "../src/ui";
import { FIXTURES } from "./attach-fixtures";

if (typeof document !== "undefined" || typeof window !== "undefined")
  throw Error("Expected a server runtime");
globalThis.fetch = (() => {
  throw Error("Rendering made a request");
}) as unknown as typeof fetch;

process.stdout.write(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(FIXTURES).map(([name, { widget, options }]) => [
        name,
        renderWidget(widget, options as never, { id: "host", title: '"quoted"' }),
      ]),
    ),
  ),
);
