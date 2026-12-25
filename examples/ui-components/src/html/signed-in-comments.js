import "calmlens/elements";

export function mountSignedInComments(container, { thread }) {
  const comments = document.createElement("calmlens-comments");
  comments.setAttribute("project-id", "proj_7Hq2Vn9Lx4Rt6Bp3Kw8M");
  comments.setAttribute("thread", thread);
  comments.getToken = async () => {
    const response = await fetch("/api/client-token", { method: "POST" });
    return response.ok ? (await response.json()).token : null;
  };
  comments.addEventListener("calmlens-sign-in-request", () => {
    location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
  });
  container.replaceChildren(comments);
}
