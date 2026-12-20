import "server-only";
import {
  addVisitorMessage,
  findChannelConnectionByExternalId,
  findOrCreateWhatsAppVisitor,
  getWidgetSettings,
  hasKnowledge,
  hasMessageWithExternalId,
  isDuplicateMessageError,
  setMessageDeliveryStatus,
  type StoredVisitorDetails,
} from "@marshaldesk/db";
import {
  DEFAULT_GREETING,
  initialConversationState,
} from "@marshaldesk/shared";
import { runAgentTurn, type AgentTurnRequest } from "@/lib/agent/run-turn";
import { publishSavedChange } from "@/lib/orpc/handlers/realtime";
import type { InboundWhatsAppStatus, InboundWhatsAppText } from "./schema";

/**
 * WhatsApp reports no browser details. Location, device and language stay
 * unknown; the phone id in `externalId` is the identity the dashboard shows.
 */
function whatsAppVisitorDetails(): StoredVisitorDetails {
  return {
    countryCode: null,
    city: null,
    timezone: null,
    language: null,
    device: "mobile",
    browser: null,
    os: null,
    page: null,
    referrer: null,
  };
}

export type InboundResult = {
  /** The agent turn to run once the webhook has been acknowledged, if any. */
  turn: AgentTurnRequest | null;
  /** Why nothing more will happen, for logging only. */
  skipped: "unconnected_number" | "duplicate" | "unknown_workspace" | null;
};

/**
 * Saves one inbound WhatsApp message as a visitor message, creating the visitor
 * and conversation on first contact. Idempotent: a replayed webhook whose
 * message id was already saved is skipped without starting another agent turn.
 */
export async function saveInboundWhatsAppMessage(
  message: InboundWhatsAppText,
): Promise<InboundResult> {
  const connection = await findChannelConnectionByExternalId(
    message.phoneNumberId,
  );
  if (!connection) {
    console.warn(
      `[whatsapp] webhook for unconnected number ${message.phoneNumberId}`,
    );
    return { turn: null, skipped: "unconnected_number" };
  }
  const { workspaceId } = connection;

  if (await hasMessageWithExternalId(workspaceId, message.messageId)) {
    return { turn: null, skipped: "duplicate" };
  }
  const settings = await getWidgetSettings(workspaceId);
  if (!settings) {
    console.warn(
      `[whatsapp] connection points at missing workspace ${workspaceId}`,
    );
    return { turn: null, skipped: "unknown_workspace" };
  }

  const agentEnabled = await hasKnowledge(workspaceId);
  const visitor = await findOrCreateWhatsAppVisitor(workspaceId, {
    externalId: message.waId,
    details: whatsAppVisitorDetails(),
  });

  let write;
  try {
    write = await addVisitorMessage(workspaceId, visitor.id, {
      body: message.body,
      externalId: message.messageId,
      newConversation: {
        ...initialConversationState(agentEnabled),
        greeting: settings.greeting ?? DEFAULT_GREETING,
        channel: "whatsapp",
      },
    });
  } catch (error) {
    if (isDuplicateMessageError(error)) {
      return { turn: null, skipped: "duplicate" };
    }
    throw error;
  }

  await publishSavedChange({
    workspaceId,
    conversationId: write.conversationId,
    messageIds: write.messageIds,
    stateChanged: write.changed,
  });

  return {
    turn: write.visitorMessageId
      ? {
          workspaceId,
          conversationId: write.conversationId,
          visitorMessageId: write.visitorMessageId,
        }
      : null,
    skipped: null,
  };
}

/**
 * Applies delivery receipts to the outbound messages they refer to. Each receipt
 * is resolved to its workspace through the receiving number, so a status can
 * only ever touch the message in its own tenant.
 */
export async function saveWhatsAppStatuses(
  statuses: readonly InboundWhatsAppStatus[],
): Promise<void> {
  for (const status of statuses) {
    const connection = await findChannelConnectionByExternalId(
      status.phoneNumberId,
    );
    if (!connection) continue;
    try {
      await setMessageDeliveryStatus(
        connection.workspaceId,
        status.messageId,
        status.status,
      );
    } catch (error) {
      console.error(
        `[whatsapp] failed to save delivery status for ${status.messageId}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
}

/** Runs the collected agent turns after the webhook response has been sent. */
export async function runInboundTurns(
  turns: readonly AgentTurnRequest[],
): Promise<void> {
  if (turns.length === 0) return;
  const results = await Promise.allSettled(
    turns.map((turn) => runAgentTurn(turn)),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("[whatsapp] agent turn failed:", result.reason);
    }
  }
}
