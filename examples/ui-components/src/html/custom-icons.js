import "calmlens/elements";

const icons = {
  attach: "M12 4v16M4 12h16",
  remove: "M7 7l10 10M17 7L7 17",
};

export function mountCustomIconWidgets(container, { projectId, articleId, uploaderId }) {
  const comments = document.createElement("calmlens-comments");
  comments.setAttribute("project-id", projectId);
  comments.setAttribute("thread", articleId);
  comments.icons = icons;

  const uploader = document.createElement("calmlens-uploader");
  uploader.setAttribute("uploader-id", uploaderId);
  uploader.icons = icons;

  container.replaceChildren(comments, uploader);
}
