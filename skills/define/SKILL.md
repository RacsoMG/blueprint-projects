---
name: define
description: DABI phase 1 (Define). Turn a natural-language idea into a formal blueprint spec (.blueprint/<feature>/spec.md) with goal, scope, FR-n requirements, testable AC-n acceptance criteria, an API contract that follows the 8 REST rules, data model and NFRs, then gate it with blueprint_check_spec. Use when starting a blueprint, writing a spec or PRD before coding, or when the user says /define.
argument-hint: "<idea>"
---

# Define — idea → checked spec

Goal: a spec that is **complete enough to build from and precise enough to test against**.

## Steps

1. **Restate** the idea in 2–3 sentences: who it's for, what problem it solves, what "done" looks like.
2. **Explore context** (brownfield): skim the repo's stack, existing modules, API style and test setup. The spec must fit what exists.
3. **Clarify only what blocks you.** Use AskUserQuestion for at most 4 questions, and only for decisions that change scope or contract (auth model, payment providers, sync vs async…). Pick sensible defaults for everything else and record them under *Constraints & stack* as assumptions.
4. **Write** `.blueprint/<feature>/spec.md` from `templates/spec.md`. Rules:
   - Every requirement gets an id: `FR-n`, `NFR-n`.
   - Every acceptance criterion gets an id `AC-n`, references its FR (`AC-3 (FR-2)`), and is testable: *Given / When / Then* or a measurable result (status code, count, latency).
   - **API contract**: one `METHOD /path` per line, designed with the `rest-api-design` skill. Plural lowercase nouns, `/api/v1`, nesting ≤2 levels, `limit`+`cursor` on collections, `sort=-field`, `Idempotency-Key` on POSTs that charge or create orders, bearer auth, 401/403/429 behaviour.
   - NFRs are numbers (p95 latency, rate limit per minute, availability), not adjectives.
   - Move anything undecided into *Open questions*.
5. **Gate.** Call `blueprint_check_spec` with the full file content (server `blueprint`).
   - Fix every `error` (missing sections, ACs without ids, unresolved open questions, API lint errors).
   - Fix `warning`s, or leave a one-line justification next to them in the spec.
   - Repeat until `ready: true`.
6. **State.** Write `state.json` with `phase: "define"` and `approved.spec: false`.
7. **Ask for approval.** Show the goal, the in/out scope, the FR→AC table and the endpoints. On approval set `approved.spec: true` and `phase: "architect"`.

## Quality bar

- Each AC should be convertible to one automated test without asking anyone.
- *Out of scope* is explicit. It's what stops the builders from gold-plating.
- No implementation detail in FRs ("use Redis"). Put it in Constraints if it's a real constraint, otherwise leave it for Architect.
