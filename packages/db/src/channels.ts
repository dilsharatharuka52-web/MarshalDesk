import { getDb } from "./client";

export type ChannelValue = "widget" | "whatsapp";
export type ChannelProviderValue = "whatsapp_cloud";

export type ChannelConnectionRecord = {
  id: string;
  workspaceId: string;
  provider: ChannelProviderValue;
  /** The provider's id for the connected number (the Meta phone number id). */
  externalId: string;
  wabaId: string | null;
  displayPhone: string | null;
  /** Encrypted at rest; decrypt only where a provider call needs it. */
  accessToken: string;
  createdAt: string;
  updatedAt: string;
};

const channelConnectionFields = [
  "id",
  "workspaceId",
  "provider",
  "externalId",
  "wabaId",
  "displayPhone",
  "accessToken",
  "createdAt",
  "updatedAt",
] as const;

type ChannelConnectionRow = {
  id: string;
  workspaceId: string;
  provider: ChannelProviderValue;
  externalId: string;
  wabaId: string | null;
  displayPhone: string | null;
  accessToken: string;
  createdAt: { toString(): string };
  updatedAt: { toString(): string };
};

function toChannelConnectionRecord(
  row: ChannelConnectionRow,
): ChannelConnectionRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    provider: row.provider,
    externalId: row.externalId,
    wabaId: row.wabaId,
    displayPhone: row.displayPhone,
    accessToken: row.accessToken,
    createdAt: row.createdAt.toString(),
    updatedAt: row.updatedAt.toString(),
  };
}

/**
 * Resolves the workspace behind an inbound provider id. `externalId` is unique,
 * so a webhook for one number can only ever reach one workspace.
 */
export async function findChannelConnectionByExternalId(
  externalId: string,
): Promise<ChannelConnectionRecord | null> {
  const row = await getDb()
    .orm.public.ChannelConnection.select(...channelConnectionFields)
    .where({ externalId })
    .first();
  return row ? toChannelConnectionRecord(row) : null;
}

/** The workspace's current connection, or `null` when it hasn't connected one. */
export async function findChannelConnectionForWorkspace(
  workspaceId: string,
): Promise<ChannelConnectionRecord | null> {
  const row = await getDb()
    .orm.public.ChannelConnection.select(...channelConnectionFields)
    .where({ workspaceId })
    .orderBy([(c) => c.createdAt.desc()])
    .first();
  return row ? toChannelConnectionRecord(row) : null;
}

export type ChannelConnectionInput = {
  provider: ChannelProviderValue;
  externalId: string;
  wabaId: string | null;
  displayPhone: string | null;
  /** Already encrypted by the caller; the data layer never sees plaintext. */
  accessToken: string;
};

/**
 * Replaces the workspace's connection in one transaction. A workspace runs one
 * number at a time, so reconnecting swaps the previous row rather than adding
 * a second. `externalId` stays globally unique, so a number can't be claimed by
 * two workspaces.
 */
export async function replaceChannelConnection(
  workspaceId: string,
  input: ChannelConnectionInput,
): Promise<ChannelConnectionRecord> {
  return getDb().transaction(async (tx) => {
    await tx.orm.public.ChannelConnection.where({ workspaceId }).deleteAll();
    const row = await tx.orm.public.ChannelConnection.select(
      ...channelConnectionFields,
    ).create({
      workspaceId,
      provider: input.provider,
      externalId: input.externalId,
      wabaId: input.wabaId,
      displayPhone: input.displayPhone,
      accessToken: input.accessToken,
    });
    return toChannelConnectionRecord(row);
  });
}

/** Removes every connection the workspace has. Idempotent. */
export async function deleteChannelConnectionsForWorkspace(
  workspaceId: string,
): Promise<void> {
  await getDb().orm.public.ChannelConnection.where({ workspaceId }).deleteAll();
}
