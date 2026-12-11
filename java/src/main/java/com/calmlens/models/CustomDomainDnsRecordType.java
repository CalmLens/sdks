package com.calmlens.models;

/**
 * The type of DNS record a custom domain needs. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's
 * {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CustomDomainDnsRecordType implements ApiEnum {
  /** A CNAME record. */
  CNAME("CNAME"),
  /** A TXT record. */
  TXT("TXT"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CustomDomainDnsRecordType(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "CNAME"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CustomDomainDnsRecordType fromValue(String value) { return ApiEnum.fromValue(CustomDomainDnsRecordType.class, value); }
}
