# Iteration <n> — <feature> — <date>

Verdict: **PASS | FAIL (<k> blocking)** · reviewer model: <claude-opus | codex | ollama:qwen2.5-coder | …>

## Acceptance criteria
| AC | Status | Evidence |
|---|---|---|
| AC-1 | pass | `CarritoControllerTest.addProduct_returns201` green |
| AC-2 | fail | second POST with same key created 2 rows (`PagoIT`) |

## Build & tests
`<build_command>` → <ok / failed: first error line> · tests: <passed>/<total>

## REST rules (rest-api-reviewer)
| # | Rule | Status | Note |
|---|---|---|---|
| 2 | Idempotencia | ❌ | key not persisted before charge |

## Adversarial findings
| Sev | Category | Location | Issue | Verified |
|---|---|---|---|---|
| high | spec-deviation | `PagoService.java:42` | charge happens before key is stored | confirmed |
| medium | design | `NotificadorFactory` | factory with one impl | rejected: SMS lands in FR-4 |

## Blocking → fix tasks
- FIX-<n>-1: <finding> → <expected result> (covers AC-2, files: …)

## Non-blocking (recorded, not fixed)
- <item>
