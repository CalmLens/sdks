// A local stand-in for CalmLens and your app's server, so the native examples (SwiftUI, Android
// and Expo) show their uploader, media picker and asset views without a project. It answers the
// requests the native views send, with a few generated pictures and a document in folders, and
// stands in for your server's token endpoints. Nothing here is how CalmLens works inside: uploads
// are kept in memory and every one is allowed after a moment.
//
//   bun server.ts            # http://localhost:6480
//
// Point an example at it with its base URLs: `http://localhost:6480/v1` (the API) and
// `http://localhost:6480/cdn/v1` (the CDN). The Android emulator reaches it at 10.0.2.2.

import { deflateSync } from "node:zlib";

const PORT = Number(process.env.PORT ?? 6480);
const PROJECT = "proj_demo";
const UPLOADER = "upl_demo";
/** How long an upload is "checked" before its decision, so the views show each stage. */
const CHECK_MS = 1500;

interface DemoAsset {
  id: string;
  name: string;
  mimeType: string;
  folder: string;
  createdAt: number;
  bytes: Uint8Array;
  width: number | null;
  height: number | null;
  /** An image of it, for documents. */
  preview?: Uint8Array;
  altText: string | null;
  decidedAt?: number;
}

// ---- Pictures ---------------------------------------------------------------------------

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

const crc32 = (bytes: Uint8Array) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type: string, data: Uint8Array) => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
};

type Rgb = [number, number, number];

/** A PNG landscape: a sky fading from `top` to `bottom`, a sun, and hills. */
const landscape = (width: number, height: number, top: Rgb, bottom: Rgb, hill: Rgb, sun: Rgb) => {
  const rows = new Uint8Array(height * (width * 3 + 1));
  const sunX = width * 0.7;
  const sunY = height * 0.35;
  const sunR = height * 0.12;
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    const t = y / height;
    for (let x = 0; x < width; x++) {
      const ridge =
        height * (0.68 + 0.08 * Math.sin(x / (width / 5)) + 0.04 * Math.sin(x / (width / 13)));
      let pixel: Rgb;
      if (y > ridge) {
        const shade = 1 - ((y - ridge) / height) * 0.8;
        pixel = [hill[0] * shade, hill[1] * shade, hill[2] * shade];
      } else if ((x - sunX) ** 2 + (y - sunY) ** 2 < sunR ** 2) {
        pixel = sun;
      } else {
        pixel = [
          top[0] + (bottom[0] - top[0]) * t,
          top[1] + (bottom[1] - top[1]) * t,
          top[2] + (bottom[2] - top[2]) * t,
        ];
      }
      rows.set(pixel.map(Math.round), row + 1 + x * 3);
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", new Uint8Array()),
  ];
  return Buffer.concat(parts);
};

/** A one-page PDF with a title. */
const pdf = (title: string) => {
  const text = `BT /F1 28 Tf 72 700 Td (${title}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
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

// ---- The project's assets ------------------------------------------------------------------

const assets: DemoAsset[] = [];
let nextId = 1;
const newId = () => `asset_demo${String(nextId++).padStart(3, "0")}`;

const picture = (name: string, folder: string, altText: string, colours: [Rgb, Rgb, Rgb, Rgb]) => {
  assets.push({
    id: newId(),
    name,
    mimeType: "image/png",
    folder,
    createdAt: Date.now() - assets.length * 3_600_000,
    bytes: landscape(800, 600, ...colours),
    width: 800,
    height: 600,
    altText,
  });
};

picture("Sunrise.png", "/", "Pink sky over green hills at sunrise", [
  [255, 183, 197],
  [255, 228, 181],
  [76, 140, 74],
  [255, 244, 214],
]);
picture("Midday.png", "/", "A blue sky and a bright sun over rolling hills", [
  [70, 140, 230],
  [170, 210, 255],
  [96, 160, 72],
  [255, 250, 220],
]);
picture("Dusk.png", "/", "A purple dusk over dark hills", [
  [60, 40, 110],
  [240, 120, 90],
  [40, 50, 70],
  [255, 200, 120],
]);
picture("Harbour.png", "/Photos", "Teal water under a pale sky", [
  [150, 200, 220],
  [230, 240, 245],
  [30, 120, 130],
  [255, 255, 240],
]);
picture("Desert.png", "/Photos", "Orange dunes under a hot sun", [
  [255, 170, 80],
  [255, 230, 170],
  [210, 130, 60],
  [255, 250, 200],
]);
picture("Night.png", "/Photos", "A moon over black hills", [
  [10, 15, 40],
  [40, 50, 90],
  [15, 20, 30],
  [240, 240, 220],
]);
picture("Glacier.png", "/Photos/Travel", "Ice-blue mountains", [
  [200, 225, 255],
  [240, 248, 255],
  [150, 190, 220],
  [255, 255, 255],
]);
picture("Meadow.png", "/Photos/Travel", "A yellow meadow at noon", [
  [110, 170, 240],
  [200, 230, 255],
  [200, 190, 60],
  [255, 250, 220],
]);
assets.push({
  id: newId(),
  name: "Field notes.pdf",
  mimeType: "application/pdf",
  folder: "/Documents",
  createdAt: Date.now() - 86_400_000,
  bytes: pdf("Field notes"),
  preview: landscape(612, 792, [250, 250, 250], [235, 235, 235], [210, 210, 210], [250, 250, 250]),
  width: null,
  height: null,
  altText: null,
});

const kind = (mimeType: string) =>
  mimeType.startsWith("image/")
    ? "image"
    : mimeType.startsWith("video/")
      ? "video"
      : mimeType.startsWith("audio/")
        ? "audio"
        : mimeType === "application/pdf"
          ? "document"
          : "file";

const origin = (request: Request) => new URL(request.url).origin;
const assetUrl = (request: Request, asset: DemoAsset) =>
  `${origin(request)}/cdn/v1/assets/${PROJECT}/${asset.id}`;

const picked = (request: Request, asset: DemoAsset) => ({
  id: asset.id,
  name: asset.name,
  mimeType: asset.mimeType,
  kind: kind(asset.mimeType),
  size: asset.bytes.length,
  width: asset.width,
  height: asset.height,
  folder: asset.folder,
  createdAt: asset.createdAt,
  url: assetUrl(request, asset),
  previewUrl:
    asset.preview || kind(asset.mimeType) === "image"
      ? `${assetUrl(request, asset)}/preview`
      : null,
  altText: asset.altText,
});

const accepts = (accept: string | null, mimeType: string) =>
  !accept ||
  accept.split(",").some((pattern) => {
    const want = pattern.trim().toLowerCase();
    return want.endsWith("/*") ? mimeType.startsWith(want.slice(0, -1)) : want === mimeType;
  });

const error = (status: number, code: string, message: string) =>
  Response.json({ code, message }, { status, headers: { "access-control-allow-origin": "*" } });

/**
 * `GET /v1/projects/<project>/picker/assets`: a folder's assets and subfolders, a search's assets, or the
 * assets asked for by ID, such as the files the picker just uploaded.
 */
const pickerList = (request: Request, project: string) => {
  if (project !== PROJECT) return error(404, "project/not-found", "No such project");
  if (!request.headers.get("authorization")?.startsWith("Bearer pkt_demo")) {
    return error(401, "picker/token-invalid", "The picker token is not valid");
  }
  const query = new URL(request.url).searchParams;
  const search = query.get("search")?.trim().toLowerCase();
  const ids = query.get("ids")?.split(",");
  const folder = query.get("folder") ?? "/";
  const accept = query.get("accept");
  const offset = Number(query.get("cursor") ?? 0);
  const limit = Math.min(Number(query.get("limit") ?? 40), 100);
  const matching = assets
    .filter((asset) =>
      ids
        ? ids.includes(asset.id)
        : search
          ? asset.name.toLowerCase().includes(search)
          : asset.folder === folder,
    )
    .filter((asset) => accepts(accept, asset.mimeType))
    .sort((a, b) => b.createdAt - a.createdAt);
  const page = matching.slice(offset, offset + limit);
  const prefix = folder === "/" ? "/" : `${folder}/`;
  const folders =
    search || ids
      ? []
      : [...new Set(assets.map((asset) => asset.folder))]
          .filter((path) => path.startsWith(prefix) && path !== folder)
          .map((path) => prefix + path.slice(prefix.length).split("/")[0])
          .filter((path, index, all) => all.indexOf(path) === index)
          .sort()
          .map((path) => ({ path, name: path.split("/").pop() }));
  return Response.json({
    items: page.map((asset) => picked(request, asset)),
    folders,
    nextCursor: offset + limit < matching.length ? String(offset + limit) : null,
  });
};

// ---- Uploads ----------------------------------------------------------------------------

const uploading = new Map<string, Uint8Array[]>();

const uploaded = (asset: DemoAsset, open: boolean) => {
  const decided = asset.decidedAt !== undefined && asset.decidedAt <= Date.now();
  return {
    id: asset.id,
    name: asset.name,
    uploaderId: UPLOADER,
    createdAt: asset.createdAt,
    upload: {
      status: open ? "uploading" : "completed",
      partsReceived: uploading.get(asset.id)?.length ?? null,
    },
    classification: decided
      ? { status: "completed", failureReason: null, moderation: { decision: "allowed" } }
      : { status: open ? "pending" : "processing", failureReason: null, moderation: null },
  };
};

const finish = (asset: DemoAsset, parts: Uint8Array[]) => {
  asset.bytes = Buffer.concat(parts);
  uploading.delete(asset.id);
  asset.decidedAt = Date.now() + CHECK_MS;
  assets.push(asset);
};

/** `POST /v1/uploaders/<uploader>/assets`: a whole file, or the first of its parts. */
const startUpload = async (request: Request, uploader: string) => {
  if (uploader !== UPLOADER) return error(404, "uploader/not-found", "No such uploader");
  if (!request.headers.get("authorization")?.startsWith("Bearer upt_demo")) {
    return error(401, "upload-token/invalid", "The upload token is not valid");
  }
  const query = new URL(request.url).searchParams;
  // The SDKs send the file part without a filename, which the API accepts but `formData()` reads
  // as text, so give it one first.
  const body = Buffer.from(await request.arrayBuffer());
  const part = body.indexOf('name="file"');
  const named =
    part < 0
      ? body
      : Buffer.concat([
          body.subarray(0, part + 11),
          Buffer.from('; filename="file"'),
          body.subarray(part + 11),
        ]);
  const form = await new Response(named, { headers: request.headers }).formData();
  const options = JSON.parse(String(form.get("options") ?? "{}")) as { name?: string };
  const file = form.get("file");
  if (!(file instanceof Blob)) return error(400, "upload/invalid", "No file");
  const contentType = query.get("contentType") ?? file.type ?? "application/octet-stream";
  const asset: DemoAsset = {
    id: newId(),
    name: options.name ?? "upload",
    mimeType: contentType,
    folder: "/Uploads",
    createdAt: Date.now(),
    bytes: new Uint8Array(),
    width: null,
    height: null,
    altText: null,
  };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (query.get("isFinal") === "false") {
    uploading.set(asset.id, [bytes]);
    pending.set(asset.id, asset);
    return Response.json(uploaded(asset, true), { status: 202 });
  }
  finish(asset, [bytes]);
  return Response.json(uploaded(asset, false), { status: 202 });
};

const pending = new Map<string, DemoAsset>();

/** `POST /v1/uploaders/<uploader>/assets/<asset>/part`: the next part of a file. */
const uploadPart = async (request: Request, id: string) => {
  const asset = pending.get(id);
  const parts = uploading.get(id);
  if (!asset || !parts) return error(409, "upload/not-open", "The upload is not open");
  const query = new URL(request.url).searchParams;
  const number = Number(query.get("partNumber"));
  if (number !== parts.length + 1) {
    return Response.json(
      {
        code: "upload-part/invalid-number",
        message: "Unexpected part",
        details: { expectedPartNumber: parts.length + 1 },
      },
      { status: 409 },
    );
  }
  parts.push(new Uint8Array(await request.arrayBuffer()));
  if (query.get("isFinal") === "true") {
    pending.delete(id);
    finish(asset, parts);
    return Response.json(uploaded(asset, false), { status: 202 });
  }
  return Response.json(uploaded(asset, true), { status: 202 });
};

// ---- The CDN ----------------------------------------------------------------------------

/** What the asset view reads first: the asset's type and what the CDN can serve of it. */
const info = (asset: DemoAsset) => {
  const type = kind(asset.mimeType);
  const image = type === "image";
  const document = asset.mimeType === "application/pdf";
  return {
    id: asset.id,
    projectId: PROJECT,
    type: image ? "image" : document ? "multimedia-document" : "unknown",
    name: asset.name,
    availability: "available",
    altText: asset.altText,
    content: {
      format: asset.mimeType,
      width: asset.width,
      height: asset.height,
      rendered: image
        ? { kind: "image", format: asset.mimeType, width: asset.width, height: asset.height }
        : document
          ? { kind: "pdf", format: "application/pdf" }
          : null,
      preview: image || asset.preview ? { width: 400, height: 300 } : null,
    },
  };
};

/** `GET /cdn/v1/assets/<project>/<asset>/<resource…>`: the file, its preview or its info. */
const cdn = (asset: DemoAsset, resource: string) => {
  const headers = { "access-control-allow-origin": "*", "cache-control": "no-store" };
  if (resource === "info") return Response.json(info(asset), { headers });
  if (resource.startsWith("preview") || resource.startsWith("placeholder")) {
    if (asset.preview)
      return new Response(new Blob([asset.preview as Uint8Array<ArrayBuffer>]), {
        headers: { ...headers, "content-type": "image/png" },
      });
  }
  return new Response(new Blob([asset.bytes as Uint8Array<ArrayBuffer>]), {
    headers: { ...headers, "content-type": asset.mimeType },
  });
};

// ---- Your server's token endpoints ------------------------------------------------------

/** Your server signs these for the signed-in user with its API key; here they're stand-ins. */
const tokens: Record<string, string> = {
  upload: "upt_demo",
  picker: "pkt_demo",
  commenter: "clct_demo",
};

const server = Bun.serve({
  port: PORT,
  hostname: "0.0.0.0",
  async fetch(request) {
    const path = new URL(request.url).pathname;
    let match: RegExpMatchArray | null;
    if ((match = path.match(/^\/tokens\/(\w+)$/)) && tokens[match[1]!]) {
      return Response.json({ token: `${tokens[match[1]!]}_${crypto.randomUUID()}` });
    }
    if (
      request.method === "GET" &&
      (match = path.match(/^\/v1\/projects\/([^/]+)\/picker\/assets$/))
    ) {
      return pickerList(request, decodeURIComponent(match[1]!));
    }
    if (request.method === "POST" && (match = path.match(/^\/v1\/uploaders\/([^/]+)\/assets$/))) {
      return startUpload(request, decodeURIComponent(match[1]!));
    }
    if (
      request.method === "POST" &&
      (match = path.match(/^\/v1\/uploaders\/[^/]+\/assets\/([^/]+)\/part$/))
    ) {
      return uploadPart(request, decodeURIComponent(match[1]!));
    }
    if (
      request.method === "GET" &&
      (match = path.match(/^\/v1\/uploaders\/[^/]+\/assets\/([^/]+)$/))
    ) {
      const asset = assets.find((each) => each.id === match![1]) ?? pending.get(match[1]!);
      return asset
        ? Response.json(uploaded(asset, pending.has(asset.id)))
        : error(404, "asset/not-found", "No such asset");
    }
    if (
      request.method === "GET" &&
      (match = path.match(/^\/cdn\/v1\/assets\/[^/]+\/([^/]+)(?:\/(.*))?$/))
    ) {
      const asset = assets.find((each) => each.id === match![1]);
      if (!asset) return error(404, "asset/not-found", "No such asset");
      return cdn(asset, match[2] ?? "");
    }
    return error(404, "route/not-found", `No route for ${request.method} ${path}`);
  },
});

// biome-ignore lint/suspicious/noConsole: CLI startup output.
console.log(
  [
    `CalmLens native examples' demo server on ${server.url}`,
    `  API  ${server.url}v1   CDN  ${server.url}cdn/v1`,
    `  project ${PROJECT}   uploader ${UPLOADER}   asset ${assetUrl(new Request(server.url), assets[1]!)}`,
  ].join("\n"),
);
