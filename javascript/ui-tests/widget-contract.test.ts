import { describe, expect, it } from "bun:test";
import assetViews from "../../go/testdata/asset-views.json";
import uiMessages from "../../go/testdata/ui-messages.json";
import widgetContract from "../../go/testdata/widget-contract.json";
import * as AppClients from "../src/app";
import * as ReactWidgets from "../src/react";
import { type AssetView, getAssetView, type ViewerAsset } from "../src/ui";

const VIEW_CONSTRUCTORS: Record<string, string> = {
  CalmLensComments: "createComments",
  CalmLensReviews: "createReviewsWidget",
  CalmLensUploader: "createUploader",
  CalmLensAsset: "CalmLensAsset",
  CalmLensImage: "CalmLensImage",
  CalmLensVideo: "CalmLensVideo",
  CalmLensAudio: "CalmLensAudio",
  CalmLensWaveform: "createWaveform",
  CalmLensFilmstrip: "createFilmstrip",
  CalmLensCropper: "createCropper",
  CalmLensPageStrip: "createPageStrip",
  CalmLensMediaPicker: "createMediaPicker",
  CalmLensComposer: "createComposer",
  CalmLensText: "CalmLensText",
  CalmLensSpreadsheet: "CalmLensSpreadsheet",
  CalmLensDocument: "CalmLensDocument",
  CalmLensChat: "createChat",
  CalmLensReportDialog: "createReportDialog",
  CalmLensPhotoEditor: "createPhotoEditor",
  CalmLensReviewQueue: "createReviewQueue",
};

const isReactExport = (value: unknown) =>
  typeof value === "function" ||
  (typeof value === "object" && value !== null && "$$typeof" in value);

describe("cross-platform widget contract", () => {
  it("exports every widget in widget-contract.json from calmlens/react and matches its message domain", () => {
    const reactExports = ReactWidgets as Record<string, unknown>;
    const domains = uiMessages as Record<string, Record<string, string>>;

    for (const widget of widgetContract.widgets) {
      expect(isReactExport(reactExports[widget.name])).toBe(true);
      expect(VIEW_CONSTRUCTORS[widget.name]).toBeString();
      if (widget.messageDomain) {
        const domain = domains[widget.messageDomain];
        expect(domain).toBeObject();
        expect(Object.keys(domain).length).toBeGreaterThan(0);
      }
    }
  });

  it("exports CalmLensAppClient with every contracted upload and CDN capability", () => {
    const client = new AppClients.CalmLensAppClient({
      uploaderId: "upl_test",
      projectId: "proj_test",
    });
    expect(typeof client.getTheme).toBe("function");
    expect(typeof client.assets.create).toBe("function");
    expect(typeof client.assets.classify).toBe("function");
    expect(typeof client.assets.retrieve).toBe("function");
    expect(typeof client.cdn.getAssetUrl).toBe("function");
    expect(widgetContract.appClients.map((c) => c.name)).toEqual([
      "CalmLensAppClient",
      "CalmLensCommentsClient",
      "CalmLensPickerClient",
    ]);
  });

  it("produces matching resource selection for every case in asset-views.json", () => {
    for (const entry of assetViews.cases) {
      const view = getAssetView((entry.options ?? {}) as Parameters<typeof getAssetView>[0], {
        src: entry.src,
        info: (entry.info ?? undefined) as ViewerAsset | undefined,
        unavailable: entry.unavailable,
      });
      expect(view).toMatchObject(entry.view as unknown as Partial<AssetView>);
    }
  });
});
