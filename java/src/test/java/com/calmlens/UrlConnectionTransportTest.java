package com.calmlens;

import static org.junit.jupiter.api.Assertions.*;

import com.calmlens.app.AppUpload;
import com.calmlens.app.CalmLensAppClient;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BiConsumer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

/**
 * The {@code HttpURLConnection} transport, which apps use on Android, against raw sockets: a body
 * the server stops taking, as when the device leaves the network the connection was on, fails
 * within the write timeout instead of blocking until the operating system gives up.
 */
class UrlConnectionTransportTest {
  private final ExecutorService executor = Executors.newCachedThreadPool();
  private final AtomicInteger connections = new AtomicInteger();
  private ServerSocket server;

  @AfterEach void close() throws IOException {
    executor.shutdownNow();
    if (server != null) server.close();
  }

  /** A server with a small receive buffer, handling the n-th connection (from 1) with {@code handler}. */
  private String serve(BiConsumer<Integer, Socket> handler) throws IOException {
    server = new ServerSocket();
    server.setReceiveBufferSize(4096);
    server.bind(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0));
    executor.submit(() -> {
      while (!server.isClosed()) {
        try {
          Socket socket = server.accept();
          int number = connections.incrementAndGet();
          executor.submit(() -> {
            try (socket) {
              handler.accept(number, socket);
            } catch (IOException ignored) { /* the client reports the failure */ }
          });
        } catch (IOException e) { return; }
      }
    });
    return "http://127.0.0.1:" + server.getLocalPort() + "/v1";
  }

  /** Takes the request head and never reads the body, like a peer that has gone away. */
  private static void stopReading(Socket socket) {
    try {
      readHead(socket.getInputStream());
      Thread.sleep(Long.MAX_VALUE);
    } catch (IOException | InterruptedException ignored) { /* the test is over */ }
  }

  private static String readHead(InputStream in) throws IOException {
    ByteArrayOutputStream head = new ByteArrayOutputStream();
    int matched = 0;
    for (int b; matched < 4 && (b = in.read()) != -1;) {
      head.write(b);
      matched = (b == "\r\n\r\n".charAt(matched)) ? matched + 1 : (b == '\r' ? 1 : 0);
    }
    return head.toString(StandardCharsets.ISO_8859_1);
  }

  private static Transport.Request upload(String url, int length, Duration timeout) {
    return new Transport.Request("POST", URI.create(url), Map.of("Content-Type", "application/octet-stream"),
        Transport.Body.ofBytes(new byte[length]), timeout);
  }

  @Test void aBodyTheServerStopsTakingFailsWithinTheWriteTimeout() throws Exception {
    String url = serve((number, socket) -> stopReading(socket));
    Transport transport = new UrlConnectionTransport(Duration.ofSeconds(5), Duration.ofMillis(300));
    long started = System.nanoTime();
    SocketTimeoutException error = assertTimeoutPreemptively(Duration.ofSeconds(20),
        () -> assertThrows(SocketTimeoutException.class, () -> transport.send(upload(url + "/upload", 64 * 1024 * 1024, Duration.ofMinutes(10)))));
    assertTrue(Duration.ofNanos(System.nanoTime() - started).compareTo(Duration.ofSeconds(10)) < 0, error.getMessage());
  }

  @Test void theRequestTimeoutBoundsSendingTheBody() throws Exception {
    // The server keeps taking the body, slowly, so no write stalls for the write timeout.
    String url = serve((number, socket) -> {
      try {
        InputStream in = socket.getInputStream();
        readHead(in);
        byte[] buffer = new byte[1024];
        while (in.read(buffer) >= 0) Thread.sleep(20);
      } catch (IOException | InterruptedException ignored) { /* the test is over */ }
    });
    Transport transport = new UrlConnectionTransport(Duration.ofSeconds(5), Duration.ofSeconds(30));
    assertTimeoutPreemptively(Duration.ofSeconds(20),
        () -> assertThrows(SocketTimeoutException.class, () -> transport.send(upload(url + "/upload", 32 * 1024 * 1024, Duration.ofSeconds(1)))));
  }

  @Test void theAppClientRetriesAnUploadWhoseConnectionStopped() throws Exception {
    String asset = "{\"id\":\"asset_1\",\"name\":\"photo.jpg\",\"uploaderId\":\"upl_1\",\"createdAt\":1765000000000,"
        + "\"upload\":{\"status\":\"completed\",\"partsReceived\":null},\"classification\":{\"status\":\"queued\"}}";
    String url = serve((number, socket) -> {
      if (number == 1) {
        stopReading(socket);
        return;
      }
      try {
        InputStream in = socket.getInputStream();
        String head = readHead(in);
        int length = Integer.parseInt(head.replaceAll("(?is).*\r\ncontent-length: *(\\d+).*", "$1"));
        in.readNBytes(length);
        socket.getOutputStream().write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: " + asset.length()
            + "\r\nConnection: close\r\n\r\n" + asset).getBytes(StandardCharsets.UTF_8));
      } catch (IOException e) { throw new java.io.UncheckedIOException(e); }
    });
    CalmLensAppClient client = CalmLensAppClient.builder("upl_1").baseUrl(url).maxRetries(1)
        .transport(new UrlConnectionTransport(Duration.ofSeconds(5), Duration.ofMillis(300))).build();
    byte[] photo = new byte[8 * 1024 * 1024];
    String id = assertTimeoutPreemptively(Duration.ofSeconds(30),
        () -> client.create(AppUpload.ofBytes("photo.jpg", "image/jpeg", photo)).id());
    assertEquals("asset_1", id);
    assertEquals(2, connections.get());
  }

  @Test void anUploadWithoutRequestTimeoutFailsWhenServerStallsBeforeResponseHeaders() throws Exception {
    String url = serve((number, socket) -> {
      try {
        InputStream in = socket.getInputStream();
        String head = readHead(in);
        int length = Integer.parseInt(head.replaceAll("(?is).*\r\ncontent-length: *(\\d+).*", "$1"));
        in.readNBytes(length);
        Thread.sleep(Long.MAX_VALUE);
      } catch (IOException | InterruptedException ignored) { /* the test is over */ }
    });
    Transport transport = new UrlConnectionTransport(Duration.ofSeconds(5), Duration.ofMillis(300));
    long started = System.nanoTime();
    SocketTimeoutException error = assertTimeoutPreemptively(Duration.ofSeconds(20),
        () -> assertThrows(SocketTimeoutException.class, () -> transport.send(upload(url + "/upload", 1024, null))));
    assertTrue(Duration.ofNanos(System.nanoTime() - started).compareTo(Duration.ofSeconds(10)) < 0, error.getMessage());
  }
}
