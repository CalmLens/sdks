import { CalmLensComments } from "calmlens/react";

async function getToken(): Promise<string | null> {
  const response = await fetch("/api/client-token", { method: "POST" });
  return response.ok ? (await response.json()).token : null;
}

export function SignedInComments({ thread }: { thread: string }) {
  return (
    <CalmLensComments
      projectId="proj_7Hq2Vn9Lx4Rt6Bp3Kw8M"
      thread={thread}
      getToken={getToken}
      onSignInRequest={() => {
        location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
      }}
    />
  );
}
