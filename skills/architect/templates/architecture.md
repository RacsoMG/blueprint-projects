# Architecture: <Feature name>

Spec: `spec.md` (approved <date>)

## 1. Components
| Component | Layer | Responsibility | ACs |
|---|---|---|---|
| `CarritoController` | web | cart endpoints | AC-1 |
| `CheckoutFacade` | application | stock + pago + envío in one `pedido()` | AC-2 |

## 2. Design-pattern decisions
| Pattern | Where | Why | Rejected alternative |
|---|---|---|---|
| Strategy | `MetodoPago` (tarjeta/paypal/bizum) | algorithm chosen at runtime per request | switch in service: grows with each provider |
| Facade | `CheckoutFacade.pedido()` | one entry point over 3 subsystems | controller orchestration: duplicated in job |
| — | Singleton | not needed: Spring beans are singletons | — |

## 3. API contract (linted: 0 errors)
| Method | Path | Success | Errors | Notes |
|---|---|---|---|---|
| GET | `/api/v1/carritos/{id}/productos?limit&cursor` | 200 | 401, 403, 404 | cursor pagination |
| POST | `/api/v1/pagos` | 201 | 400, 401, 409, 429 | `Idempotency-Key` required |

Cross-cutting: bearer JWT validated per request (401/403) · rate limit <N>/min → 429 + Retry-After · versioned under `/api/v1`.

## 4. Data model / migrations
<tables, keys, unique constraints (e.g. idempotency_key UNIQUE)>

## 5. Test strategy
| AC | Level | Test |
|---|---|---|
| AC-1 | slice (`@WebMvcTest`) | `CarritoControllerTest.addProduct_returns201` |
| AC-2 | integration | `PagoIT.sameIdempotencyKey_chargesOnce` |
| NFR-1 | load (k6) | `perf/checkout.js` p95 < 300 ms |

## 6. Build plan (from `blueprint_plan_waves`)
| Wave | Tasks (parallel) |
|---|---|
| 1 | T1 contracts |
| 2 | T2 cart, T3 payments |
| 3 | T4 integration |

Max parallelism: <n> · critical path: <n> waves

## 7. Risks
- <risk> → <mitigation>
