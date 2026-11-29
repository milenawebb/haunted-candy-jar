/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import type { PersonCandy } from '../people/personTypes'
import type { Task } from '../tasks/taskTypes'
import { matchesQuery, queryTokens } from './searchIndex'

/** How a candy looks while the jar view is searched. */
export type SearchLook = 'none' | 'match' | 'dim'

interface SearchState {
  query: string
  setQuery: (q: string) => void
  /** True while the query has at least one word. */
  active: boolean
}

const SearchContext = createContext<SearchState>({ query: '', setQuery: () => {}, active: false })

/** Holds the jar-view search, shared by the search box and every candy. Not saved. */
export function SearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState('')
  const value = useMemo(() => ({ query, setQuery, active: queryTokens(query).length > 0 }), [query])
  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>
}

export function useSearchState(): SearchState {
  return useContext(SearchContext)
}

/** Match or dim a store candy (a kind-less Task or a Person) for the current search. */
export function searchLookOf(candy: Task | PersonCandy, query: string, active: boolean): SearchLook {
  if (!active) return 'none'
  const c = 'kind' in candy ? candy : { ...candy, kind: 'task' as const, jarId: '' }
  return matchesQuery(c, query) ? 'match' : 'dim'
}

/** The search look of the candy, from the shared search state. */
export function useSearchLook(candy: Task | PersonCandy): SearchLook {
  const { query, active } = useSearchState()
  return searchLookOf(candy, query, active)
}
