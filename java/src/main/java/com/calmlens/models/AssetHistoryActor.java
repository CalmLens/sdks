package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * Who did what an asset history entry records, with their name as it was then.
 */
public final class AssetHistoryActor extends CalmLensObject {
  @Required private ActorType type;
  private String id;
  private String name;

  private AssetHistoryActor() {}

  /** @return {@code user} for a person (or an assistant acting for one), {@code api-key} for an API key, {@code automated} for automated moderation or {@code system} for CalmLens itself */
  public ActorType getType() { return required(type, "type"); }

  /** @return the user's or API key's ID; null for {@code automated} and {@code system}, and when it was not recorded; empty when the API sends none */
  public Optional<String> getId() { return Optional.ofNullable(id); }

  /** @return a member's display name or an API key's name, as it was then; null for {@code automated} and {@code system}; empty when the API sends none */
  public Optional<String> getName() { return Optional.ofNullable(name); }
}
