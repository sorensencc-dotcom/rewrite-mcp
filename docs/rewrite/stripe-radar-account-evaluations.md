# Stripe Radar Account Evaluations for public metered endpoints

## Decision

Evaluate Stripe Radar Account Evaluations as a fraud/risk signal for any public-facing endpoint that creates or authorizes a metered billable action. Do not use it as the metering ledger or as the sole authorization gate.

## Applicability to rewrite-mcp

The MCP HTTP surface is public-facing when it is reachable without an authenticated application session. A request to a tool can therefore be associated with a server-side attribution event and, where the product creates a Stripe customer, payment method, or PaymentIntent, an Account Evaluation can be requested before allowing a high-cost or abuse-prone metered operation.

The evaluation should receive only the Stripe account/customer context needed by Radar. The MCP request's destination ID, attribution source, client identity, and tool name remain application telemetry; they should not be copied into Radar as unrestricted metadata or used to make an identity decision.

## Recommended control flow

1. Attribute and meter the request at the server boundary before executing the tool.
2. Enforce authenticated account ownership and a local quota independently of Radar.
3. For endpoints that create a Stripe-backed charge or subscription, request the Account Evaluation using the account/customer context supported by the installed Stripe API version.
4. Apply the returned risk outcome as an additional allow, review, or deny signal, with a bounded timeout and a safe failure policy.
5. Record the Radar request/result identifier separately from the usage ledger so retries cannot double-charge or double-count usage.

## Scope conclusion

Radar Account Evaluations are relevant for Stripe-backed, public metered endpoints, especially payment creation and account abuse screening. They are not a replacement for request attribution, idempotent usage metering, authentication, rate limiting, or a server-side destination/referral ledger. The initial rewrite-mcp implementation therefore adds attribution telemetry and documents Radar as an integration point for a future Stripe-backed metering flow; it does not call Stripe for MCP requests that have no Stripe account or payment context.
