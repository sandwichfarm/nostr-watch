import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { EmojiLibrary, readReaction, reactionTemplate } from './reaction-events.ts'

const now = 1800000000
const target = 'https://nostr.watch/live/'
const targets = [target, 'https://nostr.watch/live']
const targetTags = [
  ['k', 'web'],
  ['i', target],
]
const sk = generateSecretKey()
const owner = getPublicKey(sk)
const friendSk = generateSecretKey()
const friend = getPublicKey(friendSk)
const ownSet = `30030:${owner}:my:pack`
const friendSet = `30030:${friend}:favorites`
const cat = ['emoji', 'cat-party', 'https://example.com/cat.png?x=1&y=2']
const duck = ['emoji', 'duck', 'https://example.com/duck.gif']
const dog = ['emoji', 'dog', 'https://example.com/dog.svg']
const event = (kind: number, tags: string[][], content = '', created_at = now, key = sk) =>
  finalizeEvent({ kind, tags, content, created_at }, key)
const reaction = (content: string, tags = targetTags) => readReaction(event(17, tags, content), targets)

describe('external content reactions', () => {
  it('creates a NIP-25 kind 17 with the absolute web content identifier', () => {
    const template = reactionTemplate(target, { content: '🔥' }, now)
    expect(template).toEqual({ kind: 17, content: '🔥', tags: targetTags, created_at: now })
    expect(readReaction(finalizeEvent(template, sk), targets)).toEqual({ content: '🔥' })
  })

  it('supports compatible likes and dislikes', () => {
    expect(reaction('+')).toEqual({ content: '❤️' })
    expect(reaction('')).toEqual({ content: '❤️' })
    expect(reaction('-')).toEqual({ content: '👎' })
  })

  it.each(['🔥', '❤️', '❤', '🇭🇺', '🏳️‍🌈', '👩🏿‍💻', '🧑‍⚕', '1️⃣', '#⃣', '☀', '🏴‍☠️', '⚡️'])(
    'accepts one complete emoji %s',
    (content) => expect(reaction(content)).toEqual({ content }),
  )

  it.each(['hi', '1', 'A', '🔥🔥', '❤hi', ' 😀', '🙃\n', '🇭', ':cat:', '👍\u200d👍', '+❤️'])(
    'rejects arbitrary text or invalid emoji %s',
    (content) => expect(reaction(content)).toBeNull(),
  )

  it('requires both the external content kind and the exact target', () => {
    expect(readReaction(event(7, targetTags, '⭐'), targets)).toBeNull()
    expect(reaction('⭐', [['i', target]])).toBeNull()
    expect(reaction('⭐', [['k', 'web']])).toBeNull()
    expect(
      reaction('⭐', [
        ['k', '1'],
        ['i', target],
      ]),
    ).toBeNull()
    expect(
      reaction('⭐', [
        ['K', 'web'],
        ['i', target],
      ]),
    ).toBeNull()
    expect(
      reaction('⭐', [
        ['k', 'web'],
        ['I', target],
      ]),
    ).toBeNull()
    expect(
      reaction('⭐', [
        ['k', 'web'],
        ['i', `${target}other`],
      ]),
    ).toBeNull()
    expect(
      reaction('⭐', [
        ['k', 'web'],
        ['i', targets[1], 'https://nostr.watch'],
      ]),
    ).toEqual({ content: '⭐' })
  })

  it('round-trips an emoji tag and emoji-set address, preserving the original image URL', () => {
    const choice = { content: ':cat-party:', emoji: [...cat, ownSet] }
    const template = reactionTemplate(target, choice, now)
    expect(template.tags).toEqual([...targetTags, choice.emoji])
    expect(readReaction(finalizeEvent(template, sk), targets)).toEqual(choice)
    expect(reaction(':cat-party:', [...targetTags, duck, cat])).toEqual({
      content: ':cat-party:',
      emoji: cat,
    })
    expect(reaction(':cat-party:', [...targetTags, duck])).toBeNull()
    expect(reaction(':cat-party:', [...targetTags, cat, [...cat.slice(0, 2), dog[2]]])).toBeNull()
    expect(reaction(':cat-party::duck:', [...targetTags, cat, duck])).toBeNull()
    expect(reaction(':cat party:', [...targetTags, ['emoji', 'cat party', cat[2]]])).toBeNull()
  })

  it.each([
    'http://example.com/cat.png',
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    '//example.com/cat.png',
    'https://localhost/cat.png',
    'https://127.0.0.1/cat.png',
    'https://0x7f000001/cat.png',
    'https://[::1]/cat.png',
    'https://user:pass@example.com/cat.png',
    'https://example.com/"cat.png',
    'https://example.com/cat\n.png',
    'https://example.com/cat\u0000.png',
    'https://',
    `https://example.com/${'x'.repeat(2048)}`,
  ])('rejects unsafe custom emoji image URL %s', (url) => {
    expect(reaction(':cat-party:', [...targetTags, ['emoji', cat[1], url]])).toBeNull()
  })
})

describe('public NIP-51 emoji library', () => {
  it('combines inline favorites, own sets, and sets referenced by the owner', () => {
    const library = new EmojiLibrary(owner)
    expect(library.ingest(event(30030, [['d', 'favorites'], dog], '', now, friendSk))).toBe(false)
    expect(
      library.ingest(event(10030, [cat, ['a', friendSet], ['a', friendSet], ['a', '1:other:bad']])),
    ).toBe(true)
    expect(library.references()).toEqual([friendSet])
    expect(library.ingest(event(30030, [['d', 'my:pack'], cat, duck]))).toBe(true)
    expect(library.ingest(event(30030, [['d', 'favorites'], dog], '', now, friendSk))).toBe(true)
    expect(library.ingest(event(30030, [['d', 'unrelated'], cat], '', now, friendSk))).toBe(false)
    expect(library.choices()).toEqual([
      { content: ':cat-party:', emoji: [...cat, ownSet] },
      { content: ':dog:', emoji: [...dog, friendSet] },
      { content: ':duck:', emoji: [...duck, ownSet] },
    ])
  })

  it('retains the latest list and set versions, handles equal timestamps and removes dropped references', () => {
    const library = new EmojiLibrary(owner)
    const first = event(10030, [['a', friendSet], dog])
    expect(library.ingest(first)).toBe(true)
    const older = event(10030, [duck], '', now - 1)
    expect(library.ingest(older)).toBe(false)
    const variants = [event(30030, [['d', 'my:pack'], cat]), event(30030, [['d', 'my:pack'], duck])].sort(
      (a, b) => a.id.localeCompare(b.id),
    )
    expect(library.ingest(variants[1])).toBe(true)
    expect(library.ingest(variants[0])).toBe(true)
    expect(library.ingest(variants[1])).toBe(false)
    expect(library.ingest(event(30030, [['d', 'favorites'], dog], '', now, friendSk))).toBe(true)
    expect(library.ingest(event(10030, [], '', now + 1))).toBe(true)
    expect(library.references()).toEqual([])
    expect(library.choices()).toEqual([
      { content: `:${variants[0].tags[1][1]}:`, emoji: [...variants[0].tags[1], ownSet] },
    ])
    expect(library.ingest(event(30030, [['d', 'favorites'], cat], '', now + 2, friendSk))).toBe(false)
    expect(library.ingest(event(30030, [['d', 'my:pack']], '', now + 3))).toBe(true)
    expect(library.choices()).toEqual([])
  })

  it('ignores malformed and unrelated emoji records and never decodes private content', () => {
    const library = new EmojiLibrary(owner)
    expect(library.ingest(event(10030, [dog], '', now, friendSk))).toBe(false)
    expect(library.ingest(event(30030, [dog]))).toBe(false)
    expect(library.ingest(event(0, [cat]))).toBe(false)
    expect(
      library.ingest(
        event(
          10030,
          [
            ['emoji', 'bad', 'https://192.168.1.1/cat.png'],
            ['a', '30030:x:pack'],
          ],
          JSON.stringify([dog]),
        ),
      ),
    ).toBe(true)
    expect(library.ingest(event(30030, [['d', ''], duck, ['emoji', 'bad name', cat[2]]]))).toBe(true)
    expect(library.references()).toEqual([])
    expect(library.choices()).toEqual([{ content: ':duck:', emoji: [...duck, `30030:${owner}:`] }])
  })

  it('preserves ordinary large sets and distinct images with the same shortcode', () => {
    const library = new EmojiLibrary(owner)
    const tags = Array.from({ length: 700 }, (_, i) => [
      'emoji',
      `emoji_${i}`,
      `https://example.com/${i}.png`,
    ])
    expect(library.ingest(event(30030, [['d', 'my:pack'], ...tags, cat]))).toBe(true)
    expect(library.ingest(event(10030, [cat, ['emoji', cat[1], dog[2]]]))).toBe(true)
    expect(library.choices()).toHaveLength(702)
    expect(library.choices().filter((choice) => choice.content === ':cat-party:')).toHaveLength(2)
  })
})
