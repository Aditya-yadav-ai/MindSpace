/**
 * Client-Side PII & Secret Scrubber.
 * Executes locally in the browser BEFORE any webpage text is transmitted over the network.
 */

export type ClientScrubResult = {
  scrubbedText: string;
  redactionCount: number;
  maskedCategories: string[];
};

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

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
    category: "password",
    pattern: /\b(password|passwd|secret|api_secret|client_secret)\s*[:=]\s*["']?([^\s"']{4,})["']?/gi,
    replacement: "$1=[SECRET_REDACTED]",
  },
  {
    category: "email",
    pattern: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
    replacement: "[EMAIL_REDACTED]",
  },
  {
    category: "ssn",
    pattern: /\b\d{3}-\d{2}-\d{4}\b/g,
    replacement: "[SSN_REDACTED]",
  },
];

export function scrubClientPii(rawText: string): ClientScrubResult {
  let scrubbed = rawText;
  let redactionCount = 0;
  const maskedCategories = new Set<string>();

  for (const rule of RULES) {
    scrubbed = scrubbed.replace(rule.pattern, (...args) => {
      redactionCount += 1;
      maskedCategories.add(rule.category);
      if (rule.category === "password" && typeof args[1] === "string") {
        return `${args[1]}=[SECRET_REDACTED]`;
      }
      return rule.replacement;
    });
  }

  // Mask 13-19 digit payment cards validated with Luhn check
  scrubbed = scrubbed.replace(/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
    const digits = match.replace(/[^0-9]/g, "");
    if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
      redactionCount += 1;
      maskedCategories.add("credit_card");
      return "[CARD_REDACTED]";
    }
    return match;
  });

  return {
    scrubbedText: scrubbed,
    redactionCount,
    maskedCategories: Array.from(maskedCategories),
  };
}
