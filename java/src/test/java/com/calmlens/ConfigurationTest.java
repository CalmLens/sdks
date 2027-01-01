package com.calmlens;

import static org.junit.jupiter.api.Assertions.*;

import com.calmlens.exception.CalmLensException;
import com.calmlens.exception.ConfigurationException;
import com.calmlens.exception.InvalidArgumentException;
import com.calmlens.internal.Json;
import com.calmlens.models.*;
import com.calmlens.params.*;
import com.calmlens.testing.MockCalmLensServerClient;
import com.calmlens.testing.MockCalmLensServerClient.Options;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;

/** Client setup, the typed builders, which the shared fixtures bypass by decoding options, and what the mock keeps. */
class ConfigurationTest {
  private static MockCalmLensServerClient mock() {
    AtomicInteger ids = new AtomicInteger();
    AtomicLong clock = new AtomicLong(1_700_000_000_000L);
    return new MockCalmLensServerClient(new Options()
        .createId(prefix -> prefix + "_" + String.format("%020d", ids.incrementAndGet())).now(() -> clock.addAndGet(1000)));
  }

  private static JsonObject lastBody(MockCalmLensServerClient mock) {
    List<MockCalmLensServerClient.Request> requests = mock.requests();
    return JsonParser.parseString(requests.get(requests.size() - 1).bodyText()).getAsJsonObject();
  }

  /** A project uploader. */
  private static UploaderParams.Builder uploader(String key, String name) {
    return UploaderParams.builder().setKey(key).setName(name);
  }

  private static List<Uploader> ensure(MockCalmLensServerClient mock, UploaderParams.Builder... uploaders) {
    List<UploaderParams> params = new ArrayList<>();
    for (UploaderParams.Builder builder : uploaders) params.add(builder.build());
    return mock.client().uploaders().ensure(params).getUploaders();
  }

  private static MetadataFieldParams field(String id, String title, String description, MetadataFieldIcon icon, String color) {
    return MetadataFieldParams.builder().setId(id).setTitle(title).setDescription(description).setType(MetadataFieldType.STRING)
        .setIcon(icon).setColor(color).build();
  }

  /** The fields as JSON: params as they are sent, models as the API returned them. */
  private static List<JsonElement> fieldsJson(List<?> fields) {
    List<JsonElement> json = new ArrayList<>();
    for (Object field : fields)
      json.add(field instanceof MetadataField model ? model.getRawJsonObject() : Json.GSON.toJsonTree(field));
    return json;
  }

  /** One request as a custom transport received it, with its body read. */
  private record Captured(Transport.Request request, String body) {}

  /** A transport that records each request and answers with a completed asset. */
  private static Transport capturing(List<Captured> sent) {
    return request -> {
      String body = null;
      if (request.body() != null) try (InputStream in = request.body().open()) { body = new String(in.readAllBytes(), StandardCharsets.UTF_8); }
      sent.add(new Captured(request, body));
      return Fixtures.json(200, Fixtures.assetJson("asset-1", "completed", "allowed"));
    };
  }

  private static String header(Transport.Request request, String name) {
    for (Map.Entry<String, String> entry : request.headers().entrySet()) if (entry.getKey().equalsIgnoreCase(name)) return entry.getValue();
    return null;
  }

  @Test void anApiKeyOutsidePrintableAsciiIsRefusedBeforeAnyRequest() {
    for (String key : List.of("kéy", "key\u007f", "key\u0000"))
      assertEquals(ErrorCodes.SDK_INVALID_CONFIG, assertThrows(CalmLensException.class, () -> new CalmLensServerClient(key, "project-1")).getCode());
  }

  @Test void buildRefusesAMissingApiKeyOrProject() {
    List<CalmLensServerClient.Builder> incomplete = List.of(CalmLensServerClient.builder(), CalmLensServerClient.builder().apiKey("key"),
        CalmLensServerClient.builder().projectId("project-1"), CalmLensServerClient.builder().apiKey(" ").projectId("project-1"),
        CalmLensServerClient.builder().apiKey("key").projectId(""));
    for (CalmLensServerClient.Builder builder : incomplete)
      assertEquals(ErrorCodes.SDK_INVALID_CONFIG, assertThrows(ConfigurationException.class, builder::build, builder.toString()).getCode());
  }

  @Test void fromEnvReadsTheApiKeyProjectAndBaseUrlFromSystemProperties() {
    Map<String, String> settings = Map.of("calmlens.apiKey", "prop-key", "calmlens.projectId", "prop-project", "calmlens.baseUrl", "http://localhost:6110/v1");
    Map<String, String> previous = new java.util.HashMap<>();
    settings.keySet().forEach(name -> previous.put(name, System.getProperty(name)));
    try {
      settings.forEach(System::setProperty);
      List<Captured> sent = new ArrayList<>();
      CalmLensServerClient client = CalmLensServerClient.builder().fromEnv().transport(capturing(sent)).build();
      assertEquals("prop-project", client.getProjectId());
      assertEquals("http://localhost:6110/v1", client.getBaseUrl());
      client.assets().retrieve("asset-1");
      assertEquals("http://localhost:6110/v1/assets/asset-1", sent.get(0).request().uri().toString());
      assertEquals("prop-key", header(sent.get(0).request(), "X-Api-Key"));
    } finally {
      previous.forEach((name, value) -> { if (value == null) System.clearProperty(name); else System.setProperty(name, value); });
    }
  }

  @Test void appInfoIsAppendedToTheUserAgent() {
    List<Captured> sent = new ArrayList<>();
    CalmLensServerClient.builder().apiKey("key").projectId("project-1").appInfo("acme-plugin", "1.2.3", "https://acme.example")
        .transport(capturing(sent)).build().assets().retrieve("asset-1");
    CalmLensServerClient.builder().apiKey("key").projectId("project-1").appInfo("acme-plugin", null, null)
        .transport(capturing(sent)).build().assets().retrieve("asset-1");
    String sdk = "calmlens-java/" + CalmLensServerClient.VERSION + " (java/" + Runtime.version() + ")";
    assertEquals(sdk + " acme-plugin/1.2.3 (https://acme.example)", header(sent.get(0).request(), "User-Agent"));
    assertEquals(sdk + " acme-plugin", header(sent.get(1).request(), "User-Agent"));
  }

  @Test void requestOptionHeadersAreSentButSdkHeadersAreRefused() {
    List<Captured> sent = new ArrayList<>();
    CalmLensServerClient client = CalmLensServerClient.builder().apiKey("key").projectId("project-1").transport(capturing(sent)).build();
    client.assets().retrieve("asset-1", RequestOptions.builder().putHeader("X-Trace-Id", "trace-7").build());
    assertEquals("trace-7", header(sent.get(0).request(), "X-Trace-Id"));
    assertEquals("key", header(sent.get(0).request(), "X-Api-Key"));
    for (String name : List.of("X-Api-Key", "Idempotency-Key", "Content-Type")) {
      RequestOptions options = RequestOptions.builder().putHeader(name, "value").build();
      assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT,
          assertThrows(InvalidArgumentException.class, () -> client.assets().retrieve("asset-1", options), name).getCode());
    }
    assertEquals(1, sent.size());
  }

  @Test void extraQueryAndBodyAreMergedIntoTheRequest() {
    List<Captured> sent = new ArrayList<>();
    CalmLensServerClient client = CalmLensServerClient.builder().apiKey("key").projectId("project-1").transport(capturing(sent)).build();
    client.assets().update("asset-1", AssetUpdateParams.builder().setName("renamed").build(),
        RequestOptions.builder().putExtraQuery("trace", "on").putExtraBody("beta", true).build());
    Transport.Request request = sent.get(0).request();
    assertEquals("/v1/assets/asset-1", request.uri().getRawPath());
    assertEquals("trace=on", request.uri().getRawQuery());
    assertEquals(JsonParser.parseString("{\"name\":\"renamed\",\"beta\":true}"), JsonParser.parseString(sent.get(0).body()));
  }

  @Test void anUnknownLogLevelIsRefused() {
    assertEquals(ErrorCodes.SDK_INVALID_CONFIG, assertThrows(ConfigurationException.class,
        () -> CalmLensServerClient.builder().apiKey("key").projectId("project-1").logLevel("loud").build()).getCode());
  }

  @Test void everyUploaderSetterReachesTheStoredUploader() {
    MockCalmLensServerClient mock = mock();
    ProcessingOptionsParams processing = ProcessingOptionsParams.builder().setRetainContent(true).build();
    Uploader uploader = ensure(mock, uploader("form", "Form")
        .setRevision(0).setAccess(UploaderAccess.ANYONE).setEnabled(false).setAllowedContentTypes(List.of("image/*", "image/*")).setMaxSizeInBytes(5_000_000_000L)
        .setByType(Map.of("video", UploaderTypeSettingsParams.builder().setMaxSizeInBytes(6_000_000_000L).build(), "audio", UploaderTypeSettingsParams.builder().build()))
        .setFolderId("fldr_1").setPolicyId("pol_1").setVisibility(Visibility.PUBLIC).setProcessingOptions(processing)
        .setRevealDecision(true).setDailyUploadLimit(20)).get(0);
    assertEquals("form", uploader.getKey());
    assertEquals(1, uploader.getRevision());
    assertEquals("Form", uploader.getName());
    assertEquals(UploaderAccess.ANYONE, uploader.getAccess());
    assertFalse(uploader.getEnabled());
    assertEquals(List.of("image/*"), uploader.getAllowedContentTypes().orElseThrow());
    assertEquals(5_000_000_000L, uploader.getMaxSizeInBytes().orElseThrow());
    assertEquals(java.util.Set.of("video"), uploader.getByType().orElseThrow().keySet());
    assertEquals(6_000_000_000L, uploader.getByType().orElseThrow().get("video").getMaxSizeInBytes().orElseThrow());
    assertEquals("fldr_1", uploader.getFolderId().orElseThrow());
    assertEquals("pol_1", uploader.getPolicyId().orElseThrow());
    assertEquals(Visibility.PUBLIC, uploader.getVisibility());
    assertEquals(Json.GSON.toJsonTree(processing), uploader.getProcessingOptions().orElseThrow().getRawJsonObject());
    assertTrue(uploader.getRevealDecision());
    assertEquals(20, uploader.getDailyUploadLimit().orElseThrow());
  }

  @Test void anUploadersSettingsByTypeAreReplacedWholeAndCleared() {
    MockCalmLensServerClient mock = mock();
    UploaderTypeSettingsParams one = UploaderTypeSettingsParams.builder().setMaxSizeInBytes(1L).build();
    UploaderTypeSettingsParams two = UploaderTypeSettingsParams.builder().setMaxSizeInBytes(2L).build();
    Map<String, UploaderTypeSettingsParams> imageFirst = new java.util.LinkedHashMap<>(), videoFirst = new java.util.LinkedHashMap<>();
    imageFirst.put("image", one);
    imageFirst.put("video", two);
    videoFirst.put("video", two);
    videoFirst.put("image", one);
    String id = ensure(mock, uploader("media", "Media").setByType(imageFirst)).get(0).getId();
    assertEquals(1, ensure(mock, uploader("media", "Media").setByType(videoFirst)).get(0).getRevision());

    Uploader renamed = mock.client().uploaders().update(id, UploaderUpdateParams.builder().setName("Files").build());
    assertEquals(java.util.Set.of("image", "video"), renamed.getByType().orElseThrow().keySet());
    Uploader replaced = mock.client().uploaders().update(id, UploaderUpdateParams.builder().setByType(Map.of("audio", one)).build());
    assertEquals(java.util.Set.of("audio"), replaced.getByType().orElseThrow().keySet());
    Uploader cleared = mock.client().uploaders().update(id, UploaderUpdateParams.builder().clearByType().build());
    assertEquals(java.util.Optional.empty(), cleared.getByType());
  }

  @Test void anUploadIsHeldToItsTypesSizeLimit() {
    MockCalmLensServerClient mock = mock();
    String id = ensure(mock, uploader("documents", "Documents").setMaxSizeInBytes(100L).setByType(Map.of(
        "plaintext-document", UploaderTypeSettingsParams.builder().setMaxSizeInBytes(4L).build(),
        "multimedia-document", UploaderTypeSettingsParams.builder().setMaxSizeInBytes(6L).build()))).get(0).getId();
    Map<String, Integer> limits = Map.of("application/json", 4, "Application/JSON; charset=utf-8", 4, "application/ld+json", 4, "application/msword", 6);
    assertAll(limits.entrySet().stream().map(entry -> () -> {
      String type = entry.getKey();
      mock.client().assets().create(upload(id, type, entry.getValue()));
      CalmLensException refused = assertThrows(CalmLensException.class, () -> mock.client().assets().create(upload(id, type, entry.getValue() + 1)), type);
      assertEquals(ErrorCodes.UPLOAD_TOO_LARGE, refused.getCode());
    }));
    mock.client().assets().create(upload(id, "image/png", 100));
  }

  @Test void anUploaderTakesAndLimitsFileTypesOfEveryKind() {
    MockCalmLensServerClient mock = mock();
    String id = ensure(mock, uploader("files", "Files").setAllowedContentTypes(List.of("image", ".pdf")).setByType(Map.of(
        "multimedia-document", UploaderTypeSettingsParams.builder().setMaxSizeInBytes(9L).build(),
        ".pdf", UploaderTypeSettingsParams.builder().setMaxSizeInBytes(4L).build()))).get(0).getId();
    mock.client().assets().create(upload(id, "image/png", 20));
    mock.client().assets().create(upload(id, "application/pdf", 4));
    CalmLensException tooLarge = assertThrows(CalmLensException.class, () -> mock.client().assets().create(upload(id, "application/pdf", 5)));
    assertEquals(ErrorCodes.UPLOAD_TOO_LARGE, tooLarge.getCode());
    CalmLensException refused = assertThrows(CalmLensException.class, () -> mock.client().assets().create(
        upload(id, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 1)));
    assertEquals(ErrorCodes.UPLOAD_UNSUPPORTED_TYPE, refused.getCode());
  }

  @Test void listsAndSearchesTakeFileTypes() {
    MockCalmLensServerClient mock = mock();
    for (String type : List.of("image/png", "application/pdf", "text/plain"))
      mock.client().assets().create(AssetCreateParams.builder().setName("file").setContent(Content.bytes(new byte[1], type)).build());
    assertEquals(List.of("application/pdf", "image/png"), mock.client().assets().list(AssetListParams.builder().setAccept("image, .pdf").build())
        .getItems().stream().map(asset -> asset.getContent().getFormat().orElseThrow()).toList());
    assertEquals(List.of("application/pdf"), mock.client().assets().search(AssetSearchParams.builder().setQuery("file").setAccept(".pdf").build())
        .getItems().stream().map(match -> match.getAsset().getContent().getFormat().orElseThrow()).toList());
    CalmLensException invalid = assertThrows(CalmLensException.class,
        () -> mock.client().assets().list(AssetListParams.builder().setAccept("images").build()));
    assertEquals(ErrorCodes.VALIDATION_INVALID_REQUEST, invalid.getCode());
  }

  @Test void clientTokensTakeFileTypes() {
    CalmLensServerClient client = mock().client();
    for (String accept : List.of("image, video/mp4,.pdf", "IMAGE/*,.PDF")) client.clientTokens().sign(reading(accept));
    String tooMany = String.join(",", java.util.stream.IntStream.range(0, 21).mapToObj(index -> "image/x-" + index).toList());
    for (String accept : List.of("", "images", "image,.zip", "*/*", tooMany, "image/" + "x".repeat(500)))
      assertThrows(InvalidArgumentException.class, () -> client.clientTokens().sign(reading(accept)), accept);
  }

  private static ClientTokenSignParams reading(String accept) {
    return ClientTokenSignParams.builder().setRead(ClientTokenSignParams.ReadOptions.builder().setAccept(accept).build()).build();
  }

  private static AssetCreateParams upload(String uploaderId, String type, int size) {
    return AssetCreateParams.builder().setName("file").setContent(Content.bytes(new byte[size], type)).setUploaderId(uploaderId).build();
  }

  @Test void anUploaderReplacedWithoutAFieldReturnsItToItsDefault() {
    MockCalmLensServerClient mock = mock();
    ensure(mock, uploader("avatars", "Avatars").setFolderId("fldr_1").setRevealDecision(true));
    Uploader replaced = ensure(mock, uploader("avatars", "Avatars")).get(0);
    assertEquals(2, replaced.getRevision());
    assertEquals(java.util.Optional.empty(), replaced.getFolderId());
    assertFalse(replaced.getRevealDecision());
  }

  @Test void aClearedUploaderFieldIsSentAsNull() {
    MockCalmLensServerClient mock = mock();
    ensure(mock, uploader("avatars", "Avatars").clearFolderId());
    JsonObject sent = lastBody(mock).getAsJsonArray("uploaders").get(0).getAsJsonObject();
    assertTrue(sent.get("folderId").isJsonNull());
    assertFalse(sent.has("policyId"));
  }

  @Test void aRevisionConflictNamesTheUploaderAndItsRevision() {
    MockCalmLensServerClient mock = mock();
    ensure(mock, uploader("avatars", "Avatars"));
    CalmLensException conflict = assertThrows(CalmLensException.class, () -> ensure(mock, uploader("avatars", "Renamed").setRevision(5)));
    assertEquals(ErrorCodes.UPLOADER_REVISION_CONFLICT, conflict.getCode());
    assertEquals("avatars", conflict.getDetails().get("key"));
    assertEquals(1, ((Number) conflict.getDetails().get("revision")).intValue());
  }

  @Test void noUploaderIsSavedWhenALaterOneIsRefused() {
    MockCalmLensServerClient mock = mock();
    CalmLensException refused = assertThrows(CalmLensException.class,
        () -> ensure(mock, uploader("good", "Good"), uploader("open", "Open").setAccess(UploaderAccess.ANYONE)));
    assertEquals(ErrorCodes.UPLOADER_DAILY_LIMIT_REQUIRED, refused.getCode());
    assertEquals(List.of(), mock.client().uploaders().list().getItems());
  }

  @Test void iterateYieldsEveryUploaderOldestFirst() {
    MockCalmLensServerClient mock = mock();
    for (String key : List.of("first", "second", "third")) ensure(mock, uploader(key, key));
    List<String> keys = new ArrayList<>();
    mock.client().uploaders().iterate(UploaderListParams.builder().setPageSize(2).build()).forEach(uploader -> keys.add(uploader.getKey()));
    assertEquals(List.of("first", "second", "third"), keys);
    assertEquals("third", mock.client().uploaders().list(UploaderListParams.builder().setSort("-createdAt").build()).getItems().get(0).getKey());
  }

  @Test void updatingSettingsReplacesThemAndOnlyARealChangeTakesARevision() {
    MockCalmLensServerClient mock = mock();
    ProjectSettingsParams input = ProjectSettingsParams.builder()
        .setRetainContent(false).setBlockUnmoderatedAssets(false).setStoreSensitiveMetadata(true).setStreamingEnabled(true)
        .setAiMediaSearchEnabled(true).setRemoteUrlRule(RemoteUrlRuleParams.builder().setMode(RemoteUrlMode.ALLOW).setDomains(List.of("example.com")).build())
        .setHumanReview(HumanReviewSettingsParams.builder().setAllowedSamplePercent(1.5).setReviewMissingEvidence(true).build()).build();
    ProjectSettingsResource saved = mock.client().projects().replaceSettings(ProjectSettingsReplaceParams.builder().setSettings(input).setRevision(1)
        .setSearchIndexingBudgetUnits(120.0).build());
    assertEquals(120, lastBody(mock).get("searchIndexingBudgetUnits").getAsInt());
    assertEquals(2, saved.getRevision());
    assertTrue(saved.getAvatarUploaderId().isPresent());
    assertTrue(saved.getAttachmentUploaderId().isEmpty());
    assertFalse(saved.getSettings().getRetainContent());
    assertFalse(saved.getSettings().getBlockUnmoderatedAssets());
    assertTrue(saved.getSettings().getStoreSensitiveMetadata());
    assertTrue(saved.getSettings().getStreamingEnabled());
    assertTrue(saved.getSettings().getAiMediaSearchEnabled());
    assertEquals(RemoteUrlMode.ALLOW, saved.getSettings().getRemoteUrlRule().orElseThrow().getMode());
    assertEquals(List.of("example.com"), saved.getSettings().getRemoteUrlRule().orElseThrow().getDomains());
    var review = saved.getSettings().getHumanReview();
    assertEquals(List.of(1.5, 0.0, 0.0, true),
        List.of(review.getAllowedSamplePercent(), review.getRestrictedSamplePercent(), review.getUncertaintyMarginPercent(), review.getReviewMissingEvidence()));
    assertEquals(2, mock.client().projects().replaceSettings(ProjectSettingsReplaceParams.builder().setSettings(input).build()).getRevision());

    ProjectSettingsResource reset = mock.client().projects().replaceSettings(ProjectSettingsReplaceParams.builder()
        .setSettings(ProjectSettingsParams.builder().clearRemoteUrlRule().build()).build());
    assertTrue(lastBody(mock).getAsJsonObject("settings").get("remoteUrlRule").isJsonNull());
    assertEquals(3, reset.getRevision());
    assertTrue(reset.getSettings().getRetainContent());
    assertTrue(reset.getSettings().getBlockUnmoderatedAssets());
    assertEquals(java.util.Optional.empty(), reset.getSettings().getRemoteUrlRule());
    var cleared = reset.getSettings().getHumanReview();
    assertEquals(List.of(0.0, 0.0, 0.0, false),
        List.of(cleared.getAllowedSamplePercent(), cleared.getRestrictedSamplePercent(), cleared.getUncertaintyMarginPercent(), cleared.getReviewMissingEvidence()));
  }

  /** {@code projects().updateSettings} sends a JSON merge patch: only the settings it names change, and a cleared one is sent as null. */
  @Test void patchingSettingsChangesOnlyWhatItNames() {
    MockCalmLensServerClient mock = mock();
    mock.client().projects().replaceSettings(ProjectSettingsReplaceParams.builder().setSettings(ProjectSettingsParams.builder()
        .setStreamingEnabled(true).setRemoteUrlRule(RemoteUrlRuleParams.builder().setMode(RemoteUrlMode.ALLOW).setDomains(List.of("example.com")).build())
        .setHumanReview(HumanReviewSettingsParams.builder().setAllowedSamplePercent(1.5).setReviewMissingEvidence(true).build()).build()).build());
    ProjectSettingsResource patched = mock.client().projects().updateSettings(ProjectSettingsUpdateParams.builder().setRevision(2)
        .setSettings(ProjectSettingsValuesPatchParams.builder().setStoreSensitiveMetadata(true).clearRemoteUrlRule()
            .setHumanReview(HumanReviewSettingsPatchParams.builder().setRestrictedSamplePercent(4.0).build())
            .setHumanCheck(ProjectHumanCheck.ALWAYS).setNativeApps(true)
            .setDiscussions(DiscussionSettingsPatchParams.builder().setCloseAfterDays(14).build())
            .setTheme(SiteThemePatchParams.builder().setColorScheme(SiteColorScheme.DARK)
                .setDark(SiteThemePalettePatchParams.builder().setPrimary("#112233").build()).build())
            .build()).build());
    MockCalmLensServerClient.Request sent = mock.requests().get(mock.requests().size() - 1);
    assertEquals("PATCH", sent.method());
    assertEquals(JsonParser.parseString("{\"revision\":2,\"settings\":{\"storeSensitiveMetadata\":true,\"remoteUrlRule\":null,"
        + "\"humanReview\":{\"restrictedSamplePercent\":4.0},\"humanCheck\":\"always\",\"nativeApps\":true,"
        + "\"discussions\":{\"closeAfterDays\":14},\"theme\":{\"colorScheme\":\"dark\",\"dark\":{\"primary\":\"#112233\"}}}}"),
        lastBody(mock));
    assertEquals(3, patched.getRevision());
    assertTrue(patched.getSettings().getStoreSensitiveMetadata());
    assertTrue(patched.getSettings().getStreamingEnabled());
    assertEquals(java.util.Optional.empty(), patched.getSettings().getRemoteUrlRule());
    assertSame(ProjectHumanCheck.ALWAYS, patched.getSettings().getHumanCheck());
    assertTrue(patched.getSettings().getNativeApps());
    assertEquals(14, patched.getSettings().getDiscussions().getCloseAfterDays().orElseThrow());
    assertSame(SiteColorScheme.DARK, patched.getSettings().getTheme().getColorScheme());
    assertEquals("#112233", patched.getSettings().getTheme().getDark().getPrimary().orElseThrow());
    var review = patched.getSettings().getHumanReview();
    assertEquals(List.of(1.5, 4.0, true), List.of(review.getAllowedSamplePercent(), review.getRestrictedSamplePercent(), review.getReviewMissingEvidence()));
    // A stale revision is refused like a replace.
    assertEquals(ErrorCodes.PROJECT_SETTINGS_REVISION_CONFLICT, assertThrows(CalmLensException.class, () -> mock.client().projects().updateSettings(
        ProjectSettingsUpdateParams.builder().setRevision(2).setSettings(ProjectSettingsValuesPatchParams.builder().setStreamingEnabled(false).build()).build())).getCode());
  }

  /** The author rule and signals read with the API's defaults; an update merges onto them member by member, and null resets them. */
  @Test void patchingAuthorRulesAndSignalsMergesWithTheirDefaults() {
    MockCalmLensServerClient mock = mock();
    ProjectSettings initial = mock.client().projects().retrieveSettings().getSettings();
    AuthorRules rules = initial.getAuthorRules();
    assertEquals(List.of(false, 3, 30, AuthorRuleStatus.WATCHED, 7),
        List.of(rules.getEnabled(), rules.getStrikes(), rules.getWindowDays(), rules.getStatus(), rules.getDurationDays()));
    VelocitySignalRule velocity = initial.getAuthorSignals().getVelocity();
    assertEquals(List.of(false, 30, 10, AuthorSignalEffect.WATCH, 1),
        List.of(velocity.getEnabled(), velocity.getUploads(), velocity.getWindowMinutes(), velocity.getEffect(), velocity.getDurationDays()));
    RepetitionSignalRule repetition = initial.getAuthorSignals().getRepetition();
    assertEquals(List.of(true, 5, 24, false, AuthorSignalEffect.WATCH, 7),
        List.of(repetition.getEnabled(), repetition.getCopies(), repetition.getWindowHours(), repetition.getAcrossAuthors(), repetition.getEffect(), repetition.getDurationDays()));

    ProjectSettings patched = mock.client().projects().updateSettings(ProjectSettingsUpdateParams.builder()
        .setSettings(ProjectSettingsValuesPatchParams.builder()
            .setAuthorRules(AuthorRulesPatchParams.builder().setEnabled(true).setStrikes(2).setStatus(AuthorRuleStatus.SUSPENDED).build())
            .setAuthorSignals(AuthorSignalRulesPatchParams.builder()
                .setVelocity(VelocitySignalRulePatchParams.builder().setEnabled(true).setUploads(5).setEffect(AuthorSignalEffect.STRIKE).build()).build())
            .build()).build()).getSettings();
    assertEquals(JsonParser.parseString("{\"settings\":{\"authorRules\":{\"enabled\":true,\"strikes\":2,\"status\":\"suspended\"},"
        + "\"authorSignals\":{\"velocity\":{\"enabled\":true,\"uploads\":5,\"effect\":\"strike\"}}}}"), lastBody(mock));
    JsonObject expected = initial.getRawJsonObject();
    JsonObject expectedRules = expected.getAsJsonObject("authorRules");
    expectedRules.addProperty("enabled", true);
    expectedRules.addProperty("strikes", 2);
    expectedRules.addProperty("status", "suspended");
    JsonObject expectedVelocity = expected.getAsJsonObject("authorSignals").getAsJsonObject("velocity");
    expectedVelocity.addProperty("enabled", true);
    expectedVelocity.addProperty("uploads", 5);
    expectedVelocity.addProperty("effect", "strike");
    assertEquals(expected, patched.getRawJsonObject());

    // A whole rule in a replace replaces it; null in an update returns both settings to their defaults.
    ProjectSettings replaced = mock.client().projects().replaceSettings(ProjectSettingsReplaceParams.builder().setSettings(ProjectSettingsParams.builder()
        .setAuthorRules(AuthorRulesParams.builder().setEnabled(true).setStrikes(9).setWindowDays(60).setStatus(AuthorRuleStatus.SUSPENDED).setDurationDays(14).build())
        .build()).build()).getSettings();
    assertEquals(List.of(true, 9, 60, AuthorRuleStatus.SUSPENDED, 14), List.of(replaced.getAuthorRules().getEnabled(), replaced.getAuthorRules().getStrikes(),
        replaced.getAuthorRules().getWindowDays(), replaced.getAuthorRules().getStatus(), replaced.getAuthorRules().getDurationDays()));
    assertEquals(initial.getRawJsonObject().get("authorSignals"), replaced.getRawJsonObject().get("authorSignals"));
    mock.client().projects().updateSettings(ProjectSettingsUpdateParams.builder()
        .setSettings(ProjectSettingsValuesPatchParams.builder().setAuthorSignals(AuthorSignalRulesPatchParams.builder()
            .setRepetition(RepetitionSignalRulePatchParams.builder().setAcrossAuthors(true).build()).build()).build()).build());
    ProjectSettings cleared = mock.client().projects().updateSettings(ProjectSettingsUpdateParams.builder()
        .setSettings(ProjectSettingsValuesPatchParams.builder().clearAuthorRules().clearAuthorSignals().build()).build()).getSettings();
    assertEquals(JsonParser.parseString("{\"settings\":{\"authorRules\":null,\"authorSignals\":null}}"), lastBody(mock));
    assertEquals(initial.getRawJsonObject(), cleared.getRawJsonObject());
  }

  /** A policy keeps {@code review} on a category's action and on its rules. */
  @Test void aPolicyKeepsReview() {
    MockCalmLensServerClient mock = mock();
    Policy policy = mock.client().policies().create(PolicyCreateParams.builder().setName("Chat").setPresetId(PolicyPresetId.GENERAL_COMMUNITY).build());
    Map<String, PolicyCategorySettings> after = mock.client().policies().update(policy.getId(), PolicyUpdateParams.builder().setRevision(policy.getRevision())
        .setSettings(PolicySettingsPatchParams.builder().setCategorySettings(Map.of("spam",
            PolicyCategorySettingsPatchParams.builder().setReview(true).setRestrictions(List.of(com.calmlens.params.PolicyRuleParams.builder()
                .setWhen(List.of("spam-promotion")).setAction(PolicyAction.BLOCK).setReview(true).build())).build())).build()).build())
        .getSettings().getCategorySettings();
    assertEquals(java.util.Optional.of(true), after.get("spam").getReview());
    assertEquals(java.util.Optional.of(true), after.get("spam").getRestrictions().get(0).getReview());
    assertEquals(java.util.Optional.empty(), after.get("violence").getReview());
  }

  /** {@code policies().update} merges its settings: a category it names changes only the fields given, and spam is the ninth category. */
  @Test void updatingAPolicyMergesItsSettings() {
    MockCalmLensServerClient mock = mock();
    Policy policy = mock.client().policies().create(PolicyCreateParams.builder().setName("Chat").setPresetId(PolicyPresetId.GENERAL_COMMUNITY).build());
    Map<String, PolicyCategorySettings> before = policy.getSettings().getCategorySettings();
    assertSame(PolicyAction.ALLOW, before.get("profanity").getAction());
    Policy updated = mock.client().policies().update(policy.getId(), PolicyUpdateParams.builder().setRevision(policy.getRevision())
        .setSettings(PolicySettingsPatchParams.builder().setCategorySettings(Map.of("profanity",
            PolicyCategorySettingsPatchParams.builder().setAction(PolicyAction.BLOCK).build())).build()).build());
    assertEquals(JsonParser.parseString("{\"profanity\":{\"action\":\"block\"}}"), lastBody(mock).getAsJsonObject("settings").get("categorySettings"));
    Map<String, PolicyCategorySettings> after = updated.getSettings().getCategorySettings();
    assertSame(PolicyAction.BLOCK, after.get("profanity").getAction());
    // Profanity keeps its rules, and every other category is as it was.
    assertEquals(before.get("profanity").getAllowances().size(), after.get("profanity").getAllowances().size());
    for (String category : List.of("sexual", "violence", "self-harm", "harassment", "hate", "criminal-activity", "personal-information", "spam", "ai-safety"))
      assertSame(before.get(category).getAction(), after.get(category).getAction(), category);
    assertEquals(10, after.size());
  }

  @Test void metadataFieldsAreReplacedByIdAndKeepTheOthers() {
    MockCalmLensServerClient mock = mock();
    MetadataFieldParams order = field("orderId", "Order", null, MetadataFieldIcon.TAG, "#16a34a");
    mock.client().metadataFields().ensure(MetadataFieldsEnsureParams.builder()
        .setFields(List.of(field("userId", "User", null, MetadataFieldIcon.USER, "#2563eb"), order)).build());
    MetadataFieldParams renamed = field("userId", "Member", "Who posted", MetadataFieldIcon.USER, "#2563eb");
    MetadataFieldsResource saved = mock.client().metadataFields().ensure(MetadataFieldsEnsureParams.builder().setFields(List.of(renamed)).setRevision(2).build());
    assertEquals(3, saved.getRevision());
    assertEquals(fieldsJson(List.of(renamed, order)), fieldsJson(saved.getFields()));
    // The field set shares the settings' revision.
    assertEquals(3, mock.client().projects().retrieveSettings().getRevision());

    CalmLensException stale = assertThrows(CalmLensException.class,
        () -> mock.client().metadataFields().delete("userId", MetadataFieldsDeleteParams.builder().setRevision(2).build()));
    assertEquals(ErrorCodes.PROJECT_SETTINGS_REVISION_CONFLICT, stale.getCode());
    assertEquals(fieldsJson(List.of(renamed, order)), fieldsJson(mock.client().metadataFields().list().getFields()));

    mock.client().metadataFields().delete("userId", MetadataFieldsDeleteParams.builder().setRevision(3).build());
    assertEquals(Map.of("revision", "3"), mock.requests().get(mock.requests().size() - 1).query());
    assertEquals(fieldsJson(List.of(order)), fieldsJson(mock.client().metadataFields().list().getFields()));
  }

  @Test void uploadersAndMetadataFieldsSupportRetrieveCreateAndUpdate() {
    MockCalmLensServerClient mock = mock();
    Uploader createdUploader = mock.client().uploaders().create(UploaderCreateParams.builder()
        .setKey("uploads").setName("Uploads").setVisibility(Visibility.PUBLIC).build());
    assertEquals(1, createdUploader.getRevision());
    assertEquals(createdUploader.getId(), mock.client().uploaders().retrieve(createdUploader.getId()).getId());
    assertEquals(ErrorCodes.UPLOADER_KEY_TAKEN, assertThrows(CalmLensException.class,
        () -> mock.client().uploaders().create(UploaderCreateParams.builder().setKey("uploads").setName("Dup").build())).getCode());

    Uploader updatedUploader = mock.client().uploaders().update(createdUploader.getId(), UploaderUpdateParams.builder()
        .setRevision(1).setName("Public uploads").setMaxSizeInBytes(1024L).build());
    assertEquals(2, updatedUploader.getRevision());
    assertEquals("Public uploads", updatedUploader.getName());
    assertEquals(1024L, updatedUploader.getMaxSizeInBytes().orElseThrow());

    MetadataField field = mock.client().metadataFields().create(MetadataFieldCreateParams.builder()
        .setRevision(1).setId("score").setTitle("Score").setType(MetadataFieldType.NUMBER).build());
    assertSame(MetadataFieldIcon.TAG, field.getIcon());
    assertEquals("#64748b", field.getColor());
    assertEquals("Score", mock.client().metadataFields().retrieve("score").getTitle());
    assertEquals(ErrorCodes.METADATA_FIELD_ALREADY_EXISTS, assertThrows(CalmLensException.class,
        () -> mock.client().metadataFields().create(MetadataFieldCreateParams.builder()
            .setId("score").setTitle("Score").setType(MetadataFieldType.NUMBER).build())).getCode());

    MetadataField updatedField = mock.client().metadataFields().update("score", MetadataFieldUpdateParams.builder()
        .setRevision(2).setTitle("Rating").setDescription("Numeric rating").setIcon(MetadataFieldIcon.HASH).setColor("#2563eb").build());
    assertEquals("Rating", updatedField.getTitle());
    assertEquals("Numeric rating", updatedField.getDescription().orElseThrow());
    assertSame(MetadataFieldIcon.HASH, updatedField.getIcon());
    assertEquals("#2563eb", updatedField.getColor());
    assertEquals(3, mock.client().projects().retrieveSettings().getRevision());
  }

  @Test void retrieveUsageReturnsMonthlyAndYearlyTotals() throws Exception {
    long nowMs = java.time.Instant.parse("2026-10-15T12:00:00Z").toEpochMilli();
    MockCalmLensServerClient mock = new MockCalmLensServerClient(new MockCalmLensServerClient.Options().now(() -> nowMs));
    mock.client().text().classify(TextClassifyParams.builder().setText("hi").setName("note.txt").build());

    ProjectUsage month = mock.client().projects().retrieveUsage();
    assertSame(ProjectUsagePeriodKind.MONTH, month.getPeriod().getKind());
    assertEquals(java.time.Instant.parse("2026-10-01T00:00:00Z").toEpochMilli(), month.getPeriod().getStart());
    assertEquals(java.time.Instant.parse("2026-11-01T00:00:00Z").toEpochMilli() - 1, month.getPeriod().getEnd());
    assertEquals(nowMs, month.getUpdatedAt());
    ProjectUsageMeter textMeter = month.getMeters().stream()
        .filter(m -> m.getMeter() == UsageMeter.TEXT_CLASSIFICATION_TOKENS).findFirst().orElseThrow();
    assertEquals(1.0, textMeter.getQuantity());
    assertEquals("2026-10-15", textMeter.getDaily().get(0).getDate());
    assertEquals(1.0, textMeter.getDaily().get(0).getQuantity());

    ProjectUsage year = mock.client().projects().retrieveUsage(
        RetrieveProjectUsageOptions.builder().setPeriod(ProjectUsagePeriodKind.YEAR).build());
    assertSame(ProjectUsagePeriodKind.YEAR, year.getPeriod().getKind());
    assertEquals(java.time.Instant.parse("2025-10-15T00:00:00Z").toEpochMilli(), year.getPeriod().getStart());
    assertEquals(nowMs, year.getPeriod().getEnd());
  }
}
