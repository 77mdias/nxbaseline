import type { ReactNode } from "react";
import { appViewport, PRIVATE } from "@/components/app-head";

export const viewport = appViewport;
export const metadata = { ...PRIVATE, title: "NxBaseline" };

export default function NexaLayout({ children }: { children: ReactNode }) {
  return children;
}
