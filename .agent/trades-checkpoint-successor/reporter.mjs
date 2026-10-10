// Every leaf and final summary is reported; no name filter or skipped result is admitted.
export default async function* historicalReporter(source) {
  for await (const event of source) {
    if (["test:pass", "test:fail", "test:summary", "test:diagnostic"].includes(event.type)) {
      yield JSON.stringify(event) + "\n";
    }
  }
}
