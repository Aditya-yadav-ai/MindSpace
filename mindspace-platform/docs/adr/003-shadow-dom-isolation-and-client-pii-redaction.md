# ADR-003: Shadow DOM CSS Isolation (`CSSStyleSheet`) and Client-Side PII Redaction

## Status
Accepted

## Context
Injecting an interactive React overlay directly into arbitrary third-party websites exposes the UI to aggressive host stylesheets (`* { all: unset }`, global `button`/`input` resets, or Tailwind class collisions) and leaks styling onto the host page. Simultaneously, capturing raw webpage DOM text or screenshots risks transmitting sensitive emails, API keys, JWTs, passwords, or payment card numbers to external LLM providers.

## Decision
1. **Shadow DOM + Constructable Stylesheets:** Mount `#mindspace-shadow-host` via `attachShadow({ mode: "open" })` and adopt Tailwind overlay CSS through `CSSStyleSheet.replaceSync(overlayCss)` (`shadow.adoptedStyleSheets`) in `apps/extension/src/content/index.tsx`, paired with explicit `Esc` focus restoration to `previousFocus`.
2. **Pre-Transit Client PII Scrubber:** Run `scrubClientPii()` (`apps/extension/src/lib/pii-scrubber.ts`) in the browser before network dispatch (and mirror it server-side in `apps/api/src/services/pii-scrubber.ts`), masking emails, OpenAI/AWS-style keys, JWT bearer tokens, SSNs, passwords, and Luhn-validated credit card numbers while avoiding false positives on arbitrary hyphenated numbers.

## Consequences
### Positive
- Overlay typography, spacing, and HITL action cards remain pixel-identical even on host pages with hostile CSS resets.
- Sensitive secrets never reach Fastify/Redis semantic caches or third-party LLM inference endpoints.

### Trade-Offs
- Standard document-level CSS selectors cannot reach inside the Shadow Root; Vite `?inline` asset imports and explicit `adoptedStyleSheets` handling are required at build time.
- Regex + Luhn client scrubbing prioritizes ultra-low latency (`<2ms`) and offline reliability over heavy local NER transformer models, with server-side scrubbing providing defense-in-depth.
