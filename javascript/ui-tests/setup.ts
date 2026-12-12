import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { registerBindings } from "./compile-bindings";

// Frames stay empty: happy-dom would otherwise fetch an embedded PDF's URL over the network.
GlobalRegistrator.register({
  url: "http://localhost/",
  settings: { navigation: { disableChildFrameNavigation: true } },
});

// Waits for DOM changes allow for a busy machine, so a slow render isn't reported as a failure.
const { configure, prettyDOM } = await import("@testing-library/dom");
configure({ asyncUtilTimeout: 5000 });

// A failed `expect` on an element prints its markup. Bun would otherwise inspect its whole
// object graph (listeners, the framework's internals), which takes seconds on Linux on every
// retry of a `waitFor`, so a wait for an element to leave ran out of time.
Object.defineProperty(Element.prototype, Symbol.for("nodejs.util.inspect.custom"), {
  value(this: Element) {
    return prettyDOM(this, 2000, { highlight: false }) || `<${this.localName}>`;
  },
});

await registerBindings("client");
