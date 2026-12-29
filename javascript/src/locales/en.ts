import { DEFAULT_CHAT_MESSAGES } from "../ui/chat/Messages";
import { DEFAULT_COMMENTS_MESSAGES } from "../ui/comments/Messages";
import { DEFAULT_COMPOSER_MESSAGES } from "../ui/composer/Messages";
import type { CalmLensLocale } from "../ui/Locale";
import { DEFAULT_MESSAGES } from "../ui/Messages";
import { DEFAULT_PAGE_STRIP_MESSAGES } from "../ui/pages/Messages";
import { DEFAULT_PHOTO_EDITOR_MESSAGES } from "../ui/photos/Messages";
import { DEFAULT_REVIEW_QUEUE_MESSAGES } from "../ui/queue/Messages";
import { DEFAULT_REPORT_MESSAGES } from "../ui/report/Messages";
import { DEFAULT_REVIEWS_MESSAGES } from "../ui/reviews/Messages";
import { DEFAULT_VIEWER_MESSAGES } from "../ui/viewers/ViewerMessages";

export const en: CalmLensLocale = {
  code: "en",
  dir: "ltr",
  uploader: { ...DEFAULT_MESSAGES },
  comments: { ...DEFAULT_COMMENTS_MESSAGES },
  reviews: { ...DEFAULT_REVIEWS_MESSAGES },
  composer: { ...DEFAULT_COMPOSER_MESSAGES },
  chat: { ...DEFAULT_CHAT_MESSAGES },
  report: { ...DEFAULT_REPORT_MESSAGES },
  photos: { ...DEFAULT_PHOTO_EDITOR_MESSAGES },
  queue: { ...DEFAULT_REVIEW_QUEUE_MESSAGES },
  pages: { ...DEFAULT_PAGE_STRIP_MESSAGES },
  viewer: { ...DEFAULT_VIEWER_MESSAGES },
};

export default en;
