#if os(macOS)
  import Foundation
  import Testing
  @testable import CalmLensServer

  @Test(arguments: [true, false]) func sendsBeforeEOFAndDownloadsToFile(oneShot: Bool) async throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: root) }
    let source = root.appendingPathComponent("photo")
    try Data(repeating: 42, count: 8 * 1024 * 1024).write(to: source)
    let server = Process()
    server.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
    server.currentDirectoryURL = root
    let output = Pipe()
    server.standardOutput = output
    // Change the unread tail after the first network bytes. An eager read sends the old bytes.
    server.arguments = ["-c", #"""
      import signal
      signal.alarm(90)
      from http.server import HTTPServer, BaseHTTPRequestHandler
      class Receiver(BaseHTTPRequestHandler):
          def do_POST(self):
              with open("photo", "r+b") as file:
                  file.seek(-8, 2)
                  file.write(b"LASTBYTE")
              data = bytearray()
              if self.headers.get("Transfer-Encoding") == "chunked":
                  while True:
                      size = int(self.rfile.readline(), 16)
                      if not size: break
                      data.extend(self.rfile.read(size))
                      self.rfile.read(2)
              else:
                  data.extend(self.rfile.read(int(self.headers["Content-Length"])))
              key = self.headers.get("Idempotency-Key")
              if not key or b"LASTBYTE\r\n--" not in data:
                  self.send_response(422)
              elif self.server.first is None:
                  self.server.first = (key, data)
                  self.send_response(503)
              else:
                  self.send_response(400 if self.server.first == (key, data) else 409)
              self.end_headers()
              self.wfile.write(b'{"code":"test/captured"}')
          def do_GET(self):
              self.server.done = True
              self.send_response(200)
              self.end_headers()
              self.wfile.write(b"download")
      with HTTPServer(("127.0.0.1", 0), Receiver) as server:
          print(server.server_port, flush=True)
          server.first, server.done = None, False
          while not server.done: server.handle_request()
      """#]
    try server.run()
    defer { if server.isRunning { server.terminate() } }
    let port = String(decoding: output.fileHandleForReading.availableData, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    let base = "http://127.0.0.1:\(port)"
    let client = try CalmLensServerClient(apiKey: "key", projectId: "project", baseURL: base, cdnBaseURL: base,
      timeout: 30, uploadTimeout: 30, maxRetries: 1)
    let stream = try #require(InputStream(url: source))
    let content = oneShot ? UploadContent.stream(stream, type: "image/jpeg") : UploadContent.file(source, type: "image/jpeg")
    do {
      _ = try await client.assets.create(.content(content), .init(name: "photo.jpg"))
      Issue.record("Expected rejection")
    } catch let error as CalmLensError {
      #expect(error.status == (oneShot ? 503 : 400))
    }
    if oneShot { #expect(stream.streamStatus == .closed) }
    let destination = root.appendingPathComponent("download")
    let result = try await client.cdn.download(.init(assetId: "asset"), to: destination)
    #expect(result.status == 200)
    #expect(try Data(contentsOf: destination) == Data("download".utf8))
  }
#endif
