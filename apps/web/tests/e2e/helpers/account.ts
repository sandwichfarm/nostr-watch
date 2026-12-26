import { type Page, expect } from '@playwright/test'
import { mockApi } from './mock-api'
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  verifyEvent,
  type Event,
  type EventTemplate,
} from 'nostr-tools/pure'
import { matchFilter, type Filter } from 'nostr-tools/filter'
import { v2 as nip44 } from 'nostr-tools/nip44'

/** Disposable account and signed responses. Every relay, including the publication targets, is in-process. */
export async function accountFixture(page: Page, extraSets = 0) {
  const secret = generateSecretKey()
  const pubkey = getPublicKey(secret)
  const events: Event[] = []
  const sent: Event[] = []
  const publications = new Map<string, Event>()
  const created_at = Math.floor(Date.now() / 1000) - 120
  function record(key: Uint8Array, kind: number, tags: string[][], content = '') {
    events.push(finalizeEvent({ kind, tags, created_at, content }, key))
  }
  const peers = ['Marin', 'Leo', 'Rae', 'Ada', 'Kai', 'Maya', 'Eli', 'Ari', 'Kim', 'Sol', 'Noa', 'Max'].map(
    (name) => {
      const key = generateSecretKey()
      record(key, 0, [], JSON.stringify({ name }))
      return key
    },
  )
  const relays = [
    'garden',
    'atlas',
    'lighthouse',
    'river',
    'east',
    'orchard',
    'echo',
    'valley',
    'summit',
    'harbor',
  ].map((name) => `wss://${name}.example`)
  record(secret, 0, [], JSON.stringify({ name: 'Rowan', picture: 'https://profile.example/rowan.png' }))
  record(
    secret,
    3,
    peers.map((key) => ['p', getPublicKey(key)]),
  )
  record(secret, 10002, [
    ['r', relays[0]!],
    ['r', relays[1]!, 'read'],
    ['r', relays[2]!, 'write'],
  ])
  record(secret, 10050, [['relay', relays[5]!]])
  record(secret, 30002, [
    ['d', 'favorites'],
    ['relay', relays[3]!],
    ['relay', relays[0]!],
  ])
  record(secret, 30002, [
    ['d', 'community'],
    ['title', 'Community'],
    ['relay', relays[2]!],
  ])
  for (let i = 1; i <= extraSets; i++)
    record(secret, 30002, [
      ['d', `set-${i}`],
      ['title', `Reading group ${i}`],
      ['relay', relays[i % 10]!],
      ['relay', relays[(i + 3) % 10]!],
    ])
  peers.forEach((peer, i) => {
    record(peer, 10002, [
      ['r', relays[i % 4]!],
      ['r', relays[1]!, 'write'],
      ['r', relays[3 + (i % 7)]!, 'read'],
    ])
    record(peer, 10050, [['relay', relays[4 + (i % 3)]!]])
  })
  await page.exposeFunction('signForTest', (template: EventTemplate) => {
    const signed = finalizeEvent(template, secret)
    sent.push(signed)
    return signed
  })
  await page.addInitScript((key) => {
    const w = window as unknown as { nostr: unknown; signForTest: (event: EventTemplate) => Promise<Event> }
    w.nostr = { getPublicKey: async () => key, signEvent: (e: EventTemplate) => w.signForTest(e) }
  }, pubkey)
  await page.route('https://profile.example/**', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><path fill="#273955" d="M0 0h32v32H0z"/><path fill="#f9a449" d="M16 4a9 9 0 1 1 0 18 9 9 0 1 1 0-18"/><path fill="#5db588" d="M0 28 9 14l6 6 8-10 9 13v9H0z"/></svg>',
    }),
  )
  await mockApi(page, relays)
  await page.routeWebSocket(/^wss?:/, (ws) =>
    ws.onMessage((raw) => {
      const [op, id, ...filters] = JSON.parse(String(raw))
      if (op === 'REQ') {
        for (const e of events)
          if (filters.some((f: Filter) => matchFilter(f, e))) ws.send(JSON.stringify(['EVENT', id, e]))
        ws.send(JSON.stringify(['EOSE', id]))
      } else if (op === 'EVENT') {
        const ok = verifyEvent(id) && id.pubkey === pubkey
        if (ok && !publications.has(id.id)) {
          publications.set(id.id, id)
          events.push(id)
        }
        ws.send(JSON.stringify(['OK', id.id, ok, '']))
      }
    }),
  )
  async function signIn() {
    await page.locator('.shell-header').getByRole('button', { name: 'sign in' }).click()
    const dialog = page.getByRole('dialog', { name: 'sign in' })
    await expect(dialog.getByRole('link', { name: 'powered by sigport.dev' })).toHaveAttribute(
      'href',
      'https://sigport.dev/',
    )
    await dialog
      .getByText(/browser extension/i)
      .first()
      .click()
    await expect(page.getByRole('button', { name: 'account, Rowan' })).toBeVisible()
  }
  // The remote signer runs outside the browser. Its only signing permission here is the encrypted list.
  async function remoteSigner() {
    const methods: string[] = []
    await page.routeWebSocket(/^wss:\/\/signer\.example\//, (ws) => {
      const subscriptions = new Map<string, Filter[]>()
      ws.onMessage((raw) => {
        const [op, item, ...filters] = JSON.parse(String(raw))
        if (op === 'REQ') {
          subscriptions.set(item, filters)
          ws.send(JSON.stringify(['EOSE', item]))
        } else if (op === 'CLOSE') subscriptions.delete(item)
        else if (op === 'EVENT') {
          expect(item.kind).toBe(24133)
          expect(verifyEvent(item)).toBe(true)
          ws.send(JSON.stringify(['OK', item.id, true, '']))
          const shared = nip44.utils.getConversationKey(secret, item.pubkey)
          const { id, method, params } = JSON.parse(nip44.decrypt(item.content, shared))
          methods.push(method)
          let result: string
          switch (method) {
            case 'connect':
              result = 'ack'
              break
            case 'ping':
              result = 'pong'
              break
            case 'get_public_key':
              result = pubkey
              break
            case 'nip44_encrypt':
            case 'nip44_decrypt': {
              expect(params[0]).toBe(pubkey)
              const key = nip44.utils.getConversationKey(secret, pubkey)
              result =
                method === 'nip44_encrypt' ? nip44.encrypt(params[1], key) : nip44.decrypt(params[1], key)
              break
            }
            case 'sign_event': {
              const template = JSON.parse(params[0])
              expect(template.kind).toBe(10013)
              result = JSON.stringify(finalizeEvent(template, secret))
              break
            }
            default:
              throw new Error('unexpected signer method')
          }
          const reply = finalizeEvent(
            {
              kind: 24133,
              tags: [['p', item.pubkey]],
              created_at: Math.floor(Date.now() / 1000),
              content: nip44.encrypt(JSON.stringify({ id, result }), shared),
            },
            secret,
          )
          for (const [sub, filters] of subscriptions)
            if (filters.some((f) => matchFilter(f, reply))) ws.send(JSON.stringify(['EVENT', sub, reply]))
        }
      })
    })
    return { uri: `bunker://${pubkey}?relay=wss%3A%2F%2Fsigner.example`, methods }
  }
  const addAccountEvent = (kind: number, tags: string[][]) => record(secret, kind, tags)
  /** Serve events that were signed elsewhere, such as another account's public profile. */
  const addEvents = (signed: Event[]) => void events.push(...signed)
  return { signIn, sent, publications, pubkey, remoteSigner, addAccountEvent, addEvents }
}

/** Keep the real module, worker scheduling, protocol and timeout handling. Replace only the network socket. */
export async function probeFixture(page: Page) {
  const workers: string[] = []
  const frames: string[] = []
  page.on('worker', (worker) => {
    if (worker.url().includes('local-probe.worker')) workers.push(worker.url())
  })
  page.on('console', (message) => {
    if (message.text().startsWith('probe:')) frames.push(message.text().slice(6))
  })
  // Both the bundled module and Vite's .ts?worker_file dev URL must use the same mock.
  await page.route('**/local-probe.worker*', async (route) => {
    const response = await route.fetch()
    const mock = `
      self.WebSocket = class {
        readyState = 1
        constructor(url) {
          this.delay = [...url].reduce((n, c) => n + c.charCodeAt(0), 0) % 140
          this.url = url
          setTimeout(() => this.delay % 13 === 0 ? this.onerror?.() : this.onopen?.(), 20 + this.delay)
        }
        send(data) {
          const [op, id] = JSON.parse(data)
          console.log('probe:' + op)
          if (op === 'CLOSE') return
          const response = op === 'COUNT' ? ['COUNT', id, {count: this.delay * 127}]
            : this.delay % 7 === 0 ? ['CLOSED', id, 'auth-required: sign in'] : ['EOSE', id]
          setTimeout(() => this.onmessage?.({data: JSON.stringify(response)}), 12 + this.delay % 50)
        }
        close() { this.readyState = 3 }
      };
    `
    await route.fulfill({ response, body: mock + (await response.text()) })
  })
  return { workers, frames }
}
