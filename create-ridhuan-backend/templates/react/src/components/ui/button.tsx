import type { ComponentPropsWithRef } from "react";

const styles = {
  primary: "button",
  quiet: "button button-quiet",
  danger: "button button-danger",
  icon: "button button-icon",
} as const;

interface ButtonProps extends ComponentPropsWithRef<"button"> {
  variant?: keyof typeof styles;
}

export function Button({
  variant = "primary",
  type = "button",
  ...rest
}: ButtonProps) {
  return <button {...rest} type={type} className={styles[variant]} />;
}
