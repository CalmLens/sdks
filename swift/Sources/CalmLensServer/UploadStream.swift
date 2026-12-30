import Foundation

/// A one-shot multipart body. The transport pulls at most one chunk from a source
/// at a time and sees EOF only after the closing boundary.
final class UploadStream: InputStream, @unchecked Sendable {
  private var sources: [InputStream]
  private var state: Stream.Status = .notOpen
  private var failure: Error?

  init(head: Data, file: InputStream, tail: Data) {
    sources = [InputStream(data: head), file, InputStream(data: tail)]
    super.init(data: Data())
  }

  override var streamStatus: Stream.Status { state }
  override var streamError: Error? { failure }
  override var hasBytesAvailable: Bool { state == .open }
  override func open() {
    guard state == .notOpen else { return }
    state = .open
    sources.first?.open()
  }
  override func close() {
    for source in sources { source.close() }
    sources.removeAll()
    state = .closed
  }
  override func getBuffer(_ buffer: UnsafeMutablePointer<UnsafeMutablePointer<UInt8>?>, length len: UnsafeMutablePointer<Int>) -> Bool { false }
  override func read(_ buffer: UnsafeMutablePointer<UInt8>, maxLength len: Int) -> Int {
    guard len > 0 else { return 0 }
    while let source = sources.first {
      let n = source.read(buffer, maxLength: min(len, 65536))
      if n > 0 { return n }
      if n < 0 {
        failure = source.streamError ?? URLError(.cannotOpenFile)
        state = .error
        return -1
      }
      sources.removeFirst().close()
      sources.first?.open()
    }
    state = .atEnd
    return 0
  }
}

#if canImport(Darwin)
  // URLSession schedules CFStream callbacks. Give it a native input stream and
  // pump the source on a separate queue with a bounded amount of read-ahead.
  final class UploadPipe: @unchecked Sendable {
    let input: InputStream
    private let output: OutputStream
    private let source: UploadStream
    private let lock = NSLock()
    private var stopped = false
    private var failed = false

    init(_ source: UploadStream) throws {
      var reader: InputStream?
      var writer: OutputStream?
      Stream.getBoundStreams(withBufferSize: 65536, inputStream: &reader, outputStream: &writer)
      guard let reader, let writer else { throw URLError(.cannotOpenFile) }
      input = reader
      output = writer
      self.source = source
      DispatchQueue.global(qos: .utility).async { self.pump() }
    }

    func stop() {
      lock.withLock { stopped = true }
      input.close()
    }

    func check() throws {
      if lock.withLock({ failed }) { throw URLError(.cannotOpenFile) }
    }

    private func pump() {
      source.open()
      output.open()
      defer {
        source.close()
        output.close()
      }
      var bytes = [UInt8](repeating: 0, count: 65536)
      while !lock.withLock({ stopped }) {
        let count = source.read(&bytes, maxLength: bytes.count)
        if count == 0 { return }
        if count < 0 { lock.withLock { failed = true }; return }
        var offset = 0
        while offset < count {
          if lock.withLock({ stopped }) { return }
          let n = bytes.withUnsafeBufferPointer {
            output.write($0.baseAddress! + offset, maxLength: count - offset)
          }
          if n < 0 { lock.withLock { failed = true }; return }
          if n == 0 { Thread.sleep(forTimeInterval: 0.001) }
          offset += n
        }
      }
    }
  }
#endif
