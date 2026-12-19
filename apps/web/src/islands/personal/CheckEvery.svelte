<script lang="ts">
  import { EVERY_PRESETS, formatEvery, parseEvery } from '../../local/every.ts'
  import { prefs } from '../../prefs/store.ts'

  const RANGE = '10m to 30d, for example 90m, 6h or 1d 12h'
  const id = $props.id()
  const read = () => prefs().get('local.every') as number
  const preset = (n: number) => (EVERY_PRESETS as readonly number[]).includes(n)
  let every = $state(read())
  let custom = $state(!preset(read()))
  let typed = $state(formatEvery(read()))
  let invalid = $state(false)

  $effect(() =>
    prefs().subscribe((_, keys) => {
      if (!keys.includes('local.every')) return
      every = read()
      typed = formatEvery(every)
      invalid = false
      custom = !preset(every)
    }),
  )

  function choose(minutes: number) {
    custom = invalid = false
    typed = formatEvery(minutes)
    prefs().set('local.every', minutes)
  }
  function save(event: SubmitEvent) {
    event.preventDefault()
    const minutes = parseEvery(typed)
    invalid = minutes === null
    if (minutes === null) return
    prefs().set('local.every', minutes)
    typed = formatEvery(minutes)
  }
</script>

<div class="every">
  <div class="seg-ctl" role="group" aria-label="check each relay every">
    {#each EVERY_PRESETS as minutes (minutes)}
      <button type="button" aria-pressed={!custom && every === minutes} onclick={() => choose(minutes)}
        >{formatEvery(minutes)}</button
      >
    {/each}
    <button type="button" aria-pressed={custom} onclick={() => (custom = true)}>custom</button>
  </div>
  {#if custom}
    <form onsubmit={save}>
      <input
        class="in"
        type="text"
        aria-label="custom check frequency"
        aria-invalid={invalid}
        aria-describedby={`${id}-hint`}
        maxlength="40"
        autocomplete="off"
        spellcheck="false"
        bind:value={typed}
        oninput={() => (invalid = false)}
      />
      <button class="btn" disabled={parseEvery(typed) === every}>set</button>
    </form>
    <p id={`${id}-hint`} class:warn-text={invalid} role={invalid ? 'alert' : undefined}>{RANGE}</p>
  {/if}
</div>

<style>
  .every {
    display: grid;
    gap: 6px;
    justify-items: start;
  }
  form {
    display: flex;
    gap: 6px;
  }
  .in {
    width: 130px;
    min-width: 0;
  }
  p {
    margin: 0;
    font-size: 12px;
    color: var(--muted);
  }
  p.warn-text {
    color: var(--warn-text);
  }
  @media (pointer: coarse) {
    .seg-ctl button,
    .btn,
    .in {
      min-height: 44px;
    }
  }
</style>
