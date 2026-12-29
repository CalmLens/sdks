import { CalmLensComments } from "calmlens/react";

export function ArticleMentions({ thread }: { thread: string }) {
  return (
    <CalmLensComments
      projectId="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
      thread={thread}
      mentions={{
        search: async (query) => (await fetch(`/api/people?q=${encodeURIComponent(query)}`)).json(),
        getUrl: (handle) => `/people/${handle}`,
      }}
    />
  );
}
