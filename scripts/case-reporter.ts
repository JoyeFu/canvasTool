// Node's test runner supplies structured events, including names, durations and failure evidence.
export default async function* report(events: AsyncIterable<import("node:test/reporters").TestEvent>) {
  for await (const { type, data } of events) {
    if (type !== "test:pass" && type !== "test:fail") continue
    const { name, line, details, file } = data
    const error = "error" in details ? details.error?.cause || details.error : undefined
    yield JSON.stringify({
      name,
      line,
      file,
      durationMs: details.duration_ms,
      status: data.skip || data.todo ? "skipped" : type === "test:pass" ? "passed" : "failed",
      log: error && String(error instanceof Error ? error.stack || error : error).slice(0, 30000),
    }) + "\n"
  }
}
