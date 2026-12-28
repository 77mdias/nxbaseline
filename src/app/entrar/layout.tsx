import type { ReactNode } from "react";
import { appViewport, PRIVATE } from "@/components/app-head";

export const viewport = appViewport;
export const metadata = { ...PRIVATE, title: "Entrar · NxBaseline" };

export default function EntryLayout({ children }: { children: ReactNode }) {
  return children;
}
