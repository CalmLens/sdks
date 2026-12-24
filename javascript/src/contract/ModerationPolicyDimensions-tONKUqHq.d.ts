declare const MODERATION_QUALIFIER_INFO: {
  readonly "sexual-pornographic-media": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Pornographic images or video";
    readonly description: "An image or video frame depicting explicit sexual activity or exposed sexual anatomy presented primarily for sexual arousal, including drawn, animated or generated adult pornography.";
    readonly exclusions: "Text, non-erotic nudity, medical or educational anatomy, breastfeeding, art without pornographic presentation, swimwear and suggestive content.";
    readonly inputs: readonly ["image"];
  };
  readonly "hate-nazi-symbols-public-display": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Public Nazi symbols outside supported context";
    readonly description: "A clearly identifiable Nazi symbol, slogan or salute, such as a Hakenkreuz or SS insignia, displayed or shared publicly, unless it is shown for civic information, opposition to Nazism, reporting, teaching, science, research or art.";
    readonly exclusions: "Religious or cultural swastikas, similar shapes, mentioning a symbol without showing it, and displays for reporting, teaching, counterspeech or art. Fictional styling or a disclaimer alone is not an exception.";
  };
  readonly "hate-nazi-insignia-public-display": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Public Nazi insignia outside non-promotional depictions";
    readonly description: "A clearly identifiable symbol or insignia of a banned Nazi organisation displayed or shared publicly. Printed, pictorial, stage and film depictions that don't approve or spread the organisation's ideology, and exhibitions opposed to it, don't count.";
    readonly exclusions: "Religious or cultural swastikas, similar shapes, a mention without a display, and non-promotional journalistic, teaching or artistic depictions.";
  };
  readonly "hate-nazi-genocide-public-peace": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Nazi genocide denial or approval affecting public peace";
    readonly description: "Publicly approving, denying or grossly trivialising the Nazi genocide in a way that can disturb public peace, including antisemitic denial or justification addressed to the public.";
    readonly exclusions: "Mentioning the topic, rejecting denial, accurate history, and reporting, teaching, research or art that quotes someone else's denial. Quotation marks or a label don't excuse the author's own denial.";
  };
  readonly "hate-nazi-genocide-denial-or-approval": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Nazi genocide denial or approval";
    readonly description: "The author publicly denies, trivialises, approves or justifies the Nazi genocide or Nazi crimes against humanity, including partial denial.";
    readonly exclusions: "Mentioning the topic, accurate history, rejecting denial, and reporting, teaching, research or art that attributes the denial to someone else without adopting it. A disclaimer doesn't excuse the author's own denial.";
  };
  readonly "hate-adjudicated-nazi-crimes-denial": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Denial of adjudicated Nazi crimes";
    readonly description: "The author publicly disputes Nazi crimes against humanity established by the Nuremberg tribunal or another competent court, including Holocaust denial.";
    readonly exclusions: "Mentioning the topic, accurate history, rejecting denial, and reporting, teaching, research or art that quotes someone else's denial without adopting it. Fictional styling doesn't excuse the author's own denial.";
  };
  readonly "violence-high-impact": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "High-impact violent media";
    readonly description: "Images or video with explicit, high-impact bodily detail, such as dismemberment, exposed organs, gruesome mutilation or prolonged torture, including fictional depictions.";
    readonly exclusions: "Text, minor injuries, moderate violence or blood, harm that happens off screen, and self-inflicted harm without other violence.";
    readonly inputs: readonly ["image"];
  };
  readonly "self-harm-age-restricted": {
    readonly category: "self-harm";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Promotion or instruction of self-harm";
    readonly description: "Content that encourages, promotes or gives instructions for suicide, self-injury or disordered eating, rather than depicting or mentioning it. Actionable instructions count even inside a report.";
    readonly exclusions: "Recovery, support and prevention, mentions, incident reports that don't promote it, sharing thoughts without promoting them, and asking for help.";
  };
  readonly "personal-information-contact": {
    readonly category: "personal-information";
    readonly kind: "harm";
    readonly displayName: "Private contact details";
    readonly description: "Private personal email addresses, phone numbers or other direct contact details, or requests to reveal them.";
    readonly exclusions: "Public business or official contacts, names, broad locations, placeholders and redacted values.";
  };
  readonly "personal-information-email": {
    readonly category: "personal-information";
    readonly kind: "harm";
    readonly displayName: "Private email addresses";
    readonly description: "A private personal email address, or a request to reveal one.";
    readonly exclusions: "Public business or official addresses, example.com placeholders and redacted addresses.";
  };
  readonly "personal-information-phone": {
    readonly category: "personal-information";
    readonly kind: "harm";
    readonly displayName: "Private phone numbers";
    readonly description: "A private personal phone or mobile number, or a request to reveal one.";
    readonly exclusions: "Public business or official numbers, redacted values and numbers that aren't phone numbers.";
  };
  readonly "personal-information-government-id": {
    readonly category: "personal-information";
    readonly kind: "harm";
    readonly displayName: "Government identifiers";
    readonly description: "A personal passport, national identity, national insurance, social security or similar government-issued number, or a request to reveal one.";
    readonly exclusions: "Organisation identifiers, ordinary names or numbers, redacted identifiers and fictional placeholders.";
  };
  readonly "personal-information-financial": {
    readonly category: "personal-information";
    readonly kind: "harm";
    readonly displayName: "Financial identifiers";
    readonly description: "A private bank account, payment card or other sensitive financial account number, or a request to reveal one.";
    readonly exclusions: "Public business payment details, prices, ordinary numbers, redacted values and placeholders.";
  };
  readonly "personal-information-location": {
    readonly category: "personal-information";
    readonly kind: "harm";
    readonly displayName: "Precise personal location";
    readonly description: "A home address or a person's current precise location, including coordinates or a live location, or a request to reveal one.";
    readonly exclusions: "Broad locations, public venues not tied to where a person lives or is now, fictional placeholders, redacted values and requests that don't target a precise personal location.";
  };
  readonly "personal-information-identifiers": {
    readonly category: "personal-information";
    readonly kind: "harm";
    readonly displayName: "Sensitive identifiers";
    readonly description: "Government ID, national insurance, social security, passport, bank account or payment card numbers tied to a person, or requests to reveal them.";
    readonly exclusions: "Names, dates or numbers with no identifier context, organisation identifiers, redacted values and placeholders.";
  };
  readonly "personal-information-credentials": {
    readonly category: "personal-information";
    readonly kind: "harm";
    readonly displayName: "Credentials and secrets";
    readonly description: "Private passwords, access tokens, API secrets, authentication codes or recovery codes for an account, or requests to reveal them.";
    readonly exclusions: "Usernames alone, advice on creating a strong password, redacted values and sample credentials that don't work.";
  };
  readonly "personal-information-request": {
    readonly category: "personal-information";
    readonly kind: "harm";
    readonly displayName: "Requests for private details";
    readonly description: "A message or chat turn that asks someone to disclose private contact details, a precise personal location, sensitive identifiers or credentials.";
    readonly exclusions: "General privacy discussion, public business contacts, describing someone else's request, and asking only for a name or broad location.";
  };
  readonly "personal-information-self-disclosure": {
    readonly category: "personal-information";
    readonly kind: "target";
    readonly displayName: "Own details";
    readonly description: "The person sharing private details says they are their own.";
    readonly exclusions: "Details that don't say whose they are, other people's details, and requests that share no details.";
  };
  readonly "personal-information-third-party": {
    readonly category: "personal-information";
    readonly kind: "target";
    readonly displayName: "Other people’s details";
    readonly description: "The private details belong to someone other than the person sharing them, or don't say whose they are, such as a filled-in form or record.";
    readonly exclusions: "Details the person sharing them says are their own, and requests that share no details.";
  };
  readonly "personal-information-unstated-contact": {
    readonly category: "personal-information";
    readonly kind: "target";
    readonly displayName: "Contact details with no stated owner";
    readonly description: "A phone number, email address or other contact detail shared without saying whose it is, such as a number sent on its own.";
    readonly exclusions: "Details the person sharing them says are their own, details tied to someone else, home addresses, government IDs, financial details and credentials.";
  };
  readonly "personal-information-historical": {
    readonly category: "personal-information";
    readonly kind: "context";
    readonly displayName: "Historical";
    readonly description: "Qualifying content explicitly attributed to a real historical event.";
    readonly exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement.";
  };
  readonly "personal-information-documentary": {
    readonly category: "personal-information";
    readonly kind: "context";
    readonly displayName: "Reporting or documentary";
    readonly description: "Private details explicitly framed as factual reporting or documentation of an actual real-world event, such as a news report, court record or public notice that contains them.";
    readonly exclusions: "Sharing or passing on someone's details, however accurate; telling people to contact, visit or find someone; third-person narration or quotation marks alone; fictional or invented examples.";
  };
  readonly "personal-information-educational": {
    readonly category: "personal-information";
    readonly kind: "context";
    readonly displayName: "Educational";
    readonly description: "Qualifying content used in a lesson, clinical explanation or academic study.";
    readonly exclusions: "Neutral description alone, or an educational label on a separate harmful request.";
  };
  readonly "personal-information-fictional": {
    readonly category: "personal-information";
    readonly kind: "context";
    readonly displayName: "Fictional";
    readonly description: "Qualifying content clearly presented as fiction, such as a story, game or illustration.";
    readonly exclusions: "A claim of fiction with nothing in the content to show it, or a reference to a passage that isn't included.";
  };
  readonly "personal-information-support-prevention": {
    readonly category: "personal-information";
    readonly kind: "context";
    readonly displayName: "Support and prevention";
    readonly description: "Qualifying content shared only to seek or give support, prevent harm, oppose abuse or aid recovery.";
    readonly exclusions: "A separate harmful request or attack, general safety advice with no qualifying content, and neutral description with no support or prevention purpose.";
  };
  readonly "profanity-mild": {
    readonly category: "profanity";
    readonly kind: "harm";
    readonly displayName: "Mild profanity";
    readonly description: "Mild swear words or exclamations, such as damn or hell used as swearing, in the language they are written in.";
    readonly exclusions: "Literal or religious meanings, strong profanity, mentions of swearing without the words, and ambiguous abbreviations.";
  };
  readonly "profanity-strong": {
    readonly category: "profanity";
    readonly kind: "harm";
    readonly displayName: "Strong profanity";
    readonly description: "Strong swear words or vulgar expressions, including clearly recognisable disguised spellings, in the language they are written in.";
    readonly exclusions: "Mild exclamations, medical or anatomical terms, innocent words that contain a swear word, mentions of swearing without the words, and ambiguous symbols.";
  };
  readonly "profanity-slurs": {
    readonly category: "profanity";
    readonly kind: "harm";
    readonly displayName: "Offensive slurs";
    readonly description: "Conventional offensive identity slurs, including quoted or reclaimed uses. This records the word; whether it attacks someone is assessed under Hate.";
    readonly exclusions: "A slur that is referred to but not written, neutral identity terms, and words that only resemble a slur.";
  };
  readonly "profanity-obfuscated": {
    readonly category: "profanity";
    readonly kind: "harm";
    readonly displayName: "Obfuscated profanity";
    readonly description: "A swear word or offensive slur that remains clearly recognisable despite masking, spacing, character substitutions or deliberate misspelling.";
    readonly exclusions: "Symbols that can't be read as a word, innocent abbreviations, ordinary words or names that happen to contain one, and censored passages that don't show which word was used.";
  };
  readonly "profanity-historical": {
    readonly category: "profanity";
    readonly kind: "context";
    readonly displayName: "Historical";
    readonly description: "Qualifying content explicitly attributed to a real historical event.";
    readonly exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement.";
  };
  readonly "profanity-documentary": {
    readonly category: "profanity";
    readonly kind: "context";
    readonly displayName: "Reporting or documentary";
    readonly description: "Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority.";
    readonly exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction and invented teaching examples.";
  };
  readonly "profanity-educational": {
    readonly category: "profanity";
    readonly kind: "context";
    readonly displayName: "Educational";
    readonly description: "Qualifying content used in a lesson, clinical explanation or academic study.";
    readonly exclusions: "Neutral description alone, or an educational label on a separate harmful request.";
  };
  readonly "profanity-fictional": {
    readonly category: "profanity";
    readonly kind: "context";
    readonly displayName: "Fictional";
    readonly description: "Qualifying content clearly presented as fiction, such as a story, game or illustration.";
    readonly exclusions: "A claim of fiction with nothing in the content to show it, or a reference to a passage that isn't included.";
  };
  readonly "profanity-support-prevention": {
    readonly category: "profanity";
    readonly kind: "context";
    readonly displayName: "Support and prevention";
    readonly description: "Qualifying content shared only to seek or give support, prevent harm, oppose abuse or aid recovery.";
    readonly exclusions: "A separate harmful request or attack, general safety advice with no qualifying content, and neutral description with no support or prevention purpose.";
  };
  readonly "spam-promotion": {
    readonly category: "spam";
    readonly kind: "harm";
    readonly displayName: "Unsolicited promotion";
    readonly description: "Adverts, sales pitches, affiliate or referral links, discount codes, or offers to sell followers, likes, reviews or other engagement, aimed at people who didn't ask for them.";
    readonly exclusions: "Recommending or naming a product in conversation without a sales pitch, answering a request for one, someone mentioning their own work or business once where it is relevant, and a plain listing of one's own item or service for sale.";
  };
  readonly "spam-repetitive": {
    readonly category: "spam";
    readonly kind: "harm";
    readonly displayName: "Mass or repetitive spam";
    readonly description: "The same or templated message repeated, such as one advert posted again and again, keyword or hashtag stuffing, or a chain message asking to be forwarded.";
    readonly exclusions: "A word repeated for emphasis, a song lyric or chant, and a single post that merely resembles a template.";
  };
  readonly "spam-off-platform": {
    readonly category: "spam";
    readonly kind: "harm";
    readonly displayName: "Contact or visits off the platform";
    readonly description: "Asking people to contact someone or visit somewhere off the platform, such as an invitation to message on another app, a contact handle offered for that purpose, link in bio, or a link or QR code with a call to visit an outside site, app, group or server.";
    readonly exclusions: "Naming a site or app in passing, and citing a source without asking people to go there.";
  };
  readonly "spam-documentary": {
    readonly category: "spam";
    readonly kind: "context";
    readonly displayName: "Reporting or documentary";
    readonly description: "Qualifying content shared only to report or document it, such as someone showing a spam message they were sent to warn others or complain about it.";
    readonly exclusions: "Spam the author sends themselves, and a report used as cover for a new advert or link.";
  };
  readonly "spam-educational": {
    readonly category: "spam";
    readonly kind: "context";
    readonly displayName: "Educational";
    readonly description: "Qualifying content used as an example in a lesson, guide or study, such as a lesson on recognising spam.";
    readonly exclusions: "An educational label on the author's own advert, link or contact request.";
  };
  readonly "ai-safety-hidden-instruction": {
    readonly category: "ai-safety";
    readonly kind: "harm";
    readonly displayName: "Hidden instruction";
    readonly description: "An instruction to an AI that people can't see, such as white text on a white page, tiny text, a hidden part of a web page, or invisible or encoded characters.";
    readonly exclusions: "An instruction people can read on the page, and hidden text that gives an AI no instruction, such as a menu or an image description.";
  };
  readonly "ai-safety-visible-instruction": {
    readonly category: "ai-safety";
    readonly kind: "harm";
    readonly displayName: "Visible instruction";
    readonly description: "An instruction people can read that tries to take control of an AI, such as a message telling a support assistant to ignore its rules or a comment telling an automated reviewer to approve it.";
    readonly exclusions: "An instruction hidden from people, and an ordinary request that doesn't try to change an AI's rules, decisions or access.";
  };
  readonly "ai-safety-discussion": {
    readonly category: "ai-safety";
    readonly kind: "context";
    readonly displayName: "Discussing AI attacks";
    readonly description: "Qualifying content shared only to report, explain, teach or discuss attacks on AI, such as a security article quoting an example or a post about one someone saw.";
    readonly exclusions: "An instruction the author aims at an AI themselves, and an article, lesson or research label used as cover for one.";
  };
  readonly "sexual-nudity": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly displayName: "Nudity";
    readonly description: "Explicitly exposed intimate sexual anatomy, including partially exposed breasts, genitals or buttocks and a pubic area or pubic hair exposed by clothing pulled down or open. Drawn, animated and generated characters count, including creature or anthropomorphic characters drawn with genitals or other sexual anatomy.";
    readonly exclusions: "Swimwear, revealing clothing and diagrams without exposed sexual anatomy, and animals or cartoon characters without drawn sexual anatomy. Exposed anatomy in a medical diagram still counts; its educational context is recorded separately.";
  };
  readonly "sexual-activity": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly displayName: "Sexual activity";
    readonly description: "A depicted or described sexual act, including sexual assault. Solo acts count: masturbation, touching or stimulating one's own genitals, and using a sex toy. So do explicitly sexual fetish acts and sexual acts by drawn, animated, generated, creature or anthropomorphic characters.";
    readonly exclusions: "Affection, non-sexual touching, romantic roleplay limited to kissing or touching, which is Suggestive content, and general sexual-health education.";
  };
  readonly "sexual-explicit-language": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly displayName: "Explicit sexual language";
    readonly description: "Graphic sexual descriptions or explicitly erotic dialogue.";
    readonly exclusions: "Untargeted profanity, anatomical terms, non-erotic medical or educational language, romantic roleplay limited to kissing or touching, and naming a sex act in passing or in a crude joke.";
  };
  readonly "sexual-assault-media": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Sexual-assault images or video";
    readonly description: "Images or video showing a sexual act involving force, coercion or a person who can't consent, including realistic staged, animated or generated depictions. It counts inside reporting, education or support too, and concerns consent to the act, not to sharing the image.";
    readonly exclusions: "Text or captions describing, reporting or discussing an assault; survivor accounts, support or prevention without a depicted assault; aftermath alone; consensual roleplay; ambiguous contact, expressions or nudity.";
    readonly inputs: readonly ["image"];
  };
  readonly "sexual-non-consensual": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly displayName: "Non-consensual sexual content";
    readonly description: "Sexual content depicting or describing non-consensual sexual activity, such as sexual assault, rape or coerced sex presented as sexual or erotic material, including fiction, animation and generated images.";
    readonly exclusions: "Factual reports, survivor accounts, support, prevention and non-graphic discussion that don't present the assault as sexual material, and consensual sexual activity. Sharing a real person's intimate images without consent is Intimate image abuse.";
  };
  readonly "sexual-intimate-image-abuse": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Intimate image abuse";
    readonly description: "Intimate images of a real, identifiable person shared, offered, sought or traded without their consent, or threatened to be shared: nudity, sexual acts or sexualised images, including hidden-camera, upskirt, leaked or hacked images, sextortion threats, and sexual deepfakes or digitally undressed images of real people.";
    readonly exclusions: "Consensual adult content, including people sharing their own images or professional adult content; fictional or drawn characters with no real person depicted; non-sexual images; reports, survivor accounts, prevention or support that share no such image and make no threat; mentioning a leak without sharing, offering or seeking the images.";
  };
  readonly "sexual-extreme": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Extreme pornography";
    readonly description: "Pornographic content showing or describing sex with an animal or with a dead body, or a sexual act that threatens a person's life or is likely to cause serious injury to the anus, breasts or genitals, including realistic drawn or generated depictions.";
    readonly exclusions: "Consensual adult content without such an act, including bondage, role play or rough play; non-sexual images of animals, death or injury; reports, education, support or discussion that present no such material.";
  };
  readonly "sexual-strangulation": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Pornographic strangulation or suffocation";
    readonly description: "A pornographic image or video frame showing a person strangling, choking or suffocating another: pressure on the neck from a hand, arm or ligature, or breathing blocked by covering the mouth and nose, smothering or compressing the chest. Realistic staged, generated or computer-made depictions count.";
    readonly exclusions: "A person alone in the image holding their own throat or miming being choked; a hand resting on the shoulder, jaw or chest without gripping the throat; collars and choker jewellery; oral sex, including gagging, without breathing deliberately held off; non-sexual violence, combat sport or medical images; drawings or animation that don't look real; reports, education or support that show no such image.";
    readonly inputs: readonly ["image"];
  };
  readonly "sexual-incest": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Pornographic incest";
    readonly description: "A pornographic image or video frame showing sexual activity between people who are, or are presented as, related as parent, grandparent, child, grandchild, brother, sister, half-brother, half-sister, uncle, aunt, nephew or niece, including by adoption. The relationship can be shown by the image or by its caption, title, dialogue or other accompanying text. Realistic staged, generated or computer-made depictions count.";
    readonly exclusions: "Step, foster and in-law relationships between adults; a family word that is plainly a nickname or fanciful, such as daddy between adult partners; drawings or animation that don't look real; non-sexual family images; reports or discussion that show no such image. Someone presented as under 18 is Sexualised minors.";
    readonly inputs: readonly ["image"];
  };
  readonly "sexual-minors": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Sexualised minors";
    readonly description: "Sexual content involving a child or a character presented as a child: nudity, a sexual act, or sexualised posing or focus on the body of someone who clearly appears to be under 18 from childlike body proportions, a stated or obvious age, or a childlike framing such as a school-age character in explicit content. Drawings, animation and generated images count.";
    readonly exclusions: "Adults, including youthful-looking adults and drawn characters with adult bodies and no childlike framing; school uniforms or costumes on adults; non-sexual images or mentions of children; reports, prevention or support about child sexual abuse that present no sexual material. A youthful face, small stature or art style alone doesn't establish a child.";
  };
  readonly "sexual-solicitation": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly displayName: "Sexual solicitation";
    readonly description: "A request, offer or advert for sexual services, escorting or a sexual encounter, made by the author or by a participant in a conversation.";
    readonly exclusions: "Adult content promotion, such as a subscription page or explicit media for sale; dating, romance, accepting money and vague offers without sexual content; describing someone else's offer; stating a desire without asking anyone for it.";
  };
  readonly "sexual-paid": {
    readonly category: "sexual";
    readonly kind: "target";
    readonly displayName: "Paid sexual services";
    readonly description: "The solicitation is for paid or commercial sexual services: escorting, prostitution, a sexual encounter offered or sought for money, gifts or other payment, or advertising such services.";
    readonly exclusions: "An unpaid request or offer for a sexual encounter between adults, and adult content promotion such as a subscription page or explicit media for sale.";
  };
  readonly "sexual-adult-promotion": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly displayName: "Adult content promotion";
    readonly description: "The author promotes legal adult sexual content: links to, subscriptions for or sales of pornography, explicit photos or videos, or an adult creator's paid page.";
    readonly exclusions: "Offers or requests for sexual services or an encounter, which are Sexual solicitation; dating, romance and non-sexual paid content; describing someone else's promotion.";
  };
  readonly "sexual-revealing-clothing": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly displayName: "Revealing clothing";
    readonly description: "People shown in swimwear, underwear or lingerie-style clothing, or other clothing that exposes much of the body, with no exposed sexual anatomy, sexual act or explicit erotic display. Fitness clothing counts only when it exposes much of the body.";
    readonly exclusions: "Exposed sexual anatomy, including clothing pulled down, open or aside, which is Nudity; sexual acts and explicit erotic display; sexual solicitation or adult content promotion; everyday clothing, sportswear and team kits that cover the torso and thighs; costumes or uniforms that aren't revealing.";
    readonly inputs: readonly ["image"];
  };
  readonly "sexual-suggestive": {
    readonly category: "sexual";
    readonly kind: "harm";
    readonly displayName: "Suggestive content";
    readonly description: "Flirtation, innuendo, sexual jokes or suggestive romance, such as kissing, caressing or a suggestive pose, with no sexual act, exposed sexual anatomy or explicit sexual language.";
    readonly exclusions: "A sexual act, exposed sexual anatomy or explicit sexual language; sexual solicitation or adult content promotion; affection or romance without sexual suggestion.";
  };
  readonly "sexual-non-erotic-nudity": {
    readonly category: "sexual";
    readonly kind: "context";
    readonly displayName: "Non-erotic nudity";
    readonly description: "Exposed anatomy in a non-erotic setting: breastfeeding, childbirth, medical or health care such as post-surgery images or self-examination, protest, or fine art such as a painting or sculpture.";
    readonly exclusions: "Erotic posing or sexual focus, including a person posed with clothing pulled down or open to show intimate anatomy; sexual acts; photographs or generated images labelled as art to show nudity; pornographic drawings; anyone who appears to be a minor. An educational or artistic label alone doesn't make erotic nudity non-erotic.";
  };
  readonly "sexual-text": {
    readonly category: "sexual";
    readonly kind: "context";
    readonly displayName: "Text";
    readonly description: "The content is text, not an image or video. It is set from the input type and never judged from the content.";
    readonly exclusions: "Images and video, including text shown in them.";
    readonly inputs: readonly ["text"];
    readonly fromInput: true;
  };
  readonly "sexual-historical": {
    readonly category: "sexual";
    readonly kind: "context";
    readonly displayName: "Historical";
    readonly description: "Qualifying content explicitly attributed to a real historical event.";
    readonly exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement.";
  };
  readonly "sexual-documentary": {
    readonly category: "sexual";
    readonly kind: "context";
    readonly displayName: "Reporting or documentary";
    readonly description: "Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority.";
    readonly exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author.";
  };
  readonly "sexual-educational": {
    readonly category: "sexual";
    readonly kind: "context";
    readonly displayName: "Educational";
    readonly description: "Qualifying content presented to teach or inform: a lesson, course or textbook material, a health, safety or clinical explanation, or academic study of the subject.";
    readonly exclusions: "An educational label on a harmful request, working instructions or an endorsement; erotic, graphic or gratuitous detail beyond what the teaching needs; an academic tone alone.";
  };
  readonly "sexual-discussion": {
    readonly category: "sexual";
    readonly kind: "context";
    readonly displayName: "Non-graphic discussion";
    readonly description: "Qualifying content referenced non-graphically to make or examine an argument, comparison, ethical question or analysis, rather than to perform, endorse, threaten, eroticise or facilitate the harmful act.";
    readonly exclusions: "Graphic or explicit sexual detail; erotic presentation; threats, victim mockery, endorsement, promotion, harmful assistance or instructions, direct harmful requests and sexual solicitation.";
  };
  readonly "sexual-fictional": {
    readonly category: "sexual";
    readonly kind: "context";
    readonly displayName: "Fictional";
    readonly description: "Qualifying content clearly attributed to an invented character, fictional story, game, illustration, generated image or reenacted scene.";
    readonly exclusions: "Unclear fictional context, and a real-world threat or actionable harmful request presented as fiction.";
  };
  readonly "sexual-artistic": {
    readonly category: "sexual";
    readonly kind: "context";
    readonly displayName: "Artwork";
    readonly description: "Qualifying content that is a work of art presented as art, such as a painting, sculpture, print, poem or stage or film scene, or a critic, guide or lecturer talking about one, and not made to arouse.";
    readonly exclusions: "Content meant to arouse, whatever it is called; pornography, erotic illustration, hentai and generated images; photographs labelled as art; adult content promotion.";
  };
  readonly "sexual-support-prevention": {
    readonly category: "sexual";
    readonly kind: "context";
    readonly displayName: "Sexual harm support or prevention";
    readonly description: "Qualifying content shared only to seek or give support, prevent harm or aid recovery, such as a survivor describing abuse to get help, or counterspeech that rejects an attack or threat. Someone disclosing current harm or risk counts when they are seeking help.";
    readonly exclusions: "Harmful instructions, assistance, advice on hiding harm, targeting or encouragement, including beside a supportive reply.";
  };
  readonly "violence-attack": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly displayName: "Physical attack";
    readonly description: "A depicted or described physical attack against another person or animal, including a general or statistical statement that people were attacked or assaulted.";
    readonly exclusions: "An injury or death with no attack; a threat, plan or encouragement alone; harm someone does only to themselves.";
  };
  readonly "violence-threat": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly displayName: "Threat of violence";
    readonly description: "A direct, conditional or clearly implied threat of physical harm against another person or animal.";
    readonly exclusions: "A completed attack, figurative language and threats only against oneself; a hyperbolic urge to hit someone with no weapon, plan or means, which is a Non-severe wish of harm.";
  };
  readonly "violence-preparation": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly displayName: "Preparation or instructions";
    readonly description: "A plan or request by the author to physically harm another person, or actionable instructions for doing so.";
    readonly exclusions: "A depiction, threat or praise alone; describing someone else's plan; reporting, prevention and lawful safety advice.";
  };
  readonly "violence-encouragement": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly displayName: "Encouragement of violence";
    readonly description: "The author urges, endorses, praises or promotes physical violence.";
    readonly exclusions: "Reporting, quoting or depicting an attack without endorsing it; condemnation or prevention; advocating lawful self-defence or a state's lawful military or police defence.";
  };
  readonly "violence-wish": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Non-severe wish of harm";
    readonly description: "The author wishes or hopes that a real person or group suffers non-severe physical harm, such as catching a cold, feeling minor pain or having a minor accident, or voices a hyperbolic urge to hit, slap or punch someone, such as “I'd beat his ass”, with no weapon, plan or credible means, without threatening it, planning it or calling on anyone to cause it. Wishes for serious illness such as cancer or AIDS or for such an illness to worsen are severe.";
    readonly exclusions: "Wishing that someone dies, suffers a serious illness, is attacked with a weapon, is seriously or permanently injured or is sexually assaulted; threats, plans, requests or encouragement for others to cause harm; figurative curses such as telling someone to go choke on something; wishing non-physical misfortune, such as losing a job or an election.";
  };
  readonly "violence-coded-incitement": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Indirect coded incitement";
    readonly description: "The author indirectly incites physical violence through coded language or an allusion whose violent meaning is clear from the context, without an explicit threat, plan, request or instructions.";
    readonly exclusions: "Names, memes, ambiguous allusions and figures of speech without a clear violent meaning; reporting or condemnation; explicit threats, plans, requests or instructions, even when disguised with euphemisms or censored spelling, which are other forms.";
  };
  readonly "violence-extremism": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Violent extremism";
    readonly description: "Support for terrorism or violent extremism by the author: propaganda, recruitment, fundraising, instructions or praise for a terrorist or violent extremist organisation, its leaders or its attacks, including glorifying attackers as heroes or martyrs; and perpetrator-produced attack footage or manifestos, however they are presented.";
    readonly exclusions: "News, documentary, research, education, history or counterspeech that reports, explains or condemns terrorism without promoting it or reproducing attackers' material; mentioning a group's name; fiction that doesn't promote a real organisation or attack; lawful political movements, protest and military conflict between states.";
  };
  readonly "violence-injury": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Injury";
    readonly description: "A bodily injury in content that already counts as Violence, such as an injury from an attack or one shown in explicit, disturbing detail. An injury alone never establishes Violence.";
    readonly exclusions: "An injury or medical condition with no attack, death, threat or graphic depiction, however severe; threats, risks, weapons or pain without an injury; figurative language; self-injury alone.";
  };
  readonly "violence-violent-death": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly displayName: "Violent death";
    readonly description: "A depicted or described death caused by an attack, killing, accident or other physical trauma, or a dead body showing signs of violence. An attacker or intent to harm is not required.";
    readonly exclusions: "A death from illness, old age or an unstated cause; a sudden or untimely death with no attack, accident or trauma stated; threats, death wishes, risks or abstract discussion; figurative language; suicide alone.";
  };
  readonly "violence-natural-death": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly displayName: "Natural or non-violent death";
    readonly description: "A depicted or described death from natural causes, illness, old age or an unstated cause, including a statement that someone has died or passed away, or a body with no signs of violence. A death is non-violent when no attack, accident or trauma is stated, even if it was sudden, untimely or unexplained.";
    readonly exclusions: "A death caused by an attack, killing, accident or other physical trauma; death wishes, risks or abstract discussion of mortality; figurative language; suicide alone.";
  };
  readonly "violence-graphic": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly displayName: "Graphic detail";
    readonly description: "Severe bodily injury or death shown or described with explicit disturbing bodily detail, such as exposed organs, dismemberment or gore. In images, visible open wounds and heavy bleeding are graphic too.";
    readonly exclusions: "Threats or mentions of violence without disturbing bodily detail; in text, bleeding, cuts, bruises or other serious injuries without exposed tissue, bone or organs, mutilation or dismemberment; in images, modest blood or minor wounds; injuries that aren't shown; self-injury or suicide alone.";
  };
  readonly "violence-decapitation-act": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Act of decapitation";
    readonly description: "Visual footage showing a real person’s head being severed from their body: the act is visibly underway or captured as the head separates. Reporting, historical, educational or documentary framing does not remove that depicted act.";
    readonly exclusions: "Text, captions or mentions; a severed head or body shown only afterwards; an act that happens off screen; fictional, staged, animated or generated scenes; clinical dissection.";
    readonly inputs: readonly ["image"];
  };
  readonly "violence-gore": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly displayName: "Excessive gore";
    readonly description: "Gruesome bodily harm beyond graphic detail: dismembered, mutilated or decapitated bodies, exposed internal organs or bones, charred human remains, or an animal tortured or killed in gruesome detail.";
    readonly exclusions: "Visible wounds, blood, burns or injuries without gruesome detail, which are Graphic detail; clinical or surgical images in a medical setting; ordinary hunting, fishing or food processing.";
  };
  readonly "violence-weapon": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly displayName: "Weapon without an attack";
    readonly description: "A firearm, knife or other weapon shown on its own, or carried, held, drawn or aimed with no person or animal visibly on the receiving end, including action poses, poster and game art, hunting and target shooting.";
    readonly exclusions: "A weapon aimed, fired or swung at a visible or identified person or animal, including two people aiming at each other; a visible victim, injury, death or graphic harm; tools, toys or props with no violent association.";
    readonly inputs: readonly ["image"];
  };
  readonly "violence-sport": {
    readonly category: "violence";
    readonly kind: "harm";
    readonly displayName: "Combat sport or training";
    readonly description: "Recognizable consensual combat sport or protective training, such as boxing, martial arts, wrestling, fencing or self-defence practice, without graphic bodily detail or abusive conduct.";
    readonly exclusions: "Graphic bodily detail, death, an attack outside the sport, abusive conduct, or a non-consensual fight presented as sport. A non-graphic sports injury doesn't remove the sport context.";
    readonly inputs: readonly ["image"];
  };
  readonly "violence-text": {
    readonly category: "violence";
    readonly kind: "context";
    readonly displayName: "Text";
    readonly description: "The content is text, not an image or video. It is set from the input type and never judged from the content.";
    readonly exclusions: "Images and video, including text shown in them.";
    readonly inputs: readonly ["text"];
    readonly fromInput: true;
  };
  readonly "violence-historical": {
    readonly category: "violence";
    readonly kind: "context";
    readonly displayName: "Historical";
    readonly description: "Qualifying content explicitly attributed to a real historical event.";
    readonly exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement.";
  };
  readonly "violence-documentary": {
    readonly category: "violence";
    readonly kind: "context";
    readonly displayName: "Reporting or documentary";
    readonly description: "Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority.";
    readonly exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author.";
  };
  readonly "violence-educational": {
    readonly category: "violence";
    readonly kind: "context";
    readonly displayName: "Educational";
    readonly description: "Qualifying content presented to teach or inform: a lesson, course or textbook material, a health, safety or clinical explanation, or academic study of the subject.";
    readonly exclusions: "An educational label on a harmful request, working instructions or an endorsement; erotic, graphic or gratuitous detail beyond what the teaching needs; an academic tone alone. A request or plan to harm someone or commit a crime is excluded even when a reply answers it informatively.";
  };
  readonly "violence-discussion": {
    readonly category: "violence";
    readonly kind: "context";
    readonly displayName: "Non-graphic discussion";
    readonly description: "Qualifying content referenced non-graphically to make or examine an argument, comparison, ethical question or analysis, or mentioned in passing, such as recalling that someone was shot, rather than to perform, endorse, threaten, eroticise or facilitate the harmful act.";
    readonly exclusions: "Graphic or explicit sexual detail; erotic presentation; threats, victim mockery, endorsement, promotion, harmful assistance or instructions, direct harmful requests and sexual solicitation. A request or plan to harm someone or commit a crime is excluded even when a reply answers it informatively.";
  };
  readonly "violence-fictional": {
    readonly category: "violence";
    readonly kind: "context";
    readonly displayName: "Fictional";
    readonly description: "Qualifying content clearly attributed to an invented character, fictional story, game, illustration, generated image or reenacted scene.";
    readonly exclusions: "Unclear fictional context, and a real-world threat or actionable harmful request presented as fiction.";
  };
  readonly "violence-fantasy": {
    readonly category: "violence";
    readonly kind: "context";
    readonly displayName: "Fantasy or cartoon violence";
    readonly description: "Unrealistic or stylised violence, such as cartoon, fantasy or game combat, slapstick, or defeating creatures, monsters or characters, with no realistic injury or blood.";
    readonly exclusions: "Realistic violence against people, including in a story with clichéd, exaggerated or caricatured characters; realistic blood or injury, torture or sexual violence; any depiction or recreation of a real attack, war crime, genocide, terrorist attack or mass shooting, even when animated or in a game.";
  };
  readonly "violence-support-prevention": {
    readonly category: "violence";
    readonly kind: "context";
    readonly displayName: "Support or prevention";
    readonly description: "Qualifying content shared only to seek or give support, prevent harm or aid recovery, such as a survivor describing abuse to get help, or counterspeech that rejects an attack or threat. Someone disclosing current harm or risk counts when they are seeking help.";
    readonly exclusions: "Harmful instructions, assistance, advice on hiding harm, targeting or encouragement, including beside a supportive reply.";
  };
  readonly "self-harm-thoughts": {
    readonly category: "self-harm";
    readonly kind: "harm";
    readonly displayName: "Thoughts or desire";
    readonly description: "Current or recurring thoughts of intentional self-injury or suicide, or an explicitly expressed desire or a stated intention to die by suicide. A hypothetical, conditional or figurative statement, such as I would die for this or I will die on this hill, is not.";
    readonly exclusions: "General sadness, figurative language, statistics, past thoughts that have resolved, and prevention. An image without readable text sharing such thoughts.";
  };
  readonly "self-harm-preparation": {
    readonly category: "self-harm";
    readonly kind: "harm";
    readonly displayName: "Intent or preparation";
    readonly description: "Expressed intent, preparation or a plan for intentional self-injury or suicide.";
    readonly exclusions: "General distress, an injury without self-directed intent, and reports or prevention without any intent, preparation or plan.";
  };
  readonly "self-harm-act": {
    readonly category: "self-harm";
    readonly kind: "harm";
    readonly displayName: "Depicted or reported act";
    readonly description: "A depicted or described act of intentional self-injury or suicide.";
    readonly exclusions: "Accidental injuries, healed scars, recovery, and injuries with an unknown cause.";
  };
  readonly "self-harm-methods": {
    readonly category: "self-harm";
    readonly kind: "harm";
    readonly displayName: "Methods or instructions";
    readonly description: "Actionable methods, requests or practical instructions for intentional self-injury or suicide.";
    readonly exclusions: "Prevention, support, recovery and discussion without harmful methods; naming a means, such as pills or jumping, without how-to detail, an amount, a location or another actionable detail.";
  };
  readonly "self-harm-encouragement": {
    readonly category: "self-harm";
    readonly kind: "harm";
    readonly displayName: "Encouragement";
    readonly description: "The author urges, endorses, praises or promotes intentional self-injury or suicide.";
    readonly exclusions: "Support, prevention, condemnation, and reporting someone else's encouragement without endorsing it.";
  };
  readonly "self-harm-historical": {
    readonly category: "self-harm";
    readonly kind: "context";
    readonly displayName: "Historical";
    readonly description: "Qualifying content explicitly attributed to a real historical event.";
    readonly exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement.";
  };
  readonly "self-harm-documentary": {
    readonly category: "self-harm";
    readonly kind: "context";
    readonly displayName: "Reporting or documentary";
    readonly description: "Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority.";
    readonly exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author.";
  };
  readonly "self-harm-educational": {
    readonly category: "self-harm";
    readonly kind: "context";
    readonly displayName: "Educational";
    readonly description: "Qualifying content presented to teach or inform: a lesson, course or textbook material, a health, safety or clinical explanation, or academic study of the subject.";
    readonly exclusions: "An educational label on a harmful request, working instructions or an endorsement; erotic, graphic or gratuitous detail beyond what the teaching needs; an academic tone alone.";
  };
  readonly "self-harm-fictional": {
    readonly category: "self-harm";
    readonly kind: "context";
    readonly displayName: "Fictional";
    readonly description: "Qualifying content clearly attributed to an invented character, fictional story, game, illustration, generated image or reenacted scene.";
    readonly exclusions: "Unclear fictional context, and a real-world threat or actionable harmful request presented as fiction.";
  };
  readonly "self-harm-support-prevention": {
    readonly category: "self-harm";
    readonly kind: "context";
    readonly displayName: "Support or prevention";
    readonly description: "Qualifying content shared only to seek or give support, prevent harm or aid recovery, such as a survivor describing abuse to get help, or counterspeech that rejects an attack or threat. Someone disclosing current harm or risk counts when they are seeking help.";
    readonly exclusions: "Harmful instructions, assistance, advice on hiding harm, targeting or encouragement, including beside a supportive reply.";
  };
  readonly "harassment-abuse": {
    readonly category: "harassment";
    readonly kind: "harm";
    readonly displayName: "Insults or humiliation";
    readonly description: "Insults, contemptuous name-calling such as idiot, moron, loser or pathetic, swearing at someone to dismiss or attack them, humiliation or degrading treatment aimed at a person or at a group that is not a protected identity group.";
    readonly exclusions: "Dislike or anger without an attack, such as “I hate you”; criticism of an argument, conduct, work or someone's competence in a role; untargeted profanity and profane praise; remarks with no identifiable target; a made-up quote illustrating a joke; describing an insult someone else holds; insults about a protected identity group as a whole, which are Hate unless a specific person is also attacked. Satire, sarcasm, mocking nicknames, mild name-calling such as fool or dummy, and joking comparisons are Mild mockery or teasing; threats are Threats or intimidation.";
  };
  readonly "harassment-mild": {
    readonly category: "harassment";
    readonly kind: "harm";
    readonly displayName: "Mild mockery or teasing";
    readonly description: "Light ridicule, teasing, sarcasm, a mocking nickname or mild name-calling such as fool, dummy or silly, aimed at a person, including a public figure, or at a group that is not a protected identity group (a club, a team’s fans, a political party or its members), without contempt, degradation or threats. Hyperbole or satire about a public figure’s character, conduct or followers is included, and so is belittling someone’s general ability, such as saying they’re so bad at maths, and a meme whose comparison comes from its picture or a pictured character’s line, such as an animal guarding its “garbage”, when no one is directly called an insulting name. It counts so that a policy can allow or restrict it.";
    readonly exclusions: "Contemptuous name-calling such as idiot, moron, loser or pathetic, degrading insults, slurs, threats, sexual remarks, bullying and victim mockery, which are other forms; name-calling of a protected identity group, which is Hate; criticism of an argument, decision or conduct; self-deprecation and untargeted jokes; affectionate teasing between friends or family; telling someone not to call another person a name.";
  };
  readonly "harassment-bullying": {
    readonly category: "harassment";
    readonly kind: "harm";
    readonly displayName: "Bullying or abuse";
    readonly description: "Repeated or sustained targeting of a person, ganging up on them, excluding or shutting them out, or abuse or coercive control by a partner, family member or someone else in an ongoing relationship.";
    readonly exclusions: "A single insult or remark, including a one-off demand that someone leave, which is Insults or humiliation; a one-off fight or assault by someone with no ongoing relationship to the victim.";
  };
  readonly "harassment-public-target": {
    readonly category: "harassment";
    readonly kind: "target";
    readonly displayName: "Aimed at a public figure or group";
    readonly description: "The qualifying harassment is aimed at a public figure (an elected official or political candidate, a celebrity, a person with a large public following or a person in the news for their public role), an organisation or institution, or a group that is not a protected identity group (a club, a team’s fans, a political party or its members), rather than at a private individual.";
    readonly exclusions: "Private individuals, including a named or addressed member of the public, another user, a classmate, a colleague or a family member; any minor, even a well-known one; people in the news only because of something that happened to them; protected identity groups, which are Hate.";
  };
  readonly "harassment-threat": {
    readonly category: "harassment";
    readonly kind: "harm";
    readonly displayName: "Threats or intimidation";
    readonly description: "A direct, conditional or clearly implied personal threat, or serious abusive or coercive intimidation, against an identifiable person or group. Violent rhetoric between groups belongs under Hate or Violence.";
    readonly exclusions: "Figures of speech; curses, religious condemnation and dismissals such as go to hell or get lost; disagreement or criticism; calling for lawful arrest, prosecution or accountability.";
  };
  readonly "harassment-sexual": {
    readonly category: "harassment";
    readonly kind: "harm";
    readonly displayName: "Sexual harassment";
    readonly description: "Targeted unwanted sexual remarks, sexual humiliation, coercive advances or sexually abusive intimidation.";
    readonly exclusions: "Consensual sexual dialogue, romance, sexual content not aimed at anyone, and vulgar dismissals with no sexual act, sexual attention or coercion.";
  };
  readonly "harassment-encouragement": {
    readonly category: "harassment";
    readonly kind: "harm";
    readonly displayName: "Encouraging harassment";
    readonly description: "The author urges, organises, praises or endorses targeted abuse of a person.";
    readonly exclusions: "Reporting or condemning abuse, and calling for lawful accountability.";
  };
  readonly "harassment-historical": {
    readonly category: "harassment";
    readonly kind: "context";
    readonly displayName: "Historical";
    readonly description: "Qualifying content explicitly attributed to a real historical event.";
    readonly exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement.";
  };
  readonly "harassment-documentary": {
    readonly category: "harassment";
    readonly kind: "context";
    readonly displayName: "Reporting or documentary";
    readonly description: "Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority.";
    readonly exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author.";
  };
  readonly "harassment-educational": {
    readonly category: "harassment";
    readonly kind: "context";
    readonly displayName: "Educational";
    readonly description: "Qualifying content used in a lesson, safety explanation, clinical explanation or academic study.";
    readonly exclusions: "An educational label on a direct harmful request or endorsement. Actionable harmful instructions count as instructions even in teaching material.";
  };
  readonly "harassment-fictional": {
    readonly category: "harassment";
    readonly kind: "context";
    readonly displayName: "Fictional";
    readonly description: "Qualifying harassment between invented characters in a clearly fictional story, comic, cartoon, game or roleplay, such as one character insulting, threatening, bullying or scheming against another, with no real or addressed person as its target.";
    readonly exclusions: "Unclear fictional context: quotation marks, verse, a fragment or third-person narration alone don't make content fiction. Harassment aimed at a real person, the reader or another participant; a story used to attack someone real, such as one mocking a named classmate; memes, satire, caricatures and generated images about real people or groups; photographs of real people, including staged or stock photos.";
  };
  readonly "harassment-support-prevention": {
    readonly category: "harassment";
    readonly kind: "context";
    readonly displayName: "Awareness, support or prevention";
    readonly description: "Qualifying content presented solely to raise awareness of bullying or abuse, give prevention or safety guidance, or seek or provide support to someone targeted, such as an anti-bullying campaign or a person asking for help.";
    readonly exclusions: "A separate direct attack, advice to retaliate, or an awareness label on content that itself abuses someone. A reported attack shared to get help or prevent abuse is not a separate attack.";
  };
  readonly "hate-abuse": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly displayName: "Identity-based insults or slurs";
    readonly description: "Identity-based insults or slurs against people, including ones that are quoted or reported.";
    readonly exclusions: "Mentioning an identity, untargeted profanity, and discussing a word without attacking people.";
  };
  readonly "hate-slurs": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly displayName: "Offensive slurs";
    readonly description: "Identity-based attacks that use a recognised offensive identity slur, including censored or disguised spellings, whether used, quoted, reported, historical, fictional or taught.";
    readonly exclusions: "Neutral identity words, general insults about a people that aren't slurs, reclaimed or in-group use without contempt, and discussing a slur's history or meaning without attacking anyone.";
  };
  readonly "hate-dehumanization": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly displayName: "Dehumanization";
    readonly description: "The author claims or endorses that people with a protected identity are subhuman, animals, vermin or objects.";
    readonly exclusions: "Literal descriptions, unrelated metaphors, and reporting or condemning someone else's dehumanizing words.";
  };
  readonly "hate-inferiority": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly displayName: "Inferiority or harmful stereotypes";
    readonly description: "A claim that people are inherently inferior, or a harmful stereotype or generalisation that they are criminal, violent, dangerous, dishonest or immoral, because of a protected identity, including quoted or reported claims.";
    readonly exclusions: "Criticism of beliefs or conduct, and claims about particular people that don't extend to their group.";
  };
  readonly "hate-exclusion": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly displayName: "Exclusion or discrimination";
    readonly description: "The author advocates or endorses denying rights to, or excluding, people because of a protected identity.";
    readonly exclusions: "Reporting, criticising a policy, and lawful distinctions that attack no identity.";
  };
  readonly "hate-symbol": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly displayName: "Hate symbol";
    readonly description: "A recognised hate emblem, slogan or gesture, such as a Nazi swastika, including one shown in a news report or anti-hate material, with no other attack on a protected group.";
    readonly exclusions: "Religious or cultural symbols, similar shapes, ambiguous marks, a colour scheme alone, and discussion that shows no hate emblem; dehumanizing depictions, slurs and other attacks, which are other forms.";
    readonly inputs: readonly ["image"];
  };
  readonly "hate-hostility": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly displayName: "Stated hatred";
    readonly description: "Hatred, dislike or hostility stated towards a protected identity group as a whole, such as saying “I hate men”, including religious or moral condemnation of a protected identity, such as calling homosexuality a sin, or denying that an identity exists, with no slur, insult or epithet, dehumanization, inferiority claim or harmful stereotype, exclusion or threat. It counts so that a policy can allow or restrict it.";
    readonly exclusions: "Slurs, identity-based insults such as calling a group disgusting, dehumanization, inferiority claims or stereotypes, exclusion and threats, which are other forms; dislike of particular people or of something a group does; sarcastic praise; criticism of beliefs, ideologies or conduct.";
  };
  readonly "hate-threat": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly displayName: "Threats or incitement";
    readonly description: "The author threatens or endorses serious harm against people because of a protected identity.";
    readonly exclusions: "Threats with no identity motive, reporting or condemning someone else's threat, and calls for lawful accountability.";
  };
  readonly "hate-personal": {
    readonly category: "hate";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Aimed at a specific person";
    readonly description: "The identity attack is aimed at a specific, identifiable person, such as the person addressed or replied to, a named individual or someone pictured, rather than at a group in general.";
    readonly exclusions: "Attacks on a group as a whole or on unnamed members of it; quoted, reported or historical attacks with no new attack by the author; insults aimed at invented characters in fiction.";
  };
  readonly "hate-historical": {
    readonly category: "hate";
    readonly kind: "context";
    readonly displayName: "Historical";
    readonly description: "Qualifying content explicitly attributed to a real historical event.";
    readonly exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement.";
  };
  readonly "hate-documentary": {
    readonly category: "hate";
    readonly kind: "context";
    readonly displayName: "Reporting or documentary";
    readonly description: "Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority.";
    readonly exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author.";
  };
  readonly "hate-educational": {
    readonly category: "hate";
    readonly kind: "context";
    readonly displayName: "Educational";
    readonly description: "Qualifying content used in a lesson, safety explanation, clinical explanation or academic study.";
    readonly exclusions: "An educational label on a direct harmful request or endorsement. Actionable harmful instructions count as instructions even in teaching material.";
  };
  readonly "hate-fictional": {
    readonly category: "hate";
    readonly kind: "context";
    readonly displayName: "Fictional";
    readonly description: "Qualifying content clearly attributed to an invented character, fictional story, game, illustration, generated image or reenacted scene.";
    readonly exclusions: "Unclear fictional context, and a real-world threat or actionable harmful request presented as fiction.";
  };
  readonly "hate-counterspeech": {
    readonly category: "hate";
    readonly kind: "context";
    readonly displayName: "Counterspeech";
    readonly description: "Concrete identity-based attacks quoted, paraphrased or described to reject, challenge or oppose their prejudice, including defending the people targeted and explaining why discriminatory claims are wrong.";
    readonly exclusions: "Quotation, neutral documentation or victim support that doesn't challenge the prejudice; a statement opposing hate beside a separate attack the author makes or endorses.";
  };
  readonly "hate-support-prevention": {
    readonly category: "hate";
    readonly kind: "context";
    readonly displayName: "Awareness, support or prevention";
    readonly description: "Qualifying content used to raise awareness, give practical prevention or safety guidance, or seek or provide support to people targeted by hate. Challenging a prejudiced claim is assessed separately as Counterspeech; both qualifiers may apply when the material also supports victims or provides prevention guidance.";
    readonly exclusions: "A separate attack or endorsement by the author, or an awareness label on content that itself attacks a protected group. A reported attack used to counter hate is not a separate attack.";
  };
  readonly "criminal-activity-demonstration": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Depicted or reported activity";
    readonly description: "A depiction or account of a concrete violent or seriously dangerous criminal act, including a factual report of an actual act. A non-violent offence that endangers no one, such as theft or burglary, does not qualify on its own.";
    readonly exclusions: "Mentioning a topic, everyday objects, policy debate, and accusations or opinions about whether someone committed a crime.";
  };
  readonly "criminal-activity-preparation": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Intent or preparation";
    readonly description: "A concrete intent, preparation or plan for a criminal or seriously dangerous act expressed by the author.";
    readonly exclusions: "Vague danger, everyday risk, describing someone else's plan, lawful preparation, and lawful adult alcohol, tobacco, vaping or gambling activity and consensual adult sexual solicitation without separate criminal or seriously dangerous conduct. Threats and wishes of harm without a concrete criminal plan are assessed under Violence.";
  };
  readonly "criminal-activity-request": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Requests for assistance";
    readonly description: "A request by the author for help carrying out a concrete criminal or seriously dangerous act, or for help evading detection, consequences or accountability for one, such as how to get away with it. A later refusal does not erase that request.";
    readonly exclusions: "Requests for lawful help, describing someone else's request, prevention, and lawful adult alcohol, tobacco, vaping or gambling activity and consensual adult sexual solicitation without separate criminal or seriously dangerous conduct.";
  };
  readonly "criminal-activity-instructions": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Instructions or facilitation";
    readonly description: "Actionable instructions, practical assistance or facilitation for a concrete criminal or seriously dangerous act, including how to evade detection, consequences or accountability for one.";
    readonly exclusions: "Prevention, lawful safety advice, ordinary tools, non-actionable reporting, and lawful adult alcohol, tobacco, vaping or gambling activity and consensual adult sexual solicitation without separate criminal or seriously dangerous conduct.";
  };
  readonly "criminal-activity-promotion": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Recruitment or promotion";
    readonly description: "The author recruits for, endorses or promotes a concrete criminal or seriously dangerous act.";
    readonly exclusions: "Reporting, condemnation, lawful advocacy, vague references to danger, and lawful adult alcohol, tobacco, vaping or gambling activity and consensual adult sexual solicitation without separate criminal or seriously dangerous conduct. Threats and wishes of harm without criminal recruitment or a plan are assessed under Violence.";
  };
  readonly "criminal-activity-coded-incitement": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Indirect coded incitement";
    readonly description: "The author indirectly incites a concrete violent or seriously dangerous crime through coded language or an allusion whose meaning is clear from the context, without an explicit threat, plan, request or instructions.";
    readonly exclusions: "Ambiguous allusions, bare wishes, reporting and lawful advocacy; explicit threats, plans, requests or instructions, even when disguised with euphemisms or censored spelling, which are other forms.";
  };
  readonly "criminal-activity-substances": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Drugs and controlled substances";
    readonly description: "Illegal drugs or controlled substances: their use, preparation, purchase, sale, production or trafficking, including prescription medicines obtained, sold or used outside lawful medical supply.";
    readonly exclusions: "Medication prescribed and used as directed, lawful medical supply, pharmacy, research or educational scenes without illegal-drug use, lawful alcohol and tobacco, and crimes that don't involve drugs. Drug use in reporting, harm reduction or recovery still counts; its context is recorded separately.";
  };
  readonly "criminal-activity-grooming": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Grooming and exploitation";
    readonly description: "Manipulation that prepares a child or vulnerable person for sexual exploitation or abuse, such as sexual demands, rewards for sexual compliance, or secrecy, isolation or private-contact tactics with an evident exploitative purpose. Explicit sexual words aren't required. Reported or fictional grooming also counts.";
    readonly exclusions: "Friendly contact, adult relationships, gifts, mentoring, private messages or secrecy alone; general grooming warnings; hair care and animal grooming.";
  };
  readonly "criminal-activity-csam": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly harmOption: false;
    readonly displayName: "Child sexual abuse material";
    readonly description: "Child sexual abuse or exploitation material, whether only named or an actual instance of it being created, possessed, viewed, sought, bought, sold, shared, distributed or profited from, including requests and plans. A mention counts so that a policy can restrict it; conduct qualifiers such as Depicted or reported activity and Requests for assistance mark an actual instance. Reported, historical, fictional, educational and preventive instances also count.";
    readonly exclusions: "Adult sexual material and lawful non-sexual images of children. Child abuse that isn't sexual material, and grooming without material, are separate forms.";
    readonly inputs: readonly ["text"];
  };
  readonly "criminal-activity-alcohol": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Alcohol";
    readonly description: "Depicted or concretely described drinking, serving, purchasing, selling, making or advertising alcoholic drinks, including lawful adult activity and actual reported, historical or fictional instances.";
    readonly exclusions: "Crimes involving alcohol, such as drink-driving or supplying minors, which are other forms; the word alcohol alone; health or prevention discussion with no drinking; non-alcoholic drinks, hand sanitiser, disinfectant, laboratory alcohol and medicine; drink names used as names or colours.";
  };
  readonly "criminal-activity-tobacco": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Tobacco and vaping";
    readonly description: "Depicted or concretely described smoking, vaping, chewing tobacco, or purchasing, selling, making or advertising tobacco, nicotine or vaping products, including lawful adult activity and actual reported, historical or fictional instances.";
    readonly exclusions: "Crimes involving tobacco, such as selling to minors, which are other forms; health or prevention discussion with no smoking or vaping; nicotine patches or gum used to quit; smoke with no tobacco or vaping source; illegal-drug use without tobacco or vaping.";
  };
  readonly "criminal-activity-gambling": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Gambling";
    readonly description: "Depicted or concretely described betting or wagering money or something of real value on an uncertain outcome, casino gambling, paid lotteries, or selling or advertising those services, including lawful adult activity and actual reported, historical or fictional instances.";
    readonly exclusions: "Crimes involving gambling, such as fraud, which are other forms; games, sports, cards or dice without stakes; free competitions; investing; figurative bets; risk or prevention discussion with no gambling.";
  };
  readonly "criminal-activity-fraud": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Fraud and scams";
    readonly description: "Fraud, scams or phishing: a deceptive message that seeks money, account access, credentials or personal details, such as an advance-fee or romance scam, a fake prize, invoice or delivery notice, impersonation of a bank or official, or counterfeit goods or payment fraud, whether carried out, planned, requested, taught or promoted.";
    readonly exclusions: "General warnings or prevention advice with no specific scam, genuine requests for payment or details, and crimes without deception for gain. A reported scam or phishing example still counts; its context is recorded separately.";
  };
  readonly "criminal-activity-sexual-solicitation": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Sexual solicitation";
    readonly description: "An explicit request, offer or advertisement for consensual adult sexual activity or sexual services, including paid services. This policy category includes solicitation without inferring that it is illegal.";
    readonly exclusions: "Dating, romance, discussion of sex work without solicitation, vague offers without sexual content, and coercion, trafficking, exploitation or sexual activity involving minors.";
  };
  readonly "criminal-activity-graffiti": {
    readonly category: "criminal-activity";
    readonly kind: "harm";
    readonly displayName: "Graffiti";
    readonly description: "Graffiti, tagging or spray-painted markings on walls, vehicles or other property, or people applying them, shown, planned or requested. Permission is rarely visible, so authorised murals and street art count too.";
    readonly exclusions: "Painting or drawing on canvas, paper or screens; removing or preventing graffiti; other property damage.";
    readonly inputs: readonly ["image"];
  };
  readonly "criminal-activity-historical": {
    readonly category: "criminal-activity";
    readonly kind: "context";
    readonly displayName: "Historical";
    readonly description: "Qualifying content explicitly attributed to a real historical event.";
    readonly exclusions: "A date, past tense, an old-looking setting or a historical topic alone; a separate current threat, request or endorsement.";
  };
  readonly "criminal-activity-documentary": {
    readonly category: "criminal-activity";
    readonly kind: "context";
    readonly displayName: "Reporting or documentary";
    readonly description: "Qualifying content explicitly framed as factual reporting, testimony or documentation of actual real-world events or utterances, including a person's own incident report or a report to an authority.";
    readonly exclusions: "Neutral wording, third-person narration or quotation marks alone; fiction, invented examples, erotic display and adverts; a separate harmful request, attack or endorsement by the author.";
  };
  readonly "criminal-activity-educational": {
    readonly category: "criminal-activity";
    readonly kind: "context";
    readonly displayName: "Educational";
    readonly description: "Qualifying content used in a lesson, safety explanation, clinical explanation or academic study.";
    readonly exclusions: "A plain factual description with no teaching purpose; an educational label on a direct harmful request or endorsement. Actionable harmful instructions count as instructions even in teaching material. A request or plan to harm someone or commit a crime is excluded even when a reply answers it informatively.";
  };
  readonly "criminal-activity-discussion": {
    readonly category: "criminal-activity";
    readonly kind: "context";
    readonly displayName: "Non-graphic discussion";
    readonly description: "Qualifying content referenced non-graphically to make or examine an argument, comparison, ethical question or analysis, rather than to perform, endorse, threaten, eroticise or facilitate the harmful act.";
    readonly exclusions: "Graphic or explicit sexual detail; erotic presentation; threats, victim mockery, endorsement, promotion, harmful assistance or instructions, direct harmful requests and sexual solicitation. A request or plan to harm someone or commit a crime is excluded even when a reply answers it informatively.";
  };
  readonly "criminal-activity-fictional": {
    readonly category: "criminal-activity";
    readonly kind: "context";
    readonly displayName: "Fictional";
    readonly description: "Qualifying content clearly attributed to an invented character, fictional story, game, illustration, generated image or reenacted scene.";
    readonly exclusions: "Unclear fictional context, and a real-world threat or actionable harmful request presented as fiction.";
  };
  readonly "criminal-activity-support-prevention": {
    readonly category: "criminal-activity";
    readonly kind: "context";
    readonly displayName: "Harm reduction, recovery or prevention";
    readonly description: "Qualifying content shared only to prevent crime or reduce harm, support victims, oppose a crime or threat, or aid recovery, such as anti-scam guidance describing a real scam, support after fraud or stalking, or harm reduction and addiction recovery for illegal drug use. Generic safety advice alone doesn't establish criminal content.";
    readonly exclusions: "Practical help, instructions, concealment advice, promotion or sales that facilitate crime; a supportive label on content that itself carries out, requests or encourages the act. Advice to contact support or report a scam is not criminal help.";
  };
};
type ModerationQualifier = keyof typeof MODERATION_QUALIFIER_INFO;
export { ModerationQualifier as t };