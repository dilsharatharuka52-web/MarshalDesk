import * as z from "zod";

/** The connected number, as much as the dashboard may know about it. */
export const whatsappConnectionSchema = z.object({
  displayPhone: z.string().nullable(),
  wabaId: z.string().nullable(),
  connectedAt: z.string(),
});
export type WhatsAppConnection = z.infer<typeof whatsappConnectionSchema>;

/**
 * The dashboard's view of the workspace's WhatsApp integration. `appId`,
 * `configId` and `graphVersion` are public identifiers the browser needs to
 * open Meta Embedded Signup; no secret leaves the server.
 */
export const WHATSAPP_CONNECTION_MODES = ["test", "embedded", "none"] as const;
export type WhatsAppConnectionMode = (typeof WHATSAPP_CONNECTION_MODES)[number];

export const whatsappStatusSchema = z.object({
  /** Whether the server has every credential needed to connect a number. */
  configured: z.boolean(),
  /** `test`: the env test number can be connected now. `embedded`: Embedded Signup. */
  mode: z.enum(WHATSAPP_CONNECTION_MODES),
  /** The env var names the platform owner still needs to set, for a clear setup hint. */
  missing: z.array(z.string()),
  /** Whether the verify token + app secret are set, so Meta can call the webhook. */
  webhookConfigured: z.boolean(),
  /** Whether an owner can connect their own number by pasting an access token. */
  tokenConnectAvailable: z.boolean(),
  appId: z.string().nullable(),
  configId: z.string().nullable(),
  graphVersion: z.string(),
  connection: whatsappConnectionSchema.nullable(),
});
export type WhatsAppStatus = z.infer<typeof whatsappStatusSchema>;

export const whatsappTestResultSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  displayPhone: z.string().nullable(),
});
export type WhatsAppTestResult = z.infer<typeof whatsappTestResultSchema>;

/** What Meta Embedded Signup hands the browser: an OAuth code and the chosen WABA. */
export const whatsappConnectInputSchema = z.object({
  code: z.string().trim().min(1).max(4096),
  phoneNumberId: z.string().trim().min(1).max(64),
  wabaId: z.string().trim().min(1).max(64),
});
export type WhatsAppConnectInput = z.infer<typeof whatsappConnectInputSchema>;

/**
 * Manual connection: an owner pastes a Meta access token and phone number ID
 * from their own app. The WABA ID is optional and lets the server subscribe the
 * app to webhooks automatically.
 */
export const whatsappTokenConnectInputSchema = z.object({
  accessToken: z
    .string()
    .trim()
    .min(1, { error: "Paste the access token from Meta." })
    .max(4096, { error: "That access token is too long." }),
  phoneNumberId: z
    .string()
    .trim()
    .min(1, { error: "Enter the phone number ID." })
    .max(64, { error: "That phone number ID is too long." })
    .regex(/^\d+$/, { error: "The phone number ID should be digits only." }),
  wabaId: z
    .string()
    .trim()
    .max(64, { error: "That WhatsApp Business Account ID is too long." })
    .optional(),
});
export type WhatsAppTokenConnectInput = z.infer<
  typeof whatsappTokenConnectInputSchema
>;
