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
 * The mock's validation messages against mock-validation.json: issues the API's schemas report,
 * each with the message the mock must give for the field, issue code and value sent.
 */
class MockValidationMessagesTest {
  @TestFactory
  List<DynamicTest> messagesMatchTheApi() throws IOException {
    JsonObject fixture = JsonParser.parseString(Files.readString(Path.of("testdata", "mock-validation.json"))).getAsJsonObject();
    List<DynamicTest> tests = new ArrayList<>();
    for (JsonElement element : fixture.getAsJsonArray("cases")) {
      JsonObject c = element.getAsJsonObject();
      String operation = c.get("operation").getAsString(), path = c.get("path").getAsString(), code = c.get("code").getAsString();
      // A case without a value is a missing field.
      JsonElement value = c.has("value") ? c.get("value") : null;
      String key = c.has("key") ? c.get("key").getAsString() : null;
      // A refusal for a known reason, such as a sort that lists a field twice.
      String variant = c.has("variant") ? c.get("variant").getAsString() : null;
      tests.add(DynamicTest.dynamicTest(operation + " " + path + " " + code + (variant == null ? "" : " " + variant) + " " + value, () ->
          assertEquals(c.get("message").getAsString(), MockApi.validationMessage(operation, path, code, value, key, variant))));
    }
    return tests;
  }
}
