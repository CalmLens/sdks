/** The photo editor's own text. `{number}` and `{total}` are filled in when shown. */
export interface PhotoEditorMessages {
  label: string;
  main: string;
  add: string;
  addMain: string;
  photo: string;
  remove: string;
  earlier: string;
  later: string;
  /** Read out once a photo has moved. */
  moved: string;
  checking: string;
  /** Doesn't say why, so nobody learns how to get around the rules. */
  refused: string;
  retry: string;
  removeFailed: string;
  moveFailed: string;
  saveFailed: string;
  [key: string]: string;
}

export const DEFAULT_PHOTO_EDITOR_MESSAGES: PhotoEditorMessages = {
  label: "Your photos",
  main: "Main photo",
  add: "Add photo",
  addMain: "Add main photo",
  photo: "Photo {number}",
  remove: "Remove photo {number}",
  earlier: "Move photo {number} earlier",
  later: "Move photo {number} later",
  moved: "Now photo {number} of {total}",
  checking: "Being checked",
  refused: "This photo can't be used. Choose another one.",
  retry: "Try again",
  removeFailed: "We couldn't remove that photo. Try again.",
  moveFailed: "We couldn't move that photo. Try again.",
  saveFailed: "We couldn't save that photo. Try again.",
};
