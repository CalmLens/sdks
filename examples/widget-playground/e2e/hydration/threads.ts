import { comment, PROJECT, page, session } from "../../../../javascript/ui-tests/comment-fixtures";

const own = { own: true, author: { id: "cmtr_me", name: "Grace", avatarUrl: null } };
const uploader = "upl_7Hq2Lm9Xp4Rt6Vb3Nc8K";
const entry = comment("first", { body: "Which lens did you use?" });
const thread = page([entry], null, [{ commentCount: 1 }]);
const empty = page([], null, [{ commentCount: 0 }]);
const picture = "https://cdn.calmlens.com/v1/assets/proj_8fK2mQx7Lp4NvB3tRz9Y/asset_1";

export const threads = {
  CommentsEmpty: empty,
  CommentsLoading: empty,
  CommentsError: empty,
  CommentsClosed: page([entry], null, [{ status: "closed", commentCount: 1 }]),
  CommentsSuspended: page([entry], null, [{ commentCount: 1 }], {
    status: "suspended",
    until: Date.UTC(2035, 0, 1),
  }),
  CommentsAccount: page([entry], null, [{ commentCount: 1 }, { avatarUploaderId: uploader }]),
  CommentsWrite: page([entry], null, [{ commentCount: 1 }, { attachmentUploaderId: uploader }]),
  CommentsOwn: page(
    [comment("mine", { ...own, body: "I used a 35mm lens.", editedAt: Date.UTC(2026, 11, 2) })],
    null,
    [{ commentCount: 1 }],
  ),
  CommentsModeration: page([
    comment("pending", { ...own, body: "Can I share my own photo?", status: "pending" }),
    comment("limited", { ...own, body: "My second photo is on my profile.", status: "limited" }),
    comment("removed", {
      body: null,
      status: "removed",
      replyCount: 1,
      replies: [
        comment("child", { parentId: "removed", depth: 1, body: "Thanks for the suggestion." }),
      ],
    }),
  ]),
  CommentsFeatured: page(
    [
      comment("feature", {
        body: `${"I took the first photo just before sunrise. ".repeat(16)}\n${"panorama".repeat(20)}`,
        featured: true,
        liked: true,
        likes: 197,
      }),
    ],
    null,
    [{ commentCount: 1 }],
  ),
  CommentsAttachments: page(
    [
      comment("media", {
        body: "Here are the still and the video.",
        attachments: [
          {
            type: "image",
            assetId: "picture",
            url: `${picture}/rendered`,
            previewUrl: `${picture}/preview`,
          },
          {
            type: "video",
            assetId: "clip",
            url: `${picture}_video/rendered`,
            previewUrl: `${picture}_video/preview`,
          },
        ],
      }),
    ],
    null,
    [{ commentCount: 1 }],
  ),
  CommentsPages: page([{ ...entry, replyCount: 1 }], "more", [{ commentCount: 3 }]),
  CommentsReport: thread,
  CommentsPost: thread,
  CommentsRejected: thread,
  CommentsOffline: thread,
};
export type Thread = keyof typeof threads;
const pending = () => new Promise<Response>(() => {});
export function threadProps(id: Thread) {
  const signed = !["CommentsEmpty", "CommentsLoading", "CommentsError", "CommentsClosed"].includes(
    id,
  );
  const initialPage = threads[id];
  // Each example owns its session so signing in cannot alter a neighbouring thread.
  const project = PROJECT.slice(0, -2) + String(Object.keys(threads).indexOf(id)).padStart(2, "0");
  return {
    baseUrl: "https://upload.invalid/v1",
    project,
    thread: id,
    live: false,
    ...(signed ? { token: "test" } : {}),
    ...(["CommentsLoading", "CommentsError"].includes(id) ? {} : { initialPage }),
    fetch: async (url: string, init?: RequestInit) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname.endsWith("/sessions/sso")) {
        const user = session();
        user.commenter.projectId = project;
        return Response.json(user);
      }
      if (id === "CommentsLoading") return pending();
      if (pathname.endsWith("/comment-attachments"))
        return Response.json({
          bundleId: "asset_bundle",
          uploaderId: uploader,
          tokens: ["test-token"],
          expiresAt: Date.now() + 60000,
        });
      if (id === "CommentsError" || (id === "CommentsOffline" && init?.method === "POST"))
        return Response.json({ code: "test/refusal" }, { status: 400 });
      if (
        pathname.endsWith("/sessions/email-code") ||
        pathname.endsWith("/reports") ||
        init?.method === "DELETE"
      )
        return Response.json({});
      if (init?.method === "POST") {
        if (id === "CommentsPost") return pending();
        return Response.json(comment("refused", { ...own, status: "removed", body: null }));
      }
      if (searchParams.has("parentId"))
        return Response.json(
          page([comment("reply", { parentId: "first", depth: 1, body: "A 35mm prime." })]),
        );
      if (searchParams.has("cursor"))
        return Response.json(page([comment("second", { body: "Beautiful colours!" })]));
      return Response.json(initialPage);
    },
  };
}
