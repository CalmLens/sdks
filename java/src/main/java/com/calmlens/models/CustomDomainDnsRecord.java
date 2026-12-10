package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * The DNS record to add at your DNS provider so a custom domain points at CalmLens.
 */
public final class CustomDomainDnsRecord extends CalmLensObject {
  @Required private CustomDomainDnsRecordType type;
  @Required private String name;
  @Required private String value;

  private CustomDomainDnsRecord() {}

  /** @return the record type */
  public CustomDomainDnsRecordType getType() { return required(type, "type"); }

  /** @return the record's name: the domain's hostname */
  public String getName() { return required(name, "name"); }

  /** @return the hostname the record points to */
  public String getValue() { return required(value, "value"); }
}
