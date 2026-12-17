import { relations, sql } from "drizzle-orm";
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

/** Custom PostgreSQL tsvector type for full-text BM25-style keyword ranking. */
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

export const captureTypeEnum = pgEnum("capture_type", ["page", "region_snip", "manual"]);
export const captureStatusEnum = pgEnum("capture_status", [
  "streaming",
  "queued",
  "indexed",
  "failed",
  "dlq",
]);
export const calendarStatusEnum = pgEnum("calendar_status", [
  "pending_approval",
  "scheduled",
  "completed",
  "dismissed",
]);
export const priorityEnum = pgEnum("task_priority", ["low", "medium", "high"]);
export const jobStatusEnum = pgEnum("ingestion_job_status", [
  "queued",
  "processing",
  "completed",
  "dlq",
]);

/** 1. Workspace Users */
export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    avatarInitial: text("avatar_initial").notNull().default("M"),
    dailyTokenQuota: integer("daily_token_quota").notNull().default(250_000),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("users_email_idx").on(table.email)],
);

/** 2. Captured Webpages, Region Snips, and Fast-Path Summaries */
export const captures = pgTable(
  "captures",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    normalizedUrlHash: text("normalized_url_hash").notNull(),
    url: text("url").notNull(),
    domain: text("domain").notNull(),
    title: text("title").notNull(),
    captureType: captureTypeEnum("capture_type").notNull().default("page"),
    scrubbedText: text("scrubbed_text").notNull(),
    redactionCount: integer("redaction_count").notNull().default(0),
    screenshotDataUrl: text("screenshot_data_url"),
    regionClipMeta: jsonb("region_clip_meta").$type<{
      x?: number | undefined;
      y?: number | undefined;
      width?: number | undefined;
      height?: number | undefined;
      selector?: string | undefined;
    }>(),
    summaryMarkdown: text("summary_markdown"),
    topics: text("topics")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    status: captureStatusEnum("status").notNull().default("streaming"),
    cacheHit: boolean("cache_hit").notNull().default(false),
    modelUsed: text("model_used"),
    latencyMs: integer("latency_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("captures_user_idempotency_uidx").on(table.userId, table.idempotencyKey),
    index("captures_normalized_hash_idx").on(table.normalizedUrlHash),
    index("captures_user_created_idx").on(table.userId, table.createdAt),
    index("captures_topics_gin_idx").using("gin", table.topics),
  ],
);

/** 3. Vector + Full-Text Chunks for Hybrid RAG Search (BM25 + pgvector HNSW) */
export const captureChunks = pgTable(
  "capture_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    captureId: uuid("capture_id")
      .notNull()
      .references(() => captures.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    tokenCount: integer("token_count").notNull().default(0),
    embedding: vector("embedding", { dimensions: 1536 }),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      () => sql`to_tsvector('english', coalesce(content, ''))`,
    ),
    sourceRegion: jsonb("source_region").$type<{
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      snippetOffset?: number;
    }>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("capture_chunks_embedding_hnsw_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops"),
    ),
    index("capture_chunks_search_gin_idx").using("gin", table.searchVector),
    index("capture_chunks_capture_idx").on(table.captureId, table.chunkIndex),
  ],
);

/** 4. Semantic Links for React Flow Knowledge Graph */
export const captureLinks = pgTable(
  "capture_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceCaptureId: uuid("source_capture_id")
      .notNull()
      .references(() => captures.id, { onDelete: "cascade" }),
    targetCaptureId: uuid("target_capture_id")
      .notNull()
      .references(() => captures.id, { onDelete: "cascade" }),
    sharedTopic: text("shared_topic").notNull(),
    similarityScore: real("similarity_score").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("capture_links_pair_uidx").on(
      table.sourceCaptureId,
      table.targetCaptureId,
      table.sharedTopic,
    ),
  ],
);

/** 5. Custom Built-In Calendar & Human-in-the-Loop Reminders (No Google dependency) */
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    captureId: uuid("capture_id").references(() => captures.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    location: text("location"),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    status: calendarStatusEnum("status").notNull().default("pending_approval"),
    priority: priorityEnum("priority").notNull().default("medium"),
    reminderMinutesBefore: integer("reminder_minutes_before").notNull().default(15),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("calendar_events_user_window_idx").on(table.userId, table.startAt, table.endAt),
    index("calendar_events_status_idx").on(table.status, table.startAt),
  ],
);

/** 6. BullMQ Async Slow-Path Job & Dead-Letter Queue (DLQ) Audit Table */
export const ingestionJobs = pgTable(
  "ingestion_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    captureId: uuid("capture_id")
      .notNull()
      .references(() => captures.id, { onDelete: "cascade" }),
    queueName: text("queue_name").notNull().default("capture-slow-path"),
    bullJobId: text("bull_job_id").notNull(),
    attempts: integer("attempts").notNull().default(0),
    status: jobStatusEnum("status").notNull().default("queued"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("ingestion_jobs_capture_idx").on(table.captureId),
    index("ingestion_jobs_status_idx").on(table.status),
  ],
);

/* -------------------------------------------------------------------------- */
/* Drizzle ORM Relations                                                      */
/* -------------------------------------------------------------------------- */

export const usersRelations = relations(users, ({ many }) => ({
  captures: many(captures),
  calendarEvents: many(calendarEvents),
}));

export const capturesRelations = relations(captures, ({ one, many }) => ({
  user: one(users, { fields: [captures.userId], references: [users.id] }),
  chunks: many(captureChunks),
  calendarEvents: many(calendarEvents),
  ingestionJobs: many(ingestionJobs),
}));

export const captureChunksRelations = relations(captureChunks, ({ one }) => ({
  capture: one(captures, { fields: [captureChunks.captureId], references: [captures.id] }),
}));

export const calendarEventsRelations = relations(calendarEvents, ({ one }) => ({
  user: one(users, { fields: [calendarEvents.userId], references: [users.id] }),
  capture: one(captures, { fields: [calendarEvents.captureId], references: [captures.id] }),
}));

export type UserRow = typeof users.$inferSelect;
export type CaptureRow = typeof captures.$inferSelect;
export type CaptureChunkRow = typeof captureChunks.$inferSelect;
export type CaptureLinkRow = typeof captureLinks.$inferSelect;
export type CalendarEventRow = typeof calendarEvents.$inferSelect;
export type IngestionJobRow = typeof ingestionJobs.$inferSelect;
