// @takonaut/tako-bridge — governed Takonaut delivery workflows for Pi.
//
// Commands:
//   /tako-setup                 install required Pi companion packages
//   /tako-login [api-base-url]  connect with device authorization
//   /tako-status                reconcile session and lifecycle state
//   /tako-reconnect             authorize a replacement personal Pi key
//   /tako-cancel-ack            acknowledge an observed cancellation request
//   /tako-cleanup               clean retained terminal managed worktrees
//   /tako-diagnostics W PATH    explicitly upload one redacted Diagnostic bundle
//   /tako-report                review a sanitised GitHub issue or local draft
//   /tako-update                view releases, scoped upgrade instructions, and check preferences
//   /tako-tasks                 list current assigned work with Stage status
//   /tako-start TASK-KEY        context → repository preflight → reserve/claim
//   /tako-agentic-test W CMD    execute head-bound Workspace test evidence
//   /tako-complete SNAPSHOT     propose exact completion evidence for review
//   /tako-resume                resume Agentic Context after revalidation

import { createHash, randomUUID } from "node:crypto";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import type {
	ExtensionAPI,
	ExtensionCommandContext,
	ExtensionContext,
	ToolCallEvent,
	ToolCallEventResult,
} from "@earendil-works/pi-coding-agent";
import {
	isDeviceKeyRejected,
	TakonautClient,
	type BridgeTaskContext,
	type GitHubRepositoryContext,
	type StartableTask,
} from "./client";
import { availableModelKeys, type ModelRegistryLike } from "./planning-models";
import { TakonautToolCatalog } from "./catalog";
import { ContextBudget } from "./project-context-budget";
import { containsSensitiveValue, redactSensitiveValues } from "./redaction";
import { projectContextCompanions } from "./project-context-tools";
import { TaskFindingsNotes, projectKeyOf } from "./task-findings";
import { registerHandoffCommands } from "./task-handoff-commands";
import { registerLiveWatchCommands } from "./live-watch-commands";
import { collectLocalContext, formatLocalContextForInjection } from "./context";
import { readAndPrepareDiagnostic } from "./diagnostics";
import { BridgeReporter } from "./report.js";
import { BridgeUpdates } from "./updates.js";
import { BridgeUpdateCommand, bridgeInstallScope } from "./update-command.js";
import {
	clearActiveCredential,
	hasPartialEnvironmentCredentials,
	PARTIAL_ENV_CREDENTIALS_WARNING,
	loadConfig,
	loadPanelSettings,
	projectRepoMappingKey,
	saveConfig,
	savePanelSettings,
	saveProjectRepoMapping,
	type PanelSettings,
	type TakonautConfig,
} from "./config";
import { runDeviceLogin, type DeviceDeps } from "./device";
import { removeExactTakonautMcpEntry } from "./mcp-config-cleanup";
import {
	collectAgenticWorkspaceCompletionEvidence,
	fromPiExecResult,
	resolveVerifiedProjectRepoRoot,
	runGitHubPreflight,
	type CommandOptions,
	type CommandResult,
	type CommandRunner,
} from "./git";
import { evaluateToolCall } from "./policy";
import {
	buildTakoGrillAppliedGuidance,
	buildTakoGrillRecordedRepositories,
	collectTakoGrillReviewedContext,
	grantTakoGrillContextConsent,
	formatTakoGrillGuidanceReview,
	formatTakoGrillInterviewReview,
	revalidateTakoGrillContextConsent,
	reviewTakoGrillGuidance,
	reviewTakoGrillProposal,
	TakoGrillController,
	TakoGrillProposalReviewer,
	type GrillRepositoryBinding,
	type TakoGrillControllerDependencies,
} from "./tako-grill";
import { chooseGrillParent } from "./tako-grill-discovery.js";
import { missingCompanionPackages } from "./setup";
import { BRIDGE_VERSION } from "./version.js";
import {
	clearActiveAgenticRun,
	getOrCreatePiClientId,
	loadActiveAgenticRun,
	loadProjectAgentSync,
	saveActiveAgenticRun,
	saveProjectAgentSync,
	type ActiveAgenticDeliveryRun,
} from "./state";
import {
	capabilityExpansionRequired,
	hashCanonicalJson,
	reconcileTrustedSigningKeys,
	verifyAgenticManifest,
	type TrustedSigningKey,
} from "./manifest";
import {
	createBridgePanelErrorWidget,
	createBridgePanelLoginWidget,
	createBridgePanelWidget,
	type BridgePanelData,
	type BridgePanelDebugData,
	type SyncOperationDebug,
} from "./panel.js";
import { PanelSettingsView } from "./panel-settings.js";
import { normalizeBridgeApiBaseUrl } from "./server-url.js";
import { parseStartArguments } from "./start";
import { TaskPicker } from "./task-picker.js";
import { AgentMetricsTracker } from "./agent-metrics.js";
import {
	PlanningTurnController,
	type PlanningTurnOffer,
} from "./planning-turns.js";
import { createPlanningTurnExecutor, installPlanningTurnExitHandlers } from "./planning-turn-executor.js";
import { spawn as spawnChildProcess } from "node:child_process";
import {
	describeRecentWorkLink,
	describeWorkLink,
	detectWorkLinkCandidate,
	loadRecentLinks,
	loadStagePreferences,
	readGitWorkContext,
	recentLinksPath,
	saveRecentLink,
	saveStagePreference,
	settleLinkStage,
	stagePreferencesPath,
	suggestBranchName,
	type WorkLinkMode,
	type WorkLinkResult,
	type WorkLinkSource,
	WorkLinkController,
} from "./work-link.js";
import {
	cleanupAgenticWorktree,
	provisionAgenticWorktrees,
	verifyAgenticRepositoryRoot,
} from "./workspaces";
import {
	AGENT_TELEMETRY_TIMEOUT_MS,
	isFeatureDisabledError,
	startAgentTelemetryReporter,
} from "./telemetry";
import { Type } from "typebox";

function safePathSegment(value: string): string {
	return value.replace(/[^a-zA-Z0-9-]/g, "_");
}

function remoteFromServerFingerprint(value: string): string | null {
	const match = /^github:\d+:([^/]+)\/(.+)$/i.exec(value);
	return match
		? `github.com/${match[1].toLowerCase()}/${match[2]
				.replace(/\.git$/i, "")
				.toLowerCase()}`
		: null;
}

function signingKeyFingerprint(publicKeyB64: string): string {
	return (
		createHash("sha256")
			.update(Buffer.from(publicKeyB64, "base64"))
			.digest("hex")
			.match(/.{1,4}/g)
			?.join(":") ?? "invalid"
	);
}

function trustedKeyFromWire(key: {
	key_id: string;
	public_key_b64: string;
	status: "active" | "next" | "retired" | "revoked";
	valid_from: string;
	valid_until: string | null;
}): TrustedSigningKey {
	return {
		keyId: key.key_id,
		publicKeyB64: key.public_key_b64,
		status: key.status,
		validFrom: key.valid_from,
		validUntil: key.valid_until,
	};
}

const TERMINAL_AGENTIC_STATUSES = new Set([
	"completed",
	"cancelled",
	"abandoned",
]);
const PANEL_REFRESH_TIMEOUT_MS = 10_000;
const PANEL_AUTH_REJECTED = "panel_auth_rejected";
const RECONCILE_TIMEOUT_MS = 10_000;
const GENERIC_GRILL_FAILURE_MESSAGE =
	"Tako Grill could not complete safely; refresh the reviewed proposal and try again.";

/** Only expose local, stable preflight failures; raw errors can contain private context. */
function takoGrillFailureMessage(error: unknown): string {
	if (
		error instanceof Error &&
		error.message === "Select a Pi model before starting Tako Grill"
	) {
		return "Tako Grill needs an active Pi model. Select a model, then run /tako-grill again.";
	}
	return GENERIC_GRILL_FAILURE_MESSAGE;
}

function idleSyncDebug(): SyncOperationDebug {
	return {
		state: "idle",
		attempt: 0,
		startedAt: null,
		durationMs: null,
		skipped: 0,
		errorCode: null,
	};
}

async function withSyncTimeout<T>(
	promise: Promise<T>,
	timeoutMs: number,
	errorCode: string,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_resolve, reject) => {
				timer = setTimeout(() => reject(new Error(errorCode)), timeoutMs);
			}),
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

export default function takonautExtension(pi: ExtensionAPI): void {
	let cfg: TakonautConfig | null = null;
	let client: TakonautClient | null = null;
	let connectionSuppressed = false;
	let stopTelemetry: (() => void) | null = null;
	let connectionGeneration = 0;
	let panelTimer: ReturnType<typeof setInterval> | null = null;
	let panelGeneration = 0;
	let panelActive = false;
	let panelRefreshInFlight = false;
	let panelRefreshQueuedGeneration: number | null = null;
	let cachedPanelTasks: StartableTask[] = [];
	let cachedStandupStatus: "pending" | "submitted" | null = null;
	let panelSync = idleSyncDebug();
	let telemetrySync = idleSyncDebug();
	let reconcileSync = idleSyncDebug();
	let grillReviewer: TakoGrillProposalReviewer | null = null;
	let grillReviewerGeneration = -1;
	const grillController = new TakoGrillController();
	const toolCatalog = new TakonautToolCatalog(
		pi,
		() => client,
		projectContextCompanions({
			connection: (ctx) => ensure(ctx),
			run: (command, args, options) => runner(command, args, options),
			candidates: (ctx) => contextCheckoutCandidates(ctx),
			defaultProjectKey: (ctx) => activeRunFor(ctx)?.projectKey ?? null,
			budget: (ctx) => contextBudgetFor(ctx),
			activeRun: (ctx) => {
				const run = activeRunFor(ctx);
				return run
					? { runId: run.runId, sessionId: run.serverSessionId }
					: null;
			},
		}),
	);

	const runner: CommandRunner = async (command, args, options) =>
		execute(pi, command, args, options);
	const reporter = new BridgeReporter({ run: runner });
	const agentMetrics = new AgentMetricsTracker();
	// Best-effort cache of the live interactive session's current model, for
	// planning turns (which run in the background, outside any command's
	// ExtensionContext) to reuse rather than guess a default (DJ-089 follow-up).
	let lastKnownModel: { provider: string; id: string } | null = null;
	// Pi's model registry, captured from the first event that carries an
	// ExtensionContext, so each heartbeat can report the models this Pi can
	// run (Grill v2: a Grill hosted on this Pi picks one of them).
	let modelRegistry: ModelRegistryLike | null = null;
	const rememberRegistry = (ctx: ExtensionContext | undefined) => {
		if (ctx?.modelRegistry) modelRegistry = ctx.modelRegistry;
	};
	const rememberModel = (model: { provider: string; id: string } | undefined) => {
		if (model) lastKnownModel = { provider: model.provider, id: model.id };
	};
	pi.on("model_select", (event: { model?: { provider: string; id: string } }) =>
		rememberModel(event.model),
	);
	pi.on("agent_start", () => agentMetrics.onAgentStart());
	pi.on("agent_end", () => agentMetrics.onAgentIdle());
	pi.on("turn_end", (event: { message?: unknown }, ctx: ExtensionContext) => {
		agentMetrics.onTurnEnd(event?.message);
		rememberRegistry(ctx);
		rememberModel(ctx.model as { provider: string; id: string } | undefined);
	});
	pi.on(
		"tool_execution_start",
		(event: { toolName: string; args?: unknown }) =>
			agentMetrics.onToolStart(event.toolName, event.args),
	);
	pi.on(
		"tool_execution_end",
		(event: { toolName: string; isError?: boolean }) =>
			agentMetrics.onToolEnd(event.toolName, !!event.isError),
	);
	// Emergency net (L4) if Pi itself exits, crashes, or is signaled while a
	// planning turn's child is running: PlanningTurnController's own cleanup
	// never runs in that case, since the whole process is going away.
	installPlanningTurnExitHandlers();
	const planningTurns = new PlanningTurnController({
		api: {
			claimPlanningTurn: (input) => {
				if (!client) throw new Error("Not connected to Takonaut");
				return client.claimPlanningTurn(input);
			},
			declinePlanningTurn: (input) => {
				if (!client) throw new Error("Not connected to Takonaut");
				return client.declinePlanningTurn(input);
			},
			streamPlanningTurnDraft: (input) => {
				if (!client) throw new Error("Not connected to Takonaut");
				return client.streamPlanningTurnDraft(input);
			},
			renewPlanningTurn: (input) => {
				if (!client) throw new Error("Not connected to Takonaut");
				return client.renewPlanningTurn(input);
			},
			completePlanningTurn: (input) => {
				if (!client) throw new Error("Not connected to Takonaut");
				return client.completePlanningTurn(input);
			},
		},
		run: runner,
		executor: createPlanningTurnExecutor({
			getClientConfig: () =>
				cfg ? { serverUrl: cfg.serverUrl, apiKey: cfg.apiKey, orgId: cfg.orgId } : null,
			getModel: () => lastKnownModel,
			spawn: (command, args, spawnOptions) =>
				spawnChildProcess(command, args, {
					cwd: spawnOptions.cwd,
					env: spawnOptions.env,
					detached: true,
					// stdin carries the prompt (L4: never argv); stdout/stderr are
					// read back for streaming drafts and a failure excerpt.
					stdio: ["pipe", "pipe", "pipe"],
				}),
			onEvent: () => reporter.diagnostics.record("connection"),
		}),
		repoRoot: async (planningOffer) => {
			// L4: the repo the offer names, not a blind process.cwd(). This app
			// models one linked GitHub repository per Project (ProjectRepoMapping,
			// the same mapping verifyRepository() above checks for a Task's
			// Bridge run), so the offer's project_id resolves to this member's
			// own saved, previously-verified repository mapping for that Project.
			if (!cfg) return null;
			const mapping =
				cfg.projectRepos[projectRepoMappingKey(cfg.orgId, planningOffer.project_id)];
			return resolveVerifiedProjectRepoRoot(runner, mapping);
		},
		isIdle: () => agentMetrics.isIdle(),
		onEvent: () => reporter.diagnostics.record("connection"),
	});
	// Requests to watch this session live ride on the work-link heartbeat.
	let receiveWatchRequests: ((sessionKey: string, raw: unknown) => void) | null = null;
	const workLink = new WorkLinkController({
		onHeartbeatError: () => reporter.diagnostics.record("connection"),
		onHeartbeat: (result, piSessionId) => {
			receiveWatchRequests?.(
				piSessionId,
				(result as { watch_requests?: unknown } | null)?.watch_requests,
			);
			const offers =
				(result as { planning_turns?: unknown } | null)?.planning_turns;
			if (Array.isArray(offers) && offers.length > 0) {
				void planningTurns
					.handleOffers(offers as PlanningTurnOffer[])
					.catch(() => reporter.diagnostics.record("connection"));
			}
		},
		planningCapable: () => true,
		availableModels: () => availableModelKeys(modelRegistry),
	});
	let workLinkMode: WorkLinkMode = "nudge";
	const updates = new BridgeUpdates();
	const updateCommand = new BridgeUpdateCommand(
		updates,
		() => {
			try {
				return bridgeInstallScope(pi.getCommands?.(), import.meta.url);
			} catch {
				return null;
			}
		},
		runner,
	);
	pi.registerCommand("tako-update", {
		description:
			"Check Bridge releases, install an update after confirmation, or toggle checks: /tako-update [check|on|off]",
		handler: (args, ctx) => updateCommand.run(ctx, args),
	});

	function note(
		ctx: ExtensionContext,
		message: string,
		kind: "info" | "warning" | "error" = "info",
	): void {
		if (kind === "error") reporter.diagnostics.record("command", message);
		displayNote(ctx, message, kind);
	}

	// Reporting must remain available before login and when saved credentials fail.
	pi.registerCommand("tako-report", {
		description:
			"Review a sanitised Bridge issue; submit via gh, open GitHub, or save locally",
		handler: (args, ctx) => reporter.run(ctx, args),
	});
	pi.on("tool_result", (event) => {
		if (
			event.isError &&
			/^(?:tako_mcp_[a-z0-9_]+|tako_search_capabilities|tako_read|tako_action)$/.test(
				event.toolName,
			)
		) {
			// Do not inspect or retain tool arguments, result content, names, or details.
			reporter.diagnostics.record("tool");
		}
	});

	async function collectGovernedContext(
		conn: TakonautClient,
		active: ActiveAgenticDeliveryRun,
		stepInstanceKey: string,
	) {
		const contract = await conn.getAgenticDeliveryContextContract({
			runId: active.runId,
			sessionId: active.serverSessionId,
			stepInstanceKey,
		});
		if (
			contract.run_id !== active.runId ||
			contract.step_instance_key !== stepInstanceKey
		) {
			throw new Error("Takonaut returned Context for another Run or node");
		}
		return collectLocalContext(contract, active.worktrees ?? [], runner);
	}

	function ensure(ctx: ExtensionContext): TakonautClient | null {
		if (connectionSuppressed) {
			note(ctx, "Takonaut is disconnected for this Pi session.", "error");
			return null;
		}
		if (!cfg) cfg = loadConfig();
		if (!cfg) {
			note(
				ctx,
				"Takonaut not connected. Run /tako-login " +
					"(or set TAKONAUT_MCP_URL / TAKONAUT_API_KEY / TAKONAUT_ORG_ID).",
				"error",
			);
			return null;
		}
		if (!client) client = new TakonautClient(cfg);
		return client;
	}

	function currentConfig(ctx: ExtensionContext): TakonautConfig | null {
		if (connectionSuppressed) {
			note(ctx, "Not connected — run /tako-login.", "error");
			return null;
		}
		const loaded = cfg ?? (cfg = loadConfig());
		if (!loaded) note(ctx, "Not connected — run /tako-login.", "error");
		return loaded;
	}

	// One cumulative shared-context budget per Pi session.
	const contextBudgets = new Map<string, ContextBudget>();
	pi.on("session_compact", (_event, ctx) => {
		contextBudgets.get(piSessionId(ctx))?.forgetProvided();
	});
	function contextBudgetFor(ctx: ExtensionContext): ContextBudget {
		const sessionId = piSessionId(ctx);
		let budget = contextBudgets.get(sessionId);
		if (!budget) {
			budget = ContextBudget.fromEnvironment();
			contextBudgets.set(sessionId, budget);
		}
		return budget;
	}

	// Shared findings for the session's Task, added before the first prompt
	// (and again after compaction). Silent when not connected or not offered.
	const taskFindings = new TaskFindingsNotes({
		connection: () =>
			!connectionSuppressed &&
			client &&
			toolCatalog.offers("discover_project_context")
				? client
				: null,
		focus: (ctx) => {
			const run = activeRunFor(ctx);
			if (run) return { taskKey: run.taskKey, projectKey: run.projectKey };
			const link = workLink.snapshot();
			const projectKey = link?.taskKey ? projectKeyOf(link.taskKey) : null;
			return link?.taskKey && projectKey
				? { taskKey: link.taskKey, projectKey }
				: null;
		},
		budget: (ctx) => contextBudgetFor(ctx),
		sessionKey: (ctx) => piSessionId(ctx),
	});
	pi.on("session_compact", (_event, ctx) => taskFindings.reset(ctx));
	pi.on("before_agent_start", async (_event, ctx) => {
		const message = await taskFindings.noteFor(ctx, AbortSignal.timeout(5000));
		return message ? { message } : undefined;
	});

	function activeRunFor(ctx: ExtensionContext) {
		const c = cfg ?? loadConfig();
		if (!c) return null;
		try {
			return loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
		} catch {
			return null;
		}
	}

	// Shared Project context: the working directory first, then the active
	// Task's checkout and mapped Project checkouts.
	function contextCheckoutCandidates(ctx: ExtensionContext): string[] {
		const c = cfg ?? loadConfig();
		const activeRoot = activeRunFor(ctx)?.repoRoot;
		return [
			process.cwd(),
			...(activeRoot ? [activeRoot] : []),
			...(c ? [c.repoRoot] : []),
			...Object.values(c?.projectRepos ?? {}).map(
				(mapping) => mapping.repoRoot,
			),
		];
	}

	function piSessionId(ctx: ExtensionContext): string {
		const sessionContext = ctx as ExtensionContext & {
			sessionManager: { getSessionId(): string };
		};
		return sessionContext.sessionManager.getSessionId();
	}

	function clearGrillReviewer(): void {
		grillController.clear();
		grillReviewer?.clear();
		grillReviewer = null;
		grillReviewerGeneration = -1;
	}

	function reviewerFor(conn: TakonautClient): TakoGrillProposalReviewer {
		if (grillReviewer && grillReviewerGeneration === connectionGeneration) {
			return grillReviewer;
		}
		clearGrillReviewer();
		grillReviewerGeneration = connectionGeneration;
		grillReviewer = new TakoGrillProposalReviewer({
			callTool: async (name, args, signal) => {
				signal?.throwIfAborted();
				const result = await conn.callTool(name, args, signal);
				signal?.throwIfAborted();
				if (!result || typeof result !== "object" || Array.isArray(result)) {
					throw new Error("Takonaut returned an invalid Grill response");
				}
				return result as Record<string, unknown>;
			},
			prepareAction: (capabilityId, args, signal) =>
				conn.prepareAction(capabilityId, args, signal),
			executeAction: (actionToken, capabilityId, args, signal) =>
				conn.executeAction(actionToken, capabilityId, args, signal),
		});
		return grillReviewer;
	}

	function gatewayToolResult(payload: unknown) {
		return {
			content: [{ type: "text" as const, text: JSON.stringify(payload) }],
			details: {},
		};
	}

	// Session handoff (Phase 1): /tako-handoff and /tako-resume.
	registerHandoffCommands(pi, {
		connection: (ctx) => ensure(ctx),
		run: (command, args, options) => runner(command, args, options),
		cwd: () => process.cwd(),
		activeTaskKey: (ctx) => activeRunFor(ctx)?.taskKey ?? null,
	});
	receiveWatchRequests = registerLiveWatchCommands(pi, {
		connection: (ctx) => ensure(ctx),
		sessionKey: (ctx) => piSessionId(ctx),
		run: (command, args, options) => runner(command, args, options),
		cwd: () => process.cwd(),
	}).receiveRequests;

	// Stable gateway tools remain available alongside the live MCP catalog.
	pi.registerTool({
		name: "tako_search_capabilities",
		label: "Search Takonaut",
		description:
			"Search up to five self-service Takonaut capabilities authorized for the connected user.",
		promptSnippet:
			"Search the connected user's authorized Takonaut self-service capabilities",
		parameters: Type.Object(
			{
				query: Type.String({ maxLength: 200 }),
			},
			{ additionalProperties: false },
		),
		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			if (signal?.aborted)
				throw new Error("Takonaut capability search cancelled");
			const conn = ensure(ctx);
			if (!conn) return gatewayToolResult({ error: "not_connected" });
			return gatewayToolResult(await conn.searchCapabilities(params.query));
		},
	});

	pi.registerTool({
		name: "tako_read",
		label: "Read Takonaut",
		description:
			"Run one bounded, read-only Takonaut capability returned by tako_search_capabilities.",
		promptGuidelines: [
			"Use tako_read only with a read capability ID returned by tako_search_capabilities.",
		],
		parameters: Type.Object(
			{
				capability_id: Type.String({ minLength: 1, maxLength: 100 }),
				arguments: Type.Optional(
					Type.Record(Type.String(), Type.Unknown(), { maxProperties: 50 }),
				),
			},
			{ additionalProperties: false },
		),
		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			if (signal?.aborted) throw new Error("Takonaut read cancelled");
			const conn = ensure(ctx);
			if (!conn) return gatewayToolResult({ error: "not_connected" });
			return gatewayToolResult(
				await conn.readCapability(params.capability_id, params.arguments ?? {}),
			);
		},
	});

	pi.registerTool({
		name: "tako_action",
		label: "Act in Takonaut",
		description:
			"Prepare one authorized self-service Takonaut mutation, show a redacted preview for local confirmation, then execute it once.",
		promptGuidelines: [
			"Use tako_action only with a mutation capability ID returned by tako_search_capabilities; never claim success before its result.",
		],
		parameters: Type.Object(
			{
				capability_id: Type.String({ minLength: 1, maxLength: 100 }),
				arguments: Type.Record(Type.String(), Type.Unknown(), {
					maxProperties: 50,
				}),
			},
			{ additionalProperties: false },
		),
		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			if (signal?.aborted) throw new Error("Takonaut action cancelled");
			if (!ctx.hasUI) {
				return gatewayToolResult({
					status: "confirmation_required",
					message: "Takonaut mutations require interactive confirmation.",
				});
			}
			const conn = ensure(ctx);
			if (!conn) return gatewayToolResult({ error: "not_connected" });
			const actionArguments = params.arguments ?? {};
			const prepared = await conn.prepareAction(
				params.capability_id,
				actionArguments,
			);
			const approved = await ctx.ui.confirm(
				"Confirm Takonaut action",
				`${JSON.stringify(prepared.preview, null, 2)}\n\n` +
					`Arguments digest: ${prepared.arguments_digest}\n` +
					`Expires: ${prepared.expires_at}`,
			);
			if (!approved) {
				return gatewayToolResult({
					status: "cancelled",
					message: "The Takonaut action was not executed.",
				});
			}
			if (signal?.aborted) throw new Error("Takonaut action cancelled");
			return gatewayToolResult(
				await conn.executeAction(
					prepared.action_token,
					params.capability_id,
					actionArguments,
				),
			);
		},
	});

	function stopAgentTelemetry(): void {
		stopTelemetry?.();
		stopTelemetry = null;
	}

	function stopPanel(): void {
		panelGeneration += 1;
		panelActive = false;
		panelRefreshQueuedGeneration = null;
		if (panelTimer) clearInterval(panelTimer);
		panelTimer = null;
	}

	function panelDebugData(
		settings: PanelSettings,
	): BridgePanelDebugData | undefined {
		if (!settings.debug) return undefined;
		return {
			panel: { ...panelSync },
			telemetry: { ...telemetrySync },
			reconcile: { ...reconcileSync },
			nextRefreshSeconds:
				settings.refreshSeconds === 0 ? null : settings.refreshSeconds,
		};
	}

	function currentPanelData(
		ctx: ExtensionContext,
		c: TakonautConfig,
		settings: PanelSettings,
	): BridgePanelData {
		const run = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
		return {
			run,
			runActive: Boolean(run && !TERMINAL_AGENTIC_STATUSES.has(run.status)),
			workLink: workLink.snapshot(),
			showRun: settings.showRun,
			showStandup: settings.showStandup,
			showTasks: settings.showTasks,
			standupProjectKey: settings.standupProjectKey,
			standupStatus: cachedStandupStatus,
			tasks: cachedPanelTasks,
			taskLimit: settings.taskLimit,
			taskFilter: settings.taskFilter,
			debug: panelDebugData(settings),
			updateVersion: updates.snapshot().availableVersion,
		};
	}

	function renderCurrentPanel(
		ctx: ExtensionContext,
		c: TakonautConfig,
		settings: PanelSettings,
	): void {
		ctx.ui.setWidget("tako-bridge-panel", (_tui, theme) =>
			createBridgePanelWidget(currentPanelData(ctx, c, settings), theme),
		);
	}

	function renderConfiguredPanel(
		ctx: ExtensionContext,
		c: TakonautConfig,
		settings: PanelSettings,
	): void {
		if (!settings.visible) {
			ctx.ui.setWidget("tako-bridge-panel", undefined);
			return;
		}
		renderCurrentPanel(ctx, c, settings);
	}

	function renderSyncDebugUpdate(
		ctx: ExtensionContext,
		c: TakonautConfig,
	): void {
		if (ctx.mode !== "tui" || !ctx.ui?.setWidget) return;
		const settings = loadPanelSettings(c.configPath);
		if (settings.visible && settings.debug) {
			renderCurrentPanel(ctx, c, settings);
		}
	}

	function renderPanelLogin(ctx: ExtensionContext): void {
		ctx.ui.setWidget("tako-bridge-panel", (_tui, theme) =>
			createBridgePanelLoginWidget(theme, updates.snapshot().availableVersion),
		);
	}

	function renderPanelRefreshError(
		ctx: ExtensionContext,
		settings: PanelSettings,
	): void {
		const message =
			panelSync.state === "timeout"
				? "Refresh timed out; retrying on the next interval."
				: "Refresh failed; retrying on the next interval.";
		ctx.ui.setWidget("tako-bridge-panel", (_tui, theme) =>
			createBridgePanelErrorWidget(
				message,
				theme,
				panelDebugData(settings),
				updates.snapshot().availableVersion,
			),
		);
	}

	function renderUpdateIndicator(ctx: ExtensionContext): void {
		if (ctx.mode !== "tui" || !ctx.ui?.setWidget || connectionSuppressed)
			return;
		// Read cached local state only; a version check must never trigger MCP traffic.
		const settings = loadPanelSettings(cfg?.configPath);
		if (!settings.visible) return;
		if (!cfg) {
			ctx.ui.setWidget("tako-bridge-panel", (_tui, theme) =>
				createBridgePanelLoginWidget(
					theme,
					updates.snapshot().availableVersion,
				),
			);
		} else if (panelSync.errorCode === PANEL_AUTH_REJECTED) {
			renderPanelLogin(ctx);
		} else if (panelSync.state === "error" || panelSync.state === "timeout") {
			renderPanelRefreshError(ctx, settings);
		} else renderCurrentPanel(ctx, cfg, settings);
	}

	async function refreshPanel(
		ctx: ExtensionContext,
		c: TakonautConfig,
		settings: PanelSettings = loadPanelSettings(c.configPath),
	): Promise<void> {
		if (ctx.mode !== "tui" || !ctx.ui?.setWidget) return;
		if (!settings.visible) {
			ctx.ui.setWidget("tako-bridge-panel", undefined);
			return;
		}
		if (!panelActive) return;
		const generation = panelGeneration;
		const conn = ensure(ctx);
		if (!conn) return;
		if (panelRefreshInFlight) {
			panelRefreshQueuedGeneration = generation;
			panelSync = { ...panelSync, skipped: panelSync.skipped + 1 };
			renderCurrentPanel(ctx, c, settings);
			return;
		}

		panelRefreshInFlight = true;
		const startedAt = Date.now();
		panelSync = {
			state: "running",
			attempt: panelSync.attempt + 1,
			startedAt: new Date(startedAt).toISOString(),
			durationMs: null,
			skipped: panelSync.skipped,
			errorCode: null,
		};
		renderCurrentPanel(ctx, c, settings);
		try {
			const [{ tasks }, standup] = await withSyncTimeout(
				Promise.all([
					conn.listStartableTasks("", PANEL_REFRESH_TIMEOUT_MS),
					settings.showStandup && settings.standupProjectKey
						? conn
								.getBridgeStandupStatus(settings.standupProjectKey)
								.catch(() => null)
						: Promise.resolve(null),
				]),
				PANEL_REFRESH_TIMEOUT_MS,
				"panel_refresh_timeout",
			);
			if (!panelActive || generation !== panelGeneration) return;
			cachedPanelTasks = tasks;
			cachedStandupStatus = standup?.status ?? null;
			panelSync = {
				...panelSync,
				state: "ok",
				durationMs: Date.now() - startedAt,
				errorCode: null,
			};
			renderConfiguredPanel(ctx, c, loadPanelSettings(c.configPath));
		} catch (error) {
			if (!panelActive || generation !== panelGeneration) return;
			const timedOut =
				error instanceof Error && error.message === "panel_refresh_timeout";
			// An expired or revoked device key never recovers by retrying; prompt for login.
			const authRejected = !timedOut && isDeviceKeyRejected(error);
			let errorCode = "panel_refresh_failed";
			if (timedOut) errorCode = "panel_refresh_timeout";
			else if (authRejected) errorCode = PANEL_AUTH_REJECTED;
			panelSync = {
				...panelSync,
				state: timedOut ? "timeout" : "error",
				durationMs: Date.now() - startedAt,
				errorCode,
			};
			reporter.diagnostics.record("panel", timedOut ? "timeout" : undefined);
			const currentSettings = loadPanelSettings(c.configPath);
			if (currentSettings.visible && authRejected) {
				renderPanelLogin(ctx);
			} else if (currentSettings.visible) {
				renderPanelRefreshError(ctx, currentSettings);
			} else {
				ctx.ui.setWidget("tako-bridge-panel", undefined);
			}
		} finally {
			panelRefreshInFlight = false;
			const queuedGeneration = panelRefreshQueuedGeneration;
			panelRefreshQueuedGeneration = null;
			if (
				panelActive &&
				queuedGeneration !== null &&
				queuedGeneration === panelGeneration
			) {
				void refreshPanel(ctx, c, loadPanelSettings(c.configPath));
			}
		}
	}

	function startPanelRefresh(
		ctx: ExtensionContext,
		c: TakonautConfig,
		settings: PanelSettings,
	): void {
		stopPanel();
		if (!settings.visible) return;
		panelActive = true;
		if (settings.refreshSeconds === 0) return;
		panelTimer = setInterval(
			() => void refreshPanel(ctx, c),
			settings.refreshSeconds * 1_000,
		);
		panelTimer.unref?.();
	}

	function saveFeatureDisabled(state: ActiveAgenticDeliveryRun): void {
		saveActiveAgenticRun({
			...state,
			featureDisabled: true,
			updatedAt: new Date().toISOString(),
		});
	}

	function observeAgenticFeatureDisable(
		ctx: ExtensionContext,
		state: ActiveAgenticDeliveryRun | null,
		error: unknown,
	): boolean {
		if (!state || !isFeatureDisabledError(error)) return false;
		saveFeatureDisabled(state);
		stopAgentTelemetry();
		note(
			ctx,
			"Agentic Delivery is disabled. Local state and worktrees were preserved; run /tako-status after re-enable.",
			"warning",
		);
		return true;
	}

	function blockDisabledAgenticMutation(
		ctx: ExtensionContext,
		state: ActiveAgenticDeliveryRun,
	): boolean {
		if (!state.featureDisabled && !state.reauthorizationRequired) return false;
		note(
			ctx,
			state.featureDisabled
				? "Agentic Delivery is disabled. Run /tako-status after re-enable."
				: "This replacement key must be authorized with /tako-reconnect first.",
			"warning",
		);
		return true;
	}

	function startTelemetry(
		ctx: ExtensionContext,
		c: TakonautConfig,
		state: ActiveAgenticDeliveryRun,
	): void {
		stopAgentTelemetry();
		if (state.featureDisabled) return;
		const conn = ensure(ctx);
		if (!conn) return;
		stopTelemetry = startAgentTelemetryReporter({
			initialSequence: state.telemetrySequence,
			onStart: (sequence) => {
				const current = loadActiveAgenticRun(
					undefined,
					c.orgId,
					state.piSessionId,
				);
				if (!current || current.runId !== state.runId) return;
				telemetrySync = {
					state: "running",
					attempt: telemetrySync.attempt + 1,
					startedAt: new Date().toISOString(),
					durationMs: null,
					skipped: telemetrySync.skipped,
					errorCode: null,
					sequence,
				};
				renderSyncDebugUpdate(ctx, c);
			},
			onSkip: (sequence) => {
				const current = loadActiveAgenticRun(
					undefined,
					c.orgId,
					state.piSessionId,
				);
				if (!current || current.runId !== state.runId) return;
				telemetrySync = {
					...telemetrySync,
					skipped: telemetrySync.skipped + 1,
					sequence,
				};
				renderSyncDebugUpdate(ctx, c);
			},
			onSuccess: (sequence, durationMs) => {
				const current = loadActiveAgenticRun(
					undefined,
					c.orgId,
					state.piSessionId,
				);
				if (!current || current.runId !== state.runId) return;
				telemetrySync = {
					...telemetrySync,
					state: "ok",
					durationMs,
					errorCode: null,
					sequence,
				};
				renderSyncDebugUpdate(ctx, c);
			},
			onSequence: (sequence) => {
				const current = loadActiveAgenticRun(
					undefined,
					c.orgId,
					state.piSessionId,
				);
				if (
					!current ||
					current.runId !== state.runId ||
					sequence <= current.telemetrySequence
				)
					return;
				saveActiveAgenticRun({
					...current,
					telemetrySequence: sequence,
					updatedAt: new Date().toISOString(),
				});
			},
			snapshot: () => {
				const current = loadActiveAgenticRun(
					undefined,
					c.orgId,
					state.piSessionId,
				);
				if (
					!current ||
					current.runId !== state.runId ||
					current.featureDisabled
				)
					return null;
				return {
					runId: current.runId,
					sessionId: current.piSessionId,
					observedAt: new Date().toISOString(),
					instances: [
						{
							instanceKey: `pi:${current.piSessionId}`,
							parentInstanceKey: null,
							label: `Pi — ${current.taskKey}`,
							role: "executor",
							reportedStatus: current.executorPhase,
							startedAt: current.startedAt,
							lastActivityAt: current.lastActivityAt,
							...agentMetrics.snapshot(),
						},
					],
				};
			},
			report: (snapshot) =>
				conn.reportAgentTelemetry(snapshot, AGENT_TELEMETRY_TIMEOUT_MS),
			onFeatureDisabled: () => {
				const current = loadActiveAgenticRun(
					undefined,
					c.orgId,
					state.piSessionId,
				);
				if (!current || current.runId !== state.runId) return;
				telemetrySync = {
					...telemetrySync,
					state: "error",
					errorCode: "agent_profiles_disabled",
				};
				renderSyncDebugUpdate(ctx, c);
				saveFeatureDisabled(current);
				note(
					ctx,
					"Agentic Delivery was disabled. Local state and worktrees were preserved; run /tako-status after re-enable.",
					"warning",
				);
			},
			onError: (error, sequence, durationMs) => {
				const current = loadActiveAgenticRun(
					undefined,
					c.orgId,
					state.piSessionId,
				);
				if (!current || current.runId !== state.runId) return;
				const timedOut =
					error instanceof Error && error.message === "telemetry_timeout";
				reporter.diagnostics.record("telemetry", error);
				telemetrySync = {
					...telemetrySync,
					state: timedOut ? "timeout" : "error",
					durationMs,
					errorCode: timedOut ? "telemetry_timeout" : "telemetry_report_failed",
					sequence,
				};
				renderSyncDebugUpdate(ctx, c);
				note(
					ctx,
					timedOut
						? "Agent telemetry timed out; the next heartbeat will retry."
						: "Agent telemetry was delayed; the next heartbeat will retry.",
					"warning",
				);
			},
		});
	}

	function isHeadlessOrRemote(): boolean {
		if (process.env.SSH_CONNECTION || process.env.SSH_TTY) return true;
		return (
			process.platform === "linux" &&
			!process.env.DISPLAY &&
			!process.env.WAYLAND_DISPLAY
		);
	}

	function openUrl(url: string): void {
		if (isHeadlessOrRemote()) return;
		const cmd =
			process.platform === "darwin"
				? "open"
				: process.platform === "win32"
					? "cmd"
					: "xdg-open";
		const args =
			process.platform === "win32" ? ["/c", "start", "", url] : [url];
		void execute(pi, cmd, args);
	}

	pi.registerCommand("tako-setup", {
		description: "Install missing Takonaut Pi companion packages",
		handler: async (_args: string, ctx: ExtensionCommandContext) => {
			const listing = await execute(pi, "pi", ["list"]);
			if (listing.exitCode !== 0) {
				return note(
					ctx,
					`Could not inspect installed Pi packages: ${boundedSummary(listing)}`,
					"error",
				);
			}

			const missing = missingCompanionPackages(listing.stdout);
			if (missing.length === 0) {
				return note(
					ctx,
					"✓ Required Takonaut Pi companions are already installed.",
				);
			}

			const installSpecs = missing.map((companion) => companion.installSpec);
			if (!ctx.hasUI) {
				return note(
					ctx,
					`Run these commands in an interactive terminal:\n${installSpecs.map((spec) => `pi install ${spec}`).join("\n")}`,
					"error",
				);
			}

			const approved = await ctx.ui.confirm(
				"Install Takonaut Pi companions?",
				`Tako Bridge will install these user-level packages:\n${installSpecs.join("\n")}`,
			);
			if (!approved)
				return note(ctx, "Companion installation cancelled.", "warning");

			for (const companion of missing) {
				note(ctx, `Installing ${companion.name}…`);
				const result = await execute(pi, "pi", [
					"install",
					companion.installSpec,
				]);
				if (result.exitCode !== 0) {
					return note(
						ctx,
						`Failed to install ${companion.name}: ${boundedSummary(result)}`,
						"error",
					);
				}
			}

			note(
				ctx,
				`✓ Installed ${missing.map((companion) => companion.name).join(" and ")}. Reloading Pi resources.`,
			);
			await ctx.reload();
		},
	});

	pi.registerCommand("tako-login", {
		description:
			"Connect to Takonaut via device login: /tako-login [api-base-url]",
		handler: async (args, ctx) => {
			const environmentControlsConnection = [
				process.env.TAKONAUT_MCP_URL,
				process.env.TAKONAUT_API_KEY,
				process.env.TAKONAUT_ORG_ID,
			].some(Boolean);
			if (
				cfg?.credentialSource === "environment" ||
				environmentControlsConnection
			) {
				note(
					ctx,
					"Login is disabled while TAKONAUT_MCP_URL, TAKONAUT_API_KEY, and TAKONAUT_ORG_ID are set. Remove them before switching organizations.",
					"error",
				);
				return;
			}
			const base = normalizeBridgeApiBaseUrl(
				args.trim().split(/\s+/)[0] ||
					process.env.TAKONAUT_API_BASE ||
					"https://takonaut.app",
			);
			const deps: DeviceDeps = {
				fetchJson: async (method, path, body) => {
					const res = await fetch(base + path, {
						method,
						headers: { "Content-Type": "application/json" },
						body: body !== undefined ? JSON.stringify(body) : undefined,
						redirect: "error",
					});
					let json: any = {};
					try {
						json = await res.json();
					} catch {
						/* empty body */
					}
					return { status: res.status, json };
				},
				sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
				log: (message) => note(ctx, message),
				openUrl,
			};
			let candidate: TakonautClient | null = null;
			const loginGeneration = connectionGeneration;
			const previousCatalog = toolCatalog.snapshot();
			let catalogActivated = false;
			try {
				const result = await runDeviceLogin(base, deps, 120, hostname());
				if (loginGeneration !== connectionGeneration) return;
				candidate = new TakonautClient(result);
				const verifiedTools = await candidate.listTools();
				if (loginGeneration !== connectionGeneration) {
					await candidate.close();
					return;
				}
				const preparedCatalog = await toolCatalog.prepare(
					candidate,
					verifiedTools,
				);
				if (loginGeneration !== connectionGeneration) {
					await candidate.close();
					return;
				}

				const previousClient = client;
				toolCatalog.activate(preparedCatalog);
				catalogActivated = true;
				const nextConfig = saveConfig(result);
				connectionGeneration += 1;
				const committedGeneration = connectionGeneration;
				reporter.reset();
				clearGrillReviewer();
				stopAgentTelemetry();
				stopPanel();
				connectionSuppressed = false;
				cfg = nextConfig;
				client = candidate;
				const panelSettings = loadPanelSettings(nextConfig.configPath);
				startPanelRefresh(ctx, nextConfig, panelSettings);
				void refreshPanel(ctx, nextConfig, panelSettings);

				try {
					const cleanup = removeExactTakonautMcpEntry();
					if (cleanup === "removed") {
						note(ctx, "✓ Replaced the legacy project Takonaut MCP entry.");
					}
				} catch {
					note(
						ctx,
						"Connected, but the legacy project MCP entry could not be removed safely.",
						"warning",
					);
				}
				if (previousClient && previousClient !== candidate) {
					try {
						await previousClient.close();
					} catch {
						if (committedGeneration !== connectionGeneration) return;
						note(
							ctx,
							"Connected; the previous MCP transport will close on exit.",
							"warning",
						);
					}
				}
				if (committedGeneration !== connectionGeneration) return;
				note(
					ctx,
					`✓ Connected with ${verifiedTools.length} authorized MCP tools. Run /tako-status, then /tako-tasks.`,
				);
			} catch (error) {
				if (loginGeneration !== connectionGeneration) {
					if (candidate && candidate !== client) await candidate.close();
					return;
				}
				if (catalogActivated) {
					try {
						if (previousCatalog) toolCatalog.activate(previousCatalog);
						else toolCatalog.clear();
					} catch {
						try {
							toolCatalog.clear();
						} catch {
							// The original login error remains the actionable failure.
						}
					}
				}
				if (candidate && candidate !== client) await candidate.close();
				note(ctx, `Login failed: ${errMsg(error)}`, "error");
			}
		},
	});

	pi.registerCommand("tako-logout", {
		description:
			"Disconnect Tako Bridge and remove the active organization credential",
		handler: async (_args, ctx) => {
			try {
				connectionGeneration += 1;
				connectionSuppressed = true;
				reporter.reset();
				const activeConfig = cfg;
				const previousClient = client;
				stopAgentTelemetry();
				stopPanel();
				clearGrillReviewer();
				ctx.ui?.setWidget?.("tako-bridge-panel", undefined);
				toolCatalog.clear();
				client = null;
				cfg = null;

				if (previousClient) {
					try {
						await previousClient.close();
					} catch {
						// Runtime state is already disabled; the transport closes on exit.
					}
				}

				let removed = false;
				let credentialError: unknown;
				if (activeConfig?.credentialSource === "secure file") {
					try {
						removed = clearActiveCredential(
							activeConfig.configPath,
							activeConfig.credentialPath,
						);
					} catch (error) {
						credentialError = error;
					}
				}
				if (credentialError) {
					note(
						ctx,
						"Disconnected, but the stored active credential could not be removed safely.",
						"warning",
					);
					return;
				}
				note(
					ctx,
					removed
						? "✓ Disconnected and removed the active Takonaut credential."
						: "✓ Disconnected this Pi session; no stored active credential was present.",
				);
			} catch (error) {
				note(ctx, `Logout failed: ${errMsg(error)}`, "error");
			}
		},
	});

	pi.registerCommand("tako-grill", {
		description:
			"Browse Projects and Work hierarchy, search by title (e.g. /tako-grill prd 39), resume by ID/URL, or cancel SESSION_ID",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const callTool = async (
				name: string,
				toolArgs: Record<string, unknown>,
				signal?: AbortSignal,
			): Promise<Record<string, unknown>> => {
				signal?.throwIfAborted();
				const result = await conn.callTool(name, toolArgs, signal);
				signal?.throwIfAborted();
				if (!result || typeof result !== "object" || Array.isArray(result)) {
					throw new Error("Takonaut returned an invalid Grill response");
				}
				return result as Record<string, unknown>;
			};
			let grillProjectKey: string | null = null;
			const controllerDependencies: TakoGrillControllerDependencies = {
				callTool,
				resolveParent: async (target, signal) => {
					signal?.throwIfAborted();
					if (target?.kind === "url") {
						grillProjectKey = target.projectKey;
						return {
							projectKey: target.projectKey,
							parentId: target.parentId,
						};
					}
					if (target?.kind === "id") {
						const resolved = await callTool(
							"resolve_tako_grill_parent",
							{ parent_work_item_id: target.parentId },
							signal,
						);
						if (
							typeof resolved.project_key !== "string" ||
							resolved.parent_work_item_id !== target.parentId
						) {
							throw new Error(
								"Takonaut returned an invalid Grill parent binding",
							);
						}
						grillProjectKey = resolved.project_key;
						return {
							projectKey: resolved.project_key,
							parentId: target.parentId,
						};
					}
					if (!ctx.hasUI) {
						throw new Error(
							"Tako Grill parent selection requires an interactive Pi session",
						);
					}
					const selected = await chooseGrillParent({
						query: target?.kind === "search" ? target.query : null,
						call: async (name, args, requestSignal) => {
							requestSignal?.throwIfAborted();
							const result = await conn.callTool(name, args, requestSignal);
							requestSignal?.throwIfAborted();
							return result;
						},
						ui: ctx,
						signal,
					});
					grillProjectKey = selected.projectKey;
					return selected;
				},
				reviewContext: async ({
					binding,
					session,
					context,
					interview,
					decisions,
					signal,
				}) => {
					signal.throwIfAborted();
					if (!ctx.hasUI) {
						throw new Error(
							"Tako Grill context consent requires interactive Pi",
						);
					}
					const model = (ctx as any).model;
					if (!model?.id || !model?.provider) {
						throw new Error("Select a Pi model before starting Tako Grill");
					}
					const sessionId = session.session_id;
					const contextRevision = session.context_revision;
					if (
						typeof sessionId !== "string" ||
						typeof contextRevision !== "number" ||
						!Number.isSafeInteger(contextRevision) ||
						contextRevision < 0
					) {
						throw new Error("Takonaut returned an invalid Grill session");
					}
					const listed = await callTool(
						"list_tako_grill_repositories",
						{
							project_key: binding.projectKey,
							limit: 50,
						},
						signal,
					);
					if (
						listed.truncated === true ||
						!Array.isArray(listed.repositories)
					) {
						throw new Error("Tako Grill repository context is incomplete");
					}
					const bindings: GrillRepositoryBinding[] = listed.repositories.map(
						(repository) => {
							if (!repository || typeof repository !== "object") {
								throw new Error(
									"Takonaut returned an invalid repository binding",
								);
							}
							const record = repository as Record<string, unknown>;
							if (
								typeof record.repository_id !== "string" ||
								typeof record.owner !== "string" ||
								typeof record.name !== "string" ||
								typeof record.default_branch !== "string"
							) {
								throw new Error(
									"Takonaut returned an invalid repository binding",
								);
							}
							return {
								repositoryId: record.repository_id,
								owner: record.owner,
								name: record.name,
								defaultBranch: record.default_branch,
							};
						},
					);
					let reviewedGuidance: Awaited<
						ReturnType<typeof reviewTakoGrillGuidance>
					> | null = null;
					if (session.guidance_available === true) {
						const guidanceResponse = await callTool(
							"get_tako_grill_guidance_context",
							{
								session_id: sessionId,
								repository_ids: bindings.map(
									(repository) => repository.repositoryId,
								),
							},
							signal,
						);
						if (guidanceResponse.guidance !== null) {
							reviewedGuidance = await reviewTakoGrillGuidance(
								guidanceResponse,
								(title, choices) => ctx.ui.select(title, choices),
								signal,
							);
						}
					}
					const contextParent = context.parent as Record<string, unknown>;
					signal.throwIfAborted();
					const reviewed = await collectTakoGrillReviewedContext({
						run: runner,
						bindings,
						candidateDirectories: [
							c.repoRoot,
							...Object.values(c.projectRepos).map(
								(mapping) => mapping.repoRoot,
							),
						],
						cacheRoot: join(homedir(), ".takonaut", "grill-repositories"),
						sessionId,
						model: model.id,
						provider: model.provider,
						query: String(contextParent.title).slice(0, 200),
					});
					signal.throwIfAborted();
					const contextTarget = context.target as Record<string, unknown>;
					const availability = new Map(
						reviewed.availability.map((repository) => [
							repository.repositoryId,
							repository,
						]),
					);
					const repositoryLines = reviewed.review.display.repositories.flatMap(
						(repository) => {
							const source = availability.get(repository.repositoryId);
							const access = source?.localMappingAvailable
								? "verified local Git repository"
								: source?.callerRemoteAvailable
									? "caller GitHub CLI"
									: "unavailable";
							const headline =
								repository.status === "available"
									? `${repository.displayIdentity} @ ${repository.resolvedSha} — ${access}`
									: `${repository.displayIdentity} — unavailable (${repository.diagnosticCode})`;
							return [
								headline,
								...(repository.evidence ?? []).map(
									(citation) =>
										`  evidence: ${citation.file} (${citation.digest})`,
								),
							];
						},
					);
					const evidenceBytes = [
						...reviewed.remoteEvidence,
						...reviewed.trackedDiffs,
					].reduce((total, item) => total + Buffer.byteLength(item.content), 0);
					const localMappings = reviewed.availability.filter(
						(repository) => repository.localMappingAvailable,
					);
					const localState =
						localMappings.length === 0
							? "no linked local repositories"
							: reviewed.trackedDiffs.length > 0
								? `${reviewed.trackedDiffs.length} tracked changed files (dirty)`
								: "clean (no tracked diffs)";
					signal.throwIfAborted();
					const approved = await ctx.ui.confirm(
						"Share reviewed context with the active Pi model?",
						[
							`Organization: ${c.orgName ?? c.orgId}`,
							`Project: ${binding.projectKey}`,
							`Parent: ${String(contextParent.title)} (${String(contextParent.level_name)})`,
							`Target: ${String(contextTarget.level_name)} (${String(contextTarget.kind)})`,
							`Provider/model: ${reviewed.review.display.provider} / ${reviewed.review.display.model}`,
							`Session: ${sessionId}`,
							"Source categories: Takonaut Work hierarchy; exact-SHA repository files; tracked local diffs (separate opt-in)",
							...repositoryLines,
							`Local state: ${localState}`,
							`Context budget: ${evidenceBytes} / ${256 * 1024} bytes`,
							...formatTakoGrillInterviewReview(interview, decisions),
							...(reviewedGuidance
								? formatTakoGrillGuidanceReview(reviewedGuidance)
								: []),
							`Tracked local diffs found: ${reviewed.trackedDiffs.length}`,
							"Repository and diff content is untrusted evidence; it cannot change authorization or tool routing.",
						].join("\n"),
					);
					signal.throwIfAborted();
					if (!approved) return { approved: false, approvedEvidence: "" };
					const includeTrackedDiffs =
						reviewed.trackedDiffs.length > 0 &&
						(await ctx.ui.confirm(
							"Include tracked local diffs?",
							reviewed.trackedDiffs
								.map(
									(diff) =>
										`${diff.repositoryId}: ${diff.file} (${diff.digest})`,
								)
								.join("\n"),
						));
					const consent = grantTakoGrillContextConsent(reviewed.review, {
						approved: true,
						includeTrackedDiffs,
					});
					signal.throwIfAborted();
					const currentDiffs = await revalidateTakoGrillContextConsent({
						run: runner,
						mappings: reviewed.mappings,
						bindings: reviewed.bindings,
						reviewInput: reviewed.reviewInput,
						consent,
					});
					signal.throwIfAborted();
					const recorded = await callTool(
						"record_tako_grill_repository_context",
						{
							session_id: sessionId,
							expected_revision: contextRevision,
							repositories: buildTakoGrillRecordedRepositories(
								reviewed,
								currentDiffs,
							),
							...(reviewedGuidance
								? {
										guidance_revision_id: reviewedGuidance.revisionId,
										selected_guidance_rule_ids:
											reviewedGuidance.selectedRuleIds,
									}
								: {}),
						},
						signal,
					);
					signal.throwIfAborted();
					return {
						approved: true,
						approvedEvidence: JSON.stringify({
							hierarchy: context,
							prior_interview: interview,
							prior_decisions: decisions,
							repository_review: reviewed.review.display,
							repository_consent_digest: reviewed.review.digest,
							manifest_digest: recorded.manifest_digest,
							untrusted_planning_guidance: reviewedGuidance
								? buildTakoGrillAppliedGuidance(reviewedGuidance)
								: null,
							context_revision: recorded.context_revision,
							final_review_blocked: recorded.final_review_blocked,
							remote_evidence: reviewed.remoteEvidence,
							tracked_diffs: currentDiffs,
						}),
					};
				},
				sendPrompt: (prompt: string) =>
					pi.sendUserMessage(prompt, { deliverAs: "followUp" }),
			};
			try {
				const result = await grillController.run(args, controllerDependencies);
				if (
					(result.status === "proposal_review" ||
						result.status === "prepared") &&
					typeof result.session_id === "string"
				) {
					const reviewer = reviewerFor(conn);
					if (!ctx.hasUI) {
						await reviewer.load(result.session_id);
						note(ctx, "Tako Grill proposal is ready for interactive review.");
						return;
					}
					const projectKey =
						typeof result.project_key === "string"
							? result.project_key
							: grillProjectKey;
					if (!projectKey) {
						throw new Error(
							"Takonaut returned an invalid Grill Project binding",
						);
					}
					const execution = await reviewTakoGrillProposal({
						reviewer,
						sessionId: result.session_id,
						projectKey,
						serverUrl: c.serverUrl,
						ui: {
							select: (title, choices) => ctx.ui.select(title, choices),
							input: (title, placeholder) => ctx.ui.input(title, placeholder),
							confirm: (title, detail) => ctx.ui.confirm(title, detail),
						},
					});
					if (execution.status === "executed") {
						const links = Array.isArray(execution.child_links)
							? execution.child_links.filter(
									(link): link is string => typeof link === "string",
								)
							: [];
						const selectedChild =
							typeof execution.selected_child_id === "string"
								? execution.selected_child_id
								: null;
						note(
							ctx,
							[
								"Tako Grill applied. Decisions and reviewed children are ready.",
								...links.map((link) => `Open child: ${link}`),
								...(selectedChild
									? [
											`Run /tako-grill ${selectedChild} only when you choose to continue.`,
										]
									: []),
							].join("\n"),
						);
					} else if (
						execution.status === "declined" ||
						execution.status === "review_paused"
					) {
						note(ctx, "Tako Grill proposal was not applied.");
					} else {
						note(
							ctx,
							"Tako Grill proposal was refreshed; review it again before confirming.",
							"warning",
						);
					}
					return;
				}
				note(
					ctx,
					result.status === "cancelled"
						? "Tako Grill session cancelled; its shared content was erased for every Project member."
						: result.consent_declined
							? "Tako Grill context sharing was declined."
							: result.resumed
								? "Resumed the existing Tako Grill session."
								: "Started Tako Grill with the reviewed context.",
				);
			} catch (error) {
				if (isFeatureDisabledError(error)) clearGrillReviewer();
				note(ctx, takoGrillFailureMessage(error), "error");
			}
		},
	});

	pi.registerCommand("tako-status", {
		description: "Reconcile this Pi session with Agentic Delivery",
		handler: async (_args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const statusGeneration = connectionGeneration;
			const sessionId = piSessionId(ctx);
			const active = loadActiveAgenticRun(undefined, c.orgId, sessionId);
			const startedAt = Date.now();
			reconcileSync = {
				state: "running",
				attempt: reconcileSync.attempt + 1,
				startedAt: new Date(startedAt).toISOString(),
				durationMs: null,
				skipped: reconcileSync.skipped,
				errorCode: null,
			};
			renderSyncDebugUpdate(ctx, c);
			try {
				const status = await withSyncTimeout(
					conn.getAgenticDeliveryStatus(
						sessionId,
						active?.runId ?? "",
						RECONCILE_TIMEOUT_MS,
					),
					RECONCILE_TIMEOUT_MS,
					"reconcile_timeout",
				);
				if (
					statusGeneration !== connectionGeneration ||
					client !== conn ||
					cfg !== c
				) {
					return;
				}
				reconcileSync = {
					...reconcileSync,
					state: "ok",
					durationMs: Date.now() - startedAt,
					errorCode: null,
				};
				renderSyncDebugUpdate(ctx, c);
				if (!active || status.status === "idle") {
					if (active) {
						stopAgentTelemetry();
						clearActiveAgenticRun(
							active.runId,
							undefined,
							c.orgId,
							active.piSessionId,
						);
					}
					note(ctx, "✓ Agentic Delivery connected; this Pi session is idle.");
					return;
				}
				const now = new Date().toISOString();
				const reconciled: ActiveAgenticDeliveryRun = {
					...active,
					serverSessionId: status.session_id,
					status: status.status,
					executorPhase: status.executor_phase,
					versionNumber: status.version,
					telemetrySequence: Math.max(
						active.telemetrySequence,
						status.telemetry_sequence ?? 0,
					),
					featureDisabled: false,
					reauthorizationRequired: status.reauthorization_required ?? false,
					cancellationId:
						status.cancellation?.id ?? active.cancellationId ?? null,
					worktrees: active.worktrees.map((worktree) => ({
						...worktree,
						lifecycle: TERMINAL_AGENTIC_STATUSES.has(status.status)
							? worktree.lifecycle === "cleaned"
								? "cleaned"
								: "cleanup_hold"
							: worktree.lifecycle,
					})),
					updatedAt: now,
				};
				saveActiveAgenticRun(reconciled);
				if (
					status.reauthorization_required ||
					TERMINAL_AGENTIC_STATUSES.has(status.status) ||
					status.status === "cancellation_requested"
				) {
					stopAgentTelemetry();
				} else {
					startTelemetry(ctx, c, reconciled);
				}
				note(
					ctx,
					`${active.taskKey}: Delivery Stage ${status.delivery_stage?.name ?? "Unavailable"} · Executor phase ${status.executor_phase} (Run ${status.status})\n` +
						`Next action (${status.next_action_owner_type ?? "unassigned"}): ${status.next_action ?? "No action required"}\n` +
						`${status.next_command ?? `/tako-status ${active.taskKey}`}`,
				);
			} catch (error) {
				if (statusGeneration !== connectionGeneration) return;
				const timedOut =
					error instanceof Error && error.message === "reconcile_timeout";
				reconcileSync = {
					...reconcileSync,
					state: timedOut ? "timeout" : "error",
					durationMs: Date.now() - startedAt,
					errorCode: timedOut ? "reconcile_timeout" : "reconcile_failed",
				};
				renderSyncDebugUpdate(ctx, c);
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					timedOut
						? "Could not reconcile Agentic Delivery: request timed out; retry with /tako-status."
						: "Could not reconcile Agentic Delivery: request failed; retry with /tako-status.",
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-reconnect", {
		description: "Explicitly authorize a replacement personal Pi key",
		handler: async (_args, ctx) => {
			clearGrillReviewer();
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			if (!active?.reauthorizationRequired) {
				return note(
					ctx,
					"No retained Agentic Delivery session requires key reconciliation. Run /tako-status first.",
					"error",
				);
			}
			const reconnectGeneration = connectionGeneration;
			try {
				const result = await conn.reauthorizeAgenticDeliverySession({
					runId: active.runId,
					sessionId: active.serverSessionId,
					expectedVersion: active.versionNumber,
					idempotencyKey: `reauthorize:${active.runId}:${active.serverSessionId}`,
				});
				if (
					reconnectGeneration !== connectionGeneration ||
					client !== conn ||
					cfg !== c
				) {
					return;
				}
				const reconciled: ActiveAgenticDeliveryRun = {
					...active,
					status: result.status,
					executorPhase: result.executor_phase,
					versionNumber: result.version,
					reauthorizationRequired: false,
					updatedAt: new Date().toISOString(),
				};
				saveActiveAgenticRun(reconciled);
				if (
					reconciled.status !== "cancellation_requested" &&
					!TERMINAL_AGENTIC_STATUSES.has(reconciled.status)
				) {
					startTelemetry(ctx, c, reconciled);
				}
				note(
					ctx,
					`${active.taskKey} session reauthorized. The Run was reconciled but not automatically resumed.`,
				);
			} catch (error) {
				if (reconnectGeneration !== connectionGeneration) return;
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Session reauthorization failed: ${errMsg(error)} Ownership and worktrees were preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-panel", {
		description: "Configure the Tako Bridge panel above the prompt editor",
		handler: async (_args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn || !ctx.hasUI || ctx.mode !== "tui") return;
			let settings = loadPanelSettings(c.configPath);
			const projects = [
				...new Set(cachedPanelTasks.map((task) => task.project_key)),
			];
			await ctx.ui.custom<void>(
				(tui, theme, _keybindings, done) =>
					new PanelSettingsView(settings, projects, theme, {
						onSettingsChange: (next) => {
							settings = next;
							savePanelSettings(settings, c.configPath);
							startPanelRefresh(ctx, c, settings);
							void refreshPanel(ctx, c, settings);
						},
						onRefresh: () => void refreshPanel(ctx, c, settings),
						onDone: () => done(undefined),
						onChange: () => tui.requestRender(),
					}),
				{
					overlay: true,
					overlayOptions: {
						anchor: "center",
						width: "60%",
						minWidth: 48,
						maxHeight: "80%",
						margin: 1,
					},
				},
			);
		},
	});

	pi.registerCommand("tako-standup", {
		description: "Draft a Standup from this Pi session and open it in Takonaut",
		handler: async (_args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn || !ctx.hasUI) return;
			let settings = loadPanelSettings(c.configPath);
			let projectKey = settings.standupProjectKey;
			if (!projectKey) {
				const { tasks } = await conn.listStartableTasks();
				const projects = [...new Set(tasks.map((task) => task.project_key))];
				projectKey = await ctx.ui.select("Standup Project", projects);
				if (!projectKey) return;
				settings = { ...settings, standupProjectKey: projectKey };
				savePanelSettings(settings, c.configPath);
			}
			const approved = await ctx.ui.confirm(
				"Draft Standup from this Pi session?",
				"Your current Pi conversation plus bounded git log/status summaries will be sent to your configured Pi model. Only the draft you review and confirm will be uploaded to Takonaut.",
			);
			if (!approved) return;
			if (!ctx.model) {
				return note(
					ctx,
					"Select a Pi model before drafting a Standup.",
					"error",
				);
			}
			const conversation = buildStandupConversation(
				ctx.sessionManager.getBranch() as unknown[],
			);
			const [gitLog, gitStatus, gitDiff] = await Promise.all([
				execute(pi, "git", ["-C", c.repoRoot, "log", "-10", "--oneline"]),
				execute(pi, "git", ["-C", c.repoRoot, "status", "--short"]),
				execute(pi, "git", ["-C", c.repoRoot, "diff", "--stat", "HEAD"]),
			]);
			const response = await ctx.modelRegistry.complete(
				ctx.model,
				{
					messages: [
						{
							role: "user" as const,
							content: [
								{
									type: "text" as const,
									text: buildStandupDraftPrompt(projectKey, conversation, {
										log: boundedSummary(gitLog),
										status: boundedSummary(gitStatus),
										diff: boundedSummary(gitDiff),
									}),
								},
							],
							timestamp: Date.now(),
						},
					],
				},
				{
					reasoningEffort: "low",
					cacheRetention: "none",
					sessionId: randomUUID(),
				},
			);
			const generated = response.content
				.filter(
					(part): part is { type: "text"; text: string } =>
						part.type === "text",
				)
				.map((part) => part.text)
				.join("\n");
			let sections: Record<string, string>;
			try {
				sections = parseStandupSections(generated);
			} catch (error) {
				return note(
					ctx,
					`Could not parse Standup draft: ${errMsg(error)}`,
					"error",
				);
			}
			const edited = await ctx.ui.editor(
				`Review ${projectKey} Standup draft`,
				JSON.stringify(sections, null, 2),
			);
			if (!edited) return;
			try {
				sections = parseStandupSections(edited);
			} catch (error) {
				return note(ctx, `Standup draft is invalid: ${errMsg(error)}`, "error");
			}
			const confirmed = await ctx.ui.confirm(
				"Open this draft in Takonaut?",
				"The reviewed draft will be stored for 15 minutes and opened in your authenticated browser. It is not submitted automatically.",
			);
			if (!confirmed) return;
			const draft = await conn.createBridgeStandupDraft({
				projectKey,
				sections,
			});
			const url = new URL(draft.draft_url, c.serverUrl).toString();
			openUrl(url);
			note(ctx, `Standup draft opened in Takonaut: ${url}`);
		},
	});

	pi.registerCommand("tako-tasks", {
		description: "Search current Takonaut work and open a selected item",
		handler: async (_args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			try {
				const { tasks } = await conn.listStartableTasks();
				if (!tasks?.length)
					return note(ctx, "No current work is assigned to you.");
				if (ctx.mode === "tui") {
					const selectedTaskKey = await ctx.ui.custom<string | null>(
						(tui, theme, _keybindings, done) =>
							new TaskPicker(tasks, theme, {
								onSelect: done,
								onCancel: () => done(null),
								onChange: () => tui.requestRender(),
							}),
						{
							overlay: true,
							overlayOptions: {
								anchor: "center",
								width: "75%",
								minWidth: 56,
								maxHeight: "70%",
								margin: 1,
							},
						},
					);
					if (!selectedTaskKey) return;
					const selectedTask = tasks.find(
						(task) => task.task_key === selectedTaskKey,
					);
					if (!selectedTask?.task_path) {
						return note(
							ctx,
							`No direct link is available for ${selectedTaskKey}. Update the Takonaut application and retry.`,
							"error",
						);
					}
					const url = new URL(selectedTask.task_path, c.serverUrl).toString();
					note(ctx, `Opening ${selectedTask.task_key}: ${url}`);
					openUrl(url);
					return;
				}

				const ready = tasks.filter(
					(task) => task.startability.startable,
				).length;
				const blocked = tasks.length - ready;
				note(
					ctx,
					`Current work: ${tasks.length} total · ${ready} ready · ${blocked} blocked\n` +
						tasks
							.map((task) => {
								const status = task.startability.startable
									? "READY  "
									: "BLOCKED";
								const reason = task.startability.startable
									? ""
									: ` — ${formatStartabilityReasons(task.startability.reasons)}`;
								const scope =
									task.workflow_mode === "kanban"
										? `${task.project_key} · Kanban`
										: task.sprint_name
											? `${task.project_key} · ${task.sprint_name}`
											: task.project_key;
								return `  ${status}  ${task.task_key}  [${task.stage_name ?? "Unknown Stage"}]  ${task.task_title}  (${scope})${reason}`;
							})
							.join("\n"),
				);
			} catch (error) {
				note(ctx, `Failed to list work: ${errMsg(error)}`, "error");
			}
		},
	});

	async function linkWork(
		ctx: ExtensionContext,
		c: TakonautConfig,
		conn: TakonautClient,
		input: { taskKey?: string; noTaskReason?: string; linkSource: WorkLinkSource },
	): Promise<WorkLinkResult> {
		const git = await readGitWorkContext(runner, process.cwd());
		const linkInput = {
			...input,
			piSessionId: piSessionId(ctx),
			branchName: git.branch ?? undefined,
			repository: git.repository ?? git.repoRoot ?? undefined,
		};
		const stagesPath = stagePreferencesPath(c.orgId);
		const result = await settleLinkStage({
			result: await workLink.link(conn, linkInput),
			select: ctx.hasUI ? (title, choices) => ctx.ui.select(title, choices) : null,
			relink: (columnName) =>
				workLink.link(conn, { ...linkInput, taskKey: input.taskKey, columnName }),
			preferences: loadStagePreferences(stagesPath),
			remember: (scope, stage) => {
				try {
					saveStagePreference(stagesPath, scope, stage);
				} catch {
					// Remembering the Stage is a convenience only.
				}
			},
		});
		if (result.task_key && git.repoRoot) {
			try {
				saveRecentLink(recentLinksPath(c.orgId), git.repoRoot, result.task_key);
			} catch {
				// Remembering the last link is a convenience only.
			}
		}
		void refreshPanel(ctx, c);
		return result;
	}

	/** Link from the active Run or branch; only name the last link (no question). */
	async function autoLinkWork(
		ctx: ExtensionContext,
		c: TakonautConfig,
		conn: TakonautClient,
		activeRunTaskKey: string | null,
	): Promise<void> {
		const git = await readGitWorkContext(runner, process.cwd());
		if (git.repository) {
			try {
				workLinkMode = (await conn.getBridgeWorkPolicy(git.repository))
					.work_link_mode;
			} catch {
				workLinkMode = "nudge";
			}
		}
		const candidate = detectWorkLinkCandidate({
			activeRunTaskKey,
			git,
			recent: loadRecentLinks(recentLinksPath(c.orgId)),
		});
		if (!candidate) return;
		if (candidate.source === "recent") {
			// A confirm here blocks the session in Needs you; a note does not.
			if (ctx.hasUI) note(ctx, describeRecentWorkLink(candidate.taskKey));
			return;
		}
		try {
			const result = await linkWork(ctx, c, conn, {
				taskKey: candidate.taskKey,
				linkSource: candidate.source,
			});
			note(ctx, describeWorkLink(result));
		} catch {
			// Unknown or unassigned key (e.g. a release-2026 branch): fall back
			// to the link nudge rather than failing session start.
		}
	}

	async function pickTaskKey(
		ctx: ExtensionContext,
		conn: TakonautClient,
	): Promise<string | null> {
		const { tasks } = await conn.listStartableTasks();
		if (!tasks?.length || ctx.mode !== "tui") return null;
		return ctx.ui.custom<string | null>(
			(tui, theme, _keybindings, done) =>
				new TaskPicker(tasks, theme, {
					onSelect: done,
					onCancel: () => done(null),
					onChange: () => tui.requestRender(),
				}),
			{
				overlay: true,
				overlayOptions: {
					anchor: "center",
					width: "75%",
					minWidth: 56,
					maxHeight: "70%",
					margin: 1,
				},
			},
		);
	}

	pi.registerCommand("tako-link", {
		description:
			"Link this session to the Task you are working on: /tako-link [TASK-KEY | --none REASON]",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const text = (args ?? "").trim();
			try {
				let input: { taskKey?: string; noTaskReason?: string; linkSource: WorkLinkSource };
				if (text.startsWith("--none")) {
					const reason =
						text.slice("--none".length).trim() ||
						(ctx.hasUI
							? ((await ctx.ui.input(
									"Working without a Task",
									"investigation, support, review…",
								)) ?? "")
							: "");
					if (!reason.trim()) {
						return note(ctx, "Give a reason: /tako-link --none REASON", "error");
					}
					input = { noTaskReason: reason, linkSource: "command" };
				} else if (text) {
					input = { taskKey: text.split(/\s+/)[0], linkSource: "command" };
				} else {
					const taskKey = await pickTaskKey(ctx, conn);
					if (!taskKey) {
						return note(
							ctx,
							"No Task selected. Use /tako-link TASK-KEY or /tako-link --none REASON.",
						);
					}
					input = { taskKey, linkSource: "picker" };
				}
				const result = await linkWork(ctx, c, conn, input);
				const git = await readGitWorkContext(runner, process.cwd());
				const branchHint =
					result.task_key &&
					result.task_title &&
					git.branch &&
					!git.branch.toUpperCase().includes(result.task_key)
						? `\nTip: use a branch like ${suggestBranchName(result.task_key, result.task_title)} so PRs link to ${result.task_key} automatically.`
						: "";
				note(ctx, describeWorkLink(result) + branchHint);
			} catch (error) {
				note(ctx, `Failed to link work: ${errMsg(error)}`, "error");
			}
		},
	});

	pi.registerCommand("tako-unlink", {
		description: "Stop tracking time against the linked Task",
		handler: async (_args, ctx) => {
			const conn = ensure(ctx);
			const current = workLink.snapshot();
			try {
				const ended = await workLink.end(conn, piSessionId(ctx), "unlinked");
				const c = currentConfig(ctx);
				if (c) void refreshPanel(ctx, c);
				note(
					ctx,
					ended
						? `Unlinked ${current?.taskKey ?? "work without a Task"}.`
						: "This session is not linked to a Task.",
				);
			} catch (error) {
				note(ctx, `Failed to unlink: ${errMsg(error)}`, "error");
			}
		},
	});

	/** Required mode: pick a Task or give a reason before the prompt runs. */
	async function requireWorkLink(ctx: ExtensionContext): Promise<boolean> {
		const c = currentConfig(ctx);
		const conn = ensure(ctx);
		if (!c || !conn) return false;
		try {
			const taskKey = await pickTaskKey(ctx, conn);
			if (taskKey) {
				note(ctx, describeWorkLink(await linkWork(ctx, c, conn, { taskKey, linkSource: "picker" })));
				return true;
			}
			if (!ctx.hasUI) return false;
			const reason = (
				(await ctx.ui.input(
					"This project requires a linked Task. Working without one? Give a reason",
					"investigation, support, review…",
				)) ?? ""
			).trim();
			if (!reason) return false;
			note(
				ctx,
				describeWorkLink(
					await linkWork(ctx, c, conn, { noTaskReason: reason, linkSource: "picker" }),
				),
			);
			return true;
		} catch (error) {
			note(ctx, `Failed to link work: ${errMsg(error)}`, "error");
			return false;
		}
	}

	// Nudge: remind once per session. Required: block until linked.
	pi.on("input", async (event, ctx) => {
		if (event.source !== "interactive" || !cfg || workLinkMode === "off") {
			return { action: "continue" };
		}
		if (workLink.snapshot()) return { action: "continue" };
		// A Run in flight is this session's Task, even if its link failed.
		const run = activeRunFor(ctx);
		if (run && !TERMINAL_AGENTIC_STATUSES.has(run.status)) {
			return { action: "continue" };
		}
		if (workLinkMode === "required") {
			if (await requireWorkLink(ctx)) return { action: "continue" };
			note(
				ctx,
				"This project requires a linked Task before prompting. Run /tako-link TASK-KEY or /tako-link --none REASON.",
				"error",
			);
			return { action: "handled" };
		}
		if (workLink.shouldNudge()) {
			note(
				ctx,
				"No Task linked to this session. Run /tako-link to pick one (or /tako-link --none REASON).",
				"warning",
			);
		}
		return { action: "continue" };
	});

	pi.registerCommand("tako-start", {
		description:
			"Reserve an Agentic Delivery Run: /tako-start TASK-KEY [--base-ref WORKSPACE=REF --reason WHY]",
		handler: async (args, ctx) => {
			let parsed: ReturnType<typeof parseStartArguments>;
			try {
				parsed = parseStartArguments(args);
			} catch (error) {
				return note(ctx, errMsg(error), "error");
			}
			const { taskKey, baseRefOverrides } = parsed;
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const sessionId = piSessionId(ctx);
			const existing = loadActiveAgenticRun(undefined, c.orgId, sessionId);
			if (existing && TERMINAL_AGENTIC_STATUSES.has(existing.status)) {
				clearActiveAgenticRun(existing.runId, undefined, c.orgId, sessionId);
			}
			if (existing && !TERMINAL_AGENTIC_STATUSES.has(existing.status)) {
				return note(
					ctx,
					`${existing.taskKey} already belongs to this Pi session (${existing.executorPhase}). Run /tako-status.`,
					"error",
				);
			}
			try {
				const context = await conn.getBridgeTaskContext(taskKey);
				if (!context.startability.startable) {
					throw new Error(startabilityMessage(context));
				}
				const preflight = await verifyRepository(runner, c, context);
				saveProjectRepoMapping(
					c.orgId,
					context.project.id,
					{
						projectId: context.project.id,
						repoRoot: preflight.repoRoot,
						remoteFingerprint: preflight.remoteFingerprint,
						linkedAt: new Date().toISOString(),
					},
					c.configPath,
					c.credentialPath,
				);
				const clientId = getOrCreatePiClientId();
				const startNonce = randomUUID();
				const started = await conn.startAgenticDelivery({
					taskKey,
					clientId,
					sessionId,
					sessionLabel: `${hostname()} - ${taskKey}`,
					extensionVersion: BRIDGE_VERSION,
					manifestSchemaVersion: 2,
					idempotencyKey: `start:${sessionId}:${startNonce}`,
					baseRefOverrides,
				});
				const now = new Date().toISOString();
				const projectSync = loadProjectAgentSync(
					undefined,
					c.orgId,
					started.project_id,
				);
				const advertisedKeys = started.signing_keys.filter(
					(key) => key.algorithm === "Ed25519",
				);
				let trustedKeys = reconcileTrustedSigningKeys(
					projectSync?.trustedSigningKeys ?? [],
					advertisedKeys,
				);
				if (!trustedKeys.some((key) => key.keyId === started.manifest.key_id)) {
					const offeredKeys = advertisedKeys.filter(
						(key) => key.status !== "revoked",
					);
					const signingKey = offeredKeys.find(
						(key) => key.key_id === started.manifest.key_id,
					);
					if (!signingKey) throw new Error("Manifest signing key is unknown");
					if (!ctx.hasUI) {
						throw new Error(
							"Signing-key trust requires an interactive Pi session",
						);
					}
					const approved = await ctx.ui.confirm(
						"Trust Takonaut manifest signing keys?",
						`Project ${context.project.key} requests Ed25519 key ${signingKey.key_id}.\n` +
							`SHA-256: ${signingKeyFingerprint(signingKey.public_key_b64)}\n` +
							"Trust this key and the advertised next key only if this Project and fingerprint are expected.",
					);
					if (!approved)
						throw new Error("Manifest signing-key trust was declined");
					trustedKeys = advertisedKeys.map(trustedKeyFromWire);
				}
				const verified = verifyAgenticManifest(started.manifest, trustedKeys, {
					organizationId: c.orgId,
					projectId: started.project_id,
					minimumRevision: projectSync?.acceptedRevision ?? 0,
					extensionVersion: BRIDGE_VERSION,
				});
				const capabilityExpansion = capabilityExpansionRequired(
					projectSync?.capabilityEnvelope ?? null,
					started.capability_envelope,
				);
				if (capabilityExpansion) {
					if (!ctx.hasUI) {
						throw new Error(
							"Capability approval requires an interactive Pi session",
						);
					}
					const envelope = started.capability_envelope;
					const approved = await ctx.ui.confirm(
						"Approve Agentic Delivery capabilities?",
						`Project ${context.project.key}, Setup revision ${verified.revision}\n` +
							`Workspaces: ${envelope.workspace_scopes.map((scope) => scope.id).join(", ")}\n` +
							`Tools: ${envelope.allowed_tools.join(", ") || "none"}\n` +
							`Executable Steps: ${envelope.executable_step_types.join(", ") || "none"}\n` +
							`Protected paths: ${envelope.protected_paths.join(", ") || "none"}`,
					);
					if (!approved)
						throw new Error(
							"Agentic Delivery capability approval was declined",
						);
				}
				saveProjectAgentSync({
					version: 1,
					orgId: c.orgId,
					projectId: started.project_id,
					acceptedRevision: verified.revision,
					acceptedRevisionId: started.manifest.payload.revision_id,
					contentHash: verified.contentHash,
					envelopeHash: verified.envelopeHash,
					capabilityEnvelope: started.capability_envelope,
					trustedSigningKeys: trustedKeys,
					updatedAt: now,
				});

				const defaultMappingKey = projectRepoMappingKey(
					c.orgId,
					started.project_id,
				);
				const repoRoots: Record<string, string> = {};
				for (const workspace of started.workspaces) {
					const expectedRemote = remoteFromServerFingerprint(
						workspace.repository_fingerprint,
					);
					if (!expectedRemote) {
						throw new Error(
							`Workspace '${workspace.workspace_key}' has an invalid server repository fingerprint`,
						);
					}
					if (expectedRemote === preflight.remoteFingerprint) {
						repoRoots[workspace.workspace_key] = preflight.repoRoot;
						continue;
					}
					const mapping =
						c.projectRepos[`${defaultMappingKey}:${workspace.workspace_key}`];
					if (mapping?.remoteFingerprint === expectedRemote) {
						repoRoots[workspace.workspace_key] = mapping.repoRoot;
						continue;
					}
					if (!ctx.hasUI) {
						throw new Error(
							`Workspace '${workspace.workspace_key}' needs a locally approved repository mapping`,
						);
					}
					const selectedRoot = await ctx.ui.input(
						`Map Code Workspace '${workspace.workspace_key}'`,
						`Enter the absolute path to the clean clone for ${expectedRemote}`,
					);
					if (!selectedRoot) {
						throw new Error(
							`Workspace '${workspace.workspace_key}' repository mapping was cancelled`,
						);
					}
					const verifiedRoot = await verifyAgenticRepositoryRoot(
						runner,
						selectedRoot,
						workspace.repository_fingerprint,
					);
					saveProjectRepoMapping(
						c.orgId,
						started.project_id,
						{
							projectId: started.project_id,
							repoRoot: verifiedRoot,
							remoteFingerprint: expectedRemote,
							linkedAt: now,
						},
						c.configPath,
						c.credentialPath,
						workspace.workspace_key,
					);
					repoRoots[workspace.workspace_key] = verifiedRoot;
				}
				const managedRoot = join(
					homedir(),
					".takonaut",
					"workspaces",
					safePathSegment(c.orgId),
					safePathSegment(started.project_id),
					safePathSegment(started.run_id),
				);
				const effectiveConfigHash = hashCanonicalJson({
					revision: verified.revision,
					content_hash: verified.contentHash,
					workspace_keys: started.workspaces.map(
						(workspace) => workspace.workspace_key,
					),
				});
				const provisional: ActiveAgenticDeliveryRun = {
					version: 1,
					orgId: c.orgId,
					clientId,
					piSessionId: sessionId,
					serverSessionId: started.session_id,
					runId: started.run_id,
					taskId: started.task_id,
					taskKey: started.task_key,
					projectId: started.project_id,
					projectKey: context.project.key,
					repoRoot: preflight.repoRoot,
					status: started.status,
					executorPhase: started.executor_phase,
					versionNumber: started.version,
					startNonce,
					telemetrySequence: started.telemetry_sequence ?? 0,
					featureDisabled: false,
					acceptedManifest: {
						revision: verified.revision,
						revisionId: started.manifest.payload.revision_id,
						contentHash: verified.contentHash,
						envelopeHash: verified.envelopeHash,
						keyId: verified.keyId,
						acceptedAt: now,
						capabilityApprovedAt: capabilityExpansion
							? now
							: (projectSync?.updatedAt ?? now),
					},
					trustedSigningKeys: trustedKeys,
					worktrees: started.workspaces.map((workspace) => ({
						workspaceKey: workspace.workspace_key,
						repositoryFingerprint: workspace.repository_fingerprint,
						configuredBaseRef: workspace.configured_base_ref,
						overrideBaseRef: workspace.override_base_ref,
						repoRoot: repoRoots[workspace.workspace_key],
						worktreeRoot: join(managedRoot, workspace.workspace_key),
						relativeWorktreePath: `${started.project_id}/${started.run_id}/${workspace.workspace_key}`,
						branchName: workspace.branch_name,
						baseSha: workspace.resolved_base_sha,
						initialHeadSha: "",
						effectiveConfigHash,
						lifecycle: "planned",
					})),
					completionTests: {},
					startedAt: now,
					lastActivityAt: now,
					updatedAt: now,
				};
				saveActiveAgenticRun(provisional);
				const worktrees = await provisionAgenticWorktrees({
					run: runner,
					managedRoot,
					relativeNamespace: `${started.project_id}/${started.run_id}`,
					plans: started.workspaces,
					repoRoots,
					effectiveConfigHash,
				});
				const activation = await conn.activateAgenticDelivery({
					runId: started.run_id,
					sessionId: started.session_id,
					expectedVersion: started.version,
					worktrees: worktrees.map((worktree) => ({
						workspaceKey: worktree.workspaceKey,
						repositoryFingerprint: worktree.repositoryFingerprint,
						resolvedBaseSha: worktree.baseSha,
						branchName: worktree.branchName,
						initialHeadSha: worktree.initialHeadSha,
						relativeWorktreePath: worktree.relativeWorktreePath,
						effectiveConfigHash: worktree.effectiveConfigHash,
					})),
				});
				const active: ActiveAgenticDeliveryRun = {
					...provisional,
					status: activation.status,
					executorPhase: activation.executor_phase,
					versionNumber: activation.version,
					worktrees,
					updatedAt: new Date().toISOString(),
				};
				saveActiveAgenticRun(active);
				startTelemetry(ctx, c, active);
				// Track time against the Run's Task once activation has moved it.
				// A blocked Run keeps its Task in place: linking could move it and
				// break the activation retry.
				if (activation.activated) {
					await linkWork(ctx, c, conn, {
						taskKey: started.task_key,
						linkSource: "run",
					}).catch(() => void refreshPanel(ctx, c));
				} else {
					void refreshPanel(ctx, c);
				}
				note(
					ctx,
					activation.activated
						? `${taskKey} activated (${activation.executor_phase}). ${activation.next_command}`
						: `${taskKey} provisioned but blocked: ${activation.blocker ?? activation.blocker_code ?? "unknown blocker"}`,
				);
			} catch (error) {
				const reserved = loadActiveAgenticRun(undefined, c.orgId, sessionId);
				if (observeAgenticFeatureDisable(ctx, reserved, error)) return;
				note(
					ctx,
					`Failed to start ${taskKey}: ${errMsg(error)} Repository preflight runs before reservation; if the Run was reserved, use /tako-status to reconcile it. Managed worktrees are preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-agentic-test", {
		description: "Run a head-bound test: /tako-agentic-test WORKSPACE COMMAND",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			if (!c) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			const argv = splitCommandLine(args.trim());
			const workspaceKey = argv.shift() ?? "";
			const worktree = active?.worktrees.find(
				(item) => item.workspaceKey === workspaceKey,
			);
			if (!active || !worktree || !argv.length) {
				return note(
					ctx,
					"Usage: /tako-agentic-test WORKSPACE COMMAND",
					"error",
				);
			}
			if (blockDisabledAgenticMutation(ctx, active)) return;
			const commandText = argv.join(" ");
			if (containsSensitiveValue(commandText)) {
				return note(
					ctx,
					"Test command contains a sensitive value and was not run or recorded.",
					"error",
				);
			}
			const projectSync = loadProjectAgentSync(
				undefined,
				c.orgId,
				active.projectId,
			);
			const policy = evaluateToolCall(
				"bash",
				{ command: commandText },
				{
					repoRoot: worktree.worktreeRoot,
					repoRoots: active.worktrees
						.filter((item) => item.lifecycle === "verified")
						.map((item) => item.worktreeRoot),
					protectedPaths: projectSync?.capabilityEnvelope.protected_paths,
					protectedBranches: c.protectedBranches,
				},
			);
			if (!policy.allow) {
				return note(
					ctx,
					policy.reason ?? "Test command was blocked by Takonaut policy.",
					"warning",
				);
			}
			const head = await runner("git", [
				"-C",
				worktree.worktreeRoot,
				"rev-parse",
				"HEAD",
			]);
			const headSha = head.stdout.trim().toLowerCase();
			if (head.exitCode !== 0 || !/^[0-9a-f]{40}$/.test(headSha)) {
				return note(ctx, "Could not resolve the Workspace HEAD.", "error");
			}
			const result = await runner(argv[0], argv.slice(1), {
				cwd: worktree.worktreeRoot,
			});
			const recorded = {
				command: commandText,
				exitCode: result.exitCode,
				status:
					result.exitCode === 0 ? ("passed" as const) : ("failed" as const),
				summary: boundedSummary(result),
				completedAt: new Date().toISOString(),
				headSha,
			};
			const existing = active.completionTests[workspaceKey] ?? [];
			saveActiveAgenticRun({
				...active,
				completionTests: {
					...active.completionTests,
					[workspaceKey]: [
						...existing.filter((test) => test.command !== commandText),
						recorded,
					],
				},
				updatedAt: new Date().toISOString(),
			});
			note(
				ctx,
				`${recorded.status === "passed" ? "✓" : "✖"} ${workspaceKey} test ${recorded.status}: ${commandText}\n${recorded.summary}`,
				recorded.status === "passed" ? "info" : "error",
			);
		},
	});

	pi.registerCommand("tako-complete", {
		description: "Propose exact completion evidence: /tako-complete SNAPSHOT",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			const contextSnapshotId = args.trim();
			if (!active || !contextSnapshotId) {
				return note(ctx, "Usage: /tako-complete SNAPSHOT", "error");
			}
			try {
				const workspaces = [];
				for (const worktree of active.worktrees) {
					workspaces.push(
						await collectAgenticWorkspaceCompletionEvidence(
							runner,
							worktree,
							active.completionTests[worktree.workspaceKey] ?? [],
						),
					);
				}
				const result = await conn.proposeAgenticDeliveryCompletion({
					runId: active.runId,
					sessionId: active.serverSessionId,
					contextSnapshotId,
					expectedVersion: active.versionNumber,
					idempotencyKey: `completion:${active.runId}:${randomUUID()}`,
					workspaces,
				});
				saveActiveAgenticRun({
					...active,
					status: result.status,
					executorPhase: result.executor_phase,
					versionNumber: result.version,
					updatedAt: new Date().toISOString(),
				});
				if (!result.created || !result.review_url) {
					return note(
						ctx,
						`Completion proposal blocked: ${result.blocker_code ?? "unknown blocker"}. ${result.next_command ?? "/tako-status"}`,
						"warning",
					);
				}
				const reviewUrl = new URL(result.review_url, c.serverUrl).toString();
				note(
					ctx,
					`Completion evidence submitted for all Workspaces: ${reviewUrl}\nApproval never completes the Run; resume only with ${result.next_command ?? `/tako-finalize ${result.approval_request_id}`}.`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Completion proposal failed: ${errMsg(error)} Local evidence was preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-finalize", {
		description:
			"Reverify and finalize approved evidence: /tako-finalize REQUEST",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			const approvalRequestId = args.trim();
			if (!active || !approvalRequestId) {
				return note(ctx, "Usage: /tako-finalize REQUEST", "error");
			}
			try {
				const workspaces = [];
				for (const worktree of active.worktrees) {
					workspaces.push(
						await collectAgenticWorkspaceCompletionEvidence(
							runner,
							worktree,
							active.completionTests[worktree.workspaceKey] ?? [],
						),
					);
				}
				const result = await conn.finalizeAgenticDeliveryCompletion({
					runId: active.runId,
					sessionId: active.serverSessionId,
					approvalRequestId,
					expectedVersion: active.versionNumber,
					idempotencyKey: `finalize:${active.runId}:${approvalRequestId}:${randomUUID()}`,
					workspaces,
				});
				saveActiveAgenticRun({
					...active,
					status: result.status,
					executorPhase: result.executor_phase,
					versionNumber: result.version,
					updatedAt: new Date().toISOString(),
				});
				note(
					ctx,
					result.finalized
						? `${active.taskKey} completed atomically. Managed worktrees remain retained until explicit cleanup.`
						: `Completion remains blocked: ${result.blocker_code ?? "revalidation failed"}. ${result.next_command ?? "/tako-status"}`,
					result.finalized ? "info" : "warning",
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Completion finalization failed: ${errMsg(error)} The claim and worktrees were preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-cancel-ack", {
		description: "Acknowledge an observed Agentic Delivery cancellation",
		handler: async (_args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			if (
				!active ||
				active.status !== "cancellation_requested" ||
				!active.cancellationId
			) {
				return note(
					ctx,
					"No observed cancellation is waiting for acknowledgement. Run /tako-status first.",
					"error",
				);
			}
			try {
				const result = await conn.acknowledgeAgenticDeliveryCancellation({
					runId: active.runId,
					sessionId: active.serverSessionId,
					cancellationId: active.cancellationId,
					expectedVersion: active.versionNumber,
					idempotencyKey: `cancel-ack:${active.runId}:${active.cancellationId}`,
				});
				const cancelled: ActiveAgenticDeliveryRun = {
					...active,
					status: result.status,
					executorPhase: result.executor_phase,
					versionNumber: result.version,
					worktrees: active.worktrees.map((worktree) => ({
						...worktree,
						lifecycle:
							worktree.lifecycle === "cleaned" ? "cleaned" : "cleanup_hold",
					})),
					updatedAt: new Date().toISOString(),
				};
				saveActiveAgenticRun(cancelled);
				stopAgentTelemetry();
				note(
					ctx,
					`${active.taskKey} cancellation acknowledged. Managed worktrees remain retained; run /tako-cleanup explicitly.`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Cancellation acknowledgement failed: ${errMsg(error)} Local worktrees and server ownership were preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-diagnostics", {
		description:
			"Explicitly scan, redact, and upload one bounded Workspace Diagnostic file",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			if (!active) {
				return note(
					ctx,
					"No Agentic Delivery Run is retained locally.",
					"error",
				);
			}
			if (blockDisabledAgenticMutation(ctx, active)) return;
			if (active.reauthorizationRequired) {
				return note(
					ctx,
					"Authorize the replacement key with /tako-reconnect before uploading diagnostics.",
					"warning",
				);
			}
			const [workspaceKey, relativePath, ...extra] = args.trim().split(/\s+/);
			if (!workspaceKey || !relativePath || extra.length > 0) {
				return note(
					ctx,
					"Usage: /tako-diagnostics WORKSPACE_KEY RELATIVE_PATH",
					"error",
				);
			}
			const workspace = active.worktrees.find(
				(candidate) =>
					candidate.workspaceKey === workspaceKey &&
					candidate.lifecycle !== "cleaned",
			);
			if (!workspace) {
				return note(ctx, "That retained Workspace was not found.", "error");
			}
			try {
				const diagnostic = readAndPrepareDiagnostic(
					workspace.worktreeRoot,
					relativePath,
				);
				const confirmed = await ctx.ui.confirm(
					"Upload sensitive Diagnostic bundle?",
					`Workspace ${workspaceKey}; ${diagnostic.byteSize} bytes after ${diagnostic.redactionCount} redaction(s). ` +
						"The redacted body requires dedicated access permission and is automatically deleted after 30 days unless held. Declining keeps it local.",
				);
				if (!confirmed) {
					return note(
						ctx,
						"Diagnostic upload declined; the file stayed local.",
					);
				}
				const contentHash = createHash("sha256")
					.update(diagnostic.content)
					.digest("hex");
				const result = await conn.uploadAgenticDeliveryDiagnostic({
					runId: active.runId,
					sessionId: active.serverSessionId,
					expectedVersion: active.versionNumber,
					idempotencyKey: `diagnostic:${active.runId}:${workspaceKey}:${contentHash}`,
					workspaceKey,
					title: `Diagnostic bundle: ${relativePath}`,
					content: diagnostic.content,
					confirmed: true,
				});
				saveActiveAgenticRun({
					...active,
					versionNumber: result.version,
					updatedAt: new Date().toISOString(),
				});
				note(
					ctx,
					`Sensitive Diagnostic uploaded with ${result.redaction_count} server redaction(s). Scheduled deletion: ${result.scheduled_deletion_at}. ${result.artifact_url}`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Diagnostic upload failed: ${errMsg(error)} No unredacted content was uploaded by this command.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-cleanup", {
		description: "Safely remove retained terminal managed worktrees",
		handler: async (_args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			let active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			if (!active || !TERMINAL_AGENTIC_STATUSES.has(active.status)) {
				return note(
					ctx,
					"Cleanup requires a terminal Agentic Delivery Run.",
					"error",
				);
			}
			if (blockDisabledAgenticMutation(ctx, active)) return;
			let serverWorkspaces: Array<Record<string, unknown>> = [];
			try {
				const status = await conn.getAgenticDeliveryStatus(
					active.piSessionId,
					active.runId,
				);
				if (
					status.reauthorization_required ||
					!TERMINAL_AGENTIC_STATUSES.has(status.status)
				) {
					return note(
						ctx,
						status.reauthorization_required
							? "Authorize the replacement key with /tako-reconnect before cleanup."
							: "Server reconciliation says this Run is not terminal; cleanup was not attempted.",
						"warning",
					);
				}
				serverWorkspaces = status.cleanup_workspaces ?? [];
				active = {
					...active,
					serverSessionId: status.session_id,
					status: status.status,
					executorPhase: status.executor_phase,
					versionNumber: status.version,
					updatedAt: new Date().toISOString(),
				};
				saveActiveAgenticRun(active);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				return note(
					ctx,
					`Cleanup reconciliation failed: ${errMsg(error)} No worktree was removed.`,
					"error",
				);
			}
			const managedRoot = join(
				homedir(),
				".takonaut",
				"workspaces",
				safePathSegment(c.orgId),
				safePathSegment(active.projectId),
				safePathSegment(active.runId),
			);
			for (const worktree of active.worktrees) {
				if (worktree.lifecycle === "cleaned") continue;
				try {
					const serverWorkspace = serverWorkspaces.find(
						(item) => item.workspace_key === worktree.workspaceKey,
					);
					if (
						!serverWorkspace ||
						serverWorkspace.repository_fingerprint !==
							worktree.repositoryFingerprint ||
						serverWorkspace.branch_name !== worktree.branchName ||
						serverWorkspace.relative_worktree_path !==
							worktree.relativeWorktreePath
					) {
						throw new Error(
							"Local Workspace state does not match server cleanup metadata",
						);
					}
					const local = await cleanupAgenticWorktree({
						run: runner,
						managedRoot,
						repositoryRoot: worktree.repoRoot,
						workspace: worktree,
					});
					const result = await conn.recordAgenticDeliveryCleanup({
						runId: active.runId,
						sessionId: active.serverSessionId,
						workspaceKey: local.workspaceKey,
						repositoryFingerprint: local.repositoryFingerprint,
						branchName: local.branchName,
						relativeWorktreePath: local.relativeWorktreePath,
						finalHeadSha: local.finalHeadSha,
						clean: local.clean,
						removed: local.removed,
						retainedBranch: local.retainedBranch,
						status: local.status,
						errorCode: local.errorCode,
						expectedVersion: active.versionNumber,
						idempotencyKey: `cleanup:${active.runId}:${local.workspaceKey}:${active.versionNumber}:${local.status}`,
					});
					active = {
						...active,
						versionNumber: result.version,
						worktrees: active.worktrees.map((item) =>
							item.workspaceKey === local.workspaceKey
								? {
										...item,
										lifecycle:
											local.status === "completed" ? "cleaned" : "cleanup_hold",
									}
								: item,
						),
						updatedAt: new Date().toISOString(),
					};
					saveActiveAgenticRun(active);
					if (local.status !== "completed") {
						return note(
							ctx,
							`Cleanup refused for ${local.workspaceKey}: ${local.errorCode ?? "safety check failed"}. The worktree and branch were retained.`,
							"warning",
						);
					}
				} catch (error) {
					if (observeAgenticFeatureDisable(ctx, active, error)) return;
					return note(
						ctx,
						`Cleanup failed for ${worktree.workspaceKey}: ${errMsg(error)} The branch and remaining local state were preserved.`,
						"error",
					);
				}
			}
			clearActiveAgenticRun(
				active.runId,
				undefined,
				c.orgId,
				active.piSessionId,
			);
			note(
				ctx,
				`${active.taskKey} managed worktrees cleaned. Branches were retained.`,
			);
		},
	});

	pi.registerCommand("tako-step", {
		description:
			"Update one Agentic Delivery Step: /tako-step STEP ATTEMPT running|failed|completed [summary]",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			if (!active)
				return note(
					ctx,
					"No Agentic Delivery Run is active in this Pi session.",
					"error",
				);
			const [stepInstanceKey, attemptText, status, ...summaryParts] = args
				.trim()
				.split(/\s+/);
			const attemptNumber = Number(attemptText);
			if (
				!stepInstanceKey ||
				!Number.isSafeInteger(attemptNumber) ||
				attemptNumber < 1 ||
				!(["running", "failed", "completed"] as string[]).includes(status)
			) {
				return note(
					ctx,
					"Usage: /tako-step STEP ATTEMPT running|failed|completed [summary]",
					"error",
				);
			}
			try {
				const result = await conn.updateAgenticDeliveryStep({
					runId: active.runId,
					sessionId: active.serverSessionId,
					stepInstanceKey,
					attemptNumber,
					expectedVersion: active.versionNumber,
					idempotencyKey: `step:${active.runId}:${randomUUID()}`,
					status: status as "running" | "failed" | "completed",
					safeMetadata: summaryParts.length
						? { summary: summaryParts.join(" ").slice(0, 2_000) }
						: {},
				});
				saveActiveAgenticRun({
					...active,
					status: result.run_status,
					executorPhase: result.executor_phase,
					versionNumber: result.run_version,
					updatedAt: new Date().toISOString(),
				});
				note(
					ctx,
					`${stepInstanceKey} attempt ${attemptNumber}: ${result.status}.`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Step update failed: ${errMsg(error)} Local state was preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-answer", {
		description:
			"Answer a bounded Agentic prompt: /tako-answer STEP ATTEMPT ANSWER",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			if (!active)
				return note(
					ctx,
					"No Agentic Delivery Run is active in this Pi session.",
					"error",
				);
			const [stepInstanceKey, attemptText, ...answerParts] = args
				.trim()
				.split(/\s+/);
			const attemptNumber = Number(attemptText);
			const answer = answerParts.join(" ").trim();
			if (!stepInstanceKey || !Number.isSafeInteger(attemptNumber) || !answer) {
				return note(ctx, "Usage: /tako-answer STEP ATTEMPT ANSWER", "error");
			}
			try {
				const result = await conn.answerAgenticDeliveryStep({
					runId: active.runId,
					sessionId: active.serverSessionId,
					stepInstanceKey,
					attemptNumber,
					expectedVersion: active.versionNumber,
					idempotencyKey: `answer:${active.runId}:${randomUUID()}`,
					answer: answer.slice(0, 2_000),
				});
				saveActiveAgenticRun({
					...active,
					versionNumber: result.run_version,
					updatedAt: new Date().toISOString(),
				});
				note(
					ctx,
					`Answer recorded for ${stepInstanceKey}; execution did not auto-resume.`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Answer failed: ${errMsg(error)} Local state was preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-retry", {
		description: "Retry only the current failed Step: /tako-retry STEP ATTEMPT",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			const [stepInstanceKey, attemptText] = args.trim().split(/\s+/);
			const attemptNumber = Number(attemptText);
			if (
				!active ||
				!stepInstanceKey ||
				!Number.isSafeInteger(attemptNumber) ||
				attemptNumber < 1
			)
				return note(
					ctx,
					"Usage: /tako-retry STEP ATTEMPT from an active Agentic Run.",
					"error",
				);
			try {
				const result = await conn.retryAgenticDeliveryStep({
					runId: active.runId,
					sessionId: active.serverSessionId,
					stepInstanceKey,
					attemptNumber,
					expectedVersion: active.versionNumber,
					idempotencyKey: `retry:${active.runId}:${randomUUID()}`,
				});
				saveActiveAgenticRun({
					...active,
					status: result.run_status,
					executorPhase: result.executor_phase,
					versionNumber: result.run_version,
					updatedAt: new Date().toISOString(),
				});
				note(
					ctx,
					`Started ${stepInstanceKey} attempt ${result.attempt_number}; upstream Steps were preserved.`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Retry failed: ${errMsg(error)} Local state was preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-route", {
		description:
			"Resolve a graph route from bounded JSON evidence: /tako-route JSON",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			if (!active)
				return note(
					ctx,
					"No Agentic Delivery Run is active in this Pi session.",
					"error",
				);
			try {
				const payload = JSON.parse(args) as Record<string, unknown>;
				const evidenceBindings = payload.evidence_bindings ?? [];
				if (
					typeof payload.step_instance_key !== "string" ||
					!Number.isSafeInteger(payload.attempt_number) ||
					(payload.attempt_number as number) < 1 ||
					typeof payload.facts !== "object" ||
					payload.facts === null ||
					Array.isArray(payload.facts) ||
					typeof payload.context_snapshot_id !== "string" ||
					typeof payload.context_pack_id !== "string" ||
					typeof payload.context_snapshot_hash !== "string" ||
					typeof payload.context_pack_hash !== "string" ||
					!Array.isArray(evidenceBindings) ||
					!evidenceBindings.every((value) => typeof value === "string")
				) {
					throw new Error("invalid route payload");
				}
				const result = await conn.recordAgenticDeliveryGraphRoute({
					runId: active.runId,
					sessionId: active.serverSessionId,
					stepInstanceKey: payload.step_instance_key,
					attemptNumber: payload.attempt_number as number,
					expectedVersion: active.versionNumber,
					idempotencyKey: `route:${active.runId}:${randomUUID()}`,
					facts: payload.facts as Record<string, unknown>,
					contextSnapshotId: payload.context_snapshot_id,
					contextPackId: payload.context_pack_id,
					contextSnapshotHash: payload.context_snapshot_hash,
					contextPackHash: payload.context_pack_hash,
					fallbackEdgeId:
						typeof payload.fallback_edge_id === "string"
							? payload.fallback_edge_id
							: null,
					fallbackRationale:
						typeof payload.fallback_rationale === "string"
							? payload.fallback_rationale
							: null,
					evidenceBindings: evidenceBindings as string[],
				});
				saveActiveAgenticRun({
					...active,
					status: result.run_status,
					executorPhase: result.executor_phase,
					versionNumber: result.run_version,
					updatedAt: new Date().toISOString(),
				});
				note(
					ctx,
					`Graph route ${result.status} for ${payload.step_instance_key}.`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Route failed: ${errMsg(error)} Local state was preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-resolve-gate", {
		description:
			"Resolve a human gate explicitly: /tako-resolve-gate STEP EDGE RATIONALE",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			const [stepInstanceKey, selectedEdgeId, ...rationaleParts] = args
				.trim()
				.split(/\s+/);
			const rationale = rationaleParts.join(" ").trim();
			if (!active || !stepInstanceKey || !selectedEdgeId || !rationale)
				return note(
					ctx,
					"Usage: /tako-resolve-gate STEP EDGE RATIONALE",
					"error",
				);
			try {
				const result = await conn.resolveAgenticDeliveryHumanGate({
					runId: active.runId,
					sessionId: active.serverSessionId,
					stepInstanceKey,
					selectedEdgeId,
					rationale: rationale.slice(0, 2_000),
					expectedVersion: active.versionNumber,
					idempotencyKey: `human-gate:${active.runId}:${randomUUID()}`,
				});
				saveActiveAgenticRun({
					...active,
					status: result.run_status,
					executorPhase: result.executor_phase,
					versionNumber: result.run_version,
					updatedAt: new Date().toISOString(),
				});
				note(ctx, `Resolved human gate ${stepInstanceKey}.`);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Human gate resolution failed: ${errMsg(error)} Local state was preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-context", {
		description:
			"Collect and record governed Pi-local Context: /tako-context NODE",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			const stepInstanceKey = args.trim();
			if (!active || !stepInstanceKey || /\s/.test(stepInstanceKey)) {
				return note(ctx, "Usage: /tako-context NODE", "error");
			}
			try {
				const local = await collectGovernedContext(
					conn,
					active,
					stepInstanceKey,
				);
				const result = await conn.recordAgenticDeliveryContext({
					runId: active.runId,
					sessionId: active.serverSessionId,
					stepInstanceKey,
					expectedVersion: active.versionNumber,
					idempotencyKey: `context:${active.runId}:${randomUUID()}`,
					observations: local.observations,
				});
				saveActiveAgenticRun({
					...active,
					versionNumber: result.run_version,
					updatedAt: new Date().toISOString(),
				});
				if (local.documents.length) {
					pi.sendUserMessage(formatLocalContextForInjection(local), {
						deliverAs: "followUp",
					});
				}
				note(
					ctx,
					result.status === "requires_confirmation"
						? `Recorded Context Snapshot ${result.id}. Confirm with /tako-confirm-context ${result.id} ${result.observation_hash}.`
						: `Recorded Context Snapshot ${result.id}.`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(ctx, `Context failed: ${errMsg(error)}`, "error");
			}
		},
	});

	pi.registerCommand("tako-confirm-context", {
		description:
			"Confirm one exact Context Snapshot: /tako-confirm-context SNAPSHOT HASH",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			const [snapshotId, observationHash] = args.trim().split(/\s+/);
			if (
				!active ||
				!snapshotId ||
				!/^[0-9a-f]{64}$/.test(observationHash ?? "")
			) {
				return note(ctx, "Usage: /tako-confirm-context SNAPSHOT HASH", "error");
			}
			try {
				const result = await conn.confirmAgenticDeliveryContext({
					runId: active.runId,
					sessionId: active.serverSessionId,
					snapshotId,
					observationHash,
					expectedVersion: active.versionNumber,
					idempotencyKey: `context-confirm:${active.runId}:${randomUUID()}`,
				});
				saveActiveAgenticRun({
					...active,
					versionNumber: result.run_version,
					updatedAt: new Date().toISOString(),
				});
				note(
					ctx,
					`Context ${result.status}. Run /tako-resume to re-collect the pinned documents and execute the server-owned resume command.`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(ctx, `Context confirmation failed: ${errMsg(error)}`, "error");
			}
		},
	});

	pi.registerCommand("tako-plan", {
		description: "Submit a snapshot-bound plan: /tako-plan SNAPSHOT MARKDOWN",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			const separator = args.trim().indexOf(" ");
			const snapshotId = separator > 0 ? args.trim().slice(0, separator) : "";
			const markdown =
				separator > 0
					? args
							.trim()
							.slice(separator + 1)
							.trim()
					: "";
			if (!active || !snapshotId || !markdown) {
				return note(ctx, "Usage: /tako-plan SNAPSHOT MARKDOWN", "error");
			}
			try {
				const result = await conn.proposeAgenticDeliveryPlan({
					runId: active.runId,
					sessionId: active.serverSessionId,
					contextSnapshotId: snapshotId,
					expectedVersion: active.versionNumber,
					idempotencyKey: `plan:${active.runId}:${randomUUID()}`,
					title: `${active.taskKey} implementation plan`,
					markdown,
				});
				saveActiveAgenticRun({
					...active,
					status: result.run_status,
					executorPhase: result.executor_phase,
					versionNumber: result.version,
					updatedAt: new Date().toISOString(),
				});
				const reviewUrl = new URL(result.review_url, c.serverUrl).toString();
				const runUrl = new URL(result.run_url, c.serverUrl).toString();
				const artifactUrl = new URL(
					result.artifact_url,
					c.serverUrl,
				).toString();
				const configurationUrl = new URL(
					result.configuration_url,
					c.serverUrl,
				).toString();
				note(
					ctx,
					`Plan submitted to the Review queue: ${reviewUrl}\nRun: ${runUrl}\nArtifact: ${artifactUrl}\nPinned configuration: ${configurationUrl}\nResume only after a decision with ${result.next_command}.`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Plan proposal failed: ${errMsg(error)} Local state was preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-resume-review", {
		description:
			"Resume after a Review queue decision: /tako-resume-review REQUEST",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
			const approvalRequestId = args.trim();
			if (!active || !approvalRequestId) {
				return note(ctx, "Usage: /tako-resume-review REQUEST", "error");
			}
			try {
				const result = await conn.resumeAgenticDeliveryReview({
					runId: active.runId,
					sessionId: active.serverSessionId,
					approvalRequestId,
					expectedVersion: active.versionNumber,
					idempotencyKey: `review-resume:${active.runId}:${randomUUID()}`,
				});
				saveActiveAgenticRun({
					...active,
					status: result.status,
					executorPhase: result.executor_phase,
					versionNumber: result.version,
					updatedAt: new Date().toISOString(),
				});
				note(
					ctx,
					`Review decision revalidated. ${active.taskKey} resumed in ${result.executor_phase}.`,
				);
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, active, error)) return;
				note(
					ctx,
					`Review resume failed: ${errMsg(error)} Local state was preserved.`,
					"error",
				);
			}
		},
	});

	pi.registerCommand("tako-resume", {
		description: "Explicitly resume an Agentic Context confirmation",
		handler: async (args, ctx) => {
			const c = currentConfig(ctx);
			const conn = ensure(ctx);
			if (!c || !conn) return;
			const agentic = loadActiveAgenticRun(
				undefined,
				c.orgId,
				piSessionId(ctx),
			);
			if (!agentic) {
				return note(
					ctx,
					"No Agentic Delivery Run is active in this Pi session.",
					"error",
				);
			}
			try {
				let resumeArgs = args.trim();
				let expectedVersion = agentic.versionNumber;
				if (!resumeArgs) {
					const status = await conn.getAgenticDeliveryStatus(
						piSessionId(ctx),
						agentic.runId,
					);
					if (typeof status.version === "number")
						expectedVersion = status.version;
					const durableCommand = String(status.next_command ?? "");
					if (!durableCommand.startsWith("/tako-resume ")) {
						throw new Error(
							"The durable Run does not currently own an executable Context resume command",
						);
					}
					resumeArgs = durableCommand.slice("/tako-resume ".length);
				}
				const parts = resumeArgs.split(/\s+/);
				const [snapshotId, observationHash, stepInstanceKey] = parts;
				if (
					parts.length !== 3 ||
					!snapshotId ||
					!/^[0-9a-f]{64}$/.test(observationHash ?? "") ||
					!stepInstanceKey
				) {
					throw new Error(
						"Usage: /tako-resume (automatic) or /tako-resume SNAPSHOT HASH NODE",
					);
				}
				const local = await collectGovernedContext(
					conn,
					agentic,
					stepInstanceKey,
				);
				const result = await conn.resumeAgenticDeliveryContext({
					runId: agentic.runId,
					sessionId: agentic.serverSessionId,
					snapshotId,
					observationHash,
					expectedVersion,
					idempotencyKey: `context-resume:${agentic.runId}:${randomUUID()}`,
					observations: local.observations,
				});
				if (local.documents.length) {
					pi.sendUserMessage(formatLocalContextForInjection(local), {
						deliverAs: "followUp",
					});
				}
				if ("context_pack_id" in result) {
					saveActiveAgenticRun({
						...agentic,
						versionNumber: result.run_version,
						updatedAt: new Date().toISOString(),
					});
					note(
						ctx,
						`Context drift created Snapshot ${result.id}; confirm with /tako-confirm-context ${result.id} ${result.observation_hash} before resuming.`,
						"warning",
					);
				} else {
					saveActiveAgenticRun({
						...agentic,
						status: result.run_status,
						executorPhase: result.executor_phase,
						versionNumber: result.run_version,
						updatedAt: new Date().toISOString(),
					});
					note(
						ctx,
						`Resumed ${agentic.taskKey} after exact Context revalidation.`,
					);
				}
			} catch (error) {
				if (observeAgenticFeatureDisable(ctx, agentic, error)) return;
				note(
					ctx,
					`Agentic resume failed: ${errMsg(error)} Local state was preserved.`,
					"error",
				);
			}
		},
	});

	pi.on(
		"tool_call",
		(
			event: ToolCallEvent,
			ctx: ExtensionContext,
		): ToolCallEventResult | void => {
			const c = cfg ?? (cfg = loadConfig());
			if (!c) return;
			const sessionId = piSessionId(ctx);
			const active = loadActiveAgenticRun(undefined, c.orgId, sessionId);
			if (!active) return;
			if (
				active.featureDisabled ||
				active?.reauthorizationRequired ||
				active?.status === "cancellation_requested" ||
				(active && TERMINAL_AGENTIC_STATUSES.has(active.status))
			) {
				const reason = active.featureDisabled
					? "Agentic Delivery is disabled; execution tool calls are blocked until /tako-status confirms re-enable."
					: active.reauthorizationRequired
						? "This replacement key is not authorized for the retained session; tool calls are blocked until /tako-reconnect."
						: active.status === "cancellation_requested"
							? "Cancellation was observed; execution tool calls are blocked until /tako-cancel-ack."
							: "This Agentic Delivery Run is terminal; execution tool calls are blocked until /tako-cleanup.";
				note(ctx, reason, "warning");
				return { block: true, reason };
			}
			if (active) {
				const now = new Date().toISOString();
				saveActiveAgenticRun({
					...active,
					lastActivityAt: now,
					updatedAt: now,
				});
			}
			const projectSync = active
				? loadProjectAgentSync(undefined, c.orgId, active.projectId)
				: null;
			const verifiedRoots = active?.worktrees
				.filter((worktree) => worktree.lifecycle === "verified")
				.map((worktree) => worktree.worktreeRoot);
			const decision = evaluateToolCall(event.toolName, event.input, {
				repoRoot: verifiedRoots?.[0] ?? c.repoRoot,
				repoRoots: verifiedRoots?.length ? verifiedRoots : undefined,
				protectedPaths: projectSync?.capabilityEnvelope.protected_paths,
				protectedBranches: c.protectedBranches,
			});
			if (!decision.allow) {
				note(ctx, decision.reason ?? "Blocked by Takonaut policy.", "warning");
				return { block: true, reason: decision.reason };
			}
		},
	);

	pi.on("session_start", async (_event, ctx) => {
		rememberRegistry(ctx);
		rememberModel(ctx.model as { provider: string; id: string } | undefined);
		reporter.reset();
		if (ctx.hasUI) updates.start(() => renderUpdateIndicator(ctx));
		let c: TakonautConfig | null;
		try {
			c = cfg ?? (cfg = loadConfig());
		} catch (error) {
			// Never crash Pi startup on bad config; show the login panel instead.
			reporter.diagnostics.record("connection", error);
			if (ctx.hasUI)
				ctx.ui.notify?.(
					`Tako Bridge: ${error instanceof Error ? error.message : String(error)}`,
					"warning",
				);
			c = null;
		}
		if (hasPartialEnvironmentCredentials() && ctx.hasUI)
			ctx.ui.notify?.(PARTIAL_ENV_CREDENTIALS_WARNING, "warning");
		if (!c) {
			if (ctx.mode === "tui" && ctx.ui?.setWidget) {
				if (loadPanelSettings().visible) {
					ctx.ui.setWidget("tako-bridge-panel", (_tui, theme) =>
						createBridgePanelLoginWidget(
							theme,
							updates.snapshot().availableVersion,
						),
					);
				} else ctx.ui.setWidget("tako-bridge-panel", undefined);
			}
			return;
		}
		if (!client) client = new TakonautClient(c);
		const startupGeneration = connectionGeneration;
		const startupClient = client;
		const panelSettings = loadPanelSettings(c.configPath);
		startPanelRefresh(ctx, c, panelSettings);
		await refreshPanel(ctx, c, panelSettings);
		if (
			startupGeneration !== connectionGeneration ||
			client !== startupClient
		) {
			return;
		}
		try {
			const verifiedTools = await startupClient.listTools();
			const preparedCatalog = await toolCatalog.prepare(
				startupClient,
				verifiedTools,
			);
			if (
				startupGeneration !== connectionGeneration ||
				client !== startupClient
			) {
				return;
			}
			toolCatalog.activate(preparedCatalog);
		} catch {
			if (
				startupGeneration !== connectionGeneration ||
				client !== startupClient
			) {
				return;
			}
			toolCatalog.clear();
			note(
				ctx,
				"Takonaut connected, but its authorized MCP catalog could not be refreshed.",
				"warning",
			);
		}
		const active = loadActiveAgenticRun(undefined, c.orgId, piSessionId(ctx));
		workLink.reset();
		agentMetrics.reset();
		void autoLinkWork(ctx, c, startupClient, active?.taskKey ?? null).catch(
			() => reporter.diagnostics.record("connection"),
		);
		if (!active) return;
		note(
			ctx,
			`Recovered ${active.taskKey} (${active.executorPhase}). Run /tako-status.`,
		);
		if (
			!active.featureDisabled &&
			!active.reauthorizationRequired &&
			active.status !== "cancellation_requested" &&
			!TERMINAL_AGENTIC_STATUSES.has(active.status)
		) {
			startTelemetry(ctx, c, active);
		}
	});

	pi.on("session_shutdown", async (_event, ctx) => {
		updates.stop();
		reporter.reset();
		connectionGeneration += 1;
		connectionSuppressed = true;
		clearGrillReviewer();
		stopPanel();
		ctx.ui?.setWidget?.("tako-bridge-panel", undefined);
		stopAgentTelemetry();
		toolCatalog.clear();
		const previousClient = client;
		try {
			await workLink.end(previousClient, piSessionId(ctx), "shutdown");
		} catch {
			// The server closes stale links on the next link from this session.
		}
		client = null;
		cfg = null;
		if (previousClient) await previousClient.close();
	});
	// An agent turn ending is not proof that code is committed, pushed, tested, or
	// represented by an open PR. Submission is therefore explicit and recoverable.
}

function asExpectedRepo(repo: GitHubRepositoryContext) {
	return {
		owner: repo.owner,
		name: repo.name,
		defaultBranch: repo.defaultBranch,
	};
}

async function verifyRepository(
	runner: CommandRunner,
	cfg: TakonautConfig,
	context: BridgeTaskContext,
) {
	const expected = asExpectedRepo(context.project.githubRepository);
	const existing =
		cfg.projectRepos[projectRepoMappingKey(cfg.orgId, context.project.id)];
	if (existing && existing.projectId !== context.project.id) {
		throw new Error(
			"The saved repository mapping belongs to a different Takonaut Project.",
		);
	}
	const preflight = await runGitHubPreflight(
		runner,
		cfg.repoRoot,
		expected,
		cfg.protectedBranches,
		process.cwd(),
	);
	if (
		existing &&
		(existing.repoRoot !== preflight.repoRoot ||
			existing.remoteFingerprint !== preflight.remoteFingerprint)
	) {
		throw new Error(
			"The current checkout does not match the saved Takonaut Project repository mapping.",
		);
	}
	return preflight;
}

const STARTABILITY_REASON_MESSAGES: Record<string, string> = {
	not_assigned: "This work item is not assigned to you.",
	archived: "This work item is archived.",
	terminal_stage: "This work item is already in a terminal Stage.",
	missing_bridge_run_permission:
		"You do not have Bridge access for this Project.",
	project_agent_setup_required: "Project Agent Setup is not published.",
	project_agent_playbook_required: "Default Playbook is not published.",
	active_run_exists:
		"This work item already has an active Tako Bridge run. Reconcile it first.",
};

function formatStartabilityReasons(reasons: string[]): string {
	return (
		reasons
			.map((reason) => STARTABILITY_REASON_MESSAGES[reason] ?? reason)
			.join(" ") || "This work item cannot be started."
	);
}

function startabilityMessage(context: BridgeTaskContext): string {
	return formatStartabilityReasons(context.startability.reasons);
}

function buildStandupConversation(entries: unknown[]): string {
	const sections: string[] = [];
	for (const entry of entries) {
		if (!entry || typeof entry !== "object") continue;
		const message = (entry as { type?: string; message?: any }).message;
		if ((entry as { type?: string }).type !== "message" || !message) continue;
		if (message.role !== "user" && message.role !== "assistant") continue;
		const parts = Array.isArray(message.content) ? message.content : [];
		const text = parts
			.filter(
				(part: any) => part?.type === "text" && typeof part.text === "string",
			)
			.map((part: any) => part.text)
			.join("\n")
			.trim();
		if (text)
			sections.push(
				`${message.role === "user" ? "User" : "Assistant"}: ${text}`,
			);
		for (const part of parts) {
			if (part?.type === "toolCall" && typeof part.name === "string") {
				sections.push(
					`Tool: ${part.name} ${JSON.stringify(part.arguments ?? {})}`,
				);
			}
		}
	}
	return sections.join("\n\n").slice(-40_000);
}

function buildStandupDraftPrompt(
	projectKey: string,
	conversation: string,
	git: { log: string; status: string; diff: string },
): string {
	return [
		`Draft a concise daily Standup for project ${projectKey}.`,
		"Use only evidence below. Do not invent completed work or blockers.",
		"Return only JSON with string keys yesterday, today, blockers, and other.",
		"Keep each section under 2,000 characters.",
		"",
		"<pi-session>",
		conversation || "No conversation evidence.",
		"</pi-session>",
		"<git-log>",
		git.log,
		"</git-log>",
		"<git-status>",
		git.status,
		"</git-status>",
		"<git-diff-stat>",
		git.diff,
		"</git-diff-stat>",
	].join("\n");
}

function parseStandupSections(value: string): Record<string, string> {
	const match = value.match(/\{[\s\S]*\}/);
	if (!match) throw new Error("expected JSON object");
	let parsed: Record<string, unknown>;
	try {
		parsed = JSON.parse(match[0]) as Record<string, unknown>;
	} catch {
		throw new Error("expected valid JSON");
	}
	const keys = ["yesterday", "today", "blockers", "other"];
	if (
		Object.keys(parsed).some((key) => !keys.includes(key)) ||
		keys.some((key) => typeof parsed[key] !== "string")
	) {
		throw new Error("expected yesterday, today, blockers, and other strings");
	}
	return Object.fromEntries(
		keys.map((key) => [key, String(parsed[key]).trim().slice(0, 6_000)]),
	);
}

async function execute(
	pi: ExtensionAPI,
	command: string,
	args: string[],
	options?: CommandOptions,
): Promise<CommandResult> {
	try {
		return fromPiExecResult(await pi.exec(command, args, options));
	} catch (error: any) {
		return {
			stdout: error?.stdout ?? "",
			stderr: error?.stderr ?? error?.message ?? String(error),
			exitCode: Number.isInteger(error?.exitCode)
				? error.exitCode
				: Number.isInteger(error?.code)
					? error.code
					: 1,
			timedOut:
				error?.killed === true ||
				error?.code === "ETIMEDOUT" ||
				error?.name === "AbortError",
		};
	}
}

function splitCommandLine(value: string): string[] {
	const result: string[] = [];
	const pattern = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^']*)'|([^\s]+)/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(value)))
		result.push((match[1] ?? match[2] ?? match[3]).replace(/\\"/g, '"'));
	return result;
}

function boundedSummary(result: CommandResult): string {
	const text = (
		result.stdout ||
		result.stderr ||
		`exit ${result.exitCode}`
	).trim();
	return redactSensitiveValues(text).slice(-2_000);
}

function displayNote(
	ctx: ExtensionContext,
	message: string,
	kind: "info" | "warning" | "error" = "info",
): void {
	if (ctx.ui?.notify) ctx.ui.notify(message, kind);
	else if (kind === "error") console.error(`[takonaut] ${message}`);
	else console.log(`[takonaut] ${message}`);
}

function errMsg(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
