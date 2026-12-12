// `CalmLensComments`: CalmLens Comments for Vue. It mounts the shared widget from `calmlens/ui`
// into its element once it is in the page.

import { defineComponent, h, onBeforeUnmount, onMounted, type PropType, ref, watch } from "vue";
import type {
  Commenter,
  CommentSort,
  CommentsApiError,
  CommentsFetch,
  WidgetComment,
} from "../ui/comments/Api";
import type { CommentsMessages } from "../ui/comments/Messages";
import {
  type CommenterTokenSource,
  type CommentsWidget,
  type CommentsWidgetOptions,
  createCommentsWidget,
} from "../ui/comments/Widget";
import type { WidgetIcons } from "../ui/Icons";
import { type CommentsInitialPage, renderCommentsPreview } from "../ui/ServerPreview";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

/**
 * A page's comment thread: comments with their replies, the comment box, sign-in (with your
 * server's commenter `token` or `getToken`, or by email), likes, reports, live updates and the
 * commenter's own account. Emits `comment-posted`, `session-change`, `count-change`, `load-error`
 * and `sign-in-request`.
 */
export const CalmLensComments = defineComponent({
  name: "CalmLensComments",
  props: {
    /** The project's ID, `proj_…`. */
    project: { type: String, required: true as const },
    /** Your identifier for the page, such as an article ID. */
    thread: { type: String, required: true as const },
    namespace: String,
    initialPage: optional(Object as PropType<CommentsInitialPage>),
    url: optional(String),
    title: optional(String),
    token: optional(String),
    getToken: optional(Function as PropType<CommenterTokenSource>),
    sort: optional(String as PropType<CommentSort>),
    baseUrl: optional(String),
    cdnBaseUrl: optional(String),
    icons: optional(Object as PropType<WidgetIcons>),
    messages: optional(Object as PropType<Partial<CommentsMessages>>),
    live: { type: Boolean, default: true },
    fetch: optional(Function as PropType<CommentsFetch>),
    WebSocket: optional(Function as PropType<typeof WebSocket>),
    createUploadClient: optional(
      Function as PropType<NonNullable<CommentsWidgetOptions["createUploadClient"]>>,
    ),
  },
  emits: {
    "comment-posted": (_comment: WidgetComment) => true,
    "session-change": (_commenter: Commenter | null) => true,
    "count-change": (_count: number) => true,
    "load-error": (_error: CommentsApiError) => true,
    "sign-in-request": () => true,
  },
  setup(props, { emit }) {
    const root = ref<HTMLElement>();
    const initial = {
      project: props.project,
      namespace: props.namespace,
      thread: props.thread,
      sort: props.sort,
      page: props.initialPage,
    };
    const loaded = ref(false);
    let widget: CommentsWidget | undefined;
    const options = (): CommentsWidgetOptions => ({
      ...props,
      onCommentPosted: (comment) => emit("comment-posted", comment),
      onSessionChange: (commenter) => emit("session-change", commenter),
      onCountChange: (count) => emit("count-change", count),
      onLoadError: (error) => emit("load-error", error),
      onSignInRequest: () => emit("sign-in-request"),
    });
    onMounted(() => {
      widget = createCommentsWidget(root.value!, options(), () => {
        loaded.value = true;
      });
    });
    // The thread loads again only when the project, thread or sort changed.
    watch(
      () => ({ ...props }),
      () => widget?.update(options()),
    );
    onBeforeUnmount(() => {
      widget?.destroy();
      widget = undefined;
    });
    return () => {
      if (!initial.page) return h("div", { ref: root, class: "calmlens-comments" });
      const page =
        !loaded.value &&
        props.project === initial.project &&
        props.namespace === initial.namespace &&
        props.thread === initial.thread &&
        props.sort === initial.sort &&
        initial.page;
      return h("div", [
        page
          ? h("div", {
              class: "calmlens-comments",
              innerHTML: renderCommentsPreview(page, props.messages),
            })
          : null,
        h("div", {
          ref: root,
          class: "calmlens-comments",
          style: page ? { display: "none" } : undefined,
        }),
      ]);
    };
  },
});
