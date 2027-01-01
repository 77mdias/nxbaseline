"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { Link } from "@/contracts/acesso";
import { countVisit, isTimeToInvite, stayQuiet } from "@/lib/install";
import { TextButton } from "../entry/link";
import { Button } from "../ui/button";
import { useHydrated } from "../use-hydrated";

/** Chrome and the ones made from it, and only while the app is not installed. */
type InstallPrompt = Event & { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> };

let prompt: InstallPrompt | undefined;
const watchers = new Set<() => void>();

function keep(next?: InstallPrompt) {
  prompt = next;
  for (const changed of watchers) changed();
}

// As this file loads, and not in an effect: the browser says it once for each page, and may do it before React is ready.
if (typeof window !== "undefined") {
  addEventListener("beforeinstallprompt", (event) => {
    // The invite of the browser stays closed: ours has its own time.
    event.preventDefault();
    keep(event as InstallPrompt);
  });
  addEventListener("appinstalled", () => keep());
}

function watch(changed: () => void) {
  watchers.add(changed);
  return () => watchers.delete(changed);
}

const isInstalled = () => matchMedia("(display-mode: standalone)").matches || ("standalone" in navigator && navigator.standalone === true);

/** Only in the browser: what it depends on is all there. */
export const Install = ({ arena }: { arena: Link["arena"] }) => useHydrated() && <Invite arena={arena} />;

/**
 * To put the arena on the home screen, after what the page is about: it may come late, and must not push anything under a
 * finger. An iPhone has no button for it, only the way there.
 */
function Invite({ arena }: { arena: Link["arena"] }) {
  const [due, setDue] = useState(() => !isInstalled() && isTimeToInvite(arena.slug));
  const ready = useSyncExternalStore(watch, () => prompt);
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);

  useEffect(() => countVisit(arena.slug), [arena.slug]);

  function refuse() {
    stayQuiet(arena.slug);
    setDue(false);
  }

  async function install() {
    // The browser takes only one question from each event: a second tap must not find it here.
    keep();
    if ((await ready?.prompt())?.outcome === "dismissed") refuse();
  }

  if (!due || !(iphone || ready)) return null;
  return (
    <aside aria-labelledby="instalar" className="mt-12 grid max-w-[560px] gap-4 border-t-2 border-border pt-6 wrap-anywhere">
      <h2 className="ds-text-h-card" id="instalar">{`Ponha a ${arena.nome} na tela inicial.`}</h2>
      {iphone && <p>Toque em Compartilhar e em Adicionar à Tela de Início.</p>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {!iphone && (
          <Button onClick={install} variant="brand">
            Instalar
          </Button>
        )}
        <TextButton onClick={refuse}>Agora não</TextButton>
      </div>
    </aside>
  );
}
