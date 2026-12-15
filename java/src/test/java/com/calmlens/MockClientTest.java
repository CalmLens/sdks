package com.calmlens;

import static org.junit.jupiter.api.Assertions.*;

import com.calmlens.exception.*;
import com.calmlens.internal.Json;
import com.calmlens.internal.UploadForm;
import com.calmlens.models.*;
import com.calmlens.params.*;
import com.calmlens.testing.MockCalmLensServerClient;
import com.calmlens.testing.MockDecision;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class MockClientTest {
  private static CalmLensServerClient.Builder builder(String key, String project) {
    return CalmLensServerClient.builder().apiKey(key).projectId(project);
  }

  /**
   * A complete asset response, as the in-memory API sends one, with the given ID, processing status
   * and decision ({@code pending} for none yet).
   */
  private static JsonObject asset(String id, String processing, String decision) {
    JsonObject asset = new MockCalmLensServerClient().client().assets().create("photo.png", new byte[] {1}, "image/png").getRawJsonObject();
    asset.addProperty("id", id);
    JsonObject classification = asset.getAsJsonObject("classification");
    classification.addProperty("status", processing);
    classification.getAsJsonObject("moderation").add("decision", "pending".equals(decision) ? JsonNull.INSTANCE : new JsonPrimitive(decision));
    return asset;
  }

  /** A complete event of the mock's project, as the API sends one. */
  private static Map<String, Object> event(String id, String type, String assetId, List<Map<String, Object>> facts) {
    Map<String, Object> event = new java.util.LinkedHashMap<>();
    event.put("id", id);
    event.put("projectId", MockCalmLensServerClient.MOCK_PROJECT_ID);
    event.put("actor", Map.of("type", "api-key"));
    event.put("type", type);
    event.put("severity", "low");
    event.put("title", type);
    event.put("resource", assetId == null ? null : Map.of("kind", "asset", "id", assetId, "sequence", 1));
    event.put("facts", facts);
    event.put("createdAt", 1_700_000_000_000L);
    return event;
  }

  /** {@code harassment.insult} is a test input signal; the qualifier it declares is harassment-abuse. */
  @Test void aFlagRefusesAnUnknownQualifierWithTheTestInputDetails() {
    CalmLensException error = assertThrows(CalmLensException.class,
        () -> MockDecision.of("blocked").flag("harassment", 0.93, Map.of("harassment-insult", 0.91)));
    assertEquals("sdk/invalid-argument", error.getCode());
    Map<String, Object> details = error.getDetails();
    assertEquals(List.of("harassment", "harassment-insult", "unknown-qualifier"),
        List.of(details.get("category"), details.get("qualifier"), details.get("reason")));
    assertTrue(((List<?>) details.get("allowed")).contains("harassment-abuse"), details.toString());
  }

  @Test void nativeBinaryContentArrivesUnchanged() {
    byte[] data = new byte[256];
    for (int i = 0; i < data.length; i++) data[i] = (byte) i;
    MockCalmLensServerClient mock = new MockCalmLensServerClient().enqueue(200, asset("asset-1", "processing", "pending"));
    mock.client().assets().create(AssetCreateParams.builder().setName("all-bytes.png").setContent(Content.bytes(data, "image/png")).build());
    var sent = mock.requests().get(0);
    UploadForm.Parsed form = Fixtures.form(sent);
    assertArrayEquals(data, form.file());
    assertEquals("image/png", form.fileType());
    assertEquals(JsonParser.parseString("{\"name\":\"all-bytes.png\"}"), JsonParser.parseString(form.options()));
    assertEquals("256", sent.query().get("sizeInBytes"));
    assertEquals("image/png", sent.query().get("contentType"));
    assertEquals("false", sent.query().get("wait"));
  }

  @Test void queuedErrorsUseTheApiStatusAndBodyShape() {
    for (String code : List.of(ErrorCodes.ASSET_NOT_FOUND, ErrorCodes.ASSET_HELD, ErrorCodes.API_KEY_INVALID, ErrorCodes.ASSET_DUPLICATE_EXTERNAL_ID)) {
      MockCalmLensServerClient mock = new MockCalmLensServerClient().enqueueError(code);
      ApiException error = assertThrows(ApiException.class, () -> mock.client().assets().retrieve("a"));
      assertEquals(code, error.getCode());
      assertEquals(ErrorCodes.httpStatus(code).orElseThrow(), error.getStatus());
      assertEquals(Map.of(), error.getDetails());
      String requestId = error.getRequestId().orElseThrow();
      assertTrue(requestId.startsWith("req_mock_"), requestId);
    }
    assertThrows(IllegalArgumentException.class, () -> new MockCalmLensServerClient().enqueueError("made/up"));
  }

  @Test void waitForDecisionReadsQueuedAssetsAndTimesOutWithoutWaiting() {
    // A reviewer's decision on an asset still processing doesn't settle it; failing does.
    MockCalmLensServerClient decided = new MockCalmLensServerClient().enqueue("GET", "/assets/asset-1", 200, asset("asset-1", "processing", "blocked"))
        .enqueue("GET", "/assets/asset-1", 200, asset("asset-1", "failed", "pending"));
    Asset asset = decided.client().assets().waitForDecision("asset-1");
    assertEquals("asset-1", asset.getId());
    assertSame(AssetClassificationStatus.FAILED, asset.getClassification().getStatus());
    assertEquals(2, decided.requests().size());
    assertEquals(0, decided.remainingResponses());

    // One long-poll for the whole seconds left of the 10 s (9 once the call has started), which the
    // mock holds without sleeping; with under a second left, plain checks after the backoff's
    // skipped waits (500 ms, then the rest), then the timeout.
    MockCalmLensServerClient pending = new MockCalmLensServerClient();
    for (int i = 0; i < 9; i++) pending.enqueue(200, asset("asset-1", "processing", "pending"));
    long started = System.nanoTime();
    TimeoutException error = assertThrows(TimeoutException.class,
        () -> pending.client().assets().waitForDecision("asset-1", Duration.ofSeconds(10)));
    assertTrue(Duration.ofNanos(System.nanoTime() - started).compareTo(Duration.ofSeconds(5)) < 0);
    assertEquals(ErrorCodes.SDK_TIMEOUT, error.getCode());
    Map<String, Object> details = new java.util.HashMap<>();
    details.put("assetId", "asset-1");
    details.put("classificationStatus", "processing");
    details.put("moderationDecision", null);
    assertEquals(details, error.getDetails());
    assertEquals(List.of(Map.of("waitFor", "decision", "waitTimeout", "9"), Map.of(), Map.of()),
        pending.requests().stream().map(request -> request.query()).toList());
    assertEquals(6, pending.remainingResponses());
  }

  @Test void mocksWithRetriesRetryLikeTheRealClientWithoutWaiting() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(builder("key", "project-1").maxRetries(2))
        .enqueueError(ErrorCodes.IDEMPOTENCY_REQUEST_IN_PROGRESS)
        .enqueue(200, asset("asset-1", "completed", "allowed"));
    long started = System.nanoTime();
    assertEquals("asset-1", mock.client().text().classify("hello").getId());
    assertTrue(Duration.ofNanos(System.nanoTime() - started).compareTo(Duration.ofMillis(900)) < 0);
    assertEquals(2, mock.requests().size());
    assertEquals(mock.requests().get(0).header("Idempotency-Key"), mock.requests().get(1).header("Idempotency-Key"));
    assertEquals(java.util.Arrays.asList(409, 200), mock.requests().stream().map(MockCalmLensServerClient.Request::status).toList());
  }

  @Test void theOptionsProjectIsUsedWithoutABuilderAndRefusedWithOne() {
    var mock = new MockCalmLensServerClient(new MockCalmLensServerClient.Options().projectId("project-7"));
    mock.client().assets().list();
    assertEquals("/projects/project-7/assets", mock.requests().get(0).path());
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(CalmLensException.class, () -> new MockCalmLensServerClient(
        builder("key", "project-2"), new MockCalmLensServerClient.Options().projectId("project-7"))).getCode());
  }

  @Test void failuresMustNameAnOperationThatSendsARequest() {
    var options = new MockCalmLensServerClient.FailureOptions();
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(CalmLensException.class, () -> options.operation("clientTokens.sign")).getCode());
    MockCalmLensServerClient mock = new MockCalmLensServerClient();
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(CalmLensException.class, () -> mock.failNextRequest("made/up")).getCode());
    // A decision is a request too, so its failure waits for it.
    mock.failNextRequest(ErrorCodes.ASSET_PROCESSING, new MockCalmLensServerClient.FailureOptions().operation("assets.decide"));
    mock.client().folders().list();
    assertEquals(ErrorCodes.ASSET_PROCESSING, assertThrows(ApiException.class, () -> mock.client().assets().decide("asset_00000000000000000000",
        AssetDecideParams.builder().setDecision(AssetModerationDecision.BLOCKED).setNote("spam").build())).getCode());
  }

  /** After a timeout, a write's error names its idempotency key and an upload's its external ID, so the caller can find out whether it landed. */
  @Test void aFailedWriteNamesItsIdempotencyKeyAndAnUploadItsExternalId() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient();
    mock.failRequests("timeout");
    TimeoutException upload = assertThrows(TimeoutException.class, () -> mock.client().assets().create(AssetCreateParams.builder().setName("a.txt")
        .setExternalId("post-1").setContent(Content.bytes("hi".getBytes(StandardCharsets.UTF_8), "text/plain")).build(),
        RequestOptions.builder().setIdempotencyKey("upload-1").build()));
    assertEquals("upload-1", upload.getIdempotencyKey().orElseThrow());
    assertEquals("post-1", upload.getExternalId().orElseThrow());
    // The key the client generated is named too, and the key the request carried.
    TimeoutException text = assertThrows(TimeoutException.class, () -> mock.client().text().classify("hello"));
    String generated = text.getIdempotencyKey().orElseThrow();
    assertEquals(generated, mock.requests().get(mock.requests().size() - 1).headers().get("idempotency-key"));
    assertTrue(text.getExternalId().isEmpty());
    // A read sends no key.
    TimeoutException read = assertThrows(TimeoutException.class, () -> mock.client().folders().list());
    assertTrue(read.getIdempotencyKey().isEmpty());
  }

  /** D20: a text without a name is named after its external ID, else "text". */
  @Test void aTextIsNamedAfterItsExternalId() {
    CalmLensServerClient client = new MockCalmLensServerClient().client();
    assertEquals("posts/42", client.text().classify(TextClassifyParams.builder().setText("hi").setExternalId("posts/42").build()).getName());
    assertEquals("text", client.text().classify("hi").getName());
    assertEquals("mine", client.text().classify(TextClassifyParams.builder().setText("hi").setExternalId("posts/43").setName("mine").build()).getName());
  }

  /** {@code failRequests} fails every request, so a number of times is refused rather than ignored. */
  @Test void failRequestsRefusesANumberOfTimes() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient();
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(CalmLensException.class,
        () -> mock.failRequests("timeout", new MockCalmLensServerClient.FailureOptions().times(2))).getCode());
    // Nothing was queued.
    assertEquals(0, mock.client().folders().list().getItems().size());
  }

  /** Like the API, a reply keeps the references whose text fits the characters CalmLens reads, each post read up to its own cap. */
  @Test void theMockKeepsTheContextReferencesWhoseTextFits() {
    CalmLensServerClient client = new MockCalmLensServerClient().client();
    List<String> full = new java.util.ArrayList<>();
    for (int i = 0; i < 5; i++) full.add(client.text().classify(String.valueOf((char) ('a' + i)).repeat(2000)).getId());
    String accented = client.text().classify("é".repeat(2000)).getId();
    String longer = client.text().classify("z".repeat(2500)).getId();
    java.util.function.Function<List<String>, List<String>> reply = ids -> reply(client, ids).getItems().stream().map(ModerationContextItem::getAssetId).toList();
    // 8,000 characters hold the newest four full posts.
    assertEquals(full.subList(1, 5), reply.apply(full));
    // Characters are code points: four posts of 2,000 fit, though the accented post's UTF-8 bytes would not.
    assertEquals(List.of(full.get(0), full.get(1), full.get(2), accented), reply.apply(List.of(full.get(0), full.get(1), full.get(2), accented)));
    // A post is read to 2,000 characters, so the longer one still leaves room for three more.
    assertEquals(List.of(full.get(0), full.get(1), full.get(2), longer), reply.apply(List.of(full.get(0), full.get(1), full.get(2), longer)));
    // Posts without text count no characters, and at most the newest ten are used.
    List<String> images = new java.util.ArrayList<>();
    for (int i = 0; i < 12; i++) images.add(client.assets().create("photo.png", new byte[] {1}, "image/png").getId());
    assertEquals(images.subList(2, 12), reply.apply(images));
  }

  private static ModerationContext reply(CalmLensServerClient client, List<String> ids) {
    return client.text().classify(TextClassifyParams.builder().setText("Same to you")
        .setContext(ModerationContextParams.of(ids.stream().map(ModerationContextItemParams::of).toList())).build()).getContext().orElseThrow();
  }

  /** Like the API, a reference the project doesn't have is listed as missing, and a post whose content isn't kept is refused. */
  @Test void theMockListsMissingContextAndRefusesUnretainedPosts() {
    CalmLensServerClient client = new MockCalmLensServerClient().client();
    String kept = client.text().classify("hello").getId();
    String unknown = "asset_00000000000000000000";
    ModerationContext context = reply(client, List.of(unknown, kept));
    assertEquals(List.of(kept), context.getItems().stream().map(ModerationContextItem::getAssetId).toList());
    assertEquals(List.of(unknown), context.getMissingItems().orElseThrow().stream().map(ModerationContextItem::getAssetId).toList());
    assertTrue(reply(client, List.of(kept)).getMissingItems().isEmpty());
    String unretained = client.assets().create(AssetCreateParams.builder().setName("old.txt")
        .setContent(Content.bytes("bye".getBytes(StandardCharsets.UTF_8), "text/plain"))
        .setProcessingOptions(ProcessingOptionsParams.builder().setRetainContent(false).build()).build()).getId();
    ApiException refused = assertThrows(ApiException.class, () -> reply(client, List.of(kept, unretained)));
    assertEquals(ErrorCodes.CONTEXT_CONTENT_NOT_RETAINED, refused.getCode());
    assertEquals(unretained, refused.getDetails().get("assetId"));
  }

  /** The shared scenarios serve bytes; Java also serves text, as UTF-8, and refuses a URL or type no project could answer with. */
  @Test void aServedUrlsTextIsItsUtf8Bytes() {
    byte[][] seen = new byte[1][];
    MockCalmLensServerClient mock = new MockCalmLensServerClient(new MockCalmLensServerClient.Options().moderate(input -> {
      seen[0] = input.content().bytes();
      return MockDecision.of("allowed");
    }));
    mock.serveUrl("HTTPS://Example.test:443/notes", "héllo", "text/plain; charset=utf-8");
    Asset asset = mock.client().assets().classify(AssetCreateParams.builder().setName("notes").setUrl("https://example.test/notes").build());
    assertSame(AssetType.PLAINTEXT_DOCUMENT, asset.getType());
    assertArrayEquals("héllo".getBytes(StandardCharsets.UTF_8), seen[0]);
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(CalmLensException.class, () -> mock.serveUrl("/notes", "text", "text/plain")).getCode());
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(CalmLensException.class, () -> mock.serveUrl("https://example.test/a", "text", " ")).getCode());
  }

  @Test void routedResponsesOnlyAnswerTheirRoute() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(builder("key", "project-1").maxRetries(0))
        .enqueue("GET", "/assets/search", 200, Map.of("query", "cats", "semanticStatus", "ready", "items",
            List.of(Map.of("asset", asset("queued-1", "completed", "allowed"), "score", 1, "matchedFields", List.of("name")))));
    mock.client().assets().create("stored.png", new byte[] {1}, "image/png");
    // Other routes go to the in-memory API while the routed response waits for its route.
    assertEquals(List.of("stored.png"), mock.client().assets().list().getItems().stream().map(Asset::getName).toList());
    assertEquals(1, mock.remainingResponses());
    AssetSearchParams stored = AssetSearchParams.builder().setQuery("stored").build();
    assertEquals("queued-1", mock.client().assets().search(stored).getItems().get(0).getAsset().getId());
    assertEquals(0, mock.remainingResponses());
    assertEquals("stored.png", mock.client().assets().search(stored).getItems().get(0).getAsset().getName());
  }

  @Test void eventsAndCdnResponsesLookReal() {
    Map<String, Object> event = event("event-1", "asset.blocked", "asset-1", List.of(Map.of("key", "asset-name", "value", "Ada.png")));
    MockCalmLensServerClient mock = new MockCalmLensServerClient().enqueueEvents("cursor-2", false, event)
        .enqueueCdn(200, "image/webp", new byte[] {1, 2, 3});
    EventsPage page = mock.client().events().list(EventListParams.builder().setCursor("cursor-1").build());
    assertEquals("cursor-2", page.getNextCursor());
    assertSame(EventType.ASSET_BLOCKED, page.getItems().get(0).getType());
    assertEquals("Ada.png", page.getItems().get(0).getFacts().get(0).getValue());
    try (CdnResponse response = mock.client().cdn().serve(CdnRequestParams.builder().setAssetId("asset-1").setLens("card").build())) {
      assertEquals(200, response.getStatus());
      assertEquals("image/webp", response.getHeader("Content-Type"));
      assertEquals("3", response.getHeader("content-length"));
      assertArrayEquals(new byte[] {1, 2, 3}, response.readAllBytes(10));
    }
    assertEquals("/assets/project-1/asset-1/rendered/@card", mock.requests().get(1).path());
  }

  @Test void processingFeaturesAreSentAndFeatureResultsAreTyped() {
    Map<String, Object> box = Map.of("left", 0.1, "top", 0.2, "width", 0.3, "height", 0.4);
    Map<String, Object> report = Map.of("features", Map.of(
        "personDetection", Map.of("status", "evaluated", "people", List.of(Map.of("box", box, "confidence", 0.9))),
        "faceDetection", Map.of("status", "not-evaluated", "reason", "unavailable")));
    MockCalmLensServerClient mock = new MockCalmLensServerClient()
        .enqueue(200, withReport(asset("asset-1", "completed", "allowed"), report))
        .enqueue(200, withReport(asset("asset-2", "completed", "allowed"), Map.of("features", Map.of(
            "faceDetection", Map.of("status", "evaluated", "faces",
                List.of(Map.of("box", box, "confidence", 0.99, "ageRange", Map.of("low", 21, "high", 30))))))));
    ProcessingOptionsParams options = ProcessingOptionsParams.builder().setRetainContent(false)
        .setFeatures(ProcessingFeaturesParams.builder()
            .setOcr(FeatureOptionsParams.builder().setEnabled(true).build())
            .setPersonDetection(FeatureOptionsParams.of(true))
            .setFaceDetection(FaceDetectionOptionsParams.builder().setEnabled(true).setAgeEstimation(true).build())
            .build())
        .build();
    Asset asset = mock.client().assets().classify(AssetCreateParams.builder().setName("photo.png")
        .setContent(Content.bytes(new byte[] {1}, "image/png")).setProcessingOptions(options).build());
    assertEquals(
        JsonParser.parseString("{\"retainContent\":false,\"features\":{\"ocr\":{\"enabled\":true},"
            + "\"personDetection\":{\"enabled\":true},\"faceDetection\":{\"enabled\":true,\"ageEstimation\":true}}}"),
        Fixtures.formOptions(mock.requests().get(0)).get("processingOptions"));

    PersonDetectionResult people = asset.getClassification().getPersonDetection().orElseThrow();
    assertSame(EvaluationStatus.EVALUATED, people.getStatus());
    assertEquals(List.of(Json.GSON.fromJson("{\"box\":{\"left\":0.1,\"top\":0.2,\"width\":0.3,\"height\":0.4},\"confidence\":0.9}", DetectedPerson.class)),
        people.getPeople().orElseThrow());
    FaceDetectionResult skipped = asset.getClassification().getFaceDetection().orElseThrow();
    assertSame(EvaluationStatus.NOT_EVALUATED, skipped.getStatus());
    assertEquals(Optional.of(FeatureNotEvaluatedReason.UNAVAILABLE), skipped.getReason());
    assertEquals(Optional.empty(), skipped.getFaces());

    Asset faces = mock.client().assets().retrieve("asset-2");
    assertEquals(Optional.empty(), faces.getClassification().getPersonDetection());
    assertEquals(List.of(Json.GSON.fromJson("{\"box\":{\"left\":0.1,\"top\":0.2,\"width\":0.3,\"height\":0.4},\"confidence\":0.99,"
            + "\"ageRange\":{\"low\":21,\"high\":30}}", DetectedFace.class)),
        faces.getClassification().getFaceDetection().orElseThrow().getFaces().orElseThrow());
  }

  @Test void removeContentThenDeleteAsset() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient()
        .enqueue(200, removedContent(asset("asset 1", "completed", "allowed")))
        .enqueue(200, trashed(removedContent(asset("asset 1", "completed", "allowed"))));
    Asset removed = mock.client().assets().removeContent("asset 1");
    assertSame(AssetContentStatus.REMOVED, removed.getContent().getStatus());
    assertEquals(Optional.of(ContentRemovalReason.REQUESTED), removed.getContent().getRemovalReason());
    assertEquals(Optional.of(java.time.Instant.ofEpochMilli(1700000000000L)), removed.getContent().getUpdatedAt());
    Asset deleted = mock.client().assets().delete("asset 1").getAsset().orElseThrow();
    assertEquals("asset 1", deleted.getId());
    assertEquals(Optional.of(java.time.Instant.ofEpochMilli(1700000001000L)), deleted.getTrashedAt());
    var sent = mock.requests();
    assertEquals("DELETE", sent.get(0).method());
    assertEquals("/assets/asset 1/content", sent.get(0).path());
    assertNull(sent.get(0).body());
    assertEquals("DELETE", sent.get(1).method());
    assertEquals("/assets/asset 1", sent.get(1).path());
  }

  @Test void configurationFailuresAndRequestInspection() {
    var mock = new MockCalmLensServerClient(builder("ignored-key", "project-9")
        .baseUrl("http://localhost:6110/v1").cdnBaseUrl("http://localhost:6130/v1").timeout(Duration.ofSeconds(5)).maxRetries(0));
    assertEquals(ErrorCodes.SDK_INVALID_CONFIG, assertThrows(CalmLensException.class,
        () -> new MockCalmLensServerClient(builder("key", "project").timeout(Duration.ZERO))).getCode());
    assertEquals("http://localhost:6130/v1/assets/project-9/one/rendered", mock.client().cdn().getAssetUrl(CdnRequestParams.builder().setAssetId("one").build()));

    var refused = new java.net.ConnectException("Connection refused");
    mock.enqueueFailure(refused).enqueueTimeout();
    assertSame(refused, assertThrows(ConnectionException.class, () -> mock.client().text().classify("hello")).getCause());
    assertInstanceOf(TimeoutException.class, assertThrows(CalmLensException.class, () -> mock.client().text().classify("hello")));

    mock.enqueueEvents("c1", false);
    assertEquals("c1", mock.client().events().list(EventListParams.builder().setCursor("c0").setPageSize(10).build()).getNextCursor());
    var classify = mock.requests().get(0);
    assertEquals("POST", classify.method());
    assertEquals("/projects/project-9/assets", classify.path());
    // Text goes as a JSON body, its fields never in the query.
    assertNull(classify.header("x-calmlens-upload"));
    assertEquals("application/json", classify.header("content-type"));
    assertEquals(Map.of("wait", "true"), classify.query());
    String sent = classify.bodyText();
    assertEquals(JsonParser.parseString("{\"name\":\"text\",\"content\":{\"plainText\":\"hello\",\"type\":\"text/plain\"}}"), JsonParser.parseString(sent));
    assertEquals("ignored-key", classify.header("x-api-key"));
    assertFalse(classify.toString().contains("ignored-key"));
    var events = mock.requests().get(2);
    assertEquals("/projects/project-9/events", events.path());
    assertEquals(Map.of("cursor", "c0", "pageSize", "10"), events.query());
    assertNull(events.bodyText());
    byte[] captured = classify.body();
    captured[0] = 0;
    assertEquals(sent, new String(mock.requests().get(0).body(), StandardCharsets.UTF_8));
  }

  private static JsonObject withReport(JsonObject asset, Map<String, Object> report) {
    JsonObject classification = asset.getAsJsonObject("classification");
    classification.getAsJsonObject("moderation").addProperty("decision", "allowed");
    @SuppressWarnings("unchecked") Map<String, Object> features = (Map<String, Object>) report.get("features");
    if (features != null) features.forEach((name, result) -> classification.add(name, Json.GSON.toJsonTree(result)));
    return asset;
  }

  /** What {@code assets.delete} answers for an asset it moved into the trash. */
  private static JsonObject trashed(JsonObject asset) {
    asset.addProperty("trashedAt", 1700000001000L);
    JsonObject result = new JsonObject();
    result.add("asset", asset);
    return result;
  }

  private static JsonObject removedContent(JsonObject asset) {
    JsonObject content = asset.getAsJsonObject("content");
    content.addProperty("status", "removed");
    content.addProperty("removalReason", "requested");
    content.addProperty("updatedAt", 1700000000000L);
    return asset;
  }
}
