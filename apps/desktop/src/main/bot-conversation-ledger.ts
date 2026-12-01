import { chmodSync, existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { isBotId } from "@doolittle/contracts/identifiers";
import { readRegularFileSync, writeJsonAtomicSync } from "@doolittle/storage";

const SESSION_ID = /^[a-zA-Z0-9:_-]{1,128}$/u;
const PROJECT_ID = /^[a-zA-Z0-9:_-]{1,128}$/u;
const MAX_LEDGER_BYTES = 4_000_000;

function invalidControl(value: string, multiline = false): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return (
      code === 127 || (code < 32 && (!multiline || ![9, 10, 13].includes(code)))
    );
  });
}

function validWorkspacePath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 4_096 &&
    isAbsolute(value) &&
    resolve(value) === value &&
    !invalidControl(value)
  );
}

function validProjectContext(
  value: unknown,
): value is NonNullable<BoundConversation["projectContext"]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const context = value as Record<string, unknown>;
  if (
    Object.keys(context).some(
      (key) => !["name", "description", "instructions"].includes(key),
    )
  )
    return false;
  const bounded = (field: unknown) =>
    typeof field === "string" &&
    field.length <= 1_200 &&
    !invalidControl(field, true);
  return (
    bounded(context.name) &&
    !/[\t\r\n]/u.test(context.name as string) &&
    Boolean((context.name as string).trim()) &&
    (context.description === undefined || bounded(context.description)) &&
    (context.instructions === undefined || bounded(context.instructions))
  );
}

export interface BoundConversation {
  sessionId: string;
  botId: string;
  projectId?: string;
  /** Canonical, immutable execution root. Missing on pre-scope legacy records. */
  workspacePath?: string;
  /** Bounded read-only context from the project's owner, not a worker project. */
  projectContext?: {
    name: string;
    description?: string;
    instructions?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface BoundRun {
  runId: string;
  sessionId: string;
  botId: string;
  projectId?: string;
  createdAt: string;
}

export interface BoundProject {
  projectId: string;
  botId: string;
  createdAt: string;
}

export interface BoundResource {
  resourceId: string;
  projectId: string;
  botId: string;
  createdAt: string;
}

interface StoredLedger {
  version: 1;
  conversations: BoundConversation[];
  runs?: BoundRun[];
  projects?: BoundProject[];
  resources?: BoundResource[];
}

function validProject(value: unknown): value is BoundProject {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Partial<BoundProject>;
  return (
    typeof item.projectId === "string" &&
    PROJECT_ID.test(item.projectId) &&
    typeof item.botId === "string" &&
    isBotId(item.botId) &&
    typeof item.createdAt === "string" &&
    !Number.isNaN(Date.parse(item.createdAt))
  );
}

function validResource(value: unknown): value is BoundResource {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Partial<BoundResource>;
  return (
    typeof item.resourceId === "string" &&
    PROJECT_ID.test(item.resourceId) &&
    typeof item.projectId === "string" &&
    PROJECT_ID.test(item.projectId) &&
    typeof item.botId === "string" &&
    isBotId(item.botId) &&
    typeof item.createdAt === "string" &&
    !Number.isNaN(Date.parse(item.createdAt))
  );
}

function validRun(value: unknown): value is BoundRun {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Partial<BoundRun>;
  return (
    typeof item.runId === "string" &&
    SESSION_ID.test(item.runId) &&
    typeof item.sessionId === "string" &&
    SESSION_ID.test(item.sessionId) &&
    typeof item.botId === "string" &&
    isBotId(item.botId) &&
    (item.projectId === undefined ||
      (typeof item.projectId === "string" &&
        PROJECT_ID.test(item.projectId))) &&
    typeof item.createdAt === "string" &&
    !Number.isNaN(Date.parse(item.createdAt))
  );
}

function validConversation(value: unknown): value is BoundConversation {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Partial<BoundConversation>;
  return (
    typeof item.sessionId === "string" &&
    SESSION_ID.test(item.sessionId) &&
    typeof item.botId === "string" &&
    isBotId(item.botId) &&
    (item.projectId === undefined ||
      (typeof item.projectId === "string" &&
        PROJECT_ID.test(item.projectId))) &&
    (item.workspacePath === undefined ||
      validWorkspacePath(item.workspacePath)) &&
    (item.projectContext === undefined ||
      validProjectContext(item.projectContext)) &&
    typeof item.createdAt === "string" &&
    !Number.isNaN(Date.parse(item.createdAt)) &&
    typeof item.updatedAt === "string" &&
    !Number.isNaN(Date.parse(item.updatedAt))
  );
}

function readLedgerCopy(path: string): { present: boolean; bytes?: Buffer } {
  if (!existsSync(path)) return { present: false };
  try {
    return {
      present: true,
      bytes: readRegularFileSync(path, MAX_LEDGER_BYTES),
    };
  } catch {
    return { present: true };
  }
}

function parseLedger(bytes: Buffer | undefined): StoredLedger | null {
  if (!bytes) return null;
  let value: Partial<StoredLedger> | null;
  try {
    value = JSON.parse(bytes.toString("utf8")) as Partial<StoredLedger> | null;
  } catch {
    return null;
  }
  if (
    value?.version !== 1 ||
    !Array.isArray(value.conversations) ||
    value.conversations.some((item) => !validConversation(item)) ||
    (value.runs !== undefined &&
      (!Array.isArray(value.runs) ||
        value.runs.some((item) => !validRun(item)) ||
        new Set(value.runs.map((item) => item.runId)).size !==
          value.runs.length)) ||
    (value.projects !== undefined &&
      (!Array.isArray(value.projects) ||
        value.projects.some((item) => !validProject(item)) ||
        new Set(value.projects.map((item) => item.projectId)).size !==
          value.projects.length)) ||
    (value.resources !== undefined &&
      (!Array.isArray(value.resources) ||
        value.resources.some((item) => !validResource(item)) ||
        new Set(value.resources.map((item) => item.resourceId)).size !==
          value.resources.length)) ||
    new Set(value.conversations.map((item) => item.sessionId)).size !==
      value.conversations.length
  ) {
    return null;
  }
  return value as StoredLedger;
}

/** Main-process authority for persistent session ownership; workers never edit it. */
export class BotConversationLedger {
  private readonly path: string;
  private readonly backupPath: string;
  private readonly conversations = new Map<string, BoundConversation>();
  /** Host-confirmed drafts are authoritative in memory but never inventory. */
  private readonly provisionalConversations = new Map<
    string,
    BoundConversation
  >();
  private readonly runs = new Map<string, BoundRun>();
  private readonly projects = new Map<string, BoundProject>();
  private readonly resources = new Map<string, BoundResource>();
  private readonly importedConversationIds = new Set<string>();

  constructor(runtimeDataDir: string) {
    this.path = resolve(runtimeDataDir, "bots", "conversation-owners.json");
    this.backupPath = resolve(
      runtimeDataDir,
      "bots",
      "conversation-owners.backup.json",
    );
    const primaryCopy = readLedgerCopy(this.path);
    const backupCopy = readLedgerCopy(this.backupPath);
    const primary = parseLedger(primaryCopy.bytes);
    // Normal saves publish identical bytes to both paths. Read each copy
    // through the same bounded file checks, then validate identical data once.
    const backup =
      primaryCopy.bytes && backupCopy.bytes?.equals(primaryCopy.bytes)
        ? primary
        : parseLedger(backupCopy.bytes);
    if ((primaryCopy.present || backupCopy.present) && !primary && !backup) {
      throw new Error(
        "Conversation ownership could not be recovered. Repair is required.",
      );
    }
    if (backup) this.mergeCopy(backup);
    if (primary && primary !== backup) this.mergeCopy(primary);
    if ((!primary && backup) || (primary && !backup)) this.save("repair");
    for (const sessionId of this.conversations.keys()) {
      this.importedConversationIds.add(sessionId);
    }
  }

  private mergeCopy(ledger: StoredLedger): void {
    for (const record of ledger.conversations) {
      const existing = this.conversations.get(record.sessionId);
      if (
        existing &&
        (existing.botId !== record.botId ||
          existing.projectId !== record.projectId ||
          (existing.workspacePath !== undefined &&
            record.workspacePath !== undefined &&
            existing.workspacePath !== record.workspacePath) ||
          (existing.projectContext !== undefined &&
            record.projectContext !== undefined &&
            JSON.stringify(existing.projectContext) !==
              JSON.stringify(record.projectContext)))
      ) {
        throw new Error(
          "Conversation ownership copies disagree. Repair is required.",
        );
      }
      // An interrupted atomic dual-copy save can leave one older legacy
      // record. Never erase an already persisted workspace grant in recovery.
      this.conversations.set(
        record.sessionId,
        existing?.workspacePath && !record.workspacePath ? existing : record,
      );
    }
    for (const run of ledger.runs ?? []) {
      const existing = this.runs.get(run.runId);
      if (
        existing &&
        (existing.botId !== run.botId ||
          existing.sessionId !== run.sessionId ||
          existing.projectId !== run.projectId)
      ) {
        throw new Error("Run ownership copies disagree. Repair is required.");
      }
      this.runs.set(run.runId, run);
    }
    for (const project of ledger.projects ?? []) {
      const existing = this.projects.get(project.projectId);
      if (existing && existing.botId !== project.botId)
        throw new Error(
          "Project ownership copies disagree. Repair is required.",
        );
      this.projects.set(project.projectId, project);
    }
    for (const resource of ledger.resources ?? []) {
      const existing = this.resources.get(resource.resourceId);
      if (
        existing &&
        (existing.botId !== resource.botId ||
          existing.projectId !== resource.projectId)
      )
        throw new Error(
          "Resource ownership copies disagree. Repair is required.",
        );
      this.resources.set(resource.resourceId, resource);
    }
  }

  get(sessionId: string): BoundConversation | null {
    if (!SESSION_ID.test(sessionId))
      throw new Error("Conversation ID is invalid.");
    return (
      this.conversations.get(sessionId) ??
      this.provisionalConversations.get(sessionId) ??
      null
    );
  }

  isProvisional(sessionId: string): boolean {
    if (!SESSION_ID.test(sessionId))
      throw new Error("Conversation ID is invalid.");
    return this.provisionalConversations.has(sessionId);
  }

  /** Inventory contains durable conversations only; drafts stay ephemeral. */
  list(botId: string): BoundConversation[] {
    if (!isBotId(botId)) throw new Error("Bot ID is invalid.");
    return [...this.conversations.values()]
      .filter((record) => record.botId === botId)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  bind(
    botId: string,
    sessionId: string,
    projectId?: string,
    workspacePath?: string,
    projectContext?: BoundConversation["projectContext"],
    options: { provisional?: boolean } = {},
  ): BoundConversation {
    if (
      !isBotId(botId) ||
      !SESSION_ID.test(sessionId) ||
      (projectId !== undefined && !PROJECT_ID.test(projectId)) ||
      (workspacePath !== undefined && !validWorkspacePath(workspacePath)) ||
      (projectContext !== undefined && !validProjectContext(projectContext))
    ) {
      throw new Error("Conversation owner input is invalid.");
    }
    const provisional = this.provisionalConversations.get(sessionId);
    const existing = this.conversations.get(sessionId) ?? provisional;
    if (existing) {
      if (
        existing.botId !== botId ||
        existing.projectId !== projectId ||
        (workspacePath !== undefined &&
          existing.workspacePath !== workspacePath)
      ) {
        throw new Error("Conversation belongs to a different bot or project.");
      }
      if (!provisional || options.provisional) return existing;
      const promoted = {
        ...existing,
        updatedAt: new Date().toISOString(),
      };
      this.provisionalConversations.delete(sessionId);
      this.conversations.set(sessionId, promoted);
      try {
        this.save();
      } catch (error) {
        this.conversations.delete(sessionId);
        this.provisionalConversations.set(sessionId, existing);
        throw error;
      }
      return promoted;
    }
    const now = new Date().toISOString();
    const created: BoundConversation = {
      sessionId,
      botId,
      ...(projectId ? { projectId } : {}),
      ...(workspacePath ? { workspacePath } : {}),
      ...(projectContext ? { projectContext } : {}),
      createdAt: now,
      updatedAt: now,
    };
    if (options.provisional) {
      this.provisionalConversations.set(sessionId, created);
      return created;
    }
    this.conversations.set(sessionId, created);
    try {
      this.save();
    } catch (error) {
      this.conversations.delete(sessionId);
      throw error;
    }
    return created;
  }

  /** One-way legacy repair; never reassigns an established root. */
  bindLegacyWorkspace(
    botId: string,
    sessionId: string,
    workspacePath: string,
  ): BoundConversation {
    const current = this.get(sessionId);
    if (!current || current.botId !== botId || current.workspacePath) {
      throw new Error("Conversation workspace cannot be reassigned.");
    }
    if (!validWorkspacePath(workspacePath))
      throw new Error("Conversation workspace is invalid.");
    const updated = { ...current, workspacePath };
    this.conversations.set(sessionId, updated);
    try {
      this.save();
    } catch (error) {
      this.conversations.set(sessionId, current);
      throw error;
    }
    return updated;
  }

  touch(botId: string, sessionId: string): BoundConversation {
    const current = this.get(sessionId);
    if (!current || current.botId !== botId)
      throw new Error("Conversation belongs to a different bot.");
    const updated = { ...current, updatedAt: new Date().toISOString() };
    if (this.provisionalConversations.has(sessionId)) {
      this.provisionalConversations.set(sessionId, updated);
      return updated;
    }
    this.conversations.set(sessionId, updated);
    try {
      this.save();
    } catch (error) {
      this.conversations.set(sessionId, current);
      throw error;
    }
    return updated;
  }

  getRun(runId: string): BoundRun | null {
    if (!SESSION_ID.test(runId)) throw new Error("Run ID is invalid.");
    return this.runs.get(runId) ?? null;
  }

  bindRun(botId: string, sessionId: string, runId: string): BoundRun {
    if (!SESSION_ID.test(runId)) throw new Error("Run ID is invalid.");
    const conversation = this.get(sessionId);
    if (!conversation || conversation.botId !== botId) {
      throw new Error("Run conversation belongs to a different bot.");
    }
    const existing = this.runs.get(runId);
    if (existing) {
      if (
        existing.botId !== botId ||
        existing.sessionId !== sessionId ||
        existing.projectId !== conversation.projectId
      ) {
        throw new Error(
          "Run belongs to a different bot, conversation, or project.",
        );
      }
      return existing;
    }
    const created = {
      runId,
      sessionId,
      botId,
      ...(conversation.projectId ? { projectId: conversation.projectId } : {}),
      createdAt: new Date().toISOString(),
    };
    // A run submission is the first durable fact about a provisional chat.
    // Promote owner and run in one save so a crash cannot strand runtime work.
    const provisional = this.provisionalConversations.get(sessionId);
    if (provisional) {
      this.provisionalConversations.delete(sessionId);
      this.conversations.set(sessionId, conversation);
    }
    this.runs.set(runId, created);
    try {
      this.save();
    } catch (error) {
      this.runs.delete(runId);
      if (provisional) {
        this.conversations.delete(sessionId);
        this.provisionalConversations.set(sessionId, provisional);
      }
      throw error;
    }
    return created;
  }

  /** Pre-upgrade durable rows without a local run may be unsent draft debris. */
  legacyEmptyConversationCandidates(): BoundConversation[] {
    return [...this.conversations.values()].filter(
      (record) =>
        this.importedConversationIds.has(record.sessionId) &&
        ![...this.runs.values()].some(
          (run) => run.sessionId === record.sessionId,
        ),
    );
  }

  /** Remove only the exact unchanged row after canonical runtime verification. */
  removeVerifiedEmptyLegacyConversation(expected: BoundConversation): boolean {
    if (!this.importedConversationIds.has(expected.sessionId)) return false;
    const current = this.conversations.get(expected.sessionId);
    if (
      !current ||
      current.botId !== expected.botId ||
      current.projectId !== expected.projectId ||
      current.workspacePath !== expected.workspacePath ||
      current.updatedAt !== expected.updatedAt ||
      [...this.runs.values()].some(
        (run) => run.sessionId === expected.sessionId,
      )
    ) {
      return false;
    }
    this.conversations.delete(expected.sessionId);
    try {
      this.save();
    } catch (error) {
      this.conversations.set(expected.sessionId, current);
      throw error;
    }
    this.importedConversationIds.delete(expected.sessionId);
    return true;
  }

  getProject(projectId: string): BoundProject | null {
    if (!PROJECT_ID.test(projectId)) throw new Error("Project ID is invalid.");
    return this.projects.get(projectId) ?? null;
  }

  bindProject(botId: string, projectId: string): BoundProject {
    if (!isBotId(botId) || !PROJECT_ID.test(projectId))
      throw new Error("Project owner input is invalid.");
    const existing = this.projects.get(projectId);
    if (existing) {
      if (existing.botId !== botId)
        throw new Error("Project belongs to a different bot.");
      return existing;
    }
    const created = { botId, projectId, createdAt: new Date().toISOString() };
    this.projects.set(projectId, created);
    try {
      this.save();
    } catch (error) {
      this.projects.delete(projectId);
      throw error;
    }
    return created;
  }

  getResource(resourceId: string): BoundResource | null {
    if (!PROJECT_ID.test(resourceId))
      throw new Error("Resource ID is invalid.");
    return this.resources.get(resourceId) ?? null;
  }

  bindResource(
    botId: string,
    projectId: string,
    resourceId: string,
  ): BoundResource {
    if (!PROJECT_ID.test(resourceId))
      throw new Error("Resource ID is invalid.");
    const project = this.getProject(projectId);
    if (!project || project.botId !== botId)
      throw new Error("Resource project belongs to a different bot.");
    const existing = this.resources.get(resourceId);
    if (existing) {
      if (existing.botId !== botId || existing.projectId !== projectId)
        throw new Error("Resource belongs to a different bot or project.");
      return existing;
    }
    const created = {
      botId,
      projectId,
      resourceId,
      createdAt: new Date().toISOString(),
    };
    this.resources.set(resourceId, created);
    try {
      this.save();
    } catch (error) {
      this.resources.delete(resourceId);
      throw error;
    }
    return created;
  }

  private save(mode: "mutation" | "repair" = "mutation"): void {
    const value: StoredLedger = {
      version: 1,
      conversations: [...this.conversations.values()],
      runs: [...this.runs.values()],
      projects: [...this.projects.values()],
      resources: [...this.resources.values()],
    };
    if (
      Buffer.byteLength(JSON.stringify(value, null, 2)) + 1 >
      MAX_LEDGER_BYTES
    ) {
      // A valid legacy copy can fit on disk while the normalized, pretty
      // representation does not. Keep that sole recovery source untouched.
      if (mode === "repair") return;
      throw new Error(
        "The conversation owner ledger is full. No change was saved.",
      );
    }
    // Two independently atomic copies allow recovery after an interrupted
    // upgrade without permitting a conflicting owner to be silently adopted.
    writeJsonAtomicSync(this.backupPath, value, { trailingNewline: true });
    chmodSync(this.backupPath, 0o600);
    writeJsonAtomicSync(this.path, value, { trailingNewline: true });
    chmodSync(this.path, 0o600);
  }
}
