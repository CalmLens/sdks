package com.calmlens;

import static org.junit.jupiter.api.Assertions.*;

import com.calmlens.app.AppUpload;
import com.calmlens.app.CalmLensAppClient;
import com.calmlens.app.UploadedAsset;
import com.calmlens.exception.CalmLensException;
import com.calmlens.internal.UploadForm;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

/** Multipart uploads through CalmLensAppClient resume with Idempotency-Replay-Only without re-sending Part 1. */
class AppMultipartResumeTest {
  private static final int MIB = 1024 * 1024;

  private record Sent(String path, Map<String, String> query, String key, String auth, byte[] file, boolean replayOnly) {}

  private static byte[] fileOf(int length) {
    byte[] bytes = new byte[length];
    for (int i = 0; i < length; i++) bytes[i] = (byte) ((i * 11) % 251);
    return bytes;
  }

  private static Map<String, String> query(String raw) {
    Map<String, String> out = new HashMap<>();
    if (raw != null) for (String pair : raw.split("&")) {
      String[] kv = pair.split("=", 2);
      out.put(URLDecoder.decode(kv[0], StandardCharsets.UTF_8), kv.length > 1 ? URLDecoder.decode(kv[1], StandardCharsets.UTF_8) : "");
    }
    return out;
  }

  private static Sent capture(Transport.Request request) throws IOException {
    byte[] raw;
    if (request.body() == null) raw = new byte[0];
    else try (InputStream in = request.body().open()) { raw = in.readAllBytes(); }
    String contentType = request.headers().get("Content-Type");
    byte[] file = UploadForm.isForm(contentType) ? UploadForm.read(raw, contentType).file() : raw;
    return new Sent(
        request.uri().getRawPath(),
        query(request.uri().getRawQuery()),
        request.headers().get("Idempotency-Key"),
        request.headers().get("Authorization"),
        file,
        "true".equals(request.headers().get("Idempotency-Replay-Only")));
  }

  private static String assetJson(String id, String uploadStatus, Integer partsReceived, String classificationStatus, String decision) {
    String parts = partsReceived == null ? "null" : partsReceived.toString();
    String decisionJson = decision == null ? "null" : "\"" + decision + "\"";
    return "{\"id\":\"" + id + "\",\"name\":\"clip.mp4\",\"uploaderId\":\"upl_1\",\"createdAt\":1765000000000,"
        + "\"upload\":{\"status\":\"" + uploadStatus + "\",\"partsReceived\":" + parts + "},"
        + "\"classification\":{\"status\":\"" + classificationStatus + "\",\"moderation\":{\"decision\":" + decisionJson + "}}}";
  }

  @Test void interruptedUploadProbesWithReplayOnlyAndSkipsPart1OnResume() {
    long partSize = 5L * MIB;
    byte[] payload = fileOf(11 * MIB);
    List<Sent> sent = new ArrayList<>();
    AtomicInteger part3Calls = new AtomicInteger();

    Transport transport = request -> {
      Sent s = capture(request);
      sent.add(s);
      if (s.replayOnly()) {
        assertEquals(0, s.file().length, "Idempotency-Replay-Only probe must send an empty file part");
        assertEquals("resume-key-1", s.key());
        return Fixtures.json(200, assetJson("ast_res", "uploading", 2, "queued", null));
      }
      if (!s.path().endsWith("/parts")) {
        return Fixtures.json(200, assetJson("ast_res", "uploading", 1, "queued", null));
      }
      String partNumber = s.query().get("partNumber");
      if ("2".equals(partNumber)) {
        return Fixtures.json(200, assetJson("ast_res", "uploading", 2, "queued", null));
      }
      if (part3Calls.incrementAndGet() == 1) {
        throw new IOException("network dropped on part 3");
      }
      return Fixtures.json(200, assetJson("ast_res", "completed", null, "completed", "allowed"));
    };

    CalmLensAppClient client = CalmLensAppClient.builder("upl_1")
        .baseUrl("https://api.calmlens.test/v1")
        .token("clct_static")
        .partSizeBytes(partSize)
        .maxRetries(0)
        .transport(transport)
        .build();

    AppUpload upload = AppUpload.ofBytes("clip.mp4", "video/mp4", payload).withIdempotencyKey("resume-key-1");
    assertThrows(CalmLensException.class, () -> client.classify(upload));
    assertEquals(3, sent.size(), "initial attempt sends parts 1, 2, and fails on 3");
    assertFalse(sent.get(0).replayOnly());

    sent.clear();
    List<long[]> progress = new ArrayList<>();
    UploadedAsset completed = client.classify(upload, (bytesSent, totalBytes) -> progress.add(new long[] {bytesSent, totalBytes}));

    assertEquals("ast_res", completed.id());
    assertEquals("allowed", completed.decision());
    // Resumed attempt: probe (empty file) + part 3 only; Part 1 and Part 2 are never re-sent.
    assertEquals(2, sent.size(), "expected replay-only probe + part 3 only, got: " + sent);
    assertTrue(sent.get(0).replayOnly());
    assertEquals("/v1/uploaders/upl_1/assets", sent.get(0).path());
    assertEquals(0, sent.get(0).file().length);
    assertFalse(sent.get(1).replayOnly());
    assertEquals("/v1/uploaders/upl_1/assets/ast_res/parts", sent.get(1).path());
    assertEquals("3", sent.get(1).query().get("partNumber"));
    assertEquals("resume-key-1:part-3", sent.get(1).key());

    ByteArrayOutputStream expectedPart3 = new ByteArrayOutputStream();
    expectedPart3.write(payload, 10 * MIB, MIB);
    assertArrayEquals(expectedPart3.toByteArray(), sent.get(1).file());
    assertEquals(10L * MIB, progress.get(0)[0]);
    assertEquals(11L * MIB, progress.get(progress.size() - 1)[0]);

    // Subsequent upload with the same key starts fresh (no longer in interruptedUploads) if reused.
    sent.clear();
    client.classify(upload);
    assertFalse(sent.get(0).replayOnly());
  }

  @Test void replayOnlyCompletedAssetReturnsImmediatelyAnd204FallsBackToPart1() {
    long partSize = 5L * MIB;
    byte[] payload = fileOf(11 * MIB);
    List<Sent> sent = new ArrayList<>();
    AtomicInteger phase = new AtomicInteger(0);

    Transport transport = request -> {
      Sent s = capture(request);
      sent.add(s);
      if (s.replayOnly()) {
        if (phase.get() == 1) {
          return Fixtures.json(200, assetJson("ast_done", "completed", null, "completed", "allowed"));
        }
        return new Transport.Response(204, Map.of(), new byte[0]);
      }
      if (phase.get() == 0 && s.path().endsWith("/parts")) {
        throw new IOException("lost connection on part 2");
      }
      if (!s.path().endsWith("/parts")) {
        return Fixtures.json(200, assetJson("ast_fresh", "uploading", 1, "queued", null));
      }
      boolean isFinal = "true".equals(s.query().get("isFinal"));
      return Fixtures.json(200, assetJson("ast_fresh", isFinal ? "completed" : "uploading", null, isFinal ? "completed" : "queued", isFinal ? "allowed" : null));
    };

    CalmLensAppClient client = CalmLensAppClient.builder("upl_1")
        .baseUrl("https://api.calmlens.test/v1")
        .token("clct_static")
        .partSizeBytes(partSize)
        .maxRetries(0)
        .transport(transport)
        .build();

    AppUpload upload = AppUpload.ofBytes("clip.mp4", "video/mp4", payload).withIdempotencyKey("resume-key-2");
    assertThrows(CalmLensException.class, () -> client.create(upload));

    // Phase 1: probe finds upload already completed -> returns without sending any part.
    phase.set(1);
    sent.clear();
    List<long[]> progress = new ArrayList<>();
    UploadedAsset done = client.create(upload, (bytesSent, totalBytes) -> progress.add(new long[] {bytesSent, totalBytes}));
    assertEquals("ast_done", done.id());
    assertEquals(1, sent.size());
    assertTrue(sent.get(0).replayOnly());
    assertEquals(11L * MIB, progress.get(progress.size() - 1)[0]);

    // Trigger another interruption, then phase 2 returns 204 -> falls back cleanly to sending Part 1.
    phase.set(0);
    assertThrows(CalmLensException.class, () -> client.create(upload));
    phase.set(2);
    sent.clear();
    UploadedAsset fresh = client.create(upload);
    assertEquals("ast_fresh", fresh.id());
    assertEquals(4, sent.size(), "probe (204) + part 1 + part 2 + part 3");
    assertTrue(sent.get(0).replayOnly());
    assertFalse(sent.get(1).replayOnly());
    assertEquals("1", sent.get(1).query().get("partNumber"));
    assertEquals(5 * MIB, sent.get(1).file().length);
  }

  @Test void freshTokenFromGetTokenDoesNotSendReplayOnlyProbe() {
    long partSize = 5L * MIB;
    byte[] payload = fileOf(6 * MIB);
    List<Sent> sent = new ArrayList<>();
    AtomicInteger tokenSeq = new AtomicInteger();
    AtomicInteger failOnce = new AtomicInteger();

    Transport transport = request -> {
      Sent s = capture(request);
      sent.add(s);
      if (s.path().endsWith("/parts") && failOnce.incrementAndGet() == 1) {
        throw new IOException("transient failure");
      }
      if (!s.path().endsWith("/parts")) {
        return Fixtures.json(200, assetJson("ast_tok", "uploading", 1, "queued", null));
      }
      return Fixtures.json(200, assetJson("ast_tok", "completed", null, "queued", null));
    };

    CalmLensAppClient client = CalmLensAppClient.builder("upl_1")
        .baseUrl("https://api.calmlens.test/v1")
        .getToken(() -> "clct_tok_" + tokenSeq.incrementAndGet())
        .partSizeBytes(partSize)
        .maxRetries(0)
        .transport(transport)
        .build();

    AppUpload upload = AppUpload.ofBytes("clip.mp4", "video/mp4", payload).withIdempotencyKey("resume-key-3");
    assertThrows(CalmLensException.class, () -> client.create(upload));

    sent.clear();
    UploadedAsset asset = client.create(upload);
    assertEquals("ast_tok", asset.id());
    assertEquals(2, sent.size());
    assertFalse(sent.get(0).replayOnly(), "new token has its own partition so part 1 sends directly");
    assertEquals("Bearer clct_tok_2", sent.get(0).auth());
  }
}
