# First steps

You have added the layout ([recipe](../RECIPE.md)) and have at least one coding agent installed. This walks from an empty window to a report from a session.

## What you see first

- Left: **Herdr** and a search button, then the tabs **Worlds** and **Status** with a **+**. With nothing running the list says **No sessions**. Agents you already have running show under **Other**.
- Middle: your current terminal, with session tabs above. With nothing open at all it says **Every agent, in one window**, with a **New session** button.
- Right edge: Files, Changes, then Tasks, Ideas, Git, History, Settings.
- Bottom: machine, branch, usage limits, ports, disk.

Words used here: a **world** is an area of work (a job, a product, a hobby), a **project** is one folder in it, a **session** is one agent's conversation.

## Create a world, a project and an agent

1. Press the **New session** button in the middle, **⌘N**, or the **+** beside Status. The window **New session** opens. With no projects yet, it is already set to **New project**.
2. **Session name:** what the work is about.
3. **Project name:** for example `site`.
4. **World:** type the new world's name.
5. **Folder:** filled in from the project name. Press **Change…** to pick an existing folder. A folder that does not exist is created with a git repository.
6. Optional, under **Advanced:** the agent (one that is installed is preselected), a **First message**, the model and **Permissions**. **Ask is preselected** for Claude Code and Codex: the agent asks before running commands or changing files. Other agents have no Permissions row: Claude Code and Codex are started in their asking mode and Antigravity asks by its own rules. **OpenCode and Pi do not ask**: Pi has no such mode; OpenCode asks only if you tell it to in `~/.config/opencode/opencode.json` (`{"permission": {"edit": "ask", "bash": "ask"}}`, then `opencode service restart`). Choose **Full access** to stop the questions for this session, or set it for every new agent in Settings → General → **New agents**.
7. Press **Create session**.

When an agent asks, the sidebar shows it waiting. For Claude Code the question also appears in **Chat**, with buttons to answer it; for other agents Chat shows **Needs you · Open terminal**, and you answer there.

The agent starts in a new tab. The sidebar now shows your world, the project and the session.

### The first time an agent starts

An agent you have never used asks its own questions before it listens. They appear in the **Terminal** view; answer them there with the arrow keys and **Enter**. Until then **Chat** has nothing to show; it says so and offers **Open terminal**.

Claude Code, on a computer where it has never run, asks in this order:

1. **Choose the text style.** Keep **Auto (match terminal)** and press **Enter**.
2. **Select login method.** Pick **Claude account with subscription** or **Anthropic Console account** (or a third-party platform), then finish signing in in the browser. If it shows a notice after that, read it and press **Enter**.
3. **Trust this folder?** (it may say **repository**) The arrow starts on **No, exit**: press **↓** once to reach **Yes, I trust this …**, then **Enter**. If you chose No, the agent quits; type `claude` in the terminal to start it again.

After you have signed in once, only the trust question returns, once for each new folder. Codex, OpenCode, Pi and Antigravity have their own first-run questions: answer them in the terminal the same way.

For more sessions, press **⌘N** again and pick the project, or **⌘T** to start one at once in the current project.

## Write in the chat

1. Press **⌘J**, or **Chat** in the header above the terminal.
2. Type in **Write a message…** and press **Enter**.
3. **⌘J** takes you back to the terminal. When the chat says **Needs you · Open terminal**, the agent is asking something there.

In the sidebar the session's mark turns yellow while it works, red when it waits for you, green when it is done. **⌘E** jumps to the next session that waits. The **Status** tab sorts them under **Decide**, **Done**, **Working** and **Free**.

## Start a coordinator

A coordinator is an agent that looks after one world: it starts sessions, receives their reports and asks you what it cannot decide. It needs the agent commands on your `PATH` (`scripts/install.sh` links them into `~/.local/bin`).

1. In the **Worlds** tab, point at your world's name and press the **Coordinator** button that appears beside it (or right-click the world and choose **Coordinator**).
2. A new space named after your world opens with the coordinator in chat view. With **Ask**, a Claude Code coordinator still does its ordinary work without questions: Patchbay's own commands, reading terminals, writing to sessions through Patchbay, reading the files and git history of its world's projects (of `git diff`, only the forms that name no path), and writing in its own folder. It asks for everything else, and always for secrets, push and delete. The list is written only into the coordinator's folder (`.claude/settings.json`), never into your own settings; it works once you accept that folder's trust question. It cannot edit that list itself. Typing into a terminal past Patchbay (`hc send`, `hc keys`) is forbidden to Claude Code, OpenCode and Codex coordinators with full access too, by files in the same folder (Codex follows them only when it trusts the folder); with other agents only the coordinator's rules say so. It guards against mistakes and is not a security boundary: a command wrapped in a script gets past it. The sessions it starts ask as usual, and a coordinator running another agent asks by that agent's own rules.
3. Its mark now stands beside the world's name; click it to come back.
4. To run it on another agent, choose the agent in Settings → **Coordinator**, then right-click the world (or the coordinator's mark) and choose **Restart on the chosen agent**. Its notebook stays.

## Get a session's report

1. Write to the coordinator, for example: *Start a session in the project site. Ask it to list what is in the folder and report back.*
2. The new session appears under the project. You can open it and watch.
3. When it finishes, it runs `patchbay-report`, and its report arrives in the coordinator's chat as a card marked **Finished** (or **Stuck**). The coordinator then tells you the outcome.

If the coordinator says the command `patchbay-start` is not found, the commands are not linked: see step 6 under *Built from* in the recipe. If starting is refused, look at Settings → **Starting sessions** (**⌘,**).

## Next

- **⌘,** Settings: more worlds and projects, their colours and pictures, language, trackers.
- **⌘⇧K** tasks. For GitHub, sign in with `gh auth login`; for Jira (Server or Data Center) or GitLab, add the address and a token under Settings → Trackers.
- **⌘⇧F** search everything.
