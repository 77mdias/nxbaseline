"use client";

import { useEffect } from "react";

/** Hides the strokes still below the screen and draws each one when it comes into view. */
export function DrawStrokes() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue;
          target.setAttribute("data-stroke", "drawn");
          seen.unobserve(target);
        }
      },
      { rootMargin: "0px 0px -20% 0px" },
    );
    for (const stroke of document.querySelectorAll("[data-stroke]")) {
      if (stroke.getBoundingClientRect().top < innerHeight) continue;
      stroke.setAttribute("data-stroke", "ahead");
      seen.observe(stroke);
    }
    return () => seen.disconnect();
  }, []);
  return null;
}
