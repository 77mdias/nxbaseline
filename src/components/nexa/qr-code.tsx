import { encode } from "uqr";

/**
 * Drawn here, so that what it holds never leaves the page. Black on white in both themes, with the margin of 4 squares
 * that readers need. Only the sign-in of Nexa imports this file: the encoder must not weigh on any other page.
 */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { ecc: "M", border: 4 });
  const squares = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : [])));
  return (
    <svg aria-label={label} className="h-auto w-full max-w-[280px] rounded-btn" role="img" shapeRendering="crispEdges" viewBox={`0 0 ${size} ${size}`}>
      <path d={`M0 0h${size}v${size}H0z`} fill="#fff" />
      <path d={squares.join("")} fill="#000" />
    </svg>
  );
}
