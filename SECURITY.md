# Security Policy

## Supported versions

| Version                                | Security updates                                               |
| -------------------------------------- | -------------------------------------------------------------- |
| `0.1.x`                                | Supported after the first public `0.1.0` release               |
| Development builds and older snapshots | Not supported; update or reinstall the latest verified release |

## Reporting a vulnerability

Please report security issues **privately** — do not open a public issue for an
unpatched vulnerability.

- Email the repository owner at [solsymbaiex@gmail.com](mailto:solsymbaiex@gmail.com).
  Include a description, affected version/commit, reproduction steps, and
  impact. Do not include secrets or other sensitive data beyond what is needed
  to reproduce the issue.
- If GitHub's [private vulnerability reporting](https://github.com/doolittle-ai/doolittle/security/advisories/new)
  is enabled for this repository, you may use the **Report a vulnerability**
  form under the **Security** tab.

Reports will be handled confidentially as practical. Do not rely on the GitHub
form being available; use the email address above if it is not.

## Security model

Doolittle is terminal-first and **local-first**:

- The HTTP API binds to **loopback (`127.0.0.1`) by default**, so it is reachable
  only from the local machine.
- Exposing the API on a non-loopback interface (e.g. `ELIZA_API_BIND=0.0.0.0`)
  **requires** a bearer token via `ELIZA_API_TOKEN`. Eliza generates a temporary
  process token when one is omitted, so the API is never silently exposed.
- Eliza's native HTTP policy enforces timing-safe authorization, loopback trust,
  DNS-rebinding host checks, origin allowlisting, and terminal-token isolation.
- Trusted loopback requests retain local terminal access. When API-token
  remote access is active, Doolittle's terminal execution and PTY mutation
  routes require both API authorization and `X-Eliza-Terminal-Token`; that
  dedicated token does not authorize other product routes. The canonical
  `/api/terminal/run` endpoint retains Eliza's header-or-body token contract.
- Request bodies admitted to plugin or product routing are capped at 20 MiB,
  including chunked transfers. Oversized bodies receive `413`. Requests
  rejected before routing are not drained; body-framed rejected requests close
  their connection. GET, HEAD, and OPTIONS requests with bodies are rejected.
- Context files loaded through the context-files service are checked by a
  prompt-injection scanner. This is a heuristic, not a guarantee that all
  model inputs or tool content are safe; review untrusted workspace content.
- Treat the data directory, provider credentials, and workspace files as
  sensitive. Local processes with access to the same account may be able to
  read them.

## Hardening checklist for operators

- Keep `ELIZA_API_BIND=127.0.0.1` unless you intentionally need remote access.
  When unset, the host falls back to `DOOLITTLE_HOST`, which defaults to
  `127.0.0.1`.
- If you set a non-loopback host, set a long random `ELIZA_API_TOKEN` and put
  the API behind TLS / a reverse proxy.
- Set a separate long random `ELIZA_TERMINAL_RUN_TOKEN` before allowing remote
  callers to use terminal execution or interactive PTY mutation routes.
- Treat the workspace directory and `.env` as sensitive — they hold credentials.
- Review actions that execute shell commands; approval gates apply to non-CLI
  sources.
