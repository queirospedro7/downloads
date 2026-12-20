import os
import sys
import json
import time
import uuid
import shutil
import logging
import signal
import subprocess
import tempfile
import threading
from queue import Empty, Queue
from typing import Dict, Any, Optional, List
import yt_dlp

logger = logging.getLogger("OmniStudio")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

# Resolve default download path
DEFAULT_DOWNLOAD_DIR = os.path.join(os.path.expanduser("~"), "Downloads", "download")
os.makedirs(DEFAULT_DOWNLOAD_DIR, exist_ok=True)

# Find FFmpeg and Node.js binary paths
FFMPEG_PATH = shutil.which("ffmpeg")
FFMPEG_DIR = os.path.dirname(FFMPEG_PATH) if FFMPEG_PATH else None
NODE_PATH = shutil.which("node")

HISTORY_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "history.json")
_HISTORY_LOCK = threading.Lock()
DOWNLOAD_IDLE_TIMEOUT = 180


def load_history() -> list:
    if os.path.exists(HISTORY_FILE):
        try:
            with open(HISTORY_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data if isinstance(data, list) else []
        except Exception:
            return []
    return []


def _write_history(history: list):
    temp_path = f"{HISTORY_FILE}.tmp"
    try:
        with open(temp_path, "w", encoding="utf-8") as f:
            json.dump(history, f, ensure_ascii=False, indent=2)
        os.replace(temp_path, HISTORY_FILE)
    except Exception:
        try:
            if os.path.exists(temp_path):
                os.remove(temp_path)
        except OSError:
            pass
        raise


def save_history(entry: dict):
    with _HISTORY_LOCK:
        history = load_history()
        history.insert(0, entry)
        try:
            _write_history(history)
        except Exception as e:
            logger.error(f"Erro ao salvar histórico: {e}")


def clear_history() -> int:
    """Remove os registos da biblioteca sem apagar os ficheiros descarregados."""
    with _HISTORY_LOCK:
        history = load_history()
        try:
            _write_history([])
            return len(history)
        except Exception as e:
            logger.error(f"Erro ao limpar biblioteca: {e}")
            raise


def remove_history_item(item_id: str) -> bool:
    with _HISTORY_LOCK:
        history = load_history()
        kept = [entry for entry in history if str(entry.get("id", "")) != str(item_id)]
        if len(kept) == len(history):
            return False
        _write_history(kept)
        return True


def format_bytes(bytes_num: Optional[float]) -> str:
    if not bytes_num or bytes_num <= 0:
        return "0 MB"
    for unit in ["B", "KB", "MB", "GB", "TB"]:
        if bytes_num < 1024.0:
            return f"{bytes_num:.1f} {unit}"
        bytes_num /= 1024.0
    return f"{bytes_num:.1f} PB"


def format_seconds(seconds: Optional[int]) -> str:
    if seconds is None or seconds < 0:
        return "--:--"
    m, s = divmod(int(seconds), 60)
    h, m = divmod(m, 60)
    if h > 0:
        return f"{h:02d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"


def format_duration_readable(seconds: Optional[int]) -> str:
    if seconds is None or seconds <= 0:
        return "Desconhecida"
    m, s = divmod(int(seconds), 60)
    h, m = divmod(m, 60)
    parts = []
    if h > 0:
        parts.append(f"{h}h")
    if m > 0:
        parts.append(f"{m}min")
    if s > 0 or not parts:
        parts.append(f"{s}s")
    return " ".join(parts)


def explain_download_error(error: Exception, browser_cookies: Optional[str] = None) -> str:
    """Transforma erros comuns de autenticação/conectividade em instruções claras."""
    message = str(error)
    normalized = message.lower()
    if "unsupported url" in normalized:
        return "Esta ligação não disponibiliza vídeo ou áudio num formato que a aplicação reconheça. Experimenta a ligação direta para o ficheiro ou a página do vídeo."
    if "dpapi" in normalized:
        return (
            "Não foi possível ler a sessão do Chrome ou Edge. Para links públicos, desativa a opção de sessão do navegador. "
            "Se o site exigir sessão, inicia sessão no Firefox e seleciona Firefox na aplicação."
        )
    if any(term in normalized for term in ("could not copy", "failed to decrypt", "cookie database", "cookie file")) and browser_cookies:
        browser_name = {"edge": "Edge", "chrome": "Chrome", "firefox": "Firefox"}.get(browser_cookies, browser_cookies)
        return f"Não foi possível ler a sessão do {browser_name}. Confirma que tens sessão iniciada nesse navegador e tenta novamente. Detalhe: {message}"
    if any(term in normalized for term in ("sign in", "login", "authentication", "members-only", "age-restricted", "cookies")):
        if browser_cookies:
            return f"A plataforma continua a exigir acesso. Confirma que o conteúdo abre no navegador selecionado e que a sessão continua ativa. Detalhe: {message}"
        return f"Este conteúdo exige autenticação da plataforma. Ativa a opção de sessão do navegador e tenta novamente. Detalhe: {message}"
    if "timed out" in normalized or "timeout" in normalized:
        return "A ligação à plataforma expirou. Confirma a ligação à Internet e tenta novamente."
    if "http error 403" in normalized:
        return "O site recusou a transferência (HTTP 403). Confirma se consegues aceder à ligação no navegador."
    if "http error 429" in normalized:
        return "O site recebeu demasiados pedidos (HTTP 429). Aguarda antes de voltar a tentar."
    return message


def format_views(count: Optional[int]) -> Optional[str]:
    if not count or count <= 0:
        return None
    if count >= 1_000_000_000:
        return f"{count / 1_000_000_000:.2f}B visualizações"
    if count >= 1_000_000:
        return f"{count / 1_000_000:.1f}M visualizações"
    if count >= 1_000:
        return f"{count / 1_000:.1f}K visualizações"
    return f"{count:,} visualizações".replace(",", ".")


def format_likes(count: Optional[int]) -> Optional[str]:
    if not count or count <= 0:
        return None
    if count >= 1_000_000:
        return f"{count / 1_000_000:.1f}M curtidas"
    if count >= 1_000:
        return f"{count / 1_000:.1f}K curtidas"
    return f"{count} curtidas"


def format_date(raw_date: Optional[str]) -> Optional[str]:
    if not raw_date or len(raw_date) != 8:
        return None
    # YYYYMMDD -> DD/MM/YYYY
    return f"{raw_date[6:8]}/{raw_date[4:6]}/{raw_date[0:4]}"


def extract_youtube_id(url: str) -> Optional[str]:
    import re
    patterns = [
        r'(?:v=|\/)([0-9A-Za-z_-]{11})(?:[&?]|$)',
        r'(?:youtu\.be\/)([0-9A-Za-z_-]{11})',
        r'(?:shorts\/)([0-9A-Za-z_-]{11})',
        r'(?:embed\/)([0-9A-Za-z_-]{11})'
    ]
    for p in patterns:
        m = re.search(p, url)
        if m:
            return m.group(1)
    return None


def choose_best_thumbnail(info: dict, url: str = "") -> str:
    """Seleciona a miniatura de melhor qualidade, dando preferência a URLs compatíveis (JPG/PNG)."""
    yt_id = extract_youtube_id(url or info.get("webpage_url", ""))
    if yt_id:
        return f"https://i.ytimg.com/vi/{yt_id}/maxresdefault.jpg"

    thumbs = info.get("thumbnails", [])
    if thumbs:
        jpg_thumbs = [t for t in thumbs if ".jpg" in t.get("url", "").lower()]
        if jpg_thumbs:
            return jpg_thumbs[-1].get("url")
        return thumbs[-1].get("url", "")
    return info.get("thumbnail") or ""


def get_base_ydl_opts(is_explicit_playlist: bool = False, browser_cookies: Optional[str] = None) -> dict:
    opts: Dict[str, Any] = {
        "skip_download": True,
        "quiet": True,
        "no_warnings": True,
        "nocheckcertificate": True,
        "socket_timeout": 10,
        "noplaylist": not is_explicit_playlist,
    }
    if is_explicit_playlist:
        opts["extract_flat"] = "in_playlist"
        opts["playlist_items"] = "1"
    if FFMPEG_DIR:
        opts["ffmpeg_location"] = FFMPEG_DIR
    if NODE_PATH:
        opts["js_runtimes"] = {"deno": {}, "node": {"path": NODE_PATH}}
    if browser_cookies in {"edge", "chrome", "firefox"}:
        opts["cookiesfrombrowser"] = (browser_cookies, None, None, None)
    return opts


def inspect_url(url: str, browser_cookies: Optional[str] = None) -> Dict[str, Any]:
    """Extrai informações ricas instantaneamente (em ~1-2 segundos) sem travar em playlists."""
    # Detectar se é uma playlist explícita ou vídeo único com parâmetros adicionais de mix
    is_explicit_playlist = "/playlist?list=" in url.lower()
    ydl_opts = get_base_ydl_opts(
        is_explicit_playlist=is_explicit_playlist,
        browser_cookies=browser_cookies,
    )

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        try:
            info = ydl.extract_info(url, download=False)
        except Exception as e:
            raise ValueError(f"Não foi possível obter dados deste link: {str(e)}")

        if not info:
            raise ValueError("Nenhum dado retornado para esta ligação.")

        # Identificação de Playlist
        is_playlist = "entries" in info and bool(info["entries"])
        entries_count = len(info["entries"]) if is_playlist else 1

        # Plataforma
        extractor_key = info.get("extractor_key") or info.get("extractor") or "Web"
        platform_name = extractor_key.replace(":", " ").title()

        # Thumbnail
        best_thumb = choose_best_thumbnail(info, url)

        # YouTube ID check
        yt_id = extract_youtube_id(url)
        if yt_id:
            platform_name = "YouTube"
            best_thumb = f"https://i.ytimg.com/vi/{yt_id}/maxresdefault.jpg"

        if is_playlist:
            first_entry = info["entries"][0] if info["entries"] else {}
            title = info.get("title") or first_entry.get("title") or "Lista de Reprodução"
            uploader = info.get("uploader") or first_entry.get("uploader") or "Vários Criadores"
            if not best_thumb and first_entry:
                best_thumb = choose_best_thumbnail(first_entry)

            media_type = f"Coleção / Playlist ({entries_count} faixas)"
            duration_digital = "--:--"
            duration_readable = f"{entries_count} itens"
            views_str = None
            likes_str = None
            date_str = None
            max_quality_label = "Melhor Qualidade Automática"

            resolutions = [
                {"height": "best", "label": "Melhor Resolução Automática (Até 8K/4K)", "ext": "mp4"},
                {"height": 1080, "label": "Full HD (1080p)", "ext": "mp4"},
                {"height": 720, "label": "HD (720p)", "ext": "mp4"},
                {"height": 480, "label": "SD (480p)", "ext": "mp4"},
            ]
        else:
            title = info.get("title", "Sem título")
            uploader = info.get("uploader") or info.get("channel") or info.get("creator") or info.get("artist") or "Criador Desconhecido"
            duration = info.get("duration")
            duration_digital = format_seconds(duration)
            duration_readable = format_duration_readable(duration)

            views_str = format_views(info.get("view_count"))
            likes_str = format_likes(info.get("like_count"))
            date_str = format_date(info.get("upload_date"))

            # Determinar tipo de mídia (Áudio, Vídeo, Shorts, etc.)
            formats = info.get("formats", [])
            has_video = any(f.get("vcodec") and f.get("vcodec") != "none" for f in formats)
            is_audio_only = not has_video or "music" in extractor_key.lower() or "soundcloud" in extractor_key.lower()

            if is_audio_only:
                media_type = "Música / Áudio de Estúdio"
            elif duration and duration <= 60 and ("short" in url.lower() or "tiktok" in extractor_key.lower() or "reel" in url.lower()):
                media_type = "Vídeo Curto (Reels / Shorts / TikTok)"
            else:
                media_type = "Vídeo com Áudio Integrado"

            # Resoluções de vídeo disponíveis
            seen_heights = set()
            for fmt in formats:
                h = fmt.get("height")
                vcodec = fmt.get("vcodec")
                if h and vcodec != "none" and h not in seen_heights:
                    seen_heights.add(h)

            sorted_heights = sorted(list(seen_heights), reverse=True)

            height_labels = {
                4320: "8K Ultra HD (4320p)",
                2160: "4K Ultra HD (2160p)",
                1440: "2K Quad HD (1440p)",
                1080: "Full HD (1080p)",
                720: "HD (720p)",
                480: "SD (480p)",
                360: "360p (Móvel)",
                240: "240p",
                144: "144p",
            }

            max_quality_label = height_labels.get(sorted_heights[0], f"{sorted_heights[0]}p") if sorted_heights else "Alta Definição"

            resolutions = [{"height": "best", "label": f"Máxima Qualidade Disponível ({max_quality_label})", "ext": "mp4"}]
            for h in sorted_heights:
                label = height_labels.get(h, f"{h}p")
                resolutions.append({"height": h, "label": label, "ext": "mp4"})

        # Opções de Áudio com especificações limpas
        audio_options = [
            {"code": "mp3_320", "format": "mp3", "quality": "320k", "label": "MP3 — 320 kbps (Qualidade Master Máxima)"},
            {"code": "mp3_256", "format": "mp3", "quality": "256k", "label": "MP3 — 256 kbps (Alta Qualidade)"},
            {"code": "mp3_192", "format": "mp3", "quality": "192k", "label": "MP3 — 192 kbps (Qualidade Padrão)"},
            {"code": "flac", "format": "flac", "quality": "0", "label": "FLAC — Lossless (Áudio Puro Sem Perdas)"},
            {"code": "wav", "format": "wav", "quality": "0", "label": "WAV — Estúdio Sem Compressão"},
            {"code": "m4a", "format": "m4a", "quality": "0", "label": "M4A / AAC — Otimizado Apple/Mobile"},
            {"code": "opus", "format": "opus", "quality": "0", "label": "OPUS — Alta Fidelidade Web"},
        ]

        # Preview Player (para ver/ouvir antes de baixar)
        preview_type = "none"
        preview_url = ""
        media_id = yt_id or info.get("id")
        ext_lower = extractor_key.lower()

        if yt_id or "youtube" in ext_lower:
            preview_type = "embed"
            preview_url = f"https://www.youtube-nocookie.com/embed/{media_id}?autoplay=1"
        elif "vimeo" in ext_lower and media_id:
            preview_type = "embed"
            preview_url = f"https://player.vimeo.com/video/{media_id}?autoplay=1"
        elif "soundcloud" in ext_lower:
            preview_type = "embed"
            preview_url = f"https://w.soundcloud.com/player/?url={info.get('webpage_url', url)}&auto_play=true"
        else:
            formats = info.get("formats", [])
            direct_vids = [f for f in formats if f.get("url") and f.get("vcodec") != "none" and "m3u8" not in f.get("url", "")]
            if direct_vids:
                preview_type = "video"
                preview_url = direct_vids[0].get("url")
            else:
                direct_auds = [f for f in formats if f.get("url") and "m3u8" not in f.get("url", "")]
                if direct_auds:
                    preview_type = "audio"
                    preview_url = direct_auds[0].get("url")

        return {
            "title": title,
            "uploader": uploader,
            "platform": platform_name,
            "media_type": media_type,
            "duration_digital": duration_digital,
            "duration_readable": duration_readable,
            "thumbnail": best_thumb,
            "views": views_str,
            "likes": likes_str,
            "date": date_str,
            "max_quality": max_quality_label,
            "webpage_url": info.get("webpage_url", url),
            "is_playlist": is_playlist,
            "entries_count": entries_count,
            "video_resolutions": resolutions,
            "audio_options": audio_options,
            "preview_type": preview_type,
            "preview_url": preview_url,
        }


class DownloadJob:
    def __init__(self, job_id: str, url: str, options: Dict[str, Any]):
        self.job_id = job_id
        self.url = url
        self.options = options
        self.status = "queued"
        self.progress = 0.0
        self.speed = "0 KB/s"
        self.eta = "--:--"
        self.processing_started = None
        self.downloaded_bytes = 0
        self.total_bytes = 0
        self.filename = ""
        self.download_dir = options.get("download_dir", DEFAULT_DOWNLOAD_DIR)
        self.filepath = ""
        self.error_message = ""
        self.title = options.get("title", "Carregando...")
        self.thumbnail = options.get("thumbnail", "")
        self.cancel_requested = False
        self.created_at = time.time()

    def to_dict(self):
        eta = self.eta
        if self.status == "converting" and self.processing_started is not None:
            elapsed = int(time.monotonic() - self.processing_started)
            eta = f"{format_seconds(elapsed)} decorridos"
        return {
            "job_id": self.job_id,
            "url": self.url,
            "title": self.title,
            "thumbnail": self.thumbnail,
            "status": self.status,
            "progress": round(self.progress, 1),
            "speed": self.speed,
            "eta": eta,
            "downloaded": format_bytes(self.downloaded_bytes),
            "total": format_bytes(self.total_bytes) if self.total_bytes else "Calculando...",
            "downloaded_bytes": format_bytes(self.downloaded_bytes),
            "total_bytes": format_bytes(self.total_bytes) if self.total_bytes else "A calcular",
            "filename": self.filename,
            "filepath": self.filepath,
            "download_dir": self.download_dir,
            "error": self.error_message,
        }


class DownloadManager:
    def __init__(self):
        self.jobs: Dict[str, DownloadJob] = {}
        self.lock = threading.Lock()
        self.pending_jobs: Queue[DownloadJob] = Queue()
        threading.Thread(target=self._process_queue, daemon=True).start()

    def create_job(self, url: str, options: Dict[str, Any]) -> str:
        job_id = uuid.uuid4().hex
        job = DownloadJob(job_id, url, options)
        with self.lock:
            self.jobs[job_id] = job
            self.pending_jobs.put_nowait(job)
        return job_id

    def _process_queue(self):
        while True:
            job = self.pending_jobs.get()
            try:
                with self.lock:
                    if job.cancel_requested:
                        continue
                    job.status = "downloading"
                self._run_download(job)
            except Exception as error:
                with self.lock:
                    if not job.cancel_requested:
                        job.error_message = explain_download_error(error, job.options.get("browser_cookies"))
                        job.status = "error"
                logger.error("Erro no download %s: %s", job.job_id, error)
            finally:
                self.pending_jobs.task_done()

    def get_job(self, job_id: str) -> Optional[DownloadJob]:
        with self.lock:
            return self.jobs.get(job_id)

    def cancel_job(self, job_id: str) -> bool:
        with self.lock:
            job = self.jobs.get(job_id)
            if job and job.status in ["queued", "downloading", "converting"]:
                job.cancel_requested = True
                job.status = "cancelled"
                return True
        return False

    def get_all_jobs(self) -> list:
        with self.lock:
            return [job.to_dict() for job in reversed(list(self.jobs.values()))]

    def remove_job(self, job_id: str) -> bool:
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                return False
            if job.status in ["queued", "downloading", "converting"]:
                job.cancel_requested = True
                job.status = "cancelled"
            self.jobs.pop(job_id, None)
            return True

    def clear_completed_jobs(self) -> int:
        terminal_statuses = {"finished", "error", "cancelled"}
        with self.lock:
            completed_ids = [job_id for job_id, job in self.jobs.items() if job.status in terminal_statuses]
            for job_id in completed_ids:
                self.jobs.pop(job_id, None)
            return len(completed_ids)

    def _run_download(self, job: DownloadJob):
        job.speed = "A preparar a ligação…"
        events = Queue()

        def read_events(stream):
            try:
                for line in stream:
                    try:
                        events.put(json.loads(line))
                    except json.JSONDecodeError:
                        logger.debug("Saída do motor: %s", line.rstrip())
            finally:
                events.put(None)

        with tempfile.TemporaryDirectory(prefix="download-progress-") as temp_dir:
            ffmpeg_progress = os.path.join(temp_dir, "ffmpeg.txt")
            with subprocess.Popen(
                [sys.executable, "-u", os.path.abspath(__file__)],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                encoding="utf-8",
                errors="replace",
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
                start_new_session=os.name != "nt",
            ) as process:
                reader = threading.Thread(target=read_events, args=(process.stdout,), daemon=True)
                reader.start()
                try:
                    json.dump({"url": job.url, "options": job.options, "ffmpeg_progress": ffmpeg_progress}, process.stdin)
                    process.stdin.close()
                    result = self._wait_for_download(job, events, ffmpeg_progress)
                    if result is None:
                        return
                    process.wait(timeout=5)
                finally:
                    if process.poll() is None:
                        stop_download_process(process)
                    reader.join(timeout=5)

        with self.lock:
            if job.cancel_requested:
                return
            filepath = result["filepath"]
            job.title = result["title"] or job.title
            job.thumbnail = job.thumbnail or result["thumbnail"]
            job.filepath = filepath
            job.filename = os.path.basename(filepath)
            job.progress = 100.0
            job.speed = ""
            job.eta = "--:--"
            save_history({
                "id": job.job_id,
                "title": job.title,
                "thumbnail": job.thumbnail,
                "filename": job.filename,
                "filepath": filepath,
                "mode": job.options.get("mode", "video"),
                "format": os.path.splitext(filepath)[1].lstrip(".").upper(),
                "date": time.strftime("%d/%m/%Y %H:%M"),
                "size": format_bytes(os.path.getsize(filepath)),
            })
            job.status = "finished"

    def _wait_for_download(self, job, events, ffmpeg_progress):
        last_activity = time.monotonic()
        last_ffmpeg_update = None
        while True:
            with self.lock:
                if job.cancel_requested:
                    return None
            try:
                event = events.get(timeout=0.5)
            except Empty:
                try:
                    progress_stat = os.stat(ffmpeg_progress)
                    update = (progress_stat.st_size, progress_stat.st_mtime_ns)
                except FileNotFoundError:
                    update = None
                if update != last_ffmpeg_update:
                    last_activity = time.monotonic()
                    last_ffmpeg_update = update
                if time.monotonic() - last_activity >= DOWNLOAD_IDLE_TIMEOUT:
                    raise ValueError("A transferência ficou sem progresso durante 3 minutos. A fila pode continuar com o próximo download.")
                continue

            if event is None:
                raise ValueError("O motor de transferência terminou inesperadamente.")
            if event["type"] == "error":
                raise ValueError(event["message"])
            if event["type"] == "finished":
                return event
            last_activity = time.monotonic()
            with self.lock:
                if not job.cancel_requested:
                    fields = event["fields"]
                    if fields.get("status") == "converting" and job.status != "converting":
                        job.processing_started = last_activity
                    for field, value in fields.items():
                        setattr(job, field, value)


def stop_download_process(process):
    try:
        if os.name == "nt":
            subprocess.run(
                [os.path.join(os.environ["SystemRoot"], "System32", "taskkill.exe"), "/PID", str(process.pid), "/T", "/F"],
                creationflags=subprocess.CREATE_NO_WINDOW,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=10,
                check=False,
            )
        else:
            os.killpg(process.pid, signal.SIGKILL)
    except (OSError, subprocess.TimeoutExpired) as error:
        logger.debug("Como terminou o processo de transferência: %s", error)
    finally:
        if process.poll() is None:
            process.kill()
        process.wait()


class TransferWorker:
    def __init__(self, request):
        self.url = request["url"]
        self.options = request["options"]
        self.ffmpeg_progress = request["ffmpeg_progress"]

    @staticmethod
    def emit(event_type, **payload):
        print(json.dumps({"type": event_type, **payload}), flush=True)

    def run(self):
        opt = self.options
        mode = opt.get("mode", "video")
        quality = opt.get("quality", "best")
        target_dir = opt.get("download_dir", DEFAULT_DOWNLOAD_DIR)
        embed_thumb = opt.get("embed_thumbnail", True)
        embed_meta = opt.get("embed_metadata", True)
        finished_files = []
        last_report = 0.0

        def progress_hook(d):
            nonlocal last_report
            if d["status"] == "downloading":
                now = time.monotonic()
                if now - last_report < 0.25:
                    return
                last_report = now
                total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                downloaded = d.get("downloaded_bytes") or 0
                speed = d.get("speed")
                eta = d.get("eta")
                fields = {
                    "status": "downloading",
                    "downloaded_bytes": downloaded,
                    "total_bytes": total,
                    "progress": min(100, downloaded * 100 / total) if total else 0,
                    "speed": f"{format_bytes(speed)}/s" if speed else "A transferir…",
                    "eta": format_seconds(eta),
                }
                if d.get("filename"):
                    fields["filename"] = os.path.basename(d["filename"])
                self.emit("progress", fields=fields)
            elif d["status"] == "finished":
                last_report = 0.0
                self.emit("progress", fields={"speed": "A preparar os ficheiros…", "eta": "--:--"})

        def postprocessor_hook(d):
            if d["status"] != "started":
                return
            label = {
                "Merger": "A juntar vídeo e áudio…",
                "ExtractAudio": "A converter o áudio…",
                "VideoRemuxer": "A preparar o formato de vídeo…",
                "Metadata": "A guardar os metadados…",
                "EmbedThumbnail": "A guardar a capa…",
                "MoveFiles": "A guardar o ficheiro…",
            }.get(d["postprocessor"], "A finalizar o ficheiro…")
            self.emit("progress", fields={"status": "converting", "progress": 100, "speed": label, "eta": "--:--"})

        is_explicit_playlist = "/playlist?list=" in self.url.lower()
        ydl_opts = get_base_ydl_opts(
            is_explicit_playlist=is_explicit_playlist,
            browser_cookies=opt.get("browser_cookies"),
        )
        if is_explicit_playlist:
            # A análise só consulta a primeira faixa; a transferência deve incluir a lista completa.
            ydl_opts.pop("playlist_items", None)
            ydl_opts.pop("extract_flat", None)
        ydl_opts.update({
            "skip_download": False,
            "noprogress": True,
            "socket_timeout": 30,
            "retries": 5,
            "fragment_retries": 5,
            "skip_unavailable_fragments": False,
            "outtmpl": os.path.join(
                target_dir,
                "%(playlist_index)02d - %(title)s.%(ext)s" if is_explicit_playlist else "%(title)s.%(ext)s",
            ),
            "progress_hooks": [progress_hook],
            "postprocessor_hooks": [postprocessor_hook],
            "postprocessor_args": {"ffmpeg": ["-progress", self.ffmpeg_progress]},
            "post_hooks": [finished_files.append],
            "ignoreerrors": False,
        })

        # Configurar para Modo Vídeo vs Modo Áudio
        if mode == "audio":
            audio_format = opt.get("audio_format", "mp3")
            audio_quality = opt.get("audio_quality", "320k")

            ydl_opts["format"] = "bestaudio/best"
            postprocessors = [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": audio_format,
                    "preferredquality": audio_quality.replace("k", "") if "k" in str(audio_quality) else audio_quality,
                }
            ]

            if embed_meta:
                postprocessors.append({"key": "FFmpegMetadata", "add_metadata": True})

            if embed_thumb and audio_format in ["mp3", "m4a", "flac"]:
                ydl_opts["writethumbnail"] = True
                postprocessors.append({"key": "EmbedThumbnail"})

            ydl_opts["postprocessors"] = postprocessors

        else:
            container = opt.get("container", "mp4")
            if quality == "best":
                ydl_opts["format"] = "bestvideo+bestaudio/best"
            else:
                try:
                    h = int(quality)
                    ydl_opts["format"] = f"bestvideo[height<={h}]+bestaudio/best[height<={h}]/best"
                except Exception:
                    ydl_opts["format"] = "bestvideo+bestaudio/best"

            ydl_opts["merge_output_format"] = container

            postprocessors = [{"key": "FFmpegVideoRemuxer", "preferedformat": container}] if FFMPEG_DIR else []
            if embed_meta:
                postprocessors.append({"key": "FFmpegMetadata", "add_metadata": True})
            if embed_thumb:
                ydl_opts["writethumbnail"] = True
                postprocessors.append({"key": "EmbedThumbnail"})

            if postprocessors:
                ydl_opts["postprocessors"] = postprocessors

        os.makedirs(target_dir, exist_ok=True)
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(self.url, download=True) or {}

        filepath = next((path for path in finished_files if os.path.isfile(path)), None)
        if not filepath:
            raise ValueError("A transferência terminou sem guardar um ficheiro multimédia.")
        self.emit("finished", filepath=filepath, title=info.get("title"), thumbnail=choose_best_thumbnail(info))


if __name__ == "__main__":
    try:
        TransferWorker(json.load(sys.stdin)).run()
    except Exception as error:
        TransferWorker.emit("error", message=str(error))
else:
    manager = DownloadManager()
