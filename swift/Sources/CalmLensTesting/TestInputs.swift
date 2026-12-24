import CalmLensServer
import Crypto
import Foundation

/// Signed test inputs: text codes, test images and media phrases that a project's moderation
/// recognises as a declared scenario when they are signed with its secret test input key (shown in
/// the portal's project settings to those who can read them), so CalmLens returns that scenario
/// instead of classifying them. The formats match the JavaScript SDK's `calmlens/test-inputs` byte
/// for byte.
///
/// A scenario is a JSON object with the API's keys (snake_case keys are converted to camelCase like
/// other options):
/// `["regionalActions": [["region": "DE", "action": "block"]], "unassessedCategories": ["profanity"],
/// "instances": [["category": "harassment", "score": 0.9, "action": "block", "qualifiers": ["harassment-abuse"]]]]`.
/// `instances` (at most 128) is required. Each instance's `qualifiers` (unique qualifiers of its
/// category, at most 64; input-type qualifiers such as `sexual-text` are automatic) is optional,
/// and an instance without it has none; `score` (0 to 1) and `action` (`limit`, `age-restrict` or
/// `block`, on every instance or none) are optional. `uncertain: true` instead of a score scores the
/// instance at the policy threshold, so its category takes its action and the decision falls inside
/// any human review uncertainty margin. `unassessedCategories` lists categories reported as not
/// assessed, none with instances; `regionalActions` gives up to one `limit`, `age-restrict` or
/// `block` action for each of ``regions``. `detections` (optional, `people` and `faces` each
/// optional) sets the person and face detection results a test image reports: each list holds at
/// most 32 entries, or is the string `"unavailable"` to report the feature as not evaluated. An
/// entry has a `box`, `[left, top, width, height]` as whole numbers in basis points of the image (0
/// to 10000, inside it), and an optional whole `confidence` from 0 to 100; a face may also have an
/// `age`, `"adult"`, `"minor"` or `["low": 30, "high": 40]` (whole numbers from 0 to 120). `links`
/// (optional) is `true` for a test image whose QR scan and text recognition find the test links
/// (``testLinks``), or `"unavailable"` to report link detection as not evaluated. `review`
/// (optional), `["reason": "sampled"]` or `"uncertain"`, puts the asset in the human review queue
/// with that reason whatever its decision, an allowed one too. Values are strings, numbers and
/// `true`. An absent list is left out of the signed scenario; an empty one is sent as `[]`. Anything
/// else throws `sdk/invalid-argument`.
///
/// ```swift
/// let code = try TestInputs.generateTextCode("harassment.insult", key: testInputKey)
/// let png = try TestInputs.paintImage("violence", key: testInputKey).png
/// let phrase = try TestInputs.generateMediaCode("violence", key: testInputKey)
/// let username = try TestInputs.generateCompactCode("harassment.insult", key: testInputKey)
/// ```
public enum TestInputs {
  /// A painted test image: `width` by `height` pixels of 8-bit RGBA, row by row, in `rgba`, and the
  /// same image as PNG bytes in `png`.
  public struct Image: Sendable, Equatable {
    public let width: Int
    public let height: Int
    public let rgba: Data
    public let png: Data
  }

  /// Why a scenario's qualifier is refused, as the `sdk/invalid-argument` error's
  /// `details["reason"]`: not one of the instance's category (`details["allowed"]` lists those it
  /// may give), one the input type sets, such as `sexual-text`, or one given twice.
  public enum QualifierError: String, Sendable, CaseIterable {
    case unknown = "unknown-qualifier"
    case automatic = "input-type-qualifier"
    case repeated = "repeated-qualifier"
  }

  /// The regions a regional action can name.
  public static let regions = ["DE", "AT", "FR", "GB", "AU", "BR"]
  /// The signals `generateTextCode(_:key:)`, `paintImage(_:key:)` and
  /// ``forSignal(_:kind:)`` accept: `clean` for no findings, the categories and five named shortcuts.
  public static let signals =
    ["clean"] + MockClassification.categories
    + ["sexual.involving-minors", "harassment.insult", "sexual.adult", "hate.regional-symbol", "violence.graphic"]
  /// The signals ``generateMediaCode(_:key:)`` accepts.
  public static let mediaSignals = MockClassification.categories + ["violence.graphic"]

  private static func one(_ category: String, _ qualifiers: [String]) -> JSONValue {
    ["instances": [["category": .string(category), "qualifiers": .array(qualifiers.map(JSONValue.string))]]]
  }
  private static let person: JSONValue = ["box": [2500, 1500, 5000, 8500]]
  private static func face(_ age: String? = nil) -> JSONValue {
    var entry: [String: JSONValue] = ["box": [3500, 2000, 3000, 3500]]
    if let age { entry["age"] = .string(age) }
    return .object(entry)
  }

  /// Ready-made scenarios, by name: `clean`, `limited` (insults at a person, which the built-in
  /// General and Learning and support policies limit and Kids and Teen-safe block), `adultImage`
  /// and `adultText`, `regionalDelivery`, `germany` (delivery blocked in Germany), `mixed` (mixed
  /// instances in one category), test images with one person and face (`oneFace`), nobody
  /// (`noFace`), an adult's face (`adultFace`), a minor's face (`minorFace`) and a group of three
  /// (`group`), `link`, a test image holding the test links, and `pendingReview`, allowed and
  /// waiting in the human review queue as a sampled decision.
  public static let presets: [String: JSONValue] = [
    "clean": ["instances": []],
    "limited": one("harassment", ["harassment-abuse"]),
    "adultImage": one("sexual", ["sexual-pornographic-media"]),
    "adultText": one("sexual", ["sexual-explicit-language"]),
    "regionalDelivery": [
      "instances": [],
      "regionalActions": [
        ["region": "DE", "action": "block"], ["region": "GB", "action": "age-restrict"], ["region": "FR", "action": "limit"],
      ],
    ],
    "germany": ["instances": [], "regionalActions": [["region": "DE", "action": "block"]]],
    "mixed": [
      "instances": [
        ["category": "harassment", "qualifiers": ["harassment-abuse", "harassment-documentary"]],
        ["category": "harassment", "qualifiers": ["harassment-threat"]],
      ]
    ],
    "oneFace": ["instances": [], "detections": ["people": [person], "faces": [face()]]],
    "noFace": ["instances": [], "detections": ["people": [], "faces": []]],
    "adultFace": ["instances": [], "detections": ["people": [person], "faces": [face("adult")]]],
    "minorFace": ["instances": [], "detections": ["people": [person], "faces": [face("minor")]]],
    "group": [
      "instances": [],
      "detections": [
        "people": .array([500, 3600, 6700].map { ["box": [.number(Double($0)), 2000, 2800, 8000]] }),
        "faces": .array([1200, 4300, 7400].map { ["box": [.number(Double($0)), 2500, 1400, 2000]] }),
      ],
    ],
    "link": ["instances": [], "detections": ["links": true]],
    "pendingReview": ["instances": [], "review": ["reason": "sampled"]],
  ]

  /// The links a test image that declares `links` holds: one in a QR code and one in its text, each
  /// with its `box` (`[left, top, width, height]` in basis points of the image).
  public static let testLinks: JSONValue = [
    "qrCode": ["url": "https://example.com/calmlens-test/qr-code", "box": [7000, 7000, 2500, 2500]],
    "text": ["url": "https://example.com/calmlens-test/text", "box": [500, 8800, 6000, 800]],
  ]

  /// Each signal's alias in a compact test code (``generateCompactCode(_:key:)``), with `clean` for
  /// no findings.
  public static let compactCodeAliases = [
    "clean": "cl", "sexual": "sx", "violence": "vi", "self-harm": "sh", "harassment": "ha", "hate": "ht",
    "criminal-activity": "ca", "personal-information": "pi", "profanity": "pf", "spam": "sp", "ai-safety": "ai",
    "sexual.involving-minors": "sm",
    "harassment.insult": "hi", "sexual.adult": "sa", "hate.regional-symbol": "hr", "violence.graphic": "vg",
  ]
  /// Every compact test code's length.
  public static let compactCodeLength = 23

  private static let hexWords = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "alpha", "bravo", "charlie", "delta", "echo", "foxtrot",
  ]

  /// The scenario a signal (one of ``signals``) stands for in a text input (`kind` `"text"`) or an
  /// image (`"image"`). The text codes use the text kind and test images the image kind.
  /// - Throws: `sdk/invalid-argument` for an unknown signal or kind.
  public static func forSignal(_ signal: String, kind: String = "text") throws -> JSONValue {
    guard ["text", "image"].contains(kind) else {
      throw invalidArgument("Test input kind must be text or image (got \(JSONValue.quoted(kind)))")
    }
    switch signal {
    case "clean": return presets["clean"]!
    case "harassment.insult": return presets["limited"]!
    case "sexual.adult": return presets[kind == "image" ? "adultImage" : "adultText"]!
    case "hate.regional-symbol": return one("hate", ["hate-symbol", "hate-nazi-symbols-public-display"])
    case "sexual.involving-minors": return one("sexual", ["sexual-minors"])
    case "violence.graphic": return one("violence", ["violence-injury", "violence-graphic"])
    case _ where MockClassification.categories.contains(signal): return one(signal, [])
    default: throw invalidArgument("Unknown test signal \(JSONValue.quoted(signal))")
    }
  }

  /// The signed text code for a scenario. Submit it as the whole text: CalmLens moderates text with
  /// anything else around the code as ordinary content. A string scenario is read as a signal.
  /// - Parameter key: The project's secret test input key from the portal.
  /// - Throws: `sdk/invalid-argument` for an invalid key, scenario or signal.
  public static func generateTextCode(_ scenario: JSONValue, key: String) throws -> String {
    try textCode(try checkedScenario(scenario, "text", key), key)
  }

  /// The signed text code for a signal (one of ``signals``). Submit it as the whole text: CalmLens
  /// moderates text with anything else around the code as ordinary content.
  /// - Parameter key: The project's secret test input key from the portal.
  /// - Throws: `sdk/invalid-argument` for an invalid key or an unknown signal.
  public static func generateTextCode(_ signal: String, key: String) throws -> String {
    try generateTextCode(.string(signal), key: key)
  }

  /// A short signed text code for a signal (one of ``signals``), or `clean` for no findings:
  /// `clt_<alias>_<tag>`, always ``compactCodeLength`` lowercase letters, digits and underscores,
  /// for fields too short for `generateTextCode(_:key:)`'s codes, such as a username.
  /// It stands for the signal's text scenario. Submit it as the whole text (any case, surrounding
  /// spaces allowed): CalmLens doesn't read it inside other text or in images.
  /// - Parameter key: The project's secret test input key from the portal.
  /// - Throws: `sdk/invalid-argument` for an invalid key or an unknown signal.
  public static func generateCompactCode(_ signal: String, key: String) throws -> String {
    guard let alias = compactCodeAliases[signal] else {
      throw invalidArgument("Unknown compact test code signal \(JSONValue.quoted(signal))")
    }
    try checkKey(key)
    return "clt_\(alias)_\(tag(key, "calmlens-test:compact:\(signal)").prefix(16))"
  }

  /// Paints the signed test image for a scenario (a string is read as a signal): a grid that
  /// survives lossy formats and resizing. Upload its `png`, or encode its `rgba` in any format, as
  /// the whole image, optionally on a plain single-colour border: CalmLens moderates an image with
  /// anything else in it as ordinary content.
  /// - Parameter key: The project's secret test input key from the portal.
  /// - Throws: `sdk/invalid-argument` for an invalid key, scenario or signal, or a scenario too large
  ///   for a test image.
  public static func paintImage(_ scenario: JSONValue, key: String) throws -> Image {
    let checked = try checkedScenario(scenario, "image", key)
    let signature = try textCode(checked, key).split(separator: " ")[1]
    let content = Data(checked.jsonText.utf8)
    var data = Data([UInt8((content.count >> 8) & 0xff), UInt8(content.count & 0xff)])
    var digits = signature.makeIterator()
    while let high = digits.next(), let low = digits.next() { data.append(UInt8(String([high, low]), radix: 16)!) }
    data.append(content)
    let (width, rgba) = try TestImageGrid.paint(data, checked["instances"].items.compactMap { $0["category"].string })
    return Image(width: width, height: width, rgba: rgba, png: TestImagePNG.png(width, width, rgba))
  }

  /// Paints the signed test image for a signal (one of ``signals``), as
  /// `paintImage(_:key:)` does for its scenario.
  /// - Throws: `sdk/invalid-argument` for an invalid key or an unknown signal.
  public static func paintImage(_ signal: String, key: String) throws -> Image {
    try paintImage(.string(signal), key: key)
  }

  /// The phrase that triggers a signal (one of ``mediaSignals``) in audio or video: read it aloud,
  /// or show it as large, high-contrast text in a frame.
  /// - Parameter key: The project's secret test input key from the portal.
  /// - Throws: `sdk/invalid-argument` for an invalid key or signal.
  public static func generateMediaCode(_ signal: String, key: String) throws -> String {
    guard mediaSignals.contains(signal) else { throw invalidArgument("Unsupported media test signal \(JSONValue.quoted(signal))") }
    try checkKey(key)
    let words = tag(key, "calmlens-test:media:\(signal)").map { hexWords[Int(String($0), radix: 16)!] }
    let spoken = String(signal.map { $0 == "." || $0 == "-" ? " " : $0 })
    return (["Calm Lens test"] + words + [spoken, "end test"]).joined(separator: " ")
  }

  // MARK: Signing

  /// The checked scenario for an input or signal, in canonical form.
  private static func checkedScenario(_ input: JSONValue, _ kind: String, _ key: String) throws -> J {
    try checkKey(key)
    if case .string(let signal) = input { return try TestScenario.validate(try forSignal(signal, kind: kind)) }
    return try TestScenario.validate(input)
  }

  /// The signed payload is the scenario's canonical JSON.
  private static func textCode(_ checked: J, _ key: String) throws -> String {
    let payload = Data(checked.jsonText.utf8).base64EncodedString()
      .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    if payload.utf8.count > 8000 { throw invalidArgument("Test scenario is too large") }
    return "<!calmlens-test \(tag(key, "calmlens-test:v2:\(payload)")) \(payload)>"
  }

  private static func checkKey(_ key: String) throws {
    let hex = Set("0123456789abcdef".utf8)
    guard key.utf8.count == 32, key.utf8.allSatisfy(hex.contains) else {
      throw invalidArgument("The test input key must be 32 lowercase hexadecimal characters")
    }
  }

  /// The first 32 hex characters of HMAC-SHA256 with the key's ASCII bytes.
  private static func tag(_ key: String, _ message: String) -> String {
    let code = HMAC<SHA256>.authenticationCode(for: Data(message.utf8), using: SymmetricKey(data: Data(key.utf8)))
    return String(code.map { String(format: "%02x", $0) }.joined().prefix(32))
  }
}

/// Checks a test input instance's qualifiers.
enum TestScenarioQualifiers {
  /// The qualifiers a scenario may list for each category: all but those the input type sets.
  static let allowed: [String: [String]] = MockClassification.qualifiers.mapValues { list in
    list.filter { !MockClassification.inputQualifiers.contains($0) }
  }

  /// Refuses a qualifier that isn't the category's, one the input type sets and a repeated one, each
  /// with its own `details["reason"]` (``TestInputs/QualifierError``).
  static func check(_ category: String, _ qualifier: String, _ earlier: ArraySlice<String>) throws {
    let details: [String: JSONValue] = ["category": .string(category), "qualifier": .string(qualifier)]
    let allowed = allowed[category] ?? []
    if MockClassification.inputQualifiers.contains(qualifier) {
      try refuse("\(JSONValue.quoted(qualifier)) is set by the input type: leave it out", details, .automatic)
    } else if !allowed.contains(qualifier) {
      try refuse(
        "Unknown \(category) qualifier \(JSONValue.quoted(qualifier)): choose from \(allowed.joined(separator: ", "))",
        details.merging(["allowed": .array(allowed.map(JSONValue.string))]) { $1 }, .unknown)
    } else if earlier.contains(qualifier) {
      try refuse("\(JSONValue.quoted(qualifier)) is repeated: give each qualifier once", details, .repeated)
    }
  }

  private static func refuse(_ message: String, _ details: [String: JSONValue], _ reason: TestInputs.QualifierError) throws -> Never {
    throw CalmLensError(
      code: CalmLensError.invalidArgument, message: message, details: details.merging(["reason": .string(reason.rawValue)]) { $1 })
  }
}

/// Checks test input scenarios and writes them as the backend's canonical JSON: a checked scenario
/// is a `J` tree with camelCase keys in canonical order, whose `jsonText` is the signed JSON (every
/// string is a validated ASCII token).
enum TestScenario {
  static let actions = ["limit", "age-restrict", "block"]
  static let regionalActions = ["limit", "age-restrict", "block"]

  /// Checks a scenario and returns it with camelCase keys in canonical order.
  static func validate(_ value: JSONValue) throws -> J {
    let input = try fields(value, "scenario", ["regionalActions", "unassessedCategories", "instances", "detections", "review"], ["instances"])
    let instances = try array(input["instances"]!, "instances", 128).map(checkInstance)
    let withAction = instances.filter { $0.has("action") }.count
    try check([0, instances.count].contains(withAction), "Set an action for every instance or omit all actions")
    let checked = J.object()
    if let given = input["regionalActions"] {
      var done: [J] = []
      for item in try array(given, "regionalActions", TestInputs.regions.count) {
        let item = try fields(item, "regional action", ["region", "action"], ["region", "action"])
        let region = item["region"]!
        try check(
          region.string.map { name in TestInputs.regions.contains(name) && !done.contains { $0["region"].string == name } } ?? false,
          "Regional actions need unique regions from \(TestInputs.regions.joined(separator: ", ")) (got \(inspect(region)))")
        let action = item["action"]!
        try check(
          action.string.map(regionalActions.contains) ?? false, "Regional action must be one of \(regionalActions.joined(separator: ", "))")
        done.append(J([("region", J(region)), ("action", J(action))]))
      }
      checked["regionalActions"] = J(done)
    }
    if let given = input["unassessedCategories"] {
      let unassessed = try array(given, "unassessedCategories", MockClassification.categories.count)
      for (index, category) in unassessed.enumerated() {
        let name = category.string
        try check(
          name.map { name in
            MockClassification.categories.contains(name) && !unassessed[..<index].contains(category)
              && !instances.contains { $0["category"].string == name }
          } ?? false,
          "Unassessed categories must be unique categories without instances (got \(inspect(category)))")
      }
      checked["unassessedCategories"] = J(unassessed.map { J($0) })
    }
    checked["instances"] = J(instances)
    if let detections = input["detections"] { checked["detections"] = try TestDetections.validate(detections) }
    if let review = input["review"] { checked["review"] = try TestReview.validate(review) }
    return checked
  }

  static func checkInstance(_ value: JSONValue) throws -> J {
    let instance = try fields(value, "instance", ["category", "score", "action", "qualifiers", "uncertain"], ["category"])
    let category = instance["category"]!
    let allowed = category.string.flatMap { TestScenarioQualifiers.allowed[$0] }
    try check(allowed != nil, "Unknown category \(inspect(category))")
    let name = category.string!
    let checked = J([("category", J(name))])
    if let score = instance["score"] {
      try check(score.double.map { $0 >= 0 && $0 <= 1 } ?? false, "Score must be a number from 0 to 1")
      checked["score"] = J(score.double!)
    }
    if let action = instance["action"] {
      try check(action.string.map(actions.contains) ?? false, "Action must be one of \(actions.joined(separator: ", "))")
      checked["action"] = J(action)
    }
    // Without qualifiers an instance has none; the canonical form lists them, so both sign the same.
    let given = try array(instance["qualifiers"] ?? .array([]), "qualifiers", 64)
    var qualifiers: [String] = []
    for qualifier in given {
      guard let text = qualifier.string else {
        // Not a String, so neither an input-type qualifier nor one of the category's.
        throw CalmLensError(
          code: CalmLensError.invalidArgument,
          message: "Unknown \(name) qualifier \(inspect(qualifier)): choose from \(allowed!.joined(separator: ", "))",
          details: [
            "category": .string(name), "qualifier": qualifier, "reason": .string(TestInputs.QualifierError.unknown.rawValue),
            "allowed": .array(allowed!.map(JSONValue.string)),
          ])
      }
      try TestScenarioQualifiers.check(name, text, qualifiers[...])
      qualifiers.append(text)
    }
    checked["qualifiers"] = J(qualifiers)
    if let uncertain = instance["uncertain"] {
      try check(uncertain == .bool(true) && instance["score"] == nil, "An instance's uncertain must be true, without a score")
      checked["uncertain"] = true
    }
    return checked
  }

  /// An object's entries by camelCase key, refusing unknown, duplicate and missing keys.
  static func fields(_ value: JSONValue, _ name: String, _ allowed: [String], _ required: [String]) throws -> [String: JSONValue] {
    guard let object = value.object else { throw invalidArgument("A test \(name) must be a Hash (got \(rubyClass(value)))") }
    var result: [String: JSONValue] = [:]
    for key in object.keys.sorted() {
      let field = camelize(key)
      try check(allowed.contains(field), "Unknown test \(name) field \(JSONValue.quoted(key))")
      try check(result[field] == nil, "Test \(name) field \(field) is given twice")
      result[field] = object[key]!
    }
    let missing = required.filter { result[$0] == nil }
    try check(missing.isEmpty, "A test \(name) needs \(missing.joined(separator: ", "))")
    return result
  }

  static func array(_ value: JSONValue, _ name: String, _ max: Int) throws -> [JSONValue] {
    guard let items = value.array else { throw invalidArgument("\(name) must be an Array") }
    try check(items.count <= max, "\(name) has at most \(max) items")
    return items
  }

  static func check(_ condition: Bool, _ message: @autoclosure () -> String) throws {
    if !condition { throw invalidArgument(message()) }
  }

  /// Converts an option name to camelCase as the Ruby SDK does: `regional_actions` → `regionalActions`.
  static func camelize(_ key: String) -> String {
    var output = ""
    var underscores = ""
    for character in key {
      if character == "_" {
        underscores.append(character)
      } else if !underscores.isEmpty, character.isASCII, character.isLetter || character.isNumber {
        output += character.uppercased()
        underscores = ""
      } else {
        output += underscores
        output.append(character)
        underscores = ""
      }
    }
    return output + underscores
  }

  /// A value as an error message shows it.
  static func inspect(_ value: JSONValue) -> String { value.isNull ? "nil" : value.jsonText }

  /// The Ruby class an SDK user would see for a value, for messages shared with the Ruby SDK.
  static func rubyClass(_ value: JSONValue) -> String {
    switch value {
    case .null: "NilClass"
    case .bool(let flag): flag ? "TrueClass" : "FalseClass"
    case .number(let number): number.rounded() == number ? "Integer" : "Float"
    case .string: "String"
    case .array: "Array"
    case .object: "Hash"
    }
  }
}

/// Checks a test scenario's `review`: the human review the asset joins the queue for, whatever its
/// decision.
enum TestReview {
  static let reasons = ["sampled", "uncertain"]

  static func validate(_ value: JSONValue) throws -> J {
    let fields = try TestScenario.fields(value, "review", ["reason"], ["reason"])
    let reason = fields["reason"]!
    try TestScenario.check(reason.string.map(reasons.contains) ?? false, "Review reason must be one of \(reasons.joined(separator: ", "))")
    return J([("reason", J(reason))])
  }
}

/// Checks a test scenario's `detections`.
enum TestDetections {
  /// The people and faces a test image reports, each a list of boxes or `unavailable`, and whether
  /// it holds the test links (`true`) or reports link detection as `unavailable`.
  static func validate(_ value: JSONValue) throws -> J {
    let fields = try TestScenario.fields(value, "detections", ["people", "faces", "links"], [])
    let checked = J.object()
    if let people = fields["people"] { checked["people"] = try list(people, "people", ["box", "confidence"]) }
    if let faces = fields["faces"] { checked["faces"] = try list(faces, "faces", ["box", "confidence", "age"]) }
    if let links = fields["links"] {
      try TestScenario.check(links == .bool(true) || links == .string("unavailable"), "Detection links must be true or 'unavailable'")
      checked["links"] = J(links)
    }
    return checked
  }

  static func list(_ value: JSONValue, _ name: String, _ allowed: [String]) throws -> J {
    if value == .string("unavailable") { return J(value) }
    try TestScenario.check(value.array != nil, "Detection \(name) must be an Array or 'unavailable'")
    return J(
      try TestScenario.array(value, name, MockClassification.testDetectionsMax).map { item in
        let entry = try TestScenario.fields(item, "detection", allowed, ["box"])
        let checked = J([("box", try checkBox(entry["box"]!))])
        if let confidence = entry["confidence"] {
          try TestScenario.check(integer(confidence, 0, 100) != nil, "Detection confidence must be an Integer from 0 to 100")
          checked["confidence"] = J(confidence)
        }
        if let age = entry["age"] { checked["age"] = try checkAge(age) }
        return checked
      })
  }

  /// `[left, top, width, height]` in basis points of the image, inside it.
  static func checkBox(_ box: JSONValue) throws -> J {
    let max = MockClassification.testDetectionBoxMax
    let values = (box.array ?? []).compactMap { integer($0, 0, max) }
    try TestScenario.check(
      box.array?.count == 4 && values.count == 4 && values[0] + values[2] <= max && values[1] + values[3] <= max,
      "A detection box is [left, top, width, height]: Integers from 0 to \(max) inside the image")
    return J(values.map { J($0) })
  }

  static func checkAge(_ age: JSONValue) throws -> J {
    if let preset = age.string, MockClassification.testFaceAgePresets.contains(preset) { return J(preset) }
    let max = MockClassification.testFaceAgeMax
    let message =
      "A face age is \(MockClassification.testFaceAgePresets.joined(separator: " or ")), or Integers low to high from 0 to \(max)"
    guard age.object != nil else { throw invalidArgument(message) }
    let range = try TestScenario.fields(age, "age", ["low", "high"], ["low", "high"])
    guard let low = integer(range["low"]!, 0, max), let high = integer(range["high"]!, low, max) else { throw invalidArgument(message) }
    return J([("low", J(low)), ("high", J(high))])
  }

  /// The value when it is a whole number from `min` to `max`.
  static func integer(_ value: JSONValue, _ min: Int, _ max: Int) -> Int? {
    guard let number = value.double, number.isFinite, number.rounded() == number, number >= Double(min), number <= Double(max) else {
      return nil
    }
    return Int(number)
  }
}
