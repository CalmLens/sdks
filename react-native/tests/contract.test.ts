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
    expect(nativeEntry).toContain("useAutoSizeStyle");
    expect(kotlinModule).toContain("AutoSizingComposable");

    expect(swiftModule).toContain("CalmLensMessages.viewer.with(props.messages)");
    expect(swiftModule).toContain("CalmLensMessages.composer.with(props.messages)");
    expect(kotlinModule).toContain("CalmLensMessages.viewer.with(props.messages)");
    expect(kotlinModule).toContain("CalmLensMessages.composer.with(props.messages)");
  });

  it("configures podspec package-name flag and bundled ui-messages.json", () => {
    expect(podspec).toContain("-package-name CalmLensReactNative");
    expect(podspec).toContain("'CalmLensUI' => ['vendor/CalmLensUI/Resources/ui-messages.json']");
  });
});
