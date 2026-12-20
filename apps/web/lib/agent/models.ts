import "server-only";
import { createGoogle } from "@ai-sdk/google";
import { AGENT_MODELS, EMBEDDING_MODEL } from "@marshaldesk/shared";
import type { EmbeddingModel, LanguageModel } from "ai";

export type AgentModelSpec = (typeof AGENT_MODELS)[keyof typeof AGENT_MODELS];

let provider: ReturnType<typeof createGoogle> | null = null;

function googleProvider(): ReturnType<typeof createGoogle> {
  if (!provider) {
    const apiKey = process.env["GOOGLE_GENERATIVE_AI_API_KEY"];
    if (!apiKey) {
      throw new Error("The Gemini API key isn't configured");
    }
    provider = createGoogle({ apiKey });
  }
  return provider;
}

export function languageModel(spec: AgentModelSpec): LanguageModel {
  return googleProvider()(spec.id);
}

/** Gemini doesn't use OpenAI's reasoning effort option. */
export function reasoningOptions(spec: AgentModelSpec): Record<string, never> {
  void spec;
  return {};
}

export function embeddingModel(): EmbeddingModel {
  return googleProvider().embedding(EMBEDDING_MODEL);
}
