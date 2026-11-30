  const SEGMENTATION_MEM_CACHE = new Map();
  const WINDOW_PUNCT_END_RE = /[.!?。！？…]["'’”)]?$/u;

  function setMemSegmentedWindow(key, cues) {
    if (SEGMENTATION_MEM_CACHE.has(key)) SEGMENTATION_MEM_CACHE.delete(key);
    SEGMENTATION_MEM_CACHE.set(key, cues);
    const limit = typeof SEGMENT_MEM_CACHE_LIMIT === "number" ? SEGMENT_MEM_CACHE_LIMIT : 240;
    if (SEGMENTATION_MEM_CACHE.size > limit) {
      const oldest = SEGMENTATION_MEM_CACHE.keys().next().value;
      SEGMENTATION_MEM_CACHE.delete(oldest);
    }
  }

  function clearSessionCaches() {
    SEGMENTATION_MEM_CACHE.clear();
    if (subtitleSession) {
      subtitleSession.cacheSnapshot = {};
    }
  }

  function sessionNeedsSegmentation(session) {
    if (!session || session.preSegmented) return false;
    if (typeof session.needsSegmentation === "boolean") return session.needsSegmentation;
    return Boolean(session.automatic);
  }

  function cueIdentityKey(cue) {
    return `${cue.start}\u0000${cue.end}\u0000${cue.text}`;
  }

  function lowerBoundByStart(items, targetStart) {
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid].start < targetStart) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function findCueIndexNear(cues, timeMs) {
    let idx = lowerBoundByStart(cues, timeMs);
    while (idx > 0 && cues[idx - 1].end > timeMs) idx -= 1;
    return idx;
  }

  function findExactCueIndex(cues, target) {
    let idx = lowerBoundByStart(cues, target.start);
    while (idx > 0 && cues[idx - 1].start === target.start) idx -= 1;
    for (let i = idx; i < cues.length && cues[i].start === target.start; i++) {
      if (cues[i] === target) return i;
    }
    return cues.indexOf(target);
  }

  function findLiveCueByIdentity(cues, start, key) {
    if (!Array.isArray(cues) || !cues.length) return null;
    let idx = lowerBoundByStart(cues, start);
    while (idx > 0 && cues[idx - 1].start === start) idx -= 1;
    for (let i = idx; i < cues.length && cues[i].start === start; i++) {
      if (cueIdentityKey(cues[i]) === key) return cues[i];
    }
    return null;
  }

  function persistSessionCache(session, cacheEntries) {
    if (!cacheEntries || !Object.keys(cacheEntries).length) return;
    const saved = typeof saveCache === "function" ? saveCache(cacheEntries) : null;
    if (saved && typeof saved === "object") {
      session.cacheSnapshot = saved;
    } else {
      session.cacheSnapshot = Object.assign(session.cacheSnapshot || {}, cacheEntries);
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

  function buildSegmentWindows(rawFragments) {
    if (!Array.isArray(rawFragments) || !rawFragments.length) return [];
    const windows = [];
    const maxSpanMs = typeof SEGMENT_WINDOW_MS === "number" ? SEGMENT_WINDOW_MS : 18000;
    const maxFragments = typeof SEGMENT_MAX_FRAGMENTS === "number" ? SEGMENT_MAX_FRAGMENTS : 55;
    const minSilenceTrimMs =
      typeof SEGMENT_MIN_SILENCE_TRIM_MS === "number" ? SEGMENT_MIN_SILENCE_TRIM_MS : 600;
    const deadAirSplitMs =
      typeof SEGMENT_DEAD_AIR_SPLIT_MS === "number" ? SEGMENT_DEAD_AIR_SPLIT_MS : 2500;
    const hardPauseMs = typeof PAUSE_TIMEOUT_MS === "number" ? PAUSE_TIMEOUT_MS : 1000;
    const gapBetween = (left, right) =>
      typeof fragmentSpeechGap === "function" ? fragmentSpeechGap(left, right) : right.start - left.end;
    const hangerCheck = (text) =>
      typeof isSyntacticHanger === "function" ? isSyntacticHanger(text) : false;
    const clauseCheck = (leftText, rightText) =>
      typeof isClauseBoundaryPair === "function" ? isClauseBoundaryPair(leftText, rightText) : false;

    let startIdx = 0;
    while (startIdx < rawFragments.length) {
      const first = rawFragments[startIdx];
      const maxEnd = first.start + maxSpanMs;
      let endIdx = startIdx;
      let endedOnDeadAir = false;
      while (endIdx + 1 < rawFragments.length) {
        const cur = rawFragments[endIdx];
        const next = rawFragments[endIdx + 1];
        if (gapBetween(cur, next) >= deadAirSplitMs) {
          endedOnDeadAir = true;
          break;
        }
        if (endIdx - startIdx + 1 >= maxFragments) break;
        if (next.start >= maxEnd) break;
        endIdx += 1;
      }

      const chunkLen = endIdx - startIdx + 1;
      if (!endedOnDeadAir && endIdx < rawFragments.length - 1 && chunkLen >= 3) {
        const minTrim = Math.max(startIdx + 1, startIdx + Math.floor(chunkLen * 0.55));
        let bestIdx = endIdx;
        let bestScore = -Infinity;
        for (let k = endIdx; k >= minTrim; k--) {
          const frag = rawFragments[k];
          const next = rawFragments[k + 1];
          const gap = next ? gapBetween(frag, next) : 0;
          let score = 0;
          if (next && gap > hardPauseMs) score += 1200;
          else if (next && gap >= minSilenceTrimMs) score += 800;
          else if (next && gap >= 350) score += 450;
          else if (next && gap >= 180) score += 180;
          if (next && Boolean(next.speakerChange)) score += 650;
          if (WINDOW_PUNCT_END_RE.test(frag.text || "")) score += 550;
          else if (/[,;:，；：、]["'’”)]?$/u.test(frag.text || "")) score += 220;
          if (next && clauseCheck(frag.text, next.text)) score += 160;
          if (hangerCheck(frag.text)) score -= 700;
          score += (k - minTrim) * 1.5;
          if (score > bestScore) {
            bestScore = score;
            bestIdx = k;
          }
        }
        endIdx = bestIdx;
      }

      const fragments = rawFragments.slice(startIdx, endIdx + 1);
      let winEnd = fragments[0].end;
      for (const frag of fragments) {
        if (frag.end > winEnd) winEnd = frag.end;
      }
      windows.push({
        index: windows.length,
        start: fragments[0].start,
        end: winEnd,
        fragments,
        startIdx,
        endIdx,
      });
      startIdx = endIdx + 1;
    }
    return windows;
  }

  function ensureSegmentWindows(session) {
    if (!session) return [];
    const raw = session.rawFragments || [];
    if (!raw.length) {
      session.segmentWindows = [];
      return session.segmentWindows;
    }
    if (!Array.isArray(session.segmentWindows) || !session.segmentWindows.length) {
      session.segmentWindows = buildSegmentWindows(raw);
    }
    return session.segmentWindows;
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
              : {
                  fragments: parseYoutubeCaptions(text, track.kind === "asr", track.languageCode),
                  format: "standard",
                  preSegmented: false,
                  hasWordOffsets: false,
                };
            const fragments = parsed.fragments;
            session.trackKey = youtubeTrackKey(track);
            session.sourceLanguage = track.languageCode;
            session.rawFragments = fragments;
            session.scrollingFragments = parsed.scrollingCues || fragments;
            session.automatic = track.kind === "asr" || parsed.format === "scrolling-asr";
            session.needsSegmentation = Boolean(
              track.kind === "asr" || parsed.format === "scrolling-asr" || parsed.hasWordOffsets,
            );
            session.preSegmented = Boolean(parsed.preSegmented);
            session.segmentWindows = sessionNeedsSegmentation(session)
              ? buildSegmentWindows(fragments)
              : [];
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
                      sessionNeedsSegmentation(session),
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
          lastUrl = "";
        }
      }
      setSubtitleStatus("Waiting for captions. Start playback and turn on YouTube CC.");
      await captionWait(300, signal);
    }
    throw new Error(`${lastFailure || "YouTube returned empty captions."} Start playback, turn on CC, then press Retry.`);
  }

  function buildYoutubeCues(session) {
    const fragments = session.rawFragments || [];
    if (!sessionNeedsSegmentation(session)) {
      return fragments.map((f) => ({ ...f, done: false, failed: false }));
    }
    if (session.preferences?.smart === false) {
      const baseSource = session.scrollingFragments || fragments;
      return optimizeSubtitles(baseSource, session.sourceLanguage).map((c) => ({
        ...c,
        done: false,
        failed: false,
      }));
    }
    const windows = ensureSegmentWindows(session);
    const cues = [];
    for (const win of windows) {
      const winCues = optimizeSubtitles(win.fragments, session.sourceLanguage);
      for (const c of winCues) {
        cues.push({
          ...c,
          windowIndex: win.index,
          done: false,
          failed: false,
        });
      }
    }
    return cues;
  }

  function isWindowProcessed(session, win) {
    if (!win) return true;
    if (session.segmentedWindows?.has(win.index) || session.failedSegmentWindows?.has(win.index)) {
      return true;
    }
    const segStarts = session.segmentedStarts;
    const failStarts = session.failedSegmentStarts;
    if ((segStarts && segStarts.size > 0) || (failStarts && failStarts.size > 0)) {
      return win.fragments.every((f) => segStarts?.has(f.start) || failStarts?.has(f.start));
    }
    return false;
  }

  function findNextSegmentationWindow(session, nowMs, rate = 1, maxLookaheadMs = SEGMENT_LOOKAHEAD_MS) {
    if (!session?.preferences?.smart || !sessionNeedsSegmentation(session)) return null;
    const windows = ensureSegmentWindows(session);
    if (!windows.length) return null;
    const nowWall = Date.now();
    const effectiveRate = Math.min(4, Math.max(1, Number(rate) || 1));
    const maxStart = nowMs + maxLookaheadMs * effectiveRate;
    const minEnd = nowMs - 2000;
    const searchStart = Math.max(0, nowMs - 10000);
    const isEligible = (win) =>
      !isWindowProcessed(session, win) &&
      !session.inFlightWindows?.has(win.index) &&
      !(win.retryAfter && win.retryAfter > nowWall);

    // 1. Prioritize any unprocessed window actively spanning the current playhead.
    const playheadIdx = lowerBoundByStart(windows, nowMs);
    if (playheadIdx < windows.length) {
      const w = windows[playheadIdx];
      if (w.start <= nowMs && w.end > nowMs && isEligible(w)) return w;
    }
    for (let i = playheadIdx - 1; i >= 0; i--) {
      const w = windows[i];
      if (w.end <= nowMs) break;
      if (w.start <= nowMs && w.end > nowMs && isEligible(w)) return w;
    }

    // 2. First unprocessed window starting >= max(0, nowMs - 10000) within lookahead.
    const startIdx = lowerBoundByStart(windows, searchStart);
    for (let i = startIdx; i < windows.length; i++) {
      const win = windows[i];
      if (win.start > maxStart) break;
      if (win.end > minEnd && isEligible(win)) return win;
    }

    // 3. Fallback: unprocessed window that started earlier than searchStart but still spans > nowMs - 2000.
    let earliestFallback = null;
    for (let i = startIdx - 1; i >= 0; i--) {
      const win = windows[i];
      if (win.end > minEnd && win.start <= maxStart && isEligible(win)) {
        earliestFallback = win;
      } else if (win.end <= minEnd) {
        break;
      }
    }
    return earliestFallback;
  }

  function findNextSegmentationChunk(session, nowMs, rate = 1, maxLookaheadMs = SEGMENT_LOOKAHEAD_MS) {
    const win = findNextSegmentationWindow(session, nowMs, rate, maxLookaheadMs);
    return win ? win.fragments : [];
  }

  function isCueUnsegmented(session, cue) {
    if (!session?.preferences?.smart || !sessionNeedsSegmentation(session)) return false;
    if (typeof cue.windowIndex === "number") {
      if (
        session.segmentedWindows?.has(cue.windowIndex) ||
        session.failedSegmentWindows?.has(cue.windowIndex)
      ) {
        return false;
      }
      const win = session.segmentWindows?.[cue.windowIndex];
      if (win && isWindowProcessed(session, win)) return false;
      return true;
    }
    const fragments = session.rawFragments || [];
    if (!fragments.length) return false;
    const segmented = session.segmentedStarts;
    const failed = session.failedSegmentStarts;
    let idx = lowerBoundByStart(fragments, cue.start);
    while (idx > 0 && fragments[idx - 1].end > cue.start) idx -= 1;
    for (let i = idx; i < fragments.length; i++) {
      const f = fragments[i];
      if (f.start >= cue.end) break;
      if (f.end > cue.start && !segmented?.has(f.start) && !failed?.has(f.start)) {
        return true;
      }
    }
    return false;
  }

  function spliceSegmentedCues(session, windowStart, windowEnd, nextCues, windowIndex = null) {
    const existing = Array.isArray(session.cues) ? session.cues : [];
    const hasWinIdx = windowIndex !== null && windowIndex !== undefined;
    const belongsToWindow = (cue) => {
      if (hasWinIdx) {
        if (typeof cue.windowIndex === "number") return cue.windowIndex === windowIndex;
        return cue.start >= windowStart && cue.start < windowEnd;
      }
      return cue.end > windowStart && cue.start < windowEnd;
    };
    const outside = [];
    const replaced = [];
    for (const cue of existing) {
      if (belongsToWindow(cue)) replaced.push(cue);
      else outside.push(cue);
    }
    const byId = new Map();
    for (const cue of replaced) {
      byId.set(cueIdentityKey(cue), cue);
    }
    const merged = (nextCues || []).map((cue) => {
      const prev = byId.get(cueIdentityKey(cue));
      const tagged = hasWinIdx ? { ...cue, windowIndex } : { ...cue };
      if (tagged.done && tagged.translation) {
        return { ...tagged, failed: false, translating: false };
      }
      if (prev?.done && prev.translation) {
        return { ...tagged, translation: prev.translation, done: true, failed: false, translating: false };
      }
      if (prev?.translating) {
        if (hasWinIdx) prev.windowIndex = windowIndex;
        return prev;
      }
      return { ...tagged, done: false, failed: false };
    });
    session.cues = [...outside, ...merged].sort((a, b) => a.start - b.start);
  }

  function nextTranslationBatch(session, nowMs, rate = 1) {
    const cues = session?.cues;
    if (!Array.isArray(cues) || !cues.length) return [];
    const nowWall = Date.now();
    const effectiveRate = Math.min(4, Math.max(1, Number(rate) || 1));
    const lookahead = TRANSLATE_LOOKAHEAD_MS * effectiveRate;
    const maxTriggerStart = nowMs + lookahead;
    const maxFillStart = maxTriggerStart + lookahead;
    const startIdx = findCueIndexNear(cues, nowMs);

    let firstIdx = -1;
    for (let i = startIdx; i < cues.length; i++) {
      const cue = cues[i];
      if (cue.start > maxTriggerStart) break;
      if (
        cue.done ||
        cue.failed ||
        cue.translating ||
        (cue.retryAfter && cue.retryAfter > nowWall) ||
        cue.end <= nowMs + 100 ||
        isCueUnsegmented(session, cue)
      ) {
        continue;
      }
      firstIdx = i;
      break;
    }
    if (firstIdx < 0) return [];

    const batch = [];
    let chars = 0;
    for (let i = firstIdx; i < cues.length; i++) {
      if (batch.length >= TRANSLATE_BATCH_SIZE) break;
      const cue = cues[i];
      if (batch.length > 0 && cue.start > maxFillStart) break;
      const unavailable =
        cue.done ||
        cue.failed ||
        cue.translating ||
        (cue.retryAfter && cue.retryAfter > nowWall) ||
        cue.end <= nowMs + 100;
      if (unavailable) {
        if (batch.length > 0 && cue.start > maxTriggerStart) break;
        continue;
      }
      if (isCueUnsegmented(session, cue)) break;
      const cueLen = String(cue.text || "").length;
      if (batch.length > 0 && chars + cueLen > TRANSLATE_BATCH_CHARS) break;
      batch.push(cue);
      chars += cueLen;
    }
    return batch;
  }

  function subtitleRetryDelay(attempt = 1, baseMs = SUBTITLE_RETRY_BASE_MS) {
    return Math.min(30000, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
  }

  function isPermanentProviderError(error) {
    if (!error || error.name === "AbortError") return false;
    if (error.code === "TRANSLATION_RESPONSE_ERROR") return false;
    const msg = errorMessageFor(error);
    const statusMatch = /\(HTTP\s+(\d{3})\)/i.exec(msg);
    const status = Number(error.status || (statusMatch ? statusMatch[1] : 0));
    if (status === 401 || status === 402 || status === 403 || status === 404) return true;
    if (
      /\b(?:invalid[_ -]?api[_ -]?key|api[_ -]?key\s+(?:not\s+valid|invalid|missing|required)|unauthoriz(?:ed)?|forbidden|authentication\s+failed|permission[_ -]?denied|invalid\s+credentials)\b/i.test(
        msg,
      )
    ) {
      return true;
    }
    if (
      /\b(?:insufficient[_ -]?quota|quota\s+exceeded|exceeded\s+your\s+current\s+quota|billing|payment\s+required|credit\s+balance)\b/i.test(
        msg,
      )
    ) {
      return true;
    }
    if (
      /\b(?:model\s+(?:not\s+found|is\s+not\s+found|does\s+not\s+exist)|unsupported\s+model|invalid\s+(?:gemini\s+)?model|unknown\s+model|not_found)\b/i.test(
        msg,
      ) ||
      /needs\s+a\s+native\s+Base\s+URL|Select\s+Gemini\s+\(native\)|API\s+settings\s+are\s+incomplete/i.test(
        msg,
      )
    ) {
      return true;
    }
    return false;
  }

  function syncSessionRunning(session) {
    if (!session) return;
    session.running = Boolean(
      (session.segmentPromises && session.segmentPromises.size > 0) ||
        (session.translatePromises && session.translatePromises.size > 0),
    );
  }

  function clearNonErrorStatus() {
    if (
      subtitleView &&
      subtitleView.status?.dataset?.error !== "true" &&
      subtitleView.status?.textContent &&
      typeof setSubtitleStatus === "function"
    ) {
      setSubtitleStatus("");
    }
  }

  function needsNearbyCaption(session) {
    if (
      !session ||
      session.preferences?.waitForNearby === false ||
      session.nativeBilingual ||
      session.error
    ) {
      return false;
    }
    const cues = session.cues;
    if (!Array.isArray(cues) || !cues.length) return false;
    const nowMs = (session.video?.currentTime || 0) * 1000;
    const lookWindowMs = nowMs < 500 ? 10000 : 4000;
    const idx = findCueIndexNear(cues, nowMs);
    for (let i = idx; i < cues.length; i++) {
      const cue = cues[i];
      if (cue.start > nowMs + lookWindowMs) break;
      if (cue.end <= nowMs) continue;
      if (isCueUnsegmented(session, cue) || (!cue.done && !cue.failed)) return true;
      return false;
    }
    return false;
  }

  function releaseNearbyHold(session, resume = true) {
    if (!session) return;
    clearTimeout(session.waitTimer);
    session.waitTimer = null;
    if (!session.waitingForNearby) return;
    session.waitingForNearby = false;
    clearNonErrorStatus();
    if (typeof renderSubtitles === "function") renderSubtitles(session);
    if (
      resume &&
      session === subtitleSession &&
      !session.controller?.signal?.aborted &&
      session.video?.paused &&
      !session.video?.ended
    ) {
      try {
        const res = session.video.play?.();
        res?.catch?.(() => {});
      } catch {}
    }
  }

  function holdPlaybackForNearby(session) {
    if (
      !session ||
      session !== subtitleSession ||
      session.waitingForNearby ||
      session.video?.paused !== false ||
      session.video?.ended ||
      session.player?.classList?.contains?.("ad-showing") ||
      session.player?.classList?.contains?.("ad-interrupting") ||
      !needsNearbyCaption(session)
    ) {
      return false;
    }
    session.waitingForNearby = true;
    try {
      session.video.pause?.();
    } catch {}
    if (typeof setSubtitleStatus === "function") {
      setSubtitleStatus("Preparing nearby captions…");
    }
    if (typeof renderSubtitles === "function") renderSubtitles(session);
    clearTimeout(session.waitTimer);
    const maxWaitMs = typeof WAIT_FOR_NEARBY_MAX_MS === "number" ? WAIT_FOR_NEARBY_MAX_MS : 8000;
    const generation = session.generation;
    session.waitTimer = setTimeout(() => {
      session.waitTimer = null;
      if (session === subtitleSession && generation === session.generation) {
        releaseNearbyHold(session, true);
      }
    }, maxWaitMs);
    return true;
  }

  function cancelSubtitleRequest(session) {
    if (!session) return;
    session.generation++;
    clearTimeout(session.retryTimer);
    session.retryTimer = null;
    clearTimeout(session.seekTimer);
    session.seekTimer = null;
    clearTimeout(session.waitTimer);
    session.waitTimer = null;
    clearTimeout(session.transientRetryTimer);
    session.transientRetryTimer = null;
    session.request?.abort?.();
    session.request = null;
    if (session.activeRequests) {
      for (const req of session.activeRequests) req.abort?.();
      session.activeRequests.clear();
    }
    session.inFlightWindows?.clear?.();
    for (const cue of session.cues || []) {
      cue.translating = false;
    }
  }

  function hydrateCachedCues(session, curTimeMs, curRate = 1) {
    const cues = session?.cues;
    if (!Array.isArray(cues) || !cues.length) return;
    if (!session.cacheSnapshot || typeof session.cacheSnapshot !== "object") {
      session.cacheSnapshot = typeof loadCache === "function" ? loadCache() : {};
    }
    const cacheSnapshot = session.cacheSnapshot;
    const effectiveRate = Math.min(4, Math.max(1, Number(curRate) || 1));
    const maxStart = curTimeMs + TRANSLATE_LOOKAHEAD_MS * effectiveRate;
    const startIdx = findCueIndexNear(cues, curTimeMs);
    let hydrated = false;
    for (let i = startIdx; i < cues.length; i++) {
      const cue = cues[i];
      if (cue.start > maxStart) break;
      if (cue.done || cue.end <= curTimeMs) continue;
      const cueKey = subtitleCueCacheKey(cue.text, session.settings, session.sourceLanguage);
      const cachedCue = cacheSnapshot[cueKey];
      if (typeof cachedCue?.translation === "string" && cachedCue.translation) {
        cue.translation = cachedCue.translation;
        cue.done = true;
        cue.failed = false;
        cue.translating = false;
        delete cue.retryAfter;
        hydrated = true;
      }
    }
    if (hydrated) {
      if (session.waitingForNearby && !needsNearbyCaption(session)) {
        releaseNearbyHold(session, true);
      } else {
        clearNonErrorStatus();
        if (typeof renderSubtitles === "function") {
          renderSubtitles(session);
        }
      }
    }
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

  function nextPendingRetryDelay(session, nowWall = Date.now()) {
    let earliest = Infinity;
    for (const cue of session.cues || []) {
      if (!cue.done && !cue.failed && cue.retryAfter && cue.retryAfter > nowWall) {
        if (cue.retryAfter < earliest) earliest = cue.retryAfter;
      }
    }
    for (const win of session.segmentWindows || []) {
      if (
        !isWindowProcessed(session, win) &&
        win.retryAfter &&
        win.retryAfter > nowWall
      ) {
        if (win.retryAfter < earliest) earliest = win.retryAfter;
      }
    }
    return Number.isFinite(earliest) ? Math.max(25, earliest - nowWall + 25) : 0;
  }

  function scheduleTransientRetry(session, generation, delayMs = null) {
    if (!sessionIsActive(session, generation) || session.transientRetryTimer) return;
    const baseMs = typeof TRANSIENT_CUE_RETRY_MS === "number" ? TRANSIENT_CUE_RETRY_MS : 10000;
    const waitMs =
      typeof delayMs === "number" && delayMs > 0
        ? delayMs
        : Math.max(25, baseMs + 25);
    session.transientRetryTimer = setTimeout(() => {
      session.transientRetryTimer = null;
      if (!sessionIsActive(session, generation)) return;
      const skewCutoff = Date.now() + 50;
      for (const cue of session.cues || []) {
        if (cue.retryAfter && cue.retryAfter <= skewCutoff) {
          delete cue.retryAfter;
        }
      }
      for (const win of session.segmentWindows || []) {
        if (win.retryAfter && win.retryAfter <= skewCutoff) {
          delete win.retryAfter;
        }
      }
      dispatchSegmentWindows(session, generation);
      dispatchTranslationBatches(session, generation);
      const nextDelay = nextPendingRetryDelay(session, Date.now());
      if (nextDelay > 0) {
        scheduleTransientRetry(session, generation, nextDelay);
      }
    }, waitMs);
  }

  function markCuesTransientRetry(session, generation, cues) {
    const retryMs = typeof TRANSIENT_CUE_RETRY_MS === "number" ? TRANSIENT_CUE_RETRY_MS : 10000;
    const retryAt = Date.now() + retryMs;
    const liveCues = session.cues || [];
    for (const cue of cues) {
      cue.translating = false;
      const live = findLiveCueByIdentity(liveCues, cue.start, cueIdentityKey(cue));
      if (live && !live.done) {
        live.translating = false;
        live.retryAfter = retryAt;
      } else if (!cue.done) {
        cue.retryAfter = retryAt;
      }
    }
    releaseNearbyHold(session, true);
    scheduleTransientRetry(session, generation);
  }

  function handleSessionFailure(session, generation, failedCues, error) {
    if (!sessionIsActive(session, generation) || error?.name === "AbortError") return;
    for (const cue of failedCues) {
      cue.translating = false;
      cue.failed = true;
    }
    session.error = error;
    releaseNearbyHold(session, true);
    clearTimeout(session.transientRetryTimer);
    session.transientRetryTimer = null;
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
        delete entry.retryAfter;
      });
      (session.segmentWindows || []).forEach((win) => {
        delete win.retryAfter;
      });
      void pumpSubtitleQueue(session);
    }, subtitleRetryDelay(session.retryCount, session.retryBaseMs));
  }

  function extractBatchContext(session, batch) {
    const cues = session?.cues;
    if (!Array.isArray(cues) || !cues.length || !batch.length) {
      return { contextBefore: [], contextAfter: [] };
    }
    let firstIdx = findExactCueIndex(cues, batch[0]);
    if (firstIdx < 0) firstIdx = lowerBoundByStart(cues, batch[0].start);
    let lastIdx = findExactCueIndex(cues, batch[batch.length - 1]);
    if (lastIdx < 0) lastIdx = Math.min(cues.length - 1, firstIdx + batch.length - 1);
    const contextBefore = cues
      .slice(Math.max(0, firstIdx - 2), firstIdx)
      .map((c) => c.text)
      .filter(Boolean);
    const contextAfter = cues
      .slice(lastIdx + 1, lastIdx + 3)
      .map((c) => c.text)
      .filter(Boolean);
    return { contextBefore, contextAfter };
  }

  function applyBatchTranslations(session, batch, cueKeys, translations) {
    const cacheEntries = {};
    let appliedAny = false;
    const liveCues = session.cues || [];
    const now = Date.now();
    batch.forEach((origCue, index) => {
      const translatedText = translations[index];
      if (typeof translatedText !== "string" || !translatedText) return;
      cacheEntries[subtitleCueCacheKey(origCue.text, session.settings, session.sourceLanguage)] = {
        at: now,
        translation: translatedText,
      };
      const liveCue = findLiveCueByIdentity(liveCues, origCue.start, cueKeys[index]);
      if (liveCue) {
        liveCue.translation = translatedText;
        liveCue.done = true;
        liveCue.failed = false;
        liveCue.translating = false;
        delete liveCue.retryAfter;
        appliedAny = true;
      }
    });
    persistSessionCache(session, cacheEntries);
    if (appliedAny) {
      if (session.waitingForNearby && !needsNearbyCaption(session)) {
        releaseNearbyHold(session, true);
      } else {
        clearNonErrorStatus();
        if (typeof renderSubtitles === "function") {
          renderSubtitles(session);
        }
      }
    }
    return appliedAny;
  }

  async function dispatchSingleCueFallback(session, generation, failedCues) {
    for (const cue of failedCues) {
      if (!sessionIsActive(session, generation)) return;
      const cueKey = cueIdentityKey(cue);
      const liveCue = findLiveCueByIdentity(session.cues, cue.start, cueKey);
      if (!liveCue || liveCue.done) {
        cue.translating = false;
        continue;
      }
      liveCue.translating = true;
      const { contextBefore, contextAfter } = extractBatchContext(session, [liveCue]);
      const handle = requestSubtitleTranslation(
        {
          cues: [liveCue.text],
          ...(contextBefore.length ? { contextBefore } : {}),
          ...(contextAfter.length ? { contextAfter } : {}),
        },
        session.settings,
      );
      session.request = handle;
      session.activeRequests.add(handle);
      try {
        const translations = await handle.promise;
        if (!sessionIsActive(session, generation)) return;
        applyBatchTranslations(session, [liveCue], [cueKey], translations);
        session.translatedBatches = (session.translatedBatches || 0) + 1;
        session.retryCount = 0;
      } catch (singleError) {
        if (!sessionIsActive(session, generation) || singleError?.name === "AbortError") return;
        if (isPermanentProviderError(singleError)) {
          handleSessionFailure(session, generation, [liveCue], singleError);
          return;
        }
        markCuesTransientRetry(session, generation, [liveCue]);
      } finally {
        session.activeRequests.delete(handle);
        if (session.request === handle) session.request = null;
        if (!liveCue.done) liveCue.translating = false;
        if (!cue.done) cue.translating = false;
      }
    }
  }

  function dispatchTranslationBatches(session, generation) {
    if (!sessionIsActive(session, generation)) return;
    const curTimeMs = (session.video?.currentTime || 0) * 1000;
    const curRate = Math.min(4, Math.max(1, Number(session.video?.playbackRate) || 1));

    hydrateCachedCues(session, curTimeMs, curRate);

    const translateSet = session.translatePromises;
    while (
      sessionIsActive(session, generation) &&
      session.translatePromises === translateSet &&
      translateSet.size < MAX_CONCURRENT_TRANSLATE_BATCHES
    ) {
      const batch = nextTranslationBatch(session, curTimeMs, curRate);
      if (!batch.length) break;

      const cueKeys = batch.map((c) => cueIdentityKey(c));
      const { contextBefore, contextAfter } = extractBatchContext(session, batch);
      for (const cue of batch) cue.translating = true;
      const handle = requestSubtitleTranslation(
        {
          cues: batch.map((c) => c.text),
          ...(contextBefore.length ? { contextBefore } : {}),
          ...(contextAfter.length ? { contextAfter } : {}),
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
          applyBatchTranslations(session, batch, cueKeys, translations);
          session.translatedBatches = (session.translatedBatches || 0) + 1;
          session.retryCount = 0;
        } catch (error) {
          if (!sessionIsActive(session, generation) || error?.name === "AbortError") return;
          if (isPermanentProviderError(error)) {
            handleSessionFailure(session, generation, batch, error);
            return;
          }
          const partial = Array.isArray(error?.partialTranslations) ? error.partialTranslations : null;
          let failedOnly = batch;
          if (partial && partial.length === batch.length) {
            applyBatchTranslations(session, batch, cueKeys, partial);
            failedOnly = [];
            batch.forEach((cue, idx) => {
              if (!(typeof partial[idx] === "string" && partial[idx])) {
                failedOnly.push(cue);
              }
            });
            if (!failedOnly.length) return;
          }
          if (error?.code === "TRANSLATION_RESPONSE_ERROR" && batch.length > 1) {
            await dispatchSingleCueFallback(session, generation, failedOnly);
            return;
          }
          markCuesTransientRetry(session, generation, failedOnly);
        } finally {
          taskSettled = true;
          session.activeRequests.delete(handle);
          if (session.request === handle) session.request = null;
          const liveCues = session.cues || [];
          batch.forEach((cue, idx) => {
            if (!cue.done) cue.translating = false;
            const live = findLiveCueByIdentity(liveCues, cue.start, cueKeys[idx]);
            if (live && !live.done) live.translating = false;
          });
          if (task && session.translatePromises === translateSet) {
            translateSet.delete(task);
          }
          syncSessionRunning(session);
          if (sessionIsActive(session, generation)) {
            dispatchTranslationBatches(session, generation);
          }
        }
      })();

      if (!taskSettled && session.translatePromises === translateSet) {
        translateSet.add(task);
        syncSessionRunning(session);
      }
    }

    if (
      (!session.segmentPromises || session.segmentPromises.size === 0) &&
      session.translatePromises.size === 0 &&
      !session.error
    ) {
      clearNonErrorStatus();
    }
  }

  function hydrateWindowFromCaches(session, win, segKey, winKey) {
    const chunk = win.fragments;
    if (!session.cacheSnapshot || typeof session.cacheSnapshot !== "object") {
      session.cacheSnapshot = typeof loadCache === "function" ? loadCache() : {};
    }
    const cacheSnapshot = session.cacheSnapshot;
    const cachedSeg = SEGMENTATION_MEM_CACHE.get(segKey);
    const cachedWin = winKey ? cacheSnapshot[winKey] : null;

    // 1. Persistent zero-source-text window cache hit (instant across page reloads).
    if (Array.isArray(cachedWin?.cues) && cachedWin.cues.length) {
      if (
        Array.isArray(cachedSeg) &&
        cachedSeg.length === cachedWin.cues.length &&
        cachedSeg.every((c, idx) => c.start === cachedWin.cues[idx].s && c.end === cachedWin.cues[idx].e)
      ) {
        return {
          cues: cachedSeg.map((c, idx) => ({
            ...c,
            translation: cachedWin.cues[idx].tr,
            done: true,
            failed: false,
          })),
          allTranslated: true,
        };
      }
      if (typeof reconstructWindowCuesFromTimestamps === "function") {
        const reconstructed = reconstructWindowCuesFromTimestamps(chunk, cachedWin.cues);
        if (reconstructed.length) {
          return { cues: reconstructed, allTranslated: true };
        }
      }
    }

    // 2. Session memory segmentation cache hit (reused when targetLanguage changes mid-session).
    if (Array.isArray(cachedSeg) && cachedSeg.length) {
      let allTranslated = true;
      const hydrated = cachedSeg.map((c) => {
        const cueKey = subtitleCueCacheKey(c.text, session.settings, session.sourceLanguage);
        const cachedCue = cacheSnapshot[cueKey];
        if (typeof cachedCue?.translation === "string" && cachedCue.translation) {
          return { ...c, translation: cachedCue.translation, done: true, failed: false };
        }
        allTranslated = false;
        return { ...c, done: false, failed: false };
      });
      return { cues: hydrated, allTranslated };
    }

    return null;
  }

  function dispatchSegmentWindows(session, generation) {
    if (
      !sessionIsActive(session, generation) ||
      !session.preferences?.smart ||
      !sessionNeedsSegmentation(session)
    ) {
      return;
    }

    const maxConcurrent =
      typeof MAX_CONCURRENT_SEGMENT_WINDOWS === "number" ? MAX_CONCURRENT_SEGMENT_WINDOWS : 2;
    const segmentSet = session.segmentPromises;
    const inFlight = session.inFlightWindows;

    while (
      sessionIsActive(session, generation) &&
      session.segmentPromises === segmentSet &&
      segmentSet.size < maxConcurrent
    ) {
      const curTimeMs = (session.video?.currentTime || 0) * 1000;
      const curRate = Math.min(4, Math.max(1, Number(session.video?.playbackRate) || 1));
      const win = findNextSegmentationWindow(session, curTimeMs, curRate, SEGMENT_LOOKAHEAD_MS);
      if (!win || !win.fragments.length) break;

      const chunk = win.fragments;
      const segKey = segmentationCacheKey(chunk, session.sourceLanguage, session.settings);
      const winKey =
        typeof windowTranslationCacheKey === "function"
          ? windowTranslationCacheKey(chunk, session.sourceLanguage, session.settings)
          : "";
      const cachedHit = hydrateWindowFromCaches(session, win, segKey, winKey);
      if (cachedHit) {
        session.segmentedWindows.add(win.index);
        chunk.forEach((f) => session.segmentedStarts.add(f.start));
        spliceSegmentedCues(session, win.start, win.end, cachedHit.cues, win.index);
        if (cachedHit.allTranslated) {
          if (session.waitingForNearby && !needsNearbyCaption(session)) {
            releaseNearbyHold(session, true);
          } else {
            clearNonErrorStatus();
          }
        }
        if (typeof renderSubtitles === "function") renderSubtitles(session);
        if (!cachedHit.allTranslated) dispatchTranslationBatches(session, generation);
        continue;
      }

      const raw = session.rawFragments || [];
      const contextBefore = raw.slice(Math.max(0, win.startIdx - 4), win.startIdx);
      const contextAfter = raw.slice(win.endIdx + 1, win.endIdx + 7);

      inFlight.add(win.index);
      const handle = requestAiSegmentAndTranslate(chunk, session.sourceLanguage, session.settings, {
        contextBefore,
        contextAfter,
      });
      session.request = handle;
      session.activeRequests.add(handle);

      let taskSettled = false;
      let task = null;
      task = (async () => {
        try {
          const segmented = await handle.promise;
          if (!sessionIsActive(session, generation)) return;
          setMemSegmentedWindow(
            segKey,
            segmented.map((c) => ({
              start: c.start,
              end: c.end,
              text: c.text,
              ...(c.speakerChange ? { speakerChange: true } : {}),
            })),
          );
          const now = Date.now();
          const cacheEntries = {};
          if (winKey) {
            cacheEntries[winKey] = {
              at: now,
              cues: segmented.map((c) => ({ s: c.start, e: c.end, tr: c.translation || "" })),
            };
          }
          for (const cue of segmented) {
            if (typeof cue.translation === "string" && cue.translation) {
              cacheEntries[subtitleCueCacheKey(cue.text, session.settings, session.sourceLanguage)] = {
                at: now,
                translation: cue.translation,
              };
            }
          }
          persistSessionCache(session, cacheEntries);
          session.segmentedWindows.add(win.index);
          chunk.forEach((f) => session.segmentedStarts.add(f.start));
          spliceSegmentedCues(session, win.start, win.end, segmented, win.index);
          session.translatedBatches = (session.translatedBatches || 0) + 1;
          session.retryCount = 0;
          if (session.waitingForNearby && !needsNearbyCaption(session)) {
            releaseNearbyHold(session, true);
          } else {
            clearNonErrorStatus();
            if (typeof renderSubtitles === "function") renderSubtitles(session);
          }
        } catch (error) {
          if (!sessionIsActive(session, generation) || error?.name === "AbortError") return;
          if (error?.code === "TRANSLATION_RESPONSE_ERROR") {
            // Graceful per-window fallback to local baseline + 1-to-1 two-stage batch translation.
            session.failedSegmentWindows.add(win.index);
            chunk.forEach((f) => session.failedSegmentStarts.add(f.start));
            const fallback = optimizeSubtitles(chunk, session.sourceLanguage);
            spliceSegmentedCues(session, win.start, win.end, fallback, win.index);
            if (typeof renderSubtitles === "function") renderSubtitles(session);
            dispatchTranslationBatches(session, generation);
            return;
          }
          if (isPermanentProviderError(error)) {
            handleSessionFailure(session, generation, [], error);
            return;
          }
          const retryMs =
            typeof TRANSIENT_CUE_RETRY_MS === "number" ? TRANSIENT_CUE_RETRY_MS : 10000;
          win.retryAfter = Date.now() + retryMs;
          releaseNearbyHold(session, true);
          scheduleTransientRetry(session, generation);
        } finally {
          taskSettled = true;
          session.activeRequests.delete(handle);
          if (session.request === handle) session.request = null;
          if (session.inFlightWindows === inFlight) inFlight.delete(win.index);
          if (task && session.segmentPromises === segmentSet) segmentSet.delete(task);
          syncSessionRunning(session);
          if (sessionIsActive(session, generation)) {
            dispatchSegmentWindows(session, generation);
            dispatchTranslationBatches(session, generation);
          }
        }
      })();

      if (!taskSettled && session.segmentPromises === segmentSet) {
        segmentSet.add(task);
        syncSessionRunning(session);
      }
    }

    if (
      session.segmentPromises.size === 0 &&
      session.translatePromises.size === 0 &&
      !session.error
    ) {
      clearNonErrorStatus();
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
      return;
    }

    session.segmentedWindows ||= new Set();
    session.failedSegmentWindows ||= new Set();
    session.segmentedStarts ||= new Set();
    session.failedSegmentStarts ||= new Set();
    session.segmentPromises ||= new Set();
    session.inFlightWindows ||= new Set();
    session.translatePromises ||= new Set();
    session.activeRequests ||= new Set();
    if (sessionNeedsSegmentation(session) && !Array.isArray(session.segmentWindows)) {
      session.segmentWindows = buildSegmentWindows(session.rawFragments || []);
    }

    const generation = session.generation;
    dispatchSegmentWindows(session, generation);
    dispatchTranslationBatches(session, generation);
    if (session.pendingNearbyHold) {
      session.pendingNearbyHold = false;
      holdPlaybackForNearby(session);
    }

    while (session.segmentPromises.size > 0 || session.translatePromises.size > 0) {
      const pending = [...session.segmentPromises, ...session.translatePromises].filter(Boolean);
      if (!pending.length) break;
      await Promise.allSettled(pending);
    }
    syncSessionRunning(session);
  }

  function stopYoutubeSubtitles(message = "") {
    subtitleIntent++;
    const session = subtitleSession;
    if (session) {
      subtitleSession = null;
      clearTimeout(session.renderTimer);
      clearTimeout(session.waitTimer);
      session.waitingForNearby = false;
      session.displayedCue = null;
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
      subtitleView.syncModeButtons?.();
      subtitleView.captions.hidden = true;
      subtitleView.source.textContent = subtitleView.translation.textContent = "";
      delete subtitleView.translation.dataset.pending;
      delete subtitleView.translation.dataset.resolved;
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
    view.syncModeButtons?.();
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
        segmentWindows: [],
        listeners: [],
        segmentedWindows: new Set(),
        failedSegmentWindows: new Set(),
        segmentedStarts: new Set(),
        failedSegmentStarts: new Set(),
        segmentPromises: new Set(),
        inFlightWindows: new Set(),
        translatePromises: new Set(),
        activeRequests: new Set(),
        generation: 0,
        running: false,
        request: null,
        error: null,
        seekTimer: null,
        waitTimer: null,
        transientRetryTimer: null,
        waitingForNearby: false,
        pendingNearbyHold: false,
        wasPlayingBeforeSeek: false,
        displayedCue: null,
        lastRenderedCueStart: null,
        cacheSnapshot: null,
        translatedBatches: 0,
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
      session.cacheSnapshot = typeof loadCache === "function" ? loadCache() : {};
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
        session.wasPlayingBeforeSeek = session.video.paused === false || Boolean(session.waitingForNearby);
        releaseNearbyHold(session, false);
        cancelSubtitleRequest(session);
        session.displayedCue = null;
        if (session.error) {
          session.error = null;
          (session.cues || []).forEach((cue) => {
            cue.failed = false;
            delete cue.retryAfter;
          });
          (session.segmentWindows || []).forEach((win) => {
            delete win.retryAfter;
          });
          setSubtitleStatus("");
        }
        renderSubtitles(session);
        session.seekTimer = setTimeout(() => {
          session.seekTimer = null;
          if (session === subtitleSession && !session.controller.signal.aborted) {
            const shouldResume = Boolean(session.wasPlayingBeforeSeek);
            session.wasPlayingBeforeSeek = false;
            if (shouldResume && session.video.paused && !session.video.ended) {
              // Scrubbed while previously held: re-enter hold if still uncached, else resume immediately.
              session.waitingForNearby = true;
              void pumpSubtitleQueue(session);
              if (!needsNearbyCaption(session)) {
                releaseNearbyHold(session, true);
              } else {
                const maxWaitMs = typeof WAIT_FOR_NEARBY_MAX_MS === "number" ? WAIT_FOR_NEARBY_MAX_MS : 8000;
                const gen = session.generation;
                session.waitTimer = setTimeout(() => {
                  session.waitTimer = null;
                  if (session === subtitleSession && gen === session.generation) {
                    releaseNearbyHold(session, true);
                  }
                }, maxWaitMs);
                renderSubtitles(session);
              }
            } else {
              session.pendingNearbyHold = shouldResume;
              void pumpSubtitleQueue(session);
            }
          }
        }, SEEK_SETTLE_MS);
      });
      listen("seeked", () => {
        renderSubtitles(session);
        if (!session.seekTimer) void pumpSubtitleQueue(session);
      });
      listen("timeupdate", () => { renderSubtitles(session); void pumpSubtitleQueue(session); });
      listen("play", () => {
        if (session.waitingForNearby) releaseNearbyHold(session, false);
        renderSubtitles(session);
        void pumpSubtitleQueue(session);
      });
      listen("pause", () => { clearTimeout(session.renderTimer); renderSubtitles(session); });
      listen("ratechange", () => { renderSubtitles(session); void pumpSubtitleQueue(session); });
      session.player.classList.add(`${SCRIPT_PREFIX}__active`);
      view.toggle.textContent = "Stop CC";
      view.syncModeButtons?.();
      renderSubtitles(session);
      if (session.nativeBilingual) {
        setSubtitleStatus("");
      } else {
        session.pendingNearbyHold = true;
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
    const active = Boolean(subtitleSession || subtitleView?.toggle?.getAttribute("aria-pressed") === "true");
    if (subtitleView) {
      subtitleView.preferences.enabled = !active;
      GM_setValue(PREFERENCES_KEY, subtitleView.preferences);
      subtitleView.syncModeButtons?.();
    }
    if (active) stopYoutubeSubtitles();
    else void startYoutubeSubtitles(false);
  }

  function restartYoutubeSubtitles(auto = subtitleSession?.auto ?? true) {
    stopYoutubeSubtitles();
    void startYoutubeSubtitles(auto);
  }

  function resegmentYoutubeSubtitles() {
    const session = subtitleSession;
    if (!session) return;
    if (session.nativeBilingual || !session.rawFragments) {
      if (!session.nativeBilingual) restartYoutubeSubtitles();
      return;
    }
    releaseNearbyHold(session, false);
    cancelSubtitleRequest(session);
    session.error = null;
    session.segmentPromises = new Set();
    session.inFlightWindows = new Set();
    session.translatePromises = new Set();
    session.segmentedWindows = new Set();
    session.failedSegmentWindows = new Set();
    session.segmentedStarts = new Set();
    session.failedSegmentStarts = new Set();
    session.displayedCue = null;
    session.segmentWindows = sessionNeedsSegmentation(session)
      ? buildSegmentWindows(session.rawFragments)
      : [];
    session.cues = buildYoutubeCues(session);
    syncSessionRunning(session);
    renderSubtitles(session);
    setSubtitleStatus("Translating nearby captions…");
    void pumpSubtitleQueue(session);
  }

  function retryYoutubeSubtitles() {
    if (!subtitleSession?.cues?.length) { void startYoutubeSubtitles(); return; }
    clearTimeout(subtitleSession.retryTimer);
    subtitleSession.retryTimer = null;
    clearTimeout(subtitleSession.transientRetryTimer);
    subtitleSession.transientRetryTimer = null;
    subtitleSession.retryCount = 0;
    subtitleSession.error = null;
    subtitleSession.failedSegmentWindows = new Set();
    subtitleSession.failedSegmentStarts = new Set();
    subtitleSession.cues.forEach((entry) => {
      entry.failed = false;
      entry.translating = false;
      delete entry.retryAfter;
    });
    (subtitleSession.segmentWindows || []).forEach((win) => {
      delete win.retryAfter;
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
