<script lang="ts">
  import { onMount } from 'svelte'
  import Identicon from '../../ui/Identicon.svelte'
  import { prefs } from '../../prefs/store.ts'
  import type { Person } from '../../personal/network.ts'

  let { profile, size = 22 }: { profile: Person; size?: number } = $props()
  let failed = $state('')
  let allow = $state(prefs().get('privacy.remoteImages') === true)
  onMount(() => prefs().subscribe((p) => (allow = p['privacy.remoteImages'] === true)))
</script>

<span class="avatar-wrap" style:width={`${size}px`} style:height={`${size}px`} title={profile.name}>
  {#if allow && profile.picture && profile.picture !== failed}
    <img
      src={profile.picture}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      referrerpolicy="no-referrer"
      onerror={() => (failed = profile.picture ?? '')}
    />
  {:else}
    <Identicon seed={profile.pubkey} size={size - 6} />
  {/if}
</span>

<style>
  .avatar-wrap {
    flex: none;
    display: inline-grid;
    place-items: center;
    overflow: hidden;
    border-radius: 50%;
    background: var(--surface-2);
  }
  img {
    object-fit: cover;
  }
</style>
