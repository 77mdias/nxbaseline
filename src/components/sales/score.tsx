"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** A number that rolls up to its value, once, when it comes into view. Before that, and without JavaScript, it is already there. */
export function Score({ value }: { value: string }) {
  const [rolling, setRolling] = useState(false);
  const number = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!number.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seen.disconnect();
      setRolling(true);
    });
    seen.observe(number.current);
    return () => seen.disconnect();
  }, []);

  return (
    <>
      <span className="sr-only">{value}</span>
      <span aria-hidden ref={number}>
        {Array.from(value, (character, index) =>
          /\d/.test(character) ? (
            <span className="digit" key={index}>
              {rolling ? (
                <span style={{ "--digit": character, "--place": value.slice(0, index).replace(/\D/g, "").length } as CSSProperties}>
                  {DIGITS.map((digit) => (
                    <span key={digit}>{digit}</span>
                  ))}
                </span>
              ) : (
                character
              )}
            </span>
          ) : (
            character
          ),
        )}
      </span>
    </>
  );
}
