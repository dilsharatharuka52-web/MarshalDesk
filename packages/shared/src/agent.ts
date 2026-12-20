/**
 * Model choices for the agent and the knowledge base, shared by the web app
 * and the Neon Function. Chat uses Gemini; embeddings use Google's embedding
 * model at 1024 dimensions so the existing pgvector column still matches.
 */
export const AGENT_MODELS = {
  classifier: { id: "gemini-2.5-flash" },
  fast: { id: "gemini-2.5-flash" },
  answer: { id: "gemini-2.5-flash" },
  suggestedQuestions: { id: "gemini-2.5-flash" },
} as const satisfies Record<string, { id: string }>;

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 1024;

export const RETRIEVAL_TOP_K = 5;
/**
 * The best chunk must reach this cosine similarity, or the question hands off.
 * Tuned for gemini-embedding-001, which scores unrelated pairs around 0.55.
 */
export const RETRIEVAL_MIN_SIMILARITY = 0.6;
/** Once one chunk is relevant, others this similar join it as context. */
export const RETRIEVAL_CONTEXT_SIMILARITY = 0.5;
/** Follow-ups this short are embedded together with the previous question. */
export const FOLLOW_UP_MAX_WORDS = 6;
export const AGENT_HISTORY_MESSAGES = 10;
