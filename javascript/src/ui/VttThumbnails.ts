// Pure WebVTT storyboard thumbnail parser and binary-search lookup, plus safe fetch loader.

import { isSafeMediaUrl } from "./SafeUrl";

export interface VttThumbnailCue {
  readonly start: number;
  readonly end: number;
  readonly url: string;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
}

const parseTimestamp = (raw: string): number | undefined => {
  const parts = raw.trim().split(":");
  if (parts.length !== 2 && parts.length !== 3) return undefined;
  const secParts = parts[parts.length - 1]!.split(".");
  const seconds = Number(secParts[0]);
  const ms = secParts[1] ? Number(secParts[1].padEnd(3, "0").slice(0, 3)) : 0;
  const minutes = Number(parts[parts.length - 2]);
  const hours = parts.length === 3 ? Number(parts[0]) : 0;
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(ms) ||
    hours < 0 ||
    minutes < 0 ||
    seconds < 0 ||
    ms < 0
  ) {
    return undefined;
  }
  return hours * 3600 + minutes * 60 + seconds + ms / 1000;
};

const resolveCueUrl = (raw: string, baseUrl: string | undefined): string | undefined => {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl).href : trimmed;
    return isSafeMediaUrl(resolved) ? resolved : undefined;
  } catch {
    return isSafeMediaUrl(trimmed) ? trimmed : undefined;
  }
};

/** Parses WebVTT thumbnail cues (supporting `HH:MM:SS.mmm`, `MM:SS.mmm`, and `#xywh=x,y,w,h`). */
export const parseVttThumbnails = (vttText: string, baseUrl?: string): VttThumbnailCue[] => {
  const cues: VttThumbnailCue[] = [];
  const blocks = vttText
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/);

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    const header = lines[0]!;
    if (header.startsWith("WEBVTT") || header.startsWith("NOTE") || header.startsWith("STYLE")) {
      continue;
    }
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;
    const timingLine = lines[timingIndex]!;
    const [rawStart, rawEndWithSettings] = timingLine.split("-->");
    if (!rawStart || !rawEndWithSettings) continue;
    const rawEnd = rawEndWithSettings.trim().split(/\s+/)[0] ?? "";
    const start = parseTimestamp(rawStart);
    const end = parseTimestamp(rawEnd);
    if (start === undefined || end === undefined || end <= start) continue;
    const payload = lines[timingIndex + 1];
    if (!payload) continue;

    const hashIndex = payload.indexOf("#xywh=");
    const rawUrl = hashIndex >= 0 ? payload.slice(0, hashIndex) : payload;
    const url = resolveCueUrl(rawUrl, baseUrl);
    if (!url) continue;

    let coords: { x?: number; y?: number; width?: number; height?: number } = {};
    if (hashIndex >= 0) {
      const nums = payload
        .slice(hashIndex + 6)
        .split(",")
        .map((n) => Number(n.trim()));
      if (nums.length === 4 && nums.every((n) => Number.isFinite(n) && n >= 0)) {
        coords = { x: nums[0], y: nums[1], width: nums[2], height: nums[3] };
      }
    }

    cues.push({ start, end, url, ...coords });
  }

  cues.sort((a, b) => a.start - b.start);
  return cues;
};

/** Binary-searches sorted thumbnail cues for the cue covering `seconds`. */
export const findThumbnailCue = (
  cues: readonly VttThumbnailCue[],
  seconds: number,
): VttThumbnailCue | undefined => {
  let low = 0;
  let high = cues.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const cue = cues[mid]!;
    if (seconds < cue.start) high = mid - 1;
    else if (seconds >= cue.end) low = mid + 1;
    else return cue;
  }
  return undefined;
};

/** Fetches and parses a WebVTT thumbnail storyboard; resolves to `[]` on any failure. */
export const loadVttThumbnails = async (
  url: string,
  signal?: AbortSignal,
): Promise<VttThumbnailCue[]> => {
  if (!isSafeMediaUrl(url) || typeof fetch !== "function") return [];
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) return [];
    const text = await response.text();
    return parseVttThumbnails(text, response.url || url);
  } catch {
    return [];
  }
};
