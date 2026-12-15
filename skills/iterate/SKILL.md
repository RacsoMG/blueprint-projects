---
name: iterate
description: DABI phase 4 (Iterate). Validate the built implementation against the blueprint spec with three parallel checks (spec-validator runs tests and checks every AC, rest-api-reviewer applies the 8 REST rules, and adversarial-critic gets a second model to look for gaps, regressions and spec deviations), verify the findings, then automatically turn blocking ones into fix tasks and loop back to Build until it passes or max_iterations is reached. Use after Build or when the user says /iterate.
argument-hint: "[feature]"
---

# Iterate — validate, criticise, close the loop

## One iteration

1. `iteration += 1` in `state.json`.
2. **Collect the implementation** for reviewers: `git diff <base>` if this is a git repo (base = commit before Build started, recorded in `build-log.md`). Otherwise, the list of files changed from `build-log.md`.
3. **Run the validators in parallel**, launching the agents in one message:
   - `spec-validator`: runs build and tests, gives every AC and NFR a status (pass/fail/untested) with evidence.
   - `rest-api-reviewer`: only if the spec has an API contract. Gives it the endpoint list and the changed controllers.
   - `adversarial-critic`: second-model review. It uses the external reviewer when `review_provider_status` is configured (Codex CLI, Ollama, OpenRouter…), otherwise a second Claude model.
   - Optional: `design-pattern-advisor` on changed files, to check the pattern decisions in `architecture.md` were implemented as intended and nothing was over-engineered.
4. **Verify before you trust.** A critic can be confidently wrong. For every `critical`/`high` finding from the critic or API reviewer, open the cited location and confirm it. Mark each finding `confirmed` / `rejected (reason)`.
5. **Classify:**
   - **Blocking**: AC `fail` or `untested`, test/build failure, API lint `error`, confirmed `critical`/`high` finding, confirmed spec deviation.
   - **Non-blocking**: medium/low findings and API warnings with a justification. Record them, don't loop on them.
   - **Spec problem**: the implementation is right and the spec is wrong or ambiguous. **Stop and ask the user.** Never edit an approved spec silently.
6. **Write** `iterations/iter-<n>.md` from `templates/iteration-report.md`.
7. **Decide:**
   - No blocking items → `phase: "done"` and the final report (see the `blueprint` skill).
   - Blocking items and `iteration < max_iterations` → create **fix tasks** in `tasks.json`: `id: "FIX-<n>-<k>"`, `files` = the minimal write scope, `covers` = affected ACs, `depends_on` set so fixes that touch the same files are serialised, `title` = finding + expected result. Then run the `build` skill with `--only` those ids, and come back here. **Don't ask the user between iterations.**
   - Blocking items and `iteration == max_iterations` → `phase: "blocked"`. Report what still fails, what you tried, and options. Stop.

## Adversarial review details

- The critic sends the spec, the architecture and the diff to the configured provider. If that's an external service (not localhost), say once which provider receives the code.
- Re-run the critic on every iteration, against the new diff, so fixes don't introduce regressions.
- Two models agreeing on a finding → high confidence. Critic-only findings → verify (step 4).
