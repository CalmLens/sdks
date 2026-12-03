import "zod";
/**
 * JSON Merge Patch (RFC 7396): a partial document whose objects merge into the target's, member by
 * member, where `null` removes a member and anything else (a string, number, array…) replaces it.
 */
type MergePatch<T> = T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: MergePatch<T[K]> | null; } : T;
export type { MergePatch };