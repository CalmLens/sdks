import {
  COMMENTS_OPTION_NAMES,
  type CommentsInitialPage,
  type CommentsWidget,
  type CommentsWidgetOptions,
  createCommentsWidget,
  renderCommentsPreview,
} from "../ui/comments";
import { type HostedWidget, hostLoadedWidget } from "./Hosted";

export interface CommentsOptions extends CommentsWidgetOptions {
  /** The thread's first page, read on your server, for the HTML it sends. */
  initialPage?: CommentsInitialPage;
}
export type CommentsHandle = Pick<CommentsWidget, "reload">;

export const hostedComments: HostedWidget<CommentsOptions, CommentsHandle> =
  /* @__PURE__ */ hostLoadedWidget<CommentsOptions, CommentsWidget, CommentsHandle>({
    name: "comments",
    optionNames: COMMENTS_OPTION_NAMES,
    identity: ["projectId", "namespace", "thread", "sort"],
    methods: ["reload"],
    preview: ({ initialPage, ...options }) =>
      renderCommentsPreview(initialPage, options.messages, options),
    look: ({ initialPage }) => initialPage?.thread.settings,
    create: createCommentsWidget,
  });
