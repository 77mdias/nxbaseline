"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/icon";
import { SECTIONS } from "./links";

/** The menu of the side bar, which marks the section in the middle of the screen. Below 1024 px a button opens it. */
export function SectionNav() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const middle = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          setCurrent((id) => (isIntersecting ? target.id : id === target.id ? "" : id));
        }
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const { id } of SECTIONS) {
      const section = document.getElementById(id);
      if (section) middle.observe(section);
    }
    return () => middle.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const closeOnEsc = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("keydown", closeOnEsc);
    return () => document.removeEventListener("keydown", closeOnEsc);
  }, [open]);

  return (
    <>
      <button
        aria-controls="menu"
        aria-expanded={open}
        aria-label="Menu"
        className="menu"
        onClick={() => setOpen(!open)}
        ref={button}
        type="button"
      >
        <Icon className="size-6.5" name="menu" />
      </button>
      <nav aria-label="Seções" id="menu">
        {SECTIONS.map(({ id, label }) => (
          <a aria-current={id === current ? "true" : undefined} href={`#${id}`} key={id} onClick={() => setOpen(false)}>
            {label}
          </a>
        ))}
      </nav>
    </>
  );
}
