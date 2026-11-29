import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkOverlay,
  findNodeModuleDirs,
  overlayWorktreeNodeModules,
} from "../../scripts/overlay-worktree-node-modules";

let root: string;
let main: string;
let worktree: string;

function write(base: string, path: string, value: unknown) {
  const target = resolve(base, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(
    target,
    typeof value === "string" ? value : JSON.stringify(value),
  );
}

function link(base: string, path: string, target: string) {
  const location = resolve(base, path);
  mkdirSync(dirname(location), { recursive: true });
  symlinkSync(target, location);
}

/** A repository checkout shape, without any install. */
function checkoutFiles(base: string) {
  write(base, "package.json", {
    name: "fixture",
    version: "1.0.0",
    workspaces: ["packages/*"],
  });
  for (const name of ["alpha", "beta"]) {
    write(base, `packages/${name}/package.json`, {
      name: `@doolittle/${name}`,
      version: "1.0.0",
      private: true,
      type: "module",
    });
    write(
      base,
      `packages/${name}/src/index.ts`,
      `export const ${name} = true;`,
    );
  }
}

/** The source checkout's install: mixed workspace links and registry copies. */
function installFiles(base: string) {
  write(base, "node_modules/.modules.yaml", "hoisted: true");
  link(base, "node_modules/@doolittle/alpha", "../../packages/alpha");
  link(base, "node_modules/@doolittle/beta", "../../packages/beta");
  write(base, "node_modules/react/package.json", {
    name: "react",
    version: "19.0.0",
  });
  write(base, "node_modules/react/index.js", "module.exports = {};");
  write(base, "node_modules/react/bin/tool.js", "#!/usr/bin/env node\n");
  write(base, "node_modules/@registry/leftpad/package.json", {
    name: "@registry/leftpad",
    version: "1.0.0",
  });
  link(base, "node_modules/@registry/local", "../../packages/alpha");
  link(base, "node_modules/.bin/reactool", "../react/bin/tool.js");
  write(base, "node_modules/dotenv/package.json", {
    name: "dotenv",
    version: "17.0.0",
  });
  // Nested workspace install: a version-conflicted copy plus workspace links.
  write(base, "packages/beta/node_modules/dotenv/package.json", {
    name: "dotenv",
    version: "18.0.0",
  });
  link(base, "packages/beta/node_modules/@doolittle/alpha", "../../../alpha");
}

beforeEach(() => {
  // Canonicalize so realpath comparisons survive /var vs /private/var.
  root = realpathSync(mkdtempSync(resolve(tmpdir(), "doolittle-overlay-")));
  main = resolve(root, "main");
  worktree = resolve(root, "wt");
  for (const base of [main, worktree]) checkoutFiles(base);
  installFiles(main);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("worktree node_modules overlay", () => {
  it("discovers nested node_modules directories without descending into them", () => {
    expect(findNodeModuleDirs(main)).toEqual([
      "node_modules",
      "packages/beta/node_modules",
    ]);
  });

  it("mirrors workspace links into the worktree's own checkout", () => {
    overlayWorktreeNodeModules(main, worktree);
    const stats = lstatSync(resolve(worktree, "node_modules"));
    expect(stats.isDirectory()).toBe(true);
    expect(stats.isSymbolicLink()).toBe(false);

    const alpha = resolve(worktree, "node_modules/@doolittle/alpha");
    expect(lstatSync(alpha).isSymbolicLink()).toBe(true);
    expect(realpathSync(alpha)).toBe(resolve(worktree, "packages/alpha"));
    expect(realpathSync(alpha)).not.toBe(resolve(main, "packages/alpha"));

    // Node-style resolution from a dependent package lands in the worktree.
    const require = createRequire(
      resolve(worktree, "packages/beta/src/index.ts"),
    );
    expect(require.resolve("@doolittle/alpha/package.json")).toBe(
      resolve(worktree, "packages/alpha/package.json"),
    );
  });

  it("exposes worktree-only edits through the overlay", () => {
    overlayWorktreeNodeModules(main, worktree);
    write(
      worktree,
      "packages/alpha/src/index.ts",
      "export const alpha = 'worktree-edit';",
    );
    const throughOverlay = resolve(
      worktree,
      "node_modules/@doolittle/alpha/src/index.ts",
    );
    expect(readFileSync(throughOverlay, "utf8")).toContain("worktree-edit");
    const throughMain = resolve(
      main,
      "node_modules/@doolittle/alpha/src/index.ts",
    );
    expect(readFileSync(throughMain, "utf8")).not.toContain("worktree-edit");
  });

  it("shares third-party packages with the source install", () => {
    overlayWorktreeNodeModules(main, worktree);
    const react = resolve(worktree, "node_modules/react");
    expect(lstatSync(react).isSymbolicLink()).toBe(true);
    expect(realpathSync(react)).toBe(resolve(main, "node_modules/react"));

    // Mixed scope directories must be real overlaid folders so registry
    // entries and workspace links can differ.
    const scope = resolve(worktree, "node_modules/@registry");
    const scopeStat = lstatSync(scope);
    expect(scopeStat.isDirectory()).toBe(true);
    expect(scopeStat.isSymbolicLink()).toBe(false);
    expect(realpathSync(resolve(scope, "leftpad"))).toBe(
      resolve(main, "node_modules/@registry/leftpad"),
    );
    // A workspace-style link sharing the scope resolves into the worktree.
    expect(realpathSync(resolve(scope, "local"))).toBe(
      resolve(worktree, "packages/alpha"),
    );
    // A workspace link inside the same scope resolves into the worktree.
    expect(realpathSync(resolve(scope, "local"))).toBe(
      resolve(worktree, "packages/alpha"),
    );

    // .bin shims are mirrored and stay executable through the overlay.
    const shim = resolve(worktree, "node_modules/.bin/reactool");
    expect(lstatSync(shim).isSymbolicLink()).toBe(true);
    expect(readFileSync(shim, "utf8")).toContain("#!/usr/bin/env node");
  });

  it("overlays nested workspace installs with conflicted versions", () => {
    overlayWorktreeNodeModules(main, worktree);
    const nested = resolve(worktree, "packages/beta/node_modules");
    expect(lstatSync(nested).isSymbolicLink()).toBe(false);

    const alpha = resolve(nested, "@doolittle/alpha");
    expect(realpathSync(alpha)).toBe(resolve(worktree, "packages/alpha"));

    // The conflicted nested copy wins over the root copy, as in the source.
    const require = createRequire(
      resolve(worktree, "packages/beta/src/index.ts"),
    );
    const dotenv = require.resolve("dotenv/package.json");
    expect(dotenv).toBe(
      `${realpathSync(resolve(nested, "dotenv"))}/package.json`,
    );
    expect(
      JSON.parse(readFileSync(dotenv, "utf8")) as { version: string },
    ).toMatchObject({ version: "18.0.0" });
  });

  it("passes its own check and refreshes idempotently", () => {
    overlayWorktreeNodeModules(main, worktree);
    expect(checkOverlay(main, worktree)).toEqual([]);
    const again = overlayWorktreeNodeModules(main, worktree);
    expect(again.warnings).toEqual([]);
    expect(checkOverlay(main, worktree)).toEqual([]);
  });

  it("rejects the whole-directory symlink shape that caused stale verification", () => {
    rmSync(resolve(worktree, "node_modules"), { recursive: true, force: true });
    symlinkSync(
      resolve(main, "node_modules"),
      resolve(worktree, "node_modules"),
    );
    const failures = checkOverlay(main, worktree).join("\n");
    expect(failures).toContain("whole-directory symlink");
  });

  it("reports install drift when the source gains new entries", () => {
    overlayWorktreeNodeModules(main, worktree);
    write(main, "node_modules/chalk/package.json", {
      name: "chalk",
      version: "5.0.0",
    });
    const failures = checkOverlay(main, worktree).join("\n");
    expect(failures).toContain(
      "node_modules/chalk: missing in worktree overlay",
    );
    overlayWorktreeNodeModules(main, worktree);
    expect(checkOverlay(main, worktree)).toEqual([]);
  });

  it("keeps absolute links into repo content pointed at the worktree", () => {
    // Some installs materialize workspace links as absolute paths. They must
    // still follow the worktree's copy of the repository.
    link(
      main,
      "node_modules/@doolittle/gamma",
      resolve(main, "packages/alpha"),
    );
    overlayWorktreeNodeModules(main, worktree);
    const gamma = resolve(worktree, "node_modules/@doolittle/gamma");
    expect(realpathSync(gamma)).toBe(resolve(worktree, "packages/alpha"));
  });

  it("refuses to replace a foreign real install without force", () => {
    overlayWorktreeNodeModules(main, worktree);
    rmSync(resolve(worktree, "node_modules"), { recursive: true, force: true });
    mkdirSync(resolve(worktree, "node_modules"), { recursive: true });
    writeFileSync(resolve(worktree, "node_modules/foreign.txt"), "keep");
    const stats = overlayWorktreeNodeModules(main, worktree);
    expect(stats.warnings.join("\n")).toContain("not an overlay");
    const forced = overlayWorktreeNodeModules(main, worktree, { force: true });
    expect(forced.warnings).toEqual([]);
    expect(checkOverlay(main, worktree)).toEqual([]);
  });
});
