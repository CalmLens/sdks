// Every state each widget can be in on a server. The server's HTML and the live widget are both made
// from these, so nothing here touches the DOM.
import * as ui from "../../src/ui";
import { author, comment, PROJECT, page } from "../comment-fixtures";
import { ENVIRONMENTS, type Environment, NOW } from "./pages";

const HOUR = 3_600_000;
const asset = (id: string) => `https://cdn.calmlens.com/v1/assets/${PROJECT}/${id}`;
const picture = (id: string) => `${asset(`image_${id}`)}/rendered`;
const never = () => new Promise<never>(() => {});
const nothing = () => {};

export interface VisualCase {
  // Each widget has its own options, which the calls can't tell apart
  widget: ui.AttachableWidget<never>;
  options: Record<string, unknown>;
  /** What only the browser can draw, by the environments it does it in. */
  exceptions?: Partial<Record<Environment, string>>;
}

const theme = (colorScheme: "auto" | "light" | "dark", radius: number | null = 4) => ({
  colorScheme,
  light: { primary: "#0a7d5a", surface: "#eef7f3" },
  dark: { primary: "#4fd1a5", surface: "#14211c" },
  radius,
  fontFamily: null,
});
const font = { family: "Courier", stack: "Courier, monospace", stylesheet: "" };
const square = "M4 4h16v16H4z";
export const HOSTILE = '"><img src=x onerror=alert(1)>&amp;';
const LONG = "A longer line of text that has to wrap somewhere, even on a wide page. ".repeat(4);

type Themed = Record<string, Record<string, unknown>>;
/** The looks every themed widget takes, for the options given. */
const looks = (options: Record<string, unknown>): Themed => ({
  "theme-auto": { ...options, theme: theme("auto") },
  "theme-light": { ...options, theme: theme("light", 0) },
  "theme-dark": { ...options, theme: theme("dark", 24) },
  "theme-none": { ...options, theme: null },
  font: { ...options, theme: theme("light"), font },
});

const everywhere = (reason: string): VisualCase["exceptions"] =>
  Object.fromEntries(Object.keys(ENVIRONMENTS).map((environment) => [environment, reason]));

const states = (
  widget: unknown,
  cases: Record<string, Record<string, unknown>>,
  exceptions: Record<string, VisualCase["exceptions"]> = {},
): Record<string, VisualCase> =>
  Object.fromEntries(
    Object.entries(cases).map(([name, options]) => [
      name,
      { widget: widget as VisualCase["widget"], options, exceptions: exceptions[name] },
    ]),
  );

const info = (type: string, content: object, more: object = {}) => ({
  id: "asset_1",
  projectId: PROJECT,
  type,
  name: null,
  externalUrl: null,
  availability: "available",
  content: { format: null, hls: null, preview: null, rendered: null, ...content },
  ...more,
});
const preview = { width: 640, height: 360, thumbhash: null, averageColor: "#aa5533" };
const text = (content: string) =>
  info("plaintext-document", { extractedText: { type: "string", content } });
const sheets = [
  '# Sheet "Orders"',
  "Row 1: A=Item | B=Count",
  "Row 2: A=Apples | B=4",
  "Row 3: A=Pears | B=12",
  '# Sheet "Stock"',
  "Row 1: A=None",
].join("\n");

/** A PDF whose pages never finish drawing, as on the server. */
const pdf = { numPages: 3, getPage: never };

/** The cropper's selection is drawn to the image's size. `cropper.test.ts` compares its buttons. */
const SIZED_BY_IMAGE = Object.fromEntries(
  ["default", "one-shape", "disabled", ...Object.keys(looks({}))].map((name) => [
    name,
    everywhere("The selection needs the image's size, which only a browser that loaded it has"),
  ]),
);

/* Comments and reviews */

/** Answers with the page the server was given, as the thread hasn't changed since. */
const discussion = (initialPage: ReturnType<typeof page>, more: Record<string, unknown> = {}) => ({
  projectId: PROJECT,
  thread: "article",
  live: false,
  initialPage,
  fetch: async () => Response.json(initialPage),
  ...more,
});
/** The same for a reader your server has signed in: a token for them, and the session it starts. */
const signedIn = (initialPage: ReturnType<typeof page>) => {
  const claims = { v: 1, p: PROJECT, k: "key", e: NOW + HOUR, a: { u: "user_1", n: "Mary" } };
  return discussion(initialPage, {
    token: `clct_${btoa(JSON.stringify(claims)).replace(/=+$/, "")}.${"0".repeat(64)}`,
    fetch: async (_url: string, init?: RequestInit) =>
      Response.json(
        init?.method === "POST"
          ? {
              session: "session",
              expiresAt: NOW + HOUR,
              author: { authorId: "user_1", name: "Mary", avatar: null },
            }
          : initialPage,
      ),
  });
};
const post = (id: string, overrides: Parameters<typeof comment>[1] = {}) =>
  comment(id, { createdAt: NOW - 2 * HOUR, ...overrides });
const replies = [
  post("r1", { depth: 1, parentId: "c1", author: author("athr_2", "Grace") }),
  post("r2", { depth: 1, parentId: "c1", body: LONG }),
];
const attachments = [
  {
    assetId: "image_a",
    type: "image" as const,
    url: picture("a"),
    previewUrl: picture("a"),
  },
];
const comments = [
  post("c1", { replyCount: 2, replies, likes: 3, featured: true }),
  post("c2", { body: `Two lines\n${LONG}`, likes: 1, editedAt: NOW - HOUR }),
  post("c3", { createdAt: Date.UTC(2025, 5, 2, 9, 5) }),
  post("c4", { body: null, status: "deleted", replyCount: 1, replies: [replies[0]!] }),
];
const settings = (more: object) => [{}, more] as Parameters<typeof page>[2];
const threadThemes = (make: (themed: Parameters<typeof page>[2]) => Record<string, unknown>) => ({
  "theme-auto": make(settings({ theme: theme("auto") })),
  "theme-light": make(settings({ theme: theme("light", 0) })),
  "theme-dark": make(settings({ theme: theme("dark", 24) })),
  font: make(settings({ theme: theme("light"), font })),
});

const summary = {
  count: 3,
  average: 4.3,
  counts: { "1": 0, "2": 0, "3": 1, "4": 0, "5": 2 },
};
const reviews = [
  post("v1", { title: "Bright", rating: 5, verified: true, likes: 2 }),
  post("v2", { title: null, rating: 3, body: LONG, attachments }),
  post("v3", {
    title: "Fine",
    rating: 5,
    replyCount: 1,
    replies: [post("r3", { depth: 1, body: "Thank you" })],
  }),
];
const reviewed: NonNullable<Parameters<typeof page>[2]> = [
  { postCount: 3, ratingSummary: summary },
] as never;

/* The picker */

const files = ["image", "video", "audio", "multimedia-document"].map((type, index) => ({
  id: `file_${index}`,
  kind: index < 3 ? type : "document",
  mimeType: ["image/png", "video/mp4", "audio/mpeg", "application/pdf"][index],
  name: `A file named ${index}.${["png", "mp4", "mp3", "pdf"][index]}`,
  previewUrl: index < 2 ? picture(String(index)) : null,
  createdAt: NOW,
}));
const folders = [
  { id: "fldr_1", name: "Summer" },
  { id: "fldr_2", name: HOSTILE },
];
const picker = (initialPage: object | undefined, more: Record<string, unknown> = {}) => ({
  projectId: PROJECT,
  initialPage,
  getToken: never,
  fetch: never,
  ...more,
});

/* Chat */

const chatStatuses = ["sending", "held", "sent", "refused", "failed"].map((status, index) => ({
  id: `m${index}`,
  mine: true,
  text: `Mine, ${status}`,
  status,
  sentAt: NOW - HOUR,
}));
const chatItems = [
  { id: "1", text: "From long ago", sentAt: Date.UTC(2026, 5, 1, 23, 30), author: { name: "Sam" } },
  { id: "2", text: "Hello", sentAt: NOW - 26 * HOUR, author: { name: "Sam" } },
  { id: "3", text: LONG, sentAt: NOW - HOUR, author: { name: "Sam", avatarUrl: picture("sam") } },
  { id: "4", text: "Hi", mine: true, read: true, sentAt: NOW - HOUR / 2 },
];
const attached = ["image", "video", "audio", "file"].map((type) => ({
  id: type,
  sentAt: NOW,
  author: { name: "Sam" },
  attachments: [
    { type, url: `${asset(`${type}_chat`)}/rendered`, name: "notes.pdf", alt: "A field" },
  ],
}));

/* The queue */

const queue = (items: object[], more: Record<string, unknown> = {}) => ({
  initialPage: { items, nextCursor: null },
  load: never,
  onDecide: nothing,
  ...more,
});
const queued = {
  id: "1",
  type: "text",
  text: LONG,
  author: "Sam",
  queuedAt: NOW - HOUR,
  reason: "reported",
  reportNote: "This is rude",
  categories: ["Harassment", "Spam"],
  context: [{ author: "Ada", text: "What do you think?" }],
};
const queuedMedia = (type: string) => ({
  id: type,
  type,
  url: `${asset(`${type}_queue`)}/rendered`,
  name: "notes.pdf",
  alt: "A field",
});

/* Photos */

const photos = [
  { id: "a", url: picture("a"), alt: "Me by the sea" },
  { id: "b", url: picture("b"), status: "checking" },
  { id: "c", url: picture("c"), status: "refused" },
  { id: "d", status: "accepted" },
  { id: "e", url: picture("e"), status: "refused", statusText: HOSTILE },
];

/** Keyed by export name, so a widget added to `calmlens/ui` without cases fails the test. */
export const CASES: Record<string, Record<string, VisualCase>> = {
  imageWidget: states(ui.imageWidget, {
    default: { src: asset("image_1"), alt: "A field" },
    sized: { src: asset("image_1"), alt: "A field", width: 300, height: 120 },
    widths: { src: asset("image_1"), alt: "", widths: [200, 400], sizes: "200px" },
    "own-placeholder": { src: asset("image_1"), alt: "", placeholder: picture("blur") },
    "no-placeholder": { src: asset("image_1"), alt: "", placeholder: "none", eager: true },
    refused: { src: asset("refused_1"), alt: HOSTILE, placeholder: "none", width: 200, height: 90 },
  }),
  videoWidget: states(
    ui.videoWidget,
    {
      default: { src: asset("video_1"), stream: false },
      "no-poster": { src: asset("video_1"), stream: false, poster: false },
      sized: { src: asset("video_1"), stream: false, width: 300, height: 200 },
      "no-controls": { src: asset("video_1"), stream: false, controls: false, label: "A tour" },
      captions: { src: asset("video_1"), stream: false, captions: true, captionsLanguage: "en" },
      stream: { src: asset("video_1"), controls: false },
      lens: { src: asset("video_1"), stream: false, lens: "square" },
      "lens-stream": { src: asset("video_1"), controls: false, lens: "square" },
      "stream-loading": { src: asset("video_1") },
    },
    {
      // The browser's own controls turn a spinner while a stream loads, which nothing can stop
      "stream-loading": everywhere(
        "The browser's controls show a moving spinner once a stream starts to load",
      ),
    },
  ),
  // Its length is in the file, so the file never arrives
  audioWidget: states(ui.audioWidget, {
    default: { src: asset("sound_waiting"), stream: false },
    "no-waveform": { src: asset("sound_waiting"), stream: false, waveform: false, label: "A talk" },
    peaks: { src: asset("sound_waiting"), stream: false, peaks: [0.1, 0.8, 0.4, 1, 0.2, 0.6] },
    "no-controls": { src: asset("sound_waiting"), stream: false, controls: false },
    captions: { src: asset("sound_waiting"), stream: false, captionsLanguage: "en" },
  }),
  waveformWidget: states(ui.waveformWidget, {
    default: { peaks: [0.1, 0.8, 0.4, 1, 0.2, 0.6], duration: 64 },
    playing: { peaks: [0.1, 0.8, 0.4, 1], currentTime: 16, duration: 64, playing: true },
    trim: {
      peaks: [0.1, 0.8, 0.4],
      duration: 64,
      range: { start: 8, end: 40 },
      onRangeChange: nothing,
    },
    "marked-range": { peaks: [0.1, 0.8, 0.4], duration: 64, range: { start: 8, end: 40 } },
    "track-only": { peaks: [0.1, 0.8, 0.4], duration: 64, trackOnly: true },
    disabled: { peaks: [0.1, 0.8, 0.4], duration: 64, disabled: true },
    "no-peaks": { duration: 3700 },
    "own-icons": {
      duration: 64,
      icons: { play: { path: "M0 0h9v9H0z", viewBox: "0 0 9 9", filled: true } },
    },
    ...looks({ peaks: [0.1, 0.8, 0.4], currentTime: 16, duration: 64 }),
  }),
  filmstripWidget: states(ui.filmstripWidget, {
    default: { duration: 64 },
    playing: { currentTime: 16, duration: 64, playing: true },
    trim: { duration: 64, range: { start: 8, end: 40 }, onRangeChange: nothing },
    "track-only": { duration: 64, trackOnly: true },
    ...looks({ currentTime: 16, duration: 64 }),
  }),
  cropperWidget: states(
    ui.cropperWidget,
    {
      default: { src: picture("crop"), label: "Your photo" },
      "one-shape": { src: picture("crop"), shapes: ["circle"], aspectRatio: 1 },
      disabled: { src: picture("crop"), disabled: true },
      ...looks({ src: picture("crop") }),
      failed: { src: "javascript:alert(1)" },
    },
    SIZED_BY_IMAGE,
  ),
  pageStripWidget: states(ui.pageStripWidget, {
    loading: { src: `${asset("document_waiting")}/rendered` },
    default: { document: pdf, pages: [2, 1, 3], selected: 1 },
    unknown: { document: { ...pdf, getPage: never } },
    editable: { document: pdf, pages: [2, 1, 3], onPagesChange: nothing },
    disabled: { document: pdf, pages: [2, 1, 3], onPagesChange: nothing, disabled: true },
    ...looks({ document: pdf, pages: [2, 1, 3], onPagesChange: nothing }),
  }),
  assetWidget: states(ui.assetWidget, {
    "no-info": { src: asset("info_1"), aspectRatio: 2 },
    image: {
      src: asset("image_1"),
      alt: "A field",
      info: info("image", { preview, rendered: { kind: "image", width: 640, height: 360 } }),
    },
    "image-cover": {
      src: asset("image_1"),
      fit: "cover",
      aspectRatio: 1,
      info: info("image", { preview, rendered: { kind: "image", width: 640, height: 360 } }),
    },
    "image-letterboxed": {
      src: asset("image_1"),
      aspectRatio: 1,
      lazy: false,
      info: info("image", { preview, rendered: { kind: "image", width: 640, height: 360 } }),
    },
    "image-transparent": {
      src: asset("transparent_1"),
      info: info("image", { preview, rendered: { kind: "image", width: 640, height: 360 } }),
    },
    still: { src: asset("image_1"), display: "preview", info: info("video", { preview }) },
    website: {
      src: asset("image_1"),
      aspectRatio: 1.5,
      info: info(
        "website",
        { preview, rendered: { kind: "image", width: 640, height: 900 } },
        { externalUrl: "https://example.com/page" },
      ),
    },
    video: {
      src: asset("video_1"),
      stream: false,
      info: info("video", { preview, rendered: { kind: "video", width: 640, height: 360 } }),
    },
    audio: {
      src: asset("sound_waiting"),
      stream: false,
      info: info("audio", {
        rendered: { kind: "audio", peaks: [0.1, 0.8, 0.4, 1, 0.2, 0.6] },
      }),
    },
    "audio-waveform": {
      src: asset("sound_waiting"),
      stream: false,
      info: info("audio", { preview, rendered: { kind: "audio" } }),
    },
    text: { src: asset("text_1"), info: text(`Two\nlines ${HOSTILE}`) },
    spreadsheet: {
      src: asset("sheet_1"),
      pageSize: 2,
      info: info("multimedia-document", {
        format: "text/csv",
        extractedText: { type: "string", content: sheets },
      }),
    },
    "document-loading": {
      src: asset("document_1"),
      info: info("multimedia-document", { preview, rendered: { kind: "pdf" } }),
    },
    file: { src: asset("file_1"), alt: "A model", info: info("audio", {}) },
    "file-icon": {
      src: asset("file_1"),
      icons: { file: square },
      info: info("something-else", {}),
    },
    "age-restricted": {
      src: asset("image_1"),
      info: info(
        "image",
        { preview, rendered: { kind: "image", width: 640, height: 360 } },
        { availability: "age-restricted" },
      ),
    },
    unavailable: {
      src: asset("image_1"),
      messages: { unavailable: `Gone ${HOSTILE}` },
      icons: { unavailable: square },
      info: info("image", {}, { availability: "unavailable" }),
    },
  }),
  uploaderWidget: states(ui.uploaderWidget, {
    default: { uploaderId: "upl_1", theme: null },
    multiple: { uploaderId: "upl_1", theme: null, multiple: true, camera: true },
    "size-limit": { uploaderId: "upl_1", theme: null, maxFileSize: 5_000_000, accept: "image" },
    disabled: { uploaderId: "upl_1", theme: null, disabled: true, camera: true },
    custom: {
      uploaderId: "upl_1",
      theme: null,
      icons: { upload: square },
      messages: { dropzoneTitle: HOSTILE, chooseFile: LONG },
    },
    ...looks({ uploaderId: "upl_1", multiple: true, maxFileSize: 2048 }),
  }),
  mediaPickerWidget: states(ui.mediaPickerWidget, {
    loading: picker(undefined),
    empty: picker({ items: [], folders: [], nextCursor: null }),
    single: picker({ items: files.slice(0, 1), folders: [], nextCursor: null }),
    many: picker({ items: files, folders, nextCursor: "next" }, { multiple: true, maxSelected: 2 }),
    cancelable: picker({ items: files, folders, nextCursor: null }, { cancelable: true }),
    custom: picker(
      { items: files.slice(2), folders, nextCursor: null },
      { icons: { file: square, search: square }, messages: { pickerSearch: HOSTILE } },
    ),
    ...looks(picker({ items: files, folders, nextCursor: null })),
  }),
  commentsWidget: states(ui.commentsWidget, {
    loading: { projectId: PROJECT, thread: "article", live: false, fetch: never },
    empty: discussion(page([], null, [{ postCount: 0 }])),
    single: discussion(page([post("c1", { body: HOSTILE })], null, [{ postCount: 1 }])),
    many: discussion(page(comments, "next", [{ postCount: 40 }])),
    avatars: discussion(
      page([
        post("c1", {
          author: { ...author("athr_1", "Ada"), avatarUrl: picture("ada") },
          attachments,
        }),
      ]),
    ),
    closed: discussion(page(comments, null, [{ postCount: 5, status: "closed" }])),
    "signed-in": signedIn(page(comments, null, [{ postCount: 5 }])),
    "signed-in-empty": signedIn(page([], null, [{ postCount: 0 }])),
    "signed-in-closed": signedIn(page(comments, null, [{ postCount: 5, status: "closed" }])),
    "no-sign-in": discussion(
      page(comments, null, settings({ signIn: { sso: false, email: false } })),
    ),
    "no-likes": discussion(page(comments, null, settings({ reactions: false }))),
    branding: discussion(page(comments, null, settings({ branding: true }))),
    custom: discussion(page(comments), {
      sort: "top",
      headingLevel: 4,
      icons: { like: square, comment: square, reply: square },
      messages: { commentCount: "{count} thoughts", signIn: "Join in" },
    }),
    ...threadThemes((themed) => discussion(page(comments, null, themed))),
  }),
  reviewsWidget: states(ui.reviewsWidget, {
    loading: { projectId: PROJECT, thread: "lamp", live: false, fetch: never },
    empty: discussion(page([], null, [{ postCount: 0 }])),
    single: discussion(page(reviews.slice(0, 1), null, reviewed)),
    many: discussion(page(reviews, "next", reviewed)),
    closed: discussion(page(reviews, null, [{ ...reviewed[0], status: "closed" }])),
    "signed-in": signedIn(page(reviews, null, reviewed)),
    "no-title": discussion(page(reviews, null, reviewed), {
      showTitle: false,
      allowReplies: false,
    }),
    branding: discussion(page(reviews, null, [reviewed[0], { branding: true, reactions: false }])),
    custom: discussion(page(reviews, null, reviewed), {
      sort: "top",
      headingLevel: 4,
      icons: { star: square, like: square },
      messages: { title: HOSTILE },
    }),
    ...threadThemes((themed) => discussion(page(reviews, null, [reviewed[0], themed![1]]))),
  }),
  composerWidget: states(ui.composerWidget, {
    default: { theme: null },
    filled: { theme: null, value: `Two\nlines ${HOSTILE}` },
    disabled: { theme: null, disabled: true, defaultValue: "Not now" },
    "text-only": { theme: null, attachments: false, rows: 1 },
    cancelable: { theme: null, cancelable: true, submitLabel: "Save", maxLength: 50 },
    custom: {
      theme: null,
      label: "Your post",
      placeholder: HOSTILE,
      multiple: true,
      cancelLabel: "Not now",
      icons: { attach: square },
    },
    ...looks({ value: "Hello" }),
  }),
  chatWidget: states(ui.chatWidget, {
    empty: { items: [] },
    single: { items: chatItems.slice(1, 2) },
    many: { items: [...chatItems, ...chatStatuses], label: "Chat with Sam" },
    short: { items: chatStatuses, onRetry: nothing, onSend: nothing },
    attachments: { items: attached.slice(0, 1) },
    "attachments-video": { items: attached.slice(1, 2) },
    "attachments-files": { items: attached.slice(2) },
    covered: {
      items: [
        { id: "1", text: "Covered", covered: true, sentAt: NOW },
        { id: "2", covered: true, statusText: HOSTILE, sentAt: NOW },
        { id: "3", text: "Be careful", statusText: "They may not be who they say", sentAt: NOW },
      ],
      onReveal: nothing,
    },
    actions: {
      items: [{ ...chatItems[2]!, reactions: [{ emoji: "👍", count: 2, mine: true }] }],
      hasOlder: true,
      onLoadOlder: nothing,
      onReport: nothing,
      onReact: nothing,
      onSend: nothing,
      typing: ["Sam"],
    },
    disabled: { items: chatItems, onSend: nothing, disabled: true },
    custom: {
      items: chatItems.slice(0, 1),
      onSend: nothing,
      composer: { attachments: true, placeholder: HOSTILE },
      icons: { send: square, attach: square },
    },
    ...looks({ items: chatItems, onSend: nothing }),
  }),
  reportDialogWidget: states(ui.reportDialogWidget, {
    closed: {},
    open: { open: true },
    custom: {
      open: true,
      reasons: [
        { id: "a", label: HOSTILE },
        { id: "b", label: LONG, noteRequired: true },
      ],
      messages: { title: "What's wrong?", submit: "Send it" },
      icons: { close: square },
    },
    ...looks({ open: true }),
  }),
  photoEditorWidget: states(ui.photoEditorWidget, {
    empty: { photos: [] },
    single: { photos: photos.slice(0, 1) },
    statuses: { photos },
    full: { photos, maxPhotos: 5 },
    disabled: { photos, disabled: true },
    custom: {
      photos,
      label: "Profile",
      icons: { add: square, remove: square },
      messages: { main: HOSTILE },
    },
    ...looks({ photos }),
  }),
  reviewQueueWidget: states(ui.reviewQueueWidget, {
    loading: { load: never, onDecide: nothing },
    empty: queue([]),
    single: queue([queued]),
    many: queue([queued, queuedMedia("image")]),
    image: queue([queuedMedia("image")]),
    uncovered: queue([queuedMedia("image")], { coverMedia: false }),
    video: queue([queuedMedia("video")], { coverMedia: false }),
    audio: queue([queuedMedia("audio")]),
    file: queue([queuedMedia("file")]),
    decided: queue([{ ...queued, decision: "blocked", reason: HOSTILE }]),
    purged: queue([{ ...queued, decision: "purged" }]),
    "fewer-decisions": queue([queued], { decisions: ["allowed", "blocked"] }),
    custom: queue([queued], { messages: { title: HOSTILE }, icons: { success: square } }),
    ...looks(queue([queued])),
  }),
  textWidget: states(ui.textWidget, {
    loading: { src: asset("text_1"), asset: info("plaintext-document", {}), getText: never },
    empty: { src: asset("text_1"), asset: text(""), text: "" },
    text: { src: asset("text_1"), asset: text(`\nTwo lines\n${HOSTILE}\n${LONG}`) },
    long: { src: asset("text_1"), asset: text(`${LONG}\n`.repeat(30)) },
    custom: {
      src: asset("text_1"),
      asset: info("plaintext-document", {}),
      getText: never,
      messages: { loading: HOSTILE },
    },
  }),
  documentWidget: states(ui.documentWidget, {
    loading: {
      src: asset("document_1"),
      asset: info("multimedia-document", { preview, rendered: { kind: "pdf" } }),
    },
    custom: {
      src: asset("document_1"),
      asset: info("multimedia-document", { rendered: { kind: "pdf" } }),
      messages: { loading: HOSTILE },
    },
  }),
  spreadsheetWidget: states(ui.spreadsheetWidget, {
    loading: { src: asset("sheet_1"), asset: text(""), getText: never },
    empty: { src: asset("sheet_1"), asset: text(""), text: "" },
    single: { src: asset("sheet_1"), asset: text('# Sheet "Orders"\nRow 1: A=Apples') },
    sheets: { src: asset("sheet_1"), asset: text(sheets) },
    paged: { src: asset("sheet_1"), asset: text(sheets), pageSize: 1, label: "Orders" },
  }),
};
