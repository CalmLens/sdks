import Foundation

/// Renders a ThumbHash as the small PNG the CDN serves for an asset's `placeholder` resource, byte
/// for byte like the CDN's renderer: the ThumbHash decoded to RGBA, stored uncompressed.
enum Placeholder {
  /// PNG bytes for a base64 ThumbHash.
  static func png(_ hash: String) -> Data {
    let (width, height, pixels) = rgba(Array(Data(base64Encoded: hash) ?? Data()))
    return encode(width, height, pixels)
  }

  /// The decoded channels of a ThumbHash.
  struct Channels {
    var lDC: Double, pDC: Double, qDC: Double, aDC: Double
    var l: [Double], p: [Double], q: [Double], a: [Double]
  }

  /// Decodes ThumbHash bytes to its width, height and RGBA pixels (RGB not premultiplied).
  static func rgba(_ bytes: [UInt8]) -> (Int, Int, [UInt8]) {
    let hash = { (index: Int) -> Int in index < bytes.count ? Int(bytes[index]) : 0 }
    let header = hash(0) | (hash(1) << 8) | (hash(2) << 16)
    let alpha = (header >> 23) == 1
    let landscape = ((hash(3) | (hash(4) << 8)) >> 15) == 1
    let short = alpha ? 5 : 7
    let lx = max(3, landscape ? short : hash(3) & 7)
    let ly = max(3, landscape ? hash(3) & 7 : short)
    let found = channels(hash, header, alpha, lx, ly)
    let ratio = aspectRatio(hash)
    let width = Int((ratio > 1 ? 32 : 32 * ratio).rounded())
    let height = Int((ratio > 1 ? 32 / ratio : 32).rounded())
    var pixels: [UInt8] = []
    pixels.reserveCapacity(width * height * 4)
    for y in 0..<height {
      for x in 0..<width {
        let fx = (0..<max(lx, alpha ? 5 : 3)).map { cx in cos(Double.pi / Double(width) * (Double(x) + 0.5) * Double(cx)) }
        let fy = (0..<max(ly, alpha ? 5 : 3)).map { cy in cos(Double.pi / Double(height) * (Double(y) + 0.5) * Double(cy)) }
        pixels.append(contentsOf: pixel(found, fx, fy, lx, ly, alpha))
      }
    }
    return (width, height, pixels)
  }

  /// The DC values and AC coefficients of the luminance, colour and alpha channels.
  static func channels(_ hash: (Int) -> Int, _ header: Int, _ alpha: Bool, _ lumCols: Int, _ lumRows: Int) -> Channels {
    let header16 = hash(3) | (hash(4) << 8)
    var index = 0
    let start = alpha ? 6 : 5
    func decode(_ cols: Int, _ rows: Int, _ scale: Double) -> [Double] {
      var values: [Double] = []
      eachTerm(cols, rows) { _, _, _ in
        values.append(((Double((hash(start + (index >> 1)) >> ((index & 1) << 2)) & 15) / 7.5) - 1) * scale)
        index += 1
      }
      return values
    }
    let lDC = Double(header & 63) / 63.0
    let pDC = (Double((header >> 6) & 63) / 31.5) - 1
    let qDC = (Double((header >> 12) & 63) / 31.5) - 1
    let aDC = alpha ? Double(hash(5) & 15) / 15.0 : 1.0
    let l = decode(lumCols, lumRows, Double((header >> 18) & 31) / 31.0)
    let p = decode(3, 3, Double((header16 >> 3) & 63) / 63.0 * 1.25)
    let q = decode(3, 3, Double((header16 >> 9) & 63) / 63.0 * 1.25)
    let a = alpha ? decode(5, 5, Double(hash(5) >> 4) / 15.0) : []
    return Channels(lDC: lDC, pDC: pDC, qDC: qDC, aDC: aDC, l: l, p: p, q: q, a: a)
  }

  /// Calls `body` with the index of each AC coefficient of a `cols` by `rows` channel and its cosine indexes.
  static func eachTerm(_ cols: Int, _ rows: Int, _ body: (Int, Int, Int) -> Void) {
    var index = 0
    for cy in 0..<rows {
      var cx = cy == 0 ? 1 : 0
      while cx * rows < cols * (rows - cy) {
        body(index, cx, cy)
        index += 1
        cx += 1
      }
    }
  }

  static func pixel(_ channels: Channels, _ cosX: [Double], _ cosY: [Double], _ lumCols: Int, _ lumRows: Int, _ alpha: Bool) -> [UInt8] {
    var l = channels.lDC
    eachTerm(lumCols, lumRows) { j, cx, cy in l += channels.l[j] * cosX[cx] * cosY[cy] * 2 }
    var p = channels.pDC
    var q = channels.qDC
    eachTerm(3, 3) { j, cx, cy in
      let f = cosX[cx] * cosY[cy] * 2
      p += channels.p[j] * f
      q += channels.q[j] * f
    }
    var a = channels.aDC
    if alpha { eachTerm(5, 5) { j, cx, cy in a += channels.a[j] * cosX[cx] * cosY[cy] * 2 } }
    let b = l - (2 / 3.0 * p)
    let r = ((3 * l) - b + q) / 2
    return [r, r - q, b, a].map { UInt8(max(0, 255 * min(1, $0))) }
  }

  static func aspectRatio(_ hash: (Int) -> Int) -> Double {
    let short = hash(2) & 128 != 0 ? 5 : 7
    let sides = hash(4) & 128 != 0 ? (short, hash(3) & 7) : (hash(3) & 7, short)
    return Double(sides.0) / Double(sides.1)
  }

  /// An uncompressed PNG: one stored deflate block per scanline.
  static func encode(_ width: Int, _ height: Int, _ rgba: [UInt8]) -> Data {
    let row = (width * 4) + 1
    let lines = (0..<height).map { y in [UInt8(0)] + rgba[(y * width * 4)..<((y + 1) * width * 4)] }
    var data: [UInt8] = [0x78, 0x01]
    for (y, line) in lines.enumerated() {
      data.append(y + 1 < height ? 0 : 1)
      data += littleEndian16(row) + littleEndian16(row ^ 0xffff)
      data += line
    }
    data += bigEndian32(adler32(lines.flatMap { $0 }))
    func chunk(_ type: String, _ body: [UInt8]) -> [UInt8] {
      let typed = Array(type.utf8) + body
      return bigEndian32(UInt32(body.count)) + typed + bigEndian32(crc32(typed))
    }
    let header = bigEndian32(UInt32(width)) + bigEndian32(UInt32(height)) + [8, 6, 0, 0, 0]
    let signature: [UInt8] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    return Data(signature + chunk("IHDR", header) + chunk("IDAT", data) + chunk("IEND", []))
  }

  static func adler32(_ bytes: [UInt8]) -> UInt32 {
    var a: UInt32 = 1
    var b: UInt32 = 0
    for byte in bytes {
      a = (a + UInt32(byte)) % 65521
      b = (b + a) % 65521
    }
    return (b << 16) | a
  }

  private static let crcTable: [UInt32] = (0..<256).map { value in
    var crc = UInt32(value)
    for _ in 0..<8 { crc = crc & 1 != 0 ? 0xedb8_8320 ^ (crc >> 1) : crc >> 1 }
    return crc
  }

  static func crc32(_ bytes: [UInt8]) -> UInt32 {
    var crc: UInt32 = 0xffff_ffff
    for byte in bytes { crc = crcTable[Int((crc ^ UInt32(byte)) & 0xff)] ^ (crc >> 8) }
    return crc ^ 0xffff_ffff
  }

  private static func littleEndian16(_ value: Int) -> [UInt8] { [UInt8(value & 0xff), UInt8((value >> 8) & 0xff)] }

  private static func bigEndian32(_ value: UInt32) -> [UInt8] {
    [UInt8(value >> 24), UInt8((value >> 16) & 0xff), UInt8((value >> 8) & 0xff), UInt8(value & 0xff)]
  }
}
