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
  const SENTENCE_BREAK_RE = /[,.。?？！!；;…؟۔\n]["'’”)]?$/u;
  const PUNCT_ONLY_RE = /^[,.!?;:，。！？；：、…)'’"”\]}]+$/u;
  const INLINE_NOISE_BRACKETS_RE = /\[[^\]]*\]|\([^)]*\)/g;
  const MUSIC_NOTES_ONLY_RE = /[♪♫🎵🎶]/gu;
  const VTT_TIMING_RE = /^(\d+)\s*-->\s*(\d+)$/;

  function withCueFlag(cue, name, value) {
    if (value !== undefined && value !== false) {
      Object.defineProperty(cue, name, { value, configurable: true, writable: true });
    }
    return cue;
  }

  function joinCaptionText(fragments) {
    return fragments.reduce((text, fragment) => {
      const next = fragment.text;
      const noSpace =
        !text ||
        /^[,.!?;:，。！？；：、…)'’\]}]/u.test(next) ||
        /^'(?:s|re|ve|ll|d|m|t)\b|^n't\b/i.test(next) ||
        /[[({「『（【“‘]$/u.test(text) ||
        (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u.test(text) &&
          /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(next));
      return text + (noSpace ? "" : " ") + next;
    }, "");
  }

  function cleanEdgeWord(text, first = true) {
    const parts = String(text || "").trim().split(/\s+/);
    const word = (first ? parts[0] : parts.at(-1)) || "";
    return word.toLowerCase().replace(/^["'‘“(]+|[,.;:!?'"”)]+$/g, "");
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
    if (/^(?:zh|ja|ko|th|lo|km|my|yue|wuu|nan|cmn)(?:$|[-_])/i.test(String(language || "").trim())) {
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

  function filterCaptionNoiseEvents(events) {
    if (!Array.isArray(events)) return [];
    return events.map((event) => {
      if (!Array.isArray(event?.segs)) return event;
      const filteredSegs = event.segs
        .map((seg) => ({
          ...seg,
          utf8: typeof seg?.utf8 === "string" ? seg.utf8.replace(INLINE_NOISE_BRACKETS_RE, "") : "",
        }))
        .filter((seg) => seg.utf8.replace(MUSIC_NOTES_ONLY_RE, "").trim().length > 0);
      return { ...event, segs: filteredSegs };
    });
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
      if (!Array.isArray(ev?.segs) || !ev.segs.length || !Number.isFinite(ev.tStartMs) || ev.tStartMs < 0) continue;
      const raw = ev.segs.map((s) => s.utf8 || "").join("");
      const text = normalizeCaptionText(
        format === "karaoke-stylized" ? raw.replace(/\//g, "") : raw,
        true,
      );
      if (!text) continue;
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

  function combineCaptionItems(items) {
    items.sort((a, b) => a.start - b.start);
    const combined = [];
    for (const item of items) {
      const last = combined.at(-1);
      if (last?.start === item.start) {
        if (item.text.startsWith(last.text)) last.text = item.text;
        else if (!last.text.startsWith(item.text)) {
          last.text = joinCaptionText([last, item]);
        }
        last.end = Math.max(last.end, item.end);
        withCueFlag(last, "speakerChange", last.speakerChange || item.speakerChange);
      } else if (last && item.start < last.end && item.text.startsWith(`${last.text} `)) {
        const remainder = item.text.slice(last.text.length).trim();
        last.end = Math.min(last.end, item.start);
        if (remainder) {
          combined.push(withCueFlag({ start: item.start, end: item.end, text: remainder }, "speakerChange", item.speakerChange));
        }
      } else {
        combined.push(withCueFlag({ start: item.start, end: item.end, text: item.text }, "speakerChange", item.speakerChange));
      }
    }
    for (let i = 0; i < combined.length - 1; i++) {
      if (combined[i].end > combined[i + 1].start) {
        combined[i].end = combined[i + 1].start;
      }
    }
    return combined.filter((item) => item.end > item.start);
  }

  function parseScrollingAsrEvents(events, language = "") {
    if (!Array.isArray(events) || !events.length) return [];
    const sample = events
      .slice(0, 12)
      .flatMap((ev) => (ev?.segs || []).map((s) => s?.utf8 || ""))
      .join(" ");
    const isCJK = isCjkSubtitleLanguage(language, sample);
    const maxLength = isCJK ? MAX_CUE_CHARS_CJK : MAX_CUE_WORDS;
    const result = [];

    let currentText = "";
    let currentStart = 0;
    let lastSegEnd = 0;
    let firstSeg = true;
    let pendingSplit = false;
    let speakerChange = false;

    const flush = () => {
      const text = normalizeCaptionText(currentText, true);
      if (text) {
        const end = Math.max(currentStart + 1, lastSegEnd);
        const prev = result.at(-1);
        if (prev && prev.end > currentStart) prev.end = currentStart;
        if (end > currentStart) {
          result.push(withCueFlag({ start: currentStart, end, text }, "speakerChange", speakerChange));
        }
      }
      currentText = "";
      firstSeg = true;
      pendingSplit = false;
      speakerChange = false;
    };

    for (const event of events) {
      if (!Number.isFinite(event?.tStartMs) || event.tStartMs < 0) continue;
      const hasSpokenSegs = Array.isArray(event.segs) && event.segs.length > 0;

      if (event.aAppend === 1 && !hasSpokenSegs) {
        if (currentText) {
          lastSegEnd = Math.max(lastSegEnd, event.tStartMs + (event.dDurationMs || 0));
          if (pendingSplit) flush();
        }
        continue;
      }
      if (!hasSpokenSegs) continue;
      if (pendingSplit && currentText) flush();

      const segs = event.segs;
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        const rawSeg = typeof seg?.utf8 === "string" ? seg.utf8 : "";
        if (!rawSeg.trim()) continue;
        const offsetMs = Number.isFinite(seg.tOffsetMs) && seg.tOffsetMs >= 0 ? seg.tOffsetMs : 0;
        const segStart = event.tStartMs + offsetMs;

        if (pendingSplit && currentText) flush();

        const segText = rawSeg.replace(/\u200B/g, "");
        if (firstSeg) {
          currentStart = segStart;
          speakerChange = /^(?:>>|-\s)/.test(segText.trim());
          firstSeg = false;
        }
        if (
          !isCJK &&
          i === 0 &&
          currentText &&
          !/\s$/.test(currentText) &&
          !/^\s/.test(segText) &&
          !PUNCT_ONLY_RE.test(segText.trim())
        ) {
          currentText += " ";
        }
        currentText += segText;

        const nextOffset = segs[i + 1]?.tOffsetMs;
        lastSegEnd =
          Number.isFinite(nextOffset) && nextOffset > offsetMs
            ? Math.max(segStart + 200, event.tStartMs + nextOffset)
            : Math.max(segStart + 200, event.tStartMs + (event.dDurationMs || 0));

        const normalized = normalizeCaptionText(currentText, true);
        if (
          SENTENCE_BREAK_RE.test(segText.trim()) ||
          subtitleTextLength(normalized, isCJK) >= maxLength
        ) {
          pendingSplit = true;
        }
      }
    }
    if (currentText) flush();
    return result.filter((c) => c.end > c.start);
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

    const filteredEvents = filterCaptionNoiseEvents(data.events);
    const format = detectYoutubeCaptionFormat(filteredEvents);
    if (format === "animated" || format === "karaoke" || format === "karaoke-stylized") {
      const special = parseAnimatedOrKaraokeEvents(filteredEvents, format);
      if (special.length) {
        return {
          fragments: special,
          scrollingCues: special.map((c) => ({ ...c })),
          format,
          preSegmented: format === "animated",
        };
      }
    }

    const useAsrOffsets = automatic || format === "scrolling-asr";
    const fragments = [];
    const seen = new Map();
    for (let eventIndex = 0; eventIndex < filteredEvents.length; eventIndex++) {
      const event = filteredEvents[eventIndex];
      if (!Array.isArray(event?.segs) || !event.segs.length) continue;
      if (!Number.isFinite(event.tStartMs) || event.tStartMs < 0) continue;
      const nextEvent = filteredEvents[eventIndex + 1];
      const durationMs =
        event.dDurationMs === undefined
          ? Number.isFinite(nextEvent?.tStartMs) && nextEvent.tStartMs > event.tStartMs
            ? Math.min(5000, nextEvent.tStartMs - event.tStartMs)
            : 0
          : event.dDurationMs;
      if (!Number.isFinite(durationMs) || durationMs <= 0) continue;
      const eventRawEnd = event.tStartMs + durationMs;

      const hasWordOffsets =
        useAsrOffsets || event.segs.some((seg) => Number(seg?.tOffsetMs) > 0);
      const pieces = [];
      let lastOffset = 0;
      for (const seg of event.segs) {
        if (typeof seg?.utf8 !== "string" || !seg.utf8.trim()) continue;
        const rawOff = hasWordOffsets ? seg.tOffsetMs : 0;
        const offset = rawOff === undefined ? lastOffset : rawOff;
        if (!Number.isFinite(offset) || offset < 0 || offset > 60000) continue;
        lastOffset = Math.max(lastOffset, offset);
        const last = pieces.at(-1);
        if (last && offset <= last.offset) last.text += seg.utf8;
        else pieces.push({ offset, text: seg.utf8 });
      }
      pieces.forEach((piece, index) => {
        const speakerChange = /^(?:>>|-\s)/.test(piece.text.trim());
        const content = normalizeCaptionText(piece.text, hasWordOffsets);
        if (!content) return;
        const start = event.tStartMs + piece.offset;
        const isLastPiece = index === pieces.length - 1;
        const end = isLastPiece
          ? Math.max(start + 1, eventRawEnd)
          : event.tStartMs + pieces[index + 1].offset;
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
        if (PUNCT_ONLY_RE.test(content) && fragments.length) {
          const prev = fragments.at(-1);
          prev.text += content;
          prev.end = Math.max(prev.end, end);
          return;
        }
        const key = `${start}\u0000${content}`;
        if (seen.has(key)) {
          const existing = seen.get(key);
          existing.end = Math.max(existing.end, end);
          withCueFlag(existing, "speakerChange", existing.speakerChange || speakerChange);
          return;
        }
        const fragment = withCueFlag({ start, end, text: content }, "speakerChange", speakerChange);
        seen.set(key, fragment);
        fragments.push(fragment);
        if (fragments.length > CAPTION_MAX_FRAGMENTS) {
          throw new Error("This caption track has too many fragments.");
        }
      });
    }

    const valid = combineCaptionItems(fragments);
    if (!valid.length) throw new Error("This video has no usable captions.");
    const scrolling =
      format === "scrolling-asr" ? parseScrollingAsrEvents(filteredEvents, language) : [];
    return {
      fragments: valid,
      scrollingCues: scrolling.length ? scrolling : valid.map((f) => ({ ...f })),
      format,
      preSegmented: false,
    };
  }

  function parseYoutubeCaptions(text, automatic = true, language = "") {
    return parseYoutubeCaptionTrack(text, automatic, language).fragments;
  }

  function optimizeSubtitles(fragments, language = "") {
    if (!Array.isArray(fragments) || !fragments.length) return [];
    const sample = fragments.slice(0, 10).map((f) => f.text).join(" ");
    const isCJK = isCjkSubtitleLanguage(language, sample);
    const maxLength = isCJK ? MAX_CUE_CHARS_CJK : MAX_CUE_WORDS;

    const groupPass = (usePauseWords) => {
      const grouped = [];
      let buffer = [];
      let bufferLen = 0;

      const flush = () => {
        if (!buffer.length) return;
        grouped.push(
          withCueFlag(
            {
              start: buffer[0].start,
              end: buffer.at(-1).end,
              text: joinCaptionText(buffer),
            },
            "speakerChange",
            buffer[0].speakerChange,
          ),
        );
        buffer = [];
        bufferLen = 0;
      };

      for (const frag of fragments) {
        const text = String(frag?.text || "").trim();
        if (!text) continue;
        const fragLen = subtitleTextLength(text, isCJK);
        const prev = buffer.at(-1);
        if (prev) {
          const breakNow =
            frag.speakerChange ||
            SENTENCE_BREAK_RE.test(prev.text) ||
            frag.start - prev.end > PAUSE_TIMEOUT_MS ||
            bufferLen + fragLen > maxLength ||
            SUBTITLE_SIGN_RE.test(text) ||
            (usePauseWords && buffer.length > 1 && SUBTITLE_PAUSE_WORDS.has(cleanEdgeWord(text, true)));
          if (breakNow) flush();
        }
        buffer.push(withCueFlag({ start: frag.start, end: frag.end, text }, "speakerChange", frag.speakerChange));
        bufferLen += fragLen;
      }
      flush();
      return grouped;
    };

    let grouped = groupPass(false);
    const longCount = grouped.filter((c) => c.text.length > 250).length;
    if (grouped.length > 0 && longCount / grouped.length > 0.2) {
      grouped = groupPass(true);
    }

    if (grouped.length <= 1) return grouped;

    const minTarget = isCJK ? 15 : 11;
    const maxTarget = isCJK ? 25 : 20;
    const keepBoundary = (left, right) =>
      right.start - left.end > PAUSE_TIMEOUT_MS ||
      SUBTITLE_SIGN_RE.test(right.text) ||
      Boolean(right.speakerChange);

    const rebalanced = [];
    for (let i = 0; i < grouped.length; i++) {
      let cur = withCueFlag({ ...grouped[i] }, "speakerChange", grouped[i].speakerChange);
      let curLen = subtitleTextLength(cur.text, isCJK);
      while (curLen < minTarget && i + 1 < grouped.length) {
        const next = grouped[i + 1];
        const nextLen = subtitleTextLength(next.text, isCJK);
        if (curLen + nextLen > maxTarget || keepBoundary(cur, next)) break;
        cur = withCueFlag(
          { start: cur.start, end: next.end, text: joinCaptionText([cur, next]) },
          "speakerChange",
          cur.speakerChange,
        );
        curLen += nextLen;
        i += 1;
      }
      rebalanced.push(cur);
    }

    for (let i = rebalanced.length - 1; i > 0; i--) {
      const cur = rebalanced[i];
      const curLen = subtitleTextLength(cur.text, isCJK);
      if (curLen >= minTarget) continue;
      const prev = rebalanced[i - 1];
      const prevLen = subtitleTextLength(prev.text, isCJK);
      if (prevLen + curLen > maxTarget || keepBoundary(prev, cur)) continue;
      rebalanced[i - 1] = withCueFlag(
        { start: prev.start, end: cur.end, text: joinCaptionText([prev, cur]) },
        "speakerChange",
        prev.speakerChange,
      );
      rebalanced.splice(i, 1);
    }

    return rebalanced;
  }

  function formatFragmentsForAi(windowFragments) {
    return JSON.stringify(
      (windowFragments || [])
        .map((f) => ({ s: f.start, e: f.end, t: normalizeText(f.text) }))
        .filter((f) => f.t),
    );
  }

  function parseSimplifiedVttCues(rawText) {
    const lines = String(rawText || "").split(/\r?\n/);
    const cues = [];
    let i = 0;
    while (i < lines.length && !lines[i].includes("-->")) i += 1;
    while (i < lines.length) {
      const match = VTT_TIMING_RE.exec(lines[i].trim());
      i += 1;
      if (!match) continue;
      const s = Number(match[1]);
      const e = Number(match[2]);
      const parts = [];
      while (i < lines.length && lines[i].trim() && !lines[i].includes("-->")) {
        parts.push(lines[i].trim());
        i += 1;
      }
      if (parts.length && Number.isFinite(s) && Number.isFinite(e)) {
        cues.push({ s, e, t: parts.join("\n") });
      }
    }
    return cues;
  }

  function snapTimestamp(value, candidates, maxDeltaMs = 300) {
    let best = null;
    let bestDiff = Infinity;
    for (const candidate of candidates) {
      const diff = Math.abs(candidate - value);
      if (diff <= maxDeltaMs && diff < bestDiff) {
        bestDiff = diff;
        best = candidate;
      }
    }
    return best;
  }

  function reconcileSegmentedCues(content, windowFragments, language = "") {
    if (!Array.isArray(windowFragments) || !windowFragments.length) return [];
    let rawText = String(content || "")
      .trim()
      .replace(/```(?:vtt|json)?\r?\n?/gi, "")
      .replace(/```/g, "")
      .trim();
    const thinkMatch = /<\/think>([\s\S]*)/i.exec(rawText);
    if (thinkMatch) rawText = thinkMatch[1].trim();
    if (!rawText) throw responseFormatError("The AI segmentation output was empty.", rawText);

    let parsedCues = parseSimplifiedVttCues(rawText);
    if (!parsedCues.length) {
      try {
        const json = JSON.parse(rawText);
        if (Array.isArray(json?.cues)) parsedCues = json.cues;
        else if (Array.isArray(json)) parsedCues = json;
      } catch {
        parsedCues = [];
      }
    }
    if (!Array.isArray(parsedCues) || !parsedCues.length) {
      throw responseFormatError("The AI segmentation response contained no cues.", rawText);
    }

    const winStart = windowFragments[0].start;
    const winEnd = windowFragments.at(-1).end;
    const starts = [...new Set(windowFragments.map((f) => f.start))].sort((a, b) => a - b);
    const ends = [...new Set(windowFragments.map((f) => f.end))].sort((a, b) => a - b);
    const speakerStarts = new Set(windowFragments.filter((f) => f.speakerChange).map((f) => f.start));

    const cues = [];
    for (const item of parsedCues) {
      const text = normalizeCaptionText(item?.t ?? item?.text ?? "", false);
      const rawS = Number(item?.s ?? item?.start);
      const rawE = Number(item?.e ?? item?.end);
      if (!text || !Number.isFinite(rawS) || !Number.isFinite(rawE) || rawE <= rawS) {
        throw responseFormatError("AI segmentation cue is missing valid s/e/t fields.", rawText);
      }
      if (rawS < winStart - 5000 || rawE > winEnd + 5000) {
        throw responseFormatError("AI segmentation timestamp is outside the window bounds.", rawText);
      }
      const snappedS = snapTimestamp(rawS, starts, 300);
      const start = snappedS !== null ? snappedS : Math.max(winStart, Math.min(winEnd - 1, Math.round(rawS)));
      const validEnds = ends.filter((v) => v > start);
      const snappedE = snapTimestamp(rawE, validEnds, 300);
      const end = snappedE !== null ? snappedE : Math.max(start + 1, Math.min(winEnd, Math.round(rawE)));
      if (end <= start) continue;
      cues.push(withCueFlag({ start, end, text }, "speakerChange", speakerStarts.has(start)));
    }
    if (!cues.length) {
      throw responseFormatError("AI segmentation produced no valid cues.", rawText);
    }

    const sourceNorm = comparableText(windowFragments.map((f) => f.text).join(""));
    const segNorm = comparableText(cues.map((c) => c.text).join(""));
    if (
      sourceNorm.length >= 12 &&
      (segNorm.length < sourceNorm.length * 0.5 || segNorm.length > sourceNorm.length * 2.0)
    ) {
      throw responseFormatError("Segmented cues diverged significantly from source length.", rawText);
    }

    cues.sort((a, b) => a.start - b.start);
    for (let i = 0; i < cues.length - 1; i++) {
      if (cues[i].end > cues[i + 1].start) {
        cues[i].end = cues[i + 1].start;
      }
    }
    const valid = cues.filter((c) => c.end > c.start);
    if (!valid.length) {
      throw responseFormatError("AI segmentation produced no valid cues.", rawText);
    }
    return optimizeSubtitles(valid, language);
  }

  function segmentationCacheKey(windowFragments, language, settings) {
    return translationCacheKey(
      `${language || ""}\u0000${formatFragmentsForAi(windowFragments)}`,
      settings,
      "youtube-seg-v7",
    );
  }

  function requestAiSegmentation(windowFragments, language, settings) {
    const systemPrompt = [
      "You are a subtitle segmentation expert. Convert word-level subtitle fragments into sentence-based simplified VTT cues with millisecond timestamps.",
      "",
      "## Input",
      'JSON array: [{"s":1000,"e":1200,"t":"hello"},{"s":1200,"e":1500,"t":"world"}] where s=start ms, e=end ms, t=text.',
      "",
      "## Output",
      "Return ONLY simplified VTT with integer millisecond timestamps (no explanations):",
      "WEBVTT",
      "",
      "1000 --> 1500",
      "Hello world.",
      "",
      "## Rules (strict priority — earlier rules always win)",
      `1. Length limit: At most ${MAX_CUE_WORDS} words per cue (or ${MAX_CUE_CHARS_CJK} characters for Chinese, Japanese, Korean, and unspaced scripts).`,
      "   - Never merge fragments past this limit, even if a clause stays incomplete.",
      "   - Split long sentences at natural clause boundaries (comma, conjunction, pause) so halves stay balanced.",
      "   - If a single input fragment already exceeds the limit on its own, output it unchanged with its own s and e.",
      `   - Hard silence boundary: When next.s - prev.e > ${PAUSE_TIMEOUT_MS} ms, NEVER put them in the same cue.`,
      `   - Brief-cue exception: A cue lasting less than ${MIN_STANDALONE_CUE_MS} ms (e - s) must NOT stand alone — merge it into the neighboring cue it belongs to grammatically across a gap <= ${PAUSE_TIMEOUT_MS} ms, even if that slightly exceeds the length limit.`,
      "2. Complete thoughts: Within the length limit, group incomplete clauses (conditions, subjects, conjunctions) with what completes them.",
      "3. Exact timestamps: For each cue, use the exact 's' of its FIRST input fragment as start, and the exact 'e' of its LAST input fragment as end. Never use the next cue's start as end.",
      "4. Add natural punctuation (. ? ! ,) and capitalization in the ORIGINAL language. Do NOT translate or omit any input fragments.",
      "",
      "## Example 1 (Exact Timestamp Alignment)",
      'Input: [{"s":134200,"e":134760,"t":"Moses"},{"s":134760,"e":135160,"t":"had"},{"s":135160,"e":136160,"t":"died"},{"s":136160,"e":136270,"t":"I"},{"s":136280,"e":138160,"t":"thought so"}]',
      "Output:",
      "WEBVTT",
      "",
      "134200 --> 136160",
      "Moses had died.",
      "",
      "136160 --> 138160",
      "I thought so.",
      "",
      "## Example 2 (Over-limit Single Fragment + Brief Cue Join)",
      'Input: [{"s":1000,"e":4000,"t":"前回の試合よりもさらに展開が早くてレベル"},{"s":5200,"e":5400,"t":"2"},{"s":5400,"e":8200,"t":"やからね。ダメージがかなり強いと思う。"}]',
      "Output:",
      "WEBVTT",
      "",
      "1000 --> 4000",
      "前回の試合よりもさらに展開が早くてレベル",
      "",
      "5200 --> 8200",
      "2やからね。ダメージがかなり強いと思う。",
    ].join("\n");
    const payload = formatFragmentsForAi(windowFragments);
    const userContent = `Re-segment these subtitles:\n\n${payload}`;
    return sendProviderRequest(settings, {
      expectedFormat: "WEBVTT\n\n1000 --> 2500\nSentence one.",
      schemaName: "youtube_segmentation_vtt",
      plainText: true,
      systemPrompt,
      userContent,
      geminiParts: [{ text: userContent }],
      parseResponse: (content) => reconcileSegmentedCues(content, windowFragments, language),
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
      "youtube-cue-v5",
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
      `You are a professional native ${settings.targetLanguage} subtitle translator.`,
      `Follow idiomatic regional phrasing and script (${settings.targetLanguage}; zh-TW means idiomatic Taiwan Traditional Chinese).`,
      "Rules:",
      "1. Output only the JSON translations array matching the exact input length and 1-to-1 slot order.",
      "2. Keep subtitle timing alignment natural by matching each segment's own boundaries and spoken flow.",
      "3. Preserve speaker intent, tone, humor, negation, proper nouns, numbers, and code.",
      `4. Translate every segment into ${settings.targetLanguage}, even when it is part of a sentence that continues in the next segment. Never leave foreign prose untranslated.`,
      "5. Each segment gets its own translation. Do not merge segments or move words between adjacent segments.",
    ];
    if (contextBefore.length || contextAfter.length) {
      systemParts.push(
        "contextBefore and contextAfter are read-only neighboring lines for pronoun/term continuity; never translate or include them in \"translations\".",
      );
    }
    if (smartContext && (videoTitle || videoSummary)) {
      const meta = [
        videoTitle ? `Video title: ${videoTitle}` : "",
        videoSummary ? `Video summary: ${videoSummary}` : "",
      ]
        .filter(Boolean)
        .join(" ");
      systemParts.push(`Video metadata for context awareness: ${meta}`);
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
    const buckets = cues.map(() => []);
    for (const target of targetFragments) {
      let bestIdx = -1;
      let bestScore = 0;
      const targetDur = Math.max(1, target.end - target.start);
      const mid = (target.start + target.end) / 2;
      for (let i = 0; i < cues.length; i++) {
        const cue = cues[i];
        const overlap = Math.min(cue.end, target.end) - Math.max(cue.start, target.start);
        if (overlap <= 0) continue;
        const ratio = overlap / Math.min(Math.max(1, cue.end - cue.start), targetDur);
        const containsMid = mid >= cue.start && mid <= cue.end ? 1 : 0;
        const score = containsMid * 10 + ratio;
        if (score > bestScore && (containsMid || ratio >= 0.4)) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) buckets[bestIdx].push(target);
    }
    return cues.map((cue, index) => ({
      ...cue,
      translation: joinCaptionText(buckets[index]),
      done: true,
    }));
  }
