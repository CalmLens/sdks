// Gives the binding tests a DOM, compiles the SDK's Svelte components, and makes the SDK's source
// use this package's copy of each UI library. The SDK itself never installs them (a copy there
// would be a second React in apps that link the SDK), and Bun doesn't run resolve hooks for bare
// imports, so the SDK's files are loaded here with their library imports pointed at this package.
import { resolve } from "node:path";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { plugin } from "bun";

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

const here = import.meta.dir;
const { compile } = await import("svelte/compiler");

/** Matches the SDK's own source files with `suffix`, wherever the repository is checked out. */
const sdkSource = (suffix: string) =>
  new RegExp(`^${resolve(here, "../src").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/${suffix}$`);

const LIBRARY_IMPORT =
  /(\bfrom\s*|\bimport\s*\(?\s*)(["'])((?:react|react-dom|react-native|vue|svelte)(?:\/[^"']*)?)\2/g;
/** Points each UI library import at this package's copy, resolved with the run's conditions. */
const pinLibraries = (code: string) =>
  code.replace(LIBRARY_IMPORT, (_match, lead: string, quote: string, specifier: string) => {
    return `${lead}${quote}${Bun.resolveSync(specifier, here)}${quote}`;
  });

const transpilers = {
  ts: new Bun.Transpiler({ loader: "ts" }),
  // `autoImportJSX` writes the JSX runtime import into the output, where it can be pinned too.
  tsx: new Bun.Transpiler({
    loader: "tsx",
    autoImportJSX: true,
    tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "react" } },
  } as Bun.TranspilerOptions),
};

plugin({
  name: "calmlens-ui-tests",
  setup(build) {
    // The SDK's Svelte components, and the test components beside this file.
    const testSvelte = new RegExp(
      `^${here.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/[^/]*\\.svelte$`,
    );
    const compileSvelte = async ({ path }: { path: string }) => {
      const { js } = compile(await Bun.file(path).text(), {
        filename: path,
        generate: "client",
        dev: false,
      });
      return { contents: pinLibraries(js.code), loader: "js" as const };
    };
    build.onLoad({ filter: sdkSource(".*\\.svelte") }, compileSvelte);
    build.onLoad({ filter: testSvelte }, compileSvelte);
    build.onLoad({ filter: sdkSource("(?!contract/).*\\.tsx?") }, async ({ path }) => {
      const transpiler = path.endsWith(".tsx") ? transpilers.tsx : transpilers.ts;
      const code = transpiler.transformSync(await Bun.file(path).text());
      return { contents: pinLibraries(code), loader: "js" };
    });
    build.onLoad({ filter: sdkSource("svelte/[^/]*\\.js") }, async ({ path }) => ({
      contents: pinLibraries(await Bun.file(path).text()),
      loader: "js",
    }));
  },
});
