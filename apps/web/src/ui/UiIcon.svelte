<script lang="ts" module>
  // UI icons for islands (mockups js/core.js › icon): 16-unit stroked paths in currentColor. Icon.astro is the
  // static twin for server-rendered pages.
  export const ICON_PATHS = {
    search: 'M7 12a5 5 0 1 1 0-10 5 5 0 0 1 0 10Zm4-1 4 4',
    x: 'M4 4l8 8M12 4l-8 8',
    filter: 'M2 3h12L9.5 8.5V13l-3-1.5v-3Z',
    cols: 'M2 3h12v10H2zM6.5 3v10m3-10v10',
    share: 'M11 5 5 8l6 3M12 3.5a1.5 1.5 0 1 0 0 .01M12 12.5a1.5 1.5 0 1 0 0 .01M4 8a1.5 1.5 0 1 0 0 .01',
    pause: 'M5 3v10m6-10v10',
    play: 'M5 3l8 5-8 5Z',
    copy: 'M5 5h8v8H5zM3 11V3h8',
    plus: 'M8 3v10M3 8h10',
    lists: 'M2 4h1.5M6 4h8M2 8h1.5M6 8h8M2 12h1.5M6 12h8',
    favorite: 'M8 1.5 10 5.7 14.5 6.3 11.2 9.5 12 14 8 11.9 4 14 4.8 9.5 1.5 6.3 6 5.7Z',
    check: 'M3 8.5 6.5 12 13 4',
    up: 'M8 13.5V3M4.5 6.5 8 3l3.5 3.5',
    down: 'M8 2.5V13M4.5 9.5 8 13l3.5-3.5',
    /** move to the top: an up arrow under a bar at its apex */
    top: 'M3 2.5h10M8 14V5M4.5 8.5 8 5l3.5 3.5',
    /** move to the bottom: a down arrow over a bar at its apex */
    bottom: 'M3 13.5h10M8 2v9M4.5 7.5 8 11l3.5-3.5',
    grip: 'M6 3.5h.01M10 3.5h.01M6 8h.01M10 8h.01M6 12.5h.01M10 12.5h.01',
    image: 'M2 3h12v10H2zM2 11l4-4 3 3 2-2 3 3M10.5 6a.5.5 0 1 0 0 .01',
  } as const
  export type IconName = keyof typeof ICON_PATHS
</script>

<script lang="ts">
  let { name }: { name: IconName } = $props()
</script>

<svg
  viewBox="0 0 16 16"
  class="ui-icon"
  aria-hidden="true"
  fill="none"
  stroke="currentColor"
  stroke-width="1.4"
  stroke-linecap="square"><path d={ICON_PATHS[name]}></path></svg
>
