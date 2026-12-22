<script lang="ts">
  import AuditEvidence from './AuditEvidence.svelte'
  import { MARK, duration, whyOf, type TestRow } from './audit-model'

  // One test as a line; once it has a result it opens to its evidence.
  let { row, open = false, anchor = false }: { row: TestRow; open?: boolean; anchor?: boolean } = $props()
  const why = $derived(whyOf(row))
</script>

{#snippet line()}
  <span class="mark" aria-hidden="true">{MARK[row.state]}</span>
  <span class="name"
    ><span class="sr-only"
      >{row.state === 'wait' ? 'waiting' : row.state === 'now' ? 'running' : row.state}:
    </span>{row.does}{#if why}<span class="why">{why}</span>{/if}</span
  >
  <code class="tid">{row.id}</code>
  <span class="ms num">{row.test?.ms != null ? duration(row.test.ms) : ''}</span>
{/snippet}

{#if row.test}
  <details class="audit-row r-{row.state}" {open} data-test={anchor ? `${row.nip}.${row.id}` : undefined}>
    <summary>{@render line()}</summary>
    <AuditEvidence {row} />
  </details>
{:else}
  <div class="audit-row r-{row.state}"><div class="line">{@render line()}</div></div>
{/if}
