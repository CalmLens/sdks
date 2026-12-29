import "calmlens/elements";
import { es } from "calmlens/locales/es";

export function mountSpanishComments(container, { thread }) {
  const comments = document.createElement("calmlens-comments");
  comments.setAttribute("project-id", "proj_7Hq2Vn9Lx4Rt6Bp3Kw8M");
  comments.setAttribute("thread", thread);
  comments.locale = es;
  container.replaceChildren(comments);
}
