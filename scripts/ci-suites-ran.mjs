import { readFileSync } from "node:fs";

// Fails unless every test of every named suite ran and passed, from vitest's own JSON report. A suite whose needs are not
// met on a machine skips its tests, which vitest counts as a success; in a job that exists to run them, it is a failure.
// Usage: node scripts/ci-suites-ran.mjs "<what they are>" <report.json> <test file>...
const [title, path, ...suites] = process.argv.slice(2);
if (!title || !path || suites.length === 0) {
  console.error('Usage: node scripts/ci-suites-ran.mjs "<what they are>" <report.json> <test file>...');
  process.exit(1);
}
let report;
try {
  report = JSON.parse(readFileSync(path, "utf8"));
} catch {
  console.error(`No vitest report: the ${title[0].toLowerCase()}${title.slice(1)} did not run.`);
  process.exit(1);
}
const results = Array.isArray(report.testResults) ? report.testResults : [];
const bad = [];
for (const suite of suites) {
  const result = results.find((entry) => String(entry.name).replaceAll("\\", "/").endsWith(`/${suite}`));
  const statuses = (result?.assertionResults ?? []).map((test) => test.status);
  const passed = statuses.filter((status) => status === "passed").length;
  console.log(`${String(passed).padStart(3)}/${String(statuses.length).padEnd(3)} ${suite}`);
  if (!result) bad.push(`${suite}: not in the report`);
  else if (statuses.length === 0) bad.push(`${suite}: no test`);
  else if (passed !== statuses.length) bad.push(`${suite}: ${statuses.length - passed} of ${statuses.length} tests did not pass (${[...new Set(statuses.filter((status) => status !== "passed"))].join(", ")})`);
}
if (bad.length) {
  console.error(`\n::error title=${title}::${bad.join("; ")}`);
  process.exit(1);
}
