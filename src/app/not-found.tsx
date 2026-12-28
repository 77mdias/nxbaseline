"use client";

import { OutOfBounds } from "@/components/entry/out-of-bounds";
import { useHydrated } from "@/components/use-hydrated";

/**
 * Also the 404 of the landing, saved as a file without scripts: there the way out is the landing itself, because it
 * goes on air before the sign-in. Here the script runs, and the way out is the person's own start.
 */
export default function NotFound() {
  return <OutOfBounds reason="Esta página não existe ou mudou de endereço." start={useHydrated() ? "/entrar" : "/"} />;
}
