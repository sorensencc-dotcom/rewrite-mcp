const PRICING = {
  "clef-2": [0.2, 0.8],
  "muse-ember-1.1": [0.5, 2],
  "gpt-6.3-astra": [8, 32],
};

export const MODEL_ROUTER_CONFIG = Object.freeze({
  clef2: Object.freeze({
    model: "clef-2",
    role: "classification-gating",
  }),
  museEmber11: Object.freeze({
    model: "muse-ember-1.1",
    alias: "nanoAstra-9B",
    role: "routine-html-tailwind",
  }),
  gpt63Astra: Object.freeze({
    model: "gpt-6.3-astra",
    role: "high-complexity-layout-synthesis",
    defaultReasoningEffort: "medium",
    perJobTokenCeiling: 4096,
  }),
});

const ROUTES = Object.freeze({
  low: MODEL_ROUTER_CONFIG.clef2,
  medium: MODEL_ROUTER_CONFIG.museEmber11,
  high: MODEL_ROUTER_CONFIG.gpt63Astra,
});

export function routeAstRefactor({ complexity, inputTokens = 2500, outputTokens = 1200, maxOutputTokens } = {}) {
  if (!Object.hasOwn(ROUTES, complexity)) throw new Error("complexity must be low, medium, or high");
  const model = ROUTES[complexity];
  const tokenCeiling = model.model === MODEL_ROUTER_CONFIG.gpt63Astra.model
    ? Math.min(MODEL_ROUTER_CONFIG.gpt63Astra.perJobTokenCeiling, maxOutputTokens ?? MODEL_ROUTER_CONFIG.gpt63Astra.perJobTokenCeiling)
    : maxOutputTokens;
  const effectiveOutputTokens = tokenCeiling ? Math.min(outputTokens, tokenCeiling) : outputTokens;
  const [inputRate, outputRate] = PRICING[model.model];
  const estimatedCostUsd = inputTokens / 1_000_000 * inputRate + effectiveOutputTokens / 1_000_000 * outputRate;
  return {
    chosen: { ...model, ...(model.model === MODEL_ROUTER_CONFIG.gpt63Astra.model ? { reasoningEffort: "medium", maxOutputTokens: tokenCeiling } : {}) },
    telemetry: { taskType: "ast-refactor", astComplexity: complexity, model: model.model, inputTokens, outputTokens: effectiveOutputTokens, tokenCeiling, estimatedCostUsd },
  };
}
