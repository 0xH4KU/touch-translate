  const VIDEO_SUMMARY_MEM = new Map();
  const PENDING_VIDEO_SUMMARIES = new Map();

  const SUBTITLE_PAUSE_WORDS = new Set([
    "actually", "also", "although", "and", "anyway", "as", "basically",
    "because", "but", "eventually", "frankly", "honestly", "hopefully",
    "however", "if", "instead", "just", "like", "literally", "maybe",
    "meanwhile", "nevertheless", "nonetheless", "now", "okay", "or",
    "otherwise", "perhaps", "personally", "probably", "right", "since",
    "so", "suddenly", "then", "therefore", "though", "thus", "unless",
    "until", "well", "while",
  ]);
  const SUBTITLE_SIGN_RE = /^[[(♪]|^-\s|^>>/;
  const SUBTITLE_END_RE = /[.!?。！？…；;؟۔]["'’”)]?$/u;
  const NOISE_ONLY_RE =
    /^\[(?:music|applause|laughter|cheering|sighs?|groans?|silence|inaudible|音樂|音楽|拍手|笑声|笑聲)\]$|^[♪♫\s]+$/i;

  function joinCaptionText(fragments) {
    return fragments.reduce((text, fragment) => {
      const next = fragment.text;
      const noSpace =
        !text ||
        /^[,.!?;:，。！？；：、…)'’\]}]/u.test(next) ||
        (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u.test(text) &&
          /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(next));
      return text + (noSpace ? "" : " ") + next;
    }, "");
  }

  function normalizeCaptionText(value, automatic = true) {
    const cleaned = String(value || "")
      .replace(/\u200B/g, "")
      .replace(/^>>\s*/gm, "")
      .replace(/>>/g, " ");
    if (automatic) return normalizeText(cleaned);
    return cleaned
      .replace(/\r\n?/g, "\n")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{2,}/g, "\n")
      .trim();
  }

  function isCjkSubtitleLanguage(language = "", sampleText = "") {
    if (/^(?:zh|ja|ko|yue|wuu|nan|cmn)(?:$|[-_])/i.test(String(language || "").trim())) {
      return true;
    }
    if (!language && sampleText) {
      return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
        sampleText,
      );
    }
    return false;
  }

  function subtitleTextLength(text, isCJK) {
    const value = String(text || "").trim();
    if (!value) return 0;
    return isCJK
      ? value.replace(/\s+/g, "").length
      : value.split(/\s+/).filter(Boolean).length;
  }

  function detectYoutubeCaptionFormat(events) {
    if (!Array.isArray(events) || !events.length) return "standard";
    if (events.length >= 50) {
      let shortPos = 0;
      for (const ev of events) {
        if (ev.wpWinPosId !== undefined && (ev.dDurationMs ?? 0) <= 100) {
          shortPos += 1;
        }
      }
      if (shortPos / events.length >= 0.5) return "animated";
    }
    const posTracks = new Map();
    const byTime = new Map();
    for (const ev of events) {
      if (ev.wpWinPosId === undefined) continue;
      let set = byTime.get(ev.tStartMs);
      if (!set) {
        set = new Set();
        byTime.set(ev.tStartMs, set);
      }
      set.add(ev.wpWinPosId);
      if (set.size > 1) return "karaoke";
      let list = posTracks.get(ev.wpWinPosId);
      if (!list) {
        list = [];
        posTracks.set(ev.wpWinPosId, list);
      }
      list.push(ev);
    }
    for (const list of posTracks.values()) {
      if (list.length < 4) continue;
      let matches = 0;
      let prevNorm = "";
      let prevAt = 0;
      for (const ev of list) {
        const raw = (ev.segs || []).map((s) => s.utf8 || "").join("");
        const norm = raw.replace(/[\u200B/]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
        if (!norm) continue;
        const markers = raw.includes("/") || raw.includes("\u200B");
        if (
          markers &&
          prevNorm &&
          ev.tStartMs - prevAt <= 400 &&
          (norm === prevNorm || norm.startsWith(prevNorm) || prevNorm.startsWith(norm))
        ) {
          matches += 1;
          if (matches >= 3) return "karaoke-stylized";
        }
        prevNorm = norm;
        prevAt = ev.tStartMs;
      }
    }
    if (events.some((ev) => ev.wWinId !== undefined && ev.aAppend === 1)) {
      return "scrolling-asr";
    }
    return "standard";
  }

  function parseAnimatedOrKaraokeEvents(events, format) {
    const posIds = new Set();
    for (const ev of events) {
      if (ev.wpWinPosId !== undefined) posIds.add(ev.wpWinPosId);
    }
    const mainPosId = posIds.has(3) ? 3 : posIds.size ? Math.max(...posIds) : undefined;
    const rawCues = [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (mainPosId !== undefined && ev.wpWinPosId !== mainPosId) continue;
      if (!Array.isArray(ev?.segs) || !Number.isFinite(ev.tStartMs) || ev.tStartMs < 0) continue;
      const raw = ev.segs.map((s) => s.utf8 || "").join("");
      const text = normalizeCaptionText(
        format === "karaoke-stylized" ? raw.replace(/\//g, "") : raw,
        true,
      );
      if (!text || NOISE_ONLY_RE.test(text)) continue;
      const duration = ev.dDurationMs ?? (events[i + 1] ? events[i + 1].tStartMs - ev.tStartMs : 2000);
      if (!Number.isFinite(duration) || duration <= 0) continue;
      const prev = rawCues.at(-1);
      if (prev && prev.end > ev.tStartMs) prev.end = ev.tStartMs;
      rawCues.push({ start: ev.tStartMs, end: ev.tStartMs + duration, text });
    }
    const merged = [];
    for (const cue of rawCues) {
      const prev = merged.at(-1);
      if (
        prev &&
        (prev.text === cue.text ||
          (format === "animated" &&
            cue.start - prev.end <= 150 &&
            (cue.text.startsWith(prev.text) || prev.text.startsWith(cue.text))))
      ) {
        prev.text = cue.text.length >= prev.text.length ? cue.text : prev.text;
        prev.end = Math.max(prev.end, cue.end);
      } else {
        merged.push({ ...cue });
      }
    }
    return merged.filter((c) => c.end > c.start);
  }

  function parseYoutubeCaptionTrack(text, automatic = true, language = "") {
    if (typeof text !== "string" || text.length > CAPTION_MAX_BYTES) {
      throw new Error("YouTube captions are too large or invalid.");
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("YouTube returned no usable captions. Start playback, turn on CC, and try again.");
    }
    if (!Array.isArray(data?.events) || data.events.length > 100000) {
      throw new Error("Invalid YouTube caption events.");
    }

    const format = detectYoutubeCaptionFormat(data.events);
    if (format === "animated" || format === "karaoke" || format === "karaoke-stylized") {
      const special = parseAnimatedOrKaraokeEvents(data.events, format);
      if (special.length) {
        return {
          fragments: special,
          format,
          preSegmented: format === "animated",
        };
      }
    }

    const useAsrOffsets = automatic || format === "scrolling-asr";
    const fragments = [];
    const seen = new Map();
    for (let eventIndex = 0; eventIndex < data.events.length; eventIndex++) {
      const event = data.events[eventIndex];
      if (event?.aAppend === 1 && fragments.length && Number.isFinite(event.tStartMs)) {
        const last = fragments.at(-1);
        const appendEnd = event.tStartMs + (event.dDurationMs || 0);
        if (appendEnd > last.start && appendEnd < last.end) last.end = appendEnd;
        continue;
      }
      if (!Array.isArray(event?.segs) || !event.segs.some((seg) => typeof seg?.utf8 === "string" && seg.utf8.trim())) {
        continue;
      }
      if (!Number.isFinite(event.tStartMs) || event.tStartMs < 0) continue;
      const nextEvent = data.events[eventIndex + 1];
      const durationMs =
        event.dDurationMs === undefined
          ? Number.isFinite(nextEvent?.tStartMs) && nextEvent.tStartMs > event.tStartMs
            ? Math.min(5000, nextEvent.tStartMs - event.tStartMs)
            : 0
          : event.dDurationMs;
      if (!Number.isFinite(durationMs) || durationMs <= 0) continue;

      const pieces = [];
      for (const seg of event.segs) {
        if (typeof seg?.utf8 !== "string" || !seg.utf8.trim()) continue;
        const offset = useAsrOffsets ? seg.tOffsetMs ?? 0 : 0;
        if (!Number.isFinite(offset) || offset < 0 || offset >= durationMs) continue;
        const last = pieces.at(-1);
        if (last && offset <= last.offset) last.text += seg.utf8;
        else pieces.push({ offset, text: seg.utf8 });
      }
      pieces.forEach((piece, index) => {
        const content = normalizeCaptionText(piece.text, useAsrOffsets);
        if (!content || NOISE_ONLY_RE.test(content)) return;
        const start = event.tStartMs + piece.offset;
        let end;
        if (useAsrOffsets && index === pieces.length - 1) {
          // ASR dDurationMs reflects display lifetime and would otherwise swallow inter-event pauses.
          const remaining = durationMs - piece.offset;
          const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
            content,
          );
          const cap =
            pieces.length > 1
              ? Math.min(
                  1200,
                  Math.max(
                    450,
                    Math.round((piece.offset / index) * 2),
                    content.length * (cjk ? 180 : 80),
                  ),
                )
              : !/\s/.test(content)
                ? Math.max(1500, content.length * (cjk ? 220 : 90))
                : remaining;
          end = start + Math.min(remaining, cap);
        } else {
          end = event.tStartMs + (pieces[index + 1]?.offset ?? durationMs);
        }
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
        const key = `${start}\u0000${content}`;
        if (seen.has(key)) {
          seen.get(key).end = Math.max(seen.get(key).end, end);
          return;
        }
        const fragment = { start, end, text: content };
        seen.set(key, fragment);
        fragments.push(fragment);
        if (fragments.length > CAPTION_MAX_FRAGMENTS) {
          throw new Error("This caption track has too many fragments.");
        }
      });
    }

    fragments.sort((a, b) => a.start - b.start);
    const combined = [];
    for (const fragment of fragments) {
      const last = combined.at(-1);
      if (last?.start === fragment.start) {
        if (fragment.text.startsWith(last.text)) last.text = fragment.text;
        else if (!last.text.startsWith(fragment.text)) {
          last.text = joinCaptionText([last, fragment]);
        }
        last.end = Math.max(last.end, fragment.end);
      } else {
        combined.push({ ...fragment });
      }
    }
    combined.forEach((fragment, index) => {
      const next = combined[index + 1];
      if (next && fragment.end > next.start) fragment.end = next.start;
    });
    const valid = combined.filter((fragment) => fragment.end > fragment.start);
    if (!valid.length) throw new Error("This video has no usable captions.");
    void language;
    return {
      fragments: valid,
      format,
      preSegmented: false,
    };
  }

  function parseYoutubeCaptions(text, automatic = true, language = "") {
    return parseYoutubeCaptionTrack(text, automatic, language).fragments;
  }

  function runSubtitleGroupingPass(fragments, isCJK, usePause) {
    const result = [];
    const maxLength = isCJK ? MAX_CUE_CHARS_CJK : MAX_CUE_WORDS;
    let buffer = [];
    let bufferLen = 0;

    const flush = () => {
      if (!buffer.length) return;
      result.push({
        start: buffer[0].start,
        end: buffer.at(-1).end,
        text: joinCaptionText(buffer),
      });
      buffer = [];
      bufferLen = 0;
    };

    for (const frag of fragments) {
      const text = String(frag?.text || "").trim();
      if (!text) continue;
      const fragLen = subtitleTextLength(text, isCJK);
      const prev = buffer.at(-1);
      if (prev) {
        const isEnd = SUBTITLE_END_RE.test(prev.text);
        const isTimeout = frag.start - prev.end > PAUSE_TIMEOUT_MS;
        const exceeds = bufferLen + fragLen > maxLength;
        const startsSign = SUBTITLE_SIGN_RE.test(text);
        const firstWord = text.toLowerCase().split(/\s+/)[0] || "";
        const pauseSplit = usePause && SUBTITLE_PAUSE_WORDS.has(firstWord) && buffer.length > 1;
        if (isEnd || isTimeout || exceeds || startsSign || pauseSplit) {
          flush();
        }
      }
      buffer.push({ start: frag.start, end: frag.end, text });
      bufferLen += fragLen;
    }
    flush();
    return result;
  }

  function rebalanceSubtitles(cues, isCJK) {
    if (cues.length <= 1) return cues;
    const minLen = isCJK ? TARGET_MIN_CJK : TARGET_MIN_WORDS;
    const maxLen = isCJK ? TARGET_MAX_CJK : TARGET_MAX_WORDS;
    const keepBoundary = (left, right) => {
      if (right.start - left.end > PAUSE_TIMEOUT_MS) return true;
      if (SUBTITLE_SIGN_RE.test(right.text)) return true;
      const eitherBrief =
        left.end - left.start < MIN_STANDALONE_CUE_MS ||
        right.end - right.start < MIN_STANDALONE_CUE_MS;
      if (/[.!?。！？…]["'’”)]?$/u.test(left.text) && !eitherBrief) return true;
      return false;
    };

    const forward = [];
    for (let i = 0; i < cues.length; i++) {
      let current = { ...cues[i] };
      let currentLen = subtitleTextLength(current.text, isCJK);
      while (
        (currentLen < minLen || current.end - current.start < MIN_STANDALONE_CUE_MS) &&
        i + 1 < cues.length
      ) {
        const next = cues[i + 1];
        const nextLen = subtitleTextLength(next.text, isCJK);
        const combinedLen = currentLen + nextLen;
        if (keepBoundary(current, next)) break;
        if (combinedLen > maxLen && current.end - current.start >= MIN_STANDALONE_CUE_MS) break;
        current = {
          start: current.start,
          end: next.end,
          text: joinCaptionText([current, next]),
        };
        currentLen = combinedLen;
        i += 1;
      }
      forward.push(current);
    }

    for (let i = forward.length - 1; i > 0; i--) {
      const current = forward[i];
      const currentLen = subtitleTextLength(current.text, isCJK);
      const isBrief = current.end - current.start < MIN_STANDALONE_CUE_MS;
      if (currentLen >= minLen && !isBrief) continue;
      const previous = forward[i - 1];
      const prevLen = subtitleTextLength(previous.text, isCJK);
      if (keepBoundary(previous, current)) continue;
      if (prevLen + currentLen > maxLen && !isBrief) continue;
      forward[i - 1] = {
        start: previous.start,
        end: current.end,
        text: joinCaptionText([previous, current]),
      };
      forward.splice(i, 1);
    }
    return forward;
  }

  function optimizeSubtitles(fragments, language = "") {
    if (!Array.isArray(fragments) || !fragments.length) return [];
    const sample = fragments.slice(0, 10).map((f) => f.text).join(" ");
    const isCJK = isCjkSubtitleLanguage(language, sample);
    let result = runSubtitleGroupingPass(fragments, isCJK, false);
    const longCount = result.filter((c) => c.text.length > 250).length;
    if (result.length && longCount / result.length > 0.2) {
      result = runSubtitleGroupingPass(fragments, isCJK, true);
    }
    return rebalanceSubtitles(result, isCJK);
  }

  function buildSegmentationWindows(rawFragments) {
    const windows = [];
    let i = 0;
    while (i < rawFragments.length) {
      const startIdx = i;
      const startMs = rawFragments[startIdx].start;
      let bestSplit = -1;
      let bestScore = -1;
      let j = startIdx;
      while (j < rawFragments.length) {
        const frag = rawFragments[j];
        const spanMs = frag.end - startMs;
        const count = j - startIdx + 1;
        if (j > startIdx && (spanMs > SEGMENT_LOOKAHEAD_MS || count > SEGMENT_MAX_FRAGMENTS)) {
          break;
        }
        if (spanMs >= SEGMENT_MIN_WINDOW_MS || count >= 80) {
          const next = rawFragments[j + 1];
          const gap = next ? next.start - frag.end : 10000;
          let score = 0;
          if (gap >= 800) score += 100;
          else if (gap >= 400) score += 60;
          else if (gap >= 150) score += 20;
          if (/[.!?。！？…]["'’”)]?$/u.test(frag.text)) score += 50;
          else if (/[,;，；、：:]["'’”)]?$/u.test(frag.text)) score += 12;
          if (score >= bestScore) {
            bestScore = score;
            bestSplit = j;
          }
        }
        j += 1;
      }
      const endIdx =
        j >= rawFragments.length
          ? rawFragments.length - 1
          : bestSplit >= startIdx
            ? bestSplit
            : Math.max(startIdx, j - 1);
      const frags = rawFragments.slice(startIdx, endIdx + 1);
      windows.push({
        index: windows.length,
        start: frags[0].start,
        end: frags.at(-1).end,
        fragments: frags,
        done: false,
        failed: false,
      });
      i = endIdx + 1;
    }
    return windows;
  }

  function parseVttCuesFallback(raw) {
    const lines = String(raw || "").replace(/\r\n?/g, "\n").split("\n");
    const cues = [];
    for (let i = 0; i < lines.length; i++) {
      const match = /^(\d+)\s*-->\s*(\d+)$/.exec(lines[i].trim());
      if (!match) continue;
      const s = Number(match[1]);
      const e = Number(match[2]);
      const textLines = [];
      i += 1;
      while (i < lines.length && lines[i].trim() !== "" && !lines[i].includes("-->")) {
        textLines.push(lines[i].trim());
        i += 1;
      }
      i -= 1;
      const t = textLines.join(" ").trim();
      if (t) cues.push({ s, e, t });
    }
    return cues;
  }

  function reconcileSegmentedCues(content, windowFragments, language = "") {
    if (!Array.isArray(windowFragments) || !windowFragments.length) return [];
    const windowStart = windowFragments[0].start;
    const windowEnd = windowFragments.at(-1).end;
    const rawText = String(content || "")
      .trim()
      .replace(/^```(?:json|vtt|webvtt)?\s*/i, "")
      .replace(/\s*```$/, "");
    if (!rawText) throw responseFormatError("The AI segmentation output was empty.", rawText);

    let parsedCues = null;
    try {
      const json = JSON.parse(rawText);
      if (Array.isArray(json?.cues)) parsedCues = json.cues;
      else if (Array.isArray(json)) parsedCues = json;
    } catch {
      const vttCues = parseVttCuesFallback(rawText);
      if (vttCues.length) parsedCues = vttCues;
    }
    if (!Array.isArray(parsedCues) || !parsedCues.length) {
      throw responseFormatError("The AI segmentation response contained no cues.", rawText);
    }

    const sanitized = [];
    for (const item of parsedCues) {
      const text = normalizeText(item?.t ?? item?.text);
      const s = Number(item?.s ?? item?.start);
      const e = Number(item?.e ?? item?.end);
      if (!text || !Number.isFinite(s) || !Number.isFinite(e)) continue;
      const clampedStart = Math.max(windowStart, Math.min(windowEnd - 1, Math.round(s)));
      let clampedEnd = Math.min(windowEnd, Math.max(clampedStart + 100, Math.round(e)));
      if (clampedEnd <= clampedStart) clampedEnd = Math.min(windowEnd, clampedStart + 1000);
      sanitized.push({ start: clampedStart, end: clampedEnd, text });
    }
    if (!sanitized.length) {
      throw responseFormatError("No valid timestamped cues in segmentation output.", rawText);
    }

    // Coverage sanity guard: reject hallucinated/translated text that lost original words
    const sourceNorm = comparableText(windowFragments.map((f) => f.text).join(""));
    const segNorm = comparableText(sanitized.map((c) => c.text).join(""));
    if (
      sourceNorm.length >= 12 &&
      (segNorm.length < sourceNorm.length * 0.45 || segNorm.length > sourceNorm.length * 2.2)
    ) {
      throw responseFormatError("Segmented cues diverged significantly from source length.", rawText);
    }

    sanitized.sort((a, b) => a.start - b.start);
    const nonOverlapping = [];
    for (const cue of sanitized) {
      const prev = nonOverlapping.at(-1);
      if (prev && cue.start < prev.end) {
        if (cue.start > prev.start + 100) {
          prev.end = cue.start;
        } else {
          cue.start = prev.end;
        }
      }
      if (cue.end > cue.start) nonOverlapping.push(cue);
    }

    // Snap boundaries to raw spoken fragments & split/trim across real >1000ms silences
    const snapped = [];
    const snapStart = (ms) => {
      let best = ms;
      let bestDiff = 250;
      for (const f of windowFragments) {
        const diff = Math.abs(f.start - ms);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = f.start;
        }
      }
      return best;
    };
    const snapEnd = (ms) => {
      let best = ms;
      let bestDiff = 250;
      for (const f of windowFragments) {
        const diff = Math.abs(f.end - ms);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = f.end;
        }
      }
      return best;
    };

    for (const cue of nonOverlapping) {
      const s = snapStart(cue.start);
      const e = Math.max(s + 100, snapEnd(cue.end));
      const overlapping = windowFragments.filter(
        (f) => Math.min(f.end, e) - Math.max(f.start, s) > 20,
      );
      if (!overlapping.length) {
        snapped.push({ start: s, end: e, text: cue.text });
        continue;
      }
      // Check if cue accidentally spans a >PAUSE_TIMEOUT_MS silence gap
      let hasLongPause = false;
      for (let k = 1; k < overlapping.length; k++) {
        if (overlapping[k].start - overlapping[k - 1].end > PAUSE_TIMEOUT_MS) {
          hasLongPause = true;
          break;
        }
      }
      if (!hasLongPause) {
        snapped.push({
          start: Math.max(s, overlapping[0].start - 200),
          end: Math.min(e, overlapping.at(-1).end + 200),
          text: cue.text,
        });
      } else {
        // Fallback for the silence-spanning cue: split by underlying raw spoken groups
        const subCues = optimizeSubtitles(overlapping, language);
        snapped.push(...subCues);
      }
    }

    // Re-enforce monotonic non-overlap and run deterministic rebalance/length limits
    snapped.sort((a, b) => a.start - b.start);
    for (let i = 0; i < snapped.length - 1; i++) {
      if (snapped[i].end > snapped[i + 1].start) {
        snapped[i].end = snapped[i + 1].start;
      }
    }
    const valid = snapped.filter((c) => c.end > c.start);
    const sample = valid.slice(0, 10).map((c) => c.text).join(" ");
    const isCJK = isCjkSubtitleLanguage(language, sample);
    // Split any individual cue that still exceeds max reading length cleanly at word/clause boundaries
    const maxLen = isCJK ? MAX_CUE_CHARS_CJK : MAX_CUE_WORDS;
    const bounded = [];
    for (const cue of valid) {
      const len = subtitleTextLength(cue.text, isCJK);
      if (len <= maxLen * 1.35) {
        bounded.push(cue);
        continue;
      }
      const tokens = isCJK ? [...cue.text] : cue.text.split(/\s+/);
      const parts = Math.max(2, Math.ceil(len / maxLen));
      const chunkSize = Math.ceil(tokens.length / parts);
      const dur = cue.end - cue.start;
      for (let p = 0; p < parts; p++) {
        const slice = tokens.slice(p * chunkSize, (p + 1) * chunkSize);
        const pieceText = isCJK ? slice.join("").trim() : slice.join(" ").trim();
        if (!pieceText) continue;
        const pStart = Math.round(cue.start + (dur * p) / parts);
        const pEnd = p === parts - 1 ? cue.end : Math.round(cue.start + (dur * (p + 1)) / parts);
        if (pEnd > pStart) bounded.push({ start: pStart, end: pEnd, text: pieceText });
      }
    }
    return rebalanceSubtitles(bounded, isCJK);
  }

  function requestAiSegmentation(windowFragments, language, settings) {
    const sample = windowFragments.slice(0, 10).map((f) => f.text).join(" ");
    const isCJK = isCjkSubtitleLanguage(language, sample);
    const systemPrompt = [
      "You are a subtitle segmentation expert. Convert word/phrase-level subtitle fragments into natural, readable sentence-based cues in the ORIGINAL language.",
      "Rules (strict priority):",
      `1. Length limit: Keep each cue concise — at most ${MAX_CUE_WORDS} words (or ${MAX_CUE_CHARS_CJK} characters for CJK). Never merge across a silence gap > ${PAUSE_TIMEOUT_MS}ms. Never leave a standalone cue shorter than ${MIN_STANDALONE_CUE_MS}ms unless separated on both sides by > ${PAUSE_TIMEOUT_MS}ms silence; merge brief fragments into their grammatical neighbor when gap <= ${PAUSE_TIMEOUT_MS}ms.`,
      "2. Complete sentences: Group incomplete clauses into complete thoughts within the length limit; split long run-on sentences at natural clause boundaries (commas, conjunctions, pauses).",
      '3. Exact timestamps: For each cue, "s" MUST be the "s" of its first input word and "e" MUST be the "e" of its last input word (never the next cue\'s "s").',
      "4. Punctuation & capitalization: Add natural punctuation (. ? ! ,) and capitalization in the source language.",
      "5. Do NOT translate. Keep the original language and include ALL input fragments in order without omitting anything.",
      'Return JSON: {"cues":[{"s":1000,"e":2500,"t":"Sentence."}]}.',
    ].join(" ");
    const compactInput = JSON.stringify(
      windowFragments.map((f) => ({ s: f.start, e: f.end, t: f.text })),
    );
    const userContent = `Re-segment these ${isCJK ? "CJK " : ""}subtitle fragments (${language || "auto"}):\n${compactInput}`;
    return sendProviderRequest(settings, {
      expectedFormat: '{"cues":[{"s":1000,"e":2500,"t":"..."}]}',
      schemaName: "youtube_segmentation",
      allowGenericSchemaFallback: true,
      systemPrompt,
      userContent,
      geminiParts: [{ text: userContent }],
      parseResponse: (content) => reconcileSegmentedCues(content, windowFragments, language),
      schema: {
        type: "object",
        properties: {
          cues: {
            type: "array",
            items: {
              type: "object",
              properties: {
                s: { type: "integer" },
                e: { type: "integer" },
                t: { type: "string" },
              },
              required: ["s", "e", "t"],
              additionalProperties: false,
            },
          },
        },
        required: ["cues"],
        additionalProperties: false,
      },
    });
  }

  function loadVideoSummaryCache() {
    if (typeof GM_getValue !== "function") return {};
    const saved = GM_getValue(SUMMARY_CACHE_KEY, {});
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  }

  function saveVideoSummaryCache(key, summary) {
    if (typeof GM_setValue !== "function" || !summary) return;
    const cache = loadVideoSummaryCache();
    cache[key] = { summary, at: Date.now() };
    const keys = Object.keys(cache);
    if (keys.length > SUMMARY_CACHE_LIMIT) {
      keys
        .sort((a, b) => (cache[a]?.at || 0) - (cache[b]?.at || 0))
        .slice(0, keys.length - SUMMARY_CACHE_LIMIT)
        .forEach((oldKey) => delete cache[oldKey]);
    }
    GM_setValue(SUMMARY_CACHE_KEY, cache);
  }

  function requestVideoSummary(title, transcript, settings) {
    const excerpt = String(transcript || "").slice(0, VIDEO_SUMMARY_MAX_CHARS).trim();
    const systemPrompt =
      "Summarize the following video transcript in 2-3 concise sentences. Capture the main topic, domain, key proper nouns, and speaker tone to guide subtitle translation. Return JSON {\"summary\":\"...\"}.";
    const userContent = `Video title: ${title || "(untitled)"}\n\nTranscript:\n${excerpt}`;
    return sendProviderRequest(settings, {
      expectedFormat: '{"summary":"..."}',
      schemaName: "youtube_summary",
      allowGenericSchemaFallback: true,
      systemPrompt,
      userContent,
      geminiParts: [{ text: userContent }],
      parseResponse: (raw) => {
        const cleaned = String(raw || "")
          .trim()
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/, "");
        if (!cleaned) return "";
        try {
          return normalizeText(JSON.parse(cleaned)?.summary || "");
        } catch {
          return normalizeText(cleaned);
        }
      },
      schema: {
        type: "object",
        properties: { summary: { type: "string" } },
        required: ["summary"],
        additionalProperties: false,
      },
    });
  }

  async function getOrCreateVideoSummary(title, rawFragments, settings, signal) {
    const transcript = joinCaptionText(rawFragments || []).slice(0, VIDEO_SUMMARY_MAX_CHARS).trim();
    if (transcript.length < 100) return "";
    const cacheKey = translationCacheKey(`${title || ""}\u0000${transcript}`, settings, "yt-summary-v1");
    if (VIDEO_SUMMARY_MEM.has(cacheKey)) return VIDEO_SUMMARY_MEM.get(cacheKey);
    const stored = loadVideoSummaryCache()[cacheKey];
    if (typeof stored?.summary === "string" && stored.summary) {
      VIDEO_SUMMARY_MEM.set(cacheKey, stored.summary);
      return stored.summary;
    }
    let pending = PENDING_VIDEO_SUMMARIES.get(cacheKey);
    if (!pending) {
      const req = requestVideoSummary(title, transcript, settings);
      pending = req.promise
        .then((summary) => {
          if (summary) {
            VIDEO_SUMMARY_MEM.set(cacheKey, summary);
            saveVideoSummaryCache(cacheKey, summary);
          }
          return summary || "";
        })
        .catch((error) => {
          if (error?.name === "AbortError") throw error;
          return "";
        })
        .finally(() => {
          PENDING_VIDEO_SUMMARIES.delete(cacheKey);
        });
      PENDING_VIDEO_SUMMARIES.set(cacheKey, pending);
      if (signal) signal.addEventListener("abort", () => req.abort(), { once: true });
    }
    return pending;
  }

  function parseSubtitleTranslations(content, expectedLength) {
    const raw = String(content || "")
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    if (!raw) throw responseFormatError("The subtitle translation output was empty.", raw);
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw responseFormatError(`JSON error: ${error.message}`, raw);
    }
    const translations = Array.isArray(parsed) ? parsed : parsed?.translations;
    if (!Array.isArray(translations)) {
      throw responseFormatError('The response is missing a "translations" array.', raw);
    }
    if (translations.length !== expectedLength) {
      throw responseFormatError(
        `Expected ${expectedLength} subtitle translations, received ${translations.length}.`,
        raw,
      );
    }
    const normalized = translations.map((item) =>
      typeof item === "string" ? normalizeCaptionText(item, false) : "",
    );
    const invalid = [];
    normalized.forEach((item, index) => {
      if (!item) invalid.push(index);
    });
    if (invalid.length) {
      const error = responseFormatError(
        `Subtitle translation ${invalid[0] + 1} is empty or invalid.`,
        raw,
      );
      if (invalid.length < normalized.length) {
        error.partialTranslations = normalized.map((item, idx) =>
          invalid.includes(idx) ? null : item,
        );
      }
      throw error;
    }
    return normalized;
  }

  function subtitleCueCacheKey(text, settings, contextKey = "") {
    return translationCacheKey(
      contextKey ? `${contextKey}\u0000${text}` : text,
      settings,
      "youtube-cue-v3",
    );
  }

  function segmentationCacheKey(windowFragments, language, settings) {
    const payload = JSON.stringify(
      windowFragments.map((f) => [f.start, f.end, f.text]),
    );
    return translationCacheKey(
      `${language || ""}\u0000${payload}`,
      settings,
      "youtube-seg-v1",
    );
  }

  function requestSubtitleTranslation(input, settings) {
    const cues = Array.isArray(input)
      ? input.map((item) => (typeof item === "string" ? item : item?.text || ""))
      : (input?.cues || []).map((item) => (typeof item === "string" ? item : item?.text || ""));
    const contextBefore = (!Array.isArray(input) && input?.contextBefore) || [];
    const contextAfter = (!Array.isArray(input) && input?.contextAfter) || [];
    const smartContext = Boolean(!Array.isArray(input) && input?.smartContext);
    const videoTitle = smartContext ? input?.videoTitle || "" : "";
    const videoSummary = smartContext ? input?.videoSummary || "" : "";

    const systemParts = [
      translationRulesFor(settings.targetLanguage),
      `Translate each cue in "cues" into natural, concise, readable ${settings.targetLanguage} subtitles.`,
      "Keep the exact array length and 1-to-1 correspondence with the input \"cues\" array; never merge, split, or drop slots.",
      "contextBefore and contextAfter are read-only neighboring cues for sentence continuity and pronoun resolution; never translate or include them in \"translations\".",
    ];
    if (smartContext && (videoTitle || videoSummary)) {
      const meta = [
        videoTitle ? `Video title: ${videoTitle}` : "",
        videoSummary ? `Video summary: ${videoSummary}` : "",
      ]
        .filter(Boolean)
        .join(" ");
      systemParts.push(
        `Video context (use silently only to guide terminology, proper nouns, and tone): ${meta}`,
      );
    }
    systemParts.push('Return JSON: {"translations":["..."]}.');

    const payload = {
      ...(contextBefore.length ? { contextBefore } : {}),
      cues,
      ...(contextAfter.length ? { contextAfter } : {}),
    };
    const userContent = JSON.stringify(payload, null, 2);
    return sendProviderRequest(settings, {
      expectedFormat: EXPECTED_FORMAT,
      schemaName: "youtube_subtitle_translations",
      allowGenericSchemaFallback: true,
      systemPrompt: systemParts.join(" "),
      userContent,
      geminiParts: [{ text: userContent }],
      parseResponse: (content) => parseSubtitleTranslations(content, cues.length),
      schema: {
        type: "object",
        properties: {
          translations: {
            type: "array",
            items: { type: "string" },
            minItems: cues.length,
            maxItems: cues.length,
          },
        },
        required: ["translations"],
        additionalProperties: false,
      },
    });
  }

  function mergeBilingualCaptions(
    sourceFragments,
    targetFragments,
    automatic = false,
    language = "",
  ) {
    const cues = automatic
      ? optimizeSubtitles(sourceFragments, language)
      : sourceFragments.map((f) => ({ ...f }));
    return cues.map((cue) => {
      const matched = targetFragments.filter((target) => {
        const overlap = Math.min(cue.end, target.end) - Math.max(cue.start, target.start);
        const mid = (target.start + target.end) / 2;
        return (
          overlap > 0 &&
          ((mid >= cue.start && mid <= cue.end) ||
            overlap >= Math.min(cue.end - cue.start, target.end - target.start) * 0.4)
        );
      });
      return {
        ...cue,
        translation: joinCaptionText(matched),
        done: true,
      };
    });
  }
