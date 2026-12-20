import net from "node:net";

// Neon's WebSocket proxy relays the Postgres wire protocol over port 443. This
// local bridge lets a machine whose network blocks outbound port 5432 reach the
// branch through 127.0.0.1:5432. Run it with `pnpm db:proxy`.

try {
  process.loadEnvFile("apps/web/.env.local");
} catch {
  // The env file is optional when the target is passed through the environment.
}

const target = process.env["NEON_DB_PROXY_TARGET"];
if (!target) {
  console.error(
    "Set NEON_DB_PROXY_TARGET to the Neon compute host, e.g. ep-xxxx.region.aws.neon.tech",
  );
  process.exit(1);
}

const port = Number(process.env["NEON_DB_PROXY_PORT"] ?? 5432);
const wsUrl = `wss://${target}/v2?address=${encodeURIComponent(`${target}:5432`)}`;

const server = net.createServer((socket) => {
  const ws = new WebSocket(wsUrl);
  ws.binaryType = "arraybuffer";
  const pending = [];
  let closed = false;

  ws.addEventListener("open", () => {
    for (const chunk of pending) ws.send(chunk);
    pending.length = 0;
  });
  socket.on("data", (chunk) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(chunk);
    else if (ws.readyState === WebSocket.CONNECTING) pending.push(chunk);
  });
  ws.addEventListener("message", (event) => {
    if (!closed) socket.write(Buffer.from(event.data));
  });
  ws.addEventListener("close", () => {
    closed = true;
    socket.end();
  });
  ws.addEventListener("error", (error) => {
    console.error("proxy websocket error:", error.message ?? error);
    socket.destroy();
  });
  socket.on("close", () => {
    closed = true;
    ws.close();
  });
  socket.on("error", () => ws.close());
});

server.listen(port, "127.0.0.1", () => {
  console.log(
    `Neon WebSocket Postgres proxy listening on 127.0.0.1:${port} -> ${target}`,
  );
});
