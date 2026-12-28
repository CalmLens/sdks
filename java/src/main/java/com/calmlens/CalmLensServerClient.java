package com.calmlens;

import com.calmlens.exception.*;
import com.calmlens.internal.ClientAccess.TransformProblems;
import com.calmlens.internal.ClientAccess.TransformSelector;
import com.calmlens.internal.Attempts;
import com.calmlens.internal.ErrorTags;
import com.calmlens.internal.CdnUrls;
import com.calmlens.internal.FileTypes;
import com.calmlens.internal.JdkHttpTransport;
import com.calmlens.internal.Json;
import com.calmlens.internal.Sleeper;
import com.calmlens.internal.Timeouts;
import com.calmlens.internal.TransformSchema;
import com.calmlens.internal.UploadForm;
import com.calmlens.internal.UploadMimeTypes;
import com.calmlens.models.*;
import com.calmlens.params.*;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;
import com.google.gson.reflect.TypeToken;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Properties;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.LongSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.jspecify.annotations.Nullable;

/**
 * Synchronous, thread-safe CalmLens client. Create one per API key and reuse it; close it when your
 * application shuts down.
 *
 * <pre>{@code
 * try (var client = CalmLensServerClient.fromEnv()) {
 *   Asset asset = client.text().classify("Hello world");
 *   if (asset.getClassification().getModeration().getDecision().orElse(null) == AssetModerationDecision.ALLOWED) publish();
 * }
 * }</pre>
 *
 * <p>Every method takes a {@link RequestOptions} as its last argument for one call's deadlines,
 * retries, idempotency key and headers. Failures are {@link CalmLensException}s, one subclass per
 * kind of failure. Reads ({@code GET}), uploads and any other write with an {@code Idempotency-Key},
 * which every write honours, are retried with jittered backoff on network failures, HTTP 429, 500, 502,
 * 503 and 504 and {@link ErrorCodes#IDEMPOTENCY_REQUEST_IN_PROGRESS}, honouring {@code Retry-After}.
 * Requests never follow redirects.
 */
@com.calmlens.internal.JvmOnly
public final class CalmLensServerClient implements AutoCloseable {
  /** This SDK's version, from its Maven manifest. */
  public static final String VERSION = loadVersion();
  /** The {@code X-CalmLens-Client} every request sends: the SDK's name and version, as in its User-Agent. */
  static final String CLIENT_HEADER = "calmlens-java/" + VERSION;
  /** The production API. */
  public static final String DEFAULT_BASE_URL = "https://api.calmlens.com/v1";
  /** The production CDN. */
  public static final String DEFAULT_CDN_BASE_URL = "https://cdn.calmlens.com/v1";
  /**
   * The resources beneath an asset URL, public or signed: the exact {@code original} upload (beneath
   * a signed URL only when it grants the original), the {@code rendered} file for display (an image,
   * a PDF, or browser-safe video or audio), the {@code preview}, a still image that stands for the
   * asset, the blurred {@code placeholder}, the {@code hls} stream of audio or video (its adaptive
   * HLS master playlist; its media playlists and segments are relative paths beneath {@code hls/}),
   * the MPEG-DASH {@code dash} manifest of audio or video (at {@code dash/manifest.mpd}), the WebVTT {@code captions} of audio or video (at
   * {@code captions.vtt}), the {@code embed} page, which shows the asset in an iframe, and the {@code info} display JSON
   * ({@link CdnService#getAssetInfo(String)}).
   */
  public static final List<String> CDN_RESOURCES = List.of("original", "rendered", "preview", "placeholder", "hls", "dash", "captions", "embed", "info");
  // CDN URL building lives in CdnUrls, which CalmLensAppClient shares.
  private static String id(String value) { return CdnUrls.id(value); }
  static String encodeComponent(String value) { return CdnUrls.encodeComponent(value); }
  static String serializeTransform(ImageTransformOptions transform) { return CdnUrls.serializeTransform(transform); }
  private static String assetSegment(JsonObject o) { return CdnUrls.assetSegment(o); }
  private static String viewerClaimsQuery(JsonElement claims) { return CdnUrls.viewerClaimsQuery(claims); }
  private static String resourceOf(JsonObject o) { return CdnUrls.resourceOf(o); }
  private static String appendAssetLocation(String assetUrl, JsonObject o, Object transform) { return CdnUrls.appendAssetLocation(assetUrl, o, transform); }
  private static final Pattern TRANSFORM_OPTION_NAME = CdnUrls.TRANSFORM_OPTION_NAME;
  private static final Set<String> TRANSFORM_COLOUR_KEYS = CdnUrls.TRANSFORM_COLOUR_KEYS;
  /** Options that are text even when it reads as a number, such as {@code aspectRatio=1.5}. */
  private static final Set<String> TRANSFORM_TEXT_KEYS = Set.of("overlays.*.text", "pages", "aspectRatio");
  private static final Pattern HEX_COLOUR = CdnUrls.HEX_COLOUR;
  private static final Pattern TRANSFORM_INDEX_PART = CdnUrls.TRANSFORM_INDEX_PART;
  private static String transformColourKey(String key) { return CdnUrls.transformColourKey(key); }

  /**
   * The asset URL of a path: an asset URL ({@code …/assets/{projectId}/{asset}}) as it is, and a
   * resource URL beneath one, such as a URL signed for {@code original}, cut back to the asset URL
   * its resources are paths beneath.
   */
  static String assetUrlOf(String path) {
    String trimmed = path.replaceAll("/+$", "");
    List<String> parts = List.of(trimmed.split("/", -1));
    int assets = parts.lastIndexOf("assets");
    return assets >= 3 && parts.size() > assets + 3 ? String.join("/", parts.subList(0, assets + 3)) : trimmed;
  }

  /** Header carrying {@code v1=<hex>} HMAC-SHA256 signatures (comma-separated during secret rotation). */
  public static final String WEBHOOK_SIGNATURE_HEADER = "x-calmlens-signature";
  /** Header carrying the delivery's Unix timestamp in seconds, which is part of the signed content. */
  public static final String WEBHOOK_TIMESTAMP_HEADER = "x-calmlens-timestamp";
  /** Header carrying the delivery ID; it stays the same across retries of one delivery. */
  public static final String WEBHOOK_DELIVERY_HEADER = "x-calmlens-delivery";
  /** Deliveries whose timestamp is further than this from the receiver's clock are rejected. */
  public static final long WEBHOOK_SIGNATURE_TOLERANCE_SECONDS = 300;
  /** The longest signed asset URL lifetime the API accepts, in seconds: 24 hours. */
  public static final long MAX_SIGNED_URL_EXPIRES_IN_SECONDS = 24 * 60 * 60;

  private static final Pattern HEADER_NAME = Pattern.compile("[!#$%&'*+.^_`|~0-9A-Za-z-]+");
  private static final Set<String> RESTRICTED_HEADERS = Set.of("connection", "content-length", "expect", "host", "upgrade", "x-api-key");
  /** Headers the SDK sets on API requests, which {@link RequestOptions} can't set either. */
  private static final Set<String> SDK_HEADERS = Set.of("accept", "content-type", "idempotency-key", "user-agent", "x-calmlens-client", "x-calmlens-upload");
  /** The API deadline of each request attempt when {@link Builder#timeout(Duration)} is not set: 120 seconds. */
  public static final Duration DEFAULT_TIMEOUT = Duration.ofSeconds(120);
  /** Automatic retries when {@link Builder#maxRetries(int)} is not set. */
  public static final int DEFAULT_MAX_RETRIES = 2;
  /** The largest API response body read when {@link Builder#maxResponseBytes(long)} is not set: 32 MiB. */
  public static final long DEFAULT_MAX_RESPONSE_BYTES = 32L * 1024 * 1024;
  /** Content larger than this is uploaded in parts of this size when {@link Builder#partSizeBytes(long)} is not set: 8 MiB. */
  public static final long DEFAULT_PART_SIZE_BYTES = 8L * 1024 * 1024;
  /** The smallest {@link Builder#partSizeBytes(long)}: every part but the last is at least 5 MiB. */
  public static final long MIN_PART_SIZE_BYTES = 5L * 1024 * 1024;
  /** The largest {@link Builder#partSizeBytes(long)}: 64 MiB. */
  public static final long MAX_PART_SIZE_BYTES = 64L * 1024 * 1024;
  /**
   * The longest idempotency key of an upload sent in parts, or of lenses sent in more than one
   * request: each part's key adds {@code :part-<n>}, and each request's {@code :chunk-<n>}.
   */
  static final int MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH = 240;
  /** The backoff before the first retry is up to this long; it doubles per retry. */
  public static final Duration RETRY_BASE_DELAY = Duration.ofMillis(500);
  /** The longest backoff before a retry. */
  public static final Duration RETRY_MAX_DELAY = Duration.ofSeconds(8);
  /** A {@code Retry-After} longer than this is not waited out: the error goes back to the caller. */
  public static final Duration RETRY_AFTER_MAX = Duration.ofSeconds(60);
  /** {@code cdn.signAssetUrl}'s lifetime when none is given, in seconds: 15 minutes. */
  public static final long DEFAULT_SIGNED_URL_EXPIRES_IN_SECONDS = 900;
  /** {@code clientTokens.sign}'s lifetime when none is given, in seconds: 10 minutes. */
  public static final int DEFAULT_CLIENT_TOKEN_EXPIRES_IN_SECONDS = 600;
  /** The longest a client token lasts, in seconds: 1 hour. */
  public static final int MAX_CLIENT_TOKEN_EXPIRES_IN_SECONDS = 3600;
  /** {@code assets.waitForDecision}'s timeout when none is given. */
  public static final Duration DEFAULT_DECISION_TIMEOUT = Duration.ofSeconds(60);
  /**
   * The longest {@code waitTimeout} an {@code assets.retrieve} that waits for a decision takes, and
   * what each {@code waitForDecision} check sends at most.
   */
  public static final Duration MAX_DECISION_WAIT = Duration.ofSeconds(30);
  /**
   * How much longer than its {@code waitTimeout} a request the API may hold waits for its response,
   * whatever the client's timeout.
   */
  public static final Duration HELD_RESPONSE_TIMEOUT_MARGIN = Duration.ofSeconds(10);
  /** The wait before the check after one answered pending before its {@code waitTimeout} passed. */
  public static final Duration DECISION_POLL_FIRST_DELAY = Duration.ofMillis(500);
  /** How much longer each {@code waitForDecision} wait is than the one before. */
  public static final double DECISION_POLL_DELAY_FACTOR = 1.5;
  /** The longest wait between {@code waitForDecision} checks. */
  public static final Duration DECISION_POLL_MAX_DELAY = Duration.ofSeconds(2);

  private final AssetService assets = new AssetService();
  private final TextService text = new TextService();
  private final FolderService folders = new FolderService();
  private final AuthorService authors = new AuthorService();
  private final ProjectService projects = new ProjectService();
  private final DiscussionService discussions = new DiscussionService();
  private final CustomDomainService domains = new CustomDomainService();
  private final SharedPageService sharedPages = new SharedPageService();
  private final ThreadService threads = new ThreadService();
  private final PostService posts = new PostService();
  private final ClientTokenService clientTokens = new ClientTokenService();
  private final HashListService hashLists = new HashListService();
  private final PolicyService policies = new PolicyService();
  private final LensService lenses = new LensService();
  private final UploaderService uploaders = new UploaderService();
  private final MetadataFieldService metadataFields = new MetadataFieldService();
  private final EventService events = new EventService();
  private final CdnService cdn = new CdnService();

  /** @return asset uploads, moderation, listing and management */
  public AssetService assets() { return assets; }
  /** @return text moderation */
  public TextService text() { return text; }
  /** @return folders */
  public FolderService folders() { return folders; }
  /** @return the project's authors: each {@code authorId} its uploads name, and each reader of hosted Comments, with strikes and a status */
  public AuthorService authors() { return authors; }
  /** @return the project's settings */
  public ProjectService projects() { return projects; }
  /** @return discussion imports for this project */
  public DiscussionService discussions() { return discussions; }
  /** @return the project's custom domains: hostnames of your own that serve its assets */
  public CustomDomainService domains() { return domains; }
  /** @return the project's shared pages: pages that show a folder or chosen assets to anyone with the link */
  public SharedPageService sharedPages() { return sharedPages; }
  /** @return a project's discussion threads */
  public ThreadService threads() { return threads; }
  /** @return a project's discussion posts, in any status, for moderators */
  public PostService posts() { return posts; }
  /** @return client token signing for browsers and apps, done locally */
  public ClientTokenService clientTokens() { return clientTokens; }
  /** @return hash lists that image uploads are compared with */
  public HashListService hashLists() { return hashLists; }
  /** @return moderation policies, shared by the project's organisation */
  public PolicyService policies() { return policies; }
  /** @return the project's lenses */
  public LensService lenses() { return lenses; }
  /** @return the project's uploaders */
  public UploaderService uploaders() { return uploaders; }
  /** @return the project's metadata fields */
  public MetadataFieldService metadataFields() { return metadataFields; }
  /** @return the events feed */
  public EventService events() { return events; }
  /** @return CDN URLs and downloads */
  public CdnService cdn() { return cdn; }

  /**
   * This client's asynchronous form: the same operations, each returning a {@link
   * java.util.concurrent.CompletableFuture}. It shares this client's connection, settings and lens
   * cache, and closing this client stops it.
   *
   * @return the asynchronous client
   */
  public CalmLensServerClientAsync async() { return new CalmLensServerClientAsync(this, asyncExecutor.get()); }

  private final String apiKey, projectId, baseUrl, cdnBaseUrl, userAgent;
  private final Duration timeout, uploadTimeout;
  private final int maxRetries;
  private final long maxResponseBytes;
  private final long partSizeBytes;
  private final Transport transport;
  private final HttpClient ownedHttpClient;
  private final Sleeper sleeper;
  private final LongSupplier nanoTime;
  private final AtomicBoolean closed;
  private final LensCache lensCache;
  private final InterruptedUploads interruptedUploads;
  /** The executor of {@link #async()} calls: the builder's, or a pool made on first use and shut down on close. */
  private final AsyncExecutor asyncExecutor;

  /** The async executor, made lazily so clients that never call {@link #async()} start no threads. */
  private static final class AsyncExecutor {
    private final java.util.concurrent.@Nullable ExecutorService given;
    private java.util.concurrent.@Nullable ExecutorService owned;
    private boolean closed;

    AsyncExecutor(java.util.concurrent.@Nullable ExecutorService given) { this.given = given; }

    synchronized java.util.concurrent.Executor get() {
      if (given != null) return given;
      if (closed) throw CalmLensException.of(ErrorCodes.SDK_CLIENT_CLOSED, "The client is closed");
      if (owned == null) {
        java.util.concurrent.atomic.AtomicInteger count = new java.util.concurrent.atomic.AtomicInteger();
        owned = java.util.concurrent.Executors.newCachedThreadPool(task -> {
          Thread thread = new Thread(task, "calmlens-async-" + count.incrementAndGet());
          thread.setDaemon(true);
          return thread;
        });
      }
      return owned;
    }

    synchronized void close() {
      closed = true;
      if (owned != null) owned.shutdown();
    }
  }
  /** Headers added to every request: a derived client's {@link RequestOptions#getHeaders()}. */
  private final Map<String, String> extraHeaders;
  /** Query parameters and body fields added to every request: a derived client's extras. */
  private final Map<String, Object> extraQuery, extraBody;
  /** The operation a derived client makes, for the request listener and logs. */
  private final @Nullable String operation;
  /** The deadline each call of this client gets ({@link RequestOptions#getDeadline()}), or null. */
  private final @Nullable Duration deadline;
  /** When the call this client makes must end, on {@link #nanoTime}'s clock, or null without a deadline. */
  private final @Nullable Long deadlineAt;
  /** The {@code Idempotency-Key} of the call this client makes, or null. */
  private final @Nullable String callIdempotencyKey;
  private final @Nullable RequestListener listener;
  private final boolean responseValidation;
  private final System.Logger logger;
  private final System.Logger.Level logLevel;
  /** The wall clock that signed URLs and upload tokens expire by: the system's, or a mock's. */
  private LongSupplier currentTimeMillis = System::currentTimeMillis;

  static {
    com.calmlens.internal.ClientAccess.Holder.install(new com.calmlens.internal.ClientAccess() {
      @Override public CalmLensServerClient build(Builder builder, Transport transport, Sleeper sleeper, LongSupplier nanoTime,
          int defaultMaxRetries) {
        return new CalmLensServerClient(builder, transport, sleeper, nanoTime, defaultMaxRetries);
      }

      @Override public SignedClientToken signClientToken(String apiKey, String projectId, ClientTokenSignParams params, long now, String nonce) {
        return CalmLensServerClient.signClientToken(apiKey, projectId, params, now, nonce);
      }

      @Override public String apiKey(CalmLensServerClient client) { return client.apiKey; }

      @Override public void setClock(CalmLensServerClient client, LongSupplier currentTimeMillis) { client.currentTimeMillis = currentTimeMillis; }

      @Override public String signAssetGrant(String apiKey, String projectId, String asset, String scope, long expirySeconds) {
        return CalmLensServerClient.signAssetGrant(apiKey, projectId, asset, scope, expirySeconds);
      }

      @Override public CalmLensException transportError(Throwable failure) { return CalmLensServerClient.transportError(failure); }

      @Override public CdnResponse cdnResponse(Transport.Response response, InputStream body) { return new CdnResponse(response, body); }

      @Override public boolean isAcceptedUploadMimeType(String mimeType) { return CalmLensServerClient.isAcceptedUploadMimeType(mimeType); }

      @Override public String rejectedUploadMimeTypeMessage(String mimeType) { return CalmLensServerClient.rejectedUploadMimeTypeMessage(mimeType); }

      @Override public String encodeComponent(String value) { return CalmLensServerClient.encodeComponent(value); }

      @Override public TransformSelector parseTransformSelector(String selector) { return CalmLensServerClient.parseTransformSelector(selector); }

      @Override public TransformProblems checkTransformOptions(JsonElement options) { return CalmLensServerClient.checkTransformOptions(options); }
    });
  }

  /** Lenses ensured by a client and the clients derived from it, and the requests in flight. */
  private static final class LensCache {
    final Map<String, Lens> ensured = new ConcurrentHashMap<>();
    final Map<String, java.util.concurrent.CompletableFuture<Void>> pending = new ConcurrentHashMap<>();
  }

  /** How many interrupted split uploads a client remembers, most recent first. */
  private static final int MAX_INTERRUPTED_UPLOADS = 1000;

  /**
   * The caller's idempotency keys of split uploads this client (and the clients derived from it)
   * started but didn't finish, so a later call with the same key asks which parts the API has
   * before sending any. Only the most recent {@link #MAX_INTERRUPTED_UPLOADS} are kept: a key
   * forgotten, or a call in another process, sends part 1 again, which the API replays.
   */
  private static final class InterruptedUploads {
    private final Map<String, Boolean> keys = new LinkedHashMap<>(16, 0.75f, true) {
      @Override protected boolean removeEldestEntry(Map.Entry<String, Boolean> eldest) { return size() > MAX_INTERRUPTED_UPLOADS; }
    };

    synchronized void add(String key) { keys.put(key, Boolean.TRUE); }

    synchronized boolean contains(String key) { return keys.containsKey(key); }

    synchronized void remove(String key) { keys.remove(key); }
  }

  /**
   * A client for the production API with default options. Prefer {@link #builder()} or {@link #fromEnv()}.
   *
   * @param apiKey a project API key
   * @param projectId the project ID
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_CONFIG} for a missing key or project, or
   *     a key that can't be sent as a header
   */
  public CalmLensServerClient(String apiKey, String projectId) { this(builder().apiKey(apiKey).projectId(projectId), null, null, null, DEFAULT_MAX_RETRIES); }

  /** A client like {@code base} with other deadlines, retries or headers, sharing its transport, state and lens cache. */
  private CalmLensServerClient(CalmLensServerClient base, Duration timeout, @Nullable Duration uploadTimeout, int maxRetries, Map<String, String> extraHeaders,
      Map<String, Object> extraQuery, Map<String, Object> extraBody, @Nullable String operation, @Nullable Duration deadline, @Nullable Long deadlineAt,
      @Nullable String callIdempotencyKey) {
    this.apiKey = base.apiKey;
    this.projectId = base.projectId;
    this.baseUrl = base.baseUrl;
    this.cdnBaseUrl = base.cdnBaseUrl;
    this.userAgent = base.userAgent;
    this.timeout = timeout;
    this.uploadTimeout = uploadTimeout;
    this.maxRetries = maxRetries;
    this.maxResponseBytes = base.maxResponseBytes;
    this.partSizeBytes = base.partSizeBytes;
    this.transport = base.transport;
    this.ownedHttpClient = null;
    this.sleeper = base.sleeper;
    this.nanoTime = base.nanoTime;
    this.closed = base.closed;
    this.lensCache = base.lensCache;
    this.interruptedUploads = base.interruptedUploads;
    this.asyncExecutor = base.asyncExecutor;
    this.currentTimeMillis = base.currentTimeMillis;
    this.extraHeaders = extraHeaders;
    this.extraQuery = extraQuery;
    this.extraBody = extraBody;
    this.operation = operation;
    this.deadline = deadline;
    this.deadlineAt = deadlineAt;
    this.callIdempotencyKey = callIdempotencyKey;
    this.listener = base.listener;
    this.responseValidation = base.responseValidation;
    this.logger = base.logger;
    this.logLevel = base.logLevel;
  }

  private CalmLensServerClient(Builder options, @Nullable Transport override, @Nullable Sleeper sleeper, @Nullable LongSupplier nanoTime, int defaultMaxRetries) {
    int retries = options.maxRetries != null ? options.maxRetries : defaultMaxRetries;
    // Validate every option before building anything.
    if (options.apiKey == null || options.apiKey.isBlank() || options.projectId == null || options.projectId.isBlank())
      throw config("API key and project ID are required");
    // Only what can be sent as a header is checked: the API decides whether a key is real.
    if (!options.apiKey.chars().allMatch(c -> c >= 0x21 && c <= 0x7e)) throw config("API key must be printable ASCII without spaces");
    if (options.projectId.equals(".") || options.projectId.equals("..")) throw config("Project ID is invalid");
    positive("timeout", options.timeout, false);
    positive("connectTimeout", options.connectTimeout, false);
    positive("uploadTimeout", options.uploadTimeout, true);
    if (retries < 0 || retries > 10) throw config("maxRetries must be between 0 and 10");
    if (options.maxResponseBytes < 1) throw config("maxResponseBytes must be a positive number of bytes");
    if (options.partSizeBytes < MIN_PART_SIZE_BYTES || options.partSizeBytes > MAX_PART_SIZE_BYTES)
      throw config("partSizeBytes must be from 5 MiB (5242880) to 64 MiB (67108864)");
    this.closed = new AtomicBoolean();
    this.lensCache = new LensCache();
    this.interruptedUploads = new InterruptedUploads();
    this.asyncExecutor = new AsyncExecutor(options.asyncExecutor);
    this.extraHeaders = Map.of();
    this.extraQuery = Map.of();
    this.extraBody = Map.of();
    this.operation = null;
    this.deadline = null;
    this.deadlineAt = null;
    this.callIdempotencyKey = null;
    this.listener = options.listener;
    this.responseValidation = options.responseValidation;
    this.logger = options.logger != null ? options.logger : System.getLogger("com.calmlens");
    this.logLevel = logLevel(options.logLevel != null ? options.logLevel : System.getenv(LOG_ENV));
    this.baseUrl = baseUrl("baseUrl", options.baseUrl);
    this.cdnBaseUrl = baseUrl("cdnBaseUrl", options.cdnBaseUrl);
    this.apiKey = options.apiKey;
    this.projectId = options.projectId;
    this.timeout = options.timeout;
    this.uploadTimeout = options.uploadTimeout;
    this.maxRetries = retries;
    this.maxResponseBytes = options.maxResponseBytes;
    this.partSizeBytes = options.partSizeBytes;
    checkAppInfo(options.appName, options.appVersion, options.appUrl);
    this.userAgent = "calmlens-java/" + VERSION + " (java/" + Runtime.version() + ")"
        + (options.appName == null ? "" : " " + options.appName + (options.appVersion == null ? "" : "/" + options.appVersion)
            + (options.appUrl == null ? "" : " (" + options.appUrl + ")"));
    this.sleeper = sleeper != null ? sleeper : delay -> Thread.sleep(delay.toMillis());
    this.nanoTime = nanoTime != null ? nanoTime : System::nanoTime;
    Transport custom = override != null ? override : options.transport;
    if (custom != null) {
      this.transport = custom;
      this.ownedHttpClient = null;
    } else {
      HttpClient http = options.httpClient;
      this.ownedHttpClient = http == null
          ? HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).connectTimeout(options.connectTimeout).build()
          : null;
      this.transport = new JdkHttpTransport(http != null ? http : ownedHttpClient);
    }
  }

  private static void positive(String name, Duration value, boolean optional) {
    if (value == null ? !optional : value.isZero() || value.isNegative()) throw config(name + " must be a positive duration");
  }

  /**
   * Keeps the user agent's {@code name/version (url)} shape: printable ASCII, a name without spaces,
   * slashes or parentheses, a version without spaces or parentheses, and a URL without parentheses.
   */
  private static void checkAppInfo(@Nullable String name, @Nullable String version, @Nullable String url) {
    if (name == null && version == null && url == null) return;
    if (name == null || !name.matches("[!-'*-.0-~]+") || (version != null && !version.matches("[!-'*-~]+"))
        || (url != null && !url.matches("[ -'*-~]*"))) {
      throw config("appInfo needs a name without spaces, slashes or parentheses, a version without spaces or parentheses, "
          + "and a url without parentheses, in printable ASCII");
    }
  }

  private static CalmLensException config(String message) { return CalmLensException.of(ErrorCodes.SDK_INVALID_CONFIG, message); }

  /** The most assets one {@code assets.batch} request takes. */
  public static final int ASSET_BATCH_MAX_ASSETS = 500;

  /** Refuses missing batch params; the API judges their size, IDs and operation. */
  static void validateBatch(@Nullable AssetBatchParams options) {
    if (options == null) throw argument("Batch params are required");
  }

  private static CalmLensException argument(String message) { return CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, message); }

  private static CalmLensException payloadError(String message) { return CalmLensException.of(ErrorCodes.UPLOAD_PAYLOAD_INVALID, message); }

  private static String baseUrl(String option, String value) {
    URI uri;
    try { uri = value == null ? null : new URI(value); }
    catch (URISyntaxException cause) { throw CalmLensException.of(ErrorCodes.SDK_INVALID_CONFIG, option + " must be an absolute http(s) URL", cause); }
    if (uri == null || uri.getHost() == null || !("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme())))
      throw config(option + " must be an absolute http(s) URL");
    return value.replaceAll("/+$", "");
  }

  private static String loadVersion() {
    try (InputStream in = CalmLensServerClient.class.getResourceAsStream("sdk.properties")) {
      Properties properties = new Properties();
      if (in != null) properties.load(in);
      String version = properties.getProperty("version", "");
      return version.isEmpty() || version.startsWith("$") ? "0.0.0-dev" : version;
    } catch (IOException unreadable) {
      return "0.0.0-dev";
    }
  }

  /** The environment variable that sets the log level: {@code off}, {@code info} or {@code debug}. */
  public static final String LOG_ENV = "CALMLENS_LOG";

  /** The environment variable {@link #fromEnv()} reads the API key from. */
  public static final String API_KEY_ENV = "CALMLENS_API_KEY";
  /** The environment variable {@link #fromEnv()} reads the project ID from. */
  public static final String PROJECT_ID_ENV = "CALMLENS_PROJECT_ID";
  /** The environment variable {@link #fromEnv()} reads the API base URL from. */
  public static final String BASE_URL_ENV = "CALMLENS_BASE_URL";

  /**
   * A builder with production defaults and no credentials: set {@link Builder#apiKey(String)} and
   * {@link Builder#projectId(String)}, or call {@link Builder#fromEnv()}, before {@link
   * Builder#build()}.
   *
   * @return the builder
   */
  public static Builder builder() { return new Builder(); }

  /**
   * A client configured from the environment: see {@link Builder#fromEnv()}.
   *
   * @return the client
   * @throws ConfigurationException when the API key or project ID is missing
   */
  public static CalmLensServerClient fromEnv() { return builder().fromEnv().build(); }

  /** Client options. Every option is validated by {@link #build()}. */
  @com.calmlens.internal.JvmOnly
  public static final class Builder {
    private @Nullable String apiKey, projectId;
    private String baseUrl = DEFAULT_BASE_URL, cdnBaseUrl = DEFAULT_CDN_BASE_URL;
    private Duration timeout = DEFAULT_TIMEOUT;
    private Duration connectTimeout = Duration.ofSeconds(10);
    private Duration uploadTimeout;
    /** Null until set, so the mock can default to none. */
    private Integer maxRetries;
    private long maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES;
    private long partSizeBytes = DEFAULT_PART_SIZE_BYTES;
    private Transport transport;
    private HttpClient httpClient;
    private @Nullable String appName, appVersion, appUrl, logLevel;
    private @Nullable RequestListener listener;
    private System.Logger logger;
    private java.util.concurrent.@Nullable ExecutorService asyncExecutor;
    private boolean responseValidation;

    private Builder() {}

    /**
     * Names your integration in the {@code User-Agent}, as {@code name/version (url)}, so CalmLens
     * can tell plugins and platforms apart.
     *
     * @param name your app or plugin's name
     * @param version its version, or null
     * @param url its website, or null
     * @return this builder
     */
    public Builder appInfo(String name, @Nullable String version, @Nullable String url) {
      appName = name;
      appVersion = version;
      appUrl = url;
      return this;
    }

    /**
     * Where the client logs retries and failures ({@code info}) and every request ({@code debug}),
     * through {@code System.Logger}, which routes to SLF4J, Log4j or {@code java.util.logging}. It
     * never logs the API key, bodies, query strings or signed URLs. {@code com.calmlens} by default.
     *
     * @param value the logger
     * @return this builder
     */
    public Builder logger(System.Logger value) { logger = value; return this; }

    /**
     * How much the client logs: {@code off}, {@code info} or {@code debug}; the {@value #LOG_ENV}
     * environment variable, else {@code off}, by default.
     *
     * @param value the level
     * @return this builder
     */
    public Builder logLevel(String value) { logLevel = value; return this; }

    /**
     * @param value receives every request attempt: its operation, method, path, attempt, status,
     *     request ID, duration and the delay before a retry
     * @return this builder
     */
    public Builder requestListener(RequestListener value) { listener = value; return this; }

    /**
     * The threads that run {@link CalmLensServerClient#async()} calls; an unbounded pool of daemon
     * threads, shut down by {@link CalmLensServerClient#close()}, by default. One you supply is not
     * shut down.
     *
     * @param value the executor
     * @return this builder
     */
    public Builder asyncExecutor(java.util.concurrent.ExecutorService value) { asyncExecutor = value; return this; }

    /**
     * Checks every response model for the fields the API always sends as soon as it is read, so a
     * malformed response fails at once with {@code sdk/invalid-response} rather than when a getter
     * reads the missing field. Off by default.
     *
     * @param value whether to check responses
     * @return this builder
     */
    public Builder responseValidation(boolean value) { responseValidation = value; return this; }

    /** @param value a project API key @return this builder */
    public Builder apiKey(String value) { apiKey = value; return this; }

    /** @param value the project ID @return this builder */
    public Builder projectId(String value) { projectId = value; return this; }

    /**
     * Reads the API key, project ID and API base URL from the {@code calmlens.apiKey}, {@code
     * calmlens.projectId} and {@code calmlens.baseUrl} system properties, or else the {@value
     * #API_KEY_ENV}, {@value #PROJECT_ID_ENV} and {@value #BASE_URL_ENV} environment variables. A
     * property set, even to an empty string, takes the variable's place. A setting neither has
     * keeps its current value.
     *
     * @return this builder
     */
    public Builder fromEnv() {
      String key = setting("calmlens.apiKey", API_KEY_ENV), project = setting("calmlens.projectId", PROJECT_ID_ENV),
          base = setting("calmlens.baseUrl", BASE_URL_ENV);
      if (key != null) apiKey = key;
      if (project != null) projectId = project;
      if (base != null) baseUrl = base;
      return this;
    }

    /** The system property, which overrides the variable even when empty (unset), or else the variable. */
    private static @Nullable String setting(String property, String variable) {
      String value = System.getProperty(property);
      if (value == null) value = System.getenv(variable);
      return value == null || value.isEmpty() ? null : value;
    }

    /** @param value the API base URL, such as {@code http://localhost:6110/v1} @return this builder */
    public Builder baseUrl(String value) { baseUrl = value; return this; }

    /** @param value the CDN base URL @return this builder */
    public Builder cdnBaseUrl(String value) { cdnBaseUrl = value; return this; }

    /**
     * Deadline of each API request attempt, from sending it to reading its response body (120
     * seconds by default). Text uploads use it too; binary uploads use {@link
     * #uploadTimeout(Duration)}. For {@code cdn.serve} it ends when the response headers arrive, and
     * a CDN stream then fails when no data arrives for this long.
     *
     * @param value a positive duration
     * @return this builder
     */
    public Builder timeout(Duration value) { timeout = value; return this; }

    /** @param value time allowed to open a connection (10 seconds by default) @return this builder */
    public Builder connectTimeout(Duration value) { connectTimeout = value; return this; }

    /**
     * Deadline of each binary upload attempt (file, byte and stream content and multipart parts).
     * There is none by default, so large files are never cut off; text content and URL submissions
     * use {@link #timeout(Duration)}. Override it per call with {@link
     * RequestOptions.Builder#setUploadTimeout(Duration)}.
     *
     * @param value a positive duration, or null for no limit
     * @return this builder
     */
    public Builder uploadTimeout(Duration value) { uploadTimeout = value; return this; }

    /**
     * Automatic retries for reads, uploads and writes with an idempotency key (2 by default; 0
     * disables them).
     *
     * @param value 0 to 10
     * @return this builder
     */
    public Builder maxRetries(int value) { maxRetries = value; return this; }

    /**
     * The largest API response body the client reads (32 MiB by default). A larger declared {@code
     * Content-Length} or body fails with {@link ErrorCodes#SDK_RESPONSE_TOO_LARGE}; {@code cdn.serve}
     * bodies are not limited.
     *
     * @param value a positive number of bytes
     * @return this builder
     */
    public Builder maxResponseBytes(long value) { maxResponseBytes = value; return this; }

    /**
     * Content larger than this many bytes, whose size the client knows and can read again (bytes,
     * base64 and files, not streams or text), is uploaded in parts of this size (8 MiB by default).
     * Each part is retried on its own, and calling {@code assets.create} or {@code assets.classify}
     * again with the same idempotency key resumes an interrupted upload.
     *
     * @param value 5 MiB (5242880) to 64 MiB (67108864)
     * @return this builder
     */
    public Builder partSizeBytes(long value) { partSizeBytes = value; return this; }

    /**
     * Sends requests through {@code value} instead of the built-in {@link HttpClient}.
     *
     * @param value the transport
     * @return this builder
     */
    public Builder transport(Transport value) { transport = value; return this; }

    /**
     * Uses your own {@link HttpClient} (proxy, TLS, executor). The client does not close it. It
     * should not follow redirects.
     *
     * @param value the HTTP client
     * @return this builder
     */
    public Builder httpClient(HttpClient value) { httpClient = value; return this; }

    /**
     * @return a new client
     * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_CONFIG} for invalid options
     */
    public CalmLensServerClient build() { return new CalmLensServerClient(this, null, null, null, DEFAULT_MAX_RETRIES); }

    @Override public String toString() {
      return "CalmLensServerClient.Builder[projectId=" + projectId + ", baseUrl=" + baseUrl + ", cdnBaseUrl=" + cdnBaseUrl + "]";
    }
  }

  /**
   * Stops the client: later calls fail with {@link ErrorCodes#SDK_CLIENT_CLOSED}. On Java 21 and
   * later this also closes the built-in {@link HttpClient}; an {@code httpClient} you supplied is
   * left open.
   */
  @Override public void close() {
    if (!closed.compareAndSet(false, true)) return;
    asyncExecutor.close();
    // HttpClient implements AutoCloseable from Java 21; on Java 17 it is released by garbage collection.
    if (ownedHttpClient instanceof AutoCloseable closeable) {
      try { closeable.close(); } catch (Exception ignored) { /* already closing */ }
    }
  }

  @Override public String toString() {
    return "CalmLensServerClient[projectId=" + projectId + ", baseUrl=" + baseUrl + ", cdnBaseUrl=" + cdnBaseUrl + "]";
  }

  /**
   * A client whose calls use other deadlines, retries or headers, sharing this client's
   * credentials, connection and lens cache. This client is unchanged, and closing either closes
   * both.
   *
   * <pre>{@code
   * var patient = client.withRequestOptions(RequestOptions.builder().setTimeout(Duration.ofMinutes(5)).setMaxRetries(5).build());
   * }</pre>
   *
   * @param options {@code timeout}, {@code uploadTimeout}, {@code maxRetries}, headers and a
   *     {@code deadline}, which starts with each call; an idempotency key belongs to one call, so it
   *     is refused here
   * @return the derived client
   * @throws InvalidArgumentException for invalid options
   */
  public CalmLensServerClient withRequestOptions(RequestOptions options) {
    if (options == null) throw argument("Request options are required");
    if (options.getIdempotencyKey().isPresent()) throw argument("An idempotency key applies to one call; pass it to that call");
    // Its deadline starts with each call, not now.
    return with(options, operation, false);
  }

  /** A client for one call: see {@link #with(RequestOptions, String, boolean)}. */
  private CalmLensServerClient with(@Nullable RequestOptions options, @Nullable String operationName) { return with(options, operationName, true); }

  /**
   * A client for one operation: this one's settings, the overrides in {@code options} and {@code
   * name} for logs and listeners. When {@code startsCall}, its deadline starts now; a call made
   * within another (this client already has a deadline) keeps the earlier one.
   */
  private CalmLensServerClient with(@Nullable RequestOptions options, @Nullable String operationName, boolean startsCall) {
    if (options == null) options = RequestOptions.none();
    Duration callDeadline = options.getDeadline().orElse(deadline);
    if (options.getDeadline().isPresent()) checkDeadline(options.getDeadline().get());
    Long callDeadlineAt = deadlineAt;
    Duration starting = deadlineAt == null ? callDeadline : options.getDeadline().orElse(null);
    if (startsCall && starting != null) {
      long at = nanoTime.getAsLong() + starting.toNanos();
      callDeadlineAt = callDeadlineAt == null ? at : Math.min(callDeadlineAt, at);
    }
    String key = options.getIdempotencyKey().orElse(null);
    if (options.getTimeout().isEmpty() && options.getUploadTimeout().isEmpty() && options.getMaxRetries().isEmpty()
        && options.getHeaders().isEmpty() && options.getExtraQuery().isEmpty() && options.getExtraBody().isEmpty()
        && Objects.equals(operationName, operation) && Objects.equals(callDeadline, deadline) && Objects.equals(callDeadlineAt, deadlineAt)
        && key == null && callIdempotencyKey == null) return this;
    Duration callTimeout = options.getTimeout().orElse(timeout);
    Duration callUploadTimeout = options.getUploadTimeout().orElse(uploadTimeout);
    int retries = options.getMaxRetries().orElse(maxRetries);
    if (callTimeout.isZero() || callTimeout.isNegative()) throw argument("timeout must be a positive duration");
    if (callUploadTimeout != null && (callUploadTimeout.isZero() || callUploadTimeout.isNegative())) throw argument("uploadTimeout must be a positive duration");
    if (retries < 0 || retries > 10) throw argument("maxRetries must be between 0 and 10");
    Map<String, String> headers = new LinkedHashMap<>(extraHeaders);
    options.getHeaders().forEach((name, value) -> {
      if (name != null && SDK_HEADERS.contains(name.toLowerCase(Locale.ROOT))) throw argument("Header " + name + " cannot be set");
      header(headers, name, value);
    });
    Map<String, Object> query = new LinkedHashMap<>(extraQuery), fields = new LinkedHashMap<>(extraBody);
    query.putAll(options.getExtraQuery());
    fields.putAll(options.getExtraBody());
    return new CalmLensServerClient(this, callTimeout, callUploadTimeout, retries, Collections.unmodifiableMap(headers),
        Collections.unmodifiableMap(query), Collections.unmodifiableMap(fields), operationName, callDeadline, callDeadlineAt, key);
  }

  /** Refuses a deadline that isn't a positive whole number of milliseconds, as every SDK does. */
  private static void checkDeadline(Duration value) {
    if (value.isZero() || value.isNegative() || value.toNanos() % 1_000_000 != 0)
      throw argument("deadline must be a positive whole number of milliseconds");
  }

  /** This client for one page of a list: each page gets the call's deadline anew. */
  private CalmLensServerClient forPage() {
    if (deadline == null) return this;
    return new CalmLensServerClient(this, timeout, uploadTimeout, maxRetries, extraHeaders, extraQuery, extraBody, operation, deadline,
        nanoTime.getAsLong() + deadline.toNanos(), callIdempotencyKey);
  }

  /**
   * {@code call} with its attempt's deadline ending at the call's, if that comes first. No attempt
   * starts once the call's deadline has passed: that is {@link ErrorCodes#SDK_TIMEOUT}.
   */
  private Call withinDeadline(Call call) {
    if (deadlineAt == null) return call;
    long left = deadlineAt - nanoTime.getAsLong();
    if (left <= 0) throw CalmLensException.of(ErrorCodes.SDK_TIMEOUT, "The call's deadline passed");
    Duration remaining = Duration.ofNanos(left);
    if (call.timeout() != null && call.timeout().compareTo(remaining) <= 0) return call;
    return new Call(call.method(), call.url(), call.headers(), call.body(), remaining, call.retryable());
  }

  /** Whether a retry after {@code wait} would still start before the call's deadline. */
  private boolean startsInTime(Duration wait) {
    return deadlineAt == null || nanoTime.getAsLong() + wait.toNanos() < deadlineAt;
  }

  private static @Nullable String key(@Nullable RequestOptions options) { return options == null ? null : options.getIdempotencyKey().orElse(null); }

  /** @return the project this client works in */
  public String getProjectId() { return projectId; }

  /** @return the API base URL */
  public String getBaseUrl() { return baseUrl; }

  /** @return the CDN base URL */
  public String getCdnBaseUrl() { return cdnBaseUrl; }

  /** @return the deadline of each API request attempt */
  public Duration getTimeout() { return timeout; }

  /** @return the deadline of each binary upload attempt; empty for none */
  public java.util.Optional<Duration> getUploadTimeout() { return java.util.Optional.ofNullable(uploadTimeout); }

  /** @return how many times a failed read, upload or write with an idempotency key is retried */
  public int getMaxRetries() { return maxRetries; }

  /** @return the largest API response body the client reads */
  public long getMaxResponseBytes() { return maxResponseBytes; }

  /** @return the size of each part of a large upload */
  public long getPartSizeBytes() { return partSizeBytes; }

  /**
   * Sends a request to an API path the SDK has no method for yet, with this client's API key,
   * retries and error handling: a {@code GET} or {@code HEAD}, or a request with an idempotency key,
   * is retried like the SDK's own calls. Non-2xx responses throw the same exceptions. A successful
   * response's body is kept as it came, JSON or not, such as the health check's plain-text {@code
   * OK}: {@link RawResponse#getBody()} reads it as JSON, {@link RawResponse#getBodyText()} as text.
   *
   * @param method the HTTP method, such as {@code GET}
   * @param path the path beneath the API base URL, such as {@code /projects/project-1/assets}
   * @return the response
   */
  public RawResponse request(String method, String path) { return request(method, path, null, null, null); }

  /**
   * @param method the HTTP method, such as {@code POST}
   * @param path the path beneath the API base URL
   * @param query query parameters, or null; strings are sent as they are, anything else as JSON
   * @param body a JSON body: a {@code JsonElement}, params, a map or list, or null for none
   * @param requestOptions deadlines, retries, headers and an idempotency key, or null
   * @return the response
   * @see #request(String, String)
   */
  public RawResponse request(String method, String path, @Nullable Map<String, ?> query, @Nullable Object body,
      @Nullable RequestOptions requestOptions) {
    CalmLensServerClient c = with(requestOptions, null);
    if (method == null || !HEADER_NAME.matcher(method).matches()) throw argument("method must be an HTTP method");
    if (path == null || !path.startsWith("/") || path.startsWith("//")) throw argument("path must start with a single /");
    String verb = method.toUpperCase(Locale.ROOT);
    JsonObject queryJson = query == null ? null : Json.WRITE.toJsonTree(query).getAsJsonObject();
    queryJson = withExtras(queryJson, c.extraQuery);
    JsonElement json = body == null ? null : body instanceof JsonElement element ? element : Json.WRITE.toJsonTree(body);
    if (!c.extraBody.isEmpty() && (json == null || json.isJsonObject())) json = withExtras(json == null ? null : json.getAsJsonObject(), c.extraBody);
    Map<String, String> headers = c.baseHeaders("application/json");
    Transport.Body payload = null;
    if (json != null) {
      headers.put("Content-Type", "application/json");
      payload = Transport.Body.ofBytes(Json.write(json).getBytes(StandardCharsets.UTF_8));
    }
    String idempotency = key(requestOptions);
    if (idempotency != null) headers.put("Idempotency-Key", idempotencyKey(idempotency));
    boolean retryable = verb.equals("GET") || verb.equals("HEAD") || idempotency != null;
    Reply reply = c.execute(new Call(verb, baseUrl + path + query(queryJson), headers, payload, c.timeout, retryable, true));
    return new RawResponse(new ApiResponse(reply.status(), reply.headers(), reply.idempotencyKey()), reply.body());
  }

  /** Params as a JSON object: empty for null params. */
  private static JsonObject encode(@Nullable Object params) {
    if (params == null) return new JsonObject();
    JsonElement tree = Json.GSON.toJsonTree(params);
    if (!tree.isJsonObject()) throw argument("Params must be an object");
    return tree.getAsJsonObject();
  }

  /** Refuses null params where an operation needs them. */
  private static <T> T required(@Nullable T params) {
    if (params == null) throw argument("Params are required");
    return params;
  }

  // ------------------------------------------------------------------ Encoding helpers

  private static String str(JsonObject o, String key, String fallback) {
    return !o.has(key) || o.get(key).isJsonNull() ? fallback : o.get(key).getAsString();
  }

  private static boolean flag(JsonObject o, String key) { return o.has(key) && !o.get(key).isJsonNull() && o.get(key).getAsBoolean(); }

  private static JsonObject without(JsonObject o, String... keys) {
    JsonObject out = o.deepCopy();
    for (String key : keys) out.remove(key);
    return out;
  }

  /** The image transform options' schema, read once from {@link TransformSchema#JSON}. */
  private static final JsonObject TRANSFORM_OPTIONS_SCHEMA = JsonParser.parseString(TransformSchema.JSON).getAsJsonObject();

  /**
   * Checks transform options against the image transform schema, as the CDN does, and returns the
   * dotted keys it doesn't know and those whose values it refuses (or that are required and
   * missing). Null options are left out of a selector, so they are not checked. Used by the mock
   * CDN: the client leaves these rules to the CDN.
   */
  static TransformProblems checkTransformOptions(JsonElement options) {
    TransformProblems problems = new TransformProblems(new ArrayList<>(), new ArrayList<>());
    checkTransformRule(TRANSFORM_OPTIONS_SCHEMA, options, "", problems);
    return problems;
  }

  private static void checkTransformRule(JsonObject schema, JsonElement value, String key, TransformProblems problems) {
    JsonObject rule = schema;
    if (schema.has("oneOf")) {
      rule = null;
      for (JsonElement branch : schema.getAsJsonArray("oneOf")) {
        if (hasRuleType(str(branch.getAsJsonObject(), "type", null), value)) { rule = branch.getAsJsonObject(); break; }
      }
    }
    if (rule == null || !hasRuleType(str(rule, "type", null), value) || rule.has("enum") && !inEnum(rule.getAsJsonArray("enum"), value)
        || rule.has("minimum") && value.getAsBigDecimal().compareTo(rule.get("minimum").getAsBigDecimal()) < 0
        || rule.has("maximum") && value.getAsBigDecimal().compareTo(rule.get("maximum").getAsBigDecimal()) > 0
        || rule.has("maxItems") && value.getAsJsonArray().size() > rule.get("maxItems").getAsInt()) {
      problems.invalidKeys().add(key);
      return;
    }
    if ("array".equals(str(rule, "type", null))) {
      // Each item is checked under its index (overlays.0.asset).
      JsonArray items = value.getAsJsonArray();
      for (int index = 0; index < items.size(); index++)
        checkTransformRule(rule.getAsJsonObject("items"), items.get(index), key + "." + index, problems);
      return;
    }
    if (!"object".equals(str(rule, "type", null))) return;
    JsonObject object = value.getAsJsonObject();
    JsonObject properties = rule.has("properties") ? rule.getAsJsonObject("properties") : new JsonObject();
    if (rule.has("required"))
      for (JsonElement name : rule.getAsJsonArray("required")) {
        JsonElement child = object.get(name.getAsString());
        if (child == null || child.isJsonNull()) problems.invalidKeys().add(childKey(key, name.getAsString()));
      }
    List<String> names = new ArrayList<>(object.keySet());
    names.sort(null);
    for (String name : names) {
      JsonElement child = object.get(name);
      if (child.isJsonNull()) continue;
      if (properties.has(name)) checkTransformRule(properties.getAsJsonObject(name), child, childKey(key, name), problems);
      else problems.unknownKeys().add(childKey(key, name));
    }
  }

  private static String childKey(String key, String name) { return key.isEmpty() ? name : key + "." + name; }

  /** Whether a JSON value has a schema type: integers are numbers with no fraction, booleans aren't numbers. */
  private static boolean hasRuleType(String type, JsonElement value) {
    if (type == null) return true;
    boolean primitive = value.isJsonPrimitive();
    return switch (type) {
      case "object" -> value.isJsonObject();
      case "array" -> value.isJsonArray();
      case "string" -> primitive && value.getAsJsonPrimitive().isString();
      case "boolean" -> primitive && value.getAsJsonPrimitive().isBoolean();
      case "number" -> primitive && value.getAsJsonPrimitive().isNumber() && Double.isFinite(value.getAsDouble());
      case "integer" -> primitive && value.getAsJsonPrimitive().isNumber() && Double.isFinite(value.getAsDouble())
          && value.getAsBigDecimal().stripTrailingZeros().scale() <= 0;
      default -> true;
    };
  }

  /** Whether a value is one of an enum's, comparing numbers by value. */
  private static boolean inEnum(JsonArray values, JsonElement value) {
    for (JsonElement allowed : values) {
      if (allowed.isJsonPrimitive() && allowed.getAsJsonPrimitive().isNumber() && value.isJsonPrimitive() && value.getAsJsonPrimitive().isNumber()) {
        if (allowed.getAsBigDecimal().compareTo(value.getAsBigDecimal()) == 0) return true;
      } else if (allowed.equals(value)) return true;
    }
    return false;
  }

  /** A CDN selector as the CDN reads it: an optional lens and the transform options, each null when absent. */

  private static final Pattern SELECTOR_LENS = Pattern.compile("^[a-z0-9-]{1,50}$");
  private static final Pattern SELECTOR_NUMBER = Pattern.compile("^-?(?:0|[1-9]\\d*)(?:\\.\\d+)?$");

  /**
   * Reads a CDN selector, the path after the resource as sent (still percent-encoded), as the CDN
   * does: an optional first {@code @lens}, then {@code key=value} options with dotted keys for
   * nested ones and a list item's index for an item of a list ({@code overlays.0.asset}, numbered
   * from 0 with none missing; a bare key is {@code true}). Values are numbers, {@code true}, {@code false}, hex
   * colours ({@code #} added) for colour options, or text. Throws {@link IllegalArgumentException}
   * on anything the CDN refuses as {@code transform/invalid}. Used by the mock CDN.
   */
  static TransformSelector parseTransformSelector(String selector) {
    if (selector.isEmpty()) return new TransformSelector(null, null);
    IllegalArgumentException fail = new IllegalArgumentException("Invalid transform selector \"" + selector + "\"");
    if (selector.contains("/")) throw fail;
    List<String> entries = new ArrayList<>(List.of(selector.split(",", -1)));
    String lens = null;
    if (entries.get(0).startsWith("@")) {
      lens = decodeSelectorText(entries.remove(0).substring(1), fail);
      if (!SELECTOR_LENS.matcher(lens).matches()) throw fail;
    }
    if (entries.isEmpty()) return new TransformSelector(lens, null);
    JsonObject options = new JsonObject();
    for (String entry : entries) {
      if (entry.isEmpty() || entry.startsWith("@")) throw fail;
      int separator = entry.indexOf('=');
      String key = separator == -1 ? entry : entry.substring(0, separator);
      String[] parts = key.split("\\.", -1);
      if (!TRANSFORM_OPTION_NAME.matcher(parts[0]).matches()) throw fail;
      for (String part : parts)
        if (!TRANSFORM_OPTION_NAME.matcher(part).matches() && !TRANSFORM_INDEX_PART.matcher(part).matches()) throw fail;
      JsonElement value = new JsonPrimitive(true);
      if (separator != -1) {
        String text = decodeSelectorText(entry.substring(separator + 1), fail);
        if (text.isEmpty()) throw fail;
        if (TRANSFORM_TEXT_KEYS.contains(transformColourKey(key))) value = new JsonPrimitive(text);
        else if (TRANSFORM_COLOUR_KEYS.contains(transformColourKey(key)) && HEX_COLOUR.matcher("#" + text).matches()) value = new JsonPrimitive("#" + text.toLowerCase(Locale.ROOT));
        else if (SELECTOR_NUMBER.matcher(text).matches()) value = new JsonPrimitive(new java.math.BigDecimal(text));
        else if (text.equals("true") || text.equals("false")) value = new JsonPrimitive(text.equals("true"));
        else value = new JsonPrimitive(text);
      }
      JsonObject target = options;
      for (int i = 0; i < parts.length - 1; i++) {
        JsonElement next = target.get(parts[i]);
        if (next != null && !next.isJsonObject()) throw fail;
        if (next == null) target.add(parts[i], next = new JsonObject());
        target = next.getAsJsonObject();
      }
      if (target.has(parts[parts.length - 1])) throw fail;
      target.add(parts[parts.length - 1], value);
    }
    selectorLists(options, fail);
    return new TransformSelector(lens, options);
  }

  /** Makes each object keyed by indexes a list: indexes only, numbered from 0, each item an object. */
  private static void selectorLists(JsonObject options, IllegalArgumentException fail) {
    for (String name : new ArrayList<>(options.keySet())) {
      if (!options.get(name).isJsonObject()) continue;
      JsonObject object = options.getAsJsonObject(name);
      selectorLists(object, fail);
      if (object.keySet().stream().noneMatch(child -> TRANSFORM_INDEX_PART.matcher(child).matches())) continue;
      JsonArray items = new JsonArray();
      for (int index = 0; index < object.size(); index++) {
        JsonElement item = object.get(String.valueOf(index));
        if (item == null || !item.isJsonObject()) throw fail;
        items.add(item);
      }
      options.add(name, items);
    }
  }

  /** Percent-decodes selector text as {@code decodeURIComponent} does, refusing malformed escapes. */
  private static String decodeSelectorText(String text, IllegalArgumentException fail) {
    java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
    StringBuilder out = new StringBuilder();
    for (int i = 0; i < text.length(); ) {
      char c = text.charAt(i);
      if (c != '%') {
        if (bytes.size() > 0) { out.append(utf8(bytes.toByteArray(), fail)); bytes.reset(); }
        out.append(c);
        i++;
        continue;
      }
      if (i + 2 >= text.length()) throw fail;
      int high = Character.digit(text.charAt(i + 1), 16), low = Character.digit(text.charAt(i + 2), 16);
      if (high < 0 || low < 0) throw fail;
      bytes.write(high << 4 | low);
      i += 3;
    }
    if (bytes.size() > 0) out.append(utf8(bytes.toByteArray(), fail));
    return out.toString();
  }

  private static String utf8(byte[] bytes, IllegalArgumentException fail) {
    try {
      return StandardCharsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
          .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT).decode(java.nio.ByteBuffer.wrap(bytes)).toString();
    } catch (java.nio.charset.CharacterCodingException malformed) {
      throw fail;
    }
  }

  private String project(String path) { return "/projects/" + id(projectId) + "/" + path; }

  private static String query(JsonObject query) {
    List<String> params = new ArrayList<>();
    if (query != null)
      for (var entry : query.entrySet()) {
        JsonElement value = entry.getValue();
        if (value.isJsonNull()) continue;
        params.add(id(entry.getKey()) + "=" + URLEncoder.encode(
            value.isJsonPrimitive() && value.getAsJsonPrimitive().isString() ? value.getAsString() : Json.write(value),
            StandardCharsets.UTF_8));
      }
    return params.isEmpty() ? "" : "?" + String.join("&", params);
  }

  /** Header names must be tokens and values must not contain line breaks or control characters. */
  private static void header(Map<String, String> headers, String name, String value) {
    if (name == null || !HEADER_NAME.matcher(name).matches()) throw argument("Invalid header name");
    if (RESTRICTED_HEADERS.contains(name.toLowerCase(Locale.ROOT))) throw argument("Header " + name + " cannot be set");
    if (value == null) throw argument("Header " + name + " needs a value");
    for (int i = 0; i < value.length(); i++) {
      char c = value.charAt(i);
      if (c != '\t' && (c < 0x20 || c == 0x7f)) throw argument("Header " + name + " contains a control character");
    }
    headers.put(name, value);
  }

  /**
   * The caller's key, or a new one. A key the API would refuse is refused before sending, with the
   * API's code ({@link ErrorCodes#IDEMPOTENCY_INVALID_KEY}): it takes 1 to 255 printable ASCII
   * characters once HTTP has trimmed spaces and tabs at either end.
   */
  private static String idempotencyKey(String key) {
    if (key == null) return UUID.randomUUID().toString();
    int start = 0, end = key.length();
    while (start < end && (key.charAt(start) == ' ' || key.charAt(start) == '\t')) start++;
    while (end > start && (key.charAt(end - 1) == ' ' || key.charAt(end - 1) == '\t')) end--;
    boolean valid = end > start && end - start <= 255;
    for (int i = start; valid && i < end; i++) valid = key.charAt(i) >= 0x20 && key.charAt(i) <= 0x7e;
    if (!valid) {
      throw CalmLensException.of(ErrorCodes.IDEMPOTENCY_INVALID_KEY, "An idempotency key must be 1 to 255 printable ASCII characters, such as a UUID.");
    }
    return key;
  }

  // ------------------------------------------------------------------ Requests, retries and errors

  /** A request to send; {@code raw} keeps a successful reply's body unparsed, for {@link #request}. */
  private record Call(String method, String url, Map<String, String> headers, Transport.Body body, Duration timeout, boolean retryable, boolean raw) {
    Call(String method, String url, Map<String, String> headers, Transport.Body body, Duration timeout, boolean retryable) {
      this(method, url, headers, body, timeout, retryable, false);
    }
  }

  /** A response whose body has been read. */
  private record Reply(int status, Map<String, List<String>> headers, byte[] body, JsonElement json, @Nullable String idempotencyKey) {
    Reply(int status, Map<String, List<String>> headers, byte[] body, JsonElement json) { this(status, headers, body, json, null); }
  }

  private void ensureOpen() {
    if (closed.get()) throw CalmLensException.of(ErrorCodes.SDK_CLIENT_CLOSED, "The client is closed");
  }

  /** The API key, User-Agent and client header, and {@code accept} unless it is null, after the call's extra headers. */
  private Map<String, String> baseHeaders(@Nullable String accept) {
    Map<String, String> headers = new LinkedHashMap<>(extraHeaders);
    headers.put("X-Api-Key", apiKey);
    headers.put("User-Agent", userAgent);
    headers.put("X-CalmLens-Client", CLIENT_HEADER);
    if (accept != null) headers.put("Accept", accept);
    return headers;
  }

  private boolean canRetry(Call call, int attempt) {
    return attempt < maxRetries && call.retryable() && (call.body() == null || call.body().replayable());
  }

  /**
   * The backoff before retry {@code attempt} (0-based) without a {@code Retry-After}: {@code d =
   * min(RETRY_MAX_DELAY, RETRY_BASE_DELAY * 2^attempt)}, waiting {@code d/2 + random * d/2}, rounded.
   */
  static Duration retryDelay(int attempt, double random) {
    double delay = Math.min(RETRY_MAX_DELAY.toMillis(), RETRY_BASE_DELAY.toMillis() * Math.pow(2, attempt));
    return Duration.ofMillis(Math.round(delay / 2 + random * (delay / 2)));
  }

  private void pause(Duration delay) {
    try {
      sleeper.sleep(delay);
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "Interrupted while waiting to retry", interrupted);
    }
  }

  private Transport.Response send(Call call) {
    ensureOpen();
    try {
      Transport.Response response = transport.send(new Transport.Request(call.method(), URI.create(call.url()), call.headers(), call.body(), call.timeout()));
      if (response == null) throw CalmLensException.of(ErrorCodes.SDK_TRANSPORT_ERROR, "Transport returned no response", null);
      return response;
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "Request interrupted", interrupted);
    } catch (CalmLensException failure) {
      throw failure;
    } catch (IOException | RuntimeException failure) {
      if (Thread.currentThread().isInterrupted())
        throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "Request interrupted", failure);
      throw transportError(failure);
    }
  }

  /**
   * The exception for a failure of the transport: a {@link TimeoutException} when it timed out,
   * else a {@link ConnectionException}.
   *
   * @param failure what the transport threw
   * @return the exception, not thrown
   */
  static CalmLensException transportError(Throwable failure) {
    Throwable classify = failure instanceof UncheckedIOException unchecked && unchecked.getCause() != null ? unchecked.getCause() : failure;
    String message = failure.getMessage() == null ? failure.getClass().getName() : failure.getMessage();
    boolean timedOut = classify instanceof HttpTimeoutException || classify instanceof SocketTimeoutException;
    return timedOut ? CalmLensException.of(ErrorCodes.SDK_TIMEOUT, message, failure) : CalmLensException.of(ErrorCodes.SDK_TRANSPORT_ERROR, message, failure);
  }

  private static boolean retryableStatus(int status) { return status == 429 || status == 500 || status == 502 || status == 503 || status == 504; }

  private static boolean isRedirect(int status) { return status >= 300 && status < 400; }

  /** The declared {@code Content-Length}, or -1. */
  private static long declaredLength(Transport.Response response) {
    String value = response.header("content-length");
    try { return value == null ? -1 : Long.parseLong(value.strip()); } catch (NumberFormatException invalid) { return -1; }
  }

  private CalmLensException tooLarge(Transport.Response response) {
    return CalmLensException.of(ErrorCodes.SDK_RESPONSE_TOO_LARGE, "Response body exceeds " + maxResponseBytes + " bytes", null, response.status(), response.headers(), null, null, null);
  }

  /** The time left of an attempt that started at {@code started} (nanoTime), or null without a deadline. */
  private Duration remaining(Duration deadline, long started) {
    if (deadline == null) return null;
    Duration left = deadline.minusNanos(System.nanoTime() - started);
    return left.isNegative() || left.isZero() ? Duration.ofMillis(1) : left;
  }

  /**
   * Sends a JSON API request and reads its body within the size limit and the attempt's deadline,
   * retrying when allowed. A 2xx reply is returned; anything else is thrown.
   */
  private Reply execute(Call call) {
    return execute(call, null);
  }

  private Reply execute(Call call, java.util.function.LongSupplier remainingBudget) {
    try {
      return attempts(call, remainingBudget);
    } catch (CalmLensException failure) {
      // A write's failure names the Idempotency-Key it was sent with, so a caller can repeat it
      // safely, or find out whether it landed, after a timeout or a lost connection.
      ErrorTags.idempotencyKey(failure, call.headers().get("Idempotency-Key"));
      throw failure;
    }
  }

  private Reply attempts(Call call, java.util.function.LongSupplier remainingBudget) {
    for (int attempt = 0; ; attempt++) {
      Duration attemptTimeout = withinDeadline(call).timeout();
      if (remainingBudget != null) {
        Duration budget = Duration.ofNanos(decisionTimeLeft(remainingBudget));
        if (attemptTimeout == null || budget.compareTo(attemptTimeout) < 0) attemptTimeout = budget;
      }
      Call current = new Call(call.method(), call.url(), call.headers(), call.body(), attemptTimeout, call.retryable(), call.raw());
      Transport.Response response;
      byte[] body;
      long started = System.nanoTime();
      try {
        response = send(current);
        try (response) {
          // A redirect is an HTTP failure like any other: repeating the request redirects again.
          if (isRedirect(response.status()))
            throw CalmLensException.of(ErrorCodes.SDK_HTTP_ERROR, "Unexpected redirect (HTTP " + response.status() + ")", null, response.status(), response.headers(), null, null, null);
          if (declaredLength(response) > maxResponseBytes) throw tooLarge(response);
          body = Timeouts.readAll(response.body(), maxResponseBytes, remaining(current.timeout(), started));
        } catch (IOException failure) {
          throw transportError(failure);
        }
      } catch (ConnectionException | TimeoutException failure) {
        Duration wait = retryDelay(attempt, ThreadLocalRandom.current().nextDouble());
        if (canRetry(call, attempt) && !Thread.currentThread().isInterrupted() && startsInTime(wait)) {
          report(call, attempt, started, 0, null, failure, wait);
          pauseWithinBudget(wait, remainingBudget);
          continue;
        }
        report(call, attempt, started, 0, null, failure, null);
        throw failure;
      } catch (CalmLensException failure) {
        report(call, attempt, started, failure.getStatus(), failure.getHeaders(), failure, null);
        throw failure;
      }
      if (remainingBudget != null) decisionTimeLeft(remainingBudget);
      if (body == null) throw tooLarge(response);
      Reply reply = call.raw() && response.status() >= 200 && response.status() < 300
          ? new Reply(response.status(), response.headers(), body, null) : parse(response, body);
      if (reply.status() >= 200 && reply.status() < 300) {
        report(call, attempt, started, reply.status(), reply.headers(), null, null);
        return new Reply(reply.status(), reply.headers(), reply.body(), reply.json(), call.headers().get("Idempotency-Key"));
      }
      CalmLensException error = error(reply);
      if (canRetry(call, attempt) && error.isRetryable()) {
        Duration wait = error.getRetryAfter().isPresent() ? error.getRetryAfter().get() : retryDelay(attempt, ThreadLocalRandom.current().nextDouble());
        if (wait.compareTo(RETRY_AFTER_MAX) <= 0 && startsInTime(wait)) {
          report(call, attempt, started, reply.status(), reply.headers(), error, wait);
          pauseWithinBudget(wait, remainingBudget);
          continue;
        }
      }
      report(call, attempt, started, reply.status(), reply.headers(), error, null);
      throw error;
    }
  }

  private static long decisionTimeLeft(java.util.function.LongSupplier remainingBudget) {
    long left = remainingBudget.getAsLong();
    if (left <= 0) throw CalmLensException.of(ErrorCodes.SDK_TIMEOUT, "Decision deadline expired", null);
    return left;
  }

  private void pauseWithinBudget(Duration delay, java.util.function.LongSupplier remainingBudget) {
    if (remainingBudget != null) {
      Duration left = Duration.ofNanos(decisionTimeLeft(remainingBudget));
      if (left.compareTo(delay) < 0) delay = left;
    }
    pause(delay);
  }

  private static String errorCode(JsonElement json) {
    return json != null && json.isJsonObject() && json.getAsJsonObject().get("code") instanceof JsonPrimitive code && code.isString()
        ? code.getAsString() : null;
  }

  private static Reply parse(Transport.Response response, byte[] body) {
    JsonElement json = null;
    JsonParseException invalid = null;
    try {
      json = body.length == 0 ? JsonNull.INSTANCE : Json.GSON.fromJson(new String(body, StandardCharsets.UTF_8), JsonElement.class);
    } catch (JsonParseException failure) {
      invalid = failure;
    }
    if (response.status() >= 200 && response.status() < 300 && invalid != null)
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "Invalid JSON response (HTTP " + response.status() + ")", null, response.status(), response.headers(), null, null, invalid);
    return new Reply(response.status(), response.headers(), body, json);
  }

  /**
   * The error for a non-2xx reply: the API's code, message, details and request ID (the {@code
   * X-Request-Id} header, else the body's {@code requestId}), or {@link ErrorCodes#SDK_HTTP_ERROR} when the body carries no code.
   */
  private static CalmLensException error(Reply reply) {
    String code = errorCode(reply.json());
    // The body is kept, capped, so a proxy's HTML error page isn't lost.
    String raw = reply.body() == null ? null : new String(reply.body(), 0, Math.min(reply.body().length, CalmLensException.MAX_BODY_CHARS * 4), StandardCharsets.UTF_8);
    if (code == null) return CalmLensException.of(ErrorCodes.SDK_HTTP_ERROR, "HTTP " + reply.status(), null, reply.status(), reply.headers(), null, raw, null);
    JsonObject failure = reply.json().getAsJsonObject();
    Map<String, Object> details = new LinkedHashMap<>();
    if (failure.has("details") && failure.get("details").isJsonObject())
      details.putAll(Json.GSON.fromJson(failure.get("details"), new TypeToken<Map<String, Object>>() {}.getType()));
    String requestId = failure.get("requestId") instanceof JsonPrimitive id && id.isString() ? id.getAsString() : null;
    String message = failure.get("message") instanceof JsonPrimitive text && text.isString() ? text.getAsString() : code;
    String traceId = failure.get("traceId") instanceof JsonPrimitive trace && trace.isString() ? trace.getAsString() : null;
    return CalmLensException.of(code, message, details, reply.status(), reply.headers(), requestId, traceId, raw, null);
  }

  /** The JSON body of a successful reply. */
  private static JsonElement success(Reply reply) { return reply.json(); }


  private Reply json(String method, String path, @Nullable JsonObject query, @Nullable JsonElement body) {
    return json(method, path, query, body, callIdempotencyKey);
  }

  /** A JSON request carrying {@code key}, the call's idempotency key or one derived from it, or none. */
  private Reply json(String method, String path, @Nullable JsonObject query, @Nullable JsonElement body, @Nullable String key) {
    query = withExtras(query, extraQuery);
    if (!extraBody.isEmpty() && (body == null || body.isJsonObject())) body = withExtras(body == null ? null : body.getAsJsonObject(), extraBody);
    Map<String, String> headers = baseHeaders("application/json");
    Transport.Body payload = null;
    if (body != null) {
      headers.put("Content-Type", "application/json");
      payload = Transport.Body.ofBytes(Json.write(body).getBytes(StandardCharsets.UTF_8));
    }
    // CalmLens honours a key on every write, so a keyed write is as safe to retry as a read.
    if (key != null) headers.put("Idempotency-Key", idempotencyKey(key));
    boolean retryable = method.equals("GET") || method.equals("HEAD") || key != null;
    return execute(new Call(method, baseUrl + path + query(query), headers, payload, timeout, retryable));
  }

  /** {@code object} with {@code extras} added, replacing fields of the same name; null when both are empty. */
  private static @Nullable JsonObject withExtras(@Nullable JsonObject object, Map<String, Object> extras) {
    if (extras.isEmpty()) return object;
    JsonObject merged = object == null ? new JsonObject() : object.deepCopy();
    extras.forEach((key, value) -> merged.add(key, value == null ? JsonNull.INSTANCE : Json.WRITE.toJsonTree(value)));
    return merged;
  }

  private static System.Logger.Level logLevel(@Nullable String value) {
    if (value == null) return System.Logger.Level.OFF;
    switch (value.strip().toLowerCase(Locale.ROOT)) {
      case "debug": return System.Logger.Level.DEBUG;
      case "info": return System.Logger.Level.INFO;
      case "off": case "": return System.Logger.Level.OFF;
      default: throw config(LOG_ENV + " must be off, info or debug");
    }
  }

  /** The path of a request URL for logs and listeners: no query, and signed grants redacted. */
  private static String loggedPath(String url) {
    String path = URI.create(url).getRawPath();
    return path == null ? "" : path.replaceAll("/sig_[^/]*", "/sig_[redacted]");
  }

  /** The {@code Server-Timing} of a response's headers, or null. */
  private static @Nullable ServerTiming serverTiming(@Nullable Map<String, List<String>> headers) {
    if (headers == null) return null;
    List<String> values = new ArrayList<>();
    headers.forEach((name, list) -> { if ("server-timing".equalsIgnoreCase(name) && list != null) values.addAll(list); });
    return ServerTiming.parse(values);
  }

  /** Reports one attempt to the listener and the log. */
  private void report(Call call, int attempt, long started, int status, @Nullable Map<String, List<String>> headers,
      @Nullable CalmLensException failure, @Nullable Duration delay) {
    Duration duration = Duration.ofNanos(System.nanoTime() - started);
    if (failure != null) Attempts.recordDuration(failure, duration);
    if (listener == null && logLevel == System.Logger.Level.OFF) return;
    List<String> ids = headers == null ? null : headers.entrySet().stream().filter(e -> "x-request-id".equalsIgnoreCase(e.getKey()))
        .map(Map.Entry::getValue).findFirst().orElse(null);
    String requestId = ids == null || ids.isEmpty() ? null : ids.get(0);
    RequestEvent event = new RequestEvent(operation, call.method(), loggedPath(call.url()), attempt + 1, delay, status, requestId,
        failure == null ? null : failure.getCode(), duration, serverTiming(headers));
    if (listener != null) {
      try { listener.onAttempt(event); } catch (RuntimeException ignored) { /* a listener can't fail the call */ }
    }
    boolean notable = failure != null || delay != null;
    System.Logger.Level level = notable ? System.Logger.Level.INFO : System.Logger.Level.DEBUG;
    if (logLevel != System.Logger.Level.OFF && level.getSeverity() >= logLevel.getSeverity() && logger.isLoggable(level))
      logger.log(level, "calmlens " + event.logLine());
  }

  private <T> T decode(Reply reply, Class<T> type) {
    JsonElement value = success(reply);
    try {
      T result = value == null || value.isJsonNull() || (!type.isArray() && !value.isJsonObject()) || (type.isArray() && !value.isJsonArray())
          ? null : Json.GSON.fromJson(value, type);
      if (result == null) throw new JsonParseException("Expected a JSON " + (type.isArray() ? "array" : "object"));
      if (result instanceof CalmLensObject model) {
        Json.setLastResponse(model, new ApiResponse(reply.status(), reply.headers(), reply.idempotencyKey()));
        if (responseValidation) model.validate();
      }
      if (responseValidation && result instanceof Object[] items) for (Object item : items) if (item instanceof CalmLensObject model) model.validate();
      // An asset's ID, upload and classification status and moderation decision are always sent;
      // the decision is null until decided. Without them it isn't an asset.
      if (result instanceof Asset asset && (asset.getId().isEmpty() || asset.getUpload().getStatus() == null
          || asset.getClassification().getStatus() == null || !asset.getClassification().getModeration().hasField("decision")
          || asset.getContent().getStatus() == null))
        throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "The response's AssetModeration has no decision", Map.of("field", "decision"), 0, null, null, null, null);
      return result;
    } catch (InvalidResponseException invalid) {
      // A body that isn't the operation's model: the response was read, but it isn't what was asked for.
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, invalid.getMessage().replaceFirst("^\\[calmlens\\] ", ""), null,
          reply.status(), Map.of(), null, null, invalid);
    } catch (JsonParseException | IllegalStateException | IllegalArgumentException | NullPointerException | UnsupportedOperationException cause) {
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "Invalid response model: " + cause.getMessage(), null, reply.status(), reply.headers(), null, null, cause);
    }
  }

  private static JsonObject object(Reply reply) {
    JsonElement value = success(reply);
    if (value == null || !value.isJsonObject())
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "Expected a JSON object response", null, reply.status(), reply.headers(), null, null, null);
    return value.getAsJsonObject();
  }

  // ------------------------------------------------------------------ Uploads

  /** A MIME type lower-cased, without parameters and trimmed, as the API compares upload types. */
  private static String normalizeUploadMimeType(String type) {
    String lower = type.toLowerCase(Locale.ROOT);
    String mime = lower.split(";", -1)[0].strip();
    return mime.isEmpty() ? lower.strip() : mime;
  }

  /**
   * Whether the API accepts an upload of this MIME type: an image, audio, video, text, document or
   * website type, not a container such as {@code application/octet-stream}. It refuses any other
   * type with {@code upload/unsupported-type}. Used by the mock API: the client leaves it to the API.
   */
  static boolean isAcceptedUploadMimeType(String type) {
    String mime = normalizeUploadMimeType(type);
    if (UploadMimeTypes.REJECTED.contains(mime)) return false;
    return UploadMimeTypes.PREFIXES.stream().anyMatch(mime::startsWith) || UploadMimeTypes.SUFFIXES.stream().anyMatch(mime::endsWith)
        || UploadMimeTypes.TYPES.contains(mime);
  }

  /** The API's message for an upload type it refuses, as the mock API sends it. */
  static String rejectedUploadMimeTypeMessage(String type) {
    return normalizeUploadMimeType(type) + " is not a valid upload file type. Uploads must use a concrete file MIME type that CalmLens"
        + " can store and process, such as image/png, image/jpeg, application/pdf, or text/plain.";
  }

  /**
   * Refuses an upload without a MIME type: the request's content type needs one. Which types are
   * accepted is the API's to judge.
   */
  private static void checkMimeType(String type) {
    if (type.isBlank())
      throw CalmLensException.of(ErrorCodes.UPLOAD_UNSUPPORTED_TYPE, "The upload has no type. Give its MIME type, such as image/png.",
          Map.of("mimeType", type, "source", "calmlens"), 0, null, null, null, null);
  }

  /** The request body for upload content: exactly one source, sent without copying files or streams. */
  private static Transport.Body payload(@Nullable Content content, JsonObject encoded, boolean multipart) {
    byte[] given = content == null ? null : content.getData().orElse(null);
    java.nio.file.Path file = content == null ? null : content.getFile().orElse(null);
    InputStream stream = content == null ? null : content.getStream().orElse(null);
    List<String> sources = new ArrayList<>();
    for (String key : List.of("plainText", "base64", "bytes")) if (encoded.has(key) && !encoded.get(key).isJsonNull()) sources.add(key);
    if (given != null) sources.add("data");
    if (file != null) sources.add("file");
    if (stream != null) sources.add("stream");
    if (sources.size() != 1) throw payloadError("Supply exactly one payload representation");
    Long declared = encoded.has("sizeInBytes") && !encoded.get("sizeInBytes").isJsonNull() ? encoded.get("sizeInBytes").getAsLong() : null;
    if (declared != null && declared < 0) throw payloadError("sizeInBytes must match the payload byte length");
    Transport.Body body;
    switch (sources.get(0)) {
      case "plainText" -> body = Transport.Body.ofBytes(encoded.get("plainText").getAsString().getBytes(StandardCharsets.UTF_8));
      case "bytes" -> {
        JsonArray values = encoded.getAsJsonArray("bytes");
        byte[] data = new byte[values.size()];
        for (int i = 0; i < data.length; i++) {
          int b;
          try { b = values.get(i).getAsBigDecimal().intValueExact(); }
          catch (ArithmeticException | NumberFormatException | UnsupportedOperationException e) { throw CalmLensException.of(ErrorCodes.UPLOAD_PAYLOAD_INVALID, "Expected integer bytes", e); }
          if (b < 0 || b > 255) throw payloadError("Expected bytes between 0 and 255");
          data[i] = (byte) b;
        }
        body = Transport.Body.ofBytes(data);
      }
      case "base64" -> {
        String text = encoded.get("base64").getAsString().replaceFirst("^.*;base64,", "").replaceAll("\\s", "");
        if (multipart && text.length() % 4 != 0) throw payloadError("Split bytes before base64-encoding each part");
        try { body = Transport.Body.ofBytes(Base64.getDecoder().decode(text)); }
        catch (IllegalArgumentException e) { throw CalmLensException.of(ErrorCodes.UPLOAD_PAYLOAD_INVALID, "Invalid base64", e); }
      }
      case "data" -> body = Transport.Body.ofBytes(given);
      case "file" -> {
        try {
          if (!Files.isRegularFile(file)) throw argument("Content file must be a readable regular file");
          body = Transport.Body.ofFile(file, Files.size(file));
        } catch (IOException e) { throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "Content file cannot be read", e); }
      }
      // A stream without a declared size is sent chunked, without sizeInBytes.
      default -> body = Transport.Body.ofStream(stream, declared == null ? -1 : declared);
    }
    return body;
  }

  /**
   * Sends an upload: text keeps the API deadline, binary content uses the upload deadline. A null
   * {@code mode} is a JSON body, without {@code X-CalmLens-Upload}.
   */
  private Reply upload(String path, JsonObject query, Transport.Body body, @Nullable String contentType, @Nullable String mode, @Nullable String key, boolean text) {
    return upload(path, query, body, contentType, mode, key, text, Map.of());
  }

  private Reply upload(String path, JsonObject query, Transport.Body body, @Nullable String contentType, @Nullable String mode, @Nullable String key, boolean text, Map<String, String> extraHeaders) {
    query = withExtras(query, extraQuery);
    Map<String, String> headers = baseHeaders("application/json");
    if (contentType != null) headers.put("Content-Type", contentType);
    if (mode != null) headers.put("X-CalmLens-Upload", mode);
    headers.put("Idempotency-Key", idempotencyKey(key));
    headers.putAll(extraHeaders);
    return execute(new Call("POST", baseUrl + path + query(query), headers, body, text ? timeout : uploadTimeout, true));
  }

  /** {@code assets().createBundle}'s last step: completes the bundle {@code assetId} with {@code key}, or none. */
  private Asset completeStep(String assetId, @Nullable String key) {
    CalmLensServerClient c = with(null, "assets.completeBundle");
    return c.decode(c.json("POST", "/assets/" + id(assetId) + "/complete", null, null, key), Asset.class);
  }

  /** Uploads an asset; {@code wait} says whether the API waits for the decision before answering. */
  private Asset submit(@Nullable AssetCreateParams options, boolean wait, @Nullable String key) {
    try {
      return submitAsset(options, wait, key, false);
    } catch (CalmLensException failure) {
      // An upload's failure names its external ID, so a caller can look up whether it landed.
      if (options != null) ErrorTags.externalId(failure, options.getExternalId().orElse(null));
      throw failure;
    }
  }

  private Asset submitAsset(@Nullable AssetCreateParams options, boolean wait, @Nullable String key, boolean version) {
    if (options == null) throw payloadError("Either file content, URL, or multipart part is required");
    JsonObject o = encode(options);
    if (version) o.addProperty("overwrite", true);
    checkMultipartOptions(o);
    if (options.getType().isPresent()) {
      // An open bundle has no content of its own: its sub-assets are uploaded next, with its ID as parentId.
      if (List.of("content", "part", "url").stream().anyMatch(k -> o.has(k) && !o.get(k).isJsonNull()))
        throw argument("A bundle has no content, part or url: upload its sub-assets with its ID as their parentId");
      JsonObject query = new JsonObject();
      query.addProperty("wait", wait);
      Transport.Body body = Transport.Body.ofBytes(Json.write(withExtras(o, extraBody)).getBytes(StandardCharsets.UTF_8));
      return decode(upload(project("assets"), query, body, "application/json", null, key, true), Asset.class);
    }
    if (List.of("content", "part", "url").stream().noneMatch(k -> o.has(k) && !o.get(k).isJsonNull()))
      throw payloadError("Either file content, URL, or multipart part is required");
    if (List.of("content", "part", "url").stream().filter(k -> o.has(k) && !o.get(k).isJsonNull()).count() != 1)
      throw payloadError("Supply exactly one of content, part, or url");
    JsonObject query = new JsonObject();
    query.addProperty("wait", wait);
    if (o.has("url")) {
      Map<String, String> headers = baseHeaders("application/json");
      headers.put("Content-Type", "application/json");
      headers.put("Idempotency-Key", idempotencyKey(key));
      Transport.Body body = Transport.Body.ofBytes(Json.write(withExtras(o, extraBody)).getBytes(StandardCharsets.UTF_8));
      return decode(execute(new Call("POST", baseUrl + project("assets") + query(withExtras(query, extraQuery)), headers, body, timeout, true)), Asset.class);
    }
    boolean multipart = o.has("part");
    Content content = (multipart ? options.getPart() : options.getContent()).orElse(null);
    JsonObject encoded = o.getAsJsonObject(multipart ? "part" : "content");
    boolean text = encoded.has("plainText") && !encoded.get("plainText").isJsonNull();
    // Like the API, plain text content without a type is text/plain; a part needs one.
    String type = str(encoded, "type", text && !multipart ? "text/plain" : "");
    checkMimeType(type);
    Transport.Body body = payload(content, encoded, multipart);
    // Content the client can read again is sent in parts when it is larger than one part.
    boolean split = !multipart && !text && body.replayable() && body.length() > partSizeBytes;
    if (split) {
      if (key != null && key.length() > MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH)
        throw argument("An idempotency key can be at most " + MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH + " characters for an upload sent in parts");
    }
    // The asset's fields go in the body, never the query, which proxies and servers log.
    JsonObject fields = withExtras(UploadForm.fields(o), extraBody);
    if (text) {
      JsonObject json = fields.deepCopy();
      JsonObject plain = new JsonObject();
      plain.add("plainText", encoded.get("plainText"));
      plain.addProperty("type", type);
      if (multipart) {
        if (encoded.has("partNumber") && !encoded.get("partNumber").isJsonNull()) plain.add("partNumber", encoded.get("partNumber"));
        plain.addProperty("isFinal", flag(encoded, "isFinal"));
        json.add("part", plain);
        for (String k : List.of("sizeInBytes", "totalSizeInBytes"))
          if (o.has(k) && !o.get(k).isJsonNull()) json.add(k, o.get(k));
      } else json.add("content", plain);
      Transport.Body jsonBody = Transport.Body.ofBytes(Json.write(json).getBytes(StandardCharsets.UTF_8));
      return decode(upload(project("assets"), query, jsonBody, "application/json", null, key, true), Asset.class);
    }
    query.addProperty("contentType", type);
    if (split) {
      if (isSet(encoded, "sha256")) query.add("totalSha256", encoded.get("sha256"));
      return uploadInParts(fields, query, body, type, key);
    }
    if (body.length() >= 0) query.addProperty("sizeInBytes", body.length());
    if (isSet(encoded, "sha256")) query.add("sha256", encoded.get("sha256"));
    if (multipart) {
      // The API judges the part number: a later part goes to uploadPart.
      if (encoded.has("partNumber") && !encoded.get("partNumber").isJsonNull()) query.add("partNumber", encoded.get("partNumber"));
      else query.addProperty("partNumber", 1);
      query.addProperty("isFinal", flag(encoded, "isFinal"));
      if (o.has("totalSizeInBytes") && !o.get("totalSizeInBytes").isJsonNull()) query.add("totalSizeInBytes", o.get("totalSizeInBytes"));
      if (isSet(o, "totalSha256")) query.add("totalSha256", o.get("totalSha256"));
      if (flag(o, "parallelParts")) query.addProperty("parallelParts", true);
    }
    UploadForm.Built form = UploadForm.build(fields, type, body);
    return decode(upload(project("assets"), query, form.body(), form.contentType(), multipart ? "part" : "content", key, false), Asset.class);
  }

  /** Whole-file checksums and parallel parts belong to {@code part}, and every checksum to bytes. */
  private static void checkMultipartOptions(JsonObject o) {
    boolean whole = isSet(o, "totalSha256") || isSet(o, "parallelParts");
    if (whole && !isSet(o, "part")) throw argument("totalSha256 and parallelParts are only used with part");
    for (String source : List.of("content", "part"))
      if (o.get(source) instanceof JsonObject encoded && isSet(encoded, "plainText") && (whole || isSet(encoded, "sha256"))) throw textChecksum();
  }

  private static CalmLensException textChecksum() {
    return argument("Checksums and parallelParts need the text as bytes: use Content.bytes instead of Content.text");
  }

  private static boolean isSet(JsonObject o, String key) { return o.has(key) && !o.get(key).isJsonNull(); }

  /** The SHA-256 checksum of a body that can be read again, in hexadecimal. */
  private static String sha256(Transport.Body body) {
    try (InputStream in = body.open()) {
      java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
      byte[] buffer = new byte[64 * 1024];
      for (int read; (read = in.read(buffer)) >= 0; ) digest.update(buffer, 0, read);
      return java.util.HexFormat.of().formatHex(digest.digest());
    } catch (IOException failure) {
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "Content cannot be read", failure);
    } catch (java.security.NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  /**
   * Uploads {@code body} as a multipart upload of {@code partSizeBytes} parts and returns the final
   * part's asset. Part 1 carries the upload's fields and {@code key}; part {@code n} after it
   * carries {@code <key>:part-<n>}, so each is retried on its own. When an earlier call on this
   * client with the caller's {@code key} failed or was cancelled after sending part 1, the call
   * first asks which parts that call stored, with the first part's options and an empty file
   * ({@code Idempotency-Replay-Only}), and sends only the missing parts. Part 1 asks for the later
   * parts in any order, each with its checksum: an API that takes them so says when the upload
   * expires, and gets several parts at once.
   */
  private Asset uploadInParts(JsonObject fields, JsonObject query, Transport.Body body, String type, @Nullable String key) {
    String base = idempotencyKey(key);
    if (key == null) return sendParts(fields, query, body, type, base, false);
    boolean resume = interruptedUploads.contains(base);
    try {
      Asset asset = sendParts(fields, query, body, type, base, resume);
      interruptedUploads.remove(base);
      return asset;
    } catch (RuntimeException | Error failure) {
      // Remembered only once part 1 was attempted: a call refused before sending anything has no
      // upload to resume. Checks on the content run before this method.
      interruptedUploads.add(base);
      throw failure;
    }
  }

  /** {@link #uploadInParts}: with {@code resume}, asks first which parts the API has under {@code base}. */
  private Asset sendParts(JsonObject fields, JsonObject query, Transport.Body body, String type, String base, boolean resume) {
    long total = body.length();
    long count = (total + partSizeBytes - 1) / partSizeBytes;
    Transport.Body first = body.slice(0, partSizeBytes);
    query.addProperty("sizeInBytes", first.length());
    query.addProperty("partNumber", 1);
    query.addProperty("isFinal", false);
    query.addProperty("totalSizeInBytes", total);
    query.addProperty("sha256", sha256(first));
    query.addProperty("parallelParts", true);
    Asset existing = resume ? existingUpload(fields, query, type, base) : null;
    if (existing != null && existing.getUpload().getStatus() == UploadStatus.COMPLETED) return existing;
    Asset asset = existing;
    if (asset == null) {
      UploadForm.Built form = UploadForm.build(fields, type, first);
      asset = decode(upload(project("assets"), query, form.body(), form.contentType(), "part", base, false), Asset.class);
    }
    String path = "/assets/" + id(asset.getId()) + "/parts";
    // Later parts are uploadPart's requests, as request listeners, logs and the mock name them.
    CalmLensServerClient parts = with(null, "assets.uploadPart", false);
    if (asset.getUpload().getExpiresAt().isPresent() && asset.getUpload().getStatus() != UploadStatus.COMPLETED)
      return sendPartsTogether(parts, asset.getId(), body, count, base, existing != null);
    // Part 1 is stored by now: carry on after the last part the API has.
    int received = asset.getUpload().getPartsReceived().orElse(0);
    for (long number = received >= 2 && received < count ? received + 1 : 2; number <= count; ) {
      boolean last = number == count;
      long offset = (number - 1) * partSizeBytes;
      Transport.Body part = body.slice(offset, Math.min(partSizeBytes, total - offset));
      JsonObject partQuery = new JsonObject();
      partQuery.addProperty("partNumber", number);
      partQuery.addProperty("isFinal", last);
      partQuery.addProperty("sizeInBytes", part.length());
      try {
        asset = decode(parts.upload(path, partQuery, part, null, "part", base + ":part-" + number, false), Asset.class);
      } catch (CalmLensException error) {
        if (error.isLocal()) throw error;
        Object expected = error.getDetails().get("expectedPartNumber");
        if (ErrorCodes.UPLOAD_PART_INVALID_NUMBER.equals(error.getCode()) && expected instanceof Number n
            && n.doubleValue() == Math.rint(n.doubleValue()) && n.longValue() > number && n.longValue() <= count) {
          // The parts before the expected one arrived, but their responses were lost.
          number = n.longValue();
          continue;
        }
        // The final part completed the upload, but its response was lost.
        if (last && ErrorCodes.UPLOAD_NOT_OPEN.equals(error.getCode())) return assets.retrieve(asset.getId());
        throw error;
      }
      number++;
    }
    return asset;
  }

  /** How many parts of one upload are sent at once, to an API that takes them in any order. */
  private static final int PARALLEL_PARTS = 4;

  /**
   * Sends parts 2 to {@code count} of an upload that takes them in any order, several at once and
   * each with its checksum, and returns the completed asset. A {@code resumed} upload sends only the
   * parts the API doesn't have. The first failure stops the parts not sent yet, as does interrupting
   * the calling thread.
   */
  private Asset sendPartsTogether(CalmLensServerClient parts, String assetId, Transport.Body body, long count, String base, boolean resumed) {
    String path = "/assets/" + id(assetId) + "/parts";
    // The checksum of each part the API has, null for one sent without.
    Map<Long, String> stored = new java.util.HashMap<>();
    if (resumed) {
      try {
        JsonElement listed = parts.json("GET", path, null, null, null).json();
        for (JsonElement each : listed.getAsJsonObject().getAsJsonArray("parts")) {
          JsonObject part = each.getAsJsonObject();
          stored.put(part.get("partNumber").getAsLong(), isSet(part, "sha256") ? part.get("sha256").getAsString() : null);
        }
      } catch (CalmLensException failure) {
        return finishedUpload(assetId, failure);
      }
    }
    var next = new java.util.concurrent.atomic.AtomicLong(2);
    var completed = new java.util.concurrent.atomic.AtomicReference<Asset>();
    var failed = new java.util.concurrent.atomic.AtomicReference<Throwable>();
    Runnable work = () -> {
      for (long number; failed.get() == null && (number = next.getAndIncrement()) <= count; ) {
        try {
          long offset = (number - 1) * partSizeBytes;
          Transport.Body part = body.slice(offset, Math.min(partSizeBytes, body.length() - offset));
          String checksum = sha256(part);
          if (stored.containsKey(number) && (stored.get(number) == null || stored.get(number).equals(checksum))) continue;
          JsonObject query = new JsonObject();
          query.addProperty("partNumber", number);
          query.addProperty("isFinal", number == count);
          query.addProperty("sizeInBytes", part.length());
          query.addProperty("sha256", checksum);
          Asset asset = decode(parts.upload(path, query, part, null, "part", base + ":part-" + number, false), Asset.class);
          if (asset.getUpload().getStatus() == UploadStatus.COMPLETED) completed.set(asset);
        } catch (RuntimeException | Error failure) {
          failed.compareAndSet(null, failure);
        }
      }
    };
    List<Thread> threads = new ArrayList<>();
    for (int i = 0; i < Math.min(PARALLEL_PARTS, count - 1); i++) {
      Thread thread = new Thread(work, "calmlens-upload-part");
      thread.setDaemon(true);
      thread.start();
      threads.add(thread);
    }
    boolean interrupted = false;
    for (Thread thread : threads) {
      while (thread.isAlive()) {
        try {
          thread.join();
        } catch (InterruptedException stopped) {
          interrupted = true;
          failed.compareAndSet(null, CalmLensException.of(ErrorCodes.SDK_CANCELLED, "Request interrupted", stopped));
          threads.forEach(Thread::interrupt);
        }
      }
    }
    if (interrupted) Thread.currentThread().interrupt();
    if (completed.get() != null) return completed.get();
    Throwable failure = failed.get();
    if (failure instanceof Error error) throw error;
    if (failure != null) return finishedUpload(assetId, (RuntimeException) failure);
    // Every part arrived, but the response that completed the upload was lost.
    return assets.retrieve(assetId);
  }

  /** The asset of an upload that takes no more parts because it completed; otherwise throws {@code failure}. */
  private Asset finishedUpload(String assetId, RuntimeException failure) {
    if (failure instanceof CalmLensException error && ErrorCodes.UPLOAD_NOT_OPEN.equals(error.getCode())) {
      Asset asset = assets.retrieve(assetId);
      if (asset.getUpload().getStatus() == UploadStatus.COMPLETED) return asset;
    }
    throw failure;
  }

  /**
   * The upload an earlier call started under {@code key}, as it is now, or null (204) when none did:
   * the first part's form and {@code query} with an empty file, which the API never starts an upload
   * from.
   */
  private @Nullable Asset existingUpload(JsonObject fields, JsonObject query, String type, String key) {
    UploadForm.Built form = UploadForm.build(fields, type, Transport.Body.ofBytes(new byte[0]));
    Reply reply = upload(project("assets"), query, form.body(), form.contentType(), "part", key, false,
        Map.of("Idempotency-Replay-Only", "true"));
    return reply.status() == 204 ? null : decode(reply, Asset.class);
  }

  // ------------------------------------------------------------------ Resources

  /** A later part of a multipart upload, sent without a {@code Content-Type}, as the API reads it. */
  private Asset sendPart(String assetId, @Nullable AssetUploadPartParams options, @Nullable String key) {
    String path = "/assets/" + id(assetId) + "/parts";
    if (options == null || options.getPart().isEmpty()) throw argument("Part params are required");
    JsonObject o = encode(options);
    JsonObject part = o.getAsJsonObject("part");
    if (!part.has("partNumber") || part.get("partNumber").isJsonNull())
      throw CalmLensException.of(ErrorCodes.UPLOAD_PART_INVALID_NUMBER, "partNumber is required");
    if (isSet(part, "plainText") && isSet(part, "sha256")) throw textChecksum();
    Transport.Body body = payload(options.getPart().get(), part, true);
    JsonObject query = new JsonObject();
    if (o.has("wait")) query.add("wait", o.get("wait"));
    query.add("partNumber", part.get("partNumber"));
    query.addProperty("isFinal", flag(part, "isFinal"));
    if (body.length() >= 0) query.addProperty("sizeInBytes", body.length());
    if (isSet(part, "sha256")) query.add("sha256", part.get("sha256"));
    boolean text = part.has("plainText") && !part.get("plainText").isJsonNull();
    return decode(upload(path, query, body, null, "part", key, text), Asset.class);
  }

  /**
   * A retrieve that waits for the decision ({@code waitFor=decision}) up to {@code wait} (the API's
   * longest when the query gives no {@code waitTimeout}), whose attempts may take that long plus
   * {@link #HELD_RESPONSE_TIMEOUT_MARGIN} to answer.
   */
  private Call decisionWait(String assetId, JsonObject query, Duration wait) {
    JsonObject sent = withExtras(query.deepCopy(), extraQuery);
    sent.addProperty("waitFor", "decision");
    Duration held = wait.plus(HELD_RESPONSE_TIMEOUT_MARGIN);
    Duration attempt = timeout.compareTo(held) > 0 ? timeout : held;
    return new Call("GET", baseUrl + "/assets/" + id(assetId) + query(sent), baseHeaders("application/json"), null, attempt, true);
  }

  /**
   * Waits for an asset's decision with long-polls: each check asks the API to hold its answer for
   * the whole seconds left, at most {@link #MAX_DECISION_WAIT} (a plain retrieve with under a second
   * left). A check held its whole {@code waitTimeout} is followed at once; one answered pending
   * sooner by a wait that grows from {@link #DECISION_POLL_FIRST_DELAY}; see {@link
   * AssetService#waitForDecision(String, Duration, RequestOptions)}.
   */
  /** The prepared asset representation to wait for. */
  public enum DeliveryResource { RENDERED, PREVIEW, HLS }

  private Asset awaitDecision(String assetId, @Nullable Duration timeout, @Nullable DeliveryResource resource) {
    id(assetId);
    Duration limit = timeout == null ? DEFAULT_DECISION_TIMEOUT : timeout;
    if (limit.isNegative()) throw argument("timeout must not be negative");
    long limitNanos;
    try { limitNanos = limit.toNanos(); } catch (ArithmeticException tooLong) { limitNanos = Long.MAX_VALUE; }
    long started = nanoTime.getAsLong();
    long budget = limitNanos;
    java.util.function.LongSupplier timeLeft = () -> budget - (nanoTime.getAsLong() - started);
    Call lookup = new Call("GET", baseUrl + "/assets/" + id(assetId), baseHeaders("application/json"), null, this.timeout, true);
    Asset last = null;
    long delay = DECISION_POLL_FIRST_DELAY.toNanos();
    for (;;) {
      if (Thread.currentThread().isInterrupted())
        throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "Interrupted while waiting for a decision");
      long left = limit.isZero() ? 0 : timeLeft.getAsLong();
      if (deadlineAt != null) left = Math.min(left, deadlineAt - nanoTime.getAsLong());
      // Whole seconds of the time left, so no hold outlasts it.
      long wait = Math.min(MAX_DECISION_WAIT.toSeconds(), Math.max(0, left) / 1_000_000_000L);
      long sent = nanoTime.getAsLong();
      Asset asset;
      try {
        Call check = wait > 0 ? decisionWait(assetId, waitTimeout(wait), Duration.ofSeconds(wait)) : lookup;
        asset = decode(execute(check, limit.isZero() ? null : timeLeft), Asset.class);
      } catch (TimeoutException failure) {
        if (limit.isZero() || timeLeft.getAsLong() > 0) throw failure;
        break;
      }
      long remaining = timeLeft.getAsLong();
      if (!limit.isZero() && remaining <= 0) break;
      if (resource == null) {
        if (isSettled(asset)) return asset;
      } else {
        AssetContent content = asset.getContent();
        HlsStatus stream = content.getHls().map(AssetHls::getStatus).orElse(null);
        AssetModerationDecision decision = asset.getDecision().orElse(null);
        if (asset.getClassification().getStatus() == AssetClassificationStatus.FAILED
            || content.getStatus() == AssetContentStatus.REMOVED
            || decision == AssetModerationDecision.BLOCKED || decision == AssetModerationDecision.PURGED
            || (resource == DeliveryResource.HLS && stream == HlsStatus.UNAVAILABLE)) {
          throw new CalmLensException(ErrorCodes.ASSET_CONTENT_UNAVAILABLE,
              "Requested asset resource is unavailable", null, 0, null, null, null, null);
        }
        boolean ready = switch (resource) {
          case RENDERED -> content.getRendered().isPresent();
          case PREVIEW -> content.getPreview().isPresent();
          case HLS -> stream == HlsStatus.READY;
        };
        if (ready) return asset;
      }
      last = asset;
      if (remaining <= 0) break;
      // A check the API held for its whole waitTimeout is followed at once.
      if (wait > 0 && nanoTime.getAsLong() - sent >= wait * 1_000_000_000L) continue;
      long pause = Math.min(delay, remaining);
      // The next check must start before the call's deadline, too.
      if (deadlineAt != null && nanoTime.getAsLong() + pause >= deadlineAt) break;
      try {
        sleeper.sleep(Duration.ofNanos(pause));
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
        throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "Interrupted while waiting for a decision", interrupted);
      }
      delay = Math.min(DECISION_POLL_MAX_DELAY.toNanos(), Math.round(delay * DECISION_POLL_DELAY_FACTOR));
    }
    Map<String, Object> details = new LinkedHashMap<>();
    details.put("assetId", assetId);
    details.put("classificationStatus", last == null ? null : last.getClassification().getStatus().getValue());
    details.put("moderationDecision", last == null ? null : last.getClassification().getModeration().getDecision().map(AssetModerationDecision::getValue).orElse(null));
    throw CalmLensException.of(ErrorCodes.SDK_TIMEOUT, "Asset " + assetId + " did not settle within " + limit, details, 0, null, null, null, null);
  }

  /** The query of a check the API holds up to {@code seconds}. */
  private static JsonObject waitTimeout(long seconds) {
    JsonObject query = new JsonObject();
    query.addProperty("waitTimeout", seconds);
    return query;
  }

  /** Whether the asset is settled: its {@code classification.status} is {@code completed} or {@code failed}. */
  private static boolean isSettled(Asset asset) {
    AssetClassificationStatus status = asset.getClassification().getStatus();
    return status == AssetClassificationStatus.COMPLETED || status == AssetClassificationStatus.FAILED;
  }

  /**
   * Every item of a cursor list from the options' cursor on: {@code list} fetches the page for a
   * cursor (null for the options' own), and pages follow {@code nextCursor} while {@code hasMore}.
   */
  private static <T> AutoPager<T> pages(JsonObject options, java.util.function.Function<String, ? extends CursorPage<T>> list) {
    String first = options.has("cursor") && !options.get("cursor").isJsonNull() ? options.get("cursor").getAsString() : null;
    return new AutoPager<>(token -> {
      CursorPage<T> page = list.apply(token);
      String next = page.getNextCursor().orElse(null);
      boolean more = page.getHasMore() && next != null && !page.getItems().isEmpty();
      return new AutoPager.Chunk<>(page.getItems(), more ? next : null, more);
    }, first, false);
  }

  /** A GET of one cursor page at {@code path} with {@code query}, the cursor set when not null. */
  private <P> P page(String path, JsonObject query, String cursor, Class<P> type) {
    JsonObject sent = query.deepCopy();
    if (cursor != null) sent.addProperty("cursor", cursor);
    CalmLensServerClient c = forPage();
    return c.decode(c.json("GET", path, sent, null), type);
  }




  /**
   * A key-signed asset grant's token, {@code sig_} and base64url of the payload {@code
   * k1.<key ID>.<expiry, base 36>.<scope>.<asset>} followed by the first 16 bytes of its
   * HMAC-SHA256, as packages/shared/src/AssetUrlSigning.ts signs it. The secret is the hex SHA-256
   * of the API key, which CalmLens stores as the key's hash, and the key ID the first 9 bytes of a
   * hash of that secret.
   *
   * @param asset the asset ID, or {@code ext:} and the external ID as uploaded
   * @param scope what it grants: {@code @} and a lens for only that lens's rendered and preview
   *     images, {@code t:} and a 16-character hash for a transform-bound grant, {@code o} for every
   *     resource with the original, or empty for all but the original
   * @param expirySeconds when the grant expires, in seconds since the Unix epoch
   */
  static String signAssetGrant(String apiKey, String projectId, String asset, String scope, long expirySeconds) {
    try {
      MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
      String secret = HexFormat.of().formatHex(sha256.digest(apiKey.getBytes(StandardCharsets.UTF_8)));
      byte[] keyHash = MessageDigest.getInstance("SHA-256").digest(("calmlens-asset-grant-key-id:v1:" + secret).getBytes(StandardCharsets.UTF_8));
      Base64.Encoder base64 = Base64.getUrlEncoder().withoutPadding();
      String keyId = base64.encodeToString(java.util.Arrays.copyOf(keyHash, 9));
      String payload = String.join(".", "k1", keyId, Long.toString(expirySeconds, 36), scope, asset);
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      byte[] signature = mac.doFinal(("calmlens-asset-grant-key:v1\n" + projectId + "\n" + payload).getBytes(StandardCharsets.UTF_8));
      byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
      byte[] signed = java.util.Arrays.copyOf(bytes, bytes.length + 16);
      System.arraycopy(signature, 0, signed, bytes.length, 16);
      return "sig_" + base64.encodeToString(signed);
    } catch (java.security.GeneralSecurityException unavailable) {
      throw new IllegalStateException("SHA-256 or HmacSHA256 is unavailable", unavailable);
    }
  }

  /** The query parameter that carries a transform's signature. */
  static final String TRANSFORM_SIGNATURE_PARAM = "s";

  /**
   * A transform's signature with {@code apiKey}: the key's ID, then the first 12 bytes of an
   * HMAC-SHA256 under its signing secret over the project, asset segment, resource and filtered selector,
   * each as the URL's path writes it, base64url-encoded: 28 characters. It never expires.
   */
  static String signTransform(String apiKey, String projectId, String assetSegment, String resource, String selector) {
    try {
      String secret = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(apiKey.getBytes(StandardCharsets.UTF_8)));
      byte[] keyHash = MessageDigest.getInstance("SHA-256").digest(("calmlens-asset-grant-key-id:v1:" + secret).getBytes(StandardCharsets.UTF_8));
      Base64.Encoder base64 = Base64.getUrlEncoder().withoutPadding();
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      String protectedSelector = CdnUrls.signedTransformSelector(selector);
      byte[] signature = mac.doFinal(String.join("\n", "calmlens-transform:v1", projectId, assetSegment, resource, protectedSelector).getBytes(StandardCharsets.UTF_8));
      return base64.encodeToString(java.util.Arrays.copyOf(keyHash, 9)) + base64.encodeToString(java.util.Arrays.copyOf(signature, 12));
    } catch (java.security.GeneralSecurityException unavailable) {
      throw new IllegalStateException("SHA-256 or HmacSHA256 is unavailable", unavailable);
    }
  }

  /**
   * {@code url} with its transform signed (the {@code s} query parameter): the asset segment,
   * resource and filtered selector after {@code /assets/{project}/}. A URL without a selector is
   * returned as it is.
   */
  static String signTransformedUrl(String url, String projectId, String apiKey) {
    int query = url.indexOf('?');
    String path = query < 0 ? url : url.substring(0, query);
    String prefix = "/assets/" + id(projectId) + "/";
    int at = path.indexOf(prefix);
    if (at < 0) return url;
    String[] parts = path.substring(at + prefix.length()).split("/", -1);
    if (parts.length < 3) return url;
    String selector = String.join("/", java.util.Arrays.copyOfRange(parts, 2, parts.length));
    String param = TRANSFORM_SIGNATURE_PARAM + "=" + signTransform(apiKey, projectId, parts[0], parts[1], selector);
    return query < 0 || query == url.length() - 1 ? path + "?" + param : url + "&" + param;
  }

  /**
   * Signs a {@code clct_…} client token at {@code now} (epoch milliseconds) with {@code nonce}:
   * {@code clct_}, base64url claims, and the hex HMAC-SHA256 of {@code calmlens-client-token:v1:}
   * and the claims, keyed with the hex SHA-256 of the API key. Claims are written in JavaScript's
   * {@code JSON.stringify} key order.
   */
  static SignedClientToken signClientToken(String apiKey, String projectId, @Nullable ClientTokenSignParams options, long now, String nonce) {
    if (options == null) throw argument("Params are required");
    if (projectId == null || projectId.isEmpty()) throw argument("projectId is required");
    int ttl = options.getExpiresIn().orElse(DEFAULT_CLIENT_TOKEN_EXPIRES_IN_SECONDS);
    if (ttl < 1 || ttl > MAX_CLIENT_TOKEN_EXPIRES_IN_SECONDS)
      throw argument("expiresIn must be a whole number of seconds, 1 to " + MAX_CLIENT_TOKEN_EXPIRES_IN_SECONDS);

    ClientTokenSignParams.ReadOptions read = options.getRead().orElse(null);
    String readFolderId = null;
    String readAccept = null;
    if (read != null) {
      readFolderId = read.getFolderId().orElse(null);
      if (readFolderId != null) id(readFolderId);
      readAccept = read.getAccept().orElse(null);
      if (readAccept != null && FileTypes.parseAccept(readAccept) == null)
        throw argument("read.accept must be comma-separated file types such as image, video/mp4 or .pdf");
    }
    boolean update = options.getUpdate().orElse(false);
    boolean delete = options.getDelete().orElse(false);
    if (read == null && (update || delete)) throw argument("update and delete need read, which sets the files they reach");

    ClientTokenSignParams.UploadOptions upload = options.getUpload().orElse(null);
    String uploaderId = null;
    boolean singleUse = true;
    String externalId = null;
    String parentId = null;
    if (upload != null) {
      uploaderId = upload.getUploaderId().orElse(null);
      id(uploaderId);
      singleUse = !Boolean.FALSE.equals(upload.getSingleUse().orElse(null));
      if (singleUse && (nonce == null || nonce.isEmpty())) throw argument("nonce is required");
      externalId = upload.getExternalId().orElse(null);
      if (externalId != null && externalId.isEmpty()) throw argument("upload.externalId must be a non-empty string");
      parentId = upload.getParentId().orElse(null);
      if (parentId != null && parentId.isEmpty()) throw argument("upload.parentId must be a non-empty string");
    }

    ClientTokenSignParams.AuthorOptions author = options.getAuthor().orElse(null);
    String authorId = null;
    String authorName = null;
    String avatarUrl = null;
    String email = null;
    Boolean verified = null;
    java.util.List<String> verifiedThreads = null;
    if (author != null) {
      authorId = author.getId().orElse(null);
      if (authorId == null || authorId.isEmpty() || authorId.length() > 256)
        throw argument("author.id must be a string of 1 to 256 characters");
      authorName = author.getName().orElse(null);
      avatarUrl = author.getAvatarUrl().filter(value -> !value.isEmpty()).orElse(null);
      email = author.getEmail().filter(value -> !value.isEmpty()).orElse(null);
      // One @ with text either side, no whitespace, at most 320 characters.
      if (email != null && (email.length() > 320 || !email.matches("[^\\s@]+@[^\\s@]+")))
        throw argument("author.email must be an email address");
      verified = author.getVerified().orElse(null);
      verifiedThreads = author.getVerifiedThreads().orElse(null);
      if (verified != null && verifiedThreads != null)
        throw argument("Pass either author.verified or author.verifiedThreads, not both");
      if (verifiedThreads != null) {
        if (verifiedThreads.isEmpty() || verifiedThreads.size() > 50)
          throw argument("author.verifiedThreads must have 1 to 50 non-empty thread keys");
        for (String key : verifiedThreads) {
          if (key == null || key.isEmpty())
            throw argument("author.verifiedThreads must contain only non-empty thread keys");
        }
      }
    }

    if (read == null && upload == null && author == null)
      throw argument("Pass at least one capability: read, upload, or author");

    long expiresAt = now + ttl * 1000L;
    StringBuilder claims = new StringBuilder();
    claims.append("{\"v\":1,\"p\":").append(jsonString(projectId))
        .append(",\"k\":").append(jsonString(clientTokenKeyPrefix(apiKey)))
        .append(",\"e\":").append(expiresAt);
    if (read != null) {
      claims.append(",\"r\":{");
      boolean first = true;
      if (readFolderId != null) {
        claims.append("\"f\":").append(jsonString(readFolderId));
        first = false;
      }
      if (readAccept != null) {
        if (!first) claims.append(',');
        claims.append("\"t\":").append(jsonString(readAccept));
        first = false;
      }
      if (read.getIncludeUnavailable().orElse(false)) claims.append(first ? "\"s\":true" : ",\"s\":true");
      claims.append('}');
    }
    if (upload != null) {
      claims.append(",\"u\":{\"u\":").append(jsonString(uploaderId));
      if (singleUse) claims.append(",\"n\":").append(jsonString(nonce));
      if (externalId != null) claims.append(",\"x\":").append(jsonString(externalId));
      if (parentId != null) claims.append(",\"p\":").append(jsonString(parentId));
      uploadAssetClaims(upload).forEach((name, value) -> claims.append(",\"").append(name).append("\":").append(value));
      claims.append('}');
    }
    if (author != null) {
      claims.append(",\"a\":{\"u\":").append(jsonString(authorId));
      if (authorName != null) claims.append(",\"n\":").append(jsonString(authorName));
      if (avatarUrl != null) claims.append(",\"a\":").append(jsonString(avatarUrl));
      if (email != null) claims.append(",\"m\":").append(jsonString(email));
      if (author.getAgeConfirmed().orElse(false)) claims.append(",\"g\":true");
      if (verified != null) {
        claims.append(",\"v\":").append(verified ? "true" : "false");
      } else if (verifiedThreads != null) {
        claims.append(",\"v\":[");
        for (int i = 0; i < verifiedThreads.size(); i++) {
          if (i > 0) claims.append(',');
          claims.append(jsonString(verifiedThreads.get(i)));
        }
        claims.append(']');
      }
      claims.append('}');
    }
    if (options.getSkipHumanCheck().orElse(false)) claims.append(",\"h\":true");
    if (update) claims.append(",\"w\":true");
    if (delete) claims.append(",\"d\":true");
    claims.append('}');
    String body = Base64.getUrlEncoder().withoutPadding().encodeToString(claims.toString().getBytes(StandardCharsets.UTF_8));
    JsonObject token = new JsonObject();
    token.addProperty("token", "clct_" + body + "." + keySignature(apiKey, "calmlens-client-token:v1:" + body));
    token.addProperty("expiresAt", expiresAt);
    return Json.GSON.fromJson(token, SignedClientToken.class);
  }

  /** The claims, by name and as JSON, for what an upload token fixes for its asset and allows within the uploader's limits. */
  private static Map<String, String> uploadAssetClaims(ClientTokenSignParams.UploadOptions upload) {
    JsonObject encoded = encode(upload);
    Map<String, String> claims = new LinkedHashMap<>();
    String name = upload.getName().orElse(null);
    if (name != null) {
      if (name.isBlank() || name.length() > 1024) throw argument("upload.name must be a string of 1 to 1024 characters");
      claims.put("l", jsonString(name));
    }
    if (isSet(encoded, "visibility")) claims.put("v", Json.write(encoded.get("visibility")));
    if (isSet(encoded, "processingOptions")) claims.put("o", Json.write(encoded.get("processingOptions")));
    Long largest = upload.getMaxSizeInBytes().orElse(null);
    if (largest != null) {
      if (largest < 1) throw argument("upload.maxSizeInBytes must be at least 1");
      claims.put("s", largest.toString());
    }
    List<String> types = upload.getAllowedContentTypes().orElse(null);
    if (types != null) {
      String accept = String.join(",", types);
      if (FileTypes.parseAccept(accept) == null)
        throw argument("upload.allowedContentTypes must be 1 to 20 file types such as image, video/mp4 or .pdf");
      claims.put("c", jsonString(accept));
    }
    Map<String, @Nullable Object> metadata = upload.getMetadata().orElse(null);
    if (metadata != null) {
      String json = Json.write(encoded.get("metadata"));
      if (metadata.size() > 100 || metadata.keySet().stream().anyMatch(String::isBlank) || json.getBytes(StandardCharsets.UTF_8).length > 8192)
        throw argument("upload.metadata must have at most 100 named fields and 8192 bytes as JSON");
      claims.put("m", json);
    }
    List<String> tags = upload.getTags().orElse(null);
    if (tags != null) {
      if (tags.size() > 100 || tags.stream().anyMatch(tag -> tag.isBlank() || tag.length() > 256))
        throw argument("upload.tags must be at most 100 tags of 1 to 256 characters");
      claims.put("g", Json.write(encoded.get("tags")));
    }
    String policyId = upload.getPolicyId().orElse(null);
    if (policyId != null) {
      if (policyId.isBlank() || policyId.length() > 64) throw argument("upload.policyId must be a string of 1 to 64 characters");
      claims.put("y", jsonString(policyId));
    }
    return claims;
  }

  /** The prefix of an API key that client tokens name it by: 13 characters of a {@code clsk_} key, else 8. */
  private static String clientTokenKeyPrefix(String apiKey) {
    return apiKey.substring(0, Math.min(apiKey.length(), apiKey.startsWith("clsk_") ? 13 : 8));
  }

  /** The hex HMAC-SHA256 of {@code message}, keyed with the hex SHA-256 of the API key, which CalmLens stores as the key's hash. */
  private static String keySignature(String apiKey, String message) {
    try {
      String secret = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(apiKey.getBytes(StandardCharsets.UTF_8)));
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      return HexFormat.of().formatHex(mac.doFinal(message.getBytes(StandardCharsets.UTF_8)));
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }

  /**
   * A JSON string as {@code JSON.stringify} writes it: only quotes, backslashes, control characters
   * and lone surrogates are escaped; everything else, {@code /}, {@code <}, {@code >} and {@code &}
   * included, is written as it is.
   */
  static String jsonString(String value) {
    StringBuilder out = new StringBuilder("\"");
    for (int i = 0; i < value.length(); i++) {
      char c = value.charAt(i);
      switch (c) {
        case '"' -> out.append("\\\"");
        case '\\' -> out.append("\\\\");
        case '\b' -> out.append("\\b");
        case '\f' -> out.append("\\f");
        case '\n' -> out.append("\\n");
        case '\r' -> out.append("\\r");
        case '\t' -> out.append("\\t");
        default -> {
          boolean lone = Character.isHighSurrogate(c) ? i + 1 >= value.length() || !Character.isLowSurrogate(value.charAt(i + 1))
              : Character.isLowSurrogate(c) && (i == 0 || !Character.isHighSurrogate(value.charAt(i - 1)));
          if (c < 0x20 || lone) out.append(String.format("\\u%04x", (int) c));
          else out.append(c);
        }
      }
    }
    return out.append('"').toString();
  }









  // ------------------------------------------------------------------ Lenses





  /** Assets: uploads, moderation, listing and management. Reached through {@link CalmLensServerClient#assets()}. */
  public final class AssetService {
    private AssetService() {}

    /**
     * Uploads an asset and returns without waiting for its decision ({@code wait=false}): its
     * {@code classification.status} is {@code queued} ({@code uploading} for the first part of a
     * multipart upload). The upload carries an {@code Idempotency-Key}, so it is retried safely.
     *
     * <p>Content larger than {@link Builder#partSizeBytes(long)} (bytes, base64 or a file) is sent
     * as a multipart upload in parts of that size, each retried on its own; calling again with the
     * same idempotency key (at most 240 characters) resumes an interrupted upload. The same applies
     * to {@code classify}.
     *
     * @param params name and content, part or url
     * @return the new asset
     */
    public Asset create(AssetCreateParams params) { return create(params, null); }

    /** Queue a replacement for the external ID supplied in the upload parameters. */
    public Asset createVersion(AssetCreateParams params) { return createVersion(params, null); }

    /** Queue a replacement using the supplied request budget. */
    public Asset createVersion(AssetCreateParams params, @Nullable RequestOptions requestOptions) {
      String externalId = params.getExternalId().orElse("");
      if (externalId.isEmpty()) throw argument("An external ID is required");
      try {
        return with(requestOptions, "assets.createVersion").submitAsset(params, false, key(requestOptions), true);
      } catch (CalmLensException failure) {
        ErrorTags.externalId(failure, externalId);
        throw failure;
      }
    }

    /** Wait for the requested file to be prepared. */
    public Asset waitForDelivery(String assetId, DeliveryResource resource) {
      return waitForDelivery(assetId, resource, null, null);
    }

    /** Wait with a timeout shared by all checks. */
    public Asset waitForDelivery(String assetId, DeliveryResource resource, @Nullable Duration timeout,
        @Nullable RequestOptions requestOptions) {
      if (resource == null) throw argument("Choose a delivery resource");
      return with(requestOptions, "assets.waitForDelivery").awaitDecision(assetId, timeout, resource);
    }

    /**
     * @param params name and content, part or url
     * @param requestOptions idempotency key, deadlines, retries and headers for this call
     * @return the new asset
     */
    public Asset create(AssetCreateParams params, @Nullable RequestOptions requestOptions) {
      return with(requestOptions, "assets.create").submit(params, false, key(requestOptions));
    }

    /**
     * Uploads bytes and returns without waiting for their decision.
     *
     * @param name asset name
     * @param bytes content
     * @param mimeType MIME type, such as {@code image/png}
     * @return the new asset
     */
    public Asset create(String name, byte[] bytes, String mimeType) {
      return create(AssetCreateParams.builder().setName(name).setContent(Content.bytes(bytes, mimeType)).build());
    }

    /**
     * Uploads an asset and waits for its moderation decision ({@code wait=true}).
     *
     * @param params name and content, part or url
     * @return the classified asset
     */
    public Asset classify(AssetCreateParams params) { return classify(params, null); }

    /**
     * @param params name and content, part or url
     * @param requestOptions idempotency key, deadlines, retries and headers for this call
     * @return the classified asset
     */
    public Asset classify(AssetCreateParams params, @Nullable RequestOptions requestOptions) {
      return with(requestOptions, "assets.classify").submit(params, true, key(requestOptions));
    }

    /** @param params search query @return matches, best first */
    public AssetSearchResponse search(AssetSearchParams params) { return search(params, null); }

    /**
     * @param params search query
     * @param requestOptions deadlines, retries and headers for this call
     * @return matches, best first
     */
    public AssetSearchResponse search(AssetSearchParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.search");
      return c.decode(c.json("GET", project("assets/search"), encode(required(params)), null), AssetSearchResponse.class);
    }

    /** @return the first page of the project's assets, newest first */
    public AssetPage list() { return list(null, null); }

    /**
     * Lists one page of the project's assets, newest first unless {@code sort} says otherwise. Pass
     * {@code setFilter("folderId==fldr_...")} for one folder's assets.
     *
     * @param params page, filter and sort, or null for the first page
     * @return one page of assets
     */
    public AssetPage list(@Nullable AssetListParams params) { return list(params, null); }

    /**
     * @param params page, filter and sort, or null for the first page
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of assets
     */
    public AssetPage list(@Nullable AssetListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.list");
      return c.decode(c.json("GET", project("assets"), encode(params), null), AssetPage.class);
    }

    /**
     * Iterates over every matching asset, page by page, from the supplied cursor.
     *
     * @param params page size, filter and sort, or null for every asset
     * @return a lazy iterable
     */
    public AutoPager<Asset> iterate(@Nullable AssetListParams params) { return iterate(params, null); }

    /**
     * @param params page size, filter and sort, or null for every asset
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable
     */
    public AutoPager<Asset> iterate(@Nullable AssetListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.iterate");
      JsonObject o = encode(params);
      return pages(o, cursor -> c.page(project("assets"), o, cursor, AssetPage.class));
    }

    /** @param assetId the asset @return the asset */
    public Asset retrieve(String assetId) { return retrieve(assetId, (RequestOptions) null); }

    /**
     * @param assetId the asset
     * @param requestOptions deadlines, retries and headers for this call
     * @return the asset
     */
    public Asset retrieve(String assetId, @Nullable RequestOptions requestOptions) { return retrieve(assetId, null, requestOptions); }

    /**
     * Retrieves the asset, optionally waiting for its decision: with {@code waitFor} {@link
     * AssetWaitFor#DECISION}, the API holds the response until the asset's {@code
     * classification.status} is {@code completed} or {@code failed}, or until {@code waitTimeout}
     * seconds (1 to 30, default 30) pass, when it returns the asset as it then is. The request's
     * timeout is lengthened to outlast the wait. An asset in the project's trash is {@link
     * ErrorCodes#ASSET_NOT_FOUND}, as if deleted, unless {@code includeTrashed} is true, which
     * returns it with its {@code trashedAt} and needs the {@code assets:trash} permission.
     *
     * @param assetId the asset
     * @param params what to wait for and whether to include the trash, or null to answer at once
     * @return the asset
     */
    public Asset retrieve(String assetId, @Nullable AssetRetrieveParams params) { return retrieve(assetId, params, null); }

    /**
     * @param assetId the asset
     * @param params what to wait for, or null to answer at once
     * @param requestOptions deadlines, retries and headers for this call
     * @return the asset
     * @see #retrieve(String, AssetRetrieveParams)
     */
    public Asset retrieve(String assetId, @Nullable AssetRetrieveParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.retrieve");
      JsonObject query = encode(params);
      if (query.has("waitTimeout")) {
        long wait = query.get("waitTimeout").getAsLong();
        if (wait < 1) throw argument("waitTimeout must be a whole number of seconds, at least 1");
      }
      if (!query.has("waitFor")) return c.decode(c.json("GET", "/assets/" + id(assetId), query.isEmpty() ? null : query, null), Asset.class);
      Duration wait = query.has("waitTimeout") ? Duration.ofSeconds(query.get("waitTimeout").getAsLong()) : MAX_DECISION_WAIT;
      return c.decode(c.execute(c.decisionWait(assetId, query, wait), null), Asset.class);
    }

    /**
     * Retrieves the project's asset that has this {@code externalId}, such as the one an {@link
     * ErrorCodes#ASSET_DUPLICATE_EXTERNAL_ID} error names in its {@code assetId} detail.
     *
     * @param externalId the external ID the asset was uploaded or updated with
     * @return the asset
     * @throws com.calmlens.exception.NotFoundException {@link ErrorCodes#ASSET_NOT_FOUND} when no asset has it
     */
    public Asset retrieveByExternalId(String externalId) { return retrieveByExternalId(externalId, null); }

    /**
     * @param externalId the external ID the asset was uploaded or updated with
     * @param requestOptions deadlines, retries and headers for this call
     * @return the asset
     * @see #retrieveByExternalId(String)
     */
    public Asset retrieveByExternalId(String externalId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.retrieveByExternalId");
      return c.decode(c.json("GET", project("assets/by-external-id/" + id(externalId)), null, null), Asset.class);
    }

    /**
     * Retrieves the asset until it is settled, waiting up to {@link #DEFAULT_DECISION_TIMEOUT}.
     *
     * @param assetId the asset
     * @return the settled asset
     * @see #waitForDecision(String, Duration, RequestOptions)
     */
    public Asset waitForDecision(String assetId) { return waitForDecision(assetId, null, null); }

    /**
     * Retrieves the asset until it is settled.
     *
     * @param assetId the asset
     * @param timeout how long to wait; {@link #DEFAULT_DECISION_TIMEOUT} when null, and zero checks once
     * @return the settled asset
     * @see #waitForDecision(String, Duration, RequestOptions)
     */
    public Asset waitForDecision(String assetId, @Nullable Duration timeout) { return waitForDecision(assetId, timeout, null); }

    /**
     * Retrieves the asset until it is settled, its {@code classification.status} {@code completed}
     * (with its decision in {@code classification.moderation.decision}) or {@code failed}, and
     * returns it. A {@code queued} or {@code processing} asset is still waiting, even when a
     * reviewer has already decided it. Each check is a long-poll: a retrieve the API holds until the
     * decision or for up to {@link #MAX_DECISION_WAIT} ({@code waitFor=decision}), repeated until
     * the timeout (60 seconds by default), and no check waits past it. Webhooks report decisions
     * without polling.
     *
     * @param assetId the asset
     * @param timeout how long to wait; {@link #DEFAULT_DECISION_TIMEOUT} when null, and zero checks once
     * @param requestOptions deadlines, retries and headers for each check
     * @return the settled asset
     * @throws com.calmlens.exception.TimeoutException when the timeout passes before the asset is
     *     settled, with {@code assetId} and the last {@code classificationStatus} and {@code
     *     moderationDecision} in its details
     * @throws com.calmlens.exception.CancelledException when the thread is interrupted (the
     *     interrupt flag is kept)
     */
    public Asset waitForDecision(String assetId, @Nullable Duration timeout, @Nullable RequestOptions requestOptions) {
      return with(requestOptions, "assets.waitForDecision").awaitDecision(assetId, timeout, null);
    }

    /** @param assetId the asset @param params the fields to change @return the updated asset */
    public Asset update(String assetId, AssetUpdateParams params) { return update(assetId, params, null); }

    /**
     * @param assetId the asset
     * @param params the fields to change
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the updated asset
     */
    public Asset update(String assetId, AssetUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.update");
      return c.decode(c.json("PATCH", "/assets/" + id(assetId), null, encode(required(params))), Asset.class);
    }

    /** Run missing person or face detection on an existing image.
     * @param assetId the stored image
     * @param params detections to add
     * @return the updated asset
     */
    public Asset classifyFeatures(String assetId, AssetClassifyFeaturesParams params) {
      return classifyFeatures(assetId, params, null);
    }

    /** Run missing person or face detection on an existing image.
     * @param assetId the stored image
     * @param params detections to add
     * @param requestOptions options for the call
     * @return the updated asset
     */
    public Asset classifyFeatures(String assetId, AssetClassifyFeaturesParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.classifyFeatures");
      return c.decode(c.json("POST", "/assets/" + id(assetId) + "/classify-features", null, encode(required(params))), Asset.class);
    }

    /**
     * Processes an asset whose {@code classification.status} is {@code failed} again; its
     * moderation decision returns to null. Its content must still be held.
     *
     * @param assetId the asset
     * @return the asset, processing again
     */
    public Asset retry(String assetId) { return retry(assetId, null); }

    /**
     * @param assetId the asset
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the asset, processing again
     */
    public Asset retry(String assetId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.retry");
      return c.decode(c.json("POST", "/assets/" + id(assetId) + "/retry", null, null), Asset.class);
    }

    /**
     * Completes an open bundle: it takes no more sub-assets, and CalmLens moderates its sub-assets together
     * and gives the bundle one decision. Returns the bundle, still pending: wait for its decision
     * with {@link #waitForDecision(String)} or its decision event. Refused with {@link
     * ErrorCodes#BUNDLE_EMPTY} before any sub-asset is uploaded, and {@link ErrorCodes#BUNDLE_CLOSED} once
     * it was completed or expired.
     *
     * @param assetId the bundle
     * @return the bundle, processing
     */
    public Asset completeBundle(String assetId) { return completeBundle(assetId, null); }

    /**
     * @param assetId the bundle
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the bundle, processing
     */
    public Asset completeBundle(String assetId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.completeBundle");
      return c.decode(c.json("POST", "/assets/" + id(assetId) + "/complete", null, null), Asset.class);
    }

    /**
     * Creates a bundle, uploads each of its sub-assets in order with the bundle as their {@code
     * parentId}, and completes it, so CalmLens moderates the sub-assets together and gives the bundle
     * one decision. Returns the completed bundle, still pending; its sub-assets are its children ({@link
     * #listChildren(String)}). A failed step throws its error and sends nothing more, leaving the
     * bundle open until it expires an hour after it was created.
     *
     * @param params the bundle's own fields and its sub-assets
     * @return the completed bundle
     */
    public Asset createBundle(AssetCreateBundleParams params) { return createBundle(params, null); }

    /**
     * Like {@link #createBundle(AssetCreateBundleParams)}. With an idempotency key, each step sends
     * a key derived from it ({@code <key>:bundle}, {@code <key>:part-<n>} from 1 and {@code
     * <key>:complete}), so the whole call can be retried safely; without one, each step gets its
     * own.
     *
     * @param params the bundle's own fields and its sub-assets
     * @param requestOptions an idempotency key, deadlines, retries and headers for this call
     * @return the completed bundle
     */
    public Asset createBundle(AssetCreateBundleParams params, @Nullable RequestOptions requestOptions) {
      if (params == null) throw argument("Params are required");
      List<BundleSubAssetParams> subAssets = params.getSubAssets().orElse(List.of());
      if (subAssets.isEmpty()) throw argument("subAssets must list at least one sub-asset");
      for (BundleSubAssetParams subAsset : subAssets) if (subAsset == null) throw argument("subAssets must not hold null");
      String key = key(requestOptions);
      // The call's settings and deadline cover every step; each step carries its own key.
      CalmLensServerClient c = with(requestOptions == null ? null : requestOptions.toBuilder().setIdempotencyKey(null).build(), "assets.createBundle");
      AssetCreateParams.Builder bundle = AssetCreateParams.builder().setType(AssetCreateType.BUNDLE)
          .setName(params.getName().orElse(null))
          .setVisibility(params.getVisibility().orElse(null))
          .setProcessingOptions(params.getProcessingOptions().orElse(null))
          .setMetadata(params.getMetadata().orElse(null))
          .setTags(params.getTags().orElse(null))
          .setAltText(params.getAltText().orElse(null))
          .setAuthorId(params.getAuthorId().orElse(null))
          .setContext(params.getContext().orElse(null))
          .setExternalId(params.getExternalId().orElse(null))
          .setExternalUrl(params.getExternalUrl().orElse(null))
          .setFolderId(params.getFolderId().orElse(null))
          .setFolder(params.getFolder().orElse(null))
          .setUploaderId(params.getUploaderId().orElse(null))
          .setPolicyId(params.getPolicyId().orElse(null))
          .putAllExtraParam(params.getExtraParams());
      if (params.isCleared("folderId")) bundle.clearFolderId();
      Asset created = c.with(null, "assets.create").submit(bundle.build(), false, key == null ? null : key + ":bundle");
      for (int i = 0; i < subAssets.size(); i++) {
        BundleSubAssetParams subAsset = subAssets.get(i);
        String name = subAsset.getName().orElseGet(() -> subAsset.getContent().flatMap(Content::getFile)
            .map(file -> file.getFileName() == null ? null : file.getFileName().toString()).orElse(null));
        AssetCreateParams upload = AssetCreateParams.builder().setName(name)
            .setContent(subAsset.getContent().orElse(null))
            .setUrl(subAsset.getUrl().orElse(null))
            .setProcessingOptions(subAsset.getProcessingOptions().orElse(null))
            .setMetadata(subAsset.getMetadata().orElse(null))
            .setTags(subAsset.getTags().orElse(null))
            .setAltText(subAsset.getAltText().orElse(null))
            .setAuthorId(subAsset.getAuthorId().orElse(null))
            .setContext(subAsset.getContext().orElse(null))
            .setExternalUrl(subAsset.getExternalUrl().orElse(null))
            .setParentId(created.getId())
            .putAllExtraParam(subAsset.getExtraParams())
            .build();
        c.with(null, "assets.create").submit(upload, false, key == null ? null : key + ":part-" + (i + 1));
      }
      return c.completeStep(created.getId(), key == null ? null : key + ":complete");
    }

    /**
     * Records a reviewer's decision: the moderation decision becomes {@code decision}, a
     * {@code decided} entry with the note and any categories is added to
     * {@code classification.moderation.history}, and an {@code asset.<status>} event is recorded. An asset still pending moderation can only be
     * blocked or purged; purging deletes the stored content and needs the {@code assets:delete}
     * permission.
     *
     * @param assetId the asset
     * @param params the decision and note
     * @return the asset
     */
    public Asset decide(String assetId, AssetDecideParams params) { return decide(assetId, params, null); }

    /**
     * @param assetId the asset
     * @param params the decision and note
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the asset
     */
    public Asset decide(String assetId, AssetDecideParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.decide");
      return c.decode(c.json("POST", "/assets/" + id(assetId) + "/decisions", null, encode(required(params))), Asset.class);
    }

    /**
     * Sends an asset to the project's human review queue, such as when one of your app's users
     * reports it. It doesn't change how the asset is delivered: a reviewer's decision does. Every
     * call records a {@code reported} entry in the asset's history and sends {@code
     * asset.reported}. Returns the review: a new one (HTTP 201, reason {@code reported}, sending
     * {@code asset.review-requested}), or the one already waiting for the asset (HTTP 200), which
     * the report joins. The review's {@code note} is this report's. An asset still uploading or
     * processing, or whose processing failed, can be reported too: its review joins the queue, and
     * its {@code pendingReview} is set, once a decision lands.
     *
     * @param assetId the asset
     * @return the review
     * @throws com.calmlens.exception.ConflictException {@link ErrorCodes#ASSET_NOT_REVIEWABLE}, whose
     *     {@code reason} detail is {@code child-asset} or {@code content-unavailable}
     * @see #requestReview(String, AssetRequestReviewParams, RequestOptions)
     */
    public AssetReviewRequest requestReview(String assetId) { return requestReview(assetId, null, null); }

    /**
     * @param assetId the asset
     * @param params a note reviewers see, or null
     * @return the review
     * @see #requestReview(String, AssetRequestReviewParams, RequestOptions)
     */
    public AssetReviewRequest requestReview(String assetId, @Nullable AssetRequestReviewParams params) { return requestReview(assetId, params, null); }

    /**
     * Sends an asset to the project's human review queue. Retried safely with an idempotency key
     * ({@link RequestOptions.Builder#setIdempotencyKey(String)}); without one it isn't retried. It
     * fails with {@link ErrorCodes#ASSET_NOT_REVIEWABLE} (its {@code reason} detail is {@code
     * child-asset} or {@code content-unavailable}) and {@link
     * ErrorCodes#ASSET_HELD}.
     *
     * @param assetId the asset
     * @param params a note reviewers see, or null
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the review: a new one ({@code reported}), or the one already waiting for the asset
     */
    public AssetReviewRequest requestReview(String assetId, @Nullable AssetRequestReviewParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.requestReview");
      return c.decode(c.json("POST", "/assets/" + id(assetId) + "/review-requests", null, encode(params)), AssetReviewRequest.class);
    }

    /**
     * Removes the asset's stored content (the CDN stops serving it); the record and report stay,
     * with {@code content.status} {@code removed} and {@code content.removalReason} {@code requested}.
     *
     * @param assetId the asset
     * @return the asset
     */
    public Asset removeContent(String assetId) { return removeContent(assetId, null); }

    /**
     * @param assetId the asset
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the asset
     */
    public Asset removeContent(String assetId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.removeContent");
      return c.decode(c.json("DELETE", "/assets/" + id(assetId) + "/content", null, null), Asset.class);
    }

    /**
     * Deletes the asset with its child assets. It goes into the project's trash for {@code
     * trashRetentionDays} (30 by default), where it is no longer delivered or listed but can be
     * brought back with {@link #restore(String)}, and is then deleted for good with its report and
     * stored content; this records {@code asset.trashed}. An asset in the trash acts as deleted, so
     * deleting it again fails with {@link ErrorCodes#ASSET_NOT_FOUND} and changes nothing: to delete
     * it for good at once, pass {@code permanent} ({@link #delete(String, AssetDeleteParams)}). In a
     * project whose {@code trashRetentionDays} is 0, every deletion is for good and records {@code
     * asset.deleted}. An asset extracted from another (one with a {@code parentId}) fails with
     * {@code asset/child-not-deletable}: delete its parent instead.
     *
     * @param assetId the asset
     * @return the asset in the trash, with its {@code trashedAt}, or no asset once it is deleted for good
     */
    public DeleteAssetResult delete(String assetId) { return delete(assetId, null, null); }

    /**
     * @param assetId the asset
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the asset in the trash, with its {@code trashedAt}, or no asset once it is deleted for good
     * @see #delete(String)
     */
    public DeleteAssetResult delete(String assetId, @Nullable RequestOptions requestOptions) { return delete(assetId, null, requestOptions); }

    /**
     * Deletes the asset with its child assets as {@link #delete(String)} does, or, with {@code
     * permanent} true, deletes it for good at once, from the trash or not, recording {@code
     * asset.deleted}; that needs the {@code assets:trash} permission too.
     *
     * @param assetId the asset
     * @param params whether to delete it for good at once, or null to move it into the trash
     * @return the asset in the trash, with its {@code trashedAt}, or no asset once it is deleted for good
     */
    public DeleteAssetResult delete(String assetId, @Nullable AssetDeleteParams params) { return delete(assetId, params, null); }

    /**
     * @param assetId the asset
     * @param params whether to delete it for good at once, or null to move it into the trash
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the asset in the trash, with its {@code trashedAt}, or no asset once it is deleted for good
     * @see #delete(String, AssetDeleteParams)
     */
    public DeleteAssetResult delete(String assetId, @Nullable AssetDeleteParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.delete");
      JsonObject query = encode(params);
      return c.decode(c.json("DELETE", "/assets/" + id(assetId), query.isEmpty() ? null : query, null), DeleteAssetResult.class);
    }

    /**
     * Deletes, restores, tags, moves, describes or edits the metadata of up to 500 assets, or
     * removes their stored content, in one request ({@link AssetBatchOperation}). Every asset must
     * exist in the project, and only {@code delete-permanently} and {@code restore} take assets in
     * the trash, which the other operations treat as not found; the key needs {@code assets:delete}
     * for each asset's folder to delete or remove content, {@code assets:trash} to restore, both to
     * delete for good, or {@code assets:update} to tag, move, describe or edit metadata (for a move,
     * in the target folder too); a deletion or restore can't name an asset extracted from another
     * ({@code asset/child-not-deletable}), nor a move ({@code asset/child-not-movable}); and a move
     * needs a folder of the project ({@code folder/not-found}), or nothing is queued. The work runs
     * in the background: {@code delete} trashes or deletes each asset as {@link #delete(String)}
     * does, {@code delete-permanently} deletes each for good and {@code restore} brings back each
     * one in the trash, recording {@code asset.trashed}, {@code asset.deleted} or {@code
     * asset.restored}; {@code remove-content} records {@code asset.content-removed}. Each of those
     * events carries a {@code batch-id} fact naming the response's {@code batchId}; {@code
     * auto-tag}, which has each asset not yet described ask for automatic tagging, and the edits
     * record none. Assets under a safety hold are skipped. Retried only with an idempotency key
     * ({@link RequestOptions.Builder#setIdempotencyKey(String)}).
     *
     * @param params the asset IDs and the operation
     * @return the batch's ID, status and asset count
     */
    public BatchAssetsResponse batch(AssetBatchParams params) { return batch(params, null); }

    /**
     * @param params the asset IDs and the operation
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the batch's ID, status and asset count
     */
    public BatchAssetsResponse batch(AssetBatchParams params, @Nullable RequestOptions requestOptions) {
      validateBatch(params);
      CalmLensServerClient c = with(requestOptions, "assets.batch");
      return c.decode(c.json("POST", project("assets/batch"), null, encode(params)), BatchAssetsResponse.class);
    }

    /**
     * Brings an asset in the project's trash back, with its child assets, and records {@code
     * asset.restored}. Needs the {@code assets:trash} permission. An asset that isn't in the trash
     * fails with {@code asset/not-trashed}.
     *
     * @param assetId the trashed asset
     * @return the restored asset
     */
    public Asset restore(String assetId) { return restore(assetId, null); }

    /**
     * @param assetId the trashed asset
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the restored asset
     */
    public Asset restore(String assetId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.restore");
      return c.decode(c.json("POST", "/assets/" + id(assetId) + "/restore", null, null), Asset.class);
    }

    /**
     * Makes an earlier version of an asset current again: it takes back the {@code externalId}, and
     * the versions uploaded after it leave the chain as standalone assets. The current version, or
     * an asset never replaced that holds its external ID, is returned as it is. Fails with {@code
     * asset/version-not-restorable} ({@code details.reason} says why) for an asset that was never a
     * version, had its content removed or isn't approved for everyone. A version in the trash is
     * {@code asset/not-found}: restore it first.
     *
     * @param assetId the version to make current
     * @return the asset, now the current version
     */
    public Asset rollback(String assetId) { return rollback(assetId, null); }

    /**
     * @param assetId the version to make current
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the asset, now the current version
     */
    public Asset rollback(String assetId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.rollback");
      return c.decode(c.json("POST", "/assets/" + id(assetId) + "/rollback", null, null), Asset.class);
    }

    /** @param assetId any version of the asset @return the first page of its versions, newest first */
    public AssetPage listVersions(String assetId) { return listVersions(assetId, null, null); }

    /**
     * Lists one page of the versions of an asset uploaded with {@code overwrite}, newest first: the
     * version holding the external ID, then each earlier one it replaced. Any version's ID lists
     * them all; an asset never replaced lists only itself.
     *
     * @param assetId any version of the asset
     * @param params the page, or null
     * @return one page of versions
     */
    public AssetPage listVersions(String assetId, @Nullable AssetListVersionsParams params) { return listVersions(assetId, params, null); }

    /**
     * @param assetId any version of the asset
     * @param params the page, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of versions
     */
    public AssetPage listVersions(String assetId, @Nullable AssetListVersionsParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.listVersions");
      return c.decode(c.json("GET", "/assets/" + id(assetId) + "/versions", encode(params), null), AssetPage.class);
    }

    /** @param assetId any version of the asset @param params page size, or null @return a lazy iterable over every version, newest first */
    public AutoPager<Asset> iterateVersions(String assetId, @Nullable AssetListVersionsParams params) { return iterateVersions(assetId, params, null); }

    /**
     * @param assetId any version of the asset
     * @param params page size, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every version, newest first
     */
    public AutoPager<Asset> iterateVersions(String assetId, @Nullable AssetListVersionsParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.iterateVersions");
      String path = "/assets/" + id(assetId) + "/versions";
      JsonObject query = encode(params);
      return pages(query, cursor -> c.page(path, query, cursor, AssetPage.class));
    }

    /** @param assetId the asset @param params the target folder, by its ID or its path, or cleared for the root @return the moved asset */
    public Asset move(String assetId, AssetMoveParams params) { return move(assetId, params, null); }

    /**
     * @param assetId the asset
     * @param params the target folder, by its ID or its path, or cleared for the root
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the moved asset
     */
    public Asset move(String assetId, AssetMoveParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.move");
      JsonObject body = encode(required(params));
      // A folder path is sent instead of the folder ID.
      if (body.get("folder") instanceof JsonObject) body.remove("folderId");
      return c.decode(c.json("POST", "/assets/" + id(assetId) + "/move", null, body), Asset.class);
    }

    /** @param assetId the asset to find others like @return up to 10 assets like it, by what the content shows or says */
    public SimilarAssets findSimilar(String assetId) { return findSimilar(assetId, null, null); }

    /** @param assetId the asset to find others like @param params the mode and how many, or null @return the closest assets, closest first */
    public SimilarAssets findSimilar(String assetId, @Nullable AssetFindSimilarParams params) { return findSimilar(assetId, params, null); }

    /**
     * Finds assets like the given one: by what the content shows or says ({@code similar}), or
     * images that are the same picture, resized, recompressed or lightly edited ({@code duplicates}).
     *
     * @param assetId the asset to find others like
     * @param params the mode and how many, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return the closest assets, closest first, and whether the asset could be compared
     */
    public SimilarAssets findSimilar(String assetId, @Nullable AssetFindSimilarParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.findSimilar");
      return c.decode(c.json("GET", "/assets/" + id(assetId) + "/similar", encode(params), null), SimilarAssets.class);
    }

    /** @param assetId the parent asset @return the first page of its child assets */
    public AssetPage listChildren(String assetId) { return listChildren(assetId, null, null); }

    /** @param assetId the parent asset @param params the page, or null @return one page of child assets, such as images extracted from documents */
    public AssetPage listChildren(String assetId, @Nullable AssetListChildrenParams params) { return listChildren(assetId, params, null); }

    /**
     * @param assetId the parent asset
     * @param params the page, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of child assets
     */
    public AssetPage listChildren(String assetId, @Nullable AssetListChildrenParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.listChildren");
      return c.decode(c.json("GET", "/assets/" + id(assetId) + "/children", encode(params), null), AssetPage.class);
    }

    /** @param assetId the parent asset @param params page size and sort, or null @return a lazy iterable over every child */
    public AutoPager<Asset> iterateChildren(String assetId, @Nullable AssetListChildrenParams params) { return iterateChildren(assetId, params, null); }

    /**
     * @param assetId the parent asset
     * @param params page size and sort, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every child
     */
    public AutoPager<Asset> iterateChildren(String assetId, @Nullable AssetListChildrenParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.iterateChildren");
      String path = "/assets/" + id(assetId) + "/children";
      JsonObject query = encode(params);
      return pages(query, cursor -> c.page(path, query, cursor, AssetPage.class));
    }

    /**
     * Lists one page of an audio or video asset's findings timeline, in time order.
     * {@code classification.moderation.timeline.segmentCount} says how many segments there are.
     *
     * @param assetId the asset
     * @param params the page, or null
     * @return one page of timeline segments
     */
    public AssetTimelinePage listTimeline(String assetId, @Nullable AssetListTimelineParams params) { return listTimeline(assetId, params, null); }

    /**
     * @param assetId the asset
     * @param params the page, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of timeline segments
     */
    public AssetTimelinePage listTimeline(String assetId, @Nullable AssetListTimelineParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.listTimeline");
      return c.decode(c.json("GET", "/assets/" + id(assetId) + "/timeline", encode(params), null), AssetTimelinePage.class);
    }

    /**
     * Iterates over every segment of an audio or video asset's findings timeline, in time order.
     *
     * @param assetId the asset
     * @param params page size, or null
     * @return a lazy iterable over every segment
     */
    public AutoPager<MediaClassificationSegment> iterateTimeline(String assetId, @Nullable AssetListTimelineParams params) {
      return iterateTimeline(assetId, params, null);
    }

    /**
     * @param assetId the asset
     * @param params page size, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every segment
     */
    public AutoPager<MediaClassificationSegment> iterateTimeline(String assetId, @Nullable AssetListTimelineParams params,
        @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "assets.iterateTimeline");
      String path = "/assets/" + id(assetId) + "/timeline";
      JsonObject query = encode(params);
      return pages(query, cursor -> c.page(path, query, cursor, AssetTimelinePage.class));
    }

    /**
     * Sends a later part of a multipart upload. Whether the final part waits for the decision was
     * chosen when the upload started; {@link AssetUploadPartParams.Builder#setWait(Boolean)} overrides it.
     *
     * @param assetId the uploading asset
     * @param params the part
     * @return the asset; its {@code classification.status} is {@code uploading} until the final part
     */
    public Asset uploadPart(String assetId, AssetUploadPartParams params) { return uploadPart(assetId, params, null); }

    /**
     * @param assetId the uploading asset
     * @param params the part
     * @param requestOptions idempotency key, deadlines, retries and headers for this call
     * @return the asset
     */
    public Asset uploadPart(String assetId, AssetUploadPartParams params, @Nullable RequestOptions requestOptions) {
      return with(requestOptions, "assets.uploadPart").sendPart(assetId, params, key(requestOptions));
    }
  }

  /** Text moderation. Reached through {@link CalmLensServerClient#text()}. */
  public final class TextService {
    private TextService() {}

    /**
     * Moderates text and waits for the decision.
     *
     * @param text the text
     * @return the classified text asset
     */
    public Asset classify(String text) { return classify(TextClassifyParams.builder().setText(text).build(), null); }

    /** @param params the text, name and metadata @return the classified text asset */
    public Asset classify(TextClassifyParams params) { return classify(params, null); }

    /**
     * @param params the text, name and metadata
     * @param requestOptions idempotency key, deadlines, retries and headers for this call
     * @return the classified text asset
     */
    public Asset classify(TextClassifyParams params, @Nullable RequestOptions requestOptions) {
      if (params == null) throw argument("Params are required");
      JsonObject o = encode(params);
      JsonElement given = o.remove("text");
      if (given == null || !given.isJsonPrimitive() || !given.getAsJsonPrimitive().isString()) throw argument("Text to classify must be a string");
      String text = given.getAsString();
      // Like every SDK, a text without a name is named after its external ID, else "text".
      if (!o.has("name")) o.addProperty("name", str(o, "externalId", "").isEmpty() ? "text" : str(o, "externalId", ""));
      o.add("content", Json.GSON.toJsonTree(Content.text(text)));
      AssetCreateParams upload = Json.GSON.fromJson(o, AssetCreateParams.class);
      // assets.classify's upload, reported as this call's text.classify.
      return with(requestOptions, "text.classify").submit(upload, true, key(requestOptions));
    }
  }

  /** Folders. Reached through {@link CalmLensServerClient#folders()}. */
  public final class FolderService {
    private FolderService() {}

    /** @return the first page of folders at the project root */
    public FolderPage list() { return list(null, null); }

    /**
     * Lists one page of child folders (the project root without {@code parentId}), or searches
     * folder names. Pass the page's {@code nextCursor} as {@code cursor} for the next page.
     *
     * @param params parent, cursor, page size, sort and search, or null
     * @return one folder page
     */
    public FolderPage list(@Nullable FolderListParams params) { return list(params, null); }

    /**
     * @param params parent, cursor, page size, sort and search, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one folder page
     */
    public FolderPage list(@Nullable FolderListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "folders.list");
      return c.decode(c.json("GET", project("folders"), encode(params), null), FolderPage.class);
    }

    /**
     * Iterates over every child folder of {@code parentId} (or the project root), fetching pages as
     * needed.
     *
     * @param params parent, page size, sort and search, or null
     * @return a lazy iterable over every folder
     */
    public AutoPager<Folder> iterate(@Nullable FolderListParams params) { return iterate(params, null); }

    /**
     * @param params parent, page size, sort and search, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every folder
     */
    public AutoPager<Folder> iterate(@Nullable FolderListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "folders.iterate");
      JsonObject o = encode(params);
      return pages(o, cursor -> c.page(project("folders"), o, cursor, FolderPage.class));
    }

    /** @param folderId the folder @return the folder */
    public Folder retrieve(String folderId) { return retrieve(folderId, null); }

    /**
     * @param folderId the folder
     * @param requestOptions deadlines, retries and headers for this call
     * @return the folder
     */
    public Folder retrieve(String folderId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "folders.retrieve");
      return c.decode(c.json("GET", "/folders/" + id(folderId), null, null), Folder.class);
    }

    /** @param params name and parent @return the new folder */
    public Folder create(FolderCreateParams params) { return create(params, null); }

    /**
     * @param params name and parent
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the new folder
     */
    public Folder create(FolderCreateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "folders.create");
      return c.decode(c.json("POST", project("folders"), null, encode(required(params))), Folder.class);
    }

    /** @param folderId the folder @param params the fields to change @return the folder */
    public Folder update(String folderId, FolderUpdateParams params) { return update(folderId, params, null); }

    /**
     * @param folderId the folder
     * @param params the fields to change
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the folder
     */
    public Folder update(String folderId, FolderUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "folders.update");
      return c.decode(c.json("PATCH", "/folders/" + id(folderId), null, encode(required(params))), Folder.class);
    }

    /** @param folderId the folder @param params the new parent, or cleared for the root @return the folder */
    public Folder move(String folderId, FolderMoveParams params) { return move(folderId, params, null); }

    /**
     * @param folderId the folder
     * @param params the new parent, or cleared for the root
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the folder
     */
    public Folder move(String folderId, FolderMoveParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "folders.move");
      return c.decode(c.json("POST", "/folders/" + id(folderId) + "/move", null, encode(required(params))), Folder.class);
    }

    /** Deletes an empty folder. @param folderId the folder */
    public void delete(String folderId) { delete(folderId, null); }

    /**
     * Deletes an empty folder.
     *
     * @param folderId the folder
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void delete(String folderId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "folders.delete");
      success(c.json("DELETE", "/folders/" + id(folderId), null, null));
    }
  }

  /**
   * Authors: the project's record of each {@code authorId} its uploads name, with when CalmLens
   * first and last saw them, their strikes (uploads whose current decision blocks or purges them)
   * and a status. Refuse new content from {@code suspended} and {@code banned} authors in your app;
   * a {@code watched} author's uploads are held for review. An author ID is any text, sent as one
   * encoded path segment. Reached through {@link CalmLensServerClient#authors()}.
   */
  public final class AuthorService {
    private AuthorService() {}

    private String path(String authorId) { return project("authors/" + id(authorId)); }

    /** @return the first page of the project's authors, most recently seen first */
    public AuthorPage list() { return list(null, null); }

    /** @param params cursor, page size, status, sort and the externalId and email filters, or null @return one page of the project's authors, most recently seen first unless {@code sort} says otherwise */
    public AuthorPage list(@Nullable AuthorListParams params) { return list(params, null); }

    /**
     * @param params cursor, page size, status and sort, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of authors
     */
    public AuthorPage list(@Nullable AuthorListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "authors.list");
      return c.decode(c.json("GET", project("authors"), encode(params), null), AuthorPage.class);
    }

    /** @return a lazy iterable over every matching author of the project */
    public AutoPager<Author> iterate() { return iterate(null, null); }

    /**
     * Iterates over every matching author, page by page, from the supplied cursor.
     *
     * @param params cursor, page size, status, sort and filters, or null
     * @return a lazy iterable
     */
    public AutoPager<Author> iterate(@Nullable AuthorListParams params) { return iterate(params, null); }

    /**
     * @param params cursor, page size, status, sort and filters, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable
     */
    public AutoPager<Author> iterate(@Nullable AuthorListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "authors.iterate");
      JsonObject o = encode(params);
      return pages(o, cursor -> c.page(project("authors"), o, cursor, AuthorPage.class));
    }

    /** @param authorId the {@code authorId} your uploads name @return the author */
    public Author retrieve(String authorId) { return retrieve(authorId, null); }

    /**
     * @param authorId the {@code authorId} your uploads name
     * @param requestOptions deadlines, retries and headers for this call
     * @return the author
     */
    public Author retrieve(String authorId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "authors.retrieve");
      return c.decode(c.json("GET", path(authorId), null, null), Author.class);
    }

    /**
     * Lists the bot and spam signals CalmLens recorded on the author, newest first: posting faster
     * than a person could, or the same content again and again, with what each did. Signals never
     * change an upload's decision.
     *
     * @param authorId the {@code authorId} your uploads name
     * @return the author's signals
     */
    public AuthorSignalList listSignals(String authorId) { return listSignals(authorId, null, null); }

    /**
     * Lists the bot and spam signals CalmLens recorded on the author, newest first.
     *
     * @param authorId the {@code authorId} your uploads name
     * @param params optional page size, or null
     * @return the author's signals
     */
    public AuthorSignalList listSignals(String authorId, @Nullable AuthorListSignalsParams params) { return listSignals(authorId, params, null); }

    /**
     * Lists the bot and spam signals CalmLens recorded on the author, newest first.
     *
     * @param authorId the {@code authorId} your uploads name
     * @param requestOptions deadlines, retries and headers for this call
     * @return the author's signals
     */
    public AuthorSignalList listSignals(String authorId, @Nullable RequestOptions requestOptions) { return listSignals(authorId, null, requestOptions); }

    /**
     * Lists the bot and spam signals CalmLens recorded on the author, newest first.
     *
     * @param authorId the {@code authorId} your uploads name
     * @param params optional page size, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return the author's signals
     */
    public AuthorSignalList listSignals(String authorId, @Nullable AuthorListSignalsParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "authors.listSignals");
      return c.decode(c.json("GET", path(authorId) + "/signals", encode(params), null), AuthorSignalList.class);
    }

    /**
     * Watches, suspends, bans or reinstates an author. Their later uploads follow the new status;
     * uploads already decided don't change.
     *
     * @param authorId the {@code authorId} your uploads name
     * @param params the new status, when it ends, a reason and the revision you read
     * @return the author
     */
    public Author update(String authorId, AuthorUpdateParams params) { return update(authorId, params, null); }

    /**
     * @param authorId the {@code authorId} your uploads name
     * @param params the new status, when it ends, a reason and the revision you read
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the author
     */
    public Author update(String authorId, AuthorUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "authors.update");
      return c.decode(c.json("PATCH", path(authorId), null, encode(required(params))), Author.class);
    }

    /** Deletes the author's record and strikes; their assets stay. A reader of hosted Comments is erased: their profile, picture and likes go, and their comments read as deleted. @param authorId the {@code authorId} your uploads name */
    public void delete(String authorId) { delete(authorId, null); }

    /**
     * Deletes the author's record and strikes; their assets stay. A later upload naming the author
     * starts a new record. A reader of hosted Comments is erased: their profile, picture and likes
     * go, and their comments become deleted placeholders, so replies keep their place.
     *
     * @param authorId the {@code authorId} your uploads name
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void delete(String authorId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "authors.delete");
      success(c.json("DELETE", path(authorId), null, null));
    }

    /**
     * Everything CalmLens holds about the author: their record and profile, and a reader's
     * comments and likes, such as for a data access request.
     *
     * @param authorId the author
     * @return the author with their comments and likes
     */
    public AuthorExport export(String authorId) { return export(authorId, null); }

    /**
     * Everything CalmLens holds about the author: their record and profile, and a reader's
     * comments and likes, such as for a data access request.
     *
     * @param authorId the author
     * @param requestOptions deadlines, retries and headers for this call
     * @return the author with their comments and likes
     */
    public AuthorExport export(String authorId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "authors.export");
      return c.decode(c.json("GET", path(authorId) + "/export", null, null), AuthorExport.class);
    }

    /**
     * Removes a reader's profile picture, so readers see their initial. A picture from your
     * author token comes back only when the token brings a new {@code avatarUrl}.
     *
     * @param authorId the reader's author ID
     * @return the author, without their picture
     */
    public Author deleteAvatar(String authorId) { return deleteAvatar(authorId, null); }

    /**
     * Removes a reader's profile picture, so readers see their initial. A picture from your
     * author token comes back only when the token brings a new {@code avatarUrl}.
     *
     * @param authorId the reader's author ID
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the author, without their picture
     */
    public Author deleteAvatar(String authorId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "authors.deleteAvatar");
      return c.decode(c.json("DELETE", path(authorId) + "/avatar", null, null), Author.class);
    }

    /**
     * Turns a reader's reply emails on or off, such as from your project's own notification settings.
     * Turn them on only with the reader's consent. Only readers of hosted Comments have a profile;
     * another author is {@code author/not-found}.
     *
     * @param authorId the reader's author ID
     * @param params the reader's reply-email setting
     * @return the author, with their updated profile
     */
    public Author updateProfile(String authorId, AuthorProfileUpdateParams params) { return updateProfile(authorId, params, null); }

    /**
     * Turns a reader's reply emails on or off. Only readers of hosted Comments have a profile;
     * another author is {@code author/not-found}.
     *
     * @param authorId the reader's author ID
     * @param params the reader's reply-email setting
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the author, with their updated profile
     */
    public Author updateProfile(String authorId, AuthorProfileUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "authors.updateProfile");
      return c.decode(c.json("PATCH", path(authorId) + "/profile", null, encode(required(params))), Author.class);
    }

    /**
     * Signs a reader of hosted Comments out everywhere, such as when they sign out of your project or
     * their account is suspended: every comments session they hold ends at once, and they can sign
     * in again. An author who isn't a reader has no sessions, so nothing changes.
     *
     * @param authorId the reader's author ID
     */
    public void endSessions(String authorId) { endSessions(authorId, null); }

    /**
     * Signs a reader of hosted Comments out everywhere, such as when they sign out of your project or
     * their account is suspended: every comments session they hold ends at once, and they can sign
     * in again. An author who isn't a reader has no sessions, so nothing changes.
     *
     * @param authorId the reader's author ID
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void endSessions(String authorId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "authors.endSessions");
      success(c.json("DELETE", path(authorId) + "/sessions", null, null));
    }
  }

  /**
   * The project's settings, with defaults filled in. {@link #replaceSettings} replaces them: settings left
   * out return to their defaults. Send the {@code revision} you read to refuse a change made since.
   * Reached through {@link CalmLensServerClient#projects()}.
   */
  public final class ProjectService {
    private ProjectService() {}

    /** @return the project's settings and their revision */
    public ProjectSettingsResource retrieveSettings() { return retrieveSettings(null); }

    /**
     * @param requestOptions deadlines, retries and headers for this call
     * @return the project's settings and their revision
     */
    public ProjectSettingsResource retrieveSettings(@Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "projects.retrieveSettings");
      return c.decode(c.json("GET", project("settings"), null, null), ProjectSettingsResource.class);
    }

    /** @return the project's usage totals and daily counts for the current billing period */
    public ProjectUsage retrieveUsage() { return retrieveUsage((RetrieveProjectUsageOptions) null, null); }

    /**
     * @param requestOptions deadlines, retries and headers for this call
     * @return the project's usage totals and daily counts for the current billing period
     */
    public ProjectUsage retrieveUsage(@Nullable RequestOptions requestOptions) { return retrieveUsage((RetrieveProjectUsageOptions) null, requestOptions); }

    /**
     * @param options period filter ({@code month} or {@code year}), or null
     * @return the project's usage totals and daily counts for the requested period
     */
    public ProjectUsage retrieveUsage(@Nullable RetrieveProjectUsageOptions options) { return retrieveUsage(options, null); }

    /**
     * @param options period filter ({@code month} or {@code year}), or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return the project's usage totals and daily counts for the requested period
     */
    public ProjectUsage retrieveUsage(@Nullable RetrieveProjectUsageOptions options, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "projects.retrieveUsage");
      return c.decode(c.json("GET", project("usage"), encode(options), null), ProjectUsage.class);
    }

    /** @param params the complete settings and, optionally, the revision you read @return the saved settings */
    public ProjectSettingsResource replaceSettings(ProjectSettingsReplaceParams params) { return replaceSettings(params, null); }

    /**
     * @param params the complete settings and, optionally, the revision you read
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the saved settings
     */
    public ProjectSettingsResource replaceSettings(ProjectSettingsReplaceParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "projects.replaceSettings");
      return c.decode(c.json("PUT", project("settings"), null, encode(required(params))), ProjectSettingsResource.class);
    }

    /**
     * Changes some of the project's settings: {@code settings} is a JSON Merge Patch, so only the
     * settings you set change, nested objects merge option by option, lists replace the current one
     * whole, and a cleared setting returns to its default.
     *
     * @param params the changes and, optionally, the revision you read
     * @return the saved settings
     */
    public ProjectSettingsResource updateSettings(ProjectSettingsUpdateParams params) { return updateSettings(params, null); }

    /**
     * @param params the changes and, optionally, the revision you read
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the saved settings
     */
    public ProjectSettingsResource updateSettings(ProjectSettingsUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "projects.updateSettings");
      return c.decode(c.json("PATCH", project("settings"), null, encode(required(params))), ProjectSettingsResource.class);
    }
  }

  /**
   * Discussion imports for this project. Reached through {@link CalmLensServerClient#discussions()}.
   */
  public final class DiscussionService {
    private DiscussionService() {}

    /** @param params up to 1,000 posts, parents before their replies @return how many were imported, updated and skipped, and which failed */
    public DiscussionImportResult importPosts(DiscussionImportParams params) { return importPosts(params, null); }

    /**
     * @param params up to 1,000 posts, parents before their replies
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return how many were imported, updated and skipped, and which failed
     */
    public DiscussionImportResult importPosts(DiscussionImportParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "discussions.import");
      return c.decode(c.json("POST", project("discussion-imports"), null, encode(required(params))), DiscussionImportResult.class);
    }
  }

  /**
   * Custom domains: hostnames of your own that serve the project's assets. Add a domain's {@link
   * CustomDomain#getVerificationRecord() ownership record} and {@link CustomDomain#getDnsRecord() DNS record} at your DNS
   * provider; it becomes {@link CustomDomainStatus#ACTIVE active} once both are found and its certificate is issued. Reached through {@link CalmLensServerClient#domains()}.
   */
  public final class CustomDomainService {
    private CustomDomainService() {}

    /** @return the first page of the project's custom domains, newest first */
    public CustomDomainPage list() { return list(null, null); }

    /** @param params cursor, page size, or null @return one page of the project's custom domains, newest first */
    public CustomDomainPage list(@Nullable CustomDomainListParams params) { return list(params, null); }

    /**
     * @param params cursor, page size, or null
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return one page of the project's custom domains, newest first
     */
    public CustomDomainPage list(@Nullable CustomDomainListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "domains.list");
      return c.decode(c.json("GET", project("domains"), encode(params), null), CustomDomainPage.class);
    }

    /** @param params page size, or null @return a lazy iterable over every custom domain of the project */
    public AutoPager<CustomDomain> iterate(@Nullable CustomDomainListParams params) { return iterate(params, null); }

    /**
     * @param params page size, or null
     * @param requestOptions deadlines, retries, headers and an idempotency key for each page's request
     * @return a lazy iterable over every custom domain of the project
     */
    public AutoPager<CustomDomain> iterate(@Nullable CustomDomainListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "domains.iterate");
      JsonObject o = encode(params);
      String path = project("domains");
      return pages(o, cursor -> c.page(path, o, cursor, CustomDomainPage.class));
    }

    /** @param domainId the custom domain @return the domain, with its current status */
    public CustomDomain retrieve(String domainId) { return retrieve(domainId, null); }

    /**
     * @param domainId the custom domain
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the domain, with its current status
     */
    public CustomDomain retrieve(String domainId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "domains.retrieve");
      return c.decode(c.json("GET", "/domains/" + id(domainId), null, null), CustomDomain.class);
    }

    /** @param params the hostname, and whether it serves Cloudinary-style paths @return the new domain, waiting for its DNS record */
    public CustomDomain create(CustomDomainCreateParams params) { return create(params, null); }

    /**
     * Adds a domain of your own to serve the project's assets from. Add the returned {@link
     * CustomDomain#getVerificationRecord() ownership record} and {@link CustomDomain#getDnsRecord() DNS record} at your DNS
     * provider; the domain becomes {@link CustomDomainStatus#ACTIVE active} once both are found and its certificate is
     * issued.
     *
     * @param params the hostname, and whether it serves Cloudinary-style paths
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the new domain, waiting for its DNS record
     */
    public CustomDomain create(CustomDomainCreateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "domains.create");
      return c.decode(c.json("POST", project("domains"), null, encode(required(params))), CustomDomain.class);
    }

    /** @param domainId the custom domain @param params the Cloudinary-style paths setting to change @return the domain */
    public CustomDomain update(String domainId, CustomDomainUpdateParams params) { return update(domainId, params, null); }

    /**
     * Changes whether a custom domain serves Cloudinary-style paths.
     *
     * @param domainId the custom domain
     * @param params the Cloudinary-style paths setting to change
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the domain
     */
    public CustomDomain update(String domainId, CustomDomainUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "domains.update");
      return c.decode(c.json("PATCH", "/domains/" + id(domainId), null, encode(required(params))), CustomDomain.class);
    }

    /** Stops serving assets from a custom domain and removes its certificate. The assets stay. @param domainId the custom domain */
    public void delete(String domainId) { delete(domainId, null); }

    /**
     * Stops serving assets from a custom domain and removes its certificate. Links on the domain stop working; the assets stay.
     *
     * @param domainId the custom domain
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void delete(String domainId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "domains.delete");
      success(c.json("DELETE", "/domains/" + id(domainId), null, null));
    }
  }

  /**
   * Shared pages: pages that show files to people without an account, collect files from them, or both. A page shows only
   * content that passed moderation. Reached through {@link CalmLensServerClient#sharedPages()}.
   */
  public final class SharedPageService {
    private SharedPageService() {}

    /** @return the first page of the project's shared pages, newest first */
    public SharedPagePage list() { return list(null, null); }

    /** @param params cursor, page size and folder, or null @return one page of the project's shared pages, newest first */
    public SharedPagePage list(@Nullable SharedPageListParams params) { return list(params, null); }

    /**
     * @param params cursor, page size and folder, or null
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return one page of the project's shared pages, newest first
     */
    public SharedPagePage list(@Nullable SharedPageListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "sharedPages.list");
      return c.decode(c.json("GET", project("shared-pages"), encode(params), null), SharedPagePage.class);
    }

    /** @param params page size and folder, or null @return a lazy iterable over every shared page of the project */
    public AutoPager<SharedPage> iterate(@Nullable SharedPageListParams params) { return iterate(params, null); }

    /**
     * @param params page size and folder, or null
     * @param requestOptions deadlines, retries, headers and an idempotency key for each page's request
     * @return a lazy iterable over every shared page of the project
     */
    public AutoPager<SharedPage> iterate(@Nullable SharedPageListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "sharedPages.iterate");
      JsonObject o = encode(params);
      String path = project("shared-pages");
      return pages(o, cursor -> c.page(path, o, cursor, SharedPagePage.class));
    }

    /** @param sharedPageId the shared page @return the page, with its current status */
    public SharedPage retrieve(String sharedPageId) { return retrieve(sharedPageId, null); }

    /**
     * @param sharedPageId the shared page
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the page, with its current status
     */
    public SharedPage retrieve(String sharedPageId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "sharedPages.retrieve");
      return c.decode(c.json("GET", "/shared-pages/" + id(sharedPageId), null, null), SharedPage.class);
    }

    /** @param params what the page shows or collects, and who can open it @return the new page, whose URL you send to people */
    public SharedPage create(SharedPageCreateParams params) { return create(params, null); }

    /**
     * Creates a page that shows files, collects them or both, for seven days unless the params say otherwise. A project has at
     * most 1,000 shared pages ({@code shared-page/limit-reached}).
     *
     * @param params what the page shows or collects, and who can open it
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the new page, whose URL you send to people
     */
    public SharedPage create(SharedPageCreateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "sharedPages.create");
      return c.decode(c.json("POST", project("shared-pages"), null, encode(required(params))), SharedPage.class);
    }

    /** @param sharedPageId the shared page @param params the settings to change @return the page */
    public SharedPage update(String sharedPageId, SharedPageUpdateParams params) { return update(sharedPageId, params, null); }

    /**
     * Changes only what the params hold. The page's URL stays the same unless its slug changes.
     *
     * @param sharedPageId the shared page
     * @param params the settings to change
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the page
     */
    public SharedPage update(String sharedPageId, SharedPageUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "sharedPages.update");
      return c.decode(c.json("PATCH", "/shared-pages/" + id(sharedPageId), null, encode(required(params))), SharedPage.class);
    }

    /** Takes a page down: it and its files no longer open. The assets stay. @param sharedPageId the shared page */
    public void delete(String sharedPageId) { delete(sharedPageId, null); }

    /**
     * Takes a page down: it and its files no longer open. The assets stay.
     *
     * @param sharedPageId the shared page
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void delete(String sharedPageId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "sharedPages.delete");
      success(c.json("DELETE", "/shared-pages/" + id(sharedPageId), null, null));
    }
  }

  /**
   * A project's discussion threads: one per page that shows posts, found by its {@code key}. Reached through {@link CalmLensServerClient#threads()}.
   */
  public final class ThreadService {
    private ThreadService() {}

    private JsonObject threadsQuery(@Nullable DiscussionThreadListParams params) {
      JsonObject query = encode(params);
      if (query.has("keys")) {
        List<String> keys = new ArrayList<>();
        query.remove("keys").getAsJsonArray().forEach(entry -> keys.add(entry.getAsString()));
        if (!keys.isEmpty()) query.addProperty("keys", String.join(",", keys));
      }
      return query;
    }

    /** @return the first page of the project's threads, newest first */
    public DiscussionThreadPage list() { return list(null, null); }

    /** @param params cursor, page size, namespace, status, visibility, member, key and keys, or null @return one page of the project's threads, newest first */
    public DiscussionThreadPage list(@Nullable DiscussionThreadListParams params) { return list(params, null); }

    /**
     * @param params cursor, page size, namespace, status, visibility, member, key and keys, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of the project's threads, newest first
     */
    public DiscussionThreadPage list(@Nullable DiscussionThreadListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "threads.list");
      return c.decode(c.json("GET", project("threads"), threadsQuery(params), null), DiscussionThreadPage.class);
    }

    /** @param params page size, namespace, status, visibility, member, key and keys, or null @return a lazy iterable over every thread of the project */
    public AutoPager<DiscussionThread> iterate(@Nullable DiscussionThreadListParams params) { return iterate(params, null); }

    /**
     * @param params page size, namespace, status, visibility, member, key and keys, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every thread of the project
     */
    public AutoPager<DiscussionThread> iterate(@Nullable DiscussionThreadListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "threads.iterate");
      JsonObject o = threadsQuery(params);
      String path = project("threads");
      return pages(o, cursor -> c.page(path, o, cursor, DiscussionThreadPage.class));
    }

    /** @param params the thread's key, and for a private thread its visibility and members @return the new thread */
    public DiscussionThread create(DiscussionThreadCreateParams params) { return create(params, null); }

    /**
     * Creates a thread before anyone posts in it. A public thread doesn't need this: its first post creates it. A private
     * thread can only be created here, with the authors who can read and post in it as {@code members}; to everyone else it
     * doesn't exist. Refused with {@code thread/already-exists}, whose details have the {@code threadId}, when the namespace
     * already has a thread with the key.
     *
     * @param params the thread's key, and for a private thread its visibility and members
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the new thread
     */
    public DiscussionThread create(DiscussionThreadCreateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "threads.create");
      return c.decode(c.json("POST", project("threads"), null, encode(required(params))), DiscussionThread.class);
    }

    /** @param threadId the thread @return the thread */
    public DiscussionThread retrieve(String threadId) { return retrieve(threadId, null); }

    /**
     * @param threadId the thread
     * @param requestOptions deadlines, retries and headers for this call
     * @return the thread
     */
    public DiscussionThread retrieve(String threadId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "threads.retrieve");
      return c.decode(c.json("GET", "/threads/" + id(threadId), null, null), DiscussionThread.class);
    }

    /** @param threadId the thread @param params the status, pre-moderation, title, URL and, for a private thread, members to change @return the thread */
    public DiscussionThread update(String threadId, DiscussionThreadUpdateParams params) { return update(threadId, params, null); }

    /**
     * @param threadId the thread
     * @param params the status, pre-moderation, title, URL and, for a private thread, members to change
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the thread
     */
    public DiscussionThread update(String threadId, DiscussionThreadUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "threads.update");
      return c.decode(c.json("PATCH", "/threads/" + id(threadId), null, encode(required(params))), DiscussionThread.class);
    }

    /** Deletes a thread for good, with its posts, their likes and their uploads. @param threadId the thread */
    public void delete(String threadId) { delete(threadId, null); }

    /**
     * Deletes a thread for good, with its posts, their likes and their uploads. Nobody can read it
     * or post in it once this returns; what it held is deleted in the background soon after.
     *
     * @param threadId the thread
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void delete(String threadId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "threads.delete");
      success(c.json("DELETE", "/threads/" + id(threadId), null, null));
    }
  }

  /**
   * A project's discussion posts, in any status, for moderators. Reached through {@link CalmLensServerClient#posts()}.
   */
  public final class PostService {
    private PostService() {}

    /** @return the first page of the project's posts, newest first */
    public DiscussionPostPage list() { return list(null, null); }

    /** @param params cursor, page size, thread, author and status, or null @return one page of the project's posts, newest first */
    public DiscussionPostPage list(@Nullable DiscussionPostListParams params) { return list(params, null); }

    /**
     * @param params cursor, page size, thread, author and status, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of the project's posts, newest first
     */
    public DiscussionPostPage list(@Nullable DiscussionPostListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "posts.list");
      return c.decode(c.json("GET", project("posts"), encode(params), null), DiscussionPostPage.class);
    }

    /** @param params page size, thread, author and status, or null @return a lazy iterable over every post of the project */
    public AutoPager<DiscussionPost> iterate(@Nullable DiscussionPostListParams params) { return iterate(params, null); }

    /**
     * @param params page size, thread, author and status, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every post of the project
     */
    public AutoPager<DiscussionPost> iterate(@Nullable DiscussionPostListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "posts.iterate");
      JsonObject o = encode(params);
      String path = project("posts");
      return pages(o, cursor -> c.page(path, o, cursor, DiscussionPostPage.class));
    }

    /** @param postId the post @return the post */
    public DiscussionPost retrieve(String postId) { return retrieve(postId, null); }

    /**
     * @param postId the post
     * @param requestOptions deadlines, retries and headers for this call
     * @return the post
     */
    public DiscussionPost retrieve(String postId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "posts.retrieve");
      return c.decode(c.json("GET", "/posts/" + id(postId), null, null), DiscussionPost.class);
    }

    /** @param postId the post @param params whether it is featured @return the post */
    public DiscussionPost update(String postId, DiscussionPostUpdateParams params) { return update(postId, params, null); }

    /**
     * @param postId the post
     * @param params whether it is featured
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the post
     */
    public DiscussionPost update(String postId, DiscussionPostUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "posts.update");
      return c.decode(c.json("PATCH", "/posts/" + id(postId), null, encode(required(params))), DiscussionPost.class);
    }

    /** Takes a post down, limits it or brings it back, by recording a reviewer's decision on its asset as {@link AssetService#decide(String, AssetDecideParams)} does. @param postId the post @param params the decision and why @return the post, whose status follows the decision */
    public DiscussionPost decide(String postId, DiscussionPostDecideParams params) { return decide(postId, params, null); }

    /**
     * Takes a post down, limits it or brings it back, by recording a reviewer's decision on its asset
     * as {@link AssetService#decide(String, AssetDecideParams)} does.
     *
     * @param postId the post
     * @param params the decision and why
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the post, whose status follows the decision
     */
    public DiscussionPost decide(String postId, DiscussionPostDecideParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "posts.decide");
      return c.decode(c.json("POST", "/posts/" + id(postId) + "/decisions", null, encode(required(params))), DiscussionPost.class);
    }
  }

  /**
   * Client tokens grant a browser or app scoped access to this project (reading folders and assets,
   * uploading through an uploader, and signing in to CalmLens Discussions) without sharing an API
   * key. Reached through {@link CalmLensServerClient#clientTokens()}.
   */
  public final class ClientTokenService {
    private ClientTokenService() {}

    /**
     * Signs a {@code clct_…} client token for this project with this client's API key. Makes no
     * request.
     *
     * @param params the capabilities ({@code read}, {@code upload}, {@code author}) and optional
     *     lifetime ({@code expiresIn}, 1 to 3600 seconds, default 600)
     * @return the token and when it expires
     */
    public SignedClientToken sign(ClientTokenSignParams params) {
      return signClientToken(apiKey, projectId, params, currentTimeMillis.getAsLong(), UUID.randomUUID().toString());
    }
  }

  /**
   * Hash lists: PDQ perceptual hashes that image uploads are compared with. A {@code flag} list
   * reports matches in {@code classification.moderation.raw.hashMatches}; a {@code block} list also
   * blocks close matches. Reached through {@link CalmLensServerClient#hashLists()}.
   */
  public final class HashListService {
    private HashListService() {}

    /** @return the first page of the project's hash lists */
    public HashListPage list() { return list(null, null); }

    /** @param params cursor, page size and sort, or null @return one page of the project's hash lists, newest first unless {@code sort} says otherwise */
    public HashListPage list(@Nullable HashListListParams params) { return list(params, null); }

    /**
     * @param params cursor, page size and sort, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of hash lists
     */
    public HashListPage list(@Nullable HashListListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "hashLists.list");
      return c.decode(c.json("GET", project("hash-lists"), encode(params), null), HashListPage.class);
    }

    /** @param params page size and sort, or null @return a lazy iterable over every hash list */
    public AutoPager<HashList> iterate(@Nullable HashListListParams params) { return iterate(params, null); }

    /**
     * @param params page size and sort, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every hash list
     */
    public AutoPager<HashList> iterate(@Nullable HashListListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "hashLists.iterate");
      JsonObject o = encode(params);
      return pages(o, cursor -> c.page(project("hash-lists"), o, cursor, HashListPage.class));
    }

    /** @param hashListId the hash list @return the hash list */
    public HashList retrieve(String hashListId) { return retrieve(hashListId, null); }

    /**
     * @param hashListId the hash list
     * @param requestOptions deadlines, retries and headers for this call
     * @return the hash list
     */
    public HashList retrieve(String hashListId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "hashLists.retrieve");
      return c.decode(c.json("GET", "/hash-lists/" + id(hashListId), null, null), HashList.class);
    }

    /** @param params name, action and description @return the new hash list */
    public HashList create(HashListCreateParams params) { return create(params, null); }

    /**
     * @param params name, action and description
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the new hash list
     */
    public HashList create(HashListCreateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "hashLists.create");
      return c.decode(c.json("POST", project("hash-lists"), null, encode(required(params))), HashList.class);
    }

    /**
     * Renames a list or changes its action; the new action applies to later uploads.
     *
     * @param hashListId the hash list
     * @param params the fields to change
     * @return the hash list
     */
    public HashList update(String hashListId, HashListUpdateParams params) { return update(hashListId, params, null); }

    /**
     * @param hashListId the hash list
     * @param params the fields to change
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the hash list
     */
    public HashList update(String hashListId, HashListUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "hashLists.update");
      return c.decode(c.json("PATCH", "/hash-lists/" + id(hashListId), null, encode(required(params))), HashList.class);
    }

    /** Deletes the list and every entry in it. @param hashListId the hash list */
    public void delete(String hashListId) { delete(hashListId, null); }

    /**
     * Deletes the list and every entry in it.
     *
     * @param hashListId the hash list
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void delete(String hashListId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "hashLists.delete");
      success(c.json("DELETE", "/hash-lists/" + id(hashListId), null, null));
    }

    /** @param hashListId the hash list @param params cursor, page size and sort, or null @return one page of entries, newest first unless {@code sort} says otherwise */
    public HashListEntryPage listEntries(String hashListId, @Nullable HashListListEntriesParams params) { return listEntries(hashListId, params, null); }

    /**
     * @param hashListId the hash list
     * @param params cursor, page size and sort, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of entries
     */
    public HashListEntryPage listEntries(String hashListId, @Nullable HashListListEntriesParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "hashLists.listEntries");
      return c.decode(c.json("GET", "/hash-lists/" + id(hashListId) + "/entries", encode(params), null), HashListEntryPage.class);
    }

    /** @param hashListId the hash list @param params page size and sort, or null @return a lazy iterable over every entry of the list */
    public AutoPager<HashListEntry> iterateEntries(String hashListId, @Nullable HashListListEntriesParams params) {
      return iterateEntries(hashListId, params, null);
    }

    /**
     * @param hashListId the hash list
     * @param params page size and sort, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every entry of the list
     */
    public AutoPager<HashListEntry> iterateEntries(String hashListId, @Nullable HashListListEntriesParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "hashLists.iterateEntries");
      String path = "/hash-lists/" + id(hashListId) + "/entries";
      JsonObject query = encode(params);
      return pages(query, cursor -> c.page(path, query, cursor, HashListEntryPage.class));
    }

    /**
     * Adds a hash, or an image asset's perceptual hash; a hash the list already holds returns its
     * existing entry.
     *
     * @param hashListId the hash list
     * @param params either a hash or an asset
     * @return the entry
     */
    public HashListEntry addEntry(String hashListId, HashListAddEntryParams params) { return addEntry(hashListId, params, null); }

    /**
     * @param hashListId the hash list
     * @param params either a hash or an asset
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the entry
     */
    public HashListEntry addEntry(String hashListId, HashListAddEntryParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "hashLists.addEntry");
      return c.decode(c.json("POST", "/hash-lists/" + id(hashListId) + "/entries", null, encode(required(params))), HashListEntry.class);
    }

    /**
     * Removes a hash from its list; later uploads no longer match it.
     *
     * @param hashListId the hash list
     * @param entryId the entry
     */
    public void removeEntry(String hashListId, String entryId) { removeEntry(hashListId, entryId, null); }

    /**
     * Removes a hash from its list; later uploads no longer match it.
     *
     * @param hashListId the hash list
     * @param entryId the entry
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void removeEntry(String hashListId, String entryId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "hashLists.removeEntry");
      success(c.json("DELETE", "/hash-lists/" + id(hashListId) + "/entries/" + id(entryId), null, null));
    }
  }

  /**
   * Moderation policies belong to the organisation and its projects share them. Every change sends
   * the policy's {@code revision}, so a policy changed since is refused with {@code
   * policy/revision-conflict}. Through a project's key you can change only policies no other
   * project uses. Reached through {@link CalmLensServerClient#policies()}.
   */
  public final class PolicyService {
    private PolicyService() {}

    /** @return the first page of the organisation's policies, oldest first */
    public PolicyPage list() { return list(null, null); }

    /**
     * Lists one page of the organisation's policies, oldest first unless {@code sort} says
     * otherwise. {@link #retrieveAssigned()} says which one the project uses.
     *
     * @param params cursor, page size and sort, or null
     * @return one page of policies
     */
    public PolicyPage list(@Nullable PolicyListParams params) { return list(params, null); }

    /**
     * @param params cursor, page size and sort, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of policies
     */
    public PolicyPage list(@Nullable PolicyListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.list");
      return c.decode(c.json("GET", "/policies", encode(params), null), PolicyPage.class);
    }

    /** @param params page size and sort, or null @return a lazy iterable over every policy of the organisation */
    public AutoPager<Policy> iterate(@Nullable PolicyListParams params) { return iterate(params, null); }

    /**
     * @param params page size and sort, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every policy of the organisation
     */
    public AutoPager<Policy> iterate(@Nullable PolicyListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.iterate");
      JsonObject o = encode(params);
      return pages(o, cursor -> c.page("/policies", o, cursor, PolicyPage.class));
    }

    /** @param policyId the policy @return the policy */
    public Policy retrieve(String policyId) { return retrieve(policyId, null); }

    /**
     * @param policyId the policy
     * @param requestOptions deadlines, retries and headers for this call
     * @return the policy
     */
    public Policy retrieve(String policyId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.retrieve");
      return c.decode(c.json("GET", "/policies/" + id(policyId), null, null), Policy.class);
    }

    /**
     * Creates a policy from {@code settings}, or a copy of a built-in preset with {@code presetId}.
     * It moderates nothing until it is assigned to a project or named on an uploader.
     *
     * @param params settings and a name, or a preset
     * @return the new policy
     */
    public Policy create(PolicyCreateParams params) { return create(params, null); }

    /**
     * @param params settings and a name, or a preset
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the new policy
     */
    public Policy create(PolicyCreateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.create");
      return c.decode(c.json("POST", "/policies", null, encode(required(params))), Policy.class);
    }

    /**
     * Changes the name, description or settings; later moderation uses them. Saving a {@code live}
     * policy pins it under the same ID.
     *
     * @param policyId the policy
     * @param params its revision and the fields to change
     * @return the saved policy
     */
    public Policy update(String policyId, PolicyUpdateParams params) { return update(policyId, params, null); }

    /**
     * @param policyId the policy
     * @param params its revision and the fields to change
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the saved policy
     */
    public Policy update(String policyId, PolicyUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.update");
      return c.decode(c.json("PATCH", "/policies/" + id(policyId), null, encode(required(params))), Policy.class);
    }

    /**
     * Restores the settings of the preset release a {@code pinned} or {@code copy} policy is at,
     * discarding its edits.
     *
     * @param policyId the policy
     * @param params its revision and the {@code preset.version} you reviewed
     * @return the saved policy
     */
    public Policy reset(String policyId, PolicyResetParams params) { return reset(policyId, params, null); }

    /**
     * @param policyId the policy
     * @param params its revision and the {@code preset.version} you reviewed
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the saved policy
     */
    public Policy reset(String policyId, PolicyResetParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.reset");
      return c.decode(c.json("POST", "/policies/" + id(policyId) + "/reset", null, encode(required(params))), Policy.class);
    }

    /**
     * Moves a {@code pinned} or {@code copy} policy whose settings are unchanged from its preset
     * release to the latest release of the preset.
     *
     * @param policyId the policy
     * @param params its revision and the {@code preset.latestVersion} you reviewed
     * @return the saved policy
     */
    public Policy upgrade(String policyId, PolicyUpgradeParams params) { return upgrade(policyId, params, null); }

    /**
     * @param policyId the policy
     * @param params its revision and the {@code preset.latestVersion} you reviewed
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the saved policy
     */
    public Policy upgrade(String policyId, PolicyUpgradeParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.upgrade");
      return c.decode(c.json("POST", "/policies/" + id(policyId) + "/upgrade", null, encode(required(params))), Policy.class);
    }

    /**
     * Switches automatic updates on ({@code live}) or off ({@code pinned}) for the organisation's
     * own preset policy.
     *
     * @param policyId the policy
     * @param params whether it follows the preset, its revision and the preset version
     * @return the saved policy
     */
    public Policy setAutomaticUpdates(String policyId, PolicySetAutomaticUpdatesParams params) { return setAutomaticUpdates(policyId, params, null); }

    /**
     * @param policyId the policy
     * @param params whether it follows the preset, its revision and the preset version
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the saved policy
     */
    public Policy setAutomaticUpdates(String policyId, PolicySetAutomaticUpdatesParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.setAutomaticUpdates");
      return c.decode(c.json("PUT", "/policies/" + id(policyId) + "/automatic-updates", null, encode(required(params))), Policy.class);
    }

    /** Deletes a policy that no project or uploader uses. @param policyId the policy */
    public void delete(String policyId) { delete(policyId, null); }

    /**
     * Deletes a policy that no project or uploader uses.
     *
     * @param policyId the policy
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void delete(String policyId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.delete");
      success(c.json("DELETE", "/policies/" + id(policyId), null, null));
    }

    /** @return the policy the project moderates with */
    public Policy retrieveAssigned() { return retrieveAssigned(null); }

    /**
     * @param requestOptions deadlines, retries and headers for this call
     * @return the policy the project moderates with
     */
    public Policy retrieveAssigned(@Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.retrieveAssigned");
      return c.decode(c.json("GET", project("policy"), null, null), Policy.class);
    }

    /** Chooses the policy the project moderates with. @param policyId the policy @return the policy */
    public Policy assign(String policyId) { return assign(policyId, null); }

    /**
     * Chooses the policy the project moderates with.
     *
     * @param policyId the policy
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the policy
     */
    public Policy assign(String policyId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "policies.assign");
      JsonObject body = new JsonObject();
      body.addProperty("policyId", policyId);
      return c.decode(c.json("PUT", project("policy"), null, body), Policy.class);
    }
  }

  /**
   * The project's uploaders: the rules for uploads from browsers and apps. {@link #ensure}
   * creates or replaces uploaders by key, for deploys that declare them in code; send each uploader's
   * {@code revision} to refuse a change made since you read it. Reached through {@link
   * CalmLensServerClient#uploaders()}.
   */
  public final class UploaderService {
    private UploaderService() {}

    /** @return the first page of the project's uploaders, oldest first */
    public UploaderPage list() { return list(null, null); }

    /** @param params cursor, page size and sort, or null @return one page of the project's uploaders, oldest first unless {@code sort} says otherwise */
    public UploaderPage list(@Nullable UploaderListParams params) { return list(params, null); }

    /**
     * @param params cursor, page size and sort, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of uploaders
     */
    public UploaderPage list(@Nullable UploaderListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "uploaders.list");
      return c.decode(c.json("GET", project("uploaders"), encode(params), null), UploaderPage.class);
    }

    /** @param params page size and sort, or null @return a lazy iterable over every uploader of the project */
    public AutoPager<Uploader> iterate(@Nullable UploaderListParams params) { return iterate(params, null); }

    /**
     * @param params page size and sort, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every uploader of the project
     */
    public AutoPager<Uploader> iterate(@Nullable UploaderListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "uploaders.iterate");
      JsonObject o = encode(params);
      return pages(o, cursor -> c.page(project("uploaders"), o, cursor, UploaderPage.class));
    }

    /**
     * Creates each uploader, or replaces it with the definition sent, by key. Every uploader is
     * checked before any is saved; an unchanged uploader keeps its revision.
     *
     * @param uploaders the uploader definitions
     * @return the stored uploaders, in the order sent
     */
    public EnsureUploadersResponse ensure(List<UploaderParams> uploaders) { return ensure(uploaders, null); }

    /**
     * @param uploaders the uploader definitions
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the stored uploaders, in the order sent
     */
    public EnsureUploadersResponse ensure(List<UploaderParams> uploaders, @Nullable RequestOptions requestOptions) {
      if (uploaders == null) throw argument("uploaders is required");
      CalmLensServerClient c = with(requestOptions, "uploaders.ensure");
      JsonObject body = new JsonObject();
      body.add("uploaders", Json.GSON.toJsonTree(uploaders));
      return c.decode(c.json("PUT", project("uploaders"), null, body), EnsureUploadersResponse.class);
    }

    /** @param uploaderId the uploader @return the uploader */
    public Uploader retrieve(String uploaderId) { return retrieve(uploaderId, null); }

    /**
     * @param uploaderId the uploader
     * @param requestOptions deadlines, retries and headers for this call
     * @return the uploader
     */
    public Uploader retrieve(String uploaderId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "uploaders.retrieve");
      return c.decode(c.json("GET", "/uploaders/" + id(uploaderId), null, null), Uploader.class);
    }

    /** @param params uploader configuration @return the created uploader */
    public Uploader create(UploaderCreateParams params) { return create(params, null); }

    /**
     * @param params uploader configuration
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the created uploader
     */
    public Uploader create(UploaderCreateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "uploaders.create");
      return c.decode(c.json("POST", project("uploaders"), null, encode(required(params))), Uploader.class);
    }

    /** @param uploaderId the uploader @param params fields to update @return the updated uploader */
    public Uploader update(String uploaderId, UploaderUpdateParams params) { return update(uploaderId, params, null); }

    /**
     * @param uploaderId the uploader
     * @param params fields to update
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the updated uploader
     */
    public Uploader update(String uploaderId, UploaderUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "uploaders.update");
      return c.decode(c.json("PATCH", "/uploaders/" + id(uploaderId), null, encode(required(params))), Uploader.class);
    }

    /** Deletes an uploader; assets already uploaded through it stay. @param uploaderId the uploader */
    public void delete(String uploaderId) { delete(uploaderId, null); }

    /**
     * Deletes an uploader; assets already uploaded through it stay.
     *
     * @param uploaderId the uploader
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void delete(String uploaderId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "uploaders.delete");
      success(c.json("DELETE", "/uploaders/" + id(uploaderId), null, null));
    }
  }

  /**
   * The project's metadata fields. They share the project settings' {@code revision}; {@link
   * #ensure} creates or replaces fields by ID and keeps the others. Reached through {@link
   * CalmLensServerClient#metadataFields()}.
   */
  public final class MetadataFieldService {
    private MetadataFieldService() {}

    /** @return the project's metadata fields and their revision */
    public MetadataFieldsResource list() { return list(null); }

    /**
     * @param requestOptions deadlines, retries and headers for this call
     * @return the project's metadata fields and their revision
     */
    public MetadataFieldsResource list(@Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "metadataFields.list");
      return c.decode(c.json("GET", project("metadata-fields"), null, null), MetadataFieldsResource.class);
    }

    /** @param params the fields to create or replace and, optionally, the revision you read @return every field after the change */
    public MetadataFieldsResource ensure(MetadataFieldsEnsureParams params) { return ensure(params, null); }

    /**
     * @param params the fields to create or replace and, optionally, the revision you read
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return every field after the change
     */
    public MetadataFieldsResource ensure(MetadataFieldsEnsureParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "metadataFields.ensure");
      return c.decode(c.json("PUT", project("metadata-fields"), null, encode(required(params))), MetadataFieldsResource.class);
    }

    /** @param fieldId the field @return the metadata field definition */
    public MetadataField retrieve(String fieldId) { return retrieve(fieldId, null); }

    /**
     * @param fieldId the field
     * @param requestOptions deadlines, retries and headers for this call
     * @return the metadata field definition
     */
    public MetadataField retrieve(String fieldId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "metadataFields.retrieve");
      return c.decode(c.json("GET", project("metadata-fields/" + id(fieldId)), null, null), MetadataField.class);
    }

    /** @param params field definition and, optionally, the revision you read @return the created metadata field */
    public MetadataField create(MetadataFieldCreateParams params) { return create(params, null); }

    /**
     * @param params field definition and, optionally, the revision you read
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the created metadata field
     */
    public MetadataField create(MetadataFieldCreateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "metadataFields.create");
      return c.decode(c.json("POST", project("metadata-fields"), null, encode(required(params))), MetadataField.class);
    }

    /** @param fieldId the field @param params fields to update and, optionally, the revision you read @return the updated metadata field */
    public MetadataField update(String fieldId, MetadataFieldUpdateParams params) { return update(fieldId, params, null); }

    /**
     * @param fieldId the field
     * @param params fields to update and, optionally, the revision you read
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the updated metadata field
     */
    public MetadataField update(String fieldId, MetadataFieldUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "metadataFields.update");
      return c.decode(c.json("PATCH", project("metadata-fields/" + id(fieldId)), null, encode(required(params))), MetadataField.class);
    }

    /** Deletes a field definition; assets keep their values. @param fieldId the field */
    public void delete(String fieldId) { delete(fieldId, null, null); }

    /**
     * Deletes a field definition; assets keep their values.
     *
     * @param fieldId the field
     * @param params the revision you read, or null
     */
    public void delete(String fieldId, @Nullable MetadataFieldsDeleteParams params) { delete(fieldId, params, null); }

    /**
     * @param fieldId the field
     * @param params the revision you read, or null
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void delete(String fieldId, @Nullable MetadataFieldsDeleteParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "metadataFields.delete");
      success(c.json("DELETE", project("metadata-fields/" + id(fieldId)), encode(params), null));
    }
  }

  /** The events feed. Prefer webhooks in production. Reached through {@link CalmLensServerClient#events()}. */
  @com.calmlens.internal.JvmOnly
  public final class EventService {
    private EventService() {}

    /** The query for {@code params}: the API takes {@code types} as one comma-separated value. */
    private JsonObject eventsQuery(@Nullable EventListParams params) {
      JsonObject query = encode(params);
      if (query.has("types")) {
        List<String> types = new ArrayList<>();
        query.remove("types").getAsJsonArray().forEach(type -> types.add(type.getAsString()));
        if (!types.isEmpty()) query.addProperty("types", String.join(",", types));
      }
      return query;
    }

    /** @return no events, and a {@code nextCursor} for the current time */
    public EventsPage list() { return list(null, null); }

    /**
     * Lists events after a cursor. Without {@code cursor} it returns no events and a
     * {@code nextCursor} for the current time. {@code types} and {@code assetId} narrow the feed to
     * some event types or one asset's events; pass the same filters with each {@code cursor}.
     *
     * @param params cursor, page size and filters, or null
     * @return one page of events
     */
    public EventsPage list(@Nullable EventListParams params) { return list(params, null); }

    /**
     * @param params cursor, page size and filters, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of events
     */
    public EventsPage list(@Nullable EventListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "events.list");
      return c.decode(c.json("GET", project("events"), eventsQuery(params), null), EventsPage.class);
    }

    /**
     * Yields every event after {@code cursor}, page by page, until no more are waiting. Without
     * {@code cursor} it starts from now, so it yields nothing; use {@link #pages} to keep each
     * page's {@code nextCursor} and resume later.
     *
     * @param params cursor, page size and filters, or null
     * @return a lazy iterable of events
     */
    public AutoPager<Event> iterate(@Nullable EventListParams params) { return iterate(params, null); }

    /**
     * @param params cursor, page size and filters, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable of events
     */
    public AutoPager<Event> iterate(@Nullable EventListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "events.iterate");
      JsonObject o = eventsQuery(params);
      return new AutoPager<>(token -> {
        JsonObject query = o.deepCopy();
        if (token != null) query.addProperty("cursor", token);
        EventsPage page = c.decode(c.json("GET", project("events"), query, null), EventsPage.class);
        String next = page.getNextCursor();
        if (next == null || next.isEmpty())
          throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "Events page has no nextCursor", null, 200, Map.of(), null, null, null);
        return new AutoPager.Chunk<>(page.getItems(), next, page.getHasMore());
      }, str(o, "cursor", null), true);
    }

    /**
     * Yields pages of events after {@code cursor} until no more are waiting. Save each page's
     * {@code getNextCursor()} after handling it to resume later. Without {@code cursor}, it yields
     * one empty page whose cursor is "now". Each page keeps the filters of {@code params}.
     *
     * @param params cursor, page size and filters, or null
     * @return a lazy iterable of pages
     */
    public AutoPager<EventsPage> pages(@Nullable EventListParams params) { return pages(params, null); }

    /**
     * @param params cursor, page size and filters, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable of pages
     */
    public AutoPager<EventsPage> pages(@Nullable EventListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "events.pages");
      JsonObject o = eventsQuery(params);
      return new AutoPager<>(token -> {
        JsonObject query = o.deepCopy();
        if (token != null) query.addProperty("cursor", token);
        EventsPage page = c.decode(c.json("GET", project("events"), query, null), EventsPage.class);
        String next = page.getNextCursor();
        if (next == null || next.isEmpty())
          throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "Events page has no nextCursor", null, 200, Map.of(), null, null, null);
        return new AutoPager.Chunk<>(List.of(page), next, page.getHasMore());
      }, str(o, "cursor", null), true);
    }

    /**
     * Retrieves the asset an event from {@code events.list} is about, as it is now; events carry
     * only the asset's ID, in {@code resource}. The asset's {@link Asset#getSequence()} orders it
     * against events: an event with a higher {@code resource.sequence} happened after this state,
     * one with an equal or lower one is reflected in it.
     *
     * @param event the event
     * @return the asset, or empty, without a request, for an event that isn't about an asset
     * @throws com.calmlens.exception.ApiException {@link ErrorCodes#ASSET_NOT_FOUND} once the asset is deleted
     */
    public Optional<Asset> retrieveAsset(Event event) { return retrieveAsset(event, null); }

    /**
     * @param event the event
     * @param requestOptions deadlines, retries and headers for this call
     * @return the asset, or empty for an event that isn't about an asset
     */
    public Optional<Asset> retrieveAsset(Event event, @Nullable RequestOptions requestOptions) {
      return retrieveAsset(Objects.requireNonNull(event, "event").getResource(), requestOptions);
    }

    /**
     * Retrieves the asset a webhook delivery is about, as it is now, like {@link
     * #retrieveAsset(Event)}.
     *
     * @param event a parsed delivery
     * @return the asset, or empty, without a request, for an event that isn't about an asset
     */
    public Optional<Asset> retrieveAsset(WebhookEventPayload event) { return retrieveAsset(event, null); }

    /**
     * @param event a parsed delivery
     * @param requestOptions deadlines, retries and headers for this call
     * @return the asset, or empty for an event that isn't about an asset
     */
    public Optional<Asset> retrieveAsset(WebhookEventPayload event, @Nullable RequestOptions requestOptions) {
      return retrieveAsset(Objects.requireNonNull(event, "event").getResource(), requestOptions);
    }

    private Optional<Asset> retrieveAsset(Optional<EventResource> resource, @Nullable RequestOptions requestOptions) {
      // Only an event about an asset has one to retrieve: members and API keys are other resources.
      if (resource.isEmpty() || resource.get().getKind() != EventResourceKind.ASSET) return Optional.empty();
      CalmLensServerClient c = with(requestOptions, "events.retrieveAsset");
      return Optional.of(c.decode(c.json("GET", "/assets/" + id(resource.get().getId()), null, null), Asset.class));
    }
  }

  /**
   * CDN URLs, signed asset URLs, asset display info and downloads. Reached through {@link
   * CalmLensServerClient#cdn()}.
   *
   * <p>Every asset has one URL, {@code {cdnBaseUrl}/assets/{projectId}/{asset}}, and each resource
   * is a path beneath it ({@link #CDN_RESOURCES}). The asset segment is the asset ID or {@code
   * ext:} and the URL-encoded external ID for a public asset, or a signed grant for a private one:
   * use {@link #signAssetUrl} if the asset is private, {@link #getAssetUrl} otherwise, and add
   * viewer claims to either.
   */
  @com.calmlens.internal.JvmOnly
  public final class CdnService {
    private CdnService() {}

    private String assetUrl(JsonObject o, @Nullable Object transform) {
      String base = cdnBaseUrl + "/assets/" + id(str(o, "projectId", projectId)) + "/" + assetSegment(o);
      return appendAssetLocation(base, o, transform);
    }

    /**
     * Builds an asset's CDN URL without sending a request: the URL of {@code resource} ({@code
     * rendered} unless one is set) beneath the asset URL, with its lens or transform and the viewer
     * claims, ready to fetch. Name the asset by exactly one of {@code assetId} and {@code
     * externalId}; {@code projectId} defaults to the client's. Use it for public assets; private
     * ones need {@link #signAssetUrl}. Lenses and transforms apply to {@code preview}, and to
     * {@code rendered} when it is an image (the CDN refuses them on rendered PDFs, video and audio
     * with {@code transform/invalid}) and on the other resources. Viewer claims are assertions from your app; CalmLens doesn't verify them.
     *
     * @param params the asset, resource, selector and viewer claims
     * @return the URL
     * @throws com.calmlens.exception.InvalidArgumentException for invalid params
     */
    public String getAssetUrl(CdnRequestParams params) {
      return assetUrl(encode(required(params)), params.getTransform().orElse(null));
    }

    /**
     * Signs a transform locally with your API key. You can change format and dpr (1, 2 or 3)
     * without signing again. The signature works while the key is active. Sign on your server.
     *
     * @param params the asset, resource, selector and viewer claims
     * @return the URL, its transform signed
     * @throws com.calmlens.exception.InvalidArgumentException for invalid params
     */
    public String signTransformUrl(CdnRequestParams params) {
      JsonObject o = encode(required(params));
      return signTransformedUrl(assetUrl(o, params.getTransform().orElse(null)), str(o, "projectId", projectId), apiKey);
    }

    /**
     * Signs a private asset's URL on your server with this client's API key, so browsers and apps
     * can load it without an API key until it expires. Makes no request: the CDN checks the
     * signature against the key, and serves the asset only while the key is active, belongs to the
     * URL's project and has the Share assets permission ({@code assets:share}) on the asset's
     * folder, so revoking the key stops every URL it signed. It is signed for {@code resource}
     * ({@code rendered} unless one is set) and ends in it, with the lens, transform and viewer
     * claims appended as {@link #getAssetUrl} appends them ({@code transform} is bound to the
     * grant when set, matching {@link #signTransformUrl}, while {@code viewerClaims} stay outside
     * the grant); only a URL signed for {@code original}
     * serves the exact upload, a URL signed with a {@code lens} serves only that lens's {@code
     * rendered} and {@code preview} files and its stream (with its overlays drawn), and any other serves every
     * other resource beneath its grant. A lens with a resource other than these is refused. The
     * lifetime defaults to {@link #DEFAULT_SIGNED_URL_EXPIRES_IN_SECONDS} and is at most 24 hours.
     *
     * @param params the asset, lifetime, resource and the location beneath the grant
     * @return the signed URL and its expiry
     * @throws com.calmlens.exception.InvalidArgumentException for invalid params
     */
    public SignedAssetUrl signAssetUrl(CdnSignAssetUrlParams params) {
      return signAssetUrlAt(params, currentTimeMillis.getAsLong());
    }

    /** {@link #signAssetUrl} at {@code nowMillis}, for tests. */
    SignedAssetUrl signAssetUrlAt(CdnSignAssetUrlParams params, long nowMillis) {
      JsonObject o = encode(required(params));
      Object transform = params.getTransform().orElse(null);
      assetSegment(o);
      long expiresIn = DEFAULT_SIGNED_URL_EXPIRES_IN_SECONDS;
      if (o.has("expiresIn")) {
        expiresIn = o.get("expiresIn").getAsLong();
        if (expiresIn < 1) throw argument("expiresIn must be a whole number of seconds, at least 1");
      }
      String resource = resourceOf(o);
      String rawLens = str(o, "lens", null);
      String lens = rawLens == null ? null : CdnUrls.normalizeLens(rawLens);
      if (lens != null && !List.of("rendered", "preview", "hls", "dash").contains(resource)) {
        throw argument("A URL signed for a lens serves only its rendered or preview file, or its stream");
      }
      String location = appendAssetLocation("", o, transform);
      int queryAt = location.indexOf('?');
      String pathWithoutQuery = queryAt < 0 ? location : location.substring(0, queryAt);
      String resourcePrefix = "/" + CdnUrls.RESOURCE_PATHS.getOrDefault(resource, id(resource));
      String selector = pathWithoutQuery.startsWith(resourcePrefix + "/")
          ? pathWithoutQuery.substring(resourcePrefix.length() + 1)
          : "";
      String scope;
      if (lens != null) scope = "@" + lens;
      else if (resource.equals("original")) scope = "o";
      else if (transform != null && !selector.isEmpty() && !CdnUrls.signedTransformSelector(selector).isEmpty()) {
        scope = "t:" + CdnUrls.assetGrantTransformHash(resource, selector);
      } else scope = "";
      String project = id(str(o, "projectId", projectId));
      String asset = o.has("assetId") && !o.get("assetId").isJsonNull() ? id(o.get("assetId").getAsString()) : "ext:" + o.get("externalId").getAsString();
      // The grant carries its expiry rounded up to the second; the result reports that second.
      long expirySeconds = Math.floorDiv(nowMillis + expiresIn * 1000L + 999L, 1000L);
      String token = signAssetGrant(apiKey, project, asset, scope, expirySeconds);
      JsonObject signed = new JsonObject();
      String url = cdnBaseUrl + "/assets/" + project + "/" + token + location;
      signed.addProperty("url", transform == null ? url : signTransformedUrl(url, str(o, "projectId", projectId), apiKey));
      signed.addProperty("expiresAt", expirySeconds * 1000);
      return Json.GSON.fromJson(signed, SignedAssetUrl.class);
    }

    /**
     * Fetches the display info of an asset URL, public or signed ({@code {url}/info}), for the
     * viewer claims the URL carries.
     *
     * @param url an asset URL from {@link #getAssetUrl} or {@link #signAssetUrl}, or a resource URL beneath one
     * @return the asset's type, size, rendered file, preview and stream, and whether the viewer can see it
     * @see #getAssetInfo(String, ViewerClaims, RequestOptions)
     */
    public AssetInfo getAssetInfo(String url) { return getAssetInfo(url, null, null); }

    /**
     * @param url an asset URL from {@link #getAssetUrl} or {@link #signAssetUrl}, or a resource URL beneath one
     * @param viewerClaims the viewer's claims, replacing those the URL carries; null keeps the URL's
     * @return the display info
     * @see #getAssetInfo(String, ViewerClaims, RequestOptions)
     */
    public AssetInfo getAssetInfo(String url, @Nullable ViewerClaims viewerClaims) { return getAssetInfo(url, viewerClaims, null); }

    /**
     * Fetches the display info of an asset URL, public or signed ({@code {url}/info}): its type,
     * size, rendered file, preview and stream, and whether the viewer its claims describe can see
     * it. It sends no API key, as a browser would, and is retried like API reads. A refusal throws
     * an {@link ApiException} with the CDN's code, such as {@link ErrorCodes#SIGNED_URL_EXPIRED} or
     * {@code asset/not-available}.
     *
     * @param url an asset URL from {@link #getAssetUrl} or {@link #signAssetUrl}, or a resource URL beneath one
     * @param viewerClaims the viewer's claims, replacing those the URL carries; null keeps the URL's
     * @param requestOptions deadlines, retries and headers for this call
     * @return the display info
     * @throws com.calmlens.exception.InvalidArgumentException when the URL isn't absolute or its
     *     claims are invalid
     */
    public AssetInfo getAssetInfo(String url, @Nullable ViewerClaims viewerClaims, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "cdn.getAssetInfo");
      URI parsed;
      try {
        parsed = url == null ? null : new URI(url);
      } catch (java.net.URISyntaxException invalid) {
        parsed = null;
      }
      if (parsed == null || !parsed.isAbsolute() || parsed.getHost() == null) throw argument("url must be an absolute asset URL");
      String[] parts = url.split("#", 2)[0].split("\\?", 2);
      String base = assetUrlOf(parts[0]);
      JsonElement claims = viewerClaims == null ? null : Json.GSON.toJsonTree(viewerClaims);
      if (claims == null && parts.length == 2)
        for (String pair : parts[1].split("&")) {
          String[] param = pair.split("=", 2);
          if (!URLDecoder.decode(param[0], StandardCharsets.UTF_8).equals("viewerClaims")) continue;
          try {
            claims = JsonParser.parseString(URLDecoder.decode(param.length == 2 ? param[1] : "", StandardCharsets.UTF_8));
          } catch (JsonParseException | IllegalArgumentException invalid) {
            throw argument("The asset URL's viewerClaims are not JSON");
          }
        }
      Map<String, String> headers = new LinkedHashMap<>(c.extraHeaders);
      headers.put("User-Agent", userAgent);
      headers.put("X-CalmLens-Client", CLIENT_HEADER);
      headers.put("Accept", "application/json");
      Reply reply = c.execute(new Call("GET", base + "/info" + viewerClaimsQuery(claims), headers, null, c.timeout, true));
      try {
        return c.decode(reply, AssetInfo.class);
      } catch (InvalidResponseException invalid) {
        throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "The CDN returned no asset info", null, reply.status(), reply.headers(), null, null, invalid);
      }
    }

    /**
     * Streams an asset from the CDN with the API key. Every status but a redirect is returned
     * (redirects fail with {@link ErrorCodes#SDK_HTTP_ERROR} and are never followed); close the
     * response when done. Transport failures and HTTP 429, 500, 502, 503 and 504 are retried like API
     * reads, and once retries run out the last response is returned.
     *
     * @param params the asset, selector, method and headers
     * @return the streamed response
     */
    public CdnResponse serve(CdnRequestParams params) { return serve(params, null); }

    /**
     * @param params the asset, selector, method and headers
     * @param requestOptions {@code timeout} (the wait for the response headers and between received
     *     bytes), {@code maxRetries} and headers for this call
     * @return the streamed response
     */
    public CdnResponse serve(CdnRequestParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "cdn.serve");
      JsonObject o = encode(required(params));
      String url = assetUrl(o, params.getTransform().orElse(null));
      // No Accept unless the caller sets one: the CDN answers with the content's own type.
      Map<String, String> headers = c.baseHeaders(null);
      HttpOptions init = params.getInit().orElse(null);
      String method = init == null || init.getMethod().isEmpty() ? "GET" : init.getMethod().get().toUpperCase(Locale.ROOT);
      if (!method.equals("GET") && !method.equals("HEAD")) throw argument("CDN requests use GET or HEAD");
      if (init != null && init.getHeaders().isPresent())
        init.getHeaders().get().forEach((name, value) -> { if (name == null || !name.equalsIgnoreCase("X-Api-Key")) header(headers, name, value); });
      Call call = new Call(method, url, headers, null, c.timeout, true);
      for (int attempt = 0; ; attempt++) {
        Transport.Response response;
        long started = System.nanoTime();
        try {
          response = c.send(c.withinDeadline(call));
        } catch (ConnectionException | TimeoutException failure) {
          Duration wait = retryDelay(attempt, ThreadLocalRandom.current().nextDouble());
          if (c.canRetry(call, attempt) && !Thread.currentThread().isInterrupted() && c.startsInTime(wait)) {
            c.report(call, attempt, started, 0, null, failure, wait);
            c.pause(wait);
            continue;
          }
          c.report(call, attempt, started, 0, null, failure, null);
          throw failure;
        } catch (CalmLensException failure) {
          c.report(call, attempt, started, failure.getStatus(), failure.getHeaders(), failure, null);
          throw failure;
        }
        if (isRedirect(response.status())) {
          try { response.close(); } catch (IOException ignored) { /* failing */ }
          CalmLensException failure = CalmLensException.of(ErrorCodes.SDK_HTTP_ERROR, "Unexpected redirect (HTTP " + response.status() + ")", null, response.status(), response.headers(), null, null, null);
          c.report(call, attempt, started, response.status(), response.headers(), failure, null);
          throw failure;
        }
        if (retryableStatus(response.status()) && c.canRetry(call, attempt)) {
          Duration retryAfter = CalmLensException.retryAfter(response.header("retry-after"));
          Duration wait = retryAfter != null ? retryAfter : retryDelay(attempt, ThreadLocalRandom.current().nextDouble());
          if (wait.compareTo(RETRY_AFTER_MAX) <= 0 && c.startsInTime(wait)) {
            c.report(call, attempt, started, response.status(), response.headers(), null, wait);
            try { response.close(); } catch (IOException ignored) { /* retrying */ }
            c.pause(wait);
            continue;
          }
        }
        // A non-2xx response is returned, not raised, so the attempt carries no error code.
        c.report(call, attempt, started, response.status(), response.headers(), null, null);
        return new CdnResponse(response, new Timeouts.IdleTimeoutInputStream(response.body(), c.timeout));
      }
    }
  }

  // ------------------------------------------------------------------ Lenses

  /**
   * The project's lenses: named image transforms the CDN applies at {@code /@<identifier>}. The CDN
   * serves files made with each lens's current definition. {@link #ensure} creates or changes
   * lenses by identifier, for applications that declare theirs in code. Reached through {@link
   * CalmLensServerClient#lenses()}.
   */
  public final class LensService {
    private LensService() {}

    /** A lens changed here no longer has the definition {@code ensure} cached for it. */
    private void forget(java.util.function.Predicate<Lens> matches) {
      lensCache.ensured.values().removeIf(matches);
    }

    /** @return the first page of the project's lenses, newest first */
    public LensPage list() { return list(null, null); }

    /** @param params cursor, page size and sort, or null @return one page of the project's lenses, newest first unless {@code sort} says otherwise */
    public LensPage list(@Nullable LensListParams params) { return list(params, null); }

    /**
     * @param params cursor, page size and sort, or null
     * @param requestOptions deadlines, retries and headers for this call
     * @return one page of lenses
     */
    public LensPage list(@Nullable LensListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "lenses.list");
      return c.decode(c.json("GET", project("lenses"), encode(params), null), LensPage.class);
    }

    /** @param params page size and sort, or null @return a lazy iterable over every lens of the project */
    public AutoPager<Lens> iterate(@Nullable LensListParams params) { return iterate(params, null); }

    /**
     * @param params page size and sort, or null
     * @param requestOptions deadlines, retries and headers for each page's request
     * @return a lazy iterable over every lens of the project
     */
    public AutoPager<Lens> iterate(@Nullable LensListParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "lenses.iterate");
      JsonObject o = encode(params);
      return pages(o, cursor -> c.page(project("lenses"), o, cursor, LensPage.class));
    }

    /**
     * Creates a lens; its identifier must be new to the project ({@code lens/identifier-taken}
     * otherwise).
     *
     * @param params the lens definition
     * @return the new lens
     */
    public Lens create(LensCreateParams params) { return create(params, null); }

    /**
     * @param params the lens definition
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the new lens
     */
    public Lens create(LensCreateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "lenses.create");
      Lens lens = c.decode(c.json("POST", project("lenses"), null, encode(required(params))), Lens.class);
      forget(cached -> cached.getIdentifier().equals(lens.getIdentifier()));
      return lens;
    }

    /** @param lensId the lens @return the lens */
    public Lens retrieve(String lensId) { return retrieve(lensId, null); }

    /**
     * @param lensId the lens
     * @param requestOptions deadlines, retries and headers for this call
     * @return the lens
     */
    public Lens retrieve(String lensId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "lenses.retrieve");
      return c.decode(c.json("GET", "/lenses/" + id(lensId), null, null), Lens.class);
    }

    /**
     * Changes a lens's name, description, type, transform or whether the CDN serves it.
     *
     * @param lensId the lens
     * @param params the fields to change
     * @return the saved lens
     */
    public Lens update(String lensId, LensUpdateParams params) { return update(lensId, params, null); }

    /**
     * @param lensId the lens
     * @param params the fields to change
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     * @return the saved lens
     */
    public Lens update(String lensId, LensUpdateParams params, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "lenses.update");
      Lens lens = c.decode(c.json("PATCH", "/lenses/" + id(lensId), null, encode(required(params))), Lens.class);
      forget(cached -> cached.getId().equals(lens.getId()));
      return lens;
    }

    /** Deletes a lens; URLs that select it stop being served. @param lensId the lens */
    public void delete(String lensId) { delete(lensId, null); }

    /**
     * Deletes a lens; URLs that select it stop being served.
     *
     * @param lensId the lens
     * @param requestOptions deadlines, retries, headers and an idempotency key for this call
     */
    public void delete(String lensId, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "lenses.delete");
      success(c.json("DELETE", "/lenses/" + id(lensId), null, null));
      forget(cached -> cached.getId().equals(lensId));
    }

    /**
     * Creates or changes lenses by identifier.
     *
     * @param lenses the lens definitions
     * @return the lenses, in the order given
     * @see #ensure(List, RequestOptions)
     */
    public List<Lens> ensure(List<LensCreateParams> lenses) { return ensure(lenses, null); }

    /**
     * Creates or changes lenses by identifier. Definitions already
     * ensured by this client (or a client derived from it with {@link #withRequestOptions}) are not
     * sent again, and concurrent calls for the same new definitions share one request. More than
     * {@link CalmLensServerClient#ENSURE_LENSES_MAX_PER_REQUEST} new definitions are sent in consecutive requests, in
     * order; with an idempotency key, request {@code n} of those carries {@code <key>:chunk-<n>}, so
     * the key can be at most 240 characters.
     *
     * @param lenses the lens definitions
     * @param requestOptions deadlines, retries, headers and an idempotency key for each request
     * @return the lenses, in the order given
     */
    public List<Lens> ensure(List<LensCreateParams> lenses, @Nullable RequestOptions requestOptions) {
      CalmLensServerClient c = with(requestOptions, "lenses.ensure");
      if (lenses == null || lenses.isEmpty()) throw argument("At least one lens is required");
      JsonArray definitions = Json.GSON.toJsonTree(lenses).getAsJsonArray();
      LinkedHashMap<String, JsonObject> missing = new LinkedHashMap<>();
      List<String> keys = new ArrayList<>();
      for (JsonElement lens : definitions) {
        if (!lens.isJsonObject() || str(lens.getAsJsonObject(), "identifier", "").isEmpty()) throw argument("Lens identifier is required");
        JsonObject value = lens.getAsJsonObject();
        String key = lensCacheKey(value);
        keys.add(key);
        if (!lensCache.ensured.containsKey(key)) missing.putIfAbsent(key, value);
      }
      if (!missing.isEmpty()) {
        String batch = Json.write(Json.GSON.toJsonTree(new java.util.TreeSet<>(missing.keySet())));
        java.util.concurrent.CompletableFuture<Void> mine = new java.util.concurrent.CompletableFuture<>();
        java.util.concurrent.CompletableFuture<Void> running = lensCache.pending.putIfAbsent(batch, mine);
        if (running == null) {
          try {
            c.submitLenses(new ArrayList<>(missing.values()));
            mine.complete(null);
          } catch (RuntimeException failure) {
            mine.completeExceptionally(failure);
            throw failure;
          } finally {
            lensCache.pending.remove(batch, mine);
          }
        } else {
          try {
            running.get();
          } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "Interrupted while waiting for lenses", interrupted);
          } catch (java.util.concurrent.ExecutionException failed) {
            if (failed.getCause() instanceof RuntimeException cause) throw cause;
            throw new IllegalStateException(failed.getCause());
          }
        }
      }
      List<Lens> result = new ArrayList<>();
      for (int i = 0; i < keys.size(); i++) {
        Lens lens = lensCache.ensured.get(keys.get(i));
        // Another call may have replaced this definition with a changed one meanwhile.
        if (lens == null) throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "CalmLens did not return lens \"" + str(definitions.get(i).getAsJsonObject(), "identifier", "") + "\"");
        result.add(lens);
      }
      return List.copyOf(result);
    }
  }

  /** The most lens definitions {@link LensService#ensure} sends in one request. */
  public static final int ENSURE_LENSES_MAX_PER_REQUEST = 100;

  /** A definition's cache key: without {@code active} it is the same as an active lens. */
  private static String lensCacheKey(JsonObject definition) {
    JsonObject filled = definition.deepCopy();
    if (!filled.has("active")) filled.addProperty("active", true);
    return Json.write(canonical(filled));
  }

  /** {@code value} with object keys sorted at every level, so equal definitions share a cache key. */
  private static JsonElement canonical(JsonElement value) {
    if (value.isJsonObject()) {
      JsonObject sorted = new JsonObject();
      new TreeMap<>(value.getAsJsonObject().asMap()).forEach((key, item) -> sorted.add(key, canonical(item)));
      return sorted;
    }
    if (value.isJsonArray()) {
      JsonArray items = new JsonArray();
      value.getAsJsonArray().forEach(item -> items.add(canonical(item)));
      return items;
    }
    return value;
  }

  /**
   * Sends new definitions in chunks, in order, caching each chunk before sending the next. With an
   * idempotency key and more than one chunk, chunk {@code n} carries {@code <key>:chunk-<n>}, as a
   * key belongs to one request.
   */
  private void submitLenses(List<JsonObject> definitions) {
    boolean split = definitions.size() > ENSURE_LENSES_MAX_PER_REQUEST;
    if (split && callIdempotencyKey != null && callIdempotencyKey.length() > MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH)
      throw argument("An idempotency key can be at most " + MAX_SPLIT_IDEMPOTENCY_KEY_LENGTH + " characters for lenses sent in more than one request");
    for (int start = 0; start < definitions.size(); start += ENSURE_LENSES_MAX_PER_REQUEST) {
      int number = start / ENSURE_LENSES_MAX_PER_REQUEST + 1;
      String key = callIdempotencyKey != null && split ? callIdempotencyKey + ":chunk-" + number : callIdempotencyKey;
      List<JsonObject> chunk = definitions.subList(start, Math.min(start + ENSURE_LENSES_MAX_PER_REQUEST, definitions.size()));
      JsonArray pending = new JsonArray();
      chunk.forEach(pending::add);
      JsonObject body = new JsonObject();
      body.add("lenses", pending);
      Reply reply = json("PUT", project("lenses"), null, body, key);
      JsonElement returned = object(reply).get("lenses");
      int count = returned != null && returned.isJsonArray() ? returned.getAsJsonArray().size() : 0;
      if (count != chunk.size())
        throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "Expected " + chunk.size() + " lenses but CalmLens returned " + count);
      Lens[] created = decode(new Reply(reply.status(), reply.headers(), reply.body(), returned), Lens[].class);
      for (int index = 0; index < chunk.size(); index++) {
        Lens lens = created[index];
        String identifier = str(chunk.get(index), "identifier", "");
        if (lens == null || !identifier.equals(lens.getIdentifier()))
          throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "Expected lens \"" + identifier + "\" at position " + index);
        lensCache.ensured.entrySet().removeIf(cached -> identifier.equals(cached.getValue().getIdentifier()));
        lensCache.ensured.put(lensCacheKey(chunk.get(index)), lens);
      }
    }
  }

  // ------------------------------------------------------------------ Webhooks

  /**
   * Creates the {@link #WEBHOOK_SIGNATURE_HEADER} value for a body, for tests. Arguments follow the
   * JavaScript SDK's order.
   *
   * @param secret the webhook signing secret
   * @param timestamp Unix seconds, as sent in {@link #WEBHOOK_TIMESTAMP_HEADER}
   * @param body the exact raw body
   * @return {@code v1=<hex>}
   */
  public static String createWebhookSignatureHeader(String secret, String timestamp, byte[] body) {
    return "v1=" + HexFormat.of().formatHex(webhookMac(secret, timestamp, body));
  }

  /**
   * @param secret the webhook signing secret
   * @param timestamp Unix seconds
   * @param body the raw body, encoded as UTF-8
   * @return {@code v1=<hex>}
   */
  public static String createWebhookSignatureHeader(String secret, String timestamp, String body) {
    return createWebhookSignatureHeader(secret, timestamp, body.getBytes(StandardCharsets.UTF_8));
  }

  /**
   * The headers of one signed delivery of a payload, as CalmLens sends them, for testing a webhook
   * handler. Pass the current time: handlers reject deliveries more than five minutes old.
   *
   * @param secret the webhook signing secret
   * @param payload the exact raw payload
   * @param deliveryId the {@link #WEBHOOK_DELIVERY_HEADER} value
   * @param timestampSeconds Unix seconds, such as {@code Instant.now().getEpochSecond()}
   * @return {@code content-type} and the delivery, timestamp and signature headers
   */
  public static Map<String, String> createWebhookHeaders(String secret, String payload, String deliveryId, long timestampSeconds) {
    String timestamp = Long.toString(timestampSeconds);
    Map<String, String> headers = new LinkedHashMap<>();
    headers.put("content-type", "application/json");
    headers.put(WEBHOOK_DELIVERY_HEADER, deliveryId);
    headers.put(WEBHOOK_TIMESTAMP_HEADER, timestamp);
    headers.put(WEBHOOK_SIGNATURE_HEADER, createWebhookSignatureHeader(secret, timestamp, payload));
    return java.util.Collections.unmodifiableMap(headers);
  }

  /**
   * The JSON body of the webhook delivery for an event from {@code events.list}: the event in the
   * same shape. Fields that are not part of that shape are left out.
   *
   * @param event the event
   * @return its delivery payload
   */
  public static WebhookEventPayload toWebhookEventPayload(Event event) {
    // From the event as received, so fact fields this SDK version does not model are kept.
    JsonObject json = event.getRawJsonObject();
    JsonObject payload = new JsonObject();
    for (String key : List.of("id", "projectId", "actor", "type", "severity", "title", "description", "resource"))
      // A delivery's actor is optional: one the event lacks stays out.
      if (!key.equals("actor") || json.has(key)) payload.add(key, json.has(key) ? json.get(key) : JsonNull.INSTANCE);
    payload.add("facts", json.has("facts") ? json.get("facts") : new JsonArray());
    payload.add("createdAt", json.get("createdAt"));
    return Json.GSON.fromJson(payload, WebhookEventPayload.class);
  }

  /**
   * Whether an event is a test send from the portal or API: its facts include {@code { key: "test",
   * value: true }}. Other values, keys in another case and missing facts are not.
   *
   * @param event a parsed delivery
   * @return whether it is a test send
   */
  public static boolean isTestWebhookEvent(WebhookEventPayload event) {
    return event != null && isTestFacts(event.getFacts());
  }

  /**
   * @param event an event from {@code events.list}
   * @return whether it is a test send
   */
  public static boolean isTestWebhookEvent(Event event) { return event != null && isTestFacts(event.getFacts()); }

  /**
   * The value of one of an event's facts, by key, such as {@code flagged-categories} on {@code
   * asset.blocked}, or null when the event doesn't carry it (or carries it with a null value). A
   * key the event repeats gives its first value. The fact's {@code url}, when it has one, is on the
   * fact in {@code facts()}.
   *
   * @param event a parsed delivery
   * @param key the fact key
   * @return the fact's value, or null
   */
  public static Object getEventFact(WebhookEventPayload event, String key) { return event == null ? null : factValue(event.getFacts(), key); }

  /**
   * @param event an event from {@code events.list}
   * @param key the fact key
   * @return the fact's value, or null
   */
  public static Object getEventFact(Event event, String key) { return event == null ? null : factValue(event.getFacts(), key); }

  /**
   * An event's facts as values by key, in the event's order, such as {@code {"flagged-categories":
   * ["hate"]}}. A key the event repeats keeps its first value, as {@link
   * #getEventFact(WebhookEventPayload, String)} reads it; a null value is kept.
   *
   * @param event a parsed delivery
   * @return the values by key, unmodifiable
   */
  public static Map<String, Object> getEventFacts(WebhookEventPayload event) { return factValues(event == null ? null : event.getFacts()); }

  /**
   * @param event an event from {@code events.list}
   * @return the values by key, unmodifiable
   */
  public static Map<String, Object> getEventFacts(Event event) { return factValues(event == null ? null : event.getFacts()); }

  private static Object factValue(List<EventFact> facts, String key) {
    if (facts != null) for (EventFact fact : facts) if (fact != null && Objects.equals(fact.getKey(), key)) return fact.getValue();
    return null;
  }

  private static Map<String, Object> factValues(List<EventFact> facts) {
    Map<String, Object> values = new LinkedHashMap<>();
    if (facts != null) for (EventFact fact : facts) if (fact != null && !values.containsKey(fact.getKey())) values.put(fact.getKey(), fact.getValue());
    return Collections.unmodifiableMap(values);
  }

  /**
   * Whether to apply an event after {@code lastSequence}, the highest {@code resource.sequence} you
   * have applied for its resource (null when none). Deliveries can arrive out of order: an event
   * about a resource is newer only with a higher sequence, so a retried or repeated delivery of an
   * earlier one returns false. Events about no resource have no sequence and are always new. Store
   * the highest {@code resource.sequence} applied per {@code resource.id} and ignore events this
   * returns false for.
   *
   * @param event a parsed delivery
   * @param lastSequence the highest {@code resource.sequence} applied for the event's resource, or null
   * @return whether the event is newer than what you have applied
   */
  public static boolean isNewerEvent(WebhookEventPayload event, Long lastSequence) {
    return isNewerSequence(event.getResource().map(EventResource::getSequence).orElse(null), lastSequence);
  }

  /**
   * @param event an event from {@code events.list}
   * @param lastSequence the highest {@code resource.sequence} applied for the event's resource, or null
   * @return whether the event is newer than what you have applied
   */
  public static boolean isNewerEvent(Event event, Long lastSequence) {
    return isNewerSequence(event.getResource().map(EventResource::getSequence).orElse(null), lastSequence);
  }

  private static boolean isNewerSequence(Long sequence, Long lastSequence) {
    return sequence == null || lastSequence == null || sequence > lastSequence;
  }

  private static boolean isTestFacts(List<EventFact> facts) {
    return facts != null && facts.stream().anyMatch(fact -> fact != null && "test".equals(fact.getKey()) && Boolean.TRUE.equals(fact.getValue()));
  }

  private static byte[] webhookMac(String secret, String timestamp, byte[] body) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      mac.update((timestamp + ".").getBytes(StandardCharsets.UTF_8));
      return mac.doFinal(body);
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException("HmacSHA256 is unavailable", e);
    }
  }

  /**
   * Verifies a delivery against the current time with {@link #WEBHOOK_SIGNATURE_TOLERANCE_SECONDS}.
   * Pass the exact raw request body: bytes as received, never a re-serialized object.
   *
   * @param payload the raw request body
   * @param signature the {@link #WEBHOOK_SIGNATURE_HEADER} value
   * @param timestamp the {@link #WEBHOOK_TIMESTAMP_HEADER} value
   * @param secret the webhook signing secret
   * @return whether the delivery is authentic and fresh; false for anything missing or malformed
   */
  public static boolean verifyWebhookSignature(byte[] payload, String signature, String timestamp, String secret) {
    return verifyWebhookSignature(payload, signature, timestamp, secret, System.currentTimeMillis() / 1000, WEBHOOK_SIGNATURE_TOLERANCE_SECONDS);
  }

  /**
   * Verifies a body held as text. Prefer the {@code byte[]} overload in servers: decoding bytes that
   * are not valid UTF-8 changes them.
   *
   * @param payload the raw request body
   * @param signature the signature header value
   * @param timestamp the timestamp header value
   * @param secret the webhook signing secret
   * @return whether the delivery is authentic and fresh
   */
  public static boolean verifyWebhookSignature(String payload, String signature, String timestamp, String secret) {
    return payload != null && verifyWebhookSignature(payload.getBytes(StandardCharsets.UTF_8), signature, timestamp, secret);
  }

  /**
   * @param payload the raw request body
   * @param signature the signature header value
   * @param timestamp the timestamp header value
   * @param secret the webhook signing secret
   * @param nowSeconds the current Unix time in seconds
   * @param toleranceSeconds the largest accepted clock distance
   * @return whether the delivery is authentic and fresh
   */
  public static boolean verifyWebhookSignature(String payload, String signature, String timestamp, String secret, long nowSeconds, long toleranceSeconds) {
    return payload != null && verifyWebhookSignature(payload.getBytes(StandardCharsets.UTF_8), signature, timestamp, secret, nowSeconds, toleranceSeconds);
  }

  /**
   * @param payload the raw request body
   * @param signature the signature header value
   * @param timestamp the timestamp header value
   * @param secret the webhook signing secret
   * @param nowSeconds the current Unix time in seconds
   * @param toleranceSeconds the largest accepted clock distance
   * @return whether the delivery is authentic and fresh
   */
  public static boolean verifyWebhookSignature(byte[] payload, String signature, String timestamp, String secret, long nowSeconds, long toleranceSeconds) {
    if (payload == null || secret == null || secret.isEmpty() || signature == null || signature.isEmpty() || timestamp == null) return false;
    String time = timestamp.strip();
    if (!time.matches("[0-9]+")) return false;
    // Timestamps too large for a long are further than any tolerance from now.
    String digits = time.replaceFirst("^0+(?=.)", "");
    if (digits.length() > 18 || Math.abs(nowSeconds - Long.parseLong(digits)) > toleranceSeconds) return false;
    byte[] expected = HexFormat.of().formatHex(webhookMac(secret, time, payload)).getBytes(StandardCharsets.UTF_8);
    boolean matched = false;
    for (String part : signature.split(",")) {
      String candidate = part.strip();
      if (candidate.startsWith("v1="))
        matched |= MessageDigest.isEqual(expected, candidate.substring(3).toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8));
    }
    return matched;
  }

  /**
   * Verifies a delivery from its request headers against the current time with {@link
   * #WEBHOOK_SIGNATURE_TOLERANCE_SECONDS}. Header names match in any case, and a header repeated in
   * the request (a list value) is joined with commas, so a signature list split across headers
   * verifies.
   *
   * <pre>{@code
   * boolean ok = CalmLensServerClient.verifyWebhookRequest(request.headers().map(), rawBody, secret);
   * }</pre>
   *
   * @param headers the request headers: names to a {@code String} or a collection of strings
   * @param payload the exact raw request body
   * @param secret the webhook signing secret
   * @return whether the delivery is authentic and fresh
   */
  public static boolean verifyWebhookRequest(Map<String, ?> headers, byte[] payload, String secret) {
    return verifyWebhookRequest(headers, payload, secret, System.currentTimeMillis() / 1000, WEBHOOK_SIGNATURE_TOLERANCE_SECONDS);
  }

  /**
   * @param headers the request headers: names to a {@code String} or a collection of strings
   * @param payload the exact raw request body
   * @param secret the webhook signing secret
   * @param nowSeconds the current Unix time in seconds
   * @param toleranceSeconds the largest accepted clock distance
   * @return whether the delivery is authentic and fresh
   */
  public static boolean verifyWebhookRequest(Map<String, ?> headers, byte[] payload, String secret, long nowSeconds, long toleranceSeconds) {
    return verifyWebhookSignature(payload, webhookHeader(headers, WEBHOOK_SIGNATURE_HEADER), webhookHeader(headers, WEBHOOK_TIMESTAMP_HEADER),
        secret, nowSeconds, toleranceSeconds);
  }

  /**
   * @param headers the request headers: names to a {@code String} or a collection of strings
   * @param payload the raw request body, encoded as UTF-8
   * @param secret the webhook signing secret
   * @param nowSeconds the current Unix time in seconds
   * @param toleranceSeconds the largest accepted clock distance
   * @return whether the delivery is authentic and fresh
   */
  public static boolean verifyWebhookRequest(Map<String, ?> headers, String payload, String secret, long nowSeconds, long toleranceSeconds) {
    return payload != null && verifyWebhookRequest(headers, payload.getBytes(StandardCharsets.UTF_8), secret, nowSeconds, toleranceSeconds);
  }

  /**
   * Verifies a delivery from its request headers, then parses it; see {@link
   * #verifyWebhookRequest(Map, byte[], String)} and {@link #parseWebhookEvent(byte[], String, String, String)}.
   *
   * @param headers the request headers: names to a {@code String} or a collection of strings
   * @param payload the exact raw request body
   * @param secret the webhook signing secret
   * @return the delivery
   */
  public static WebhookEventPayload parseWebhookRequest(Map<String, ?> headers, byte[] payload, String secret) {
    return parseWebhookRequest(headers, payload, secret, System.currentTimeMillis() / 1000, WEBHOOK_SIGNATURE_TOLERANCE_SECONDS);
  }

  /**
   * @param headers the request headers: names to a {@code String} or a collection of strings
   * @param payload the exact raw request body
   * @param secret the webhook signing secret
   * @param nowSeconds the current Unix time in seconds
   * @param toleranceSeconds the largest accepted clock distance
   * @return the delivery
   */
  public static WebhookEventPayload parseWebhookRequest(Map<String, ?> headers, byte[] payload, String secret, long nowSeconds, long toleranceSeconds) {
    return parseWebhookEvent(payload, webhookHeader(headers, WEBHOOK_SIGNATURE_HEADER), webhookHeader(headers, WEBHOOK_TIMESTAMP_HEADER),
        secret, nowSeconds, toleranceSeconds);
  }

  /** A header's value by case-insensitive name, repeated values joined with commas, or null. */
  private static String webhookHeader(Map<String, ?> headers, String name) {
    if (headers == null) return null;
    List<String> values = new ArrayList<>();
    for (var entry : headers.entrySet()) {
      if (entry.getKey() == null || !entry.getKey().equalsIgnoreCase(name) || entry.getValue() == null) continue;
      if (entry.getValue() instanceof java.util.Collection<?> list) list.forEach(item -> { if (item != null) values.add(item.toString()); });
      else if (entry.getValue() instanceof String[] array) values.addAll(java.util.Arrays.asList(array));
      else values.add(entry.getValue().toString());
    }
    return values.isEmpty() ? null : String.join(",", values);
  }

  /**
   * Verifies a delivery, then parses it, like the JavaScript SDK's {@code parseWebhookEvent}. Use
   * this in webhook handlers, with the exact raw request body.
   *
   * <pre>{@code
   * WebhookEventPayload event = CalmLensServerClient.parseWebhookEvent(rawBody,
   *     request.getHeader(CalmLensServerClient.WEBHOOK_SIGNATURE_HEADER),
   *     request.getHeader(CalmLensServerClient.WEBHOOK_TIMESTAMP_HEADER), secret);
   * }</pre>
   *
   * <p>Event types and fact keys added to CalmLens after this SDK version are returned as they are,
   * so keep a default branch when you switch on {@code type()}.
   *
   * @param payload the exact raw request body
   * @param signature the {@link #WEBHOOK_SIGNATURE_HEADER} value
   * @param timestamp the {@link #WEBHOOK_TIMESTAMP_HEADER} value
   * @param secret the webhook signing secret
   * @return the delivery
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_WEBHOOK_SIGNATURE} when the signature or
   *     timestamp does not verify (respond 401), {@link ErrorCodes#SDK_INVALID_WEBHOOK_PAYLOAD} when a
   *     verified body is not a webhook event
   */
  public static WebhookEventPayload parseWebhookEvent(byte[] payload, String signature, String timestamp, String secret) {
    return parseWebhookEvent(payload, signature, timestamp, secret, System.currentTimeMillis() / 1000, WEBHOOK_SIGNATURE_TOLERANCE_SECONDS);
  }

  /**
   * @param payload the exact raw request body
   * @param signature the signature header value
   * @param timestamp the timestamp header value
   * @param secret the webhook signing secret
   * @param nowSeconds the current Unix time in seconds
   * @param toleranceSeconds the largest accepted clock distance
   * @return the delivery
   */
  public static WebhookEventPayload parseWebhookEvent(byte[] payload, String signature, String timestamp, String secret, long nowSeconds, long toleranceSeconds) {
    if (!verifyWebhookSignature(payload, signature, timestamp, secret, nowSeconds, toleranceSeconds))
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_WEBHOOK_SIGNATURE, "Webhook signature or timestamp did not verify");
    return readWebhookEvent(new String(payload, StandardCharsets.UTF_8));
  }

  /**
   * Verifies and parses a body held as text. Prefer the {@code byte[]} overload in servers.
   *
   * @param payload the raw request body as text
   * @param signature the signature header value
   * @param timestamp the timestamp header value
   * @param secret the webhook signing secret
   * @return the delivery
   */
  public static WebhookEventPayload parseWebhookEvent(String payload, String signature, String timestamp, String secret) {
    if (payload == null) throw CalmLensException.of(ErrorCodes.SDK_INVALID_WEBHOOK_SIGNATURE, "Webhook body is required");
    return parseWebhookEvent(payload.getBytes(StandardCharsets.UTF_8), signature, timestamp, secret);
  }

  /**
   * Reads a verified body like the API's receiver schema: a JSON object with string {@code id},
   * {@code type} and {@code projectId} and a numeric {@code createdAt}; the other known fields, when
   * present, have the API's types. Unknown fields are kept in {@code json()}.
   */
  static WebhookEventPayload readWebhookEvent(String payload) {
    JsonElement json;
    try {
      json = payload == null ? null : Json.GSON.fromJson(payload, JsonElement.class);
    } catch (JsonParseException | IllegalStateException cause) {
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_WEBHOOK_PAYLOAD, "Webhook body is not JSON", cause);
    }
    if (json == null || !isWebhookEvent(json))
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_WEBHOOK_PAYLOAD, "Webhook body is not a CalmLens event");
    try {
      return Json.GSON.fromJson(json, WebhookEventPayload.class);
    } catch (JsonParseException | IllegalStateException | IllegalArgumentException cause) {
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_WEBHOOK_PAYLOAD, "Webhook body is not a CalmLens event", cause);
    }
  }

  private static boolean isString(JsonElement value) { return value instanceof JsonPrimitive primitive && primitive.isString(); }

  /** Absent, or a string (or, when {@code nullable}, JSON null). */
  private static boolean optionalString(JsonObject object, String key, boolean nullable) {
    JsonElement value = object.get(key);
    return value == null || nullable && value.isJsonNull() || isString(value);
  }

  private static boolean isWebhookEvent(JsonElement json) {
    if (!(json instanceof JsonObject event) || !isString(event.get("id")) || !isString(event.get("type")) || !isString(event.get("projectId"))
        || !(event.get("createdAt") instanceof JsonPrimitive createdAt && createdAt.isNumber()))
      return false;
    if (!optionalString(event, "severity", false) || !optionalString(event, "title", false)
        || !optionalString(event, "description", true)) return false;
    // A resource kind this SDK version doesn't know still parses, as EventResourceKind.UNKNOWN.
    JsonElement resource = event.get("resource");
    if (resource != null && !resource.isJsonNull()
        && !(resource instanceof JsonObject object && isString(object.get("kind")) && isString(object.get("id"))
            && object.get("sequence") instanceof JsonPrimitive sequence && sequence.isNumber())) return false;
    JsonElement facts = event.get("facts");
    if (facts == null) return true;
    if (!(facts instanceof JsonArray list)) return false;
    for (JsonElement fact : list)
      if (!(fact instanceof JsonObject item) || !isString(item.get("key")) || !item.has("value") || !optionalString(item, "url", false)) return false;
    return true;
  }
}
