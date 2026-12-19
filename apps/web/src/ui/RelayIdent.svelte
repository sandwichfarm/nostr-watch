<script lang="ts">
  // The relay's identicon (mockups js/core.js › identicon): a mirrored 5×5 canvas in the relay's own colour,
  // so the marker and the name agree. Generated locally; never a remote image.
  import { identiconCells, relayTintColor } from '../domain/pastel'

  let { url, cls = 'ident' }: { url: string; cls?: string } = $props()

  function paint(canvas: HTMLCanvasElement, seed: string) {
    let current = seed
    const draw = (s: string) => {
      current = s
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const root = document.documentElement
      const scheme = root.dataset.scheme === 'light' ? 'light' : 'dark'
      ctx.clearRect(0, 0, 5, 5)
      // preferences › relay colours off: every marker in the neutral muted colour
      ctx.fillStyle = root.hasAttribute('data-relay-colors')
        ? relayTintColor(s, scheme)
        : getComputedStyle(root).getPropertyValue('--muted').trim() || '#8d9198'
      for (const [x, y] of identiconCells(s)) ctx.fillRect(x, y, 1, 1)
    }
    draw(seed)
    const mo = new MutationObserver(() => draw(current))
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-relay-colors', 'data-scheme'],
    })
    return { update: draw, destroy: () => mo.disconnect() }
  }
</script>

<canvas class={cls} width="5" height="5" aria-hidden="true" data-seed={url} use:paint={url}></canvas>
