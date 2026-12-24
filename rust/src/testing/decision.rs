//! Moderation decisions for [`MockOptions::moderate`](super::MockOptions::moderate) and
//! [`MockServerClient::complete_processing`](super::MockServerClient::complete_processing).
use super::classification::{CATEGORIES, QUALIFIERS};
use super::jurisdictions::JURISDICTIONS;
use crate::error::ErrorCode;
use crate::models::{
    Asset, DetectedFace, DetectedLink, DetectedPerson, DetectedQrCode, TextRegion,
};
use crate::{Error, Result};
use serde_json::{json, Map, Value};
use std::{fmt, str::FromStr};

/// Where the mock's moderation leaves an upload: still processing, failed (retryable), or
/// decided with that moderation status.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[non_exhaustive]
pub enum MockOutcome {
    /// Processing continues with moderation `pending`.
    Pending,
    /// Processing fails (retryable) with moderation `pending` and failure reason
    /// `processing-error`.
    Failed,
    /// Processing completes with moderation `allowed`.
    Allowed,
    /// Processing completes with moderation `limited`; the CDN serves the asset like an
    /// allowed one.
    Limited,
    /// Processing completes with moderation `age-restricted`; the CDN then serves the asset
    /// only with `ViewerClaims::age_confirmed` set to `true`, and a private one only with the
    /// download permission too.
    AgeRestricted,
    /// Processing completes with moderation `blocked`; the CDN refuses it.
    Blocked,
    /// Processing completes with moderation `purged` and the content is removed (reason `policy`).
    Purged,
}
const OUTCOMES: [MockOutcome; 7] = [
    MockOutcome::Pending,
    MockOutcome::Failed,
    MockOutcome::Allowed,
    MockOutcome::Limited,
    MockOutcome::AgeRestricted,
    MockOutcome::Blocked,
    MockOutcome::Purged,
];
impl MockOutcome {
    /// The status as the API writes it: `pending`, `failed`, `allowed`, `limited`,
    /// `age-restricted`, `blocked` or `purged`.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Failed => "failed",
            Self::Allowed => "allowed",
            Self::Limited => "limited",
            Self::AgeRestricted => "age-restricted",
            Self::Blocked => "blocked",
            Self::Purged => "purged",
        }
    }
    /// Whether the outcome is a moderation decision (not `pending` or `failed`).
    pub fn is_decided(self) -> bool {
        !matches!(self, Self::Pending | Self::Failed)
    }
    /// The policy action that gives this status.
    fn action(self) -> &'static str {
        match self {
            Self::Limited => "limit",
            Self::AgeRestricted => "age-restrict",
            Self::Blocked => "block",
            Self::Purged => "purge",
            _ => "allow",
        }
    }
}
impl fmt::Display for MockOutcome {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}
impl FromStr for MockOutcome {
    type Err = Error;
    /// Parses a status; anything else is `sdk/invalid-argument`.
    fn from_str(value: &str) -> Result<Self> {
        OUTCOMES
            .into_iter()
            .find(|outcome| outcome.as_str() == value)
            .ok_or_else(|| {
                let known: Vec<&str> = OUTCOMES.iter().map(|outcome| outcome.as_str()).collect();
                invalid_argument(format!("status must be one of {}", known.join(", ")))
            })
    }
}

fn invalid_argument(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::InvalidArgument, message)
}

/// The likelihood the API reports for a score.
fn likelihood(score: f64) -> &'static str {
    if score >= 0.8 {
        "very-likely"
    } else if score >= 0.6 {
        "likely"
    } else if score >= 0.4 {
        "possible"
    } else if score >= 0.2 {
        "unlikely"
    } else {
        "very-unlikely"
    }
}

/// The CalmLens category named `category`.
fn known_category(category: &str) -> Result<&'static str> {
    CATEGORIES
        .iter()
        .find(|known| **known == category)
        .copied()
        .ok_or_else(|| invalid_argument(format!("{category} is not a CalmLens category")))
}

fn is_score(score: f64) -> bool {
    score.is_finite() && (0.0..=1.0).contains(&score)
}

/// Why a decision waits for human review.
#[derive(Clone, Debug, PartialEq)]
struct PendingReview {
    reason: &'static str,
    uncertain_categories: Vec<&'static str>,
}

/// A stricter outcome in one jurisdiction, as `classification.moderation.regions` reports it.
#[derive(Clone, Debug, PartialEq)]
struct Region {
    region: &'static str,
    status: &'static str,
    rule: String,
    category: Option<&'static str>,
}

/// The statuses a regional outcome can set, from least to most strict after `allowed`.
pub(super) const REGIONAL_STATUSES: [&str; 4] = ["limited", "age-restricted", "blocked", "purged"];

#[derive(Clone, Debug, PartialEq)]
struct Flag {
    category: &'static str,
    score: f64,
    qualifiers: Vec<(&'static str, f64)>,
}

/// A moderation decision: a status, the categories it flagged with their scores and qualifiers,
/// and the categories it could not assess. Each call checks its names and scores and fails with
/// `sdk/invalid-argument` for one CalmLens doesn't have.
///
/// A decided status fills the asset's report as the API would: every category (those not
/// flagged evaluated with score 0), the policy's actions and
/// `flagged_categories`. The policy acts on a category at 0.5 and above, so a flagged category
/// at 0.5 or more is listed there unless the status is `allowed`. Each evaluated category records
/// where its action came from and, as its settings, the decision's action with no rules.
///
/// ```
/// # fn run() -> calmlens::Result<()> {
/// use calmlens::testing::{MockDecision, MockOutcome};
/// let decision = MockDecision::new(MockOutcome::Blocked)
///     .flag("violence", 0.92, &[("violence-threat", 0.9)])?
///     .not_evaluated("sexual")?
///     .region("DE", "purged", "de-unconstitutional-symbols", Some("violence"))?;
/// assert_eq!(decision.status(), MockOutcome::Blocked);
/// # Ok(()) }
/// ```
#[derive(Clone, Debug, PartialEq)]
pub struct MockDecision {
    status: MockOutcome,
    flags: Vec<Flag>,
    not_evaluated: Vec<&'static str>,
    regions: Vec<Region>,
    pending_review: Option<PendingReview>,
    ocr: Option<(Option<String>, Value)>,
    link_detection: Option<Value>,
    people: Option<Value>,
    faces: Option<Value>,
}
impl From<MockOutcome> for MockDecision {
    fn from(status: MockOutcome) -> Self {
        Self::new(status)
    }
}
impl MockDecision {
    /// A decision with `status` and no findings.
    pub fn new(status: MockOutcome) -> Self {
        Self {
            status,
            flags: Vec::new(),
            not_evaluated: Vec::new(),
            regions: Vec::new(),
            pending_review: None,
            ocr: None,
            link_detection: None,
            people: None,
            faces: None,
        }
    }
    /// The decision's status.
    pub fn status(&self) -> MockOutcome {
        self.status
    }
    /// Records findings in `category` with its `score` (0 to 1) and, optionally, scores for its
    /// qualifiers, such as `&[("violence-threat", 0.9)]`.
    ///
    /// Fails with `sdk/invalid-argument` for an unknown category or qualifier, a score outside 0
    /// to 1, a category already in the decision, or a `pending` or `failed` decision.
    pub fn flag(mut self, category: &str, score: f64, qualifiers: &[(&str, f64)]) -> Result<Self> {
        let category = self.check_new(category)?;
        if !is_score(score) {
            return Err(invalid_argument(format!(
                "{category}'s score must be from 0 to 1"
            )));
        }
        let known = QUALIFIERS
            .iter()
            .find(|(name, _)| *name == category)
            .map_or(&[][..], |(_, qualifiers)| qualifiers);
        let mut checked: Vec<(&'static str, f64)> = Vec::with_capacity(qualifiers.len());
        for &(qualifier, qualifier_score) in qualifiers {
            let Some(&qualifier) = known.iter().find(|known| **known == qualifier) else {
                // The same details as a test input's unknown qualifier.
                let mut details = serde_json::Map::new();
                details.insert("category".into(), category.into());
                details.insert("qualifier".into(), qualifier.into());
                details.insert("reason".into(), "unknown-qualifier".into());
                details.insert("allowed".into(), known.to_vec().into());
                return Err(invalid_argument(format!(
                    "Unknown {category} qualifier \"{qualifier}\"; choose from {}",
                    known.join(", ")
                ))
                .with_details(details));
            };
            if !is_score(qualifier_score) {
                return Err(invalid_argument(format!(
                    "{qualifier}'s score must be from 0 to 1"
                )));
            }
            if checked.iter().any(|(seen, _)| *seen == qualifier) {
                return Err(invalid_argument(format!("{qualifier} is listed twice")));
            }
            checked.push((qualifier, qualifier_score));
        }
        self.flags.push(Flag {
            category,
            score,
            qualifiers: checked,
        });
        Ok(self)
    }
    /// Marks `category` as not assessed (`not-evaluated` for reason `not-supported`).
    ///
    /// Fails with `sdk/invalid-argument` for an unknown category, a category already in the
    /// decision, or a `pending` or `failed` decision.
    pub fn not_evaluated(mut self, category: &str) -> Result<Self> {
        let category = self.check_new(category)?;
        self.not_evaluated.push(category);
        Ok(self)
    }
    /// Adds a stricter outcome in one jurisdiction, as `classification.moderation.regions`
    /// reports it: `status` (`limited`, `age-restricted`, `blocked` or `purged`) in `region`
    /// (`DE`, `AT`, `FR`, `GB`, `AU` or `BR`) under mandatory rule `rule`, optionally acting
    /// on `category`'s findings. Each call adds one entry, in call order. The mock CDN applies an
    /// entry stricter than the decision's own status to viewers whose `region` claim names its
    /// jurisdiction, and refuses an asset with one to a viewer without a
    /// `region` claim (`viewer/region-required`).
    ///
    /// Fails with `sdk/invalid-argument` for any other region or status, an unknown category, or
    /// a `pending` or `failed` decision.
    pub fn region(
        mut self,
        region: &str,
        status: &str,
        rule: &str,
        category: Option<&str>,
    ) -> Result<Self> {
        if !self.status.is_decided() {
            return Err(invalid_argument(format!(
                "a {} decision has no regional outcomes",
                self.status
            )));
        }
        let Some(&region) = JURISDICTIONS
            .iter()
            .find(|known| **known != "global" && **known == region)
        else {
            let known: Vec<&str> = JURISDICTIONS
                .iter()
                .copied()
                .filter(|known| *known != "global")
                .collect();
            return Err(invalid_argument(format!(
                "region must be one of {}",
                known.join(", ")
            )));
        };
        let Some(&status) = REGIONAL_STATUSES.iter().find(|known| **known == status) else {
            return Err(invalid_argument(format!(
                "a regional status must be one of {}",
                REGIONAL_STATUSES.join(", ")
            )));
        };
        let category = category.map(known_category).transpose()?;
        self.regions.push(Region {
            region,
            status,
            rule: rule.to_owned(),
            category,
        });
        Ok(self)
    }
    /// Leaves the decision waiting for human review, as `classification.moderation.pendingReview`
    /// reports: `reason` is `sampled`, or `uncertain` with the `uncertain_categories` that made it
    /// so. [`decide`](super::MockServerClient::decide) on the mock and `assets().decide` each
    /// settle the review and clear it, as with the API.
    ///
    /// Fails with `sdk/invalid-argument` for a `pending` or `failed` decision, any other reason, a
    /// `sampled` reason with uncertain categories, or an unknown category.
    pub fn pending_review(mut self, reason: &str, uncertain_categories: &[&str]) -> Result<Self> {
        if !self.status.is_decided() {
            return Err(invalid_argument(format!(
                "a {} decision can't wait for review",
                self.status
            )));
        }
        let reason = match reason {
            "sampled" if !uncertain_categories.is_empty() => {
                return Err(invalid_argument(
                    "a sampled review has no uncertain categories",
                ));
            }
            "sampled" => "sampled",
            "uncertain" => "uncertain",
            _ => return Err(invalid_argument("reason must be sampled or uncertain")),
        };
        let uncertain_categories = uncertain_categories
            .iter()
            .map(|category| known_category(category))
            .collect::<Result<_>>()?;
        self.pending_review = Some(PendingReview {
            reason,
            uncertain_categories,
        });
        Ok(self)
    }
    /// The text OCR finds in an image, for an upload that turns OCR on: `classification.ocr`
    /// reports `text_regions`, and `content.extractedText` holds `text` when the upload keeps its
    /// content.
    pub fn with_ocr(mut self, text: Option<&str>, text_regions: &[TextRegion]) -> Self {
        let regions = serde_json::to_value(text_regions).unwrap_or_else(|_| json!([]));
        self.ocr = Some((text.map(str::to_owned), regions));
        self
    }
    /// The QR codes and links link detection finds in an image or text asset, reported as
    /// `classification.linkDetection` unless the upload turns link detection off. A text asset
    /// reports only the links, in place of the ones the mock reads in its text as the API does: QR
    /// codes apply to images alone.
    pub fn with_link_detection(
        mut self,
        qr_codes: &[DetectedQrCode],
        links: &[DetectedLink],
    ) -> Self {
        self.link_detection = Some(json!({
            "qrCodes": serde_json::to_value(qr_codes).unwrap_or_else(|_| json!([])),
            "links": serde_json::to_value(links).unwrap_or_else(|_| json!([])),
        }));
        self
    }
    /// The people that person detection finds in an image, reported as
    /// `classification.personDetection` when the upload turns person detection on. Without them,
    /// the mock finds nobody.
    pub fn with_person_detection(mut self, people: &[DetectedPerson]) -> Self {
        self.people = Some(serde_json::to_value(people).unwrap_or_else(|_| json!([])));
        self
    }
    /// The faces that face detection finds in an image, reported as `classification.faceDetection`
    /// when the upload turns face detection on; a face's `age_range` only when the upload also
    /// asks for age estimation. Without them, the mock finds no faces.
    pub fn with_face_detection(mut self, faces: &[DetectedFace]) -> Self {
        self.faces = Some(serde_json::to_value(faces).unwrap_or_else(|_| json!([])));
        self
    }
    /// What `with_person_detection` set: `people` JSON.
    pub(crate) fn person_findings(&self) -> Option<&Value> {
        self.people.as_ref()
    }
    /// What `with_face_detection` set: `faces` JSON.
    pub(crate) fn face_findings(&self) -> Option<&Value> {
        self.faces.as_ref()
    }
    /// What `with_ocr` set: the text and `textRegions` JSON.
    pub(crate) fn ocr_findings(&self) -> Option<&(Option<String>, Value)> {
        self.ocr.as_ref()
    }
    /// What `with_link_detection` set: `{qrCodes, links}` JSON.
    pub(crate) fn link_findings(&self) -> Option<&Value> {
        self.link_detection.as_ref()
    }
    /// The known category named `category`, which must not be in this decision yet.
    fn check_new(&self, category: &str) -> Result<&'static str> {
        let known = known_category(category)?;
        if !self.status.is_decided() {
            return Err(invalid_argument(format!(
                "a {} decision has no findings",
                self.status
            )));
        }
        if self.not_evaluated.contains(&known) || self.flags.iter().any(|f| f.category == known) {
            return Err(invalid_argument(format!(
                "{known} is already in this decision"
            )));
        }
        Ok(known)
    }
    fn score_of(&self, category: &str) -> f64 {
        self.flags
            .iter()
            .find(|flag| flag.category == category)
            .map_or(0.0, |flag| flag.score)
    }
    /// The categories the policy acts on.
    pub(super) fn flagged_categories(&self) -> Vec<&'static str> {
        CATEGORIES
            .iter()
            .copied()
            .filter(|category| !self.not_evaluated.contains(category))
            .filter(|category| self.action(self.score_of(category)) != "allow")
            .collect()
    }
    fn action(&self, score: f64) -> &'static str {
        if self.status != MockOutcome::Allowed && score >= 0.5 {
            self.status.action()
        } else {
            "allow"
        }
    }
    /// The moderation fields a decided asset gets (`categories`, `score` and `policy`), or
    /// `None` for `pending` and `failed`. `requested_at` is when a pending review joined the queue.
    pub(super) fn report(&self, requested_at: u64) -> Option<Map<String, Value>> {
        if !self.status.is_decided() {
            return None;
        }
        let evaluated: Vec<(&str, f64)> = CATEGORIES
            .iter()
            .filter(|category| !self.not_evaluated.contains(category))
            .map(|category| (*category, self.score_of(category)))
            .collect();
        let mut categories = Map::new();
        for category in CATEGORIES {
            let result = if self.not_evaluated.contains(category) {
                json!({"status": "not-evaluated", "reason": "not-supported"})
            } else {
                let score = self.score_of(category);
                let flag = self.flags.iter().find(|flag| flag.category == *category);
                let mut result = json!({
                    "status": "evaluated", "likelihood": likelihood(score), "score": score,
                });
                if let Some(flag) = flag.filter(|flag| !flag.qualifiers.is_empty()) {
                    result["qualifiers"] = flag
                        .qualifiers
                        .iter()
                        .map(|(qualifier, some_score)| {
                            let result = json!({
                                "status": "evaluated", "someScore": some_score,
                                "likelihood": likelihood(*some_score),
                            });
                            ((*qualifier).to_owned(), result)
                        })
                        .collect::<Map<String, Value>>()
                        .into();
                }
                result
            };
            categories.insert((*category).to_owned(), result);
        }
        let policy_categories: Map<String, Value> = evaluated
            .iter()
            .map(|(category, score)| {
                let action = self.action(*score);
                let source = if *score >= 0.5 {
                    "default"
                } else {
                    "below-threshold"
                };
                (
                    (*category).to_owned(),
                    json!({
                        "score": score, "action": action, "source": {"kind": source},
                        // The mock keeps no policies: the category's setting is the decision's own
                        // action.
                        "settings": {
                            "action": self.status.action(), "allowances": [], "restrictions": [],
                        },
                    }),
                )
            })
            .collect();
        let mut report = Map::new();
        report.insert(
            "raw".into(),
            json!({"categories": categories, "hashMatches": []}),
        );
        report.insert(
            "pendingReview".into(),
            self.pending_review.as_ref().map_or(Value::Null, |review| {
                json!({
                    "requestedAt": requested_at, "reason": review.reason,
                    "uncertainCategories": review.uncertain_categories,
                })
            }),
        );
        let flagged = json!(self.flagged_categories());
        report.insert(
            "automated".into(),
            json!({
                "decision": self.status.as_str(), "source": "policy", "rule": null,
                "explanationComplete": true, "categories": policy_categories,
                // The mock keeps no policies, so no policy is named.
                "policy": null, "flaggedCategories": flagged,
            }),
        );
        report.insert("decidedBy".into(), "automated".into());
        report.insert("review".into(), Value::Null);
        let regions: Vec<Value> = self
            .regions
            .iter()
            .map(|entry| {
                let mut region = json!({
                    "region": entry.region, "status": entry.status, "rule": entry.rule,
                });
                if let Some(category) = entry.category {
                    region["category"] = category.into();
                }
                region
            })
            .collect();
        report.insert("regions".into(), regions.into());
        // The mock analyses no audio or video, so a decision has no findings timeline.
        report.insert("timeline".into(), Value::Null);
        report.insert("flaggedCategories".into(), flagged);
        // The mock masks no words.
        report.insert("masked".into(), false.into());
        Some(report)
    }
}

/// Why the mock is moderating an asset, for [`MockOptions::moderate`](super::MockOptions::moderate).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[non_exhaustive]
pub enum MockModerationTrigger {
    /// An upload completed: `assets().create`, `assets().classify`, `text().classify` or a final
    /// part.
    Upload,
    /// `assets().retry` queued a failed asset again.
    Retry,
    /// [`complete_processing`](super::MockServerClient::complete_processing) finished processing
    /// without a decision of its own.
    Complete,
}
impl MockModerationTrigger {
    /// `upload`, `retry` or `complete`.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Upload => "upload",
            Self::Retry => "retry",
            Self::Complete => "complete",
        }
    }
}

/// An asset's content as the mock moderates it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
#[non_exhaustive]
pub struct MockModerationContent {
    /// The uploaded bytes, parts joined in order; `None` without stored content, such as a
    /// website or removed content.
    pub bytes: Option<Vec<u8>>,
    /// The bytes as UTF-8 text when the asset is a `plaintext-document`.
    pub text: Option<String>,
}

/// What [`MockOptions::moderate`](super::MockOptions::moderate) receives for each asset the
/// mock moderates.
#[derive(Clone, Debug)]
#[non_exhaustive]
pub struct MockModerationInput {
    /// The asset as stored, still processing.
    pub asset: Asset,
    /// Its content.
    pub content: MockModerationContent,
    /// Why it is being moderated.
    pub trigger: MockModerationTrigger,
    /// `true` when the API would queue the work rather than answer with the decision: queued
    /// uploads, uploads of audio, video, documents, websites and plain text over 4 MiB (always
    /// moderated in the background, even when the caller waits), retries and `complete`.
    pub queued: bool,
}
impl MockModerationInput {
    /// The decision the mock makes without a `moderate` callback: queued work other than
    /// `complete` stays `pending`, and everything else is `allowed`.
    pub fn default_decision(&self) -> MockDecision {
        if self.queued && self.trigger != MockModerationTrigger::Complete {
            MockOutcome::Pending.into()
        } else {
            MockOutcome::Allowed.into()
        }
    }
}

/// What a `moderate` callback may return: a [`MockOutcome`], a [`MockDecision`], or a
/// `calmlens::Result` of either, so a callback can use `?` on the builder. An error fails the
/// request that triggered the moderation with that error.
pub trait IntoMockDecision {
    /// The decision.
    fn into_mock_decision(self) -> Result<MockDecision>;
}
impl IntoMockDecision for MockDecision {
    fn into_mock_decision(self) -> Result<MockDecision> {
        Ok(self)
    }
}
impl IntoMockDecision for MockOutcome {
    fn into_mock_decision(self) -> Result<MockDecision> {
        Ok(self.into())
    }
}
impl<T: IntoMockDecision> IntoMockDecision for Result<T> {
    fn into_mock_decision(self) -> Result<MockDecision> {
        self?.into_mock_decision()
    }
}
