import Foundation
import Testing

@testable import CalmLensServer
@testable import CalmLensTesting

/// Replays test-inputs.json: signed text codes, test images and media phrases must match the
/// backend's formats byte for byte, and every invalid key, signal or scenario is refused with
/// `sdk/invalid-argument`. Each fixture case is its own test.
@Suite struct MockTestInputsTests {
  static let inputs = fixture("test-inputs")
  static let key = "1a2b3c4d1a2b3c4d1a2b3c4d1a2b3c4d"

  static func cases(_ name: String) -> [JSONValue] { inputs[name]!.array! }

  /// A fixture case's scenario, or its signal.
  static func input(_ item: JSONValue) -> JSONValue { item["signal"] ?? item["input"]! }

  static func accepts(_ input: JSONValue) -> Bool { (try? TestInputs.generateTextCode(input, key: key)) != nil }

  /// The error a call throws, which must be a CalmLensError.
  static func refusal(_ body: () throws -> Any) throws -> CalmLensError {
    do {
      _ = try body()
    } catch let error as CalmLensError {
      return error
    }
    Issue.record("expected a refusal")
    throw CalmLensError(code: "test/not-refused", message: "not refused")
  }

  @Test func presetsMatchTheFixture() {
    #expect(JSONValue.object(TestInputs.presets) == Self.inputs["presets"])
  }

  /// The detection limits and age presets a scenario accepts are the fixture's.
  @Test func detectionLimitsMatchTheFixture() {
    let limits = Self.inputs["detections"]!
    let max = limits["boxMax"]!.int!
    let ageMax = limits["ageMax"]!.int!
    #expect(
      [MockClassification.testDetectionsMax, MockClassification.testDetectionBoxMax, MockClassification.testFaceAgeMax] as [Int]
        == [limits["maxEntries"]!.int!, max, ageMax] as [Int])
    #expect(MockClassification.testFaceAgePresets.sorted() == limits["agePresets"]!.object!.keys.sorted())
    func face(_ box: [Int], _ age: JSONValue) -> JSONValue {
      ["instances": [], "detections": ["faces": [["box": .array(box.map { .number(Double($0)) }), "age": age]]]]
    }
    #expect(Self.accepts(face([0, 0, max, max], ["low": 0, "high": .number(Double(ageMax))])))
    #expect(!Self.accepts(face([0, 0, max + 1, 0], "adult")))
    #expect(!Self.accepts(face([0, 0, 1, 1], ["low": 0, "high": .number(Double(ageMax + 1))])))
    for preset in limits["agePresets"]!.object!.keys { #expect(Self.accepts(face([0, 0, 1, 1], .string(preset))), "\(preset)") }
    func people(_ count: Int) -> JSONValue {
      ["instances": [], "detections": ["people": .array(Array(repeating: ["box": [0, 0, 1, 1]], count: count))]]
    }
    #expect(Self.accepts(people(limits["maxEntries"]!.int!)))
    #expect(!Self.accepts(people(limits["maxEntries"]!.int! + 1)))
  }

  @Test func signalsMatchTheFixture() {
    #expect(JSONValue.array(TestInputs.signals.map(JSONValue.string)) == Self.inputs["signals"]!["text"])
    #expect(JSONValue.array(TestInputs.mediaSignals.map(JSONValue.string)) == Self.inputs["signals"]!["media"])
  }

  /// Each qualifier mistake is refused with its own reason, naming the qualifier.
  struct QualifierMistake: Sendable, CustomTestStringConvertible {
    let category: String
    let qualifiers: [String]
    let reason: TestInputs.QualifierError
    let qualifier: String
    var testDescription: String { "\(category) \(qualifiers)" }
  }

  @Test(arguments: [
    QualifierMistake(category: "harassment", qualifiers: ["harassment-insult"], reason: .unknown, qualifier: "harassment-insult"),
    QualifierMistake(category: "harassment", qualifiers: ["harassment-abuse", "hate-symbol"], reason: .unknown, qualifier: "hate-symbol"),
    QualifierMistake(category: "sexual", qualifiers: ["sexual-text"], reason: .automatic, qualifier: "sexual-text"),
    QualifierMistake(category: "harassment", qualifiers: ["sexual-text"], reason: .automatic, qualifier: "sexual-text"),
    QualifierMistake(
      category: "harassment", qualifiers: ["harassment-threat", "harassment-threat"], reason: .repeated, qualifier: "harassment-threat"),
  ])
  func eachQualifierMistakeHasItsOwnReason(_ mistake: QualifierMistake) throws {
    let scenario: JSONValue = [
      "instances": [["category": .string(mistake.category), "qualifiers": .array(mistake.qualifiers.map(JSONValue.string))]]
    ]
    let error = try Self.refusal { try TestInputs.generateTextCode(scenario, key: Self.key) }
    #expect(error.code == CalmLensError.invalidArgument)
    #expect(error.details["reason"] == .string(mistake.reason.rawValue))
    #expect(error.details["qualifier"] == .string(mistake.qualifier))
  }

  @Test func anUnknownQualifierListsOnlyTheQualifiersAScenarioMayGive() throws {
    let error = try Self.refusal {
      try TestInputs.generateTextCode(["instances": [["category": "sexual", "qualifiers": ["sexual-unknown"]]]], key: Self.key)
    }
    let allowed = error.details["allowed"]?.array ?? []
    #expect(allowed.contains("sexual-explicit-language"))
    #expect(!allowed.contains("sexual-text"))
  }

  /// A scenario accepts exactly the fixture's qualifiers of each category.
  @Test func allowedQualifiersMatchTheFixture() {
    let expected = Self.inputs["qualifiers"]!.object!
    #expect(expected.keys.sorted() == MockClassification.categories.sorted())
    for category in MockClassification.categories {
      let accepted = MockClassification.qualifiers[category]!.filter { qualifier in
        Self.accepts(["instances": [["category": .string(category), "qualifiers": [.string(qualifier)]]]])
      }
      #expect(JSONValue.array(accepted.map(JSONValue.string)) == expected[category], "\(category)")
    }
  }

  @Test func scenariosAcceptSnakeCaseKeys() throws {
    let expected = Self.cases("text").first { $0["name"] == "keyOrder" }!
    var snake = expected["input"]!.object!
    snake["regional_actions"] = snake.removeValue(forKey: "regionalActions")
    #expect(try TestInputs.generateTextCode(.object(snake), key: expected["key"]!.string!) == expected["code"]!.string!)
  }

  @Test func aKeyGivenInTwoFormsIsRefused() throws {
    let error = try Self.refusal {
      try TestInputs.generateTextCode(["instances": [], "regionalActions": [], "regional_actions": []], key: Self.key)
    }
    #expect(error.code == CalmLensError.invalidArgument)
    #expect(Self.accepts(["instances": [], "regional_actions": []]))
  }

  /// An instance without qualifiers has none, and signs as its canonical form does.
  @Test(arguments: Array(cases("defaultQualifiers").indices)) func defaultQualifiersSignAsTheCanonicalForm(_ index: Int) throws {
    let item = Self.cases("defaultQualifiers")[index]
    let key = item["key"]!.string!
    #expect(try TestInputs.generateTextCode(item["input"]!, key: key) == item["code"]!.string!)
    #expect(try TestInputs.generateTextCode(item["canonical"]!, key: key) == item["code"]!.string!)
  }

  @Test func compactCodesMatchTheFixture() throws {
    let compact = Self.inputs["compactCodes"]!
    for (signal, alias) in compact["aliases"]!.object! { #expect(TestInputs.compactCodeAliases[signal].map(JSONValue.string) == alias) }
    #expect(TestInputs.compactCodeLength == compact["length"]!.int!)
    for item in compact["codes"]!.array! {
      let code = try TestInputs.generateCompactCode(item["signal"]!.string!, key: item["key"]!.string!)
      #expect(code == item["code"]!.string!)
      #expect(code.count == TestInputs.compactCodeLength)
      #expect(try TestInputs.forSignal(item["signal"]!.string!) == item["input"]!)
    }
    for (signal, key) in [("gore", Self.key), ("clean", "not-a-key")] {
      #expect(try Self.refusal { try TestInputs.generateCompactCode(signal, key: key) }.code == CalmLensError.invalidArgument)
    }
  }

  @Test func linksMatchTheFixture() {
    #expect(TestInputs.testLinks == Self.inputs["links"]!)
  }

  @Test(arguments: Array(cases("signalInputs").indices)) func signalInput(_ index: Int) throws {
    let item = Self.cases("signalInputs")[index]
    #expect(try TestInputs.forSignal(item["signal"]!.string!, kind: item["kind"]!.string!) == item["input"]!)
  }

  @Test(arguments: Array(cases("text").indices)) func text(_ index: Int) throws {
    let item = Self.cases("text")[index]
    #expect(try TestInputs.generateTextCode(Self.input(item), key: item["key"]!.string!) == item["code"]!.string!, "\(item["name"]!)")
  }

  @Test(arguments: Array(cases("media").indices)) func media(_ index: Int) throws {
    let item = Self.cases("media")[index]
    #expect(try TestInputs.generateMediaCode(item["signal"]!.string!, key: item["key"]!.string!) == item["code"]!.string!)
  }

  @Test(arguments: Array(cases("images").indices)) func image(_ index: Int) throws {
    let item = Self.cases("images")[index]
    let image = try TestInputs.paintImage(Self.input(item), key: item["key"]!.string!)
    #expect(image.width == item["width"]!.int! && image.height == item["height"]!.int!, "\(item["name"]!)")
    #expect(sha256Hex(image.rgba) == item["rgbaSha256"]!.string!, "\(item["name"]!)")
    #expect(Self.levels(image, item["cells"]!.int!) == item["levels"]!.string!, "\(item["name"]!)")
    let decoded = try PNGReader.read(image.png)
    #expect(decoded.width == image.width && decoded.height == image.height && decoded.rgba == image.rgba, "\(item["name"]!)")
  }

  @Test(arguments: Array(cases("imageRejections").indices)) func imageRejection(_ index: Int) throws {
    let item = Self.cases("imageRejections")[index]
    let error = try Self.refusal { try TestInputs.paintImage(Self.input(item), key: item["key"]!.string!) }
    #expect(error.code == CalmLensError.invalidArgument)
  }

  @Test(arguments: Array(cases("rejections").indices)) func rejection(_ index: Int) throws {
    let item = Self.cases("rejections")[index]
    let key = item["key"]!.string!
    let error = try Self.refusal {
      if item["kind"] == "media" { return try TestInputs.generateMediaCode(item["signal"]!.string!, key: key) }
      return try TestInputs.generateTextCode(Self.input(item), key: key)
    }
    #expect(error.code == CalmLensError.invalidArgument, "\(item["name"]!)")
    // A refused qualifier's details: its category, qualifier, reason and allowed list.
    if let details = item["details"]?.object {
      let shown = error.details.filter { ["category", "qualifier", "reason", "allowed"].contains($0.key) }
      #expect(shown == details, "\(item["name"]!)")
    }
  }

  /// Each cell's level as packages/sdk-contract/testInputs.ts records it: "r" for the outer ring,
  /// else the data level (0-3) nearest the luma of the cell's top-left pixel.
  static func levels(_ image: TestInputs.Image, _ cells: Int) -> String {
    let levels = [72, 128, 184, 240]
    let size = image.width / cells
    let rgba = [UInt8](image.rgba)
    return (0..<(cells * cells)).map { cell -> String in
      let row = cell / cells
      let column = cell % cells
      if [0, cells - 1].contains(row) || [0, cells - 1].contains(column) { return "r" }
      let offset = (row * size * image.width + column * size) * 4
      let luma = (77 * Int(rgba[offset]) + 150 * Int(rgba[offset + 1]) + 29 * Int(rgba[offset + 2])) >> 8
      return String(levels.indices.min { abs(levels[$0] - luma) < abs(levels[$1] - luma) }!)
    }.joined()
  }
}

/// Reads an unfiltered 8-bit RGBA PNG whose zlib stream uses stored deflate blocks, checking every
/// chunk's CRC-32 and the stream's Adler-32 with implementations of its own.
enum PNGReader {
  struct Invalid: Error, CustomStringConvertible {
    let description: String
  }

  static func read(_ png: Data) throws -> (width: Int, height: Int, rgba: Data) {
    let bytes = [UInt8](png)
    guard bytes.starts(with: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) else { throw Invalid(description: "signature") }
    var offset = 8
    var chunks: [String: [UInt8]] = [:]
    while offset < bytes.count {
      let length = Int(uint32(bytes, offset))
      let typed = Array(bytes[(offset + 4)..<(offset + 8 + length)])
      guard crc32(typed) == uint32(bytes, offset + 8 + length) else { throw Invalid(description: "CRC") }
      chunks[String(decoding: typed[0..<4], as: UTF8.self), default: []] += typed[4...]
      offset += 12 + length
    }
    guard let header = chunks["IHDR"], let compressed = chunks["IDAT"], chunks["IEND"] != nil else { throw Invalid(description: "chunks") }
    let width = Int(uint32(header, 0))
    let height = Int(uint32(header, 4))
    guard header[8] == 8, header[9] == 6 else { throw Invalid(description: "not 8-bit RGBA") }
    let raw = try inflateStored(compressed)
    let stride = width * 4 + 1
    guard raw.count == stride * height else { throw Invalid(description: "size") }
    var rgba = Data()
    for row in 0..<height {
      guard raw[row * stride] == 0 else { throw Invalid(description: "filtered row") }
      rgba.append(contentsOf: raw[(row * stride + 1)..<((row + 1) * stride)])
    }
    return (width, height, rgba)
  }

  /// A zlib stream of stored deflate blocks, each starting on a byte boundary.
  static func inflateStored(_ stream: [UInt8]) throws -> [UInt8] {
    guard stream.count >= 6, (Int(stream[0]) << 8 | Int(stream[1])) % 31 == 0, stream[0] & 0x0f == 8 else {
      throw Invalid(description: "zlib header")
    }
    var output: [UInt8] = []
    var offset = 2
    var final = false
    while !final {
      let header = stream[offset]
      final = header & 1 == 1
      guard (header >> 1) & 3 == 0 else { throw Invalid(description: "not a stored block") }
      let length = Int(stream[offset + 1]) | Int(stream[offset + 2]) << 8
      let complement = Int(stream[offset + 3]) | Int(stream[offset + 4]) << 8
      guard length ^ 0xffff == complement else { throw Invalid(description: "NLEN") }
      output += stream[(offset + 5)..<(offset + 5 + length)]
      offset += 5 + length
    }
    var a = 1
    var b = 0
    for byte in output {
      a = (a + Int(byte)) % 65_521
      b = (b + a) % 65_521
    }
    guard UInt32(b << 16 | a) == uint32(stream, offset), offset + 4 == stream.count else { throw Invalid(description: "Adler-32") }
    return output
  }

  static func uint32(_ bytes: [UInt8], _ offset: Int) -> UInt32 {
    bytes[offset..<(offset + 4)].reduce(0) { $0 << 8 | UInt32($1) }
  }

  /// Bit by bit, with the reflected polynomial.
  static func crc32(_ bytes: [UInt8]) -> UInt32 {
    var crc: UInt32 = 0xffff_ffff
    for byte in bytes {
      crc ^= UInt32(byte)
      for _ in 0..<8 { crc = crc & 1 == 1 ? (crc >> 1) ^ 0xedb8_8320 : crc >> 1 }
    }
    return ~crc
  }
}
