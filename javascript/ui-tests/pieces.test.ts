import { afterEach, describe, expect, it, mock } from "bun:test";
import { html, nothing } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { PieceLayout, pieceMarkup } from "../src/ui/Pieces";

const layouts: PieceLayout[] = [];
afterEach(() => {
  for (const layout of layouts.splice(0)) layout.use(undefined);
  document.body.replaceChildren();
});
const layoutOf = () => {
  const layout = new PieceLayout();
  layouts.push(layout);
  return layout;
};
const append = <K extends keyof HTMLElementTagNameMap>(tag: K) =>
  document.body.appendChild(document.createElement(tag));

describe("pieces", () => {
  it("puts a part's attributes, events and contents on the app's element, and keeps them current", () => {
    let count = 1;
    const press = mock();
    const layout = layoutOf();
    const element = append("a");
    element.className = "mine";
    layout.add(element, { name: "more" });
    layout.use(
      () => html`
        <button
          type="button"
          id="part-${count}-x"
          title='a > b'
          aria-busy=${count === 2 ? "true" : nothing}
          ?hidden=${count === 3}
          @click=${() => press(count)}
        ><b>${count}</b> left</button>
      `,
    );
    expect(element.className).toBe("mine");
    expect(element.id).toBe("part-1-x");
    expect(element.title).toBe("a > b");
    expect(element.hasAttribute("aria-busy")).toBe(false);
    expect(element.textContent).toBe("1 left");
    const inner = element.querySelector("b");
    count = 2;
    layout.render();
    expect(element.getAttribute("aria-busy")).toBe("true");
    expect(element.textContent).toBe("2 left");
    expect(element.querySelector("b")).toBe(inner);
    element.click();
    expect(press.mock.calls).toEqual([[2]]);
    count = 3;
    layout.render();
    expect(element.hidden).toBe(true);
    expect(element.hasAttribute("aria-busy")).toBe(false);
  });

  it("leaves the app's own contents and attributes alone", () => {
    const layout = layoutOf();
    const element = append("button");
    element.setAttribute("aria-label", "Mine");
    element.textContent = "Add a photo";
    const { remove } = layout.add(element, {
      name: "add",
      ownContent: true,
      ownAttributes: new Set(["aria-label"]),
    });
    const press = mock();
    layout.use(
      () => html`<button aria-label="Theirs" data-cl-part="add" @click=${press}>Add</button>`,
    );
    expect(element.getAttribute("aria-label")).toBe("Mine");
    expect(element.textContent).toBe("Add a photo");
    element.click();
    expect(press).toHaveBeenCalledTimes(1);
    remove();
    element.click();
    expect(press).toHaveBeenCalledTimes(1);
    expect(element.outerHTML).toBe('<button aria-label="Mine">Add a photo</button>');
  });

  it("hides a part the widget doesn't draw, and brings it back", () => {
    let shown = false;
    const layout = layoutOf();
    const element = append("p");
    layout.add(element, { name: "error" });
    layout.use(() => (shown ? html`<p role="alert">No</p>` : nothing));
    expect(element.hidden).toBe(true);
    shown = true;
    layout.render();
    expect(element.hidden).toBe(false);
    expect(element.getAttribute("role")).toBe("alert");
    expect(element.textContent).toBe("No");
    shown = false;
    layout.render();
    expect(element.textContent).toBe("");
  });

  it("keeps what someone typed in a field the widget reads", () => {
    let value = "";
    const layout = layoutOf();
    const element = append("input");
    layout.add(element, { name: "search" });
    layout.use(
      () => html`<input
        type="search"
        .value=${live(value)}
        @input=${(event: InputEvent) => {
          value = (event.currentTarget as HTMLInputElement).value;
        }}
      />`,
    );
    element.value = "cat";
    element.dispatchEvent(new Event("input"));
    layout.render();
    expect(element.value).toBe("cat");
    value = "";
    layout.render();
    expect(element.value).toBe("");
  });

  it("draws one part several times by key, and as HTML for a server", () => {
    const layout = layoutOf();
    const templates = (_: string, key: unknown) => html`<li data-id=${key}>${key}<i>&lt;</i></li>`;
    const elements = ["a", "b"].map((key) => {
      const element = append("li");
      layout.add(element, { name: "item", key });
      return element;
    });
    layout.use(templates);
    expect(elements.map((element) => element.dataset.id)).toEqual(["a", "b"]);
    expect(pieceMarkup(templates("item", '"<'))).toEqual({
      attributes: { "data-id": '"<' },
      html: "&quot;&lt;<i>&lt;</i>",
    });
  });
});
