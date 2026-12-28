import type { AccessAnswer } from "@/contracts/acesso";
import type { Tx } from "../../db";
import { arenas } from "../../db/schema";

/** The RLS leaves only the arena of the context. */
export async function showPrivacy(tx: Tx): Promise<AccessAnswer<"GET /:arena/privacidade">> {
  const [privacy] = await tx
    .select({ arena: { slug: arenas.slug, nome: arenas.nome }, cnpj: arenas.cnpj, contato_privacidade: arenas.contato_privacidade })
    .from(arenas);
  if (!privacy) throw new Error("no arena");
  return privacy;
}
