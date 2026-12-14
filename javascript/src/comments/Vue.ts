// `CalmLensComments`: CalmLens Comments for Vue. It mounts the shared widget from `calmlens/ui`
// into its element once it is in the page.

import { defineComponent, h, onBeforeUnmount, onMounted, type PropType, ref, watch } from "vue";
import type {
  CommentsApiError,
  CommentsFetch,
  DiscussionSort,
  WidgetAuthor,
  WidgetPost,
} from "../ui/comments/Api";
import type { CommentsMessages } from "../ui/comments/Messages";
import {
  type ClientTokenSource,
  type CommentsWidget,
  type CommentsWidgetOptions,
  createCommentsWidget,
} from "../ui/comments/Widget";
import type { WidgetIcons } from "../ui/Icons";
import { mergeIcons } from "../ui/Icons";
import { type CommentsInitialPage, renderCommentsPreview } from "../ui/ServerPreview";
import { useCalmLensProvided } from "../ui/VueContext";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

/** The public, read-only part of a thread. No browser or API access required. */
export const CalmLensCommentsPreview = defineComponent({
  name: "CalmLensCommentsPreview",
  props: {
    page: { type: Object as PropType<CommentsInitialPage>, required: true as const },
    messages: optional(Object as PropType<Partial<CommentsMessages>>),
  },
  setup(props) {
    return () =>
      h("div", {
        "data-cl-widget": "comments",
        innerHTML: renderCommentsPreview(props.page, props.messages),
      });
  },
});

/**
 * A page's comment thread: comments with their replies, the comment box, sign-in (with your
 * server's commenter `token` or `getToken`, or by email), likes, reports, live updates and the
 * commenter's own account. Emits `comment-posted`, `session-change`, `count-change`, `load-error`
 * and `sign-in-request`.
 */
export const CalmLensComments = defineComponent({
  name: "CalmLensComments",
  inheritAttrs: false,
  props: {
    /** The project's ID, `proj_…`. */
    projectId: { type: String, required: true as const },
    /** Your identifier for the page, such as an article ID. */
    thread: { type: String, required: true as const },
    namespace: String,
    initialPage: optional(Object as PropType<CommentsInitialPage>),
    url: optional(String),
    title: optional(String),
    token: optional(String),
    getToken: optional(Function as PropType<ClientTokenSource>),
    tokenUrl: optional(String),
    sort: optional(String as PropType<DiscussionSort>),
    headingLevel: optional(Number as PropType<1 | 2 | 3 | 4 | 5 | 6>),
    baseUrl: optional(String),
    origin: optional(String),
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
    "comment-posted": (_comment: WidgetPost) => true,
    "session-change": (_author: WidgetAuthor | null) => true,
    "count-change": (_count: number) => true,
    "load-error": (_error: CommentsApiError) => true,
    "sign-in-request": () => true,
  },
  setup(props, { emit, attrs, expose }) {
    const provided = useCalmLensProvided();
    const root = ref<HTMLElement>();
    const initial = {
      projectId: props.projectId,
      namespace: props.namespace,
      thread: props.thread,
      sort: props.sort,
      page: props.initialPage,
    };
    const loaded = ref(false);
    let widget: CommentsWidget | undefined;
    const options = (): CommentsWidgetOptions => {
      const defaults = provided?.value;
      return {
        ...props,
        baseUrl: props.baseUrl ?? defaults?.baseUrl,
        cdnBaseUrl: props.cdnBaseUrl ?? defaults?.cdnBaseUrl,
        icons: mergeIcons(defaults?.icons, props.icons),
        onCommentPosted: (comment) => emit("comment-posted", comment),
        onSessionChange: (author) => emit("session-change", author),
        onCountChange: (count) => emit("count-change", count),
        onLoadError: (error) => emit("load-error", error),
        onSignInRequest: () => emit("sign-in-request"),
      };
    };
    onMounted(() => {
      widget = createCommentsWidget(root.value!, options(), () => {
        loaded.value = true;
      });
    });
    // The thread loads again only when the project, thread or sort changed.
    watch(
      () => [props, provided?.value] as const,
      () => widget?.update(options()),
      { deep: true },
    );
    onBeforeUnmount(() => {
      widget?.destroy();
      widget = undefined;
    });
    expose({
      element: root,
      reload: () => widget?.reload(),
    });
    return () => {
      const page =
        initial.page &&
        !loaded.value &&
        props.projectId === initial.projectId &&
        props.namespace === initial.namespace &&
        props.thread === initial.thread &&
        props.sort === initial.sort
          ? initial.page
          : undefined;
      return [
        page ? h(CalmLensCommentsPreview, { page, messages: props.messages }) : null,
        h("div", {
          ...attrs,
          ref: root,
          "data-cl-widget": "comments",
          style: page ? [attrs.style, { display: "none" }] : attrs.style,
        }),
      ];
    };
  },
});
