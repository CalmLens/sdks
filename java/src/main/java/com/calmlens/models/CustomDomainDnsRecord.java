package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * A DNS record to add at your DNS provider for a custom domain: the TXT record that proves you own it, or the CNAME record
 * that points it at CalmLens.
 */
public final class CustomDomainDnsRecord extends CalmLensObject {
  @Required private CustomDomainDnsRecordType type;
  @Required private String name;
  @Required private String value;

  private CustomDomainDnsRecord() {}

  /** @return the record type */
  public CustomDomainDnsRecordType getType() { return required(type, "type"); }

  /** @return the record's name */
  public String getName() { return required(name, "name"); }

  /** @return the record's value */
  public String getValue() { return required(value, "value"); }
}
