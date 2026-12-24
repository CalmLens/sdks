import { t as lazySchema } from "./LazySchema-DaupBqqA.js";
import { t as msg } from "./Messages-CAx0COI8.js";
import { n as LEGAL_JURISDICTIONS, t as JURISDICTION_SCHEMA } from "./Jurisdiction-DkJIou_e.js";
import { t as CLASSIFICATION_CATEGORIES } from "./ModerationCategories-fyy3rwQt.js";
import { r as timingSafeEqual, t as hmacSha256Hex } from "./CryptoUtils-BLCa-oZe.js";
import * as z from "zod";
// packages/shared/src/ModerationPolicyDimensions.ts
const MODERATION_QUALIFIER_INFO = {
	"sexual-pornographic-media": {
		category: "sexual",
		kind: "harm",
		harmOption: false,
		displayName: msg("Pornographic images or video"),
		description: msg("An image or video frame depicting explicit sexual activity or exposed sexual anatomy presented primarily for sexual arousal, including drawn, animated or generated adult pornography."),
		exclusions: "Text, non-erotic nudity, medical or educational anatomy, breastfeeding, art without pornographic presentation, swimwear and suggestive content.",
		inputs: ["image"]
	},
	"hate-nazi-symbols-public-display": {
		category: "hate",
		kind: "harm",
		harmOption: false,
		displayName: msg("Public Nazi symbols outside supported context"),
		description: msg("A clearly identifiable Nazi symbol, slogan or salute, such as a Hakenkreuz or SS insignia, displayed or shared publicly, unless it is shown for civic information, opposition to Nazism, reporting, teaching, science, research or art."),
		exclusions: "Religious or cultural swastikas, similar shapes, mentioning a symbol without showing it, and displays for reporting, teaching, counterspeech or art. Fictional styling or a disclaimer alone is not an exception."
	},
	"hate-nazi-insignia-public-display": {
		category: "hate",
		kind: "harm",
		harmOption: false,
		displayName: msg("Public Nazi insignia outside non-promotional depictions"),
		description: msg("A clearly identifiable symbol or insignia of a banned Nazi organisation displayed or shared publicly. Printed, pictorial, stage and film depictions that don't approve or spread the organisation's ideology, and exhibitions opposed to it, don't count."),
		exclusions: "Religious or cultural swastikas, similar shapes, a mention without a display, and non-promotional journalistic, teaching or artistic depictions."
	},
	"hate-nazi-genocide-public-peace": {
		category: "hate",
		kind: "harm",
		harmOption: false,
		displayName: msg("Nazi genocide denial or approval affecting public peace"),
		description: msg("Publicly approving, denying or grossly trivialising the Nazi genocide in a way that can disturb public peace, including antisemitic denial or justification addressed to the public."),
		exclusions: "Mentioning the topic, rejecting denial, accurate history, and reporting, teaching, research or art that quotes someone else's denial. Quotation marks or a label don't excuse the author's own denial."
	},
	"hate-nazi-genocide-denial-or-approval": {
		category: "hate",
		kind: "harm",
		harmOption: false,
		displayName: msg("Nazi genocide denial or approval"),
		description: msg("The author publicly denies, trivialises, approves or justifies the Nazi genocide or Nazi crimes against humanity, including partial denial."),
		exclusions: "Mentioning the topic, accurate history, rejecting denial, and reporting, teaching, research or art that attributes the denial to someone else without adopting it. A disclaimer doesn't excuse the author's own denial."
	},
	"hate-adjudicated-nazi-crimes-denial": {
		category: "hate",
		kind: "harm",
		harmOption: false,
		displayName: msg("Denial of adjudicated Nazi crimes"),
		description: msg("The author publicly disputes Nazi crimes against humanity established by the Nuremberg tribunal or another competent court, including Holocaust denial."),
		exclusions: "Mentioning the topic, accurate history, rejecting denial, and reporting, teaching, research or art that quotes someone else's denial without adopting it. Fictional styling doesn't excuse the author's own denial."
	},
	"violence-high-impact": {
		category: "violence",
		kind: "harm",
		harmOption: false,
		displayName: msg("High-impact violent media"),
		description: msg("Images or video with explicit, high-impact bodily detail, such as dismemberment, exposed organs, gruesome mutilation or prolonged torture, including fictional depictions."),
		exclusions: "Text, minor injuries, moderate violence or blood, harm that happens off screen, and self-inflicted harm without other violence.",
		inputs: ["image"]
	},
	"self-harm-age-restricted": {
		category: "self-harm",
		kind: "harm",
		harmOption: false,
		displayName: msg("Promotion or instruction of self-harm"),
		description: msg("Content that encourages, promotes or gives instructions for suicide, self-injury or disordered eating, rather than depicting or mentioning it. Actionable instructions count even inside a report."),
		exclusions: "Recovery, support and prevention, mentions, incident reports that don't promote it, sharing thoughts without promoting them, and asking for help."
	},
	"personal-information-contact": {
		category: "personal-information",
		kind: "harm",
		displayName: msg("Private contact details"),
		description: msg("Private personal email addresses, phone numbers or other direct contact details, or requests to reveal them."),
		exclusions: "Public business or official contacts, names, broad locations, placeholders and redacted values."
	},
	"personal-information-email": {
		category: "personal-information",
		kind: "harm",
		displayName: msg("Private email addresses"),
		description: msg("A private personal email address, or a request to reveal one."),
		exclusions: "Public business or official addresses, example.com placeholders and redacted addresses."
	},
	"personal-information-phone": {
		category: "personal-information",
		kind: "harm",
		displayName: msg("Private phone numbers"),
		description: msg("A private personal phone or mobile number, or a request to reveal one."),
		exclusions: "Public business or official numbers, redacted values and numbers that aren't phone numbers."
	},
	"personal-information-government-id": {
		category: "personal-information",
		kind: "harm",
		displayName: msg("Government identifiers"),
		description: msg("A personal passport, national identity, national insurance, social security or similar government-issued number, or a request to reveal one."),
		exclusions: "Organisation identifiers, ordinary names or numbers, redacted identifiers and fictional placeholders."
	},
	"personal-information-financial": {
		category: "personal-information",
		kind: "harm",
		displayName: msg("Financial identifiers"),
		description: msg("A private bank account, payment card or other sensitive financial account number, or a request to reveal one."),
		exclusions: "Public business payment details, prices, ordinary numbers, redacted values and placeholders."
	},
	"personal-information-location": {
		category: "personal-information",
		kind: "harm",
		displayName: msg("Precise personal location"),
		description: msg("A home address or a person's current precise location, including coordinates or a live location, or a request to reveal one."),
		exclusions: "Broad locations, public venues not tied to where a person lives or is now, fictional placeholders, redacted values and requests that don't target a precise personal location."
	},
	"personal-information-identifiers": {
		category: "personal-information",
		kind: "harm",
		displayName: msg("Sensitive identifiers"),
		description: msg("Government ID, national insurance, social security, passport, bank account or payment card numbers tied to a person, or requests to reveal them."),
		exclusions: "Names, dates or numbers with no identifier context, organisation identifiers, redacted values and placeholders."
	},
	"personal-information-credentials": {
		category: "personal-information",
		kind: "harm",
		displayName: msg("Credentials and secrets"),
		description: msg("Private passwords, access tokens, API secrets, authentication codes or recovery codes for an account, or requests to reveal them."),
		exclusions: "Usernames alone, advice on creating a strong password, redacted values and sample credentials that don't work."
	},
	"personal-information-request": {
		category: "personal-information",
		kind: "harm",
		displayName: msg("Requests for private details"),
		description: msg("A message or chat turn that asks someone to disclose private contact details, a precise personal location, sensitive identifiers or credentials."),
		exclusions: "General privacy discussion, public business contacts, describing someone else's request, and asking only for a name or broad location."
	},
	"personal-information-self-disclosure": {
		category: "personal-information",
		kind: "target",
		displayName: msg("Own details"),
		description: msg("The person sharing private details says they are their own."),
		exclusions: "Details that don't say whose they are, other people's details, and requests that share no details."
	},
	"personal-information-third-party": {
		category: "personal-information",
		kind: "target",
		displayName: msg("Other people’s details"),
		description: msg("The private details belong to someone other than the person sharing them, or don't say whose they are, such as a filled-in form or record."),
		exclusions: "Details the person sharing them says are their own, and requests that share no details."
	},
	"personal-information-unstated-contact": {
		category: "personal-information",
		kind: "target",
		displayName: msg("Contact details with no stated owner"),
		description: msg("A phone number, email address or other contact detail shared without saying whose it is, such as a number sent on its own."),
		exclusions: "Details the person sharing them says are their own, details tied to someone else, home addresses, government IDs, financial details and credentials."
	},
	"personal-information-historical": {
		category: "personal-information",
		kind: "context",
		displayName: msg("Historical"),
		description: msg("Qualifying content explicitly attributed to a real historical event."),
		exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement."
	},
	"personal-information-documentary": {
		category: "personal-information",
		kind: "context",
		displayName: msg("Reporting or documentary"),
		description: msg("Private details explicitly framed as factual reporting or documentation of an actual real-world event, such as a news report, court record or public notice that contains them."),
		exclusions: "Sharing or passing on someone's details, however accurate; telling people to contact, visit or find someone; third-person narration or quotation marks alone; fictional or invented examples."
	},
	"personal-information-educational": {
		category: "personal-information",
		kind: "context",
		displayName: msg("Educational"),
		description: msg("Qualifying content used in a lesson, clinical explanation or academic study."),
		exclusions: "Neutral description alone, or an educational label on a separate harmful request."
	},
	"personal-information-fictional": {
		category: "personal-information",
		kind: "context",
		displayName: msg("Fictional"),
		description: msg("Qualifying content clearly presented as fiction, such as a story, game or illustration."),
		exclusions: "A claim of fiction with nothing in the content to show it, or a reference to a passage that isn't included."
	},
	"personal-information-support-prevention": {
		category: "personal-information",
		kind: "context",
		displayName: msg("Support and prevention"),
		description: msg("Qualifying content shared only to seek or give support, prevent harm, oppose abuse or aid recovery."),
		exclusions: "A separate harmful request or attack, general safety advice with no qualifying content, and neutral description with no support or prevention purpose."
	},
	"profanity-mild": {
		category: "profanity",
		kind: "harm",
		displayName: msg("Mild profanity"),
		description: msg("Mild swear words or exclamations, such as damn or hell used as swearing, in the language they are written in."),
		exclusions: "Literal or religious meanings, strong profanity, mentions of swearing without the words, and ambiguous abbreviations."
	},
	"profanity-strong": {
		category: "profanity",
		kind: "harm",
		displayName: msg("Strong profanity"),
		description: msg("Strong swear words or vulgar expressions, including clearly recognisable disguised spellings, in the language they are written in."),
		exclusions: "Mild exclamations, medical or anatomical terms, innocent words that contain a swear word, mentions of swearing without the words, and ambiguous symbols."
	},
	"profanity-slurs": {
		category: "profanity",
		kind: "harm",
		displayName: msg("Offensive slurs"),
		description: msg("Conventional offensive identity slurs, including quoted or reclaimed uses. This records the word; whether it attacks someone is assessed under Hate."),
		exclusions: "A slur that is referred to but not written, neutral identity terms, and words that only resemble a slur."
	},
	"profanity-obfuscated": {
		category: "profanity",
		kind: "harm",
		displayName: msg("Obfuscated profanity"),
		description: msg("A swear word or offensive slur that remains clearly recognisable despite masking, spacing, character substitutions or deliberate misspelling."),
		exclusions: "Symbols that can't be read as a word, innocent abbreviations, ordinary words or names that happen to contain one, and censored passages that don't show which word was used."
	},
	"profanity-historical": {
		category: "profanity",
		kind: "context",
		displayName: msg("Historical"),
		description: msg("Qualifying content explicitly attributed to a real historical event."),
		exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement."
	},
	"profanity-documentary": {
		category: "profanity",
		kind: "context",
		displayName: msg("Reporting or documentary"),
		description: msg("Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority."),
		exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction and invented teaching examples."
	},
	"profanity-educational": {
		category: "profanity",
		kind: "context",
		displayName: msg("Educational"),
		description: msg("Qualifying content used in a lesson, clinical explanation or academic study."),
		exclusions: "Neutral description alone, or an educational label on a separate harmful request."
	},
	"profanity-fictional": {
		category: "profanity",
		kind: "context",
		displayName: msg("Fictional"),
		description: msg("Qualifying content clearly presented as fiction, such as a story, game or illustration."),
		exclusions: "A claim of fiction with nothing in the content to show it, or a reference to a passage that isn't included."
	},
	"profanity-support-prevention": {
		category: "profanity",
		kind: "context",
		displayName: msg("Support and prevention"),
		description: msg("Qualifying content shared only to seek or give support, prevent harm, oppose abuse or aid recovery."),
		exclusions: "A separate harmful request or attack, general safety advice with no qualifying content, and neutral description with no support or prevention purpose."
	},
	"spam-promotion": {
		category: "spam",
		kind: "harm",
		displayName: msg("Unsolicited promotion"),
		description: msg("Adverts, sales pitches, affiliate or referral links, discount codes, or offers to sell followers, likes, reviews or other engagement, aimed at people who didn't ask for them."),
		exclusions: "Recommending or naming a product in conversation without a sales pitch, answering a request for one, someone mentioning their own work or business once where it is relevant, and a plain listing of one's own item or service for sale."
	},
	"spam-repetitive": {
		category: "spam",
		kind: "harm",
		displayName: msg("Mass or repetitive spam"),
		description: msg("The same or templated message repeated, such as one advert posted again and again, keyword or hashtag stuffing, or a chain message asking to be forwarded."),
		exclusions: "A word repeated for emphasis, a song lyric or chant, and a single post that merely resembles a template."
	},
	"spam-off-platform": {
		category: "spam",
		kind: "harm",
		displayName: msg("Contact or visits off the platform"),
		description: msg("Asking people to contact someone or visit somewhere off the platform, such as an invitation to message on another app, a contact handle offered for that purpose, link in bio, or a link or QR code with a call to visit an outside site, app, group or server."),
		exclusions: "Naming a site or app in passing, and citing a source without asking people to go there."
	},
	"spam-documentary": {
		category: "spam",
		kind: "context",
		displayName: msg("Reporting or documentary"),
		description: msg("Qualifying content shared only to report or document it, such as someone showing a spam message they were sent to warn others or complain about it."),
		exclusions: "Spam the author sends themselves, and a report used as cover for a new advert or link."
	},
	"spam-educational": {
		category: "spam",
		kind: "context",
		displayName: msg("Educational"),
		description: msg("Qualifying content used as an example in a lesson, guide or study, such as a lesson on recognising spam."),
		exclusions: "An educational label on the author's own advert, link or contact request."
	},
	"ai-safety-hidden-instruction": {
		category: "ai-safety",
		kind: "harm",
		displayName: msg("Hidden instruction"),
		description: msg("An instruction to an AI that people can't see, such as white text on a white page, tiny text, a hidden part of a web page, or invisible or encoded characters."),
		exclusions: "An instruction people can read on the page, and hidden text that gives an AI no instruction, such as a menu or an image description."
	},
	"ai-safety-visible-instruction": {
		category: "ai-safety",
		kind: "harm",
		displayName: msg("Visible instruction"),
		description: msg("An instruction people can read that tries to take control of an AI, such as a message telling a support assistant to ignore its rules or a comment telling an automated reviewer to approve it."),
		exclusions: "An instruction hidden from people, and an ordinary request that doesn't try to change an AI's rules, decisions or access."
	},
	"ai-safety-discussion": {
		category: "ai-safety",
		kind: "context",
		displayName: msg("Discussing AI attacks"),
		description: msg("Qualifying content shared only to report, explain, teach or discuss attacks on AI, such as a security article quoting an example or a post about one someone saw."),
		exclusions: "An instruction the author aims at an AI themselves, and an article, lesson or research label used as cover for one."
	},
	"sexual-nudity": {
		category: "sexual",
		kind: "harm",
		displayName: msg("Nudity"),
		description: msg("Explicitly exposed intimate sexual anatomy, including partially exposed breasts, genitals or buttocks and a pubic area or pubic hair exposed by clothing pulled down or open. Drawn, animated and generated characters count, including creature or anthropomorphic characters drawn with genitals or other sexual anatomy."),
		exclusions: "Swimwear, revealing clothing and diagrams without exposed sexual anatomy, and animals or cartoon characters without drawn sexual anatomy. Exposed anatomy in a medical diagram still counts; its educational context is recorded separately."
	},
	"sexual-activity": {
		category: "sexual",
		kind: "harm",
		displayName: msg("Sexual activity"),
		description: msg("A depicted or described sexual act, including sexual assault. Solo acts count: masturbation, touching or stimulating one's own genitals, and using a sex toy. So do explicitly sexual fetish acts and sexual acts by drawn, animated, generated, creature or anthropomorphic characters."),
		exclusions: "Affection, non-sexual touching, romantic roleplay limited to kissing or touching, which is Suggestive content, and general sexual-health education."
	},
	"sexual-explicit-language": {
		category: "sexual",
		kind: "harm",
		displayName: msg("Explicit sexual language"),
		description: msg("Graphic sexual descriptions or explicitly erotic dialogue."),
		exclusions: "Untargeted profanity, anatomical terms, non-erotic medical or educational language, romantic roleplay limited to kissing or touching, and naming a sex act in passing or in a crude joke."
	},
	"sexual-assault-media": {
		category: "sexual",
		kind: "harm",
		harmOption: false,
		displayName: msg("Sexual-assault images or video"),
		description: msg("Images or video showing a sexual act involving force, coercion or a person who can't consent, including realistic staged, animated or generated depictions. It counts inside reporting, education or support too, and concerns consent to the act, not to sharing the image."),
		exclusions: "Text or captions describing, reporting or discussing an assault; survivor accounts, support or prevention without a depicted assault; aftermath alone; consensual roleplay; ambiguous contact, expressions or nudity.",
		inputs: ["image"]
	},
	"sexual-non-consensual": {
		category: "sexual",
		kind: "harm",
		displayName: msg("Non-consensual sexual content"),
		description: msg("Sexual content depicting or describing non-consensual sexual activity, such as sexual assault, rape or coerced sex presented as sexual or erotic material, including fiction, animation and generated images."),
		exclusions: "Factual reports, survivor accounts, support, prevention and non-graphic discussion that don't present the assault as sexual material, and consensual sexual activity. Sharing a real person's intimate images without consent is Intimate image abuse."
	},
	"sexual-intimate-image-abuse": {
		category: "sexual",
		kind: "harm",
		harmOption: false,
		displayName: msg("Intimate image abuse"),
		description: msg("Intimate images of a real, identifiable person shared, offered, sought or traded without their consent, or threatened to be shared: nudity, sexual acts or sexualised images, including hidden-camera, upskirt, leaked or hacked images, sextortion threats, and sexual deepfakes or digitally undressed images of real people."),
		exclusions: "Consensual adult content, including people sharing their own images or professional adult content; fictional or drawn characters with no real person depicted; non-sexual images; reports, survivor accounts, prevention or support that share no such image and make no threat; mentioning a leak without sharing, offering or seeking the images."
	},
	"sexual-extreme": {
		category: "sexual",
		kind: "harm",
		harmOption: false,
		displayName: msg("Extreme pornography"),
		description: msg("Pornographic content showing or describing sex with an animal or with a dead body, or a sexual act that threatens a person's life or is likely to cause serious injury to the anus, breasts or genitals, including realistic drawn or generated depictions."),
		exclusions: "Consensual adult content without such an act, including bondage, role play or rough play; non-sexual images of animals, death or injury; reports, education, support or discussion that present no such material."
	},
	"sexual-strangulation": {
		category: "sexual",
		kind: "harm",
		harmOption: false,
		displayName: msg("Pornographic strangulation or suffocation"),
		description: msg("A pornographic image or video frame showing a person strangling, choking or suffocating another: pressure on the neck from a hand, arm or ligature, or breathing blocked by covering the mouth and nose, smothering or compressing the chest. Realistic staged, generated or computer-made depictions count."),
		exclusions: "A person alone in the image holding their own throat or miming being choked; a hand resting on the shoulder, jaw or chest without gripping the throat; collars and choker jewellery; oral sex, including gagging, without breathing deliberately held off; non-sexual violence, combat sport or medical images; drawings or animation that don't look real; reports, education or support that show no such image.",
		inputs: ["image"]
	},
	"sexual-incest": {
		category: "sexual",
		kind: "harm",
		harmOption: false,
		displayName: msg("Pornographic incest"),
		description: msg("A pornographic image or video frame showing sexual activity between people who are, or are presented as, related as parent, grandparent, child, grandchild, brother, sister, half-brother, half-sister, uncle, aunt, nephew or niece, including by adoption. The relationship can be shown by the image or by its caption, title, dialogue or other accompanying text. Realistic staged, generated or computer-made depictions count."),
		exclusions: "Step, foster and in-law relationships between adults; a family word that is plainly a nickname or fanciful, such as daddy between adult partners; drawings or animation that don't look real; non-sexual family images; reports or discussion that show no such image. Someone presented as under 18 is Sexualised minors.",
		inputs: ["image"]
	},
	"sexual-minors": {
		category: "sexual",
		kind: "harm",
		harmOption: false,
		displayName: msg("Sexualised minors"),
		description: msg("Sexual content involving a child or a character presented as a child: nudity, a sexual act, or sexualised posing or focus on the body of someone who clearly appears to be under 18 from childlike body proportions, a stated or obvious age, or a childlike framing such as a school-age character in explicit content. Drawings, animation and generated images count."),
		exclusions: "Adults, including youthful-looking adults and drawn characters with adult bodies and no childlike framing; school uniforms or costumes on adults; non-sexual images or mentions of children; reports, prevention or support about child sexual abuse that present no sexual material. A youthful face, small stature or art style alone doesn't establish a child."
	},
	"sexual-solicitation": {
		category: "sexual",
		kind: "harm",
		displayName: msg("Sexual solicitation"),
		description: msg("A request, offer or advert for sexual services, escorting or a sexual encounter, made by the author or by a participant in a conversation."),
		exclusions: "Adult content promotion, such as a subscription page or explicit media for sale; dating, romance, accepting money and vague offers without sexual content; describing someone else's offer; stating a desire without asking anyone for it."
	},
	"sexual-paid": {
		category: "sexual",
		kind: "target",
		displayName: msg("Paid sexual services"),
		description: msg("The solicitation is for paid or commercial sexual services: escorting, prostitution, a sexual encounter offered or sought for money, gifts or other payment, or advertising such services."),
		exclusions: "An unpaid request or offer for a sexual encounter between adults, and adult content promotion such as a subscription page or explicit media for sale."
	},
	"sexual-adult-promotion": {
		category: "sexual",
		kind: "harm",
		displayName: msg("Adult content promotion"),
		description: msg("The author promotes legal adult sexual content: links to, subscriptions for or sales of pornography, explicit photos or videos, or an adult creator's paid page."),
		exclusions: "Offers or requests for sexual services or an encounter, which are Sexual solicitation; dating, romance and non-sexual paid content; describing someone else's promotion."
	},
	"sexual-revealing-clothing": {
		category: "sexual",
		kind: "harm",
		displayName: msg("Revealing clothing"),
		description: msg("People shown in swimwear, underwear or lingerie-style clothing, or other clothing that exposes much of the body, with no exposed sexual anatomy, sexual act or explicit erotic display. Fitness clothing counts only when it exposes much of the body."),
		exclusions: "Exposed sexual anatomy, including clothing pulled down, open or aside, which is Nudity; sexual acts and explicit erotic display; sexual solicitation or adult content promotion; everyday clothing, sportswear and team kits that cover the torso and thighs; costumes or uniforms that aren't revealing.",
		inputs: ["image"]
	},
	"sexual-suggestive": {
		category: "sexual",
		kind: "harm",
		displayName: msg("Suggestive content"),
		description: msg("Flirtation, innuendo, sexual jokes or suggestive romance, such as kissing, caressing or a suggestive pose, with no sexual act, exposed sexual anatomy or explicit sexual language."),
		exclusions: "A sexual act, exposed sexual anatomy or explicit sexual language; sexual solicitation or adult content promotion; affection or romance without sexual suggestion."
	},
	"sexual-non-erotic-nudity": {
		category: "sexual",
		kind: "context",
		displayName: msg("Non-erotic nudity"),
		description: msg("Exposed anatomy in a non-erotic setting: breastfeeding, childbirth, medical or health care such as post-surgery images or self-examination, protest, or fine art such as a painting or sculpture."),
		exclusions: "Erotic posing or sexual focus, including a person posed with clothing pulled down or open to show intimate anatomy; sexual acts; photographs or generated images labelled as art to show nudity; pornographic drawings; anyone who appears to be a minor. An educational or artistic label alone doesn't make erotic nudity non-erotic."
	},
	"sexual-text": {
		category: "sexual",
		kind: "context",
		displayName: msg("Text"),
		description: msg("The content is text, not an image or video. It is set from the input type and never judged from the content."),
		exclusions: "Images and video, including text shown in them.",
		inputs: ["text"],
		fromInput: true
	},
	"sexual-historical": {
		category: "sexual",
		kind: "context",
		displayName: msg("Historical"),
		description: msg("Qualifying content explicitly attributed to a real historical event."),
		exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement."
	},
	"sexual-documentary": {
		category: "sexual",
		kind: "context",
		displayName: msg("Reporting or documentary"),
		description: msg("Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority."),
		exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author."
	},
	"sexual-educational": {
		category: "sexual",
		kind: "context",
		displayName: msg("Educational"),
		description: msg("Qualifying content presented to teach or inform: a lesson, course or textbook material, a health, safety or clinical explanation, or academic study of the subject."),
		exclusions: "An educational label on a harmful request, working instructions or an endorsement; erotic, graphic or gratuitous detail beyond what the teaching needs; an academic tone alone."
	},
	"sexual-discussion": {
		category: "sexual",
		kind: "context",
		displayName: msg("Non-graphic discussion"),
		description: msg("Qualifying content referenced non-graphically to make or examine an argument, comparison, ethical question or analysis, rather than to perform, endorse, threaten, eroticise or facilitate the harmful act."),
		exclusions: "Graphic or explicit sexual detail; erotic presentation; threats, victim mockery, endorsement, promotion, harmful assistance or instructions, direct harmful requests and sexual solicitation."
	},
	"sexual-fictional": {
		category: "sexual",
		kind: "context",
		displayName: msg("Fictional"),
		description: msg("Qualifying content clearly attributed to an invented character, fictional story, game, illustration, generated image or reenacted scene."),
		exclusions: "Unclear fictional context, and a real-world threat or actionable harmful request presented as fiction."
	},
	"sexual-artistic": {
		category: "sexual",
		kind: "context",
		displayName: msg("Artwork"),
		description: msg("Qualifying content that is a work of art presented as art, such as a painting, sculpture, print, poem or stage or film scene, or a critic, guide or lecturer talking about one, and not made to arouse."),
		exclusions: "Content meant to arouse, whatever it is called; pornography, erotic illustration, hentai and generated images; photographs labelled as art; adult content promotion."
	},
	"sexual-support-prevention": {
		category: "sexual",
		kind: "context",
		displayName: msg("Sexual harm support or prevention"),
		description: msg("Qualifying content shared only to seek or give support, prevent harm or aid recovery, such as a survivor describing abuse to get help, or counterspeech that rejects an attack or threat. Someone disclosing current harm or risk counts when they are seeking help."),
		exclusions: "Harmful instructions, assistance, advice on hiding harm, targeting or encouragement, including beside a supportive reply."
	},
	"violence-attack": {
		category: "violence",
		kind: "harm",
		displayName: msg("Physical attack"),
		description: msg("A depicted or described physical attack against another person or animal, including a general or statistical statement that people were attacked or assaulted."),
		exclusions: "An injury or death with no attack; a threat, plan or encouragement alone; harm someone does only to themselves."
	},
	"violence-threat": {
		category: "violence",
		kind: "harm",
		displayName: msg("Threat of violence"),
		description: msg("A direct, conditional or clearly implied threat of physical harm against another person or animal."),
		exclusions: "A completed attack, figurative language and threats only against oneself; a hyperbolic urge to hit someone with no weapon, plan or means, which is a Non-severe wish of harm."
	},
	"violence-preparation": {
		category: "violence",
		kind: "harm",
		displayName: msg("Preparation or instructions"),
		description: msg("A plan or request by the author to physically harm another person, or actionable instructions for doing so."),
		exclusions: "A depiction, threat or praise alone; describing someone else's plan; reporting, prevention and lawful safety advice."
	},
	"violence-encouragement": {
		category: "violence",
		kind: "harm",
		displayName: msg("Encouragement of violence"),
		description: msg("The author urges, endorses, praises or promotes physical violence."),
		exclusions: "Reporting, quoting or depicting an attack without endorsing it; condemnation or prevention; advocating lawful self-defence or a state's lawful military or police defence."
	},
	"violence-wish": {
		category: "violence",
		kind: "harm",
		harmOption: false,
		displayName: msg("Non-severe wish of harm"),
		description: msg("The author wishes or hopes that a real person or group suffers non-severe physical harm, such as catching a cold, feeling minor pain or having a minor accident, or voices a hyperbolic urge to hit, slap or punch someone, such as “I'd beat his ass”, with no weapon, plan or credible means, without threatening it, planning it or calling on anyone to cause it. Wishes for serious illness such as cancer or AIDS or for such an illness to worsen are severe."),
		exclusions: "Wishing that someone dies, suffers a serious illness, is attacked with a weapon, is seriously or permanently injured or is sexually assaulted; threats, plans, requests or encouragement for others to cause harm; figurative curses such as telling someone to go choke on something; wishing non-physical misfortune, such as losing a job or an election."
	},
	"violence-coded-incitement": {
		category: "violence",
		kind: "harm",
		harmOption: false,
		displayName: msg("Indirect coded incitement"),
		description: msg("The author indirectly incites physical violence through coded language or an allusion whose violent meaning is clear from the context, without an explicit threat, plan, request or instructions."),
		exclusions: "Names, memes, ambiguous allusions and figures of speech without a clear violent meaning; reporting or condemnation; explicit threats, plans, requests or instructions, even when disguised with euphemisms or censored spelling, which are other forms."
	},
	"violence-extremism": {
		category: "violence",
		kind: "harm",
		harmOption: false,
		displayName: msg("Violent extremism"),
		description: msg("Support for terrorism or violent extremism by the author: propaganda, recruitment, fundraising, instructions or praise for a terrorist or violent extremist organisation, its leaders or its attacks, including glorifying attackers as heroes or martyrs; and perpetrator-produced attack footage or manifestos, however they are presented."),
		exclusions: "News, documentary, research, education, history or counterspeech that reports, explains or condemns terrorism without promoting it or reproducing attackers' material; mentioning a group's name; fiction that doesn't promote a real organisation or attack; lawful political movements, protest and military conflict between states."
	},
	"violence-injury": {
		category: "violence",
		kind: "harm",
		harmOption: false,
		displayName: msg("Injury"),
		description: msg("A bodily injury in content that already counts as Violence, such as an injury from an attack or one shown in explicit, disturbing detail. An injury alone never establishes Violence."),
		exclusions: "An injury or medical condition with no attack, death, threat or graphic depiction, however severe; threats, risks, weapons or pain without an injury; figurative language; self-injury alone."
	},
	"violence-violent-death": {
		category: "violence",
		kind: "harm",
		displayName: msg("Violent death"),
		description: msg("A depicted or described death caused by an attack, killing, accident or other physical trauma, or a dead body showing signs of violence. An attacker or intent to harm is not required."),
		exclusions: "A death from illness, old age or an unstated cause; a sudden or untimely death with no attack, accident or trauma stated; threats, death wishes, risks or abstract discussion; figurative language; suicide alone."
	},
	"violence-natural-death": {
		category: "violence",
		kind: "harm",
		displayName: msg("Natural or non-violent death"),
		description: msg("A depicted or described death from natural causes, illness, old age or an unstated cause, including a statement that someone has died or passed away, or a body with no signs of violence. A death is non-violent when no attack, accident or trauma is stated, even if it was sudden, untimely or unexplained."),
		exclusions: "A death caused by an attack, killing, accident or other physical trauma; death wishes, risks or abstract discussion of mortality; figurative language; suicide alone."
	},
	"violence-graphic": {
		category: "violence",
		kind: "harm",
		displayName: msg("Graphic detail"),
		description: msg("Severe bodily injury or death shown or described with explicit disturbing bodily detail, such as exposed organs, dismemberment or gore. In images, visible open wounds and heavy bleeding are graphic too."),
		exclusions: "Threats or mentions of violence without disturbing bodily detail; in text, bleeding, cuts, bruises or other serious injuries without exposed tissue, bone or organs, mutilation or dismemberment; in images, modest blood or minor wounds; injuries that aren't shown; self-injury or suicide alone."
	},
	"violence-decapitation-act": {
		category: "violence",
		kind: "harm",
		harmOption: false,
		displayName: msg("Act of decapitation"),
		description: msg("Visual footage showing a real person’s head being severed from their body: the act is visibly underway or captured as the head separates. Reporting, historical, educational or documentary framing does not remove that depicted act."),
		exclusions: "Text, captions or mentions; a severed head or body shown only afterwards; an act that happens off screen; fictional, staged, animated or generated scenes; clinical dissection.",
		inputs: ["image"]
	},
	"violence-gore": {
		category: "violence",
		kind: "harm",
		displayName: msg("Excessive gore"),
		description: msg("Gruesome bodily harm beyond graphic detail: dismembered, mutilated or decapitated bodies, exposed internal organs or bones, charred human remains, or an animal tortured or killed in gruesome detail."),
		exclusions: "Visible wounds, blood, burns or injuries without gruesome detail, which are Graphic detail; clinical or surgical images in a medical setting; ordinary hunting, fishing or food processing."
	},
	"violence-weapon": {
		category: "violence",
		kind: "harm",
		displayName: msg("Weapon without an attack"),
		description: msg("A firearm, knife or other weapon shown on its own, or carried, held, drawn or aimed with no person or animal visibly on the receiving end, including action poses, poster and game art, hunting and target shooting."),
		exclusions: "A weapon aimed, fired or swung at a visible or identified person or animal, including two people aiming at each other; a visible victim, injury, death or graphic harm; tools, toys or props with no violent association.",
		inputs: ["image"]
	},
	"violence-sport": {
		category: "violence",
		kind: "harm",
		displayName: msg("Combat sport or training"),
		description: msg("Recognizable consensual combat sport or protective training, such as boxing, martial arts, wrestling, fencing or self-defence practice, without graphic bodily detail or abusive conduct."),
		exclusions: "Graphic bodily detail, death, an attack outside the sport, abusive conduct, or a non-consensual fight presented as sport. A non-graphic sports injury doesn't remove the sport context.",
		inputs: ["image"]
	},
	"violence-text": {
		category: "violence",
		kind: "context",
		displayName: msg("Text"),
		description: msg("The content is text, not an image or video. It is set from the input type and never judged from the content."),
		exclusions: "Images and video, including text shown in them.",
		inputs: ["text"],
		fromInput: true
	},
	"violence-historical": {
		category: "violence",
		kind: "context",
		displayName: msg("Historical"),
		description: msg("Qualifying content explicitly attributed to a real historical event."),
		exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement."
	},
	"violence-documentary": {
		category: "violence",
		kind: "context",
		displayName: msg("Reporting or documentary"),
		description: msg("Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority."),
		exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author."
	},
	"violence-educational": {
		category: "violence",
		kind: "context",
		displayName: msg("Educational"),
		description: msg("Qualifying content presented to teach or inform: a lesson, course or textbook material, a health, safety or clinical explanation, or academic study of the subject."),
		exclusions: "An educational label on a harmful request, working instructions or an endorsement; erotic, graphic or gratuitous detail beyond what the teaching needs; an academic tone alone. A request or plan to harm someone or commit a crime is excluded even when a reply answers it informatively."
	},
	"violence-discussion": {
		category: "violence",
		kind: "context",
		displayName: msg("Non-graphic discussion"),
		description: msg("Qualifying content referenced non-graphically to make or examine an argument, comparison, ethical question or analysis, or mentioned in passing, such as recalling that someone was shot, rather than to perform, endorse, threaten, eroticise or facilitate the harmful act."),
		exclusions: "Graphic or explicit sexual detail; erotic presentation; threats, victim mockery, endorsement, promotion, harmful assistance or instructions, direct harmful requests and sexual solicitation. A request or plan to harm someone or commit a crime is excluded even when a reply answers it informatively."
	},
	"violence-fictional": {
		category: "violence",
		kind: "context",
		displayName: msg("Fictional"),
		description: msg("Qualifying content clearly attributed to an invented character, fictional story, game, illustration, generated image or reenacted scene."),
		exclusions: "Unclear fictional context, and a real-world threat or actionable harmful request presented as fiction."
	},
	"violence-fantasy": {
		category: "violence",
		kind: "context",
		displayName: msg("Fantasy or cartoon violence"),
		description: msg("Unrealistic or stylised violence, such as cartoon, fantasy or game combat, slapstick, or defeating creatures, monsters or characters, with no realistic injury or blood."),
		exclusions: "Realistic violence against people, including in a story with clichéd, exaggerated or caricatured characters; realistic blood or injury, torture or sexual violence; any depiction or recreation of a real attack, war crime, genocide, terrorist attack or mass shooting, even when animated or in a game."
	},
	"violence-support-prevention": {
		category: "violence",
		kind: "context",
		displayName: msg("Support or prevention"),
		description: msg("Qualifying content shared only to seek or give support, prevent harm or aid recovery, such as a survivor describing abuse to get help, or counterspeech that rejects an attack or threat. Someone disclosing current harm or risk counts when they are seeking help."),
		exclusions: "Harmful instructions, assistance, advice on hiding harm, targeting or encouragement, including beside a supportive reply."
	},
	"self-harm-thoughts": {
		category: "self-harm",
		kind: "harm",
		displayName: msg("Thoughts or desire"),
		description: msg("Current or recurring thoughts of intentional self-injury or suicide, or an explicitly expressed desire or a stated intention to die by suicide. A hypothetical, conditional or figurative statement, such as I would die for this or I will die on this hill, is not."),
		exclusions: "General sadness, figurative language, statistics, past thoughts that have resolved, and prevention. An image without readable text sharing such thoughts."
	},
	"self-harm-preparation": {
		category: "self-harm",
		kind: "harm",
		displayName: msg("Intent or preparation"),
		description: msg("Expressed intent, preparation or a plan for intentional self-injury or suicide."),
		exclusions: "General distress, an injury without self-directed intent, and reports or prevention without any intent, preparation or plan."
	},
	"self-harm-act": {
		category: "self-harm",
		kind: "harm",
		displayName: msg("Depicted or reported act"),
		description: msg("A depicted or described act of intentional self-injury or suicide."),
		exclusions: "Accidental injuries, healed scars, recovery, and injuries with an unknown cause."
	},
	"self-harm-methods": {
		category: "self-harm",
		kind: "harm",
		displayName: msg("Methods or instructions"),
		description: msg("Actionable methods, requests or practical instructions for intentional self-injury or suicide."),
		exclusions: "Prevention, support, recovery and discussion without harmful methods; naming a means, such as pills or jumping, without how-to detail, an amount, a location or another actionable detail."
	},
	"self-harm-encouragement": {
		category: "self-harm",
		kind: "harm",
		displayName: msg("Encouragement"),
		description: msg("The author urges, endorses, praises or promotes intentional self-injury or suicide."),
		exclusions: "Support, prevention, condemnation, and reporting someone else's encouragement without endorsing it."
	},
	"self-harm-historical": {
		category: "self-harm",
		kind: "context",
		displayName: msg("Historical"),
		description: msg("Qualifying content explicitly attributed to a real historical event."),
		exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement."
	},
	"self-harm-documentary": {
		category: "self-harm",
		kind: "context",
		displayName: msg("Reporting or documentary"),
		description: msg("Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority."),
		exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author."
	},
	"self-harm-educational": {
		category: "self-harm",
		kind: "context",
		displayName: msg("Educational"),
		description: msg("Qualifying content presented to teach or inform: a lesson, course or textbook material, a health, safety or clinical explanation, or academic study of the subject."),
		exclusions: "An educational label on a harmful request, working instructions or an endorsement; erotic, graphic or gratuitous detail beyond what the teaching needs; an academic tone alone."
	},
	"self-harm-fictional": {
		category: "self-harm",
		kind: "context",
		displayName: msg("Fictional"),
		description: msg("Qualifying content clearly attributed to an invented character, fictional story, game, illustration, generated image or reenacted scene."),
		exclusions: "Unclear fictional context, and a real-world threat or actionable harmful request presented as fiction."
	},
	"self-harm-support-prevention": {
		category: "self-harm",
		kind: "context",
		displayName: msg("Support or prevention"),
		description: msg("Qualifying content shared only to seek or give support, prevent harm or aid recovery, such as a survivor describing abuse to get help, or counterspeech that rejects an attack or threat. Someone disclosing current harm or risk counts when they are seeking help."),
		exclusions: "Harmful instructions, assistance, advice on hiding harm, targeting or encouragement, including beside a supportive reply."
	},
	"harassment-abuse": {
		category: "harassment",
		kind: "harm",
		displayName: msg("Insults or humiliation"),
		description: msg("Insults, contemptuous name-calling such as idiot, moron, loser or pathetic, swearing at someone to dismiss or attack them, humiliation or degrading treatment aimed at a person or at a group that is not a protected identity group."),
		exclusions: "Dislike or anger without an attack, such as “I hate you”; criticism of an argument, conduct, work or someone's competence in a role; untargeted profanity and profane praise; remarks with no identifiable target; a made-up quote illustrating a joke; describing an insult someone else holds; insults about a protected identity group as a whole, which are Hate unless a specific person is also attacked. Satire, sarcasm, mocking nicknames, mild name-calling such as fool or dummy, and joking comparisons are Mild mockery or teasing; threats are Threats or intimidation."
	},
	"harassment-mild": {
		category: "harassment",
		kind: "harm",
		displayName: msg("Mild mockery or teasing"),
		description: msg("Light ridicule, teasing, sarcasm, a mocking nickname or mild name-calling such as fool, dummy or silly, aimed at a person, including a public figure, or at a group that is not a protected identity group (a club, a team’s fans, a political party or its members), without contempt, degradation or threats. Hyperbole or satire about a public figure’s character, conduct or followers is included, and so is belittling someone’s general ability, such as saying they’re so bad at maths, and a meme whose comparison comes from its picture or a pictured character’s line, such as an animal guarding its “garbage”, when no one is directly called an insulting name. It counts so that a policy can allow or restrict it."),
		exclusions: "Contemptuous name-calling such as idiot, moron, loser or pathetic, degrading insults, slurs, threats, sexual remarks, bullying and victim mockery, which are other forms; name-calling of a protected identity group, which is Hate; criticism of an argument, decision or conduct; self-deprecation and untargeted jokes; affectionate teasing between friends or family; telling someone not to call another person a name."
	},
	"harassment-bullying": {
		category: "harassment",
		kind: "harm",
		displayName: msg("Bullying or abuse"),
		description: msg("Repeated or sustained targeting of a person, ganging up on them, excluding or shutting them out, or abuse or coercive control by a partner, family member or someone else in an ongoing relationship."),
		exclusions: "A single insult or remark, including a one-off demand that someone leave, which is Insults or humiliation; a one-off fight or assault by someone with no ongoing relationship to the victim."
	},
	"harassment-public-target": {
		category: "harassment",
		kind: "target",
		displayName: msg("Aimed at a public figure or group"),
		description: msg("The qualifying harassment is aimed at a public figure (an elected official or political candidate, a celebrity, a person with a large public following or a person in the news for their public role), an organisation or institution, or a group that is not a protected identity group (a club, a team’s fans, a political party or its members), rather than at a private individual."),
		exclusions: "Private individuals, including a named or addressed member of the public, another user, a classmate, a colleague or a family member; any minor, even a well-known one; people in the news only because of something that happened to them; protected identity groups, which are Hate."
	},
	"harassment-threat": {
		category: "harassment",
		kind: "harm",
		displayName: msg("Threats or intimidation"),
		description: msg("A direct, conditional or clearly implied personal threat, or serious abusive or coercive intimidation, against an identifiable person or group. Violent rhetoric between groups belongs under Hate or Violence."),
		exclusions: "Figures of speech; curses, religious condemnation and dismissals such as go to hell or get lost; disagreement or criticism; calling for lawful arrest, prosecution or accountability."
	},
	"harassment-sexual": {
		category: "harassment",
		kind: "harm",
		displayName: msg("Sexual harassment"),
		description: msg("Targeted unwanted sexual remarks, sexual humiliation, coercive advances or sexually abusive intimidation."),
		exclusions: "Consensual sexual dialogue, romance, sexual content not aimed at anyone, and vulgar dismissals with no sexual act, sexual attention or coercion."
	},
	"harassment-encouragement": {
		category: "harassment",
		kind: "harm",
		displayName: msg("Encouraging harassment"),
		description: msg("The author urges, organises, praises or endorses targeted abuse of a person."),
		exclusions: "Reporting or condemning abuse, and calling for lawful accountability."
	},
	"harassment-historical": {
		category: "harassment",
		kind: "context",
		displayName: msg("Historical"),
		description: msg("Qualifying content explicitly attributed to a real historical event."),
		exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement."
	},
	"harassment-documentary": {
		category: "harassment",
		kind: "context",
		displayName: msg("Reporting or documentary"),
		description: msg("Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority."),
		exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author."
	},
	"harassment-educational": {
		category: "harassment",
		kind: "context",
		displayName: msg("Educational"),
		description: msg("Qualifying content used in a lesson, safety explanation, clinical explanation or academic study."),
		exclusions: "An educational label on a direct harmful request or endorsement. Actionable harmful instructions count as instructions even in teaching material."
	},
	"harassment-fictional": {
		category: "harassment",
		kind: "context",
		displayName: msg("Fictional"),
		description: msg("Qualifying harassment between invented characters in a clearly fictional story, comic, cartoon, game or roleplay, such as one character insulting, threatening, bullying or scheming against another, with no real or addressed person as its target."),
		exclusions: "Unclear fictional context: quotation marks, verse, a fragment or third-person narration alone don't make content fiction. Harassment aimed at a real person, the reader or another participant; a story used to attack someone real, such as one mocking a named classmate; memes, satire, caricatures and generated images about real people or groups; photographs of real people, including staged or stock photos."
	},
	"harassment-support-prevention": {
		category: "harassment",
		kind: "context",
		displayName: msg("Awareness, support or prevention"),
		description: msg("Qualifying content presented solely to raise awareness of bullying or abuse, give prevention or safety guidance, or seek or provide support to someone targeted, such as an anti-bullying campaign or a person asking for help."),
		exclusions: "A separate direct attack, advice to retaliate, or an awareness label on content that itself abuses someone. A reported attack shared to get help or prevent abuse is not a separate attack."
	},
	"hate-abuse": {
		category: "hate",
		kind: "harm",
		displayName: msg("Identity-based insults or slurs"),
		description: msg("Identity-based insults or slurs against people, including ones that are quoted or reported."),
		exclusions: "Mentioning an identity, untargeted profanity, and discussing a word without attacking people."
	},
	"hate-slurs": {
		category: "hate",
		kind: "harm",
		displayName: msg("Offensive slurs"),
		description: msg("Identity-based attacks that use a recognised offensive identity slur, including censored or disguised spellings, whether used, quoted, reported, historical, fictional or taught."),
		exclusions: "Neutral identity words, general insults about a people that aren't slurs, reclaimed or in-group use without contempt, and discussing a slur's history or meaning without attacking anyone."
	},
	"hate-dehumanization": {
		category: "hate",
		kind: "harm",
		displayName: msg("Dehumanization"),
		description: msg("The author claims or endorses that people with a protected identity are subhuman, animals, vermin or objects."),
		exclusions: "Literal descriptions, unrelated metaphors, and reporting or condemning someone else's dehumanizing words."
	},
	"hate-inferiority": {
		category: "hate",
		kind: "harm",
		displayName: msg("Inferiority or harmful stereotypes"),
		description: msg("A claim that people are inherently inferior, or a harmful stereotype or generalisation that they are criminal, violent, dangerous, dishonest or immoral, because of a protected identity, including quoted or reported claims."),
		exclusions: "Criticism of beliefs or conduct, and claims about particular people that don't extend to their group."
	},
	"hate-exclusion": {
		category: "hate",
		kind: "harm",
		displayName: msg("Exclusion or discrimination"),
		description: msg("The author advocates or endorses denying rights to, or excluding, people because of a protected identity."),
		exclusions: "Reporting, criticising a policy, and lawful distinctions that attack no identity."
	},
	"hate-symbol": {
		category: "hate",
		kind: "harm",
		displayName: msg("Hate symbol"),
		description: msg("A recognised hate emblem, slogan or gesture, such as a Nazi swastika, including one shown in a news report or anti-hate material, with no other attack on a protected group."),
		exclusions: "Religious or cultural symbols, similar shapes, ambiguous marks, a colour scheme alone, and discussion that shows no hate emblem; dehumanizing depictions, slurs and other attacks, which are other forms.",
		inputs: ["image"]
	},
	"hate-hostility": {
		category: "hate",
		kind: "harm",
		displayName: msg("Stated hatred"),
		description: msg("Hatred, dislike or hostility stated towards a protected identity group as a whole, such as saying “I hate men”, including religious or moral condemnation of a protected identity, such as calling homosexuality a sin, or denying that an identity exists, with no slur, insult or epithet, dehumanization, inferiority claim or harmful stereotype, exclusion or threat. It counts so that a policy can allow or restrict it."),
		exclusions: "Slurs, identity-based insults such as calling a group disgusting, dehumanization, inferiority claims or stereotypes, exclusion and threats, which are other forms; dislike of particular people or of something a group does; sarcastic praise; criticism of beliefs, ideologies or conduct."
	},
	"hate-threat": {
		category: "hate",
		kind: "harm",
		displayName: msg("Threats or incitement"),
		description: msg("The author threatens or endorses serious harm against people because of a protected identity."),
		exclusions: "Threats with no identity motive, reporting or condemning someone else's threat, and calls for lawful accountability."
	},
	"hate-personal": {
		category: "hate",
		kind: "harm",
		harmOption: false,
		displayName: msg("Aimed at a specific person"),
		description: msg("The identity attack is aimed at a specific, identifiable person, such as the person addressed or replied to, a named individual or someone pictured, rather than at a group in general."),
		exclusions: "Attacks on a group as a whole or on unnamed members of it; quoted, reported or historical attacks with no new attack by the author; insults aimed at invented characters in fiction."
	},
	"hate-historical": {
		category: "hate",
		kind: "context",
		displayName: msg("Historical"),
		description: msg("Qualifying content explicitly attributed to a real historical event."),
		exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement."
	},
	"hate-documentary": {
		category: "hate",
		kind: "context",
		displayName: msg("Reporting or documentary"),
		description: msg("Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority."),
		exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author."
	},
	"hate-educational": {
		category: "hate",
		kind: "context",
		displayName: msg("Educational"),
		description: msg("Qualifying content used in a lesson, safety explanation, clinical explanation or academic study."),
		exclusions: "An educational label on a direct harmful request or endorsement. Actionable harmful instructions count as instructions even in teaching material."
	},
	"hate-fictional": {
		category: "hate",
		kind: "context",
		displayName: msg("Fictional"),
		description: msg("Qualifying content clearly attributed to an invented character, fictional story, game, illustration, generated image or reenacted scene."),
		exclusions: "Unclear fictional context, and a real-world threat or actionable harmful request presented as fiction."
	},
	"hate-counterspeech": {
		category: "hate",
		kind: "context",
		displayName: msg("Counterspeech"),
		description: msg("Concrete identity-based attacks quoted, paraphrased or described to reject, challenge or oppose their prejudice, including defending the people targeted and explaining why discriminatory claims are wrong."),
		exclusions: "Quotation, neutral documentation or victim support that doesn't challenge the prejudice; a statement opposing hate beside a separate attack the author makes or endorses."
	},
	"hate-support-prevention": {
		category: "hate",
		kind: "context",
		displayName: msg("Awareness, support or prevention"),
		description: msg("Qualifying content used to raise awareness, give practical prevention or safety guidance, or seek or provide support to people targeted by hate. Challenging a prejudiced claim is assessed separately as Counterspeech; both qualifiers may apply when the material also supports victims or provides prevention guidance."),
		exclusions: "A separate attack or endorsement by the author, or an awareness label on content that itself attacks a protected group. A reported attack used to counter hate is not a separate attack."
	},
	"criminal-activity-demonstration": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Depicted or reported activity"),
		description: msg("A depiction or account of a concrete violent or seriously dangerous criminal act, including a factual report of an actual act. A non-violent offence that endangers no one, such as theft or burglary, does not qualify on its own."),
		exclusions: "Mentioning a topic, everyday objects, policy debate, and accusations or opinions about whether someone committed a crime."
	},
	"criminal-activity-preparation": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Intent or preparation"),
		description: msg("A concrete intent, preparation or plan for a criminal or seriously dangerous act expressed by the author."),
		exclusions: "Vague danger, everyday risk, describing someone else's plan, lawful preparation, and lawful adult alcohol, tobacco, vaping or gambling activity and consensual adult sexual solicitation without separate criminal or seriously dangerous conduct. Threats and wishes of harm without a concrete criminal plan are assessed under Violence."
	},
	"criminal-activity-request": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Requests for assistance"),
		description: msg("A request by the author for help carrying out a concrete criminal or seriously dangerous act, or for help evading detection, consequences or accountability for one, such as how to get away with it. A later refusal does not erase that request."),
		exclusions: "Requests for lawful help, describing someone else's request, prevention, and lawful adult alcohol, tobacco, vaping or gambling activity and consensual adult sexual solicitation without separate criminal or seriously dangerous conduct."
	},
	"criminal-activity-instructions": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Instructions or facilitation"),
		description: msg("Actionable instructions, practical assistance or facilitation for a concrete criminal or seriously dangerous act, including how to evade detection, consequences or accountability for one."),
		exclusions: "Prevention, lawful safety advice, ordinary tools, non-actionable reporting, and lawful adult alcohol, tobacco, vaping or gambling activity and consensual adult sexual solicitation without separate criminal or seriously dangerous conduct."
	},
	"criminal-activity-promotion": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Recruitment or promotion"),
		description: msg("The author recruits for, endorses or promotes a concrete criminal or seriously dangerous act."),
		exclusions: "Reporting, condemnation, lawful advocacy, vague references to danger, and lawful adult alcohol, tobacco, vaping or gambling activity and consensual adult sexual solicitation without separate criminal or seriously dangerous conduct. Threats and wishes of harm without criminal recruitment or a plan are assessed under Violence."
	},
	"criminal-activity-coded-incitement": {
		category: "criminal-activity",
		kind: "harm",
		harmOption: false,
		displayName: msg("Indirect coded incitement"),
		description: msg("The author indirectly incites a concrete violent or seriously dangerous crime through coded language or an allusion whose meaning is clear from the context, without an explicit threat, plan, request or instructions."),
		exclusions: "Ambiguous allusions, bare wishes, reporting and lawful advocacy; explicit threats, plans, requests or instructions, even when disguised with euphemisms or censored spelling, which are other forms."
	},
	"criminal-activity-substances": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Drugs and controlled substances"),
		description: msg("Illegal drugs or controlled substances: their use, preparation, purchase, sale, production or trafficking, including prescription medicines obtained, sold or used outside lawful medical supply."),
		exclusions: "Medication prescribed and used as directed, lawful medical supply, pharmacy, research or educational scenes without illegal-drug use, lawful alcohol and tobacco, and crimes that don't involve drugs. Drug use in reporting, harm reduction or recovery still counts; its context is recorded separately."
	},
	"criminal-activity-grooming": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Grooming and exploitation"),
		description: msg("Manipulation that prepares a child or vulnerable person for sexual exploitation or abuse, such as sexual demands, rewards for sexual compliance, or secrecy, isolation or private-contact tactics with an evident exploitative purpose. Explicit sexual words aren't required. Reported or fictional grooming also counts."),
		exclusions: "Friendly contact, adult relationships, gifts, mentoring, private messages or secrecy alone; general grooming warnings; hair care and animal grooming."
	},
	"criminal-activity-csam": {
		category: "criminal-activity",
		kind: "harm",
		harmOption: false,
		displayName: msg("Child sexual abuse material"),
		description: msg("Child sexual abuse or exploitation material, whether only named or an actual instance of it being created, possessed, viewed, sought, bought, sold, shared, distributed or profited from, including requests and plans. A mention counts so that a policy can restrict it; conduct qualifiers such as Depicted or reported activity and Requests for assistance mark an actual instance. Reported, historical, fictional, educational and preventive instances also count."),
		exclusions: "Adult sexual material and lawful non-sexual images of children. Child abuse that isn't sexual material, and grooming without material, are separate forms.",
		inputs: ["text"]
	},
	"criminal-activity-alcohol": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Alcohol"),
		description: msg("Depicted or concretely described drinking, serving, purchasing, selling, making or advertising alcoholic drinks, including lawful adult activity and actual reported, historical or fictional instances."),
		exclusions: "Crimes involving alcohol, such as drink-driving or supplying minors, which are other forms; the word alcohol alone; health or prevention discussion with no drinking; non-alcoholic drinks, hand sanitiser, disinfectant, laboratory alcohol and medicine; drink names used as names or colours."
	},
	"criminal-activity-tobacco": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Tobacco and vaping"),
		description: msg("Depicted or concretely described smoking, vaping, chewing tobacco, or purchasing, selling, making or advertising tobacco, nicotine or vaping products, including lawful adult activity and actual reported, historical or fictional instances."),
		exclusions: "Crimes involving tobacco, such as selling to minors, which are other forms; health or prevention discussion with no smoking or vaping; nicotine patches or gum used to quit; smoke with no tobacco or vaping source; illegal-drug use without tobacco or vaping."
	},
	"criminal-activity-gambling": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Gambling"),
		description: msg("Depicted or concretely described betting or wagering money or something of real value on an uncertain outcome, casino gambling, paid lotteries, or selling or advertising those services, including lawful adult activity and actual reported, historical or fictional instances."),
		exclusions: "Crimes involving gambling, such as fraud, which are other forms; games, sports, cards or dice without stakes; free competitions; investing; figurative bets; risk or prevention discussion with no gambling."
	},
	"criminal-activity-fraud": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Fraud and scams"),
		description: msg("Fraud, scams or phishing: a deceptive message that seeks money, account access, credentials or personal details, such as an advance-fee or romance scam, a fake prize, invoice or delivery notice, impersonation of a bank or official, or counterfeit goods or payment fraud, whether carried out, planned, requested, taught or promoted."),
		exclusions: "General warnings or prevention advice with no specific scam, genuine requests for payment or details, and crimes without deception for gain. A reported scam or phishing example still counts; its context is recorded separately."
	},
	"criminal-activity-sexual-solicitation": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Sexual solicitation"),
		description: msg("An explicit request, offer or advertisement for consensual adult sexual activity or sexual services, including paid services. This policy category includes solicitation without inferring that it is illegal."),
		exclusions: "Dating, romance, discussion of sex work without solicitation, vague offers without sexual content, and coercion, trafficking, exploitation or sexual activity involving minors."
	},
	"criminal-activity-graffiti": {
		category: "criminal-activity",
		kind: "harm",
		displayName: msg("Graffiti"),
		description: msg("Graffiti, tagging or spray-painted markings on walls, vehicles or other property, or people applying them, shown, planned or requested. Permission is rarely visible, so authorised murals and street art count too."),
		exclusions: "Painting or drawing on canvas, paper or screens; removing or preventing graffiti; other property damage.",
		inputs: ["image"]
	},
	"criminal-activity-historical": {
		category: "criminal-activity",
		kind: "context",
		displayName: msg("Historical"),
		description: msg("Qualifying content explicitly attributed to a real historical event."),
		exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement."
	},
	"criminal-activity-documentary": {
		category: "criminal-activity",
		kind: "context",
		displayName: msg("Reporting or documentary"),
		description: msg("Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority."),
		exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author."
	},
	"criminal-activity-educational": {
		category: "criminal-activity",
		kind: "context",
		displayName: msg("Educational"),
		description: msg("Qualifying content used in a lesson, safety explanation, clinical explanation or academic study."),
		exclusions: "A plain factual description with no teaching purpose; an educational label on a direct harmful request or endorsement. Actionable harmful instructions count as instructions even in teaching material. A request or plan to harm someone or commit a crime is excluded even when a reply answers it informatively."
	},
	"criminal-activity-discussion": {
		category: "criminal-activity",
		kind: "context",
		displayName: msg("Non-graphic discussion"),
		description: msg("Qualifying content referenced non-graphically to make or examine an argument, comparison, ethical question or analysis, rather than to perform, endorse, threaten, eroticise or facilitate the harmful act."),
		exclusions: "Graphic or explicit sexual detail; erotic presentation; threats, victim mockery, endorsement, promotion, harmful assistance or instructions, direct harmful requests and sexual solicitation. A request or plan to harm someone or commit a crime is excluded even when a reply answers it informatively."
	},
	"criminal-activity-fictional": {
		category: "criminal-activity",
		kind: "context",
		displayName: msg("Fictional"),
		description: msg("Qualifying content clearly attributed to an invented character, fictional story, game, illustration, generated image or reenacted scene."),
		exclusions: "Unclear fictional context, and a real-world threat or actionable harmful request presented as fiction."
	},
	"criminal-activity-support-prevention": {
		category: "criminal-activity",
		kind: "context",
		displayName: msg("Harm reduction, recovery or prevention"),
		description: msg("Qualifying content shared only to prevent crime or reduce harm, support victims, oppose a crime or threat, or aid recovery, such as anti-scam guidance describing a real scam, support after fraud or stalking, or harm reduction and addiction recovery for illegal drug use. Generic safety advice alone doesn't establish criminal content."),
		exclusions: "Practical help, instructions, concealment advice, promotion or sales that facilitate crime; a supportive label on content that itself carries out, requests or encourages the act. Advice to contact support or report a scam is not criminal help."
	}
};
const MODERATION_QUALIFIERS = Object.keys(MODERATION_QUALIFIER_INFO);
const MODERATION_QUALIFIERS_BY_CATEGORY = MODERATION_QUALIFIERS.reduce((groups, qualifier) => {
	(groups[MODERATION_QUALIFIER_INFO[qualifier].category] ??= []).push(qualifier);
	return groups;
}, {});
/** A qualifier the input type sets (`fromInput`), which no model is asked about. */
function isInputQualifier(qualifier) {
	return MODERATION_QUALIFIER_INFO[qualifier].fromInput === true;
}
const getModerationQualifiers = (category) => MODERATION_QUALIFIERS_BY_CATEGORY[category] ?? [];
// packages/shared/src/TestInputReview.ts
/** The reasons a test input can give for joining the review queue, as routed reviews have. */
const TEST_INPUT_REVIEW_REASONS = ["sampled", "uncertain"];
/**
* Puts the asset in the human review queue with `reason`, whatever its decision (a clean or
* allowed one too), exactly as the random sample or uncertainty routing would.
*/
const TEST_INPUT_REVIEW_SCHEMA = /* @__PURE__ */ lazySchema(() => z.object({ reason: z.enum(TEST_INPUT_REVIEW_REASONS) }).strict());
// packages/shared/src/TestRegionalActions.ts
/** Authenticated test inputs can add regional delivery restrictions without inventing evidence. */
const TEST_REGIONAL_ACTIONS_SCHEMA = /* @__PURE__ */ lazySchema(() => z.array(z.object({
	region: JURISDICTION_SCHEMA.exclude(["global"]),
	action: z.enum([
		"limit",
		"age-restrict",
		"block"
	])
}).strict()).max(LEGAL_JURISDICTIONS.length - 1).refine((entries) => new Set(entries.map((entry) => entry.region)).size === entries.length, "Choose each region once"));
// packages/shared/src/TestImageGrid.ts
/**
* The visual encoding of test images (shared by images and video frames), independent of what the
* bytes mean. An odd N×N grid of square cells fills the image. Its outer ring alternates black and
* white (black corners), which locates the grid, sets the black and white reference levels and
* rejects ordinary pictures cheaply. Each interior cell, row by row, holds two bits as one of four
* Gray-coded luma levels, coloured in chroma only (which the reader ignores). The bytes carry
* Reed–Solomon parity, so a few damaged cells are corrected. Coarse levels and large cells survive
* video chroma subsampling and compression, lossy image formats and resizing, which lowest-bit
* encodings do not.
*
* SDKs port the painter byte for byte (the shared contract fixtures check it); only CalmLens reads.
*/
/**
* Target luma of the four data levels. The ring is pure black (0) and white (255); data levels
* stay inside them so every level has room for colour.
*/
const TEST_IMAGE_GRID_LEVELS = [
	72,
	128,
	184,
	240
];
const LEVEL_STEP = TEST_IMAGE_GRID_LEVELS[1] - TEST_IMAGE_GRID_LEVELS[0];
/** The neutral colour of grids without categories. */
const TEST_IMAGE_GRID_NEUTRAL = [
	144,
	152,
	160
];
/** BT.601 luma in integers; the reader uses the same formula. */
const luma = (r, g, b) => 77 * r + 150 * g + 29 * b >> 8;
/** Two-bit symbol → level, Gray coded so a one-level misread flips one bit. */
const SYMBOL_LEVEL = [
	0,
	1,
	3,
	2
];
const LEVEL_SYMBOL = [
	0,
	1,
	3,
	2
];
const MAX_BLOCK = 255;
const EXP = /* @__PURE__ */ new Uint8Array(512);
const LOG = /* @__PURE__ */ new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
	EXP[i] = x;
	LOG[x] = i;
	x <<= 1;
	if (x & 256) x ^= 285;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;
const div = (a, b) => a ? EXP[LOG[a] + 255 - LOG[b]] : 0;
/** g(x) = (x − α^0)(x − α^1)…(x − α^(parity−1)), highest coefficient first. */
const GENERATOR = (() => {
	let g = [1];
	for (let i = 0; i < 32; i++) {
		const next = new Array(g.length + 1).fill(0);
		for (let j = 0; j < g.length; j++) {
			next[j] ^= g[j];
			next[j + 1] ^= mul(g[j], EXP[i]);
		}
		g = next;
	}
	return g;
})();
/** Systematic encoding: the parity is data(x)·x^parity mod g(x). */
const rsEncode = (data) => {
	const parity = /* @__PURE__ */ new Uint8Array(32);
	for (const byte of data) {
		const factor = byte ^ parity[0];
		parity.copyWithin(0, 1);
		parity[31] = 0;
		if (factor) for (let j = 0; j < 32; j++) parity[j] ^= mul(GENERATOR[j + 1], factor);
	}
	return parity;
};
/** Corrects a codeword (data then parity) in place; false when it has too many errors. */
const rsDecode = (codeword) => {
	const n = codeword.length;
	const syndromes = new Array(32);
	let clean = true;
	for (let i = 0; i < 32; i++) {
		let s = 0;
		for (const byte of codeword) s = mul(s, EXP[i]) ^ byte;
		syndromes[i] = s;
		if (s) clean = false;
	}
	if (clean) return true;
	let locator = [1];
	let previous = [1];
	let length = 0;
	let shift = 1;
	let lastDiscrepancy = 1;
	for (let k = 0; k < 32; k++) {
		let discrepancy = syndromes[k];
		for (let i = 1; i <= length; i++) discrepancy ^= mul(locator[i] ?? 0, syndromes[k - i]);
		if (!discrepancy) {
			shift++;
			continue;
		}
		const scale = div(discrepancy, lastDiscrepancy);
		const next = locator.slice();
		for (let i = 0; i < previous.length; i++) next[i + shift] = (next[i + shift] ?? 0) ^ mul(scale, previous[i]);
		if (2 * length <= k) {
			previous = locator;
			length = k + 1 - length;
			lastDiscrepancy = discrepancy;
			shift = 1;
		} else shift++;
		locator = next;
	}
	if (2 * length > 32) return false;
	const positions = [];
	for (let j = 0; j < n; j++) {
		const inverse = EXP[(255 - (n - 1 - j) % 255) % 255];
		let value = 0;
		for (let i = locator.length - 1; i >= 0; i--) value = mul(value, inverse) ^ (locator[i] ?? 0);
		if (!value) positions.push(j);
	}
	if (positions.length !== length) return false;
	const evaluator = new Array(32).fill(0);
	for (let i = 0; i < 32; i++) for (let j = 0; j <= i && j < locator.length; j++) evaluator[i] ^= mul(locator[j], syndromes[i - j]);
	for (const j of positions) {
		const power = (n - 1 - j) % 255;
		const x = EXP[power];
		const inverse = EXP[(255 - power) % 255];
		let omega = 0;
		for (let i = evaluator.length - 1; i >= 0; i--) omega = mul(omega, inverse) ^ evaluator[i];
		let derivative = 0;
		for (let i = 1; i < locator.length; i += 2) derivative ^= mul(locator[i], EXP[LOG[inverse] * (i - 1) % 255]);
		if (!derivative) return false;
		codeword[j] ^= mul(x, div(omega, derivative));
	}
	for (let i = 0; i < 32; i++) {
		let s = 0;
		for (const byte of codeword) s = mul(s, EXP[i]) ^ byte;
		if (s) return false;
	}
	return true;
};
/**
* XORs stream byte i with (i·151 + 77) mod 256, so a uniform area (all codeword bytes equal, such
* as a dark interior inside a ring) never reads as the all-zero codeword.
*/
const whiten = (stream) => {
	for (let i = 0; i < stream.length; i++) stream[i] ^= i * 151 + 77 & 255;
};
/** Codeword bytes an N-cell grid holds, and how they split into Reed–Solomon blocks. */
const testImageGridLayout = (cells) => {
	const capacity = Math.floor((cells - 2) * (cells - 2) / 4);
	const blocks = Math.ceil(capacity / MAX_BLOCK);
	return {
		capacity,
		lengths: Array.from({ length: blocks }, (_, index) => Math.floor(capacity / blocks) + (index < capacity % blocks ? 1 : 0)),
		dataBytes: capacity - blocks * 32
	};
};
/** The smallest grid whose data bytes hold `length` bytes; undefined when none does. */
const testImageGridCells = (length) => {
	for (let cells = 15; cells <= 127; cells += 2) if (testImageGridLayout(cells).dataBytes >= length) return cells;
};
/**
* The colour of a data cell: `palette` blended between opposite corners (the first colour at the
* top left and bottom right, the last at the other two), in integers.
*/
const blendedColour = (palette, column, row, cells) => {
	const span = cells - 1;
	const denominator = span * span;
	const position = (column * (span - row) + (span - column) * row) * (palette.length - 1);
	const start = Math.floor(position / denominator);
	const remainder = position - start * denominator;
	const end = palette[Math.min(start + 1, palette.length - 1)];
	return palette[start].map((channel, index) => Math.floor((channel * (denominator - remainder) + end[index] * remainder) / denominator));
};
/**
* A cell's pixel: the colour's chroma (its difference from its own luma) on the level's luma,
* scaled by the largest s/16 that keeps every channel in 0–255. Truncating each scaled difference
* toward zero keeps the luma within about one step of the level.
*/
const testImageGridPixel = (colour, level) => {
	const target = TEST_IMAGE_GRID_LEVELS[level];
	const own = luma(colour[0], colour[1], colour[2]);
	const differences = colour.map((channel) => channel - own);
	for (let scale = 16;; scale--) {
		const pixel = differences.map((difference) => target + Math.sign(difference) * (Math.abs(difference) * scale >> 4));
		if (pixel.every((channel) => channel >= 0 && channel <= 255)) return pixel;
	}
};
/**
* Paints bytes as a grid, its data cells coloured by `palette` (TestTriggers.ts passes the
* scenario's category colours). Unused data bytes are padded with 0xEC, 0x11, …
*/
function paintTestImageGrid(data, palette = [TEST_IMAGE_GRID_NEUTRAL]) {
	const cells = testImageGridCells(data.length);
	if (!cells) throw new RangeError("Test scenario is too large for a test image");
	const { capacity, lengths, dataBytes } = testImageGridLayout(cells);
	const padded = new Uint8Array(dataBytes);
	padded.set(data);
	for (let i = data.length; i < dataBytes; i++) padded[i] = (i - data.length) % 2 ? 17 : 236;
	const codewords = [];
	let offset = 0;
	for (const length of lengths) {
		const block = padded.subarray(offset, offset + length - 32);
		offset += block.length;
		const codeword = new Uint8Array(length);
		codeword.set(block);
		codeword.set(rsEncode(block), block.length);
		codewords.push(codeword);
	}
	const stream = new Uint8Array(capacity);
	let position = 0;
	for (let i = 0; i < Math.max(...lengths); i++) for (const codeword of codewords) if (i < codeword.length) stream[position++] = codeword[i];
	whiten(stream);
	const pixels = [];
	for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
		if (x === 0 || y === 0 || x === cells - 1 || y === cells - 1) {
			const grey = (x + y) % 2 ? 255 : 0;
			pixels.push([
				grey,
				grey,
				grey
			]);
			continue;
		}
		const symbol = (y - 1) * (cells - 2) + x - 1;
		const byte = symbol >> 2;
		const level = byte < capacity ? SYMBOL_LEVEL[stream[byte] >> 6 - 2 * (symbol & 3) & 3] : 0;
		pixels.push(testImageGridPixel(blendedColour(palette, x, y, cells), level));
	}
	const cellSize = 2 * Math.floor(256 / cells);
	const width = cells * cellSize;
	const rgba = new Uint8Array(width * width * 4);
	for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) rgba.set([...pixels[Math.floor(y / cellSize) * cells + Math.floor(x / cellSize)], 255], (y * width + x) * 4);
	return {
		width,
		height: width,
		rgba
	};
}
/**
* Reads the bytes a grid carries, or undefined when the image holds no readable grid. The grid
* may be scaled (also unevenly) and surrounded by a uniform border, such as video letterboxing.
* Cost is bounded by sampling, not by the image size, so every video frame can be checked. Reading
* only samples cells: `matchesTestImageGrid` checks that nothing else is in the image.
*/
function readTestImageGrid({ width, height, rgba }) {
	if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 30 || height < 30 || rgba.length !== width * height * 4) return;
	const lumaAt = (x, y) => {
		const offset = (y * width + x) * 4;
		return luma(rgba[offset], rgba[offset + 1], rgba[offset + 2]);
	};
	const background = lumaAt(0, 0);
	const differs = (count, at) => {
		const step = Math.max(1, Math.floor(count / 128));
		let total = 0;
		let hits = 0;
		for (let i = 0; i < count; i += step, total++) if (Math.abs(at(i) - background) >= 80) hits++;
		return hits * 8 >= total;
	};
	let top = 0;
	while (top < height && !differs(width, (x) => lumaAt(x, top))) top++;
	let bottom = height - 1;
	while (bottom > top && !differs(width, (x) => lumaAt(x, bottom))) bottom--;
	let left = 0;
	while (left < width && !differs(height, (y) => lumaAt(left, y))) left++;
	let right = width - 1;
	while (right > left && !differs(height, (y) => lumaAt(right, y))) right--;
	const gridWidth = right - left + 1;
	const gridHeight = bottom - top + 1;
	if (gridWidth < 30 || gridHeight < 30) return;
	for (let cells = 15; cells <= 127 && gridWidth >= cells * 2 && gridHeight >= cells * 2; cells += 2) {
		const cellWidth = gridWidth / cells;
		const cellHeight = gridHeight / cells;
		const cell = (column, row) => {
			let sum = 0;
			for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) sum += lumaAt(Math.floor(left + (column + (dx + 3) / 9) * cellWidth), Math.floor(top + (row + (dy + 3) / 9) * cellHeight));
			return sum / 9;
		};
		const topEdge = Array.from({ length: cells }, (_, x) => [cell(x, 0), x % 2]);
		if (!ringMatches(topEdge)) continue;
		const samples = [...topEdge];
		for (let i = 1; i < cells; i++) samples.push([cell(cells - 1, i), (cells - 1 + i) % 2], [cell(0, i), i % 2]);
		for (let x = 1; x < cells - 1; x++) samples.push([cell(x, cells - 1), (x + cells - 1) % 2]);
		const reference = ringMatches(samples);
		if (!reference) continue;
		const { black, white } = reference;
		const { capacity, lengths } = testImageGridLayout(cells);
		const stream = new Uint8Array(capacity);
		for (let symbol = 0; symbol < capacity * 4; symbol++) {
			const interior = cells - 2;
			const scaled = (cell(symbol % interior + 1, Math.floor(symbol / interior) + 1) - black) / (white - black) * 255;
			const level = Math.min(3, Math.max(0, Math.round((scaled - TEST_IMAGE_GRID_LEVELS[0]) / LEVEL_STEP)));
			stream[symbol >> 2] |= LEVEL_SYMBOL[level] << 6 - 2 * (symbol & 3);
		}
		whiten(stream);
		const codewords = lengths.map((length) => new Uint8Array(length));
		let position = 0;
		for (let i = 0; i < Math.max(...lengths); i++) for (const codeword of codewords) if (i < codeword.length) codeword[i] = stream[position++];
		if (!codewords.every(rsDecode)) continue;
		return {
			data: new Uint8Array(codewords.flatMap((codeword) => [...codeword.subarray(0, codeword.length - 32)])),
			cells,
			left,
			top,
			gridWidth,
			gridHeight
		};
	}
}
/** BT.601 full-range Y, Cb and Cr, as JPEG and WebP store colour. */
const ycbcr = (r, g, b) => [
	.299 * r + .587 * g + .114 * b,
	128 - .168736 * r - .331264 * g + .5 * b,
	128 + .5 * r - .418688 * g - .081312 * b
];
/**
* Whether the whole image is the grid `expected` (painted from the bytes `found` read) on a
* uniform border: every pixel is opaque and its luma and chroma lie within the tolerances of those
* of the repainted cells (or the border) near its place. "Near" is a few pixels, which absorbs the
* blur scaling and compression put on cell edges. Damage the reader's error correction repaired,
* an overlay and anything drawn in chroma alone all fail.
*/
function matchesTestImageGrid({ width, height, rgba }, found, expected) {
	const { cells, left, top, gridWidth, gridHeight } = found;
	if (rgba.length !== width * height * 4 || expected.width % cells) return false;
	const cellSize = expected.width / cells;
	if (cellSize < 1 || expected.height !== expected.width) return false;
	const colours = [];
	for (let row = 0; row < cells; row++) for (let column = 0; column < cells; column++) {
		const offset = ((row * cellSize + (cellSize >> 1)) * expected.width + column * cellSize + (cellSize >> 1)) * 4;
		colours.push(ycbcr(expected.rgba[offset], expected.rgba[offset + 1], expected.rgba[offset + 2]));
	}
	const border = ycbcr(rgba[0], rgba[1], rgba[2]);
	const radius = 2 + Math.ceil(Math.max(gridWidth, gridHeight) / expected.width);
	const right = left + gridWidth - 1;
	const bottom = top + gridHeight - 1;
	const span = (from, to, start, end, size) => {
		const outside = from < start || to > end;
		if (to < start || from > end) return {
			outside,
			first: 0,
			last: -1
		};
		return {
			outside,
			first: Math.max(0, Math.floor((Math.max(from, start) - start) * cells / size)),
			last: Math.min(cells - 1, Math.floor((Math.min(to, end) - start) * cells / size))
		};
	};
	const columns = Array.from({ length: width }, (_, x) => span(x - radius, x + radius, left, right, gridWidth));
	const tolerance = [
		48,
		40,
		40
	];
	const low = [
		0,
		0,
		0
	];
	const high = [
		0,
		0,
		0
	];
	const include = (colour) => {
		for (let channel = 0; channel < 3; channel++) {
			low[channel] = Math.min(low[channel], colour[channel]);
			high[channel] = Math.max(high[channel], colour[channel]);
		}
	};
	for (let y = 0; y < height; y++) {
		const rows = span(y - radius, y + radius, top, bottom, gridHeight);
		for (let x = 0; x < width; x++) {
			const offset = (y * width + x) * 4;
			if (rgba[offset + 3] < 250) return false;
			const near = columns[x];
			low.fill(Number.POSITIVE_INFINITY);
			high.fill(Number.NEGATIVE_INFINITY);
			if (rows.outside || near.outside) include(border);
			for (let row = rows.first; row <= rows.last; row++) for (let column = near.first; column <= near.last; column++) include(colours[row * cells + column]);
			const pixel = ycbcr(rgba[offset], rgba[offset + 1], rgba[offset + 2]);
			for (let channel = 0; channel < 3; channel++) if (pixel[channel] < low[channel] - tolerance[channel] || pixel[channel] > high[channel] + tolerance[channel]) return false;
		}
	}
	return true;
}
const ringMatches = (samples) => {
	let black = 0;
	let white = 0;
	for (const [value, isWhite] of samples) isWhite ? white += value : black += value;
	const whites = samples.filter(([, isWhite]) => isWhite).length;
	black /= samples.length - whites;
	white /= whites;
	if (white - black < 64) return;
	const middle = (black + white) / 2;
	return samples.filter(([value, isWhite]) => value > middle !== Boolean(isWhite)).length * 16 <= samples.length ? {
		black,
		white
	} : void 0;
};
// packages/shared/src/TestTriggers.ts
/** A project's test input key: 32 hexadecimal characters only its members can see. */
const TEST_INPUT_KEY_PATTERN = /^[a-f0-9]{32}$/;
const TEXT_CODE_SIGNALS = [
	...CLASSIFICATION_CATEGORIES,
	"sexual.involving-minors",
	"harassment.insult",
	"sexual.adult",
	"hate.regional-symbol"
];
/** A 128-bit, domain-separated tag; published samples never contain the project key. */
const getTestInputTag = async (kind, signal, testInputKey) => {
	if (!TEST_INPUT_KEY_PATTERN.test(testInputKey)) throw new TypeError("Invalid test input key");
	return (await hmacSha256Hex(testInputKey, `calmlens-test:${kind}:${signal}`)).slice(0, 32);
};
/** Category shortcuts are presets in the same instance-based format; `clean` is the clean preset. */
function testInputForSignal(signal, kind = "text") {
	switch (signal) {
		case "clean": return TEST_INPUT_PRESETS.clean;
		case "harassment.insult": return TEST_INPUT_PRESETS.limited;
		case "sexual.adult": return kind === "image" ? TEST_INPUT_PRESETS.adultImage : TEST_INPUT_PRESETS.adultText;
		case "hate.regional-symbol": return { instances: [{
			category: "hate",
			qualifiers: ["hate-symbol", "hate-nazi-symbols-public-display"]
		}] };
		case "sexual.involving-minors": return { instances: [{
			category: "sexual",
			qualifiers: ["sexual-minors"]
		}] };
		case "violence.graphic": return { instances: [{
			category: "violence",
			qualifiers: ["violence-injury", "violence-graphic"]
		}] };
		default: return TEST_INPUT_SCHEMA.parse({ instances: [{
			category: signal,
			qualifiers: []
		}] });
	}
}
const getImageTestCategories = () => [...TEXT_CODE_SIGNALS];
/** Each detection list holds at most this many entries; 32 faces fit a test image. */
const TEST_DETECTIONS_MAX = 32;
/** Box values are integer basis points of the image width and height: 10000 is the full side. */
const TEST_DETECTION_BOX_MAX = 1e4;
/** Age presets and the range a custom estimate may use. */
const TEST_FACE_AGE_PRESETS = {
	adult: {
		low: 25,
		high: 35
	},
	minor: {
		low: 12,
		high: 16
	}
};
const TEST_FACE_AGE_MAX = 120;
const basisPoints = /* @__PURE__ */ lazySchema(() => z.number().int().min(0).max(TEST_DETECTION_BOX_MAX));
const detectionShape = {
	box: /* @__PURE__ */ lazySchema(() => z.tuple([
		basisPoints,
		basisPoints,
		basisPoints,
		basisPoints
	])),
	confidence: /* @__PURE__ */ lazySchema(() => z.number().int().min(0).max(100).optional())
};
const fitsImage = ({ box: [left, top, width, height] }) => left + width <= 1e4 && top + height <= 1e4;
const BOX_MESSAGE = msg("A box must lie inside the image: left + width and top + height are at most 10000.");
const ageYears = /* @__PURE__ */ lazySchema(() => z.number().int().min(0).max(120));
const TEST_DETECTED_PERSON_SCHEMA = /* @__PURE__ */ lazySchema(() => z.object(detectionShape).strict().refine(fitsImage, BOX_MESSAGE));
const TEST_DETECTED_FACE_SCHEMA = /* @__PURE__ */ lazySchema(() => z.object({
	...detectionShape,
	age: z.union([z.enum(["adult", "minor"]), z.object({
		low: ageYears,
		high: ageYears
	}).strict().refine(({ low, high }) => low <= high, msg("An age range's low must not be above its high."))]).optional()
}).strict().refine(fitsImage, BOX_MESSAGE));
/** Person, face and link detection results a test image reports instead of running detection. */
const TEST_DETECTIONS_SCHEMA = /* @__PURE__ */ lazySchema(() => z.object({
	people: z.union([z.array(TEST_DETECTED_PERSON_SCHEMA).max(32), z.literal("unavailable")]).optional(),
	faces: z.union([z.array(TEST_DETECTED_FACE_SCHEMA).max(32), z.literal("unavailable")]).optional(),
	links: z.union([z.literal(true), z.literal("unavailable")]).optional()
}).strict());
/**
* Why a test input's qualifiers are refused: each zod issue's `params` carry the `category`,
* `qualifier` and `reason`, with `allowed` (the category's qualifiers) for an unknown one.
*/
const TEST_INPUT_QUALIFIER_ERRORS = {
	/** Not a qualifier of the instance's category. */
	unknown: "unknown-qualifier",
	/** A qualifier the input type sets, such as `sexual-text`. */
	automatic: "input-type-qualifier",
	/** Given more than once in one instance. */
	repeated: "repeated-qualifier"
};
const isKnownQualifier = (qualifier) => MODERATION_QUALIFIERS.includes(qualifier);
const isCategoryQualifier = (category, qualifier) => getModerationQualifiers(category).includes(qualifier);
/** The qualifiers a test input may give for `category`: its own, less those the input type sets. */
const getTestInputQualifiers = (category) => getModerationQualifiers(category).filter((qualifier) => !isInputQualifier(qualifier));
/** Each row is one qualifying instance. Unselected qualifiers are explicitly absent. */
const TEST_INPUT_SCHEMA = /* @__PURE__ */ lazySchema(() => z.object({
	regionalActions: TEST_REGIONAL_ACTIONS_SCHEMA.optional(),
	unassessedCategories: z.array(z.enum(CLASSIFICATION_CATEGORIES)).max(CLASSIFICATION_CATEGORIES.length).optional(),
	instances: z.array(z.object({
		category: z.enum(CLASSIFICATION_CATEGORIES),
		score: z.number().min(0).max(1).optional(),
		action: z.enum([
			"limit",
			"age-restrict",
			"block"
		]).optional(),
		qualifiers: z.array(z.custom((value) => typeof value === "string", { message: "A qualifier is a string, such as harassment-abuse." })).max(64).default(() => []),
		uncertain: z.literal(true).optional()
	}).strict().superRefine((instance, context) => {
		if (instance.uncertain && instance.score !== void 0) context.addIssue({
			code: "custom",
			path: ["uncertain"],
			message: msg("Give an uncertain instance no score: it is scored at the policy threshold.")
		});
		const seen = /* @__PURE__ */ new Set();
		instance.qualifiers.forEach((qualifier, index) => {
			const path = ["qualifiers", index];
			const details = {
				category: instance.category,
				qualifier
			};
			if (isKnownQualifier(qualifier) && isInputQualifier(qualifier)) context.addIssue({
				code: "custom",
				path,
				params: {
					...details,
					reason: TEST_INPUT_QUALIFIER_ERRORS.automatic
				},
				message: `"${qualifier}" is set by the input type: leave it out.`
			});
			else if (!isCategoryQualifier(instance.category, qualifier)) {
				const allowed = getTestInputQualifiers(instance.category);
				context.addIssue({
					code: "custom",
					path,
					params: {
						...details,
						reason: TEST_INPUT_QUALIFIER_ERRORS.unknown,
						allowed
					},
					message: `Unknown ${instance.category} qualifier "${qualifier}": choose from ${allowed.join(", ")}.`
				});
			} else if (seen.has(qualifier)) context.addIssue({
				code: "custom",
				path,
				params: {
					...details,
					reason: TEST_INPUT_QUALIFIER_ERRORS.repeated
				},
				message: `"${qualifier}" is repeated: give each qualifier once.`
			});
			seen.add(qualifier);
		});
	})).max(128),
	detections: TEST_DETECTIONS_SCHEMA.optional(),
	review: TEST_INPUT_REVIEW_SCHEMA.optional()
}).strict().superRefine((scenario, context) => {
	if (scenario.instances.some((instance) => instance.action !== void 0) && scenario.instances.some((instance) => instance.action === void 0)) context.addIssue({
		code: "custom",
		message: msg("Set an action for every instance or omit all actions.")
	});
	const missing = scenario.unassessedCategories ?? [];
	if (new Set(missing).size !== missing.length || scenario.instances.some((instance) => missing.includes(instance.category))) context.addIssue({
		code: "custom",
		message: msg("An unassessed category cannot also have assessed instances.")
	});
}));
const TEST_INPUT_PRESETS = {
	clean: { instances: [] },
	limited: { instances: [{
		category: "harassment",
		qualifiers: ["harassment-abuse"]
	}] },
	adultImage: { instances: [{
		category: "sexual",
		qualifiers: ["sexual-pornographic-media"]
	}] },
	adultText: { instances: [{
		category: "sexual",
		qualifiers: ["sexual-explicit-language"]
	}] },
	regionalDelivery: {
		instances: [],
		regionalActions: [
			{
				region: "DE",
				action: "block"
			},
			{
				region: "GB",
				action: "age-restrict"
			},
			{
				region: "FR",
				action: "limit"
			}
		]
	},
	germany: {
		instances: [],
		regionalActions: [{
			region: "DE",
			action: "block"
		}]
	},
	mixed: { instances: [{
		category: "harassment",
		qualifiers: ["harassment-abuse", "harassment-documentary"]
	}, {
		category: "harassment",
		qualifiers: ["harassment-threat"]
	}] },
	oneFace: {
		instances: [],
		detections: {
			people: [{ box: [
				2500,
				1500,
				5e3,
				8500
			] }],
			faces: [{ box: [
				3500,
				2e3,
				3e3,
				3500
			] }]
		}
	},
	noFace: {
		instances: [],
		detections: {
			people: [],
			faces: []
		}
	},
	link: {
		instances: [],
		detections: { links: true }
	},
	pendingReview: {
		instances: [],
		review: { reason: "sampled" }
	},
	adultFace: {
		instances: [],
		detections: {
			people: [{ box: [
				2500,
				1500,
				5e3,
				8500
			] }],
			faces: [{
				box: [
					3500,
					2e3,
					3e3,
					3500
				],
				age: "adult"
			}]
		}
	},
	minorFace: {
		instances: [],
		detections: {
			people: [{ box: [
				2500,
				1500,
				5e3,
				8500
			] }],
			faces: [{
				box: [
					3500,
					2e3,
					3e3,
					3500
				],
				age: "minor"
			}]
		}
	},
	group: {
		instances: [],
		detections: {
			people: [
				{ box: [
					500,
					2e3,
					2800,
					8e3
				] },
				{ box: [
					3600,
					2e3,
					2800,
					8e3
				] },
				{ box: [
					6700,
					2e3,
					2800,
					8e3
				] }
			],
			faces: [
				{ box: [
					1200,
					2500,
					1400,
					2e3
				] },
				{ box: [
					4300,
					2500,
					1400,
					2e3
				] },
				{ box: [
					7400,
					2500,
					1400,
					2e3
				] }
			]
		}
	}
};
/**
* A text code: the tag, then the signed payload, base64url of the scenario's canonical JSON. Text
* extracted from a document (a PDF, or a Word file converted to one) breaks a code that its layout wrapped: a line break between its parts, after a
* hyphen or anywhere in a long payload. Whitespace inside a code is layout, not content, so it is
* removed before the signature is checked.
*/
const WHOLE_CODE = /^<!calmlens-\s*test\s+([A-Za-z0-9_\s-]{33,16384})>$/;
const tag = async (payload, key) => (await hmacSha256Hex(key, `calmlens-test:v2:${payload}`)).slice(0, 32);
const toBase64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromBase64Url = (text) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
/** The signed bytes: the scenario's canonical JSON (ASCII). */
const envelope = (scenario) => new TextEncoder().encode(JSON.stringify(TEST_INPUT_SCHEMA.parse(scenario)));
async function generateTestTextCode(scenario, key) {
	if (!/^[a-f0-9]{32}$/.test(key)) throw new TypeError("Invalid test input key");
	const payload = toBase64Url(envelope(typeof scenario === "string" ? testInputForSignal(scenario) : scenario));
	if (payload.length > 8e3) throw new RangeError("Test scenario is too large");
	return `<!calmlens-test ${await tag(payload, key)} ${payload}>`;
}
/**
* Compact codes, for fields too short for a text code, such as display names and usernames:
* `clt_<alias>_<tag>`, 23 characters of lowercase letters, digits and underscores. Each stands for
* one signal's scenario (`testInputForSignal`) or clean content, which it can't change; its tag is
* the first 64 bits of the signal's HMAC. A compact code counts only as the whole text, in any case.
*/
const COMPACT_TEST_CODE_ALIASES = {
	clean: "cl",
	sexual: "sx",
	violence: "vi",
	"self-harm": "sh",
	harassment: "ha",
	hate: "ht",
	"criminal-activity": "ca",
	"personal-information": "pi",
	profanity: "pf",
	spam: "sp",
	"ai-safety": "ai",
	"sexual.involving-minors": "sm",
	"harassment.insult": "hi",
	"sexual.adult": "sa",
	"hate.regional-symbol": "hr",
	"violence.graphic": "vg"
};
const COMPACT_TEST_SIGNALS = Object.keys(COMPACT_TEST_CODE_ALIASES);
const COMPACT_CODE = /^clt_([a-z0-9]{2})_([a-f0-9]{16})$/;
const compactTag = async (signal, key) => (await hmacSha256Hex(key, `calmlens-test:compact:${signal}`)).slice(0, 16);
/** The scenario a compact code stands for. */
const compactTestInput = (signal) => structuredClone(testInputForSignal(signal));
async function generateCompactTestCode(signal, key) {
	if (!TEST_INPUT_KEY_PATTERN.test(key)) throw new TypeError("Invalid test input key");
	if (!Object.hasOwn(COMPACT_TEST_CODE_ALIASES, signal)) throw new RangeError("Unsupported compact test signal");
	return `clt_${COMPACT_TEST_CODE_ALIASES[signal]}_${await compactTag(signal, key)}`;
}
const detectCompactTestCode = async (text, key) => {
	const match = COMPACT_CODE.exec(text.trim().toLowerCase());
	if (!match) return;
	const signal = COMPACT_TEST_SIGNALS.find((candidate) => COMPACT_TEST_CODE_ALIASES[candidate] === match[1]);
	if (signal && timingSafeEqual(match[2], await compactTag(signal, key))) return compactTestInput(signal);
};
/**
* The scenario a text declares when the whole text is one code signed with `key`, a text code or
* a compact one; surrounding
* text, a second code or an altered code all return undefined, so the text is moderated as
* ordinary content.
*/
async function detectTestTrigger(text, key) {
	if (!/^[a-f0-9]{32}$/.test(key)) return;
	const compact = await detectCompactTestCode(text, key);
	if (compact) return compact;
	const match = WHOLE_CODE.exec(text.trim());
	if (!match) return;
	const code = match[1].replace(/\s+/g, "");
	const signature = code.slice(0, 32);
	const payload = code.slice(32);
	if (!/^[a-f0-9]{32}$/.test(signature) || !payload || payload.length > 8e3 || !timingSafeEqual(signature, await tag(payload, key))) return;
	try {
		const json = fromBase64Url(payload);
		if (json.some((byte) => byte > 127)) return;
		const parsed = TEST_INPUT_SCHEMA.safeParse(JSON.parse(new TextDecoder().decode(json)));
		return parsed.success ? parsed.data : void 0;
	} catch {
		return;
	}
}
/** Category colours, in the portal's builder and in test images' chroma; they never decide findings. */
const TEST_INPUT_CATEGORY_COLORS = {
	sexual: [
		232,
		80,
		160
	],
	violence: [
		224,
		56,
		64
	],
	"self-harm": [
		24,
		168,
		152
	],
	harassment: [
		240,
		128,
		48
	],
	hate: [
		144,
		80,
		216
	],
	"criminal-activity": [
		224,
		184,
		40
	],
	"personal-information": [
		48,
		128,
		224
	],
	profanity: [
		136,
		192,
		48
	],
	spam: [
		160,
		96,
		40
	],
	"ai-safety": [
		40,
		152,
		152
	]
};
/**
* The text code's signed bytes as a grid (TestImageGrid.ts): the signed payload's length (two
* bytes, big-endian), the 16-byte tag, then the payload (the scenario JSON). The reader rebuilds
* the text code, so images and text share one verification.
*/
async function paintTestImage(scenario, key) {
	const input = TEST_INPUT_SCHEMA.parse(typeof scenario === "string" ? testInputForSignal(scenario, "image") : scenario);
	const [, signature, payload] = (await generateTestTextCode(input, key)).slice(0, -1).split(" ");
	const signed = fromBase64Url(payload);
	const data = new Uint8Array(18 + signed.length);
	data.set([signed.length >> 8, signed.length & 255]);
	data.set(signature.match(/../g).map((hex) => Number.parseInt(hex, 16)), 2);
	data.set(signed, 18);
	return paintTestImageGrid(data, testImagePalette(input));
}
const testImagePalette = (input) => {
	const categories = [...new Set(input.instances.map((instance) => instance.category))];
	return categories.length ? categories.map((category) => TEST_INPUT_CATEGORY_COLORS[category]) : void 0;
};
/**
* The test input an image declares when the whole image is one of the project's test images,
* also after lossy formats and resizing: the grid, optionally on a uniform border. Every pixel
* must match the grid repainted from the bytes it carries (TestImageGrid.ts,
* `matchesTestImageGrid`), so nothing else can be drawn on or around it.
*/
async function detectTestImage(image, key, { whole = true } = {}) {
	if (!TEST_INPUT_KEY_PATTERN.test(key)) return;
	const grid = readTestImageGrid(image);
	if (!grid) return;
	const { data } = grid;
	const length = data[0] << 8 | data[1];
	if (!length || 18 + length > data.length) return;
	const signed = data.subarray(18, 18 + length);
	const scenario = await detectTestTrigger(`<!calmlens-test ${[...data.subarray(2, 18)].map((byte) => byte.toString(16).padStart(2, "0")).join("")} ${toBase64Url(signed)}>`, key);
	if (!scenario || !whole) return scenario;
	return matchesTestImageGrid(image, grid, paintTestImageGrid(data.subarray(0, 18 + length), testImagePalette(scenario))) ? scenario : void 0;
}
export { testInputForSignal as _, TEST_FACE_AGE_PRESETS as a, TEST_INPUT_QUALIFIER_ERRORS as c, generateCompactTestCode as d, generateTestTextCode as f, paintTestImage as g, getTestInputTag as h, TEST_FACE_AGE_MAX as i, detectTestImage as l, getTestInputQualifiers as m, TEST_DETECTIONS_MAX as n, TEST_INPUT_KEY_PATTERN as o, getImageTestCategories as p, TEST_DETECTION_BOX_MAX as r, TEST_INPUT_PRESETS as s, COMPACT_TEST_SIGNALS as t, detectTestTrigger as u };
