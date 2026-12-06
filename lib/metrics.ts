import fs from "node:fs";
import { env } from "./env";

/**
 * Hand-rolled Prometheus text exposition. The registry lives on globalThis so
 * route handlers and server actions, which are separate module graphs, share it.
 */

type Kind = "counter" | "gauge";
type Labels = Record<string, string | number | boolean>;
type Series = { kind: Kind; help: string; values: Map<string, number> };
type Registry = Map<string, Series>;

const key = "__tcMetrics" as const;
const store = globalThis as unknown as { [key]?: Registry };
const registry: Registry = (store[key] ??= new Map());

function series(name: string, kind: Kind, help: string): Series {
  let s = registry.get(name);
  if (!s) registry.set(name, (s = { kind, help, values: new Map() }));
  return s;
}

function labelKey(labels: Labels): string {
  return Object.keys(labels)
    .sort()
    .map((k) => `${k}="${String(labels[k]).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`)
    .join(",");
}

function add(name: string, help: string, labels: Labels, by: number, kind: Kind) {
  const s = series(name, kind, help);
  const lk = labelKey(labels);
  s.values.set(lk, (s.values.get(lk) ?? 0) + by);
}

export function inc(name: string, help: string, labels: Labels = {}, by = 1) {
  add(name, help, labels, by, "counter");
}

export function setGauge(name: string, help: string, labels: Labels, value: number) {
  const s = series(name, "gauge", help);
  s.values.set(labelKey(labels), value);
}

export function gaugeAdd(name: string, help: string, labels: Labels, by: number) {
  add(name, help, labels, by, "gauge");
}

export function countHttp(status: number) {
  const cls = status >= 500 ? "5xx" : status >= 400 ? "4xx" : "2xx";
  inc("thyrocare_http_responses_total", "HTTP responses by status class", { class: cls });
}

export function dbSizeBytes(): number | null {
  try {
    return fs.statSync(env.dbPath).size;
  } catch {
    return null;
  }
}

export function renderMetrics(): string {
  const lines: string[] = [];
  const size = dbSizeBytes();
  lines.push("# TYPE thyrocare_uptime_seconds gauge", `thyrocare_uptime_seconds ${process.uptime().toFixed(1)}`);
  lines.push("# TYPE thyrocare_process_rss_bytes gauge", `thyrocare_process_rss_bytes ${process.memoryUsage().rss}`);
  lines.push("# TYPE thyrocare_info gauge", `thyrocare_info{env="${env.nodeEnv}"} 1`);
  if (size !== null) {
    lines.push("# TYPE thyrocare_db_size_bytes gauge", `thyrocare_db_size_bytes ${size}`);
  }
  for (const [name, s] of [...registry].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`# HELP ${name} ${s.help}`, `# TYPE ${name} ${s.kind}`);
    for (const [labels, value] of [...s.values].sort(([a], [b]) => a.localeCompare(b)))
      lines.push(labels ? `${name}{${labels}} ${value}` : `${name} ${value}`);
  }
  return lines.join("\n") + "\n";
}

/** Test seam: forget everything collected so far. */
export function resetMetrics() {
  registry.clear();
}
