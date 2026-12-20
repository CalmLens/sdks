// `CalmLensReviews`: CalmLens Reviews for Vue 3.

import { defineComponent, h, onBeforeUnmount, onMounted, type PropType, ref, watch } from "vue";
import type {
  CommentsApiError,
  CommentsFetch,
  DiscussionThreadSort,
  RatingSummary,
  WidgetAuthor,
  WidgetPost,
} from "../ui/comments/Api";
import type { WidgetIcons } from "../ui/Icons";
import { mergeIcons } from "../ui/Icons";
import type { ReviewsMessages } from "../ui/reviews/Messages";
import { type ReviewsInitialPage, renderReviewsPreview } from "../ui/reviews/Preview";
import {
  createReviewsWidget,
  type ReviewsTokenSource,
  type ReviewsWidget,
  type ReviewsWidgetOptions,
} from "../ui/reviews/Widget";
import { useCalmLensProvided } from "../ui/VueContext";

const optional = <T>(type: PropType<T>) => ({ type, default: undefined });

export const CalmLensReviewsPreview = /* @__PURE__ */ defineComponent({
  name: "CalmLensReviewsPreview",
  props: {
    page: { type: Object as PropType<ReviewsInitialPage>, required: true as const },
    messages: /* @__PURE__ */ optional(Object as PropType<Partial<ReviewsMessages>>),
    icons: /* @__PURE__ */ optional(Object as PropType<WidgetIcons>),
  },
  setup(props) {
    return () =>
      h("div", {
        "data-cl-widget": "reviews",
        innerHTML: renderReviewsPreview(props.page, props.messages, props.icons),
      });
  },
});

export const CalmLensReviews = /* @__PURE__ */ defineComponent({
  name: "CalmLensReviews",
  inheritAttrs: false,
  props: {
    projectId: { type: String, required: true as const },
    thread: { type: String, required: true as const },
    namespace: String,
    initialPage: /* @__PURE__ */ optional(Object as PropType<ReviewsInitialPage>),
    url: /* @__PURE__ */ optional(String),
    title: /* @__PURE__ */ optional(String),
    token: { type: null as unknown as PropType<string | null>, default: undefined },
    getToken: /* @__PURE__ */ optional(Function as PropType<ReviewsTokenSource>),
    tokenUrl: /* @__PURE__ */ optional(String),
    sort: /* @__PURE__ */ optional(String as PropType<DiscussionThreadSort>),
    headingLevel: /* @__PURE__ */ optional(Number as PropType<1 | 2 | 3 | 4 | 5 | 6>),
    showTitle: { type: Boolean, default: true },
    allowReplies: { type: Boolean, default: true },
    baseUrl: /* @__PURE__ */ optional(String),
    origin: /* @__PURE__ */ optional(String),
    cdnBaseUrl: /* @__PURE__ */ optional(String),
    icons: /* @__PURE__ */ optional(Object as PropType<WidgetIcons>),
    messages: /* @__PURE__ */ optional(Object as PropType<Partial<ReviewsMessages>>),
    live: { type: Boolean, default: true },
    fetch: /* @__PURE__ */ optional(Function as PropType<CommentsFetch>),
    WebSocket: /* @__PURE__ */ optional(Function as PropType<typeof WebSocket>),
    createUploadClient: /* @__PURE__ */ optional(
      Function as PropType<NonNullable<ReviewsWidgetOptions["createUploadClient"]>>,
    ),
  },
  emits: {
    "review-posted": (_review: WidgetPost) => true,
    "summary-change": (_summary: RatingSummary) => true,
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
    let widget: ReviewsWidget | undefined;
    const options = (): ReviewsWidgetOptions => {
      const defaults = provided?.value;
      return {
        ...props,
        baseUrl: props.baseUrl ?? defaults?.baseUrl,
        cdnBaseUrl: props.cdnBaseUrl ?? defaults?.cdnBaseUrl,
        icons: mergeIcons(defaults?.icons, props.icons),
        onReviewPosted: (review) => emit("review-posted", review),
        onSummaryChange: (summary) => emit("summary-change", summary),
        onSessionChange: (author) => emit("session-change", author),
        onCountChange: (count) => emit("count-change", count),
        onLoadError: (error) => emit("load-error", error),
        onSignInRequest: () => emit("sign-in-request"),
      };
    };

    expose({
      reload: () => widget?.reload(),
      get element() {
        return root.value ?? null;
      },
    });

    onMounted(() => {
      if (root.value) {
        widget = createReviewsWidget(root.value, options(), () => {
          loaded.value = true;
        });
      }
    });
    watch(
      () => [
        props.projectId,
        props.thread,
        props.namespace,
        props.url,
        props.title,
        props.token,
        props.getToken,
        props.tokenUrl,
        props.sort,
        props.headingLevel,
        props.showTitle,
        props.allowReplies,
        props.baseUrl,
        props.origin,
        props.cdnBaseUrl,
        props.icons,
        props.messages,
        props.live,
        provided?.value,
      ],
      () => widget?.update(options()),
      { deep: true },
    );
    onBeforeUnmount(() => {
      widget?.destroy();
      widget = undefined;
    });

    return () => {
      const showing =
        !loaded.value &&
        initial.page &&
        initial.projectId === props.projectId &&
        initial.namespace === props.namespace &&
        initial.thread === props.thread &&
        initial.sort === props.sort;
      return [
        showing
          ? h(CalmLensReviewsPreview, {
              ...attrs,
              page: initial.page!,
              messages: props.messages,
              icons: props.icons,
            })
          : null,
        h("div", {
          ...attrs,
          ref: root,
          style: showing ? [attrs.style, { display: "none" }] : attrs.style,
        }),
      ];
    };
  },
});
