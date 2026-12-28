/** The page strip's own text. Its `{placeholders}` are filled in when shown. */
export interface PageStripMessages {
  label: string;
  /** Names the pages that aren't kept. */
  leftOut: string;
  show: string;
  /** Names the handle a page is dragged by. */
  move: string;
  earlier: string;
  later: string;
  remove: string;
  add: string;
  /** Read out once a page has moved. */
  moved: string;
  removed: string;
  added: string;
  loading: string;
  failed: string;
  /** Opens the document again after it failed. */
  retry: string;
  [key: string]: string;
}

export const DEFAULT_PAGE_STRIP_MESSAGES: PageStripMessages = {
  label: "Pages",
  leftOut: "Left out",
  show: "Show page {page}",
  move: "Drag page {page}",
  earlier: "Move page {page} earlier",
  later: "Move page {page} later",
  remove: "Leave out page {page}",
  add: "Add page {page}",
  moved: "Page {page} is now {number} of {total}",
  removed: "Page {page} left out",
  added: "Page {page} added",
  loading: "Loading…",
  failed: "These pages can't be shown.",
  retry: "Try again",
};
