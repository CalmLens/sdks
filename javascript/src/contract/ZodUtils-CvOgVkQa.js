import { n as metaStore, t as createMetaType } from "./esm-EXxDXn3p.js";
import { n as updatedAt } from "./index.browser-CuPFTM1E.js";
import * as zod from "zod";
// packages/shared/src/DocMetaTypes.ts
const docPropertyInfo = createMetaType({ id: "docPropertyInfo" });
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
export { docPropertyInfo as i, saneStringField as n, updatedAtField as r, createdAtField as t };
