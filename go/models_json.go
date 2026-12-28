package calmlens

// Every response model keeps its JSON: these decoders store it once in the embedded responseJSON.

func (m *AIGeneratedDetectionResult) UnmarshalJSON(data []byte) error {
	type plain AIGeneratedDetectionResult
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *Actor) UnmarshalJSON(data []byte) error {
	type plain Actor
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AgeRange) UnmarshalJSON(data []byte) error {
	type plain AgeRange
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *Asset) UnmarshalJSON(data []byte) error {
	type plain Asset
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetAutomatedModeration) UnmarshalJSON(data []byte) error {
	type plain AssetAutomatedModeration
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetBundle) UnmarshalJSON(data []byte) error {
	type plain AssetBundle
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetCaptions) UnmarshalJSON(data []byte) error {
	type plain AssetCaptions
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetClassification) UnmarshalJSON(data []byte) error {
	type plain AssetClassification
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetContent) UnmarshalJSON(data []byte) error {
	type plain AssetContent
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetHls) UnmarshalJSON(data []byte) error {
	type plain AssetHls
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetHlsRendition) UnmarshalJSON(data []byte) error {
	type plain AssetHlsRendition
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetInfo) UnmarshalJSON(data []byte) error {
	type plain AssetInfo
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetInfoContent) UnmarshalJSON(data []byte) error {
	type plain AssetInfoContent
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetModeration) UnmarshalJSON(data []byte) error {
	type plain AssetModeration
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetPage) UnmarshalJSON(data []byte) error {
	type plain AssetPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetPendingReview) UnmarshalJSON(data []byte) error {
	type plain AssetPendingReview
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetPreview) UnmarshalJSON(data []byte) error {
	type plain AssetPreview
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetReviewDecision) UnmarshalJSON(data []byte) error {
	type plain AssetReviewDecision
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetRendered) UnmarshalJSON(data []byte) error {
	type plain AssetRendered
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetHistoryActor) UnmarshalJSON(data []byte) error {
	type plain AssetHistoryActor
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetHistoryEntry) UnmarshalJSON(data []byte) error {
	type plain AssetHistoryEntry
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetSearchMatch) UnmarshalJSON(data []byte) error {
	type plain AssetSearchMatch
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetReviewRequest) UnmarshalJSON(data []byte) error {
	type plain AssetReviewRequest
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetSearchResponse) UnmarshalJSON(data []byte) error {
	type plain AssetSearchResponse
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetTimelinePage) UnmarshalJSON(data []byte) error {
	type plain AssetTimelinePage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AssetUpload) UnmarshalJSON(data []byte) error {
	type plain AssetUpload
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AutoTaggingFeatureOptions) UnmarshalJSON(data []byte) error {
	type plain AutoTaggingFeatureOptions
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *Author) UnmarshalJSON(data []byte) error {
	type plain Author
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AuthorAvatar) UnmarshalJSON(data []byte) error {
	type plain AuthorAvatar
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AuthorExport) UnmarshalJSON(data []byte) error {
	type plain AuthorExport
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AuthorPage) UnmarshalJSON(data []byte) error {
	type plain AuthorPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AuthorProfile) UnmarshalJSON(data []byte) error {
	type plain AuthorProfile
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AuthorSignal) UnmarshalJSON(data []byte) error {
	type plain AuthorSignal
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AuthorSignalList) UnmarshalJSON(data []byte) error {
	type plain AuthorSignalList
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *BatchAssetsResponse) UnmarshalJSON(data []byte) error {
	type plain BatchAssetsResponse
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *BoundingBox) UnmarshalJSON(data []byte) error {
	type plain BoundingBox
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *CategoryPolicyScore) UnmarshalJSON(data []byte) error {
	type plain CategoryPolicyScore
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *CategoryPolicySettings) UnmarshalJSON(data []byte) error {
	type plain CategoryPolicySettings
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *CategoryPolicySettingsSnapshot) UnmarshalJSON(data []byte) error {
	type plain CategoryPolicySettingsSnapshot
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *CategoryPolicySource) UnmarshalJSON(data []byte) error {
	type plain CategoryPolicySource
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *CategoryResult) UnmarshalJSON(data []byte) error {
	type plain CategoryResult
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *Checksums) UnmarshalJSON(data []byte) error {
	type plain Checksums
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ClassificationProgress) UnmarshalJSON(data []byte) error {
	type plain ClassificationProgress
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DiscussionPost) UnmarshalJSON(data []byte) error {
	type plain DiscussionPost
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *PostAttachment) UnmarshalJSON(data []byte) error {
	type plain PostAttachment
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *PostAuthor) UnmarshalJSON(data []byte) error {
	type plain PostAuthor
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *PostRemoval) UnmarshalJSON(data []byte) error {
	type plain PostRemoval
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DiscussionImportFailure) UnmarshalJSON(data []byte) error {
	type plain DiscussionImportFailure
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DiscussionImportResult) UnmarshalJSON(data []byte) error {
	type plain DiscussionImportResult
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DiscussionPostPage) UnmarshalJSON(data []byte) error {
	type plain DiscussionPostPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DiscussionSettings) UnmarshalJSON(data []byte) error {
	type plain DiscussionSettings
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DiscussionSignIn) UnmarshalJSON(data []byte) error {
	type plain DiscussionSignIn
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ExportedPost) UnmarshalJSON(data []byte) error {
	type plain ExportedPost
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ExportedLike) UnmarshalJSON(data []byte) error {
	type plain ExportedLike
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *SiteTheme) UnmarshalJSON(data []byte) error {
	type plain SiteTheme
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *SiteThemePalette) UnmarshalJSON(data []byte) error {
	type plain SiteThemePalette
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DiscussionThread) UnmarshalJSON(data []byte) error {
	type plain DiscussionThread
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *RatingSummary) UnmarshalJSON(data []byte) error {
	type plain RatingSummary
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *RatingCounts) UnmarshalJSON(data []byte) error {
	type plain RatingCounts
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DiscussionThreadPage) UnmarshalJSON(data []byte) error {
	type plain DiscussionThreadPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *CustomDomain) UnmarshalJSON(data []byte) error {
	type plain CustomDomain
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *CustomDomainDNSRecord) UnmarshalJSON(data []byte) error {
	type plain CustomDomainDNSRecord
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *CustomDomainPage) UnmarshalJSON(data []byte) error {
	type plain CustomDomainPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *SharedPage) UnmarshalJSON(data []byte) error {
	type plain SharedPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *SharedPageSection) UnmarshalJSON(data []byte) error {
	type plain SharedPageSection
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *SharedPageCollection) UnmarshalJSON(data []byte) error {
	type plain SharedPageCollection
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *SharedPagePage) UnmarshalJSON(data []byte) error {
	type plain SharedPagePage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DecisionPolicy) UnmarshalJSON(data []byte) error {
	type plain DecisionPolicy
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DecisionPolicyPreset) UnmarshalJSON(data []byte) error {
	type plain DecisionPolicyPreset
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DeleteAssetResult) UnmarshalJSON(data []byte) error {
	type plain DeleteAssetResult
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DetectedFace) UnmarshalJSON(data []byte) error {
	type plain DetectedFace
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DetectedLink) UnmarshalJSON(data []byte) error {
	type plain DetectedLink
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DetectedPerson) UnmarshalJSON(data []byte) error {
	type plain DetectedPerson
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *DetectedQRCode) UnmarshalJSON(data []byte) error {
	type plain DetectedQRCode
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *EnsureUploadersResponse) UnmarshalJSON(data []byte) error {
	type plain EnsureUploadersResponse
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *Event) UnmarshalJSON(data []byte) error {
	type plain Event
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *EventFact) UnmarshalJSON(data []byte) error {
	type plain EventFact
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *EventResource) UnmarshalJSON(data []byte) error {
	type plain EventResource
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *EventsPage) UnmarshalJSON(data []byte) error {
	type plain EventsPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ExtractedText) UnmarshalJSON(data []byte) error {
	type plain ExtractedText
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *FaceDetectionFeatureOptions) UnmarshalJSON(data []byte) error {
	type plain FaceDetectionFeatureOptions
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *FaceRequirement) UnmarshalJSON(data []byte) error {
	type plain FaceRequirement
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *FaceDetectionResult) UnmarshalJSON(data []byte) error {
	type plain FaceDetectionResult
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *FileMetadata) UnmarshalJSON(data []byte) error {
	type plain FileMetadata
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *FileMetadataLocation) UnmarshalJSON(data []byte) error {
	type plain FileMetadataLocation
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *Folder) UnmarshalJSON(data []byte) error {
	type plain Folder
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *FolderPage) UnmarshalJSON(data []byte) error {
	type plain FolderPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *HashList) UnmarshalJSON(data []byte) error {
	type plain HashList
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *HashListEntry) UnmarshalJSON(data []byte) error {
	type plain HashListEntry
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *HashListEntryPage) UnmarshalJSON(data []byte) error {
	type plain HashListEntryPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *HashListPage) UnmarshalJSON(data []byte) error {
	type plain HashListPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *HashMatch) UnmarshalJSON(data []byte) error {
	type plain HashMatch
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *HumanReviewSettings) UnmarshalJSON(data []byte) error {
	type plain HumanReviewSettings
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *Lens) UnmarshalJSON(data []byte) error {
	type plain Lens
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *LensPage) UnmarshalJSON(data []byte) error {
	type plain LensPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *LinkDetectionFeatureOptions) UnmarshalJSON(data []byte) error {
	type plain LinkDetectionFeatureOptions
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *LinkDetectionResult) UnmarshalJSON(data []byte) error {
	type plain LinkDetectionResult
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *MediaClassificationSegment) UnmarshalJSON(data []byte) error {
	type plain MediaClassificationSegment
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *MetadataField) UnmarshalJSON(data []byte) error {
	type plain MetadataField
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *MetadataFieldsResource) UnmarshalJSON(data []byte) error {
	type plain MetadataFieldsResource
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ModerationContext) UnmarshalJSON(data []byte) error {
	type plain ModerationContext
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ModerationContextItem) UnmarshalJSON(data []byte) error {
	type plain ModerationContextItem
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ModerationRaw) UnmarshalJSON(data []byte) error {
	type plain ModerationRaw
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ModerationTimeline) UnmarshalJSON(data []byte) error {
	type plain ModerationTimeline
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *OCRFeatureOptions) UnmarshalJSON(data []byte) error {
	type plain OCRFeatureOptions
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *OCRResult) UnmarshalJSON(data []byte) error {
	type plain OCRResult
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *PersonDetectionFeatureOptions) UnmarshalJSON(data []byte) error {
	type plain PersonDetectionFeatureOptions
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *PersonDetectionResult) UnmarshalJSON(data []byte) error {
	type plain PersonDetectionResult
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *Policy) UnmarshalJSON(data []byte) error {
	type plain Policy
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *PolicyPage) UnmarshalJSON(data []byte) error {
	type plain PolicyPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *PolicyPresetOrigin) UnmarshalJSON(data []byte) error {
	type plain PolicyPresetOrigin
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *PolicyRuleSnapshot) UnmarshalJSON(data []byte) error {
	type plain PolicyRuleSnapshot
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *PolicySettings) UnmarshalJSON(data []byte) error {
	type plain PolicySettings
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ProcessingFeatures) UnmarshalJSON(data []byte) error {
	type plain ProcessingFeatures
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ProcessingOptions) UnmarshalJSON(data []byte) error {
	type plain ProcessingOptions
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ProjectSettings) UnmarshalJSON(data []byte) error {
	type plain ProjectSettings
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ProjectSettingsResource) UnmarshalJSON(data []byte) error {
	type plain ProjectSettingsResource
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ProjectUsage) UnmarshalJSON(data []byte) error {
	type plain ProjectUsage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ProjectUsageDailyPoint) UnmarshalJSON(data []byte) error {
	type plain ProjectUsageDailyPoint
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ProjectUsageMeter) UnmarshalJSON(data []byte) error {
	type plain ProjectUsageMeter
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ProjectUsagePeriod) UnmarshalJSON(data []byte) error {
	type plain ProjectUsagePeriod
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *ProvenanceSignal) UnmarshalJSON(data []byte) error {
	type plain ProvenanceSignal
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *QualifierResult) UnmarshalJSON(data []byte) error {
	type plain QualifierResult
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *RegionalDecision) UnmarshalJSON(data []byte) error {
	type plain RegionalDecision
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *RemoteURLRule) UnmarshalJSON(data []byte) error {
	type plain RemoteURLRule
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AuthorRules) UnmarshalJSON(data []byte) error {
	type plain AuthorRules
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *AuthorSignalRules) UnmarshalJSON(data []byte) error {
	type plain AuthorSignalRules
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *VelocitySignalRule) UnmarshalJSON(data []byte) error {
	type plain VelocitySignalRule
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *RepetitionSignalRule) UnmarshalJSON(data []byte) error {
	type plain RepetitionSignalRule
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *SafetyHold) UnmarshalJSON(data []byte) error {
	type plain SafetyHold
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *SimilarAsset) UnmarshalJSON(data []byte) error {
	type plain SimilarAsset
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *SimilarAssets) UnmarshalJSON(data []byte) error {
	type plain SimilarAssets
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *StreamingFeatureOptions) UnmarshalJSON(data []byte) error {
	type plain StreamingFeatureOptions
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *TextRegion) UnmarshalJSON(data []byte) error {
	type plain TextRegion
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *UploadAuthor) UnmarshalJSON(data []byte) error {
	type plain UploadAuthor
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *Uploader) UnmarshalJSON(data []byte) error {
	type plain Uploader
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *UploaderPage) UnmarshalJSON(data []byte) error {
	type plain UploaderPage
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *UploaderTypeSettings) UnmarshalJSON(data []byte) error {
	type plain UploaderTypeSettings
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

func (m *UsedModerationContext) UnmarshalJSON(data []byte) error {
	type plain UsedModerationContext
	return decodeModel(data, (*plain)(m), &m.responseJSON)
}

// Every response model prints its fields, not the JSON it keeps (showModel).

func (m AIGeneratedDetectionResult) String() string { return showModel(m) }

func (m Actor) String() string { return showModel(m) }

func (m AgeRange) String() string { return showModel(m) }

func (m Asset) String() string { return showModel(m) }

func (m AssetAutomatedModeration) String() string { return showModel(m) }

func (m AssetBundle) String() string { return showModel(m) }

func (m AssetCaptions) String() string { return showModel(m) }

func (m AssetClassification) String() string { return showModel(m) }

func (m AssetContent) String() string { return showModel(m) }

func (m AssetHistoryActor) String() string { return showModel(m) }

func (m AssetHistoryEntry) String() string { return showModel(m) }

func (m AssetHls) String() string { return showModel(m) }

func (m AssetHlsRendition) String() string { return showModel(m) }

func (m AssetInfo) String() string { return showModel(m) }

func (m AssetInfoContent) String() string { return showModel(m) }

func (m AssetModeration) String() string { return showModel(m) }

func (m AssetPage) String() string { return showModel(m) }

func (m AssetPendingReview) String() string { return showModel(m) }

func (m AssetPreview) String() string { return showModel(m) }

func (m AssetRendered) String() string { return showModel(m) }

func (m AssetReviewDecision) String() string { return showModel(m) }

func (m AssetReviewRequest) String() string { return showModel(m) }

func (m AssetSearchMatch) String() string { return showModel(m) }

func (m AssetSearchResponse) String() string { return showModel(m) }

func (m AssetTimelinePage) String() string { return showModel(m) }

func (m AssetUpload) String() string { return showModel(m) }

func (m AutoTaggingFeatureOptions) String() string { return showModel(m) }

func (m Author) String() string { return showModel(m) }

func (m AuthorAvatar) String() string { return showModel(m) }

func (m AuthorExport) String() string { return showModel(m) }

func (m AuthorPage) String() string { return showModel(m) }

func (m AuthorProfile) String() string { return showModel(m) }

func (m AuthorSignal) String() string { return showModel(m) }

func (m AuthorSignalList) String() string { return showModel(m) }

func (m BatchAssetsResponse) String() string { return showModel(m) }

func (m BoundingBox) String() string { return showModel(m) }

func (m CategoryPolicyScore) String() string { return showModel(m) }

func (m CategoryPolicySettings) String() string { return showModel(m) }

func (m CategoryPolicySettingsSnapshot) String() string { return showModel(m) }

func (m CategoryPolicySource) String() string { return showModel(m) }

func (m CategoryResult) String() string { return showModel(m) }

func (m Checksums) String() string { return showModel(m) }

func (m ClassificationProgress) String() string { return showModel(m) }

func (m DiscussionPost) String() string { return showModel(m) }

func (m PostAttachment) String() string { return showModel(m) }

func (m PostAuthor) String() string { return showModel(m) }

func (m PostRemoval) String() string { return showModel(m) }

func (m DiscussionImportFailure) String() string { return showModel(m) }

func (m DiscussionImportResult) String() string { return showModel(m) }

func (m DiscussionPostPage) String() string { return showModel(m) }

func (m DiscussionSettings) String() string { return showModel(m) }

func (m DiscussionSignIn) String() string { return showModel(m) }

func (m ExportedPost) String() string { return showModel(m) }

func (m ExportedLike) String() string { return showModel(m) }

func (m SiteTheme) String() string { return showModel(m) }

func (m SiteThemePalette) String() string { return showModel(m) }

func (m DiscussionThread) String() string { return showModel(m) }
func (m RatingSummary) String() string    { return showModel(m) }
func (m RatingCounts) String() string     { return showModel(m) }

func (m DiscussionThreadPage) String() string { return showModel(m) }

func (m CustomDomain) String() string { return showModel(m) }

func (m CustomDomainDNSRecord) String() string { return showModel(m) }

func (m CustomDomainPage) String() string { return showModel(m) }

func (m SharedPage) String() string { return showModel(m) }

func (m SharedPageSection) String() string { return showModel(m) }

func (m SharedPageCollection) String() string { return showModel(m) }

func (m SharedPagePage) String() string { return showModel(m) }

func (m DecisionPolicy) String() string { return showModel(m) }

func (m DecisionPolicyPreset) String() string { return showModel(m) }

func (m DeleteAssetResult) String() string { return showModel(m) }

func (m DetectedFace) String() string { return showModel(m) }

func (m DetectedLink) String() string { return showModel(m) }

func (m DetectedPerson) String() string { return showModel(m) }

func (m DetectedQRCode) String() string { return showModel(m) }

func (m EnsureUploadersResponse) String() string { return showModel(m) }

func (m Event) String() string { return showModel(m) }

func (m EventFact) String() string { return showModel(m) }

func (m EventResource) String() string { return showModel(m) }

func (m EventsPage) String() string { return showModel(m) }

func (m ExtractedText) String() string { return showModel(m) }

func (m FaceDetectionFeatureOptions) String() string { return showModel(m) }

func (m FaceDetectionResult) String() string { return showModel(m) }

func (m FaceRequirement) String() string { return showModel(m) }

func (m FileMetadata) String() string { return showModel(m) }

func (m FileMetadataLocation) String() string { return showModel(m) }

func (m Folder) String() string { return showModel(m) }

func (m FolderPage) String() string { return showModel(m) }

func (m HashList) String() string { return showModel(m) }

func (m HashListEntry) String() string { return showModel(m) }

func (m HashListEntryPage) String() string { return showModel(m) }

func (m HashListPage) String() string { return showModel(m) }

func (m HashMatch) String() string { return showModel(m) }

func (m HumanReviewSettings) String() string { return showModel(m) }

func (m Lens) String() string { return showModel(m) }

func (m LensPage) String() string { return showModel(m) }

func (m LinkDetectionFeatureOptions) String() string { return showModel(m) }

func (m LinkDetectionResult) String() string { return showModel(m) }

func (m MediaClassificationSegment) String() string { return showModel(m) }

func (m MetadataField) String() string { return showModel(m) }

func (m MetadataFieldsResource) String() string { return showModel(m) }

func (m ModerationContext) String() string { return showModel(m) }

func (m ModerationContextItem) String() string { return showModel(m) }

func (m ModerationRaw) String() string { return showModel(m) }

func (m ModerationTimeline) String() string { return showModel(m) }

func (m OCRFeatureOptions) String() string { return showModel(m) }

func (m OCRResult) String() string { return showModel(m) }

func (m PersonDetectionFeatureOptions) String() string { return showModel(m) }

func (m PersonDetectionResult) String() string { return showModel(m) }

func (m Policy) String() string { return showModel(m) }

func (m PolicyPage) String() string { return showModel(m) }

func (m PolicyPresetOrigin) String() string { return showModel(m) }

func (m PolicyRuleSnapshot) String() string { return showModel(m) }

func (m PolicySettings) String() string { return showModel(m) }

func (m ProcessingFeatures) String() string { return showModel(m) }

func (m ProcessingOptions) String() string { return showModel(m) }

func (m ProjectSettings) String() string { return showModel(m) }

func (m ProjectSettingsResource) String() string { return showModel(m) }

func (m ProjectUsage) String() string { return showModel(m) }

func (m ProjectUsageDailyPoint) String() string { return showModel(m) }

func (m ProjectUsageMeter) String() string { return showModel(m) }

func (m ProjectUsagePeriod) String() string { return showModel(m) }

func (m ProvenanceSignal) String() string { return showModel(m) }

func (m QualifierResult) String() string { return showModel(m) }

func (m RegionalDecision) String() string { return showModel(m) }

func (m RemoteURLRule) String() string { return showModel(m) }

func (m AuthorRules) String() string { return showModel(m) }

func (m AuthorSignalRules) String() string { return showModel(m) }

func (m VelocitySignalRule) String() string { return showModel(m) }

func (m RepetitionSignalRule) String() string { return showModel(m) }

func (m SafetyHold) String() string { return showModel(m) }

func (m SimilarAsset) String() string { return showModel(m) }

func (m SimilarAssets) String() string { return showModel(m) }

func (m StreamingFeatureOptions) String() string { return showModel(m) }

func (m TextRegion) String() string { return showModel(m) }

func (m UploadAuthor) String() string { return showModel(m) }

func (m Uploader) String() string { return showModel(m) }

func (m UploaderPage) String() string { return showModel(m) }

func (m UploaderTypeSettings) String() string { return showModel(m) }

func (m UsedModerationContext) String() string { return showModel(m) }
