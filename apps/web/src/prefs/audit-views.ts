/** The relay audit's layouts (preference appearance.auditView). Apart from audit-model.ts: every page loads the registry. */
export const AUDIT_VIEWS = ['board', 'conversation', 'cards'] as const
export type AuditView = (typeof AUDIT_VIEWS)[number]
export const toAuditView = (v: unknown): AuditView => AUDIT_VIEWS.find((x) => x === v) ?? 'board'
