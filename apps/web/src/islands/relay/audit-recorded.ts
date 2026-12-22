// Test helper: a run @nostrwatch/auditor really reported (fixtures/audit/run.json, a local `nak serve`, NIPs 1, 9, 11,
// 40, 42, 45 and 70), as the messages the worker posts. Tests replay it instead of made-up result shapes.
import run from '../../../fixtures/audit/run.json'
import { toTest, type AuditMessage } from './audit-model.ts'

type Recorded = { t: number; event: string; suite: string; data: unknown }
export const rawRun = run as unknown as Recorded[]

export function recorded(): AuditMessage[] {
  const out = rawRun.map(({ event, suite, data }): AuditMessage => {
    if (event === 'auditor.suite:start') return { type: 'suite:start', suite }
    if (event === 'auditor.suite.test:start') return { type: 'test:start', suite, test: String(data) }
    if (event === 'auditor.suite.test:finish') return { type: 'test:finish', suite, result: toTest(data) }
    return { type: 'suite:finish', suite, reason: (data as { reason?: string }).reason }
  })
  return [...out, { type: 'done' }]
}
