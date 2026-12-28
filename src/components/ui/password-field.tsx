"use client";

import { useState } from "react";
import { CONTROL, type ControlProps, LABEL, useMessages } from "./field";

/** A password that can be read while typing, so that nobody has to type it twice. */
export function PasswordField({ label, help, error, ...input }: Omit<ControlProps<"input">, "type">) {
  const { id, aria, messages } = useMessages({ help, error });
  const [shown, setShown] = useState(false);
  const action = shown ? "Ocultar" : "Mostrar";
  return (
    <div className="min-w-0">
      <label className={LABEL} htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <input
          {...input}
          {...aria}
          autoCapitalize="none"
          className={`${CONTROL} pr-24`}
          id={id}
          spellCheck={false}
          type={shown ? "text" : "password"}
        />
        <button
          aria-label={`${action} a senha`}
          className="absolute inset-y-0 right-0 cursor-pointer px-3.5 text-base font-bold text-text underline"
          onClick={() => setShown(!shown)}
          type="button"
        >
          {action}
        </button>
      </div>
      {messages}
    </div>
  );
}
