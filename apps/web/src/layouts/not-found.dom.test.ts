import { beforeEach, describe, expect, it, vi } from 'vitest'
import { chooseView } from './not-found.ts'

const page = (attrs = '') =>
  (document.body.innerHTML = `<div data-nf ${attrs}><div data-nf-live></div>
    <div class="notfound"><a data-try-relay href="/relays/_/">try</a></div></div>`)
const root = () => document.querySelector<HTMLElement>('[data-nf]')!

describe('chooseView', () => {
  const go = vi.fn()
  beforeEach(() => go.mockReset())

  it('looks a relay address up, once', () => {
    page()
    chooseView(document, '/relays/wss/new.example/', go)
    expect(root().dataset.nf).toBe('relay')
    expect(document.querySelectorAll('[data-fallback-live]')).toHaveLength(1)
    root().dataset.nf = '404' // the lookup found nothing: a second run must not start it over
    chooseView(document, '/relays/wss/new.example/', go)
    expect(root().dataset.nf).toBe('404')
  })
  it('says 404 for anything else, with the relay guess', () => {
    page()
    chooseView(document, '/nos.lol/', go)
    expect(root().dataset.nf).toBe('404')
    expect(document.querySelector('[data-fallback-live]')).toBeNull()
    expect(document.querySelector('a')!.getAttribute('href')).toBe('/relays/_/?url=wss%3A%2F%2Fnos.lol%2F')
  })
  it('always looks up on /relays/_/, and leaves for an old note link', () => {
    page('data-nf-lookup')
    chooseView(document, '/relays/_/', go)
    expect(root().dataset.nf).toBe('relay')
    page()
    chooseView(document, `/note/${'a'.repeat(64)}/`, go)
    expect(go).toHaveBeenCalledWith(`https://njump.me/${'a'.repeat(64)}`)
    expect(root().dataset.nf).toBe('')
  })
})
