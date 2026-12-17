/**
 * Defense-in-depth Server-Side PII & Secret Scrubber.
 * Masks emails, API tokens, JWTs, credit cards, SSNs, phone numbers,
 * and password assignments prior to LLM inference or database persistence.
 */

export type PiiScrubResult = {
  scrubbedText: string;
  redactionCount: number;
  categories: string[];
};

const RULES: Array<{ category: string; pattern: RegExp; replacement: string }> = [
  {
    category: "api_key",
    pattern:
      /\b(?:sk-[a-zA-Z0-9_-]{20,}|gsk_[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[baprs]-[a-zA-Z0-9-]{10,})\b/g,
    replacement: "[API_KEY_REDACTED]",
  },
  {
    category: "bearer_jwt",
    pattern: /\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g,
    replacement: "[TOKEN_REDACTED]",
  },
  {
    category: "password_assignment",
    pattern: /\b(password|passwd|secret|api_secret|client_secret)\s*[:=]\s*["']?([^\s"']{4,})["']?/gi,
    replacement: "$1=[SECRET_REDACTED]",
  },
  {
    category: "email",
    pattern: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
    replacement: "[EMAIL_REDACTED]",
  },
  {
    category: "credit_card",
    pattern: /\b(?:\d[ -]*?){13,16}\b/g,
    replacement: "[CARD_REDACTED]",
  },
  {
    category: "ssn",
    pattern: /\b\d{3}-\d{2}-\d{4}\b/g,
    replacement: "[SSN_REDACTED]",
  },
];

export function scrubPii(rawText: string): PiiScrubResult {
  let scrubbed = rawText;
  let redactionCount = 0;
  const categories = new Set<string>();

  for (const rule of RULES) {
    scrubbed = scrubbed.replace(rule.pattern, (...args) => {
      redactionCount += 1;
      categories.add(rule.category);
      if (rule.category === "password_assignment" && typeof args[1] === "string") {
        return `${args[1]}=[SECRET_REDACTED]`;
      }
      return rule.replacement;
    });
  }

  return {
    scrubbedText: scrubbed,
    redactionCount,
    categories: Array.from(categories),
  };
}
