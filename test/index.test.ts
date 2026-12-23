import { visibleWidth } from "@earendil-works/pi-tui";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BRIDGE_VERSION } from "../src/version.js";

const taskContext = {
	task: {
		id: "task-1",
		key: "PAY-142",
		levelName: "Task",
		title: "Handle expired sessions",
		description: "Reject expired device codes.",
		acceptanceCriteria: ["Return 400", "Create no key"],
		assigneeId: "user-1",
		archived: false,
	},
	project: {
		id: "project-1",
		key: "PAY",
		name: "Payments",
		githubRepository: {
			owner: "cureocity",
			name: "payments",
			defaultBranch: "main",
			remoteFingerprint: "github.com/cureocity/payments",
		},
	},
	deliveryFlow: {
		stageId: "stage-1",
		stageName: "Ready",
		exitGates: [],
	},
	run: null,
	startability: { startable: true, reasons: [] },
};

const mocks = vi.hoisted(() => ({
	calls: [] as string[],
	config: {
		serverUrl: "https://takonaut.test/mcp/",
		apiKey: "device-secret",
		orgId: "org-123",
		repoRoot: "/work/repo",
		protectedBranches: ["main"],
		projectRepos: {},
		credentialSource: "secure file",
		configPath: "/home/dev/.takonaut/bridge.json",
		credentialPath: "/home/dev/.takonaut/credentials.json",
	} as Record<string, unknown> | null,
	close: vi.fn(),
	listTools: vi.fn(),
	callTool: vi.fn(),
	listStartableTasks: vi.fn(),
	linkWorkSession: vi.fn(async (input: any) => ({
		work_session_id: "ws-1",
		task_key: input.taskKey ?? null,
		task_title: input.taskKey ? "Linked Task" : null,
		no_task_reason: input.noTaskReason ?? null,
		moved_to: null,
		warnings: [],
		started_at: "2026-10-27T00:00:00Z",
	})),
	heartbeatWorkSession: vi.fn(async () => ({})),
	endWorkSession: vi.fn(async () => ({})),
	getBridgeWorkPolicy: vi.fn(async () => ({ work_link_mode: "nudge" })),
	searchCapabilities: vi.fn(),
	readCapability: vi.fn(),
	prepareAction: vi.fn(),
	executeAction: vi.fn(),
	createBridgeStandupDraft: vi.fn(),
	getBridgeStandupStatus: vi.fn(),
	panelSettings: {
		visible: true,
		showRun: true,
		showTasks: true,
		showStandup: true,
		debug: false,
		taskLimit: 3 as 1 | 3 | 5 | 10,
		taskFilter: "all" as import("../src/panel-tasks.js").PanelTaskFilter,
		refreshSeconds: 30 as 0 | 15 | 30 | 60,
		standupProjectKey: undefined as string | undefined,
	},
	savePanelSettings: vi.fn(),
	saveConfig: vi.fn(),
	clearActiveCredential: vi.fn(),
	runDeviceLogin: vi.fn(),
	removeExactTakonautMcpEntry: vi.fn(),
	getBridgeTaskContext: vi.fn(),
	startAgenticDelivery: vi.fn(),
	activateAgenticDelivery: vi.fn(),
	getAgenticDeliveryStatus: vi.fn(),
	reauthorizeAgenticDeliverySession: vi.fn(),
	acknowledgeAgenticDeliveryCancellation: vi.fn(),
	recordAgenticDeliveryCleanup: vi.fn(),
	uploadAgenticDeliveryDiagnostic: vi.fn(),
	readAndPrepareDiagnostic: vi.fn(),
	updateAgenticDeliveryStep: vi.fn(),
	answerAgenticDeliveryStep: vi.fn(),
	retryAgenticDeliveryStep: vi.fn(),
	recordAgenticDeliveryGraphRoute: vi.fn(),
	resolveAgenticDeliveryHumanGate: vi.fn(),
	getAgenticDeliveryContextContract: vi.fn(),
	recordAgenticDeliveryContext: vi.fn(),
	confirmAgenticDeliveryContext: vi.fn(),
	resumeAgenticDeliveryContext: vi.fn(),
	proposeAgenticDeliveryPlan: vi.fn(),
	resumeAgenticDeliveryReview: vi.fn(),
	proposeAgenticDeliveryCompletion: vi.fn(),
	finalizeAgenticDeliveryCompletion: vi.fn(),
	reportAgentTelemetry: vi.fn(),
	runGitHubPreflight: vi.fn(),
	collectAgenticWorkspaceCompletionEvidence: vi.fn(),
	collectLocalContext: vi.fn(),
	saveProjectRepoMapping: vi.fn(),
	storedAgenticRun: null as any,
	storedProjectSync: null as any,
	verifyAgenticManifest: vi.fn(),
	capabilityExpansionRequired: vi.fn(() => true),
	provisionAgenticWorktrees: vi.fn(),
	cleanupAgenticWorktree: vi.fn(),
	verifyAgenticRepositoryRoot: vi.fn(),
	saveProjectAgentSync: vi.fn((state: any) => {
		mocks.storedProjectSync = state;
	}),
	loadProjectAgentSync: vi.fn(() => mocks.storedProjectSync),
	saveActiveAgenticRun: vi.fn((run: any) => {
		mocks.storedAgenticRun = run;
	}),
	loadActiveAgenticRun: vi.fn(() => mocks.storedAgenticRun),
	clearActiveAgenticRun: vi.fn(() => {
		mocks.storedAgenticRun = null;
	}),
	getOrCreatePiClientId: vi.fn(() => "client-1"),
	startUpdates: vi.fn((_changed: () => void) => undefined),
	stopUpdates: vi.fn(),
	checkUpdates: vi.fn(async () => undefined),
	setUpdatesEnabled: vi.fn(),
	updateSnapshot: {
		enabled: true,
		release: null,
		availableVersion: undefined as string | undefined,
		checkedAt: null,
		stale: false,
		unavailable: false,
	},
	stopTelemetry: vi.fn(),
	startAgentTelemetryReporter: vi.fn((_options: any) => mocks.stopTelemetry),
}));

vi.mock("../src/updates.js", async (importOriginal) => ({
	...(await importOriginal<typeof import("../src/updates.js")>()),
	BridgeUpdates: class {
		epoch = 0;
		installedVersion = "0.4.20";
		start = mocks.startUpdates;
		stop = mocks.stopUpdates;
		check = mocks.checkUpdates;
		setEnabled = mocks.setUpdatesEnabled;
		snapshot = () => mocks.updateSnapshot;
	},
}));

vi.mock("../src/config", () => ({
	loadConfig: () => mocks.config,
	saveConfig: mocks.saveConfig,
	clearActiveCredential: mocks.clearActiveCredential,
	loadPanelSettings: () => mocks.panelSettings,
	hasPartialEnvironmentCredentials: () => false,
	PARTIAL_ENV_CREDENTIALS_WARNING: "partial env",
	savePanelSettings: mocks.savePanelSettings,
	projectRepoMappingKey: (orgId: string, projectId: string) =>
		`${orgId}:${projectId}`,
	saveProjectRepoMapping: mocks.saveProjectRepoMapping,
}));

vi.mock("../src/client", () => ({
	isDeviceKeyRejected: (error: unknown) =>
		error instanceof Error &&
		[401, 403].includes((error as { code?: number }).code ?? 0),
	TakonautClient: class {
		close = mocks.close;
		listTools = mocks.listTools;
		callTool = mocks.callTool;
		listStartableTasks = mocks.listStartableTasks;
		linkWorkSession = mocks.linkWorkSession;
		heartbeatWorkSession = mocks.heartbeatWorkSession;
		endWorkSession = mocks.endWorkSession;
		getBridgeWorkPolicy = mocks.getBridgeWorkPolicy;
		searchCapabilities = mocks.searchCapabilities;
		readCapability = mocks.readCapability;
		prepareAction = mocks.prepareAction;
		executeAction = mocks.executeAction;
		createBridgeStandupDraft = mocks.createBridgeStandupDraft;
		getBridgeStandupStatus = mocks.getBridgeStandupStatus;
		getBridgeTaskContext = mocks.getBridgeTaskContext;
		startAgenticDelivery = mocks.startAgenticDelivery;
		activateAgenticDelivery = mocks.activateAgenticDelivery;
		getAgenticDeliveryStatus = mocks.getAgenticDeliveryStatus;
		reauthorizeAgenticDeliverySession = mocks.reauthorizeAgenticDeliverySession;
		acknowledgeAgenticDeliveryCancellation =
			mocks.acknowledgeAgenticDeliveryCancellation;
		recordAgenticDeliveryCleanup = mocks.recordAgenticDeliveryCleanup;
		uploadAgenticDeliveryDiagnostic = mocks.uploadAgenticDeliveryDiagnostic;
		updateAgenticDeliveryStep = mocks.updateAgenticDeliveryStep;
		answerAgenticDeliveryStep = mocks.answerAgenticDeliveryStep;
		retryAgenticDeliveryStep = mocks.retryAgenticDeliveryStep;
		recordAgenticDeliveryGraphRoute = mocks.recordAgenticDeliveryGraphRoute;
		resolveAgenticDeliveryHumanGate = mocks.resolveAgenticDeliveryHumanGate;
		getAgenticDeliveryContextContract = mocks.getAgenticDeliveryContextContract;
		recordAgenticDeliveryContext = mocks.recordAgenticDeliveryContext;
		confirmAgenticDeliveryContext = mocks.confirmAgenticDeliveryContext;
		resumeAgenticDeliveryContext = mocks.resumeAgenticDeliveryContext;
		proposeAgenticDeliveryPlan = mocks.proposeAgenticDeliveryPlan;
		resumeAgenticDeliveryReview = mocks.resumeAgenticDeliveryReview;
		proposeAgenticDeliveryCompletion = mocks.proposeAgenticDeliveryCompletion;
		finalizeAgenticDeliveryCompletion = mocks.finalizeAgenticDeliveryCompletion;
		reportAgentTelemetry = mocks.reportAgentTelemetry;
	},
}));

vi.mock("../src/device", () => ({
	runDeviceLogin: mocks.runDeviceLogin,
}));

vi.mock("../src/mcp-config-cleanup", () => ({
	removeExactTakonautMcpEntry: mocks.removeExactTakonautMcpEntry,
}));

vi.mock("../src/context", () => ({
	collectLocalContext: mocks.collectLocalContext,
	formatLocalContextForInjection: (result: any) =>
		`LOCAL CONTEXT\n${result.documents.map((item: any) => item.content).join("\n")}`,
}));

vi.mock("../src/git", () => ({
	runGitHubPreflight: mocks.runGitHubPreflight,
	normalizeGitHubRemote: (remote: string) =>
		remote.trim().replace(/^git@github\.com:|^https:\/\/github\.com\//, "github.com/").replace(/\.git$/, ""),
	collectAgenticWorkspaceCompletionEvidence:
		mocks.collectAgenticWorkspaceCompletionEvidence,
	fromPiExecResult: (result: any) => ({
		stdout: result.stdout ?? "",
		stderr: result.stderr ?? "",
		exitCode: result.exitCode ?? result.code ?? 0,
	}),
}));

// Keep link memory in this process; never write the developer's ~/.takonaut.
vi.mock("../src/work-link", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../src/work-link")>();
	return {
		...actual,
		loadRecentLinks: () => ({}),
		saveRecentLink: () => undefined,
		loadStagePreferences: () => ({}),
		saveStagePreference: () => undefined,
	};
});

vi.mock("../src/state", () => ({
	saveActiveAgenticRun: mocks.saveActiveAgenticRun,
	loadActiveAgenticRun: mocks.loadActiveAgenticRun,
	clearActiveAgenticRun: mocks.clearActiveAgenticRun,
	getOrCreatePiClientId: mocks.getOrCreatePiClientId,
	loadProjectAgentSync: mocks.loadProjectAgentSync,
	saveProjectAgentSync: mocks.saveProjectAgentSync,
}));

vi.mock("../src/manifest", () => ({
	verifyAgenticManifest: mocks.verifyAgenticManifest,
	capabilityExpansionRequired: mocks.capabilityExpansionRequired,
	reconcileTrustedSigningKeys: (keys: unknown[]) => keys,
	hashCanonicalJson: () => "b".repeat(64),
}));

vi.mock("../src/workspaces", () => ({
	provisionAgenticWorktrees: mocks.provisionAgenticWorktrees,
	cleanupAgenticWorktree: mocks.cleanupAgenticWorktree,
	verifyAgenticRepositoryRoot: mocks.verifyAgenticRepositoryRoot,
}));

vi.mock("../src/diagnostics", () => ({
	readAndPrepareDiagnostic: mocks.readAndPrepareDiagnostic,
}));

vi.mock("../src/telemetry", () => ({
	AGENT_TELEMETRY_TIMEOUT_MS: 10_000,
	startAgentTelemetryReporter: mocks.startAgentTelemetryReporter,
	isFeatureDisabledError: (error: unknown) =>
		String(error).includes("feature_disabled:agent_profiles_v2"),
}));

import takonautExtension from "../src/index";

type Handler = (args: any, ctx: any) => Promise<void> | void;

function parseJsonRecord(value: string): Record<string, any> {
	try {
		return JSON.parse(value);
	} catch (error) {
		throw new Error(`Expected JSON tool result: ${String(error)}`);
	}
}

function commandContext(notify = vi.fn()) {
	return {
		hasUI: true,
		ui: {
			notify,
			setWidget: vi.fn(),
			custom: vi.fn(
				async (_factory?: any, _options?: any): Promise<any> => null,
			),
			select: vi.fn(async (): Promise<string | undefined> => undefined),
			confirm: vi.fn(async (_title: string, _message: string) => true),
			editor: vi.fn(
				async (_title: string, value: string): Promise<string | undefined> =>
					value,
			),
			input: vi.fn(
				async (
					_title: string,
					_placeholder?: string,
				): Promise<string | undefined> => undefined,
			),
		},
		sessionManager: { getSessionId: () => "pi-session-1" },
		reload: vi.fn(async () => undefined),
	};
}

describe("Takonaut Pi Agentic Delivery lifecycle", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.unstubAllEnvs();
		mocks.updateSnapshot.availableVersion = undefined;
		mocks.calls.length = 0;
		mocks.config = {
			serverUrl: "https://takonaut.test/mcp/",
			apiKey: "device-secret",
			orgId: "org-123",
			repoRoot: "/work/repo",
			protectedBranches: ["main"],
			projectRepos: {},
			credentialSource: "secure file",
			configPath: "/home/dev/.takonaut/bridge.json",
			credentialPath: "/home/dev/.takonaut/credentials.json",
		};
		mocks.storedAgenticRun = null;
		mocks.storedProjectSync = null;
		mocks.panelSettings = {
			visible: true,
			showRun: true,
			showTasks: true,
			showStandup: true,
			debug: false,
			taskLimit: 3,
			taskFilter: "all",
			refreshSeconds: 30,
			standupProjectKey: undefined,
		};
		mocks.savePanelSettings.mockImplementation((settings) => {
			mocks.panelSettings = { ...settings };
		});
		mocks.saveConfig.mockImplementation((result) => {
			mocks.config = {
				...result,
				repoRoot: "/work/repo",
				protectedBranches: ["main"],
				projectRepos: {},
				credentialSource: "secure file",
				configPath: "/home/dev/.takonaut/bridge.json",
				credentialPath: "/home/dev/.takonaut/credentials.json",
			};
			return mocks.config;
		});
		mocks.runDeviceLogin.mockResolvedValue({
			serverUrl: "https://takonaut.test/mcp/",
			apiKey: "replacement-secret",
			orgId: "org-456",
		});
		mocks.removeExactTakonautMcpEntry.mockReturnValue("absent");
		mocks.clearActiveCredential.mockReturnValue(true);
		mocks.listTools.mockResolvedValue([]);
		mocks.callTool.mockResolvedValue({});
		mocks.listStartableTasks.mockResolvedValue({ tasks: [] });
		mocks.getBridgeStandupStatus.mockResolvedValue({
			project_key: "PAY",
			status: "pending",
			submitted_at: null,
		});
		mocks.createBridgeStandupDraft.mockResolvedValue({
			draft_url: "/projects/PAY/standup?bridge_draft=token-1",
			expires_at: "2026-09-03T18:00:00+00:00",
		});
		mocks.getBridgeTaskContext.mockImplementation(async () => {
			mocks.calls.push("context");
			return taskContext;
		});
		mocks.verifyAgenticRepositoryRoot.mockImplementation(
			async (_run, root) => root,
		);
		mocks.runGitHubPreflight.mockImplementation(async () => {
			mocks.calls.push("preflight");
			return {
				repoRoot: "/work/repo",
				remoteFingerprint: "github.com/cureocity/payments",
				branch: "pay-142-expired",
				defaultBranch: "main",
				baseSha: "b".repeat(40),
			};
		});
		mocks.startAgenticDelivery.mockImplementation(async () => {
			mocks.calls.push("agentic-start");
			return {
				run_id: "run-1",
				session_id: "server-session-1",
				intent_id: "intent-1",
				task_id: "task-1",
				task_key: "PAY-142",
				project_id: "project-1",
				status: "provisioning",
				executor_phase: "provisioning",
				version: 1,
				telemetry_sequence: 7,
				created: true,
				manifest: { key_id: "key-1", payload: { revision_id: "rev-1" } },
				manifest_revision: 1,
				manifest_hash: "a".repeat(64),
				capability_envelope: {
					workspace_scopes: [],
					allowed_tools: [],
					allowed_model_policies: [],
					executable_step_types: [],
					protected_paths: [],
				},
				workspaces: [
					{
						workspace_key: "api",
						github_repo_id: "repo-1",
						repository_fingerprint: "github:123:cureocity/payments",
						configured_base_ref: "main",
						override_base_ref: null,
						override_reason: null,
						resolved_base_sha: "a".repeat(40),
						branch_name: "tako/pay-142-12345678",
					},
				],
				signing_keys: [
					{
						key_id: "key-1",
						algorithm: "Ed25519",
						public_key_b64: "c".repeat(44),
						status: "active",
						valid_from: "2026-01-01T00:00:00Z",
						valid_until: null,
					},
				],
				next_command: "/tako-status PAY-142",
			};
		});
		mocks.verifyAgenticManifest.mockImplementation(() => {
			mocks.calls.push("verify-manifest");
			return {
				revision: 1,
				contentHash: "a".repeat(64),
				envelopeHash: "b".repeat(64),
				keyId: "key-1",
				manifest: {},
			};
		});
		mocks.provisionAgenticWorktrees.mockImplementation(async () => {
			mocks.calls.push("provision");
			return [
				{
					workspaceKey: "api",
					repositoryFingerprint: "github:123:cureocity/payments",
					configuredBaseRef: "main",
					overrideBaseRef: null,
					repoRoot: "/work/repo",
					worktreeRoot: "/managed/api",
					relativeWorktreePath: "project-1/run-1/api",
					branchName: "tako/pay-142-12345678",
					baseSha: "a".repeat(40),
					initialHeadSha: "a".repeat(40),
					effectiveConfigHash: "b".repeat(64),
					lifecycle: "verified",
				},
			];
		});
		mocks.activateAgenticDelivery.mockImplementation(async () => {
			mocks.calls.push("activate");
			return {
				run_id: "run-1",
				status: "active",
				executor_phase: "gathering_context",
				version: 2,
				activated: true,
				blocker_code: null,
				blocker: null,
				unmet_exit_gates: [],
				next_command: "/tako-status PAY-142",
			};
		});
		mocks.updateAgenticDeliveryStep.mockResolvedValue({
			run_status: "active",
			executor_phase: "edit",
			run_version: 3,
			status: "completed",
			attempt_number: 1,
		});
		mocks.retryAgenticDeliveryStep.mockResolvedValue({
			run_status: "active",
			executor_phase: "inspect",
			run_version: 4,
			status: "running",
			attempt_number: 2,
		});
		mocks.recordAgenticDeliveryGraphRoute.mockResolvedValue({
			run_status: "active",
			executor_phase: "test",
			run_version: 11,
			status: "resolved",
			attempt_number: 1,
		});
		mocks.resolveAgenticDeliveryHumanGate.mockResolvedValue({
			run_status: "active",
			executor_phase: "edit",
			run_version: 12,
			status: "human_gate",
			attempt_number: 1,
		});
		mocks.getAgenticDeliveryContextContract.mockResolvedValue({
			run_id: "run-1",
			step_instance_key: "inspect",
			byte_budget: 4096,
			sources: [],
		});
		mocks.collectLocalContext.mockResolvedValue({
			observations: [],
			documents: [{ content: "local guide" }],
			totalBytes: 11,
		});
		mocks.recordAgenticDeliveryContext.mockResolvedValue({
			id: "snapshot-1",
			status: "requires_confirmation",
			observation_hash: "a".repeat(64),
			run_version: 13,
		});
		mocks.confirmAgenticDeliveryContext.mockResolvedValue({
			status: "confirmed",
			run_version: 5,
		});
		mocks.resumeAgenticDeliveryContext.mockResolvedValue({
			run_status: "active",
			executor_phase: "inspect",
			run_version: 6,
		});
		mocks.proposeAgenticDeliveryPlan.mockResolvedValue({
			approval_request_id: "review-1",
			artifact_id: "artifact-1",
			status: "pending",
			run_status: "waiting",
			executor_phase: "awaiting_plan_review",
			version: 7,
			evidence_hash: "a".repeat(64),
			review_url: "/inbox?agentic_review=review-1&run_id=run-1",
			run_url: "/agent-monitor/run-1",
			artifact_url: "/agent-monitor/run-1/artifacts/artifact-1",
			configuration_url: "/agent-monitor/run-1?configuration=setup-1",
			next_command: "/tako-resume-review review-1",
		});
		mocks.resumeAgenticDeliveryReview.mockResolvedValue({
			run_id: "run-1",
			status: "active",
			executor_phase: "executing_approved_plan",
			version: 8,
			next_action: "Continue",
			next_command: "/tako-status",
		});
		mocks.collectAgenticWorkspaceCompletionEvidence.mockResolvedValue({
			workspace_key: "api",
			repository_fingerprint: "github:123:cureocity/payments",
			branch_name: "tako/pay-142-api",
			head_sha: "f".repeat(40),
			clean: true,
			post_base_commit: true,
			pr_number: 42,
			tests: [],
		});
		mocks.proposeAgenticDeliveryCompletion.mockResolvedValue({
			created: true,
			run_id: "run-1",
			status: "waiting",
			executor_phase: "awaiting_completion_review",
			version: 9,
			blocker_code: null,
			unmet_exit_gates: [],
			approval_request_id: "review-2",
			artifact_id: "artifact-2",
			evidence_hash: "b".repeat(64),
			review_url: "/inbox?agentic_review=review-2&run_id=run-1",
			run_url: "/agent-monitor/run-1",
			artifact_url: "/agent-monitor/run-1/artifacts/artifact-2",
			next_command: null,
		});
		mocks.finalizeAgenticDeliveryCompletion.mockResolvedValue({
			finalized: true,
			run_id: "run-1",
			status: "completed",
			executor_phase: "completed",
			version: 11,
			approval_request_id: "review-2",
			blocker_code: null,
			unmet_exit_gates: [],
			next_action: "completed",
			next_command: null,
			run_url: "/agent-monitor/run-1",
		});
		mocks.getAgenticDeliveryStatus.mockResolvedValue({
			run_id: "run-1",
			session_id: "server-session-1",
			task_id: "task-1",
			task_key: "PAY-142",
			project_id: "project-1",
			status: "provisioning",
			executor_phase: "provisioning",
			version: 1,
			next_action: "Complete Project Agent Setup and Workspace verification",
			next_command: "/tako-status PAY-142",
			reconciled: true,
			lifecycle_mutated: false,
		});
		mocks.reportAgentTelemetry.mockResolvedValue({
			accepted: true,
			sequence: 1,
		});
		mocks.readAndPrepareDiagnostic.mockReturnValue({
			content: "redacted summary",
			redactionCount: 1,
			byteSize: 16,
		});
		mocks.uploadAgenticDeliveryDiagnostic.mockResolvedValue({
			artifact_id: "diagnostic-1",
			version: 5,
			redaction_count: 0,
			sensitivity: "sensitive",
			scheduled_deletion_at: "2030-01-31T00:00:00Z",
			artifact_url: "/agent-monitor/run-1/artifacts/diagnostic-1",
		});
	});

	function setup() {
		const commands = new Map<string, Handler>();
		const events = new Map<string, Handler>();
		const tools = new Map<string, any>();
		let activeTools = [
			"read",
			"tako_search_capabilities",
			"tako_read",
			"tako_action",
		];
		const pi = {
			registerCommand: (name: string, options: { handler: Handler }) =>
				commands.set(name, options.handler),
			registerTool: vi.fn((definition: any) => {
				tools.set(definition.name, definition);
			}),
			getActiveTools: vi.fn(() => [...activeTools]),
			setActiveTools: vi.fn((names: string[]) => {
				activeTools = [...names];
			}),
			on: (name: string, handler: Handler) => events.set(name, handler),
			exec: vi.fn(async (_command: string, _args: string[]) => ({
				stdout: "ok\n",
				stderr: "",
				code: 0,
			})),
			sendUserMessage: vi.fn(),
		};
		takonautExtension(pi as any);
		return { commands, events, tools, pi, activeTools: () => activeTools };
	}

	function renderPanel(ctx: ReturnType<typeof commandContext>, width = 80) {
		const calls = ctx.ui.setWidget.mock.calls.filter(
			([id]) => id === "tako-bridge-panel",
		);
		const factory = calls.at(-1)?.[1];
		expect(typeof factory).toBe("function");
		const theme = {
			fg: (_color: string, text: string) => text,
			bold: (text: string) => text,
		};
		return factory({}, theme).render(width) as string[];
	}

	it("offers reviewed reporting before Takonaut login without invoking the model or publishing", async () => {
		mocks.config = null;
		const { commands, pi } = setup();
		const ctx = commandContext();
		expect(commands.has("tako-report")).toBe(true);
		await commands.get("tako-tasks")?.("", ctx);
		ctx.ui.input.mockResolvedValueOnce("Cannot connect");
		ctx.ui.editor.mockResolvedValueOnce(
			"Login failed; I expected a connection.",
		);
		ctx.ui.select
			.mockResolvedValueOnce("Bug report")
			.mockResolvedValueOnce("Include minimal diagnostics")
			.mockResolvedValueOnce("Cancel");
		await commands.get("tako-report")?.("", ctx);
		expect(ctx.ui.editor.mock.calls.at(-1)?.[1]).toContain("command: failure");
		expect(pi.sendUserMessage).not.toHaveBeenCalled();
		expect(mocks.callTool).not.toHaveBeenCalled();
		expect(pi.exec.mock.calls.some(([, args]) => args[0] === "issue")).toBe(
			false,
		);
	});

	it("captures only Bridge tool failure metadata and clears it on shutdown", async () => {
		mocks.config = null;
		const { commands, events } = setup();
		const ctx = commandContext();
		await events.get("tool_result")?.(
			{ toolName: "bash", isError: true, content: "private unrelated error" },
			ctx,
		);
		await events.get("tool_result")?.(
			{
				toolName: "tako_mcp_list_tasks",
				isError: true,
				content: "private response",
				input: { token: "private token" },
			},
			ctx,
		);
		ctx.ui.editor.mockResolvedValueOnce("An authorised task lookup failed.");
		ctx.ui.select
			.mockResolvedValueOnce("Bug report")
			.mockResolvedValueOnce("Include minimal diagnostics")
			.mockResolvedValueOnce("Cancel");
		await commands.get("tako-report")?.("Task lookup failed", ctx);
		const preview = ctx.ui.editor.mock.calls.at(-1)?.[1] ?? "";
		expect(preview).toContain("tool: failure (1 occurrence(s))");
		expect(preview).not.toMatch(
			/private response|private token|private unrelated error|tako_mcp_list_tasks/,
		);
		await events.get("session_shutdown")?.({}, ctx);
		ctx.ui.editor.mockResolvedValueOnce("No recent captured error.");
		ctx.ui.select
			.mockResolvedValueOnce("Bug report")
			.mockResolvedValueOnce("Include minimal diagnostics")
			.mockResolvedValueOnce("Cancel");
		await commands.get("tako-report")?.("Question", ctx);
		expect(ctx.ui.editor.mock.calls.at(-1)?.[1]).toContain(
			"No recent Bridge failures",
		);
	});

	it("captures panel failures without exposing raw responses, even with debug disabled", async () => {
		const { commands, events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		mocks.panelSettings.refreshSeconds = 0;
		mocks.panelSettings.debug = false;
		mocks.listStartableTasks.mockRejectedValueOnce(
			new Error("private customer response"),
		);
		await events.get("session_start")?.({}, ctx);
		ctx.ui.editor.mockResolvedValueOnce("The panel did not load.");
		ctx.ui.select
			.mockResolvedValueOnce("Bug report")
			.mockResolvedValueOnce("Include minimal diagnostics")
			.mockResolvedValueOnce("Cancel");
		await commands.get("tako-report")?.("Panel failure", ctx);
		expect(ctx.ui.editor.mock.calls.at(-1)?.[1]).toContain("panel: failure");
		expect(ctx.ui.editor.mock.calls.at(-1)?.[1]).not.toContain(
			"private customer response",
		);
		await events.get("session_shutdown")?.({}, ctx);
	});

	it("checks updates without Takonaut login, rerenders locally, and stops on shutdown", async () => {
		mocks.config = null;
		const { commands, events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		await events.get("session_start")?.({}, ctx);
		expect(commands.has("tako-update")).toBe(true);
		expect(mocks.startUpdates).toHaveBeenCalledOnce();
		mocks.updateSnapshot.availableVersion = "0.4.21";
		mocks.startUpdates.mock.calls[0][0]();
		expect(renderPanel(ctx).join("\n")).toContain("v0.4.21 available");
		expect(mocks.listStartableTasks).not.toHaveBeenCalled();
		ctx.ui.select.mockResolvedValueOnce("Close");
		await commands.get("tako-update")?.("", ctx);
		expect(mocks.checkUpdates).toHaveBeenCalled();
		await events.get("session_shutdown")?.({}, ctx);
		expect(mocks.stopUpdates).toHaveBeenCalledOnce();
	});

	it("prompts for login instead of retrying when the device key is rejected", async () => {
		const { events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		mocks.panelSettings.refreshSeconds = 0;
		mocks.listStartableTasks.mockRejectedValueOnce(
			Object.assign(new Error("device key expired"), { code: 401 }),
		);
		await events.get("session_start")?.({}, ctx);
		const panel = renderPanel(ctx).join("\n");
		expect(panel).toContain("SIGN IN");
		expect(panel).not.toContain("Refresh failed");
		mocks.startUpdates.mock.calls[0][0]();
		expect(renderPanel(ctx).join("\n")).toContain("SIGN IN");
		await events.get("session_shutdown")?.({}, ctx);
	});

	it("keeps update rendering local, preserves a panel error, and respects panel visibility", async () => {
		const { events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		mocks.panelSettings.refreshSeconds = 0;
		mocks.listStartableTasks.mockRejectedValueOnce(new Error("offline"));
		await events.get("session_start")?.({}, ctx);
		const count = mocks.listStartableTasks.mock.calls.length;
		mocks.updateSnapshot.availableVersion = "0.4.21";
		mocks.startUpdates.mock.calls[0][0]();
		expect(renderPanel(ctx).join("\n")).toContain("DELAYED");
		expect(renderPanel(ctx).join("\n")).toContain("v0.4.21 available");
		expect(mocks.listStartableTasks).toHaveBeenCalledTimes(count);
		mocks.panelSettings.visible = false;
		ctx.ui.setWidget.mockClear();
		mocks.startUpdates.mock.calls[0][0]();
		expect(ctx.ui.setWidget).not.toHaveBeenCalled();
		await events.get("session_shutdown")?.({}, ctx);
	});

	it("does not reveal a hidden panel on logged-out startup or update discovery", async () => {
		mocks.config = null;
		mocks.panelSettings.visible = false;
		mocks.updateSnapshot.availableVersion = "0.4.21";
		const { events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		await events.get("session_start")?.({}, ctx);
		expect(ctx.ui.setWidget).toHaveBeenLastCalledWith(
			"tako-bridge-panel",
			undefined,
		);
		ctx.ui.setWidget.mockClear();
		mocks.startUpdates.mock.calls[0][0]();
		expect(ctx.ui.setWidget).not.toHaveBeenCalled();
		await events.get("session_shutdown")?.({}, ctx);
	});

	it("does not start automatic update checks in noninteractive sessions", async () => {
		mocks.config = null;
		const { events } = setup();
		await events.get("session_start")?.(
			{},
			{ ...commandContext(), hasUI: false },
		);
		expect(mocks.startUpdates).not.toHaveBeenCalled();
	});

	it("registers only the three stable lazy capability tools before authentication", () => {
		const { tools } = setup();

		expect([...tools.keys()]).toEqual([
			"tako_search_capabilities",
			"tako_read",
			"tako_action",
		]);
	});

	it("registers /tako-grill and routes cancellation through its governed tool", async () => {
		const { commands } = setup();
		const sessionId = "5228dbb1-60a7-4ea8-aa12-4b6876df7894";
		mocks.callTool.mockResolvedValue({
			session_id: sessionId,
			status: "cancelled",
		});

		expect(commands.has("tako-grill")).toBe(true);
		await commands.get("tako-grill")?.(`cancel ${sessionId}`, commandContext());

		expect(mocks.callTool).toHaveBeenCalledWith(
			"cancel_tako_grill_session",
			{ session_id: sessionId },
			expect.any(AbortSignal),
		);
	});

	it("resolves a supplied parent ID without requiring interactive Project input", async () => {
		const { commands } = setup();
		const sessionId = "5228dbb1-60a7-4ea8-aa12-4b6876df7894";
		const parentId = "876540a9-670a-47df-bc7b-c8a9253e6b24";
		mocks.callTool.mockImplementation(
			async (name: string, args: Record<string, unknown>) => {
				if (name === "resolve_tako_grill_parent") {
					expect(args).toEqual({ parent_work_item_id: parentId });
					return { project_key: "ATL", parent_work_item_id: parentId };
				}
				if (name === "start_tako_grill_session") {
					expect(args).toEqual({
						project_key: "ATL",
						parent_work_item_id: parentId,
					});
					return { session_id: sessionId, status: "proposal_review" };
				}
				if (name === "get_tako_grill_proposal") {
					return {
						session_id: sessionId,
						status: "proposal_review",
						proposal_revision: 1,
						proposal_digest: "a".repeat(64),
						summary: {},
						accepted_unknowns: [],
						actions: [],
						total_count: 0,
						included_mutation_count: 0,
						action_counts: {
							add: 0,
							update: 0,
							keep: 0,
							archive: 0,
							conflict: 0,
						},
						truncated: false,
					};
				}
				throw new Error(`unexpected tool: ${name}`);
			},
		);
		const ctx = { ...commandContext(), hasUI: false };

		await commands.get("tako-grill")?.(parentId, ctx);

		expect(mocks.callTool.mock.calls.map(([name]) => name)).toEqual([
			"resolve_tako_grill_parent",
			"start_tako_grill_session",
			"get_tako_grill_proposal",
		]);
		expect(ctx.ui.input).not.toHaveBeenCalled();
	});

	it("uses focused Work hierarchy discovery for the no-argument Grill picker", async () => {
		const { commands, pi } = setup();
		const sessionId = "5228dbb1-60a7-4ea8-aa12-4b6876df7894";
		const parentId = "876540a9-670a-47df-bc7b-c8a9253e6b24";
		mocks.callTool.mockImplementation(
			async (name: string, args: Record<string, unknown>) => {
				if (name === "list_projects") {
					expect(args).toEqual({ query: "", limit: 20 });
					return [{ key: "ATL", name: "Atlanta" }];
				}
				if (name === "list_tako_grill_parents") {
					expect(args).toEqual({ project_key: "ATL", query: "", limit: 50 });
					return {
						project_key: "ATL",
						items: [
							{
								id: parentId,
								title: "Checkout",
								level_name: "Brief",
							},
						],
						truncated: false,
					};
				}
				if (name === "start_tako_grill_session") {
					expect(args).toEqual({
						project_key: "ATL",
						parent_work_item_id: parentId,
					});
					return {
						session_id: sessionId,
						status: "context_review",
						context_revision: 0,
					};
				}
				if (name === "get_tako_grill_context") {
					return {
						parent: { id: parentId, title: "Checkout", level_name: "Brief" },
						target: { kind: "work_item", level_name: "Story" },
					};
				}
				if (name === "list_tako_grill_repositories") {
					return { project_key: "ATL", repositories: [], truncated: false };
				}
				throw new Error(`unexpected tool: ${name}`);
			},
		);
		const ctx = {
			...commandContext(),
			model: { id: "test-model", provider: "test-provider" },
		};
		ctx.ui.select.mockResolvedValueOnce("Atlanta · ATL");
		ctx.ui.select.mockResolvedValueOnce(`Checkout · Brief · ${parentId}`);
		ctx.ui.confirm.mockResolvedValueOnce(false);

		await commands.get("tako-grill")?.("", ctx);

		expect(ctx.ui.select).toHaveBeenCalledWith("Tako Grill Project", [
			"Atlanta · ATL",
			"Search tako grill project…",
		]);
		expect(ctx.ui.select).toHaveBeenCalledWith("Tako Grill Work hierarchy", [
			`Checkout · Brief · ${parentId}`,
			"Search tako grill work hierarchy…",
		]);
		expect(mocks.callTool.mock.calls.map(([name]) => name)).toEqual([
			"list_projects",
			"list_tako_grill_parents",
			"start_tako_grill_session",
			"get_tako_grill_context",
			"list_tako_grill_repositories",
		]);
		expect(pi.sendUserMessage).not.toHaveBeenCalled();
	});

	it("reports a missing active Pi model without mislabeling it as a stale proposal", async () => {
		const { commands } = setup();
		const sessionId = "5228dbb1-60a7-4ea8-aa12-4b6876df7894";
		const parentId = "876540a9-670a-47df-bc7b-c8a9253e6b24";
		mocks.callTool.mockImplementation(async (name: string) => {
			if (name === "start_tako_grill_session")
				return {
					session_id: sessionId,
					status: "context_review",
					context_revision: 0,
				};
			if (name === "get_tako_grill_context")
				return {
					parent: { id: parentId, title: "Checkout", level_name: "Brief" },
					target: { kind: "work_item", level_name: "Story" },
				};
			throw new Error(`unexpected tool: ${name}`);
		});
		const notify = vi.fn();
		const ctx = commandContext(notify);

		await commands.get("tako-grill")?.(
			`https://takonaut.app/projects/ATL/work-items/${parentId}`,
			ctx,
		);

		expect(notify).toHaveBeenCalledWith(
			"Tako Grill needs an active Pi model. Select a model, then run /tako-grill again.",
			"error",
		);
		expect(mocks.callTool.mock.calls.map(([name]) => name)).toEqual([
			"start_tako_grill_session",
			"get_tako_grill_context",
		]);
	});

	it("suggests cross-Project PRD matches and starts only the selected parent", async () => {
		const { commands } = setup();
		const idA = "876540a9-670a-47df-bc7b-c8a9253e6b24";
		const idB = "5228dbb1-60a7-4ea8-aa12-4b6876df7894";
		mocks.callTool.mockImplementation(
			async (name: string, args: Record<string, unknown>) => {
				if (name === "list_projects")
					return [
						{ key: "ATL", name: "Atlanta" },
						{ key: "CC", name: "Cureocity" },
					];
				if (name === "list_tako_grill_parents") {
					expect(args.query).toBe("PRD 39");
					const id = args.project_key === "ATL" ? idA : idB;
					return {
						project_key: args.project_key,
						items: [{ id, title: "PRD 39: Cycle", level_name: "Brief" }],
						truncated: false,
					};
				}
				if (name === "start_tako_grill_session")
					return {
						session_id: idB,
						status: "context_review",
						context_revision: 0,
					};
				if (name === "get_tako_grill_context")
					return {
						parent: { id: idB, title: "PRD 39: Cycle", level_name: "Brief" },
						target: { kind: "work_item", level_name: "Story" },
					};
				if (name === "list_tako_grill_repositories")
					return { project_key: "CC", repositories: [], truncated: false };
				throw new Error(`unexpected tool: ${name}`);
			},
		);
		const ctx = {
			...commandContext(),
			model: { id: "model", provider: "provider" },
		};
		ctx.ui.select.mockResolvedValueOnce(`PRD 39: Cycle · Brief · CC · ${idB}`);
		ctx.ui.confirm.mockResolvedValueOnce(false);
		await commands.get("tako-grill")?.("prd 39", ctx);
		expect(ctx.ui.select).toHaveBeenCalledWith("Matching Work items", [
			`PRD 39: Cycle · Brief · ATL · ${idA}`,
			`PRD 39: Cycle · Brief · CC · ${idB}`,
			"Search matching work items…",
		]);
		expect(mocks.callTool).toHaveBeenCalledWith(
			"start_tako_grill_session",
			{
				project_key: "CC",
				parent_work_item_id: idB,
			},
			expect.any(AbortSignal),
		);
	});

	it("does not start a Grill when the Project chooser is cancelled", async () => {
		const { commands } = setup();
		mocks.callTool.mockImplementation(async (name: string) => {
			if (name === "list_projects") return [{ key: "CC", name: "Cureocity" }];
			throw new Error(`unexpected tool: ${name}`);
		});
		const ctx = commandContext();
		await commands.get("tako-grill")?.("", ctx);
		expect(mocks.callTool.mock.calls.map(([name]) => name)).toEqual([
			"list_projects",
		]);
	});

	it("records the reviewed complete repository manifest before starting the Grill prompt", async () => {
		const { commands, pi } = setup();
		const sessionId = "5228dbb1-60a7-4ea8-aa12-4b6876df7894";
		const parentId = "876540a9-670a-47df-bc7b-c8a9253e6b24";
		mocks.callTool.mockImplementation(
			async (name: string, args: Record<string, unknown>) => {
				if (name === "start_tako_grill_session") {
					return {
						session_id: sessionId,
						status: "context_review",
						context_revision: 0,
						resumed: false,
					};
				}
				if (name === "get_tako_grill_context") {
					return {
						parent: { id: parentId, title: "Checkout", level_name: "Brief" },
						target: { kind: "work_item", level_name: "Story" },
					};
				}
				if (name === "list_tako_grill_repositories") {
					return { project_key: "ATL", repositories: [], truncated: false };
				}
				if (name === "record_tako_grill_repository_context") {
					expect(args).toEqual({
						session_id: sessionId,
						expected_revision: 0,
						repositories: [],
					});
					return {
						session_id: sessionId,
						context_revision: 1,
						manifest_digest: "a".repeat(64),
						final_review_blocked: false,
					};
				}
				throw new Error(`unexpected tool: ${name}`);
			},
		);
		const ctx = {
			...commandContext(),
			model: { id: "test-model", provider: "test-provider" },
		};

		await commands.get("tako-grill")?.(
			`https://takonaut.app/projects/ATL/work-items/${parentId}`,
			ctx,
		);

		expect(ctx.ui.confirm).toHaveBeenCalledOnce();
		const [, consentMessage] = ctx.ui.confirm.mock.calls[0];
		expect(consentMessage).toContain("Organization: org-123");
		expect(consentMessage).toContain("Project: ATL");
		expect(consentMessage).toContain("Parent: Checkout (Brief)");
		expect(consentMessage).toContain("Target: Story (work_item)");
		expect(consentMessage).toContain("Source categories:");
		expect(consentMessage).toContain("Context budget:");
		expect(consentMessage).toContain("Local state:");
		expect(mocks.callTool.mock.calls.map(([name]) => name)).toEqual([
			"start_tako_grill_session",
			"get_tako_grill_context",
			"list_tako_grill_repositories",
			"record_tako_grill_repository_context",
		]);
		expect(pi.sendUserMessage).toHaveBeenCalledOnce();
		const [prompt] = pi.sendUserMessage.mock.calls[0];
		expect(prompt).toContain('"manifest_digest":"' + "a".repeat(64));
	});

	it("shows attributed answers, open questions and live Decisions when resuming the Project-shared Grill session", async () => {
		const { commands, pi } = setup();
		const sessionId = "5228dbb1-60a7-4ea8-aa12-4b6876df7894";
		const parentId = "876540a9-670a-47df-bc7b-c8a9253e6b24";
		mocks.callTool.mockImplementation(
			async (name: string, args: Record<string, unknown>) => {
				if (name === "start_tako_grill_session") {
					return {
						session_id: sessionId,
						status: "context_review",
						context_revision: 0,
						resumed: true,
					};
				}
				if (name === "get_tako_grill_context") {
					return {
						parent: { id: parentId, title: "Checkout", level_name: "Brief" },
						target: { kind: "work_item", level_name: "Story" },
					};
				}
				if (name === "get_tako_grill_interview") {
					return {
						questions: [
							{
								id: "goal",
								text: "What outcome defines success?",
								answer: "Reduce cycle time by 20%.",
								answered_by: "alice",
								open: false,
							},
							{
								id: "scope",
								text: "What is explicitly out of scope?",
								answer: null,
								answered_by: null,
								open: true,
							},
						],
						truncated: false,
					};
				}
				if (name === "list_tako_grill_decisions") {
					return {
						session_id: sessionId,
						decisions: [
							{
								decision_id: "d1",
								title: "Preserve the public contract",
								status: "settled",
								chosen: "Keep it",
								answered_by: "alice",
							},
						],
						truncated: false,
					};
				}
				if (name === "list_tako_grill_repositories") {
					return { project_key: "ATL", repositories: [], truncated: false };
				}
				if (name === "record_tako_grill_repository_context") {
					return {
						session_id: sessionId,
						context_revision: 1,
						manifest_digest: "a".repeat(64),
						final_review_blocked: false,
					};
				}
				throw new Error(`unexpected tool: ${name}`);
			},
		);
		const ctx = {
			...commandContext(),
			model: { id: "test-model", provider: "test-provider" },
		};

		await commands.get("tako-grill")?.(
			`https://takonaut.app/projects/ATL/work-items/${parentId}`,
			ctx,
		);

		expect(ctx.ui.confirm).toHaveBeenCalledOnce();
		const [, consentMessage] = ctx.ui.confirm.mock.calls[0];
		expect(consentMessage).toContain(
			"Prior structured interview questions: 2 (1 answered, 1 open)",
		);
		expect(consentMessage).toContain(
			"answered by alice: What outcome defines success? \u2014 Reduce cycle time by 20%.",
		);
		expect(consentMessage).toContain(
			"open question: What is explicitly out of scope?",
		);
		expect(consentMessage).toContain("Live Grill Decisions: 1");
		expect(consentMessage).toContain(
			"settled by alice: Preserve the public contract \u2014 chosen: Keep it",
		);
		expect(mocks.callTool.mock.calls.map(([name]) => name)).toEqual([
			"start_tako_grill_session",
			"get_tako_grill_context",
			"get_tako_grill_interview",
			"list_tako_grill_decisions",
			"list_tako_grill_repositories",
			"record_tako_grill_repository_context",
		]);
		const [prompt] = pi.sendUserMessage.mock.calls[0];
		expect(prompt).toContain('"prior_decisions"');
		expect(prompt).toContain("Preserve the public contract");
	});

	it("reports shared content erased, not private, when a Grill session is cancelled", async () => {
		const { commands } = setup();
		const sessionId = "5228dbb1-60a7-4ea8-aa12-4b6876df7894";
		mocks.callTool.mockImplementation(async (name: string) => {
			if (name === "cancel_tako_grill_session") {
				return { session_id: sessionId, status: "cancelled" };
			}
			throw new Error(`unexpected tool: ${name}`);
		});
		const notify = vi.fn();
		const ctx = commandContext(notify);

		await commands.get("tako-grill")?.(`cancel ${sessionId}`, ctx);

		expect(notify).toHaveBeenCalledWith(
			expect.stringContaining("its shared content was erased"),
			expect.anything(),
		);
		expect(notify).not.toHaveBeenCalledWith(
			expect.stringContaining("private content"),
			expect.anything(),
		);
	});

	it("reviews a resumed proposal through the extension-lifetime controller and clears it on logout", async () => {
		const { commands } = setup();
		const sessionId = "5228dbb1-60a7-4ea8-aa12-4b6876df7894";
		const parentId = "876540a9-670a-47df-bc7b-c8a9253e6b24";
		mocks.callTool.mockImplementation(async (name: string) => {
			if (name === "start_tako_grill_session")
				return {
					session_id: sessionId,
					status: "proposal_review",
					resumed: true,
				};
			if (name === "get_tako_grill_proposal")
				return {
					session_id: sessionId,
					status: "proposal_review",
					proposal_revision: 1,
					proposal_digest: "a".repeat(64),
					summary: { intent: "Ship", desired_outcome: "Ready child" },
					accepted_unknowns: [],
					actions: [
						{
							id: "add",
							kind: "add",
							included: true,
							title: "Child",
							fields: {},
							rationale: "Reviewed",
							protected: false,
						},
					],
					total_count: 1,
					truncated: false,
				};
			if (name === "validate_tako_grill_proposal_for_preparation")
				return { preparation_allowed: true };
			throw new Error(`unexpected tool ${name}`);
		});
		mocks.prepareAction.mockResolvedValue({
			action_token: "token",
			preview: {
				action: "Execute Tako Grill proposal",
				session_id: sessionId,
				proposal_revision: 1,
				mutation_count: 1,
				kept_count: 0,
				adoption_count: 0,
				target_kind: "work_item",
				target_level_name: "Story",
			},
		});
		mocks.executeAction.mockResolvedValue({
			status: "executed",
			result: { target_kind: "work_item", item_ids: [parentId] },
		});
		const ctx = {
			...commandContext(),
			model: { id: "test-model", provider: "test-provider" },
		};
		ctx.ui.confirm.mockResolvedValueOnce(true);
		const childLink = `https://takonaut.test/projects/ATL/work-items/${parentId}`;
		ctx.ui.select
			.mockResolvedValueOnce("Apply reviewed proposal")
			.mockResolvedValueOnce(childLink);

		await commands.get("tako-grill")?.(
			`https://takonaut.app/projects/ATL/work-items/${parentId}`,
			ctx,
		);
		await commands.get("tako-logout")?.("", ctx);

		expect(mocks.prepareAction).toHaveBeenCalledWith(
			"grill.execute",
			{
				session_id: sessionId,
				proposal_revision: 1,
				proposal_digest: "a".repeat(64),
			},
			expect.any(AbortSignal),
		);
		expect(mocks.executeAction).toHaveBeenCalledOnce();
		expect(ctx.ui.confirm).toHaveBeenCalledWith(
			"Apply reviewed Tako Grill proposal?",
			expect.stringContaining('"mutation_count": 1'),
		);
		expect(ctx.ui.notify).toHaveBeenCalledWith(
			expect.stringContaining(`Open child: ${childLink}`),
			"info",
		);
		expect(mocks.callTool.mock.calls.map(([name]) => name)).not.toContain(
			"get_tako_grill_context",
		);
		expect(
			mocks.callTool.mock.calls.filter(
				([name]) => name === "start_tako_grill_session",
			),
		).toHaveLength(1);
	});

	it("drops an in-flight Grill result when the extension shuts down", async () => {
		const { commands, events, pi } = setup();
		const sessionId = "5228dbb1-60a7-4ea8-aa12-4b6876df7894";
		const parentId = "876540a9-670a-47df-bc7b-c8a9253e6b24";
		let resolveStart!: (value: Record<string, unknown>) => void;
		mocks.callTool.mockImplementation(
			() =>
				new Promise<Record<string, unknown>>((resolve) => {
					resolveStart = resolve;
				}),
		);
		const ctx = {
			...commandContext(),
			model: { id: "test-model", provider: "test-provider" },
		};

		const operation = commands.get("tako-grill")?.(
			`https://takonaut.app/projects/ATL/work-items/${parentId}`,
			ctx,
		);
		await vi.waitFor(() => expect(mocks.callTool).toHaveBeenCalledOnce());
		await events.get("session_shutdown")?.({ reason: "quit" }, ctx);
		resolveStart({
			session_id: sessionId,
			status: "context_review",
			resumed: false,
		});
		await operation;

		expect(pi.sendUserMessage).not.toHaveBeenCalled();
		expect(mocks.callTool).toHaveBeenCalledTimes(1);
	});

	it("registers the authenticated MCP catalog at session start", async () => {
		mocks.listTools.mockResolvedValue([
			{
				name: "list_tasks",
				description: "List authorized tasks",
				inputSchema: { type: "object", properties: {} },
			},
		]);
		const { events, tools, activeTools } = setup();
		const ctx = { ...commandContext(), mode: "rpc" };

		await events.get("session_start")?.({}, ctx);

		expect(tools.has("tako_mcp_list_tasks")).toBe(true);
		expect(activeTools()).toContain("tako_mcp_list_tasks");
	});

	it("activates shared Project context tools with the server tools they use", async () => {
		mocks.listTools.mockResolvedValue(
			[
				"list_project_context_repositories",
				"discover_project_context",
				"expand_project_evidence",
			].map((name) => ({
				name,
				description: name,
				inputSchema: { type: "object", properties: {} },
			})),
		);
		mocks.callTool.mockImplementation(async (name: string) => {
			if (name === "list_project_context_repositories") {
				return {
					repositories: [
						{
							repository_id: "repo-1",
							owner: "takonaut",
							name: "api",
							status: "ready",
							commit: null,
						},
					],
					truncated: false,
				};
			}
			if (name === "expand_project_evidence") {
				throw new Error("project_context:stale_view");
			}
			return { status: "not_ready", fallback: "local" };
		});
		const { events, tools, activeTools } = setup();
		const ctx = { ...commandContext(), mode: "rpc" };
		await events.get("session_start")?.({}, ctx);

		expect(activeTools()).toEqual(
			expect.arrayContaining(["tako_context_discover", "tako_context_expand"]),
		);
		const parse = (result: any) => JSON.parse(result.content[0].text);
		const discover = tools.get("tako_context_discover");
		expect(
			parse(
				await discover.execute(
					"call-1",
					{ query: "helper", project_key: "PAY", repository_id: "repo-1" },
					undefined,
					undefined,
					ctx,
				),
			),
		).toEqual({
			status: "not_ready",
			fallback: "local",
			local: { checkout: "missing" },
		});
		expect(
			parse(
				await discover.execute(
					"call-2",
					{ query: "helper" },
					undefined,
					undefined,
					ctx,
				),
			),
		).toEqual({ error: "project_key_required" });
		expect(
			parse(
				await tools
					.get("tako_context_expand")
					.execute(
						"call-3",
						{ project_key: "PAY", context_view_id: "view-1", refs: ["s:1"] },
						undefined,
						undefined,
						ctx,
					),
			),
		).toEqual({ error: "stale_view" });
	});

	it("verifies login, replaces the exact legacy MCP entry, and activates the new catalog", async () => {
		mocks.config = null;
		mocks.listTools.mockResolvedValue([
			{
				name: "create_task",
				description: "Create an authorized task",
				inputSchema: { type: "object", properties: {} },
			},
		]);
		mocks.removeExactTakonautMcpEntry.mockReturnValue("removed");
		const { commands, tools, activeTools } = setup();
		const ctx = commandContext();

		await commands.get("tako-login")?.("", ctx);

		expect(mocks.runDeviceLogin).toHaveBeenCalledOnce();
		expect(mocks.listTools).toHaveBeenCalledOnce();
		expect(mocks.saveConfig).toHaveBeenCalledOnce();
		expect(mocks.removeExactTakonautMcpEntry).toHaveBeenCalledOnce();
		expect(tools.has("tako_mcp_create_task")).toBe(true);
		expect(activeTools()).toContain("tako_mcp_create_task");
	});

	it("refuses device login while environment credentials control the session", async () => {
		mocks.config = {
			serverUrl: "https://takonaut.test/mcp/",
			apiKey: "environment-secret",
			orgId: "org-env",
			credentialSource: "environment",
		};
		const { commands, events } = setup();
		const ctx = { ...commandContext(), mode: "rpc" };
		await events.get("session_start")?.({}, ctx);

		await commands.get("tako-login")?.("", ctx);

		expect(mocks.runDeviceLogin).not.toHaveBeenCalled();
		expect(ctx.ui.notify).toHaveBeenCalledWith(
			expect.stringContaining("Login is disabled"),
			"error",
		);
	});

	it("cannot bypass environment-controlled login by logging out first", async () => {
		vi.stubEnv("TAKONAUT_MCP_URL", "https://takonaut.test/mcp/");
		vi.stubEnv("TAKONAUT_API_KEY", "environment-secret");
		vi.stubEnv("TAKONAUT_ORG_ID", "org-env");
		const { commands } = setup();
		const ctx = commandContext();

		await commands.get("tako-logout")?.("", ctx);
		await commands.get("tako-login")?.("", ctx);

		expect(mocks.runDeviceLogin).not.toHaveBeenCalled();
		expect(ctx.ui.notify).toHaveBeenCalledWith(
			expect.stringContaining("Login is disabled"),
			"error",
		);
	});

	it("does not finish an in-flight login after logout", async () => {
		let resolveLogin!: (value: {
			serverUrl: string;
			apiKey: string;
			orgId: string;
		}) => void;
		mocks.runDeviceLogin.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveLogin = resolve;
				}),
		);
		const { commands } = setup();
		const ctx = commandContext();

		const login = commands.get("tako-login")?.("", ctx);
		await vi.waitFor(() => expect(mocks.runDeviceLogin).toHaveBeenCalledOnce());
		await commands.get("tako-logout")?.("", ctx);
		resolveLogin({
			serverUrl: "https://takonaut.test/mcp/",
			apiKey: "stale-secret",
			orgId: "org-stale",
		});
		await login;

		expect(mocks.listTools).not.toHaveBeenCalled();
		expect(mocks.saveConfig).not.toHaveBeenCalled();
	});

	it("does not persist or remove legacy config when catalog registration fails", async () => {
		mocks.config = null;
		mocks.listTools.mockResolvedValue([
			{
				name: "create_task",
				description: "Create an authorized task",
				inputSchema: { type: "object", properties: {} },
			},
		]);
		const { commands, pi, activeTools } = setup();
		pi.registerTool.mockImplementation((definition: any) => {
			if (definition.name.startsWith("tako_mcp_")) {
				throw new Error("registration failed");
			}
		});
		const ctx = commandContext();

		await commands.get("tako-login")?.("", ctx);

		expect(mocks.saveConfig).not.toHaveBeenCalled();
		expect(mocks.removeExactTakonautMcpEntry).not.toHaveBeenCalled();
		expect(activeTools()).not.toContain("tako_mcp_create_task");
		expect(ctx.ui.notify).toHaveBeenCalledWith(
			expect.stringContaining("Login failed"),
			"error",
		);
	});

	it("does not persist credentials when catalog activation fails", async () => {
		mocks.config = null;
		mocks.listTools.mockResolvedValue([
			{
				name: "create_task",
				description: "Create an authorized task",
				inputSchema: { type: "object", properties: {} },
			},
		]);
		const { commands, pi, activeTools } = setup();
		pi.setActiveTools
			.mockImplementationOnce(() => undefined)
			.mockImplementationOnce(() => {
				throw new Error("activation failed");
			})
			.mockImplementation(() => undefined);
		const ctx = commandContext();

		await commands.get("tako-login")?.("", ctx);

		expect(mocks.saveConfig).not.toHaveBeenCalled();
		expect(mocks.removeExactTakonautMcpEntry).not.toHaveBeenCalled();
		expect(activeTools()).not.toContain("tako_mcp_create_task");
	});

	it("logs out by removing only the active credential and disabling dynamic tools", async () => {
		mocks.close.mockImplementationOnce(async () => {
			mocks.calls.push("close-client");
		});
		mocks.clearActiveCredential.mockImplementationOnce(() => {
			mocks.calls.push("clear-credential");
			return true;
		});
		mocks.listTools.mockResolvedValue([
			{
				name: "list_tasks",
				description: "List authorized tasks",
				inputSchema: { type: "object", properties: {} },
			},
		]);
		const { commands, events, activeTools } = setup();
		const ctx = { ...commandContext(), mode: "rpc" };
		await events.get("session_start")?.({}, ctx);
		expect(activeTools()).toContain("tako_mcp_list_tasks");

		await commands.get("tako-logout")?.("", ctx);

		expect(mocks.clearActiveCredential).toHaveBeenCalledWith(
			"/home/dev/.takonaut/bridge.json",
			"/home/dev/.takonaut/credentials.json",
		);
		expect(mocks.close).toHaveBeenCalledOnce();
		expect(mocks.calls).toEqual(["close-client", "clear-credential"]);
		expect(ctx.ui.setWidget).toHaveBeenLastCalledWith(
			"tako-bridge-panel",
			undefined,
		);
		expect(activeTools()).not.toContain("tako_mcp_list_tasks");
		expect(activeTools()).toContain("read");
	});

	it("disconnects runtime state even when credential deletion fails", async () => {
		mocks.listTools.mockResolvedValue([
			{
				name: "list_tasks",
				description: "List authorized tasks",
				inputSchema: { type: "object", properties: {} },
			},
		]);
		mocks.clearActiveCredential.mockImplementationOnce(() => {
			throw new Error("credential file is locked");
		});
		const { commands, events, tools, activeTools } = setup();
		const ctx = { ...commandContext(), mode: "rpc" };
		await events.get("session_start")?.({}, ctx);

		await commands.get("tako-logout")?.("", ctx);
		await tools
			.get("tako_read")
			.execute(
				"call-1",
				{ capability_id: "task.read", arguments: {} },
				undefined,
				undefined,
				ctx,
			);

		expect(mocks.close).toHaveBeenCalledOnce();
		expect(activeTools()).not.toContain("tako_mcp_list_tasks");
		expect(mocks.readCapability).not.toHaveBeenCalled();
		expect(ctx.ui.setWidget).toHaveBeenLastCalledWith(
			"tako-bridge-panel",
			undefined,
		);
	});

	it("does not let an in-flight startup refresh resurrect the panel after logout", async () => {
		let resolveTasks!: (value: { tasks: [] }) => void;
		mocks.listStartableTasks.mockImplementationOnce(
			() =>
				new Promise<{ tasks: [] }>((resolve) => {
					resolveTasks = resolve;
				}),
		);
		const { commands, events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };

		const startup = events.get("session_start")?.({}, ctx);
		await vi.waitFor(() =>
			expect(mocks.listStartableTasks).toHaveBeenCalledOnce(),
		);
		await commands.get("tako-logout")?.("", ctx);
		resolveTasks({ tasks: [] });
		await startup;

		expect(ctx.ui.setWidget).toHaveBeenLastCalledWith(
			"tako-bridge-panel",
			undefined,
		);
		expect(mocks.listTools).not.toHaveBeenCalled();
	});

	it("searches and reads only through the bounded Takonaut gateway", async () => {
		mocks.searchCapabilities.mockResolvedValue({
			capabilities: [
				{
					id: "leave.list_own",
					title: "My leave requests",
					summary: "List only my leave requests.",
					mode: "read",
				},
			],
			count: 1,
		});
		mocks.readCapability.mockResolvedValue({
			capability_id: "leave.list_own",
			result: [],
			truncated: false,
			total_count: 0,
		});
		const { tools } = setup();
		const ctx = commandContext();

		const searched = await tools
			.get("tako_search_capabilities")
			.execute("call-1", { query: "my leave" }, undefined, undefined, ctx);
		const read = await tools
			.get("tako_read")
			.execute(
				"call-2",
				{ capability_id: "leave.list_own", arguments: {} },
				undefined,
				undefined,
				ctx,
			);

		expect(mocks.searchCapabilities).toHaveBeenCalledWith("my leave");
		expect(mocks.readCapability).toHaveBeenCalledWith("leave.list_own", {});
		expect(parseJsonRecord(searched.content[0].text).count).toBe(1);
		expect(parseJsonRecord(read.content[0].text).capability_id).toBe(
			"leave.list_own",
		);
	});

	it("prepares, locally confirms, and executes a mutation without exposing its token", async () => {
		mocks.prepareAction.mockResolvedValue({
			action_token: "server-secret-token",
			capability_id: "leave.create",
			arguments_digest: "a".repeat(64),
			preview: {
				action: "Create my leave request",
				start_date: "2032-06-14",
				end_date: "2032-06-15",
				note_present: true,
			},
			expires_at: "2032-06-14T12:05:00Z",
		});
		mocks.executeAction.mockResolvedValue({
			status: "executed",
			capability_id: "leave.create",
			result: { status: "created", leave_id: "leave-1" },
			idempotent_replay: false,
		});
		const { tools } = setup();
		const ctx = commandContext();
		const args = {
			start_date: "2032-06-14",
			end_date: "2032-06-15",
			note: "private family detail",
		};

		const result = await tools
			.get("tako_action")
			.execute(
				"call-3",
				{ capability_id: "leave.create", arguments: args },
				undefined,
				undefined,
				ctx,
			);

		expect(mocks.prepareAction).toHaveBeenCalledWith("leave.create", args);
		expect(ctx.ui.confirm).toHaveBeenCalledWith(
			"Confirm Takonaut action",
			expect.stringContaining("Create my leave request"),
		);
		expect(ctx.ui.confirm.mock.calls[0][1]).not.toContain(
			"private family detail",
		);
		expect(mocks.executeAction).toHaveBeenCalledWith(
			"server-secret-token",
			"leave.create",
			args,
		);
		expect(JSON.stringify(result)).not.toContain("server-secret-token");
		expect(parseJsonRecord(result.content[0].text).result.leave_id).toBe(
			"leave-1",
		);
	});

	it("refuses mutation execution when local confirmation is unavailable", async () => {
		mocks.prepareAction.mockResolvedValue({
			action_token: "server-secret-token",
			capability_id: "wfh.create",
			arguments_digest: "b".repeat(64),
			preview: { action: "Create my WFH request", date: "2032-06-14" },
			expires_at: "2032-06-14T12:05:00Z",
		});
		const { tools } = setup();
		const ctx = { ...commandContext(), hasUI: false };

		const result = await tools
			.get("tako_action")
			.execute(
				"call-4",
				{ capability_id: "wfh.create", arguments: { date: "2032-06-14" } },
				undefined,
				undefined,
				ctx,
			);

		expect(mocks.executeAction).not.toHaveBeenCalled();
		expect(result.content[0].text).toContain("interactive confirmation");
	});

	it("does not register commands backed by retired legacy MCP tools", () => {
		const { commands } = setup();

		expect([...commands.keys()]).not.toEqual(
			expect.arrayContaining([
				"tako-test",
				"tako-submit",
				"tako-current",
				"tako-abandon",
			]),
		);
		expect(commands.has("tako-resume")).toBe(true);
	});

	it("shows login guidance in the panel when Bridge is not connected", async () => {
		mocks.config = null;
		const { events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };

		await events.get("session_start")?.({}, ctx);

		const lines = renderPanel(ctx);
		const text = lines.join("\n");
		expect(lines.every((line) => visibleWidth(line) === 80)).toBe(true);
		expect(text).toContain("SIGN IN");
		expect(text).toContain("Connect Takonaut to see your work here.");
		expect(text).toContain("/tako-login");
		expect(mocks.listStartableTasks).not.toHaveBeenCalled();
	});

	it("shows the selected Project Standup status in the Pi panel", async () => {
		mocks.panelSettings = { ...mocks.panelSettings, standupProjectKey: "PAY" };
		const { events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };

		await events.get("session_start")?.({}, ctx);

		const lines = renderPanel(ctx);
		expect(
			lines.some(
				(line) =>
					line.includes("STANDUP") &&
					line.includes("PAY") &&
					line.includes("Pending"),
			),
		).toBe(true);
		await events.get("session_shutdown")?.({}, ctx);
	});

	it("drafts a Standup from the Pi session and opens the confirmed web handoff", async () => {
		mocks.panelSettings = { ...mocks.panelSettings, standupProjectKey: "PAY" };
		const { commands, pi } = setup();
		const complete = vi.fn(async () => ({
			content: [
				{
					type: "text",
					text: JSON.stringify({
						yesterday: "Fixed device authentication.",
						today: "Finish task visibility.",
						blockers: "None.",
						other: "",
					}),
				},
			],
		}));
		const ctx = {
			...commandContext(),
			mode: "tui",
			model: { provider: "test", id: "model" },
			modelRegistry: { complete },
			sessionManager: {
				getSessionId: () => "pi-session-1",
				getBranch: () => [
					{
						type: "message",
						message: {
							role: "user",
							content: [{ type: "text", text: "Fix device authentication" }],
						},
					},
				],
			},
		};
		ctx.ui.editor = vi.fn(async (_title: string, value: string) => value);

		await commands.get("tako-standup")?.("", ctx);

		expect(complete).toHaveBeenCalledWith(
			ctx.model,
			expect.objectContaining({
				messages: expect.arrayContaining([
					expect.objectContaining({
						content: expect.arrayContaining([
							expect.objectContaining({
								text: expect.stringContaining("Fix device authentication"),
							}),
						]),
					}),
				]),
			}),
			expect.any(Object),
		);
		expect(mocks.createBridgeStandupDraft).toHaveBeenCalledWith({
			projectKey: "PAY",
			sections: {
				yesterday: "Fixed device authentication.",
				today: "Finish task visibility.",
				blockers: "None.",
				other: "",
			},
		});
		const url =
			"https://takonaut.test/projects/PAY/standup?bridge_draft=token-1";
		const opener =
			process.platform === "darwin"
				? "open"
				: process.platform === "win32"
					? "cmd"
					: "xdg-open";
		const openerArgs =
			process.platform === "win32" ? ["/c", "start", "", url] : [url];
		const headless =
			Boolean(process.env.SSH_CONNECTION || process.env.SSH_TTY) ||
			(process.platform === "linux" &&
				!process.env.DISPLAY &&
				!process.env.WAYLAND_DISPLAY);
		if (headless) {
			expect(pi.exec.mock.calls.some(([command]) => command === opener)).toBe(
				false,
			);
		} else {
			expect(pi.exec).toHaveBeenCalledWith(opener, openerArgs, undefined);
		}
	});

	it("keeps panel settings in one custom toggle view", async () => {
		const { commands } = setup();
		const ctx = { ...commandContext(), mode: "tui" };

		await commands.get("tako-panel")?.("", ctx);

		expect(ctx.ui.custom).toHaveBeenCalledWith(
			expect.any(Function),
			expect.objectContaining({
				overlay: true,
				overlayOptions: expect.objectContaining({ anchor: "center" }),
			}),
		);
		expect(ctx.ui.select).not.toHaveBeenCalled();
	});

	it("lets the developer hide and persist the Tako panel", async () => {
		const { commands } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		ctx.ui.custom.mockImplementationOnce(async (factory: any) => {
			const view = factory(
				{ requestRender: vi.fn() },
				{
					fg: (_color: string, text: string) => text,
					bg: (_color: string, text: string) => text,
					bold: (text: string) => text,
				},
				{},
				vi.fn(),
			);
			view.handleInput("\r");
		});

		await commands.get("tako-panel")?.("", ctx);

		expect(mocks.savePanelSettings).toHaveBeenCalledWith(
			expect.objectContaining({ visible: false }),
			"/home/dev/.takonaut/bridge.json",
		);
		expect(ctx.ui.setWidget).toHaveBeenCalledWith(
			"tako-bridge-panel",
			undefined,
		);
	});

	it("does not restore stale panel settings after an in-flight refresh", async () => {
		let resolveTasks!: (value: { tasks: [] }) => void;
		mocks.listStartableTasks.mockImplementationOnce(
			() =>
				new Promise<{ tasks: [] }>((resolve) => {
					resolveTasks = resolve;
				}),
		);
		const { commands, events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		ctx.ui.custom.mockImplementationOnce(async (factory: any) => {
			const view = factory(
				{ requestRender: vi.fn() },
				{
					fg: (_color: string, text: string) => text,
					bg: (_color: string, text: string) => text,
					bold: (text: string) => text,
				},
				{},
				vi.fn(),
			);
			view.handleInput("\r");
		});

		const startup = events.get("session_start")?.({}, ctx);
		await commands.get("tako-panel")?.("", ctx);
		resolveTasks({ tasks: [] });
		await startup;

		expect(ctx.ui.setWidget).toHaveBeenLastCalledWith(
			"tako-bridge-panel",
			undefined,
		);
	});

	it("lets the developer persist detailed panel Debug mode", async () => {
		const { commands } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		ctx.ui.custom.mockImplementationOnce(async (factory: any) => {
			const view = factory(
				{ requestRender: vi.fn() },
				{
					fg: (_color: string, text: string) => text,
					bg: (_color: string, text: string) => text,
					bold: (text: string) => text,
				},
				{},
				vi.fn(),
			);
			for (let index = 0; index < 8; index += 1) view.handleInput("\u001b[B");
			view.handleInput("\r");
		});

		await commands.get("tako-panel")?.("", ctx);

		expect(mocks.savePanelSettings).toHaveBeenCalledWith(
			expect.objectContaining({ debug: true }),
			"/home/dev/.takonaut/bridge.json",
		);
	});

	it("persists and immediately applies the selected panel task filter", async () => {
		mocks.listStartableTasks.mockResolvedValue({
			tasks: [
				{
					task_key: "PAY-1",
					task_title: "Shipped",
					project_key: "PAY",
					stage_group: "done",
					startability: { startable: false, reasons: ["terminal_stage"] },
				},
				{
					task_key: "PAY-2",
					task_title: "Next task",
					project_key: "PAY",
					stage_group: "todo",
					startability: { startable: true, reasons: [] },
				},
			],
		});
		const { commands, events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		const theme = {
			fg: (_color: string, text: string) => text,
			bg: (_color: string, text: string) => text,
			bold: (text: string) => text,
		};
		await events.get("session_start")?.({}, ctx);
		ctx.ui.custom.mockImplementationOnce(async (factory: any) => {
			const view = factory({ requestRender: vi.fn() }, theme, {}, vi.fn());
			for (let index = 0; index < 6; index += 1) view.handleInput("\u001b[B");
			view.handleInput("\r"); // All -> Open
		});
		await commands.get("tako-panel")?.("", ctx);
		expect(mocks.savePanelSettings).toHaveBeenCalledWith(
			expect.objectContaining({ taskFilter: "open" }),
			"/home/dev/.takonaut/bridge.json",
		);
		const widgetFactory = ctx.ui.setWidget.mock.calls.at(-1)?.[1];
		const text = widgetFactory({}, theme).render(120).join("\n");
		expect(text).toContain("WORK · Open");
		expect(text).toContain("PAY-2");
		expect(text).not.toContain("PAY-1");
	});

	it("lets the developer choose the maximum panel task rows", async () => {
		const { commands } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		ctx.ui.custom.mockImplementationOnce(async (factory: any) => {
			const view = factory(
				{ requestRender: vi.fn() },
				{
					fg: (_color: string, text: string) => text,
					bg: (_color: string, text: string) => text,
					bold: (text: string) => text,
				},
				{},
				vi.fn(),
			);
			for (let index = 0; index < 5; index += 1) view.handleInput("\u001b[B");
			view.handleInput("\u001b[C");
			view.handleInput("\u001b[C");
		});

		await commands.get("tako-panel")?.("", ctx);

		expect(ctx.ui.select).not.toHaveBeenCalled();
		expect(mocks.savePanelSettings).toHaveBeenLastCalledWith(
			expect.objectContaining({ taskLimit: 10 }),
			"/home/dev/.takonaut/bridge.json",
		);
	});

	it("times out a stuck panel sync and exposes its lifecycle in Debug mode", async () => {
		vi.useFakeTimers();
		mocks.panelSettings = {
			...mocks.panelSettings,
			debug: true,
			refreshSeconds: 15,
		};
		mocks.listStartableTasks
			.mockImplementationOnce(() => new Promise(() => {}))
			.mockResolvedValueOnce({ tasks: [] });
		const { events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };

		try {
			const startup = events.get("session_start")?.({}, ctx);
			await Promise.resolve();
			expect(renderPanel(ctx).join("\n")).toContain("PANEL       running");

			await vi.advanceTimersByTimeAsync(10_000);
			await startup;
			const timedOut = renderPanel(ctx).join("\n");
			expect(timedOut).toContain("PANEL       timeout");
			expect(timedOut).toContain("panel_refresh_timeout");
			expect(mocks.listStartableTasks).toHaveBeenCalledTimes(1);
			expect(mocks.listStartableTasks).toHaveBeenNthCalledWith(1, "", 10_000);
			expect(mocks.close).not.toHaveBeenCalled();

			await vi.advanceTimersByTimeAsync(15_000);
			expect(mocks.listStartableTasks).toHaveBeenCalledTimes(2);
			expect(renderPanel(ctx).join("\n")).toContain("PANEL       ok");
		} finally {
			await events.get("session_shutdown")?.({}, ctx);
			vi.useRealTimers();
		}
	});

	it("shows a compact assigned-work panel above the Pi editor", async () => {
		mocks.listStartableTasks.mockResolvedValueOnce({
			tasks: [
				{
					task_key: "PAY-142",
					task_title: "Handle expired sessions",
					project_key: "PAY",
					startability: { startable: true, reasons: [] },
				},
				{
					task_key: "PAY-143",
					task_title: "Rotate credentials",
					project_key: "PAY",
					startability: {
						startable: false,
						reasons: ["project_agent_playbook_required"],
					},
				},
			],
		});
		const { events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };

		await events.get("session_start")?.({}, ctx);

		const lines = renderPanel(ctx);
		expect(lines.every((line) => visibleWidth(line) === 80)).toBe(true);
		expect(lines.some((line) => line.includes("RUN"))).toBe(true);
		expect(lines.some((line) => line.includes("WORK"))).toBe(true);
		expect(lines.some((line) => line.includes("STANDUP"))).toBe(true);
		expect(lines).toEqual(
			expect.arrayContaining([
				expect.stringContaining("◆ PAY-142  Handle expired sessions"),
				expect.stringContaining("◇ PAY-143  Rotate credentials"),
			]),
		);
		const narrow = renderPanel(ctx, 38);
		expect(narrow.every((line) => visibleWidth(line) === 38)).toBe(true);
		expect(narrow.join("\n")).not.toContain("Default Playbook");
		await events.get("session_shutdown")?.({}, ctx);
	});

	it("opens selected current work from a searchable TUI popup", async () => {
		mocks.listStartableTasks.mockResolvedValueOnce({
			tasks: [
				{
					task_key: "PAY-142",
					task_title: "Handle expired sessions",
					project_key: "PAY",
					task_path: "/projects/PAY/items/task-1",
					workflow_mode: "sprint",
					sprint_name: "Current Sprint",
					stage_name: "Development",
					stage_group: "in_progress",
					startability: { startable: true, reasons: [] },
				},
				{
					task_key: "PAY-143",
					task_title: "Rotate credentials",
					project_key: "PAY",
					task_path: "/projects/PAY/items/task-2",
					workflow_mode: "kanban",
					sprint_name: null,
					stage_name: "Review",
					stage_group: "in_progress",
					startability: {
						startable: false,
						reasons: ["project_agent_playbook_required"],
					},
				},
			],
		});
		const { commands, pi } = setup();
		const notify = vi.fn();
		const ctx = { ...commandContext(notify), mode: "tui" };
		ctx.ui.custom.mockResolvedValueOnce("PAY-142");

		await commands.get("tako-tasks")?.("", ctx);

		expect(ctx.ui.custom).toHaveBeenCalledWith(
			expect.any(Function),
			expect.objectContaining({
				overlay: true,
				overlayOptions: expect.objectContaining({ anchor: "center" }),
			}),
		);
		const url = "https://takonaut.test/projects/PAY/items/task-1";
		expect(notify).toHaveBeenCalledWith(`Opening PAY-142: ${url}`, "info");
		const opener =
			process.platform === "darwin"
				? "open"
				: process.platform === "win32"
					? "cmd"
					: "xdg-open";
		const headless =
			Boolean(process.env.SSH_CONNECTION || process.env.SSH_TTY) ||
			(process.platform === "linux" &&
				!process.env.DISPLAY &&
				!process.env.WAYLAND_DISPLAY);
		if (headless) {
			expect(pi.exec.mock.calls.some(([command]) => command === opener)).toBe(
				false,
			);
		} else {
			expect(pi.exec.mock.calls.some(([command]) => command === opener)).toBe(
				true,
			);
		}
	});

	it("prompts for and persists an independently verified Workspace mapping", async () => {
		mocks.runGitHubPreflight.mockResolvedValueOnce({
			repoRoot: "/work/current",
			remoteFingerprint: "github.com/cureocity/other",
			branch: "feature",
			defaultBranch: "main",
			baseSha: "b".repeat(40),
		});
		const { commands } = setup();
		const ctx = commandContext();
		ctx.ui.input.mockResolvedValueOnce("/work/payments");

		await commands.get("tako-start")?.("PAY-142", ctx);

		expect(ctx.ui.input).toHaveBeenCalledWith(
			expect.stringContaining("api"),
			expect.stringContaining("absolute path"),
		);
		expect(mocks.verifyAgenticRepositoryRoot).toHaveBeenCalledWith(
			expect.any(Function),
			"/work/payments",
			"github:123:cureocity/payments",
		);
		expect(mocks.saveProjectRepoMapping).toHaveBeenCalledWith(
			"org-123",
			"project-1",
			expect.objectContaining({ repoRoot: "/work/payments" }),
			"/home/dev/.takonaut/bridge.json",
			"/home/dev/.takonaut/credentials.json",
			"api",
		);
	});

	it("uses repository preflight before one atomic Agentic Delivery start", async () => {
		const { commands, pi } = setup();
		const notify = vi.fn();
		await commands.get("tako-start")?.("PAY-142", commandContext(notify));

		expect(mocks.calls).toEqual([
			"context",
			"preflight",
			"agentic-start",
			"verify-manifest",
			"provision",
			"activate",
		]);
		expect(mocks.startAgenticDelivery).toHaveBeenCalledWith({
			taskKey: "PAY-142",
			clientId: "client-1",
			sessionId: "pi-session-1",
			sessionLabel: expect.stringContaining("PAY-142"),
			extensionVersion: BRIDGE_VERSION,
			manifestSchemaVersion: 2,
			baseRefOverrides: [],
			idempotencyKey: expect.stringMatching(
				/^start:pi-session-1:[0-9a-f-]{36}$/,
			),
		});
		expect(mocks.saveActiveAgenticRun).toHaveBeenLastCalledWith(
			expect.objectContaining({
				runId: "run-1",
				piSessionId: "pi-session-1",
				serverSessionId: "server-session-1",
				status: "active",
				executorPhase: "gathering_context",
				startNonce: expect.stringMatching(/^[0-9a-f-]{36}$/),
				telemetrySequence: 7,
				acceptedManifest: expect.objectContaining({ revision: 1 }),
				worktrees: [expect.objectContaining({ workspaceKey: "api" })],
			}),
		);
		expect(mocks.startAgentTelemetryReporter).toHaveBeenCalledOnce();
		expect(
			mocks.startAgentTelemetryReporter.mock.calls[0][0].initialSequence,
		).toBe(7);
		expect(pi.sendUserMessage).not.toHaveBeenCalled();
		expect(notify).toHaveBeenCalledWith(
			expect.stringContaining("activated"),
			"info",
		);
	});

	it("links the session to the started Task so the link nudge stops", async () => {
		const { commands, events } = setup();
		const notify = vi.fn();
		const ctx = { ...commandContext(notify), mode: "tui" };
		await events.get("session_start")?.({}, ctx);

		await commands.get("tako-start")?.("PAY-142", ctx);

		expect(mocks.linkWorkSession).toHaveBeenCalledWith(
			expect.objectContaining({ taskKey: "PAY-142", linkSource: "run" }),
		);
		await events.get("input")?.({ source: "interactive", text: "go" }, ctx);
		expect(notify).not.toHaveBeenCalledWith(
			expect.stringContaining("No Task linked"),
			"warning",
		);
		await events.get("session_shutdown")?.({}, ctx);
	});

	it("does not link while activation is blocked, so the Task stays put", async () => {
		mocks.activateAgenticDelivery.mockImplementationOnce(async () => ({
			activated: false,
			status: "blocked",
			executor_phase: "provisioning",
			version: 3,
			blocker: "Exit gate blocked activation",
		}));
		const { commands } = setup();
		await commands.get("tako-start")?.("PAY-142", commandContext());
		expect(mocks.linkWorkSession).not.toHaveBeenCalled();
	});

	it("treats an active Run as linked even when its link could not be recorded", async () => {
		mocks.linkWorkSession.mockRejectedValue(new Error("offline"));
		try {
			const { commands, events } = setup();
			const notify = vi.fn();
			const ctx = { ...commandContext(notify), mode: "tui" };
			await events.get("session_start")?.({}, ctx);
			await commands.get("tako-start")?.("PAY-142", ctx);

			const result = await events.get("input")?.(
				{ source: "interactive", text: "go" },
				ctx,
			);

			expect(result).toEqual({ action: "continue" });
			expect(notify).not.toHaveBeenCalledWith(
				expect.stringContaining("No Task linked"),
				"warning",
			);
			await events.get("session_shutdown")?.({}, ctx);
		} finally {
			mocks.linkWorkSession.mockReset();
		}
	});

	it("says in the panel when this session has no Task linked", async () => {
		const { events } = setup();
		const ctx = { ...commandContext(), mode: "tui" };
		mocks.panelSettings.refreshSeconds = 0;
		await events.get("session_start")?.({}, ctx);
		await vi.waitFor(() =>
			expect(renderPanel(ctx, 100).join("\n")).toContain(
				"No Task linked in this session",
			),
		);
		await events.get("session_shutdown")?.({}, ctx);
	});

	it("rejects an invalid signed manifest before worktree or activation writes", async () => {
		const { commands } = setup();
		mocks.verifyAgenticManifest.mockImplementationOnce(() => {
			throw new Error("Manifest signature is invalid");
		});
		const notify = vi.fn();

		await commands.get("tako-start")?.("PAY-142", commandContext(notify));

		expect(mocks.provisionAgenticWorktrees).not.toHaveBeenCalled();
		expect(mocks.activateAgenticDelivery).not.toHaveBeenCalled();
		expect(mocks.saveActiveAgenticRun).not.toHaveBeenCalled();
		expect(notify).toHaveBeenCalledWith(
			expect.stringContaining("Manifest signature is invalid"),
			"error",
		);
	});

	it("applies a content-only revision without another capability prompt", async () => {
		const { commands } = setup();
		mocks.storedProjectSync = {
			version: 1,
			orgId: "org-123",
			projectId: "project-1",
			acceptedRevision: 1,
			acceptedRevisionId: "rev-1",
			contentHash: "a".repeat(64),
			envelopeHash: "b".repeat(64),
			capabilityEnvelope: {
				workspace_scopes: [],
				allowed_tools: [],
				allowed_model_policies: [],
				executable_step_types: [],
				protected_paths: [],
			},
			trustedSigningKeys: [
				{
					keyId: "key-1",
					publicKeyB64: "c".repeat(44),
					status: "active",
					validFrom: "2026-01-01T00:00:00Z",
					validUntil: null,
				},
			],
			updatedAt: "2026-07-17T00:00:00Z",
		};
		mocks.capabilityExpansionRequired.mockReturnValueOnce(false);
		const ctx = commandContext();

		await commands.get("tako-start")?.("PAY-142", ctx);

		expect(ctx.ui.confirm).not.toHaveBeenCalled();
		expect(mocks.provisionAgenticWorktrees).toHaveBeenCalledOnce();
		expect(mocks.activateAgenticDelivery).toHaveBeenCalledOnce();
	});

	it("routes Step updates and retries through the owning Agentic session", async () => {
		const { commands } = setup();
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "active",
			executorPhase: "inspect",
			versionNumber: 2,
			featureDisabled: false,
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		const ctx = commandContext();

		await commands.get("tako-step")?.(
			"001-inspect 1 completed bounded-summary",
			ctx,
		);
		expect(mocks.updateAgenticDeliveryStep).toHaveBeenCalledWith(
			expect.objectContaining({
				runId: "run-1",
				sessionId: "server-session-1",
				stepInstanceKey: "001-inspect",
				attemptNumber: 1,
				expectedVersion: 2,
				status: "completed",
				safeMetadata: { summary: "bounded-summary" },
			}),
		);

		await commands.get("tako-retry")?.("001-inspect 1", ctx);
		expect(mocks.retryAgenticDeliveryStep).toHaveBeenCalledWith(
			expect.objectContaining({
				runId: "run-1",
				sessionId: "server-session-1",
				stepInstanceKey: "001-inspect",
				attemptNumber: 1,
				expectedVersion: 3,
			}),
		);

		await commands.get("tako-plan")?.("snapshot-1 ## Plan", ctx);
		expect(mocks.proposeAgenticDeliveryPlan).toHaveBeenCalledWith(
			expect.objectContaining({
				runId: "run-1",
				sessionId: "server-session-1",
				contextSnapshotId: "snapshot-1",
				expectedVersion: 4,
				markdown: "## Plan",
			}),
		);

		await commands.get("tako-resume-review")?.("review-1", ctx);
		expect(mocks.resumeAgenticDeliveryReview).toHaveBeenCalledWith(
			expect.objectContaining({
				runId: "run-1",
				sessionId: "server-session-1",
				approvalRequestId: "review-1",
				expectedVersion: 7,
			}),
		);
	});

	it("exposes graph routes and human gates through bounded Pi commands", async () => {
		const { commands } = setup();
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "blocked",
			executorPhase: "blocked",
			versionNumber: 10,
			featureDisabled: false,
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		const ctx = commandContext();
		const route = {
			step_instance_key: "inspect",
			attempt_number: 1,
			facts: { "step.status": "completed" },
			context_snapshot_id: "snapshot-1",
			context_pack_id: "pack-1",
			context_snapshot_hash: "a".repeat(64),
			context_pack_hash: "b".repeat(64),
			evidence_bindings: [],
		};

		await commands.get("tako-route")?.(JSON.stringify(route), ctx);
		expect(mocks.recordAgenticDeliveryGraphRoute).toHaveBeenCalledWith({
			runId: "run-1",
			sessionId: "server-session-1",
			stepInstanceKey: "inspect",
			attemptNumber: 1,
			expectedVersion: 10,
			idempotencyKey: expect.any(String),
			facts: { "step.status": "completed" },
			contextSnapshotId: "snapshot-1",
			contextPackId: "pack-1",
			contextSnapshotHash: "a".repeat(64),
			contextPackHash: "b".repeat(64),
			fallbackEdgeId: null,
			fallbackRationale: null,
			evidenceBindings: [],
		});

		await commands.get("tako-resolve-gate")?.(
			"approval approved Approved by owner",
			ctx,
		);
		expect(mocks.resolveAgenticDeliveryHumanGate).toHaveBeenCalledWith({
			runId: "run-1",
			sessionId: "server-session-1",
			stepInstanceKey: "approval",
			selectedEdgeId: "approved",
			rationale: "Approved by owner",
			expectedVersion: 11,
			idempotencyKey: expect.any(String),
		});
	});

	it("collects and injects governed local Context without caller JSON, then auto-resumes exact durable confirmation", async () => {
		const { commands, pi } = setup();
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "active",
			executorPhase: "inspect",
			versionNumber: 12,
			featureDisabled: false,
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		const observations = [
			{
				source_id: "guide",
				provenance: "pi",
				content_hash: "b".repeat(64),
				status: "verified",
				citations: ["GUIDE.md"],
				workspace_observation: { byte_count: 120, head_sha: "c".repeat(40) },
			},
		];
		mocks.collectLocalContext.mockResolvedValue({
			observations,
			documents: [{ content: "local guide" }],
			totalBytes: 11,
		});
		const ctx = commandContext();

		await commands.get("tako-context")?.("inspect", ctx);
		expect(mocks.getAgenticDeliveryContextContract).toHaveBeenCalledWith({
			runId: "run-1",
			sessionId: "server-session-1",
			stepInstanceKey: "inspect",
		});
		expect(mocks.collectLocalContext).toHaveBeenCalledWith(
			expect.objectContaining({ step_instance_key: "inspect" }),
			expect.any(Array),
			expect.any(Function),
		);
		expect(mocks.recordAgenticDeliveryContext).toHaveBeenCalledWith(
			expect.objectContaining({
				stepInstanceKey: "inspect",
				expectedVersion: 12,
				observations,
			}),
		);
		expect(pi.sendUserMessage).toHaveBeenCalledWith(
			expect.stringContaining("local guide"),
			{ deliverAs: "followUp" },
		);

		mocks.storedAgenticRun.versionNumber = 13;
		mocks.getAgenticDeliveryStatus.mockResolvedValueOnce({
			status: "waiting",
			executor_phase: "inspect",
			version: 13,
			next_command: `/tako-resume snapshot-1 ${"a".repeat(64)} inspect`,
			context_confirmation: {
				snapshot_id: "snapshot-1",
				observation_hash: "a".repeat(64),
				status: "confirmed",
			},
			steps: [
				{ step_instance_key: "inspect", latest_attempt_status: "running" },
			],
		});
		await commands.get("tako-resume")?.("", ctx);
		expect(mocks.resumeAgenticDeliveryContext).toHaveBeenCalledWith(
			expect.objectContaining({
				snapshotId: "snapshot-1",
				observationHash: "a".repeat(64),
				expectedVersion: 13,
				observations,
			}),
		);
	});

	it("observes cancellation, acknowledges it explicitly, and cleans retained worktrees", async () => {
		const { commands } = setup();
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "active",
			executorPhase: "executing_approved_plan",
			versionNumber: 4,
			telemetrySequence: 0,
			featureDisabled: false,
			worktrees: [
				{
					workspaceKey: "api",
					repositoryFingerprint: "github:123:cureocity/payments",
					configuredBaseRef: "main",
					overrideBaseRef: null,
					repoRoot: "/work/repo",
					worktreeRoot: "/managed/api",
					relativeWorktreePath: "project-1/run-1/api",
					branchName: "tako/pay-142-api",
					baseSha: "a".repeat(40),
					initialHeadSha: "a".repeat(40),
					effectiveConfigHash: "b".repeat(64),
					lifecycle: "verified",
				},
			],
			completionTests: {},
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		await commands.get("tako-diagnostics")?.(
			"api logs/failure.txt",
			commandContext(),
		);
		expect(mocks.readAndPrepareDiagnostic).toHaveBeenCalledWith(
			"/managed/api",
			"logs/failure.txt",
		);
		expect(mocks.uploadAgenticDeliveryDiagnostic).toHaveBeenCalledWith(
			expect.objectContaining({
				runId: "run-1",
				sessionId: "server-session-1",
				expectedVersion: 4,
				workspaceKey: "api",
				content: "redacted summary",
				confirmed: true,
			}),
		);
		expect(mocks.storedAgenticRun.versionNumber).toBe(5);

		mocks.getAgenticDeliveryStatus.mockResolvedValue({
			run_id: "run-1",
			session_id: "server-session-1",
			status: "cancellation_requested",
			executor_phase: "cancellation_requested",
			version: 5,
			telemetry_sequence: 0,
			cancellation: { id: "cancel-1", status: "requested" },
			next_action: "Acknowledge local stop",
			next_command: "/tako-cancel-ack",
		});
		await commands.get("tako-status")?.("", commandContext());
		expect(mocks.storedAgenticRun.status).toBe("cancellation_requested");
		expect(mocks.acknowledgeAgenticDeliveryCancellation).not.toHaveBeenCalled();

		mocks.acknowledgeAgenticDeliveryCancellation.mockResolvedValue({
			status: "cancelled",
			executor_phase: "cancelled",
			version: 6,
		});
		await commands.get("tako-cancel-ack")?.("", commandContext());
		expect(mocks.storedAgenticRun).toMatchObject({
			status: "cancelled",
			versionNumber: 6,
		});
		expect(mocks.storedAgenticRun.worktrees[0].lifecycle).toBe("cleanup_hold");

		mocks.getAgenticDeliveryStatus.mockResolvedValue({
			run_id: "run-1",
			session_id: "server-session-1",
			status: "cancelled",
			executor_phase: "cancelled",
			version: 6,
			reauthorization_required: false,
			cleanup_workspaces: [
				{
					workspace_key: "api",
					repository_fingerprint: "github:123:cureocity/payments",
					branch_name: "tako/pay-142-api",
					relative_worktree_path: "project-1/run-1/api",
					lifecycle: "cleanup_hold",
				},
			],
		});
		mocks.cleanupAgenticWorktree.mockResolvedValue({
			workspaceKey: "api",
			repositoryFingerprint: "github:123:cureocity/payments",
			branchName: "tako/pay-142-api",
			relativeWorktreePath: "project-1/run-1/api",
			finalHeadSha: "a".repeat(40),
			clean: true,
			removed: true,
			retainedBranch: true,
			status: "completed",
			errorCode: null,
		});
		mocks.recordAgenticDeliveryCleanup.mockResolvedValue({
			version: 7,
			all_cleaned: true,
		});
		await commands.get("tako-cleanup")?.("", commandContext());
		expect(mocks.recordAgenticDeliveryCleanup).toHaveBeenCalledWith(
			expect.objectContaining({
				idempotencyKey: "cleanup:run-1:api:6:completed",
			}),
		);
		expect(mocks.clearActiveAgenticRun).toHaveBeenCalledWith(
			"run-1",
			undefined,
			"org-123",
			"pi-session-1",
		);
	});

	it("requires explicit reconciliation before a replacement key owns the session", async () => {
		const { commands } = setup();
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "active",
			executorPhase: "executing_approved_plan",
			versionNumber: 4,
			telemetrySequence: 0,
			featureDisabled: false,
			worktrees: [],
			completionTests: {},
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		mocks.getAgenticDeliveryStatus.mockResolvedValue({
			run_id: "run-1",
			session_id: "server-session-1",
			status: "active",
			executor_phase: "executing_approved_plan",
			version: 4,
			reauthorization_required: true,
			next_command: "/tako-reconnect",
		});
		await commands.get("tako-status")?.("", commandContext());
		expect(mocks.storedAgenticRun.reauthorizationRequired).toBe(true);

		mocks.reauthorizeAgenticDeliverySession.mockResolvedValue({
			status: "active",
			executor_phase: "executing_approved_plan",
			version: 5,
			reauthorization_required: false,
			lifecycle_resumed: false,
		});
		await commands.get("tako-reconnect")?.("", commandContext());
		expect(mocks.reauthorizeAgenticDeliverySession).toHaveBeenCalledWith(
			expect.objectContaining({
				runId: "run-1",
				sessionId: "server-session-1",
				expectedVersion: 4,
			}),
		);
		expect(mocks.storedAgenticRun).toMatchObject({
			reauthorizationRequired: false,
			versionNumber: 5,
		});
	});

	it("does not finish an in-flight status or reconnect after logout", async () => {
		const active = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "active",
			executorPhase: "executing_approved_plan",
			versionNumber: 4,
			telemetrySequence: 0,
			featureDisabled: false,
			reauthorizationRequired: true,
			worktrees: [],
			completionTests: {},
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		mocks.storedAgenticRun = active;
		let resolveStatus!: (value: any) => void;
		mocks.getAgenticDeliveryStatus.mockImplementationOnce(
			() => new Promise((resolve) => (resolveStatus = resolve)),
		);
		const { commands } = setup();
		const ctx = commandContext();

		const status = commands.get("tako-status")?.("", ctx);
		await vi.waitFor(() =>
			expect(mocks.getAgenticDeliveryStatus).toHaveBeenCalledOnce(),
		);
		await commands.get("tako-logout")?.("", ctx);
		resolveStatus({
			run_id: "run-1",
			session_id: "server-session-1",
			status: "active",
			executor_phase: "executing_approved_plan",
			version: 5,
			reauthorization_required: false,
		});
		await status;
		expect(mocks.saveActiveAgenticRun).not.toHaveBeenCalled();
		expect(mocks.startAgentTelemetryReporter).not.toHaveBeenCalled();

		mocks.storedAgenticRun = active;
		let resolveReconnect!: (value: any) => void;
		mocks.reauthorizeAgenticDeliverySession.mockImplementationOnce(
			() => new Promise((resolve) => (resolveReconnect = resolve)),
		);
		const second = setup();
		const reconnect = second.commands.get("tako-reconnect")?.("", ctx);
		await vi.waitFor(() =>
			expect(mocks.reauthorizeAgenticDeliverySession).toHaveBeenCalledOnce(),
		);
		await second.commands.get("tako-logout")?.("", ctx);
		resolveReconnect({
			status: "active",
			executor_phase: "executing_approved_plan",
			version: 5,
		});
		await reconnect;
		expect(mocks.saveActiveAgenticRun).not.toHaveBeenCalled();
		expect(mocks.startAgentTelemetryReporter).not.toHaveBeenCalled();
	});

	it("records Workspace tests, proposes one completion, and explicitly finalizes", async () => {
		const { commands, pi } = setup();
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "active",
			executorPhase: "executing_approved_plan",
			versionNumber: 2,
			featureDisabled: false,
			worktrees: [
				{
					workspaceKey: "api",
					repositoryFingerprint: "github:123:cureocity/payments",
					configuredBaseRef: "main",
					overrideBaseRef: null,
					repoRoot: "/work/repo",
					worktreeRoot: "/managed/api",
					relativeWorktreePath: "project-1/run-1/api",
					branchName: "tako/pay-142-api",
					baseSha: "a".repeat(40),
					initialHeadSha: "a".repeat(40),
					effectiveConfigHash: "b".repeat(64),
					lifecycle: "verified",
				},
			],
			completionTests: {},
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		pi.exec.mockImplementation(async (command: string, args: string[]) => ({
			stdout:
				command === "git" && args.includes("rev-parse")
					? `${"f".repeat(40)}\n`
					: "1 passed\n",
			stderr: "",
			code: 0,
		}));
		const ctx = commandContext();

		await commands.get("tako-agentic-test")?.(
			"api bun test --token supersecretvalue",
			ctx,
		);
		expect(pi.exec).not.toHaveBeenCalled();
		expect(mocks.storedAgenticRun.completionTests).toEqual({});

		await commands.get("tako-agentic-test")?.(
			"api git -C /managed/api push --force origin feature",
			ctx,
		);
		expect(pi.exec).not.toHaveBeenCalled();
		expect(mocks.storedAgenticRun.completionTests).toEqual({});

		await commands.get("tako-agentic-test")?.("api bun test", ctx);
		expect(mocks.storedAgenticRun.completionTests.api[0]).toMatchObject({
			command: "bun test",
			status: "passed",
			headSha: "f".repeat(40),
		});

		await commands.get("tako-complete")?.("snapshot-1", ctx);
		expect(mocks.proposeAgenticDeliveryCompletion).toHaveBeenCalledWith(
			expect.objectContaining({
				runId: "run-1",
				contextSnapshotId: "snapshot-1",
				expectedVersion: 2,
			}),
		);

		await commands.get("tako-finalize")?.("review-2", ctx);
		expect(mocks.finalizeAgenticDeliveryCompletion).toHaveBeenCalledWith(
			expect.objectContaining({
				runId: "run-1",
				approvalRequestId: "review-2",
				expectedVersion: 9,
			}),
		);
		expect(mocks.storedAgenticRun).toMatchObject({
			status: "completed",
			executorPhase: "completed",
			versionNumber: 11,
		});
	});

	it("persists emergency-off when an Agentic mutation observes it first", async () => {
		const { commands, events } = setup();
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "active",
			executorPhase: "executing_approved_plan",
			versionNumber: 10,
			telemetrySequence: 0,
			featureDisabled: false,
			worktrees: [],
			completionTests: {},
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		await events.get("session_start")?.(
			{ reason: "startup" },
			commandContext(),
		);
		mocks.finalizeAgenticDeliveryCompletion.mockRejectedValue(
			new Error("feature_disabled:agent_profiles_v2"),
		);
		await commands.get("tako-finalize")?.("review-1", commandContext());
		expect(mocks.storedAgenticRun).toMatchObject({
			runId: "run-1",
			featureDisabled: true,
		});
		expect(mocks.stopTelemetry).toHaveBeenCalled();
	});

	it("times out a stuck reconciliation and records a safe Debug status", async () => {
		vi.useFakeTimers();
		mocks.panelSettings = { ...mocks.panelSettings, debug: true };
		mocks.getAgenticDeliveryStatus.mockImplementationOnce(
			() => new Promise(() => {}),
		);
		const { commands } = setup();
		const notify = vi.fn();
		const ctx = { ...commandContext(notify), mode: "tui" };

		try {
			const status = commands.get("tako-status")?.("", ctx);
			await Promise.resolve();
			expect(renderPanel(ctx).join("\n")).toContain("RECONCILE   running");
			await vi.advanceTimersByTimeAsync(10_000);
			await status;
			expect(mocks.getAgenticDeliveryStatus).toHaveBeenCalledWith(
				"pi-session-1",
				"",
				10_000,
			);
			const delayed = renderPanel(ctx).join("\n");
			expect(delayed).toContain("RECONCILE   timeout");
			expect(delayed).toContain("reconcile_timeout");
			expect(notify).toHaveBeenCalledWith(
				"Could not reconcile Agentic Delivery: request timed out; retry with /tako-status.",
				"error",
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it("reconciles /tako-status without claiming a lifecycle mutation", async () => {
		const { commands } = setup();
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "provisioning",
			executorPhase: "provisioning",
			versionNumber: 1,
			telemetrySequence: 0,
			featureDisabled: false,
			worktrees: [],
			completionTests: {},
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		const notify = vi.fn();
		await commands.get("tako-status")?.("", commandContext(notify));

		expect(mocks.getAgenticDeliveryStatus).toHaveBeenCalledWith(
			"pi-session-1",
			"run-1",
			10_000,
		);
		expect(mocks.saveActiveAgenticRun).toHaveBeenCalledWith(
			expect.objectContaining({
				featureDisabled: false,
				status: "provisioning",
			}),
		);
		expect(notify).toHaveBeenCalledWith(
			expect.stringMatching(/provisioning[\s\S]*\/tako-status PAY-142/),
			"info",
		);
	});

	it.each(["idle", "completed"])(
		"releases the active session state after authoritative %s reconciliation",
		async (status) => {
			const { commands, events } = setup();
			mocks.storedAgenticRun = {
				version: 1,
				orgId: "org-123",
				clientId: "client-1",
				piSessionId: "pi-session-1",
				serverSessionId: "server-session-1",
				runId: "run-1",
				taskId: "task-1",
				taskKey: "PAY-142",
				projectId: "project-1",
				projectKey: "PAY",
				repoRoot: "/work/repo",
				status: "provisioning",
				executorPhase: "provisioning",
				versionNumber: 1,
				startNonce: "11111111-1111-4111-8111-111111111111",
				telemetrySequence: 4,
				featureDisabled: false,
				worktrees: [],
				completionTests: {},
				startedAt: "2030-01-01T00:00:00.000Z",
				lastActivityAt: "2030-01-01T00:00:00.000Z",
				updatedAt: "2030-01-01T00:00:00.000Z",
			};
			await events.get("session_start")?.(
				{ reason: "startup" },
				commandContext(),
			);
			mocks.getAgenticDeliveryStatus.mockResolvedValue(
				status === "idle"
					? { status: "idle", reconciled: true, lifecycle_mutated: false }
					: {
							status: "completed",
							executor_phase: "completed",
							run_id: "run-1",
							session_id: "server-session-1",
							version: 2,
							reconciled: true,
							lifecycle_mutated: false,
						},
			);

			await commands.get("tako-status")?.("", commandContext());

			expect(mocks.stopTelemetry).toHaveBeenCalled();
			if (status === "idle") {
				expect(mocks.clearActiveAgenticRun).toHaveBeenCalledWith(
					"run-1",
					undefined,
					"org-123",
					"pi-session-1",
				);
				expect(mocks.saveActiveAgenticRun).not.toHaveBeenCalled();
			} else {
				expect(mocks.clearActiveAgenticRun).not.toHaveBeenCalled();
				expect(mocks.saveActiveAgenticRun).toHaveBeenCalledWith(
					expect.objectContaining({ status: "completed" }),
				);
			}
		},
	);

	it("does not apply Takonaut shell policy without an active Run", () => {
		const { events } = setup();
		mocks.storedAgenticRun = null;

		const result = events.get("tool_call")?.(
			{
				toolName: "bash",
				input: { command: "bun test --focused-migration-pinning" },
			},
			commandContext(),
		);

		expect(result).toBeUndefined();
	});

	it("blocks execution tool calls after emergency-off or cancellation is observed", () => {
		const { events } = setup();
		mocks.storedAgenticRun = {
			orgId: "org-123",
			piSessionId: "pi-session-1",
			runId: "run-1",
			projectId: "project-1",
			status: "active",
			featureDisabled: true,
			worktrees: [],
		};
		const emergency = events.get("tool_call")?.(
			{ toolName: "bash", input: { command: "echo unsafe" } },
			commandContext(),
		);
		expect(emergency).toMatchObject({ block: true });

		mocks.storedAgenticRun = {
			...mocks.storedAgenticRun,
			featureDisabled: false,
			status: "cancellation_requested",
		};
		const cancellation = events.get("tool_call")?.(
			{ toolName: "write", input: { path: "README.md" } },
			commandContext(),
		);
		expect(cancellation).toMatchObject({ block: true });
	});

	it("preserves local state and stops telemetry after feature disable", async () => {
		const { commands, events } = setup();
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "provisioning",
			executorPhase: "provisioning",
			versionNumber: 1,
			featureDisabled: false,
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		await events.get("session_start")?.(
			{ reason: "startup" },
			commandContext(),
		);
		mocks.getAgenticDeliveryStatus.mockRejectedValue(
			new Error("feature_disabled:agent_profiles_v2"),
		);
		const notify = vi.fn();
		await commands.get("tako-status")?.("", commandContext(notify));

		expect(mocks.saveActiveAgenticRun).toHaveBeenCalledWith(
			expect.objectContaining({ featureDisabled: true, runId: "run-1" }),
		);
		expect(mocks.clearActiveAgenticRun).not.toHaveBeenCalled();
		expect(mocks.stopTelemetry).toHaveBeenCalled();
		expect(notify).toHaveBeenCalledWith(
			expect.stringContaining("disabled"),
			"warning",
		);
	});

	it("recovers the current Pi session and cleans telemetry/client on shutdown", async () => {
		const { events } = setup();
		mocks.panelSettings = { ...mocks.panelSettings, debug: true };
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "run-1",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "provisioning",
			executorPhase: "provisioning",
			versionNumber: 1,
			startNonce: "11111111-1111-4111-8111-111111111111",
			telemetrySequence: 12,
			featureDisabled: false,
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		const ctx = { ...commandContext(), mode: "tui" };
		await events.get("session_start")?.({ reason: "startup" }, ctx);
		expect(mocks.startAgentTelemetryReporter).toHaveBeenCalledOnce();
		const reporterOptions = mocks.startAgentTelemetryReporter.mock.calls[0][0];
		expect(reporterOptions.initialSequence).toBe(12);
		const telemetrySnapshot = {
			runId: "run-1",
			sessionId: "pi-session-1",
			sequence: 13,
			observedAt: "2030-01-01T00:00:00.000Z",
			instances: [],
		};
		await reporterOptions.report(telemetrySnapshot);
		expect(mocks.reportAgentTelemetry).toHaveBeenCalledWith(
			telemetrySnapshot,
			10_000,
		);
		reporterOptions.onSequence(13);
		expect(mocks.saveActiveAgenticRun).toHaveBeenCalledWith(
			expect.objectContaining({ telemetrySequence: 13 }),
		);
		reporterOptions.onStart(13);
		expect(renderPanel(ctx).join("\n")).toContain("TELEMETRY   running");
		expect(renderPanel(ctx).join("\n")).toContain("seq 13");
		reporterOptions.onSkip(13);
		expect(renderPanel(ctx).join("\n")).toContain("skipped 1");
		reporterOptions.onError(new Error("telemetry_timeout"), 13, 10_000);
		const delayed = renderPanel(ctx).join("\n");
		expect(delayed).toContain("TELEMETRY   timeout");
		expect(delayed).toContain("telemetry_timeout");

		await events.get("session_shutdown")?.({ reason: "quit" }, ctx);
		expect(mocks.stopTelemetry).toHaveBeenCalledOnce();
		expect(mocks.close).toHaveBeenCalledOnce();
	});

	it("ignores callbacks from an old reporter after a new Run owns the session", async () => {
		const { events } = setup();
		mocks.storedAgenticRun = {
			version: 1,
			orgId: "org-123",
			clientId: "client-1",
			piSessionId: "pi-session-1",
			serverSessionId: "server-session-1",
			runId: "old-run",
			taskId: "task-1",
			taskKey: "PAY-142",
			projectId: "project-1",
			projectKey: "PAY",
			repoRoot: "/work/repo",
			status: "provisioning",
			executorPhase: "provisioning",
			versionNumber: 1,
			startNonce: "11111111-1111-4111-8111-111111111111",
			telemetrySequence: 5,
			featureDisabled: false,
			startedAt: "2030-01-01T00:00:00.000Z",
			lastActivityAt: "2030-01-01T00:00:00.000Z",
			updatedAt: "2030-01-01T00:00:00.000Z",
		};
		await events.get("session_start")?.(
			{ reason: "startup" },
			commandContext(),
		);
		const reporterOptions = mocks.startAgentTelemetryReporter.mock.calls[0][0];
		mocks.storedAgenticRun = {
			...mocks.storedAgenticRun,
			runId: "new-run",
			taskId: "task-2",
			taskKey: "PAY-143",
			telemetrySequence: 0,
			featureDisabled: false,
		};
		mocks.saveActiveAgenticRun.mockClear();

		reporterOptions.onSequence(6);
		reporterOptions.onFeatureDisabled(
			new Error("feature_disabled:agent_profiles_v2"),
		);

		expect(mocks.saveActiveAgenticRun).not.toHaveBeenCalled();
		expect(mocks.storedAgenticRun.runId).toBe("new-run");
		expect(mocks.storedAgenticRun.featureDisabled).toBe(false);
	});
});
