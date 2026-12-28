package com.calmlens.params;

import com.calmlens.internal.Json;
import com.calmlens.internal.Required;
import com.calmlens.models.Visibility;
import com.google.gson.annotations.JsonAdapter;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/** Options for {@code clientTokens().sign}. */
public final class ClientTokenSignParams extends ApiParams {
  private final @Nullable ReadOptions read;
  private final @Nullable UploadOptions upload;
  private final @Nullable AuthorOptions author;
  private final @Nullable Integer expiresIn;
  private final @Nullable Boolean skipHumanCheck;
  private final @Nullable Boolean update;
  private final @Nullable Boolean delete;

  private ClientTokenSignParams(Builder builder) {
    super(builder);
    this.read = builder.read;
    this.upload = builder.upload;
    this.author = builder.author;
    this.expiresIn = builder.expiresIn;
    this.skipHumanCheck = builder.skipHumanCheck;
    this.update = builder.update;
    this.delete = builder.delete;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return read/browse grant on {@code /folders}, {@code /assets}, and {@code /assets/search}; empty when unset */
  public java.util.Optional<ReadOptions> getRead() { return java.util.Optional.ofNullable(read); }

  /** @return upload grant through one configured uploader; empty when unset */
  public java.util.Optional<UploadOptions> getUpload() { return java.util.Optional.ofNullable(upload); }

  /** @return signed-in user identity for Discussions SSO and upload {@code authorId} attribution; empty when unset */
  public java.util.Optional<AuthorOptions> getAuthor() { return java.util.Optional.ofNullable(author); }

  /** @return lifetime in seconds, from 1 to 3600 (default 600); empty when unset */
  public java.util.Optional<Integer> getExpiresIn() { return java.util.Optional.ofNullable(expiresIn); }

  /** @return whether the token's holder skips the project's human check, for automated tests; empty when unset */
  public java.util.Optional<Boolean> getSkipHumanCheck() { return java.util.Optional.ofNullable(skipHumanCheck); }

  /** @return whether the token's holder may rename the files it lists and change their alt text; empty when unset */
  public java.util.Optional<Boolean> getUpdate() { return java.util.Optional.ofNullable(update); }

  /** @return whether the token's holder may delete the files it lists; empty when unset */
  public java.util.Optional<Boolean> getDelete() { return java.util.Optional.ofNullable(delete); }

  /** Builds {@link ClientTokenSignParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable ReadOptions read;
    private @Nullable UploadOptions upload;
    private @Nullable AuthorOptions author;
    private @Nullable Integer expiresIn;
    private @Nullable Boolean skipHumanCheck;
    private @Nullable Boolean update;
    private @Nullable Boolean delete;

    private Builder() {}

    /**
     * Enables or clears read/browse access across the whole project.
     *
     * @param value true to grant unrestricted read access, false to clear it
     * @return this builder
     */
    public Builder setRead(boolean value) { this.read = value ? ReadOptions.builder().build() : null; return this; }

    /**
     * Grants scoped read/browse access on {@code /folders}, {@code /assets}, and {@code /assets/search}.
     *
     * @param value read scope options, or null to unset
     * @return this builder
     */
    public Builder setRead(@Nullable ReadOptions value) { this.read = value; return this; }

    /**
     * Grants upload access through one configured uploader.
     *
     * @param value upload options, or null to unset
     * @return this builder
     */
    public Builder setUpload(@Nullable UploadOptions value) { this.upload = value; return this; }

    /**
     * Attaches your signed-in user's identity for Discussions SSO and upload {@code authorId} attribution.
     *
     * @param value author identity options, or null to unset
     * @return this builder
     */
    public Builder setAuthor(@Nullable AuthorOptions value) { this.author = value; return this; }

    /**
     * @param value how long the token lasts, in seconds (1 to 3600; default 600); null unsets it
     * @return this builder
     */
    public Builder setExpiresIn(@Nullable Integer value) { this.expiresIn = value; return this; }

    /**
     * Lets uploads with the token, and posts by the author it signs in, skip the project's human check. For
     * automated tests only: never set it on tokens for real visitors.
     *
     * @param value true to skip the check; false or null keeps it
     * @return this builder
     */
    public Builder setSkipHumanCheck(@Nullable Boolean value) { this.skipHumanCheck = value; return this; }

    /**
     * Allows renaming the files {@code read} lists and changing their alt text. The API key needs
     * {@code assets:update}.
     *
     * @param value true to allow it; false or null doesn't
     * @return this builder
     */
    public Builder setUpdate(@Nullable Boolean value) { this.update = value; return this; }

    /**
     * Allows deleting the files {@code read} lists. The API key needs {@code assets:delete}.
     *
     * @param value true to allow it; false or null doesn't
     * @return this builder
     */
    public Builder setDelete(@Nullable Boolean value) { this.delete = value; return this; }

    /** @return the params */
    public ClientTokenSignParams build() { return checkRequired(new ClientTokenSignParams(this)); }
  }

  /** Scoped read/browse capability on folders and assets. */
  public static final class ReadOptions extends ApiParams {
    private final @Nullable String folderId;
    private final @Nullable String accept;
    private final @Nullable Boolean includeUnavailable;

    private ReadOptions(Builder builder) {
      super(builder);
      this.folderId = builder.folderId;
      this.accept = builder.accept;
      this.includeUnavailable = builder.includeUnavailable;
    }

    /** @return a builder with nothing set */
    public static Builder builder() { return new Builder(); }

    /** @return folder ID limiting reading to this folder and its subfolders; empty when unset */
    public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId); }

    /** @return comma-separated file types: asset types, MIME types or extensions (e.g. {@code image,video/mp4,.pdf}); empty when unset */
    public java.util.Optional<String> getAccept() { return java.util.Optional.ofNullable(accept); }

    /** @return whether files that are still being checked or unavailable are listed too; empty when unset */
    public java.util.Optional<Boolean> getIncludeUnavailable() { return java.util.Optional.ofNullable(includeUnavailable); }

    /** Builds {@link ReadOptions}. */
    public static final class Builder extends ApiParams.Builder<Builder> {
      private @Nullable String folderId;
      private @Nullable String accept;
      private @Nullable Boolean includeUnavailable;

      private Builder() {}

      /**
       * @param value limit reading to this folder and its subfolders; null unsets it
       * @return this builder
       */
      public Builder setFolderId(@Nullable String value) { this.folderId = value; return this; }

      /**
       * @param value limit reading to these comma-separated file types: asset types, MIME types or extensions (e.g.
       *     {@code image,video/mp4,.pdf}), at most 20 in 500 characters; null unsets it
       * @return this builder
       */
      public Builder setAccept(@Nullable String value) { this.accept = value; return this; }

      /**
       * @param value true to also list files that are still being checked or unavailable, with their status but
       *     without a preview, for someone who manages the files; null unsets it
       * @return this builder
       */
      public Builder setIncludeUnavailable(@Nullable Boolean value) { this.includeUnavailable = value; return this; }

      /** @return the read options */
      public ReadOptions build() { return checkRequired(new ReadOptions(this)); }
    }
  }

  /** Upload capability through one configured uploader. */
  public static final class UploadOptions extends ApiParams {
    @Required private final @Nullable String uploaderId;
    private final @Nullable Boolean singleUse;
    private final @Nullable String externalId;
    private final @Nullable String parentId;
    private final @Nullable String name;
    private final @Nullable Visibility visibility;
    private final @Nullable ProcessingOptionsParams processingOptions;
    private final @Nullable Long maxSizeInBytes;
    private final @Nullable List<String> allowedContentTypes;
    @JsonAdapter(value = Json.MetadataMapAdapter.class, nullSafe = false)
    private final @Nullable Map<String, @Nullable Object> metadata;
    private final @Nullable List<String> tags;
    private final @Nullable String policyId;

    private UploadOptions(Builder builder) {
      super(builder);
      this.uploaderId = builder.uploaderId;
      this.singleUse = builder.singleUse;
      this.externalId = builder.externalId;
      this.parentId = builder.parentId;
      this.name = builder.name;
      this.visibility = builder.visibility;
      this.processingOptions = builder.processingOptions;
      this.maxSizeInBytes = builder.maxSizeInBytes;
      this.allowedContentTypes = builder.allowedContentTypes == null ? null : List.copyOf(builder.allowedContentTypes);
      this.metadata = builder.metadata;
      this.tags = builder.tags == null ? null : List.copyOf(builder.tags);
      this.policyId = builder.policyId;
    }

    /** @return a builder with nothing set */
    public static Builder builder() { return new Builder(); }

    /** @return the uploader the token uploads through; empty when unset */
    public java.util.Optional<String> getUploaderId() { return java.util.Optional.ofNullable(uploaderId); }

    /** @return whether the token is single-use (defaults to true); empty when unset */
    public java.util.Optional<Boolean> getSingleUse() { return java.util.Optional.ofNullable(singleUse); }

    /** @return your external ID applied to the uploaded asset; empty when unset */
    public java.util.Optional<String> getExternalId() { return java.util.Optional.ofNullable(externalId); }

    /** @return an open bundle ID the upload joins as a sub-asset; empty when unset */
    public java.util.Optional<String> getParentId() { return java.util.Optional.ofNullable(parentId); }

    /** @return the asset's name, whatever the app sends; empty when unset */
    public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

    /** @return the asset's visibility, instead of the uploader's; empty when unset */
    public java.util.Optional<Visibility> getVisibility() { return java.util.Optional.ofNullable(visibility); }

    /** @return processing options that override the uploader's; empty when unset */
    public java.util.Optional<ProcessingOptionsParams> getProcessingOptions() { return java.util.Optional.ofNullable(processingOptions); }

    /** @return the largest file the token uploads, in bytes; empty when unset */
    public java.util.Optional<Long> getMaxSizeInBytes() { return java.util.Optional.ofNullable(maxSizeInBytes); }

    /** @return the file types the token uploads; empty when unset */
    public java.util.Optional<List<String>> getAllowedContentTypes() { return java.util.Optional.ofNullable(allowedContentTypes); }

    /** @return the asset's metadata by field ID, whatever the app sends; empty when unset */
    public java.util.Optional<Map<String, @Nullable Object>> getMetadata() { return java.util.Optional.ofNullable(metadata); }

    /** @return the asset's tags, whatever the app sends; empty when unset */
    public java.util.Optional<List<String>> getTags() { return java.util.Optional.ofNullable(tags); }

    /** @return the moderation policy for the upload, instead of the uploader's and the project's; empty when unset */
    public java.util.Optional<String> getPolicyId() { return java.util.Optional.ofNullable(policyId); }

    /** Builds {@link UploadOptions}. */
    public static final class Builder extends ApiParams.Builder<Builder> {
      private @Nullable String uploaderId;
      private @Nullable Boolean singleUse;
      private @Nullable String externalId;
      private @Nullable String parentId;
      private @Nullable String name;
      private @Nullable Visibility visibility;
      private @Nullable ProcessingOptionsParams processingOptions;
      private @Nullable Long maxSizeInBytes;
      private @Nullable List<String> allowedContentTypes;
      private @Nullable Map<String, @Nullable Object> metadata;
      private @Nullable List<String> tags;
      private @Nullable String policyId;

      private Builder() {}

      /**
       * @param value the uploader the token uploads through
       * @return this builder
       */
      public Builder setUploaderId(@Nullable String value) { this.uploaderId = value; return this; }

      /**
       * @param value make the token single-use (defaults to true); set false for reusable upload tokens; null unsets it
       * @return this builder
       */
      public Builder setSingleUse(@Nullable Boolean value) { this.singleUse = value; return this; }

      /**
       * @param value your ID for the upload, applied to the asset; must not be empty; null unsets it
       * @return this builder
       */
      public Builder setExternalId(@Nullable String value) { this.externalId = value; return this; }

      /**
       * An open bundle the upload joins as one of its sub-assets. Create the bundle on your server with
       * {@code assets().create} and type {@code bundle}, sign a token for each sub-asset, and complete the
       * bundle with {@code assets().completeBundle} once the browser has uploaded them.
       *
       * @param value the bundle's ID; must not be empty; null unsets it
       * @return this builder
       */
      public Builder setParentId(@Nullable String value) { this.parentId = value; return this; }

      /**
       * @param value the asset's name, whatever the app sends: 1 to 1,024 characters; null unsets it
       * @return this builder
       */
      public Builder setName(@Nullable String value) { this.name = value; return this; }

      /**
       * @param value the asset's visibility, instead of the uploader's; null unsets it
       * @return this builder
       */
      public Builder setVisibility(@Nullable Visibility value) { this.visibility = value; return this; }

      /**
       * @param value processing options that override the uploader's; null unsets them
       * @return this builder
       */
      public Builder setProcessingOptions(@Nullable ProcessingOptionsParams value) { this.processingOptions = value; return this; }

      /**
       * @param value the largest file the token uploads, in bytes, within the uploader's own limit; null unsets it
       * @return this builder
       */
      public Builder setMaxSizeInBytes(@Nullable Long value) { this.maxSizeInBytes = value; return this; }

      /**
       * @param value the file types the token uploads, within the uploader's own: 1 to 20 asset types, MIME types or
       *     extensions, such as {@code image} or {@code image/jpeg}; null unsets them
       * @return this builder
       */
      public Builder setAllowedContentTypes(@Nullable List<String> value) { this.allowedContentTypes = value; return this; }

      /**
       * @param value the asset's metadata by field ID, whatever the app sends: at most 100 fields and 8,192 bytes as JSON.
       *     Whoever holds the token can read it; null unsets it
       * @return this builder
       */
      public Builder setMetadata(@Nullable Map<String, @Nullable Object> value) { this.metadata = value == null ? null : java.util.Collections.unmodifiableMap(new java.util.LinkedHashMap<>(value)); return this; }

      /**
       * @param value the asset's tags, whatever the app sends: at most 100, of 1 to 256 characters; null unsets them
       * @return this builder
       */
      public Builder setTags(@Nullable List<String> value) { this.tags = value; return this; }

      /**
       * @param value the moderation policy for the upload, instead of the uploader's and the project's; null unsets it
       * @return this builder
       */
      public Builder setPolicyId(@Nullable String value) { this.policyId = value; return this; }

      /**
       * @return the upload options
       * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
       */
      public UploadOptions build() { return checkRequired(new UploadOptions(this)); }
    }
  }

  /** Signed-in end-user identity, shared across uploads and Discussions SSO. */
  public static final class AuthorOptions extends ApiParams {
    @Required private final @Nullable String id;
    private final @Nullable String name;
    private final @Nullable String avatarUrl;
    private final @Nullable String email;
    private final @Nullable Boolean verified;
    private final @Nullable List<String> verifiedThreads;
    private final @Nullable Boolean ageConfirmed;

    private AuthorOptions(Builder builder) {
      super(builder);
      this.id = builder.id;
      this.name = builder.name;
      this.avatarUrl = builder.avatarUrl;
      this.email = builder.email;
      this.verified = builder.verified;
      this.verifiedThreads = builder.verifiedThreads == null ? null : List.copyOf(builder.verifiedThreads);
      this.ageConfirmed = builder.ageConfirmed;
    }

    /** @return a builder with nothing set */
    public static Builder builder() { return new Builder(); }

    /** @return your user's ID, 1 to 256 characters: the same ID signs in as the same {@code authorId}; empty when unset */
    public java.util.Optional<String> getId() { return java.util.Optional.ofNullable(id); }

    /** @return display name readers see (required when signing in to CalmLens Comments); empty when unset */
    public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

    /** @return avatar image URL imported once per URL after sign-in; empty when unset */
    public java.util.Optional<String> getAvatarUrl() { return java.util.Optional.ofNullable(avatarUrl); }

    /** @return an email address for reply notifications; empty when unset */
    public java.util.Optional<String> getEmail() { return java.util.Optional.ofNullable(email); }

    /** @return whether the author is verified on all threads; empty when unset */
    public java.util.Optional<Boolean> getVerified() { return java.util.Optional.ofNullable(verified); }

    /** @return thread keys (1 to 50) the author is verified on; empty when unset */
    public java.util.Optional<List<String>> getVerifiedThreads() { return java.util.Optional.ofNullable(verifiedThreads); }

    /** @return whether your server has confirmed that this person is an adult; empty when unset */
    public java.util.Optional<Boolean> getAgeConfirmed() { return java.util.Optional.ofNullable(ageConfirmed); }

    /** Builds {@link AuthorOptions}. */
    public static final class Builder extends ApiParams.Builder<Builder> {
      private @Nullable String id;
      private @Nullable String name;
      private @Nullable String avatarUrl;
      private @Nullable String email;
      private @Nullable Boolean verified;
      private @Nullable List<String> verifiedThreads;
      private @Nullable Boolean ageConfirmed;

      private Builder() {}

      /**
       * @param value your user's ID, 1 to 256 characters: the same ID signs in as the same {@code authorId}
       * @return this builder
       */
      public Builder setId(@Nullable String value) { this.id = value; return this; }

      /**
       * @param value display name readers see (required when signing in to CalmLens Comments); null unsets it
       * @return this builder
       */
      public Builder setName(@Nullable String value) { this.name = value; return this; }

      /**
       * @param value avatar image URL imported once per URL after sign-in; null unsets it
       * @return this builder
       */
      public Builder setAvatarUrl(@Nullable String value) { this.avatarUrl = value; return this; }

      /**
       * @param value an email address for reply notifications; null unsets it
       * @return this builder
       */
      public Builder setEmail(@Nullable String value) { this.email = value; return this; }

      /**
       * @param value whether the author is verified across all threads; null unsets it
       * @return this builder
       */
      public Builder setVerified(@Nullable Boolean value) { this.verified = value; return this; }

      /**
       * @param value 1 to 50 non-empty thread keys the author is verified on; null unsets it
       * @return this builder
       */
      public Builder setVerifiedThreads(@Nullable List<String> value) { this.verifiedThreads = value; return this; }

      /**
       * In a private thread, an adult's age-restricted message reaches the other members covered
       * instead of being removed, and only members who are confirmed adults can open it.
       *
       * @param value whether your server has confirmed that this person is an adult; null unsets it
       * @return this builder
       */
      public Builder setAgeConfirmed(@Nullable Boolean value) { this.ageConfirmed = value; return this; }

      /**
       * @return the author options
       * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
       */
      public AuthorOptions build() { return checkRequired(new AuthorOptions(this)); }
    }
  }
}
