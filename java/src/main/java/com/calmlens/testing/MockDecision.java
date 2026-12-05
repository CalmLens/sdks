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
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * A moderation decision for {@link MockCalmLensServerClient.Options#moderate} or {@link
 * MockCalmLensServerClient#completeProcessing(String, MockDecision)}. Start from a status, flag the
 * categories it found with their scores and qualifiers, and mark the categories it could not
 * assess:
 *
 * <pre>{@code
 * MockDecision.of("blocked").flag("violence", 0.92, Map.of("violence-threat", 0.9)).notEvaluated("sexual");
 * }</pre>
 *
 * <p>{@link #region(String, String, String, String)} adds a regional outcome, which the mock CDN
 * applies for the viewer's {@code region} claim.
 *
 * <p>A decided status fills the asset's {@code classification.moderation} report as the API does:
 * every category (unflagged ones evaluated with score 0), the policy's
 * actions and {@code flaggedCategories}. {@link #pendingReview(String, List)} leaves it waiting for
 * human review. Each call checks its names and scores and throws {@link
 * ErrorCodes#SDK_INVALID_ARGUMENT} for one CalmLens does not have.
 */
public final class MockDecision {
  /** The policy action that gives each decided status. */
  private static final Map<MockCalmLensServerClient.Outcome, String> STATUS_ACTION = Map.of(
      MockCalmLensServerClient.Outcome.ALLOWED, "allow",
      MockCalmLensServerClient.Outcome.LIMITED, "limit",
      MockCalmLensServerClient.Outcome.AGE_RESTRICTED, "age-restrict",
      MockCalmLensServerClient.Outcome.BLOCKED, "block",
      MockCalmLensServerClient.Outcome.PURGED, "purge");

  /** The statuses a regional outcome can have. */
  private static final List<String> REGIONAL_STATUSES = List.of("limited", "age-restricted", "blocked", "purged");

  private record Flag(double score, Map<String, Double> qualifiers) {}

  private record RegionalOutcome(String region, String status, String rule, String category) {}

  private final MockCalmLensServerClient.Outcome status;
  private final Map<String, Flag> flags = new LinkedHashMap<>();
  private final Set<String> notEvaluated = new LinkedHashSet<>();
  private final List<RegionalOutcome> regions = new ArrayList<>();
  private String pendingReviewReason;
  private List<String> uncertainCategories = List.of();
  private String ocrText;
  private List<TextRegion> textRegions;
  private List<QrCode> qrCodes;
  private List<Link> links;
  private List<Person> people;
  private List<Face> faces;

  /**
   * Where OCR found text in an image, as {@code classification.ocr.textRegions} reports it: a box
   * as fractions of the image width and height, from 0 to 1, and whether it holds personal
   * information such as an email address.
   */
  public record TextRegion(double left, double top, double width, double height, boolean personalInformation) {}

  /** A QR code link detection decoded: the text it holds and where it is, as fractions from 0 to 1. */
  public record QrCode(String value, double left, double top, double width, double height) {
    public QrCode { Objects.requireNonNull(value, "value"); }
  }

  /** A link link detection found, with its source: {@code text} or {@code qr-code}. */
  public record Link(String url, String source) {
    public Link {
      Objects.requireNonNull(url, "url");
      if (!"text".equals(source) && !"qr-code".equals(source)) throw invalid("a link's source must be text or qr-code");
    }
  }

  /**
   * A person that person detection found, as {@code classification.personDetection.people} reports one:
   * a box as fractions of the image width and height, from 0 to 1, and the confidence from 0 to 1.
   */
  public record Person(double left, double top, double width, double height, double confidence) {}

  /**
   * A face that face detection found, as {@code classification.faceDetection.faces} reports one: a box
   * as fractions of the image width and height, from 0 to 1, the confidence from 0 to 1 and the
   * estimated age range, or null for none.
   */
  public record Face(double left, double top, double width, double height, double confidence, AgeRange ageRange) {
    /** A face without an age range. */
    public Face(double left, double top, double width, double height, double confidence) {
      this(left, top, width, height, confidence, null);
    }
  }

  /** A face's estimated age range in years. */
  public record AgeRange(int low, int high) {}

  private MockDecision(MockCalmLensServerClient.Outcome status) { this.status = status; }

  /**
   * @param status {@code pending}, {@code failed}, {@code allowed}, {@code limited}, {@code
   *     age-restricted}, {@code blocked} or {@code purged}
   * @return a decision with that status and no findings
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} for another status
   */
  public static MockDecision of(String status) {
    for (MockCalmLensServerClient.Outcome outcome : MockCalmLensServerClient.Outcome.values())
      if (outcome.value().equals(status)) return new MockDecision(outcome);
    throw invalid("status must be one of " + String.join(", ", Arrays.stream(MockCalmLensServerClient.Outcome.values()).map(MockCalmLensServerClient.Outcome::value).toList()));
  }

  /**
   * @param status the decision's status
   * @return a decision with that status and no findings
   */
  public static MockDecision of(MockCalmLensServerClient.Outcome status) { return new MockDecision(Objects.requireNonNull(status, "status")); }

  /** @return the decision's status */
  public MockCalmLensServerClient.Outcome status() { return status; }

  /**
   * Records findings in {@code category} with its score. The policy acts on a category at 0.5 and
   * above, so {@code flaggedCategories} lists it there unless the status is {@code allowed}.
   *
   * @param category a CalmLens category, such as {@code violence}
   * @param score from 0 to 1
   * @return this decision
   */
  public MockDecision flag(String category, double score) { return flag(category, score, Map.of()); }

  /**
   * Records findings in {@code category} with its score and scores for its qualifiers.
   *
   * @param category a CalmLens category, such as {@code violence}
   * @param score from 0 to 1
   * @param qualifiers scores from 0 to 1 by qualifier of that category, such as {@code
   *     Map.of("violence-threat", 0.9)}
   * @return this decision
   */
  public MockDecision flag(String category, double score, Map<String, Double> qualifiers) {
    checkFinding(category);
    if (!isScore(score)) throw invalid(category + "'s score must be from 0 to 1");
    List<String> known = MockClassification.QUALIFIERS.get(category);
    Map<String, Double> copy = new LinkedHashMap<>();
    for (Map.Entry<String, Double> qualifier : Objects.requireNonNull(qualifiers, "qualifiers").entrySet()) {
      if (!known.contains(qualifier.getKey())) {
        // The same details as a test input's unknown qualifier.
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("category", category);
        details.put("qualifier", qualifier.getKey());
        details.put("reason", "unknown-qualifier");
        details.put("allowed", List.copyOf(known));
        throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT,
            "Unknown " + category + " qualifier \"" + qualifier.getKey() + "\"; choose from " + String.join(", ", known), details, 0, Map.of(),
            null, null, null);
      }
      if (qualifier.getValue() == null || !isScore(qualifier.getValue())) throw invalid(qualifier.getKey() + "'s score must be from 0 to 1");
      copy.put(qualifier.getKey(), qualifier.getValue());
    }
    flags.put(category, new Flag(score, copy));
    return this;
  }

  /**
   * Marks {@code category} as not assessed ({@code not-evaluated} for reason {@code not-supported}).
   *
   * @param category a CalmLens category
   * @return this decision
   */
  public MockDecision notEvaluated(String category) {
    checkFinding(category);
    notEvaluated.add(category);
    return this;
  }

  /**
   * Adds a regional outcome without a category. See {@link #region(String, String, String, String)}.
   *
   * @param region a jurisdiction: {@code DE}, {@code AT}, {@code FR}, {@code GB}, {@code AU}
   *     or {@code BR}
   * @param status {@code limited}, {@code age-restricted}, {@code blocked} or {@code purged}
   * @param rule the regional rule that applies, such as {@code de-unconstitutional-symbols}
   * @return this decision
   */
  public MockDecision region(String region, String status, String rule) { return region(region, status, rule, null); }

  /**
   * Adds a regional outcome, as {@code classification.moderation.regions} reports one: where a
   * jurisdiction's rule gives the asset a stricter status than its own. Each call adds one entry, in
   * call order. The mock CDN applies the strictest one for the viewer's {@code region} claim.
   *
   * @param region a jurisdiction: {@code DE}, {@code AT}, {@code FR}, {@code GB}, {@code AU}
   *     or {@code BR}
   * @param status {@code limited}, {@code age-restricted}, {@code blocked} or {@code purged}
   * @param rule the regional rule that applies, such as {@code de-unconstitutional-symbols}
   * @param category the CalmLens category the rule applies to, or null for none
   * @return this decision
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} on a {@code pending} or {@code
   *     failed} decision, or for another region, status or category
   */
  public MockDecision region(String region, String status, String rule, String category) {
    Objects.requireNonNull(rule, "rule");
    if (!decided()) throw invalid("a " + this.status.value() + " decision has no regional outcomes");
    List<String> known = MockJurisdictions.ALL.stream().filter(jurisdiction -> !jurisdiction.equals("global")).toList();
    if (!known.contains(region)) throw invalid(region + " is not a region: use one of " + String.join(", ", known));
    if (!REGIONAL_STATUSES.contains(status)) throw invalid("a regional status must be one of " + String.join(", ", REGIONAL_STATUSES));
    if (category != null && !MockClassification.CATEGORIES.contains(category)) throw invalid(category + " is not a CalmLens category");
    regions.add(new RegionalOutcome(region, status, rule, category));
    return this;
  }

  /**
   * Leaves the decision waiting for human review with no uncertain categories, such as a {@code
   * sampled} one. See {@link #pendingReview(String, List)}.
   *
   * @param reason {@code sampled} or {@code uncertain}
   * @return this decision
   */
  public MockDecision pendingReview(String reason) { return pendingReview(reason, List.of()); }

  /**
   * Leaves the decision waiting for human review, as {@code classification.moderation.pendingReview}
   * reports: {@code sampled}, or {@code uncertain} with the categories that made it so. Its {@code
   * requestedAt} is when the decision is applied. The review queue's decision ({@link
   * MockCalmLensServerClient#decide}) clears it; {@code assets.decide} doesn't, as with the API.
   *
   * @param reason {@code sampled} or {@code uncertain}
   * @param uncertainCategories the CalmLens categories it is uncertain about; none for {@code sampled}
   * @return this decision
   * @throws CalmLensException {@link ErrorCodes#SDK_INVALID_ARGUMENT} on a {@code pending} or {@code
   *     failed} decision, for another reason, for a {@code sampled} reason with uncertain
   *     categories, or for an unknown category
   */
  public MockDecision pendingReview(String reason, List<String> uncertainCategories) {
    Objects.requireNonNull(uncertainCategories, "uncertainCategories");
    if (!decided()) throw invalid("a " + status.value() + " decision can't wait for review");
    if (!"sampled".equals(reason) && !"uncertain".equals(reason)) throw invalid("reason must be sampled or uncertain");
    if (reason.equals("sampled") && !uncertainCategories.isEmpty()) throw invalid("a sampled review has no uncertain categories");
    for (String category : uncertainCategories)
      if (category == null || !MockClassification.CATEGORIES.contains(category)) throw invalid(category + " is not a CalmLens category");
    pendingReviewReason = reason;
    this.uncertainCategories = List.copyOf(uncertainCategories);
    return this;
  }

  /**
   * Sets the text OCR finds in an image, for an upload that turns OCR on: {@code
   * classification.ocr} reports {@code textRegions}, and {@code content.extractedText} holds {@code
   * text} when the upload keeps its content.
   *
   * @param text the text, or null for none
   * @param textRegions where the text is
   * @return this decision
   */
  public MockDecision withOcr(String text, List<TextRegion> textRegions) {
    this.ocrText = text;
    this.textRegions = List.copyOf(Objects.requireNonNull(textRegions, "textRegions"));
    return this;
  }

  /**
   * Sets the QR codes and links link detection finds in an image or a text asset, reported as {@code
   * classification.linkDetection} unless the upload turns link detection off. QR codes apply only
   * to images: a text asset reports these links, in place of the ones the mock reads in its text as
   * the API does, and no QR codes.
   *
   * @param qrCodes the decoded QR codes, for an image
   * @param links the links found in the image's text and QR codes, or in the text
   * @return this decision
   */
  public MockDecision withLinkDetection(List<QrCode> qrCodes, List<Link> links) {
    this.qrCodes = List.copyOf(Objects.requireNonNull(qrCodes, "qrCodes"));
    this.links = List.copyOf(Objects.requireNonNull(links, "links"));
    return this;
  }

  /**
   * Sets the people that person detection finds in an image, reported as {@code
   * classification.personDetection} when the upload turns person detection on. Without them, the
   * mock finds nobody.
   *
   * @param people the people found
   * @return this decision
   */
  public MockDecision withPersonDetection(List<Person> people) {
    this.people = List.copyOf(Objects.requireNonNull(people, "people"));
    return this;
  }

  /**
   * Sets the faces that face detection finds in an image, reported as {@code
   * classification.faceDetection} when the upload turns face detection on; a face's age range
   * only when the upload also asks for age estimation. Without them, the mock finds no faces.
   *
   * @param faces the faces found
   * @return this decision
   */
  public MockDecision withFaceDetection(List<Face> faces) {
    this.faces = List.copyOf(Objects.requireNonNull(faces, "faces"));
    return this;
  }

  /** {@code people} as the API's JSON has them: what {@link #withPersonDetection} set, or none. */
  JsonArray peopleJson() {
    JsonArray found = new JsonArray();
    for (Person person : people == null ? List.<Person>of() : people) {
      JsonObject item = new JsonObject();
      item.add("box", box(person.left(), person.top(), person.width(), person.height()));
      item.addProperty("confidence", person.confidence());
      found.add(item);
    }
    return found;
  }

  /**
   * {@code faces} as the API's JSON has them: what {@link #withFaceDetection} set, or none; with
   * their age ranges when {@code ages}.
   */
  JsonArray facesJson(boolean ages) {
    JsonArray found = new JsonArray();
    for (Face face : faces == null ? List.<Face>of() : faces) {
      JsonObject item = new JsonObject();
      item.add("box", box(face.left(), face.top(), face.width(), face.height()));
      item.addProperty("confidence", face.confidence());
      if (ages && face.ageRange() != null) {
        JsonObject range = new JsonObject();
        range.addProperty("low", face.ageRange().low());
        range.addProperty("high", face.ageRange().high());
        item.add("ageRange", range);
      }
      found.add(item);
    }
    return found;
  }

  private static JsonObject box(double left, double top, double width, double height) {
    JsonObject box = new JsonObject();
    box.addProperty("left", left);
    box.addProperty("top", top);
    box.addProperty("width", width);
    box.addProperty("height", height);
    return box;
  }

  /** The OCR text {@link #withOcr} set, or null. */
  String ocrText() { return ocrText; }

  /** {@code textRegions} as the API's JSON has them: what {@link #withOcr} set, or none. */
  JsonArray textRegionsJson() {
    JsonArray regions = new JsonArray();
    for (TextRegion region : textRegions == null ? List.<TextRegion>of() : textRegions) {
      JsonObject item = new JsonObject();
      item.add("box", box(region.left(), region.top(), region.width(), region.height()));
      item.addProperty("personalInformation", region.personalInformation());
      regions.add(item);
    }
    return regions;
  }

  /** {@code qrCodes} as the API's JSON has them: what {@link #withLinkDetection} set, or none. */
  JsonArray qrCodesJson() {
    JsonArray codes = new JsonArray();
    for (QrCode code : qrCodes == null ? List.<QrCode>of() : qrCodes) {
      JsonObject item = new JsonObject();
      item.addProperty("value", code.value());
      item.add("box", box(code.left(), code.top(), code.width(), code.height()));
      codes.add(item);
    }
    return codes;
  }

  /** Whether {@link #withLinkDetection} set the links link detection finds. */
  boolean suppliesLinks() {
    return links != null;
  }

  /** {@code links} as the API's JSON has them: what {@link #withLinkDetection} set, or none. */
  JsonArray linksJson() {
    JsonArray found = new JsonArray();
    for (Link link : links == null ? List.<Link>of() : links) {
      JsonObject item = new JsonObject();
      item.addProperty("url", link.url());
      item.addProperty("source", link.source());
      found.add(item);
    }
    return found;
  }

  private void checkFinding(String category) {
    if (!MockClassification.CATEGORIES.contains(category)) throw invalid(category + " is not a CalmLens category");
    if (!decided()) throw invalid("a " + status.value() + " decision has no findings");
    if (flags.containsKey(category) || notEvaluated.contains(category)) throw invalid(category + " is already in this decision");
  }

  private static boolean isScore(double score) { return Double.isFinite(score) && score >= 0 && score <= 1; }

  private static CalmLensException invalid(String message) { return CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, message); }

  boolean decided() { return status != MockCalmLensServerClient.Outcome.PENDING && status != MockCalmLensServerClient.Outcome.FAILED; }

  /** The likelihood the API reports for a score. */
  private static String likelihood(double score) {
    return score >= 0.8 ? "very-likely" : score >= 0.6 ? "likely" : score >= 0.4 ? "possible" : score >= 0.2 ? "unlikely" : "very-unlikely";
  }

  private String action(double score) { return status != MockCalmLensServerClient.Outcome.ALLOWED && score >= 0.5 ? STATUS_ACTION.get(status) : "allow"; }

  /**
   * The report a decided asset gets, as the API sends it: {@code categories}, {@code score} and
   * {@code policy}. Null for {@code pending} and {@code failed}.
   *
   * @param requestedAt when a pending review joined the queue
   */
  JsonObject report(long requestedAt) {
    if (!decided()) return null;
    JsonObject categories = new JsonObject(), policyCategories = new JsonObject();
    JsonArray flagged = new JsonArray();
    for (String category : MockClassification.CATEGORIES) {
      JsonObject result = new JsonObject();
      if (notEvaluated.contains(category)) {
        result.addProperty("status", "not-evaluated");
        result.addProperty("reason", "not-supported");
        categories.add(category, result);
        continue;
      }
      Flag flag = flags.get(category);
      double score = flag == null ? 0 : flag.score();
      result.addProperty("status", "evaluated");
      result.addProperty("likelihood", likelihood(score));
      result.addProperty("score", score);
      if (flag != null && !flag.qualifiers().isEmpty()) {
        JsonObject qualifiers = new JsonObject();
        flag.qualifiers().forEach((qualifier, some) -> {
          JsonObject item = new JsonObject();
          item.addProperty("status", "evaluated");
          item.addProperty("someScore", some);
          item.addProperty("likelihood", likelihood(some));
          qualifiers.add(qualifier, item);
        });
        result.add("qualifiers", qualifiers);
      }
      categories.add(category, result);
      JsonObject policyCategory = new JsonObject();
      policyCategory.addProperty("score", score);
      policyCategory.addProperty("action", action(score));
      JsonObject source = new JsonObject();
      source.addProperty("kind", score >= 0.5 ? "default" : "below-threshold");
      policyCategory.add("source", source);
      // The mock keeps no policies: the category's setting is the decision's own action.
      JsonObject settings = new JsonObject();
      settings.addProperty("action", STATUS_ACTION.get(status));
      settings.add("allowances", new JsonArray());
      settings.add("restrictions", new JsonArray());
      policyCategory.add("settings", settings);
      policyCategories.add(category, policyCategory);
      if (!action(score).equals("allow")) flagged.add(category);
    }
    JsonObject automated = new JsonObject();
    automated.addProperty("decision", status.value());
    automated.addProperty("source", "policy");
    // The mock keeps no policies, so no policy is named.
    automated.add("policy", JsonNull.INSTANCE);
    automated.add("rule", JsonNull.INSTANCE);
    automated.addProperty("explanationComplete", true);
    automated.add("categories", policyCategories);
    automated.add("flaggedCategories", flagged);
    JsonObject report = new JsonObject();
    report.addProperty("decidedBy", "automated");
    report.add("flaggedCategories", flagged.deepCopy());
    report.add("automated", automated);
    report.add("review", JsonNull.INSTANCE);
    JsonArray regional = new JsonArray();
    for (RegionalOutcome outcome : regions) {
      JsonObject entry = new JsonObject();
      entry.addProperty("region", outcome.region());
      entry.addProperty("status", outcome.status());
      entry.addProperty("rule", outcome.rule());
      if (outcome.category() != null) entry.addProperty("category", outcome.category());
      regional.add(entry);
    }
    report.add("regions", regional);
    // The mock analyses no audio or video, so a decision has no findings timeline.
    report.add("timeline", JsonNull.INSTANCE);
    JsonObject pendingReview = null;
    if (pendingReviewReason != null) {
      pendingReview = new JsonObject();
      pendingReview.addProperty("requestedAt", requestedAt);
      pendingReview.addProperty("reason", pendingReviewReason);
      JsonArray uncertain = new JsonArray();
      uncertainCategories.forEach(uncertain::add);
      pendingReview.add("uncertainCategories", uncertain);
    }
    report.add("pendingReview", pendingReview == null ? JsonNull.INSTANCE : pendingReview);
    JsonObject raw = new JsonObject();
    raw.add("categories", categories);
    raw.add("hashMatches", new JsonArray());
    report.add("raw", raw);
    return report;
  }

  /** @return the categories the policy acted on, in the API's order */
  List<String> flaggedCategories() {
    JsonObject report = report(0);
    List<String> flagged = new ArrayList<>();
    if (report != null) report.getAsJsonArray("flaggedCategories").forEach(c -> flagged.add(c.getAsString()));
    return flagged;
  }

  @Override public String toString() { return "MockDecision[status=" + status.value() + ", flags=" + flags.keySet() + ", notEvaluated=" + notEvaluated + ", regions=" + regions + ", pendingReview=" + pendingReviewReason + "]"; }
}
