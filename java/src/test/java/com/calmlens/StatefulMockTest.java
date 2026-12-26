package com.calmlens;

import static org.junit.jupiter.api.Assertions.*;

import com.calmlens.exception.*;
import com.calmlens.internal.UploadForm;
import com.calmlens.models.*;
import com.calmlens.params.*;
import com.calmlens.testing.MockCalmLensServerClient;
import com.calmlens.testing.MockCalmLensServerClient.Options;
import com.calmlens.testing.MockCalmLensServerClient.Outcome;
import com.calmlens.testing.MockDecision;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;

class StatefulMockTest {
  @Test void filteredVersions() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    var assets = mock.client().assets();
    Asset first = assets.classify(kept("one.png").setExternalId("post").build());
    Asset next = assets.createVersion(kept("two.png").setExternalId("post").build());
    assertNotEquals(first.getId(), next.getId());
    assertTrue(next.isProcessing());
    assertEquals(Optional.of(AssetModerationDecision.ALLOWED), first.getDecision());
    var page = assets.list(AssetListParams.builder()
        .setFilter(AssetFilter.decision.eq(AssetModerationDecision.ALLOWED)).build());
    assertEquals(List.of(first.getId()), page.getItems().stream().map(Asset::getId).toList());
    assertThrows(TimeoutException.class, () -> assets.waitForDelivery(
        first.getId(), CalmLensServerClient.DeliveryResource.HLS, java.time.Duration.ZERO, null));
  }

  private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 1, 2, 3};

  /** Sequential IDs and a clock that moves one second per reading. */
  private static Options deterministic() {
    AtomicInteger ids = new AtomicInteger();
    AtomicLong clock = new AtomicLong(1_700_000_000_000L);
    return new Options().createId(prefix -> prefix + "_" + String.format("%020d", ids.incrementAndGet())).now(() -> clock.addAndGet(1000));
  }

  private static CalmLensServerClient.Builder builder() { return CalmLensServerClient.builder().apiKey("mock-key").projectId("project-1"); }

  private static AssetCreateParams.Builder kept(String name) {
    return AssetCreateParams.builder().setName(name).setContent(Content.bytes(PNG, "image/png"))
        .setProcessingOptions(ProcessingOptionsParams.builder().setRetainContent(true).build());
  }

  private static Optional<AssetModerationDecision> decision(Asset asset) { return asset.getClassification().getModeration().getDecision(); }

  /** An uploader configured for this project. */
  private static UploaderParams.Builder uploader(String key, String name) {
    return UploaderParams.builder().setKey(key).setName(name);
  }

  /**
   * The mock's in-memory API, answering requests no SDK method sends. It is package-private in
   * {@code com.calmlens.testing}, so it is reached reflectively.
   */
  private static final class MockApi {
    static final String MOCK_THUMBHASH;
    private static final java.lang.reflect.Constructor<?> CREATE;
    private static final java.lang.reflect.Method ANSWER;

    static {
      try {
        Class<?> type = Class.forName("com.calmlens.testing.MockApi");
        java.lang.reflect.Field thumbhash = type.getDeclaredField("MOCK_THUMBHASH");
        thumbhash.setAccessible(true);
        MOCK_THUMBHASH = (String) thumbhash.get(null);
        CREATE = type.getDeclaredConstructor(String.class, String.class, String.class, Options.class, String.class);
        CREATE.setAccessible(true);
        ANSWER = type.getDeclaredMethod("answer", MockCalmLensServerClient.Request.class);
        ANSWER.setAccessible(true);
      } catch (ReflectiveOperationException e) {
        throw new ExceptionInInitializerError(e);
      }
    }

    private final Object api;

    MockApi(String projectId, String apiBase, String cdnBase, Options options) throws Exception {
      api = CREATE.newInstance(projectId, apiBase, cdnBase, options, "mock-key");
    }

    Transport.Response answer(MockCalmLensServerClient.Request request) throws Exception {
      try {
        return (Transport.Response) ANSWER.invoke(api, request);
      } catch (java.lang.reflect.InvocationTargetException e) {
        if (e.getCause() instanceof Exception cause) throw cause;
        throw e;
      }
    }
  }

  @Test void uploadsSendTheirTagsAndTheAssetKeepsThem() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset uploaded = mock.client().assets().classify(kept("photo.png").setTags(List.of("catalogue", "backpacks")).build());
    assertEquals(List.of("catalogue", "backpacks"), uploaded.getTags());
    // A file upload carries its tags in the form's options part, like metadata.
    assertEquals(JsonParser.parseString("[\"catalogue\",\"backpacks\"]"), Fixtures.formOptions(mock.requests().get(0)).get("tags"));
    Asset text = mock.client().text().classify(TextClassifyParams.builder().setText("hello").setTags(List.of("comments")).build());
    assertEquals(List.of("comments"), text.getTags());
    Asset linked = mock.client().assets().create(AssetCreateParams.builder().setName("site").setUrl("https://example.com").setTags(List.of("links")).build());
    assertEquals(List.of("links"), linked.getTags());
    JsonObject body = JsonParser.parseString(new String(mock.requests().get(2).body(), java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject();
    assertEquals(JsonParser.parseString("[\"links\"]"), body.get("tags"));
    assertEquals(List.of("catalogue", "backpacks"), mock.client().assets().retrieve(uploaded.getId()).getTags());
    // Like the API, the processing options an asset was uploaded with are not returned.
    mock.withStorage(storage -> assertFalse(storage.assets.get(uploaded.getId()).has("processingOptions")));
  }

  @Test void moderateGetsAMultipartUploadOnceItsFinalPartArrives() {
    List<MockCalmLensServerClient.ModerationInput> inputs = new java.util.ArrayList<>();
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic().moderate(input -> {
      inputs.add(input);
      return MockDecision.of("blocked");
    }));
    byte[] first = new byte[5 * 1024 * 1024];
    first[0] = 'a';
    Asset started = mock.client().assets().create(AssetCreateParams.builder().setName("notes.txt").setPart(Content.bytes(first, "text/plain").withPartNumber(1).withIsFinal(false)).build());
    assertEquals(List.of(), inputs);
    Asset finished = mock.client().assets().uploadPart(started.getId(), AssetUploadPartParams.builder()
        .setPart(Content.bytes("bc".getBytes(java.nio.charset.StandardCharsets.UTF_8), "text/plain").withPartNumber(2).withIsFinal(true)).build());
    assertEquals(Optional.of(AssetModerationDecision.BLOCKED), finished.getClassification().getModeration().getDecision());
    assertEquals(1, inputs.size());
    MockCalmLensServerClient.ModerationInput input = inputs.get(0);
    assertSame(MockCalmLensServerClient.Trigger.UPLOAD, input.trigger());
    assertTrue(input.queued());
    assertSame(AssetClassificationStatus.PROCESSING, input.asset().getClassification().getStatus());
    byte[] joined = java.util.Arrays.copyOf(first, first.length + 2);
    joined[first.length] = 'b';
    joined[first.length + 1] = 'c';
    assertEquals(new String(joined, java.nio.charset.StandardCharsets.UTF_8), input.content().text());
  }

  /** The events after {@code cursor}, oldest first. */
  private static List<Event> eventsAfter(MockCalmLensServerClient mock, String cursor) {
    return mock.client().events().list(EventListParams.builder().setCursor(cursor).setPageSize(100).build()).getItems();
  }

  /** An event's fact values by key. */
  private static java.util.Map<String, Object> facts(Event event) {
    java.util.Map<String, Object> values = new java.util.HashMap<>();
    event.getFacts().forEach(fact -> values.put(fact.getKey(), fact.getValue()));
    return values;
  }

  /** {@code since} starts the feed at a time instead of a cursor, and the two can't be combined. */
  @Test void theEventsFeedStartsAtATime() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    mock.client().assets().create(kept("first.png").build());
    Asset second = mock.client().assets().create(kept("second.png").build());
    List<Event> all = mock.client().events().list(EventListParams.builder().setSince(java.time.Instant.EPOCH).setPageSize(100).build()).getItems();
    Event secondUpload = all.stream().filter(event -> event.getResource().map(resource -> second.getId().equals(resource.getId())).orElse(false))
        .findFirst().orElseThrow();
    java.time.Instant since = secondUpload.getCreatedAt();
    List<Event> later = mock.client().events().list(EventListParams.builder().setSince(since).setPageSize(100).build()).getItems();
    assertEquals(all.stream().filter(event -> !event.getCreatedAt().isBefore(since)).map(Event::getId).toList(), later.stream().map(Event::getId).toList());
    assertTrue(later.size() < all.size());
    BadRequestException both = assertThrows(BadRequestException.class, () -> mock.client().events().list(EventListParams.builder()
        .setSince(since).setCursor(mock.client().events().list().getNextCursor()).build()));
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST, both.getCode());
  }

  @Test void reportsAndDecisionsAreRecordedInTheAssetsHistory() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().create(kept("photo.png").build());
    mock.completeProcessing(asset.getId(), MockDecision.of("allowed"));
    String start = mock.client().events().list().getNextCursor();
    AssetReviewRequest first = mock.client().assets().requestReview(asset.getId(),
        AssetRequestReviewParams.builder().setNote("rude").setReporterId("member-881").build());
    // A second report joins the waiting review, and the answer carries its own note.
    AssetReviewRequest second = mock.client().assets().requestReview(asset.getId(), AssetRequestReviewParams.builder().setNote("again").build());
    assertEquals(first.getId(), second.getId());
    assertEquals("again", second.getNote().orElseThrow());
    Asset decided = mock.client().assets().decide(asset.getId(), AssetDecideParams.builder().setDecision(AssetModerationDecision.BLOCKED)
        .setNote("slur").setCategories(List.of(ModerationCategory.HATE)).build());

    List<AssetHistoryEntry> history = decided.getClassification().getModeration().getHistory();
    assertEquals(List.of(AssetHistoryEntryType.MODERATED, AssetHistoryEntryType.REPORTED, AssetHistoryEntryType.REVIEW_REQUESTED,
        AssetHistoryEntryType.REPORTED, AssetHistoryEntryType.DECIDED), history.stream().map(AssetHistoryEntry::getType).toList());
    assertSame(AssetModerationDecision.ALLOWED, history.get(0).getDecision().orElseThrow());
    assertSame(ActorType.AUTOMATED, history.get(0).getActor().getType());
    assertEquals("member-881", history.get(1).getReporterId().orElseThrow());
    assertSame(AssetHistoryReason.REPORTED, history.get(2).getReason().orElseThrow());
    assertTrue(history.get(3).getReporterId().isEmpty());
    AssetHistoryEntry decision = history.get(4);
    assertEquals(List.of(ModerationCategory.HATE), decision.getCategories().orElseThrow());
    assertSame(AssetModerationDecision.ALLOWED, decision.getPreviousDecision().orElseThrow());
    assertEquals(first.getId(), decision.getReviewId().orElseThrow());
    assertTrue(decision.getApplied().orElseThrow());
    assertSame(ActorType.API_KEY, decision.getActor().getType());
    assertEquals(MockCalmLensServerClient.MOCK_API_KEY_ID, decision.getActor().getId().orElseThrow());
    assertTrue(decided.getClassification().getModeration().getPendingReview().isEmpty());

    List<Event> events = eventsAfter(mock, start);
    assertEquals(List.of(EventType.ASSET_REPORTED, EventType.ASSET_REVIEW_REQUESTED, EventType.ASSET_REPORTED, EventType.ASSET_BLOCKED,
        EventType.ASSET_REVIEW_COMPLETED), events.stream().map(Event::getType).toList());
    assertEquals("member-881", facts(events.get(0)).get("reporter-id"));
    assertEquals(first.getId(), facts(events.get(2)).get("review-id"));
    assertEquals(List.of("hate"), facts(events.get(3)).get("reviewer-categories"));
    assertEquals(MockCalmLensServerClient.MOCK_API_KEY_REVIEWER_NAME, facts(events.get(3)).get("reviewer-name"));
    assertEquals(Boolean.TRUE, facts(events.get(4)).get("applied-to-asset"));
  }

  @Test void theQueuesDecisionIsAReviewersAndSettlesTheWaitingReview() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().create(kept("photo.png").build());
    mock.completeProcessing(asset.getId(), MockDecision.of("allowed"));
    String reviewId = mock.client().assets().requestReview(asset.getId()).getId();
    AssetModeration moderation = mock.decide(asset.getId(), Outcome.PURGED).getClassification().getModeration();
    List<AssetHistoryEntry> history = moderation.getHistory();
    AssetHistoryEntry decision = history.get(history.size() - 2), removal = history.get(history.size() - 1);
    assertSame(AssetHistoryEntryType.DECIDED, decision.getType());
    assertSame(ActorType.USER, decision.getActor().getType());
    assertTrue(decision.getActor().getId().isEmpty());
    assertEquals(reviewId, decision.getReviewId().orElseThrow());
    assertSame(AssetHistoryEntryType.CONTENT_REMOVED, removal.getType());
    assertSame(ActorType.USER, removal.getActor().getType());
    // The reviewer's decision is now the one in force; the automated one is kept.
    assertSame(ModerationDecider.REVIEWER, moderation.getDecidedBy().orElseThrow());
    AssetReviewDecision review = moderation.getReview().orElseThrow();
    assertSame(AssetModerationDecision.PURGED, review.getDecision());
    assertSame(ActorType.USER, review.getActor().getType());
    assertEquals(reviewId, review.getReviewId().orElseThrow());
    assertSame(AssetModerationDecision.ALLOWED, moderation.getAutomated().orElseThrow().getDecision());
  }

  @Test void confirmingTheDecisionAReviewWaitsOnIsRecordedWithoutChangingIt() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().create(kept("photo.png").build());
    mock.completeProcessing(asset.getId(), MockDecision.of("allowed"));
    mock.client().assets().requestReview(asset.getId());
    String start = mock.client().events().list().getNextCursor();
    Asset confirmed = mock.client().assets().decide(asset.getId(), AssetDecideParams.builder().setDecision(AssetModerationDecision.ALLOWED)
        .setNote("fine").setCategories(List.of(ModerationCategory.HATE)).build());
    AssetHistoryEntry decision = confirmed.getClassification().getModeration().getHistory().get(3);
    assertSame(AssetHistoryEntryType.DECIDED, decision.getType());
    assertFalse(decision.getApplied().orElseThrow());
    // Allowing keeps no categories.
    assertEquals(List.of(), decision.getCategories().orElseThrow());
    assertSame(AssetModerationDecision.ALLOWED, decision(confirmed).orElseThrow());
    // A decision that changed nothing leaves the automated one in force.
    assertSame(ModerationDecider.AUTOMATED, confirmed.getClassification().getModeration().getDecidedBy().orElseThrow());
    assertTrue(confirmed.getClassification().getModeration().getReview().isEmpty());
    List<Event> events = eventsAfter(mock, start);
    assertEquals(List.of(EventType.ASSET_REVIEW_COMPLETED), events.stream().map(Event::getType).toList());
    assertEquals(Boolean.FALSE, facts(events.get(0)).get("applied-to-asset"));
  }

  @Test void removingContentIsRecordedInTheAssetsHistory() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().create(kept("photo.png").build());
    mock.completeProcessing(asset.getId(), MockDecision.of("allowed"));
    Asset removed = mock.client().assets().removeContent(asset.getId());
    AssetHistoryEntry entry = removed.getClassification().getModeration().getHistory().get(1);
    assertSame(AssetHistoryEntryType.CONTENT_REMOVED, entry.getType());
    assertSame(AssetHistoryReason.REQUESTED, entry.getReason().orElseThrow());
  }

  @Test void everyAssetTheMockReturnsHasTheSequenceOfItsLatestEvent() {
    List<Long> moderated = new java.util.ArrayList<>();
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic().moderate(input -> {
      moderated.add(input.asset().getSequence());
      return MockDecision.of("pending");
    }));
    String start = mock.client().events().list().getNextCursor();
    // asset.uploaded only: processing hasn't settled.
    Asset uploaded = mock.client().assets().create(kept("photo.png").build());
    assertEquals(1, uploaded.getSequence());
    // moderate sees the asset before its asset.uploaded event.
    assertEquals(List.of(0L), moderated);
    // asset.classified and asset.allowed follow.
    Asset processed = mock.completeProcessing(uploaded.getId(), MockDecision.of("allowed"));
    assertEquals(3L, eventsAfter(mock, start).get(2).getResource().orElseThrow().getSequence());
    assertEquals(3, processed.getSequence());
    Asset decided = mock.decide(uploaded.getId(), Outcome.BLOCKED);
    Event decision = eventsAfter(mock, start).get(3);
    assertSame(EventType.ASSET_BLOCKED, decision.getType());
    assertEquals(EventResourceKind.ASSET, decision.getResource().orElseThrow().getKind());
    assertEquals(uploaded.getId(), decision.getResource().orElseThrow().getId());
    assertEquals(4L, decision.getResource().orElseThrow().getSequence());
    assertEquals(4, decided.getSequence());
    assertEquals(4, mock.client().assets().retrieve(uploaded.getId()).getSequence());
    assertEquals(List.of(4L), mock.client().assets().list().getItems().stream().map(Asset::getSequence).toList());
    // The mock keeps the sequence itself: stored assets never hold it.
    mock.withStorage(storage -> assertFalse(storage.assets.get(uploaded.getId()).has("sequence")));

    // An enqueued event carries no asset state, but takes the asset's next number.
    Event queued = mock.enqueueEvent("asset.review-requested", uploaded.getId());
    assertEquals(5L, queued.getResource().orElseThrow().getSequence());
    assertFalse(queued.getRawJsonObject().has("asset"));
    mock.clearRequests();
    Asset retrieved = mock.client().events().retrieveAsset(queued).orElseThrow();
    assertEquals(uploaded.getId(), retrieved.getId());
    assertEquals(5, retrieved.getSequence());
    assertEquals(List.of("/assets/" + uploaded.getId()), mock.requests().stream().map(MockCalmLensServerClient.Request::path).toList());
    // A webhook delivery of the same event reaches the same asset.
    assertEquals(uploaded.getId(), mock.client().events().retrieveAsset(CalmLensServerClient.toWebhookEventPayload(queued)).orElseThrow().getId());
  }

  @Test void retrieveAssetIsEmptyForAnEventNotAboutAnAssetAndSendsNothing() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Event event = mock.enqueueEvent("usage.uploads-paused", null);
    assertTrue(event.getRawJsonObject().get("resource").isJsonNull());
    // An event about another kind of resource, such as a membership, has no asset either.
    JsonObject json = event.getRawJsonObject().deepCopy();
    json.add("resource", JsonParser.parseString("{\"kind\":\"member\",\"id\":\"mem_1\",\"sequence\":2}"));
    Event member = com.calmlens.internal.Json.GSON.fromJson(json, Event.class);
    mock.clearRequests();
    assertEquals(Optional.empty(), mock.client().events().retrieveAsset(event));
    assertEquals(Optional.empty(), mock.client().events().retrieveAsset(CalmLensServerClient.toWebhookEventPayload(event)));
    assertEquals(Optional.empty(), mock.client().events().retrieveAsset(member));
    assertEquals(Optional.empty(), mock.client().events().retrieveAsset(CalmLensServerClient.toWebhookEventPayload(member)));
    assertEquals(List.of(), mock.requests());
  }

  @Test void aDuplicateExternalIdNamesTheAssetHoldingIt() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset holder = mock.client().assets().create(kept("a.png").setExternalId("post-1").build());
    ConflictException created = assertThrows(ConflictException.class, () -> mock.client().assets().create(kept("b.png").setExternalId("post-1").build()));
    assertEquals(ErrorCodes.ASSET_DUPLICATE_EXTERNAL_ID, created.getCode());
    assertEquals(java.util.Map.of("assetId", holder.getId()), created.getDetails());
    Asset other = mock.client().assets().create(kept("c.png").build());
    ConflictException updated = assertThrows(ConflictException.class,
        () -> mock.client().assets().update(other.getId(), AssetUpdateParams.builder().setExternalId("post-1").build()));
    assertEquals(ErrorCodes.ASSET_DUPLICATE_EXTERNAL_ID, updated.getCode());
    assertEquals(java.util.Map.of("assetId", holder.getId()), updated.getDetails());
  }

  @Test void textClassifyStoresAPlaintextDocument() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    assertSame(AssetType.PLAINTEXT_DOCUMENT, mock.client().text().classify("hello").getType());
  }

  /** The shared purge scenario covers the statuses and the CDN refusal; this is the stored bytes being dropped. */
  @Test void purgingDropsTheStoredBytes() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().create(kept("photo.png").build());
    mock.withStorage(storage -> assertTrue(storage.content.containsKey(asset.getId())));
    mock.decide(asset.getId(), Outcome.PURGED);
    mock.withStorage(storage -> assertFalse(storage.content.containsKey(asset.getId())));
  }

  @Test void everyWriteHonoursAnIdempotencyKeyAsTheApiDoes() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(builder().maxRetries(0), deterministic());
    RequestOptions create = RequestOptions.builder().setIdempotencyKey("folder-1").build();
    Folder first = mock.client().folders().create(FolderCreateParams.builder().setName("Uploads").build(), create);
    Folder again = mock.client().folders().create(FolderCreateParams.builder().setName("Uploads").build(), create);
    // The repeat replays the first response: no second folder.
    assertEquals(first.getId(), again.getId());
    assertEquals(Optional.of("true"), again.getLastResponse().orElseThrow().getHeader("Idempotent-Replayed"));
    assertEquals(1, mock.client().folders().list().getItems().size());
    // The same key on a different request is refused.
    CalmLensException reused = assertThrows(CalmLensException.class,
        () -> mock.client().folders().create(FolderCreateParams.builder().setName("Other").build(), create));
    assertEquals(ErrorCodes.IDEMPOTENCY_KEY_REUSED, reused.getCode());
    // A repeated keyed delete replays its success instead of failing as not found.
    RequestOptions delete = RequestOptions.builder().setIdempotencyKey("delete-1").build();
    mock.client().folders().delete(first.getId(), delete);
    mock.client().folders().delete(first.getId(), delete);
    assertEquals(ErrorCodes.FOLDER_NOT_FOUND, assertThrows(CalmLensException.class, () -> mock.client().folders().delete(first.getId())).getCode());
  }

  @Test void listPagesWithinAFolderAndErrorsCarryMockRequestIds() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(builder().maxRetries(0), deterministic());
    Folder folder = mock.client().folders().create(FolderCreateParams.builder().setName("Uploads").build());
    for (int i = 1; i <= 3; i++) mock.client().assets().create(AssetCreateParams.builder().setName("cat-" + i + ".png")
        .setContent(Content.bytes(PNG, "image/png")).setFolderId(folder.getId()).build());
    mock.client().assets().create("dog.png", PNG, "image/png");

    AssetListParams.Builder inFolder = AssetListParams.builder().setFilter("folderId==" + folder.getId()).setPageSize(2).setSort("createdAt");
    AssetPage first = mock.client().assets().list(inFolder.build());
    assertEquals(List.of("cat-1.png", "cat-2.png"), first.getItems().stream().map(Asset::getName).toList());
    assertTrue(first.getHasMore());
    AssetPage second = mock.client().assets().list(inFolder.setCursor(first.getNextCursor().orElseThrow()).build());
    assertEquals(List.of("cat-3.png"), second.getItems().stream().map(Asset::getName).toList());
    assertFalse(second.getHasMore());

    ApiException missing = assertThrows(ApiException.class, () -> mock.client().assets().retrieve("nope"));
    String requestId = missing.getRequestId().orElseThrow();
    assertTrue(requestId.startsWith("req_mock_"), requestId);
  }

  /** {@code hash} with its first {@code bits} bits (a multiple of 4) inverted. */
  private static String flip(String hash, int bits) {
    StringBuilder out = new StringBuilder(hash);
    for (int i = 0; i < bits / 4; i++) out.setCharAt(i, Character.forDigit(15 - Character.digit(hash.charAt(i), 16), 16));
    return out.toString();
  }

  private static List<List<Object>> hashMatches(Asset asset) {
    return asset.getClassification().getModeration().getRaw().orElseThrow().getHashMatches().stream()
        .map(match -> List.<Object>of(match.getDistance(), match.getAction())).toList();
  }

  @Test void aDeclaredPerceptualHashMakesACopyANearMatchOfAListedImage() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    byte[] resized = "resized".getBytes(java.nio.charset.StandardCharsets.UTF_8);
    AssetCreateParams copy = AssetCreateParams.builder().setName("resized.png").setContent(Content.bytes(resized, "image/png"))
        .setProcessingOptions(ProcessingOptionsParams.builder().setRetainContent(true).build()).build();
    Asset original = mock.client().assets().classify(kept("original.png").build());
    String listed = original.getContent().getPerceptualHash().orElseThrow();
    HashList list = mock.client().hashLists().create(HashListCreateParams.builder().setName("Removed images").setAction(HashListAction.BLOCK).build());
    HashListEntry entry = mock.client().hashLists().addEntry(list.getId(), HashListAddEntryParams.builder().setAssetId(original.getId()).build());

    mock.setPerceptualHash(resized, flip(listed, 12));
    Asset near = mock.client().assets().classify(copy);
    assertEquals(Optional.of(flip(listed, 12)), near.getContent().getPerceptualHash());
    assertEquals(Optional.of(AssetModerationDecision.BLOCKED), decision(near));
    AssetAutomatedModeration automated = near.getClassification().getModeration().getAutomated().orElseThrow();
    assertEquals(Optional.of(ModerationSource.HASH_LIST), automated.getSource());
    assertSame(AssetModerationDecision.BLOCKED, automated.getDecision());
    HashMatch match = near.getClassification().getModeration().getRaw().orElseThrow().getHashMatches().get(0);
    assertEquals(List.of(list.getId(), entry.getId()), List.of(match.getHashListId(), match.getHashListEntryId()));
    assertEquals(List.of(List.of(12, HashListAction.BLOCK)), hashMatches(near));

    // A block list only flags a looser match, and ignores one more than 31 bits away.
    mock.setPerceptualHash(resized, flip(listed, 20));
    Asset loose = mock.client().assets().classify(copy);
    assertEquals(Optional.of(AssetModerationDecision.ALLOWED), decision(loose));
    assertEquals(List.of(List.of(20, HashListAction.FLAG)), hashMatches(loose));
    mock.setPerceptualHash(resized, flip(listed, 32));
    assertEquals(List.of(), hashMatches(mock.client().assets().classify(copy)));

    // A hash below quality 50 matches nothing.
    mock.setPerceptualHash(resized, listed, 40);
    Asset low = mock.client().assets().classify(copy);
    assertEquals(Optional.of(40), low.getContent().getPerceptualHashQuality());
    assertEquals(List.of(), hashMatches(low));
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(CalmLensException.class, () -> mock.setPerceptualHash(resized, "abc")).getCode());
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(CalmLensException.class, () -> mock.setPerceptualHash(resized, "0".repeat(64), 101)).getCode());
  }

  /** The shared scenario covers create, update, listing and deletion; this is adding from an asset and the cascade. */
  @Test void hashListEntriesComeFromAnAssetsHashAndGoWithTheirList() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    String hash = "ab".repeat(32);
    Asset hashed = mock.client().assets().classify(kept("hashed.png").build());
    // Only images are hashed.
    Asset unhashed = mock.client().text().classify("unhashed");
    mock.withStorage(storage -> {
      var content = storage.assets.get(hashed.getId()).getAsJsonObject("content");
      content.addProperty("perceptualHash", hash);
      content.addProperty("perceptualHashQuality", 80);
    });
    HashList list = mock.client().hashLists().create(HashListCreateParams.builder().setName("Removed").setAction(HashListAction.BLOCK).build());

    HashListEntry entry = mock.client().hashLists().addEntry(list.getId(), HashListAddEntryParams.builder().setAssetId(hashed.getId()).setLabel("Report 1").build());
    assertEquals(hash, entry.getHash());
    assertEquals(Optional.of(80), entry.getQuality());
    assertEquals(Optional.of(hashed.getId()), entry.getAssetId());
    assertEquals(entry.getId(), mock.client().hashLists().addEntry(list.getId(), HashListAddEntryParams.builder().setHash(hash.toUpperCase()).build()).getId());
    assertEquals(ErrorCodes.HASH_LIST_ASSET_NOT_HASHED, assertThrows(ApiException.class,
        () -> mock.client().hashLists().addEntry(list.getId(), HashListAddEntryParams.builder().setAssetId(unhashed.getId()).build())).getCode());

    HashListEntry second = mock.client().hashLists().addEntry(list.getId(), HashListAddEntryParams.builder().setHash("cd".repeat(32)).build());
    HashListEntryPage first = mock.client().hashLists().listEntries(list.getId(), HashListListEntriesParams.builder().setPageSize(1).build());
    assertEquals(List.of(second.getId()), first.getItems().stream().map(HashListEntry::getId).toList());
    assertTrue(first.getHasMore());
    HashListEntryPage next = mock.client().hashLists().listEntries(list.getId(),
        HashListListEntriesParams.builder().setPageSize(1).setCursor(first.getNextCursor().orElseThrow()).build());
    assertEquals(List.of(entry.getId()), next.getItems().stream().map(HashListEntry::getId).toList());
    assertFalse(next.getHasMore());

    mock.client().hashLists().removeEntry(list.getId(), second.getId());
    assertEquals(ErrorCodes.HASH_LIST_ENTRY_NOT_FOUND, assertThrows(ApiException.class,
        () -> mock.client().hashLists().removeEntry(list.getId(), second.getId())).getCode());
    mock.client().hashLists().delete(list.getId());
    assertEquals(ErrorCodes.HASH_LIST_NOT_FOUND, assertThrows(ApiException.class,
        () -> mock.client().hashLists().removeEntry(list.getId(), entry.getId())).getCode());
    assertEquals(List.of(), mock.client().hashLists().list().getItems());
  }

  /** A schema refusal: {@code validation/invalid-request} whose one issue names the field and its issue code. */
  private static void assertIssue(JsonObject refused, String path, String code) {
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST, refused.get("code").getAsString(), path);
    com.google.gson.JsonArray issues = refused.getAsJsonObject("details").getAsJsonArray("issues");
    assertEquals(1, issues.size(), path);
    assertEquals(path, issues.get(0).getAsJsonObject().get("path").getAsString());
    assertEquals(code, issues.get(0).getAsJsonObject().get("code").getAsString(), path);
  }

  /**
   * A request sent straight to the in-memory API, as a client other than this SDK's could send it.
   * With {@code upload}, it is an upload form: {@code json} (default {@code {"name":"x"}}) is its
   * options and {@code hello} its file, of the query's {@code contentType}.
   */
  private static JsonObject raw(MockApi api, String method, String path, java.util.Map<String, String> query, String upload, String json) throws Exception {
    java.util.Map<String, String> headers = new java.util.LinkedHashMap<>();
    byte[] body;
    if (upload == null) {
      headers.put("Content-Type", "application/json");
      body = (json == null ? "hello" : json).getBytes(java.nio.charset.StandardCharsets.UTF_8);
    } else {
      UploadForm.Built form = UploadForm.build(JsonParser.parseString(json == null ? "{\"name\":\"x\"}" : json).getAsJsonObject(),
          query.getOrDefault("contentType", "text/plain"), Transport.Body.ofBytes("hello".getBytes(java.nio.charset.StandardCharsets.UTF_8)));
      headers.put("Content-Type", form.contentType());
      headers.put("X-CalmLens-Upload", upload);
      try (java.io.InputStream in = form.body().open()) { body = in.readAllBytes(); }
    }
    return send(api, method, path, query, headers, body);
  }

  private static JsonObject send(MockApi api, String method, String path, java.util.Map<String, String> query, java.util.Map<String, String> headers, byte[] body) throws Exception {
    Transport.Response response = api.answer(new MockCalmLensServerClient.Request(method, "https://api.calmlens.com/v1" + path, path, query, headers, body, null));
    JsonObject reply = JsonParser.parseString(new String(response.body().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject();
    reply.addProperty("status", response.status());
    return reply;
  }

  private static int assetCount(MockApi api) throws Exception {
    return send(api, "GET", "/projects/project-1/assets", java.util.Map.of(), java.util.Map.of(), null).getAsJsonArray("items").size();
  }

  @Test void theMockTakesUploadFieldsOnlyFromTheBody() throws Exception {
    MockApi api = new MockApi("project-1", "https://api.calmlens.com/v1", "https://cdn.calmlens.com/v1", deterministic());
    String assets = "/projects/project-1/assets";
    // Asset fields in the query are refused, for an upload form and a JSON body alike, before anything is stored.
    JsonObject form = raw(api, "POST", assets, java.util.Map.of("contentType", "text/plain", "authorId", "user-1", "externalId", "e"), "content", null);
    assertEquals(400, form.get("status").getAsInt());
    assertEquals(ErrorCodes.UPLOAD_OPTIONS_IN_QUERY, form.get("code").getAsString());
    assertEquals(JsonParser.parseString("[\"authorId\",\"externalId\"]"), form.getAsJsonObject("details").get("fields"));
    JsonObject json = raw(api, "POST", assets, java.util.Map.of("wait", "false", "context", "{}"), null,
        "{\"name\":\"x\",\"content\":{\"plainText\":\"hi\",\"type\":\"text/plain\"}}");
    assertEquals(ErrorCodes.UPLOAD_OPTIONS_IN_QUERY, json.get("code").getAsString());
    assertEquals(JsonParser.parseString("[\"context\"]"), json.getAsJsonObject("details").get("fields"));
    assertEquals(0, assetCount(api));

    // A raw upload must be an upload form.
    java.util.Map<String, String> plain = java.util.Map.of("Content-Type", "text/plain", "X-CalmLens-Upload", "content");
    JsonObject bare = send(api, "POST", assets, java.util.Map.of("contentType", "text/plain"), plain, "hello".getBytes(java.nio.charset.StandardCharsets.UTF_8));
    assertEquals(415, bare.get("status").getAsInt());
    assertEquals(ErrorCodes.REQUEST_UNSUPPORTED_CONTENT_TYPE, bare.get("code").getAsString());
    // Options the API's strict schema doesn't know are refused, at the options' own (empty) path.
    JsonObject unknown = raw(api, "POST", assets, java.util.Map.of("contentType", "text/plain"), "content", "{\"name\":\"x\",\"wait\":true}");
    assertIssue(unknown, "", ErrorCodes.VALIDATION_UNKNOWN_FIELD);
    assertEquals("Unrecognized key: \"wait\"", unknown.get("message").getAsString());

    // The fields come from the options part and the file from the file part.
    JsonObject stored = raw(api, "POST", assets, java.util.Map.of("contentType", "text/plain"), "content", "{\"name\":\"note.txt\",\"authorId\":\"user-1\"}");
    assertEquals(200, stored.get("status").getAsInt());
    assertEquals("note.txt", stored.get("name").getAsString());
    assertEquals("user-1", stored.get("authorId").getAsString());
    assertEquals(5, stored.getAsJsonObject("content").get("sizeInBytes").getAsLong());
    // Plain text in a JSON body is stored as its UTF-8 bytes.
    JsonObject text = raw(api, "POST", assets, java.util.Map.of(), null,
        "{\"name\":\"t.txt\",\"externalId\":\"e\",\"content\":{\"plainText\":\"h\u00e9\",\"type\":\"text/plain\"}}");
    assertEquals("e", text.get("externalId").getAsString());
    assertEquals(3, text.getAsJsonObject("content").get("sizeInBytes").getAsLong());
  }

  @Test void theMockRefusesAnAssetUpdateFieldTheApiDoesNotTake() throws Exception {
    MockApi api = new MockApi("project-1", "https://api.calmlens.com/v1", "https://cdn.calmlens.com/v1", deterministic());
    JsonObject stored = raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null,
        "{\"name\":\"a.txt\",\"content\":{\"plainText\":\"hi\",\"type\":\"text/plain\"}}");
    String path = "/assets/" + stored.get("id").getAsString();
    // PATCH /assets/:assetId is strict: a field outside its schema refuses the whole update.
    JsonObject refused = raw(api, "PATCH", path, java.util.Map.of(), null, "{\"name\":\"b.txt\",\"folderId\":null}");
    assertEquals(400, refused.get("status").getAsInt());
    assertIssue(refused, "", ErrorCodes.VALIDATION_UNKNOWN_FIELD);
    assertTrue(refused.get("message").getAsString().contains("\"folderId\""), refused.toString());
    assertEquals("a.txt", send(api, "GET", path, java.util.Map.of(), java.util.Map.of(), null).get("name").getAsString());
    // The fields it takes still change.
    assertEquals("b.txt", raw(api, "PATCH", path, java.util.Map.of(), null, "{\"name\":\"b.txt\"}").get("name").getAsString());
  }

  @Test void anUploadFormRetriedUnderANewBoundaryReplaysAndOtherOptionsReuseTheKey() throws Exception {
    MockApi api = new MockApi("project-1", "https://api.calmlens.com/v1", "https://cdn.calmlens.com/v1", deterministic());
    String assets = "/projects/project-1/assets";
    java.util.function.Function<String, JsonObject> upload = options -> {
      UploadForm.Built form = UploadForm.build(JsonParser.parseString(options).getAsJsonObject(), "text/plain",
          Transport.Body.ofBytes("hello".getBytes(java.nio.charset.StandardCharsets.UTF_8)));
      try (java.io.InputStream in = form.body().open()) {
        return send(api, "POST", assets, java.util.Map.of("contentType", "text/plain"),
            java.util.Map.of("Content-Type", form.contentType(), "X-CalmLens-Upload", "content", "Idempotency-Key", "key-1"), in.readAllBytes());
      } catch (Exception e) { throw new IllegalStateException(e); }
    };
    JsonObject first = upload.apply("{\"name\":\"a.txt\"}");
    JsonObject again = upload.apply("{\"name\":\"a.txt\"}");
    assertEquals(first.get("id"), again.get("id"));
    assertEquals(1, assetCount(api));
    JsonObject other = upload.apply("{\"name\":\"b.txt\"}");
    assertEquals(ErrorCodes.IDEMPOTENCY_KEY_REUSED, other.get("code").getAsString());
  }

  @Test void theMockRefusesUploadTypesAndMetadataTheApiRefuses() throws Exception {
    MockApi api = new MockApi("project-1", "https://api.calmlens.com/v1", "https://cdn.calmlens.com/v1", deterministic());
    for (String type : List.of("application/zip", "application/octet-stream", "font/woff2")) {
      JsonObject refused = raw(api, "POST", "/projects/project-1/assets", java.util.Map.of("contentType", type), "content", null);
      assertEquals(415, refused.get("status").getAsInt(), type);
      assertEquals(ErrorCodes.UPLOAD_UNSUPPORTED_TYPE, refused.get("code").getAsString(), type);
      assertEquals(type, refused.getAsJsonObject("details").get("mimeType").getAsString(), type);
      assertEquals("calmlens", refused.getAsJsonObject("details").get("source").getAsString(), type);
    }
    assertEquals(200, raw(api, "POST", "/projects/project-1/assets", java.util.Map.of("contentType", "TEXT/Markdown"), "content", null)
        .get("status").getAsInt());
    // A URL upload has no content type to check.
    assertEquals(200, raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null, "{\"name\":\"x\",\"url\":\"https://example.com/\"}")
        .get("status").getAsInt());

    // Legacy [{id, value}] array metadata is accepted and normalized to a map on create, multipart upload, update, and batch.
    JsonObject listMeta = raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null,
        "{\"name\":\"x\",\"url\":\"https://example.com/\",\"metadata\":[{\"id\":\"a\",\"value\":1},{\"id\":\"b\",\"value\":null}]}");
    assertEquals(200, listMeta.get("status").getAsInt());
    assertEquals(1, listMeta.getAsJsonObject("metadata").get("a").getAsInt());
    assertFalse(listMeta.getAsJsonObject("metadata").has("b"));

    JsonObject formMeta = raw(api, "POST", "/projects/project-1/assets", java.util.Map.of("contentType", "text/plain"), "content",
        "{\"name\":\"x\",\"metadata\":[{\"id\":\"fromForm\",\"value\":\"yes\"}]}");
    assertEquals(200, formMeta.get("status").getAsInt());
    assertEquals("yes", formMeta.getAsJsonObject("metadata").get("fromForm").getAsString());

    String assetId = listMeta.get("id").getAsString();
    JsonObject arrayUpdate = raw(api, "PATCH", "/assets/" + assetId, java.util.Map.of(), null,
        "{\"metadata\":[{\"id\":\"a\",\"value\":2},{\"id\":\"c\",\"value\":\"ok\"}]}");
    assertEquals(200, arrayUpdate.get("status").getAsInt());
    assertEquals(2, arrayUpdate.getAsJsonObject("metadata").get("a").getAsInt());
    assertEquals("ok", arrayUpdate.getAsJsonObject("metadata").get("c").getAsString());

    JsonObject arrayBatch = raw(api, "POST", "/projects/project-1/assets/batch", java.util.Map.of(), null,
        "{\"assetIds\":[\"" + assetId + "\"],\"operation\":\"update-metadata\",\"metadata\":[{\"id\":\"a\",\"value\":null},{\"id\":\"d\",\"value\":true}]}");
    assertEquals(202, arrayBatch.get("status").getAsInt());
    JsonObject afterBatch = send(api, "GET", "/assets/" + assetId, java.util.Map.of(), java.util.Map.of(), null);
    assertFalse(afterBatch.getAsJsonObject("metadata").has("a"));
    assertEquals("ok", afterBatch.getAsJsonObject("metadata").get("c").getAsString());
    assertEquals(true, afterBatch.getAsJsonObject("metadata").get("d").getAsBoolean());

    // Declared field types are checked after normalizing legacy array metadata.
    raw(api, "POST", "/projects/project-1/metadata-fields", java.util.Map.of(), null,
        "{\"id\":\"score\",\"title\":\"Score\",\"type\":\"number\"}");
    assertIssue(raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null,
        "{\"name\":\"x\",\"url\":\"https://example.com/\",\"metadata\":[{\"id\":\"score\",\"value\":\"nope\"}]}"), "metadata.score", "validation/invalid-type");

    // Invalid legacy array items, non-object/non-array values, and batch null/empty metadata fail with the API's codes and paths.
    assertIssue(raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null,
        "{\"name\":\"x\",\"url\":\"https://example.com/\",\"metadata\":[\"bad\"]}"), "metadata.0", "validation/invalid-type");
    assertIssue(raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null,
        "{\"name\":\"x\",\"url\":\"https://example.com/\",\"metadata\":[{\"id\":7,\"value\":1}]}"), "metadata.0.id", "validation/invalid-type");
    assertIssue(raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null,
        "{\"name\":\"x\",\"url\":\"https://example.com/\",\"metadata\":[{\"value\":1}]}"), "metadata.0.id", "validation/invalid-type");
    assertIssue(raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null,
        "{\"name\":\"x\",\"url\":\"https://example.com/\",\"metadata\":[{\"id\":\"\",\"value\":1}]}"), "metadata.0.id", "validation/invalid-value");
    assertIssue(raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null,
        "{\"name\":\"x\",\"url\":\"https://example.com/\",\"metadata\":[{\"id\":\"" + "a".repeat(256) + "\",\"value\":1}]}"), "metadata.0.id", "validation/invalid-value");
    assertIssue(raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null,
        "{\"name\":\"x\",\"url\":\"https://example.com/\",\"metadata\":[{\"id\":\"a\"}]}"), "metadata.0.value", "validation/invalid-value");
    assertIssue(raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null,
        "{\"name\":\"x\",\"url\":\"https://example.com/\",\"metadata\":5}"), "metadata", "validation/invalid-value");
    assertIssue(raw(api, "POST", "/projects/project-1/assets/batch", java.util.Map.of(), null,
        "{\"assetIds\":[\"" + assetId + "\"],\"operation\":\"update-metadata\",\"metadata\":null}"), "metadata", "validation/invalid-value");
    assertIssue(raw(api, "POST", "/projects/project-1/assets/batch", java.util.Map.of(), null,
        "{\"assetIds\":[\"" + assetId + "\"],\"operation\":\"update-metadata\",\"metadata\":[]}"), "metadata", "validation/too-small");

    JsonObject options = raw(api, "POST", "/projects/project-1/assets", java.util.Map.of("contentType", "text/plain"), "content",
        "{\"name\":\"x\",\"metadata\":{\"a\":[1]}}");
    assertIssue(options, "metadata.a", "validation/invalid-type");
    // Schema checks come before the asset lookup.
    JsonObject update = raw(api, "PATCH", "/assets/asset_missing", java.util.Map.of(), null, "{\"metadata\":\"bad\"}");
    assertEquals(400, update.get("status").getAsInt());
    assertIssue(update, "metadata", "validation/invalid-value");
    JsonObject name = raw(api, "PATCH", "/assets/asset_missing", java.util.Map.of(), null, "{\"name\":null}");
    assertIssue(name, "name", "validation/invalid-type");
  }

  /** Pages of a filtered feed keep their filters: a cursor sent without them would be refused. */
  @Test void eventPagesKeepTheirFiltersAndMalformedFiltersAreRefused() throws Exception {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    EventListParams.Builder uploads = EventListParams.builder().setTypes(List.of(EventType.ASSET_UPLOADED, EventType.ASSET_TRASHED)).setPageSize(1);
    String start = mock.client().events().list(uploads.build()).getNextCursor();
    Asset first = mock.client().assets().classify(kept("first.png").build());
    Asset second = mock.client().assets().classify(kept("second.png").build());
    mock.client().assets().delete(first.getId());
    List<String> seen = new java.util.ArrayList<>();
    for (EventsPage page : mock.client().events().pages(uploads.setCursor(start).build()))
      page.getItems().forEach(event -> seen.add(event.getType().getValue() + " " + event.getResource().orElseThrow().getId()));
    assertEquals(List.of("asset.uploaded " + first.getId(), "asset.uploaded " + second.getId(), "asset.trashed " + first.getId()), seen);

    MockApi api = new MockApi("project-1", "https://api.calmlens.com/v1", "https://cdn.calmlens.com/v1", deterministic());
    // Like the API, the list's first refused type is the issue's path.
    for (String types : List.of("", "Asset.Uploaded", "uploaded"))
      assertIssue(raw(api, "GET", "/projects/project-1/events", java.util.Map.of("types", types), null, null), "types.0", "validation/invalid-value");
    assertIssue(raw(api, "GET", "/projects/project-1/events", java.util.Map.of("types", "asset.uploaded,"), null, null), "types.1", "validation/invalid-value");
    assertIssue(raw(api, "GET", "/projects/project-1/events", java.util.Map.of("assetId", "fldr_7Nc4Wq2Lm8Xt5Rk9Bv3P"), null, null),
        "assetId", "validation/invalid-format");
  }

  /** A batch move with a cleared folder sends folderId null, which moves every asset to the project root. */
  @Test void aBatchMoveWithAClearedFolderMovesAssetsToTheRoot() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Folder folder = mock.client().folders().create(FolderCreateParams.builder().setName("Uploads").build());
    Asset asset = mock.client().assets().classify(kept("photo.png").setFolderId(folder.getId()).build());
    assertEquals(Optional.of(folder.getId()), asset.getFolderId());
    int sent = mock.requests().size();
    mock.client().assets().batch(AssetBatchParams.builder().setAssetIds(List.of(asset.getId()))
        .setOperation(AssetBatchOperation.MOVE).clearFolderId().build());
    JsonObject body = JsonParser.parseString(new String(mock.requests().get(sent).body(), java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject();
    assertTrue(body.get("folderId").isJsonNull());
    assertEquals(Optional.empty(), mock.client().assets().retrieve(asset.getId()).getFolderId());
  }

  /** A child asset moves with its parent, at any depth, and is never moved on its own, by move or a batch, which then changes nothing. */
  @Test void childAssetsMoveWithTheirParentAndNeverOnTheirOwn() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Folder folder = mock.client().folders().create(FolderCreateParams.builder().setName("Pages").build());
    String parent = mock.client().assets().classify(kept("page.png").build()).getId();
    String child = mock.client().assets().classify(kept("extracted.png").build()).getId();
    String grandchild = mock.client().assets().classify(kept("nested.png").build()).getId();
    // The mock extracts no children itself, so these are linked as the pipeline would link them.
    mock.withStorage(storage -> {
      storage.assets.get(child).addProperty("parentId", parent);
      storage.assets.get(grandchild).addProperty("parentId", child);
    });
    java.util.function.Supplier<List<Optional<String>>> folders = () -> java.util.stream.Stream.of(parent, child, grandchild)
        .map(id -> mock.client().assets().retrieve(id).getFolderId()).toList();
    Asset moved = mock.client().assets().move(parent, AssetMoveParams.builder().setFolderId(folder.getId()).build());
    assertEquals(Optional.of(folder.getId()), moved.getFolderId());
    assertEquals(java.util.Collections.nCopies(3, Optional.of(folder.getId())), folders.get());
    assertEquals(ErrorCodes.ASSET_CHILD_NOT_MOVABLE, assertThrows(ConflictException.class,
        () -> mock.client().assets().move(child, AssetMoveParams.builder().clearFolderId().build())).getCode());
    assertEquals(ErrorCodes.ASSET_CHILD_NOT_MOVABLE, assertThrows(ConflictException.class,
        () -> mock.client().assets().batch(AssetBatchParams.builder().setAssetIds(List.of(parent, child))
            .setOperation(AssetBatchOperation.MOVE).clearFolderId().build())).getCode());
    assertEquals(java.util.Collections.nCopies(3, Optional.of(folder.getId())), folders.get());
    mock.client().assets().batch(AssetBatchParams.builder().setAssetIds(List.of(parent))
        .setOperation(AssetBatchOperation.MOVE).clearFolderId().build());
    assertEquals(java.util.Collections.nCopies(3, Optional.<String>empty()), folders.get());
  }

  /** The client sends the types as one comma-separated value, and none when the list is empty. */
  @Test void eventTypesAreSentAsOneCommaSeparatedValue() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    mock.client().events().list(EventListParams.builder().setTypes(List.of(EventType.ASSET_BLOCKED, EventType.ASSET_PURGED)).build());
    mock.client().events().list(EventListParams.builder().setTypes(List.of()).build());
    assertEquals("asset.blocked,asset.purged", mock.requests().get(0).query().get("types"));
    assertFalse(mock.requests().get(1).query().containsKey("types"));
  }

  @Test void enqueuedEventsAreTheApiKeysUnlessGivenAnActor() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    String start = mock.client().events().list().getNextCursor();
    EventActor reviewer = EventActor.of(ActorType.USER, "user_5Rt8Xm3Lq9Vk2Wb7Np4C");
    mock.enqueueEvent("asset.allowed", null);
    mock.enqueueEvent("asset.blocked", null, reviewer);
    assertEquals(List.of(List.of(ActorType.API_KEY, Optional.of(MockCalmLensServerClient.MOCK_API_KEY_ID)), List.of(ActorType.USER, reviewer.getId())),
        mock.client().events().list(EventListParams.builder().setCursor(start).build()).getItems().stream()
            .map(event -> List.of(event.getActor().getType(), event.getActor().getId())).toList());
  }

  /**
   * The shared scenarios cover a video's embed page and missing stream; this is a text file's and
   * audio's embed page, audio's missing HLS stream, a selector after the embed page, which the SDK refuses to build and the mock refuses before
   * the asset lookup, and blocked content's embed page.
   */
  @Test void theMockServesTheEmbedPageOfAnyAssetButNoHlsStream() throws Exception {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset uploaded = mock.client().assets().classify(AssetCreateParams.builder().setName("song.wav")
        .setContent(Content.bytes("wav".getBytes(java.nio.charset.StandardCharsets.UTF_8), "audio/wav"))
        .setProcessingOptions(ProcessingOptionsParams.builder().setRetainContent(true)
            .setFeatures(ProcessingFeaturesParams.builder().setStreaming(StreamingFeatureOptionsParams.of(true)).build()).build())
        .setVisibility(Visibility.PUBLIC).build());
    // Audio is moderated in the background; once allowed, the CDN may deliver it.
    Asset audio = mock.completeProcessing(uploaded.getId());
    assertSame(AssetRenderedKind.AUDIO, audio.getContent().getRendered().orElseThrow().getKind());
    assertEquals(Optional.empty(), audio.getContent().getHls());
    assertEquals(Optional.empty(), audio.getContent().getCaptions());
    Asset note = mock.client().assets().classify(AssetCreateParams.builder().setName("note.txt")
        .setContent(Content.bytes("hello".getBytes(java.nio.charset.StandardCharsets.UTF_8), "text/plain"))
        .setProcessingOptions(ProcessingOptionsParams.builder().setRetainContent(true).build()).setVisibility(Visibility.PUBLIC).build());
    for (Asset asset : List.of(audio, note)) {
      try (CdnResponse embed = mock.client().cdn().serve(CdnRequestParams.builder().setAssetId(asset.getId()).setResource(CdnResource.EMBED).build())) {
        assertEquals(200, embed.getStatus(), asset.getName());
        assertEquals("text/html; charset=utf-8", embed.getHeader("Content-Type"));
        assertTrue(new String(embed.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8).startsWith("<!doctype html>"));
      }
    }
    try (CdnResponse hls = mock.client().cdn().serve(CdnRequestParams.builder().setAssetId(audio.getId()).setResource(CdnResource.HLS).build())) {
      assertEquals(404, hls.getStatus());
      assertEquals(ErrorCodes.ASSET_NO_RENDERED_VERSION, JsonParser.parseString(new String(hls.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8))
          .getAsJsonObject().get("code").getAsString());
    }
    // The mock transcribes nothing, so it serves no captions.
    try (CdnResponse captions = mock.client().cdn().serve(CdnRequestParams.builder().setAssetId(audio.getId()).setResource(CdnResource.CAPTIONS).build())) {
      assertEquals(404, captions.getStatus());
      assertEquals(ErrorCodes.ASSET_NO_RENDERED_VERSION, JsonParser.parseString(new String(captions.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8))
          .getAsJsonObject().get("code").getAsString());
    }
    MockApi api = new MockApi("project-1", "https://api.calmlens.com/v1", "https://cdn.calmlens.com/v1", deterministic());
    for (String path : List.of("/assets/project-1/missing/embed/width=10", "/assets/project-1/missing/captions.vtt/width=10")) {
      Transport.Response refused = api.answer(new MockCalmLensServerClient.Request("GET", "https://cdn.calmlens.com/v1" + path, path, java.util.Map.of(), java.util.Map.of(), new byte[0], null));
      assertEquals(400, refused.status(), path);
      assertEquals("transform/invalid", JsonParser.parseString(new String(refused.body().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8))
          .getAsJsonObject().get("code").getAsString());
    }
    mock.decide(note.getId(), Outcome.BLOCKED);
    try (CdnResponse blocked = mock.client().cdn().serve(CdnRequestParams.builder().setAssetId(note.getId()).setResource(CdnResource.EMBED).build())) {
      assertEquals(403, blocked.getStatus());
    }
  }

  /** Only a URL signed for the original serves it; each URL ends in its resource and reads its asset's info. */
  @Test void onlyAUrlSignedForTheOriginalServesIt() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient();
    Asset asset = mock.client().assets().classify(kept("private.png").setVisibility(Visibility.PRIVATE).build());
    SignedAssetUrl original = mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId(asset.getId()).setResource(CdnResource.ORIGINAL).build());
    assertTrue(original.getUrl().endsWith("/original"));
    try (CdnResponse served = mock.fetchCdn(original.getUrl())) {
      assertEquals(200, served.getStatus());
    }
    SignedAssetUrl rendered = mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId(asset.getId()).setResource(CdnResource.RENDERED).build());
    try (CdnResponse refused = mock.fetchCdn(rendered.getUrl().replaceFirst("/rendered$", "/original"))) {
      assertEquals(403, refused.getStatus());
    }
    assertEquals(asset.getId(), mock.client().cdn().getAssetInfo(original.getUrl()).getId());
  }

  /** The mock's clock moves a second per reading, so a one-second grant has expired by its first use. */
  @Test void anExpiredGrantIsRefusedByEveryResourceAndTheInfo() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().classify(kept("private.png").setVisibility(Visibility.PRIVATE).build());
    SignedAssetUrl signed = mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId(asset.getId()).setExpiresIn(1).build());
    try (CdnResponse expired = mock.fetchCdn(signed.getUrl())) {
      assertEquals(403, expired.getStatus());
      assertEquals(ErrorCodes.SIGNED_URL_EXPIRED, JsonParser.parseString(new String(expired.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8))
          .getAsJsonObject().get("code").getAsString());
    }
    ApiException info = assertThrows(ApiException.class, () -> mock.client().cdn().getAssetInfo(signed.getUrl()));
    assertEquals(ErrorCodes.SIGNED_URL_EXPIRED, info.getCode());
    assertEquals(403, info.getStatus());
  }

  /** getAssetInfo reads the claims the URL carries, sends no API key, and given claims replace the URL's. */
  @Test void assetInfoUsesTheUrlsViewerClaimsUnlessOthersAreGiven() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().classify(kept("public.png").setVisibility(Visibility.PUBLIC).build());
    mock.decide(asset.getId(), Outcome.AGE_RESTRICTED);
    String confirmed = mock.client().cdn().getAssetUrl(CdnRequestParams.builder().setAssetId(asset.getId())
        .setViewerClaims(ViewerClaims.builder().setAgeConfirmed(true).build()).build());
    mock.clearRequests();
    assertSame(AssetAvailability.AVAILABLE, mock.client().cdn().getAssetInfo(confirmed).getAvailability());
    MockCalmLensServerClient.Request sent = mock.requests().get(0);
    assertEquals("/assets/project-1/" + asset.getId() + "/info", sent.path());
    assertEquals("{\"ageConfirmed\":true}", sent.query().get("viewerClaims"));
    assertNull(sent.header("X-Api-Key"));
    assertSame(AssetAvailability.AGE_RESTRICTED, mock.client().cdn().getAssetInfo(confirmed, ViewerClaims.builder().build()).getAvailability());
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(CalmLensException.class, () -> mock.client().cdn().getAssetInfo("/assets/project-1/x")).getCode());
  }

  /** No shared scenario can place a safety hold, so this one is placed in storage. */
  @Test void aSafetyHoldWithholdsTheRenderingAndRefusesEveryResourceAndTheTimeline() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().classify(kept("held.png").setVisibility(Visibility.PUBLIC).build());
    assertEquals(Optional.of(MockApi.MOCK_THUMBHASH), asset.getContent().getPreview().orElseThrow().getThumbhash());
    mock.withStorage(storage -> {
      JsonObject hold = new JsonObject();
      hold.addProperty("reason", "suspected-illegal-content");
      hold.addProperty("placedAt", 1_700_000_000_000L);
      storage.assets.get(asset.getId()).getAsJsonObject("content").add("safetyHold", hold);
    });
    for (CdnResource resource : List.of(CdnResource.ORIGINAL, CdnResource.RENDERED, CdnResource.PREVIEW, CdnResource.HLS, CdnResource.EMBED, CdnResource.PLACEHOLDER)) {
      try (CdnResponse served = mock.client().cdn().serve(CdnRequestParams.builder().setAssetId(asset.getId()).setResource(resource).build())) {
        assertEquals(403, served.getStatus(), resource.getValue());
        assertEquals("asset/not-available", JsonParser.parseString(new String(served.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8))
            .getAsJsonObject().get("code").getAsString(), resource.getValue());
      }
    }
    ApiException held = assertThrows(ApiException.class, () -> mock.client().assets().listTimeline(asset.getId(), null));
    assertEquals("/assets/" + asset.getId() + "/timeline", mock.requests().get(mock.requests().size() - 1).path());
    assertEquals(ErrorCodes.ASSET_HELD, held.getCode());
    assertEquals(java.util.Map.of("hold", "safety"), held.getDetails());
    // A URL the client signs is refused like every other while the hold lasts.
    try (CdnResponse signed = mock.fetchCdn(mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId(asset.getId()).build()).getUrl())) {
      assertEquals(403, signed.getStatus());
      assertEquals("asset/not-available", JsonParser.parseString(new String(signed.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8))
          .getAsJsonObject().get("code").getAsString());
    }
    assertSame(AssetAvailability.UNAVAILABLE, mock.client().cdn().getAssetInfo(
        mock.client().cdn().getAssetUrl(CdnRequestParams.builder().setAssetId(asset.getId()).build())).getAvailability());
    Asset decided = mock.decide(asset.getId(), Outcome.LIMITED);
    assertEquals(Optional.empty(), decided.getContent().getRendered());
    assertEquals(Optional.empty(), decided.getContent().getPreview());
  }

  @Test void aPendingReviewIsRequestedWhenItsDecisionIsApplied() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset queued = mock.client().assets().create(kept("queued.png").build());
    Asset decided = mock.completeProcessing(queued.getId(), MockDecision.of("allowed").pendingReview("sampled"));
    assertEquals(decided.getClassification().getCompletedAt().orElseThrow().toEpochMilli(),
        decided.getClassification().getModeration().getPendingReview().orElseThrow().getRequestedAt());
  }

  /** A browser upload whose token names a bundle joins it as a queued sub-asset, in the bundle's folder rather than the uploader's. */
  @Test void aBrowserUploadJoinsTheBundleItsTokenNames() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Folder folder = mock.client().folders().create(FolderCreateParams.builder().setName("Avatars").build());
    mock.client().projects().updateSettings(ProjectSettingsUpdateParams.builder()
        .setSettings(ProjectSettingsValuesPatchParams.builder().setOrigins(List.of("https://app.example")).build()).build());
    Uploader preset = mock.client().uploaders().ensure(List.of(UploaderParams.builder().setKey("avatars").setName("Avatars")
        .setFolderId(folder.getId()).build())).getUploaders().get(0);
    Asset bundle = mock.client().assets().create(AssetCreateParams.builder().setType(AssetCreateType.BUNDLE).setName("Post").setAuthorId("user-7").build());
    MockCalmLensServerClient.BrowserUpload photo = MockCalmLensServerClient.BrowserUpload.of("me.png", PNG, "image/png").withOrigin("https://app.example");

    String token = mock.client().clientTokens().sign(ClientTokenSignParams.builder()
        .setUpload(ClientTokenSignParams.UploadOptions.builder().setUploaderId(preset.getId()).setParentId(bundle.getId()).build())
        .build()).getToken();
    Asset subAsset = mock.receiveBrowserUpload(preset.getId(), photo.withToken(token));
    assertEquals(Optional.of(bundle.getId()), subAsset.getParentId());
    assertEquals(bundle.getFolderId(), subAsset.getFolderId());
    assertEquals(Optional.of("user-7"), subAsset.getAuthorId());
    assertSame(AssetClassificationStatus.PROCESSING, subAsset.getClassification().getStatus());
    assertEquals(Optional.empty(), subAsset.getClassification().getModeration().getDecision());

    // A token naming an asset that isn't a bundle, or giving the sub-asset an external ID, is refused.
    String notBundle = mock.client().clientTokens().sign(ClientTokenSignParams.builder()
        .setUpload(ClientTokenSignParams.UploadOptions.builder().setUploaderId(preset.getId()).setParentId(subAsset.getId()).build())
        .build()).getToken();
    assertEquals(ErrorCodes.BUNDLE_NOT_A_BUNDLE, assertThrows(ApiException.class, () -> mock.receiveBrowserUpload(preset.getId(), photo.withToken(notBundle))).getCode());
    String external = mock.client().clientTokens().sign(ClientTokenSignParams.builder()
        .setUpload(ClientTokenSignParams.UploadOptions.builder().setUploaderId(preset.getId()).setParentId(bundle.getId()).setExternalId("photo-1").build())
        .build()).getToken();
    ApiException refused = assertThrows(ApiException.class, () -> mock.receiveBrowserUpload(preset.getId(), photo.withToken(external)));
    assertEquals(ErrorCodes.BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, refused.getCode());
    assertEquals("externalId", refused.getDetails().get("field"));
  }

  /** Fix 19: a browser's upload through a token uploader arrives like CalmLens receives it, with the token's rules. */
  @Test void aBrowserUploadThroughAnUploaderArrivesWithItsTokensRules() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Folder folder = mock.client().folders().create(FolderCreateParams.builder().setName("Avatars").build());
    mock.client().projects().updateSettings(ProjectSettingsUpdateParams.builder()
        .setSettings(ProjectSettingsValuesPatchParams.builder().setOrigins(List.of("https://app.example")).build()).build());
    Uploader preset = mock.client().uploaders().ensure(List.of(UploaderParams.builder().setKey("avatars").setName("Avatars")
        .setFolderId(folder.getId()).build())).getUploaders().get(0);
    String token = mock.client().clientTokens().sign(ClientTokenSignParams.builder()
        .setUpload(ClientTokenSignParams.UploadOptions.builder().setUploaderId(preset.getId()).setExternalId("avatar-1").build())
        .setAuthor(ClientTokenSignParams.AuthorOptions.builder().setId("user-7").build())
        .build()).getToken();
    MockCalmLensServerClient.BrowserUpload photo = MockCalmLensServerClient.BrowserUpload.of("me.png", PNG, "image/png").withOrigin("https://app.example");

    String start = mock.client().events().list().getNextCursor();
    Asset asset = mock.receiveBrowserUpload(preset.getId(), photo.withToken(token));
    assertEquals(Optional.of(preset.getId()), asset.getUploaderId());
    assertEquals(Optional.of("avatar-1"), asset.getExternalId());
    assertEquals(Optional.of("user-7"), asset.getAuthorId());
    assertEquals(Optional.of(folder.getId()), asset.getFolderId());
    // The server sees it like any upload: stored and processed.
    assertEquals(asset.getId(), mock.client().assets().retrieveByExternalId("avatar-1").getId());
    Event uploaded = eventsAfter(mock, start).get(0);
    assertSame(EventType.ASSET_UPLOADED, uploaded.getType());
    assertEquals(asset.getId(), uploaded.getResource().orElseThrow().getId());

    // Each single-use token uploads one asset, a token uploader needs one, and only the project's pages may upload.
    assertEquals(ErrorCodes.CLIENT_TOKEN_USED, assertThrows(ApiException.class, () -> mock.receiveBrowserUpload(preset.getId(), photo.withToken(token))).getCode());
    assertEquals(ErrorCodes.CLIENT_TOKEN_REQUIRED, assertThrows(ApiException.class, () -> mock.receiveBrowserUpload(preset.getId(), photo)).getCode());
    String fresh = mock.client().clientTokens().sign(ClientTokenSignParams.builder()
        .setUpload(ClientTokenSignParams.UploadOptions.builder().setUploaderId(preset.getId()).build())
        .build()).getToken();
    assertEquals(ErrorCodes.UPLOADER_ORIGIN_NOT_ALLOWED, assertThrows(ApiException.class,
        () -> mock.receiveBrowserUpload(preset.getId(), photo.withToken(fresh).withOrigin("https://other.example"))).getCode());
    // A token another key signed, or signed for another uploader, is invalid; an expired one is expired.
    String foreign = CalmLensServerClient.builder().apiKey("another-key").projectId("project-1").build().clientTokens()
        .sign(ClientTokenSignParams.builder()
            .setUpload(ClientTokenSignParams.UploadOptions.builder().setUploaderId(preset.getId()).build())
            .build()).getToken();
    assertEquals(ErrorCodes.CLIENT_TOKEN_INVALID, assertThrows(ApiException.class, () -> mock.receiveBrowserUpload(preset.getId(), photo.withToken(foreign))).getCode());
    String expiring = mock.client().clientTokens().sign(ClientTokenSignParams.builder()
        .setUpload(ClientTokenSignParams.UploadOptions.builder().setUploaderId(preset.getId()).build())
        .setExpiresIn(1).build()).getToken();
    assertEquals(ErrorCodes.CLIENT_TOKEN_EXPIRED, assertThrows(ApiException.class, () -> mock.receiveBrowserUpload(preset.getId(), photo.withToken(expiring))).getCode());
    // A refused upload leaves its token unused.
    assertEquals(ErrorCodes.UPLOAD_UNSUPPORTED_TYPE, assertThrows(ApiException.class,
        () -> mock.receiveBrowserUpload(preset.getId(), MockCalmLensServerClient.BrowserUpload.of("x.exe", PNG, "application/x-msdownload").withOrigin("https://app.example").withToken(fresh))).getCode());
    assertEquals(Optional.empty(), mock.receiveBrowserUpload(preset.getId(), photo.withToken(fresh)).getExternalId());
  }

  /** An uploader anyone may upload through takes a browser upload without a token, from any origin when explicitly allowed. */
  @Test void aBrowserUploadNeedsNoTokenWhenAnyoneMayUpload() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Uploader preset = mock.client().uploaders().ensure(List.of(uploader("open", "Open")
        .setAccess(UploaderAccess.ANYONE).setDailyUploadLimit(100).build())).getUploaders().get(0);
    var browser = MockCalmLensServerClient.BrowserUpload.of("me.png", PNG, "image/png").withOrigin("https://anywhere.example");
    assertEquals(ErrorCodes.UPLOADER_ORIGIN_NOT_ALLOWED, assertThrows(ApiException.class,
        () -> mock.receiveBrowserUpload(preset.getId(), browser)).getCode());
    mock.client().projects().updateSettings(ProjectSettingsUpdateParams.builder()
        .setSettings(ProjectSettingsValuesPatchParams.builder().setAllowUploadsFromAnyOrigin(true).build()).build());
    Asset asset = mock.receiveBrowserUpload(preset.getId(), MockCalmLensServerClient.BrowserUpload.of("me.png", PNG, "image/png").withOrigin("https://anywhere.example"));
    assertEquals(Optional.of(preset.getId()), asset.getUploaderId());
    assertEquals(ErrorCodes.UPLOADER_NOT_FOUND, assertThrows(ApiException.class,
        () -> mock.receiveBrowserUpload("upl_00000000000000000000", MockCalmLensServerClient.BrowserUpload.of("me.png", PNG, "image/png"))).getCode());
  }

  /** An upload with returnExisting returns the asset that has its external ID as it is, and is refused where there is no one asset to return. */
  @Test void anUploadReturnsTheAssetItsExternalIdAlreadyHas() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    var assets = mock.client().assets();
    Asset first = assets.create(kept("a.png").setExternalId("photo-1").setAuthorId("author-1").setReturnExisting(true).build());
    Asset again = assets.classify(kept("b.png").setExternalId("photo-1").setAuthorId("author-2").setReturnExisting(true).build());
    assertEquals(first.getId(), again.getId());
    assertEquals("a.png", again.getName());
    assertEquals(first.getId(), mock.client().text().classify(
        TextClassifyParams.builder().setText("hello").setExternalId("photo-1").setReturnExisting(true).build()).getId());
    mock.withStorage(storage -> assertEquals(1, storage.assets.size()));

    Content whole = Content.bytes(PNG, "image/png");
    Asset open = assets.create(AssetCreateParams.builder().setType(AssetCreateType.BUNDLE).setName("Open").build());
    java.util.function.BiConsumer<String, AssetCreateParams.Builder> refused = (code, upload) -> {
      ApiException error = assertThrows(ApiException.class, () -> assets.create(upload.setName("c.png").setReturnExisting(true).build()));
      assertEquals(code, error.getCode());
      assertEquals("returnExisting", error.getDetails().get("field"));
    };
    refused.accept(ErrorCodes.VALIDATION_INVALID_REQUEST, AssetCreateParams.builder().setContent(whole));
    refused.accept(ErrorCodes.VALIDATION_INVALID_REQUEST, AssetCreateParams.builder().setContent(whole).setExternalId("photo-1").setOverwrite(true));
    refused.accept(ErrorCodes.VALIDATION_INVALID_REQUEST, AssetCreateParams.builder().setType(AssetCreateType.BUNDLE).setExternalId("photo-1"));
    refused.accept(ErrorCodes.BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, AssetCreateParams.builder().setContent(whole).setParentId(open.getId()));
    ApiException untyped = assertThrows(ApiException.class,
        () -> assets.create(kept("c.png").setExternalId("photo-1").putExtraParam("returnExisting", "yes").build()));
    assertTrue(untyped.getMessage().contains("returnExisting"), untyped.getMessage());
  }

  /** A move names its folder by ID or by path; the client sends the path when both are set, and the builder needs one. */
  @Test void anAssetMovesToAFolderByPath() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    var assets = mock.client().assets();
    String id = assets.create(kept("a.png").build()).getId();
    UploadFolderParams folder = UploadFolderParams.builder().setPath("users/123").setCreateIfMissing(true).build();
    String made = assets.move(id, AssetMoveParams.builder().setFolder(folder).build()).getFolderId().orElseThrow();
    assertEquals("123", mock.client().folders().retrieve(made).getName());
    assertEquals(Optional.empty(), assets.move(id, AssetMoveParams.builder().clearFolderId().build()).getFolderId());
    assertEquals(Optional.of(made), assets.move(id, AssetMoveParams.builder().clearFolderId().setFolder(folder).build()).getFolderId());
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(CalmLensException.class, () -> AssetMoveParams.builder().build()).getCode());
  }

  /** An upload's folder path goes in an upload form's options and with createBundle, and is refused where the API refuses it. */
  @Test void anUploadNamesItsFolderByPath() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    var assets = mock.client().assets();
    java.util.function.Function<String, UploadFolderParams> folder = path -> UploadFolderParams.builder().setPath(path).setCreateIfMissing(true).build();
    Optional<String> made = assets.create(kept("a.png").setFolder(folder.apply("users / 123")).build()).getFolderId();
    Folder person = mock.client().folders().retrieve(made.orElseThrow());
    assertEquals("123", person.getName());
    assertEquals("users", mock.client().folders().retrieve(person.getParentId().orElseThrow()).getName());
    assertEquals(made, assets.createBundle(AssetCreateBundleParams.builder().setName("Post").setFolder(folder.apply("users/123"))
        .setSubAssets(List.of(BundleSubAssetParams.builder().setName("b.png").setContent(Content.bytes(PNG, "image/png")).build())).build()).getFolderId());
    assertEquals(made, mock.client().text().classify(TextClassifyParams.builder().setText("hello").setFolder(folder.apply("users/123")).build()).getFolderId());

    for (String path : List.of("", "/a", "a/", "a//b", "a/../b", "a".repeat(101), "a" + "/a".repeat(10))) {
      ApiException refused = assertThrows(ApiException.class, () -> assets.create(kept("c.png").setFolder(folder.apply(path)).build()), path);
      assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST, refused.getCode());
      assertTrue(refused.getMessage().contains("folder.path"), refused.getMessage());
    }
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST, assertThrows(ApiException.class,
        () -> assets.create(kept("c.png").setFolder(folder.apply("a")).setFolderId(person.getId()).build())).getCode());

    Asset open = assets.create(AssetCreateParams.builder().setType(AssetCreateType.BUNDLE).setName("Open").build());
    ApiException subAsset = assertThrows(ApiException.class, () -> assets.create(
        AssetCreateParams.builder().setName("c.png").setContent(Content.bytes(PNG, "image/png")).setParentId(open.getId()).setFolder(folder.apply("a")).build()));
    assertEquals(ErrorCodes.BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, subAsset.getCode());
    assertEquals("folder", subAsset.getDetails().get("field"));
    List<Uploader> uploaders = mock.client().uploaders().ensure(List.of(
        uploader("own", "Own").setFolderId(person.getId()).build(), uploader("none", "None").build())).getUploaders();
    ApiException fixed = assertThrows(ApiException.class,
        () -> assets.create(kept("c.png").setUploaderId(uploaders.get(0).getId()).setFolder(folder.apply("a")).build()));
    assertEquals(ErrorCodes.UPLOADER_FIELD_NOT_ALLOWED, fixed.getCode());
    assertEquals("folder", fixed.getDetails().get("field"));
    assertEquals(made, assets.create(kept("d.png").setUploaderId(uploaders.get(1).getId()).setFolder(folder.apply("users/123")).build()).getFolderId());
  }

  @Test void anUploaderWithoutAFolderKeepsTheUploadsOwn() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Folder folder = mock.client().folders().create(FolderCreateParams.builder().setName("Own").build());
    Uploader preset = mock.client().uploaders().ensure(List.of(
        uploader("plain", "Plain").build())).getUploaders().get(0);
    Asset asset = mock.client().assets().create(kept("own.png").setUploaderId(preset.getId()).setFolderId(folder.getId()).build());
    assertEquals(Optional.of(folder.getId()), asset.getFolderId());
    assertSame(Visibility.PRIVATE, asset.getVisibility());
  }

  @Test void anUploaderSizeLimitChecksAMultipartUploadsDeclaredTotal() {
    long mib = 1 << 20;
    MockCalmLensServerClient mock = new MockCalmLensServerClient(builder().partSizeBytes(5 * mib), deterministic());
    Uploader preset = mock.client().uploaders().ensure(List.of(
        uploader("small", "Small").setMaxSizeInBytes(6 * mib).build())).getUploaders().get(0);
    ApiException refused = assertThrows(ApiException.class, () -> mock.client().assets().create(
        AssetCreateParams.builder().setName("clip.mp4").setContent(Content.bytes(new byte[(int) (11 * mib)], "video/mp4")).setUploaderId(preset.getId()).build()));
    assertEquals(ErrorCodes.UPLOAD_TOO_LARGE, refused.getCode());
    assertEquals("uploader", refused.getDetails().get("source"));
  }

  /** A browser upload goes into its uploader's folder, else its project's default folder, when no folder is specified. */
  @Test void aBrowserUploadGoesIntoItsProjectsDefaultFolder() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Folder inbox = mock.client().folders().create(FolderCreateParams.builder().setName("Inbox").build());
    Folder avatars = mock.client().folders().create(FolderCreateParams.builder().setName("Avatars").build());
    ProjectSettings settings = mock.client().projects().updateSettings(ProjectSettingsUpdateParams.builder()
        .setSettings(ProjectSettingsValuesPatchParams.builder().setNativeApps(true).setDefaultFolderId(inbox.getId()).build()).build()).getSettings();
    assertEquals(Optional.of(inbox.getId()), settings.getDefaultFolderId());
    List<Uploader> uploaders = mock.client().uploaders().ensure(List.of(
        UploaderParams.builder().setKey("open").setName("Open").setAccess(UploaderAccess.ANYONE).setDailyUploadLimit(10).build(),
        UploaderParams.builder().setKey("avatars").setName("Avatars").setAccess(UploaderAccess.ANYONE).setDailyUploadLimit(10)
            .setFolderId(avatars.getId()).build())).getUploaders();
    MockCalmLensServerClient.BrowserUpload photo = MockCalmLensServerClient.BrowserUpload.of("me.png", PNG, "image/png");
    Asset intoInbox = mock.receiveBrowserUpload(uploaders.get(0).getId(), photo);
    assertEquals(Optional.of(inbox.getId()), intoInbox.getFolderId());
    assertEquals(Optional.of(avatars.getId()), mock.receiveBrowserUpload(uploaders.get(1).getId(), photo).getFolderId());

    // Cleared, the project's uploads go to the project's root.
    ProjectSettings cleared = mock.client().projects().updateSettings(ProjectSettingsUpdateParams.builder()
        .setSettings(ProjectSettingsValuesPatchParams.builder().clearDefaultFolderId().build()).build()).getSettings();
    assertEquals(Optional.empty(), cleared.getDefaultFolderId());
    assertEquals(Optional.empty(), mock.receiveBrowserUpload(uploaders.get(0).getId(), photo).getFolderId());
    assertEquals(ErrorCodes.FOLDER_NOT_FOUND, assertThrows(ApiException.class, () -> mock.client().projects().updateSettings(
        ProjectSettingsUpdateParams.builder()
            .setSettings(ProjectSettingsValuesPatchParams.builder().setDefaultFolderId("fldr_7Wb3Xm9Rk2Lq4Vt8Np6C").build()).build())).getCode());
  }

  @Test void assetsListByUploader() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Uploader uploader = mock.client().uploaders().ensure(List.of(UploaderParams.builder().setKey("photos").setName("Photos")
        .build())).getUploaders().get(0);
    Asset through = mock.client().assets().create(kept("through.png").setUploaderId(uploader.getId()).build());
    Asset named = mock.client().assets().create(kept("named.png").build());
    mock.client().assets().create(kept("none.png").build());
    assertEquals(Optional.of(uploader.getId()), through.getUploaderId());
    assertEquals(Optional.empty(), named.getUploaderId());

    assertEquals(List.of(through.getId()), mock.client().assets().list(AssetListParams.builder().setUploaderId(uploader.getId()).build())
        .getItems().stream().map(Asset::getId).toList());

  }

  /**
   * An imported reader is an author with a typed profile: listed by posts' {@code authorId},
   * exported with their posts, and erased by {@code authors().delete}, sync and async.
   */
  @Test void readersAreAuthorsWithProfiles() throws Exception {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    java.time.Instant postedAt = java.time.Instant.ofEpochMilli(1_600_000_000_000L);
    DiscussionImportLineParams.Builder line = DiscussionImportLineParams.builder().setThread(DiscussionImportThreadParams.builder().setKey("post-1").setUrl("https://example.com/post-1").build())
        .setAuthor(DiscussionImportAuthorParams.builder().setId("user-7").setName("Ada").setEmail("ada@example.com").build());
    mock.client().discussions().importPosts(DiscussionImportParams.builder().setPosts(List.of(
        line.setId("c1").setBody("First").setCreatedAt(postedAt).build(),
        line.setId("c2").setBody("Second").setCreatedAt(postedAt.plusSeconds(60)).build())).build());
    DiscussionPost post = mock.client().posts().list().getItems().get(0);
    String authorId = post.getAuthor().getAuthorId();
    assertEquals("user-7", authorId);
    assertEquals(List.of("Second", "First"), mock.client().posts().list(DiscussionPostListParams.builder().setAuthorId(authorId).build()).getItems().stream().map(DiscussionPost::getBody).toList());
    assertEquals(List.of(), mock.client().posts().list(DiscussionPostListParams.builder().setAuthorId("unknown-author").build()).getItems());

    Author author = mock.client().authors().retrieve(authorId);
    AuthorProfile profile = author.getProfile().orElseThrow();
    assertEquals(List.of("Ada", Optional.of("ada@example.com"), 2, postedAt, Optional.empty()),
        List.of(profile.getName(), profile.getEmail(), profile.getPublishedPosts(), profile.getCreatedAt(), profile.getAvatar()));
    assertEquals(postedAt, author.getFirstSeenAt());
    assertEquals(List.of(authorId), mock.client().authors().list().getItems().stream().map(Author::getAuthorId).toList());

    AuthorExport export = mock.client().async().authors().export(authorId).get();
    assertEquals(authorId, export.getAuthor().getAuthorId());
    assertEquals(List.of("First", "Second"), export.getPosts().stream().map(ExportedDiscussionPost::getBody).toList());
    assertEquals(Optional.of("https://example.com/post-1"), export.getPosts().get(0).getThreadUrl());
    assertEquals(List.of(), export.getLikes());
    assertEquals(Optional.empty(), mock.client().authors().deleteAvatar(authorId).getProfile().orElseThrow().getAvatar());

    mock.client().authors().delete(authorId);
    assertEquals(ErrorCodes.AUTHOR_NOT_FOUND, assertThrows(CalmLensException.class, () -> mock.client().authors().export(authorId)).getCode());
    for (DiscussionPost erased : mock.client().posts().list().getItems())
      assertEquals(List.of(DiscussionPostStatus.DELETED, ""), List.of(erased.getStatus(), erased.getBody()));
  }

  /**
   * An imported author with no ID is the reader {@code email:<SHA-256 of their email>}, and an
   * author with neither an ID nor an email is refused.
   */
  @Test void importedGuestsAreReadersByEmail() throws Exception {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    DiscussionImportLineParams.Builder line = DiscussionImportLineParams.builder().setId("c1").setBody("Hi")
        .setThread(DiscussionImportThreadParams.builder().setKey("post-1").build()).setCreatedAt(java.time.Instant.ofEpochMilli(1_600_000_000_000L));
    mock.client().discussions().importPosts(DiscussionImportParams.builder().setPosts(List.of(
        line.setAuthor(DiscussionImportAuthorParams.builder().setName("Guest").setEmail("Guest@Example.com").build()).build())).build());
    String expected = "email:" + java.util.HexFormat.of().formatHex(
        java.security.MessageDigest.getInstance("SHA-256").digest("guest@example.com".getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    mock.withStorage(storage -> assertEquals(List.of(expected),
        storage.authors.get(mock.client().getProjectId()).values().stream().map(a -> a.get("subject").getAsString()).toList()));
    String authorId = mock.client().posts().list().getItems().get(0).getAuthor().getAuthorId();
    assertTrue(authorId.startsWith("athr_"));
    AuthorProfile profile = mock.client().authors().retrieve(authorId).getProfile().orElseThrow();
    assertEquals(Optional.of("guest@example.com"), profile.getEmail());

    CalmLensException refused = assertThrows(CalmLensException.class, () -> mock.client().discussions().importPosts(DiscussionImportParams.builder()
        .setPosts(List.of(line.setId("c2").setAuthor(DiscussionImportAuthorParams.builder().setName("Nobody").build()).build())).build()));
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST, refused.getCode());
    assertEquals(List.of(List.of("posts.0.author.id", "validation/invalid-value")), ((List<?>) refused.getDetails().get("issues")).stream()
        .map(issue -> List.of(((java.util.Map<?, ?>) issue).get("path"), ((java.util.Map<?, ?>) issue).get("code"))).toList());
  }

  /** An author only uploads name has no profile. */
  @Test void uploadAuthorsHaveNoProfile() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    mock.client().assets().create(kept("a.png").setAuthorId("user-1").build());
    assertEquals(Optional.empty(), mock.client().authors().retrieve("user-1").getProfile());
  }

  /** Like the API, plain text content without a type is text/plain, from the client and in a raw JSON body. */
  @Test void plainTextWithoutATypeIsTextPlain() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().classify(AssetCreateParams.builder().setName("note").setContent(Content.text("hi").withMimeType(null)).build());
    assertEquals(Optional.of("text/plain"), asset.getContent().getFormat());
    JsonObject sent = JsonParser.parseString(new String(mock.requests().get(0).body(), java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject();
    assertEquals(JsonParser.parseString("{\"plainText\":\"hi\",\"type\":\"text/plain\"}"), sent.get("content"));
    RawResponse raw = mock.client().request("POST", "/projects/project-1/assets", java.util.Map.of("wait", "true"),
        JsonParser.parseString("{\"name\":\"raw\",\"content\":{\"plainText\":\"hello\"}}"), null);
    assertEquals("text/plain", raw.getBody().getAsJsonObject().getAsJsonObject("content").get("format").getAsString());
  }

  @Test void findSimilarChecksItsOptionsAndFindsNothingOffline() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().create(kept("photo.png").build());

    SimilarAssets similar = mock.client().assets().findSimilar(asset.getId());
    assertEquals(SimilarAssetsMode.SIMILAR, similar.getMode());
    assertEquals(SimilarAssetsStatus.UNAVAILABLE, similar.getStatus());
    assertEquals(List.of(), similar.getItems());
    assertEquals(SimilarAssetsMode.DUPLICATES, mock.client().assets().findSimilar(asset.getId(),
        AssetFindSimilarParams.builder().setMode(SimilarAssetsMode.DUPLICATES).build()).getMode());

    ApiException badMode = assertThrows(ApiException.class, () -> mock.client().assets().findSimilar(asset.getId(),
        AssetFindSimilarParams.builder().putExtraParam("mode", "nearest").build()));
    assertIssue(JsonParser.parseString(badMode.getBody().orElseThrow()).getAsJsonObject(), "mode", "validation/invalid-value");
    ApiException tooSmall = assertThrows(ApiException.class, () -> mock.client().assets().findSimilar(asset.getId(),
        AssetFindSimilarParams.builder().setPageSize(0).build()));
    assertIssue(JsonParser.parseString(tooSmall.getBody().orElseThrow()).getAsJsonObject(), "pageSize", "validation/too-small");
    ApiException tooBig = assertThrows(ApiException.class, () -> mock.client().assets().findSimilar(asset.getId(),
        AssetFindSimilarParams.builder().setPageSize(21).build()));
    assertIssue(JsonParser.parseString(tooBig.getBody().orElseThrow()).getAsJsonObject(), "pageSize", "validation/too-big");
    assertEquals(ErrorCodes.ASSET_NOT_FOUND, assertThrows(ApiException.class,
        () -> mock.client().assets().findSimilar("asset_unknown")).getCode());
  }

  @Test void anAssetsAutomaticTagsAndAltTextCanBeSetAndCleared() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().create(kept("photo.png").build());
    assertEquals(List.of(), asset.getAutoTags());
    assertEquals(Optional.empty(), asset.getAltText());

    Asset tagged = mock.client().assets().update(asset.getId(),
        AssetUpdateParams.builder().setAutoTags(List.of("beach")).setAltText("A beach").build());
    assertEquals(List.of("beach"), tagged.getAutoTags());
    assertEquals(Optional.of("A beach"), tagged.getAltText());
    assertEquals(List.of(), tagged.getTags());

    Asset cleared = mock.client().assets().update(asset.getId(), AssetUpdateParams.builder().clearAltText().build());
    assertEquals(Optional.empty(), cleared.getAltText());
    assertEquals(List.of("beach"), mock.client().assets().retrieve(asset.getId()).getAutoTags());
  }

  /** Projects start with attachments off and no attachment uploader, and imported posts validate up to four attachment URLs. */
  @Test void postAttachmentsAreValidatedOnImportAndDefaultOffOnProjects() throws Exception {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    ProjectSettingsResource settings = mock.client().projects().retrieveSettings();
    assertEquals(Optional.empty(), settings.getAttachmentUploaderId());
    assertFalse(settings.getSettings().getDiscussions().getAttachments());

    ProjectSettingsResource enabled = mock.client().projects().updateSettings(ProjectSettingsUpdateParams.builder()
        .setSettings(ProjectSettingsValuesPatchParams.builder()
            .setDiscussions(DiscussionSettingsPatchParams.builder().setAttachments(true).build()).build()).build());
    assertTrue(enabled.getSettings().getDiscussions().getAttachments());
    assertEquals(Optional.empty(), enabled.getAttachmentUploaderId());

    java.time.Instant postedAt = java.time.Instant.ofEpochMilli(1_600_000_000_000L);
    DiscussionImportLineParams.Builder baseLine = DiscussionImportLineParams.builder()
        .setThread(DiscussionImportThreadParams.builder().setKey("post-1").build())
        .setAuthor(DiscussionImportAuthorParams.builder().setId("user-1").setName("Ada").build())
        .setBody("With photo")
        .setCreatedAt(postedAt);
    DiscussionImportResult result = mock.client().discussions().importPosts(DiscussionImportParams.builder()
        .setPosts(List.of(baseLine.setId("c1")
            .setAttachments(List.of(DiscussionImportAttachmentParams.of("https://example.com/photo.jpg"))).build()))
        .build());
    assertEquals(1, result.getImported());

    DiscussionPost post = mock.client().posts().list().getItems().get(0);
    assertEquals(List.of(), post.getAttachments());
    assertEquals(List.of(), mock.client().authors().export(post.getAuthor().getAuthorId()).getPosts().get(0).getAttachments());

    // More than 4 attachments is too big; a non-http(s) URL fails format validation.
    List<DiscussionImportAttachmentParams> five = List.of(
        DiscussionImportAttachmentParams.of("https://example.com/1.jpg"),
        DiscussionImportAttachmentParams.of("https://example.com/2.jpg"),
        DiscussionImportAttachmentParams.of("https://example.com/3.jpg"),
        DiscussionImportAttachmentParams.of("https://example.com/4.jpg"),
        DiscussionImportAttachmentParams.of("https://example.com/5.jpg"));
    ApiException tooMany = assertThrows(ApiException.class, () -> mock.client().discussions().importPosts(
        DiscussionImportParams.builder().setPosts(List.of(baseLine.setId("c2").setAttachments(five).build())).build()));
    assertIssue(JsonParser.parseString(tooMany.getBody().orElseThrow()).getAsJsonObject(), "posts.0.attachments", "validation/too-big");

    ApiException badUrl = assertThrows(ApiException.class, () -> mock.client().discussions().importPosts(
        DiscussionImportParams.builder().setPosts(List.of(baseLine.setId("c3")
            .setAttachments(List.of(DiscussionImportAttachmentParams.of("ftp://example.com/a.jpg"))).build())).build()));
    assertIssue(JsonParser.parseString(badUrl.getBody().orElseThrow()).getAsJsonObject(), "posts.0.attachments.0.url", "validation/invalid-format");
  }

  @Test void metadataMapTypesAndNullsAltTextSetVisibilityEventsAuthorLimitAndSearchCursors() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    mock.client().metadataFields().ensure(MetadataFieldsEnsureParams.builder()
        .setFields(List.of(
            MetadataFieldParams.builder().setId("count").setTitle("Count").setType(MetadataFieldType.NUMBER).build(),
            MetadataFieldParams.builder().setId("published").setTitle("Published").setType(MetadataFieldType.DATE).build(),
            MetadataFieldParams.builder().setId("source").setTitle("Source").setType(MetadataFieldType.URL).build(),
            MetadataFieldParams.builder().setId("featured").setTitle("Featured").setType(MetadataFieldType.BOOLEAN).build()))
        .build());

    java.util.Map<String, Object> validMeta = new java.util.LinkedHashMap<>();
    validMeta.put("count", 3);
    validMeta.put("published", "2026-05-01");
    validMeta.put("source", "https://example.com/item");
    validMeta.put("featured", true);
    validMeta.put("ignoredNull", null);
    Asset created = mock.client().assets().create(kept("photo.png")
        .setMetadata(validMeta)
        .setAltText("  Red barn  ")
        .setAuthorId("author-1")
        .build());
    assertEquals(Optional.of("Red barn"), created.getAltText());
    assertEquals(3L, created.getMetadata().get("count"));
    assertFalse(created.getMetadata().containsKey("ignoredNull"));

    Asset textAsset = mock.client().text().classify(TextClassifyParams.builder()
        .setText("hello world")
        .setAltText("Greeting text")
        .setMetadata(java.util.Map.of("count", 1))
        .build());
    assertEquals(Optional.of("Greeting text"), textAsset.getAltText());
    assertEquals(1L, textAsset.getMetadata().get("count"));

    // Declared field types are enforced across create, update, and batch.
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST, assertThrows(BadRequestException.class, () -> mock.client().assets().create(
        kept("bad.png").setMetadata(java.util.Map.of("count", "three")).build())).getCode());
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST, assertThrows(BadRequestException.class, () -> mock.client().assets().update(
        created.getId(), AssetUpdateParams.builder().setMetadata(java.util.Map.of("source", "not-a-url")).build())).getCode());
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST, assertThrows(BadRequestException.class, () -> mock.client().assets().update(
        created.getId(), AssetUpdateParams.builder().setMetadata(java.util.Map.of("published", "not-a-date")).build())).getCode());

    // Batch update-metadata sends explicit nulls cleanly and removes those keys.
    java.util.Map<String, Object> removeCount = new java.util.LinkedHashMap<>();
    removeCount.put("count", null);
    removeCount.put("featured", false);
    mock.client().assets().batch(AssetBatchParams.builder()
        .setAssetIds(List.of(created.getId()))
        .setOperation(AssetBatchOperation.UPDATE_METADATA)
        .setMetadata(removeCount)
        .build());
    Asset afterBatchMeta = mock.client().assets().retrieve(created.getId());
    assertFalse(afterBatchMeta.getMetadata().containsKey("count"));
    assertEquals(false, afterBatchMeta.getMetadata().get("featured"));

    // Batch set-visibility updates asset visibility.
    mock.client().assets().batch(AssetBatchParams.builder()
        .setAssetIds(List.of(created.getId(), textAsset.getId()))
        .setOperation(AssetBatchOperation.SET_VISIBILITY)
        .setVisibility(Visibility.PUBLIC)
        .build());
    assertSame(Visibility.PUBLIC, mock.client().assets().retrieve(created.getId()).getVisibility());
    assertSame(Visibility.PUBLIC, mock.client().assets().retrieve(textAsset.getId()).getVisibility());

    // events().list defaults to since=0 when both cursor and since are omitted.
    EventsPage feed = mock.client().events().list();
    assertFalse(feed.getItems().isEmpty());

    // authors().listSignals accepts pageSize parameter and rejects out-of-range page sizes.
    assertEquals(List.of(), mock.client().authors().listSignals("author-1", AuthorListSignalsParams.builder().setPageSize(10).build()).getItems());
    assertEquals("10", mock.requests().get(mock.requests().size() - 1).query().get("pageSize"));
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST, assertThrows(BadRequestException.class, () -> mock.client().authors().listSignals(
        "author-1", AuthorListSignalsParams.builder().setPageSize(101).build())).getCode());

    // assets().search supports cursor pagination and reports nextCursor / hasMore.
    Asset third = mock.client().assets().create(kept("photo-2.png").build());
    AssetSearchResponse page1 = mock.client().assets().search(AssetSearchParams.builder().setQuery("photo").setPageSize(1).build());
    assertEquals(1, page1.getItems().size());
    assertTrue(page1.getHasMore());
    String nextCursor = page1.getNextCursor().orElseThrow();
    AssetSearchResponse page2 = mock.client().assets().search(AssetSearchParams.builder().setQuery("photo").setPageSize(1).setCursor(nextCursor).build());
    assertEquals(1, page2.getItems().size());
    assertFalse(page2.getHasMore());
    assertTrue(page2.getNextCursor().isEmpty());
    assertNotEquals(page1.getItems().get(0).getAsset().getId(), page2.getItems().get(0).getAsset().getId());
    assertTrue(List.of(created.getId(), third.getId()).contains(page2.getItems().get(0).getAsset().getId()));
  }

  @Test void searchFiltersByDecision() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic().moderate(input -> {
      if (input.asset().getName().startsWith("pending")) return MockDecision.of("pending");
      return MockDecision.of(input.asset().getName().startsWith("blocked") ? "blocked" : "allowed");
    }));
    Asset allowed = mock.client().assets().classify(kept("allowed-item.png").build());
    Asset blocked = mock.client().assets().classify(kept("blocked-item.png").build());
    Asset pending = mock.client().assets().create(kept("pending-item.png").build());

    assertEquals(List.of(allowed.getId()), mock.client().assets().search(
        AssetSearchParams.builder().setQuery("item").setDecision(AssetModerationStatus.ALLOWED).build()).getItems().stream()
        .map(item -> item.getAsset().getId()).toList());
    assertEquals(List.of(blocked.getId()), mock.client().assets().search(
        AssetSearchParams.builder().setQuery("item").setDecision(AssetModerationStatus.BLOCKED).build()).getItems().stream()
        .map(item -> item.getAsset().getId()).toList());
    assertEquals(List.of(pending.getId()), mock.client().assets().search(
        AssetSearchParams.builder().setQuery("item").setDecision(AssetModerationStatus.PENDING).build()).getItems().stream()
        .map(item -> item.getAsset().getId()).toList());
  }

  @Test void authorsIteratePagesAcrossAllMatchingAuthors() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    for (String authorId : List.of("author-a", "author-b", "author-c")) {
      mock.client().assets().create(kept(authorId + ".png").setAuthorId(authorId).build());
    }
    List<String> iterated = new java.util.ArrayList<>();
    for (Author author : mock.client().authors().iterate(AuthorListParams.builder().setPageSize(2).build())) {
      iterated.add(author.getAuthorId());
    }
    assertEquals(List.of("author-c", "author-b", "author-a"), iterated);

    List<String> defaultIterated = new java.util.ArrayList<>();
    for (Author author : mock.client().authors().iterate()) {
      defaultIterated.add(author.getAuthorId());
    }
    assertEquals(iterated, defaultIterated);
  }

  @Test void privateThreadsKeepTheirMembersAndScopeCursors() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    CalmLensServerClient client = mock.client();
    DiscussionThread chat = client.threads().create(DiscussionThreadCreateParams.builder().setKey("chat")
        .setVisibility(DiscussionThreadVisibility.PRIVATE).setMembers(List.of("ada", "ben")).build());
    client.async().threads().create(DiscussionThreadCreateParams.builder().setKey("chat-2")
        .setVisibility(DiscussionThreadVisibility.PRIVATE).setMembers(List.of("ada")).build()).join();
    client.threads().create(DiscussionThreadCreateParams.builder().setKey("article").build());
    ConflictException taken = assertThrows(ConflictException.class,
        () -> client.threads().create(DiscussionThreadCreateParams.builder().setKey("chat").build()));
    assertEquals(ErrorCodes.THREAD_ALREADY_EXISTS, taken.getCode());
    assertEquals(chat.getId(), taken.getDetails().get("threadId"));

    assertEquals(java.util.Set.of("chat", "chat-2"), client.threads().list(DiscussionThreadListParams.builder()
        .setVisibility(DiscussionThreadVisibility.PRIVATE).build()).getItems().stream().map(DiscussionThread::getKey).collect(java.util.stream.Collectors.toSet()));
    String cursor = client.threads().list(DiscussionThreadListParams.builder().setMemberId("ada").setPageSize(1).build()).getNextCursor().orElseThrow();
    assertEquals(1, client.threads().list(DiscussionThreadListParams.builder().setMemberId("ada").setPageSize(1).setCursor(cursor).build()).getItems().size());
    for (DiscussionThreadListParams other : List.of(DiscussionThreadListParams.builder().setMemberId("ben").setCursor(cursor).build(),
        DiscussionThreadListParams.builder().setVisibility(DiscussionThreadVisibility.PRIVATE).setCursor(cursor).build()))
      assertEquals(ErrorCodes.CURSOR_INVALID, assertThrows(BadRequestException.class, () -> client.threads().list(other)).getCode());

    DiscussionThread updated = client.threads().update(chat.getId(),
        DiscussionThreadUpdateParams.builder().setMembers(List.of("cleo")).setRevision(1).build());
    assertEquals(List.of("cleo"), updated.getMembers());
    assertEquals(2, updated.getRevision());
    assertEquals(List.of(), client.threads().list(DiscussionThreadListParams.builder().setMemberId("ben").build()).getItems());

    client.discussions().importPosts(DiscussionImportParams.builder().setPosts(List.of(DiscussionImportLineParams.builder().setId("p1")
        .setThread(DiscussionImportThreadParams.builder().setKey("imported").build())
        .setAuthor(DiscussionImportAuthorParams.builder().setId("ada").setName("Ada").build())
        .setBody("Hello").setCreatedAt(java.time.Instant.ofEpochMilli(1_699_000_000_000L)).build())).build());
    DiscussionThread imported = client.threads().list(DiscussionThreadListParams.builder().setKey("imported").build()).getItems().get(0);
    assertEquals(DiscussionThreadVisibility.PUBLIC, imported.getVisibility());
    assertEquals(List.of(), imported.getMembers());
    // A stale revision too: the thread being public is refused first.
    assertEquals(ErrorCodes.THREAD_NOT_PRIVATE, assertThrows(ConflictException.class, () -> client.threads().update(imported.getId(),
        DiscussionThreadUpdateParams.builder().setMembers(List.of("ada")).setRevision(9).build())).getCode());
  }

  @Test void discussionsRevisionConflictsFeaturedEventsAndMalformedAssetIds() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST,
        assertThrows(BadRequestException.class, () -> mock.client().assets().retrieve("not-a-valid-id")).getCode());
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST,
        assertThrows(BadRequestException.class, () -> mock.client().assets().decide("not-a-valid-id",
            AssetDecideParams.builder().setDecision(AssetModerationDecision.BLOCKED).setNote("Spam").build())).getCode());

    DiscussionImportResult imported = mock.client().discussions().importPosts(DiscussionImportParams.builder()
        .setPosts(List.of(DiscussionImportLineParams.builder()
            .setId("p-rev-1")
            .setThread(DiscussionImportThreadParams.builder().setKey("rev-article").setTitle("First").build())
            .setAuthor(DiscussionImportAuthorParams.builder().setId("u-rev-1").setName("Ada").build())
            .setBody("Hello")
            .setCreatedAt(java.time.Instant.ofEpochMilli(1_699_000_000_000L))
            .build()))
        .build());
    assertEquals(1, imported.getImported());

    DiscussionThread thread = mock.client().threads().list(DiscussionThreadListParams.builder().setKey("rev-article").build())
        .getItems().get(0);
    assertEquals(1, thread.getRevision());
    DiscussionPost post = mock.client().posts().list(DiscussionPostListParams.builder().setThreadId(thread.getId()).build())
        .getItems().get(0);
    assertEquals(1, post.getRevision());

    DiscussionPost featured = mock.client().posts().update(post.getId(),
        DiscussionPostUpdateParams.builder().setFeatured(true).setRevision(1).build());
    assertTrue(featured.getFeatured());
    assertEquals(2, featured.getRevision());
    assertEquals(ErrorCodes.POST_CHANGED, assertThrows(ConflictException.class, () -> mock.client().posts().update(post.getId(),
        DiscussionPostUpdateParams.builder().setFeatured(false).setRevision(1).build())).getCode());
    DiscussionPost unfeatured = mock.client().posts().update(post.getId(),
        DiscussionPostUpdateParams.builder().setFeatured(false).setRevision(2).build());
    assertFalse(unfeatured.getFeatured());
    assertEquals(3, unfeatured.getRevision());

    DiscussionThread updatedThread = mock.client().threads().update(thread.getId(),
        DiscussionThreadUpdateParams.builder().setTitle("Second").setRevision(1).build());
    assertEquals("Second", updatedThread.getTitle().orElseThrow());
    assertEquals(2, updatedThread.getRevision());
    assertEquals(ErrorCodes.THREAD_CHANGED, assertThrows(ConflictException.class, () -> mock.client().threads().update(thread.getId(),
        DiscussionThreadUpdateParams.builder().setTitle("Stale").setRevision(1).build())).getCode());

    List<Event> featuredEvents = mock.client().events().list(EventListParams.builder().setTypes(List.of(EventType.POST_FEATURED)).build()).getItems();
    List<Event> unfeaturedEvents = mock.client().events().list(EventListParams.builder().setTypes(List.of(EventType.POST_UNFEATURED)).build()).getItems();
    assertEquals(1, featuredEvents.size());
    assertEquals(EventType.POST_FEATURED, featuredEvents.get(0).getType());
    assertEquals(1, unfeaturedEvents.size());
    assertEquals(EventType.POST_UNFEATURED, unfeaturedEvents.get(0).getType());
  }

  @Test void bundleAggregatesChildDecisionsAndRegions() {
    java.util.function.Function<MockCalmLensServerClient.ModerationInput, MockDecision> moderate = input -> {
      if ("bad.png".equals(input.asset().getName())) {
        return MockDecision.of("blocked").flag("sexual", 0.91).region("DE", "purged", "de-netzwerk");
      }
      return MockDecision.of("allowed").region("DE", "limited", "de-soft");
    };

    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic().moderate(moderate));
    Asset bundle = mock.client().assets().create(AssetCreateParams.builder().setType(AssetCreateType.BUNDLE).setName("post").build());
    mock.client().assets().create(kept("ok.png").setParentId(bundle.getId()).build());
    mock.client().assets().create(kept("bad.png").setParentId(bundle.getId()).build());
    mock.client().assets().completeBundle(bundle.getId());

    Asset settled = mock.completeProcessing(bundle.getId());
    assertEquals(Optional.of(AssetModerationDecision.BLOCKED), decision(settled));
    assertEquals(List.of(ModerationCategory.SEXUAL), settled.getClassification().getModeration().getFlaggedCategories());
    List<RegionalDecision> regions = settled.getClassification().getModeration().getRegions();
    assertEquals(1, regions.size());
    assertEquals("DE", regions.get(0).getRegion().getValue());
    assertEquals(RegionalRestriction.PURGED, regions.get(0).getStatus());

    MockCalmLensServerClient autoMock = new MockCalmLensServerClient(deterministic().completeProcessing(true).moderate(moderate));
    Asset autoBundle = autoMock.client().assets().create(AssetCreateParams.builder().setType(AssetCreateType.BUNDLE).setName("post").build());
    autoMock.client().assets().create(kept("ok.png").setParentId(autoBundle.getId()).build());
    autoMock.client().assets().create(kept("bad.png").setParentId(autoBundle.getId()).build());
    Asset done = autoMock.client().assets().completeBundle(autoBundle.getId());
    assertEquals(Optional.of(AssetModerationDecision.BLOCKED), decision(done));
    assertEquals(List.of(ModerationCategory.SEXUAL), done.getClassification().getModeration().getFlaggedCategories());

    MockCalmLensServerClient reviewMock = new MockCalmLensServerClient(deterministic().moderate(input -> switch (input.asset().getName()) {
      case "sampled.png" -> MockDecision.of("allowed").pendingReview("sampled");
      case "uncertain-profanity.png" -> MockDecision.of("limited").pendingReview("uncertain", List.of("profanity"));
      case "uncertain-violence.png" -> MockDecision.of("limited").pendingReview("uncertain", List.of("violence"));
      default -> MockDecision.of("allowed");
    }));
    Asset sampledBundle = reviewMock.client().assets().create(AssetCreateParams.builder().setType(AssetCreateType.BUNDLE).setName("sampled").build());
    reviewMock.client().assets().create(kept("sampled.png").setParentId(sampledBundle.getId()).build());
    reviewMock.client().assets().create(kept("clean.png").setParentId(sampledBundle.getId()).build());
    reviewMock.client().assets().completeBundle(sampledBundle.getId());
    AssetPendingReview sampledReview = reviewMock.completeProcessing(sampledBundle.getId()).getClassification().getModeration().getPendingReview().orElseThrow();
    assertSame(PendingReviewReason.SAMPLED, sampledReview.getReason());
    assertEquals(List.of(), sampledReview.getUncertainCategories());

    Asset uncertainBundle = reviewMock.client().assets().create(AssetCreateParams.builder().setType(AssetCreateType.BUNDLE).setName("uncertain").build());
    reviewMock.client().assets().create(kept("sampled.png").setParentId(uncertainBundle.getId()).build());
    reviewMock.client().assets().create(kept("uncertain-profanity.png").setParentId(uncertainBundle.getId()).build());
    reviewMock.client().assets().create(kept("uncertain-violence.png").setParentId(uncertainBundle.getId()).build());
    reviewMock.client().assets().completeBundle(uncertainBundle.getId());
    Asset uncertainDone = reviewMock.completeProcessing(uncertainBundle.getId());
    assertEquals(Optional.of(AssetModerationDecision.LIMITED), decision(uncertainDone));
    AssetPendingReview uncertainReview = uncertainDone.getClassification().getModeration().getPendingReview().orElseThrow();
    assertSame(PendingReviewReason.UNCERTAIN, uncertainReview.getReason());
    assertEquals(List.of(ModerationCategory.VIOLENCE, ModerationCategory.PROFANITY), uncertainReview.getUncertainCategories());
  }

  @Test void cdnNormalizesLeadingAtInLens() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic().now(() -> 1_700_000_000_000L));
    String bare = mock.client().cdn().getAssetUrl(CdnRequestParams.builder().setAssetId("ast_1").setLens("thumb").build());
    String atUrl = mock.client().cdn().getAssetUrl(CdnRequestParams.builder().setAssetId("ast_1").setLens("@thumb").build());
    assertEquals(bare, atUrl);
    assertTrue(bare.endsWith("/rendered/@thumb"));

    SignedAssetUrl bareSigned = mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId("ast_1").setLens("thumb").setExpiresIn(60).build());
    SignedAssetUrl atSigned = mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId("ast_1").setLens("@thumb").setExpiresIn(60).build());
    assertEquals(bareSigned.getUrl(), atSigned.getUrl());

    for (String bad : List.of("@", "")) {
      assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(InvalidArgumentException.class,
          () -> mock.client().cdn().getAssetUrl(CdnRequestParams.builder().setAssetId("ast_1").setLens(bad).build())).getCode());
      assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, assertThrows(InvalidArgumentException.class,
          () -> mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId("ast_1").setLens(bad).build())).getCode());
    }
  }

  @Test void threadsListKeysImportThreadStatusAndEventResourceKinds() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    java.time.Instant postedAt = java.time.Instant.ofEpochMilli(1_700_000_000_000L);
    DiscussionImportAuthorParams author = DiscussionImportAuthorParams.builder().setId("u1").setName("A").build();
    mock.client().discussions().importPosts(DiscussionImportParams.builder().setPosts(List.of(
        DiscussionImportLineParams.builder().setId("p1")
            .setThread(DiscussionImportThreadParams.builder().setKey("alpha").setStatus(DiscussionThreadStatus.CLOSED).build())
            .setAuthor(author).setBody("one").setCreatedAt(postedAt).build(),
        DiscussionImportLineParams.builder().setId("p2")
            .setThread(DiscussionImportThreadParams.builder().setKey("beta").build())
            .setAuthor(author).setBody("two").setCreatedAt(postedAt.plusSeconds(1)).build(),
        DiscussionImportLineParams.builder().setId("p3")
            .setThread(DiscussionImportThreadParams.builder().setKey("gamma").setStatus(DiscussionThreadStatus.OPEN).build())
            .setAuthor(author).setBody("three").setCreatedAt(postedAt.plusSeconds(2)).build())).build());

    DiscussionThreadPage page = mock.client().threads().list(DiscussionThreadListParams.builder().setKeys(List.of("alpha", "gamma")).build());
    java.util.Map<String, DiscussionThreadStatus> got = new java.util.HashMap<>();
    page.getItems().forEach(t -> got.put(t.getKey(), t.getStatus()));
    assertEquals(java.util.Map.of("alpha", DiscussionThreadStatus.CLOSED, "gamma", DiscussionThreadStatus.OPEN), got);
    MockCalmLensServerClient.Request last = mock.requests().get(mock.requests().size() - 1);
    assertEquals(java.util.Map.of("keys", "alpha,gamma"), last.query());
    assertEquals("post", EventResourceKind.POST.getValue());
    assertEquals("thread", EventResourceKind.THREAD.getValue());
  }

  @Test void plaintextDocumentServesRenderedUtf8WithoutModelRenderedField() throws Exception {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset note = mock.client().assets().classify(AssetCreateParams.builder()
        .setName("note.md")
        .setContent(Content.text("Hello, world!").withMimeType("text/markdown; charset=iso-8859-1"))
        .setProcessingOptions(ProcessingOptionsParams.builder().setRetainContent(true).build())
        .setVisibility(Visibility.PRIVATE)
        .build());
    assertEquals(AssetType.PLAINTEXT_DOCUMENT, note.getType());
    assertEquals(Optional.empty(), note.getContent().getRendered());

    SignedAssetUrl signed = mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder()
        .setAssetId(note.getId())
        .setResource(CdnResource.RENDERED)
        .build());
    try (CdnResponse fetched = mock.fetchCdn(signed.getUrl())) {
      assertEquals(200, fetched.getStatus());
      assertEquals("text/markdown; charset=utf-8", fetched.getHeader("Content-Type"));
      assertEquals("Hello, world!", new String(fetched.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8));
    }

    Asset publicNote = mock.client().assets().classify(AssetCreateParams.builder()
        .setName("public.txt")
        .setContent(Content.text("Public note"))
        .setProcessingOptions(ProcessingOptionsParams.builder().setRetainContent(true).build())
        .setVisibility(Visibility.PUBLIC)
        .build());
    try (CdnResponse served = mock.client().cdn().serve(CdnRequestParams.builder()
        .setAssetId(publicNote.getId())
        .setResource(CdnResource.RENDERED)
        .build())) {
      assertEquals(200, served.getStatus());
      assertEquals("text/plain; charset=utf-8", served.getHeader("Content-Type"));
      assertEquals("Public note", new String(served.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8));
    }

    try (CdnResponse rejected = mock.client().cdn().serve(CdnRequestParams.builder()
        .setAssetId(publicNote.getId())
        .setResource(CdnResource.RENDERED)
        .setTransform("width=10")
        .build())) {
      assertEquals(400, rejected.getStatus());
      assertEquals(ErrorCodes.TRANSFORM_INVALID, JsonParser.parseString(
          new String(rejected.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8))
          .getAsJsonObject().get("code").getAsString());
    }

    try (CdnResponse preview = mock.client().cdn().serve(CdnRequestParams.builder()
        .setAssetId(publicNote.getId())
        .setResource(CdnResource.PREVIEW)
        .build())) {
      assertEquals(404, preview.getStatus());
      assertEquals(ErrorCodes.ASSET_NO_RENDERED_VERSION, JsonParser.parseString(
          new String(preview.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8))
          .getAsJsonObject().get("code").getAsString());
    }
  }
}
