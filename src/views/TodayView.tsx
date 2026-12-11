import { useLocalOnly } from "../lib/localOnly";
import { getHiddenTaskIds } from "../lib/activeContent";
import { captureInboxCount } from "../lib/captureCards";
import { useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowRight, ArrowUp, CalendarClock, Check, Circle, Feather, FilePlus2, ListTodo, Sparkles } from "lucide-react";
import { createFragment, db } from "../db";
import { useAppStore } from "../store";
import { CardListItem } from "../components/CardListItem";
import { showContextMenuFromPointer } from "../lib/contextMenu";
import { useI18n } from "../hooks/useI18n";
import { isVisibleCard } from "../lib/cardVisibility";
import { setTaskDone } from "../lib/taskSync";
import type { AppLanguage } from "../types";

const QUICK_COPY: Record<AppLanguage, {
  thought: string;
  task: string;
  thoughtPlaceholder: string;
  taskPlaceholder: string;
  save: string;
  thoughtSaved: string;
  taskSaved: string;
  doneProgress: (done: number, total: number) => string;
}> = {
  "zh-TW": {
    thought: "片語",
    task: "待辦",
    thoughtPlaceholder: "隨手記下一個念頭，按 Enter 立即收進隻言片語…",
    taskPlaceholder: "記下接下來要完成的事，按 Enter 加入待辦…",
    save: "記下",
    thoughtSaved: "已收入隻言片語",
    taskSaved: "已加入待辦",
    doneProgress: (done, total) => `已完成 ${done} / ${total}`,
  },
  "zh-CN": {
    thought: "片语",
    task: "待办",
    thoughtPlaceholder: "随手记下一个念头，按 Enter 立即收进只言片语…",
    taskPlaceholder: "记下接下来要完成的事，按 Enter 加入待办…",
    save: "记下",
    thoughtSaved: "已收入只言片语",
    taskSaved: "已加入待办",
    doneProgress: (done, total) => `已完成 ${done} / ${total}`,
  },
  en: {
    thought: "Thought",
    task: "Task",
    thoughtPlaceholder: "Capture a quick thought — press Enter to save…",
    taskPlaceholder: "Add a next step — press Enter to save to tasks…",
    save: "Save",
    thoughtSaved: "Saved to fragments",
    taskSaved: "Added to tasks",
    doneProgress: (done, total) => `${done} / ${total} completed`,
  },
  ja: {
    thought: "ひとこと",
    task: "タスク",
    thoughtPlaceholder: "思いついたことを入力し、Enter ですぐ保存…",
    taskPlaceholder: "次の一歩を入力し、Enter でタスクに追加…",
    save: "保存",
    thoughtSaved: "ひとことに保存しました",
    taskSaved: "タスクに追加しました",
    doneProgress: (done, total) => `${done} / ${total} 完了`,
  },
  ko: {
    thought: "단상",
    task: "할 일",
    thoughtPlaceholder: "떠오른 생각을 적고 Enter로 바로 저장…",
    taskPlaceholder: "다음 할 일을 적고 Enter로 추가…",
    save: "저장",
    thoughtSaved: "단상에 저장됨",
    taskSaved: "할 일에 추가됨",
    doneProgress: (done, total) => `${done} / ${total} 완료`,
  },
};

export function TodayView() {
  const localOnly = useLocalOnly();
  const recentCards = useLiveQuery(() => db.cards.orderBy("updatedAt").reverse().filter((card) => isVisibleCard(card)).limit(4).toArray(), [], []);
  const tasks = useLiveQuery(async () => {
    const hidden = await getHiddenTaskIds();
    return db.tasks.orderBy("dueAt").filter((task) => !hidden.has(task.id) && !task.done && !task.parentTaskId).limit(4).toArray();
  }, [], []);
  const taskProgress = useLiveQuery(async () => {
    const hidden = await getHiddenTaskIds();
    const [active, done] = await Promise.all([
      db.tasks.where("doneKey").equals("active").filter((task) => !hidden.has(task.id) && !task.parentTaskId).count(),
      db.tasks.where("doneKey").equals("done").filter((task) => !hidden.has(task.id) && !task.parentTaskId).count(),
    ]);
    return { active, done, total: active + done };
  }, [], { active: 0, done: 0, total: 0 });
  const boards = useLiveQuery(() => db.boards.orderBy("updatedAt").reverse().limit(3).toArray(), [], []);
  const fragmentCount = useLiveQuery(captureInboxCount, [], 0);
  const cardCount = useLiveQuery(() => db.cards.filter((card) => isVisibleCard(card)).count(), [], 0);
  const boardCount = useLiveQuery(() => db.boards.count(), [], 0);
  const setView = useAppStore((state) => state.setView);
  const openBoard = useAppStore((state) => state.openBoard);
  const setCreateCardOpen = useAppStore((state) => state.setCreateCardOpen);
  const openAI = useAppStore((state) => state.openAI);
  const { intlLocale, language, t } = useI18n();
  const quickCopy = QUICK_COPY[language];

  const [captureKind, setCaptureKind] = useState<"thought" | "task">("thought");
  const [captureText, setCaptureText] = useState("");
  const [captureBusy, setCaptureBusy] = useState(false);
  const [captureFeedback, setCaptureFeedback] = useState("");
  const composingRef = useRef(false);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hour = new Date().getHours();
  const greeting = hour < 11 ? t("today.morning") : hour < 18 ? t("today.afternoon") : t("today.evening");
  const now = new Date();
  const datePart = new Intl.DateTimeFormat(intlLocale, { month: "long", day: "numeric" }).format(now);
  const weekdayPart = new Intl.DateTimeFormat(intlLocale, { weekday: "long" }).format(now);
  const formatDate = (value: number | Date) => new Intl.DateTimeFormat(intlLocale, { month: "numeric", day: "numeric" }).format(value);

  async function submitQuickCapture(event: React.FormEvent) {
    event.preventDefault();
    const text = captureText.trim();
    if (!text || captureBusy || composingRef.current) return;
    setCaptureBusy(true);
    try {
      const timestamp = Date.now();
      if (captureKind === "thought") {
        await createFragment(text, []);
      } else {
        await db.tasks.add({ id: crypto.randomUUID(), title: text, done: false, createdAt: timestamp, updatedAt: timestamp });
      }
      setCaptureText("");
      setCaptureFeedback(captureKind === "thought" ? quickCopy.thoughtSaved : quickCopy.taskSaved);
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
      feedbackTimer.current = setTimeout(() => setCaptureFeedback(""), 2400);
    } finally {
      setCaptureBusy(false);
    }
  }

  return (
    <div className="page-scroll today-page">
      <section className="today-hero">
        <div>
          <span>{datePart} · {weekdayPart}</span>
          <h2>{t("today.question", { greeting })}</h2>
          <p>{t("today.startCard")}</p>
        </div>
        <div className="hero-actions">
          <button type="button" className="primary-button" onClick={() => setCreateCardOpen(true)}><FilePlus2 size={16} />{t("today.newCard")}</button>
          <button type="button" className="secondary-button" disabled={localOnly} onClick={openAI}><Sparkles size={16} />{t("today.discussAI")}</button>
        </div>
      </section>

      <form className="today-quick-capture" onSubmit={submitQuickCapture}>
        <div className="today-capture-switch" role="tablist" aria-label={t("nav.quickCapture")}>
          <button type="button" role="tab" aria-selected={captureKind === "thought"} className={captureKind === "thought" ? "is-active" : ""} onClick={() => setCaptureKind("thought")}>
            <Feather size={14} /><span>{quickCopy.thought}</span>
          </button>
          <button type="button" role="tab" aria-selected={captureKind === "task"} className={captureKind === "task" ? "is-active" : ""} onClick={() => setCaptureKind("task")}>
            <ListTodo size={14} /><span>{quickCopy.task}</span>
          </button>
        </div>
        <input
          value={captureText}
          disabled={captureBusy}
          maxLength={500}
          placeholder={captureKind === "thought" ? quickCopy.thoughtPlaceholder : quickCopy.taskPlaceholder}
          aria-label={captureKind === "thought" ? quickCopy.thought : quickCopy.task}
          onChange={(event) => { setCaptureText(event.target.value); if (captureFeedback) setCaptureFeedback(""); }}
          onCompositionStart={() => { composingRef.current = true; }}
          onCompositionEnd={() => { composingRef.current = false; }}
        />
        {captureFeedback && <span className="today-capture-feedback" role="status">{captureFeedback}</span>}
        <button type="submit" className="today-capture-submit" disabled={!captureText.trim() || captureBusy}>
          <ArrowUp size={15} /><span>{quickCopy.save}</span>
        </button>
      </form>

      <section className="metric-row" aria-label={t("today.summary")}>
        <button type="button" onClick={() => setView("fragments")}>
          <i className="metric-icon-badge" aria-hidden="true"><Feather size={18} /></i>
          <span><b>{fragmentCount}</b><small>{t("nav.fragments")}</small></span>
          <ArrowRight size={15} />
        </button>
        <button type="button" onClick={() => setView("library")}>
          <i className="metric-icon-badge" aria-hidden="true"><FilePlus2 size={18} /></i>
          <span><b>{cardCount}</b><small>{t("today.allCards")}</small></span>
          <ArrowRight size={15} />
        </button>
        <button type="button" onClick={() => setView("boards")}>
          <i className="metric-icon-badge" aria-hidden="true"><CalendarClock size={18} /></i>
          <span><b>{boardCount}</b><small>{t("today.researchBoards")}</small></span>
          <ArrowRight size={15} />
        </button>
      </section>

      <div className="today-grid">
        <section className="surface-panel recent-panel">
          <header className="section-heading">
            <div><span>{t("today.continue")}</span><h2>{t("today.recentCards")}</h2></div>
            <button type="button" className="text-button" onClick={() => setView("library")}>{t("today.viewAll")} <ArrowRight size={14} /></button>
          </header>
          <div className="card-list">
            {recentCards.map((card) => <CardListItem key={card.id} card={card} compact />)}
          </div>
        </section>

        <section className="surface-panel focus-panel">
          <header className="section-heading">
            <div><span>{t("today.visualContext")}</span><h2>{t("today.recentBoards")}</h2></div>
          </header>
          <div className="board-preview-list">
            {boards.map((board, index) => (
              <button type="button" key={board.id} onClick={() => openBoard(board.id)} onContextMenu={(event) => showContextMenuFromPointer(event, { kind: "board", id: board.id })}>
                <div className={`mini-board mini-board-${index + 1}`} aria-hidden="true">
                  <i /><i /><i /><i />
                  <svg viewBox="0 0 100 54"><path d="M20 18 C35 18, 38 37, 52 36 S70 20, 83 28" /></svg>
                </div>
                <span><b>{board.title}</b><small>{board.description || t("today.noDescription")}</small></span>
                <ArrowRight size={15} />
              </button>
            ))}
          </div>
        </section>

        <section className="surface-panel task-panel">
          <header className="section-heading">
            <div><span>{t("today.next")}</span><h2>{t("today.tasks")}</h2></div>
            <button type="button" className="text-button" onClick={() => setView("tasks")}>{t("today.manageTasks")} <ArrowRight size={14} /></button>
          </header>
          {taskProgress.total > 0 && (
            <div className="today-task-progress">
              <div className="today-task-progress-track" aria-hidden="true">
                <i style={{ width: `${Math.round((taskProgress.done / taskProgress.total) * 100)}%` }} />
              </div>
              <small>{quickCopy.doneProgress(taskProgress.done, taskProgress.total)}</small>
            </div>
          )}
          <div className="task-list">
            {tasks.map((task) => (
              <label key={task.id} onContextMenu={(event) => showContextMenuFromPointer(event, { kind: "task", id: task.id })}>
                <button
                  type="button"
                  className="task-check"
                  aria-label={t("today.completeTask", { title: task.title })}
                  onClick={() => void setTaskDone(task.id, true)}
                ><Circle size={17} /></button>
                <span><b>{task.title}</b><small>{task.dueAt ? t("today.due", { date: formatDate(task.dueAt) }) : t("today.noDue")}</small></span>
              </label>
            ))}
            {tasks.length === 0 && <div className="inline-empty"><Check size={18} /><span>{t("today.noTasks")}</span></div>}
          </div>
        </section>
      </div>
    </div>
  );
}
