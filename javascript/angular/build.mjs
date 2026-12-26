// Compiles src/angular with Angular's own compiler into esm/angular, as an Angular library ships:
// partly compiled, so each app's Angular finishes it. Run it once esm/ is built, whose types it
// reads. The UI tests compile it alone, elsewhere, with `--unchecked`.
import { cpSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  defaultGatherDiagnostics,
  exitCodeFromResult,
  formatDiagnostics,
  performCompilation,
} from "@angular/compiler-cli";
import ts from "typescript";

const here = import.meta.dirname;
const [target = join(here, "../esm"), flag] = process.argv.slice(2);
const output = resolve(target, "angular");
const installed = (name) => join(here, "node_modules", name);

rmSync(output, { recursive: true, force: true });
// Beside the types it imports, whose relative paths are then the published ones.
cpSync(join(here, "../src/angular"), output, { recursive: true });
const sources = readdirSync(output).map((file) => join(output, file));
let result;
try {
  result = performCompilation({
    rootNames: [join(output, "index.ts")],
    options: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
      strict: true,
      declaration: true,
      experimentalDecorators: true,
      importHelpers: true,
      skipLibCheck: true,
      types: [],
      rootDir: output,
      paths: Object.fromEntries(
        ["@angular/core", "rxjs", "tslib"].flatMap((name) => [
          [name, [installed(name)]],
          [`${name}/*`, [join(installed(name), "*")]],
        ]),
      ),
      compilationMode: "partial",
    },
    gatherDiagnostics: flag === "--unchecked" ? () => [] : defaultGatherDiagnostics,
  });
} finally {
  for (const file of sources) rmSync(file, { force: true });
}
if (result.diagnostics.length > 0) console.error(formatDiagnostics(result.diagnostics));
process.exitCode = exitCodeFromResult(result.diagnostics);
