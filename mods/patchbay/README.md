# Patchbay

The main mod of the Patchbay layout: a sidebar of worlds, projects and agent sessions, and the windows around them. A world is an area of work, a project is a folder in it, a session is one agent's conversation in a tab. It is made to show at a glance which of many agents needs you.

![Patchbay](preview.png)

## What you get

- **Worlds and projects** with a colour or a picture each, grouping by task, drag to reorder.
- **Sessions** that survive restarts: new ones in the project folder or a new git worktree; pin, block, sleep, wake, rename, move, delete.
- **Status:** Decide, Done, Working, Free; ⌘E goes to the next one that waits.
- **Tasks:** a board of your Jira issues, GitHub issues and pull requests and GitLab merge requests, epics, and a board of sessions. Jira means Server or Data Center with a personal access token; Jira Cloud sign-in is not supported.
- **Coordinators:** one agent per world that starts sessions, takes their reports and keeps a list of questions for you.
- **History** of past conversations (⌘⇧H), **search everywhere** (⌘⇧F), **ideas** (⌘I), **git** (⌘G).

It is one part of the layout; see the repository's [recipe](../../RECIPE.md) and [first steps](../../docs/first-steps.md).

## Settings

⌘, or the gear on the tool stripe. Sections: General (language English or Russian, theme, density, sidebar width, what opens on launch, when to put sessions to sleep), Sidebar, Worlds & projects, Trackers, Secrets and variables, Notifications, Chat, Coordinator, Starting sessions, Shortcuts. Changes apply at once. Theme and sound settings are written to Herdr's own `settings.json`. Patchbay's settings are in `~/.config/herdr-app/data/patchbay/config.json`.

## What it runs and reads

**Permissions of the agents it starts.** New agents start asking before they run commands or change files, where the agent can, in New session (⌘N), as coordinators and when started by another agent. Claude Code and Codex are started in their asking mode and Antigravity asks by its own rules. **OpenCode and Pi do not ask**: Pi has no such mode; OpenCode asks only if you tell it to in `~/.config/opencode/opencode.json` (`{"permission": {"edit": "ask", "bash": "ask"}}`, then `opencode service restart`). Turn on full access per session, for all in Settings → General → New agents, or for agent-started sessions in Settings → Starting sessions. An install that predates this setting keeps full access. With **Ask**, a Claude Code coordinator still does its ordinary work without questions: Patchbay's own commands, reading terminals, writing to sessions through Patchbay, reading the files and git history of its world's projects, and writing in its own folder. It asks for everything else, and always for secrets, push and delete. The list is written only into the coordinator's folder (`.claude/settings.json`), never into your own settings; it works once you accept that folder's trust question. It cannot edit that list itself. It guards against mistakes and is not a security boundary. The sessions it starts ask as usual, and a coordinator running another agent asks by that agent's own rules. ⌘T uses the agent's own defaults.

**Programs:** your agent programs; `git` (including `fetch`, and `worktree` add and remove); `gh`; `rg`; `python3`; `sqlite3`; `security` (keychain); `ps`, `find`, `stat`, `tail`, `grep`, `sh` and other basic tools; `curl`, `dscacheutil`, `sips` and `file` for world pictures; `open` for links; `osascript` to find your browsers.

**Files outside its folder:**
- agent logs and session files: `~/.claude/projects` and `~/.claude/sessions`, `~/.codex`, `~/.pi/agent/sessions`, `~/.gemini/antigravity-cli`, OpenCode's database. These hold your conversations;
- agent settings, to read the model in use: `~/.claude.json`, `~/.codex/config.toml`;
- your project folders (it creates folders, repositories and worktrees you ask for);
- writes `~/.config/herdr-app/data/patchbay/`, `~/.herdr/coordinators/<world>/` (the coordinator's role and notebook), `~/.local/share/patchbay/` (copies of OpenCode conversations), and Herdr's `settings.json`.

**Network:**
- the Jira and GitLab addresses you enter, read only, with your token. Tokens are kept in the macOS keychain (service `patchbay`);
- GitHub, through your `gh`, read only;
- your git remotes, when a worktree starts from a remote branch;
- a website, only when you ask to take a world picture from it (public addresses only).

**What it does to sessions.** It types into agents' terminals (first messages, reports, answers you give), closes programs to put idle sessions to sleep, and deletes worktrees when you delete a session and confirm.

**What the agent commands can do.** They work from an agent's terminal, through files the mod reads:

| Command | What it does |
|---|---|
| `patchbay-state` | reads the sessions, tasks and ideas of the world |
| `patchbay-idea` | saves an idea, with `--project` to a project of the world |
| `patchbay-start` | starts a new agent session with a brief, if Settings → Starting sessions allows it (4 working per world unless changed) |
| `patchbay-report` | sends a message to the session that started this one, or to the coordinator |
| `patchbay-close` | closes a session, as Delete does; refused for a worktree with uncommitted changes |
| `patchbay-wake` | wakes a sleeping session with its conversation and gives it a message |
| `patchbay-tell` | writes to a live session: a coordinator to any of its world, a session to those it started; never to one you blocked or lead |
| `patchbay-unblock` | asks you to lift a block; coordinator only, and only your button lifts it |
| `patchbay-ask` | coordinators and their topics: puts a question on your list |
| `patchbay-beside` | opens Codex or OpenCode beside the current agent |

The limits on who may wake, close or unblock are rules of these commands, not a security boundary: an agent with full access can do anything your user account can.

**Secrets program.** `patchbay-secret` is separate and optional ([docs/secrets.md](../../docs/secrets.md)): it hands a command a secret only after you say yes. It is built from `secrets/` with Swift and installed only by `scripts/install.sh --with-secrets`. Without it, the Secrets and variables page of Settings has nothing to work with.

## Requirements

macOS, the Herdr app, git, Node.js 22.15 or newer (for the agent commands), and at least one coding agent (Claude Code by default). For parts of it: `gh`, ripgrep, `python3`. The mod expects the other Patchbay mods beside it.

## License

MIT; see NOTICE.
