---
name: blueprint
description: Run the full spec-driven DABI lifecycle (Define → Architect → Build → Iterate) that turns a natural-language idea into validated working software. Use when the user wants to build a feature, service or project "from an idea", asks for spec-driven development, a blueprint, or says /blueprint. Also resumes an unfinished blueprint from .blueprint/<feature>/state.json.
argument-hint: "<idea in natural language> | resume <feature>"
---

# Blueprint — spec-driven development with the DABI lifecycle

Intent and implementation stay aligned because **no code is written before a checked spec exists**, and **nothing is called done until it is validated against that spec**.

```
 idea ──► DEFINE ──gate──► ARCHITECT ──gate──► BUILD ──► ITERATE ──pass──► done
          spec.md   user   architecture.md     parallel   validate +   │
          check_spec  OK   tasks.json (waves)  waves      adversarial  │ fail
                           plan_waves      user OK        review       ▼
                                                         fix tasks ──► BUILD (max N loops)
```

| Phase | Skill | Output in `.blueprint/<feature>/` | Gate |
|---|---|---|---|
| **D**efine | `define` | `spec.md` | `blueprint_check_spec` → `ready: true`, then **user approves** |
| **A**rchitect | `architect` | `architecture.md`, `tasks.json` | `blueprint_plan_waves` → `valid: true`, then **user approves** |
| **B**uild | `build` | code + tests, `build-log.md` | every task `done`, project builds |
| **I**terate | `iterate` | `iterations/iter-<n>.md` | no blocking findings, or `max_iterations` reached |

Gates 1 and 2 are human checkpoints. **Build ↔ Iterate runs automatically**, without asking, until it passes or hits the limit.

## State file

`.blueprint/<feature>/state.json`. Create it at Define and update it at every phase change:
```json
{ "feature": "shopping-cart", "phase": "define|architect|build|iterate|done|blocked",
  "iteration": 0, "max_iterations": 3, "approved": { "spec": false, "architecture": false },
  "updated": "<ISO date>" }
```
`<feature>` is a short kebab-case slug derived from the idea.

## Procedure

1. **Resume or start.** If `$ARGUMENTS` starts with `resume`, or `.blueprint/*/state.json` exists with `phase != done`, read it and continue from that phase. Otherwise start Define with `$ARGUMENTS` as the idea.
2. **Define.** Follow the `define` skill. Stop at gate 1: show the spec summary (goal, FR/AC counts, API endpoints) and ask the user to approve or change it.
3. **Architect.** Follow the `architect` skill. Stop at gate 2: show the components, the chosen patterns, the final endpoint list and the waves table, then ask the user to approve.
4. **Build.** Follow the `build` skill (parallel waves of `task-builder` agents).
5. **Iterate.** Follow the `iterate` skill. On blocking findings it appends fix tasks and calls Build again. Loop until it passes or `iteration == max_iterations`.
6. **Finish.** Set `phase: done` (or `blocked`) and report:
   - AC table (pass/fail with evidence)
   - What the adversarial reviewer found and what was fixed
   - Remaining issues, if any, and what you would do next

## Rules

- Never write production code during Define or Architect. Tiny throwaway spikes to check feasibility are allowed and must be deleted.
- The spec is the contract. If implementation reveals that the spec is wrong, **stop and ask the user**. Don't silently edit approved requirements.
- Small requests (one function, a bug fix) don't need the full lifecycle. Say so and just do them, unless the user insists.
- This plugin's theory feeds the phases. The `rest-api-design` rules shape the API contract (Define) and are re-checked in Iterate. The `*-patterns` skills drive design choices (Architect) and are checked for misuse in Iterate.
