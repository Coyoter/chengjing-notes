import { getHiddenTaskIds } from "../lib/activeContent";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import Dexie from "dexie";
import { AlertTriangle, CalendarDays, Check, CheckCircle2, Circle, Clock3, FileText, ListTree, MoreHorizontal, Plus, Sunrise } from "lucide-react";
import { db } from "../db";
import { TaskDatePicker } from "../components/TaskDatePicker";
import { showContextMenu, showContextMenuFromPointer } from "../lib/contextMenu";
import { isAndroid } from "../lib/platform";
import { useI18n } from "../hooks/useI18n";
import { dueDateInputToTimestamp, readCompletedRootTasks, setTaskDone } from "../lib/taskSync";
import { getTaskEnhancementCopy } from "../lib/taskEnhancementCopy";
import { groupTasksByTimeline, localDateKey, timestampForLocalDateKey, type TaskDateGroup } from "../lib/taskTimeline";
import type { TaskRecord } from "../types";
import { getTaskHierarchyCopy } from "../lib/taskHierarchyCopy";
import { firstRecurringDate } from "../lib/taskRecurrence";
import { draftFromRecurrence, draftWithSelectedDate, ruleFromDraft, TaskRecurrencePicker } from "../components/TaskRecurrencePicker";
import { materializeRecurringTasks } from "../lib/taskSync";
import { Repeat2 } from "lucide-react";

export function TasksView() {
  const [value, setValue] = useState(() => isAndroid() ? localStorage.getItem("chengjing-task-draft") || "" : "");
  const [dueDate, setDueDate] = useState(() => isAndroid() ? localStorage.getItem("chengjing-task-draft-date") || "" : "");
  const [recurrenceDraft, setRecurrenceDraft] = useState(() => draftFromRecurrence());
  const [adding, setAdding] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [todayKey, setTodayKey] = useState(() => localDateKey(Date.now()));
  const [displayLimit, setDisplayLimit] = useState(240);
  const [filter, setFilter] = useState<"all" | "today" | "overdue" | "future" | "completed">("all");
  const todayReference = timestampForLocalDateKey(todayKey);
  const todayStart = todayReference - 12 * 3_600_000;
  const tomorrowStart = todayReference + 12 * 3_600_000;
  const tasks = useLiveQuery(async () => {
    const hidden = await getHiddenTaskIds();
    const [today, overdue, future, completed] = await Promise.all([
      db.tasks.where("[doneKey+scheduleKey]").between(["active", todayStart], ["active", tomorrowStart], true, false).filter((task) => !hidden.has(task.id) && !task.parentTaskId).limit(displayLimit).toArray(),
      db.tasks.where("[doneKey+scheduleKey]").between(["active", Dexie.minKey], ["active", todayStart], true, false).reverse().filter((task) => !hidden.has(task.id) && !task.parentTaskId).limit(displayLimit).toArray(),
      db.tasks.where("[doneKey+scheduleKey]").between(["active", tomorrowStart], ["active", Number.MAX_SAFE_INTEGER], true, true).filter((task) => !hidden.has(task.id) && !task.parentTaskId).limit(displayLimit).toArray(),
      readCompletedRootTasks(hidden, displayLimit),
    ]);
    const roots = [...new Map([...today, ...overdue, ...future, ...completed].map((task) => [task.id, task])).values()];
    const all = new Map(roots.map((task) => [task.id, task]));
    let frontier = roots.map((task) => task.id);
    while (frontier.length) {
      const children = await db.tasks.where("parentTaskId").anyOf(frontier).filter((task) => !hidden.has(task.id)).toArray();
      const next: string[] = [];
      children.forEach((task) => { if (!all.has(task.id)) { all.set(task.id, task); next.push(task.id); } });
      frontier = next;
    }
    return [...all.values()];
  }, [displayLimit, todayStart, tomorrowStart], []);
  const taskCounts = useLiveQuery(async () => {
    const hidden = await getHiddenTaskIds();
    const [active, completed, today, overdue, noDate] = await Promise.all([
      db.tasks.where("doneKey").equals("active").filter((task) => !hidden.has(task.id) && !task.parentTaskId).count(),
      db.tasks.where("doneKey").equals("done").filter((task) => !hidden.has(task.id) && !task.parentTaskId).count(),
      db.tasks.where("[doneKey+scheduleKey]").between(["active", todayStart], ["active", tomorrowStart], true, false).filter((task) => !hidden.has(task.id) && !task.parentTaskId).count(),
      db.tasks.where("[doneKey+scheduleKey]").between(["active", Dexie.minKey], ["active", todayStart], true, false).filter((task) => !hidden.has(task.id) && !task.parentTaskId).count(),
      db.tasks.where("[doneKey+scheduleKey]").equals(["active", Number.MAX_SAFE_INTEGER]).filter((task) => !hidden.has(task.id) && !task.parentTaskId).count(),
    ]);
    const future = Math.max(0, active - today - overdue - noDate);
    return { active, completed, today, overdue, future, noDate };
  }, [todayStart, tomorrowStart], { active: 0, completed: 0, today: 0, overdue: 0, future: 0, noDate: 0 });
  const { intlLocale, language, t } = useI18n();
  const taskCopy = getTaskEnhancementCopy(language);
  const hierarchyCopy = getTaskHierarchyCopy(language);
  const rootTasks = useMemo(() => tasks.filter((task) => !task.parentTaskId), [tasks]);
  const timeline = useMemo(() => groupTasksByTimeline(rootTasks, timestampForLocalDateKey(todayKey)), [rootTasks, todayKey]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string, TaskRecord[]>();
    tasks.forEach((task) => { if (task.parentTaskId) map.set(task.parentTaskId, [...(map.get(task.parentTaskId) || []), task]); });
    map.forEach((children) => children.sort((left, right) => left.createdAt - right.createdAt));
    return map;
  }, [tasks]);
  const activeCount = taskCounts.active;
  const todayDate = new Date(timestampForLocalDateKey(todayKey));
  const displayedTaskIds = useMemo(() => new Set([
    ...timeline.today,
    ...timeline.overdue.flatMap((group) => group.tasks),
    ...timeline.future.flatMap((group) => group.tasks),
    ...timeline.noDate,
    ...timeline.completed,
  ].slice(0, displayLimit).map((task) => task.id)), [displayLimit, timeline]);
  const loadMoreLabel = ({ "zh-TW": "顯示更多待辦", "zh-CN": "显示更多待办", en: "Show more tasks", ja: "さらに表示", ko: "더 보기" } as const)[language];
  const filterLabels = ({
    "zh-TW": { all: "全部", today: "今天", overdue: "已過期", future: "接下來", completed: "已完成", todayProgress: (done: number, total: number) => `進度 ${done}/${total}` },
    "zh-CN": { all: "全部", today: "今天", overdue: "已过期", future: "接下来", completed: "已完成", todayProgress: (done: number, total: number) => `进度 ${done}/${total}` },
    en: { all: "All", today: "Today", overdue: "Overdue", future: "Upcoming", completed: "Completed", todayProgress: (done: number, total: number) => `${done}/${total} done` },
    ja: { all: "すべて", today: "今日", overdue: "期限切れ", future: "これから", completed: "完了", todayProgress: (done: number, total: number) => `${done}/${total} 完了` },
    ko: { all: "전체", today: "오늘", overdue: "기한 지남", future: "예정", completed: "완료됨", todayProgress: (done: number, total: number) => `${done}/${total} 완료` },
  } as const)[language];
  const totalTasks = activeCount + taskCounts.completed;

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = localDateKey(Date.now());
      setTodayKey((current) => current === next ? current : next);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => { if (isAndroid()) { localStorage.setItem("chengjing-task-draft",value); localStorage.setItem("chengjing-task-draft-date",dueDate); } }, [value,dueDate]);
  useEffect(() => { if (tasks) void materializeRecurringTasks().catch((error) => console.error("Unable to advance recurring tasks", error)); }, [todayKey, tasks]);

  const recurrence = ruleFromDraft(recurrenceDraft);
  const recurrenceStart = Math.max(dueDateInputToTimestamp(dueDate) || Date.now(), Date.now());
  const displayedDueDate = recurrence ? localDateKey(firstRecurringDate(recurrence, recurrenceStart)) : dueDate;

  async function addTask(event: React.FormEvent) {
    event.preventDefault();
    const title = value.trim();
    if (!title || adding) return;
    setAdding(true);setSaveError("");
    const timestamp = Date.now();
    try {
    const id = crypto.randomUUID();
    const dueAt = recurrence ? firstRecurringDate(recurrence, Math.max(dueDateInputToTimestamp(dueDate) || timestamp, timestamp)) : dueDateInputToTimestamp(dueDate);
    await db.tasks.add({ id, title, done: false, recurrence, recurrenceSeriesId: recurrence ? id : undefined, dueAt, createdAt: timestamp, updatedAt: timestamp });
    setValue("");
    setDueDate("");
    setRecurrenceDraft(draftFromRecurrence());
    } catch(error) { setSaveError(error instanceof Error ? error.message : String(error)); }
    finally { setAdding(false); }
  }

  function formatMonthDay(timestamp: number) {
    return new Intl.DateTimeFormat(intlLocale, { month: "long", day: "numeric" }).format(timestamp);
  }

  function formatWeekday(timestamp: number) {
    return new Intl.DateTimeFormat(intlLocale, { weekday: "long" }).format(timestamp);
  }

  function descendantProgress(taskId: string) {
    const visited = new Set<string>();
    let frontier = [...(childrenByParent.get(taskId) || [])];
    let done = 0;
    while (frontier.length) {
      const child = frontier.shift()!;
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      if (child.done) done += 1;
      frontier.push(...(childrenByParent.get(child.id) || []));
    }
    return { done, total: visited.size };
  }

  function taskRow(task: TaskRecord, meta: string, extraClass = "", depth = 0) {
    const progress = descendantProgress(task.id);
    return <article key={task.id} data-task-id={task.id} data-task-depth={depth} style={{ "--task-depth": Math.min(depth, 4) } as CSSProperties} className={`${task.done ? "is-done" : ""} ${depth ? "is-subtask" : ""} ${extraClass}`.trim()} onContextMenu={(event) => showContextMenuFromPointer(event, { kind: "task", id: task.id })}>
      <button type="button" className="task-check" aria-label={task.done ? t("tasks.reopen") : t("tasks.markDone")} onClick={() => setTaskDone(task.id, !task.done)}>{task.done ? <CheckCircle2 size={19} /> : <Circle size={19} />}</button>
      <span><b>{task.title}</b><small>{depth > 0 && <em className="task-subtask-label"><ListTree size={11} />{hierarchyCopy.subtask}</em>}{task.dueAt && <><CalendarDays size={12} />{meta}</>}{!task.dueAt && <><Clock3 size={12} />{meta}</>}{task.recurrence && <em className="task-recurrence-label" aria-label={language.startsWith("zh") ? "循環任務" : "Recurring task"}><Repeat2 size={11} />{task.recurrence.frequency === "daily" ? (language.startsWith("zh") ? "每天" : "Daily") : task.recurrence.frequency === "weekly" ? (language.startsWith("zh") ? "每週" : "Weekly") : (language.startsWith("zh") ? `每月 ${task.recurrence.day} 日` : `Monthly · ${task.recurrence.day}`)}</em>}{task.cardId && <em><FileText size={11} />{taskCopy.fromNote}</em>}{progress.total > 0 && <em className="task-subtask-progress"><ListTree size={11} />{hierarchyCopy.progress(progress.done, progress.total)}</em>}</small></span>
      <button className="task-more" type="button" aria-label={`${task.title} · ${t("nav.primary")}`} onClick={event=>{event.stopPropagation();const rect=event.currentTarget.getBoundingClientRect();showContextMenu({kind:"task",id:task.id},rect.right,rect.bottom)}}><MoreHorizontal size={18}/></button>
    </article>;
  }

  function taskBranch(root: TaskRecord, meta: string, extraClass = "") {
    const rows: Array<{ task: TaskRecord; depth: number }> = [];
    const visited = new Set<string>();
    const visit = (task: TaskRecord, depth: number) => {
      if (visited.has(task.id)) return;
      visited.add(task.id);
      rows.push({ task, depth });
      (childrenByParent.get(task.id) || []).forEach((child) => visit(child, depth + 1));
    };
    visit(root, 0);
    return rows.map(({ task, depth }) => taskRow(task, depth === 0 ? meta : (task.dueAt ? formatMonthDay(task.dueAt) : t("tasks.noDue")), depth === 0 ? extraClass : "", depth));
  }

  function dateGroup(group: TaskDateGroup, kind: "overdue" | "future") {
    const visibleTasks = group.tasks.filter((task) => displayedTaskIds.has(task.id));
    if (!visibleTasks.length) return null;
    const title = group.distanceDays === 1 ? taskCopy.tomorrow : formatMonthDay(group.date);
    return <section className="task-date-segment" key={group.key} data-task-date={group.key}>
      <header><div><b>{title}</b><span>{formatWeekday(group.date)}</span></div><small>{taskCopy.taskCount(group.tasks.length)}</small></header>
      <div>{visibleTasks.map((task) => taskBranch(task, kind === "overdue" ? taskCopy.overdueDays(Math.abs(group.distanceDays)) : taskCopy.dueInDays(group.distanceDays)))}</div>
    </section>;
  }

  return (
    <div className="page-scroll standard-page narrow-page tasks-page">
      <header className="page-intro"><div><span>{t("tasks.eyebrow")}</span><h2>{t("tasks.remaining", { count: activeCount })}</h2><p>{t("tasks.description")}</p></div></header>

      <form className="task-add" onSubmit={addTask}>
        <label className="task-add-main"><Plus size={17} /><input value={value} onChange={(event) => setValue(event.target.value)} placeholder={t("tasks.placeholder")} /></label>
        <div className="task-add-actions"><TaskDatePicker value={displayedDueDate} clearable={!recurrence} onChange={(date) => { setDueDate(date); setRecurrenceDraft((draft) => draftWithSelectedDate(draft, date)); }} label={taskCopy.dueOptional} /><TaskRecurrencePicker value={recurrenceDraft} onChange={setRecurrenceDraft} /><button type="submit" disabled={!value.trim()||adding}>{t("tasks.add")}</button></div>
      </form>
      {saveError && <p role="alert">{saveError}</p>}

      {totalTasks > 0 && (
        <div className="task-filter-pills" role="tablist" aria-label={t("nav.tasks")}>
          <button type="button" role="tab" aria-selected={filter === "all"} className={filter === "all" ? "is-active" : ""} onClick={() => setFilter("all")}><span>{filterLabels.all}</span><b>{activeCount}</b></button>
          <button type="button" role="tab" aria-selected={filter === "today"} className={filter === "today" ? "is-active" : ""} onClick={() => setFilter("today")}><span>{filterLabels.today}</span><b>{taskCounts.today}</b></button>
          {taskCounts.overdue > 0 && <button type="button" role="tab" aria-selected={filter === "overdue"} className={filter === "overdue" ? "is-active" : ""} onClick={() => setFilter("overdue")}><span>{filterLabels.overdue}</span><b>{taskCounts.overdue}</b></button>}
          {taskCounts.future > 0 && <button type="button" role="tab" aria-selected={filter === "future"} className={filter === "future" ? "is-active" : ""} onClick={() => setFilter("future")}><span>{filterLabels.future}</span><b>{taskCounts.future}</b></button>}
          {taskCounts.completed > 0 && <button type="button" role="tab" aria-selected={filter === "completed"} className={filter === "completed" ? "is-active" : ""} onClick={() => setFilter("completed")}><span>{filterLabels.completed}</span><b>{taskCounts.completed}</b></button>}
        </div>
      )}

      <div className="task-groups task-timeline">
        {(filter === "all" || filter === "today") && <section className="task-section task-today-segment" data-task-segment="today">
          <header>
            <div className="task-today-date"><b>{todayDate.getDate()}</b><span>{formatWeekday(todayDate.getTime())}</span></div>
            <div className="task-section-copy"><span><Sunrise size={14} />{taskCopy.todayTitle}</span><h3>{taskCopy.todayLead}</h3></div>
            <strong>{taskCopy.taskCount(taskCounts.today)}</strong>
          </header>
          {totalTasks > 0 && taskCounts.completed > 0 && (
            <div className="task-today-progress">
              <div aria-hidden="true"><i style={{ width: `${Math.round((taskCounts.completed / totalTasks) * 100)}%` }} /></div>
              <span>{filterLabels.todayProgress(taskCounts.completed, totalTasks)}</span>
            </div>
          )}
          {taskCounts.today > 0 ? <div className="task-section-list">{timeline.today.filter((task) => displayedTaskIds.has(task.id)).map((task) => taskBranch(task, taskCopy.dueToday, "is-today"))}</div> : <div className="task-section-empty"><Check size={17} /><span>{totalTasks === 0 ? t("tasks.none") : taskCopy.todayEmpty}</span></div>}
        </section>}

        {(filter === "all" || filter === "overdue") && taskCounts.overdue > 0 && <section className="task-section task-overdue-segment" data-task-segment="overdue">
          <header className="task-section-heading"><span><AlertTriangle size={15} /></span><div><h3>{taskCopy.overdueTitle}</h3><p>{taskCopy.overdueLead}</p></div><strong>{taskCopy.taskCount(taskCounts.overdue)}</strong></header>
          <div className="task-date-stack">{timeline.overdue.map((group) => dateGroup(group, "overdue"))}</div>
        </section>}

        {(filter === "all" || filter === "future") && taskCounts.future > 0 && <section className="task-section task-future-segment" data-task-segment="future">
          <header className="task-section-heading"><span><CalendarDays size={15} /></span><div><h3>{taskCopy.futureTitle}</h3><p>{taskCopy.futureLead}</p></div><strong>{taskCopy.taskCount(taskCounts.future)}</strong></header>
          <div className="task-date-stack">{timeline.future.map((group) => dateGroup(group, "future"))}</div>
        </section>}

        {filter === "all" && taskCounts.noDate > 0 && <section className="task-section task-no-date-segment" data-task-segment="no-date">
          <header className="task-section-heading"><span><Clock3 size={15} /></span><div><h3>{taskCopy.noDateTitle}</h3><p>{taskCopy.noDateLead}</p></div><strong>{taskCopy.taskCount(taskCounts.noDate)}</strong></header>
          <div className="task-section-list">{timeline.noDate.filter((task) => displayedTaskIds.has(task.id)).map((task) => taskBranch(task, t("tasks.noDue")))}</div>
        </section>}

        {(filter === "all" || filter === "completed") && taskCounts.completed > 0 && <section className="task-section task-completed-segment" data-task-segment="completed">
          <header className="task-section-heading"><span><CheckCircle2 size={15} /></span><div><h3>{t("tasks.completed")}</h3><p>{taskCopy.completedLead}</p></div><strong>{taskCopy.taskCount(taskCounts.completed)}</strong></header>
          <div className="task-section-list">{timeline.completed.filter((task) => displayedTaskIds.has(task.id)).map((task) => taskBranch(task, t("tasks.completed")))}</div>
        </section>}

        {displayedTaskIds.size < taskCounts.active + taskCounts.completed && <button type="button" className="content-load-more" onClick={() => setDisplayLimit((value) => value + 240)}>{loadMoreLabel}</button>}
      </div>
    </div>
  );
}
