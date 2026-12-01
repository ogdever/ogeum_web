import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

process.env.VERCEL = "1";
process.env.SUPABASE_URL = "https://fixture.invalid";
process.env.SUPABASE_SECRET_KEY = "fixture-secret";
process.env.SUPABASE_PUBLISHABLE_KEY = "fixture-public";

const realFetch = globalThis.fetch;
let inserted: Record<string, unknown> | null = null;

globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  assert.equal(url.origin, "https://fixture.invalid");
  const method = init?.method || "GET";
  if (url.pathname === "/rest/v1/home_letters" && method === "GET") return Response.json([]);
  if (url.pathname === "/rest/v1/admin_settings" && method === "GET") return Response.json([]);
  if (url.pathname === "/rest/v1/home_letters" && method === "POST") {
    inserted = JSON.parse(String(init?.body));
    return new Response(null, { status: 201 });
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

async function save(mode: "express" | "vercel", extra: Record<string, unknown>) {
  inserted = null;
  const body = { issue_date: "2026-12-01", title: "테스트", has_survey: false, publisher: "교무부", ...extra };
  const headers = { "content-type": "application/json" };
  if (mode === "express") {
    const response = await realFetch(`http://127.0.0.1:${port}/api/letters`, { method: "POST", headers, body: JSON.stringify(body) });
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
  await vercelHandler({ method: "POST", url: "/api/letters", headers, body }, response);
  return { status, body: result as Record<string, unknown> };
}

for (const mode of ["express", "vercel"] as const) {
  test(`${mode}: paper print '기타' is stored after grades`, async () => {
    assert.equal((await save(mode, { print_grades: ["1학년", "3학년"] })).status, 200);
    assert.equal(inserted?.print_grades, "1학년,3학년");

    assert.equal((await save(mode, { print_grades: ["2학년"], print_other: " 학부모회,\n임원 10부 " })).status, 200);
    assert.equal(inserted?.print_grades, "2학년,기타: 학부모회, 임원 10부");

    assert.equal((await save(mode, { print_grades: [], print_other: "교직원용" })).status, 200);
    assert.equal(inserted?.print_grades, "기타: 교직원용");

    const empty = await save(mode, { print_grades: ["1학년"], print_other: "   " });
    assert.equal(empty.status, 400);
    assert.equal(inserted, null);

    // 이전 버전 앱(print_other 없음)도 그대로 저장
    assert.equal((await save(mode, { print_grades: ["전학년"] })).status, 200);
    assert.equal(inserted?.print_grades, "전학년");
  });
}

test.after(() => server.close());
