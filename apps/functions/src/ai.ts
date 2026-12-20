import { createGoogle } from "@ai-sdk/google";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "@marshaldesk/shared";
import { embedMany } from "ai";
import { setTimeout as sleep } from "node:timers/promises";
import { requireEnv } from "./env";

const EMBEDDING_BATCH_SIZE = 32;
const EMBEDDING_MAX_RETRIES = 2;
const EMBEDDING_BATCH_TIMEOUT_MS = 60_000;
/**
 * Google's free tier counts each text in a batch toward its 100-per-minute
 * embedding limit. Stay under it and wait for the window to slide instead of
 * failing large sources outright.
 */
const EMBEDDING_RATE_WINDOW_MS = 60_000;
const EMBEDDING_RATE_MAX_ITEMS = 90;
const recentEmbeddingItems: number[] = [];

function pruneEmbeddingWindow(now: number): void {
  while (
    recentEmbeddingItems.length > 0 &&
    now - (recentEmbeddingItems[0] ?? now) >= EMBEDDING_RATE_WINDOW_MS
  ) {
    recentEmbeddingItems.shift();
  }
}

async function reserveEmbeddingItems(count: number): Promise<void> {
  for (;;) {
    const now = Date.now();
    pruneEmbeddingWindow(now);
    if (recentEmbeddingItems.length + count <= EMBEDDING_RATE_MAX_ITEMS) {
      for (let i = 0; i < count; i++) recentEmbeddingItems.push(now);
      return;
    }
    const oldest = recentEmbeddingItems[0] ?? now;
    const waitMs = Math.max(
      1_000,
      EMBEDDING_RATE_WINDOW_MS - (now - oldest) + 250,
    );
    await sleep(waitMs);
  }
}

let providerInstance: ReturnType<typeof createGoogle> | undefined;

export function googleProvider(): ReturnType<typeof createGoogle> {
  providerInstance ??= createGoogle({
    apiKey: requireEnv("GOOGLE_GENERATIVE_AI_API_KEY"),
  });
  return providerInstance;
}

function assertEmbedding(vector: readonly number[]): void {
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Embedding has ${vector.length} dimensions, expected ${EMBEDDING_DIMENSIONS}`,
    );
  }
  if (vector.every((value) => value === 0)) {
    throw new Error("Embedding is all zeros");
  }
}

/** Embeds passages (retrieval documents), in order, in sequential batches. */
export async function embedPassages(
  passages: readonly string[],
): Promise<number[][]> {
  const model = googleProvider().embedding(EMBEDDING_MODEL);
  const vectors: number[][] = [];
  for (let i = 0; i < passages.length; i += EMBEDDING_BATCH_SIZE) {
    const batch = passages.slice(i, i + EMBEDDING_BATCH_SIZE);
    await reserveEmbeddingItems(batch.length);
    const { embeddings } = await embedMany({
      model,
      values: batch,
      maxRetries: EMBEDDING_MAX_RETRIES,
      abortSignal: AbortSignal.timeout(EMBEDDING_BATCH_TIMEOUT_MS),
      providerOptions: {
        google: {
          outputDimensionality: EMBEDDING_DIMENSIONS,
          taskType: "RETRIEVAL_DOCUMENT",
        },
      },
    });
    if (embeddings.length !== batch.length) {
      throw new Error(
        `Got ${embeddings.length} embeddings for ${batch.length} passages`,
      );
    }
    for (const embedding of embeddings) {
      assertEmbedding(embedding);
      vectors.push(embedding);
    }
  }
  return vectors;
}
