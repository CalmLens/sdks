package com.calmlens.app;

import com.calmlens.ErrorCodes;
import com.calmlens.Transport;
import com.calmlens.exception.CalmLensException;
import com.calmlens.internal.CdnUrls;
import com.calmlens.internal.Json;
import com.calmlens.params.CdnRequestParams;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The CalmLens client for Android and other apps. It uploads through an uploader, with a client
 * token from your server when the uploader requires one, and never holds an API key: API keys
 * belong on your server, in {@link com.calmlens.CalmLensServerClient}. It uploads ({@link #create},
 * {@link #classify}), checks its own uploads ({@link #retrieve}), reads the project's theme and builds
 * public CDN URLs. Every method blocks, so call it off the main thread, and throws {@link
 * CalmLensException} on failure.
 *
 * <pre>{@code
 * WebViewHumanCheck webCheck = new WebViewHumanCheck(); // render HumanCheckHost(webCheck) in Compose
 * CalmLensAppClient client = CalmLensAppClient.builder("upl_…")
 *     .getToken(() -> myServer.fetchClientToken())
 *     .humanCheck(webCheck)
 *     .build();
 * UploadedAsset asset = client.classify(AppUpload.ofBytes("photo.jpg", "image/jpeg", bytes));
 * }</pre>
 */
public final class CalmLensAppClient {
  /** The smallest part an upload in parts may use: 5 MiB. */
  public static final long MIN_PART_SIZE_BYTES = 5L * 1024 * 1024;
  /**
   * Files larger than this go in parts unless the builder says otherwise: 8 MiB, below the API's
   * 10 MiB limit for an image sent in one request.
   */
  public static final long DEFAULT_PART_SIZE_BYTES = 8L * 1024 * 1024;
  static final String HUMAN_PASS_HEADER = "x-calmlens-human-pass";
  static final String TURNSTILE_HEADER = "x-turnstile-token";
  static final String HUMAN_CHECK_REQUIRED = "human-check/required";

  private static final int MAX_INTERRUPTED_UPLOADS = 1000;

  /** Human passes by API base URL and uploader, shared by every client in the app until they expire. */
  private static final Map<String, HumanPass> PASSES = new ConcurrentHashMap<>();

  private static final class InterruptedUploads {
    private final Map<String, Boolean> keys = new java.util.LinkedHashMap<>(16, 0.75f, true) {
      @Override protected boolean removeEldestEntry(Map.Entry<String, Boolean> eldest) { return size() > MAX_INTERRUPTED_UPLOADS; }
    };

    synchronized void add(String key) { keys.put(key, Boolean.TRUE); }

    synchronized boolean contains(String key) { return keys.containsKey(key); }

    synchronized void remove(String key) { keys.remove(key); }
  }

  private final String uploaderId;
  private final String staticToken;
  private final UploadTokenProvider tokens;
  private volatile String projectId;
  private final String cdnBaseUrl;
  private final long partSizeBytes;
  private final Duration uploadTimeout;
  private final HumanCheck humanCheck;
  private final AppConnection connection;
  /** The token each upload started with, for its parts and status checks. */
  private final Map<String, String> uploadTokens = new ConcurrentHashMap<>();
  private final InterruptedUploads interruptedUploads = new InterruptedUploads();

  /** Supplies a new client token from your server for each upload. */
  @FunctionalInterface
  public interface UploadTokenProvider {
    /**
     * @return a token your server signed with {@code clientTokens.sign}
     * @throws Exception when it can't be fetched; the upload fails with it as the cause
     */
    String get() throws Exception;
  }

  private CalmLensAppClient(Builder b) {
    if (b.uploaderId == null || b.uploaderId.trim().isEmpty()) throw AppConnection.config("uploaderId is required");
    if (b.partSizeBytes < MIN_PART_SIZE_BYTES) throw AppConnection.config("partSizeBytes must be at least 5 MiB");
    if (b.maxRetries < 0 || b.maxRetries > 10) throw AppConnection.config("maxRetries must be between 0 and 10");
    this.uploaderId = b.uploaderId;
    this.staticToken = b.token;
    this.projectId = b.projectId;
    this.cdnBaseUrl = AppConnection.trimBase(b.cdnBaseUrl == null ? AppConnection.DEFAULT_CDN_BASE_URL : b.cdnBaseUrl, "cdnBaseUrl");
    this.partSizeBytes = b.partSizeBytes;
    this.uploadTimeout = b.uploadTimeout;
    this.humanCheck = b.humanCheck;
    this.connection = new AppConnection(b.baseUrl, b.transport, b.timeout, b.maxRetries, b.sleeper);
    if (b.tokens != null) {
      this.tokens = b.tokens;
    } else if (b.tokenUrl != null && !b.tokenUrl.trim().isEmpty()) {
      String url = b.tokenUrl;
      this.tokens = () -> AppConnection.fetchTokenFromUrl(this.connection.transport, this.connection.timeout, url, resolvedProjectId(null));
    } else {
      this.tokens = null;
    }
  }

  /**
   * @param uploaderId the uploader to upload through, from the portal
   * @return a builder
   */
  public static Builder builder(String uploaderId) { return new Builder(uploaderId); }

  /** @return the uploader this client uploads through */
  public String uploaderId() { return uploaderId; }

  /** @return the API base URL */
  public String baseUrl() { return connection.baseUrl; }

  /** @return the CDN base URL */
  public String cdnBaseUrl() { return cdnBaseUrl; }

  @Override public String toString() { return "CalmLensAppClient[uploaderId=" + uploaderId + ", baseUrl=" + connection.baseUrl + "]"; }

  private String uploadsPath() { return "/uploaders/" + CdnUrls.encodeComponent(uploaderId) + "/assets"; }

  private String resolvedProjectId(String override) {
    if (override != null && !override.trim().isEmpty()) return override;
    if (projectId != null && !projectId.trim().isEmpty()) return projectId;
    return AppConnection.decodeTokenProjectId(staticToken);
  }

  /**
   * The theme of the uploader's project, so the app's upload views can look like the project.
   *
   * @return the theme
   */
  public UploaderTheme getTheme() {
    String project = resolvedProjectId(null);
    if (project == null || project.trim().isEmpty()) {
      throw AppConnection.config("projectId (or a static clct_ token) is required to read the project theme");
    }
    JsonObject data = connection.json("GET", "/projects/" + CdnUrls.encodeComponent(project) + "/theme", null, Map.of(), true);
    return UploaderTheme.from(JsonValues.object(data, "theme"));
  }

  /**
   * Uploads a file and returns without waiting for its moderation decision.
   *
   * @param upload the file
   * @return the upload, usually still processing
   */
  public UploadedAsset create(AppUpload upload) { return create(upload, null); }

  /**
   * Uploads a file and returns without waiting for its moderation decision.
   *
   * @param upload the file
   * @param onProgress receives byte-level upload progress, or {@code null}
   * @return the upload, usually still processing
   */
  public UploadedAsset create(AppUpload upload, UploadProgressListener onProgress) { return submit(upload, false, onProgress); }

  /**
   * Uploads a file and waits for its moderation decision.
   *
   * @param upload the file
   * @return the upload, processed
   */
  public UploadedAsset classify(AppUpload upload) { return classify(upload, null); }

  /**
   * Uploads a file and waits for its moderation decision.
   *
   * @param upload the file
   * @param onProgress receives byte-level upload progress, or {@code null}
   * @return the upload, processed
   */
  public UploadedAsset classify(AppUpload upload, UploadProgressListener onProgress) { return submit(upload, true, onProgress); }

  /**
   * Checks an upload this client made. {@link UploadedAsset#decision()} is set when the uploader
   * reveals decisions.
   *
   * @param assetId the upload's asset ID
   * @return its current state
   */
  public UploadedAsset retrieve(String assetId) {
    String path = uploadsPath() + "/" + CdnUrls.id(assetId);
    return UploadedAsset.from(connection.json("GET", path, null, authHeaders(uploadTokens.get(assetId)), true));
  }

  /**
   * Builds a public asset's CDN URL without a request: the URL of its {@code resource} ({@code
   * rendered} unless one is set), with its lens or transform and the viewer claims. The project is
   * the builder's {@code projectId} unless the params name one. Private assets need a URL your
   * server signs.
   *
   * @param params the asset, resource, selector and viewer claims
   * @return the URL
   */
  public String getAssetUrl(CdnRequestParams params) {
    Objects.requireNonNull(params, "params");
    JsonElement tree = Json.GSON.toJsonTree(params);
    JsonObject o = tree.getAsJsonObject();
    String project = o.has("projectId") && !o.get("projectId").isJsonNull() ? o.get("projectId").getAsString() : resolvedProjectId(null);
    if (project == null) throw AppConnection.argument("Pass projectId, here or in the client's builder");
    return CdnUrls.assetUrl(cdnBaseUrl, project, o, params.getTransform().orElse(null));
  }

  // ---------------------------------------------------------------- Uploads

  private String newToken() {
    if (tokens == null) {
      if (staticToken != null && staticToken.trim().isEmpty()) throw AppConnection.config("The upload token cannot be empty");
      return staticToken;
    }
    String token;
    try {
      token = tokens.get();
    } catch (CalmLensException e) {
      throw e;
    } catch (Exception e) {
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_CONFIG, "The upload token couldn't be fetched", e);
    }
    if (token == null || token.trim().isEmpty()) throw AppConnection.config("The upload token provider returned no token");
    return token;
  }

  private static Map<String, String> authHeaders(String token) {
    return token == null ? Map.of() : Map.of("Authorization", "Bearer " + token);
  }

  private String passKey(String project) {
    return connection.baseUrl + " " + (project != null && !project.trim().isEmpty() ? project : uploaderId);
  }

  private Map<String, String> passHeaders(String project) {
    HumanPass pass = PASSES.get(passKey(project));
    return pass != null && pass.expiresAt() > System.currentTimeMillis() ? Map.of(HUMAN_PASS_HEADER, pass.pass()) : Map.of();
  }

  /** A request that the project's human check may refuse: runs the check, gets a pass and tries once more. */
  private interface Start { JsonObject send(Map<String, String> passHeaders); }

  private JsonObject withHumanPass(Start start) {
    try {
      return start.send(passHeaders(resolvedProjectId(null)));
    } catch (CalmLensException refusal) {
      if (humanCheck == null || !HUMAN_CHECK_REQUIRED.equals(refusal.getCode())) throw refusal;
      String refusalProjectId = refusal.getDetails().get("projectId") instanceof String s ? s : null;
      String project = resolvedProjectId(refusalProjectId);
      if (project == null || project.trim().isEmpty()) throw AppConnection.config("projectId is required for human check");
      if (this.projectId == null) this.projectId = project;
      HumanCheck.Required required = new HumanCheck.Required(
          String.valueOf(refusal.getDetails().getOrDefault("mode", "invisible")),
          String.valueOf(refusal.getDetails().getOrDefault("action", "upload")));
      // One check at a time per project: uploads refused together share its pass.
      synchronized (PASSES) {
        if (passHeaders(project).isEmpty()) PASSES.put(passKey(project), exchange(humanCheck, required, refusal,
            "/projects/" + CdnUrls.encodeComponent(project) + "/human-check", Map.of(), connection));
      }
      return start.send(passHeaders(project));
    }
  }

  /** Runs the check and exchanges its token for a pass at {@code path}. */
  static HumanPass exchange(HumanCheck check, HumanCheck.Required required, CalmLensException refusal, String path,
      Map<String, String> headers, AppConnection connection) {
    String token;
    try {
      token = check.run(required);
    } catch (CalmLensException e) {
      throw e;
    } catch (Exception e) {
      throw CalmLensException.of(HUMAN_CHECK_REQUIRED, "The human check didn't finish", refusal.getDetails(), refusal.getStatus(),
          null, refusal.getRequestId().orElse(null), refusal.getTraceId().orElse(null), null, e);
    }
    Map<String, String> sent = new LinkedHashMap<>(headers);
    if (token != null && !token.isEmpty()) sent.put(TURNSTILE_HEADER, token);
    JsonObject body = new JsonObject();
    body.addProperty("action", required.action());
    return HumanPass.from(connection.json("POST", path, body, sent, false));
  }

  private UploadedAsset submit(AppUpload upload, boolean wait, UploadProgressListener onProgress) {
    Objects.requireNonNull(upload, "upload");
    String token = newToken();
    // A start the human check refused is sent again as a new request, with a new key, unless the
    // caller chose the key.
    java.util.function.Supplier<String> newKey = () -> upload.idempotencyKey() != null ? upload.idempotencyKey() : AppConnection.newIdempotencyKey();
    Map<String, String> auth = authHeaders(token);
    JsonObject fields = new JsonObject();
    fields.addProperty("name", upload.name());
    long total = upload.size();
    ProgressReporter reporter = onProgress == null ? null : new ProgressReporter(total, onProgress);
    UploadedAsset uploaded;
    if (upload.text() != null) {
      if (reporter != null) reporter.emit(0);
      JsonObject body = fields.deepCopy();
      JsonObject content = new JsonObject();
      content.addProperty("plainText", upload.text());
      content.addProperty("type", "text/plain");
      body.add("content", content);
      uploaded = UploadedAsset.from(withHumanPass(pass -> {
        Map<String, String> headers = new LinkedHashMap<>(auth);
        headers.putAll(pass);
        headers.put("Idempotency-Key", newKey.get());
        return connection.json("POST", uploadsPath() + "?wait=" + wait, body, headers, true);
      }));
      if (reporter != null) reporter.emit(total);
    } else if (upload.body().length() > partSizeBytes) {
      uploaded = submitInParts(upload, fields, wait, newKey, auth, token, reporter);
    } else {
      String query = "?wait=" + wait + "&contentType=" + CdnUrls.encodeComponent(upload.contentType()) + "&sizeInBytes=" + upload.size();
      Transport.Body body = reporter == null ? upload.body() : reporter.track(upload.body(), 0, total);
      uploaded = UploadedAsset.from(withHumanPass(pass -> sendForm(uploadsPath() + query, fields, upload.contentType(), body,
          "content", newKey.get(), merge(auth, pass))));
    }
    if (token != null) uploadTokens.put(uploaded.id(), token);
    return uploaded;
  }

  private static Map<String, String> merge(Map<String, String> a, Map<String, String> b) {
    Map<String, String> out = new LinkedHashMap<>(a);
    out.putAll(b);
    return out;
  }

  /** An upload form: the asset's fields as the JSON {@code options} part, then the bytes as the {@code file} part. */
  private JsonObject sendForm(String path, JsonObject fields, String contentType, Transport.Body file, String kind, String key,
      Map<String, String> headers) {
    return sendFormReply(path, fields, contentType, file, kind, key, headers).json();
  }

  private AppConnection.Reply sendFormReply(String path, JsonObject fields, String contentType, Transport.Body file, String kind, String key,
      Map<String, String> headers) {
    String boundary = "calmlens-" + AppConnection.newIdempotencyKey();
    byte[] head = ("--" + boundary + "\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n"
        + fields + "\r\n--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"\r\nContent-Type: " + contentType
        + "\r\n\r\n").getBytes(StandardCharsets.UTF_8);
    byte[] tail = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);
    Map<String, String> sent = new LinkedHashMap<>(headers);
    sent.put("Content-Type", "multipart/form-data; boundary=" + boundary);
    sent.put("X-CalmLens-Upload", kind);
    sent.put("Idempotency-Key", key);
    return uploadConnection().sendReply("POST", connection.baseUrl + path, sent, Transport.Body.framed(head, file, tail), true);
  }

  private AppConnection uploadConnection() {
    return new AppConnection(connection.baseUrl, connection.transport, uploadTimeout, connection.maxRetries, null);
  }

  private static String resumeKey(String explicitKey, String token) {
    return token == null ? explicitKey : token + "\0" + explicitKey;
  }

  /**
   * Sends a file larger than the part size in parts: the first with the upload's fields, the rest
   * to the upload's part path, each with its own idempotency key ({@code <key>:part-<n>}). When an
   * earlier call on this client with the same explicit key and token failed after starting, the
   * call first asks which parts the API has ({@code Idempotency-Replay-Only: true}) with an empty
   * file and sends only the missing parts.
   */
  private UploadedAsset submitInParts(AppUpload upload, JsonObject fields, boolean wait, java.util.function.Supplier<String> newKey,
      Map<String, String> auth, String token, ProgressReporter reporter) {
    Transport.Body body = upload.body();
    if (!body.replayable()) throw AppConnection.argument("Files larger than the part size need a byte, file or reopenable upload");
    long total = body.length();
    int count = (int) ((total + partSizeBytes - 1) / partSizeBytes);
    long firstSize = Math.min(partSizeBytes, total);
    String query = "?wait=" + wait + "&contentType=" + CdnUrls.encodeComponent(upload.contentType()) + "&sizeInBytes=" + firstSize
        + "&partNumber=1&isFinal=false&totalSizeInBytes=" + total;
    String explicitKey = upload.idempotencyKey();
    String resumeKey = explicitKey == null ? null : resumeKey(explicitKey, token);
    boolean resume = resumeKey != null && interruptedUploads.contains(resumeKey);
    String[] key = new String[1];
    try {
      UploadedAsset existing = null;
      if (resume) {
        key[0] = explicitKey;
        AppConnection.Reply[] probe = new AppConnection.Reply[1];
        withHumanPass(pass -> {
          Map<String, String> probeHeaders = merge(auth, pass);
          probeHeaders.put("Idempotency-Replay-Only", "true");
          probe[0] = sendFormReply(uploadsPath() + query, fields, upload.contentType(), Transport.Body.ofBytes(new byte[0]),
              "part", key[0], probeHeaders);
          return probe[0].json();
        });
        if (probe[0].status() != 204) existing = UploadedAsset.from(probe[0].json());
      }
      UploadedAsset first = existing;
      if (first == null) {
        Transport.Body firstBody = body.slice(0, firstSize);
        if (reporter != null) firstBody = reporter.track(firstBody, 0, firstSize);
        Transport.Body trackedFirst = firstBody;
        first = UploadedAsset.from(withHumanPass(pass -> {
          key[0] = newKey.get();
          return sendForm(uploadsPath() + query, fields, upload.contentType(), trackedFirst, "part", key[0], merge(auth, pass));
        }));
      }
      if (token != null) uploadTokens.put(first.id(), token);
      // The API replays part 1 of an upload it has seen with this key, with the parts it has: a
      // resumed upload carries on after them instead of sending every part again.
      if ("completed".equals(first.uploadStatus())) {
        if (resumeKey != null) interruptedUploads.remove(resumeKey);
        if (reporter != null) reporter.emit(total);
        return first;
      }
      Long received = first.partsReceived();
      int nextPart = received != null && received >= 2 && received < count ? (int) (received + 1) : 2;
      if (existing != null && reporter != null) {
        long storedParts = received != null && received >= 1 ? Math.min(received, count - 1) : 1;
        reporter.emit(Math.min(total, storedParts * partSizeBytes));
      }
      String partPath = uploadsPath() + "/" + CdnUrls.id(first.id()) + "/parts";
      UploadedAsset result = first;
      for (int part = nextPart; part <= count; ) {
        long offset = (part - 1) * partSizeBytes;
        long size = Math.min(partSizeBytes, total - offset);
        boolean isFinal = part == count;
        Map<String, String> headers = new LinkedHashMap<>(auth);
        headers.put("X-CalmLens-Upload", "part");
        headers.put("Content-Type", "application/octet-stream");
        headers.put("Idempotency-Key", key[0] + ":part-" + part);
        Transport.Body partBody = body.slice(offset, size);
        if (reporter != null) partBody = reporter.track(partBody, offset, size);
        try {
          // The wait the upload started with applies when its final part arrives.
          result = UploadedAsset.from(uploadConnection().send("POST", connection.baseUrl + partPath + "?partNumber=" + part + "&isFinal=" + isFinal
              + "&sizeInBytes=" + size, headers, partBody, true));
          part++;
        } catch (CalmLensException e) {
          Object expected = e.getDetails().get("expectedPartNumber");
          // The API already has the parts before `expected`: their responses were lost.
          if ("upload-part/invalid-number".equals(e.getCode()) && expected instanceof Number n && n.intValue() > part && n.intValue() <= count) {
            part = n.intValue();
            continue;
          }
          // The final part already arrived and completed the upload.
          if (isFinal && "upload/not-open".equals(e.getCode())) {
            if (resumeKey != null) interruptedUploads.remove(resumeKey);
            if (reporter != null) reporter.emit(total);
            return retrieve(first.id());
          }
          throw e;
        }
      }
      if (resumeKey != null) interruptedUploads.remove(resumeKey);
      return result;
    } catch (RuntimeException | Error failure) {
      if (resumeKey != null) interruptedUploads.add(resumeKey);
      throw failure;
    }
  }

  /** Tracks cumulative payload bytes across single-request, multi-part, and retried attempts. */
  private static final class ProgressReporter {
    private final long totalBytes;
    private final UploadProgressListener listener;
    private long lastSent = -1L;

    ProgressReporter(long totalBytes, UploadProgressListener listener) {
      this.totalBytes = Math.max(0L, totalBytes);
      this.listener = listener;
    }

    Transport.Body track(Transport.Body body, long baseOffset, long partPayloadBytes) {
      return Transport.Body.observed(body, readInAttempt -> {
        long partRead = Math.min(Math.max(0L, readInAttempt), partPayloadBytes);
        emit(baseOffset + partRead);
      });
    }

    void emit(long bytesSent) {
      long clamped = Math.min(totalBytes, Math.max(0L, bytesSent));
      synchronized (this) {
        if (clamped == lastSent) return;
        lastSent = clamped;
      }
      listener.onProgress(clamped, totalBytes);
    }
  }

  /** Builds a {@link CalmLensAppClient}. */
  public static final class Builder {
    private final String uploaderId;
    private String token;
    private UploadTokenProvider tokens;
    private String tokenUrl;
    private String projectId;
    private String baseUrl;
    private String cdnBaseUrl;
    private Transport transport;
    private Duration timeout = Duration.ofSeconds(30);
    private Duration uploadTimeout = Duration.ofMinutes(10);
    private int maxRetries = 2;
    private long partSizeBytes = DEFAULT_PART_SIZE_BYTES;
    private HumanCheck humanCheck;
    private AppConnection.Sleeper sleeper;

    private Builder(String uploaderId) { this.uploaderId = uploaderId; }

    /**
     * Uses one client token, from your server's {@code clientTokens.sign}, for every upload.
     *
     * @param token the token
     * @return this builder
     */
    public Builder token(String token) { this.token = token; return this; }

    /**
     * Fetches a fresh client token from your server for each upload, as uploaders that require
     * tokens need.
     *
     * @param provider the token source, called on the upload's thread
     * @return this builder
     */
    public Builder getToken(UploadTokenProvider provider) { this.tokens = provider; return this; }

    /**
     * Fetches a fresh client token by {@code POST}ing {@code { "projectId" }} to {@code value} and
     * reading {@code { "token" }}.
     *
     * @param value your server's token endpoint URL
     * @return this builder
     */
    public Builder tokenUrl(String value) { this.tokenUrl = value; return this; }

    /**
     * @param value the project whose public asset URLs {@link #getAssetUrl} builds
     * @return this builder
     */
    public Builder projectId(String value) { this.projectId = value; return this; }

    /**
     * @param value the API base URL; defaults to {@code https://api.calmlens.com/v1}
     * @return this builder
     */
    public Builder baseUrl(String value) { this.baseUrl = value; return this; }

    /**
     * @param value the CDN base URL; defaults to {@code https://cdn.calmlens.com/v1}
     * @return this builder
     */
    public Builder cdnBaseUrl(String value) { this.cdnBaseUrl = value; return this; }

    /**
     * Sends requests through {@code value}. By default the client uses {@code java.net.http} on the
     * JVM and {@link com.calmlens.UrlConnectionTransport} on Android.
     *
     * @param value the transport
     * @return this builder
     */
    public Builder transport(Transport value) { this.transport = value; return this; }

    /**
     * @param value time allowed for each request's response, other than uploads; 30 seconds by default
     * @return this builder
     */
    public Builder timeout(Duration value) { this.timeout = value; return this; }

    /**
     * @param value time allowed for each upload request's response; 10 minutes by default
     * @return this builder
     */
    public Builder uploadTimeout(Duration value) { this.uploadTimeout = value; return this; }

    /**
     * @param value retries of failed requests that are safe to repeat, 0 to 10; 2 by default
     * @return this builder
     */
    public Builder maxRetries(int value) { this.maxRetries = value; return this; }

    /**
     * @param value the size of each part for files larger than it; at least 5 MiB, 8 MiB by default
     * @return this builder
     */
    public Builder partSizeBytes(long value) { this.partSizeBytes = value; return this; }

    /**
     * Runs the project's human check when the uploader's project asks for one. Without it, those uploads
     * fail with {@code human-check/required}.
     *
     * @param value the check
     * @return this builder
     */
    public Builder humanCheck(HumanCheck value) { this.humanCheck = value; return this; }

    Builder sleeper(AppConnection.Sleeper value) { this.sleeper = value; return this; }

    /** @return the client */
    public CalmLensAppClient build() { return new CalmLensAppClient(this); }
  }
}
