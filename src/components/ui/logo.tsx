const FILES = {
  light: "/logo-horizontal.svg",
  night: "/logo-horizontal-dark.svg",
  // One color only: the yellow ball of the symbol would vanish here.
  accent: "/logo-horizontal-mono.svg",
};

/** `on` is the background it sits on. Never narrower than 120 px. */
export function Logo({ on, className }: { on: keyof typeof FILES; className?: string }) {
  // The framework image writes a `style` attribute, which the Content-Security-Policy blocks.
  // oxlint-disable-next-line nextjs/no-img-element
  return <img alt="NxBaseline" className={className} height={48} src={FILES[on]} width={250} />;
}
