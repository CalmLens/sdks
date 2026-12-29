import "calmlens/elements";

export function mountStyledComments(container, { thread }) {
  const comments = document.createElement("calmlens-comments");
  comments.setAttribute("project-id", "proj_7Hq2Vn9Lx4Rt6Bp3Kw8M");
  comments.setAttribute("thread", thread);
  comments.classNames = { root: "discussion", comment: "discussion-post" };
  container.replaceChildren(comments);
}
