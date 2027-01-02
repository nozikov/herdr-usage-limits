---
name: patchbay-sessions
description: >-
  Start, wake, write to, run and close Patchbay sessions and open agents beside them, from inside
  Herdr. Use in a Herdr terminal (HC_TERMINAL_ID is set) whenever asked to start,
  open, wake, launch or run other sessions or agents, in parallel or not, split work
  across sessions, hand work off, get reports back, close sessions, or open an
  agent beside. There these are done only with Patchbay's commands (patchbay-state,
  patchbay-start, patchbay-wake, patchbay-tell, patchbay-report, patchbay-close, patchbay-unblock, patchbay-beside), never with
  Orca, raw Herdr/hc tab commands, or subagents standing in for sessions.
---

# Patchbay sessions

You are inside a Herdr terminal. Start other sessions through Patchbay so they show up as tabs, remember who started them, and report back to you. Never open tabs with raw Herdr or `hc` commands, never hand the work to Orca, and never stand a subagent in for a separate session.

## See the world

```
patchbay-state [--project <id>] [--tasks]
```

`patchbay-state` lists the live sessions of your world with their terminal addresses, the sleeping ones with their id, branch, folder and last words, the closed sessions, the queue of starts, tasks and ideas. `--project <id>` shows one project in full; `--tasks` lists every task of the world.

Read this first: the limit counts every started session of the world together, and the addresses it lists are what you close and read later.

## Wake a sleeping one first

```
patchbay-wake <name or id> ["<message>" | --brief <file>]
```

Patchbay puts sessions to sleep after a while: the program is closed, the conversation is kept. Before you start a session, look in `patchbay-state` for a sleeping one that knows the matter already, and wake it with what is to be done next. Start a new one when the matter is different, or when the old conversation is nearly full.

- It comes back in its own folder with its conversation, mode, model and effort, never with wider rights, and without taking the focus. The message arrives once, when the agent is ready; the reply says so and names the address. Without a message it is only woken. The command may take up to two minutes: give your tool that much time.
- The message is marked as yours, not the owner's, and lifts no block.
- A coordinator wakes any session of its world; another session only those it started. A session the owner blocked or leads is refused, and so is one whose folder is gone. It counts towards the world's limit of working sessions: with no free place it waits in the queue, and the reply names its place.
- A session that is awake already gets nothing: use `patchbay-tell`. When two have the same name, the reply lists their ids.
- When the reply says that the agent asks something on its screen (trust, sign-in, a permission), the message was not sent: tell the owner.

## Start sessions

```
patchbay-start --project <id> --name "<name>" [--worktree|--folder] [--agent <key>] [--task <key>] [--branch <name>] [--priority <level>] [--brief <file>]
```

The brief is the child's first message; give it on stdin, or in a file with `--brief`. Write the brief so it says the task, that questions for the owner are asked in the child's own tab, and what the child must report when it finishes. How to report (`patchbay-report --done` or `--stuck`, the first line in plain words for the owner) Patchbay adds to the brief itself.

- `--worktree` gives the child its own worktree; `--folder` opens it in the project folder.
- `--agent <key>` names the agent; the world's starting rule is the default.
- `--task <key>` ties the child to a task, `--branch <name>` to a branch.
- `--priority highest|high|medium|low|lowest` says who goes first when places are short. Give it only when the owner's words say how urgent the work is; without it the importance comes from the Jira task, else it is medium.
- The answer names the child's terminal address and says it got the brief as its first message.

### When there is no free place

The world has a limit of working sessions. Past it the answer says `"<name>" is 2nd in the queue`. That is a success, not a refusal: the brief is kept, even if Patchbay restarts.

- Do not run the start again and do not wait in a loop. Patchbay starts it by itself when a place frees, the owner's answers first, then by importance, then by time, and sends you a message that begins with `[Patchbay]` when it started or when it could not. Go on with other work or end your turn.
- The same start (name and brief) starts nothing twice; another task needs another name, else it is refused. With a new `--priority` it changes the importance of the one that waits: do so only when the owner says so.
- `patchbay-state` shows the queue, and the ones that could not start with the reason. Put the cause right and start it again under the same name: it takes the place of the failed one.
- To take your own waiting start back: `patchbay-start --project <id> --name "<name>" --cancel` (a waiting wake: `patchbay-wake <name or id> --cancel`).
- A message that a session has not taken its brief yet means it asks for trust or a sign-in: tell the owner. The brief goes by itself afterwards; do not start it again or send the brief by hand, unless a later message gives the brief back to you.
- When the owner takes one out of the queue, its brief comes back to you. Do not start it again unless the owner asks.

## Pass something on to a live one

```
patchbay-tell <address, name or id> "<message>" | --brief <file> | --cancel
```

Only for what the session must know, such as a changed contract. A coordinator writes to any session of its world, another session only to those it started. Never use `hc send` or `hc keys` for it.

- `Delivered` means it arrived. `Waiting` is a success too: the owner has unfinished text there, and the message goes by itself, once. Do not send it again; `--cancel` takes it back. If it does not go after all, a message tells you why.
- A session the owner blocked or leads is refused, whoever asked. So is one that asks something on its screen, sleeps or is closed; the reply says what to do instead.
- When Patchbay could not confirm that it arrived, look with `hc read <address>` before you send it again.

## Wait for reports

Reports from the sessions you started arrive to you as messages, in the form `[<project> / <session name>] <text>`; the text begins with `Done:` or `Stuck:` when the session said which. Reports that came while you were in the middle of a turn arrive after it as one message, each under its own heading: deal with every one. Do nothing while you wait and do not poll in a loop. To look at a child that has not reported yet, run `hc read <address>`.

## Check and close

When a child's report satisfies you and you have checked its work, close it:

```
patchbay-close <address>
```

`<address>` is the terminal address from `patchbay-state`; the session's name or id also works. Only you can close the sessions you started; the world's coordinator can close any session of its world, but closes the owner's own sessions only when the owner asks. A child whose worktree has uncommitted changes refuses to close and stays open; a child without a worktree just closes.

## Blocked sessions

The owner can block a session with a reason. `patchbay-state` lists these under "Blocked by the owner". A blocked session is stopped: do not type into it, do not continue its work yourself, and do not start it anew under another name. `patchbay-start` refuses a task whose session is blocked and names the session and the reason; tell the owner and stop there.

A session marked "the owner leads this session" in `patchbay-state` is the owner's own for now: no report comes from it to the coordinator, and nobody types into it, closes it or continues its work unless the owner asks. If you work in such a session, `patchbay-report` to the coordinator answers that nothing was sent: tell the owner in your own tab and do not repeat it.

Only the owner lifts a block, with a button. The coordinator of the session's world can ask for it, and nobody else:

```
patchbay-unblock <address> --why "<why now>"
```

The owner sees the reason of the block beside your words. The answer comes as a message; do not wait for it. If the owner keeps the block, leave the session alone and do not ask again until something has changed. `--cancel` takes the request back. A sleeping session has no address: use its name or id. The lifted block does not wake it.

## Open an agent beside you

```
patchbay-beside codex|opencode
```

`patchbay-beside` opens another agent in a pane beside your own and prints its address. Talk to it with `hc send <address> -- <words>` and read it with `hc read <address>`. A coordinator may not type into terminals: it starts a session instead.

## When you are the child

If your brief says you were started by another session, report back to it when you finish or get stuck, and do not wait for an answer:

```
patchbay-report --done "<text>"
patchbay-report --stuck "<text>"
```

- `--done` when the work is finished, `--stuck` when something blocks you.
- The first line of the text is for the owner, who sees it on a card in the chat: one plain sentence in the language the owner writes in, saying what works now or what is in the way. No hashes, branches or paths, no "Done." alone.
- Details for the one who started you go on the next lines: at most five short ones (the pull request, what was checked and what was not, what is needed). The whole text holds at most 2000 characters; a longer one is refused, shorten it.

For example:

```
patchbay-report --done "Pressing Done twice no longer doubles the item.
PR 760 is open, checks are green.
12 cases tried by hand; the database stays as it is."
```

Ask the owner your questions in your own tab, not the parent's.
