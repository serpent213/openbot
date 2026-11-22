/* Button classes, shared by `Button` (ui.tsx) and links that should read as a button. */
const variants = {
  primary: "border-accent bg-accent text-on-accent hover:border-accent-strong hover:bg-accent-strong",
  secondary: "border-line bg-transparent text-fg hover:border-line-strong hover:bg-sunken",
  danger: "border-danger/40 bg-transparent text-danger hover:border-danger hover:bg-danger/10",
  ghost: "border-transparent bg-transparent text-muted hover:bg-sunken hover:text-fg",
};
const sizes = { md: "h-9 px-3 text-[13px]", sm: "h-7 px-2 text-xs" };
export type ButtonVariant = keyof typeof variants;
export type ButtonSize = keyof typeof sizes;
/** The button look, for a router `Link` that navigates but should read as a button ("New bot"). */
export const buttonClass = (variant: ButtonVariant = "primary", size: ButtonSize = "md") =>
  `inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-ui border font-medium leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]}`;
