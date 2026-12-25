import { afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { createReportDialog, type ReportDialogOptions } from "../src/ui";
import { WIDGET_BINDINGS } from "./widget-mount";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

const TEXT = {
  harassment: "r:harassment",
  other: "r:other",
  submit: "msg:submit",
  reasonRequired: "msg:reason",
  noteRequired: "msg:note",
  failed: "msg:failed",
  close: "msg:close",
};

const mountDialog = (options: ReportDialogOptions<string>) => {
  const root = document.body.appendChild(document.createElement("div"));
  const dialog = createReportDialog(root, { messages: TEXT, ...options });
  cleanups.push(() => {
    dialog.destroy();
    root.remove();
  });
  const element = root.querySelector("dialog") as HTMLDialogElement;
  return { root, dialog, element, screen: within(element) };
};
const submit = (screen: ReturnType<typeof within>) =>
  fireEvent.submit(screen.getByRole("button", { name: "msg:submit" }).closest("form") as Element);

describe("createReportDialog", () => {
  it("asks for a reason before sending, and moves to the reasons", () => {
    const onReport = mock(() => {});
    const { dialog, screen } = mountDialog({ onReport });
    dialog.show("asset_1");
    submit(screen);
    expect(screen.getByRole("alert").textContent).toBe("msg:reason");
    expect((document.activeElement as HTMLInputElement).type).toBe("radio");
    expect(onReport).not.toHaveBeenCalled();
  });

  it("asks for a note only for a reason that needs one", async () => {
    const onReport = mock(() => {});
    const { dialog, screen } = mountDialog({ onReport });
    dialog.show("asset_1");
    fireEvent.click(screen.getByRole("radio", { name: "r:other" }));
    submit(screen);
    expect(screen.getByRole("alert").textContent).toBe("msg:note");
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
    expect(onReport).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("radio", { name: "r:harassment" }));
    submit(screen);
    await waitFor(() =>
      expect(onReport).toHaveBeenCalledWith({
        reason: "harassment",
        note: "",
        subject: "asset_1",
      }),
    );
  });

  it("keeps the form when sending fails, and thanks the reader once it works", async () => {
    let works = false;
    const { dialog, element, screen } = mountDialog({
      onReport: () => (works ? Promise.resolve() : Promise.reject(undefined)),
    });
    dialog.show();
    fireEvent.click(screen.getByRole("radio", { name: "r:harassment" }));
    submit(screen);
    expect((await screen.findByRole("alert")).textContent).toBe("msg:failed");
    expect((screen.getByRole("radio", { name: "r:harassment" }) as HTMLInputElement).checked).toBe(
      true,
    );
    works = true;
    submit(screen);
    fireEvent.click(await screen.findByRole("button", { name: "msg:close" }));
    expect(element.open).toBe(false);
  });

  it("starts empty for the next report, and drops the answer to one that was closed", async () => {
    let finish = () => {};
    const { dialog, screen } = mountDialog({
      onReport: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    dialog.show("first");
    fireEvent.click(screen.getByRole("radio", { name: "r:harassment" }));
    submit(screen);
    dialog.close();
    dialog.show("second");
    finish();
    await Bun.sleep(5);
    const radio = screen.getByRole("radio", { name: "r:harassment" }) as HTMLInputElement;
    expect(radio.checked).toBe(false);
    screen.getByRole("button", { name: "msg:submit" });
  });

  it("offers your own reasons in place of the usual ones", () => {
    const { dialog, screen } = mountDialog({ reasons: [{ id: "a", label: "Reason A" }] });
    dialog.show();
    expect(screen.getAllByRole("radio")).toEqual([screen.getByRole("radio", { name: "Reason A" })]);
  });
});

for (const { name, mount } of WIDGET_BINDINGS) {
  it(`${name}: opens with \`open\` or \`show\`, and says when it closes`, async () => {
    const onClose = mock(() => {});
    const options = { onClose, open: false };
    const report = await mount("CalmLensReportDialog", options);
    cleanups.push(report.unmount);
    const dialog = report.container.querySelector("dialog") as HTMLDialogElement;
    expect(dialog.open).toBe(false);
    await report.update({ ...options, open: true });
    await waitFor(() => expect(dialog.open).toBe(true));
    await report.update({ ...options, open: false });
    await waitFor(() => expect(dialog.open).toBe(false));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    report.call("show", "asset_1");
    expect(dialog.open).toBe(true);
  });
}
