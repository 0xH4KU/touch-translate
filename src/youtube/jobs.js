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
    const baseSource = session.scrollingFragments || fragments;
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
    const firstIdx = fragments.findIndex(
      (f) =>
        f.end > nowMs - 2000 &&
        f.start <= nowMs + lookahead &&
        !segmented.has(f.start) &&
        !failed.has(f.start),
    );
    if (firstIdx < 0) return [];

    const first = fragments[firstIdx];
    const isUrgent = first.start <= nowMs + 3000;
    const spanMs = isUrgent ? SEGMENT_URGENT_WINDOW_MS : SEGMENT_WINDOW_MS;
    const maxEnd = first.start + spanMs;
    let endIdx = firstIdx;
    while (endIdx + 1 < fragments.length) {
      const next = fragments[endIdx + 1];
      if (endIdx - firstIdx + 1 >= SEGMENT_MAX_FRAGMENTS) break;
      if (next.start >= maxEnd) break;
      if (segmented.has(next.start) || failed.has(next.start)) break;
      endIdx += 1;
    }

    if (endIdx < fragments.length - 1 && endIdx - firstIdx + 1 >= 10) {
      const minTrim = firstIdx + Math.floor((endIdx - firstIdx + 1) * 0.75);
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

    return fragments.slice(firstIdx, endIdx + 1);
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
    const translatedById = new Map();
    for (const cue of overlapping) {
      if (cue.done && cue.translation) {
        translatedById.set(`${cue.start}\u0000${cue.end}\u0000${cue.text}`, cue.translation);
      }
    }
    const merged = nextCues.map((cue) => {
      const saved = translatedById.get(`${cue.start}\u0000${cue.end}\u0000${cue.text}`);
      return saved
        ? { ...cue, translation: saved, done: true, failed: false }
        : { ...cue, done: false, failed: false };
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
        cue.end > nowMs + 100 &&
        cue.start <= nowMs + lookahead &&
        !isCueBlockedBySegmentation(session, cue),
    );
    if (!pending.length) return [];
    const urgent = pending[0].start <= nowMs + URGENT_CUE_WINDOW_MS;
    const maxItems = urgent ? FIRST_TRANSLATE_BATCH : TRANSLATE_BATCH_SIZE;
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
    // Key on stable transcriptHash so a background summary landing mid-session never invalidates cached cues.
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

  async function pumpSubtitleQueue(session) {
    if (
      !session ||
      session !== subtitleSession ||
      session.running ||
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

    session.running = true;
    session.segmentedStarts ||= new Set();
    session.failedSegmentStarts ||= new Set();
    const generation = session.generation;
    const current = () =>
      session === subtitleSession &&
      generation === session.generation &&
      !session.controller.signal.aborted &&
      !session.seekTimer &&
      !session.error &&
      !session.player?.classList?.contains?.("ad-showing") &&
      !session.player?.classList?.contains?.("ad-interrupting");

    let activeChunk = [];
    let activeBatch = [];

    try {
      while (current()) {
        activeChunk = [];
        activeBatch = [];
        const curTimeMs = (session.video?.currentTime || 0) * 1000;
        const curRate = Math.min(4, Math.max(1, Number(session.video?.playbackRate) || 1));

        if (session.preferences?.smartContext && !session.summaryAttempted) {
          void ensureVideoSummary(session).catch(() => {});
        }

        const ctxHash = sessionContextHash(session);
        const cacheSnapshot = loadCache();
        let cacheHydrated = false;
        for (const cue of session.cues || []) {
          if (cue.done || cue.end <= curTimeMs) continue;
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

        // 1. Segment urgent unsegmented chunk covering current playback before translating it
        activeChunk = findNextSegmentationChunk(session, curTimeMs, curRate, 3000);
        if (activeChunk.length) {
          const segKey = segmentationCacheKey(activeChunk, session.sourceLanguage, session.settings);
          const cachedSeg = SEGMENTATION_MEM_CACHE.get(segKey);
          let segmented = null;
          if (Array.isArray(cachedSeg) && cachedSeg.length) {
            segmented = cachedSeg.map((c) => ({ ...c }));
          } else {
            pauseForTranslation(session);
            setSubtitleStatus("Segmenting captions…");
            session.request = requestAiSegmentation(activeChunk, session.sourceLanguage, session.settings);
            try {
              segmented = await session.request.promise;
              if (!current()) return;
              setMemSegmentedWindow(
                segKey,
                segmented.map((c) => ({ start: c.start, end: c.end, text: c.text })),
              );
            } catch (error) {
              if (!current()) return;
              if (error?.code === "TRANSLATION_RESPONSE_ERROR") {
                activeChunk.forEach((f) => session.failedSegmentStarts.add(f.start));
                const fallback = optimizeSubtitles(activeChunk, session.sourceLanguage);
                spliceSegmentedCues(session, activeChunk[0].start, activeChunk.at(-1).end, fallback);
                setSubtitleStatus("");
                continue;
              }
              throw error;
            }
          }
          if (!current()) return;
          activeChunk.forEach((f) => session.segmentedStarts.add(f.start));
          spliceSegmentedCues(session, activeChunk[0].start, activeChunk.at(-1).end, segmented);
          session.retryCount = 0;
          if (typeof renderSubtitles === "function") renderSubtitles(session);
          continue;
        }

        // 2. Translate segmented/baseline cues nearby
        activeBatch = nextTranslationBatch(session, curTimeMs, curRate);
        if (activeBatch.length) {
          const isUrgent = activeBatch[0].start <= curTimeMs + URGENT_CUE_WINDOW_MS;
          if (isUrgent) {
            pauseForTranslation(session);
            setSubtitleStatus("Translating nearby captions…");
          } else {
            resumeIfPausedByUs(session);
          }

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
          if (isUrgent) resumeIfPausedByUs(session);
          setSubtitleStatus("");
          continue;
        }

        // 3. Background prefetch segmentation (never pause playback)
        resumeIfPausedByUs(session);
        activeChunk = findNextSegmentationChunk(session, curTimeMs, curRate, SEGMENT_LOOKAHEAD_MS);
        if (activeChunk.length) {
          const segKey = segmentationCacheKey(activeChunk, session.sourceLanguage, session.settings);
          const cachedSeg = SEGMENTATION_MEM_CACHE.get(segKey);
          let segmented = null;
          if (Array.isArray(cachedSeg) && cachedSeg.length) {
            segmented = cachedSeg.map((c) => ({ ...c }));
          } else {
            session.request = requestAiSegmentation(activeChunk, session.sourceLanguage, session.settings);
            try {
              segmented = await session.request.promise;
              if (!current()) return;
              setMemSegmentedWindow(
                segKey,
                segmented.map((c) => ({ start: c.start, end: c.end, text: c.text })),
              );
            } catch (error) {
              if (!current()) return;
              if (error?.code === "TRANSLATION_RESPONSE_ERROR") {
                activeChunk.forEach((f) => session.failedSegmentStarts.add(f.start));
                const fallback = optimizeSubtitles(activeChunk, session.sourceLanguage);
                spliceSegmentedCues(session, activeChunk[0].start, activeChunk.at(-1).end, fallback);
                continue;
              }
              throw error;
            }
          }
          if (!current()) return;
          activeChunk.forEach((f) => session.segmentedStarts.add(f.start));
          spliceSegmentedCues(session, activeChunk[0].start, activeChunk.at(-1).end, segmented);
          session.retryCount = 0;
          if (typeof renderSubtitles === "function") renderSubtitles(session);
          continue;
        }

        if (subtitleView && !subtitleView.status.dataset.error?.includes("true")) setSubtitleStatus("");
        return;
      }
    } catch (error) {
      if (current() && error.name !== "AbortError") {
        activeBatch.forEach((cue) => { cue.failed = true; });
        resumeIfPausedByUs(session);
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
    if (session) {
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
        generation: 0,
        running: false,
        request: null,
        error: null,
        seekTimer: null,
        pauseWaitTimer: null,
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
