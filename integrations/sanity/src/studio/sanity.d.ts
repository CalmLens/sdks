// The parts of the `sanity` package the Studio plugin uses, so the package builds without
// installing Sanity Studio. Studios provide the real module.
declare module "sanity" {
  export interface DocumentBadgeDescription {
    label?: string;
    title?: string;
    color?: "primary" | "success" | "warning" | "danger";
  }
  export interface DocumentBadgeProps {
    id: string;
    type: string;
    draft: { _rev?: string } | null;
    published: { _rev?: string } | null;
  }
  export type DocumentBadgeComponent = (
    props: DocumentBadgeProps,
  ) => DocumentBadgeDescription | null;
  export interface SanityClient {
    getDocument<T>(id: string): Promise<T | undefined>;
  }
  export function useClient(options: { apiVersion: string }): SanityClient;
  export interface PluginOptions {
    name: string;
    document?: {
      badges?: (previous: DocumentBadgeComponent[]) => DocumentBadgeComponent[];
    };
  }
  export function definePlugin<T = void>(
    options: PluginOptions | ((config: T) => PluginOptions),
  ): (config: T) => PluginOptions;
}
