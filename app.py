import os
import json
import uvicorn
import webbrowser
import threading
import subprocess
import time
import logging
import tempfile
from tkinter import Tk, filedialog
from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel
from typing import Optional, Dict, Any, Literal
from urllib.parse import urlsplit

from downloader import (
    inspect_url,
    manager,
    load_history,
    clear_history,
    remove_history_item,
    explain_download_error,
    DEFAULT_DOWNLOAD_DIR,
    FFMPEG_PATH,
)

app = FastAPI(title="download.", version="3.2.0")

# Pasta atual
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
SETTINGS_FILE = os.path.join(BASE_DIR, "settings.json")
APP_LOGGER = logging.getLogger("OmniStudio")
if not any(isinstance(handler, logging.FileHandler) for handler in APP_LOGGER.handlers):
    file_handler = logging.FileHandler(os.path.join(BASE_DIR, "app.log"), encoding="utf-8")
    file_handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s"))
    APP_LOGGER.addHandler(file_handler)


def get_current_download_dir() -> str:
    if os.path.exists(SETTINGS_FILE):
        try:
            with open(SETTINGS_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                custom_dir = data.get("download_dir")
                if custom_dir and os.path.isdir(custom_dir):
                    return custom_dir
        except Exception:
            pass
    return DEFAULT_DOWNLOAD_DIR


def set_current_download_dir(path: str):
    data = {"download_dir": path}
    try:
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    except Exception as e:
        print(f"Erro ao salvar configurações: {e}")


class DownloadRequest(BaseModel):
    url: str
    mode: Literal["video", "audio"] = "video"
    quality: str = "best"
    audio_format: Literal["mp3", "flac", "wav", "m4a", "opus"] = "mp3"
    audio_quality: Literal["320k", "256k", "192k", "0"] = "320k"
    container: Literal["mp4", "mkv"] = "mp4"
    embed_thumbnail: bool = True
    embed_metadata: bool = True
    title: Optional[str] = None
    thumbnail: Optional[str] = None
    download_dir: Optional[str] = None
    browser_cookies: Optional[Literal["edge", "chrome", "firefox"]] = None


class PathRequest(BaseModel):
    path: str


def validate_media_url(value: str) -> str:
    try:
        parsed = urlsplit(value.strip())
        if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("URL inválida")
    except ValueError:
        raise HTTPException(status_code=400, detail="Introduza uma ligação HTTP ou HTTPS válida.")
    return value.strip()


def get_platform_download_limit(url: str) -> Optional[str]:
    """Explica limitações conhecidas antes de pedir autenticação sem efeito."""
    hostname = (urlsplit(url).hostname or "").lower().rstrip(".")
    if hostname in {"timeroverlay.com", "www.timeroverlay.com"}:
        return "O Timer Overlay gera o vídeo no navegador. Abre o link no site, configura o temporizador e seleciona Export para guardar em MP4 ou WebM."
    if hostname == "spotify.com" or hostname.endswith(".spotify.com"):
        return (
            "O Spotify não permite guardar as faixas da sua plataforma como ficheiros MP3/MP4 nesta aplicação. "
            "Os downloads offline estão disponíveis na aplicação oficial do Spotify. "
            "Usar cookies não altera esta limitação."
        )
    return None


@app.get("/api/inspect")
async def api_inspect(
    url: str = Query(..., description="URL da mídia"),
    browser_cookies: Optional[Literal["edge", "chrome", "firefox"]] = None,
):
    import asyncio
    try:
        clean_url = validate_media_url(url)
        limitation = get_platform_download_limit(clean_url)
        if limitation:
            return JSONResponse(status_code=400, content={"success": False, "error": limitation})
        data = await asyncio.to_thread(inspect_url, clean_url, browser_cookies)
        return {"success": True, "data": data}
    except Exception as e:
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": explain_download_error(e, browser_cookies)},
        )


@app.get("/api/proxy-image")
async def api_proxy_image(url: str = Query(..., description="URL da imagem")):
    """Proxy local de alta disponibilidade que garante carregamento da capa mesmo com 403/404 em maxresdefault."""
    import urllib.request
    from fastapi.responses import Response

    if not url:
        raise HTTPException(status_code=400, detail="URL inválida")

    try:
        parsed_url = urlsplit(url)
        if parsed_url.scheme not in {"http", "https"} or not parsed_url.hostname or parsed_url.username or parsed_url.password:
            raise ValueError("URL não permitida")
    except ValueError:
        raise HTTPException(status_code=400, detail="URL de imagem inválida")

    # Lista de tentativas com fallback para YouTube
    urls_to_try = [url]
    if "maxresdefault.jpg" in url:
        urls_to_try.append(url.replace("maxresdefault.jpg", "hqdefault.jpg"))
        urls_to_try.append(url.replace("maxresdefault.jpg", "mqdefault.jpg"))
    elif "hqdefault.jpg" in url:
        urls_to_try.append(url.replace("hqdefault.jpg", "mqdefault.jpg"))

    for target_url in urls_to_try:
        try:
            req = urllib.request.Request(
                target_url,
                headers={
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
                    "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
                },
            )
            with urllib.request.urlopen(req, timeout=6) as resp:
                content = resp.read()
                content_type = resp.headers.get("Content-Type", "image/jpeg")
                return Response(
                    content=content,
                    media_type=content_type,
                    headers={"Cache-Control": "public, max-age=86400", "Access-Control-Allow-Origin": "*"},
                )
        except Exception:
            continue

    return JSONResponse(status_code=404, content={"error": "Imagem não encontrada"})


@app.post("/api/download")
async def api_download(req: DownloadRequest):
    clean_url = validate_media_url(req.url)
    limitation = get_platform_download_limit(clean_url)
    if limitation:
        raise HTTPException(status_code=400, detail=limitation)
    if req.mode == "video" and req.quality != "best":
        try:
            height = int(req.quality)
            if not 144 <= height <= 4320:
                raise ValueError
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Resolução de vídeo inválida.")

    target_dir = os.path.abspath(os.path.expanduser((req.download_dir or get_current_download_dir()).strip()))
    try:
        os.makedirs(target_dir, exist_ok=True)
        if not os.path.isdir(target_dir):
            raise OSError("O destino selecionado não é uma pasta.")
        probe_fd, probe_path = tempfile.mkstemp(prefix=".download-write-check-", dir=target_dir)
        os.close(probe_fd)
        os.remove(probe_path)
    except OSError as e:
        raise HTTPException(status_code=400, detail=f"Não é possível gravar na pasta selecionada: {e}")

    options = {
        "mode": req.mode,
        "quality": req.quality,
        "audio_format": req.audio_format,
        "audio_quality": req.audio_quality,
        "container": req.container,
        "embed_thumbnail": req.embed_thumbnail,
        "embed_metadata": req.embed_metadata,
        "download_dir": target_dir,
        "title": req.title or "Mídia",
        "thumbnail": req.thumbnail or "",
        "browser_cookies": req.browser_cookies,
    }

    job_id = manager.create_job(clean_url, options)
    return {"success": True, "job_id": job_id}


@app.get("/api/progress/{job_id}")
async def api_progress(job_id: str):
    job = manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Tarefa não encontrada.")
    return {"success": True, "job": job.to_dict()}


@app.get("/api/jobs")
async def api_jobs():
    return {"success": True, "jobs": manager.get_all_jobs()}


@app.post("/api/cancel/{job_id}")
async def api_cancel(job_id: str):
    success = manager.cancel_job(job_id)
    return {"success": success}


@app.post("/api/remove/{job_id}")
async def api_remove_job(job_id: str):
    success = manager.remove_job(job_id)
    # Remoção idempotente: a linha pode já ter desaparecido noutra atualização.
    return {"success": True, "removed": success}


@app.post("/api/clear-completed")
async def api_clear_completed_jobs():
    removed = manager.clear_completed_jobs()
    return {"success": True, "removed": removed}


@app.get("/api/history")
async def api_history():
    return {"success": True, "history": load_history()}


@app.delete("/api/history/{history_id}")
async def api_remove_history_item(history_id: str):
    try:
        removed = remove_history_item(history_id)
    except OSError:
        raise HTTPException(status_code=500, detail="Não foi possível remover este registo.")
    return {"success": True, "removed": removed}


@app.post("/api/history/clear")
@app.delete("/api/history")
async def api_clear_history():
    try:
        removed = clear_history()
    except OSError:
        raise HTTPException(status_code=500, detail="Não foi possível limpar a biblioteca.")
    return {"success": True, "removed": removed}


@app.get("/api/settings")
async def api_get_settings():
    return {
        "success": True,
        "app_version": app.version,
        "download_dir": get_current_download_dir(),
        "ffmpeg_detected": bool(FFMPEG_PATH),
        "ffmpeg_path": FFMPEG_PATH,
    }


@app.post("/api/choose-folder")
@app.post("/api/settings/choose-folder")
async def api_choose_folder():
    """Abre uma janela nativa do Windows para escolher a pasta de download."""
    selected_dir = None
    try:
        root = Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        folder = filedialog.askdirectory(initialdir=get_current_download_dir(), title="Selecionar Pasta para Downloads")
        root.destroy()
        if folder:
            selected_dir = folder
            set_current_download_dir(folder)
    except Exception as e:
        return {"success": False, "error": str(e)}

    return {"success": True, "download_dir": selected_dir or get_current_download_dir()}


@app.post("/api/open-folder")
async def api_open_folder(req: PathRequest):
    import urllib.parse
    download_dir = os.path.abspath(get_current_download_dir())
    raw_path = urllib.parse.unquote(req.path or "").strip().strip('"').strip("'")

    # Se nenhum path foi passado ou está vazio, abre a pasta de download
    if not raw_path:
        try:
            subprocess.Popen(["explorer.exe", download_dir])
        except OSError as e:
            raise HTTPException(status_code=500, detail=f"Não foi possível abrir a pasta: {e}")
        return {"success": True}

    target = raw_path

    # Se o caminho não existe como está, tenta ver se está na pasta de download pelo basename
    if not os.path.exists(target):
        candidate = os.path.join(download_dir, os.path.basename(target))
        if os.path.exists(candidate):
            target = candidate
        else:
            # Buscar na pasta de download algum arquivo que contenha o nome do arquivo
            base_search = os.path.splitext(os.path.basename(target))[0]
            if base_search and len(base_search) > 3:
                for f in os.listdir(download_dir):
                    if base_search.lower() in f.lower():
                        target = os.path.join(download_dir, f)
                        break

    target = os.path.abspath(os.path.normpath(target))

    try:
        if os.path.isfile(target):
            subprocess.Popen(["explorer.exe", f"/select,{target}"])
        elif os.path.isdir(target):
            subprocess.Popen(["explorer.exe", target])
        else:
            subprocess.Popen(["explorer.exe", download_dir])
    except OSError as e:
        raise HTTPException(status_code=500, detail=f"Não foi possível abrir a pasta: {e}")

    return {"success": True}


@app.post("/api/play-file")
async def api_play_file(req: PathRequest):
    filepath = req.path
    download_dir = get_current_download_dir()

    if not filepath or not os.path.exists(filepath):
        candidate = os.path.join(download_dir, os.path.basename(filepath)) if filepath else None
        if candidate and os.path.exists(candidate):
            filepath = candidate
        else:
            return JSONResponse(status_code=404, content={"success": False, "error": "Ficheiro não encontrado."})

    try:
        os.startfile(filepath)
        return {"success": True}
    except Exception as e:
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


# Servir o frontend React compilado e manter os ficheiros antigos disponíveis durante a migração.
FRONTEND_DIST_DIR = os.path.join(BASE_DIR, "frontend", "dist")
FRONTEND_ASSETS_DIR = os.path.join(FRONTEND_DIST_DIR, "assets")
if os.path.isdir(FRONTEND_ASSETS_DIR):
    app.mount("/assets", StaticFiles(directory=FRONTEND_ASSETS_DIR), name="assets")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
async def index():
    frontend_index = os.path.join(FRONTEND_DIST_DIR, "index.html")
    if os.path.isfile(frontend_index):
        return FileResponse(frontend_index, headers={"Cache-Control": "no-store, max-age=0"})
    return FileResponse(
        os.path.join(STATIC_DIR, "index.html"),
        headers={"Cache-Control": "no-store, max-age=0"},
    )


def get_existing_app(start_port=8877, port_count=50):
    """Identifica a instância ativa e a sua versão antes de criar outra fila."""
    import socket
    import urllib.request

    for port in range(start_port, start_port + port_count):
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.08):
                request = urllib.request.Request(
                    f"http://127.0.0.1:{port}/api/settings",
                    headers={"Accept": "application/json"},
                )
                with urllib.request.urlopen(request, timeout=0.2) as response:
                    payload = json.loads(response.read().decode("utf-8"))
                if payload.get("success") and {"app_version", "download_dir", "ffmpeg_detected"} <= payload.keys():
                    return port, payload["app_version"]
        except Exception:
            continue
    return None


def get_free_port(start_port=8877) -> int:
    """Busca dinamicamente uma porta livre caso 8877 esteja em uso ou em estado TIME_WAIT pelo Windows."""
    import socket
    for port in range(start_port, start_port + 50):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                s.bind(("127.0.0.1", port))
                return port
        except OSError:
            continue
    return start_port


def selector_event_loop_factory(use_subprocess: bool = False):
    """Usa o loop Selector no Windows para evitar bloqueios do Proactor no arranque."""
    import asyncio
    return asyncio.SelectorEventLoop()


def open_app_page(url: str) -> bool:
    """Abre a aplicação no navegador associado ao Windows, com alternativas."""
    if os.name == "nt":
        try:
            os.startfile(url)
            return True
        except (OSError, AttributeError) as exc:
            logging.getLogger("OmniStudio").warning("Não foi possível abrir pelo navegador predefinido: %s", exc)

    try:
        if webbrowser.open_new_tab(url):
            return True
    except Exception as exc:
        logging.getLogger("OmniStudio").warning("Falha ao abrir o navegador: %s", exc)

    if os.name == "nt":
        try:
            subprocess.Popen(
                ["cmd.exe", "/c", "start", "", url],
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            return True
        except OSError as exc:
            logging.getLogger("OmniStudio").error("Não foi possível abrir %s: %s", url, exc)
    return False


def main():
    existing_app = get_existing_app()
    if existing_app:
        existing_port, existing_version = existing_app
        if existing_version != app.version:
            logging.getLogger("OmniStudio").error(
                "A versão %s do Downloader ainda está aberta. Fecha a janela antiga do Downloader e executa Start.bat novamente.",
                existing_version,
            )
            raise SystemExit(1)
        url = f"http://127.0.0.1:{existing_port}"
        if not open_app_page(url):
            logging.getLogger("OmniStudio").error("Servidor ativo, mas não foi possível abrir o navegador: %s", url)
        return

    port = get_free_port(8877)
    loop_factory = f"{__name__}:selector_event_loop_factory" if os.name == "nt" else "auto"
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", loop=loop_factory)
    server = uvicorn.Server(config)
    server_thread = threading.Thread(target=server.run, daemon=True)
    server_thread.start()

    url = f"http://127.0.0.1:{port}"
    deadline = time.monotonic() + 20
    while not server.started and server_thread.is_alive() and time.monotonic() < deadline:
        time.sleep(0.1)

    if not server.started:
        logging.getLogger("OmniStudio").error("O servidor web não iniciou na porta %s.", port)
        raise SystemExit(1)

    logging.getLogger("OmniStudio").info("Aplicação web disponível em %s", url)
    if not open_app_page(url):
        logging.getLogger("OmniStudio").error("Servidor ativo, mas não foi possível abrir o navegador: %s", url)
    try:
        while server_thread.is_alive():
            server_thread.join(timeout=1)
    except KeyboardInterrupt:
        server.should_exit = True


if __name__ == "__main__":
    main()
