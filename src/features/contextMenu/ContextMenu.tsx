import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { useClickOutside } from '../../hooks/useClickOutside'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useHauntClock } from '../../hooks/useHauntClock'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { useSound } from '../../hooks/useSound'
import { formatDueLabel } from '../forms/taskFormShared'
import { stageOf } from '../candy/stageOf'
import { useTaskStore } from '../tasks/taskStore'
import { menuLines } from '../shared/sharedLabels'
import { lastReachedText, rhythmText } from '../people/personCardText'
import { FOCUS_MINUTES } from '../focus/focusTimer'
import { useContactSheet } from '../people/ContactSheetHost'
import type { PersonCandy } from '../people/personTypes'
import type { Task } from '../tasks/taskTypes'
import { useDeskSelection } from '../../hooks/useDeskSelection'
import { mailtoLink, smsLink, telLink } from '../desk/contactLinks'
import type { LinkContactType } from '../desk/logIt'
import { BottomSheet } from './BottomSheet'
import { MENU_LABELS, menuItemsFor, type MenuItemId } from './menuItems'
import './ContextMenu.css'
/** Mobile breakpoint, same as DeskBackground.css and JarPile. */
const MOBILE_QUERY = '(max-width: 767px)'
/** Gap in CSS px between the lifted candy and the popover. */
const GAP = 12
/** Viewport edge margin in CSS px. */
const EDGE = 8
/** Popover size used for placement when it cannot be measured (jsdom). Width matches ContextMenu.css. */
const FALLBACK_SIZE = { width: 224, height: 200 }
function useIsMobile(): boolean {
  const get = () =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(MOBILE_QUERY).matches
      : false
  const [mobile, setMobile] = useState<boolean>(get)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(MOBILE_QUERY)
    const onChange = (e: MediaQueryListEvent) => setMobile(e.matches)
    setMobile(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])
  return mobile
}
/** The candy's <g> in the jar SVG, found by task id (ids are never put in a selector). */
function findCandyElement(taskId: string): SVGGraphicsElement | null {
  const all = document.querySelectorAll<SVGGraphicsElement>('[data-testid="candy-item"]')
  for (const el of Array.from(all)) {
    if (el.getAttribute('data-task-id') === taskId) return el
  }
  // A Person hidden by a crowded desk can still be opened from its celebration gift.
  const gifts = document.querySelectorAll<SVGGraphicsElement>('[data-testid="celebration-candy"]')
  for (const el of Array.from(gifts)) {
    if (el.getAttribute('data-celebration-for') === taskId) return el
  }
  return null
}
/** True for presses on the open candy itself (its own click toggles the selection). */
function isSelectedCandy(target: Element): boolean {
  return target.closest('[data-testid="candy-item"][data-selected="true"]') !== null
}
interface Position {
  left: number
  top: number
}
/**
 * Where to put the popover, from the lifted candy's on-screen box.
 * Prefers the right of the candy (and its note), flips left when it would run
 * off the viewport, and is clamped to the viewport on both axes.
 */
export function placePopover(
  anchor: { left: number; right: number; top: number; bottom: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
): Position {
  let left = anchor.right + GAP
  if (left + size.width > viewport.width - EDGE) left = anchor.left - GAP - size.width
  left = Math.max(EDGE, Math.min(left, viewport.width - size.width - EDGE))
  const centerY = (anchor.top + anchor.bottom) / 2
  let top = centerY - size.height / 2
  top = Math.max(EDGE, Math.min(top, viewport.height - size.height - EDGE))
  return { left, top }
}
export interface ContextMenuProps {
  /**
   * Called (with the task) after Edit is chosen and the menu has closed.
   * App wires it to the Edit form in task 31. When absent the button still
   * renders, is enabled, and just closes the menu.
   */
  onEdit?: (candy: Task | PersonCandy) => void
  /**
   * Called (with the task) after Focus has started a 25 minute focus session
   * and the menu has closed. Optional. Persons have no Focus item.
   */
  onFocus?: (task: Task) => void
  /**
   * Called when Call, Text or Email opens a device app, after the menu has
   * closed. Used for the "Log it?" prompt. Never logs a contact by itself.
   */
  onContactLinkOpen?: (personId: string, type: LinkContactType) => void
}


/**
 * Menu for the selected candy. The items come from the pure menuItemsFor.
 * Task: Complete, Focus, Edit, Delete. Person: Reached out (opens the
 * ContactSheet), Edit, History, Delete; on the desk also Call, Text,
 * Email (links) and Not today.
 *
 * Renders nothing unless selectedTaskId points at a live, unfinished task or a Person.
 *
 * Semantics: a non-modal role="dialog" holding plain buttons (not role="menu"),
 * so Tab and Shift+Tab walk the four buttons and wrap (focus trap), which is
 * simpler and more predictable for screen readers than menu arrow-key
 * conventions. Escape or a press outside closes it (SELECT_TASK null) and
 * focus returns to the candy.
 *
 * Placement (desktop): the popover is position: fixed in viewport pixels,
 * computed from getBoundingClientRect of the selected candy's lifted group
 * (candy plus note). That reads the final on-screen box whatever the SVG
 * scaling, the jar breakpoint or the lift transform, so it is more robust than
 * mapping jar units by hand. It is measured on open, again once the 220 ms
 * lift transition has finished, and on window resize. Under 768 px wide the
 * same content is shown in a BottomSheet instead.
 *
 * Hit testing: the popover only covers its own box. There is no backdrop, so
 * every other candy stays tappable, and a press on another candy both closes
 * the menu and selects that candy.
 *
 * Reduced motion: the popover fades in over 150 ms with no movement.
 *
 * Validates: Requirements 3.2, 3.3, 3.4, 3.5, 3.6, 3.7
 */
export function ContextMenu({ onEdit, onFocus, onContactLinkOpen }: ContextMenuProps) {
  const { state } = useTaskStore()
  const { selection } = useDeskSelection()
  const task = state.tasks.find((t) => t.id === state.selectedTaskId && t.completedAt === null)
  // A selected Person gets Reached out, Edit, History and Delete, plus
  // the desk actions while it waits on the desk because it is due.
  const person = task ? undefined : state.extra.persons.find((p) => p.id === state.selectedTaskId)
  const candy = task ?? person
  if (!candy) return null
  const onDesk = person !== undefined && selection.personDesk.some((p) => p.id === person.id)
  return (
    <OpenMenu
      key={candy.id}
      task={candy}
      onDesk={onDesk}
      onEdit={onEdit}
      onFocus={onFocus}
      onContactLinkOpen={onContactLinkOpen}
    />
  )
}

/** Builds the link for Call, Text or Email, or null for any other item or a missing phone or email. */
function linkFor(item: MenuItemId, person: PersonCandy): { href: string; type: LinkContactType } | null {
  const href =
    item === 'call'
      ? telLink(person.phone)
      : item === 'text'
        ? smsLink(person.phone)
        : item === 'email'
          ? mailtoLink(person.email)
          : null
  return href ? { href, type: item as LinkContactType } : null
}

function OpenMenu({
  task,
  onDesk,
  onEdit,
  onFocus,
  onContactLinkOpen,
}: ContextMenuProps & { task: Task | PersonCandy; onDesk: boolean }) {
  const { dispatch } = useTaskStore()
  const play = useSound()
  const { openContactSheet, openHistory, openDraft } = useContactSheet()
  const person = 'kind' in task && task.kind === 'person' ? task : null
  const plainTask = person ? null : (task as Task)
  const logicalNow = useHauntClock()
  const mobile = useIsMobile()
  const reduced = useReducedMotion()
  const titleId = useId()
  const popRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<Position | null>(null)
  const stage = stageOf(task, logicalNow)
  const dueLabel = plainTask ? formatDueLabel(plainTask.dueDate) : ''
  const close = useCallback(() => dispatch({ type: 'SELECT_TASK', taskId: null }), [dispatch])
  const restoreFallback = useCallback(() => findCandyElement(task.id), [task.id])
  // Desktop placement. Re-measured after the lift transition and on resize.
  useLayoutEffect(() => {
    if (mobile) return
    const measure = () => {
      const candy = findCandyElement(task.id)
      const lift = candy?.querySelector('[data-testid="candy-lift"]') ?? candy
      if (!lift) return
      const r = lift.getBoundingClientRect()
      const pop = popRef.current
      const size = {
        width: pop?.offsetWidth || FALLBACK_SIZE.width,
        height: pop?.offsetHeight || FALLBACK_SIZE.height,
      }
      setPos(
        placePopover(r, size, { width: window.innerWidth, height: window.innerHeight }),
      )
    }
    measure()
    const timer = window.setTimeout(measure, reduced ? 0 : 260)
    window.addEventListener('resize', measure)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', measure)
    }
  }, [mobile, reduced, task.id])
  // Complete and Delete clear the selection in the reducer, which closes the menu.
  const onComplete = () => {
    play('crack')
    dispatch({ type: 'COMPLETE_TASK', taskId: task.id, now: Date.now() })
  }
  const onDelete = () =>
    dispatch(person ? { type: 'DELETE_PERSON', id: person.id } : { type: 'DELETE_TASK', taskId: task.id })
  // Closes the menu and opens the same sheet the hold gesture opens.
  const onReachedOut = () => {
    close()
    if (person) openContactSheet(person.id)
  }
  const onHistory = () => {
    close()
    if (person) openHistory(person.id)
  }
  // Starts a 25 minute focus candle (the reducer closes the menu and allows one focus at a time).
  const onFocusClick = () => {
    close()
    if (!plainTask) return
    dispatch({ type: 'START_FOCUS', taskId: plainTask.id, durationMinutes: FOCUS_MINUTES, now: Date.now() })
    onFocus?.(plainTask)
  }
  const onEditClick = () => {
    close()
    onEdit?.(person ?? task)
  }
  // Not today: back into the jar until local midnight, no undo toast (Req 5.13).
  const onNotToday = () => {
    if (person) dispatch({ type: 'SNOOZE_PERSON', id: person.id, now: logicalNow })
  }
  const onLinkOpen = (type: LinkContactType) => {
    close()
    if (person) onContactLinkOpen?.(person.id, type)
  }
  const noop = () => {}
  const actions: Record<MenuItemId, () => void> = {
    complete: onComplete,
    reachedOut: onReachedOut,
    focus: onFocusClick,
    edit: onEditClick,
    history: onHistory,
    delete: onDelete,
    notToday: onNotToday,
    draft: () => {
      close()
      if (person) openDraft(person.id)
    },
    // Links are rendered as <a>, these are never called.
    call: noop,
    text: noop,
    email: noop,
  }
  const content: ReactNode = (
    <>
      <div className="context-menu__header">
        <h2 id={titleId} className="context-menu__title">
          {person ? person.name : plainTask?.title}
        </h2>
        <p className="context-menu__stage">Stage: {stage}</p>
        {person && (
          <>
            <p className="context-menu__stage context-menu__last">{lastReachedText(person, logicalNow)}</p>
            <p className="context-menu__stage context-menu__rhythm">{rhythmText(person.rhythm)}</p>
          </>
        )}
        {menuLines(task).map((line) => (
          <p key={line} className="context-menu__stage context-menu__who">
            {line}
          </p>
        ))}
        {task.isSample && <p className="context-menu__stage context-menu__sample">Sample candy</p>}
        {dueLabel && <p className="context-menu__stage context-menu__due">{dueLabel}</p>}
      </div>
      <div className="context-menu__actions">
        {menuItemsFor(task, onDesk).map((item) => {
          const link = person ? linkFor(item, person) : null
          const classes = ['context-menu__btn']
          if (item === 'complete' || item === 'reachedOut') classes.push('context-menu__btn--primary')
          if (item === 'delete') classes.push('context-menu__btn--danger')
          if (link) {
            // A real link, so the device opens its phone, messages or mail app.
            // Opening it never logs a contact (Req 5.11).
            return (
              <a
                key={item}
                href={link.href}
                className={classes.join(' ')}
                onClick={() => onLinkOpen(link.type)}
              >
                {MENU_LABELS[item]}
              </a>
            )
          }
          return (
            <button key={item} type="button" className={classes.join(' ')} onClick={actions[item]}>
              {MENU_LABELS[item]}
            </button>
          )
        })}
      </div>
    </>
  )
  if (mobile) {
    return (
      <BottomSheet
        labelledBy={titleId}
        onClose={close}
        ignoreOutside={isSelectedCandy}
        restoreFallback={restoreFallback}
      >
        <div className="context-menu context-menu--sheet" data-testid="context-menu">
          {content}
        </div>
      </BottomSheet>
    )
  }
  return (
    <Popover
      popRef={popRef}
      titleId={titleId}
      pos={pos}
      reduced={reduced}
      onClose={close}
      restoreFallback={restoreFallback}
    >
      {content}
    </Popover>
  )
}
interface PopoverProps {
  popRef: RefObject<HTMLDivElement>
  titleId: string
  pos: Position | null
  reduced: boolean
  onClose: () => void
  restoreFallback: () => HTMLElement | SVGElement | null
  children: ReactNode
}
function Popover({ popRef, titleId, pos, reduced, onClose, restoreFallback, children }: PopoverProps) {
  useFocusTrap(popRef, true, restoreFallback)
  useClickOutside(popRef, onClose, { ignore: isSelectedCandy })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const classes = ['context-menu', 'context-menu--popover']
  if (reduced) classes.push('context-menu--fade')
  return (
    <div
      ref={popRef}
      className={classes.join(' ')}
      role="dialog"
      aria-labelledby={titleId}
      data-testid="context-menu"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0 }}
    >
      {children}
    </div>
  )
}
