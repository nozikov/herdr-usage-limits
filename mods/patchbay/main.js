import { View } from "gpui-kit";
import { props } from "herdr";
import { closeView } from "./roles/close.js";
import { commonMethods } from "./roles/common.js";
import { menuCopyMethods } from "./roles/menu.js";
import { brandMethods } from "./roles/brand.js";
import { startMethods } from "./roles/start.js";
import { finishMethods } from "./roles/finish.js";
import { parkAskMethods } from "./roles/park-ask.js";
import { secretAsksMethods } from "./roles/secret-asks.js";
import { sessionSettingsMethods } from "./roles/session-settings.js";
import { worktreeListMethods } from "./roles/worktree-list.js";
import { childMethods } from "./roles/child.js";
import { tasksWindowMethods } from "./roles/tasks-window.js";
import { newWindowMethods } from "./roles/new-window.js";
import { newCreateMethods } from "./roles/new-create.js";
import { newProjectMethods } from "./roles/new-project.js";
import { settingsMethods } from "./roles/settings.js";
import { ideasWindowMethods } from "./roles/ideas-window.js";
import { ideasEditMethods } from "./roles/ideas-edit.js";
import { ideasPickMethods } from "./roles/ideas-pick.js";
import { ideasUndoMethods } from "./roles/ideas-undo.js";
import { ideasViewMethods } from "./roles/ideas-view.js";
import { ideasInboxMethods } from "./roles/ideas-inbox.js";
import { ideasAskMethods } from "./roles/ideas-ask.js";
import { historyWindowMethods } from "./roles/history-window.js";
import { findMethods } from "./roles/find.js";
import { keysMethods } from "./roles/keys.js";
import { visitsMethods } from "./roles/visits.js";
import { keysOpenMethods } from "./roles/keys-open.js";
import { gitStartMethods } from "./roles/git-start.js";
import { gitWindowMethods } from "./roles/git-window.js";
import { historyStartMethods } from "./roles/history-start.js";
import { tasksRefreshMethods } from "./roles/tasks-refresh.js";
import { tasksEpicMethods } from "./roles/tasks-epic.js";
import { tasksAddMethods } from "./roles/tasks-add.js";
import { tasksRenameMethods } from "./roles/tasks-rename.js";
import { tasksPaneMethods } from "./roles/tasks-pane.js";
import { tasksSessionsMethods } from "./roles/tasks-sessions.js";
import { viewMethods } from "./roles/view-switch.js";
import { narrowMethods } from "./roles/narrow.js";
import { sideMethods } from "./roles/side-branch.js";
import { sideTickMethods } from "./roles/side-tick.js";
import { logMethods } from "./roles/logs.js";
import { logReadMethods } from "./roles/log-reads.js";
import { firstMethods } from "./roles/first-send.js";
import { liveMethods } from "./roles/live.js";
import { sidebarInitMethods } from "./roles/sidebar.js";
import { sidebarStartMethods } from "./roles/sidebar-start.js";
import { recordMethods } from "./roles/records.js";
import { launchMethods } from "./roles/launch.js";
import { sessionMenuMethods } from "./roles/session-menu.js";
import { cleanSlateMethods } from "./roles/clean-slate.js";
import { cleanSlateAutoMethods } from "./roles/clean-slate-auto.js";
import { coordinatorMethods } from "./roles/coordinator.js";
import { leadMethods } from "./roles/lead.js";
import { agentAsksMethods } from "./roles/agent-asks.js";
import { agentStartMethods } from "./roles/agent-start.js";
import { agentReportMethods } from "./roles/agent-report.js";
import { ownerAsksMethods } from "./roles/owner-asks.js";
import { ownerVerdictsMethods } from "./roles/owner-verdicts.js";
import { ownerAnswersMethods } from "./roles/owner-answers.js";
import { asksOpenMethods } from "./roles/asks-open.js";
import { agentCloseMethods } from "./roles/agent-close.js";
import { agentWakeMethods } from "./roles/agent-wake.js";
import { agentTellMethods } from "./roles/agent-tell.js";
import { agentUnblockMethods } from "./roles/agent-unblock.js";
import { startQueueMethods } from "./roles/start-queue.js";
import { queueStartMethods } from "./roles/queue-start.js";
import { queueFollowMethods } from "./roles/queue-follow.js";
import { queueWakeMethods } from "./roles/queue-wake.js";
import { sessionActsMethods } from "./roles/session-acts.js";
import { parkedResumeMethods } from "./roles/parked-resume.js";
import { sleepMethods } from "./roles/sleep.js";
import { updateMethods } from "./roles/update.js";
import { stoppedMethods } from "./roles/stopped.js";
import { renameDragMethods } from "./roles/rename-drag.js";
import { sidebarRenderMethods } from "./roles/sidebar-render.js";
import { peekMethods } from "./roles/peek.js";
import { stillView } from "./ui/signal.js";

const INIT_OF_ROLE = new Map([["keys", "initKeys"], ["new", "initNew"], ["menu", "initMenu"], ["settings", "initSettings"],
  ["tasks", "initTasksWindow"], ["brand", "initBrand"], ["ideas", "initIdeasWindow"], ["finish", "initFinish"],
  ["worktrees", "initWorktrees"], ["child", "initChild"], ["git", "initGitWindow"], ["history", "initHistoryWindow"], ["park", "initPark"], ["sessionSettings", "initSessionSettings"], ["secretAsk", "initSecretAsk"], ["find", "initFind"], ["peek", "initPeek"], ["start", "initStart"]]);
const RENDER_OF_ROLE = new Map([["keys", "renderKeys"], ["new", "renderNew"], ["menu", "renderMenu"], ["settings", "renderSettings"],
  ["tasks", "renderTasks"], ["brand", "renderBrand"], ["ideas", "renderIdeas"], ["finish", "renderFinish"],
  ["worktrees", "renderWorktrees"], ["child", "renderChild"], ["git", "renderGit"], ["history", "renderHistory"], ["park", "renderPark"], ["sessionSettings", "renderSessionSettings"], ["secretAsk", "renderSecretAsk"], ["find", "renderFind"], ["peek", "renderPeek"], ["start", "renderStart"]]);

class Patchbay extends View {
  init(_props, cx) {
    this.role = props()?.role ?? "sidebar";
    this[INIT_OF_ROLE.get(this.role) ?? "initSidebar"](cx);
  }

  render() {
    return this[RENDER_OF_ROLE.get(this.role) ?? "renderSidebar"]();
  }

  close() {
    closeView(this);
  }
}

export function mixIn(Cls, ...parts) {
  for (const part of parts) {
    for (const key of Object.keys(part)) {
      if (Object.hasOwn(Cls.prototype, key)) throw new Error(`mixIn: ${key} twice`);
      Object.defineProperty(Cls.prototype, key, { value: part[key], writable: true, configurable: true, enumerable: false });
    }
  }
}

mixIn(Patchbay, commonMethods, menuCopyMethods, brandMethods, startMethods, finishMethods, parkAskMethods, secretAsksMethods, sessionSettingsMethods, worktreeListMethods, childMethods,
  tasksWindowMethods, newWindowMethods, newCreateMethods, newProjectMethods, settingsMethods, ideasWindowMethods, ideasEditMethods, ideasPickMethods, ideasUndoMethods, ideasViewMethods, ideasInboxMethods, ideasAskMethods, historyWindowMethods, findMethods,
  gitStartMethods, gitWindowMethods, keysMethods, visitsMethods, keysOpenMethods, historyStartMethods, tasksRefreshMethods, tasksEpicMethods, tasksAddMethods, tasksRenameMethods, tasksPaneMethods, tasksSessionsMethods, viewMethods, narrowMethods, sideMethods, sideTickMethods,
  logMethods, logReadMethods, firstMethods, liveMethods, sidebarInitMethods, sidebarStartMethods, recordMethods, launchMethods,
  sessionMenuMethods, cleanSlateMethods, cleanSlateAutoMethods, coordinatorMethods, leadMethods, agentAsksMethods, agentStartMethods, agentReportMethods, agentCloseMethods, agentUnblockMethods, agentTellMethods, agentWakeMethods, ownerAsksMethods, ownerVerdictsMethods, ownerAnswersMethods, asksOpenMethods, parkedResumeMethods, sessionActsMethods, startQueueMethods, queueStartMethods, queueFollowMethods, queueWakeMethods, sleepMethods, updateMethods, stoppedMethods, renameDragMethods, sidebarRenderMethods, peekMethods);

export default stillView(Patchbay);
