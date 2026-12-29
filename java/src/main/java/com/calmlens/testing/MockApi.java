package com.calmlens.testing;

import com.calmlens.CalmLensServerClient;
import com.calmlens.CdnResponse;
import com.calmlens.RequestOptions;
import com.calmlens.ErrorCodes;
import com.calmlens.Transport;
import com.calmlens.exception.*;
import com.calmlens.internal.CdnUrls;
import com.calmlens.internal.ClientAccess;
import com.calmlens.internal.FileTypes;
import com.calmlens.internal.Json;
import com.calmlens.internal.UploadForm;
import com.calmlens.models.*;
import com.calmlens.params.*;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;
import java.io.IOException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * The in-memory API and CDN behind {@link MockCalmLensServerClient}. It answers with the real
 * routes' status codes, JSON error bodies and headers, and keeps assets, folders, events and
 * content in {@link MockCalmLensServerClient.Storage}. Callers hold the mock's lock.
 */
final class MockApi {
  /** An API error to answer with. */
  static final class Failure extends Exception {
    private static final long serialVersionUID = 1L;
    final String code;
    final int status;
    final transient Map<String, Object> details;

    Failure(String code) { this(code, ErrorCodes.httpStatus(code).orElse(400), code); }

    Failure(String code, String message) { this(code, ErrorCodes.httpStatus(code).orElse(400), message); }

    Failure(String code, int status, String message) { this(code, status, message, null); }

    Failure(String code, int status, String message, Map<String, Object> details) {
      super(message);
      this.code = code;
      this.status = status;
      this.details = details;
    }

    /** An API error with details, at its HTTP status. */
    static Failure of(String code, Map<String, Object> details) { return new Failure(code, ErrorCodes.httpStatus(code).orElse(400), code, details); }

    /** A validation refusal's issue, until {@link #forOperation} gives it the API's message. */
    private transient Issue issue;

    private record Issue(String code, String path, JsonElement value, String key, String variant) {}

    /**
     * A request the API's schema refuses: {@code validation/invalid-request} with HTTP 400, its one
     * issue at {@code path} (with array indexes as numbers, empty for the whole request) with
     * {@code code} (such as {@code validation/too-big}), for the value sent there (null when the
     * field is missing). Its message is the API's for the operation answered, given by {@link
     * #forOperation}.
     */
    static Failure validation(String code, String path, JsonElement value) {
      return validation(code, path, value, null, null);
    }

    /**
     * Like {@link #validation(String, String, JsonElement)}, refused for a known reason (the
     * table's variant, such as {@code too-long}) and, for a sort's repeated field, naming it.
     */
    static Failure validation(String code, String path, JsonElement value, String variant, String key) {
      Failure failure = refusal(path, code, "Invalid input");
      failure.issue = new Issue(code, path, value, key, variant);
      return failure;
    }

    /** A field the API's strict schema doesn't know: the issue is at its parent object's path. */
    static Failure unknownField(String parent, String key) {
      return validation(ErrorCodes.VALIDATION_UNKNOWN_FIELD, parent, null, null, key);
    }

    private static Failure refusal(String path, String code, String message) {
      Map<String, Object> issue = new LinkedHashMap<>();
      issue.put("path", path);
      issue.put("message", message);
      issue.put("code", code);
      return new Failure(ErrorCodes.VALIDATION_INVALID_REQUEST, 400, path.isEmpty() ? message : path + ": " + message,
          Map.of("issues", List.of(issue)));
    }

    /**
     * This failure as the API sends it for a request of one of {@code operations}: a validation
     * refusal with the message the API's validation gives for the first of them its table knows.
     */
    Failure forOperation(Set<String> operations) {
      if (issue == null) return this;
      List<String> candidates = new ArrayList<>(new java.util.TreeSet<>(operations));
      // assets.classify and text.classify are the SDK's names for the request assets.create sends.
      if (operations.contains("assets.classify") || operations.contains("text.classify")) candidates.add("assets.create");
      String operation = candidates.stream().filter(name -> MockValidationMessages.INDEX.containsKey(tableKey(name, issue.path(), issue.code())))
          .findFirst().orElse(candidates.isEmpty() ? "-" : candidates.get(0));
      return refusal(issue.path(), issue.code(),
          validationMessage(operation, issue.path(), issue.code(), issue.value(), issue.key(), issue.variant()));
    }
  }

  /** A field's table key: {@code <operation> <path> <code>}, with {@code *} for each array index. */
  private static String tableKey(String operation, String path, String code) {
    String pattern = path.isEmpty() ? "" : java.util.Arrays.stream(path.split("\\.", -1))
        .map(segment -> segment.matches("\\d+") ? "*" : segment).collect(Collectors.joining("."));
    return operation + " " + pattern + " " + code;
  }

  /**
   * The issue message the API's validation gives when {@code operation}'s request is refused at
   * {@code path} with {@code code}, for the value sent there ({@code null} when the field is
   * missing, {@link JsonNull} for JSON null), for an unknown field or a sort's repeated field its
   * name, and for a refusal with a known reason its variant (tried before the plain key). A field
   * the table doesn't hold has the API's generic {@code Invalid input}. A field the API reads with
   * {@code z.coerce.number()} is first read as JavaScript's {@code Number} reads it.
   */
  static String validationMessage(String operation, String path, String code, JsonElement value, String key, String variant) {
    String plain = tableKey(operation, path, code);
    Integer index = variant == null ? null : MockValidationMessages.INDEX.get(plain + " " + variant);
    if (index == null) index = MockValidationMessages.INDEX.get(plain);
    String template = index != null ? MockValidationMessages.MESSAGES.get(index) : "Invalid input";
    String received;
    boolean fraction;
    if (MockValidationMessages.COERCED.contains(plain.substring(0, plain.lastIndexOf(' ')))) {
      double number = jsNumber(value);
      received = Double.isNaN(number) ? "NaN" : "number";
      fraction = Double.isFinite(number) && number != Math.rint(number);
    } else {
      received = receivedType(value);
      // int for a finite number that isn't whole (JSON numbers are always finite).
      fraction = value instanceof JsonPrimitive primitive && primitive.isNumber()
          && Double.isFinite(primitive.getAsDouble()) && primitive.getAsBigDecimal().stripTrailingZeros().scale() > 0;
    }
    return template.replace("{received}", received).replace("{number}", fraction ? "int" : "number")
        .replace("{key}", key == null ? "" : key);
  }

  /**
   * A value as JavaScript's {@code Number} reads it, for the fields the API reads with {@code
   * z.coerce.number()}: text as a number ({@code ""} is 0), true 1, false and null 0, a number as
   * it is, and anything else (a missing value, text that isn't a number, an array or object) NaN.
   */
  static double jsNumber(JsonElement value) {
    if (value == null || value.isJsonArray() || value.isJsonObject()) return Double.NaN;
    if (value.isJsonNull()) return 0;
    JsonPrimitive primitive = value.getAsJsonPrimitive();
    if (primitive.isBoolean()) return primitive.getAsBoolean() ? 1 : 0;
    if (primitive.isNumber()) return primitive.getAsDouble();
    String text = primitive.getAsString().strip();
    if (text.isEmpty()) return 0;
    JsonPrimitive number = queryNumber(text);
    return number == null ? Double.NaN : number.getAsDouble();
  }

  /**
   * A field the API reads with {@code z.coerce.number().int()}, refused like its schema: a value
   * that isn't a whole number (as {@link #jsNumber} reads it) is the wrong type, and one below
   * {@code min} or over {@code max} out of range. Null when the field is missing.
   */
  private static Long coercedWhole(JsonElement value, String path, long min, long max) throws Failure {
    if (value == null) return null;
    double number = jsNumber(value);
    if (Double.isNaN(number) || number != Math.rint(number)) throw Failure.validation("validation/invalid-type", path, value);
    if (number < min) throw Failure.validation("validation/too-small", path, value);
    if (number > max) throw Failure.validation("validation/too-big", path, value);
    return (long) number;
  }

  /** zod's name for the type of a JSON value: undefined when it is missing. */
  private static String receivedType(JsonElement value) {
    if (value == null) return "undefined";
    if (value.isJsonNull()) return "null";
    if (value.isJsonArray()) return "array";
    if (value.isJsonObject()) return "object";
    JsonPrimitive primitive = value.getAsJsonPrimitive();
    return primitive.isNumber() ? "number" : primitive.isBoolean() ? "boolean" : "string";
  }

  private record Saved(String fingerprint, int status, byte[] body) {}

  private static final Set<String> INT_QUERY = Set.of("pageSize", "partNumber", "sizeInBytes", "totalSizeInBytes");
  private static final Set<String> BOOL_QUERY = Set.of("wait", "isFinal", "parallelParts");
  /** A {@code sort} field: a name, descending when prefixed with {@code -}, as the API's {@code sortQueryField} reads it. */
  private static final Pattern SORT_FIELD = Pattern.compile("-?[A-Za-z][A-Za-z0-9.]*");
  /** Like the API: 1 to 255 printable ASCII characters, once HTTP has trimmed the header value. */
  private static final Pattern IDEMPOTENCY_KEY = Pattern.compile("[\\x21-\\x7e](?:[\\x20-\\x7e]{0,253}[\\x21-\\x7e])?");
  private static final long MIB = 1024 * 1024;
  private static final long MIN_PART_BYTES = 5 * MIB, MAX_IMAGE_BYTES = 20 * MIB;
  /** Like the API: an upload has at most this many parts. */
  private static final long MAX_UPLOAD_PARTS = 10_000;
  /** Every API cursor list returns this many items unless {@code pageSize} says otherwise. */
  private static final int DEFAULT_PAGE_SIZE = 50;
  private static final int MAX_PAGE_SIZE = 100, MAX_EVENTS_PAGE_SIZE = 100, MAX_FOLDER_PAGE_SIZE = 100;
  /**
   * The ThumbHash the mock gives every processed asset's preview, standing in for one computed
   * from its pixels. The {@code placeholder} resource serves it as a PNG, like the CDN.
   */
  static final String MOCK_THUMBHASH = "1QcSHQRnh493V4dIh4eXh1h4kJUI";
  /** The page the mock serves at {@code /embed}, standing in for the CDN's embed page. */
  private static final String MOCK_EMBED_HTML =
      "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Embed</title></head><body></body></html>";
  /** The size of the waveform the API makes as an audio asset's preview. */
  private static final int WAVEFORM_WIDTH = 1200, WAVEFORM_HEIGHT = 300;
  /** Audio and video formats browsers play as uploaded, so the API serves them as stored. */
  private static final Set<String> BROWSER_SAFE_MEDIA_FORMATS = Set.of(
      "video/mp4", "audio/mpeg", "audio/aac", "audio/mp4", "audio/x-m4a", "audio/ogg");
  /** Spreadsheets, which have no rendered file or preview. */
  private static final Set<String> SPREADSHEET_MIME_TYPES = Set.of(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel.sheet.macroenabled.12",
      "application/vnd.ms-excel",
      "application/vnd.oasis.opendocument.spreadsheet");

  final MockCalmLensServerClient.Storage storage = new MockCalmLensServerClient.Storage();
  private final MockCalmLensServerClient.Options options;
  private final String projectId, apiBase, cdnBase;
  private final Map<String, Saved> idempotent = new HashMap<>();
  /** Open multipart uploads by asset ID: their queue choice and declared total size. */
  private final Map<String, JsonObject> uploads = new HashMap<>();
  /** The processing options each asset was uploaded with, which the API keeps but doesn't return. */
  private final Map<String, JsonObject> processingOptions = new HashMap<>();
  private final Map<String, JsonObject> lenses = new LinkedHashMap<>();
  /** Whether the request being answered created a hash list, hash list entry or policy. */
  private boolean created;
  /** The key's grants once {@link MockCalmLensServerClient#setApiKeyGrants} replaced them, else null. */
  JsonArray grants;

  MockApi(String projectId, String apiBase, String cdnBase, MockCalmLensServerClient.Options options, String clientApiKey) {
    this.clientApiKey = clientApiKey;
    this.projectId = projectId;
    this.apiBase = apiBase;
    this.cdnBase = cdnBase;
    this.options = options;
  }

  long now() { return options.now.getAsLong(); }

  /** The mock client's API key, which signs the asset URLs the mock CDN accepts. */
  private final String clientApiKey;

  String createId(String prefix) { return options.createId.apply(prefix); }

  private static final String BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  private static final java.security.SecureRandom RANDOM = new java.security.SecureRandom();

  /** A new ID like the API's: {@code prefix}, {@code _} and 20 random base62 characters. */
  static String newId(String prefix) {
    StringBuilder id = new StringBuilder(prefix).append('_');
    byte[] bytes = new byte[40];
    while (id.length() < prefix.length() + 21) {
      RANDOM.nextBytes(bytes);
      for (byte value : bytes) {
        int unsigned = value & 0xff;
        // Bytes 248-255 are redrawn, so every character is equally likely.
        if (unsigned >= 248) continue;
        id.append(BASE62.charAt(unsigned % 62));
        if (id.length() == prefix.length() + 21) break;
      }
    }
    return id.toString();
  }

  // ------------------------------------------------------------------ Transport

  /** Whether a request is for the CDN rather than the API. */
  boolean isCdn(String url) { return url.split("\\?", 2)[0].startsWith(cdnBase + "/assets/"); }

  /** Every client method that sends a request, by its JavaScript method path, for {@code failNextRequest}. */
  static final Set<String> OPERATIONS = Set.of(
      "assets.list", "assets.iterate", "assets.search", "assets.retrieve", "assets.waitForDecision", "assets.update",
      "assets.listChildren", "assets.iterateChildren", "assets.findSimilar", "assets.listTimeline", "assets.iterateTimeline", "assets.create",
      "assets.classify", "assets.uploadPart", "assets.move", "assets.classifyFeatures", "assets.retry", "assets.completeBundle", "assets.decide", "assets.requestReview",
      "assets.retrieveByExternalId", "assets.removeContent", "assets.restore", "assets.rollback", "assets.listVersions", "assets.iterateVersions",
      "assets.delete", "assets.batch", "text.classify", "cdn.serve", "cdn.getAssetInfo", "events.list", "events.pages", "events.retrieveAsset",
      "folders.list", "folders.iterate", "folders.retrieve", "folders.create", "folders.update", "folders.delete", "folders.move",
      "authors.list", "authors.iterate", "authors.retrieve", "authors.listSignals", "authors.update", "authors.delete", "authors.export",
      "authors.deleteAvatar", "authors.updateProfile", "authors.endSessions",
      "discussions.import",
      "domains.list", "domains.iterate", "domains.create", "domains.retrieve", "domains.update", "domains.delete",
      "sharedPages.list", "sharedPages.iterate", "sharedPages.create", "sharedPages.retrieve", "sharedPages.update", "sharedPages.delete",
      "threads.list", "threads.iterate", "threads.create", "threads.retrieve", "threads.update", "threads.delete",
      "posts.list", "posts.iterate", "posts.retrieve", "posts.update", "posts.decide",
      "hashLists.list", "hashLists.iterate", "hashLists.retrieve", "hashLists.create", "hashLists.update", "hashLists.delete",
      "hashLists.listEntries", "hashLists.iterateEntries", "hashLists.addEntry", "hashLists.removeEntry",
      "policies.list", "policies.iterate", "policies.retrieve", "policies.create", "policies.update", "policies.reset",
      "policies.upgrade", "policies.setAutomaticUpdates", "policies.delete", "policies.retrieveAssigned", "policies.assign",
      "lenses.list", "lenses.iterate", "lenses.create", "lenses.retrieve", "lenses.update", "lenses.delete",
      "lenses.ensure",
      "uploaders.list", "uploaders.iterate", "uploaders.retrieve", "uploaders.create", "uploaders.update", "uploaders.ensure", "uploaders.delete",
      "projects.retrieveSettings", "projects.retrieveUsage", "projects.replaceSettings", "projects.updateSettings",
      "metadataFields.list", "metadataFields.retrieve", "metadataFields.create", "metadataFields.update", "metadataFields.ensure", "metadataFields.delete");

  /** A request URL's path after the API or CDN base URL, with its segments decoded. */
  String relativePath(String url) {
    String path = url.split("\\?", 2)[0];
    String base = isCdn(path) ? cdnBase : path.startsWith(apiBase + "/") ? apiBase : null;
    if (base == null) return java.net.URI.create(url).getRawPath();
    return "/" + String.join("/", segments(path.substring(base.length())));
  }

  /**
   * The client operations a request can come from, by their JavaScript method paths, for {@code
   * failNextRequest}. A request answers both a method and the helper that calls it, such as {@code
   * assets.retrieve} and {@code assets.waitForDecision}. A text upload is {@code text.classify}'s
   * request alone, and a file or URL upload {@code assets.classify}'s.
   */
  /** Whether a request is a text upload: a JSON body whose {@code content.plainText} is text, as {@code text.classify} sends. */
  private static boolean isTextUpload(MockCalmLensServerClient.Request request) {
    String type = request.header("Content-Type");
    if (request.body() == null || type == null || !type.startsWith("application/json") || request.header("X-CalmLens-Upload") != null) return false;
    try {
      JsonElement body = JsonParser.parseString(request.bodyText());
      if (!body.isJsonObject() || !(body.getAsJsonObject().get("content") instanceof JsonObject content)) return false;
      return content.get("plainText") instanceof JsonPrimitive text && text.isString();
    } catch (RuntimeException invalid) {
      return false;
    }
  }

  Set<String> operations(MockCalmLensServerClient.Request request) {
    String url = request.url().split("\\?", 2)[0];
    if (isCdn(url)) {
      List<String> parts = segments(url.substring(cdnBase.length()));
      return parts.size() == 4 && parts.get(3).equals("info") ? Set.of("cdn.getAssetInfo") : Set.of("cdn.serve");
    }
    if (!url.startsWith(apiBase + "/")) return Set.of();
    List<String> parts = segments(url.substring(apiBase.length()));
    String method = request.method();
    if (parts.size() >= 3 && parts.get(0).equals("projects")) {
      String route = method + " " + String.join("/", parts.subList(2, parts.size()));
      if (parts.size() == 4 && parts.get(2).equals("metadata-fields")) {
        return switch (method) {
          case "GET" -> Set.of("metadataFields.retrieve");
          case "PATCH" -> Set.of("metadataFields.update");
          case "DELETE" -> Set.of("metadataFields.delete");
          default -> Set.of();
        };
      }
      if (parts.size() == 5 && parts.get(2).equals("authors") && parts.get(4).equals("signals") && method.equals("GET"))
        return Set.of("authors.listSignals");
      if (parts.size() == 5 && parts.get(2).equals("authors") && parts.get(4).equals("export") && method.equals("GET"))
        return Set.of("authors.export");
      if (parts.size() == 5 && parts.get(2).equals("authors") && parts.get(4).equals("avatar") && method.equals("DELETE"))
        return Set.of("authors.deleteAvatar");
      if (parts.size() == 5 && parts.get(2).equals("authors") && parts.get(4).equals("profile") && method.equals("PATCH"))
        return Set.of("authors.updateProfile");
      if (parts.size() == 5 && parts.get(2).equals("authors") && parts.get(4).equals("sessions") && method.equals("DELETE"))
        return Set.of("authors.endSessions");
      if (parts.size() == 4 && parts.get(2).equals("authors")) {
        return switch (method) {
          case "GET" -> Set.of("authors.retrieve");
          case "PATCH" -> Set.of("authors.update");
          case "DELETE" -> Set.of("authors.delete");
          default -> Set.of();
        };
      }
      if (parts.size() == 5 && parts.get(2).equals("assets") && parts.get(3).equals("by-external-id") && method.equals("GET"))
        return Set.of("assets.retrieveByExternalId");
      return switch (route) {
        case "GET events" -> Set.of("events.list", "events.pages");
        case "PUT lenses" -> Set.of("lenses.ensure");
        case "GET lenses" -> Set.of("lenses.list", "lenses.iterate");
        case "POST lenses" -> Set.of("lenses.create");
        case "GET uploaders" -> Set.of("uploaders.list", "uploaders.iterate");
        case "POST uploaders" -> Set.of("uploaders.create");
        case "PUT uploaders" -> Set.of("uploaders.ensure");
        case "GET settings" -> Set.of("projects.retrieveSettings");
        case "GET usage" -> Set.of("projects.retrieveUsage");
        case "PUT settings" -> Set.of("projects.replaceSettings");
        case "PATCH settings" -> Set.of("projects.updateSettings");
        case "GET metadata-fields" -> Set.of("metadataFields.list");
        case "POST metadata-fields" -> Set.of("metadataFields.create");
        case "PUT metadata-fields" -> Set.of("metadataFields.ensure");
        case "GET folders" -> Set.of("folders.list", "folders.iterate");
        case "POST folders" -> Set.of("folders.create");
        case "GET authors" -> Set.of("authors.list", "authors.iterate");
        case "POST discussion-imports" -> Set.of("discussions.import");
        case "GET threads" -> Set.of("threads.list", "threads.iterate");
        case "POST threads" -> Set.of("threads.create");
        case "GET posts" -> Set.of("posts.list", "posts.iterate");
        case "GET domains" -> Set.of("domains.list", "domains.iterate");
        case "POST domains" -> Set.of("domains.create");
        case "GET shared-pages" -> Set.of("sharedPages.list", "sharedPages.iterate");
        case "POST shared-pages" -> Set.of("sharedPages.create");
        case "GET hash-lists" -> Set.of("hashLists.list", "hashLists.iterate");
        case "POST hash-lists" -> Set.of("hashLists.create");
        case "GET policy" -> Set.of("policies.retrieveAssigned");
        case "PUT policy" -> Set.of("policies.assign");
        case "GET assets/search" -> Set.of("assets.search");
        case "GET assets" -> Set.of("assets.list", "assets.iterate");
        case "POST assets/batch" -> Set.of("assets.batch");
        case "POST assets" -> "false".equals(request.query().get("wait")) ? Set.of("assets.create")
            : isTextUpload(request) ? Set.of("text.classify") : Set.of("assets.classify");
        default -> Set.of();
      };
    }
    if (parts.get(0).equals("policies") && parts.size() <= 3) {
      if (parts.size() == 1) return method.equals("GET") ? Set.of("policies.list", "policies.iterate") : Set.of("policies.create");
      return switch (method + " " + (parts.size() == 3 ? parts.get(2) : "")) {
        case "GET " -> Set.of("policies.retrieve");
        case "PATCH " -> Set.of("policies.update");
        case "DELETE " -> Set.of("policies.delete");
        case "POST reset" -> Set.of("policies.reset");
        case "POST upgrade" -> Set.of("policies.upgrade");
        case "PUT automatic-updates" -> Set.of("policies.setAutomaticUpdates");
        default -> Set.of();
      };
    }
    if (parts.size() < 2) return Set.of();
    String route = parts.get(0) + " " + method + " " + (parts.size() > 2 ? parts.get(2) : "");
    return switch (route) {
      case "assets GET " -> Set.of("assets.retrieve", "assets.waitForDecision");
      case "assets PATCH " -> Set.of("assets.update");
      case "assets DELETE " -> Set.of("assets.delete");
      case "assets GET children" -> Set.of("assets.listChildren", "assets.iterateChildren");
      case "assets GET similar" -> Set.of("assets.findSimilar");
      case "assets GET timeline" -> Set.of("assets.listTimeline", "assets.iterateTimeline");
      case "assets GET versions" -> Set.of("assets.listVersions", "assets.iterateVersions");
      case "assets POST restore" -> Set.of("assets.restore");
      case "assets POST rollback" -> Set.of("assets.rollback");
      case "assets DELETE content" -> Set.of("assets.removeContent");
      case "assets POST classify-features" -> Set.of("assets.classifyFeatures");
      case "assets POST retry" -> Set.of("assets.retry");
      case "assets POST complete" -> Set.of("assets.completeBundle");
      case "assets POST decisions" -> Set.of("assets.decide");
      case "assets POST review-requests" -> Set.of("assets.requestReview");
      case "assets POST move" -> Set.of("assets.move");
      case "assets POST parts", "assets GET parts" -> Set.of("assets.uploadPart");
      case "folders GET " -> Set.of("folders.retrieve");
      case "folders PATCH " -> Set.of("folders.update");
      case "folders DELETE " -> Set.of("folders.delete");
      case "folders POST move" -> Set.of("folders.move");
      case "hash-lists GET " -> Set.of("hashLists.retrieve");
      case "hash-lists PATCH " -> Set.of("hashLists.update");
      case "hash-lists DELETE " -> Set.of("hashLists.delete");
      case "hash-lists GET entries" -> Set.of("hashLists.listEntries", "hashLists.iterateEntries");
      case "lenses GET " -> Set.of("lenses.retrieve");
      case "lenses PATCH " -> Set.of("lenses.update");
      case "lenses DELETE " -> Set.of("lenses.delete");
      case "uploaders GET " -> Set.of("uploaders.retrieve");
      case "uploaders PATCH " -> Set.of("uploaders.update");
      case "uploaders DELETE " -> Set.of("uploaders.delete");
      case "hash-lists POST entries" -> Set.of("hashLists.addEntry");
      case "hash-lists DELETE entries" -> parts.size() == 4 ? Set.of("hashLists.removeEntry") : Set.of();
      case "domains GET " -> Set.of("domains.retrieve");
      case "domains PATCH " -> Set.of("domains.update");
      case "domains DELETE " -> Set.of("domains.delete");
      case "shared-pages GET " -> Set.of("sharedPages.retrieve");
      case "shared-pages PATCH " -> Set.of("sharedPages.update");
      case "shared-pages DELETE " -> Set.of("sharedPages.delete");
      case "threads GET " -> Set.of("threads.retrieve");
      case "threads PATCH " -> Set.of("threads.update");
      case "threads DELETE " -> Set.of("threads.delete");
      case "posts GET " -> Set.of("posts.retrieve");
      case "posts PATCH " -> Set.of("posts.update");
      case "posts POST decisions" -> Set.of("posts.decide");
      default -> Set.of();
    };
  }

  /** The methods a request can change state with: the API runs each under its {@code Idempotency-Key}. */
  private static final Set<String> WRITE_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");

  Transport.Response answer(MockCalmLensServerClient.Request request) throws IOException {
    if (options.completeProcessing) completeQueued();
    String url = request.url().split("\\?", 2)[0];
    if (isCdn(url)) {
      List<String> parts = segments(url.substring(cdnBase.length()));
      if (parts.size() >= 4) return cdn(request, parts);
    }
    if (!url.startsWith(apiBase + "/")) throw unsupported(request.method(), request.url());
    List<String> parts = segments(url.substring(apiBase.length()));
    Set<String> operations = operations(request);
    // Every write honours a key, as the API does; reads ignore it.
    String key = WRITE_METHODS.contains(request.method()) ? request.header("Idempotency-Key") : null;
    // HTTP stacks trim header values, so the API sees the key without surrounding whitespace.
    if (key != null) key = key.replaceAll("^[ \\t\\r\\n]+|[ \\t\\r\\n]+$", "");
    if (key != null && !IDEMPOTENCY_KEY.matcher(key).matches()) return error(new Failure(ErrorCodes.IDEMPOTENCY_INVALID_KEY));
    String type = request.header("Content-Type");
    String upload = Objects.requireNonNullElse(request.header("X-CalmLens-Upload"), "");
    boolean create = request.method().equals("POST") && parts.size() == 3 && parts.get(0).equals("projects") && parts.get(2).equals("assets");
    UploadForm.Parsed form = null;
    if (create && !upload.isEmpty() && UploadForm.isForm(type)) {
      try { form = UploadForm.read(Objects.requireNonNullElse(request.body(), new byte[0]), type); }
      catch (IllegalArgumentException invalid) { /* The route refuses it below. */ }
    }
    // Like the API, an upload form is told apart by its options and query (which declares its
    // size), not its file or boundary.
    String fingerprint = request.method() + " " + request.url() + " "
        + (form != null ? "multipart/form-data " + form.options() : digest(request.body()));
    // A first part's replay-only check sends the original options with an empty file: it reads the
    // asset that key started, as it is now, and never starts an upload.
    boolean replayOnly = "true".equals(request.header("Idempotency-Replay-Only"));
    if (replayOnly && (key == null || !upload.equals("part") || form == null || !"1".equals(request.query().get("partNumber"))))
      return error(new Failure(ErrorCodes.VALIDATION_INVALID_REQUEST, "A replay-only check must be an upload's first part"));
    if (key != null && idempotent.containsKey(key)) {
      Saved saved = idempotent.get(key);
      if (!saved.fingerprint().equals(fingerprint)) return error(new Failure(ErrorCodes.IDEMPOTENCY_KEY_REUSED));
      if (replayOnly) {
        String id = JsonParser.parseString(new String(saved.body(), StandardCharsets.UTF_8)).getAsJsonObject().get("id").getAsString();
        JsonObject stored = storage.assets.get(id);
        if (stored == null) return respond(204, null, new byte[0]);
        byte[] current = Json.write(publish(stored)).getBytes(StandardCharsets.UTF_8);
        return respond(200, "application/json", current, "Idempotent-Replayed", "true");
      }
      return respond(saved.status(), "application/json", saved.body(), "Idempotent-Replayed", "true");
    }
    if (replayOnly) return respond(204, null, new byte[0]);
    JsonObject body = new JsonObject();
    if (request.body() != null && type != null && type.startsWith("application/json")) {
      JsonElement parsed = JsonParser.parseString(request.bodyText());
      if (parsed.isJsonObject()) body = parsed.getAsJsonObject();
    }
    byte[] raw = request.body();
    JsonElement result;
    created = false;
    try {
      if (create) {
        // Like the API: asset fields belong in the body, and raw content in an upload form.
        List<String> named = UploadForm.OPTION_KEYS.stream().filter(request.query()::containsKey).collect(Collectors.toList());
        if (!named.isEmpty())
          throw new Failure(ErrorCodes.UPLOAD_OPTIONS_IN_QUERY, 400, "Send the asset's name and fields in the request body, not in the query string.", Map.of("fields", named));
        if (!upload.isEmpty()) {
          String media = type == null ? "" : type.split(";", 2)[0].strip();
          if (!UploadForm.isForm(type)) {
            Map<String, Object> details = new LinkedHashMap<>();
            details.put("contentType", media.isEmpty() ? null : media);
            throw new Failure(ErrorCodes.REQUEST_UNSUPPORTED_CONTENT_TYPE, 415, "Send a raw upload as multipart/form-data: an options part, then a file part.", details);
          }
          UploadForm.Parsed parsed;
          try { parsed = form != null ? form : UploadForm.read(Objects.requireNonNullElse(raw, new byte[0]), type); }
          catch (IllegalArgumentException invalid) { throw new Failure(ErrorCodes.UPLOAD_PAYLOAD_INVALID, invalid.getMessage()); }
          body = uploadOptions(parsed.options());
          raw = parsed.file();
        }
      }
      result = dispatch(request.method(), parts, query(request.query()), body, raw, upload);
    } catch (Failure failure) {
      // A failed request frees its key, as the API does.
      return error(failure.forOperation(operations));
    }
    // Like the API: deletes other than an asset's answer 200 with an empty object, a new folder, hash list, hash list
    // entry or policy is 201 Created and a queued batch 202 Accepted.
    byte[] bytes = Json.write(result == null ? new JsonObject() : publish(result)).getBytes(StandardCharsets.UTF_8);
    int status = operations.contains("folders.create") || created ? 201 : operations.contains("assets.batch") ? 202 : 200;
    if (key != null) idempotent.put(key, new Saved(fingerprint, status, bytes));
    return respond(status, "application/json", bytes);
  }

  /** An upload form's options, checked like the API's strict schema. */
  private static JsonObject uploadOptions(String text) throws Failure {
    JsonElement parsed;
    try { parsed = JsonParser.parseString(text); } catch (RuntimeException invalid) { parsed = null; }
    if (parsed == null || !parsed.isJsonObject())
      throw new Failure(ErrorCodes.UPLOAD_PAYLOAD_INVALID, "The options part must be a JSON object with the asset's fields");
    JsonObject options = parsed.getAsJsonObject();
    for (String key : options.keySet())
      if (!UploadForm.OPTION_KEYS.contains(key)) throw Failure.unknownField("", key);
    if (!(options.get("name") instanceof JsonPrimitive name) || !name.isString()) throw Failure.validation("validation/invalid-type", "name", options.get("name"));
    return options;
  }

  private static IOException unsupported(String method, String path) {
    return new IOException("MockCalmLensServerClient does not emulate " + method + " " + path + "; enqueue a response for it");
  }

  private static Transport.Response respond(int status, String contentType, byte[] body, String... extra) {
    return respond(MockCalmLensServerClient.requestId(), status, contentType, body, extra);
  }

  private static Transport.Response respond(String requestId, int status, String contentType, byte[] body, String... extra) {
    Map<String, List<String>> headers = new LinkedHashMap<>();
    headers.put("X-Request-Id", List.of(requestId));
    if (contentType != null) headers.put("Content-Type", List.of(contentType));
    headers.put("Content-Length", List.of(String.valueOf(body.length)));
    for (int i = 0; i < extra.length; i += 2) headers.put(extra[i], List.of(extra[i + 1]));
    return new Transport.Response(status, headers, body);
  }

  /** The API's error body, {@code {code, message, requestId, traceId, details}}, with {@code requestId} as in the header. */
  static Transport.Response error(Failure failure) {
    String requestId = MockCalmLensServerClient.requestId();
    JsonObject body = new JsonObject();
    body.addProperty("code", failure.code);
    body.addProperty("message", failure.getMessage());
    body.addProperty("requestId", requestId);
    body.addProperty("traceId", "mock-trace-" + failure.code);
    body.add("details", failure.details == null ? new JsonObject() : Json.WRITE.toJsonTree(failure.details));
    return respond(requestId, failure.status, "application/json", Json.write(body).getBytes(StandardCharsets.UTF_8));
  }

  private static List<String> segments(String path) {
    List<String> parts = new ArrayList<>();
    for (String part : path.split("/")) if (!part.isEmpty()) parts.add(URLDecoder.decode(part.replace("+", "%2B"), StandardCharsets.UTF_8));
    return parts;
  }

  private static String digest(byte[] body) {
    try {
      return Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(body == null ? new byte[0] : body));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  /** Decodes query values: numbers and booleans. */
  private static JsonObject query(Map<String, String> raw) {
    JsonObject query = new JsonObject();
    raw.forEach((key, value) -> {
      // A whole number where one is wanted, as the API's query parsing reads it; anything else is
      // kept as the text sent, which the API reports as the wrong type.
      JsonPrimitive number = INT_QUERY.contains(key) ? queryNumber(value) : null;
      if (number != null && isWhole(number)) query.add(key, number);
      else if (BOOL_QUERY.contains(key) && (value.equals("true") || value.equals("false"))) query.addProperty(key, value.equals("true"));
      else query.addProperty(key, value);
    });
    return query;
  }

  // ------------------------------------------------------------------ JSON helpers

  static String str(JsonObject object, String key) {
    JsonElement value = object == null ? null : object.get(key);
    return value == null || value.isJsonNull() || !value.isJsonPrimitive() ? null : value.getAsString();
  }

  private static boolean bool(JsonObject object, String key) {
    JsonElement value = object.get(key);
    return value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isBoolean() && value.getAsBoolean();
  }

  /** Whether {@code object[key]} is {@code false}, as a query's {@code wait=false} reads. */
  private static boolean isFalse(JsonObject object, String key) {
    JsonElement value = object.get(key);
    return value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isBoolean() && !value.getAsBoolean();
  }

  private static long number(JsonObject object, String key, long fallback, String name, long min, long max) throws Failure {
    JsonElement value = object.get(key);
    if (value == null || value.isJsonNull()) return fallback;
    if (!value.isJsonPrimitive() || !value.getAsJsonPrimitive().isNumber() || value.getAsLong() < min || value.getAsLong() > max)
      throw new Failure(ErrorCodes.UPLOAD_PAYLOAD_INVALID, name + " must be from " + min + " to " + max);
    return value.getAsLong();
  }

  /** A whole-number query value from 1 to {@code max}, refused like the API's query schemas. */
  private static long bounded(JsonObject object, String key, long fallback, long max) throws Failure {
    JsonElement value = object.get(key);
    if (value == null || value.isJsonNull()) return fallback;
    // A query value the API can't read as a whole number is reported as the text sent.
    if (!value.isJsonPrimitive() || !isWhole(value.getAsJsonPrimitive())) throw Failure.validation("validation/invalid-type", key, value);
    if (value.getAsLong() < 1) throw Failure.validation("validation/too-small", key, value);
    if (value.getAsLong() > max) throw Failure.validation("validation/too-big", key, value);
    return value.getAsLong();
  }

  private static final Pattern JS_NUMBER = Pattern.compile("[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?");

  /**
   * A query value as the API's query parsing reads it where a number is wanted (JavaScript's
   * {@code Number}): the number, or null for text that isn't one.
   */
  static JsonPrimitive queryNumber(String text) {
    String trimmed = text.strip();
    if (!JS_NUMBER.matcher(trimmed).matches()) return null;
    java.math.BigDecimal value = new java.math.BigDecimal(trimmed.startsWith("+") ? trimmed.substring(1) : trimmed);
    return new JsonPrimitive(isWhole(value) && value.abs().compareTo(java.math.BigDecimal.valueOf(Long.MAX_VALUE)) <= 0
        ? (Number) value.longValueExact() : (Number) value.doubleValue());
  }

  private static boolean isWhole(java.math.BigDecimal value) { return value.signum() == 0 || value.stripTrailingZeros().scale() <= 0; }

  private static boolean isWhole(JsonPrimitive number) { return number.isNumber() && isWhole(number.getAsBigDecimal()); }

  private static boolean isString(JsonElement value) { return value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isString(); }

  private static final Pattern LENS_IDENTIFIER = Pattern.compile("[a-z0-9-]+");

  /** Refuses a lens's identifier as the API's schema does: 1 to 50 lowercase letters, numbers and hyphens. */
  private static void checkLensIdentifier(JsonObject lens, String prefix) throws Failure {
    JsonElement identifier = lens.get("identifier");
    if (!isString(identifier)) throw Failure.validation("validation/invalid-type", prefix + "identifier", identifier);
    String text = identifier.getAsString();
    if (text.isEmpty()) throw Failure.validation("validation/too-small", prefix + "identifier", identifier);
    if (text.length() > 50) throw Failure.validation("validation/too-big", prefix + "identifier", identifier);
    if (!LENS_IDENTIFIER.matcher(text).matches()) throw Failure.validation("validation/invalid-format", prefix + "identifier", identifier);
  }

  /** A colour the renderers take: hex of 3, 4, 6 or 8 digits with an optional {@code #}, or {@code transparent}. */
  private static final Pattern TRANSFORM_COLOUR = Pattern.compile("^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$");
  /** The colour options' keys, in a fixed order, with {@code *} for a list's items. */
  private static final List<String> TRANSFORM_COLOUR_KEYS = com.calmlens.internal.CdnUrls.TRANSFORM_COLOUR_KEYS.stream().sorted().toList();
  /** The Latin Extended-A and punctuation characters beyond Latin-1 that every overlay font draws. */
  private static final String LATIN_EXT_A_CHARACTERS = "ĀāĂăĄąĆćČčĎďĒēĘęĚěĞğĪīİıŁłŃńŇňŌōŐőŒœŘřŚśŞşŠšŤťŪūŮůŰűŹźŻżŽž";
  private static final String OVERLAY_PUNCTUATION = "‘’‚“”„–—…•€™‹›";

  /** Whether every overlay font draws a character: printable ASCII, Latin-1 less the soft hyphen, European Latin Extended-A, common punctuation, and newline. */
  private static boolean isOverlayCharacter(int character) {
    return character == '\n'
        || character >= 0x20 && character <= 0x7e
        || character >= 0xa0 && character <= 0xff && character != 0xad
        || LATIN_EXT_A_CHARACTERS.indexOf(character) >= 0
        || OVERLAY_PUNCTUATION.indexOf(character) >= 0;
  }

  /**
   * The dotted keys of transform options the CDN's own checks refuse beyond the schema, as the
   * API's {@code validateTransformOptions} does: overlay text with a character the overlay fonts
   * can't draw, and a colour option that isn't hex or {@code transparent}.
   */
  private static List<String> undrawableTransformKeys(JsonElement options) {
    List<String> keys = new ArrayList<>();
    if (!(options instanceof JsonObject object)) return keys;
    if (object.get("overlays") instanceof JsonArray overlays)
      for (int index = 0; index < overlays.size(); index++)
        if (overlays.get(index) instanceof JsonObject overlay && isString(overlay.get("text"))
            && !overlay.get("text").getAsString().codePoints().allMatch(MockApi::isOverlayCharacter))
          keys.add("overlays." + index + ".text");
    for (String key : TRANSFORM_COLOUR_KEYS) addInvalidColours(object, key.split("\\."), 0, "", keys);
    return keys;
  }

  private static void addInvalidColours(JsonElement value, String[] parts, int at, String field, List<String> keys) {
    if (at == parts.length) {
      if (isString(value) && !value.getAsString().equals("transparent") && !TRANSFORM_COLOUR.matcher(value.getAsString()).matches()) keys.add(field);
      return;
    }
    String prefix = field.isEmpty() ? "" : field + ".";
    if (parts[at].equals("*")) {
      if (value instanceof JsonArray items)
        for (int index = 0; index < items.size(); index++) addInvalidColours(items.get(index), parts, at + 1, prefix + index, keys);
    } else if (value instanceof JsonObject object && object.has(parts[at])) {
      addInvalidColours(object.get(parts[at]), parts, at + 1, prefix + parts[at], keys);
    }
  }

  /** Refuses a lens's transform as the API's schema does when the CDN couldn't draw its colours or overlay text. */
  private static void checkLensTransform(JsonObject lens, String prefix) throws Failure {
    List<String> keys = undrawableTransformKeys(lens.get("transform"));
    if (!keys.isEmpty())
      throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, prefix + "transform." + keys.get(0), transformValue(lens.get("transform"), keys.get(0)));
  }

  /** The value at a dotted transform key, whose numeric parts index lists. */
  private static JsonElement transformValue(JsonElement options, String key) {
    JsonElement current = options;
    for (String part : key.split("\\."))
      current = current instanceof JsonObject object ? object.get(part)
          : current instanceof JsonArray items && part.chars().allMatch(Character::isDigit) && Integer.parseInt(part) < items.size() ? items.get(Integer.parseInt(part)) : null;
    return current;
  }

  private static JsonElement path(JsonObject object, String dotted) {
    JsonElement current = object;
    for (String key : dotted.split("\\."))
      current = current != null && current.isJsonObject() ? current.getAsJsonObject().get(key) : null;
    return current;
  }

  private static JsonElement nullable(String value) { return value == null ? JsonNull.INSTANCE : new JsonPrimitive(value); }

  private static final int MAX_METADATA_KEYS = 100;
  private static final int MAX_METADATA_BYTES = 16_384;
  private static final int MAX_ALT_TEXT_LENGTH = 500;
  private static final Pattern ISO_DATE_VALUE = Pattern.compile(
      "^(\\d{4}-\\d{2}-\\d{2})(?:[T ](\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?)(Z|[+-]\\d{2}:?\\d{2})?)?$",
      Pattern.CASE_INSENSITIVE);

  /** Normalizes a {@code metadata} map or legacy {@code [{ id, value }]} array into a {@link JsonObject}. */
  private static JsonObject normalizeMetadata(JsonElement metadata) {
    if (metadata == null || metadata.isJsonNull()) return new JsonObject();
    if (metadata.isJsonObject()) return metadata.getAsJsonObject();
    if (!metadata.isJsonArray()) return new JsonObject();
    JsonObject normalized = new JsonObject();
    for (JsonElement element : metadata.getAsJsonArray()) {
      if (element.isJsonObject() && isString(element.getAsJsonObject().get("id"))) {
        JsonObject item = element.getAsJsonObject();
        JsonElement value = item.get("value");
        normalized.add(item.get("id").getAsString(), value == null ? JsonNull.INSTANCE : value.deepCopy());
      }
    }
    return normalized;
  }

  /**
   * Validates an asset's {@code metadata} map or legacy {@code [{ id, value }]} array, its keys,
   * values and any declared field types, returning a normalized copy with nulls removed.
   */
  private JsonObject checkMetadata(JsonElement metadata) throws Failure {
    if (metadata == null || metadata.isJsonNull()) return new JsonObject();
    boolean fromArray = metadata.isJsonArray();
    JsonObject map;
    if (fromArray) {
      JsonArray items = metadata.getAsJsonArray();
      map = new JsonObject();
      for (int index = 0; index < items.size(); index++) {
        JsonElement element = items.get(index);
        if (!element.isJsonObject()) throw Failure.validation("validation/invalid-type", "metadata." + index, element);
        JsonObject item = element.getAsJsonObject();
        JsonElement id = item.get("id");
        if (!isString(id)) throw Failure.validation("validation/invalid-type", "metadata." + index + ".id", id);
        String idText = id.getAsString();
        if (idText.isEmpty() || idText.length() >= 256)
          throw Failure.validation("validation/invalid-value", "metadata." + index + ".id", id);
        if (!item.has("value"))
          throw Failure.validation("validation/invalid-value", "metadata." + index + ".value", null);
        JsonElement value = item.get("value");
        map.add(idText, value == null ? JsonNull.INSTANCE : value.deepCopy());
      }
      if (items.size() > MAX_METADATA_KEYS || Json.write(metadata).getBytes(StandardCharsets.UTF_8).length > MAX_METADATA_BYTES)
        throw Failure.validation("validation/too-big", "metadata", metadata);
    } else if (metadata.isJsonObject()) {
      map = metadata.getAsJsonObject();
      if (map.size() > MAX_METADATA_KEYS || Json.write(metadata).getBytes(StandardCharsets.UTF_8).length > MAX_METADATA_BYTES)
        throw Failure.validation("validation/too-big", "metadata", map);
    } else {
      throw Failure.validation("validation/invalid-value", "metadata", metadata);
    }
    JsonObject cleaned = new JsonObject();
    for (Map.Entry<String, JsonElement> entry : map.entrySet()) {
      String key = entry.getKey();
      if (!fromArray) {
        if (key.isEmpty()) throw Failure.validation("validation/too-small", "metadata", metadata);
        if (key.length() > 128) throw Failure.validation("validation/too-big", "metadata." + key, metadata);
      }
      JsonElement value = entry.getValue();
      if (value == null || value.isJsonNull()) continue;
      if (!value.isJsonPrimitive()) throw Failure.validation("validation/invalid-type", "metadata." + key, value);
      JsonPrimitive primitive = value.getAsJsonPrimitive();
      if (primitive.isNumber() && !Double.isFinite(primitive.getAsDouble()))
        throw Failure.validation("validation/invalid-type", "metadata." + key, value);
      validateMetadataFieldValue(key, primitive);
      cleaned.add(key, value.deepCopy());
    }
    return cleaned;
  }

  /** Enforces any matching declared metadata field type against a non-null primitive value. */
  private void validateMetadataFieldValue(String key, JsonPrimitive value) throws Failure {
    JsonObject field = metadataFieldList.stream().filter(f -> key.equals(str(f, "id"))).findFirst().orElse(null);
    if (field == null) return;
    String path = "metadata." + key;
    switch (str(field, "type")) {
      case "string" -> {
        if (!value.isString()) throw Failure.validation("validation/invalid-type", path, value);
      }
      case "number" -> {
        if (!value.isNumber() || !Double.isFinite(value.getAsDouble()))
          throw Failure.validation("validation/invalid-type", path, value);
      }
      case "boolean" -> {
        if (!value.isBoolean()) throw Failure.validation("validation/invalid-type", path, value);
      }
      case "date" -> {
        if (!value.isString()) throw Failure.validation("validation/invalid-type", path, value);
        String text = value.getAsString();
        Matcher match = ISO_DATE_VALUE.matcher(text);
        if (!match.matches()) throw Failure.validation("validation/invalid-value", path, value);
        try {
          java.time.LocalDate.parse(match.group(1));
          if (match.group(2) != null) java.time.LocalTime.parse(match.group(2));
          if (match.group(3) != null && !match.group(3).equalsIgnoreCase("Z")) java.time.ZoneOffset.of(match.group(3));
        } catch (RuntimeException invalid) {
          throw Failure.validation("validation/invalid-value", path, value);
        }
      }
      case "select" -> {
        if (!value.isString()) throw Failure.validation("validation/invalid-type", path, value);
        if (!field.getAsJsonArray("allowedValues").contains(value)) throw Failure.validation("validation/invalid-value", path, value);
      }
      case "url" -> {
        if (!value.isString()) throw Failure.validation("validation/invalid-type", path, value);
        try {
          java.net.URI uri = new java.net.URI(value.getAsString());
          String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
          if ((!scheme.equals("http") && !scheme.equals("https")) || uri.getHost() == null || uri.getHost().isEmpty())
            throw Failure.validation("validation/invalid-value", path, value);
        } catch (java.net.URISyntaxException invalid) {
          throw Failure.validation("validation/invalid-value", path, value);
        }
      }
      default -> {}
    }
  }

  /** Validates and trims an asset's {@code altText}: blank strings normalize to JSON null. */
  private static JsonElement checkAltText(JsonElement altText) throws Failure {
    if (altText == null || altText.isJsonNull()) return JsonNull.INSTANCE;
    if (!isString(altText)) throw Failure.validation("validation/invalid-type", "altText", altText);
    String trimmed = altText.getAsString().strip();
    if (trimmed.length() > MAX_ALT_TEXT_LENGTH) throw Failure.validation("validation/too-big", "altText", altText);
    return trimmed.isEmpty() ? JsonNull.INSTANCE : new JsonPrimitive(trimmed);
  }

  // ------------------------------------------------------------------ Routes

  private JsonElement dispatch(String method, List<String> parts, JsonObject q, JsonObject body, byte[] raw, String upload)
      throws Failure, IOException {
    long now = now();
    if (parts.size() >= 3 && parts.get(0).equals("projects")) {
      if (!parts.get(1).equals(projectId)) throw new Failure(ErrorCodes.API_KEY_PROJECT_MISMATCH);
      switch (method + " " + String.join("/", parts.subList(2, parts.size()))) {
        case "GET events": return events(q);
        case "PUT lenses": return putLenses(body);
        case "GET lenses": return page(new ArrayList<>(lenses.values()), q, Json.write(new JsonPrimitive(projectId + "/lenses")), null);
        case "POST lenses": return createLens(body);
        case "GET uploaders": return listUploaders(q);
        case "POST uploaders": created = true; return createUploader(body, now);
        case "PUT uploaders": return ensureUploaders(body, now);
        case "GET settings": return toProjectSettings();
        case "GET usage": return toProjectUsage(q);
        case "PUT settings": return replaceProjectSettings(body);
        case "PATCH settings": return patchProjectSettings(body);
        case "GET metadata-fields": return toMetadataFields();
        case "POST metadata-fields": created = true; return createMetadataField(body);
        case "PUT metadata-fields": return ensureMetadataFields(body);
        case "GET folders": return listFolders(q);
        case "POST folders": return createFolder(body, now);
        case "GET authors": return listAuthors(q);
        case "POST discussion-imports": return importDiscussions(body, now);
        case "GET threads": return listThreads(q);
        case "POST threads": created = true; return createThread(body, now);
        case "GET posts": return listPosts(q);
        case "GET domains": return listDomains(q);
        case "POST domains": return createDomain(body, now);
        case "GET shared-pages": return listSharedPages(q, now);
        case "POST shared-pages": return createSharedPage(body, now);
        case "GET hash-lists": return page(projectHashLists(), q, Json.write(new JsonPrimitive(projectId + "/hash-lists")), null);
        case "POST hash-lists": return createHashList(body, now);
        case "GET policy": return toPolicy(policy(ensurePolicies()));
        case "PUT policy": return assignPolicy(body);
        case "GET assets/search": return search(q);
        case "GET assets": return listAssets(q);
        case "POST assets": return createAsset(upload, q, body, raw, now);
        case "POST assets/batch": return batch(body, now);
        default: break;
      }
      if (parts.size() == 4 && parts.get(2).equals("metadata-fields")) {
        return switch (method) {
          case "GET" -> getMetadataField(parts.get(3));
          case "PATCH" -> updateMetadataField(parts.get(3), body);
          case "DELETE" -> deleteMetadataField(parts.get(3), q);
          default -> throw unsupported(method, "/" + String.join("/", parts));
        };
      }
      if (parts.size() == 5 && parts.get(2).equals("authors") && parts.get(4).equals("signals") && method.equals("GET")) {
        // The mock records no bot or spam signals: a known author has none.
        coercedWhole(q.get("pageSize"), "pageSize", 1, 100);
        author(parts.get(3));
        JsonObject signals = new JsonObject();
        signals.add("items", new JsonArray());
        return signals;
      }
      if (parts.size() == 5 && parts.get(2).equals("authors") && parts.get(4).equals("export") && method.equals("GET"))
        return exportAuthor(parts.get(3));
      // The mock keeps no pictures, so there is none to remove.
      if (parts.size() == 5 && parts.get(2).equals("authors") && parts.get(4).equals("avatar") && method.equals("DELETE"))
        return toAuthor(author(parts.get(3)), true);
      if (parts.size() == 5 && parts.get(2).equals("authors") && parts.get(4).equals("profile") && method.equals("PATCH"))
        return updateAuthorProfile(parts.get(3), body);
      // The mock keeps no comments sessions, so there is none to end.
      if (parts.size() == 5 && parts.get(2).equals("authors") && parts.get(4).equals("sessions") && method.equals("DELETE")) {
        author(parts.get(3));
        return new JsonObject();
      }
      if (parts.size() == 4 && parts.get(2).equals("authors")) {
        switch (method) {
          case "GET": return toAuthor(author(parts.get(3)), true);
          case "PATCH": return updateAuthor(parts.get(3), body, now);
          case "DELETE": {
            deleteAuthor(parts.get(3), now);
            return null;
          }
          default: break;
        }
      }
      if (parts.size() == 5 && parts.get(2).equals("assets") && parts.get(3).equals("by-external-id") && method.equals("GET")) {
        String externalId = parts.get(4);
        JsonObject holder = externalIdHolder(externalId, null);
        if (holder == null) throw new Failure(ErrorCodes.ASSET_NOT_FOUND, "Asset not found");
        return holder;
      }
    } else if (parts.get(0).equals("policies") && parts.size() == 1) {
      if (method.equals("GET")) return listPolicies(q);
      if (method.equals("POST")) return createPolicy(body, now);
    } else if (parts.size() == 4 && parts.get(0).equals("hash-lists") && parts.get(2).equals("entries") && method.equals("DELETE")) {
      hashList(parts.get(1));
      JsonObject entry = storage.hashListEntries.get(parts.get(3));
      if (entry == null || !projectId.equals(str(entry, "projectId")) || !parts.get(1).equals(str(entry, "hashListId"))) {
        throw new Failure(ErrorCodes.HASH_LIST_ENTRY_NOT_FOUND, "Hash list entry not found");
      }
      storage.hashListEntries.remove(parts.get(3));
      return null;
    } else if (parts.size() == 2 || parts.size() == 3) {
      String suffix = parts.size() == 3 ? parts.get(2) : "";
      if (parts.get(0).equals("assets")) return assetRoute(method, parts.get(1), suffix, q, body, raw, now);
      if (parts.get(0).equals("folders")) return folderRoute(method, parts.get(1), suffix, body, now);
      if (parts.get(0).equals("hash-lists")) return hashListRoute(method, parts.get(1), suffix, q, body, now);
      if (parts.get(0).equals("domains") && parts.size() == 2) return domainRoute(method, parts.get(1), body, now);
      if (parts.get(0).equals("shared-pages") && parts.size() == 2) return sharedPageRoute(method, parts.get(1), body, now);
      if (List.of("threads", "posts").contains(parts.get(0))) return discussionRoute(parts.get(0), method, parts.get(1), suffix, body, now);
      if (parts.get(0).equals("policies")) return policyRoute(method, parts.get(1), suffix, body, now);
      if (parts.get(0).equals("lenses") && parts.size() == 2) return lensRoute(method, parts.get(1), body);
      if (parts.get(0).equals("uploaders") && parts.size() == 2) {
        return switch (method) {
          case "GET" -> uploader(parts.get(1));
          case "PATCH" -> updateUploader(parts.get(1), body, now);
          case "DELETE" -> deleteUploader(parts.get(1));
          default -> throw unsupported(method, "/" + String.join("/", parts));
        };
      }
    }
    throw unsupported(method, "/" + String.join("/", parts));
  }

  /**
   * GET /projects/:projectId/assets: newest first unless sorted.
   * Like the API (listedAssetCondition), the trash is left out unless {@code
   * trashed=true} lists only it, and earlier versions, replaced by a newer upload with their
   * external ID, are never listed.
   */
  private JsonObject listAssets(JsonObject q) throws Failure {
    String filter = str(q, "filter"), uploaderId = str(q, "uploaderId");
    // Like the API, the query is validated before the filter is read.
    bounded(q, "pageSize", DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    sort(q, List.of("createdAt", "id"), 2);
    JsonElement rawTrashed = q.get("trashed");
    String trashedText = rawTrashed == null || rawTrashed.isJsonNull() ? null : rawTrashed.getAsString();
    if (trashedText != null && !trashedText.equals("true") && !trashedText.equals("false"))
      throw Failure.validation("validation/invalid-type", "trashed", rawTrashed);
    Predicate<JsonObject> accepted = accepted(q);
    boolean trashed = "true".equals(trashedText);
    // Like the API (trashListCondition): the trash lists only the folders where the key holds
    // assets:trash, and is refused when it holds it nowhere.
    boolean everyFolder = !hasGrants();
    if (trashed && !everyFolder && !holdsAnywhere("assets:trash"))
      throw Failure.of(ErrorCodes.AUTH_PERMISSION_DENIED, Map.of("permission", "assets:trash"));
    List<JsonObject> items = projectAssets().stream()
        .filter(asset -> isTrashed(asset) == trashed && str(asset, "replacedByAssetId") == null)
        .filter(asset -> !trashed || everyFolder || hasGrant(str(asset, "folderId"), clientApiKey, "assets:trash"))
        .filter(asset -> (uploaderId == null || uploaderId.equals(str(asset, "uploaderId"))))
        .filter(accepted)
        .collect(Collectors.toList());
    if (filter != null && !filter.isBlank()) items = items.stream().filter(rsql(filter)).collect(Collectors.toList());
    JsonArray scope = new JsonArray();
    scope.add(projectId);
    scope.add(nullable(uploaderId));
    scope.add(nullable(filter));
    scope.add(nullable(str(q, "accept")));
    scope.add(trashed);
    return page(items, q, Json.write(scope), null);
  }

  /** Whether an asset is in the project's trash. */
  private static boolean isTrashed(JsonObject asset) {
    JsonElement trashedAt = asset.get("trashedAt");
    return trashedAt != null && !trashedAt.isJsonNull();
  }

  /** The project's asset outside the trash; see {@link #asset(String, boolean)}. */
  JsonObject asset(String id) throws Failure { return asset(id, false); }

  /**
   * The project's asset with this ID. Like the API (uzeAssetWithAccessOrThrow), an asset in the
   * trash acts as deleted unless {@code includeTrashed} asks for it: only the trash's own operations
   * (retrieving with {@code includeTrashed}, restoring, deleting for good) and a test's own
   * controls see it, and the trash's operations check {@code assets:trash} with {@link
   * #requireGrant}.
   */
  JsonObject asset(String id, boolean includeTrashed) throws Failure {
    JsonObject asset = storage.assets.get(id);
    if (asset == null || !projectId.equals(str(asset, "projectId")) || isTrashed(asset) && !includeTrashed)
      throw new Failure(ErrorCodes.ASSET_NOT_FOUND, "Asset not found");
    return asset;
  }

  private JsonObject folder(String id) throws Failure {
    JsonObject folder = storage.folders.get(id);
    if (folder == null || !projectId.equals(str(folder, "projectId"))) throw new Failure(ErrorCodes.FOLDER_NOT_FOUND, "Folder not found");
    return folder;
  }

  private List<JsonObject> projectAssets() {
    return storage.assets.values().stream().filter(a -> projectId.equals(str(a, "projectId"))).collect(Collectors.toList());
  }

  private List<JsonObject> projectFolders() {
    return storage.folders.values().stream().filter(f -> projectId.equals(str(f, "projectId"))).collect(Collectors.toList());
  }

  /**
   * A URL upload's type: the type of its path's file extension ({@link MockUrlAssetTypes}),
   * compared lower-case without the query or fragment, or {@code website} for any other extension
   * or none. The mock fetches nothing, so the extension stands in for the fetched content's type.
   */
  static String urlAssetType(String url) {
    String path;
    try {
      path = Objects.requireNonNullElse(java.net.URI.create(url).getRawPath(), "");
    } catch (IllegalArgumentException invalid) {
      path = url.split("[?#]", 2)[0];
    }
    String segment = path.substring(path.lastIndexOf('/') + 1);
    int dot = segment.lastIndexOf('.');
    if (dot == -1) return "website";
    return MockUrlAssetTypes.EXTENSIONS.getOrDefault(segment.substring(dot + 1).toLowerCase(Locale.ROOT), "website");
  }

  /** An asset's type from its content type, as the API types uploads. */
  private static String assetType(String contentType) {
    String mime = contentType.toLowerCase(Locale.ROOT).split(";", 2)[0].strip();
    if (mime.equals("text/html") || mime.equals("application/xhtml+xml")) return "website";
    return mime.startsWith("image/") || List.of("jpg", "jpeg", "png", "gif", "webp", "avif").contains(mime) ? "image"
        : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio"
        : mime.startsWith("text/") || mime.equals("txt") ? "plaintext-document"
        : mime.contains("pdf") || mime.contains("document") || List.of("doc", "docx").contains(mime) ? "multimedia-document" : "file";
  }

  /** A URL's content for {@link MockCalmLensServerClient#serveUrl}: its bytes and {@code Content-Type}. */
  record ServedUrl(byte[] bytes, String type) {}

  /** Each served URL's content, by its normalized URL ({@link #servedUrlKey}). */
  private final Map<String, ServedUrl> servedUrls = new HashMap<>();
  /** Each image's perceptual hash and quality {@code setPerceptualHash} declared, by its bytes. */
  private final Map<java.nio.ByteBuffer, DeclaredHash> perceptualHashes = new HashMap<>();

  private record DeclaredHash(String hash, int quality) {}

  void setPerceptualHash(byte[] content, String hash, int quality) {
    if (content == null) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "content must be bytes or a string");
    String normalized = hash == null ? "" : hash.strip().toLowerCase(java.util.Locale.ROOT);
    if (!normalized.matches("[0-9a-f]{64}")) {
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "hash must be a PDQ hash of 64 hexadecimal characters");
    }
    if (quality < 0 || quality > 100) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "quality must be from 0 to 100");
    perceptualHashes.put(java.nio.ByteBuffer.wrap(content.clone()), new DeclaredHash(normalized, quality));
  }

  /** Makes a URL upload of {@code url} fetch {@code content} as {@code type}; registering it again replaces it. */
  void serveUrl(String url, byte[] content, String type) {
    String key = servedUrlKey(url);
    if (key == null) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "url must be an absolute URL");
    if (type == null || type.isBlank()) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "type must be a content type, such as image/png");
    if (content == null) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "content must be bytes or a string");
    servedUrls.put(key, new ServedUrl(content.clone(), type.strip()));
  }

  /**
   * A URL as served URLs are compared, as a browser's URL parser writes it: the scheme and host
   * lowercase, a default port dropped and an empty path as {@code /}. Null for a URL that isn't
   * absolute.
   */
  static String servedUrlKey(String url) {
    java.net.URI uri;
    try {
      uri = new java.net.URI(url == null ? "" : url.strip());
    } catch (java.net.URISyntaxException invalid) {
      return null;
    }
    if (!uri.isAbsolute() || uri.isOpaque() || uri.getRawAuthority() == null) return null;
    String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
    int port = uri.getPort();
    boolean defaultPort = port == -1 || scheme.equals("http") && port == 80 || scheme.equals("https") && port == 443;
    String host = uri.getHost() == null ? uri.getRawAuthority() : uri.getHost().toLowerCase(Locale.ROOT);
    String path = uri.getRawPath() == null || uri.getRawPath().isEmpty() ? "/" : uri.getRawPath();
    return scheme + "://" + (uri.getRawUserInfo() == null ? "" : uri.getRawUserInfo() + "@") + host + (defaultPort ? "" : ":" + port) + path
        + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery()) + (uri.getRawFragment() == null ? "" : "#" + uri.getRawFragment());
  }

  /**
   * The API's size limit for an upload of this type, sent in one request or in parts: audio and
   * video 50 MiB in one request or 2 GiB in parts, a PDF 2,000 MiB, another document 50 MiB, an
   * image 10 MiB in one request or 20 MiB in parts, and anything else 5,000 MiB.
   */
  private static long uploadLimit(String kind, String mime, boolean inParts) {
    String type = mime.toLowerCase(Locale.ROOT).split(";", 2)[0].strip();
    if (kind.equals("audio") || kind.equals("video")) return (inParts ? 2048 : 50) * MIB;
    if (type.equals("application/pdf")) return 2000 * MIB;
    if (com.calmlens.internal.UploadMimeTypes.DOCUMENTS.contains(type)) return 50 * MIB;
    if (kind.equals("image")) return inParts ? MAX_IMAGE_BYTES : 10 * MIB;
    return 5000 * MIB;
  }

  /** Refuses an upload over the API's limit for its type with {@code upload/too-large}, as the API does. */
  private static void checkUploadSize(String kind, String mime, long size, boolean inParts) throws Failure {
    long limit = uploadLimit(kind, mime, inParts);
    if (size <= limit) return;
    Map<String, Object> details = new LinkedHashMap<>();
    details.put("limitBytes", limit);
    details.put("source", "plan");
    throw new Failure(ErrorCodes.UPLOAD_TOO_LARGE, 413,
        inParts && kind.equals("image") ? "Multipart image uploads cannot exceed 20 MiB." : ErrorCodes.UPLOAD_TOO_LARGE, details);
  }

  /** Like the API: a declared {@code sizeInBytes} must be the size of the content sent. */
  private static void checkDeclaredSize(JsonObject q, long size, boolean part, boolean image) throws Failure {
    JsonElement declared = q.get("sizeInBytes");
    if (declared == null || jsNumber(declared) == size) return;
    throw new Failure(ErrorCodes.UPLOAD_PAYLOAD_INVALID, part ? "sizeInBytes must match the multipart upload payload size"
        : image ? "The streamed image's size doesn't match sizeInBytes" : "sizeInBytes must match the upload payload size");
  }

  /** Like the API: the parts may not overshoot a declared total, and must reach it at the end. */
  private static String totalSizeError(Long total, long received, boolean last) {
    return total != null && (received > total || last && received != total) ? ErrorCodes.UPLOAD_SIZE_MISMATCH : null;
  }

  /** Throws a size error code. */
  private static void check(String code) throws Failure {
    if (code != null) throw new Failure(code);
  }

  /** The nonces of single-use client tokens that created an asset: each uploads one. */
  private final Set<String> usedUploadTokens = new HashSet<>();
  /** The longest a signed client token lives, in milliseconds, and the clock difference the API allows. */
  private static final long CLIENT_TOKEN_MAX_TTL_MS = 3_600_000L, CLIENT_TOKEN_CLOCK_SKEW_MS = 60_000L;

  /**
   * Whether a project's {@code origins} include {@code origin}: an origin it lists exactly, web-view
   * origins such as {@code capacitor://localhost} included, or a loopback host listed with {@code
   * :*}, such as {@code http://localhost:*}, on any port or none.
   */
  private static boolean projectAllowsOrigin(JsonArray origins, String origin) {
    for (JsonElement element : origins) {
      String allowed = element.getAsString();
      if (allowed.equals(origin)) return true;
      if (allowed.endsWith(":*")) {
        String base = allowed.substring(0, allowed.length() - 2);
        if (origin.equals(base) || (origin.startsWith(base + ":") && origin.substring(base.length() + 1).matches("\\d{1,5}"))) return true;
      }
    }
    return false;
  }

  /**
   * A browser upload through an uploader, as {@code POST /uploaders/:id/assets} receives
   * it (UploaderUploads.ts), in the API's order: the uploader must exist and be on, the page's
   * origin be one of its project's (any origin when the project lists none), the token (when there is
   * one) verify against the client's API key for this project and uploader and not be expired, and a
   * {@code token} uploader needs one. A single-use token uploads one asset, and its external ID is
   * the upload's. The upload then goes through the uploader like an API-key upload naming it, queued
   * for processing.
   */
  JsonObject uploaderUpload(String uploaderId, String token, String origin, String name, byte[] content, String contentType, boolean queue) throws Failure {
    JsonObject uploader = uploader(uploaderId);
    if (!bool(uploader, "enabled")) throw new Failure(ErrorCodes.UPLOADER_DISABLED);
    // Like the API, a browser must send one of the project's origins, unless it explicitly allows any web origin.
    JsonObject settings = toProjectSettings().getAsJsonObject("settings");
    JsonArray origins = settings.getAsJsonArray("origins");
    if (origin == null ? !bool(settings, "nativeApps") : !bool(settings, "allowUploadsFromAnyOrigin") && !projectAllowsOrigin(origins, origin.toLowerCase(java.util.Locale.ROOT)))
      throw new Failure(ErrorCodes.UPLOADER_ORIGIN_NOT_ALLOWED);
    JsonObject claims = token == null ? null : verifyClientUploadToken(token, uploaderId);
    if ("token".equals(str(uploader, "access")) && claims == null) throw new Failure(ErrorCodes.CLIENT_TOKEN_REQUIRED);
    JsonObject uploadClaims = claims == null ? null : claims.getAsJsonObject("u");
    JsonObject authorClaims = claims == null || !(claims.get("a") instanceof JsonObject a) ? null : a;
    String nonce = uploadClaims == null ? null : str(uploadClaims, "n");
    if (nonce != null && usedUploadTokens.contains(nonce)) throw new Failure(ErrorCodes.CLIENT_TOKEN_USED);
    JsonObject fields = new JsonObject();
    fields.addProperty("name", name);
    fields.addProperty("uploaderId", uploaderId);
    if (uploadClaims != null && str(uploadClaims, "x") != null) fields.addProperty("externalId", str(uploadClaims, "x"));
    if (authorClaims != null && str(authorClaims, "u") != null) fields.addProperty("authorId", str(authorClaims, "u"));
    // Like the API, the upload joins the bundle its token names as one of its sub-assets.
    if (uploadClaims != null && str(uploadClaims, "p") != null) fields.addProperty("parentId", str(uploadClaims, "p"));
    if (uploadClaims != null && str(uploadClaims, "y") != null) fields.addProperty("policyId", str(uploadClaims, "y"));
    JsonObject query = new JsonObject();
    query.addProperty("wait", !queue);
    query.addProperty("contentType", contentType);
    if (nonce != null) usedUploadTokens.add(nonce);
    try {
      return createAsset("content", query, fields, content, now());
    } catch (Failure refused) {
      // Like the API, a refused upload frees its token again.
      if (nonce != null) usedUploadTokens.remove(nonce);
      throw refused;
    }
  }

  /** A client token's claims, when the client's API key signed it for this project and {@code uploaderId} and it is still good. */
  private JsonObject verifyClientUploadToken(String token, String uploaderId) throws Failure {
    int dot = token.lastIndexOf('.');
    if (!token.startsWith("clct_") || dot < 5 || token.indexOf('.', 5) != dot) throw new Failure(ErrorCodes.CLIENT_TOKEN_INVALID);
    String body = token.substring(5, dot), signature = token.substring(dot + 1);
    if (!signature.matches("[0-9a-f]{64}")) throw new Failure(ErrorCodes.CLIENT_TOKEN_INVALID);
    JsonObject claims;
    try {
      claims = com.google.gson.JsonParser.parseString(new String(java.util.Base64.getUrlDecoder().decode(body), StandardCharsets.UTF_8)).getAsJsonObject();
    } catch (RuntimeException unreadable) {
      throw new Failure(ErrorCodes.CLIENT_TOKEN_INVALID);
    }
    if (!(claims.get("v") instanceof JsonPrimitive v) || !v.isNumber() || v.getAsDouble() != 1
        || !projectId.equals(str(claims, "p"))
        || !(claims.get("u") instanceof JsonObject u)
        || !uploaderId.equals(str(u, "u"))
        || !(claims.get("e") instanceof JsonPrimitive e) || !e.isNumber())
      throw new Failure(ErrorCodes.CLIENT_TOKEN_INVALID);
    long now = now(), expiresAt = e.getAsLong();
    if (expiresAt <= now) throw new Failure(ErrorCodes.CLIENT_TOKEN_EXPIRED);
    if (expiresAt > now + CLIENT_TOKEN_MAX_TTL_MS + CLIENT_TOKEN_CLOCK_SKEW_MS) {
      long max = CLIENT_TOKEN_MAX_TTL_MS / 1000;
      throw new Failure(ErrorCodes.CLIENT_TOKEN_INVALID, ErrorCodes.httpStatus(ErrorCodes.CLIENT_TOKEN_INVALID).orElse(401), "The client token lasts longer than "
          + max + " seconds, the longest a client token may last. Sign it with a shorter expiresIn.", Map.of("maxExpiresInSeconds", max));
    }
    try {
      String secret = java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(clientApiKey.getBytes(StandardCharsets.UTF_8)));
      javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
      mac.init(new javax.crypto.spec.SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      byte[] expected = java.util.HexFormat.of().formatHex(mac.doFinal(("calmlens-client-token:v1:" + body).getBytes(StandardCharsets.UTF_8))).getBytes(StandardCharsets.UTF_8);
      if (!MessageDigest.isEqual(expected, signature.getBytes(StandardCharsets.UTF_8))) throw new Failure(ErrorCodes.CLIENT_TOKEN_INVALID);
    } catch (java.security.GeneralSecurityException impossible) {
      throw new IllegalStateException(impossible);
    }
    return claims;
  }

  /**
   * An upload, answered like the API's: the stored asset, plus (when it names an author) the
   * author's status as the upload arrived (UploadAuthor.ts), which only the upload's response
   * carries.
   */
  private JsonObject createAsset(String upload, JsonObject q, JsonObject body, byte[] raw, long now) throws Failure {
    // Read before the upload creates or touches the author's record.
    String authorId = str(body, "authorId");
    JsonObject author = authorId == null ? null : uploadAuthor(authorId, now);
    JsonObject existing = bool(body, "returnExisting") ? externalIdHolder(str(body, "externalId"), null) : null;
    JsonObject asset = storeUpload(upload, q, body, raw, now);
    // An asset returned by returnExisting is answered as it is.
    if (asset == existing || author == null || str(asset, "authorId") == null) return asset;
    JsonObject response = asset.deepCopy();
    response.add("author", author);
    return response;
  }

  /**
   * The status an upload's response reports for its author (UploadAuthor.ts, {@code statusOf}):
   * {@code active} for an author not seen before, and once a status's {@code statusUntil} passes.
   */
  private JsonObject uploadAuthor(String authorId, long now) {
    JsonObject stored = projectAuthors().get(authorId);
    JsonObject author = new JsonObject();
    JsonElement until = stored == null ? JsonNull.INSTANCE : stored.get("statusUntil");
    if (stored == null || until != null && !until.isJsonNull() && until.getAsLong() <= now) {
      author.addProperty("status", "active");
      author.add("statusUntil", JsonNull.INSTANCE);
    } else {
      author.add("status", stored.get("status").deepCopy());
      author.add("statusUntil", until == null ? JsonNull.INSTANCE : until.deepCopy());
    }
    return author;
  }

  private JsonObject storeUpload(String upload, JsonObject q, JsonObject body, byte[] raw, long now) throws Failure {
    // X-CalmLens-Upload picks the mode: absent is a JSON body (plain text or a URL), "content" an
    // upload form with the content and "part" one with the first part of a multipart upload. The
    // asset's fields come from the JSON body or the form's options; the form's transport values
    // (type, part number, final flag, declared total) from the query.
    boolean form = upload.equals("content") || upload.equals("part");
    // The fields the upload sent, before an uploader or bundle fills others in.
    JsonObject sent = body.deepCopy();
    // type: bundle creates an open bundle, which has no content of its own (privatePostUploadAsset.ts).
    JsonElement typeValue = body.get("type");
    boolean isBundle = typeValue != null && !typeValue.isJsonNull();
    if (isBundle && !(typeValue instanceof JsonPrimitive bundleType && bundleType.isString() && bundleType.getAsString().equals("bundle")))
      throw Failure.validation("validation/invalid-value", "type", typeValue);
    // Like the API, a bundle can't be a sub-asset of another.
    if (isBundle && str(body, "parentId") != null)
      throw new Failure(ErrorCodes.BUNDLE_NESTED, 400, "A bundle can't be a sub-asset of another bundle. Upload its sub-assets to the one bundle.", null);
    JsonObject o = body;
    JsonObject t = q;
    boolean multipart = upload.equals("part");
    // Like the API's schema: an upload form's query numbers (read with z.coerce.number()) are whole
    // and positive, and its options are checked as they are read.
    if (form) for (String field : List.of("partNumber", "sizeInBytes", "totalSizeInBytes")) coercedWhole(q.get(field), field, 1, Long.MAX_VALUE);
    String checksum = form ? sentSha256(q, "sha256") : null, totalChecksum = form ? sentSha256(q, "totalSha256") : null;
    if (!form && !isString(o.get("name"))) throw Failure.validation("validation/invalid-type", "name", o.get("name"));
    if (!form && !isBundle && (o.has("content") || o.has("part"))) {
      String field = o.has("content") ? "content" : "part";
      if (!(o.get(field) instanceof JsonObject text)) throw Failure.validation("validation/invalid-value", field, o.get(field));
      // The API defaults content's type to text/plain; a part needs one.
      boolean untyped = field.equals("content") && (!text.has("type") || text.get("type").isJsonNull());
      if (!isString(text.get("plainText"))) throw Failure.validation("validation/invalid-type", field + ".plainText", text.get("plainText"));
      if (!untyped && !isString(text.get("type"))) throw Failure.validation("validation/invalid-type", field + ".type", text.get("type"));
      // Like the API, text must have something other than whitespace.
      if (field.equals("content") && text.get("plainText").getAsString().isBlank())
        throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, field + ".plainText", text.get("plainText"));
      multipart = field.equals("part");
      raw = text.get("plainText").getAsString().getBytes(StandardCharsets.UTF_8);
      t = new JsonObject();
      t.addProperty("contentType", untyped ? "text/plain" : str(text, "type"));
      if (multipart) {
        if (text.has("partNumber")) {
          coercedWhole(text.get("partNumber"), "part.partNumber", 1, Long.MAX_VALUE);
          t.add("partNumber", text.get("partNumber"));
        }
        t.addProperty("isFinal", bool(text, "isFinal"));
        if (o.has("totalSizeInBytes") && !o.get("totalSizeInBytes").isJsonNull()) t.add("totalSizeInBytes", o.get("totalSizeInBytes"));
      }
    }
    boolean rawUpload = form || t != q;
    JsonObject cleanedMetadata = checkMetadata(o.get("metadata"));
    JsonElement altTextValue = checkAltText(o.get("altText"));
    // A URL upload fetches the URL: a served URL's content is stored and typed by its content
    // type, as an upload of those bytes would be; an HTML page is a website, as any other URL.
    String url = rawUpload || isBundle ? null : str(o, "url");
    ServedUrl served = url == null ? null : servedUrls.get(servedUrlKey(url));
    ServedUrl fetched = served != null && !assetType(served.type()).equals("website") ? served : null;
    boolean hasContent = rawUpload || fetched != null;
    if (fetched != null) raw = fetched.bytes().clone();
    String mime = rawUpload ? Objects.requireNonNullElse(str(t, "contentType"), "") : fetched != null ? fetched.type() : "";
    // Like the API: later parts go to uploadPart.
    if (multipart && t.get("partNumber") != null && jsNumber(t.get("partNumber")) != 1)
      throw new Failure(ErrorCodes.UPLOAD_USE_UPLOAD_PART, "Use uploadPart for multipart upload parts after the first part");
    // Like the API: content and a first part must have a type it can moderate; a URL is exempt.
    if (hasContent && !ClientAccess.Holder.get().isAcceptedUploadMimeType(mime))
      throw new Failure(ErrorCodes.UPLOAD_UNSUPPORTED_TYPE, 415, ClientAccess.Holder.get().rejectedUploadMimeTypeMessage(mime), Map.of("mimeType", mime, "source", "calmlens"));
    long size = raw == null ? 0 : raw.length;
    // Like the API: content over its type's limit is refused, and a first part over the limit for
    // uploads in parts (by its declared size where it has one); a declared size must match.
    if (hasContent && !multipart) {
      checkUploadSize(assetType(mime), mime, size, false);
      if (form) checkDeclaredSize(q, size, false, assetType(mime).equals("image"));
    }
    if (multipart) {
      JsonElement declared = t.get("sizeInBytes");
      checkUploadSize(assetType(mime), mime, declared instanceof JsonPrimitive d && d.isNumber() ? d.getAsLong() : size, true);
    }
    checkProcessingOptions(o.get("processingOptions"), "processingOptions");
    checkUploadFolder(o);
    if (str(o, "uploaderId") != null) {
      JsonElement declaredTotal = t.get("totalSizeInBytes");
      Long uploadSize = !rawUpload ? null : multipart && declaredTotal != null ? Long.valueOf(declaredTotal.getAsLong()) : Long.valueOf(size);
      o = withUploader(o, rawUpload ? mime : null, uploadSize);
    }
    if (str(o, "policyId") != null && str(o, "parentId") == null) policy(str(o, "policyId"));
    JsonObject existing = findExistingAsset(o, multipart, isBundle);
    if (existing != null) return existing;
    boolean isSubAsset = !isBundle && str(o, "parentId") != null;
    if (isSubAsset) o = asBundleSubAsset(sent, o);
    String kind = isBundle ? "bundle" : served != null ? assetType(served.type()) : url != null ? urlAssetType(url) : assetType(mime);
    // wait=false queues the upload; the SDKs send wait=true to wait for the decision.
    // A bundle waits until it is completed, and its sub-assets are always queued: their bundle answers for them.
    boolean queue = isBundle || isSubAsset || isFalse(q, "wait"), last = !multipart || bool(t, "isFinal");
    boolean parallel = form && multipart && !last && bool(t, "parallelParts");
    if (form) {
      checkSha256(checksum, "part", raw);
      if (multipart && last) checkSha256(totalChecksum, "file", raw);
    }
    if (multipart) {
      // In the API's order: a declared total first, then a single final part as the whole upload,
      // then the part itself (5 MiB unless it is the last).
      Long total = t.has("totalSizeInBytes") ? t.get("totalSizeInBytes").getAsLong() : null;
      if (total != null) checkUploadSize(kind, mime, total, true);
      checkDeclaredSize(t, size, true, false);
      if (last) check(totalSizeError(total, size, true));
      if (parallel) {
        // Like the API, parts in any order need the file's size and the first part's, and more than one part.
        if (total == null || !t.has("sizeInBytes")) throw new Failure(ErrorCodes.UPLOAD_PAYLOAD_INVALID, "parallelParts needs totalSizeInBytes and sizeInBytes");
        if (total <= size) throw new Failure(ErrorCodes.UPLOAD_SIZE_MISMATCH);
      }
      if (!last && !parallel && size < MIN_PART_BYTES) throw new Failure(ErrorCodes.UPLOAD_PAYLOAD_INVALID, "Multipart upload parts must be at least 5MiB except the final part.");
      if (!last) check(totalSizeError(total, size, false));
    }
    if (o.get("folder") instanceof JsonObject path && !isSubAsset) {
      o = o.deepCopy();
      o.addProperty("folderId", findFolderPath(path, now));
    } else if (str(o, "folderId") != null) folder(str(o, "folderId"));
    // Like the API (resolveOverwriteExternalId): without overwrite, an external ID another asset
    // holds is refused; with it, the upload only claims it, for settleVersion to take over once
    // the upload is approved.
    JsonElement overwriteValue = o.get("overwrite");
    if (overwriteValue != null && !overwriteValue.isJsonNull() && !(overwriteValue instanceof JsonPrimitive flag && flag.isBoolean()))
      throw Failure.validation("validation/invalid-type", "overwrite", overwriteValue);
    boolean overwrite = bool(o, "overwrite");
    String requestedExternalId = str(o, "externalId");
    if (overwrite && requestedExternalId == null)
      throw new Failure(ErrorCodes.VALIDATION_INVALID_REQUEST, 400, "overwrite needs the externalId of the asset to replace", Map.of("field", "overwrite"));
    String externalId = requestedExternalId, versionExternalId = null;
    if (requestedExternalId != null) {
      JsonObject holder = externalIdHolder(requestedExternalId, null);
      if (holder != null && !overwrite) throw duplicateExternalId(holder);
      if (holder != null) {
        externalId = null;
        versionExternalId = requestedExternalId;
      }
    }
    JsonElement processing = o.get("processingOptions");
    if (processing == null || !processing.isJsonObject()) {
      processing = new JsonObject();

    }
    if (!processing.getAsJsonObject().has("retainContent") || processing.getAsJsonObject().get("retainContent").isJsonNull())
      processing.getAsJsonObject().add("retainContent", toProjectSettings().getAsJsonObject("settings").get("retainContent"));
    boolean keep = bool(processing.getAsJsonObject(), "retainContent");

    // Fields the API returns as null when they are not set.
    JsonObject asset = new JsonObject();
    String id = createId("asset");
    asset.addProperty("id", id);
    asset.addProperty("projectId", projectId);
    asset.add("parentId", nullable(isSubAsset ? str(o, "parentId") : null));
    asset.add("parentPages", new JsonArray());
    asset.add("folderId", nullable(str(o, "folderId")));
    asset.add("uploaderId", nullable(str(o, "uploaderId")));
    asset.add("policyId", nullable(str(o, "policyId")));
    asset.addProperty("createdAt", now);
    asset.addProperty("updatedAt", now);
    asset.add("name", nullable(str(o, "name")));
    asset.add("externalId", nullable(externalId));
    asset.add("versionExternalId", nullable(versionExternalId));
    asset.add("previousAssetId", JsonNull.INSTANCE);
    asset.add("replacedByAssetId", JsonNull.INSTANCE);
    asset.add("trashedAt", JsonNull.INSTANCE);
    asset.add("externalUrl", nullable(url != null ? url : str(o, "externalUrl")));
    asset.add("authorId", nullable(str(o, "authorId")));
    // Like the API, only the posts CalmLens uses are kept, and only while the content is held.
    asset.add("context", usedContext(o.get("context")));
    asset.addProperty("type", kind);
    asset.add("metadata", cleanedMetadata);
    asset.add("tags", o.has("tags") && !o.get("tags").isJsonNull() ? o.get("tags").deepCopy() : new JsonArray());
    asset.add("autoTags", new JsonArray());
    asset.add("altText", altTextValue);
    // Written when the asset is decided, when it asks for automatic tagging (withAutoTags).
    asset.add("autoTaggingStatus", asksForAutoTagging(processing.getAsJsonObject()) ? new JsonPrimitive("pending") : JsonNull.INSTANCE);
    processingOptions.put(id, processing.getAsJsonObject().deepCopy());
    asset.addProperty("visibility", Objects.requireNonNullElse(str(o, "visibility"), "private"));
    JsonObject bundleState = null;
    if (isBundle) {
      bundleState = new JsonObject();
      bundleState.addProperty("status", "open");
      bundleState.addProperty("expiresAt", now + BUNDLE_OPEN_MS);
    }
    asset.add("bundle", bundleState == null ? JsonNull.INSTANCE : bundleState);
    JsonObject content = new JsonObject();
    content.addProperty("status", keep ? "stored" : "temporary");
    content.add("removalReason", JsonNull.INSTANCE);
    content.addProperty("updatedAt", now);
    content.add("safetyHold", JsonNull.INSTANCE);
    content.add("format", hasContent ? new JsonPrimitive(mime) : JsonNull.INSTANCE);
    content.add("extension", JsonNull.INSTANCE);
    content.add("sizeInBytes", hasContent ? new JsonPrimitive(size) : JsonNull.INSTANCE);
    content.add("checksums", JsonNull.INSTANCE);
    // The mock decodes nothing, so the file's own details are unknown.
    for (String unknown : List.of("width", "height", "durationSeconds", "pageCount", "perceptualHash", "perceptualHashQuality", "metadata"))
      content.add(unknown, JsonNull.INSTANCE);
    content.add("extractedText", JsonNull.INSTANCE);
    // The mock masks no words.
    content.add("maskedText", JsonNull.INSTANCE);
    // Like the API, the rendered file and preview come with processing.
    withoutRendering(content);
    asset.add("content", content);
    JsonObject uploadState = new JsonObject();
    uploadState.addProperty("status", last ? "completed" : "uploading");
    uploadState.addProperty("updatedAt", now);
    // Like the API, only an open upload counts the parts received.
    uploadState.add("partsReceived", last ? JsonNull.INSTANCE : new JsonPrimitive(1));
    uploadState.add("expiresAt", last ? JsonNull.INSTANCE : new JsonPrimitive(now + UPLOAD_EXPIRY_MS));
    asset.add("upload", uploadState);
    JsonObject moderation = new JsonObject();
    moderation.add("decision", JsonNull.INSTANCE);
    moderation.add("history", new JsonArray());
    // Like the API, the decision's fields are null until moderation decides.
    for (String undecided : List.of("decidedBy", "automated", "review", "pendingReview"))
      moderation.add(undecided, JsonNull.INSTANCE);
    moderation.add("flaggedCategories", new JsonArray());
    moderation.addProperty("masked", false);
    moderation.add("regions", new JsonArray());
    moderation.add("raw", JsonNull.INSTANCE);
    moderation.add("timeline", JsonNull.INSTANCE);
    JsonObject classification = new JsonObject();
    // An open bundle is queued until it is completed.
    classification.addProperty("status", last && !isBundle ? "processing" : "queued");
    classification.add("failureReason", JsonNull.INSTANCE);
    // The mock never analyses media in sections.
    classification.add("progress", JsonNull.INSTANCE);
    classification.addProperty("updatedAt", now);
    classification.add("completedAt", JsonNull.INSTANCE);
    // The mock never reads test inputs.
    classification.addProperty("testInput", false);
    classification.add("moderation", moderation);
    // Like the API, a feature's result is null until it has run.
    classification.add("ocr", JsonNull.INSTANCE);
    classification.add("linkDetection", JsonNull.INSTANCE);
    classification.add("personDetection", JsonNull.INSTANCE);
    classification.add("faceDetection", JsonNull.INSTANCE);
    asset.add("classification", classification);

    if (str(asset, "authorId") != null) touchAuthor(str(asset, "authorId"), now);
    if (hasContent && raw != null) {
      TreeMap<Integer, byte[]> parts = new TreeMap<>();
      parts.put(1, raw.clone());
      storage.content.put(id, new MockCalmLensServerClient.StoredContent(mime, parts));
    }
    if (isBundle) {
      // Like the API, a bundle is decided only once it is completed (assets.completeBundle).
      storage.assets.put(id, asset);
      recordUploaded(asset);
      return asset;
    }
    if (!last) {
      JsonObject open = new JsonObject();
      open.addProperty("queue", queue);
      if (t.has("totalSizeInBytes")) open.add("total", t.get("totalSizeInBytes"));
      if (totalChecksum != null) open.addProperty("totalSha256", totalChecksum);
      if (parallel) open.addProperty("partSize", size);
      JsonObject checksums = new JsonObject();
      checksums.add("1", nullable(checksum));
      open.add("checksums", checksums);
      uploads.put(id, open);
      storage.assets.put(id, asset);
      return asset;
    }
    applyRendering(asset, false);
    MockDecision decision;
    try {
      decision = decisionFor(asset, MockCalmLensServerClient.Trigger.UPLOAD, queue);
    } catch (RuntimeException failed) {
      storage.content.remove(id);
      throw failed;
    }
    storage.assets.put(id, asset);
    finishUpload(asset, decision);
    return asset;
  }

  /**
   * An API-key upload through an uploader, as the API applies it (applyUploader): the uploader gives
   * the folder (its own, else the one the upload names, else its project's default folder)
   * and visibility, which the upload can't change, and the processing options unless the upload
   * sets its own, and refuses types and sizes it doesn't accept.
   *
   * @param contentType the upload's type, or null for a URL
   * @param size the upload's size, or null for a URL
   * @return the upload's fields with the uploader's applied
   */
  private JsonObject withUploader(JsonObject fields, String contentType, Long size) throws Failure {
    JsonObject uploader = uploader(str(fields, "uploaderId"));
    if (!bool(uploader, "enabled")) throw new Failure(ErrorCodes.UPLOADER_DISABLED);
    JsonObject settings = toProjectSettings().getAsJsonObject("settings");
    String uploaderFolder = str(uploader, "folderId"), folder = str(fields, "folderId");
    if (uploaderFolder != null && folder != null && !folder.equals(uploaderFolder))
      throw Failure.of(ErrorCodes.UPLOADER_FIELD_NOT_ALLOWED, Map.of("field", "folderId"));
    if (uploaderFolder != null && fields.get("folder") instanceof JsonObject)
      throw Failure.of(ErrorCodes.UPLOADER_FIELD_NOT_ALLOWED, Map.of("field", "folder"));
    String visibility = str(fields, "visibility");
    if (visibility != null && !visibility.equals(str(uploader, "visibility")))
      throw Failure.of(ErrorCodes.UPLOADER_FIELD_NOT_ALLOWED, Map.of("field", "visibility"));
    // Like the API, replacing an asset by external ID is the uploader's to allow.
    if (bool(fields, "overwrite") && !bool(uploader, "allowOverwrite"))
      throw Failure.of(ErrorCodes.UPLOADER_FIELD_NOT_ALLOWED, Map.of("field", "overwrite"));
    if (contentType != null && uploader.get("allowedContentTypes").isJsonArray()) {
      List<String> allowed = new ArrayList<>();
      uploader.getAsJsonArray("allowedContentTypes").forEach(type -> allowed.add(type.getAsString()));
      if (allowed.stream().noneMatch(type -> FileTypes.matches(type, contentType)))
        throw Failure.of(ErrorCodes.UPLOAD_UNSUPPORTED_TYPE, Map.of("source", "uploader", "contentType", contentType, "allowedContentTypes", allowed));
    }
    JsonElement limit = uploaderMaxSize(uploader, contentType);
    if (size != null && !limit.isJsonNull() && limit.getAsLong() > 0 && size > limit.getAsLong())
      throw Failure.of(ErrorCodes.UPLOAD_TOO_LARGE, Map.of("limitBytes", limit.getAsLong(), "source", "uploader"));
    JsonObject applied = fields.deepCopy();
    String appliedFolder = uploaderFolder != null ? uploaderFolder : folder != null ? folder : str(settings, "defaultFolderId");
    applied.add("folderId", nullable(appliedFolder));
    applied.add("visibility", uploader.get("visibility").deepCopy());
    JsonElement overrides = fields.get("processingOptions") instanceof JsonObject own
        ? mergePatch(new JsonObject(), own) : new JsonObject();
    applied.add("processingOptions", mergePatch(uploader.get("processingOptions"), overrides));
    return applied;
  }

  /** An uploader's size limit for a content type: that of the closest file type with one, else the uploader's; JSON null for none. */
  private static JsonElement uploaderMaxSize(JsonObject uploader, String contentType) {
    if (contentType != null && uploader.get("byType") instanceof JsonObject byType) {
      Map<String, Long> limits = new HashMap<>();
      byType.entrySet().forEach(type -> {
        if (type.getValue() instanceof JsonObject settings && settings.get("maxSizeInBytes") instanceof JsonPrimitive limit)
          limits.put(type.getKey(), limit.getAsLong());
      });
      Long limit = FileTypes.largest(limits, contentType);
      if (limit != null) return new JsonPrimitive(limit);
    }
    return uploader.get("maxSizeInBytes");
  }

  /** The uploader with this ID, else {@code uploader/not-found}. */
  private JsonObject uploader(String uploaderId) throws Failure {
    return configuredUploaders.values().stream().filter(u -> uploaderId.equals(str(u, "id"))).findFirst()
        .orElseThrow(() -> new Failure(ErrorCodes.UPLOADER_NOT_FOUND, "Uploader not found"));
  }

  /** Whether an asset is one of the file types the query's {@code accept} lists: any asset is without one. */
  private static Predicate<JsonObject> accepted(JsonObject q) throws Failure {
    String accept = str(q, "accept");
    if (accept == null) return asset -> true;
    if (accept.length() > FileTypes.ACCEPT_MAX_LENGTH) throw Failure.validation("validation/too-big", "accept", q.get("accept"));
    List<String> types = FileTypes.parseAccept(accept);
    if (types == null) throw Failure.validation("validation/invalid-format", "accept", q.get("accept"));
    return asset -> {
      String format = str(asset.getAsJsonObject("content"), "format");
      return format != null && types.stream().anyMatch(type -> FileTypes.matches(type, format));
    };
  }

  /**
   * Records {@code asset.uploaded} for a completed upload, with the asset before moderation, then
   * settles it with {@code decision}.
   */
  private void finishUpload(JsonObject asset, MockDecision decision) {
    JsonObject uploaded = asset.deepCopy();
    JsonObject report = decision.status() != MockCalmLensServerClient.Outcome.PENDING ? decided(asset, decision) : null;
    // UploadAssetUtils.ts records the upload before the pipeline's events.
    recordUploaded(uploaded);
    recordProcessingEvents(asset, decision);
    recordQueuedReport(asset, report);
    settleVersion(asset);
  }

  /** Records {@code asset.uploaded} for {@code uploaded}, as it was uploaded. */
  private void recordUploaded(JsonObject uploaded) {
    recordEvent("asset.uploaded", "low", API_KEY_ACTOR, uploaded, java.util.Arrays.asList(
        EventFact.of("asset-type", str(uploaded, "type"), null), assetNameFact(uploaded),
        EventFact.of("file-format", str(uploaded.getAsJsonObject("content"), "format"), null)));
  }

  /** How long a bundle stays open for sub-assets before it expires, as the API's {@code BUNDLE_OPEN_MS}; the mock never expires one. */
  static final long BUNDLE_OPEN_MS = 3_600_000L;
  /** The most sub-assets a bundle takes, as the API's {@code MAX_BUNDLE_SUB_ASSETS}. */
  static final int MAX_BUNDLE_SUB_ASSETS = 20;

  /**
   * An upload joining the open bundle its {@code parentId} names, as the API takes one (Bundles.ts,
   * resolveBundleForSubAsset, and privatePostUploadAsset.ts): one of the project's bundles, still open,
   * with room for another sub-asset; the fields the upload sent ({@code sent}) may not set its external
   * ID, overwrite, returnExisting, folder, visibility or policy. The sub-asset takes the bundle's folder,
   * visibility and policy, and its author unless it names its own.
   */
  private JsonObject asBundleSubAsset(JsonObject sent, JsonObject fields) throws Failure {
    String parentId = str(fields, "parentId");
    JsonObject bundle = storage.assets.get(parentId);
    if (bundle == null || !projectId.equals(str(bundle, "projectId")) || isTrashed(bundle))
      throw new Failure(ErrorCodes.ASSET_NOT_FOUND, 404, "Asset not found", Map.of("assetId", parentId));
    checkOpenBundle(bundle);
    if (bundleSubAssets(bundle) >= MAX_BUNDLE_SUB_ASSETS)
      throw new Failure(ErrorCodes.BUNDLE_TOO_MANY_SUB_ASSETS, 409, "The bundle already has the most sub-assets a bundle takes (`details.limit`). Complete it,"
          + " or split the content into several bundles.", Map.of("limit", MAX_BUNDLE_SUB_ASSETS));
    for (String field : List.of("externalId", "overwrite", "returnExisting", "folderId", "folder", "visibility", "policyId")) {
      JsonElement value = sent.get(field);
      if (value != null && !value.isJsonNull() && !(value instanceof JsonPrimitive flag && flag.isBoolean() && !flag.getAsBoolean()))
        throw new Failure(ErrorCodes.BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, 400, "A bundle's sub-asset can't have this field (`details.field`): a sub-asset is"
            + " reached through its bundle, and takes the bundle's folder, visibility and policy. Set it on the bundle instead.", Map.of("field", field));
    }
    JsonObject subAsset = fields.deepCopy();
    subAsset.add("folderId", bundle.get("folderId").deepCopy());
    subAsset.add("visibility", bundle.get("visibility").deepCopy());
    subAsset.add("policyId", nullable(str(bundle, "policyId")));
    if (str(subAsset, "authorId") == null) subAsset.add("authorId", bundle.get("authorId").deepCopy());
    return subAsset;
  }

  /** {@code bundle/not-a-bundle} unless {@code asset} is a bundle, and {@code bundle/closed} unless it is still open. */
  private static void checkOpenBundle(JsonObject asset) throws Failure {
    if (!"bundle".equals(str(asset, "type")))
      throw new Failure(ErrorCodes.BUNDLE_NOT_A_BUNDLE, 409, "The `parentId` names an asset that isn't a bundle. Only bundles (`type: bundle`) take sub-assets.", null);
    String status = asset.get("bundle") instanceof JsonObject state ? str(state, "status") : null;
    if (!"open".equals(status)) {
      Map<String, Object> details = new LinkedHashMap<>();
      details.put("status", status);
      throw new Failure(ErrorCodes.BUNDLE_CLOSED, 409, "The bundle is no longer open: it was completed, or it expired because it wasn't completed"
          + " in time. `details.status` says which. Create a new bundle for these sub-assets.", details);
    }
  }

  /** How many sub-assets {@code bundle} has. */
  private long bundleSubAssets(JsonObject bundle) {
    String id = str(bundle, "id");
    return projectAssets().stream().filter(asset -> id.equals(str(asset, "parentId"))).count();
  }

  /**
   * {@code POST /assets/:assetId/complete}, as the API completes a bundle (Bundles.ts,
   * completeBundle): one that is still open and has a sub-asset. It takes no more sub-assets and is {@code
   * processing} until its decision; the mock decides it as any processing asset, with {@code
   * completeProcessing}.
   */
  private JsonObject completeBundle(JsonObject bundle, long now) throws Failure {
    checkOpenBundle(bundle);
    if (bundleSubAssets(bundle) == 0)
      throw new Failure(ErrorCodes.BUNDLE_EMPTY, 409, "The bundle has no sub-assets. Upload at least one sub-asset with its `parentId` before completing it.", null);
    requireGrant("assets:create", str(bundle, "folderId"));
    bundle.getAsJsonObject("bundle").addProperty("status", "completed");
    bundle.addProperty("updatedAt", now);
    JsonObject classification = bundle.getAsJsonObject("classification");
    classification.addProperty("status", "processing");
    classification.addProperty("updatedAt", now);
    if (options.completeProcessing) {
      completeBundleChildren(str(bundle, "id"));
      moderateStored(bundle, MockCalmLensServerClient.Trigger.COMPLETE, null);
    }
    return bundle;
  }

  /** An asset's portal link, as event facts carry it. */
  private static EventFact assetNameFact(JsonObject asset) {
    return EventFact.of("asset-name", str(asset, "name"), "https://calmlens.com/go/asset/" + str(asset, "id"));
  }

  /**
   * Asks {@code moderate} how to decide a processing asset, with its stored content (none once
   * the content is removed).
   */
  private MockDecision decisionFor(JsonObject asset, MockCalmLensServerClient.Trigger trigger, boolean queued) {
    MockCalmLensServerClient.StoredContent stored = "removed".equals(str(asset.getAsJsonObject("content"), "status")) ? null : storage.content.get(str(asset, "id"));
    byte[] bytes = stored == null ? null : stored.bytes();
    String text = bytes != null && "plaintext-document".equals(str(asset, "type")) ? new String(bytes, StandardCharsets.UTF_8) : null;
    Asset copy = Json.GSON.fromJson(publish(asset), Asset.class);
    // Like the API, an upload that is always moderated in the background is queued even when the
    // caller waits.
    boolean background = trigger == MockCalmLensServerClient.Trigger.UPLOAD && classifiesInBackground(asset);
    return options.decide(new MockCalmLensServerClient.ModerationInput(copy, new MockCalmLensServerClient.Content(bytes, text), trigger, queued || background));
  }

  /**
   * Like the API: audio, video, documents, websites and plain text over 4 MiB are always
   * moderated in the background, even when the caller waits.
   */
  private static boolean classifiesInBackground(JsonObject asset) {
    String type = str(asset, "type");
    if ("plaintext-document".equals(type)) {
      JsonElement size = asset.getAsJsonObject("content").get("sizeInBytes");
      return size != null && !size.isJsonNull() && size.getAsLong() > 4 * MIB;
    }
    return List.of("audio", "video", "multimedia-document", "website").contains(type);
  }

  /**
   * Applies a decided or failed {@code decision} and its report. The mock reads nothing in an
   * image, so a decided image reports the findings the decision supplies ({@link
   * MockDecision#withOcr}, {@link MockDecision#withLinkDetection}, {@link
   * MockDecision#withPersonDetection}, {@link MockDecision#withFaceDetection}), and no people or
   * faces without them: OCR, person and face detection when its upload turned them on, and link
   * detection unless its upload turned it off. Like the API, a face has its {@code ageRange} only
   * when the upload asked for age estimation. A decided text asset reports link detection, unless
   * its upload turned it off, with the decision's links and never any QR codes.
   *
   * <p>A report made before the decision ({@link #requestReview}) joins the queue now, under its
   * own review ID, reason {@code reported} and no uncertain categories: one review even when the
   * decision asked for one too. {@code pendingReview} is set then, its {@code review-requested}
   * entry follows {@code moderated}, and {@link #recordQueuedReport} adds its event after the
   * decision's. Failed processing, a purged asset or one whose content is gone queues nothing; a
   * failed asset can be reported again, and that report joins the queue if a retry decides it.
   *
   * @return the report that joined the queue, or null
   */
  private JsonObject decided(JsonObject asset, MockDecision decision) {
    String id = str(asset, "id");
    JsonObject report = earlyReports.remove(id);
    settle(asset, decision);
    withAutoTags(asset);
    if (report == null) {
      recordModerated(asset);
      return null;
    }
    JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
    // The report's review stands for the one the decision asked for.
    moderation.add("pendingReview", JsonNull.INSTANCE);
    recordModerated(asset);
    String status = str(moderation, "decision");
    if (!"completed".equals(str(asset.getAsJsonObject("classification"), "status")) || status == null || "purged".equals(status)
        || "removed".equals(str(asset.getAsJsonObject("content"), "status")))
      return null;
    JsonArray categories = new JsonArray();
    JsonObject pendingReview = new JsonObject();
    pendingReview.add("requestedAt", report.get("createdAt"));
    pendingReview.addProperty("reason", "reported");
    pendingReview.add("uncertainCategories", categories);
    moderation.add("pendingReview", pendingReview);
    pendingReviews.put(id, report);
    JsonObject requested = historyEntry("review-requested", asset.getAsJsonObject("classification").get("completedAt").getAsLong(), API_KEY_ACTOR);
    requested.addProperty("reviewId", str(report, "id"));
    requested.addProperty("reason", "reported");
    requested.add("uncertainCategories", categories.deepCopy());
    addHistory(asset, requested);
    return report;
  }

  /** Whether an upload asks for automatic tagging: by its own option, else the project's setting. */
  private boolean asksForAutoTagging(JsonObject processing) {
    JsonElement own = path(processing, "features.autoTagging.enabled");
    if (own instanceof JsonPrimitive flag && flag.isBoolean()) return flag.getAsBoolean();
    return bool(toProjectSettings().getAsJsonObject("settings"), "autoTaggingEnabled");
  }

  /** The asset types automatic tagging describes. */
  private static final Set<String> TAGGED_TYPES = Set.of("image", "audio", "video", "plaintext-document", "multimedia-document");

  /**
   * Like the API's automatic tagging (AssetTaggingQueue.ts), at once instead of in a job: a decided
   * asset that asks for it gets fake tags ({@code mock} and its type) and alt text ({@code A mock
   * description of <name>}) when it is shown, is a type tagging describes and keeps its content;
   * otherwise its tagging is {@code skipped}. Child assets are left as they are.
   */
  private static void withAutoTags(JsonObject asset) {
    if (!"pending".equals(str(asset, "autoTaggingStatus")) || str(asset, "parentId") != null) return;
    String type = str(asset, "type");
    String decision = str(asset.getAsJsonObject("classification").getAsJsonObject("moderation"), "decision");
    boolean taggable = TAGGED_TYPES.contains(type) && List.of("allowed", "limited", "age-restricted").contains(decision)
        && "stored".equals(str(asset.getAsJsonObject("content"), "status"));
    if (!taggable) {
      asset.addProperty("autoTaggingStatus", "skipped");
      return;
    }
    JsonArray tags = new JsonArray();
    tags.add("mock");
    tags.add(type);
    asset.add("autoTags", tags);
    if (str(asset, "altText") == null) asset.addProperty("altText", "A mock description of " + str(asset, "name"));
    asset.addProperty("autoTaggingStatus", "done");
  }

  /**
   * Like the API's {@code auto-tag} batch operation: an asset that isn't a child and isn't described
   * yet (tagging {@code done} or automatic tags of its own) asks for automatic tagging, as if
   * uploaded with {@code features.autoTagging.enabled}, and its tagging is {@code pending}; a
   * decided asset is described at once ({@link #withAutoTags}), an undecided one when it is
   * decided.
   */
  private void requestAutoTagging(JsonObject asset, long now) {
    if (str(asset, "parentId") != null || "done".equals(str(asset, "autoTaggingStatus"))
        || asset.get("autoTags") instanceof JsonArray tags && !tags.isEmpty())
      return;
    JsonObject options = processingOptions.computeIfAbsent(str(asset, "id"), id -> new JsonObject());
    if (!(options.get("features") instanceof JsonObject)) options.add("features", new JsonObject());
    JsonObject enabled = new JsonObject();
    enabled.addProperty("enabled", true);
    options.getAsJsonObject("features").add("autoTagging", enabled);
    asset.addProperty("autoTaggingStatus", "pending");
    if (!path(asset, "classification.moderation.decision").isJsonNull()) withAutoTags(asset);
    asset.addProperty("updatedAt", now);
  }

  /** {@code asset.review-requested} for a report {@link #decided} queued, after the decision's events. */
  private void recordQueuedReport(JsonObject asset, JsonObject report) {
    if (report == null) return;
    JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
    recordEvent("asset.review-requested", "low", API_KEY_ACTOR, asset, reviewRequestedFacts(asset, str(report, "id"),
        str(moderation, "decision"), categoryList(moderation.getAsJsonObject("pendingReview").getAsJsonArray("uncertainCategories"))));
  }

  /** The facts of {@code asset.review-requested} for a {@code reported} review. */
  private static List<EventFact> reviewRequestedFacts(JsonObject asset, String reviewId, String decision, List<String> uncertain) {
    return new ArrayList<>(List.of(assetNameFact(asset), EventFact.of("asset-type", str(asset, "type"), null),
        EventFact.of("review-id", reviewId, null), EventFact.of("automated-status", decision, null),
        EventFact.of("review-reason", "reported", null), EventFact.of("uncertain-categories", uncertain, null)));
  }

  /**
   * Like the API's history (AssetHistory.ts): a decided asset's history starts with its automated
   * decision ({@code moderated}), then the review queue entry it caused ({@code review-requested}).
   */
  private void recordModerated(JsonObject asset) {
    JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
    String decision = str(moderation, "decision");
    if (decision == null) return;
    long at = asset.getAsJsonObject("classification").get("completedAt").getAsLong();
    JsonObject moderated = historyEntry("moderated", at, AUTOMATED_ACTOR);
    moderated.addProperty("decision", decision);
    JsonObject automated = moderation.get("automated") instanceof JsonObject object ? object : new JsonObject();
    moderated.add("source", nullable(str(automated, "source")));
    moderated.add("categories", automated.get("flaggedCategories") instanceof JsonArray flagged ? flagged.deepCopy() : new JsonArray());
    addHistory(asset, moderated);
    JsonObject review = pendingReviewOf(asset);
    if (review == null) return;
    JsonObject requested = historyEntry("review-requested", review.get("createdAt").getAsLong(), AUTOMATED_ACTOR);
    requested.addProperty("reviewId", str(review, "id"));
    requested.addProperty("reason", str(review, "reason"));
    JsonElement uncertain = path(moderation, "pendingReview.uncertainCategories");
    requested.add("uncertainCategories", uncertain instanceof JsonArray list ? list.deepCopy() : new JsonArray());
    addHistory(asset, requested);
  }

  /** A history entry of {@code type}; the mock's actors have no names. */
  static JsonObject historyEntry(String type, long at, JsonObject actor) {
    JsonObject entry = new JsonObject();
    entry.addProperty("type", type);
    entry.addProperty("at", at);
    JsonObject named = actor.deepCopy();
    named.add("name", JsonNull.INSTANCE);
    entry.add("actor", named);
    return entry;
  }

  /** Appends to the asset's {@code classification.moderation.history}. */
  static void addHistory(JsonObject asset, JsonObject entry) {
    JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
    if (!(moderation.get("history") instanceof JsonArray)) moderation.add("history", new JsonArray());
    moderation.getAsJsonArray("history").add(entry);
  }

  private void settle(JsonObject asset, MockDecision decision) {
    long now = now();
    // Read before the outcome removes content kept only for processing.
    byte[] image = "image".equals(str(asset, "type")) ? storedBytes(asset) : null;
    byte[] written = "plaintext-document".equals(str(asset, "type")) ? storedBytes(asset) : null;
    applyOutcome(asset, decision.status(), "policy", now, decision.report(now));
    JsonObject classification = asset.getAsJsonObject("classification");
    if (!"completed".equals(str(classification, "status"))) return;
    if ("plaintext-document".equals(str(asset, "type"))) {
      // Link detection reads text too, as the API reads it, unless the decision supplies links;
      // text holds no QR codes.
      if (feature(asset, "linkDetection") != Boolean.FALSE) {
        JsonObject links = evaluated("qrCodes");
        JsonArray found = decision.linksJson();
        if (!decision.suppliesLinks()) {
          String text = written == null ? "" : new String(written, java.nio.charset.StandardCharsets.UTF_8);
          for (String url : MockTextLinks.links(text)) {
            JsonObject link = new JsonObject();
            link.addProperty("url", url);
            link.addProperty("source", "text");
            found.add(link);
          }
        }
        links.add("links", found);
        classification.add("linkDetection", links);
      }
      return;
    }
    if (!"image".equals(str(asset, "type"))) return;
    if (image != null) withHashMatches(asset, image);
    if (feature(asset, "ocr") == Boolean.TRUE) {
      JsonObject ocr = evaluated("textRegions");
      ocr.add("textRegions", decision.textRegionsJson());
      classification.add("ocr", ocr);
      JsonObject content = asset.getAsJsonObject("content");
      if (decision.ocrText() != null && "stored".equals(str(content, "status"))) {
        JsonObject extracted = new JsonObject();
        extracted.addProperty("type", "string");
        extracted.addProperty("content", decision.ocrText());
        content.add("extractedText", extracted);
      }
    }
    if (feature(asset, "linkDetection") != Boolean.FALSE) {
      JsonObject links = evaluated("qrCodes");
      links.add("qrCodes", decision.qrCodesJson());
      links.add("links", decision.linksJson());
      classification.add("linkDetection", links);
    }
    if (feature(asset, "personDetection") == Boolean.TRUE) {
      JsonObject people = evaluated("people");
      people.add("people", decision.peopleJson());
      classification.add("personDetection", people);
    }
    if (feature(asset, "faceDetection") == Boolean.TRUE) {
      JsonObject uploaded = processingOptions.get(str(asset, "id"));
      JsonElement ages = uploaded == null ? null : path(uploaded, "features.faceDetection.ageEstimation");
      JsonObject faces = evaluated("faces");
      faces.add("faces", decision.facesJson(ages != null && ages.isJsonPrimitive() && ages.getAsJsonPrimitive().isBoolean() && ages.getAsBoolean()));
      if (uploaded != null && path(uploaded, "features.faceDetection.require") instanceof JsonObject rule) applyFaceRequirement(faces, rule);
      classification.add("faceDetection", faces);
    }
  }

  /** An asset's stored content, its parts in order, or null once it is removed or without any. */
  private byte[] storedBytes(JsonObject asset) {
    if ("removed".equals(str(asset.getAsJsonObject("content"), "status"))) return null;
    MockCalmLensServerClient.StoredContent stored = storage.content.get(str(asset, "id"));
    return stored == null ? null : stored.bytes();
  }

  /** Hashes with a lower PDQ quality never match (HashList.ts). */
  private static final int HASH_MATCH_MIN_QUALITY = 50;
  /** Hashes this many bits apart or fewer match (HashList.ts). */
  private static final int HASH_MATCH_MAX_DISTANCE = 31;
  /** A block list blocks only matches this close, and flags looser ones (HashList.ts). */
  private static final int HASH_BLOCK_MAX_DISTANCE = 16;
  /** The most hash matches an asset records (HashList.ts). */
  private static final int MAX_RECORDED_HASH_MATCHES = 10;

  /**
   * Gives a decided image its hash and the project's hash list matches, as the API records them.
   * The mock computes no PDQ hash: an image's {@code content.perceptualHash} is the SHA-256 of its
   * bytes in lowercase hex, with quality 100, unless {@code setPerceptualHash} declared one for
   * those bytes. An entry matches a hash up to 31 bits away, so different images' SHA-256 stand-ins
   * never match, and an entry taken from an image matches the same bytes at distance 0. Hashes
   * below quality 50 never match. A match takes its list's action, except that a block list only
   * flags matches more than 16 bits away; blocking matches come first, then the closest. A block
   * raises an allowed, limited or age-restricted decision to {@code blocked}, with {@code source}
   * {@code hash-list}, and a flag only records the match.
   */
  private void withHashMatches(JsonObject asset, byte[] bytes) {
    DeclaredHash declared = perceptualHashes.get(java.nio.ByteBuffer.wrap(bytes));
    if (declared == null) {
      try {
        declared = new DeclaredHash(java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)), 100);
      } catch (NoSuchAlgorithmException impossible) {
        throw new IllegalStateException(impossible);
      }
    }
    String hash = declared.hash();
    JsonObject content = asset.getAsJsonObject("content");
    content.addProperty("perceptualHash", hash);
    content.addProperty("perceptualHashQuality", declared.quality());
    List<JsonObject> matches = new ArrayList<>();
    for (JsonObject entry : declared.quality() < HASH_MATCH_MIN_QUALITY ? List.<JsonObject>of() : storage.hashListEntries.values()) {
      JsonObject list = storage.hashLists.get(str(entry, "hashListId"));
      JsonElement quality = entry.get("quality");
      if (list == null || !projectId.equals(str(entry, "projectId"))
          || quality != null && !quality.isJsonNull() && quality.getAsDouble() < HASH_MATCH_MIN_QUALITY) continue;
      int distance = hashDistance(hash, str(entry, "hash"));
      if (distance > HASH_MATCH_MAX_DISTANCE) continue;
      JsonObject match = new JsonObject();
      match.addProperty("source", "hash-list");
      match.addProperty("hashListId", str(list, "id"));
      match.addProperty("hashListEntryId", str(entry, "id"));
      match.addProperty("distance", distance);
      match.addProperty("action", "block".equals(str(list, "action")) && distance <= HASH_BLOCK_MAX_DISTANCE ? "block" : "flag");
      matches.add(match);
    }
    // A stable sort: blocking matches first, then the closest, then in the order the entries were added.
    matches.sort(Comparator.<JsonObject, Boolean>comparing(match -> !"block".equals(str(match, "action")))
        .thenComparingInt(match -> match.get("distance").getAsInt()));
    JsonArray recorded = new JsonArray();
    matches.stream().limit(MAX_RECORDED_HASH_MATCHES).forEach(recorded::add);
    JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
    if (!(moderation.get("raw") instanceof JsonObject)) moderation.add("raw", new JsonObject());
    moderation.getAsJsonObject("raw").add("hashMatches", recorded);
    String decision = str(moderation, "decision");
    if (matches.stream().anyMatch(match -> "block".equals(str(match, "action")))
        && ("allowed".equals(decision) || "limited".equals(decision) || "age-restricted".equals(decision))) {
      moderation.addProperty("decision", "blocked");
      if (moderation.get("automated") instanceof JsonObject automated) {
        automated.addProperty("decision", "blocked");
        automated.addProperty("source", "hash-list");
      }
    }
  }

  /** How many bits two hex hashes of 64 characters differ by; 256 when either isn't one. */
  private static int hashDistance(String a, String b) {
    if (a == null || b == null || a.length() != 64 || b.length() != 64) return 256;
    try {
      int distance = 0;
      for (int i = 0; i < 64; i += 16) {
        distance += Long.bitCount(Long.parseUnsignedLong(a.substring(i, i + 16), 16) ^ Long.parseUnsignedLong(b.substring(i, i + 16), 16));
      }
      return distance;
    } catch (NumberFormatException invalid) {
      return 256;
    }
  }

  /** The asset's {@code processingOptions.features.<feature>.enabled} as uploaded, or null when it wasn't set. */
  private Boolean feature(JsonObject asset, String feature) {
    JsonObject uploaded = processingOptions.get(str(asset, "id"));
    JsonElement enabled = uploaded == null ? null : path(uploaded, "features." + feature + ".enabled");
    return enabled != null && enabled.isJsonPrimitive() && enabled.getAsJsonPrimitive().isBoolean() ? enabled.getAsBoolean() : null;
  }

  /** An evaluated detection result that found nothing. */
  private static JsonObject evaluated(String list) {
    JsonObject result = new JsonObject();
    result.addProperty("status", "evaluated");
    result.add(list, new JsonArray());
    return result;
  }

  /**
   * Finishes processing every uploaded asset still processing, as {@link
   * MockCalmLensServerClient#completeProcessing(String)} would, for {@link
   * MockCalmLensServerClient.Options#completeProcessing(boolean)}.
   */
  private void completeQueued() {
    List<JsonObject> queued = projectAssets().stream()
        .filter(asset -> "processing".equals(str(asset.getAsJsonObject("classification"), "status"))
            && "completed".equals(str(asset.getAsJsonObject("upload"), "status")))
        .sorted(Comparator
            .comparingInt((JsonObject asset) -> "bundle".equals(str(asset, "type")) ? 1 : 0)
            .thenComparingLong(asset -> asset.get("createdAt").getAsLong())
            .thenComparing(asset -> str(asset, "id")))
        .toList();
    for (JsonObject asset : queued) {
      String id = str(asset, "id");
      JsonObject current = storage.assets.get(id);
      if (current != null && "processing".equals(str(current.getAsJsonObject("classification"), "status"))
          && "completed".equals(str(current.getAsJsonObject("upload"), "status")))
        moderateStored(current, MockCalmLensServerClient.Trigger.COMPLETE, null);
    }
  }

  /**
   * Asks {@code moderate} (unless {@code decision} is given) and settles a processing asset with
   * its events; a {@code pending} decision leaves it processing.
   */
  void moderateStored(JsonObject asset, MockCalmLensServerClient.Trigger trigger, MockDecision decision) {
    MockDecision settled = decision != null ? decision
        : ("bundle".equals(str(asset, "type")) ? bundleDecision(asset, trigger) : decisionFor(asset, trigger, true));
    if (settled.status() == MockCalmLensServerClient.Outcome.PENDING) return;
    JsonObject report = decided(asset, settled);
    recordProcessingEvents(asset, settled);
    recordQueuedReport(asset, report);
    settleVersion(asset);
  }

  void completeBundleChildren(String bundleId) {
    List<JsonObject> children = projectAssets().stream()
        .filter(asset -> bundleId.equals(str(asset, "parentId")))
        .sorted(Comparator.comparingLong((JsonObject asset) -> asset.get("createdAt").getAsLong())
            .thenComparing(asset -> str(asset, "id")))
        .toList();
    for (JsonObject child : children) {
      String childId = str(child, "id");
      JsonObject current = storage.assets.get(childId);
      if (current != null && "processing".equals(str(current.getAsJsonObject("classification"), "status"))
          && "completed".equals(str(current.getAsJsonObject("upload"), "status"))) {
        moderateStored(current, MockCalmLensServerClient.Trigger.COMPLETE, null);
      }
    }
  }

  private static int bundleOutcomeRank(String status) {
    return switch (Objects.requireNonNullElse(status, "")) {
      case "purged" -> 6;
      case "blocked" -> 5;
      case "failed" -> 4;
      case "pending" -> 3;
      case "age-restricted" -> 2;
      case "limited" -> 1;
      default -> 0;
    };
  }

  private MockDecision bundleDecision(JsonObject bundle, MockCalmLensServerClient.Trigger trigger) {
    String bundleId = str(bundle, "id");
    List<JsonObject> children = projectAssets().stream()
        .filter(asset -> bundleId.equals(str(asset, "parentId")))
        .sorted(Comparator.comparingLong((JsonObject asset) -> asset.get("createdAt").getAsLong())
            .thenComparing(asset -> str(asset, "id")))
        .toList();
    if (children.isEmpty()) return decisionFor(bundle, trigger, true);

    String winning = "allowed";
    List<String> childOutcomes = new ArrayList<>(children.size());
    for (JsonObject child : children) {
      String clsStatus = str(child.getAsJsonObject("classification"), "status");
      JsonObject mod = child.getAsJsonObject("classification").getAsJsonObject("moderation");
      String childDecision = mod == null ? null : str(mod, "decision");
      String effective = "pending";
      if ("purged".equals(childDecision)) effective = "purged";
      else if ("blocked".equals(childDecision)) effective = "blocked";
      else if ("failed".equals(clsStatus)) effective = "failed";
      else if ("completed".equals(clsStatus) && childDecision != null && !"pending".equals(childDecision)) effective = childDecision;
      childOutcomes.add(effective);
      if (bundleOutcomeRank(effective) > bundleOutcomeRank(winning)) winning = effective;
    }
    if ("pending".equals(winning) || "failed".equals(winning)) return MockDecision.of(winning);

    MockDecision decision = MockDecision.of(winning);
    if (!"allowed".equals(winning)) {
      Map<String, Double> flagScores = new LinkedHashMap<>();
      for (int i = 0; i < children.size(); i++) {
        if (!winning.equals(childOutcomes.get(i))) continue;
        JsonObject mod = children.get(i).getAsJsonObject("classification").getAsJsonObject("moderation");
        JsonElement rawCatsEl = path(mod, "raw.categories");
        JsonObject rawCats = rawCatsEl != null && rawCatsEl.isJsonObject() ? rawCatsEl.getAsJsonObject() : null;
        JsonElement flaggedEl = mod.get("flaggedCategories");
        if (flaggedEl != null && flaggedEl.isJsonArray()) {
          for (JsonElement catEl : flaggedEl.getAsJsonArray()) {
            String cat = catEl.getAsString();
            double score = 1.0;
            if (rawCats != null && rawCats.has(cat) && rawCats.get(cat).isJsonObject()) {
              JsonElement s = rawCats.getAsJsonObject(cat).get("score");
              if (s != null && s.isJsonPrimitive() && s.getAsJsonPrimitive().isNumber() && s.getAsDouble() >= 0.5) score = s.getAsDouble();
            }
            Double prev = flagScores.get(cat);
            if (prev == null || score > prev) flagScores.put(cat, score);
          }
        }
      }
      flagScores.forEach(decision::flag);
    }
    Map<String, JsonObject> bestRegions = new TreeMap<>();
    int winningRank = bundleOutcomeRank(winning);
    for (JsonObject child : children) {
      JsonElement regionsEl = child.getAsJsonObject("classification").getAsJsonObject("moderation").get("regions");
      if (regionsEl == null || !regionsEl.isJsonArray()) continue;
      for (JsonElement el : regionsEl.getAsJsonArray()) {
        if (!el.isJsonObject()) continue;
        JsonObject entry = el.getAsJsonObject();
        String reg = str(entry, "region");
        String regStatus = str(entry, "status");
        int rank = bundleOutcomeRank(regStatus);
        if (reg == null || reg.isEmpty() || rank <= winningRank) continue;
        JsonObject prev = bestRegions.get(reg);
        if (prev == null || rank > bundleOutcomeRank(str(prev, "status"))) bestRegions.put(reg, entry);
      }
    }
    for (JsonObject entry : bestRegions.values()) {
      decision.region(str(entry, "region"), str(entry, "status"), str(entry, "rule"), str(entry, "category"));
    }
    Set<String> uncertainCategories = new HashSet<>();
    boolean hasUncertain = false;
    boolean hasSampled = false;
    for (JsonObject child : children) {
      JsonElement reviewEl = path(child, "classification.moderation.pendingReview");
      if (reviewEl == null || !reviewEl.isJsonObject()) continue;
      JsonObject review = reviewEl.getAsJsonObject();
      String reason = str(review, "reason");
      if ("uncertain".equals(reason)) {
        hasUncertain = true;
        JsonElement cats = review.get("uncertainCategories");
        if (cats != null && cats.isJsonArray()) {
          for (JsonElement catEl : cats.getAsJsonArray()) {
            if (catEl.isJsonPrimitive()) uncertainCategories.add(catEl.getAsString());
          }
        }
      } else if ("sampled".equals(reason)) {
        hasSampled = true;
      }
    }
    if (hasUncertain) {
      decision.pendingReview("uncertain", MockClassification.CATEGORIES.stream().filter(uncertainCategories::contains).toList());
    } else if (hasSampled) {
      decision.pendingReview("sampled");
    }
    return decision;
  }

  /**
   * The events the pipeline records when it settles an asset (AssetClassification.ts and
   * AssetErrorAlert.ts): {@code asset.classified} and the automated {@code asset.<status>}, or
   * {@code asset.failed}.
   */
  private void recordProcessingEvents(JsonObject asset, MockDecision decision) {
    MockCalmLensServerClient.Outcome status = decision.status();
    if (status == MockCalmLensServerClient.Outcome.PENDING) return;
    String type = str(asset, "type");
    if (status == MockCalmLensServerClient.Outcome.FAILED) {
      String reason = str(asset.getAsJsonObject("classification"), "failureReason");
      recordEvent("asset.failed", "high", AUTOMATED_ACTOR, asset, List.of(assetNameFact(asset), EventFact.of("asset-type", type, null),
          EventFact.of("previous-status", "processing", null), EventFact.of("failure-reason", reason == null ? "processing-error" : reason, null)));
      return;
    }
    List<String> flagged = decision.flaggedCategories();
    JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
    // A hash list match can block what the decision allowed.
    String decided = Objects.requireNonNullElse(str(moderation, "decision"), status.value());
    recordEvent("asset.classified", "low", AUTOMATED_ACTOR, asset, List.of(EventFact.of("flagged-categories", flagged, null),
        EventFact.of("moderation-status", decided, null), EventFact.of("asset-type", type, null), assetNameFact(asset)));
    // Like the event catalog: only allowing and limiting are low severity.
    recordDecisionEvent(decided, AUTOMATED_ACTOR, asset, List.of(EventFact.of("flagged-categories", flagged, null),
        EventFact.of("asset-type", type, null), assetNameFact(asset)));
    // Like AssetDecisionEvents.ts: the closest match, after the decision.
    JsonElement matches = path(moderation, "raw.hashMatches");
    if (matches instanceof JsonArray list && !list.isEmpty()) {
      JsonObject match = list.get(0).getAsJsonObject();
      String hashListId = str(match, "hashListId");
      JsonObject hashList = storage.hashLists.get(hashListId);
      recordEvent("asset.hash-matched", "high", AUTOMATED_ACTOR, asset, List.of(
          EventFact.of("hash-list-id", hashListId, null),
          EventFact.of("hash-list-name", hashList == null ? "" : str(hashList, "name"),
              "https://calmlens.com/go/hash-list/" + ClientAccess.Holder.get().encodeComponent(hashListId)),
          EventFact.of("distance", 0, null), EventFact.of("match-action", str(match, "action"), null),
          EventFact.of("asset-type", type, null), assetNameFact(asset)));
    }
  }

  /**
   * Records the {@code asset.<decision>} event, or {@code asset.requirement-not-met} for an image
   * short of its upload's face rule that isn't blocked or purged.
   */
  void recordDecisionEvent(String decision, JsonObject actor, JsonObject asset, List<EventFact> facts) {
    if (unmetRule(asset) && !"blocked".equals(decision) && !"purged".equals(decision)) {
      List<EventFact> all = new ArrayList<>(List.of(EventFact.of("feature", "face-detection", null),
          EventFact.of("unmet-reason", str(asset.getAsJsonObject("classification").getAsJsonObject("faceDetection"), "unmetReason"), null),
          EventFact.of("moderation-status", decision, null)));
      all.addAll(facts);
      recordEvent("asset.requirement-not-met", "low", actor, asset, all);
      return;
    }
    // Like the event catalog: only allowing and limiting are low severity.
    recordEvent("asset." + decision, decision.equals("allowed") || decision.equals("limited") ? "low" : "high", actor, asset, facts);
  }

  /** Whether an image doesn't meet its upload's face rule, so it isn't delivered. */
  private static boolean unmetRule(JsonObject asset) {
    return asset.getAsJsonObject("classification").get("faceDetection") instanceof JsonObject faces
        && "not-met".equals(str(faces, "requirement"));
  }

  /** A face counts towards an upload's rule from this confidence and share of the image's width. */
  private static final double COUNTED_FACE_CONFIDENCE = 0.9, COUNTED_FACE_WIDTH = 0.1;

  /** Adds how the detected faces compare with the upload's rule, as the API does. */
  private static void applyFaceRequirement(JsonObject result, JsonObject rule) {
    long count = 0;
    for (JsonElement element : result.getAsJsonArray("faces")) {
      JsonObject face = element.getAsJsonObject();
      if (face.get("confidence").getAsDouble() >= COUNTED_FACE_CONFIDENCE
          && face.getAsJsonObject("box").get("width").getAsDouble() >= COUNTED_FACE_WIDTH) count++;
    }
    String reason = rule.has("min") && count < rule.get("min").getAsLong() ? "too-few"
        : rule.has("max") && count > rule.get("max").getAsLong() ? "too-many" : null;
    result.addProperty("requirement", reason == null ? "met" : "not-met");
    if (reason != null) result.addProperty("unmetReason", reason);
  }

  /** The most earlier posts a reply's context may reference. */
  private static final int CONTEXT_MAX_ITEMS = 20;
  /** The longest description of the content, in UTF-16 units as the API counts it. */
  private static final int CONTEXT_MAX_DESCRIPTION = 1_000;
  /** The most recent earlier posts CalmLens uses. */
  private static final int CONTEXT_USED_ITEMS = 10;
  /** The most characters (Unicode code points) of earlier posts CalmLens uses. */
  private static final int CONTEXT_USED_CHARACTERS = 8_000;
  /** The most characters of one earlier post's text CalmLens reads. */
  private static final int CONTEXT_MAX_ITEM_CHARACTERS = 2_000;

  /**
   * Like the API, a reply's context references the project's own assets, each read for its text:
   * a text asset's own text or the text found in it. Only the references CalmLens uses are kept:
   * walking from the newest, at most {@link #CONTEXT_USED_ITEMS} posts within
   * {@link #CONTEXT_USED_CHARACTERS} code points, oldest first; the newest is always kept.
   * References to assets the project doesn't have count for nothing and are listed in {@code
   * missingItems}; a post whose content isn't retained is refused with {@code
   * context/content-not-retained}. Null when nothing sent counts.
   */
  private JsonElement usedContext(JsonElement context) throws Failure {
    if (context == null || context.isJsonNull()) return JsonNull.INSTANCE;
    if (!context.isJsonObject()) throw Failure.validation("validation/invalid-type", "context", context);
    for (String key : context.getAsJsonObject().keySet()) if (!key.equals("items") && !key.equals("description")) throw Failure.unknownField("context", key);
    JsonElement described = context.getAsJsonObject().get("description");
    String description = null;
    if (described != null && !described.isJsonNull()) {
      if (!described.isJsonPrimitive() || !described.getAsJsonPrimitive().isString()) throw Failure.validation("validation/invalid-type", "context.description", described);
      description = described.getAsString().strip();
      if (description.isEmpty()) throw Failure.validation("validation/too-small", "context.description", described);
      if (description.length() > CONTEXT_MAX_DESCRIPTION) throw Failure.validation("validation/too-big", "context.description", described);
    }
    JsonElement given = context.getAsJsonObject().get("items");
    if (given == null) given = new JsonArray();
    if (!given.isJsonArray()) throw Failure.validation("validation/invalid-type", "context.items", given);
    JsonArray items = given.getAsJsonArray();
    if (items.size() > CONTEXT_MAX_ITEMS) throw Failure.validation("validation/too-big", "context.items", given);
    // Like the API's schema, every reference is checked, a malformed asset ID included, before any lookup.
    for (int index = 0; index < items.size(); index++) {
      JsonElement item = items.get(index);
      String at = "context.items." + index;
      if (!item.isJsonObject()) throw Failure.validation("validation/invalid-type", at, item);
      for (String key : item.getAsJsonObject().keySet()) if (!key.equals("assetId")) throw Failure.unknownField(at, key);
      JsonElement id = item.getAsJsonObject().get("assetId");
      if (id == null || !id.isJsonPrimitive() || !id.getAsJsonPrimitive().isString())
        throw Failure.validation("validation/invalid-type", at + ".assetId", id);
      if (!ASSET_ID_PATTERN.matcher(id.getAsString()).matches())
        throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, at + ".assetId", id);
    }
    List<String> ids = new ArrayList<>();
    List<Integer> lengths = new ArrayList<>();
    JsonArray missing = new JsonArray();
    for (JsonElement item : items) {
      JsonElement id = item.getAsJsonObject().get("assetId");
      JsonObject post = storage.assets.get(id.getAsString());
      if (post == null || !projectId.equals(str(post, "projectId"))) {
        JsonObject reference = new JsonObject();
        reference.addProperty("assetId", id.getAsString());
        missing.add(reference);
        continue;
      }
      JsonObject options = processingOptions.get(id.getAsString());
      if (options == null || !bool(options, "retainContent"))
        throw Failure.of(ErrorCodes.CONTEXT_CONTENT_NOT_RETAINED, Map.of("assetId", id.getAsString()));
      String text = contextText(post);
      ids.add(id.getAsString());
      lengths.add(text.codePointCount(0, text.length()));
    }
    java.util.ArrayDeque<String> selected = new java.util.ArrayDeque<>();
    int characters = 0;
    for (int index = ids.size() - 1; index >= 0 && selected.size() < CONTEXT_USED_ITEMS; index--) {
      if (!selected.isEmpty() && characters + lengths.get(index) > CONTEXT_USED_CHARACTERS) break;
      selected.addFirst(ids.get(index));
      characters += lengths.get(index);
    }
    if (selected.isEmpty() && missing.isEmpty() && description == null) return JsonNull.INSTANCE;
    JsonArray used = new JsonArray();
    for (String id : selected) {
      JsonObject item = new JsonObject();
      item.addProperty("assetId", id);
      used.add(item);
    }
    JsonObject result = new JsonObject();
    if (description != null) result.addProperty("description", description);
    result.add("items", used);
    if (!missing.isEmpty()) result.add("missingItems", missing);
    return result;
  }

  /** An earlier post's text, to the most CalmLens reads of one post; empty once its content is gone. */
  private String contextText(JsonObject asset) {
    byte[] bytes = "plaintext-document".equals(str(asset, "type")) ? storedBytes(asset) : null;
    JsonElement extracted = asset.getAsJsonObject("content").get("extractedText");
    String text = bytes != null ? new String(bytes, StandardCharsets.UTF_8)
        : extracted != null && extracted.isJsonObject() && "string".equals(str(extracted.getAsJsonObject(), "type"))
            ? str(extracted.getAsJsonObject(), "content") : "";
    text = text.strip();
    int count = text.codePointCount(0, text.length());
    return count <= CONTEXT_MAX_ITEM_CHARACTERS ? text : text.substring(0, text.offsetByCodePoints(0, CONTEXT_MAX_ITEM_CHARACTERS));
  }

  /**
   * Moves an asset to an outcome like the pipeline: a decision finishes processing, {@code purged}
   * removes the content (with {@code purgeReason}, {@code policy} for the pipeline), and finished
   * processing removes content held only temporarily. A decided asset gets its rendered file and
   * preview (with a ThumbHash for its placeholder), which go with its content.
   */
  void applyOutcome(JsonObject asset, MockCalmLensServerClient.Outcome outcome, String purgeReason, long now, JsonObject report) {
    boolean decided = outcome != MockCalmLensServerClient.Outcome.PENDING && outcome != MockCalmLensServerClient.Outcome.FAILED;
    JsonObject content = asset.getAsJsonObject("content");
    String contentStatus = str(content, "status");
    boolean purge = outcome == MockCalmLensServerClient.Outcome.PURGED && !"removed".equals(contentStatus);
    boolean remove = purge || decided && "temporary".equals(contentStatus);
    if (remove) {
      storage.content.remove(str(asset, "id"));
      content.addProperty("status", "removed");
      content.addProperty("removalReason", purge ? purgeReason : "retention");
      asset.add("context", JsonNull.INSTANCE);
      content.addProperty("updatedAt", now);
      content.add("extractedText", JsonNull.INSTANCE);
      content.add("metadata", JsonNull.INSTANCE);
      withoutRendering(content);
    } else if (!"removed".equals(contentStatus) && !purge && !held(asset)) {
      // Like the API, an asset whose content is held has its rendered file and preview, completed
      // by its decision; removing content removes them with it, so no placeholder outlives the
      // content, and a safety hold withholds them.
      applyRendering(asset, decided);
    } else {
      withoutRendering(content);
    }
    JsonObject classification = asset.getAsJsonObject("classification");
    classification.addProperty("status", decided ? "completed" : outcome == MockCalmLensServerClient.Outcome.FAILED ? "failed" : "processing");
    // Like the API, a failure carries its reason; the mock never decodes content, so it fails processing.
    classification.add("failureReason", outcome == MockCalmLensServerClient.Outcome.FAILED ? new JsonPrimitive("processing-error") : JsonNull.INSTANCE);
    classification.addProperty("updatedAt", now);
    classification.add("completedAt", decided ? new JsonPrimitive(now) : JsonNull.INSTANCE);
    JsonObject moderation = classification.getAsJsonObject("moderation");
    moderation.addProperty("decision", decided ? outcome.value() : null);
    if (report != null) report.entrySet().forEach(entry -> moderation.add(entry.getKey(), entry.getValue().deepCopy()));
    asset.getAsJsonObject("upload").addProperty("status", "completed");
    asset.getAsJsonObject("upload").addProperty("updatedAt", now);
    asset.addProperty("updatedAt", now);
  }

  /** Whether a safety hold is on the asset. */
  private static boolean held(JsonObject asset) {
    JsonElement hold = asset.getAsJsonObject("content").get("safetyHold");
    return hold != null && !hold.isJsonNull();
  }

  /**
   * Removing or withholding content removes its rendered file, HLS stream, captions and preview, as
   * the API does. The mock never prepares an HLS stream or captions.
   */
  private static void withoutRendering(JsonObject content) {
    content.add("rendered", JsonNull.INSTANCE);
    content.add("hls", JsonNull.INSTANCE);
    content.add("captions", JsonNull.INSTANCE);
    content.add("preview", JsonNull.INSTANCE);
  }

  /** A preview of the given size, with the mock ThumbHash and average colour once processed. */
  private static JsonObject mockPreview(Integer width, Integer height, boolean processed) {
    JsonObject preview = new JsonObject();
    preview.add("width", width == null ? JsonNull.INSTANCE : new JsonPrimitive(width));
    preview.add("height", height == null ? JsonNull.INSTANCE : new JsonPrimitive(height));
    preview.add("thumbhash", processed ? new JsonPrimitive(MOCK_THUMBHASH) : JsonNull.INSTANCE);
    preview.add("averageColor", processed ? new JsonPrimitive("#7f7f7f") : JsonNull.INSTANCE);
    return preview;
  }

  /** A rendered file of unknown size. */
  private static JsonObject mockRendered(String kind, String format) {
    JsonObject rendered = new JsonObject();
    rendered.addProperty("kind", kind);
    rendered.addProperty("format", format);
    rendered.add("width", JsonNull.INSTANCE);
    rendered.add("height", JsonNull.INSTANCE);
    return rendered;
  }

  /**
   * Sets the rendered file and preview the API reports for an asset with its content held. Once
   * uploaded, an image renders as itself with a preview that has no ThumbHash yet, and a PDF and
   * browser-safe audio and video render as uploaded. Once processed, a website renders as its
   * screenshot; a document or presentation as a PDF, with its first page as the preview; video and
   * audio as a browser-safe file (MP4 or M4A unless browsers play the upload), audio with a
   * waveform preview and video with no poster; and every preview has its ThumbHash. Text,
   * spreadsheets and other files have neither. The mock decodes nothing, so sizes are unknown,
   * audio has no peaks, and audio and video never get an HLS stream; it transcribes nothing, so
   * they never get captions.
   */
  private static void applyRendering(JsonObject asset, boolean processed) {
    JsonObject content = asset.getAsJsonObject("content");
    content.add("hls", JsonNull.INSTANCE);
    content.add("captions", JsonNull.INSTANCE);
    String type = str(asset, "type"), format = str(content, "format");
    String mime = format == null ? "" : format.toLowerCase(Locale.ROOT).split(";", 2)[0].strip();
    boolean browserSafe = BROWSER_SAFE_MEDIA_FORMATS.contains(mime);
    boolean rendersOnUpload = "image".equals(type) || mime.equals("application/pdf")
        || ("video".equals(type) || "audio".equals(type)) && browserSafe;
    withoutRendering(content);
    if (!processed && !rendersOnUpload) return;
    switch (type) {
      case "image" -> {
        content.add("rendered", mockRendered("image", format == null ? "image/png" : format));
        content.add("preview", mockPreview(null, null, processed));
      }
      case "website" -> {
        content.add("rendered", mockRendered("image", "image/png"));
        content.add("preview", mockPreview(null, null, processed));
      }
      case "multimedia-document" -> {
        if (SPREADSHEET_MIME_TYPES.contains(mime)) return;
        content.add("rendered", mockRendered("pdf", "application/pdf"));
        if (processed) content.add("preview", mockPreview(null, null, true));
      }
      case "video" -> content.add("rendered", mockRendered("video", browserSafe ? format : "video/mp4"));
      case "audio" -> {
        JsonObject rendered = mockRendered("audio", browserSafe ? format : "audio/mp4");
        if (processed) rendered.add("peaks", new JsonArray());
        content.add("rendered", rendered);
        if (processed) content.add("preview", mockPreview(WAVEFORM_WIDTH, WAVEFORM_HEIGHT, true));
      }
      default -> {}
    }
  }

  /** How long an unfinished multipart upload takes parts. The mock reports it, but keeps uploads open. */
  private static final long UPLOAD_EXPIRY_MS = 7L * 24 * 3_600_000;

  /** The checksum the query sends as {@code key}, in lower case, or null. */
  private static String sentSha256(JsonObject q, String key) throws Failure {
    JsonElement sent = q.get(key);
    if (sent == null) return null;
    if (!isString(sent) || !sent.getAsString().matches("[0-9a-fA-F]{64}")) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, key, sent);
    return sent.getAsString().toLowerCase(Locale.ROOT);
  }

  /** Refuses bytes (one {@code part}, or the whole {@code file}) that don't have the checksum sent with them. */
  private static void checkSha256(String expected, String scope, byte[]... chunks) throws Failure {
    if (expected == null) return;
    String received;
    try {
      java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
      for (byte[] chunk : chunks) if (chunk != null) digest.update(chunk);
      received = java.util.HexFormat.of().formatHex(digest.digest());
    } catch (java.security.NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
    if (!received.equals(expected))
      throw Failure.of(ErrorCodes.UPLOAD_CHECKSUM_MISMATCH, Map.of("scope", scope, "expected", expected, "received", received));
  }

  /** What an unfinished multipart upload has received. */
  private JsonObject listParts(JsonObject asset) throws Failure {
    String id = str(asset, "id");
    JsonObject open = uploads.get(id);
    MockCalmLensServerClient.StoredContent stored = storage.content.get(id);
    if (open == null || stored == null) throw new Failure(ErrorCodes.UPLOAD_NOT_OPEN);
    JsonArray parts = new JsonArray();
    for (var part : stored.parts().entrySet()) {
      JsonObject each = new JsonObject();
      each.addProperty("partNumber", part.getKey());
      each.addProperty("sizeInBytes", part.getValue().length);
      each.add("sha256", open.getAsJsonObject("checksums").get(part.getKey().toString()));
      parts.add(each);
    }
    JsonObject listed = new JsonObject();
    listed.addProperty("assetId", id);
    listed.addProperty("parallel", open.has("partSize"));
    listed.add("partSizeInBytes", parts.get(0).getAsJsonObject().get("sizeInBytes"));
    listed.add("totalSizeInBytes", open.has("total") ? open.get("total") : JsonNull.INSTANCE);
    listed.add("expiresAt", asset.getAsJsonObject("upload").get("expiresAt"));
    listed.add("parts", parts);
    return listed;
  }

  /**
   * Checks a part of an upload started with {@code parallelParts}, whose parts come in any order:
   * null when the upload has it already, otherwise whether it is the last one missing.
   */
  private static Boolean parallelPart(JsonObject open, long number, long size, String checksum) throws Failure {
    long total = open.get("total").getAsLong(), partSize = open.get("partSize").getAsLong(), count = (total + partSize - 1) / partSize;
    if (number > count) throw Failure.of(ErrorCodes.UPLOAD_PART_INVALID_NUMBER, Map.of("partCount", count, "receivedPartNumber", number));
    long expected = number == count ? total - (count - 1) * partSize : partSize;
    if (size != expected) throw Failure.of(ErrorCodes.UPLOAD_SIZE_MISMATCH, Map.of("expectedSizeInBytes", expected, "receivedSizeInBytes", size));
    JsonObject checksums = open.getAsJsonObject("checksums");
    if (!checksums.has(String.valueOf(number))) return checksums.size() + 1 == count;
    String stored = str(checksums, String.valueOf(number));
    if (checksum != null && stored != null && !stored.equals(checksum)) throw Failure.of(ErrorCodes.UPLOAD_PART_CONFLICT, Map.of("partNumber", number));
    return null;
  }

  private void uploadPart(JsonObject asset, JsonObject q, byte[] raw, long now) throws Failure {
    // In the API's order: the upload must be open, parts arrive in order (in any order for one
    // started with parallelParts), image totals and the
    // declared total are checked, then the part itself (5 MiB unless it is the last). First, the
    // query's numbers, which the API's schema reads with z.coerce.number().
    Long partNumber = coercedWhole(q.get("partNumber"), "partNumber", 1, Long.MAX_VALUE);
    coercedWhole(q.get("sizeInBytes"), "sizeInBytes", 1, Long.MAX_VALUE);
    String id = str(asset, "id");
    JsonObject open = uploads.get(id);
    MockCalmLensServerClient.StoredContent stored = storage.content.get(id);
    JsonObject upload = asset.getAsJsonObject("upload");
    if (open == null || stored == null || !"uploading".equals(str(upload, "status"))) throw new Failure(ErrorCodes.UPLOAD_NOT_OPEN);
    long expected = (upload.get("partsReceived").isJsonNull() ? 0 : upload.get("partsReceived").getAsLong()) + 1;
    long number = partNumber == null ? -1 : partNumber;
    byte[] part = raw == null ? new byte[0] : raw;
    boolean last = bool(q, "isFinal"), parallel = open.has("partSize");
    String checksum = sentSha256(q, "sha256");
    if (parallel) {
      Boolean completes = parallelPart(open, number, part.length, checksum);
      if (completes == null) return;
      last = completes;
    } else if (number != expected || number > MAX_UPLOAD_PARTS) {
      Map<String, Object> details = new LinkedHashMap<>();
      details.put("expectedPartNumber", expected);
      details.put("receivedPartNumber", number);
      throw new Failure(ErrorCodes.UPLOAD_PART_INVALID_NUMBER, ErrorCodes.httpStatus(ErrorCodes.UPLOAD_PART_INVALID_NUMBER).orElse(409), "Expected part " + expected, details);
    }
    checkSha256(checksum, "part", part);
    checkDeclaredSize(q, part.length, true, false);
    long received = asset.getAsJsonObject("content").get("sizeInBytes").getAsLong() + part.length;
    Long total = open.has("total") ? open.get("total").getAsLong() : null;
    checkUploadSize(str(asset, "type"), Objects.requireNonNullElse(str(asset.getAsJsonObject("content"), "format"), ""), received, true);
    check(totalSizeError(total, received, last));
    if (!last && !parallel && part.length < MIN_PART_BYTES) throw new Failure(ErrorCodes.UPLOAD_PAYLOAD_INVALID, "Multipart upload parts must be at least 5MiB except the final part.");
    stored.parts().put((int) number, part.clone());
    open.getAsJsonObject("checksums").add(String.valueOf(number), nullable(checksum));
    if (last) {
      try {
        checkSha256(str(open, "totalSha256"), "file", stored.parts().values().toArray(new byte[0][]));
      } catch (Failure mismatch) {
        // Like the API, a file that isn't the one declared is removed.
        storage.assets.remove(id);
        storage.content.remove(id);
        uploads.remove(id);
        throw mismatch;
      }
      upload.add("expiresAt", JsonNull.INSTANCE);
    }
    asset.getAsJsonObject("content").addProperty("sizeInBytes", received);
    upload.add("partsReceived", last ? JsonNull.INSTANCE : new JsonPrimitive(stored.parts().size()));
    upload.addProperty("updatedAt", now);
    asset.addProperty("updatedAt", now);
    if (last) {
      // wait=false queues the final part; without wait, the upload's saved choice applies.
      boolean queue = q.has("wait") ? isFalse(q, "wait") : bool(open, "queue");
      uploads.remove(id);
      applyOutcome(asset, MockCalmLensServerClient.Outcome.PENDING, "policy", now(), null);
      finishUpload(asset, decisionFor(asset, MockCalmLensServerClient.Trigger.UPLOAD, queue));
    }
  }

  /**
   * The events {@code asset.deleted}, {@code asset.content-removed}, {@code asset.retried}, {@code
   * asset.trashed} and {@code asset.restored} the API records for {@code actor}, with the {@code
   * batch-id} fact when a batch caused them.
   */
  private void lifecycle(String type, JsonObject asset, JsonObject actor, String batchId) {
    lifecycle(type, asset, actor, batchId, null);
  }

  /** Like {@link #lifecycle(String, JsonObject, JsonObject, String)}, with {@code asset.replaced}'s {@code replaced-by-asset-id} fact when one is given. */
  private void lifecycle(String type, JsonObject asset, JsonObject actor, String batchId, String replacedByAssetId) {
    List<EventFact> facts = new ArrayList<>(List.of(
        // A deleted asset has no portal page to link to.
        EventFact.of("asset-name", str(asset, "name"), type.equals("asset.deleted") ? null : "https://calmlens.com/go/asset/" + str(asset, "id")),
        EventFact.of("asset-type", str(asset, "type"), null)));
    if (batchId != null) facts.add(EventFact.of("batch-id", batchId, null));
    if (replacedByAssetId != null)
      facts.add(EventFact.of("replaced-by-asset-id", replacedByAssetId, "https://calmlens.com/go/asset/" + replacedByAssetId));
    recordEvent(type, "low", actor, asset, facts);
  }

  /** The actor of events and reviews the mock's API key causes. */
  static final JsonObject API_KEY_ACTOR = actor("api-key");
  static { API_KEY_ACTOR.addProperty("id", MockCalmLensServerClient.MOCK_API_KEY_ID); }
  /** The actor of a reviewer's decision through {@link MockCalmLensServerClient#decide}. */
  static final JsonObject USER_ACTOR = actor("user");
  /** The actor of the moderation pipeline's events. */
  static final JsonObject AUTOMATED_ACTOR = actor("automated");

  private static JsonObject actor(String type) {
    JsonObject actor = new JsonObject();
    actor.addProperty("type", type);
    actor.add("id", JsonNull.INSTANCE);
    return actor;
  }

  /** Facts as the API stores them: {@code key}, {@code value} (null included) and {@code url} when there is one. */
  static JsonArray facts(List<EventFact> facts) {
    JsonArray list = new JsonArray();
    for (EventFact fact : facts) {
      JsonObject item = new JsonObject();
      item.addProperty("key", fact.getKey());
      item.add("value", fact.getValue() == null ? JsonNull.INSTANCE : Json.GSON.toJsonTree(fact.getValue()));
      if (fact.getUrl().isPresent()) item.addProperty("url", fact.getUrl().get());
      list.add(item);
    }
    return list;
  }

  /** Each asset's latest event {@code resource.sequence}, which the API keeps on the asset. */
  private final Map<String, Long> assetSequences = new HashMap<>();

  /** The {@code resource.sequence} of the next event about an asset, like the API: 1 for its first event, then one more for each later one. */
  private long nextAssetSequence(String assetId) {
    return assetSequences.merge(assetId, 1L, Long::sum);
  }

  /**
   * The {@code resource} of a new event about {@code assetId}, {@code { kind: "asset", id, sequence }}
   * with the asset's next sequence, or JSON null for an event about no resource.
   */
  JsonElement nextAssetResource(String assetId) {
    if (assetId == null) return JsonNull.INSTANCE;
    JsonObject resource = new JsonObject();
    resource.addProperty("kind", "asset");
    resource.addProperty("id", assetId);
    JsonObject asset = storage.assets.get(assetId);
    JsonElement ext = asset == null ? null : asset.get("externalId");
    resource.add("externalId", ext != null && ext.isJsonPrimitive() ? ext : JsonNull.INSTANCE);
    resource.addProperty("sequence", nextAssetSequence(assetId));
    return resource;
  }

  /**
   * The project's asset outside the trash, other than {@code exceptId}, that holds {@code externalId}, like the API: a
   * trashed asset keeps its externalId but no longer reserves it, and lookups by external ID skip it.
   */
  private JsonObject externalIdHolder(String externalId, String exceptId) {
    if (externalId == null || externalId.isEmpty()) return null;
    return projectAssets().stream()
        .filter(a -> !str(a, "id").equals(exceptId) && externalId.equals(str(a, "externalId")) && !isTrashed(a))
        .findFirst().orElse(null);
  }

  /** The asset an upload with {@code returnExisting} returns instead of being stored, or null when there is none. */
  private JsonObject findExistingAsset(JsonObject fields, boolean multipart, boolean isBundle) throws Failure {
    JsonElement value = fields.get("returnExisting");
    if (value == null || value.isJsonNull()) return null;
    if (!(value instanceof JsonPrimitive flag && flag.isBoolean())) throw Failure.validation("validation/invalid-type", "returnExisting", value);
    // A bundle's sub-asset is refused for it by asBundleSubAsset.
    if (!flag.getAsBoolean() || str(fields, "parentId") != null) return null;
    String externalId = str(fields, "externalId");
    if (externalId == null || externalId.isEmpty() || bool(fields, "overwrite") || multipart || isBundle)
      throw new Failure(ErrorCodes.VALIDATION_INVALID_REQUEST, 400, "returnExisting needs an externalId, and one whole upload that isn't an overwrite",
          Map.of("field", "returnExisting"));
    return externalIdHolder(externalId, null);
  }

  /** {@code asset/duplicate-external-id}, naming the stored asset that holds the external ID in {@code details.assetId}, like the API. */
  private static Failure duplicateExternalId(JsonObject holder) {
    return Failure.of(ErrorCodes.ASSET_DUPLICATE_EXTERNAL_ID, Map.of("assetId", str(holder, "id")));
  }

  /** The {@code resource.sequence} of an asset's latest event, or 0 before its first. */
  long sequenceOf(String assetId) { return assetSequences.getOrDefault(assetId, 0L); }

  /**
   * A copy of {@code value} as the API returns it: every asset in it, at any depth (such as a
   * page's items or a search match's {@code asset}), has its {@code sequence} as it is now.
   * The mock keeps each asset's sequence itself, not in {@link MockCalmLensServerClient.Storage},
   * so every asset leaving the mock passes through here.
   */
  JsonElement publish(JsonElement value) {
    JsonElement copy = value.deepCopy();
    setSequences(copy);
    return copy;
  }

  private void setSequences(JsonElement value) {
    if (value instanceof JsonArray list) list.forEach(this::setSequences);
    else if (value instanceof JsonObject object) {
      object.entrySet().forEach(entry -> setSequences(entry.getValue()));
      if (isAsset(object)) object.addProperty("sequence", sequenceOf(object.get("id").getAsString()));
    }
  }

  /** Whether a JSON object in a response is an asset: an ID and its upload, classification and content states. */
  private static boolean isAsset(JsonObject object) {
    return object.get("id") instanceof JsonPrimitive id && id.isString()
        && object.get("upload") instanceof JsonObject && object.get("classification") instanceof JsonObject && object.get("content") instanceof JsonObject;
  }

  /** Adds an event that {@code actor} caused to the feed, about {@code asset} when there is one. */
  JsonObject recordEvent(String type, String severity, JsonObject actor, JsonObject asset, List<EventFact> facts) {
    return recordEventWithResource(type, severity, actor, nextAssetResource(asset == null ? null : asset.get("id").getAsString()), facts);
  }

  /** Adds an event that {@code actor} caused to the feed, with an explicit {@code resource}. */
  JsonObject recordEventWithResource(String type, String severity, JsonObject actor, JsonElement resource, List<EventFact> facts) {
    long now = now();
    JsonObject event = new JsonObject();
    event.addProperty("id", createId("evt"));
    event.addProperty("projectId", projectId);
    event.add("actor", actor.deepCopy());
    event.addProperty("type", type);
    event.addProperty("severity", severity);
    event.addProperty("title", type);
    event.add("description", JsonNull.INSTANCE);
    event.add("resource", resource == null ? JsonNull.INSTANCE : resource);
    event.add("facts", facts(facts));
    event.addProperty("createdAt", now);
    storage.events.add(event);
    return event;
  }

  /** An asset ID as the API's schema accepts it: {@code asset_} and 20 base62 characters. */
  private static final java.util.regex.Pattern ASSET_ID_PATTERN = java.util.regex.Pattern.compile("^asset_[0-9A-Za-z]{20}$");

  /** A folder ID as the API's schema accepts it: {@code fldr_} and 20 base62 characters. */
  private static final java.util.regex.Pattern FOLDER_ID_PATTERN = java.util.regex.Pattern.compile("^fldr_[0-9A-Za-z]{20}$");

  /** The argument each batch operation needs (POST_ASSET_BATCH_OPERATION_BODY_SCHEMA); the others take none. */
  private static final Map<String, String> BATCH_ARGUMENTS = Map.of(
      "add-tags", "tags", "remove-tags", "tags", "move", "folderId",
      "update-metadata", "metadata", "set-visibility", "visibility");

  private static final Set<String> BATCH_OPERATIONS = Set.of(
      "delete", "delete-permanently", "restore", "remove-content", "add-tags", "remove-tags",
      "move", "update-metadata", "auto-tag", "set-visibility");

  /** The longest a batch tag may be, trimmed, plus one. */
  private static final int BATCH_TAG_LIMIT = 200;

  /**
   * POST /projects/:id/assets/batch: validated like the API's schema (each operation takes the one
   * argument it needs and no other), then every asset must exist (only {@code delete-permanently}
   * and {@code restore} find one in the trash, and both need {@code assets:trash} for each), a
   * {@code delete}, {@code delete-permanently} or {@code restore} can't name a child asset ({@code
   * asset/child-not-deletable}) and a {@code move} can't name one ({@code asset/child-not-movable})
   * and needs one of the project's folders ({@code folder/not-found}) before anything changes. The
   * operation is applied at once, in request order, instead of in the background: {@code delete}
   * trashes or deletes each asset as {@code assets.delete} does and {@code delete-permanently}
   * deletes each for good as it does with {@code permanent}; {@code restore} restores each trashed
   * one and skips the rest; {@code remove-content} removes the content; {@code auto-tag} has each
   * asset ask for automatic tagging ({@link #requestAutoTagging}); {@code auto-tag} and the edits
   * record no event. Mock assets carry no safety holds, so none is skipped.
   */
  private JsonElement batch(JsonObject body, long now) throws Failure {
    java.util.LinkedHashSet<String> unique = checkAssetIds(body == null ? null : body.get("assetIds"), "assetIds", CalmLensServerClient.ASSET_BATCH_MAX_ASSETS);
    String operation = str(body, "operation");
    if (operation == null || !BATCH_OPERATIONS.contains(operation)) throw Failure.validation("validation/invalid-value", "operation", body.get("operation"));
    JsonElement tags = body.get("tags"), folderId = body.get("folderId"), metadata = body.get("metadata"), visibility = body.get("visibility");
    if (tags != null) {
      if (!tags.isJsonArray()) throw Failure.validation("validation/invalid-type", "tags", tags);
      JsonArray list = tags.getAsJsonArray();
      for (int index = 0; index < list.size(); index++) {
        JsonElement tag = list.get(index);
        if (!tag.isJsonPrimitive() || !tag.getAsJsonPrimitive().isString()) throw Failure.validation("validation/invalid-type", "tags." + index, tag);
        if (tag.getAsString().strip().length() >= BATCH_TAG_LIMIT) throw Failure.validation("validation/invalid-value", "tags." + index, tag);
      }
      if (list.isEmpty()) throw Failure.validation("validation/too-small", "tags", tags);
      if (list.size() > 50) throw Failure.validation("validation/too-big", "tags", tags);
    }
    if (folderId != null && !folderId.isJsonNull()) {
      if (!folderId.isJsonPrimitive() || !folderId.getAsJsonPrimitive().isString()) throw Failure.validation("validation/invalid-type", "folderId", folderId);
      if (!FOLDER_ID_PATTERN.matcher(folderId.getAsString()).matches()) throw Failure.validation("validation/invalid-format", "folderId", folderId);
    }
    if (metadata != null) {
      if (metadata.isJsonNull()) throw Failure.validation("validation/invalid-value", "metadata", metadata);
      checkMetadata(metadata);
      if (normalizeMetadata(metadata).size() == 0) throw Failure.validation("validation/too-small", "metadata", metadata);
    }
    if (visibility != null) checkEnum(visibility, "visibility", List.of("public", "private"));
    String needed = BATCH_ARGUMENTS.get(operation);
    if (needed != null && !body.has(needed)) throw Failure.validation("validation/invalid-value", needed, null);
    for (String field : List.of("tags", "folderId", "metadata", "visibility"))
      if (!field.equals(needed) && body.has(field)) throw Failure.validation("validation/invalid-value", field, body.get(field));
    String target = operation.equals("move") && folderId != null && !folderId.isJsonNull() ? folderId.getAsString() : null;
    if (target != null) folder(target);
    List<JsonObject> assets = new ArrayList<>();
    // Like the API, only restoring and deleting for good see assets in the trash, and both need
    // assets:trash: deleting for good bypasses the trash, so wherever the asset is.
    boolean includeTrashed = operation.equals("delete-permanently") || operation.equals("restore");
    for (String id : unique) {
      JsonObject asset = asset(id, includeTrashed);
      if (includeTrashed) requireGrant("assets:trash", str(asset, "folderId"));
      // A child is part of its parent's one decision: deleted and restored only with it.
      if (List.of("delete", "delete-permanently", "restore").contains(operation) && str(asset, "parentId") != null)
        throw new Failure(ErrorCodes.ASSET_CHILD_NOT_DELETABLE);
      if (operation.equals("move") && str(asset, "parentId") != null) throw new Failure(ErrorCodes.ASSET_CHILD_NOT_MOVABLE);
      assets.add(asset);
    }
    String batchId = createId("batch");
    for (JsonObject asset : assets) {
      switch (operation) {
        case "delete" -> deleteOrTrash(asset, batchId, false);
        case "delete-permanently" -> deleteOrTrash(asset, batchId, true);
        case "auto-tag" -> requestAutoTagging(asset, now);
        // Like the API, an asset whose externalId a live asset holds stays in the trash.
        case "restore" -> {
          if (isTrashed(asset) && externalIdHolder(str(asset, "externalId"), str(asset, "id")) == null) restoreTrashed(asset, batchId);
        }
        case "remove-content" -> removeContent(asset, now, API_KEY_ACTOR, batchId, "requested");
        // Its children move with it.
        case "move" -> moveWithChildren(asset, target, now);
        default -> { if (batchEdit(asset, operation, tags, metadata, visibility)) asset.addProperty("updatedAt", now); }
      }
    }
    JsonObject queued = new JsonObject();
    queued.addProperty("batchId", batchId);
    queued.addProperty("status", "queued");
    queued.addProperty("assetCount", assets.size());
    return queued;
  }

  /**
   * Applies a batch edit as the API does (editedValues): tags added (trimmed, each once, after the
   * asset's own) or removed keep the asset's others, metadata keys are set by field ID (a null value
   * removing one), and {@code set-visibility} updates CDN visibility.
   *
   * @return whether the asset changed
   */
  private static boolean batchEdit(JsonObject asset, String operation, JsonElement tags, JsonElement metadata, JsonElement visibility) {
    List<String> current = new ArrayList<>();
    if (asset.get("tags") instanceof JsonArray list) list.forEach(tag -> current.add(tag.getAsString()));
    switch (operation) {
      case "add-tags": {
        java.util.LinkedHashSet<String> added = new java.util.LinkedHashSet<>(current);
        tags.getAsJsonArray().forEach(tag -> added.add(tag.getAsString().strip()));
        if (added.size() == current.size()) return false;
        JsonArray result = new JsonArray();
        added.forEach(result::add);
        asset.add("tags", result);
        return true;
      }
      case "remove-tags": {
        Set<String> removing = new HashSet<>();
        tags.getAsJsonArray().forEach(tag -> removing.add(tag.getAsString().strip()));
        JsonArray kept = new JsonArray();
        current.stream().filter(tag -> !removing.contains(tag)).forEach(kept::add);
        if (kept.size() == current.size()) return false;
        asset.add("tags", kept);
        return true;
      }
      case "set-visibility": {
        String target = visibility.getAsString();
        if (target.equals(str(asset, "visibility"))) return false;
        asset.addProperty("visibility", target);
        return true;
      }
      case "update-metadata": {
        JsonObject items = asset.get("metadata") instanceof JsonObject existing ? existing.deepCopy() : new JsonObject();
        for (Map.Entry<String, JsonElement> entry : normalizeMetadata(metadata).entrySet()) {
          if (entry.getValue().isJsonNull()) items.remove(entry.getKey());
          else items.add(entry.getKey(), entry.getValue().deepCopy());
        }
        asset.add("metadata", items);
        return true;
      }
      default: return false;
    }
  }

  /**
   * Like the API (deleteOrTrashAsset): into the project's trash, with its child assets, recording
   * {@code asset.trashed}; or for good, recording {@code asset.deleted}, when {@code permanent} asks
   * for it or the project keeps no trash ({@code trashRetentionDays} 0).
   *
   * @return the trashed asset, or null once it is deleted for good
   */
  private JsonObject deleteOrTrash(JsonObject asset, String batchId, boolean permanent) {
    JsonElement retention = toProjectSettings().getAsJsonObject("settings").get("trashRetentionDays");
    if (permanent || (retention != null && retention.isJsonPrimitive() && retention.getAsLong() == 0)) {
      deleteAssetTree(str(asset, "id"));
      unlinkDeletedVersion(asset);
      lifecycle("asset.deleted", asset, API_KEY_ACTOR, batchId);
      return null;
    }
    setTrashedAt(asset, now());
    lifecycle("asset.trashed", asset, API_KEY_ACTOR, batchId);
    return asset;
  }

  /** Brings a trashed asset back with its child assets, recording {@code asset.restored}. */
  private JsonObject restoreTrashed(JsonObject asset, String batchId) {
    setTrashedAt(asset, null);
    lifecycle("asset.restored", asset, API_KEY_ACTOR, batchId);
    return asset;
  }

  /** Sets {@code trashedAt} on the asset and its descendants, as the API's trash does. */
  private void setTrashedAt(JsonObject asset, Long trashedAt) {
    long now = now();
    for (String id : treeIds(str(asset, "id"))) {
      JsonObject each = storage.assets.get(id);
      if (each == null) continue;
      each.add("trashedAt", trashedAt == null ? JsonNull.INSTANCE : new JsonPrimitive(trashedAt));
      each.addProperty("updatedAt", now);
    }
  }

  /** Files the asset and every asset extracted from it, at any depth, in {@code folderId}. */
  private void moveWithChildren(JsonObject asset, String folderId, long now) {
    for (String id : treeIds(str(asset, "id"))) {
      JsonObject each = storage.assets.get(id);
      if (each == null) continue;
      each.add("folderId", nullable(folderId));
      each.addProperty("updatedAt", now);
    }
  }

  /** The asset's ID and its descendants': its child assets, theirs, and so on. */
  private Set<String> treeIds(String id) {
    Set<String> tree = new java.util.LinkedHashSet<>(List.of(id));
    for (boolean added = true; added; ) {
      added = false;
      for (JsonObject other : projectAssets()) {
        String parentId = str(other, "parentId");
        if (parentId != null && tree.contains(parentId) && tree.add(str(other, "id"))) added = true;
      }
    }
    return tree;
  }

  /**
   * Like the API (settleAssetVersion), after every decision: an overwrite upload still claiming its
   * external ID takes it over once it is approved (allowed or limited, and not held for a person to
   * decide). The earlier holder gives it up, keeping {@code versionExternalId} and recording
   * {@code replacedByAssetId} and {@code asset.replaced}; the new asset records {@code
   * previousAssetId}. A refused upload keeps waiting, so a reviewer who later allows it moves the
   * external ID then.
   */
  void settleVersion(JsonObject asset) {
    String externalId = str(asset, "versionExternalId");
    boolean claiming = externalId != null && str(asset, "externalId") == null && str(asset, "previousAssetId") == null
        && str(asset, "replacedByAssetId") == null && str(asset, "parentId") == null && !isTrashed(asset);
    JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
    String decision = str(moderation, "decision");
    String reason = moderation.get("pendingReview") instanceof JsonObject pending ? str(pending, "reason") : null;
    boolean approved = ("allowed".equals(decision) || "limited".equals(decision)) && !unmetRule(asset) && !"held".equals(reason) && !"uncertain".equals(reason);
    if (!claiming || !approved || "removed".equals(str(asset.getAsJsonObject("content"), "status"))) return;
    long now = now();
    String id = str(asset, "id");
    JsonObject previous = externalIdHolder(externalId, id);
    // Recorded while the earlier version still holds the external ID, as the event names it.
    if (previous != null) lifecycle("asset.replaced", previous, AUTOMATED_ACTOR, null, id);
    if (previous != null) {
      previous.add("externalId", JsonNull.INSTANCE);
      previous.addProperty("versionExternalId", externalId);
      previous.addProperty("replacedByAssetId", id);
      previous.addProperty("updatedAt", now);
    }
    asset.addProperty("externalId", externalId);
    asset.add("previousAssetId", nullable(previous == null ? null : str(previous, "id")));
    asset.addProperty("updatedAt", now);
  }

  /**
   * Keeps a version chain whole when a version is deleted for good, as the API does
   * (unlinkDeletedVersion): its newer version now replaces its older one.
   */
  private void unlinkDeletedVersion(JsonObject asset) {
    long now = now();
    String previousId = str(asset, "previousAssetId"), replacedById = str(asset, "replacedByAssetId");
    JsonObject older = previousId == null ? null : storage.assets.get(previousId);
    JsonObject newer = replacedById == null ? null : storage.assets.get(replacedById);
    if (older != null) {
      older.add("replacedByAssetId", nullable(replacedById));
      older.addProperty("updatedAt", now);
    }
    if (newer != null) {
      newer.add("previousAssetId", nullable(previousId));
      newer.addProperty("updatedAt", now);
    }
  }

  /**
   * GET /assets/:id/versions, as the API lists them (listAssetVersions): newest first, from the
   * version holding the external ID back through each one it replaced. {@code cursor} is the ID of
   * the next, older version, as {@code nextCursor} gave it; an unknown one gives an empty page.
   */
  /** {@code asset/version-not-restorable}, with why. */
  private static Failure notRestorable(String reason) {
    return Failure.of(ErrorCodes.ASSET_VERSION_NOT_RESTORABLE, Map.of("reason", reason));
  }

  /**
   * {@code POST /assets/:assetId/rollback}, as the API makes an earlier version current again
   * (rollbackAssetVersion): the versions after it leave the chain as standalone assets without an
   * external ID, and it takes the external ID back.
   */
  private JsonObject rollbackVersion(JsonObject asset, long now) throws Failure {
    if (str(asset, "externalId") != null && !str(asset, "externalId").isEmpty() && str(asset, "replacedByAssetId") == null) return asset;
    String externalId = str(asset, "versionExternalId");
    if (str(asset, "replacedByAssetId") == null || externalId == null || externalId.isEmpty()) throw notRestorable("not-a-version");
    if ("removed".equals(str(asset.getAsJsonObject("content"), "status"))) throw notRestorable("content-removed");
    JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
    String decision = str(moderation, "decision");
    String reason = moderation.get("pendingReview") instanceof JsonObject pending ? str(pending, "reason") : null;
    boolean approved = ("allowed".equals(decision) || "limited".equals(decision)) && !unmetRule(asset) && !"held".equals(reason) && !"uncertain".equals(reason);
    if (!approved) throw notRestorable("not-approved");
    String id = str(asset, "id");
    Set<String> seen = new HashSet<>(List.of(id));
    for (JsonObject newer = storage.assets.get(str(asset, "replacedByAssetId")); newer != null && seen.add(str(newer, "id"));) {
      String next = str(newer, "replacedByAssetId");
      // Recorded while the holder still has the external ID, as the event names it.
      if (externalId.equals(str(newer, "externalId")) && !isTrashed(newer)) lifecycle("asset.replaced", newer, API_KEY_ACTOR, null, id);
      newer.add("externalId", JsonNull.INSTANCE);
      newer.add("versionExternalId", JsonNull.INSTANCE);
      newer.add("previousAssetId", JsonNull.INSTANCE);
      newer.add("replacedByAssetId", JsonNull.INSTANCE);
      newer.addProperty("updatedAt", now);
      newer = next == null ? null : storage.assets.get(next);
    }
    asset.addProperty("externalId", externalId);
    asset.add("versionExternalId", JsonNull.INSTANCE);
    asset.add("replacedByAssetId", JsonNull.INSTANCE);
    asset.addProperty("updatedAt", now);
    return asset;
  }

  private JsonObject listVersions(JsonObject asset, JsonObject q) throws Failure {
    long pageSize = bounded(q, "pageSize", DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    java.util.function.Function<String, JsonObject> inProject = versionId -> {
      JsonObject found = versionId == null ? null : storage.assets.get(versionId);
      return found != null && projectId.equals(str(found, "projectId")) ? found : null;
    };
    String cursor = str(q, "cursor");
    JsonObject next;
    if (cursor != null && !cursor.isEmpty()) {
      next = inProject.apply(cursor);
    } else {
      next = asset;
      Set<String> seen = new HashSet<>(List.of(str(asset, "id")));
      for (JsonObject newer = inProject.apply(str(asset, "replacedByAssetId")); newer != null && seen.add(str(newer, "id"));
           newer = inProject.apply(str(newer, "replacedByAssetId")))
        next = newer;
    }
    JsonArray items = new JsonArray();
    Set<String> seen = new HashSet<>();
    while (next != null && items.size() < pageSize && seen.add(str(next, "id"))) {
      items.add(next);
      next = inProject.apply(str(next, "previousAssetId"));
    }
    String nextCursor = next != null && !seen.contains(str(next, "id")) ? str(next, "id") : null;
    JsonObject page = new JsonObject();
    page.add("items", items);
    page.add("nextCursor", nullable(nextCursor));
    page.addProperty("hasMore", nextCursor != null);
    return page;
  }

  /** Deletes an asset, its stored child assets and their content. */
  private void deleteAssetTree(String id) {
    Set<String> deleting = new java.util.LinkedHashSet<>(List.of(id));
    for (boolean added = true; added; ) {
      added = false;
      for (JsonObject other : projectAssets()) {
        String parentId = str(other, "parentId");
        if (parentId != null && deleting.contains(parentId) && deleting.add(str(other, "id"))) added = true;
      }
    }
    for (String each : deleting) {
      storage.assets.remove(each);
      storage.content.remove(each);
      uploads.remove(each);
    }
  }

  /**
   * Removes an asset's content like the API: the record and report stay; stored content, extracted
   * text and the placeholder go. Content already removed keeps its reason, and an
   * asset.content-removed event is recorded for {@code actor} either way, with the {@code
   * batch-id} fact when a batch removed it.
   */
  private JsonObject removeContent(JsonObject asset, long now, JsonObject actor, String batchId, String reason) {
    storage.content.remove(str(asset, "id"));
    // Like the API, a {@code content-removed} history entry: purged ({@code policy}) or on request.
    JsonObject removed = historyEntry("content-removed", now, actor);
    removed.addProperty("reason", reason);
    addHistory(asset, removed);
    asset.add("context", JsonNull.INSTANCE);
    JsonObject content = asset.getAsJsonObject("content");
    if (!"removed".equals(str(content, "status"))) {
      content.addProperty("status", "removed");
      content.addProperty("removalReason", "requested");
      content.addProperty("updatedAt", now);
      content.add("extractedText", JsonNull.INSTANCE);
      content.add("metadata", JsonNull.INSTANCE);
      withoutRendering(content);
      asset.addProperty("updatedAt", now);
    } else {
      withoutRendering(content);
    }
    lifecycle("asset.content-removed", asset, actor, batchId);
    return asset;
  }

  private static final Set<String> DECISIONS = Set.of("allowed", "limited", "age-restricted", "blocked", "purged");
  /** The decisions a post can be given: every one but a purge. */
  private static final Set<String> POST_DECISIONS = Set.of("allowed", "limited", "age-restricted", "blocked");
  private static final List<String> DECISION_REASONS = List.of("fake", "off-topic", "duplicate", "misleading", "legal", "other");
  private static final int MAX_DECISION_NOTE_LENGTH = 1499;
  private static final int MAX_REPORTER_ID_LENGTH = 256;

  /**
   * POST /assets/:id/decisions, like the API: the body is validated, an asset still uploading or
   * processing is refused, a pending asset can only be blocked or purged, and purged content can
   * only be blocked. The same status settles a review the asset is waiting for, leaving the
   * decision as it is, and is refused when none is waiting. Otherwise the status changes, any
   * waiting review is settled, a {@code decided} history entry is added, purging removes the
   * content (with its {@code asset.content-removed} event) and an {@code asset.<status>} event
   * records the reviewer's decision. Settling a waiting review also sends {@code
   * asset.review-completed}. Categories are kept for restricting decisions, each once.
   */
  private JsonObject decide(JsonObject asset, JsonObject body, long now) throws Failure {
    Review sent = reviewOf(body, DECISIONS);
    String decision = sent.decision(), note = sent.note(), reason = sent.reason();
    JsonArray categories = sent.categories();
    if ("uploading".equals(str(asset.getAsJsonObject("upload"), "status"))
        || "processing".equals(str(asset.getAsJsonObject("classification"), "status")))
      throw new Failure(ErrorCodes.ASSET_PROCESSING);
    JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
    String status = str(moderation, "decision");
    if (!decision.equals("purged") && !decision.equals("blocked") && status == null) throw new Failure(ErrorCodes.ASSET_DECISION_NOT_ALLOWED);
    if (decision.equals(status)) {
      // Like the API: agreeing with the decision a queued review waits on settles the review,
      // leaving the decision as it is.
      JsonObject waiting = pendingReviewOf(asset);
      if (waiting == null) throw new Failure(ErrorCodes.ASSET_DECISION_UNCHANGED);
      moderation.add("pendingReview", JsonNull.INSTANCE);
      settleReview(asset);
      addHistory(asset, decidedEntry(now, decision, status, false, note, categories, reason, str(waiting, "id")));
      reviewCompleted(asset, str(waiting, "id"), decision, false, categories, reason, note);
      return asset;
    }
    if (!decision.equals("purged") && !decision.equals("blocked") && "purged".equals(status)) throw new Failure(ErrorCodes.ASSET_CONTENT_PURGED);
    JsonObject waiting = pendingReviewOf(asset);
    moderation.addProperty("decision", decision);
    // Like the API: an app's own decision settles a review the asset is waiting for.
    moderation.add("pendingReview", JsonNull.INSTANCE);
    settleReview(asset);
    String reviewId = waiting == null ? null : str(waiting, "id");
    JsonObject entry = decidedEntry(now, decision, status, true, note, categories, reason, reviewId);
    addHistory(asset, entry);
    applyReview(moderation, entry);
    asset.addProperty("updatedAt", now);
    if (decision.equals("purged")) removeContent(asset, now, API_KEY_ACTOR, null, "policy");
    String name = str(asset, "name"), type = str(asset, "type");
    List<EventFact> facts = new ArrayList<>(java.util.Arrays.asList(
        EventFact.of("asset-type", type, null),
        EventFact.of("asset-name", name, "https://calmlens.com/go/asset/" + str(asset, "id")),
        EventFact.of("reviewer-name", MockCalmLensServerClient.MOCK_API_KEY_REVIEWER_NAME, null)));
    if (!categories.isEmpty()) facts.add(EventFact.of("reviewer-categories", categoryList(categories), null));
    if (reason != null) facts.add(EventFact.of("reason", reason, null));
    facts.add(EventFact.of("note", note, null));
    recordDecisionEvent(decision, API_KEY_ACTOR, asset, facts);
    if (reviewId != null) reviewCompleted(asset, reviewId, decision, true, categories, reason, note);
    return asset;
  }

  /** A reviewer's decision, as the API reads it: allowing keeps no categories or reason. */
  private record Review(String decision, String note, JsonArray categories, String reason) {}

  private static Review reviewOf(JsonObject body, Set<String> decisions) throws Failure {
    String decision = str(body, "decision");
    if (decision == null || !decisions.contains(decision)) throw Failure.validation("validation/invalid-value", "decision", body.get("decision"));
    JsonElement rawNote = body.get("note");
    if (rawNote == null || !rawNote.isJsonPrimitive() || !rawNote.getAsJsonPrimitive().isString()) throw Failure.validation("validation/invalid-type", "note", rawNote);
    String note = rawNote.getAsString().strip();
    if (note.isEmpty()) throw Failure.validation("validation/too-small", "note", rawNote);
    if (note.length() > MAX_DECISION_NOTE_LENGTH) throw Failure.validation("validation/too-big", "note", rawNote);
    if (decision.equals("purged") && !bool(body, "confirmPurge")) throw Failure.validation("validation/invalid-value", "confirmPurge", body.get("confirmPurge"));
    JsonArray categories = decisionCategories(body.get("categories"), decision);
    JsonElement reason = body.get("reason");
    if (reason != null) checkEnum(reason, "reason", DECISION_REASONS);
    return new Review(decision, note, categories, reason == null || decision.equals("allowed") ? null : reason.getAsString());
  }

  /**
   * A decision's {@code categories}, like the API: each a category, at most one of each, and none
   * kept for {@code allowed}.
   */
  private static JsonArray decisionCategories(JsonElement raw, String decision) throws Failure {
    JsonArray categories = new JsonArray();
    if (raw == null) return categories;
    if (!(raw instanceof JsonArray list)) throw Failure.validation("validation/invalid-type", "categories", raw);
    Set<String> seen = new HashSet<>();
    for (int i = 0; i < list.size(); i++) {
      JsonElement item = list.get(i);
      String category = item.isJsonPrimitive() && item.getAsJsonPrimitive().isString() ? item.getAsString() : null;
      if (category == null || !MockClassification.CATEGORIES.contains(category)) throw Failure.validation("validation/invalid-value", "categories." + i, item);
      if (!seen.add(category)) throw Failure.validation("validation/invalid-value", "categories", list);
    }
    if (!decision.equals("allowed")) list.forEach(categories::add);
    return categories;
  }

  private static List<String> categoryList(JsonArray categories) {
    List<String> names = new ArrayList<>();
    categories.forEach(category -> names.add(category.getAsString()));
    return names;
  }

  /** A reviewer's {@code decided} history entry by the mock's API key. */
  private static JsonObject decidedEntry(long now, String decision, String previous, boolean applied, String note, JsonArray categories, String reason, String reviewId) {
    JsonObject entry = historyEntry("decided", now, API_KEY_ACTOR);
    entry.addProperty("decision", decision);
    entry.add("previousDecision", nullable(previous));
    entry.addProperty("applied", applied);
    entry.add("note", nullable(note));
    entry.add("categories", categories.deepCopy());
    if (reason != null) entry.addProperty("reason", reason);
    entry.add("reviewId", nullable(reviewId));
    entry.add("appealId", JsonNull.INSTANCE);
    return entry;
  }

  /**
   * Like the API (toPublicModeration in Asset.ts): a reviewer's decision that applied is the one in
   * force, so {@code review} copies its {@code decided} entry and {@code flaggedCategories} becomes
   * its categories; {@code automated} keeps the automated decision.
   */
  static void applyReview(JsonObject moderation, JsonObject decided) {
    JsonObject review = new JsonObject();
    for (String field : List.of("decision", "categories", "note", "at", "actor", "reviewId", "appealId"))
      review.add(field, decided.get(field).deepCopy());
    if (decided.has("reason")) review.add("reason", decided.get("reason"));
    moderation.addProperty("decidedBy", "reviewer");
    moderation.add("review", review);
    moderation.add("flaggedCategories", decided.get("categories").deepCopy());
  }

  /** {@code asset.review-completed} for a queued review the API key's decision settled (ReviewCompletedEvent.ts). */
  private void reviewCompleted(JsonObject asset, String reviewId, String decision, boolean applied, JsonArray categories, String reason, String note) {
    reviewCompleted(asset, reviewId, decision, applied, categories, reason, note, API_KEY_ACTOR);
  }

  /**
   * {@code asset.review-completed} for a queued review settled by {@code actor}: the API key, or a
   * reviewer in the queue, whose name the mock doesn't know.
   */
  void reviewCompleted(JsonObject asset, String reviewId, String decision, boolean applied, JsonArray categories, String reason, String note, JsonObject actor) {
    Object reviewer = actor == API_KEY_ACTOR ? MockCalmLensServerClient.MOCK_API_KEY_REVIEWER_NAME : null;
    List<EventFact> facts = new ArrayList<>(java.util.Arrays.asList(assetNameFact(asset), EventFact.of("asset-type", str(asset, "type"), null),
        EventFact.of("review-id", reviewId, null), EventFact.of("decision", decision, null),
        EventFact.of("applied-to-asset", applied, null), EventFact.of("reviewer-name", reviewer, null)));
    if (!categories.isEmpty()) facts.add(EventFact.of("reviewer-categories", categoryList(categories), null));
    if (reason != null) facts.add(EventFact.of("reason", reason, null));
    facts.add(EventFact.of("note", note, null));
    recordEvent("asset.review-completed", "low", actor, asset, facts);
  }

  /** The review the queue holds for each asset waiting for one, by asset ID. */
  private final Map<String, JsonObject> pendingReviews = new HashMap<>();
  /**
   * The review of each asset reported before its decision, by asset ID: no queue item and no
   * {@code pendingReview} until the decision lands ({@link #decided}).
   */
  private final Map<String, JsonObject> earlyReports = new HashMap<>();

  /**
   * The review the queue holds for an asset, or null when none is waiting. A review a decision left
   * waiting ({@code pendingReview}) gets its ID the first time it is read, with no note and its
   * {@code requestedAt} as when it was created.
   */
  private JsonObject pendingReviewOf(JsonObject asset) {
    JsonElement pending = asset.getAsJsonObject("classification").getAsJsonObject("moderation").get("pendingReview");
    String id = str(asset, "id");
    if (!(pending instanceof JsonObject waiting)) {
      pendingReviews.remove(id);
      return null;
    }
    return pendingReviews.computeIfAbsent(id, assetId -> review(assetId, str(waiting, "reason"), null, waiting.get("requestedAt").getAsLong()));
  }

  /** The ID of the review the queue holds for an asset, or null when none is waiting. */
  String waitingReviewId(JsonObject asset) {
    JsonObject waiting = pendingReviewOf(asset);
    return waiting == null ? null : str(waiting, "id");
  }

  /** Forgets the review a decision settled, including a report still waiting for the automated decision. */
  void settleReview(JsonObject asset) {
    pendingReviews.remove(str(asset, "id"));
    earlyReports.remove(str(asset, "id"));
  }

  private JsonObject review(String assetId, String reason, String note, long createdAt) {
    JsonObject review = new JsonObject();
    review.addProperty("id", createId("rev"));
    review.addProperty("assetId", assetId);
    review.addProperty("reason", reason);
    review.addProperty("status", "pending");
    review.add("note", nullable(note));
    review.addProperty("createdAt", createdAt);
    return review;
  }

  /**
   * POST /assets/:id/review-requests, like the API (publicPostAssetReviewRequest.ts): the note is
   * validated, a held asset is {@code asset/held}, and a child asset and a purged one or one whose
   * content is gone are {@code asset/not-reviewable} with that {@code reason}. Every report adds a
   * {@code reported} history entry and sends {@code asset.reported}. A review already waiting is
   * returned with 200, the report joining it; otherwise a {@code reported} review is created with
   * 201. A decided asset's review joins the queue at once: its {@code pendingReview} is set, with a
   * {@code review-requested} entry and {@code asset.review-requested} by the API key. An asset still
   * uploading or processing, or whose processing failed, keeps the report, with no queue item and
   * {@code pendingReview} null, until a decision lands ({@link #decided}). The response's {@code note} is this report's.
   */
  private JsonObject requestReview(JsonObject asset, JsonObject body, long now) throws Failure {
    JsonElement rawNote = body.get("note");
    String note = null;
    if (rawNote != null) {
      if (!rawNote.isJsonPrimitive() || !rawNote.getAsJsonPrimitive().isString()) throw Failure.validation("validation/invalid-type", "note", rawNote);
      note = rawNote.getAsString().strip();
      if (note.isEmpty()) throw Failure.validation("validation/too-small", "note", rawNote);
      if (note.length() > MAX_DECISION_NOTE_LENGTH) throw Failure.validation("validation/too-big", "note", rawNote);
    }
    JsonElement rawReporter = body.get("reporterId");
    String reporterId = null;
    if (rawReporter != null) {
      if (!rawReporter.isJsonPrimitive() || !rawReporter.getAsJsonPrimitive().isString()) throw Failure.validation("validation/invalid-type", "reporterId", rawReporter);
      reporterId = rawReporter.getAsString().strip();
      if (reporterId.isEmpty()) throw Failure.validation("validation/too-small", "reporterId", rawReporter);
      if (reporterId.length() > MAX_REPORTER_ID_LENGTH) throw Failure.validation("validation/too-big", "reporterId", rawReporter);
    }
    if (held(asset)) throw Failure.of(ErrorCodes.ASSET_HELD, Map.of("hold", "safety"));
    JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
    String decision = str(moderation, "decision");
    boolean undecided = "uploading".equals(str(asset.getAsJsonObject("upload"), "status"))
        || !"completed".equals(str(asset.getAsJsonObject("classification"), "status")) || decision == null;
    String refusal = str(asset, "parentId") != null ? "child-asset"
        : !undecided && "purged".equals(decision) || "removed".equals(str(asset.getAsJsonObject("content"), "status")) ? "content-unavailable" : null;
    if (refusal != null) throw Failure.of(ErrorCodes.ASSET_NOT_REVIEWABLE, Map.of("reason", refusal));
    JsonObject waiting = undecided ? earlyReports.get(str(asset, "id")) : pendingReviewOf(asset);
    if (waiting != null) {
      reported(asset, str(waiting, "id"), note, reporterId, now);
      JsonObject answer = waiting.deepCopy();
      answer.add("note", nullable(note));
      return answer;
    }
    JsonObject review = review(str(asset, "id"), "reported", note, now);
    created = true;
    if (undecided) {
      earlyReports.put(str(asset, "id"), review);
      reported(asset, str(review, "id"), note, reporterId, now);
      return review.deepCopy();
    }
    pendingReviews.put(str(asset, "id"), review);
    JsonObject pendingReview = new JsonObject();
    pendingReview.addProperty("requestedAt", now);
    pendingReview.addProperty("reason", "reported");
    pendingReview.add("uncertainCategories", new JsonArray());
    moderation.add("pendingReview", pendingReview);
    List<EventFact> facts = reviewRequestedFacts(asset, str(review, "id"), decision, List.of());
    // The report, then the queue entry it caused, at the same time.
    reported(asset, str(review, "id"), note, reporterId, now);
    JsonObject requested = historyEntry("review-requested", now, API_KEY_ACTOR);
    requested.addProperty("reviewId", str(review, "id"));
    requested.addProperty("reason", "reported");
    requested.add("uncertainCategories", new JsonArray());
    addHistory(asset, requested);
    recordEvent("asset.review-requested", "low", API_KEY_ACTOR, asset, facts);
    return review.deepCopy();
  }

  /** A report: its {@code reported} history entry and {@code asset.reported} event. */
  private void reported(JsonObject asset, String reviewId, String note, String reporterId, long now) {
    JsonObject entry = historyEntry("reported", now, API_KEY_ACTOR);
    entry.addProperty("reviewId", reviewId);
    entry.add("note", nullable(note));
    entry.add("reporterId", nullable(reporterId));
    addHistory(asset, entry);
    recordEvent("asset.reported", "low", API_KEY_ACTOR, asset, List.of(assetNameFact(asset), EventFact.of("asset-type", str(asset, "type"), null),
        EventFact.of("review-id", reviewId, null), EventFact.of("note", note, null), EventFact.of("reporter-id", reporterId, null)));
  }

  /**
   * A key-signed grant the mock CDN accepted. Its scope is the payload's: empty for every resource
   * but the original, {@code o} for the original too, {@code t:} and a hash for a transform-bound
   * grant, or {@code @} and a lens for only that lens's images.
   */
  record MockGrant(String assetId, String externalId, String scope, long expiresAt) {
    /**
     * Whether it serves {@code resource} with {@code selector}, as the CDN decides
     * (isGrantScopeCovering): {@code o} serves everything, an empty scope everything but the
     * original, a transform grant only that resource with matching normalized transform options, and
     * a lens's scope only that lens's {@code rendered} and {@code preview} images, with no overlays
     * of the URL's own; info stays readable.
     */
    boolean covers(String resource, String selectorString, ClientAccess.TransformSelector selector) {
      if (scope.equals("o")) return true;
      if (scope.isEmpty()) return !resource.equals("original");
      if (resource.equals("info")) return true;
      if (scope.startsWith("t:")) {
        return !resource.equals("original")
            && !CdnUrls.signedTransformSelector(selectorString).isEmpty()
            && CdnUrls.assetGrantTransformHash(resource, selectorString).equals(scope.substring(2));
      }
      return (resource.equals("rendered") || resource.equals("preview"))
          && scope.substring(1).equals(selector.lens())
          && (selector.options() == null || !selector.options().has("overlays"));
    }
  }

  private static final Pattern GRANT_PAYLOAD = Pattern.compile("k1\\.([0-9A-Za-z_-]+)\\.([0-9a-z]+)\\.(|o|@[a-z0-9-]{1,50}|t:[0-9A-Za-z_-]{16})\\.(.+)", Pattern.DOTALL);

  /**
   * Reads a grant {@code cdn.signAssetUrl} signed with the mock client's key for this project, as
   * the CDN does: null for a segment the key didn't sign. Its asset is {@code ext:} and the
   * external ID as uploaded, or the asset ID.
   */
  MockGrant decodeGrant(String segment) {
    byte[] signed;
    try {
      signed = Base64.getUrlDecoder().decode(segment.substring("sig_".length()));
    } catch (IllegalArgumentException invalid) {
      return null;
    }
    if (signed.length <= 16) return null;
    String payload;
    try {
      payload = StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(signed, 0, signed.length - 16)).toString();
    } catch (java.nio.charset.CharacterCodingException invalid) {
      return null;
    }
    java.util.regex.Matcher match = GRANT_PAYLOAD.matcher(payload);
    if (!match.matches()) return null;
    long expiry;
    try {
      expiry = Long.parseLong(match.group(2), 36);
    } catch (NumberFormatException tooLong) {
      return null;
    }
    String asset = match.group(4);
    String scope = match.group(3);
    String expected = ClientAccess.Holder.get().signAssetGrant(clientApiKey, projectId, asset, scope, expiry);
    if (!java.security.MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), segment.getBytes(StandardCharsets.UTF_8))) return null;
    boolean external = asset.startsWith("ext:");
    if (external ? asset.length() == 4 : !asset.matches("[0-9A-Za-z_-]+")) return null;
    return new MockGrant(external ? null : asset, external ? asset.substring(4) : null, scope, expiry * 1000);
  }



  /** Like the API, {@code waitFor} is {@code decision} and {@code waitTimeout} 1 to 30 seconds. */
  private static void checkDecisionWait(JsonObject q) throws Failure {
    String waitFor = str(q, "waitFor");
    if (waitFor != null && !waitFor.equals("decision")) throw Failure.validation("validation/invalid-value", "waitFor", q.get("waitFor"));
    String waitTimeout = str(q, "waitTimeout");
    if (waitTimeout == null) return;
    // Like the API's query parsing: a whole number, else the text sent is the wrong type.
    JsonPrimitive wait = queryNumber(waitTimeout);
    if (wait == null || !isWhole(wait)) throw Failure.validation("validation/invalid-type", "waitTimeout", new JsonPrimitive(waitTimeout));
    if (wait.getAsDouble() < 1) throw Failure.validation("validation/too-small", "waitTimeout", wait);
    if (wait.getAsDouble() > 30) throw Failure.validation("validation/too-big", "waitTimeout", wait);
  }

  /**
   * How long the API would hold this response: a retrieve that waits for a decision ({@code
   * waitFor=decision}) of an asset still unsettled is held for its whole {@code waitTimeout} (30
   * seconds by default), as the mock decides nothing while it waits. Zero for any other response.
   */
  static java.time.Duration heldFor(MockCalmLensServerClient.Request request, Transport.Response response, byte[] body) {
    if (!request.method().equals("GET") || response.status() != 200 || !"decision".equals(request.query().get("waitFor"))
        || !request.path().matches(".*/assets/[^/]+")) return java.time.Duration.ZERO;
    try {
      String status = JsonParser.parseString(new String(body, StandardCharsets.UTF_8)).getAsJsonObject().getAsJsonObject("classification").get("status").getAsString();
      if (status.equals("completed") || status.equals("failed")) return java.time.Duration.ZERO;
    } catch (RuntimeException unreadable) {
      return java.time.Duration.ZERO;
    }
    String wait = request.query().get("waitTimeout");
    return java.time.Duration.ofSeconds(wait == null ? 30 : Long.parseLong(wait));
  }

  private JsonElement assetRoute(String method, String id, String suffix, JsonObject q, JsonObject body, byte[] raw, long now)
      throws Failure, IOException {
    if ((method.equals("GET") && suffix.isEmpty()) || (method.equals("POST") && suffix.equals("decisions"))) {
      if (!ASSET_ID_PATTERN.matcher(id).matches()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, "assetId", new JsonPrimitive(id));
    }
    // Like the API's schemas, which are checked before the asset is looked up.
    JsonObject cleanedPatchMetadata = null;
    JsonElement patchedAltText = null;
    if (method.equals("PATCH") && suffix.isEmpty()) {
      // PATCH_ASSET_BODY_SCHEMA is strict: a field the asset can't be updated with is refused.
      rejectUnknownKeys(body, "", ASSET_UPDATE_KEYS);
      if (body.has("metadata")) cleanedPatchMetadata = checkMetadata(body.get("metadata"));
      if (body.has("altText")) patchedAltText = checkAltText(body.get("altText"));
      if (body.has("name") && body.get("name").isJsonNull()) throw Failure.validation("validation/invalid-type", "name", JsonNull.INSTANCE);
    }
    boolean includeTrashed = false;
    if (method.equals("GET") && suffix.isEmpty()) {
      checkDecisionWait(q);
      String rawIncludeTrashed = str(q, "includeTrashed");
      if (rawIncludeTrashed != null && !rawIncludeTrashed.equals("true") && !rawIncludeTrashed.equals("false"))
        throw Failure.validation("validation/invalid-type", "includeTrashed", q.get("includeTrashed"));
      includeTrashed = "true".equals(rawIncludeTrashed);
    }
    boolean permanent = false;
    if (method.equals("DELETE") && suffix.isEmpty()) {
      String rawPermanent = str(q, "permanent");
      if (rawPermanent != null && !rawPermanent.equals("true") && !rawPermanent.equals("false"))
        throw Failure.validation("validation/invalid-type", "permanent", q.get("permanent"));
      permanent = "true".equals(rawPermanent);
    }
    // Only the trash's own operations see an asset in it: retrieving with includeTrashed,
    // restoring, and deleting for good with permanent. Deleting without it finds no trashed asset.
    boolean trashOperation = includeTrashed || permanent || method.equals("POST") && suffix.equals("restore");
    JsonObject asset = asset(id, trashOperation);
    // A child asset is deleted only with its parent.
    if (method.equals("DELETE") && suffix.isEmpty() && str(asset, "parentId") != null) throw new Failure(ErrorCodes.ASSET_CHILD_NOT_DELETABLE);
    // includeTrashed, restoring and deleting for good (which bypasses the trash) need assets:trash
    // whether or not the asset is in the trash.
    if (trashOperation) requireGrant("assets:trash", str(asset, "folderId"));
    switch (method + " " + suffix) {
      case "GET ": return asset;
      case "GET children": return page(projectAssets().stream().filter(child -> id.equals(str(child, "parentId"))).collect(Collectors.toList()), q, Json.write(new JsonPrimitive(id)), null);
      case "GET similar": return findSimilar(q);
      case "GET timeline": return timeline(asset, q);
      case "DELETE ": {
        // Like the API: { asset }, the asset in the trash or null once it is deleted for good.
        JsonObject deleted = new JsonObject();
        JsonObject trashed = deleteOrTrash(asset, null, permanent);
        deleted.add("asset", trashed == null ? JsonNull.INSTANCE : trashed);
        return deleted;
      }
      case "DELETE content": return removeContent(asset, now, API_KEY_ACTOR, null, "requested");
      case "POST classify-features": {
        JsonObject result = asset.getAsJsonObject("classification");
        JsonObject features = body.getAsJsonObject("features");
        if (!"image".equals(str(asset,"type")) || !"completed".equals(str(result,"status")) || features == null || features.size() == 0)
          throw new Failure(ErrorCodes.VALIDATION_INVALID_REQUEST);
        if (!"stored".equals(str(asset.getAsJsonObject("content"),"status"))) throw new Failure(ErrorCodes.ASSET_CONTENT_UNAVAILABLE);
        for (String key : List.of("personDetection","faceDetection")) {
          // The face rule is for uploads and uploaders only.
          if (features.has(key) && features.getAsJsonObject(key).has("require")) throw Failure.unknownField("features." + key, "require");
          if (!features.has(key) || !features.getAsJsonObject(key).get("enabled").getAsBoolean()) continue;
          if (result.has(key) && result.get(key).isJsonObject() && "evaluated".equals(str(result.getAsJsonObject(key),"status"))) continue;
          JsonObject detected = new JsonObject();
          detected.addProperty("status","evaluated");
          detected.add(key.equals("personDetection") ? "people" : "faces", new JsonArray());
          result.add(key, detected);
        }
        return asset;
      }
      case "POST retry":
        if (!"failed".equals(str(asset.getAsJsonObject("classification"), "status"))
            || !path(asset, "classification.moderation.decision").isJsonNull())
          throw new Failure(ErrorCodes.ASSET_NOT_RETRYABLE);
        if ("removed".equals(str(asset.getAsJsonObject("content"), "status"))) throw new Failure(ErrorCodes.ASSET_CONTENT_UNAVAILABLE);
        // Like the API: back to processing, to be moderated again, with an asset.retried event.
        applyOutcome(asset, MockCalmLensServerClient.Outcome.PENDING, "policy", now, null);
        lifecycle("asset.retried", asset, API_KEY_ACTOR, null);
        moderateStored(asset, MockCalmLensServerClient.Trigger.RETRY, null);
        return asset;
      case "POST decisions": {
        JsonObject decided = decide(asset, body, now);
        settleVersion(decided);
        return decided;
      }
      case "POST restore":
        if (!isTrashed(asset)) throw new Failure(ErrorCodes.ASSET_NOT_TRASHED);
        // Like the API: an asset whose externalId a live asset took while it was in the trash stays there until that
        // externalId is free again.
        JsonObject taker = externalIdHolder(str(asset, "externalId"), str(asset, "id"));
        if (taker != null) throw Failure.of(ErrorCodes.ASSET_EXTERNAL_ID_TAKEN, Map.of("assetId", str(taker, "id")));
        return restoreTrashed(asset, null);
      case "POST rollback": return rollbackVersion(asset, now);
      case "POST complete": return completeBundle(asset, now);
      case "GET versions": return listVersions(asset, q);
      case "POST review-requests": return requestReview(asset, body, now);
      case "POST move": {
        // Like the API, a child asset stays in its parent's folder, moving only with it.
        if (str(asset, "parentId") != null) throw new Failure(ErrorCodes.ASSET_CHILD_NOT_MOVABLE);
        String folderId = str(body, "folderId");
        boolean byPath = body.has("folder") && !body.get("folder").isJsonNull();
        if (byPath ? folderId != null : !body.has("folderId"))
          throw new Failure(ErrorCodes.VALIDATION_INVALID_REQUEST, 400, "Send either folderId or folder", Map.of("field", "folderId"));
        if (byPath) {
          checkUploadFolder(body);
          folderId = findFolderPath(body.getAsJsonObject("folder"), now);
        } else if (folderId != null) folder(folderId);
        moveWithChildren(asset, folderId, now);
        return asset;
      }
      case "GET parts": return listParts(asset);
      case "POST parts": uploadPart(asset, q, raw, now); return asset;
      case "PATCH ":
        // Like the API: only the given fields change, null clears one, and an externalId stays unique.
        if (body.get("externalId") instanceof JsonPrimitive externalId) {
          JsonObject holder = externalIdHolder(externalId.getAsString(), str(asset, "id"));
          if (holder != null) throw duplicateExternalId(holder);
        }
        for (var entry : body.entrySet()) {
          if (entry.getKey().equals("metadata")) asset.add("metadata", cleanedPatchMetadata);
          else if (entry.getKey().equals("altText")) asset.add("altText", patchedAltText);
          else asset.add(entry.getKey(), entry.getValue().deepCopy());
        }
        asset.addProperty("updatedAt", now);
        return asset;
      default: throw unsupported(method, "/assets/" + id + "/" + suffix);
    }
  }

  /**
   * Like the API offline: the mode and page size are checked as its schema does, and with no search
   * index there is nothing to compare, so no assets are found.
   */
  private static JsonObject findSimilar(JsonObject q) throws Failure {
    String mode = Objects.requireNonNullElse(str(q, "mode"), "similar");
    if (!mode.equals("similar") && !mode.equals("duplicates")) throw Failure.validation("validation/invalid-value", "mode", q.get("mode"));
    coercedWhole(q.get("pageSize"), "pageSize", 1, 20);
    JsonObject result = new JsonObject();
    result.addProperty("mode", mode);
    result.add("items", new JsonArray());
    result.addProperty("status", "unavailable");
    return result;
  }

  // ------------------------------------------------------------------ Lists and search

  /**
   * An RSQL filter as the API reads it: comparisons on the fields in {@link MockAssetFilters#FIELDS},
   * each with its own operators, joined by {@code ;} (and), which binds
   * tighter than {@code ,} (or), and grouped with {@code ( … )}. Anything else is
   * {@code filter/invalid}.
   */
  static Predicate<JsonObject> rsql(String expression) throws Failure {
    List<List<Predicate<JsonObject>>> alternatives = new ArrayList<>();
    for (String alternative : split(expression, ',')) {
      List<Predicate<JsonObject>> tests = new ArrayList<>();
      for (String term : split(alternative, ';')) {
        String text = term.strip();
        if (text.isEmpty()) throw invalidFilter();
        String group = unwrap(text);
        tests.add(group != null ? rsql(group) : comparison(text));
      }
      alternatives.add(tests);
    }
    return asset -> alternatives.stream().anyMatch(group -> group.stream().allMatch(test -> test.test(asset)));
  }

  private static Failure invalidFilter() { return new Failure(ErrorCodes.FILTER_INVALID, "Invalid filter"); }

  /** Splits on {@code separator} outside quotes and parentheses (groups and {@code =in=(...)} lists). */
  private static List<String> split(String text, char separator) throws Failure {
    List<String> parts = new ArrayList<>();
    StringBuilder current = new StringBuilder();
    int depth = 0;
    char quote = 0;
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      if (quote != 0) {
        if (c == '\\' && i + 1 < text.length()) { current.append(c).append(text.charAt(++i)); continue; }
        if (c == quote) quote = 0;
      }
      else if (c == '"' || c == '\'') quote = c;
      else if (c == '(') depth++;
      else if (c == ')' && --depth < 0) throw invalidFilter();
      else if (depth == 0 && c == separator) { parts.add(current.toString()); current.setLength(0); continue; }
      current.append(c);
    }
    if (quote != 0 || depth != 0) throw invalidFilter();
    parts.add(current.toString());
    return parts;
  }

  /** The expression inside {@code ( … )} when the parentheses enclose all of {@code text}, else null. */
  private static String unwrap(String text) {
    if (!text.startsWith("(") || !text.endsWith(")")) return null;
    int depth = 0;
    char quote = 0;
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      if (quote != 0) { if (c == '\\') i++; else if (c == quote) quote = 0; }
      else if (c == '"' || c == '\'') quote = c;
      else if (c == '(') depth++;
      else if (c == ')' && --depth == 0) return i == text.length() - 1 ? text.substring(1, i) : null;
    }
    return null;
  }

  // An operator is == or != or a comparison, or =name= (FIQL): only the field's own operators pass.
  private static final Pattern COMPARISON = Pattern.compile("\\s*([^\\s=!~<>(),;\"']+)\\s*(==|!=|>=|<=|>|<|=[a-z]*=)(.*)", Pattern.DOTALL);
  private static final Pattern VALUE = Pattern.compile("\\s*(\"(?:[^\"\\\\]|\\\\.)*\"|'(?:[^'\\\\]|\\\\.)*'|[^\\s\"'(),;=!~<>]+)\\s*");
  private static final Pattern NUMBER = Pattern.compile("[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?");

  /** One value: quoted (backslash escapes the next character) or unquoted, or null when invalid. */
  private static String value(String raw) {
    Matcher found = VALUE.matcher(raw);
    if (!found.matches()) return null;
    String text = found.group(1);
    if (text.charAt(0) != '"' && text.charAt(0) != '\'') return text;
    return text.substring(1, text.length() - 1).replaceAll("\\\\(.)", "$1");
  }

  /** Compares text by code point, like the database. */
  private static int compareText(String a, String b) {
    int[] left = a.codePoints().toArray(), right = b.codePoints().toArray();
    for (int i = 0; i < Math.min(left.length, right.length); i++)
      if (left[i] != right[i]) return Integer.compare(left[i], right[i]);
    return Integer.compare(left.length, right.length);
  }

  private static Predicate<JsonObject> comparison(String text) throws Failure {
    Matcher found = COMPARISON.matcher(text);
    if (!found.matches()) throw invalidFilter();
    String name = found.group(1), operator = found.group(2), raw = found.group(3).strip();
    MockAssetFilters.Field field = MockAssetFilters.FIELDS.get(name);
    if (field == null || !field.operators().contains(operator)) throw invalidFilter();
    boolean isList = operator.equals("=in=") || operator.equals("=out=");
    List<String> texts = new ArrayList<>();
    if (isList) {
      if (!raw.startsWith("(") || !raw.endsWith(")")) throw invalidFilter();
      for (String part : split(raw.substring(1, raw.length() - 1), ',')) texts.add(value(part));
    } else texts.add(value(raw));
    if (texts.contains(null)) throw invalidFilter();
    boolean number = field.kind().equals("number"), list = field.kind().equals("list");
    // Values as the API reads them: null for a nullable field's "null", a number for a number field.
    List<Object> values = new ArrayList<>();
    for (String value : texts) {
      if (field.nullable() && value.equals("null")) values.add(null);
      else if (!number) values.add(value);
      else if (NUMBER.matcher(value).matches()) values.add(Double.parseDouble(value));
      else throw invalidFilter();
    }
    Object first = values.get(0);
    // `*` in an == or != text value matches any run of characters, ignoring case.
    Pattern glob = !isList && (operator.equals("==") || operator.equals("!=")) && first instanceof String pattern && pattern.contains("*")
        ? Pattern.compile(java.util.Arrays.stream(pattern.split("\\*", -1)).map(part -> part.isEmpty() ? "" : Pattern.quote(part)).collect(Collectors.joining(".*")),
            Pattern.DOTALL | Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE)
        : null;
    return asset -> {
      JsonElement actual = path(asset, name);
      if (list) {
        // A list holds any of the values (=in=) or none of them (=out=); a missing list holds none.
        Set<String> held = new HashSet<>();
        if (actual != null && actual.isJsonArray())
          actual.getAsJsonArray().forEach(item -> { if (item.isJsonPrimitive()) held.add(item.getAsString()); });
        return values.stream().anyMatch(held::contains) == operator.equals("=in=");
      }
      if (actual == null || actual.isJsonNull()) {
        // Like SQL, a comparison never matches a missing value; only == null finds one.
        return operator.equals("==") && glob == null && first == null;
      }
      List<Object> present = new ArrayList<>();
      if (!actual.isJsonPrimitive()) return false;
      else if (number && actual.getAsJsonPrimitive().isNumber()) present.add(actual.getAsDouble());
      else present.add(actual.getAsString());
      Predicate<Object> equal = expected -> expected != null && present.stream().anyMatch(expected::equals);
      switch (operator) {
        case "==": return glob != null ? present.stream().anyMatch(v -> glob.matcher(String.valueOf(v)).matches()) : first != null && equal.test(first);
        case "!=": return glob != null ? present.stream().noneMatch(v -> glob.matcher(String.valueOf(v)).matches()) : first == null || !equal.test(first);
        case "=in=": return values.stream().anyMatch(equal);
        case "=out=": return !values.contains(null) && values.stream().noneMatch(equal);
        default:
          if (first == null) return false;
          Object left = present.get(0);
          int order;
          if (left instanceof Double l && first instanceof Double r) order = Double.compare(l, r);
          else if (left instanceof String l && first instanceof String r) order = compareText(l, r);
          else return false;
          return switch (operator) { case ">" -> order > 0; case ">=" -> order >= 0; case "<" -> order < 0; default -> order <= 0; };
      }
    };
  }

  private static int compare(JsonElement a, JsonElement b) {
    boolean aNull = a == null || a.isJsonNull(), bNull = b == null || b.isJsonNull();
    if (aNull || bNull) return aNull && bNull ? 0 : aNull ? -1 : 1;
    if (a.isJsonPrimitive() && b.isJsonPrimitive() && a.getAsJsonPrimitive().isNumber() && b.getAsJsonPrimitive().isNumber())
      return Double.compare(a.getAsDouble(), b.getAsDouble());
    return a.getAsString().compareTo(b.getAsString());
  }

  /**
   * A list's {@code sort} as the API parses it ({@code sortQueryField}): comma-separated fields from
   * {@code fields}, descending when prefixed with {@code -}, none repeated and at most {@code max},
   * as {@code {field, direction}} clauses; null when the query has none. Anything else is refused
   * with {@code validation/invalid-value} at {@code sort}.
   */
  private static JsonArray sort(JsonObject q, List<String> fields, int max) throws Failure {
    String value = str(q, "sort");
    if (value == null) return null;
    if (value.length() > 200) throw Failure.validation("validation/too-big", "sort", q.get("sort"));
    JsonArray clauses = new JsonArray();
    Set<String> seen = new HashSet<>();
    for (String raw : value.split(",", -1)) {
      String part = raw.strip();
      String field = part.startsWith("-") ? part.substring(1) : part;
      if (!SORT_FIELD.matcher(part).matches() || !fields.contains(field))
        throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "sort", q.get("sort"));
      if (!seen.add(field)) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "sort", q.get("sort"), "duplicate", field);
      JsonObject clause = new JsonObject();
      clause.addProperty("field", field);
      clause.addProperty("direction", part.startsWith("-") ? "desc" : "asc");
      clauses.add(clause);
    }
    if (clauses.size() > max) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "sort", q.get("sort"), "too-many", null);
    return clauses;
  }

  /** A single {@code {field, direction}} clause. */
  private static JsonObject clause(String field, String direction) {
    JsonObject clause = new JsonObject();
    clause.addProperty("field", field);
    clause.addProperty("direction", direction);
    return clause;
  }

  /**
   * An asset's findings timeline, as the API lists it: refused while a safety hold is on. The mock
   * analyses no audio or video, so it keeps no segments: every timeline is empty, and no cursor
   * continues one.
   */
  private JsonObject timeline(JsonObject asset, JsonObject q) throws Failure {
    bounded(q, "pageSize", DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    if (held(asset)) throw Failure.of(ErrorCodes.ASSET_HELD, Map.of("hold", "safety"));
    if (q.has("cursor")) throw new Failure(ErrorCodes.CURSOR_INVALID, "The cursor is invalid or belongs to a different query.");
    JsonObject page = new JsonObject();
    page.add("items", new JsonArray());
    page.add("nextCursor", JsonNull.INSTANCE);
    page.addProperty("hasMore", false);
    return page;
  }

  /**
   * One keyset page like the API's (CursorPagination.ts): ordered by the query's {@code sort} of
   * {@code createdAt} and {@code id} ({@code defaultSort}, or newest first, without one), with an
   * {@code id} tie-breaker added, starting after the cursor's values. A cursor is tied to {@code
   * scope} (the filter, list or parent) and the sort, so it only continues the query it came from.
   */
  private JsonObject page(List<JsonObject> items, JsonObject q, String scope, JsonObject defaultSort) throws Failure {
    return page(items, q, scope, defaultSort, List.of("createdAt", "id"));
  }

  /** Like {@link #page(List, JsonObject, String, JsonObject)}, sorting by {@code sortFields}. */
  private JsonObject page(List<JsonObject> items, JsonObject q, String scope, JsonObject defaultSort, List<String> sortFields) throws Failure {
    long size = bounded(q, "pageSize", DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    JsonArray requested = sort(q, sortFields, 2);
    JsonArray ordering = requested != null ? requested : new JsonArray();
    if (ordering.isEmpty()) ordering.add(defaultSort != null ? defaultSort.deepCopy() : clause("createdAt", "desc"));
    boolean byId = false;
    for (JsonElement element : ordering) byId |= "id".equals(str(element.getAsJsonObject(), "field"));
    if (!byId) {
      JsonObject tieBreak = new JsonObject();
      tieBreak.addProperty("field", "id");
      tieBreak.addProperty("direction", str(ordering.get(0).getAsJsonObject(), "direction"));
      ordering.add(tieBreak);
    }
    Comparator<JsonObject> comparator = (a, b) -> 0;
    for (JsonElement element : ordering) {
      String field = str(element.getAsJsonObject(), "field");
      Comparator<JsonObject> next = (a, b) -> compare(a.get(field), b.get(field));
      comparator = comparator.thenComparing("desc".equals(str(element.getAsJsonObject(), "direction")) ? next.reversed() : next);
    }
    List<JsonObject> remaining = new ArrayList<>(items);
    remaining.sort(comparator);
    JsonArray signature = new JsonArray();
    signature.add(scope);
    signature.add(ordering);
    String cursor = str(q, "cursor");
    if (cursor != null && !cursor.isEmpty()) {
      JsonArray values;
      try {
        JsonObject parsed = JsonParser.parseString(new String(Base64.getDecoder().decode(cursor), StandardCharsets.UTF_8)).getAsJsonObject();
        values = parsed.getAsJsonArray("values");
        if (!Json.write(signature).equals(str(parsed, "scope")) || values == null || values.size() != ordering.size())
          throw new IllegalArgumentException("Invalid cursor");
        for (int i = 0; i < values.size(); i++) {
          boolean id = "id".equals(str(ordering.get(i).getAsJsonObject(), "field"));
          JsonElement value = values.get(i);
          if (!(value instanceof JsonPrimitive primitive) || (id ? !primitive.isString() : !primitive.isNumber())) throw new IllegalArgumentException("Invalid cursor");
        }
      } catch (RuntimeException invalid) {
        throw new Failure(ErrorCodes.CURSOR_INVALID, "The cursor is invalid or belongs to a different query.");
      }
      JsonArray boundary = values;
      remaining = remaining.stream().filter(item -> {
        for (int i = 0; i < ordering.size(); i++) {
          JsonObject rule = ordering.get(i).getAsJsonObject();
          int result = compare(item.get(str(rule, "field")), boundary.get(i));
          if (result != 0) return "desc".equals(str(rule, "direction")) ? result < 0 : result > 0;
        }
        return false;
      }).collect(Collectors.toList());
    }
    List<JsonObject> selected = remaining.subList(0, (int) Math.min(size, remaining.size()));
    boolean more = remaining.size() > size;
    JsonObject page = new JsonObject();
    JsonArray list = new JsonArray();
    selected.forEach(list::add);
    page.add("items", list);
    page.addProperty("hasMore", more);
    if (more) {
      JsonObject last = selected.get(selected.size() - 1);
      JsonArray values = new JsonArray();
      for (JsonElement order : ordering) values.add(last.get(str(order.getAsJsonObject(), "field")));
      JsonObject next = new JsonObject();
      next.addProperty("scope", Json.write(signature));
      next.add("values", values);
      page.addProperty("nextCursor", Base64.getEncoder().encodeToString(Json.write(next).getBytes(StandardCharsets.UTF_8)));
    } else page.add("nextCursor", JsonNull.INSTANCE);
    return page;
  }

  /**
   * Keyword search fields, in the order matches are reported. The API leaves autoTags and altText
   * out while the content is withheld, as the asset's own fields are then.
   */
  private static final List<String> SEARCH_FIELDS = List.of("name", "id", "externalId", "tags", "autoTags", "altText", "type",
      "content.format", "content.extension", "classification.moderation.decision", "content.extractedText");
  /** The fields a token matches only at the start of a word, like the API's (AssetSearch.ts). */
  private static final Set<String> WORD_SEARCH_FIELDS = Set.of("name", "tags", "autoTags", "altText");
  private static final List<String> SEARCH_DECISIONS = List.of("pending", "allowed", "limited", "age-restricted", "blocked", "purged");
  private static final int MAX_SEARCH_TOKENS = 8, MAX_SEARCH_PAGE_SIZE = 20, MAX_SEARCH_QUERY_LENGTH = 200;

  /**
   * Keyword search like the API: every whitespace-separated token (case-insensitive, at most 8
   * distinct) must match some field: name, tags, autoTags and altText at the start of a word, the
   * others anywhere. Results rank by the API's score, then newest first.
   */
  private JsonObject search(JsonObject q) throws Failure {
    // Like the API's query schema: a trimmed query of 1 to 200 characters, 1 to 20 results.
    if (str(q, "query") == null) throw Failure.validation("validation/invalid-type", "query", q.get("query"));
    String text = str(q, "query").strip();
    if (text.isEmpty()) throw Failure.validation("validation/too-small", "query", q.get("query"));
    if (text.length() > MAX_SEARCH_QUERY_LENGTH) throw Failure.validation("validation/too-big", "query", q.get("query"));
    // Search's pageSize is read with z.coerce.number().
    int limit = Objects.requireNonNullElse(coercedWhole(q.get("pageSize"), "pageSize", 1, MAX_SEARCH_PAGE_SIZE), 10L).intValue();
    String mode = Objects.requireNonNullElse(str(q, "mode"), "hybrid");
    if (!List.of("keyword", "semantic", "hybrid").contains(mode))
      throw Failure.validation("validation/invalid-value", "mode", q.get("mode"));
    String uploaderId = str(q, "uploaderId");
    Predicate<JsonObject> accepted = accepted(q);
    if (q.has("decision")) checkEnum(q.get("decision"), "decision", SEARCH_DECISIONS);
    String decision = str(q, "decision");
    JsonArray filterTag = new JsonArray();
    filterTag.add(text);
    filterTag.add(mode);
    filterTag.add(nullable(uploaderId));
    filterTag.add(nullable(decision));
    filterTag.add(nullable(str(q, "accept")));
    int offset = 0;
    String rawCursor = str(q, "cursor");
    if (q.has("cursor")) {
      if (rawCursor == null || rawCursor.isEmpty() || rawCursor.length() > 2048)
        throw new Failure(ErrorCodes.CURSOR_INVALID, "The cursor is invalid or belongs to a different query.");
      try {
        JsonElement decoded = JsonParser.parseString(new String(Base64.getUrlDecoder().decode(rawCursor), StandardCharsets.UTF_8));
        if (!(decoded instanceof JsonObject obj) || !(obj.get("o") instanceof JsonPrimitive pos && isWhole(pos))
            || !canonical(filterTag).equals(canonical(obj.get("f")))) {
          throw new Failure(ErrorCodes.CURSOR_INVALID, "The cursor is invalid or belongs to a different query.");
        }
        offset = pos.getAsInt();
        if (offset < 0) throw new Failure(ErrorCodes.CURSOR_INVALID, "The cursor is invalid or belongs to a different query.");
      } catch (Failure failure) {
        throw failure;
      } catch (RuntimeException invalid) {
        throw new Failure(ErrorCodes.CURSOR_INVALID, "The cursor is invalid or belongs to a different query.");
      }
    }
    String normalized = text.toLowerCase(Locale.ROOT);
    List<String> tokens = java.util.Arrays.stream(normalized.split("\\s+")).distinct().limit(MAX_SEARCH_TOKENS).toList();
    List<JsonObject> items = new ArrayList<>();
    for (JsonObject asset : projectAssets()) {
      if (uploaderId != null && !uploaderId.equals(str(asset, "uploaderId")) || !accepted.test(asset)) continue;
      if (decision != null) {
        JsonElement rawDecision = path(asset, "classification.moderation.decision");
        String assetDecision = rawDecision != null && rawDecision.isJsonPrimitive() ? rawDecision.getAsString() : "pending";
        if (!decision.equals(assetDecision)) continue;
      }
      Map<String, String> values = new LinkedHashMap<>();
      for (String field : SEARCH_FIELDS) {
        // Like the API, retained text (a text upload's words, or OCR, document, website or
        // transcript text) searches only while the content is held.
        JsonElement value = field.equals("content.extractedText") ? new JsonPrimitive(retainedText(asset)) : path(asset, field);
        // An undecided asset searches as pending, as the API indexes it.
        if (field.equals("classification.moderation.decision") && (value == null || value.isJsonNull())) value = new com.google.gson.JsonPrimitive("pending");
        List<String> texts = new ArrayList<>();
        if (value != null && value.isJsonArray()) value.getAsJsonArray().forEach(item -> { if (item.isJsonPrimitive()) texts.add(item.getAsString()); });
        else if (value != null && value.isJsonPrimitive()) texts.add(value.getAsString());
        values.put(field, String.join(" ", texts).toLowerCase(Locale.ROOT));
      }
      if (!tokens.stream().allMatch(token -> values.entrySet().stream().anyMatch(entry -> matchesField(entry.getKey(), entry.getValue(), token)))) continue;
      JsonArray matched = new JsonArray();
      values.forEach((field, value) -> { if (tokens.stream().anyMatch(token -> matchesField(field, value, token))) matched.add(field); });
      JsonObject item = new JsonObject();
      item.add("asset", asset);
      item.addProperty("score", searchScore(values, normalized));
      item.add("matchedFields", matched);
      items.add(item);
    }
    items.sort(Comparator.comparingInt((JsonObject item) -> item.get("score").getAsInt())
        .thenComparingLong(item -> item.getAsJsonObject("asset").get("createdAt").getAsLong()).reversed());
    int start = Math.min(offset, items.size());
    int end = Math.min(start + limit, items.size());
    boolean hasMore = end < items.size();
    String nextCursor = null;
    if (hasMore) {
      JsonObject cursorObj = new JsonObject();
      cursorObj.addProperty("o", end);
      cursorObj.add("f", filterTag);
      nextCursor = Base64.getUrlEncoder().withoutPadding().encodeToString(Json.write(cursorObj).getBytes(StandardCharsets.UTF_8));
    }
    JsonObject result = new JsonObject();
    result.addProperty("query", text);
    JsonArray list = new JsonArray();
    items.subList(start, end).forEach(list::add);
    result.add("items", list);
    // The mock has no semantic index, so every search mode is keyword matching.
    result.addProperty("semanticStatus", "disabled");
    result.add("nextCursor", nullable(nextCursor));
    result.addProperty("hasMore", hasMore);
    return result;
  }

  /** An asset's retained text: a stored text upload's words, else its inline extracted text; empty once its content is gone. */
  private String retainedText(JsonObject asset) {
    JsonObject content = asset.getAsJsonObject("content");
    byte[] bytes = "plaintext-document".equals(str(asset, "type")) && "stored".equals(str(content, "status")) ? storedBytes(asset) : null;
    if (bytes != null) return new String(bytes, StandardCharsets.UTF_8);
    JsonElement extracted = content.get("extractedText");
    return extracted != null && extracted.isJsonObject() && "string".equals(str(extracted.getAsJsonObject(), "type"))
        ? Objects.requireNonNullElse(str(extracted.getAsJsonObject(), "content"), "") : "";
  }

  /** The API's keyword score for the whole normalized query. */
  private static int searchScore(Map<String, String> values, String query) {
    String id = values.get("id"), externalId = values.get("externalId"), name = values.get("name");
    if (id.equals(query)) return 1000;
    if (externalId.equals(query)) return 950;
    if (name.equals(query)) return 900;
    if (id.startsWith(query)) return 800;
    if (externalId.startsWith(query)) return 750;
    if (name.startsWith(query)) return 700;
    if (startsWord(name, query)) return 600;
    if (startsWord(values.get("tags"), query)) return 500;
    if (startsWord(values.get("autoTags"), query)) return 450;
    return 100;
  }

  /** Whether {@code token} matches the field: at the start of a word of a word field, anywhere in others. */
  private static boolean matchesField(String field, String value, String token) {
    return WORD_SEARCH_FIELDS.contains(field) ? startsWord(value, token) : value.contains(token);
  }

  /** Whether {@code token} starts a word of {@code value}: at its start, or after a space, {@code -}, {@code _}, {@code .}, {@code /} or {@code "}. */
  private static boolean startsWord(String value, String token) {
    for (int index = value.indexOf(token); index >= 0; index = value.indexOf(token, index + 1))
      if (index == 0 || " -_./\"".indexOf(value.charAt(index - 1)) >= 0) return true;
    return false;
  }

  // ------------------------------------------------------------------ Folders, lenses and events

  private void unique(String name, String parentId, String exclude) throws Failure {
    for (JsonObject folder : projectFolders())
      if (!str(folder, "id").equals(exclude) && Objects.equals(str(folder, "name"), name) && Objects.equals(str(folder, "parentId"), parentId))
        throw new Failure(ErrorCodes.FOLDER_DUPLICATE_NAME, "A folder named \"" + name + "\" already exists in this location.");
  }

  /**
   * GET /projects/:id/folders, like the API: keyset pages ordered by {@code name} (by code point, the
   * default, ascending) or {@code createdAt}, with the folder ID breaking ties, and the ancestors
   * needed to show the listed and parent folders' paths.
   */
  private JsonObject listFolders(JsonObject q) throws Failure {
    long size = bounded(q, "pageSize", DEFAULT_PAGE_SIZE, MAX_FOLDER_PAGE_SIZE);
    String parentId = str(q, "parentId"), search = Objects.requireNonNullElse(str(q, "search"), "").toLowerCase(Locale.ROOT);
    // The folder list sorts by one field, name (the default) or createdAt.
    JsonArray requested = sort(q, List.of("name", "createdAt"), 1);
    JsonObject clause = requested != null && !requested.isEmpty() ? requested.get(0).getAsJsonObject() : clause("name", "asc");
    String field = str(clause, "field");
    boolean descending = "desc".equals(str(clause, "direction"));
    List<JsonObject> all = projectFolders();
    // Like the database: names compare by code point, so case matters, then IDs break ties.
    Comparator<JsonObject> order = field.equals("createdAt")
        ? Comparator.<JsonObject, JsonElement>comparing(f -> f.get("createdAt"), MockApi::compare)
        : Comparator.comparing((JsonObject f) -> Objects.requireNonNullElse(str(f, "name"), ""), MockApi::byCodePoint);
    order = order.thenComparing((JsonObject f) -> str(f, "id"), MockApi::byCodePoint);
    if (descending) order = order.reversed();
    List<JsonObject> found = all.stream()
        .filter(f -> Objects.equals(str(f, "parentId"), parentId) && Objects.requireNonNullElse(str(f, "name"), "").toLowerCase(Locale.ROOT).contains(search))
        .sorted(order).collect(Collectors.toList());
    JsonArray scope = new JsonArray();
    scope.add(projectId);
    scope.add(nullable(parentId));
    scope.add(search);
    scope.add(clause);
    String cursor = str(q, "cursor");
    if (cursor != null && !cursor.isEmpty()) {
      JsonObject boundary = new JsonObject();
      try {
        JsonObject parsed = JsonParser.parseString(new String(Base64.getDecoder().decode(cursor), StandardCharsets.UTF_8)).getAsJsonObject();
        if (!Json.write(scope).equals(str(parsed, "scope")) || str(parsed, "id") == null || !parsed.has("value")) throw new IllegalArgumentException("Invalid cursor");
        boundary.add(field, parsed.get("value"));
        boundary.add("id", parsed.get("id"));
      } catch (RuntimeException invalid) {
        throw new Failure(ErrorCodes.CURSOR_INVALID, "The cursor is invalid or belongs to a different query.");
      }
      Comparator<JsonObject> keyset = order;
      found = found.stream().filter(f -> keyset.compare(f, boundary) > 0).collect(Collectors.toList());
    }
    List<JsonObject> page = found.subList(0, (int) Math.min(size, found.size()));
    boolean more = found.size() > size;
    Set<String> ids = new HashSet<>();
    page.forEach(f -> ids.add(str(f, "id")));
    if (parentId != null) ids.add(parentId);
    List<String> pending = new ArrayList<>(ids);
    while (!pending.isEmpty()) {
      String parent = str(storage.folders.get(pending.remove(pending.size() - 1)), "parentId");
      if (parent != null && ids.add(parent)) pending.add(parent);
    }
    JsonObject result = new JsonObject();
    JsonArray items = new JsonArray(), ancestors = new JsonArray();
    page.forEach(items::add);
    all.stream().filter(f -> ids.contains(str(f, "id")) && !page.contains(f)).forEach(ancestors::add);
    result.add("items", items);
    result.add("ancestors", ancestors);
    if (more) {
      JsonObject last = page.get(page.size() - 1);
      JsonObject next = new JsonObject();
      next.addProperty("scope", Json.write(scope));
      next.add("value", last.get(field));
      next.add("id", last.get("id"));
      result.addProperty("nextCursor", Base64.getEncoder().encodeToString(Json.write(next).getBytes(StandardCharsets.UTF_8)));
    } else result.add("nextCursor", JsonNull.INSTANCE);
    result.addProperty("hasMore", more);
    return result;
  }

  private static int byCodePoint(String a, String b) {
    int i = 0, j = 0;
    while (i < a.length() && j < b.length()) {
      int x = a.codePointAt(i), y = b.codePointAt(j);
      if (x != y) return Integer.compare(x, y);
      i += Character.charCount(x);
      j += Character.charCount(y);
    }
    return Integer.compare(a.length() - i, b.length() - j);
  }

  private JsonObject createFolder(JsonObject body, long now) throws Failure {
    String parentId = str(body, "parentId");
    if (!isString(body.get("name"))) throw Failure.validation("validation/invalid-type", "name", body.get("name"));
    String name = checkFolderName(body.get("name"));
    if (parentId != null) folder(parentId);
    unique(name, parentId, null);
    JsonObject folder = new JsonObject();
    folder.addProperty("id", createId("fldr"));
    folder.addProperty("projectId", projectId);
    folder.add("parentId", nullable(parentId));
    folder.addProperty("name", name);
    folder.addProperty("createdAt", now);
    folder.addProperty("updatedAt", now);
    storage.folders.put(str(folder, "id"), folder);
    return folder;
  }

  /**
   * A folder name as the API's schema reads it: trimmed, 1 to 100 characters, not {@code .} or
   * {@code ..}, without slashes.
   */
  private static String checkFolderName(JsonElement value) throws Failure {
    String name = value.getAsString().strip();
    if (name.isEmpty()) throw Failure.validation("validation/too-small", "name", value);
    if (name.length() > 100) throw Failure.validation("validation/too-big", "name", value);
    if (name.equals(".") || name.equals("..")) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "name", value, "reserved", null);
    if (name.contains("/")) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "name", value, "slash", null);
    return name;
  }

  /** How deep a folder path given to an upload may go (MAX_FOLDER_PATH_DEPTH). */
  private static final int MAX_FOLDER_PATH_DEPTH = 10;

  /**
   * An upload's {@code folder} as the API's schema reads it: up to 10 folder names separated by
   * slashes, sent instead of {@code folderId}.
   */
  private static void checkUploadFolder(JsonObject fields) throws Failure {
    JsonElement value = fields.get("folder");
    if (value == null || value.isJsonNull()) return;
    if (!(value instanceof JsonObject folder)) throw Failure.validation("validation/invalid-type", "folder", value);
    JsonElement path = folder.get("path"), create = folder.get("createIfMissing");
    if (!isString(path)) throw Failure.validation("validation/invalid-type", "folder.path", path);
    if (create != null && !(create instanceof JsonPrimitive flag && flag.isBoolean()))
      throw Failure.validation("validation/invalid-type", "folder.createIfMissing", create);
    String[] names = path.getAsString().split("/", -1);
    boolean valid = names.length <= MAX_FOLDER_PATH_DEPTH;
    for (String part : names) {
      String name = part.strip();
      valid = valid && !name.isEmpty() && name.length() <= 100 && !name.equals(".") && !name.equals("..");
    }
    if (!valid) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "folder.path", path);
    if (str(fields, "folderId") != null) throw new Failure(ErrorCodes.VALIDATION_INVALID_REQUEST, "Send either folderId or folder");
  }

  /** The ID of the folder at a path from the root, made with those above it when {@code createIfMissing} says so. */
  private String findFolderPath(JsonObject folder, long now) throws Failure {
    String parentId = null;
    for (String part : str(folder, "path").split("/", -1)) {
      String name = part.strip(), parent = parentId;
      JsonObject found = projectFolders().stream()
          .filter(f -> name.equals(str(f, "name")) && Objects.equals(str(f, "parentId"), parent)).findFirst().orElse(null);
      if (found == null) {
        if (!bool(folder, "createIfMissing")) throw new Failure(ErrorCodes.FOLDER_NOT_FOUND, "Folder not found");
        JsonObject body = new JsonObject();
        body.addProperty("name", name);
        body.add("parentId", nullable(parent));
        found = createFolder(body, now);
      }
      parentId = str(found, "id");
    }
    return parentId;
  }

  /**
   * A name the API reads with its sane-string rule ({@code saneStringField}, medium): trimmed, at
   * least one character ("Not long enough") and under 200 ("Too long").
   */
  private static void checkSaneName(JsonElement value, String path) throws Failure {
    String name = value.getAsString().strip();
    if (name.isEmpty()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, path, value);
    if (name.length() >= 200) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, path, value, "too-long", null);
  }

  private JsonElement folderRoute(String method, String id, String suffix, JsonObject body, long now) throws Failure, IOException {
    // Like the API's schema, a new name is checked before the folder is looked up.
    if (method.equals("PATCH") && suffix.isEmpty() && body.has("name")) {
      if (!isString(body.get("name"))) throw Failure.validation("validation/invalid-type", "name", body.get("name"));
      checkFolderName(body.get("name"));
    }
    JsonObject folder = folder(id);
    switch (method + " " + suffix) {
      case "GET ": return folder;
      case "DELETE ": {
        boolean hasAssets = projectAssets().stream().anyMatch(a -> id.equals(str(a, "folderId")));
        boolean hasChildren = projectFolders().stream().anyMatch(f -> id.equals(str(f, "parentId")));
        if (hasAssets || hasChildren) throw Failure.of(ErrorCodes.FOLDER_NOT_EMPTY, Map.of("hasAssets", hasAssets, "hasChildren", hasChildren));
        storage.folders.remove(id);
        return null;
      }
      case "POST move": {
        String parentId = str(body, "parentId");
        Set<String> visited = new HashSet<>(Set.of(id));
        for (String current = parentId; current != null; current = str(folder(current), "parentId"))
          if (!visited.add(current)) throw new Failure(ErrorCodes.FOLDER_PARENT_CYCLE);
        if (!Objects.equals(parentId, str(folder, "parentId"))) unique(str(folder, "name"), parentId, id);
        folder.add("parentId", nullable(parentId));
        break;
      }
      case "PATCH ":
        if (str(body, "name") != null && !str(body, "name").equals(str(folder, "name"))) unique(str(body, "name"), str(folder, "parentId"), id);
        if (str(body, "name") != null) folder.addProperty("name", str(body, "name"));
        break;
      default: throw unsupported(method, "/folders/" + id + "/" + suffix);
    }
    folder.addProperty("updatedAt", now);
    return folder;
  }

  // ------------------------------------------------------------------ Authors
  // Like AuthorModel.ts: an upload naming an authorId creates or touches its author, and the
  // author's strikes are their uploads whose current decision blocks or purges them. The mock counts
  // strikes when it reads an author, from the uploads since the author's record began, so a deleted
  // author's earlier uploads don't count again; lastStrikeAt is the latest such upload's updatedAt.
  // The mock has no author rule, and a watched author's uploads aren't held.

  /** The statuses an author can have (Author.ts, AUTHOR_STATUSES). */
  private static final List<String> AUTHOR_STATUSES = List.of("active", "watched", "suspended", "banned");
  /** The fields an author update takes (AUTHOR_UPDATE_BODY_SCHEMA, a strict schema). */
  private static final List<String> AUTHOR_UPDATE_KEYS = List.of("status", "statusUntil", "reason", "revision");

  /** The fields {@code PATCH /assets/:assetId} takes (PATCH_ASSET_BODY_SCHEMA, which is strict). */
  private static final List<String> ASSET_UPDATE_KEYS = List.of(
      "name", "externalId", "externalUrl", "metadata", "tags", "autoTags", "altText", "visibility");
  /** The longest reason an author update takes (AUTHOR_STATUS_REASON_MAX_LENGTH). */
  private static final int AUTHOR_REASON_MAX_LENGTH = 500;
  /** Authors signed in by email code or as a demo guest have generated {@code athr_…} IDs (AuthorApi.ts). */
  private static final Pattern GENERATED_AUTHOR_ID = Pattern.compile("^athr_[A-Za-z0-9]+$");

  /** This project's authors by author ID; each record's {@code id} is its author ID, its pages' tie-breaker. */
  private Map<String, JsonObject> projectAuthors() {
    return storage.authors.computeIfAbsent(projectId, project -> new LinkedHashMap<>());
  }

  private void touchAuthor(String authorId, long seenAt) {
    JsonObject author = projectAuthors().get(authorId);
    if (author != null) {
      author.addProperty("lastSeenAt", Math.max(author.get("lastSeenAt").getAsLong(), seenAt));
      return;
    }
    author = new JsonObject();
    author.addProperty("id", authorId);
    author.addProperty("authorId", authorId);
    author.addProperty("status", "active");
    for (String unset : List.of("statusUntil", "statusReason", "statusActor", "statusChangedAt", "lastStrikeAt", "subject", "name", "email"))
      author.add(unset, JsonNull.INSTANCE);
    author.addProperty("strikes", 0);
    author.addProperty("replyEmails", true);
    author.addProperty("createdAt", seenAt);
    author.addProperty("lastSeenAt", seenAt);
    author.addProperty("revision", 1);
    projectAuthors().put(authorId, author);
  }

  private JsonObject author(String authorId) throws Failure {
    JsonObject author = projectAuthors().get(authorId);
    if (author == null) throw new Failure(ErrorCodes.AUTHOR_NOT_FOUND, "Author not found");
    return author;
  }

  /** Counts every author's strikes from the project's uploads, as the API keeps them. */
  private void countStrikes() {
    Map<String, JsonObject> authors = projectAuthors();
    for (JsonObject author : authors.values()) {
      author.addProperty("strikes", 0);
      author.add("lastStrikeAt", JsonNull.INSTANCE);
    }
    for (JsonObject asset : projectAssets()) {
      String authorId = str(asset, "authorId");
      JsonObject author = authorId == null ? null : authors.get(authorId);
      if (author == null || str(asset, "parentId") != null || asset.get("createdAt").getAsLong() < author.get("createdAt").getAsLong()) continue;
      JsonObject moderation = asset.getAsJsonObject("classification").getAsJsonObject("moderation");
      String decision = str(moderation, "decision");
      if (!"blocked".equals(decision) && !"purged".equals(decision)) continue;
      // A reviewer's reason alone, except a fake, is about the content rather than the author.
      if (moderation.get("review") instanceof JsonObject review && review.has("reason") && !"fake".equals(str(review, "reason"))
          && review.getAsJsonArray("categories").isEmpty()) continue;
      author.addProperty("strikes", author.get("strikes").getAsInt() + 1);
      JsonElement updated = asset.get("updatedAt");
      long at = updated != null && !updated.isJsonNull() ? updated.getAsLong() : asset.get("createdAt").getAsLong();
      JsonElement last = author.get("lastStrikeAt");
      author.addProperty("lastStrikeAt", last.isJsonNull() ? at : Math.max(last.getAsLong(), at));
    }
  }

  /** The author as the API returns it: a status whose {@code statusUntil} has passed has ended. */
  private JsonObject toAuthor(JsonObject author, boolean count) {
    if (count) countStrikes();
    JsonElement until = author.get("statusUntil");
    boolean ended = !until.isJsonNull() && until.getAsLong() <= now();
    JsonObject view = new JsonObject();
    view.add("authorId", author.get("authorId"));
    view.add("status", ended ? new JsonPrimitive("active") : author.get("status"));
    view.add("statusUntil", ended ? JsonNull.INSTANCE : until);
    view.add("statusReason", ended ? JsonNull.INSTANCE : author.get("statusReason"));
    view.add("statusActor", ended ? JsonNull.INSTANCE : author.get("statusActor").deepCopy());
    view.add("statusChangedAt", ended ? until : author.get("statusChangedAt"));
    view.add("strikes", author.get("strikes"));
    view.add("lastStrikeAt", author.get("lastStrikeAt"));
    view.add("firstSeenAt", author.get("createdAt"));
    view.add("lastSeenAt", author.get("lastSeenAt"));
    view.add("revision", author.get("revision"));
    view.add("profile", profileOf(author));
    return view;
  }

  /**
   * The profile hosted Discussions keeps for a reader, or JSON null for an author only uploads name.
   */
  private JsonElement profileOf(JsonObject author) {
    JsonElement name = author.get("name");
    if (name == null || name.isJsonNull()) return JsonNull.INSTANCE;
    String authorId = str(author, "authorId");
    long published = storage.posts.values().stream()
        .filter(post -> projectId.equals(str(post, "projectId")) && authorId.equals(str(post, "authorId")) && isVisibleStatus(str(post, "status")))
        .count();
    JsonObject profile = new JsonObject();
    profile.add("name", name);
    // The mock imports and moderates no pictures.
    profile.add("avatar", JsonNull.INSTANCE);
    for (String key : List.of("email", "replyEmails")) profile.add(key, author.get(key));
    profile.addProperty("publishedPosts", published);
    profile.add("createdAt", author.get("createdAt"));
    return profile;
  }

  /**
   * GET /projects/:projectId/authors/:authorId/export: the author, and a reader's posts other
   * than deleted ones, oldest first. The mock records no likes.
   */
  private JsonObject exportAuthor(String authorId) throws Failure {
    JsonObject author = toAuthor(author(authorId), true);
    JsonArray posts = new JsonArray();
    storage.posts.values().stream()
        .filter(post -> projectId.equals(str(post, "projectId")) && authorId.equals(str(post, "authorId")) && !"deleted".equals(str(post, "status")))
        .sorted(Comparator.<JsonObject>comparingLong(post -> post.get("createdAt").getAsLong()).thenComparing(post -> str(post, "id")))
        .forEach(post -> {
          JsonObject thread = storage.threads.get(str(post, "threadId"));
          JsonObject item = new JsonObject();
          item.add("id", post.get("id"));
          item.addProperty("threadKey", thread == null ? "" : str(thread, "key"));
          item.addProperty("threadNamespace", thread == null ? "default" : str(thread, "namespace"));
          item.add("threadUrl", thread == null ? JsonNull.INSTANCE : thread.get("url"));
          item.add("parentId", post.get("parentId"));
          item.add("body", post.get("body"));
          item.add("attachments", new JsonArray());
          for (String key : List.of("status", "createdAt", "editedAt", "revision")) item.add(key, post.get(key));
          posts.add(item);
        });
    JsonObject export = new JsonObject();
    export.add("author", author);
    export.add("posts", posts);
    export.add("likes", new JsonArray());
    return export;
  }

  /**
   * DELETE /projects/:projectId/authors/:authorId: the author goes, and a reader is erased with
   * them: their profile goes and their posts become deleted placeholders with no text.
   */
  private void deleteAuthor(String authorId, long now) throws Failure {
    JsonObject found = author(authorId);
    boolean hasProfile = found.get("name") != null && !found.get("name").isJsonNull();
    projectAuthors().remove(authorId);
    if (!hasProfile) return;
    for (JsonObject post : storage.posts.values()) {
      if (!projectId.equals(str(post, "projectId")) || !authorId.equals(str(post, "authorId")) || "deleted".equals(str(post, "status"))) continue;
      post.addProperty("status", "deleted");
      post.addProperty("body", "");
      post.add("removedBy", JsonNull.INSTANCE);
      post.add("removal", JsonNull.INSTANCE);
      post.addProperty("updatedAt", now);
    }
  }

  /**
   * GET /projects/:projectId/authors: most recently seen first unless {@code sort} says otherwise,
   * filtered by stored status and email.
   */
  private JsonObject listAuthors(JsonObject q) throws Failure {
    String status = str(q, "status");
    if (status != null && !AUTHOR_STATUSES.contains(status)) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "status", q.get("status"));
    String email = str(q, "email") == null ? null : str(q, "email").strip().toLowerCase(java.util.Locale.ROOT);
    if (email != null && !EMAIL.matcher(email).matches()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, "email", new JsonPrimitive(email));
    if (email != null && email.length() > 320) throw Failure.validation(ErrorCodes.VALIDATION_TOO_BIG, "email", new JsonPrimitive(email));
    String filters = ":" + Objects.requireNonNullElse(email, "");
    countStrikes();
    List<JsonObject> items = projectAuthors().values().stream()
        .filter(a -> (status == null || status.equals(str(a, "status"))) && authorMatches(a, email))
        .collect(Collectors.toList());
    JsonObject page = page(items, q, Json.write(new JsonPrimitive("authors:" + projectId + ":" + Objects.requireNonNullElse(status, "") + filters)),
        clause("lastSeenAt", "desc"), List.of("lastSeenAt", "createdAt", "strikes", "id"));
    JsonArray views = new JsonArray();
    page.getAsJsonArray("items").forEach(item -> views.add(toAuthor(item.getAsJsonObject(), false)));
    page.add("items", views);
    return page;
  }

  /**
   * The list's {@code email} filter: readers match by their profile email.
   */
  private boolean authorMatches(JsonObject author, String email) {
    if (email == null) return true;
    return profileOf(author) instanceof JsonObject profile && email.equals(str(profile, "email"));
  }

  /**
   * PATCH /projects/:projectId/authors/:authorId/profile: sets a reader's {@code replyEmails}. An
   * author without a profile (one only uploads name) is {@code author/not-found}.
   */
  private JsonObject updateAuthorProfile(String authorId, JsonObject body) throws Failure {
    for (String key : body.keySet()) if (!key.equals("replyEmails")) throw Failure.unknownField("", key);
    JsonElement replyEmails = body.get("replyEmails");
    if (!(replyEmails instanceof JsonPrimitive value && value.isBoolean()))
      throw Failure.validation("validation/invalid-type", "replyEmails", replyEmails);
    JsonObject author = author(authorId);
    if (author.get("name") == null || author.get("name").isJsonNull()) throw new Failure(ErrorCodes.AUTHOR_NOT_FOUND, "Author not found");
    author.add("replyEmails", replyEmails);
    return toAuthor(author, true);
  }

  /**
   * PATCH /projects/:projectId/authors/:authorId, like AuthorApi.ts: the body is checked first, then
   * a {@code revision} other than the author's is {@code author/changed}, then {@code statusUntil}
   * must be a future time for {@code suspended}, may be one for {@code watched} and is refused for
   * {@code active} and {@code banned}. A change of status or {@code statusUntil} records {@code
   * author.status-changed}.
   */
  private JsonObject updateAuthor(String authorId, JsonObject body, long now) throws Failure {
    for (String key : body.keySet()) if (!AUTHOR_UPDATE_KEYS.contains(key)) throw Failure.unknownField("", key);
    String status = body.get("status") instanceof JsonPrimitive value && value.isString() ? value.getAsString() : null;
    if (status == null || !AUTHOR_STATUSES.contains(status)) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "status", body.get("status"));
    JsonElement untilElement = body.get("statusUntil");
    boolean hasUntil = untilElement != null && !untilElement.isJsonNull();
    if (hasUntil && !(untilElement instanceof JsonPrimitive number && isWhole(number)))
      throw Failure.validation("validation/invalid-type", "statusUntil", untilElement);
    JsonElement reasonElement = body.get("reason");
    String reason = null;
    if (reasonElement != null && !reasonElement.isJsonNull()) {
      if (!(reasonElement instanceof JsonPrimitive text && text.isString())) throw Failure.validation("validation/invalid-type", "reason", reasonElement);
      reason = reasonElement.getAsString().strip();
      if (reason.length() > AUTHOR_REASON_MAX_LENGTH) throw Failure.validation("validation/too-big", "reason", reasonElement);
    }
    JsonElement revision = body.get("revision");
    if (revision != null && !(revision instanceof JsonPrimitive number && isWhole(number)))
      throw Failure.validation("validation/invalid-type", "revision", revision);
    JsonObject author;
    try {
      author = author(authorId);
    } catch (Failure missing) {
      if (GENERATED_AUTHOR_ID.matcher(authorId).matches()) throw missing;
      touchAuthor(authorId, now);
      author = author(authorId);
    }
    if (revision != null && revision.getAsLong() != author.get("revision").getAsLong()) throw new Failure(ErrorCodes.AUTHOR_CHANGED);
    Long until = hasUntil ? untilElement.getAsLong() : null;
    boolean invalidUntil = switch (status) {
      case "suspended" -> until == null || until <= now;
      case "watched" -> until != null && until <= now;
      default -> until != null;
    };
    if (invalidUntil) throw new Failure(ErrorCodes.AUTHOR_STATUS_UNTIL_INVALID);
    String previous = str(toAuthor(author, true), "status");
    JsonElement storedUntil = author.get("statusUntil");
    boolean changed = !previous.equals(status) || !Objects.equals(storedUntil.isJsonNull() ? null : storedUntil.getAsLong(), until);
    author.addProperty("status", status);
    author.add("statusUntil", until == null ? JsonNull.INSTANCE : new JsonPrimitive(until));
    author.add("statusReason", reason == null || reason.isEmpty() ? JsonNull.INSTANCE : new JsonPrimitive(reason));
    author.add("statusActor", API_KEY_ACTOR.deepCopy());
    author.addProperty("statusChangedAt", now);
    long newRevision = author.get("revision").getAsLong() + 1;
    author.addProperty("revision", newRevision);
    if (changed) {
      JsonObject resource = new JsonObject();
      resource.addProperty("kind", "author");
      resource.addProperty("id", authorId);
      resource.addProperty("sequence", newRevision);
      recordEventWithResource("author.status-changed", "high", API_KEY_ACTOR, resource, java.util.Arrays.asList(
          EventFact.of("author-id", authorId, null), EventFact.of("status", status, null),
          EventFact.of("previous-status", previous, null), EventFact.of("status-until", until, null),
          EventFact.of("reason", str(author, "statusReason"), null), EventFact.of("strikes", author.get("strikes").getAsInt(), null),
          EventFact.of("revision", newRevision, null)));
    }
    return toAuthor(author, false);
  }

  // ------------------------------------------------------------------ Custom domains
  // Domains live in memory, as CustomDomains.ts keeps them. The mock has no edge provider: a new
  // domain waits for its DNS record (pending-dns) and is never checked, so it stays there.

  /** The most custom domains a project has (CUSTOM_DOMAINS_MAX_PER_PROJECT). */
  private static final int CUSTOM_DOMAINS_MAX_PER_PROJECT = 10;
  /** The longest custom domain hostname. */
  private static final int DOMAIN_HOSTNAME_MAX_LENGTH = 253;
  /** A custom domain's hostname: a subdomain, ending in an alphabetic top-level domain (CustomDomain.ts). */
  private static final Pattern DOMAIN_HOSTNAME = Pattern.compile("(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.){2,}[a-z]{2,63}");
  /** What every domain's CNAME record points to (CustomDomains.ts, customDomainCnameTarget). */
  private static final String DOMAIN_CNAME_TARGET = "domains.calmlens.com";
  private static final List<String> DOMAIN_CREATE_KEYS = List.of("hostname", "cloudinaryPaths", "sharedPages");
  private static final List<String> DOMAIN_UPDATE_KEYS = List.of("cloudinaryPaths", "sharedPages");

  /** A custom domain's hostname, trimmed and lowercased: a subdomain of up to 253 characters that isn't one of CalmLens's own. */
  private static String checkDomainHostname(JsonElement hostname) throws Failure {
    if (!isString(hostname)) throw Failure.validation("validation/invalid-type", "hostname", hostname);
    String normalized = hostname.getAsString().strip().toLowerCase(Locale.ROOT);
    if (normalized.length() > DOMAIN_HOSTNAME_MAX_LENGTH) throw Failure.validation("validation/too-big", "hostname", new JsonPrimitive(normalized));
    if (!DOMAIN_HOSTNAME.matcher(normalized).matches()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, "hostname", new JsonPrimitive(normalized));
    if (normalized.equals("calmlens.com") || normalized.endsWith(".calmlens.com"))
      throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "hostname", new JsonPrimitive(normalized));
    return normalized;
  }

  private JsonObject domain(String domainId) throws Failure {
    JsonObject domain = storage.domains.get(domainId);
    if (domain == null || !projectId.equals(str(domain, "projectId"))) throw new Failure(ErrorCodes.CUSTOM_DOMAIN_NOT_FOUND, "Custom domain not found");
    return domain;
  }

  private List<JsonObject> projectDomains() {
    return storage.domains.values().stream().filter(d -> projectId.equals(str(d, "projectId"))).collect(Collectors.toList());
  }

  /** GET /projects/:projectId/domains: newest first. */
  private JsonObject listDomains(JsonObject q) throws Failure {
    checkCursorQuery(q, List.of());
    List<JsonObject> domains = new ArrayList<>(projectDomains());
    return newestFirst(domains, q, "domains:" + projectId, JsonObject::deepCopy);
  }

  /**
   * POST /projects/:projectId/domains: the 11th domain is {@code
   * custom-domain/limit-reached} and a hostname already added is {@code custom-domain/hostname-taken}.
   */
  private JsonObject createDomain(JsonObject body, long now) throws Failure {
    rejectUnknownKeys(body, "", DOMAIN_CREATE_KEYS);
    String hostname = checkDomainHostname(body.get("hostname"));
    checkBoolean(body, "cloudinaryPaths");
    checkBoolean(body, "sharedPages");
    List<JsonObject> domains = projectDomains();
    if (domains.size() >= CUSTOM_DOMAINS_MAX_PER_PROJECT)
      throw Failure.of(ErrorCodes.CUSTOM_DOMAIN_LIMIT_REACHED, Map.of("limit", CUSTOM_DOMAINS_MAX_PER_PROJECT));
    if (domains.stream().anyMatch(d -> hostname.equals(str(d, "hostname"))))
      throw Failure.of(ErrorCodes.CUSTOM_DOMAIN_HOSTNAME_TAKEN, Map.of("hostname", hostname));
    JsonObject domain = new JsonObject();
    String domainId = createId("dom");
    domain.addProperty("id", domainId);
    domain.addProperty("projectId", projectId);
    domain.addProperty("hostname", hostname);
    domain.addProperty("status", "pending-dns");
    JsonObject verificationRecord = new JsonObject();
    verificationRecord.addProperty("type", "TXT");
    verificationRecord.addProperty("name", "_calmlens-verification." + hostname);
    verificationRecord.addProperty("value", "calmlens-verification=" + domainId);
    domain.add("verificationRecord", verificationRecord);
    JsonObject dnsRecord = new JsonObject();
    dnsRecord.addProperty("type", "CNAME");
    dnsRecord.addProperty("name", hostname);
    dnsRecord.addProperty("value", DOMAIN_CNAME_TARGET);
    domain.add("dnsRecord", dnsRecord);
    domain.add("problems", new JsonArray());
    for (String key : DOMAIN_UPDATE_KEYS) domain.addProperty(key, body.has(key) && body.get(key).getAsBoolean());
    domain.add("checkedAt", JsonNull.INSTANCE);
    domain.addProperty("createdAt", now);
    domain.addProperty("updatedAt", now);
    storage.domains.put(str(domain, "id"), domain);
    created = true;
    return domain;
  }

  /** PATCH /domains/:domainId changes only what the body holds. */
  private JsonObject updateDomain(String domainId, JsonObject body, long now) throws Failure {
    rejectUnknownKeys(body, "", DOMAIN_UPDATE_KEYS);
    for (String key : DOMAIN_UPDATE_KEYS) checkBoolean(body, key);
    JsonObject domain = domain(domainId);
    for (String key : DOMAIN_UPDATE_KEYS) if (body.has(key)) domain.add(key, body.get(key));
    domain.addProperty("updatedAt", now);
    return domain;
  }

  private JsonElement domainRoute(String method, String id, JsonObject body, long now) throws Failure, IOException {
    switch (method) {
      case "GET": return domain(id);
      case "PATCH": return updateDomain(id, body, now);
      case "DELETE": {
        // The domain stops serving; its assets stay.
        domain(id);
        storage.domains.remove(id);
        return null;
      }
      default: throw unsupported(method, "/domains/" + id);
    }
  }

  // ------------------------------------------------------------------ Shared pages
  // Pages live in memory, as SharedPages.ts keeps them. The mock serves none of them: a page's url
  // has the API's shape and opens nothing, and no files arrive through it.

  /** The API's limits (SharedPage.ts). */
  private static final int SHARED_PAGES_MAX_PER_PROJECT = 1_000, SHARED_PAGE_MAX_SECTIONS = 12, SHARED_PAGE_SECTION_MAX_ASSETS = 100,
      SHARED_PAGE_MAX_ALLOWED_EMAILS = 500, SHARED_PAGE_MAX_DOWNLOAD_LIMIT = 1_000_000;
  /** How long a page opens without an expiresAt (SHARED_PAGE_DEFAULT_LIFETIME_MS). */
  private static final long SHARED_PAGE_DEFAULT_LIFETIME_MS = 7L * 24 * 60 * 60 * 1000;
  private static final long MAX_SAFE_INTEGER = 9_007_199_254_740_991L;
  private static final List<String> SHARED_PAGE_KEYS = List.of("sections", "collect", "title", "message", "slug", "coverAssetId", "allowDownload",
      "maxDownloads", "notifyCreator", "excludeAiSafetyFlagged", "allowedEmails", "allowAccessRequests", "password", "expiresAt");
  private static final List<String> SHARED_PAGE_SECTION_KEYS = List.of("title", "folderId", "includeSubfolders", "assetIds");
  /** The settings that take null, and those that take it only on an update. */
  private static final List<String> SHARED_PAGE_NULLABLE_KEYS = List.of("collect", "maxDownloads", "allowedEmails", "expiresAt"),
      SHARED_PAGE_CLEARABLE_KEYS = List.of("title", "message", "slug", "coverAssetId", "password");
  // A readable address is words joined by hyphens, never one that could be a page's random address
  // or a path its host uses for something else.
  private static final Pattern SHARED_PAGE_SLUG = Pattern.compile("[a-z0-9]+(?:-[a-z0-9]+)*"), SHARED_PAGE_TOKEN = Pattern.compile("[0-9A-Za-z]{22}");
  private static final List<String> SHARED_PAGE_RESERVED_SLUGS = List.of("share-assets", "favicon", "robots", "sitemap", "well-known");
  /** An address, or {@code @example.com} for everyone at a domain. */
  private static final Pattern SHARED_PAGE_ALLOWED_EMAIL =
      Pattern.compile("[^\\s@,;<>\"]*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}");

  /** A list of asset IDs: one to {@code max}, each kept once. */
  private static java.util.LinkedHashSet<String> checkAssetIds(JsonElement value, String path, int max) throws Failure {
    JsonArray ids = checkList(value, path, max);
    if (ids.isEmpty()) throw Failure.validation("validation/too-small", path, ids);
    java.util.LinkedHashSet<String> unique = new java.util.LinkedHashSet<>();
    for (int index = 0; index < ids.size(); index++) {
      checkId(ids.get(index), ASSET_ID_PATTERN, path + "." + index);
      unique.add(ids.get(index).getAsString());
    }
    return unique;
  }

  private static JsonArray checkList(JsonElement value, String path, int max) throws Failure {
    if (value == null || !value.isJsonArray()) throw Failure.validation("validation/invalid-type", path, value);
    if (value.getAsJsonArray().size() > max) throw Failure.validation("validation/too-big", path, value);
    return value.getAsJsonArray();
  }

  private static void checkId(JsonElement id, Pattern pattern, String path) throws Failure {
    if (!isString(id)) throw Failure.validation("validation/invalid-type", path, id);
    if (!pattern.matcher(id.getAsString()).matches()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, path, id);
  }

  private static void checkBoolean(JsonObject body, String key) throws Failure { checkBoolean(body, key, ""); }

  /** An on or off member of the object at {@code parent}, which is empty for the whole body. */
  private static void checkBoolean(JsonObject object, String key, String parent) throws Failure {
    JsonElement value = object.get(key);
    if (value != null && !(value.isJsonPrimitive() && value.getAsJsonPrimitive().isBoolean()))
      throw Failure.validation("validation/invalid-type", parent + key, value);
  }

  private static boolean isSet(JsonElement value) { return value != null && !value.isJsonNull(); }

  private JsonObject sharedPage(String sharedPageId) throws Failure {
    JsonObject page = storage.sharedPages.get(sharedPageId);
    if (page == null || !projectId.equals(str(page, "projectId"))) throw new Failure(ErrorCodes.SHARED_PAGE_NOT_FOUND, "Shared page not found");
    return page;
  }

  /** A stored page with its address and status now. */
  private static JsonObject showSharedPage(JsonObject page, long now) {
    JsonObject shown = page.deepCopy();
    boolean expired = isSet(page.get("expiresAt")) && page.get("expiresAt").getAsLong() <= now;
    shown.addProperty("url", "https://mock.calmlens.page/" + (isSet(page.get("slug")) ? str(page, "slug") : str(page, "id").replaceFirst("^shr_", "")));
    shown.addProperty("status", expired ? "expired" : "active");
    return shown;
  }

  /** A section, which shows a folder or assets, never both or neither. */
  private static JsonObject checkSharedPageSection(JsonElement value, String path) throws Failure {
    JsonObject section = checkObject(value, path);
    JsonElement title = section.get("title"), folderId = section.get("folderId"), assetIds = section.get("assetIds");
    JsonObject read = new JsonObject();
    read.add("title", isSet(title) ? new JsonPrimitive(checkString(title, path + ".title", 1, 120)) : JsonNull.INSTANCE);
    if (isSet(folderId)) checkId(folderId, FOLDER_ID_PATTERN, path + ".folderId");
    read.add("folderId", isSet(folderId) ? folderId : JsonNull.INSTANCE);
    checkBoolean(section, "includeSubfolders", path + ".");
    read.addProperty("includeSubfolders", isSet(folderId) && (!section.has("includeSubfolders") || section.get("includeSubfolders").getAsBoolean()));
    JsonArray shown = new JsonArray();
    if (isSet(assetIds)) checkAssetIds(assetIds, path + ".assetIds", SHARED_PAGE_SECTION_MAX_ASSETS).forEach(shown::add);
    read.add("assetIds", isSet(assetIds) ? shown : JsonNull.INSTANCE);
    rejectUnknownKeys(section, path, SHARED_PAGE_SECTION_KEYS);
    if (isSet(folderId) == isSet(assetIds)) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, path, section);
    return read;
  }

  private static JsonArray checkSharedPageSections(JsonElement value) throws Failure {
    JsonArray list = checkList(value, "sections", SHARED_PAGE_MAX_SECTIONS), sections = new JsonArray();
    for (int index = 0; index < list.size(); index++) sections.add(checkSharedPageSection(list.get(index), "sections." + index));
    return sections;
  }

  private static JsonObject checkSharedPageCollection(JsonElement value) throws Failure {
    JsonObject collect = checkObject(value, "collect"), read = new JsonObject();
    JsonElement folderId = collect.get("folderId");
    if (isSet(folderId)) checkId(folderId, FOLDER_ID_PATTERN, "collect.folderId");
    rejectUnknownKeys(collect, "collect", List.of("folderId"));
    read.add("folderId", isSet(folderId) ? folderId : JsonNull.INSTANCE);
    return read;
  }

  private static JsonPrimitive checkSharedPageSlug(JsonElement value) throws Failure {
    if (!isString(value)) throw Failure.validation("validation/invalid-type", "slug", value);
    String slug = value.getAsString().strip().toLowerCase(Locale.ROOT);
    if (slug.length() < 3 || slug.length() > 60 || !SHARED_PAGE_SLUG.matcher(slug).matches() || SHARED_PAGE_TOKEN.matcher(slug).matches()
        || SHARED_PAGE_RESERVED_SLUGS.contains(slug))
      throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "slug", new JsonPrimitive(slug));
    return new JsonPrimitive(slug);
  }

  /** Who may open a page, each once. */
  private static JsonArray checkSharedPageEmails(JsonElement value) throws Failure {
    JsonArray list = checkList(value, "allowedEmails", SHARED_PAGE_MAX_ALLOWED_EMAILS), emails = new JsonArray();
    for (int index = 0; index < list.size(); index++) {
      String path = "allowedEmails." + index;
      if (!isString(list.get(index))) throw Failure.validation("validation/invalid-type", path, list.get(index));
      JsonPrimitive email = new JsonPrimitive(list.get(index).getAsString().strip().toLowerCase(Locale.ROOT));
      if (email.getAsString().length() > 254 || !SHARED_PAGE_ALLOWED_EMAIL.matcher(email.getAsString()).matches())
        throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, path, email);
      if (!emails.contains(email)) emails.add(email);
    }
    return emails;
  }

  private static JsonElement checkSharedPagePassword(JsonElement password) throws Failure {
    if (!isString(password)) throw Failure.validation("validation/invalid-type", "password", password);
    int length = password.getAsString().length();
    if (length < 6) throw Failure.validation("validation/too-small", "password", password);
    if (length > 128) throw Failure.validation("validation/too-big", "password", password);
    return password;
  }

  private static JsonElement checkSharedPageField(JsonObject body, String key) throws Failure {
    JsonElement value = body.get(key);
    switch (key) {
      case "sections": return checkSharedPageSections(value);
      case "collect": return checkSharedPageCollection(value);
      case "title": return new JsonPrimitive(checkString(value, key, 1, 120));
      case "message": return new JsonPrimitive(checkString(value, key, 1, 1_000));
      case "slug": return checkSharedPageSlug(value);
      case "coverAssetId": checkId(value, ASSET_ID_PATTERN, key); return value;
      case "allowedEmails": return checkSharedPageEmails(value);
      case "password": return checkSharedPagePassword(value);
      case "maxDownloads": return new JsonPrimitive(checkInteger(value, key, 1, SHARED_PAGE_MAX_DOWNLOAD_LIMIT));
      case "expiresAt": return new JsonPrimitive(checkInteger(value, key, 1, MAX_SAFE_INTEGER));
      default: checkBoolean(body, key); return value;
    }
  }

  /** The settings a body holds, as a page keeps them. Only an update takes null to clear the text, cover and password. */
  private static JsonObject checkSharedPageBody(JsonObject body, boolean update) throws Failure {
    rejectUnknownKeys(body, "", SHARED_PAGE_KEYS);
    JsonObject settings = new JsonObject();
    for (String key : SHARED_PAGE_KEYS) {
      if (!body.has(key)) continue;
      boolean clears = body.get(key).isJsonNull() && (SHARED_PAGE_NULLABLE_KEYS.contains(key) || update && SHARED_PAGE_CLEARABLE_KEYS.contains(key));
      settings.add(key, clears ? JsonNull.INSTANCE : checkSharedPageField(body, key));
    }
    JsonElement password = settings.remove("password");
    if (password != null) settings.addProperty("passwordProtected", !password.isJsonNull());
    // Checked but not kept: an API key has nobody to email.
    settings.remove("notifyCreator");
    return settings;
  }

  /** Every folder ({@code folderId}), or every asset ({@code assetIds}), that a page's sections show. */
  private static java.util.LinkedHashSet<String> sharedPageContent(JsonObject page, String key) {
    java.util.LinkedHashSet<String> ids = new java.util.LinkedHashSet<>();
    if (!page.has("sections")) return ids;
    for (JsonElement section : page.getAsJsonArray("sections")) {
      JsonElement shown = section.getAsJsonObject().get(key);
      if (!isSet(shown)) continue;
      if (shown.isJsonArray()) shown.getAsJsonArray().forEach(id -> ids.add(id.getAsString()));
      else ids.add(shown.getAsString());
    }
    return ids;
  }

  /** An asset that a page can show, or null: not a child asset, nor in the trash. */
  private JsonObject sharedAsset(String assetId) {
    JsonObject asset = storage.assets.get(assetId);
    return asset != null && projectId.equals(str(asset, "projectId")) && !isTrashed(asset) && !isSet(asset.get("parentId")) ? asset : null;
  }

  /** Refuses folders and assets the project doesn't have, unless the page showed them already. */
  private void checkSharedPageContent(JsonObject page, JsonObject settings) throws Failure {
    java.util.Set<String> keptFolders = sharedPageContent(page, "folderId"), keptAssets = sharedPageContent(page, "assetIds");
    for (String folderId : sharedPageContent(settings, "folderId")) if (!keptFolders.contains(folderId)) folder(folderId);
    List<String> missing = sharedPageContent(settings, "assetIds").stream()
        .filter(id -> !keptAssets.contains(id) && sharedAsset(id) == null).collect(Collectors.toList());
    if (missing.isEmpty() && isSet(settings.get("coverAssetId")) && !settings.get("coverAssetId").equals(page.get("coverAssetId"))) {
      JsonObject cover = sharedAsset(str(settings, "coverAssetId"));
      if (cover == null || !"image".equals(str(cover, "type"))) missing = List.of(str(settings, "coverAssetId"));
    }
    if (!missing.isEmpty()) throw Failure.of(ErrorCodes.ASSET_NOT_FOUND, Map.of("assetIds", missing));
  }

  /** Where files go, keeping what the page has collected. Files come through an uploader, which refuses a folder the project doesn't have. */
  private JsonObject sharedPageCollection(JsonObject page, JsonObject collect) throws Failure {
    if (isSet(collect.get("folderId"))) {
      try {
        folder(str(collect, "folderId"));
      } catch (Failure unknown) {
        throw Failure.of(ErrorCodes.UPLOADER_INVALID_FOLDER, Map.of());
      }
    }
    JsonObject collection = isSet(page.get("collect")) ? page.getAsJsonObject("collect").deepCopy() : new JsonObject();
    collection.add("folderId", collect.get("folderId"));
    if (!collection.has("fileCount")) {
      collection.addProperty("fileCount", 0);
      collection.add("lastFileAt", JsonNull.INSTANCE);
    }
    return collection;
  }

  /** Keeps {@code page} with {@code settings}, in the order the API checks them. */
  private JsonObject putSharedPage(JsonObject page, JsonObject settings, long now) throws Failure {
    checkSharedPageContent(page, settings);
    if (isSet(settings.get("expiresAt")) && settings.get("expiresAt").getAsLong() <= now)
      throw new Failure(ErrorCodes.SHARED_PAGE_EXPIRY_INVALID, "The expiry has passed");
    String id = str(page, "id");
    JsonObject updated = page.deepCopy();
    settings.entrySet().forEach(setting -> updated.add(setting.getKey(), setting.getValue()));
    if (updated.getAsJsonArray("sections").isEmpty() && !isSet(updated.get("collect")))
      throw new Failure(ErrorCodes.SHARED_PAGE_EMPTY, "A shared page needs something to show or somewhere to collect files");
    List<JsonObject> pages = storage.sharedPages.values().stream().filter(other -> projectId.equals(str(other, "projectId"))).collect(Collectors.toList());
    if (!storage.sharedPages.containsKey(id) && pages.size() >= SHARED_PAGES_MAX_PER_PROJECT)
      throw Failure.of(ErrorCodes.SHARED_PAGE_LIMIT_REACHED, Map.of("limit", SHARED_PAGES_MAX_PER_PROJECT));
    JsonElement slug = settings.get("slug");
    if (isSet(slug) && pages.stream().anyMatch(other -> slug.equals(other.get("slug")) && !id.equals(str(other, "id"))))
      throw Failure.of(ErrorCodes.SHARED_PAGE_SLUG_TAKEN, Map.of("slug", slug.getAsString()));
    if (isSet(settings.get("collect"))) updated.add("collect", sharedPageCollection(page, settings.getAsJsonObject("collect")));
    updated.addProperty("updatedAt", now);
    storage.sharedPages.put(id, updated);
    return showSharedPage(updated, now);
  }

  /** GET /projects/:projectId/shared-pages: newest first, or only those showing {@code folderId}. */
  private JsonObject listSharedPages(JsonObject q, long now) throws Failure {
    checkCursorQuery(q, List.of("folderId"));
    String folderId = str(q, "folderId");
    if (q.has("folderId")) {
      checkId(q.get("folderId"), FOLDER_ID_PATTERN, "folderId");
      folder(folderId);
    }
    List<JsonObject> pages = storage.sharedPages.values().stream()
        .filter(page -> projectId.equals(str(page, "projectId")) && (folderId == null || sharedPageContent(page, "folderId").contains(folderId)))
        .collect(Collectors.toCollection(ArrayList::new));
    return newestFirst(pages, q, "shared-pages:" + projectId + ":" + (folderId == null ? "" : folderId), page -> showSharedPage(page, now));
  }

  /**
   * POST /projects/:projectId/shared-pages: a page that shows folders and assets, collects files, or
   * both, for seven days unless {@code expiresAt} says otherwise.
   */
  private JsonObject createSharedPage(JsonObject body, long now) throws Failure {
    JsonObject settings = checkSharedPageBody(body, false);
    JsonObject page = new JsonObject();
    page.addProperty("id", createId("shr"));
    page.addProperty("projectId", projectId);
    for (String key : List.of("slug", "title", "message", "coverAssetId", "collect", "maxDownloads", "allowedEmails", "lastViewedAt"))
      page.add(key, JsonNull.INSTANCE);
    page.add("sections", new JsonArray());
    page.addProperty("allowDownload", true);
    for (String key : List.of("notifyCreator", "excludeAiSafetyFlagged", "allowAccessRequests", "passwordProtected")) page.addProperty(key, false);
    page.addProperty("viewCount", 0);
    page.addProperty("downloadCount", 0);
    page.addProperty("expiresAt", now + SHARED_PAGE_DEFAULT_LIFETIME_MS);
    page.addProperty("createdAt", now);
    JsonObject shown = putSharedPage(page, settings, now);
    created = true;
    return shown;
  }

  private JsonElement sharedPageRoute(String method, String id, JsonObject body, long now) throws Failure, IOException {
    switch (method) {
      case "GET": return showSharedPage(sharedPage(id), now);
      case "PATCH": {
        JsonObject settings = checkSharedPageBody(body, true);
        return putSharedPage(sharedPage(id), settings, now);
      }
      case "DELETE": {
        sharedPage(id);
        storage.sharedPages.remove(id);
        return null;
      }
      default: throw unsupported(method, "/shared-pages/" + id);
    }
  }

  // ------------------------------------------------------------------ Platform settings and discussions
  // Platform settings, threads, posts and author profiles live in memory, as the API keeps them in
  // DiscussionModel.ts. Posts come only from imports: the mock has no comments widget. Counts
  // (postCount, replyCount, publishedPosts) are counted when read; a post counts when
  // readers can see it (published or limited). Imports ignore classify, keep each line's status
  // and record no likes.

  /** Maximum allowed origins per project. */
  private static final int PROJECT_ORIGINS_MAX = 20;
  /** The most lines an import takes (DISCUSSION_IMPORT_MAX_LINES) and attachments a post may carry (POST_ATTACHMENTS_MAX). */
  private static final int DISCUSSION_IMPORT_MAX_LINES = 1_000, POST_ATTACHMENTS_MAX = 4;
  /** The earliest time an imported post may have, 1990 (DISCUSSION_IMPORT_EARLIEST_CREATED_AT), and how far ahead of the clock it may be (DISCUSSION_IMPORT_CLOCK_SKEW_MS). */
  private static final long DISCUSSION_IMPORT_EARLIEST_CREATED_AT = 631_152_000_000L, DISCUSSION_IMPORT_CLOCK_SKEW_MS = 24L * 60 * 60 * 1000;
  /** The longest project origin, page URL, thread title, thread key, source ID, author name and post body the API takes (ProjectPlatformSettings.ts, Discussions.ts). */
  private static final int PROJECT_ORIGIN_MAX_LENGTH = 253, HTTP_URL_MAX_LENGTH = 2048, THREAD_TITLE_MAX_LENGTH = 300,
      THREAD_KEY_MAX_LENGTH = 256, IMPORT_ID_MAX_LENGTH = 256, AUTHOR_NAME_MAX_LENGTH = 64, POST_BODY_MAX_LENGTH = 5_000;
  /** The most members a private thread has (THREAD_MEMBERS_MAX), and who can read a thread. */
  private static final int THREAD_MEMBERS_MAX = 100;
  private static final List<String> THREAD_VISIBILITIES = List.of("public", "private");
  private static final Pattern PROJECT_ORIGIN = Pattern.compile("https?://(?:[a-z0-9.-]+(?::\\d{1,5})?|(?:localhost|127\\.0\\.0\\.1):\\*)|(?:capacitor|ionic|tauri)://[a-z0-9.-]+");
  private static final Pattern HTTP_URL = Pattern.compile("^https?://.*", Pattern.DOTALL);
  private static final Pattern HEX_COLOR = Pattern.compile("#[0-9a-fA-F]{6}");
  private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@]+\\.[^\\s@]+");
  /** How a project checks visitors are people (ProjectConfiguration.ts, HUMAN_CHECK_MODES). */
  private static final List<String> HUMAN_CHECK_MODES = List.of("off", "invisible", "always");
  private static final List<String> STREAM_MAX_RESOLUTIONS = List.of("1080p", "1440p", "2160p");
  private static final List<String> USAGE_PERIODS = List.of("month", "year");
  private static final List<String> DISCUSSION_PREMODERATIONS = List.of("off", "new-authors", "all");
  private static final List<String> DISCUSSION_SORTS = List.of("newest", "oldest", "top");
  private static final List<String> POST_STATUSES = List.of("published", "limited", "pending", "removed", "deleted");
  private static final List<String> DISCUSSION_SETTING_BOOLEANS = List.of("enabled", "reactions", "replyEmails", "avatarUploads",
      "attachments", "branding");
  private static final List<String> SITE_THEME_COLORS = List.of("primary", "surface");
  private static final List<String> DISCUSSION_SETTINGS_KEYS = List.of("enabled", "signIn", "premoderation", "newAuthorPosts",
      "sort", "reactions", "replyEmails", "avatarUploads", "attachments", "closeAfterDays", "branding");
  private static final List<String> SITE_THEME_KEYS = List.of("colorScheme", "light", "dark", "radius", "fontFamily");

  /** DEFAULT_DISCUSSION_SETTINGS (Discussions.ts). */
  private static JsonObject defaultDiscussionSettings() {
    JsonObject settings = new JsonObject();
    settings.addProperty("enabled", true);
    JsonObject signIn = new JsonObject();
    signIn.addProperty("sso", true);
    signIn.addProperty("email", true);
    settings.add("signIn", signIn);
    settings.addProperty("premoderation", "off");
    settings.addProperty("newAuthorPosts", 3);
    settings.addProperty("sort", "newest");
    settings.addProperty("reactions", true);
    settings.addProperty("replyEmails", true);
    settings.addProperty("avatarUploads", true);
    settings.addProperty("attachments", false);
    settings.add("closeAfterDays", JsonNull.INSTANCE);
    settings.addProperty("branding", true);
    return settings;
  }

  /** DEFAULT_SITE_THEME (SiteTheme.ts). */
  private static JsonObject defaultSiteTheme() {
    JsonObject theme = new JsonObject();
    theme.addProperty("colorScheme", "auto");
    for (String scheme : List.of("light", "dark")) {
      JsonObject palette = new JsonObject();
      for (String key : SITE_THEME_COLORS) palette.add(key, JsonNull.INSTANCE);
      theme.add(scheme, palette);
    }
    for (String key : List.of("radius", "fontFamily")) theme.add(key, JsonNull.INSTANCE);
    return theme;
  }

  /** Whether readers can see a comment with this status, so it counts. */
  private static boolean isVisibleStatus(String status) { return "published".equals(status) || "limited".equals(status); }

  /** A strict schema's check: the first key it doesn't take is {@code validation/unknown-field}. */
  private static void rejectUnknownKeys(JsonObject body, String path, List<String> keys) throws Failure {
    for (String key : body.keySet()) if (!keys.contains(key)) throw Failure.unknownField(path, key);
  }

  private static void checkProcessingOptions(JsonElement value, String path) throws Failure {
    if (value != null && !value.isJsonNull())
      rejectUnknownKeys(checkObject(value, path), path, List.of("retainContent", "storeSensitiveMetadata", "detectRepeats", "features"));
  }

  private static JsonObject checkObject(JsonElement value, String path) throws Failure {
    if (value == null || !value.isJsonObject()) throw Failure.validation("validation/invalid-type", path, value);
    return value.getAsJsonObject();
  }

  private static void checkEnum(JsonElement value, String path, List<String> values) throws Failure {
    if (!isString(value) || !values.contains(value.getAsString())) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, path, value);
  }

  /** A string the schema trims, of {@code min} to {@code max} characters. */
  private static String checkString(JsonElement value, String path, int min, int max) throws Failure {
    if (!isString(value)) throw Failure.validation("validation/invalid-type", path, value);
    String trimmed = value.getAsString().strip();
    if (trimmed.length() < min) throw Failure.validation("validation/too-small", path, new JsonPrimitive(trimmed));
    if (trimmed.length() > max) throw Failure.validation("validation/too-big", path, new JsonPrimitive(trimmed));
    return trimmed;
  }

  /** An integer field of {@code min} to {@code max}. */
  private static long checkInteger(JsonElement value, String path, long min, long max) throws Failure {
    if (!(value instanceof JsonPrimitive number && isWhole(number))) throw Failure.validation("validation/invalid-type", path, value);
    long result = value.getAsLong();
    if (result < min) throw Failure.validation("validation/too-small", path, value);
    if (result > max) throw Failure.validation("validation/too-big", path, value);
    return result;
  }

  /** A project's default folder: null, or one of the project's folders ({@code folder/not-found} otherwise). */
  private JsonElement checkProjectFolder(JsonElement folderId, String path) throws Failure {
    if (folderId == null || folderId.isJsonNull()) return JsonNull.INSTANCE;
    if (!isString(folderId)) throw Failure.validation("validation/invalid-type", path, folderId);
    folder(folderId.getAsString());
    return folderId.deepCopy();
  }

  /** A project's origins: up to 20, each trimmed and lowercased, a scheme and host with no path. */
  private static JsonArray checkProjectOrigins(JsonElement origins, String pathPrefix) throws Failure {
    if (origins == null || !origins.isJsonArray()) throw Failure.validation("validation/invalid-type", pathPrefix, origins);
    JsonArray checked = new JsonArray();
    JsonArray items = origins.getAsJsonArray();
    for (int index = 0; index < items.size(); index++) {
      String path = pathPrefix + "." + index;
      JsonElement origin = items.get(index);
      if (!isString(origin)) throw Failure.validation("validation/invalid-type", path, origin);
      String normalized = origin.getAsString().strip().toLowerCase(Locale.ROOT);
      if (normalized.length() > PROJECT_ORIGIN_MAX_LENGTH) throw Failure.validation("validation/too-big", path, new JsonPrimitive(normalized));
      if (!PROJECT_ORIGIN.matcher(normalized).matches()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, path, new JsonPrimitive(normalized));
      checked.add(normalized);
    }
    if (checked.size() > PROJECT_ORIGINS_MAX) throw Failure.validation("validation/too-big", pathPrefix, origins);
    return checked;
  }

  /** An http or https URL of up to 2,048 characters, or null. */
  private static JsonElement checkHttpUrl(JsonElement url, String path) throws Failure {
    if (url.isJsonNull()) return JsonNull.INSTANCE;
    if (!isString(url)) throw Failure.validation("validation/invalid-type", path, url);
    String trimmed = url.getAsString().strip();
    if (trimmed.length() > HTTP_URL_MAX_LENGTH) throw Failure.validation("validation/too-big", path, new JsonPrimitive(trimmed));
    if (!HTTP_URL.matcher(trimmed).matches()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, path, new JsonPrimitive(trimmed));
    return new JsonPrimitive(trimmed);
  }

  /** A thread title of up to 300 characters, or null. */
  private static JsonElement checkThreadTitle(JsonElement title, String path) throws Failure {
    return title.isJsonNull() ? JsonNull.INSTANCE : new JsonPrimitive(checkString(title, path, 0, THREAD_TITLE_MAX_LENGTH));
  }

  /**
   * Comments settings to change: every key optional; when {@code allowMergePatchNulls} is true,
   * any member may be null to return to its default.
   */
  private static JsonObject checkDiscussionSettings(JsonElement value, String path, boolean allowMergePatchNulls) throws Failure {
    if (value == null || (allowMergePatchNulls && value.isJsonNull())) return null;
    JsonObject settings = checkObject(value, path).deepCopy();
    rejectUnknownKeys(settings, path, DISCUSSION_SETTINGS_KEYS);
    for (String key : DISCUSSION_SETTING_BOOLEANS) {
      JsonElement flag = settings.get(key);
      if (flag != null && !(allowMergePatchNulls && flag.isJsonNull())
          && !(flag.isJsonPrimitive() && flag.getAsJsonPrimitive().isBoolean()))
        throw Failure.validation("validation/invalid-type", path + "." + key, flag);
    }
    if (settings.has("signIn") && !(allowMergePatchNulls && settings.get("signIn").isJsonNull())) {
      JsonObject signIn = checkObject(settings.get("signIn"), path + ".signIn");
      rejectUnknownKeys(signIn, path + ".signIn", List.of("sso", "email"));
      for (String key : List.of("sso", "email")) {
        if (!signIn.has(key)) continue;
        JsonElement flag = signIn.get(key);
        if (allowMergePatchNulls && flag.isJsonNull()) continue;
        if (!(flag.isJsonPrimitive() && flag.getAsJsonPrimitive().isBoolean()))
          throw Failure.validation("validation/invalid-type", path + ".signIn." + key, flag);
      }
    }
    if (settings.has("premoderation") && !(allowMergePatchNulls && settings.get("premoderation").isJsonNull()))
      checkEnum(settings.get("premoderation"), path + ".premoderation", DISCUSSION_PREMODERATIONS);
    if (settings.has("newAuthorPosts") && !(allowMergePatchNulls && settings.get("newAuthorPosts").isJsonNull()))
      checkInteger(settings.get("newAuthorPosts"), path + ".newAuthorPosts", 1, 50);
    if (settings.has("sort") && !(allowMergePatchNulls && settings.get("sort").isJsonNull()))
      checkEnum(settings.get("sort"), path + ".sort", DISCUSSION_SORTS);
    if (settings.has("closeAfterDays") && !settings.get("closeAfterDays").isJsonNull())
      checkInteger(settings.get("closeAfterDays"), path + ".closeAfterDays", 1, 3650);
    return settings;
  }

  /**
   * Theme values to change: every key optional, colours trimmed; when {@code allowMergePatchNulls}
   * is true, any member may be null to reset it.
   */
  private static JsonObject checkSiteTheme(JsonElement value, String path, boolean allowMergePatchNulls) throws Failure {
    if (value == null || (allowMergePatchNulls && value.isJsonNull())) return null;
    JsonObject theme = checkObject(value, path).deepCopy();
    rejectUnknownKeys(theme, path, SITE_THEME_KEYS);
    if (theme.has("colorScheme") && !(allowMergePatchNulls && theme.get("colorScheme").isJsonNull()))
      checkEnum(theme.get("colorScheme"), path + ".colorScheme", List.of("auto", "light", "dark"));
    for (String scheme : List.of("light", "dark")) {
      if (!theme.has(scheme) || (allowMergePatchNulls && theme.get(scheme).isJsonNull())) continue;
      String palettePath = path + "." + scheme;
      JsonObject palette = checkObject(theme.get(scheme), palettePath);
      rejectUnknownKeys(palette, palettePath, SITE_THEME_COLORS);
      for (String key : SITE_THEME_COLORS) {
        if (!palette.has(key) && allowMergePatchNulls) continue;
        JsonElement color = palette.get(key);
        if (color != null && color.isJsonNull()) continue;
        if (!isString(color)) throw Failure.validation("validation/invalid-type", palettePath + "." + key, color);
        String trimmed = color.getAsString().strip();
        if (!HEX_COLOR.matcher(trimmed).matches())
          throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, palettePath + "." + key, new JsonPrimitive(trimmed));
        palette.addProperty(key, trimmed);
      }
    }
    JsonElement radius = theme.get("radius");
    if (radius != null && !radius.isJsonNull()) checkInteger(radius, path + ".radius", 0, 24);
    JsonElement font = theme.get("fontFamily");
    if (font != null && !font.isJsonNull()) {
      // The API also refuses a family missing from Google Fonts; the mock takes any name.
      theme.addProperty("fontFamily", checkString(font, path + ".fontFamily", 1, 100));
    }
    return theme;
  }

  /** An import line as DISCUSSION_IMPORT_LINE_SCHEMA reads it: authorId is null for an author with only an email. */
  private record ImportLine(String id, String parentId, String threadKey, String namespace, JsonElement threadUrl, JsonElement threadTitle,
      String threadStatus, String authorId, String authorName, JsonElement authorEmail, String body, JsonElement postTitle, JsonElement rating,
      boolean verified, long createdAt, String status) {}

  private static String checkSourceId(JsonElement value, String path) throws Failure {
    if (!isString(value)) throw Failure.validation("validation/invalid-type", path, value);
    String text = value.getAsString();
    if (text.isEmpty()) throw Failure.validation("validation/too-small", path, value);
    if (text.length() > IMPORT_ID_MAX_LENGTH) throw Failure.validation("validation/too-big", path, value);
    return text;
  }

  /** An import's lines, as DISCUSSION_IMPORT_BODY_SCHEMA reads them: 1 to 1,000. */
  private static List<ImportLine> checkImportLines(JsonElement lines, long now) throws Failure {
    if (lines == null || !lines.isJsonArray()) throw Failure.validation("validation/invalid-type", "posts", lines);
    JsonArray items = lines.getAsJsonArray();
    if (items.isEmpty()) throw Failure.validation("validation/too-small", "posts", lines);
    if (items.size() > DISCUSSION_IMPORT_MAX_LINES) throw Failure.validation("validation/too-big", "posts", lines);
    List<ImportLine> checked = new ArrayList<>();
    for (int index = 0; index < items.size(); index++) {
      String path = "posts." + index;
      JsonObject line = checkObject(items.get(index), path);
      rejectUnknownKeys(line, path, List.of("id", "parentId", "thread", "author", "body", "title", "rating", "verified", "attachments", "createdAt", "status"));
      String id = checkSourceId(line.get("id"), path + ".id");
      // The mock fetches and moderates no attachments, so it only checks them.
      if (line.has("attachments")) {
        JsonElement attachments = line.get("attachments");
        if (!attachments.isJsonArray()) throw Failure.validation("validation/invalid-type", path + ".attachments", attachments);
        JsonArray list = attachments.getAsJsonArray();
        if (list.size() > POST_ATTACHMENTS_MAX) throw Failure.validation("validation/too-big", path + ".attachments", attachments);
        for (int at = 0; at < list.size(); at++) {
          String entryPath = path + ".attachments." + at;
          JsonObject entry = checkObject(list.get(at), entryPath);
          rejectUnknownKeys(entry, entryPath, List.of("url"));
          JsonElement attachmentUrl = entry.get("url");
          if (attachmentUrl == null || attachmentUrl.isJsonNull())
            throw Failure.validation("validation/invalid-type", entryPath + ".url", attachmentUrl);
          checkHttpUrl(attachmentUrl, entryPath + ".url");
        }
      }
      JsonElement parent = line.get("parentId");
      String parentId = parent == null || parent.isJsonNull() ? null : checkSourceId(parent, path + ".parentId");
      JsonObject thread = checkObject(line.get("thread"), path + ".thread");
      rejectUnknownKeys(thread, path + ".thread", List.of("key", "url", "title", "namespace", "status"));
      String namespace = thread.has("namespace") ? checkString(thread.get("namespace"), path + ".thread.namespace", 1, 64) : "default";
      String key = checkString(thread.get("key"), path + ".thread.key", 1, THREAD_KEY_MAX_LENGTH);
      JsonElement url = thread.has("url") ? checkHttpUrl(thread.get("url"), path + ".thread.url") : JsonNull.INSTANCE;
      JsonElement title = thread.has("title") ? checkThreadTitle(thread.get("title"), path + ".thread.title") : JsonNull.INSTANCE;
      String threadStatus = null;
      if (thread.has("status") && !thread.get("status").isJsonNull()) {
        checkEnum(thread.get("status"), path + ".thread.status", List.of("open", "closed"));
        threadStatus = thread.get("status").getAsString();
      }
      JsonObject author = checkObject(line.get("author"), path + ".author");
      rejectUnknownKeys(author, path + ".author", List.of("id", "name", "email"));
      String authorId = author.has("id") && !author.get("id").isJsonNull() ? checkSourceId(author.get("id"), path + ".author.id") : null;
      String name = checkString(author.get("name"), path + ".author.name", 0, AUTHOR_NAME_MAX_LENGTH);
      JsonElement email = JsonNull.INSTANCE;
      if (author.has("email") && !author.get("email").isJsonNull()) {
        String address = checkString(author.get("email"), path + ".author.email", 0, 320).toLowerCase(Locale.ROOT);
        if (!EMAIL.matcher(address).matches()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, path + ".author.email", new JsonPrimitive(address));
        email = new JsonPrimitive(address);
      }
      if (authorId == null && email.isJsonNull()) throw Failure.validation("validation/invalid-value", path + ".author.id", author);
      JsonElement body = line.get("body");
      if (!isString(body)) throw Failure.validation("validation/invalid-type", path + ".body", body);
      if (body.getAsString().length() > POST_BODY_MAX_LENGTH) throw Failure.validation("validation/too-big", path + ".body", body);
      JsonElement postTitle = JsonNull.INSTANCE;
      if (line.has("title") && !line.get("title").isJsonNull()) {
        postTitle = new JsonPrimitive(checkString(line.get("title"), path + ".title", 1, 140));
      }
      JsonElement rating = JsonNull.INSTANCE;
      if (line.has("rating")) {
        JsonElement rawRating = line.get("rating");
        if (!(rawRating instanceof JsonPrimitive ratingNumber && isWhole(ratingNumber)))
          throw Failure.validation("validation/invalid-type", path + ".rating", rawRating);
        int ratingValue = ratingNumber.getAsInt();
        if (ratingValue < 1) throw Failure.validation("validation/too-small", path + ".rating", rawRating);
        if (ratingValue > 5) throw Failure.validation("validation/too-big", path + ".rating", rawRating);
        rating = new JsonPrimitive(ratingValue);
      }
      boolean verified = false;
      if (line.has("verified")) {
        JsonElement rawVerified = line.get("verified");
        if (!(rawVerified instanceof JsonPrimitive flag && flag.isBoolean()))
          throw Failure.validation("validation/invalid-type", path + ".verified", rawVerified);
        verified = flag.getAsBoolean();
      }
      JsonElement createdAt = line.get("createdAt");
      if (!(createdAt instanceof JsonPrimitive number && isWhole(number))) throw Failure.validation("validation/invalid-type", path + ".createdAt", createdAt);
      java.math.BigDecimal time = createdAt.getAsBigDecimal();
      if (time.compareTo(java.math.BigDecimal.valueOf(DISCUSSION_IMPORT_EARLIEST_CREATED_AT)) < 0)
        throw Failure.validation("validation/too-small", path + ".createdAt", createdAt);
      if (time.compareTo(java.math.BigDecimal.valueOf(now + DISCUSSION_IMPORT_CLOCK_SKEW_MS)) > 0)
        throw Failure.validation("validation/invalid-value", path + ".createdAt", createdAt);
      JsonElement status = line.has("status") ? line.get("status") : new JsonPrimitive("published");
      checkEnum(status, path + ".status", List.of("published", "removed", "deleted"));
      // A line with no text is a deleted placeholder, whatever its status.
      checked.add(new ImportLine(id, parentId, key, namespace, url, title, threadStatus, authorId, name, email, body.getAsString(),
          postTitle, rating, verified, createdAt.getAsLong(), body.getAsString().strip().isEmpty() ? "deleted" : status.getAsString()));
    }
    return checked;
  }

  private JsonObject discussionThread(String threadId) throws Failure {
    JsonObject thread = storage.threads.get(threadId);
    if (thread == null || !projectId.equals(str(thread, "projectId"))) throw new Failure(ErrorCodes.THREAD_NOT_FOUND, "Thread not found");
    return thread;
  }

  private JsonObject discussionPost(String postId) throws Failure {
    JsonObject post = storage.posts.get(postId);
    if (post == null || !projectId.equals(str(post, "projectId")))
      throw new Failure(ErrorCodes.POST_NOT_FOUND, "Post not found");
    return post;
  }

  /** Refuses a list's query keys other than {@code cursor}, {@code pageSize} and {@code filters}, and a page size out of range. */
  private static void checkCursorQuery(JsonObject q, List<String> filters) throws Failure {
    for (String key : q.keySet())
      if (!key.equals("cursor") && !key.equals("pageSize") && !filters.contains(key)) throw Failure.unknownField("", key);
    bounded(q, "pageSize", DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  }

  /** One page of {@code items}, newest first, each shown through {@code view}. */
  private JsonObject newestFirst(List<JsonObject> items, JsonObject q, String scope, java.util.function.UnaryOperator<JsonObject> view) throws Failure {
    JsonObject page = page(items, q, Json.write(new JsonPrimitive(scope)), null);
    JsonArray views = new JsonArray();
    page.getAsJsonArray("items").forEach(item -> views.add(view.apply(item.getAsJsonObject())));
    page.add("items", views);
    return page;
  }

  /**
   * POST /projects/:projectId/discussion-imports, line by line in order, like DiscussionServerApi.ts: a line
   * imported before is skipped, or with {@code update} corrected; a line
   * with no text is a deleted placeholder; otherwise its thread is found by key (or created), a reply whose
   * parent wasn't imported into that thread fails with {@code post/parent-not-found}, and its
   * author is found (or created) as the unified author.
   */
  private JsonObject importDiscussions(JsonObject body, long now) throws Failure {
    rejectUnknownKeys(body, "", List.of("posts", "classify", "update"));
    List<ImportLine> lines = checkImportLines(body.get("posts"), now);
    for (String flag : List.of("classify", "update")) {
      JsonElement value = body.get(flag);
      if (value != null && !(value.isJsonPrimitive() && value.getAsJsonPrimitive().isBoolean()))
        throw Failure.validation("validation/invalid-type", flag, value);
    }
    boolean update = body.has("update") && body.get("update").getAsBoolean();
    int imported = 0, updated = 0, skipped = 0;
    JsonArray failed = new JsonArray();
    java.util.Set<String> seen = new java.util.HashSet<>();
    for (ImportLine line : lines) {
      JsonObject existing = importedPost(line.id());
      boolean first = seen.add(line.id());
      if (existing != null) {
        if (update && first && updateImportedPost(existing, line, now)) updated++;
        else skipped++;
        continue;
      }
      JsonObject thread = importThread(line);
      JsonObject parent = line.parentId() == null ? null : importedPost(line.parentId());
      if (line.parentId() != null && (parent == null || !str(thread, "id").equals(str(parent, "threadId")))) {
        JsonObject failure = new JsonObject();
        failure.addProperty("id", line.id());
        failure.addProperty("code", ErrorCodes.POST_PARENT_NOT_FOUND);
        failed.add(failure);
        continue;
      }
      JsonObject author = importDiscussionAuthor(line);
      JsonObject post = new JsonObject();
      post.addProperty("id", createId("post"));
      post.addProperty("projectId", projectId);
      post.addProperty("threadId", str(thread, "id"));
      post.add("parentId", parent == null ? JsonNull.INSTANCE : parent.get("id"));
      post.addProperty("depth", parent == null ? 0 : parent.get("depth").getAsInt() + 1);
      post.addProperty("authorId", str(author, "authorId"));
      post.addProperty("body", line.status().equals("deleted") ? "" : line.body());
      post.add("title", line.status().equals("deleted") ? JsonNull.INSTANCE : line.postTitle());
      post.add("rating", line.rating());
      post.addProperty("verified", !line.status().equals("deleted") && line.verified());
      post.addProperty("status", line.status());
      post.add("removedBy", line.status().equals("removed") ? new JsonPrimitive("moderator") : JsonNull.INSTANCE);
      post.add("removal", JsonNull.INSTANCE);
      post.addProperty("featured", false);
      post.addProperty("likes", 0);
      post.addProperty("source", "imported");
      post.addProperty("importId", line.id());
      post.addProperty("createdAt", line.createdAt());
      post.add("editedAt", JsonNull.INSTANCE);
      post.addProperty("revision", 1);
      post.addProperty("updatedAt", now);
      storage.posts.put(str(post, "id"), post);
      if (isVisibleStatus(line.status())) {
        JsonElement last = thread.get("lastPostAt");
        thread.addProperty("lastPostAt", Math.max(last.isJsonNull() ? 0 : last.getAsLong(), line.createdAt()));
      }
      imported++;
    }
    JsonObject result = new JsonObject();
    result.addProperty("imported", imported);
    result.addProperty("updated", updated);
    result.addProperty("skipped", skipped);
    result.add("failed", failed);
    return result;
  }

  /**
   * Corrects a post imported before from its line again, and says whether it changed: an import
   * takes a post down or deletes it but never brings one back, and a deleted post stays as it is.
   */
  private static boolean updateImportedPost(JsonObject post, ImportLine line, long now) {
    String current = str(post, "status");
    if (current.equals("deleted")) return false;
    String status = line.status().equals("deleted") || line.status().equals("removed") ? line.status() : current;
    String text = status.equals("deleted") ? "" : line.body();
    if (status.equals(current) && text.equals(str(post, "body"))) return false;
    if (status.equals("removed")) {
      if (post.get("removedBy").isJsonNull()) post.addProperty("removedBy", "moderator");
    } else if (status.equals("deleted")) {
      post.add("removedBy", JsonNull.INSTANCE);
      post.add("removal", JsonNull.INSTANCE);
    }
    post.addProperty("status", status);
    post.addProperty("body", text);
    post.addProperty("revision", post.get("revision").getAsLong() + 1);
    post.addProperty("updatedAt", now);
    return true;
  }

  private JsonObject importedPost(String importId) {
    for (JsonObject post : storage.posts.values())
      if (projectId.equals(str(post, "projectId")) && importId.equals(str(post, "importId"))) return post;
    return null;
  }

  /** The project's thread for the line's key, created at the line's time on first use; the line's URL and title, when it has them, replace the thread's. */
  private JsonObject importThread(ImportLine line) {
    JsonObject thread = storage.threads.values().stream()
        .filter(candidate -> projectId.equals(str(candidate, "projectId")) && line.namespace().equals(str(candidate, "namespace")) && line.threadKey().equals(str(candidate, "key"))).findFirst().orElse(null);
    if (thread == null) {
      thread = new JsonObject();
      thread.addProperty("id", createId("thr"));
      thread.addProperty("projectId", projectId);
      thread.addProperty("namespace", line.namespace());
      thread.addProperty("key", line.threadKey());
      thread.add("url", JsonNull.INSTANCE);
      thread.add("title", JsonNull.INSTANCE);
      thread.addProperty("status", line.threadStatus() != null ? line.threadStatus() : "open");
      thread.addProperty("visibility", "public");
      thread.add("members", new JsonArray());
      thread.add("premoderation", JsonNull.INSTANCE);
      thread.addProperty("createdAt", line.createdAt());
      thread.add("lastPostAt", JsonNull.INSTANCE);
      thread.addProperty("revision", 1);
      storage.threads.put(str(thread, "id"), thread);
    } else if (line.threadStatus() != null) {
      thread.addProperty("status", line.threadStatus());
    }
    if (!line.threadUrl().isJsonNull() && !line.threadUrl().getAsString().isEmpty()) thread.add("url", line.threadUrl());
    if (!line.threadTitle().isJsonNull() && !line.threadTitle().getAsString().isEmpty()) thread.add("title", line.threadTitle());
    return thread;
  }

  /** The lowercase hex SHA-256 of the text's UTF-8 bytes. */
  private static String sha256Hex(String text) {
    try {
      return java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  /**
   * The unified author for an imported post's author. SSO users share their project {@code
   * authorId}; email-only guests get a generated {@code athr_} ID keyed by {@code subject}.
   */
  private JsonObject importDiscussionAuthor(ImportLine line) {
    String subject = line.authorId() != null ? "sso:" + line.authorId() : "email:" + sha256Hex(line.authorEmail().getAsString());
    String name = line.authorName().isEmpty() ? "Reader" : line.authorName();
    JsonObject existing = line.authorId() != null
        ? projectAuthors().get(line.authorId())
        : projectAuthors().values().stream().filter(candidate -> subject.equals(str(candidate, "subject"))).findFirst().orElse(null);
    if (existing != null) {
      existing.addProperty("subject", subject);
      existing.addProperty("name", name);
      if (!line.authorEmail().isJsonNull()) existing.add("email", line.authorEmail());
      existing.addProperty("lastSeenAt", Math.max(existing.get("lastSeenAt").getAsLong(), line.createdAt()));
      return existing;
    }
    String authorId = line.authorId() != null ? line.authorId() : createId("athr");
    touchAuthor(authorId, line.createdAt());
    JsonObject created = projectAuthors().get(authorId);
    created.addProperty("subject", subject);
    created.addProperty("name", name);
    created.add("email", line.authorEmail());
    return created;
  }

  /** A thread as the API returns it, with the posts readers can see counted. */
  private JsonObject toThread(JsonObject thread) {
    long count = 0;
    int[] buckets = new int[5];
    int ratingTotal = 0;
    int ratingSum = 0;
    for (JsonObject post : storage.posts.values()) {
      if (str(thread, "id").equals(str(post, "threadId")) && isVisibleStatus(str(post, "status"))) {
        count++;
        if ((!post.has("parentId") || post.get("parentId").isJsonNull()) && post.has("rating") && !post.get("rating").isJsonNull()) {
          int r = post.get("rating").getAsInt();
          if (r >= 1 && r <= 5) {
            buckets[r - 1]++;
            ratingTotal++;
            ratingSum += r;
          }
        }
      }
    }
    JsonObject counts = new JsonObject();
    for (int star = 1; star <= 5; star++) counts.addProperty(String.valueOf(star), buckets[star - 1]);
    JsonObject summary = new JsonObject();
    summary.addProperty("count", ratingTotal);
    summary.addProperty("average", ratingTotal > 0 ? Math.round(((double) ratingSum / ratingTotal) * 10.0) / 10.0 : 0.0);
    summary.add("counts", counts);
    JsonObject view = new JsonObject();
    for (String key : List.of("id", "projectId", "namespace", "key", "url", "title", "status", "visibility", "members", "premoderation")) view.add(key, thread.get(key));
    view.addProperty("postCount", count);
    view.add("ratingSummary", summary);
    view.add("createdAt", thread.get("createdAt"));
    view.add("lastPostAt", thread.get("lastPostAt"));
    view.add("revision", thread.get("revision"));
    return view;
  }

  /** A private thread's members: up to 100 author IDs, each listed once, and at least {@code min}. */
  private static JsonArray checkThreadMembers(JsonElement members, int min) throws Failure {
    if (!members.isJsonArray()) throw Failure.validation("validation/invalid-type", "members", members);
    JsonArray items = members.getAsJsonArray();
    Set<String> ids = new HashSet<>();
    for (int index = 0; index < items.size(); index++) ids.add(checkSourceId(items.get(index), "members." + index));
    if (items.size() < min) throw Failure.validation("validation/too-small", "members", members);
    if (items.size() > THREAD_MEMBERS_MAX) throw Failure.validation("validation/too-big", "members", members);
    if (ids.size() != items.size()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "members", members);
    return items.deepCopy();
  }

  /** POST /projects/:projectId/threads: a private thread has members, and a public one has none. */
  private JsonObject createThread(JsonObject body, long now) throws Failure {
    String namespace = body.has("namespace") ? checkString(body.get("namespace"), "namespace", 1, 64) : "default";
    String key = checkString(body.get("key"), "key", 1, THREAD_KEY_MAX_LENGTH);
    if (body.has("visibility")) checkEnum(body.get("visibility"), "visibility", THREAD_VISIBILITIES);
    String visibility = body.has("visibility") ? str(body, "visibility") : "public";
    JsonArray members = body.has("members") ? checkThreadMembers(body.get("members"), 1) : null;
    JsonElement title = body.has("title") ? checkThreadTitle(body.get("title"), "title") : JsonNull.INSTANCE;
    JsonElement url = body.has("url") ? checkHttpUrl(body.get("url"), "url") : JsonNull.INSTANCE;
    JsonElement premoderation = body.has("premoderation") ? body.get("premoderation") : JsonNull.INSTANCE;
    if (!premoderation.isJsonNull()) checkEnum(premoderation, "premoderation", DISCUSSION_PREMODERATIONS);
    rejectUnknownKeys(body, "", List.of("namespace", "key", "visibility", "members", "title", "url", "premoderation"));
    if (visibility.equals("private") != (members != null)) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "members", members);
    for (JsonObject existing : storage.threads.values())
      if (projectId.equals(str(existing, "projectId")) && namespace.equals(str(existing, "namespace")) && key.equals(str(existing, "key")))
        throw Failure.of(ErrorCodes.THREAD_ALREADY_EXISTS, Map.of("threadId", str(existing, "id")));
    JsonObject thread = new JsonObject();
    thread.addProperty("id", createId("thr"));
    thread.addProperty("projectId", projectId);
    thread.addProperty("namespace", namespace);
    thread.addProperty("key", key);
    thread.add("url", url);
    thread.add("title", title);
    thread.addProperty("status", "open");
    thread.addProperty("visibility", visibility);
    thread.add("members", members == null ? new JsonArray() : members);
    thread.add("premoderation", premoderation);
    thread.addProperty("createdAt", now);
    thread.add("lastPostAt", JsonNull.INSTANCE);
    thread.addProperty("revision", 1);
    storage.threads.put(str(thread, "id"), thread);
    return toThread(thread);
  }

  /** GET /projects/:projectId/threads: newest first, by {@code status}, {@code visibility}, {@code memberId} and {@code key}. */
  private JsonObject listThreads(JsonObject q) throws Failure {
    checkCursorQuery(q, List.of("status", "key", "keys", "namespace", "visibility", "memberId"));
    String namespace = q.has("namespace") ? checkString(q.get("namespace"), "namespace", 1, 64) : null;
    String status = q.has("status") ? q.get("status").getAsString() : null;
    if (status != null && !status.equals("open") && !status.equals("closed")) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "status", q.get("status"));
    String key = q.has("key") ? q.get("key").getAsString().strip() : null;
    if (key != null && key.isEmpty()) throw Failure.validation("validation/too-small", "key", new JsonPrimitive(key));
    List<String> keys = null;
    if (q.has("keys")) {
      String raw = q.get("keys").getAsString();
      String[] parts = raw.split(",", -1);
      if (parts.length == 0) throw Failure.validation("validation/too-small", "keys", q.get("keys"));
      if (parts.length > 50) throw Failure.validation("validation/too-big", "keys", q.get("keys"));
      keys = new ArrayList<>(parts.length);
      for (int i = 0; i < parts.length; i++) {
        keys.add(checkString(new JsonPrimitive(parts[i].strip()), "keys." + i, 1, THREAD_KEY_MAX_LENGTH));
      }
    }
    if (q.has("visibility")) checkEnum(q.get("visibility"), "visibility", THREAD_VISIBILITIES);
    String visibility = q.has("visibility") ? str(q, "visibility") : null;
    String memberId = q.has("memberId") ? checkSourceId(q.get("memberId"), "memberId") : null;
    List<String> finalKeys = keys;
    List<JsonObject> threads = storage.threads.values().stream()
        .filter(thread -> projectId.equals(str(thread, "projectId")) && (status == null || status.equals(str(thread, "status")))
            && (namespace == null || namespace.equals(str(thread, "namespace"))) && (key == null || key.equals(str(thread, "key")))
            && (visibility == null || visibility.equals(str(thread, "visibility")))
            && (memberId == null || thread.getAsJsonArray("members").contains(new JsonPrimitive(memberId)))
            && (finalKeys == null || finalKeys.contains(str(thread, "key")))).collect(Collectors.toList());
    List<String> sortedKeys = finalKeys == null ? List.of() : finalKeys.stream().sorted().toList();
    return newestFirst(threads, q, Json.write(Json.GSON.toJsonTree(List.of("threads", projectId, Objects.requireNonNullElse(status, ""), Objects.requireNonNullElse(namespace, ""), Objects.requireNonNullElse(key, ""), String.join(",", sortedKeys),
        Objects.requireNonNullElse(visibility, ""), Objects.requireNonNullElse(memberId, "")))),
        this::toThread);
  }

  /** DELETE /threads/:threadId: the thread goes, and its posts with it. */
  private JsonObject deleteThread(String threadId) throws Failure {
    discussionThread(threadId);
    storage.threads.remove(threadId);
    storage.posts.values().removeIf(post -> threadId.equals(str(post, "threadId")));
    return new JsonObject();
  }

  /** PATCH /threads/:threadId: each field given changes, and the revision moves on. */
  private JsonObject updateThread(String threadId, JsonObject body) throws Failure {
    rejectUnknownKeys(body, "", List.of("status", "premoderation", "title", "url", "members", "revision"));
    JsonElement status = body.get("status");
    if (status != null) checkEnum(status, "status", List.of("open", "closed"));
    JsonElement premoderation = body.get("premoderation");
    if (premoderation != null && !premoderation.isJsonNull()) checkEnum(premoderation, "premoderation", DISCUSSION_PREMODERATIONS);
    JsonElement title = body.has("title") ? checkThreadTitle(body.get("title"), "title") : null;
    JsonElement url = body.has("url") ? checkHttpUrl(body.get("url"), "url") : null;
    JsonArray members = body.has("members") ? checkThreadMembers(body.get("members"), 0) : null;
    Long revision = body.has("revision") ? checkInteger(body.get("revision"), "revision", 1, Long.MAX_VALUE) : null;
    JsonObject thread = discussionThread(threadId);
    if (members != null && !"private".equals(str(thread, "visibility"))) throw new Failure(ErrorCodes.THREAD_NOT_PRIVATE);
    if (revision != null && revision != thread.get("revision").getAsLong()) throw new Failure(ErrorCodes.THREAD_CHANGED);
    boolean hasChanges = status != null || premoderation != null || title != null || url != null || members != null;
    if (members != null) thread.add("members", members);
    if (status != null) thread.add("status", status);
    if (premoderation != null) thread.add("premoderation", premoderation);
    if (title != null) thread.add("title", title);
    if (url != null) thread.add("url", url);
    if (hasChanges) thread.addProperty("revision", thread.get("revision").getAsLong() + 1);
    return toThread(thread);
  }

  /** A post as the API returns it: its author from the unified author record, and its direct replies that readers can see counted. */
  private JsonObject toPost(JsonObject post) {
    JsonObject storedAuthor = projectAuthors().get(str(post, "authorId"));
    long replies = storage.posts.values().stream()
        .filter(reply -> str(post, "id").equals(str(reply, "parentId")) && isVisibleStatus(str(reply, "status"))).count();
    JsonObject view = new JsonObject();
    for (String key : List.of("id", "projectId", "threadId", "parentId", "depth")) view.add(key, post.get(key));
    JsonObject author = new JsonObject();
    author.add("authorId", post.get("authorId"));
    author.addProperty("name", storedAuthor == null || storedAuthor.get("name").isJsonNull() ? "" : str(storedAuthor, "name"));
    author.add("avatarUrl", JsonNull.INSTANCE);
    view.add("author", author);
    for (String key : List.of("body", "title", "rating", "verified", "status", "removedBy", "removal")) view.add(key, post.get(key));
    // The mock masks no words.
    for (String key : List.of("maskedBody", "maskedTitle")) view.add(key, JsonNull.INSTANCE);
    view.add("assetId", JsonNull.INSTANCE);
    view.add("attachments", new JsonArray());
    for (String key : List.of("featured", "likes")) view.add(key, post.get(key));
    view.addProperty("replyCount", replies);
    for (String key : List.of("source", "createdAt", "editedAt", "revision")) view.add(key, post.get(key));
    return view;
  }

  private static final Pattern THREAD_ID = Pattern.compile("thr_[0-9A-Za-z]{20}");

  /** GET /projects/:projectId/posts: newest first, in any status, by thread, author or status. */
  private JsonObject listPosts(JsonObject q) throws Failure {
    checkCursorQuery(q, List.of("threadId", "authorId", "status"));
    String threadId = str(q, "threadId");
    String authorId = q.has("authorId") ? checkString(q.get("authorId"), "authorId", 1, 256) : null;
    String status = str(q, "status");
    if (threadId != null && !THREAD_ID.matcher(threadId).matches()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, "threadId", q.get("threadId"));
    if (status != null) checkEnum(q.get("status"), "status", POST_STATUSES);
    List<JsonObject> posts = storage.posts.values().stream()
        .filter(post -> projectId.equals(str(post, "projectId")) && (threadId == null || threadId.equals(str(post, "threadId")))
            && (authorId == null || authorId.equals(str(post, "authorId"))) && (status == null || status.equals(str(post, "status"))))
        .collect(Collectors.toList());
    return newestFirst(posts, q, "posts:" + projectId + ":" + Objects.requireNonNullElse(threadId, "") + ":"
        + Objects.requireNonNullElse(authorId, "") + ":" + Objects.requireNonNullElse(status, ""), this::toPost);
  }

  /** PATCH /posts/:postId: {@code featured} features it. */
  private JsonObject updatePost(String postId, JsonObject body, long now) throws Failure {
    rejectUnknownKeys(body, "", List.of("featured", "revision"));
    JsonElement featured = body.get("featured");
    if (featured != null && !(featured.isJsonPrimitive() && featured.getAsJsonPrimitive().isBoolean()))
      throw Failure.validation("validation/invalid-type", "featured", featured);
    Long revision = body.has("revision") ? checkInteger(body.get("revision"), "revision", 1, Long.MAX_VALUE) : null;
    JsonObject post = discussionPost(postId);
    if (revision != null && revision != post.get("revision").getAsLong()) throw new Failure(ErrorCodes.POST_CHANGED);
    boolean wasFeatured = post.get("featured").getAsBoolean();
    if (featured != null && featured.getAsBoolean() && !isVisibleStatus(str(post, "status"))) throw new Failure(ErrorCodes.POST_NOT_VISIBLE);
    if (featured != null) {
      post.add("featured", featured);
      post.addProperty("revision", post.get("revision").getAsLong() + 1);
      post.addProperty("updatedAt", now);
    }
    boolean isFeatured = post.get("featured").getAsBoolean();
    if (isFeatured != wasFeatured) {
      JsonObject thread = storage.threads.get(str(post, "threadId"));
      recordEventWithResource(
          isFeatured ? "post.featured" : "post.unfeatured",
          "low",
          API_KEY_ACTOR,
          JsonNull.INSTANCE,
          List.of(
              EventFact.of("thread-namespace", thread == null ? "default" : str(thread, "namespace"), null),
              EventFact.of("thread-id", str(post, "threadId"), null),
              EventFact.of("thread-key", thread == null ? "" : str(thread, "key"), null),
              EventFact.of("post-id", str(post, "id"), null),
              EventFact.of("author-id", str(post, "authorId"), null)));
    }
    return toPost(post);
  }

  /**
   * POST /posts/:postId/decisions: the mock's posts are imported without an asset, so the decision is
   * kept on the post itself.
   */
  private JsonObject decidePost(String postId, JsonObject body, long now) throws Failure {
    Review sent = reviewOf(body, POST_DECISIONS);
    JsonObject post = discussionPost(postId);
    if ("deleted".equals(str(post, "status"))) throw new Failure(ErrorCodes.POST_NOT_FOUND);
    String status = switch (sent.decision()) {
      case "allowed" -> "published";
      case "limited" -> "limited";
      default -> "removed";
    };
    if (status.equals(str(post, "status"))) throw new Failure(ErrorCodes.ASSET_DECISION_UNCHANGED);
    post.addProperty("status", status);
    if (status.equals("removed")) {
      JsonObject removal = new JsonObject();
      removal.add("reason", nullable(sent.reason()));
      removal.add("categories", sent.categories());
      removal.addProperty("note", sent.note());
      post.addProperty("removedBy", "moderator");
      post.add("removal", removal);
    } else {
      post.add("removedBy", JsonNull.INSTANCE);
      post.add("removal", JsonNull.INSTANCE);
    }
    post.addProperty("revision", post.get("revision").getAsLong() + 1);
    post.addProperty("updatedAt", now);
    return toPost(post);
  }

  private JsonElement discussionRoute(String root, String method, String id, String suffix, JsonObject body, long now) throws Failure, IOException {
    switch (root + " " + method + " " + suffix) {
      case "threads GET ": return toThread(discussionThread(id));
      case "threads PATCH ": return updateThread(id, body);
      case "threads DELETE ": return deleteThread(id);
      case "posts GET ": return toPost(discussionPost(id));
      case "posts PATCH ": return updatePost(id, body, now);
      case "posts POST decisions": return decidePost(id, body, now);
      default: throw unsupported(method, "/" + root + "/" + id + "/" + suffix);
    }
  }

  // ------------------------------------------------------------------ Hash lists
  // Lists and entries live in memory for the mock's lifetime. Uploads aren't matched against them.

  private static final Pattern PDQ_HASH = Pattern.compile("[0-9a-f]{64}");

  private List<JsonObject> projectHashLists() {
    return storage.hashLists.values().stream().filter(l -> projectId.equals(str(l, "projectId"))).collect(Collectors.toList());
  }

  private JsonObject hashList(String id) throws Failure {
    JsonObject list = storage.hashLists.get(id);
    if (list == null || !projectId.equals(str(list, "projectId"))) throw new Failure(ErrorCodes.HASH_LIST_NOT_FOUND, "Hash list not found");
    return list;
  }

  private static String hashListAction(JsonObject body) {
    String action = str(body, "action");
    return "flag".equals(action) || "block".equals(action) ? action : null;
  }

  private JsonObject createHashList(JsonObject body, long now) throws Failure {
    String name = str(body, "name");
    String action = hashListAction(body);
    if (!isString(body.get("name"))) throw Failure.validation("validation/invalid-type", "name", body.get("name"));
    checkSaneName(body.get("name"), "name");
    if (action == null) throw Failure.validation("validation/invalid-value", "action", body.get("action"));
    JsonObject list = new JsonObject();
    list.addProperty("id", createId("hl"));
    list.addProperty("projectId", projectId);
    list.addProperty("name", name.trim());
    list.add("description", nullable(str(body, "description")));
    list.addProperty("action", action);
    list.addProperty("createdAt", now);
    list.addProperty("updatedAt", now);
    storage.hashLists.put(str(list, "id"), list);
    created = true;
    return list;
  }

  private JsonElement hashListRoute(String method, String id, String suffix, JsonObject q, JsonObject body, long now) throws Failure, IOException {
    JsonObject list = hashList(id);
    switch (method + " " + suffix) {
      case "GET ": return list;
      case "PATCH ": {
        if (body.has("name")) {
          if (!isString(body.get("name"))) throw Failure.validation("validation/invalid-type", "name", body.get("name"));
          checkSaneName(body.get("name"), "name");
        }
        if (str(body, "name") != null) list.addProperty("name", str(body, "name").trim());
        if (body.has("description")) list.add("description", nullable(str(body, "description")));
        if (hashListAction(body) != null) list.addProperty("action", hashListAction(body));
        list.addProperty("updatedAt", now);
        return list;
      }
      case "DELETE ":
        storage.hashLists.remove(id);
        storage.hashListEntries.values().removeIf(entry -> id.equals(str(entry, "hashListId")));
        return null;
      case "GET entries": {
        List<JsonObject> entries = storage.hashListEntries.values().stream().filter(entry -> id.equals(str(entry, "hashListId"))).collect(Collectors.toList());
        return page(entries, q, Json.write(new JsonPrimitive("hash-list-entries/" + id)), null);
      }
      case "POST entries": {
        String hash = str(body, "hash") == null ? null : str(body, "hash").trim().toLowerCase(Locale.ROOT);
        JsonElement rawQuality = body.get("quality");
        JsonElement quality = rawQuality != null && rawQuality.isJsonPrimitive() && rawQuality.getAsJsonPrimitive().isNumber() ? rawQuality : JsonNull.INSTANCE;
        String assetId = str(body, "assetId");
        if (hash != null && !PDQ_HASH.matcher(hash).matches()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, "hash", body.get("hash"));
        if ((hash == null) == (assetId == null)) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "", body);
        if (assetId != null) {
          JsonObject content = asset(assetId).getAsJsonObject("content");
          String perceptualHash = str(content, "perceptualHash");
          if (perceptualHash == null) throw new Failure(ErrorCodes.HASH_LIST_ASSET_NOT_HASHED, "This asset has no perceptual hash.");
          hash = perceptualHash;
          JsonElement hashQuality = content.get("perceptualHashQuality");
          quality = hashQuality == null ? JsonNull.INSTANCE : hashQuality;
        }
        if (!PDQ_HASH.matcher(hash).matches()) throw new Failure(ErrorCodes.UPLOAD_PAYLOAD_INVALID, "Use a PDQ hash of 64 hexadecimal characters");
        for (JsonObject existing : storage.hashListEntries.values())
          if (id.equals(str(existing, "hashListId")) && hash.equals(str(existing, "hash"))) return existing;
        JsonObject entry = new JsonObject();
        entry.addProperty("id", createId("hle"));
        entry.addProperty("projectId", projectId);
        entry.addProperty("hashListId", id);
        entry.addProperty("hash", hash);
        entry.add("quality", quality);
        entry.add("label", nullable(str(body, "label")));
        entry.add("assetId", nullable(assetId));
        entry.addProperty("createdAt", now);
        storage.hashListEntries.put(str(entry, "id"), entry);
        created = true;
        return entry;
      }
      default: throw unsupported(method, "/hash-lists/" + id + "/" + suffix);
    }
  }

  /** A JSON value with object keys sorted, so equal definitions compare equal. */
  private static String canonical(JsonElement value) {
    if (value == null || value.isJsonNull()) return "null";
    if (value.isJsonObject()) {
      TreeMap<String, JsonElement> sorted = new TreeMap<>(value.getAsJsonObject().asMap());
      return sorted.entrySet().stream().map(e -> Json.write(new JsonPrimitive(e.getKey())) + ":" + canonical(e.getValue())).collect(Collectors.joining(",", "{", "}"));
    }
    if (value.isJsonArray()) {
      List<String> items = new ArrayList<>();
      value.getAsJsonArray().forEach(item -> items.add(canonical(item)));
      return "[" + String.join(",", items) + "]";
    }
    return Json.write(value);
  }

  // ------------------------------------------------------------------ Configuration
  // Uploaders, project settings and metadata fields. Settings and fields share one revision.

  private final Map<String, JsonObject> configuredUploaders = new LinkedHashMap<>();
  private long settingsRevision = 1;
  private String projectAvatarUploaderId;
  private JsonObject projectSettingsValues = new JsonObject();
  private List<JsonObject> metadataFieldList = new ArrayList<>();

  /** The objects in {@code body[key]}, refused like the API's schema when there are none. */
  private static List<JsonObject> definitions(JsonObject body, String key) throws Failure {
    List<JsonObject> items = new ArrayList<>();
    JsonElement value = body.get(key);
    if (value != null && value.isJsonArray())
      for (JsonElement item : value.getAsJsonArray()) {
        if (!item.isJsonObject()) throw Failure.validation("validation/invalid-type", key + "." + items.size(), item);
        items.add(item.getAsJsonObject());
      }
    else throw Failure.validation("validation/invalid-type", key, value);
    if (items.isEmpty()) throw Failure.validation("validation/too-small", key, value);
    return items;
  }

  private static JsonElement orNull(JsonObject object, String key) {
    JsonElement value = object.get(key);
    return value == null ? JsonNull.INSTANCE : value.deepCopy();
  }

  private static JsonElement orDefault(JsonObject object, String key, JsonElement fallback) {
    JsonElement value = object.get(key);
    return value == null || value.isJsonNull() ? fallback : value.deepCopy();
  }

  /** An uploader's list without repeats, with null for an empty or missing one. */
  private static JsonElement distinctList(JsonElement value) {
    if (value == null || !value.isJsonArray() || value.getAsJsonArray().isEmpty()) return JsonNull.INSTANCE;
    JsonArray distinct = new JsonArray();
    new java.util.LinkedHashSet<>(value.getAsJsonArray().asList()).forEach(distinct::add);
    return distinct;
  }

  /** An uploader's settings by type as stored: without types that have none, and null when none are left. */
  private static JsonElement withoutEmptyTypes(JsonElement byType) {
    if (!(byType instanceof JsonObject types)) return byType;
    JsonObject kept = new JsonObject();
    types.entrySet().forEach(type -> {
      if (!(type.getValue() instanceof JsonObject settings && settings.size() == 0)) kept.add(type.getKey(), type.getValue());
    });
    return kept.size() == 0 ? JsonNull.INSTANCE : kept;
  }

  /** Whether a revision the caller sent, in a body or a query, is the given one. */
  private static boolean sameRevision(JsonElement sent, long current) {
    return sent.isJsonPrimitive() && sent.getAsString().equals(String.valueOf(current));
  }

  private static final List<String> UPLOADER_UPDATE_KEYS = List.of(
      "revision", "name", "access", "enabled", "allowedContentTypes", "maxSizeInBytes", "byType",
      "folderId", "policyId", "visibility", "processingOptions", "revealDecision",
      "allowOverwrite", "dailyUploadLimit");

  private static JsonObject normalizeUploaderValues(JsonObject definition, String prefix) throws Failure {
    checkProcessingOptions(definition.get("processingOptions"), prefix + "processingOptions");
    String key = str(definition, "key");
    if (!isString(definition.get("key"))) throw Failure.validation("validation/invalid-type", prefix + "key", definition.get("key"));
    if (key.isEmpty()) throw Failure.validation("validation/too-small", prefix + "key", definition.get("key"));
    String name = str(definition, "name");
    if (!isString(definition.get("name"))) throw Failure.validation("validation/invalid-type", prefix + "name", definition.get("name"));
    checkSaneName(definition.get("name"), prefix + "name");
    JsonObject values = new JsonObject();
    values.addProperty("key", key);
    values.addProperty("name", name);
    values.add("access", orDefault(definition, "access", new JsonPrimitive("token")));
    values.add("enabled", orDefault(definition, "enabled", new JsonPrimitive(true)));
    values.add("allowedContentTypes", distinctList(definition.get("allowedContentTypes")));
    values.add("maxSizeInBytes", orNull(definition, "maxSizeInBytes"));
    values.add("byType", withoutEmptyTypes(orNull(definition, "byType")));
    values.add("folderId", orNull(definition, "folderId"));
    values.add("policyId", orNull(definition, "policyId"));
    values.add("visibility", orDefault(definition, "visibility", new JsonPrimitive("private")));
    values.add("processingOptions", orNull(definition, "processingOptions"));
    values.add("revealDecision", orDefault(definition, "revealDecision", new JsonPrimitive(false)));
    values.add("allowOverwrite", orDefault(definition, "allowOverwrite", new JsonPrimitive(false)));
    values.add("dailyUploadLimit", orNull(definition, "dailyUploadLimit"));
    JsonElement limit = values.get("dailyUploadLimit");
    if ("anyone".equals(str(values, "access")) && (limit.isJsonNull() || limit.getAsDouble() == 0))
      throw new Failure(ErrorCodes.UPLOADER_DAILY_LIMIT_REQUIRED);
    return values;
  }

  private JsonObject buildUploaderRecord(JsonObject values, JsonObject existing, long now) {
    JsonObject uploader = new JsonObject();
    uploader.addProperty("id", existing == null ? createId("upl") : str(existing, "id"));
    uploader.addProperty("projectId", projectId);
    uploader.add("createdByUserId", JsonNull.INSTANCE);
    values.entrySet().forEach(entry -> uploader.add(entry.getKey(), entry.getValue()));
    uploader.addProperty("revision", existing == null ? 1 : existing.get("revision").getAsLong() + 1);
    uploader.addProperty("createdAt", existing == null ? now : existing.get("createdAt").getAsLong());
    uploader.addProperty("updatedAt", now);
    return uploader;
  }

  /**
   * Every uploader revision and its settings are checked before any is saved.
   */
  private JsonObject ensureUploaders(JsonObject body, long now) throws Failure {
    List<JsonObject> plans = new ArrayList<>();
    List<JsonObject> definitions = definitions(body, "uploaders");
    for (int index = 0; index < definitions.size(); index++) {
      JsonObject definition = definitions.get(index);
      String key = str(definition, "key");
      String prefix = "uploaders." + index + ".";
      JsonObject existing = key == null ? null : configuredUploaders.get(key);
      long current = existing == null ? 0 : existing.get("revision").getAsLong();
      JsonElement revision = definition.get("revision");
      if (revision != null && !sameRevision(revision, current)) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("key", key);
        details.put("revision", current);
        throw Failure.of(ErrorCodes.UPLOADER_REVISION_CONFLICT, details);
      }
      plans.add(normalizeUploaderValues(definition, prefix));
    }
    JsonArray saved = new JsonArray();
    for (JsonObject values : plans) {
      JsonObject existing = configuredUploaders.get(str(values, "key"));
      if (existing != null && values.keySet().stream().allMatch(field -> canonical(values.get(field)).equals(canonical(existing.get(field))))) {
        saved.add(existing);
        continue;
      }
      JsonObject uploader = buildUploaderRecord(values, existing, now);
      configuredUploaders.put(str(values, "key"), uploader);
      saved.add(uploader);
    }
    JsonObject response = new JsonObject();
    response.add("uploaders", saved);
    return response;
  }

  private JsonObject createUploader(JsonObject body, long now) throws Failure {
    if (body.has("revision")) throw Failure.unknownField("", "revision");
    JsonObject values = normalizeUploaderValues(body, "");
    String key = str(values, "key");
    if (configuredUploaders.containsKey(key))
      throw Failure.of(ErrorCodes.UPLOADER_KEY_TAKEN, Map.of("key", key));
    JsonObject uploader = buildUploaderRecord(values, null, now);
    configuredUploaders.put(key, uploader);
    return uploader;
  }

  private JsonObject updateUploader(String id, JsonObject body, long now) throws Failure {
    JsonObject existing = uploader(id);
    rejectUnknownKeys(body, "", UPLOADER_UPDATE_KEYS);
    JsonElement revision = body.get("revision");
    long current = existing.get("revision").getAsLong();
    if (revision != null && !revision.isJsonNull() && !sameRevision(revision, current)) {
      Map<String, Object> details = new LinkedHashMap<>();
      details.put("key", str(existing, "key"));
      details.put("revision", current);
      throw Failure.of(ErrorCodes.UPLOADER_REVISION_CONFLICT, details);
    }
    JsonObject merged = new JsonObject();
    for (String field : List.of("key", "name", "access", "enabled", "allowedContentTypes", "maxSizeInBytes", "byType",
        "folderId", "policyId", "visibility", "processingOptions", "revealDecision", "allowOverwrite", "dailyUploadLimit")) {
      merged.add(field, body.has(field) ? body.get(field).deepCopy() : existing.get(field).deepCopy());
    }
    JsonObject values = normalizeUploaderValues(merged, "");
    if (values.keySet().stream().allMatch(field -> canonical(values.get(field)).equals(canonical(existing.get(field)))))
      return existing;
    JsonObject updated = buildUploaderRecord(values, existing, now);
    configuredUploaders.put(str(updated, "key"), updated);
    return updated;
  }

  private JsonElement deleteUploader(String id) throws Failure {
    if (!configuredUploaders.values().removeIf(uploader -> id.equals(str(uploader, "id"))))
      throw new Failure(ErrorCodes.UPLOADER_NOT_FOUND, "Uploader not found");
    return null;
  }

  /**
   * GET /projects/:projectId/uploaders: oldest first unless sorted.
   */
  private JsonObject listUploaders(JsonObject q) throws Failure {
    List<JsonObject> items = new ArrayList<>(configuredUploaders.values());
    JsonArray scope = new JsonArray();
    scope.add("uploaders");
    scope.add(projectId);
    return page(items, q, Json.write(scope), clause("createdAt", "asc"));
  }

  /** The API's default author rule: off, with 3 strikes in 30 days watching an author for 7 days. */
  private static JsonObject defaultAuthorRules() {
    JsonObject rules = new JsonObject();
    rules.addProperty("enabled", false);
    rules.addProperty("strikes", 3);
    rules.addProperty("windowDays", 30);
    rules.addProperty("status", "watched");
    rules.addProperty("durationDays", 7);
    return rules;
  }

  /** The API's default bot and spam signals: velocity off, repetition on. */
  private static JsonObject defaultAuthorSignals() {
    JsonObject velocity = new JsonObject();
    velocity.addProperty("enabled", false);
    velocity.addProperty("uploads", 30);
    velocity.addProperty("windowMinutes", 10);
    velocity.addProperty("effect", "watch");
    velocity.addProperty("durationDays", 1);
    JsonObject repetition = new JsonObject();
    repetition.addProperty("enabled", true);
    repetition.addProperty("copies", 5);
    repetition.addProperty("windowHours", 24);
    repetition.addProperty("acrossAuthors", false);
    repetition.addProperty("effect", "watch");
    repetition.addProperty("durationDays", 7);
    JsonObject signals = new JsonObject();
    signals.add("velocity", velocity);
    signals.add("repetition", repetition);
    return signals;
  }

  /** {@code defaults} with a stored object setting merged onto them, or the defaults when none is stored. */
  private static JsonElement withDefaults(JsonObject defaults, JsonElement stored) {
    return stored instanceof JsonObject chosen ? mergePatch(defaults, chosen) : defaults;
  }

  private JsonObject toProjectSettings() {
    if (projectAvatarUploaderId == null) projectAvatarUploaderId = createId("upl");
    JsonObject settings = new JsonObject();
    settings.addProperty("retainContent", true);
    settings.addProperty("blockUnmoderatedAssets", true);
    settings.addProperty("trashRetentionDays", 30);
    settings.addProperty("storeSensitiveMetadata", false);
    settings.addProperty("streamingEnabled", false);
    settings.addProperty("streamingMaxResolution", "2160p");
    settings.addProperty("autoTaggingEnabled", false);
    settings.addProperty("aiMediaSearchEnabled", false);
    settings.add("remoteUrlRule", JsonNull.INSTANCE);
    settings.add("origins", new JsonArray());
    settings.add("defaultFolderId", JsonNull.INSTANCE);
    settings.addProperty("humanCheck", "invisible");
    settings.addProperty("nativeApps", false);
    settings.addProperty("allowUploadsFromAnyOrigin", false);
    projectSettingsValues.deepCopy().entrySet().forEach(entry -> settings.add(entry.getKey(), entry.getValue()));
    JsonObject humanReview = new JsonObject();
    humanReview.addProperty("allowedSamplePercent", 0);
    humanReview.addProperty("restrictedSamplePercent", 0);
    humanReview.addProperty("uncertaintyMarginPercent", 0);
    humanReview.addProperty("reviewMissingEvidence", false);
    if (projectSettingsValues.get("humanReview") instanceof JsonObject chosen)
      chosen.deepCopy().entrySet().forEach(entry -> humanReview.add(entry.getKey(), entry.getValue()));
    settings.add("humanReview", humanReview);
    // Like the API, which merges a patch onto the settings with their defaults: what is stored
    // changes the defaults member by member, at every level.
    settings.add("authorRules", withDefaults(defaultAuthorRules(), projectSettingsValues.get("authorRules")));
    settings.add("authorSignals", withDefaults(defaultAuthorSignals(), projectSettingsValues.get("authorSignals")));
    settings.add("discussions", withDefaults(defaultDiscussionSettings(), projectSettingsValues.get("discussions")));
    settings.add("theme", withDefaults(defaultSiteTheme(), projectSettingsValues.get("theme")));
    normalizePatchedProjectSettings(settings);
    JsonObject resource = new JsonObject();
    resource.addProperty("projectId", projectId);
    resource.addProperty("revision", settingsRevision);
    resource.add("settings", settings);
    resource.addProperty("avatarUploaderId", projectAvatarUploaderId);
    resource.add("attachmentUploaderId", JsonNull.INSTANCE);
    return resource;
  }

  private void checkSettingsRevision(JsonElement revision) throws Failure {
    if (revision != null && !revision.isJsonNull() && !sameRevision(revision, settingsRevision))
      throw new Failure(ErrorCodes.PROJECT_SETTINGS_REVISION_CONFLICT);
  }

  private void validateUnifiedSettingsFields(JsonObject settings, boolean allowMergePatchNulls) throws Failure {
    if (settings.has("origins")) {
      JsonElement origins = settings.get("origins");
      if (!(allowMergePatchNulls && origins.isJsonNull())) settings.add("origins", checkProjectOrigins(origins, "settings.origins"));
    }
    if (settings.has("defaultFolderId")) {
      checkProjectFolder(settings.get("defaultFolderId"), "settings.defaultFolderId");
    }
    if (settings.has("humanCheck")) {
      JsonElement hc = settings.get("humanCheck");
      if (!(allowMergePatchNulls && hc.isJsonNull())) checkEnum(hc, "settings.humanCheck", HUMAN_CHECK_MODES);
    }
    if (settings.has("streamingMaxResolution")) {
      JsonElement mr = settings.get("streamingMaxResolution");
      if (!(allowMergePatchNulls && mr.isJsonNull())) checkEnum(mr, "settings.streamingMaxResolution", STREAM_MAX_RESOLUTIONS);
    }
    if (settings.has("nativeApps")) {
      JsonElement na = settings.get("nativeApps");
      if (!(allowMergePatchNulls && na.isJsonNull()) && !(na instanceof JsonPrimitive p && p.isBoolean()))
        throw Failure.validation("validation/invalid-type", "settings.nativeApps", na);
    }
    if (settings.has("allowUploadsFromAnyOrigin")) {
      JsonElement na = settings.get("allowUploadsFromAnyOrigin");
      if (!(allowMergePatchNulls && na.isJsonNull()) && !(na instanceof JsonPrimitive p && p.isBoolean()))
        throw Failure.validation("validation/invalid-type", "settings.allowUploadsFromAnyOrigin", na);
    }
    if (settings.has("discussions")) {
      JsonObject checked = checkDiscussionSettings(settings.get("discussions"), "settings.discussions", allowMergePatchNulls);
      if (checked != null) settings.add("discussions", checked);
    }
    if (settings.has("theme")) {
      JsonObject checked = checkSiteTheme(settings.get("theme"), "settings.theme", allowMergePatchNulls);
      if (checked != null) settings.add("theme", checked);
    }
  }

  private static void normalizePatchedProjectSettings(JsonObject settings) {
    if (settings.get("discussions") instanceof JsonObject disc && (!disc.has("closeAfterDays") || disc.get("closeAfterDays") == null))
      disc.add("closeAfterDays", JsonNull.INSTANCE);
    if (settings.get("theme") instanceof JsonObject theme) {
      for (String key : List.of("radius", "fontFamily"))
        if (!theme.has(key) || theme.get(key) == null) theme.add(key, JsonNull.INSTANCE);
      for (String scheme : List.of("light", "dark")) {
        if (theme.get(scheme) instanceof JsonObject palette) {
          for (String color : SITE_THEME_COLORS)
            if (!palette.has(color) || palette.get(color) == null) palette.add(color, JsonNull.INSTANCE);
        }
      }
    }
  }

  /** Replaces the settings: those left out return to their defaults. Only a real change takes a new revision. */
  private JsonObject replaceProjectSettings(JsonObject body) throws Failure {
    checkSettingsRevision(body.get("revision"));
    if (!(body.get("settings") instanceof JsonObject raw)) throw Failure.validation("validation/invalid-type", "settings", body.get("settings"));
    JsonObject settings = raw.deepCopy();
    normalizePatchedProjectSettings(settings);
    validateUnifiedSettingsFields(settings, false);
    String before = canonical(toProjectSettings().get("settings"));
    JsonObject previous = projectSettingsValues;
    projectSettingsValues = settings;
    if (canonical(toProjectSettings().get("settings")).equals(before)) projectSettingsValues = previous;
    else settingsRevision += 1;
    return toProjectSettings();
  }

  private JsonObject toProjectUsage(JsonObject q) throws Failure {
    rejectUnknownKeys(q, "", List.of("period"));
    String periodKind = "month";
    if (q.has("period")) {
      checkEnum(q.get("period"), "period", USAGE_PERIODS);
      periodKind = q.get("period").getAsString();
    }
    long now = now();
    java.time.ZonedDateTime current = java.time.Instant.ofEpochMilli(now).atZone(java.time.ZoneOffset.UTC);
    long startMs;
    long endMs;
    if ("year".equals(periodKind)) {
      int prevYear = current.getYear() - 1;
      int day = Math.min(current.getDayOfMonth(), java.time.YearMonth.of(prevYear, current.getMonth()).lengthOfMonth());
      startMs = java.time.ZonedDateTime.of(prevYear, current.getMonthValue(), day, 0, 0, 0, 0, java.time.ZoneOffset.UTC).toInstant().toEpochMilli();
      endMs = now;
    } else {
      java.time.ZonedDateTime monthStart = current.withDayOfMonth(1).truncatedTo(java.time.temporal.ChronoUnit.DAYS);
      startMs = monthStart.toInstant().toEpochMilli();
      endMs = monthStart.plusMonths(1).toInstant().toEpochMilli() - 1;
    }
    String today = current.toLocalDate().toString();
    long imageCount = 0;
    long textCount = 0;
    for (JsonObject asset : projectAssets()) {
      String type = str(asset, "type");
      if ("image".equals(type)) imageCount++;
      else if ("plaintext-document".equals(type)) textCount++;
    }
    JsonArray meters = new JsonArray();
    for (String name : List.of("asset_search", "asset_media_search_indexing", "asset_storage_mb_hours", "asset_read",
        "image_transformed", "website_ingestion", "text_classification_tokens", "image_classification",
        "ocr_classification", "stream_encoding_minutes")) {
      long quantity = "image_classification".equals(name) ? imageCount : "text_classification_tokens".equals(name) ? textCount : 0;
      JsonObject m = new JsonObject();
      m.addProperty("meter", name);
      m.addProperty("quantity", quantity);
      JsonArray daily = new JsonArray();
      if (quantity > 0) {
        JsonObject point = new JsonObject();
        point.addProperty("date", today);
        point.addProperty("quantity", quantity);
        daily.add(point);
      }
      m.add("daily", daily);
      meters.add(m);
    }
    JsonObject period = new JsonObject();
    period.addProperty("kind", periodKind);
    period.addProperty("start", startMs);
    period.addProperty("end", endMs);
    JsonObject usage = new JsonObject();
    usage.addProperty("projectId", projectId);
    usage.add("period", period);
    usage.addProperty("updatedAt", now);
    usage.add("meters", meters);
    return usage;
  }

  /**
   * Applies a JSON Merge Patch to the settings, as {@code PATCH /settings} does: only the settings
   * it sends change, and null returns one to its default. Only a real change takes a new revision.
   */
  private JsonObject patchProjectSettings(JsonObject body) throws Failure {
    checkSettingsRevision(body.get("revision"));
    if (!(body.get("settings") instanceof JsonObject raw)) throw Failure.validation("validation/invalid-type", "settings", body.get("settings"));
    JsonObject patch = raw.deepCopy();
    validateUnifiedSettingsFields(patch, true);
    JsonElement merged = mergePatch(toProjectSettings().getAsJsonObject("settings"), patch);
    if (merged instanceof JsonObject mergedObj) normalizePatchedProjectSettings(mergedObj);
    JsonObject replaced = new JsonObject();
    if (body.has("revision")) replaced.add("revision", body.get("revision").deepCopy());
    replaced.add("settings", merged);
    return replaceProjectSettings(replaced);
  }

  /** {@code target} with {@code patch} applied as RFC 7396 describes, leaving both unchanged. */
  static JsonElement mergePatch(JsonElement target, JsonElement patch) {
    if (!(patch instanceof JsonObject members)) return patch == null ? JsonNull.INSTANCE : patch.deepCopy();
    JsonObject result = target instanceof JsonObject object ? object.deepCopy() : new JsonObject();
    for (Map.Entry<String, JsonElement> member : members.entrySet()) {
      if (member.getValue().isJsonNull()) result.remove(member.getKey());
      else result.add(member.getKey(), mergePatch(result.get(member.getKey()), member.getValue()));
    }
    return result;
  }

  private static final Pattern METADATA_FIELD_ID = Pattern.compile("^[a-zA-Z][a-zA-Z0-9._-]*$");
  private static final List<String> METADATA_FIELD_TYPES = List.of("string", "number", "boolean", "date", "url", "select");
  private static final List<String> METADATA_FIELD_ICONS = List.of("tag", "hash", "user", "folder", "layers", "photo", "link");

  private static JsonObject normalizeMetadataField(JsonObject raw, String prefix) throws Failure {
    String id = checkString(raw.get("id"), prefix + "id", 1, 128);
    if (!METADATA_FIELD_ID.matcher(id).matches()) throw Failure.validation("validation/invalid-format", prefix + "id", raw.get("id"));
    String title = checkString(raw.get("title"), prefix + "title", 1, 100);
    JsonElement rawDesc = raw.get("description");
    String description = rawDesc == null || rawDesc.isJsonNull() ? null : checkString(rawDesc, prefix + "description", 0, 500);
    checkEnum(raw.get("type"), prefix + "type", METADATA_FIELD_TYPES);
    JsonElement rawAllowed = raw.get("allowedValues");
    JsonArray allowedValues = rawAllowed == null || rawAllowed.isJsonNull() ? null : checkAllowedValues(rawAllowed, prefix + "allowedValues");
    JsonElement rawIcon = raw.get("icon");
    String icon = rawIcon == null || rawIcon.isJsonNull() ? "tag" : str(raw, "icon");
    checkEnum(new JsonPrimitive(icon == null ? "" : icon), prefix + "icon", METADATA_FIELD_ICONS);
    JsonElement rawColor = raw.get("color");
    String color;
    if (rawColor == null || rawColor.isJsonNull()) {
      color = "#64748b";
    } else {
      if (!isString(rawColor)) throw Failure.validation("validation/invalid-type", prefix + "color", rawColor);
      color = rawColor.getAsString();
      if (!HEX_COLOR.matcher(color).matches()) throw Failure.validation("validation/invalid-format", prefix + "color", rawColor);
    }
    // Only a `select` field lists its allowed values, and it must.
    if ("select".equals(str(raw, "type")) != (allowedValues != null))
      throw Failure.validation("validation/invalid-value", prefix + "allowedValues", allowedValues);
    JsonObject normalized = new JsonObject();
    normalized.addProperty("id", id);
    normalized.addProperty("title", title);
    if (description != null) normalized.addProperty("description", description);
    normalized.addProperty("type", str(raw, "type"));
    if (allowedValues != null) normalized.add("allowedValues", allowedValues);
    normalized.addProperty("icon", icon);
    normalized.addProperty("color", color);
    return normalized;
  }

  /** The values a {@code select} metadata field takes: 1 to 100, each once. */
  private static JsonArray checkAllowedValues(JsonElement value, String path) throws Failure {
    if (!value.isJsonArray()) throw Failure.validation("validation/invalid-type", path, value);
    JsonArray values = new JsonArray();
    Set<String> seen = new HashSet<>();
    for (JsonElement item : value.getAsJsonArray()) {
      String text = checkString(item, path + "." + values.size(), 1, 100);
      values.add(text);
      seen.add(text);
    }
    if (values.isEmpty()) throw Failure.validation("validation/too-small", path, values);
    if (values.size() > 100) throw Failure.validation("validation/too-big", path, values);
    if (seen.size() != values.size()) throw Failure.validation("validation/invalid-value", path, values);
    return values;
  }

  private JsonObject toMetadataFields() {
    JsonArray fields = new JsonArray();
    metadataFieldList.forEach(field -> fields.add(field.deepCopy()));
    JsonObject resource = new JsonObject();
    resource.addProperty("projectId", projectId);
    resource.addProperty("revision", settingsRevision);
    resource.add("fields", fields);
    return resource;
  }

  private JsonObject getMetadataField(String fieldId) throws Failure {
    return metadataFieldList.stream().filter(f -> fieldId.equals(str(f, "id"))).findFirst()
        .map(JsonObject::deepCopy)
        .orElseThrow(() -> Failure.of(ErrorCodes.METADATA_FIELD_NOT_FOUND, Map.of("fieldId", fieldId)));
  }

  private JsonObject createMetadataField(JsonObject body) throws Failure {
    rejectUnknownKeys(body, "", List.of("revision", "id", "title", "description", "type", "allowedValues", "icon", "color"));
    checkSettingsRevision(body.get("revision"));
    JsonObject created = normalizeMetadataField(body, "");
    String id = str(created, "id");
    if (metadataFieldList.stream().anyMatch(f -> id.equals(str(f, "id"))))
      throw Failure.of(ErrorCodes.METADATA_FIELD_ALREADY_EXISTS, Map.of("fieldId", id));
    metadataFieldList.add(created);
    settingsRevision += 1;
    return created.deepCopy();
  }

  private JsonObject updateMetadataField(String fieldId, JsonObject body) throws Failure {
    rejectUnknownKeys(body, "", List.of("revision", "title", "description", "type", "allowedValues", "icon", "color"));
    int index = -1;
    for (int i = 0; i < metadataFieldList.size(); i++) {
      if (fieldId.equals(str(metadataFieldList.get(i), "id"))) { index = i; break; }
    }
    if (index < 0) throw Failure.of(ErrorCodes.METADATA_FIELD_NOT_FOUND, Map.of("fieldId", fieldId));
    checkSettingsRevision(body.get("revision"));
    JsonObject existing = metadataFieldList.get(index);
    JsonObject draft = existing.deepCopy();
    // A field that stops being a `select` loses its list.
    if (!"select".equals(str(body.has("type") ? body : existing, "type"))) draft.remove("allowedValues");
    for (String key : List.of("title", "type", "allowedValues", "icon", "color")) {
      if (body.has(key)) draft.add(key, body.get(key).deepCopy());
    }
    if (body.has("description")) {
      if (body.get("description").isJsonNull()) draft.remove("description");
      else draft.add("description", body.get("description").deepCopy());
    }
    JsonObject merged = normalizeMetadataField(draft, "");
    if (!canonical(merged).equals(canonical(existing))) {
      metadataFieldList.set(index, merged);
      settingsRevision += 1;
    }
    return merged.deepCopy();
  }

  /** Creates or replaces fields by ID, keeping the others in order. */
  private JsonObject ensureMetadataFields(JsonObject body) throws Failure {
    checkSettingsRevision(body.get("revision"));
    List<JsonObject> rawFields = definitions(body, "fields");
    List<JsonObject> fields = new ArrayList<>();
    for (int index = 0; index < rawFields.size(); index++) {
      fields.add(normalizeMetadataField(rawFields.get(index), "fields." + index + "."));
    }
    Map<String, JsonObject> byId = new HashMap<>();
    fields.forEach(field -> byId.put(str(field, "id"), field));
    Set<String> known = new HashSet<>();
    List<JsonObject> merged = new ArrayList<>();
    for (JsonObject field : metadataFieldList) {
      known.add(str(field, "id"));
      merged.add(byId.getOrDefault(str(field, "id"), field));
    }
    for (JsonObject field : fields) if (!known.contains(str(field, "id"))) merged.add(field);
    JsonArray before = new JsonArray(), after = new JsonArray();
    metadataFieldList.forEach(before::add);
    merged.forEach(after::add);
    if (!canonical(after).equals(canonical(before))) {
      metadataFieldList = merged;
      settingsRevision += 1;
    }
    return toMetadataFields();
  }

  private JsonObject deleteMetadataField(String fieldId, JsonObject q) throws Failure {
    // Like the API's query schema, which reads revision with z.coerce.number().
    coercedWhole(q.get("revision"), "revision", 1, Long.MAX_VALUE);
    if (metadataFieldList.stream().noneMatch(field -> fieldId.equals(str(field, "id")))) {
      Map<String, Object> details = new LinkedHashMap<>();
      details.put("fieldId", fieldId);
      throw Failure.of(ErrorCodes.METADATA_FIELD_NOT_FOUND, details);
    }
    checkSettingsRevision(q.get("revision"));
    metadataFieldList.removeIf(field -> fieldId.equals(str(field, "id")));
    settingsRevision += 1;
    return toMetadataFields();
  }

  // ------------------------------------------------------------------ Policies
  // The project starts on the organisation's own General preset policy, following automatic
  // updates. The mock's presets have one release, version 1, with mockPresetSettings().

  /** The built-in presets the mock knows, by display name. */
  private static final Map<String, String> PRESET_NAMES = Map.of("general-community", "General",
      "children-platform", "Kids", "education-support", "Learning and support", "wholesome-community", "Teen-safe",
      "dating-app", "Dating");

  /**
   * Stored policies in the API's shape, without {@code projectIds}, with {@code preset} as {@code
   * {id, version, own}} and {@code followsPreset}: whether the organisation's own preset policy
   * follows its preset (mode {@code live}).
   */
  private final Map<String, JsonObject> policies = new LinkedHashMap<>();
  /** Each policy's reset baseline: the settings of its preset version. */
  private final Map<String, JsonObject> policyBaselines = new HashMap<>();
  private String projectPolicyId;

  /** The project's policy, after creating the organisation's own General policy on first use. */
  private String ensurePolicies() {
    if (projectPolicyId == null)
      projectPolicyId = str(newPolicy("General", "", mockPresetSettings(), true, "general-community", true, now()), "id");
    return projectPolicyId;
  }

  /**
   * The settings of the mock's presets: every category with its default action ({@code allow} for
   * personal information and profanity, {@code block} otherwise) and no rules. The mock holds no
   * built-in preset settings, and uploads are never decided by a policy.
   */
  private static JsonObject mockPresetSettings() {
    JsonObject categories = new JsonObject();
    for (String category : MockClassification.CATEGORIES) {
      JsonObject settings = new JsonObject();
      settings.addProperty("action", List.of("personal-information", "profanity").contains(category) ? "allow" : "block");
      settings.add("allowances", new JsonArray());
      settings.add("restrictions", new JsonArray());
      categories.add(category, settings);
    }
    JsonObject settings = new JsonObject();
    settings.add("categorySettings", categories);
    return settings;
  }

  /**
   * Refuses settings the API refuses (MODERATION_POLICY_SETTINGS_SCHEMA): every category, each with
   * an {@code action} and its {@code allowances} and {@code restrictions} lists, and no others.
   * Like the API, settings without {@code ai-safety} allow it.
   */
  private static void checkPolicySettings(JsonElement settings) throws Failure {
    if (settings == null || !settings.isJsonObject()) throw Failure.validation("validation/invalid-type", "settings", settings);
    JsonElement categories = settings.getAsJsonObject().get("categorySettings");
    if (categories == null || !categories.isJsonObject()) throw Failure.validation("validation/invalid-type", "settings.categorySettings", categories);
    JsonObject byCategory = categories.getAsJsonObject();
    if (!byCategory.has("ai-safety")) {
      JsonObject allowed = new JsonObject();
      allowed.addProperty("action", "allow");
      allowed.add("allowances", new JsonArray());
      allowed.add("restrictions", new JsonArray());
      byCategory.add("ai-safety", allowed);
    }
    for (String category : MockClassification.CATEGORIES) {
      String path = "settings.categorySettings." + category;
      JsonElement value = byCategory.get(category);
      if (value == null || !value.isJsonObject()) throw Failure.validation("validation/invalid-type", path, value);
      for (String key : List.of("allowances", "restrictions")) {
        JsonElement rules = value.getAsJsonObject().get(key);
        if (rules == null || !rules.isJsonArray()) throw Failure.validation("validation/invalid-type", path + "." + key, rules);
      }
      JsonElement action = value.getAsJsonObject().get("action");
      if (action == null || !action.isJsonPrimitive() || !action.getAsJsonPrimitive().isString())
        throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, path + ".action", action);
    }
    for (String key : byCategory.keySet())
      if (!MockClassification.CATEGORIES.contains(key)) throw Failure.unknownField("settings.categorySettings", key);
  }

  private JsonObject newPolicy(String name, String description, JsonObject settings, boolean followsPreset,
      String presetId, boolean presetOwn, long now) {
    JsonObject policy = new JsonObject();
    policy.addProperty("id", createId("pol"));
    policy.addProperty("name", name);
    policy.addProperty("description", description);
    policy.add("settings", settings);
    policy.addProperty("revision", 1);
    policy.addProperty("followsPreset", followsPreset);
    if (presetId == null) policy.add("preset", JsonNull.INSTANCE);
    else {
      JsonObject preset = new JsonObject();
      preset.addProperty("id", presetId);
      preset.addProperty("version", 1);
      preset.addProperty("own", presetOwn);
      policy.add("preset", preset);
    }
    policy.addProperty("createdAt", now);
    policy.addProperty("updatedAt", now);
    policies.put(str(policy, "id"), policy);
    policyBaselines.put(str(policy, "id"), settings.deepCopy());
    return policy;
  }

  /** A stored policy as the API shows it, its preset's {@code mode} derived. */
  private JsonObject toPolicy(JsonObject stored) {
    JsonObject policy = new JsonObject();
    for (String key : List.of("id", "name", "description", "settings", "revision")) policy.add(key, stored.get(key).deepCopy());
    JsonElement preset = stored.get("preset");
    if (preset.isJsonObject()) {
      JsonObject shown = new JsonObject();
      shown.add("id", preset.getAsJsonObject().get("id"));
      shown.add("version", preset.getAsJsonObject().get("version"));
      shown.addProperty("latestVersion", 1);
      shown.addProperty("mode", bool(preset.getAsJsonObject(), "own") ? bool(stored, "followsPreset") ? "live" : "pinned" : "copy");
      policy.add("preset", shown);
    } else policy.add("preset", JsonNull.INSTANCE);
    JsonArray projectIds = new JsonArray();
    if (str(stored, "id").equals(projectPolicyId)) projectIds.add(projectId);
    policy.add("projectIds", projectIds);
    policy.add("createdAt", stored.get("createdAt"));
    policy.add("updatedAt", stored.get("updatedAt"));
    return policy;
  }

  private JsonObject policy(String id) throws Failure {
    ensurePolicies();
    JsonObject policy = policies.get(id);
    if (policy == null) throw new Failure(ErrorCodes.POLICY_NOT_FOUND, "Policy not found");
    return policy;
  }

  /** A page of the organisation's policies, oldest first unless {@code sort} says otherwise. */
  private JsonObject listPolicies(JsonObject q) throws Failure {
    ensurePolicies();
    List<JsonObject> items = new ArrayList<>();
    for (JsonObject policy : policies.values()) items.add(toPolicy(policy));
    return page(items, q, Json.write(new JsonPrimitive("policies/" + projectId)), clause("createdAt", "asc"));
  }

  private JsonObject createPolicy(JsonObject body, long now) throws Failure {
    ensurePolicies();
    String name = str(body, "name"), preset = str(body, "presetId");
    JsonElement settings = body.get("settings");
    boolean hasSettings = settings != null && !settings.isJsonNull();
    // Like the API's schema: each field, then that it has settings or presetId, and a name with settings.
    if (body.has("name") && !isString(body.get("name"))) throw Failure.validation("validation/invalid-type", "name", body.get("name"));
    if (name != null && name.isBlank()) throw Failure.validation("validation/too-small", "name", body.get("name"));
    if (preset != null && !PRESET_NAMES.containsKey(preset)) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "presetId", body.get("presetId"));
    if (hasSettings) checkPolicySettings(settings);
    if (hasSettings == (preset != null)) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "settings", body.get("settings"));
    if (preset == null && name == null) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "name", null);
    String description = str(body, "description");
    JsonObject policy = newPolicy(name != null && !name.isBlank() ? name.trim() : PRESET_NAMES.get(preset),
        description == null ? "" : description, preset != null ? mockPresetSettings() : settings.getAsJsonObject().deepCopy(),
        false, preset, false, now);
    created = true;
    return toPolicy(policy);
  }

  /** Saves the changes under the next revision, once {@code revision} is the current one. */
  private JsonObject savePolicy(JsonObject policy, JsonObject body, long now, java.util.function.Consumer<JsonObject> change) throws Failure {
    JsonElement revision = body.get("revision");
    long current = policy.get("revision").getAsLong();
    if (revision == null || !revision.isJsonPrimitive() || !revision.getAsJsonPrimitive().isNumber() || revision.getAsDouble() != current)
      throw new Failure(ErrorCodes.POLICY_REVISION_CONFLICT, "The policy changed");
    change.accept(policy);
    policy.addProperty("revision", current + 1);
    policy.addProperty("updatedAt", now);
    return toPolicy(policy);
  }

  private JsonElement policyRoute(String method, String id, String action, JsonObject body, long now) throws Failure, IOException {
    JsonObject policy = policy(id);
    JsonObject preset = policy.get("preset").isJsonObject() ? policy.getAsJsonObject("preset") : null;
    switch (method + " " + action) {
      case "GET ": return toPolicy(policy);
      case "PATCH ":
        // The settings are a JSON Merge Patch; the patched settings are checked whole.
        JsonElement patched = body.has("settings") && !body.get("settings").isJsonNull()
            ? mergePatch(policy.get("settings"), body.get("settings")) : null;
        if (patched != null) checkPolicySettings(patched);
        return savePolicy(policy, body, now, saved -> {
          if (str(body, "name") != null) saved.addProperty("name", str(body, "name").trim());
          if (str(body, "description") != null) saved.addProperty("description", str(body, "description"));
          if (patched != null) saved.add("settings", patched);
          // Saving a live policy pins it.
          saved.addProperty("followsPreset", false);
        });
      case "DELETE ":
        if (id.equals(projectPolicyId)) throw new Failure(ErrorCodes.POLICY_IN_USE, "Projects still use this policy");
        policies.remove(id);
        policyBaselines.remove(id);
        return null;
      case "POST reset":
      case "POST upgrade":
        // Only a pinned or copied policy has a preset release to reset to or upgrade from.
        if (preset == null || bool(policy, "followsPreset")) throw new Failure(ErrorCodes.POLICY_NO_PRESET, "This policy has no preset baseline");
        if (!presetVersionIs(body, preset.get("version").getAsLong()))
          throw new Failure(ErrorCodes.POLICY_PRESET_VERSION_CONFLICT, "The preset changed");
        // The mock's presets have one release, so an upgrade never has a newer one to apply.
        if (action.equals("upgrade"))
          throw new Failure(ErrorCodes.POLICY_PRESET_UPDATE_UNAVAILABLE, "Only an unchanged policy at an older preset release can be upgraded");
        return savePolicy(policy, body, now, saved -> saved.add("settings", policyBaselines.get(id).deepCopy()));
      case "PUT automatic-updates": {
        boolean enabled = bool(body, "enabled");
        if (preset == null || !bool(preset, "own") || bool(policy, "followsPreset") == enabled)
          throw new Failure(ErrorCodes.POLICY_AUTOMATIC_UPDATES_UNAVAILABLE, "Automatic updates can't be switched this way for this policy");
        JsonElement revision = body.get("revision");
        if (revision == null || !revision.isJsonPrimitive() || !revision.getAsJsonPrimitive().isNumber() || revision.getAsDouble() != policy.get("revision").getAsLong())
          throw new Failure(ErrorCodes.POLICY_REVISION_CONFLICT, "The policy changed");
        if (!presetVersionIs(body, 1)) throw new Failure(ErrorCodes.POLICY_PRESET_VERSION_CONFLICT, "The preset changed");
        return savePolicy(policy, body, now, saved -> {
          saved.addProperty("followsPreset", enabled);
          if (enabled) {
            saved.addProperty("name", PRESET_NAMES.get(str(preset, "id")));
            saved.addProperty("description", "");
            saved.add("settings", policyBaselines.get(id).deepCopy());
          }
        });
      }
      default: throw unsupported(method, "/policies/" + id + (action.isEmpty() ? "" : "/" + action));
    }
  }

  private static boolean presetVersionIs(JsonObject body, long version) {
    JsonElement value = body.get("presetVersion");
    return value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isNumber() && value.getAsDouble() == version;
  }

  private JsonObject assignPolicy(JsonObject body) throws Failure {
    JsonObject policy = policy(String.valueOf(str(body, "policyId")));
    projectPolicyId = str(policy, "id");
    return toPolicy(policy);
  }

  // ------------------------------------------------------------------ Lenses

  /** The lens fields a definition sets. */
  private static final List<String> LENS_FIELDS = List.of("name", "description", "type", "active", "renderOnUpload", "transform");

  /**
   * Saves each definition in order, like the API: a new identifier creates a lens, an unchanged
   * definition returns the stored lens and a changed one updates it in place.
   */
  private JsonObject putLenses(JsonObject body) throws Failure {
    JsonElement definitions = body.get("lenses");
    if (definitions == null || !definitions.isJsonArray()) throw Failure.validation("validation/invalid-type", "lenses", definitions);
    if (definitions.getAsJsonArray().isEmpty()) throw Failure.validation("validation/too-small", "lenses", definitions);
    for (int index = 0; index < definitions.getAsJsonArray().size(); index++) {
      JsonElement definition = definitions.getAsJsonArray().get(index);
      if (!definition.isJsonObject()) throw Failure.validation("validation/invalid-type", "lenses." + index, definition);
      checkLensIdentifier(definition.getAsJsonObject(), "lenses." + index + ".");
      checkLensTransform(definition.getAsJsonObject(), "lenses." + index + ".");
    }
    JsonArray result = new JsonArray();
    for (JsonElement element : definitions.getAsJsonArray()) result.add(ensureLens(element.getAsJsonObject()));
    JsonObject answer = new JsonObject();
    answer.add("lenses", result);
    return answer;
  }

  private JsonObject ensureLens(JsonObject definition) {
    JsonObject existing = lenses.get(str(definition, "identifier"));
    if (existing == null) return saveNewLens(definition);
    JsonObject wanted = withLensDefaults(definition);
    // Left out, the lens keeps the setting it has.
    if (!wanted.has("renderOnUpload")) wanted.add("renderOnUpload", existing.get("renderOnUpload"));
    boolean same = LENS_FIELDS.stream().allMatch(key -> canonical(existing.get(key)).equals(canonical(wanted.get(key))));
    if (same) return existing;
    JsonObject lens = existing.deepCopy();
    wanted.entrySet().forEach(e -> lens.add(e.getKey(), e.getValue().deepCopy()));
    lens.addProperty("updatedAt", now());
    lenses.put(str(lens, "identifier"), lens);
    return lens;
  }

  /** Like the API, a definition without {@code active} is an active lens. */
  private static JsonObject withLensDefaults(JsonObject definition) {
    JsonObject filled = definition.deepCopy();
    if (!filled.has("active") || filled.get("active").isJsonNull()) filled.addProperty("active", true);
    return filled;
  }

  private JsonObject saveNewLens(JsonObject definition) {
    JsonObject lens = new JsonObject();
    lens.addProperty("id", createId("lens"));
    lens.addProperty("projectId", projectId);
    lens.addProperty("renderOnUpload", false);
    withLensDefaults(definition).entrySet().forEach(e -> lens.add(e.getKey(), e.getValue().deepCopy()));
    long now = now();
    lens.addProperty("createdAt", now);
    lens.addProperty("updatedAt", now);
    lenses.put(str(lens, "identifier"), lens);
    return lens;
  }

  /** POST /projects/:id/lenses: a new lens, whose identifier must be new to the project. */
  private JsonObject createLens(JsonObject body) throws Failure {
    checkLensIdentifier(body, "");
    checkLensTransform(body, "");
    String identifier = str(body, "identifier");
    if (lenses.containsKey(identifier)) throw Failure.of(ErrorCodes.LENS_IDENTIFIER_TAKEN, Map.of("identifier", identifier));
    created = true;
    return saveNewLens(body);
  }

  private JsonObject lens(String id) throws Failure {
    for (JsonObject lens : lenses.values()) if (id.equals(str(lens, "id"))) return lens;
    throw new Failure(ErrorCodes.LENS_NOT_FOUND, "Lens not found");
  }

  private JsonElement lensRoute(String method, String id, JsonObject body) throws Failure, IOException {
    JsonObject lens = lens(id);
    switch (method) {
      case "GET": return lens;
      case "PATCH": {
        checkLensTransform(body, "");
        // The identifier can't change.
        JsonObject definition = lens.deepCopy();
        body.entrySet().forEach(e -> { if (!e.getKey().equals("identifier")) definition.add(e.getKey(), e.getValue().deepCopy()); });
        return ensureLens(definition);
      }
      case "DELETE":
        lenses.remove(str(lens, "identifier"));
        return null;
      default: throw unsupported(method, "/lenses/" + id);
    }
  }

  /** An event type's shape ({@code resource.action}), as the mock checks {@code types} without the catalog. */
  private static final Pattern EVENT_TYPE = Pattern.compile("[a-z][a-z-]*\\.[a-z][a-z-]*");

  /**
   * Cursors are {@code mock_<n>~<filters>}: the number of events in the feed when the cursor was
   * taken, and the filters it was issued with, since a cursor belongs to them as in the API.
   * Without a cursor the page is empty and its {@code nextCursor} is the current position.
   * {@code types} (one comma-separated value) and {@code assetId} keep only the matching events.
   */
  private JsonObject events(JsonObject q) throws Failure {
    long pageSize = bounded(q, "pageSize", DEFAULT_PAGE_SIZE, MAX_EVENTS_PAGE_SIZE);
    String typesValue = str(q, "types");
    // Like the API's query parsing, types is a comma-separated list.
    List<String> types = typesValue == null ? List.of() : List.of(typesValue.split(",", -1));
    for (int index = 0; index < types.size(); index++)
      if (!EVENT_TYPE.matcher(types.get(index)).matches())
        throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "types." + index, new JsonPrimitive(types.get(index)));
    String assetId = str(q, "assetId");
    if (assetId != null && !ASSET_ID_PATTERN.matcher(assetId).matches()) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_FORMAT, "assetId", q.get("assetId"));
    JsonArray filters = new JsonArray();
    JsonArray sortedTypes = new JsonArray();
    new java.util.TreeSet<>(types).forEach(sortedTypes::add);
    filters.add(sortedTypes);
    filters.add(assetId);
    String filter = Base64.getUrlEncoder().withoutPadding().encodeToString(filters.toString().getBytes(StandardCharsets.UTF_8));
    java.util.function.Predicate<JsonObject> matches = event ->
        (types.isEmpty() || types.contains(str(event, "type"))) && (assetId == null || event.get("resource") instanceof JsonObject resource && "asset".equals(str(resource, "kind")) && assetId.equals(str(resource, "id")));
    List<JsonObject> feed = storage.events.stream().filter(e -> projectId.equals(str(e, "projectId"))).collect(Collectors.toList());
    int position = 0;
    String cursor = str(q, "cursor");
    boolean hasCursor = cursor != null && !cursor.isEmpty();
    boolean continuing = true;
    // Like the API, since starts the feed at that time (0 reads every event kept), not with a cursor.
    JsonElement sinceValue = q.get("since");
    if (sinceValue != null && !sinceValue.isJsonNull()) {
      // Like the API's query parsing: a whole number, else the text sent is the wrong type.
      JsonPrimitive number = sinceValue.isJsonPrimitive() ? queryNumber(sinceValue.getAsString()) : null;
      if (number == null || !isWhole(number)) throw Failure.validation("validation/invalid-type", "since", sinceValue);
      if (number.getAsDouble() < 0) throw Failure.validation("validation/too-small", "since", number);
      long since = number.getAsLong();
      if (hasCursor) throw Failure.validation(ErrorCodes.VALIDATION_INVALID_VALUE, "since", number);
      while (position < feed.size() && feed.get(position).get("createdAt").getAsLong() < since) position++;
    }
    if (hasCursor) {
      Matcher match = Pattern.compile("mock_(\\d{1,9})~(.*)").matcher(cursor);
      if (!match.matches() || !match.group(2).equals(filter) || Integer.parseInt(match.group(1)) > feed.size())
        throw new Failure(ErrorCodes.CURSOR_INVALID, "The cursor is invalid or belongs to a different query.");
      position = Integer.parseInt(match.group(1));
    }
    JsonArray items = new JsonArray();
    int next = position;
    while (continuing && next < feed.size() && items.size() < pageSize) {
      JsonObject event = feed.get(next++);
      if (matches.test(event)) items.add(event);
    }
    JsonObject page = new JsonObject();
    page.add("items", items);
    page.addProperty("nextCursor", "mock_" + next + "~" + filter);
    page.addProperty("hasMore", feed.subList(next, feed.size()).stream().anyMatch(matches));
    // The mock's key holds every permission, so no event type is excluded.
    page.add("excludedTypes", new JsonArray());
    return page;
  }

  // ------------------------------------------------------------------ CDN

  /** Like the CDN, content a browser could run as a document is served as a download. */
  private static boolean isActiveContentType(String type) {
    String normalized = type == null ? "" : type.toLowerCase(Locale.ROOT).split(";", 2)[0].strip();
    return Set.of("image/svg+xml", "application/xhtml+xml", "text/html", "application/xml", "text/xml").contains(normalized) || normalized.endsWith("+xml");
  }

  /**
   * Serves an asset's resources like the CDN: {@code original} is the upload; {@code rendered} the
   * image, PDF, video or audio file {@code content.rendered} describes; {@code preview} the still
   * {@code content.preview} describes; and {@code placeholder} its ThumbHash as a PNG. The mock
   * converts nothing: an upload stands in for its rendered file, an image for its own preview, and
   * the placeholder PNG for a screenshot, page or waveform.
   */
  private Transport.Response cdn(MockCalmLensServerClient.Request request, List<String> parts) {
    // The captions are served at captions.vtt.
    String resource = parts.get(3).equals("captions.vtt") ? "captions" : parts.get(3);
    List<String> raw = new ArrayList<>();
    for (String part : request.url().split("\\?", 2)[0].substring(cdnBase.length()).split("/")) if (!part.isEmpty()) raw.add(part);
    String segment = raw.get(2);
    List<String> selectorPath = raw.subList(4, raw.size());
    Failure invalidTransform = new Failure(ErrorCodes.TRANSFORM_INVALID, 400, "Invalid transform selector");
    Failure noRenderedVersion = new Failure(ErrorCodes.ASSET_NO_RENDERED_VERSION, 404, "This asset has no such resource");
    // Like the CDN, the selector after the resource is read as sent (still percent-encoded); the
    // original, the captions and the embed page take none. Beneath /hls/ are the stream's playlists and
    // segments, not a selector.
    ClientAccess.TransformSelector selector;
    try {
      selector = ClientAccess.Holder.get().parseTransformSelector(resource.equals("hls") ? "" : String.join("/", selectorPath));
    } catch (IllegalArgumentException invalid) {
      return error(invalidTransform);
    }
    boolean hasSelector = selector.lens() != null || selector.options() != null;
    if ((resource.equals("original") || resource.equals("captions") || resource.equals("embed") || resource.equals("info")) && hasSelector) return error(invalidTransform);
    Failure notFound = new Failure(ErrorCodes.ASSET_NOT_FOUND, 404, "Asset not found");
    if (!parts.get(1).equals(projectId)) return error(notFound);
    // Like the CDN, the asset is "ext:" and its URL-encoded external ID, a grant ("sig_…") or its ID.
    MockGrant grant = null;
    String assetId = null, externalId = null;
    if (segment.startsWith("sig_")) {
      grant = parts.get(1).equals(projectId) ? decodeGrant(segment) : null;
      if (grant == null) return error(new Failure(ErrorCodes.SIGNED_URL_INVALID, 403, "The signed asset URL's grant is invalid"));
      // The CDN refuses a grant expiring more than 24 hours (and a minute's clock skew) ahead.
      if (grant.expiresAt() > now() + 86_460_000L) {
        long max = CalmLensServerClient.MAX_SIGNED_URL_EXPIRES_IN_SECONDS;
        return error(new Failure(ErrorCodes.SIGNED_URL_INVALID, 403, "The signed URL lasts longer than " + max
            + " seconds (24 hours), the longest a signed URL may last. Sign it with a shorter expiresIn.", Map.of("maxExpiresInSeconds", max)));
      }
      if (grant.expiresAt() <= now()) return error(new Failure(ErrorCodes.SIGNED_URL_EXPIRED, 403, "The signed URL has expired"));
      assetId = grant.assetId();
      externalId = grant.externalId();
    } else if (segment.startsWith("ext:")) {
      try {
        externalId = URLDecoder.decode(segment.substring("ext:".length()).replace("+", "%2B"), StandardCharsets.UTF_8);
      } catch (IllegalArgumentException undecodable) {
        return error(notFound);
      }
    } else {
      assetId = parts.get(2);
    }
    String wantedId = assetId, wantedExternalId = externalId;
    JsonObject asset = projectAssets().stream()
        // Lookups by external ID skip the trash, as the API's do.
        .filter(a -> wantedId != null ? wantedId.equals(str(a, "id"))
            : !wantedExternalId.isEmpty() && wantedExternalId.equals(str(a, "externalId")) && !isTrashed(a))
        .findFirst().orElse(null);
    // Like the CDN, a trashed asset isn't delivered, as if it were deleted, until it is restored.
    if (asset == null || isTrashed(asset)) return error(notFound);
    // Like the CDN, a grant counts only while its key may share the asset's folder.
    if (grant != null && !canShare(str(asset, "folderId")))
      return error(new Failure(ErrorCodes.SIGNED_URL_SIGNER_CANNOT_SHARE, 403, "The API key that signed this URL can't share the asset"));
    // Like the CDN: the original only with an original grant, a transform grant only with matching
    // normalized transform options on that resource, and under a lens's grant only that lens's
    // rendered and preview images, without overlays of the URL's own.
    if (grant != null && !grant.covers(resource, String.join("/", selectorPath), selector))
      return error(new Failure(ErrorCodes.SIGNED_URL_NOT_GRANTED, 403, "This signed asset URL doesn't grant this resource"));
    Failure notAvailable = new Failure("asset/not-available", 403, "Asset is not available");
    String status = str(asset.getAsJsonObject("classification").getAsJsonObject("moderation"), "decision");
    boolean isPublic = "public".equals(str(asset, "visibility"));
    String apiKey = request.header("X-Api-Key");
    JsonObject content = asset.getAsJsonObject("content");
    JsonObject rendered = content.get("rendered") instanceof JsonObject value ? value : null;
    JsonObject preview = content.get("preview") instanceof JsonObject value ? value : null;
    // Like the CDN (isAssetContentNotKept), removed content answers everyone as an unknown asset
    // does, before any access check and on every resource but /info, which reports it unavailable.
    if (!resource.equals("info") && "removed".equals(str(content, "status"))) return error(notFound);
    // Like the CDN, a private asset answers anyone without a grant or the project's API key as an
    // unknown asset does, whatever its state. Its placeholder requires download access.
    if (!isPublic && grant == null && apiKey == null && !resource.equals("info")) return error(notFound);
    if (resource.equals("info")) return info(request, asset, grant != null || canDownload(str(asset, "folderId"), apiKey));
    // Like the CDN, a safety hold refuses every resource.
    if (held(asset)) return error(notAvailable);
    if (resource.equals("placeholder")) {
      boolean authorised = grant != null || canDownload(str(asset, "folderId"), apiKey);
      // Like the CDN (uzeServeAssetPlaceholder), a public asset's placeholder stands in for it
      // whatever its decision, a block included; a private one needs a grant or download access.
      if (!isPublic && !authorised) return error(notFound);
      // A preview disappears with its content.
      String thumbhash = str(preview, "thumbhash");
      if (thumbhash == null || "purged".equals(status)) return error(notAvailable);
      return served(request, Thumbhash.toPng(Base64.getDecoder().decode(thumbhash)), "image/png", "Cache-Control",
          !isPublic ? "private, no-store" : "public, no-cache", "Cache-Tag", "asset-" + str(asset, "id"), "ETag", "\"" + thumbhash + "\"");
    }
    // Like the CDN, delivery checks come first and refuse everyone: content still uploading,
    // blocked or purged, failed processing, and an original without its bytes.
    MockCalmLensServerClient.StoredContent stored = storage.content.get(str(asset, "id"));
    if ("uploading".equals(str(asset.getAsJsonObject("upload"), "status")) || "purged".equals(status) || "blocked".equals(status)
        || "failed".equals(str(asset.getAsJsonObject("classification"), "status"))
        || resource.equals("original") && stored == null)
      return error(notAvailable);
    // Then the viewer: content still being moderated, regional outcomes for the viewer's region,
    // and age-restricted content, which needs viewerClaims.ageConfirmed whatever the key. Then
    // access: private assets need an API key with assets:download for the asset's folder.
    JsonObject claims = viewerClaims(request);
    if (claims == null) return error(invalidViewerClaims());
    switch (viewerAvailability(asset, claims)) {
      case NOT_AVAILABLE -> { return error(notAvailable); }
      case REGION_REQUIRED -> { return error(new Failure("viewer/region-required", 403, "The viewer's region is required")); }
      case AGE_RESTRICTED -> { return error(new Failure("viewer/age-confirmation-required", 403, "Age confirmation required")); }
      case AVAILABLE -> {}
    }
    boolean isPrivate = !isPublic;
    if (isPrivate && grant == null && !canDownload(str(asset, "folderId"), apiKey))
      return error(new Failure(ErrorCodes.AUTH_PERMISSION_DENIED, 403, "This API key needs assets:download permission for this asset’s folder."));
    // The embed page shows any asset that may be delivered, as its viewer for the asset's type or a
    // notice that the type has none.
    if (resource.equals("embed")) {
      return served(request, MOCK_EMBED_HTML.getBytes(StandardCharsets.UTF_8), "text/html; charset=utf-8",
          "Cache-Control", "private, no-store",
          "Cache-Tag", "asset-" + str(asset, "id"), "X-Content-Type-Options", "nosniff");
    }
    // Then whether the asset has the resource (the mock prepares no HLS stream and makes no
    // captions), and whether it is a still image that takes a lens or transform: the preview always
    // is, the rendered file only when it is an image.
    boolean renderedPlaintext = "plaintext-document".equals(str(asset, "type")) && stored != null;
    if (resource.equals("rendered") && rendered == null && !renderedPlaintext || resource.equals("preview") && preview == null || resource.equals("hls") || resource.equals("captions"))
      return error(noRenderedVersion);
    boolean renderedImage = rendered != null && "image".equals(str(rendered, "kind"));
    boolean stillImage = resource.equals("preview") || resource.equals("rendered") && renderedImage;
    if (!stillImage && hasSelector) return error(invalidTransform);
    // Then the options, checked against the transform schema once the asset may be served.
    if (selector.options() != null) {
      ClientAccess.TransformProblems problems = ClientAccess.Holder.get().checkTransformOptions(selector.options());
      // Beyond the schema, like the CDN: colours it can't read and overlay text it can't draw.
      List<String> undrawable = undrawableTransformKeys(selector.options());
      if (!problems.isEmpty() || !undrawable.isEmpty()) {
        java.util.LinkedHashSet<String> keys = new java.util.LinkedHashSet<>(problems.unknownKeys());
        keys.addAll(problems.invalidKeys());
        keys.addAll(undrawable);
        return error(new Failure(ErrorCodes.TRANSFORM_OPTIONS_INVALID, 400, "Invalid transform options: " + String.join(", ", keys)));
      }
    }
    // The bytes: the upload, which stands in for its own rendered file and an image's preview, or
    // the placeholder PNG for a still the mock doesn't make.
    boolean image = "image".equals(str(asset, "type"));
    boolean servesUpload = resource.equals("original") || resource.equals("rendered") && !renderedImage || image;
    byte[] bytes;
    String type;
    if (servesUpload) {
      if (stored == null) return error(notAvailable);
      bytes = stored.bytes();
      if (resource.equals("rendered") && renderedPlaintext) {
        String mime = stored.type() == null ? "" : stored.type().toLowerCase(Locale.ROOT).split(";", 2)[0].strip();
        type = (mime.isEmpty() ? "text/plain" : mime) + "; charset=utf-8";
      } else {
        type = resource.equals("rendered") && rendered != null ? str(rendered, "format")
            : stored.type() == null || stored.type().isEmpty() ? "application/octet-stream" : stored.type();
      }
    } else {
      String thumbhash = str(preview, "thumbhash");
      bytes = Thumbhash.toPng(Base64.getDecoder().decode(thumbhash == null ? MOCK_THUMBHASH : thumbhash));
      type = "image/png";
    }
    boolean imageResponse = stillImage || resource.equals("original") && image;
    long maxAge = grant == null ? 86400 : Math.max(0, Math.min(86400, (grant.expiresAt() - now()) / 1000));
    String cacheControl = request.query().containsKey("viewerClaims") ? "private, no-store"
        : isPrivate && grant == null ? "private, no-cache"
        : (isPrivate ? "private" : "public") + ", max-age=" + maxAge + ", must-revalidate";
    List<String> headers = new ArrayList<>(List.of(
        "Cache-Control", cacheControl, "Cache-Tag", "asset-" + str(asset, "id")));
    if (imageResponse) {
      headers.addAll(List.of("ETag", "\"" + str(asset, "id") + "\""));
    }
    headers.addAll(List.of("X-Content-Type-Options", "nosniff", "Content-Security-Policy", "sandbox; default-src 'none'"));
    if (isActiveContentType(type)) headers.addAll(List.of("Content-Disposition", "attachment"));
    return served(request, bytes, type, headers.toArray(String[]::new));
  }

  /** The ISO 3166-1 alpha-2 countries a viewer can be in, as the CDN's claims schema lists them. EU is not one. */
  private static final Set<String> VIEWER_COUNTRIES = Set.of("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" "));

  /**
   * A request's viewer claims as the CDN reads them: a JSON object whose {@code region}, when
   * given, is a country and whose {@code ageConfirmed} is a boolean. Null for claims it refuses.
   */
  private static JsonObject viewerClaims(MockCalmLensServerClient.Request request) {
    JsonElement parsed;
    try {
      parsed = JsonParser.parseString(request.query().getOrDefault("viewerClaims", "{}"));
    } catch (RuntimeException invalid) {
      return null;
    }
    if (!parsed.isJsonObject()) return null;
    JsonObject claims = parsed.getAsJsonObject();
    JsonElement region = claims.get("region"), ageConfirmed = claims.get("ageConfirmed");
    if (region != null && !(isString(region) && VIEWER_COUNTRIES.contains(region.getAsString()))) return null;
    if (ageConfirmed != null && !(ageConfirmed.isJsonPrimitive() && ageConfirmed.getAsJsonPrimitive().isBoolean())) return null;
    return claims;
  }

  private static Failure invalidViewerClaims() {
    return new Failure(ErrorCodes.VIEWER_CLAIMS_INVALID, 400, "Invalid viewer claims");
  }

  /**
   * The display info at {@code /info}, like the CDN's: the allowlisted fields and whether the
   * viewer the claims describe can see the content, decided as the other resources decide it. A
   * private asset's needs a grant or an API key with {@code assets:download}.
   */
  private Transport.Response info(MockCalmLensServerClient.Request request, JsonObject asset, boolean authorised) {
    if (!"public".equals(str(asset, "visibility")) && !authorised)
      return error(new Failure("asset/not-found", 404, "Asset not found"));
    JsonObject claims = viewerClaims(request);
    if (claims == null) return error(invalidViewerClaims());
    String status = str(asset.getAsJsonObject("classification").getAsJsonObject("moderation"), "decision");
    JsonObject content = asset.getAsJsonObject("content");
    boolean restricted = !"public".equals(str(asset, "visibility")) || "blocked".equals(status) || "purged".equals(status);
    if (restricted && !authorised) return error(new Failure("asset/not-available", 403, "Asset is not available"));
    String availability = held(asset) || "uploading".equals(str(asset.getAsJsonObject("upload"), "status"))
        || "blocked".equals(status) || "purged".equals(status) || "failed".equals(str(asset.getAsJsonObject("classification"), "status"))
        || "removed".equals(str(content, "status")) ? "unavailable"
        : switch (viewerAvailability(asset, claims)) {
          case NOT_AVAILABLE, REGION_REQUIRED -> "unavailable";
          case AGE_RESTRICTED -> "age-restricted";
          case AVAILABLE -> "available";
        };
    // One whose moderation failed waits for nothing.
    boolean moderationPending = availability.equals("unavailable") && !held(asset)
        && !"uploading".equals(str(asset.getAsJsonObject("upload"), "status")) && withheldUnmoderated(asset);
    JsonObject shown = new JsonObject();
    for (String key : List.of("format", "width", "height", "durationSeconds", "pageCount", "rendered", "preview", "hls", "captions"))
      shown.add(key, Objects.requireNonNullElse(content.get(key), JsonNull.INSTANCE));
    JsonObject info = new JsonObject();
    info.add("id", asset.get("id"));
    info.add("projectId", asset.get("projectId"));
    info.add("type", asset.get("type"));
    info.add("externalUrl", Objects.requireNonNullElse(asset.get("externalUrl"), JsonNull.INSTANCE));
    info.add("content", shown);
    info.addProperty("availability", availability);
    info.addProperty("moderationPending", moderationPending);
    return served(request, Json.write(info).getBytes(StandardCharsets.UTF_8), "application/json",
        "Cache-Control", restricted ? "private, no-store" : "public, no-cache",
        "Cache-Tag", "asset-" + str(asset, "id"));
  }

  /** Whether an asset is still being moderated while the project's {@code blockUnmoderatedAssets} is on. */
  private boolean withheldUnmoderated(JsonObject asset) {
    String processing = str(asset.getAsJsonObject("classification"), "status");
    return bool(toProjectSettings().getAsJsonObject("settings"), "blockUnmoderatedAssets")
        && ("queued".equals(processing) || "processing".equals(processing));
  }

  /** What the viewer the claims describe may see of an asset that passed the delivery checks. */
  private enum ViewerAvailability { AVAILABLE, AGE_RESTRICTED, NOT_AVAILABLE, REGION_REQUIRED }

  /** How strict each status a regional outcome can raise an asset to is. */
  private static final Map<String, Integer> REGIONAL_STATUS_RANK = Map.of(
      "allowed", 0, "limited", 1, "age-restricted", 2, "blocked", 3, "purged", 4);

  /**
   * Like the CDN (AssetAvailability.ts): content still being moderated is unavailable while the
   * project blocks unmoderated assets. Then the strictest of the decision's regional outcomes that
   * is stricter than its own status applies for the viewer's country: blocked or purged is
   * unavailable and age-restricted needs {@code ageConfirmed}. An asset with such an outcome needs the viewer's
   * region, which the CDN reads from the connection when the claims leave it out; the mock has no
   * connection, so it needs the claim.
   */
  private ViewerAvailability viewerAvailability(JsonObject asset, JsonObject claims) {
    JsonObject classification = asset.getAsJsonObject("classification");
    if (withheldUnmoderated(asset)) return ViewerAvailability.NOT_AVAILABLE;
    if (unmetRule(asset)) return ViewerAvailability.NOT_AVAILABLE;
    JsonObject moderation = classification.getAsJsonObject("moderation");
    String status = str(moderation, "decision");
    int base = REGIONAL_STATUS_RANK.getOrDefault(status == null ? "allowed" : status, 0);
    List<JsonObject> stricter = new ArrayList<>();
    if (moderation.get("regions") instanceof JsonArray regions)
      for (JsonElement element : regions) {
        JsonObject entry = element.getAsJsonObject();
        if (REGIONAL_STATUS_RANK.getOrDefault(str(entry, "status"), 0) > base) stricter.add(entry);
      }
    String delivered = status;
    if (!stricter.isEmpty()) {
      if (!(claims.get("region") instanceof JsonPrimitive claimed && claimed.isString() && !claimed.getAsString().isEmpty()))
        return ViewerAvailability.REGION_REQUIRED;
      String region = claimed.getAsString();
      String applied = stricter.stream()
          .filter(entry -> region.equals(str(entry, "region")))
          .map(entry -> str(entry, "status"))
          .max(Comparator.comparingInt(REGIONAL_STATUS_RANK::get)).orElse(null);
      if ("blocked".equals(applied) || "purged".equals(applied)) return ViewerAvailability.NOT_AVAILABLE;
      if ("age-restricted".equals(applied)) delivered = "age-restricted";
    }
    boolean ageConfirmed = claims.get("ageConfirmed") instanceof JsonPrimitive confirmed && confirmed.isBoolean() && confirmed.getAsBoolean();
    return "age-restricted".equals(delivered) && !ageConfirmed ? ViewerAvailability.AGE_RESTRICTED : ViewerAvailability.AVAILABLE;
  }

  /** A 200 CDN response with its length and request ID; {@code HEAD} gets no body. */
  private static Transport.Response served(MockCalmLensServerClient.Request request, byte[] bytes, String type, String... headers) {
    Transport.Response response = respond(200, type, bytes, headers);
    return request.method().equals("HEAD") ? new Transport.Response(200, response.headers(), new byte[0]) : response;
  }

  /**
   * Whether the mock client's key may share assets in the folder ({@code assets:share}): always for
   * a key without grants, as a server integration's key can, else as its grants allow.
   */
  private boolean canShare(String folderId) {
    JsonArray granted = grantsOf(clientApiKey);
    if (granted == null || granted.isEmpty()) return true;
    return hasGrant(folderId, clientApiKey, "assets:share");
  }

  /** Whether the mock client's key has grants; a key without them holds every permission. */
  private boolean hasGrants() {
    JsonArray granted = grantsOf(clientApiKey);
    return granted != null && !granted.isEmpty();
  }

  /**
   * {@code auth/permission-denied}, with the permission in its details, unless the mock client's
   * key holds {@code action} in the folder, as the API's permission check refuses it. A key
   * without grants holds every permission, as a full-access key does; give it grants ({@link
   * MockCalmLensServerClient#setApiKeyGrants}) to check what a narrower key may do.
   */
  private void requireGrant(String action, String folderId) throws Failure {
    if (hasGrants() && !hasGrant(folderId, clientApiKey, action))
      throw Failure.of(ErrorCodes.AUTH_PERMISSION_DENIED, Map.of("permission", action));
  }

  /** Whether any of the mock client's grants holds {@code action}, in whatever folder. */
  private boolean holdsAnywhere(String action) {
    JsonArray granted = grantsOf(clientApiKey);
    if (granted == null) return false;
    try {
      for (JsonElement grant : granted)
        for (JsonElement each : grant.getAsJsonObject().getAsJsonArray("actions"))
          if (each.getAsString().equals(action)) return true;
    } catch (RuntimeException invalid) {
      return false;
    }
    return false;
  }

  private boolean canDownload(String folderId, String apiKey) { return hasGrant(folderId, apiKey, "assets:download"); }

  private boolean hasGrant(String folderId, String apiKey, String wanted) {
    // A request without the API key, as a browser sends it, has no grants.
    if (apiKey == null) return false;
    JsonArray granted = grantsOf(apiKey);
    if (granted == null) return false;
    try {
      for (JsonElement element : granted) {
        JsonObject grant = element.getAsJsonObject();
        boolean allows = false;
        for (JsonElement action : grant.getAsJsonArray("actions")) allows |= action.getAsString().equals(wanted);
        if (!allows) continue;
        String folder = str(grant, "folderId");
        if (folder == null) return true;
        Set<String> seen = new HashSet<>();
        for (String current = folderId; current != null && seen.add(current); current = str(storage.folders.get(current), "parentId")) {
          if (current.equals(folder)) return true;
          if (!bool(grant, "includeSubfolders")) break;
        }
      }
    } catch (RuntimeException invalid) {
      return false;
    }
    return false;
  }

  /** The grants of {@code apiKey}: the mock's own while they are set, else those a test key carries. */
  private JsonArray grantsOf(String apiKey) {
    if (grants != null) return grants;
    if (apiKey == null || !apiKey.startsWith("sk_test_")) return null;
    try {
      return JsonParser.parseString(new String(Base64.getUrlDecoder().decode(apiKey.substring(8)), StandardCharsets.UTF_8)).getAsJsonArray();
    } catch (RuntimeException invalid) {
      return null;
    }
  }

  /** Renders a ThumbHash as the small PNG the CDN's placeholder resource serves. */
  static final class Thumbhash {
    private Thumbhash() {}

    static byte[] toPng(byte[] hash) {
      int[] header = {hash[0] & 0xff, hash[1] & 0xff, hash[2] & 0xff, hash[3] & 0xff, hash[4] & 0xff, hash.length > 5 ? hash[5] & 0xff : 0};
      int header24 = header[0] | header[1] << 8 | header[2] << 16, header16 = header[3] | header[4] << 8;
      double lDc = (header24 & 63) / 63.0, pDc = (header24 >> 6 & 63) / 31.5 - 1, qDc = (header24 >> 12 & 63) / 31.5 - 1;
      double lScale = (header24 >> 18 & 31) / 31.0;
      boolean hasAlpha = (header24 >> 23) != 0;
      double pScale = (header16 >> 3 & 63) / 63.0, qScale = (header16 >> 9 & 63) / 63.0;
      boolean landscape = (header16 >> 15) != 0;
      int lx = Math.max(3, landscape ? hasAlpha ? 5 : 7 : header16 & 7), ly = Math.max(3, landscape ? header16 & 7 : hasAlpha ? 5 : 7);
      double aDc = hasAlpha ? (header[5] & 15) / 15.0 : 1, aScale = (header[5] >> 4) / 15.0;
      int[] index = {0};
      int acStart = hasAlpha ? 6 : 5;
      double[] lAc = decode(hash, acStart, index, lx, ly, lScale);
      double[] pAc = decode(hash, acStart, index, 3, 3, pScale * 1.25);
      double[] qAc = decode(hash, acStart, index, 3, 3, qScale * 1.25);
      double[] aAc = hasAlpha ? decode(hash, acStart, index, 5, 5, aScale) : null;
      double ratio = (double) (landscape ? hasAlpha ? 5 : 7 : header[3] & 7) / (landscape ? header[3] & 7 : hasAlpha ? 5 : 7);
      int w = (int) Math.round(ratio > 1 ? 32 : 32 * ratio), h = (int) Math.round(ratio > 1 ? 32 / ratio : 32);
      byte[] rgba = new byte[w * h * 4];
      double[] fx = new double[Math.max(lx, hasAlpha ? 5 : 3)], fy = new double[Math.max(ly, hasAlpha ? 5 : 3)];
      for (int y = 0, i = 0; y < h; y++) {
        for (int x = 0; x < w; x++, i += 4) {
          double l = lDc, p = pDc, q = qDc, a = aDc;
          for (int cx = 0; cx < fx.length; cx++) fx[cx] = Math.cos(Math.PI / w * (x + 0.5) * cx);
          for (int cy = 0; cy < fy.length; cy++) fy[cy] = Math.cos(Math.PI / h * (y + 0.5) * cy);
          for (int cy = 0, j = 0; cy < ly; cy++)
            for (int cx = cy > 0 ? 0 : 1; cx * ly < lx * (ly - cy); cx++, j++) l += lAc[j] * fx[cx] * fy[cy] * 2;
          for (int cy = 0, j = 0; cy < 3; cy++)
            for (int cx = cy > 0 ? 0 : 1; cx < 3 - cy; cx++, j++) {
              double f = fx[cx] * fy[cy] * 2;
              p += pAc[j] * f;
              q += qAc[j] * f;
            }
          if (hasAlpha)
            for (int cy = 0, j = 0; cy < 5; cy++)
              for (int cx = cy > 0 ? 0 : 1; cx < 5 - cy; cx++, j++) a += aAc[j] * fx[cx] * fy[cy] * 2;
          double b = l - 2.0 / 3 * p, r = (3 * l - b + q) / 2, g = r - q;
          rgba[i] = (byte) (int) Math.max(0, 255 * Math.min(1, r));
          rgba[i + 1] = (byte) (int) Math.max(0, 255 * Math.min(1, g));
          rgba[i + 2] = (byte) (int) Math.max(0, 255 * Math.min(1, b));
          rgba[i + 3] = (byte) (int) Math.max(0, 255 * Math.min(1, a));
        }
      }
      return png(w, h, rgba);
    }

    private static double[] decode(byte[] hash, int start, int[] index, int nx, int ny, double scale) {
      List<Double> ac = new ArrayList<>();
      for (int cy = 0; cy < ny; cy++)
        for (int cx = cy > 0 ? 0 : 1; cx * ny < nx * (ny - cy); cx++) {
          int at = start + (index[0] >> 1);
          int nibble = at < hash.length ? (hash[at] & 0xff) >> ((index[0]++ & 1) << 2) & 15 : 0;
          if (at >= hash.length) index[0]++;
          ac.add((nibble / 7.5 - 1) * scale);
        }
      return ac.stream().mapToDouble(Double::doubleValue).toArray();
    }

    /** An uncompressed RGBA PNG (stored deflate blocks), as the CDN's placeholder encoder writes it. */
    private static byte[] png(int w, int h, byte[] rgba) {
      java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
      out.writeBytes(new byte[] {(byte) 137, 80, 78, 71, 13, 10, 26, 10});
      java.nio.ByteBuffer ihdr = java.nio.ByteBuffer.allocate(13).putInt(w).putInt(h).put((byte) 8).put((byte) 6).put((byte) 0).put((byte) 0).put((byte) 0);
      chunk(out, "IHDR", ihdr.array());
      int row = w * 4 + 1;
      java.io.ByteArrayOutputStream idat = new java.io.ByteArrayOutputStream();
      idat.write(120);
      idat.write(1);
      long a = 1, b = 0;
      for (int y = 0, i = 0; y < h; y++) {
        idat.write(y + 1 < h ? 0 : 1);
        idat.write(row & 255);
        idat.write(row >> 8);
        idat.write(~row & 255);
        idat.write((row >> 8 ^ 255) & 255);
        idat.write(0);
        b = (b + a) % 65521;
        for (int end = i + row - 1; i < end; i++) {
          int u = rgba[i] & 255;
          idat.write(u);
          a = (a + u) % 65521;
          b = (b + a) % 65521;
        }
      }
      idat.write((int) (b >> 8));
      idat.write((int) (b & 255));
      idat.write((int) (a >> 8));
      idat.write((int) (a & 255));
      chunk(out, "IDAT", idat.toByteArray());
      chunk(out, "IEND", new byte[0]);
      return out.toByteArray();
    }

    private static void chunk(java.io.ByteArrayOutputStream out, String type, byte[] data) {
      out.writeBytes(java.nio.ByteBuffer.allocate(4).putInt(data.length).array());
      byte[] name = type.getBytes(StandardCharsets.US_ASCII);
      out.writeBytes(name);
      out.writeBytes(data);
      java.util.zip.CRC32 crc = new java.util.zip.CRC32();
      crc.update(name);
      crc.update(data);
      out.writeBytes(java.nio.ByteBuffer.allocate(4).putInt((int) crc.getValue()).array());
    }
  }
}
