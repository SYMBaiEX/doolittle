#!/usr/bin/env nub
/**
 * Verify that every statically imported package is physically present in the
 * install. `check:monorepo` proves imports are DECLARED; this audit proves the
 * local checkout's install actually materialized them — the distinction behind
 * repeated factory-round confusion where overrides entries (`workspace:2.0.5`)
 * were mistaken for install edges, and where symlinked or partial worktree
 * node_modules hid nested installs entirely.
 *
 * The audit walks the physical node_modules chain from each importing file,
 * independent of export-map resolution conditions, so ESM-only packages do
 * not produce false positives. It is a local diagnostic, not a substitute for
 * dependency declaration enforcement.
 *
 * Usage: nub scripts/check-install-completeness.ts [root]
 */
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, resolve } from "node:path";
import {
  importedModules,
  typeOnlyImportedModules,
  typesShadowPackage,
} from "./check-monorepo";

const builtins = new Set(
  builtinModules.flatMap((name) => [name, `node:${name}`]),
);
const ignored = new Set([
  "node_modules",
  "dist",
  "build",
  "release",
  ".git",
  ".generated",
]);

function sourceFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (ignored.has(entry.name)) return [];
    if (
      entry.isDirectory() &&
      /^(?:\.release-staging-[\w-]+|release\.backup-\d+-\d+)$/u.test(entry.name)
    )
      return [];
    const path = resolve(directory, entry.name);
    return entry.isDirectory()
      ? sourceFiles(path)
      : /\.[cm]?[jt]sx?$/u.test(entry.name)
        ? [path]
        : [];
  });
}

function packageName(specifier: string): string {
  return specifier.startsWith("@")
    ? specifier.split("/").slice(0, 2).join("/")
    : specifier.split("/")[0];
}

/**
 * Physical presence in the node_modules chain, agnostic to export-map
 * resolution conditions. Resolution continues upward past the repository
 * root because linked dependency layouts can hoist beyond it.
 */
export function physicallyReachable(fromFile: string, name: string): boolean {
  let directory = dirname(resolve(fromFile));
  for (;;) {
    const candidate = resolve(directory, "node_modules", name);
    if (existsSync(candidate) && existsSync(resolve(candidate, "package.json")))
      return true;
    const parent = dirname(directory);
    if (parent === directory) return false;
    directory = parent;
  }
}

export interface InstallGap {
  name: string;
  importers: string[];
}

export function findInstallGaps(root: string): InstallGap[] {
  const gaps = new Map<string, Set<string>>();
  const files = [
    ...sourceFiles(resolve(root, "apps")),
    ...sourceFiles(resolve(root, "packages")),
    ...sourceFiles(resolve(root, "scripts")),
    ...sourceFiles(resolve(root, "tests")),
  ];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const typeOnlySpecifiers = typeOnlyImportedModules(file, text);
    for (const specifier of importedModules(file, text)) {
      if (specifier.startsWith(".") || builtins.has(specifier)) continue;
      if (/^(?:@\/|@plugins\/|@characters\/)/u.test(specifier)) continue;
      const name = packageName(specifier);
      if (physicallyReachable(file, name)) continue;
      // Type-only imports are satisfied by a physically present @types
      // shadow, matching TypeScript resolution — types-only packages like
      // hast have no runtime artifact to install.
      if (
        typeOnlySpecifiers.includes(specifier) &&
        physicallyReachable(file, typesShadowPackage(name))
      )
        continue;
      if (!gaps.has(name)) gaps.set(name, new Set());
      gaps.get(name)?.add(file);
    }
  }
  return [...gaps.entries()]
    .map(([name, importers]) => ({
      name,
      importers: [...importers]
        .sort()
        .map((file) => file.replace(`${root}/`, "")),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function main(): void {
  const root = resolve(process.argv[2] ?? process.cwd());
  const nodeModules = resolve(root, "node_modules");
  const stat = lstatSync(nodeModules, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink())
    console.error(
      "warning: node_modules is a whole-directory symlink; workspace links " +
        "inside resolve to the symlink target's checkout, not this one. " +
        "Run `nub run worktree:overlay` for correct worktree resolution.",
    );
  else if (!stat)
    console.error("warning: no node_modules directory at the audit root.");

  const gaps = findInstallGaps(root);
  if (gaps.length) {
    console.error("Install completeness check failed:");
    for (const gap of gaps) {
      console.error(
        `- ${gap.name}: imported but not installed (${gap.importers.length} files)`,
      );
      for (const importer of gap.importers.slice(0, 4))
        console.error(`    ${importer}`);
    }
    console.error(
      "Declared dependencies need `nub install` to materialize; overrides entries never create install edges.",
    );
    process.exit(1);
  }
  console.log("Install completeness check passed.");
}

if (import.meta.main) main();
