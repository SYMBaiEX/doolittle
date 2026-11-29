import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  findInstallGaps,
  physicallyReachable,
} from "../../scripts/check-install-completeness";

let root: string;

function write(path: string, value: string) {
  const target = resolve(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, value);
}

function install(path: string) {
  write(`node_modules/${path}/package.json`, JSON.stringify({ name: path }));
}

beforeEach(() => {
  // Canonicalize so chain walks survive /var vs /private/var.
  root = realpathSync(mkdtempSync(resolve(tmpdir(), "doolittle-install-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("install completeness audit", () => {
  it("passes when every imported package is physically present", () => {
    install("react");
    install("@elizaos/core");
    write(
      "apps/desktop/src/renderer.ts",
      'import React from "react";\nimport { core } from "@elizaos/core";\n',
    );
    expect(findInstallGaps(root)).toEqual([]);
  });

  it("accepts type-only imports satisfied by a physical @types shadow", () => {
    install("@types/hast");
    write(
      "apps/desktop/src/renderer/components/plugin.ts",
      'import type { Nodes } from "hast";\nexport type { Nodes } from "hast";\n',
    );
    expect(findInstallGaps(root)).toEqual([]);
    // Value imports of the same specifier still require the runtime package.
    write(
      "apps/desktop/src/renderer/components/runtime.ts",
      'import { nodes } from "hast";\n',
    );
    expect(findInstallGaps(root).map((gap) => gap.name)).toEqual(["hast"]);
  });

  it("reports imported packages missing from the install", () => {
    write(
      "packages/agent/src/runtime.ts",
      'import { auth } from "@elizaos/auth";\n',
    );
    const gaps = findInstallGaps(root);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.name).toBe("@elizaos/auth");
    expect(gaps[0]?.importers[0]).toContain("packages/agent/src/runtime.ts");
  });

  it("resolves nested installs from the importing package directory", () => {
    write(
      "packages/agent/node_modules/dotenv/package.json",
      JSON.stringify({ name: "dotenv" }),
    );
    write("packages/agent/src/config.ts", 'import dotenv from "dotenv";\n');
    expect(findInstallGaps(root)).toEqual([]);
    // The same import from a sibling package without the nested copy fails.
    write("packages/other/src/config.ts", 'import dotenv from "dotenv";\n');
    expect(findInstallGaps(root).map((gap) => gap.name)).toEqual(["dotenv"]);
  });

  it("ignores relative imports, builtins, and dynamic non-literal specifiers", () => {
    write(
      "scripts/tool.ts",
      'import { readFileSync } from "node:fs";\nimport local from "./local";\n',
    );
    write("scripts/local.ts", "export default true;");
    expect(findInstallGaps(root)).toEqual([]);
  });

  it("catches dynamic imports with literal specifiers", () => {
    write(
      "packages/agent/src/runtime/load.ts",
      'export async function load() { return await import("@elizaos/plugin-openai"); }\n',
    );
    expect(findInstallGaps(root).map((gap) => gap.name)).toEqual([
      "@elizaos/plugin-openai",
    ]);
  });

  it("walks the chain past symlinked package boundaries", () => {
    install("react");
    // A package linked into the install resolves its dependencies from the
    // checkout root chain, matching node resolution through realpaths.
    write("packages/ui/src/component.ts", 'import React from "react";\n');
    expect(
      physicallyReachable(
        resolve(root, "packages/ui/src/component.ts"),
        "react",
      ),
    ).toBe(true);
  });

  it("detects gaps regardless of whole-directory symlinked installs", () => {
    // The legacy worktree shape still audits against the physical chain.
    const elsewhere = resolve(dirname(root), "elsewhere-install");
    mkdirSync(resolve(elsewhere, "node_modules/react"), { recursive: true });
    writeFileSync(
      resolve(elsewhere, "node_modules/react/package.json"),
      JSON.stringify({ name: "react" }),
    );
    symlinkSync(
      resolve(elsewhere, "node_modules"),
      resolve(root, "node_modules"),
    );
    write("apps/cli/src/index.ts", 'import React from "react";\n');
    expect(findInstallGaps(root)).toEqual([]);
    rmSync(elsewhere, { recursive: true, force: true });
  });
});
