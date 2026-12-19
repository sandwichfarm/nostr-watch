// The status bar's "via …" names the source that serves: the first healthy one in the visitor's order, whatever
// order the build rendered the dots in.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { prefs } from '../../prefs/index.ts'
import { _resetShared } from '../../prefs/store.ts'
import { _resetHealthLog, healthLog } from '../../sources/health-log.ts'
import { installPrefsSegments } from './statusbar-prefs.ts'

let off = () => {}
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  _resetShared()
  _resetHealthLog()
  document.body.innerHTML = `<footer><button class="src-seg"><i class="dot" data-src="nip66"></i><i class="dot" data-src="rest"></i><i class="dot" data-src="cvm"></i><span class="src-name" data-snapshot-via="snapshot via api">…</span></button></footer>`
  off = installPrefsSegments(document.querySelector('footer')!)
})
afterEach(() => off())
const via = () => document.querySelector('.src-name')!.textContent

it('follows the order, the health and the switches, down to the snapshot', () => {
  expect(via()).toBe('via api')
  healthLog().fail('rest', 'rest: HTTP 502')
  expect(via()).toBe('via cvm')
  healthLog().fail('cvm', 'cvm: timeout')
  expect(via()).toBe('via nip-66')
  prefs().set('sources.enabled', ['rest', 'cvm'])
  expect(via()).toBe('snapshot via api')
  prefs().reset()
  prefs().set('sources.order', ['nip66', 'rest', 'cvm'])
  expect(via()).toBe('via nip-66')
})
