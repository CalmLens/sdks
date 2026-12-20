import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

interface WidgetContract {
  widgets: Array<{
    name: string;
    messageDomain: string | null;
    autoSizeVertical?: boolean;
    props: Record<string, { default?: unknown }>;
  }>;
  appClients: Array<{ name: string }>;
}

const contract = JSON.parse(read("../go/testdata/widget-contract.json")) as WidgetContract;
const nativeEntry = read("src/index.tsx");
const webEntry = read("src/index.web.tsx");
const swiftModule = read("ios/CalmLensModule.swift");
const kotlinModule = read("android/src/main/java/com/calmlens/reactnative/CalmLensModule.kt");
const podspec = read("ios/CalmLensReactNative.podspec");

describe("React Native widget contract", () => {
  it("exports every contracted widget on both native and web entrypoints", () => {
    for (const widget of contract.widgets) {
      expect(nativeEntry).toMatch(new RegExp(`export function ${widget.name}\\b`));
      expect(webEntry).toMatch(new RegExp(`export function ${widget.name}\\b`));
    }
  });

  it("matches spreadsheet pageSize=100 default and CalmLensComments url/title props", () => {
    const spreadsheet = contract.widgets.find((w) => w.name === "CalmLensSpreadsheetViewer");
    expect(spreadsheet?.props.pageSize?.default).toBe(100);
    expect(nativeEntry).toMatch(/export function CalmLensSpreadsheetViewer[\s\S]*?pageSize\s*=\s*100/);
    expect(webEntry).toMatch(/export function CalmLensSpreadsheetViewer[\s\S]*?pageSize\s*=\s*100/);
    expect(swiftModule).toMatch(/@Field var pageSize: Int = 100/);
    expect(kotlinModule).toMatch(/val pageSize: Int = 100/);

    expect(nativeEntry).toMatch(/interface CalmLensCommentsProps[\s\S]*?\burl\?: string/);
    expect(nativeEntry).toMatch(/interface CalmLensCommentsProps[\s\S]*?\btitle\?: string/);
    expect(swiftModule).toMatch(/CalmLensCommentsProps[\s\S]*?@Field var url: String\?/);
    expect(swiftModule).toMatch(/CalmLensCommentsProps[\s\S]*?@Field var title: String\?/);
    expect(kotlinModule).toMatch(/CalmLensCommentsProps[\s\S]*?val url: String\?/);
    expect(kotlinModule).toMatch(/CalmLensCommentsProps[\s\S]*?val title: String\?/);
  });

  it("uses auto-sizing without clipping and canonical native message domains", () => {
    expect(swiftModule).toContain("VerticalAutoSizing");
    expect(swiftModule).not.toContain(".clipped()");
    expect(swiftModule).toContain("onAutoSize");
    expect(swiftModule).toContain("onGeometryChange(for: CGSize.self");
    expect(swiftModule).toContain(".fixedSize(horizontal: false, vertical: true)");
    expect(swiftModule).not.toMatch(/struct VerticalAutoSizing[\s\S]*?Color\.clear[\s\S]*?\.overlay/);
    expect(swiftModule).toMatch(/struct VerticalAutoSizing[\s\S]*?size\.width > 0,\s*size\.height > 0/);
    expect(swiftModule).toMatch(/struct VerticalAutoSizing[\s\S]*?abs\(measuredHeight - height\) > 0\.5/);
    expect(swiftModule).toMatch(/struct VerticalAutoSizing[\s\S]*?shadowNodeProxy\.setStyleSize\?\(nil, NSNumber\(value: Double\(height\)\)\)/);
    for (const view of ["CalmLensComments", "CalmLensReviews", "CalmLensUploader", "CalmLensViewer", "CalmLensComposer"]) {
      expect(swiftModule).toMatch(new RegExp(`${view}Props[\\s\\S]*?@Field var autoSize: Bool = true`));
      expect(swiftModule).toMatch(new RegExp(`${view}View[\\s\\S]*?autoSize: props\\.autoSize`));
    }
    expect(nativeEntry).toContain("useAutoSizeStyle");
    expect(kotlinModule).toContain("AutoSizingComposable");

    expect(swiftModule).toContain("CalmLensMessages.reviews.with(props.messages)");
    expect(swiftModule).toContain("CalmLensMessages.viewer.with(props.messages)");
    expect(swiftModule).toContain("CalmLensMessages.composer.with(props.messages)");
    expect(kotlinModule).toContain("CalmLensMessages.reviews.with(props.messages)");
    expect(kotlinModule).toContain("CalmLensMessages.viewer.with(props.messages)");
    expect(kotlinModule).toContain("CalmLensMessages.composer.with(props.messages)");
  });

  it("configures podspec package-name flag and bundled ui-messages.json", () => {
    expect(podspec).toContain("-package-name CalmLensReactNative");
    expect(podspec).toContain("'CalmLensUI' => ['vendor/CalmLensUI/Resources/ui-messages.json']");
  });

  it("wires CalmLensComments and CalmLensReviews token refresh requests through native bridges", () => {
    expect(nativeEntry).toMatch(/export function CalmLensComments[\s\S]*?requestsTokens=\{requestsTokens\}[\s\S]*?onTokenRequest=/);
    expect(swiftModule).toMatch(/CalmLensCommentsProps[\s\S]*?@Field var requestsTokens: Bool = false/);
    expect(swiftModule).toMatch(/CalmLensCommentsProps[\s\S]*?var onTokenRequest = EventDispatcher\(\)/);
    expect(swiftModule).toMatch(/CalmLensCommentsView[\s\S]*?TextRequests\.shared\.ask/);
    expect(kotlinModule).toMatch(/CalmLensCommentsProps[\s\S]*?val requestsTokens: Boolean = false/);
    expect(kotlinModule).toMatch(/View<CalmLensCommentsProps>\("CalmLensCommentsView"\)[\s\S]*?val onTokenRequest by Event/);

    expect(nativeEntry).toMatch(/export function CalmLensReviews[\s\S]*?requestsTokens=\{requestsTokens\}[\s\S]*?onTokenRequest=/);
    expect(swiftModule).toMatch(/CalmLensReviewsProps[\s\S]*?@Field var requestsTokens: Bool = false/);
    expect(swiftModule).toMatch(/CalmLensReviewsProps[\s\S]*?var onTokenRequest = EventDispatcher\(\)/);
    expect(swiftModule).toMatch(/CalmLensReviewsView[\s\S]*?TextRequests\.shared\.ask/);
    expect(kotlinModule).toMatch(/CalmLensReviewsProps[\s\S]*?val requestsTokens: Boolean = false/);
    expect(kotlinModule).toMatch(/View<CalmLensReviewsProps>\("CalmLensReviewsView"\)[\s\S]*?val onTokenRequest by Event/);
  });
});
