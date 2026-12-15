package com.calmlens;

import static org.junit.jupiter.api.Assertions.*;

import com.calmlens.app.AppUpload;
import com.calmlens.app.CalmLensAppClient;
import com.calmlens.app.UploadProgressListener;
import com.calmlens.app.UploadedAsset;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class AppUploadProgressTest {
  private static final int MIB = 1024 * 1024;

  private record Progress(long sent, long total) {}

  private static String assetJson(String id, String uploadStatus, Integer partsReceived, String classificationStatus) {
    String parts = partsReceived == null ? "null" : partsReceived.toString();
    return "{\"id\":\"" + id + "\",\"name\":\"file.bin\",\"uploaderId\":\"upl_1\",\"createdAt\":1765000000000,"
        + "\"upload\":{\"status\":\"" + uploadStatus + "\",\"partsReceived\":" + parts + "},"
        + "\"classification\":{\"status\":\"" + classificationStatus + "\"}}";
  }

  private static byte[] readInChunks(Transport.Body body, int chunkSize) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buf = new byte[chunkSize];
    try (InputStream in = body.open()) {
      for (int n; (n = in.read(buf)) >= 0; ) {
        out.write(buf, 0, n);
      }
    }
    return out.toByteArray();
  }

  @Test void singleRequestEmitsStreamingPayloadBytesExcludingMultipartFraming() {
    byte[] payload = new byte[2500];
    for (int i = 0; i < payload.length; i++) payload[i] = (byte) (i % 251);
    List<Progress> events = new ArrayList<>();

    Transport transport = request -> {
      byte[] raw = readInChunks(request.body(), 600);
      assertTrue(raw.length > payload.length, "multipart framing adds overhead");
      return Fixtures.json(200, assetJson("ast_1", "completed", null, "queued"));
    };

    CalmLensAppClient client = CalmLensAppClient.builder("upl_1")
        .baseUrl("https://api.calmlens.test/v1")
        .transport(transport)
        .build();

    UploadedAsset asset = client.create(AppUpload.ofBytes("photo.jpg", "image/jpeg", payload),
        (sent, total) -> events.add(new Progress(sent, total)));

    assertEquals("ast_1", asset.id());
    assertFalse(events.isEmpty());
    assertEquals(new Progress(0, 2500), events.get(0));
    assertEquals(new Progress(2500, 2500), events.get(events.size() - 1));
    assertTrue(events.stream().anyMatch(e -> e.sent() > 0 && e.sent() < 2500), "expected intermediate byte updates: " + events);
    for (int i = 1; i < events.size(); i++) {
      assertEquals(2500, events.get(i).total());
      assertTrue(events.get(i).sent() >= events.get(i - 1).sent(), "expected monotonic progress: " + events);
      assertTrue(events.get(i).sent() <= 2500);
    }
  }

  @Test void multipartUploadOffsetsProgressAcrossParts() {
    long partSize = 5L * MIB;
    int totalBytes = 11 * MIB;
    byte[] payload = new byte[totalBytes];
    List<Progress> events = new ArrayList<>();
    AtomicInteger requestCount = new AtomicInteger();

    Transport transport = request -> {
      int n = requestCount.incrementAndGet();
      readInChunks(request.body(), 1024 * 1024);
      boolean isFinal = n == 3;
      return Fixtures.json(200, assetJson("ast_mp", isFinal ? "completed" : "uploading", n, isFinal ? "completed" : "pending"));
    };

    CalmLensAppClient client = CalmLensAppClient.builder("upl_1")
        .baseUrl("https://api.calmlens.test/v1")
        .partSizeBytes(partSize)
        .transport(transport)
        .build();

    UploadedAsset asset = client.classify(AppUpload.ofBytes("video.mp4", "video/mp4", payload),
        (sent, total) -> events.add(new Progress(sent, total)));

    assertEquals("ast_mp", asset.id());
    assertEquals(3, requestCount.get());
    assertEquals(new Progress(0, totalBytes), events.get(0));
    assertEquals(new Progress(totalBytes, totalBytes), events.get(events.size() - 1));
    assertTrue(events.contains(new Progress(5L * MIB, totalBytes)), "part 1 boundary reached: " + events);
    assertTrue(events.contains(new Progress(10L * MIB, totalBytes)), "part 2 boundary reached: " + events);
    for (int i = 1; i < events.size(); i++) {
      assertEquals(totalBytes, events.get(i).total());
      assertTrue(events.get(i).sent() > events.get(i - 1).sent(), "strictly increasing without duplicate boundaries: " + events);
    }
  }

  @Test void retryResetsCurrentPartProgressToBaseOffset() {
    long partSize = 5L * MIB;
    int totalBytes = 11 * MIB;
    byte[] payload = new byte[totalBytes];
    List<Progress> events = new ArrayList<>();
    AtomicInteger part2Attempts = new AtomicInteger();

    Transport transport = request -> {
      String path = request.uri().getRawPath();
      if (!path.endsWith("/parts")) {
        readInChunks(request.body(), 2 * MIB);
        return Fixtures.json(200, assetJson("ast_retry", "uploading", 1, "pending"));
      }
      String query = request.uri().getRawQuery();
      if (query != null && query.contains("partNumber=2")) {
        int attempt = part2Attempts.incrementAndGet();
        if (attempt == 1) {
          // Simulate sending 2 MiB of part 2 before the connection drops.
          try (InputStream in = request.body().open()) {
            in.readNBytes(2 * MIB);
          }
          throw new IOException("connection reset mid-part");
        }
        readInChunks(request.body(), 2 * MIB);
        return Fixtures.json(200, assetJson("ast_retry", "uploading", 2, "pending"));
      }
      readInChunks(request.body(), 2 * MIB);
      return Fixtures.json(200, assetJson("ast_retry", "completed", 3, "queued"));
    };

    CalmLensAppClient client = CalmLensAppClient.builder("upl_1")
        .baseUrl("https://api.calmlens.test/v1")
        .partSizeBytes(partSize)
        .maxRetries(1)
        .transport(transport)
        .build();

    UploadedAsset asset = client.create(AppUpload.ofBytes("video.mp4", "video/mp4", payload),
        (sent, total) -> events.add(new Progress(sent, total)));

    assertEquals("ast_retry", asset.id());
    assertEquals(2, part2Attempts.get());

    int peakBeforeReset = events.indexOf(new Progress(7L * MIB, totalBytes));
    assertTrue(peakBeforeReset > 0, "expected partial progress in failed part 2 attempt: " + events);
    assertEquals(new Progress(5L * MIB, totalBytes), events.get(peakBeforeReset + 1),
        "expected part 2 retry to reset bytesSent to part 2 baseOffset (5 MiB): " + events);
    assertEquals(new Progress(totalBytes, totalBytes), events.get(events.size() - 1));
  }

  @Test void textUploadAndNullListenerWorkCleanly() {
    List<Progress> events = new ArrayList<>();
    Transport transport = request -> {
      if (request.body() != null) readInChunks(request.body(), 1024);
      return Fixtures.json(200, assetJson("ast_txt", "completed", null, "completed"));
    };

    CalmLensAppClient client = CalmLensAppClient.builder("upl_1")
        .baseUrl("https://api.calmlens.test/v1")
        .transport(transport)
        .build();

    AppUpload textUpload = AppUpload.ofText("note.txt", "hello world");
    UploadedAsset asset = client.classify(textUpload, (sent, total) -> events.add(new Progress(sent, total)));
    assertEquals("ast_txt", asset.id());
    assertEquals(List.of(new Progress(0, textUpload.size()), new Progress(textUpload.size(), textUpload.size())), events);

    // Null listeners on both create and classify.
    assertEquals("ast_txt", client.create(AppUpload.ofBytes("a.bin", "application/octet-stream", new byte[] {1, 2, 3}), (UploadProgressListener) null).id());
    assertEquals("ast_txt", client.classify(textUpload, (UploadProgressListener) null).id());
  }

  @Test void urlConnectionTransportStreamsRealProgress() throws Exception {
    byte[] payload = new byte[200 * 1024];
    for (int i = 0; i < payload.length; i++) payload[i] = (byte) (i & 0xff);
    List<Progress> events = new ArrayList<>();
    ExecutorService executor = Executors.newSingleThreadExecutor();
    try (ServerSocket server = new ServerSocket()) {
      server.bind(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0));
      executor.submit(() -> {
        try (Socket socket = server.accept()) {
          InputStream in = socket.getInputStream();
          ByteArrayOutputStream head = new ByteArrayOutputStream();
          int matched = 0;
          for (int b; matched < 4 && (b = in.read()) != -1; ) {
            head.write(b);
            matched = (b == "\r\n\r\n".charAt(matched)) ? matched + 1 : (b == '\r' ? 1 : 0);
          }
          int len = Integer.parseInt(head.toString(StandardCharsets.ISO_8859_1)
              .replaceAll("(?is).*\r\ncontent-length: *(\\d+).*", "$1"));
          in.readNBytes(len);
          String body = assetJson("ast_real", "completed", null, "queued");
          socket.getOutputStream().write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: " + body.length()
              + "\r\nConnection: close\r\n\r\n" + body).getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {}
      });

      CalmLensAppClient client = CalmLensAppClient.builder("upl_1")
          .baseUrl("http://127.0.0.1:" + server.getLocalPort() + "/v1")
          .transport(new UrlConnectionTransport(Duration.ofSeconds(5), Duration.ofSeconds(5)))
          .build();

      UploadedAsset asset = client.create(AppUpload.ofBytes("big.bin", "application/octet-stream", payload),
          (sent, total) -> events.add(new Progress(sent, total)));
      assertEquals("ast_real", asset.id());
      assertEquals(new Progress(0, payload.length), events.get(0));
      assertEquals(new Progress(payload.length, payload.length), events.get(events.size() - 1));
      assertTrue(events.size() >= 3, "expected multiple 64 KiB chunk updates: " + events);
    } finally {
      executor.shutdownNow();
    }
  }
}
