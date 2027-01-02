# Patchbay architecture notes

What the code and its tests cannot say by themselves: why a module exists, how the parts fit, and the contracts
between files and mods. Behaviour is pinned by the tests under `mods/*/test/`; a test's name gives the reason for
what it pins.

## Sessions and the live view (`mods/patchbay/lib`)

Everything here is pure: it takes plain snapshots of Herdr (`terminals()`, `agents()`, `spaces()`, `layout()`) and
the store, and returns data. The roles under `mods/patchbay/roles/` and `io/` call Herdr and the disk and act on it.

### From terminals to sessions

One tick goes `live.js` → `session-merge.js` → the sessions every view reads.

- `liveAgents` (`live.js`) turns the terminals into live agent rows. A row is a top-level live terminal whose
  program Herdr knows as an agent; a child of a live terminal and a side branch are not rows. Each row carries a
  conversation id when one is known, else a process-scoped bare id (`bareId`: the address and the pid). The
  conversation id is read only for the agents whose logs Patchbay reads (Claude, Codex), in this order: Revive's
  `revive.session` label, the chat's binding, the pid map that `io` built from the agents' own files.
- A row also has its place (space and tab ids and names, on screen, settled), Herdr's status word, the terminals
  it started (`children.js`) and two folders: `cwd`, where the session started (Revive's `revive.cwd` first), and
  `dir`, where its process works now (its worktree).
- `liveShells` gives the plain shells (a shell in front, no agent in its tab), for their own rows.
- `liveSessions` joins the rows with the log facts (`factsById`, from the log parsers) and the store. A live agent
  whose log is not read yet gets `stubFacts`: Herdr's state decides and the tab names it. A session the owner has not
  placed in a known project goes to the project of the folder it works in (`placeForSpace`: the cwd under a project's
  folder, repos or worktree roots, the deepest wins), so a session started from another project's space still lands
  where its folder is; a folder outside every project goes by its space (the space name as a project id or folder
  basename), else Other.
- `mergeSessions` (`session-merge.js`) builds one session from facts, record and live state, through
  `sessionState` (`state.js`, spec section 2) for the state the owner sees. The sidebar, the Tasks board and the tabs
  mod read the result; it is published and compared as JSON, so a session's key order is part of the contract
  (`store-bytes.test.js`).
- Helpers in the background. A Claude Code session that launched helpers in the background (`Agent` with
  `run_in_background`) ends its own turn and Herdr calls it idle while they work. The session's live children (its
  background tasks from the log and its child terminals) then decide: while any of them works, `sessionState` says
  working (`childWorking`), unless the session itself waits on the person; the row's second line counts them
  (`status.helpers`) when the session has no activity of its own.
- A quiet agent. Herdr knows a status only when the program reports it (OSC 7501). An agent may never report: Claude
  Code asks the terminal once at start whether it takes reports, waits two seconds, and on silence never reports for
  the life of that process. This happens when many sessions resume at once, and can on any start on a busy computer:
  Claude's `--debug-file` then says `programStatus=no (… no answer)`, and `hc get` gives `status: null`. Herdr marks such a
  terminal `reported: false` with no status word (`reported: true` if a program before it in that terminal reported). `liveAgents` gives that row `quiet: { since }` (when its status was
  last cleared, else when the terminal was made), and `sessionState` then reads the turn from the log instead of taking
  the missing word for idle: a running turn is working, an ended one is done until seen. Only log records newer than
  `since` count, so a turn cut by a restart is not working. An agent that reports keeps Herdr's word. What the log
  cannot say is a permission prompt: a quiet agent waiting on one shows as working. The pane header takes the
  sidebar's state for a pane with no status of its own (`paneStatus`).
- `idChanges` and `relink` (`store.js`) follow a terminal whose agent now shows another conversation id (Claude's
  `/clear`, a bare agent whose real id became known), so the record moves with it.

### The store

`store.js` is Patchbay's own memory per session id: names, tasks, the project the owner moved it to, its view,
pins, seen and dismissed marks, the age of bare sessions. A record is made for every live session
(`ensureRecords`) without a project, so the session keeps following its space; only the owner's move (`moveTo`, the
New session window's `claimRecord`) sets `projectId`, always with `movedAt`, which is how `unpinAutoRecords` tells
the owner's placement from an old guess. `pruneRecords` drops auto records (nothing the owner set) a week after
they were last live; the role runs it at most daily, so `liveAt` is a day coarse. `ui` keeps the sidebar's folds
and its last open view (`statusView`: the Status tab's by-status or by-project view).

Fields on a session that other parts rely on: `review` (the MR id a review session was started for, as
`gitlab:group/project!123`, at most `MR_ID_MAX` long; the Tasks board finds the session by it), `idea` and
`ideaAt` (the idea it was started from; the ideas list shows it in work), `view` (null: `config.chat.defaultView`
applies), `pinnedAt` (the sidebar's Pinned section), `unreadAt` (the owner's «mark unread»; newer than `seenAt` it keeps the session in «Ready» until read), `finishedAt` (when Patchbay last saw it stop working; newer than `seenAt` it is unread), `shownAt` (Open on launch "last"), `children`, `activity`
(what a working agent does now, `activity.js`).

### Conversation bindings (sidebar and chat)

The chat confirms which conversation a terminal holds and writes it to shared state (`BINDINGS`), so the chat and
the sidebar agree. A binding belongs to one terminal process in one Patchbay run (`bindingFor`). Across a mod
reload the boot changes but the process may not, so `restoreBinding` asks the process itself: its start time from
`ps` (`PROCESS_START_ARGS`, `processStartMs`) must match the one recorded, and a binding recorded before
`startedAt` existed holds only for a process that started before it. `lib/binding.js` is copied into
`mods/patchbay-chat/binding.js` (`quality/copies.json`).

### Children of a session

`children.js` gives the rows under a session, one shape for two kinds: `"terminal"`, a live terminal Herdr reports
with the session's terminal as its parent (id and address are its address; `what` is the program's name from
`programs.json`); and `"task"`, a background subagent the agent's own log reports as running (`facts.tasks`, filled
only by a parser that knows such tasks, `claude-log.js`). A child's own tab comes only from its `herdr.tab` label,
as a session's does. The menu's "Close terminal" ends only a live child of the session's own terminal
(`killTarget`); "Go to terminal" (`goTarget`) selects its tab and pane, else focuses the agent, else peeks. An agent
opened beside a session unfolds the session once (`unfoldBeside`); a fold made by hand stays.

### Side branches

A side branch (`side.js`) is a hidden fork of a conversation, started by `hc run` in no tab and shown as a small
chat in the right panel. The agents that can branch are the keys of `SIDE_AGENTS` (`sideAgent`): Claude Code
(`claude --resume <id> --fork-session --session-id <new>`, so the branch's conversation id is known before it
starts, `presetConv`) and Codex (`codex fork <id>`, marked `-c patchbay_side=true`; its conversation is learnt
only after the start). Each agent's entry also builds the resume of a saved branch and tells its own launch from
a plain resume (`ours`). A fork is never a session of its own, so the sidebar never lists it; its terminal carries
the `patchbay.side` label naming the session it was forked from, and ideas saved inside a branch go to that
session (`parentOf`). `revived`, `orphans` and `deadBranches` find the branches a restart or a lost entry left
behind, for the role to clean up.

Branches belong to the conversation, not to the tab. `side-records.js` is the model of `side-branches.json`
(`io/side-records.js`, written through `io/doc-save.js` like `ideas.json`): one record per branch the owner
wrote in (`{ id, conv, parent, agent, title, quote, createdAt, cutAt, usedAt }`), newest use first. `rowsFor`
gives a conversation's records for the side chat's list, `lastFree` the one ⌘. opens, both skipping the ids
`busyIds` names (a branch shown in another tab). A record is removed only by hand (`removeRecord`). `quoteCut`
and `titleOf` bound a reply's quote and a record's title (`SIDE_LIMITS`).

### First messages

The New session window appends the session's first message to shared `FIRST`; the sidebar owns its delivery
(`first-message.js`): it finds the terminal that came up for the entry (in the named tab, or a new tab in the
entry's space and folder), types the message once the agent is idle, and removes the entry after success, a closed
tab, or `FIRST_MAX`. An agent that reports no status to Herdr gets the message once its program has been in front
for `FIRST_BARE` (5 s: agents that do report a status do so well within it).

A message is never typed twice and never lost without a word. Before it is typed its entry gets `out: { at, typed }` in
`patchbay.first`, so a stopped script or a reload leaves a trace. While the sender's hold lasts (2 min, made longer at
each look) nobody else touches the entry. An entry with `out` and no sender, or a send that was cut short, is looked for
first (`firstArrived` in `roles/first-arrival.js`, over `settle` of `roles/sure-send.js`): it arrived when the agent's
log has it, or, a new session having no log yet, when the terminal has begun a turn; it is absent when the agent is
idle, has begun no turn and its box is empty, three looks in a row (a log that is there but cannot be read, or an agent that tells Herdr no status and has no
log, proves nothing), and only then is it sent again
(`FIRST_MAX` counts anew from there, for `FIRST_LOOKS_MAX`, 3, such looks); words left in the
box get Enter. When nobody can tell, it is not sent again: the entry goes and the owner is told, with the words on the
clipboard unless another session started it.

### Terminal and Chat views

`view.js` decides which child of the layout's work-view stack (`STACK`) shows, per session. Every switch, wherever
it is clicked, is one shared act `{ id, addr, view, at }` naming the view wanted, never a toggle, so an act read
twice cannot flip twice; `takeAct` takes each act once, newer than a marker seeded from the shared value at start
(the same rules as the menu's act, `MENU_ACT`).
The sidebar keeps the view in the session's record (`setView`); the keys copy, always shown, does the switching and
re-posts an act the sidebar has not kept yet (`resendView`), one per call, as the act is a single shared key.
Whether a tab has an agent the chat reads (`hasChatAgent`) goes by Herdr's app name alone, because session
discovery can lag behind the live agent (Codex's shared daemon most of all). While the chat restarts a tab's
agent it publishes `patchbay.chat.restarting`, and the stack keeps showing the chat (`restartHold`).

A session opens straight in its own view. The stack is one for the window, so the view is chosen in the turn the tab
is: Herdr applies the commands of one turn before it draws, and no frame shows the new tab in the last one's view.

- Whoever opens a tab that is there goes through `openRuns`: `layout.select` first, when another view shows, then the
  tab (`showTab` and `showRuns` in `roles/open-tab.js`; the tab bar, the notices, Ports, Files and the code tabs have a
  copy of it, `open-view.js`). The view comes from `patchbay.tabs`, where `tabsShare` marks a tab that opens in chat
  (`view: "chat"`, the remembered view or the default); the keys copy uses its own, newer one (`viewFor`).
- A new tab appears some tens of milliseconds after `tab.new`, so its view cannot be chosen ahead: the old session
  would be drawn in it. When it needs another view than the one shown, or the chat, `openTab` opens it with
  `focus: false` and posts `patchbay.view.opening` `{ at, view, space, tabName, known }` (`behind`). The keys copy finds
  the tab (`openedTab`, `lib/opening.js`) and shows it together with its view. It then keeps that view for
  `OPENED_HOLD_MS` while the agent starts and its row is unknown or still bare; an agent that never comes up gives the
  tab back to the terminal, where its error is. ⌘J wins over it. A woken session brings its record's view with it.
- A tab Herdr itself changes (⌘1–9, ⌃Tab, its picker) is known only from the redraw that already shows it. The keys
  copy chooses the view in that redraw (`viewOnRedraw`), so the other view is seen for one frame and never for a beat.
  `render` must publish nothing, as `setShared` redraws every mod.
- What is typed right after a session opens stays with it. The chat's box takes the keyboard in the frame the chat
  appears (`retarget`), not a timer later: letters typed before the box is focused are lost. That the chat is back from
  a terminal it learns from `away` in `patchbay.view.debug`, a number the keys copy raises each time the chat gives way
  (the hidden chat draws nothing and cannot see it). While a new tab's agent starts the box is already there
  (`awaitsAgent`), the words go to that tab's agent (`wordsForItsAgent`), and an Enter pressed too early is kept and
  sent once the conversation is open (`chat/early-enter.js`, 20 s at most, only if the words did not change).
- While a clean slate starts a new conversation an Enter waits for it, however long that takes, and says so, not that no
  conversation was found; a kept Enter stops a clean slate that has not cleared yet.
- Every Enter that sends nothing says why by the box (`chat/refused.js`), and the words stay.
- A silent agent in the chat. `agents()` leaves out an agent Herdr has no state for, so the chat works its state out
  itself (`silent.js`, `chat/silent-agent.js`): the agent's program is in front and Herdr has had no word for it for 5 s
  (a starting one may yet report; until then Enter waits). A row marked `asking` means blocked, then the turn in the
  conversation shown decides, then the panel's row (`patchbay.sessions`); the panel marks `asking` only for silent
  agents. Such an agent is live, so its queue is kept. A permission request looks like work in the log, so words wait in
  the queue, and before anything is typed the screen is read, for «send now» too: a dialog holds the message. Stop is
  offered only where `stopsSilent` says so: for an unknown program Herdr presses ctrl+c, which stops Claude but may quit
  another agent. Reports to a silent coordinator wait while its card works or asks, as Herdr cannot refuse for it.

### Open on launch

`startup.js` implements `config.startup`: right after Herdr started, the sidebar selects one session's
tab once ("waiting": the first waiting row with a tab; "last": the session whose tab was shown last). It is a
launch only when Herdr's age at the sidebar copy's start is below `LAUNCH.appAge` seconds (else a reinstall or a
layout switch), and it waits at most `LAUNCH.wait` ms for the sessions to be known. `roles/launch.js` acts on it.

### Files an agent created

`created.js` picks the document (`.md`, `.markdown`, `.txt`) a session just created, from its log parser's
`createdFiles`, for the Files panel: only for the session on screen, the newest of several, never Claude's own
files under `~/.claude`. A read that starts over (`fresh`) is history except what was created since the sidebar
started. A live session whose log is not found yet is looked for often while it is young (`lookDue`), since its
first turn's files open only once its log is read.

### Reading a log's tail

`tail.js` reads a log as its last cap bytes, then only what is appended: `planRead` plans `{ start, fresh }` from
the offset read up to, and `takeLines` keeps whole lines and the new offset, counting bytes so a multi-byte
character cut by a read is neither lost nor read twice.

## Agent logs and activity (`mods/patchbay/lib`)

These files read what the agents write and turn it into plain facts. They are pure, just like the sessions files.

### Two log parsers, one shape

`claude-log.js` parses a Claude Code session log (`.jsonl`), and `codex-log.js` parses a Codex rollout (`.jsonl`
text, already decompressed). Each parser is incremental. `push(line)` takes one line at a time, and `facts()` can be
asked at any point. It returns null until there is a session: for Claude, a human message (or, with `partial`, any
record or title, since a log's tail may hold no human message); for Codex, the first `session_meta`. Both give the
same `SessionFacts` shape. Claude's parser also adds `askText`, `pendingTool`, `createdFiles` and `tasks`. Both give
`turnState` (`running`, `ended` or null): for Claude a human message, a tool call and a tool result keep the turn
running, and so does the notice of a background task that wakes the agent; a reply that is not a tool call, the log's `turn_duration` record and the interrupt note end it. The summary written when a conversation is compacted (`isCompactSummary`) is no
message from the person and is skipped like a meta record. The two parsers share `log-time.js`: a record's time widens the session's `firstAt` and `lastAt`.

What Claude Code writes is split three ways:
- `claude-tools.js` holds the tool uses and their results: the summary a permission shows, the activity, and the
  files created;
- `claude-tasks.js` holds the background subagents;
- `claude-log.js` holds the turns and replies.

### A finished turn with a command left

Claude Code keeps saying `working` to Herdr after its turn while a background command lives, also one that went to the
background by itself after its time ran out. A session rests though Herdr says `working` when two witnesses agree:
the log's turn is over (`turnState` `ended`), and Claude's own word (`terminals()[…].report.msg`) names nothing but
commands: "1 shell still running", also monitors (`commandsLeft`, `lib/commands-left.js`; the chat's copy is in
`agents/claude/`). Any other word, an agent in the list, or no word leaves the session working: a false "finished" is
worse than a false "working". The start of a turn takes the word away at once and puts a record into the log, so either
is enough to be working again; the notice that wakes the agent counts as such a record in both log readers. Codex needs
its log only: its TUI stays `working` while background terminals run.

`sessionState` settles it in one place, so the light, the unread dot, the boards, the limit of working sessions,
`patchbay-state` and the clean slate follow. The session then carries `rests: true` and `commands` (how many are
left); the rows and the cards publish `rests` for those who read Herdr's word themselves: the chat (for a session not
on screen and for an agent whose log it cannot settle), the pane's header and the queue of reports (`statusOf` in
`roles/agent-report.js`). The chat's session on screen is settled by the chat's own reading of the log, by the same rule
(`busyOf`, `settledStatus`), and not within `SETTLE` of a message. A running background subagent still counts as work.
A session with a command left never sleeps by itself, and its coordinator starts no clean slate by itself; a restart
from the chat, which would end the command, is refused as before.

### Activity

`activity.js` is what a working agent is doing, as plain JSON for the sidebar: null, or `{ key, params }`. The key
is the suffix of a `chat.doing.` locale key, and the params fill that key's placeholders, so a new activity needs
its key in both locales. The newest open tool call decides. With no call open, the activity is thinking after a
person's message or a thought, and nothing otherwise. Each value goes through `steady()`, which keeps the same
object while the value stays the same, because the views compare facts by identity (`sameFacts`).
`currentActivity` and `oneLine` are shared: both log parsers track activity with them, and a child task's text
(`taskText`) and a tool's summary (`toolSummary`) are clipped by `oneLine` too. The chat's `clip`
(`patchbay-chat/agents/steps.js`) is a registered copy of `oneLine`.

### Background subagents (Claude Code)

`launchBook` (`claude-tasks.js`) follows the `Agent` (older: `Task`) tool uses through their lifecycle:
- A launch goes to the background on an async result.
- Any other result ends it.
- A task-notification ends it, in whichever of the three record forms the notification arrives.

These record shapes were checked against real Claude Code 2.1.x logs, and the tests in `claude-log.test.js` use
cut-down copies of them. Only launches seen in the part of the log that was read count. A background subagent
writes its own log next to the session's log. `subagentSteps` reads the end of that log for the peek's steps.

### Default model and effort

`models.js` holds the model and effort a new session starts on (Settings → Chat, `config.chat`, used by ⌘T and New
session). It applies to Claude Code only. Codex reads its model list from its own cache on the machine, and the
chat reads that cache only while a session runs. So there is no list to offer before a Codex session starts, and
Codex starts on its own default. `CLAUDE_MODELS` and `CLAUDE_EFFORTS` copy the chat's
`agents/claude/config.js`, because one mod cannot import another. `models.test.js` pins the two as equal.

### A narrow window

Herdr has no minimum window size. So when the window is narrower than the design's 1100 px, the sidebar shrinks
to a rail, and it comes back above 1140 px (`narrow.js`). The keys copy acts on this through `roles/narrow.js`
(`narrowTick`). Widths are in design px (zoom 1), and the window's width comes from `patchbay-tabs`, which publishes
it as `patchbay.window.width`. The rail is drawn from the Status model, not the tree, so a folded world hides its
rows in the tree but never its dot on the rail.

### Comparisons by name

`compare.js` names the comparisons that would read as a negation (`!(x > 0)`). Each name is exactly its bare
operator, so a missing value answers just as the operator does. That is why `!isPositive(n)` is never rewritten as
`n <= 0`.

## Worktrees, new sessions, session rows and menus (`mods/patchbay/lib`)

These files decide; they never run anything. The roles call Herdr, `hc` and git with what they return.

### Finishing a session and clearing worktrees

`worktrees.js` holds every decision of Finish… and Worktree…, and nothing in it deletes. `roles/finish.js` gives it
a `git` runner, `(args) => { code, stdout, stderr }` (`exec("git", args, { timeout })` there, a fake in the tests),
and shows the answers in `ui/worktrees.js`. Every git call is an argument array run with `-C` on the folder it is
about, never a shell line. `removePlan` only says which git commands would remove a worktree, after its checks;
`roles/finish.js` runs them one by one. A query gets `QUERY_TIMEOUT` (a status or rev-list of a big repo), a
removal `REMOVE_TIMEOUT` (`worktree remove` of a big checkout).

The policy is "when in doubt, nothing is removed":
- `inspect` places the folder (its worktree's top, the main repo holding `.git`, git's list with the main worktree
  first) and refuses what it cannot place.
- A check git could not answer is an `unknown` fact, and every unknown counts as a loss, like changes.
- A branch that is not an ancestor of the base may still be saved there by content, with other hashes (a squash or
  rebase merge, after which the remote branch is usually deleted). `worktree-landed.js` (`landedIn`) asks git for
  proof, the first that holds is enough: merging the branch into the base would change nothing (`merge-tree
  --write-tree` gives the base's own tree); every commit of the branch has a patch twin in the base (`rev-list
  --cherry-pick --right-only`, which also counts merge commits, so a merge carrying work of its own is no proof); the
  branch squashed into one commit on its fork point (`commit-tree --no-gpg-sign`, an unreferenced object) has a patch
  twin in the base, which holds when the base later rewrote the same lines. Then the fact is `landed` instead of
  `unmerged`, the push fact is dropped when the base is a remote ref or has nothing unpushed (else the commits still
  count as not sent), and `only` is 0, so the branch goes too. Anything git could not answer (an error, a timeout,
  an old git, text that is not a hash or a count) is no proof. These calls run only for a branch that is not merged
  by ancestry, when Finish…, the worktree list or `patchbay-close` inspects a worktree, never in the background.
  When `HEAD` itself proves nothing, the same three proofs are asked of the branch's own copy from the server,
  `refs/remotes/origin/<the same name>`: a pull request may get more commits there before it is squashed, and then only
  the whole branch has a twin in the base. It counts only when `HEAD` is its ancestor and it differs from its fork point
  (a branch that took its work back proves nothing). The configured upstream is not looked at: it may be the base or
  someone else's branch. A detached worktree has no such branch, and one deleted on the server and pruned here leaves
  nothing to compare: the loss stays, and `patchbay-close` says what to look at (`closeRefusal`). The Worktrees list and
  the disk window ask the same proofs of what this computer already has.
  A pull request's state on the server is not asked: it needs `gh` and the network at every close, and a merged
  pull request says nothing about commits made locally after it.
- A pull request merged on the server moves the base there, not its local copy (`origin/<base>`), so a close would
  compare with a stale base and call a merged branch not merged. At a close (Finish…, `patchbay-close`: `inspect`
  with `fresh`) a branch that neither ancestry nor the content checks prove merged gets one `git fetch --quiet
  --no-tags origin <base>` in the main repo, and the push and merge checks are asked again. Only then, only when the
  base is a remote ref, never for the Worktrees list or in the background. The fetch proves nothing by itself: when
  it fails (no network, a timeout) the first answers stand, and work the base does not hold stays a loss. When the base
  came and still proves nothing, the branch's own `refs/heads/<name>` is fetched the same way, for the commits its pull
  request got on the server. Other remote branches are not fetched, and nothing is pruned.
- `patchbay-close` for a session whose folder git itself says is no repository (the worktree was removed by hand, or
  the folder lost its `.git`): there is nothing git could remove or lose there, so the session only closes and the
  folder, if any, is left as it is. A stale entry for that path in a project repo's worktree list (`prunable`) is
  dropped with a plain `worktree remove`, which git refuses while the folder exists. When git could not be asked
  at all (a throw, a timeout) nothing is known about the folder and the close is refused as before.
- `removePlan` refuses in a fixed order: not listed, the main worktree, locked by git, outside the session's
  `worktreeRoots`, busy, losses unless forced. A busy or locked worktree never goes, not even forced.
- The local branch goes only with the toggle on, for the worktree's own branch when it is not detached, never the
  base, the main worktree's or another worktree's, and only when every commit of it is on a remote or in the base
  (`only` exactly 0; not known counts as not).
- Just before a removal the role asks Herdr's `terminals()` for an agent in the folder (`agentIn`), so an agent
  started since the window opened, a side branch or a sub-agent also stops it.

### The New session window

`new-session.js` turns the window's fields into a plan (`planSession`): the folder, a worktree to create or none,
the agent's argv and the record the sidebar writes. A worktree lives under `~/.herdr/worktrees/<repo>/<branch>`.
In the project folder nothing is created, and a typed branch only names the task.

A new branch starts from what is typed in Create from, else the project's `baseBranch`, else origin/HEAD's branch,
else local main, master or HEAD. A branch name is taken from origin when origin has it, because a local copy is
often weeks behind. A `baseBranch` that neither has is an error, never a silent other base. `goodRef` (from
`config.js`) checks both the typed refs and a project's `baseBranch`.

Two shared values link the window to the other copies:
- `patchbay.pending`: what the window started. The sidebar is the store's only writer, so it claims each entry
  (`matchPending`) once the session's id shows up: by its tab, else by a tab new to the space that works in the
  planned folder and, when the start named its tab, carries that name (`tabName`). Herdr shows a tab only after `run`
  returns, often not until the next command, so `openTab` takes as its own only the one new tab named as asked
  (`ownNewTab`), never "the one tab that appeared": in a burst of starts that would be the previous start's tab.
  The first message is matched the same way. An entry unclaimed for ten minutes, or whose tab is gone, is dropped.
- `patchbay.new.request`: the sidebar's "+" (and a world's «New project here») asks the keys copy, the window's one
  owner, to open the window (`freshRequest`).

`new-project.js` adds a project from the same window: where its folder goes, its type, the checks that keep Create
off, and one edit of `config.json` that writes the world (when new) and the project. Folders are absolute in the
parsed config; the file keeps the `~` form.

### World coordinators

A session whose record carries `coordinates: "<world id>"` belongs to that world and has no project: `buildSession`
(`session-merge.js`) turns it into `coordinates`, `worldId`, `projectId: null` and `program.coordinator: true`.
`claimRecord` keeps a non-empty string `coordinates`, and `relink` moves it with the record, so `/clear` and a
restart do not lose the world. A live session without such a record is still that world's coordinator when its
working folder is the world's coordinator folder (`coordinatedWorld` in `lib/coordinator.js`): `record.coordinates`
wins, else the folder's next path part under `~/.herdr/coordinators` names the world when it exists. The folder
itself is `coordinatorFolder(home, worldId)`, and `coordinatorFiles(worldName)` gives the two files every start
rewrites: `AGENTS.md` (the role, from `coordinator-role.js`) and `CLAUDE.md` (`@AGENTS.md`, `@notes/world.md` and
`@notes/index.md`; Claude goes on without a file that is missing).

A start runs the same parts as the New session window, only without a project: `coordinator-launch.js` builds the
argv and the `space.new` / `tab.new` plan into the coordinator's own space, `io/coordinator.js`
(`writeCoordinatorFiles`) makes the folder with `notes/archive/`, rewrites the two files and writes `notes/index.md` only when it does
not exist (under `notes/` Patchbay itself writes nothing else but the copies in `notes/archive/copies/`) in one `sh` command through `exec`, because Herdr
lets a mod write with `fs/promises` only under its own data folder and the coordinator folder lies outside it (each
file is written beside and renamed over the old one, so a full disk never leaves half a role), and
`roles/coordinator.js` opens the tab and posts the record to `patchbay.pending` with `coordinates`, exactly as the
window posts a project session; the sidebar claims it like any pending entry.

`bin/patchbay-state` is how an agent asks what is going on in its world: it drops an ask file into
`data/patchbay/agent-asks/` (by a rename, as `patchbay-idea` does) and polls `agent-answers/` for the answer of the
same name, removing it after reading. The `keys` copy answers (`roles/agent-asks.js`, `io/agent-asks.js`) from the
board cards the sidebar publishes (`patchbay.sessions.board`) plus `tasks.json` and `ideas.json`, read on every
ask: no cache, only the asker's world, at most 8000 characters by default. `--project <id>` shows one project in
full, `--tasks` every task of the world. Without an answer in `PATCHBAY_ASK_WAIT_MS` (5 s by default) the command
removes its ask and says Patchbay did not answer; when the ask was taken already (Patchbay was reloaded in between), it says
that the outcome is unclear and to look first. Each ask carries a `kind`, so the folders and the watcher are
shared: `patchbay-start`, `patchbay-report` and `patchbay-idea --project` ask through the same pair.

`patchbay-start` (`kind: "start"`) runs the New session window's own plan (`planSession`, `addWorktree`,
`placeTab`, `pushPending`, `queueFirst`) with `focus: false`, so the tab it opens never takes the owner's focus.
Any live Patchbay session found by terminal (`askerOf` in `lib/state-summary.js`) may start, not only a
coordinator; a terminal that is not a Patchbay session is refused. The session's record keeps the mark
`startedBy: "<world id>"` and gains `startedFrom: "<parent session id>"`, persisted like `startedBy`, so a report
finds the starter and only that starter can close the child. At most `config.sessionStarts.limit` of the world's
sessions work at once, all starters together, and none when `sessionStarts.on` is off: a start in flight counts
until its session works, waits or is done, at most `START_CLAIM_MS` (2 minutes). Past the limit a start waits in the
queue (below). The rules and the started
session's agent and access come from `config.sessionStarts` (`lib/session-starts.js`), read with fallback to the
old `config.coordinator` start keys.
What an agent may do without asking is `config.access` (`lib/access.js`: `ask`, the default, or `full`): New session
preselects it, coordinators start with it (an agent with no permission flags of ours starts with none unless it is
`full`), and it is the access of started sessions until `sessionStarts.perm` says otherwise. An install made before
the setting keeps full access: `scripts/install.sh` runs `scripts/access.mjs` before it copies the mods, and that
writes `access: "full"` once, when the installed `patchbay` mod has no `lib/access.js` and the setting is not there.
Starting a coordinator writes three files into its folder (`lib/coordinator-permits.js`), whatever the access and the
agent: `.claude/settings.json`, `.codex/rules/patchbay.rules` and `opencode.json`. Each forbids typing into a terminal
past Patchbay: `hc send`, `hc keys`, `hc interrupt`, `hc attach`, `hc connect` (the API itself), each also with `--json`
before the verb, the one option `hc` takes there, and `herdr-app do terminal.send_key` and `terminal.paste`. With `ask` the first also
says what Claude Code may run without asking, and what always asks even where the person's own rules allow everything;
with `full` it holds the bans only, never an `ask` rule, since that one would bring questions where there were none.
Claude Code matches each part of a compound command and checks redirections as writes, which was tried against a real
agent. A file the person wrote or edited is left as it is and named (`kept`). The clean slate writes the role and these
files anew too (below).
- Tried on 2 January 2027 against a made-up model server, with a home folder of its own and an `hc` that only writes down
  how it was called, each with full access. Claude Code 2.1.358 refuses `hc send` and `hc keys`, also by their full path,
  in a chain and with a variable before them; a window already open takes a ban written meanwhile without a restart.
  OpenCode 2.6.7 (`--auto`) refuses them by name, by path and in a chain, not with a variable before them; the ban does
  not weaken the person's own `ask`. Codex 0.180.0 refuses them by name, by path and in a chain only in a folder it
  trusts; in another it reads no rules and runs them.
- None of the three stops a command wrapped in `sh -c` or a script. Antigravity was not tried (it needs a sign-in) and
  Pi has no permissions: with them only the role holds it. The ban guards against a mistake or an old habit, not intent.
`patchbay-report` (`kind: "report"`) sends a session's text to the live session that started it (its
`startedFrom`), or to the most recently active live coordinator of its world when the parent is closed or gone, as
`[<project> / <session name>] <text>` through `hc send`, never with `--force`; a send the owner's draft holds waits
in the `keys` copy and is retried every `REPORT_RETRY_MS` for at most `REPORT_KEEP_MS`, re-finding the target by
the same rule each time (`reportTarget` in `lib/coordinator-report.js`).

A send Herdr cut short may have arrived (see «A call Herdr cut short» of the chat), so it is never simply retried:
`roles/sure-send.js` looks for the text in the target's log and box for up to a minute and a half. Found, it is
delivered; alone in the box, it gets Enter; three looks in a row with neither, it goes again with the next tick. Not
clear (no log to read), an owner's answer goes back to the list with the reason, never sent twice. A report or a notice
of a block is worth more than its repeat: it keeps `doubt` (the first send) and goes once more (`sendOnceMore`), saying
«Sent again: this may have reached you already», after the first is looked for once more and while its words are not in
the target's box. Not clear again, or out of time, it is kept for 24 hours (`roles/reports-missed.js`, the last
`MISSED_MAX`), and `patchbay-state` shows it to the world's coordinator and to the session it was meant for. The lift of a
block is told even when the notice of the block is in doubt. The entries keep `out` (what was typed and when) in shared meanwhile, so
after a reload of the mod they are looked for first. A run Herdr broke off lets the queue go after `SEND_LOST_MS`
(5 minutes), again looking first.

There is one queue to a coordinator or a parent, `reportsWaiting` (`roles/agent-report.js`); the owner's answers (below)
stand in it too. A free target gets a report at once, whether the owner is there or not. While the target works, asks
something in a dialog (`waitsOutTurn`, by Herdr's live status) or is held by a clean slate (below), its entries wait
and their time starts again once that is over. A notice of a block (`blockOf`) alone does not wait for the turn's end: it
tells the coordinator to stop. After that everything waiting for it goes as one message, at most `BUNDLE_MAX` entries, an empty line
between them, each under its own heading (`bundleText`); a bundle that did not go stays whole. The queue's reports are
kept in `patchbay.reports.waiting`, written only when the queue changes, so a reload of the mod loses none, and in
`data/patchbay/reports-waiting.json` (`roles/reports-kept.js`, the owner's only, mode 600, written whole), so a restart
of Herdr loses none either. Herdr writes shared to its own file too, but it may come back older, so at the start the two are joined
(`withDisk`): a report only the disk knows is added, a send only the disk knows is looked for first. The reporting
session is answered once its report is on disk (3 s at most). Not kept: waking, block notices, the queue's own news, and the
owner's answers that are not being typed (their list has its own file).
- One window sends and writes (`roles/report-lead.js`), the one that holds the lease of the start queue (`roles/queue-lease.js`).
  Another window hands what it was given over in `patchbay.reports.handed`. A window that closed keeps its lease for
  30 s at most; then any other takes it with everything in both shared keys, so no report depends on the window that took it.
  Nobody takes a lease that is alive, a window that opens included, so after a reload of the mod what waits goes up to a minute
  later. The lead is checked once more right before the typing: a window that lost it while it looked leaves the report to
  the one that has it.
- A window that hands a report over answers the session before the other has written it to disk: until the next tick (5 s) the
  report is in Herdr's shared memory only, which a normal restart keeps and a crash in those seconds may not.
- The owner's answers are sent by the same window. Each window holds its own copy of the list, so a save leaves a mark in
  `patchbay.owner.asks.saved` (`roles/asks-fresh.js`): a window with answers to send, and one that is about to change the list, reads
  the file again when the mark is not its own. So an answer given in another window goes, and goes once.
- An ask of a command (`patchbay-report` and the others) is taken by `rm` without `-f` (`takeAsk`): only one window's removal
  succeeds. Herdr's own `unlink` was not enough: in a trial with two copies on 1 January 2027 both took the same report.
- What is on disk is compared with what should be at every tick (`isAllOnDisk`): a write that failed, or never ended
  (`FILE_CALL_LOST_MS`, 10 s), is made again, and so is the first read. Nothing is written before the file was read.
  Sending does not wait for that read: what was delivered meanwhile is remembered (`reportsGone`) and a late read does not bring it back.
- What is being typed is on disk with its `out` before it is typed, so after a restart it is looked for first and goes
  once. The box is looked at twice, before that write and after it: the write may take 3 s. Words seen the second time take
  the `out` back. With that note not on the disk nothing is typed (`areMarked`): the older file would bring the entry back after a
  reload and it would go twice. A message of `patchbay-tell` waits for the disk as long as it lives, and says so
  (`WHY.disk`). A report or an answer waits at most `DISK_WAIT_MS` (10 minutes) and then goes: late twice is better than
  never; a report the file never held goes at once. A message taken back while the disk takes nothing may return after a reload.
  A slow disk is not a dead one: between the tries
  the entry keeps the same note (`marking`), so a write that lands after the 3 s wait counts at the next tick. The note is the
  entry's own until Herdr ends (`herdrRun`); in a new run it is taken for words that may have been typed and is looked for
  first. An answer that waits for the disk says so on its card (`asks.heldByDisk`). The look for a send of an earlier copy waits `HC_SEND_ENDS_MS` (35 s): that `hc send` may still be typing.
- An entry remembers the session it was meant for (`meant`). After a restart it does not go to the coordinator instead
  until the list of sessions can be believed (`canTell`). Nor is it dropped as the owner's own (a star) before that; if the
  session it was meant for is gone for good, it ends among the missed ones.
- A report kept over a restart or a reload waits for its coordinator to be opened, `KEPT_MAX_MS` (7 days) from the day it was
  made. After ten minutes without anybody to go to, `patchbay-state` shows it as not delivered (`undeliveredLines`) until it
  goes. When the days are over, or its world is no longer in the settings, it ends among the missed ones like any other.
The chat reads the headings back (`letters.js` in `patchbay-chat`) and draws the reports of a bundle as one
block of cards, an answer as the owner's own words; anything that does not parse whole is an ordinary message.

### A report's card

`patchbay-report --done|--stuck "<text>"`: the first line of the text is for the owner, one plain sentence; the details
follow on the next lines. The coordinator gets `Done: ` or `Stuck: ` before the text. Without either word (a session
started before this form existed) the report goes as it always did and its card names no state. All lines are kept, only
the empty ones go; the command refuses more than 2000 characters, and a text that is longer all the same is cut with a
line that says so (`REPORT_CHARS_MAX`).

What the card shows about the session is not in the message, so it costs the coordinator no tokens and nobody can write
it into a message: `roles/report-cards.js` saves `{ kind, session, world, project, task, branch, worktree, reason }` when
the report or the block's notice is queued, as `data/patchbay/report-cards/<key>.json`. The key (`letterKey`) is a hash of
the message's own words without white space, because agents' logs break lines differently; the mark «Sent again» is taken
out first, so a repeat finds the same card. The same words from a session of the same name in the same project share one
card, the last. Files older than 400 days are deleted at the first card saved after a reload. Saving is never waited for:
a stalled write costs the card, not the report.

The keys are worked out there too, 60 reports a pass from the newest, never while drawing (`keyOfLetter`): a frame that
hashed every report of a long conversation at once was stopped by Herdr («Interrupted»).
The chat reads the files of the reports it holds (`chat/letter-cards.js`), each once, all apart, with no «busy» mark a
stalled read could hold; one that is not there is looked for again only while the message is under a minute old.
`report-card.js` lays the file over the words. Without a file the card shows what the words say: the name and project of
the heading, a block's reason and place from its sentence, the world only when the project tells it. «Open session»
goes the way of the owner's questions (`openAsked`): by id, by terminal only while a session of that name sits in it,
by a unique name; a sleeping session wakes, a gone one is explained in words.

### Topics

A topic is an ordinary session a coordinator started with `patchbay-start --talk` to talk a matter over with the owner, so
that the coordinator stays free. Its record keeps `talk: true` (over a new id, a sleep and a block), it opens in the
project's folder unless `--worktree` is named, and its brief ends with how to ask (`TALK_TAIL` in
`lib/coordinator-texts.js`). A topic of Claude Code that starts with the access `ask` gets `--allowedTools` for
`patchbay-ask` and `patchbay-report` only: a permission question in a tab nobody looks at would stop it at its first
question. Other agents have no such flag from us.

The panel publishes `patchbay.talks` (`lib/talks.js`: for each world its topics and the sessions a question is about, with
their state, sleep, block and star) while there is one; the chat draws «Topics» and the way back to the coordinator from
it. A topic stands in one place: with an open question in «Waits for you», without one in «Topics». `patchbay-report
--done` marks it decided (`talkDoneAt`), and it leaves the strip until it is given more to do. What the `keys` copy asks
of the panel's records (`wake`, `unpark`, `talkDone`) goes as a short list, `patchbay.session.acts`
(`roles/session-acts.js`), so that two requests in one moment do not overwrite each other.

### Questions to the owner

`bin/patchbay-ask` (`kind: "question"`) puts, changes (`--change <id>`) and takes off (`--done <id>`) a question on the
owner's list; a coordinator may, in its own world, and a topic, only about itself and only its own questions (one the
owner leads with the star asks in its own chat instead). The list is `data/patchbay/owner-asks.json`, held and
written by the `keys` copy alone (`roles/owner-asks.js`, `io/owner-asks.js`: a temporary file and a rename, one write at
a time, an edit that could not be saved is undone), pure rules in `lib/owner-asks.js`. For each world it holds the next
number, the open questions in the order they came, and the last ones the owner dismissed. The same words about the same
session are not put twice, and not again for `DISMISSED_SHOWN_MS` (7 days) after the owner dismissed them. A file that
is not JSON is copied to `owner-asks.json.bad` before anything is written over it. The list is loaded by the
first tick of the queue or the first command, whichever comes first, and tried again until it is read (a read asked while
Herdr starts may never come back; a command waits for it `LOAD_WAIT_MS`, 1 s, and `patchbay-state` then says the list is
not read yet); a file that is there but cannot be read is never taken for an empty list.

It is published as `patchbay.owner.asks` (`{ worlds: { <id>: [question] } }`) when it changes, and not at all while there
never was a question. While a request to lift a block is open it carries `words`, the chat's words of the request in the owner's
language (`lib/words-on-need.js`), published anew when the language changes. The panel and the chat redraw from it, without a timer. `lib/owner-asks-count.js` puts the number
on the world's newest live coordinator. «Решить» counts sessions and the number counts questions: a resting coordinator
with questions is one row there, a working one stays under «Работают», so nothing is counted twice; when the session a
question is about is itself waiting for the owner, the command answers with a note to take the question off.

The owner's word goes the other way through Herdr's shared memory, never as a file: the chat (`chat/asks.js`) adds the
press to `patchbay.owner.verdicts` (`{ key, world, action, id, text, at }`), the first `keys` copy that looks takes the
list (`roles/owner-verdicts.js`), and a press older than `VERDICT_KEPT_MS` (10 s) does not count: the card then says it
did not go and the question is still open. No command of Patchbay or Herdr writes that memory, and an ask file of the kind
`verdict` is refused as unknown. An answer is saved on the question first, then queued (`roles/owner-answers.js`) as
`[Owner's answer to <id> / <session>] <question>` with the answer on the next line, through the queue above: never with
`--force`, and Herdr itself keeps the owner's draft. The question leaves the list only when the message was delivered;
one that did not go in `ANSWER_TRY_MS` (30 s, not counting the coordinator's turn) stays with the reason
(`answer.failed`) until the owner sends it again or takes it back. Answers not yet delivered are queued again from the
file after a reload or a restart.

Who gets the answer is written on the question: `to: "session"` for a topic's question and for one put with `--session`
and `--direct`, otherwise the coordinator. `--session` alone keeps its old meaning, what the question is about, because
coordinators already at work know it so; the command's reply names who gets the answer. A topic's own question carries
`own: true`: a topic changes and takes off only those. The session is found by its id alone, or by one it had before
(`formerIds` in the record, kept when a resumed conversation gets a new id), and the question then follows it
(`followSessions`). An answer to a session:
- is not held by the coordinator's clean slate and costs it no turn; `patchbay-state` shows the last ones for 7 days;
- waits for that session's turn to end, not the coordinator's;
- wakes a sleeping session (`roles/answer-wake.js`): the panel opens its conversation without taking the focus, sessions
  are woken `WAKES_APART_MS` (3 s) apart, a tab that is opening already is not opened twice, no more are up at
  once than the limit of working sessions allows, and a second answer to the same session joins the first. While every place is taken the card says so
  (`noRoom` on the published answer), and after `ROOM_WAIT_MS` (10 minutes) the question stays with that reason, to be sent
  again. Not up in `WAKE_KEEP_MS` (2 minutes), the question stays with the reason;
- is typed only when the agent is idle and its message box is on the screen, whoever opened the session (`isUp`,
  `boxShown`);
- lifts the owner's block of that session when the block is older than the answer; the card warns of it beforehand. A
  block put after the answer holds it, and the card says so.

While a question to a session is open, that session «waits for you» in the panel and on its tab instead of «finished»
(`withAsks`), and the coordinator's number counts only the rest, so each question stands once. The notice of the end of
its turn becomes «waits for you» too (`asked` in `patchbay.tabs`), once for each question, and stays until the answer.

Words the owner writes in a topic's own chat after the question take it off the list (`ownChatAt` in the log facts: like
`ownerAt`, but without answers from the list, or the answer to one question would take off another). An answer already on
its way is taken off neither so nor by `--done`. `patchbay-close` refuses a session with an open question or an answer on
its way, says which of the two it is, and refuses too while the list is not read yet; the owner's «Delete»
window warns, and its questions leave the list with it. A dismissed question costs the coordinator no turn: `patchbay-state` shows it.
`patchbay-close <session>` (`kind: "close"`) closes a session the asker started: the answer refuses unless the
asker's card id equals the target's `startedFrom`, or the asker is the coordinator of the target's world. The
coordinator closes any live session of its world whatever its `startedBy`/`startedFrom` say (a coordinator restarted
as a new conversation, a record lost by a burst of starts, a session the owner opened); keeping its hands off the
owner's own sessions is a rule of its role (`lib/coordinator-role.js`), not of the code. A name shared by two live
sessions is refused as ambiguous. It runs the same steps as the menu's «Удалить» without force (`roles/finish.js`): close the tab or
kill the terminal, wait for it to go, `finishPlan` with `force: false`; uncommitted changes refuse it and leave
the session open, a session without a worktree just closes.

`patchbay-wake` (`kind: "wake"`, `roles/agent-wake.js`, words in `lib/session-wake.js`) wakes a sleeping session for an agent
through the same queue and the same waking as an owner's answer (`wakeFor`, `isUp`, `boxShown`): its entry carries `wake` with
the name of the answer file instead of `ask`, goes alone and never in a bundle, and lifts no block. The answer is written when the
message is typed, or when it is certain that it will not be: after `WAKE_GIVE_UP_MS` (90 s) the entry is dropped, so nothing
arrives later. The message begins with `[Patchbay] Woken by `, which `ownerWrote` never takes for the owner's words, whatever
the text says. Cut off by a reload in the middle of typing, the entry is only looked into, never woken or typed again, and
is told as unsure once the owner blocks or leads the session or the time is over. A session the owner closes while it opens
stays closed. `takenPlaces` counts the working sessions, the starting ones and those waking up, for `patchbay-start` too.

The queue (`data/patchbay/start-queue.json`; `lib/start-queue.js`, `roles/start-queue.js`) is the one place that hands out free
places. Every `patchbay-start` goes through it, and a `patchbay-wake` that finds no room. The order in a world: the owner's
answers to sleeping sessions (they stay in the reports' queue, `answersAhead`), then the importance, then the time of asking.
- Importance (`priority` in a record, `lib/priority.js`): highest, high, medium, low, lowest; medium is not written. It only
  decides who takes a free place and never stops a working session. Every 2 hours of waiting count as one level more, up to
  high (`effectiveLevel`), so the lowest does not wait for ever; what the owner set is not changed. From Jira it is read
  once, when the session is made, from the list of tasks Patchbay holds for the owner: a task that is not in that list, and a
  name that is not one of the five, is medium. Nothing is written to Jira.
- A row goes `waiting` → `starting` → `opening` → `opened` → gone, and every step is on the disk before the next act
  (`roles/queue-start.js`). The conditions are checked at the start, whatever they were when it was asked for: project, block,
  branch, folder. They are also looked at once the row is in the line (`answerInLine`): what cannot start at all is taken out and
  the command is refused at once. It is written down first, so a git that hangs holds up nothing and loses nothing. A failure
  keeps the row as `failed` with its reason, and it does not start by itself; the same asker's start under its name takes its place.
- Nothing starts twice. After a reload (`roles/queue-follow.js`) `starting` goes back to the line: no tab can be open yet, and
  a worktree it made is known by the path and branch written before `git worktree add`. `opening` looks for a new tab of
  that name that was not among the tabs written down before, then for a terminal born since with the same folder and command
  (`bornTab`): the tab of a new space comes back from a killed app without its name, and gets it again. Only when the core is ready, the list has settled and there is none
  does it go back to the line. `opened` makes sure the session's record and its first message were handed over.
- A repeat is the same name, the same task and options, from the same asker (`isSameTask`, `isSameAsker`: its conversation, the
  world's coordinator, or its terminal while its old conversation is no longer listed, so `/clear` changes nothing and a newcomer
  in the same terminal is another session). Repeating it with another `--priority` changes the importance.
  The same name with another task or from another session is refused and changes nothing; so is one task key with the same agent
  under two names, and the name of a live session started in the world.
- One window runs the queue (`roles/queue-lease.js`): the holder of the lease `patchbay.start.queue.runner` renews it while the queue
  has rows and lets it go when it is empty. The others leave starting and waking to it (`isForOther`) and drop the news meant for its sending
  (`isOfOtherWindow`); `patchbay-state` any window answers, from the rows the holder shows (`queueRows`). They look every
  30 seconds, and take over a lease that was not renewed for 30 (`runnerIsGone`), reading the file anew. A run that was cut off
  lets go by the clock (`RUN_HELD_MS`, `CHECKOUT_HELD_MS`).
- For 15 seconds after the window opened, and until the core has loaded its terminals, nothing is started, woken or counted as
  closed (`canTell`): a session that is only not listed yet would be opened a second time, or not counted in the limit. Only the
  owner's "start now" does not wait (`startsNow`).
- `opened` lasts until the brief is taken. An agent that asks for trust or a sign-in keeps its first message (`heldAt`, set by
  `roles/first-send.js`), typed only once Herdr says the agent is idle; the one who asked is told once, and the row takes none of the
  `AT_ONCE` starts. A tab closed before that (`lost: "closed"`), also with Herdr closed in between, turns the row into `failed`
  with its brief. `lost: "unsure"` is told as such and never typed again. An agent Herdr knows no state of for 10 minutes on end (`isSilentTooLong`) is not one at a sign-in: the
  row ends and the brief goes back to the one who asked.
- A sleeping session of the same name that was there before the start (`opening.known`) is not taken for the one that was opened.
- A session that has just got its message holds its place for 20 seconds (`keepPlaceAWhile`), until Herdr says it works; an accepted
  wake holds one from the moment of acceptance (`granted`).
- News that went are remembered in memory too (`queueNewsTold`), so a file that cannot be written does not repeat them.
- `--cancel` takes one's own waiting row out; the coordinator may take out anyone's, and the brief goes back to who asked.
- The files are the owner's only (0600 in a folder 0700, `io/safe-doc.js`; older ones are put right when read). A spoiled file or
  record is copied to `start-queue.json.bad`, the owner is told, the rest goes on. The rows of a world that is no longer in the
  settings are dropped after 10 minutes.
- The one who asked is told by a `[Patchbay]` message through the reports' queue when it started, could not, or was taken out
  (the brief comes back with it). When there was room at once, the command itself answers, as before the queue, also
  after a reload in the middle of the start while it still waits. A news sent twice is known by its first text (`queueTold`).
- The panel reads `patchbay.start.queue` and asks through `patchbay.queue.acts`: start now (over the limit, or with starting off),
  another importance, take out (`lib/queue-view.js`, `ui/queue.js`). `patchbay-state` shows the same line (`lib/queue-lines.js`).

What the `keys` copy asks of the panel (`patchbay.session.acts`) is taken at every publishing of the panel, topics or not.
A blocked session whose tab was closed comes back with its model, effort and other flags, but its mode only when the log
names one narrower than manual: the log of a living session does not tell of a mode changed with shift+tab, and a mode that
is not known is manual, on every way back (`parkedFlags`, `flagsOfUnknownMode`).

A block («Заблокировать», `parkedAt` and `parkedReason` in the record) stops a session for everyone but the owner:
- Lifting (`liftParked`): only the owner's own message in its chat newer than the block (`ownChatAt`), an answer from the
  list given after it, or the menu. Work alone lifts nothing, since
  another session's message may have caused it. `ownerAt` in the log facts is the time of the last message `ownerWrote`
  (`lib/owner-words.js`) takes for the owner's; `lastUserAt` stays the time of any message. `hc send` from another terminal
  wraps the words in `<hc from="…">…</hc>`, a slash command too, for Claude, Codex, Pi, OpenCode and Antigravity alike; a mod's `hc send`, the chat's included, adds no tag. So a tagged message
  is another session's, and an untagged one the owner's, except what Patchbay types itself: a report, `[Patchbay]` news,
  a brief with its tail, the clean slate's messages. Claude's messages typed while it works come as `queued_command`
  attachments and count by the same rule, and those with an `origin` other than `human` never do.
- What cannot be told apart keeps the block: a choice in an agent's dialog (the log holds only the answer, `hc keys` gives
  the same), a local command (`/model`, `/clear`), an interruption, an agent whose log Patchbay does not read, a Pi
  session whose chat was never opened (Patchbay does not know its conversation until then). Words that come after another
  session's in one message, as Antigravity joins queued ones and OpenCode returns the old text after an error, are judged
  by whose come last. The other
  way round, with `notes = false` in hc's settings hc adds no tag at all, and another session's message lifts a block.
- `patchbay-state` begins with «Blocked by the owner»: every block of the world with its reason, live, asleep, stopped
  or closed (`blockedBlock` in `lib/session-blocks.js`), before anything the length limit could cut.
- The world's coordinator is told of a block and of its lifting (`roles/block-news.js`, `lib/block-news.js`) by a message
  that begins with `[Patchbay]`, through the reports' own queue, retries and clean-slate hold, but always to the
  coordinator, never to the session's starter. Each change must hold for `BLOCK_SETTLE_MS`, and news not sent yet is
  dropped when it is undone, so a block lifted at once says nothing. `patchbay.blocks.known` holds what was seen, so a
  reload or a second window repeats nothing. A coordinator's own block is not told.
- `patchbay-start` refuses a task (`--task`, else the one the branch names) that a blocked session of the same world and
  project holds, live, asleep or stopped (`blockedOnTask`), before any worktree is made. A closed one does not count.
- `patchbay-unblock <address|id|name> --why "<text>"` (`kind: "unblock"`) lifts nothing. For the coordinator of the
  session's world, and nobody else, it puts a request on the owner's list (`roles/agent-unblock.js`,
  `lib/block-asks.js`): an ordinary question with `lift: { parkedAt, reason, project }` and no ready answers. It is about
  that one block: lifted, set anew or its session gone, the request goes by itself (`settleLifts`). Only the button
  "Lift the block" lifts it (`patchbay.owner.verdicts`, then `patchbay.session.acts` with `upTo`); a typed answer does not.
  After "Keep it" the same words are refused for 7 days and any words for an hour (`KEPT_QUIET_MS`), until the block is
  set anew. The coordinator hears of each end by one `[Patchbay]` message, a star put meanwhile or not; only the
  leading window with the fresh list tells it.
- What keeps the coordinator from lifting a block by itself: no ask file lifts one or gives the owner's word; a press that
  was in the memory when the `keys` copy started is not taken for a lift, since Herdr keeps that memory in `shared.json`;
  the session's menu takes its items only with a ticket that Patchbay itself put into the memory a moment ago and that
  serves once (`roles/menu-ticket.js`), since `herdr-app do tab.new` opens any mod with any props.
- An answer of the owner lifts a block only when it was pressed in this run of Herdr (`roles/herdr-run.js`). The press is
  noted in `globalThis`, which all copies share, which outlives a reload of the mod and ends with Herdr (tried live on
  2 January 2027), so no file and no shared value can forge it. An answer read from `owner-asks.json`, after a restart or
  written there by a program, lifts nothing and is not typed while the session is blocked: it waits, the card says why
  (`answer.held`), and goes once the owner lifts the block or presses "Send now". An answer Herdr was typing when Herdr itself
  ended is only looked for after the restart; the block stays then.
- What is not kept: everything runs as one user. A program that writes Patchbay's files or its mods, or types into the
  session's terminal as the owner does (`hc keys`, `herdr-app do terminal.send_key`, `hc send` without its tag), can still
  lift a block: the owner's own words in the session lift it. So does a line added to the agent's log that looks like a
  message of the owner (`liftParked` goes by the log, the only trace of words typed in the terminal). The role forbids it, and so do the agent's permissions where
  the agent has them.

### A message to another session

`patchbay-tell` (`kind: "tell"`, `roles/agent-tell.js`, texts in `lib/session-tell.js`) is the only way a coordinator's role
knows to write to a live session. Who may write to whom is the rule of waking (`tellTarget`).
- Refused (`refusedFor`, `whyNot`): writing off in the settings (for a coordinator), the star, the block, a closed or
  sleeping session, a question on its screen. Doubt is a refusal or a wait, never a sending: a setting that is not exactly
  `true` is off, a list not read yet answers "not listed", a box that cannot be seen waits.
- Else the message stands in the reports' queue (`entry.tell`), always alone in its bubble, with its one window, its file and
  its look into the box. It differs in this: the session is not waited out while it works; everything above is looked at
  anew at every tick and once more right before the typing (`isRefusedAtTheLast`), a block the owner has just pressed and
  the board does not show yet included; an unclear end is told and never sent again (`endUnsureTell`).
- Between that last check and the Enter stands `hc send` itself: it waits for a draft begun in that moment, up to 60 s since
  the last key (`draft_wait` in the person's own `hc` settings; no option of the command turns it off). A block or star put
  in that time does not stop the message.
- The teller and the session are known by their earlier ids too (`toldBy`), so after a clean slate the message can still be
  taken back and is not doubled.
- It waits `TELL_KEEP_MS` (a day) and outlives a restart. The command is answered once the message went, waits or is
  refused. What happens later is told by a `[Patchbay]` message only when it did not go.
- It begins with `TOLD_MARK`, which `lib/owner-words.js` never takes for the owner, whatever the text quotes. So it lifts no
  block and gives no answer of the owner.
- `roles/told-notes.js` keeps what became of it in `data/patchbay/told/<teller>.json` (the last 100, 90 days) and posts
  `patchbay.told`: the messages that wait, for the chats they wait for, and a stamp per teller, and `words`, the chat's words
  about them in the owner's language: the `onNeed.*` keys do not travel in `patchbay.ui` with every window. The chat lays
  them over its own English ones (`worded`). A card of a kept or lifted block has its words in its record. The chat (`chat/told.js`,
  `ui/told.js`) draws the waiting one over its field and the kept ones in the coordinator's conversation by their time.
  The owner's cross and "Undo" are presses in `patchbay.owner.verdicts` (`untell`, `retell`), taken by the window that sends.
- A coordinator that runs with an older role keeps using `hc send` until its clean slate or restart; `patchbay-unblock`
  lifts nothing for it from the first minute and says how to ask.

The clean slate runs in the sidebar copy (`roles/clean-slate.js`, pure parts in `lib/clean-slate.js`), one run per
coordinator at a time (`cleanSlates`, a map from the terminal's address), started by the owner from the coordinator's
menu item or the chat's hint (both post the menu act `patchbay.menu.act` with `name: "cleanSlate"` and the session id),
or by the sidebar itself (below). Asked for by hand, a waiting or working coordinator is refused with a warning before
anything is typed, and so is a second press during a run. Before every message the
box is looked at: with the owner's text in it their own run is refused or stopped with the reason, one that began by itself ends
quietly as an interruption. The steps (`STEPS`), none with `--force`:
- The notebook's two files are copied whole (`keepCopies`), then the role is written anew (`refreshRole` in
  `roles/clean-slate-role.js`), so the new conversation starts with the role of the installed Patchbay, not of the day the
  coordinator was started (below).
- `cleanSlateNote`: the coordinator puts the notebook in order against `patchbay-state`: closed work to the archive, work put
  off to the project's ideas, unanswered questions to the owner's list, which outlives the clear, what stays true to
  `notes/world.md`. When its last reply ended with a question, the note quotes it.
- The turn ends (`CLEAN_START_MS` to take the note up, `CLEAN_TURN_MS` for the turn).
- The reply in the log ends with the line `NOTEBOOK_READY`, within `CLEAN_READY_MS`, and the files fit their limits; if not,
  the coordinator is asked again (below). If more messages than the note came in since (`inputs` in Claude's facts),
  nothing is cleared.
- The agent's new-conversation command (`newConversationOf` in `lib/models.js`: `/clear` for Claude, `/new` for Pi).
- A new session id on the same address, within `CLEAN_ID_MS` (`needPids` on each poll). `followIds` then moves the
  record to it, with the `startedFrom` of the sessions it started.
- `cleanSlateFirst` (`roles/clean-slate-first.js`), tried again for `CLEAN_FIRST_MS` while it is refused: read the notebook, run `patchbay-state`, say where things stand,
  and move questions a notebook still holds under «Unanswered questions» to the list; those on the list are not repeated.
  It also names the live sessions the coordinator started and the notebook does not name (`unnamedStarts`): a hint, no stop.

The notebook (`lib/notebook.js`, `roles/clean-slate-notebook.js`, `io/notebook.js`):

| File | Holds | Limit |
| --- | --- | --- |
| `notes/index.md` | only the work in flight | `INDEX_MAX`, 10 000 characters |
| `notes/world.md` | what stays true: projects, decisions, prohibitions | `WORLD_MAX`, 8 000 characters |
| `notes/<topic>.md` | details of work in flight | none |
| `notes/archive/` | what is closed; loaded by nobody | none |

- Before anything is asked `copyNotebook` puts whole copies of both files into `notes/archive/copies/`, with the time in
  the name; without them the run ends (`copy`).
- After each answer the code reads both files itself (`notebookFaults`). When a file is over its limit, the index is
  blank, or the line `NOTEBOOK READY` is missing, `cleanSlateAgain` names just that and asks again, `CLEAN_REPEATS` (2)
  times at most. Characters are counted, not bytes: Russian text takes two bytes a letter, and `wc -m` counts bytes too
  where the terminal has no UTF-8 locale, so the texts name one.
- Still too big after that: a run that began by itself leaves the conversation, tells the owner once and is that
  conversation's last; the owner's own goes on and says so, for the copies are kept. An empty index or no ready line stops both.
- The first clean slate of a world whose notebook was never split asks for the split (`cleanSlateMove`) and gives the
  turn `CLEAN_MOVE_TURN_MS` (20 min). `data/patchbay/notebooks.json` remembers the world once the notebook passed the check
  and the new conversation began, not by `notes/world.md` being there: a split cut in the middle has that file too. A
  world whose folder Patchbay has just made is remembered at once. The mark is written after the first message of the new
  conversation and waited for 10 s at most.
- The split names Claude's own memory folder by its path (`ownMemoryFolder`) and asks to read it with the file tool: the
  permission list allows that folder to be read, while a shell command with `.claude` in it always asks.
- The box is looked at before every asking, the first one of an automatic run too. A run asks and clears only while its hold is
  its own (`lostHold`): after a long sleep of the computer it ends and says so. An automatic run that stopped at a question of the
  agent after it had asked has used its try (`isInterruption`), or it would begin again without end.
- A file of the notebook is read with a limit (`readInTime`): one that cannot be read ends the run as `unread`, it is never
  taken for an empty one. An answer in the log later than the asking, with its turn ended, counts even when nobody saw the work, but only
  once Herdr no longer shows the session as working: the log is often first.
- From then on Claude starts, wakes and moves to a new version with `--settings '{"autoMemoryEnabled": false}'`
  (`lib/agent-memory.js`, `roles/coordinator-memory.js`): for that process only, no file of the person's is written, the old
  memory files stay. A person's own `--settings` on the command line is left alone. Tried on Claude Code 2.1.358 on
  1 January 2027: a conversation begun with memory and resumed with the flag keeps it until the next `/clear`.

The role step runs the same `writeCoordinatorFiles` with the same texts as a start, for the world as it is named now and
with today's settings; the role's text does not depend on the agent, so another agent chosen in the settings changes
nothing for the one that runs. It differs from a start in this:
- It is given no notebook: `notes/index.md` is neither written nor made.
- With access `full` a list with `ask` rules on disk is renewed as one (`asksByItsList`), not replaced by the bans alone:
  the running agent may have been started to ask, and without its list it would stop at the very `patchbay-state` it is
  told to run. With `ask` the list becomes the one a start would write. The person's own `.claude/settings.json` stays, as at a start, and nothing is said of it again.
- A failure does not stop the run: the old files stay, and once the conversation is cleared the owner is told, once.

When `AGENTS.md` changed, the first message says so (`ROLE_UPDATED`): the notebook may still describe the old commands.
A run stopped between the writing and the clear leaves the old conversation with the old role, so the news is kept for
the next run (`view.roleNews`, by conversation, in memory: after a reload of the mod the role is new all the same, only the
sentence is missing). The step stands before the first message: the split of an old notebook needs the new permission
list (`mv -n notes/* notes/archive/`, `patchbay-idea`), and the old conversation goes by the message it gets.

Every agent reads its instructions again for a new conversation; tried on 30 December 2026 by changing `AGENTS.md` between
two conversations of one process and looking at what the agent sent to its model (for Antigravity, at its answer):

| Agent | Command | Role in the new conversation | Role within the old conversation |
| --- | --- | --- | --- |
| Claude Code 2.1.358 | `/clear` | the new one, through `@AGENTS.md` in `CLAUDE.md` | the old one |
| Pi 1.6.0 | `/new` | the new one | the old one |
| Codex 0.180.0 | `/new`, `/clear` | the new one | the old one |
| OpenCode 2.6.7 | `/new` | the new one | the new one is added |
| Antigravity 1.6.6 | `/clear` | the new one | the new one, with the next message |

Patchbay starts a clean slate only for Claude and Pi (`NEW_CONVERSATION`). For the other three nothing rewrites the files
but a start: a new conversation the owner begins by hand reads the role as the last start left it.

A send cut short on a busy computer may have gone in all the same. The first message is then looked for with
`firstArrived`, as in First messages above; the terminal's turns are counted before the send (`turnsBefore`), because
they go on over a clear and those of the old conversation prove nothing. Found absent, it is sent again, for
`CLEAN_FIRST_ABSENT_MAX` (3) such sends at most; when nobody can tell, it is not, and the owner is told to look. A clear
cut short is taken as done when the new session id appears, else the run ends as «the computer is too busy». From the
first message on, the slate's `until` is only `CLEAN_FIRST_HELD_MS` (2 min) ahead, moved on at each try and look: when
Herdr stopped the script, the next pass (`dropLostSlates`) lets the reports go and tells the owner the same.

If Patchbay is reloaded in the middle, the run is gone: before the clear the old conversation simply stays; after it the
new one still has the notebook, which `CLAUDE.md` loads. The old conversation's log is untouched, so «History» opens it.

The owner's own words during a run (`roles/clean-slate-share.js`, the chat's `slate.js` and `chat/slate-watch.js`). Two
small shared keys, both written and read in one turn of the one script runtime all mods share, so there is no moment
between the check and the mark:
- `patchbay.slates`: the runs for the chat, `{ address, at, until, phase }`, and for a move to a new version `says`, the chat's
  line in the owner's language: it travels only while a move goes, not in `patchbay.ui` all the time. The line
  under the box about a newer version travels the same way, in the session's row (`update.says`, `update.act`). The board carries them too, but it is some 35 KB
  and the chat looks four times a second while a message waits. It reads the key only then, on a send, and when drawing an
  agent at work, one with a queue or one just opened (`slateWord`).
- `patchbay.chat.wrote`: when a chat last sent, or queued, words for an address. Marks older than an hour go.

While `phase` is `notebook`, words written after the run's `at` stop it (`interrupted`): every poll looks, and `startNew`
looks last. Then the message goes when the notebook's turn ends, as any queued one. An automatic run stopped so says
nothing, and `CLEAN_QUIET_MS` counts again from that turn. `startNew` sets `clear` in the same turn as its last look,
before the command is typed. From then on the chat types nothing to that address (`slateHolds`: the queue, Send now, a
send already past its screen read), until the first message is in and `CLEAN_SETTLE_MS` (4 s) more, in which the
coordinator starts on it. `until` is 2 minutes ahead from the clear on, so a run Herdr broke off holds no words longer.
Words sent less than `CLEAN_JUST_WROTE_MS` (5 s) before keep a run from starting. Without these holds,
words written at the clear reach the new conversation before its first message, or in one turn with it.

The chat finds the conversation in `~/.claude/sessions/<pid>.json`, whose first `sessionId` is the current one; since
2.1.358 `formerNames` holds those of the conversations before each clear (`agents/claude/conversations.js`).

Reports meanwhile: the board carries `slates` (`{ id, address, worldId, until }`) while a run goes, and
`heldByCleanSlate` keeps in the queue every `patchbay-report` meant for that coordinator, also in the gap where neither
the old nor the new conversation is listed: otherwise it would be refused or go to another coordinator of the world.
They are delivered once the first message went in. A run may last longer than `REPORT_KEEP_MS`: `CLEAN_TURN_MS` alone is
10 minutes (a reply can take over 5 minutes). `CLEAN_HOLD_MS`, the slate's `until`, is the sum of the run's waits
and 5 minutes for its sends, counted anew from each time the coordinator is asked, and a held report does not age meanwhile.

By itself (`cleanSlatePass` in `roles/clean-slate-auto.js`): on the timer of the sleep pass, no timer of its own, one
coordinator a pass. `autoCleanRefusal` (`lib/clean-slate-auto.js`) needs all of it: `coordinator.autoCleanSlate` on
(the default), a context over `CLEAN_SLATE_AT` (100 000), not working or asking, not on the screen, the last reply
read, no background helper, and `CLEAN_QUIET_MS` (30 min) since the last turn and since the owner left it. The context
is read by the sidebar from Claude's log alone (`context`, unknown after a compaction until the next reply), so other
agents have only the menu item. Then `handsOff` (`roles/clean-slate-guard.js`) looks for a draft in the chat, a running
command and words in the terminal's box (below), and does so again right before the clear.

`slateTried` in the record holds the conversation's id from the start of an automatic run, `slateTries` how many there
were and `slateTriedAt` when the last began, also after a restart. A run that failed before the new-conversation command
went out is repeated no sooner than `CLEAN_RETRY_MS` (2 h) later and `CLEAN_TRIES` (3) times for one conversation at
most; every check above holds for each try, so the reply to the last note must have been read first and nothing goes
round by itself. A run that failed after that command is never repeated. The owner is told each time, and whether it will
try again. A mark without a count (from before the count) is one try long ago. When the owner or a message interrupted a
run (`isInterruption`), nothing is said and the mark goes: the next try needs that reply read and another half hour.

Every run, by hand or by itself, is written to `data/patchbay/clean-slates.json` (`roles/clean-slate-runs.js`, the last
50): the conversation's id, the world, when it began, the step it is at (`copy`, `role`, `note`, `turn`, `notebook`, `owner`, `clear`,
`newId`, `first`) and since when, the end and its reason (`done` or the stop's kind, with `cause`, the kind of `hc`'s
error), and whether the conversation was cleared. Nothing of the conversation's text. It is written at each step, so a
run that ends without a word (a reload, a script Herdr stopped) stays there with its last step and no `endedAt`. Such a
run also never lets go of its place in `cleanSlates`; an entry past its `until` is dropped (`dropLostSlates`).

### Moving to a new version of the agent

An agent's program goes on running the version it was started with. Patchbay never updates the programs; it sees that
another version is installed and closes and opens the conversation again (`roles/update.js`; pure parts in
`lib/update-rules.js`, `lib/update-left.js`, `lib/cli-version.js`).

**Which version runs** (`io/cli-version.js`). One `sh` script for all asked processes finds the running program (`lsof -d txt`
or `/proc/<pid>/exe`; for node programs the script of the command line, or, when
the program wrote its own name over it as Pi does, the launcher of that name beside the running node; a path with `versions/` in it
is looked at as a package too when no launcher points there, for nvm keeps node programs under `versions/node`) and what is installed in its place:
- a folder of versions (Claude): the running version is in the path, the installed one is where the link in
  `~/.local/bin` leads;
- an npm package (Codex, OpenCode, Pi): the nearest `package.json` above; npm moves a running package aside to
  `.name-XXXXXXXX`, which is read as the package's own place;
- one replaced file (Antigravity): `--version` of the installed file, asked once per change of the file.

A program replaced in its place no longer says what it was. `data/patchbay/cli-versions.json` keeps for each place the last 20
versions and when each came; the running version is the one that stood there when the process started. Started before
anything was known, it stays unknown, and unknown means nothing is done. Coordinators are asked on the timer of the
sleep pass (every 10 min), with one session of every other agent, so that the list of versions has no gaps; an ordinary session only when its menu opens (at most 1.5 s, then without the item).

**When.** By itself only a coordinator (`aloneRefusal`), with `coordinator.autoUpdate` on (the default), an hour of quiet
(`UPDATE_QUIET_MS`, by `lastTouched`), not on the screen, a day since the last try (`updatedAt` in the record), one a pass, not one the owner
leads (the star), and never twice to one version (`updatedTo`): a version that never comes to match would restart it daily.
A log not read yet and a model being changed by the chat refuse both ways. A look at the versions that was cut short
changes nothing: a known version of the same process stays, an unknown one is asked again.
Asked for («Update now» in the menu or under the chat field), any session of this computer, without the hour, the day and
the screen. Both ways need: no turn, question or permission request, block, subagent or background command, draft in the
chat or words in the terminal's box, clean slate, report on its way, second copy, and a folder and a shell to come back
to. What cannot be read counts as a no: so Pi, whose box Patchbay cannot read, never moves, and says why. The standing
questions of `patchbay-ask` do not hold it: they are Patchbay's own and stay.

**How** (`roles/update-run.js`, `roles/update-steps.js`). It is sleep and wake in one terminal: the same checks (`factsOf`), the same
flags read off the running agent (`launchFlagsOf`), the same record of a sleeping session, saved before anything is
closed, and the same command as a wake (`resumePlan`). Only the tab stays. Closing it would close the space of a
coordinator alone in it, and a new address would lose its place, the chat's queue and the reports on their way.
- The role is written anew (`refreshRole`), then a last look at the process, the box and the state.
- A Codex started without `--no-daemon` keeps its conversation in a background process of the old version, which lets nobody
  else open it: refused (`heldByDaemon`). Patchbay and Herdr start it with the flag.
- Right before the signal the box is read again (empty, or the same words as at the check; unreadable counts as touched), and
  so are the reports being typed (`patchbay.reports.sending`, written by the view that sends them) and the owner's last send.
- A program counts as open when its box is seen (`lookAt` in `roles/update-look.js`), not by its state: Claude may ask something
  before it goes back to a long conversation («Resume this conversation?»), and a report typed there would answer it. A state
  `blocked`, or 45 s without a box (a slow start takes up to half a minute), is the outcome `asks`: the record keeps `updateLeft.asks`, the owner is told once, and
  `watchLeft` looks every 3 s until the box shows, the shell is back or the terminal is gone.
- Nothing is typed beside the owner's unfinished text (`roles/report-box.js`): reports, block notices, the owner's answers and
  a session's wake words wait while a draft stands in the target's box, and their time does not run. Claude's own
  suggestion is no draft (below). The reporting session is told so, the answer's card says it (`draft` on the published
  answer). The words in the box are known for a
  minute, as a draft or as not to be told (`SAME_WORDS_MS`): their colours are not read again in that time.
- Every report, not only an answer to a named session, is typed only when the box of the target is seen (`mayType` in
  `roles/agent-report.js`; the look comes before the entry is marked as being typed, so a reload in it leaves no "sent again").
  A box can be hidden for long by the owner: `ctrl+o`, `!`, a draft taller than the screen. The report then waits as long as
  its target lives. `patchbay.reports.unseen` keeps for each target since when its box is not seen or holds a draft and whether the owner was
  told (`roles/report-unseen.js`): once, after ten minutes, also over a reload. A box that is seen clears it, and so does the
  end of the wait (no report for that target any more), so the next one that waits is told again. The ten minutes run from the
  first such look, also while the target works and while the computer sleeps.
- A term that ran out does not end a report by itself: the computer may have slept through it. While the target lives and its
  box can be read, the report is tried once after its term (`isOwedLook`, `triedAt`): a hidden box starts the term anew, a
  refusal over a draft in a box that is seen ends it as missed.
- OpenCode's side panel stands beside its box. The screen is cut at the width of the bottom edge only when what stands past it
  is a panel: apart from the edge by two columns or more and seen on lines outside the box too. Otherwise the box is unreadable.
- The watch asks which process and which conversation are there: the old process still in front (cut before the signal) drops
  the mark without `updatedTo`; another conversation leaves the old one asleep, to be opened as any. One outcome is told once
  for all windows (`patchbay.updates.told`). The run itself treats another
  conversation the same way.
- One window leads: `patchbay.updates.lead` names who runs the moves and who watches each session, by a token that expires;
  it is taken before the checks and again right before the signal.
- Only a look at the terminal decides that it did not open: the shell seen ten times in a row, by looks and not by the clock,
  so a computer that slept in between changes nothing.
- "Try again" opens a second terminal only when the first one is known to have ended; with the agent in front or no answer from
  Herdr it only shows the tab. Answers to a session that did not open wait as reports do (`isUnopened`).
- The chat stays on a session that moves only until the owner opens another one.
- `endProgram` (`io/end-program.js`): `TERM` to the agent's process; within 15 s it must be gone and its shell in front (a
  terminal without a shell behind the agent is refused). Codex leaves on `TERM` without giving the terminal back: the mouse
  stays reported and the wheel types into the shell. So the script sets the terminal's modes to plain ones before the signal,
  puts them back if the program stays, and turns the reports off once it is gone. A line that is not an empty prompt after
  3 s (Codex's was printed on the screen it left) is cleared (`ctrl+u`) before the start is typed.
- `cd <folder> && <command>` is typed at the prompt; within a minute the agent must answer or show its box, with the
  same conversation.

Meanwhile the slate of the address has the phase `update` (`{ id, to }` more than a clean slate's) and `patchbay.chat.restarting`
names the terminal: the chat queues what the owner writes and keeps the conversation on the screen, reports, answers and
wakes wait (`heldByCleanSlate`, `isMoving`), and `parkResume` opens no second copy. All of it ends by itself after
`UPDATE_HOLD_MS` (3 min), so a script Herdr stopped holds nothing.

**When it does not open.** The session is asleep, with `updateLeft.failed` in its record: the row says so and has «Try
again», as do the notice and the menu; opening the row does the same. The try goes to the same terminal while its shell is in
front, otherwise it is an ordinary wake. Nothing repeats by itself: a wake asked for by a waiting report or answer (`quiet`) does nothing here. Reports wait until it
opens (`unopened` stays among the board's `slates`). An agent that does not close stays as it was. A move
cut short (`updateLeft` neither failed nor over) is watched from the next start of the sidebar, holds reports and wakes, and ends as its
terminal shows. The agent back in it but not named yet is shown as the same session (`namedBack`).

A terminal whose agent did not open stays a bare shell: `hc send` to its address runs the text as a command. Patchbay itself
sends nothing there, for the session has no address while it is asleep, but an agent that kept the address could. Closing
the terminal would take the place of the coordinator with it.

### Session rows, new session now, and the keys copy

`jump.js` builds the live-session rows (`jumpRows`: every live session with a tab, of every world, the waiting first;
Search everywhere lists them on «Sessions») and the ⌘T arguments
(`newNowArgs`: the default agent with the default model and effort, in the current session's project folder or
its worktree). The sidebar publishes `sessionRows` as `{ boot, rows }` for the keys copy and the Tasks window. A
waiting session's row carries `line`, the agent's question (or the command a permission waits on), which the epic
view shows; it is left out for a bare session and whenever `config.sidebar.hidePreviews` is on, so the setting that
hides the sidebar's previews hides the text everywhere. The keys copy does not
trust a publication from a sidebar started more than `STALE_MS` before itself (`staleBoot`, copied into
`patchbay-tabs/lib.js`): a hidden column's copy starts only once shown, so the value may be an earlier run's.
Until it has fresh rows the keys copy builds `coldSessions` from Herdr's live data alone, with the same clock as
the sidebar for the done fade, and never changes the store.

### Agents beside a session

`beside.js` opens Codex or OpenCode in the right pane of a session's tab, as a child terminal of the session's
terminal (`hc run --parent … --outlive-parent`). The address comes from `side.js` `sideAddress`.
`bin/patchbay-beside` (CommonJS, so it cannot import `lib/`) keeps registered copies of the launch arguments, the
pane steps and the retry numbers. The app learns of a terminal `hc` just started a moment later, so
`terminal.keep` can fail with "no running terminal": the bin retries it every `KEEP_RETRY_MS` for at most
`KEEP_RETRY_LIMIT_MS`. `roles/beside.js` cannot see `run()`'s failure (it returns null), so it polls the app's
`terminals()` with the same two numbers instead.

### Menus and Shortcuts

`menu.js` gives the session menu's sizes (`sessionMenuView` in `docs/design-system.md`), its groups and
lines, and the Move to project list, which opens in the menu's own place. `shortcuts.js` shows Settings →
Shortcuts from Herdr's `keys()`, read only: `keys.json` is the owner's file and is never written while Patchbay
runs. In the patchbay layout its own section (`layout:patchbay`, `scripts/keys.mjs`) wins over the global one. The
groups follow the design; actions with no binding or no function («Close the right panel» and later) are left out. A last group, Code, lists the code tab's own keys (`CODE_TAB_KEYS`: ⌥⌘B, ⌥⌘U, ⌃-, ⌃⇧-), which the tab handles itself and `keys.json` does not hold; `test/code-tab-keys.test.js` pins them to `patchbay-code/jump.js`.

## Tasks board, trackers and ideas (`mods/patchbay/lib`)

The lib files here are pure. The keys copy runs the refresh and the ideas inbox; `io/trackers.js` makes the
requests, `io.js` reads and writes `tasks.json` and `ideas.json`.

### Tracker sources

The sources are Jira (`trackers.js`), GitLab (`trackers-gitlab.js`) and GitHub (`trackers-github.js`, through
`gh api graphql`, run by io as an argument array). `tracker-base.js` holds what they share: the field readers,
the page sizes and the one validator of a review-repo entry, used by the config parse, `reviewTargets` and the
settings field alike. These files build request URLs and argument lists and turn answers into `Issue` and `Mr`
rows; they never touch the network. A token comes in only as the argument of a `headers()` function. An HTTP
failure's text goes through `redact` and through `scrub` with the token before it leaves io; a `gh` failure only
through `redact` (`ghError`), as io never holds a GitHub token.
Jira writes times with a `+0300` offset, a form outside ECMAScript's date-time format (which has only
`+03:00`); `time` rewrites it before `Date.parse`. Node and Herdr's engine both accept `+0300` today (probed with
`herdr-app check`), but neither is bound to.

Each source is asked for one page (`PER_PAGE`, 100): the board shows eight cards a column and only counts the
rest, so there is no paging. GitLab MRs need extra requests to know what I did: others' fresh MRs get their notes
and versions, my own MRs of the last 30 days their notes, at most `MAX_ENRICHED` (20) of each, newest first. A
failed notes request leaves that MR as the list gave it; with notes but no versions it is filled in without
them (no head time, and the reviewed head is the current one when it is not newer than the review). GitHub's
query already carries the last 50 comments and reviews of each PR.

Every `Mr` row also has `checks` (`[{ name, outcome: "ok" | "fail" | "run" }]`) and `approval`
(`{ state: "approved" | "changes" | "none", have, need }` or null). GitHub's query reads them in the same request: the
check runs and status contexts of the last commit (`githubChecks`) and `reviewDecision` (`githubApproval`; only a
real Approve counts, no agent's verdict). For GitLab only my own MRs get them, from two more requests beside the
notes: the MR itself (its head pipeline, one check named `pipeline`) and its approvals (`have` of `need`). An own MR
is enriched when any of its three requests answered.

### The snapshot and the refresh

`tasks-store.js` decides; `roles/tasks-refresh.js` (keys copy only) owns the refresh and `io.js` the file.
`tasks.json` is a cache: anything unreadable is an empty snapshot, and the only thing lost with it is the
"seen" marks. `mergeFetch` keeps a failed source's previous items, replaces an answered one's and drops a
disconnected one's. The keys copy publishes `patchbay.tasks.state` (`stateOf`): per source only whether it is
connected and its last error, never a token. A refresh that fails as a whole writes a fixed text, never the
error, which could hold a token.

### The board

`tasks.js` lays out the four columns; `board-cards.js` builds the review, mine and issue items over one board
context; `board-base.js` holds the shared pieces (time, session loudness, repo lookup, task keys). A Jira key is
read with the same pattern in `task.js` (a session's branch) and `board-base.js` (an MR's title and branch).
`buildBoard` lays `estimate` and `parentTypes` over the tracker settings as lowercased Sets; `issueItems` reads
them from there. The status and type words are matched as Jira and GitLab return them (`quality/text-data.json`
says why they are Russian). Card key order is fixed by `base()` and pinned by the board-json fixture.

### Epics and the task pane

An epic is pinned by the owner, never by itself: `config.trackers.epics` is the list of refs in tab order
(`github:owner/repo#N` or `jira:KEY`), parsed and deduplicated by `epicRefs`, and written by `withEpics` through the
same `saveConfig` path Settings uses. The choice lives in the config, not in `tasks.json`, because the cache may be
lost and the choice may not. `epic-ref.js` holds the ref grammar (`parseEpicRef` takes a key, a ref or a tracker
link), `listKey`, `epicTitle` and `tabName` (the short tab label; the title words it drops are `EPIC_TITLE_WORDS` in
`tasks.js`, beside `DEPENDS_HEADINGS`). The owner may give a tab his own name: `config.trackers.epicNames` is an
object `{ [ref]: name }`, parsed by `epicNames` (keys that parse as refs, non-empty trimmed strings capped at
`OWN_NAME_MAX` 40), written one name at a time by `withEpicName` through the same `saveConfig` path. `ownName` turns
what was typed into the stored value: empty, blank or equal to the automatic `tabName` means no own name, so the key
is removed. Unpinning an epic by its close mark removes its name in the same write. The own name is only the tab's
label: the epic bar, the «+» list and everything else keep the tracker's title.

What an epic holds is read by the keys copy with the board's refresh (same timer, same «Обновить»):
`roles/epics-refresh.js` runs `fetchEpics` (`io/epics.js`) in parallel with `fetchTrackers`, each source cut at
`SOURCE_CUT_MS`, and the result goes into `tasks.json` as `epics` (`{ [ref]: Epic }`, `mergeEpics` keeps only pinned
refs, an unanswered one keeps its previous items). One epic failing gives it an `error` and its old items; it never
fails the board or the other epics. GitHub (`epic-github.js`): the epic's sub-issues through `gh api graphql`, with
assignees, state and «Blocked by»; when that is empty, the «Зависит от» / «Depends on» section of the body
(`depsFromBody`). Jira (`epic-jira.js`): the epic, its stories by the Epic Link JQL, then their subtasks; done is
the status category `done`, «вы» is the account from `myself`, a person is shown by the display name. Every open Jira
task of mine lands in a left group: a live session that is not working (idle, done or waiting) or an open MR puts
it in «need», as for GitHub; without either a doing or todo status can be started, any other status goes on without
me, with the status as its words. The «+» list (`fetchEpicList`) is asked by the
Tasks window itself, once per opening of the list: GitHub's open issues labelled `EPIC` that involve me, and the
Epic Links of my unresolved Jira tasks (the field id is asked by name).

`epic.js` `buildEpic` turns an `Epic`, my MRs and the live session rows into the view model: three groups
(need, auto, ready), the GitHub queue by repo with reasons and the bottleneck, Jira's open rows by story, and the
done rows. The per-item rules (which group, the words, the one action, the PR found by the board's key rule) are in
`epic-rows.js`. It is pure and built in render, so search, a session's state and a new snapshot show at once.

The task pane's text is not in the snapshot: the Tasks window reads it on demand when a row or card is opened
(`fetchTaskDetail`, `io/task-detail.js`, cut at `DETAIL_CUT_MS` 15 s), from GitHub through `gh`, from Jira and
GitLab with the keychain token. `task-detail.js` builds the request (`detailTarget`) and parses the answer to
`{ body, comments, status, updatedAt }`: comments oldest first, the last 30, each text clipped; Jira's wiki markup goes
through `jira-wiki.js` (`wikiToMarkdown`); every text goes through `safeLinks` (`safe-links.js`), which keeps
only `http` and `https` links. It does not parse markdown: outside fenced blocks it escapes every `](` whose
address does not start with `http:`/`https:` (`]\(`), every `![` (images never load; a simple image keeps its alt
text), every `]:` (no reference or footnote definitions at all) and every `<`, whatever follows it
(`&lt;`), except a whole `<https://…>` autolink of printable ASCII with no space or bracket inside; inline code is left as it is (except `]:`) when it opens and closes on one line by
CommonMark's rule (a run of N backticks closes only with a run of exactly N), when no span in the text spreads over
lines, and when no kept link or `$` stands before it in its paragraph and no `|` before its end on its line; any
other backtick shields nothing. A fenced block stays as it is
only when every fence-like line in the text is a plain column-0 backtick fence (no whitespace but spaces and tabs) (next to a table, only one after a
blank line or another such block). `paneFacts` gives the facts column; `task-subject.js` finds what the pane
is about (`epicSubject` for an epic row, `cardSubject` for a board card).

### From a card to New session

`tasks-start.js` fills New session for a card's Start, Review or Estimate (`prefillFor`). The card arrives through
a shared value (`TASKS_START`, written by the Tasks window), so every field is checked as untrusted; a prefill from
anywhere else goes through `cleanPrefill`. The first message is `message`, filled from the text for the action
(`MESSAGES` in `trackers.js`, overridden by `trackers.messages` in `config.json`). Start, Review and Estimate default
to the bare link `{url}`; Start has one text for both places, and the window does not change the field when the
place changes. An empty text is legal and gives an empty field. `{key}`, `{title}` and `{branch}` are filled too; the
branch reaches the agent only through `{branch}` in a text. The texts are edited in Settings → Trackers (a group of
three one-line fields; a field that holds the default is removed from `config.json`); a `startWorktree` in an old
`config.json` is ignored.

### Ideas

`ideas.js` is the model of `ideas.json`. `bin/patchbay-idea` and the ⌘I popup each drop a request file into the inbox;
the keys copy (`roles/ideas-inbox.js`; no other copy writes the file) files them with `cleanRequest` and `addIdea`. An idea
made in a side branch belongs to the conversation the branch was forked from. The popup sends its acts through
one shared value, `IDEAS_ACT`, whose `earlier` list keeps the acts a single value would lose between two looks;
`newActs` takes the ones newer than the last taken, oldest first. A Start from an idea carries `idea` (the session
is the idea's work); an Issue carries `dropIdea`, and the idea is removed once that session is created.

`patchbay-idea --project <id>` does not use the inbox: it asks (`kind: "idea"`, `roles/ideas-ask.js`) and prints
Patchbay's answer, so a coordinator takes work out of its notebook only after the idea is in the file. The project must be
of the asker's world. The same title and text in the same project is not written twice, so a command whose answer was lost
can simply be run again. Too long a title or text is refused there; the old form without `--project` still works with
Patchbay closed, cuts as before and now says so. `by: "coordinator"` is put by Patchbay from the terminal or the folder
the command ran in (`ideaAuthor`), never taken from the request. `patchbay-state --project <id>` shows the
first 300 characters of each idea's text.
Herdr now and then never ends a file call, which would hold every ask for half a minute: the write has 4 s (`SAVE_LOST_MS`)
and one more try; an idea already there is not written twice.

## Settings, worlds, config and locales (`mods/patchbay/lib`)

The lib files here are pure. `io/config.js` (re-exported by `io.js`) reads and writes `config.json` and Herdr's
`settings.json`, keeps the config's `.bak` and posts the config-changed signal; the settings window
(`ui/settings*.js`) draws the sections.

### The span editor

`config.json` is the owner's file, and Herdr's `settings.json` is Herdr's. Neither is ever parsed and written back
whole. `json-edit.js` reads the text into a tree of spans (`spanTree`: each object or array knows where it starts
and ends, each member runs from its key to the end of its value) and `editConfig` replaces, adds or removes only
the span of the one value it was asked to change. That keeps every key the schema does not know, every `~/` path,
the key order, the indent unit and the line endings as the owner left them. A new key goes last in its object, in
the file's style; an edit that would leave text which is not JSON throws, and then nothing is written.
`settings.js` builds the settings window's edits on top of it. For Herdr's file it changes only `appearance` and
the `sounds` keys.

### Writing a settings file

`writeWithRetry` reads, edits and writes only while the file is still what it read. Herdr's `writeTextFile(text,
expected)` refuses a stale `expected`, so a change another writer made in between survives: the edit runs again on
the new text, up to three times. `before` is where io keeps the config's `.bak` (the text before the run's first
save). `fromEmpty` lets an edit run on a file that is not there yet. After a save, io posts the config-changed
signal (`CONFIG_SIGNAL`, the shared `patchbay.config`, `{ at }`, with `at` from `signalAt`). Every copy of the mod
reads its config again once per new `at` (`configDue`). A copy that starts takes the signal already there as seen
(`configStart`), because it reads its config fresh anyway.

### Reset, undo and the other window actions

Reset section removes the section's schema keys, so `parseConfig`'s defaults apply. The owner's own keys, and the
section's object, stay. Worlds keep every world and project (they are the owner's data, not settings); only how
they show goes back to the default. Notifications are Herdr's sounds, so their reset is an edit of Herdr's file.
The window keeps the text from before a reset, and Undo writes it back through `undoReset`, but only while the
file is still what the reset wrote. "Open config file" does what the sidebar does for a file an agent created:
the panel shows Files, and patchbay-files gets the path in the shared `patchbay.files.open` and opens it as a code tab. The sound picker is
Herdr's `pickFiles` (one file), run by io's `pickSound`; `soundPick` reads its answer.

### The config schema

`config.js` parses `config.json` with a default for every field. A value of the wrong type or outside its list
falls back to the default, and a file that is not JSON is the whole default. The parsed config is the one every
other module reads. Its paths are absolute (`~` expanded, no trailing slash); the raw-text edits keep the file's
`~` forms. `projectForCwd` places a folder in the project with the longest root that covers it. A project's
`baseBranch` is where its new worktrees start (`new-session.js` `startPoint`); with none, they start from origin's
default branch.
`HUES` is the order in which a new world takes a free hue: the five cool ones first, then the ones furthest from
them. The Worlds section shows all twelve sorted by hue, and a hue already in the file is kept even when it is not
on the list. Tracker addresses are https, because the token goes in a header; http is allowed only for a server
on this machine.

### Worlds and projects

`worlds-base.js` holds what both edit modules use: the raw file's worlds (`rawWorlds`, the file's own values with
their indices), lookup by id, the name and project-id checks, and `fail`. `worlds.js` has the worlds, the
remaining checks and the moves (`moveWorld`, `moveProject`, and `dropOver` / `dropEdit` for a sidebar drag).
`worlds-projects.js` has the edits of one project. Each edit finds its world and project by id in the text it is
given, never by an index from an earlier read, because `saveConfig` reads the file again on every try. A world or
project that is gone throws `no world …` / `no project …`, which `errorKey` turns into "changed elsewhere". Every
other failure is an i18n key.
An id is made once from the name (`slugId`, `uniqueId`) and never changes, because `sessions.json` and the
sidebar's view keep it; a project keeps its id when it moves, so its sessions follow it. A project id is unique
across every world. Whether a folder exists is the caller's check: io's `isFolder` is async, while these edits
are not. Sessions placed in a removed project show under Other.

### Locales and i18n

`locales/en.js` and `locales/ru.js` hold the same keys with the same `{placeholders}` (the gate checks this, see
`docs/quality-gate.md`). A key's prefix names the screen it belongs to (`sidebar.`, `settings.<section>.`,
`tasks.`, `wt.`, …). Other mods cannot import these files, so `tabsUi` (`tabs.js`) publishes their words in
`patchbay.ui`: the `chat.*` keys as `text.chat`, `view.*` as `text.view` and `files.*` as `text.fileView`, each
without its prefix. `t` falls back to English, then to the key itself.

## Tokens, the tab bar and the sidebar's trees (`mods/patchbay/lib`)

`tokens.js` holds the sizes, the palettes and the world channel colours; what each token means is in
`docs/design-system.md`, and its values are pinned by `tokens.test.js`. `isDark` takes the palette from Herdr's
appearance (`settings().dark`) and the config's theme only while that is unknown, because Patchbay's theme setting
writes Herdr's own; `lightOf` picks the light palette by the light theme Herdr shows. Channel colours are computed
from oklch with Björn Ottosson's OKLab matrices (`oklchToHex`).

### What the sidebar publishes for the other mods

Herdr does not let one mod import another's files, so the sidebar publishes what the others draw through
`setShared`, as plain values (the shared value is serialised, so no functions; that is why other mods have no
`tint.halo`):
- `tabsShare` gives `patchbay-tabs` each tab's session: name, state, agent glyph, world hue and channel colour.
  A tab with several sessions is named by its most urgent one, and the tabs go in tab id order, so equal input
  gives an equal JSON and the value is not posted again for nothing.
- `tabPlaces` gives each tab its folder (`{ key, label, wt }`), so the bar can show the tabs of one folder. It takes
  the sessions from `liveSessions()` and the shells from `liveShells()` with the project `placeForSpace` found.
- `tabsUi` is `"patchbay.ui"`: theme, language, density, palette, sizes, the fonts, the board's metrics (`board`),
  the stage hues (`hue`), the five plain tints, the words of the bar, the chat (`chat.*`), the view switch (`view.*`)
  and the Files panel (`files.*`), and `worlds` (`worldsShare`): each world's `id` and `hue` and its projects' `id`,
  `name`, `folder`, `repos` and `worktreeRoots`, so a mod can place a folder in its project (`projectForCwd`) and name
  it. `tk.channel` is a function and is derived by the
  reader (`uiOf`).

### The Worlds tree and Pinned

`tree.js` builds the Worlds view: configured worlds, their projects, and in each project its sessions (task groups
under `sidebar.grouping`), sleeping and lost ones folded into a count, then its shells. Before that, `model()`
(`roles/sidebar-render.js`) lays `withEpicGroups` (`lib/epic-of.js`) over the sessions it hands to `buildSidebar`
only: a session whose task, or failing that its worktree folder's number, names an item of a pinned epic (or the
epic itself; GitHub in the repo of the session's project, Jira by key) gets `epic: { key, name }` and stands under
the epic's group line, formed even for one session. The epics come from `tasks.json`, read by the sidebar copy at
start and again whenever the keys copy's `patchbay.tasks.state` changes its `at` (`followEpics`); with no epic
snapshot the task grouping is as before. Status, Pinned and the published rows never see `epic`. Empty projects and worlds
are left out. Sessions and shells without a configured project go to a pseudo-world at the end, whose world and
project both have the key `OTHER`. A pinned session is listed only in Pinned (`pinnedSessions`), in pin order,
awake or asleep, never folded.
Whether a world or project shows open comes from the view: `collapsed*` lists, which the sidebar keeps in its store
(`roles/records.js`), and `opened*` lists, kept only in memory, which open a world the config keeps closed.
`toggleView` moves a key between the two. With `expandOnlyCurrent` off a project is open unless folded by hand, and
that fold is stored. With it on the projects follow the focus instead (`followCurrent`, `toggleFollow`,
`followedView`): the sidebar keeps an in-memory `follow` of the current project (the focused terminal's; a terminal
outside every project keeps the last one) and the projects opened or folded by hand since; when the current project
changes the hand clicks are dropped, so the new current project opens and every other one folds. The stored
project folds play no part then. The current project's world (`worldOf`) opens too, even if folded by hand; a click
folds it only until the next switch (`toggleFollowWorld`), and once left it shows as stored again. Other worlds keep
their stored folds. `startTab` picks the view to show on start.

### The Status view and a row's second line

`status-tree.js` builds the Status view (`buildStatus`): sessions grouped by what they need from the owner, and
the second line of a row (`rowLine`), which the Worlds tree uses too; `tree.js` re-exports them so importers read
one module. A row carries `projectId` for the session menu's Move list. A row without a project shows
`sidebar.other`, as ⌘K does. `nextTarget` is the "next" command's pick among the waiting rows.
By project (`by: "project"`) every row moves into its project's group; a group gives the rows in sight (`rows`), the
free rows it folds (`folded`) and whether the owner unfolded it (`unfolded`, the view's in-memory list toggled by `toggleFold` in
`roles/records.js` and emptied by `markShown` whenever another session is shown: a peek, never stored). The badge and `nextTarget` read the by-state groups, so the view never changes them.

## The copies, io and the scripts (`mods/patchbay/main.js`, `io/`, `bin/`)

### One view, many copies

`main.js` is one Herdr view class that Herdr opens in several places: the sidebar, and a copy per window or
helper (find, keys, new session, menu, settings, tasks, brand, ideas, finish, worktrees, child). A copy's
role comes from `props().role`; `INIT_OF_ROLE` and `RENDER_OF_ROLE` give its init and render methods, and any other
role is the sidebar. The methods live in `roles/`, one file per concern, and `mixIn` puts them on the class (a copy
of `patchbay-chat/main.js`'s `mixIn`). Sessions and their state come from Herdr (`terminals()`, `agents()`,
`spaces()`); a log is read only for what Herdr does not give (question text, a pending ask, title, branch, cwd).

### The door to io

`io.js` only re-exports `io/`, one file per concern: `data.js` (Patchbay's own files), `config.js`, `ideas.js`,
`logs.js`, `git.js`, `keychain.js` and `trackers.js`. Only `io/`, `roles/` and `main.js` import `herdr` and
`fs/promises`; `lib/` stays pure and `ui/` imports no io (`io-door.test.js`, ESLint). ESLint bans only the exact
`../io.js` in `lib/` and `ui/`, so `io-door.test.js` reads every module outside `test/` and fails on any other
import of a file under `io/`. Logs are never read whole: only a bounded tail and what is appended to it
(`lib/tail.js`, `readRange`).

### Patchbay's data files

Everything Patchbay writes is under `data/patchbay` in Herdr's app folder; Herdr's own `settings.json` is the one
file outside it that it changes (Theme and sounds, as Herdr's Settings page does), and it keeps no backup of it.

- `sessions.json` (the store) and its `.bak`. A save copies the file as it is on the disk to the `.bak` before the
  run's first write and then at most once in five minutes (`STORE_BAK_EVERY_MS`), and never a file that does not
  read as a store, so a broken one cannot replace a good copy. The copy is always read from the disk, never taken
  from memory. The sidebar's `loadStore` makes the file only when it does not exist; a broken one falls back to the
  `.bak`, then an empty store, and is never written over. The `.bak` is read only then. The keys copy reads with
  `readStore`, which never writes.
- `config.json` and `config.json.bak`, the text before this run's first save (later saves leave it). After a write
  io posts `CONFIG_SIGNAL` (`patchbay.config`, `{ at }`) so the other copies read it again.
- `tasks.json`, the Tasks board's snapshot: a cache, so no backup; only the keys copy writes it. It also holds
  `epics`, the last read of each pinned epic (the pins themselves are in `config.json`, `trackers.epics`). The task
  pane's text is never written: it lives in the Tasks window's memory.
- `ideas.json` and `ideas-inbox/`. Shared values: `IDEAS` (`patchbay.ideas`, `{ count, at }`, posted after a write
  and at start) and `IDEAS_WORK` (`patchbay.ideas.work`, `{ boot, work }`, the sidebar's ideas in work,
  `lib/ideas.js` `ideaWork`). An inbox file's name becomes the idea's id once filed.
- `perf.json`, and two debug files read once and removed: `narrow-fake.json` (`herdr-app do patchbay.narrow-test`:
  `{ width }` in design px or `{ clear: true }`) and `settings-test.json` (`herdr-app do patchbay.settings-test`:
  `{ path, value }`, no value removes the key).
- `.kc-*`: a keychain command file, alive only while a token is written (below); one a dead run left is removed
  before the next write.
- `removeOldFiles` deletes what the scanning version of the mod left behind.

### The Herdr host, as io meets it

Facts about the host that shape io (each pinned by a test named after it where a stub can show it):

- `fs/promises` has no `stat`: `isFolder` asks `test -d`, sizes come from `stat -f`. It has `exists`, which Node's
  lacks, so `loadStore`'s create path and `removeOldFiles` run only in Herdr.
- `fs.mkdir` takes only `recursive` and throws on any other option, `mode` too, which Node takes: a folder closed to
  other users is made by `makePrivateFolders` (`io/data.js`: mkdir, then `chmod 700`).
- There is no `setTimeout`: every wait is the caller's `cx.sleep`, passed in as `sleep(ms)`.
- `fetch` has no timeout and cannot be aborted: each tracker source is cut after 30 s and the Task field's lookup
  after 10 s; a late answer is dropped.
- `exec` has no stdin and its command line shows in `ps`: arguments always go as an array, never a shell line,
  and a secret never goes into one.
- `writeTextFile(path, text, expected)` refuses a stale `expected` (see Writing a settings file); with `expected`
  null it writes only a file that does not exist yet (`writeIdeaRequest`'s own name).
- Herdr refuses a `settings.json` it cannot use, says why in `settings.error` and keeps its last good settings, so
  `saveHerdrSettings` reads that file after the write and reports it as the save's error.
- A file is picked by Herdr's own `pickFiles` (since app 0.1.18): `prompt` is the confirm button's text, not a
  title, so it gets a short label; `null` is a cancel, a rejection a failure.

### The Herdr host, as the test stubs imitate it

`mods/patchbay/test/stubs/hooks.mjs` sends the bare `gpui-kit`, `gpui-base` and `herdr` imports to `stubs/ui.mjs`
in the test's process only, so the views, the roles and `main.js` run under `node --test`. The stub keeps these
host rules, so a test fails where Herdr would:

- An element has only the methods `gpui-kit.d.ts` declares; any other name throws (`the stand-in knows
  gpui-kit's methods only`).
- A handler (`on_*`) registered from a virtual list's item renderer throws; a row's click comes through the
  list's `on_item_click` by the row's key (`the stand-in draws every row of a virtual list at once and refuses a
  handler from its item renderer, as Herdr does`). Search everywhere's list (`ui/find.js`) and New session's project list
  (`ui/new-session.js`) take their clicks this way, and the ideas window's list is a plain scroll area for the
  same reason.
- A click reaches the element under the clicked one too unless the inner handler calls `stop_propagation`; the
  stubs' click cx (`clickCx` in `stubs/ui.mjs`) counts those calls so a test can require them.

Where the stub departs from Herdr on purpose: a virtual list draws all its rows at once, so a test sees each of
them; `exec("test", ["-d", path])` asks the real file system unless a test gives its own `H.exec`, as `isFolder`
does in Herdr; `watchFolder` and an empty `nextCommand` never resolve; `H.failWrites` refuses that many writes
before the next one succeeds.

### Tokens in the keychain

The trackers' tokens live in the macOS keychain (service `patchbay`, accounts `jira` and `gitlab`). Writing one
goes through a command file made empty under `umask 077`, which `security -i` reads and the shell then removes;
only the file's path is ever an argument. Only token-shaped text is taken, so the line in the file cannot be bent.
`security -i` reports a failed command only on its output, so the keychain is read back to see whether it took
the token. A token is only ever put in a request header, never in an argument, an error text or a file.

### Worktrees

`addWorktree` makes or reuses the worktree a new session starts in and never resets or removes anything: when a
branch has diverged or a fast-forward fails, it says so and the owner sorts it out. A worktree already at the path is
reused only when git itself says its HEAD is the branch (`symbolic-ref`: a detached HEAD or a same-named tag is
not) and its common git folder, resolved absolute, is the repo's, which also holds when the repo is itself a
linked worktree.

### The scripts

The bin scripts are installed outside any `package.json`, where Node reads them as CommonJS, so they import
nothing and take Node's modules through `process.getBuiltinModule`; what they share with `lib/` is kept in
registered copies. `bin/patchbay-idea "<title>" ["<body>"]` without `--project` (stdin is the body when there is no body argument)
drops one JSON request file into the inbox, by a rename so the inbox never sees half a file; no network, no other
file. `HERDR_APP_HOME` names Herdr's app folder (the tests point it at a temporary one).

The chat's paperclip and the sound row both use Herdr's `pickFiles` (several files for the chat, one for a sound).

## The roles (`mods/patchbay/roles`)

Each copy of the view (see One view, many copies) runs the methods of its role. `roles/shared.js` holds what more
than one role needs: the shared keys below, the timings, the host command names, `tok` (every palette a role draws
with; the light one is the one Herdr's light theme names, `lightOf`), `isRail` and two small checks. A role's own
constants stay in its file.

### Values the copies hand each other

The copies of `mods/patchbay` do not rely on sharing memory: what one copy must know of another goes through Herdr's
shared values (`setShared` / `shared`), which are plain JSON, never through module state (a module-level variable
there holds nothing another copy needs). The chat relies on more (see "The Herdr host, as the chat meets it"). A request
or an act carries `at` (ms). The copy that takes it keeps the stamp of the last one it took, seeded at start from the
value already there, so whatever was posted before it started is old news (`newerAt`, `freshRequest`, `takeAct`,
`configStart`). While the sidebar still loads, a command, a menu choice, a view or a finished session waits, but only
for `LATE` (2 s); an older one is dropped. The sidebar looks for requests every `CMD_TICK` (150 ms, in memory). A
popup that closes posts its `{ id }` under its *closed* key, so the copy that opened it knows whether the overlay it
holds is still open (`closeIfOpen`).

- Search everywhere (⌘⇧F, ⌘K): `patchbay.find.closed` `{ id }`; `patchbay.find.flip` `{ at }` and `patchbay.find.show`
  `{ tab, at }`, the keys copy's asks to an open window (flip «Outside git», show a tab); `patchbay.find.seen` `{ id, at }`,
  the window's answer to each ask; `patchbay.find.memory` `{ tab, wide }`, what the next window opens on.
- Sessions: `patchbay.sessions` `{ boot, rows }`, the sidebar's rows with address and
  `projectId`. `boot` is stamped when the sidebar starts, so a reader can tell this run's value from a kept one.
- Commands: `patchbay.cmd` `{ name, at }`. Commands come to the keys copy, which is always shown, unlike the
  sidebar's column. `next` needs the store, which only the sidebar holds, so the keys copy hands it over. This
  works with the sidebar hidden too (see §The Herdr host, as the roles meet it).
- The session menu: `patchbay.menu.act` `{ name, id, projectId?, at }`. The menu is a popup copy; what is chosen
  there is done by the sidebar, the store's one writer.
- New session: `patchbay.new.request` `{ projectId, prefill?, at }`, `patchbay.new.closed` `{ id }` and `patchbay.pending`
  (see The New session window; at most `PENDING_MAX` entries). A pending entry is `{ at, cwd, name, task,
  projectId, review?, idea?, space, tab }` when the window saw the agent's tab appear, else `{ …, space, before }`
  with the tab ids the space had before (`space` null for a space made for the project).
- First messages: `patchbay.first`, a list of `{ at, text, cwd, space, tab }` or `{ at, text, cwd, space, before }`
  (at most `FIRST_KEEP`), its `at` the pending entry's. With no space yet, `before` is every tab there was.
  The sidebar alone delivers them and rewrites the list as entries go or find their tab.
- Conversations: `patchbay.chat.bindings` (`BINDINGS`), written by the chat and read by the sidebar's snapshot
  (see Conversation bindings).
- The tab bar: `patchbay.tabs` `{ boot, tabs, places }` (`places`: the folder each tab belongs to, since the bar
  shows one folder's tabs, from every space) and `patchbay.ui` (see What the sidebar publishes for the
  other mods), published by the sidebar copy alone, outside render.
- Terminal / Chat: `patchbay.view.act` `{ id, addr, view, at }`, posted by ⌘J (the keys copy), the pane header's
  switch (`patchbay-pane`) and the chat's. `view` is the view wanted, never a toggle. `patchbay.view.debug`
  `{ tab, active }` is the keys copy's view of the stack's shown child, written only when it changes.
- Files: `patchbay.files.open` `{ path, sessionId, at }`, for `patchbay-files`, which opens it as a code tab. The sidebar posts it for a document
  the shown Claude session created since its log was first read (`lib/created.js`).
- Ideas (⌘I): the panel column's Ideas button (`patchbay-tabs`) asks with `patchbay.ideas.request` `{ at }`; the popup's close posts
  `patchbay.ideas.closed` `{ id }`; its Start, Issue and delete go to the keys copy as `patchbay.ideas.act`
  `{ id, ids?, action, at, earlier, offered?, items? }` (`lib/ideas.js` `newActs`; `ids` when one act is for several ideas). A New session started from an Issue says so with
  `patchbay.ideas.done` `{ id, at }`, and the keys copy removes that idea. The sidebar publishes which ideas have
  a live session and what it does as `patchbay.ideas.work` `{ boot, work }` (`lib/ideas.js` `ideaWork`), for the
  popup.
- Settings (⌘,): the panel column's Settings button asks the keys copy with `patchbay.settings.request` `{ at }`; the
  window's close posts `patchbay.settings.closed` `{ id }`. The window is a dialog the mod frames itself
  (`SETTINGS_SIZE`), and the keys copy opens it.
- Side branches: `patchbay.side` `{ at, branches: { [tabId]: entry } }`, written by the keys copy and read by
  `patchbay-chat`'s side copy. An entry is `{ id, addr, conv, parent, parentAddr, name, agent, title, quote,
  startedAt, saved, resumed, rows, pending? }` (`listOnly` and `entryOf` in `roles/side-branch.js` build it): `rows`
  is the conversation's records for the list, `addr` null while the tab shows only the list, `pending` the first
  message of a branch not yet saved. The side copy asks through one queue, `patchbay.side.acts`
  `{ acts: [{ act, tab, at, ... }] }` (`lib/side.js` `appendAct`; an act older than `ACT_KEEP` is dropped): `close`, `new`, `reply`
  (`addr`, `quote`), `open` and `remove` (`id`), and `said` (`id`, `text`, `cut`, `conv`) and `conv` (`id`,
  `conv`), which write the record.
- Tasks (⌘⇧K on «Доска», ⌘⇧J on «Сессии»): with the window closed, the key opens it on its tab (`props.tab`,
  with `props.opened`, the opening's stamp). The window publishes the tab it shows as `patchbay.tasks.tab`
  `{ id, tab, at }` (its overlay id) when it opens, from the handlers that change the tab, and from its `CMD_TICK`
  (which catches the fall back to the board when an epic is gone), never from render. With the window open, the keys copy reads
  it: when it names this window and another tab, the keys copy posts `patchbay.tasks.show` `{ tab, at }` and the
  window (`tasksShowTick`, once per `at`, nothing from before its opening or older than `LATE`) switches through the
  tab click's handler; in every other case (the key's own tab, nothing published for this window yet, a previous
  window's value, or a switch asked before that the window never answered) the keys copy closes the window at once
  and forgets it, as ⌘⇧K always did, so a stale open state costs one press at most. The keys copy refreshes the board's data (`lib/tasks-store.js`) and publishes `patchbay.tasks.state`
  `{ boot, at, busy, sources: { jira|gitlab|github: { connected, error } }, badge, pub }`. The window asks for a
  refresh with `patchbay.tasks.refresh` `{ at }`, and its close says the board was seen with `patchbay.tasks.seen`
  `{ at, id }`. The panel column's Tasks button asks for the window with `patchbay.tasks.request` `{ at }`. A card without a
  session asks for New session with `patchbay.tasks.start` `{ card, action, at }`, which the keys copy fills
  (`lib/tasks-start.js` `prefillFor`). The panel column posts `patchbay.tasks.hello` `{ at }` when it starts; the keys copy
  answers by publishing the state again, with `pub` saying when it answered. The column trusts a state whose `pub`
  is not older than its hello (`reviewsWait`) for its dot, so it never trusts a state kept from an earlier run. The window is a dialog the mod
  frames itself, its height a share of the window's (`TASKS_SIZE`).
- The narrow window: `patchbay.window.width` `{ width, at }` (design px, by `patchbay-tabs`); `patchbay.sidebar.wide`,
  the owner's sidebar width while it is a rail (a number; null when not narrow). It is kept, so a restart while the
  window is narrow still brings it back. The keys copy posts what it last saw and did as `patchbay.narrow.debug`
  `{ width, fake, hidden, sidebarPx, wide, rail, decision, at }` (`fake`: the width came from `narrow-test`).
- The title block's toggle: `sidebar.width`, the wide width kept while the sidebar is a rail, and
  `sidebar.collapsed`, a flag for older mods (see The title block).
- Worktrees: the Finish window (role `finish`) and a project's worktree list (role `worktrees`) are opened by the
  sidebar, which knows the live sessions. The list is asked for with `patchbay.worktrees.request`
  `{ projectId, at }`: by the settings row's button, and by a Finish window opened from the list as it closes, so
  the list comes back. An ask that comes while the sidebar loads, or is older than `LATE`, is marked as taken and
  never opened. The Finish window says a session it closed is finished with `patchbay.finish.done`
  `{ id, at }`, and the sidebar archives it.

### Timings and switches

- `STATUS_TICK` (1 s): the sidebar compares Herdr's statuses, in memory, with no I/O.
- `SAFETY` (30 s): the safety pass. The pids are asked for again and `config.json` is read again. The logs have
  their own time (`lookAgain` in `roles/live.js`, `rereadEvery` in `lib/created.js`): a missing log is looked for
  again, and a found one is read again when it was not read for `SAFETY` if somebody may be writing it unseen
  (Herdr says the agent works, the log's last turn is still on, or its folder has no live watch: Pi, OpenCode, a
  watch that failed), and for `QUIET_SAFETY` (5 min) otherwise: a folder watch can miss a write, and a session
  that never reported a status to Herdr has no status change to wake its log either.
- A look at a known log is one process: `tail -c +<offset>` reads from the byte before the place the last read
  stopped at (`readFromByte`, `grownSince` in `lib/tail.js`). That byte is a line end, so a file that gives
  another byte there was replaced and is read afresh; one that gives nothing (gone, shorter), more than 4 MB
  (`GROWTH_READ_BYTES`), or whose last read stopped inside a line (`atLineEnd`) is measured with `stat` and read as a
  range, as a first read is. Herdr's `fs/promises` has no `stat` and no read of a range.
- A log grows by megabytes at once: a screenshot an agent looks at is one line of 1.2 MB, and Claude writes it twice.
  So nothing here goes through a growth letter by letter in script: `utf8Length` leaves it to the engine (a regular
  expression and `encodeURIComponent`), `COUNT_AT_ONCE` letters (256 K) at a time with a `cx.sleep(0)` between, and a
  growth past the cap is refused by its length, uncounted. Up to 4 MB is read on from where the last read stopped, not
  as the log's last 512 KB: those may lie inside one picture and hold no record that says anything of the session.
- `SLICE_MS` (15 ms): the longest stretch of log parsing before a role yields to Herdr.
- Reading the logs (`readDue` in `roles/log-reads.js`) has no loop of its own to die: a timer set for the moment a log
  is due calls it, and so does the status tick once a second. It starts the due logs, at most `READS_AT_ONCE` (3),
  each as its own short task. The session on screen goes first and takes no place from the others, so it never waits
  behind them. An error in one read is counted (`counts.failures`) and the last 50 are written to `loop-errors.json`
  in Patchbay's data folder; that log's next read starts fresh. `loop-errors.json` and `perf.json` are written by
  `io/note-file.js`: one write at a time, the newest text wins, into a file of its own beside and then renamed, so two
  writes, or two windows, never mix in one file. The file on disk is not read first, so a broken one is simply replaced.
- A read frees its place as soon as the log is parsed. Keeping the records and publishing (`showSoon`) are work over
  all sessions, the longest stretches of script here, so they run after it in a task of their own, once for all the
  reads that ended meanwhile. Run inside the
  read, they could be stopped by Herdr for their time on a busy computer: the read then never ended and kept its place.
  A stopped
  showing is made again by the status tick after `SHOW_STUCK_MS` (5 s): what is not shown yet is known by counters
  (`readsDone`, `readsShown`), not by a flag the stopped script had to clear.
- A read is dead when it made no step for `STEP_MS` (15 s; `FIND_MS`, 40 s, while its log is looked for). Each step
  calls `reach`, and each process of a look has 10 s (`LOOK_WAIT`), so a slow disk is not taken for a dead read. A dead
  read's place is freed, it is written as `stuck` with the step it stood at ("reading …" is the process, "counting N
  letters …" the script after it), and its late answer or late error changes
  nothing. The pids are read beside the logs; an answer older than the one already taken is dropped (`takePids`).
- Saving the store (`flush` in `roles/records.js`) has the same clock: a save older than `SAVE_STUCK_MS` (15 s) is
  taken over by the next `flush`, which the status tick asks for while a save is under way. A stuck save that lands
  late, over a newer one, is followed by one more write of the latest store.
- Herdr allows 1024 outstanding host tasks (sleeps, spawns) per runtime and **throws** from `cx.sleep` and `cx.spawn`
  past it; a throw in an endless task ends the task with nothing written anywhere. So a wait that is raced against
  something else (`Promise.race([x, cx.sleep(ms)])`) is never used where it repeats faster than it runs out: the
  losing sleep stays outstanding until its time. A 2-minute sleep after each read can use up all 1024 within minutes when every session resumes at once, and then
  no log is read until the mod is reloaded
  (`test/logs-load.test.js` replays it on `test/stubs/host-clock.mjs`, a host with that limit). The folder watches
  (`watchLogs`) are endless tasks, so each safety pass starts again one that ended.
- Herdr also stops a script that runs too long at a stretch (a render: about 50 ms; a task: about 600 ms, by the wall
  clock, so a busy computer reaches it with a tenth of that work) and a stopped script runs no
  `catch` or `finally`, so nothing may be freed only there: a read's place is freed by the clock. What every render
  repeats for each session is kept (`lib/memo.js`): a reply's text is read apart once (`replyParts` in `lib/state.js`),
  a line is made plain once (`plainLine`), a folder and a space are placed once per config. A row's whole reply is
  made plain only while the row is open (`opened` of `buildStatus`): done for thirty sessions on every render it
  alone took 60–80 ms in Herdr's engine.
- `test/status-e2e.test.js` drives the real pieces end to
  end (a real log file read with `stat`/`tail`, `tick`, `keepRecords`, the Status tree) for Claude and Codex logs,
  a Claude that never reported to Herdr, and Pi and OpenCode, which Patchbay knows only by Herdr's word. Leaving a
  session means opening another session: switching to a tab with no session does not read it yet.
- `PERF`: when true, the sidebar writes `perf.json` every 10 s (the counters, the refreshes' timings and bytes read,
  a line per session).
- `DEBUG`: when true, `herdr-app do patchbay.narrow-test` and `patchbay.settings-test` work (see Patchbay's data
  files); install again after changing it (`scripts/install.sh`).
- The sidebar is drawn as a rail while its width, in logical px and so divided by the window's zoom, is under
  `RAIL_BELOW` (`isRail`).

### Busy marks and endless loops

Herdr stops a script that runs too long, by the wall clock, and a stopped script runs no `catch` and no `finally`. So a
mark that says "this work is under way" is never cleared only by the work's own end. `lib/hold.js` is the one way to
hold such a mark (copied into the chat as `busy-hold.js`, into the files and the ports mods as `hold.js`):

- `hold(view, name, forMs)` gives the hold, or `null` while another holds the name. It ends with `free()` or by the
  clock, whichever comes first; work with several steps calls `longer(ms)` at each. After every wait the work asks
  `held()`: if its hold is over, another run has begun and its late answer is dropped.
- `HeldSet(forMs)` is a `Set` whose entries end by the clock, for marks by id.
- The time is longer than the longest honest run: the ports' scan 45 s, the files' tree 45 s for each folder, a refresh
  of the tasks 3 min, a check of the trackers 1 min, a pass of the sleep a little under the gap between two passes, a
  session being closed 3 min, a side branch being forked 90 s, a coordinator being started 1 min.

What happens after a stop, where it is not simply "the next tick does it again": a refresh of the tasks is asked for
again at once (`giveUpLost`); the write of the tasks starts a new chain past a write older than 15 s; a side branch's
edits stay in their list until they are written, and writing one twice changes nothing; a session whose closing was
stopped and that still lives is shown awake again (`wakeLive`); the chat builds its conversation again when the building
was stopped, and its other marks end in `releaseFlags` (`chat/follow-watch.js`).

An endless loop (the host's commands, a folder watch, the looks on a redraw) only waits and hands each thing to a task
of its own (`cx.spawn`). The work used to run inside the loop, so one stopped or throwing piece of work ended the loop:
no shortcut answered until a reload, or a folder was watched no more while its mark said it was.

Not under this rule: marks that live and end with a window (the settings, the history and Git windows: closing the
window clears them) and the chat's `picking`, which is a state of the screen too.

### The sidebar copy

The sidebar, and any role this build does not know, owns the store. It first reads the config and the store; a
project it only guessed for a session is dropped at once, so it never pins the session (`unpinAutoRecords`). Then
it watches Claude's and Codex's log folders, takes the requests above, and runs the status tick, Open on launch
and the safety pass. `config.json` is read again at once when the settings window wrote it (`CONFIG_SIGNAL`), and
at each safety pass; a signal posted while it loads waits, with no `LATE`, and is taken once the first read is
done. The two reads can overlap, so only the latest one started is kept (`reloadConfig`).

What it keeps, per session: the log (`{ agent, path, since, lookedAt, offset, parser, meta, facts, created }`),
the Herdr status the last tick saw, and when its refresh may run and last ran. It also keeps the pids asked about
since the last safety pass, each first message's send in flight and last refusal, and whether the store has
changes not yet written (`dirty`). What is opened by a click against the defaults, the unfolded children and the
rows under the pointer are kept in memory only, so a restart folds them again.

The sessions are built once per render (`model`), not per row, from the live snapshot, the logs' facts, the store
and the config. The Status model feeds its own tab, the tab's waiting count and the rail. Building them also
unfolds a session when an agent opens beside it (`unfoldBeside`).

### Renaming and dragging in the sidebar

A rename keeps its field in `editing` until Enter saves it, or until Esc, a blur, or a field that never got the
keyboard ends it. A session's new name goes to the store. A world's or a project's goes to `config.json` through
`saveWorlds`, written as Settings writes it: `saveConfig` signals every copy, this one too, which then reads the
file again. A project's folder and id stay as they are. An edit the checks refuse changes nothing, and a write that
fails (even the data folder failing to be made) is absorbed, so the file stays as it was.

A drag keeps the pressed row in `drag` and drops it through `lib/worlds.js` (`dropOver`, `dropEdit`). The rows
under the pointer say what a drop there would mean.

### Terminal / Chat in the keys copy

`roles/view-switch.js` is the keys copy's side of Terminal and Chat. ⌘J (`keysView`) flips the shown view at once
and posts it for the sidebar to keep. The keys copy remembers its own act ahead of the sidebar's rows and posts it
again until they show it (`resendView`). `viewTick` shows an act asked for elsewhere when it is for the shown tab.
When another tab is shown, it shows that session's remembered view (`viewOnRedraw` at once, `viewTick` as the net). It does so only on a tab change, so it never
undoes a switch the sidebar has not written yet.

### The side branch in the keys copy

`roles/side-branch.js` runs ⌘. and ⌘⇧. (see Side branches) in the keys copy only. ⌘. (`side`) hides the shown
tab's branch when the panel shows it, shows it again when the panel is hidden or on something else, and otherwise
opens the conversation's last free record (`lastFree`), or forks a new one. ⌘⇧. (`sideNew`) always forks a new
branch of the focused session, killing the shown branch's process first (`holdSide`); the old one stays in the
list. Only the shown branch has a process: hiding, another branch chosen, a removal or the tab's end kills it, and
the entry stays as a list-only one while records remain. Nothing is done before the records are read
(`sideDoc`), and a conversation whose id is not known yet (`isBareId`) gives the start-failed toast.

`roles/side-acts.js` reads the records at start (`sideInit`) and takes the side copy's acts (`takeActs`), newer
than a mark seeded at start; `said` and `conv` acts queued before the start are still taken once the records are
read, as they carry the owner's words. Record edits are applied to `sideDoc` at once and written one after another
(`drain`); a branch is `saved` only once its record is in the file. A write that fails leaves it unsaved with its
first message in `pending`, gives one toast, and is tried again every `SAVE_RETRY` (`retrySaves`).

`roles/side-tick.js` (`sideTick`, every `CMD_TICK`) takes the acts and the retries, then:

- hides branches whose fork, parent or tab is gone;
- kills labelled leftovers and branches a core restart revived as a plain resume;
- makes the right panel follow the shown tab.

Liveness verdicts wait for two ticks in a row, since one snapshot may lag. A fork younger than
`FORK_START_GRACE_MS` (30 s) since its launch here (`sideLaunched`, else `startedAt`, as a resumed branch's cut may
be old) may not be in `terminals()` yet, or may still show a shell, so until it has been seen, or seen running, it
is not counted as dead or revived.

The panel remembers, per tab, what it showed before the side chat. A tab change that is also a space change leaves
the panel to `patchbay-tabs`. `hc run` starts the fork on this computer, so a session on another machine is
refused, for ⌘. and for a reply in a branch alike. `hc` has no `on` (a machine to run on), and lifting that guard needs `knownAgents({ on })` back.

### The keys copy

The keys copy (role `keys`) is a zero-width block in the tab row, outside the sidebar's column, so it is shown
while ⌘B hides the sidebar. It holds the mod's one `nextCommand` loop (`roles/keys.js`, `ACT_OF_COMMAND`): ⌘⇧F
(`find`), ⌘K (`jump`: Search everywhere on «Sessions»), ⌘T (`new-now`), ⌘N, ⌘J, ⌘,, ⌘⇧K (`tasks`), ⌘⇧J (`sessions`), ⌘., ⌘⇧. (`side-new`), ⌘I, ⌘⇧H and ⌘⇧A (`theme`: writes Herdr's `appearance` opposite to what is shown, `flippedAppearance`) run here at once; ⌘E (`next`) needs the
store and is handed to the sidebar (`patchbay.cmd`). When `patchbay.sessions` is stale (the sidebar has not started this run: hidden
since a restart or a layout switch), the rows are built here from Herdr's live data and the store, read only, and
⌘E is done here too; nothing is marked seen then. `keysReady` says the config and the store have been read once.
They are read at start. The config is read again every `SAFETY` and on each new `CONFIG_SIGNAL` (`followConfig`).
The store and the pids are read again every `SAFETY` only while `patchbay.sessions` is stale; once the sidebar
lists the sessions the pids are left to it and the store, kept for the last project of a world (Tasks → start), is
read once in five minutes. The agents people can start (`knownAgents`, a login shell each time) are asked once
for a run of the app by the sidebar and the keys copy (`programsOfThisRun`, `io/agents.js`) and again after a
`CONFIG_SIGNAL`; a window that lists agents asks Herdr itself when it opens. Only the answer is kept between views,
never the promise: a host call belongs to the view in whose turn it is made, and Herdr never settles it once that view
is closed. For the same reason a host call is never made from a bare promise callback
(`Promise.resolve().then(() => knownAgents())`), which has no view of its own. Either one leaves the sidebar at
"Reading sessions…": an install can make the views twice in one build, and the second sidebar then waits for the
question of the first. Herdr keeps an answer for a minute and gives it at once, so an install made within that minute
does not hang.
The same rule holds wherever something is read once for all views: the chat's slash commands, an agent's settings, the
facts its attachments need (`patchbay-chat/slash.js`, `agent.js`, `attach.js`) and the file lists of Search everywhere
(`io/find-files.js`) are asked for in the asker's own turn, and what was found is kept, never the promise.

The sidebar's start (`roles/sidebar-start.js`) looks after itself: a start that has not listed the sessions in 5 s, or
threw, is written to `loop-errors.json` as `start` with the step it stood at, and made again, after 10, 20, 40 and then
every 60 s; a loaded sidebar sets no more checks. From the second start on the agents are not waited for; until they
are named (`agentsUnnamed`) no record of a bare session is dropped, as it may be one the list would recognise.

What it does per command:

- ⌘T starts the default agent in a new tab, in the current session's project folder. The tab goes to that
  project's own space (`placeTab`). On a space of another machine the agents are asked of that machine
  (`knownAgents({ on })`) and the tab stays where the focus is, since `placeTab` knows only this computer's
  spaces. No agent list gives an error toast; no default agent installed, a warning.
- ⌘N opens New session with the shown session's project chosen, else the focused folder's.
- The keys copy alone opens the New session, Settings, Tasks, Search everywhere and ideas windows, so it alone holds their
  overlay ids (`newId`, `settingsId`, `tasksId`, `findId`, `ideasId`). Each opener, asked again while its window
  is open, closes it (`closeIfOpen`). New session with a prefill (a board card) replaces an open one instead.
  The panel column's Settings, Tasks and History buttons do not toggle: an open window stays, except that Settings
  asked for a section (the Tasks window's Connect asks for Trackers) opens again there. Its Ideas button is ⌘I.
- Search everywhere is not toggled: asked again while open, the keys copy publishes an ask instead (⌘⇧F flips
  «Outside git», ⌘K shows «Sessions»), and the window answers each ask it takes with `patchbay.find.seen`. An ask
  left unanswered for `LATE` means the window went without its close role running, so the next key closes the
  old id and opens a new window. The window gets the rows as they are now, without what only the keys copy needs
  (address, project id, view), with the focused session's id and file scope (`fileScope`). ⌘I gives the popup the focused session's project and the conversation an idea comes from, which for a
  side branch is its parent, not the fork.

Every request it takes (the `+`, a board card's Start, the panel column's buttons, the ideas popup's acts, Terminal / Chat,
the side copy's acts) has a mark seeded at start from the value already there, and every `CMD_TICK` timer looks at
them in a fixed order. A window width published before this run is not acted on until something changes
(`narrowDue`), so a restart does not shrink the sidebar again. `share` gives a value to `setShared` only when its
JSON changed, so readers are not woken by an equal value. In `DEBUG` builds two more commands read the debug
files (see Patchbay's data files).

### Popups: Search everywhere, the session menu and the child's look

A popup copy writes nothing of Patchbay's. It hands over what was chosen through a shared value first and closes
itself last, because the close ends the copy. The opener learns that a popup is gone from its *closed* key, which
`roles/close.js` posts as the view closes, before it releases the copy's inputs and scroll handles (Settings: two
levels of section state; the Finish window opened from the worktree list asks for the list again; Tasks says the
board was seen).

- Search everywhere (role `find`, `roles/find.js` and `roles/find-sources.js`): a fixed-size dialog with one field
  and the tabs All, Sessions, Files, History, Tasks, Ideas, Settings. Sessions are the rows it was given and the
  settings come from `settingRows`; files (`git ls-files` per folder of the scope), history, tasks and ideas are read
  in the window; a history scan answering an older query is dropped. Each source loads only when it is wanted: files
  on «Files» or once text is typed on «All»; the history context and scans on «All» and «History»; a task board
  refresh (`TASKS_REFRESH`) on «Tasks» or once text is typed on «All». Tasks and ideas are cheap local reads and
  are read at once. Opening on «Sessions» or «Settings» starts no git, no history scan and no refresh. A file list is
  kept in `io/find-files.js` for `LIST_TTL_MS` (60 s) per folder and «Outside git» state, and two asks at once share
  one read; whether that reaches a second window depends on Herdr running the copies on one instance of the module
  (see "The Herdr host, as the chat meets it"), so within one window it is sure, across windows assumed. Shared
  values are not used for it: they are persisted and wake every mod. A closed window starts no further git or `rg`
  call (`stale`); a folder that is not a repository is walked by `rg` for at most `PLAIN_TIMEOUT_MS` (5 s); every
  list is split only up to `MAX_FILES`. File names are ranked before the `MAX_FILE_ROWS` cap (`lib/find-rank.js`):
  0 the name starts with the text, 1 the text runs along word starts («sescon» → SessionController), 2 it is inside
  the name, 3 its letters are in order; ties by the shorter name, then the shorter path; a query of several words
  takes its worst word. A longer query narrows the last matched pool instead of the whole list, and the ranked
  files are kept apart from the other kinds, so history or tasks arriving do not rank the files again. On «All» files
  come after every other kind (files are rarely the target, and many of them would push the rest down); the
  other kinds are ranked by score, then the kind order (sessions, settings, tasks, ideas, history), and the files'
  own top 200 follow in their own order. ⌘⇧F on a tab without the «Outside
  git» switch moves to «Files» instead of flipping it unseen. The selection is a row's id; none means
  the first shown row, and typing resets it to that row. Enter hands the row over (a session selects its tab
  itself, a setting, a conversation, a card or an idea goes as a request to its own window, a file to the Files
  panel) and closes once. A row without a tab cannot be opened. The sidebar sees the new shown session on its own.
- The empty list's line comes from `emptyKey` (`roles/find-verdict.js`): searching while any kind the tab searches is
  unread, failed when one of them broke, nothing found only after that. A page with only hidden conversations reads the
  next one by itself. While a longer or shorter query is searched the found conversations stay (`keptHistory`).
  `io/watched-run.js` marks an answer as not whole when a program was stopped by its time limit or a signal, or a base
  was locked; a program that is not installed is no failure. The History window follows the same rule (`historyPhase`).
- The session menu (role `menu`): the sidebar's right click (`roles/session-menu.js` `menu`) opens it at the
  pointer with its rows in groups (`GROUPS_OF_KIND`; a session's: pin, rename and move, finish) and, for Move to
  project, the project list built from the config, which the popup does not read. The list opens in the menu's own
  place and replaces it; Back opens the menu again where it stood, Move lit. On the list, Back counts as before
  the first row, so Down lights the first project and Up the last; Up relies on `moveRows` always putting a world
  head first. The choice goes to the sidebar as `patchbay.menu.act`. The sidebar does it (`MENU_ACTS`): rename
  turns the row into a field, move and pin change the store; New session, New project here and the Settings rows
  ask the keys copy, as the `+` and the panel column do. Finish opens the Finish window: a session whose folder (its
  `dir`, else its `cwd`) is under its project's `worktreeRoots` gets the checks, else only its tab closes; when
  another live agent shares the tab, only its terminal ends.
- Copy session ID (`copyId`, in the rename group): the agent's own conversation id, the one its resume takes
  (`claude --resume`, `codex resume`, `opencode --session`, `pi --session`). A row whose id is real (`knownId` in
  `lib/session-id.js`: not the `t-<address>-<pid>` stand-in) carries it at once. A stand-in id is looked up when
  the menu opens, by the agent's finder in `io/session-id.js` (`FINDERS`, one entry per agent): Codex by the
  rollout or writer lock its process holds (`find`, a registered copy of the chat's), OpenCode by `--session` on
  its command line, else the latest root session of its folder in its database touched since the process started,
  and nothing when two OpenCode terminals share that folder (counted over all live terminals, an agent beside a
  session included: `sameAgentHere`); Pi the same way, by `--session`/`--session-id`, else
  the newest file in its own sessions folder for that directory (`piSessionDir`) written since it started.
  Claude needs no finder: the sidebar already knows its id (Revive's label, `sessions/<pid>.json`). An agent with
  no finder (Cursor, Gemini and the rest, until one is written) shows no row. No id, no row: a stand-in never reaches the clipboard.
  The id goes to the popup as `copyId`, which writes the clipboard itself and posts no act.
- The child's look (role `child`): a click on a task child (a background subagent) opens it, with the session and
  the child; a terminal child is shown by Herdr itself (its tab, or a peek over this one), live and typed into,
  with no window of ours. The look reads the subagent's own log (its last `SUBAGENT_LOG_TAIL_BYTES`, its last
  `SUBAGENT_STEPS_SHOWN` steps), and for a terminal its screen (`hc read`), at once and every `CHILD_TICK_MS`,
  one read at a time; a read that outlasts `CHILD_READ_TIMEOUT_MS` is given up. A terminal's state is Herdr's
  now; a task runs until its log says it is over. A terminal that is gone closes the look, marked closed first.
  Close terminal ends only a live child of the session's terminal (never its tab, never the session's own
  terminal); Open the session selects its tab and hands the seen mark over, as ⌘K does.

### Open on launch and ⌘E in the sidebar copy

`roles/launch.js` decides Open on launch once per sidebar copy, every `CMD_TICK` until decided (`launchDue`):
Herdr's age is asked of `ps` once; an unknown age (ps failed) is never a launch. It waits until Claude's session ids
and every live session's log have been read, at most `LAUNCH.wait` after the copy started. `markShown` records
the shown session for "last". ⌘E goes to the oldest waiting session (blocking first), and from a waiting one to the
one after it; the current session is the focused terminal's, else the one in the focused tab.

⌘[ and ⌘] (`back`, `forward`) walk the sessions the owner has been on, as a browser's Back and Forward do
(`lib/visits.js`, `roles/visits.js`, in the keys copy): every `CMD_TICK` a change of the focused terminal or tab is a
visit; a new visit after going back drops the forward part; a closed session is stepped over; while Herdr has not yet
shown the session stepped to (`WAIT_FOR_FOCUS_MS`), the old focus is no new visit. The history lives in memory.

### The New session copy

The New session window (role `new`: `roles/new-window.js`, `new-create.js`, `new-project.js`) reads the config and
asks git and Herdr; it writes nothing of Patchbay's but `config.json` for a new project. A prefill (a board card,
`lib/tasks-start.js`) is checked field by field once the config is read; Advanced is then open, and with no project
none is guessed, so Create waits and the project field has the focus. The footer says loading until the config, the
programs and, for a worktree, the folder's branches are in. Git is asked once per folder.

Create goes in a fixed order: the new project (create mode: its folder, `git init` when it is made, the world and the
project in `config.json`, the config read again), the worktree (git's error stays in the window and nothing else is
made), the agent's tab in the project's space (a new space for a project that has none, `placeTab`), the pending
entry and the first message, and the close last, since the close ends the copy. The agent starts without the
message; the sidebar types it. The tab is told by the tab ids before and after `run`: one new tab names the
entry's tab, else the entry keeps its space and the tabs it had.

A picked project drops a prefill's repo that is not one of its folders; a review stays a worktree of the author's
branch and an estimate the project folder, else the project's own place applies. A folder git cannot make a
worktree of turns the worktree tile off and a start falls back to the project folder; a review's checkout is left
as asked and git's error at Create says why. A prefill's branch is checked out as it is only while it is the branch
typed (a review's always), and its first message, shown on one line, is sent with its lines while it is not edited.
The Task field is looked up once typing has paused `LOOKUP_PAUSE_MS` on a tracker key with no name typed; only
the latest answer for the task and project still typed fills the empty fields. A GitHub `#N` is looked up only in a
project, since its repo is the project's remote.

In create mode the folder follows the project's name, beside the world's projects, until it is typed over or
picked; whether it is there is asked once per path, on the window's tick.

### The Finish window and the worktree list

The Finish window (role `finish`) gets the session (null when opened from the list), `dir` (the folder it works in;
null for the project's own folder, where nothing is removed), the project's `worktreeRoots`, the live sessions (for
busy) and `from` (the list's project, asked for again as it closes). Finish closes the session first (only its
terminal when another agent shares the tab, and only once), waits up to `AGENT_GONE_WAIT_MS` for its agent to be
gone, checks the worktree again (what is removed is what git says now), makes the plan and runs its git commands one
by one; the first failure stops the rest. Anything that stops it stays in the window. Changes found by the second
check are not a failure: the owner looks and chooses again. The store is the sidebar's, so a closed session is
handed over with `patchbay.finish.done`.

Whether the agent is gone is asked of two sources (`waitGone`): the window's list of terminals at every poll, and the
core itself (`hc get <address> --json`, every `CORE_ASKED_EVERY_MS` and once more at the end). In a copy of the mod that has run for a while,
the window's list can show a terminal as live for the whole wait after the core ended it within a second; a reloaded
copy does not lag. Only the core's own word counts (`endedInCore`:
a state that is not `live`, or no such terminal); an answer that cannot be read says nothing. A session with a
worktree is handed to the store (`patchbay.finish.done`) only once its agent is gone: when it really did not stop,
the close is refused, the session stays live and `patchbay-close` can be asked again, instead of a closed session
with its worktree left behind.

The worktree list (role `worktrees`) lists every worktree of the project's folder and its repos but each repo's own
folder (a folder that is not a repo lists nothing), checked one after another. Remove on a clean row checks it again
and removes it with its local branch; Remove… on a risky row opens the Finish window for it, without a session, and
the list closes; the Finish window brings it back.

### The sidebar's live state, logs and store

`roles/live.js` takes Herdr's sessions every `STATUS_TICK` (`tick`): it follows a session that changed its id
(`followIds`, before `dropBare` removes bare records absent from the snapshot), claims the New session window's
entries (`claimPending`), delivers first messages (`roles/first-send.js`), forgets gone sessions and publishes.
Only a changed status, or a young session's log not found yet (`lookDue`), asks for a log. A Claude or Codex
terminal with no known pid has the agents' pid files asked again, once per pid. The work loop ticks without a cx,
so only the timer's tick ends a rename.

`roles/logs.js` runs one refresh at a time, each session at most once per `REFRESH_GAP_MS`. A refresh reads a log's
last `FIRST_READ_TAIL_BYTES` the first time, then only what was appended, and yields to Herdr every `SLICE_MS`.
After each refresh the records are kept and a store write that failed earlier is tried again. A log marks `read`
once a refresh finished, also when no log was found, and Open on launch waits for that. A document the shown Claude
session created opens in the Files panel when the layout has one (Codex gives no such signal).

`roles/records.js` is the store's one writer: a change goes to the store in memory first, then `flush` writes the
latest one, one write at a time, so a click during a write is never lost; a failed write stays dirty. Records of
sessions gone a week are pruned only once the pid files were read (so a live Claude session is not taken for a gone
one), then at most every `PRUNE_EVERY_MS`. Collapsed folds are kept in the store, opened ones in memory.

Patchbay's own marks decide "finished" and "read", for every agent alike. Herdr turns `done` into `idle` once a
pane was on any screen (the terminal's `herdr.seen` label), so its word cannot tell a read session from an unread one.
`keepRecords` stamps `finishedAt` when a session it saw `working` on the previous pass is now stopped (not sleeping,
lost or blocking; `lib/finished.js`), and `sessionState` calls a session done while `finishedAt` is newer than
`seenAt` (or, for a finish from before Patchbay started, while Herdr still says done). So a finished session keeps the
blue dot (`finishedUnread`, `lib/unread.js`: Status, Worlds, the Sessions board) until the owner leaves it in Patchbay. A session is marked read when the owner leaves it, not when it opens: `roles/launch.js` `markShown` calls `leave`
(`lib/shown.js`) for the session shown before, which marks it read unless it was marked unread while open, and
`holdFor` gives the new one an in-memory hold (`{ id, group, openedAt }`). While held, the open row stays in its
Status group («Ready» or «Decide») instead of jumping out, and dismissing it or marking it read lets the hold go
(`group: null`). The hold is never written to the store. The wait badge counts and follows live-waiting rows only,
not rows kept in «Ready». The sessions the sidebar builds carry `said` (the whole last reply, code dropped) and
`turnAt` (when the last turn began) uncapped for the open row; they are not published in `patchbay.sessions`.

### The ideas inbox and the ideas window

`roles/ideas-inbox.js` runs in the keys copy alone, the one writer of `ideas.json` (see lib §Ideas). It files the
inbox at start, whenever the inbox folder changes and every `INBOX_POLL_MS` (1 min) besides, one run at a time
(an empty inbox is seen by listing the folder, and `find` runs only when it holds a `.json` name); a request
during a run asks for one more and waits for it. A run still going after `ABANDONED_RUN_MS` counts as abandoned
(Herdr leaves a cancelled task's promise pending for ever, so its `finally` never comes) and the next request starts
a fresh one and logs it; before this the inbox stayed unfiled until the mod reloaded. A run reads each file and files every valid request in one write; the files go
only after that write, and stay when it fails. A file whose stat or read failed stays for the next run, as does
one that does not parse while it may still be being written (`MAYBE_STILL_WRITTEN_MS` by the time in its name);
anything else that is not a request is removed. The count of ideas is published as `patchbay.ideas` after a
write, and once at start whatever happens. Every `CMD_TICK` the keys copy takes the popup's acts and
`patchbay.ideas.done`: deletes and descriptions go in one write before any New session opens, so a Start right
after a Save is filled from the new text. The inbox is filed before the acts, so an act on an idea the popup has
only just added finds it; the acts wait for that at most `ACTS_WAIT_FOR_FILING_MS`, so a hung run delays them, never
loses them. The acts wait for the config, and `LATE` still applies.

The acts of one look run as `ideaWrites` (`roles/ideas-writes.js`), one batch after another (`inTurn`), each a read
and a write of `ideas.json` as it is then, so ideas filed meanwhile stay. A deletion first copies the whole ideas to
`ideas-removed.json` (`{ version, removed: [{ idea, removedAt }] }`, `lib/ideas-removed.js`), then removes them;
"restore" puts them back whole, in their places by time. A copy is dropped after `KEPT_MS` (1 min) and at start; the
window offers it back for `UNDO_MS` (10 s), also when it was closed in between. Each deletion prolongs the offer, so
it names the ideas still offered (`offered`) and their copies begin their minute anew; the return carries the ideas
themselves (`items`) for a copy that is gone, and the keys copy takes them out of the shared value once used
(`lighterActs`). A deletion held up between the two files deletes nothing that was asked back since (`ideasReturned`).
A broken `ideas-removed.json` is begun anew (`startsOverWhenBroken`); a broken `ideas.json` is never written over.

`roles/ideas-window.js` is the window copy (role `ideas`; its parts are `ideas-edit.js` the description, `ideas-pick.js` marks and moves,
`ideas-undo.js` deletion and return, `ideas-view.js` filters, focus and drawing). It reads `ideas.json` at start and again whenever
`patchbay.ideas` changes, and follows `config.json` for the projects' names. Enter with text shows and selects the new idea at
once (`pending`, kept over rereads until `ideas.json` has it) and drops an inbox request under the same id (the keys
copy files it). The write is spawned with no owner, so Esc right after Enter does not cancel it; a failed write
takes the row back and returns the text to the line. An act on a row whose request is still being written is sent
once the write succeeds (also with no owner), and dropped with the row when it fails.
Start and Issue go to the keys copy and close the popup, which ends this copy; delete hides the row at once and
the popup stays. Go on an idea in work selects its session's tab (it is read when the owner leaves it, as for any shown session), and nothing goes
to the keys copy. While a description is edited the top line does nothing; a click into it ends the edit.
The selection is an id: ideas that arrive move neither it nor the marks, the search or the typed text, and the
selected row is scrolled to again only if it was in view. The idea under edit is shown and current whatever the filters
say; gone from the file with its text changed, it stays (`iw.lost`) and Save restores it with that text. When a filter hides the selected idea the first shown one
is taken; an idea just written lifts the filters that would hide it. An act that has not reached the file in
`ACT_LOST_MS` (5 s) is taken back: a deleted idea shows again, a return is offered again.

### The settings copy

`roles/settings.js` (role `settings`, drawn by `ui/settings.js`) reads `config.json` and Herdr's `settings.json`
at start, and `config.json` again on a `CONFIG_SIGNAL` newer than the window's start (another copy wrote it).
Every change is written at once. After a read, each project folder is looked at once, after the window is drawn,
yielding every `SLICE_MS`, so Worlds & projects can mark a missing one. A failed write is said in the bottom bar
(a check's key in words, else the error as it is). A write's follow-up, such as a reset's Undo offer, runs before
the window is drawn again. The bar offers Undo after a reset that changed something; any later `config.json` write
takes it away, since what the reset wrote is gone, while a write of Herdr's `settings.json` leaves it. After a
Herdr write the window holds what the file holds now, even when Herdr refused it. Showing another section takes the
status and the Undo away. Open config file (and keys.json from Shortcuts) shows the file in the Files panel and
closes the window so the panel is seen. The sidebar width setting resizes the layout (a personal tree edit), or,
with the narrow rail on, sets the width the keys copy brings back. The Trackers section learns only whether a
token is there, never the token.

### The settings window's sections (`ui/settings*.js`)

`ui/settings.js` draws the frame and lists `SECTIONS`, one object per `SECTION_IDS` entry, each in its
`ui/settings-<id>.js`: `{ id, title(t), render(ctx), init?(ctx, cx), reset?(raw), afterReset?(ctx, cx),
undoReset?(ctx, cx, undo), leave?(ctx, { closing }) }`. `render` returns the body's elements, its heading first.
`init` runs once when the window opens, while the config may still be unread, and makes the section's InputStates
(see §The Herdr host, as the roles meet it). Their handlers are bound there once, so they call a function that
each render puts in the section's state again (`applyWidth`, `act`); that way they act on the latest drawing, not
the first. `leave` runs when another section is shown or the window closes.
`ctx` is built by `roles/settings.js` (`hostCtx`, `stCtx`). `save` and `saveHerdr` take the cx of the click (a cx
is never kept) and resolve to `{ ok, changed, text, error }`. `state` is the section's own, kept while the window is
open; on close every value in it with `release()` is released, one level down too.
Reset section is `runReset`: `config.json` through `reset`, and only when that write went in, `afterReset` for
what the section keeps outside it (Herdr's appearance and sounds, the sidebar width). It returns the undo, or null
when nothing changed. A section without `reset` (Shortcuts) has the button off. `runUndo` writes `config.json`
back only while it is still what the reset wrote, then runs the section's `undoReset`.
What each section stands for:
- General: Theme is Herdr's own `appearance`, so every layout follows it. The sidebar width (44–480) resizes the
  layout, or is remembered while the narrow rail is on. Its reset also sets Dark and the width 288.
- Sidebar and Chat edit their objects in `config.json`. In Chat, the agent's own default model or effort is the
  key removed. Only a model id that can go on the command line is written, and one written by hand is shown as it
  is. Quick phrases is a switch that stays off until that function exists.
- Notifications are Herdr's sounds (`sounds.enabled`; `blocked` plays when an agent needs the owner, `done` when it
  finished), so `config.json` holds nothing of theirs. A sound is an MP3 picked by the system picker
  (`pickFiles`), one picker at a time, since the owner may take minutes.
- Shortcuts only reads: `keys.json` is the owner's file (any edit makes all of it theirs), so it is shown in Files,
  never written.
- Trackers: a token lives only in the token field's InputState, which is cleared and released as soon as
  `tokens.save` returns; the section keeps only whether a token is there. GitHub goes through `gh`. An address is
  saved on Enter and on leaving the field, once for both.
- Worlds & projects edit `config.json`'s text by id (lib §Worlds and projects) and show the file's own values (`~/`
  paths). A field of the chosen world or project is saved on Enter or on leaving it; a new item's only on Enter or
  its Add button. A bad value is said under its field and nothing is written.

### The sidebar's view (`ui/sidebar*.js`)

`sidebarView(model, ui, tk, lang, handlers)` returns two elements, the head row and the list. `model` is what the
sidebar copy builds per render (`tab`, the `waiting` count, `worlds`, `pinned`, `status`); `ui` is its in-memory
view state (`now`, the current `project`, the rows under the pointer, `editing`, `drag`, `openChildren`); `handlers`
are what a row asks the copy to do (open, toggle, menu, add, rename, drag, children, dismiss). The Worlds and the
Status views share one context made once per call (`sidebarCtx`) and the row parts in `sidebar-rows.js`.

### The Tasks refresh and the Tasks window

`roles/tasks-refresh.js` runs in the keys copy (see lib §The snapshot and the refresh). It reads `tasks.json` at
start, then every `CMD_TICK`, in memory, looks at a closed window (`patchbay.tasks.seen`), a request and a due
timer (`refreshDue`). One refresh runs at a time, and none while no source is connected. Whether a source is
connected is kept as a boolean: Jira and GitLab need an address and a token in the keychain (only io reads the
token); GitHub counts as connected until `gh` says otherwise, and a request or a change of the trackers' part of
the config asks it again. A source that lost its address or token drops its items. While the window is not
seen (`window().visible` is false: minimised, hidden, covered, on another desktop) the timer does not fetch; a request
still does, and the timer catches up once the window is seen again. The keys copy's own fields:

- `tasksHelloAt`: the panel column's hello last answered, from 0, so a hello posted before this copy started is answered;
  `tasksPub`: when it answered (`pub`, kept by later publications).
- `tasksInit` / `tasksChecking` / `tasksChecked`: the first connection check started, one running, one done; no
  refresh before a check is done.
- `tasksDirty`: the snapshot changed by a check and not written yet; `tasksWrite`: the chain of `tasks.json` writes,
  each of the snapshot as it is when its turn comes, so the newest lands last.
- `tasksAgain`: the trackers' part of the config changed, so the refresh after the check asks with the new
  addresses. A config read that lands during a check or a refresh is looked at again once they are over (Settings
  asks for a refresh at once after an address is saved, and that refresh may still run on the old config). Only a
  change of the trackers' part asks the keychain, never the safety pass.
- `tasksReqStart` / `tasksReqAt`, `tasksSeenAt`: requests and closings before this copy started are old news. A
  request during a refresh is looked at after it, being newer than the snapshot then.

A refresh asks the repos' remotes again when due; a failing `git` keeps the old ones. A failed source is not asked
again before the next interval, and its items stay; a refresh that fails as a whole gives the sources it asked a
fixed error text, never the error, which could hold a token. The first refresh that got an answer sets the board's
seen mark, as if the window had been closed then, so what comes later counts on the column's dot before the window was
ever opened. The badge is 0 while the sidebar's rows cannot be made yet.

`roles/tasks-window.js` (role `tasks`) asks for a refresh when it opens, whether by ⌘⇧K or the panel column, and reads
`tasks.json` at open and again whenever `patchbay.tasks.state` has a new `at`. The board is built in render from
the snapshot, the config and the sidebar's live rows, so a session's state shows at once; a state or rows from an
earlier run (`staleBoot` against `props.boot`) are not used, and then no session is offered. An empty snapshot
that never fetched draws no board, and a chosen world gone from the board is forgotten. A card's click opens the
task pane; its button keeps the action: a session's tab, Start, Review or Estimate. A card without a session asks
the keys copy for New session (`patchbay.tasks.start`) and the window closes, which marks the board seen.

The window's other parts are mixed into the role from their own files. `roles/tasks-epic.js`: the tabs (Board,
then the pinned epics from `config.trackers.epics`, each built with `buildEpic` from `snap.epics`), the open tab
(`tw.tab`: "board" at every opening, «Сессии» when ⌘⇧J opened the window; never remembered), the epic bar and the row actions (open → the session, review → the PR's page,
start → `TASKS_START` as a card's Start), and which epics have «Готово» open (`tw.doneOpen`, while the window is
open). `roles/tasks-add.js`: the «+» list; every pin or unpin rewrites `trackers.epics` from the file as it is on
disk, rereads the config at once and asks the keys copy for a refresh (`TASKS_REFRESH`), so a new epic's items come
with that refresh. `roles/tasks-pane.js`: the open pane (`tw.pane`) and the answers kept by target key
(`tw.details`, until the window closes); a late answer only fills its own key; the pane closes on a second click,
its cross, Esc, another tab, or a snapshot without its task. `roles/tasks-rename.js`: renaming an epic tab in
place (`tw.rename`, a fresh `InputState` per rename, as the sidebar's `startRename`); the tab's `on_click` sees
`click_count` 2 after the first click has already switched to it, so a single click never waits; Enter saves, Esc,
a blur after the field got the keyboard, or another tab cancel. Esc takes one layer at a time: the tab rename, the
«+» list, the pane, the search text, then the window. The head is `ui/tasks-head.js`; the bodies are `ui/tasks.js` (board),
`ui/epic.js` with `ui/epic-rows.js` (epic), `ui/epic-add.js` (the «+» list, in a host `Popup`) and
`ui/task-pane.js`.

### The title block

Patchbay's title block (role `brand`, `ui/brand.js`) is a small copy that follows `config.json` at start, on
`CONFIG_SIGNAL` and every `SAFETY` for the language and the look; it writes nothing to it. Tasks, Ideas, History and
Settings are not in the sidebar: they are the bottom group of `patchbay-tabs`' panel column, which asks the keys
copy for each window, as the keys copy is each window's one owner. The title block shows the logo, "Herdr", the
magnifier (Search everywhere, ⌘⇧F; ⌘K opens it on «Sessions») and the sidebar toggle, and
reads the sidebar's width from the layout. The toggle goes to the rail and back: it keeps the wide width in
`sidebar.width`, also sets `sidebar.collapsed` (mods edited before the rail went by width still read the flag), and
resizes the sidebar to the rail, 76 px on macOS (room for the traffic lights) and 44 elsewhere, or back to the kept
width or `SIDEBAR_DEFAULT`.

### The Herdr host, as the roles meet it

- `cx.sleep` throws once the copy's build is replaced (a mod reload), and that ends a loop such as the log-folder
  watch or the keys copy's command loop (which sleeps 0 after each command for this). A `watchFolder` that throws
  ends the watch, and the safety pass still finds the changes.
- All mods share one script memory of about 254 MB. Once it is full every view shows "This view could not be
  re-rendered" with `Null"null"` and no press works (a render stopped for its time says `interrupted` instead).
  `Promise.race([p, cx.sleep(ms)])` in an endless loop, where `p` may stay pending for hours, keeps 1 to 2 KB a turn
  until `p` settles, which can fill the memory within days. Such a loop subscribes to `p` once and
  wakes its nap from there (`settledAcrossNaps` in `patchbay-files/open.js`, `watchDir` in the chat's `follow.js`).
- A hidden copy's timers still run.
- A mod replaced while the app gets little processor time can leave a shown copy on the old build while every new overlay is
  of the new one, with no error in `herdr-app status`. The two share no module state, only `shared` (`docs/disk-space.md`).
- A pointer release outside the panel never reaches the mod, so a drag is cancelled when the pointer leaves the
  list, and nothing stays held.
- A popup menu keeps the keyboard for a moment after it closes. So a rename field asks for focus again at 120 and
  300 ms, takes a blur before it ever had focus for the menu letting go, and gives up at 600 ms.
- An input's state is released on a timer (`cx.timer.after(0)`), never inside its own event.
- `InputState.new` needs a live host call, so a window's inputs are made in `init`, never in render.
- A text field keeps Esc and Enter before the view sees them, so a window that edits text binds them itself in
  the field's key context (the ideas popup's description: `pb_idea_edit > Input|TextArea|Textarea`), and leaves
  Shift+Enter to the field for a new line. A key that Herdr's `keys.json` or the field itself has (`cmd-p`, `cmd-f`,
  `cmd-backspace`, `cmd-a`) never reaches `on_key_down`: the ideas window binds these in `pb_ideas > Input|…` too, and
  the field's own act is then done by hand (`ideaFieldSelect`, `ideaFieldErase`): after a bound action `cx.propagate()`
  does not give the key back to the field.
- A click beside a text field takes the focus from it, and then no key of the window is heard: the ideas window gives
  it back on every press (`ideaFocusBack`). A window in the background gets no `focus` events.
- A textarea with no height is one row high; the ideas description grows from 3 to 16 rows (`set_auto_grow`).
- A popup or dialog opens no popups of its own, so a `select` (`ui/controls.js`) and New session's lists open inline,
  right under their field.
- A list keeps its scroll position only through a scroll handle the copy holds, so New session's project list scrolls
  through `listScroll`, made with the window's state and released by `roles/close.js` as the view closes.

## The Files panel (`mods/patchbay-files`)

### What it is and how it is split

A clone of Herdr's own `files` mod (`mod.json` `cloned_from`), placed in the patchbay layout's `panel-body` stack
as its child `files`. It is only a tree now: a file opens as its own code tab (`mods/patchbay-code`, below), never
inside the panel. The view class in `main.js` keeps the state as flat fields on the instance and hands the work to
plain functions that take the instance:

- `folders.js`: which folders are open, their entries, git's marks, Java heads, the folder watch and the refresh that
  follows the focused pane.
- `heads.js`: the first 60 lines of the shown `.java` files (at most 40 per refresh, one `stat` and one `head` call,
  cached by path and mtime, local only): `kinds.js` reads `interface`/`enum`/`record` from them for the row's icon.
- `kinds.js`: a copy of the code mod's file kinds (`quality/copies.json` `file-kinds`): kind, icon, tone, folder
  roles, git tones, the shown name (`.java` dropped).
- `open-code.js` and `code-tabs.js`: copies of the code mod's `openCode` and registry helpers (`code-open`,
  `code-tabs`), so a click on a file opens or selects its tab.
- `open.js`: requests to open a file, the debug key and the host's commands.
- `io.js`: what the host is asked (a folder's listing, git's marks, where the focused pane is). When the focused pane
  is a code tab, the place is that tab's `root`, and its file is the tree's highlighted row.
- `lib.js`: the pure parts. `ui/` draws: `look.js`, `tree.js` and `frame.js` (the box, the header and Esc).

The look and the words come from the sidebar's shared `patchbay.ui` (`uiOf`). Until the sidebar has published,
`FALLBACK` gives the dark palette and the English words, both pinned to their originals by `lib.test.js`.

### The tree

The panel follows the focused pane: its folder, its machine and its space make the context's key (a code tab's file
is not part of it, so going between two files of one worktree keeps the tree). When the key changes, the old place's
open folders are kept by key and the new place's are restored. A folder is read once when opened, closing one drops
everything under it, and a read that comes back after its folder was closed or the context changed is dropped. Each
folder keeps at most `PER_FOLDER` entries and all open folders together `TOTAL`. The tree and git's marks are read
again every 10 s and on every change the folder watch sees (only for a folder on this machine); both skip a hidden
panel, and a window that is not seen (`window().visible`), which catch up once shown.

The listing is one `sh` script with the folder as its argument; on a Windows host, or on a machine that has no
`sh`, it is PowerShell. PowerShell facts that no stub can run, kept in the script's named parts: its output is set to
UTF-8, which `exec` decodes, since it would otherwise use the console code page; a link keeps the directory
attribute even when its target is gone, so it counts as a folder only when the target exists; other reparse points
(OneDrive's folders) have no `LinkType` and are folders. git is asked for its status without optional locks and
without fsmonitor, so it writes nothing under `.git` that the folder watch would see.

### Requests to open a file

The sidebar (a document its session created), Search everywhere, the Git window and Settings post
`patchbay.files.open` `{ path, line?, sessionId?, at }`, after showing this panel. Every copy polls it every
`OPEN_TICK` ms, hidden ones too; one acts on a request once, marks it `taken`, and never acts on one older than
`OPEN_LATE` (5 s, `lib.js`). It opens the path as a code tab in the active space, with the tree's root as the tab's
root when the file is under it, else the file's own folder. `patchbay.git.request` `{ at, dir, file }` opens the Git
window on `dir`'s repo at its «Local changes» row with that file's working-copy diff, reloading an open window.

### Keyboard and Esc

The mod is `focusable`: `pane.go` gives this copy the keyboard as the `focus` command. Esc while it has the keyboard
closes the panel and gives the keyboard back to the chat's box when the work-view stack shows the chat, else to the
pane on the left (`escRuns`). Esc is not bound in `keys.json`, so the agent's
terminal keeps it everywhere else; the Changes panel does not close on Esc.

### Commands and the debug key

The host's commands are taken one at a time by `pollCommands`, which the chat's and the ports' command loops copy: one
pending `nextCommand` across naps of at most 5 s, so a replaced build's loop ends at its next `cx.sleep`. The only
command is `focus`. The debug key `patchbay.files.debug`
`{ boot, panelHidden, panelActive }` is written only when it changes.

## Code tabs (`mods/patchbay-code`)

### What it is

Reading code as in IDEA, without leaving Patchbay: every open file is its own session tab whose only pane is this
mod (`run("tab.new", { mod: "patchbay-code", props, name, space, focus: true })`). The text is Herdr's built-in
editor, read-only, coloured by Herdr from the terminal's theme. Nothing here is a language server: declarations and
usages are found by text (`rg`).

- `open.js` `openCode({ path, root, on, line, space })`: selects the file's tab if this space already has one (and
  posts `patchbay.code.goto` `{ key, line, at }` for the line), else registers it and opens a new tab.
- `lib/tabs.js`: the registry `patchbay.code.tabs`, pane id (or, until the tab's first render, its props token) →
  `{ path, root, on, space, tab, name, icon, tone, at }`. `findTab` matches by space and path, whatever the key.
  `openCode` drops entries of panes that are gone and tokens older than 30 s, but only when `panes()` lists
  something: during a mod's `init` it is empty, and pruning there would drop every other tab.
- `session.js`: `props()` has no pane id, so a tab registers under its props token in `init` (or takes back the one
  bound entry of its path after a reload) and, every 150 ms until bound, looks for its pane: the focused
  `patchbay-code` pane no entry holds, else the only free one whose tab carries its name in its space. Two free tabs
  of one name wait for focus. Then the entry is re-keyed to the pane id with `tab` filled.
- `load.js`: reads the file into the editor (at most 400000 characters), centres the asked line (selects a line half a
  screen below, then the line), rereads on a folder-watch change and on focus coming back (an unchanged text keeps
  its editor, so the reader's scroll stays), shows `gone`, `binary` and `unreadable`; markdown opens in preview, and so
  does an HTML page, as its picture (`page.js`); a page on another machine stays code.
- `search.js` and `lib/search.js`: `findDeclarations` (one regex for class/interface/enum/record, method, function,
  variable and field declarations) and `findUsages` (`rg -w`, declaration lines dropped), both with a 3 s timeout and
  at most 200 hits, ranked as IDEA lists them: the from-file, its folder, main before tests, then path and line.
- `jump.js` and `lib/places.js`: ⌘‑click (`on_mouse_up` with `modifiers.platform`; the caret is already on the
  clicked character) and ⌥⌘B on a call go to its declaration, or list them when there are several; on a declaration,
  and ⌥⌘U anywhere, list its usages. The list stands under the line (`placeLookup`); ↑↓, Enter, Esc. Every jump
  pushes the place it left and the place it reached onto `patchbay.code.places` (per space, at most 50); ⌃- and ⌃⇧-
  walk it. F‑keys are not used: on a Mac they need fn. Click positions and measured sizes are window px and are
  divided by `settings().zoom`.
- `link.js`: Herdr's ⌘‑click on a `file:line` in a terminal (`link_handlers`) opens a code tab in the terminal's space,
  with the terminal's git top as the root; folders, URLs, remote files and pictures/archives/media pass to Herdr.

### Where a code tab shows

A code tab belongs to the worktree it was opened in. The sidebar's live role adds each registered code tab to the
rows `tabPlaces` places (as a shell at its `root`), so `patchbay.tabs.places` gives it that worktree's place, and the
tab bar shows it only in that worktree's strip. A code tab is not a session: Status, Worlds, the Sessions board,
unread marks and visits never list it. The tab bar draws a registered code pane with its kind icon in its tone
instead of a session's signal, and the name without `.java`.

## The tab bar (`mods/patchbay-tabs`)

### What it is

A clone of Herdr's own `tabs` mod, spanning the work column. It shows the tabs of the shown tab's folder (a
project's main folder or one worktree, from every space; `barTabs` in `lib.js`, the look in
`docs/design-system.md`), leaving out settled tabs, with the folder named at the left. A tab is named by its session
and drawn with the sidebar's signal when the sidebar has published `patchbay.tabs` `{ boot, tabs, places }` (see What
the sidebar publishes for the other mods); otherwise Herdr's status and tab name are shown. A bare `tbN` tab is named
by its program, an agent pane's before a shell's. The shown tab is underlined in its world's channel colour; a tab
that is active in another space is not the shown one here. The cross and a middle click settle the tab
(`tab.settle`): it leaves the bar and its agent keeps working; the sidebar and `tab.select` bring it back. A drag
moves a tab after the one it is dropped on only among one space's tabs, since Herdr orders tabs inside a space.

The look and the words come from `patchbay.ui` through `uiOf`; `FALLBACK` is the dark palette and the English words
until the sidebar has published (`lib.test.js` pins it to the tokens). `signal.js` copies the sidebar's status light
and icons (`quality/copies.json`). gpui takes no `transparent`, so an unshown tab's underline is `#00000000`.

### Trusting the sidebar's publication

`staleBoot` (a copy of `lib/jump.js`'s) refuses a publication with no `boot` or one from a sidebar started more than
`STALE_MS` before this copy: a hidden column's sidebar copy starts only once shown, so the value may be kept from an
earlier run. `tabEntries` and `tabPlaces` then give nothing, and the bar falls back to Herdr's own names.

### Measuring the window

Because the bar spans the work column, it also measures the window for the keys copy's narrow rail (see A narrow
window): `windowDesign` adds to the bar's measured width (logical px, divided by the zoom) the tabs row's other shown
blocks, and a shown sidebar with the root's divider. Resizing the sidebar does not change the sum, since the tabs
block takes up the difference. Each measure notes the sidebar it was taken with (`sidebarKey`); the sum is made later
from the current `layout()` and only while it still shows that sidebar. `widthToPublish` posts
`patchbay.window.width` `{ width, at }` once the measure has held still for `SETTLE` ms and only when the rounded
width changed. A size callback that reports the same width every frame keeps the first stamp, or the settle would
never pass. On macOS with Herdr's titlebar hidden (not full screen) the bar keeps room for the traffic lights past a
sidebar narrower than them (an old saved rail, a dragged-narrow sidebar).

### The side panel per space

The Files / Changes panel is remembered per space (localStorage `panels`): arriving in a space shows that space's
choice (hidden when it never had one, a choice no longer enabled hides it), and opening or closing the panel records
it. A restore may take up to a second to land, and until then the shown state is not taken for a choice. The side
chat is never a choice: the keys copy shows it for a tab with a side branch (`patchbay.side`), so arriving on such a
tab waits for it instead of restoring. `panel.test.js` pins these.

## The pane header (`mods/patchbay-pane`)

A clone of Herdr's `pane` mod (`mod.json` `cloned_from`) for the patchbay layout
(`{ "tab": "active", "pane": { "header": { "content": { "mod": "patchbay-pane" } } } }`), with props `{ pane, terminal }`
from the app. It shows the program's icon (an agent's glyph as its status light instead, so no second light at the
right), the agent's name or the terminal's title, the folder and the status; on hover, buttons split, zoom and close
the pane, placed before the switch so it never moves. A click focuses the pane.

Claude Code and Codex panes (`chatty`, the agents whose own logs the chat reads) get a Terminal | Chat switch. The
header shows only while the work-view stack shows the terminals, so Terminal is the one on. Chat focuses this pane
first, since the chat follows the focused agent, and posts `patchbay.view.act` `{ id, addr, view: "chat", at }`
(see Values the copies hand each other): the keys copy switches the stack and the sidebar keeps the view for the
session. A Codex pane takes the sidebar's session state for its status (`paneStatus`), because Codex's TUI stays
working while background terminals run after its answer; a live approval still wins. The look and the words come
from `patchbay.ui` (`uiOf`, the words are `text.view`), and `FALLBACK` until the sidebar has published.

## The model menu (`mods/patchbay-models`)

A popup above the chat composer's model button (it began as a clone of Shepherdr's `chat-models` and has been
rewritten since; `mod.json` `cloned_from` keeps where it came from): Model (the running agent's models only, as a restart never switches agent) and Reasoning (that
model's levels; none for a model without levels). There is no Fast, no Permissions, no pick or settings mode.

It reads nothing but its props, plain data from the chat (`openModels`): `addr`, `current` (the menu row of the model
that runs and its effort), `menu` (`menuFor`: `{ agent, name, models: [{ id, name, efforts, defaultEffort, restarts? }] }`),
`live` (the agent takes a model while it runs), `text` (`head`, `reasoning`, `restart`, `switch`, `levels`), the chat's `color` and `size` (its `uiOf`), `height` and `overlay`;
`menu.test.js` builds them. Opened without them, as `herdr-app check` does, it draws an empty area.

Only when a choice differs from what runs is there one button: "Switch to …", or "Restart with …" where the change needs
a restart (`live` false, or the model's own `restarts`). It posts
`patchbay.chat.restartreq` `{ addr, pick: { model, effort }, at }` and closes the popup. The chat that shows that
agent takes the request (`restart.js` `takeRestart`) and switches the model in place or restarts the agent. The overlay is frameless
and as tall as the menu at its tallest, which the chat counts with the same sizes (`models-menu.js` `MENU`, pinned
equal by `menu.test.js`); the menu sits at the overlay's bottom, just above the button.

## The chat (`mods/patchbay-chat`)

### What the chat is (`main.js`)

The focused agent's conversation, read from the agent's own session log, and a box to write to it: the same session
the agent's terminal runs, shown another way. It finds the log and reads only its end (the newest page, then what it
gains, earlier pages as the person scrolls up), and shows it as rows: markdown, code blocks with Copy, tools rows that
open to their output, long replies that fold, a Copy under every message, a day's line, all in a virtual list whose
rows are measured out of sight. It began as a trimmed clone of Shepherdr's `chat` mod (`mod.json` `cloned_from`) and
has been rewritten since: `mods/patchbay-chat/NOTICE`.

- Where it shows: the work-view stack's `chat` child (the other is the terminals), switched by ⌘J or the Terminal |
  Chat switch; with props `{ pane: true }` a pane of a tab, shown with that tab; with `{ side: true }` the side
  branch's copy. It shows the focused terminal when that is an agent, else the tab's first agent, never a side
  branch; with none, a quiet empty place for `AGENT_WAIT_MS`, as an agent may be starting, then "No agent in this tab". A session
  changed under it is taken in the same frame (`retarget`), so the last one's messages are never drawn over the new
  tab. Shown or given another session, it puts the keyboard in its box; a copy that starts shown tries
  twice, as its box may not have drawn by the first.
- Keys reach the agent's terminal only to answer its question and to stop it, each only after a fresh screen read
  proves what the key means; any doubt presses nothing and offers the terminal.
- `main.js` holds only the class's start (`init`, `initState`), its end (`close`), its render and `draw` and `mixIn`,
  which puts each concern's methods (`chat/`, `ui/`) on the class as non-enumerable methods, a name twice throwing. A
  render runs inside `live.js` `inRender`, so it reads Herdr's live lists once.
- The look and the words come from `patchbay.ui` through `lib.js` `uiOf` (`text.chat` is every `chat.*` locale key
  without its prefix, `text.view` the switch's words). `FALLBACK` is a copy of the dark palette and of the English
  words (`en-words.js`, a copy of `lib/locales/en.js`), used until Patchbay has published; `lib.test.js` pins it to
  both. A day's line (`days.js`) says Today, Yesterday, a weekday this week, else the date.

### Agents: one adapter per agent (`agents/`)

Everything the chat knows about one agent sits in `agents/<kind>/`, assembled into one frozen object in
`agents/<kind>/index.js` (one file per concern: config, flags, screen, slash, conversations, log, questions, and for
Claude the task tracker). `adapterFor(kind)` gives it, or null for any other name; `kindOf(app, name)` takes Herdr's
app name first, then the foreground process's name. The chat never names an agent: it asks the adapter for a
capability or calls a method, and the strict `agent-kind-branch` check holds it to that.

Every adapter has the same members (`agents-shared.test.js` lists them). A capability an agent lacks is a null member
(`box`, `steer`, `stopKeys`, `unwrap`, `startScreen`, `daemon`, `questions`, `choices`); only an agent's own extras are
absent from the other (Claude's task tracker `tasks`, `taskLog`, `taskTail`, `activityOf` and `sidePrompt`; Codex's
`continues` and `forkOf`). `logOf`, null where there is none, is the script that prints a log's path by its
conversation's id (`chat/first-page.js`). By area:
- what it is: `kind`, `name` (the menu's title), `program` (the executable's base name);
- what it runs on: `defaultsScript` and `parseDefaults` (its own settings on its machine), `current` (what runs now),
  `menu` and `row` (the model menu and the row that runs); `window(meta)`, the context window in tokens or null;
- the restart: `keptFlags` (the flags a restart keeps) and `argv` (the restart's command line);
- the screen, as `hc read` shows it: `quit` (typed into its box), `quiet`, `box` (the input box's words: `""` empty,
  null when it cannot be seen), `startScreen` (a screen to answer before it starts: Codex's "trust" and "update",
  or null), `steer` (Send now's offer and its keys), `stopKeys` (after `hc interrupt`, `{ clear }` empties the box
  of the words that came back; pressed at most once by `stop-run.js`), `unwrap` (the box's words without the tag
  `hc send` wraps a message in);
- `slash`: the built-in commands, the ones that open a menu with no arguments, and the scan for the person's own;
- `side`: whether the agent can have a side branch (`chat/side-list.js` `branchable` asks it);
- the conversation: `find` (the script that finds its log), `resolve`, `bindsConversations` (whether a terminal is
  bound by hand), `choices` (the conversations to pick from);
- the log reader: `read(conv, record, off)` (one record into the chat's Conversation), `bigCall` (the row for a call
  too big to send whole), `isPrompt` (a record the person typed);
- `questions`: the agent's question dialog read from its screen (`read`, `keys`, `flow`); the chat goes through
  `questions.js` and `answer-run.js`;
- `daemon`: the agent's own server (Codex's app-server) or null; the chat goes through `chat/daemon.js`. Its shape
  is `{ file, threadOf, args, parse, ask, turns, approvals }`: `file` the helper's path in the mod, run on the agent's
  machine as `python3 -I -c <file's text> <args(action, params)>`; `threadOf(path)` the thread id from the log's name;
  `args(action, params)` the helper's arguments, null when a parameter is off; `parse(stdout, code)` the helper's
  result; `ask` a pending request as the chat's question form; `turns` and `approvals` the two switches (see
  "Codex's app-server" below).

`kinds.test.js` pins every place the chat's behaviour differs by agent (Claude Code, Codex, and an agent it does not
know) at the public function: it asserts results, never a script's text, so the code behind may move between files.
`sites.test.js` does the same for the chat's own sites, driven through the real `main.js` over the stubs: which file
the tail opens, which phase the chat is in, which calls were made.

The task tracker: `tasks()` returns a new tracker `{ feed(record), state(now) }` on every call, so each rebuilt
conversation starts clean. `feed` takes the log's records in file order, as the chat's reader yields them: a parsed
JSON line or a raw `{ kind: "R", data }` results record. Replaying records it has seen must not change its state: it
converges. `state` is `{ turn: "running" | "ended" | "unknown", tasks }`, tasks in launch order, each `{ id, title,
type, model, background, agentId, status: "running" | "done" | "failed", startedAt, endedAt, activity }`; `activity`
stays null there and is filled by `busy.js` `withActivity` from `activityOf`. A finished task leaves the list once the
person writes their next message, and a task that is over stays over.

`busy.js` `busyOf` is the agent's state for sending, from Herdr's one word and the tracker's state: `blocked` (it needs
the person in its terminal; nothing is sent), `working` (a message waits in the queue), `background` (Herdr says
working, but the agent's own turn is over and only background tasks run: it takes input, so a message goes at once)
and `free`. With no state, or an unknown turn, it is exactly Herdr's word.

### Agents: Antigravity (`agents/antigravity/`)

The program is `agy`, Herdr's app name `antigravity`. Checked live against `agy` 1.6.1.
- Conversation: the process holds `~/.gemini/antigravity-cli/presence/<id>.lock` while the conversation is open (one
  lock, also with a subagent running; `/clear` moves it to the new id), so `find` never guesses by folder or time.
  The log is `brain/<id>/.system_generated/logs/transcript_full.jsonl`; `transcript.jsonl` beside it cuts long
  answers, so it is not read. Every log has the same file name, so `sessionOfPath` takes the id from the folder.
  `agy --conversation <id>` resumes it.
- Log: one line per finished step, only added to. The results of a reply's tool calls are the steps right after it, in
  the calls' order, so the reader's call id is `s<step_index>` and `LOG` sends a result as that id alone. A reply
  appears once it is finished, not as it is written.
- Model: the id carries the level (`gemini-4-neon-high`); the menu shows one row per model. `/model <id>` switches the
  running session, and Antigravity itself saves that choice as the default for new sessions. The chat shows the new
  model from the next reply. The list comes from `agy models`, a network call, so it is kept for 12 hours in
  `~/.local/share/patchbay/antigravity-models.tsv`, and a failed ask is not repeated for 10 minutes.
- Not there: permission requests and questions are answered in the terminal; no context percentage (the log has no
  window size), no thinking time, no side branches.
- History (`io/history-antigravity.js`, `lib/history-antigravity.js`): `conversation_summaries.db` lists the
  conversations (title, folder, parent), the logs give the text, the count and the time. One constant query without the
  person's words leaves out subagents (`parent_conversation_id`); the titles are matched in JS, the words go to `rg` as
  arguments with the logs' full paths, because `rg` skips the hidden `.system_generated` when it walks a folder.
  The base is in WAL mode and `agy` removes `-wal` and `-shm` when it closes. Then the system's `sqlite3 -readonly`
  cannot open it ("unable to open database file (14)"), and Homebrew's Python with `mode=ro` opens it by creating the two
  files. So with both files there the base is read as usual (an open `agy` is seen at once, its writes do not block a
  reader), otherwise with `immutable=1`, which creates nothing. A base that is locked, missing or of another schema gives
  no Antigravity rows and holds the window for 3 seconds at most. The chat's picker (`LIST` in
  `agents/antigravity/sessions.js`) opens the base by the same rule.
- In the sidebar: `io/antigravity-id.js` asks the same lock for the id, once for each turn and status of the session,
  so a quiet session costs no process (Herdr gives mods a `status_ms` that stands still or is null; `turn` and
  `status` are live). After `/clear` the row keeps the old id until the new conversation has a log. The log is read by
  `lib/antigravity-log.js`; it has no title and no folder, so both come from the terminal. Its folder is not watched:
  a turn's lines follow the status, so a finished session's log is looked at every 5 minutes only. `lsof` runs with
  `-nP`: without it, it asks DNS for the hosts `agy` is connected to and on a bad network never answers in time.
- Sleep: right before closing, the lock is asked again and must name the same conversation. A command runs straight
  under `agy` (`sleep 600`, no shell around it), so any child process counts as a running command; an MCP server
  would too. An unreadable box refuses by hand as well. The sleeping record keeps the launch flags with the last rights
  (below; a conversation resumed without `--model` runs on the saved default) and the tab's own name; waking runs
  `agy <flags> --conversation <id>`.

### Words in the box: a draft or Claude's suggestion

After a turn Claude's box nearly always shows its own suggestion, which the screen's text does not tell from a draft.
Its colours do (`lib/box-style.js`; the same file in `patchbay-chat`): a suggestion is dim (`2`) in the dark themes and grey
(`38;2;95;95;95`, `38;5;8`) in the light ones, a draft has the plain colour. Checked on Claude Code 2.1.358 in six themes. The
letter under the cursor is inverse in both and tells nothing, so one letter alone counts as a draft, as does any colour
not known here. `hc read` gives no colours, so `io/styled-screen.js` attaches to the terminal as an observer through
`hc connect --json` (Python, run by `hc exec`) and takes the first frame, about 0.07 s: no key, no resize. It runs only when the
box holds words. `lookInBox` (`roles/box-look.js`) gives `free`, `draft`, `unseen` (no box) or `unsure` (no colours: no
`python3`, another machine). A core that answers with an error is left at once. A parameter with colons (`4:2`, a double
underline; `38:2::r:g:b`) is one code, not several.

Without colours:
- On another machine they can never be read, so a report goes as soon as the box is seen, whatever stands in it.
- The chat sends its message as it always did. Waiting there would stop the whole chat of a person without `python3`.
- Here, a report to Claude asks with a key (below) and waits while its tab is on the screen; to another agent it waits
  while words stand that are not its known hint, and the owner is told after ten minutes.

Only when it is `unsure`, `boxWithoutSuggestion` (`roles/box-probe.js`, pure part `lib/box-probe.js`) asks with a key, for the
sleep, the move to a new version, the coordinator's clean slate and the reports: a space makes a suggestion go and a draft stay, and a backspace takes the space
back, wherever the cursor stands (checked live, also with several lines and the cursor inside).
- Asked last, once nothing but the box refuses (`onlyBoxRefuses` for the sleep), and only for Claude: no other agent
  is known to suggest.
- No key goes to a session that works, waits or is on the screen, to a screen without the box (every recorded dialog
  and menu), nor to words that open a list or look like a menu row (`/`, `!`, `@`, `#`, `1. `).
- One press for the same words in a session untouched since (`boxProbes`, in memory): then they count as a draft.
- Anything unexpected keeps the session as it is. The space is taken back unless the owner has opened the session, it
  began to work or ask, or other words appeared: then a backspace could take a letter of theirs, so the space stays.

### Sleep: the flags a session wakes with

`lib/launch-flags.js` reads them from the program's own command line right before the session is closed; the record keeps
them as `flags`, and `resumePlan` puts them after the program's configured command. Only flags it knows are kept.
- Codex restores the rights (sandbox, approvals) and the model with its effort by itself, from the last turn of its log
  (checked live on 0.179.0, also after `/permissions`). They are left out on purpose: the launch flag would win over a
  narrower choice made later. Kept: `--search`, `--add-dir`, `--profile`, `--enable`, `--no-daemon`, other `-c` overrides.
- OpenCode does not restore `--auto`. It is kept only when the session was started with it and the line under the box
  still says `auto`; an unreadable screen means without it.
- Claude (`lib/claude-wake.js`; all checked live on 2.1.358). By itself `--resume` restores only the model of the last
  reply. The mode it forgets and takes the one of the owner's settings, which may be wider than the one the session was
  in; the effort falls back to the default. So the mode is always named, and it is the one on the screen under the box
  (`modeOnScreen`): the log learns of shift+tab only with the next message, the launch flags never. A mode that cannot
  be read is `manual`. `--dangerously-skip-permissions` outvotes `--permission-mode` wherever it stands, so it comes
  back only while the screen says «bypass permissions on» and the launch allowed it, and it is taken out of the
  configured command too when the session was in a narrower mode (`narrowedRun`). Full access that came from the
  settings gets no flag. A session launched with full access and asleep in another mode cannot go back to full access
  by shift+tab: the flag that would allow it is not added.
  The model and the effort come from the log (`running` in the facts, `lib/claude-running.js`): the effort of the last
  reply or chosen since, the model only when it was chosen after the last reply, which Claude would forget. The launch
  `--model` stays while it means the same model (it carries `[1m]`). Limits (`--tools`, `--disallowedTools`,
  `--restricted`, `--settings`) come back with all their values.
  Records from before (no `flags`) wake as they did.
- Claude that stopped by itself (`flagsAfterStop`, the same rules but for where the mode is read): the screen is gone, so
  the mode is the last `permission-mode` of the log, and only of a log that was closed at the stop. Claude does not
  write a change made with shift+tab at once: it is there with the next message, or when Claude leaves (`/exit`, TERM or
  HUP while it rests, its terminal closed), followed by a `cost-state` record as the last line. Killed with KILL, or by
  TERM in the middle of a turn, it leaves no such line and the log still says the older, maybe wider mode. A last
  `cost-state` alone proves nothing either: a living session can have one that is days old. So the log must also have
  been written within 15 seconds of the stop (`fileWrittenAt`). Otherwise the mode is `manual`, or `plan` when that was
  the last one known. A record of a stop without `lastRights` (from before this rule) wakes in `manual`.
  For the sleep the log is not better: until the session is closed it lags behind the screen.
- Antigravity (`lib/antigravity-wake.js`, `io/antigravity-rights.js`; all checked live on 1.6.4), the same for the sleep
  and for a stop. A resumed conversation starts in the default mode, `auto`, so the mode is always named.
  - Where the mode is: `agy` writes each change (`SetCycleMode called: plan`) to its own `log/cli-<start>.log` at once.
    Killed with KILL 0.3 s after shift+tab, the log had the change, so unlike Claude's it can be trusted after a crash.
    The log is found by the process id it names and must name the conversation too: a number comes round again. Two processes started in the same second write over one file: then a line
    stands inside another line, and the log counts as unknown. So it does for a launch with `--log-file`, whose log lies elsewhere. The sleep then reads the
    line under the box; a stop has no screen. The conversation's log knows only that the last request was made in the plan
    mode (`/plan …`). Mode unknown: the mode that asks, or `plan` when the last request or the launch named it.
  - The mode that asks has no `--mode` value (`agy` warns and starts in `auto`): it is `--settings '{"agentMode":""}'`,
    joined with the settings of the launch, since only the last `--settings` counts. A settings file cannot be joined, so
    there the mode is `plan`.
  - `--dangerously-skip-permissions` acts in every mode, and neither the screen nor the log shows it. It comes back only
    when the last mode is `auto` or the one the launch named. `/config` → Tool Permission takes it away for real, with no
    trace but the command itself in `history.jsonl`: so once `/config` or `/settings` was opened in the run, it does not
    come back, whatever was done there.
  - A record that names no mode is from before this rule and wakes in the mode that asks.
- A flag is given once: what the configured command already has is left out and repeats are dropped. Codex refuses to
  start with a repeated flag, which showed only on the second waking.

### A session whose agent ended outside Patchbay

The list is built from terminals that run an agent, so an agent that was killed, crashed or was left with `/exit` used to
take its session out of it: the shell that started it stays (`"$@"; exec "$0" -li`) and shows as a plain terminal.
`watchStopped` (`roles/stopped.js`, pure part `lib/stopped.js`) turns such a session into a sleeping one (`asleepSnap.stopped`,
`{ cut }`; `asleepAt` is when it stopped). It runs in the sidebar's tick, with no timer of its own.
- The place: while a session lives, its record keeps `seat` (terminal address and the terminal's creation time) and
  `seatFlags`. A seat belongs to one session. Revive's label `revive.session` serves records from before that; it alone is
  not enough, since Revive removes it when the person leaves the agent, and does not know OpenCode and Antigravity.
- An empty seat (the terminal lives, no agent in its foreground, the conversation is live nowhere) is only a suspicion. After
  10 seconds one `ps` for all suspects must show the terminal's own shell and neither the agent's process nor another agent
  under it. A failed `ps` proves nothing. An agent suspended with ctrl+z looks the same on the screen and is told apart only
  here; it is looked at again after 10 minutes. A shell that is not the one Revive recorded, or a resume by Revive
  under 3 minutes old, means a reboot: then the wait is 3 minutes. The chat's restart for another model is waited out
  (`patchbay.chat.restarting`), and what Patchbay closes itself is in `closing`.
- Cut short: the log's last turn is `running`, a question is unanswered, or the agent was busy within 5 seconds before it
  went (Claude clears its status before it exits, so the status alone says nothing). `unreadAt` then holds it in `waiting`;
  `finishedAt` is cleared, because the vanished status looks like a finished turn.
- The time is when the seat was seen empty, or, for a death Patchbay did not see, `status_ms` asked from the core.
- A terminal started without a shell and without `keep` ends with its agent. Then the core is asked once how it ended:
  `killed` (a closing) and exit code 0 are no stop. Patchbay and Herdr's menus never start agents this way.
- Opening resumes in a new tab. The old terminal is not touched, but its `revive.session` label is removed once the
  conversation lives elsewhere: otherwise Revive raises a second copy there after a reboot (seen live).
- A coordinator's row keeps its world, and the world's coordinator button opens a stopped one instead of starting another.
- Codex behind a shell changes its process while it starts, before its id is known. `parkedFrom` now moves along
  (`settled` in `roles/live.js`), or the sleeping row would come back beside the open session.

### Agents: the shared code

`words.js` holds what every log reader needs to show words: times, Herdr's tag lines (`<hc …/>` alone on a line:
reactions, reply-to, no-reply), and `cleanWords`, what the person typed without what the CLI or herdr-core wrapped
around it (a message another terminal sent with `hc send` comes as `<hc from="…">…</hc>` and keeps its sender).
`steps.js` says what a tool call is in the chat's words: its kind, the lines of an opened row and what it does while
it runs, all as word keys (`{ key, params }`) read in the published words at render; `waiting` marks a call that only
waits, so the status row stays calm. `claudeStep` covers Claude Code's tools, `toolStep` any agent's. The log readers
build the conversation's steps from them, and the tracker's `activityOf` the subagents' line. `diff.js` is what an
edit changed in lines (without what both sides share at the start and the end), carried by a step as `diff`.
`flags.js` is what both agents' command-line and settings code share.

### The log script (`log-script.js` `LOG`)

The chat never copies a log off the agent's machine: `LOG`, a shell and awk script run there, sends back only what the
chat shows. What to do with a line is each agent's own awk, `agents/<kind>/lines.js` (`agents/message-lines.js` for Pi and
OpenCode), put together in `agents/log-lines.js`: leave the line, send it (with its images, a thought's signature and
Codex's `encrypted_content` cut out first, as they alone may be longer than a line is allowed), or send a result as a
few words about it. The asks:
- `newest <file> <messages> <bytes>`: the end of the log, about that many messages;
- `before <file> <end> <messages> <bytes>`: the same, ending at byte `end`;
- `since <file> <from> <bytes>`: what was added since byte `from`; more than `bytes` is not sent;
- `through <file> <from> <end>`: from one place up to the end of the line `end` is in;
- `words <file>`: only what was said, of the whole log (`whole-log.js`, for search and the dots);
- `lines <file> <offset>…`: the first 64 KB of the lines at those offsets (a step's output, read when it is opened).

The answer begins with `log <size>`, or is `gone` (no file) or `again` (the file is shorter than asked, or gained too
much: read it anew). Records follow, newest first in blocks of a few megabytes, so one pass is enough and nothing is
read twice; a block ends with `@<from> <to>`, what it covers. A record is one line:
- `=<offset> <json>`: a line of the log;
- `<<offset> {"calls": […], "failed", "pictures", "launched"}`: a tool's result as the ids of its calls only. The output
  stays in the file; `launched` (`model`, `agent`) is a helper or job started to run on its own, whose result came at
  once and is no end; an answer to a question or words that declined a request come as the whole line instead (up to
  256 KB), so the reader can tell what the person wrote;
- `~<offset> <tool name and its small fields>`: a line too big to send (a call over 32 KB, any other line over 256 KB),
  enough to say what the tool did.
A last line still being written is left for the next read: the answer ends where it begins, however long it already is, and
`since` does not count it as growth. `log-reply.js` `readReply` turns the answer into
`{ state, from, to, records }`, the records in the file's order.

### Reading Claude Code's log (`agents/claude/`)

`log.js` `read` says what one line of the log means, as events for the Conversation (see «The conversation»): what the person typed (also mid-turn, from a queued
command), what they wrote to answer its questions rather than picked, its replies (one reply may be written over
several records with the same message id), tool calls, thinking (see «Thoughts in words» below; a hidden
one with `thinkingDurationMs` becomes a "Thought for N s" step), what it runs on and how far its turn got. Claude Code writes
one record per content block, all with the same message id and usage, so a message's output tokens count once; the
context used is the newest request's, since each request carries the whole context again. A picture the chat sent is
named in a meta record right after the message (`[Image: source: <path>]`, its parent being the message's record);
only the newest message takes it. Claude's log names no context window: 200k is assumed, 1M once more is used.

`conversations.js` `find` (run as `sh -c S chat <pid>`): `~/.claude/sessions/<pid>.json` names the session the process
or one of its children writes, so the log is `~/.claude/projects/*/<sessionId>.jsonl`, exact, never guessed by folder
or time. It prints the path, `pending` while the session has no file yet, or nothing.

`config.js`: the models as Claude Code's `/model` menu offers them (`id` is what `--model` gets). Their versions are not
written by hand: the newest of each family is taken from the ids in `~/.claude.json` (`additionalModelCostsCache`, an
internal file of Claude Code that it refreshes itself), and the built-in ones stand in when it says nothing. The
sidebar's `lib/models.js` holds the original (`claude-models` in `quality/copies.json`). A session still running an
older version gets its own row under the menu. Haiku offers no effort levels: `claude --help` lists the levels but not which models take
them. What runs comes from the log first (a `/model` in the terminal changes it), then the arguments, then the
agent's own settings, which keep an effort per model. The log names Opus and Opus 1M alike, so the alias it started
with tells the menu row. `flags.js`: a restart keeps only flags `claude --help` knows; it sets the model, the effort
and what to resume itself, and a known flag's value is never taken for a first message.

`screen.js`: the input box is the line between the last two rules near the bottom. Its words may be the person's
draft or Claude's own suggestion for the next message, and the screen's text does not tell them apart (a suggestion
goes at the first key typed, a draft stays). A message typed mid-turn is held until the turn ends; the screen then
offers "ctrl+enter to send now". After `hc interrupt`, a message interrupted before Claude printed anything comes back
into the box; one ctrl+c empties it, and a second one on an empty box would arm Claude's exit.

### Claude Code's question dialog (`agents/claude/questions.js`)

`read(screenText)` gives a Dialog or null; anything it does not expect gives null, so no key goes to a screen that is
not exactly this dialog. The shapes and keys were recorded from the real dialog; the approach (anchor on the frame, read
the tabs into steps, numbered rows, a review page) is adapted from harns (`NOTICE`). The dialog with an option preview
(a box beside the options, "· n to add notes ·" in the footer) was never recorded and is not read.

A Dialog is `{ question, options, cursor, step, steps, multi, ticked, review, submits, typed, ownTicked, asked,
answers }` (`questions.test.js` reads the recorded ones). `cursor` is the row under `❯`: an option, the text row
(`options.length`), multi's Submit row (one more), or -1 on the "Chat about this" row. `step` is the first unanswered
tab (plain text does not mark the open one), -1 when all are answered, `steps` on the review. On the review, each
question's answer is its one `→` line, null when it wraps.

The keys, as `hc keys` takes them, are null where no key is known to be safe and `[]` when nothing needs pressing. A
digit picks (single) or ticks (multi) its option from an option or the Submit row; not from the text row, where it
would be typed in, nor from "Chat about this" (never tried). `other` moves to the text row with arrows, then ctrl+u
when it holds words, so the words sent next replace them. Enter submits only on the review, with the cursor on
"Submit answers"; elsewhere it would pick an option. How it moves (`flow`, read by `answer-run.js`): a digit on a
single-select step picks and moves on by itself, and an own answer's words go with Enter (`hc send --force`), which
picks the text row and moves on alike; a multi-select step's ticks stay until Tab, which on the last step goes to the
review. One single-select question has no review; past one question, or after a multi-select, "Review your answers"
follows and shows a multi-select's labels in the options' order joined by ", ".

Claude Code 2.1.356 and later draw another dialog, the same in both renderings (`question-panel.js`, tried when the
older frame is not found): a rule, "Ask · <header>" or a tab bar "Ask  <header> ✔  <header>  Submit" (broken over two
lines in a narrow window), the question, the rows, and a footer ending in "esc to cancel". There is no "Chat about
this". What differs for the reader:
- no tab is marked as the open one, so `step` is null and the question's text alone says which step it is; `untouched`
  (no tab ticked) is what lets the form open;
- in a low window the rows are cut ("↓ 3.", "+2 more options"): a hidden option is null in `options`. The row numbers
  and the count of the hidden ones give each shown row its place; a digit picks a hidden option of a single-select.
  A multi-select with hidden options is left to the terminal, as its ticks cannot be seen;
- one multi-select question has a "Submit" row and no review (`direct`): the cursor goes there with arrows, the screen
  is read again, and Enter is pressed only with the cursor on that row;
- the review lists "<header>:  <answer>", a long answer over several lines: it is matched by headers (`byHeader`), and
  answers are compared without their spaces, as a wrapped line loses them.

Claude may write the question into its log only after the answer (seen with `--setting-sources project`, never with
the usual settings): the chat then has no question to show and offers the terminal.

### Claude Code's task tracker (`agents/claude/tasks.js`)

The same record facts as the sidebar's tracker (see "Background subagents (Claude Code)" above), read from the chat's
records:
- a launch is an assistant `tool_use` named `Agent` (older: `Task`). It may run in the background without
  `run_in_background` in its input: what counts is the result, which for a background launch comes at once as
  "Async agent launched…" and reaches the tracker as a result with `launched`;
- a background task ends with a task-notification (`<tool-use-id>`, `<status>`; "completed" is done, any other word
  failed), as a queued command, a user record of origin `task-notification`, or a queue-operation line. Shell jobs send
  the same notifications; only launches seen here count;
- a foreground subagent stays open until its result closes it (`ERR`: failed). No foreground launch was in the logs
  this was written from, so that path follows the plain tool-use rule and is unchecked against a real one;
- the main agent's turn is its newest assistant record's: `end_turn` or `stop_sequence` ended it, anything else goes
  on; the person's message or a notification handed to the agent starts one, and "[Request interrupted…" ends it.

What a subagent does now comes from the end of its own log (`taskLog`: `<session>/subagents/agent-<id>.jsonl`), read on
the agent's machine by `taskTail`. A record there can be tens of KB and the log holds request dumps too, so a plain tail
often has no whole line: the script looks at the last 512 KB of the subagent's own chain and prints its newest tool call
(one over 64 KB is passed by), which stays the answer while it thinks about the result, or a bare marker that reads as
thinking. A tool's result never leaves the machine. `activityOf` turns that into the main agent's words for the call,
thinking (never its words), or nothing for a reply.

### Codex (`agents/codex/`)

Codex has no task news (no tracker members). Its own extras are `continues` (a process started with `resume` or
`fork` goes on with an old conversation, so with no log found the picker shows rather than an empty chat) and
`forkOf` (a side branch's fork). A call too big to send whole (a large `apply_patch`) is a plain "Used <name>" row.

Finding its log (`sessions.js` `find`, run as `sh -c S chat <pid>`): Codex keeps its rollout file open, so the log is
the `rollout-*.jsonl` its process holds, else one a descendant holds (`ps` once for the descendants). The files are
read through `/proc/<pid>/fd` where there is one, else `lsof`, one `lsof` for all the processes at once: a Codex runs
dozens of helpers, and one `lsof` each took half a minute before a new conversation's first message, when there is
nothing to find. A recent Codex closes its rollout between writes but holds a writer lock named by the session's id
(`thread-writer-locks/<id>.lock`); `find` prints it as `id:<id>`, and `resolve` looks it up in Codex's own index
(`state_<n>.sqlite`, the newest, opened read-only, the id as a parameter, `LOOKUP_CODEX`). When Codex's daemon owns
the rollout, the terminal holds nothing that names it: `choices` offers the folder's conversations from that index
(`LIST_CODEX`: not archived, newest first, at most 12 of the 48 looked at, never a fork), to be picked by hand, never
guessed from a file's time or folder. `forkOf` (`FORK_CODEX`) finds a branch's fork by its creation time.

The log (`log.js`): one line at a time, as for Claude. What the person typed is the parts Codex marks as typed
(`content_item_kinds` `user.text`); without marks, every text part it did not put there itself (`INJECTED_BY_CLI`:
AGENTS.md instructions, environment context and the like). Each tool by its name gives a step; code mode runs
commands from a script (`tools.exec_command({cmd: "…"})`). Its own questions (`request_user_input`, Plan mode) are
answered in its terminal and shown in the chat as asked. A turn's output tokens are each request's
`last_token_usage` (`total_token_usage` is the running sum). The permission mode comes from `approval_policy` and
`sandbox_policy`: only `never` (or a granular policy with every field off) together with `danger-full-access` acts
without asking; the granular object is Codex's neutral default.

`config.js`: its settings are `~/.codex/config.toml` (`model`, `model_reasoning_effort`) and the model list in
`~/.codex/models_cache.json`; what runs comes from the log first, then `-m` and the `-c key=value` overrides, then
the settings. `screen.js` reads its screen as `hc read` shows it; this was never checked against a recorded screen:
quiet is its last `›` line empty or holding its placeholder, and "trust" and "update" are the screens it asks before
it starts.

What a command printed (`agents/codex/output.js`, `outputs`): the log wraps it, and the opened step shows only the
printed words and, for a failure, `Exit code N` first, as Claude Code's log has it.

- Codex runs commands from a script: its output is a list whose first part is `Script completed` (or `failed`,
  `running`) with the time, and each further part is what the script printed, often the terminal's own JSON
  (`chunk_id`, `wall_time_seconds`, `exit_code`, `output`). A direct call has the same facts as a head of lines or as
  JSON with `metadata`.
- A wrapper is taken off only when it is Codex's for certain: the exact head, or an object with `chunk_id` and no key
  beyond the terminal's. An object the script made up itself (`{"id":…,"output":…}`) cannot be told from JSON the
  command printed, so it stays as printed.
- A line cut at 64 KB is read by its finished parts and the last unfinished one. Words after a big picture are past
  the cut and are not shown.

### Codex's app-server (`agents/codex/daemon.js`, `daemon.py`)

The adapter's `daemon`: a turn, and the answer to a command approval, go through Codex's app-server when it has the
conversation open; everything else is typed into the terminal as before. The helper `daemon.py` is read by the chat from
the installed mod (`file`) and run on the agent's machine as `python3 -I -c <its text> <action> <args…>`. Only what was
recorded from a live app-server is handled. Both switches were turned on after a live probe of Codex 0.169.0: a repeated
resume keeps the TUI working, a disconnect leaves an approval pending, Herdr reports blocked, and both accept and cancel
reach the matching request.

The protocol, as recorded: WebSocket over the unix socket `<CODEX_HOME or ~/.codex>/app-server-control/
app-server-control.sock`, masked text frames of JSON-RPC 2.0; `initialize`, `initialized`, `thread/loaded/list`,
`thread/resume` (`excludeTurns`), `thread/turns/list`, `turn/start`, and the answer to
`item/commandExecution/requestApproval`. The helper joins only a thread the daemon already has loaded, never changes
a setting, and prints its go line before it touches the socket, then exactly one JSON line:
- `status <thread>` → `{ ok, open, pending }`; a pending request shows only when there is exactly one (the daemon may
  send it again), several or none show no form;
- `turn <thread> <words, base64>` → `{ ok, sent[, why] }`, only while no turn is in progress. The words go as one
  argument (exec has no stdin), at most 100 KiB of base64, under an argument's 128 KiB limit;
- `answer <thread> <request id, JSON> <item> <choice> <hash>` → `{ ok, sent[, why] }`, only to that same request,
  still unresolved.

Any doubt is `{ ok: false, why }` and nothing is sent; `sent` says whether a turn or an answer reached the socket. The
chat's `parse`: no go line anywhere means the helper never ran (no python3, a stub that only prints a hint, ssh
failing), so nothing went; with a go line (a remote shell may print a banner first) the result is the last JSON
object with a boolean `ok` after it, and when the output proves nothing (no result line, an exit code other than 0)
`sent` is null and the caller must not assume that nothing went.

What the helper accepts fails closed:
- one deadline (5 s) for the whole call, connecting included; a re-sent open request, or its resolution after an answer
  (without it the answer is `unconfirmed`), is waited for 1.5 s;
- framing: a frame is taken only once it is all there; a masked server frame, RSV bits, a fragmented control frame or
  one over 125 bytes, a frame over 1 MiB or more than 8 MiB read in all is refused; pings are answered, binary and
  non-object messages skipped, and only the asked thread's requests and resolutions are kept;
- a request is shown only with exactly the params recorded from the live app-server (anything else, a network or
  permission grant, is the terminal's to answer), the recorded environment `local`, and text the chat can show whole: no
  controls, format characters (bidi, zero-width), separators, private or unassigned code points or combining marks, and
  of the spaces only U+0020. The command and its folder are at most 2000 characters, the reason 300, its line breaks
  read as spaces. Only `accept` and `cancel` are ever offered, never a choice that changes the agent's policy beyond
  this command;
- a request's hash is every param but `startedAtMs`, as canonical JSON: another reason, turn or offer is another
  request. The form's id comes from the item and the hash, never the JSON-RPC id alone, which repeats (0 again for the
  next request);
- the socket and its link must be this user's, in folders that are this user's and writable by no one else, so
  nobody can swap the socket between the check and the connect (the window that remains is the user's own doing).

Its tests never touch a live daemon. `test/daemon-selftest.py` loads the helper and replays the exchange recorded from
a live app-server (`test/fixtures/codex-daemon`) against a fake socket; `daemon.test.js` runs it as
`python3 -I daemon-selftest.py <daemon.py> <fixtures dir>` with a temporary `HOME` and `CODEX_HOME`, and it prints `ok`
or fails on an assertion. The chat's side is tested with an explicitly enabled capability (and one test with both
switches explicitly off); only the capability's own test pins the switches as shipped.

### What the agent runs on, and its restart (`agent.js`)

`agent.js` answers for any agent, through its adapter:
what runs now (`current`, `{ agent, model, alias, effort }`), the menu (`menuFor`), the row that runs (`rowFor`) and
the restart's command line (`argvFor`). It has no Fast, no permissions and no switch to another agent (a restart
never changes agent), and no new terminal (`restart.js` restarts in the same one). It imports nothing from Herdr, so
its tests run it as it is; `defaults` is handed the runner that execs the agent's `defaultsScript`, and a runner that
throws or fails gives no defaults. Every answer comes from the agent's adapter, and an agent the chat does not know
gets the neutral one: no defaults, no current, no menu, no kept flags. `menuFor`'s `currentRow` is there for an
agent with a long model list, whose menu shows its first few and the one running now. What goes on the command line
is only what the menu offers (`pickOk`), each word quoted for a POSIX shell (`shellQuote`: zsh would glob
`opus[1m]` and expand a leading `=` as `=cmd`), and a word that cannot go on one line stops the restart
(`commandLine`). `parseEtime` reads `ps -o etime=` (`[[dd-]hh:]mm:ss`).

### Herdr's live lists, once per render (`live.js`)

Herdr gives a render about 50 ms; past that it stops the render and shows "This view could not be re-rendered" over
the chat. Each `terminals()`, `panes()`, `spaces()` or `agents()` call copies the whole list again
(`terminals()` about 1 ms), and the chat's render asked for them dozens of times, so a busy chat went past the budget
now and then. `live.js` wraps them: inside `inRender(fn)` each list is copied once and the copy is shared by the
whole render (and by a render inside it); anywhere else (clicks, timers, tasks) every call reads the live list. The
copies are shared, so nothing may sort or change them in place. A render Herdr stops never runs its `finally`, so a
copy older than any render can be (250 ms) is never used.

### Reading the log's end (`tail.js`) and what its words become

None of these files imports Herdr: `main.js` hands `LogTail` a runner that execs `LOG` (`sh -c LOG log …`).
- `tool-output.js` `resultText`: a tool's output from the line `LOG`'s `lines` sent back (cut at 64 KB, so a cut line still gives
  its words up to the cut): its first eight lines without terminal colours, as a word key read at render. An agent whose log
  wraps what a command printed gives its own `outputs` (Codex, `agents/codex/output.js`): several outputs come back as
  `parts`, each drawn as its own block, and under its own command when `commands` says they match one to one;
- `work-summary.js` `summary` and `kindOf`: the open row's summary ("Read 3 files, ran 2 commands", from `sum.<kind>.one` / `.many`,
  `#` for the count) and its icon (the most frequent kind, a tie going to the kind seen last). A row of thinking only
  reads "Thought for N s" (`tool.thought`, the seconds summed) and has nothing to open: the log keeps how long it
  thought, not its words (words, when it keeps them, are a note); among other steps thinking is left out;
- `md-parts.js` `mdParts`: an agent message as markdown, fenced code blocks (drawn with a Copy bar) and mermaid blocks as diagrams
  (`diagram.js`). Tables stay in the markdown, since `TextView.markdown` draws GFM tables. Its `fences` is shared with `patchbay-code` (`quality/copies.json`);
- `side-cut.js` `sinceCut`: a side branch's clean slate. A fork's log repeats its parent's records with their own times, so the
  branch's own records start at the first prompt typed after the fork started (`at`), following the last record
  written before it (the cut). What lies between is the parent's: results and big calls (which carry no
  time) and what the parent wrote while the fork was starting (later than `at`, copied in all the same). `known`
  carries `{ cut, first }` across pulls, since the records before them may be dropped by then. `isPrompt` is the
  adapter's test for a record the person typed; without one no record is the branch's.

`LogTail` (`tail.js`) holds the part of the log the chat has: the newest page first (`PAGE`, 200 messages), then what the
log gained since, earlier pages on demand, never more than `CAP` (8 MiB) back per page. `pull()` answers `{ news,
records }`: `page` (the records were replaced: the first page, or the oldest dropped), `more` (these came after what is
held), `again` (the file got shorter or gained too much: read again from its end), `gone` (it is gone; the path is
forgotten) or `none`. At most `KEEP` (2000) records stay in memory; past it the oldest go, down to three quarters, so
the rebuild happens now and then rather than on every message (scrolling up reads them again). A reply that comes
after its side of the held part has moved is thrown away, so two reads at once never add a record twice.
`pageMessages` counts what the last page brought, tool results aside. An earlier page is read without the person
asking (`mayAutoLoad`, the list's top in view) only when something comes before what is held, the last page brought
messages, and the agent's one automatic page is not spent, so a long log with few messages is never chained back to
its first byte by itself; past that, "Load earlier" is the person's click.

### The conversation (`conversation.js`)

`Conversation` is one log's conversation, built from `LOG`'s records in file order. What a line means is each agent's
`read(line, offset)` (behind `adapterFor`): it answers with events (`person`, `pictures`, `typed`, `reply`, `note`, `thinking`,
`thought`, `call`, `question`, `result`, `model`, `spent`, `error`) and never touches the conversation, which applies them the
same way for every agent (`apply`); an agent without an adapter reads nothing. `calls.js` keeps the calls still open. It imports no Herdr, so its
tests run it as it is. It holds the items the rows draw (the person's and other agents' messages, the agent's
replies, tools rows, the agent's own questions, errors), whose ids come from byte offsets, so they stay the same
when earlier pages are added; `meta`, what the agent runs on; `doing` and `waiting`, its newest unanswered call for
the status row (thinking shows only as its word); `turns`, one per message that starts a turn, for `turnEnds`;
and the adapter's task tracker, fed the same records. `feedAsync` gives way every 15 ms, as Herdr stops a mod's JS
after about a second of work without a break.

### Thoughts in words

An agent explains itself between its calls in a thought, not in a reply. `Conversation.note` makes it an item of kind
`agent` with `note: true`, so it is drawn, quoted, copied and found as a reply is, and splits the calls around it into
two rows. What decides is only whether the log holds words, never the model or the signature. A note is never the
turn's answer (`isAnswer` in `turns.js`, `marksOf`), nor the sidebar's last words, which read replies only. Where the words are:

| Agent | Record | Without words |
|---|---|---|
| Claude Code | a `thinking` block's `thinking` | most blocks: empty, or `redacted_thinking` |
| Codex | `response_item` / `reasoning`, `summary[].text` (short headings) | `summary` is `[]`, the rest is encrypted |
| OpenCode | a `reasoning` part of the database, copied by `sync.js` as a `thinking` block once it is finished | some models leave the text empty |
| Pi | a `thinking` block's `thinking` | empty for some calls |
| Antigravity | `PLANNER_RESPONSE`, `thinking` | the field is absent |

Narration is short, while full reasoning is often over 500 characters: past
`NOTE_WHOLE_CHARS` (500) a note is folded (`chat/folds.js`). The limit is in characters, not lines, so a narrow chat
does not fold a few sentences. A tools row of thinking only next to a note is not drawn (`besideNote` in `chat/rows.js`):
Claude writes the hidden thought and its narration as two records.

### The send path: queue, gate and Send now (`chat/send.js`)

A message is the words exactly as typed (only trailing new lines go, `queue.js` `clean`) and its pasted files.
`send` asks `queue.js` `decide`: nothing to send, `now` (the agent is free), `queue` (it works; the message waits) or
`hold` (it is blocked: it needs the person in its terminal). Held from the box, the words stay in the box; held from
outside (a send request), the message waits in the queue like a typed one. Every `SEND_TICK_MS` (300 ms, started in
`composer.js`) `sendTick` drains each agent's queue, its oldest message once the agent is free (`nextToSend`), and
nothing while the agent restarts (the shell is in front a moment), while any copy presses an answer into that
terminal (`shared.js` `answering`) or while a Stop holds (Stop reads and clears the box). An agent missing from
`agents()` keeps its queue for `GONE` (the list can be empty a moment), then the queue is only kept on the disk (below). The
same tick takes a debug send request, ends the note, writes the drafts and, every 5 minutes, removes the old
pasted files, and the drafts and kept messages untouched for a week.

Every typing path goes through `deliver`. The message stays in its queue as a "Sending…" row until hc answers, then
`queue.js` `onResult` decides: sent, held first in line again, or a failed row with Retry and Remove (an hc that
throws is a failure with its message, unless Herdr cut it short, below); nothing is lost. While one message is on its
way no other goes to that agent. The agent's own server goes first (`chat/daemon.js`
`daemonSend`); otherwise the gate (`sendGate`, `queue.js` `gate`): no agent in `agents()` or a shell in front (a
fresh `hc get`; the queue may be another agent's) refuses; a screen that is not quiet (`hc read`: a dialog, words
left after a Stop) holds; anything unreadable counts as no agent in front, or as a screen that is not quiet. The
words go by `hc send <addr> -- <words>` and each file's path after them, never `--force`. A send from a mod carries
no `<hc from>` tag, since no terminal sends it. A command that opens its own menu with no arguments (the adapter's
`slash.menus`, a prefix completing to one) shows the terminal after it goes, with a note. The first message of an
empty chat starts the search for its log (`freshSent`, `chat/locate.js`).

Send now (`sendNow`, ⌘Enter) sends a waiting message at once, never while the agent is blocked or a Stop holds. It
skips the screen read only while the agent works (the agent holds a message typed mid-turn) and no Stop left its
mark. Then `steerNow` presses the adapter's `steer` keys, only once the screen offers them (on an empty prompt they
would do something else): up to four reads, 150 then 300 ms apart, ending when the agent stops working; any failure
leaves the message held, as the agent would. Retry clears a failed message's failure, so it goes at the next
drain once the agent is free, else it waits its turn; one in doubt (it may have gone) goes again only by the person's
own press («Send again»), else back into the box or removed. `sendTo` is the side copy's way to any agent through the same queue and gate; a
side branch forks this conversation, so its message is of this chat's kind.

A call Herdr cut short. Herdr stops an `hc` that has not answered in 30 s and throws «took longer than 30 s and was
stopped» (a busy computer, or a person's unfinished draft that holds the send up to 60 s). It says nothing of the
words: a request the core has read is carried out, Enter included, although its `hc` is dead (killed 20 ms after its
start, it still arrived), while a send the core was holding is dropped with it (both checked live). So such an end
is unknown (`arrival.js` `cutShort`, `unsettled`), never a failure, and never a reason to send again by itself:

- Cut short before the words went (the gate's `hc get` or `hc read`, a file's `hc put`): nothing was typed, tried again.
- Cut short in the send: `chat/late-send.js` `settleLate` looks up to seven times in about a minute (2 to 15 s apart, in the
  same task, no timer of its own). `judge` weighs the end of the agent's log (the same words, not the agent's, with a
  time after the send), its box and screen, and `status_ms` of `hc get`, which changes as soon as the agent takes anything
  up. Found: sent. Alone in the box, twice: Enter. Not arrived: only twice in a row, only of an agent that has not
  stirred, with no trace in its log, box or screen. Anything else is unclear.
- Not arrived is sent again (`chat/type-out.js` `sendOut`, `TRIES` 4 in all, `--if idle` when the agent is idle), the row
  calm meanwhile (`busy`); then a failed row, «the computer is too busy». Unclear is a row in doubt; a command (`/`, `!`)
  leaves no words in the log, so it always ends there. A row in doubt goes by itself once the open conversation
  shows its words (`chat/unsent.js` `unsentTick`).
- Herdr can break a script off after an `await`, and nothing after it runs. A row on its way with no step for
  `STEP_LOST_MS` (4 minutes) becomes one in doubt, so the queue never stands for good.

✕ sets a message aside (`setAside`) for `REMOVED_FOR_MS` (10 s) with Undo; its pasted files go only then.

The chat never presses Esc (Stop is `chat/stop.js`'s), never answers a dialog (`chat/answer.js` does) and never
touches the agent's labels. While the agent is blocked nothing is sent or drained, and a line says "Needs you · Open
terminal": `openTerminal` posts `patchbay.view.act` `{ id, addr, view: "terminal", at }` for the keys copy of
`mods/patchbay` (the sidebar keeps its view; with no agent the keys copy still goes back to the terminal). The side
copy's fork is in no tab, so its terminal is kept as a pane of the tab, on the right. Neither is called from render.

The rules themselves are pure, in `queue.js`, with no Herdr import:

- After a send the next waiting message waits `SETTLE` (4 s) for the agent to start on it, so two never go at once;
  that window, or anything waiting or on its way, counts as working for a restart (`sendBusy`). Failed and stopped
  rows wait for the person and count for neither.
- A held message keeps its first place and the time of its first hold; held `HOLD_MAX` (60 s) it becomes a failed row
  with Retry, so nothing waits forever. A refusal in doubt (the agent's own server may have taken it) is marked and
  never sent by itself.
- The gate (`gate`): the agent's own suggestion in its box does not hold a send, the typed words replace it. The person's
  unfinished text does (`chat/box-draft.js`, told by the colours, above): the message stays in the queue with the
  reason and «Open terminal», never failed by time, Send now too, and goes by itself once the text is gone; the box is looked at every
  `SETTLE`. Where the colours cannot be read, it goes as before. An agent whose box the chat cannot read (the adapter has no `box`;
  one never checked against real screens would hold every message on a misread) skips the screen, and Send now to a working
  agent does not wait for the box to show. After a Stop (`marked`), the box must read empty, Send now too: words there may be the stopped
  message come back, and a send would type the next one after them.
- A send request from outside is taken by the copy showing its agent, once, at most `LATE` (2 s) old, like the
  sidebar's requests (`mods/patchbay/roles/shared.js` `LATE`). The session id for "Open terminal" is the uuid
  before `.jsonl` in the log's file name, else the name without `.jsonl`. hc's refusal is its JSON `error` when it
  has one, else its text.

Debug only (`DEBUG`): `data/patchbay/chat-sendreq.json` `{ addr, text }` and `herdr-app do patchbay-chat.send`
reach only a shown copy, which takes the file by removing it first, so two copies never both send it. The shared
`patchbay.chat.sendreq` `{ addr, text, at }` reaches hidden copies too: a copy showing that agent takes it once it
went or waits there (with no conversation open yet it looks again next tick, until `LATE`), and a request posted
before the copy started is old news. The host command `models` opens the model menu at the pointer, or closes it.

### The composer (`chat/composer.js`)

`footer()` draws the composer: Enter sends, Shift+Enter is a new line, files pasted, dropped or picked go as paths
after the words, and "/" suggests commands (`slash.js`). The textarea is made once in `composerInit`, as Herdr
refuses `TextareaState.new` and `cx.bind_keys` from render; its placeholder is drawn by `composer()` in the published
words. The textarea keeps Up, Down, Tab and Escape before the view sees them, so while the "/" list shows
(`pb_chat_slash`) they are bound once per run, in every textarea key context, to the chat's own actions.

- The textarea's submit and the key both say Enter; the first within `ENTER_GAP` counts (`enterOk`), and an Enter the
  question form takes counts too. With the list showing, Enter takes the chosen command. Nothing typed: the agent's
  own suggestion goes, as Enter would send it in the terminal.
- The textarea may add Enter's new line late, so 30 ms after a send it is taken out again (the box sent, or the words
  held there). The new line may also already be there when the submit comes; the list ignores it.
- A paste that adds more than 8192 characters or 200 lines becomes a text file to send, and the box keeps the rest
  (`bigPaste`, by `edges.js` `changedPart`, which also trims a diff); copied files pasted as `file://` lines become attachments, the other lines stay; a paste with no text
  takes the clipboard's image or files. The system file picker is `pick-files.py`.
- The box is as tall as its words: a hidden copy at the box's width says how many rows they take, and the textarea
  gets one more, tucked under the bar, so the words never overflow while they fit 8 rows; past 8 it shows 8 and
  scrolls. The padding is on the box around the textarea, not on the textarea, so the textarea's own height is
  exactly its rows.
- `takeKeys` gives the box the keyboard and counts the asks in the debug key, beside whether it has it.
- The "/" list (`slash.js`) only suggests: what the person types goes to the agent as typed. While
  the whole message is one `/word`, names that start with it come first, then names that contain it, 8 at most.
  Built-ins carry a word key (`slash.<name>`, through `t()`), the person's own commands the description from their
  own file. The scan for them is the adapter's script, run through the `run` it is handed (`exec` in the chat), once
  per machine and folder; a failed scan gives the built-ins and is tried again next time. A command sent alone that
  opens a menu in the agent's terminal, or a prefix the agent completes to one, is named by `opensMenu`.

### Attachments (`attach.js`)

Files for the box come pasted (a clipboard image, or copied files), dropped or picked (`pick-files.py`). They go to
the agent the way its CLI reads them, as file paths after the words; an agent on another machine gets a copy there
first (`hc put`), and a big picture goes shrunk (`thumbs.js` `pickShrink`). Pasted images, shrunk pictures and big
pasted text are kept in `data/patchbay/chat-attach` as `pasted-*` until sent or removed; `prune` deletes them after
two weeks (the agent may read them later, and a message whose log keeps no picture is drawn from them), the drawn
diagrams after a day. The clipboard (`clipboard.js`) is read with
macOS's pasteboard (a JavaScript for Automation script under `osascript`: its file URLs, else its image as a PNG),
elsewhere with Wayland's `wl-paste`; either answers `files` or `picture` and the addresses, one a line. `fileIo` is the io `thumbs.js` works through: each call an argv with the path
after `--`, cut short after 3 s (`FILE_CALL_TIMEOUT_MS`; the shrink, `run`, after 10 s, `SHRINK_TIMEOUT_MS`) so a
dead mount cannot hang it.

### The queue outlives a restart (`queue-store.js`, `chat/queue-keep.js`)

Each message of a queue is a file, `data/patchbay/chat-queue/<message id>.json`, in a folder only the owner can open
(0700). It is written at the send, again whenever its row changes (looked at each beat, only while a queue has rows),
and removed when the message went or was taken off. `going` is on the disk before the first key is typed. A write names
the text it replaces (`writeTextFile`), so a late one never puts an older state back. Files untouched for 7 days go with
the old drafts. Copies of the chat share what is wanted and what is on the disk, never a promise of a write: Herdr
does not answer a view that was closed, so a write unanswered for `WRITE_HELD_MS` (3 s) is done again by any copy.

The store is one per run of the module, shared by all copies of the chat. What it finds at the start, and what a closed
copy or an agent gone for `GONE` leaves behind, waits in `orphans` until one copy takes it (`whereTo`):
- `going`: it may have arrived, so it becomes a row in doubt («Send again»), and goes away by itself once the log shows it.
- Still waiting, in the same terminal (address and `created_ms`), written less than an hour ago (`STALE_WORDS_MS`), its
  files all there: back in the queue, it goes by itself.
- Anything else that waited: a row «Waiting for you», in the chat that shows its terminal or its conversation. A new
  terminal under an old address with another conversation gets nothing.

### Drafts per session (`chat/draft-swap.js`)

The box's unsent words and files are kept per session (`drafts.js`, `data/patchbay/chat-drafts/<id>.json`; a draft for
`@<addr>` stays in memory while its log has no file yet) and swapped in the same box when the chat follows another
agent, never a new box. The draft shown is `draftKey`'s; while it is not known (another agent just followed) nothing is
kept. Leaving an agent writes what the box holds at once and empties it. A session read in fills only an empty box:
words typed meanwhile stay. The same terminal with a new session (`/clear`, a resume) keeps the box's words and moves
them to the new session; while a session's draft is still being read in, nothing of it is in the box, so nothing is kept
for it and its stored draft stays. `setBox` puts words in without the change handler taking them for a paste; a send
clears the draft from memory and file. A draft is written `WRITE_AFTER_MS` (800 ms) after its last change, and an empty
one removes its file; past `MAX_IN_MEMORY` drafts in memory the oldest written ones leave (their files stay); drafts not
written yet, and keys kept only in memory, never leave.

### Answering the agent's question (`chat/answer.js`, `answer-draft.js`)

The one place the chat presses keys in a dialog, and the one `hc send --force`: an own answer's words go by
`hc send --force <addr> -- <words>`, as `hc keys` loses capitals. Every key goes only after a fresh `hc read` proves
it means what the form shows (`answer-run.js` `runActs`); a run that finds any doubt stops, nothing more is sent, and
"Needs you · Open terminal" comes back with a note for that question. A request of the agent's own server (an ask
with `daemon`) goes through its helper instead (`chat/daemon.js`): no screen read, no key, no digit or Enter shortcut.

- What a filled form becomes (`answer-run.js` `actsFor`): each step's pick, ticks or own words, "next" after a step
  that does not move on by itself, then, when the adapter's `questions.flow` has a review, "submit" to it and its
  "confirm"; without a review the last step's pick must answer the dialog. An own answer in a multi-select is not
  typed from the chat, as what its text row does with words is not known; own words that the agent's box would run
  as a command (`/`, `!`) are never typed, should the dialog close between the read and the words.
- `questions.js` decides whether the dialog on screen is the log's question at this step: the question's first 40
  characters and each option's first 24, normalised, as the screen may clip them; options that agree on those are
  never matched, and a question that matches another step too is ambiguous. `plan` gives one act's keys from the
  adapter's, null on any doubt and `[]` when nothing needs pressing; a multi-select whose text row holds words or is
  ticked gets no key at all. The form's state is `newAnswer`'s shape.
- `answerTick` (every shown tick, never throwing): while the agent is blocked on its open question and the adapter
  reads questions, a screen read at most every second, never during a run; the form shows only while that screen is
  the question's untouched dialog. The note stays while the agent is blocked, for 20 s at most.
- A key or the words cut short: the dialog is read again (twice, 2 s apart); changed, they arrived, and the next act proves
  its own state from the screen; unchanged, they are pressed once more. Cut short again, the note says the computer is busy.
  A screen that did not answer in time changes nothing in the open form.
- Stop cut short: up to 7.5 s of Herdr's live status; the agent no longer working, it stopped, else a note says it is not
  clear. The interrupt is never pressed twice by itself, as a second Esc on a free agent means something else.
- `answerAct`: one run at a time and one per terminal in every copy (`shared.js` `answering`), held until its end;
  the form is inert meanwhile. A question the form gave up on (`ansOff`) does not come back until the agent is no
  longer blocked. Another agent shown clears the form, the note and the refusal.
- `answerKey`, while the form is open and the "/" list closed: the box with words while «Other…» is chosen, Enter puts
  them into the form; the box empty, 1–9 choose (a digit past «Other…» is typed) and Enter does Next or Submit.
- Own words are never lost (`answer-draft.js`): taken into the form they belong to the agent they were typed for until
  they reach its terminal. When the form gives up, they come back once into that agent's empty box as an unsaved
  draft, else first in its queue as a stopped row; never sent by themselves, never over a newer draft. A step being
  typed into the terminal is left to that run.

Its tests: `questions.test.js` reads the recorded dialog screens; `answer.test.js` runs the acts over them and over
screens made from them, and the controller over the stand-in hc.

### Answering a permission request (`chat/permits.js`)

"Do you want to proceed?" is a form too, for an agent whose adapter has `permissions` (Claude today; the others keep
"Needs you · Open terminal"). Only a person's press on "Submit answer" answers it: no digit or Enter, no queue, no
owner's list, no coordinator, nothing by itself.

- `agents/claude/permission-screen.js` reads the dialog from the end of the screen up: the footer, "↑ N more lines", the
  options (numbered from 1, one cursor, the first starts with Yes, the last with No), the question, the reasons with the
  agent's own clock, the request between two dashed lines, its title. Anything else gives null and no form. The recorded
  screens are `test/fixtures/screens/claude-permit-*.txt`, taken from Claude Code 2.1.358 through `hc read`.
- What the screen shows whole is what is shown, as a helper's request is not in this conversation's log. A command or a
  new file the log knows (`conversation.unanswered`, the raw record by its offset) gives its exact text, with its real
  line ends. The two must agree to the letter; only where the window broke a line may the
  spaces differ, and a break inside a word counts only for a line as wide as the window. A request seen in part counts as whole only when exactly one unanswered call ends with the part seen (40
  characters at least); otherwise it is marked and answered in the terminal.
- `wordsFor` puts the options Claude is known to have into the person's language, in full; an unknown one stays in the
  agent's words.
- A press (`pressOnce`) reads the screen again and compares the request's `key` (title, text, question, every option; the
  clock is left out). Another request, none, or a read slower than 2.5 s presses nothing. Then `pressed` remembers the
  request for the terminal in every copy of the chat, before the one key goes, so neither a second press, nor a cut-off
  `hc`, nor the next request can get it. The mark goes once another screen is seen, 10 s later at the earliest.
  The same command asked again is a new request only when the log shows it as another call (`calls`).
- After the key the screen is read until the request is gone; one that stays is said to be in doubt and left to the
  terminal.
- Nothing is freed by `finally` alone: a read holds its place 30 s, a press 45 s (`run-mark.js`).
- `hc send` without `--force` types nothing into an open dialog, so a queued message never answers it.

The dialog shapes are those of Claude 2.1.358. The agent's own clock was never met live.

Tests: `permission-screen.test.js`, `permits.test.js`.

### Queue edits, ⌘Enter and Quote (`chat/queue-edit.js`)

A waiting, failed or stopped message of the shown agent comes back into the box, and what the box held takes its
place in the queue; one on its way stays. That draft waits for the person (stopped, `fromBox`: «Waiting for you»)
unless it is an ordinary one meeting a working agent, as after a stopped or failed row, or with the agent free, the
queue would send half-typed words. ⌘Enter sends the box now: as Enter for a free or background agent, queued and then
sent with Send now while it works, the words kept while it is blocked. Quote puts a reply before the box's words, as
a new unsaved draft. The send button's tooltip says what Enter does now.

`quote.js` holds the pure parts: `swapIn` (a waiting message into the box, the box's draft into its place, nothing
changed in place; null for one on its way), `quoteOf` (each line behind `> `, an empty one as `>`, at most 40, then
`> …` when there were more, and an empty line) and two small readers used elsewhere: `imagePaths` (the picture paths
at the end of a sent message's words, as `queue.js` `compose` wrote them, for the thumbnails) and `contextPct` (the
share of the context window in use, for the info line).

### Where a press landed (`chat/press.js`)

Rows take no handlers of their own (Herdr refuses them from a virtual list's item renderer): clicks come through the
list's `on_item_click`, which calls `clickRow` with the last press. The chat's root records where that press was
(`press`, in the chat's own units; `ui/frame.js`). A message's band is a row of its own, so the list names it; across
it, `barLayout` gives each part's place: the time at a fixed width (today's or another day's), so the places never
depend on how its digits draw; Copy, Quote and Reply in a branch as icons; a text action as wide as the longest of its
words, Sent and Queued included, taking its short words when the band does not fit the column. A press older than three
seconds is on no part, and the time is no button. A code block's head toggles wrapping at its right end and copies
elsewhere; the wrap is one for the whole chat, shared with the copies (`PREFS`, from a press, never render). A diagram's
head copies on Copy and otherwise shows its source or its picture. A fold folds only on its words, at the column's edge;
a row of thinking only has nothing to open.

- A code block's head and a diagram's are drawn by `ui/rich.js` and read here by x, from the same numbers in
  `ui/look.js`: the last button sits `HEAD_PR` in from the column's right edge; the code head's last is the wrap
  toggle, an `ACT`-wide square; a diagram head's last is Copy, as wide as its longer word (`CHAR_W` a letter) with its
  icon and padding (`copyWidth`).
- A band's text action is cut short inside its place (`ui/bar.js` `textAct`), so a press is never on one action while
  it looks like the other.

### The rows and their heights (`chat/rows.js`, `chat/row-size.js`)

`rows()` turns the conversation's items into what the list draws: a message and its band, a long reply folded, a
day's line, a turn's footer. The list keeps each row's measured height by its key, so a row's id, its key's text and
its guess before it is measured never change; a change makes the list forget the heights it measured, and it jumps.
A key joins small parts with `|`. Only a newer look adds a part (a code block scrolled sideways, a diagram's state,
a bubble with its pictures above it), and a row in its old look keeps the key it always had. `chat-rows.test.js`
pins the rows, keys, guesses and band places against a fixture made at the base.

- One even rhythm: the rows of one block (a message with its band, a run of quiet lines: tools, a message from another
  agent, a turn's footer outside a message's block) sit as they are; at a block's edges a row drops its outer room
  (`top0`, `bot0`), and one gap row goes between blocks, so every block is `GAP` from the next. A band is always
  `ACT_ROW` high: `BAND_IN` of air, then the actions' row at its foot, shown or not. A message's last row sits flush on
  its band; the row above a band carries the same bar.
- A day's line goes where a new day starts, the first too; an item without a time in ms carries none. «New» goes
  before the first item not seen yet, after its day's line. Under each finished turn's last item, in its block, a
  footer with its time and output tokens (`conversation.js` `turnEnds`), formatted by hand in `phrases.js`, as
  Herdr's JS may have no `Intl`: the language's plural forms and decimal sign from the words.
- «Start of conversation» heads the list only once something is said; with nothing said yet the empty notice
  shows (`ui/list.js`). The side copy is a clean slate and compact: no start row, no turn footers, no day lines,
  earlier pages only up to its cut.
- The person's pictures (at most `OWN_MAX`) sit above the bubble, in its block, in place of the count, and the paths
  they came by leave the words; «N more» counts every picture the message sent past the shown, the failed ones too.
- Every reply of the agent's gets its band (Copy, Quote, Reply in a branch; in the side copy Copy, Save as an idea,
  Send to main), also while it works; only the newest, which it may still be writing, waits.
- A long reply folds: its parts' heights are estimated before they are drawn (words, a code block's lines, a drawn
  diagram's picture in the room `ui/look.js` `diagramRoom` gives), and past `FOLD_TALL` lines only its first `FOLD`
  lines show, the part where they end cut off there, then Show more. A reply drawn shorter than its estimate is not
  folded after all. Show more grows the reply downward from where it is and stops following the newest; Show less on
  a reply read from far down brings its start back into view.
- Who sent a message with `hc send`: the name it came with, else its terminal's name, else "Another agent"; never
  its address.
- While the agent works, its newest row of calls (the last item, not a subagent's card, not opened) shows its last
  four steps under the summary; a reply after it, or the turn's end, folds it back to one line. Thinking is not
  among them, as the status row says it.

### The list and scrolling (`ui/list.js`)

The conversation is one virtual list. Each row's size is its measured height, else its guess, and always a real
positive number at most 40000: one NaN, zero or runaway height leaves the whole list blank. An invisible measurer draws
rows out of sight at the list's width and hands their heights to the list, which then places every row exactly.

- Measuring: rows never measured first, nearest the anchored row while it holds (else the first row on screen), at
  most 30 a drawing; then, again, the rows on screen (and two either side) and every row measured in the last 4 s, as
  markdown can lay out a moment after its first frame (a long message first measures as one line). A reply that
  measures shorter than a line is not laid out yet and keeps its guess.
- A new width forgets the heights and bumps the generation (`measureGen`); rows and measuring boxes carry it in their
  ids, so every row is laid out afresh.
- Following: while `pinned`, a new height, a new frame size or a change in what sits under the list (`belowSig`: the
  status, the queue, the files, a note, the "/" list) sends the list to the bottom again. The wheel up unpins; the
  wheel down with the last row on screen pins again and marks the place seen; the wheel up near the top loads an
  earlier page. Scrolled up, «Latest» goes back to the newest.
- The list drew nothing while it has rows, and still nothing a second later (`blankSince`, checked on every beat; any row
  drawn clears it): the heights are forgotten and it goes to the newest again.
- A row that throws becomes an error row in its place, logged once per kind of error and kept for the debug key.

### The frame around the conversation (`ui/frame.js`, `ui/header.js`, `ui/footer.js`)

`screenOf` picks the screen (a notice, the picker, the side copy's states, or the list), and `frame` puts it between
the header and the composer, with the status row, an error line and the restart row. The header shows the session's
name (Patchbay's row for the address, else the agent's title) and Terminal | Chat; Terminal posts the view act that
the keys copy of `mods/patchbay` shows. Files dropped anywhere on the chat go with the next message.

- The composer shows only while there is an agent to write to. Mid-restart nothing goes and nothing is attached: Send
  and Attach are off and the model button shows what runs but opens nothing. The side copy has no model button, as a
  branch's restart would resume it without forking it, so it would read as revived and be ended.
- The composer's keys go before the textarea's: Esc never leaves the composer (it is Stop while the agent can be
  stopped); Enter sends before the textarea makes it a new line. Escape closes the "/" list until the words change.
- The line under the box reads `conv.meta.used` over the adapter's window and `conv.meta.mode` (`{ key, free }`: a
  word key, and whether the mode acts without asking).

### The rows' drawers and the blocks over the box (`ui/row.js`, `ui/over-box.js`, `ui/question-form.js`)

`rowBare` draws a row by its kind (`DRAW`); every drawer gets the row's context (`rowCtx`: the row, the look, the id
prefix, whether it is the measurer's copy, and the column's closures). The quiet rows (`ui/quiet-rows.js`,
`ui/steps.js`), the richer ones (`ui/rich.js`) and «New» (`ui/place.js`) are drawers too, and none takes a handler.

- A message's actions are drawn in its band row and again over its last row, transparent until the pointer is on
  it, so they show wherever the pointer is on the message and nothing moves; the list clips every row but that last
  one (`rangeRows`), whose actions reach down over the band. The side copy keeps them in view, in the
  band only (`barAlways`).
- Over the box, in the column: the subagents strip (open or not per conversation, `subOpen` by `subKey`), the queue
  and the question form in place of «Needs you». The status row shows only while the agent works, and its time runs
  from the turn's first message. The restart line shows whatever the chat shows.
- The question form changes only its own state (`questions.js`: the option, the step, folded); what presses keys goes
  through `answerAct`. While an act runs (`ansBusy`) the form is dimmed and inert. One single-select question is
  answered by its click and has no Back, Next or Submit. A request of the agent's own server takes two clicks (choose,
  then Submit) and has no «Other…» and no digit keys.

### A session's conversation at once (`chat/kept.js`, `chat/first-page.js`)

One copy of the chat serves every session, so a switch changes what it holds. It must show the conversation in the
frame of the switch or right after it.

- Leaving a session, `follow_to` keeps it (`KeptSessions`): the conversation as read, the log's records and place, the
  measured heights and the opened rows. Coming back, `bringBack` puts them in place before the next frame, and the
  loop's first act is to read what the log gained since (`catchUp`). What came meanwhile gets the «New» divider.
- Bounded, as all mods share one script memory: at most 8 sessions and 4 million letters of records together, the
  oldest go first; one larger than that alone is not kept. Nothing polls for a kept session, so what it shows is as old
  as the last visit for the moment `catchUp` takes. Not kept: the side copy, a conversation not ready, one whose
  records are being rebuilt or an earlier page loaded.
- A session opened for the first time: the sidebar's row (`patchbay.sessions`) names its conversation, the adapter's
  `logOf` finds the log by that id with no look at processes, and a short page (`QUICK_CAP`, 256 KB from the end) is
  shown before `locate` runs. `locate` still decides: another path starts over. The row is not used when the person
  bound another conversation by hand, for a bare terminal, or without a `logOf` (`locate` goes first then).
- The rest of the usual page follows (`fillPage`, `LogTail.short`), the list staying at its end or at the row it
  shows. «New» waits for it when the item seen last is not in the short page; a short page with nothing to draw is not
  called ready.
- Coming into sight, the chat takes the session in front before it wakes the loop, so no look is spent on the one
  before.
- The dots and the search need the words of the whole log (`chat/whole.js`, `whole-log.js`), and only its end is loaded:
  a separate read of the texts alone starts after the page is shown, never before it. The texts are kept with the
  conversation when both fit the 4 million letters, else they are read again on the way back.

### A far message without the way to it (`chat/far.js`)

A dot, the arrow up or a search hit may lead to a message a hundred megabytes above the loaded end. Reading all of it
takes seconds in `awk`, so only a page around it is read.

- `chat.far` is that page: its own `LogTail`, its Conversation and `cut` (it ends inside a turn). `shownPart()` is what
  the list draws: the far page, else the conversation's end. The end (`chat.tail`, `chat.conv`) stays loaded and
  followed all the while: the status, the queue, the agent's questions and new messages come from it, and the arrow
  down, or sending a message, drops the far page and shows it with no read.
- One part is on screen at a time, never two with a hole between: the far page grows up as the end does
  (`earlier`) and down by `loadLater` (the wheel near its last row, a click, or its last row in view, looked at on the
  chat's own beat). When it reaches the end's first line the two become one conversation, and `hold.js` keeps the
  rows on screen in place. A read that failed is not tried again by itself.
- A page is about 1 MB (`PAGE_BYTES`) and ends before a question of the person, known from the texts read for the
  dots, so folded work is whole. A turn over 4 MB (`TURN_BYTES_MAX`) is cut: it is drawn open, as a turn in progress,
  and stays open once its end is read. A message under 2 MB (`NEAR_BYTES`) above the end is read into the end itself.
- The log script's `span` reads an exact part by its offsets, in one pass; an end inside a line moves after the line.
  All agents' logs go through it; OpenCode's is the file its sync writes.
- The last jump asked wins (`newJump`): a page read for an earlier one is thrown away. The far page is not kept with a
  session left (`kept.js`), and leaving from it does not move the place seen: the newest was on screen at the jump.

### Following the log (`chat/follow.js`)

Herdr may stop the loop in the middle of its work, and a stopped script never goes on. Each step of the loop says it is
alive (`followAlive`), and the chat's beat (`watchFollow` in `chat/follow-watch.js`) starts a new loop when nothing was
heard for 40 s past the nap it had announced; the conversation is built again from the records held. An old loop that
wakes after all sees that its turn is over (`followTurn`) and ends, and a page or a tail that comes after another read
moved the same end is dropped (`tail.js`). The flags of side reads (`loadingEarlier`, `loadingLater`, `readingTexts`,
`dReading`) are cleared after 90 s. The beat plans its next run before it works, so a stopped beat is not the last.

The follow loop runs for the life of the copy: for the agent shown it locates the log now and then (every 4 s, at
once for another agent or while no log is known), pulls what the log gained, reads the subagents' activity and the
hint, and loads one earlier page by itself; then the diagrams it gained; then the debug key. A turn that throws shows its error until a turn goes well.

- Its nap: while the terminal shows instead, 60 s when there is nothing to follow (the conversation is read, the
  agent does not work, no message waits) and 15 s otherwise (a hidden copy keeps its timers, so it polls gently;
  `wakeUp` cuts the nap short when it shows, when its session changes and when its agent starts to work); shown, 0.6 s while the agent works and 4 s otherwise. On this machine it also
  wakes when the log's folder changes, and lets a wake settle 80 ms so a burst of writes is one read.
- A session changed while the loop was at work is taken up at once, without a nap: `wakeUp` ends a nap, and a busy
  loop has none to end.
- One folder watch at a time, as the folder may stay quiet for hours; a watch that fails leaves the loop on its
  timer and is not tried again for a minute; only the watch that ended clears itself, never a newer one.
- When the agent stops working (`watchStatus`), its last records are pulled first, before anything else, so its
  last words are in when Herdr says it is done; then the place is kept (`chat/place.js`).
- The list's top in view without a wheel (dragged there by the scrollbar): one earlier page by itself, and only
  after a page that brought messages (`tail.js` `mayAutoLoad`); past that, the "Load earlier" row or the wheel.
  An earlier page holds the row that was first where it was for 3 s while the new rows are measured.
- The conversation is rebuilt from every record held, aside, giving way as it feeds (`feedAsync`), and swapped in.
- An opened tools row's outputs are read from the log only then, once each, at most 40 offsets a read.
- The debug key `patchbay.chat.debug` (`.side` for the side copy), `{ addr, path, focused, asked, shown, pane, drew,
  renderError }` (`phrases.js` `debugOf`), is written only when it changed, as `setShared` re-renders every mod, and
  never from render; for the same reason it carries no per-message count. A render error counts for 10 s.

### Watching the agent (`chat/watch.js`, `chat/foreground.js`)

Herdr's word for the agent is `statusOf`; the side copy's fork is in no tab, so it may be missing from `agents()`,
and then its terminal's status counts. `busy()` is what sending and the status row get: Herdr's word, but
"background" while the agent's own turn is over and only background subagents run (`agents/busy.js` `busyOf`, fed
by the shown conversation's tracker). Any other agent, no conversation yet, an agent just sent to (it is about to
work: `SETTLE`) and an agent without a tracker get Herdr's word. An agent that waits for a subagent it launched in
the foreground still works, and the status row says it waits for a subagent.

- The strip over the box lists the background subagents; while it shows, the status row is not drawn, and the
  strip's state (shown, open, how many rows, any running) is part of the footer's key, as it changes the footer's
  height. While it is open, each running one's second line says what
  it does now, from the end of its own log (the adapter's `taskLog`, `taskTail`, `activityOf`): at most 8 tasks,
  16 KB each, every 1.5 s at most, on the follow loop's tick. Closed, nothing is read and the stored lines go. A read
  with nothing to say keeps the last step, so the line does not blink back to the task's type; a strip that changed
  while a read was under way stops the read, and its result is dropped.
- The hint: the words in the free agent's own input box (its suggestion for the next message, `restart.js`
  `agentBox`), grey in the empty composer; Enter sends them, Tab puts them in the box. The agent draws it a moment
  after its turn ends, so it is read from the screen for 12 s after the agent becomes free or the chat shows, at
  most every 1.5 s, never while it works, a message waits or the chat is hidden. One line of at most 200
  characters only.
- `foregroundArgv` is the program in front of a terminal now (a fresh `hc get`), null when the terminal is not live
  or on any failure; Stop's front check and the send gate ask it the same way.

### Locating the log (`chat/locate.js`)

`locate` finds the agent's process and its log again every few seconds, as a `/clear`, a resume or a new agent in
the same terminal writes another file: the terminal (`hc get`), its foreground process and since when, its settings
and "/" commands, the conversation it is bound to (adapters that bind them, `binding.js`), the log's path (the
adapter's `find` and `resolve`) and the picker's choices. Every step after an await stops (`STALE`) when another
agent is shown by then.

- A terminal hc cannot reach for now (another machine offline) is tried again later, never called ended; one not
  found is ended. Mid-restart the shell is in front only a moment: never "unsupported".
- A new foreground process's start is taken from `ps` (its elapsed time and a second): the log's model and effort
  count only when written after it; until `ps` answers, the start is now.
- A binding from before a reload is restored when its process is the same one (started before that boot); the boot
  is read once, before locate's first await, and that one value is used throughout. A conversation to bind is chosen
  by the person, never inferred from a shared working folder.
- An agent that has not written its first line has no log yet: an empty chat, its draft in memory under the agent until
  the file comes. With no log and an adapter that offers choices (read once per process: address, pid and folder), the
  picker shows on the person's ask, for a process that continues an old conversation, or when a message sent from here
  brought no log within 10 s (its conversation is in the list by then: one press, never a guess). A conversation that
  showed keeps showing while its log is missing a moment.
- Another file (a `/clear` in the branch) has offsets of its own: the side cut, the conversation, the opened rows
  and the place start over.

### Where the person left off (`chat/place.js`)

The item seen last per session lives in the shared `patchbay.chat.seen` (`{ [session]: { id, at } }`, the newest 200,
`place.js` `remember`), written only from handlers and ticks, never from render, and only when it changed. None of
it runs in the side copy.

- After a conversation's first page (or shown again), «New» goes before the first item after the one seen last and the
  list is held there (`hold: "place"`, 3 s while the rows around it are measured, the same anchor an earlier page uses);
  a wheel or reaching the bottom lets go of that hold only, never an earlier page's. Shown again after leaving at the
  bottom, it opens at «New» as on a real open; after scrolling up the list stays and «New» goes before what came
  meanwhile.
- The person reaching the bottom (the wheel, Latest, a message sent, the shown tick once no row is held and the end
  is on screen) removes «New», follows the newest again and keeps the last item. A turn that ends while shown at the
  bottom keeps it too, one write per turn. Leaving (another agent, or hidden) keeps the last item on screen.
- The contents rail (`place.js`, the rule both `chat/place.js` and `ui/place.js` ask): from three of the person's own
  messages (never a brief from another agent), each its first non-empty line, at most 80 characters; drawn only with
  `RAIL_ROOM` beside the column and never in the side copy. Its list is kept while the agent, the number of items and
  the first and newest ids stay.
- Going to one of the person's messages (the contents rail) waits for a page already loading, loads earlier pages
  (at most 20) until it is in, and puts its first row (a picture row above the bubble is in its block) at the top.

### The agent's own server, from the chat (`chat/daemon.js`)

The chat's side of an adapter's `daemon` (for Codex: "Codex's app-server" above). A message goes as a turn
(`daemonSend`, asked first by `chat/send.js` `typeOut`), and a pending approval becomes the question form (`daemonTick`
from `answerTick`, `daemonAnswer` from `answerAct`). Each call is one short helper process on the agent's machine,
`python3 -I -c <the helper's text>`, the text read once from the installed mod; when it cannot be read nothing goes
through it. Nothing goes unless the helper proves it means what the chat shows; anything else is typed into the terminal
as before, and a turn that may have gone is never typed again.

- A turn goes only for the shown agent's own conversation, open in the server: never a slash command, a shell line,
  files, another agent's queue or the side copy. When the helper says nothing was sent it is typed as before; when
  it may have gone it becomes a row of its own, without Retry, that the queue never sends.
- A helper that never ran on a machine (no python3, a stub, ssh failing) is not started there again for ten
  minutes, so one passing failure does not turn it off for the session. The process may run 15 s, well past the
  helper's own 5 s deadline, so the helper always prints its line; an exec that fails once started is a doubt.
- While the agent is blocked, a status at most every 5 s, never in the side copy, while an act runs or while any copy
  presses an answer into that terminal; not blocked, no process. A status that throws is dropped and the next tick
  looks again. The form's state is kept while the request is the same one.
- Approving takes Submit (a pick only chooses), with exactly one choice and never an own answer; a fresh status must
  show the same request still pending, and the form closes once the answer went. Anything else sends nothing and
  gives the terminal.

### The model without a restart (`chat/live-switch.js`)

`restartWith` first asks whether the agent can change its model while it runs (`switchesLive`): through its server
(`daemon.model`, OpenCode) or through the adapter's `switchModel(io, pick)`, which types into the terminal, reads its
screen and answers `{ ok, meta }` or `{ ok: false, reason }`. The process, the conversation and the terminal stay.

- Claude (`agents/claude/model-switch.js`): `/model <id>` and `/effort <level>` save the pick as the default for every
  new session (`~/.claude/settings.json`), so they are not used. The bare `/model` list has `s`, "this session only":
  the switch opens it, walks to the row and the level, checks both and the offer on the screen, presses `s`, and
  answers Claude's "Switch model?" (the history is read again without the cache) with its Yes. Only "Set model to
  … for this session only" counts as done; on anything unexpected Esc closes the list and nothing is chosen.
  Claude draws the menu in two ways: full screen (its first line is `▔▔▔`) and classic (`───`, the line of the input
  box, with the session's name line left above it); from 2.1.358 on it may start in either by itself, so both are read.
- Claude's menu is never left open: `menuShown` knows it by its title under the frame or, whatever the frame, by its
  own line of keys at the foot, and Esc is pressed only while that is on the screen (twice from the question, which
  goes back to the list). A menu that comes late is waited for and closed; a `/model` left in the box is taken out.
  A window too low for the wanted row ends the same way: closed, nothing chosen.
- Claude's list has no 1M rows, so those carry `restarts: true` and still go through a restart with `--model`.
- Codex (`agents/codex/model-switch.js`): `/model <id> --reasoning=<level>`, for this session only by itself; done when
  Codex says "Model changed to …". It works with and without its shared server. Pi: `/model`, then `/thinking`.
  Antigravity: one `/model <id>-<level>`.
- The screen is read with a plain `hc read`: `--lines` adds history, which takes seconds. Codex's command is not waited
  for, as `hc send` holds on some 5 s for a turn that a command never starts.
- Refused while the agent works, is blocked or has words in its box (`switchRefusal`, `notReady`). While it runs, the
  terminal is in `restarting`, so the queue and the box type nothing. After a switch that did not work the menu
  offers a restart for that terminal (`noSwitch`), until one succeeds.
- The shown model changes once the agent confirmed. The logs keep it for other copies and for changes typed by
  hand: Claude's `<local-command-stdout>` (`agents/claude/local-output.js`), Codex's `thread_settings_applied`.
  `meta.alias` with `aliasAt` outranks the `--model` flag the process began with, until the next process.

### The model and the restart (`chat/model-restart.js`)

The composer's model button opens `mods/patchbay-models` just above it (it grows upward), and everything it shows
comes from the chat as props (see "The model menu"). Its Restart comes back as `patchbay.chat.restartreq`
`{ addr, pick: { model, effort }, at }`, and the copy that shows that agent restarts it in its own terminal
(`restart.js` `restartInPlace`): the same conversation, address, tab and record. A side branch has no model menu,
as a restart would resume the branch without forking it.

- The menu posts only a change, and what runs may have changed since, so the chat checks only that the menu offers
  the pick; then the refusals (`restart.js` `refusal`: the agent works, a message is on its way, another restart).
- While a restart runs, `patchbay.chat.restarting` `{ addr, tab, until }` keeps `mods/patchbay` from showing the
  terminal while the agent is gone a moment (`lib/view.js` `restartHold`). The hold lasts 40 s at most, longer than
  the restart's own limits (`SHELL_WAIT` + `BACK_WAIT`), and is let go at the end unless another agent's restart
  has posted its own hold since.
- A line says how it goes: a refusal for 8 s, the progress, the outcome. A failure that leaves the terminal to the
  person (the agent would not quit, did not start again or showed a screen the restart does not know, the terminal
  went, a step hc refused or the restart threw, `failed`; the agent's screen not quiet or the shell's prompt never
  empty, `notReady` with `{ open: true }`) stays, with Open terminal; any other failure goes after 8 s.
- What runs (`running`): the log's model and effort count only when written by the process in front now, as a
  resume's log starts with the old ones; until it writes, and until `ps` says when it started, its command-line
  flags say. A good restart starts that count again. Each agent's own settings (its default model and effort, a
  model list) are read once per machine.
- Debug only (`DEBUG` in `chat/shared.js`, false for everyone; set it and run `scripts/install.sh`):
  `data/patchbay/chat-restartreq.json` `{ addr, pick }` and `herdr-app do patchbay-chat.restart` post that request
  as the menu does, so the request path itself runs; the file is taken by removing it first. `herdr-app do
  patchbay-chat.models` opens the menu at the pointer, or closes it. Each restart's steps and timings, and the last
  thing `hc get` said, go to `patchbay.chat.restart.debug`.

The chat's side (`restartWith`, `running`, `sendBox`, `sendTick`) is tested with its real methods over a scripted hc
(`chat-restart.test.js`), as `restart.test.js` drives `restart.js`.

### Restarting in place (`restart.js`)

The restart keeps the agent's terminal, so its address, tab and labels stay; a new terminal would leave Patchbay's
tab and sidebar. It is pure but for the io it is handed
(`{ kind, hc, sleep, now, step }`), and its tests drive it over a scripted terminal.

- It goes only while the agent is idle or done, with a session to resume, and only when the terminal's own program
  is a shell the command line is quoted for (sh, bash, zsh, dash, ksh: `agent.js` `shellQuote`'s POSIX quotes); the
  agent runs inside it, so quitting the agent leaves the shell, where an agent that is the terminal's own program
  would end the terminal. Before any key, the agent's screen must be quiet (`agentQuiet`: no draft its quit would
  join, no dialog it would answer); else the person gets Open terminal.
- The adapter's quit goes key by key (`hc keys`, Enter last), never Esc. Then `hc get` every `POLL` until the shell is
  in front, `SHELL_WAIT` at most; a terminal no longer live is gone, while no answer is no news.
- The shell's prompt is read every 250 ms, its line editor's moment, for 2 s, until it is empty (`shellQuiet`).
- The command line is pasted (`hc send -- <line>`: from a mod hc adds no `<hc from>` tag, and a paste keeps `_` and
  quotes, which `hc keys` cannot type), after `cd` to the agent's folder when the shell is elsewhere, as a resume
  looks among that folder's sessions.
- Then the agent must come back idle within `BACK_WAIT`. A screen of its own first (the adapter's `startScreen`, a
  trust or update question) or a blocked agent stops the restart unanswered, with Open terminal.

### Stop (`chat/stop.js`)

The status row's button and Esc in the box interrupt the agent's turn through `stop-run.js` `stopFlow`
(`hc interrupt`, then the adapter's clear key at most once). Stop is offered only while the agent works on its own
turn (`busy()` "working": not blocked on a dialog, not only background tasks), never during an answer run, a restart
or another Stop of that terminal in any copy, and only with the agent itself in front (a fresh `hc get`, the first
step, so no process call sits between the last screen read and the press).

- `stop-run.js` `stopFlow` is the run, pure but for its io. It checks the agent in front first and reads the screen
  last, so no process call sits between that read and the press; what is left is the agent finishing, opening a
  dialog or quitting within that one hc call, as `hc interrupt` presses Esc whatever is on screen by then. A message
  interrupted before the agent printed anything comes back into its box, and one clear empties it; a second clear
  on an empty box would start the agent's «press again to exit», so the clear goes at most once, and only onto words
  that came back into a box that was empty before the press (words there before are the person's, not the stopped
  message). Recorded from a live Claude Code.
- The run's agent is captured at the press. A chat that moves to another agent before the press presses nothing (no
  hold, no mark, no note); after the clear, the read of the captured terminal still finishes, so its words are kept.
- Words that came back into the agent's box and were cleared there go into the chat's box when it is empty, else
  first in that agent's queue, waiting for the person. Words left there get a note that opens the terminal; for an
  agent no longer shown, the note waits until the chat shows it again, once.
- The queue holds while the run goes (15 s at most, so a run that never ends frees it), then a moment after a press,
  as Herdr still says "working" just after it. Where the agent's box can be read, the queue then waits for that box
  to show empty (`stopMarks`, read by the send gate): words left there, the stopped message or the person's, are
  never typed over. Only a read of an empty box ends the mark, or the terminal gone, never time. An agent's own
  suggestion in its box reads as words too (the screen does not tell it from a draft), so it holds as well until the
  person clears the box.

`stop.test.js` runs `stopFlow` over a terminal replaying the recorded screens and the controller on a stubbed chat;
`stop-after.test.js` pins the mark and the hold across the send path.

### What the copies share (`chat/shared.js`)

The shared-state keys every part uses, the debug switch, and the sets that hold one run per terminal across the
copies: `restarting` (one restart at a time), `answering` (one answer run), `stopUntil` (until when a Stop holds the
queue and no second Stop goes) and `stopMarks` (above). It reads and writes no instance field. Other keys:
`patchbay.chat.prefs` `{ codeWrap }` (written on the toggle, read as a copy starts and on its shown tick),
`patchbay.chat.seen` (where the person left off) and the side branch's keys (`patchbay.side`, `patchbay.side.acts`,
`patchbay.chat.side.sent`). `branchKey` names a side branch by its record id, whatever its address.

### Which agent a copy shows (`showing.js`, `chat/target.js`, `chat/side-acts.js`)

In the patchbay layout the chat is the work-view stack's other child, shown by ⌘J or a switch. Opened as a pane of a
tab (`pane.split` with props `{ pane: true }`, or `{ pane: "<id>" }` naming its own pane) it shows with that tab,
never as the stack's child. The side copy (`{ side: true }`) is the side panel's child.

- Shown by the stack, the main copy takes the keyboard into its box (and again 60 ms later), forgets the heights it
  measured while hidden, looks at the log at once, looks for the agent's suggestion again and puts the person back
  where they left off. The side copy takes the keyboard only on "side-focus", which `mods/patchbay` sends after ⌘.
- What to show: the main copy follows the agent `pickAgent` picks, never a side terminal; the side copy, the focused
  tab's branch entry, staying where it is while no tab is known. A focus change is followed outside render, on a
  timer, never mid-restart. `follow_to` forgets the old agent's rows, place and cut, allows one automatic earlier
  page again, and cuts the follow loop's nap short.
- `showing.js` holds these rules, pure: whether the chat shows (`chatShown`, and `chatSelected`, the stack itself saying
  chat, the only case where a copy takes the keyboard by itself), which agent (`pickAgent`), which terminals are side
  branches (`sideAddrs`, `sideBranch`), whether the side panel shows only its list, with no branch yet (`listOnly`, read
  by `ui/side-head.js`), and whether the side panel shows it (`sideShown`, `hasPanel`). With no layout known yet (a copy
  starting) a copy is not shown, so a hidden copy never takes the keyboard; without a work-view stack (a pane) it is. A
  terminal whose agent the chat reads in front though `agents()` does not list it (just started, or its status lost a
  moment) stays the one shown, never its tab's other agent. The tab's first agent is the first in `agents()`, which
  lists them in space, tab and pane order.
- The side copy's records are only the branch's own (`log.js` `sinceCut`), its cut remembered for the earlier pages.
- Its actions under an answer: "Save as an idea" asks the fork to save it (naming the answer by its first 80
  letters, on one line), "Send to main" sends the answer to the parent session, waiting in its queue while it works.
  Not twice while the first is on its way or says "Sent". Held again (the parent blocked), it stays as it was; failed
  or dropped from the queue, a warning line, the row gone (nobody sees the parent's queue from here) and the action
  free again. The side copy's answers keep their actions in view, without the time.

### Pictures and pages (`chat/pictures.js`, `chat/picture-rows.js`, `pictures-script.js`, `page-shot.js`)

Where an agent's pictures are in its logs:

| Agent | A tool's picture | A picture in the answer | The person's picture |
|---|---|---|---|
| Claude Code | `tool_result.content[]`, `type: "image"`, base64 in the log | a file path or Markdown | base64 in the message's record |
| Codex | `payload.output[]`, `input_image`, a data URL in the log | Markdown with an absolute path, or a path | `input_image` in the record |
| Pi | `message.content[]` of a `toolResult`, base64 in the log | a path or Markdown | an image block in the record |
| Antigravity | `media[].uri` of a `GENERIC` record: a file it keeps | a path or Markdown | `media` of `USER_INPUT` |
| OpenCode | not in its log: a read step's own path is used | a path or Markdown | the sent file's path |

- The log reader never hands the base64 over: the log script says only how many pictures a result holds
  (`pictures`), and the step gets the number as `pics` beside `out`, the record's place in the file. The picture is read from there
  when it is to be shown, by one `python3 -I` for up to eight pictures, which writes a shrunk copy into
  `data/patchbay/chat-pictures` (named by the content's SHA-1 and the size) and answers with its name and size only.
  On another machine the reading half of the same script runs there through `hc exec`.
- Sizes: 144 px a side for steps, the box and the queue, 1344 in answers, 2560 for the large window, which is made
  only on a press. The folder is held under 200 MB and 7 days by the script itself.
- Only what is near the window is looked at (`picturesSoon`, called from the draw with the rows it has): four rows
  around the drawn range, one look at a time, never from a timer. A failed look is repeated after a minute, three
  times at most; a found picture is checked again after 12 h; at most 600 answers are remembered.
- On a busy computer Herdr may stop a script without its `finally`, so the mark of a running look or large view holds
  for 60 s at most (`picturesAlive`, from the chat's tick, frees it and redraws), and only its own run frees it.
- `pictures.js` splits an answer into words and pictures. Herdr's Markdown would load a remote picture by itself,
  which tells its server who reads and when, so every picture leaves the Markdown: a local one becomes a row, a remote
  one a link. `quietPictures` does the same for the other texts drawn as Markdown.
- Files named in the words (`namedFiles`: six pictures, three pages) follow the answer; one only written in the turn
  (`made`, from the write steps) stands under the turn's last answer once the turn is over. A short name that is not
  found says nothing: it may be no file at all.
- A file is untrusted: its path goes as an argument, never through a shell; it must be a regular file of at most 25 MB
  and 80 megapixels, known by its first bytes. An SVG is parsed and written anew without
  scripts, embedded pictures and pages, event attributes, and any link or style that leads out of the file.
- Codex takes a message that is only one picture's path as an attachment: the record holds the picture between
  `<image …>` and `</image>`, and the words are its own mark `[Image #1]`. Neither is the person's, so the chat drops
  both (`agents/codex/log.js`); without a picture in the record `[Image #1]` stays, as it was typed.
- The person's pictures: the log's record first, then the sent paths. Before, only the paths were looked at, and the
  agents' and the clipboard's temporary files are gone within a day, so the picture was lost while the log still had it.

`page-shot.js` makes the small picture of a page's card. Herdr has no web view, so WebKit draws it inside one
`osascript` run under `sandbox-exec`, with scripts off and no network. A page that comes out one flat colour counts as
no picture: its card stays, without one. A run takes about a second and only follows the pictures. The HTML of a page on
another machine is copied into the pictures' folder and is pictured and opened from there, without its own files.

### Ready words in an answer (`said-text.js`, `ui/said-card.js`)

A Markdown quote of an agent's answer is a part of its own (`mdParts`, type `quote`, its words without `>`), drawn as a
card with Copy, for every agent, as only the answer's words are read. Every quote is one: guessing from the words
around it whether it is a message to send would sometimes leave a ready message without Copy.

- `splitQuotes` takes a `>` at the very start of a line, outside a code block (closed or still being written). A quote
  in a list stays in its list, so the numbers stay. A line that carries on the quote's paragraph without a mark is the
  quote's, as in Markdown. A quote with no words yet stays in the words.
- The row's id is the part's number (`<answer>:q<n>`), so a card being written grows in place. The search finds the
  card's words under the same id (`find.js`).
- A press copies by x only: the column on the right that the words never enter (`CARD_COPY_W`), at any height. The rest
  of the card is left to selecting with the mouse.
- A card breaks its lines where the copied text will (`typed`, as for the person's own words): Herdr's Markdown joins
  single line breaks, so a signature would be shown on one line and pasted on two.
- `plainWords` makes what is copied: no `>`, stars, backticks or heading marks, the paragraphs, line breaks and lists
  whole, a link as its words and its address. Marks inside a word or between spaces (`snake_case`, `2 * 3`) stay.
- A path named in a card stays whole in it, as it is copied; its plate stands under the card.
- Copying or quoting the whole answer still takes the agent's own Markdown.

### Links in an answer (`links.js`, `chat/links.js`, `ui/link-panel.js`, `browsers.js`)

A link of an answer gets a plate in the same rows as the files' plates; `docs/chat-links.md` has the owner's choice, the
rules for an untrusted address and what Herdr does not tell a mod about a link inside text.

### Files named in an answer (`chat/file-rows.js`, `chat/files.js`, `file-words.js`, `open-script.js`, `ui/files.js`)

A full path (from `/` or `~/`, at least two names deep) to a file that is there becomes a plate with the file's kind and
name, for every agent, as only the answer's words are read.

- `namedPaths` (`pictures.js`, over the same scan as `namedFiles`) finds the paths with their places in the text and the
  line they point at (`:12`, `#L12`): in inline code, in links and bare; never in a code block, fenced, indented or
  unfinished. At most 60 to an answer. Only the answers near the window are read for paths (`answerPaths`), so a long
  conversation opens as fast as before.
- The look is one more job of the pictures' script (`there`): all paths of an answer in one question, only near the
  window, repeated as a failed picture is. Until it answers, and for a path that is not there, the words stay as written.
- `withFiles` (`file-words.js`) cuts the words at paragraphs. A path alone on its line, or a list of nothing but paths,
  gives its place to the plates; inside a sentence, a list or a table the short name stays and the plates follow the
  paragraph, the list or the table (Herdr's Markdown takes no element inside a line). A list is never cut, so its numbers
  stay. Two files of one name carry their folder. A link to a local file becomes its words, as Herdr would open the
  link by itself, whatever it is.
- Six plates to an answer, then «N more» (`opened` holds `files:<id>`); a picture or a page already shown gets none.
- While the search is open the answers stand in their own words, as the search counts its marks in them. A copied
  answer always keeps the whole paths.
- A row of a virtual list takes no handlers. So the plates of one line are one row, their widths come from the measuring
  copy (`chipWidths`, a guess before), and the press, the right press (copies the path) and the pointer (`fileTip`, the
  whole path under the plate) find the plate by its place.
- On another machine the file is looked for there; its plate says where it is and a press only says it does not open.

What a press does is decided at the press, by `open-script.js`: one `python3 -I` that gets the path as an argument,
follows the links to the real file and looks at that. Everything that can run is only shown in Finder (`open -R`): a
right to execute, the kinds in `RUNS`, a folder that has an extension or is a bundle. So is a file of a kind
unknown to `DOCUMENTS` that is not text, since the program macOS would pick for it is not known either. Text and code open as a code tab
(`code-open/`, registered copies of the files mod's opener), a picture in the large view, a page through
`openPageLarge`, the chat's one way to open a page, a document in its own program, a folder in Finder.

`patchbay-picture` is the large window, a dialog overlay with two uses: a picture (`path`, `w`, `h`; it reads nothing
itself) and a whole page (`page`, below).

### A whole page (`patchbay-picture`: `page-script.js`, `page-view.js`, `ui/page-parts.js`)

**The one way in** is the chat's `openPageLarge({ file, name })` (`chat/pictures.js`): the absolute path of an HTML file on
this computer and the name for the head. It opens the window at once, reads nothing and holds no mark, so any press
(the card of a page, a file's chip) calls it and nothing else. The window draws the page itself. `patchbay-code` shows
the same view inside its tab through registered copies of the three files.

One `python3 -I` run (`PAGE_RUN`) reads the page, answers from the cache or has WebKit draw it (`PAGE_DRAW`), and moves the
parts into `data/patchbay/chat-pictures`, where the sweep of the pictures also clears them.

- The page's scripts are on, so charts are seen, and the page is untrusted: an agent wrote it or it came from outside.
  The box (`PAGE_BOX`) therefore denies everything by default. It allows the system's libraries and fonts, the files
  beside the page that are styles, scripts, pictures or fonts (by the real path, so a link leads nowhere), and one
  folder of the run's own to write. No network, no other files, no child processes, and no system service at all: so no
  clipboard, windows, events, or opening of another program (an old WebKit hands an unknown address to the system).
  A page lying right in the home folder or above gets no files beside it.
- The old in-process `WebView` is used on purpose: `WKWebView` draws in processes of the system that our box does not hold.
- Limits: 8 s of processor time (`RLIMIT_CPU`, kept by the kernel even if the watching run is gone), 15 s by the clock,
  700 MB. The memory limit is set by `taskpolicy -m` **inside** the box: `sandbox-exec` starts the program anew and a limit
  set outside it is lost. The watching run also measures the process and kills it by its own number.
- A page stopped at a limit is drawn once more without scripts, and the view says so.
- What the box wrote is untrusted too: only plain files of the expected size and kind are taken.
- `test/page-box.test.js` tries all this for real on macOS, also with other code than ours in the box.
- WebKit gives no animation frames to a window nobody sees, so `requestAnimationFrame` is a timer here, and CSS
  animations and transitions are taken to their end before the picture. The page is scrolled through once, for what
  appears only when scrolled to.
- At most 20 000 points of height, in parts of 800, 2560 pixels wide. The view is a virtual list of strips 80 high, each a
  window onto its part, so only the parts in sight are loaded and the keys can move by a strip.
  Herdr moves a list only to a row out of sight, bringing it to the nearer edge, and only at the next draw: so going down
  aims at the strip that is to end at the lower edge, and every move asks for a draw. In the code tab the page asks for
  the keyboard at each tick until it has it, as Herdr gives it to the pane a moment after the tab opens.
- The cache's key is the page's words, its place, the theme, and the time and size of the local files it names. Opening
  looks at the key anew; Refresh draws anew. A new drawing has new file names, as Herdr keeps a picture by its name.
- A running drawing is marked by its deadline (45 s, one more try), never by a `finally` (see above).

### Diagrams and shrinking outside render (`chat/diagrams.js`, `thumbs.js`)

The follow loop asks for diagrams after every turn, and the rows read only the map they fill. They are written into
the Herdr home, as `image()` draws only files there; `attach.prune()` removes copies older than a day, so each entry
is checked again after 12 h, well before.

- Before sending, a PNG or JPEG over `LIMIT` (256 KB) is shrunk to a JPEG of at most 1600 px a side, by `sips` where
  macOS keeps it, else ImageMagick; the original goes unless the result is a whole JPEG (ending FF D9, which a run cut
  short lacks) and smaller.
- `diagram.js` lays a mermaid block out with Pele (MIT, `vendor/pele`, never edited), whose SVG is coloured
  through CSS variables; Herdr's SVG renderer has none, so `bake` (adapted from harns's diagrams.js, see `NOTICE`)
  writes the theme's colours in, and `unlinked` drops every image and link, as the source is the agent's words.
  A first layout takes tens of ms, so it runs outside render.
- Diagrams: every mermaid block of the agent's replies, folded ones too (their pictures are wanted once the fold
  opens), under the id its row has (`${id}:d${n}`). Each is laid out by `diagram.js` and written as an SVG named by
  its source and the colours, so a theme change draws another file. A pass draws for at most 40 ms (at least one);
  a diagram that cannot be drawn or written is null and its source shows. What the conversation no longer holds is
  forgotten.

`pictures-script.test.js` runs the real script over a temporary folder with every agent's record; `picture-logs.test.js`
the real log reader; `picture-rows.test.js` the chat's side over the stubbed host; `thumbs.test.js` `pickShrink` over a
fake io.

### The Herdr host, as the chat meets it

- An assumption, not a known host fact: the "in any copy" guarantees (one restart, one answer run and one Stop per
  terminal, the queue's hold after a Stop) rest on module-level sets in `chat/shared.js` (`restarting`, `answering`,
  `stopUntil`, `stopMarks`), so they hold across the chat's copies (the stack's, a pane's, the side copy) only if
  Herdr runs those copies on one instance of the module. `gpui-kit.d.ts` does not say, and no live probe has checked
  it. If each copy had its own instance, each set would cover its own copy only: two copies showing one agent could
  press an answer, a Stop or a queued message into one terminal at once, and a copy would type into a terminal that
  another copy is restarting. Only the restart's hold also goes through a shared value (`patchbay.chat.restarting`),
  and that one is read by `mods/patchbay`, not by the chat's own checks. Within one copy the sets hold either way.
- Showing the chat by the work-view stack leaves Herdr's focus on the hidden terminal: the copy takes the keyboard
  into its box itself.
- `image()` draws only files inside the Herdr home, by a path relative to it.
- A hidden copy keeps its timers (see "Following the log").
- `VirtualListScrollHandle.new` is a state constructor: the list's handle is made in `initList`, on init's path only.
- The virtual list does not say where it is scrolled. The chat keeps its own estimate (`scrollTop`): the wheel moves
  it, the first row drawn bounds it, and while it follows the newest it is the rows' height less the list's own.
- A row the list draws takes no handler, no hover and no tooltip of its own: one throw while drawing (a handler
  registered there) draws nothing for the whole range. Its hover shows only on a redraw, so the list redraws once per
  6 px the pointer moves (`hoverBand`).
- A box that scrolls sideways keeps its offset only while its id stays: a code block scrolled sideways keeps
  `code-x-<row id>` across redraws.
- A text view keeps the width it was first laid out at under the same id; after a resize it would stay narrow and
  tall, hence the width's generation in row ids.

### The chat's tests' stand-ins (`test/stubs/`)

`test/stubs/hooks.mjs` sends the bare `gpui-kit`, `gpui-base` and `herdr` imports to `test/stubs/ui.mjs` in the test's
process only, as Patchbay's do, so the chat's tests load the real `main.js`. Unlike Patchbay's stub, an element is a
chainable stand-in that takes any method name. What a test needs it sets in, or reads from, `state`:
- `inRenderer`: set while a test runs code as the virtual list's item renderer would; every `on_*` call made then
  lands in `hits`, so a test asks for none (Herdr refuses a handler registered there, and the throw blanks the range).
- `capture`: every `on(…)` or `on_*(…)` call made outside a renderer lands in `handlers` as `[name, ...args]`, so a
  test calls the composer's handlers by hand.
- `trace`, an array: every `.id(x)` as `"#x"` and every string `.child(x)`, in order, which is what a drawing shows;
  `bgs`: every `.bg(x)`; `calls`: every call as `[name, ...args]`, in the order made.
- The host's functions answer from it: `focused`, `shared` (key → value), `layout`, `terminals`, `props`, `settings`,
  `agents`, `appHome` (`/nowhere` unless set: a home nothing can be written to), `hc`, `exec` and `watchFolder`;
  what `setShared` and `run` were given lands in `sets` and `runs`.

### Files an agent sends

A tool that puts files in front of the person (Claude's `SendUserFile`, `SendUserMessage` with attachments) makes a
step like any other, and the step carries `sent` (`agents/steps.js`). `Conversation` adds an item of its own, kind
`sent`, only when the call's result arrives without an error, so a refused send is never shown as sent. The item is
neither an answer nor work, so the fold of a turn leaves it where it is. The paths are the call's own input: the
log's reader reduces a result to its call id (`log.js`), so the paths Claude resolved are not at hand.

Sent files often lie in temporary folders. The `sent` job of `pictures-script.js` (`sent-script.js`) keeps, beside
the resized copies, a note per log, call and path that names them; a picture is then drawn from its copy and a page
from a copy of its HTML once the file is gone. A copy exists only for what was drawn at least once, and lives by the
folder's ordinary limits (7 days since last shown, 200 MB).

### Claude's context window

The log names no window. `agents/claude/window.js` follows Claude Code's own rules: the auto-compact window that is
set (environment, `--autocompact`, the model's setting, the general one), else 400,000 on a model with a million
tokens, else the model's 200,000; never more than the model's. Claude's status line measures its percentage against
the same number. An unknown model, or more used than the window allows, gives no percentage. Only the user's
`~/.claude/settings.json` is read: a window set in a project's settings or in the shell is not seen.

## Secrets (`secrets/`, the ask window in `mods/patchbay`)

A Swift program, `patchbay-secret`, issues secrets to commands the owner approved (keychain, Touch ID, a launchd agent, one request per connection on a private socket). The mod only runs it through `exec` and draws its pending asks in a window (`roles/secret-asks.js`, `ui/secret-ask.js`, `lib/secret-asks.js`, `io/secrets.js`). Parts, paths, decision rules, the wire, install and update behaviour and what the design does not close: `docs/secrets.md`; the CLI and the install script: `docs/scripts.md`.
