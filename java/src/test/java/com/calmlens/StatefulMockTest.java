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

    mock.client().hashLists().delete(list.getId());
    assertEquals(ErrorCodes.HASH_LIST_ENTRY_NOT_FOUND, assertThrows(ApiException.class,
        () -> mock.client().hashLists().removeEntry(entry.getId())).getCode());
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

    JsonObject dict = raw(api, "POST", "/projects/project-1/assets", java.util.Map.of(), null, "{\"name\":\"x\",\"url\":\"https://example.com/\",\"metadata\":{\"a\":1}}");
    assertIssue(dict, "metadata", "validation/invalid-type");
    JsonObject options = raw(api, "POST", "/projects/project-1/assets", java.util.Map.of("contentType", "text/plain"), "content", "{\"name\":\"x\",\"metadata\":[{\"id\":\"a\"}]}");
    assertIssue(options, "metadata.0.value", "validation/invalid-value");
    // Schema checks come before the asset lookup.
    JsonObject update = raw(api, "PATCH", "/assets/asset_missing", java.util.Map.of(), null, "{\"metadata\":[{\"id\":7,\"value\":1}]}");
    assertEquals(400, update.get("status").getAsInt());
    assertIssue(update, "metadata.0.id", "validation/invalid-type");
    JsonObject name = raw(api, "PATCH", "/assets/asset_missing", java.util.Map.of(), null, "{\"name\":null}");
    assertIssue(name, "name", "validation/invalid-type");
  }

  /** Pages of a filtered feed keep their filters: a cursor sent without them would be refused. */
  @Test void eventPagesKeepTheirFiltersAndMalformedFiltersAreRefused() throws Exception {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    EventListParams.Builder uploads = EventListParams.builder().setTypes(List.of(EventType.ASSET_UPLOADED, EventType.ASSET_DELETED)).setPageSize(1);
    String start = mock.client().events().list(uploads.build()).getNextCursor();
    Asset first = mock.client().assets().classify(kept("first.png").build());
    Asset second = mock.client().assets().classify(kept("second.png").build());
    mock.client().assets().delete(first.getId());
    List<String> seen = new java.util.ArrayList<>();
    for (EventsPage page : mock.client().events().pages(uploads.setCursor(start).build()))
      page.getItems().forEach(event -> seen.add(event.getType().getValue() + " " + event.getResource().orElseThrow().getId()));
    assertEquals(List.of("asset.uploaded " + first.getId(), "asset.uploaded " + second.getId(), "asset.deleted " + first.getId()), seen);

    MockApi api = new MockApi("project-1", "https://api.calmlens.com/v1", "https://cdn.calmlens.com/v1", deterministic());
    // Like the API, the list's first refused type is the issue's path.
    for (String types : List.of("", "Asset.Uploaded", "uploaded"))
      assertIssue(raw(api, "GET", "/projects/project-1/events", java.util.Map.of("types", types), null, null), "types.0", "validation/invalid-value");
    assertIssue(raw(api, "GET", "/projects/project-1/events", java.util.Map.of("types", "asset.uploaded,"), null, null), "types.1", "validation/invalid-value");
    assertIssue(raw(api, "GET", "/projects/project-1/events", java.util.Map.of("assetId", "fldr_7Nc4Wq2Lm8Xt5Rk9Bv3P"), null, null),
        "assetId", "validation/invalid-format");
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
            .setFeatures(ProcessingFeaturesParams.builder().setStreaming(FeatureOptionsParams.of(true)).build()).build())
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
        assertEquals(200, embed.status(), asset.getName());
        assertEquals("text/html; charset=utf-8", embed.header("Content-Type"));
        assertTrue(new String(embed.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8).startsWith("<!doctype html>"));
      }
    }
    try (CdnResponse hls = mock.client().cdn().serve(CdnRequestParams.builder().setAssetId(audio.getId()).setResource(CdnResource.HLS).build())) {
      assertEquals(404, hls.status());
      assertEquals(ErrorCodes.ASSET_NO_RENDERED_VERSION, JsonParser.parseString(new String(hls.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8))
          .getAsJsonObject().get("code").getAsString());
    }
    // The mock transcribes nothing, so it serves no captions.
    try (CdnResponse captions = mock.client().cdn().serve(CdnRequestParams.builder().setAssetId(audio.getId()).setResource(CdnResource.CAPTIONS).build())) {
      assertEquals(404, captions.status());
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
      assertEquals(403, blocked.status());
    }
  }

  /** Only a URL signed for the original serves it; each URL ends in its resource and reads its asset's info. */
  @Test void onlyAUrlSignedForTheOriginalServesIt() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient();
    Asset asset = mock.client().assets().classify(kept("private.png").setVisibility(Visibility.PRIVATE).build());
    SignedAssetUrl original = mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId(asset.getId()).setResource(CdnResource.ORIGINAL).build());
    assertTrue(original.getUrl().endsWith("/original"));
    try (CdnResponse served = mock.fetchCdn(original.getUrl())) {
      assertEquals(200, served.status());
    }
    SignedAssetUrl rendered = mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId(asset.getId()).setResource(CdnResource.RENDERED).build());
    try (CdnResponse refused = mock.fetchCdn(rendered.getUrl().replaceFirst("/rendered$", "/original"))) {
      assertEquals(403, refused.status());
    }
    assertEquals(asset.getId(), mock.client().cdn().getAssetInfo(original.getUrl()).getId());
  }

  /** The mock's clock moves a second per reading, so a one-second grant has expired by its first use. */
  @Test void anExpiredGrantIsRefusedByEveryResourceAndTheInfo() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Asset asset = mock.client().assets().classify(kept("private.png").setVisibility(Visibility.PRIVATE).build());
    SignedAssetUrl signed = mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId(asset.getId()).setExpiresIn(1L).build());
    try (CdnResponse expired = mock.fetchCdn(signed.getUrl())) {
      assertEquals(403, expired.status());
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
        assertEquals(403, served.status(), resource.getValue());
        assertEquals("asset/not-available", JsonParser.parseString(new String(served.readAllBytes(1 << 16), java.nio.charset.StandardCharsets.UTF_8))
            .getAsJsonObject().get("code").getAsString(), resource.getValue());
      }
    }
    ApiException held = assertThrows(ApiException.class, () -> mock.client().assets().listTimeline(asset.getId(), null));
    assertEquals(ErrorCodes.ASSET_HELD, held.getCode());
    assertEquals(java.util.Map.of("hold", "safety"), held.getDetails());
    // A URL the client signs is refused like every other while the hold lasts.
    try (CdnResponse signed = mock.fetchCdn(mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId(asset.getId()).build()).getUrl())) {
      assertEquals(403, signed.status());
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

  /** Fix 19: a browser's upload through a token preset arrives like CalmLens receives it, with the token's rules. */
  @Test void aBrowserUploadThroughAPresetArrivesWithItsTokensRules() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Folder folder = mock.client().folders().create(FolderCreateParams.builder().setName("Avatars").build());
    UploadPreset preset = mock.client().uploadPresets().ensure(List.of(UploadPresetParams.builder().setKey("avatars").setName("Avatars")
        .setFolderId(folder.getId()).setAllowedOrigins(List.of("https://app.example")).build())).getUploadPresets().get(0);
    String token = mock.client().uploadTokens().sign(UploadTokenSignParams.builder().setUploadPresetId(preset.getId()).setExternalId("avatar-1").build()).getToken();
    MockCalmLensServerClient.BrowserUpload photo = MockCalmLensServerClient.BrowserUpload.of("me.png", PNG, "image/png").withOrigin("https://app.example");

    String start = mock.client().events().list().getNextCursor();
    Asset asset = mock.receiveBrowserUpload(preset.getId(), photo.withToken(token));
    assertEquals(Optional.of(preset.getId()), asset.getUploadPresetId());
    assertEquals(Optional.of("avatar-1"), asset.getExternalId());
    assertEquals(Optional.of(folder.getId()), asset.getFolderId());
    // The server sees it like any upload: stored and processed.
    assertEquals(asset.getId(), mock.client().assets().retrieveByExternalId("avatar-1").getId());
    Event uploaded = eventsAfter(mock, start).get(0);
    assertSame(EventType.ASSET_UPLOADED, uploaded.getType());
    assertEquals(asset.getId(), uploaded.getResource().orElseThrow().getId());

    // Each token uploads one asset, a token preset needs one, and only allowed pages may upload.
    assertEquals(ErrorCodes.UPLOAD_TOKEN_USED, assertThrows(ApiException.class, () -> mock.receiveBrowserUpload(preset.getId(), photo.withToken(token))).getCode());
    assertEquals(ErrorCodes.UPLOAD_PRESET_TOKEN_REQUIRED, assertThrows(ApiException.class, () -> mock.receiveBrowserUpload(preset.getId(), photo)).getCode());
    String fresh = mock.client().uploadTokens().sign(UploadTokenSignParams.builder().setUploadPresetId(preset.getId()).build()).getToken();
    assertEquals(ErrorCodes.UPLOAD_PRESET_ORIGIN_NOT_ALLOWED, assertThrows(ApiException.class,
        () -> mock.receiveBrowserUpload(preset.getId(), photo.withToken(fresh).withOrigin("https://other.example"))).getCode());
    // A token another key signed, or signed for another preset, is invalid; an expired one is expired.
    String foreign = CalmLensServerClient.builder().apiKey("another-key").projectId("project-1").build().uploadTokens()
        .sign(UploadTokenSignParams.builder().setUploadPresetId(preset.getId()).build()).getToken();
    assertEquals(ErrorCodes.UPLOAD_TOKEN_INVALID, assertThrows(ApiException.class, () -> mock.receiveBrowserUpload(preset.getId(), photo.withToken(foreign))).getCode());
    String expiring = mock.client().uploadTokens().sign(UploadTokenSignParams.builder().setUploadPresetId(preset.getId()).setExpiresIn(1).build()).getToken();
    assertEquals(ErrorCodes.UPLOAD_TOKEN_EXPIRED, assertThrows(ApiException.class, () -> mock.receiveBrowserUpload(preset.getId(), photo.withToken(expiring))).getCode());
    // A refused upload leaves its token unused.
    assertEquals(ErrorCodes.UPLOAD_UNSUPPORTED_TYPE, assertThrows(ApiException.class,
        () -> mock.receiveBrowserUpload(preset.getId(), MockCalmLensServerClient.BrowserUpload.of("x.exe", PNG, "application/x-msdownload").withOrigin("https://app.example").withToken(fresh))).getCode());
    assertEquals(Optional.empty(), mock.receiveBrowserUpload(preset.getId(), photo.withToken(fresh)).getExternalId());
  }

  /** A preset anyone may upload through takes a browser upload without a token. */
  @Test void aBrowserUploadNeedsNoTokenWhenAnyoneMayUpload() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    UploadPreset preset = mock.client().uploadPresets().ensure(List.of(UploadPresetParams.builder().setKey("open").setName("Open")
        .setAccess(UploadPresetAccess.ANYONE).setDailyUploadLimit(100).build())).getUploadPresets().get(0);
    Asset asset = mock.receiveBrowserUpload(preset.getId(), MockCalmLensServerClient.BrowserUpload.of("me.png", PNG, "image/png"));
    assertEquals(Optional.of(preset.getId()), asset.getUploadPresetId());
    assertEquals(ErrorCodes.UPLOAD_PRESET_NOT_FOUND, assertThrows(ApiException.class,
        () -> mock.receiveBrowserUpload("preset_00000000000000000000", MockCalmLensServerClient.BrowserUpload.of("me.png", PNG, "image/png"))).getCode());
  }

  @Test void aPresetWithoutAFolderKeepsTheUploadsOwn() {
    MockCalmLensServerClient mock = new MockCalmLensServerClient(deterministic());
    Folder folder = mock.client().folders().create(FolderCreateParams.builder().setName("Own").build());
    UploadPreset preset = mock.client().uploadPresets().ensure(List.of(
        UploadPresetParams.builder().setKey("plain").setName("Plain").build())).getUploadPresets().get(0);
    Asset asset = mock.client().assets().create(kept("own.png").setUploadPresetId(preset.getId()).setFolderId(folder.getId()).build());
    assertEquals(Optional.of(folder.getId()), asset.getFolderId());
    assertSame(Visibility.PRIVATE, asset.getVisibility());
  }

  @Test void aPresetSizeLimitChecksAMultipartUploadsDeclaredTotal() {
    long mib = 1 << 20;
    MockCalmLensServerClient mock = new MockCalmLensServerClient(builder().partSizeBytes(5 * mib), deterministic());
    UploadPreset preset = mock.client().uploadPresets().ensure(List.of(
        UploadPresetParams.builder().setKey("small").setName("Small").setMaxSizeInBytes(6 * mib).build())).getUploadPresets().get(0);
    ApiException refused = assertThrows(ApiException.class, () -> mock.client().assets().create(
        AssetCreateParams.builder().setName("clip.mp4").setContent(Content.bytes(new byte[(int) (11 * mib)], "video/mp4")).setUploadPresetId(preset.getId()).build()));
    assertEquals(ErrorCodes.UPLOAD_TOO_LARGE, refused.getCode());
    assertEquals("preset", refused.getDetails().get("source"));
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
}
