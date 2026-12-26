// Answers every request the visual tests' pages make, so none leaves the machine.
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { Page } from "@playwright/test";
import { HANGS, NOW } from "./cases";

export const OUT = `${tmpdir()}/calmlens-visual`;
export const ORIGIN = "https://visual.test";

/** Stripes, so a picture that's moved, stretched or cropped looks different. */
const picture = (background: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">${background}${Array.from(
    { length: 8 },
    (_, index) =>
      `<rect x="${index * 80}" y="${index * 40}" width="40" height="60" fill="hsl(${index * 45} 70% 50%)"/>`,
  ).join("")}</svg>`;
const PICTURE = picture('<rect width="640" height="360" fill="#cfe0f5"/>');
const BLUR = picture('<rect width="640" height="360" fill="#804020"/>');

/** One second of blue, made with ffmpeg. */
const VIDEO = Buffer.from(
  "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAALlEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEkTbuMU6uEHFO7a1OsggLP7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuNy4xMDBXQYxMYXZmNjEuNy4xMDBEiYhAj0AAAAAAABZUrmvJrgEAAAAAAABA14EBc8WIdzFVShwMJ/ycgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QL68IA4JGwggFAuoG0moECVbCEVbmBARJUw2f7c3OfY8CAZ8iZRaOHRU5DT0RFUkSHjExhdmY2MS43LjEwMHNz1mPAi2PFiHcxVUocDCf8Z8ihRaOHRU5DT0RFUkSHlExhdmM2MS4xOS4xMDEgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMS4wMDAwMDAwMDAAH0O2dUEl54EAo0CjgQAAgJAPAJ0BKkABtAAARwiFhYiFhIgCAgJ1qgP4AgaGhPcGgWSfa9ubJzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jy4A/vozy/+JC/EhfiQv/Ehf/bs/rs/rs/6uAKOdgQDIALECAAEQEAAYABhYL/QACIAEM1+tck+VgACjnYEBkACxAgABEBAAGAAYWC/0AAiABDNfrXJPlYAAo52BAlgAsQIAARAQABgAGFgv9AAIgAQzX61yT5WAAKOdgQMgALECAAEQEAAYABhYL/QACIAEM1+tck+VgAAcU7trkbuPs4EAt4r3gQHxggGk8IED",
  "base64",
);
/** One second of silence. */
const audio = () => {
  const samples = 8000;
  const wav = Buffer.alloc(44 + samples, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples, 40);
  return wav;
};
const AUDIO = audio();

const answer = (url: string): { contentType: string; body: string | Buffer } | undefined => {
  const { pathname } = new URL(url);
  const svg = (body: string) => ({ contentType: "image/svg+xml", body });
  if (/\/(?:placeholder|image_blur\/)/.test(pathname)) return svg(BLUR);
  if (pathname.endsWith("/captions.vtt") || pathname.endsWith("/captions"))
    return { contentType: "text/vtt", body: "WEBVTT\n\n00:00.000 --> 00:01.000\nHello\n" };
  if (/\/(?:preview|image_\w+\/rendered)/.test(pathname)) return svg(PICTURE);
  if (/\/transparent_\w+\/rendered/.test(pathname)) return svg(picture(""));
  if (/\/video_\w+\/rendered/.test(pathname)) return { contentType: "video/webm", body: VIDEO };
  if (/\/audio_\w+\/rendered/.test(pathname)) return { contentType: "audio/wav", body: AUDIO };
  return undefined;
};

/** Serves a page of this origin as `html`, and lists the requests nothing here answers. */
export const serve = async (page: Page, html: () => string): Promise<string[]> => {
  const unknown: string[] = [];
  await page.clock.setFixedTime(NOW);
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    const { origin, pathname } = new URL(url);
    if (origin === ORIGIN) {
      if (pathname === "/") return route.fulfill({ contentType: "text/html", body: html() });
      const css = pathname.endsWith(".css");
      return route.fulfill({
        contentType: css ? "text/css" : "text/javascript",
        body: readFileSync(`${OUT}${pathname}`),
      });
    }
    const headers = { "access-control-allow-origin": "*" };
    const found = answer(url);
    if (found) return route.fulfill({ ...found, headers });
    if (HANGS.test(pathname) || pathname.includes("/info_")) return;
    if (pathname.includes("/refused_")) return route.fulfill({ status: 403, headers, body: "" });
    unknown.push(url);
    return route.abort();
  });
  return unknown;
};
