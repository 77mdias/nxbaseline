/**
 * The court net that joins two bands: it hangs from the bottom of a `relative` parent, over the next band.
 * `className` gives the color of the band above (`text-night`), or `text-night` between two light bands.
 */
export function Net({ className }: { className: string }) {
  return <div aria-hidden className={`ds-rede pointer-events-none absolute inset-x-0 top-full z-2 ${className}`} />;
}
