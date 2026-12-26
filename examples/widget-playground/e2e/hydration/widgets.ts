import { comment, PROJECT, page, session } from "../../../../javascript/ui-tests/comment-fixtures";
import { type Thread, threadProps, threads } from "./threads";

const projectId = "proj_8fK2mQx7Lp4NvB3tRz9Y";
const src = `https://cdn.calmlens.com/v1/assets/${projectId}/asset_1`;
const text = "Notes from the studio\n\nMorning light, long shadows.";
const rows = '# Sheet "Orders"\nRow 1: A=Apples\nRow 2: A=Oranges';
const preview = { width: 640, height: 360 };
const image = { rendered: { kind: "image", ...preview }, preview };
const pdf = { rendered: { kind: "pdf" }, preview };
const grid = {
  format: "application/vnd.ms-excel",
  extractedText: { type: "string", content: rows },
};
const info = (type: string, content: object, availability = "available") => ({
  projectId,
  id: "asset_1",
  type,
  availability,
  externalUrl: null,
  content,
});
const asset = info("plaintext-document", { extractedText: { type: "string", content: text } });
const pickerPage = {
  items: ["Studio", "Garden"].map((name, index) => ({
    id: `photo_${index}`,
    name: `${name}.jpg`,
    mimeType: "image/jpeg",
    kind: "image",
    size: 1024,
    ...preview,
    folderId: null,
    createdAt: 1764547200000,
    url: `${src}/rendered`,
    previewUrl: `${src}_thumb/preview`,
    altText: name,
  })),
  folders: [{ id: "fldr_studio", name: "Studio" }],
  nextCursor: null,
};
const reply = comment("two", {
  body: "Thanks, Ada!",
  parentId: "one",
  depth: 1,
  author: { authorId: "athr_me", name: "Grace", avatarUrl: null },
});
const thread = page([
  comment("one", { body: "The light looks great.", replyCount: 1, replies: [reply] }),
]);
const comments = { projectId: PROJECT, thread: "studio", live: false, initialPage: thread };
const buttons = { retry: "Retry upload", chooseFile: "Choose file" };
/** A PDF whose pages never finish drawing, as in the server's HTML. */
const report = { numPages: 2, getPage: () => new Promise<never>(() => {}) };
export const widgets = {
  CalmLensImage: { src, alt: "Cat", width: 280, eager: true },
  CalmLensVideo: { src: `${src}_video`, width: 280, stream: false, controls: false },
  CalmLensAudio: { src: `${src}_audio`, peaks: [0.2, 0.7, 0.4, 0.8], stream: false },
  CalmLensWaveform: { peaks: [0.2, 0.7, 0.4, 0.8], currentTime: 16, duration: 64 },
  CalmLensFilmstrip: { currentTime: 16, duration: 64 },
  CalmLensPageStrip: { document: report, pages: [2, 1], onPagesChange: () => {} },
  CalmLensUploader: { theme: null, messages: buttons },
  CalmLensComments: comments,
  CalmLensText: { src, asset, text },
  CalmLensAsset: { src, info: asset },
  CalmLensMediaPicker: { projectId: PROJECT, initialPage: pickerPage },
  CalmLensSpreadsheet: {
    src,
    asset: info("multimedia-document", grid),
    text: rows,
    pageSize: 1,
  },
  CalmLensDocument: { src, asset: info("multimedia-document", pdf) },
};
const cases = {
  ...widgets,
  AssetImage: { src, alt: "Landscape", info: info("image", image) },
  AssetWebsite: {
    src,
    alt: "News",
    info: { ...info("website", image), externalUrl: "https://example.com/post" },
  },
  AssetAudio: {
    src: `${src}_audio`,
    info: info("audio", { rendered: { kind: "audio", peaks: [0.2, 0.7, 0.4, 0.8] } }),
  },
  AssetVideo: {
    src: `${src}_video`,
    info: info("video", { rendered: { kind: "video", ...preview }, preview }),
    video: { controls: false, stream: false },
  },
  AssetDocument: { src, info: info("multimedia-document", pdf) },
  AssetSpreadsheet: { src, info: info("multimedia-document", grid) },
  AssetFile: { src, alt: "Notes.zip", info: info("archive", {}) },
  AssetPending: { src: `${src}_pending` },
  AssetRestricted: {
    src,
    messages: { sensitiveTitle: "Restricted preview" },
    info: info("image", image, "age-restricted"),
  },
  AssetUnavailable: { src, info: info("image", {}, "unavailable") },
  SignedComments: { ...comments, thread: "signed" },
};
export type Widget = keyof typeof widgets;
const sheetText = [
  '# Sheet "Orders"',
  ...Array.from(
    { length: 125 },
    (_, i) =>
      `Row ${i + 1}: A=Order ${i + 1} | B=Print | C=${i + 3} | D=Studio | E=Delivery | F=Awaiting dispatch`,
  ),
  "",
  '# Sheet "Stock"',
  "Row 1: A=Paper | B=120",
].join("\n");
const textSource = info("plaintext-document", {});
export const extra = {
  ...(Object.fromEntries(Object.keys(threads).map((id) => [id, "CalmLensComments"])) as Record<
    Thread,
    "CalmLensComments"
  >),
  PickerEmpty: "CalmLensMediaPicker",
  PickerLoading: "CalmLensMediaPicker",
  PickerError: "CalmLensMediaPicker",
  UploadBatch: "CalmLensUploader",
  TextLong: "CalmLensText",
  TextLoading: "CalmLensText",
  TextError: "CalmLensText",
  DocumentPages: "CalmLensDocument",
  DocumentLoading: "CalmLensDocument",
  SheetLarge: "CalmLensSpreadsheet",
  SheetError: "CalmLensSpreadsheet",
  SheetLoading: "CalmLensSpreadsheet",
  ImageLoading: "CalmLensImage",
  ImageError: "CalmLensImage",
  VideoBuffering: "CalmLensVideo",
  VideoError: "CalmLensVideo",
  AssetError: "CalmLensAsset",
  AssetRecovered: "CalmLensAsset",
} as const;
export type Scenario = keyof typeof cases | keyof typeof extra;
export const names = [...Object.keys(cases), ...Object.keys(extra)] as Scenario[];
export const component = (name: Scenario): Widget =>
  name in extra
    ? extra[name as keyof typeof extra]
    : name === "SignedComments"
      ? "CalmLensComments"
      : name in widgets
        ? (name as Widget)
        : "CalmLensAsset";

function picker(name: Scenario) {
  return {
    projectId: PROJECT,
    token: "test",
    multiple: true,
    fetch: async (url: string) => {
      if (name === "PickerLoading") return new Promise<Response>(() => {});
      if (name === "PickerError")
        return Response.json({ code: "client-token/invalid" }, { status: 403 });
      const query = new URL(url).searchParams;
      if (
        name === "PickerEmpty" ||
        query.get("query") === "Missing" ||
        query.get("search") === "Missing"
      )
        return Response.json({ items: [], folders: [], nextCursor: null });
      if (url.includes("/assets/search")) {
        return Response.json({
          items: pickerPage.items.slice(1).map((asset) => ({ asset })),
          nextCursor: null,
        });
      }
      if (url.includes("/folders")) {
        if (query.get("parentId") === "fldr_studio") {
          return Response.json({ items: [], hasMore: false, nextCursor: null });
        }
        return Response.json({ items: pickerPage.folders, hasMore: false, nextCursor: null });
      }
      if (query.get("folderId") === "fldr_studio")
        return Response.json({ ...pickerPage, folders: [], items: pickerPage.items.slice(1) });
      return Response.json(pickerPage);
    },
  };
}
function extraProps(name: keyof typeof extra): Record<string, unknown> {
  if (name in threads) return threadProps(name as Thread);
  const waiting = `${src}_${name}_waiting`;
  const broken = `${src}_broken`;
  switch (name) {
    case "UploadBatch":
      return {
        theme: null,
        multiple: true,
        messages: buttons,
        upload: async (file: File) => ({ assetId: file.name, status: file.name.split(".")[0] }),
      };
    case "TextLong":
      return {
        src,
        asset,
        text: (
          "From the studio\n" +
          "The last light settled over the mountains. ".repeat(6) +
          "\n"
        ).repeat(14),
      };
    case "TextLoading":
    case "TextError":
      return { src: name === "TextLoading" ? waiting : broken, asset: textSource };
    case "DocumentPages":
    case "DocumentLoading":
      return {
        ...widgets.CalmLensDocument,
        src: name === "DocumentPages" ? `${src}_report` : waiting,
      };
    case "SheetLarge":
      return { ...widgets.CalmLensSpreadsheet, text: sheetText, pageSize: 5 };
    case "SheetError":
    case "SheetLoading":
      return { src: name === "SheetLoading" ? waiting : broken, asset: textSource };
    case "ImageLoading":
    case "ImageError":
      return {
        ...widgets.CalmLensImage,
        width: 320,
        height: 180,
        src: name === "ImageLoading" ? waiting : broken,
      };
    case "VideoBuffering":
    case "VideoError":
      return {
        ...widgets.CalmLensVideo,
        poster: false,
        height: 158,
        src: name === "VideoBuffering" ? waiting : broken,
      };
    case "AssetError":
      return { alt: "Landscape", src: broken };
    case "AssetRecovered":
      return {
        ...cases.AssetImage,
        lazy: false,
        src: `${src}_expired`,
        onExpired: () => `${src}_refreshed`,
      };
    default:
      return picker(name);
  }
}
export const frameworks = ["react", "vue", "svelte", "elements"] as const;
export type Framework = (typeof frameworks)[number];

export function propsFor(name: Scenario, framework: Framework): Record<string, unknown> {
  if (name in extra) return extraProps(name as keyof typeof extra);
  const props: Record<string, unknown> = { ...cases[name as keyof typeof cases] };
  if (name === "CalmLensUploader") {
    props.upload = async (
      _file: File,
      {
        onProgress,
        signal,
      }: { onProgress: (sent: number, total: number) => void; signal: AbortSignal },
    ) => {
      onProgress(3, 6);
      await new Promise((_, reject) => {
        const fail = () => reject(new Error("Upload interrupted"));
        window.addEventListener("interrupt-upload", fail, { once: true, signal });
      });
    };
  }
  if (component(name) === "CalmLensComments") {
    const signed = name === "SignedComments";
    if (signed) {
      props.token = "test";
    }
    // Hold the public preview while the signed-in example loads its session and replies.
    props.fetch = async (url: string) => {
      if (!signed && framework !== "elements") return new Promise<Response>(() => {});
      if (url.endsWith("/sessions/sso")) return Response.json(session());
      return Response.json(thread);
    };
  }
  if (name === "CalmLensMediaPicker") {
    Object.assign(props, picker(name));
  }
  return props;
}
