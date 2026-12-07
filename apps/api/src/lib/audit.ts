import type { Db } from "../db/client";
import { auditLog } from "../db/schema";

export interface AuditEntry {
  actorId: string;
  action: string;
  entity: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
}

/**
 * The audit row as a query, to be put in the SAME db.batch() as the change it
 * describes. D1 runs a batch as one transaction, so a change can never land
 * without its audit row, or the other way round.
 */
export function auditQuery(db: Db, e: AuditEntry) {
  return db.insert(auditLog).values({
    actorId: e.actorId,
    action: e.action,
    entity: e.entity,
    entityId: e.entityId,
    beforeJson: e.before === undefined ? null : JSON.stringify(e.before),
    afterJson: e.after === undefined ? null : JSON.stringify(e.after),
  });
}
