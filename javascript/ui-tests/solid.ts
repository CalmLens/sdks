// Compiles the SDK's Solid components as an app would, with Solid 1's or Solid 2's own compiler.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { transformSync } from "@babel/core";

export type SolidVersion = 1 | 2;
type Generate = "dom" | "ssr";

const HERE = import.meta.dir;
const SOURCE = resolve(HERE, "../src/solid");
const PACKAGES = {
  1: { core: "solid-js-1", web: "solid-js-1/web", preset: "babel-preset-solid-1" },
  2: { core: "solid-js", web: "@solidjs/web", preset: "babel-preset-solid" },
};
const IMPORT = /(\bfrom\s*|\bimport\s*)(["'])([@\w./:-]+)\2/g;

/** The package's file for the page or for a server, which a run's own conditions can't both give. */
const entryOf = (specifier: string, generate: Generate): string => {
  const [, name = "", path = ""] = /^((?:@[^/]+\/)?[^/]+)(.*)$/.exec(specifier) ?? [];
  const root = dirname(Bun.resolveSync(`${name}/package.json`, HERE));
  const { exports } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  let entry = exports[`.${path}`];
  const conditions = [generate === "dom" ? "browser" : "node", "import", "default"];
  while (typeof entry === "object") {
    const found = conditions.find((condition) => condition in entry);
    if (!found) throw new Error(`${specifier} has nothing for ${generate}`);
    entry = entry[found];
  }
  return join(root, entry);
};

const built = new Map<string, string>();

/** Writes the compiled components, and Solid's own web runtime, where they can be imported. */
export const compileSolid = (version: SolidVersion, generate: Generate): string => {
  const key = `${version}-${generate}`;
  const known = built.get(key);
  if (known) return known;
  const target = mkdtempSync(join(tmpdir(), `calmlens-solid-${key}-`));
  const { core, web, preset } = PACKAGES[version];
  const coreFile = entryOf(core, generate);
  // Its runtime imports `solid-js`, which must be the same version's
  const webFile = join(target, "web.js");
  writeFileSync(
    webFile,
    readFileSync(entryOf(web, generate), "utf8").replace(
      IMPORT,
      (whole, lead: string, _quote: string, specifier: string) => {
        if (specifier === "solid-js") return `${lead}"${coreFile}"`;
        if (specifier.startsWith("."))
          return `${lead}"${resolve(dirname(entryOf(web, generate)), specifier)}"`;
        return /^node:/.test(specifier)
          ? whole
          : `${lead}"${Bun.resolveSync(specifier, dirname(entryOf(web, generate)))}"`;
      },
    ),
  );
  mkdirSync(join(target, "solid"));
  for (const file of readdirSync(SOURCE)) {
    if (!/\.jsx?$/.test(file)) continue;
    const { code } = transformSync(readFileSync(join(SOURCE, file), "utf8"), {
      filename: join(SOURCE, file),
      babelrc: false,
      configFile: false,
      presets: [[Bun.resolveSync(preset, HERE), { generate, hydratable: true }]],
    })!;
    const linked = code!.replace(
      IMPORT,
      (whole, lead: string, _quote: string, specifier: string) => {
        if (specifier === "solid-js") return `${lead}"${coreFile}"`;
        if (specifier === "solid-js/web" || specifier === "@solidjs/web")
          return `${lead}"${webFile}"`;
        if (specifier.startsWith("../")) return `${lead}"${resolve(SOURCE, specifier)}"`;
        return whole.replace(/\.jsx(["'])$/, ".js$1");
      },
    );
    writeFileSync(join(target, "solid", file.replace(/\.jsx$/, ".js")), linked);
  }
  built.set(key, target);
  return target;
};

/** The compiled components with the Solid they were compiled for. */
export const loadSolid = async (version: SolidVersion, generate: Generate = "dom") => {
  const target = compileSolid(version, generate);
  const [components, web, core] = await Promise.all([
    import(join(target, "solid/index.js")),
    import(join(target, "web.js")),
    import(entryOf(PACKAGES[version].core, generate)),
  ]);
  return { components, web, core };
};
