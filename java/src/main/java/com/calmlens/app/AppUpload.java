package com.calmlens.app;

import com.calmlens.Transport;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Objects;
import java.util.function.Supplier;

/**
 * A file to upload through an uploader: its name, its content type and its bytes. Everything else
 * about the asset comes from the uploader or the upload token.
 *
 * <pre>{@code
 * AppUpload upload = AppUpload.ofBytes("photo.jpg", "image/jpeg", bytes);
 * // Android: a content URI, reopened for each part and retry
 * AppUpload upload = AppUpload.ofReopenable(name, type, size, () -> resolver.openInputStream(uri));
 * }</pre>
 */
public final class AppUpload {
  private final String name;
  private final String contentType;
  private final Transport.Body body;
  private final String text;
  private final String idempotencyKey;

  private AppUpload(String name, String contentType, Transport.Body body, String text, String idempotencyKey) {
    if (name == null || name.trim().isEmpty()) throw AppConnection.argument("An upload needs a name");
    if (contentType == null || contentType.trim().isEmpty() || contentType.contains("\r") || contentType.contains("\n"))
      throw AppConnection.argument("An upload needs a content type, such as image/jpeg");
    this.name = name;
    this.contentType = contentType;
    this.body = body;
    this.text = text;
    this.idempotencyKey = idempotencyKey;
  }

  /**
   * @param name the file name, which the asset gets
   * @param contentType the MIME type, such as {@code image/jpeg}
   * @param bytes the file's bytes
   * @return an upload of these bytes
   */
  public static AppUpload ofBytes(String name, String contentType, byte[] bytes) {
    return new AppUpload(name, contentType, Transport.Body.ofBytes(Objects.requireNonNull(bytes)), null, null);
  }

  /**
   * @param name the file name, which the asset gets
   * @param contentType the MIME type
   * @param file a regular file
   * @param size the file's size in bytes
   * @return an upload of the file, read when it is sent
   */
  public static AppUpload ofFile(String name, String contentType, Path file, long size) {
    return new AppUpload(name, contentType, Transport.Body.ofFile(Objects.requireNonNull(file), size), null, null);
  }

  /**
   * An upload read from {@code open}, which returns a new stream over the same bytes each time, so
   * large files can go in parts and failed parts can be sent again. On Android, pass {@code () ->
   * contentResolver.openInputStream(uri)}, wrapping its {@code IOException} in an
   * {@link java.io.UncheckedIOException}.
   *
   * @param name the file name
   * @param contentType the MIME type
   * @param size the exact size in bytes
   * @param open opens a new stream over the file
   * @return the upload
   */
  public static AppUpload ofReopenable(String name, String contentType, long size, Supplier<InputStream> open) {
    return new AppUpload(name, contentType, Transport.Body.ofReopenable(open, size), null, null);
  }

  /**
   * Plain text, such as a post's body, moderated as text.
   *
   * @param name the asset's name
   * @param text the text
   * @return the upload
   */
  public static AppUpload ofText(String name, String text) {
    return new AppUpload(name, "text/plain", null, Objects.requireNonNull(text), null);
  }

  /**
   * Sends {@code key} as the upload's {@code Idempotency-Key}, so a retried upload returns the
   * first one instead of creating a second asset. Each upload gets a new key otherwise.
   *
   * @param key the key
   * @return a copy with the key
   */
  public AppUpload withIdempotencyKey(String key) {
    if (key == null || key.trim().isEmpty()) throw AppConnection.argument("The idempotency key can't be empty");
    return new AppUpload(name, contentType, body, text, key);
  }

  /** @return the file name */
  public String name() { return name; }

  /** @return the MIME type */
  public String contentType() { return contentType; }

  /** @return the size in bytes */
  public long size() { return body != null ? body.length() : text.getBytes(StandardCharsets.UTF_8).length; }

  Transport.Body body() { return body; }

  String text() { return text; }

  String idempotencyKey() { return idempotencyKey; }
}
