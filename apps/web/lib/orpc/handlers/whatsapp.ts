import "server-only";
import {
  deleteChannelConnectionsForWorkspace,
  findChannelConnectionByExternalId,
  findChannelConnectionForWorkspace,
  replaceChannelConnection,
} from "@marshaldesk/db";
import {
  WhatsAppConnectionError,
  WhatsAppNotConfiguredError,
  type WhatsAppStatus,
} from "@marshaldesk/shared";
import { ownerProcedure } from "../procedures";
import {
  decryptSecret,
  encryptSecret,
  isEncryptionConfigured,
} from "@/lib/whatsapp/crypto";
import {
  exchangeCodeForAccessToken,
  getPhoneNumberInfo,
  graphVersion,
  listWabaPhoneNumbers,
  subscribeAppToWaba,
  type WabaPhoneNumber,
} from "@/lib/whatsapp/graph";

type EmbeddedConfig = {
  appId: string;
  configId: string;
  appSecret: string;
};

type TestNumberConfig = {
  accessToken: string;
  phoneNumberId: string;
  wabaId: string;
};

/** The env vars Embedded Signup still needs. Names only, never values. */
function missingEmbeddedConfig(): string[] {
  const missing: string[] = [];
  if (!process.env["WHATSAPP_APP_ID"]) missing.push("WHATSAPP_APP_ID");
  if (!process.env["WHATSAPP_CONFIG_ID"]) missing.push("WHATSAPP_CONFIG_ID");
  if (!process.env["WHATSAPP_APP_SECRET"]) missing.push("WHATSAPP_APP_SECRET");
  if (!process.env["WHATSAPP_VERIFY_TOKEN"])
    missing.push("WHATSAPP_VERIFY_TOKEN");
  if (!isEncryptionConfigured()) missing.push("WHATSAPP_ENCRYPTION_KEY");
  return missing;
}

/** The server credentials Embedded Signup needs, or `null` when incomplete. */
function readEmbeddedConfig(): EmbeddedConfig | null {
  const appId = process.env["WHATSAPP_APP_ID"];
  const configId = process.env["WHATSAPP_CONFIG_ID"];
  const appSecret = process.env["WHATSAPP_APP_SECRET"];
  if (missingEmbeddedConfig().length > 0 || !appId || !configId || !appSecret) {
    return null;
  }
  return { appId, configId, appSecret };
}

function readTestNumberConfig(): TestNumberConfig | null {
  const accessToken = process.env["WHATSAPP_ACCESS_TOKEN"];
  const phoneNumberId = process.env["WHATSAPP_PHONE_NUMBER_ID"];
  const wabaId = process.env["WHATSAPP_WABA_ID"];
  if (!accessToken || !phoneNumberId || !wabaId) return null;
  return { accessToken, phoneNumberId, wabaId };
}

/** What the test-number path still needs. */
function missingTestNumberConfig(): string[] {
  const missing: string[] = [];
  if (!process.env["WHATSAPP_ACCESS_TOKEN"])
    missing.push("WHATSAPP_ACCESS_TOKEN");
  if (!process.env["WHATSAPP_PHONE_NUMBER_ID"])
    missing.push("WHATSAPP_PHONE_NUMBER_ID");
  if (!process.env["WHATSAPP_WABA_ID"]) missing.push("WHATSAPP_WABA_ID");
  if (!process.env["WHATSAPP_VERIFY_TOKEN"])
    missing.push("WHATSAPP_VERIFY_TOKEN");
  if (!process.env["WHATSAPP_APP_SECRET"]) missing.push("WHATSAPP_APP_SECRET");
  if (!isEncryptionConfigured()) missing.push("WHATSAPP_ENCRYPTION_KEY");
  return missing;
}

function isWebhookConfigured(): boolean {
  return Boolean(
    process.env["WHATSAPP_VERIFY_TOKEN"] && process.env["WHATSAPP_APP_SECRET"],
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function connectionStatus(workspaceId: string): Promise<WhatsAppStatus> {
  const connection = await findChannelConnectionForWorkspace(workspaceId);
  const testMissing = missingTestNumberConfig();
  const embeddedMissing = missingEmbeddedConfig();
  const mode =
    testMissing.length === 0
      ? "test"
      : embeddedMissing.length === 0
        ? "embedded"
        : "none";
  return {
    configured: mode !== "none",
    mode,
    // When neither path is ready, the test-number vars are the next step.
    missing: mode === "none" ? testMissing : [],
    webhookConfigured: isWebhookConfigured(),
    tokenConnectAvailable: isEncryptionConfigured(),
    appId: process.env["WHATSAPP_APP_ID"] ?? null,
    configId: process.env["WHATSAPP_CONFIG_ID"] ?? null,
    graphVersion: graphVersion(),
    connection: connection
      ? {
          displayPhone: connection.displayPhone,
          wabaId: connection.wabaId,
          connectedAt: connection.createdAt,
        }
      : null,
  };
}

export const getStatus = ownerProcedure.whatsapp.getStatus.handler(
  ({ context }) => connectionStatus(context.workspaceId),
);

/**
 * Development path: binds the Meta test number from the environment to the
 * owner's workspace. It verifies the token by reading the number from Graph, so
 * a wrong token fails loudly instead of creating a dead connection.
 */
export const connectTestNumber =
  ownerProcedure.whatsapp.connectTestNumber.handler(async ({ context }) => {
    const test = readTestNumberConfig();
    if (!test || missingTestNumberConfig().length > 0) {
      throw new WhatsAppNotConfiguredError();
    }
    const { workspaceId } = context;

    let displayPhone: string | null = null;
    try {
      const info = await getPhoneNumberInfo(
        test.phoneNumberId,
        test.accessToken,
      );
      displayPhone = info.displayPhone;
    } catch (error) {
      console.error("[whatsapp] test number check failed:", errorText(error));
      throw new WhatsAppConnectionError({
        message:
          "Couldn't verify the test number. Check WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID. Meta's test tokens expire after 24 hours, so generate a fresh one if needed.",
      });
    }

    const owner = await findChannelConnectionByExternalId(test.phoneNumberId);
    if (owner && owner.workspaceId !== workspaceId) {
      throw new WhatsAppConnectionError({
        message: "This test number is already connected to another workspace.",
      });
    }

    try {
      await subscribeAppToWaba(test.wabaId, test.accessToken);
    } catch (error) {
      console.warn("[whatsapp] subscribing the app failed:", errorText(error));
    }

    try {
      await replaceChannelConnection(workspaceId, {
        provider: "whatsapp_cloud",
        externalId: test.phoneNumberId,
        wabaId: test.wabaId,
        displayPhone,
        accessToken: encryptSecret(test.accessToken),
      });
    } catch (error) {
      console.error(
        "[whatsapp] storing the test connection failed:",
        errorText(error),
      );
      throw new WhatsAppConnectionError({
        message: "Couldn't save the connection. Try again.",
      });
    }

    return connectionStatus(workspaceId);
  });

/**
 * Manual connection: the owner pastes a Meta access token and phone number
 * ID. The token is verified with Graph API before anything is stored, and the
 * number can only belong to one workspace.
 */
export const connectWithToken =
  ownerProcedure.whatsapp.connectWithToken.handler(
    async ({ context, input }) => {
      if (!isEncryptionConfigured()) {
        throw new WhatsAppNotConfiguredError();
      }
      const { workspaceId } = context;
      const wabaId = input.wabaId?.trim() || null;

      let displayPhone: string | null = null;
      try {
        const info = await getPhoneNumberInfo(
          input.phoneNumberId,
          input.accessToken,
        );
        displayPhone = info.displayPhone;
      } catch (error) {
        console.error(
          "[whatsapp] token connection check failed:",
          errorText(error),
        );
        throw new WhatsAppConnectionError({
          message:
            "Couldn't verify that number. Check the access token and phone number ID, and make sure the token has the whatsapp_business_messaging permission.",
        });
      }

      if (wabaId) {
        let phones: WabaPhoneNumber[];
        try {
          phones = await listWabaPhoneNumbers(wabaId, input.accessToken);
        } catch (error) {
          console.error(
            "[whatsapp] WABA phone lookup failed:",
            errorText(error),
          );
          throw new WhatsAppConnectionError({
            message:
              "Couldn't read that WhatsApp Business account. Check the WABA ID, or leave it blank.",
          });
        }
        if (!phones.some((phone) => phone.id === input.phoneNumberId)) {
          throw new WhatsAppConnectionError({
            message:
              "That phone number isn't on the given WhatsApp Business account.",
          });
        }
      }

      const owner = await findChannelConnectionByExternalId(
        input.phoneNumberId,
      );
      if (owner && owner.workspaceId !== workspaceId) {
        throw new WhatsAppConnectionError({
          message:
            "This WhatsApp number is already connected to another workspace.",
        });
      }

      if (wabaId) {
        try {
          await subscribeAppToWaba(wabaId, input.accessToken);
        } catch (error) {
          console.warn(
            "[whatsapp] subscribing the app failed:",
            errorText(error),
          );
        }
      }

      try {
        await replaceChannelConnection(workspaceId, {
          provider: "whatsapp_cloud",
          externalId: input.phoneNumberId,
          wabaId,
          displayPhone,
          accessToken: encryptSecret(input.accessToken),
        });
      } catch (error) {
        console.error(
          "[whatsapp] storing the connection failed:",
          errorText(error),
        );
        throw new WhatsAppConnectionError({
          message: "Couldn't save the connection. Try again.",
        });
      }

      return connectionStatus(workspaceId);
    },
  );

export const testConnection = ownerProcedure.whatsapp.testConnection.handler(
  async ({ context }) => {
    const connection = await findChannelConnectionForWorkspace(
      context.workspaceId,
    );
    if (!connection) {
      throw new WhatsAppConnectionError({
        message: "Connect a WhatsApp number first.",
      });
    }
    try {
      const accessToken = decryptSecret(connection.accessToken);
      const info = await getPhoneNumberInfo(connection.externalId, accessToken);
      return {
        ok: true,
        message: info.displayPhone
          ? `WhatsApp responded for ${info.displayPhone}.`
          : "WhatsApp responded.",
        displayPhone: info.displayPhone,
      };
    } catch (error) {
      console.error("[whatsapp] connection check failed:", errorText(error));
      return {
        ok: false,
        message:
          "WhatsApp rejected the connection check. Reconnect or check the access token.",
        displayPhone: null,
      };
    }
  },
);

export const connect = ownerProcedure.whatsapp.connect.handler(
  async ({ context, input }) => {
    const config = readEmbeddedConfig();
    if (!config) {
      throw new WhatsAppNotConfiguredError();
    }
    const { workspaceId } = context;

    let accessToken: string;
    let phoneNumber: WabaPhoneNumber | undefined;
    try {
      accessToken = await exchangeCodeForAccessToken({
        appId: config.appId,
        appSecret: config.appSecret,
        code: input.code,
      });
      const phones = await listWabaPhoneNumbers(input.wabaId, accessToken);
      phoneNumber = phones.find((phone) => phone.id === input.phoneNumberId);
    } catch (error) {
      console.error(
        "[whatsapp] token exchange or phone lookup failed:",
        errorText(error),
      );
      throw new WhatsAppConnectionError();
    }

    if (!phoneNumber) {
      console.warn(
        `[whatsapp] phone ${input.phoneNumberId} is not on WABA ${input.wabaId}`,
      );
      throw new WhatsAppConnectionError({
        message:
          "That phone number isn't on the selected WhatsApp Business account.",
      });
    }

    const owner = await findChannelConnectionByExternalId(input.phoneNumberId);
    if (owner && owner.workspaceId !== workspaceId) {
      throw new WhatsAppConnectionError({
        message:
          "This WhatsApp number is already connected to another business.",
      });
    }

    try {
      await subscribeAppToWaba(input.wabaId, accessToken);
    } catch (error) {
      // Embedded Signup may have subscribed already; storing the connection is
      // still useful, and the number can be reconnected if webhooks don't arrive.
      console.warn("[whatsapp] subscribing the app failed:", errorText(error));
    }

    try {
      await replaceChannelConnection(workspaceId, {
        provider: "whatsapp_cloud",
        externalId: input.phoneNumberId,
        wabaId: input.wabaId,
        displayPhone: phoneNumber.display_phone_number,
        accessToken: encryptSecret(accessToken),
      });
    } catch (error) {
      console.error(
        "[whatsapp] storing the connection failed:",
        errorText(error),
      );
      throw new WhatsAppConnectionError({
        message: "Couldn't save the connection. Try again.",
      });
    }

    return connectionStatus(workspaceId);
  },
);

export const disconnect = ownerProcedure.whatsapp.disconnect.handler(
  async ({ context }) => {
    await deleteChannelConnectionsForWorkspace(context.workspaceId);
    return connectionStatus(context.workspaceId);
  },
);
