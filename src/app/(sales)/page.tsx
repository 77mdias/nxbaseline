import { readApi } from "@/lib/api";

export default async function HomePage() {
  const response = await readApi("/api/vivo");

  return (
    <main className="mx-auto grid min-h-dvh max-w-2xl content-center gap-4 p-6">
      <h1 className="font-display text-display">NxBaseline</h1>
      <p className="text-lede text-text-soft">Gestão de arenas de areia. Em construção.</p>
      <p className="text-label text-text-muted">{response.ok ? "Serviço no ar" : "Serviço fora do ar"}</p>
    </main>
  );
}
