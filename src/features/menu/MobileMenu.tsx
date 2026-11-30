import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useClickOutside } from '../../hooks/useClickOutside'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import './MobileMenu.css'

export interface MobileMenuProps {
  onShelf: () => void
  onSettings: () => void
  onHelp: () => void
  onManageJars: () => void
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

const ITEMS = [
  { id: 'shelf', label: 'Shelf' },
  { id: 'settings', label: 'Settings' },
  { id: 'help', label: 'How it works' },
  { id: 'jars', label: 'Manage jars' },
] as const

/**
 * Mobile only (767px and narrower): one three-line button at the top right that
 * replaces the separate Shelf, Settings and help buttons. It opens a small sheet
 * under the button. The sheet traps focus, and closes on Escape, an outside
 * press, or a choice.
 */
export function MobileMenu({ onShelf, onSettings, onHelp, onManageJars }: MobileMenuProps) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const close = useCallback(() => setOpen(false), [])
  useClickOutside(wrapRef, close, { active: open })
  useFocusTrap(sheetRef, open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, close])
  const handlers = { shelf: onShelf, settings: onSettings, help: onHelp, jars: onManageJars }
  return (
    <div ref={wrapRef} className="mobile-menu">
      <button
        type="button"
        className="mobile-menu__button"
        aria-label="Menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <MenuIcon />
      </button>
      {open && (
        <div ref={sheetRef} className="mobile-menu__sheet" role="dialog" aria-labelledby={titleId}>
          <h2 id={titleId} className="mobile-menu__title">
            Menu
          </h2>
          {ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="mobile-menu__item"
              onClick={() => {
                setOpen(false)
                handlers[item.id]()
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
