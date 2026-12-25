import { CalmLensComments, type CommentsInitialPage } from "calmlens/react";

export function ArticleCommentsSsr({
  projectId,
  thread,
  initialPage,
}: {
  projectId: string;
  thread: string;
  initialPage: CommentsInitialPage;
}) {
  return (
    <CalmLensComments
      projectId={projectId}
      thread={thread}
      sort="newest"
      initialPage={initialPage}
    />
  );
}
