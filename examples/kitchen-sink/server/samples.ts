// Synthetic sample content for the moderation page: a one-page PDF with any line of text, and, when
// the machine has the tools, a short video (ffmpeg) and a spoken clip (macOS `say` and ffmpeg).
// Nothing here calls CalmLens.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

/** Escapes text for a PDF literal string. */
const pdfString = (text: string) => text.replace(/[\\()]/g, (character) => `\\${character}`);

/**
 * A minimal one-page PDF that shows `lines` in Helvetica. Long lines are wrapped at 60 characters,
 * so a test code (which may wrap) stays inside the page box and is extracted as the document's text.
 */
export const buildPdf = (lines: string[]): Uint8Array => {
  const wrapped = lines.flatMap((line) => line.match(/.{1,60}/g) ?? [""]);
  const content = [
    "BT",
    "/F1 11 Tf",
    "14 TL",
    "56 760 Td",
    ...wrapped.map((line) => `(${pdfString(line)}) '`),
    "ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
};

// The server runs inside Vite, under Node, so it uses Node's APIs rather than Bun's.
const run = async ([command, ...args]: string[]) => {
  try {
    await promisify(execFile)(command as string, args, { maxBuffer: 16 * 1024 * 1024 });
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? "";
    throw new Error(`${command} failed: ${stderr.slice(-400)}`);
  }
};

/** Whether `command` is on the PATH. */
const which = (command: string) =>
  (process.env.PATH ?? "")
    .split(delimiter)
    .some((directory) => directory && existsSync(join(directory, command)));

/** Runs `make` in a temporary directory and returns the bytes of the file it names. */
const inTemporaryDirectory = async (make: (directory: string) => Promise<string>) => {
  const directory = await mkdtemp(join(tmpdir(), "calmlens-kitchen-sink-"));
  try {
    return new Uint8Array(await readFile(await make(directory)));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

export const hasFfmpeg = () => which("ffmpeg");
export const hasSpeech = () => hasFfmpeg() && which("say");

/**
 * A four-second H.264 MP4: ffmpeg's synthetic test pattern, or `stillPng` filling the picture
 * (a test image must stay on screen for at least two seconds to count in video).
 */
export const buildVideo = (stillPng?: Uint8Array) =>
  inTemporaryDirectory(async (directory) => {
    const output = join(directory, "clip.mp4");
    const input = stillPng
      ? ["-loop", "1", "-i", await writeTemporary(directory, "still.png", stillPng)]
      : ["-f", "lavfi", "-i", "testsrc=size=640x360:rate=25"];
    await run([
      "ffmpeg",
      "-hide_banner",
      "-loglevel",
      "error",
      ...input,
      "-t",
      "4",
      "-vf",
      stillPng ? "scale=512:512,format=yuv420p" : "format=yuv420p",
      "-c:v",
      "libx264",
      "-movflags",
      "+faststart",
      output,
    ]);
    return output;
  });

/** `text` read aloud by macOS's `say`, as an AAC (M4A) file. */
export const buildSpeech = (text: string) =>
  inTemporaryDirectory(async (directory) => {
    const spoken = join(directory, "speech.aiff");
    const output = join(directory, "speech.m4a");
    await run(["say", "-r", "150", "-o", spoken, text]);
    await run([
      "ffmpeg",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      spoken,
      "-c:a",
      "aac",
      output,
    ]);
    return output;
  });

const writeTemporary = async (directory: string, name: string, bytes: Uint8Array) => {
  const path = join(directory, name);
  await writeFile(path, bytes);
  return path;
};

/** The sample photographs in samples/ (CC0; see samples/PHOTOS.md). */
export const SAMPLE_PHOTOS = {
  lake: { file: "mountain-lake.webp", name: "Mountain lake" },
  kitten: { file: "kitten.webp", name: "Shelter kitten" },
} as const;
export type SamplePhoto = keyof typeof SAMPLE_PHOTOS;

export const readSamplePhoto = async (photo: SamplePhoto) =>
  new Uint8Array(
    await readFile(new URL(`../samples/${SAMPLE_PHOTOS[photo].file}`, import.meta.url)),
  );
