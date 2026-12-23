<script lang="ts">
  import { icons } from './icons.ts'
  let { name }: { name: keyof typeof icons } = $props()
</script>

<svg aria-hidden="true" viewBox="0 0 24 24"><path d={icons[name]} /></svg>
