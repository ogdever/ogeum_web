import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

process.env.VERCEL = "1";
process.env.SUPABASE_URL = "https://fixture.invalid";
process.env.SUPABASE_SECRET_KEY = "fixture-secret";
process.env.SUPABASE_PUBLISHABLE_KEY = "fixture-public";

const realFetch = globalThis.fetch;
let deleteQuery: URLSearchParams | null = null;
let removedFiles: string[] = [];

globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  assert.equal(url.origin, "https://fixture.invalid");
  const method = init?.method || "GET";
  const headers = new Headers(init?.headers);
  if (url.pathname === "/auth/v1/user") {
    const ok = headers.get("authorization") === "Bearer admin-token";
    return Response.json(ok ? { id: "admin" } : { error: "unauthorized" }, { status: ok ? 200 : 401 });
  }
  if (url.pathname === "/rest/v1/schedules" && method === "DELETE") {
    deleteQuery = url.searchParams;
    return Response.json([
      { id: 1, file_path: JSON.stringify(["2026/a.hwp", "2026/b.pdf"]) },
      { id: 2, file_path: null },
    ]);
  }
  if (url.pathname === "/rest/v1/repairs" && method === "DELETE") {
    deleteQuery = url.searchParams;
    return Response.json([{ id: 7 }]);
  }
  if (url.pathname === "/storage/v1/object/attachments" && method === "DELETE") {
    removedFiles.push(...JSON.parse(String(init?.body)).prefixes);
    return Response.json([]);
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

async function request(mode: "express" | "vercel", body: unknown, admin = true) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (admin) headers.authorization = "Bearer admin-token";
  const path = "/api/admin/range-delete";
  if (mode === "express") {
    const response = await realFetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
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
  await vercelHandler({ method: "POST", url: path, headers, body }, response);
  return { status, body: result as Record<string, unknown> };
}

for (const mode of ["express", "vercel"] as const) {
  test(`${mode}: schedule range delete removes rows in range and their attachments`, async () => {
    deleteQuery = null;
    removedFiles = [];
    assert.equal((await request(mode, { type: "schedules", start: "2026-11-01", end: "2026-11-30" }, false)).status, 403);
    assert.equal(deleteQuery, null);
    assert.equal((await request(mode, { type: "schedules", start: "2026-12-01", end: "2026-11-01" })).status, 400);

    const res = await request(mode, { type: "schedules", start: "2026-11-01", end: "2026-11-30" });
    assert.equal(res.status, 200);
    assert.equal(res.body.deletedCount, 2);
    assert.equal(res.body.fileError, undefined);
    assert.deepEqual(deleteQuery?.getAll("date"), ["gte.2026-11-01", "lte.2026-11-30"]);
    assert.deepEqual(removedFiles.sort(), ["2026/a.hwp", "2026/b.pdf"]);
  });

  test(`${mode}: other targets do not touch storage`, async () => {
    removedFiles = [];
    const res = await request(mode, { type: "repairs", start: "2026-11-01", end: "2026-11-30" });
    assert.equal(res.status, 200);
    assert.equal(res.body.deletedCount, 1);
    assert.deepEqual(removedFiles, []);
  });
}

test.after(() => server.close());
