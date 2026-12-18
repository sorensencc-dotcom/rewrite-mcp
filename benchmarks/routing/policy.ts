export type TaskType = "rewrite" | "analysis" | "generation" | "chat" | "ast-refactor";
export type AstComplexity = "low" | "medium" | "high";
export type ReasoningEffort = "low" | "medium" | "high";

export interface RoutingContext {
  taskType: TaskType;
  qualityTarget: number;
  maxCostUsd?: number;
  dailyBudgetUsd?: number;
  astComplexity?: AstComplexity;
  reasoningEffort?: ReasoningEffort;
  maxOutputTokens?: number;
}

export interface ModelOption {
  provider: "anthropic" | "google" | "microsoft" | "openai" | "clef" | "muse" | "ollama" | "vercel";
  model: string;
  estimatedQuality: number;
  role?: "classification-gating" | "routine-html-tailwind" | "high-complexity-layout-synthesis";
  reasoningEffort?: ReasoningEffort;
  maxOutputTokens?: number;
}

export interface RoutingTelemetry {
  taskType: TaskType;
  astComplexity?: AstComplexity;
  model: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  tokenCeiling?: number;
  estimatedCostUsd: number;
}

export interface RoutingDecision {
  chosen: ModelOption;
  alternatives: ModelOption[];
  reason: string;
  costEstimateUsd: number;
  telemetry?: RoutingTelemetry;
}

export type CostAgentEvent =
  | { type: "budget-warning"; level: "hourly" | "daily"; spendUsd: number }
  | { type: "switch-to-cheaper"; reason: string }
  | { type: "prefer-local"; reason: string };

export const MODEL_ROUTER_CONFIG = {
  clef2: {
    model: "clef-2",
    provider: "clef" as const,
    role: "classification-gating" as const,
    estimatedQuality: 7.8,
  },
  museEmber11: {
    model: "muse-ember-1.1",
    alias: "nanoAstra-9B",
    provider: "muse" as const,
    role: "routine-html-tailwind" as const,
    estimatedQuality: 8.4,
  },
  gpt63Astra: {
    model: "gpt-6.3-astra",
    provider: "openai" as const,
    role: "high-complexity-layout-synthesis" as const,
    estimatedQuality: 9.8,
    defaultReasoningEffort: "medium" as const,
    perJobTokenCeiling: 4096,
  },
} as const;

const ASTRA = {
  provider: MODEL_ROUTER_CONFIG.gpt63Astra.provider,
  model: MODEL_ROUTER_CONFIG.gpt63Astra.model,
  estimatedQuality: MODEL_ROUTER_CONFIG.gpt63Astra.estimatedQuality,
  role: MODEL_ROUTER_CONFIG.gpt63Astra.role,
  reasoningEffort: MODEL_ROUTER_CONFIG.gpt63Astra.defaultReasoningEffort,
  maxOutputTokens: MODEL_ROUTER_CONFIG.gpt63Astra.perJobTokenCeiling,
};
const MUSE = {
  provider: MODEL_ROUTER_CONFIG.museEmber11.provider,
  model: MODEL_ROUTER_CONFIG.museEmber11.model,
  estimatedQuality: MODEL_ROUTER_CONFIG.museEmber11.estimatedQuality,
  role: MODEL_ROUTER_CONFIG.museEmber11.role,
};
const CLEF = {
  provider: MODEL_ROUTER_CONFIG.clef2.provider,
  model: MODEL_ROUTER_CONFIG.clef2.model,
  estimatedQuality: MODEL_ROUTER_CONFIG.clef2.estimatedQuality,
  role: MODEL_ROUTER_CONFIG.clef2.role,
};

export const AST_REFACTOR_ROUTING = {
  low: [CLEF],
  medium: [MUSE],
  high: [ASTRA],
} as const;

// Task-specific candidate pools and token estimates
export const TASK_CONFIG = {
  rewrite: {
    estimatedInputTokens: 3000,
    estimatedOutputTokens: 3000,
    candidates: [
      { provider: "google", model: "gemini-4-neon", estimatedQuality: 8.9 },
      { provider: "vercel", model: "vercel-eve-1.0", estimatedQuality: 8.8 },
      { provider: "anthropic", model: "claude-opus-4-8", estimatedQuality: 9.5 },
      { provider: "anthropic", model: "claude-sonnet-4-6", estimatedQuality: 8.5 },
      { provider: "google", model: "gemini-2.0-pro", estimatedQuality: 8.0 },
      { provider: "ollama", model: "llama2", estimatedQuality: 6.5 },
    ],
  },
  analysis: {
    estimatedInputTokens: 2000,
    estimatedOutputTokens: 1500,
    candidates: [
      { provider: "vercel", model: "vercel-eve-1.0", estimatedQuality: 9.4 },
      { provider: "google", model: "gemini-4-neon", estimatedQuality: 9.0 },
      { provider: "anthropic", model: "claude-opus-4-8", estimatedQuality: 9.5 },
      { provider: "anthropic", model: "claude-sonnet-4-6", estimatedQuality: 8.5 },
      { provider: "google", model: "gemini-2.0-pro", estimatedQuality: 8.0 },
      { provider: "ollama", model: "llama2", estimatedQuality: 6.0 },
    ],
  },
  generation: {
    estimatedInputTokens: 500,
    estimatedOutputTokens: 2000,
    candidates: [
      { provider: "google", model: "gemini-4-neon", estimatedQuality: 8.7 },
      { provider: "vercel", model: "vercel-eve-1.0", estimatedQuality: 8.6 },
      { provider: "anthropic", model: "claude-sonnet-4-6", estimatedQuality: 8.5 },
      { provider: "anthropic", model: "claude-haiku-4-5", estimatedQuality: 7.0 },
      { provider: "google", model: "gemini-1.5-flash", estimatedQuality: 7.5 },
      { provider: "ollama", model: "mistral", estimatedQuality: 5.5 },
    ],
  },
  "ast-refactor": {
    estimatedInputTokens: 2500,
    estimatedOutputTokens: 1200,
    candidates: AST_REFACTOR_ROUTING.low,
  },
  chat: {
    estimatedInputTokens: 800,
    estimatedOutputTokens: 500,
    candidates: [
      { provider: "anthropic", model: "claude-sonnet-4-6", estimatedQuality: 8.5 },
      { provider: "anthropic", model: "claude-haiku-4-5", estimatedQuality: 7.0 },
      { provider: "google", model: "gemini-1.5-flash", estimatedQuality: 7.5 },
      { provider: "ollama", model: "llama2", estimatedQuality: 5.0 },
    ],
  },
} as const;

// Default budget constraints
export const DEFAULT_CONSTRAINTS = {
  dailyBudgetUsd: 10.0,
  hourlyBudgetUsd: 1.0,
  maxCostPerRequestUsd: 0.25,
  shiftToLocalThreshold: 0.7,
  gpt63AstraReasoningEffort: "medium" as const,
  gpt63AstraTokenCeiling: MODEL_ROUTER_CONFIG.gpt63Astra.perJobTokenCeiling,
};
