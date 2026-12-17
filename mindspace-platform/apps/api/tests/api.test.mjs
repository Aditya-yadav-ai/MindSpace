import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import test from "node:test";

process.env["MINDSPACE_INMEMORY_ONLY"] = "1";
process.env["MINDSPACE_STREAM_DELAY_MS"] = "10";

const { filterRelevantMatches } = await import("@mindspace/db");
const { buildApiServer } = await import("../dist/server.js");
const { scrubPii } = await import("../dist/services/pii-scrubber.js");
const { computeSemanticHash, normalizeUrlForCache } = await import("../dist/services/redis.js");
const { runSlowPathProcessing } = await import("../dist/workers/capture-worker.js");

test("Phase 2 — @mindspace/api Security, Caching, Rate Limiting, SSE Abort & Calendar", async (t) => {
  const ctx = await buildApiServer({ enableWorker: false, rateLimitCapacity: 10 });
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  const addr = ctx.app.server.address();
  const port = typeof addr === "object" && addr ? addr.port : 4000;
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await ctx.app.close();
  });

  await t.test("1. PII Scrubber redacts emails, API keys, passwords, cards, and SSNs", () => {
    const raw =
      "Contact john.doe@acme.io with key sk-1234567890abcdefghijklmnop password=supersecret ssn 123-45-6789";
    const res = scrubPii(raw);
    assert.ok(res.redactionCount >= 4);
    assert.equal(res.scrubbedText.includes("john.doe@acme.io"), false);
    assert.equal(res.scrubbedText.includes("sk-1234567890"), false);
    assert.equal(res.scrubbedText.includes("supersecret"), false);
    assert.equal(res.scrubbedText.includes("123-45-6789"), false);
  });

  await t.test("2. URL normalization produces identical semantic cache hashes across tracking params", () => {
    const a = normalizeUrlForCache("https://example.com/article?utm_source=x&id=42#top");
    const b = normalizeUrlForCache("https://example.com/article?id=42&fbclid=123");
    assert.equal(a, b);
    assert.equal(
      computeSemanticHash(a, "MindSpace hybrid RAG"),
      computeSemanticHash(b, "MindSpace  hybrid   RAG"),
    );
  });

  await t.test("3. Enforces X-Idempotency-Key (400 when missing) and streams SSE with X-Cache: MISS then HIT", async () => {
    const missingIdem = await fetch(`${baseUrl}/v1/captures/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://docs.mindspace.local/post",
        title: "Streaming Architecture",
        scrubbedText: "MindSpace processes SSE streaming tokens in Fastify while queuing embeddings cleanly.",
      }),
    });
    assert.equal(missingIdem.status, 400);

    // First capture -> X-Cache: MISS
    const res1 = await fetch(`${baseUrl}/v1/captures/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Idempotency-Key": "idem-key-1",
      },
      body: JSON.stringify({
        url: "https://docs.mindspace.local/post?utm_source=newsletter",
        title: "Streaming Architecture",
        scrubbedText:
          "MindSpace processes SSE streaming tokens in Fastify while queuing embeddings cleanly. Review meeting scheduled tomorrow.",
      }),
    });
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get("x-cache"), "MISS");
    assert.equal(res1.headers.get("x-ratelimit-remaining"), "9");
    const body1 = await res1.text();
    assert.ok(body1.includes('"type":"meta"'));
    assert.ok(body1.includes('"type":"token"'));
    assert.ok(body1.includes('"type":"proposal"'));
    assert.ok(body1.includes('"type":"done"'));

    // Same URL without utm_source + new idempotency key -> Semantic Cache X-Cache: HIT!
    const res2 = await fetch(`${baseUrl}/v1/captures/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Idempotency-Key": "idem-key-2",
      },
      body: JSON.stringify({
        url: "https://docs.mindspace.local/post",
        title: "Streaming Architecture",
        scrubbedText:
          "MindSpace processes SSE streaming tokens in Fastify while queuing embeddings cleanly. Review meeting scheduled tomorrow.",
      }),
    });
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get("x-cache"), "HIT");
    assert.equal(res2.headers.get("x-ratelimit-remaining"), "8");
    const body2 = await res2.text();
    assert.ok(body2.includes('"cacheHit":true'));
  });

  await t.test("4. SSE client disconnect cleanly aborts stream via req.raw.on('close') without leaking tokens", async () => {
    await new Promise((resolve, reject) => {
      const req = http.request(
        `${baseUrl}/v1/captures/stream`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Idempotency-Key": "idem-abort-test",
          },
        },
        (res) => {
          assert.equal(res.statusCode, 200);
          res.once("data", () => {
            // Abort immediately after first SSE frame arrives
            req.destroy();
            setTimeout(resolve, 120);
          });
        },
      );
      req.on("error", (err) => {
        if (err.code === "ECONNRESET" || err.message.includes("aborted")) return;
        reject(err);
      });
      req.write(
        JSON.stringify({
          url: "https://example.com/long-article",
          title: "Long Article To Abort",
          scrubbedText:
            "Sentence one is sufficiently long for extractive streaming tokens in test. Sentence two continues streaming words cleanly. Sentence three also exists to keep stream open until aborted.",
        }),
      );
      req.end();
    });

    const metricsRes = await fetch(`${baseUrl}/metrics`);
    const metrics = await metricsRes.json();
    assert.ok(metrics.abortedStreams >= 1, `Expected abortedStreams >= 1, got ${metrics.abortedStreams}`);
  });

  await t.test("5. Token Bucket enforces per-user rate limiting (429 when exhausted)", async () => {
    const rlUser = crypto.randomUUID();
    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        fetch(`${baseUrl}/v1/captures/stream`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Idempotency-Key": `rl-burst-${i}`,
            "X-MindSpace-User": rlUser,
          },
          body: JSON.stringify({
            url: `https://example.com/rl-${i}`,
            title: "Rate Limit Test",
            scrubbedText: "Short text.",
          }),
        }),
      ),
    );
    const blocked = responses.find((r) => r.status === 429);
    assert.ok(blocked, `Expected at least one 429 in burst of 12, got statuses: ${responses.map((r) => r.status).join(",")}`);
    assert.equal(blocked.headers.get("x-ratelimit-remaining"), "0");
    await Promise.all(responses.map((r) => r.text().catch(() => "")));
  });

  await t.test("6. Slow-path worker rejects permanent errors cleanly for DLQ routing", async () => {
    await assert.rejects(
      () =>
        runSlowPathProcessing({
          captureId: "10000000-0000-4000-8000-000000000999",
          userId: "00000000-0000-4000-8000-000000000001",
          title: "Failure Job",
          scrubbedText: "Will move to DLQ after max attempts.",
          proposals: [],
          forceFailForTest: true,
        }),
      /DLQ verification/,
    );
  });

  await t.test("7. Custom Calendar detects overlapping conflicts without external Google dependency", async () => {
    const t1Start = new Date(Date.now() + 7_200_000).toISOString();
    const t1End = new Date(Date.now() + 10_800_000).toISOString();
    const t2Start = new Date(Date.now() + 9_000_000).toISOString();
    const t2End = new Date(Date.now() + 12_600_000).toISOString();

    await fetch(`${baseUrl}/v1/calendar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Design Sync", startAt: t1Start, endAt: t1End, status: "scheduled" }),
    });
    await fetch(`${baseUrl}/v1/calendar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Overlapping Review", startAt: t2Start, endAt: t2End, status: "scheduled" }),
    });

    const listRes = await fetch(`${baseUrl}/v1/calendar`);
    const listJson = await listRes.json();
    assert.equal(listJson.ok, true);
    assert.equal(listJson.conflictIds.length, 2);
  });

  await t.test("8. POST /v1/summarize strips divider noise and formats readable Markdown bullets", async () => {
    const sumRes = await fetch(`${baseUrl}/v1/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Hybrid Search Evaluation",
        text: [
          "========================================",
          "[01] MATCH GT : Hybrid RRF blends PostgreSQL BM25 keyword scores with pgvector cosine similarity.",
          "----------------------------------------",
          "React Flow renders interactive semantic capture clusters with edge labels for topic links.",
        ].join("\n"),
      }),
    });
    assert.equal(sumRes.status, 200);
    const json = await sumRes.json();
    assert.equal(json.ok, true);
    assert.equal(json.summaryMarkdown.includes("===="), false);
    assert.equal(json.summaryMarkdown.includes("[01] MATCH"), false);
    assert.equal(json.summaryMarkdown.includes("GT :"), false);
    assert.ok(json.summaryMarkdown.includes("- "));
  });

  await t.test("9. Hybrid search relevance threshold filters unrelated documents cleanly", async () => {
    const filtered = filterRelevantMatches([
      { chunkId: "reactflow", bm25Score: 0.42, vectorScore: 0.78, rrfScore: 0.032 },
      { chunkId: "goa-flight", bm25Score: 0, vectorScore: 0.06, rrfScore: 0.016 },
    ]);
    assert.deepEqual(
      filtered.map((m) => m.chunkId),
      ["reactflow"],
    );

    const ragRes = await fetch(`${baseUrl}/v1/rag/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "How does React Flow render semantic knowledge nodes?",
        limit: 5,
      }),
    });
    assert.equal(ragRes.status, 200);
    const ragJson = await ragRes.json();
    assert.equal(
      ragJson.citations.some((c) => /streaming architecture/i.test(c.captureTitle)),
      false,
    );

    const summarizeViaChatRes = await fetch(`${baseUrl}/v1/rag/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "what is this page about",
        activePage: {
          title: "Gemini Hydrogen Release",
          text: "Hydrogen updates enable modular reasoning pipelines across live documents. Developers can query captures using natural language prompts with grounded citations.",
        },
      }),
    });
    assert.equal(summarizeViaChatRes.status, 200);
    const sumChatJson = await summarizeViaChatRes.json();
    assert.equal(sumChatJson.mode, "llm_page_summary");
    assert.ok(sumChatJson.answer.includes("**Overview") && sumChatJson.answer.includes("**Core Themes**"));
    assert.equal(sumChatJson.answer.includes("Based on"), false);
    assert.equal(sumChatJson.answer.includes("..."), false);

    // Explicitly require /v1/rag/synthesize route as well (RED until added)
    const synthEndpointRes = await fetch(`${baseUrl}/v1/rag/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "summarize",
        activePage: {
          title: "Gemini Hydrogen Release",
          text: "Hydrogen updates enable modular reasoning pipelines across live documents.",
        },
      }),
    });
    assert.equal(synthEndpointRes.status, 200);
    const synthJson = await synthEndpointRes.json();
    assert.equal(synthJson.ok, true);
    assert.ok(synthJson.answer.includes("- "));

    // Greeting query ("hlo") must reply conversationally without pulling unrelated RAG citations
    const hiRes = await fetch(`${baseUrl}/v1/rag/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "hlo" }),
    });
    assert.equal(hiRes.status, 200);
    const hiJson = await hiRes.json();
    assert.equal(hiJson.mode, "conversational_llm");
    assert.deepEqual(hiJson.citations, []);
    assert.equal(/streaming architecture/i.test(hiJson.answer), false);

    // Active capture screenshot payload must validate & select multimodal vision model cleanly
    const visionChatRes = await fetch(`${baseUrl}/v1/rag/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "explain this diagram on screen",
        activeCapture: {
          title: "Distributed Cache Architecture Video",
          url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
          text: "Video explains Redis Token Bucket and HNSW embeddings.",
          screenshotDataUrl:
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        },
      }),
    });
    assert.equal(visionChatRes.status, 200);
    const visionChatJson = await visionChatRes.json();
    assert.equal(visionChatJson.ok, true);
    assert.ok(visionChatJson.answer.length > 0);

    // Contract validation: malformed payload returns 400
    const badSynthesizeRes = await fetch(`${baseUrl}/v1/rag/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "x", intent: "unsupported_intent" }),
    });
    assert.equal(badSynthesizeRes.status, 400);

    // Distinct intent responses via /v1/rag/synthesize
    const ctxPayload = {
      title: "Streams Architecture",
      url: "https://www.youtube.com/watch?v=demo123",
      text: "[00:15] Redis Streams uses consumer groups. [01:20] Dead-letter queues isolate failures.",
    };
    const synthUser = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const sumIntent = await (
      await fetch(`${baseUrl}/v1/rag/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-MindSpace-User": synthUser },
        body: JSON.stringify({ query: "Summarize video", intent: "summarize", activeCapture: ctxPayload }),
      })
    ).json();
    const takeIntent = await (
      await fetch(`${baseUrl}/v1/rag/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-MindSpace-User": synthUser },
        body: JSON.stringify({ query: "Key takeaways", intent: "takeaways", activeCapture: ctxPayload }),
      })
    ).json();
    const quizIntent = await (
      await fetch(`${baseUrl}/v1/rag/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-MindSpace-User": synthUser },
        body: JSON.stringify({ query: "Quiz me", intent: "quiz", activeCapture: ctxPayload }),
      })
    ).json();
    assert.notEqual(sumIntent.answer, takeIntent.answer);
    assert.notEqual(takeIntent.answer, quizIntent.answer);
    assert.ok(quizIntent.answer.includes("Answer Key"));

    // Live SSE streaming endpoint /v1/rag/synthesize/stream
    const streamSynthRes = await fetch(`${baseUrl}/v1/rag/synthesize/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-MindSpace-User": synthUser },
      body: JSON.stringify({
        query: "Key takeaways",
        intent: "takeaways",
        activeCapture: ctxPayload,
      }),
    });
    assert.equal(streamSynthRes.status, 200);
    assert.ok((streamSynthRes.headers.get("content-type") || "").includes("text/event-stream"));
    const streamBody = await streamSynthRes.text();
    assert.ok(streamBody.includes('data: {"token":'));
    assert.ok(streamBody.includes('"done":true'));

    // Observability metrics endpoint /v1/metrics
    const metricsRes = await fetch(`${baseUrl}/v1/metrics`, {
      headers: { Origin: "http://localhost:3000" },
    });
    assert.equal(metricsRes.status, 200);
    const metricsJson = await metricsRes.json();
    assert.equal(metricsJson.ok, true);
    assert.equal(typeof metricsJson.totalRequests, "number");
    assert.equal(typeof metricsJson.groqCalls, "number");
    assert.equal(typeof metricsJson.visionCalls, "number");
    assert.equal(typeof metricsJson.avgLatencyMs, "number");
    assert.equal(typeof metricsJson.rateLimitBlocks, "number");

    // Semantic Cache MISS -> HIT on POST /v1/rag/synthesize and /v1/rag/synthesize/stream
    const cacheUser = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const cacheBody = JSON.stringify({
      query: "Summarize video cleanly",
      intent: "summarize",
      activeCapture: {
        title: "Distributed Cache Deep Dive",
        url: "https://example.com/cache?utm_source=twitter",
        text: "Deterministic Redis semantic cache minimizes duplicate Groq inference cleanly.",
      },
    });
    const missRes = await fetch(`${baseUrl}/v1/rag/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-MindSpace-User": cacheUser },
      body: cacheBody,
    });
    assert.equal(missRes.status, 200);
    assert.equal(missRes.headers.get("x-mindspace-cache"), "MISS");

    const hitRes = await fetch(`${baseUrl}/v1/rag/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-MindSpace-User": cacheUser },
      body: cacheBody,
    });
    assert.equal(hitRes.status, 200);
    assert.equal(hitRes.headers.get("x-mindspace-cache"), "HIT");

    const streamHitRes = await fetch(`${baseUrl}/v1/rag/synthesize/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-MindSpace-User": cacheUser },
      body: cacheBody,
    });
    assert.equal(streamHitRes.status, 200);
    assert.equal(streamHitRes.headers.get("x-mindspace-cache"), "HIT");
    const hitSse = await streamHitRes.text();
    assert.ok(hitSse.includes('"cached":true'));

    const postCacheMetrics = await (
      await fetch(`${baseUrl}/v1/metrics`, { headers: { Origin: "http://localhost:3000" } })
    ).json();
    assert.ok(postCacheMetrics.cacheHits >= 2);
  });
});
