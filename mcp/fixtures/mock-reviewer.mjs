// Fake second-model reviewer for tests: reads the prompt on stdin, answers with JSON.
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const sawSpec = input.includes("=== SPEC ===") && input.includes("=== IMPLEMENTATION");
  const sawRules = input.includes("Idempotencia") && input.includes("Strategy");
  process.stdout.write("```json\n" + JSON.stringify({
    verdict: sawSpec && sawRules ? "fail" : "pass",
    summary: "mock",
    findings: [{ severity: "high", category: "spec-deviation", ac: "AC-2", location: "CartController.java:10", issue: "no Idempotency-Key", fix: "add header" }],
  }) + "\n```\n");
});
