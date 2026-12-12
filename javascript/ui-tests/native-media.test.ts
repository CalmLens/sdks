import { afterEach, expect, it } from "bun:test";
import { fireEvent, within } from "@testing-library/dom";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  CalmLensMediaPicker,
  CalmLensSpreadsheetViewer,
  CalmLensVideo,
  type MediaPlayerSource,
} from "../src/react-native";

let dispose: (() => void) | undefined;
afterEach(() => dispose?.());
function show(element: React.ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  flushSync(() => root.render(element));
  dispose = () => {
    root.unmount();
    host.remove();
  };
  return within(host);
}

it("carries selected assets across native picker folders and enforces the selection limit", async () => {
  const selected: string[][] = [];
  const item = (id: string) => ({
    id,
    name: id,
    mimeType: "image/png",
    kind: "image",
    size: 5,
    width: 32,
    height: 32,
    folder: "/",
    createdAt: 1,
    url: `https://example.org/${id}`,
    previewUrl: null,
    altText: null,
  });
  const screen = show(
    createElement(CalmLensMediaPicker, {
      site: "site_example",
      multiple: true,
      maxSelected: 2,
      token: "test",
      messages: { pickerSelect: "choose" },
      fetch: async (url) =>
        new Response(
          JSON.stringify(
            new URL(url).searchParams.get("folder") === "/cats"
              ? { items: [item("bob"), item("kit")], folders: [], nextCursor: null }
              : {
                  items: [item("ada")],
                  folders: [{ path: "/cats", name: "cats" }],
                  nextCursor: null,
                },
          ),
        ),
      onSelect: (items) => selected.push(items.map((i) => i.id)),
    }),
  );
  fireEvent.click(await screen.findByRole("checkbox", { name: "ada" }));
  fireEvent.click(screen.getByRole("button", { name: "cats" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: "bob" }));
  await screen.findByRole("checkbox", { name: "bob", checked: true });
  fireEvent.click(screen.getByRole("checkbox", { name: "kit" }));
  fireEvent.click(screen.getByRole("button", { name: "choose" }));
  expect(selected).toEqual([["ada", "bob"]]);
});

it("pages native spreadsheet rows and resets to the first row of a new sheet", async () => {
  const screen = show(
    createElement(CalmLensSpreadsheetViewer, {
      text: '# Sheet "One"\nRow 1: A=Apples\nRow 2: A=Pears\n# Sheet "Two"\nRow 1: A=Plums',
      pageSize: 1,
      messages: { nextRows: "forward" },
    }),
  );
  expect(screen.queryByText("Pears")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "forward" }));
  await screen.findByText("Pears");
  expect(screen.queryByText("Apples")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Two" }));
  await screen.findByText("Plums");
  expect(screen.queryByText("Pears")).toBeNull();
});

it("falls back to the native video file with the player's position after an HLS error", () => {
  const sources: MediaPlayerSource[] = [];
  show(
    createElement(CalmLensVideo, {
      src: "https://cdn.calmlens.com/v1/assets/demo/movie",
      renderPlayer: (source) => {
        sources.push(source);
        return null;
      },
    }),
  );
  expect(sources[0].streaming).toBe(true);
  flushSync(() => sources[0].onError({ position: 7, playing: true }));
  expect(sources.at(-1)).toMatchObject({
    streaming: false,
    resumeFrom: { position: 7, playing: true },
  });
  expect(sources.at(-1)?.src).not.toBe(sources[0].src);
});
