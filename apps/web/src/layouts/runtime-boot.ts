// The single applesauce runtime, booted lazily by shell-boot.ts (idle after first paint) so sqlite-wasm,
// applesauce and the prefs store stay off the initial load.
import { prefs } from '../prefs/index.ts'

/** Storage is chosen OPFS → IndexedDB → memory per the `storage.backend` pref. */
export async function bootRuntime(): Promise<string> {
  void import('../islands/personal/mount.ts').then((m) => m.installPersonal()).catch(() => {})
  void import('../islands/credits/install.ts').then((m) => m.installCredits()).catch(() => {})
  const [{ selectDatabase }, { browserStorageEnv }, { createRuntime, setRuntime }] = await Promise.all([
    import('../runtime/storage/select.ts'),
    import('../runtime/browser-env.ts'),
    import('../runtime/store.ts'),
  ])
  const pref = prefs().get('storage.backend') as 'auto' | 'opfs' | 'idb' | 'memory'
  const selected = await selectDatabase(browserStorageEnv(), pref)
  setRuntime(createRuntime(selected.database, selected.kind))
  document.documentElement.dataset.storage = selected.kind
  document.dispatchEvent(new CustomEvent('nw:storage', { detail: selected.kind }))
  // the status bar's monitors-in-use count follows the visitor's monitor choice
  void import('../islands/shell/monitors-in-use.ts').then((m) => m.installMonitorsInUse()).catch(() => {})
  return selected.kind
}
