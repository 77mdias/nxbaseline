import { OutOfBounds } from "@/components/entry/out-of-bounds";
import { refusals } from "@/contracts/acesso";

export default function ArenaNotFound() {
  return <OutOfBounds reason={refusals.arena.mensagem} />;
}
