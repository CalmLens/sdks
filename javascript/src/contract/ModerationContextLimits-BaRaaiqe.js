// packages/shared/src/ModerationContextLimits.ts
/** The most characters of one earlier post's text CalmLens reads. */
const MODERATION_CONTEXT_MAX_ITEM_CHARACTERS = 2e3;
/**
* The most characters of earlier posts CalmLens uses. The newest post always fits, since a post's
* text is read to at most `MODERATION_CONTEXT_MAX_ITEM_CHARACTERS`.
*/
const MODERATION_CONTEXT_USED_CHARACTERS = 8e3;
/** Unicode code points, as every SDK counts characters. */
const countModerationContextCharacters = (text) => {
	let count = 0;
	for (const _ of text) count++;
	return count;
};
/**
* The earlier posts CalmLens uses: the most recent ones, newest first, while at most
* `MODERATION_CONTEXT_USED_ITEMS` and `MODERATION_CONTEXT_USED_CHARACTERS` allow, returned oldest
* first. `textOf` gives the text each post contributes, read from its asset. The newest post is
* always kept.
*/
const selectModerationContextItems = (items, textOf) => {
	const selected = [];
	let characters = 0;
	for (let index = items.length - 1; index >= 0; index--) {
		if (selected.length === 10) break;
		const item = items[index];
		const length = countModerationContextCharacters(textOf(item));
		if (selected.length && characters + length > 8e3) break;
		selected.unshift(item);
		characters += length;
	}
	return selected;
};
export { MODERATION_CONTEXT_USED_CHARACTERS as n, selectModerationContextItems as r, MODERATION_CONTEXT_MAX_ITEM_CHARACTERS as t };
