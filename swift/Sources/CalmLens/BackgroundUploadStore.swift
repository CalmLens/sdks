#if canImport(Darwin)
  import Foundation

  /// An upload as it is kept on the device.
  struct BackgroundUploadRecord: Codable, Sendable {
    struct Failure: Codable, Sendable {
      let code: String
      let message: String
      let status: Int?
      let details: Data
      let requestId: String?

      init(_ error: CalmLensError) {
        code = error.code
        message = error.message
        status = error.status
        details = JSONValue.object(error.details).jsonData
        requestId = error.requestId
      }

      var error: CalmLensError {
        CalmLensError(code: code, message: message, status: status, details: JSONValue.parse(details)?.object ?? [:], requestId: requestId)
      }
    }

    let id: String
    let name: String
    let contentType: String
    let size: Int
    let isText: Bool
    let partSize: Int
    /// Its folder in the store.
    let folder: String
    let boundary: String
    let createdAt: Double
    var status = BackgroundUpload.Status.waiting
    var part = 1
    /// Counts the transfers the system was given, so a late event isn't taken for a newer one's.
    var attempt = 0
    /// Whether the system was given a transfer that hasn't been heard of since.
    var inFlight = false
    /// Failures and token renewals since the last part that arrived.
    var failures = 0
    var renewals = 0
    var humanChecks = 0
    /// Whether the file may have reached CalmLens without its answer reaching the app.
    var outcomeUnknown = false
    var token: String?
    /// The author its token names, kept once the token isn't.
    var author: String?
    var tokenRefused = false
    var assetId: String?
    var asset: Data?
    var error: Failure?
    var finishedAt: Double?

    init(id: String, name: String, contentType: String, size: Int, isText: Bool, maxPartSize: Int) {
      self.id = id
      self.name = name
      self.contentType = contentType
      self.size = size
      self.isText = isText
      partSize = isText ? max(size, 1) : maxPartSize
      folder = UUID().uuidString.lowercased()
      boundary = "calmlens-" + Connection.newIdempotencyKey()
      createdAt = Date().timeIntervalSince1970
    }

    var isFinished: Bool { finishedAt != nil }
    var partCount: Int { max(1, (size + partSize - 1) / partSize) }
    /// The bytes of the file the current part holds.
    var partLength: Int { min(partSize, size - (part - 1) * partSize) }
    var label: String { "\(folder)/\(part)/\(attempt)" }
    var bodyContentType: String {
      isText ? "application/json" : part == 1 ? "multipart/form-data; boundary=\(boundary)" : "application/octet-stream"
    }

    /// Whether `label` is a transfer of the current part.
    func isSamePart(_ label: String) -> Bool { label.hasPrefix("\(folder)/\(part)/") }

    /// Whether to fetch a new token before sending. A token starts an upload until it expires, and its
    /// later parts for a day after. One that may have stored the file is asked first, whatever its age.
    var needsToken: Bool {
      if tokenRefused { return true }
      guard part == 1, !outcomeUnknown, let expiry = ClientTokenCodec.decodeClaims(token)?["e"]?.double else { return false }
      return expiry <= Date().timeIntervalSince1970 * 1000
    }

    var uploadedAsset: UploadedAsset? { asset.flatMap { JSONValue.parse($0)?.object }.flatMap { try? UploadedAsset($0) } }
  }

  /// Keeps each background upload in a folder of its own: its record, the body of the request being
  /// sent and, for a file sent in parts, a copy of the file.
  struct BackgroundUploadStore: Sendable {
    private let root: URL

    init(root: URL) throws {
      var root = root
      try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try root.setResourceValues(values)
      self.root = root
    }

    /// The uploads of earlier launches, without those that finished more than `keepFinished` ago or were
    /// never started.
    func load(keepFinished: TimeInterval) -> [BackgroundUploadRecord] {
      let folders = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
      let oldest = Date().timeIntervalSince1970 - keepFinished
      return folders.compactMap { folder in
        let data: Data
        do {
          data = try Data(contentsOf: folder.appendingPathComponent("record.json"))
        } catch {
          // Before the first unlock after a restart the record is there but can't be read.
          if (error as? CocoaError)?.code == .fileReadNoSuchFile { try? FileManager.default.removeItem(at: folder) }
          return nil
        }
        guard let record = try? JSONDecoder().decode(BackgroundUploadRecord.self, from: data),
          record.finishedAt.map({ $0 >= oldest }) ?? true
        else {
          try? FileManager.default.removeItem(at: folder)
          return nil
        }
        return record
      }
    }

    func save(_ record: BackgroundUploadRecord) -> Bool {
      let url = folder(record).appendingPathComponent("record.json")
      do {
        try JSONEncoder().encode(record).write(to: url, options: .atomic)
        try protect(url)
        return true
      } catch {
        return false
      }
    }

    /// The body of the current part's request. Each part has a file of its own: until the next part is
    /// recorded, the app may end and have to send this one again.
    func body(_ record: BackgroundUploadRecord) -> URL { folder(record).appendingPathComponent("body-\(record.part)") }

    /// Deletes the bodies of parts before or after the current one.
    func deleteOtherBodies(_ record: BackgroundUploadRecord) { deleteBodies(record, except: body(record).lastPathComponent) }

    private func deleteBodies(_ record: BackgroundUploadRecord, except kept: String? = nil) {
      let folder = folder(record)
      for name in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] where name.hasPrefix("body-") && name != kept {
        try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
      }
    }

    /// Writes the first request's body and, when there will be more, keeps a copy of the file.
    func prepare(_ record: BackgroundUploadRecord, _ upload: AppUpload) throws {
      try FileManager.default.createDirectory(at: folder(record), withIntermediateDirectories: true)
      switch upload.content {
      case .text(let text):
        let body: JSONValue = ["name": .string(upload.name), "content": ["plainText": .string(text), "type": "text/plain"]]
        try body.jsonData.write(to: self.body(record))
        try protect(self.body(record))
      case .data(let data):
        try data.write(to: source(record))
        try writeBody(record)
      case .file(let url, _):
        if record.partCount > 1 {
          try FileManager.default.copyItem(at: url, to: source(record))
          try writeBody(record)
        } else {
          try writeBody(record, from: url)
        }
      }
      if record.partCount > 1 { try protect(source(record)) } else { try? FileManager.default.removeItem(at: source(record)) }
    }

    /// Writes the current part's request body, a piece of the file at a time.
    func writeBody(_ record: BackgroundUploadRecord) throws { try writeBody(record, from: source(record)) }

    private func writeBody(_ record: BackgroundUploadRecord, from file: URL) throws {
      let url = body(record)
      try Data().write(to: url)
      try protect(url)
      let input = try FileHandle(forReadingFrom: file)
      defer { try? input.close() }
      let output = try FileHandle(forWritingTo: url)
      defer { try? output.close() }
      if record.part == 1 {
        let fields = String(decoding: JSONValue.object(["name": .string(record.name)]).jsonData, as: UTF8.self)
        try output.write(contentsOf: Data(
          ("--\(record.boundary)\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n\(fields)\r\n"
            + "--\(record.boundary)\r\nContent-Disposition: form-data; name=\"file\"\r\nContent-Type: \(record.contentType)\r\n\r\n").utf8))
      }
      try input.seek(toOffset: UInt64((record.part - 1) * record.partSize))
      var left = record.partLength
      while left > 0 {
        let count = try autoreleasepool {
          let piece = try input.read(upToCount: min(left, 1024 * 1024)) ?? Data()
          try output.write(contentsOf: piece)
          return piece.count
        }
        if count == 0 { throw CocoaError(.fileReadCorruptFile) }
        left -= count
      }
      if record.part == 1 { try output.write(contentsOf: Data("\r\n--\(record.boundary)--\r\n".utf8)) }
    }

    /// Deletes a finished upload's copies of the file.
    func deleteContent(_ record: BackgroundUploadRecord) {
      deleteBodies(record)
      try? FileManager.default.removeItem(at: source(record))
    }

    func deleteFiles(_ record: BackgroundUploadRecord) { try? FileManager.default.removeItem(at: folder(record)) }

    private func folder(_ record: BackgroundUploadRecord) -> URL { root.appendingPathComponent(record.folder, isDirectory: true) }
    private func source(_ record: BackgroundUploadRecord) -> URL { folder(record).appendingPathComponent("source") }

    /// Lets the app read its files when it is woken while the device is locked.
    private func protect(_ url: URL) throws {
      #if !os(macOS)
        try FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: url.path)
      #endif
    }
  }

  extension AppUpload {
    /// What a token is asked for: the file's name, type and size.
    init(name: String, contentType: String, size: Int) {
      self.init(name: name, contentType: contentType, content: .file(URL(fileURLWithPath: "/dev/null"), size))
    }

    var isText: Bool { if case .text = content { true } else { false } }
  }

  extension ClientTokenCodec {
    /// The external ID your server gave the upload in its token.
    static func externalId(from token: String?) -> String? { decodeClaims(token)?["u"]?["x"]?.string }

    /// The author your server signed the token for.
    static func author(from token: String?) -> String? { decodeClaims(token)?["a"]?["u"]?.string }
  }
#endif

