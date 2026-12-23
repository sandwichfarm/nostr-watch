import { createSigport, probeRelay } from '@sigport/core'
import { extension } from '@sigport/core/adapters/extension'
import { remote } from '@sigport/core/adapters/remote'
import { readonly, locateProfile } from '@sigport/core/adapters/readonly'
import { SigportSignIn } from '@sigport/elements'
import { fetchRemote } from '../security/remote-fetch.ts'
import { probeTarget } from '../local/targets.ts'
import { STANDARD } from './lists.ts'

export const namespace = 'nw.sigport'
export function createLogin() {
  if (!customElements.get('sigport-signin')) customElements.define('sigport-signin', SigportSignIn)
  return createSigport({
    namespace,
    app: { name: 'nostr.watch', url: location.origin },
    adapters: [
      extension(),
      remote({
        kinds: [5, 17, ...STANDARD.map((l) => l.kind)],
        permissions: ['nip44_encrypt', 'nip44_decrypt'],
      }),
      readonly({ locate: (input) => locateProfile(input, fetchRemote) }),
    ],
    probeRelay: (url, ms, signal) => {
      const target = probeTarget(url)
      if (!target) return Promise.reject(new Error('use a public wss:// relay'))
      return probeRelay(target, ms, signal)
    },
  })
}

export function signInPanel(
  session: ReturnType<typeof createLogin>,
  lede = 'See your network and manage your relay lists.',
) {
  const panel = new SigportSignIn()
  panel.sigport = session
  panel.hideFooter = true
  panel.compact = true
  panel.strings = {
    label: 'nostr.watch',
    title: 'sign in',
    lede,
  }
  panel.motion = document.documentElement.dataset.motion === 'off' ? 'none' : 'auto'
  return panel
}
