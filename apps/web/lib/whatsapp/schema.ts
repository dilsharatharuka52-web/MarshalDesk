import { z } from "zod";

/**
 * The subset of Meta's WhatsApp webhook payload the app acts on. Unknown fields
 * are ignored, so a new WhatsApp field can't break parsing.
 */
const textSchema = z.object({
  body: z.string(),
});

const statusSchema = z.object({
  id: z.string().min(1),
  status: z.string().min(1),
  recipient_id: z.string().optional(),
  timestamp: z.string().optional(),
});

const messageSchema = z.object({
  from: z.string().min(1),
  id: z.string().min(1),
  timestamp: z.string().optional(),
  type: z.string().min(1),
  text: textSchema.optional(),
});

const changeValueSchema = z.object({
  metadata: z.object({
    phone_number_id: z.string().min(1),
    display_phone_number: z.string().optional(),
  }),
  contacts: z
    .array(
      z.object({
        wa_id: z.string().min(1),
        profile: z.object({ name: z.string() }).partial().optional(),
      }),
    )
    .optional(),
  messages: z.array(messageSchema).optional(),
  statuses: z.array(statusSchema).optional(),
});

const changeSchema = z.object({
  field: z.string(),
  value: changeValueSchema,
});

export const whatsAppWebhookSchema = z.object({
  object: z.string(),
  entry: z.array(
    z.object({
      id: z.string(),
      changes: z.array(changeSchema),
    }),
  ),
});

export type WhatsAppWebhookPayload = z.infer<typeof whatsAppWebhookSchema>;

export type InboundWhatsAppText = {
  /** The receiving business number, which resolves to exactly one workspace. */
  phoneNumberId: string;
  /** The sender's WhatsApp id (their phone number in international form). */
  waId: string;
  /** WhatsApp's message id, used to dedupe webhook retries. */
  messageId: string;
  body: string;
};

export type InboundWhatsAppStatus = {
  phoneNumberId: string;
  /** The id of the outbound message the receipt is for. */
  messageId: string;
  status: "sent" | "delivered" | "read" | "failed";
};

const DELIVERY_STATUSES: ReadonlySet<string> = new Set([
  "sent",
  "delivered",
  "read",
  "failed",
]);

/** Pulls delivery receipts out of a webhook payload, dropping unknown statuses. */
export function extractStatusUpdates(
  payload: WhatsAppWebhookPayload,
): InboundWhatsAppStatus[] {
  if (payload.object !== "whatsapp_business_account") return [];
  const updates: InboundWhatsAppStatus[] = [];
  for (const entry of payload.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") continue;
      const { metadata, statuses } = change.value;
      for (const status of statuses ?? []) {
        if (!DELIVERY_STATUSES.has(status.status)) continue;
        updates.push({
          phoneNumberId: metadata.phone_number_id,
          messageId: status.id,
          status: status.status as InboundWhatsAppStatus["status"],
        });
      }
    }
  }
  return updates;
}

/**
 * Pulls inbound text messages out of a webhook payload. Only `text` messages are
 * handled in this channel for now; media and reactions are ignored.
 */
export function extractInboundTexts(
  payload: WhatsAppWebhookPayload,
): InboundWhatsAppText[] {
  if (payload.object !== "whatsapp_business_account") return [];
  const inbound: InboundWhatsAppText[] = [];
  for (const entry of payload.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") continue;
      const { metadata, messages } = change.value;
      for (const message of messages ?? []) {
        if (message.type !== "text") continue;
        const body = message.text?.body.trim();
        if (!body) continue;
        inbound.push({
          phoneNumberId: metadata.phone_number_id,
          waId: message.from,
          messageId: message.id,
          body,
        });
      }
    }
  }
  return inbound;
}
