"use client";

import { startPath } from "@/lib/entry";
import { Recover } from "./recover";

export const RecoverPage = ({ arena }: { arena?: string }) => (
  <Recover
    onDone={(answer) => location.assign(startPath(answer.passo === "pronto" ? answer.vinculos : [], arena))}
    signIn={arena ? `/${arena}` : "/entrar"}
  />
);
