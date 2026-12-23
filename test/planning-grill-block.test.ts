// A planning turn that needs a takonaut-grill block: Pi must send the block
// even when the Planner follows its Profile's Required output, writes the
// block in an earlier assistant message, or leaves it out.
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
	GRILL_BLOCK_RETRY_PROMPT,
	lastGrillBlock,
	needsGrillBlock,
} from "../src/grill-block";
import {
	createPlanningTurnExecutor,
	type PlanningTurnSpawn,
	type SpawnedPlanningProcess,
} from "../src/planning-turn-executor";

class FakeChild extends EventEmitter implements SpawnedPlanningProcess {
	readonly stdin = new PassThrough();
	readonly stdout = new PassThrough();
	readonly stderr = new PassThrough();
	readonly pid = undefined;
	stdinWritten = "";
	constructor() {
		super();
		this.stdin.on("data", (chunk: Buffer) => {
			this.stdinWritten += chunk.toString("utf8");
		});
	}
	kill(): boolean {
		return true;
	}
}

/** Pi's JSON lines for one assistant message: text deltas, then message_end. */
function message(text: string): string {
	const half = Math.ceil(text.length / 2);
	const delta = (d: string) =>
		`${JSON.stringify({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: d } })}\n`;
	return (
		delta(text.slice(0, half)) +
		delta(text.slice(half)) +
		`${JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text }] } })}\n`
	);
}

const BLOCK = '```takonaut-grill\n{"kind": "brief", "gaps": []}\n```';
const BRIEF_TURN =
	"Start this Planning session with an opening brief.\nReply with exactly one fenced block, in this form:\n" +
	"```takonaut-grill\n{ ...JSON as described below... }\n```\nThe block must be valid JSON.";
const ROUND_TURN =
	"Ask the next round.\nEnd your reply with exactly one fenced block, after your Markdown, in this form:\n" +
	"```takonaut-grill\n{ ...JSON as described below... }\n```\nThe block must be valid JSON.";
const CHAT_TURN = "What does the login flow do?";

// One entry per spawned child: the assistant messages it writes, or an exit code.
let script: (string[] | { exit: number })[];
let children: FakeChild[];
let calls: string[][];
let spawn: PlanningTurnSpawn;

beforeEach(() => {
	script = [];
	children = [];
	calls = [];
	spawn = vi.fn((_command, args) => {
		calls.push(args);
		const child = new FakeChild();
		children.push(child);
		const step = script.shift() ?? [];
		setTimeout(() => {
			if (Array.isArray(step)) for (const text of step) child.stdout.write(message(text));
			setTimeout(() => child.emit("exit", Array.isArray(step) ? 0 : step.exit, null), 5);
		}, 5);
		return child;
	});
});

function executor() {
	return createPlanningTurnExecutor({
		getClientConfig: () => ({ serverUrl: "https://takonaut.test", apiKey: "k", orgId: "o" }),
		getModel: () => ({ provider: "anthropic", id: "claude-sonnet" }),
		spawn,
		piCommand: () => ({ command: "/usr/bin/node", args: ["/opt/pi/cli.js"] }),
		toolsExtensionPath: "/opt/pi-extension/planner-tools-extension.ts",
		streamIntervalMs: 5,
	});
}

async function run(instruction: string, extra: Record<string, unknown> = {}) {
	const drafts: string[] = [];
	const result = await executor().run({
		worktreeRoot: "/tmp/worktree",
		instruction,
		grantedTools: [],
		adrSnapshot: null,
		onDraft: (text: string) => drafts.push(text),
		...extra,
	});
	return { output: result.outputMarkdown, drafts: drafts.join("") };
}

const arg = (args: string[], name: string) => args[args.indexOf(name) + 1];

describe("Pi planning turn that needs a takonaut-grill block", () => {
	it("tells the Planner the block replaces the Required output", async () => {
		script = [[BLOCK]];
		await run(BRIEF_TURN);
		expect(children[0]?.stdinWritten).toContain("OUTPUT FORM FOR THIS TURN");
		expect(children[0]?.stdinWritten).not.toContain("Respond in Markdown with your draft thinking");
	});

	it("sends the final message when it has the block (no retry)", async () => {
		script = [[`Here is the brief.\n\n${BLOCK}`]];
		const { output } = await run(BRIEF_TURN);
		expect(output).toBe(`Here is the brief.\n\n${BLOCK}`);
		expect(calls).toHaveLength(1);
	});

	it("re-asks after a Markdown-only reply in the Agent's Required output form (prod 12/03)", async () => {
		const prose = "## Summary\n- Brief.\n\n## Evidence\n- a.py:1\n\n## Open questions\n- Q1 (depends on: none)";
		script = [[prose], [`Sure.\n\n${BLOCK}\n\nAnything else?`]];
		const { output, drafts } = await run(BRIEF_TURN);
		expect(calls).toHaveLength(2);
		expect(children[1]?.stdinWritten).toBe(GRILL_BLOCK_RETRY_PROMPT);
		expect(output).toBe(`${prose}\n\n${BLOCK}`);
		// The retry's reply is not streamed as a draft.
		expect(drafts).not.toContain("Anything else?");
	});

	it("continues the same throwaway session for the retry, and removes it after", async () => {
		script = [["No block."], [BLOCK]];
		await run(BRIEF_TURN);
		const [first, retry] = calls as [string[], string[]];
		expect(first).not.toContain("--no-session");
		expect(arg(retry, "--session-dir")).toBe(arg(first, "--session-dir"));
		expect(arg(retry, "--session-id")).toBe(arg(first, "--session-id"));
		expect(existsSync(arg(first, "--session-dir"))).toBe(false);
	});

	it("continues a hosted session for the retry, without forking again", async () => {
		script = [["No block."], [BLOCK]];
		await run(BRIEF_TURN, { session: { dir: "/tmp/grill/sessions", id: "branch-1", forkFrom: "/tmp/main.jsonl" } });
		const [first, retry] = calls as [string[], string[]];
		expect(first).toContain("--fork");
		expect(retry).not.toContain("--fork");
		expect(arg(retry, "--session-dir")).toBe("/tmp/grill/sessions");
		expect(arg(retry, "--session-id")).toBe("branch-1");
	});

	it("takes the block from an earlier assistant message of the turn (no retry)", async () => {
		script = [[`Draft round.\n\n${BLOCK}`, "The round is above."]];
		const { output } = await run(ROUND_TURN);
		expect(calls).toHaveLength(1);
		expect(output).toBe(`Draft round.\n\n${BLOCK}\n\nThe round is above.\n\n${BLOCK}`);
		expect(output.trimEnd().endsWith(BLOCK)).toBe(true);
	});

	it("asks only once: a retry without a block keeps the first answer", async () => {
		script = [["The brief is ready."], ["Still no block."], [BLOCK]];
		const { output } = await run(BRIEF_TURN);
		expect(calls).toHaveLength(2);
		expect(output).toBe("The brief is ready.");
	});

	it("keeps the first answer when the retry fails", async () => {
		script = [["The brief is ready."], { exit: 1 }];
		const { output } = await run(BRIEF_TURN);
		expect(calls).toHaveLength(2);
		expect(output).toBe("The brief is ready.");
	});

	it("treats a cut-off block (no closing fence) as missing", async () => {
		script = [['Brief:\n\n```takonaut-grill\n{"kind": "brief", "gaps": ['], [BLOCK]];
		const { output } = await run(BRIEF_TURN);
		expect(calls).toHaveLength(2);
		expect(output.endsWith(BLOCK)).toBe(true);
	});

	it("does nothing for a planning turn that asks for no block", async () => {
		script = [["It checks the password."]];
		const { output } = await run(CHAT_TURN);
		expect(calls).toHaveLength(1);
		expect(calls[0]).toContain("--no-session");
		expect(output).toBe("It checks the password.");
		expect(children[0]?.stdinWritten).toContain("Respond in Markdown with your draft thinking");
	});
});

describe("lastGrillBlock and needsGrillBlock", () => {
	it("reads the forms Takonaut reads", () => {
		expect(lastGrillBlock('~~~takonaut-grill\n{"a": 1}\n~~~')).toBe('~~~takonaut-grill\n{"a": 1}\n~~~');
		expect(lastGrillBlock('```json takonaut-grill\r\n{"a": 1}\r\n```')).toContain('{"a": 1}');
		expect(lastGrillBlock('  ```takonaut-grill\n{"a": 1}```')).toBe('```takonaut-grill\n{"a": 1}```');
		expect(lastGrillBlock("```json\n{}\n```")).toBeNull();
		expect(lastGrillBlock('```takonaut-grill\n{"a": [')).toBeNull();
	});

	it("needsGrillBlock is true only for an instruction that shows the block form", () => {
		expect(needsGrillBlock(BRIEF_TURN)).toBe(true);
		expect(needsGrillBlock(ROUND_TURN)).toBe(true);
		expect(needsGrillBlock(CHAT_TURN)).toBe(false);
		expect(needsGrillBlock("Mention takonaut-grill in passing.")).toBe(false);
	});
});
