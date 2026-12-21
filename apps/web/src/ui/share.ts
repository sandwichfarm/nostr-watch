// Share a link: the platform share sheet where a visitor expects one (a touch device that offers it), the
// clipboard everywhere else. Says what happened so the button can tell the visitor where the link went.
import { copyText } from './copy.ts'

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed'

/** A phone or tablet with a share sheet: there "share" means the sheet; on a desktop it means "copy the link". */
export function prefersShareSheet(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
}

export async function shareLink(url: string, title?: string): Promise<ShareOutcome> {
  if (!url) return 'failed'
  if (prefersShareSheet()) {
    const data = title ? { url, title } : { url }
    if (!navigator.canShare || navigator.canShare(data)) {
      try {
        await navigator.share(data)
        return 'shared'
      } catch (e) {
        // dismissing the sheet is a choice, not a failure: say nothing
        if ((e as { name?: string })?.name === 'AbortError') return 'cancelled'
        /* the sheet refused (no user activation, policy): copy instead */
      }
    }
  }
  return (await copyText(url)) ? 'copied' : 'failed'
}
