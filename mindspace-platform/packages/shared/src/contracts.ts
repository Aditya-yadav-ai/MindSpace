import { z } from "zod";

export const SmartChipIntentSchema = z.enum(["chat", "summarize", "takeaways", "quiz"]);
export type SmartChipIntent = z.infer<typeof SmartChipIntentSchema>;

function isSafeHttpOrHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isSafeImageDataUri(raw: string): boolean {
  return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(raw.trim());
}

function stripUnsafeChars(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

export const TabSummaryItemSchema = z.object({
  title: z.string().trim().min(1).max(300).transform(stripUnsafeChars),
  url: z
    .string()
    .url()
    .refine((u) => /^https?:\/\//i.test(u), "Only http/https URLs allowed"),
  excerpt: z.string().max(4000).transform(stripUnsafeChars),
});
export type AdditionalTabContext = z.infer<typeof TabSummaryItemSchema>;

export const ActiveCaptureContextSchema = z.object({
  title: z.string().max(512).transform(stripUnsafeChars).optional(),
  text: z.string().max(120_000).transform(stripUnsafeChars).optional(),
  url: z
    .string()
    .max(4096)
    .refine(isSafeHttpOrHttpsUrl, "Active page URL must use http: or https:")
    .optional(),
  screenshotDataUrl: z
    .string()
    .max(2_000_000)
    .refine(isSafeImageDataUri, "Screenshot must be a valid base64 image data URL")
    .optional(),
});

export const SynthesizeRequestSchema = z.object({
  query: z.string().trim().min(2).max(1000).transform(stripUnsafeChars),
  intent: SmartChipIntentSchema.optional(),
  promptMode: z.enum(["chat", "summarize", "takeaways", "quiz", "general"]).optional(),
  limit: z.number().int().min(1).max(20).default(6),
  sessionId: z.string().max(128).transform(stripUnsafeChars).optional(),
  activePage: ActiveCaptureContextSchema.optional(),
  activeCapture: ActiveCaptureContextSchema.optional(),
  additionalTabs: z.array(TabSummaryItemSchema).max(4).optional(),
  bypassCache: z.boolean().optional(),
});
export type SynthesizeRequest = z.infer<typeof SynthesizeRequestSchema>;

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  service: z.string(),
  redisConnected: z.boolean(),
  postgresConnected: z.boolean(),
  pgvectorEnabled: z.boolean(),
  telemetryEnabled: z.boolean().optional(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ApiProxyRequestSchema = z.object({
  type: z.literal("MINDSPACE_API_PROXY").optional(),
  method: z.enum(["GET", "POST", "PATCH", "DELETE"]).default("GET"),
  path: z
    .string()
    .min(1)
    .refine((p) => p.startsWith("/"), "Proxy path must start with '/'"),
  headers: z.record(z.string()).optional(),
  body: z.string().optional(),
});
export type ApiProxyMessage = z.infer<typeof ApiProxyRequestSchema>;

export const SeekVideoMessageSchema = z.object({
  type: z.literal("MINDSPACE_SEEK_VIDEO"),
  seconds: z.number().nonnegative(),
});
export type SeekVideoMessage = z.infer<typeof SeekVideoMessageSchema>;

export const ListTabsMessageSchema = z.object({
  type: z.literal("MINDSPACE_LIST_TABS"),
});
export type ListTabsMessage = z.infer<typeof ListTabsMessageSchema>;

export const AgentActionToolSchema = z.enum([
  "extract_page_sections",
  "scroll_and_scan",
  "highlight_on_page",
  "save_structured_note",
  "synthesize_report",
  "open_tab_research",
]);
export type AgentActionTool = z.infer<typeof AgentActionToolSchema>;

export const AgentActionStepSchema = z.object({
  id: z.string().min(1).max(64),
  tool: AgentActionToolSchema,
  label: z.string().min(1).max(200),
  status: z.enum(["pending", "running", "completed", "blocked", "failed"]),
  requiresApproval: z.boolean().default(false),
  payload: z.record(z.unknown()).optional(),
  resultSummary: z.string().max(500).optional(),
});
export type AgentActionStep = z.infer<typeof AgentActionStepSchema>;

export const AgentPlanRequestSchema = z.object({
  goal: z.string().trim().min(3).max(2000),
  activeCapture: ActiveCaptureContextSchema.optional(),
  selectedText: z.string().max(4000).optional(),
});
export type AgentPlanRequest = z.infer<typeof AgentPlanRequestSchema>;

export const AgentPlanResponseSchema = z.object({
  goal: z.string().min(1),
  steps: z.array(AgentActionStepSchema).min(1).max(8),
  finalReport: z.string().optional(),
});
export type AgentPlanResponse = z.infer<typeof AgentPlanResponseSchema>;
