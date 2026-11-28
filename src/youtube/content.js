  function youtubeRouteInfo(url = location.href) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      if (!/^(?:(?:www|m)\.youtube\.com|127\.0\.0\.1|localhost)$/.test(host)) return null;
      if (parsed.pathname === "/watch") {
        const id = parsed.searchParams.get("v");
        return /^[\w-]{11}$/.test(id || "")
          ? { videoId: id, mode: host === "m.youtube.com" ? "mobile-watch" : "watch" }
          : null;
      }
      const shortsMatch = /^\/shorts\/([\w-]{11})(?:\/|$)/.exec(parsed.pathname);
      if (shortsMatch) {
        return { videoId: shortsMatch[1], mode: "shorts" };
      }
      return null;
    } catch { return null; }
  }

  function youtubeVideoId(url = location.href) {
    return youtubeRouteInfo(url)?.videoId || null;
  }

  function chineseScript(value) {
    const raw = String(value || "").trim();
    if (/^(?:zh[-_](?:tw|hk|mo|hant)|traditional\s+chinese|繁體|正體)/i.test(raw)) return "hant";
    if (/^(?:zh[-_](?:cn|sg|hans)|simplified\s+chinese|简体|簡體)/i.test(raw)) return "hans";
    return "";
  }

  function normalizeLanguageTag(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    if (isChineseLanguage(raw)) return "zh";
    const aliases = {
      english: "en", 英文: "en", 英語: "en",
      japanese: "ja", 日文: "ja", 日語: "ja", 日本語: "ja",
      korean: "ko", 韓文: "ko", 韓語: "ko", 한국어: "ko",
      spanish: "es", 西班牙文: "es", español: "es",
      french: "fr", 法文: "fr", français: "fr",
      german: "de", 德文: "de", deutsch: "de",
    };
    const lower = raw.toLowerCase();
    return aliases[lower] || lower.split(/[-_]/)[0];
  }

  function sameLanguage(a, b) {
    const tagA = normalizeLanguageTag(a);
    const tagB = normalizeLanguageTag(b);
    return Boolean(tagA && tagB && tagA === tagB);
  }

  function selectYoutubeTrack(snapshot, targetLanguage = "") {
    const tracks = Array.isArray(snapshot?.tracks) ? snapshot.tracks : [];
    const selected = snapshot?.selected;
    const chosen = tracks.find((track) => selected?.vssId && track.vssId === selected.vssId) ||
      tracks.find((track) => selected?.languageCode && track.languageCode === selected.languageCode && track.kind === selected.kind);
    if (chosen && (!targetLanguage || !sameLanguage(chosen.languageCode, targetLanguage))) return chosen;
    const pool = targetLanguage ? tracks.filter((track) => !sameLanguage(track.languageCode, targetLanguage)) : [];
    const candidates = pool.length ? pool : tracks;
    const defaultTrack = tracks[snapshot?.defaultIndex];
    return (defaultTrack && candidates.includes(defaultTrack) ? defaultTrack : null) ||
      candidates.find((track) => track.kind !== "asr") || candidates[0] || chosen || null;
  }

  function selectTargetYoutubeTrack(snapshot, sourceTrack, targetLanguage = "", forceAi = false) {
    if (forceAi || !sourceTrack || !targetLanguage || sameLanguage(sourceTrack.languageCode, targetLanguage)) return null;
    const tracks = Array.isArray(snapshot?.tracks) ? snapshot.tracks : [];
    const human = tracks.filter((track) => track !== sourceTrack && track.kind !== "asr");
    const targetLower = String(targetLanguage).trim().toLowerCase();
    const targetScript = chineseScript(targetLanguage);
    return human.find((track) => String(track.languageCode || "").toLowerCase() === targetLower) ||
      (targetScript && human.find((track) => chineseScript(track.languageCode) === targetScript)) ||
      human.find((track) => sameLanguage(track.languageCode, targetLanguage)) || null;
  }

  function youtubeTrackKey(track) {
    return JSON.stringify([track?.languageCode, track?.kind || "", track?.vssId || ""]);
  }

  function youtubeCaptionUrl(track, snapshot) {
    const url = new URL(track.baseUrl);
    if (
      url.protocol !== "https:" ||
      !/^(?:www|m)\.youtube\.com$/i.test(url.hostname) ||
      url.pathname !== "/api/timedtext" ||
      url.username ||
      url.password ||
      url.searchParams.get("v") !== snapshot.videoId ||
      url.searchParams.has("tlang")
    ) {
      throw new Error("Invalid YouTube caption URL.");
    }
    const defaults = {
      xorb: "2",
      xobt: "3",
      xovt: "3",
      ...(url.searchParams.has("c") ? {} : { c: "WEB", cplayer: "UNIPLAYER" }),
    };
    for (const [key, value] of Object.entries({ ...snapshot.clientParams, ...defaults })) {
      if (
        ["cbrand", "cbr", "cbrver", "cos", "cosver", "cplatform", "cver", "xorb", "xobt", "xovt", "c", "cplayer"].includes(key) &&
        typeof value === "string" &&
        value &&
        !url.searchParams.has(key)
      ) {
        url.searchParams.set(key, value);
      }
    }
    const candidates = [...(snapshot.observedUrls || []).slice().reverse(), ...(snapshot.audioUrls || [])];
    for (const value of candidates) {
      let candidate;
      try { candidate = new URL(value); } catch { continue; }
      if (candidate.protocol !== "https:" || !/^(?:www|m)\.youtube\.com$/i.test(candidate.hostname) || candidate.pathname !== "/api/timedtext") continue;
      if (candidate.searchParams.get("v") !== snapshot.videoId) continue;
      if (candidate.searchParams.get("lang") !== track.languageCode ||
        (candidate.searchParams.get("kind") || "") !== (track.kind || "") ||
        (candidate.searchParams.get("name") || "") !== (url.searchParams.get("name") || "")) continue;
      if (candidate.searchParams.get("pot")) {
        for (const [key, value] of candidate.searchParams) {
          if (!["fmt", "tlang"].includes(key)) url.searchParams.set(key, value);
        }
        break;
      }
    }
    url.searchParams.set("fmt", "json3");
    return url.href;
  }

  function subtitleIndexAtTime(cues, time) {
    if (!Array.isArray(cues) || !cues.length) return -1;
    let lo = 0, hi = cues.length - 1;
    while (lo <= hi) {
      const middle = (lo + hi) >> 1;
      const cue = cues[middle];
      if (time < cue.start) hi = middle - 1;
      else if (time >= cue.end) lo = middle + 1;
      else return middle;
    }
    return -1;
  }

  function subtitleAtTime(cues, time) {
    const idx = subtitleIndexAtTime(cues, time);
    return idx >= 0 ? cues[idx] : null;
  }

  function activeSubtitlesAtTime(cues, time) {
    const idx = subtitleIndexAtTime(cues, time);
    if (idx < 0) return { prev: null, cue: null };
    const cue = cues[idx];
    const candidate = idx > 0 ? cues[idx - 1] : null;
    const prev =
      candidate &&
      (candidate.displayEnd ?? candidate.end) > time &&
      candidate.text !== cue.text
        ? candidate
        : null;
    return { prev, cue };
  }

  function nextSubtitleBoundaryMs(cues, time) {
    if (!Array.isArray(cues) || !cues.length) return null;
    let lo = 0, hi = cues.length - 1;
    while (lo <= hi) {
      const middle = (lo + hi) >> 1;
      const cue = cues[middle];
      if (time < cue.start) hi = middle - 1;
      else if (time >= cue.end) lo = middle + 1;
      else {
        const prevEnd = middle > 0 ? (cues[middle - 1].displayEnd ?? cues[middle - 1].end) : 0;
        return prevEnd > time ? Math.min(prevEnd, cue.end) : cue.end;
      }
    }
    return cues[lo]?.start ?? null;
  }

  function setSubtitleStatus(text, error = false) {
    if (!subtitleView) return;
    clearTimeout(subtitleView.errorTimer);
    subtitleView.status.textContent = text;
    subtitleView.status.dataset.error = String(error);
    subtitleView.retry.hidden = !error;
    subtitleView.host.dataset.idle = String(Boolean(subtitleView.controls?.hidden) && !text);
    if (error && text) {
      subtitleView.errorTimer = setTimeout(() => {
        if (subtitleView?.status.dataset.error === "true") setSubtitleStatus("");
      }, subtitleView.dismissMs ?? SUBTITLE_DISMISS_MS);
    }
  }

  function findNativeCcButton(player) {
    return player?.querySelector?.(".ytp-right-controls .ytp-subtitles-button, .ytp-chrome-bottom .ytp-subtitles-button") || null;
  }

  function syncSubtitleTriggerDock(view = subtitleView) {
    if (!view) return;
    const cc = view.mode === "shorts" ? null : findNativeCcButton(view.player);
    if (cc && cc.parentElement) {
      if (view.trigger.previousElementSibling !== cc) cc.after(view.trigger);
      view.trigger.dataset.docked = "control";
    } else {
      if (view.trigger.parentElement !== view.toolbar) view.toolbar.append(view.trigger);
      view.trigger.dataset.docked = "overlay";
    }
  }

  function updateSubtitlePosition(view = subtitleView) {
    if (!view) return;
    const playerRect = view.player.getBoundingClientRect();
    let bottom = view.mode === "shorts" ? 72 : 0;
    for (const controls of view.player.querySelectorAll(YOUTUBE_BOTTOM_CONTROLS_SELECTOR)) {
      const rect = controls.getBoundingClientRect();
      if (rect.width < playerRect.width / 2 || rect.height <= 0 ||
        rect.top < playerRect.top + playerRect.height / 2 || rect.top >= playerRect.bottom) continue;
      let visible = true;
      for (let element = controls; element; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0) { visible = false; break; }
        if (element === view.player) break;
      }
      if (visible) bottom = Math.max(bottom, Math.ceil(playerRect.bottom - rect.top + 8));
    }
    const value = `${bottom}px`;
    if (view.host.style.getPropertyValue("--subtitle-controls-bottom") !== value) {
      view.host.style.setProperty("--subtitle-controls-bottom", value);
    }
  }

  function schedulePreferencesHide(view = subtitleView) {
    if (!view) return;
    clearTimeout(view.controlsTimer);
    if (!view.controls.hidden) {
      view.controlsTimer = setTimeout(() => {
        setPreferencesOpen(view, false);
      }, view.dismissMs ?? SUBTITLE_DISMISS_MS);
    }
  }

  function setPreferencesOpen(view = subtitleView, open = Boolean(view?.controls.hidden)) {
    if (!view) return;
    syncSubtitleTriggerDock(view);
    view.controls.hidden = !open;
    view.trigger.setAttribute("aria-expanded", String(open));
    if (open) {
      const playerRect = view.player.getBoundingClientRect?.();
      const triggerRect = view.trigger.getBoundingClientRect?.();
      if (playerRect?.width > 0 && triggerRect?.width > 0) {
        const right = Math.max(8, Math.min(Math.max(8, playerRect.width - 252), Math.round(playerRect.right - triggerRect.right)));
        view.controls.style.setProperty("--pref-right", `${right}px`);
        view.controls.style.setProperty("--pref-offset", `${Math.max(52, Math.round(playerRect.bottom - triggerRect.top + 8))}px`);
      }
    }
    schedulePreferencesHide(view);
    view.host.dataset.idle = String(!open && !view.status.textContent);
  }

  function renderSubtitles(session = subtitleSession) {
    if (!subtitleView || !session || session !== subtitleSession) return;
    clearTimeout(session.renderTimer);
    const ad = session.player.classList.contains("ad-showing") || session.player.classList.contains("ad-interrupting");
    const nowMs = session.video.currentTime * 1000;
    const { prev, cue } = ad ? { prev: null, cue: null } : activeSubtitlesAtTime(session.cues, nowMs);
    if (subtitleView.prevSource && subtitleView.prevTranslation) {
      const prevSrcText = prev?.text || "";
      const prevTransText = prev?.translation || "";
      if (subtitleView.prevSource.textContent !== prevSrcText) subtitleView.prevSource.textContent = prevSrcText;
      if (subtitleView.prevTranslation.textContent !== prevTransText) subtitleView.prevTranslation.textContent = prevTransText;
      const hidePrevSrc = session.preferences.translationOnly && !!prevTransText;
      subtitleView.prevSource.hidden = hidePrevSrc;
      subtitleView.prevSource.classList.toggle(`${SCRIPT_PREFIX}__prev-gap`, Boolean(prev && !prevTransText && !hidePrevSrc));
      subtitleView.prevTranslation.classList.toggle(`${SCRIPT_PREFIX}__prev-gap`, Boolean(prev && prevTransText));
    }
    if (subtitleView.source.textContent !== (cue?.text || "")) subtitleView.source.textContent = cue?.text || "";
    if (subtitleView.translation.textContent !== (cue?.translation || "")) subtitleView.translation.textContent = cue?.translation || "";
    subtitleView.source.hidden = session.preferences.translationOnly && !!cue?.translation;
    subtitleView.captions.hidden = !cue;
    subtitleView.host.dataset.paused = String(Boolean(session.video.paused));
    if (!ad && session.video.paused === false && !session.video.ended) {
      const nextMs = nextSubtitleBoundaryMs(session.cues, nowMs);
      if (nextMs !== null) {
        const rate = Math.max(0.25, Number(session.video.playbackRate) || 1);
        const delay = Math.max(16, Math.min(1000, Math.ceil((nextMs - nowMs) / rate)));
        session.renderTimer = setTimeout(() => renderSubtitles(session), delay);
      }
    }
  }

  function mountSubtitleView(player, video, mode = "watch") {
    const host = document.createElement("div");
    host.className = `${SCRIPT_PREFIX}__host`;
    host.dataset.touchTranslateUi = "";
    host.dataset.mode = mode;
    host.dataset.idle = "true";
    host.dataset.paused = String(Boolean(video.paused));
    const toolbar = document.createElement("div");
    toolbar.className = `${SCRIPT_PREFIX}__toolbar`;
    const button = (text, action, parent = toolbar) => {
      const element = document.createElement("button");
      element.type = "button";
      element.textContent = text;
      element.addEventListener("click", (event) => { event.stopPropagation(); action(); });
      parent.append(element);
      return element;
    };
    const preferences = loadSubtitlePreferences();
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = `ytp-button ${SCRIPT_PREFIX}__trigger`;
    trigger.dataset.touchTranslateUi = "";
    trigger.dataset.active = "false";
    trigger.setAttribute("aria-label", "Touch YouTube Translate preferences");
    trigger.setAttribute("aria-expanded", "false");
    trigger.title = SCRIPT_NAME;
    const badge = document.createElement("span");
    badge.className = `${SCRIPT_PREFIX}__badge`;
    badge.textContent = "譯";
    trigger.append(badge);
    const controls = document.createElement("div");
    controls.className = `${SCRIPT_PREFIX}__preferences`;
    controls.hidden = true;
    const toggle = button("Translate CC", toggleYoutubeSubtitles, controls);
    toggle.setAttribute("aria-pressed", "false");
    const preference = (text, key, type, min, max) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = type;
      if (type === "checkbox") input.checked = preferences[key];
      else {
        input.min = min;
        input.max = max;
        input.value = preferences[key];
        input.addEventListener("input", () => {
          preferences[key] = Number(input.value);
          applySubtitlePreferences();
        });
      }
      input.addEventListener("change", () => {
        preferences[key] = type === "checkbox" ? input.checked : Number(input.value);
        GM_setValue(PREFERENCES_KEY, preferences);
        applySubtitlePreferences();
        if (key === "smart" && subtitleSession) resegmentYoutubeSubtitles();
        else if (key === "forceAi" && subtitleView?.preferences.enabled) restartYoutubeSubtitles();
        else if (key === "smartContext" && subtitleSession && !subtitleSession.nativeBilingual) {
          void refreshYoutubeSmartContext(subtitleSession);
        }
      });
      label.append(text, input);
      controls.append(label);
    };
    preference("Smart segmentation", "smart", "checkbox");
    preference("AI smart context", "smartContext", "checkbox");
    preference("Force AI translation", "forceAi", "checkbox");
    preference("Translation only", "translationOnly", "checkbox");
    preference("Text size", "fontSize", "range", 14, 36);
    preference("Bottom position", "bottom", "range", 0, 35);
    button("API", () => {
      setPreferencesOpen(subtitleView, false);
      configureSettings().then((saved) => {
        if (saved && subtitleView?.preferences.enabled) restartYoutubeSubtitles();
      }).catch(reportError);
    }, controls);
    const retry = button("Retry", retryYoutubeSubtitles, toolbar);
    retry.hidden = true;
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.className = `${SCRIPT_PREFIX}__status`;
    toolbar.append(status, trigger);
    const captions = document.createElement("div");
    captions.className = `${SCRIPT_PREFIX}__captions`;
    captions.hidden = true;
    const prevSource = document.createElement("div"), prevTranslation = document.createElement("div");
    prevSource.dir = prevTranslation.dir = "auto";
    prevSource.className = `${SCRIPT_PREFIX}__prev`;
    prevTranslation.className = `${SCRIPT_PREFIX}__prev ${SCRIPT_PREFIX}__translation`;
    const source = document.createElement("div"), translation = document.createElement("div");
    source.dir = translation.dir = "auto";
    translation.className = `${SCRIPT_PREFIX}__translation`;
    captions.append(prevSource, prevTranslation, source, translation);
    host.append(toolbar, controls, captions);
    trigger.addEventListener("click", (event) => {
      event.stopPropagation();
      setPreferencesOpen(subtitleView, controls.hidden);
    });
    for (const element of [toolbar, controls, trigger]) {
      for (const type of ["click", "dblclick", "pointerdown", "pointerup", "keydown", "touchstart", "touchend"]) {
        element.addEventListener(type, (event) => event.stopPropagation());
      }
    }
    for (const type of ["click", "dblclick", "pointerdown", "pointerup", "touchstart", "touchend"]) {
      captions.addEventListener(type, (event) => {
        if (video.paused && event.target !== captions) event.stopPropagation();
      });
    }
    for (const type of ["pointermove", "input", "change", "keydown"]) {
      controls.addEventListener(type, () => schedulePreferencesHide(subtitleView), { passive: true });
    }
    let autohideTimer;
    let positionFrame;
    const schedulePosition = () => {
      cancelAnimationFrame(positionFrame);
      positionFrame = requestAnimationFrame(() => updateSubtitlePosition(subtitleView));
    };
    const dismissOnScreenTouch = (event) => {
      const target = event?.target;
      if (!target?.nodeType) return;
      if (!controls.hidden) {
        if (controls.contains(target)) schedulePreferencesHide(subtitleView);
        else if (!trigger.contains(target)) setPreferencesOpen(subtitleView, false);
      }
      if (status.dataset.error === "true" && !retry.contains(target)) {
        setSubtitleStatus("");
      }
    };
    const noteActivity = () => {
      syncSubtitleTriggerDock(subtitleView);
      schedulePosition();
      host.dataset.paused = String(Boolean(video.paused));
      host.dataset.autohide = "false";
      clearTimeout(autohideTimer);
      if (video.paused === false && !video.ended) {
        autohideTimer = setTimeout(() => { host.dataset.autohide = "true"; }, 3000);
      }
    };
    for (const type of ["pointerdown", "touchstart", "click"]) {
      document.addEventListener(type, dismissOnScreenTouch, { capture: true, passive: true });
    }
    for (const type of ["pointerdown", "pointermove", "touchstart", "keydown"]) {
      player.addEventListener(type, noteActivity, { passive: true });
    }
    for (const type of ["play", "pause", "ended"]) {
      video.addEventListener(type, noteActivity);
    }
    const positionObserver = new MutationObserver((records) => {
      const changes = records.filter((record) => !isSuiteUi(record.target));
      if (!changes.length) return;
      const bars = [...player.querySelectorAll(YOUTUBE_BOTTOM_CONTROLS_SELECTOR)];
      if (changes.some((record) => record.type === "childList" || record.target === player ||
        bars.some((bar) => record.target.contains(bar)))) schedulePosition();
    });
    positionObserver.observe(player, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    const sizeObserver = new ResizeObserver(schedulePosition);
    sizeObserver.observe(player);
    window.addEventListener("resize", schedulePosition);
    player.addEventListener("transitionend", schedulePosition);
    player.append(host);
    const position = player.style.position;
    if (getComputedStyle(player).position === "static") player.style.position = "relative";
    subtitleView = { host, toolbar, player, video, mode, trigger, toggle, controls, retry, status, captions, prevSource, prevTranslation, source, translation, preferences, position, cleanup() {
      clearTimeout(autohideTimer);
      clearTimeout(subtitleView.controlsTimer);
      clearTimeout(subtitleView.errorTimer);
      cancelAnimationFrame(positionFrame);
      positionObserver.disconnect();
      sizeObserver.disconnect();
      window.removeEventListener("resize", schedulePosition);
      player.removeEventListener("transitionend", schedulePosition);
      for (const type of ["pointerdown", "touchstart", "click"]) document.removeEventListener(type, dismissOnScreenTouch, { capture: true });
      for (const type of ["pointerdown", "pointermove", "touchstart", "keydown"]) player.removeEventListener(type, noteActivity);
      for (const type of ["play", "pause", "ended"]) video.removeEventListener(type, noteActivity);
    } };
    syncSubtitleTriggerDock(subtitleView);
    applySubtitlePreferences();
  }

  function applySubtitlePreferences() {
    if (!subtitleView) return;
    const preferences = subtitleView.preferences;
    subtitleView.host.style.setProperty("--subtitle-size", `${preferences.fontSize}px`);
    subtitleView.host.style.setProperty("--subtitle-bottom", `${preferences.bottom}%`);
    updateSubtitlePosition();
    if (subtitleSession) {
      subtitleSession.preferences = { ...preferences };
      renderSubtitles();
    }
  }
