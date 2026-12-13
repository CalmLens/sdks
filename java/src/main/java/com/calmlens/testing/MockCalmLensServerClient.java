package com.calmlens.testing;

import com.calmlens.CalmLensServerClient;
import com.calmlens.CdnResponse;
import com.calmlens.RequestOptions;
import com.calmlens.ErrorCodes;
import com.calmlens.Transport;
import com.calmlens.exception.*;
import com.calmlens.internal.ClientAccess;
import com.calmlens.internal.Json;
import com.calmlens.internal.UploadForm;
import com.calmlens.models.*;
import com.calmlens.params.*;

import com.google.gson.JsonArray;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.SortedMap;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;
import java.util.function.LongSupplier;

/**
 * An offline client for tests. {@link #client} is a real {@link CalmLensServerClient} (validation,
 * encoding, retries, error mapping) whose transport answers from an in-memory API, and records
 * every request it receives.
 *
 * <p>The in-memory API keeps assets, folders, authors, platform settings with comment threads, comments and readers, custom domains, hash lists, policies, lenses, events and content: uploads create assets you can
 * retrieve, list (RSQL filters such as {@code classification.moderation.decision==blocked} or
 * {@code folderId==...}, {@code sort} and cursor paging), search, update, move and delete, and the CDN serves their
 * stored bytes. The project starts on the organisation's own General preset policy; presets have one release whose
 * settings give every category its default action and no rules, and policies never decide uploads. It does not classify content: {@link Options#moderate} decides each upload from the
 * asset, its content and why it is moderated, with a status or a {@link MockDecision}. Without it,
 * queued uploads ({@code assets.create}) and retries stay {@code pending} until {@link
 * #completeProcessing}, and {@code assets.classify} and {@code text.classify} are {@code allowed}.
 * Like the pipeline, a finished upload records {@code asset.uploaded}, then {@code asset.classified}
 * and the automated {@code asset.<status>} (or {@code asset.failed}). Finished processing removes
 * the content unless the upload sets {@code retainContent}, and {@code purged} always
 * removes it. {@link #decide} changes an asset's status as a reviewer would. Errors use the API's
 * codes, statuses and body, every response has an {@code X-Request-Id}, and idempotency keys replay
 * the first response.
 *
 * <pre>{@code
 * var mock = new MockCalmLensServerClient(new MockCalmLensServerClient.Options().moderate(input ->
 *     "threat.txt".equals(input.asset().getName())
 *         ? MockDecision.of("blocked").flag("violence", 0.92, Map.of("violence-threat", 0.9))
 *         : MockDecision.of(input.queued() && input.trigger() != MockCalmLensServerClient.Trigger.COMPLETE ? "pending" : "allowed")));
 * Asset asset = mock.client().assets().create("photo.png", bytes, "image/png");  // pending
 * mock.completeProcessing(asset.getId(), MockDecision.of("blocked").flag("violence", 0.9));
 * mock.client().assets().waitForDecision(asset.getId());
 * }</pre>
 *
 * <p>The CDN refuses {@code blocked} and {@code purged} assets, serves {@code limited} ones like
 * {@code allowed} ones, serves age-restricted ones only with {@code
 * ViewerClaims.builder().setAgeConfirmed(true).build()} whatever the key, and serves private ones only to an API key
 * with the {@code assets:download} grant (see {@link #createMockApiKey}) or beneath a URL from
 * {@code cdn.signAssetUrl}. Its CDN accepts the URLs the client signs with its own API key, as the
 * CDN does: until they expire, while the key may share the asset ({@code assets:share}, which a key
 * without grants has, see {@link Grant#share()}; else 403 {@code signed-url/signer-cannot-share}), and the {@code original} resource only in a URL
 * signed for it. It also finds assets by external ID ({@code ext:}) and serves the
 * {@code info} resource. {@link #fetchCdn} loads its CDN URLs as a browser would.
 *
 * <p>Queued responses take precedence, in order: {@link #enqueue(int, Object)}, {@link
 * #enqueueError}, {@link #enqueueEvents}, {@link #enqueueCdn} and the other {@code enqueue}
 * methods answer the next request instead of the in-memory API. A response queued for a route
 * ({@link #enqueue(String, String, int, Object)}) waits until a request for that route arrives;
 * other requests meanwhile go to the in-memory API. The mock's client makes no retries unless its
 * builder sets {@code maxRetries}, so each queued response or failure answers one call. With
 * retries, reads and uploads are retried on HTTP 429, 500, 502, 503 and 504 and on network failures
 * (without waiting), and each attempt takes the next queued answer.
 *
 * <p>{@code assets.waitForDecision} retrieves the asset until it is settled, its {@code
 * classification.status} {@code completed} or {@code failed}. Its waits are skipped but still
 * count towards its timeout, so an asset still processing times out at once.
 */
public final class MockCalmLensServerClient implements AutoCloseable {
  /**
   * A captured request. {@code path} is relative to the API (or CDN) base URL, with its segments
   * decoded (for example {@code /projects/project-1/assets} or {@code /assets/asset_1}); {@code
   * query} holds the decoded query parameters in request order. {@link #toString()} hides the API key.
   *
   * @param method HTTP method
   * @param url full URL
   * @param path the path after the base URL, segments decoded
   * @param query decoded query parameters
   * @param headers request headers, by lowercase name, such as {@code idempotency-key}
   * @param body request body, or null
   * @param status the response's HTTP status, or null when the request failed without one (or is
   *     still being answered)
   */
  public record Request(String method, String url, String path, Map<String, String> query, Map<String, String> headers, byte[] body, Integer status) {
    /** Copies every value. */
    public Request {
      query = Collections.unmodifiableMap(new LinkedHashMap<>(query));
      Map<String, String> lower = new LinkedHashMap<>();
      headers.forEach((name, value) -> lower.put(name.toLowerCase(java.util.Locale.ROOT), value));
      headers = Collections.unmodifiableMap(lower);
      body = body == null ? null : body.clone();
    }

    @Override public byte[] body() { return body == null ? null : body.clone(); }

    /** @return the body decoded as UTF-8, or null when the request had no body */
    public String bodyText() { return body == null ? null : new String(body, StandardCharsets.UTF_8); }

    /**
     * @param name header name, matched case-insensitively
     * @return the header value, or null
     */
    public String header(String name) {
      return headers.get(name.toLowerCase(java.util.Locale.ROOT));
    }

    @Override public String toString() {
      Map<String, String> safe = new LinkedHashMap<>();
      headers.forEach((name, value) -> safe.put(name, name.equalsIgnoreCase("X-Api-Key") ? "[redacted]" : value));
      return "Request[method=" + method + ", url=" + url + ", headers=" + safe + ", body=" + (body == null ? "none" : body.length + " bytes") + ", status=" + status + "]";
    }

    Request withStatus(Integer value) { return new Request(method, url, path, query, headers, body, value); }
  }

  private record Queued(String method, String path, Transport.Response response, Exception failure) {
    boolean matches(String requestMethod, String requestPath) {
      return (method == null || method.equalsIgnoreCase(requestMethod)) && (path == null || requestPath.endsWith(path));
    }
  }

  /** Where a mock upload ends up. */
  public enum Outcome {
    /** Still processing. */
    PENDING("pending"),
    /** Processing done; moderation {@code allowed}. */
    ALLOWED("allowed"),
    /** Processing done; moderation {@code limited}, delivered like {@code allowed}. */
    LIMITED("limited"),
    /** Processing done; moderation {@code age-restricted}. */
    AGE_RESTRICTED("age-restricted"),
    /** Processing done; moderation {@code blocked}. */
    BLOCKED("blocked"),
    /** Processing done; moderation {@code purged}, and the content is removed. */
    PURGED("purged"),
    /** Processing failed with {@code failureReason} {@code processing-error}; the asset can be retried. */
    FAILED("failed");

    private final String value;

    Outcome(String value) { this.value = value; }

    /** @return the API value, such as {@code age-restricted} */
    public String value() { return value; }
  }

  /** Why the mock is moderating an asset, for {@link Options#moderate}. */
  public enum Trigger {
    /** An upload completed: {@code assets.create}, {@code assets.classify}, {@code text.classify} or a final part. */
    UPLOAD("upload"),
    /** {@code assets.retry} queued a failed asset again. */
    RETRY("retry"),
    /** {@link MockCalmLensServerClient#completeProcessing(String)} finished processing without a decision of its own. */
    COMPLETE("complete");

    private final String value;

    Trigger(String value) { this.value = value; }

    /** @return the trigger's name, such as {@code upload} */
    public String value() { return value; }
  }

  /**
   * The uploaded content {@link Options#moderate} receives.
   *
   * @param bytes the uploaded bytes (parts joined in order), or null without stored content, such
   *     as a website or removed content
   * @param text the bytes decoded as UTF-8 for a {@code plaintext-document}, else null
   */
  public record Content(byte[] bytes, String text) {
    /** Copies the bytes. */
    public Content { bytes = bytes == null ? null : bytes.clone(); }

    @Override public byte[] bytes() { return bytes == null ? null : bytes.clone(); }
  }

  /**
   * What {@link Options#moderate} receives for each asset the mock moderates.
   *
   * @param asset the asset as stored, still processing
   * @param content its uploaded content
   * @param trigger why it is moderated
   * @param queued true when the API would queue the work rather than answer with the decision:
   *     queued uploads, uploads of audio, video, documents, websites and plain text over 4 MiB
   *     (always moderated in the background, even when the caller waits), retries and {@link
   *     MockCalmLensServerClient#completeProcessing(String)}
   */
  public record ModerationInput(Asset asset, Content content, Trigger trigger, boolean queued) {}

  /** The default {@link Options#moderate}: queued work stays pending until {@link MockCalmLensServerClient#completeProcessing(String)}, which allows it. */
  static MockDecision defaultModerate(ModerationInput input) {
    return MockDecision.of(input.queued() && input.trigger() != Trigger.COMPLETE ? Outcome.PENDING : Outcome.ALLOWED);
  }

  /** Moderation, ID and clock controls for the in-memory API. */
  public static final class Options {
    java.util.function.Function<ModerationInput, MockDecision> moderate = MockCalmLensServerClient::defaultModerate;
    java.util.function.Function<String, String> createId = MockApi::newId;
    LongSupplier now = monotonicClock();
    String projectId;
    boolean completeProcessing;

    /** Defaults: queued work stays pending until {@link MockCalmLensServerClient#completeProcessing(String)}, everything else is allowed. */
    public Options() {}

    /**
     * Decides each asset the mock moderates: uploads ({@code assets.create}, {@code
     * assets.classify}, {@code text.classify} and final parts), retries and {@link
     * #completeProcessing(String)} without a decision. Return {@code MockDecision.of("pending")} to
     * leave the asset processing.
     *
     * @param value returns the decision for each input
     * @return these options
     */
    public Options moderate(java.util.function.Function<ModerationInput, MockDecision> value) { moderate = Objects.requireNonNull(value, "moderate"); return this; }

    /** Asks {@link #moderate} for a decision. */
    MockDecision decide(ModerationInput input) {
      MockDecision decision = moderate.apply(input);
      if (decision == null) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "moderate must return a MockDecision");
      return decision;
    }

    /**
     * @param value returns a new ID for an object of the kind the prefix names ({@code asset},
     *     {@code fldr}, {@code hl}, {@code hle}, {@code pol}, {@code lens}, {@code upl}, {@code evt}, {@code rev} or
     *     {@code batch}); by
     *     default, like the API, the prefix, {@code _} and 20 random base62 characters, such as
     *     {@code asset_e5Gm2Rk8XqT3wLp9VbN4}
     * @return these options
     */
    public Options createId(java.util.function.Function<String, String> value) { createId = Objects.requireNonNull(value, "createId"); return this; }

    /**
     * @param value the current time in milliseconds since the Unix epoch; by default the system
     *     clock, moved on by at least a millisecond per reading so each asset is created after the last
     * @return these options
     */
    public Options now(LongSupplier value) { now = Objects.requireNonNull(value, "now"); return this; }

    /**
     * The project of a mock built without a client builder; a builder sets its own project ID.
     *
     * @param value the project ID; by default {@link #MOCK_PROJECT_ID}
     * @return these options
     */
    public Options projectId(String value) { projectId = Objects.requireNonNull(value, "projectId"); return this; }

    /**
     * Whether queued uploads and retries finish processing before the mock answers the next
     * request, as {@link MockCalmLensServerClient#completeProcessing(String)} would finish them, so
     * {@code waitForDecision} and polling see their decision without a call to it. The upload itself
     * still answers {@code processing}.
     *
     * @param value true to finish them; false by default
     * @return these options
     */
    public Options completeProcessing(boolean value) { completeProcessing = value; return this; }

    private static LongSupplier monotonicClock() {
      java.util.concurrent.atomic.AtomicLong last = new java.util.concurrent.atomic.AtomicLong(Long.MIN_VALUE);
      return () -> last.updateAndGet(previous -> Math.max(previous + 1, System.currentTimeMillis()));
    }

    private Options copy() {
      Options copy = new Options().moderate(moderate).createId(createId).now(now).completeProcessing(completeProcessing);
      copy.projectId = projectId;
      return copy;
    }
  }

  /**
   * A CDN download grant carried by a mock API key.
   *
   * @param actions granted actions, such as {@code assets:download}
   * @param folderId the folder the grant covers, or null for the whole project
   * @param includeSubfolders whether it also covers the folder's subfolders
   */
  public record Grant(List<String> actions, String folderId, boolean includeSubfolders) {
    /** Copies the actions. */
    public Grant { actions = List.copyOf(actions); }

    /** @return {@code assets:download} for the whole project */
    public static Grant download() { return new Grant(List.of("assets:download"), null, true); }

    /** @return {@code assets:share} for the whole project: the key may sign asset URLs */
    public static Grant share() { return new Grant(List.of("assets:share"), null, true); }
  }

  /**
   * Upload bytes of one asset.
   *
   * @param type the content's MIME type
   * @param parts the bytes by part number
   */
  public record StoredContent(String type, SortedMap<Integer, byte[]> parts) {
    /** @return the parts joined in order */
    public byte[] bytes() {
      var out = new java.io.ByteArrayOutputStream();
      parts.values().forEach(out::writeBytes);
      return out.toByteArray();
    }
  }

  /**
   * The in-memory API's records, with the API's field names. Change them inside {@link
   * #withStorage} to arrange a test, for example to set an asset's {@code
   * classification.moderation.decision}.
   */
  public static final class Storage {
    /** Assets by ID. */
    public final Map<String, JsonObject> assets = new LinkedHashMap<>();
    /** Folders by ID. */
    public final Map<String, JsonObject> folders = new LinkedHashMap<>();
    /** Authors by project ID, then by author ID. */
    public final Map<String, Map<String, JsonObject>> authors = new LinkedHashMap<>();
    /** Platform settings by project ID. */
    public final Map<String, JsonObject> platformSettings = new LinkedHashMap<>();
    /** Custom domains by ID. */
    public final Map<String, JsonObject> domains = new LinkedHashMap<>();
    /** Comment threads by ID, without their counts, which are counted when read. */
    public final Map<String, JsonObject> commentThreads = new LinkedHashMap<>();
    /**
     * Comments by ID, as the mock keeps them: with the {@code commenterId} of their author and the
     * {@code importId} of an imported comment, and without the counts read from the others.
     */
    public final Map<String, JsonObject> comments = new LinkedHashMap<>();
    /** Commenters by ID, with their {@code subject}: {@code sso:} and your user's or the source system's author ID. */
    public final Map<String, JsonObject> commenters = new LinkedHashMap<>();
    /** Hash lists by ID. */
    public final Map<String, JsonObject> hashLists = new LinkedHashMap<>();
    /** Hash list entries by ID, oldest first. */
    public final Map<String, JsonObject> hashListEntries = new LinkedHashMap<>();
    /** The events feed, oldest first. */
    public final List<JsonObject> events = new ArrayList<>();
    /** Stored content by asset ID. */
    public final Map<String, StoredContent> content = new LinkedHashMap<>();

    Storage() {}
  }

  /**
   * A mock API key carrying CDN download grants. Pass it to the builder ({@code
   * CalmLensServerClient.builder().apiKey(createMockApiKey(Grant.download())).projectId("project-1")}) so {@code
   * cdn.serve} may read private and age-restricted assets.
   *
   * @param grants the grants
   * @return the key
   */
  public static String createMockApiKey(Grant... grants) {
    return "sk_test_" + Base64.getUrlEncoder().withoutPadding().encodeToString(Json.write(grantsJson(List.of(grants))).getBytes(StandardCharsets.UTF_8));
  }

  private static JsonArray grantsJson(List<Grant> grants) {
    JsonArray list = new JsonArray();
    for (Grant grant : grants) {
      JsonObject item = new JsonObject();
      JsonArray actions = new JsonArray();
      grant.actions().forEach(actions::add);
      item.add("actions", actions);
      item.addProperty("folderId", grant.folderId());
      item.addProperty("includeSubfolders", grant.includeSubfolders());
      list.add(item);
    }
    return list;
  }

  /**
   * Signs an upload token like {@code client.uploadTokens().sign}, with the same validation, at a
   * fixed time and nonce, so a test can compare exact tokens.
   *
   * @param apiKey the API key that signs it
   * @param options the uploader, optional external ID and lifetime
   * @param now the signing time, in milliseconds since the Unix epoch
   * @param nonce the token's nonce
   * @return the token and when it expires
   */
  public static SignedUploadToken signUploadToken(String apiKey, UploadTokenSignParams options, long now, String nonce) {
    if (apiKey == null || apiKey.isEmpty()) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "An API key is required");
    if (nonce == null || nonce.isEmpty()) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "A nonce is required");
    return ClientAccess.Holder.get().signUploadToken(apiKey, options, now, nonce);
  }

  /**
   * Signs a commenter token like {@code client.commenterTokens().sign}, with the same validation, at
   * a fixed time, so a test can compare exact tokens.
   *
   * @param apiKey the API key that signs it
   * @param projectId the project ID
   * @param options the user and the lifetime
   * @param now the signing time, in milliseconds since the Unix epoch
   * @return the token and when it expires
   */
  public static SignedCommenterToken signCommenterToken(String apiKey, String projectId, CommenterTokenSignParams options, long now) {
    if (apiKey == null || apiKey.isEmpty()) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "An API key is required");
    return ClientAccess.Holder.get().signCommenterToken(apiKey, projectId, options, now);
  }

  /**
   * Signs an asset URL like {@code client.cdn().signAssetUrl}, with the same validation, at a fixed
   * time, so a test can compare exact URLs.
   *
   * @param apiKey the API key that signs it
   * @param cdnBaseUrl the CDN base URL, such as {@code https://cdn.calmlens.com/v1}
   * @param projectId the project the URL is for unless {@code options} names another
   * @param options the asset, lifetime, resource and the location beneath the grant
   * @param now the signing time, in milliseconds since the Unix epoch
   * @return the signed URL and its expiry
   */
  public static SignedAssetUrl signAssetUrl(String apiKey, String cdnBaseUrl, String projectId, CdnSignAssetUrlParams options, long now) {
    if (apiKey == null || apiKey.isEmpty()) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "An API key is required");
    CalmLensServerClient signer = CalmLensServerClient.builder().apiKey(apiKey).projectId(projectId).cdnBaseUrl(cdnBaseUrl).build();
    ClientAccess.Holder.get().setClock(signer, () -> now);
    return signer.cdn().signAssetUrl(options);
  }

  /**
   * Replaces the grants of the mock's API key, as editing the key in the portal would: later
   * requests, such as {@code cdn.serve}, use them. The key itself stays the same, so the
   * idempotency keys it used still replay.
   *
   * @param grants the key's new grants (none for a key without permissions)
   */
  public synchronized void setApiKeyGrants(Grant... grants) { api.grants = grantsJson(List.of(grants)); }

  /**
   * The ID of every mock API key: the {@code id} of the {@code actor} of the events its requests
   * record and of the {@code decidedBy} of its {@code assets().decide} reviews, where CalmLens gives
   * your key's own ID.
   */
  public static final String MOCK_API_KEY_ID = "key_mock0000000000000000";
  /**
   * How decision and review events name the mock API key as the reviewer ({@code reviewer-name}),
   * as CalmLens names a key without a name. Mock keys have none, so its history actor's {@code
   * name} is null.
   */
  public static final String MOCK_API_KEY_REVIEWER_NAME = "An API key";

  /**
   * Which requests {@link #failNextRequest(String, FailureOptions)} and {@link
   * #failRequests(String, FailureOptions)} fail, how many, and the details and {@code Retry-After}
   * of an API error.
   */
  public static final class FailureOptions {
    String operation;
    Map<String, Object> details;
    Integer retryAfter;
    Integer times;

    /** Fails the next request, with the API error's default body. */
    public FailureOptions() {}

    /**
     * @param value a client method path, such as {@code assets.create}, {@code cdn.serve} or
     *     {@code assets.waitForDecision}; the failure waits for a request it sends
     * @return these options
     * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} for a method that sends no
     *     request
     */
    public FailureOptions operation(String value) {
      if (!MockApi.OPERATIONS.contains(value)) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "Unknown operation: " + value);
      operation = value;
      return this;
    }

    /** @param value the API error's {@code details} (copied) @return these options */
    public FailureOptions details(Map<String, Object> value) { details = new LinkedHashMap<>(Objects.requireNonNull(value, "details")); return this; }

    /**
     * @param seconds the API error's {@code Retry-After}, in whole seconds
     * @return these options
     * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} for a negative value
     */
    public FailureOptions retryAfter(int seconds) {
      if (seconds < 0) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "retryAfter must be a whole number of seconds");
      retryAfter = seconds;
      return this;
    }

    /**
     * How many requests {@link #failNextRequest(String, FailureOptions)} fails; 1 unless set. A
     * client's retries take the same failure until it is used up.
     *
     * @param value a positive number of requests
     * @return these options
     * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} for 0 or less
     */
    public FailureOptions times(int value) {
      if (value < 1) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "times must be a positive whole number");
      times = value;
      return this;
    }
  }

  /** A queued failure; {@code remaining} is how many more requests it fails, {@code Long.MAX_VALUE} for every one. */
  private static final class PendingFailure {
    final String failure, operation;
    final Map<String, Object> details;
    final Integer retryAfter;
    long remaining;

    PendingFailure(String failure, FailureOptions options, long remaining) {
      this.failure = failure;
      this.operation = options.operation;
      this.details = options.details;
      this.retryAfter = options.retryAfter;
      this.remaining = remaining;
    }
  }

  /**
   * Makes the next request fail without running, as if it never completed: {@code
   * "transport-error"} ({@link ErrorCodes#SDK_TRANSPORT_ERROR}), {@code "timeout"} ({@link
   * ErrorCodes#SDK_TIMEOUT}) or a public API error code, answered with its HTTP status and the
   * API's error body. Failures queue in order and a request takes the oldest one that matches it,
   * so a client retry takes the next queued failure or reaches the in-memory API.
   *
   * @param failure {@code transport-error}, {@code timeout} or an API error code
   */
  public void failNextRequest(String failure) { failNextRequest(failure, new FailureOptions()); }

  /**
   * Like {@link #failNextRequest(String)}, for the next request an operation sends (other requests
   * are answered meanwhile), for the next {@link FailureOptions#times(int)} of them, or with an API
   * error's details and {@code Retry-After}. A client's retries take the same failure again until
   * it is used up.
   *
   * @param failure {@code transport-error}, {@code timeout} or an API error code
   * @param options the operation, how many requests, details and Retry-After
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} for another failure, or
   *     details or Retry-After for a failure without a response
   */
  public synchronized void failNextRequest(String failure, FailureOptions options) {
    queueFailure(failure, options, Objects.requireNonNull(options, "options").times == null ? 1 : options.times);
  }

  /**
   * Makes every request fail as {@link #failNextRequest(String)} would, until {@link
   * #clearFailures()}. Queued after other failures, it fails the requests they don't.
   *
   * @param failure {@code transport-error}, {@code timeout} or an API error code
   */
  public void failRequests(String failure) { failRequests(failure, new FailureOptions()); }

  /**
   * Makes every request an operation sends (or every request) fail as {@link
   * #failNextRequest(String, FailureOptions)} would, until {@link #clearFailures()}.
   *
   * @param failure {@code transport-error}, {@code timeout} or an API error code
   * @param options the operation, details and Retry-After
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} for another failure, details
   *     or Retry-After for a failure without a response, or options that set {@code times}
   */
  public synchronized void failRequests(String failure, FailureOptions options) {
    if (Objects.requireNonNull(options, "options").times != null)
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "failRequests fails every request: use failNextRequest for times");
    queueFailure(failure, options, Long.MAX_VALUE);
  }

  /** Drops every failure {@link #failNextRequest} and {@link #failRequests} queued, so requests reach the in-memory API again. */
  public synchronized void clearFailures() { failures.clear(); }

  private void queueFailure(String failure, FailureOptions options, long times) {
    boolean network = "transport-error".equals(failure) || "timeout".equals(failure);
    if (!network && (failure == null || ErrorCodes.httpStatus(failure).isEmpty()))
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "failure must be transport-error, timeout or an API error code: " + failure);
    if (network && (options.details != null || options.retryAfter != null))
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "details and retryAfter need an API error code");
    failures.add(new PendingFailure(failure, options, times));
  }

  /**
   * Makes {@code url} answer with {@code content} and its {@code type} when a URL upload fetches it,
   * as a project would. The upload then stores that content and is typed by {@code type} as an upload
   * of the bytes would be: {@code image/png} is an image, and {@code text/html} a website, which
   * stores nothing. A URL not served this way is typed by its path's extension and has no content.
   * Registering a URL again replaces its content.
   *
   * @param url an absolute URL, compared as a browser's URL parser writes it
   * @param content the bytes it answers with (copied)
   * @param type the {@code Content-Type} it answers with, such as {@code image/png}
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} for a URL that isn't absolute
   *     or an empty type
   */
  public synchronized void serveUrl(String url, byte[] content, String type) { api.serveUrl(url, content, type); }

  /**
   * Like {@link #serveUrl(String, byte[], String)}, with text sent as UTF-8.
   *
   * @param url an absolute URL
   * @param content the text it answers with
   * @param type the {@code Content-Type} it answers with, such as {@code text/plain}
   */
  public void serveUrl(String url, String content, String type) {
    serveUrl(url, Objects.requireNonNull(content, "content").getBytes(StandardCharsets.UTF_8), type);
  }

  /**
   * Makes the mock hash an image upload of exactly {@code content} as {@code hash}, a PDQ hash,
   * with {@code quality}, instead of the SHA-256 of its bytes. Hash list entries match hashes up to
   * 31 bits away, as in CalmLens, so a test can make a resized or recompressed copy a near match of
   * a listed image: declare the copy's hash a few bits from the entry's.
   *
   * @param content the image's bytes (copied)
   * @param hash 64 hexadecimal characters
   * @param quality 0 to 100
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} for an invalid hash or quality
   */
  public synchronized void setPerceptualHash(byte[] content, String hash, int quality) {
    api.setPerceptualHash(content, hash, quality);
  }

  /**
   * Like {@link #setPerceptualHash(byte[], String, int)}, with quality 100.
   *
   * @param content the image's bytes (copied)
   * @param hash 64 hexadecimal characters
   */
  public void setPerceptualHash(byte[] content, String hash) {
    setPerceptualHash(content, hash, 100);
  }

  /** A request as received, with the status of its response once there is one. */
  private static final class Recorded {
    final Request request;
    Integer status;

    Recorded(Request request) { this.request = request; }
  }

  private final Deque<Queued> responses = new ArrayDeque<>();
  private final List<PendingFailure> failures = new ArrayList<>();
  private final MockApi api;
  private final String projectId;
  private final List<Recorded> requests = new ArrayList<>();
  /** Time the client spent in skipped waits; it moves the client's clock forward. */
  private final AtomicLong skippedNanos = new AtomicLong();
  private final CalmLensServerClient client;

  /** @return the client under test, which this mock answers */
  public CalmLensServerClient client() { return client; }

  /** The project of a mock built without a project ID. */
  public static final String MOCK_PROJECT_ID = "project-1";

  /** A mock for project {@link #MOCK_PROJECT_ID} with unreachable base URLs and default {@link Options}. */
  public MockCalmLensServerClient() { this(new Options()); }

  /**
   * A mock with unreachable base URLs, for the options' project ({@link #MOCK_PROJECT_ID} unless
   * {@link Options#projectId(String)} sets one).
   *
   * @param options project, outcome, ID and clock controls (copied)
   */
  public MockCalmLensServerClient(Options options) {
    this(CalmLensServerClient.builder().apiKey("mock-key").projectId(Objects.requireNonNull(options, "options").projectId == null ? MOCK_PROJECT_ID : options.projectId)
        .baseUrl("https://api.calmlens.invalid/v1").cdnBaseUrl("https://cdn.calmlens.invalid/v1"), options, true);
  }

  /**
   * A mock configured like a real client: project ID, base URLs, timeouts and retries come from the
   * builder and are validated the same way, except that retries are off unless the builder sets
   * {@code maxRetries}. Only the transport is replaced; the builder is unchanged.
   *
   * @param builder client options
   */
  public MockCalmLensServerClient(CalmLensServerClient.Builder builder) { this(builder, new Options()); }

  /**
   * @param builder client options, including the project ID
   * @param options outcome, ID and clock controls (copied)
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} when the options also set a
   *     project ID
   */
  public MockCalmLensServerClient(CalmLensServerClient.Builder builder, Options options) { this(builder, options, false); }

  private MockCalmLensServerClient(CalmLensServerClient.Builder builder, Options options, boolean projectFromOptions) {
    if (!projectFromOptions && Objects.requireNonNull(options, "options").projectId != null)
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "The builder sets the project ID; leave Options.projectId unset");
    // Unless the builder sets maxRetries, each queued failure or response answers one call.
    client = ClientAccess.Holder.get().build(builder, this::send, delay -> skippedNanos.addAndGet(delay.toNanos()),
        () -> System.nanoTime() + skippedNanos.get(), 0);
    projectId = client.getProjectId();
    api = new MockApi(projectId, client.getBaseUrl(), client.getCdnBaseUrl(), Objects.requireNonNull(options, "options").copy(),
        ClientAccess.Holder.get().apiKey(client));
    ClientAccess.Holder.get().setClock(client, api::now);
  }

  private static Map<String, List<String>> headers(Object... pairs) {
    Map<String, List<String>> headers = new LinkedHashMap<>();
    for (int i = 0; i < pairs.length; i += 2) if (pairs[i + 1] != null) headers.put((String) pairs[i], List.of(pairs[i + 1].toString()));
    return headers;
  }

  static String requestId() { return "req_mock_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12); }

  private synchronized MockCalmLensServerClient add(String method, String path, Transport.Response response, Exception failure) {
    responses.add(new Queued(method, path, response, failure));
    return this;
  }

  /**
   * Queues a JSON response for the next request. {@code body} may be a model record, a {@code Map}
   * or {@code List}, or a Gson tree.
   *
   * @param status HTTP status
   * @param body the JSON body
   * @return this mock
   */
  public MockCalmLensServerClient enqueue(int status, Object body) { return enqueue(null, null, status, body); }

  /**
   * Queues a JSON response for the next request, which must match {@code method} and end with
   * {@code path} (for example {@code "GET", "/assets/search"}).
   *
   * @param method HTTP method, or null for any
   * @param path path suffix, or null for any
   * @param status HTTP status
   * @param body the JSON body
   * @return this mock
   */
  public MockCalmLensServerClient enqueue(String method, String path, int status, Object body) {
    byte[] json = Json.WRITE.toJson(Json.WRITE.toJsonTree(body)).getBytes(StandardCharsets.UTF_8);
    return add(method, path, new Transport.Response(status, headers("content-type", "application/json", "x-request-id", requestId()), json), null);
  }

  /**
   * Queues a response with raw bytes, for malformed or binary bodies.
   *
   * @param status HTTP status
   * @param body response bytes (copied)
   * @return this mock
   */
  public MockCalmLensServerClient enqueueRaw(int status, byte[] body) {
    return add(null, null, new Transport.Response(status, headers("x-request-id", requestId()), body.clone()), null);
  }

  /**
   * Queues the API's error response for {@code code}: its real HTTP status (from {@link
   * ErrorCodes#httpStatus(String)}), the {@code {code, message, requestId, traceId, details}} body, the
   * same {@code X-Request-Id} and, for {@link ErrorCodes#IDEMPOTENCY_REQUEST_IN_PROGRESS}, {@code Retry-After}.
   *
   * @param code a public API error code, such as {@link ErrorCodes#ASSET_NOT_FOUND}
   * @return this mock
   */
  public MockCalmLensServerClient enqueueError(String code) {
    int status = ErrorCodes.httpStatus(code).orElseThrow(() -> new IllegalArgumentException("Unknown API error code: " + code));
    JsonObject body = new JsonObject();
    body.addProperty("code", code);
    body.addProperty("message", "Mock " + code);
    String requestId = requestId();
    body.addProperty("requestId", requestId);
    body.addProperty("traceId", "mock-trace-" + code);
    body.add("details", new JsonObject());
    byte[] json = Json.write(body).getBytes(StandardCharsets.UTF_8);
    String retryAfter = ErrorCodes.IDEMPOTENCY_REQUEST_IN_PROGRESS.equals(code) ? "1" : null;
    return add(null, null, new Transport.Response(status, headers("content-type", "application/json", "x-request-id", requestId, "retry-after", retryAfter), json), null);
  }

  /**
   * Queues one page of the events feed. {@code events} may be {@link Event} records or maps.
   *
   * @param nextCursor the page's {@code nextCursor}
   * @param hasMore whether more events follow
   * @param events the events, oldest first
   * @return this mock
   */
  public MockCalmLensServerClient enqueueEvents(String nextCursor, boolean hasMore, Object... events) {
    Map<String, Object> page = new LinkedHashMap<>();
    page.put("items", List.of(events));
    page.put("nextCursor", Objects.requireNonNull(nextCursor, "nextCursor"));
    page.put("hasMore", hasMore);
    page.put("excludedTypes", List.of());
    return enqueue("GET", "/events", 200, page);
  }

  /**
   * Queues a CDN response like the CDN sends: the bytes with {@code Content-Type}, {@code
   * Content-Length} and {@code X-Request-Id}.
   *
   * @param status HTTP status, such as 200 or 403
   * @param contentType the content's MIME type
   * @param body the content (copied)
   * @return this mock
   */
  public MockCalmLensServerClient enqueueCdn(int status, String contentType, byte[] body) {
    return add(null, null, new Transport.Response(status,
        headers("content-type", contentType, "content-length", body.length, "x-request-id", requestId()), body.clone()), null);
  }

  /**
   * Queues a failure thrown by the transport instead of a response, for example {@code new
   * java.net.ConnectException("refused")}. The client wraps it as it wraps real network failures
   * ({@link ConnectionException}, cause preserved).
   *
   * @param error the failure
   * @return this mock
   */
  public MockCalmLensServerClient enqueueFailure(Exception error) { return add(null, null, null, Objects.requireNonNull(error, "error")); }

  /** @return this mock, with a request timeout queued ({@link TimeoutException}) */
  public MockCalmLensServerClient enqueueTimeout() { return enqueueFailure(new HttpTimeoutException("request timed out")); }

  private JsonObject stored(String assetId) {
    try {
      // A test's own control, like the review queue, still reaches an asset in the trash.
      return api.asset(assetId, true);
    } catch (MockApi.Failure missing) {
      Transport.Response response = MockApi.error(missing);
      throw CalmLensException.of(missing.code, missing.getMessage(), missing.details, missing.status, response.headers(), null, null, null);
    }
  }

  /**
   * What a browser sends when it uploads through an uploader: the file and, as the page sends
   * them, the upload token your server signed ({@code uploadTokens().sign}) and the page's origin.
   *
   * @param name the file's name
   * @param content the file's bytes
   * @param contentType the file's content type, such as {@code image/png}
   * @param token the upload token, or null for an uploader anyone may upload through
   * @param origin the page's origin, such as {@code https://app.example.com}, or null
   * @param queue whether the upload returns as soon as it is stored, with its decision pending, as
   *     an upload sent with {@code ?wait=false} does; otherwise it waits for its decision, as in CalmLens
   */
  public record BrowserUpload(String name, byte[] content, String contentType, @org.jspecify.annotations.Nullable String token,
      @org.jspecify.annotations.Nullable String origin, boolean queue) {
    /**
     * @param name the file's name
     * @param content the file's bytes
     * @param contentType the file's content type
     * @return an upload without a token or origin, which waits for its decision
     */
    public static BrowserUpload of(String name, byte[] content, String contentType) {
      return new BrowserUpload(name, content, contentType, null, null, false);
    }

    /** @param value the upload token @return this upload with it */
    public BrowserUpload withToken(@org.jspecify.annotations.Nullable String value) { return new BrowserUpload(name, content, contentType, value, origin, queue); }

    /** @param value the page's origin @return this upload with it */
    public BrowserUpload withOrigin(@org.jspecify.annotations.Nullable String value) { return new BrowserUpload(name, content, contentType, token, value, queue); }

    /** @param value whether to return without waiting for the decision @return this upload with it */
    public BrowserUpload withQueue(boolean value) { return new BrowserUpload(name, content, contentType, token, origin, value); }

    @Override public String toString() { return "BrowserUpload[name=" + name + ", contentType=" + contentType + ", origin=" + origin + ", queue=" + queue + "]"; }
  }

  /**
   * Simulates a browser uploading through an uploader, as CalmLens receives it at {@code POST
   * /uploaders/:id/assets}: the uploader (made with {@code uploaders().ensure}) must be on and its
   * project must list the page's origin (a project with no origins accepts any), its upload token must be
   * one this client's API key signed for the uploader and still good, and an uploader that needs a
   * token refuses an upload without one. Each token uploads one asset, under the external ID it was
   * signed for. The asset then goes through the uploader (its project, folder, visibility, content
   * types, size and processing options) and is processed
   * like any upload, with its {@code asset.uploaded} event, and waits for its decision unless the upload
   * is {@linkplain BrowserUpload#withQueue queued}. It isn't one of {@link #requests()}.
   *
   * @param uploaderId the uploader's ID
   * @param upload the file, token and origin
   * @return the stored asset, as your server sees it
   * @throws ApiException the API's code for a refused upload, such as {@link
   *     ErrorCodes#UPLOADER_TOKEN_REQUIRED}, {@link ErrorCodes#UPLOAD_TOKEN_INVALID}, {@link
   *     ErrorCodes#UPLOAD_TOKEN_EXPIRED}, {@link ErrorCodes#UPLOAD_TOKEN_USED} or {@link
   *     ErrorCodes#UPLOADER_ORIGIN_NOT_ALLOWED}
   */
  public synchronized Asset receiveBrowserUpload(String uploaderId, BrowserUpload upload) {
    Objects.requireNonNull(uploaderId, "uploaderId");
    Objects.requireNonNull(upload, "upload");
    try {
      JsonObject asset = api.uploaderUpload(uploaderId, upload.token(), upload.origin(), upload.name(), upload.content().clone(), upload.contentType(), upload.queue());
      return Json.GSON.fromJson(api.publish(asset), Asset.class);
    } catch (MockApi.Failure refused) {
      Transport.Response response = MockApi.error(refused);
      throw CalmLensException.of(refused.code, refused.getMessage(), refused.details, refused.status, response.headers(), null, null, null);
    }
  }

  /**
   * Gives an asset a reviewer's decision ({@code allowed}, {@code limited}, {@code
   * age-restricted}, {@code blocked} or {@code purged}): it records a {@code decided} history entry and adds the
   * matching {@code asset.<status>} event with the event catalog's severity
   * ({@code low} for {@code allowed} and {@code limited}, {@code high} otherwise) and a {@code
   * user} actor. {@code purged} removes the content with reason {@code requested}, adding an
   * {@code asset.content-removed} event by the same actor first, as the API does. The review queue's
   * decision settles any {@code pendingReview}, as {@code assets().decide} does; the rest of the moderation report stays as the
   * pipeline left it. A review waiting in the queue is settled as the queue does: a decision the asset
   * already has (or one it can't take yet) only records the review, with no {@code asset.<status>}
   * event, and either way {@code asset.review-completed} follows.
   *
   * @param assetId a stored asset
   * @param outcome the reviewer's decision
   * @return the asset
   * @throws ApiException {@link ErrorCodes#ASSET_NOT_FOUND} when the asset is not stored
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} for {@code pending} or
   *     {@code failed}, which are not decisions
   */
  public synchronized Asset decide(String assetId, Outcome outcome) {
    Objects.requireNonNull(outcome, "outcome");
    if (outcome == Outcome.PENDING || outcome == Outcome.FAILED)
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "decision must be allowed, limited, age-restricted, blocked or purged");
    JsonObject asset = stored(assetId);
    long now = api.now();
    String previous = MockApi.str(asset.getAsJsonObject("classification").getAsJsonObject("moderation"), "decision");
    boolean removes = outcome == Outcome.PURGED && !"removed".equals(MockApi.str(asset.getAsJsonObject("content"), "status"));
    String reviewId = api.waitingReviewId(asset);
    // Like the review queue (HumanReviewApi.ts): agreeing with the asset's decision, or deciding one
    // still undecided, only records the review; a purge or a changed decision applies.
    boolean applies = reviewId == null || outcome == Outcome.PURGED || (previous != null && !previous.equals(outcome.value()));
    if (!applies) {
      asset.getAsJsonObject("classification").getAsJsonObject("moderation").add("pendingReview", JsonNull.INSTANCE);
      api.settleReview(asset);
      MockApi.addHistory(asset, reviewerDecided(now, outcome, previous, false, reviewId));
      api.reviewCompleted(asset, reviewId, outcome.value(), false, new com.google.gson.JsonArray(), null, MockApi.USER_ACTOR);
      // Like the API, an overwrite upload approved now takes over its external ID.
      api.settleVersion(asset);
      return Json.GSON.fromJson(api.publish(asset), Asset.class);
    }
    api.applyOutcome(asset, outcome, "requested", now, null);
    // Like the API: the human review queue's decision settles its review.
    asset.getAsJsonObject("classification").getAsJsonObject("moderation").add("pendingReview", JsonNull.INSTANCE);
    api.settleReview(asset);
    // A reviewer in the queue decides, recorded in the asset's history.
    JsonObject review = reviewerDecided(now, outcome, previous, true, reviewId);
    MockApi.addHistory(asset, review);
    MockApi.applyReview(asset.getAsJsonObject("classification").getAsJsonObject("moderation"), review);
    if (removes) {
      JsonObject removed = MockApi.historyEntry("content-removed", now, MockApi.USER_ACTOR);
      removed.addProperty("reason", "policy");
      MockApi.addHistory(asset, removed);
    }
    String name = MockApi.str(asset, "name"), type = MockApi.str(asset, "type");
    if (outcome == Outcome.PURGED)
      api.recordEvent("asset.content-removed", "low", MockApi.USER_ACTOR, asset, List.of(EventFact.of("asset-name", name, "https://calmlens.com/go/asset/" + assetId), EventFact.of("asset-type", type, null)));
    // Like the event catalog: allowing and limiting are low severity.
    api.recordEvent("asset." + outcome.value(), outcome == Outcome.ALLOWED || outcome == Outcome.LIMITED ? "low" : "high", MockApi.USER_ACTOR, asset, java.util.Arrays.asList(
        EventFact.of("asset-type", type, null),
        EventFact.of("asset-name", name, "https://calmlens.com/go/asset/" + assetId), EventFact.of("note", null, null)));
    if (reviewId != null) api.reviewCompleted(asset, reviewId, outcome.value(), true, new com.google.gson.JsonArray(), null, MockApi.USER_ACTOR);
    api.settleVersion(asset);
    return Json.GSON.fromJson(api.publish(asset), Asset.class);
  }

  /** A reviewer's {@code decided} history entry, without a note or categories. */
  private static JsonObject reviewerDecided(long now, Outcome outcome, String previous, boolean applied, String reviewId) {
    JsonObject review = MockApi.historyEntry("decided", now, MockApi.USER_ACTOR);
    review.addProperty("decision", outcome.value());
    review.add("previousDecision", previous == null ? JsonNull.INSTANCE : new com.google.gson.JsonPrimitive(previous));
    review.addProperty("applied", applied);
    review.add("note", JsonNull.INSTANCE);
    review.add("categories", new com.google.gson.JsonArray());
    review.add("reviewId", reviewId == null ? JsonNull.INSTANCE : new com.google.gson.JsonPrimitive(reviewId));
    review.add("appealId", JsonNull.INSTANCE);
    return review;
  }

  /**
   * Finishes processing a pending asset as the moderation pipeline would, asking {@link
   * Options#moderate} for the decision with trigger {@link Trigger#COMPLETE}. It records the
   * pipeline's events ({@code asset.classified} and the automated {@code asset.<status>}, or
   * {@code asset.failed}) and no reviewer decision.
   *
   * @param assetId a stored asset whose classification is {@code processing}
   * @return the asset
   * @throws ApiException {@link ErrorCodes#ASSET_NOT_FOUND} when the asset is not stored
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} when it isn't processing
   */
  public Asset completeProcessing(String assetId) { return completeProcessing(assetId, null); }

  /**
   * Finishes processing a pending asset with {@code decision}, as the moderation pipeline would.
   *
   * @param assetId a stored asset whose classification is {@code processing}
   * @param decision the decision, or null to ask {@link Options#moderate}
   * @return the asset
   * @throws ApiException {@link ErrorCodes#ASSET_NOT_FOUND} when the asset is not stored
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} when it isn't processing
   */
  public synchronized Asset completeProcessing(String assetId, MockDecision decision) {
    JsonObject asset = stored(assetId);
    if (!"processing".equals(MockApi.str(asset.getAsJsonObject("classification"), "status")))
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "Asset " + assetId + " isn't processing");
    api.moderateStored(asset, Trigger.COMPLETE, decision);
    return Json.GSON.fromJson(api.publish(asset), Asset.class);
  }

  /**
   * Adds an event to the feed that {@code events.list} and {@code events.pages} return after
   * cursors taken earlier. Like the API's events, it carries only the asset's ID, not its state:
   * an event about an asset has the {@code resource} {@code { kind: "asset", id, sequence }} with
   * that asset's next sequence, which assets the mock returns afterwards have as their {@code
   * sequence}; one without an asset is about no resource ({@code resource} null). Its
   * actor is the mock's API key, {@link #MOCK_API_KEY_ID}.
   *
   * @param type a registered event type, such as {@code asset.blocked}
   * @param assetId the asset the event is about, or null
   * @param facts the event's registered facts
   * @return the event
   */
  public Event enqueueEvent(String type, String assetId, EventFact... facts) {
    return enqueueEvent(type, assetId, EventActor.of(ActorType.API_KEY, MOCK_API_KEY_ID), facts);
  }

  /**
   * Adds an event that {@code actor} caused, like {@link #enqueueEvent(String, String,
   * EventFact...)}.
   *
   * @param type a registered event type, such as {@code asset.blocked}
   * @param assetId the asset the event is about, or null
   * @param actor who caused it, such as {@code EventActor.of(ActorType.USER, null)}
   * @param facts the event's registered facts
   * @return the event
   */
  public synchronized Event enqueueEvent(String type, String assetId, EventActor actor, EventFact... facts) {
    long now = api.now();
    JsonObject event = new JsonObject();
    event.addProperty("id", api.createId("evt"));
    event.addProperty("projectId", projectId);
    JsonObject actorJson = new JsonObject();
    actorJson.addProperty("type", Objects.requireNonNull(actor, "actor").getType().getValue());
    actorJson.addProperty("id", actor.getId().orElse(null));
    event.add("actor", actorJson);
    event.addProperty("type", Objects.requireNonNull(type, "type"));
    event.addProperty("severity", "low");
    event.addProperty("title", type);
    event.add("description", null);
    event.add("resource", api.nextAssetResource(assetId));
    event.add("facts", MockApi.facts(java.util.Arrays.asList(facts)));
    event.addProperty("createdAt", now);
    api.storage.events.add(event);
    return Json.GSON.fromJson(event, Event.class);
  }

  /**
   * Reads or changes the in-memory records while no request is being answered.
   *
   * @param change receives the storage
   */
  public synchronized void withStorage(Consumer<Storage> change) { change.accept(api.storage); }

  /** @return every request received so far (or since {@link #clearRequests}), with its response status */
  public synchronized List<Request> requests() { return requests.stream().map(r -> r.request.withStatus(r.status)).toList(); }

  /**
   * Fetches a URL of the mock's CDN as a browser would, without the API key: a signed URL
   * from {@code cdn.signAssetUrl}, or a public one from {@code cdn.getAssetUrl}, each ending in a
   * resource. Without a grant, a private asset answers 404 {@code asset/not-found}, whatever
   * its state, including its placeholder and {@code info}. The request is recorded like
   * any other, and queued responses answer it first.
   *
   * @param url the CDN URL
   * @return the response, including non-2xx statuses; close it when done
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} for a URL that isn't
   *     absolute, or {@link ErrorCodes#SDK_TRANSPORT_ERROR} when a queued failure answers it
   */
  public CdnResponse fetchCdn(String url) {
    URI uri;
    try {
      uri = new URI(Objects.requireNonNull(url, "url"));
    } catch (java.net.URISyntaxException invalid) {
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "url must be an absolute CDN URL", invalid);
    }
    if (!uri.isAbsolute()) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "url must be an absolute CDN URL");
    Transport.Response response;
    try {
      response = send(new Transport.Request("GET", uri, Map.of(), null, null));
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "Request interrupted", interrupted);
    } catch (IOException failure) {
      throw ClientAccess.Holder.get().transportError(failure);
    }
    return ClientAccess.Holder.get().cdnResponse(response, response.body());
  }

  /** Forgets the requests received so far. */
  public synchronized void clearRequests() { requests.clear(); }

  /** @return the number of queued responses not used yet */
  public synchronized int remainingResponses() { return responses.size(); }

  /** Closes {@link #client}. */
  @Override public void close() { client.close(); }

  private Transport.Response send(Transport.Request request) throws IOException, InterruptedException {
    Recorded recorded = new Recorded(capture(request));
    synchronized (this) {
      requests.add(recorded);
    }
    Transport.Response response = answer(recorded.request);
    synchronized (this) {
      recorded.status = response.status();
    }
    // A long-poll for a decision the mock hasn't made answers when its wait is over: the mock's
    // clock skips the wait instead of sleeping through it.
    byte[] body = response.body().readAllBytes();
    skippedNanos.addAndGet(MockApi.heldFor(recorded.request, response, body).toNanos());
    return new Transport.Response(response.status(), response.headers(), body);
  }

  /**
   * The in-memory API's answer to an API request (not a CDN one) with {@code Server-Timing}, as the
   * API's carry, its total the time the mock took, so request listeners and exceptions get the
   * server timing and client overhead live requests do.
   */
  private Transport.Response timed(Request captured, Transport.Response response, long started) {
    if (api.isCdn(captured.url())) return response;
    Map<String, List<String>> headers = new LinkedHashMap<>(response.headers());
    headers.put("Server-Timing", List.of(String.format(Locale.ROOT, "total;dur=%.3f", (System.nanoTime() - started) / 1e6)));
    return new Transport.Response(response.status(), headers, response.body());
  }

  private Transport.Response answer(Request captured) throws IOException, InterruptedException {
    long started = System.nanoTime();
    Queued next;
    synchronized (this) {
      Set<String> operations = api.operations(captured);
      for (int i = 0; i < failures.size(); i++) {
        PendingFailure pending = failures.get(i);
        if (pending.operation != null && !operations.contains(pending.operation)) continue;
        if (pending.remaining != Long.MAX_VALUE && --pending.remaining <= 0) failures.remove(i);
        if (pending.failure.equals("transport-error")) throw new java.net.ConnectException("Simulated network failure");
        if (pending.failure.equals("timeout")) throw new HttpTimeoutException("The operation timed out");
        Transport.Response failure = MockApi.error(MockApi.Failure.of(pending.failure, pending.details));
        if (pending.retryAfter == null) return timed(captured, failure, started);
        Map<String, List<String>> headers = new LinkedHashMap<>(failure.headers());
        headers.put("Retry-After", List.of(pending.retryAfter.toString()));
        return timed(captured, new Transport.Response(failure.status(), headers, failure.body().readAllBytes()), started);
      }
      if (!responses.isEmpty() && responses.peek().matches(captured.method(), captured.path())) next = responses.remove();
      else return timed(captured, api.answer(captured), started);
    }
    if (next.failure() != null) {
      if (next.failure() instanceof IOException e) throw e;
      if (next.failure() instanceof InterruptedException e) throw e;
      if (next.failure() instanceof RuntimeException e) throw e;
      throw new IOException(next.failure());
    }
    Transport.Response response = next.response();
    // Each queued body is read once; hand out a fresh stream so the queue can be inspected safely.
    byte[] body = response.body().readAllBytes();
    return new Transport.Response(response.status(), response.headers(), body);
  }

  private Request capture(Transport.Request request) throws IOException {
    URI uri = request.uri();
    Map<String, String> query = new LinkedHashMap<>();
    if (uri.getRawQuery() != null)
      for (String pair : uri.getRawQuery().split("&")) {
        if (pair.isEmpty()) continue;
        String[] parts = pair.split("=", 2);
        query.put(URLDecoder.decode(parts[0], StandardCharsets.UTF_8), parts.length == 2 ? URLDecoder.decode(parts[1], StandardCharsets.UTF_8) : "");
      }
    byte[] body = null;
    if (request.body() != null) {
      try (InputStream in = request.body().open()) { body = in.readAllBytes(); }
    }
    return new Request(request.method(), uri.toString(), api.relativePath(uri.toString()), query, request.headers(), body, null);
  }
}
