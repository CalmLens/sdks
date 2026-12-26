import { afterEach, describe, expect, it, mock } from "bun:test";
import { waitFor, within } from "@testing-library/dom";
import * as hosted from "../src/hosted";
import * as react from "../src/react";
import type { UploadController, UploadSnapshot } from "../src/ui";
import { angular, browser, core, definitionOf } from "./angular";
import { mountAngular } from "./angular-mount";
import { mountSolid, solid } from "./solid-mount";

// What the Solid and Angular bindings add to the widgets they host, which the shared suites check.

type Hosted = { optionNames: readonly string[] };
const SPECS = Object.entries(hosted).flatMap(([name, value]) =>
  typeof value === "object" && "optionNames" in value
    ? [[name.replace("hosted", "CalmLens"), value as Hosted] as const]
    : [],
);
/** The viewers share one list of options, some of which only one of them has. */
const VIEWERS = ["CalmLensText", "CalmLensDocument", "CalmLensSpreadsheet"];

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

const containerFor = () => {
  const container = document.body.appendChild(document.createElement("div"));
  cleanups.push(() => container.remove());
  return container;
};

const boundBy = (widget: string) => {
  const { inputs, outputs } = definitionOf(widget);
  return [...Object.keys(inputs), ...Object.keys(outputs)];
};

describe("the widgets Solid and Angular have", () => {
  const widgets = Object.keys(react).filter(
    (name) => /^CalmLens[A-Z]/.test(name) && !/(Provider|Preview|Viewer|Error)$/.test(name),
  );

  for (const widget of widgets)
    it(`include ${widget}`, () => {
      expect(typeof solid[widget]).toBe("function");
      expect(angular.CALMLENS_WIDGETS).toContain(angular[widget]);
      expect(SPECS.map(([name]) => name)).toContain(widget);
    });
});

describe("an Angular directive", () => {
  for (const [widget, { optionNames }] of SPECS)
    it(`has every option ${widget} reads`, () => {
      const bound = VIEWERS.includes(widget) ? VIEWERS.flatMap(boundBy) : boundBy(widget);
      expect(optionNames.filter((name) => !bound.includes(name))).toEqual([]);
    });
});

const MOUNTS = [
  [
    "Solid",
    (container: HTMLElement, props: object, ...provided: object[]) =>
      mountSolid(container, solid.CalmLensUploader, props, ...provided),
  ],
  [
    "Angular",
    (container: HTMLElement, props: object, ...provided: object[]) =>
      mountAngular(container, "CalmLensUploader", props, ...provided),
  ],
] as const;

const png = () => new File(["cat"], "cat.png", { type: "image/png" });

for (const [name, mount] of MOUNTS)
  it(`${name} adds a provider's defaults to those around it, beneath the widget's own`, async () => {
    const outer = mock(async () => ({ assetId: "outer" }));
    const inner = mock(async () => ({ assetId: "inner" }));
    const container = containerFor();
    const mounted = mount(
      container,
      { multiple: true },
      { upload: outer, messages: { chooseFile: "Outer", chooseFiles: "Pick some" } },
      { upload: inner, messages: { chooseFile: "Inner" } },
    );
    cleanups.push(mounted.unmount);

    await waitFor(() => within(container).getByRole("button", { name: "Pick some" }));
    const { controller } = mounted.handle() as {
      controller: () => UploadController<File>;
    };
    controller().addFiles([png()]);
    await waitFor(() => expect(inner).toHaveBeenCalledTimes(1));
    expect(outer).not.toHaveBeenCalled();
  });

interface Uploads {
  snapshot: () => UploadSnapshot<File>;
  controller: UploadController<File>;
}

const app = await browser.createApplication();
const UPLOADS: [string, (options: () => object) => { uploads: Uploads; stop: () => void }][] = [
  [
    "createCalmLensUpload in Solid",
    (options) => {
      let uploads: Uploads | undefined;
      const { unmount } = mountSolid(
        containerFor(),
        () => {
          uploads = (solid.createCalmLensUpload as (options: () => object) => Uploads)(options);
          return null;
        },
        {},
      );
      return { uploads: uploads as Uploads, stop: unmount };
    },
  ],
  [
    "injectCalmLensUpload in Angular",
    (options) => {
      const injector = core.createEnvironmentInjector([], app.injector);
      const uploads = core.runInInjectionContext(injector, () =>
        angular.injectCalmLensUpload(options),
      );
      return { uploads, stop: () => injector.destroy() };
    },
  ],
];

for (const [name, start] of UPLOADS)
  it(`${name} follows its files, and cancels them when its component goes`, async () => {
    const signals: AbortSignal[] = [];
    let finish = (_: { assetId: string }) => {};
    const upload = (_: File, { signal }: { signal: AbortSignal }) => {
      signals.push(signal);
      return new Promise<{ assetId: string }>((resolve) => {
        finish = resolve;
      });
    };
    const { uploads, stop } = start(() => ({ upload, checkStatus: async () => "allowed" }));

    uploads.controller.addFiles([png()]);
    await waitFor(() => expect(uploads.snapshot().items[0]?.stage).toBe("uploading"));
    finish({ assetId: "asset_1" });
    await waitFor(() => expect(uploads.snapshot().items[0]?.assetId).toBe("asset_1"));

    uploads.controller.addFiles([png()]);
    await waitFor(() => expect(signals).toHaveLength(2));
    stop();
    expect(signals[1]?.aborted).toBe(true);
  });
