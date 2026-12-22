<script lang="ts">
  import AuditEvidence from './AuditEvidence.svelte'
  import { nipLabel, tally, whyOf, type SuiteView } from './audit-model'

  // The audit as a dialogue: what the relay should do on the left, its answer on the right.
  let { suites, running, again }: { suites: SuiteView[]; running: boolean; again?: (nip: number) => void } =
    $props()
  const ANSWER = { pass: 'yes', fail: 'no', skip: 'could not tell', now: 'asking…', wait: 'waiting' } as const
</script>

<div class="audit-talk">
  <ul class="rail" aria-label="suites">
    {#each suites as s (s.nip)}
      <li class:on={s.state === 'running' && running}>
        <span>{nipLabel(s.nip)} <span class="muted">{s.title}</span></span>
        <span class="num muted">{tally(s)}</span>
        <span class="strip" aria-hidden="true"
          >{#each s.tests as t (t.id)}<i class="r-{t.state}"></i>{/each}</span
        >
      </li>
    {/each}
  </ul>
  <div>
    {#each suites as s (s.nip)}
      <div class="audit-sh">
        <h2>{nipLabel(s.nip)}</h2>
        <span class="muted">{s.title}</span>
        <span class="end">{tally(s)}</span>
        {#if again && s.state === 'done'}
          <button
            type="button"
            class="btn xs"
            aria-label="run again {nipLabel(s.nip)}"
            onclick={() => again(s.nip)}>run again</button
          >
        {/if}
      </div>
      {#each s.tests as t (t.id)}
        <div class="turn r-{t.state}">
          <div>{t.does}<code class="tid">{t.id}</code></div>
          {#if t.test}
            <details class="answer">
              <summary
                ><b>{ANSWER[t.state]}</b><span class="why">{whyOf(t) || t.test.checks[0]?.text}</span
                ></summary
              >
              <AuditEvidence row={t} />
            </details>
          {:else}
            <div class="answer"><b>{ANSWER[t.state]}</b></div>
          {/if}
        </div>
      {/each}
    {/each}
  </div>
</div>
