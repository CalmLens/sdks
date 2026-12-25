import { d as DiscussionSettings } from "./Discussions-BJ7xv1I2.js";
export declare const PROJECT_ORIGINS_MAX = 20;
type DiscussionSettingsPatch = Partial<Omit<DiscussionSettings, "signIn">> & {
  signIn?: Partial<DiscussionSettings["signIn"]>;
};
export declare const resolveDiscussionSettings: (settings: DiscussionSettingsPatch | undefined, base?: DiscussionSettings) => DiscussionSettings;
export {};