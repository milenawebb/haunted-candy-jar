import { useMemo } from 'react'
import { qrMatrix, qrPath } from './qr'

/** The invite link as a QR code, drawn as SVG (dark modules on a light quiet zone). */
export function QrCode({ text, label = 'QR code for the invite link', size = 176 }: { text: string; label?: string; size?: number }) {
  const matrix = useMemo(() => qrMatrix(text), [text])
  const n = matrix.length
  const quiet = 3
  return (
    <svg
      className="shared-panel__qr"
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`${-quiet} ${-quiet} ${n + quiet * 2} ${n + quiet * 2}`}
      shapeRendering="crispEdges"
    >
      <rect x={-quiet} y={-quiet} width={n + quiet * 2} height={n + quiet * 2} fill="#fdf8ee" />
      <path d={qrPath(matrix)} fill="#1a0a2e" />
    </svg>
  )
}
