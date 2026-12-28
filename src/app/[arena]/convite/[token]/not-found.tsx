import { OutOfBounds } from "@/components/entry/out-of-bounds";
import { refusals } from "@/contracts/acesso";

export default function InviteGone() {
  return <OutOfBounds reason={refusals.convite.mensagem} />;
}
