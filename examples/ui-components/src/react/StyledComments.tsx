import { CalmLensComments } from "calmlens/react";

export function StyledComments({ thread }: { thread: string }) {
  return (
    <CalmLensComments
      projectId="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
      thread={thread}
      classNames={{ root: "discussion", comment: "discussion-post" }}
    />
  );
}
