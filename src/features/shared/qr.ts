/**
 * QR code as a grid of dark and light modules. Pure: no DOM, works offline.
 * The picture is drawn by `QrCode.tsx`.
 */
import qrcode from 'qrcode-generator'

/** `true` is a dark module. Medium error correction, the smallest size that fits. */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const n = qr.getModuleCount()
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)))
}

/** One SVG path for all dark modules, so the picture stays small. */
export function qrPath(matrix: readonly (readonly boolean[])[]): string {
  const parts: string[] = []
  matrix.forEach((row, r) => {
    let c = 0
    while (c < row.length) {
      if (!row[c]) {
        c += 1
        continue
      }
      const start = c
      while (c < row.length && row[c]) c += 1
      parts.push(`M${start} ${r}h${c - start}v1h-${c - start}z`)
    }
  })
  return parts.join('')
}
