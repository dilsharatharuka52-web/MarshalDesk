import "server-only";
import {
  findChannelConnectionForWorkspace,
  getConversationChannelTarget,
  getMessagesByIds,
  setMessageExternalId,
} from "@marshaldesk/db";
import { decryptSecret } from "./crypto";
import { graphVersion } from "./graph";

// WhatsApp rejects a text message longer than this; longer replies are split.
const MAX_TEXT_LENGTH = 4096;
const SEND_TIMEOUT_MS = 15_000;

type SendTextInput = {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  body: string;
};

type GraphSendResponse = {
  messages?: Array<{ id?: string }>;
  error?: { message?: string };
};

/**
 * Posts one text message to the Cloud API. The token goes in the Authorization
 * header, not the URL, so it can't leak into request logs. Returns the message
 * id WhatsApp assigned.
 */
export async function sendWhatsAppText(
  input: SendTextInput,
): Promise<string | null> {
  const url = `https://graph.facebook.com/${graphVersion()}/${encodeURIComponent(input.phoneNumberId)}/messages`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: input.to,
      type: "text",
      text: { preview_url: false, body: input.body },
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => ({}))) as GraphSendResponse;
  if (!response.ok || body.error) {
    const detail = body.error?.message ?? `status ${response.status}`;
    throw new Error(`WhatsApp send failed: ${detail}`);
  }
  return body.messages?.[0]?.id ?? null;
}

/** Splits on the last newline before the limit, else hard-cuts. */
function splitText(body: string): string[] {
  if (body.length <= MAX_TEXT_LENGTH) return [body];
  const parts: string[] = [];
  let rest = body;
  while (rest.length > MAX_TEXT_LENGTH) {
    const newline = rest.lastIndexOf("\n", MAX_TEXT_LENGTH);
    const cut = newline > 0 ? newline : MAX_TEXT_LENGTH;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n+/, "");
  }
  if (rest) parts.push(rest);
  return parts;
}

/**
 * Delivers the agent's and owner's messages for a conversation over WhatsApp.
 * Widget conversations, inbound-only ids, and system events are ignored. The
 * write already happened, so failures only log: they must never roll it back or
 * take down the agent turn.
 */
export async function dispatchWhatsAppReply(
  workspaceId: string,
  conversationId: string,
  messageIds: readonly string[],
): Promise<void> {
  try {
    const target = await getConversationChannelTarget(
      workspaceId,
      conversationId,
    );
    if (!target || target.channel !== "whatsapp" || !target.externalId) return;

    const messages = await getMessagesByIds(
      workspaceId,
      conversationId,
      messageIds,
    );
    const outgoing = messages.filter(
      (message) =>
        (message.author === "agent" || message.author === "member") &&
        message.body.trim() !== "",
    );
    if (outgoing.length === 0) return;

    const connection = await findChannelConnectionForWorkspace(workspaceId);
    if (!connection || connection.provider !== "whatsapp_cloud") {
      console.warn(
        `[whatsapp] no connection on workspace ${workspaceId} to deliver a reply`,
      );
      return;
    }

    const accessToken = decryptSecret(connection.accessToken);
    for (const message of outgoing) {
      let firstId: string | null = null;
      for (const part of splitText(message.body)) {
        const id = await sendWhatsAppText({
          phoneNumberId: connection.externalId,
          accessToken,
          to: target.externalId,
          body: part,
        });
        firstId ??= id;
      }
      if (firstId) {
        await setMessageExternalId(workspaceId, message.id, firstId);
      }
    }
  } catch (error) {
    console.error(
      `[whatsapp] delivering a reply for conversation ${conversationId} failed:`,
      error instanceof Error ? error.message : error,
    );
  }
}
