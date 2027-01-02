# Patchbay

A whole Herdr window for running many coding agents at once. On the left a sidebar lists your worlds (areas of work), their projects and the agent sessions in them. In the middle is the current session, as a terminal or as a chat. Files and Changes open in a panel on the right, a narrow stripe of tool buttons runs down the right edge, and a status line runs along the bottom.

![Patchbay](preview.png)

## What you see

Sizes are at zoom 1. Fonts: Inter for the interface, JetBrains Mono for terminals and code. Three columns, left to right.

**Sidebar**, 288px (44 to 480, set in Settings, not by dragging), background `chrome`.
- Top, 46px: the Herdr logo and the word "Herdr" (a click on the logo folds the sidebar to a rail), and a search button. The window can be dragged here.
- A 36px head with two tabs, **Worlds** and **Status**, and a **+** button (new session). Status shows a red count of sessions that wait for you.
- The list. Rows are 30px (26px in compact density). **Worlds**: world (colour square or picture), its projects (folder icon), their sessions; sessions of one task are grouped; agents in folders of no project are under **Other**. **Status**: the groups **Decide**, **Done**, **Working**, **Free** (Free by day), with 46px rows: a state tile, the name and age, then a project chip and what the agent said, asks or does. With no sessions the list says "No sessions".
- Folded, the sidebar is a 44px rail of session tiles (76px on macOS, to clear the window buttons).

**Work area**, the rest of the width.
- A 36px row of session tabs, drawn as sheets over the content, with the current folder label, **+**, and a list arrow when the tabs overflow.
- A sheet with 10px rounded corners: the terminals of the current tab, each with a 36px pane header (agent mark, name, folder, a "Needs you" badge, split/zoom/close on hover, and a **Terminal / Chat** switch for agent panes). Chat takes the same place as the terminal.
- A right panel, 368px (280 to 900), hidden at first: Files, Changes, or a side branch of the chat.
- An 8px gap, then a 28px status line: machine, git branch, usage limits of your agents, a ports button (50px) and a disk button (28px).

**Tool stripe**, 40px, right edge. Top: Files, Changes. Bottom: Tasks (⌘⇧K), Ideas (⌘I), Git (⌘G), History (⌘⇧H), Settings. Tasks and Ideas carry a count.

Colours come from the themes `patchbay-dark`, `patchbay-light` (warm) and `patchbay-light-neutral`, and from the mods' own tokens in `mods/patchbay/lib/tokens.js`.

| | dark | light warm | light neutral |
|---|---|---|---|
| sidebar | `#2b2d30` | `#f2f0e7` | `#f6f6f6` |
| panel | `#1e1f22` | `#fcfbf7` | `#ffffff` |
| accent | `#548af7` | `#c96442` | `#2266a4` |
| waiting | `#f75464` | `#b53333` | `#a30014` |
| working | `#f2c55c` | `#a8650a` | `#a04600` |
| done | `#5fad65` | `#3d7a3a` | `#00703e` |

## How it behaves

**Agent states.** A session shows its agent's own mark in the state's colour (a light or a dot when the program has no mark).

| State | Look | Where it goes |
|---|---|---|
| working | yellow mark on a soft pad, hopping in small steps | Status → Working |
| blocked (waiting for you) | red mark, pulsing for 10 s and then still; the row is tinted red; a "Needs you" badge in the pane header; a notification card that stays until closed | Status → Decide; ⌘E jumps to it |
| done | green mark (a green ring without a mark); a blue dot until you open the session | Status → Done |
| idle | grey mark, or nothing | Status → Free |

Other marks: a moon (asleep: the program was closed to free memory; a click continues the conversation), "Stopped" (the agent ended by itself), a padlock (blocked by you, with a reason), a star (you lead it; nothing from it goes to the coordinator). A folded world or project shows a red dot (something waits) or a blue one (something unread).

**Clicks and hovers.** A click on a session row opens it. A right click, or the ⋯ that appears on hover, opens its menu (pin, block, sleep, session settings, rename, move, copy ID, delete). Hovering a row in the sidebar shows a small card about it. World and project heads fold on click; hovering shows ⋯ and **+** (new session in that project), and on a world without a coordinator a **Coordinator** button. World and project heads can be dragged to reorder. The logo folds and unfolds the sidebar.

**Keys** (macOS): ⌘N new session, ⌘T new session at once, ⌘W settle the tab, ⌘J terminal or chat, ⌘E next waiting session, ⌘[ and ⌘] back and forward, ⌘K jump to a session, ⌘⇧F search everywhere, ⌘⇧K tasks, ⌘⇧J sessions board, ⌘I ideas, ⌘G git, ⌘⇧H history, ⌘. side branch, ⌘⇧. new side branch, ⌘⇧A light or dark, ⌘⇧U ports, ⌘, settings.

**What moves:** the state marks above, and nothing else in the sidebar.

**By itself:** sessions not opened for 4 hours are put to sleep (Settings → General), and a world's coordinator may start a fresh conversation from its notebook when it has grown long (Settings → Coordinator).

## Built from

**Copy all of this.** A part left out leaves a hole in the window.

1. `layouts/patchbay.json` and `layouts/patchbay.svg` to `layouts/`.
2. **Every folder in `mods/`** to `mods/`: `patchbay`, `patchbay-chat`, `patchbay-code`, `patchbay-disk`, `patchbay-files`, `patchbay-models`, `patchbay-notices`, `patchbay-pane`, `patchbay-picture`, `patchbay-ports`, `patchbay-tabs`.
3. **`usage-limits/mods/usage-limits`** to `mods/usage-limits`. It lives in its own folder of the repository, outside `mods/`, and the status line needs it. If the person already has a `usage-limits` mod of their own, ask which to keep (`scripts/install.sh` installs this one and keeps theirs in `.patchbay-backup/`).
4. `themes/patchbay-dark.json`, `themes/patchbay-light.json`, `themes/patchbay-light-neutral.json` to `themes/`.
5. The keys. Merge this section into `keys.json` (the source is `scripts/keys.mjs`). It applies only while this layout is shown:

```json
"layout:patchbay": {
  "cmd-shift-f": "patchbay.find", "cmd-k": "patchbay.jump", "cmd-e": "patchbay.next",
  "cmd-[": "patchbay.back", "cmd-]": "patchbay.forward", "cmd-t": "patchbay.new-now",
  "cmd-n": "patchbay.new", "cmd-w": "tab.settle", "cmd-j": "patchbay.view",
  "cmd-,": "patchbay.settings", "cmd-shift-k": "patchbay.tasks", "cmd-shift-j": "patchbay.sessions",
  "cmd-.": "patchbay.side", "cmd-shift-.": "patchbay.side-new", "cmd-i": "patchbay.ideas",
  "cmd-g": "patchbay.git", "cmd-shift-h": "patchbay.history", "cmd-shift-a": "patchbay.theme",
  "cmd-shift-u": "patchbay-ports.open"
}
```

6. The agent commands and the skill, needed by coordinators and by any agent that starts, reports to or closes sessions. The simplest way is to run `scripts/install.sh` from a clone of the repository: it does steps 1 to 6, backs up what it replaces, and needs Node.js 22.15 or newer and git. By hand, do exactly this:
   - `chmod +x ~/.config/herdr-app/mods/patchbay/bin/*`;
   - link `patchbay-idea`, `patchbay-beside`, `patchbay-state`, `patchbay-start`, `patchbay-wake`, `patchbay-tell`, `patchbay-report`, `patchbay-close`, `patchbay-unblock` and `patchbay-ask` from that folder into `~/.local/bin/`, which must be on the `PATH` of the agents' terminals;
   - link `mods/patchbay/skills/patchbay-sessions` into `~/.claude/skills/` and `~/.agents/skills/`;
   - never replace a file or link that is already there without asking.

Then `herdr-app check` each mod and `layout.switch {"name": "patchbay"}`.

**Fonts.** Inter comes with the layout (`mods/patchbay/fonts/`, Herdr loads it from there). JetBrains Mono ships with Herdr. Nothing to install. Without the `patchbay` mod folder the interface would fall back to another font.

**Shipped Herdr mods it uses:** `changes` (the Changes panel), `files` and `workspace-chrome` (icons), `menu` and `new-menu` (tab menu and **+**).

**The layout tree:** a row of `sidebar` (column: `patchbay` `role: brand`, `patchbay` `role: sidebar`), `work` (column) and `stripe` (`patchbay-tabs` `stripe: true`). `work` holds `tabs-row` (`patchbay-tabs`, and a 0px `patchbay` `role: keys` block that listens to the keys), `work-body` (a `sheet` row: a stack of the active tab, with `patchbay-pane` headers, a `patchbay` `role: start` block shown only while there is no space at all (title, one line, a "New session" button), and `patchbay-chat`; then the hidden `panel`, a stack of `patchbay-files`, `changes` with `bare`, and `patchbay-chat` with `side: true`), an 8px spacer and `status-row` (`patchbay-tabs` `status: true`, `usage-limits` with `border: false`, `patchbay-ports`, `patchbay-disk`). `patchbay-code` handles terminal file links, `patchbay-notices` is the layout's toast.

**Programs it runs and files it reads:** see [mods/patchbay/README.md](mods/patchbay/README.md) and [usage-limits/README.md](usage-limits/README.md). Tell the person before adding: these mods run programs, reach the network (the trackers they set up; `usage-limits` asks the `claude`, `codex` and `agy` CLIs and, for OpenCode Go, opencode.ai with the stored key) and read agent logs, settings and some sign-in keys outside their folders.

## Watch out

- macOS only: the mods use `security`, `osascript`, `sips` and the BSD `stat`.
- Mod names are written into the code (icon paths, overlay names, shared keys). Do not rename a mod. If a name is taken by another mod, stop and ask.
- The block named `patchbay-keys` is 0px wide and must stay: without it no Patchbay key works.
- Take a mod out of the layout and its buttons do nothing.
- New agents ask before running commands or changing files where the agent can: Claude Code and Codex get the flag, Antigravity asks by its own rules, OpenCode and Pi do not ask (OpenCode only by its own config, which is the person's: do not write it for them; only a coordinator's own folder gets one, which forbids typing into terminals). Full access is turned on under Advanced in New session, or for all of them in Settings → General → New agents. With Ask, a Claude Code coordinator gets `.claude/settings.json` in its folder: without asking, Patchbay's commands, `hc read/get`, reading its world's projects and git history, writing in its folder; always asking, secrets, push, delete. With any access, files in that folder forbid `hc send` and `hc keys` (Claude Code, OpenCode, and Codex when it trusts the folder).
- History search and code search need ripgrep (`brew install ripgrep`). GitHub tasks need `gh`, signed in. Codex, OpenCode and picture handling need `python3`.
- A world appears in the sidebar only once a project in it has a session. Create the first one with ⌘N (see [docs/first-steps.md](docs/first-steps.md)).
- The secrets program is separate and optional; neither the layout nor the steps above install it.

## Done when

- The window shows the sidebar with Worlds and Status, session tabs, the tool stripe and the status line with usage limits, ports and disk.
- `herdr-app check` passes for every copied mod.
- ⌘N opens **New session**; creating one in a new project makes a world, a project and a session in the sidebar.
- ⌘J turns an agent's terminal into its chat and back.
- ⌘, opens Settings, and the Settings button on the stripe does too.
- In an agent's terminal, `patchbay-state` answers with the world.
