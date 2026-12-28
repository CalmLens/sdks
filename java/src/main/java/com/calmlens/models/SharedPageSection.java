package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/** A folder, or chosen assets, that a {@link SharedPage shared page} shows. */
public final class SharedPageSection extends CalmLensObject {
  private String title;
  private String folderId;
  @Required private Boolean includeSubfolders;
  private List<String> assetIds;

  private SharedPageSection() {}

  /** @return the section's heading; empty to go by its folder's name, or have none */
  public Optional<String> getTitle() { return Optional.ofNullable(title); }

  /** @return the folder shown, with what it holds when the page is opened; empty for chosen assets */
  public Optional<String> getFolderId() { return Optional.ofNullable(folderId); }

  /** @return whether the folder's subfolders open too */
  public boolean getIncludeSubfolders() { return required(includeSubfolders, "includeSubfolders"); }

  /** @return the assets shown; empty for a folder */
  public Optional<List<String>> getAssetIds() { return Optional.ofNullable(assetIds); }
}
