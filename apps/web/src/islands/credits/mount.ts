import { flushSync, mount } from 'svelte'
import { profileRelays } from '../../napplets/common.ts'
import Credits from './Credits.svelte'

let modal: { show(): void } | undefined

/** Mounted once beside its button in the persistent header, so it outlives soft navigation. */
export function openCredits(button: HTMLElement): void {
  if (!modal) {
    const source = document.querySelector<HTMLElement>('[data-account-slot]')?.dataset
    const relays = profileRelays([source?.indexers, source?.live].filter(Boolean).join(','))
    const target = document.createElement('div')
    target.style.display = 'contents'
    button.after(target)
    modal = mount(Credits, { target, props: { relays } }) as { show(): void }
    flushSync() // the dialog is bound before it is shown
  }
  modal?.show()
}
