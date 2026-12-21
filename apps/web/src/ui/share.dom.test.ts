import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import ShareButton from './ShareButton.svelte'
import { shareLink } from './share.ts'

const URL_ = 'https://nostr.watch/relays/?q=damus&sort=open%3Aasc'

const setClipboard = (writeText: (t: string) => Promise<void>) =>
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
const setShare = (share?: (d: ShareData) => Promise<void>) =>
  Object.defineProperty(navigator, 'share', { value: share, configurable: true })
const setCoarse = (coarse: boolean) =>
  (window.matchMedia = vi
    .fn()
    .mockImplementation((q: string) => ({ matches: coarse && q.includes('coarse') })))

afterEach(() => {
  setShare(undefined)
  setCoarse(false)
  vi.useRealTimers()
})

describe('shareLink', () => {
  it('copies on a desktop, even where a share sheet exists', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const share = vi.fn()
    setClipboard(writeText)
    setShare(share)
    setCoarse(false)
    expect(await shareLink(URL_)).toBe('copied')
    expect(writeText).toHaveBeenCalledWith(URL_)
    expect(share).not.toHaveBeenCalled()
  })
  it('opens the share sheet on a touch device, and treats dismissing it as no outcome', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    setShare(share)
    setCoarse(true)
    expect(await shareLink(URL_, 'relays')).toBe('shared')
    expect(share).toHaveBeenCalledWith({ url: URL_, title: 'relays' })
    share.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'AbortError' }))
    expect(await shareLink(URL_)).toBe('cancelled')
  })
  it('falls back to the clipboard when the sheet refuses', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    setClipboard(writeText)
    setShare(vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' })))
    setCoarse(true)
    expect(await shareLink(URL_)).toBe('copied')
  })
  it('fails without a link', async () => {
    expect(await shareLink('')).toBe('failed')
  })
})

describe('ShareButton', () => {
  it('says the link was copied, shows it, then settles back', async () => {
    setClipboard(vi.fn().mockResolvedValue(undefined))
    render(ShareButton, { link: () => URL_, label: 'share link to this view' })
    const btn = screen.getByRole('button', { name: 'share link to this view' })
    await fireEvent.click(btn)
    await waitFor(() => expect(screen.getByText('Link copied')).toBeTruthy())
    expect(screen.getByText(URL_.replace('https://', ''))).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('link copied')
    expect(btn.classList.contains('done')).toBe(true)
    await fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('Link copied')).toBeNull())
  })
  it('hands over the link, selected, when nothing could copy it', async () => {
    setClipboard(vi.fn().mockRejectedValue(new Error('denied')))
    document.execCommand = vi.fn().mockReturnValue(false)
    render(ShareButton, { link: () => URL_, label: 'copy share link' })
    await fireEvent.click(screen.getByRole('button', { name: 'copy share link' }))
    const dialog = await screen.findByRole('dialog', { name: 'copy this link' })
    const field = screen.getByRole('textbox', { name: 'link' }) as HTMLInputElement
    expect(field.value).toBe(URL_)
    expect(dialog.textContent).toMatch(/to copy/)
    await fireEvent.click(screen.getByRole('button', { name: 'close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
