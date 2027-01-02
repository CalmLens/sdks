// `CalmLensComments`: CalmLens Comments for Vue. It mounts the shared widget from `calmlens/ui`
// into its element once it is in the page.

import { defineComponent, h, onBeforeUnmount, onMounted, type PropType, ref, watch } from "vue";
import { mergeClassNames, type WidgetClassNames } from "../ui/ClassNames";
import type {
  CommentsApiError,
  CommentsFetch,
  DiscussionSort,
  PagePassSource,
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
import type { WidgetLoading } from "../ui/LazyMount";
import type { LocaleInput } from "../ui/Locale";
import {
  type CommentsInitialPage,
  type CommentsPreviewOptions,
  renderCommentsPreview,
} from "../ui/ServerPreview";
import { serverTheme } from "../ui/ServerTheme";
import { toTrustedHtml } from "../ui/TrustedHtml";
import { useCalmLensProvided } from "../ui/VueContext";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

/** The public, read-only part of a thread. No browser or API access required. */
export const CalmLensCommentsPreview = /* @__PURE__ */ defineComponent({
  name: "CalmLensCommentsPreview",
  props: {
    /** Without one, it says it's loading. */
    page: /* @__PURE__ */ optional(Object as PropType<CommentsInitialPage>),
    messages: /* @__PURE__ */ optional(Object as PropType<Partial<CommentsMessages>>),
    /** The widget's other options, such as its icons and heading level. */
    options: /* @__PURE__ */ optional(Object as PropType<CommentsPreviewOptions>),
  },
  setup(props) {
    return () =>
      h("div", {
        "data-cl-widget": "comments",
        ...serverTheme(props.page?.thread.settings ?? {}),
        innerHTML: toTrustedHtml(renderCommentsPreview(props.page, props.messages, props.options)),
      });
  },
});

/**
 * A page's comment thread: comments with their replies, the comment box, sign-in (with your
 * server's commenter `token` or `getToken`, or by email), likes, reports, live updates and the
 * commenter's own account. Emits `comment-posted`, `session-change`, `count-change`, `load-error`
 * and `sign-in-request`.
 */
export const CalmLensComments = /* @__PURE__ */ defineComponent({
  name: "CalmLensComments",
  inheritAttrs: false,
  props: {
    /** The project's ID, `proj_…`. */
    projectId: { type: String, required: true as const },
    /** Your identifier for the page, such as an article ID. */
    thread: { type: String, required: true as const },
    namespace: String,
    initialPage: /* @__PURE__ */ optional(Object as PropType<CommentsInitialPage>),
    url: /* @__PURE__ */ optional(String),
    title: /* @__PURE__ */ optional(String),
    token: { type: null as unknown as PropType<string | null>, default: undefined },
    getToken: /* @__PURE__ */ optional(Function as PropType<ClientTokenSource>),
    tokenUrl: /* @__PURE__ */ optional(String),
    pagePass: /* @__PURE__ */ optional([String, Function] as PropType<PagePassSource>),
    sort: /* @__PURE__ */ optional(String as PropType<DiscussionSort>),
    headingLevel: /* @__PURE__ */ optional(Number as PropType<1 | 2 | 3 | 4 | 5 | 6>),
    baseUrl: /* @__PURE__ */ optional(String),
    origin: /* @__PURE__ */ optional(String),
    cdnBaseUrl: /* @__PURE__ */ optional(String),
    icons: /* @__PURE__ */ optional(Object as PropType<WidgetIcons>),
    classNames: /* @__PURE__ */ optional(Object as PropType<WidgetClassNames>),
    locale: { type: null as unknown as PropType<LocaleInput>, default: undefined },
    loading: /* @__PURE__ */ optional(String as PropType<WidgetLoading>),
    markdown: { type: Boolean, default: true },
    mentions: /* @__PURE__ */ optional(Object as PropType<CommentsWidgetOptions["mentions"]>),
    messages: /* @__PURE__ */ optional(Object as PropType<Partial<CommentsMessages>>),
    live: { type: Boolean, default: true },
    fetch: /* @__PURE__ */ optional(Function as PropType<CommentsFetch>),
    WebSocket: /* @__PURE__ */ optional(Function as PropType<typeof WebSocket>),
    createUploadClient: /* @__PURE__ */ optional(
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
        classNames: mergeClassNames(defaults?.classNames, props.classNames),
        locale: props.locale ?? defaults?.locale,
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
      const showing =
        !loaded.value &&
        props.projectId === initial.projectId &&
        props.namespace === initial.namespace &&
        props.thread === initial.thread &&
        props.sort === initial.sort;
      return [
        showing
          ? h(CalmLensCommentsPreview, {
              page: initial.page,
              messages: props.messages,
              options: options(),
            })
          : null,
        h("div", {
          ...attrs,
          ref: root,
          "data-cl-widget": "comments",
          style: showing ? [attrs.style, { display: "none" }] : attrs.style,
        }),
      ];
    };
  },
});
