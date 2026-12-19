<script lang="ts">
  let { state, label }: { state: 'online' | 'stale' | 'offline' | 'dead'; label?: string } = $props()
</script>

<span class="state {state}">{label ?? state}</span>
