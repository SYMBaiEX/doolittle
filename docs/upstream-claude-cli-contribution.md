# Upstream Claude CLI contribution analysis

## Summary

Round 40 asked whether Doolittle's Claude Code CLI hardening could become a
bounded upstream contribution to `elizaOS/eliza`. The answer is **no upstream
pull request should be opened from the current evidence**.

The audit accurately describes the vendored ElizaOS 2.0.5 baseline, but live
upstream has already corrected the two smallest defects: CLI mode now uses
Node's `child_process.spawn` and suppresses Claude CLI tools. The remaining
Doolittle behavior is either an intentional upstream transport boundary or a
Doolittle/Electron-specific worker architecture. Porting those pieces would be
an unapproved feature or speculative hardening, not a reproduced defect fix
inside the contribute-to-eliza scope.

## Scope decision under the contribution skill

The operator requested this work, so the demand gate is satisfied. The affected
surface, Anthropic model-provider execution, is also within the core runtime
mission surface. The contribution still fails the material-outcome gate:

- no current upstream failure was reproduced for the originally proposed patch;
- two of the four proposed changes are already upstream;
- the other two are design changes or Doolittle-specific integration rather
  than bounded defect repairs; and
- the remaining process-tree hardening difference has no demonstrated reachable
  failure in the real Claude CLI path, so upstream rules treat it as a
  speculative guard.

There is also a target-branch drift that would need to be resolved before any
future submission. The installed skill's project metadata says to target
`vibestack`, while the live repository has default branch `develop`, no current
branch literally named `vibestack`, a `vibestack-development` branch, and live
`AGENTS.md:40` guidance saying contribution pull requests target `develop`.
Live repository instructions appear to supersede the stale registry branch
name, but that should be confirmed before opening any upstream PR.

## Evidence inspected

Doolittle's SDK contract pins stable ElizaOS `2.0.5` in
`package.json:5-48`. The vendored Anthropic source receipt in
`vendor/elizaos/source-builds.json:223-234` identifies:

- artifact: `vendor/elizaos/elizaos-plugin-anthropic-2.0.5-c094a549.tgz`
- upstream commit: `c094a549fee09f6e06911b8486b9789b536401aa`
- upstream package path: `plugins/plugin-anthropic`
- recorded SHA-256: `24f189f69c68699ba06010095c5033260175d06a3206fb4dd54b828ebfca6543`

The local archive digest was recomputed with `shasum -a 256` and matched that
record exactly. The upstream API identifies `c094a549` as the 2.0.5 stable
release preparation merge dated 2026-11-11T15:31:53Z.

Live upstream was inspected without installing or executing its lifecycle
scripts:

- `develop`: `5aa40ed0123303cf7099e87548447257ebaa951a`
  (`fix(agent-host): check accept queue saturation without assuming Linux somaxconn`)
- `vibestack-development`: `5cd9e8c169b390a87b89bae982e7c47045c76f0a`
  (`fix(drivers): enforce type-only gen/ imports across all 6 remaining conformance drivers`)

Targeted GitHub duplicate scans covered open and closed issues/PRs for
`claude cli`, `ANTHROPIC_AUTH_MODE`, Node spawn, and `--tools`. Relevant merged
upstream history includes PR #40665 (`Vibestack development`), PR #40338
(`Restore the Anthropic plugin build`), and PR #36691 (passing the output token
cap to the Claude CLI). No open duplicate of the originally proposed four-part
contribution was found, but the important point is that the small fixes are
already present upstream.

No live Claude CLI or model invocation was run: `claude` is not installed on
this machine. This document therefore uses static source comparison and checked
test fixtures only; it does not claim live provider evidence.

## Gap analysis

### 1. Bun-only spawn versus Node-compatible hardened process execution

**Vendored 2.0.5 baseline.** The audit was correct for the pinned baseline:
`plugins/plugin-anthropic/utils/claude-cli.ts` at `c094a549` says in its file
header that CLI mode shells out through `Bun.spawn`, is Bun-only, and fails on
Node runtimes (lines 1-7). `getBunRuntime` throws `Bun runtime is required for
CLI mode` at lines 176-197. Buffered generation calls `getBunRuntime().spawn`
at lines 292-296, streaming does so at lines 370-374, and startup preflight in
`plugins/plugin-anthropic/init.ts` uses `Bun.spawnSync` at lines 36-53.

**Live upstream.** This gap is already closed. On current `develop`,
`packages/plugin-anthropic/src/cli.vibe` imports `spawn` from
`node:child_process` at lines 33-35 and starts buffered CLI requests through
that Node API at lines 69-73. Streaming startup also uses `spawn` at lines
168-172. The `vibestack-development` revision has the same shape, with the
import at lines 56-59 and process start at lines 91-96.

**Doolittle implementation.** Doolittle's independent runner,
`packages/plugins/provider-transport/src/command.ts:107-144`, also uses Node
`spawn` with `shell: false`, separate stdio, detached POSIX process groups,
timeouts, cancellation, and capture limits. `killProcessTree` at lines 54-97
terminates a process group on POSIX or a fixed-system `taskkill.exe` path on
Windows. Behavior coverage is in `tests/boundary/provider-command.test.ts`;
for example, lines 59-128 exercise launcher-plus-worker termination on cancel
and timeout.

**Contribution judgment.** The portable Node-spawn portion is already upstream,
so it cannot be contributed as a fix. The remaining Doolittle delta is mainly
process-group/tree termination and combined stdout/stderr budgeting. Current
upstream already has a timeout, abort signal, child termination, and per-stream
8 MiB caps. A fake shim could be constructed to show that a descendant survives
`child.kill()`, but that would not prove the real Claude CLI creates such a
descendant on this tool-suppressed inference path. Without that real external
evidence, porting the process-tree runner is exactly the kind of speculative
guard the upstream rules exclude.

### 2. Tool suppression

**Vendored 2.0.5 baseline.** `buildCliArgs` in
`plugins/plugin-anthropic/utils/claude-cli.ts:65-83` constructed `claude -p`
arguments with model and output format but no tool-suppression flag.

**Live upstream.** This gap is also already closed. On current `develop`,
`packages/plugin-anthropic/src/cli.vibe:45-57` builds arguments containing
`--tools` followed by an empty value at lines 51-52. The same lines are 68-76
on `vibestack-development`, with suppression at lines 74-75.

**Doolittle implementation.** Doolittle passes the same suppression in
`packages/plugins/plugin-claude-code/src/cli.ts:19-31`, with the rationale at
lines 26-28: Eliza owns planning, tools, approvals, and lifecycle, so the CLI is
only an inference transport and must not start a nested agent loop.

**Contribution judgment.** There is no upstream diff to contribute. Doolittle's
implementation converged on the same flag upstream already uses.

### 3. Tool-contract prompt serialization and structured output

**Vendored 2.0.5 baseline.** The baseline intentionally refused native message,
tool, tool-choice, and response-schema requests in CLI mode:
`plugins/plugin-anthropic/models/text.ts:1497-1501` throws that these contracts
are not supported when `ANTHROPIC_AUTH_MODE=cli`.

**Live upstream.** The refusal is not an accidental missing feature; it is a
specified transport boundary. `spec/anthropic/index.md:16-23` says native
messages, tools, tool choice, and schemas require the Messages API transport,
and the Quint rule at lines 29-33 maps CLI auth plus any of those inputs to
`RefuseAnthropic`. Current implementation preserves that behavior in
`packages/plugin-anthropic/src/index.vibe:824-830` on `develop` (lines
824-830 are also the refusal path on `vibestack-development`).

**Doolittle implementation.** Doolittle deliberately implements a narrower
product fallback rather than the full upstream contract:

- `packages/plugins/provider-transport/src/prompt.ts:16-24` serializes the
  prompt-only model input and appends tool text.
- `packages/plugins/provider-transport/src/prompt.ts:74-100` renders a
  `TEXT-TRANSPORT TOOL CONTRACT` with tool choice, output instructions, and
  JSON-encoded tool definitions.
- `packages/plugins/plugin-claude-code/src/anthropic.ts:70-92` recognizes the
  special case of one non-`none` tool choice, sends that tool's parameters as a
  CLI JSON schema, and returns the resulting text.
- `packages/plugins/plugin-claude-code/src/cli.ts:33-35` passes
  `--json-schema`, and lines 82-104 parse the CLI JSON payload and prefer
  `structured_output`.

This is useful for Doolittle's constrained fallback, but it is not a correct
general implementation of Eliza's native tool contract: the function still
returns text, does not produce native typed tool calls for the multi-tool
envelope, and depends on Claude CLI behavior that was not live-verified here.
Changing upstream would require changing the spec's explicit transport rule,
proving the real CLI contract, implementing the full data shape, updating Quint
and conformance coverage, and running the full upstream verification suite.
That is a feature/design proposal, not the smallest defect repair.

### 4. Worker seam

**Doolittle implementation.** The worker seam is real but tightly coupled to
Doolittle's desktop trust architecture:

- `packages/plugins/plugin-claude-code/src/types.ts:17-24` exposes an
  `invokeCliPrint` injection port.
- `packages/plugins/plugin-claude-code/src/anthropic.ts:79-93` uses that port
  when present.
- `packages/agent/src/runtime/native/plugin-registry/providers.ts:167-190`
  routes worker-bot Claude invocations through the host operation
  `claude.invoke`.
- `apps/desktop/src/main/bot-process/host-bridge.ts:211-214` admits that
  operation only for worker runtimes.
- `apps/desktop/src/main/bot-process-registry.ts:1302-1345` validates the
  grant, payload shape, selected model, prompt sizes, workspace scope, and then
  invokes the CLI in the trusted host context.

**Contribution judgment.** This is not an upstream defect fix. It is a
Doolittle/Electron privilege and process-isolation design with no equivalent
consumer in upstream `plugin-anthropic`. Upstreaming it would be a large
architectural feature requiring a maintainer-approved product need, a threat
model, and a cross-runtime design. It is not bounded reviewable material.

## Smallest candidate reconsidered

The only plausibly small remaining candidate is process-tree termination in
current upstream CLI execution. It still fails the evidence gate today:

1. current upstream already suppresses Claude CLI tools, reducing the expected
   reasons for user-controlled descendant processes;
2. no real Claude CLI executable is available on this machine, so no real
   descendant behavior was observed;
3. a synthetic shim can only prove how Node process groups work, not that the
   production Claude CLI path reaches the failure; and
4. the skill and upstream review rules require a real, reachable problem and
   reject speculative guards.

Accordingly, even this smallest candidate should not be submitted yet.

## What would make a future upstream contribution eligible

A future contribution should start only after all of these are true:

1. a concrete failure is reproduced on current upstream `develop` (or whatever
   maintainers confirm as the live contribution base), using the same method
   before and after the patch;
2. the failure is in a primary user path and is not already fixed upstream;
3. for provider behavior, the real Claude CLI path is exercised with redacted
   inputs and the exact provider/model/client identities recorded;
4. the change follows the upstream spec/VibeLang/conformance workflow rather
   than copying Doolittle's TypeScript/Electron design wholesale; and
5. the full upstream-required verification, including `pnpm verify`, is run or
   any impossible check is explicitly documented before opening the PR.

Useful evidence for a renewed process-hardening proposal would include a real
`claude -p` invocation that observably leaves or waits on a descendant after
abort/timeout while `--tools ""` is active. Useful evidence for structured
output would require maintainer agreement to change the current spec boundary,
plus proof that the installed Claude CLI versions upstream supports actually
accept and honor the schema flag.

## Conclusion

Do not open an upstream PR from this round. The accurate 2.0.5 audit is stale
for the two smallest fixes, and the remaining Doolittle pieces are not bounded
defect repairs under the contribution skill. This document is the reviewable
analysis artifact requested for that outcome.
