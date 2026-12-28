"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "../entry/notice";

/** Right after an invite. It says so once: the mark leaves the address, and a new load does not repeat it. */
export function Welcome({ arena }: { arena: string }) {
  const [arrived] = useState(useSearchParams().get("aviso") === "entrou");

  useEffect(() => {
    if (arrived) history.replaceState(history.state, "", location.pathname);
  }, [arrived]);

  return (
    arrived && (
      <div className="mb-8 max-w-[560px]">
        <Notice>{`Pronto. Você já está na ${arena}.`}</Notice>
      </div>
    )
  );
}
