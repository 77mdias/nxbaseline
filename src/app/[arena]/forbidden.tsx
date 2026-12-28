import { OutOfBounds } from "@/components/entry/out-of-bounds";

/** Does not say whether the page exists. */
export default function Forbidden() {
  return <OutOfBounds reason="Esta página não é do seu acesso." />;
}
