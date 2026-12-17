<script lang="ts">
  // The relay's identicon (mockups js/core.js › identicon): a mirrored 5×5 canvas in the relay's own colour,
  // so the marker and the name agree. Generated locally; never a remote image.
  import { identiconCells, relayTintColor } from '../domain/pastel'

  let { url, cls = 'ident' }: { url: string; cls?: string } = $props()

  function paint(canvas: HTMLCanvasElement, seed: string) {
    const draw = (s: string) => {
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const scheme = document.documentElement.dataset.scheme === 'light' ? 'light' : 'dark'
      ctx.clearRect(0, 0, 5, 5)
      ctx.fillStyle = relayTintColor(s, scheme)
      for (const [x, y] of identiconCells(s)) ctx.fillRect(x, y, 1, 1)
    }
    draw(seed)
    return { update: draw }
  }
</script>

<canvas class={cls} width="5" height="5" aria-hidden="true" data-seed={url} use:paint={url}></canvas>
