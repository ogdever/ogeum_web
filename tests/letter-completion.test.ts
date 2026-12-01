import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";

process.env.VERCEL = "1";
process.env.SUPABASE_URL = "https://fixture.invalid";
process.env.SUPABASE_SECRET_KEY = "fixture-secret";
process.env.SUPABASE_PUBLISHABLE_KEY = "fixture-public";

const realFetch = globalThis.fetch;
let storedPassword: string | null = null;
let completed = false;
let updates = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  assert.equal(url.origin, "https://fixture.invalid");
  const method = init?.method || "GET";
  const headers = new Headers(init?.headers);
  if (url.pathname === "/auth/v1/user") {
    return Response.json(headers.get("authorization") === "Bearer admin-token" ? { id: "admin" } : { error: "unauthorized" }, { status: headers.get("authorization") === "Bearer admin-token" ? 200 : 401 });
  }
  if (url.pathname === "/rest/v1/admin_settings") {
    if (method === "POST") {
      storedPassword = JSON.parse(String(init?.body)).setting_value;
      return new Response(null, { status: 201 });
    }
    return Response.json(storedPassword === null ? [] : [{ setting_value: storedPassword }]);
  }
  if (url.pathname === "/rest/v1/home_letters" && method === "PATCH") {
    if (url.searchParams.get("id") !== "eq.1") return Response.json(null);
    const body = JSON.parse(String(init?.body));
    completed = body.is_completed;
    assert.equal(body.completed_at === null, !completed);
    updates++;
    return Response.json({ id: 1 });
  }
  throw new Error(`Unexpected request: ${method} ${url.pathname}`);
};

const { default: app } = await import("../server");
const { default: vercelHandler } = await import("../api/[...route]");
const server = createServer(app);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
assert.ok(address && typeof address !== "string");
const port = address.port;

async function request(mode: "express" | "vercel", path: string, method = "GET", body?: unknown, admin = false) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (admin) headers.authorization = "Bearer admin-token";
  if (mode === "express") {
    const response = await realFetch(`http://127.0.0.1:${port}${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  let status = 200;
  let result: unknown;
  const response = {
    status(code: number) { status = code; return this; },
    json(value: unknown) { result = value; },
    send(value: string) { result = value; },
    setHeader() {},
    end(value?: string) { result = value; },
  };
  await vercelHandler({ method, url: path, headers, body }, response);
  return { status, body: result as Record<string, unknown> };
}

for (const mode of ["express", "vercel"] as const) {
  test(`${mode}: administrator sets password; each completion and cancellation verifies it`, async () => {
    storedPassword = null;
    completed = false;
    updates = 0;
    assert.equal((await request(mode, "/api/letters/completion-password/status")).body.passwordProtectedCompletion, true);
    assert.equal((await request(mode, "/api/letters/1/complete", "PATCH", { completed: true, password: "012" })).status, 403);
    assert.equal((await request(mode, "/api/admin-settings/letter-completion-password", "POST", { password: "012" })).status, 403);
    for (const password of ["12", "1234", "abc", 123]) {
      assert.equal((await request(mode, "/api/admin-settings/letter-completion-password", "POST", { password }, true)).status, 400);
    }
    assert.equal((await request(mode, "/api/admin-settings/letter-completion-password", "POST", { password: "012" }, true)).status, 200);
    assert.equal((await request(mode, "/api/letters/1/complete", "PATCH", { completed: true })).status, 403);
    assert.equal((await request(mode, "/api/letters/1/complete", "PATCH", { completed: true, password: "999" })).status, 403);
    assert.equal(updates, 0);
    assert.equal((await request(mode, "/api/letters/1/complete", "PATCH", { completed: true, password: "012" })).status, 200);
    assert.equal(completed, true);
    assert.equal((await request(mode, "/api/letters/1/complete", "PATCH", { completed: false })).status, 403);
    assert.equal(completed, true);
    assert.equal((await request(mode, "/api/letters/1/complete", "PATCH", { completed: false, password: "012" })).status, 200);
    assert.equal(completed, false);
    assert.equal((await request(mode, "/api/admin-settings/letter-completion-password", "POST", { password: "456" }, true)).status, 200);
    assert.equal((await request(mode, "/api/letters/1/complete", "PATCH", { completed: true, password: "012" })).status, 403);
    assert.equal((await request(mode, "/api/letters/99/complete", "PATCH", { completed: true, password: "456" })).status, 404);
    assert.equal((await request(mode, "/api/letters/1/complete", "PATCH", { password: "456" })).status, 400);
    assert.equal(updates, 2);
  });
}

test.after(async () => {
  server.close();
  await once(server, "close");
  globalThis.fetch = realFetch;
});
