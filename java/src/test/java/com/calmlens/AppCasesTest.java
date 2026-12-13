package com.calmlens;

import static org.junit.jupiter.api.Assertions.*;

import com.calmlens.app.AppUpload;
import com.calmlens.app.CalmLensAppClient;
import com.calmlens.app.CalmLensCommentsClient;
import com.calmlens.app.Comment;
import com.calmlens.app.CommentPage;
import com.calmlens.app.HumanCheck;
import com.calmlens.app.UploadedAsset;
import com.calmlens.app.UploaderTheme;
import com.calmlens.exception.CalmLensException;
import com.calmlens.params.CdnRequestParams;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

/**
 * Replays testdata/app-cases.json (packages/sdk-contract/appCases.ts) through the app clients in
 * {@code com.calmlens.app}. The JavaScript and Swift app clients replay the same cases.
 */
class AppCasesTest {
  private static JsonObject fixture() throws IOException { return Fixtures.read("app-cases.json").getAsJsonObject(); }

  @TestFactory
  Stream<DynamicTest> appCases() throws IOException {
    JsonObject fixture = fixture();
    String baseUrl = fixture.get("baseUrl").getAsString();
    String cdnBaseUrl = fixture.get("cdnBaseUrl").getAsString();
    List<DynamicTest> tests = new ArrayList<>();
    for (JsonElement element : fixture.getAsJsonArray("cases")) {
      JsonObject appCase = element.getAsJsonObject();
      tests.add(DynamicTest.dynamicTest(appCase.get("name").getAsString(), () -> run(appCase, baseUrl, cdnBaseUrl)));
    }
    return tests.stream();
  }

  private static void run(JsonObject appCase, String baseUrl, String cdnBaseUrl) throws Exception {
    Script script = new Script(appCase, baseUrl);
    JsonObject options = appCase.getAsJsonObject("options");
    List<JsonObject> checks = new ArrayList<>();
    String checkToken = string(options, "humanCheckToken");
    HumanCheck humanCheck = checkToken == null ? null : required -> {
      JsonObject seen = new JsonObject();
      seen.addProperty("mode", required.mode());
      seen.addProperty("action", required.action());
      checks.add(seen);
      return checkToken;
    };
    Caller caller = appCase.get("client").getAsString().equals("uploader")
        ? uploader(options, script, humanCheck, baseUrl, cdnBaseUrl)
        : comments(options, script, humanCheck, baseUrl);
    for (JsonElement stepElement : appCase.getAsJsonArray("steps")) {
      JsonObject step = stepElement.getAsJsonObject();
      String call = step.get("call").getAsString();
      JsonObject args = step.has("args") ? step.getAsJsonObject("args") : new JsonObject();
      JsonObject expect = step.getAsJsonObject("expect");
      if (expect.has("result")) {
        JsonElement result;
        try {
          result = caller.call(call, args);
        } catch (CalmLensException e) {
          if (script.mismatch != null) throw script.mismatch;
          throw e;
        }
        script.rethrow();
        assertEquals(expect.get("result"), result, appCase.get("name") + ": " + call);
      } else {
        CalmLensException error = assertThrows(CalmLensException.class, () -> caller.call(call, args), call);
        script.rethrow();
        JsonObject want = expect.getAsJsonObject("error");
        assertEquals(want.get("code").getAsString(), error.getCode());
        if (want.get("status").isJsonNull()) assertEquals(0, error.getStatus());
        else assertEquals(want.get("status").getAsInt(), error.getStatus());
      }
    }
    script.rethrow();
    assertEquals(appCase.getAsJsonArray("exchanges").size(), script.index, "every exchange happened");
    JsonArray wantChecks = appCase.has("humanChecks") ? appCase.getAsJsonArray("humanChecks") : new JsonArray();
    assertEquals(wantChecks, JsonParser.parseString(new com.google.gson.Gson().toJson(checks)));
  }

  @FunctionalInterface
  private interface Caller { JsonElement call(String call, JsonObject args) throws Exception; }

  private static Caller uploader(JsonObject options, Script script, HumanCheck humanCheck, String baseUrl, String cdnBaseUrl) {
    CalmLensAppClient.Builder builder = CalmLensAppClient.builder(string(options, "uploaderId"))
        .baseUrl(baseUrl).cdnBaseUrl(cdnBaseUrl).transport(script).humanCheck(humanCheck);
    if (string(options, "uploadToken") != null) builder.uploadToken(string(options, "uploadToken"));
    if (string(options, "projectId") != null) builder.projectId(string(options, "projectId"));
    if (options.has("partSizeBytes")) builder.partSizeBytes(options.get("partSizeBytes").getAsLong());
    CalmLensAppClient client = builder.build();
    return (call, args) -> switch (call) {
      case "create" -> asset(client.create(upload(args)));
      case "classify" -> asset(client.classify(upload(args)));
      case "retrieve" -> asset(client.retrieve(args.get("assetId").getAsString()));
      case "getTheme" -> theme(client.getTheme());
      case "getAssetUrl" -> {
        JsonObject url = new JsonObject();
        url.addProperty("url", client.getAssetUrl(Fixtures.decode(args, CdnRequestParams.class)));
        yield url;
      }
      default -> throw new IllegalArgumentException(call);
    };
  }

  private static AppUpload upload(JsonObject args) {
    JsonObject content = args.getAsJsonObject("content");
    String name = args.get("name").getAsString();
    if (content.has("text")) return AppUpload.ofText(name, content.get("text").getAsString());
    return AppUpload.ofBytes(name, args.get("contentType").getAsString(), bytes(content));
  }

  static byte[] bytes(JsonObject content) {
    if (content.has("bytesBase64")) return Base64.getDecoder().decode(content.get("bytesBase64").getAsString());
    if (content.has("text")) return content.get("text").getAsString().getBytes(StandardCharsets.UTF_8);
    JsonObject fill = content.getAsJsonObject("fill");
    byte[] out = new byte[fill.get("length").getAsInt()];
    Arrays.fill(out, (byte) fill.get("byte").getAsInt());
    return out;
  }

  private static JsonObject asset(UploadedAsset asset) {
    JsonObject out = new JsonObject();
    out.addProperty("id", asset.id());
    out.addProperty("uploadStatus", asset.uploadStatus());
    out.addProperty("classificationStatus", asset.classificationStatus());
    out.add("decision", asset.decision() == null ? JsonNull.INSTANCE : new com.google.gson.JsonPrimitive(asset.decision()));
    return out;
  }

  private static JsonObject theme(UploaderTheme theme) {
    return JsonParser.parseString(new com.google.gson.GsonBuilder().serializeNulls().create().toJson(theme)).getAsJsonObject();
  }

  private static Caller comments(JsonObject options, Script script, HumanCheck humanCheck, String baseUrl) {
    CalmLensCommentsClient client = CalmLensCommentsClient.builder(string(options, "projectId")).namespace(string(options, "namespace"))
        .baseUrl(baseUrl).transport(script).humanCheck(humanCheck).session(string(options, "session")).build();
    return (call, args) -> switch (call) {
      case "signIn" -> {
        var session = client.signIn(args.get("token").getAsString());
        yield reader(session.commenter().id(), session.commenter().name(), client.isSignedIn());
      }
      case "list" -> page(client.list(args.get("thread").getAsString(), string(args, "sort"), string(args, "cursor"), string(args, "parentId")));
      case "post" -> comment(client.post(args.get("thread").getAsString(), string(args, "parentId"), args.get("body").getAsString()));
      case "edit" -> comment(client.edit(args.get("commentId").getAsString(), args.get("body").getAsString()));
      case "delete" -> { client.delete(args.get("commentId").getAsString()); yield JsonNull.INSTANCE; }
      case "setLiked" -> {
        JsonObject out = new JsonObject();
        out.addProperty("likes", client.setLiked(args.get("commentId").getAsString(), args.get("liked").getAsBoolean()));
        yield out;
      }
      case "report" -> { client.report(args.get("commentId").getAsString(), string(args, "reason")); yield JsonNull.INSTANCE; }
      case "count" -> {
        List<String> threads = new ArrayList<>();
        for (JsonElement thread : args.getAsJsonArray("threads")) threads.add(thread.getAsString());
        JsonObject out = new JsonObject();
        client.count(threads).forEach(out::addProperty);
        yield out;
      }
      case "me" -> {
        var me = client.me();
        yield reader(me.id(), me.name(), client.isSignedIn());
      }
      case "signOut" -> {
        client.signOut();
        JsonObject out = new JsonObject();
        out.addProperty("signedIn", client.isSignedIn());
        yield out;
      }
      case "deleteMe" -> {
        client.deleteMe();
        JsonObject out = new JsonObject();
        out.addProperty("signedIn", client.isSignedIn());
        yield out;
      }
      default -> throw new IllegalArgumentException(call);
    };
  }

  private static JsonObject reader(String id, String name, boolean signedIn) {
    JsonObject out = new JsonObject();
    out.addProperty("commenterId", id);
    out.addProperty("name", name);
    out.addProperty("signedIn", signedIn);
    return out;
  }

  private static JsonObject page(CommentPage page) {
    JsonObject out = new JsonObject();
    out.addProperty("threadStatus", page.thread().status());
    JsonArray ids = new JsonArray();
    JsonObject replies = new JsonObject();
    for (Comment comment : page.comments()) {
      ids.add(comment.id());
      if (!comment.replies().isEmpty()) {
        JsonArray replyIds = new JsonArray();
        comment.replies().forEach(reply -> replyIds.add(reply.id()));
        replies.add(comment.id(), replyIds);
      }
    }
    out.add("commentIds", ids);
    out.add("replyIds", replies);
    out.add("nextCursor", page.nextCursor() == null ? JsonNull.INSTANCE : new com.google.gson.JsonPrimitive(page.nextCursor()));
    return out;
  }

  private static JsonObject comment(Comment comment) {
    JsonObject out = new JsonObject();
    out.addProperty("id", comment.id());
    out.addProperty("status", comment.status());
    return out;
  }

  private static String string(JsonObject o, String key) {
    return o.has(key) && !o.get(key).isJsonNull() ? o.get(key).getAsString() : null;
  }

  /** A transport that checks each request against the case's next exchange and answers it. */
  private static final class Script implements Transport {
    private final JsonArray exchanges;
    private final String origin;
    private final Map<String, String> labels = new HashMap<>();
    int index;
    AssertionError mismatch;

    Script(JsonObject appCase, String baseUrl) {
      this.exchanges = appCase.getAsJsonArray("exchanges");
      java.net.URI base = java.net.URI.create(baseUrl);
      this.origin = base.getScheme() + "://" + base.getHost();
    }

    void rethrow() { if (mismatch != null) throw mismatch; }

    @Override public Response send(Request request) throws IOException {
      try {
        return answer(request);
      } catch (AssertionError e) {
        if (mismatch == null) mismatch = e;
        throw new IOException("Mismatch: " + e.getMessage());
      }
    }

    private Response answer(Request request) throws IOException {
      if (index >= exchanges.size()) fail("Request " + (index + 1) + " wasn't expected: " + request.method() + " " + request.uri());
      JsonObject exchange = exchanges.get(index++).getAsJsonObject();
      JsonObject want = exchange.getAsJsonObject("request");
      java.net.URI uri = request.uri();
      assertEquals(want.get("method").getAsString() + " " + origin + want.get("path").getAsString(),
          request.method() + " " + uri.getScheme() + "://" + uri.getHost() + uri.getRawPath());
      if (want.has("query")) assertEquals(sorted(want.getAsJsonArray("query")), query(uri.getRawQuery()), "query");
      Map<String, String> headers = new HashMap<>();
      request.headers().forEach((name, value) -> headers.put(name.toLowerCase(java.util.Locale.ROOT), value));
      if (want.has("headers")) for (var header : want.getAsJsonObject("headers").entrySet())
        checkHeader(header.getKey(), headers.get(header.getKey()), header.getValue());
      byte[] body = request.body() == null ? new byte[0] : readAll(request.body().open());
      if (want.has("empty")) assertEquals(0, body.length, "empty body");
      if (want.has("json")) assertEquals(want.get("json"), JsonParser.parseString(new String(body, StandardCharsets.UTF_8)), "JSON body");
      if (want.has("raw")) {
        JsonObject raw = want.getAsJsonObject("raw");
        assertEquals(raw.get("length").getAsInt(), body.length, "raw length");
        assertEquals(raw.get("sha256").getAsString(), sha256(body), "raw bytes");
      }
      if (want.has("form")) checkForm(want.getAsJsonObject("form"), body, headers.get("content-type"));
      JsonObject response = exchange.getAsJsonObject("response");
      if (response.has("transportError")) throw new IOException("connection reset");
      Map<String, List<String>> responseHeaders = new LinkedHashMap<>();
      responseHeaders.put("content-type", List.of("application/json"));
      if (response.has("headers")) for (var header : response.getAsJsonObject("headers").entrySet())
        responseHeaders.put(header.getKey(), List.of(header.getValue().getAsString()));
      byte[] responseBody = response.has("body") ? response.get("body").toString().getBytes(StandardCharsets.UTF_8) : new byte[0];
      return new Response(response.get("status").getAsInt(), responseHeaders, responseBody);
    }

    private void checkHeader(String name, String actual, JsonElement want) {
      if (want.isJsonObject()) {
        JsonObject matcher = want.getAsJsonObject();
        if (matcher.has("$absent")) { assertNull(actual, name); return; }
        if (matcher.has("$regex")) {
          assertNotNull(actual, name);
          assertTrue(java.util.regex.Pattern.compile(matcher.get("$regex").getAsString()).matcher(actual).find(), name + ": " + actual);
          return;
        }
        String suffix = matcher.has("suffix") ? matcher.get("suffix").getAsString() : "";
        assertNotNull(actual, name);
        assertTrue(actual.endsWith(suffix), name + " ends with " + suffix);
        String key = actual.substring(0, actual.length() - suffix.length());
        String label = matcher.get("$uuid").getAsString();
        String known = labels.get(label);
        if (known == null) {
          assertFalse(labels.containsValue(key), name + ": " + label + " is a new key");
          labels.put(label, key);
        } else assertEquals(known, key, name + ": " + label + " is the same key");
        return;
      }
      assertEquals(want.getAsString(), actual, name);
    }

    private static void checkForm(JsonObject want, byte[] body, String contentType) {
      assertNotNull(contentType, "content-type");
      java.util.regex.Matcher boundary = java.util.regex.Pattern.compile("boundary=([^;\\s]+)").matcher(contentType);
      assertTrue(boundary.find(), "the form has a boundary");
      String text = new String(body, StandardCharsets.ISO_8859_1);
      String[] parts = text.split(java.util.regex.Pattern.quote("--" + boundary.group(1)), -1);
      assertEquals(4, parts.length, "two form parts");
      String[] options = splitPart(parts[1]);
      String[] file = splitPart(parts[2]);
      assertTrue(options[0].contains("name=\"options\""), "options part first");
      assertEquals(want.get("options"), JsonParser.parseString(new String(options[1].getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8)));
      assertTrue(file[0].contains("name=\"file\""), "file part second");
      assertTrue(file[0].contains("Content-Type: " + want.get("fileContentType").getAsString()), "file type");
      byte[] fileBytes = file[1].getBytes(StandardCharsets.ISO_8859_1);
      assertEquals(want.get("fileLength").getAsInt(), fileBytes.length, "file length");
      assertEquals(want.get("fileSha256").getAsString(), sha256(fileBytes), "file bytes");
    }

    /** A form part's headers and content, without its framing CRLFs. */
    private static String[] splitPart(String part) {
      int split = part.indexOf("\r\n\r\n");
      return new String[] {part.substring(2, split), part.substring(split + 4, part.length() - 2)};
    }

    private static List<String> query(String raw) {
      List<String> pairs = new ArrayList<>();
      if (raw == null || raw.isEmpty()) return pairs;
      for (String pair : raw.split("&")) {
        int eq = pair.indexOf('=');
        pairs.add(URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8) + "=" + URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8));
      }
      pairs.sort(null);
      return pairs;
    }

    private static List<String> sorted(JsonArray pairs) {
      List<String> out = new ArrayList<>();
      for (JsonElement pair : pairs) out.add(pair.getAsJsonArray().get(0).getAsString() + "=" + pair.getAsJsonArray().get(1).getAsString());
      out.sort(null);
      return out;
    }

    private static byte[] readAll(InputStream in) throws IOException {
      try (in) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        in.transferTo(out);
        return out.toByteArray();
      }
    }

    private static String sha256(byte[] bytes) {
      try {
        StringBuilder hex = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes)) hex.append(String.format("%02x", b));
        return hex.toString();
      } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
  }
}
