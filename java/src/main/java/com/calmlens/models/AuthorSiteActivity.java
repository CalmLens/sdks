package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;

/** An author's uploads on one site, on authors listed by site. */
public final class AuthorSiteActivity extends CalmLensObject {
  @Required private String siteId;
  @Required private Integer strikes;
  @Required @JsonAdapter(EpochMillis.class) private Instant firstSeenAt;
  @Required @JsonAdapter(EpochMillis.class) private Instant lastSeenAt;

  private AuthorSiteActivity() {}

  /** @return the site */
  public String getSiteId() { return required(siteId, "siteId"); }

  /** @return the author's uploads on this site whose current decision blocks or purges them */
  public int getStrikes() { return required(strikes, "strikes"); }

  /** @return when CalmLens first saw an upload by the author on this site */
  public Instant getFirstSeenAt() { return required(firstSeenAt, "firstSeenAt"); }

  /** @return when CalmLens last saw an upload by the author on this site */
  public Instant getLastSeenAt() { return required(lastSeenAt, "lastSeenAt"); }
}
