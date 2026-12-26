import "calmlens/elements";

// Your server answers POST /api/posts by moderating the text, then publishing the post.
async function publish({ text, attachments }) {
  const response = await fetch("/api/posts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, attachments }),
  });
  if (!response.ok) throw new Error("Your post couldn't be published. Try again.");
}

export function addComposer(container) {
  const composer = document.createElement("calmlens-composer");
  composer.uploaderId = "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P";
  composer.tokenUrl = "/api/upload-token";
  composer.placeholder = "Write a post...";
  composer.onSubmit = publish;
  container.append(composer);
}
