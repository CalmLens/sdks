/**
 * Encodes a painted test image as a PNG: 8-bit RGBA rows without filtering in stored deflate
 * blocks, as every SDK writes it, so the bytes match across SDKs. Runs anywhere, with no
 * compression library.
 */
export function encodeTestImagePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let row = 0; row < height; row++)
    raw.set(rgba.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1);

  const blocks = Math.max(1, Math.ceil(raw.length / 65535));
  const stream = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  stream.set([0x78, 0x01]);
  let position = 2;
  for (let offset = 0; offset < raw.length || position === 2; offset += 65535) {
    const block = raw.subarray(offset, offset + 65535);
    const length = block.length;
    stream.set(
      [
        offset + length >= raw.length ? 1 : 0,
        length & 0xff,
        length >> 8,
        ~length & 0xff,
        (~length >> 8) & 0xff,
      ],
      position,
    );
    stream.set(block, position + 5);
    position += 5 + length;
  }
  writeUint32(stream, position, adler32(raw));

  const header = new Uint8Array(13);
  writeUint32(header, 0, width);
  writeUint32(header, 4, height);
  header.set([8, 6, 0, 0, 0], 8);
  return concat([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk("IHDR", header),
    chunk("IDAT", stream),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

function chunk(kind: string, body: Uint8Array): Uint8Array {
  const typed = new Uint8Array(4 + body.length);
  for (let i = 0; i < 4; i++) typed[i] = kind.charCodeAt(i);
  typed.set(body, 4);
  const out = new Uint8Array(12 + body.length);
  writeUint32(out, 0, body.length);
  out.set(typed, 4);
  writeUint32(out, 8 + body.length, crc32(typed));
  return out;
}

function writeUint32(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value >>> 24;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

let crcTable: Uint32Array | undefined;

function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}
