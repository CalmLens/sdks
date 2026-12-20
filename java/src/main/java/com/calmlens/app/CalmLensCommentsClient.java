package com.calmlens.app;

import com.calmlens.Transport;
import com.calmlens.exception.CalmLensException;
import com.calmlens.internal.CdnUrls;
import com.google.gson.JsonObject;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

/**
 * A project's comments, as an app reads and writes them for its signed-in reader. Apps sign readers
 * in with a client token their server signs ({@code clientTokens.sign}): the project needs
 * native apps turned on and token sign-in on. It never holds an API key. Every method blocks, so
 * call it off the main thread, and throws {@link CalmLensException} on failure, with the API's
 * code, such as {@code thread/closed}.
 *
 * <pre>{@code
 * CalmLensCommentsClient comments = CalmLensCommentsClient.builder("proj_…").build();
 * comments.signIn(myServer.fetchClientToken());
 * CommentPage page = comments.list("article-1842", null, null);
 * comments.post("article-1842", null, "Great piece!");
 * }</pre>
 */
public final class CalmLensCommentsClient {
  /** Threads counted in one request, as the API allows. */
  public static final int COUNTS_MAX_THREADS = 50;

  private final String projectId;
  private final String namespace;
  private final String base;
  private final AppConnection connection;
  private final HumanCheck humanCheck;
  private volatile String session;
  private volatile HumanPass humanPass;

  private CalmLensCommentsClient(Builder b) {
    if (b.projectId == null || b.projectId.trim().isEmpty()) throw AppConnection.config("projectId is required");
    this.projectId = b.projectId;
    this.namespace = b.namespace;
    this.connection = new AppConnection(b.baseUrl, b.transport, b.timeout, b.maxRetries, b.sleeper);
    // The widget paths start with the API's /v1, which the base URL already has.
    this.base = "/discussions/" + CdnUrls.encodeComponent(projectId);
    this.humanCheck = b.humanCheck;
    this.session = b.session;
  }

  /**
   * @param projectId the project whose comments to read and write
   * @return a builder
   */
  public static Builder builder(String projectId) { return new Builder(projectId); }

  /** @return the project */
  public String projectId() { return projectId; }

  /** @return the API base URL */
  public String baseUrl() { return connection.baseUrl; }

  /** @return whether a reader is signed in */
  public boolean isSignedIn() { return session != null; }

  /** @return the session token, to keep in secure storage, or null */
  public String session() { return session; }

  /**
   * Uses a session kept from an earlier {@link #signIn}, or null to sign out locally.
   *
   * @param value the session token
   */
  public void setSession(String value) { session = value; humanPass = null; }

  @Override public String toString() { return "CalmLensCommentsClient[projectId=" + projectId + ", baseUrl=" + connection.baseUrl + "]"; }

  private Map<String, String> sessionHeaders() {
    String current = session;
    return current == null ? Map.of() : Map.of("Authorization", "Bearer " + current);
  }

  private static String query(List<String[]> params) {
    StringBuilder out = new StringBuilder();
    for (String[] param : params) {
      out.append(out.length() == 0 ? '?' : '&').append(CdnUrls.encodeComponent(param[0])).append('=').append(CdnUrls.encodeComponent(param[1]));
    }
    return out.toString();
  }

  private static String requireText(String value, String name) {
    if (value == null || value.trim().isEmpty()) throw AppConnection.argument(name + " is required");
    return value;
  }

  /**
   * Signs a reader in with an author token your server signed for its signed-in user.
   *
   * @param authorToken a client token ({@code clct_…}) with an {@code author} grant
   * @return the session; {@link #session()} now holds it
   */
  public AuthorSession signIn(String authorToken) {
    JsonObject body = new JsonObject();
    body.addProperty("token", requireText(authorToken, "authorToken"));
    AuthorSession signedIn = AuthorSession.from(connection.json("POST", base + "/sessions/sso", body, Map.of(), false));
    setSession(signedIn.session());
    return signedIn;
  }

  /**
   * Signs the reader out: ends every session they hold on the server, then forgets the session on
   * this device. Does nothing when signed out.
   */
  public void signOut() {
    if (session == null) return;
    try {
      connection.json("DELETE", base + "/sessions/current", null, sessionHeaders(), true);
    } finally {
      setSession(null);
    }
  }

  /**
   * The WebSocket URL of a thread's live connection, which sends {@link CommentLiveMessage}s as
   * comments are published, edited or removed, the count changes and the thread closes or reopens.
   * The Android library's comments view keeps it open while it's shown.
   *
   * @param thread the thread's key
   * @return the {@code wss://} URL
   */
  public String liveUrl(String thread) {
    List<String[]> params = new ArrayList<>();
    params.add(new String[] {"thread", requireText(thread, "thread")});
    if (namespace != null) params.add(new String[] {"namespace", namespace});
    String http = connection.baseUrl + base + "/live" + query(params);
    return (http.startsWith("http://") ? "ws://" : "wss://") + http.substring(http.indexOf("://") + 3);
  }

  /**
   * A page of a thread's comments, or of one comment's replies.
   *
   * @param thread the thread's key, such as your article's ID
   * @param sort {@code newest}, {@code oldest} or {@code top}, or null for the project's default
   * @param cursor the previous page's {@code nextCursor}, or null for the first page
   * @param parentId a comment whose replies to list, or null for the thread
   * @return the page
   */
  public CommentPage list(String thread, String sort, String cursor, String parentId) {
    return list(thread, sort, cursor, parentId, null, false, false);
  }

  /**
   * A page of a thread's comments or reviews, or of one post's replies, with optional review filters.
   */
  public CommentPage list(String thread, String sort, String cursor, String parentId, Integer rating,
      boolean withMedia, boolean verified) {
    List<String[]> params = new ArrayList<>();
    params.add(new String[] {"thread", requireText(thread, "thread")});
    if (namespace != null) params.add(new String[] {"namespace", namespace});
    if (sort != null) params.add(new String[] {"sort", sort});
    if (cursor != null) params.add(new String[] {"cursor", cursor});
    if (parentId != null) params.add(new String[] {"parentId", parentId});
    if (rating != null) {
      if (rating < 1 || rating > 5) throw AppConnection.argument("rating must be between 1 and 5");
      params.add(new String[] {"rating", String.valueOf(rating)});
    }
    if (withMedia) params.add(new String[] {"withMedia", "true"});
    if (verified) params.add(new String[] {"verified", "true"});
    return CommentPage.from(connection.json("GET", base + "/posts" + query(params), null, sessionHeaders(), true));
  }

  /** The first page of a thread, in the project's order. @param thread the thread's key @return the page */
  public CommentPage list(String thread) { return list(thread, null, null, null); }

  /**
   * Posts a comment, or a reply with {@code parentId}. When the project asks for its human check, the
   * client runs it, gets a pass and posts again.
   *
   * @param thread the thread's key; its first comment creates it
   * @param parentId the comment to reply to, or null
   * @param body the text
   * @return the comment with its status: {@code published}, {@code limited}, {@code pending}, or
   *     {@code removed} when moderation refused it
   */
  public Comment post(String thread, String parentId, String body) {
    return post(thread, parentId, body, List.of());
  }

  /** Posts a comment or reply with up to four images or videos, decided together. */
  public Comment post(String thread, String parentId, String body, List<AppUpload> attachments) {
    return post(thread, parentId, body, attachments, null, null);
  }

  /** Posts a comment or reply with optional thread page URL and title, plus up to four attachments. */
  public Comment post(String thread, String parentId, String body, List<AppUpload> attachments, String url, String title) {
    return post(thread, parentId, body, null, null, attachments, url, title);
  }

  /** Posts a comment, review, or reply with optional headline, rating (1–5), attachments, and thread metadata. */
  public Comment post(String thread, String parentId, String body, String reviewTitle, Integer rating,
      List<AppUpload> attachments, String url, String title) {
    JsonObject payload = new JsonObject();
    JsonObject threadJson = new JsonObject();
    threadJson.addProperty("key", requireText(thread, "thread"));
    if (namespace != null) threadJson.addProperty("namespace", namespace);
    if (url != null) threadJson.addProperty("url", url);
    if (title != null) threadJson.addProperty("title", title);
    payload.add("thread", threadJson);
    if (parentId != null) payload.addProperty("parentId", parentId);
    if (reviewTitle != null && !reviewTitle.trim().isEmpty()) payload.addProperty("title", reviewTitle.trim());
    if (rating != null) {
      if (rating < 1 || rating > 5) throw AppConnection.argument("rating must be between 1 and 5");
      payload.addProperty("rating", rating);
    }
    payload.addProperty("body", requireText(body, "body"));
    if (!attachments.isEmpty()) {
      if (attachments.size() > 4 || attachments.stream().anyMatch(file -> file.size() > 50 * 1024 * 1024
          || !(file.contentType().startsWith("image/") || file.contentType().startsWith("video/")))) {
        throw new IllegalArgumentException("Invalid comment attachments");
      }
      JsonObject started = connection.json("POST", base + "/post-attachments", null, sessionHeaders(), false);
      var tokens = started.getAsJsonArray("tokens");
      String uploader = started.get("uploaderId").getAsString();
      if (tokens.size() < attachments.size()) throw new IllegalArgumentException("Incomplete attachment session");
      for (int i = 0; i < attachments.size(); i++) {
        CalmLensAppClient.builder(uploader).projectId(projectId).baseUrl(connection.baseUrl).transport(connection.transport)
            .humanCheck(humanCheck).token(tokens.get(i).getAsString()).build().create(attachments.get(i));
      }
      payload.addProperty("bundleId", started.get("bundleId").getAsString());
    }
    try {
      return Comment.from(connection.json("POST", base + "/posts", payload, postHeaders(), false));
    } catch (CalmLensException refusal) {
      if (humanCheck == null || !CalmLensAppClient.HUMAN_CHECK_REQUIRED.equals(refusal.getCode())) throw refusal;
      HumanCheck.Required required = new HumanCheck.Required(
          String.valueOf(refusal.getDetails().getOrDefault("mode", "invisible")),
          String.valueOf(refusal.getDetails().getOrDefault("action", "discussion-post")));
      humanPass = CalmLensAppClient.exchange(humanCheck, required, refusal,
          "/projects/" + CdnUrls.encodeComponent(projectId) + "/human-check", sessionHeaders(), connection);
      return Comment.from(connection.json("POST", base + "/posts", payload, postHeaders(), false));
    }
  }

  private Map<String, String> postHeaders() {
    Map<String, String> headers = new LinkedHashMap<>(sessionHeaders());
    HumanPass pass = humanPass;
    if (pass != null && pass.expiresAt() > System.currentTimeMillis()) headers.put(CalmLensAppClient.HUMAN_PASS_HEADER, pass.pass());
    return headers;
  }

  private String postPath(String postId) { return base + "/posts/" + CdnUrls.id(postId); }

  /** Edits the reader's own post. @param postId the post @param body the new text @return the post */
  public Comment edit(String postId, String body) {
    return edit(postId, body, null, null);
  }

  /** Edits the reader's own post or review. Only the non-null fields are sent. */
  public Comment edit(String postId, String body, String reviewTitle, Integer rating) {
    JsonObject payload = new JsonObject();
    if (body != null) payload.addProperty("body", requireText(body, "body"));
    if (reviewTitle != null) {
      String trimmed = reviewTitle.trim();
      if (trimmed.isEmpty()) payload.add("title", com.google.gson.JsonNull.INSTANCE);
      else payload.addProperty("title", trimmed);
    }
    if (rating != null) {
      if (rating < 1 || rating > 5) throw AppConnection.argument("rating must be between 1 and 5");
      payload.addProperty("rating", rating);
    }
    if (payload.size() == 0) throw AppConnection.argument("At least one field to update is required");
    return Comment.from(connection.json("PATCH", postPath(postId), payload, sessionHeaders(), false));
  }

  /** Deletes the reader's own post. @param postId the post */
  public void delete(String postId) { connection.json("DELETE", postPath(postId), null, sessionHeaders(), true); }

  /**
   * Likes or unlikes a post.
   *
   * @param postId the post
   * @param liked whether the reader likes it
   * @return the post's likes now
   */
  public long setLiked(String postId, boolean liked) {
    JsonObject data = connection.json(liked ? "PUT" : "DELETE", postPath(postId) + "/like", null, sessionHeaders(), true);
    return JsonValues.number(data, "likes", 0);
  }

  /** Asks a moderator to look at a post. @param postId the post @param reason why, or null */
  public void report(String postId, String reason) {
    JsonObject payload = new JsonObject();
    if (reason != null && !reason.trim().isEmpty()) payload.addProperty("reason", reason);
    connection.json("POST", postPath(postId) + "/reports", payload, sessionHeaders(), false);
  }

  /**
   * Comment counts by thread key, for a list of articles. Threads nobody has commented on count 0.
   *
   * @param threads the threads' keys
   * @return each thread's count
   */
  public Map<String, Long> count(List<String> threads) {
    List<String> keys = new ArrayList<>(new LinkedHashSet<>(threads));
    Map<String, Long> counts = new LinkedHashMap<>();
    for (String key : keys) counts.put(key, 0L);
    for (int start = 0; start < keys.size(); start += COUNTS_MAX_THREADS) {
      List<String[]> params = new ArrayList<>();
      if (namespace != null) params.add(new String[] {"namespace", namespace});
      for (String key : keys.subList(start, Math.min(keys.size(), start + COUNTS_MAX_THREADS))) params.add(new String[] {"thread", key});
      JsonObject result = JsonValues.object(connection.json("GET", base + "/post-counts" + query(params), null, Map.of(), true), "counts");
      if (result != null) for (String key : result.keySet()) counts.put(key, result.get(key).getAsLong());
    }
    return counts;
  }

  /**
   * Rating summaries by thread key. Threads without ratings return {@link RatingSummary#EMPTY}.
   *
   * @param threads the threads' keys
   * @return each thread's rating summary
   */
  public Map<String, RatingSummary> reviewSummaries(List<String> threads) {
    List<String> keys = new ArrayList<>(new LinkedHashSet<>(threads));
    Map<String, RatingSummary> summaries = new LinkedHashMap<>();
    for (String key : keys) summaries.put(key, RatingSummary.EMPTY);
    for (int start = 0; start < keys.size(); start += COUNTS_MAX_THREADS) {
      List<String[]> params = new ArrayList<>();
      if (namespace != null) params.add(new String[] {"namespace", namespace});
      for (String key : keys.subList(start, Math.min(keys.size(), start + COUNTS_MAX_THREADS))) params.add(new String[] {"thread", key});
      params.add(new String[] {"ratings", "true"});
      JsonObject result = JsonValues.object(connection.json("GET", base + "/post-counts" + query(params), null, Map.of(), true), "ratings");
      if (result != null) for (String key : result.keySet()) summaries.put(key, RatingSummary.from(JsonValues.object(result, key)));
    }
    return summaries;
  }

  /** @return the signed-in reader */
  public DiscussionAuthor me() { return DiscussionAuthor.from(connection.json("GET", base + "/me", null, sessionHeaders(), true)); }

  /** Erases the signed-in reader: their comments become deleted placeholders, and they are signed out. */
  public void deleteMe() {
    connection.json("DELETE", base + "/me", null, sessionHeaders(), true);
    setSession(null);
  }

  /** Builds a {@link CalmLensCommentsClient}. */
  public static final class Builder {
    private final String projectId;
    private String namespace;
    private String baseUrl;
    private Transport transport;
    private Duration timeout = Duration.ofSeconds(30);
    private int maxRetries = 2;
    private HumanCheck humanCheck;
    private String session;
    private AppConnection.Sleeper sleeper;

    private Builder(String projectId) { this.projectId = projectId; }

    /** @param value thread namespace, or null for the default @return this builder */
    public Builder namespace(String value) { this.namespace = value; return this; }

    /** @param value the API base URL; defaults to {@code https://api.calmlens.com/v1} @return this builder */
    public Builder baseUrl(String value) { this.baseUrl = value; return this; }

    /** @param value the transport; see {@link CalmLensAppClient.Builder#transport} @return this builder */
    public Builder transport(Transport value) { this.transport = value; return this; }

    /** @param value time allowed for each response; 30 seconds by default @return this builder */
    public Builder timeout(Duration value) { this.timeout = value; return this; }

    /** @param value retries of failed requests that are safe to repeat, 0 to 10; 2 by default @return this builder */
    public Builder maxRetries(int value) {
      if (value < 0 || value > 10) throw AppConnection.config("maxRetries must be between 0 and 10");
      this.maxRetries = value;
      return this;
    }

    /** @param value runs the project's human check before posting, when the project asks for it @return this builder */
    public Builder humanCheck(HumanCheck value) { this.humanCheck = value; return this; }

    /** @param value a session kept from an earlier sign-in @return this builder */
    public Builder session(String value) { this.session = value; return this; }

    Builder sleeper(AppConnection.Sleeper value) { this.sleeper = value; return this; }

    /** @return the client */
    public CalmLensCommentsClient build() { return new CalmLensCommentsClient(this); }
  }
}
