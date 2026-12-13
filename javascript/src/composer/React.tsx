"use client";
// `CalmLensComposer` for React. Renders a structural SSR preview and mounts `createComposer` from
// `calmlens/ui` after hydration.

import { type CSSProperties, type HTMLAttributes, useEffect, useRef, useState } from "react";
import {
  COMPOSER_OPTION_NAMES,
  type ComposerOptions,
  type ComposerWidget,
  createComposer,
} from "../ui/composer/Widget";
import { composerSheets, WidgetStyles } from "../ui/ReactStyles";
import { renderComposerPreview } from "../ui/ServerPreview";

export type CalmLensComposerProps = ComposerOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | keyof ComposerOptions> & {
    /** Leaves out the stylesheet, so you can style `.calmlens-composer` yourself. */
    unstyled?: boolean;
    className?: string;
    style?: CSSProperties;
  };

const OPTION_NAMES: ReadonlySet<string> = new Set(COMPOSER_OPTION_NAMES);

/**
 * A text and media composer widget. Supports custom submit handlers, direct asset uploads via
 * `uploaderId` and `token`, and bundle uploads via `startAttachments`.
 */
export function CalmLensComposer(props: CalmLensComposerProps) {
  const options: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    (OPTION_NAMES.has(name) ? options : rest)[name] = value;
  }
  const { unstyled, className, ...attributes } = rest as Omit<
    CalmLensComposerProps,
    keyof ComposerOptions
  >;
  const root = useRef<HTMLDivElement>(null);
  const composer = useRef<ComposerWidget>(undefined);
  const skipFirstUpdate = useRef(true);
  const latest = useRef(options as unknown as ComposerOptions);
  // Freeze the initial HTML. The mounted widget owns subsequent updates.
  const [preview] = useState(() => renderComposerPreview(latest.current));
  latest.current = options as unknown as ComposerOptions;

  useEffect(() => {
    skipFirstUpdate.current = true;
    const mounted = createComposer(root.current!, latest.current);
    composer.current = mounted;
    return () => {
      mounted.destroy();
      composer.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (skipFirstUpdate.current) {
      skipFirstUpdate.current = false;
      return;
    }
    composer.current?.update(latest.current);
  });

  return (
    <>
      <WidgetStyles sheets={composerSheets} unstyled={unstyled} />
      <div
        {...attributes}
        ref={root}
        dangerouslySetInnerHTML={{ __html: preview }}
        className={className ? `calmlens-composer-host ${className}` : "calmlens-composer-host"}
      />
    </>
  );
}
