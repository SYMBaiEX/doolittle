import { isBotId } from "@doolittle/contracts/identifiers";
import type { AgentTransportRequest, HttpMethod } from "../../shared/contracts";
import { API_ALLOWLIST, isAllowedQueryAllowed } from "./agent-api-allowlist";
import { fullyDecodeComponent, isRecord } from "./input-validation";

const API_ORIGIN = "http://desktop.local";
const MAX_API_BODY_BYTES = 1_000_000;
const MAX_API_RESPONSE_BYTES = 2_000_000;
const MAX_SESSION_ARCHIVE_RESPONSE_BYTES = 2_100_000;
const MAX_ARTIFACT_API_RESPONSE_BYTES = 8_000_000;
const AGENT_REQUEST_HEADERS = new Set([
  "accept",
  "content-type",
  "x-elizaos-client-id",
  "x-elizaos-ui-language",
]);

export function parseApiPath(path: string, method: HttpMethod): string {
  if (!path.startsWith("/") || path.includes("\\")) {
    throw new Error("Backend API path must be an absolute local path.");
  }
  const rawPathname = path.split(/[?#]/u, 1)[0] ?? "";
  const decodedPathname = fullyDecodeComponent(rawPathname);
  if (decodedPathname === null) {
    throw new Error("Backend API path contains invalid encoding.");
  }
  if (
    rawPathname.includes("//") ||
    decodedPathname.includes("\\") ||
    decodedPathname.includes("//") ||
    decodedPathname
      .split("/")
      .some((segment) => segment === "." || segment === "..")
  ) {
    throw new Error("Backend API path contains unsafe traversal tokens.");
  }
  const parsed = new URL(path, API_ORIGIN);
  if (parsed.origin !== API_ORIGIN || parsed.username || parsed.password) {
    throw new Error("Backend API path must be local to the desktop process.");
  }
  if (parsed.hash) throw new Error("Backend API fragments are not allowed.");
  if (parsed.pathname === "/") {
    throw new Error("Backend API path is required.");
  }
  const candidate = API_ALLOWLIST[method].find(
    (entry) =>
      entry.exact === parsed.pathname || entry.predicate?.(parsed.pathname),
  );
  if (!candidate) {
    throw new Error(
      `Backend path is not available from desktop: ${parsed.pathname}`,
    );
  }
  if (!isAllowedQueryAllowed(candidate, parsed.searchParams)) {
    throw new Error(`Unsupported query on backend path: ${parsed.pathname}`);
  }

  return parsed.search
    ? `${parsed.pathname}?${parsed.searchParams.toString()}`
    : parsed.pathname;
}

export function validateAgentTransportRequest(
  unsafeRequest: unknown,
): AgentTransportRequest {
  if (!isRecord(unsafeRequest)) {
    throw new Error("Invalid Eliza desktop transport request.");
  }
  const requestId = unsafeRequest.requestId;
  if (
    typeof requestId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/u.test(requestId)
  ) {
    throw new Error("Eliza desktop transport request ID is invalid.");
  }
  const botId = unsafeRequest.botId;
  if (botId !== undefined && !isBotId(botId)) {
    throw new Error("Eliza desktop bot target is invalid.");
  }
  const originConversationId = unsafeRequest.originConversationId;
  if (
    originConversationId !== undefined &&
    (typeof originConversationId !== "string" ||
      !/^[a-zA-Z0-9:_-]{1,128}$/u.test(originConversationId))
  ) {
    throw new Error("Eliza desktop originating conversation is invalid.");
  }
  const workspacePath = unsafeRequest.workspacePath;
  if (
    workspacePath !== undefined &&
    (typeof workspacePath !== "string" ||
      !workspacePath ||
      workspacePath.length > 4_096)
  ) {
    throw new Error("Eliza desktop workspace is invalid.");
  }
  const method = unsafeRequest.method;
  if (
    method !== "GET" &&
    method !== "POST" &&
    method !== "PATCH" &&
    method !== "DELETE"
  ) {
    throw new Error("Unsupported Eliza desktop transport method.");
  }
  if (typeof unsafeRequest.path !== "string") {
    throw new Error("Eliza desktop transport path is required.");
  }
  const body = unsafeRequest.body;
  if (body !== undefined && body !== null && typeof body !== "string") {
    throw new Error("Eliza desktop transport body must be serialized text.");
  }
  if (method === "GET" && body !== undefined && body !== null) {
    throw new Error("GET Eliza desktop requests cannot include a body.");
  }
  if (
    typeof body === "string" &&
    new TextEncoder().encode(body).byteLength > MAX_API_BODY_BYTES
  ) {
    throw new Error("Desktop API request body is too large.");
  }
  if (!isRecord(unsafeRequest.headers)) {
    throw new Error("Eliza desktop transport headers are required.");
  }
  const headers: Record<string, string> = {};
  for (const [unsafeName, unsafeValue] of Object.entries(
    unsafeRequest.headers,
  )) {
    const name = unsafeName.toLowerCase();
    if (!AGENT_REQUEST_HEADERS.has(name)) continue;
    if (
      typeof unsafeValue !== "string" ||
      unsafeValue.length > 1_024 ||
      /[\r\n]/u.test(unsafeValue)
    ) {
      throw new Error(`Invalid Eliza desktop transport header: ${name}`);
    }
    headers[name] = unsafeValue;
  }
  return {
    ...(botId === undefined ? {} : { botId }),
    ...(originConversationId === undefined ? {} : { originConversationId }),
    ...(workspacePath === undefined ? {} : { workspacePath }),
    requestId,
    path: unsafeRequest.path,
    method,
    headers,
    ...(body === undefined ? {} : { body }),
  };
}

export function apiResponseLimit(path: string): number {
  if (path.startsWith("/sessions/export?")) {
    return MAX_SESSION_ARCHIVE_RESPONSE_BYTES;
  }
  return /^(?:\/codegen\/runs\/[^/]+\/artifacts\/(?:0|[1-9]\d*)|\/media\/library\/[a-z0-9][a-z0-9-]{0,180})$/u.test(
    path,
  )
    ? MAX_ARTIFACT_API_RESPONSE_BYTES
    : MAX_API_RESPONSE_BYTES;
}
