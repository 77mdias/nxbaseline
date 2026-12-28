"use client";

import { Button } from "../ui/button";
import { useHydrated } from "../use-hydrated";

/** In the place of a screen that could not read what it shows. The shell around it stays. */
export const NotLoaded = () => (
  <div className="grid justify-items-start gap-6">
    <h1 className="ds-text-h-card">Não deu para carregar. Seus dados estão salvos.</h1>
    <Button disabled={!useHydrated()} onClick={() => location.reload()} variant="brand">
      Tentar de novo
    </Button>
  </div>
);
