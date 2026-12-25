package com.calmlens.app;

import com.calmlens.Transport;
import com.calmlens.exception.CalmLensException;
import com.calmlens.internal.CdnUrls;
import com.google.gson.JsonObject;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Lists a project's assets and folders for the media picker with a client token: a short-lived
 * grant your server signs for one project ({@code clientTokens.sign} with {@code read} enabled).
 * The app never holds an API key. When the token expires, it asks {@link Builder#getToken} or
 * {@link Builder#tokenUrl} for a new one and lists again. {@link #list} blocks, so call it off the
 * main thread; it throws {@link CalmLensException} with the API's code, such as
 * {@code client-token/expired}.
 *
 * <pre>{@code
 * CalmLensPickerClient picker = CalmLensPickerClient.builder("proj_…")
 *     .getToken(() -> myServer.fetchClientToken())
 *     .build();
 * PickerPage page = picker.list(PickerQuery.folder(null));
 * }</pre>
 */
public final class CalmLensPickerClient {
  /** The most assets asked for in one page. */
  public static final int PAGE_SIZE = 40;
  /** The most assets asked for in one search page. */
  public static final int SEARCH_PAGE_SIZE = 20;
  /** The most folders asked for in one folder listing. */
  public static final int FOLDERS_PAGE_SIZE = 100;

  private static final Set<String> RENEWABLE = Set.of("client-token/expired", "client-token/invalid");

  /** Supplies a fresh client token from your server. */
  @FunctionalInterface
  public interface TokenProvider {
    /**
     * @return a token your server signed with {@code clientTokens.sign}
     * @throws Exception when it can't be fetched; listing fails with it as the cause
     */
    String get() throws Exception;
  }

  /**
   * What to list: a folder, a search across every folder or inside one, or given assets.
   *
   * @param folderId the folder ID to list, or {@code null} for the project root (or the token's root folder)
   * @param search what to search for, or null
   * @param ids assets to look up, such as files the picker just uploaded: the page holds those of
   *     them it lists, from every folder, in place of a folder or a search; or null
   * @param accept the file types to list, comma-separated: asset types, MIME types or extensions ({@code image,video/mp4,.pdf}), or null
   * @param cursor the page to list, from the previous page's {@code nextCursor}, or null for the first
   * @param pageSize the most assets in the page
   */
  public record PickerQuery(String folderId, String search, List<String> ids, String accept, String cursor, int pageSize) {
    /** @param folderId the folder ID to list, or null for root @return a query for its first page */
    public static PickerQuery folder(String folderId) { return new PickerQuery(folderId, null, null, null, null, PAGE_SIZE); }

    /** @param ids the assets to look up @return a query for those the picker lists */
    public static PickerQuery ids(List<String> ids) { return new PickerQuery(null, null, List.copyOf(ids), null, null, PAGE_SIZE); }
  }

  private final String projectId;
  private final AppConnection connection;
  private final TokenProvider tokens;
  private volatile String token;

  private CalmLensPickerClient(Builder b) {
    String resolvedProject = notBlank(b.projectId) ? b.projectId : AppConnection.decodeTokenProjectId(b.token);
    if (!notBlank(resolvedProject)) throw AppConnection.config("projectId (or a static clct_ token) is required");
    if (b.token == null && b.tokens == null && !notBlank(b.tokenUrl)) {
      throw AppConnection.config("Pass a client token, getToken, or tokenUrl");
    }
    this.projectId = resolvedProject;
    this.token = b.token;
    this.connection = new AppConnection(b.baseUrl, b.transport, b.timeout, 0, null);
    if (b.tokens != null) {
      this.tokens = b.tokens;
    } else if (notBlank(b.tokenUrl)) {
      String url = b.tokenUrl;
      this.tokens = () -> AppConnection.fetchTokenFromUrl(this.connection.transport, this.connection.timeout, url, this.projectId);
    } else {
      this.tokens = null;
    }
  }

  /** @return a builder; pass {@link Builder#projectId} or a static {@code clct_} token */
  public static Builder builder() { return new Builder(null); }

  /** @param projectId the project whose assets the picker lists @return a builder */
  public static Builder builder(String projectId) { return new Builder(projectId); }

  /** @return the project */
  public String projectId() { return projectId; }

  /**
   * One page of assets and the folder's subfolders (none while searching, looking up ids, or
   * paging with a cursor).
   *
   * @param query what to list
   * @return the page
   */
  public PickerPage list(PickerQuery query) {
    String current = token != null ? token : freshToken();
    try {
      return send(query, current);
    } catch (CalmLensException e) {
      if (tokens == null || !RENEWABLE.contains(e.getCode())) throw e;
      return send(query, freshToken());
    }
  }

  private PickerPage send(PickerQuery query, String bearer) {
    Map<String, String> headers = Map.of("Authorization", "Bearer " + bearer);
    String projectPath = "/projects/" + CdnUrls.encodeComponent(projectId);
    String search = query.search() == null ? "" : query.search().trim();
    String effectiveFolderId = query.folderId() != null ? query.folderId() : AppConnection.decodeTokenRootFolderId(bearer);
    int pageSize = query.pageSize() > 0 ? query.pageSize() : PAGE_SIZE;

    if (query.ids() != null && !query.ids().isEmpty()) {
      List<String[]> params = new ArrayList<>();
      params.add(new String[] {"filter", "id=in=(" + String.join(",", query.ids()) + ")"});
      if (notBlank(query.accept())) params.add(new String[] {"accept", query.accept()});
      if (query.cursor() != null) params.add(new String[] {"cursor", query.cursor()});
      params.add(new String[] {"pageSize", String.valueOf(pageSize)});
      return PickerPage.fromAssetsAndFolders(connection.json("GET", buildPath(projectPath + "/assets", params), null, headers, false), null);
    }

    if (!search.isEmpty()) {
      List<String[]> params = new ArrayList<>();
      params.add(new String[] {"query", search});
      if (notBlank(effectiveFolderId)) params.add(new String[] {"folderId", effectiveFolderId});
      if (notBlank(query.accept())) params.add(new String[] {"accept", query.accept()});
      if (query.cursor() != null) params.add(new String[] {"cursor", query.cursor()});
      params.add(new String[] {"pageSize", String.valueOf(Math.min(pageSize, SEARCH_PAGE_SIZE))});
      return PickerPage.fromSearch(connection.json("GET", buildPath(projectPath + "/assets/search", params), null, headers, false));
    }

    List<String[]> assetParams = new ArrayList<>();
    assetParams.add(new String[] {"folderId", notBlank(effectiveFolderId) ? effectiveFolderId : "null"});
    if (notBlank(query.accept())) assetParams.add(new String[] {"accept", query.accept()});
    if (query.cursor() != null) assetParams.add(new String[] {"cursor", query.cursor()});
    assetParams.add(new String[] {"pageSize", String.valueOf(pageSize)});
    JsonObject assets = connection.json("GET", buildPath(projectPath + "/assets", assetParams), null, headers, false);

    JsonObject folders = null;
    if (query.cursor() == null) {
      List<String[]> folderParams = new ArrayList<>();
      if (notBlank(effectiveFolderId)) folderParams.add(new String[] {"parentId", effectiveFolderId});
      folderParams.add(new String[] {"pageSize", String.valueOf(FOLDERS_PAGE_SIZE)});
      folders = connection.json("GET", buildPath(projectPath + "/folders", folderParams), null, headers, false);
    }
    return PickerPage.fromAssetsAndFolders(assets, folders);
  }

  private static String buildPath(String basePath, List<String[]> params) {
    StringBuilder path = new StringBuilder(basePath);
    for (String[] param : params) {
      path.append(path.indexOf("?") < 0 ? '?' : '&')
          .append(CdnUrls.encodeComponent(param[0]))
          .append('=')
          .append(CdnUrls.encodeComponent(param[1]));
    }
    return path.toString();
  }

  private static boolean notBlank(String value) { return value != null && !value.trim().isEmpty(); }

  private String freshToken() {
    if (tokens == null) throw CalmLensException.of("client-token/missing", "No client token");
    String fresh;
    try {
      fresh = tokens.get();
    } catch (CalmLensException e) {
      throw e;
    } catch (Exception e) {
      throw AppConnection.argument("The client token couldn't be fetched: " + e.getMessage());
    }
    if (!notBlank(fresh)) throw AppConnection.config("The client token provider returned no token");
    token = fresh;
    return fresh;
  }

  /** Builds a {@link CalmLensPickerClient}. */
  public static final class Builder {
    private String projectId;
    private String baseUrl;
    private Transport transport;
    private Duration timeout = Duration.ofSeconds(30);
    private String token;
    private TokenProvider tokens;
    private String tokenUrl;

    private Builder(String projectId) { this.projectId = projectId; }

    /** @param value the project whose assets the picker lists @return this builder */
    public Builder projectId(String value) { this.projectId = value; return this; }

    /** @param value a client token from your server; pass {@link #getToken} or {@link #tokenUrl} too, to renew it @return this builder */
    public Builder token(String value) { this.token = value; return this; }

    /** @param value fetches a fresh client token, when there's no token and once it expires @return this builder */
    public Builder getToken(TokenProvider value) { this.tokens = value; return this; }

    /** @param value fetches a fresh client token, when there's no token and once it expires @return this builder */
    public Builder tokens(TokenProvider value) { this.tokens = value; return this; }

    /**
     * Fetches a fresh client token by {@code POST}ing {@code { "projectId" }} to {@code value} and
     * reading {@code { "token" }}.
     *
     * @param value your server's token endpoint URL
     * @return this builder
     */
    public Builder tokenUrl(String value) { this.tokenUrl = value; return this; }

    /** @param value the API base URL; defaults to {@code https://api.calmlens.com/v1} @return this builder */
    public Builder baseUrl(String value) { this.baseUrl = value; return this; }

    /** @param value the transport; see {@link CalmLensAppClient.Builder#transport} @return this builder */
    public Builder transport(Transport value) { this.transport = value; return this; }

    /** @param value time allowed for each response; 30 seconds by default @return this builder */
    public Builder timeout(Duration value) { this.timeout = value; return this; }

    /** @return the client */
    public CalmLensPickerClient build() { return new CalmLensPickerClient(this); }
  }
}
