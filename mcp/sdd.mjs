// Spec-driven development helpers: spec checks, task-graph planning, adversarial review provider.
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lintEndpoints } from "./lint.mjs";
import { API_RULES, PATTERNS } from "./catalog.mjs";

const strip = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ---------------------------------------------------------------------------
// 1. Spec (blueprint) checks
// ---------------------------------------------------------------------------

const SECTIONS = [
  { key: "goal", re: /(goal|objetiv|purpose|proposito)/, severity: "error" },
  { key: "scope", re: /(scope|alcance)/, severity: "error" },
  { key: "functional", re: /(functional req|requisitos funcionales|requirements|requisitos)/, severity: "error" },
  { key: "acceptance", re: /(acceptance|aceptacion)/, severity: "error" },
  { key: "api", re: /(api contract|contrato api|contrato de api|endpoints|\bapi\b)/, severity: null },
  { key: "data", re: /(data model|modelo de datos|entities|entidades)/, severity: "warning" },
  { key: "nfr", re: /(non-functional|no funcionales|nfr|quality attributes)/, severity: "warning" },
  { key: "constraints", re: /(constraint|restriccion|stack)/, severity: "info" },
  { key: "open", re: /(open questions|preguntas abiertas|pending questions|dudas)/, severity: "warning" },
];

const VAGUE = [
  "fast", "quick", "quickly", "user-friendly", "user friendly", "intuitive", "easy", "simple", "robust", "scalable",
  "seamless", "efficient", "flexible", "modern", "nice", "good performance", "as needed", "and so on", "etc",
  "tbd", "todo", "rapido", "rapida", "facil", "intuitivo", "sencillo", "adecuado", "eficiente", "escalable", "agil",
  "lo antes posible", "asap", "should probably", "maybe", "quizas", "tal vez",
];

const HTTP_LINE = /^\s*(?:[-*]\s*)?`?\s*(GET|POST|PUT|PATCH|DELETE)\s+(\S+?)`?(?:\s+[—–-]\s+.*)?\s*$/i;

function splitSections(md) {
  const lines = md.split(/\r?\n/);
  const sections = [];
  let cur = { heading: "(preamble)", level: 0, start: 1, lines: [] };
  lines.forEach((line, i) => {
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h && h[1].length >= 2) {
      sections.push(cur);
      cur = { heading: h[2].trim(), level: h[1].length, start: i + 1, lines: [] };
    } else cur.lines.push({ n: i + 1, text: line });
  });
  sections.push(cur);
  return sections;
}

export function checkSpec(markdown) {
  const md = String(markdown ?? "");
  const issues = [];
  const add = (severity, section, message, line) => issues.push({ severity, section, ...(line ? { line } : {}), message });
  if (md.trim().length < 50) {
    add("error", "-", "Spec is empty or too short.");
    return { ready: false, ids: {}, issues };
  }

  const sections = splitSections(md);
  const found = {};
  for (const def of SECTIONS) {
    const s = sections.find((x) => def.re.test(strip(x.heading)));
    if (s) found[def.key] = s;
    else if (def.severity) add(def.severity, def.key, `Missing section: ${def.key}.`);
  }

  const all = md.split(/\r?\n/);
  const idsIn = (re) => [...new Set(all.flatMap((l) => l.match(re) || []))];
  const fr = idsIn(/\bFR-\d+\b/g);
  const ac = idsIn(/\bAC-\d+\b/g);
  const nfr = idsIn(/\bNFR-\d+\b/g);

  if (!fr.length) add("error", "functional", "No functional requirements with ids (FR-1, FR-2…).");
  if (!ac.length) add("error", "acceptance", "No acceptance criteria with ids (AC-1, AC-2…).");

  // AC checks: testable + traced to an FR
  const acDefs = new Map();
  if (found.acceptance) {
    for (const { n, text } of found.acceptance.lines) {
      const id = text.match(/\bAC-\d+\b/);
      if (!id || acDefs.has(id[0])) continue;
      acDefs.set(id[0], text);
      const t = strip(text);
      const testable = /(given|when|then|dado|cuando|entonces)/.test(t) || /\b\d{3}\b|\d+\s*(ms|s|seg|%|items?|req)/.test(t);
      if (!testable) add("warning", "acceptance", `${id[0]} is not clearly testable. Use Given/When/Then or a measurable outcome.`, n);
      if (!/\bFR-\d+\b/.test(text)) add("warning", "acceptance", `${id[0]} doesn't reference the FR it verifies.`, n);
    }
  }
  // every FR covered by ≥1 AC
  const acText = [...acDefs.values()].join("\n");
  for (const f of fr) if (acDefs.size && !new RegExp(`\\b${f}\\b`).test(acText))
    add("warning", "acceptance", `${f} has no acceptance criterion referencing it.`);

  // vague language (outside code fences)
  let inFence = false;
  all.forEach((line, i) => {
    if (/^\s*```/.test(line)) { inFence = !inFence; return; }
    if (inFence || /^#/.test(line)) return;
    const t = ` ${strip(line)} `;
    const hits = VAGUE.filter((v) => new RegExp(`[^a-z]${v.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}[^a-z]`).test(t));
    if (hits.length) add("warning", "language", `Vague wording (${hits.join(", ")}). Replace with something measurable.`, i + 1);
  });

  // open questions = gate
  if (found.open) {
    const pending = found.open.lines.filter(({ text }) =>
      /^\s*[-*]\s+/.test(text) && !/\[x\]/i.test(text) && !/(resolved|resuelt|none|ninguna|n\/a|^\s*[-*]\s*$)/i.test(text));
    if (pending.length) add("error", "open", `${pending.length} unresolved open question(s). Resolve them before Architect.`, pending[0].n);
  }

  // API contract → run the REST linter (merges the 8 API rules into the spec gate)
  let apiLint = null;
  if (found.api) {
    const endpoints = found.api.lines.map(({ text }) => text.match(HTTP_LINE)).filter(Boolean).map((m) => `${m[1].toUpperCase()} ${m[2]}`);
    if (endpoints.length) {
      apiLint = lintEndpoints(endpoints);
      for (const r of apiLint.results) for (const f of r.findings)
        if (f.severity === "error") add("error", "api", `${r.endpoint}: [${f.rule}] ${f.message}`);
        else if (f.severity === "warning") add("warning", "api", `${r.endpoint}: [${f.rule}] ${f.message}`);
    } else add("info", "api", "API section present but no 'METHOD /path' lines found.");
  }

  return {
    ready: !issues.some((i) => i.severity === "error"),
    ids: { fr, ac, nfr },
    counts: { error: issues.filter((i) => i.severity === "error").length, warning: issues.filter((i) => i.severity === "warning").length },
    issues,
    ...(apiLint ? { apiLint: apiLint.summary } : {}),
  };
}

// ---------------------------------------------------------------------------
// 2. Task graph → parallel waves
// ---------------------------------------------------------------------------

const norm = (p) => String(p).replace(/\\/g, "/").replace(/^\.\//, "");
function overlaps(a, b) {
  a = norm(a); b = norm(b);
  if (a === b) return true;
  const dir = (p) => (p.endsWith("/") || p.endsWith("/**") ? p.replace(/\*\*$/, "") : null);
  const da = dir(a), db = dir(b);
  return (da && b.startsWith(da)) || (db && a.startsWith(db));
}

export function planWaves(tasks, acceptanceCriteria = []) {
  const issues = [];
  const add = (severity, message, task) => issues.push({ severity, ...(task ? { task } : {}), message });
  if (!Array.isArray(tasks) || !tasks.length) return { valid: false, waves: [], issues: [{ severity: "error", message: "tasks must be a non-empty array." }] };

  const byId = new Map();
  for (const t of tasks) {
    if (!t || !t.id) { add("error", "Task without id."); continue; }
    if (byId.has(t.id)) add("error", `Duplicate task id ${t.id}.`, t.id);
    byId.set(t.id, { ...t, depends_on: t.depends_on || [], files: t.files || [], covers: t.covers || [] });
  }
  for (const t of byId.values()) {
    for (const d of t.depends_on) {
      if (d === t.id) add("error", "Task depends on itself.", t.id);
      else if (!byId.has(d)) add("error", `Unknown dependency ${d}.`, t.id);
    }
    if (!t.files.length) add("warning", "No owned files. Builders need an explicit write scope.", t.id);
  }

  // Kahn levels
  const indeg = new Map([...byId.keys()].map((k) => [k, 0]));
  for (const t of byId.values()) for (const d of t.depends_on) if (byId.has(d) && d !== t.id) indeg.set(t.id, indeg.get(t.id) + 1);
  const waves = [];
  let frontier = [...indeg].filter(([, v]) => v === 0).map(([k]) => k);
  const placed = new Set();
  while (frontier.length) {
    waves.push(frontier.sort());
    frontier.forEach((k) => placed.add(k));
    const next = [];
    for (const t of byId.values()) {
      if (placed.has(t.id) || next.includes(t.id)) continue;
      if (t.depends_on.filter((d) => byId.has(d) && d !== t.id).every((d) => placed.has(d))) next.push(t.id);
    }
    frontier = next;
  }
  const cyclic = [...byId.keys()].filter((k) => !placed.has(k));
  if (cyclic.length) add("error", `Dependency cycle among: ${cyclic.join(", ")}.`);

  // file conflicts inside a wave (parallel writers on the same file)
  waves.forEach((wave, wi) => {
    for (let i = 0; i < wave.length; i++) for (let j = i + 1; j < wave.length; j++) {
      const a = byId.get(wave[i]), b = byId.get(wave[j]);
      const clash = a.files.filter((fa) => b.files.some((fb) => overlaps(fa, fb)));
      if (clash.length) add("error", `Wave ${wi + 1}: ${a.id} and ${b.id} both write ${clash.join(", ")}. Add a dependency or split the files.`);
    }
  });

  // AC coverage
  const acs = new Set(acceptanceCriteria);
  const covered = new Set([...byId.values()].flatMap((t) => t.covers));
  for (const a of acs) if (!covered.has(a)) add("error", `${a} is not covered by any task.`);
  if (acs.size) for (const t of byId.values()) for (const c of t.covers) if (!acs.has(c)) add("warning", `Covers unknown criterion ${c}.`, t.id);

  return {
    valid: !issues.some((i) => i.severity === "error"),
    waves: waves.map((ids, i) => ({ wave: i + 1, tasks: ids })),
    maxParallelism: Math.max(0, ...waves.map((w) => w.length)),
    criticalPathLength: waves.length,
    issues,
  };
}

// ---------------------------------------------------------------------------
// 3. Adversarial review by a second model
//    BLUEPRINT_REVIEW_COMMAND   → shell command; prompt on stdin, also saved at {prompt_file}
//    BLUEPRINT_REVIEW_BASE_URL + BLUEPRINT_REVIEW_MODEL (+ BLUEPRINT_REVIEW_API_KEY) → OpenAI-compatible /chat/completions
// ---------------------------------------------------------------------------

export function reviewProviderStatus(env = process.env) {
  if (env.BLUEPRINT_REVIEW_COMMAND) return { configured: true, provider: "command", command: env.BLUEPRINT_REVIEW_COMMAND };
  if (env.BLUEPRINT_REVIEW_BASE_URL && env.BLUEPRINT_REVIEW_MODEL)
    return { configured: true, provider: "openai-compatible", baseUrl: env.BLUEPRINT_REVIEW_BASE_URL, model: env.BLUEPRINT_REVIEW_MODEL, apiKey: env.BLUEPRINT_REVIEW_API_KEY ? "set" : "not set" };
  return {
    configured: false,
    provider: "none",
    howTo: "Set BLUEPRINT_REVIEW_COMMAND (e.g. 'codex exec -' or 'ollama run qwen2.5-coder') or BLUEPRINT_REVIEW_BASE_URL + BLUEPRINT_REVIEW_MODEL (+ BLUEPRINT_REVIEW_API_KEY) for any OpenAI-compatible endpoint (Ollama http://localhost:11434/v1, LM Studio, vLLM, OpenRouter). Until then the adversarial-critic agent reviews with a second Claude model.",
  };
}

const cap = (s, n) => (s.length > n ? s.slice(0, n) + `\n\n[…truncated ${s.length - n} chars]` : s);

export function buildReviewPrompt({ spec, implementation, architecture = "", focus = "" }) {
  const rules = API_RULES.map((r) => `${r.n}. ${r.name}: ${r.slide} ${r.practice}`).join("\n");
  const patterns = PATTERNS.map((p) => `- ${p.name}: ${p.avoid}`).join("\n");
  return `You are an ADVERSARIAL code reviewer. Another model wrote this implementation from the spec below.
Your job is to find where it is wrong, incomplete or deviates from the spec. Assume nothing works until the code proves it.
Do not praise. Do not restate the code. Only report concrete, verifiable problems with a location.

Check, in this order:
1. Spec deviations: every acceptance criterion (AC-n) must be implemented AND tested. Report missing/partial ones.
2. Gaps: unhandled errors, edge cases (empty, null, duplicates, concurrency, pagination ends), missing validation.
3. Regressions: changes that break existing behaviour or public contracts.
4. Security: auth on every request, injection, secrets, tokens in URLs, missing authorization checks.
5. REST API rules (if HTTP endpoints exist):
${rules}
6. Design-pattern misuse (pattern added without need, or obvious need ignored):
${patterns}
${focus ? `\nExtra focus requested: ${focus}\n` : ""}
Respond with ONLY a JSON object, no prose, no code fences:
{"verdict":"pass"|"fail","summary":"<one sentence>","findings":[{"severity":"critical"|"high"|"medium"|"low","category":"spec-deviation"|"gap"|"regression"|"bug"|"security"|"api-rule"|"design","ac":"AC-n or null","location":"file:line or endpoint","issue":"...","fix":"..."}]}
verdict is "fail" if any critical or high finding exists.

=== SPEC ===
${cap(String(spec), 60000)}
${architecture ? `\n=== ARCHITECTURE ===\n${cap(String(architecture), 30000)}\n` : ""}
=== IMPLEMENTATION (diff or files) ===
${cap(String(implementation), 180000)}
`;
}

function parseReview(text) {
  const t = String(text).trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a !== -1 && b > a) {
    try {
      const j = JSON.parse(t.slice(a, b + 1));
      if (Array.isArray(j.findings)) return j;
    } catch { /* fall through */ }
  }
  return null;
}

function runCommand(cmd, prompt, timeoutMs) {
  return new Promise((resolve, reject) => {
    const dir = mkdtempSync(join(tmpdir(), "blueprint-review-"));
    const file = join(dir, "prompt.md");
    writeFileSync(file, prompt, "utf8");
    const child = spawn(cmd.replaceAll("{prompt_file}", `"${file}"`), { shell: true, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error(`Review command timed out after ${timeoutMs / 1000}s`)); }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
      if (code !== 0 && !out.trim()) reject(new Error(`Review command exited ${code}: ${err.slice(0, 2000)}`));
      else resolve(out);
    });
    child.stdin.on("error", () => {}); // command may not read stdin
    child.stdin.end(prompt);
  });
}

async function runOpenAI(env, prompt, timeoutMs) {
  const url = env.BLUEPRINT_REVIEW_BASE_URL.replace(/\/+$/, "") + "/chat/completions";
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(env.BLUEPRINT_REVIEW_API_KEY ? { authorization: `Bearer ${env.BLUEPRINT_REVIEW_API_KEY}` } : {}) },
    body: JSON.stringify({ model: env.BLUEPRINT_REVIEW_MODEL, temperature: 0.2, messages: [{ role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Review endpoint HTTP ${res.status}: ${(await res.text()).slice(0, 1000)}`);
  const j = await res.json();
  return j.choices?.[0]?.message?.content ?? "";
}

export async function adversarialReview(args, env = process.env) {
  const status = reviewProviderStatus(env);
  if (!status.configured) return { ok: false, ...status };
  const prompt = buildReviewPrompt(args);
  const timeoutMs = Number(env.BLUEPRINT_REVIEW_TIMEOUT_MS) || 600000;
  const raw = status.provider === "command" ? await runCommand(env.BLUEPRINT_REVIEW_COMMAND, prompt, timeoutMs) : await runOpenAI(env, prompt, timeoutMs);
  const parsed = parseReview(raw);
  return {
    ok: true,
    provider: status.provider,
    reviewer: status.provider === "command" ? status.command : status.model,
    ...(parsed ? parsed : { verdict: "unknown", findings: [], unparsed: cap(String(raw), 20000) }),
  };
}
