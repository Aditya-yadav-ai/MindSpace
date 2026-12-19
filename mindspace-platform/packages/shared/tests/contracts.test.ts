import assert from "node:assert/strict";
import test from "node:test";

import {
  AgentActionStepSchema,
  AgentPlanRequestSchema,
  AgentPlanResponseSchema,
  ApiProxyRequestSchema,
  AuditLogEntrySchema,
  GmailDraftRequestSchema,
  GmailDraftResponseSchema,
  GoogleAuthStatusSchema,
  HealthResponseSchema,
  ListTabsMessageSchema,
  SeekVideoMessageSchema,
  SmartChipIntentSchema,
  SynthesizeRequestSchema,
  TabSummaryItemSchema,
} from "../src/index.js";

test("SmartChipIntentSchema enforces valid intent enum cleanly", () => {
  for (const valid of ["chat", "summarize", "takeaways", "quiz"]) {
    assert.equal(SmartChipIntentSchema.safeParse(valid).success, true);
  }
  assert.equal(SmartChipIntentSchema.safeParse("invalid_chip").success, false);
});

test("SynthesizeRequestSchema validates query, intent, activeCapture, and rejects malformed payloads", () => {
  const valid = SynthesizeRequestSchema.safeParse({
    query: "Create 3 quiz questions",
    intent: "quiz",
    sessionId: "sess-123",
    activeCapture: {
      title: "Redis Video",
      url: "https://www.youtube.com/watch?v=demo123",
      text: "[00:15] Redis Streams overview.",
    },
  });
  assert.equal(valid.success, true);

  // Too short / missing query or invalid intent must fail validation
  assert.equal(SynthesizeRequestSchema.safeParse({ query: "a" }).success, false);
  assert.equal(
    SynthesizeRequestSchema.safeParse({ query: "Valid question", intent: "rogue_mode" }).success,
    false,
  );
  assert.equal(
    SynthesizeRequestSchema.safeParse({
      query: "Valid question",
      activeCapture: { url: "javascript:alert(1)" },
    }).success,
    false,
  );
});

test("HealthResponseSchema and ApiProxyRequestSchema enforce runtime contracts", () => {
  assert.equal(
    HealthResponseSchema.safeParse({
      ok: true,
      service: "mindspace-api",
      redisConnected: true,
      postgresConnected: true,
      pgvectorEnabled: true,
      telemetryEnabled: false,
    }).success,
    true,
  );
  assert.equal(HealthResponseSchema.safeParse({ ok: "yes" }).success, false);

  assert.equal(
    ApiProxyRequestSchema.safeParse({
      type: "MINDSPACE_API_PROXY",
      method: "POST",
      path: "/v1/rag/synthesize/stream",
      body: JSON.stringify({ query: "Summarize page" }),
    }).success,
    true,
  );
  assert.equal(
    ApiProxyRequestSchema.safeParse({
      type: "MINDSPACE_API_PROXY",
      method: "POST",
      path: "https://evil.example.com/steal",
    }).success,
    false,
  );
});

test("TabSummaryItemSchema, additionalTabs, SeekVideoMessageSchema, and ListTabsMessageSchema validate strictly", () => {
  const validTab = {
    title: "Redis Docs",
    url: "https://redis.io/docs/latest/",
    excerpt: "Redis Streams provide append-only log semantics.",
  };
  assert.equal(TabSummaryItemSchema.safeParse(validTab).success, true);

  assert.equal(
    SynthesizeRequestSchema.safeParse({
      query: "Compare open tabs",
      intent: "chat",
      additionalTabs: [validTab, { ...validTab, url: "https://postgres.org/docs" }],
    }).success,
    true,
  );

  // Reject javascript: tab URLs, >4 tabs, and >4000-char excerpts
  assert.equal(
    SynthesizeRequestSchema.safeParse({
      query: "Compare open tabs",
      additionalTabs: [{ title: "XSS", url: "javascript:alert(1)", excerpt: "x" }],
    }).success,
    false,
  );
  assert.equal(
    SynthesizeRequestSchema.safeParse({
      query: "Compare open tabs",
      additionalTabs: Array.from({ length: 5 }, (_, i) => ({
        title: `Tab ${i}`,
        url: `https://example.com/${i}`,
        excerpt: "short",
      })),
    }).success,
    false,
  );
  assert.equal(
    SynthesizeRequestSchema.safeParse({
      query: "Compare open tabs",
      additionalTabs: [{ title: "Big", url: "https://example.com", excerpt: "A".repeat(4001) }],
    }).success,
    false,
  );

  assert.equal(
    SeekVideoMessageSchema.safeParse({ type: "MINDSPACE_SEEK_VIDEO", seconds: 252 }).success,
    true,
  );
  assert.equal(
    SeekVideoMessageSchema.safeParse({ type: "MINDSPACE_SEEK_VIDEO", seconds: -5 }).success,
    false,
  );
  assert.equal(ListTabsMessageSchema.safeParse({ type: "MINDSPACE_LIST_TABS" }).success, true);
});

test("AgentActionStepSchema, AgentPlanRequestSchema, and AgentPlanResponseSchema validate strictly", () => {
  const validStep = {
    id: "step-1",
    tool: "highlight_on_page",
    label: "Highlight key performance metrics on page",
    status: "pending",
    requiresApproval: false,
    payload: { terms: ["200ms", "HorizontalPodAutoscaler"] },
  };
  assert.equal(AgentActionStepSchema.safeParse(validStep).success, true);

  assert.equal(
    AgentActionStepSchema.safeParse({
      ...validStep,
      tool: "rm_rf_host",
    }).success,
    false,
  );

  assert.equal(
    AgentPlanRequestSchema.safeParse({
      goal: "Highlight key stats on this page and save a structured note",
      activeCapture: {
        title: "Kubernetes Guide",
        url: "https://kubernetes.io/docs/concepts/workloads/",
        text: "HorizontalPodAutoscaler scales pods when CPU or latency exceeds 200ms.",
      },
      selectedText: "latency exceeds 200ms",
    }).success,
    true,
  );

  assert.equal(
    AgentPlanRequestSchema.safeParse({
      goal: "ab",
    }).success,
    false,
  );

  assert.equal(
    AgentPlanResponseSchema.safeParse({
      goal: "Highlight key stats",
      steps: [
        validStep,
        {
          id: "step-2",
          tool: "open_tab_research",
          label: "Open Kubernetes HPA docs in a new tab",
          status: "blocked",
          requiresApproval: true,
          payload: { url: "https://kubernetes.io/docs" },
        },
      ],
      finalReport: "Planned 2 safe steps.",
    }).success,
    true,
  );
});

test("GmailDraftRequestSchema, GmailDraftResponseSchema, GoogleAuthStatusSchema, and AuditLogEntrySchema validate strictly", () => {
  assert.equal(
    GmailDraftRequestSchema.safeParse({
      to: "alex@example.com",
      subject: "MindSpace Overview",
      body: "Sharing a quick summary of MindSpace.",
    }).success,
    true,
  );

  assert.equal(
    GmailDraftRequestSchema.safeParse({
      prompt: "can u create a email and made it in draft of my mail",
    }).success,
    true,
  );

  assert.equal(
    GmailDraftResponseSchema.safeParse({
      status: "draft_created",
      draftId: "r123456",
      messageId: "m7890",
      webUrl: "https://mail.google.com/mail/u/0/#drafts/m7890",
      to: "alex@example.com",
      subject: "MindSpace Overview",
      bodyPreview: "Sharing a quick summary of MindSpace.",
      message: "Gmail draft saved.",
    }).success,
    true,
  );

  assert.equal(
    GoogleAuthStatusSchema.safeParse({
      configured: false,
      connected: false,
      scopes: [],
      services: [{ id: "gmail", name: "Gmail", connected: false }],
    }).success,
    true,
  );

  assert.equal(
    AuditLogEntrySchema.safeParse({
      timestamp: "2026-12-19T12:00:00.000Z",
      event: "gmail_draft_created",
      actor: "gmail-agent",
      status: "completed",
      detail: "Draft r123456 created for alex@example.com",
    }).success,
    true,
  );
});
