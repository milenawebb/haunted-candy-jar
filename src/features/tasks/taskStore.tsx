/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react';
import {
  SAVE_WARNING,
  loadAll,
  loadActiveJarId,
  loadFocusSession,
  loadSoundEnabled,
  saveActiveJarId,
  saveAll,
  saveFocusSession,
  saveSoundEnabled,
  type LoadResult,
} from '../../utils/persistence';
import { resolveActiveJar, sanitizeSharedJars } from '../jars/jarRules';
import { loadShared } from '../shared/sharedStorage';
import { ALL_JARS_ID } from '../jars/jarTypes';
import { joinData, splitData } from './stateData';
import {
  appReducer,
  initialAppState,
  type AppAction,
  type AppState,
} from './taskReducer';
export type { AppAction, AppState } from './taskReducer';
export interface TaskStore {
  state: AppState;
  dispatch: Dispatch<AppAction>;
  /** A non-blocking storage warning to show, or null. */
  warning: string | null;
  dismissWarning: () => void;
}
const TaskStoreContext = createContext<TaskStore | null>(null);
// Dev-only demo mode (?demo=N): many tasks plus six demo people, never saved.
// First visits get the sample jar instead (sampleCandies, seeded by loadAll).
// The flag is read synchronously so real tasks are never loaded or overwritten.
const isDemoMode = import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo');
function initState(load: LoadResult | null): AppState {
  const split = load ? splitData(load.data) : null;
  const base: AppState = {
    ...initialAppState,
    tasks: split ? split.tasks : [],
    extra: split ? split.extra : initialAppState.extra,
    soundEnabled: loadSoundEnabled(),
  };
  // The jar to show is settled once here and then only changes on purpose
  // (the switcher, a delete, an import), never because candies came or went.
  const saved = isDemoMode ? null : loadActiveJarId();
  // A jar marked shared without credentials on this device is a personal jar.
  const room = loadShared();
  base.extra = { ...base.extra, jars: sanitizeSharedJars(base.extra.jars, (id) => room[id] !== undefined) };
  const candies = joinData(base.tasks, base.extra).candies;
  // A focus candle from before a reload keeps burning, as long as its task is still here and not done.
  const focus = isDemoMode ? null : loadFocusSession();
  const focusTask = focus ? base.tasks.find((t) => t.id === focus.taskId) : undefined;
  base.focusSession = focusTask && focusTask.completedAt === null ? focus : null;
  // No saved choice (a new visitor, or the sample jar) opens on "All jars".
  return { ...base, activeJarId: resolveActiveJar(base.extra.jars, candies, saved ?? ALL_JARS_ID) };
}
export function TaskStoreProvider({ children }: { children: ReactNode }) {
  // Demo mode never reads or writes real data.
  const [load] = useState<LoadResult | null>(() => (isDemoMode ? null : loadAll()));
  const [state, dispatch] = useReducer(appReducer, load, initState);
  const [warning, setWarning] = useState<string | null>(load?.warning ?? null);
  const dismissWarning = useCallback(() => setWarning(null), []);
  useEffect(() => {
    if (isDemoMode) return;
    if (saveAll(joinData(state.tasks, state.extra)) === 'failed') setWarning(SAVE_WARNING);
  }, [state.tasks, state.extra]);
  useEffect(() => {
    saveSoundEnabled(state.soundEnabled);
  }, [state.soundEnabled]);
  useEffect(() => {
    if (isDemoMode) return;
    saveActiveJarId(state.activeJarId);
  }, [state.activeJarId]);
  useEffect(() => {
    if (isDemoMode) return;
    saveFocusSession(state.focusSession);
  }, [state.focusSession]);
  // TEMPORARY: seed demo candies (dynamic import, tree-shaken from production).
  useEffect(() => {
    if (!import.meta.env.DEV || !isDemoMode) return;
    let cancelled = false;
    void import('../../dev/demoSeed').then(({ parseDemoCount, buildDemoData }) => {
      const count = parseDemoCount(window.location.search);
      if (cancelled || count === null) return;
      // Tasks in To-dos plus six demo people, so the desk has company right away.
      dispatch({ type: 'IMPORT_DATA', data: buildDemoData(count, Date.now()) });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const value = useMemo(
    () => ({ state, dispatch, warning, dismissWarning }),
    [state, warning, dismissWarning],
  );
  return (
    <TaskStoreContext.Provider value={value}>
      {children}
    </TaskStoreContext.Provider>
  );
}
export function useTaskStore(): TaskStore {
  const ctx = useContext(TaskStoreContext);
  if (!ctx) throw new Error('useTaskStore must be used inside TaskStoreProvider');
  return ctx;
}

/** The store, or null outside a TaskStoreProvider (for parts that also render on their own, like a sound). */
export function useOptionalTaskStore(): TaskStore | null {
  return useContext(TaskStoreContext);
}
