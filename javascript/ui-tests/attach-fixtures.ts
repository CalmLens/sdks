// Each widget `attach` takes, with options for it. Shared by the test and the server it renders with,
// so nothing here touches the DOM.
import * as ui from "../src/ui";
import { comment, PROJECT, page, session } from "./comment-fixtures";

export const ASSET = `https://cdn.calmlens.com/v1/assets/${PROJECT}/asset_1`;
export const TEXT = "<b>Public & readable</b>";
export const TOKEN = "private-credential";

const info = (type: string, content: object) => ({
  id: "asset_1",
  projectId: PROJECT,
  type,
  externalUrl: null,
  availability: "available",
  content: { format: null, hls: null, preview: null, rendered: null, ...content },
});
const text = info("plaintext-document", { extractedText: { type: "string", content: TEXT } });
const document = info("multimedia-document", {
  rendered: { kind: "pdf" },
  preview: { width: 600, height: 800, thumbhash: null, averageColor: null },
});
const initialPage = page([comment("1", { body: TEXT })], null, [{ postCount: 1 }]);

/** Answers every request the widgets make. */
const fetch = async (url: string) => {
  if (String(url).includes("/folders"))
    return Response.json({ items: folders, hasMore: false, nextCursor: null, ancestors: [] });
  if (String(url).includes("/assets"))
    return Response.json({ items: [], folders, nextCursor: null });
  if (String(url).includes("/sessions")) return Response.json(session());
  return Response.json(initialPage);
};
const folders = [{ id: "fldr_album", name: TEXT }];

interface Fixture {
  // Each widget has its own options, which the calls below can't tell apart
  widget: ui.AttachableWidget<never>;
  options: Record<string, unknown>;
  /** What must be readable, from the server's HTML onwards. */
  shows: string;
  /** Options to change, and what then shows. */
  change: { options: Record<string, unknown>; shows: string };
}

const fixture = (
  widget: unknown,
  options: Record<string, unknown>,
  shows: string,
  change: Record<string, unknown>,
  shownNext: string,
): Fixture => ({
  widget: widget as Fixture["widget"],
  options,
  shows,
  change: { options: change, shows: shownNext },
});

/** Keyed by export name, so a widget added to `calmlens/ui` without a case here fails the test. */
export const FIXTURES: Record<string, Fixture> = {
  imageWidget: fixture(
    ui.imageWidget,
    { src: ASSET, alt: "A cat" },
    "A cat",
    { alt: "A dog" },
    "A dog",
  ),
  videoWidget: fixture(
    ui.videoWidget,
    { src: ASSET, stream: false },
    `${ASSET}/rendered`,
    { src: `${ASSET}2` },
    `${ASSET}2/rendered`,
  ),
  audioWidget: fixture(
    ui.audioWidget,
    { src: ASSET, stream: false },
    `${ASSET}/rendered`,
    { src: `${ASSET}2` },
    `${ASSET}2/rendered`,
  ),
  waveformWidget: fixture(
    ui.waveformWidget,
    { peaks: [0.2, 0.8], duration: 64 },
    "1:04",
    { duration: 90 },
    "1:30",
  ),
  filmstripWidget: fixture(ui.filmstripWidget, { duration: 64 }, "1:04", { duration: 90 }, "1:30"),
  cropperWidget: fixture(
    ui.cropperWidget,
    { src: "javascript:alert(1)", messages: { cropFailed: "Not shown" } },
    "Not shown",
    { messages: { cropFailed: "Broken" } },
    "Broken",
  ),
  pageStripWidget: fixture(
    ui.pageStripWidget,
    { document: { numPages: 9, getPage: () => new Promise(() => {}) }, pages: [7, 2] },
    "Show page 7",
    { pages: [8] },
    "Show page 8",
  ),
  assetWidget: fixture(
    ui.assetWidget,
    { src: ASSET, info: text },
    TEXT,
    {
      info: info("plaintext-document", { extractedText: { type: "string", content: "Next" } }),
      src: `${ASSET}2`,
    },
    "Next",
  ),
  uploaderWidget: fixture(
    ui.uploaderWidget,
    { uploaderId: "upl_1", token: TOKEN, messages: { chooseFile: "Browse" } },
    "Browse",
    { messages: { chooseFile: "Pick" } },
    "Pick",
  ),
  mediaPickerWidget: fixture(
    ui.mediaPickerWidget,
    {
      projectId: PROJECT,
      token: TOKEN,
      initialPage: { items: [], folders, nextCursor: null },
      fetch,
    },
    TEXT,
    { messages: { pickerSearch: "Find a photo" } },
    "Find a photo",
  ),
  commentsWidget: fixture(
    ui.commentsWidget,
    { projectId: PROJECT, thread: "article", live: false, token: TOKEN, initialPage, fetch },
    TEXT,
    { messages: { commentCountOne: "One reply" } },
    "One reply",
  ),
  reviewsWidget: fixture(
    ui.reviewsWidget,
    { projectId: PROJECT, thread: "lamp", live: false, token: TOKEN, initialPage, fetch },
    TEXT,
    { messages: { title: "What people say" } },
    "What people say",
  ),
  composerWidget: fixture(
    ui.composerWidget,
    { label: "Your post", submitLabel: "Send", token: TOKEN },
    "Send",
    { submitLabel: "Share" },
    "Share",
  ),
  chatWidget: fixture(
    ui.chatWidget,
    { items: [{ id: "1", text: TEXT, sentAt: 0 }] },
    TEXT,
    { items: [{ id: "2", text: "Next", sentAt: 0 }] },
    "Next",
  ),
  reportDialogWidget: fixture(
    ui.reportDialogWidget,
    { messages: { title: "What's wrong?" } },
    "What's wrong?",
    { messages: { title: "Report it" } },
    "Report it",
  ),
  photoEditorWidget: fixture(
    ui.photoEditorWidget,
    { photos: [{ id: "a", url: `${ASSET}/a` }], label: "Your photos" },
    "Your photos",
    { label: "Profile photos" },
    "Profile photos",
  ),
  reviewQueueWidget: fixture(
    ui.reviewQueueWidget,
    {
      initialPage: { items: [], nextCursor: null },
      load: async () => ({ items: [], nextCursor: null }),
      onDecide: () => {},
      messages: { empty: "All done" },
    },
    "All done",
    { messages: { empty: "Nothing waiting" } },
    "Nothing waiting",
  ),
  textWidget: fixture(ui.textWidget, { src: ASSET, asset: text }, TEXT, { text: "Next" }, "Next"),
  documentWidget: fixture(
    ui.documentWidget,
    { src: ASSET, asset: document },
    `${ASSET}/rendered`,
    { src: `${ASSET}2`, asset: { ...document, id: "asset_12" } },
    `${ASSET}2/rendered`,
  ),
  spreadsheetWidget: fixture(
    ui.spreadsheetWidget,
    { src: ASSET, asset: text, text: '# Sheet "Orders"\nRow 1: A=Apples' },
    "Apples",
    { text: '# Sheet "Orders"\nRow 1: A=Pears' },
    "Pears",
  ),
};
