import { spawn } from "node:child_process";

// Local development helper: exposes the web app through a public HTTPS tunnel
// and points the Meta app's WhatsApp webhook at it. Pinggy's free tunnel uses
// SSH over 443, which works on networks that block Cloudflare's tunnel ports.
// The URL changes when the tunnel restarts, so the subscription is updated on
// every reconnect.

try {
  process.loadEnvFile("apps/web/.env.local");
} catch {
  // Env vars may come from the shell instead.
}

const appId = process.env["WHATSAPP_APP_ID"];
const appSecret = process.env["WHATSAPP_APP_SECRET"];
const verifyToken = process.env["WHATSAPP_VERIFY_TOKEN"];
const appUrl = (
  process.env["NEXT_PUBLIC_APP_URL"] ?? "http://localhost:3000"
).replace(/\/$/, "");
const targetPort = new URL(appUrl).port || "3000";
const graphVersion =
  process.env["WHATSAPP_GRAPH_API_VERSION"] ||
  process.env["WHATSAPP_GRAPH_VERSION"] ||
  "v23.0";

if (!appId || !appSecret || !verifyToken) {
  console.error(
    "Set WHATSAPP_APP_ID, WHATSAPP_APP_SECRET and WHATSAPP_VERIFY_TOKEN in apps/web/.env.local first.",
  );
  process.exit(1);
}

const URL_PATTERN =
  /https:\/\/[a-z0-9-]+\.(?:run\.pinggy-free\.link|free\.pinggy\.net)/i;

async function pointWebhookAt(publicUrl) {
  const callbackUrl = `${publicUrl}/api/whatsapp/webhook`;
  const body = new URLSearchParams({
    object: "whatsapp_business_account",
    callback_url: callbackUrl,
    verify_token: verifyToken,
    fields: "messages",
    access_token: `${appId}|${appSecret}`,
  });
  let lastError = "";
  for (let attempt = 1; attempt <= 4; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const response = await fetch(
      `https://graph.facebook.com/${graphVersion}/${appId}/subscriptions`,
      { method: "POST", body },
    );
    const text = await response.text();
    if (response.ok) {
      console.log(`Meta webhook now points at ${callbackUrl}`);
      return;
    }
    lastError = text;
  }
  throw new Error(`Meta rejected the webhook update: ${lastError}`);
}

function runTunnel() {
  return new Promise((resolve) => {
    const child = spawn(
      "ssh",
      [
        "-p",
        "443",
        "-o",
        "StrictHostKeyChecking=no",
        "-o",
        "UserKnownHostsFile=/dev/null",
        "-o",
        "ServerAliveInterval=30",
        "-o",
        "ConnectTimeout=15",
        `-R0:localhost:${targetPort}`,
        "a.pinggy.io",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let buffer = "";
    let configured = false;
    const onData = (chunk) => {
      const text = chunk.toString();
      process.stdout.write(text);
      buffer += text;
      if (configured) return;
      const match = buffer.match(URL_PATTERN);
      const publicUrl = match?.[0];
      if (!publicUrl) return;
      configured = true;
      void pointWebhookAt(publicUrl).catch((error) => {
        console.error(String(error));
        console.error(
          "Tunnel is up, but the Meta webhook was not updated. Check the env values and rerun.",
        );
      });
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", (chunk) => process.stderr.write(chunk));
    child.on("exit", (code) => {
      console.log(`Tunnel exited (${code ?? "signal"}). Reconnecting in 3s...`);
      resolve();
    });
  });
}

process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));

for (;;) {
  await runTunnel();
  await new Promise((resolve) => setTimeout(resolve, 3_000));
}
