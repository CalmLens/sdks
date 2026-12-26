// Compiles the SDK's Angular directives to the form they ship in, and mounts them. Angular's own
// compiler, loaded here, finishes them as an app's build does.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const HERE = import.meta.dir;
const INSTALLED = resolve(HERE, "../angular");
const SOURCE = resolve(HERE, "../src");

const load = (name: string) => import(Bun.resolveSync(name, INSTALLED));

const compile = (): string => {
  const target = mkdtempSync(join(tmpdir(), "calmlens-angular-"));
  const { exitCode, stderr } = Bun.spawnSync({
    cmd: ["node", join(INSTALLED, "build.mjs"), target, "--unchecked"],
    stdout: "pipe",
    stderr: "pipe",
  });
  if (exitCode) throw new Error(stderr.toString());
  const output = join(target, "angular");
  for (const file of readdirSync(output)) {
    if (!file.endsWith(".js")) continue;
    const linked = readFileSync(join(output, file), "utf8").replace(
      /(\bfrom\s*)"([@\w./-]+)"/g,
      (whole, lead: string, specifier: string) => {
        if (specifier.startsWith("../"))
          return `${lead}"${resolve(SOURCE, "angular", specifier).replace(/\.js$/, ".ts")}"`;
        if (specifier.startsWith(".")) return whole;
        return `${lead}"${Bun.resolveSync(specifier, INSTALLED)}"`;
      },
    );
    writeFileSync(join(output, file), linked);
  }
  return join(output, "index.js");
};

await load("@angular/compiler");
export const core = await load("@angular/core");
export const browser = await load("@angular/platform-browser");
export const serverApp = () => load("@angular/platform-server");
export const angular = await import(compile());

type Props = Record<string, unknown>;
interface Definition {
  inputs: Record<string, unknown>;
  outputs: Record<string, string>;
}

export const definitionOf = (widget: string): Definition => angular[widget].ɵdir;

let apps = 0;
/** The app's root component, whose template has the widget with its inputs and `props` bound. */
export const appOf = (widget: string, props: Props) => {
  const { inputs, outputs } = definitionOf(widget);
  // An input that isn't set is still bound, as reading a required one that isn't is an error.
  const names = new Set([...Object.keys(inputs), ...Object.keys(props)]);
  const bound = [...names].map((name) => {
    if (name in outputs) return `(${name})="props.${name}($event)"`;
    if (name in inputs) return `[${name}]="props.${name}"`;
    throw new Error(`${widget} has no ${name}`);
  });
  const [[tag]] = angular[widget].ɵdir.selectors;
  class App {
    props = props;
  }
  apps++;
  return core.Component({
    selector: "app-root",
    // Angular tells components apart by what they look like
    host: { "data-app": String(apps) },
    imports: [angular[widget]],
    template: `<${tag} ${bound.join(" ")} />`,
  })(App);
};

/** Mounts a widget in `container`, beneath a `provideCalmLens` for each of `provided`, outermost first. */
export const createAngular = async () => {
  const app = await browser.createApplication({ providers: [] });
  const Host = core.Component({ selector: "test-host", template: "" })(class {});
  return (container: HTMLElement, widget: string, initial: object, ...provided: object[]) => {
    const current = core.signal(initial);
    const { inputs, outputs } = definitionOf(widget);
    for (const name of Object.keys(initial))
      if (!(name in inputs) && !(name in outputs)) throw new Error(`${widget} has no ${name}`);
    const type = angular[widget];
    const ref = core.createComponent(Host, {
      environmentInjector: provided.reduce(
        (outer, defaults) =>
          core.createEnvironmentInjector([angular.provideCalmLens(defaults)], outer),
        app.injector,
      ),
      directives: [
        {
          type,
          bindings: [
            ...Object.keys(inputs).map((name) =>
              core.inputBinding(name, () => (current() as Props)[name]),
            ),
            ...Object.keys(outputs)
              .filter((name) => name in initial)
              .map((name) =>
                core.outputBinding(name, (value: unknown) =>
                  (current() as Record<string, (value: unknown) => void>)[name]?.(value),
                ),
              ),
          ],
        },
      ],
    });
    container.append(ref.location.nativeElement);
    app.attachView(ref.hostView);
    app.tick();
    return {
      handle: () => ref.injector.get(type).widget as Props,
      update: (next: object) => {
        current.set(next);
        app.tick();
      },
      unmount: () => ref.destroy() as void,
    };
  };
};
