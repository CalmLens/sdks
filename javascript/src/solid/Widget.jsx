import { onCleanup, untrack, useContext } from "solid-js";
import { createHostedHandle } from "../hosted.js";
import { CalmLensContext, giveRef, readProps, watch } from "./reactivity.js";

const ROOTS = {
  div: (props) => (
    <div {...props.rest} {...props.own} style={props.style} innerHTML={props.html} ref={props.at} />
  ),
  img: (props) => <img {...props.rest} {...props.own} style={props.style} ref={props.at} />,
  "calmlens-uploader": (props) => (
    <calmlens-uploader {...props.rest} style={props.style} innerHTML={props.html} ref={props.at} />
  ),
  "calmlens-asset": (props) => (
    <calmlens-asset {...props.rest} style={props.style} innerHTML={props.html} ref={props.at} />
  ),
  "calmlens-video": (props) => (
    <calmlens-video {...props.rest} style={props.style} innerHTML={props.html} ref={props.at} />
  ),
  "calmlens-audio": (props) => (
    <calmlens-audio {...props.rest} style={props.style} innerHTML={props.html} ref={props.at} />
  ),
};

const kebab = (name) =>
  name.startsWith("--") ? name : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const styleText = (style) =>
  typeof style === "object" && style
    ? Object.entries(style)
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([name, value]) => `${kebab(name)}:${value}`)
        .join(";")
    : (style ?? "");

/** Changes the page's own styles on the element, and leaves those the widget set. */
const followStyle = () => {
  let before;
  return (root, text) => {
    if (before !== undefined && before !== text && root) {
      const next = document.createElement("div");
      next.style.cssText = text;
      const last = document.createElement("div");
      last.style.cssText = before;
      for (const name of Array.from(last.style))
        if (!next.style.getPropertyValue(name)) root.style.removeProperty(name);
      for (const name of Array.from(next.style))
        root.style.setProperty(
          name,
          next.style.getPropertyValue(name),
          next.style.getPropertyPriority(name),
        );
    }
    before = text;
  };
};

/** Makes a Solid component of a widget. Anything that isn't an option goes to its element. */
export const createWidget = (widget) => {
  const optionNames = new Set(widget.optionNames);
  const Root = ROOTS[widget.tag];
  return (props) => {
    const defaults = useContext(CalmLensContext);
    const read = () => widget.withDefaults(readProps(props, widget.optionNames), defaults());

    const rest = {};
    for (const name of Object.keys(props)) {
      if (optionNames.has(name) || name === "ref" || name === "style" || name === "children")
        continue;
      Object.defineProperty(rest, name, { enumerable: true, get: () => props[name] });
    }

    let root;
    let mounted;
    const { attributes, html } = untrack(() => widget.server(read()));
    const { style: ownStyle, ...own } = attributes;
    const style = untrack(() => [ownStyle, styleText(props.style)].filter(Boolean).join(";"));
    untrack(() =>
      giveRef(
        props.ref,
        createHostedHandle(widget, () => ({ root, widget: mounted })),
      ),
    );

    watch(read, (options) => {
      if (mounted) mounted.update(options);
      else if (root) mounted = widget.mount(root, options);
    });
    const applyStyle = followStyle();
    watch(
      () => styleText(props.style),
      (text) => applyStyle(root, text),
    );
    onCleanup(() => {
      mounted?.destroy();
      mounted = undefined;
    });

    return (
      <Root
        rest={rest}
        own={own}
        style={style || undefined}
        html={html}
        at={(element) => {
          root = element;
        }}
      />
    );
  };
};
