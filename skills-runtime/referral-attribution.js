/**
 * Server-side referral & unique-destination attribution for AI/agent traffic.
 * Prevents Claude, ChatGPT, Perplexity, and other AI-driven visits from
 * falling back to "(direct) / (none)" when client-side referrers are stripped.
 */

const AI_AGENT_PATTERNS = [
  { pattern: /\b(?:claude-user|claudebot|claude|anthropic)\b/i, source: 'claude', agentFamily: 'anthropic' },
  { pattern: /\b(?:chatgpt-user|chatgpt|gptbot|oai-searchbot|openai)\b/i, source: 'chatgpt', agentFamily: 'openai' },
  { pattern: /\b(?:perplexitybot|perplexity)\b/i, source: 'perplexity', agentFamily: 'perplexity' },
  { pattern: /\b(?:google-extended|gemini)\b/i, source: 'gemini', agentFamily: 'google' },
  { pattern: /\b(?:grokbot|grok|xai)\b/i, source: 'grok', agentFamily: 'xai' },
  { pattern: /\b(?:copilot|bingbot)\b/i, source: 'copilot', agentFamily: 'microsoft' }
];

const REFERER_SOURCE_PATTERNS = [
  { pattern: /(?:^|\.)claude\.ai$/i, source: 'claude', agentFamily: 'anthropic' },
  { pattern: /(?:^|\.)chatgpt\.com$|(?:^|\.)chat\.openai\.com$/i, source: 'chatgpt', agentFamily: 'openai' },
  { pattern: /(?:^|\.)perplexity\.ai$/i, source: 'perplexity', agentFamily: 'perplexity' },
  { pattern: /(?:^|\.)gemini\.google\.com$/i, source: 'gemini', agentFamily: 'google' },
  { pattern: /(?:^|\.)grok\.com$/i, source: 'grok', agentFamily: 'xai' }
];

function getHeader(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  const direct = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(direct) ? direct[0] || '' : String(direct || '');
}

function parseUrlSafe(rawUrl) {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl, 'http://localhost');
  } catch {
    return null;
  }
}

/**
 * Extract server-side referral attribution from an incoming HTTP request.
 * @param {{ url?: string, originalUrl?: string, headers?: Record<string, string>|Headers, query?: Record<string, string> }} req
 */
export function extractReferralAttribution(req = {}) {
  const rawUrl = req.originalUrl || req.url || '/';
  const parsed = parseUrlSafe(rawUrl);
  const query = req.query || (parsed ? Object.fromEntries(parsed.searchParams.entries()) : {});
  const destination = parsed ? parsed.pathname : rawUrl.split('?')[0] || '/';

  const explicitSource = (query.utm_source || query.ai_source || query.ref || query.src || query.via || getHeader(req.headers, 'x-ai-source')).trim();
  const explicitMedium = (query.utm_medium || '').trim();
  const campaign = (query.utm_campaign || '').trim() || null;

  if (explicitSource) {
    const known = AI_AGENT_PATTERNS.find((p) => p.pattern.test(explicitSource));
    return {
      source: explicitSource.toLowerCase(),
      medium: explicitMedium || (known ? 'ai-agent' : 'unique-destination'),
      campaign,
      destination,
      agentFamily: known ? known.agentFamily : null,
      attributionMethod: query.utm_source ? 'query-param' : 'unique-destination'
    };
  }

  const referer = getHeader(req.headers, 'referer') || getHeader(req.headers, 'referrer');
  if (referer) {
    const refUrl = parseUrlSafe(referer);
    const host = refUrl?.hostname || '';
    const knownRef = REFERER_SOURCE_PATTERNS.find((p) => p.pattern.test(host));
    return {
      source: knownRef ? knownRef.source : host || 'referer',
      medium: knownRef ? 'ai-referral' : 'referral',
      campaign,
      destination,
      agentFamily: knownRef ? knownRef.agentFamily : null,
      attributionMethod: 'referer'
    };
  }

  const ua = getHeader(req.headers, 'user-agent');
  const explicitAgent = getHeader(req.headers, 'x-agent-client');
  const agentSignal = explicitAgent || ua;
  if (agentSignal) {
    const matched = AI_AGENT_PATTERNS.find((p) => p.pattern.test(agentSignal));
    if (matched) {
      return {
        source: matched.source,
        medium: 'ai-agent',
        campaign,
        destination,
        agentFamily: matched.agentFamily,
        attributionMethod: explicitAgent ? 'agent-header' : 'user-agent'
      };
    }
  }

  return {
    source: '(direct)',
    medium: '(none)',
    campaign,
    destination,
    agentFamily: null,
    attributionMethod: 'direct'
  };
}
