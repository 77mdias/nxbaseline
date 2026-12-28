import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/components/sales/sales.css";

export const metadata: Metadata = { metadataBase: new URL("https://nxbaseline.wdias.tech") };

export default function SalesLayout({ children }: { children: ReactNode }) {
  return children;
}
