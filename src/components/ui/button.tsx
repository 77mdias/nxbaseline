import type { ComponentProps } from "react";

const VARIANTS = {
  /** Bola: the one main action of the screen. */
  accent: { idle: "", sending: "disabled:bg-[#F2C443] disabled:shadow-none" },
  /** Mar: the other actions. */
  brand: {
    idle: "ds-button-brand active:shadow-[0_1px_0_var(--color-brand-deep)]",
    sending: "disabled:bg-[#0A6677] disabled:shadow-none",
  },
  /** Tinta: the main action on the ball color. */
  ink: {
    idle: "bg-night text-[#EEF4F3] shadow-[0_3px_0_#06181B] hover:bg-night-2 active:shadow-[0_1px_0_#06181B]",
    sending: "disabled:bg-night-2 disabled:shadow-none",
  },
  /** Contorno: takes the text color of where it sits. */
  outline: {
    idle: "min-h-11 bg-transparent px-3.5 text-base text-inherit shadow-[inset_0_0_0_2px_currentColor] hover:bg-current/10",
    sending: "disabled:bg-current/10",
  },
};

type Variant = keyof typeof VARIANTS;

const BASE = "ds-button justify-center whitespace-nowrap disabled:transform-none disabled:cursor-default";
const OFF = "disabled:bg-border disabled:text-text-soft disabled:shadow-none";

type ButtonProps = ComponentProps<"button"> & {
  variant?: Variant;
  /** Pass `false` while idle: the button then already has the width of the longer text. */
  sending?: boolean;
  sendingLabel?: string;
};

/**
 * While sending it is natively disabled, so neither a second click nor Enter in a field submits again.
 * The browser then drops the focus: when the answer arrives, the form has to place it.
 */
export function Button({
  variant = "accent",
  sending,
  sendingLabel = "Enviando",
  type = "button",
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  const { idle, sending: busy } = VARIANTS[variant];
  const looks = `${BASE} ${idle} ${sending ? busy : OFF} ${className}`;
  if (sending === undefined) {
    return (
      <button {...rest} className={looks} disabled={disabled} type={type}>
        {children}
      </button>
    );
  }
  return (
    <>
      <button {...rest} className={looks} disabled={disabled || sending} type={type}>
        <span className="grid justify-items-center *:col-start-1 *:row-start-1">
          <span aria-hidden={sending} className={`flex items-center gap-2.5 ${sending ? "invisible" : ""}`}>
            {children}
          </span>
          <span aria-hidden={!sending} className={sending ? undefined : "invisible"}>
            {sendingLabel}
          </span>
        </span>
      </button>
      <output className="sr-only">{sending ? sendingLabel : ""}</output>
    </>
  );
}

/** A link that looks like a button. */
export function ButtonLink({ variant = "accent", className = "", children, ...rest }: ComponentProps<"a"> & { variant?: Variant }) {
  return (
    <a {...rest} className={`${BASE} ${VARIANTS[variant].idle} ${className}`}>
      {children}
    </a>
  );
}
