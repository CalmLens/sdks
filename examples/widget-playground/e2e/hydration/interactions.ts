import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page } from "@playwright/test";
import type { extra } from "./widgets";

// Large scroll offsets change how the browser rounds antialiased edges.
// Place the fixture at the same viewport origin for every capture without remounting it.
export async function frame(root: Locator) {
  await root.evaluate((node) => {
    const prior = document.querySelector<HTMLElement>("section[data-active]");
    if (prior && prior !== node) {
      prior.style.removeProperty("order");
      delete prior.dataset.active;
    }
    const target = node as HTMLElement;
    target.dataset.active = "";
    target.style.order = "-1";
    window.scrollTo(0, 0);
  });
}

// Chromium can capture a widget that has just redrawn before it has painted it, as a blank box.
// Capture until two in a row are the same, so only what stays on the screen is compared. The other
// browsers need one capture, and WebKit can leave a focus ring out of the later ones.
async function settled(root: Locator) {
  let last = await root.screenshot({ animations: "disabled" });
  if (root.page().context().browser()?.browserType().name() !== "chromium") return last;
  for (let attempt = 0; attempt < 10; attempt++) {
    await root.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    const next = await root.screenshot({ animations: "disabled" });
    if (next.equals(last)) break;
    last = next;
  }
  return last;
}

export async function captureStates(page: Page, shots: Map<string, Buffer>) {
  const root = (id: string) => page.locator(`#${id}`);
  const button = (el: Locator, name: string) => el.getByRole("button", { name, exact: true });
  const show = async (id: string, name: string, ready: Locator) => {
    const el = root(id);
    await frame(el);
    await expect(ready).toBeVisible();
    await page.mouse.move(0, 0);
    shots.set(name, await settled(el));
  };
  const read = async (id: keyof typeof extra, text: string) =>
    show(id, id, root(id).getByText(text, { exact: false }).first());
  await show("CommentsEmpty", "CommentsEmpty", button(root("CommentsEmpty"), "Sign in"));
  await read("CommentsLoading", "Loading comments");
  await read("CommentsError", "couldn't be loaded");
  await read("CommentsClosed", "Comments are closed");
  await read("CommentsSuspended", "until");
  await read("CommentsModeration", "Only you can see");
  await read("CommentsFeatured", "Featured");
  const media = root("CommentsAttachments");
  await frame(media);
  const picture = media.getByRole("img", { name: "Picture" });
  await expect
    .poll(() =>
      picture.evaluate(
        (e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0,
      ),
    )
    .toBe(true);
  await picture.evaluate((e) => (e as HTMLImageElement).decode());
  // Wait for the video metadata as well as the adjacent image to settle before capturing the row.
  const clip = media.locator("video");
  await expect
    .poll(() => clip.evaluate((node) => (node as HTMLVideoElement).readyState))
    .toBeGreaterThanOrEqual(1);
  // Chromium can retain the first, partially painted thumbnail at the rounded
  // corners. Repaint the fixture with both media sources decoded.
  await media.evaluate(async (node) => {
    const section = node as HTMLElement;
    section.style.visibility = "hidden";
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    section.style.removeProperty("visibility");
  });
  await show("CommentsAttachments", "CommentsAttachments", clip);
  const empty = root("CommentsEmpty");
  await button(empty, "Sign in").click();
  const email = empty.getByRole("textbox", { name: "Email address" });
  await email.fill("reader@example.com");
  await show("CommentsEmpty", "CommentsSignIn", email);
  await button(empty, "Email me a code").click();
  await show("CommentsEmpty", "CommentsVerify", empty.getByLabel("Code", { exact: true }));
  const account = root("CommentsAccount");
  await button(account, "Your account").click();
  await show("CommentsAccount", "CommentsAccount", button(account, "Sign out"));
  await button(account, "Delete my account").click();
  await show("CommentsAccount", "CommentsProfile", button(account, "Cancel"));
  const write = root("CommentsWrite");
  await write
    .getByRole("textbox")
    .fill(
      "I took this just after sunrise.\n\nThe light changed in seconds. Has anyone tried shooting from the other side of the lake?",
    );
  await show("CommentsWrite", "CommentsWrite", button(write, "Post"));
  const file = write.locator('input[type="file"]').last();
  await file.setInputFiles({
    name: "sunrise.png",
    mimeType: "image/png",
    buffer: await readFile(new URL("./bars.png", import.meta.url)),
  });
  const remove = button(write, "Remove sunrise.png");
  await expect(remove).toBeEnabled();
  const uploading = write.getByRole("status").filter({ hasText: "Uploading your files…" });
  await expect(uploading).toHaveCount(1);
  await show("CommentsWrite", "CommentsUploading", remove);
  await remove.click();
  await expect(uploading).toHaveCount(0);
  const own = root("CommentsOwn");
  await button(own, "Edit").click();
  await show("CommentsOwn", "CommentsEdit", button(own, "Save"));
  await button(own, "Cancel").click();
  await button(own, "Delete").click();
  await show("CommentsOwn", "CommentsDelete", own.getByRole("group", { name: "Delete" }));
  await own.getByRole("group", { name: "Delete" }).getByRole("button", { name: "Delete" }).click();
  await show(
    "CommentsOwn",
    "CommentsDeleted",
    own.getByText(/Your comment was deleted|No comments yet/).first(),
  );
  const report = root("CommentsReport");
  await button(report, "More actions").click();
  await button(report, "Report").click();
  await report.getByRole("textbox", { name: /moderator/ }).fill("This is an unsolicited advert.");
  await show("CommentsReport", "CommentsReport", button(report, "Send report"));
  await button(report, "Send report").click();
  await show("CommentsReport", "CommentsReported", report.getByText(/moderator will take/).first());
  const pages = root("CommentsPages");
  await show("CommentsPages", "CommentsPages", button(pages, "Show more comments"));
  await button(pages, "Show 1 more reply").click();
  await button(pages, "Show more comments").click();
  await show("CommentsPages", "CommentsExpanded", pages.getByText("Beautiful colours!"));
  await button(pages, "Reply").first().click();
  const reply = pages.getByRole("textbox", { name: /Reply to/ });
  await reply.fill("I used a prime lens.");
  await show("CommentsPages", "CommentsReply", reply);
  for (const [id, text] of [
    ["CommentsPost", "Posting…"],
    ["CommentsRejected", "wasn't posted"],
    ["CommentsOffline", "try again"],
  ] as const) {
    const form = root(id);
    await form.getByRole("textbox").fill("Is this photo available as a print?");
    await button(form, "Post").click();
    if (id === "CommentsPost") {
      const posting = button(form, text);
      await expect(posting).toBeDisabled();
      await expect(posting).toHaveAttribute("aria-busy", "true");
      await show(id, id, posting);
    } else await read(id, text);
  }
  await read("PickerEmpty", "no files here");
  await read("PickerLoading", "Loading");
  await show("PickerError", "PickerError", button(root("PickerError"), "Retry"));
  const picker = root("CalmLensMediaPicker");
  await picker.getByRole("option").first().click();
  await show(
    "CalmLensMediaPicker",
    "PickerSelected",
    picker.getByRole("option", { selected: true }),
  );
  await button(picker, "Studio").click();
  await expect(picker.getByRole("option")).toHaveCount(1);
  await show("CalmLensMediaPicker", "PickerFolder", picker.getByRole("option"));
  const search = picker.getByRole("searchbox");
  await search.fill("Missing");
  await show("CalmLensMediaPicker", "PickerNoMatches", picker.getByText(/No files match/));
  await search.fill("Garden");
  await show("CalmLensMediaPicker", "PickerSearch", picker.getByRole("option"));
  const batch = root("UploadBatch");
  const drop = batch.getByText("Click to upload or drag and drop");
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
  await drop.dispatchEvent("dragover", { dataTransfer });
  await show("UploadBatch", "UploadDrag", batch.getByText("Drop to upload"));
  await batch.getByText("Drop to upload").dispatchEvent("dragleave", { dataTransfer });
  await dataTransfer.dispose();
  await batch
    .locator('input[type="file"]')
    .first()
    .setInputFiles(
      ["allowed", "pending", "age-restricted", "blocked"].map((status) => ({
        name: `${status}.${"photography-studio-".repeat(4)}txt`,
        mimeType: "text/plain",
        buffer: Buffer.from("text"),
      })),
    );
  await show("UploadBatch", "UploadBatch", batch.getByText(/community guidelines/));
  const upload = root("CalmLensUploader");
  await button(upload, "Retry upload").click();
  await expect(upload.getByRole("progressbar")).toHaveAttribute("value", "50");
  await button(upload, "Cancel Studio.txt").click();
  await show("CalmLensUploader", "UploadCancelled", upload.getByText("Cancelled."));
  await read("TextLong", "From the studio");
  await read("TextLoading", "Loading");
  await read("TextError", "can't be shown");
  await read("SheetLoading", "Loading");
  await read("SheetError", "can't be shown");
  await read("SheetLarge", "Order 1");
  const sheet = root("SheetLarge");
  await button(sheet, "Next rows").click();
  await show("SheetLarge", "SheetNext", sheet.getByText("Order 6", { exact: true }));
  await sheet.getByRole("tab", { name: "Stock" }).click();
  await show("SheetLarge", "SheetTab", sheet.getByText("Paper", { exact: true }));
  await read("DocumentLoading", "Loading");
  const pdf = root("DocumentPages");
  await show("DocumentPages", "DocumentPages", pdf.getByText("Page 1 of 2"));
  await button(pdf, "Next page").click();
  await show("DocumentPages", "DocumentNext", pdf.getByText("Page 2 of 2"));
  await button(pdf, "Zoom in").click();
  await show(
    "DocumentPages",
    "DocumentZoom",
    pdf.locator('[data-cl-part="viewer-text-layer"]').getByText("Second page"),
  );
  await read("AssetError", "Unavailable");
  const video = root("CalmLensVideo").locator("video");
  await frame(root("CalmLensVideo"));
  await video.evaluate(async (node) => {
    const el = node as HTMLVideoElement;
    el.muted = true;
    const presented = new Promise<void>((resolve) => el.requestVideoFrameCallback(() => resolve()));
    await el.play();
    await presented;
    el.pause();
  });
  await show("CalmLensVideo", "VideoFrame", video);
}

// Stalled and failed loads have a stable native preview. A renewed URL only exists on the client.
export async function captureMedia(page: Page, shots: Map<string, Buffer>, server: boolean) {
  for (const id of [
    "ImageLoading",
    "ImageError",
    "VideoBuffering",
    "VideoError",
    "AssetRecovered",
  ] as const) {
    if (server && id === "AssetRecovered") continue;
    const root = page.locator(`#${id}`);
    await frame(root);
    const el = root.locator(id.startsWith("Video") ? "video" : "img").last();
    await expect(el).toBeVisible();
    await expect
      .poll(
        () =>
          el.evaluate((node) => {
            if (node instanceof HTMLVideoElement)
              return node.error ? "error" : node.readyState === 0 ? "waiting" : "ready";
            const img = node as HTMLImageElement;
            return !img.complete
              ? "waiting"
              : !img.naturalWidth
                ? "error"
                : img.currentSrc.includes("_refreshed")
                  ? "refreshed"
                  : "ready";
          }),
        { message: id },
      )
      .toBe(id.endsWith("Error") ? "error" : id === "AssetRecovered" ? "refreshed" : "waiting");
    shots.set(id, await root.screenshot({ caret: "initial" }));
  }
}
