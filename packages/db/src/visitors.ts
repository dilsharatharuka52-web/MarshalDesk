import { randomBytes } from "node:crypto";
import type { ChannelValue } from "./channels";
import { getDb } from "./client";
import { isUniqueViolation } from "./errors";

/** Visitor details as stored in `visitors.details`; `visitCount` lives in its own column. */
export type StoredVisitorDetails = {
  countryCode: string | null;
  city: string | null;
  timezone: string | null;
  language: string | null;
  device: "desktop" | "mobile" | "tablet";
  browser: string | null;
  os: string | null;
  page: string | null;
  referrer: string | null;
};

/** The details the widget reports again on every visit. */
export type VisitDetailsUpdate = Pick<
  StoredVisitorDetails,
  "timezone" | "language" | "page" | "referrer"
>;

export type VisitorRecord = {
  id: string;
  workspaceId: string;
  channel: ChannelValue;
  /** The provider's id for the visitor: the WhatsApp id on WhatsApp, null on the widget. */
  externalId: string | null;
  tokenHash: string;
  /** Raw jsonb; parse it with `visitorDetailsSchema` before use. */
  details: unknown;
  visitCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
};

export const visitorFields = [
  "id",
  "workspaceId",
  "channel",
  "externalId",
  "tokenHash",
  "details",
  "visitCount",
  "firstSeenAt",
  "lastSeenAt",
] as const;

export type VisitorRow = {
  id: string;
  workspaceId: string;
  channel: ChannelValue;
  externalId: string | null;
  tokenHash: string;
  details: unknown;
  visitCount: number;
  firstSeenAt: { toString(): string };
  lastSeenAt: { toString(): string };
};

export function toVisitorRecord(row: VisitorRow): VisitorRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    channel: row.channel,
    externalId: row.externalId,
    tokenHash: row.tokenHash,
    details: row.details,
    visitCount: row.visitCount,
    firstSeenAt: row.firstSeenAt.toString(),
    lastSeenAt: row.lastSeenAt.toString(),
  };
}

export async function createVisitor(
  workspaceId: string,
  input: {
    tokenHash: string;
    details: StoredVisitorDetails;
    channel?: ChannelValue;
    externalId?: string | null;
  },
): Promise<VisitorRecord> {
  const row = await getDb()
    .orm.public.Visitor.select(...visitorFields)
    .create({
      workspaceId,
      tokenHash: input.tokenHash,
      details: input.details,
      ...(input.channel ? { channel: input.channel } : {}),
      ...(input.externalId !== undefined
        ? { externalId: input.externalId }
        : {}),
    });
  return toVisitorRecord(row);
}

export async function findVisitor(
  workspaceId: string,
  visitorId: string,
): Promise<VisitorRecord | null> {
  const row = await getDb()
    .orm.public.Visitor.select(...visitorFields)
    .where({ id: visitorId, workspaceId })
    .first();
  return row ? toVisitorRecord(row) : null;
}

export async function findVisitorByExternalId(
  workspaceId: string,
  channel: ChannelValue,
  externalId: string,
): Promise<VisitorRecord | null> {
  const row = await getDb()
    .orm.public.Visitor.select(...visitorFields)
    .where({ workspaceId, channel, externalId })
    .first();
  return row ? toVisitorRecord(row) : null;
}

// Prisma suffixes index names with a hash that changes with the index.
const EXTERNAL_VISITOR_INDEX = {
  prefix: "visitors_workspace_id_channel_external_id",
};

/** A random hash no token can match, so an external visitor can never present one. */
function unmatchedTokenHash(): string {
  return randomBytes(32).toString("hex");
}

/**
 * Finds the visitor behind a WhatsApp id, creating them on first contact. Two
 * messages from a new contact can arrive at once; the loser retries and finds
 * the winner's row.
 */
export async function findOrCreateWhatsAppVisitor(
  workspaceId: string,
  input: { externalId: string; details: StoredVisitorDetails },
): Promise<VisitorRecord> {
  const existing = await findVisitorByExternalId(
    workspaceId,
    "whatsapp",
    input.externalId,
  );
  if (existing) return existing;
  try {
    return await createVisitor(workspaceId, {
      tokenHash: unmatchedTokenHash(),
      details: input.details,
      channel: "whatsapp",
      externalId: input.externalId,
    });
  } catch (error) {
    if (isUniqueViolation(error, EXTERNAL_VISITOR_INDEX)) {
      const winner = await findVisitorByExternalId(
        workspaceId,
        "whatsapp",
        input.externalId,
      );
      if (winner) return winner;
    }
    throw error;
  }
}

/** Counts a returning visit and refreshes the details the widget reports each time. */
export async function recordVisit(
  workspaceId: string,
  visitorId: string,
  update: VisitDetailsUpdate,
): Promise<boolean> {
  const db = getDb();
  const plan = db.raw.sql`
    UPDATE visitors
    SET last_seen_at = now(),
        visit_count = visit_count + 1,
        details = details || ${JSON.stringify(update)}::jsonb
    WHERE id = ${visitorId}::uuid AND workspace_id = ${workspaceId}::uuid
    RETURNING id`
    .returnsRow({ id: "pg/uuid@1" })
    .build();
  const rows = await db.runtime().query(plan);
  return rows.length > 0;
}
