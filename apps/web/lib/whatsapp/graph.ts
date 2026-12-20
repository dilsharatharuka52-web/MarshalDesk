import "server-only";

const DEFAULT_VERSION = "v23.0";
const GRAPH_ORIGIN = "https://graph.facebook.com";
const REQUEST_TIMEOUT_MS = 15_000;

export function graphVersion(): string {
  return (
    process.env["WHATSAPP_GRAPH_API_VERSION"] ||
    process.env["WHATSAPP_GRAPH_VERSION"] ||
    DEFAULT_VERSION
  );
}

export type WabaPhoneNumber = {
  id: string;
  display_phone_number: string | null;
  verified_name: string | null;
};

type GraphError = { error?: { message?: string } };

async function graphRequest(
  path: string,
  init?: { method: "POST"; accessToken: string },
): Promise<unknown> {
  const url = new URL(`${GRAPH_ORIGIN}/${graphVersion()}/${path}`);
  if (init) url.searchParams.set("access_token", init.accessToken);
  const response = await fetch(url, {
    method: init?.method ?? "GET",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => ({}))) as GraphError;
  if (!response.ok) {
    const detail = body.error?.message ?? `status ${response.status}`;
    throw new Error(`WhatsApp Graph API rejected the request: ${detail}`);
  }
  if (body.error) {
    throw new Error(
      `WhatsApp Graph API error: ${body.error.message ?? "unknown"}`,
    );
  }
  return body;
}

/**
 * Trades the Embedded Signup authorization code for a business integration
 * access token. The app secret and the token stay on the server.
 */
export async function exchangeCodeForAccessToken(input: {
  appId: string;
  appSecret: string;
  code: string;
}): Promise<string> {
  const url = new URL(`${GRAPH_ORIGIN}/${graphVersion()}/oauth/access_token`);
  url.searchParams.set("client_id", input.appId);
  url.searchParams.set("client_secret", input.appSecret);
  url.searchParams.set("code", input.code);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => ({}))) as GraphError & {
    access_token?: string;
  };
  if (!response.ok || body.error) {
    const detail = body.error?.message ?? `status ${response.status}`;
    throw new Error(`WhatsApp token exchange failed: ${detail}`);
  }
  if (!body.access_token) {
    throw new Error("WhatsApp token exchange returned no access token");
  }
  return body.access_token;
}

/** Lists the phone numbers on a WhatsApp Business Account. */
export async function listWabaPhoneNumbers(
  wabaId: string,
  accessToken: string,
): Promise<WabaPhoneNumber[]> {
  const url = new URL(
    `${GRAPH_ORIGIN}/${graphVersion()}/${encodeURIComponent(wabaId)}/phone_numbers`,
  );
  url.searchParams.set("fields", "id,display_phone_number,verified_name");
  url.searchParams.set("access_token", accessToken);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => ({}))) as GraphError & {
    data?: Array<{
      id: string;
      display_phone_number?: string;
      verified_name?: string;
    }>;
  };
  if (!response.ok || body.error) {
    const detail = body.error?.message ?? `status ${response.status}`;
    throw new Error(`WhatsApp phone number lookup failed: ${detail}`);
  }
  return (body.data ?? []).map((phone) => ({
    id: phone.id,
    display_phone_number: phone.display_phone_number ?? null,
    verified_name: phone.verified_name ?? null,
  }));
}

export type PhoneNumberInfo = {
  id: string;
  displayPhone: string | null;
  verifiedName: string | null;
};

/** Reads one phone number's display info; doubles as a token/connection check. */
export async function getPhoneNumberInfo(
  phoneNumberId: string,
  accessToken: string,
): Promise<PhoneNumberInfo> {
  const url = new URL(
    `${GRAPH_ORIGIN}/${graphVersion()}/${encodeURIComponent(phoneNumberId)}`,
  );
  url.searchParams.set("fields", "display_phone_number,verified_name");
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => ({}))) as GraphError & {
    display_phone_number?: string;
    verified_name?: string;
  };
  if (!response.ok || body.error) {
    const detail = body.error?.message ?? `status ${response.status}`;
    throw new Error(`WhatsApp phone number check failed: ${detail}`);
  }
  return {
    id: phoneNumberId,
    displayPhone: body.display_phone_number ?? null,
    verifiedName: body.verified_name ?? null,
  };
}

/** Subscribes this app to the WABA so its numbers deliver webhooks here. */
export async function subscribeAppToWaba(
  wabaId: string,
  accessToken: string,
): Promise<void> {
  await graphRequest(`${encodeURIComponent(wabaId)}/subscribed_apps`, {
    method: "POST",
    accessToken,
  });
}
