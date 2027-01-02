// Music that starts by itself: browsers allow sound only once the visitor has pressed something.

export interface FirstPressOptions {
  /** Names the stop button for screen readers, such as the song's title. */
  label: string;
  /**
   * What the visitor sees of the player. The stop button shows while this is off the screen, or all
   * the time without it.
   */
  player?: Element | null;
  /** Leaves out the stop button, for a page that always shows its own. */
  stopButton?: boolean;
}

export const MUSIC_ICONS =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path data-cl-part="music-icon-play" d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/><path data-cl-part="music-icon-pause" d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';

/** Presses that are for something else: typing isn't asking for music. */
const NOT_A_START =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-cl-widget="music"], [data-cl-widget="audio"]';

/**
 * Starts `media` when the visitor first presses anything on the page, and keeps it easy to stop: a
 * button stays on the screen once it has started, and it pauses while the page is out of sight.
 * Returns what undoes all of it.
 */
export const startOnFirstPress = (
  media: HTMLMediaElement,
  { label, player, stopButton = true }: FirstPressOptions,
): (() => void) => {
  const cleanups: (() => void)[] = [];
  const listen = (
    target: EventTarget,
    name: string,
    run: (event: Event) => void,
    capture = false,
  ) => {
    target.addEventListener(name, run, capture);
    cleanups.push(() => target.removeEventListener(name, run, capture));
  };

  let waiting = true;
  const start = (event: Event) => {
    if (!waiting) return;
    const target = event.target instanceof Element ? event.target : undefined;
    if (target?.closest(NOT_A_START)) return;
    if (event instanceof KeyboardEvent && event.key !== "Enter" && event.key !== " ") return;
    // Refused, such as for a press the browser doesn't count: the next one tries again
    media.play()?.catch(() => {});
  };
  for (const name of ["click", "keydown"]) listen(document, name, start, true);
  listen(media, "play", () => {
    waiting = false;
  });

  let resumes = false;
  listen(document, "visibilitychange", () => {
    if (document.hidden) {
      resumes = !media.paused;
      if (resumes) media.pause();
    } else if (resumes) {
      resumes = false;
      media.play()?.catch(() => {});
    }
  });

  if (stopButton) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.clWidget = "music-stop";
    button.setAttribute("aria-label", label);
    button.innerHTML = MUSIC_ICONS;
    button.hidden = true;
    let inView = false;
    const show = () => {
      button.hidden = waiting || inView;
      button.setAttribute("aria-pressed", String(!media.paused));
    };
    listen(button, "click", () => {
      if (media.paused) media.play()?.catch(() => {});
      else media.pause();
    });
    listen(media, "play", show);
    listen(media, "pause", show);
    if (player && typeof IntersectionObserver !== "undefined") {
      const observer = new IntersectionObserver((entries) => {
        inView = entries[entries.length - 1]?.isIntersecting ?? false;
        show();
      });
      observer.observe(player);
      cleanups.push(() => observer.disconnect());
    }
    document.body.append(button);
    cleanups.push(() => button.remove());
  }

  return () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
};
