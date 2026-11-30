package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * The resource an event is about, and the event's place in that resource's sequence.
 */
public final class EventResource extends CalmLensObject {
  @Required private EventResourceKind kind;
  @Required private String id;
  @Required private Long sequence;

  private EventResource() {}

  /** @return {@code asset} for an asset, {@code member} for a project membership or {@code api-key} for an API key */
  public EventResourceKind getKind() { return required(kind, "kind"); }

  /** @return the resource's ID: an asset ID, a membership ID ({@code mem_…}) or an API key ID */
  public String getId() { return required(id, "id"); }

  /**
   * @return increases with each event about the resource. Deliveries can arrive out of order: see
   *     {@code CalmLensServerClient.isNewerEvent}
   */
  public long getSequence() { return required(sequence, "sequence"); }
}
