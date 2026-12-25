/** The text the report dialog shows. */
export interface ReportMessages {
  title: string;
  reasonLabel: string;
  harassment: string;
  hate: string;
  sexual: string;
  violence: string;
  selfHarm: string;
  scam: string;
  fake: string;
  other: string;
  note: string;
  noteOptional: string;
  noteRequired: string;
  reasonRequired: string;
  submit: string;
  cancel: string;
  failed: string;
  thanksTitle: string;
  thanks: string;
  close: string;
  [key: string]: string;
}

export const DEFAULT_REPORT_MESSAGES: ReportMessages = {
  title: "Report this",
  reasonLabel: "What's wrong?",
  harassment: "Harassment or bullying",
  hate: "Hate",
  sexual: "Sexual content",
  violence: "Violence or threats",
  selfHarm: "Self-harm or suicide",
  scam: "Spam or a scam",
  fake: "Fake, or pretending to be someone",
  other: "Something else",
  note: "Tell us more",
  noteOptional: "Tell us more (optional)",
  noteRequired: "Tell us what's wrong.",
  reasonRequired: "Choose what's wrong.",
  submit: "Send report",
  cancel: "Cancel",
  failed: "Your report couldn't be sent. Try again.",
  thanksTitle: "Thanks for telling us",
  thanks: "We'll look into it. The other person won't know you reported them.",
  close: "Close",
};
