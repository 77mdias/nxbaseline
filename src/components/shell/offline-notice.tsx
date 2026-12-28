"use client";

import { useOffline } from "../use-offline";

/** "17h42", and "18h" on the hour. */
function hour(moment: Date): string {
  const minutes = moment.getMinutes();
  return `${moment.getHours()}h${minutes ? String(minutes).padStart(2, "0") : ""}`;
}

/** What is on the screen stays, with the time the page came. Nothing of it is kept in the device. */
export function OfflineNotice() {
  const offline = useOffline();
  return (
    <output className="sticky top-0 z-10 block">
      {offline && (
        <span className="block bg-accent px-(--layout-edge) py-2.5 text-base font-bold text-night">
          {`Sem internet. Mostrando o que carregou às ${hour(new Date(performance.timeOrigin))}.`}
        </span>
      )}
    </output>
  );
}
