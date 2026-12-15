---
name: build
description: DABI phase 3 (Build). Execute the approved task graph in .blueprint/<feature>/tasks.json as parallel waves, launching one task-builder subagent per task concurrently with disjoint file ownership, then verify the project builds. Use after Architect, when Iterate adds fix tasks, or when the user says /build.
argument-hint: "[feature] [--only T5,T6]"
---

# Build — parallel waves of task-builders

Input: `tasks.json` + `architecture.md` with `approved.architecture: true`. Fix tasks added by Iterate don't need re-approval.

## Steps

1. **Recompute waves.** Call `blueprint_plan_waves` with the tasks whose `status != "done"` (plus the done ones they depend on). Abort and fix the graph if it's `valid: false`. With `--only`, restrict to those ids and their pending dependencies.
2. **For each wave, in order:**
   1. Launch **one `task-builder` agent per task, all in the same message**, so they run concurrently. Cap at **5 per batch**. If a wave is larger, run several batches.
   2. Give each agent a self-contained prompt (it can't see this conversation):
      - The task JSON (id, title, files = **write scope**, covers, patterns, api_rules, done_when)
      - The exact text of the ACs it covers, copied from `spec.md`
      - The relevant `architecture.md` excerpts: its components, pattern decisions, the endpoint rows it implements, the test names for its ACs
      - `test_command` / `build_command` from `tasks.json`
      - Paths to the contract files from wave 1 it must code against
   3. Wait for all agents in the wave. For each report:
      - `done` → set `status: "done"` in `tasks.json`.
      - `blocked` / `failed` → retry **once** with the agent's notes added to the prompt. If it fails again, set `status: "blocked"` and skip all dependants. Don't improvise the fix in the main thread unless it's trivial and inside the task's scope.
      - Scope violation (it touched files outside `files`) → review the change. Keep it only if it's harmless, and record it.
   4. Append the wave result to `build-log.md` (task, status, files changed, tests run, notes).
3. **Whole-project check.** Run `build_command` once. A failure here becomes input for Iterate. Don't loop on it here.
4. Update `state.json`: `phase: "iterate"` (or `blocked` if a contract task in wave 1 is blocked) and hand over to the `iterate` skill.

## Parallel-safety rules

- Two tasks in one wave never share a write path. `blueprint_plan_waves` enforces this. Never bypass it.
- Builders may **read** anything but **write** only inside their own `files`.
- Shared files (dependency manifest, global config, route registry) belong to a single task, usually in the contracts or integration wave.
- No git commits or pushes during Build unless the user asked for them.
