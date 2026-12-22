<script lang="ts">
  import { MARK, type TestRow } from './audit-model'

  // What backs one result: every check, the filters sent, the events returned and what the relay said.
  // Relay-controlled strings (capped in audit-model › toTest) are only ever text here.
  let { row }: { row: TestRow } = $props()
  const t = $derived(row.test)
</script>

{#if t}
  <div class="audit-ev">
    {#if t.checks.length}
      <div>
        <h4>checks</h4>
        <ul>
          {#each t.checks as c, i (i)}
            <li class="r-{c.outcome}">
              <span class="mark" aria-hidden="true">{MARK[c.outcome]}</span><span class="sr-only"
                >{c.outcome}:
              </span>
              {c.text}
            </li>
          {/each}
        </ul>
      </div>
    {/if}
    {#if t.filters.length}
      <div>
        <h4>{t.filters.length === 1 ? 'filter sent' : 'filters sent'}</h4>
        <pre>{t.filters.join('\n')}</pre>
      </div>
    {/if}
    {#if t.returned}
      <div>
        <h4>{t.returned} {t.returned === 1 ? 'event' : 'events'} returned</h4>
        <pre>{t.events
            .map((e) => `kind ${e.kind ?? '?'} · ${e.id.slice(0, 16)}… by ${e.pubkey.slice(0, 8)}…`)
            .join('\n')}{t.returned > t.events.length ? `\n+ ${t.returned - t.events.length} more` : ''}</pre>
      </div>
    {/if}
    {#if t.notices.length}
      <div>
        <h4>the relay said</h4>
        <pre>{t.notices.join('\n')}</pre>
      </div>
    {/if}
    <div class="audit-id">
      <h4>test</h4>
      <code>{row.id}</code>
    </div>
  </div>
{/if}
