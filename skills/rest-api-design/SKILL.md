---
name: rest-api-design
description: Design or fix REST API endpoints with 8 rules - clear noun-based plural URLs with HTTP verbs, idempotency (Idempotency-Key for POST/PATCH), pagination (offset vs cursor), filtering and sorting via query params (sort=-fecha), nested resource routes (max two levels), rate limiting (429 + Retry-After), versioning (/api/v1, /api/v2), and security (HTTPS + bearer token validated on every request, 401 without token). Use when creating controllers/routes, writing OpenAPI specs, or reviewing an existing API.
---

# REST API design — 8 rules

Before finalising any endpoint list, run it through the MCP tool `lint_api_endpoints` (server `blueprint`). It checks rules 1, 3, 4, 5, 7 and 8 mechanically and flags where 2 and 6 apply.
For Spring Boot implementations of each rule, read `references/spring-implementation.md`.

| # | Rule | Slide one-liner | Check |
|---|---|---|---|
| 1 | Nombres claros | Sustantivos en la URL, verbos con HTTP | Plural, lowercase nouns. No verbs in path |
| 2 | Idempotencia | La misma petición dos veces, el mismo resultado | `Idempotency-Key` on POST/PATCH that charge or create |
| 3 | Paginación | Devuelve las listas largas por páginas | Every collection GET takes `limit` + `cursor` (or `offset`) |
| 4 | Filtrar y ordenar | Que el cliente pida justo lo que necesita | `?campo=valor&sort=-fecha` |
| 5 | Rutas de recursos | Anida en la URL lo que está relacionado | `/carritos/123/productos/321`, never deeper than 2 levels |
| 6 | Rate limiting | Protege la API del abuso | `429 Too Many Requests` + `Retry-After` |
| 7 | Versionado | Cambia la API sin romper apps antiguas | `/api/v1/...`; breaking change → `/api/v2`, v1 stays alive |
| 8 | Seguridad | HTTPS y un token en cada petición | `Authorization: Bearer …` validated on every call, `401` without it |

## 1. Clear names
| Acción | Método | URL |
|---|---|---|
| Crear | POST | `/api/productos` |
| Leer | GET | `/api/productos/42` |
| Actualizar | PUT | `/api/productos/42` |
| Borrar | DELETE | `/api/productos/42` |

Wrong: `/api/getProductos`, `/api/borrarProducto?id=42`. *Usa el plural y minúsculas; la acción ya la dice el método.*

## 2. Idempotency
| Method | Idempotent? |
|---|---|
| GET, PUT, DELETE | yes |
| POST, PATCH | **no**, unless the client sends a key |

Flow: the client sends `Idempotency-Key: 1234`. On the 1st request the server charges and stores the key. On a retry it sees the key and returns the stored response. *Ningún cobro doble.* Mandatory for payments, orders and checkout.

## 3. Pagination
| Offset `?limit=3&offset=3` | Cursor `?limit=3&cursor=item_3` |
|---|---|
| Simple, but slow on huge tables | Stable even when new data arrives |

Default to **cursor** for feeds and large or append-heavy tables. Offset is fine for small admin tables that need page numbers. Always cap `limit`, and return `next_cursor` (or a `Link` header).

## 4. Filter and sort
`GET /productos?talla=M&sort=-fecha` gives products in size M, newest first. A leading `-` means descending. Allow-list filterable and sortable fields. Never pass them raw into SQL.

## 5. Nested resource routes
Prefer `/api/v1/carritos/123/productos/321` over `/api/v1/productos?carrito_id=123&producto_id=321`.
*No pases de dos niveles*: `/carritos/123/productos` is self-explanatory. Deeper than that, expose the child at the top level (`/productos/321`).

## 6. Rate limiting
Example limit: 100 requests/min per client/token. Over quota → `429 Too Many Requests` + `Retry-After: 30`. Also expose remaining quota (`RateLimit-Remaining` / `X-RateLimit-Remaining`). Stricter limits on auth endpoints (login, password reset).

## 7. Versioning
Old app: `GET /api/v1/usuarios/7` → `{ "nombre": "Ana Roy" }`. New app: `GET /api/v2/usuarios/7` → `{ "nombre": "Ana", "apellido": "Roy" }`. *Las dos versiones funcionan a la vez.* Ship a v2 when the format changes. Keep v1 alive until you retire it **with notice** (`Deprecation` / `Sunset` headers).

## 8. Security
`cliente —HTTPS→ API gateway → servicio → base de datos`, with `Authorization: Bearer eyJ…` on every request.
No token → gateway answers **`401 Unauthorized`** before touching the service. *Nunca envíes tokens por HTTP plano y valídalos en cada llamada, no solo al iniciar sesión.* Tokens never go in the query string. Authorization (who may touch *this* resource) is checked server-side too (403).

## Workflow
1. List endpoints as `METHOD /path?query`.
2. Call `lint_api_endpoints` with the list. Fix every `error`, justify or fix each `warning`.
3. Use `references/spring-implementation.md` for idempotency, cursor pagination, rate limiting and the security filter.
4. Document the status codes per endpoint: 200/201/204, 400, 401, 403, 404, 409 (idempotency conflict), 429.
