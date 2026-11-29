#!/usr/bin/env nub
/**
 * Overlay a main checkout's node_modules install into a linked git worktree.
 *
 * Builder worktrees historically symlinked the whole `node_modules` directory
 * from the main checkout. Workspace links inside (`@doolittle/agent` ->
 * `../../packages/agent`) then resolve to the MAIN checkout's packages, so
 * cross-package imports in worktree verification exercise stale code. Nested
 * workspace installs (`packages/agent/node_modules`, vendor packages) vanish
 * entirely, so version-conflicted dependencies resolve to the wrong copy.
 *
 * This script replaces the whole-directory symlink with a real overlaid tree:
 * workspace symlinks are mirrored verbatim — relative links resolve inside the
 * worktree's own checkout because the layout is identical — while third-party
 * packages stay shared with the main install through absolute symlinks.
 *
 * Usage:
 *   nub scripts/overlay-worktree-node-modules.ts [worktree] [--source main]
 *   nub scripts/overlay-worktree-node-modules.ts --check [worktree]
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

const MARKER = ".doolittle-overlay.json";

export interface OverlayStats {
  directories: number;
  sharedPackages: number;
  mirroredLinks: number;
  copiedFiles: number;
  vendorPrepared: number;
  warnings: string[];
}

function isInsideNodeModules(path: string): boolean {
  return path.split(sep).includes("node_modules");
}

function isWithin(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function present(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

/**
 * List repo-relative node_modules directories without descending into one.
 * Build output trees (release bundles, dist) can carry their own nested
 * installs; they are artifacts, not part of the workspace install graph.
 */
const SCAN_SKIP = new Set([
  ".git",
  ".generated",
  ".turbo",
  "build",
  "dist",
  "release",
]);

export function findNodeModuleDirs(root: string): string[] {
  const found: string[] = [];
  function walk(directory: string, depth: number) {
    if (depth > 8) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SCAN_SKIP.has(entry.name)) continue;
      const path = resolve(directory, entry.name);
      if (entry.name === "node_modules") {
        found.push(relative(root, path).replaceAll("\\", "/"));
        continue;
      }
      walk(path, depth + 1);
    }
  }
  walk(root, 0);
  return found.sort();
}

interface MirrorContext {
  sourceRoot: string;
  worktreeRoot: string;
  stats: OverlayStats;
}

/** Rewrite one symlink target so it is correct at the mirrored location. */
function mirrorSymlinkTarget(target: string, context: MirrorContext): string {
  if (!isAbsolute(target)) {
    // Relative links keep their meaning because the overlay mirrors the exact
    // layout: the same textual target resolves to the worktree's own path for
    // repo content and to shared overlay entries for install content.
    return target;
  }
  if (
    isWithin(context.sourceRoot, target) &&
    !isInsideNodeModules(target) &&
    existsSync(
      resolve(context.worktreeRoot, relative(context.sourceRoot, target)),
    )
  ) {
    // An absolute link into the source checkout's repo content (rather than
    // its install) must follow the worktree's copy of that content.
    return resolve(context.worktreeRoot, relative(context.sourceRoot, target));
  }
  return target;
}

function mirrorEntry(
  sourceEntry: string,
  worktreeEntry: string,
  context: MirrorContext,
): void {
  const stat = lstatSync(sourceEntry);
  if (stat.isSymbolicLink()) {
    symlinkSync(
      mirrorSymlinkTarget(readlinkSync(sourceEntry), context),
      worktreeEntry,
    );
    context.stats.mirroredLinks += 1;
    return;
  }
  if (stat.isDirectory()) {
    const name = sourceEntry.split(sep).pop() ?? "";
    if (name.startsWith("@") || name === ".bin") {
      // Scoped folders mix registry packages with workspace links, and .bin
      // mixes both kinds of shims; they must be real overlaid directories.
      mkdirSync(worktreeEntry, { recursive: true });
      for (const nested of readdirSync(sourceEntry))
        mirrorEntry(
          resolve(sourceEntry, nested),
          resolve(worktreeEntry, nested),
          context,
        );
      return;
    }
    // A regular third-party package: share the main install wholesale. Its
    // internal layout (including any nested node_modules) stays consistent
    // because dependents resolve through the realpath inside the source.
    symlinkSync(sourceEntry, worktreeEntry, "dir");
    context.stats.sharedPackages += 1;
    return;
  }
  if (stat.isFile()) {
    cpSync(sourceEntry, worktreeEntry);
    context.stats.copiedFiles += 1;
  }
}

function overlayOneDir(
  sourceDir: string,
  worktreeDir: string,
  context: MirrorContext,
): void {
  mkdirSync(worktreeDir, { recursive: true });
  for (const entry of readdirSync(sourceDir)) {
    if (entry === MARKER) continue;
    const worktreeEntry = resolve(worktreeDir, entry);
    if (present(worktreeEntry))
      rmSync(worktreeEntry, { recursive: true, force: true });
    mirrorEntry(resolve(sourceDir, entry), worktreeEntry, context);
  }
}

/** True when the directory is one of our overlays and can be refreshed. */
export function isOverlayDir(nodeModules: string): boolean {
  return existsSync(resolve(nodeModules, MARKER));
}

export interface OverlayOptions {
  /** Replace an existing non-overlay node_modules directory. */
  force?: boolean;
  /**
   * Extract digest-verified upstream SDK packages into the worktree when its
   * vendor tree is unprepared (default true). Vendor bytes are gitignored
   * generated content, so a fresh worktree ships only package.json stubs and
   * verbatim vendor links dangle until preparation runs.
   */
  prepareVendor?: boolean;
}

/** Vendor packages whose extracted content has not been generated yet. */
export function unpreparedVendorPackages(worktreeRoot: string): string[] {
  const parent = resolve(worktreeRoot, "vendor/elizaos/packages");
  if (!existsSync(parent)) return [];
  const missing: string[] = [];
  for (const entry of readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".prepare-")) continue;
    const contents = readdirSync(resolve(parent, entry.name)).filter(
      (name) => name !== "package.json" && name !== "node_modules",
    );
    if (contents.length === 0) missing.push(entry.name);
  }
  return missing.sort();
}

function prepareVendorPackages(
  worktreeRoot: string,
  stats: OverlayStats,
): void {
  const script = resolve(worktreeRoot, "scripts/prepare-eliza-source.ts");
  const missing = unpreparedVendorPackages(worktreeRoot);
  if (missing.length === 0) return;
  if (!existsSync(script)) {
    stats.warnings.push(
      `vendor SDK packages are not extracted in the worktree (${missing.length} missing) and scripts/prepare-eliza-source.ts is unavailable.`,
    );
    return;
  }
  // The prepare script extracts the tracked, digest-verified upstream
  // archives; it targets the worktree because its root is script-relative.
  const result = spawnSync(process.execPath, [script], {
    cwd: worktreeRoot,
    stdio: "pipe",
    encoding: "utf8",
  });
  if (result.status !== 0) {
    stats.warnings.push(
      `vendor SDK preparation failed: ${(result.stderr || result.stdout || "").trim().split("\n").pop()}`,
    );
    return;
  }
  stats.vendorPrepared = missing.length;
}

/**
 * Overlay every node_modules directory present in the source checkout into
 * the worktree at the same repo-relative path.
 */
export function overlayWorktreeNodeModules(
  sourceRoot: string,
  worktreeRoot: string,
  options: OverlayOptions = {},
): OverlayStats {
  // Canonicalize: path comparisons against realpath-ed link targets fail
  // when a root is reached through a symlinked parent (/var vs /private/var).
  sourceRoot = realpathSync(resolve(sourceRoot));
  worktreeRoot = realpathSync(resolve(worktreeRoot));
  if (sourceRoot === worktreeRoot)
    throw new Error("source and worktree must differ");
  const sourceNodeModules = resolve(sourceRoot, "node_modules");
  if (!existsSync(sourceNodeModules))
    throw new Error(`source checkout has no node_modules: ${sourceRoot}`);

  const stats: OverlayStats = {
    directories: 0,
    sharedPackages: 0,
    mirroredLinks: 0,
    copiedFiles: 0,
    vendorPrepared: 0,
    warnings: [],
  };
  const context: MirrorContext = { sourceRoot, worktreeRoot, stats };

  // Vendor extraction replaces whole package directories, so it must run
  // before mirroring; otherwise it would destroy freshly overlaid nested
  // installs inside vendor packages.
  if (options.prepareVendor !== false)
    prepareVendorPackages(worktreeRoot, stats);

  const dirs = findNodeModuleDirs(sourceRoot);
  if (!dirs.includes("node_modules")) dirs.unshift("node_modules");

  const overlaid: string[] = [];
  for (const relativeDir of dirs) {
    const worktreeDir = resolve(worktreeRoot, relativeDir);
    if (!existsSync(dirname(worktreeDir))) {
      stats.warnings.push(
        `${relativeDir}: parent missing in worktree, skipped.`,
      );
      continue;
    }
    const existing = lstatSync(worktreeDir, { throwIfNoEntry: false });
    if (existing) {
      // A symlinked node_modules is never a real install — replacing the
      // legacy whole-directory symlink is this tool's purpose. Real foreign
      // installs are only replaced when they are our overlays or --forced.
      const replaceable =
        existing.isSymbolicLink() ||
        (existing.isDirectory() && isOverlayDir(worktreeDir));
      if (!replaceable && !options.force) {
        stats.warnings.push(
          `${relativeDir}: existing directory is not an overlay, skipped (use --force).`,
        );
        continue;
      }
      rmSync(worktreeDir, { recursive: true, force: true });
    }
    overlayOneDir(resolve(sourceRoot, relativeDir), worktreeDir, context);
    overlaid.push(relativeDir);
    stats.directories += 1;
  }

  const marker = `${JSON.stringify({ source: sourceRoot, overlaidAt: new Date().toISOString() }, null, 2)}\n`;
  for (const relativeDir of overlaid)
    writeFileSync(resolve(worktreeRoot, relativeDir, MARKER), marker);

  // Surface repo-content links whose target does not exist in the worktree,
  // for example packages removed or renamed on the worktree's branch.
  for (const relativeDir of overlaid)
    for (const broken of brokenWorktreeLinks(
      resolve(worktreeRoot, relativeDir),
    ))
      stats.warnings.push(
        `${relativeDir}: link target missing in worktree: ${broken}`,
      );
  return stats;
}

function brokenWorktreeLinks(directory: string, depth = 0): string[] {
  if (depth > 2) return [];
  const broken: string[] = [];
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return broken;
  }
  for (const entry of entries) {
    const path = resolve(directory, entry.name);
    if (entry.isSymbolicLink()) {
      if (existsSync(path)) continue;
      const target = readlinkSync(path);
      const resolved = isAbsolute(target)
        ? target
        : resolve(dirname(path), target);
      // Shared links into the source install are the overlay's purpose; only
      // links that stay inside the worktree indicate branch drift.
      if (!isInsideNodeModules(resolved)) broken.push(entry.name);
    } else if (
      entry.isDirectory() &&
      (entry.name.startsWith("@") || entry.name === ".bin")
    )
      broken.push(...brokenWorktreeLinks(path, depth + 1));
  }
  return broken;
}

/**
 * Verify that an overlaid worktree mirrors the source install and that its
 * workspace links resolve inside the worktree rather than the source checkout.
 */
export function checkOverlay(
  sourceRoot: string,
  worktreeRoot: string,
): string[] {
  sourceRoot = realpathSync(resolve(sourceRoot));
  worktreeRoot = realpathSync(resolve(worktreeRoot));
  const failures: string[] = [];
  const rootNodeModules = resolve(worktreeRoot, "node_modules");
  const rootStat = lstatSync(rootNodeModules, { throwIfNoEntry: false });
  if (!rootStat) return ["worktree has no node_modules."];
  if (rootStat.isSymbolicLink())
    return [
      "worktree node_modules is a whole-directory symlink; run the overlay script.",
    ];
  if (!isOverlayDir(rootNodeModules))
    return ["worktree node_modules is not an overlay (no marker file)."];

  for (const relativeDir of findNodeModuleDirs(sourceRoot)) {
    const sourceDir = resolve(sourceRoot, relativeDir);
    const worktreeDir = resolve(worktreeRoot, relativeDir);
    if (!existsSync(worktreeDir)) {
      if (existsSync(dirname(worktreeDir)))
        failures.push(`${relativeDir}: missing in worktree overlay.`);
      continue;
    }
    for (const entry of readdirSync(sourceDir)) {
      if (entry === MARKER) continue;
      if (!present(resolve(worktreeDir, entry)))
        failures.push(`${relativeDir}/${entry}: missing in worktree overlay.`);
    }
  }

  // The defining property: workspace links must resolve into the worktree's
  // own checkout, never into the source checkout's repo content. Check every
  // overlaid directory, including nested workspace installs.
  let worktreeLinks = 0;
  for (const relativeDir of findNodeModuleDirs(sourceRoot)) {
    const worktreeDir = resolve(worktreeRoot, relativeDir);
    if (!existsSync(worktreeDir)) continue;
    for (const scope of readdirSync(worktreeDir)) {
      if (!scope.startsWith("@")) continue;
      const scopeDir = resolve(worktreeDir, scope);
      if (!isRealDirectory(scopeDir)) continue;
      for (const entry of readdirSync(scopeDir)) {
        const link = resolve(scopeDir, entry);
        const stat = lstatSync(link, { throwIfNoEntry: false });
        if (!stat?.isSymbolicLink() || !existsSync(link)) continue;
        let real: string;
        try {
          real = realpathSync(link);
        } catch {
          continue;
        }
        if (isInsideNodeModules(real)) continue;
        if (isWithin(worktreeRoot, real)) {
          worktreeLinks += 1;
          continue;
        }
        if (isWithin(sourceRoot, real))
          failures.push(
            `${relativeDir}/${scope}/${entry}: resolves into the source checkout (${real}).`,
          );
      }
    }
  }
  if (worktreeLinks === 0)
    failures.push(
      "no workspace links resolve inside the worktree; overlay is not effective.",
    );
  return [...new Set(failures)];
}

function isRealDirectory(path: string): boolean {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return false;
  return stat.isDirectory() && !stat.isSymbolicLink();
}

function discoverSourceCheckout(worktree: string): string | undefined {
  const result = spawnSync(
    "git",
    ["-C", worktree, "rev-parse", "--path-format=absolute", "--git-common-dir"],
    { encoding: "utf8" },
  );
  if (result.status !== 0) return undefined;
  const common = result.stdout.trim();
  if (!common) return undefined;
  // <main>/.git for linked worktrees and for the main checkout itself.
  return dirname(common);
}

function usage(): never {
  console.error(
    "Usage: nub scripts/overlay-worktree-node-modules.ts [worktree] [--source checkout] [--check] [--force]",
  );
  process.exit(1);
}

function main(): void {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const force = args.includes("--force");
  let explicitSource: string | undefined;
  const positional: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--source") {
      explicitSource = args[index + 1];
      if (!explicitSource) usage();
      index += 1;
    } else if (arg === "--check" || arg === "--force") {
      // handled above
    } else if (arg.startsWith("--")) usage();
    else positional.push(arg);
  }
  if (positional.length > 1) usage();
  const worktree = resolve(positional[0] ?? process.cwd());
  const source = explicitSource
    ? resolve(explicitSource)
    : discoverSourceCheckout(worktree);
  if (!source || !existsSync(resolve(source, "node_modules"))) {
    console.error(
      explicitSource
        ? `Source checkout has no node_modules: ${explicitSource}`
        : "Could not discover the main checkout; pass --source explicitly.",
    );
    process.exit(1);
  }
  if (resolve(source) === worktree) {
    console.error(
      "The worktree argument resolves to the source checkout itself; nothing to overlay.",
    );
    process.exit(1);
  }

  if (check) {
    const failures = checkOverlay(source, worktree);
    if (failures.length) {
      console.error(`Overlay check failed for ${worktree}:`);
      for (const failure of failures) console.error(`- ${failure}`);
      process.exit(1);
    }
    console.log(`Overlay check passed for ${worktree}.`);
    return;
  }

  const stats = overlayWorktreeNodeModules(source, worktree, { force });
  for (const warning of stats.warnings) console.error(`warning: ${warning}`);
  console.log(
    `Overlaid ${stats.directories} node_modules directories into ${worktree}: ` +
      `${stats.sharedPackages} shared packages, ${stats.mirroredLinks} mirrored links, ${stats.copiedFiles} files` +
      (stats.vendorPrepared
        ? `, ${stats.vendorPrepared} vendor SDK packages extracted`
        : "") +
      ".",
  );
  if (stats.warnings.length) process.exitCode = 1;
}

if (import.meta.main) main();
