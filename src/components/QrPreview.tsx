import { useEffect, useState } from "react";
import type { QrStyle } from "../../shared/types";
import { bulbDataUrl, logoBox, pathData, QUIET_ZONE, type Matrix } from "../qr";

/** The QR code as React SVG elements: no markup strings, nothing to inject into. */
/** `logoSrc`: the owner's own logo from this device; without it, the Amhazing bulb. */
export function QrPreview({ matrix, style, label, className, logoSrc }: { matrix: Matrix; style: QrStyle; label: string; className?: string; logoSrc?: string | null }) {
  const [bulb, setBulb] = useState<string | null>(null);
  useEffect(() => {
    if (style.logo && !logoSrc) void bulbDataUrl().then(setBulb);
  }, [style.logo, logoSrc]);
  const centre = logoSrc ?? bulb;
  const total = matrix.count + QUIET_ZONE * 2;
  const hole = style.logo ? logoBox(matrix.count) : null;
  const x = hole ? hole.start + QUIET_ZONE : 0;
  return (
    <svg className={className} viewBox={`0 0 ${total} ${total}`} shapeRendering="crispEdges" role="img" aria-label={label}>
      <rect width={total} height={total} fill={style.bg} />
      <path fill={style.fg} d={pathData(matrix, style.logo)} />
      {hole && (
        <>
          <rect x={x} y={x} width={hole.size} height={hole.size} rx={1} fill={style.bg} />
          {centre && <image href={centre} x={x + 0.5} y={x + 0.5} width={hole.size - 1} height={hole.size - 1} />}
        </>
      )}
    </svg>
  );
}
