import { useCallback, useEffect, useRef, useState } from 'react'
import { useDeskSelection } from './hooks/useDeskSelection'
import { useIsMobile } from './hooks/useIsMobile'
import { MobileMenu } from './features/menu/MobileMenu'
import { updateBadge } from './features/desk/badge'
import { TaskStoreProvider, useTaskStore } from './features/tasks/taskStore'
import { DeskBackground } from './features/scene/DeskBackground'
import { JarPile } from './features/jar/JarPile'
import { EmptyState } from './features/jar/EmptyState'
import { ContextMenu } from './features/contextMenu/ContextMenu'
import { UndoToast } from './features/undo/UndoToast'
import { AnnounceProvider } from './features/undo/announce'
import { SharedSyncProvider } from './features/shared/SharedSyncProvider'
import { SharedJarPanel } from './features/shared/SharedJarPanel'
import { JoinHost } from './features/shared/JoinDialog'
import { ActivityToast } from './features/shared/ActivityToast'
import { GoneNotices } from './features/shared/GoneNotice'
import { FocusMode } from './features/focus/FocusMode'
import { installAudioUnlock } from './features/audio/audioContext'
import { ReconnectBadge } from './features/shared/ReconnectBadge'
import { AddTaskForm } from './features/forms/AddTaskForm'
import { EditTaskForm } from './features/forms/EditTaskForm'
import { HelpButton } from './features/help/HelpButton'
import { HowItWorks } from './features/help/HowItWorks'
import { IntroGuide } from './features/help/IntroGuide'
import { SettingsButton, SettingsPanel } from './features/settings/SettingsPanel'
import { ContactSheetHost } from './features/people/ContactSheetHost'
import { LogItPrompt } from './features/desk/LogItPrompt'
import { StartOwnJar } from './features/people/StartOwnJar'
import { JarManager } from './features/jars/JarManager'
import { ImportPreview } from './features/ai/ImportPreview'
import { JarSwitcher } from './features/jars/JarSwitcher'
import { Shelf } from './features/shelf/Shelf'
import { ShelfButton } from './features/shelf/ShelfButton'
import { JarSearch } from './features/shelf/JarSearch'
import { StatsLine } from './features/stats/StatsLine'
import { SearchProvider } from './features/shelf/useSearchState'
import type { ShelfFilter } from './features/shelf/shelfSort'
import type { LinkContactType, LinkOpenRecord } from './features/desk/logIt'
import type { PersonCandy } from './features/people/personTypes'
import type { Task } from './features/tasks/taskTypes'
import { loadSeenIntro, saveSeenIntro } from './utils/persistence'
import './App.css'
/** Shown under the logo. The page title, meta description and manifest say the same. */
export const TAGLINE = 'A CRM that haunts you'
/** Dev demo mode (?demo=): no intro, and the intro key is never written. */
const isDemoMode = () => import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo')
/** Unlocks audio on the first tap while Sounds is on (browsers block audio made before a gesture). */
function AudioUnlock() {
  const { state } = useTaskStore()
  const on = useRef(state.soundEnabled)
  on.current = state.soundEnabled
  useEffect(() => installAudioUnlock(() => on.current), [])
  return null
}
/** Keeps the app icon badge equal to the desk count, on a change and when the tab returns. */
function BadgeSync() {
  // The badge counts everything due in every jar, whichever jar is shown.
  const { allSelection } = useDeskSelection()
  const { state } = useTaskStore()
  const count = allSelection.personDueCount
  // A fast Haunt Speed clock would show made-up counts, so the badge waits for real speed.
  const realSpeed = state.hauntSpeed === 1
  useEffect(() => {
    if (!realSpeed) return
    updateBadge(count)
    const onVisible = () => {
      if (document.visibilityState === 'visible') updateBadge(count)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [count, realSpeed])
  return null
}

function App() {
  const mobile = useIsMobile()
  const [addOpen, setAddOpen] = useState(false)
  const closeAdd = useCallback(() => setAddOpen(false), [])
  // The context menu deselects the task when Edit is chosen, so keep it here.
  const [editing, setEditing] = useState<Task | PersonCandy | null>(null)
  const closeEdit = useCallback(() => setEditing(null), [])
  // An invite link opens the join dialog instead of the intro (two dialogs would fight for focus).
  // The intro is not marked as seen, so a new member still gets it on their next visit.
  const [introOpen, setIntroOpen] = useState(
    () => !isDemoMode() && !loadSeenIntro() && !window.location.hash.startsWith('#join='),
  )
  const closeIntro = useCallback(() => {
    if (!isDemoMode()) saveSeenIntro()
    setIntroOpen(false)
  }, [])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const closeSettings = useCallback(() => setSettingsOpen(false), [])
  // Last Call, Text or Email link opened, in memory only (for "Log it?").
  const [linkRecord, setLinkRecord] = useState<LinkOpenRecord | null>(null)
  const onContactLinkOpen = useCallback(
    (personId: string, type: LinkContactType) => setLinkRecord({ personId, type, openedAt: Date.now() }),
    [],
  )
  const clearLinkRecord = useCallback(() => setLinkRecord(null), [])
  const [jarsOpen, setJarsOpen] = useState(false)
  const closeJars = useCallback(() => setJarsOpen(false), [])
  // People import (AI helper with a local fallback). Opening it closes the form it came from.
  const [importOpen, setImportOpen] = useState(false)
  const closeImport = useCallback(() => setImportOpen(false), [])
  const openImportFromAdd = useCallback(() => {
    setAddOpen(false)
    setImportOpen(true)
  }, [])
  const openImportFromJars = useCallback(() => {
    setJarsOpen(false)
    setImportOpen(true)
  }, [])
  // Share and member controls of one jar. Opening it from Manage jars closes that dialog.
  const [optionsJar, setOptionsJar] = useState<string | null>(null)
  const closeOptions = useCallback(() => setOptionsJar(null), [])
  const openOptionsFromJars = useCallback((jarId: string) => {
    setJarsOpen(false)
    setOptionsJar(jarId)
  }, [])
  // The Shelf, with the filters it opens with. The key remounts it for a fresh start.
  const [shelf, setShelf] = useState<{ key: number; filter: Partial<ShelfFilter> } | null>(null)
  const openShelf = useCallback(() => setShelf((s) => ({ key: (s?.key ?? 0) + 1, filter: {} })), [])
  const openShelfOnDesk = useCallback(
    () => setShelf((s) => ({ key: (s?.key ?? 0) + 1, filter: { onDesk: true } })),
    [],
  )
  const closeShelf = useCallback(() => setShelf(null), [])
  const [helpOpen, setHelpOpen] = useState(false)
  const closeHelp = useCallback(() => setHelpOpen(false), [])
  const showIntroAgain = useCallback(() => {
    setHelpOpen(false)
    setIntroOpen(true)
  }, [])

  return (
    <TaskStoreProvider>
      <SharedSyncProvider>
      <AnnounceProvider>
        <ContactSheetHost onContactLinkOpen={onContactLinkOpen}>
          <SearchProvider>
          <DeskBackground>
            <JarPile overlay={<EmptyState />} onOpenShelf={openShelfOnDesk} />
          </DeskBackground>
          <ContextMenu onEdit={setEditing} onContactLinkOpen={onContactLinkOpen} />
          <LogItPrompt record={linkRecord} onClear={clearLinkRecord} />
          <StartOwnJar />
          <h1 className="app-title">Haunted Candy Jar</h1>
          <p className="app-tagline">{TAGLINE}</p>
          <StatsLine />
          <BadgeSync />
          <AudioUnlock />
          <JarSearch />
          <JarSwitcher onManage={() => setJarsOpen(true)} onOptions={setOptionsJar} />
          {mobile ? (
            <MobileMenu
              onShelf={openShelf}
              onSettings={() => setSettingsOpen(true)}
              onHelp={() => setHelpOpen(true)}
              onManageJars={() => setJarsOpen(true)}
            />
          ) : (
            <>
              <ShelfButton onClick={openShelf} />
              <HelpButton onClick={() => setHelpOpen(true)} />
              <SettingsButton onClick={() => setSettingsOpen(true)} />
            </>
          )}
          {/* TEMPORARY: task 38's top bar replaces this button. Bottom right; the undo toast goes bottom center. */}
          <button
            type="button"
            className="add-candy-fab"
            aria-haspopup="dialog"
            onClick={() => setAddOpen(true)}
          >
            Add a candy
          </button>
          {shelf && (
            <Shelf key={shelf.key} initialFilter={shelf.filter} onClose={closeShelf} onEdit={setEditing} />
          )}
          {addOpen && <AddTaskForm onClose={closeAdd} onImport={openImportFromAdd} />}
          {editing && <EditTaskForm key={editing.id} task={editing} onClose={closeEdit} />}
          {settingsOpen && <SettingsPanel onClose={closeSettings} />}
          {jarsOpen && <JarManager onClose={closeJars} onImport={openImportFromJars} onShare={openOptionsFromJars} />}
          {optionsJar && <SharedJarPanel jarId={optionsJar} onClose={closeOptions} />}
          {importOpen && <ImportPreview onClose={closeImport} />}
          {helpOpen && <HowItWorks onClose={closeHelp} onShowIntro={showIntroAgain} />}
          {introOpen && <IntroGuide onClose={closeIntro} />}
          <JoinHost />
          <FocusMode />
          <GoneNotices />
          </SearchProvider>
        </ContactSheetHost>
        <UndoToast />
        <ActivityToast />
        <ReconnectBadge />
      </AnnounceProvider>
      </SharedSyncProvider>
    </TaskStoreProvider>
  )
}
export default App
