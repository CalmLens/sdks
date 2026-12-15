import Foundation
import Testing
#if canImport(Network)
  import Network
#endif

@testable import CalmLens

struct AppUploadProgressTests {
  struct Progress: Equatable, Sendable {
    let sent: Int64
    let total: Int64
  }

  final class Recorder: @unchecked Sendable {
    private let lock = NSLock()
    private var items: [Progress] = []

    func append(_ sent: Int64, _ total: Int64) {
      lock.withLock { items.append(Progress(sent: sent, total: total)) }
    }

    var all: [Progress] { lock.withLock { items } }
  }

  static func assetBody(id: String, uploadStatus: String, partsReceived: Int? = nil, classificationStatus: String) -> Data {
    let parts = partsReceived.map(String.init) ?? "null"
    return Data(
      """
      {"id":"\(id)","name":"file.bin","uploaderId":"upl_1","createdAt":1765000000000,"upload":{"status":"\(uploadStatus)","partsReceived":\(parts)},"classification":{"status":"\(classificationStatus)"}}
      """.utf8
    )
  }

  @Test func singleRequestScalesMultipartProgressAndHandlesMockTransportFallback() async throws {
    let payload = Data((0..<2500).map { UInt8($0 % 251) })

    // 1) Transport that reports intermediate body progress.
    struct StreamingTransport: CalmLensTransport {
      func send(_ request: HTTPRequest) async throws -> HTTPResponse {
        let total = Int64(request.body?.count ?? 0)
        request.onUploadProgress?(total / 2, total)
        request.onUploadProgress?(total, total)
        return HTTPResponse(status: 200, headers: ["Content-Type": "application/json"],
          body: AppUploadProgressTests.assetBody(id: "ast_stream", uploadStatus: "completed", classificationStatus: "queued"))
      }
    }

    let streamedEvents = Recorder()
    let streamingClient = try CalmLensAppClient(uploaderId: "upl_1", baseURL: "https://api.calmlens.test/v1", transport: StreamingTransport())
    let asset1 = try await streamingClient.create(.data(payload, name: "photo.jpg", contentType: "image/jpeg")) { sent, total in
      streamedEvents.append(sent, total)
    }
    #expect(asset1.id == "ast_stream")
    let sEvents = streamedEvents.all
    #expect(sEvents.first == Progress(sent: 0, total: 2500))
    #expect(sEvents.last == Progress(sent: 2500, total: 2500))
    #expect(sEvents.contains { $0.sent > 0 && $0.sent < 2500 })

    // 2) Mock transport that never calls request.onUploadProgress still emits start + completion.
    struct SilentTransport: CalmLensTransport {
      func send(_ request: HTTPRequest) async throws -> HTTPResponse {
        HTTPResponse(status: 200, headers: ["Content-Type": "application/json"],
          body: AppUploadProgressTests.assetBody(id: "ast_silent", uploadStatus: "completed", classificationStatus: "completed"))
      }
    }

    let silentEvents = Recorder()
    let silentClient = try CalmLensAppClient(uploaderId: "upl_1", baseURL: "https://api.calmlens.test/v1", transport: SilentTransport())
    let asset2 = try await silentClient.classify(.data(payload, name: "photo.jpg", contentType: "image/jpeg")) { sent, total in
      silentEvents.append(sent, total)
    }
    #expect(asset2.id == "ast_silent")
    #expect(silentEvents.all == [Progress(sent: 0, total: 2500), Progress(sent: 2500, total: 2500)])
  }

  @Test func multipartUploadOffsetsProgressAcrossPartsAndResetsOnRetry() async throws {
    let mib = 1024 * 1024
    let partSize = 5 * mib
    let totalBytes = 11 * mib
    let payload = Data(repeating: 0x2A, count: totalBytes)

    final class MultipartScript: CalmLensTransport, @unchecked Sendable {
      private let lock = NSLock()
      var part2Attempts = 0

      func send(_ request: HTTPRequest) async throws -> HTTPResponse {
        let total = Int64(request.body?.count ?? 0)
        if !request.url.path.hasSuffix("/parts") {
          request.onUploadProgress?(total / 2, total)
          request.onUploadProgress?(total, total)
          return HTTPResponse(status: 200, headers: ["Content-Type": "application/json"],
            body: AppUploadProgressTests.assetBody(id: "ast_mp", uploadStatus: "uploading", partsReceived: 1, classificationStatus: "pending"))
        }
        let query = request.url.query ?? ""
        if query.contains("partNumber=2") {
          let attempt = lock.withLock {
            part2Attempts += 1
            return part2Attempts
          }
          if attempt == 1 {
            // Half of part 2 sent before a 503 failure triggers a retry.
            request.onUploadProgress?(total / 2, total)
            return HTTPResponse(status: 503, headers: ["Content-Type": "application/json"], body: Data("{}".utf8))
          }
          request.onUploadProgress?(total / 2, total)
          request.onUploadProgress?(total, total)
          return HTTPResponse(status: 200, headers: ["Content-Type": "application/json"],
            body: AppUploadProgressTests.assetBody(id: "ast_mp", uploadStatus: "uploading", partsReceived: 2, classificationStatus: "pending"))
        }
        request.onUploadProgress?(total, total)
        return HTTPResponse(status: 200, headers: ["Content-Type": "application/json"],
          body: AppUploadProgressTests.assetBody(id: "ast_mp", uploadStatus: "completed", partsReceived: 3, classificationStatus: "completed"))
      }
    }

    let transport = MultipartScript()
    let events = Recorder()
    let client = try CalmLensAppClient(uploaderId: "upl_1", baseURL: "https://api.calmlens.test/v1", transport: transport,
      maxRetries: 1, partSizeBytes: partSize, retryBaseDelay: 0)

    let asset = try await client.classify(.data(payload, name: "video.mp4", contentType: "video/mp4")) { sent, total in
      events.append(sent, total)
    }

    #expect(asset.id == "ast_mp")
    #expect(transport.part2Attempts == 2)

    let all = events.all
    let expectedTotal = Int64(totalBytes)
    #expect(all.first == Progress(sent: 0, total: expectedTotal))
    #expect(all.last == Progress(sent: expectedTotal, total: expectedTotal))
    #expect(all.contains(Progress(sent: Int64(5 * mib), total: expectedTotal)))
    #expect(all.contains(Progress(sent: Int64(10 * mib), total: expectedTotal)))

    // Verify part 2 reported partial progress (~7.5 MiB), then reset cleanly to 5 MiB on retry.
    let midPart2 = Int64(5 * mib + (5 * mib) / 2)
    let peakIdx = try #require(all.firstIndex(of: Progress(sent: midPart2, total: expectedTotal)))
    #expect(all[peakIdx + 1] == Progress(sent: Int64(5 * mib), total: expectedTotal))
  }

  @Test func textUploadAndNilProgressWorkCleanly() async throws {
    struct OkTransport: CalmLensTransport {
      func send(_ request: HTTPRequest) async throws -> HTTPResponse {
        HTTPResponse(status: 200, headers: ["Content-Type": "application/json"],
          body: AppUploadProgressTests.assetBody(id: "ast_ok", uploadStatus: "completed", classificationStatus: "completed"))
      }
    }

    let events = Recorder()
    let client = try CalmLensAppClient(uploaderId: "upl_1", baseURL: "https://api.calmlens.test/v1", transport: OkTransport())
    let textUpload = AppUpload.text("hello world", name: "note.txt")
    let asset = try await client.classify(textUpload) { sent, total in
      events.append(sent, total)
    }
    #expect(asset.id == "ast_ok")
    #expect(events.all == [Progress(sent: 0, total: 11), Progress(sent: 11, total: 11)])

    _ = try await client.create(textUpload)
    _ = try await client.classify(.data(Data([1, 2, 3]), name: "a.bin", contentType: "application/octet-stream"))
  }

  #if canImport(Network)
    @Test func urlSessionTransportInvokesDelegateForUpload() async throws {
      let listener = try NWListener(using: .tcp, on: .any)
      let ready = AsyncStream<UInt16> { continuation in
        listener.stateUpdateHandler = { state in
          if case .ready = state, let port = listener.port?.rawValue {
            continuation.yield(port)
            continuation.finish()
          }
        }
        listener.newConnectionHandler = { connection in
          connection.start(queue: .global())
          @Sendable func readUntilDone(_ buffer: Data, _ expectedLength: Int?) {
            connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, isComplete, _ in
              var accumulated = buffer
              if let data { accumulated.append(data) }
              var targetLength = expectedLength
              if targetLength == nil, let headerEnd = accumulated.range(of: Data("\r\n\r\n".utf8)) {
                let headerText = String(decoding: accumulated[..<headerEnd.lowerBound], as: UTF8.self)
                let contentLength = headerText
                  .split(separator: "\r\n")
                  .first { $0.lowercased().hasPrefix("content-length:") }
                  .flatMap { Int($0.split(separator: ":", maxSplits: 1)[1].trimmingCharacters(in: .whitespaces)) } ?? 0
                targetLength = headerEnd.upperBound + contentLength
              }
              if let targetLength, accumulated.count >= targetLength || isComplete {
                let body = AppUploadProgressTests.assetBody(id: "ast_live", uploadStatus: "completed", classificationStatus: "queued")
                let reply = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
                var responseData = Data(reply.utf8)
                responseData.append(body)
                connection.send(content: responseData, completion: .contentProcessed { _ in connection.cancel() })
              } else {
                readUntilDone(accumulated, targetLength)
              }
            }
          }
          readUntilDone(Data(), nil)
        }
        listener.start(queue: .global())
      }
      defer { listener.cancel() }

      var port: UInt16 = 0
      for await p in ready { port = p; break }
      let payload = Data(repeating: 0x41, count: 128 * 1024)
      let events = Recorder()
      let delegateCalls = Recorder()
      let transport = URLSessionTransport()
      let client = try CalmLensAppClient(uploaderId: "upl_1", baseURL: "http://127.0.0.1:\(port)/v1", transport: transport)
      let asset = try await client.create(.data(payload, name: "photo.jpg", contentType: "image/jpeg")) { sent, total in
        events.append(sent, total)
      }
      #expect(asset.id == "ast_live")
      #expect(events.all.first == Progress(sent: 0, total: Int64(payload.count)))
      #expect(events.all.last == Progress(sent: Int64(payload.count), total: Int64(payload.count)))

      // Also verify URLSessionTransport directly forwards URLSessionTaskDelegate progress.
      let directReq = HTTPRequest(method: "POST", url: URL(string: "http://127.0.0.1:\(port)/v1/uploaders/upl_1/assets")!,
        headers: ["Content-Type": "application/octet-stream"], body: payload, timeout: 10) { sent, total in
        delegateCalls.append(sent, total)
      }
      _ = try await transport.send(directReq)
      #expect(!delegateCalls.all.isEmpty)
      #expect(delegateCalls.all.last?.sent == Int64(payload.count))
    }
  #endif
}
