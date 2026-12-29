import { afterAll, afterEach, beforeAll } from "bun:test";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

/** Mounts React trees for a test file, and unmounts them after each test. */
export const reactMount = () => {
  const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = env.IS_REACT_ACT_ENVIRONMENT;
  const roots = new Set<Root>();
  beforeAll(() => {
    env.IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterAll(() => {
    env.IS_REACT_ACT_ENVIRONMENT = previous;
  });
  afterEach(async () => {
    await act(async () => {
      for (const root of roots) root.unmount();
    });
    roots.clear();
    document.body.replaceChildren();
  });
  return async (node: ReactNode) => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    roots.add(root);
    const render = (next: ReactNode) => act(async () => root.render(next));
    await render(node);
    return { host, render };
  };
};
