import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import "../src/elements";
import { createMusicPlayer, renderMusicPlayer, startOnFirstPress } from "../src/ui";

/** Plays and pauses at once, as the test browser has no sound. */
const fakePlayback = (media: HTMLMediaElement) => {
  let paused = true;
  Object.defineProperty(media, "paused", { get: () => paused });
  media.play = async () => {
    paused = false;
    media.dispatchEvent(new Event("play"));
  };
  media.pause = () => {
    if (paused) return;
    paused = true;
    media.dispatchEvent(new Event("pause"));
  };
  return media;
};
const press = (element: Element) =>
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
const hidePage = (hidden: boolean) => {
  Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};
const stopButton = () => document.querySelector<HTMLButtonElement>('[data-cl-widget="music-stop"]');

let cleanup: (() => void) | undefined;
beforeEach(() => {
  document.body.innerHTML = '<p>Hello</p><input><div id="player"></div>';
});
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  hidePage(false);
});

describe("startOnFirstPress", () => {
  it("starts on the first press, but not for one in a field, and only once", () => {
    const media = fakePlayback(document.createElement("audio"));
    cleanup = startOnFirstPress(media, { label: "Our song" });
    press(document.querySelector("input")!);
    expect(media.paused).toBe(true);
    press(document.querySelector("p")!);
    expect(media.paused).toBe(false);
    media.pause();
    press(document.querySelector("p")!);
    expect(media.paused).toBe(true);
  });

  it("shows a named stop button once it has started, which stops and resumes it", () => {
    const media = fakePlayback(document.createElement("audio"));
    cleanup = startOnFirstPress(media, { label: "Our song" });
    expect(stopButton()?.hidden).toBe(true);
    press(document.querySelector("p")!);
    const button = stopButton()!;
    expect(button.hidden).toBe(false);
    expect(button.getAttribute("aria-label")).toBe("Our song");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    press(button);
    expect(media.paused).toBe(true);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    press(button);
    expect(media.paused).toBe(false);
  });

  it("pauses while the page is hidden, and goes on only if it was playing", () => {
    const media = fakePlayback(document.createElement("audio"));
    cleanup = startOnFirstPress(media, { label: "Our song" });
    press(document.querySelector("p")!);
    hidePage(true);
    expect(media.paused).toBe(true);
    hidePage(false);
    expect(media.paused).toBe(false);
    media.pause();
    hidePage(true);
    hidePage(false);
    expect(media.paused).toBe(true);
  });

  it("leaves nothing behind", () => {
    const media = fakePlayback(document.createElement("audio"));
    startOnFirstPress(media, { label: "Our song" })();
    press(document.querySelector("p")!);
    expect(media.paused).toBe(true);
    expect(stopButton()).toBeNull();
  });
});

describe("createMusicPlayer", () => {
  it("plays from its button, and pauses the player before it", () => {
    const first = document.querySelector<HTMLElement>("#player")!;
    const second = document.createElement("div");
    document.body.append(second);
    const one = createMusicPlayer(first, { src: "https://cdn.test/one.mp3", title: "One" });
    const two = createMusicPlayer(second, { src: "https://cdn.test/two.mp3", title: "Two" });
    cleanup = () => {
      one.destroy();
      two.destroy();
    };
    fakePlayback(one.audio);
    fakePlayback(two.audio);
    press(first.querySelector("button")!);
    expect(one.audio.paused).toBe(false);
    press(second.querySelector("button")!);
    expect(one.audio.paused).toBe(true);
    expect(two.audio.paused).toBe(false);
  });

  it("keeps the HTML a server sent, with the title as text", () => {
    const root = document.querySelector<HTMLElement>("#player")!;
    root.innerHTML = renderMusicPlayer({ title: '<b>"Ours"</b>' });
    const sent = root.querySelector("button")!;
    const player = createMusicPlayer(root, {
      src: "https://cdn.test/a.mp3",
      title: '<b>"Ours"</b>',
    });
    cleanup = () => player.destroy();
    expect(root.querySelector("button")).toBe(sent);
    expect(sent.getAttribute("aria-label")).toBe('<b>"Ours"</b>');
    expect(root.querySelector("b")).toBeNull();
  });

  it("downloads nothing before it is played", () => {
    const root = document.querySelector<HTMLElement>("#player")!;
    const player = createMusicPlayer(root, { src: "https://cdn.test/a.mp3", title: "Ours" });
    cleanup = () => player.destroy();
    expect(player.audio.preload).toBe("none");
  });
});

describe("<calmlens-music>", () => {
  it("follows its attributes, and stops when it leaves the page", () => {
    const element = document.createElement("calmlens-music") as HTMLElement & {
      audio?: HTMLAudioElement;
    };
    element.setAttribute("src", "https://cdn.test/a.mp3");
    element.setAttribute("title-text", "Ours");
    document.body.append(element);
    const audio = fakePlayback(element.audio!);
    element.setAttribute("title-text", "Yours");
    element.setAttribute("loop", "");
    expect(element.audio).toBe(audio as HTMLAudioElement);
    expect(audio.loop).toBe(true);
    expect(element.querySelector("button")?.getAttribute("aria-label")).toBe("Yours");
    press(element.querySelector("button")!);
    expect(audio.paused).toBe(false);
    element.remove();
    expect(audio.paused).toBe(true);
  });
});
