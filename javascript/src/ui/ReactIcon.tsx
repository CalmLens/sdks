import { type IconName, iconAttributes, iconPath, type WidgetIcons } from "./Icons";

export const Icon = ({
  name,
  icons,
  size,
  part,
}: {
  name: IconName;
  icons?: WidgetIcons;
  size?: number;
  part?: string;
}) => {
  const {
    "stroke-width": strokeWidth,
    "stroke-linecap": strokeLinecap,
    "stroke-linejoin": strokeLinejoin,
    "aria-hidden": ariaHidden,
    ...rest
  } = iconAttributes(name, icons);
  return (
    <svg
      {...rest}
      width={size ?? rest.width}
      height={size ?? rest.height}
      data-cl-part={part}
      strokeWidth={strokeWidth}
      strokeLinecap={strokeLinecap}
      strokeLinejoin={strokeLinejoin}
      aria-hidden={ariaHidden}
    >
      <path d={iconPath(name, icons)} />
    </svg>
  );
};
