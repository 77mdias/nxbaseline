import { ChangeEmail } from "@/components/nexa/change-email";
import { enterNexa, nexaTitle } from "@/lib/access";
import { panel } from "../panel";

export const generateMetadata = nexaTitle("Trocar e-mail");

export default panel(async function AccountsPage() {
  await enterNexa("contas");
  return <ChangeEmail />;
});
