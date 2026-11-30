import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../../../..");
const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as {
  exports: Record<string, string>;
};

/** Entries that client components may import. */
const CLIENT_SAFE = ["./schemas", "./search", "./schemas/hire", "./dto"];
/** Client-safe subpaths of other packages; followed and checked transitively. */
const FOLLOWED = new Set([
  "@intgetion/kit/tz",
  "@intgetion/kit/money",
  "@intgetion/taxonomy/catalog",
  "@intgetion/companies/company-mark",
]);
/** Bare packages a client-safe entry may reach. */
const ALLOWED_BARE = new Set(["zod", ...FOLLOWED]);

// Type-only imports are erased at compile time and are skipped.
const SPECIFIER =
  /(?:import|export)\s(?!type\s)[^"']*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

function resolveFile(base: string): string {
  for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) {
    if (existsSync(candidate) && candidate.endsWith(".ts")) return candidate;
  }
  throw new Error(`cannot resolve ${base}`);
}

function resolvePackageSubpath(spec: string): string {
  const [scope, name, ...rest] = spec.split("/");
  const dir = resolve(ROOT, "node_modules", scope!, name!);
  const sub = JSON.parse(readFileSync(resolve(dir, "package.json"), "utf8")) as {
    exports: Record<string, string>;
  };
  const target = sub.exports[`./${rest.join("/")}`];
  if (!target) throw new Error(`no export for ${spec}`);
  return resolve(dir, target);
}

/** Bare specifiers reachable from `entry`, following relative and allowed package imports. */
function reachableBare(entry: string): Set<string> {
  const seen = new Set<string>();
  const bare = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(SPECIFIER)) {
      const spec = (match[1] ?? match[2])!;
      if (spec.startsWith(".")) {
        if (spec.endsWith(".json")) bare.add(`json:${spec}`);
        else queue.push(resolveFile(resolve(dirname(file), spec)));
      } else {
        bare.add(spec);
        if (FOLLOWED.has(spec)) queue.push(resolvePackageSubpath(spec));
      }
    }
  }
  return bare;
}

describe("client-safe package entries", () => {
  it.each(CLIENT_SAFE)("%s reaches no server-only module", (name) => {
    const target = pkg.exports[name];
    expect(target).toBeDefined();
    const bare = [...reachableBare(resolve(ROOT, target!))];
    expect(bare.filter((spec) => !ALLOWED_BARE.has(spec))).toEqual([]);
  });
});
