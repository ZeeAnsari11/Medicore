/**
 * Times the steps of one operation, to find where a slow request spends its time. Silent unless TRACE_PHASES=1,
 * so it costs nothing in normal use: `const t = phaseTrace('sale'); ... t.mark('stock'); ... t.done();`.
 */
const ON = process.env.TRACE_PHASES === '1';

export function phaseTrace(name: string) {
  const started = Date.now();
  let last = started;
  const parts: string[] = [];
  return {
    mark(step: string) {
      if (!ON) return;
      const now = Date.now();
      parts.push(`${step}=${now - last}`);
      last = now;
    },
    done() {
      if (!ON) return;
      console.log(`[trace] ${name} total=${Date.now() - started}ms ${parts.join(' ')}`);
    },
  };
}
