package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Map;

/**
 * A policy's settings.
 */
public final class PolicySettings extends CalmLensObject {
  @Required private Map<String, PolicyCategorySettings> categorySettings;

  private PolicySettings() {}

  /** @return the settings of every category, by category: {@code sexual}, {@code violence}, {@code self-harm}, {@code harassment}, {@code hate}, {@code criminal-activity}, {@code personal-information}, {@code profanity}, {@code spam} and {@code ai-safety} */
  public Map<String, PolicyCategorySettings> getCategorySettings() { return required(categorySettings, "categorySettings"); }
}
