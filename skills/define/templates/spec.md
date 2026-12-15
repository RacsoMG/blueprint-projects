# Blueprint: <Feature name>

## 1. Goal
<One paragraph: who, what problem, what outcome. Measurable if possible.>

## 2. Scope
- In: <capabilities included>
- Out: <explicitly excluded, to prevent gold-plating>

## 3. Functional requirements
- FR-1: <The system shall …>
- FR-2: <…>

## 4. Acceptance criteria
<!-- One testable statement per AC. Reference the FR it verifies. -->
- AC-1 (FR-1): Given <state>, when <action>, then <observable result, e.g. 201 + body field>.
- AC-2 (FR-2): Given <…>, when <…>, then <…>.

## 5. API contract
<!-- One "METHOD /path" per line; checked against the 8 REST rules by blueprint_check_spec.
     Delete this section if the feature has no HTTP API. -->
```
GET    /api/v1/<recursos>?limit=20&cursor=<c>&sort=-fecha
GET    /api/v1/<recursos>/{id}
POST   /api/v1/<recursos>
PUT    /api/v1/<recursos>/{id}
DELETE /api/v1/<recursos>/{id}
```
- Auth: `Authorization: Bearer <JWT>` on every request; 401 without token, 403 if not owner.
- Idempotency: `Idempotency-Key` required on POST <payment/order endpoints>.
- Rate limit: <N> req/min per token → 429 + `Retry-After`.
- Errors: <error body shape, e.g. RFC 7807 problem+json>.

## 6. Data model
<Entities, key fields, relations, uniqueness constraints.>

## 7. Non-functional requirements
- NFR-1: <p95 latency < X ms at Y req/s>
- NFR-2: <security / availability / data retention with numbers>

## 8. Constraints & stack
<Language, framework, DB, hosting, deadlines. Assumptions taken as defaults go here.>

## 9. Open questions
- None
