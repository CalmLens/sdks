import "./esm-EXxDXn3p.js";
import { t as EXAMPLE_IDS } from "./Ids-BYMLe2_A.js";
import { n as DEFAULT_SITE_THEME_PALETTE } from "./SiteTheme-Nrg5W0XV.js";
EXAMPLE_IDS.upl, EXAMPLE_IDS.proj, EXAMPLE_IDS.user;
/** Restores `null` values on nested nullable fields after RFC 7396 `applyMergePatch`. */
const normalizePatchedProjectSettings = (value) => {
	if (!value || typeof value !== "object" || Array.isArray(value)) return value;
	const copy = { ...value };
	if (copy.discussions && typeof copy.discussions === "object" && !Array.isArray(copy.discussions)) {
		const disc = copy.discussions;
		copy.discussions = {
			...disc,
			closeAfterDays: disc.closeAfterDays === void 0 ? null : disc.closeAfterDays
		};
	}
	if (copy.theme && typeof copy.theme === "object" && !Array.isArray(copy.theme)) {
		const theme = copy.theme;
		copy.theme = {
			...theme,
			radius: theme.radius === void 0 ? null : theme.radius,
			fontFamily: theme.fontFamily === void 0 ? null : theme.fontFamily,
			...theme.light && typeof theme.light === "object" && !Array.isArray(theme.light) ? { light: {
				...DEFAULT_SITE_THEME_PALETTE,
				...theme.light
			} } : {},
			...theme.dark && typeof theme.dark === "object" && !Array.isArray(theme.dark) ? { dark: {
				...DEFAULT_SITE_THEME_PALETTE,
				...theme.dark
			} } : {}
		};
	}
	return copy;
};
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;
/** Validates asset metadata values against any matching declared metadata field definitions. */
const validateAssetMetadataAgainstFields = (metadata, fields) => {
	if (!metadata || !fields?.length) return [];
	const fieldsById = new Map(fields.map((field) => [field.id, field]));
	const issues = [];
	for (const [key, value] of Object.entries(metadata)) {
		if (value === void 0 || value === null) continue;
		const field = fieldsById.get(key);
		if (!field) continue;
		const path = `metadata.${key}`;
		switch (field.type) {
			case "string":
				if (typeof value !== "string") issues.push({
					path,
					message: `Expected a string for ${key}`,
					code: "validation/invalid-type"
				});
				break;
			case "number":
				if (typeof value !== "number" || !Number.isFinite(value)) issues.push({
					path,
					message: `Expected a finite number for ${key}`,
					code: "validation/invalid-type"
				});
				break;
			case "boolean":
				if (typeof value !== "boolean") issues.push({
					path,
					message: `Expected a boolean for ${key}`,
					code: "validation/invalid-type"
				});
				break;
			case "date":
				if (typeof value !== "string") issues.push({
					path,
					message: `Expected an ISO-8601 date string for ${key}`,
					code: "validation/invalid-type"
				});
				else if (!ISO_DATE_PATTERN.test(value) || Number.isNaN(Date.parse(value))) issues.push({
					path,
					message: `Expected a valid ISO-8601 date for ${key}`,
					code: "validation/invalid-value"
				});
				break;
			case "select":
				if (typeof value !== "string") issues.push({
					path,
					message: `Expected a string for ${key}`,
					code: "validation/invalid-type"
				});
				else if (!field.allowedValues?.includes(value)) issues.push({
					path,
					message: `Expected one of the allowed values for ${key}: ${(field.allowedValues ?? []).join(", ")}`,
					code: "validation/invalid-value"
				});
				break;
			case "url": if (typeof value !== "string") issues.push({
				path,
				message: `Expected a URL string for ${key}`,
				code: "validation/invalid-type"
			});
			else {
				let parsed;
				try {
					parsed = new URL(value);
				} catch {
					parsed = void 0;
				}
				if (!parsed || parsed.protocol !== "http:" && parsed.protocol !== "https:") issues.push({
					path,
					message: `Expected an HTTP or HTTPS URL for ${key}`,
					code: "validation/invalid-value"
				});
			}
		}
	}
	return issues;
};
export { normalizePatchedProjectSettings, validateAssetMetadataAgainstFields };
