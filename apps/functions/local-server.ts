import { createHash, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import {
  FUNCTION_ROUTES,
  suggestedQuestionsRequestSchema,
  textIngestRequestSchema,
} from "@marshaldesk/shared";
import { getDb, getSourceIngestState } from "@marshaldesk/db";
import { closeIdleConversations } from "./src/auto-close";
import { ingestSource } from "./src/ingest";
import { logError } from "./src/log";
import { failStaleSources, regenerateAfterSweep } from "./src/stale-sources";
import { headUpload } from "./src/storage";
import { regenerateSuggestedQuestions } from "./src/suggested-questions";

const PORT = Number(process.env.PORT ?? 8788);
const inFlightUploads = new Set<string>();

/** Stands in for Neon's storage trigger while running the jobs function locally. */
async function sweepUploadedFiles(): Promise<void> {
  const rows = await getDb()
    .orm.public.Source.select("id", "workspaceId")
    .where({ kind: "file", status: "uploaded" })
    .limit(10)
    .all();
  for (const row of rows) {
    const key = `${row.workspaceId}:${row.id}`;
    if (inFlightUploads.has(key)) continue;
    inFlightUploads.add(key);
    void (async () => {
      try {
        const state = await getSourceIngestState(row.workspaceId, row.id);
        if (!state || state.status !== "uploaded" || !state.storageKey) return;
        const head = await headUpload(state.storageKey);
        if (!head) return;
        await ingestSource(row.workspaceId, row.id);
      } catch (error) {
        logError("local_upload_sweep", {}, error);
      } finally {
        inFlightUploads.delete(key);
      }
    })();
  }
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function authorized(request: IncomingMessage): boolean {
  const secret = process.env.FUNCTIONS_SECRET;
  const header = request.headers.authorization;
  if (!secret || !header) return false;
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  if (chunks.length === 0) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return undefined;
  }
}

function send(
  response: ServerResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://localhost:${PORT}`);
  if (request.method !== "POST") {
    send(response, 405, { error: "method_not_allowed" });
    return;
  }
  if (!authorized(request)) {
    send(response, 401, { error: "unauthorized" });
    return;
  }

  switch (url.pathname) {
    case FUNCTION_ROUTES.ingestText: {
      const body = textIngestRequestSchema.safeParse(await readJson(request));
      if (!body.success) {
        send(response, 400, { error: "invalid_body" });
        return;
      }
      void ingestSource(body.data.workspaceId, body.data.sourceId).catch(
        (error: unknown) => logError("ingest_text", {}, error),
      );
      send(response, 202, { accepted: true });
      return;
    }
    case FUNCTION_ROUTES.suggestedQuestions: {
      const body = suggestedQuestionsRequestSchema.safeParse(
        await readJson(request),
      );
      if (!body.success) {
        send(response, 400, { error: "invalid_body" });
        return;
      }
      void regenerateSuggestedQuestions(body.data.workspaceId).catch(
        (error: unknown) => logError("suggested_questions", {}, error),
      );
      send(response, 202, { accepted: true });
      return;
    }
    case FUNCTION_ROUTES.autoCloseTrigger: {
      const closed = await closeIdleConversations();
      const { failed, workspaceIds } = await failStaleSources();
      void regenerateAfterSweep(workspaceIds).catch((error: unknown) =>
        logError("stale_sources", {}, error),
      );
      send(response, 200, { closed, staleSources: failed });
      return;
    }
    default:
      send(response, 404, { error: "not_found" });
  }
});

server.listen(PORT, () => {
  console.log(`[local-functions] listening on http://localhost:${PORT}`);
  setInterval(() => {
    void sweepUploadedFiles().catch((error: unknown) =>
      logError("local_upload_sweep", {}, error),
    );
  }, 2_000);
});
