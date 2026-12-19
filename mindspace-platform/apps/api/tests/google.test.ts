import assert from "node:assert/strict";
import test from "node:test";

process.env["MINDSPACE_INMEMORY_ONLY"] = "1";

const { buildApiServer } = await import("../dist/server.js");
const { isGmailDraftIntent } = await import("../dist/services/llm.js");
const {
  createGmailDraft,
  resetInMemoryGoogleStoreForTests,
  saveGoogleConnectionForTests,
} = await import("../dist/services/google-oauth.js");

test("Gmail Draft Intent, OAuth Gating, drafts.create & Audit Trail", async (t) => {
  const prevClientId = process.env["GOOGLE_CLIENT_ID"];
  const prevClientSecret = process.env["GOOGLE_CLIENT_SECRET"];
  delete process.env["GOOGLE_CLIENT_ID"];
  delete process.env["GOOGLE_CLIENT_SECRET"];
  resetInMemoryGoogleStoreForTests();

  const ctx = await buildApiServer({ enableWorker: false, rateLimitCapacity: 20 });
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  const addr = ctx.app.server.address();
  const port = typeof addr === "object" && addr ? addr.port : 4002;
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    if (prevClientId !== undefined) process.env["GOOGLE_CLIENT_ID"] = prevClientId;
    else delete process.env["GOOGLE_CLIENT_ID"];
    if (prevClientSecret !== undefined) process.env["GOOGLE_CLIENT_SECRET"] = prevClientSecret;
    else delete process.env["GOOGLE_CLIENT_SECRET"];
    resetInMemoryGoogleStoreForTests();
    await ctx.app.close();
  });

  await t.test("1. isGmailDraftIntent matches natural draft requests without matching regular summaries", () => {
    assert.equal(
      isGmailDraftIntent("can u create a email and made it in draft of my mail"),
      true,
    );
    assert.equal(isGmailDraftIntent("Write an email draft to team@acme.com about Q4"), true);
    assert.equal(isGmailDraftIntent("Summarize this YouTube video"), false);
  });

  await t.test("2. Chat UI (/v1/rag/synthesize & stream) returns Connect Google OAuth prompt instead of generic template when unconfigured", async () => {
    const res = await fetch(`${baseUrl}/v1/rag/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "can u create a email and made it in draft of my mail",
        intent: "chat",
        activeCapture: {
          title: "MindSpace Release Notes",
          url: "https://example.com/mindspace",
          text: "MindSpace builds a Chrome MV3 assistant and RAG workspace.",
        },
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      mode: string;
      answer: string;
      googleAction?: { status: string; message: string };
    };
    assert.equal(body.googleAction?.status, "oauth_not_configured");
    assert.match(body.answer, /Connect Google/i);

    const streamRes = await fetch(`${baseUrl}/v1/rag/synthesize/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "can u create a email and made it in draft of my mail",
        intent: "chat",
        activeCapture: {
          title: "MindSpace Release Notes",
          url: "https://example.com/mindspace",
          text: "MindSpace builds a Chrome MV3 assistant and RAG workspace.",
        },
      }),
    });
    assert.equal(streamRes.status, 200);
    const sseText = await streamRes.text();
    assert.ok(sseText.includes('"oauth_not_configured"'));
  });

  await t.test("3. createGmailDraft encodes MIME base64url and calls Gmail users.drafts.create API", async () => {
    const calls: Array<{ url: string; method?: string; raw?: string; auth?: string }> = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const parsedBody = init?.body ? (JSON.parse(String(init.body)) as { message?: { raw?: string } }) : {};
      calls.push({
        url,
        method: init?.method,
        raw: parsedBody.message?.raw,
        auth: headers["Authorization"],
      });
      return new Response(
        JSON.stringify({ id: "draft_real_101", message: { id: "msg_real_202" } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const result = await createGmailDraft(
      "ya29.test_access_token",
      {
        to: "recipient@example.com",
        subject: "MindSpace Update",
        body: "Drafted automatically via MindSpace.",
      },
      fakeFetch,
    );

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://gmail.googleapis.com/gmail/v1/users/me/drafts");
    assert.equal(calls[0]?.method, "POST");
    assert.equal(calls[0]?.auth, "Bearer ya29.test_access_token");
    const decodedMime = Buffer.from(calls[0]?.raw || "", "base64url").toString("utf8");
    assert.match(decodedMime, /To: recipient@example\.com/);
    assert.match(decodedMime, /Subject: MindSpace Update/);
    assert.equal(result.draftId, "draft_real_101");
    assert.equal(result.webUrl, "https://mail.google.com/mail/u/0/#drafts/msg_real_202");
  });

  await t.test("4. Connected Google user hitting /v1/google/gmail/draft and /v1/agent/audit logs real execution", async () => {
    process.env["GOOGLE_CLIENT_ID"] = "test-client-id.apps.googleusercontent.com";
    process.env["GOOGLE_CLIENT_SECRET"] = "test-client-secret";
    const userId = "00000000-0000-4000-8000-000000000099";

    saveGoogleConnectionForTests(userId, {
      email: "aditya@example.com",
      accessToken: "ya29.valid_token",
      refreshToken: "1//refresh_token",
      expiresAtMs: Date.now() + 3_600_000,
      scopes: [
        "openid",
        "email",
        "profile",
        "https://www.googleapis.com/auth/gmail.compose",
      ],
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const targetUrl = String(input);
      if (targetUrl.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/drafts")) {
        return new Response(
          JSON.stringify({ id: "r_draft_999", message: { id: "m_msg_999" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      const draftRes = await fetch(`${baseUrl}/v1/google/gmail/draft`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-MindSpace-User": userId,
        },
        body: JSON.stringify({
          to: "team@example.com",
          subject: "MindSpace Sprint Notes",
          body: "Automated draft created from MindSpace.",
        }),
      });
      assert.equal(draftRes.status, 200);
      const draftJson = (await draftRes.json()) as {
        status: string;
        draftId?: string;
        webUrl?: string;
      };
      assert.equal(draftJson.status, "draft_created");
      assert.equal(draftJson.draftId, "r_draft_999");
      assert.equal(draftJson.webUrl, "https://mail.google.com/mail/u/0/#drafts/m_msg_999");

      const auditRes = await fetch(`${baseUrl}/v1/agent/audit`, {
        headers: { "X-MindSpace-User": userId },
      });
      assert.equal(auditRes.status, 200);
      const auditJson = (await auditRes.json()) as {
        ok: boolean;
        entries: Array<{ event: string; detail: string }>;
      };
      assert.equal(auditJson.ok, true);
      assert.ok(auditJson.entries.some((e) => e.event === "gmail_draft_created"));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
