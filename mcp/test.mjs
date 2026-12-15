// Smoke test: node mcp/test.mjs   (spawns server.mjs over stdio, asserts on responses)
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
import { readFileSync } from "node:fs";
import { reviewProviderStatus } from "./sdd.mjs";
const env = { ...process.env, BLUEPRINT_REVIEW_COMMAND: `"${process.execPath}" "${join(here, "fixtures", "mock-reviewer.mjs")}"` };
delete env.BLUEPRINT_REVIEW_BASE_URL;
const srv = spawn(process.execPath, [join(here, "server.mjs")], { stdio: ["pipe", "pipe", "inherit"], env });

let buf = "";
const pending = new Map();
srv.stdout.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) !== -1) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    const msg = JSON.parse(line);
    pending.get(msg.id)?.(msg); pending.delete(msg.id);
  }
});
let nextId = 1;
const call = (method, params) => new Promise((res) => {
  const id = nextId++; pending.set(id, res);
  srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
});
const tool = async (name, args) => (await call("tools/call", { name, arguments: args })).result;

const lint = async (...eps) => JSON.parse((await tool("lint_api_endpoints", { endpoints: eps })).content[0].text);
const rules = (r) => r.findings.map((f) => `${f.rule}:${f.severity}`);

let passed = 0;
const t = async (name, fn) => { await fn(); passed++; console.log("ok -", name); };

await t("initialize", async () => {
  const r = (await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } })).result;
  assert.equal(r.serverInfo.name, "blueprint-projects");
  assert.ok(r.capabilities.tools);
  srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
});

await t("tools/list has 9 tools", async () => {
  const r = (await call("tools/list", {})).result;
  assert.deepEqual(r.tools.map((x) => x.name).sort(),
    ["adversarial_review", "blueprint_check_spec", "blueprint_plan_waves", "get_api_rule", "get_pattern",
     "lint_api_endpoints", "list_topics", "recommend_pattern", "review_provider_status"]);
});

await t("list_topics covers 8 + 8", async () => {
  const txt = (await tool("list_topics", {})).content[0].text;
  for (const n of ["Singleton", "Factory Method", "Builder", "Adapter", "Decorator", "Facade", "Observer", "Strategy",
    "Nombres claros", "Idempotencia", "Paginación", "Filtrar y ordenar", "Rutas de recursos", "Rate limiting", "Versionado", "Seguridad"])
    assert.ok(txt.includes(n), n);
});

await t("get_pattern fuzzy + unknown", async () => {
  assert.match((await tool("get_pattern", { name: "Factory" })).content[0].text, /email, SMS o push/);
  assert.match((await tool("get_pattern", { name: "Decorator" })).content[0].text, /BufferedReader/);
  assert.equal((await tool("get_pattern", { name: "visitor" })).isError, true);
});

await t("recommend_pattern", async () => {
  const a = (await tool("recommend_pattern", { problem: "switch sobre el método de pago: tarjeta, PayPal o Bizum" })).content[0].text;
  assert.match(a.split("\n")[0], /Strategy/);
  const b = (await tool("recommend_pattern", { problem: "external API returns XML but my app expects JSON" })).content[0].text;
  assert.match(b.split("\n")[0], /Adapter/);
  const c = (await tool("recommend_pattern", { problem: "when an order changes notify every listener" })).content[0].text;
  assert.match(c.split("\n")[0], /Observer/);
});

await t("get_api_rule by number and id", async () => {
  assert.match((await tool("get_api_rule", { rule: "6" })).content[0].text, /Retry-After/);
  assert.match((await tool("get_api_rule", { rule: "idempotency" })).content[0].text, /Idempotency-Key/);
});

await t("lint: slide's good examples are clean of errors/warnings", async () => {
  const r = await lint(
    "GET /api/v1/productos?limit=20&cursor=abc",
    "GET /api/v1/productos/42",
    "PUT /api/v1/productos/42",
    "DELETE /api/v1/productos/42",
    "GET /api/v1/carritos/123/productos/321",
    "GET /api/v1/productos?talla=M&sort=-fecha&limit=20&cursor=x",
  );
  assert.equal(r.summary.error, 0, JSON.stringify(r, null, 1));
  assert.equal(r.summary.warning, 0, JSON.stringify(r, null, 1));
});

await t("lint: /api/getProductos", async () => {
  const [r] = (await lint("GET /api/getProductos")).results;
  assert.ok(rules(r).includes("naming:error"));
  assert.ok(rules(r).includes("versioning:warning"));
  assert.equal(r.suggested, "GET /api/v1/productos");
});

await t("lint: /api/borrarProducto?id=42 -> DELETE /api/v1/productos/42", async () => {
  const [r] = (await lint("GET /api/borrarProducto?id=42")).results;
  assert.ok(rules(r).includes("naming:error"));
  assert.equal(r.suggested, "DELETE /api/v1/productos/42");
});

await t("lint: query relation, depth, sort, security, idempotency", async () => {
  const r = (await lint(
    "GET /api/v1/productos?carrito_id=123&producto_id=321",
    "GET /api/v1/tiendas/1/carritos/123/productos/321",
    "GET /api/v1/productos?orderBy=fecha&limit=10",
    "GET http://shop.com/api/v1/pedidos?token=abc",
    "POST /api/v1/pagos",
    "GET /api/v1/producto/42",
  )).results;
  assert.ok(rules(r[0]).includes("nested-routes:info"));
  assert.ok(rules(r[1]).includes("nested-routes:warning"));
  assert.ok(rules(r[2]).includes("filter-sort:info"));
  assert.equal(r[3].findings.filter((f) => f.rule === "security" && f.severity === "error").length, 2);
  assert.ok(rules(r[4]).includes("idempotency:warning"));
  assert.ok(rules(r[5]).includes("naming:warning"));
});

// ---------------- DABI / spec-driven ----------------
const json = async (name, args) => { const r = await tool(name, args); assert.ok(!r.isError, r.content[0].text); return JSON.parse(r.content[0].text); };

await t("check_spec: good spec is ready, ids extracted, API linted", async () => {
  const r = await json("blueprint_check_spec", { spec_markdown: readFileSync(join(here, "fixtures", "good-spec.md"), "utf8") });
  assert.equal(r.ready, true, JSON.stringify(r.issues, null, 1));
  assert.deepEqual(r.ids.ac, ["AC-1", "AC-2"]);
  assert.deepEqual(r.ids.fr, ["FR-1", "FR-2"]);
  assert.equal(r.apiLint.endpoints, 4);
  assert.equal(r.apiLint.error, 0);
});

await t("check_spec: bad spec blocked", async () => {
  const bad = `# Blueprint: x\n## Goal\nMake it fast and user-friendly.\n## Functional requirements\n- FR-1: list users\n- FR-2: delete users\n` +
    `## Acceptance criteria\n- AC-1: users load quickly\n## API\n- GET /api/getUsers?token=abc\n## Open questions\n- Which DB?\n`;
  const r = await json("blueprint_check_spec", { spec_markdown: bad });
  assert.equal(r.ready, false);
  const msgs = r.issues.map((i) => `${i.severity}:${i.section}:${i.message}`).join("\n");
  for (const needle of ["error:scope", "Vague wording", "not clearly testable", "FR-2 has no acceptance", "unresolved open question", "error:api"])
    assert.ok(msgs.includes(needle), `${needle}\n${msgs}`);
});

await t("plan_waves: valid graph -> waves", async () => {
  const r = await json("blueprint_plan_waves", {
    acceptance_criteria: ["AC-1", "AC-2"],
    tasks: [
      { id: "T1", title: "contracts", files: ["src/domain/"] },
      { id: "T2", depends_on: ["T1"], files: ["src/cart/CartController.java"], covers: ["AC-1"] },
      { id: "T3", depends_on: ["T1"], files: ["src/pay/"], covers: ["AC-2"] },
      { id: "T4", depends_on: ["T2", "T3"], files: ["src/it/CheckoutIT.java"], covers: ["AC-1", "AC-2"] },
    ],
  });
  assert.equal(r.valid, true, JSON.stringify(r.issues));
  assert.deepEqual(r.waves.map((w) => w.tasks), [["T1"], ["T2", "T3"], ["T4"]]);
  assert.equal(r.maxParallelism, 2);
});

await t("plan_waves: cycle, file clash, uncovered AC, unknown dep", async () => {
  const r = await json("blueprint_plan_waves", {
    acceptance_criteria: ["AC-1", "AC-9"],
    tasks: [
      { id: "A", files: ["src/x/"], covers: ["AC-1"] },
      { id: "B", files: ["src/x/Y.java"] },
      { id: "C", depends_on: ["D"], files: ["c"] },
      { id: "D", depends_on: ["C"], files: ["d"] },
      { id: "E", depends_on: ["ZZ"], files: ["e"] },
    ],
  });
  assert.equal(r.valid, false);
  const msgs = r.issues.map((i) => i.message).join("\n");
  for (const needle of ["cycle", "both write", "AC-9 is not covered", "Unknown dependency ZZ"]) assert.ok(msgs.includes(needle), `${needle}\n${msgs}`);
});

await t("review provider: unconfigured env reports fallback", async () => {
  const s = reviewProviderStatus({});
  assert.equal(s.configured, false);
  assert.match(s.howTo, /Claude model/);
  assert.equal((await json("review_provider_status", {})).provider, "command");
});

await t("adversarial_review via command provider (mock second model)", async () => {
  const r = await json("adversarial_review", { spec: readFileSync(join(here, "fixtures", "good-spec.md"), "utf8"), implementation: "diff --git a/x b/x\n+class CartController {}" });
  assert.equal(r.provider, "command");
  assert.equal(r.verdict, "fail");
  assert.equal(r.findings[0].ac, "AC-2");
});

await t("unknown method -> -32601", async () => {
  assert.equal((await call("resources/list", {})).error.code, -32601);
});

srv.stdin.end();
console.log(`\n${passed} passed`);
