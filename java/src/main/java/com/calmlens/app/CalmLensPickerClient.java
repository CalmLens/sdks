package com.calmlens.app;

import com.calmlens.Transport;
import com.calmlens.exception.CalmLensException;
import com.calmlens.internal.CdnUrls;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Lists a project's assets and folders for the media picker with a picker token: a short-lived,
 * read-only grant your server creates for one project ({@code projects.createPickerToken}). The app never
 * holds an API key. When the token expires, it asks {@link Builder#tokens} for a new one and lists
 * again. {@link #list} blocks, so call it off the main thread; it throws {@link CalmLensException}
 * with the API's code, such as {@code picker/token-expired}.
 *
 * <pre>{@code
 * CalmLensPickerClient picker = CalmLensPickerClient.builder("proj_…")
 *     .tokens(() -> myServer.fetchPickerToken())
 *     .build();
 * PickerPage page = picker.list(PickerQuery.folder("/"));
 * }</pre>
 */
public final class CalmLensPickerClient {
  /** The most assets asked for in one page. */
  public static final int PAGE_SIZE = 40;

  private static final Set<String> RENEWABLE = Set.of("picker/token-expired", "picker/token-invalid");

  /** Supplies a fresh picker token from your server. */
  @FunctionalInterface
  public interface TokenProvider {
    /**
     * @return a token your server created with {@code projects.createPickerToken}
     * @throws Exception when it can't be fetched; listing fails with it as the cause
     */
    String get() throws Exception;
  }

  /**
   * What to list: a folder, a search across every folder, or given assets.
   *
   * @param folder the folder to list, {@code /} for the top; ignored while searching
   * @param search what to search for, or null
   * @param ids assets to look up, such as files the picker just uploaded: the page holds those of
   *     them it lists, from every folder, in place of a folder or a search; or null
   * @param accept the file types to list, as in an HTML {@code accept} attribute ({@code image/*}), or null
   * @param cursor the page to list, from the previous page's {@code nextCursor}, or null for the first
   * @param limit the most assets in the page
   */
  public record PickerQuery(String folder, String search, List<String> ids, String accept, String cursor, int limit) {
    /** @param folder the folder to list @return a query for its first page */
    public static PickerQuery folder(String folder) { return new PickerQuery(folder, null, null, null, null, PAGE_SIZE); }

    /** @param ids the assets to look up @return a query for those the picker lists */
    public static PickerQuery ids(List<String> ids) { return new PickerQuery("/", null, List.copyOf(ids), null, null, PAGE_SIZE); }
  }

  private final String projectId;
  private final AppConnection connection;
  private final TokenProvider tokens;
  private volatile String token;

  private CalmLensPickerClient(Builder b) {
    if (b.projectId == null || b.projectId.trim().isEmpty()) throw AppConnection.config("projectId is required");
    if (b.token == null && b.tokens == null) throw AppConnection.config("Pass a picker token or a token provider");
    this.projectId = b.projectId;
    this.token = b.token;
    this.tokens = b.tokens;
    this.connection = new AppConnection(b.baseUrl, b.transport, b.timeout, 0, null);
  }

  /** @param projectId the project whose assets the picker lists @return a builder */
  public static Builder builder(String projectId) { return new Builder(projectId); }

  /** @return the project */
  public String projectId() { return projectId; }

  /**
   * One page of assets and the folder's subfolders (none while searching or looking up ids).
   *
   * @param query what to list
   * @return the page
   */
  public PickerPage list(PickerQuery query) {
    List<String[]> params = new ArrayList<>();
    String search = query.search() == null ? "" : query.search().trim();
    if (query.ids() != null) params.add(new String[] {"ids", String.join(",", query.ids())});
    else if (search.isEmpty()) params.add(new String[] {"folder", query.folder() == null ? "/" : query.folder()});
    else params.add(new String[] {"search", search});
    if (query.accept() != null && !query.accept().isEmpty()) params.add(new String[] {"accept", query.accept()});
    if (query.cursor() != null) params.add(new String[] {"cursor", query.cursor()});
    params.add(new String[] {"limit", String.valueOf(query.limit())});
    StringBuilder path = new StringBuilder("/projects/").append(CdnUrls.encodeComponent(projectId)).append("/picker/assets");
    for (String[] param : params) {
      path.append(path.indexOf("?") < 0 ? '?' : '&').append(CdnUrls.encodeComponent(param[0])).append('=').append(CdnUrls.encodeComponent(param[1]));
    }
    String current = token != null ? token : freshToken();
    try {
      return send(path.toString(), current);
    } catch (CalmLensException e) {
      if (tokens == null || !RENEWABLE.contains(e.getCode())) throw e;
      return send(path.toString(), freshToken());
    }
  }

  private PickerPage send(String path, String bearer) {
    return PickerPage.from(connection.json("GET", path, null, Map.of("Authorization", "Bearer " + bearer), false));
  }

  private String freshToken() {
    if (tokens == null) throw CalmLensException.of("picker/token-missing", "No picker token");
    String fresh;
    try {
      fresh = tokens.get();
    } catch (CalmLensException e) {
      throw e;
    } catch (Exception e) {
      throw AppConnection.argument("The picker token couldn't be fetched: " + e.getMessage());
    }
    token = fresh;
    return fresh;
  }

  /** Builds a {@link CalmLensPickerClient}. */
  public static final class Builder {
    private final String projectId;
    private String baseUrl;
    private Transport transport;
    private Duration timeout = Duration.ofSeconds(30);
    private String token;
    private TokenProvider tokens;

    private Builder(String projectId) { this.projectId = projectId; }

    /** @param value a picker token from your server; pass {@link #tokens} too, to renew it @return this builder */
    public Builder token(String value) { this.token = value; return this; }

    /** @param value fetches a fresh picker token, when there's no token and once it expires @return this builder */
    public Builder tokens(TokenProvider value) { this.tokens = value; return this; }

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
