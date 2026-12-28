import type { ReactNode } from "react";
import { Logo } from "../ui/logo";

/** The ball-colored column; below 1024 px, a bar at the top. */
export function SideBar({ home, children }: { home: string; children: ReactNode }) {
  return (
    <header className="side on-accent">
      <a aria-label="NxBaseline, início" className="home" href={home}>
        <Logo on="accent" />
      </a>
      {children}
    </header>
  );
}
