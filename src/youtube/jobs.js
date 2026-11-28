  const SEGMENTATION_MEM_CACHE = new Map();
  const SEGMENTATION_MEM_LIMIT = 120;

  function setMemSegmentedWindow(key, cues) {
    if (SEGMENTATION_MEM_CACHE.has(key)) SEGMENTATION_MEM_CACHE.delete(key);
    SEGMENTATION_MEM_CACHE.set(key, cues);
    if (SEGMENTATION_MEM_CACHE.size > SEGMENTATION_MEM_LIMIT) {
      const oldest = SEGMENTATION_MEM_CACHE.keys().next().value;
      SEGMENTATION_MEM_CACHE.delete(oldest);
    }
  }

  function captionWait(milliseconds, signal) {
    return new Promise((resolve, reject) => {
      const finish = () => { signal.removeEventListener("abort", abort); resolve(); };
      const abort = () => { clearTimeout(timer); reject(cancelledError()); };
      const timer = setTimeout(finish, milliseconds);
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    });
  }

  async function loadYoutubeCaptions(session) {
    const signal = session.controller.signal;
    const attempted = new Map();
    let lastUrl = "";
    let requestedCaptions = false;
    let lastFailure = "";
    const targetLanguage = session.settings?.targetLanguage || "";
    for (let attempt = 0; attempt < 40; attempt++) {
      if (signal.aborted || youtubeVideoId() !== session.videoId) throw cancelledError();
      const snapshot = await captionBridgeRequest("snapshot", { videoId: session.videoId }, signal);
      if (snapshot?.videoId === session.videoId) {
        if (snapshot.live) throw new Error("Live captions are not supported yet. Use a regular YouTube video.");
        session.videoTitle = snapshot.title || document.title || "";
        const track = selectYoutubeTrack(snapshot, targetLanguage);
        if (!track) {
          const err = new Error("This video has no available captions. Speech transcription is not included.");
          if (session.auto && session.mode === "shorts") err.silentNoCaptions = true;
          throw err;
        }
        if (typeof track.languageCode !== "string" || track.languageCode.length > 64 || !["", "asr"].includes(track.kind || "")) {
          throw new Error("Invalid YouTube caption track.");
        }
        const forceAi = Boolean(session.preferences?.forceAi);
        if (session.auto && !forceAi && sameLanguage(track.languageCode, targetLanguage)) {
          session.sameLanguageSkipped = true;
          return { cues: [], windows: [] };
        }
        const url = youtubeCaptionUrl(track, snapshot);
        if ((attempted.get(url) || 0) < 3 && (url !== lastUrl || attempt % 10 === 0)) {
          attempted.set(url, (attempted.get(url) || 0) + 1);
          lastUrl = url;
          let text = "";
          try { text = await captionBridgeRequest("load", { url }, signal); }
          catch (error) {
            if (!/YouTube captions: HTTP 403\./.test(error.message)) throw error;
            lastFailure = error.message;
          }
          if (typeof text === "string" && text.trim()) {
            const parsed = typeof parseYoutubeCaptionTrack === "function"
              ? parseYoutubeCaptionTrack(text, track.kind === "asr", track.languageCode)
              : { fragments: parseYoutubeCaptions(text, track.kind === "asr", track.languageCode), format: "standard", preSegmented: false };
            const fragments = parsed.fragments;
            session.trackKey = youtubeTrackKey(track);
            session.sourceLanguage = track.languageCode;
            session.rawFragments = fragments;
            session.automatic = track.kind === "asr" || parsed.format === "scrolling-asr";
            session.preSegmented = Boolean(parsed.preSegmented);
            const targetTrack = selectTargetYoutubeTrack(snapshot, track, targetLanguage, forceAi);
            if (targetTrack && typeof targetTrack.languageCode === "string" && targetTrack.languageCode.length <= 64) {
              try {
                const targetText = await captionBridgeRequest("load", { url: youtubeCaptionUrl(targetTrack, snapshot) }, signal);
                if (typeof targetText === "string" && targetText.trim()) {
                  session.nativeBilingual = true;
                  return {
                    cues: mergeBilingualCaptions(
                      fragments,
                      parseYoutubeCaptions(targetText, false, targetTrack.languageCode),
                      session.automatic,
                      track.languageCode,
                    ),
                    windows: [],
                  };
                }
              } catch (error) {
                if (error?.name === "AbortError") throw error;
              }
            }
            const windows =
              session.automatic && !session.preSegmented
                ? buildSegmentationWindows(fragments)
                : [];
            const cues = buildBaselineCues(
              fragments,
              windows,
              session.automatic,
              session.preSegmented,
              track.languageCode,
            );
            return { cues, windows };
          }
        }
        if (!requestedCaptions) {
          requestedCaptions = true;
          await captionBridgeRequest("enable", {
            videoId: session.videoId, languageCode: track.languageCode, kind: track.kind || "",
          }, signal);
        }
      }
      setSubtitleStatus("Waiting for captions. Start playback and turn on YouTube CC.");
      await captionWait(300, signal);
    }
    throw new Error(`${lastFailure || "YouTube returned empty captions."} Start playback, turn on CC, then press Retry.`);
  }

  function buildBaselineCues(fragments, windows, automatic, preSegmented, language) {
    if (automatic && !preSegmented) {
      const raw = Array.isArray(windows) && windows.length
        ? windows.flatMap((win) => optimizeSubtitles(win.fragments, language))
        : optimizeSubtitles(fragments, language);
      const finalized = typeof finalizeSubtitleCues === "function" ? finalizeSubtitleCues(raw) : raw;
      return finalized.map((c) => attachCueMeta({ ...c, done: false, failed: false }, c.rawEnd, c.speakerChange));
    }
    const human = fragments.map((f, idx) => {
      const readMs = typeof minCueReadMs === "function" ? minCueReadMs(f.text) : 1450;
      const afterNextStart = idx + 2 < fragments.length ? fragments[idx + 2].start : Infinity;
      const displayEnd =
        f.end - f.start < readMs
          ? Math.max(f.end, Math.min(f.start + readMs, afterNextStart))
          : f.end;
      return { ...f, displayEnd, done: false, failed: false };
    });
    return human;
  }

  function spliceWindowCues(session, windowStart, windowEnd, nextCues) {
    const existing = Array.isArray(session.cues) ? session.cues : [];
    const speechEndOf = (cue) => (Number.isFinite(cue.speechEnd) ? cue.speechEnd : cue.end);
    const outside = existing.filter((cue) => speechEndOf(cue) <= windowStart || cue.start >= windowEnd);
    const overlapping = existing.filter((cue) => speechEndOf(cue) > windowStart && cue.start < windowEnd);
    const translatedById = new Map();
    for (const cue of overlapping) {
      if (cue.done && cue.translation) {
        translatedById.set(`${cue.start}\u0000${speechEndOf(cue)}\u0000${cue.text}`, cue.translation);
      }
    }
    const merged = nextCues.map((cue) => {
      const saved = translatedById.get(`${cue.start}\u0000${speechEndOf(cue)}\u0000${cue.text}`);
      const entry = saved
        ? { ...cue, translation: saved, done: true, failed: false }
        : { ...cue, done: false, failed: false };
      return typeof attachCueMeta === "function" ? attachCueMeta(entry, cue.rawEnd, cue.speakerChange) : entry;
    });
    const combined = [...outside, ...merged].sort((a, b) => a.start - b.start);
    session.cues = typeof finalizeSubtitleCues === "function" ? finalizeSubtitleCues(combined) : combined;
  }

  function isCueBlockedBySegmentation(session, cue) {
    if (!session.preferences?.smart || !session.automatic || session.preSegmented) return false;
    if (!Array.isArray(session.windows) || !session.windows.length) return false;
    const cueEnd = Number.isFinite(cue.speechEnd) ? cue.speechEnd : cue.end;
    return session.windows.some(
      (win) => !win.done && !win.failed && win.end > cue.start && win.start < cueEnd,
    );
  }

  function nextSegmentationWindow(session, nowMs, rate, maxLookaheadMs = SEGMENT_LOOKAHEAD_MS) {
    if (!session.preferences?.smart || !session.automatic || session.preSegmented) return null;
    if (!Array.isArray(session.windows) || !session.windows.length) return null;
    const lookahead = maxLookaheadMs * rate;
    return (
      session.windows.find(
        (win) =>
          !win.done &&
          !win.failed &&
          win.end > nowMs - 2000 &&
          win.start <= nowMs + lookahead,
      ) || null
    );
  }

  function nextTranslationBatch(session, nowMs, rate) {
    if (!Array.isArray(session.cues) || !session.cues.length) return [];
    const lookahead = TRANSLATE_LOOKAHEAD_MS * rate;
    const pending = session.cues.filter(
      (cue) =>
        !cue.done &&
        !cue.failed &&
        (cue.displayEnd ?? cue.end) > nowMs - 2000 &&
        cue.start <= nowMs + lookahead &&
        !isCueBlockedBySegmentation(session, cue),
    );
    if (!pending.length) return [];
    const maxItems = session.translatedBatches ? TRANSLATE_BATCH_SIZE : FIRST_TRANSLATE_BATCH;
    const batch = [];
    let chars = 0;
    for (const cue of pending) {
      if (batch.length >= maxItems) break;
      if (batch.length > 0 && chars + cue.text.length > TRANSLATE_BATCH_CHARS) break;
      batch.push(cue);
      chars += cue.text.length;
    }
    return batch;
  }

  function subtitleRetryDelay(attempt = 1, baseMs = SUBTITLE_RETRY_BASE_MS) {
    return Math.min(30000, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
  }

  function cancelSubtitleRequest(session) {
    if (!session) return;
    session.generation++;
    clearTimeout(session.retryTimer);
    session.retryTimer = null;
    clearTimeout(session.seekTimer);
    session.seekTimer = null;
    session.request?.abort();
    session.request = null;
  }

  function sessionContextHash(session) {
    if (!session.preferences?.smartContext) return "";
    const parts = [session.videoTitle || "", session.videoSummary || ""].filter(Boolean);
    return parts.length && typeof hashString64 === "function" ? hashString64(parts.join("\u0000")) : "";
  }

  async function ensureVideoSummary(session) {
    if (!session.preferences?.smartContext || session.summaryAttempted) return;
    session.summaryAttempted = true;
    try {
      session.videoSummary = await getOrCreateVideoSummary(
        session.videoTitle || document.title || "",
        session.rawFragments || [],
        session.settings,
        session.controller.signal,
      );
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      session.videoSummary = "";
    }
  }

  async function pumpSubtitleQueue(session) {
    if (
      !session ||
      session !== subtitleSession ||
      session.running ||
      session.error ||
      session.seekTimer ||
      session.nativeBilingual ||
      session.controller.signal.aborted ||
      session.player?.classList?.contains?.("ad-showing") ||
      session.player?.classList?.contains?.("ad-interrupting")
    ) {
      return;
    }

    session.running = true;
    const generation = session.generation;
    const current = () =>
      session === subtitleSession &&
      generation === session.generation &&
      !session.controller.signal.aborted &&
      !session.seekTimer &&
      !session.error &&
      !session.player?.classList?.contains?.("ad-showing") &&
      !session.player?.classList?.contains?.("ad-interrupting");

    let activeWin = null;
    let activeBatch = [];

    try {
      while (current()) {
        const curTimeMs = (session.video?.currentTime || 0) * 1000;
        const curRate = Math.min(4, Math.max(1, Number(session.video?.playbackRate) || 1));

        if (session.preferences?.smartContext && !session.summaryAttempted) {
          await ensureVideoSummary(session);
          if (!current()) return;
        }

        const ctxHash = sessionContextHash(session);
        const cacheSnapshot = loadCache();
        let cacheHydrated = false;
        for (const cue of session.cues || []) {
          if (cue.done || cue.end <= curTimeMs - 2000) continue;
          if (cue.start > curTimeMs + TRANSLATE_LOOKAHEAD_MS * curRate) break;
          const cueKey = subtitleCueCacheKey(cue.text, session.settings, ctxHash);
          const cachedCue = cacheSnapshot[cueKey];
          if (typeof cachedCue?.translation === "string" && cachedCue.translation) {
            cue.translation = cachedCue.translation;
            cue.done = true;
            cacheHydrated = true;
          }
        }
        if (cacheHydrated && typeof renderSubtitles === "function") {
          renderSubtitles(session);
        }

        // 1. Segment an unsegmented window that immediately covers current playback
        activeWin = nextSegmentationWindow(session, curTimeMs, curRate, 3000);
        if (activeWin) {
          activeBatch = [];
        } else {
          // 2. Translate already-segmented imminent cues before prefetching further windows
          activeBatch = nextTranslationBatch(session, curTimeMs, curRate);
          // 3. Prefetch segmentation for the next window within lookahead
          if (!activeBatch.length) {
            activeWin = nextSegmentationWindow(session, curTimeMs, curRate, SEGMENT_LOOKAHEAD_MS);
          }
        }
        if (!activeWin && !activeBatch.length) {
          if (subtitleView && !subtitleView.status.dataset.error?.includes("true")) setSubtitleStatus("");
          return;
        }

        if (activeWin) {
          const segKey = segmentationCacheKey(activeWin.fragments, session.sourceLanguage, session.settings);
          const cachedSeg = SEGMENTATION_MEM_CACHE.get(segKey);
          let segmented = null;
          if (Array.isArray(cachedSeg) && cachedSeg.length) {
            segmented = cachedSeg.map((c) =>
              typeof attachCueMeta === "function" ? attachCueMeta({ ...c }, c.rawEnd, c.speakerChange) : { ...c },
            );
          } else {
            if (curTimeMs >= activeWin.start - 5000) setSubtitleStatus("Segmenting captions…");
            session.request = requestAiSegmentation(activeWin.fragments, session.sourceLanguage, session.settings);
            try {
              segmented = await session.request.promise;
              if (!current()) return;
              setMemSegmentedWindow(
                segKey,
                segmented.map((c) =>
                  typeof attachCueMeta === "function"
                    ? attachCueMeta({ start: c.start, end: c.end, text: c.text }, c.rawEnd, c.speakerChange)
                    : { start: c.start, end: c.end, text: c.text },
                ),
              );
            } catch (error) {
              if (!current()) return;
              if (error?.code === "TRANSLATION_RESPONSE_ERROR") {
                activeWin.failed = true;
                setSubtitleStatus("");
                continue;
              }
              throw error;
            }
          }
          if (!current()) return;
          spliceWindowCues(session, activeWin.start, activeWin.end, segmented);
          activeWin.done = true;
          session.retryCount = 0;
          if (typeof renderSubtitles === "function") renderSubtitles(session);
          setSubtitleStatus("");
          continue;
        }

        // Stage B: Translate batch of segmented cues with neighboring read-only context
        if (curTimeMs >= activeBatch[0].start - 3000) setSubtitleStatus("Translating nearby captions…");
        const firstIdx = session.cues.indexOf(activeBatch[0]);
        const lastIdx = session.cues.indexOf(activeBatch.at(-1));
        const contextBefore =
          firstIdx > 0
            ? session.cues.slice(Math.max(0, firstIdx - 2), firstIdx).map((c) => c.text)
            : [];
        const contextAfter =
          lastIdx >= 0 && lastIdx + 1 < session.cues.length
            ? session.cues.slice(lastIdx + 1, lastIdx + 3).map((c) => c.text)
            : [];
        const activeCtxHash = sessionContextHash(session);

        session.request = requestSubtitleTranslation(
          {
            cues: activeBatch.map((c) => c.text),
            contextBefore,
            contextAfter,
            videoTitle: session.videoTitle || "",
            videoSummary: session.videoSummary || "",
            smartContext: Boolean(session.preferences?.smartContext),
          },
          session.settings,
        );
        let translations;
        try {
          translations = await session.request.promise;
        } catch (error) {
          if (!current()) return;
          const partial = Array.isArray(error?.partialTranslations) ? error.partialTranslations : null;
          if (partial && partial.length === activeBatch.length) {
            const cacheEntries = {};
            let appliedAny = false;
            activeBatch.forEach((cue, idx) => {
              if (typeof partial[idx] === "string" && partial[idx]) {
                cue.translation = partial[idx];
                cue.done = true;
                cacheEntries[subtitleCueCacheKey(cue.text, session.settings, activeCtxHash)] = {
                  at: Date.now(),
                  translation: partial[idx],
                };
                appliedAny = true;
              } else {
                cue.failed = true;
              }
            });
            if (appliedAny) {
              saveCache(cacheEntries);
              if (typeof renderSubtitles === "function") renderSubtitles(session);
            }
            if (appliedAny && activeBatch.some((c) => !c.done)) continue;
          }
          throw error;
        }
        if (!current()) return;

        const cacheEntries = {};
        activeBatch.forEach((cue, index) => {
          const translatedText = translations[index];
          cue.translation = translatedText;
          cue.done = true;
          cue.failed = false;
          cacheEntries[subtitleCueCacheKey(cue.text, session.settings, activeCtxHash)] = {
            at: Date.now(),
            translation: translatedText,
          };
        });
        saveCache(cacheEntries);
        session.translatedBatches = (session.translatedBatches || 0) + 1;
        session.retryCount = 0;
        if (typeof renderSubtitles === "function") renderSubtitles(session);
        setSubtitleStatus("");
      }
    } catch (error) {
      if (current() && error.name !== "AbortError") {
        if (activeWin && !activeBatch.length) {
          // Do not mark activeWin.failed on transient network error so retry can segment it
        } else {
          activeBatch.forEach((cue) => { cue.failed = true; });
        }
        session.error = error;
        session.retryCount = (session.retryCount || 0) + 1;
        setSubtitleStatus(redactProviderDiagnostic(errorMessageFor(error), session.settings.apiKey), true);
        clearTimeout(session.retryTimer);
        session.retryTimer = setTimeout(() => {
          session.retryTimer = null;
          if (session !== subtitleSession || session.controller.signal.aborted) return;
          session.error = null;
          (session.cues || []).forEach((entry) => { entry.failed = false; });
          void pumpSubtitleQueue(session);
        }, subtitleRetryDelay(session.retryCount, session.retryBaseMs));
      }
    } finally {
      session.request = null;
      session.running = false;
    }
  }

  function stopYoutubeSubtitles(message = "") {
    subtitleIntent++;
    const session = subtitleSession;
    subtitleSession = null;
    if (session) {
      clearTimeout(session.renderTimer);
      session.controller.abort();
      cancelSubtitleRequest(session);
      for (const [type, handler] of session.listeners) session.video.removeEventListener(type, handler);
      session.player.classList.remove(`${SCRIPT_PREFIX}__active`);
      void captionBridgeRequest("restore", { videoId: session.videoId }).catch(() => {});
    }
    if (subtitleView) {
      subtitleView.trigger.dataset.active = "false";
      subtitleView.toggle.textContent = "Translate CC";
      subtitleView.toggle.setAttribute("aria-pressed", "false");
      subtitleView.captions.hidden = true;
      if (subtitleView.prevSource) subtitleView.prevSource.textContent = "";
      if (subtitleView.prevTranslation) subtitleView.prevTranslation.textContent = "";
      subtitleView.source.textContent = subtitleView.translation.textContent = "";
      setSubtitleStatus(message);
    }
  }

  async function startYoutubeSubtitles(auto = false) {
    const view = subtitleView;
    const route = typeof youtubeRouteInfo === "function" ? youtubeRouteInfo() : { videoId: youtubeVideoId(), mode: "watch" };
    if (!view || !route?.videoId) return;
    stopYoutubeSubtitles();
    const intent = subtitleIntent;
    view.trigger.dataset.active = "true";
    view.toggle.textContent = "Cancel";
    view.toggle.setAttribute("aria-pressed", "true");
    try {
      let settings = loadSettings();
      const forceAi = Boolean(view.preferences.forceAi);
      let hasNativeTarget = false;
      try { requireReadySettings(settings); }
      catch {
        const snapshot = await captionBridgeRequest("snapshot", { videoId: route.videoId }).catch(() => null);
        const source = selectYoutubeTrack(snapshot, settings.targetLanguage);
        if (auto === true && !forceAi && source && sameLanguage(source.languageCode, settings.targetLanguage)) {
          stopYoutubeSubtitles();
          return;
        }
        hasNativeTarget = Boolean(selectTargetYoutubeTrack(snapshot, source, settings.targetLanguage, forceAi));
        if (!hasNativeTarget) {
          if (auto === true) {
            stopYoutubeSubtitles();
            return;
          }
          settings = await readySettings();
        }
      }
      if (intent !== subtitleIntent || view !== subtitleView) return;
      if (!settings) { stopYoutubeSubtitles(); return; }
      const session = {
        videoId: route.videoId,
        mode: view.mode || route.mode || "watch",
        player: view.player,
        video: view.video,
        settings,
        auto: Boolean(auto),
        preferences: { ...view.preferences },
        controller: new AbortController(),
        cues: [],
        windows: [],
        listeners: [],
        generation: 0,
        running: false,
        request: null,
        error: null,
        seekTimer: null,
        translatedBatches: 0,
        videoTitle: "",
        videoSummary: "",
        summaryAttempted: false,
      };
      subtitleSession = session;
      setSubtitleStatus("Loading YouTube captions…");
      const loaded = await loadYoutubeCaptions(session);
      if (session !== subtitleSession || session.controller.signal.aborted) return;
      if (session.sameLanguageSkipped) {
        stopYoutubeSubtitles();
        return;
      }
      session.cues = loaded.cues;
      session.windows = loaded.windows;
      if (!session.nativeBilingual && hasNativeTarget) {
        if (auto === true) { stopYoutubeSubtitles(); return; }
        const ready = await readySettings();
        if (session !== subtitleSession || session.controller.signal.aborted) return;
        if (!ready) { stopYoutubeSubtitles(); return; }
        session.settings = ready;
      }
      const listen = (type, handler) => {
        session.listeners.push([type, handler]);
        session.video.addEventListener(type, handler);
      };
      listen("seeking", () => {
        cancelSubtitleRequest(session);
        if (session.error) {
          session.error = null;
          (session.cues || []).forEach((cue) => { cue.failed = false; });
          setSubtitleStatus("");
        }
        renderSubtitles(session);
        session.seekTimer = setTimeout(() => {
          session.seekTimer = null;
          if (session === subtitleSession && !session.controller.signal.aborted) {
            void pumpSubtitleQueue(session);
          }
        }, SEEK_SETTLE_MS);
      });
      listen("seeked", () => {
        renderSubtitles(session);
        if (!session.seekTimer) void pumpSubtitleQueue(session);
      });
      listen("timeupdate", () => { renderSubtitles(session); void pumpSubtitleQueue(session); });
      listen("play", () => { renderSubtitles(session); void pumpSubtitleQueue(session); });
      listen("pause", () => { clearTimeout(session.renderTimer); renderSubtitles(session); });
      listen("ratechange", () => { renderSubtitles(session); void pumpSubtitleQueue(session); });
      session.player.classList.add(`${SCRIPT_PREFIX}__active`);
      view.toggle.textContent = "Stop CC";
      renderSubtitles(session);
      if (session.nativeBilingual) {
        setSubtitleStatus("");
      } else {
        setSubtitleStatus("Translating nearby captions…");
        void pumpSubtitleQueue(session);
      }
    } catch (error) {
      if (intent !== subtitleIntent) return;
      stopYoutubeSubtitles();
      if (error.name !== "AbortError" && !error.silentNoCaptions) {
        setSubtitleStatus(errorMessageFor(error), true);
      }
    }
  }

  function toggleYoutubeSubtitles() {
    const active = subtitleView?.toggle.getAttribute("aria-pressed") === "true";
    if (subtitleView) {
      subtitleView.preferences.enabled = !active;
      GM_setValue(PREFERENCES_KEY, subtitleView.preferences);
    }
    if (active) stopYoutubeSubtitles();
    else void startYoutubeSubtitles(false);
  }

  function restartYoutubeSubtitles() {
    stopYoutubeSubtitles();
    void startYoutubeSubtitles();
  }

  function resegmentYoutubeSubtitles() {
    const session = subtitleSession;
    if (!session) return;
    if (session.nativeBilingual || !session.rawFragments) {
      if (!session.nativeBilingual) restartYoutubeSubtitles();
      return;
    }
    cancelSubtitleRequest(session);
    session.error = null;
    session.windows =
      session.automatic && !session.preSegmented
        ? buildSegmentationWindows(session.rawFragments)
        : [];
    session.cues = buildBaselineCues(
      session.rawFragments,
      session.windows,
      session.automatic,
      session.preSegmented,
      session.sourceLanguage,
    );
    renderSubtitles(session);
    setSubtitleStatus("Translating nearby captions…");
    void pumpSubtitleQueue(session);
  }

  async function refreshYoutubeSmartContext(session) {
    if (!session || session !== subtitleSession) return;
    session.summaryAttempted = false;
    session.videoSummary = "";
    if (session.preferences?.smartContext) {
      await ensureVideoSummary(session).catch(() => {});
    }
    if (session === subtitleSession) void pumpSubtitleQueue(session);
  }

  function retryYoutubeSubtitles() {
    if (!subtitleSession?.cues?.length) { void startYoutubeSubtitles(); return; }
    clearTimeout(subtitleSession.retryTimer);
    subtitleSession.retryTimer = null;
    subtitleSession.retryCount = 0;
    subtitleSession.error = null;
    subtitleSession.cues.forEach((entry) => { entry.failed = false; });
    setSubtitleStatus("Retrying captions…");
    void pumpSubtitleQueue(subtitleSession);
  }

  async function checkSubtitleTrack(session) {
    if (session.checking || !session.trackKey || session !== subtitleSession) return;
    session.checking = true;
    try {
      const snapshot = await captionBridgeRequest("snapshot", { videoId: session.videoId }, session.controller.signal);
      if (session !== subtitleSession || snapshot?.videoId !== session.videoId) return;
      if (youtubeTrackKey(selectYoutubeTrack(snapshot, session.settings?.targetLanguage)) !== session.trackKey) restartYoutubeSubtitles();
    } catch { /* Playback can briefly replace the player during ads and navigation. */ }
    finally { session.checking = false; }
  }
