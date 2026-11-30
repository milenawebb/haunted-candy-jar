import { SAMPLE_MEMBERS } from '../people/sampleShared'
import { useTaskStore } from '../tasks/taskStore'
import { useSharedSync } from './SharedSyncProvider'
import type { MemberRef } from './sharedTypes'

/** The members of a shared jar (this device included), or null when the jar is personal. */
export function useJarMembers(jarId: string | null | undefined): readonly MemberRef[] | null {
  const { state } = useTaskStore()
  const sync = useSharedSync()
  if (!jarId) return null
  const jar = state.extra.jars.find((j) => j.id === jarId)
  if (!jar?.shared) return null
  // The sample jar has fictional members and no room.
  if (jar.shared.sample) return SAMPLE_MEMBERS
  return sync.meta[jarId]?.members ?? sync.entries[jarId]?.members ?? []
}
