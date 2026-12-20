package com.calmlens;

import com.calmlens.models.AssetModerationDecision;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

/** Typed expressions for the asset list's filter parameter. */
public final class AssetFilter {
  private AssetFilter() {}

  private static String encode(Object value) {
    Object raw = value instanceof AssetModerationDecision d ? Objects.requireNonNull(d.getValue()) : value;
    return "\"" + raw.toString().replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
  }

  public static class Tags<T> {
    final String name;
    private Tags(String name) { this.name = name; }

    private String values(List<T> values) {
      if (values.isEmpty()) throw new IllegalArgumentException("An asset filter needs a value");
      return values.stream().map(AssetFilter::encode).collect(Collectors.joining(",", "(", ")"));
    }

    public String oneOf(List<T> values) { return name + "=in=" + values(values); }
    public String noneOf(List<T> values) { return name + "=out=" + values(values); }
  }

  public static final class Field<T> extends Tags<T> {
    private Field(String name) { super(name); }
    public String eq(T value) { return name + "==" + encode(value); }
    public String ne(T value) { return name + "!=" + encode(value); }
    public String lt(T value) { return name + "<" + encode(value); }
    public String lte(T value) { return name + "<=" + encode(value); }
    public String gt(T value) { return name + ">" + encode(value); }
    public String gte(T value) { return name + ">=" + encode(value); }
    public String missing() { return name + "==null"; }
  }

  public static String and(String a, String b) { return "(" + a + ";" + b + ")"; }
  public static String or(String a, String b) { return "(" + a + "," + b + ")"; }

  // BEGIN GENERATED ASSET FIELDS
  public static final Field<String> id = new Field<>("id");
  public static final Field<String> parentId = new Field<>("parentId");
  public static final Field<String> folderId = new Field<>("folderId");
  public static final Field<String> uploaderId = new Field<>("uploaderId");
  public static final Field<Long> createdAt = new Field<>("createdAt");
  public static final Field<Long> updatedAt = new Field<>("updatedAt");
  public static final Field<String> type = new Field<>("type");
  public static final Field<String> name = new Field<>("name");
  public static final Field<String> externalId = new Field<>("externalId");
  public static final Field<String> externalUrl = new Field<>("externalUrl");
  public static final Field<String> authorId = new Field<>("authorId");
  public static final Tags<String> tags = new Tags<>("tags");
  public static final Tags<String> autoTags = new Tags<>("autoTags");
  public static final Field<String> altText = new Field<>("altText");
  public static final Field<String> autoTaggingStatus = new Field<>("autoTaggingStatus");
  public static final Field<String> visibility = new Field<>("visibility");
  public static final Field<String> uploadStatus = new Field<>("upload.status");
  public static final Field<Long> uploadUpdatedAt = new Field<>("upload.updatedAt");
  public static final Field<String> classificationStatus = new Field<>("classification.status");
  public static final Field<Long> classificationUpdatedAt = new Field<>("classification.updatedAt");
  public static final Field<Long> classificationCompletedAt = new Field<>("classification.completedAt");
  public static final Field<AssetModerationDecision> decision = new Field<>("classification.moderation.decision");
  public static final Field<String> contentStatus = new Field<>("content.status");
  public static final Field<String> contentRemovalReason = new Field<>("content.removalReason");
  public static final Field<Long> contentUpdatedAt = new Field<>("content.updatedAt");
  public static final Field<String> contentFormat = new Field<>("content.format");
  public static final Field<String> contentExtension = new Field<>("content.extension");
  public static final Field<Long> contentSizeInBytes = new Field<>("content.sizeInBytes");
  public static final Field<Long> trashedAt = new Field<>("trashedAt");
  public static final Field<String> previousAssetId = new Field<>("previousAssetId");
  public static final Field<String> versionExternalId = new Field<>("versionExternalId");
  // END GENERATED ASSET FIELDS
}
