import {
  ContextActionMenu,
  ContextActionOverflowTrigger,
  ContextActionTriggerSlot,
} from "@doolittle/ui";
import { ChevronDown, Play, Wrench } from "lucide-react";
import { useState } from "react";
import type {
  AccountPoolAccount,
  AccountPoolProvider,
  AccountPoolProviderSnapshot,
  AccountPoolStrategy,
  ProviderAuthProvider,
} from "../../shared/contracts";
import type { DisplayAccount } from "../account-pool-ui";
import type { AccountImportDraft } from "../agent-pages-helpers";
import { accountPoolProgress } from "../agent-pages-helpers";
import {
  WorkbenchAction,
  WorkbenchEmpty,
} from "../components/workbench/Workbench";
import { Badge } from "../lib";
import { AccountPoolDirectory } from "./AccountPoolDirectory";
import {
  PROVIDER_POOL_BODY_CLASS,
  PROVIDER_POOL_HEADER_ACTIONS_CLASS,
  PROVIDER_POOL_HEADER_CLASS,
  PROVIDER_POOL_PANEL_CLASS,
  PROVIDER_POOL_ROUTING_CLASS,
  PROVIDER_POOL_ROUTING_LABEL_CLASS,
  PROVIDER_POOL_SUMMARY_CLASS,
  PROVIDER_POOL_TITLE_CLASS,
  PROVIDER_POOL_TOOLBAR_CLASS,
} from "./layout";
import { ProviderIdentity } from "./ProviderIdentity";
import { RotationStrategyPicker } from "./RotationStrategyPicker";

export function AccountPoolPanel({
  accountImport,
  authProvider,
  bridgeInstalled,
  busy,
  descriptor,
  direct,
  onAccountImportChange,
  onDelete,
  onImportDirect,
  onMove,
  onPatch,
  onPreview,
  onRefreshUsage,
  onSetStrategy,
  onSignIn,
  onTest,
  selectedAccountId,
  snapshot,
}: {
  accountImport?: AccountImportDraft;
  authProvider?: ProviderAuthProvider;
  bridgeInstalled: boolean;
  busy: string;
  descriptor: {
    label: string;
    shortLabel: string;
    provider: AccountPoolProvider;
  };
  onAccountImportChange: (draft: AccountImportDraft) => void;
  onDelete: (account: AccountPoolAccount) => Promise<void>;
  onImportDirect?: (draft: AccountImportDraft) => Promise<void>;
  onMove: (
    accounts: DisplayAccount[],
    accountId: string,
    direction: "up" | "down",
  ) => Promise<void>;
  onPatch: (
    account: Pick<AccountPoolAccount, "accountId" | "label">,
    changes: Partial<
      Pick<AccountPoolAccount, "label" | "enabled" | "priority">
    >,
  ) => Promise<void>;
  onPreview: () => void;
  onRefreshUsage: (account: DisplayAccount) => Promise<void>;
  onSetStrategy: (strategy: AccountPoolStrategy) => void;
  onSignIn: (provider: ProviderAuthProvider) => void;
  onTest: (account: DisplayAccount) => Promise<void>;
  selectedAccountId?: string;
  snapshot?: AccountPoolProviderSnapshot;
  direct?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  if (!snapshot) {
    return (
      <section
        aria-label={`${descriptor.label} spawned-agent account pool`}
        className={`${PROVIDER_POOL_PANEL_CLASS} is-unavailable`}
      >
        <div className={PROVIDER_POOL_HEADER_CLASS}>
          <ProviderIdentity initials={descriptor.shortLabel} />
          <div>
            <span className="eyebrow">Spawned-agent routing</span>
            <h3>{descriptor.label}</h3>
          </div>
          <div className="provider-pool-bridge-badge max-[620px]:col-start-2 max-[620px]:justify-self-start">
            <Badge tone="warn">Pool unavailable</Badge>
          </div>
        </div>
        <WorkbenchEmpty title="Account pool is not available">
          Refresh runtime services, then return here to configure agent routing.
        </WorkbenchEmpty>
      </section>
    );
  }

  const progress = accountPoolProgress(snapshot.accounts);
  const accounts = snapshot.accounts;
  const needsAuthRepair = accounts.some(
    (account) =>
      account.health === "needs-reauth" || account.health === "invalid",
  );

  return (
    <section
      aria-label={`${descriptor.label} spawned-agent account pool`}
      className={`${PROVIDER_POOL_PANEL_CLASS} ${expanded ? "is-expanded" : ""}`}
    >
      <ContextActionMenu
        label={`${descriptor.label} account pool`}
        scopeKey={descriptor.provider}
        trigger={
          <ContextActionOverflowTrigger
            title={`${descriptor.label} account pool actions`}
          />
        }
        triggerPlacement="slot"
        items={[
          {
            id: "manage-accounts",
            label: expanded ? "Close account manager" : "Manage accounts",
            onSelect: () => setExpanded((current) => !current),
          },
          {
            id: "preview-route",
            label: "Preview next account",
            disabled: Boolean(busy) || progress.enabled === 0,
            onSelect: onPreview,
          },
          ...(needsAuthRepair && authProvider
            ? [
                {
                  id: "repair-auth",
                  label: "Repair account sign-in…",
                  disabled: Boolean(busy),
                  onSelect: () => onSignIn(authProvider),
                },
              ]
            : []),
        ]}
      >
        <header className={PROVIDER_POOL_HEADER_CLASS}>
          <ProviderIdentity initials={descriptor.shortLabel} />
          <div className={PROVIDER_POOL_TITLE_CLASS}>
            <h3>{descriptor.label}</h3>
            <p>
              {progress.enabled} active · {progress.healthy} ready
            </p>
          </div>
          <div className={PROVIDER_POOL_HEADER_ACTIONS_CLASS}>
            <Badge tone={bridgeInstalled ? "good" : "warn"}>
              {bridgeInstalled ? "Eliza native" : "Unavailable"}
            </Badge>
            {needsAuthRepair && authProvider ? (
              <WorkbenchAction
                onClick={() => authProvider && onSignIn(authProvider)}
                disabled={Boolean(busy)}
                emphasis="secondary"
                icon={Wrench}
                type="button"
              >
                Repair auth
              </WorkbenchAction>
            ) : null}
            <WorkbenchAction
              aria-controls={`provider-pool-${descriptor.provider}`}
              aria-expanded={expanded}
              emphasis="quiet"
              icon={ChevronDown}
              onClick={() => setExpanded((current) => !current)}
              type="button"
            >
              {expanded ? "Done" : "Manage"}
            </WorkbenchAction>
            <ContextActionTriggerSlot />
          </div>
        </header>
      </ContextActionMenu>

      <div
        className={PROVIDER_POOL_BODY_CLASS}
        data-provider-pool-body="true"
        hidden={!expanded}
        id={`provider-pool-${descriptor.provider}`}
      >
        <div
          className={PROVIDER_POOL_TOOLBAR_CLASS}
          data-provider-pool-toolbar="true"
        >
          <dl
            className={PROVIDER_POOL_SUMMARY_CLASS}
            aria-label="Pool readiness"
          >
            <div>
              <dt>Active</dt>
              <dd>
                {progress.enabled}/{accounts.length}
              </dd>
            </div>
            <div>
              <dt>Ready</dt>
              <dd
                className={
                  progress.healthy > 0
                    ? "is-good !text-[var(--good)]"
                    : "is-warn !text-[var(--warn)]"
                }
              >
                {progress.healthy}
              </dd>
            </div>
          </dl>

          <div className={PROVIDER_POOL_ROUTING_CLASS}>
            <label
              className={PROVIDER_POOL_ROUTING_LABEL_CLASS}
              htmlFor={`rotation-strategy-${descriptor.provider}`}
            >
              Strategy
            </label>
            <RotationStrategyPicker
              disabled={Boolean(busy)}
              onChange={(strategy) => onSetStrategy(strategy)}
              providerId={descriptor.provider}
              value={snapshot.strategy}
            />
            <WorkbenchAction
              className="shrink-0"
              onClick={onPreview}
              disabled={Boolean(busy) || progress.enabled === 0}
              emphasis="secondary"
              icon={Play}
              type="button"
            >
              Preview
            </WorkbenchAction>
          </div>
        </div>

        <AccountPoolDirectory
          accountImport={accountImport}
          authProvider={authProvider}
          busy={busy}
          descriptor={descriptor}
          onAccountImportChange={onAccountImportChange}
          onDelete={onDelete}
          onImportDirect={onImportDirect}
          onMove={onMove}
          onPatch={onPatch}
          onRefreshUsage={onRefreshUsage}
          onSignIn={onSignIn}
          onTest={onTest}
          selectedAccountId={selectedAccountId}
          snapshot={snapshot}
          direct={direct}
        />
      </div>
    </section>
  );
}
