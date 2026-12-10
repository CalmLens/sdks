package com.calmlens.models;

/**
 * Where a custom domain is in its setup. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CustomDomainStatus implements ApiEnum {
  /** Waiting for the domain's DNS record to point at CalmLens. */
  PENDING_DNS("pending-dns"),
  /** The DNS record points at CalmLens; its certificate is being issued. */
  PENDING_CERTIFICATE("pending-certificate"),
  /** The domain serves the project's assets. */
  ACTIVE("active"),
  /** Setup failed; {@link CustomDomain#getProblems()} says why. */
  FAILED("failed"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CustomDomainStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "active"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CustomDomainStatus fromValue(String value) { return ApiEnum.fromValue(CustomDomainStatus.class, value); }
}
