import type { ReactNode } from "react";
import { appViewport, PRIVATE } from "@/components/app-head";

export const viewport = appViewport;
export const metadata = { ...PRIVATE, title: "NxBaseline" };

export default function ArenaLayout({ children }: { children: ReactNode }) {
  return children;
}
