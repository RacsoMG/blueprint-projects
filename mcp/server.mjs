#!/usr/bin/env node
// Zero-dependency MCP server (stdio, newline-delimited JSON-RPC 2.0).
// Tools: list_topics, get_pattern, recommend_pattern, get_api_rule, lint_api_endpoints.
import { createInterface } from "node:readline";
import { PATTERNS, API_RULES, CATEGORY_LABEL } from "./catalog.mjs";
import { lintEndpoints } from "./lint.mjs";
import { checkSpec, planWaves, reviewProviderStatus, adversarialReview } from "./sdd.mjs";

const SERVER_INFO = { name: "blueprint-projects", version: "2.0.0" };
const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function findPattern(name) {
  const q = slug(name);
  return PATTERNS.find((p) => p.id === q || slug(p.name) === q)
    || PATTERNS.find((p) => p.id.startsWith(q) || q.startsWith(p.id.split("-")[0]));
}

function findRule(rule) {
  const q = slug(rule);
  return API_RULES.find((r) => String(r.n) === q || r.id === q || slug(r.name) === q)
    || API_RULES.find((r) => r.id.includes(q) || slug(r.name).includes(q));
}

function patternText(p) {
  return [
    `# ${p.name} (${CATEGORY_LABEL[p.category]})`,
    `**Slide:** ${p.slide}`,
    `**Diagram:** ${p.diagram}`,
    `**Real world:** ${p.realWorld}`,
    `**Signals it fits:**\n${p.signals.map((s) => `- ${s}`).join("\n")}`,
    `**Avoid / caveats:** ${p.avoid}`,
  ].join("\n\n");
}

function ruleText(r) {
  return [`# ${r.n}/8 — ${r.name} (\`${r.id}\`)`, `**Slide:** ${r.slide}`, `**Detail:** ${r.detail}`, `**En la práctica:** ${r.practice}`].join("\n\n");
}

const TOOLS = [
  {
    name: "list_topics",
    description: "List the 8 design patterns (grouped by creational/structural/behavioral) and the 8 REST API design rules with their one-line definitions.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: () => {
      const byCat = Object.keys(CATEGORY_LABEL).map((c) =>
        `## ${CATEGORY_LABEL[c]}\n` + PATTERNS.filter((p) => p.category === c).map((p) => `- **${p.name}** (\`${p.id}\`): ${p.slide}`).join("\n"));
      const rules = "## Reglas de diseño de API REST\n" + API_RULES.map((r) => `${r.n}. **${r.name}** (\`${r.id}\`): ${r.slide}`).join("\n");
      return `# Patrones de diseño\n\n${byCat.join("\n\n")}\n\n${rules}`;
    },
  },
  {
    name: "get_pattern",
    description: "Get the definition, diagram, real-world example, fit signals and caveats of one design pattern: singleton, factory-method, builder, adapter, decorator, facade, observer, strategy.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string", description: "Pattern name or id, e.g. 'strategy', 'Factory Method'." } },
      required: ["name"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: ({ name }) => {
      const p = findPattern(name);
      if (!p) throw new ToolError(`Unknown pattern "${name}". Known: ${PATTERNS.map((x) => x.id).join(", ")}.`);
      return patternText(p);
    },
  },
  {
    name: "recommend_pattern",
    description: "Given a short description of a design problem (English or Spanish), rank which of the 8 design patterns fit best, with the matched cues. Heuristic: use as a starting point, then reason about it.",
    inputSchema: {
      type: "object",
      properties: { problem: { type: "string", description: "The problem or code smell, e.g. 'switch on payment method calling different APIs'." } },
      required: ["problem"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: ({ problem }) => {
      const text = norm(problem);
      const ranked = PATTERNS.map((p) => {
        const hits = p.keywords.filter((k) => text.includes(norm(k)));
        return { p, hits, score: hits.length };
      }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
      if (!ranked.length) return "No clear match. Describe the problem in terms of creation (who creates what), structure (interfaces/wrapping/subsystems) or behaviour (notifications/swappable algorithms). Call list_topics to see all 8.";
      return ranked.map(({ p, hits }, i) =>
        `${i + 1}. **${p.name}** (${p.category}): matched ${hits.map((h) => `"${h}"`).join(", ")}\n   ${p.slide} Real world: ${p.realWorld}\n   Caveat: ${p.avoid}`).join("\n\n");
    },
  },
  {
    name: "get_api_rule",
    description: "Get one of the 8 REST API design rules by number (1-8) or id: naming, idempotency, pagination, filter-sort, nested-routes, rate-limiting, versioning, security.",
    inputSchema: {
      type: "object",
      properties: { rule: { type: "string", description: "Rule number or id, e.g. '2' or 'idempotency'." } },
      required: ["rule"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: ({ rule }) => {
      const r = findRule(rule);
      if (!r) throw new ToolError(`Unknown rule "${rule}". Known: ${API_RULES.map((x) => `${x.n}=${x.id}`).join(", ")}.`);
      return ruleText(r);
    },
  },
  {
    name: "lint_api_endpoints",
    description: "Lint REST endpoints against the 8 API design rules (verbs in URL, plural/lowercase nouns, idempotency on POST/PATCH, pagination, sort=-field, nesting ≤2 levels, /v1 versioning, HTTPS and no tokens in query). Returns findings per endpoint with severity (error/warning/info) and a best-effort suggested rewrite.",
    inputSchema: {
      type: "object",
      properties: {
        endpoints: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          description: "One endpoint per item: 'METHOD /path?query', e.g. 'GET /api/v1/productos?talla=M&sort=-fecha' or 'DELETE /api/borrarProducto?id=42'. Full URLs allowed.",
        },
      },
      required: ["endpoints"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: ({ endpoints }) => {
      if (!Array.isArray(endpoints) || !endpoints.length) throw new ToolError("endpoints must be a non-empty array of strings.");
      return JSON.stringify(lintEndpoints(endpoints.map(String)), null, 2);
    },
  },

  // ---------------- Spec-driven development (DABI) ----------------
  {
    name: "blueprint_check_spec",
    description: "DEFINE gate. Check a blueprint spec (markdown) before architecture: required sections, FR-n / AC-n / NFR-n ids, every FR covered by an AC, testable acceptance criteria (Given/When/Then or measurable), vague wording, unresolved open questions, and lints every 'METHOD /path' line in the API contract section against the 8 REST rules. Returns ready=true only with zero errors.",
    inputSchema: {
      type: "object",
      properties: { spec_markdown: { type: "string", description: "Full content of .blueprint/<feature>/spec.md" } },
      required: ["spec_markdown"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: ({ spec_markdown }) => JSON.stringify(checkSpec(spec_markdown), null, 2),
  },
  {
    name: "blueprint_plan_waves",
    description: "ARCHITECT gate. Validate a task graph and compute parallel build waves: unknown/self dependencies, cycles, two tasks in the same wave writing the same file or folder, tasks without an owned-file scope, and acceptance criteria not covered by any task. Returns waves (tasks in one wave can be built concurrently), max parallelism and critical-path length.",
    inputSchema: {
      type: "object",
      properties: {
        tasks: {
          type: "array",
          description: "Tasks from .blueprint/<feature>/tasks.json",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              depends_on: { type: "array", items: { type: "string" } },
              files: { type: "array", items: { type: "string" }, description: "Files/folders this task owns (writes). Folder = trailing '/'." },
              covers: { type: "array", items: { type: "string" }, description: "AC ids this task implements and tests." },
            },
            required: ["id"],
          },
        },
        acceptance_criteria: { type: "array", items: { type: "string" }, description: "All AC ids from the spec, to check coverage." },
      },
      required: ["tasks"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: ({ tasks, acceptance_criteria }) => JSON.stringify(planWaves(tasks, acceptance_criteria || []), null, 2),
  },
  {
    name: "review_provider_status",
    description: "ITERATE. Report whether a second, non-Claude model is configured for adversarial review (shell command such as Codex CLI or Ollama, or an OpenAI-compatible endpoint). If not configured, the adversarial-critic agent falls back to a second Claude model.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: () => JSON.stringify(reviewProviderStatus(), null, 2),
  },
  {
    name: "adversarial_review",
    description: "ITERATE. Send the spec plus the implementation (diff or file contents) to the configured second model, acting as an adversarial critic. It looks for spec deviations, gaps, regressions, security issues, REST-rule violations and pattern misuse. Returns {verdict, findings[]}. SENDS CODE TO THE CONFIGURED PROVIDER, so check review_provider_status first and tell the user which provider receives it.",
    inputSchema: {
      type: "object",
      properties: {
        spec: { type: "string", description: "spec.md content" },
        implementation: { type: "string", description: "Unified diff or concatenated file contents with paths" },
        architecture: { type: "string", description: "Optional architecture.md content" },
        focus: { type: "string", description: "Optional extra focus, e.g. 'payment idempotency'" },
      },
      required: ["spec", "implementation"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: async (args) => {
      const r = await adversarialReview(args);
      if (!r.ok) throw new ToolError(`No review provider configured. ${r.howTo}`);
      return JSON.stringify(r, null, 2);
    },
  },
];

class ToolError extends Error {}

// ---------------- JSON-RPC plumbing ----------------
const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const reply = (id, result) => send({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });

async function handle(msg) {
  const { id, method, params = {} } = msg;
  const isRequest = id !== undefined && id !== null;
  switch (method) {
    case "initialize": {
      const requested = params.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested) ? requested : SUPPORTED_PROTOCOLS[0];
      return reply(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: "Blueprint (spec-driven development, DABI: Define, Architect, Build, Iterate) plus reference and lint tools for 8 design patterns and 8 REST API rules. Define: blueprint_check_spec. Architect: get_pattern/recommend_pattern, lint_api_endpoints, blueprint_plan_waves. Iterate: review_provider_status, then adversarial_review.",
      });
    }
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, { tools: TOOLS.map(({ run, ...t }) => t) });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${params.name}`);
      try {
        const text = await tool.run(params.arguments || {});
        return reply(id, { content: [{ type: "text", text }] });
      } catch (e) {
        if (e instanceof ToolError) return reply(id, { content: [{ type: "text", text: e.message }], isError: true });
        return reply(id, { content: [{ type: "text", text: `Internal error: ${e.message}` }], isError: true });
      }
    }
    default:
      if (method?.startsWith("notifications/") || !isRequest) return; // notifications get no reply
      return fail(id, -32601, `Method not found: ${method}`);
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return fail(null, -32700, "Parse error"); }
  const run = (m) => handle(m).catch((e) => fail(m?.id ?? null, -32603, `Internal error: ${e.message}`));
  if (Array.isArray(msg)) return msg.forEach(run);
  run(msg);
});
rl.on("close", () => process.exit(0));
