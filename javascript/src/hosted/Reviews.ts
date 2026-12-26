import {
  createReviewsWidget,
  REVIEWS_OPTION_NAMES,
  type ReviewsInitialPage,
  type ReviewsWidget,
  type ReviewsWidgetOptions,
  renderReviewsPreview,
} from "../ui/reviews";
import { type HostedWidget, hostLoadedWidget } from "./Hosted";

export interface ReviewsOptions extends ReviewsWidgetOptions {
  /** The thread's first page, read on your server, for the HTML it sends. */
  initialPage?: ReviewsInitialPage;
}
export type ReviewsHandle = Pick<ReviewsWidget, "reload">;

export const hostedReviews: HostedWidget<ReviewsOptions, ReviewsHandle> =
  /* @__PURE__ */ hostLoadedWidget<ReviewsOptions, ReviewsWidget, ReviewsHandle>({
    name: "reviews",
    optionNames: REVIEWS_OPTION_NAMES,
    identity: ["projectId", "namespace", "thread", "sort"],
    methods: ["reload"],
    preview: ({ initialPage, ...options }) =>
      renderReviewsPreview(initialPage, options.messages, options.icons, options),
    look: ({ initialPage }) => initialPage?.thread.settings,
    create: createReviewsWidget,
  });
