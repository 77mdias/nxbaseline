/** A line of the coach's clipboard, drawn over the text it belongs to by `DrawStrokes`. */
export function Stroke({ path, viewBox, stretch }: { path: string; viewBox: string; stretch?: boolean }) {
  return (
    <svg
      aria-hidden
      className="stroke"
      data-stroke=""
      preserveAspectRatio={stretch ? "none" : undefined}
      viewBox={viewBox}
    >
      <path d={path} vectorEffect={stretch ? "non-scaling-stroke" : undefined} />
    </svg>
  );
}
