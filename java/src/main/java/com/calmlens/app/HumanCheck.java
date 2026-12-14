package com.calmlens.app;

/**
 * Runs a project's human check when it asks for one ({@code human-check/required}) and returns its
 * token. The Android UI passes one that shows CalmLens's check in a WebView. The client exchanges
 * the token for a pass that covers the next few minutes of requests and tries again. Return an
 * empty string when the check page reports that no check is needed (local development).
 */
@FunctionalInterface
public interface HumanCheck {
  /**
   * @param required what the project asks for
   * @return the check's token
   * @throws Exception when the check fails or is cancelled; the request then fails with
   *     {@code human-check/required}
   */
  String run(Required required) throws Exception;

  /**
   * The check a refusal asks for.
   *
   * @param mode {@code invisible} (shown only when Cloudflare needs an interaction) or {@code always}
   * @param action {@code upload} or {@code discussion-post}
   */
  record Required(String mode, String action) {}
}
