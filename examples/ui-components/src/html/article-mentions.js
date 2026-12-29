import "calmlens/elements";

export function mountArticleMentions(container, { thread }) {
  const comments = document.createElement("calmlens-comments");
  comments.setAttribute("project-id", "proj_7Hq2Vn9Lx4Rt6Bp3Kw8M");
  comments.setAttribute("thread", thread);
  comments.mentions = {
    search: async (query) => (await fetch(`/api/people?q=${encodeURIComponent(query)}`)).json(),
    getUrl: (handle) => `/people/${handle}`,
  };
  container.replaceChildren(comments);
}
