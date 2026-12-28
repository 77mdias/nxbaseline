import { type ComponentProps, type ReactNode, useId } from "react";
import { Icon } from "./icon";

type FieldProps = { label: string; name: string; help?: string; error?: string };
export type ControlProps<Tag extends "input" | "select"> = FieldProps &
  Omit<ComponentProps<Tag>, keyof FieldProps | "id" | "className" | "aria-describedby" | "aria-invalid">;

export const LABEL = "mb-1.5 block text-base font-bold leading-[1.4]";
export const CONTROL =
  "h-12.5 w-full rounded-btn border-[1.5px] border-text bg-surface px-3.5 text-body text-text aria-invalid:border-3 aria-invalid:border-late aria-invalid:px-[12.5px]";

export function useMessages({ help, error }: Pick<FieldProps, "help" | "error">) {
  const id = useId();
  const errorId = `${id}-error`;
  const helpId = `${id}-help`;
  return {
    id,
    aria: {
      "aria-describedby": [error && errorId, help && helpId].filter(Boolean).join(" ") || undefined,
      "aria-invalid": error ? true : undefined,
    },
    messages: (
      <>
        {error && (
          <p className="mt-1.5 flex gap-2 text-base font-bold leading-[1.4] text-[color:var(--error-text,var(--color-late))]" id={errorId}>
            <Icon className="mt-px size-5" name="alert" />
            {error}
          </p>
        )}
        {help && (
          <p className="mt-1.5 text-base leading-[1.4] wrap-anywhere" id={helpId}>
            {help}
          </p>
        )}
      </>
    ),
  };
}

export function TextField({ label, help, error, ...input }: ControlProps<"input">) {
  const { id, aria, messages } = useMessages({ help, error });
  return (
    <div className="min-w-0">
      <label className={LABEL} htmlFor={id}>
        {label}
      </label>
      <input {...input} {...aria} className={CONTROL} id={id} />
      {messages}
    </div>
  );
}

/** The options are the children, as in a native `select`. */
export function SelectField({ label, help, error, ...select }: ControlProps<"select">) {
  const { id, aria, messages } = useMessages({ help, error });
  return (
    <div className="min-w-0">
      <label className={LABEL} htmlFor={id}>
        {label}
      </label>
      <select {...select} {...aria} className={CONTROL} id={id} />
      {messages}
    </div>
  );
}

type RadioFieldProps = FieldProps & {
  options: { value: string; label: string }[];
  defaultValue?: string;
  required?: boolean;
  onChange?: ComponentProps<"input">["onChange"];
};

/** Native radios: Tab enters the group and the arrows choose. */
export function RadioField({ label, name, help, error, options, defaultValue, required, onChange }: RadioFieldProps) {
  const { aria, messages } = useMessages({ help, error });
  return (
    <fieldset {...aria} aria-required={required} className="min-w-0" role="radiogroup">
      <legend className={LABEL}>{label}</legend>
      <div className="flex gap-2.5">
        {options.map((option) => (
          <label className="group relative min-w-0 flex-1" key={option.value}>
            <input
              className="peer absolute inset-0 size-full cursor-pointer opacity-0"
              defaultChecked={option.value === defaultValue}
              name={name}
              onChange={onChange}
              required={required}
              type="radio"
              value={option.value}
            />
            <span
              className={`flex min-h-12.5 items-center justify-center gap-2 rounded-btn bg-surface px-2 py-1.5 text-center leading-[1.3] font-bold text-text group-hover:bg-accent-pale peer-checked:bg-text peer-checked:text-bg peer-focus-visible:outline-offset-3 peer-focus-visible:[outline:var(--border-focus)] ${error ? "border-3 border-late" : "border-[1.5px] border-text"}`}
            >
              <Icon className="hidden size-5 stroke-3 group-has-checked:block" name="check" />
              {option.label}
            </span>
          </label>
        ))}
      </div>
      {messages}
    </fieldset>
  );
}

type CheckFieldProps = Omit<ControlProps<"input">, "label" | "type"> & { label: ReactNode };

/** One box to tick. The whole line is the target. */
export function CheckField({ label, help, error, ...input }: CheckFieldProps) {
  const { aria, messages } = useMessages({ help, error });
  return (
    <div className="min-w-0">
      <label className="flex min-h-11 items-start gap-3 py-2 text-base leading-[1.6]">
        <input {...input} {...aria} className="size-6 flex-none accent-brand" type="checkbox" />
        <span>{label}</span>
      </label>
      {messages}
    </div>
  );
}
