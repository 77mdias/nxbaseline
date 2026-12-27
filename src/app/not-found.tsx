import Link from "next/link";

/** Replaces the framework page, whose inline styles the Content-Security-Policy blocks. */
export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-2xl content-center gap-4 p-6">
      <h1 className="font-display text-display">Página não encontrada</h1>
      <p>
        <Link className="text-brand underline" href="/">
          Voltar ao início
        </Link>
      </p>
    </main>
  );
}
