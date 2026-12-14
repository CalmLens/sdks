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
  static PickerPage fromAssetsAndFolders(JsonObject assetsResponse, JsonObject foldersResponse) {
    List<PickedAsset> items = new ArrayList<>();
    for (JsonElement item : JsonValues.array(assetsResponse, "items")) {
      if (item.isJsonObject()) items.add(PickedAsset.from(item.getAsJsonObject()));
    }
    List<PickerFolder> folders = new ArrayList<>();
    if (foldersResponse != null) {
      for (JsonElement folder : JsonValues.array(foldersResponse, "items")) {
        if (!folder.isJsonObject()) continue;
        JsonObject folderObject = folder.getAsJsonObject();
        String id = JsonValues.string(folderObject, "id");
        if (id == null) continue;
        String name = JsonValues.string(folderObject, "name");
        folders.add(new PickerFolder(id, name == null ? id : name));
      }
    }
    return new PickerPage(List.copyOf(items), List.copyOf(folders), JsonValues.string(assetsResponse, "nextCursor"));
  }

  static PickerPage fromSearch(JsonObject searchResponse) {
    List<PickedAsset> items = new ArrayList<>();
    for (JsonElement item : JsonValues.array(searchResponse, "items")) {
      if (!item.isJsonObject()) continue;
      JsonObject obj = item.getAsJsonObject();
      JsonObject asset = JsonValues.object(obj, "asset");
      items.add(PickedAsset.from(asset != null ? asset : obj));
    }
    return new PickerPage(List.copyOf(items), List.of(), JsonValues.string(searchResponse, "nextCursor"));
  }
}
