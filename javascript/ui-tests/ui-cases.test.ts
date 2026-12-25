// Replays the shared scenarios (go/testdata/ui-cases.json, from packages/sdk-contract in the main
// repository) for the widgets that run on the app's own data. The SwiftUI and Compose views replay
// the same ones, so a behaviour that differs between platforms fails on one of them.
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/dom";
import fixture from "../../go/testdata/ui-cases.json";
import uiMessages from "../../go/testdata/ui-messages.json";
import {
  type ChatOptions,
  createChat,
  createPhotoEditor,
  createReportDialog,
  createReviewQueue,
  formatMessage,
  type PhotoEditorOptions,
  type ReportDialogOptions,
  type ReviewQueueOptions,
} from "../src/ui";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Fields = Record<string, Json>;
interface Text {
  message?: string;
  values?: Record<string, string>;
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
}
interface Exchange {
  request: { method: string; path: string };
  response: { status: number; body?: Json };
}
interface UiCase {
  name: string;
  view: string;
  props: Fields;
  exchanges: Exchange[];
  steps: Step[];
}

const VIEWS = ["chat", "report", "photos", "queue"];
const CASES = (fixture.cases as unknown as UiCase[]).filter(({ view }) => VIEWS.includes(view));
const messages = uiMessages as Record<string, Record<string, string>>;

const textOf = ({ literal, message, values, date }: Text): string => {
  if (literal !== undefined) return literal;
  if (date !== undefined)
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
      date,
    );
  const [view = "", ...key] = (message ?? "").split(".");
  return formatMessage(messages[view]?.[key.join(".")] ?? "", values ?? {});
};

const part = (name: string) => `[data-cl-part="${name}"]`;

/** Where the web widgets show each element of the contract. */
const locate = (root: HTMLElement, id: string): Element | null => {
  const [view, ...rest] = id.split(".");
  const find = (selector: string, within: Element | null = root) =>
    within?.querySelector(selector) ?? null;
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
  const element = locate(root, id);
  // A post's author sits beside its text, which is what the contract names.
  const own = id.startsWith("queue.context.") ? element?.lastChild : element;
  const text = own?.textContent?.trim() ?? "";
  // The typing line is always there, for screen readers to hear it change.
  if (!element || (id === "chat.typing" && !text)) return undefined;
  const input = element as HTMLInputElement;
  return {
    text,
    label:
      element.getAttribute("aria-label") ??
      element.getAttribute("alt") ??
      input.labels?.[0]?.textContent?.trim() ??
      text,
    value: input.value,
    enabled: !input.disabled,
    selected: input.checked === true,
  };
};

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

/** Mounts the case's widget with callbacks that record their calls and give the case's answers. */
const mount = (uiCase: UiCase) => {
  const root = document.body.appendChild(document.createElement("div"));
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

  const build = () => {
    switch (uiCase.view) {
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
      default: {
        const queue = createReviewQueue(root, {
          ...props,
          load: async (cursor?: string) => respond("load", { cursor: cursor ?? null }),
          onDecide: async ({ id }: { id: string }, verdict: Fields) =>
            respond("onDecide", { id, ...verdict }),
        } as unknown as ReviewQueueOptions);
        return { update: () => {}, destroy: () => queue.destroy() };
      }
    }
  };
  const widget = build();
  cleanups.push(() => {
    widget.destroy();
    root.remove();
  });
  let shown = props;
  return {
    root,
    calls,
    set: (changes: Fields) => {
      shown = { ...shown, ...changes };
      widget.update(shown);
    },
  };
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
  it("cover every widget that runs on the app's own data", () => {
    expect([...new Set(CASES.map(({ view }) => view))].sort()).toEqual([...VIEWS].sort());
  });

  for (const uiCase of CASES)
    it(uiCase.name, async () => {
      const { fetch: realFetch, XMLHttpRequest: realXhr } = globalThis;
      // Without it, uploads go through `fetch` too.
      (globalThis as { XMLHttpRequest?: typeof XMLHttpRequest }).XMLHttpRequest = undefined;
      const requests: string[] = [];
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        requests.push(`${request.method} ${new URL(request.url).pathname}`);
        const { response } = uiCase.exchanges[requests.length - 1] ?? {
          response: { status: 500, body: null },
        };
        return Response.json(response.body, { status: response.status });
      }) as typeof fetch;
      cleanups.push(() => {
        globalThis.fetch = realFetch;
        globalThis.XMLHttpRequest = realXhr;
      });

      const { root, calls, set } = mount(uiCase);
      let picked: Step["pick"];
      for (const step of uiCase.steps) {
        if (step.expect) {
          const { id, exists = true, text, label, ...state } = step.expect;
          const wanted = {
            ...(text && { text: textOf(text) }),
            ...(label && { label: textOf(label) }),
            ...state,
          };
          await waitFor(() => {
            const found = read(root, id);
            if (exists) expect(found, id).toMatchObject(wanted);
            else expect(found, id).toBeUndefined();
          });
        } else if (step.tap === "photos.add" && picked) {
          // The browser's file dialog, which a page can't open or answer itself.
          pickFiles(root, picked);
          picked = undefined;
        } else if (step.tap) {
          const id = step.tap;
          await waitFor(() => expect(read(root, id)?.enabled, id).toBe(true));
          (locate(root, id) as HTMLElement).click();
        } else if (step.type) {
          const { id, text } = step.type;
          fireEvent.input(locate(root, id) as Element, { target: { value: text } });
        } else if (step.pick) picked = step.pick;
        else if (step.set) set(step.set);
        else if (step.called) {
          const { callback, times, with: payload } = step.called;
          await waitFor(() => {
            const made = calls[callback] ?? [];
            if (times !== undefined) expect(made, callback).toHaveLength(times);
            if (payload !== undefined) expect(made.at(-1), callback).toEqual(payload);
          });
        } else throw new Error(`Unknown step ${JSON.stringify(step)}`);
      }
      expect(requests).toEqual(
        uiCase.exchanges.map(({ request }) => `${request.method} ${request.path}`),
      );
    });
});
