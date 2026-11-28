import { db } from "@/db";
import { auditLogs } from "@/db/schema";

type AuditInput = {
  action: string;
  shopId?: string | null;
  userId?: string | null;
  entity?: string | null;
  entityId?: string | null;
  ip?: string | null;
};

/**
 * Trace une action sensible. Ne lève jamais : une panne d'audit ne doit pas
 * casser un parcours utilisateur, mais elle est visible dans les logs serveur.
 */
export async function logAudit(input: AuditInput): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      action: input.action,
      shopId: input.shopId ?? null,
      userId: input.userId ?? null,
      entity: input.entity ?? null,
      entityId: input.entityId ?? null,
      ip: input.ip ?? null,
    });
  } catch (error) {
    console.error("Audit non enregistré", input.action, error);
  }
}
