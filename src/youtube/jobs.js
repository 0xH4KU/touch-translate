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
          return { cues: [] };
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
            session.scrollingFragments = parsed.scrollingCues || fragments;
            session.transcriptHash =
              typeof hashString64 === "function"
                ? hashString64(joinCaptionText(fragments))
                : "";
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
                  };
                }
              } catch (error) {
                if (error?.name === "AbortError") throw error;
              }
            }
            return { cues: buildYoutubeCues(session) };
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

  function buildYoutubeCues(session) {
    const fragments = session.rawFragments || [];
    if (!session.automatic || session.preSegmented) {
      return fragments.map((f) => ({ ...f, done: false, failed: false }));
    }
    const baseSource =
      session.preferences?.smart !== false ? fragments : session.scrollingFragments || fragments;
    return optimizeSubtitles(baseSource, session.sourceLanguage).map((c) => ({
      ...c,
      done: false,
      failed: false,
    }));
  }

  function findNextSegmentationChunk(session, nowMs, rate, maxLookaheadMs = SEGMENT_LOOKAHEAD_MS) {
    if (!session.preferences?.smart || !session.automatic || session.preSegmented) return [];
    const fragments = session.rawFragments || [];
    if (!fragments.length) return [];
    const segmented = session.segmentedStarts || new Set();
    const failed = session.failedSegmentStarts || new Set();
    const lookahead = maxLookaheadMs * rate;
    const searchStart = Math.max(0, nowMs - 10000);
    const firstIdx = fragments.findIndex(
      (f) =>
        f.end > nowMs - 2000 &&
        f.start >= searchStart &&
        f.start <= nowMs + lookahead &&
        !segmented.has(f.start) &&
        !failed.has(f.start),
    );
    const fallbackIdx =
      firstIdx >= 0
        ? firstIdx
        : fragments.findIndex(
            (f) =>
              f.end > nowMs - 2000 &&
              f.start <= nowMs + lookahead &&
              !segmented.has(f.start) &&
              !failed.has(f.start),
          );
    if (fallbackIdx < 0) return [];

    const first = fragments[fallbackIdx];
    const isUrgent = first.start <= nowMs + 3000;
    const spanMs = (isUrgent ? SEGMENT_URGENT_WINDOW_MS : SEGMENT_WINDOW_MS) * rate;
    const maxEnd = first.start + spanMs;
    let endIdx = fallbackIdx;
    while (endIdx + 1 < fragments.length) {
      const next = fragments[endIdx + 1];
      if (endIdx - fallbackIdx + 1 >= SEGMENT_MAX_FRAGMENTS) break;
      if (next.start >= maxEnd) break;
      if (segmented.has(next.start) || failed.has(next.start)) break;
      endIdx += 1;
    }

    if (endIdx < fragments.length - 1 && endIdx - fallbackIdx + 1 >= 10) {
      const minTrim = fallbackIdx + Math.floor((endIdx - fallbackIdx + 1) * 0.75);
      let silenceEnd = -1;
      let punctEnd = -1;
      for (let k = endIdx; k >= minTrim; k--) {
        const frag = fragments[k];
        const next = fragments[k + 1];
        if (next && next.start - frag.end > 0 && silenceEnd < 0) silenceEnd = k;
        if (/[.!?。！？…]["'’”)]?$/u.test(frag.text) && punctEnd < 0) punctEnd = k;
        if (silenceEnd >= 0) break;
      }
      if (silenceEnd >= 0) endIdx = silenceEnd;
      else if (punctEnd >= 0) endIdx = punctEnd;
    }

    return fragments.slice(fallbackIdx, endIdx + 1);
  }

  function isCueBlockedBySegmentation(session, cue) {
    if (!session.preferences?.smart || !session.automatic || session.preSegmented) return false;
    const fragments = session.rawFragments || [];
    if (!fragments.length) return false;
    const segmented = session.segmentedStarts;
    const failed = session.failedSegmentStarts;
    return fragments.some(
      (f) =>
        f.end > cue.start &&
        f.start < cue.end &&
        !segmented?.has(f.start) &&
        !failed?.has(f.start),
    );
  }

  function spliceSegmentedCues(session, windowStart, windowEnd, nextCues) {
    const existing = Array.isArray(session.cues) ? session.cues : [];
    const outside = existing.filter((cue) => cue.end <= windowStart || cue.start >= windowEnd);
    const overlapping = existing.filter((cue) => cue.end > windowStart && cue.start < windowEnd);
    const byId = new Map();
    for (const cue of overlapping) {
      byId.set(`${cue.start}\u0000${cue.end}\u0000${cue.text}`, cue);
    }
    const merged = nextCues.map((cue) => {
      const prev = byId.get(`${cue.start}\u0000${cue.end}\u0000${cue.text}`);
      if (prev?.done && prev.translation) {
        return { ...cue, translation: prev.translation, done: true, failed: false };
      }
      if (prev?.translating) {
        return prev;
      }
      return { ...cue, done: false, failed: false };
    });
    session.cues = [...outside, ...merged].sort((a, b) => a.start - b.start);
  }

  function nextTranslationBatch(session, nowMs, rate) {
    if (!Array.isArray(session.cues) || !session.cues.length) return [];
    const lookahead = TRANSLATE_LOOKAHEAD_MS * rate;
    const pending = session.cues.filter(
      (cue) =>
        !cue.done &&
        !cue.failed &&
        !cue.translating &&
        cue.end > nowMs + 100 &&
        cue.start <= nowMs + lookahead &&
        !isCueBlockedBySegmentation(session, cue),
    );
    if (!pending.length) return [];
    const batch = [];
    let chars = 0;
    for (const cue of pending) {
      if (batch.length >= TRANSLATE_BATCH_SIZE) break;
      if (batch.length > 0 && chars + cue.text.length > TRANSLATE_BATCH_CHARS) break;
      batch.push(cue);
      chars += cue.text.length;
    }
    return batch;
  }

  function pauseForTranslation(session) {
    if (!session || session !== subtitleSession || !session.video) return;
    if (!session.pausedForTranslation) {
      if (session.video.paused !== false || session.video.ended || typeof session.video.pause !== "function") {
        return;
      }
      session.pausedForTranslation = true;
      session.video.pause();
    }
    clearTimeout(session.pauseWaitTimer);
    session.pauseWaitTimer = setTimeout(() => {
      session.awaitingInitialReady = false;
      resumeIfPausedByUs(session);
    }, PAUSE_FOR_TRANSLATION_TIMEOUT_MS);
  }

  function resumeIfPausedByUs(session) {
    if (!session) return;
    clearTimeout(session.pauseWaitTimer);
    session.pauseWaitTimer = null;
    if (!session.pausedForTranslation) return;
    session.pausedForTranslation = false;
    const video = session.video;
    if (
      video &&
      video.isConnected !== false &&
      !video.ended &&
      video.paused &&
      typeof video.play === "function"
    ) {
      session.resumingForTranslation = true;
      try {
        Promise.resolve(video.play()).catch(() => {});
      } finally {
        session.resumingForTranslation = false;
      }
    }
  }

  function subtitleRetryDelay(attempt = 1, baseMs = SUBTITLE_RETRY_BASE_MS) {
    return Math.min(30000, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
  }

  function syncSessionRunning(session) {
    if (!session) return;
    session.running = Boolean(
      session.segmentPromise || (session.translatePromises && session.translatePromises.size > 0),
    );
  }

  function cancelSubtitleRequest(session) {
    if (!session) return;
    session.generation++;
    clearTimeout(session.retryTimer);
    session.retryTimer = null;
    clearTimeout(session.seekTimer);
    session.seekTimer = null;
    session.request?.abort?.();
    session.request = null;
    if (session.activeRequests) {
      for (const req of session.activeRequests) req.abort?.();
      session.activeRequests.clear();
    }
    for (const cue of session.cues || []) {
      cue.translating = false;
    }
  }

  function sessionContextHash(session) {
    if (!session.preferences?.smartContext) return "";
    if (session.transcriptHash) return session.transcriptHash;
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

  function hydrateCachedCues(session, curTimeMs, curRate) {
    const ctxHash = sessionContextHash(session);
    const cacheSnapshot = loadCache();
    let hydrated = false;
    for (const cue of session.cues || []) {
      if (cue.done || cue.end <= curTimeMs) continue;
      if (cue.start > curTimeMs + TRANSLATE_LOOKAHEAD_MS * curRate) break;
      const cueKey = subtitleCueCacheKey(cue.text, session.settings, ctxHash);
      const cachedCue = cacheSnapshot[cueKey];
      if (typeof cachedCue?.translation === "string" && cachedCue.translation) {
        cue.translation = cachedCue.translation;
        cue.done = true;
        cue.failed = false;
        cue.translating = false;
        hydrated = true;
      }
    }
    if (hydrated && typeof renderSubtitles === "function") {
      renderSubtitles(session);
    }
  }

  function checkInitialReadyGate(session, curTimeMs) {
    if (!session.awaitingInitialReady) return;
    const imminentCues = (session.cues || []).filter(
      (c) => c.end > curTimeMs + 100 && c.start <= curTimeMs + URGENT_CUE_WINDOW_MS,
    );
    const unsegmentedImminent =
      session.preferences?.smart &&
      session.automatic &&
      !session.preSegmented &&
      (session.rawFragments || []).some(
        (f) =>
          f.end > curTimeMs + 100 &&
          f.start <= curTimeMs + URGENT_CUE_WINDOW_MS &&
          !session.segmentedStarts?.has(f.start) &&
          !session.failedSegmentStarts?.has(f.start),
      );
    if (unsegmentedImminent) {
      pauseForTranslation(session);
      return;
    }
    if (!imminentCues.length || imminentCues.every((c) => c.done || c.failed)) {
      session.awaitingInitialReady = false;
      resumeIfPausedByUs(session);
      if (subtitleView && !subtitleView.status.dataset.error?.includes("true")) {
        setSubtitleStatus("");
      }
      return;
    }
    pauseForTranslation(session);
    setSubtitleStatus("Translating nearby captions…");
  }

  function sessionIsActive(session, generation) {
    return (
      session === subtitleSession &&
      generation === session.generation &&
      !session.controller.signal.aborted &&
      !session.seekTimer &&
      !session.error &&
      !session.player?.classList?.contains?.("ad-showing") &&
      !session.player?.classList?.contains?.("ad-interrupting")
    );
  }

  function handleSessionFailure(session, generation, failedCues, error) {
    if (!sessionIsActive(session, generation) || error?.name === "AbortError") return;
    for (const cue of failedCues) {
      cue.translating = false;
      cue.failed = true;
    }
    session.awaitingInitialReady = false;
    resumeIfPausedByUs(session);
    session.error = error;
    if (session.activeRequests) {
      for (const req of session.activeRequests) req.abort?.();
      session.activeRequests.clear();
    }
    session.retryCount = (session.retryCount || 0) + 1;
    setSubtitleStatus(redactProviderDiagnostic(errorMessageFor(error), session.settings.apiKey), true);
    clearTimeout(session.retryTimer);
    session.retryTimer = setTimeout(() => {
      session.retryTimer = null;
      if (session !== subtitleSession || session.controller.signal.aborted) return;
      session.error = null;
      (session.cues || []).forEach((entry) => {
        entry.failed = false;
        entry.translating = false;
      });
      void pumpSubtitleQueue(session);
    }, subtitleRetryDelay(session.retryCount, session.retryBaseMs));
  }

  function dispatchTranslationBatches(session, generation) {
    if (!sessionIsActive(session, generation)) return;
    const curTimeMs = (session.video?.currentTime || 0) * 1000;
    const curRate = Math.min(4, Math.max(1, Number(session.video?.playbackRate) || 1));

    hydrateCachedCues(session, curTimeMs, curRate);
    checkInitialReadyGate(session, curTimeMs);

    while (
      sessionIsActive(session, generation) &&
      session.translatePromises.size < MAX_CONCURRENT_TRANSLATE_BATCHES
    ) {
      const batch = nextTranslationBatch(session, curTimeMs, curRate);
      if (!batch.length) break;

      for (const cue of batch) cue.translating = true;
      const activeCtxHash = sessionContextHash(session);
      const handle = requestSubtitleTranslation(
        {
          cues: batch.map((c) => c.text),
          videoTitle: session.videoTitle || "",
          videoSummary: session.videoSummary || "",
          smartContext: Boolean(session.preferences?.smartContext),
        },
        session.settings,
      );
      session.request = handle;
      session.activeRequests.add(handle);

      let taskSettled = false;
      let task = null;
      task = (async () => {
        try {
          const translations = await handle.promise;
          if (!sessionIsActive(session, generation)) return;
          const cacheEntries = {};
          batch.forEach((cue, index) => {
            const translatedText = translations[index];
            cue.translation = translatedText;
            cue.done = true;
            cue.failed = false;
            cue.translating = false;
            cacheEntries[subtitleCueCacheKey(cue.text, session.settings, activeCtxHash)] = {
              at: Date.now(),
              translation: translatedText,
            };
          });
          saveCache(cacheEntries);
          session.translatedBatches = (session.translatedBatches || 0) + 1;
          session.retryCount = 0;
          if (typeof renderSubtitles === "function") renderSubtitles(session);
          checkInitialReadyGate(session, (session.video?.currentTime || 0) * 1000);
        } catch (error) {
          if (!sessionIsActive(session, generation)) return;
          const partial = Array.isArray(error?.partialTranslations) ? error.partialTranslations : null;
          if (partial && partial.length === batch.length) {
            const cacheEntries = {};
            let appliedAny = false;
            const failedOnly = [];
            batch.forEach((cue, idx) => {
              cue.translating = false;
              if (typeof partial[idx] === "string" && partial[idx]) {
                cue.translation = partial[idx];
                cue.done = true;
                cacheEntries[subtitleCueCacheKey(cue.text, session.settings, activeCtxHash)] = {
                  at: Date.now(),
                  translation: partial[idx],
                };
                appliedAny = true;
              } else {
                failedOnly.push(cue);
              }
            });
            if (appliedAny) {
              saveCache(cacheEntries);
              if (typeof renderSubtitles === "function") renderSubtitles(session);
            }
            if (!failedOnly.length) return;
            handleSessionFailure(session, generation, failedOnly, error);
            return;
          }
          handleSessionFailure(session, generation, batch, error);
        } finally {
          taskSettled = true;
          session.activeRequests.delete(handle);
          if (session.request === handle) session.request = null;
          for (const cue of batch) {
            if (!cue.done) cue.translating = false;
          }
          if (task) session.translatePromises.delete(task);
          syncSessionRunning(session);
          if (sessionIsActive(session, generation)) {
            dispatchTranslationBatches(session, generation);
          }
        }
      })();

      if (!taskSettled) {
        session.translatePromises.add(task);
        syncSessionRunning(session);
      }
    }

    if (
      !session.segmentPromise &&
      session.translatePromises.size === 0 &&
      !session.error &&
      subtitleView &&
      !subtitleView.status.dataset.error?.includes("true")
    ) {
      setSubtitleStatus("");
    }
  }

  function ensureSegmentationLoop(session, generation) {
    if (
      session.segmentPromise ||
      !session.preferences?.smart ||
      !session.automatic ||
      session.preSegmented
    ) {
      return;
    }

    let loopSettled = false;
    const loop = (async () => {
      try {
        while (sessionIsActive(session, generation)) {
          const curTimeMs = (session.video?.currentTime || 0) * 1000;
          const curRate = Math.min(4, Math.max(1, Number(session.video?.playbackRate) || 1));
          const chunk = findNextSegmentationChunk(session, curTimeMs, curRate, SEGMENT_LOOKAHEAD_MS);
          if (!chunk.length) break;

          const segKey = segmentationCacheKey(chunk, session.sourceLanguage, session.settings);
          const cachedSeg = SEGMENTATION_MEM_CACHE.get(segKey);
          let segmented = null;

          if (Array.isArray(cachedSeg) && cachedSeg.length) {
            segmented = cachedSeg.map((c) => ({ ...c }));
          } else {
            if (session.awaitingInitialReady && chunk[0].start <= curTimeMs + 3000) {
              pauseForTranslation(session);
              setSubtitleStatus("Segmenting captions…");
            }
            const handle = requestAiSegmentation(chunk, session.sourceLanguage, session.settings);
            session.request = handle;
            session.activeRequests.add(handle);
            try {
              segmented = await handle.promise;
              if (!sessionIsActive(session, generation)) return;
              setMemSegmentedWindow(
                segKey,
                segmented.map((c) => ({ start: c.start, end: c.end, text: c.text })),
              );
            } catch (error) {
              if (!sessionIsActive(session, generation)) return;
              if (error?.code === "TRANSLATION_RESPONSE_ERROR") {
                chunk.forEach((f) => session.failedSegmentStarts.add(f.start));
                const fallback = optimizeSubtitles(chunk, session.sourceLanguage);
                spliceSegmentedCues(session, chunk[0].start, chunk.at(-1).end, fallback);
                if (typeof renderSubtitles === "function") renderSubtitles(session);
                dispatchTranslationBatches(session, generation);
                continue;
              }
              handleSessionFailure(session, generation, [], error);
              return;
            } finally {
              session.activeRequests.delete(handle);
              if (session.request === handle) session.request = null;
            }
          }

          if (!sessionIsActive(session, generation)) return;
          chunk.forEach((f) => session.segmentedStarts.add(f.start));
          spliceSegmentedCues(session, chunk[0].start, chunk.at(-1).end, segmented);
          session.retryCount = 0;
          if (typeof renderSubtitles === "function") renderSubtitles(session);
          dispatchTranslationBatches(session, generation);
        }
      } finally {
        loopSettled = true;
        session.segmentPromise = null;
        syncSessionRunning(session);
        if (sessionIsActive(session, generation)) {
          dispatchTranslationBatches(session, generation);
        }
      }
    })();

    if (!loopSettled) {
      session.segmentPromise = loop;
      syncSessionRunning(session);
    }
  }

  async function pumpSubtitleQueue(session) {
    if (
      !session ||
      session !== subtitleSession ||
      session.error ||
      session.seekTimer ||
      session.nativeBilingual ||
      session.controller.signal.aborted
    ) {
      return;
    }
    if (
      session.player?.classList?.contains?.("ad-showing") ||
      session.player?.classList?.contains?.("ad-interrupting")
    ) {
      resumeIfPausedByUs(session);
      return;
    }

    session.segmentedStarts ||= new Set();
    session.failedSegmentStarts ||= new Set();
    session.translatePromises ||= new Set();
    session.activeRequests ||= new Set();
    if (!session.initialReadyInitialized) {
      session.initialReadyInitialized = true;
      if (session.awaitingInitialReady === undefined) session.awaitingInitialReady = true;
    }

    if (session.preferences?.smartContext && !session.summaryAttempted) {
      void ensureVideoSummary(session).catch(() => {});
    }

    const generation = session.generation;
    ensureSegmentationLoop(session, generation);
    dispatchTranslationBatches(session, generation);

    while (session.segmentPromise || session.translatePromises.size > 0) {
      const pending = [session.segmentPromise, ...session.translatePromises].filter(Boolean);
      if (!pending.length) break;
      await Promise.allSettled(pending);
    }
    syncSessionRunning(session);
  }

  function stopYoutubeSubtitles(message = "") {
    subtitleIntent++;
    const session = subtitleSession;
    if (session) {
      session.awaitingInitialReady = false;
      resumeIfPausedByUs(session);
      subtitleSession = null;
      clearTimeout(session.renderTimer);
      session.controller.abort();
      cancelSubtitleRequest(session);
      for (const [type, handler] of session.listeners) session.video.removeEventListener(type, handler);
      session.player.classList.remove(`${SCRIPT_PREFIX}__active`);
      void captionBridgeRequest("restore", { videoId: session.videoId }).catch(() => {});
    } else {
      subtitleSession = null;
    }
    if (subtitleView) {
      subtitleView.trigger.dataset.active = "false";
      subtitleView.toggle.textContent = "Translate CC";
      subtitleView.toggle.setAttribute("aria-pressed", "false");
      subtitleView.captions.hidden = true;
      subtitleView.source.textContent = subtitleView.translation.textContent = "";
      delete subtitleView.translation.dataset.pending;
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
        listeners: [],
        segmentedStarts: new Set(),
        failedSegmentStarts: new Set(),
        translatePromises: new Set(),
        activeRequests: new Set(),
        segmentPromise: null,
        generation: 0,
        running: false,
        request: null,
        error: null,
        seekTimer: null,
        pauseWaitTimer: null,
        awaitingInitialReady: true,
        initialReadyInitialized: true,
        pausedForTranslation: false,
        resumingForTranslation: false,
        translatedBatches: 0,
        videoTitle: "",
        videoSummary: "",
        transcriptHash: "",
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
        session.awaitingInitialReady = true;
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
      listen("play", () => {
        if (session.pausedForTranslation && !session.resumingForTranslation) {
          session.pausedForTranslation = false;
          session.awaitingInitialReady = false;
          clearTimeout(session.pauseWaitTimer);
          session.pauseWaitTimer = null;
        }
        renderSubtitles(session);
        void pumpSubtitleQueue(session);
      });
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
    session.segmentedStarts = new Set();
    session.failedSegmentStarts = new Set();
    session.cues = buildYoutubeCues(session);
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
    subtitleSession.failedSegmentStarts = new Set();
    subtitleSession.cues.forEach((entry) => {
      entry.failed = false;
      entry.translating = false;
    });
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
