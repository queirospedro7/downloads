/* ==========================================================================
   download. — Application Engine (Apple Orange Edition)
   Custom Cupertino Selects • Prominent Destination Paths • Native UX
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  let currentInspectedData = null;
  let currentMode = "audio"; // 'audio' or 'video'
  let activeJobs = [];
  let pollInterval = null;
  let currentDownloadDir = "";
  let showAllJobs = false;
  const MAX_VISIBLE_JOBS = 12;

  // DOM Elements - Navigation
  const navTabs = document.querySelectorAll(".cupertino-tab");
  const viewPanels = document.querySelectorAll(".apple-view");

  // Input & Action
  const urlInput = document.getElementById("url-input");
  const btnPaste = document.getElementById("btn-paste");
  const btnInspect = document.getElementById("btn-inspect");
  const authCookiesEnabled = document.getElementById("auth-cookies-enabled");
  const authBrowser = document.getElementById("auth-browser");
  let authConsent = "";
  if (authCookiesEnabled && authBrowser) {
    authBrowser.disabled = !authCookiesEnabled.checked;
    authCookiesEnabled.addEventListener("change", () => {
      authBrowser.disabled = !authCookiesEnabled.checked;
      if (!authCookiesEnabled.checked) authConsent = "";
    });
    authBrowser.addEventListener("change", () => { authConsent = ""; });
  }

  // Media Card
  const mediaCard = document.getElementById("media-card");
  const mediaThumb = document.getElementById("media-thumb");
  const mediaTitle = document.getElementById("media-title");
  const mediaAuthor = document.getElementById("media-author");
  const mediaDuration = document.getElementById("media-duration");
  const playlistBadge = document.getElementById("playlist-badge");

  const platformName = document.getElementById("platform-name");
  const typeChip = document.getElementById("type-chip");
  const metaMaxRes = document.getElementById("meta-max-res");
  const metaOpenLink = document.getElementById("meta-open-link");
  const metaDuration = document.getElementById("meta-duration");
  const metaViews = document.getElementById("meta-views");
  const metaDate = document.getElementById("meta-date");

  // Preview Player Modal
  const btnPlayPreview = document.getElementById("btn-play-preview");
  const previewModal = document.getElementById("preview-modal");
  const btnClosePreview = document.getElementById("btn-close-preview");
  const modalPlayerContainer = document.getElementById("modal-player-container");
  const modalMediaTitle = document.getElementById("modal-media-title");
  const modalPlatformBadge = document.getElementById("modal-platform-badge");
  const btnModalDownload = document.getElementById("btn-modal-download");
  const coverContainer = document.getElementById("cover-container");

  // Theme Switcher Elements
  const themeToggle = document.getElementById("theme-toggle");
  const themeLabel = document.getElementById("theme-label");
  const btnThemeDark = document.getElementById("btn-theme-dark");
  const btnThemeLight = document.getElementById("btn-theme-light");

  // Mode Tabs (Áudio vs Vídeo)
  const modeAudioBtn = document.getElementById("mode-audio-btn");
  const modeVideoBtn = document.getElementById("mode-video-btn");
  const audioSettingsBox = document.getElementById("audio-settings-box");
  const videoSettingsBox = document.getElementById("video-settings-box");
  const audioQualityGrid = document.getElementById("audio-quality-grid");

  // Custom Apple Dropdowns Elements
  const resolutionDropdown = document.getElementById("resolution-dropdown");
  const resolutionTrigger = document.getElementById("resolution-trigger");
  const resolutionCurrentLabel = document.getElementById("resolution-current-label");
  const resolutionMenu = document.getElementById("resolution-menu");
  const videoResolutionValue = document.getElementById("video-resolution-value");

  const containerDropdown = document.getElementById("container-dropdown");
  const containerTrigger = document.getElementById("container-trigger");
  const containerCurrentLabel = document.getElementById("container-current-label");
  const containerMenu = document.getElementById("container-menu");
  const videoContainerValue = document.getElementById("video-container-value");

  // Destination Folder & Action Buttons
  const btnStartDownload = document.getElementById("btn-start-download");
  const currentDestPath = document.getElementById("current-dest-path");
  const settingsFolderText = document.getElementById("settings-folder-text");
  const navFolderLabel = document.getElementById("nav-folder-label");
  const btnQuickFolder = document.getElementById("btn-quick-folder");
  const btnChangeFolder = document.getElementById("btn-change-folder");
  const btnChangeFolderInline = document.getElementById("btn-change-folder-inline");
  const btnOpenFolderInline = document.getElementById("btn-open-folder-inline");
  const btnOpenFolderQueue = document.getElementById("btn-open-folder-queue");
  const btnOpenFolderHistory = document.getElementById("btn-open-folder-history");

  // Queues & History
  const queueCount = document.getElementById("queue-count");
  const historyCount = document.getElementById("history-count");
  const emptyQueue = document.getElementById("empty-queue");
  const queueList = document.getElementById("queue-list");
  const emptyHistory = document.getElementById("empty-history");
  const historyList = document.getElementById("history-list");
  const btnClearCompleted = document.getElementById("btn-clear-completed");
  const btnClearHistory = document.getElementById("btn-clear-history");
  const queueMoreRow = document.getElementById("queue-more-row");
  const btnQueueMore = document.getElementById("btn-queue-more");

  // ================= THEME SWITCHER (PRETO / BRANCO) =================
  function setTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("download_theme", theme);

    if (themeLabel) {
      themeLabel.textContent = theme === "dark" ? "Escuro" : "Claro";
    }

    if (btnThemeDark && btnThemeLight) {
      if (theme === "dark") {
        btnThemeDark.classList.add("active");
        btnThemeLight.classList.remove("active");
      } else {
        btnThemeLight.classList.add("active");
        btnThemeDark.classList.remove("active");
      }
    }
  }

  const storedTheme = localStorage.getItem("download_theme");
  const savedTheme = storedTheme === "dark" || storedTheme === "light" ? storedTheme : "light";
  setTheme(savedTheme);

  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "dark";
      setTheme(current === "dark" ? "light" : "dark");
    });
  }

  if (btnThemeDark) {
    btnThemeDark.addEventListener("click", () => setTheme("dark"));
  }
  if (btnThemeLight) {
    btnThemeLight.addEventListener("click", () => setTheme("light"));
  }

  // ================= TABS NAVIGATION =================
  navTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetId = tab.dataset.tab;
      navTabs.forEach((t) => t.classList.remove("active"));
      viewPanels.forEach((v) => v.classList.remove("active"));

      tab.classList.add("active");
      const targetPanel = document.getElementById(targetId);
      if (targetPanel) targetPanel.classList.add("active");

      if (targetId === "tab-queue") refreshJobs();
      if (targetId === "tab-history") loadHistory();
      if (targetId === "tab-settings") loadSettings();
    });
  });

  // ================= CUSTOM APPLE SELECT LOGIC =================
  function closeAllDropdowns() {
    if (resolutionDropdown) resolutionDropdown.classList.remove("open");
    if (containerDropdown) containerDropdown.classList.remove("open");
  }

  if (resolutionTrigger) {
    resolutionTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = resolutionDropdown.classList.contains("open");
      closeAllDropdowns();
      if (!isOpen) resolutionDropdown.classList.add("open");
    });
  }

  if (containerTrigger) {
    containerTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = containerDropdown.classList.contains("open");
      closeAllDropdowns();
      if (!isOpen) containerDropdown.classList.add("open");
    });
  }

  // Fechar selects ao clicar fora ou pressionar ESC
  document.addEventListener("click", closeAllDropdowns);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllDropdowns();
  });

  // Configurar itens do contentor (MP4 / MKV)
  if (containerMenu) {
    containerMenu.querySelectorAll(".select-item").forEach((item) => {
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        const val = item.dataset.value;
        const title = item.querySelector(".item-title") ? item.querySelector(".item-title").textContent : val.toUpperCase();
        videoContainerValue.value = val;
        containerCurrentLabel.textContent = title;

        containerMenu.querySelectorAll(".select-item").forEach((i) => i.classList.remove("active"));
        item.classList.add("active");
        closeAllDropdowns();
      });
    });
  }

  // ================= PASTE & AUTO-DETECT =================
  async function pasteClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim().startsWith("http")) {
        urlInput.value = text.trim();
        showToast("Ligação colada com sucesso!", "success");
        triggerInspect();
      } else if (text) {
        urlInput.value = text.trim();
      }
    } catch (e) {
      urlInput.focus();
    }
  }

  if (btnPaste) btnPaste.addEventListener("click", pasteClipboard);

  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      triggerInspect();
    }
  });

  urlInput.addEventListener("paste", () => {
    setTimeout(() => {
      if (urlInput.value.trim().startsWith("http")) {
        triggerInspect();
      }
    }, 60);
  });

  // ================= INSPECT LINK =================
  if (btnInspect) btnInspect.addEventListener("click", triggerInspect);

  async function triggerInspect() {
    const url = urlInput.value.trim();
    if (!url) {
      showToast("Por favor insira uma ligação do YouTube ou de outro site.", "error");
      return;
    }

    const cookieBrowser = authCookiesEnabled?.checked ? authBrowser?.value : "";
    if (cookieBrowser && !confirmBrowserCookieUse(url, cookieBrowser)) return;
    authConsent = cookieBrowser ? `${url}|${cookieBrowser}` : "";

    setInspectLoading(true);
    mediaCard.classList.add("hidden");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 18000);

    try {
      const query = new URLSearchParams({ url });
      if (cookieBrowser) query.set("browser_cookies", cookieBrowser);
      const res = await fetch(`/api/inspect?${query}`, { signal: controller.signal });
      clearTimeout(timeoutId);
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Não foi possível extrair dados desta ligação.");
      }

      currentInspectedData = data.data;
      renderInspectedData(data.data);
      mediaCard.classList.remove("hidden");

      setTimeout(() => {
        mediaCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 100);
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === "AbortError") {
        showToast("Tempo limite esgotado ao analisar. Tente novamente.", "error");
      } else {
        showToast(err.message, "error");
      }
    } finally {
      setInspectLoading(false);
    }
  }

  function confirmBrowserCookieUse(url, browser) {
    try {
      const host = new URL(url).hostname;
      const browserNames = { edge: "Microsoft Edge", chrome: "Google Chrome", firefox: "Mozilla Firefox" };
      return window.confirm(
        `Para tentar aceder a este conteúdo, o download. vai usar cookies aplicáveis de ${browserNames[browser] || browser} no site ${host}. Isto pode permitir acesso como a tua sessão iniciada. Continuar?`
      );
    } catch {
      return false;
    }
  }

  function setInspectLoading(loading) {
    const spinner = btnInspect.querySelector(".spinner-apple");
    const label = btnInspect.querySelector(".btn-text");
    if (loading) {
      if (spinner) spinner.classList.remove("hidden");
      if (label) label.textContent = "A carregar...";
      btnInspect.disabled = true;
    } else {
      if (spinner) spinner.classList.add("hidden");
      if (label) label.textContent = "Analisar";
      btnInspect.disabled = false;
    }
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[char]);
  }

  function safeHttpUrl(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || ""), window.location.href);
      return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : "";
    } catch {
      return "";
    }
  }

  function getSafeImageUrl(rawUrl) {
    const safeUrl = safeHttpUrl(rawUrl);
    if (!safeUrl) return "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop";
    return `/api/proxy-image?url=${encodeURIComponent(safeUrl)}`;
  }

  function renderInspectedData(data) {
    // Miniatura com proxy seguro
    if (data.thumbnail) {
      mediaThumb.src = getSafeImageUrl(data.thumbnail);
      mediaThumb.onerror = () => {
        mediaThumb.onerror = null;
        mediaThumb.src = safeHttpUrl(data.thumbnail) || getSafeImageUrl("");
      };
    } else {
      mediaThumb.src = "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop";
    }

    // Título, autor e tempo de duração
    mediaTitle.textContent = data.title || "Sem título";
    mediaAuthor.textContent = data.uploader || "Criador Desconhecido";
    mediaDuration.textContent = data.duration_digital || "--:--";

    if (platformName) platformName.textContent = data.platform || "YouTube";
    if (typeChip) typeChip.textContent = data.media_type || "Vídeo Oficial";
    if (metaMaxRes) metaMaxRes.textContent = data.max_quality || "Qualidade Máxima";
    if (metaOpenLink) metaOpenLink.href = safeHttpUrl(data.webpage_url) || "#";

    if (metaDuration) metaDuration.textContent = data.duration_readable || data.duration_digital || "--:--";

    const viewsCell = document.getElementById("meta-views-cell");
    if (viewsCell) {
      if (data.views) {
        viewsCell.style.display = "flex";
        if (metaViews) metaViews.textContent = data.views;
      } else {
        viewsCell.style.display = "none";
      }
    }

    const dateCell = document.getElementById("meta-date-cell");
    if (dateCell) {
      if (data.date) {
        dateCell.style.display = "flex";
        if (metaDate) metaDate.textContent = data.date;
      } else {
        dateCell.style.display = "none";
      }
    }

    if (data.is_playlist) {
      playlistBadge.classList.remove("hidden");
      playlistBadge.textContent = `Playlist (${data.entries_count} itens)`;
    } else {
      playlistBadge.classList.add("hidden");
    }

    // Configurar opções de Áudio (Cards Apple)
    audioQualityGrid.innerHTML = "";
    (data.audio_options || []).forEach((opt, idx) => {
      const isDefault = idx === 0;
      const chip = document.createElement("label");
      chip.className = `audio-chip-item ${isDefault ? "active" : ""}`;
      chip.innerHTML = `
        <input type="radio" name="audio-quality" value="${opt.code}" data-fmt="${opt.format}" data-qual="${opt.quality}" ${isDefault ? "checked" : ""}>
        <span>${opt.label}</span>
      `;
      chip.addEventListener("click", () => {
        document.querySelectorAll(".audio-chip-item").forEach((el) => el.classList.remove("active"));
        chip.classList.add("active");
        chip.querySelector("input").checked = true;
      });
      audioQualityGrid.appendChild(chip);
    });

    // Configurar opções de Vídeo no Custom Apple Dropdown
    if (resolutionMenu) {
      resolutionMenu.innerHTML = "";
      const resolutions = data.video_resolutions || [{ height: "best", label: "Melhor Qualidade (Auto)" }];

      resolutions.forEach((res, index) => {
        const isFirst = index === 0;
        const item = document.createElement("div");
        item.className = `select-item ${isFirst ? "active" : ""}`;
        item.dataset.value = res.height;

        let subtitle = "Qualidade original da plataforma";
        if (res.height === "best") subtitle = "Resolução máxima sem limite de taxa";
        else if (res.height === 2160) subtitle = "Ultra HD 4K • Máxima fidelidade";
        else if (res.height === 1440) subtitle = "Quad HD 2K • Alta nitidez";
        else if (res.height === 1080) subtitle = "Full HD • Padrão de estúdio";
        else if (res.height === 720) subtitle = "HD Padrão • Equilíbrio e rapidez";
        else if (res.height <= 480) subtitle = "Qualidade compacta para poupar espaço";

        item.innerHTML = `
          <div class="item-text">
            <span class="item-title">${res.label}</span>
            <span class="item-sub">${subtitle}</span>
          </div>
          <span class="item-check">✓</span>
        `;

        if (isFirst) {
          videoResolutionValue.value = res.height;
          resolutionCurrentLabel.textContent = res.label;
        }

        item.addEventListener("click", (e) => {
          e.stopPropagation();
          videoResolutionValue.value = res.height;
          resolutionCurrentLabel.textContent = res.label;
          resolutionMenu.querySelectorAll(".select-item").forEach((i) => i.classList.remove("active"));
          item.classList.add("active");
          closeAllDropdowns();
        });

        resolutionMenu.appendChild(item);
      });
    }
  }

  // ================= PREVIEW PLAYER MODAL =================
  if (btnPlayPreview) {
    btnPlayPreview.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!currentInspectedData) return;
      openPreviewModal(currentInspectedData);
    });
  }

  if (coverContainer) {
    coverContainer.addEventListener("click", () => {
      if (!currentInspectedData) return;
      openPreviewModal(currentInspectedData);
    });
  }

  function openPreviewModal(data) {
    modalMediaTitle.textContent = data.title || "Pré-visualização";
    modalPlatformBadge.textContent = data.platform || "YouTube";
    modalPlayerContainer.innerHTML = "";

    const pType = data.preview_type;
    const pUrl = safeHttpUrl(data.preview_url);

    if (pType === "embed" && pUrl) {
      modalPlayerContainer.innerHTML = `
        <iframe src="${escapeHtml(pUrl)}" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
      `;
    } else if (pType === "video" && pUrl) {
      modalPlayerContainer.innerHTML = `
        <video src="${escapeHtml(pUrl)}" controls autoplay playsinline style="width: 100%; height: 100%; object-fit: contain;"></video>
      `;
    } else if (pType === "audio" && pUrl) {
      modalPlayerContainer.innerHTML = `
        <div style="text-align: center; padding: 24px;">
          <img src="${getSafeImageUrl(data.thumbnail)}" style="width: 150px; height: 150px; border-radius: 12px; margin-bottom: 18px; object-fit: cover;" referrerpolicy="no-referrer">
          <audio src="${escapeHtml(pUrl)}" controls autoplay style="width: 84%; display: block; margin: 0 auto;"></audio>
        </div>
      `;
    } else {
      modalPlayerContainer.innerHTML = `
        <div style="text-align: center; padding: 40px; color: var(--text-body);">
          <img src="${getSafeImageUrl(data.thumbnail)}" style="width: 180px; height: 110px; border-radius: 10px; margin-bottom: 14px; object-fit: cover;" referrerpolicy="no-referrer">
          <p style="font-size: 1rem; font-weight: 700; color: var(--text-title); margin-bottom: 6px;">${escapeHtml(data.title)}</p>
          <p style="font-size: 0.82rem; color: var(--text-muted);">Pode descarregar o ficheiro completo diretamente abaixo.</p>
        </div>
      `;
    }

    previewModal.classList.remove("hidden");
  }

  function closePreviewModal() {
    previewModal.classList.add("hidden");
    modalPlayerContainer.innerHTML = "";
  }

  if (btnClosePreview) {
    btnClosePreview.addEventListener("click", closePreviewModal);
  }

  previewModal.addEventListener("click", (e) => {
    if (e.target === previewModal) {
      closePreviewModal();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !previewModal.classList.contains("hidden")) {
      closePreviewModal();
    }
  });

  if (btnModalDownload) {
    btnModalDownload.addEventListener("click", () => {
      closePreviewModal();
      btnStartDownload.click();
    });
  }

  // ================= MODO SWITCH (ÁUDIO VS VÍDEO) =================
  modeAudioBtn.addEventListener("click", () => {
    currentMode = "audio";
    modeAudioBtn.classList.add("active");
    modeVideoBtn.classList.remove("active");
    audioSettingsBox.classList.remove("hidden");
    videoSettingsBox.classList.add("hidden");
  });

  modeVideoBtn.addEventListener("click", () => {
    currentMode = "video";
    modeVideoBtn.classList.add("active");
    modeAudioBtn.classList.remove("active");
    videoSettingsBox.classList.remove("hidden");
    audioSettingsBox.classList.add("hidden");
  });

  // ================= INICIAR DOWNLOAD =================
  btnStartDownload.addEventListener("click", async () => {
    if (!currentInspectedData) return;

    let payload = {
      url: currentInspectedData.webpage_url || urlInput.value.trim(),
      mode: currentMode,
      title: currentInspectedData.title,
      thumbnail: currentInspectedData.thumbnail,
      download_dir: currentDownloadDir,
    };

    if (authCookiesEnabled?.checked) {
      const browser = authBrowser?.value || "edge";
      const consentKey = `${payload.url}|${browser}`;
      if (authConsent !== consentKey && !confirmBrowserCookieUse(payload.url, browser)) return;
      authConsent = consentKey;
      payload.browser_cookies = browser;
    }

    if (currentMode === "audio") {
      const selectedRadio = document.querySelector('input[name="audio-quality"]:checked');
      payload.audio_format = selectedRadio ? selectedRadio.dataset.fmt : "mp3";
      payload.audio_quality = selectedRadio ? selectedRadio.dataset.qual : "320k";
      payload.embed_thumbnail = document.getElementById("audio-embed-art").checked;
      payload.embed_metadata = document.getElementById("audio-embed-meta").checked;
    } else {
      payload.quality = videoResolutionValue ? videoResolutionValue.value : "best";
      payload.container = videoContainerValue ? videoContainerValue.value : "mp4";
      payload.embed_thumbnail = document.getElementById("video-embed-thumb").checked;
      payload.embed_metadata = document.getElementById("video-embed-meta").checked;
    }

    try {
      const res = await fetch("/api/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.detail || "Erro ao iniciar transferência.");
      }

      showToast(`Transferência iniciada. Destino: ${currentDownloadDir}`, "success");

      // Limpar campo e ocultar card
      urlInput.value = "";
      authConsent = "";
      mediaCard.classList.add("hidden");
      currentInspectedData = null;

      // Navegar para aba de transferências
      document.querySelector('[data-tab="tab-queue"]').click();
      refreshJobs();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  // ================= GESTÃO DE TRANSFERÊNCIAS (COM LOCALIZAÇÃO EXPLÍCITA) =================
  async function refreshJobs() {
    try {
      const res = await fetch("/api/jobs");
      const data = await res.json();
      if (data.success) {
        activeJobs = data.jobs || [];
        renderQueue(activeJobs);
      }
    } catch (e) {
      console.error(e);
    }
  }

  function renderQueue(jobs) {
    const runningJobs = jobs.filter((j) => ["queued", "downloading", "converting"].includes(j.status));

    if (runningJobs.length > 0) {
      queueCount.classList.remove("hidden");
      queueCount.textContent = runningJobs.length;
    } else {
      queueCount.classList.add("hidden");
    }

    if (!jobs || jobs.length === 0) {
      emptyQueue.classList.remove("hidden");
      queueList.innerHTML = "";
      if (queueMoreRow) queueMoreRow.classList.add("hidden");
      return;
    }

    emptyQueue.classList.add("hidden");
    queueList.innerHTML = "";

    const visibleJobs = showAllJobs ? jobs : jobs.slice(0, MAX_VISIBLE_JOBS);
    if (queueMoreRow) {
      const hiddenCount = Math.max(0, jobs.length - visibleJobs.length);
      queueMoreRow.classList.toggle("hidden", hiddenCount === 0 && !showAllJobs);
      if (btnQueueMore) btnQueueMore.textContent = showAllJobs ? "Mostrar menos" : `Mostrar mais (${hiddenCount})`;
    }

    visibleJobs.forEach((job) => {
      const card = document.createElement("div");
      card.className = "queue-card-item";

      let statusBadge = "";
      let statusClass = job.status;
      let statusText = "";

      switch (job.status) {
        case "downloading":
          statusText = "A descarregar...";
          break;
        case "converting":
          statusText = "A processar áudio e vídeo (FFmpeg)...";
          break;
        case "finished":
          statusText = "Concluído";
          break;
        case "error":
          statusText = "Erro";
          break;
        case "cancelled":
          statusText = "Cancelado";
          break;
        default:
          statusText = "Na fila de espera";
      }

      statusBadge = `<span class="queue-status-tag ${statusClass}">${statusText}</span>`;

      let actionsHtml = "";
      if (["queued", "downloading", "converting"].includes(job.status)) {
        actionsHtml = `
          <button class="btn-card-action" onclick="cancelJob('${job.job_id}')">Cancelar</button>
          <button class="btn-card-action remove" onclick="removeJob('${job.job_id}')" title="Cancelar e remover esta tarefa da lista">Remover</button>
        `;
      } else if (job.status === "finished") {
        actionsHtml = `
          <button class="btn-card-action play" onclick="playFile('${encodeURIComponent(job.filepath || "")}')" title="Reproduzir ficheiro diretamente">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
            <span>Reproduzir</span>
          </button>
          <button class="btn-card-action" onclick="openFileFolder('${encodeURIComponent(job.filepath || "")}')" title="Mostrar ficheiro selecionado no Explorador de Ficheiros">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
            <span>Abrir Pasta</span>
          </button>
          <button class="btn-card-action remove" onclick="removeJob('${job.job_id}')" title="Remover da lista; o ficheiro fica guardado">Remover</button>
        `;
      } else {
        actionsHtml = `<button class="btn-card-action remove" onclick="removeJob('${job.job_id}')">Remover da lista</button>`;
      }

      // Caminho exato de destino mostrado de forma explícita e elegante
      const targetFolder = job.download_dir || currentDownloadDir || "Downloads";
      const targetLocation = job.filepath || (job.filename ? `${targetFolder}\\${job.filename}` : targetFolder);

      card.innerHTML = `
        <div class="queue-card-top">
          <img src="${getSafeImageUrl(job.thumbnail)}" class="queue-card-thumb" referrerpolicy="no-referrer" alt="">
          <div class="queue-card-info">
          <div class="queue-card-name" title="${escapeHtml(job.title)}">${escapeHtml(job.title)}</div>
            <div style="display: flex; align-items: center; gap: 8px;">
              ${statusBadge}
              ${job.filename ? `<span style="font-size: 0.74rem; color: var(--text-muted); font-family: var(--font-mono);">${escapeHtml(job.filename)}</span>` : ""}
            </div>
          </div>
          <div class="queue-card-actions">
            ${actionsHtml}
          </div>
        </div>

        <div class="queue-progress-track">
          <div class="queue-progress-bar" style="width: ${job.progress}%;"></div>
        </div>

        <div class="queue-stats-row">
          <span>${job.speed || (job.status === "finished" ? "Download 100%" : "--")}</span>
          <span>${job.downloaded_bytes ? `${job.downloaded_bytes} / ${job.total_bytes}` : job.status === "finished" ? "Concluído" : "A preparar"}</span>
          <span>ETA: ${job.eta || "00:00"}</span>
        </div>

        <!-- Banner com a pasta exata para onde transferiu o vídeo -->
        <div class="job-destination-banner">
          <div class="job-dest-left">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
            <span class="job-dest-label">${job.status === 'finished' ? 'Guardado em:' : 'A gravar em:'}</span>
            <span class="job-dest-path" title="${escapeHtml(targetLocation)}">${escapeHtml(targetLocation)}</span>
          </div>
          <button type="button" class="btn-dest-action" onclick="openFileFolder('${encodeURIComponent(job.filepath || job.download_dir || currentDownloadDir)}')" title="Ver no Explorador de Ficheiros">
            <span>Abrir no Windows</span>
          </button>
        </div>
        ${job.error ? `<p class="queue-error-message">${escapeHtml(job.error)}</p>` : ""}
      `;

      queueList.appendChild(card);
    });
  }

  // Polling a cada 1s para atualizar fila
  pollInterval = setInterval(refreshJobs, 1000);

  if (btnQueueMore) {
    btnQueueMore.addEventListener("click", () => {
      showAllJobs = !showAllJobs;
      renderQueue(activeJobs);
    });
  }

  if (btnClearCompleted) {
    btnClearCompleted.addEventListener("click", async () => {
      try {
        const res = await fetch("/api/clear-completed", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(res.status === 404 || res.status === 405
          ? "Esta página está ligada a uma versão antiga. Abre novamente com Start.bat."
          : data.detail || "Não foi possível limpar as transferências.");
        showToast(`${data.removed} tarefa(s) removida(s) da lista. Os ficheiros ficam guardados.`, "success");
        refreshJobs();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  if (btnClearHistory) {
    btnClearHistory.addEventListener("click", async () => {
      if (!window.confirm("Limpar os registos da biblioteca? Os ficheiros transferidos continuam guardados no computador.")) return;
      btnClearHistory.disabled = true;
      try {
        const res = await fetch("/api/history/clear", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(res.status === 404 || res.status === 405
          ? "Esta página está ligada a uma versão antiga. Abre novamente com Start.bat."
          : data.detail || "Não foi possível limpar a biblioteca.");
        historyCount.textContent = "0";
        renderHistory([]);
        showToast(`${data.removed} registo(s) removido(s). Os ficheiros continuam guardados.`, "success");
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        btnClearHistory.disabled = false;
      }
    });
  }

  // Ações globais nos cartões
  window.cancelJob = async (id) => {
    try {
      await fetch(`/api/cancel/${id}`, { method: "POST" });
      refreshJobs();
    } catch (e) {
      showToast("Erro ao cancelar download.", "error");
    }
  };

  window.removeJob = async (id) => {
    try {
      const res = await fetch(`/api/remove/${encodeURIComponent(id)}`, { method: "POST" });
      const contentType = res.headers.get("content-type") || "";
      const data = contentType.includes("application/json") ? await res.json() : {};
      if (!res.ok || !data.success) {
        throw new Error(res.status === 404 || res.status === 405
          ? "Esta página está ligada a uma versão antiga. Abre novamente com Start.bat."
          : data.detail || `Não foi possível remover a tarefa (erro ${res.status}).`);
      }
      await refreshJobs();
      if (!data.removed) showToast("A transferência já não estava na lista. A lista foi atualizada.", "success");
    } catch (err) {
      showToast(err.message || "Não foi possível remover a tarefa. Verifique a ligação à aplicação.", "error");
    }
  };

  window.playFile = async (encodedPath) => {
    try {
      const path = decodeURIComponent(encodedPath || "");
      await fetch("/api/play-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
    } catch (e) {
      showToast("Erro ao reproduzir ficheiro.", "error");
    }
  };

  window.openFileFolder = async (encodedPath) => {
    try {
      const path = decodeURIComponent(encodedPath || "");
      await fetch("/api/open-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
    } catch (e) {
      showToast("Erro ao abrir pasta.", "error");
    }
  };

  // ================= BIBLIOTECA / HISTÓRICO (COM LOCALIZAÇÃO DO FICHEIRO) =================
  async function loadHistory() {
    try {
      const res = await fetch("/api/history");
      const data = await res.json();
      if (data.success) {
        const items = data.history || [];
        historyCount.textContent = items.length;
        renderHistory(items);
      }
    } catch (e) {
      console.error(e);
    }
  }

  function renderHistory(items) {
    if (!items || items.length === 0) {
      emptyHistory.classList.remove("hidden");
      historyList.innerHTML = "";
      return;
    }

    emptyHistory.classList.add("hidden");
    historyList.innerHTML = "";

    items.forEach((item) => {
      const card = document.createElement("div");
      card.className = "library-card";
      card.innerHTML = `
        <div class="library-top-row">
          <img src="${getSafeImageUrl(item.thumbnail)}" class="library-cover" referrerpolicy="no-referrer" alt="">
          <div class="library-info">
            <div class="library-item-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
            <div class="library-item-meta">
              <span style="color: var(--orange); font-weight: 700;">${escapeHtml(item.format)}</span>
              <span>${escapeHtml(item.size)}</span>
              <span>${escapeHtml(item.date)}</span>
            </div>
          </div>
        </div>

        <!-- Localização exata do vídeo no computador -->
        <div class="library-file-location" title="${escapeHtml(item.filepath)}">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
          <span>${escapeHtml(item.filepath || 'Local de gravação padrão')}</span>
        </div>

        <div class="library-bottom-actions">
          <button class="btn-card-action play" onclick="playFile('${encodeURIComponent(item.filepath)}')">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
            <span>Reproduzir</span>
          </button>
          <button class="btn-card-action" onclick="openFileFolder('${encodeURIComponent(item.filepath)}')">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
            <span>Mostrar na Pasta</span>
          </button>
        </div>
      `;
      historyList.appendChild(card);
    });
  }

  // ================= DEFINIÇÕES & GESTÃO DA PASTA =================
  async function loadSettings() {
    try {
      const res = await fetch("/api/settings");
      const data = await res.json();
      if (data.success && data.download_dir) {
        currentDownloadDir = data.download_dir;
        updateFolderDisplays(currentDownloadDir);
      }
      const ffmpegStatus = document.getElementById("ffmpeg-status-text");
      const ffmpegIndicator = ffmpegStatus ? ffmpegStatus.closest(".status-indicator-orange") : null;
      if (ffmpegStatus) {
        ffmpegStatus.textContent = data.ffmpeg_detected
          ? "FFmpeg pronto para processar ficheiros"
          : "FFmpeg não encontrado; algumas conversões podem falhar";
      }
      if (ffmpegIndicator) ffmpegIndicator.classList.toggle("unavailable", !data.ffmpeg_detected);
    } catch (e) {
      console.error(e);
    }
  }

  function updateFolderDisplays(dirPath) {
    if (!dirPath) return;
    currentDownloadDir = dirPath;
    if (settingsFolderText) settingsFolderText.textContent = dirPath;
    if (currentDestPath) currentDestPath.textContent = dirPath;

    // Atualizar pill da navbar com o nome da pasta
    if (navFolderLabel) {
      const parts = dirPath.split(/[\\/]/).filter(Boolean);
      navFolderLabel.textContent = parts[parts.length - 1] || "Downloads";
    }
  }

  async function chooseFolderAction() {
    try {
      const res = await fetch("/api/choose-folder", { method: "POST" });
      const data = await res.json();
      if (data.success && data.download_dir) {
        updateFolderDisplays(data.download_dir);
        showToast(`Pasta alterada para: ${data.download_dir}`, "success");
      }
    } catch (e) {
      showToast("Não foi possível alterar a pasta.", "error");
    }
  }

  if (btnChangeFolder) btnChangeFolder.addEventListener("click", chooseFolderAction);
  if (btnChangeFolderInline) btnChangeFolderInline.addEventListener("click", chooseFolderAction);

  if (btnOpenFolderInline) {
    btnOpenFolderInline.addEventListener("click", () => {
      window.openFileFolder(currentDownloadDir);
    });
  }

  if (btnQuickFolder) {
    btnQuickFolder.addEventListener("click", () => {
      window.openFileFolder(currentDownloadDir);
    });
  }

  if (btnOpenFolderQueue) {
    btnOpenFolderQueue.addEventListener("click", () => {
      window.openFileFolder(currentDownloadDir);
    });
  }

  if (btnOpenFolderHistory) {
    btnOpenFolderHistory.addEventListener("click", () => {
      window.openFileFolder(currentDownloadDir);
    });
  }

  // ================= TOASTS =================
  function showToast(msg, type = "success") {
    const container = document.getElementById("toast-container");
    const toast = document.createElement("div");
    toast.className = `toast-item ${type}`;
    toast.innerHTML = `
      <span>${type === "success" ? "✓" : "✕"}</span>
      <span>${escapeHtml(msg)}</span>
    `;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(8px)";
      setTimeout(() => toast.remove(), 250);
    }, 3500);
  }

  // Inicializar pasta e definições
  loadSettings();
});
