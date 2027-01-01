import { notFound } from "next/navigation";
import { Invite } from "@/components/entry/invite";
import { OutOfBounds } from "@/components/entry/out-of-bounds";
import { screen } from "@/components/entry/screen";
import { refusals } from "@/contracts/acesso";
import { readAccount, readInvite } from "@/lib/access";
import { orWait } from "@/lib/send-access";

/** The title never has the token, nor the name of the person. The worker sends this page without `Referer`. */
export const metadata = { title: "Convite · NxBaseline" };

export default screen(async function InvitePage({ params }: { params: Promise<{ arena: string; token: string }> }) {
  const { arena, token } = await params;
  const { answer, code } = await readInvite(arena, token);
  if (code === "muitas_tentativas") return <OutOfBounds reason={orWait(refusals.tentativas).mensagem} start={`/${arena}`} />;
  if (!answer) notFound();
  return <Invite account={await readAccount()} invite={answer} token={token} />;
});
