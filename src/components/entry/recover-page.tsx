"use client";

import { startPath } from "@/lib/entry";
import { Recover } from "./recover";

export const RecoverPage = ({ arena }: { arena?: string }) => (
  <Recover onDone={(links) => location.assign(startPath(links, arena))} signIn={arena ? `/${arena}` : "/entrar"} />
);
