import './ShelfButton.css'

/** A little shelf holding two jars and a book, drawn in code. */
function ShelfIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 20h18" />
        <path d="M3 11h18" />
        <rect x="5" y="4" width="5" height="7" rx="1.5" />
        <path d="M6 4V3h3v1" />
        <rect x="13" y="5.5" width="4.5" height="5.5" rx="1.4" />
        <path d="M6 13v7M9 13.5v6.5" />
        <rect x="13" y="14" width="5" height="6" rx="1.5" />
      </g>
    </svg>
  )
}

/** Icon-only header button that opens the Shelf, beside the gear and "?" buttons. */
export function ShelfButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="shelf-button" aria-label="Shelf" aria-haspopup="dialog" onClick={onClick}>
      <ShelfIcon />
    </button>
  )
}
