/**
 * Where the integration records that it holds a document: a document of type `calmlens.hold` with
 * this ID. The dot keeps it private: Sanity never serves documents with a dot in their ID without
 * a token. The Studio plugin reads it to show the document as held.
 */
export const holdDocumentId = (documentId: string) => `calmlens.hold.${documentId}`;

export const HOLD_TYPE = "calmlens.hold";

export type HoldDocument = {
  _id: string;
  _type: typeof HOLD_TYPE;
  documentId: string;
  heldAt: string;
};
