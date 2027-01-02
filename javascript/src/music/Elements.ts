// `<calmlens-music>`: the small music player as a web component. It renders into the page, without a
// shadow DOM, so the stylesheet and your own CSS apply.

import { createMusicPlayer, type MusicPlayer } from "../ui/music/Widget";

const BaseElement = (
  typeof HTMLElement === "undefined" ? class {} : HTMLElement
) as typeof HTMLElement;

/**
 * `<calmlens-music src="…" title-text="Our song" start-on-first-press loop>` plays a page's music.
 * Attributes: `src`, `title-text`, `loop` and `start-on-first-press`. The `<audio>` it plays in is
 * `element.audio`.
 */
export class CalmLensMusicElement extends BaseElement {
  static observedAttributes = ["src", "title-text", "loop", "start-on-first-press"];
  #player?: MusicPlayer;

  get audio(): HTMLAudioElement | undefined {
    return this.#player?.audio;
  }

  connectedCallback() {
    this.style.display ||= "block";
    this.#render();
  }

  disconnectedCallback() {
    this.#player?.destroy();
    this.#player = undefined;
  }

  attributeChangedCallback() {
    this.#render();
  }

  #render() {
    if (!this.isConnected) return;
    const src = this.getAttribute("src");
    if (!src) {
      this.#player?.destroy();
      this.#player = undefined;
      return;
    }
    const options = {
      src,
      title: this.getAttribute("title-text") || "Music",
      loop: this.hasAttribute("loop"),
      startOnFirstPress: this.hasAttribute("start-on-first-press"),
    };
    if (this.#player) this.#player.update(options);
    else this.#player = createMusicPlayer(this, options);
  }
}
