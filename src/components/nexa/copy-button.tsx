"use client";

import { useState } from "react";
import { Button } from "../ui/button";

/** Copies only when the person asks. */
export function CopyButton({ text, children }: { text: string; children: string }) {
  const [result, setResult] = useState("");
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setResult("Copiado."),
      () => setResult("Não deu para copiar. Selecione e copie à mão."),
    );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button onClick={copy} variant="outline">
        {children}
      </Button>
      <output className="text-base font-bold">{result}</output>
    </div>
  );
}
