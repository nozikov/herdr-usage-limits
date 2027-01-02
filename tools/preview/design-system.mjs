import { compactMasks } from "./card-masks.mjs";
import { IDEAS_CARDS } from "./ideas-cards.mjs";
import { FIRST_SCENE_CARDS } from "./sidebar-cards.mjs";
process.env.PREVIEW_THEME = "vars";
await import("./hooks.mjs");
const { mkdirSync, writeFileSync, copyFileSync } = await import("node:fs");
const { resolve, join } = await import("node:path");
const { toHtml, REPO, LINE_HEIGHT } = await import("./dom-stub.mjs");
const { scenes } = await import("./scenes.mjs");
const { tokens } = await import(resolve(REPO, "mods/patchbay/lib/tokens.js"));
const { HUES } = await import(resolve(REPO, "mods/patchbay/lib/config.js"));

const out = process.argv[2];
if (!out) { console.error("usage: node tools/preview/design-system.mjs <output folder>"); process.exit(2); }
const ROOT = join(resolve(out), "project");
const put = (path, text) => { const f = join(ROOT, path); mkdirSync(resolve(f, ".."), { recursive: true }); writeFileSync(f, text); };

const T = { neutral: tokens(false, "normal", "neutral"), light: tokens(false, "normal", "warm"), dark: tokens(true) };
const per = (f) => Object.fromEntries(Object.entries(T).map(([id, tk]) => [id, f(tk)]));
const USAGE = {
  canvas: "Фон окна под блоками.", panel: "Рабочие блоки и окна.", block: "Заливка блока списка: как panel в светлых темах, светлее side в тёмной.", blockQuiet: "Тихий текст на block: слова агента и давность в «Статусе»; в светлых темах как fg3, в тёмной светлее.", side: "Боковая панель и полоса вкладок.",
  line: "Рамки блоков и окон, разделители.", lineSoft: "Мягкие разделители (строки настроек).",
  raise: "Наведение, заливка полей и обычных кнопок, пузырь пользователя в чате.",
  fg: "Основной текст на canvas, panel, block, side.", fg2: "Вторичный текст, невыбранные фишки; на panel, side, raise.",
  fg3: "Тихие пометки, невыбранные вкладки, значки; на panel и side.",
  acc: "Подчёркивание активной вкладки, рамка фокуса, галочка. Не для заливки кнопок.",
  btn: "Заливка главной кнопки, текст на ней accFg.", accFg: "Текст на btn и на акценте.",
  sel: "Выбранная строка и выбранная фишка; текст на ней fg.",
  wait: "Статус «ждёт»: огонёк, время и текст ждущей строки. Никогда не подменяется акцентом.",
  run: "Статус «работает»: значок на подложке или точка с дугой.", done: "Статус «готово»: пустое кольцо.",
  unread: "Пометка непрочитанного: синяя точка во всех темах. Не подменяется акцентом.",
  star: "Горящая звезда: сессия, которую владелец ведёт сам. Только у звезды, ничего другого этим цветом не красить.",
};
const color = [
  ...Object.keys(USAGE).map((name) => ({ name, value: per((tk) => tk.color[name]), usage: USAGE[name] })),
  { name: "tint-wait", value: per((tk) => tk.tint.wait), usage: "Подложка строки ждущего агента и блоков «внимание» (wait, около 14 %)." },
  { name: "tint-run", value: per((tk) => tk.tint.run), usage: "Подложка предупреждения (run, около 14 %)." },
  { name: "tint-pad", value: per((tk) => tk.tint.pad), usage: "Подложка под значком работающего агента: run, около 14 % в тёмной теме и около 30 % в светлых." },
  { name: "tint-found", value: per((tk) => tk.tint.found), usage: "Найденное поиском в чате: run, около 30 %." },
  { name: "tint-found-now", value: per((tk) => tk.tint.foundNow), usage: "Текущее из найденного поиском в чате: run, около 60 %." },
  { name: "tint-ring-wait", value: per((tk) => tk.tint.ringWait), usage: "Ободок картинки координатора, который ждёт вас: ярче wait, чтобы состояния не путались." },
  { name: "tint-ring-done", value: per((tk) => tk.tint.ringDone), usage: "Ободок картинки координатора, который закончил, а вы ещё не читали: ярче done." },
  { name: "tint-diff-mod", value: per((tk) => tk.tint.diffMod), usage: "Изменённая строка в сравнении окна Git: unread, около 30 %." },
  { name: "tint-diff-add", value: per((tk) => tk.tint.diffAdd), usage: "Добавленная строка в сравнении окна Git: done, около 30 %." },
  { name: "tint-diff-gone", value: per((tk) => tk.tint.diffGone), usage: "Удалённая строка в сравнении окна Git: fg3, около 30 %." },
  { name: "tint-diff-mod-word", value: per((tk) => tk.tint.diffModWord), usage: "Отличающаяся часть изменённой строки: unread, около 45 %." },
  { name: "tint-diff-add-word", value: per((tk) => tk.tint.diffAddWord), usage: "Добавленная часть строки: done, около 45 %." },
  ...HUES.map((h) => ({ name: `ch-${h}`, value: per((tk) => tk.channel(h)), usage: `Канал мира, оттенок ${h}: квадратик мира, подчёркивание его вкладки.` })),
];
const sz = T.neutral.size, compact = tokens(false, "compact", "neutral").size;
const px = (n) => `${n}px`;
const tokensJson = {
  name: "Patchbay", version: 1,
  color: { themes: [{ id: "neutral", name: "Светлая нейтральная" }, { id: "light", name: "Светлая тёплая" }, { id: "dark", name: "Тёмная" }], tokens: color },
  type: {
    fonts: [["400", "Inter-Regular.ttf"], ["500", "Inter-Medium.ttf"], ["600", "Inter-SemiBold.ttf"]]
      .map(([weight, file]) => ({ family: "Inter", file: `fonts/${file}`, weight })),
    families: { sans: "\"Inter\", -apple-system, sans-serif", mono: "\"JetBrains Mono\", Menlo, monospace" },
    groups: [
      { name: "Интерфейс", family: "sans", styles: [
        { name: "window-title", fontSize: "14px", lineHeight: LINE_HEIGHT, fontWeight: 600, usage: "Заголовок окна, заголовок группы (groupHead), раздел настроек." },
        { name: "row-name", fontSize: "13px", lineHeight: LINE_HEIGHT, fontWeight: 500, usage: "Имя сессии в строке; основной текст окон." },
        { name: "row-name-strong", fontSize: "13px", lineHeight: LINE_HEIGHT, fontWeight: 600, usage: "Имя проекта, имя открытой сессии, активная вкладка вида." },
        { name: "world-name", fontSize: "13px", lineHeight: LINE_HEIGHT, fontWeight: 600, usage: "Название мира: fg у раскрытого, fg2 у свёрнутого." },
        { name: "control", fontSize: "12px", lineHeight: LINE_HEIGHT, fontWeight: 500, usage: "Кнопки, фишки, поля, подписи полей, вторая линия строки статуса." },
        { name: "meta", fontSize: "11px", lineHeight: LINE_HEIGHT, fontWeight: 400, usage: "Тихие пометки справа: давность, счётчики, проект (fg3)." }] },
      { name: "Моноширинный", family: "mono", styles: [
        { name: "mono", fontSize: "12px", lineHeight: LINE_HEIGHT, fontWeight: 400, usage: "Команды, пути, имена веток, ключи задач." },
        { name: "mono-count", fontSize: "11px", lineHeight: LINE_HEIGHT, fontWeight: 600, usage: "Числа в заголовках групп и на вкладках видов." }] },
    ],
  },
  spacing: { tokens: [
    { name: "grid", value: "4px", usage: "Шаг сетки: все отступы кратны 4." },
    { name: "gap", value: "8px", usage: "Между частями строки; внутренний отступ строки по бокам." },
    { name: "row-inset", value: "6px", usage: "Отступ строки от края боковой панели." },
    { name: "window-pad", value: "16px", usage: "Поля окна: шапка, тело, подвал." },
    { name: "row", value: px(sz.row), usage: `Строка в одну линию; в плотности «Плотная» ${compact.row}.` },
    { name: "row2", value: px(sz.row2), usage: `Строка в две линии (20 + 16); в «Плотной» ${compact.row2}.` },
    { name: "dense", value: px(sz.dense), usage: "Строка выпадающего списка, плашка папки, кнопка панели." },
    { name: "control-h", value: "28px", usage: "Высота кнопки, поля и выпадающего списка." },
    { name: "head", value: px(sz.head), usage: "Шапка вида, полоса вкладок." },
    { name: "icon", value: px(sz.icon), usage: "Значок и ячейка под огонёк слева в строке." },
    { name: "led", value: px(sz.led), usage: "Огонёк статуса и квадратик мира." },
    { name: "sidebar", value: px(sz.sidebar), usage: "Ширина боковой панели." }] },
  radius: { tokens: [
    { name: "r", value: px(sz.r), usage: "Строка, поле, кнопка." },
    { name: "rBox", value: px(sz.rBox), usage: "Рабочий блок и окно." },
    { name: "r-chip", value: "7px", usage: "Фишка выбора (segmented)." },
    { name: "r-mark", value: "2px", usage: "Квадратик мира." }] },
  meta: { source: "code", repo: "herdr-patchbay", paths: { tokens: ["mods/patchbay/lib/tokens.js"], docs: ["docs/design-system.md"] } },
};
put("tokens.json", JSON.stringify(tokensJson, null, 1));
for (const f of ["Inter-Regular.ttf", "Inter-Medium.ttf", "Inter-SemiBold.ttf"]) {
  mkdirSync(join(ROOT, "fonts"), { recursive: true });
  copyFileSync(resolve(REPO, "mods/patchbay/fonts", f), join(ROOT, "fonts", f));
}

const { readFileSync, readdirSync } = await import("node:fs");
const HAND_WRITTEN = resolve(REPO, "tools/preview/design-system");
put("README.md", readFileSync(join(HAND_WRITTEN, "README.md"), "utf8"));
put("rules.md", readFileSync(resolve(REPO, "docs/design-system.md"), "utf8").replace(/^# .*$/m, "# Подробные правила"));
const COVER_HEIGHT = 288;
put("components/Cover/preview.html", `<!-- @dsCard height=${COVER_HEIGHT} -->\n${readFileSync(join(HAND_WRITTEN, "cover.html"), "utf8")}`);
put("assets/Icons/README.md", readFileSync(join(HAND_WRITTEN, "icons.md"), "utf8"));
const ICON_OUT = join(ROOT, "assets/Icons");
const ICONS = resolve(REPO, "mods/patchbay/icons"), CHAT_ICONS = resolve(REPO, "mods/patchbay-chat/icons"), PORTS_ICONS = resolve(REPO, "mods/patchbay-ports/icons"), NOTICES_ICONS = resolve(REPO, "mods/patchbay-notices/icons"), DISK_ICONS = resolve(REPO, "mods/patchbay-disk/icons"), CODE_ICONS = resolve(REPO, "mods/patchbay-code/icons");
const svgsIn = (dir) => readdirSync(dir).filter((x) => x.endsWith(".svg"));
for (const f of svgsIn(ICONS)) copyFileSync(join(ICONS, f), join(ICON_OUT, f));
const sidebarIcons = new Set(svgsIn(ICONS));
const sameAsSidebarIcon = (f) => sidebarIcons.has(f) && readFileSync(join(CHAT_ICONS, f)).equals(readFileSync(join(ICONS, f)));
for (const f of svgsIn(CHAT_ICONS)) if (!sameAsSidebarIcon(f)) copyFileSync(join(CHAT_ICONS, f), join(ICON_OUT, `chat-${f}`));
for (const dir of [PORTS_ICONS, NOTICES_ICONS, DISK_ICONS, CODE_ICONS]) for (const f of svgsIn(dir)) if (!sidebarIcons.has(f)) copyFileSync(join(dir, f), join(ICON_OUT, f));

put("components/bundle.css", `.pb-stage{margin:0;padding:16px;background:var(--canvas);display:flex;flex-direction:column;gap:16px;align-items:flex-start}
.pb{position:relative;overflow:hidden;display:flex;flex-direction:column;flex:none;border-radius:10px;border:1px solid var(--line);
font-family:"Inter",-apple-system,sans-serif;font-size:13px;white-space:pre-wrap;line-height:${LINE_HEIGHT};color:var(--fg);
-webkit-font-smoothing:antialiased;font-synthesis:none;text-align:left}
.pb>.n{flex:none}
.pb .n{box-sizing:border-box;border:0 solid transparent;display:block;margin:0;padding:0;min-width:auto}
.pb .t{display:block}
.pb .ph{opacity:.5}
.pb .md{white-space:normal}
.pb .md .mdp,.pb .md .mdl,.pb .md .mdh,.pb .md .mdpre,.pb .md .mdt,.pb .md .mdq{margin:0 0 8px 0}
.pb .md>:last-child{margin-bottom:0}
.pb .md .mdl{padding-left:28px}
.pb .md .mdh{font-size:1.15em;font-weight:600}
.pb .md code.mdc{font-family:"JetBrains Mono",Menlo,monospace;font-size:.9em;padding:0 3px;border-radius:3px;background:rgba(127,127,127,.18)}
.pb .md .mdpre,.pb .k-editor .mdpre{font-family:"JetBrains Mono",Menlo,monospace;font-size:12px;line-height:1.5;padding:8px 10px;border-radius:6px;background:rgba(127,127,127,.12);white-space:pre-wrap}
.pb .md .mdt{border-collapse:collapse}.pb .md .mdt td,.pb .md .mdt th{border:1px solid rgba(127,127,127,.35);padding:2px 6px;text-align:left}
.pb .md .mdq{border-left:3px solid rgba(127,127,127,.4);padding-left:8px;opacity:.85}
.pb .md .mda{color:inherit;text-decoration:underline}
.pb-note{font:12px/1.4 "Inter",-apple-system,sans-serif;color:var(--fg3);max-width:560px;white-space:normal}
`);

const SIDEBAR = "Боковая панель", WINDOWS = "Окна и меню", BOARDS = "Доска задач";
const ABOUT_OF_FIRST_SCENE = null;
const CARDS = [
  ["GitLog", BOARDS, ["git-log", "git-log_filter"], ABOUT_OF_FIRST_SCENE],
  ["GitLogDiff", BOARDS, ["git-log_diff", "git-log_unified", "git-log_binary"], ABOUT_OF_FIRST_SCENE],
  ["GitLocalChanges", BOARDS, ["git-log_local"], ABOUT_OF_FIRST_SCENE],
  ["GitDiffFileMenu", BOARDS, ["git-log_filemenu"], ABOUT_OF_FIRST_SCENE],
  ["GitPaths", BOARDS, ["git-paths_menu", "git-paths_text", "git-paths_tree"], ABOUT_OF_FIRST_SCENE],
  ["GitLogStates", BOARDS, ["git-log_loading", "git-log_empty", "git-log_norepo", "git-log_failed"], ABOUT_OF_FIRST_SCENE],
  ["Start", WINDOWS, ["start"], ABOUT_OF_FIRST_SCENE], ["AgentSessions", SIDEBAR, ["sidebar-worlds_agents", "sidebar-status_agents", "tabs-bar_agents", "pane-header-agent_working", "pane-header-agent_blocked", "pane-header-agent_done", "pane-header-agent_idle", "search-agents", "rail-agents", "tasks-card_agents", "worktree-list_agents"], "Любой агент — сессия; значок агента — огонёк статуса."],
  ["Signal", "Блоки", ["block-signal"], "Огонёк статуса сессии — значок её агента: работает (значок подпрыгивает на подложке `tint-pad`), ждёт, готово, тихий. Там, где агента нет, — точка. Вызов `signal(state, tk, glyph)`"],
  ["Tile", "Блоки", ["block-tile"], "Плитка агента: значок агента на квадрате `tile` 28 с радиусом `tileR` 7, залитом по статусу (`tint.wait`, `tint.pad`, `tint.halo(done)`, `raise`). В строках «Статуса» и в свёрнутой панели. Вызов `tile(state, tk, glyph)`"],
  ["Button", "Блоки", ["block-button"], "Кнопка: главная (заливка `btn`), обычная (`raise`), призрачная, выключенная. Высота 28, радиус `r`. В окне одна главная кнопка."],
  ["Segmented", "Блоки", ["block-segmented"], "Выбор одного из нескольких значений фишками: выбранная на `sel`, остальные на `raise`. Высота 26, радиус 7."],
  ["ViewTabs", "Блоки", ["block-viewtabs", "block-viewtabs_rename"], "Переключатель видов: текстовые вкладки, активная подчёркнута `acc`. Вкладку можно сделать закрываемой: под указателем у неё крестик, место под него держится всегда. Вкладку можно переименовать на месте: имя становится полем `nameField`. Единственный переключатель видов в системе."],
  ["GroupHead", "Блоки", ["block-grouphead"], "Заголовок группы: 14/600, число моноширинным цветом статуса, справа тихая пометка."],
  ["ListBlock", "Блоки", ["block-listblock"], "Блок списка: одна заливка `block` (у «Решить» `tint.wait`), углы `rBox`, строки `row2`, между ними линия на вертикали имён."],
  ["WorldMark", "Блоки", ["block-worldmark"], "Знак мира: квадратик 8 px цвета канала или картинка мира 16 px (карточка WorldPictures). Мир отличается от статуса формой: квадрат против круга."],
  ["Field", "Блоки", ["block-field"], "Поле ввода: залитое `raise`, без рамки; в фокусе рамка 1 px `acc`. Поле без ввода выглядит так же."],
  ["Select", "Блоки", ["block-select"], "Выпадающий список и выключатель. Открытый список лежит слоем под полем поверх строк ниже и не раздвигает их: блок с рамкой `line`, строки высотой `dense`. Закрывает его выбор, второй щелчок по полю или щелчок мимо."],
  ["SidebarWorlds", SIDEBAR, ["sidebar-worlds"], "Вид «Миры»: мир → проект → сессии. Строки высотой `row`, знак слева говорит, что это за строка; у сессии в worktree значок ветки."],
  ["SidebarStatus", SIDEBAR, ["sidebar-status", "sidebar-status_by-project", "sidebar-status_by-project-unfolded"], "Вид «Статус»: группы «Решить», «Готово», «Работают», «Свободны»; открытая вами сессия стоит на месте, пока вы не перейдёте в другую. «По проектам» — пункт в списке миров (карточка WorldFilter), вид (блок на проект, «ждёт N»; в блоке ждущие на `tint-wait`, непрочитанные и работающие, свободные свёрнуты в последнюю строку «› Свободны N», клик раскрывает их под ней). У строки шеврон: раскрытая показывает весь последний ответ, «работает N мин» и «Открыть». Группа — один блок `ListBlock` со строками `row2` и линией между ними; блок «Решить» на подложке `tint-wait`, у закончившей и не открытой сессии жирное имя и точка; на второй линии проект на плашке цвета канала его мира (у «Другого» нейтральной `raise`), затем слова агента (`blockQuiet`)."],
  ["WaitsYouCount", SIDEBAR, ["waits-you-count_worlds", "waits-you-count_status", "waits-you-count_rail"], ABOUT_OF_FIRST_SCENE],
  ["Coordinator", SIDEBAR, ["sidebar-worlds_coordinator", "sidebar-worlds_coordinator-start", "sidebar-worlds_coordinator-pinned", "sidebar-worlds_coordinator-card", "sidebar-status_coordinator", "sidebar-status_coordinator-by-project"], ABOUT_OF_FIRST_SCENE],
  ["HoverCard", SIDEBAR, ["peek-card_done", "peek-card_children"], ABOUT_OF_FIRST_SCENE],
  ["FreeDays", SIDEBAR, ["sidebar-status_free-days-folded", "sidebar-status_free-days-open"], "«Свободны» в виде «По статусу» по дням последней активности: «Сегодня», «Вчера», даты последней недели («9 ноя»), «Старше»; дни без сессий не показываются, а если все свободные за один день, подписей нет. Подпись дня — строка `row` в колонке имён: слово 13/500 `fg3` (под указателем `fg2`) и шеврон `fg3` сразу после него; под раскрытым днём свой `ListBlock`. Сначала раскрыт только «Сегодня»; раскрытые и свёрнутые дни запоминаются и между перезапусками. Открытая сейчас сессия видна и под свёрнутым днём. Вид «По проектам» дней не делит."],
  ["SidebarRename", SIDEBAR, ["sidebar-worlds_rename-project"], "Переименование в строке: на месте имени поле с рамкой `acc`."],
  ["SidebarDrag", SIDEBAR, ["sidebar-worlds_drag-project"], "Перетаскивание проекта: строка с непрозрачностью 0,45, место вставки — линия `acc` 2 px."],
  ["FoldedDot", SIDEBAR, ["sidebar-worlds_folded-dot", "sidebar-worlds_folded-dot-projects"], ABOUT_OF_FIRST_SCENE],
  ["TaskGroups", SIDEBAR, ["sidebar-worlds_task-groups", "sidebar-worlds_task-groups-waiting"], ABOUT_OF_FIRST_SCENE],
  ["SidebarRail", SIDEBAR, ["sidebar-rail_quiet", "sidebar-rail_waiting", "sidebar-rail_many", "sidebar-rail_mac", "sidebar-rail_free"], ABOUT_OF_FIRST_SCENE],
  ["SidebarFolded", SIDEBAR, ["sidebar-worlds_folded-worktrees"], "Свёрнутый проект: значок ветки с числом сессий в worktree и сводка статусов."],
  ["RowMore", SIDEBAR, ["sidebar-worlds_more-session", "sidebar-worlds_more-worktree", "sidebar-worlds_more-project", "sidebar-worlds_more-world", "sidebar-worlds_more-shell", "sidebar-status_more"],
    "Кнопка «ещё» у строки под указателем: три точки открывают то же меню, что правый клик. Встаёт на место давности (сессия), перед «+» (проект), перед шевроном (мир), справа от имени (терминал без агента), так что в строке ничего не сдвигается."],
  ["SessionChildren", SIDEBAR, ["sidebar-worlds_children-folded", "sidebar-worlds_children-open", "sidebar-worlds_children-hover", "sidebar-worlds_children-more"],
    "Агенты, которых запустила сессия: справа от имени шеврон и их число, клик разворачивает их строки под сессией (по умолчанию свёрнуто, сессию клик не открывает). Строка агента: огонёк, имя `fg2`, справа программа терминала или «субагент»; у терминала под указателем три точки. Больше восьми — тихая строка «ещё N»."],
  ["SessionBeside", SIDEBAR, ["sidebar-worlds_beside", "sidebar-worlds_beside-folded"],
    "Агент рядом (Codex, OpenCode в правой панели вкладки сессии): строка под сессией, огонёк — значок агента, справа «рядом»; раскрыта один раз при появлении. Открывает его сам агент сессии командой `patchbay-beside`; в меню сессии пункта нет."],
  ["EpicGroup", SIDEBAR, ["sidebar-worlds_epic-group"], "Группа эпика в «Мирах»: сессии задач закреплённого эпика стоят в своём проекте под строкой группы задачи, только вместо ключа задачи ключ эпика (`#N` цветом канала мира, моноширинный; `repo#N`, если эпик в другом репозитории), а после ключа его название. Собирается даже для одной сессии; в «Задаче» сессии остаётся номер задачи, Patchbay знает эпик из трекера."],
  ["Pinned", SIDEBAR, ["sidebar-worlds_pinned", "sidebar-worlds_pinned-more", "menu-session_pin", "menu-session_unpin"],
    "Закреплённые сессии: раздел наверху вида «Миры». Сессия стоит только в нём, справа вместо давности имя её проекта; в меню сессии первой группой «Закрепить» или «Открепить»."],
  ["ParkedMark", SIDEBAR, ["sidebar-worlds_parked", "sidebar-status_parked", "tasks-board_parked"], ABOUT_OF_FIRST_SCENE],
  ["RowMenu", WINDOWS, ["menu-session", "menu-world", "menu-project", "menu-shell"], "Меню строки по правому клику: ширина 232, строки высотой `row` со значком слева; группы пунктов разделены линией `lineSoft`; в первой группе «Закрепить», «Пометить непрочитанной» или «Пометить прочитанной» и «Заблокировать» или «Разблокировать»; у строки с подменю шеврон."],
  ["ParkedMenu", WINDOWS, ["menu-session_park", "menu-session_unpark", "park-ask"], ABOUT_OF_FIRST_SCENE],
  ["SecretAsk", WINDOWS, ["secret-ask", "secret-ask_changed", "secret-ask_long", "secret-ask_general"], ABOUT_OF_FIRST_SCENE],
  ["SessionSettings", WINDOWS, ["session-settings_menu", "session-settings_guessed", "session-settings_changed", "session-settings_empty", "session-settings_project", "session-settings_coordinator"], ABOUT_OF_FIRST_SCENE],
  ["MoveMenu", WINDOWS, ["menu-move"], "Список «Перенести в проект» открывается на месте меню: наверху строка «назад» с названием пункта, под линией мир заголовком, проекты под ним, текущий с галочкой."],
  ["NewSession", WINDOWS, ["new-default", "new-project-list_long", "new-project-list_found", "new-project-list_none", "new-session_resume"], "Окно «Новая сессия» — образец любого окна: шапка 48 с заголовком 14/600 и крестиком, тело с полями 16 и шагом 12, подвал с рамкой сверху, тихой строкой слева и кнопками справа. Список проектов — с поиском сверху, «Новым проектом» под ним и прокруткой; как все списки окна, он лежит слоем под полем, не раздвигает окно и свисает ниже его края. Открытое из «Истории» кнопкой «В worktree…», оно продолжает найденный разговор: поля заполнены, «Агента» и «Первого сообщения» нет."],
  ["NewProject", WINDOWS, ["menu-world", "new-create_list", "new-create", "new-create_worlds", "new-create_new-world", "new-create_existing", "new-create_folder-taken", "new-nogit"],
    "Новый проект прямо из «Новой сессии»: последний пункт списка проектов, три поля вместо «Где» (название, мир или новый мир, папка с «Изменить…»); «Создать сессию» делает папку, git, проект и сессию за раз. В меню мира — «Новый проект здесь». У проекта без git плитка «Новый worktree» приглушена."],
  ...[["", ""], ["Perms", "_perms"], ["Models", "_models"], ["Codex", "_codex"], ["Haiku", "_haiku"], ["Resume", "_resume"]]
    .map(([card, state]) => [`NewSessionLaunch${card}`, WINDOWS, [`new-launch${state}`], ABOUT_OF_FIRST_SCENE]),
  ["NewSessionWorktree", WINDOWS, ["new-worktree", "new-worktree_git-error"], "То же окно с раскрытыми дополнительными полями; ошибка git показана моноширинным `wait` на `raise`."],
  ["WorktreeFinish", WINDOWS, ["menu-session_finish", "worktree-finish_checking", "worktree-finish_clean", "worktree-finish_risky",
    "worktree-finish_busy", "worktree-finish_plain", "worktree-finish_asks", "worktree-finish_git-error", "worktree-finish_no-session"],
    "Окно «Удалить»: пункт «Удалить» последней группой в меню сессии. Само ничего не удаляется. Пока идут проверки — тихая строка; терять нечего — факты с галочкой и главная «Удалить и убрать», ветка уходит тоже; есть что терять — потери на подложке `tint-run`, главная кнопка только закрывает сессию, «Убрать всё равно» обычная; ошибка git — моноширинным `wait` на `raise`, кнопка «Закрыть». Сессия в основной папке проекта: папка не трогается. Worktree из списка без сессии: «Отмена» и обычная «Убрать всё равно»."],
  ["WorktreeList", WINDOWS, ["menu-project_worktrees", "settings-worlds_cleanup", "worktree-list", "worktree-list_loading", "worktree-list_error"],
    "Список worktree проекта: пункт «Worktree…» в меню проекта и строка «Уборка worktree» в его настройках. Три группы: можно убрать, есть что потерять, заняты (огонёк агента). «Убрать» у чистой строки убирает сразу, «Убрать…» у рискованной открывает окно «Удалить»; «Убрать чистые» трогает только первую группу."],
  ["ChildPeek", WINDOWS, ["menu-child", "child-peek_task"],
    "Окно «что он делает»: клик по строке субагента — задание и последние шаги из его журнала, одна главная «Открыть сессию»; закрыть субагента нельзя. Клик по строке терминала нашего окна не открывает: терминал показывает сам Herdr (его вкладка или окно просмотра). Меню терминала: «Показать» и «Закрыть терминал»."],
  ["SearchAll", WINDOWS, ["SearchAll_all", "SearchAll_query", "SearchAll_sessions", "SearchAll_settings"], ABOUT_OF_FIRST_SCENE],
  ["SearchAllEmpty", WINDOWS, ["SearchAll_searching", "SearchAll_empty", "SearchAll_failed"], ABOUT_OF_FIRST_SCENE],
  ["SearchAllFiles", WINDOWS, ["SearchAll_files", "SearchAll_files_wide", "SearchAll_files_none"], ABOUT_OF_FIRST_SCENE],
  ...Object.entries(IDEAS_CARDS).map(([comp, names]) => [comp, WINDOWS, names, ABOUT_OF_FIRST_SCENE]),
  ["Ports", WINDOWS, ["ports", "ports_agents", "ports_apps", "ports_empty"], ABOUT_OF_FIRST_SCENE],
  ["PortsPlace", "Полосы", ["ports-place"], ABOUT_OF_FIRST_SCENE],
  ["Disk", WINDOWS, ["disk", "disk_counting", "disk_low", "disk_looking", "disk_unread", "disk_partly"], ABOUT_OF_FIRST_SCENE],
  ["DiskAsk", WINDOWS, ["disk_ask", "disk_all", "disk_failed"], ABOUT_OF_FIRST_SCENE],
  ["DiskPlace", "Полосы", ["disk-place_calm", "disk-place_low", "disk-notice"], ABOUT_OF_FIRST_SCENE],
  ["StatusLine", "Полосы", ["status-line", "status-line_server", "status-line_hover-machine", "status-line_hover-ports"], ABOUT_OF_FIRST_SCENE],
  ["MachinesPopup", "Полосы", ["machines-popup", "machines-popup_servers"], ABOUT_OF_FIRST_SCENE],
  ["Notices", WINDOWS, ["notices"], ABOUT_OF_FIRST_SCENE],
  ["TabsBar", "Полосы", ["tabs-bar", "tabs-bar_worktree", "tabs-bar_overflow"], "Полоса вкладок по папке: слева плашка папки (проект или worktree), затем вкладки этой папки; колесо листает полосу вбок, а когда вкладки не помещаются, после них стрелка со списком."],
  ["WindowFrame", "Полосы", ["window-frame"], "Окно целиком, как в IDEA: вкладки, боковая панель, колонка панелей и строка статуса — одна рамка цвета side без линий; рабочая область — карточка прямо на рамке. Задачи, идеи, история и настройки — нижняя группа колонки."],
  ["StripeCounts", "Полосы", ["stripe-counts_new", "stripe-counts_seen", "stripe-counts_many", "stripe-counts_empty"], "Числа на кнопках «Задачи» и «Идеи» колонки — одна плашка: высота 16, текст 10/600, обводка 2 цветом колонки, на правом верхнем углу кнопки, больше 99 — «99+». У «Задач» acc — новые задачи, которых вы ещё не смотрели; у «Идей» fg2 — сколько идей сохранено. Нуля нет: плашки нет."],
  ["ToolStripe", "Полосы", ["tool-stripe", "tool-stripe_tip"], "Колонка панелей справа во всю высоту окна, как в IDEA: значки Files, Changes и Artifacts без подписей, открытая панель на sel; при наведении слева от кнопки своя подсказка с именем панели."],
  ["TabList", WINDOWS, ["tabs-list"], "Список по стрелке в полосе вкладок, как в IDEA: только вкладки, которые не видны целиком; огонёк и имя, под указателем крестик закрытия."],
  ["PaneHeader", "Полосы", ["pane-header-working", "pane-header-blocked"], "Шапка терминала: агент, папка, переключатель «Терминал / Чат»."],
  ["OpenCodeChat", "Чат", ["chat-opencode", "models-opencode"], ABOUT_OF_FIRST_SCENE],
  ["SettingsGeneral", "Настройки", ["settings-general", "settings-general_found"], "Настройки, раздел «Основные»: строки формы с линией `lineSoft` снизу, управление справа."],
  ["SettingsNotifications", "Настройки", ["settings-notifications"], "Настройки, «Уведомления»: звуки Herdr и всплывающие уведомления — сколько держать плашку и склеивать ли повторы."],
  ["SettingsWorlds", "Настройки", ["settings-worlds_project-open", "settings-worlds_delete-confirm"], "Настройки, «Миры и проекты»: раскрытый проект и подтверждение удаления."],
  ["WorldPictures", "Блоки", ["world-pictures_worlds", "world-pictures_status", "world-pictures_rail", "world-pictures_move"], ABOUT_OF_FIRST_SCENE],
  ["CoordinatorPicture", "Блоки", ["coordinator-picture_status", "coordinator-picture_rail", "coordinator-picture_pane", "coordinator-picture_notices"], ABOUT_OF_FIRST_SCENE],
  ["SettingsWorldPicture", "Настройки", ["world-pictures_set", "world-pictures_found", "world-pictures_busy", "world-pictures_error"], "Настройки мира: картинка из файла или с сайта, просмотр до сохранения, отказ словами под строкой."],
  ["SettingsFirstMessage", "Настройки", ["SettingsFirstMessage", "SettingsFirstMessage_own"], ABOUT_OF_FIRST_SCENE],
  ["SettingsSecrets", "Настройки", ["settings-secrets", "settings-secrets_open", "settings-secrets_shown", "settings-secrets_change", "settings-secrets_unreadable", "settings-secrets_badName"], ABOUT_OF_FIRST_SCENE],
  ["SettingsSecretsActions", "Настройки", ["settings-secrets_add", "settings-secrets_addError", "settings-secrets_confirm", "settings-secrets_widen", "settings-secrets_waiting", "settings-secrets_error", "settings-secrets_empty", "settings-secrets_noIssuer"], ABOUT_OF_FIRST_SCENE],
  ["SecretsVariables", "Настройки", ["settings-secrets_vars", "settings-secrets_varsCopied", "settings-secrets_varsEmpty", "settings-secrets_varsAdd", "settings-secrets_varsEdit", "settings-secrets_varsNoIssuer", "settings-secrets_varsJournal"], ABOUT_OF_FIRST_SCENE],
  ["SecretsVariablesStates", "Настройки", ["settings-secrets_varsOff", "settings-secrets_varsNoSecret", "settings-secrets_varsWaiting", "settings-secrets_varsError", "settings-secrets_lastSecret"], ABOUT_OF_FIRST_SCENE],
  ["SettingsSecretsJournal", "Настройки", ["settings-secrets_journal", "settings-secrets_journalMoved", "settings-secrets_journalEmpty"], ABOUT_OF_FIRST_SCENE],
  ["CoordinatorSettings", "Настройки", ["CoordinatorSettings", "CoordinatorSettings_agents", "CoordinatorSettings_codex", "CoordinatorSettings_pi", "CoordinatorSettings_off"], ABOUT_OF_FIRST_SCENE],
  ["SessionStarts", "Настройки", ["SessionStarts", "SessionStarts_off"], ABOUT_OF_FIRST_SCENE],
  ["TasksBoard", BOARDS, ["tasks-board", "tasks-board_search", "tasks-board_search-nothing", "tasks-board_refreshing"], "Доска задач: шапка в две линии. В первой заголовок, вкладки видов (`viewTabs`: «Доска» и добавленные эпики со счётом «готово/всего»; у вкладки эпика под указателем крестик, он показан в карточке ViewTabs), «+», статус, «Обновить» и крестик окна. Во второй поле поиска `searchField` (курсор в нём при открытии, крестик очищает), строка «с прошлого раза» и фильтр миров. Колонки с `groupHead`, карточки одной высоты на `side`; поиск показывает все совпадения, в том числе спрятанные и со статусом вне колонок, а при пустой выдаче пишет «Ничего не нашлось»; во время обновления статус «обновляю…», кнопка бледнеет."],
  ["TasksEpic", BOARDS, ["tasks-epic", "tasks-epic_next", "tasks-epic_done"], ABOUT_OF_FIRST_SCENE],
  ["FinishedDot", BOARDS, ["tasks-board_finished-dot", "tasks-epic_finished-dot"], ABOUT_OF_FIRST_SCENE],
  ["WorldDot", BOARDS, ["tasks-board_world-dot"], ABOUT_OF_FIRST_SCENE],
  ["TasksEpicJira", BOARDS, ["tasks-epic_jira"], ABOUT_OF_FIRST_SCENE],
  ["TasksEpicAdd", BOARDS, ["tasks-epic_add"], ABOUT_OF_FIRST_SCENE],
  ["ReviewMarks", BOARDS, ["tasks-board_review-marks"], ABOUT_OF_FIRST_SCENE],
  ["TaskPane", BOARDS, ["tasks-epic_task", "tasks-board_task"], ABOUT_OF_FIRST_SCENE],
  ["SessionsBoard", BOARDS, ["tasks-sessions", "tasks-sessions_news", "tasks-sessions_days", "tasks-sessions_search", "tasks-sessions_asleep"], ABOUT_OF_FIRST_SCENE],
  ["SessionPane", BOARDS, ["tasks-sessions_pane", "tasks-sessions_pane-no-task", "tasks-sessions_pane-waiting", "tasks-sessions_pane-blocking"], ABOUT_OF_FIRST_SCENE],
  ["SessionPaneFolds", BOARDS, ["tasks-sessions_pane-said-open", "tasks-sessions_pane-about-folded"], "Панель сессии: «На чём остановились» и «О чём задача» сворачиваются щелчком по своей строке."],
  ["ClosedSessions", BOARDS, ["tasks-sessions_closed", "tasks-sessions_pane-closed", "tasks-sessions_pane-gone"], ABOUT_OF_FIRST_SCENE],
  ["History", BOARDS, ["history_found", "history_recent", "history_more", "history_searching", "history_searching-empty", "history_by-name", "history_nothing", "history_failed"],
    "Окно «История» (⌘⇧H, строка внизу панели, дверь в ⌘K): найти разговор агента, открытый или закрытый, в Herdr или вне его, и продолжить. Того же вида и размера, что доска задач. Слева находки в три линии (название и давность, проект с задачей, кусок текста с совпадением жирным), справа разговор: шапка с веткой, днём и кнопками, первое сообщение и последние реплики. «Продолжить» — в папке разговора, «В worktree…» — через «Новую сессию», «Скопировать ID»; у открытого — «Перейти»."],
  ["HistoryActions", BOARDS, ["history_copied", "history_live", "history_gone", "history_outside", "history_no-first"],
    "Окно «История»: кнопки в шапке превью по состоянию разговора. Закрытый — призрачная «Скопировать ID», обычная «В worktree…» и главная «Продолжить»; открытый в Herdr — «Скопировать ID» и главная «Перейти»; папки нет — «Продолжить» выключена; открыт вне Herdr — пометка во второй линии шапки, кнопки работают; первое сообщение не нашлось — раздела «Первое сообщение» нет, только «Последние реплики»."],
  ["ChatPermission", "Чат", ["ChatPermission_bash", "ChatPermission_long", "ChatPermission_open", "ChatPermission_edit", "ChatPermission_mcp", "ChatPermission_fetch", "ChatPermission_server", "ChatPermission_changed", "ChatPermission_cut"], "Чат: запрос разрешения на команду, правку файла или инструмент; ответ только кнопкой."],
  ["ChatAsk", "Чат", ["chat-conversation_ask-open"], "Чат: вопрос агента к вам, блок «внимание» на красноватой подложке."],
  ["ChatQueue", "Чат", ["chat-working_queue"], "Чат: агент работает, сообщения ждут в очереди."],
  ...[["ChatAnswer", ["single", "multi", "steps", "other", "folded", "fallback", "daemon"]], ["ChatStop", ["working", "kept"]], ["ChatEnter", ["asks", "starting", "changing"]], ["ChatSlate", ["notebook", "clear"]],
    ["ChatQueueRows", ["stopped", "waits_you", "busy", "too_busy", "in_doubt", "in_box", "removed"]], ["ChatQueueEdit", [""]], ["ChatQuote", [""]],
    ["ChatInfoLine", ["calm", "free_mode"]], ["ChatSteps", ["folded", "live", "open_diff", "thought"]], ["ChatNotes", ["between", "long", "open"]], ["ChatCommandOutput", ["one", "several", "failed"]], ["ChatNew", ["divider"]],
    ["ChatNav", ["card", "worked", "narrow"]], ["ChatFar", [""]], ["ChatFind", [""]], ["ChatAgentPictures", ["answer", "pair", "steps", "page", "notes", "sent", "own", "box"]], ["ChatFiles", ["alone", "phrase", "many", "kinds", "far", "hover"]], ["ChatLinks", ["named", "hover", "bare"]], ["ChatDiagram", ["", "source", "failed"]],
    ["ChatCode", ["scroll", "wrap"]], ["ChatReadyText", ["letter", "short", "long"]], ["ChatFresh", ["empty", "picker"]], ["CoordinatorTalks", ["started", "asks", "answered", "three", "topic"]], ["CoordinatorTalksCases", ["failed", "asleep", "many", "special"]]].map(([comp, states]) => [comp, "Чат", states.map((st) => (st ? `${comp}_${st}` : comp)), ABOUT_OF_FIRST_SCENE]),
  ["PageView", "Чат", ["page-view_whole", "page-view_drawing", "page-view_net", "page-view_gone"], ABOUT_OF_FIRST_SCENE],
  ["SideBranches", "Чат", ["SideBranches_chat", "SideBranches_list", "SideBranches_list-busy", "SideBranches_list-only", "SideBranches_new", "SideBranches_quote", "SideBranches_reply"], ABOUT_OF_FIRST_SCENE],
  ["WaitsYouTitle", "Чат", ["waits-you-title_two", "waits-you-title_four", "waits-you-title_narrow", "waits-you-title_options", "waits-you-title_after"], ABOUT_OF_FIRST_SCENE],
  ...[["LiftRequest", "borders", ["lift", "lift-long"]], ["ToldRows", "borders", ["told-many", "told-open", "told-text", "told-one", "told-ends"]], ["ToldWaiting", "borders", ["waits", "waits-undo", "got", "got-open"]],
    ["WaitsYou", "waits-you", ["open", "folded", "fresh", "sending", "failed", "long"]], ["ReportCards", "report-cards", ["bundle", "blocks", "old"]]].map(([comp, part, states]) => [comp, "Чат", states.map((st) => `${part}_${st}`), ABOUT_OF_FIRST_SCENE]),
  ["CleanSlate", "Чат", ["sidebar-worlds_coordinator-menu", "chat-info_clean-slate"], ABOUT_OF_FIRST_SCENE],
  ...[["NewVersion", "Чат", ["chat", "chat-moving", "chat-asks", "menu", "menu-failed"]], ["NewVersionPanel", SIDEBAR, ["lead-moving", "lead-asks", "lead-failed"]], ["NewVersionNotices", SIDEBAR, ["notice-failed", "notice-asks", "notice-refused"]]].map(([comp, group, states]) => [comp, group, states.map((st) => `new-version_${st}`), ABOUT_OF_FIRST_SCENE]),
  ["SessionSleep", SIDEBAR, ["session-sleep_status", "session-sleep_worlds", "session-sleep_stopped", "session-sleep_stopped-worlds", "session-sleep_menu", "session-sleep_wake", "session-sleep_settings"], ABOUT_OF_FIRST_SCENE],
  ["CommandsLeft", SIDEBAR, ["commands-left_status", "commands-left_chat"], ABOUT_OF_FIRST_SCENE],
  ...Object.entries(FIRST_SCENE_CARDS).map(([comp, names]) => [comp, SIDEBAR, names, ABOUT_OF_FIRST_SCENE]),
  ["FilesTree", "Файлы", ["files-tree"], "Панель файлов: дерево проекта."],
  ["CodeTab", "Файлы", ["code-tab", "code-tab_definitions", "code-tab_usages"], ABOUT_OF_FIRST_SCENE],
  ["CodeChanges", "Файлы", ["code-changes", "code-changes_modified", "code-changes_deleted", "code-changes_added"], ABOUT_OF_FIRST_SCENE],
  ...[["CodeChangesUndone", ["code-changes-undone_offered", "code-changes-undone_changed"]], ["CodeChangesNew", ["code-changes-new"]]].map(([comp, names]) => [comp, "Файлы", names, ABOUT_OF_FIRST_SCENE]),
  ["CodeTabStates", "Файлы", ["code-tab-states_gone", "code-tab-states_binary", "code-tab-states_unreadable", "code-tab-states_markdown", "code-tab-states_page"], ABOUT_OF_FIRST_SCENE],
];
const proposals = new Map();
for (const s of scenes) {
  const m = /^proposal-([A-Za-z0-9]+)(?:_[^-]*)?-vars$/.exec(s.name);
  if (!m) continue;
  if (!proposals.has(m[1])) proposals.set(m[1], { scenes: [], about: s.about ?? "Предложение: ещё не сделано." });
  proposals.get(m[1]).scenes.push(s.name.replace(/-vars$/, ""));
}
for (const [comp, p] of proposals) CARDS.push([comp, "Предложения", p.scenes, p.about]);

const alphaSuffixAsColorMix = (html) => html.replace(/var\(--([\w-]+)\)(24|33)/g, (_m, name, a) => `color-mix(in srgb, var(--${name}) ${a === "24" ? 14 : 20}%, transparent)`);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const report = [];
for (const [comp, group, sceneNamesWithoutTheme, ownAbout] of CARDS) {
  const found = sceneNamesWithoutTheme.map((n) => scenes.find((s) => s.name === `${n}-vars`)).filter(Boolean);
  if (!found.length) { report.push(`${comp}: no scene (${sceneNamesWithoutTheme.join(", ")})`); continue; }
  const about = ownAbout ?? found[0].about;
  let height = 32, width = 0, body = "";
  for (const s of found) {
    const inner = alphaSuffixAsColorMix([].concat(s.build(null)).map((e) => toHtml(e, { hover: s.hover })).join(""));
    const h = s.height ? `height:${s.height}px;` : "";
    body += `${s.note ? `<div class="pb-note">${esc(s.note)}</div>\n` : ""}<div class="pb" style="width:${s.width}px;${h}background:${s.bg ?? "var(--panel)"}">${inner}</div>\n`;
    height += (s.height ?? s.estimate ?? 220) + 18 + (s.note ? 40 : 0);
    width = Math.max(width, s.width + 34);
  }
  const masked = compactMasks(body);
  const html = `<!-- @dsCard group="${group}" height=${height} width=${width} -->\n<div class="pb-stage" style="${masked.style}">\n${masked.html}</div>\n`;
  if (html.length > 250000) { report.push(`${comp}: too large (${html.length} bytes), skipped`); continue; }
  put(`components/${comp}/preview.html`, html);
  put(`components/${comp}/README.md`, `${about}\n`);
}
console.log(`${CARDS.length - report.length} cards written to ${ROOT}`);
for (const r of report) console.log(`  ${r}`);
process.exit(0);
