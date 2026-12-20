import { after } from "next/server";
import type { AgentTurnRequest } from "@/lib/agent/run-turn";
import {
  runInboundTurns,
  saveInboundWhatsAppMessage,
  saveWhatsAppStatuses,
} from "@/lib/whatsapp/handle";
import {
  extractInboundTexts,
  extractStatusUpdates,
  whatsAppWebhookSchema,
} from "@/lib/whatsapp/schema";
import { secureEquals, verifyMetaSignature } from "@/lib/whatsapp/verify";

// The agent turns start in after() and share this budget.
export const maxDuration = 300;

function acknowledged(): Response {
  return new Response("EVENT_RECEIVED", { status: 200 });
}

/**
 * Meta's webhook verification handshake: echo `hub.challenge` back only when
 * the shared verify token matches.
 */
export async function GET(request: Request): Promise<Response> {
  const expected = process.env["WHATSAPP_VERIFY_TOKEN"];
  if (!expected) {
    console.error("[whatsapp] WHATSAPP_VERIFY_TOKEN is not set");
    return new Response("Not configured", { status: 503 });
  }
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode !== "subscribe" || !token || !challenge) {
    return new Response("Forbidden", { status: 403 });
  }
  if (!secureEquals(token, expected)) {
    return new Response("Forbidden", { status: 403 });
  }
  return new Response(challenge, {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

/**
 * Inbound messages. The raw body is signature-checked before parsing, each
 * message is saved synchronously (so a 5xx makes Meta retry), and the agent
 * runs in `after()` so the acknowledgement is fast. Replays are deduped by
 * WhatsApp's message id.
 */
export async function POST(request: Request): Promise<Response> {
  const appSecret = process.env["WHATSAPP_APP_SECRET"];
  if (!appSecret) {
    console.error("[whatsapp] WHATSAPP_APP_SECRET is not set");
    return new Response("Not configured", { status: 503 });
  }

  const rawBody = await request.text();
  if (
    !verifyMetaSignature(
      rawBody,
      request.headers.get("x-hub-signature-256"),
      appSecret,
    )
  ) {
    return new Response("Invalid signature", { status: 401 });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const parsed = whatsAppWebhookSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return new Response("Bad request", { status: 400 });
  }

  const inbound = extractInboundTexts(parsed.data);
  const statuses = extractStatusUpdates(parsed.data);
  if (inbound.length === 0 && statuses.length === 0) {
    return acknowledged();
  }

  const turns: AgentTurnRequest[] = [];
  let failed = false;
  for (const message of inbound) {
    try {
      const result = await saveInboundWhatsAppMessage(message);
      if (result.turn) turns.push(result.turn);
    } catch (error) {
      // Ask Meta to resend the batch; already-saved messages dedupe on retry.
      failed = true;
      console.error(
        `[whatsapp] failed to save message ${message.messageId}:`,
        error,
      );
    }
  }

  if (turns.length > 0) {
    after(() => runInboundTurns(turns));
  }

  if (statuses.length > 0) {
    await saveWhatsAppStatuses(statuses);
  }

  return failed ? new Response("Retry", { status: 500 }) : acknowledged();
}
