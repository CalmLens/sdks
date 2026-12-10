package com.calmlens.models;

import java.util.Optional;

/**
 * Captions of the speech in audio or video, made from the transcript moderation makes, which the
 * CDN's {@code captions} resource serves as WebVTT at {@code captions.vtt}.
 */
public final class AssetCaptions extends CalmLensObject {
  private String language;

  private AssetCaptions() {}

  /** @return the spoken language as a BCP 47 code, such as {@code en}, when it was detected; otherwise null; empty when the API sends none */
  public Optional<String> getLanguage() { return Optional.ofNullable(language); }
}
