// Heuristic linter for REST endpoints against the 8 rules in catalog.mjs.
// Input lines look like: "GET /api/v1/productos?talla=M&sort=-fecha" or "DELETE https://x.com/api/borrarProducto?id=42".

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

// verb word -> HTTP method it implies
const VERBS = {
  get: "GET", fetch: "GET", list: "GET", find: "GET", read: "GET", retrieve: "GET", load: "GET",
  obtener: "GET", listar: "GET", leer: "GET", consultar: "GET", traer: "GET", ver: "GET",
  create: "POST", add: "POST", insert: "POST", save: "POST", new: "POST", make: "POST", register: "POST",
  crear: "POST", agregar: "POST", anadir: "POST", insertar: "POST", guardar: "POST", nuevo: "POST", registrar: "POST",
  update: "PUT", edit: "PUT", modify: "PUT", set: "PUT", change: "PUT",
  actualizar: "PUT", editar: "PUT", modificar: "PUT", cambiar: "PUT",
  delete: "DELETE", remove: "DELETE", destroy: "DELETE", del: "DELETE",
  borrar: "DELETE", eliminar: "DELETE", quitar: "DELETE",
};

// Segments that are acceptable non-plural / action-like endpoints by convention.
const ALLOWED_SINGLETONS = new Set([
  "api", "auth", "login", "logout", "refresh", "token", "oauth", "oauth2", "me", "health", "status", "search",
  "config", "settings", "info", "metrics", "callback", "webhook", "webhooks", "admin", "public", "internal",
  "perfil", "profile", "buscar", "busqueda", "checkout",
]);

const PAYMENT_WORDS = /(pago|pagos|payment|payments|cobro|cobros|charge|charges|pedido|pedidos|order|orders|checkout|compra|compras|transfer|transferencia|factura|invoice|refund|reembolso|suscripcion|subscription)/i;
const SECRET_PARAMS = /^(token|access_token|accesstoken|api_key|apikey|key|jwt|auth|password|pass|secret|session|sessionid)$/i;
const ALT_SORT_PARAMS = /^(sortby|sort_by|orderby|order_by|order|dir|direction|sortorder|sort_order|sortdir)$/i;

const strip = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

function isId(seg) {
  return /^\d+$/.test(seg)
    || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)
    || /^\{[^}]+\}$/.test(seg)
    || /^:[A-Za-z_]\w*$/.test(seg)
    || /^<[^>]+>$/.test(seg);
}
const isVersion = (seg) => /^v\d+(\.\d+)?$/i.test(seg);

function words(seg) {
  return strip(seg)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_\-.]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

function pluralize(w) {
  if (/s$/.test(w)) return w;
  if (/[^aeiou]y$/.test(w)) return w.slice(0, -1) + "ies";
  if (/[aeiou]$/.test(w)) return w + "s";
  return w + "es";
}

function parseLine(raw) {
  const line = raw.trim();
  let method = null;
  let rest = line;
  const m = line.match(/^([A-Za-z]+)\s+(.+)$/);
  if (m && METHODS.has(m[1].toUpperCase())) {
    method = m[1].toUpperCase();
    rest = m[2].trim();
  }
  let scheme = null;
  let host = null;
  const u = rest.match(/^(https?):\/\/([^/?#]+)(.*)$/i);
  if (u) {
    scheme = u[1].toLowerCase();
    host = u[2].toLowerCase();
    rest = u[3] || "/";
  }
  const [pathPart, queryPart = ""] = rest.split("?");
  const segments = pathPart.split("/").filter(Boolean);
  const query = [];
  for (const kv of queryPart.split("&").filter(Boolean)) {
    const i = kv.indexOf("=");
    query.push(i === -1 ? [kv, ""] : [decodeURIComponent(kv.slice(0, i)), decodeURIComponent(kv.slice(i + 1))]);
  }
  return { raw: line, method, scheme, host, segments, query };
}

export function lintEndpoint(raw) {
  const ep = parseLine(raw);
  const findings = [];
  const add = (rule, severity, message, suggestion) => findings.push({ rule, severity, message, ...(suggestion ? { suggestion } : {}) });

  const { method, segments, query } = ep;
  const resources = segments.filter((s) => !isId(s) && !isVersion(s) && s.toLowerCase() !== "api");
  const last = segments[segments.length - 1];
  const endsWithId = last !== undefined && isId(last);
  const isCollection = !endsWithId && resources.length > 0;

  if (!method) add("naming", "warning", "No HTTP method given. The method expresses the action (GET/POST/PUT/PATCH/DELETE).");

  // ---- Rule 1: naming ----------------------------------------------------
  let impliedMethod = null;
  segments.forEach((seg, i) => {
    if (isId(seg) || isVersion(seg)) return;
    const w = words(seg);
    if (w.length && VERBS[w[0]] && !ALLOWED_SINGLETONS.has(seg.toLowerCase())) {
      impliedMethod = impliedMethod || VERBS[w[0]];
      add("naming", "error", `Verb in URL segment "${seg}". Use nouns in the URL and let the HTTP method say the action.`,
        `${VERBS[w[0]]} on the noun resource (e.g. /${pluralize(w.slice(1).join("-") || "recursos")})`);
    }
    if (/[A-Z]/.test(seg)) add("naming", "warning", `Uppercase in "${seg}". Use lowercase (kebab-case for multi-word: /lineas-pedido).`);
    else if (seg.includes("_")) add("naming", "info", `Underscore in "${seg}". Prefer kebab-case in paths.`);
    const next = segments[i + 1];
    const w0 = w.join("-");
    if (next && isId(next) && !/s$/.test(w0) && !ALLOWED_SINGLETONS.has(seg.toLowerCase()) && !VERBS[w[0]]) {
      add("naming", "warning", `Collection "${seg}" is singular. Use the plural: /${pluralize(w0)}/${next}.`);
    }
  });

  // method/shape consistency
  if (method === "POST" && endsWithId) add("naming", "warning", "POST to a single item. Create with POST on the collection (/productos), update with PUT/PATCH on the item.");
  if (["PUT", "PATCH", "DELETE"].includes(method) && isCollection && !impliedMethod)
    add("naming", "warning", `${method} on a whole collection. Usually meant for one item: ${method} /…/${last}/{id}.`);
  if (impliedMethod && method && impliedMethod !== method)
    add("naming", "warning", `URL verb implies ${impliedMethod} but the request uses ${method}.`);

  // ---- Rule 2: idempotency ----------------------------------------------
  const m2 = method || impliedMethod;
  if (m2 === "POST" || m2 === "PATCH") {
    if (PAYMENT_WORDS.test(segments.join("/")))
      add("idempotency", "warning", `${m2} on a payment/order resource is not idempotent. Require an Idempotency-Key header and replay the stored response on retry (no double charge).`);
    else
      add("idempotency", "info", `${m2} is not idempotent. Accept an Idempotency-Key if clients may retry.`);
  }

  // ---- Rule 3: pagination -------------------------------------------------
  const qkeys = query.map(([k]) => k.toLowerCase());
  if ((m2 === "GET" || !m2) && isCollection && !ALLOWED_SINGLETONS.has(String(last).toLowerCase())) {
    const hasCursor = qkeys.includes("cursor") || qkeys.includes("after") || qkeys.includes("page_token");
    const hasOffset = qkeys.includes("offset") || qkeys.includes("page");
    const hasLimit = qkeys.some((k) => ["limit", "size", "page_size", "pagesize", "per_page"].includes(k));
    if (!hasCursor && !hasOffset && !hasLimit)
      add("pagination", "info", "Collection GET. Make sure it is paginated with a capped limit and cursor (?limit=20&cursor=…).");
    else if (hasOffset && !hasCursor)
      add("pagination", "info", "Offset pagination is simple but slow on huge tables and skips/repeats items when new rows arrive. Prefer ?limit=&cursor= for large or growing lists.");
    if ((hasCursor || hasOffset) && !hasLimit) add("pagination", "info", "Pagination without limit. Accept limit with a server-side maximum.");
  }

  // ---- Rule 4: filter & sort ---------------------------------------------
  for (const [k, v] of query) {
    if (ALT_SORT_PARAMS.test(k))
      add("filter-sort", "info", `Sort param "${k}". Convention: sort=campo (asc) / sort=-campo (desc), e.g. sort=-fecha.`);
    if (k.toLowerCase() === "sort" && /(:|,|\s)(asc|desc)$/i.test(v))
      add("filter-sort", "info", `sort=${v}. Prefer the minus-sign form: sort=-${v.split(/[:,\s]/)[0]}.`);
  }

  // ---- Rule 5: nested routes ---------------------------------------------
  if (resources.length > 2)
    add("nested-routes", "warning", `Nesting depth ${resources.length} (${resources.join(" → ")}). Don't go past two levels. Expose the child at the top level: /${resources[resources.length - 1]}/{id}.`);
  for (const [k, v] of query) {
    const base = k.match(/^(.+?)(_id|Id)$/);
    const parent = base && pluralize(strip(base[1]).toLowerCase());
    if (base && m2 === "GET" && isCollection && parent !== String(last).toLowerCase()) {
      add("nested-routes", "info", `Relationship via query "${k}". If "${last}" belongs to ${base[1]}, nest it: /${parent}/${v || "{id}"}/${last}.`);
    }
  }

  // ---- Rule 7: versioning -------------------------------------------------
  if (!segments.some(isVersion) && segments.length > 0)
    add("versioning", "warning", "No version in the path. Prefix with /api/v1 so a future v2 can coexist without breaking old apps.");

  // ---- Rule 8: security ---------------------------------------------------
  if (ep.scheme === "http" && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(ep.host || ""))
    add("security", "error", "Plain HTTP. Never send tokens over HTTP. Use HTTPS.");
  for (const [k] of query) {
    if (SECRET_PARAMS.test(k))
      add("security", "error", `Credential in query string ("${k}"). URLs end up in logs and history. Send Authorization: Bearer <token> in the header.`);
  }

  // ---- Suggested rewrite (best effort) ----------------------------------
  const suggested = suggest(ep, impliedMethod);
  return { endpoint: ep.raw, findings, ...(suggested ? { suggested } : {}) };
}

function suggest(ep, impliedMethod) {
  let changed = false;
  let method = ep.method || impliedMethod || "GET";
  if (impliedMethod && impliedMethod !== ep.method) { method = impliedMethod; changed = true; }
  const query = [...ep.query];
  const out = [];
  for (const seg of ep.segments) {
    if (isId(seg) || isVersion(seg) || seg.toLowerCase() === "api") { out.push(seg); continue; }
    const w = words(seg);
    let noun = w;
    if (w.length && VERBS[w[0]] && !ALLOWED_SINGLETONS.has(seg.toLowerCase())) { noun = w.slice(1); changed = true; }
    if (!noun.length) continue;
    const kebab = noun.join("-");
    const plural = ALLOWED_SINGLETONS.has(kebab) ? kebab : pluralize(kebab);
    if (plural !== seg) changed = true;
    out.push(plural);
  }
  // move ?id=42 into the path
  const idIdx = query.findIndex(([k]) => k.toLowerCase() === "id");
  if (idIdx !== -1) { out.push(query[idIdx][1] || "{id}"); query.splice(idIdx, 1); changed = true; }
  // add version
  if (!out.some(isVersion)) {
    const apiIdx = out.findIndex((s) => s.toLowerCase() === "api");
    if (apiIdx === -1) out.unshift("api", "v1"); else out.splice(apiIdx + 1, 0, "v1");
    changed = true;
  }
  // drop credentials from query
  const cleanQuery = query.filter(([k]) => !SECRET_PARAMS.test(k));
  if (cleanQuery.length !== query.length) changed = true;
  if (!changed) return null;
  const qs = cleanQuery.length ? "?" + cleanQuery.map(([k, v]) => (v ? `${k}=${v}` : k)).join("&") : "";
  const base = ep.scheme ? `https://${ep.host}` : "";
  return `${method} ${base}/${out.join("/")}${qs}`;
}

export function lintEndpoints(lines) {
  const results = lines.filter((l) => l && l.trim()).map(lintEndpoint);
  const counts = { error: 0, warning: 0, info: 0 };
  for (const r of results) for (const f of r.findings) counts[f.severity]++;
  return {
    summary: { endpoints: results.length, ...counts },
    results,
    notVerifiableFromRoutes: [
      "rate-limiting (rule 6): confirm a limiter returns 429 Too Many Requests + Retry-After, stricter on auth endpoints.",
      "security (rule 8): confirm the bearer token is validated on EVERY request (gateway/filter) and missing tokens get 401.",
      "idempotency (rule 2): confirm POST handlers that charge or create actually store and replay Idempotency-Key.",
    ],
  };
}
