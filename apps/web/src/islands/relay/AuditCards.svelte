<script lang="ts">
  import AuditRow from './AuditRow.svelte'
  import { nipLabel, tally, type Counts, type SuiteView } from './audit-model'

  // Totals on top, then one card per suite.
  let { suites, counts, again }: { suites: SuiteView[]; counts: Counts; again?: (nip: number) => void } =
    $props()
  const judged = $derived(counts.pass + counts.fail)
</script>

<div class="vitals">
  <div class="tile">
    <span class="px-label">pass rate</span><span class="px-kpi"
      >{judged ? `${Math.round((counts.pass / judged) * 100)}%` : '—'}</span
    >
  </div>
  <div class="tile">
    <span class="px-label">passed</span><span class="px-kpi ok-text">{counts.pass}</span>
  </div>
  <div class="tile">
    <span class="px-label">failed</span><span class="px-kpi" class:bad-text={counts.fail}>{counts.fail}</span>
  </div>
  <div class="tile">
    <span class="px-label">skipped</span><span class="px-kpi muted">{counts.skip}</span>
  </div>
</div>
<div class="audit-cards">
  {#each suites as s (s.nip)}
    <section class="panel">
      <div class="panel-head">
        <h2 class="px-label">{nipLabel(s.nip)} · {s.title}</h2>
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
      <div class="audit-rows">
        {#each s.tests as t (t.id)}<AuditRow row={t} />{/each}
      </div>
    </section>
  {/each}
</div>
