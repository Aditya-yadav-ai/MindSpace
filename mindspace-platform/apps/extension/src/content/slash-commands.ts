import type { SmartChipIntent } from "@mindspace/shared";

export interface SlashCommandItem {
  command: string;
  label: string;
  description: string;
  mode: "chat" | "agent" | "panel";
  intent?: SmartChipIntent;
  panel?: "google" | "audit";
  goalTemplate?: string;
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    command: "/summarize",
    label: "Summarize Page",
    description: "Executive overview + 3 core themes",
    mode: "chat",
    intent: "summarize",
    goalTemplate: "Provide a concise 1-paragraph overview and 3 core themes for this page.",
  },
  {
    command: "/takeaways",
    label: "Key Takeaways",
    description: "5 actionable bold-prefixed bullet lessons",
    mode: "chat",
    intent: "takeaways",
    goalTemplate: "List the 5 most important actionable takeaways with bold concepts.",
  },
  {
    command: "/quiz",
    label: "Quiz Me",
    description: "3 self-test questions + separated Answer Key",
    mode: "chat",
    intent: "quiz",
    goalTemplate: "Create a 3-question self-test quiz based on this content with a separate Answer Key.",
  },
  {
    command: "/highlight",
    label: "Highlight Key Stats",
    description: "Highlight key facts & numbers directly on the page",
    mode: "agent",
    goalTemplate: "Highlight key metrics and primary takeaways on this page.",
  },
  {
    command: "/agent",
    label: "Run Agent Workflow",
    description: "Plan & run a multi-step research workflow",
    mode: "agent",
    goalTemplate: "Scan sections, highlight key takeaways, and save a structured note.",
  },
  {
    command: "/gmail",
    label: "Create Gmail Draft",
    description: "Save an email draft directly to Gmail Drafts",
    mode: "chat",
    goalTemplate: "Create an email draft summarizing this page and save it in my Gmail drafts.",
  },
  {
    command: "/audit",
    label: "Agent Activity & Audit",
    description: "Inspect agent runs, Gmail executions, and audit_trail.jsonl",
    mode: "panel",
    panel: "audit",
  },
];

export function filterSlashCommands(input: string): SlashCommandItem[] {
  const trimmed = input.trimStart().toLowerCase();
  if (!trimmed.startsWith("/")) return [];
  const token = trimmed.split(/\s+/)[0] || "/";
  if (token === "/") return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (c) =>
      c.command.toLowerCase().startsWith(token) ||
      c.label.toLowerCase().includes(token.slice(1)),
  );
}
