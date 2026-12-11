import { useLocalOnly } from "../lib/localOnly";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import { useLiveQuery } from "dexie-react-hooks";
import dayjs from "dayjs";
import {
  ArrowRight,
  BrainCircuit,
  CalendarDays,
  CircleCheckBig,
  Columns3,
  Feather,
  FilePlus2,
  FileStack,
  FileText,
  Highlighter,
  Import,
  LayoutDashboard,
  Map,
  Moon,
  Palette,
  PanelLeft,
  Search,
  Settings,
  Sparkles,
  SquareKanban,
  Sun,
  X,
} from "lucide-react";
import { db } from "../db";
import { useI18n } from "../hooks/useI18n";
import { primaryShortcut } from "../lib/platform";
import { useAppStore } from "../store";
import { localizedKindLabel, truncate } from "../lib/utils";
import { includesQuery, searchRecords } from "../lib/searchRecords";
import { isVisibleCard } from "../lib/cardVisibility";
import { getHiddenTaskIds } from "../lib/activeContent";
import type { AppLanguage, AppView, ThemeMode } from "../types";

const PALETTE_COPY: Record<AppLanguage, {
  todayJournal: string;
  navigate: string;
  actions: string;
  switchTheme: (name: string) => string;
  themeDetail: string;
  themeInk: string;
  themeDark: string;
  themeLight: string;
  toggleSidebar: string;
  toggleSidebarDetail: string;
  jumpTo: string;
  taskBadge: string;
  taskDone: string;
  taskOpen: string;
}> = {
  "zh-TW": {
    todayJournal: "今日日誌",
    navigate: "前往頁面",
    actions: "快速指令",
    switchTheme: (name) => `切換至${name}主題`,
    themeDetail: "立即套用外觀配色",
    themeInk: "墨色",
    themeDark: "深色",
    themeLight: "淺色",
    toggleSidebar: "切換左側導覽欄",
    toggleSidebarDetail: "展開或收合側欄以獲得更多閱讀空間",
    jumpTo: "前往",
    taskBadge: "待辦",
    taskDone: "已完成",
    taskOpen: "未完成",
  },
  "zh-CN": {
    todayJournal: "今日日志",
    navigate: "前往页面",
    actions: "快捷指令",
    switchTheme: (name) => `切换至${name}主题`,
    themeDetail: "立即应用外观配色",
    themeInk: "墨色",
    themeDark: "深色",
    themeLight: "浅色",
    toggleSidebar: "切换左侧导航栏",
    toggleSidebarDetail: "展开或收合侧栏以获得更多阅读空间",
    jumpTo: "前往",
    taskBadge: "待办",
    taskDone: "已完成",
    taskOpen: "未完成",
  },
  en: {
    todayJournal: "Today's Journal",
    navigate: "Jump to view",
    actions: "Quick commands",
    switchTheme: (name) => `Switch to ${name} theme`,
    themeDetail: "Apply workspace appearance immediately",
    themeInk: "Ink",
    themeDark: "Dark",
    themeLight: "Light",
    toggleSidebar: "Toggle sidebar",
    toggleSidebarDetail: "Expand or collapse navigation for extra focus",
    jumpTo: "View",
    taskBadge: "Task",
    taskDone: "Done",
    taskOpen: "Open",
  },
  ja: {
    todayJournal: "今日の日誌",
    navigate: "ページ移動",
    actions: "クイックコマンド",
    switchTheme: (name) => `${name}テーマに切り替え`,
    themeDetail: "外観テーマをすぐ適用します",
    themeInk: "墨",
    themeDark: "ダーク",
    themeLight: "ライト",
    toggleSidebar: "サイドバーを切り替え",
    toggleSidebarDetail: "ナビゲーションを開閉して作業領域を広げます",
    jumpTo: "移動",
    taskBadge: "タスク",
    taskDone: "完了",
    taskOpen: "未完了",
  },
  ko: {
    todayJournal: "오늘의 일지",
    navigate: "화면 이동",
    actions: "빠른 명령",
    switchTheme: (name) => `${name} 테마로 전환`,
    themeDetail: "작업 공간 테마를 즉시 적용합니다",
    themeInk: "먹색",
    themeDark: "다크",
    themeLight: "라이트",
    toggleSidebar: "사이드바 전환",
    toggleSidebarDetail: "탐색 막대를 접거나 펼쳐 집중 공간을 확보합니다",
    jumpTo: "이동",
    taskBadge: "할 일",
    taskDone: "완료",
    taskOpen: "진행 중",
  },
};

type CommandItem =
  | { id: string; type: "card" | "board" | "kanban" | "task"; title: string; detail: string; badge?: string }
  | { id: string; type: "view"; view: AppView; title: string; detail: string; badge: string }
  | { id: string; type: "theme"; theme: ThemeMode; title: string; detail: string; badge: string }
  | { id: string; type: "toggle-sidebar"; title: string; detail: string; badge: string };

export function CommandPalette() {
  const localOnly = useLocalOnly();
  const { language, t } = useI18n();
  const copy = PALETTE_COPY[language];
  const open = useAppStore((state) => state.commandOpen);
  const setOpen = useAppStore((state) => state.setCommandOpen);
  const setView = useAppStore((state) => state.setView);
  const setJournalDate = useAppStore((state) => state.setJournalDate);
  const setTheme = useAppStore((state) => state.setTheme);
  const setSidebarCollapsed = useAppStore((state) => state.setSidebarCollapsed);
  const openCard = useAppStore((state) => state.openCard);
  const openBoard = useAppStore((state) => state.openBoard);
  const openKanbanBoard = useAppStore((state) => state.openKanbanBoard);
  const setCreateCardOpen = useAppStore((state) => state.setCreateCardOpen);
  const setImportOpen = useAppStore((state) => state.setImportOpen);
  const openAI = useAppStore((state) => state.openAI);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const cards = useLiveQuery(async () => {
    if (!open) return [];
    return searchRecords(db.cards, query, language, (card) => isVisibleCard(card) && includesQuery(`${card.title} ${card.plainText}`, query, language), 6);
  }, [language, open, query], []);
  const boards = useLiveQuery(() => open ? searchRecords(db.boards, query, language, (board) => includesQuery(`${board.title} ${board.description}`, query, language), 4) : [], [language, open, query], []);
  const kanbanBoards = useLiveQuery(() => open ? searchRecords(db.kanbanBoards, query, language, (board) => includesQuery(`${board.title} ${board.description}`, query, language), 4) : [], [language, open, query], []);
  const tasks = useLiveQuery(async () => {
    if (!open || !query.trim()) return [];
    const hidden = await getHiddenTaskIds();
    return db.tasks.orderBy("updatedAt").reverse().filter((task) => !hidden.has(task.id) && includesQuery(task.title, query, language)).limit(4).toArray();
  }, [language, open, query], []);

  useEffect(() => {
    if (open) { setQuery(""); setActive(0); }
  }, [open]);

  const results = useMemo<CommandItem[]>(() => {
    const trimmed = query.trim();
    const cardResults: CommandItem[] = cards.map((card) => ({ id: card.id, type: "card", title: card.title, detail: `${localizedKindLabel(card.kind, language)} · ${truncate(card.plainText, 70)}` }));
    const taskResults: CommandItem[] = tasks.map((task) => ({ id: task.id, type: "task", title: task.title, detail: task.done ? copy.taskDone : copy.taskOpen, badge: copy.taskBadge }));
    const boardResults: CommandItem[] = boards.map((board) => ({ id: board.id, type: "board", title: board.title, detail: board.description || t("brain.typeBoard") }));
    const kanbanResults: CommandItem[] = kanbanBoards.map((board) => ({ id: board.id, type: "kanban", title: board.title, detail: t("nav.kanban") }));

    const navEntries: Array<{ view: AppView; title: string; detail: string; keywords: string }> = [
      { view: "today", title: t("nav.today"), detail: t("top.workspace"), keywords: "today home 今日 首頁" },
      { view: "fragments", title: t("nav.fragments"), detail: t("top.captureThoughts"), keywords: "fragments thoughts capture 隻言片語 片語" },
      { view: "journal", title: t("nav.journal"), detail: t("top.dailyThoughts"), keywords: "journal daily diary 日誌 日記" },
      { view: "boards", title: t("nav.boards"), detail: t("top.visualThinking"), keywords: "board canvas mindmap 白板 心智圖" },
      { view: "kanban", title: t("nav.kanban"), detail: t("top.projectFlow"), keywords: "kanban project board 看板 專案" },
      { view: "library", title: t("nav.library"), detail: t("top.allContent"), keywords: "library cards database 卡片庫 知識庫 資料庫" },
      { view: "tasks", title: t("nav.tasks"), detail: t("top.nextStep"), keywords: "tasks todo checklist 待辦 任務" },
      { view: "highlights", title: t("nav.highlights"), detail: t("top.sourceExcerpts"), keywords: "highlights quotes 劃記 摘錄" },
      { view: "settings", title: t("nav.settings"), detail: t("top.yourSpace"), keywords: "settings preferences 設定 偏好" },
    ];
    if (!localOnly) {
      navEntries.splice(5, 0, { view: "brain", title: t("nav.brain"), detail: t("top.memoryNetwork"), keywords: "brain 3d neuron graph 第二大腦 神經元" });
    }

    const commandEntries: Array<CommandItem & { keywords: string }> = [
      { id: "theme-ink", type: "theme", theme: "ink", title: copy.switchTheme(copy.themeInk), detail: copy.themeDetail, badge: copy.themeInk, keywords: "theme appearance ink 墨色 主題 外觀 配色" },
      { id: "theme-dark", type: "theme", theme: "dark", title: copy.switchTheme(copy.themeDark), detail: copy.themeDetail, badge: copy.themeDark, keywords: "theme appearance dark 深色 暗色 主題 外觀 配色" },
      { id: "theme-light", type: "theme", theme: "light", title: copy.switchTheme(copy.themeLight), detail: copy.themeDetail, badge: copy.themeLight, keywords: "theme appearance light 淺色 亮色 主題 外觀 配色" },
      ...(window.chengjing?.platform !== "android" ? [{ id: "toggle-sidebar", type: "toggle-sidebar" as const, title: copy.toggleSidebar, detail: copy.toggleSidebarDetail, badge: copy.actions, keywords: "sidebar navigation collapse expand 側欄 導覽 收合 展開" }] : []),
    ];

    const matchingViews: CommandItem[] = trimmed
      ? navEntries
        .filter((entry) => includesQuery(`${entry.title} ${entry.detail} ${entry.keywords}`, trimmed, language))
        .slice(0, 4)
        .map((entry) => ({ id: `view-${entry.view}`, type: "view", view: entry.view, title: entry.title, detail: entry.detail, badge: copy.jumpTo }))
      : [];

    const matchingCommands: CommandItem[] = trimmed
      ? commandEntries.filter((entry) => includesQuery(`${entry.title} ${entry.detail} ${entry.badge} ${entry.keywords}`, trimmed, language)).slice(0, 4)
      : [];

    return [...cardResults, ...taskResults, ...boardResults, ...kanbanResults, ...matchingViews, ...matchingCommands];
  }, [boards, cards, copy, kanbanBoards, language, localOnly, query, t, tasks]);

  useEffect(() => {
    setActive((value) => (results.length === 0 ? 0 : Math.min(value, results.length - 1)));
  }, [results.length]);

  useEffect(() => {
    const activeButton = listRef.current?.querySelector<HTMLButtonElement>("button.is-active");
    activeButton?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function choose(index: number) {
    const item = results[index];
    if (!item) return;
    setOpen(false);
    if (item.type === "card") openCard(item.id);
    else if (item.type === "board") openBoard(item.id);
    else if (item.type === "kanban") openKanbanBoard(item.id);
    else if (item.type === "task") setView("tasks");
    else if (item.type === "view") setView(item.view);
    else if (item.type === "theme") setTheme(item.theme);
    else if (item.type === "toggle-sidebar") setSidebarCollapsed(!useAppStore.getState().sidebarCollapsed);
  }

  function renderIcon(item: CommandItem) {
    if (item.type === "card") return <FileText size={16} />;
    if (item.type === "board") return <Map size={16} />;
    if (item.type === "kanban") return <SquareKanban size={16} />;
    if (item.type === "task") return <CircleCheckBig size={16} />;
    if (item.type === "theme") return item.theme === "light" ? <Sun size={16} /> : item.theme === "dark" ? <Moon size={16} /> : <Palette size={16} />;
    if (item.type === "toggle-sidebar") return <PanelLeft size={16} />;
    if (item.type !== "view") return <FileText size={16} />;
    const map: Record<AppView, React.ReactNode> = {
      today: <LayoutDashboard size={16} />,
      fragments: <Feather size={16} />,
      journal: <CalendarDays size={16} />,
      boards: <Columns3 size={16} />,
      kanban: <SquareKanban size={16} />,
      brain: <BrainCircuit size={16} />,
      library: <FileStack size={16} />,
      database: <FileStack size={16} />,
      tasks: <CircleCheckBig size={16} />,
      highlights: <Highlighter size={16} />,
      settings: <Settings size={16} />,
    };
    return map[item.view];
  }

  return (
    <MotionConfig reducedMotion="user"><AnimatePresence>
      {open && (
        <motion.div className="command-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={() => setOpen(false)}>
          <motion.section className="command-palette" initial={{ opacity: 0, y: -10, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.99 }} transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }} onMouseDown={(event) => event.stopPropagation()}>
            <label className="command-input"><Search size={18} /><input autoFocus value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} placeholder={t("command.placeholder")} onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); if (event.key === "ArrowDown") { event.preventDefault(); setActive((value) => Math.min(Math.max(0, results.length - 1), value + 1)); } if (event.key === "ArrowUp") { event.preventDefault(); setActive((value) => Math.max(0, value - 1)); } if (event.key === "Enter") { event.preventDefault(); choose(active); } }} />{window.chengjing?.platform==="android"?<button type="button" className="mobile-command-close" aria-label={t("common.close")} onClick={()=>setOpen(false)}><X size={19}/></button>:<kbd>ESC</kbd>}</label>
            {!query && (
              <div className="quick-command-row">
                <button type="button" onClick={() => { setOpen(false); setCreateCardOpen(true); }}><FilePlus2 size={15} /><span>{t("command.newCard")}</span></button>
                <button type="button" onClick={() => { setOpen(false); setJournalDate(dayjs().format("YYYY-MM-DD")); setView("journal"); }}><CalendarDays size={15} /><span>{copy.todayJournal}</span></button>
                <button type="button" onClick={() => { setOpen(false); setImportOpen(true); }}><Import size={15} /><span>{t("command.import")}</span></button>
                <button type="button" disabled={localOnly} onClick={() => { setOpen(false); openAI(); }}><Sparkles size={15} /><span>{t("command.askAI")}</span></button>
              </div>
            )}
            <div className="command-results" ref={listRef}>
              <header><span>{query ? t("command.results") : t("command.recent")}</span><b>{results.length}</b></header>
              {results.map((item, index) => (
                <button type="button" key={`${item.type}-${item.id}`} data-command-type={item.type} className={active === index ? "is-active" : ""} onMouseEnter={() => setActive(index)} onClick={() => choose(index)}>
                  <i>{renderIcon(item)}</i>
                  <span><b>{item.title}</b><small>{item.detail}</small></span>
                  {"badge" in item && item.badge && <em>{item.badge}</em>}
                  <ArrowRight size={15} />
                </button>
              ))}
              {results.length === 0 && <div className="command-empty">{t("command.notFound", { query })}</div>}
            </div>
            <footer><span><kbd>↑</kbd><kbd>↓</kbd> {t("command.move")}</span><span><kbd>↵</kbd> {t("command.open")}</span><span><kbd>{primaryShortcut("K")}</kbd> {t("command.close")}</span></footer>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence></MotionConfig>
  );
}
