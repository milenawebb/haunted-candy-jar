import { useId, useMemo, useRef, useState } from 'react'
import { useActiveJar } from '../../hooks/useActiveJar'
import { isInShownJar } from '../jars/jarRules'
import { useDeskSelection } from '../../hooks/useDeskSelection'
import { useIsMobile } from '../../hooks/useIsMobile'
import { searchCandies } from './searchIndex'
import { SHELF_EMPTY_SEARCH } from './shelfText'
import { useSearchState } from './useSearchState'
import './JarSearch.css'

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <circle cx="10.5" cy="10.5" r="6" />
        <path d="M15 15l5 5" />
      </g>
    </svg>
  )
}

/**
 * Search box on the jar view (Req 7.7, 7.8). Typing highlights the matching
 * candies in the shown jar and on the desk (ring, check badge and glow) and
 * dims the rest; clearing removes both. A status line says how many match,
 * or "No candy matches. Try another word."
 *
 * Desktop: a field at the top left. Mobile: a 44 px search button at the top
 * left that opens the field across the top; Close (or Escape) clears it.
 */
export function JarSearch() {
  const { query, setQuery, active } = useSearchState()
  const { candies, selection } = useDeskSelection()
  const activeJar = useActiveJar()
  const mobile = useIsMobile()
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)

  // What the jar view shows: the active jar plus everything on the desk.
  const visible = useMemo(() => {
    const desk = new Set<string>([...selection.personDesk, ...selection.cursedTasks].map((c) => c.id))
    for (const list of Object.values(selection.overflow)) for (const c of list) desk.add(c.id)
    for (const c of selection.celebrations) desk.add(c.personId)
    return candies.filter(
      (c) => (c.kind === 'person' || c.completedAt === null) && (isInShownJar(c.jarId, activeJar) || desk.has(c.id)),
    )
  }, [candies, selection, activeJar])
  const matches = active ? searchCandies(visible, query).length : 0

  const clear = () => {
    setQuery('')
    if (mobile) setOpen(false)
  }

  if (mobile && !open) {
    return (
      <div className="jar-search jar-search--collapsed">
        <button
          type="button"
          className="jar-search__toggle"
          aria-label="Search the jar"
          aria-expanded={false}
          onClick={() => {
            setOpen(true)
            requestAnimationFrame(() => inputRef.current?.focus())
          }}
        >
          <SearchIcon />
        </button>
      </div>
    )
  }

  return (
    <div className={mobile ? 'jar-search jar-search--open' : 'jar-search'} role="search">
      <label htmlFor={`${id}-q`} className="jar-search__label">
        Search the jar
      </label>
      <div className="jar-search__field">
        <span className="jar-search__icon">
          <SearchIcon />
        </span>
        <input
          ref={inputRef}
          id={`${id}-q`}
          type="search"
          className="jar-search__input"
          placeholder="Search"
          autoComplete="off"
          value={query}
          aria-describedby={active ? `${id}-status` : undefined}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              clear()
            }
          }}
        />
        {(active || mobile) && (
          <button type="button" className="jar-search__clear" aria-label="Clear the search" onClick={clear}>
            ×
          </button>
        )}
      </div>
      <p id={`${id}-status`} className="jar-search__status" role="status">
        {active ? (matches === 0 ? SHELF_EMPTY_SEARCH : matches === 1 ? '1 candy matches' : `${matches} candies match`) : ''}
      </p>
    </div>
  )
}
