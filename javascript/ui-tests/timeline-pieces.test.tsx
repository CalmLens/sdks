// Waveforms and filmstrips in a layout of the app's own.
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { act, StrictMode, useRef, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import {
  CalmLensFilmstrip,
  CalmLensWaveform,
  type TimelineOptions,
  type TimelineRange,
  useCalmLensFilmstrip,
  useCalmLensWaveform,
} from "../src/react";
import { reactMount } from "./react-mount";

const mount = reactMount();
// The media's details are never answered, so no request reaches the network or reports an error in
// another test
beforeEach(() => {
  spyOn(globalThis, "fetch").mockImplementation((() => new Promise(() => {})) as never);
});
afterEach(() => {
  mock.restore();
});
const messages = {
  play: "msg:play",
  pause: "msg:pause",
  audioPosition: "msg:position",
  audioTime: "msg:{time}/{duration}",
  audioFailed: "msg:failed",
  clipStart: "msg:start",
  clipEnd: "msg:end",
  unmute: "msg:unmute",
};

/** Makes an `<audio>` play, which the test's browser can't do. */
const load = (media: HTMLMediaElement | null) => {
  if (!media || Object.hasOwn(media, "paused")) return;
  let paused = true;
  Object.defineProperties(media, {
    duration: { get: () => 100 },
    readyState: { get: () => 4 },
    paused: { get: () => paused },
  });
  media.play = async () => {
    paused = false;
    media.dispatchEvent(new Event("play"));
  };
  media.pause = () => {
    paused = true;
    media.dispatchEvent(new Event("pause"));
  };
};

describe.each([
  { name: "CalmLensWaveform", Widget: CalmLensWaveform, useWidget: useCalmLensWaveform },
  { name: "CalmLensFilmstrip", Widget: CalmLensFilmstrip, useWidget: useCalmLensFilmstrip },
] as const)("$name's pieces", ({ Widget, useWidget }) => {
  const Mine = () => {
    const { currentTime, playing, seek } = useWidget();
    return (
      <>
        <output>{`${playing ? "on" : "off"} ${currentTime}`}</output>
        <button type="button" onClick={() => seek(30)}>
          chorus
        </button>
      </>
    );
  };
  const Layout = (props: TimelineOptions) => (
    <Widget.Root messages={messages} {...props}>
      <Widget.Track className="track" style={{ height: 20 }} />
      <Widget.Time data-testid="time" />
      <Widget.Duration data-testid="duration" />
      <Widget.RangeTime data-testid="range" />
      <Widget.Play className="play" />
      <Widget.Unmute />
      <Widget.Error />
      <Mine />
    </Widget.Root>
  );

  it("plays, seeks and follows the media, which can come after it in the page", async () => {
    const App = () => {
      const media = useRef<HTMLAudioElement>(null);
      return (
        <>
          <Layout media={media} />
          <audio
            data-testid="media"
            muted
            ref={(element) => {
              load(element);
              media.current = element;
            }}
          />
        </>
      );
    };
    const { host } = await mount(<App />);
    const ui = within(host);
    const media = ui.getByTestId<HTMLAudioElement>("media");
    const play = ui.getByRole("button", { name: messages.play });
    expect(play.className).toBe("play");
    await act(async () => play.click());
    expect(media.paused).toBe(false);
    expect(play.getAttribute("aria-label")).toBe(messages.pause);
    expect(ui.getByText("on 0")).toBeTruthy();

    await act(async () => ui.getByRole("button", { name: "chorus" }).click());
    expect(media.currentTime).toBe(30);
    expect(ui.getByTestId("time").textContent).toBe("0:30");
    expect(ui.getByTestId("duration").textContent).toBe("1:40");
    const position = ui.getByRole<HTMLInputElement>("slider", { name: messages.audioPosition });
    expect(position.value).toBe("30");
    expect(position.getAttribute("aria-valuetext")).toBe("msg:0:30/1:40");

    await act(async () => {
      media.muted = true;
      media.dispatchEvent(new Event("volumechange"));
    });
    await act(async () => ui.getByRole("button", { name: messages.unmute }).click());
    expect(media.muted).toBe(false);

    Object.defineProperty(media, "error", { get: () => ({ code: 4 }) });
    await act(async () => media.dispatchEvent(new Event("error")));
    await waitFor(() => expect(ui.getByText(messages.audioFailed)).toBeTruthy());
  });

  it("trims and seeks by keyboard and pointer as the app renders again", async () => {
    const onSeek = mock();
    const App = () => {
      const [range, setRange] = useState<TimelineRange>({ start: 20, end: 60 });
      return <Layout duration={100} range={range} onRangeChange={setRange} onSeek={onSeek} />;
    };
    const { host } = await mount(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    const ui = within(host);
    const start = ui.getByRole<HTMLInputElement>("slider", { name: messages.clipStart });
    await act(async () => fireEvent.keyDown(start, { key: "ArrowRight", shiftKey: true }));
    await act(async () => fireEvent.keyDown(start, { key: "ArrowRight", shiftKey: true }));
    expect(start.value).toBe("22");
    expect(ui.getByTestId("range").textContent).toContain("0:22");

    const track = host.querySelector<HTMLElement>(".track")!;
    track.getBoundingClientRect = () => ({ left: 0, width: 200 }) as DOMRect;
    const at = (clientX: number) => ({ button: 0, pointerId: 1, pointerType: "mouse", clientX });
    await act(async () => {
      fireEvent.pointerDown(track, at(80));
      fireEvent.pointerMove(track, at(100));
    });
    expect(ui.getByText("off 50")).toBeTruthy();
    expect(onSeek).not.toHaveBeenCalled();
    await act(async () => fireEvent.pointerUp(track, at(100)));
    expect(onSeek.mock.calls).toEqual([[50]]);
  });

  it("sends its first state from the server, and takes it over without a mismatch", async () => {
    const App = () => <Layout currentTime={10} duration={100} playing />;
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = renderToString(<App />);
    const ui = within(host);
    expect(ui.getByTestId("time").textContent).toBe("0:10");
    expect(ui.getByText("on 10")).toBeTruthy();
    const position = () =>
      ui.getByRole<HTMLInputElement>("slider", { name: messages.audioPosition });
    expect(position().value).toBe("10");
    const problems = spyOn(console, "error").mockImplementation(() => {});
    await act(async () => {
      hydrateRoot(host, <App />, { onRecoverableError: problems });
    });
    expect(problems.mock.calls).toEqual([]);
    problems.mockRestore();
    expect(position().value).toBe("10");
    expect(ui.getByRole("button", { name: messages.pause })).toBeTruthy();
  });
});

it("gives the hook a waveform's peaks, once they're read", async () => {
  const peaks = [0.1, 0.9];
  const answer = mock(async () =>
    Response.json({
      id: "ast_1",
      projectId: "proj_1",
      type: "audio",
      availability: "available",
      content: { durationSeconds: 8, rendered: { kind: "audio", peaks } },
    }),
  );
  const fetch = spyOn(globalThis, "fetch").mockImplementation(answer as never);
  const Bars = () => {
    const { peaks, duration } = useCalmLensWaveform();
    return <output>{`${peaks.join()} for ${duration}`}</output>;
  };
  try {
    const { host } = await mount(
      <CalmLensWaveform.Root src="https://cdn.calmlens.com/v1/assets/proj_1/ast_1">
        <Bars />
      </CalmLensWaveform.Root>,
    );
    await act(async () => {
      await waitFor(() => expect(within(host).getByText("0.1,0.9 for 8")).toBeTruthy());
    });
  } finally {
    fetch.mockRestore();
  }
});
