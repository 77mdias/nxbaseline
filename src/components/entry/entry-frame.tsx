"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { Logo } from "../ui/logo";
import { Net } from "../ui/net";

/**
 * Sign-in, invite, password and error screens: the side in the color of the ball, with the title, and the form on the
 * sand. Steps change inside one page, so a new title takes the focus, except the first.
 */
export function EntryFrame({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(title);

  useEffect(() => {
    if (shown.current === title) return;
    shown.current = title;
    scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [title]);

  return (
    <main className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" data-theme="auto">
      <div className="relative bg-accent text-night on-accent">
        <div className="flex flex-col gap-6 px-(--layout-edge) pt-5 pb-7 lg:sticky lg:top-0 lg:h-dvh lg:justify-between lg:gap-10 lg:overflow-auto lg:py-9">
          <Logo className="h-auto w-[168px] lg:w-[220px]" on="accent" />
          {/* A sentence as big as "Bola fora." would not fit the side. */}
          <h1 className={`wrap-anywhere ${title.length > 34 ? "ds-text-h-section" : "ds-text-display"}`} ref={heading} tabIndex={-1}>
            {title}
          </h1>
        </div>
        <div className="lg:hidden">
          <Net className="text-accent" />
        </div>
      </div>
      <div className="relative overflow-hidden px-(--layout-edge) pt-16 pb-24 lg:flex lg:flex-col lg:justify-center lg:py-28 lg:pl-[calc(var(--layout-edge)*1.6)]">
        {/* The corner of the court: side line and baseline. */}
        <div aria-hidden className="absolute inset-y-0 left-[calc(var(--layout-edge)*0.8)] hidden w-0.5 bg-border lg:block" />
        <div aria-hidden className="absolute inset-x-0 bottom-12 h-0.5 bg-border" />
        <div className="relative grid max-w-[560px] gap-6">{children}</div>
      </div>
    </main>
  );
}
