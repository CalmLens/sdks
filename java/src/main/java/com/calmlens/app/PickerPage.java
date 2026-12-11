package com.calmlens.app;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.List;

/**
 * One page of a folder's assets, with its subfolders, or of a search's.
 *
 * @param items the assets
 * @param folders the folder's subfolders; none while searching
 * @param nextCursor pass it as the next query's cursor for the following page; null on the last
 */
public record PickerPage(List<PickedAsset> items, List<PickerFolder> folders, String nextCursor) {
  static PickerPage from(JsonObject o) {
    List<PickedAsset> items = new ArrayList<>();
    for (JsonElement item : JsonValues.array(o, "items")) if (item.isJsonObject()) items.add(PickedAsset.from(item.getAsJsonObject()));
    List<PickerFolder> folders = new ArrayList<>();
    for (JsonElement folder : JsonValues.array(o, "folders")) {
      if (!folder.isJsonObject()) continue;
      String path = JsonValues.string(folder.getAsJsonObject(), "path");
      if (path == null) continue;
      String name = JsonValues.string(folder.getAsJsonObject(), "name");
      folders.add(new PickerFolder(path, name == null ? path : name));
    }
    return new PickerPage(List.copyOf(items), List.copyOf(folders), JsonValues.string(o, "nextCursor"));
  }
}
