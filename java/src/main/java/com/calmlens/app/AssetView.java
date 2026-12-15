package com.calmlens.app;

import com.calmlens.exception.CalmLensException;
import com.calmlens.ErrorCodes;
import com.calmlens.models.ImageTransformOptions;
import com.calmlens.Transport;
import com.calmlens.internal.CdnUrls;
import com.calmlens.internal.Json;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.net.URLDecoder;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

/**
 * What an asset view shows for an asset URL and its CDN display info: an image at responsive
 * widths, a website's screenshot and link, video with its stream, poster and captions, audio with
 * its waveform, a document's first page, text, a spreadsheet, a file icon, the age notice or the
 * unavailable notice. The Android and iOS asset views and the JavaScript components choose the
 * same resources: the SDK contract's {@code asset-views.json} checks every SDK against JavaScript's.
 *
 * @param kind {@code pending}, {@code unavailable}, {@code age-restricted}, {@code image}, {@code
 *     website}, {@code video}, {@code audio}, {@code document}, {@code text}, {@code spreadsheet} or
 *     {@code file}
 * @param src the URL to show: the image, video or audio file, or the document
 * @param sources an image's URL at each width, smallest first, or null when it has one size
 * @param width the content's width in pixels, when known
 * @param height the content's height in pixels, when known
 * @param placeholderUrl the blurred placeholder shown while loading or behind the age notice
 * @param link a website's page address, for an http(s) page
 * @param stream video or audio's adaptive (HLS) stream, once it is ready
 * @param poster a video's still
 * @param captions a video's captions (WebVTT), or null
 * @param waveformUrl audio's waveform image
 * @param peaks audio's waveform peaks from 0 to 1, or null
 * @param still a document's first page
 * @param icon a file's icon family ({@code images}, {@code video}, {@code audio}, {@code
 *     documents} or {@code unknown})
 */
public record AssetView(String kind, String src, List<Source> sources, Integer width, Integer height,
    String placeholderUrl, String link, String stream, String poster, Captions captions, String waveformUrl,
    List<Double> peaks, String still, String icon) {

  /**
   * An image at one width.
   *
   * @param src its URL
   * @param width its width in pixels
   */
  public record Source(String src, int width) {}

  /**
   * A video's captions.
   *
   * @param src the WebVTT file
   * @param language its language, when known
   */
  public record Captions(String src, String language) {}

  /**
   * The viewer's claims, sent with every resource request.
   *
   * @param region the viewer's region, such as {@code DE}, or null
   * @param ageConfirmed whether the viewer confirmed their age
   */
  public record ViewerClaims(String region, boolean ageConfirmed) {
    JsonObject toJson() {
      JsonObject o = new JsonObject();
      if (region != null && !region.isEmpty()) o.addProperty("region", region);
      if (ageConfirmed) o.addProperty("ageConfirmed", true);
      return o.isEmpty() ? null : o;
    }
  }

  /**
   * How an asset view shows an asset.
   *
   * @param display {@code full} (the default) or {@code preview} (its still)
   * @param viewerClaims the viewer's claims; null uses any the asset URL carries
   * @param lens a lens for images, which then have one size
   * @param transform a transform for images: a selector string such as {@code fit=cover} or an
   *     {@link ImageTransformOptions}; each width is added to it
   * @param widths the widths to offer, or null for the defaults below the image's own width
   * @param stream whether video and audio play their adaptive stream once it is ready
   */
  public record Options(String display, ViewerClaims viewerClaims, String lens, Object transform, List<Integer> widths,
      boolean stream) {
    /** The defaults: the full asset at the default widths, streaming when it can. */
    public static final Options DEFAULT = new Options("full", null, null, null, null, true);

    /** @return these options with the viewer's claims */
    public Options withViewerClaims(ViewerClaims claims) { return new Options(display, claims, lens, transform, widths, stream); }
  }

  /** Built-in lens widths offered for responsive images without signing URLs. */
  public static final List<Integer> DEFAULT_IMAGE_WIDTHS = List.of(640, 768, 1024, 1280, 1536);

  private static final Map<Integer, String> BUILT_IN_WIDTH_LENSES = Map.of(
      128, "thumbnail", 640, "sm", 768, "md", 1024, "lg", 1280, "xl", 1536, "2xl");

  /** @return the built-in width lens (`sm`..`2xl`) for {@code width}, or null */
  public static String builtInWidthLens(int width) { return BUILT_IN_WIDTH_LENSES.get(width); }

  private static final Map<String, String> FILE_ICONS = Map.of(
      "image", "images", "video", "video", "audio", "audio",
      "plaintext-document", "documents", "multimedia-document", "documents", "website", "documents");

  private static final java.util.Set<String> SPREADSHEET_FORMATS = java.util.Set.of(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel.sheet.macroenabled.12",
      "application/vnd.ms-excel",
      "application/vnd.oasis.opendocument.spreadsheet");

  private static AssetView of(String kind) {
    return new AssetView(kind, null, null, null, null, null, null, null, null, null, null, null, null, null);
  }

  /**
   * What to show.
   *
   * @param src the asset URL, public or signed, or null while there is none
   * @param info the asset's display info ({@code {src}/info}), or null while it loads
   * @param unavailable whether the CDN refused the asset
   * @param options how to show it
   * @return the view
   */
  public static AssetView resolve(String src, JsonObject info, boolean unavailable, Options options) {
    if (unavailable) return of("unavailable");
    if (src == null || src.isEmpty()) return of("pending");
    if (info == null) return of("pending");
    Options o = options == null ? Options.DEFAULT : options;
    String base = assetUrlOf(src);
    JsonObject claims = o.viewerClaims() != null ? o.viewerClaims().toJson() : claimsOf(src);
    JsonObject content = JsonValues.object(info, "content");
    if (content == null) content = new JsonObject();
    JsonObject rendered = JsonValues.object(content, "rendered");
    JsonObject preview = JsonValues.object(content, "preview");
    String placeholderUrl = preview != null || (rendered != null && "image".equals(JsonValues.string(rendered, "kind")))
        ? url(base, "placeholder", null, null, regionOnly(claims)) : null;
    String availability = JsonValues.string(info, "availability");
    if ("unavailable".equals(availability)) return of("unavailable");
    if ("age-restricted".equals(availability))
      return new AssetView("age-restricted", null, null, null, null, placeholderUrl, null, null, null, null, null, null, null, null);

    String type = JsonValues.string(info, "type");
    AssetView icon = new AssetView("file", null, null, null, null, null, null, null, null, null, null, null, null,
        FILE_ICONS.getOrDefault(type == null ? "" : type, "unknown"));
    if ("preview".equals(o.display())) {
      if (preview != null) return still("image", base, "preview", preview, o, claims, placeholderUrl, null);
      if (rendered != null && "image".equals(JsonValues.string(rendered, "kind")))
        return still("image", base, "rendered", rendered, o, claims, placeholderUrl, null);
      return icon;
    }
    String renderedKind = rendered == null ? null : JsonValues.string(rendered, "kind");
    if ("website".equals(type)) {
      return rendered != null
          ? still("website", base, "rendered", rendered, o, claims, placeholderUrl, pageLink(JsonValues.string(info, "externalUrl")))
          : icon;
    }
    if ("video".equals(renderedKind) || "audio".equals(renderedKind)) {
      JsonObject hls = JsonValues.object(content, "hls");
      boolean streams = o.stream() && hls != null && "ready".equals(JsonValues.string(hls, "status"));
      String stream = streams ? url(base, "hls", null, null, claims) : null;
      if ("audio".equals(renderedKind)) {
        JsonArray peaks = JsonValues.array(rendered, "peaks");
        List<Double> values = null;
        if (peaks != null && !peaks.isEmpty()) {
          values = new ArrayList<>();
          for (JsonElement peak : peaks) values.add(peak.getAsDouble());
        }
        return new AssetView("audio", url(base, "rendered", null, null, claims), null, null, null, null, null, stream, null, null,
            preview != null ? url(base, "preview", null, null, claims) : null, values == null ? null : List.copyOf(values), null, null);
      }
      JsonObject captions = JsonValues.object(content, "captions");
      return new AssetView("video", url(base, "rendered", null, null, claims), null, size(rendered, "width"), size(rendered, "height"),
          preview != null ? null : placeholderUrl, null, stream, preview != null ? url(base, "preview", null, null, claims) : null,
          captions != null ? new Captions(url(base, "captions", null, null, claims), JsonValues.string(captions, "language")) : null,
          null, null, null, null);
    }
    if ("pdf".equals(renderedKind)) {
      return new AssetView("document", url(base, "rendered", null, null, claims), null, null, null, null, null, null, null, null,
          null, null, preview != null ? url(base, "preview", null, null, claims) : null, null);
    }
    if ("image".equals(renderedKind)) return still("image", base, "rendered", rendered, o, claims, placeholderUrl, null);
    if ("multimedia-document".equals(type) && isSpreadsheet(JsonValues.string(content, "format"))) return of("spreadsheet");
    if ("plaintext-document".equals(type)) return of("text");
    return preview != null ? still("image", base, "preview", preview, o, claims, placeholderUrl, null) : icon;
  }

  /**
   * Reads an asset's display info: {@code {src}/info}, with the viewer's claims (else those the URL
   * carries). Blocks, so call it off the main thread.
   *
   * @param src the asset URL, public or signed
   * @param claims the viewer's claims, or null for the URL's
   * @param transport how to send the request, or null for the default
   * @return the info
   * @throws CalmLensException with the CDN's code, such as {@code asset/not-found} or {@code
   *     signed-url/expired}
   */
  public static JsonObject fetchInfo(String src, ViewerClaims claims, Transport transport) {
    if (src == null || src.isEmpty()) throw AppConnection.argument("An asset view needs an asset URL");
    JsonObject sent = claims != null ? claims.toJson() : claimsOf(src);
    String url = assetUrlOf(src) + "/info" + CdnUrls.viewerClaimsQuery(sent);
    AppConnection connection = new AppConnection(url, transport, Duration.ofSeconds(30), 2, null);
    JsonObject info = connection.json("GET", "", null, Map.of(), true);
    if (!info.has("availability")) throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "The CDN's asset info has no availability");
    return info;
  }

  /** Reads a plain text asset's original file with the same viewer claims as its display info. */
  public static String fetchText(String src, ViewerClaims claims, Transport transport) throws java.io.IOException, InterruptedException {
    String address = url(assetUrlOf(src), "original", null, null, claims == null ? claimsOf(src) : claims.toJson());
    AppConnection connection = new AppConnection(address, transport, Duration.ofSeconds(30), 0, null);
    var request = new Transport.Request("GET", java.net.URI.create(address),
        Map.of("User-Agent", AppConnection.USER_AGENT), null, connection.timeout);
    try (var response = connection.transport.send(request)) {
      if (response.status() != 200) throw new java.io.IOException("Could not load text");
      return AppConnection.read(response.body());
    }
  }

  /** @return the view as the SDK contract writes it, for tests */
  public JsonObject toJson() { return Json.GSON.toJsonTree(this).getAsJsonObject(); }

  private static AssetView still(String kind, String base, String resource, JsonObject size, Options o, JsonObject claims,
      String placeholderUrl, String link) {
    Integer maxWidth = size(size, "width");
    List<Source> sources = new ArrayList<>();
    if (o.widths() != null) {
      for (int width : new TreeSet<>(o.widths())) if (width > 0) {
        String builtIn = o.lens() == null ? BUILT_IN_WIDTH_LENSES.get(width) : null;
        sources.add(new Source(
            url(base, resource, builtIn != null ? builtIn : o.lens(), builtIn != null ? o.transform() : withWidth(o.transform(), width), claims),
            width));
      }
    } else if ("rendered".equals(resource) && o.lens() == null && !hasExplicitSize(o.transform())) {
      for (int width : DEFAULT_IMAGE_WIDTHS)
        if (maxWidth == null || maxWidth == 0 || width < maxWidth) {
          String builtIn = BUILT_IN_WIDTH_LENSES.get(width);
          sources.add(new Source(
              url(base, resource, builtIn, builtIn != null ? o.transform() : withWidth(o.transform(), width), claims),
              width));
        }
      if (maxWidth != null && maxWidth > 0 && !sources.isEmpty() && maxWidth <= DEFAULT_IMAGE_WIDTHS.get(DEFAULT_IMAGE_WIDTHS.size() - 1))
        sources.add(new Source(url(base, resource, null, o.transform(), claims), maxWidth));
    }
    String plain = url(base, resource, o.lens(), o.transform(), claims);
    String src = o.widths() != null ? (sources.isEmpty() ? plain : sources.get(sources.size() - 1).src()) : plain;
    return new AssetView(kind, src, sources.isEmpty() ? null : List.copyOf(sources), maxWidth, size(size, "height"),
        placeholderUrl, link, null, null, null, null, null, null, null);
  }

  private static Integer size(JsonObject o, String key) {
    if (o == null) return null;
    Long value = JsonValues.optionalNumber(o, key);
    return value == null ? null : value.intValue();
  }

  private static String url(String base, String resource, String lens, Object transform, JsonObject claims) {
    JsonObject location = new JsonObject();
    location.addProperty("resource", resource);
    if (lens != null) location.addProperty("lens", lens);
    if (claims != null) location.add("viewerClaims", claims);
    return CdnUrls.appendAssetLocation(base, location, transform);
  }

  private static JsonObject regionOnly(JsonObject claims) {
    if (claims == null || !claims.has("region")) return null;
    JsonObject region = new JsonObject();
    region.add("region", claims.get("region"));
    return region;
  }

  private static boolean hasExplicitSize(Object transform) {
    if (transform == null) return false;
    if (transform instanceof String text) return text.matches("(?i)(?:^|.*,)\\s*(?:width|height)=.*");
    JsonObject options = Json.GSON.toJsonTree(transform).getAsJsonObject();
    return options.has("width") || options.has("height");
  }

  /** A width added to a transform: a structured transform's own width is replaced. */
  private static Object withWidth(Object transform, int width) {
    if (transform == null) return Json.GSON.fromJson("{\"width\":" + width + "}", ImageTransformOptions.class);
    if (transform instanceof String text) {
      String selector = CdnUrls.transformSelector(text);
      return selector.isEmpty() ? "width=" + width : selector + ",width=" + width;
    }
    JsonObject options = Json.GSON.toJsonTree(transform).getAsJsonObject();
    options.addProperty("width", width);
    return Json.GSON.fromJson(options, ImageTransformOptions.class);
  }

  /** The asset URL beneath which its resources are: any resource, selector and query removed. */
  static String assetUrlOf(String url) {
    String path = url.split("\\?", 2)[0].replaceAll("/+$", "");
    String[] parts = path.split("/", -1);
    int assets = -1;
    for (int i = parts.length - 1; i >= 0; i--) if (parts[i].equals("assets")) { assets = i; break; }
    return assets >= 3 && parts.length > assets + 3 ? String.join("/", java.util.Arrays.copyOfRange(parts, 0, assets + 3)) : path;
  }

  /** The viewer claims an asset URL carries in its query, or null. Invalid claims are left out. */
  private static JsonObject claimsOf(String src) {
    String[] split = src.split("\\?", 2);
    if (split.length < 2) return null;
    for (String pair : split[1].split("&")) {
      int equals = pair.indexOf('=');
      if (equals < 0 || !decode(pair.substring(0, equals)).equals("viewerClaims")) continue;
      try {
        JsonElement parsed = JsonParser.parseString(decode(pair.substring(equals + 1)));
        if (!parsed.isJsonObject()) return null;
        JsonObject given = parsed.getAsJsonObject();
        JsonElement region = given.get("region"), age = given.get("ageConfirmed");
        String regionValue = region != null && region.isJsonPrimitive() && region.getAsJsonPrimitive().isString() ? region.getAsString() : null;
        boolean ageValue = age != null && age.isJsonPrimitive() && age.getAsJsonPrimitive().isBoolean() && age.getAsBoolean();
        return new ViewerClaims(regionValue, ageValue).toJson();
      } catch (RuntimeException invalid) {
        return null;
      }
    }
    return null;
  }

  /** Percent-decodes a query component (the Charset overload needs Android 13). */
  private static String decode(String text) {
    try {
      return URLDecoder.decode(text, "UTF-8");
    } catch (java.io.UnsupportedEncodingException impossible) {
      throw new AssertionError(impossible);
    }
  }

  private static String pageLink(String address) {
    if (address == null) return null;
    try {
      java.net.URI uri = new java.net.URI(address);
      String scheme = uri.getScheme();
      return ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)) && uri.getHost() != null ? uri.toString() : null;
    } catch (java.net.URISyntaxException invalid) {
      return null;
    }
  }

  private static boolean isSpreadsheet(String format) {
    return format != null && SPREADSHEET_FORMATS.contains(format.split(";", 2)[0].trim().toLowerCase(java.util.Locale.ROOT));
  }
}
