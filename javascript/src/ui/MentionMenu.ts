// Pure query helpers and lightweight accessible autocomplete controller for `@mentions`
// in comment textareas. Race-safe for async search callbacks.

import { mountFloatingOverlay } from "./FloatingOverlay";
import type { MentionCandidate, MentionOptions } from "./RichText";

export interface MentionRange {
  readonly start: number;
  readonly end: number;
  readonly query: string;
}

/**
 * Finds the active `@query` ending at `caret` in `text`, or `null` when the caret is not inside
 * a mention token.
 */
export const findMentionQuery = (text: string, caret: number): MentionRange | null => {
  const clamped = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, clamped);
  const match = /(^|[\s(])@([a-zA-Z0-9._-]{0,32})$/.exec(before);
  if (!match) return null;
  const query = match[2] ?? "";
  const start = clamped - query.length - 1;
  return { start, end: clamped, query };
};

/** Replaces `range` in `text` with `@handle ` and returns the updated text and caret position. */
export const applyMentionReplacement = (
  text: string,
  range: MentionRange,
  handle: string,
): { text: string; caret: number } => {
  const inserted = `@${handle} `;
  const next = text.slice(0, range.start) + inserted + text.slice(range.end);
  return { text: next, caret: range.start + inserted.length };
};

/**
 * Attaches an accessible `@mention` listbox popup to a `<textarea>` without modifying its
 * owning component template. Safe to call repeatedly across renders.
 */
export const bindMentionMenu = (
  textarea: HTMLTextAreaElement,
  search: NonNullable<MentionOptions["search"]>,
  onReplace: (nextValue: string) => void,
): { destroy(): void } => {
  let activeRange: MentionRange | null = null;
  let candidates: MentionCandidate[] = [];
  let selectedIndex = 0;
  let requestId = 0;
  let stopFloat: (() => void) | undefined;
  const doc = textarea.ownerDocument;
  const list = doc.createElement("ul");
  list.setAttribute("data-cl-part", "mention-menu");
  list.setAttribute("role", "listbox");
  list.hidden = true;
  textarea.insertAdjacentElement("afterend", list);

  const close = () => {
    stopFloat?.();
    stopFloat = undefined;
    activeRange = null;
    candidates = [];
    selectedIndex = 0;
    list.hidden = true;
    list.replaceChildren();
    textarea.removeAttribute("aria-expanded");
  };

  const choose = (candidate: MentionCandidate) => {
    if (!activeRange) return;
    const { text, caret } = applyMentionReplacement(textarea.value, activeRange, candidate.handle);
    textarea.value = text;
    textarea.setSelectionRange(caret, caret);
    onReplace(text);
    close();
    textarea.focus();
  };

  const renderList = () => {
    if (!activeRange || candidates.length === 0) {
      stopFloat?.();
      stopFloat = undefined;
      list.hidden = true;
      list.replaceChildren();
      textarea.setAttribute("aria-expanded", "false");
      return;
    }
    const items = candidates.map((candidate, index) => {
      const li = doc.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("data-cl-part", "mention-option");
      li.setAttribute("aria-selected", String(index === selectedIndex));
      li.textContent =
        candidate.name && candidate.name !== candidate.handle
          ? `${candidate.name} (@${candidate.handle})`
          : `@${candidate.handle}`;
      li.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        choose(candidate);
      });
      return li;
    });
    list.replaceChildren(...items);
    list.hidden = false;
    textarea.setAttribute("aria-expanded", "true");
    if (!stopFloat) {
      stopFloat = mountFloatingOverlay(textarea, list, {
        placement: "bottom-start",
        offset: 4,
        padding: 8,
        matchWidth: true,
        isActive: () => Boolean(activeRange) && candidates.length > 0,
      });
    }
  };

  const onInput = () => {
    const caret = textarea.selectionStart ?? textarea.value.length;
    const range = findMentionQuery(textarea.value, caret);
    if (!range) {
      close();
      return;
    }
    activeRange = range;
    const ticket = ++requestId;
    Promise.resolve(search(range.query)).then(
      (results) => {
        if (ticket !== requestId || !activeRange) return;
        candidates = results.slice(0, 8);
        selectedIndex = 0;
        renderList();
      },
      () => {
        if (ticket === requestId) close();
      },
    );
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!activeRange || candidates.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      selectedIndex = (selectedIndex + 1) % candidates.length;
      renderList();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      selectedIndex = (selectedIndex - 1 + candidates.length) % candidates.length;
      renderList();
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      const chosen = candidates[selectedIndex];
      if (chosen) choose(chosen);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };

  const onBlur = () => {
    close();
  };

  textarea.addEventListener("input", onInput);
  textarea.addEventListener("keydown", onKeyDown);
  textarea.addEventListener("blur", onBlur);

  return {
    destroy() {
      ++requestId;
      stopFloat?.();
      stopFloat = undefined;
      textarea.removeEventListener("input", onInput);
      textarea.removeEventListener("keydown", onKeyDown);
      textarea.removeEventListener("blur", onBlur);
      list.remove();
    },
  };
};
