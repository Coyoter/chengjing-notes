import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { mobileMotion } from "./lib/mobileMotion";
import { db, pruneAllCardVersions, pruneLegacyDemoSourceCard, pruneUntouchedJournalDrafts, seedDatabase } from "./db";
import { getHealthCopy } from "./lib/healthCopy";
import { hasPersistedLanguagePreference, useAppStore } from "./store";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { Workspace, preloadWorkspaceView } from "./components/Workspace";
import { androidCall } from "./platform/android";
import { CommandPalette } from "./components/CommandPalette";
import { GlobalContextMenu } from "./components/GlobalContextMenu";
import { UpdateManager } from "./components/UpdateManager";
import { AutoBackupManager } from "./components/AutoBackupManager";
import { CommunityNotificationManager } from "./components/CommunityNotificationManager";
import { SharedBrainSyncManager } from "./components/SharedBrainSyncManager";
import type { ThemeMode } from "./types";
import markUrl from "./assets/mark.svg";
import "dayjs/locale/zh-tw";
import "dayjs/locale/zh-cn";
import "dayjs/locale/ja";
import "dayjs/locale/ko";
import { useI18n } from "./hooks/useI18n";
import { syncPendingCardTasks } from "./lib/taskSync";
import { useUpdateStore } from "./updateStore";
import { initializeGlobalHistory, redoGlobalAction, runWithoutGlobalHistory, undoGlobalAction } from "./lib/globalHistory";
import { migrateLegacyAttachments } from "./lib/attachments";
import { scrollIntoViewWhenReady } from "./lib/utils";
import { MobileChrome } from "./components/MobileChrome";
import { migrateLegacyFragments } from "./lib/captureCards";
import { CaptureMigrationManager } from "./components/CaptureMigrationManager";
import { SyncManager } from "./components/SyncSettings";
import { useLocalOnly } from "./lib/localOnly";

let workspaceBootstrap: Promise<void> | null = null;
const CardEditorPanel = lazy(() => import("./components/CardEditorPanel").then((module) => ({ default: module.CardEditorPanel })));
const AIPanel = lazy(() => import("./components/AIPanel").then((module) => ({ default: module.AIPanel })));
const WishPoolPanel = lazy(() => import("./components/WishPoolPanel").then((module) => ({ default: module.WishPoolPanel })));
const CreateCardModal = lazy(() => import("./components/CreateCardModal").then((module) => ({ default: module.CreateCardModal })));
const ImportModal = lazy(() => import("./components/ImportModal").then((module) => ({ default: module.ImportModal })));

function prepareWorkspace() {
  if (!workspaceBootstrap) workspaceBootstrap = seedDatabase().then(async () => {
    await migrateLegacyFragments();
    const sweep = window.chengjing?.attachments?.sweepPending;
    const pending = await window.chengjing?.attachments?.pendingPaths?.().catch(() => []) || [];
    if (sweep && pending.length) {
      const paths = new Set(pending);
      const attachments = await db.attachments.where("storage").equals("file").filter((item) => Boolean(item.relativePath && paths.has(item.relativePath))).toArray();
      await sweep(attachments.map((item) => item.relativePath).filter(Boolean) as string[]).catch((error) => console.error("Attachment cleanup failed", error));
    }
  });
  return workspaceBootstrap;
}

function scheduleWorkspaceMaintenance() {
  const task = () => void (async () => {
    await migrateLegacyAttachments();
    await runWithoutGlobalHistory(() => pruneLegacyDemoSourceCard());
    await syncPendingCardTasks(40, true);
    const state = useAppStore.getState();
    await runWithoutGlobalHistory(() => pruneUntouchedJournalDrafts(state.view === "journal" ? state.journalDate : undefined));
    await pruneAllCardVersions();
  })().catch((error) => console.error("Workspace maintenance failed", error));
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(task, { timeout: 8_000 });
  else window.setTimeout(task, 1_200);
}

function applyTheme(theme: ThemeMode) {
  document.documentElement.dataset.themeMode = theme;
  const resolved = theme === "system"
    ? (window.chengjing?.platform==="android" && document.documentElement.dataset.systemTheme ? document.documentElement.dataset.systemTheme : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : theme;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved === "light" ? "light" : "dark";
}

export function App() {
  const localOnly = useLocalOnly();
  const android=window.chengjing?.platform==="android";
  const reducedMotion=useReducedMotion();
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState("");
  const nativeReadySent=useRef(false);
  const theme = useAppStore((state) => state.theme);
  const language = useAppStore((state) => state.language);
  const fontScale = useAppStore((state) => state.fontScale);
  const rightPanel = useAppStore((state) => state.rightPanel);
  const view = useAppStore((state) => state.view);
  const selectedCardId = useAppStore((state) => state.selectedCardId);
  const createCardOpen = useAppStore((state) => state.createCardOpen);
  const importOpen = useAppStore((state) => state.importOpen);
  const [createCardLoaded, setCreateCardLoaded] = useState(false);
  const [importLoaded, setImportLoaded] = useState(false);
  const [cardZenMode, setCardZenMode] = useState(false);
  const setCommandOpen = useAppStore((state) => state.setCommandOpen);
  const setCreateCardOpen = useAppStore((state) => state.setCreateCardOpen);
  const setImportOpen = useAppStore((state) => state.setImportOpen);
  const setLanguage = useAppStore((state) => state.setLanguage);
  const { t } = useI18n();
  const healthCopy = getHealthCopy(language);
  useEffect(()=>{
    if(!android||nativeReadySent.current||(!ready&&!startupError))return;
    let active=true;
    void (ready?preloadWorkspaceView(view):Promise.resolve()).catch(()=>{}).then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(!active)return;nativeReadySent.current=true;void androidCall("app.ready").catch(()=>{});
    })));
    return()=>{active=false;};
  },[android,ready,startupError,view]);

  useEffect(() => {
    prepareWorkspace().then(initializeGlobalHistory).then(() => {
      setReady(true);
      scheduleWorkspaceMaintenance();
    }).catch((error) => setStartupError(error instanceof Error ? error.message : String(error)));
  }, []);

  useEffect(() => {
    if (!ready || !window.chengjing?.mcp) return;
    const dispose = window.chengjing.mcp.onWorkspaceRequest(async (request) => {
      try {
        const { handleMcpWorkspaceRequest } = await import("./lib/mcpWorkspace");
        const result = await handleMcpWorkspaceRequest(request);
        await window.chengjing?.mcp?.respond({ requestId: request.requestId, result });
      } catch (error) {
        await window.chengjing?.mcp?.respond({ requestId: request.requestId, error: error instanceof Error ? error.message : "mcp-workspace-failed" });
      }
    });
    const readyTimer = window.setTimeout(() => void window.chengjing?.mcp?.rendererReady(), 650);
    return () => { window.clearTimeout(readyTimer); dispose(); };
  }, [ready]);

  useEffect(() => {
    if (hasPersistedLanguagePreference()) return;
    void window.chengjing?.app?.getPreferredLanguage?.().then((preferred) => setLanguage(preferred.language)).catch(() => {});
  }, [setLanguage]);

  useEffect(() => {
    applyTheme(theme);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => theme === "system" && applyTheme(theme);
    media.addEventListener("change", listener);
    window.addEventListener("chengjing:system-theme",listener);
    return () => {media.removeEventListener("change", listener);window.removeEventListener("chengjing:system-theme",listener);};
  }, [theme]);

  useEffect(() => {
    document.documentElement.style.setProperty("--font-scale", String(fontScale));
    document.documentElement.dataset.fontScale = String(Math.round(fontScale * 100));
  }, [fontScale]);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.language = language;
    document.documentElement.dataset.platform = window.chengjing?.platform || "web";
    void window.chengjing?.app?.setLanguage?.(language);
  }, [language]);

  useEffect(() => {
    const apply = (value: { fullscreen: boolean; topSafeInset?: number; zoomFactor?: number }) => {
      document.documentElement.dataset.windowFullscreen = String(Boolean(value.fullscreen));
      const zoom = value.zoomFactor && value.zoomFactor > 0 ? value.zoomFactor : 1;
      const inset = value.fullscreen ? Math.max(0, value.topSafeInset || 0) / zoom : 0;
      document.documentElement.dataset.fullscreenMenuOccluded = String(inset > 0);
      document.documentElement.style.setProperty("--mac-fullscreen-menu-inset", `${inset}px`);
    };
    void window.chengjing?.app?.getWindowState?.().then(apply).catch(() => apply({ fullscreen: false }));
    const dispose = window.chengjing?.app?.onWindowState?.(apply);
    return () => dispose?.();
  }, []);

  useEffect(() => {
    let lastProtectedProbe = 0;
    const refresh = () => {
      if (window.chengjing?.platform === "darwin" && document.documentElement.dataset.windowFullscreen === "true") window.chengjing.app.refreshWindowLayout?.();
    };
    const pointer = (event: PointerEvent) => { if (event.relatedTarget === null) refresh(); };
    const protectedPointer = () => {
      if (document.documentElement.dataset.fullscreenMenuOccluded !== "true" || performance.now() - lastProtectedProbe < 500) return;
      lastProtectedProbe = performance.now(); refresh();
    };
    const visibility = () => { if (!document.hidden) refresh(); };
    window.addEventListener("pointerover", pointer);
    window.addEventListener("pointermove", protectedPointer);
    window.addEventListener("focus", refresh);
    window.addEventListener("resize", refresh);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pointerover", pointer); window.removeEventListener("pointermove", protectedPointer); window.removeEventListener("focus", refresh); window.removeEventListener("resize", refresh); document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const editing = Boolean(target?.isContentEditable || target?.closest("input, textarea, select, [contenteditable='true']"));
      const command = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (command && !event.altKey && key === "w") {
        event.preventDefault();
        void window.chengjing?.app?.closeMain?.();
        return;
      }
      if (command && !event.altKey && !editing && (key === "z" || key === "x")) {
        event.preventDefault();
        if (view === "boards") window.dispatchEvent(new CustomEvent("chengjing:board-history", { detail: key === "z" ? "undo" : "redo" }));
        else void (key === "z" ? undoGlobalAction() : redoGlobalAction());
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen(true);
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        setCreateCardOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    const dispose = window.chengjing?.onShortcut?.((value) => {
      if (value === "new-card") setCreateCardOpen(true);
      if (value === "command") setCommandOpen(true);
      if (value === "export") setImportOpen(true);
      if (value === "check-update") {
        useAppStore.getState().setView("settings");
        scrollIntoViewWhenReady("update-settings", { behavior: "smooth", block: "center" });
        void useUpdateStore.getState().check(false);
      }
    });
    return () => {
      window.removeEventListener("keydown", onKey);
      dispose?.();
    };
  }, [setCommandOpen, setCreateCardOpen, setImportOpen, view]);

  useEffect(() => { if (createCardOpen) setCreateCardLoaded(true); }, [createCardOpen]);
  useEffect(() => { if (importOpen) setImportLoaded(true); }, [importOpen]);
  useEffect(() => { if (!selectedCardId) setCardZenMode(false); }, [selectedCardId]);
  useEffect(() => {
    if (!cardZenMode) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setCardZenMode(false); };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [cardZenMode]);

  if (!ready) {
    if(android&&!startupError)return <main className="android-launch-placeholder" aria-label={t("app.launchAria")} aria-busy="true"/>;
    return (
      <main className="launch-screen" aria-label={t("app.launchAria")}>
        <img src={markUrl} alt="" />
        <div>
          <strong>澄境</strong>
          <span>{startupError ? healthCopy.startupError : t("app.loading")}</span>
          {startupError && <><button type="button" className="primary-button" onClick={() => window.location.reload()}>{healthCopy.retry}</button><details className="launch-error-details"><summary>{healthCopy.details}</summary><p>{startupError}</p></details></>}
        </div>
      </main>
    );
  }

  return (
    <div className="app-shell">
      {window.chengjing?.platform === "android" && <MobileChrome />}
      <Sidebar />
      <div className="app-main">
        <TopBar />
        <Workspace />
        <AnimatePresence>
          {selectedCardId && (
            <motion.section
              className={`card-focus-layer${cardZenMode ? " is-zen" : ""}`}
              initial={android && reducedMotion ? false : android ? { opacity: 1, x: "100%" } : { opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0, x: 0 }}
              exit={window.chengjing?.platform === "android" ? { opacity: 1, x: "100%" } : { opacity: 0, y: 4 }}
              transition={android ? reducedMotion ? mobileMotion.reduced : mobileMotion.sheet : { duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <Suspense fallback={null}><CardEditorPanel zenMode={cardZenMode} onToggleZen={() => setCardZenMode((value) => !value)} /></Suspense>
            </motion.section>
          )}
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {!localOnly && rightPanel !== "none" && (
          <motion.aside
            className="right-panel"
            initial={android && reducedMotion ? false : { x: android ? 36 : 24, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 20, opacity: 0 }}
            transition={android ? reducedMotion ? mobileMotion.reduced : mobileMotion.sheet : { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <Suspense fallback={null}>{rightPanel === "ai" ? <AIPanel /> : <WishPoolPanel />}</Suspense>
          </motion.aside>
        )}
      </AnimatePresence>
      <CommandPalette />
      {createCardLoaded && <Suspense fallback={null}><CreateCardModal /></Suspense>}
      {importLoaded && <Suspense fallback={null}><ImportModal /></Suspense>}
      <GlobalContextMenu />
      <UpdateManager />
      <AutoBackupManager />
      <CaptureMigrationManager />
      {!localOnly && <><SyncManager /><CommunityNotificationManager /><SharedBrainSyncManager /></>}
    </div>
  );
}
