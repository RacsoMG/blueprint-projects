# blueprint-projects

Spec-driven development for Claude Code. It takes a natural-language idea to **working, validated software** through the **DABI lifecycle** (Define → Architect → Build → Iterate). The design knowledge from the `02 Teoria` slides (8 design patterns + 8 REST API rules) is built into each phase.

```
/blueprint-projects:blueprint "API de carrito con pago por tarjeta, PayPal o Bizum"
```

## How the two halves work together

| Phase | Lifecycle side | Theory side |
|---|---|---|
| **Define** | idea → `spec.md` with FR/AC/NFR ids. `blueprint_check_spec` gates it | The API contract is linted against the 8 REST rules inside the spec gate |
| **Architect** | `architecture.md` + `tasks.json`. `blueprint_plan_waves` computes parallel waves | Pattern decisions via `*-patterns` skills, `recommend_pattern` and `design-pattern-advisor`. Final endpoints linted to 0 errors |
| **Build** | `task-builder` agents run concurrently per wave, with disjoint file ownership | Each task carries its assigned `patterns` + `api_rules`. Spring recipes in `rest-api-design/references` |
| **Iterate** | `spec-validator` + `adversarial-critic` (second model). Fix tasks loop back to Build automatically | `rest-api-reviewer` re-checks the 8 rules. The critic checks pattern misuse |

Human gates: after Define (spec) and after Architect (plan). Build ↔ Iterate then loops without asking, up to `max_iterations` (default 3).

Artifacts go in your project under `.blueprint/<feature>/`: `spec.md`, `architecture.md`, `tasks.json`, `build-log.md`, `iterations/iter-N.md`, `state.json`. The run can be resumed with `/blueprint-projects:blueprint resume <feature>`.

## Components by category

### Skills: lifecycle
| Skill | Phase |
|---|---|
| `blueprint` | Orchestrates the full DABI run, gates and state, plus resume |
| `define` | Idea → checked spec (template in `templates/spec.md`) |
| `architect` | Spec → architecture + parallel task graph (`templates/`) |
| `build` | Runs the waves of `task-builder` agents |
| `iterate` | Validates, runs the adversarial review, turns findings into fix tasks, loops |

### Skills: theory
| Skill | Covers |
|---|---|
| `creational-patterns` | Singleton, Factory Method, Builder |
| `structural-patterns` | Adapter, Decorator, Facade |
| `behavioral-patterns` | Observer, Strategy |
| `rest-api-design` | 8 rules + `references/spring-implementation.md` |

### Subagents
| Agent | Role | Writes code? |
|---|---|---|
| `task-builder` | Implements one task inside its owned files, plus the AC tests | yes |
| `spec-validator` | Runs build/tests, gives each AC pass/fail/untested with evidence | no |
| `adversarial-critic` | Second-model critic (external model, or Claude Opus as fallback) | no |
| `design-pattern-advisor` | Pattern decisions (Architect) and conformance (Iterate) | no |
| `rest-api-reviewer` | Audit against the 8 REST rules (Iterate) | no |

### MCP server `blueprint` (Node 18+, zero dependencies)
| Tool | Phase | Purpose |
|---|---|---|
| `blueprint_check_spec` | Define | Sections, ids, FR→AC coverage, testable ACs, vague wording, open questions, API lint |
| `blueprint_plan_waves` | Architect/Build | DAG check, cycles, file clashes per wave, AC coverage → waves |
| `review_provider_status` | Iterate | Which second model is configured |
| `adversarial_review` | Iterate | Sends spec + diff to the second model and returns `{verdict, findings}` |
| `lint_api_endpoints` | all | 8-rule REST linter with a suggested rewrite |
| `get_pattern` / `recommend_pattern` / `get_api_rule` / `list_topics` | all | Theory lookups |

## Second model for adversarial review

Optional. Without it, `adversarial-critic` reviews as Claude Opus, which is still a different model from the Sonnet builders. To use a non-Claude model, set **one** of these before starting Claude Code, either in your shell or in `settings.json` → `"env"`:

```bash
# Any CLI that reads the prompt on stdin ({prompt_file} is also available as a path)
BLUEPRINT_REVIEW_COMMAND="codex exec -"                 # OpenAI Codex CLI
BLUEPRINT_REVIEW_COMMAND="ollama run qwen2.5-coder:14b" # local open-source model

# Or any OpenAI-compatible endpoint
BLUEPRINT_REVIEW_BASE_URL="http://localhost:11434/v1"   # Ollama / LM Studio / vLLM / OpenRouter …
BLUEPRINT_REVIEW_MODEL="qwen2.5-coder:14b"
BLUEPRINT_REVIEW_API_KEY="..."                          # only if the endpoint needs one
BLUEPRINT_REVIEW_TIMEOUT_MS=600000                      # optional
```
⚠️ `adversarial_review` sends your spec and code to that provider. Use a local model (Ollama/LM Studio) for private code.
Check the exact Codex CLI flags with `codex exec --help` for your version.

## Install / develop

```
/plugin marketplace add "C:/Users/oskri/Downloads/proyectos CV/02 Teoria/teoria-plugin"
/plugin install blueprint-projects@teoria-local
```
Restart Claude Code afterwards.

- Tests: `node mcp/test.mjs` (17 checks, including a mock second-model reviewer in `mcp/fixtures/`)
- Validate: `claude plugin validate .`
- Slide text lives in both `mcp/catalog.mjs` and the theory SKILL.md files. Edit them together.
