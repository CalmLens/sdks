// Replays the shared scenarios (go/testdata/ui-cases.json, from packages/sdk-contract in the main
// repository). The SwiftUI and Compose views replay the same ones, so a behaviour that differs between
// platforms fails on one of them. The uploader, the asset and the picker replay theirs through each
// UI library; the other widgets are the same code in all of them.
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/dom";
import fixture from "../../go/testdata/ui-cases.json";
import uiMessages from "../../go/testdata/ui-messages.json";
import {
  type ChatOptions,
  createChat,
  createCommentsWidget,
  createPhotoEditor,
  createReportDialog,
  createReviewQueue,
  formatMessage,
  type PhotoEditorOptions,
  type ReportDialogOptions,
  type ReviewQueueOptions,
} from "../src/ui";
import { formatDateTime } from "../src/ui/DateTime";
import { BINDINGS } from "./bindings";
import { MEDIA_BINDINGS } from "./media-bindings";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Fields = Record<string, Json>;
interface Text {
  message?: string;
  values?: Record<string, string | number | Text>;
  literal?: string;
  date?: number;
}
interface Expected {
  id: string;
  exists?: boolean;
  text?: Text;
  label?: Text;
  value?: string;
  enabled?: boolean;
  selected?: boolean;
}
interface Step {
  expect?: Expected;
  tap?: string;
  type?: { id: string; text: string };
  pick?: { name: string; contentType: string; bytesBase64: string }[];
  set?: Fields;
  called?: { callback: string; times?: number; with?: Json };
  live?: { path: string; query: [string, string][]; message: Json };
  playerFails?: { position: number; playing: boolean };
  chosen?: string[];
  cancelled?: number;
}
interface Exchange {
  request: {
    method: string;
    path: string;
    query?: [string, string][];
    headers?: Record<string, string | { $absent: true }>;
    json?: Json;
  };
  response: { status: number; body?: Json };
}
interface UiCase {
  name: string;
  view: string;
  props: Fields;
  exchanges: Exchange[];
  steps: Step[];
  humanChecks?: { mode: string; action: string }[];
}

const CASES = fixture.cases as unknown as UiCase[];

/** The UI libraries whose own code draws a view, which each replay its cases. */
const LIBRARIES: Record<string, string[]> = {
  uploader: BINDINGS.map(({ name }) => name),
  asset: BINDINGS.map(({ name }) => name),
  picker: MEDIA_BINDINGS.map(({ name }) => name),
};

/** Why the web can't replay a case. Anything else must pass. */
const nativeOnly = ({ view, props }: UiCase) =>
  view === "picker" && props.uploaderId
    ? "Only the native pickers add files from the device; a page puts an uploader beside its picker."
    : undefined;

/**
 * What the web shows instead, by case and element, where it differs from the native views on purpose.
 */
const ON_THE_WEB: Record<string, Record<string, Partial<Expected>>> = {
  // Pressing it asks the page to sign the reader in.
  "a signed-out reader sees the thread and the sign-in prompt, not the composer": {
    "comment.cmt_1.like": { enabled: true },
  },
  // It says what is missing when pressed, so it is never disabled up front.
  "a reader posts a comment that waits for a moderator": {
    "comments.post": { enabled: true },
  },
};
const messages = uiMessages as Record<string, Record<string, string>>;

const textOf = ({ literal, message, values, date }: Text): string => {
  if (literal !== undefined) return literal;
  if (date !== undefined) return formatDateTime(new Date(date));
  const [view = "", ...key] = (message ?? "").split(".");
  const filled = Object.entries(values ?? {}).map(([name, value]) => [
    name,
    typeof value === "object" ? textOf(value) : value,
  ]);
  return formatMessage(messages[view]?.[key.join(".")] ?? "", Object.fromEntries(filled));
};

const part = (name: string) => `[data-cl-part="${name}"]`;

/** A shown button by its message, as a reader finds it. A message's `{name}` matches any. */
const buttonNamed = (root: Element | null, view: string, key: string) => {
  const message = messages[view]?.[key];
  if (!message) throw new Error(`No message ${view}.${key}`);
  const [before = "", after = ""] = message.split(/\{\w+\}/);
  return (
    [...(root?.querySelectorAll("button") ?? [])].find((button) => {
      const name = button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "";
      return !button.closest("[hidden]") && name.startsWith(before) && name.endsWith(after);
    }) ?? null
  );
};

const locateInThread = (root: HTMLElement, name: string): Element | null => {
  const find = (selector: string) => root.querySelector(selector);
  const composer = find('[data-cl-focus="composer"]');
  switch (name) {
    case "count":
      return find(part("comments-title"));
    case "composer":
      return composer;
    case "post":
      return composer?.closest("form")?.querySelector('button[type="submit"]') ?? null;
    case "error":
      return find('[data-cl-focus="error:root"]');
    case "closed":
    case "restricted":
      return find(`p${part("comments-notice")}`);
    case "load-failed":
      return find(`${part("comments-notice")}[role="alert"] p`);
    case "retry":
      return find('[data-cl-focus="retry"]');
    case "load-more":
      return find('[data-cl-focus="more"]');
    case "powered-by":
      return find(`${part("comments-branding")} a`);
    case "empty":
    case "sign-in-prompt":
      return find(part("comments-empty"));
    default:
      throw new Error(`Unknown element comments.${name}`);
  }
};

const locateInComment = (root: HTMLElement, [id, name, assetId]: string[]): Element | null => {
  const comment = root.querySelector(`[data-cl-comment-id="${id}"]`);
  const find = (selector: string) => comment?.querySelector(selector) ?? null;
  switch (name) {
    case undefined:
      return comment;
    case "like":
      return find(`[data-cl-focus="like:${id}"]`);
    case "reply":
    case "edit":
      return find(`[data-cl-focus="${name}-button:${id}"]`);
    case "attachment": {
      const attachment = find(`[data-cl-asset-id="${assetId}"]`);
      return attachment?.querySelector("img") ?? attachment;
    }
    case "body":
      // A placeholder for a comment that's gone stands where its author's name would.
      return /^(removed|deleted)$/.test(comment?.getAttribute("data-cl-status") ?? "")
        ? find(part("comment-author"))
        : find(part("comment-body"));
    case "author":
    case "note":
    case "time":
      return find(part(`comment-${name}`));
    default:
      throw new Error(`Unknown element comment.${id}.${name}`);
  }
};

const locateInPicker = (root: HTMLElement, [name, id, field]: string[]): Element | null => {
  const shown = (element: Element | null | undefined) =>
    element && !element.closest("[hidden]") ? element : null;
  switch (name) {
    case "search":
      return root.querySelector('input[type="search"]');
    case "crumb":
    case "folder":
      return shown(root.querySelectorAll(part(`picker-${name}`))[Number(id)]);
    case "asset": {
      const asset = shown(root.querySelector(`[data-cl-asset-id="${id}"]`));
      return field === "name" ? (asset?.querySelector(part("picker-name")) ?? null) : asset;
    }
    case "status":
    case "count":
      return shown(root.querySelector(part(`picker-${name}`)));
    case "load-more":
      return buttonNamed(root, "uploader", "pickerLoadMore");
    case "retry":
      return buttonNamed(root, "uploader", "retry");
    case "select":
      return buttonNamed(root, "uploader", "pickerSelect");
    case "cancel":
      return buttonNamed(root, "uploader", "pickerCancel");
    case "add":
      return null;
    default:
      throw new Error(`Unknown element picker.${name}`);
  }
};

/** Where the web widgets show each element of the contract. */
const locate = (root: HTMLElement, id: string): Element | null => {
  const [view, ...rest] = id.split(".");
  const find = (selector: string, within: Element | null = root) =>
    within?.querySelector(selector) ?? null;
  if (view === "comments") return locateInThread(root, rest[0] ?? "");
  if (view === "comment") return locateInComment(root, rest);
  if (view === "uploader") {
    if (rest[0] === "choose") return find(`${part("dropzone")} button`);
    const row = root.querySelectorAll(part("upload"))[Number(rest[1])] ?? null;
    switch (rest[2]) {
      case undefined:
        return row;
      case "name":
        return find(part("upload-name"), row);
      case "status":
        return find(part("upload-message"), row);
      default:
        return buttonNamed(row, "uploader", rest[2]);
    }
  }
  if (view === "picker") return locateInPicker(root, rest);
  if (view === "asset") {
    switch (rest[0]) {
      case "image":
        return find(`img${part("asset-content")}`);
      case "player":
        return find(`video${part("asset-content")}`);
      case "reveal":
        return buttonNamed(root, "uploader", "reveal");
      case "age-gate":
        return find(`${part("asset-notice")} strong`);
      default:
        return find(`${part("asset-notice")} ${part("asset-label")}`);
    }
  }
  if (view === "composer") {
    if (rest[0] === "input") return find("textarea");
    if (rest[0] === "submit") return find('button[type="submit"]');
    return find(`${part("composer")} [role="alert"], form [role="alert"]`);
  }
  if (view === "chat") {
    if (rest[0] === "older") return find(`${part("chat-older")} button`);
    if (rest[0] !== "message") return find(part(`chat-${rest[0]}`));
    const [, itemId, name, index] = rest;
    const bubble = find(`[data-cl-item="${itemId}"]`);
    const item = bubble?.closest("li") ?? null;
    const covered = bubble?.hasAttribute("data-cl-covered");
    switch (name) {
      case "text":
        return covered ? null : find("p", bubble);
      case "covered":
        return covered ? find("p", bubble) : null;
      case "reveal":
        return find("button", bubble);
      case "status":
        return find(`${part("chat-note")} > span`, item) ?? find(part("chat-note"), item);
      case "retry":
        return find(`${part("chat-note")} button`, item);
      case "report":
        return find(part("chat-report"), item);
      case "react":
        return index === undefined
          ? find(part("chat-react"), item)
          : (item?.querySelectorAll(`${part("chat-reaction-choices")} button`)[Number(index)] ??
              null);
      case "reactions":
        return find(part("chat-reactions"), item);
      case "attachment":
        return bubble?.querySelectorAll("img, video, audio, a")[Number(index)] ?? null;
      default:
        return item;
    }
  }
  if (view === "report") {
    const buttons = root.querySelectorAll(`${part("report-actions")} button`);
    const done = !root.querySelector("form");
    switch (rest[0]) {
      case "reason":
        return find(`input[value="${rest[1]}"]`);
      case "note":
        return find("textarea");
      case "submit":
        return find('button[type="submit"]');
      case "cancel":
        return done ? null : (buttons[0] ?? null);
      case "close":
        return done ? (buttons[0] ?? null) : null;
      default:
        return find(part(`report-${rest[0]}`));
    }
  }
  if (view === "photos") {
    if (rest[0] === "add" || rest[0] === "error") return find(part(`photos-${rest[0]}`));
    const slot =
      rest[0] === "photo"
        ? find(`[data-cl-photo="${rest[1]}"]`)
        : ([
            ...root.querySelectorAll(
              `${part("photos-slot")}:not([data-cl-photo]):not([data-cl-empty])`,
            ),
          ][Number(rest[1])] ?? null);
    switch (rest[2]) {
      case undefined:
        return rest[0] === "photo" ? find("img", slot) : slot;
      case "main":
        return find(part("photos-main"), slot);
      case "status":
        return find(`p${part("photos-note")}, ${part("photos-note")} p`, slot);
      case "retry":
        return find(`${part("photos-note")} button`, slot);
      case "remove":
        return find('[data-cl-action="remove"], [data-cl-action="cancel"]', slot);
      default:
        return find(`[data-cl-action="${rest[2]}"]`, slot);
    }
  }
  const fact = (key: string) =>
    [...root.querySelectorAll("dt")].find((term) => term.textContent === messages.queue?.[key])
      ?.nextElementSibling ?? null;
  const button = (key: string) =>
    [...root.querySelectorAll("button")].find(
      (element) => element.textContent?.trim() === messages.queue?.[key],
    ) ?? null;
  switch (rest[0]) {
    case "covered":
      return button("reveal") && find(`${part("queue-cover")} p`);
    case "no-preview":
      return button("reveal") ? null : find(`p${part("queue-cover")}`);
    case "context":
      return root.querySelectorAll(`${part("queue-context")} li`)[Number(rest[1])] ?? null;
    case "note":
      return find("textarea");
    case "report-note":
      return fact("reportNote");
    case "author":
    case "reason":
    case "categories":
    case "current":
    case "queued":
      return fact(rest[0]);
    case "decide":
      return button(
        { allowed: "decideAllowed", limited: "decideLimited", blocked: "decideBlocked" }[
          rest[1] ?? ""
        ] ?? "decideAgeRestricted",
      );
    case "reveal":
    case "skip":
    case "retry":
    case "refresh":
      return button(rest[0]);
    default:
      return find(part(`queue-${rest[0]}`));
  }
};

/** What a reader gets from an element: its text, name, value and state. */
const read = (root: HTMLElement, id: string) => {
  if (id === "asset.player.resume") {
    const { currentTime = 0 } = root.querySelector("video") ?? {};
    return currentTime > 0 ? { text: String(currentTime) } : undefined;
  }
  const element = locate(root, id);
  if (id === "asset.player" && element) return { text: (element as HTMLVideoElement).src };
  if (element && /^comment\..*\.like$/.test(id)) {
    // Its accessible name holds the count too: "Like · 2 likes".
    const [name = "", count = "0"] = (element.getAttribute("aria-label") ?? "").split(" · ");
    return {
      text: name,
      label: name,
      value: String(Number.parseInt(count, 10)),
      enabled: !(element as HTMLButtonElement).disabled,
      selected: element.getAttribute("aria-pressed") === "true",
    };
  }
  // A post's author sits beside its text, which is what the contract names.
  const own = id.startsWith("queue.context.") ? element?.lastChild : element;
  const text = own?.textContent?.trim() ?? "";
  // The typing line is always there, for screen readers to hear it change.
  if (!element || (id === "chat.typing" && !text)) return undefined;
  const input = element as HTMLInputElement;
  return {
    // The link's text has CalmLens's logo in place of its name.
    text: id === "comments.powered-by" ? element.getAttribute("aria-label") : text,
    label:
      element.getAttribute("aria-label") ??
      element.getAttribute("alt") ??
      input.labels?.[0]?.textContent?.trim() ??
      text,
    value: input.value,
    enabled: !input.disabled,
    selected: input.checked === true || element.getAttribute("aria-selected") === "true",
  };
};

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

/** Mounts the case's widget with callbacks that record their calls and give the case's answers. */
const mount = (uiCase: UiCase, library?: string) => {
  let root: HTMLElement = document.body.appendChild(document.createElement("div"));
  const picked: { chosen?: string[]; cancelled: number } = { cancelled: 0 };
  const calls: Record<string, Json[]> = {};
  const answers = (uiCase.props.answers ?? {}) as Record<string, Fields[]>;
  const respond = (name: string, payload: Json): Json => {
    const made = (calls[name] ??= []);
    made.push(payload);
    const answer = answers[name]?.[made.length - 1];
    if (answer?.fails) throw answer.fails === true ? undefined : new Error(String(answer.fails));
    return answer?.returns ?? null;
  };
  const given = (uiCase.props.callbacks ?? []) as string[];
  const when = <F>(name: string, callback: F) => (given.includes(name) ? { [name]: callback } : {});
  const idOnly =
    (name: string) =>
    async ({ id }: { id: string }) =>
      respond(name, { id });
  const { answers: _answers, callbacks: _callbacks, uploadToken, ...props } = uiCase.props;
  const urls = { baseUrl: fixture.baseUrl, cdnBaseUrl: fixture.cdnBaseUrl };
  const fixed = ({ container, unmount }: { container: HTMLElement; unmount: () => void }) => {
    root.remove();
    root = container;
    return { update: () => {}, destroy: unmount };
  };
  const binding = <B extends { name: string }>(bindings: B[]) => {
    const found = bindings.find(({ name }) => name === library);
    if (!found) throw new Error(`No binding ${library}`);
    return found;
  };

  const build = () => {
    switch (uiCase.view) {
      case "comments": {
        const { authorToken, projectId, thread } = props as Record<string, string>;
        const comments = createCommentsWidget(root, {
          ...urls,
          projectId: projectId!,
          thread: thread!,
          token: authorToken,
          WebSocket: LiveSocket as unknown as typeof WebSocket,
        });
        return { update: () => {}, destroy: () => comments.destroy() };
      }
      case "uploader":
        return fixed(
          binding(BINDINGS).mountUploader({
            ...urls,
            uploaderId: props.uploaderId as string,
            token: uploadToken as string,
          }),
        );
      case "asset": {
        const { src, alt, freshSrc } = props as Record<string, string | undefined>;
        const show = (viewerClaims?: { ageConfirmed: boolean }) =>
          fixed(
            binding(BINDINGS).mountAsset({
              src,
              viewerClaims,
              ...(alt !== undefined && { alt }),
              ...(freshSrc && { onExpired: () => freshSrc }),
              // The native views take the press as the viewer's answer. A page runs its own check,
              // which this one passes, and shows the asset with the viewer's claims.
              onAgeConfirmRequest: () => {
                shownAsset.destroy();
                shownAsset = show({ ageConfirmed: true });
              },
            }),
          );
        let shownAsset = show();
        return { update: () => {}, destroy: () => shownAsset.destroy() };
      }
      case "picker": {
        const { projectId, pickerToken, freshPickerToken, cancellable, ...rest } = props as Record<
          string,
          string
        >;
        return fixed(
          binding(MEDIA_BINDINGS).mount("picker", {
            ...rest,
            baseUrl: fixture.baseUrl,
            projectId: projectId!,
            token: pickerToken,
            ...(freshPickerToken && { getToken: async () => freshPickerToken }),
            onSelect: (assets) => {
              picked.chosen = assets.map(({ id }) => id);
            },
            ...(cancellable && {
              onCancel: () => {
                picked.cancelled++;
              },
            }),
          }),
        );
      }
      case "chat": {
        const options = {
          ...when("onSend", async ({ text }: { text: string }) => respond("onSend", { text })),
          ...when("onRetry", idOnly("onRetry")),
          ...when("onReveal", idOnly("onReveal")),
          ...when("onReport", ({ id }: { id: string }) => respond("onReport", { id })),
          ...when("onReact", async ({ id }: { id: string }, emoji: string | null) =>
            respond("onReact", { id, emoji }),
          ),
          ...when("onLoadOlder", async () => respond("onLoadOlder", {})),
          ...when("onTyping", () => respond("onTyping", {})),
        };
        const chat = createChat(root, { ...props, ...options } as unknown as ChatOptions);
        return {
          update: (next: Fields) => chat.update({ ...next, ...options } as unknown as ChatOptions),
          destroy: () => chat.destroy(),
        };
      }
      case "report": {
        const dialog = createReportDialog(root, {
          ...props,
          open: true,
          onReport: async ({ reason, note, subject }) =>
            void respond("onReport", { reason, note, subject: (subject ?? null) as Json }),
          onClose: () => void respond("onClose", {}),
        } as ReportDialogOptions);
        return { update: () => {}, destroy: () => dialog.destroy() };
      }
      case "photos": {
        const options = {
          token: uploadToken,
          baseUrl: fixture.baseUrl,
          ...when("onAdd", async ({ assetId }: { assetId: string }) =>
            respond("onAdd", { assetId }),
          ),
          ...when("onRemove", idOnly("onRemove")),
          ...when("onReorder", async (ids: string[]) => respond("onReorder", { ids })),
        };
        const editor = createPhotoEditor(root, {
          ...props,
          ...options,
        } as unknown as PhotoEditorOptions);
        return {
          update: (next: Fields) =>
            editor.update({ ...next, ...options } as unknown as PhotoEditorOptions),
          destroy: () => editor.destroy(),
        };
      }
      case "queue": {
        const queue = createReviewQueue(root, {
          ...props,
          load: async (cursor?: string) => respond("load", { cursor: cursor ?? null }),
          onDecide: async ({ id }: { id: string }, verdict: Fields) =>
            respond("onDecide", { id, ...verdict }),
        } as unknown as ReviewQueueOptions);
        return { update: () => {}, destroy: () => queue.destroy() };
      }
      default:
        throw new Error(`Unknown view ${uiCase.view}`);
    }
  };
  const widget = build();
  cleanups.push(() => {
    widget.destroy();
    root.remove();
  });
  let shown = props;
  return {
    get root() {
      return root;
    },
    calls,
    picked,
    set: (changes: Fields) => {
      shown = { ...shown, ...changes };
      widget.update(shown);
    },
  };
};

/** The thread's live connection, which the case sends messages through. */
class LiveSocket extends EventTarget {
  static latest: LiveSocket | undefined;
  readonly url: string;
  constructor(url: string) {
    super();
    this.url = url;
    LiveSocket.latest = this;
  }
  close() {}
}

const NO_COLOURS = { primary: null, surface: null };
const THEME = {
  colorScheme: "auto",
  light: NO_COLOURS,
  dark: NO_COLOURS,
  radius: null,
  fontFamily: null,
};

const sorted = (pairs: Iterable<[string, string]>) =>
  [...pairs].map(([name, value]) => `${name}=${value}`).sort();

/** Checks a request against the one the case expects: whatever the case lists of it must match. */
const checkRequest = async (request: Request, want: Exchange["request"]) => {
  const url = new URL(request.url);
  expect(`${request.method} ${url.pathname}`).toBe(`${want.method} ${want.path}`);
  if (want.query) {
    // A page asks for further comments in the order it shows, rather than in the thread's own.
    const further = want.path.endsWith("/posts") && want.query.some(([name]) => name === "cursor");
    const query = further ? [...want.query, ["sort", "newest"] as [string, string]] : want.query;
    expect(sorted(url.searchParams)).toEqual(sorted(query));
  }
  for (const [name, value] of Object.entries(want.headers ?? {}))
    expect(request.headers.get(name), name).toBe(typeof value === "string" ? value : null);
  if (want.json === undefined) return;
  const { silent, ...sent } = (await request.json()) as Fields;
  expect(sent).toEqual(want.json as Fields);
  // Only a page says that it signed the reader in without their asking.
  expect(silent ?? false).toBe(url.pathname.endsWith("/sessions/sso"));
};

/**
 * Which of the case's exchanges answers a request: the next one, except that a page asks for a
 * folder's subfolders together with its files, where the native views wait for the files first.
 * `undefined` when the files are about to be refused, so the native views wouldn't have asked.
 */
const exchangeFor = (request: Request, exchanges: Exchange[], answered: Set<number>) => {
  const next = exchanges.findIndex((_, index) => !answered.has(index));
  const files = exchanges[next];
  if (
    !new URL(request.url).pathname.endsWith("/folders") ||
    !files?.request.path.endsWith("/assets")
  )
    return next;
  return files.response.status < 400 ? next + 1 : undefined;
};

/** Answers each human check that opens, as the CDN's page does, and records what it was asked. */
const answerHumanChecks = (token: Json | undefined) => {
  const asked: { mode: string; action: string }[] = [];
  const answered = new WeakSet<Element>();
  const answer = () => {
    for (const frame of document.querySelectorAll("iframe")) {
      const src = URL.parse(frame.src);
      if (answered.has(frame) || !src?.pathname.endsWith("/embed/human-check")) continue;
      answered.add(frame);
      asked.push({
        mode: src.searchParams.get("appearance") === "always" ? "always" : "invisible",
        action: src.searchParams.get("action") ?? "",
      });
      if (typeof token !== "string") continue;
      const data = { calmlensHumanCheck: 1, type: "token", token };
      dispatchEvent(
        new MessageEvent("message", { data, origin: src.origin, source: frame.contentWindow }),
      );
    }
  };
  const timer = setInterval(answer, 5);
  cleanups.push(() => clearInterval(timer));
  return asked;
};

/** Fails the video as a browser does: the element errors, and what plays next starts from 0. */
const failPlayer = async (root: HTMLElement, position: number, playing: boolean) => {
  const video = await waitFor(() => root.querySelector("video")!);
  const { src } = video;
  video.currentTime = position;
  Object.defineProperty(video, "paused", { configurable: true, value: !playing });
  video.dispatchEvent(new Event("error"));
  const next = await waitFor(() => {
    const shown = root.querySelector("video");
    expect(shown?.src || src).not.toBe(src);
    return shown!;
  });
  next.currentTime = 0;
  next.dispatchEvent(new Event("loadedmetadata"));
};

const pickFiles = (root: HTMLElement, files: NonNullable<Step["pick"]>) => {
  const input = root.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, "files", {
    configurable: true,
    value: files.map(
      ({ name, contentType, bytesBase64 }) =>
        new File([Uint8Array.from(atob(bytesBase64), (char) => char.charCodeAt(0))], name, {
          type: contentType,
        }),
    ),
  });
  fireEvent.change(input);
};

describe("shared UI cases", () => {
  const runs = CASES.flatMap((uiCase) =>
    (LIBRARIES[uiCase.view] ?? [undefined]).map((library) => ({ uiCase, library })),
  );
  for (const { uiCase, library } of runs)
    it.skipIf(nativeOnly(uiCase) !== undefined)(
      `${library ? `${library}: ` : ""}${uiCase.name}`,
      async () => {
        const { fetch: realFetch, XMLHttpRequest: realXhr } = globalThis;
        // Without it, uploads go through `fetch` too.
        (globalThis as { XMLHttpRequest?: typeof XMLHttpRequest }).XMLHttpRequest = undefined;
        const { canPlayType } = HTMLMediaElement.prototype;
        // A browser that plays HLS itself, as Safari does.
        HTMLMediaElement.prototype.canPlayType = (type) =>
          type === "application/vnd.apple.mpegurl" ? "maybe" : "";
        localStorage.clear();
        LiveSocket.latest = undefined;
        const humanChecks = answerHumanChecks(uiCase.props.humanCheckToken);
        const answered = new Set<number>();
        let mismatch: unknown;
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
          const request = new Request(input, init);
          // Read apart from what the view does, so no case lists it.
          if (/^\/v1\/(projects|uploaders)\/\w+\/theme$/.test(new URL(request.url).pathname))
            return Response.json({ theme: THEME });
          const index = exchangeFor(request, uiCase.exchanges, answered);
          if (index === undefined) return Response.json({ items: [], nextCursor: null });
          const exchange = uiCase.exchanges[index];
          answered.add(index);
          try {
            if (!exchange) throw new Error(`Unexpected ${request.method} ${request.url}`);
            await checkRequest(request, exchange.request);
          } catch (error) {
            mismatch ??= error;
            throw error;
          }
          const { body, status } = exchange.response;
          return Response.json(body, { status });
        }) as typeof fetch;
        cleanups.push(() => {
          globalThis.fetch = realFetch;
          globalThis.XMLHttpRequest = realXhr;
          HTMLMediaElement.prototype.canPlayType = canPlayType;
        });

        const shown = mount(uiCase, library);
        const { calls, picked: choice, set } = shown;
        let picked: Step["pick"];
        try {
          for (const step of uiCase.steps) {
            if (step.expect) {
              const {
                id,
                exists = true,
                text,
                label,
                ...state
              } = {
                ...step.expect,
                ...ON_THE_WEB[uiCase.name]?.[step.expect.id],
              };
              const wanted = {
                ...(text && { text: textOf(text) }),
                ...(label && { label: textOf(label) }),
                ...state,
              };
              await waitFor(() => {
                const found = read(shown.root, id);
                if (exists) expect(found, id).toMatchObject(wanted);
                else expect(found, id).toBeUndefined();
              });
            } else if ((step.tap === "photos.add" || step.tap === "uploader.choose") && picked) {
              // The browser's file dialog, which a page can't open or answer itself.
              pickFiles(shown.root, picked);
              picked = undefined;
            } else if (step.tap) {
              const id = step.tap;
              await waitFor(() => expect(read(shown.root, id)?.enabled, id).toBe(true));
              (locate(shown.root, id) as HTMLElement).click();
            } else if (step.type) {
              const { id, text } = step.type;
              await waitFor(() => expect(locate(shown.root, id), id).not.toBeNull());
              fireEvent.input(locate(shown.root, id) as Element, { target: { value: text } });
            } else if (step.pick) picked = step.pick;
            else if (step.set) set(step.set);
            else if (step.called) {
              const { callback, times, with: payload } = step.called;
              await waitFor(() => {
                const made = calls[callback] ?? [];
                if (times !== undefined) expect(made, callback).toHaveLength(times);
                if (payload !== undefined) expect(made.at(-1), callback).toEqual(payload);
              });
            } else if (step.live) {
              const { path, query, message } = step.live;
              const socket = await waitFor(() => {
                if (!LiveSocket.latest) throw new Error("No live connection was opened");
                return LiveSocket.latest;
              });
              const url = new URL(socket.url);
              expect(`${url.protocol} ${url.pathname}`).toBe(`wss: ${path}`);
              expect(sorted(url.searchParams)).toEqual(sorted(query));
              socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
            } else if (step.playerFails) {
              await failPlayer(shown.root, step.playerFails.position, step.playerFails.playing);
            } else if (step.chosen) {
              const { chosen } = step;
              await waitFor(() => expect(choice.chosen).toEqual(chosen));
            } else if (step.cancelled !== undefined) {
              const { cancelled } = step;
              await waitFor(() => expect(choice.cancelled).toBe(cancelled));
            } else throw new Error(`Unknown step ${JSON.stringify(step)}`);
          }
        } catch (error) {
          // A wrong request says more than what it left the view waiting for.
          throw mismatch ?? error;
        }
        await waitFor(() => expect(answered.size).toBe(uiCase.exchanges.length));
        // Long enough for a request the case doesn't list to be sent.
        await new Promise((resolve) => setTimeout(resolve, 30));
        if (mismatch) throw mismatch;
        // The checks before posting and uploading; other views' cases run none.
        expect(humanChecks).toEqual(uiCase.humanChecks ?? []);
      },
    );
});
