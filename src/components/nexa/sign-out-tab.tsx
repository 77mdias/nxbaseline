"use client";

import { useSignOut } from "../entry/sign-out";
import { SIDE_TAB, TAB } from "../shell/tabs";
import { Icon } from "../ui/icon";

/** Beside the screens of the panel: the last of the side bar, or of the bar of a phone. */
export function SignOutTab() {
  const { signOut, busy, problem, offline, off } = useSignOut("/nexa/entrar?aviso=saiu");
  const reason = problem ?? (offline && "Para sair, espere a internet voltar.");
  return (
    <li className="max-lg:flex-1">
      <button className={`${TAB} ${SIDE_TAB} w-full cursor-pointer disabled:cursor-default disabled:opacity-70`} disabled={off || busy} onClick={signOut} type="button">
        <Icon className="size-6 lg:size-5" name="leave" />
        {busy ? "Saindo" : "Sair"}
      </button>
      {reason && (
        <p
          className="bg-late-pale px-4 py-3 text-base font-bold text-late max-lg:absolute max-lg:inset-x-0 max-lg:bottom-full lg:mt-2 lg:rounded-btn"
          role={problem ? "alert" : undefined}
        >
          {reason}
        </p>
      )}
    </li>
  );
}
