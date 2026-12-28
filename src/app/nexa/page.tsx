import { redirect } from "next/navigation";
import { enterNexa } from "@/lib/access";
import { panel } from "./panel";

export default panel(async function NexaPage() {
  await enterNexa("arenas");
  redirect("/nexa/arenas");
});
