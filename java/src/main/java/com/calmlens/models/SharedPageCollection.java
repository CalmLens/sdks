package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.Optional;

/** Where the files people send through a {@link SharedPage shared page} go. */
public final class SharedPageCollection extends CalmLensObject {
  private String folderId;
  @Required private Integer fileCount;
  @JsonAdapter(EpochMillis.class) private Instant lastFileAt;

  private SharedPageCollection() {}

  /** @return the folder the files go into; empty for the project's root */
  public Optional<String> getFolderId() { return Optional.ofNullable(folderId); }

  /** @return how many files people have sent */
  public int getFileCount() { return required(fileCount, "fileCount"); }

  /** @return when the last file arrived; empty if none has */
  public Optional<Instant> getLastFileAt() { return Optional.ofNullable(lastFileAt); }
}
