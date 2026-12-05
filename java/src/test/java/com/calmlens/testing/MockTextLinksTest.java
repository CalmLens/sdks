package com.calmlens.testing;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

/**
 * The links the mock lists for a text asset, against the links the API's own link detection found
 * in each text of text-links.json (packages/sdk-contract/mockTextLinks.ts).
 */
class MockTextLinksTest {
  @TestFactory
  List<DynamicTest> linksMatchTheApi() throws IOException {
    JsonObject fixture = JsonParser.parseString(Files.readString(Path.of("testdata", "text-links.json"))).getAsJsonObject();
    List<DynamicTest> tests = new ArrayList<>();
    for (JsonElement element : fixture.getAsJsonArray("cases")) {
      JsonObject c = element.getAsJsonObject();
      String text = c.get("text").getAsString();
      List<String> links = new ArrayList<>();
      for (JsonElement link : c.getAsJsonArray("links")) links.add(link.getAsString());
      tests.add(DynamicTest.dynamicTest(text, () -> assertEquals(links, MockTextLinks.links(text))));
    }
    return tests;
  }
}
