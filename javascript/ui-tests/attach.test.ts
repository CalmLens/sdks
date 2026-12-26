import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { waitFor } from "@testing-library/dom";
import * as ui from "../src/ui";
import { ASSET, FIXTURES, TOKEN } from "./attach-fixtures";

const rendered = Bun.spawnSync({
  cmd: [process.execPath, "run", "./attach-server.ts"],
  cwd: import.meta.dir,
  stdout: "pipe",
  stderr: "pipe",
});
if (rendered.exitCode) throw Error(rendered.stderr.toString());
const SERVER_HTML = JSON.parse(rendered.stdout.toString()) as Record<string, string>;

let parent: HTMLElement;
const originalFetch = globalThis.fetch;
beforeEach(() => {
  parent = document.body.appendChild(document.createElement("div"));
  globalThis.fetch = (async () => Response.json({})) as unknown as typeof fetch;
});
afterEach(() => {
  parent.remove();
  globalThis.fetch = originalFetch;
});

/** What a reader gets from an element: its text, names and media, without anything hidden. */
const read = (element: Element): string => {
  if ((element as HTMLElement).hidden) return "";
  const own = ["alt", "aria-label", "placeholder", "src", "href", "title"]
    .map((name) => (element.hasAttribute("data-cl-attach") ? "" : element.getAttribute(name)))
    .filter(Boolean);
  const children = [...element.childNodes].map((node) =>
    node instanceof Element ? read(node) : (node.textContent ?? ""),
  );
  return [...own, ...children].join("\n");
};

const attachFixture = (element: Element, name: string) => {
  const { widget, options } = FIXTURES[name]!;
  return ui.attach(element, widget, options as never);
};

it("covers every widget calmlens/ui exports", () => {
  const widgets = Object.keys(ui).filter(
    // The viewers' earlier names are the same widgets
    (name) => /^[a-z].*Widget$/.test(name) && !name.endsWith("ViewerWidget"),
  );
  const attachable = widgets.filter((name) => typeof ui[name as keyof typeof ui] === "object");
  expect(attachable.sort()).toEqual(Object.keys(FIXTURES).sort());
});

for (const [name, { shows, change }] of Object.entries(FIXTURES)) {
  describe(name, () => {
    it("takes an element's place, changes, and puts it back", async () => {
      parent.innerHTML =
        '<i></i><section id="spot" class="wide" style="width: 200px">Mine</section><u></u>';
      const mine = parent.querySelector("section")!;
      const attached = attachFixture(mine, name);

      expect([...parent.children].indexOf(attached.element)).toBe(1);
      expect(parent.children).toHaveLength(3);
      expect(mine.isConnected).toBe(false);
      expect(attached.element.id).toBe("spot");
      expect(attached.element.className).toBe("wide");
      expect(attached.element.style.width).toBe("200px");
      await waitFor(() => expect(read(attached.element)).toContain(shows));

      attached.update(change.options as never);
      await waitFor(() => expect(read(attached.element)).toContain(change.shows));

      attached.destroy();
      expect(parent.children[1]).toBe(mine);
      expect(parent.children).toHaveLength(3);
      expect(mine.textContent).toBe("Mine");
      expect(attached.element.isConnected).toBe(false);
      // Nothing comes back once it's gone
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(parent.children[1]).toBe(mine);
    });

    it("renders on a server, without credentials", () => {
      const html = SERVER_HTML[name]!;
      parent.innerHTML = html;
      expect(parent.children).toHaveLength(1);
      expect(parent.children[0]!.id).toBe("host");
      expect(parent.children[0]!.getAttribute("title")).toBe('"quoted"');
      expect(html).not.toContain(TOKEN);
      expect(read(parent)).toContain(shows);
    });

    it("takes over the server's HTML, with no moment without it", async () => {
      parent.innerHTML = SERVER_HTML[name]!;
      const host = parent.children[0]!;
      const before = parent.innerHTML;
      const gaps: string[] = [];
      const look = () => {
        if (!read(parent).includes(shows)) gaps.push(parent.innerHTML);
      };
      const observer = new MutationObserver(look);
      observer.observe(parent, { attributes: true, childList: true, subtree: true });

      const attached = attachFixture(host, name);
      look();
      expect(parent.children[0]).toBe(host);
      await waitFor(() => {
        expect(attached.element.hidden).toBe(false);
        expect(read(attached.element)).toContain(shows);
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      observer.disconnect();
      expect(gaps).toEqual([]);
      // Only the widget is left, not the server's copy beside it
      if (attached.element !== host) expect([...host.childNodes]).toEqual([attached.element]);

      attached.update(change.options as never);
      await waitFor(() => expect(read(parent)).toContain(change.shows));

      attached.destroy();
      expect(parent.children[0]).toBe(host);
      expect(parent.innerHTML).toBe(before);
    });
  });
}

describe("attach", () => {
  it("keeps several server-rendered widgets of a kind apart", async () => {
    parent.innerHTML = SERVER_HTML.commentsWidget! + SERVER_HTML.commentsWidget!;
    const [first, second] = [...parent.children] as [Element, Element];
    const before = second.innerHTML;
    const attached = attachFixture(first, "commentsWidget");
    await waitFor(() => expect(attached.element.hidden).toBe(false));
    // Attaching one leaves the other as the server sent it
    expect(second.innerHTML).toBe(before);
    attached.destroy();
  });

  it("can be destroyed before the widget has loaded", async () => {
    parent.innerHTML = SERVER_HTML.commentsWidget!;
    const before = parent.innerHTML;
    const { widget, options } = FIXTURES.commentsWidget!;
    let answer = (_: Response) => {};
    const attached = ui.attach(parent.children[0]!, widget, {
      ...options,
      fetch: () => new Promise<Response>((resolve) => (answer = resolve)),
    } as never);
    expect(read(parent)).toContain(FIXTURES.commentsWidget!.shows);
    attached.destroy();
    answer(Response.json({}));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(parent.innerHTML).toBe(before);
  });

  it("shows the widget's own error when it can't load", async () => {
    parent.innerHTML = SERVER_HTML.commentsWidget!;
    const { widget, options } = FIXTURES.commentsWidget!;
    const attached = ui.attach(parent.children[0]!, widget, {
      ...options,
      fetch: async () => Response.json({ code: "internal", message: "No" }, { status: 400 }),
    } as never);
    await waitFor(() => expect(attached.element.hidden).toBe(false));
    expect(attached.element.querySelector('[role="alert"]')).not.toBeNull();
    attached.destroy();
  });

  it("dispatches a widget's events from its element", () => {
    parent.innerHTML = "<div></div>";
    const { element, destroy } = ui.attach(parent.children[0]!, ui.imageWidget, {
      src: ASSET,
      alt: "",
    });
    const heard: string[] = [];
    element.addEventListener("calmlens-load", (event) => heard.push(event.type));
    element.dispatchEvent(new Event("load"));
    expect(heard).toEqual(["calmlens-load"]);
    destroy();
  });

  it("limits how many files an uploader sends at once, from its attribute", async () => {
    parent.innerHTML = '<calmlens-uploader concurrency="1" multiple></calmlens-uploader>';
    const element = parent.querySelector("calmlens-uploader")!;
    const started: string[] = [];
    element.upload = (file) => {
      started.push(file.name);
      return new Promise(() => {});
    };
    expect(element.concurrency).toBe(1);
    element.controller.addFiles([
      new File(["a"], "a.png", { type: "image/png" }),
      new File(["b"], "b.png", { type: "image/png" }),
    ]);
    await Bun.sleep(20);
    expect(started).toEqual(["a.png"]);
    element.setAttribute("token", "client-token");
    expect(element.token).toBe("client-token");
    element.concurrency = 2;
    element.decisionTimeoutMs = 5000;
    expect(element.getAttribute("concurrency")).toBe("2");
    expect(element.getAttribute("decision-timeout-ms")).toBe("5000");
  });

  it("types a widget's events", () => {
    parent.innerHTML = "<div></div>";
    const { element, destroy } = ui.attach(parent.children[0]!, ui.uploaderWidget, {
      uploaderId: "upl_1",
    });
    const busy: boolean[] = [];
    element.addEventListener("calmlens-change", (event) => busy.push(event.detail.busy));
    element.dispatchEvent(
      new CustomEvent("calmlens-change", { detail: { items: [], busy: true } }),
    );
    expect(busy).toEqual([true]);
    destroy();
  });

  it("uses an image already on the page as it is, and gives it back as it was", () => {
    parent.innerHTML = '<img class="round" src="old.png" alt="Old">';
    const before = parent.innerHTML;
    const image = parent.children[0]!;
    const attached = ui.attach(image, ui.imageWidget, { src: ASSET, alt: "New" });
    expect(attached.element as Element).toBe(image);
    expect(parent.children[0]).toBe(image);
    expect(image.className).toBe("round");
    expect(image.getAttribute("src")).toStartWith(ASSET);
    // What the page changes meanwhile is the page's to keep
    image.setAttribute("title", "Mine");
    attached.destroy();
    expect(image.getAttribute("title")).toBe("Mine");
    image.removeAttribute("title");
    expect(parent.innerHTML).toBe(before);
  });

  it("refuses an attribute name that would break out of the tag", () => {
    expect(() =>
      ui.renderWidget(ui.imageWidget, { src: ASSET, alt: "" }, { "x onload=alert(1) ": "" }),
    ).toThrow(TypeError);
  });
});

it.each(["comments", "reviews"])("the CDN's %s script defines its element", async (name) => {
  const { outputs } = await Bun.build({
    entrypoints: [`${import.meta.dir}/../src/${name}/Elements.ts`],
    target: "browser",
    format: "iife",
  });
  const defined: string[] = [];
  const registry = { get: () => undefined, define: (tag: string) => defined.push(tag) };
  new Function("customElements", await outputs[0]!.text())(registry);
  expect(defined).toEqual([`calmlens-${name}`]);
});
