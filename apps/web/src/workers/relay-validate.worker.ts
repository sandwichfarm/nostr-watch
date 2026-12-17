/// <reference lib="webworker" />
/**
 * NIP-11 schema validation worker (lazy). Uses the repo's own
 * @nostrwatch/schemata-js-ajv so validation matches every other nostr.watch
 * tool. Input is a parsed JSON object; output is a ValidationView.
 */
import { validateNip11 } from '@nostrwatch/schemata-js-ajv'
import { toValidationView } from '../islands/relay/relay-models'

const ctx = self as unknown as DedicatedWorkerGlobalScope

ctx.onmessage = (e: MessageEvent<{ id: number; doc: unknown }>) => {
  const { id, doc } = e.data ?? ({} as { id: number; doc: unknown })
  try {
    const view =
      doc && typeof doc === 'object' && !Array.isArray(doc)
        ? toValidationView(validateNip11(doc) as never)
        : {
            valid: false,
            issues: [{ pointer: '', message: 'document is not a JSON object', level: 'error' as const }],
          }
    ctx.postMessage({ id, view })
  } catch (err) {
    ctx.postMessage({
      id,
      view: {
        valid: false,
        issues: [
          { pointer: '', message: err instanceof Error ? err.message : 'validation failed', level: 'error' },
        ],
      },
    })
  }
}
