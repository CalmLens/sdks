// The control waveforms and filmstrips share: playing, seeking and trimming, through every binding.
import { afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { segmentHeights } from "../src/ui/waveform/Shape";
import { type MountedBinding, WIDGET_BINDINGS, type WidgetName } from "./widget-mount";

const messages = {
  play: "msg:play",
  pause: "msg:pause",
  audioPosition: "msg:position",
  audioTime: "msg:{time}/{duration}",
  clipStart: "msg:start",
  clipEnd: "msg:end",
  audioFailed: "msg:failed",
  unmute: "msg:unmute",
};

let mounted: MountedBinding | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
});

/** An `<audio>` that has loaded and plays, which the test's browser can't do. */
const loadedMedia = (duration = 100) => {
  const media = document.body.appendChild(document.createElement("audio"));
  let paused = true;
  Object.defineProperties(media, {
    duration: { configurable: true, get: () => duration },
    readyState: { configurable: true, get: () => 4 },
    paused: { configurable: true, get: () => paused },
  });
  media.play = async () => {
    paused = false;
    media.dispatchEvent(new Event("play"));
    media.dispatchEvent(new Event("playing"));
  };
  media.pause = () => {
    paused = true;
    media.dispatchEvent(new Event("pause"));
  };
  return media;
};

const view = () => within(mounted!.container);
const slider = (name: string) => view().findByRole<HTMLInputElement>("slider", { name });
const track = () => {
  const element = mounted!.container.querySelector<HTMLElement>('[data-cl-part="timeline-track"]')!;
  element.getBoundingClientRect = () => ({ left: 0, width: 200 }) as DOMRect;
  return element;
};
const drag = (from: number, to: number) => {
  const element = track();
  const at = (clientX: number) => ({ button: 0, pointerId: 1, pointerType: "mouse", clientX });
  fireEvent.pointerDown(element, at(from));
  fireEvent.pointerMove(element, at(to));
  fireEvent.pointerUp(element, at(to));
};

const widgets: WidgetName[] = ["CalmLensWaveform", "CalmLensFilmstrip"];

describe.each(WIDGET_BINDINGS)("Timeline ($name)", ({ mount }) => {
  describe.each(widgets)("%s", (widget) => {
    it("plays, pauses and follows the media it's given", async () => {
      const media = loadedMedia();
      const onPlayingChange = mock();
      mounted = await mount(widget, { media, messages, onPlayingChange });
      fireEvent.click(await view().findByRole("button", { name: messages.play }));
      await view().findByRole("button", { name: messages.pause });
      expect(media.paused).toBe(false);

      media.currentTime = 40;
      media.dispatchEvent(new Event("timeupdate"));
      const position = await slider(messages.audioPosition);
      await waitFor(() => expect(position.value).toBe("40"));
      expect(position.getAttribute("aria-valuetext")).toBe("msg:0:40/1:40");

      fireEvent.click(view().getByRole("button", { name: messages.pause }));
      await view().findByRole("button", { name: messages.play });
      expect(media.paused).toBe(true);
    });

    it("seeks by pointer and keyboard, and tells the app when there's no media", async () => {
      const onSeek = mock();
      const onPlayingChange = mock();
      mounted = await mount(widget, {
        currentTime: 10,
        duration: 100,
        playing: false,
        messages,
        onSeek,
        onPlayingChange,
      });
      const position = await slider(messages.audioPosition);
      drag(20, 100);
      expect(onSeek).toHaveBeenLastCalledWith(50);

      fireEvent.keyDown(position, { key: "ArrowRight" });
      expect(onSeek).toHaveBeenLastCalledWith(55);
      fireEvent.keyDown(position, { key: "Home" });
      expect(onSeek).toHaveBeenLastCalledWith(0);
      fireEvent.keyDown(position, { key: " " });
      expect(onPlayingChange).toHaveBeenLastCalledWith(true);
    });

    it("trims with both handles, keeping the shortest range", async () => {
      const onRangeChange = mock();
      const options = { duration: 100, messages, minRange: 5, onRangeChange };
      mounted = await mount(widget, { ...options, range: { start: 20, end: 60 } });
      const start = await slider(messages.clipStart);
      const end = await slider(messages.clipEnd);
      fireEvent.keyDown(start, { key: "ArrowRight", shiftKey: true });
      expect(onRangeChange).toHaveBeenLastCalledWith({ start: 21, end: 60 }, "start");
      fireEvent.keyDown(end, { key: "Home" });
      expect(onRangeChange).toHaveBeenLastCalledWith({ start: 21, end: 26 }, "end");

      await mounted.update({ ...options, range: { start: 20, end: 60 } });
      // The start handle stands just outside 20 seconds, which is at 40 pixels.
      drag(34, 54);
      const [range, moved] = onRangeChange.mock.lastCall!;
      expect(moved).toBe("start");
      expect(range).toEqual({ start: 30, end: 60 });
    });

    it("marks a range without handles when it can't be changed, and plays only that", async () => {
      const media = loadedMedia();
      mounted = await mount(widget, { media, messages, range: { start: 20, end: 60 } });
      await slider(messages.audioPosition);
      expect(view().queryByRole("slider", { name: messages.clipStart })).toBeNull();

      fireEvent.click(view().getByRole("button", { name: messages.play }));
      await waitFor(() => expect(media.currentTime).toBe(20));
      drag(180, 180);
      expect(media.currentTime).toBe(60);
    });

    it("does nothing while disabled", async () => {
      const onSeek = mock();
      mounted = await mount(widget, { duration: 100, disabled: true, messages, onSeek });
      const position = await slider(messages.audioPosition);
      drag(20, 100);
      expect(position.disabled).toBe(true);
      expect(onSeek).not.toHaveBeenCalled();
    });

    it("says when the media can't be played", async () => {
      const media = loadedMedia();
      mounted = await mount(widget, { media, messages });
      await slider(messages.audioPosition);
      Object.defineProperty(media, "error", { configurable: true, get: () => ({ code: 4 }) });
      media.dispatchEvent(new Event("error"));
      await waitFor(() => expect(view().getByText(messages.audioFailed)).toBeTruthy());
    });

    it("leaves out the play button and times with trackOnly", async () => {
      mounted = await mount(widget, { duration: 100, trackOnly: true, messages });
      await slider(messages.audioPosition);
      expect(view().queryByRole("button", { name: messages.play })).toBeNull();
      expect(mounted.container.textContent).not.toContain("1:40");
    });
  });
});

describe("a waveform's segments", () => {
  it("are as tall as the audio is loud, with the loudest at full height", () => {
    const heights = segmentHeights([...Array(100).fill(0.1), ...Array(100).fill(0.2)], 40);
    expect(heights).toHaveLength(40);
    expect(heights.at(-1)).toBe(1);
    expect(heights[0]).toBeLessThan(0.5);
  });

  it("fill in between fewer peaks than there are segments", () => {
    const heights = segmentHeights([0, 1], 28);
    expect(heights[0]).toBe(0);
    expect(heights.at(-1)).toBe(1);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
  });

  it("are flat for a silence, no peaks and invalid ones", () => {
    for (const peaks of [[], [0, 0, 0], [0.001, 0.002], [Number.NaN, -1]])
      expect(Math.max(...segmentHeights(peaks, 28))).toBe(0);
  });
});
