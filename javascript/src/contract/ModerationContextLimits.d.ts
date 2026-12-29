/** The most characters of one earlier post's text CalmLens reads. */
export declare const MODERATION_CONTEXT_MAX_ITEM_CHARACTERS = 2000;
/** The longest description of what content is and where it appears. */
export declare const MODERATION_CONTEXT_DESCRIPTION_MAX_LENGTH = 1000;
/** An earlier post in the conversation: an asset of the project, read from it when it's used. */
interface ModerationContextItem {
  assetId: string;
}
/**
 * The earlier posts CalmLens uses: the most recent ones, newest first, while at most
 * `MODERATION_CONTEXT_USED_ITEMS` and `MODERATION_CONTEXT_USED_CHARACTERS` allow, returned oldest
 * first. `textOf` gives the text each post contributes, read from its asset. The newest post is
 * always kept.
 */
export declare const selectModerationContextItems: <Item>(items: readonly Item[], textOf: (item: Item) => string) => Item[];
export type { ModerationContextItem };