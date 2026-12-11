package com.calmlens;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.calmlens.app.AssetView;
import com.calmlens.models.ImageTransformOptions;
import com.calmlens.internal.Json;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

/**
 * Replays testdata/asset-views.json (packages/sdk-contract/uiCases.ts): what JavaScript's asset view
 * shows for each asset URL, info and options, which the Android and iOS asset views must match.
 */
class AssetViewsTest {
  @TestFactory
  Stream<DynamicTest> matchesTheJavaScriptAssetView() throws IOException {
    List<DynamicTest> tests = new ArrayList<>();
    for (JsonElement element : Fixtures.read("asset-views.json").getAsJsonObject().getAsJsonArray("cases")) {
      JsonObject c = element.getAsJsonObject();
      tests.add(DynamicTest.dynamicTest(c.get("name").getAsString(), () -> {
        JsonObject info = c.get("info").isJsonNull() ? null : c.getAsJsonObject("info");
        AssetView view = AssetView.resolve(c.get("src").getAsString(), info, c.get("unavailable").getAsBoolean(), options(c.getAsJsonObject("options")));
        assertEquals(c.getAsJsonObject("view"), view.toJson());
      }));
    }
    return tests.stream();
  }

  private static AssetView.Options options(JsonObject o) {
    JsonObject image = o.has("image") ? o.getAsJsonObject("image") : new JsonObject();
    JsonObject video = o.has("video") ? o.getAsJsonObject("video") : new JsonObject();
    AssetView.ViewerClaims claims = null;
    if (o.has("viewerClaims")) {
      JsonObject given = o.getAsJsonObject("viewerClaims");
      claims = new AssetView.ViewerClaims(given.has("region") ? given.get("region").getAsString() : null,
          given.has("ageConfirmed") && given.get("ageConfirmed").getAsBoolean());
    }
    Object transform = null;
    if (image.has("transform")) {
      JsonElement given = image.get("transform");
      transform = given.isJsonPrimitive() ? given.getAsString() : Json.GSON.fromJson(given, ImageTransformOptions.class);
    }
    List<Integer> widths = null;
    if (image.has("widths")) {
      widths = new ArrayList<>();
      for (JsonElement width : image.getAsJsonArray("widths")) widths.add(width.getAsInt());
    }
    return new AssetView.Options(o.has("display") ? o.get("display").getAsString() : "full", claims,
        image.has("lens") ? image.get("lens").getAsString() : null, transform, widths,
        !video.has("stream") || video.get("stream").getAsBoolean());
  }
}
