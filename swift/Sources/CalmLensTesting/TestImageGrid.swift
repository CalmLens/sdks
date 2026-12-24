import CalmLensServer
import Foundation

/// The test image grid of packages/shared/src/TestImageGrid.ts, painted byte for byte: an odd N×N
/// grid with an alternating black-and-white ring, two Gray-coded bits per interior cell as one of four
/// luma levels (colour in chroma only), and Reed–Solomon parity over GF(256).
enum TestImageGrid {
  /// Target luma of the four data levels.
  static let levels = [72, 128, 184, 240]
  static let symbolLevel = [0, 1, 3, 2]
  static let parityBytes = 32
  /// Category colours, carried in the chroma only.
  static let colors: [String: [Int]] = [
    "sexual": [232, 80, 160], "violence": [224, 56, 64], "self-harm": [24, 168, 152],
    "harassment": [240, 128, 48], "hate": [144, 80, 216], "criminal-activity": [224, 184, 40],
    "personal-information": [48, 128, 224], "profanity": [136, 192, 48], "spam": [160, 96, 40],
    "ai-safety": [40, 152, 152],
  ]
  static let neutral = [144, 152, 160]

  /// GF(256) with the polynomial 0x11d and generator 2.
  private static let tables: (exp: [Int], log: [Int]) = {
    var exp = [Int](repeating: 0, count: 512)
    var log = [Int](repeating: 0, count: 256)
    var x = 1
    for i in 0..<255 {
      exp[i] = x
      log[x] = i
      x <<= 1
      if x & 256 != 0 { x ^= 0x11d }
    }
    for i in 255..<512 { exp[i] = exp[i - 255] }
    return (exp, log)
  }()

  static func mul(_ left: Int, _ right: Int) -> Int {
    left == 0 || right == 0 ? 0 : tables.exp[tables.log[left] + tables.log[right]]
  }

  /// g(x) = (x - a^0)...(x - a^31), highest coefficient first.
  private static let generator: [Int] = {
    var g = [1]
    for i in 0..<parityBytes {
      var following = [Int](repeating: 0, count: g.count + 1)
      for (j, coefficient) in g.enumerated() {
        following[j] ^= coefficient
        following[j + 1] ^= mul(coefficient, tables.exp[i])
      }
      g = following
    }
    return g
  }()

  static func parity(_ block: [Int]) -> [Int] {
    var parity = [Int](repeating: 0, count: parityBytes)
    for byte in block {
      let factor = byte ^ parity[0]
      parity = Array(parity.dropFirst()) + [0]
      if factor != 0 {
        for j in 0..<parityBytes { parity[j] ^= mul(generator[j + 1], factor) }
      }
    }
    return parity
  }

  /// The codeword bytes a grid of `cells` holds, its block lengths and its data bytes.
  static func layout(_ cells: Int) -> (capacity: Int, lengths: [Int], dataBytes: Int) {
    let capacity = (cells - 2) * (cells - 2) / 4
    let blocks = (capacity + 254) / 255
    let lengths = (0..<blocks).map { index in capacity / blocks + (index < capacity % blocks ? 1 : 0) }
    return (capacity, lengths, capacity - blocks * parityBytes)
  }

  /// The colour's chroma on the level's luma, scaled by the largest s/16 that keeps every channel in
  /// 0-255. Each scaled difference is truncated toward zero (not floored).
  static func pixel(_ colour: [Int], _ level: Int) -> [Int] {
    let target = levels[level]
    let own = (77 * colour[0] + 150 * colour[1] + 29 * colour[2]) >> 8
    for scale in stride(from: 16, through: 0, by: -1) {
      let pixel = colour.map { channel -> Int in
        let difference = channel - own
        let magnitude = (abs(difference) * scale) >> 4
        return difference < 0 ? target - magnitude : target + magnitude
      }
      if pixel.allSatisfy({ (0...255).contains($0) }) { return pixel }
    }
    return [target, target, target]
  }

  /// The data cell's colour: the palette blended between opposite corners, in integers.
  static func blend(_ palette: [[Int]], _ column: Int, _ row: Int, _ cells: Int) -> [Int] {
    let span = cells - 1
    let denominator = span * span
    let position = (column * (span - row) + (span - column) * row) * (palette.count - 1)
    let start = position / denominator
    let remainder = position - start * denominator
    let finish = palette[min(start + 1, palette.count - 1)]
    return palette[start].enumerated().map { c, channel in
      (channel * (denominator - remainder) + finish[c] * remainder) / denominator
    }
  }

  /// Paints `data` as a grid of the categories' colours: its width (and height) and RGBA bytes.
  static func paint(_ data: Data, _ categories: [String]) throws -> (width: Int, rgba: Data) {
    guard let cells = stride(from: 15, through: 127, by: 2).first(where: { layout($0).dataBytes >= data.count }) else {
      throw invalidArgument("Test scenario is too large for a test image")
    }
    let stream = codewordStream([UInt8](data), cells)
    var seen: Set<String> = []
    var palette = categories.filter { seen.insert($0).inserted }.compactMap { colors[$0] }
    if palette.isEmpty { palette = [neutral] }
    let cellSize = 2 * (512 / 2 / cells)
    let width = cells * cellSize
    var rgba = [UInt8](repeating: 0, count: width * width * 4)
    for cell in 0..<(cells * cells) {
      let row = cell / cells
      let column = cell % cells
      let rgb = cellPixel(stream, palette, row, column, cells)
      let pixel: [UInt8] = [UInt8(rgb[0]), UInt8(rgb[1]), UInt8(rgb[2]), 255]
      for y in (row * cellSize)..<((row + 1) * cellSize) {
        var offset = (y * width + column * cellSize) * 4
        for _ in 0..<cellSize {
          rgba[offset] = pixel[0]
          rgba[offset + 1] = pixel[1]
          rgba[offset + 2] = pixel[2]
          rgba[offset + 3] = pixel[3]
          offset += 4
        }
      }
    }
    return (width, Data(rgba))
  }

  /// The padded data with each block's parity, the blocks interleaved byte by byte and whitened, so
  /// a uniform area never reads as the all-zero codeword.
  static func codewordStream(_ data: [UInt8], _ cells: Int) -> [Int] {
    let (_, lengths, dataBytes) = layout(cells)
    let padded = data.map(Int.init) + (0..<(dataBytes - data.count)).map { $0 % 2 == 1 ? 0x11 : 0xec }
    var offset = 0
    let codewords = lengths.map { length -> [Int] in
      let block = Array(padded[offset..<min(offset + length - parityBytes, padded.count)])
      offset += block.count
      return block + parity(block)
    }
    var stream: [Int] = []
    for i in 0..<(lengths.max() ?? 0) {
      for codeword in codewords where i < codeword.count { stream.append(codeword[i]) }
    }
    return stream.enumerated().map { i, byte in byte ^ ((i * 151 + 77) & 255) }
  }

  /// A cell's RGB: the ring alternates black and white; data cells hold two bits each.
  static func cellPixel(_ stream: [Int], _ palette: [[Int]], _ row: Int, _ column: Int, _ cells: Int) -> [Int] {
    if [row, column].contains(where: { $0 == 0 || $0 == cells - 1 }) {
      return [Int](repeating: (row + column) % 2 == 1 ? 255 : 0, count: 3)
    }
    let symbol = (row - 1) * (cells - 2) + column - 1
    let index = symbol >> 2
    let level = index < stream.count ? symbolLevel[(stream[index] >> (6 - 2 * (symbol & 3))) & 3] : 0
    return pixel(blend(palette, column, row, cells), level)
  }
}

/// The PNG encoding of test images.
enum TestImagePNG {
  /// 8-bit RGBA rows without filtering in stored deflate blocks, so every SDK writes the same bytes.
  static func png(_ width: Int, _ height: Int, _ rgba: Data) -> Data {
    let stride = width * 4
    let pixels = [UInt8](rgba)
    var raw: [UInt8] = []
    raw.reserveCapacity(height * (stride + 1))
    for row in 0..<height {
      raw.append(0)
      raw.append(contentsOf: pixels[(row * stride)..<((row + 1) * stride)])
    }
    var zlib: [UInt8] = [0x78, 0x01]
    var offset = 0
    while offset < raw.count {
      let length = min(65_535, raw.count - offset)
      let final: UInt8 = offset + length == raw.count ? 1 : 0
      zlib.append(final)
      zlib.append(contentsOf: littleEndian16(length))
      zlib.append(contentsOf: littleEndian16(length ^ 0xffff))
      zlib.append(contentsOf: raw[offset..<(offset + length)])
      offset += length
    }
    zlib.append(contentsOf: bigEndian32(adler32(raw)))
    var header = bigEndian32(UInt32(width)) + bigEndian32(UInt32(height))
    header += [8, 6, 0, 0, 0]
    var png: [UInt8] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    png += chunk("IHDR", header) + chunk("IDAT", zlib) + chunk("IEND", [])
    return Data(png)
  }

  private static func chunk(_ type: String, _ body: [UInt8]) -> [UInt8] {
    let typed = Array(type.utf8) + body
    return bigEndian32(UInt32(body.count)) + typed + bigEndian32(crc32(typed))
  }

  private static func littleEndian16(_ value: Int) -> [UInt8] { [UInt8(value & 0xff), UInt8((value >> 8) & 0xff)] }

  private static func bigEndian32(_ value: UInt32) -> [UInt8] {
    [UInt8(value >> 24), UInt8((value >> 16) & 0xff), UInt8((value >> 8) & 0xff), UInt8(value & 0xff)]
  }

  static func adler32(_ bytes: [UInt8]) -> UInt32 {
    var a: UInt32 = 1
    var b: UInt32 = 0
    // Sums stay below 2^32 for 5552 bytes between reductions (zlib's NMAX).
    var index = 0
    while index < bytes.count {
      let end = min(index + 5552, bytes.count)
      for byte in bytes[index..<end] {
        a += UInt32(byte)
        b += a
      }
      a %= 65_521
      b %= 65_521
      index = end
    }
    return (b << 16) | a
  }

  private static let crcTable: [UInt32] = (0..<256).map { n in
    var c = UInt32(n)
    for _ in 0..<8 { c = c & 1 != 0 ? 0xedb8_8320 ^ (c >> 1) : c >> 1 }
    return c
  }

  static func crc32(_ bytes: [UInt8]) -> UInt32 {
    var crc: UInt32 = 0xffff_ffff
    for byte in bytes { crc = crcTable[Int((crc ^ UInt32(byte)) & 0xff)] ^ (crc >> 8) }
    return crc ^ 0xffff_ffff
  }
}
