package com.calmlens.internal;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/**
 * File types as the API matches them (packages/shared/src/FileTypes.ts): an asset type ({@code
 * image}), a MIME type ({@code image/png}, {@code image/*}) or a file extension ({@code .pdf}).
 */
public final class FileTypes {
  private FileTypes() {}

  private static final List<String> MEDIA = List.of("image", "video", "audio");
  private static final String PLAINTEXT = "plaintext-document", DOCUMENT = "multimedia-document";
  private static final Pattern MIME_TYPE = Pattern.compile("[a-z0-9][a-z0-9!#$&^_.+-]*/(\\*|[a-z0-9][a-z0-9!#$&^_.+-]*)");
  /** The longest {@code accept} list, in characters. */
  public static final int ACCEPT_MAX_LENGTH = 500;
  private static final int ACCEPT_MAX_TYPES = 20;

  /**
   * @param value a lower-cased value
   * @return whether it names a file type
   */
  public static boolean isFileType(String value) {
    return isAssetType(value) || UploadMimeTypes.FILE_EXTENSIONS.containsKey(value) || MIME_TYPE.matcher(value).matches();
  }

  /**
   * @param type a file type
   * @param mimeType a file's MIME type
   * @return whether the file is of the type
   */
  public static boolean matches(String type, String mimeType) {
    String name = normalize(type), mime = canonical(mimeType);
    if (isAssetType(name)) return name.equals(assetType(mime));
    if (name.endsWith("/*")) return mime.split("/", 2)[0].equals(name.substring(0, name.length() - 2));
    return identity(name).equals(mime);
  }

  /**
   * The setting that applies to a file, among settings by file type.
   *
   * @param values each file type's setting; a null one is skipped
   * @param mimeType the file's MIME type
   * @return that of the closest type with one (an extension or MIME type, then {@code image/*}, then
   *     {@code image}), the largest where two are as close, or null
   */
  public static @Nullable Long largest(Map<String, @Nullable Long> values, String mimeType) {
    int closest = -1;
    Long best = null;
    for (Map.Entry<String, @Nullable Long> entry : values.entrySet()) {
      Long value = entry.getValue();
      if (value == null || !matches(entry.getKey(), mimeType)) continue;
      int rank = specificity(normalize(entry.getKey()));
      if (best == null || rank > closest || rank == closest && value > best) {
        closest = rank;
        best = value;
      }
    }
    return best;
  }

  /**
   * Reads an {@code accept} list, such as {@code image,video/mp4,.pdf}.
   *
   * @param accept comma-separated file types
   * @return its types, lower-cased and without repeats, or null unless it is 1 to 20 file types in at
   *     most 500 characters
   */
  public static @Nullable List<String> parseAccept(String accept) {
    if (accept.length() > ACCEPT_MAX_LENGTH) return null;
    Set<String> types = new LinkedHashSet<>();
    for (String entry : accept.split(",", -1)) {
      String type = normalize(entry);
      if (type.isEmpty()) continue;
      if (!isFileType(type)) return null;
      types.add(type);
    }
    return types.isEmpty() || types.size() > ACCEPT_MAX_TYPES ? null : new ArrayList<>(types);
  }

  /**
   * The MIME types that name a file type, for a system that knows only those: {@code image} is {@code
   * image/*}, and {@code .wav} is {@code audio/wav} and its other names.
   *
   * @param type a file type
   * @return its MIME types; none for an unknown type
   */
  public static List<String> mimeTypes(String type) {
    String name = normalize(type);
    List<String> types = new ArrayList<>();
    if (!isFileType(name)) return types;
    if (name.equals(PLAINTEXT)) {
      types.add("text/*");
      for (String mime : UploadMimeTypes.TYPES) if (!UploadMimeTypes.DOCUMENTS.contains(mime)) types.add(mime);
    } else if (name.equals(DOCUMENT)) {
      types.addAll(UploadMimeTypes.DOCUMENTS);
    } else {
      String identity = identity(name);
      types.add(identity);
      for (Map.Entry<String, String> alias : UploadMimeTypes.MIME_ALIASES.entrySet())
        if (alias.getValue().equals(identity)) types.add(alias.getKey());
    }
    return types;
  }

  private static boolean isAssetType(String type) { return MEDIA.contains(type) || type.equals(PLAINTEXT) || type.equals(DOCUMENT); }

  private static String normalize(String value) { return value.trim().toLowerCase(Locale.ROOT); }

  /** A MIME type lower-cased, without parameters, by its usual name. */
  private static String canonical(String mimeType) {
    String type = normalize(mimeType.split(";", 2)[0]);
    return UploadMimeTypes.MIME_ALIASES.getOrDefault(type, type);
  }

  /** What a file type covers, equal for two names of one: {@code .jpg}, {@code .jpeg} and {@code image/jpeg}. */
  private static String identity(String type) {
    if (MEDIA.contains(type)) return type + "/*";
    String mime = UploadMimeTypes.FILE_EXTENSIONS.get(type);
    return mime != null ? mime : canonical(type);
  }

  /** The asset type of a canonical MIME type that is a file type, or null for a website or another file. */
  private static @Nullable String assetType(String mime) {
    if (mime.startsWith("text/html")) return null;
    for (String media : MEDIA) if (mime.startsWith(media + "/")) return media;
    if (UploadMimeTypes.DOCUMENTS.contains(mime)) return DOCUMENT;
    boolean text = mime.startsWith("text/") || UploadMimeTypes.TYPES.contains(mime)
        || UploadMimeTypes.SUFFIXES.stream().anyMatch(mime::endsWith);
    return text ? PLAINTEXT : null;
  }

  /** How closely a file type names a file: an extension or MIME type, then {@code image/*}, then {@code image}. */
  private static int specificity(String type) { return isAssetType(type) ? 0 : type.endsWith("/*") ? 1 : 2; }
}
