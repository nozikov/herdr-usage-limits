<div align="center">

![Patchbay](preview.png)

# Patchbay for Herdr

**All your agents, projects and tasks on one board.**

[![license MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![herdr layout and mods](https://img.shields.io/badge/herdr-layout%20%2B%20mods-333)
![platform macOS](https://img.shields.io/badge/platform-macOS-lightgrey)
[![tests](https://github.com/nozikov/herdr-patchbay/actions/workflows/macos.yml/badge.svg)](https://github.com/nozikov/herdr-patchbay/actions/workflows/macos.yml)

[Install](#install) · [What you get](#what-you-get) · [Mods](#mods) · [What it runs](#what-it-runs) · [Contributing](CONTRIBUTING.md)

</div>

If you run many coding agents at once, you lose track of who is waiting for you. Patchbay puts them all in one
window, sorted by the parts of your life they belong to: your job, your product, your open source.

[Herdr](https://herdr.dev) is a desktop app that runs coding agents in terminals and takes layouts and mods that change its window; Patchbay is one such layout with its mods. Below, "your Herdr agent" means any coding agent running in a terminal inside Herdr.

## What you get

- **Worlds and projects.** Every agent has its place, and its colour says whether it works, waits or is done.
- **A chat for every agent.** Read and answer Claude Code, Codex, OpenCode, Pi and Antigravity without the
  terminal noise. The New session form lists more agents that Herdr knows, such as oh-my-pi: they have no chat here
  and are untested with Patchbay.
- **A coordinator per world.** Hand it the work: it starts sessions, checks them and tells you what needs you.
- **Tasks next to the code.** GitHub issues and Jira (Server or Data Center), one click to start an agent on its own branch.

## Mods

Each one has its own page with pictures and settings.

<table>
<tr>
<td width="50%" valign="top">
<a href="chat"><img src="chat/preview.png" alt="Chat"></a><br>
<b><a href="chat">Chat</a></b><br>
The agent's conversation, with its model menu and pictures.<br>
<sub><i>works without Patchbay</i></sub>
</td>
<td width="50%" valign="top">
<a href="code"><img src="code/preview.png" alt="Code"></a><br>
<b><a href="code">Code</a></b><br>
A file in a tab: reading, changes against git, jumps.<br>
<sub><i>works without Patchbay</i></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="files"><img src="files/preview.png" alt="Files"></a><br>
<b><a href="files">Files</a></b><br>
The project tree, with what the agent changed.<br>
<sub><i>works without Patchbay</i></sub>
</td>
<td width="50%" valign="top">
<a href="disk"><img src="disk/preview.png" alt="Disk space"></a><br>
<b><a href="disk">Disk space</a></b><br>
What your agents left on the disk.<br>
<sub><i>works without Patchbay, as a report</i></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="ports"><img src="ports/preview.png" alt="Ports"></a><br>
<b><a href="ports">Ports</a></b><br>
Every local server and the session that started it.<br>
<sub><i>works without Patchbay</i></sub>
</td>
<td width="50%" valign="top">
<a href="notices"><img src="notices/preview.png" alt="Notices"></a><br>
<b><a href="notices">Notices</a></b><br>
Herdr's notifications as a stack of cards.<br>
<sub><i>works without Patchbay</i></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="usage-limits"><img src="usage-limits/preview.png" alt="Usage limits"></a><br>
<b><a href="usage-limits">Usage limits</a></b><br>
How much of Claude Code, Codex and others you have left.<br>
<sub><i>works without Patchbay</i></sub>
</td>
<td width="50%" valign="top">
<a href="issues"><img src="issues/preview.png" alt="Issues"></a><br>
<b><a href="issues">Issues</a></b><br>
GitHub issues and Jira tasks, one click to an agent.<br>
<sub><i>works without Patchbay; installed on its own</i></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="mods/patchbay"><img src="mods/patchbay/preview.png" alt="Patchbay"></a><br>
<b><a href="mods/patchbay">Patchbay</a></b><br>
Worlds, status, tasks, coordinators, history, search.<br>
<sub><i>it is the layout</i></sub>
</td>
<td width="50%" valign="top">
<a href="mods/patchbay-models"><img src="mods/patchbay-models/preview.png" alt="Model menu"></a><br>
<b><a href="mods/patchbay-models">Model menu</a></b><br>
Switch the agent's model and effort from the chat.<br>
<sub><i>part of Patchbay and of Chat</i></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="mods/patchbay-picture"><img src="mods/patchbay-picture/preview.png" alt="Picture"></a><br>
<b><a href="mods/patchbay-picture">Picture</a></b><br>
A picture or a page from the chat, at full size.<br>
<sub><i>part of Patchbay and of Chat</i></sub>
</td>
<td width="50%" valign="top">
<a href="mods/patchbay-tabs"><img src="mods/patchbay-tabs/preview.png" alt="Tabs"></a><br>
<b><a href="mods/patchbay-tabs">Tabs</a></b><br>
Session tabs, the tool stripe and the status line.<br>
<sub><i>part of Patchbay</i></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="mods/patchbay-pane"><img src="mods/patchbay-pane/preview.png" alt="Pane header"></a><br>
<b><a href="mods/patchbay-pane">Pane header</a></b><br>
The line above the terminal, with Terminal and Chat.<br>
<sub><i>part of Patchbay</i></sub>
</td>
<td width="50%" valign="top">
<a href="secrets"><img src="secrets/preview.png" alt="Secrets"></a><br>
<b><a href="secrets">Secrets</a></b><br>
A command gets a password only after you allow it.<br>
<sub><i>a separate program, optional: not installed with the mods</i></sub>
</td>
</tr>
</table>

## You need

| What | Why | If you don't have it |
| --- | --- | --- |
| macOS | the only system Patchbay is tested on | |
| [Herdr app](https://herdr.dev), started once | Patchbay is a layout and mods for it (tried with 0.1.21). On first start Herdr also asks to install `herdr-core`: let it | update Herdr |
| Node.js 22.15 or newer | the install and the agent commands | `brew install node` |
| git and python3 | projects, branches, changes; small helpers | `xcode-select --install` |
| At least one agent: Claude Code, Codex, OpenCode, Pi or Antigravity, signed in | the sessions | follow the agent's own guide |
| ripgrep, optional | history search and code jumps | `brew install ripgrep` |
| GitHub CLI signed in, or a token for Jira Server / Data Center (not Jira Cloud) or GitLab, optional | tasks | `brew install gh && gh auth login` |

## Install

Ask your Herdr agent:

```
Add the Herdr layout github.com/nozikov/herdr-patchbay
```

Or do it yourself:

```sh
git clone https://github.com/nozikov/herdr-patchbay
cd herdr-patchbay
scripts/install.sh
```

The script copies the mods, the layout and the themes into `~/.config/herdr-app`, adds Patchbay's keys for its own
layout, links the agent commands into `~/.local/bin`, and adds the `patchbay-sessions` skill to `~/.claude/skills`
and `~/.agents/skills`, so your agents, in every project, know how to start and report sessions. Anything it replaces goes to
`~/.config/herdr-app/.patchbay-backup` first. Your other layouts, themes and keys stay as they are. Then switch to the
`patchbay` layout (ask your Herdr agent, or run the line below) and follow [First steps](docs/first-steps.md).
`herdr-app` is found in a terminal inside Herdr; in another terminal, use its full path `~/.local/bin/herdr-app`.

```sh
herdr-app do layout.switch '{"name":"patchbay"}'
```

To update: `git pull && scripts/install.sh`. To remove: `scripts/uninstall.sh`. If the open window shows the
`patchbay` layout, the script first switches it to Herdr's own `main` layout; if it cannot, it removes nothing and says
what to do. Sessions and coordinators that are running keep running in their terminals; close them there if you do not
want them.

Removal leaves these behind; delete them yourself if you want them gone:

- your worlds, settings and copies of conversations: `~/.config/herdr-app/data/patchbay`, `~/.local/share/patchbay`
  and `~/.herdr/coordinators` (each coordinator's notes and rules, with the files that forbid an agent started there to type
  into terminals: `.claude/settings.json`, `.codex/rules/patchbay.rules`, `opencode.json`);
- the mods' own folders `~/.config/herdr-app/data/patchbay-*` and `data/usage-limits`, and the `patchbay.*` and
  `usage-limits.*` keys in `~/.config/herdr-app/shared.json`;
- the backups in `~/.config/herdr-app/.patchbay-backup`;
- git working copies made for sessions, in `~/.herdr/worktrees`;
- tracker tokens in the keychain (service `patchbay`);
- the folders the install made, now empty, if you did not have them before: `~/.claude/skills`, `~/.agents/skills`,
  `~/.local/bin`;
- with `--with-secrets`, the secrets program if it still holds secrets (the script says so).

**Came for usage limits?** This repository was `herdr-usage-limits`. The mod now lives in
[usage-limits/](usage-limits) and still works alone: ask your Herdr agent to add the Herdr mod
`github.com/nozikov/herdr-patchbay/tree/main/usage-limits` to your status bar, or after `git pull` run
`npm run install-mod` inside `usage-limits/`.

## What it runs

Mods are programs with your user's rights, so read this before you install.

- **Your agents**, in Herdr terminals. New agents start asking before they run commands or change files, where the agent can: Claude Code and Codex are started in their asking mode and Antigravity asks by its own rules. **OpenCode and Pi do not ask**: Pi has no such mode; OpenCode asks only if you tell it to in `~/.config/opencode/opencode.json` (`{"permission": {"edit": "ask", "bash": "ask"}}`, then `opencode service restart`). Full access is yours to turn on, per session or for all in Settings → General.
  With **Ask**, a Claude Code coordinator still does its ordinary work without questions: Patchbay's own commands, reading terminals, writing to sessions through Patchbay, reading the files and git history of its world's projects (of `git diff`, only the forms that name no path), and writing in its own folder. It asks for everything else, and always for secrets, push and delete. The list is written only into the coordinator's folder (`.claude/settings.json`), never into your own settings; it works once you accept that folder's trust question. It cannot edit that list itself. Typing into a terminal past Patchbay (`hc send`, `hc keys`) is forbidden to Claude Code, OpenCode and Codex coordinators with full access too, by files in the same folder (Codex follows them only when it trusts the folder); with other agents only the coordinator's rules say so. It guards against mistakes and is not a security boundary: a command wrapped in a script gets past it. The sessions it starts ask as usual, and a coordinator running another agent asks by that agent's own rules.
- **git**, **gh** and **rg** in your project folders; **lsof** and **ps** to find servers and processes.
- **Your agents' own logs** under your home folder, to show chats and history.
- **The network:** GitHub, GitLab and Jira for tasks, `git fetch` to your repositories' servers, the usage pages of
  your agents' providers for limits, and a site you name to take a project's picture. A picture with a web address
  in a Markdown preview may be fetched from its server. There is no telemetry.
- **Sleep:** a session nobody used for 4 hours is closed and woken again with a click. It can be turned off.
- **Secrets**, optional and off by default: a small program that gives a command a secret after your Touch ID. It is
  installed only by `scripts/install.sh --with-secrets` and needs Xcode tools. See [secrets/](secrets).

The page of every mod lists its own programs and files.

## Contributing

I build Patchbay for my own daily work, and share it because it may help with yours. Bug fixes are very welcome.
See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Parts of it began as other people's work: see [NOTICE](NOTICE).
