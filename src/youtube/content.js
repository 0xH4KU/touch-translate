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

  function subtitleAtTime(cues, time) {
    if (!Array.isArray(cues) || !cues.length) return null;
    let lo = 0, hi = cues.length - 1;
    while (lo <= hi) {
      const middle = (lo + hi) >> 1;
      const cue = cues[middle];
      if (time < cue.start) hi = middle - 1;
      else if (time >= cue.end) lo = middle + 1;
      else return cue;
    }
    return null;
  }

  function nextSubtitleBoundaryMs(cues, time) {
    if (!Array.isArray(cues) || !cues.length) return null;
    let lo = 0, hi = cues.length - 1;
    while (lo <= hi) {
      const middle = (lo + hi) >> 1;
      const cue = cues[middle];
      if (time < cue.start) hi = middle - 1;
      else if (time >= cue.end) lo = middle + 1;
      else return cue.end;
    }
    return cues[lo]?.start ?? null;
  }

  function createYoutubeNativeIcon(referenceBtn = null) {
    const refSvg = referenceBtn?.querySelector?.("svg");
    const svg = createSvgNode("svg", {
      "aria-hidden": "true",
      focusable: "false",
      width: "100%",
      height: "100%",
      fill: "none",
    });
    const refVb = (refSvg?.getAttribute?.("viewBox") || "")
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (refVb.length === 4 && refVb[2] === 36 && refVb[3] === 36) {
      svg.setAttribute("viewBox", "-6 -6 36 36");
    } else {
      svg.setAttribute("viewBox", "0 0 24 24");
    }
    const strokeAttrs = {
      fill: "none",
      stroke: "#ffffff",
      "stroke-width": "1.8",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    };
    const frame = createSvgNode("rect", {
      x: "3",
      y: "5",
      width: "18",
      height: "14",
      rx: "2.4",
      ...strokeAttrs,
    });
    const glyph = createSvgNode("path", {
      d: "M6.6 9.5h4.4M8.8 8.1v1.4c0 1.45-.85 2.75-2.05 3.45M7.75 11.15c.48.7 1.15 1.32 2.05 1.75",
      ...strokeAttrs,
      "stroke-width": "1.6",
    });
    const lines = createSvgNode("path", {
      d: "M13 10.2h4.4M13 13.8h4.4",
      ...strokeAttrs,
      "stroke-width": "1.75",
    });
    svg.append(frame, glyph, lines);
    return svg;
  }

  function syncStatusPillVisibility(view = subtitleView) {
    if (!view || !view.status) return;
    const isError = view.status.dataset.error === "true";
    const hasText = Boolean(view.status.textContent);
    if (view.retry) view.retry.hidden = !isError;
    const showPill = isError || (hasText && view.captions?.hidden === true);
    if (view.statusPill) view.statusPill.hidden = !showPill;
    if (view.host?.dataset) {
      view.host.dataset.idle = String(Boolean(view.controls?.hidden) && !showPill);
    }
  }

  function setSubtitleStatus(text, error = false) {
    if (!subtitleView) return;
    clearTimeout(subtitleView.errorTimer);
    subtitleView.status.textContent = text;
    subtitleView.status.dataset.error = String(error);
    syncStatusPillVisibility(subtitleView);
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
      if (view.trigger.dataset.docked !== "control") {
        view.trigger.dataset.docked = "control";
        view.trigger.replaceChildren(createYoutubeNativeIcon(cc));
      }
    } else {
      if (view.trigger.parentElement !== view.toolbar) view.toolbar.append(view.trigger);
      if (view.trigger.dataset.docked !== "overlay") {
        view.trigger.dataset.docked = "overlay";
        view.trigger.replaceChildren(createYoutubeNativeIcon(null));
      }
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
      const activeEl = document.activeElement;
      const editingInput = Boolean(
        activeEl &&
          view.controls.contains(activeEl) &&
          /^(?:INPUT|SELECT|TEXTAREA)$/.test(activeEl.tagName || ""),
      );
      if (view.activeTab === "api" || editingInput) return;
      view.controlsTimer = setTimeout(() => {
        setPreferencesOpen(view, false);
      }, view.dismissMs ?? SUBTITLE_DISMISS_MS);
    }
  }

  function setPreferencesOpen(view = subtitleView, open = Boolean(view?.controls.hidden)) {
    if (!view) return;
    syncSubtitleTriggerDock(view);
    if (open) {
      view.syncApiForm?.();
      view.syncModeButtons?.();
    }
    view.controls.hidden = !open;
    view.trigger.setAttribute("aria-expanded", String(open));
    view.player.classList?.toggle?.(`${SCRIPT_PREFIX}__popover-open`, open);
    if (open) {
      const playerRect = view.player.getBoundingClientRect?.();
      const triggerRect = view.trigger.getBoundingClientRect?.();
      if (playerRect?.width > 0 && triggerRect?.width > 0) {
        const right = Math.max(8, Math.min(Math.max(8, playerRect.width - 360), Math.round(playerRect.right - triggerRect.right)));
        view.controls.style.setProperty("--pref-right", `${right}px`);
        view.controls.style.setProperty("--pref-offset", `${Math.max(54, Math.round(playerRect.bottom - triggerRect.top + 8))}px`);
      }
    }
    schedulePreferencesHide(view);
    syncStatusPillVisibility(view);
  }

  function renderSubtitles(session = subtitleSession) {
    if (!subtitleView || !session || session !== subtitleSession) return;
    clearTimeout(session.renderTimer);
    const ad = session.player.classList.contains("ad-showing") || session.player.classList.contains("ad-interrupting");
    const nowMs = session.video.currentTime * 1000;
    const liveCue = ad ? null : subtitleAtTime(session.cues, nowMs);

    let cue = liveCue;
    let lockedToDisplayed = false;
    const prevDisplayed = session.displayedCue;
    if (ad) {
      session.displayedCue = null;
    } else if (
      prevDisplayed?.hasTranslation &&
      nowMs >= prevDisplayed.start &&
      nowMs < prevDisplayed.end
    ) {
      const sameIdentity = Boolean(
        liveCue &&
          liveCue.start === prevDisplayed.start &&
          liveCue.end === prevDisplayed.end &&
          liveCue.text === prevDisplayed.text,
      );
      if (!sameIdentity) {
        cue = prevDisplayed;
        lockedToDisplayed = true;
      } else {
        session.displayedCue = {
          start: liveCue.start,
          end: liveCue.end,
          text: liveCue.text,
          translation: liveCue.translation || "",
          hasTranslation: Boolean(liveCue.translation),
        };
      }
    } else if (liveCue) {
      session.displayedCue = {
        start: liveCue.start,
        end: liveCue.end,
        text: liveCue.text,
        translation: liveCue.translation || "",
        hasTranslation: Boolean(liveCue.translation),
      };
    } else {
      session.displayedCue = null;
    }

    const hasTranslation = Boolean(cue?.translation);
    const translationOnly = Boolean(session.preferences.translationOnly);
    const isDuplicate =
      !session.nativeBilingual &&
      !translationOnly &&
      hasTranslation &&
      cue.translation.trim() === cue.text.trim();
    const isPending = Boolean(
      cue && !hasTranslation && !cue.done && !session.nativeBilingual,
    );
    const prevPending = subtitleView.translation.dataset.pending === "true";
    const prevCueStart = session.lastRenderedCueStart;

    if (subtitleView.source.textContent !== (cue?.text || "")) subtitleView.source.textContent = cue?.text || "";
    if (subtitleView.translation.textContent !== (cue?.translation || "")) subtitleView.translation.textContent = cue?.translation || "";
    if (isPending) {
      subtitleView.translation.dataset.pending = "true";
      delete subtitleView.translation.dataset.resolved;
    } else {
      delete subtitleView.translation.dataset.pending;
      if (hasTranslation && prevPending && cue && prevCueStart === cue.start) {
        subtitleView.translation.dataset.resolved = "true";
      } else if (!cue || prevCueStart !== cue.start || !hasTranslation) {
        delete subtitleView.translation.dataset.resolved;
      }
    }
    session.lastRenderedCueStart = cue ? cue.start : null;

    subtitleView.translation.hidden = isDuplicate;
    subtitleView.source.hidden = translationOnly;
    const hideWhileWaiting = Boolean(session.waitingForNearby && !hasTranslation);
    subtitleView.captions.hidden = !cue || hideWhileWaiting || (translationOnly && !hasTranslation && !isPending);
    subtitleView.host.dataset.paused = String(Boolean(session.video.paused));
    syncStatusPillVisibility(subtitleView);

    if (!ad && session.video.paused === false && !session.video.ended) {
      const nextMs = lockedToDisplayed
        ? prevDisplayed.end
        : nextSubtitleBoundaryMs(session.cues, nowMs);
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

    const preferences = loadSubtitlePreferences();
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = `ytp-button ${SCRIPT_PREFIX}__trigger`;
    trigger.dataset.touchTranslateUi = "";
    trigger.dataset.active = "false";
    trigger.setAttribute("aria-label", "Touch YouTube Translate preferences");
    trigger.setAttribute("aria-expanded", "false");
    trigger.title = SCRIPT_NAME;
    trigger.append(createYoutubeNativeIcon(findNativeCcButton(player)));

    // Popover panel (ytplus-inspired 2-tab card layout: Subtitles | API)
    const controls = document.createElement("div");
    controls.className = `${SCRIPT_PREFIX}__preferences`;
    controls.hidden = true;

    const header = document.createElement("div");
    header.className = `${SCRIPT_PREFIX}__popover-header`;
    const brandRow = document.createElement("div");
    brandRow.className = `${SCRIPT_PREFIX}__brand-row`;
    const brandLeft = document.createElement("span");
    brandLeft.className = `${SCRIPT_PREFIX}__brand-left`;
    const brandSvg = createYoutubeNativeIcon(null);
    brandSvg.setAttribute("width", "18");
    brandSvg.setAttribute("height", "18");
    const brandText = document.createElement("span");
    brandText.textContent = "Touch YouTube";
    brandLeft.append(brandSvg, brandText);

    const closePopBtn = document.createElement("button");
    closePopBtn.type = "button";
    closePopBtn.className = `${SCRIPT_PREFIX}__icon-close`;
    closePopBtn.setAttribute("aria-label", "Close preferences");
    closePopBtn.textContent = "✕";
    closePopBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      setPreferencesOpen(subtitleView, false);
    });
    brandRow.append(brandLeft, closePopBtn);

    const tabBar = document.createElement("div");
    tabBar.className = `${SCRIPT_PREFIX}__tabs`;
    tabBar.style.setProperty("--seg-cols", "2");
    const subTabBtn = document.createElement("button");
    subTabBtn.type = "button";
    subTabBtn.className = `${SCRIPT_PREFIX}__tab-btn ${SCRIPT_PREFIX}__active`;
    subTabBtn.dataset.tab = "subtitles";
    subTabBtn.textContent = "Subtitles";
    const apiTabBtn = document.createElement("button");
    apiTabBtn.type = "button";
    apiTabBtn.className = `${SCRIPT_PREFIX}__tab-btn`;
    apiTabBtn.dataset.tab = "api";
    apiTabBtn.textContent = "API";
    tabBar.append(subTabBtn, apiTabBtn);
    header.append(brandRow, tabBar);

    const popBody = document.createElement("div");
    popBody.className = `${SCRIPT_PREFIX}__popover-body`;

    // --- Pane 1: Subtitles ---
    const subPane = document.createElement("div");
    subPane.className = `${SCRIPT_PREFIX}__pane`;

    const modeCard = document.createElement("div");
    modeCard.className = `${SCRIPT_PREFIX}__card`;
    const modeLabel = document.createElement("span");
    modeLabel.className = `${SCRIPT_PREFIX}__sublabel`;
    modeLabel.textContent = "Display Mode";
    const modeSeg = document.createElement("div");
    modeSeg.className = `${SCRIPT_PREFIX}__segmented`;
    modeSeg.style.setProperty("--seg-cols", "3");
    const modeButtons = new Map();

    // Compatibility toggle button (used by menu & tests)
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = `${SCRIPT_PREFIX}__compat-toggle`;
    toggle.textContent = "Translate CC";
    toggle.setAttribute("aria-pressed", "false");
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleYoutubeSubtitles();
    });

    const syncModeButtons = () => {
      const currentMode = !preferences.enabled
        ? "off"
        : preferences.translationOnly
          ? "translationOnly"
          : "bilingual";
      for (const [m, btn] of modeButtons.entries()) {
        const active = m === currentMode;
        btn.classList.toggle(`${SCRIPT_PREFIX}__active`, active);
        btn.setAttribute("aria-pressed", String(active));
      }
      toggle.setAttribute("aria-pressed", String(Boolean(preferences.enabled)));
      toggle.textContent = preferences.enabled ? "Stop CC" : "Translate CC";
    };

    const setDisplayMode = (nextMode) => {
      if (nextMode === "off") {
        preferences.enabled = false;
        GM_setValue(PREFERENCES_KEY, preferences);
        syncModeButtons();
        stopYoutubeSubtitles();
        return;
      }
      const wasEnabled = preferences.enabled;
      preferences.enabled = true;
      preferences.translationOnly = nextMode === "translationOnly";
      GM_setValue(PREFERENCES_KEY, preferences);
      syncModeButtons();
      applySubtitlePreferences();
      if (!wasEnabled || !subtitleSession) {
        void startYoutubeSubtitles(false);
      }
    };

    for (const [modeVal, label] of [
      ["bilingual", "Bilingual"],
      ["translationOnly", "Translation"],
      ["off", "Off"],
    ]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `${SCRIPT_PREFIX}__seg-btn`;
      btn.dataset.modeBtn = modeVal;
      btn.textContent = label;
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        setDisplayMode(modeVal);
      });
      modeButtons.set(modeVal, btn);
      modeSeg.append(btn);
    }
    modeCard.append(modeLabel, modeSeg);

    // Card 2: Sliders with clickable reset value badges
    const styleCard = document.createElement("div");
    styleCard.className = `${SCRIPT_PREFIX}__card`;

    const makeSliderRow = (labelText, key, min, max, step, defaultValue, formatBadge) => {
      const row = document.createElement("label");
      row.className = `${SCRIPT_PREFIX}__slider-row`;
      const top = document.createElement("div");
      top.className = `${SCRIPT_PREFIX}__row-header`;
      const nameSpan = document.createElement("span");
      nameSpan.className = `${SCRIPT_PREFIX}__label`;
      nameSpan.textContent = labelText;

      const badge = document.createElement("button");
      badge.type = "button";
      badge.className = `${SCRIPT_PREFIX}__value-badge`;
      badge.title = `Click to reset to ${formatBadge(defaultValue)}`;
      badge.textContent = formatBadge(preferences[key]);

      const input = document.createElement("input");
      input.type = "range";
      input.className = `${SCRIPT_PREFIX}__slider`;
      input.min = String(min);
      input.max = String(max);
      if (step) input.step = String(step);
      input.value = String(preferences[key]);

      const applyVal = (val, persist) => {
        preferences[key] = val;
        badge.textContent = formatBadge(val);
        input.value = String(val);
        if (persist) GM_setValue(PREFERENCES_KEY, preferences);
        applySubtitlePreferences();
      };

      badge.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        applyVal(defaultValue, true);
      });
      input.addEventListener("input", () => {
        applyVal(Number(input.value), false);
      });
      input.addEventListener("change", () => {
        applyVal(Number(input.value), true);
      });

      top.append(nameSpan, badge);
      row.append(top, input);
      return row;
    };

    styleCard.append(
      makeSliderRow("Text size", "fontSize", 14, 36, 1, 22, (v) => `${Math.round(v)}px`),
      makeSliderRow("Bottom position", "bottom", 0, 35, 1, 0, (v) => `${Math.round(v)}%`),
      makeSliderRow("Backdrop opacity", "backdropOpacity", 0, 0.95, 0.05, 0.42, (v) => `${Math.round(v * 100)}%`),
    );

    // Card 3: Switches (NO AI smart context)
    const optionsCard = document.createElement("div");
    optionsCard.className = `${SCRIPT_PREFIX}__card`;

    const makeOptionSwitch = (labelText, key) => {
      const sw = createSwitchRow(labelText, key, preferences[key], {
        onChange: (checked) => {
          preferences[key] = checked;
          GM_setValue(PREFERENCES_KEY, preferences);
          applySubtitlePreferences();
          if (key === "smart" && subtitleSession) resegmentYoutubeSubtitles();
          else if (key === "waitForNearby" && !checked && subtitleSession?.waitingForNearby) {
            releaseNearbyHold(subtitleSession, true);
          } else if (key === "forceAi" && subtitleView?.preferences.enabled) restartYoutubeSubtitles();
        },
      });
      return sw.row;
    };

    optionsCard.append(
      makeOptionSwitch("Smart segmentation", "smart"),
      makeOptionSwitch("Wait for nearby captions", "waitForNearby"),
      makeOptionSwitch("Force AI translation", "forceAi"),
    );

    subPane.append(modeCard, styleCard, optionsCard);

    // --- Pane 2: API ---
    const apiPane = document.createElement("div");
    apiPane.className = `${SCRIPT_PREFIX}__pane`;
    apiPane.hidden = true;

    let apiSection = buildApiSettingsSection(loadSettings(), { idPrefix: "yt-panel" });
    const apiForm = document.createElement("form");
    apiForm.className = `${SCRIPT_PREFIX}__api-form`;
    const apiError = document.createElement("p");
    apiError.dataset.error = "";
    apiError.setAttribute("role", "alert");
    apiError.hidden = true;
    const apiActions = document.createElement("div");
    apiActions.className = `${SCRIPT_PREFIX}__dialog-actions`;
    const apiSaveBtn = document.createElement("button");
    apiSaveBtn.type = "submit";
    apiSaveBtn.dataset.action = "save";
    apiSaveBtn.textContent = "Save API";
    apiActions.append(apiSaveBtn);

    const mountApiFormBody = () => {
      apiSection = buildApiSettingsSection(loadSettings(), { idPrefix: "yt-panel" });
      apiError.hidden = true;
      apiError.textContent = "";
      apiForm.replaceChildren(...apiSection.cards, apiError, apiActions);
    };
    mountApiFormBody();

    apiForm.addEventListener("submit", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const data = new FormData(apiForm);
      try {
        const next = apiSection.readValues(data);
        GM_setValue(SETTINGS_KEY, next);
        apiError.hidden = true;
        toast("API settings saved");
        switchTab("subtitles");
        if (subtitleView?.preferences.enabled) restartYoutubeSubtitles();
      } catch (settingsError) {
        apiError.textContent = errorMessageFor(settingsError);
        apiError.hidden = false;
      }
    });
    apiPane.append(apiForm);

    const switchTab = (tabId) => {
      if (subtitleView) subtitleView.activeTab = tabId;
      subTabBtn.classList.toggle(`${SCRIPT_PREFIX}__active`, tabId === "subtitles");
      apiTabBtn.classList.toggle(`${SCRIPT_PREFIX}__active`, tabId === "api");
      subPane.hidden = tabId !== "subtitles";
      apiPane.hidden = tabId !== "api";
      if (tabId === "api") {
        mountApiFormBody();
        clearTimeout(subtitleView?.controlsTimer);
      } else {
        schedulePreferencesHide(subtitleView);
      }
    };

    subTabBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      switchTab("subtitles");
    });
    apiTabBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      switchTab("api");
    });

    popBody.append(subPane, apiPane);
    controls.append(header, popBody);
    toolbar.append(trigger);

    // Centered subtitle layer: Status pill (above) + Captions box (below)
    const subtitleLayer = document.createElement("div");
    subtitleLayer.className = `${SCRIPT_PREFIX}__subtitle-layer`;

    const statusPill = document.createElement("div");
    statusPill.className = `${SCRIPT_PREFIX}__status-pill`;
    statusPill.hidden = true;
    const statusDot = document.createElement("span");
    statusDot.className = `${SCRIPT_PREFIX}__status-dot`;
    statusDot.setAttribute("aria-hidden", "true");
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.className = `${SCRIPT_PREFIX}__status`;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = `${SCRIPT_PREFIX}__status-btn`;
    retry.textContent = "Retry";
    retry.hidden = true;
    retry.addEventListener("click", (event) => {
      event.stopPropagation();
      retryYoutubeSubtitles();
    });
    statusPill.append(statusDot, status, retry);

    const captions = document.createElement("div");
    captions.className = `${SCRIPT_PREFIX}__captions`;
    captions.hidden = true;
    const source = document.createElement("div"), translation = document.createElement("div");
    source.dir = translation.dir = "auto";
    translation.className = `${SCRIPT_PREFIX}__translation`;
    captions.append(source, translation);

    subtitleLayer.append(statusPill, captions);
    host.append(toolbar, controls, subtitleLayer);

    trigger.addEventListener("click", (event) => {
      event.stopPropagation();
      setPreferencesOpen(subtitleView, controls.hidden);
    });
    for (const element of [toolbar, controls, trigger, statusPill]) {
      for (const type of ["click", "dblclick", "pointerdown", "pointerup", "keydown", "keyup", "keypress", "touchstart", "touchend"]) {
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
    let mutationCheckFrame = 0;
    let pendingMutationChildOrPlayer = false;
    const pendingMutationTargets = new Set();
    const flushMutationCheck = () => {
      mutationCheckFrame = 0;
      const childOrPlayer = pendingMutationChildOrPlayer;
      const targets = [...pendingMutationTargets];
      pendingMutationChildOrPlayer = false;
      pendingMutationTargets.clear();
      if (childOrPlayer) {
        schedulePosition();
        return;
      }
      if (!targets.length) return;
      const bars = [...player.querySelectorAll(YOUTUBE_BOTTOM_CONTROLS_SELECTOR)];
      if (
        targets.some((target) =>
          bars.some((bar) => target === bar || target.contains?.(bar)),
        )
      ) {
        schedulePosition();
      }
    };
    const positionObserver = new MutationObserver((records) => {
      let relevant = false;
      for (const record of records) {
        if (isSuiteUi(record.target)) continue;
        relevant = true;
        if (record.type === "childList" || record.target === player) {
          pendingMutationChildOrPlayer = true;
        } else if (record.target) {
          pendingMutationTargets.add(record.target);
        }
      }
      if (!relevant || mutationCheckFrame) return;
      mutationCheckFrame = requestAnimationFrame(flushMutationCheck);
    });
    positionObserver.observe(player, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    const sizeObserver = new ResizeObserver(schedulePosition);
    sizeObserver.observe(player);
    window.addEventListener("resize", schedulePosition);
    player.addEventListener("transitionend", schedulePosition);
    player.append(host);
    const position = player.style.position;
    if (getComputedStyle(player).position === "static") player.style.position = "relative";
    subtitleView = {
      host, toolbar, player, video, mode, trigger, toggle, controls,
      statusPill, status, retry, subtitleLayer, captions, source, translation,
      preferences, position, activeTab: "subtitles",
      syncModeButtons,
      syncApiForm: mountApiFormBody,
      cleanup() {
        clearTimeout(autohideTimer);
        clearTimeout(subtitleView.controlsTimer);
        clearTimeout(subtitleView.errorTimer);
        cancelAnimationFrame(positionFrame);
        cancelAnimationFrame(mutationCheckFrame);
        mutationCheckFrame = 0;
        pendingMutationTargets.clear();
        positionObserver.disconnect();
        sizeObserver.disconnect();
        window.removeEventListener("resize", schedulePosition);
        player.removeEventListener("transitionend", schedulePosition);
        for (const type of ["pointerdown", "touchstart", "click"]) document.removeEventListener(type, dismissOnScreenTouch, { capture: true });
        for (const type of ["pointerdown", "pointermove", "touchstart", "keydown"]) player.removeEventListener(type, noteActivity);
        for (const type of ["play", "pause", "ended"]) video.removeEventListener(type, noteActivity);
      },
    };
    syncModeButtons();
    syncSubtitleTriggerDock(subtitleView);
    applySubtitlePreferences();
  }

  function applySubtitlePreferences() {
    if (!subtitleView) return;
    const preferences = subtitleView.preferences;
    subtitleView.host.style.setProperty("--subtitle-size", `${preferences.fontSize}px`);
    subtitleView.host.style.setProperty("--subtitle-bottom", `${preferences.bottom}%`);
    const alpha = Math.max(0, Math.min(0.95, preferences.backdropOpacity ?? 0.42));
    subtitleView.host.style.setProperty("--subtitle-backdrop-alpha", String(alpha));
    subtitleView.captions.dataset.withBackdrop = String(alpha > 0.01);
    updateSubtitlePosition();
    if (subtitleSession) {
      subtitleSession.preferences = { ...preferences };
      renderSubtitles();
    }
  }