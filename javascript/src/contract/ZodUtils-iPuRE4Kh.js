import { n as metaStore } from "./esm-EXxDXn3p.js";
import { t as docPropertyInfo } from "./DocMetaTypes-Cu9F_Rmr.js";
import { c as updatedAt } from "./Ids-RyCMfowI.js";
import * as zod from "zod";
// packages/shared/src/ZodUtils.ts
const createdAtField = () => zod.number().int().meta({ examples: [17672256e5] });
const updatedAtField = () => zod.number().int().optional().meta({
	...metaStore([updatedAt()]),
	examples: [17672259e5]
});
const SIZE_LIMITS = {
	small: 64,
	medium: 200,
	large: 1500,
	xlarge: 1e4,
	token: 1e4
};
const saneStringField = (options) => {
	const string = zod.string();
	return (options?.nonBlank ? string.regex(/\S/, "Must contain text other than whitespace") : string).transform((value) => value.trim()).refine((value) => {
		if (options?.minWidth && value.length < options.minWidth) return false;
		return true;
	}, "Not long enough").refine((value) => {
		const sizeLimit = options?.maxLength ?? SIZE_LIMITS[options?.type ?? "medium"];
		return typeof value === "string" && value.length < sizeLimit;
	}, "Too long");
};
const rsqlField = () => {
	return saneStringField({ type: "large" }).meta(metaStore([docPropertyInfo({
		description: "RSQL filter string for filtering results. Only the fields listed in [Asset filters](/docs/guides/pagination-and-filtering#asset-filters) can be filtered; see that section for detailed syntax.\n\n**Examples:**\n- `classification.moderation.decision==blocked;parentId==null` (AND conditions)\n- `classification.moderation.decision==allowed,classification.moderation.decision==null` (OR conditions)\n- `content.sizeInBytes>100000;content.sizeInBytes<500000` (range filtering)\n- `tags=in=(catalogue,homepage)` (array membership)\n- `externalId==order:*` (`*` matches any run of characters)\n\n**Supported operators:** `==`, `!=`, `>`, `>=`, `<`, `<=`, `=in=`, `=out=`\n\n**Logical operators:** `;` (AND), `,` (OR)",
		placeholder: "classification.moderation.decision==allowed;parentId==null"
	})]));
};
export { updatedAtField as i, rsqlField as n, saneStringField as r, createdAtField as t };
