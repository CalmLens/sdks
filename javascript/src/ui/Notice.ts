/** Why a widget shows a notice in place of its content. */
export type NoticeTone = "loading" | "error" | "empty";

/** How each is announced: an empty widget is only read, as its content would be. */
export const NOTICE_ROLES: Partial<Record<NoticeTone, string>> = {
  loading: "status",
  error: "alert",
};
