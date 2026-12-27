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
    props: Record<string, { default?: unknown; notApplicable?: Record<string, string> }>;
    callbacks: Record<string, unknown>;
  }>;
  appClients: Array<{ name: string }>;
}

const contract = JSON.parse(read("../go/testdata/widget-contract.json")) as WidgetContract;
const nativeEntry = read("src/index.tsx");
const webEntry = read("src/index.web.tsx");
// Each module, with what it shares with Flutter's plugin in the native library.
const swiftModule = read("ios/CalmLensModule.swift") + read("../swift/Sources/CalmLensUI/AppBridge.swift");
const kotlinModule =
  read("android/src/main/java/com/calmlens/reactnative/CalmLensModule.kt") +
  read("../java/android/calmlens-android/src/main/kotlin/com/calmlens/android/AppBridge.kt");
const podspec = read("ios/CalmLensReactNative.podspec");

describe("React Native widget contract", () => {
  it("exports every contracted widget on both native and web entrypoints", () => {
    for (const widget of contract.widgets) {
      expect(nativeEntry).toMatch(new RegExp(`export function ${widget.name}\\b`));
      expect(webEntry).toMatch(new RegExp(`export function ${widget.name}\\b`));
    }
  });

  it("matches spreadsheet pageSize=100 default and CalmLensComments url/title props", () => {
    const spreadsheet = contract.widgets.find((w) => w.name === "CalmLensSpreadsheet");
    expect(spreadsheet?.props.pageSize?.default).toBe(100);
    expect(nativeEntry).toMatch(/export function CalmLensSpreadsheet\b[\s\S]*?pageSize\s*=\s*100/);
    expect(webEntry).toMatch(/export function CalmLensSpreadsheet\b[\s\S]*?pageSize\s*=\s*100/);
    expect(swiftModule).toMatch(/@Field var pageSize: Int = 100/);
    expect(kotlinModule).toMatch(/val pageSize: Int = 100/);

    expect(nativeEntry).toMatch(/interface CalmLensCommentsProps[\s\S]*?\burl\?: string/);
    expect(nativeEntry).toMatch(/interface CalmLensCommentsProps[\s\S]*?\btitle\?: string/);
    expect(swiftModule).toMatch(/CalmLensCommentsProps[\s\S]*?@Field var url: String\?/);
    expect(swiftModule).toMatch(/CalmLensCommentsProps[\s\S]*?@Field var title: String\?/);
    expect(kotlinModule).toMatch(/CalmLensCommentsProps[\s\S]*?val url: String\?/);
    expect(kotlinModule).toMatch(/CalmLensCommentsProps[\s\S]*?val title: String\?/);
  });

  it("keeps the viewers' earlier names, marked deprecated", () => {
    for (const name of ["CalmLensText", "CalmLensSpreadsheet", "CalmLensDocument"]) {
      const alias = `/\\*\\* @deprecated Renamed to \`${name}\`\\. \\*/\\nexport const ${name}Viewer = ${name};`;
      expect(nativeEntry).toMatch(new RegExp(alias));
      expect(webEntry).toMatch(new RegExp(alias));
      expect(nativeEntry).toContain(`export type ${name}ViewerProps = ${name}Props;`);
      expect(webEntry).toContain(`  ${name}ViewerProps,`);
    }
  });

  it("passes every contracted media prop on to both native views", () => {
    for (const name of ["CalmLensVideo", "CalmLensAudio"]) {
      const widget = contract.widgets.find((w) => w.name === name);
      const props = Object.keys(widget?.props ?? {}).filter((prop) => prop !== "viewerClaims");
      expect(props).not.toBeEmpty();
      const swiftProps = swiftModule.split(`final class ${name}Props`)[1]?.split("\n}\n")[0] ?? "";
      const kotlinProps = kotlinModule.split(`data class ${name}Props(`)[1]?.split("\n)")[0] ?? "";
      for (const prop of props) {
        expect(swiftProps).toMatch(new RegExp(`@Field var ${prop}:`));
        expect(kotlinProps).toMatch(new RegExp(`val ${prop}:`));
      }
      expect(nativeEntry).toContain(`nativeView("${name}View")`);
      expect(swiftModule).toContain(`View(${name}View.self)`);
      expect(kotlinModule).toContain(`View<${name}Props>("${name}View")`);
    }
  });

  it("passes every contracted timeline, cropper and page strip prop and event on to both native views", () => {
    for (const name of ["CalmLensWaveform", "CalmLensFilmstrip", "CalmLensCropper", "CalmLensPageStrip"]) {
      const widget = contract.widgets.find((w) => w.name === name);
      const props = Object.entries(widget?.props ?? {})
        .filter(([prop, { notApplicable }]) => prop !== "media" && !notApplicable?.["react-native"])
        .map(([prop]) => prop);
      expect(props).not.toBeEmpty();
      const swiftProps = swiftModule.split(`final class ${name}Props`)[1]?.split("\n}\n")[0] ?? "";
      const kotlinProps = kotlinModule.split(`data class ${name}Props(`)[1]?.split("\n)")[0] ?? "";
      const kotlinView = kotlinModule.split(`View<${name}Props>("${name}View")`)[1]?.split("\n    }\n")[0] ?? "";
      for (const prop of props) {
        expect(swiftProps).toMatch(new RegExp(`@Field var ${prop}:`));
        expect(kotlinProps).toMatch(new RegExp(`val ${prop}:`));
      }
      for (const event of Object.keys(widget?.callbacks ?? {})) {
        expect(swiftProps).toContain(`var ${event} = EventDispatcher()`);
        expect(kotlinView).toContain(`val ${event} by Event`);
      }
      expect(nativeEntry).toContain(`nativeView("${name}View")`);
      expect(swiftModule).toContain(`View(${name}View.self)`);
    }
  });

  it("gives every themed native view the app's icons, each of them by name", () => {
    const names = [...(nativeEntry.split("type CalmLensIconName =")[1]?.split(";")[0] ?? "").matchAll(/"(\w+)"/g)].map((match) => match[1]);
    expect(names).toHaveLength(31);
    for (const name of names) {
      expect(swiftModule).toContain(`("${name}", \\.${name})`);
      expect(kotlinModule).toContain(`${name} = own["${name}"] ?: base.${name},`);
    }
    expect(swiftModule).not.toMatch(/calmLensStyle\(style\(props\.theme\)\)(?!\.calmLensIcons)/);
    expect(kotlinModule).not.toContain("Styled(props.theme) {");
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
    for (const view of ["CalmLensComments", "CalmLensReviews", "CalmLensUploader", "CalmLensViewer", "CalmLensComposer", "CalmLensPhotoEditor", "CalmLensReviewQueue"]) {
      expect(swiftModule).toMatch(new RegExp(`${view}Props[\\s\\S]*?@Field var autoSize: Bool = true`));
      expect(swiftModule).toMatch(new RegExp(`${view}View[\\s\\S]*?autoSize: props\\.autoSize`));
    }
    expect(nativeEntry).toContain("useAutoSizeStyle");
    expect(kotlinModule.match(/AutoHeight\(view\.shadowNodeProxy\)/g)).toHaveLength(11);

    for (const domain of ["reviews", "viewer", "composer", "chat", "report", "photos", "queue", "pages"]) {
      expect(swiftModule).toContain(`CalmLensMessages.${domain}.with(props.messages)`);
      expect(kotlinModule).toContain(`CalmLensMessages.${domain}.with(props.messages)`);
    }
  });

  it("passes the chat's reactions and starting text on to both native views", () => {
    const chat = contract.widgets.find((w) => w.name === "CalmLensChat");
    // React Native's chat has no onError: the app's own callbacks see their errors.
    for (const name of Object.keys(chat?.callbacks ?? {}).filter((callback) => callback !== "onError")) {
      expect(nativeEntry).toMatch(new RegExp(`interface CalmLensChatProps[\\s\\S]*?\\b${name}\\?:`));
      expect(nativeEntry).toMatch(new RegExp(`<NativeChat[\\s\\S]*?given\\(\\{[^}]*\\b${name}\\b`));
      expect(swiftModule).toMatch(new RegExp(`struct CalmLensChatView[\\s\\S]*?app\\.has\\("${name}"\\)`));
      expect(kotlinModule).toMatch(new RegExp(`"CalmLensChatView"[\\s\\S]*?has\\("${name}"\\)`));
    }
    expect(nativeEntry).toMatch(/reactionChoices=\{reactionChoices && JSON\.stringify/);
    expect(swiftModule).toMatch(/CalmLensChatProps[\s\S]*?@Field var reactionChoices: String\?/);
    expect(kotlinModule).toMatch(/CalmLensChatProps[\s\S]*?val reactionChoices: String\?/);
    expect(swiftModule).toContain('defaultValue = options["defaultValue"]');
    expect(kotlinModule).toContain('defaultValue = options.string("defaultValue")');
  });

  it("passes the photo editor's background option to both native views, and not to the web's", () => {
    expect(nativeEntry).toMatch(/interface CalmLensPhotoEditorProps[\s\S]*?background\?: boolean/);
    expect(swiftModule).toMatch(/final class CalmLensPhotoEditorProps[\s\S]*?@Field var background: Bool = false/);
    expect(swiftModule).toMatch(/\bCalmLensPhotoEditor\([\s\S]*?background: props\.background/);
    expect(kotlinModule).toMatch(/data class CalmLensPhotoEditorProps\([\s\S]*?val background: Boolean = false/);
    expect(kotlinModule).toMatch(/\bCalmLensPhotoEditor\([\s\S]*?background = props\.background/);
    expect(webEntry).toMatch(/function CalmLensPhotoEditor\(\{[^}]*\bbackground: _background,/);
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
