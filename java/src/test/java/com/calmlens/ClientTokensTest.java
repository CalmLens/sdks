package com.calmlens;

import static org.junit.jupiter.api.Assertions.*;

import com.calmlens.models.SignedClientToken;
import com.calmlens.params.ClientTokenSignParams;
import com.calmlens.testing.MockCalmLensServerClient;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;

class ClientTokensTest {
  private static String signature(String body, String apiKey) throws Exception {
    String secret = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(apiKey.getBytes(StandardCharsets.UTF_8)));
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    return HexFormat.of().formatHex(mac.doFinal(("calmlens-client-token:v1:" + body).getBytes(StandardCharsets.UTF_8)));
  }

  private static JsonObject claims(String token) {
    String body = token.substring("clct_".length(), token.indexOf('.'));
    return JsonParser.parseString(new String(Base64.getUrlDecoder().decode(body), StandardCharsets.UTF_8)).getAsJsonObject();
  }

  @Test void theMockSignsTokensWithoutARequest() throws Exception {
    MockCalmLensServerClient mock = new MockCalmLensServerClient();
    SignedClientToken signed = mock.client().clientTokens().sign(ClientTokenSignParams.builder()
        .setRead(true)
        .setUpload(ClientTokenSignParams.UploadOptions.builder().setUploaderId("preset-1").setSingleUse(false).build())
        .setAuthor(ClientTokenSignParams.AuthorOptions.builder().setId("user-1").setName("Ada").build())
        .build());
    assertTrue(signed.getToken().startsWith("clct_"));
    String body = signed.getToken().substring("clct_".length(), signed.getToken().indexOf('.'));
    assertEquals(0, mock.requests().size());
    assertTrue(signed.getToken().endsWith("." + signature(body, "mock-key")));
    JsonObject decoded = claims(signed.getToken());
    assertEquals("project-1", decoded.get("p").getAsString());
    assertTrue(decoded.getAsJsonObject("r").entrySet().isEmpty());
    assertEquals("preset-1", decoded.getAsJsonObject("u").get("u").getAsString());
    assertFalse(decoded.getAsJsonObject("u").has("n"));
    assertEquals("user-1", decoded.getAsJsonObject("a").get("u").getAsString());
  }
}
