---
name: architect
description: DABI phase 2 (Architect). Turn an approved blueprint spec into architecture.md (components, layers, chosen design patterns with justification, final linted API contract, test strategy per AC) and a parallel task graph tasks.json validated by blueprint_plan_waves. Use after Define, when planning implementation of a spec, decomposing work into parallel tasks, or when the user says /architect.
argument-hint: "[feature]"
---

# Architect — spec → design + parallel task graph

Input: `.blueprint/<feature>/spec.md` with `approved.spec: true`. If it isn't approved, run `define` first.

## Steps

1. **Read** the spec and, for an existing codebase, the current structure: modules, layering, conventions, test framework, build command.
2. **Components and layers.** List the components (controllers, services, repositories, adapters, jobs) and which ACs each one serves. Keep the existing architecture style (e.g. hexagonal or layered).
3. **Design patterns, decided rather than decorative.** For each design pressure in the spec, decide whether a pattern applies:
   - Selecting behaviour by type/method (payment methods, notification channels) → `behavioral-patterns` (Strategy) / `creational-patterns` (Factory Method).
   - One use case touching several subsystems (`pedido()` = stock + pago + envío) → `structural-patterns` (Facade).
   - External/legacy formats → Adapter. Side effects on state change → Observer (Spring events). Complex construction → Builder.
   - Use `recommend_pattern` / `get_pattern` (server `blueprint`). For brownfield code, launch the `design-pattern-advisor` agent on the affected modules.
   - Record each decision in a table: *pattern, where, why, rejected alternative*. "No pattern" is a valid answer.
4. **API contract, final.** Expand the spec's endpoints with status codes and DTOs. Run `lint_api_endpoints` and get **0 errors**. Justify or fix the warnings. Decide the implementation for idempotency, pagination (cursor), rate limiting and auth using `rest-api-design/references/spring-implementation.md` (or the stack's equivalent).
5. **Test strategy.** For every AC: test level (unit/slice/integration/e2e) and the test name it will become. NFRs get a check (load test, header assertion, etc.) or an explicit "manual" note.
6. **Write** `architecture.md` from `templates/architecture.md`.
7. **Decompose into tasks** (`tasks.json`, format in `templates/tasks.example.json`):
   - **Wave 1 = contracts.** Shared types, interfaces, DTOs, DB migration, error model. Everything else depends on these, so parallel tasks code against stable interfaces.
   - **Middle waves = independent slices.** One task per component/endpoint group. Each task **owns a disjoint set of files** (write scope) and includes the tests for the ACs it `covers`.
   - **Last wave = integration.** Wiring, integration/e2e tests, docs.
   - Size: one task should be one focused agent session (≈ under 300 changed lines). Split larger ones.
   - Every AC must appear in some task's `covers`.
8. **Gate.** Call `blueprint_plan_waves` with the tasks and all AC ids. Fix every error (cycles, unknown deps, two tasks in one wave writing the same file, uncovered ACs) and re-run until `valid: true`. Copy the returned `waves` into `architecture.md`.
9. **Ask for approval.** Show the components, the pattern decisions, the endpoint table, and the waves with their parallelism. On approval set `approved.architecture: true` and `phase: "build"` in `state.json`.
