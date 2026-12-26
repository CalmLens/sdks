// Mounts the SDK's Solid components for the suites every UI library shares. They run on Solid 2, and
// on Solid 1 with `SOLID=1`.
import { loadSolid, type SolidVersion } from "./solid";

const version: SolidVersion = process.env.SOLID === "1" ? 1 : 2;
const { components, core, web } = await loadSolid(version);

export const solid: Record<string, unknown> = components;

type Props = Record<string, unknown>;

/** The props of `<Component {...current()} />`, as each version compiles it. */
const spread: (...sources: unknown[]) => Props = core.mergeProps ?? core.merge;

/** Mounts a component in `container`, beneath a provider for each of `provided`, outermost first. */
export const mountSolid = (
  container: HTMLElement,
  component: unknown,
  initial: object,
  ...provided: object[]
) => {
  const [current, setCurrent] = core.createSignal(initial);
  let handle: Record<string, unknown> | undefined;
  const props = spread(current, {
    ref: (given: Record<string, unknown>) => {
      handle = given;
    },
  });
  const show = provided.reduceRight<() => unknown>(
    (inner, defaults) => () =>
      core.createComponent(components.CalmLensProvider, {
        ...defaults,
        get children() {
          return inner();
        },
      }),
    () => core.createComponent(component, props),
  );
  const unmount = web.render(show, container);
  core.flush?.();
  return {
    handle: () => handle,
    update: (next: object) => {
      setCurrent(() => next);
      core.flush?.();
    },
    unmount: () => unmount() as void,
  };
};
