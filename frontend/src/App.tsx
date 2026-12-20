import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowDownToLine,
  AudioLines,
  Check,
  CircleCheck,
  Clock3,
  ExternalLink,
  FileVideo,
  FolderOpen,
  HardDrive,
  Headphones,
  History,
  LoaderCircle,
  Moon,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sun,
  Trash2,
  Video,
  X,
} from "lucide-react";

type View = "download" | "queue" | "library" | "settings";
type Mode = "video" | "audio";
type BrowserName = "edge" | "chrome" | "firefox";

type Resolution = { height: string | number; label: string; ext: string };
type AudioOption = { code: string; format: string; quality: string; label: string };
type Media = {
  title: string;
  uploader: string;
  platform: string;
  media_type: string;
  duration_digital: string;
  duration_readable: string;
  thumbnail: string;
  views?: string | null;
  date?: string | null;
  max_quality: string;
  webpage_url: string;
  is_playlist: boolean;
  entries_count: number;
  video_resolutions: Resolution[];
  audio_options: AudioOption[];
};
type Job = {
  job_id: string;
  url: string;
  title: string;
  thumbnail: string;
  status: string;
  progress: number;
  speed: string;
  eta: string;
  downloaded: string;
  total: string;
  filename: string;
  filepath: string;
  download_dir: string;
  error: string;
};
type HistoryItem = {
  id: string;
  title: string;
  thumbnail: string;
  filename: string;
  filepath: string;
  format: string;
  size: string;
  date: string;
  mode: Mode;
};
type Settings = { app_version: string; download_dir: string; ffmpeg_detected: boolean };
type Toast = { id: number; message: string; kind: "success" | "error" | "info" };
type ApiResult<T> = T & { success?: boolean; detail?: string; error?: string };

async function api<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  const response = await fetch(url, init);
  const data = (await response.json().catch(() => ({}))) as ApiResult<T>;
  if (!response.ok || data.success === false) {
    const message = data.detail || data.error || `Não foi possível concluir o pedido (${response.status}).`;
    throw new Error(message);
  }
  return data;
}

function formatStatus(status: string) {
  const labels: Record<string, string> = {
    queued: "Na fila",
    downloading: "A transferir",
    converting: "A processar",
    finished: "Concluído",
    error: "Falhou",
    cancelled: "Cancelado",
  };
  return labels[status] || "Na fila";
}

function thumbnailUrl(raw: string) {
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return `/api/proxy-image?url=${encodeURIComponent(parsed.href)}`;
  } catch {
    return "";
  }
}

function App() {
  const [view, setView] = useState<View>("download");
  const [theme, setTheme] = useState(() => localStorage.getItem("download_theme") === "dark" ? "dark" : "light");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [url, setUrl] = useState("");
  const [media, setMedia] = useState<Media | null>(null);
  const [mode, setMode] = useState<Mode>("video");
  const [quality, setQuality] = useState("best");
  const [container, setContainer] = useState("mp4");
  const [audioCode, setAudioCode] = useState("mp3_320");
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [showAllJobs, setShowAllJobs] = useState(false);
  const [useBrowserSession, setUseBrowserSession] = useState(false);
  const [browser, setBrowser] = useState<BrowserName>("edge");
  const [darkMode, setDarkMode] = useState(theme === "dark");
  const inputRef = useRef<HTMLInputElement>(null);
  const consentRef = useRef("");
  const toastSequence = useRef(0);

  const notify = useCallback((message: string, kind: Toast["kind"] = "info") => {
    const id = ++toastSequence.current;
    setToasts((current) => [...current, { id, message, kind }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4300);
  }, []);

  const loadSettings = useCallback(async () => {
    const data = await api<Settings>("/api/settings");
    setSettings(data);
  }, []);

  const loadJobs = useCallback(async () => {
    const data = await api<{ jobs: Job[] }>("/api/jobs");
    setJobs(data.jobs || []);
  }, []);

  const loadHistory = useCallback(async () => {
    const data = await api<{ history: HistoryItem[] }>("/api/history");
    setHistory(data.history || []);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("download_theme", theme);
  }, [theme]);

  useEffect(() => {
    void Promise.all([loadSettings(), loadJobs(), loadHistory()]).catch((error: Error) => notify(error.message, "error"));
    const interval = window.setInterval(() => {
      void loadJobs().catch(() => undefined);
    }, 1400);
    return () => window.clearInterval(interval);
  }, [loadHistory, loadJobs, loadSettings, notify]);

  const activeCount = useMemo(() => jobs.filter((job) => ["queued", "downloading", "converting"].includes(job.status)).length, [jobs]);
  const completedCount = useMemo(() => jobs.filter((job) => ["finished", "error", "cancelled"].includes(job.status)).length, [jobs]);
  const shownJobs = showAllJobs ? jobs : jobs.slice(0, 12);

  const confirmSession = useCallback((target: string, selectedBrowser: BrowserName) => {
    try {
      const host = new URL(target).hostname;
      const browserLabels: Record<BrowserName, string> = { edge: "Microsoft Edge", chrome: "Google Chrome", firefox: "Mozilla Firefox" };
      return window.confirm(
        `O download. vai ler cookies aplicáveis do ${browserLabels[selectedBrowser]} e usá-los no site ${host}. Isto pode permitir acesso como a tua sessão iniciada. Queres continuar?`,
      );
    } catch {
      notify("Introduz uma ligação válida antes de usar a sessão do navegador.", "error");
      return false;
    }
  }, [notify]);

  const analyze = async () => {
    const target = url.trim();
    if (!target) {
      inputRef.current?.focus();
      notify("Cola uma ligação para começar.", "info");
      return;
    }
    let consentKey = "";
    if (useBrowserSession) {
      if (!confirmSession(target, browser)) return;
      consentKey = `${target}|${browser}`;
    }
    setLoading(true);
    setMedia(null);
    try {
      const query = new URLSearchParams({ url: target });
      if (useBrowserSession) query.set("browser_cookies", browser);
      const result = await api<{ data: Media }>(`/api/inspect?${query}`);
      setMedia(result.data);
      setQuality("best");
      setAudioCode(result.data.audio_options?.[0]?.code || "mp3_320");
      consentRef.current = consentKey;
      notify("Ligação analisada. Escolhe o formato e destino.", "success");
    } catch (error) {
      consentRef.current = "";
      notify((error as Error).message, "error");
    } finally {
      setLoading(false);
    }
  };

  const startDownload = async () => {
    if (!media || starting) return;
    const target = media.webpage_url || url.trim();
    const consentKey = `${target}|${browser}`;
    if (useBrowserSession && consentRef.current !== consentKey) {
      if (!confirmSession(target, browser)) return;
      consentRef.current = consentKey;
    }
    const selectedAudio = media.audio_options?.find((option) => option.code === audioCode) || media.audio_options?.[0];
    const payload = {
      url: target,
      mode,
      title: media.title,
      thumbnail: media.thumbnail,
      download_dir: settings?.download_dir,
      embed_thumbnail: true,
      embed_metadata: true,
      ...(useBrowserSession ? { browser_cookies: browser } : {}),
      ...(mode === "audio"
        ? { audio_format: selectedAudio?.format || "mp3", audio_quality: selectedAudio?.quality || "320k" }
        : { quality, container }),
    };
    setStarting(true);
    try {
      await api<{ job_id: string }>("/api/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      notify("Transferência adicionada à fila.", "success");
      setMedia(null);
      setUrl("");
      consentRef.current = "";
      setView("queue");
      await loadJobs();
    } catch (error) {
      notify((error as Error).message, "error");
    } finally {
      setStarting(false);
    }
  };

  const pasteLink = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (value.trim()) {
        setUrl(value.trim());
        inputRef.current?.focus();
      }
    } catch {
      inputRef.current?.focus();
      notify("Não foi possível ler a área de transferência. Cola a ligação no campo.", "info");
    }
  };

  const cancelJob = async (id: string) => {
    try {
      await api(`/api/cancel/${encodeURIComponent(id)}`, { method: "POST" });
      await loadJobs();
      notify("A transferência foi cancelada.", "info");
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const removeJob = async (id: string) => {
    try {
      await api(`/api/remove/${encodeURIComponent(id)}`, { method: "POST" });
      await loadJobs();
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const clearCompleted = async () => {
    try {
      const result = await api<{ removed: number }>("/api/clear-completed", { method: "POST" });
      await loadJobs();
      notify(`${result.removed || 0} transferência(s) removida(s) da lista.`, "success");
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const removeHistoryItem = async (id: string) => {
    try {
      await api(`/api/history/${encodeURIComponent(id)}`, { method: "DELETE" });
      await loadHistory();
      notify("Registo removido. O ficheiro continua guardado.", "success");
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const clearHistory = async () => {
    if (!window.confirm("Limpar todos os registos da biblioteca? Os ficheiros no computador não serão apagados.")) return;
    try {
      const result = await api<{ removed: number }>("/api/history/clear", { method: "POST" });
      setHistory([]);
      notify(`${result.removed || 0} registo(s) removido(s). Os ficheiros continuam guardados.`, "success");
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const chooseFolder = async () => {
    try {
      const result = await api<{ download_dir: string }>("/api/choose-folder", { method: "POST" });
      if (result.download_dir) setSettings((current) => current ? { ...current, download_dir: result.download_dir } : current);
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const openFolder = async (path?: string) => {
    try {
      await api("/api/open-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: path || settings?.download_dir || "" }),
      });
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const playFile = async (path: string) => {
    try {
      await api("/api/play-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const navigate = (next: View) => {
    setView(next);
    if (next === "library") void loadHistory().catch((error: Error) => notify(error.message, "error"));
    if (next === "queue") void loadJobs().catch((error: Error) => notify(error.message, "error"));
  };

  const pageTitle: Record<View, { eyebrow: string; title: string; description: string }> = {
    download: { eyebrow: "ESPAÇO DE TRANSFERÊNCIA", title: "Guarda o que te inspira.", description: "Uma ligação. O formato certo. O teu destino." },
    queue: { eyebrow: "ATIVIDADE", title: "As tuas transferências.", description: "Acompanha o progresso e gere a fila num só lugar." },
    library: { eyebrow: "COLEÇÃO PESSOAL", title: "A tua biblioteca.", description: "Tudo o que guardaste, organizado e pronto a abrir." },
    settings: { eyebrow: "PREFERÊNCIAS", title: "Tudo ao teu gosto.", description: "Escolhe o destino e ajusta a experiência." },
  };

  return (
    <div className={`app-frame ${darkMode ? "is-dark" : ""}`}>
      <aside className="sidebar">
        <button className="brand" onClick={() => navigate("download")} aria-label="download. início">
          <span className="brand-mark"><ArrowDownToLine size={19} strokeWidth={2.2} /></span>
          <span className="brand-word">download<span>.</span></span>
        </button>

        <div className="nav-caption">ESPAÇO DE TRABALHO</div>
        <nav className="primary-nav" aria-label="Navegação principal">
          <NavButton active={view === "download"} icon={<Plus size={18} />} label="Nova transferência" onClick={() => navigate("download")} />
          <NavButton active={view === "queue"} icon={<Activity size={18} />} label="Atividade" count={activeCount} onClick={() => navigate("queue")} />
          <NavButton active={view === "library"} icon={<History size={18} />} label="Biblioteca" count={history.length} onClick={() => navigate("library")} />
        </nav>

        <div className="sidebar-spacer" />
        <div className="destination-mini">
          <div className="destination-mini-icon"><FolderOpen size={16} /></div>
          <div className="destination-mini-copy"><span>DESTINO ATUAL</span><strong title={settings?.download_dir || "A carregar…"}>{settings?.download_dir ? settings.download_dir.split(/[\\/]/).filter(Boolean).at(-1) : "A carregar…"}</strong></div>
          <button className="icon-button subtle" onClick={() => void openFolder()} title="Abrir pasta de destino"><ExternalLink size={15} /></button>
        </div>
        <div className="sidebar-footer">
          <button className={`nav-item ${view === "settings" ? "active" : ""}`} onClick={() => navigate("settings")}><Settings2 size={18} /><span>Definições</span></button>
          <div className="engine-status"><span className={`status-dot ${settings?.ffmpeg_detected ? "ready" : "warning"}`} /><span>{settings?.ffmpeg_detected ? "Motor multimédia pronto" : "FFmpeg não detetado"}</span></div>
          <div className="sidebar-version">download. <span>v{settings?.app_version || "3"}</span></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>download.</span><span className="crumb-separator">/</span><strong>{pageTitle[view].eyebrow.toLocaleLowerCase("pt-PT")}</strong></div>
          <div className="topbar-actions">
            <span className="secure-label"><span className="secure-dot" />Só neste computador</span>
            <button className="icon-button theme-button" onClick={() => setDarkMode((current) => { const next = !current; setTheme(next ? "dark" : "light"); return next; })} title={darkMode ? "Ativar tema claro" : "Ativar tema escuro"}>
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>

        <div className="content-wrap">
          <section className="page-heading">
            <div className="heading-copy"><span className="eyebrow">{pageTitle[view].eyebrow}</span><h1>{pageTitle[view].title}</h1><p>{pageTitle[view].description}</p></div>
            {view === "queue" && <button className="button button-secondary" onClick={() => void openFolder()}><FolderOpen size={16} />Abrir destino</button>}
            {view === "library" && history.length > 0 && <div className="heading-actions"><button className="button button-secondary" onClick={() => void openFolder()}><FolderOpen size={16} />Pasta</button><button className="button button-danger-quiet" onClick={() => void clearHistory()}><Trash2 size={16} />Limpar biblioteca</button></div>}
          </section>

          {view === "download" && <section className="download-view">
            <div className="link-panel">
              <div className="link-panel-top"><div className="link-icon"><span className="link-icon-orbit"><span className="link-icon-dot" /><span className="link-icon-dot" /></span></div><div><h2>Começa com uma ligação</h2><p>Suporta vídeo, música e coleções de muitos sites.</p></div></div>
              <form className="link-form" onSubmit={(event) => { event.preventDefault(); void analyze(); }}>
                <div className="link-input-wrap"><span className="input-link-icon">↗</span><input ref={inputRef} value={url} onChange={(event) => setUrl(event.target.value)} placeholder="Cola a ligação do vídeo ou da música" autoComplete="off" spellCheck={false} aria-label="Ligação do conteúdo" /><button type="button" className="paste-button" onClick={() => void pasteLink()}>Colar</button></div>
                <button className="button button-primary analyze-button" type="submit" disabled={loading}>{loading ? <LoaderCircle className="spin" size={17} /> : <ArrowDownToLine size={17} />}{loading ? "A analisar" : "Analisar"}</button>
              </form>
              <div className="supported-line"><ShieldCheck size={14} /><span>A ligação é analisada no teu computador antes de transferir.</span><span className="supported-divider" /><span>YouTube</span><span>Vimeo</span><span>SoundCloud</span><span>e outros</span></div>
              <div className="auth-control">
                <label className="auth-check"><input type="checkbox" checked={useBrowserSession} onChange={(event) => { setUseBrowserSession(event.target.checked); consentRef.current = ""; }} /><span className="custom-check"><Check size={12} /></span><span>Usar sessão do navegador quando o site exigir acesso</span></label>
                <select value={browser} onChange={(event) => { setBrowser(event.target.value as BrowserName); consentRef.current = ""; }} disabled={!useBrowserSession} aria-label="Navegador com sessão iniciada"><option value="edge">Edge</option><option value="chrome">Chrome</option><option value="firefox">Firefox</option></select>
                <p>A sessão só dá acesso ao conteúdo disponível na tua conta. Não remove bloqueios ou proteção do site.</p>
              </div>
            </div>

            {media ? <MediaOptions media={media} mode={mode} setMode={setMode} quality={quality} setQuality={setQuality} container={container} setContainer={setContainer} audioCode={audioCode} setAudioCode={setAudioCode} loading={starting} onDownload={() => void startDownload()} destination={settings?.download_dir || "A carregar pasta…"} onChangeFolder={() => void chooseFolder()} /> : <div className="steps-row"><Step number="01" title="Cola a ligação" copy="De qualquer site suportado" /><span className="step-connector" /><Step number="02" title="Escolhe o formato" copy="Vídeo ou áudio, como preferires" /><span className="step-connector" /><Step number="03" title="Guarda no teu destino" copy="Acompanha tudo em tempo real" /></div>}
            <div className="recent-strip"><div className="recent-heading"><div><span className="eyebrow">CONTINUAÇÃO RÁPIDA</span><h2>Últimas transferências</h2></div><button className="text-button" onClick={() => navigate("queue")}>Ver atividade <ExternalLink size={14} /></button></div>{jobs.length ? <div className="recent-jobs">{jobs.slice(0, 3).map((job) => <RecentItem key={job.job_id} job={job} onOpen={() => job.filepath && void playFile(job.filepath)} />)}</div> : <div className="recent-empty"><span className="recent-empty-icon"><Clock3 size={17} /></span><span>Aqui aparecem as tuas transferências recentes.</span></div>}</div>
          </section>}

          {view === "queue" && <section className="queue-view">
            <div className="section-toolbar"><div className="toolbar-count"><span>{jobs.length}</span> {jobs.length === 1 ? "transferência" : "transferências"}{activeCount > 0 && <span className="active-caption">· {activeCount} em curso</span>}</div><div className="toolbar-actions">{completedCount > 0 && <button className="button button-secondary" onClick={() => void clearCompleted()}><Trash2 size={15} />Limpar concluídas</button>}<button className="icon-button" onClick={() => void loadJobs()} title="Atualizar fila"><RefreshCw size={16} /></button></div></div>
            {jobs.length === 0 ? <EmptyState icon={<Activity size={22} />} title="A fila está vazia" copy="Quando iniciares uma transferência, o progresso aparece aqui." action={<button className="button button-primary" onClick={() => navigate("download")}><Plus size={16} />Nova transferência</button>} /> : <div className="job-list">{shownJobs.map((job) => <JobCard key={job.job_id} job={job} onCancel={() => void cancelJob(job.job_id)} onRemove={() => void removeJob(job.job_id)} onOpenFolder={() => void openFolder(job.filepath || job.download_dir)} onPlay={() => void playFile(job.filepath)} />)}</div>}
            {jobs.length > 12 && <button className="show-more" onClick={() => setShowAllJobs((current) => !current)}>{showAllJobs ? "Mostrar menos" : `Mostrar mais ${jobs.length - 12}`}</button>}
          </section>}

          {view === "library" && <section className="library-view">
            <div className="section-toolbar"><div className="toolbar-count">{history.length} {history.length === 1 ? "ficheiro guardado" : "ficheiros guardados"}</div>{history.length > 0 && <button className="button button-secondary" onClick={() => void openFolder()}><FolderOpen size={16} />Abrir pasta de destino</button>}</div>
            {history.length === 0 ? <EmptyState icon={<History size={22} />} title="A biblioteca começa aqui" copy="As transferências concluídas ficam organizadas neste espaço. Limpar os registos nunca apaga os ficheiros." action={<button className="button button-primary" onClick={() => navigate("download")}><Plus size={16} />Transferir algo</button>} /> : <div className="library-grid">{history.map((item) => <LibraryCard key={item.id || item.filepath} item={item} onPlay={() => void playFile(item.filepath)} onOpen={() => void openFolder(item.filepath)} onRemove={() => void removeHistoryItem(item.id)} />)}</div>}
          </section>}

          {view === "settings" && <section className="settings-view">
            <article className="settings-card"><div className="settings-card-heading"><div className="settings-icon"><FolderOpen size={18} /></div><div><h2>Pasta de destino</h2><p>As próximas transferências serão guardadas aqui.</p></div></div><div className="path-display"><HardDrive size={17} /><span title={settings?.download_dir}>{settings?.download_dir || "A carregar…"}</span></div><div className="settings-actions"><button className="button button-primary" onClick={() => void chooseFolder()}><FolderOpen size={16} />Escolher pasta</button><button className="button button-secondary" onClick={() => void openFolder()}><ExternalLink size={15} />Abrir pasta</button></div></article>
            <article className="settings-card"><div className="settings-card-heading"><div className="settings-icon"><Settings2 size={18} /></div><div><h2>Experiência</h2><p>Ajusta a aparência para o teu ambiente.</p></div></div><div className="preference-row"><div className="preference-label"><span className="preference-symbol">{darkMode ? <Moon size={17} /> : <Sun size={17} />}</span><div><strong>Tema</strong><small>Escolhe entre claro e escuro</small></div></div><div className="segmented-choice"><button className={!darkMode ? "selected" : ""} onClick={() => { setDarkMode(false); setTheme("light"); }}><Sun size={14} />Claro</button><button className={darkMode ? "selected" : ""} onClick={() => { setDarkMode(true); setTheme("dark"); }}><Moon size={14} />Escuro</button></div></div></article>
            <article className="settings-card"><div className="settings-card-heading"><div className="settings-icon"><AudioLines size={18} /></div><div><h2>Preparação multimédia</h2><p>Necessária para converter áudio e juntar faixas de vídeo.</p></div></div><div className={`ffmpeg-card ${settings?.ffmpeg_detected ? "is-ready" : "is-missing"}`}><span className="ffmpeg-indicator">{settings?.ffmpeg_detected ? <CircleCheck size={17} /> : <AlertCircle size={17} />}</span><div><strong>{settings?.ffmpeg_detected ? "FFmpeg disponível" : "FFmpeg não detetado"}</strong><small>{settings?.ffmpeg_detected ? "Conversão e junção de áudio disponíveis." : "Instala FFmpeg e volta a abrir a aplicação para ativar todas as conversões."}</small></div></div></article>
            <div className="settings-footnote">A sessão do navegador é uma opção por transferência e pede confirmação antes de usar cookies no site escolhido.</div>
          </section>}

          <footer className="page-footer"><span>download.</span><span>Feito para guardar o que importa.</span></footer>
        </div>
      </main>
      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
    </div>
  );
}

function NavButton({ active, icon, label, count, onClick }: { active: boolean; icon: React.ReactNode; label: string; count?: number; onClick: () => void }) {
  return <button className={`nav-item ${active ? "active" : ""}`} onClick={onClick}>{icon}<span>{label}</span>{count !== undefined && count > 0 && <span className="nav-count">{count}</span>}</button>;
}

function Step({ number, title, copy }: { number: string; title: string; copy: string }) {
  return <div className="step-item"><span className="step-number">{number}</span><div><strong>{title}</strong><small>{copy}</small></div></div>;
}

function MediaOptions({ media, mode, setMode, quality, setQuality, container, setContainer, audioCode, setAudioCode, loading, onDownload, destination, onChangeFolder }: {
  media: Media; mode: Mode; setMode: (mode: Mode) => void; quality: string; setQuality: (quality: string) => void;
  container: string; setContainer: (container: string) => void; audioCode: string; setAudioCode: (code: string) => void;
  loading: boolean; onDownload: () => void; destination: string; onChangeFolder: () => void;
}) {
  return <article className="media-panel">
    <div className="media-summary"><div className="media-art-wrap"><img src={thumbnailUrl(media.thumbnail)} alt="" onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} /><div className="art-placeholder"><Video size={28} /></div><span className="media-duration">{media.duration_digital}</span></div><div className="media-details"><div className="media-tags"><span className="platform-tag"><span className="platform-indicator" />{media.platform}</span>{media.is_playlist && <span className="content-tag">Coleção · {media.entries_count}</span>}<span className="content-tag">{media.max_quality}</span></div><h2>{media.title}</h2><p className="media-uploader">{media.uploader}</p><div className="media-meta"><span><Clock3 size={14} />{media.duration_readable}</span>{media.views && <span>{media.views}</span>}{media.date && <span>{media.date}</span>}</div><a className="original-link" href={media.webpage_url} target="_blank" rel="noopener noreferrer">Abrir original <ExternalLink size={13} /></a></div></div>
    <div className="media-divider" />
    <div className="format-row"><div><span className="eyebrow">FORMATO</span><h3>Como queres guardar?</h3></div><div className="format-switch"><button className={mode === "video" ? "selected" : ""} onClick={() => setMode("video")}><FileVideo size={16} />Vídeo</button><button className={mode === "audio" ? "selected" : ""} onClick={() => setMode("audio")}><Headphones size={16} />Áudio</button></div></div>
    {mode === "video" ? <div className="option-grid"><label className="field-label">Qualidade<select value={quality} onChange={(event) => setQuality(event.target.value)}>{media.video_resolutions?.map((resolution) => <option key={String(resolution.height)} value={resolution.height}>{resolution.label}</option>)}</select></label><label className="field-label">Formato do ficheiro<select value={container} onChange={(event) => setContainer(event.target.value)}><option value="mp4">MP4 · compatível</option><option value="mkv">MKV · flexível</option></select></label></div> : <div className="audio-options">{media.audio_options?.map((option) => <button key={option.code} className={`audio-option ${audioCode === option.code ? "selected" : ""}`} onClick={() => setAudioCode(option.code)}><span className="audio-option-icon"><Music2 size={16} /></span><span><strong>{option.label.split("—")[0].trim()}</strong><small>{option.label.split("—")[1]?.trim() || "Formato de áudio"}</small></span><span className="audio-option-check">{audioCode === option.code && <Check size={14} />}</span></button>)}</div>}
    <div className="destination-card"><div className="destination-mark"><FolderOpen size={18} /></div><div className="destination-copy"><span>GUARDAR EM</span><strong title={destination}>{destination}</strong></div><button className="button button-secondary compact" onClick={onChangeFolder}>Alterar</button></div>
    <div className="media-footer"><span className="download-note"><ShieldCheck size={15} />Transferência direta para o teu computador</span><button className="button button-primary download-button" onClick={onDownload} disabled={loading}>{loading ? <LoaderCircle className="spin" size={17} /> : <ArrowDownToLine size={17} />}{loading ? "A iniciar…" : "Transferir ficheiro"}</button></div>
  </article>;
}

function JobCard({ job, onCancel, onRemove, onOpenFolder, onPlay }: { job: Job; onCancel: () => void; onRemove: () => void; onOpenFolder: () => void; onPlay: () => void }) {
  const active = ["queued", "downloading", "converting"].includes(job.status);
  const finished = job.status === "finished";
  return <article className="job-card"><div className="job-top"><Thumbnail src={job.thumbnail} title={job.title} /><div className="job-main"><div className="job-title-row"><h3 title={job.title}>{job.title}</h3><span className={`status-pill status-${job.status}`}>{active && <span className="status-pulse" />}{formatStatus(job.status)}</span></div><p>{job.filename || job.url}</p></div><div className="job-actions">{finished && <button className="icon-button" onClick={onPlay} title="Reproduzir"><Play size={15} /></button>}<button className="button button-secondary compact" onClick={active ? onCancel : onRemove}>{active ? "Cancelar" : "Remover"}</button></div></div><div className="progress-line"><span style={{ width: `${Math.min(100, Math.max(0, job.progress || 0))}%` }} /></div><div className="job-meta"><span>{job.status === "error" ? job.error : finished ? "Transferência concluída" : `${job.downloaded || "0 B"} de ${job.total || "a calcular"}`}</span><span>{active ? `${job.speed || "A preparar"} · ${job.eta || "--"}` : `${Math.round(job.progress || (finished ? 100 : 0))}%`}</span></div><button className="job-destination" onClick={onOpenFolder}><FolderOpen size={14} /><span title={job.filepath || job.download_dir}>{job.filepath || job.download_dir || "Pasta de destino"}</span><ExternalLink size={13} /></button></article>;
}

function LibraryCard({ item, onPlay, onOpen, onRemove }: { item: HistoryItem; onPlay: () => void; onOpen: () => void; onRemove: () => void }) {
  return <article className="library-card"><div className="library-art"><Thumbnail src={item.thumbnail} title={item.title} /><span className="format-chip">{item.format || (item.mode === "audio" ? "ÁUDIO" : "VÍDEO")}</span></div><div className="library-copy"><h3 title={item.title}>{item.title}</h3><div className="library-info"><span>{item.size}</span><span>{item.date}</span></div><p className="library-location" title={item.filepath}><HardDrive size={13} />{item.filename || item.filepath || "Local de destino"}</p></div><div className="library-actions"><button className="button button-primary compact" onClick={onPlay}><Play size={14} />Reproduzir</button><button className="icon-button" onClick={onOpen} title="Mostrar na pasta"><FolderOpen size={15} /></button><button className="icon-button danger-hover" onClick={onRemove} title="Remover registo"><Trash2 size={15} /></button></div></article>;
}

function RecentItem({ job, onOpen }: { job: Job; onOpen: () => void }) {
  return <button className="recent-item" onClick={onOpen}><Thumbnail src={job.thumbnail} title={job.title} /><span className="recent-item-copy"><strong title={job.title}>{job.title}</strong><small>{formatStatus(job.status)}{job.status === "finished" ? ` · ${job.filename}` : ""}</small></span><span className={`recent-state ${job.status === "finished" ? "is-done" : ""}`}>{job.status === "finished" ? <CircleCheck size={17} /> : <span className="tiny-progress" />}</span></button>;
}

function Thumbnail({ src, title }: { src: string; title: string }) {
  const image = thumbnailUrl(src);
  return <div className="thumb-frame">{image && <img src={image} alt="" loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; }} />}<span className="thumb-fallback" title={title}><Video size={18} /></span></div>;
}

function EmptyState({ icon, title, copy, action }: { icon: React.ReactNode; title: string; copy: string; action?: React.ReactNode }) {
  return <div className="empty-state"><span className="empty-state-icon">{icon}</span><h2>{title}</h2><p>{copy}</p>{action}</div>;
}

function ToastStack({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return <div className="toast-stack" aria-live="polite">{toasts.map((toast) => <div key={toast.id} className={`toast toast-${toast.kind}`}><span className="toast-icon">{toast.kind === "success" ? <CircleCheck size={17} /> : toast.kind === "error" ? <AlertCircle size={17} /> : <Activity size={17} />}</span><span>{toast.message}</span><button onClick={() => onDismiss(toast.id)} title="Fechar aviso"><X size={15} /></button></div>)}</div>;
}

export default App;
