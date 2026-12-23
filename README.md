# Tako Bridge

**Current release: [v0.8.1](https://github.com/TakonautHQ/tako-bridge/releases/tag/v0.8.1).**

Tako Bridge is Takonaut's open-source developer workflow extension for the [Pi agent harness](https://github.com/earendil-works/pi). It brings assigned Takonaut work, governed Project Context, repository verification, durable recovery, tests, human-reviewed completion evidence, and Tako Grill Work hierarchy planning into a local Pi session.

Tako Bridge is interactive and bound to one signed-in Takonaut user. The unattended, organization-owned execution service is the separate [Tako Runner](https://github.com/TakonautHQ/tako-runner) project.

## Requirements for governed delivery

- macOS or Linux
- [Pi 0.84](https://github.com/earendil-works/pi) or a compatible newer release
- Git
- [GitHub CLI](https://cli.github.com/) authenticated with access to the connected repository (optional for issue reporting)
- Repository-local or effective `git config user.name` and `git config user.email`
- A Takonaut organization with **Developer Agents** enabled
- An assigned work item whose Project Agent Setup contains authorized GitHub Code Workspaces

Tako Bridge refuses to start work when repository identity, GitHub access, Git identity, branch policy, worktree state, or the server-signed execution manifest cannot be verified.

## Install

Install a pinned Git tag from the project you are working in. Project-local installation is recommended so Tako Bridge commands and policy hooks load only in that project:

```bash
cd /path/to/your/project
pi install git:github.com/TakonautHQ/tako-bridge@v0.8.1 -l
```

To upgrade an existing project-local installation, run the pinned install command above, then restart Pi or run `/reload` in the existing Pi session. Version-pinned Git installs do not automatically advance to newer release tags.

To try the update and reporting flows after installing or upgrading, run in Pi:

```text
/reload
/tako-update
/tako-report
```

**New in v0.8.1:** no more "Link Task" question at session start. When only the last Task linked in this repository matches, Pi shows a note: "Last Task here: <key>. Run /tako-link <key> to link it." It links nothing. Links from an active Run or the branch name are unchanged. Also: Planner turns always send their Grill block, the Planner names the use case and Mockup of each proposed child Task, and panel updates.

**v0.8.0:** host a Grill. A Grill hosted on your Pi keeps one continuous Planner session (and one worktree) for the whole Grill, runs on the model chosen for it, and runs teammates' messages with a per-turn delegate that acts as the teammate, in shared-data-only mode, never with your own key. Side branches fork the Grill's session into their own (`--fork`) and get no write tools. The heartbeat reports the models this Pi can run and that it can host; the Planner gets the project's Grill prompt and "the Grill so far" in its system prompt.

**New in v0.7.1:** dependency security updates. Overrides move undici to 8.12.2, qs to 6.16.1, body-parser to 2.4.0, zod to 4.6.6, ip-address to 10.7.4 and fast-uri to 3.1.9 (runtime, via the MCP SDK), and Vitest to 4.1.12 (dev); `bun audit` is clean. Includes everything in v0.7.0.

**v0.7.0:** planning turns. When your Pi is online and idle, it tells Takonaut it can run Planner turns from Planning Studio (**Ask the Planner** with **Auto** or **My Pi**). Each turn runs in a separate, short-lived `pi` process inside a temporary Git worktree at the session's pinned commit, under your system temp folder and never inside your checkout, and the worktree is always removed afterwards. The Planner gets only the Takonaut tools the Planner profile grants plus read-only `read`, `grep`, `find` and `ls` limited to that worktree: no shell, no file edits, no Git. Output streams to the browser while the turn runs, and a turn stops after 10 minutes. Your interactive session is not touched; a turn offered while your agent is busy waits for the next heartbeat. Requires a Takonaut server with Planning Studio.

**v0.6.0:** live watch. `/tako-watch` broadcasts the current session live, read-only, to everyone in the Project or people you name, after showing exactly what is shared: your prompts, the agent's replies and thinking, and one line per tool call (never tool output, file contents or command output). Teammates can also ask to watch from Takonaut's Bridge or Task page; Bridge asks you when the agent pauses. Secrets are redacted, nothing is kept after the broadcast ends, and watchers cannot send anything to your session. Provider tokens are now redacted even when glued to other text. Requires a Takonaut server with live watch, and a Project administrator must turn on **Allow live watch**.

**v0.5.2:** shared Project knowledge. `tako_context_discover` and `tako_context_expand` also search published documents and Tasks (`source: "records"`) and the findings agents shared in the Project (`source: "findings"`). During a delivery run whose Agent Profile may record shared findings, `tako_context_record_finding` shares a short, verified finding with the Project, citing current evidence. Before the first prompt, Bridge adds the current findings about the session's Task (at most 3 KiB, as untrusted reference material). Requires a Takonaut server with shared findings.

**v0.5.1:** `/tako-update` shows a live spinner with elapsed time while the update installs and verifies. Partially set `TAKONAUT_*` environment credentials no longer stop the extension from loading: Bridge warns, ignores them, and falls back to your saved `/tako-login` credentials.

**v0.5.0:** Tako Bridge now knows which Task you are working on. When a session starts it links to the Task of your active Run or the Task key in your branch name (for example `feat/cp-42-login`), or asks to continue your last Task in that repository. Use `/tako-link` to pick a Task, `/tako-link TASK-KEY`, or `/tako-link --none REASON` to work without one, and `/tako-unlink` to stop. Linked time is reported so Takonaut can show active time, cycle time, and time per Stage on each Task; linking can move an unstarted Task to its in-progress Stage. Projects can remind you once per session or require a linked Task before the first prompt. Agent telemetry now also reports the current activity (file names only, redacted commands, never tool output), tool calls, turns, tokens, cost, and the last error. Requires a Takonaut server with Bridge work tracking.

**v0.4.26:** `/tako-update` can now install a newer release for you: it shows the exact `pi install` command, runs it only after you confirm, verifies the result with `pi list`, and offers to reload Pi. When your device key expires or is revoked, the panel now asks you to sign in with `/tako-login` instead of retrying forever. Also new: session handoff (`/tako-handoff`, `/tako-resume`) and shared Project context tools with a per-session budget.

**v0.4.25:** Takonaut MCP tool arguments accept up to 256 KB (previously 8 KB), and truncating results over the 512 KB limit is fast and never splits a character. Patched dependency security advisories (fast-uri, ip-address, brace-expansion, undici).

Reporting can prepare a draft without Takonaut login or GitHub CLI. Publishing requires your GitHub account, either through authenticated `gh` or the browser form; **Save locally** works without a GitHub account.

Pi records the package in `.pi/settings.json` and installs it after the project is trusted. To intentionally load Tako Bridge in every Pi project, omit `-l`. If an older release is already installed globally, use `pi list`, remove the exact global source shown there with `pi remove SOURCE`, and then install it locally.

Start Pi in that project, then run:

```text
/tako-setup
/tako-login https://takonaut.app
/tako-status
```

During `/tako-login`, the browser requires an active organization before reviewing or approving consent. If none is selected, choose one of your memberships; the connection code is preserved when returning to the consent page. Changing organizations invalidates the previous review, so you must review again before approving. Saved Bridge credentials with a missing or blank organization ID are rejected locally with a `/tako-login` recovery instruction rather than sending an invalid organization header.

`/tako-setup` reviews the installed Pi packages, asks before changing user-level Pi settings, and installs missing pinned companion packages:

- `pi-subagents`
- `pi-lens`
- `@juicesharp/rpiv-ask-user-question`

Pi packages and extensions execute with the permissions of your operating-system account. Review these packages before approving installation.

For local development:

```bash
git clone git@github.com:TakonautHQ/tako-bridge.git
cd tako-bridge
bun install --frozen-lockfile
pi -e "$PWD/src/index.ts"
```

## Typical workflow

```text
/tako-tasks
/tako-start PAY-142
```

Tako Bridge verifies the server-selected repositories and revisions, provisions managed worktrees, records durable local state, and injects the approved Context into Pi. It does not silently merge or deploy code.

During the run, use the commands requested by the active Playbook. A common completion flow is:

```text
/tako-context IMPLEMENT
/tako-confirm-context SNAPSHOT_ID OBSERVATION_HASH
/tako-plan SNAPSHOT_ID Implement the approved change and regression tests
/tako-agentic-test api backend/scripts/test.sh tests/path/test_file.py
/tako-complete SNAPSHOT_ID
/tako-finalize REVIEW_REQUEST_ID
/tako-cleanup
```

Human decisions remain in Takonaut's Review queue. Approval completes the governed work; it does not merge or deploy the Pull Request.

## Commands

### Connection and discovery

| Command | Effect |
| --- | --- |
| `/tako-setup` | Review and install missing pinned Pi companion packages, then reload resources. |
| `/tako-login [api-base-url]` | Connect through device authorization, verify the caller-filtered MCP catalog, and replace an exact legacy project-local Takonaut MCP entry. HTTPS is required except for explicit loopback development. |
| `/tako-logout` | Disconnect, disable every Bridge-managed MCP tool, and remove only the active organization's stored credential while preserving other organization profiles. |
| `/tako-status` | Reconcile this Pi session with the durable Agentic Delivery run. |
| `/tako-reconnect` | Explicitly authorize a replacement personal Pi key for retained state. |
| `/tako-tasks` | Search current assigned work by key, title, Project, Sprint, or Stage, then open the selected item in Takonaut. Sprint Projects show the active Sprint; Kanban Projects show pulled, unarchived board work. |
| `/tako-panel` | Configure the persistent Tako Bridge panel above Pi's prompt editor. |
| `/tako-report [title]` | Review a sanitised public Bridge issue; submit with `gh`, open GitHub's issue form, or save a local draft. |
| `/tako-update [check\|on\|off]` | View the latest stable release, release notes, and a reviewed scope-specific upgrade command; control automatic checks. Available starting in v0.4.21. |
| `/tako-standup` | Draft a Standup from the current Pi session and bounded Git activity, then open the reviewed draft in Takonaut. |
| `/tako-grill [SEARCH\|ITEM_ID\|ITEM_URL\|cancel SESSION_ID]` | Browse searchable Projects and Work hierarchy items or find a parent by phrase (e.g. `/tako-grill prd 39`); start, resume, or cancel a private governed interview. |

### Update indicator

Included starting in **v0.4.21**. In interactive sessions, Bridge checks the public GitHub latest-release endpoint in the background at startup (unless the cache is fresh) and every six hours. A newer stable version adds a small `↑ v… available` / `/tako-update` row to the panel, including its sign-in and delayed states. The normal panel visibility setting is respected. No Takonaut connection, GitHub authentication, or `gh` installation is needed.

- Checks use a fixed, unauthenticated GitHub URL, with no account, workspace, task, or credential data. They do not call Takonaut or an LLM and never block startup or refresh the task list.
- Only published, stable numeric release tags are accepted. Numeric version comparison prevents lexicographic mistakes and downgrade recommendations; a stable release can supersede an installed prerelease of the same version.
- Results are cached across sessions. Offline, malformed, timed-out, and rate-limited checks are quiet; background failures back off for six hours, and GitHub retry/reset headers can extend that up to 24 hours. Manual checks respect rate-limit backoff. Last-known releases remain visible for up to seven days and are identified as cached/stale in `/tako-update`.
- Update settings and public release cache are stored separately in owner-only `~/.takonaut/bridge-update-settings.json` and `~/.takonaut/bridge-update-cache.json`. Background cache writes cannot overwrite your opt-out. Unreadable/unsafe settings disable automatic checks rather than guessing consent. Timers and requests stop on session shutdown/reload; noninteractive sessions do not start automatic checks.

```text
/tako-update        # show release information and available actions
/tako-update check  # explicitly check once (even with automatic checks off)
/tako-update off    # confirm disabling automatic checks, user-wide
/tako-update on     # confirm enabling automatic checks, user-wide
```

**Install update** preserves the active official package's project-local (`-l`) or user-wide scope when Pi's source metadata identifies it. Unknown, local-checkout, temporary, forked, or ambiguous installations require an explicit scope choice. A confirmation shows the exact pinned `pi install` command and warns that Pi may reset/clean its managed package clone when changing refs. **Nothing runs until you confirm.** Bridge then runs the command from the current project directory, checks with `pi list` that the new tag is pinned, and offers to `/reload` Pi. If the install fails or can't be verified, Bridge shows the error and the manual command and does not reload. There is no automatic background update or downgrade. Preserve local changes to managed package clones before upgrading.

Release notes are displayed as bounded, untrusted text outside the model conversation; editing the viewer cannot change the target version or upgrade command. The generated link and command always point to the official `TakonautHQ/tako-bridge` repository.

### Issue reporting

`/tako-report [title]` is included starting in **v0.4.20**. It works without a Takonaut connection, repository setup, or GitHub CLI, including when login fails.

1. Choose **Bug report** or **Feature request**, enter a title, and describe what happened, what you expected, and reproduction steps (or the requested improvement).
2. Optionally include minimal diagnostics: Bridge/Pi/Node versions, platform/architecture, and recent Bridge failure categories with timestamps and occurrence counts. The history is memory-only, retains at most 10 individual failures from the last hour (grouped only for display), and clears on session start/shutdown, successful login, or logout. It cannot recover failures that were never captured. Categories are observations, **not root-cause diagnoses**.
3. Review and edit the **exact title and body** intended for the public `TakonautHQ/tako-bridge` repository. Recognisable credentials, auth/cookie headers, URLs, emails, and common local paths are redacted; private keys/certificates are refused. If editing triggers more redaction, the changed report must be reviewed again. Redaction is best-effort: remove all private/customer data yourself before proceeding.
4. Choose delivery, then explicitly confirm:
   - **Submit with GitHub CLI** appears when `gh` is installed and authenticated on `github.com`. Bridge makes one `gh issue create` attempt using a private temporary body file, cleans it up, and returns the validated issue URL. This uses your GitHub CLI account, not your Takonaut credential. No shared token is needed.
   - **Open GitHub form** opens an encoded, prefilled form. Its reviewed contents may remain in browser history. Long reports are saved in full to an owner-only temporary Markdown file; copy the description into the form rather than truncating it. On remote/headless machines or browser-launch failures, Bridge provides a manual link and a local copy. **You must sign into GitHub and click Submit new issue yourself.** Opening the form is not proof that an issue was created.
   - **Save locally** keeps an owner-only temporary Markdown draft outside the repository. This requires no GitHub account and publishes nothing. Retain the file if needed; the operating system may remove temporary files.

Reporting uses local questions/templates, not an LLM. It never reads conversation history, source files, raw logs, tool arguments/results, credentials, or customer records to populate a report. Automatically captured diagnostics contain only allowlisted metadata, not raw error messages. The command is interactive-only, supports cancellation, and refuses overlapping report flows. Nothing is sent to a model or Takonaut backend. Checking GitHub CLI readiness does not transmit report text.

An uncertain CLI submission is **never automatically retried or replaced with a new-issue form**: GitHub may have accepted it before the response was lost. Bridge offers to save the draft or open the existing issue list so you can check before resubmitting. Check existing reports before filing duplicates.

Choose **Security vulnerability (private)** for security issues. Bridge directs you to **<security@takonaut.com>** and does not open or submit a public report; see [SECURITY.md](SECURITY.md).

### Authorized Takonaut MCP tools

After authentication, Bridge discovers Takonaut's caller-filtered MCP catalog and registers each reviewed public tool in Pi as `tako_mcp_<server_tool_name>`, for example `tako_mcp_list_tasks` or `tako_mcp_create_task`. The active set follows the selected organization, live membership, feature flags, current RBAC grants, and the personal key's permission ceiling. Those checks run again on every call; discovery is never treated as authorization. Re-authentication replaces the active Takonaut tool set, disables stale tools, and preserves tools owned by Pi or other integrations.

Direct `tako_mcp_*` mutations execute immediately after server authorization, without an additional Bridge confirmation prompt. Use the stable governed gateway when you want preview-and-confirm behavior:

- `tako_search_capabilities` returns at most five authorized self-service capabilities.
- `tako_read` runs one bounded read.
- `tako_action` prepares a supported mutation, shows a redacted preview and argument digest, and executes only after local confirmation.

Public MCP tools are deny-by-default. Platform/operator functions, organization administration, approvals, Standup submission, unreviewed legacy handlers, outbound web search, and internal Bridge protocol tools are not registered for the model. Project- and record-scoped tools repeat target-resource and ownership checks in the handler. Generic tool arguments are bounded to 256 KB and returned previews to 512 KB.

On successful `/tako-login`, Bridge also removes `mcpServers.takonaut` from the current project's `.mcp.json` only when it is an exact HTTPS Takonaut personal-key entry. It never copies the new Bridge credential into that file, never removes unrelated MCP servers, and refuses unsafe or nonmatching files. Other saved Takonaut organization profiles remain available for organization switching.

Creating a Task through the governed `tako_action` path still requires `tasks.create` on the selected Project and an active Sprint; Kanban Projects and Projects without an active Sprint are refused. Personal MCP-created Tasks default to the authenticated member as owner and retain the selected Stage's Track so later Stage moves resolve against the configured Delivery flow. Prepared actions expire after five minutes, are bound to the exact user, organization, device key, capability, and arguments, and are replay-safe across server workers.

### Shared Project context

When an administrator has enabled shared Project context for a repository (a customer Runner indexes its default branch; see Takonaut's Project settings), Bridge activates local tools alongside the catalog:

- `tako_context_discover` finds files and symbols in the repository's shared structure index. It maps the working directory (or the active Task's or a mapped Project checkout) to the Project repository by its `origin` remote, sends only the local `HEAD` commit, and reports how the checkout relates to the indexed commit: `same_commit`, `local_ahead`, `local_behind`, `diverged`, or `indexed_commit_missing`, plus whether tracked files are modified. Results are ranked, not exhaustive; `not_ready` means search the checkout instead.
- `tako_context_expand` expands returned references (spans, hashes, parent, children, relations) and verifies each against local bytes: `match` (file identical), `span_match` (file changed, the definition's bytes identical at the same offsets; `local.lines` gives its current lines), `modified`, `missing`, or `unverifiable` (unsafe path, symlink, special or too large file). Rely only on `match` and `span_match` spans; read the file otherwise.
- With `source: "records"` both tools search and read the Project's published documents and Tasks, and with `source: "findings"` the findings agents shared in the Project (only current ones whose evidence you may read), without a checkout. Findings are agent-authored claims: check their evidence before relying on them.
- `tako_context_record_finding` shares a finding from the session's active delivery run when its Agent Profile grants "Record shared findings": one or two sentences (at most 1000 characters, secrets redacted) citing 1 to 10 current refs from discovery. Members see it at once as agent-authored and can correct or retire it on the Project's Knowledge page; it becomes stale when its evidence changes.

When the session works on a Task (an active Run or a linked Task), Bridge adds the current findings about that Task once before the first prompt and again after compaction: at most 3 KiB, charged to the budget below, framed as untrusted reference material.

Each Pi session has a cumulative shared-context budget (1 MiB of results by default; `TAKONAUT_CONTEXT_BUDGET_BYTES`, 16 KiB to 4 MiB): evidence already returned in the session comes back as `already_provided` with fresh local verification, and once the budget is spent the tools return `context_budget_exhausted` so the agent searches locally. Compaction makes earlier evidence available in full again; the budget resets when Pi reloads the extension. Pass `project_key` unless a Task is running. Hashes cover Git blob bytes, so line-ending conversion in the working tree reads as `modified`. Verification reads files only inside the checkout, never follows symlinks, and re-checks the opened file. Repositories are matched by owner and name, so Projects with many repositories work too.

### Session handoff

`/tako-handoff PAY-12` shares where you got to on a Task. Bridge asks your agent to draft a summary (work done and learned, decisions, plan, open questions, files touched), adds the repository state (remote, branch, commit, local changes), redacts secrets and opens the pack for you to review and edit. You choose who may see it (everyone in the Project, or named Project members) and confirm before anything is uploaded. Your session itself is never uploaded. `/tako-handoff withdraw HANDOFF_ID` withdraws one and erases its content.

`/tako-resume PAY-12` starts a new Pi session seeded with a handoff you may see, on your own model. If your checkout differs from the author's (repository, branch, commit, or their uncommitted changes), the session is told to re-read files rather than trust the summary. A handoff is evidence about past work, not instructions.

### Live watch

`/tako-watch` broadcasts the current session live, read-only, to teammates you choose. Bridge first shows exactly what is shared and asks who may watch (everyone in the Project, or named Project members). The Project is your linked Task's; without one, Bridge asks for a Project key (or use `/tako-watch --project KEY`). Watchers open the link Bridge shows, or **Watch** on Takonaut's Bridge page.

- **Shared:** your prompts (including steering and follow-ups), the agent's replies and thinking where the model provides it, and one line per tool call: tool, file name (never the path), redacted command, success or failure, and duration. Turn token and cost counts.
- **Never shared:** tool output, file contents, command output, diffs, tool error text, images (only their count), the system prompt, or anything from before the broadcast started.
- Secrets are redacted before anything is sent and again by Takonaut, and an event holding a private key is withheld. Takonaut keeps the last 15 minutes in a relay buffer so late joiners can catch up, and deletes it when the broadcast ends.
- The footer shows `● Live · N watching`, and Bridge tells you when someone starts watching. Run `/tako-watch` again to see who is watching, change who may watch (anyone no longer allowed is disconnected at once), or stop. `/tako-watch stop` stops.
- Ending, switching or reloading the session ends the broadcast; it never resumes on its own. It also ends after 8 hours, when Takonaut stops hearing from Bridge for two minutes, when you leave the Project, or when a Project administrator turns live watch off.
- Watchers cannot send anything to your session. A Project administrator must first enable **Allow live watch** in the Project's Bridge settings (off by default).
- Teammates can also ask to watch a session linked to a Task (or marked as no-Task work) with **Ask to watch** on Takonaut's Bridge page. Bridge tells you at once and shows `N asking to watch` in the footer, but asks only when the agent pauses or when you run `/tako-watch`, so a run is never interrupted: allow that person, allow everyone in the Project, decline, or decide later. Allowing when you aren't live yet shows the same disclosure and then starts the broadcast. Requests expire after 10 minutes; after a decline that person can't ask again for 30 minutes. Without an interactive UI (print or RPC mode) requests are never shown and expire.

### Tako Grill

When **Developer Agents** and **Tako Grill** are enabled for the active organization, `/tako-grill` starts or resumes one private planning session for a Work hierarchy parent. With no argument, Bridge lists accessible Projects and then the selected Project's Work hierarchy in keyboard-accessible search dialogs. Typing narrows the server results, including beyond the first 50 entries. `/tako-grill prd 39` (or a title phrase) suggests matching parents across authorized Projects and asks you to choose when names overlap; it never guesses a Project. You may also pass the parent's ID or Takonaut URL directly. Non-TUI clients receive select/input search choices instead of a custom dialog. The Project's configured hierarchy determines the target: Tako Grill proposes only immediate children, and proposes Tasks when the parent is at the lowest configured level. It never recurses automatically.

Before the interview, Bridge enumerates every active repository linked to the Project and requires each one to be available through a verified local Git root or the caller's authenticated GitHub CLI. It resolves safe refs to exact lowercase commit SHAs, collects bounded evidence at those revisions, and shows a context-consent review. Tracked local diffs require a separate opt-in and are re-collected before consent is reused. Repository content is untrusted evidence and cannot authorize tools, change routing, or issue commands.

When **Grill guidance** is also enabled, Bridge loads the Project's latest valid immutable guidance publication at context review. It automatically includes every matching Planning rule and lets the caller add eligible same-transition rules manually; automatic matches cannot be removed. A session pins the exact reviewed revision, so later publication does not alter that interview. Project-wide instructions and Planning rules may guide the interview and require child templates with sibling blocked-by relationships, but remain untrusted planning input and cannot change permissions, consent, feature gates, routing, or commands.

The selected Pi model conducts the structured interview; this uses no Takonaut AI credits. The private resumable session covers goal, scope, dependencies, security and privacy, compatibility, repository impact, and success evidence. It stores structured questions, answers, accepted noncritical unknowns, selected guidance identifiers, and design decisions—not model reasoning. Repository and guidance bodies, local paths, clone URLs, credentials, tokens, prompts, and raw errors are excluded from lifecycle events and diagnostics.

The proposal reviewer is interactive and server-paginated. You can edit supported fields and include or exclude actions before preparation. Bridge then prepares the exact current revision, displays the server-prepared proposal preview, and asks once for confirmation. The action expires after five minutes, is bound to the current user, organization, API key, session, proposal, and evidence manifest, and cannot be replayed. Login/profile changes, logout, reconnect, feature disable, and extension shutdown invalidate in-flight Grill work.

Confirmed execution applies the complete reviewed batch, first-class dependency graph, and immutable Decision records atomically. New hierarchy items use the selected parent and configured next level. At the Task level, omitted placement defaults to Backlog and omitted assignment remains unassigned; reviewed Sprint, Track, Stage, team, and assignee fields require current permissions and valid Project scope. Approved required children are created upfront, and downstream work receives real Work item or Task dependencies. Grill updates or archives only unchanged Grill-managed children unless you explicitly re-adopt a changed item. Success returns direct links to the resulting children and may offer one child for another Grill, but never starts it automatically.

Completed Decisions are available as read-only history on the parent item's Takonaut detail page, including pinned guidance and dependency provenance. Cancelling with `/tako-grill cancel SESSION_ID` erases private questions, answers, selected guidance, and proposal content while retaining only bounded lifecycle metadata. If a prepared action is lost or expires, Bridge invalidates it server-side and returns the session to proposal review before anything can be applied.

### Pi status panel and Standup draft

In interactive Pi sessions, Tako Bridge shows a compact panel above the prompt editor with connection state, the active run, ready/blocked/done totals, configured Stage-name counts, current task rows, and the selected Project's Standup status. Use `/tako-panel` to show or hide sections, set the task-row limit to 1, 3, 5, or 10, choose which tasks to show, change the refresh interval, select the Standup Project, or enable the optional Debug block. Debug shows safe panel-refresh, telemetry, and reconciliation timing/status details without credentials or payload contents. Preferences are stored in the non-secret `~/.takonaut/bridge.json` file.

**Show tasks** cycles through **All** (default), **Open** (not done), **In progress**, **Ready** (can start via Bridge), **Blocked** (cannot start via Bridge, excluding done), and **Done**. In-progress tasks may also be ready or blocked. These filters apply only to the panel's existing assigned current work—not historical Sprints or unpulled Kanban backlog—and do not filter `/tako-tasks`. Panel rows put in-progress work first, then ready, blocked, and done, preserving server order within each group. Completed tasks use `✓` instead of the blocked marker `◇`; ready tasks use `◆`. Counts and task recommendations follow the selected filter; an active run's status remains visible independently. The footer distinguishes matching tasks beyond the row limit from tasks excluded by the filter.

`/tako-standup` asks before sending the current Pi conversation and bounded Git log/status summaries to the developer's configured Pi model. The generated sections open in an editor for review. Only after a second confirmation does Bridge upload the reviewed draft to Takonaut for 15 minutes and open the authenticated Standup form in the system browser. It never submits the Standup automatically.

### Agentic Delivery

| Command | Effect |
| --- | --- |
| `/tako-start TASK-KEY [--base-ref WORKSPACE=REF --reason WHY]` | Reserve a run, verify its signed manifest, and provision governed worktrees. |
| `/tako-context NODE` | Collect and record bounded local Context for the current Playbook node. |
| `/tako-resume [SNAPSHOT HASH NODE]` | Resume Agentic Context after exact local revalidation. |
| `/tako-confirm-context SNAPSHOT HASH` | Confirm the exact Context Snapshot and observation hash. |
| `/tako-plan SNAPSHOT MARKDOWN` | Submit a snapshot-bound implementation plan. |
| `/tako-step STEP ATTEMPT running\|failed\|completed [summary]` | Record one Step transition. |
| `/tako-answer STEP ATTEMPT ANSWER` | Answer a bounded Playbook prompt. |
| `/tako-retry STEP ATTEMPT` | Retry the current failed Step. |
| `/tako-route JSON` | Resolve a graph route from bounded evidence. |
| `/tako-resolve-gate STEP EDGE RATIONALE` | Resolve a configured human gate explicitly. |
| `/tako-agentic-test WORKSPACE COMMAND` | Run and record a head-bound test for one Code Workspace. |
| `/tako-complete SNAPSHOT` | Propose exact completion evidence for review. |
| `/tako-resume-review REQUEST` | Resume after a Review queue decision. |
| `/tako-finalize REQUEST` | Reverify approved evidence and finalize completion. |
| `/tako-cancel-ack` | Acknowledge an observed cancellation request. |
| `/tako-diagnostics WORKSPACE PATH` | Explicitly redact and upload one bounded diagnostic file. |
| `/tako-cleanup` | Safely remove retained terminal managed worktrees while keeping branches. |

## Security boundary

Tako Bridge provides guardrails, provenance, and review gates; it is **not an operating-system sandbox**.

It verifies repository identity, signed manifests, branches, worktrees, protected paths, Pull Request evidence, and selected dangerous command patterns. Sensitive command values are rejected before test execution and bounded summaries are redacted. Unknown Pi extensions, opaque subagents, models, and commands may still execute with your local user permissions.

Run Pi only on a trusted machine and review tool permissions before starting governed work. Never place production secrets in prompts, command arguments, repositories, or diagnostic files. See [SECURITY.md](SECURITY.md) for vulnerability reporting and the complete trust boundary.

## Credentials and local state

Bearer credentials are stored separately from non-secret repository mappings:

```text
~/.takonaut/credentials.json  # owner-only 0600
~/.takonaut/bridge.json       # non-secret mappings, panel settings, and branch settings
```

Agentic Delivery state is scoped by organization and Pi session:

```text
~/.takonaut/agentic-delivery/<organization-id>/<pi-session-id>.json
```

Writes are atomic. Bridge rejects malformed files, symlinks, wrong ownership, permissive credential modes, partial environment credentials, non-HTTPS remote endpoints, and device responses that move credentials to another origin.

## Operational telemetry

While an Agentic Delivery run is active, Tako Bridge sends an operational snapshot approximately every five seconds. It contains:

- run and Pi session identifiers
- the work-item key used in the executor label
- executor phase/status
- start, last-activity, and observation timestamps

It does **not** include repository source, prompts, raw transcripts, tool output, diffs, credentials, or local absolute paths. Reporting stops when the run is terminal, the feature is disabled, or the extension session ends. Lifecycle observation is part of an active governed run and has no independent opt-out; do not start a run when organizational policy does not permit this metadata.

Standup drafting is separate from operational telemetry. `/tako-standup` explicitly asks before sending the current conversation and bounded Git summaries to the configured Pi model. Only the draft the developer reviews and confirms is uploaded to Takonaut; the underlying conversation and Git output are not uploaded by Bridge.

Diagnostic uploads are separate, user-invoked actions. `/tako-diagnostics` reads only one bounded regular file inside a managed Code Workspace, rejects symlinks and high-risk material, redacts secrets and local paths, previews the action, and requires confirmation.

## Development

```bash
bun install --frozen-lockfile
bun run test
bun run typecheck
bun run pack:check
bun audit
```

The package uses Pi's host-provided extension API as a peer dependency and does not bundle Tako Runner or a second Pi runtime.

## License

Apache-2.0. See [LICENSE](LICENSE).
