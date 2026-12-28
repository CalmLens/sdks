package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * A hostname of your own that serves the project's assets. Add its {@link #getVerificationRecord() ownership record} and
 * {@link #getDnsRecord() DNS record} at your DNS provider; it becomes {@link CustomDomainStatus#ACTIVE active} once both are found
 * and its certificate is issued.
 */
public final class CustomDomain extends CalmLensObject {
  @Required private String id;
  @Required private String projectId;
  @Required private String hostname;
  @Required private CustomDomainStatus status;
  @Required private CustomDomainDnsRecord verificationRecord;
  @Required private CustomDomainDnsRecord dnsRecord;
  @Required private List<String> problems;
  @Required private Boolean cloudinaryPaths;
  @Required private Boolean sharedPages;
  @JsonAdapter(EpochMillis.class) private Instant checkedAt;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant updatedAt;

  private CustomDomain() {}

  /** @return custom domain ID */
  public String getId() { return required(id, "id"); }

  /** @return the project that owns the domain */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return the hostname, such as {@code images.example.com} */
  public String getHostname() { return required(hostname, "hostname"); }

  /** @return where the domain is in its setup */
  public CustomDomainStatus getStatus() { return required(status, "status"); }

  /**
   * @return the TXT record that proves you own the hostname. CalmLens routes nothing to the domain until it finds this record,
   *     and removes a domain whose record isn't found within three days.
   */
  public CustomDomainDnsRecord getVerificationRecord() { return required(verificationRecord, "verificationRecord"); }

  /** @return the CNAME record that points the hostname at CalmLens */
  public CustomDomainDnsRecord getDnsRecord() { return required(dnsRecord, "dnsRecord"); }

  /** @return what stops the domain from becoming active; empty when nothing does */
  public List<String> getProblems() { return required(problems, "problems"); }

  /** @return whether the domain also serves Cloudinary-style delivery paths */
  public boolean getCloudinaryPaths() { return required(cloudinaryPaths, "cloudinaryPaths"); }

  /** @return whether the domain serves the project's shared pages instead of its assets */
  public boolean getSharedPages() { return required(sharedPages, "sharedPages"); }

  /** @return when the domain's DNS record and certificate were last checked; empty before the first check */
  public Optional<Instant> getCheckedAt() { return Optional.ofNullable(checkedAt); }

  /** @return when the domain was added */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when the domain was last updated; empty when the API sends none */
  public Optional<Instant> getUpdatedAt() { return Optional.ofNullable(updatedAt); }
}
