package com.calmlens;

import static org.junit.jupiter.api.Assertions.*;

import com.calmlens.exception.CalmLensException;
import com.calmlens.internal.UploadForm;
import com.calmlens.models.Asset;
import com.calmlens.models.PolicyPresetId;
import com.calmlens.models.UploadStatus;
import com.calmlens.models.Visibility;
import com.calmlens.params.AssetCreateParams;
import com.calmlens.params.AssetUploadPartParams;
import com.calmlens.params.ClientTokenSignParams;
import com.calmlens.params.Content;
import com.calmlens.params.PolicyCreateParams;
import com.calmlens.params.ProcessingOptionsParams;
import com.calmlens.params.ProjectSettingsUpdateParams;
import com.calmlens.params.ProjectSettingsValuesPatchParams;
import com.calmlens.params.UploaderParams;
import com.calmlens.testing.MockCalmLensServerClient;
import com.google.gson.JsonParser;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

/** Uploads with checksums, and whose parts are sent several at once. */
class ParallelPartsTest {
  private static final int MIB = 1024 * 1024;
  private static final int PART = 5 * MIB;

  /** Distinct bytes, so a part sent from the wrong offset shows. */
  private static byte[] fileOf(int length) {
    byte[] bytes = new byte[length];
    for (int i = 0; i < length; i++) bytes[i] = (byte) ((i * 7) % 251);
    return bytes;
  }

  private static String sum(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (java.security.NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  private static Map<String, String> query(String raw) {
    if (raw == null) return Map.of();
    return Arrays.stream(raw.split("&")).map(pair -> pair.split("=", 2)).collect(Collectors.toMap(pair -> pair[0], pair -> pair[1]));
  }

  /**
   * An API that takes an upload of {@code count} parts in any order. It answers no later part until
   * {@code together} of them are in flight, or two seconds have passed.
   */
  private static final class Api implements Transport {
    final int count;
    final int together;
    final TreeMap<Integer, byte[]> parts = new TreeMap<>();
    final TreeMap<Integer, String> keys = new TreeMap<>();
    final List<Integer> sent = new ArrayList<>();
    Map<String, String> first = Map.of();
    int listed, inFlight, mostInFlight, refuse;
    /** Answers no later part until the calling thread is interrupted. */
    boolean hang;

    Api(int count, int together) {
      this.count = count;
      this.together = together;
    }

    private Transport.Response asset() {
      boolean done = parts.size() == count;
      Map<String, Object> asset = Fixtures.asset("asset-1", "pending", "pending");
      Map<String, Object> upload = new HashMap<>();
      upload.put("status", done ? "completed" : "uploading");
      upload.put("partsReceived", done ? null : parts.size());
      upload.put("expiresAt", done ? null : 1);
      asset.put("upload", upload);
      return Fixtures.json(200, new com.google.gson.GsonBuilder().serializeNulls().create().toJson(asset));
    }

    @Override public Transport.Response send(Transport.Request request) throws java.io.IOException, InterruptedException {
      byte[] body = new byte[0];
      if (request.body() != null) try (InputStream in = request.body().open()) { body = in.readAllBytes(); }
      synchronized (this) {
        if (request.method().equals("GET") && request.uri().getPath().endsWith("/parts")) {
          listed++;
          return Fixtures.json(200, "{\"parts\":[" + parts.entrySet().stream()
              .map(part -> "{\"partNumber\":" + part.getKey() + ",\"sha256\":\"" + sum(part.getValue()) + "\"}").collect(Collectors.joining(",")) + "]}");
        }
        if (request.method().equals("GET") || request.headers().containsKey("Idempotency-Replay-Only")) return asset();
        Map<String, String> query = query(request.uri().getRawQuery());
        int number = Integer.parseInt(query.get("partNumber"));
        if (number == 1) {
          first = query;
          body = UploadForm.read(body, request.headers().get("Content-Type")).file();
        } else {
          mostInFlight = Math.max(mostInFlight, ++inFlight);
          notifyAll();
          try {
            while (hang) wait();
            long until = System.nanoTime() + 2_000_000_000L;
            for (long left; mostInFlight < together && (left = until - System.nanoTime()) > 0; ) wait(left / 1_000_000 + 1);
          } finally {
            inFlight--;
          }
        }
        if (number == refuse || !sum(body).equals(query.get("sha256")))
          return Fixtures.json(400, "{\"code\":\"upload/checksum-mismatch\",\"message\":\"\"}");
        sent.add(number);
        parts.put(number, body);
        keys.put(number, request.headers().get("Idempotency-Key"));
        return asset();
      }
    }

    synchronized String stored() {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      parts.values().forEach(out::writeBytes);
      return sum(out.toByteArray());
    }
  }

  private static CalmLensServerClient client(Transport transport) {
    return CalmLensServerClient.builder().apiKey("key").projectId("p").partSizeBytes((long) PART).maxRetries(0).transport(transport).build();
  }

  private static AssetCreateParams.Builder upload(Content content) { return AssetCreateParams.builder().setName("clip.mp4").setContent(content); }

  private static RequestOptions key(String key) { return RequestOptions.builder().setIdempotencyKey(key).build(); }

  private static void refused(String code, Executable call) { assertEquals(code, assertThrows(CalmLensException.class, call).getCode()); }

  @Test void laterPartsAreSentFourAtOnceWithTheirChecksums() {
    byte[] file = fileOf(27 * MIB);
    Api api = new Api(6, 4);
    Asset asset = client(api).assets().create(upload(Content.bytes(file, "video/mp4").withSha256(sum(file))).build(), key("K"));
    assertEquals(UploadStatus.COMPLETED, asset.getUpload().getStatus());
    assertEquals(sum(file), api.stored());
    assertEquals(List.of("K", "K:part-2", "K:part-3", "K:part-4", "K:part-5", "K:part-6"), List.copyOf(api.keys.values()));
    assertEquals(List.of("true", sum(file)), List.of(api.first.get("parallelParts"), api.first.get("totalSha256")));
    assertEquals(4, api.mostInFlight);
  }

  @Test void aResumedUploadListsItsPartsAndSendsOnlyTheMissingOnes() {
    byte[] file = fileOf(27 * MIB);
    Api api = new Api(6, 1);
    CalmLensServerClient client = client(api);
    AssetCreateParams params = upload(Content.bytes(file, "video/mp4")).build();
    api.refuse = 3;
    refused(ErrorCodes.UPLOAD_CHECKSUM_MISMATCH, () -> client.assets().create(params, key("K")));
    assertEquals(0, api.listed);
    List<Integer> missing = new ArrayList<>(List.of(1, 2, 3, 4, 5, 6));
    missing.removeAll(api.parts.keySet());
    api.refuse = 0;
    api.sent.clear();
    assertEquals(UploadStatus.COMPLETED, client.assets().create(params, key("K")).getUpload().getStatus());
    Collections.sort(api.sent);
    assertEquals(missing, api.sent);
    assertEquals(1, api.listed);
    assertEquals(sum(file), api.stored());
  }

  @Test void interruptingTheCallerStopsEveryPart() throws InterruptedException {
    Api api = new Api(6, 1);
    api.hang = true;
    List<Object> outcome = Collections.synchronizedList(new ArrayList<>());
    Thread caller = new Thread(() -> {
      try {
        outcome.add(client(api).assets().create(upload(Content.bytes(fileOf(27 * MIB), "video/mp4")).build()));
      } catch (CalmLensException error) {
        outcome.addAll(List.of(error.getCode(), Thread.currentThread().isInterrupted()));
      }
    });
    caller.start();
    synchronized (api) { while (api.inFlight < 4) api.wait(); }
    caller.interrupt();
    caller.join(10_000);
    assertEquals(List.of(ErrorCodes.SDK_CANCELLED, true), outcome);
    synchronized (api) { assertEquals(List.of(0, List.of(1)), List.of(api.inFlight, api.sent)); }
  }

  @Test void checksumsAndParallelPartsOnUploadsSentByHand() {
    List<Map<String, String>> queries = new ArrayList<>();
    CalmLensServerClient client = client(request -> {
      queries.add(query(request.uri().getRawQuery()));
      return new Api(2, 1).asset();
    });
    byte[] bytes = "bytes".getBytes(StandardCharsets.UTF_8);
    Asset asset = client.assets().create(AssetCreateParams.builder().setName("a").setPart(Content.bytes(bytes, "image/png").withSha256("aa"))
        .setTotalSizeInBytes(7L).setTotalSha256("bb").setParallelParts(true).build());
    assertEquals(1, asset.getUpload().getExpiresAt().orElseThrow().toEpochMilli());
    assertEquals(List.of("aa", "bb", "true"), List.of(queries.get(0).get("sha256"), queries.get(0).get("totalSha256"), queries.get(0).get("parallelParts")));
    client.assets().uploadPart("a", AssetUploadPartParams.builder().setPart(Content.bytes(bytes, "image/png").withPartNumber(2).withSha256("cc")).build());
    client.assets().create(upload(Content.bytes(bytes, "image/png").withSha256("dd")).build());
    assertEquals(List.of("cc", "dd"), List.of(queries.get(1).get("sha256"), queries.get(2).get("sha256")));
    refused(ErrorCodes.SDK_INVALID_ARGUMENT, () -> client.assets().create(upload(Content.bytes(bytes, "image/png")).setParallelParts(true).build()));
    refused(ErrorCodes.SDK_INVALID_ARGUMENT, () -> client.assets().create(upload(Content.bytes(bytes, "image/png")).setTotalSha256("aa").build()));
    refused(ErrorCodes.SDK_INVALID_ARGUMENT, () -> client.assets().create(upload(Content.text("x").withSha256("aa")).build()));
    refused(ErrorCodes.SDK_INVALID_ARGUMENT, () -> client.assets().uploadPart("a",
        AssetUploadPartParams.builder().setPart(Content.text("x").withPartNumber(2).withSha256("aa")).build()));
    assertEquals(3, queries.size());
  }

  private static Asset start(CalmLensServerClient client, byte[] file, String whole) {
    byte[] first = Arrays.copyOf(file, PART);
    return client.assets().create(AssetCreateParams.builder().setName("clip.mp4").setPart(Content.bytes(first, "video/mp4").withSha256(sum(first)))
        .setTotalSizeInBytes((long) file.length).setTotalSha256(whole).setParallelParts(true).build());
  }

  private static Asset send(CalmLensServerClient client, Asset asset, int number, byte[] bytes, String checksum) {
    return client.assets().uploadPart(asset.getId(),
        AssetUploadPartParams.builder().setPart(Content.bytes(bytes, "video/mp4").withPartNumber(number).withSha256(checksum)).build());
  }

  @Test void theMockTakesPartsOfAParallelUploadInAnyOrder() {
    CalmLensServerClient client = new MockCalmLensServerClient().client();
    byte[] file = fileOf(11 * MIB), middle = Arrays.copyOfRange(file, PART, 2 * PART), last = Arrays.copyOfRange(file, 2 * PART, file.length);
    Asset asset = start(client, file, sum(file));
    assertTrue(asset.getUpload().getExpiresAt().orElseThrow().isAfter(asset.getCreatedAt()));
    refused(ErrorCodes.UPLOAD_CHECKSUM_MISMATCH, () -> send(client, asset, 3, last, sum(file)));
    Asset third = send(client, asset, 3, last, sum(last));
    assertEquals(UploadStatus.UPLOADING, third.getUpload().getStatus());
    assertEquals(2, third.getUpload().getPartsReceived().orElseThrow());
    byte[] other = new byte[last.length];
    refused(ErrorCodes.UPLOAD_PART_CONFLICT, () -> send(client, asset, 3, other, sum(other)));
    Asset done = send(client, asset, 2, middle, sum(middle));
    assertEquals(UploadStatus.COMPLETED, done.getUpload().getStatus());
    assertTrue(done.getUpload().getExpiresAt().isEmpty());
    assertEquals(file.length, done.getContent().getSizeInBytes().orElseThrow());
  }

  @Test void theMockRemovesAFileThatIsNotTheOneDeclared() {
    CalmLensServerClient client = new MockCalmLensServerClient().client();
    byte[] file = fileOf(11 * MIB);
    Asset asset = start(client, file, sum(new byte[1]));
    send(client, asset, 2, Arrays.copyOfRange(file, PART, 2 * PART), null);
    refused(ErrorCodes.UPLOAD_CHECKSUM_MISMATCH, () -> send(client, asset, 3, Arrays.copyOfRange(file, 2 * PART, file.length), null));
    refused(ErrorCodes.ASSET_NOT_FOUND, () -> client.assets().retrieve(asset.getId()));
  }

  private static ClientTokenSignParams.UploadOptions.Builder token() {
    return ClientTokenSignParams.UploadOptions.builder().setUploaderId("uploader-1").setSingleUse(false);
  }

  private static String sign(ClientTokenSignParams.UploadOptions.Builder upload) {
    return client(request -> { throw new AssertionError("signing sends nothing"); }).clientTokens()
        .sign(ClientTokenSignParams.builder().setUpload(upload.build()).build()).getToken();
  }

  @Test void anUploadTokenFixesItsAsset() {
    String token = sign(token().setName("photo.jpg").setVisibility(Visibility.PRIVATE)
        .setProcessingOptions(ProcessingOptionsParams.builder().setRetainContent(true).build()).setMaxSizeInBytes(1024L)
        .setAllowedContentTypes(List.of("image/jpeg", "image/png")).setMetadata(Map.of("orderId", 7)).setTags(List.of("source")).setPolicyId("pol_1"));
    String claims = new String(Base64.getUrlDecoder().decode(token.substring(5, token.indexOf('.'))), StandardCharsets.UTF_8);
    assertEquals(JsonParser.parseString("""
        {"u":"uploader-1","l":"photo.jpg","v":"private","o":{"retainContent":true},"s":1024,
         "c":"image/jpeg,image/png","m":{"orderId":7},"g":["source"],"y":"pol_1"}"""), JsonParser.parseString(claims).getAsJsonObject().get("u"));
  }

  @Test void anUploadTokenTheApiWouldRefuseIsNotSigned() {
    for (var upload : List.of(token().setName(" "), token().setName("x".repeat(1025)), token().setMaxSizeInBytes(0L),
        token().setAllowedContentTypes(List.of()), token().setAllowedContentTypes(List.of("not a type")),
        token().setMetadata(Map.of("a", "x".repeat(8192))), token().setTags(List.of("")), token().setTags(Collections.nCopies(101, "a")),
        token().setPolicyId(" "), token().setPolicyId("p".repeat(65))))
      refused(ErrorCodes.SDK_INVALID_ARGUMENT, () -> sign(upload));
  }

  @Test void theMockModeratesAnUploadWithItsTokensPolicy() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient();
    CalmLensServerClient client = mock.client();
    client.projects().updateSettings(ProjectSettingsUpdateParams.builder()
        .setSettings(ProjectSettingsValuesPatchParams.builder().setNativeApps(true).build()).build());
    String policy = client.policies().create(PolicyCreateParams.builder().setPresetId(PolicyPresetId.CHILDREN_PLATFORM).build()).getId();
    String uploader = client.uploaders().ensure(List.of(UploaderParams.builder().setKey("photos").setName("Photos").build())).getUploaders().get(0).getId();
    Function<String, Asset> upload = policyId -> mock.receiveBrowserUpload(uploader,
        MockCalmLensServerClient.BrowserUpload.of("photo.png", new byte[] {1}, "image/png").withToken(client.clientTokens().sign(ClientTokenSignParams.builder()
            .setUpload(ClientTokenSignParams.UploadOptions.builder().setUploaderId(uploader).setPolicyId(policyId).build()).build()).getToken()));
    assertEquals(policy, upload.apply(policy).getPolicyId().orElseThrow());
    refused(ErrorCodes.POLICY_NOT_FOUND, () -> upload.apply("pol_" + "0".repeat(20)));
  }
}
