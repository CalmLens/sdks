"use client";

// The comments widget's pieces, for a layout of your own: `CalmLensComments.Root` and what goes in it.
import { COMMENTS_OPTION_NAMES, type WidgetPost } from "../ui/comments";
import {
  type CommentsRootOptions,
  type CommentsWidget,
  type CommentsWidgetState,
  createCommentsPieces,
  commentsPieces as preview,
} from "../ui/comments/Widget";
import { createWidgetPieces } from "../ui/ReactPieces";
import { commentSheets } from "../ui/ReactStyleSheets";

export interface CommentsItemProps {
  /** The comment it's for. Inside a list that draws each comment itself, it's that one. */
  comment?: WidgetPost;
}

type CommentsAction =
  | "post"
  | "edit"
  | "remove"
  | "like"
  | "report"
  | "setSort"
  | "loadMore"
  | "loadReplies"
  | "signIn"
  | "signOut"
  | "reload";

export type UseCalmLensCommentsResult = CommentsWidgetState & Pick<CommentsWidget, CommentsAction>;

const created = /* @__PURE__ */ (() => {
  const { Root, piece, list, useWidget } = createWidgetPieces<
    CommentsRootOptions,
    CommentsWidgetState,
    CommentsWidget,
    CommentsAction
  >({
    name: "comments",
    component: "CalmLensComments",
    optionNames: [...COMMENTS_OPTION_NAMES, "initialPage"],
    create: createCommentsPieces,
    preview,
    sheets: commentSheets,
    provide: ({ baseUrl, cdnBaseUrl }) => ({ baseUrl, cdnBaseUrl }),
    theme: ({ initialPage }) => initialPage?.thread.settings ?? {},
    actions: [
      "post",
      "edit",
      "remove",
      "like",
      "report",
      "setSort",
      "loadMore",
      "loadReplies",
      "signIn",
      "signOut",
      "reload",
    ],
  });
  const ofComment = {
    own: ["comment"] as const,
    keyOf: ({ comment }: CommentsItemProps) => {
      if (!comment)
        throw new Error("[calmlens] CalmLensComments.Item needs a comment, or a List around it");
      return comment;
    },
  };
  return {
    useWidget,
    pieces: {
      /** Runs the thread. It takes every option `CalmLensComments` does, and your layout. */
      Root,
      /** How many comments there are. */
      Title: piece("title", "Title", "h2"),
      /** The order, to choose. */
      Sort: piece("sort", "Sort", "select"),
      SignIn: piece("sign-in", "SignIn", "button"),
      /** Signs the reader in by email, once `SignIn` asks for it. */
      SignInForm: piece("sign-in-form", "SignInForm", "form"),
      /** The signed-in reader's button, and the menu it opens. */
      Account: piece("account", "Account", "div"),
      /** That the thread is loading, couldn't load, or is turned off. */
      Status: piece("status", "Status", "div"),
      /** Why the reader can't comment: they aren't signed in, can't post, or the thread is closed. */
      Notice: piece("notice", "Notice", "p"),
      /** The comment box, for a reader who can comment. */
      Composer: piece("composer", "Composer", "form"),
      /** The comments. Its child can be a function that draws each one with `Item`. */
      List: list<"ol", WidgetPost>("list", "List", "ol", {
        item: "comment",
        items: ({ comments }) => comments,
        idOf: ({ id }) => id,
      }),
      Empty: piece("empty", "Empty", "div"),
      LoadMore: piece("load-more", "LoadMore", "button"),
      /** A comment and its replies. */
      Item: piece<"li", CommentsItemProps>("item", "Item", "li", ofComment),
      /** A comment without its replies. */
      Comment: piece<"article", CommentsItemProps>("comment", "Comment", "article", ofComment),
      Avatar: piece<"img" | "span", CommentsItemProps>(
        "avatar",
        "Avatar",
        ({ comment }) => (comment?.author.avatarUrl ? "img" : "span"),
        ofComment,
      ),
      /** Who wrote it, or that it was removed or deleted. */
      Author: piece<"span", CommentsItemProps>("author", "Author", "span", ofComment),
      Time: piece<"time", CommentsItemProps>("time", "Time", "time", ofComment),
      Body: piece<"p", CommentsItemProps>("body", "Body", "p", ofComment),
      Attachments: piece<"div", CommentsItemProps>("attachments", "Attachments", "div", ofComment),
      /** What only its author is told: that it's held, shown to fewer people, or partly hidden. */
      Note: piece<"p", CommentsItemProps>("note", "Note", "p", ofComment),
      Like: piece<"button", CommentsItemProps>("like", "Like", "button", ofComment),
      Reply: piece<"button", CommentsItemProps>("reply", "Reply", "button", ofComment),
      /** The box for a reply, once `Reply` is pressed. */
      ReplyForm: piece<"form", CommentsItemProps>("reply-form", "ReplyForm", "form", ofComment),
      Edit: piece<"button", CommentsItemProps>("edit", "Edit", "button", ofComment),
      /** Takes the place of `Body`, once `Edit` is pressed. */
      EditForm: piece<"form", CommentsItemProps>("edit-form", "EditForm", "form", ofComment),
      Delete: piece<"button", CommentsItemProps>("delete", "Delete", "button", ofComment),
      /** Takes the place of `Delete`, once it's pressed. */
      ConfirmDelete: piece<"span", CommentsItemProps>(
        "confirm-delete",
        "ConfirmDelete",
        "span",
        ofComment,
      ),
      Report: piece<"button", CommentsItemProps>("report", "Report", "button", ofComment),
      /** Asks for a reason, once `Report` is pressed. */
      ReportForm: piece<"form", CommentsItemProps>("report-form", "ReportForm", "form", ofComment),
      /** A comment's replies, which are comments too. Its child can be a function, as `List`'s. */
      Replies: list<"ol", WidgetPost, CommentsItemProps>("replies", "Replies", "ol", {
        ...ofComment,
        item: "comment",
        items: (_state, { comment }) => comment?.replies ?? [],
        idOf: ({ id }) => id,
      }),
      LoadReplies: piece<"button", CommentsItemProps>(
        "load-replies",
        "LoadReplies",
        "button",
        ofComment,
      ),
      /** What went wrong with a comment, or outside one, with signing in or loading more. */
      Error: piece<"p", CommentsItemProps>("error", "Error", "p", {
        own: ["comment"],
        keyOf: ({ comment }) => comment,
      }),
      /** The link to CalmLens, on a project that shows it. */
      Branding: piece("branding", "Branding", "p"),
    },
  };
})();

export const commentsPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the thread around it shows, and what can be done with it, for elements of your own. Use it
 * inside `CalmLensComments.Root`.
 */
export const useCalmLensComments = (): UseCalmLensCommentsResult =>
  created.useWidget("useCalmLensComments");
