package com.calmlens;

import static org.junit.jupiter.api.Assertions.*;

import com.calmlens.exception.CalmLensException;
import com.calmlens.models.CdnResource;
import com.calmlens.models.SignedAssetUrl;
import com.calmlens.params.CdnSignAssetUrlParams;
import com.calmlens.params.ViewerClaims;
import com.calmlens.testing.MockCalmLensServerClient;
import java.time.Instant;
import org.junit.jupiter.api.Test;

/**
 * {@code cdn.signAssetUrl} signs locally with the API key. The expected tokens were signed with
 * {@code signAssetGrant} in packages/shared/src/AssetUrlSigning.ts, the CDN's own implementation.
 */
class AssetUrlSigningTest {
  private static final String API_KEY = "cl_test_0123456789abcdefghijklmnopqrstuv";

  private static CalmLensServerClient client() {
    return CalmLensServerClient.builder().apiKey(API_KEY).projectId("proj_abc123").build();
  }

  @Test void signsAnAssetIdGrantLikeTheCdn() {
    long expiresAt = 1796330109104L;
    SignedAssetUrl signed = client().cdn().signAssetUrlAt(CdnSignAssetUrlParams.builder().setAssetId("asset_XyZ789").build(), expiresAt - 900_000);
    assertEquals("https://cdn.calmlens.com/v1/assets/proj_abc123/sig_azEuTHBQaHhzSnhTUWNQLnRwaGw2bS4uYXNzZXRfWHlaNzg5IZBYGaMrE2wAFrzuavCKpQ/rendered",
        signed.getUrl());
    // The grant carries its expiry rounded up to the second.
    assertEquals(Instant.ofEpochSecond(1796330110), signed.getExpiresAt());
  }

  @Test void signsAnExternalIdGrantForTheOriginalLikeTheCdn() {
    SignedAssetUrl signed = client().cdn().signAssetUrlAt(CdnSignAssetUrlParams.builder().setExternalId("posts/42.v2 é")
        .setResource(CdnResource.ORIGINAL).setExpiresIn(60L).build(), 1796330109000L - 60_000);
    assertEquals("https://cdn.calmlens.com/v1/assets/proj_abc123/sig_azEuTHBQaHhzSnhTUWNQLnRwaGw2bC5vLmV4dDpwb3N0cy80Mi52MiDDqcYhJ_dZs5ekV8pOPsXP7Ug/original",
        signed.getUrl());
  }

  @Test void appendsTheLensAndViewerClaimsAfterTheGrant() {
    SignedAssetUrl signed = client().cdn().signAssetUrlAt(CdnSignAssetUrlParams.builder().setAssetId("asset_XyZ789")
        .setResource(CdnResource.PREVIEW).setLens("lens_avatar").setViewerClaims(ViewerClaims.builder().setRegion("DE").build()).build(), 1796329209104L);
    assertTrue(signed.getUrl().matches("https://cdn\\.calmlens\\.com/v1/assets/proj_abc123/sig_[A-Za-z0-9_-]+/preview/@lens_avatar\\?viewerClaims=.+"), signed.getUrl());
  }

  @Test void refusesLifetimesUnderASecondAndLeavesTheMaximumToTheCdn() {
    CalmLensException error = assertThrows(CalmLensException.class,
        () -> client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId("asset_XyZ789").setExpiresIn(0L).build()));
    assertEquals(ErrorCodes.SDK_INVALID_ARGUMENT, error.getCode());
    // Over a day is the CDN's to refuse: the URL is signed for the lifetime given.
    SignedAssetUrl signed = client().cdn().signAssetUrlAt(CdnSignAssetUrlParams.builder().setAssetId("asset_XyZ789").setExpiresIn(86_401L).build(), 1_000_000L);
    assertEquals(Instant.ofEpochSecond(1_000 + 86_401), signed.getExpiresAt());
  }

  @Test void theMockCdnServesUrlsTheClientSignsAndRefusesOthers() throws Exception {
    MockCalmLensServerClient mock = new MockCalmLensServerClient();
    String assetId = mock.client().assets().create(com.calmlens.params.AssetCreateParams.builder().setName("a.txt")
        .setContent(com.calmlens.params.Content.bytes("hello".getBytes(java.nio.charset.StandardCharsets.UTF_8), "text/plain")).build()).getId();
    String url = mock.client().cdn().signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId(assetId).setResource(CdnResource.INFO).build()).getUrl();
    assertEquals(0, mock.requests().stream().filter(request -> request.url().contains("signed-asset-urls")).count());
    assertEquals(200, mock.fetchCdn(url).status());
    // A grant signed with another key is refused like the CDN refuses it.
    String other = CalmLensServerClient.builder().apiKey("another-key").projectId(MockCalmLensServerClient.MOCK_PROJECT_ID)
        .cdnBaseUrl(mock.client().getCdnBaseUrl()).build().cdn()
        .signAssetUrl(CdnSignAssetUrlParams.builder().setAssetId(assetId).setResource(CdnResource.INFO).build()).getUrl();
    CalmLensException refused = assertThrows(CalmLensException.class, () -> mock.client().cdn().getAssetInfo(other));
    assertEquals(ErrorCodes.SIGNED_URL_INVALID, refused.getCode());
  }
}
