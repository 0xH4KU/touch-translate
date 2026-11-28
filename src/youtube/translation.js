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
  const CLAUSE_END_RE = /[,;，；、：:—–]["'’”)]?$/u;
  const PUNCT_ONLY_RE = /^[,.!?;:，。！？；：、…)'’"”\]}]+$/u;
  const CJK_CLAUSE_STARTERS_RE =
    /^(?:但是|不過|然而|因為|所以|如果|要是|而且|並且|然後|其實|けれど|しかし|だから|なので|そして|でも|だけど|それから|하지만|그래서|그런데|그리고)/;
  const DANGLING_END_WORDS = new Set([
    "a", "an", "the", "to", "of", "in", "on", "for", "with", "at", "by", "from",
    "my", "your", "his", "her", "its", "our", "their", "this", "that", "these", "those",
    "is", "are", "was", "were", "be", "been", "have", "has", "had", "do", "does", "did",
    "will", "would", "could", "should", "can", "may", "might", "i", "we", "they", "he", "she",
  ]);
  const NOISE_ONLY_RE =
    /^\[(?:music|applause|laughter|cheering|sighs?|groans?|silence|inaudible|音樂|音楽|拍手|笑声|笑聲)\]$|^[♪♫\s]+$/i;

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

  function attachCueMeta(cue, rawEnd, speakerChange = false, tightEnd) {
    if (Number.isFinite(rawEnd)) {
      Object.defineProperty(cue, "rawEnd", { value: rawEnd, configurable: true, writable: true });
    }
    if (speakerChange) {
      Object.defineProperty(cue, "speakerChange", { value: true, configurable: true, writable: true });
    }
    if (Number.isFinite(tightEnd)) {
      Object.defineProperty(cue, "tightEnd", { value: tightEnd, configurable: true, writable: true });
    }
    return cue;
  }

  function fragmentBreathGap(prev, next) {
    const prevEnd = Number.isFinite(prev?.tightEnd) ? prev.tightEnd : prev.end;
    return next.start - prevEnd;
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
      const hasSpokenSegs =
        Array.isArray(event?.segs) &&
        event.segs.some((seg) => typeof seg?.utf8 === "string" && seg.utf8.trim());
      if (event?.aAppend === 1 && !hasSpokenSegs) {
        if (fragments.length && Number.isFinite(event.tStartMs)) {
          const last = fragments.at(-1);
          if (event.tStartMs >= last.start + 600 && event.tStartMs < last.end) {
            last.end = event.tStartMs;
          }
        }
        continue;
      }
      if (!hasSpokenSegs) continue;
      if (!Number.isFinite(event.tStartMs) || event.tStartMs < 0) continue;
      const nextEvent = data.events[eventIndex + 1];
      const durationMs =
        event.dDurationMs === undefined
          ? Number.isFinite(nextEvent?.tStartMs) && nextEvent.tStartMs > event.tStartMs
            ? Math.min(5000, nextEvent.tStartMs - event.tStartMs)
            : 0
          : event.dDurationMs;
      if (!Number.isFinite(durationMs) || durationMs <= 0) continue;
      const eventRawEnd = event.tStartMs + durationMs;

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
        const speakerChange = /^(?:>>|-\s)/.test(piece.text.trim());
        const content = normalizeCaptionText(piece.text, useAsrOffsets);
        if (!content || NOISE_ONLY_RE.test(content)) return;
        const start = event.tStartMs + piece.offset;
        const isLastPiece = index === pieces.length - 1;
        let end;
        let tightEnd;
        if (useAsrOffsets && isLastPiece) {
          // Tight speech-end estimate preserves inter-event breath pauses; rawEnd keeps sustained vowels.
          const remaining = durationMs - piece.offset;
          const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
            content,
          );
          let cap;
          let tightCap;
          if (pieces.length > 1) {
            const avgPiece = piece.offset / index;
            cap = Math.min(
              1000,
              Math.max(400, Math.round(avgPiece * 2), content.length * (cjk ? 180 : 80)),
            );
            tightCap = Math.min(
              650,
              Math.max(280, Math.round(avgPiece * 1.15), content.length * (cjk ? 140 : 60)),
            );
          } else {
            const units = cjk
              ? content.replace(/\s+/g, "").length
              : content.split(/\s+/).filter(Boolean).length;
            cap = cjk
              ? Math.min(2800, Math.max(1500, units * 220))
              : Math.min(2800, Math.max(1500, units * 600));
            tightCap = cjk
              ? Math.min(1800, Math.max(320, units * 180))
              : Math.min(1800, Math.max(350, units * 380));
          }
          end = start + Math.min(remaining, cap);
          tightEnd = start + Math.min(remaining, tightCap);
        } else {
          end = event.tStartMs + (pieces[index + 1]?.offset ?? durationMs);
          tightEnd = end;
        }
        const rawEnd = isLastPiece ? Math.max(end, eventRawEnd) : end;
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
        if (PUNCT_ONLY_RE.test(content) && fragments.length) {
          const prev = fragments.at(-1);
          prev.text += content;
          prev.end = Math.max(prev.end, end);
          attachCueMeta(prev, Math.max(prev.rawEnd ?? prev.end, rawEnd), prev.speakerChange, Math.max(prev.tightEnd ?? prev.end, tightEnd));
          return;
        }
        const key = `${start}\u0000${content}`;
        if (seen.has(key)) {
          const existing = seen.get(key);
          existing.end = Math.max(existing.end, end);
          attachCueMeta(
            existing,
            Math.max(existing.rawEnd ?? existing.end, rawEnd),
            existing.speakerChange || speakerChange,
            Math.max(existing.tightEnd ?? existing.end, tightEnd),
          );
          return;
        }
        const fragment = attachCueMeta({ start, end, text: content }, rawEnd, speakerChange, tightEnd);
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
        attachCueMeta(
          last,
          Math.max(last.rawEnd ?? last.end, fragment.rawEnd ?? fragment.end),
          last.speakerChange || fragment.speakerChange,
          Math.max(last.tightEnd ?? last.end, fragment.tightEnd ?? fragment.end),
        );
      } else if (last && fragment.start < last.end && fragment.text.startsWith(`${last.text} `)) {
        const remainder = fragment.text.slice(last.text.length).trim();
        last.end = Math.min(last.end, fragment.start);
        attachCueMeta(last, Math.min(last.rawEnd ?? last.end, fragment.start), last.speakerChange, Math.min(last.tightEnd ?? last.end, fragment.start));
        if (remainder) {
          combined.push(attachCueMeta({ start: fragment.start, end: fragment.end, text: remainder }, fragment.rawEnd, fragment.speakerChange, fragment.tightEnd));
        }
      } else {
        combined.push(attachCueMeta({ ...fragment }, fragment.rawEnd, fragment.speakerChange, fragment.tightEnd));
      }
    }
    combined.forEach((fragment, index) => {
      const next = combined[index + 1];
      if (next) {
        if (fragment.end > next.start) fragment.end = next.start;
        const clampedRaw = Math.min(fragment.rawEnd ?? fragment.end, next.start);
        const clampedTight = Math.min(fragment.tightEnd ?? fragment.end, fragment.end);
        attachCueMeta(fragment, clampedRaw, fragment.speakerChange, clampedTight);
      }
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

  function mergeTinyOrphans(cues, isCJK) {
    if (cues.length <= 1) return cues;
    const maxLen = isCJK ? MAX_CUE_CHARS_CJK : MAX_CUE_WORDS;
    const tinyLen = isCJK ? 3 : 2;
    const list = cues.map((c) => attachCueMeta({ ...c }, c.rawEnd, c.speakerChange, c.tightEnd));
    const canJoin = (left, right) => {
      if (right.speakerChange || fragmentBreathGap(left, right) > 350) return false;
      if (SUBTITLE_END_RE.test(left.text) || SUBTITLE_SIGN_RE.test(right.text)) return false;
      return subtitleTextLength(left.text, isCJK) + subtitleTextLength(right.text, isCJK) <= maxLen;
    };
    for (let i = 0; i < list.length; ) {
      const cue = list[i];
      const len = subtitleTextLength(cue.text, isCJK);
      if (len > tinyLen || cue.end - cue.start >= MIN_STANDALONE_CUE_MS) {
        i += 1;
        continue;
      }
      const prev = i > 0 ? list[i - 1] : null;
      const next = i + 1 < list.length ? list[i + 1] : null;
      const joinPrev = prev && canJoin(prev, cue);
      const joinNext = next && canJoin(cue, next);
      if (joinPrev && (!joinNext || fragmentBreathGap(prev, cue) <= fragmentBreathGap(cue, next))) {
        list[i - 1] = attachCueMeta(
          { start: prev.start, end: cue.end, text: joinCaptionText([prev, cue]) },
          cue.rawEnd ?? cue.end,
          prev.speakerChange,
          cue.tightEnd ?? cue.end,
        );
        list.splice(i, 1);
      } else if (joinNext) {
        list[i] = attachCueMeta(
          { start: cue.start, end: next.end, text: joinCaptionText([cue, next]) },
          next.rawEnd ?? next.end,
          cue.speakerChange,
          next.tightEnd ?? next.end,
        );
        list.splice(i + 1, 1);
      } else {
        i += 1;
      }
    }
    return list;
  }

  function optimizeSubtitles(fragments, language = "") {
    if (!Array.isArray(fragments) || !fragments.length) return [];
    const sample = fragments.slice(0, 10).map((f) => f.text).join(" ");
    const isCJK = isCjkSubtitleLanguage(language, sample);
    const maxLength = isCJK ? MAX_CUE_CHARS_CJK : MAX_CUE_WORDS;
    const minSoft = isCJK ? 8 : 5;
    const breathMs = typeof BREATH_SPLIT_MS === "number" ? BREATH_SPLIT_MS : 550;
    const result = [];
    let buffer = [];
    let bufferLen = 0;

    const flushSlice = (count = buffer.length) => {
      if (count <= 0 || !buffer.length) return;
      const chunk = buffer.slice(0, count);
      const lastItem = chunk.at(-1);
      result.push(
        attachCueMeta(
          { start: chunk[0].start, end: lastItem.end, text: joinCaptionText(chunk) },
          lastItem.rawEnd ?? lastItem.end,
          chunk[0].speakerChange,
          lastItem.tightEnd ?? lastItem.end,
        ),
      );
      buffer = buffer.slice(count);
      bufferLen = buffer.reduce((sum, item) => sum + subtitleTextLength(item.text, isCJK), 0);
    };

    const bestSplitInBuffer = (nextFrag) => {
      const minK = Math.max(1, Math.floor(buffer.length * 0.45));
      let bestK = buffer.length;
      let bestScore = -Infinity;
      for (let k = minK; k <= buffer.length; k++) {
        const left = buffer[k - 1];
        const right = k < buffer.length ? buffer[k] : nextFrag;
        const gap = Math.max(0, fragmentBreathGap(left, right));
        let score = Math.min(900, gap) + k * 0.5;
        if (CLAUSE_END_RE.test(left.text)) score += 320;
        const rFirst = cleanEdgeWord(right.text, true);
        const lLast = cleanEdgeWord(left.text, false);
        if ((!isCJK && SUBTITLE_PAUSE_WORDS.has(rFirst)) || (isCJK && CJK_CLAUSE_STARTERS_RE.test(right.text))) {
          score += 180;
        }
        if (!isCJK && DANGLING_END_WORDS.has(lLast)) score -= 220;
        if (score > bestScore) {
          bestScore = score;
          bestK = k;
        }
      }
      return bestK;
    };

    for (const frag of fragments) {
      const text = String(frag?.text || "").trim();
      if (!text) continue;
      const fragLen = subtitleTextLength(text, isCJK);
      const prev = buffer.at(-1);
      if (prev) {
        const gap = fragmentBreathGap(prev, frag);
        const firstWord = cleanEdgeWord(text, true);
        const lastWord = cleanEdgeWord(prev.text, false);
        const breathBreak =
          gap >= breathMs &&
          (isCJK || (bufferLen >= 2 && !DANGLING_END_WORDS.has(lastWord)));
        const hardBreak =
          frag.speakerChange ||
          SUBTITLE_END_RE.test(prev.text) ||
          gap > PAUSE_TIMEOUT_MS ||
          breathBreak ||
          SUBTITLE_SIGN_RE.test(text);
        const isStarter =
          (!isCJK && SUBTITLE_PAUSE_WORDS.has(firstWord)) ||
          (isCJK && CJK_CLAUSE_STARTERS_RE.test(text));
        const softReady = bufferLen >= minSoft;
        const notDangling = isCJK || !DANGLING_END_WORDS.has(lastWord);
        const softBreak =
          softReady &&
          (CLAUSE_END_RE.test(prev.text) ||
            (notDangling && gap >= CLAUSE_PAUSE_MS) ||
            (notDangling && bufferLen >= (isCJK ? 14 : 8) && gap >= 220) ||
            (notDangling && bufferLen >= (isCJK ? 10 : 6) && isStarter));
        if (hardBreak || softBreak) {
          flushSlice();
        } else if (bufferLen + fragLen > maxLength) {
          flushSlice(bestSplitInBuffer(frag));
        }
      }
      buffer.push(attachCueMeta({ start: frag.start, end: frag.end, text }, frag.rawEnd, frag.speakerChange, frag.tightEnd));
      bufferLen += fragLen;
    }
    flushSlice();
    return mergeTinyOrphans(result, isCJK);
  }

  function minCueReadMs(text) {
    const units = String(text || "").replace(/\s+/g, "").length;
    return Math.min(
      typeof CUE_MAX_READ_HOLD_MS === "number" ? CUE_MAX_READ_HOLD_MS : 2300,
      Math.max(typeof CUE_MIN_READ_MS === "number" ? CUE_MIN_READ_MS : 1450, 950 + units * 45),
    );
  }

  function finalizeSubtitleCues(cues) {
    if (!Array.isArray(cues) || !cues.length) return [];
    const maxSustain = typeof CUE_MAX_SUSTAIN_MS === "number" ? CUE_MAX_SUSTAIN_MS : 3200;
    const sorted = cues
      .filter((c) => c && Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start)
      .map((c) => attachCueMeta({ ...c }, c.rawEnd, c.speakerChange))
      .sort((a, b) => a.start - b.start);
    const finalized = [];
    for (let i = 0; i < sorted.length; i++) {
      const cue = sorted[i];
      const baseEnd = Number.isFinite(cue.speechEnd) ? cue.speechEnd : cue.end;
      const nextStart = i + 1 < sorted.length ? sorted[i + 1].start : Infinity;
      const speechEnd = Math.min(baseEnd, nextStart);
      if (speechEnd <= cue.start) continue;
      const rawEnd = Number.isFinite(cue.rawEnd) ? Math.min(cue.rawEnd, nextStart) : speechEnd;
      const sustainEnd = Math.min(rawEnd, speechEnd + maxSustain);
      const readMs = minCueReadMs(cue.text);
      const prevDisplayEnd = finalized.at(-1)?.displayEnd ?? 0;
      const targetEnd = Math.max(
        speechEnd + CUE_READING_HOLD_MS,
        sustainEnd,
        Math.min(speechEnd + 1800, cue.start + readMs),
        prevDisplayEnd > cue.start ? prevDisplayEnd : 0,
      );
      const end =
        nextStart - targetEnd > 0 && nextStart - targetEnd <= CUE_BRIDGE_GAP_MS
          ? nextStart
          : Math.min(nextStart, targetEnd);
      const afterNextStart = i + 2 < sorted.length ? sorted[i + 2].start : Infinity;
      const displayEnd =
        end - cue.start < readMs
          ? Math.max(end, Math.min(cue.start + readMs, afterNextStart))
          : end;
      finalized.push(attachCueMeta({ ...cue, speechEnd, end, displayEnd }, cue.rawEnd, cue.speakerChange));
    }
    return finalized;
  }

  function buildSegmentationWindows(rawFragments) {
    const windows = [];
    let i = 0;
    while (i < rawFragments.length) {
      const startIdx = i;
      const startMs = rawFragments[startIdx].start;
      const minWinMs = windows.length === 0 ? SEGMENT_FIRST_WINDOW_MS : SEGMENT_MIN_WINDOW_MS;
      const maxWinMs =
        windows.length === 0
          ? Math.max(SEGMENT_FIRST_WINDOW_MS + 8000, SEGMENT_MIN_WINDOW_MS)
          : SEGMENT_MAX_WINDOW_MS;
      let bestSplit = -1;
      let bestScore = -Infinity;
      let j = startIdx;
      while (j < rawFragments.length) {
        const frag = rawFragments[j];
        const spanMs = frag.end - startMs;
        const count = j - startIdx + 1;
        if (j > startIdx && (spanMs > maxWinMs || count > SEGMENT_MAX_FRAGMENTS)) {
          break;
        }
        if (spanMs >= minWinMs || count >= 55) {
          const next = rawFragments[j + 1];
          const gap = next ? Math.max(0, fragmentBreathGap(frag, next)) : 10000;
          const terminal = SUBTITLE_END_RE.test(frag.text);
          const clause = CLAUSE_END_RE.test(frag.text);
          const nextFirst = next ? cleanEdgeWord(next.text, true) : "";
          const lastWord = cleanEdgeWord(frag.text, false);
          const score =
            Math.min(1200, gap) +
            (terminal ? 400 : clause ? 120 : 0) +
            (SUBTITLE_PAUSE_WORDS.has(nextFirst) ? 90 : 0) -
            (DANGLING_END_WORDS.has(lastWord) ? 150 : 0);
          if (score > bestScore) {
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

  function formatFragmentsForSegmentation(windowFragments) {
    const breathMs = typeof BREATH_SPLIT_MS === "number" ? BREATH_SPLIT_MS : 550;
    let out = "";
    for (let i = 0; i < windowFragments.length; i++) {
      const frag = windowFragments[i];
      const text = String(frag?.text || "").trim();
      if (!text) continue;
      if (!out) {
        out = text;
        continue;
      }
      const prev = windowFragments[i - 1];
      const gap = fragmentBreathGap(prev, frag);
      const lastWord = cleanEdgeWord(prev.text, false);
      if (gap > PAUSE_TIMEOUT_MS || (gap >= breathMs && !DANGLING_END_WORDS.has(lastWord))) {
        out += `\n[silence]\n${text}`;
      } else if (frag.speakerChange) {
        out += `\n[speaker]\n${text}`;
      } else if (gap >= 300) {
        out += ` [pause] ${text}`;
      } else {
        out = joinCaptionText([{ text: out }, { text }]);
      }
    }
    return out;
  }

  function alignSegmentedCues(cueTexts, windowFragments, language = "", rawText = "") {
    if (!Array.isArray(windowFragments) || !windowFragments.length) return [];
    const cleanedTexts = (cueTexts || [])
      .map((item) => normalizeText(String(item || "").replace(/\[(?:pause|silence|speaker)\]/gi, " ")))
      .filter(Boolean);
    if (!cleanedTexts.length) {
      throw responseFormatError("No valid cues in segmentation output.", rawText);
    }

    const srcChars = [];
    const srcFragIdx = [];
    const srcSubStart = [];
    const srcSubEnd = [];
    for (let fIdx = 0; fIdx < windowFragments.length; fIdx++) {
      const frag = windowFragments[fIdx];
      const kept = [];
      for (const ch of String(frag.text || "")) {
        if (/[\p{L}\p{N}]/u.test(ch)) kept.push(ch.toLowerCase());
      }
      const m = kept.length;
      const dur = Math.max(1, frag.end - frag.start);
      for (let r = 0; r < m; r++) {
        srcChars.push(kept[r]);
        srcFragIdx.push(fIdx);
        srcSubStart.push(r === 0 ? frag.start : Math.round(frag.start + (dur * r) / m));
        srcSubEnd.push(r === m - 1 ? frag.end : Math.round(frag.start + (dur * (r + 1)) / m));
      }
    }
    if (!srcChars.length) return optimizeSubtitles(windowFragments, language);

    const segChars = [];
    const segStrPos = [];
    const segStrEnd = [];
    const cueRanges = [];
    for (let cIdx = 0; cIdx < cleanedTexts.length; cIdx++) {
      const text = cleanedTexts[cIdx];
      const jStart = segChars.length;
      for (let pos = 0; pos < text.length; ) {
        const cp = text.codePointAt(pos);
        const ch = String.fromCodePoint(cp);
        const charLen = cp > 0xffff ? 2 : 1;
        if (/[\p{L}\p{N}]/u.test(ch)) {
          segChars.push(ch.toLowerCase());
          segStrPos.push(pos);
          segStrEnd.push(pos + charLen);
        }
        pos += charLen;
      }
      const jEnd = segChars.length - 1;
      if (jEnd >= jStart) {
        cueRanges.push({ text, jStart, jEnd, textStart: 0, textEnd: text.length });
      }
    }
    if (!cueRanges.length) {
      throw responseFormatError("No readable text in segmentation output.", rawText);
    }

    const N = srcChars.length;
    const M = segChars.length;
    if (N >= 12 && (M < N * 0.45 || M > N * 2.2)) {
      throw responseFormatError("Segmented cues diverged significantly from source length.", rawText);
    }

    // Banded Needleman-Wunsch global alignment (+2 match, -1 mismatch, -1 gap)
    const band = Math.max(96, Math.abs(N - M) + 64);
    const rowStart = new Int32Array(N + 1);
    const rowEnd = new Int32Array(N + 1);
    const rowOffset = new Int32Array(N + 1);
    let totalCells = 0;
    for (let i = 0; i <= N; i++) {
      const center = Math.round((i * M) / N);
      const s = Math.max(0, center - band);
      const e = Math.min(M, center + band);
      rowStart[i] = s;
      rowEnd[i] = e;
      rowOffset[i] = totalCells;
      totalCells += e - s + 1;
    }
    const trace = new Uint8Array(totalCells);
    const NEG_INF = -0x3fffffff;
    let prevScores = new Int32Array(M + 1).fill(NEG_INF);
    let currScores = new Int32Array(M + 1).fill(NEG_INF);
    for (let j = rowStart[0]; j <= rowEnd[0]; j++) {
      prevScores[j] = -j;
      trace[rowOffset[0] + j - rowStart[0]] = j === 0 ? 0 : 2;
    }
    for (let i = 1; i <= N; i++) {
      const s = rowStart[i];
      const e = rowEnd[i];
      const ps = rowStart[i - 1];
      const pe = rowEnd[i - 1];
      const off = rowOffset[i];
      const sChar = srcChars[i - 1];
      for (let j = s; j <= e; j++) {
        const diag =
          j > 0 && j - 1 >= ps && j - 1 <= pe
            ? prevScores[j - 1] + (sChar === segChars[j - 1] ? 2 : -1)
            : NEG_INF;
        const up = j >= ps && j <= pe ? prevScores[j] - 1 : NEG_INF;
        const left = j > s ? currScores[j - 1] - 1 : NEG_INF;
        let best = diag;
        let dir = 0;
        if (up > best) {
          best = up;
          dir = 1;
        }
        if (left > best) {
          best = left;
          dir = 2;
        }
        currScores[j] = best;
        trace[off + (j - s)] = dir;
      }
      const tmp = prevScores;
      prevScores = currScores;
      currScores = tmp;
    }

    const segToSrc = new Int32Array(M).fill(-1);
    let exactMatches = 0;
    let ti = N;
    let tj = M;
    while (ti > 0 || tj > 0) {
      const dir = trace[rowOffset[ti] + (tj - rowStart[ti])];
      if (dir === 0 && ti > 0 && tj > 0) {
        if (srcChars[ti - 1] === segChars[tj - 1]) {
          segToSrc[tj - 1] = ti - 1;
          exactMatches += 1;
        }
        ti -= 1;
        tj -= 1;
      } else if (dir === 1 && ti > 0) {
        ti -= 1;
      } else {
        tj -= 1;
      }
    }

    if (Math.min(N, M) >= 10 && exactMatches / Math.min(N, M) < 0.6) {
      throw responseFormatError("Segmented cues did not match source transcript.", rawText);
    }

    for (let j = 0; j < M; ) {
      if (segToSrc[j] >= 0) {
        j += 1;
        continue;
      }
      const prevAligned = j - 1;
      let nextAligned = j + 1;
      while (nextAligned < M && segToSrc[nextAligned] < 0) nextAligned += 1;
      const lo = prevAligned >= 0 ? segToSrc[prevAligned] : 0;
      const hi = nextAligned < M ? segToSrc[nextAligned] : N - 1;
      if (prevAligned < 0) {
        for (let k = 0; k < nextAligned; k++) segToSrc[k] = lo;
      } else if (nextAligned >= M) {
        for (let k = j; k < M; k++) segToSrc[k] = hi;
      } else {
        const span = nextAligned - prevAligned;
        for (let k = j; k < nextAligned; k++) {
          segToSrc[k] = Math.round(lo + ((hi - lo) * (k - prevAligned)) / span);
        }
      }
      j = nextAligned;
    }

    const isCJK = isCjkSubtitleLanguage(language, cleanedTexts.slice(0, 10).join(" "));
    const maxLen = isCJK ? MAX_CUE_CHARS_CJK : MAX_CUE_WORDS;

    const splitRangeAt = (range, splitJ) => {
      const text = range.text;
      let cut = segStrEnd[splitJ];
      const limit = segStrPos[splitJ + 1];
      while (cut < limit) {
        const ch = text[cut];
        const isClosingQuote = (ch === '"' || ch === "'") && (cut === segStrEnd[splitJ] || !/\s/.test(text[cut - 1]));
        if (isClosingQuote || /[,.!?;:，。！？；：、…)’”\]}」』）】]/u.test(ch)) {
          cut += 1;
        } else {
          break;
        }
      }
      const leftStr = text.slice(range.textStart, cut).trim();
      const rightStr = text.slice(cut, range.textEnd).trim();
      if (!leftStr || !rightStr) return [range];
      return [
        { text, jStart: range.jStart, jEnd: splitJ, textStart: range.textStart, textEnd: cut },
        { text, jStart: splitJ + 1, jEnd: range.jEnd, textStart: cut, textEnd: range.textEnd },
      ];
    };

    const breathMs = typeof BREATH_SPLIT_MS === "number" ? BREATH_SPLIT_MS : 550;
    const shouldSplitAtBreath = (range, splitJ, f1, f2) => {
      let maxGap = -Infinity;
      for (let f = f1; f < f2; f++) {
        const g = fragmentBreathGap(windowFragments[f], windowFragments[f + 1]);
        if (g > maxGap) maxGap = g;
      }
      if (maxGap > PAUSE_TIMEOUT_MS) return true;
      const sep = range.text.slice(segStrEnd[splitJ], segStrPos[splitJ + 1]);
      if (maxGap >= 280 && /[.!?。！？…]/u.test(sep)) return true;
      if (maxGap >= breathMs) {
        if (!isCJK) {
          const leftSlice = range.text.slice(range.textStart, segStrEnd[splitJ]).trim();
          const leftWords = leftSlice.split(/\s+/).filter(Boolean);
          const leftLast = cleanEdgeWord(leftSlice, false);
          if (leftWords.length < 2 || DANGLING_END_WORDS.has(leftLast)) return false;
        }
        return true;
      }
      return false;
    };

    const silenceSplit = [];
    for (const range of cueRanges) {
      let current = range;
      let splitFound = true;
      while (splitFound) {
        splitFound = false;
        for (let j = current.jStart; j < current.jEnd; j++) {
          const f1 = srcFragIdx[segToSrc[j]];
          const f2 = srcFragIdx[segToSrc[j + 1]];
          const wordBreak = isCJK || segStrEnd[j] < segStrPos[j + 1];
          if (f2 > f1 && wordBreak && shouldSplitAtBreath(current, j, f1, f2)) {
            const parts = splitRangeAt(current, j);
            if (parts.length === 2) {
              silenceSplit.push(parts[0]);
              current = parts[1];
              splitFound = true;
              break;
            }
          }
        }
      }
      silenceSplit.push(current);
    }

    const splitOversized = (range) => {
      const pieceText = range.text.slice(range.textStart, range.textEnd).trim();
      const len = subtitleTextLength(pieceText, isCJK);
      if (len <= maxLen * 1.35 || range.jEnd <= range.jStart) return [range];
      const totalChars = range.jEnd - range.jStart + 1;
      const loJ = range.jStart + Math.floor(totalChars * 0.25);
      const hiJ = range.jStart + Math.ceil(totalChars * 0.75);
      const findBest = (fromJ, toJ) => {
        let bestJ = -1;
        let bestScore = -Infinity;
        const mid = (range.jStart + range.jEnd) / 2;
        for (let j = fromJ; j < toJ; j++) {
          const sep = range.text.slice(segStrEnd[j], segStrPos[j + 1]);
          const wordBoundary = sep.length > 0;
          if (!wordBoundary && (!isCJK || (/[\x20-\x7e]/.test(segChars[j]) && /[\x20-\x7e]/.test(segChars[j + 1])))) {
            continue;
          }
          const f1 = srcFragIdx[segToSrc[j]];
          const f2 = srcFragIdx[segToSrc[j + 1]];
          let score = -Math.abs(j - mid) * 2;
          if (/[.!?。！？…]/.test(sep)) score += 800;
          else if (/[,;，；、：:—–]/.test(sep)) score += 500;
          if (f2 > f1) {
            score += 80 + Math.min(600, Math.max(0, fragmentBreathGap(windowFragments[f1], windowFragments[f2])));
          }
          if (!isCJK && wordBoundary) {
            const leftWord = cleanEdgeWord(range.text.slice(range.textStart, segStrEnd[j]), false);
            const rightWord = cleanEdgeWord(range.text.slice(segStrPos[j + 1], range.textEnd), true);
            if (SUBTITLE_PAUSE_WORDS.has(rightWord)) score += 180;
            if (DANGLING_END_WORDS.has(leftWord)) score -= 150;
          }
          if (score > bestScore) {
            bestScore = score;
            bestJ = j;
          }
        }
        return bestJ;
      };
      let bestJ = findBest(loJ, hiJ);
      if (bestJ < 0) bestJ = findBest(range.jStart, range.jEnd);
      if (bestJ < 0) return [range];
      const parts = splitRangeAt(range, bestJ);
      if (parts.length !== 2) return [range];
      return [...splitOversized(parts[0]), ...splitOversized(parts[1])];
    };

    const aligned = [];
    for (const range of silenceSplit) {
      for (const piece of splitOversized(range)) {
        const text = piece.text.slice(piece.textStart, piece.textEnd).trim();
        const startSrc = segToSrc[piece.jStart];
        const endSrc = segToSrc[piece.jEnd];
        const start = srcSubStart[startSrc];
        const end = Math.max(start + 100, srcSubEnd[endSrc]);
        const endFragIdx = srcFragIdx[endSrc];
        const endFrag = windowFragments[endFragIdx];
        const atFragTail = endSrc + 1 >= N || srcFragIdx[endSrc + 1] > endFragIdx;
        const rawEnd = atFragTail ? Math.max(end, endFrag.rawEnd ?? endFrag.end) : end;
        const tightEnd = atFragTail ? Math.min(end, endFrag.tightEnd ?? endFrag.end) : end;
        const speakerChange = Boolean(windowFragments[srcFragIdx[startSrc]]?.speakerChange);
        if (text) aligned.push(attachCueMeta({ start, end, text }, rawEnd, speakerChange, tightEnd));
      }
    }

    aligned.sort((a, b) => a.start - b.start);
    for (let i = 0; i < aligned.length - 1; i++) {
      if (aligned[i].end > aligned[i + 1].start) {
        if (aligned[i + 1].start > aligned[i].start + 50) {
          aligned[i].end = aligned[i + 1].start;
        } else {
          aligned[i + 1].start = aligned[i].end;
        }
      }
      if ((aligned[i].rawEnd ?? aligned[i].end) > aligned[i + 1].start) {
        attachCueMeta(aligned[i], aligned[i + 1].start, aligned[i].speakerChange);
      }
    }
    const valid = aligned.filter((c) => c.end > c.start && c.text);
    return mergeTinyOrphans(valid, isCJK);
  }

  function reconcileSegmentedCues(content, windowFragments, language = "") {
    if (!Array.isArray(windowFragments) || !windowFragments.length) return [];
    const rawText = String(content || "")
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    if (!rawText) throw responseFormatError("The AI segmentation output was empty.", rawText);

    let parsedCues = null;
    try {
      const json = JSON.parse(rawText);
      if (Array.isArray(json?.cues)) parsedCues = json.cues;
      else if (Array.isArray(json)) parsedCues = json;
    } catch {
      parsedCues = null;
    }
    if (!Array.isArray(parsedCues) || !parsedCues.length) {
      throw responseFormatError("The AI segmentation response contained no cues.", rawText);
    }

    const cueTexts = parsedCues
      .map((item) => (typeof item === "string" ? item : item?.t ?? item?.text ?? ""))
      .filter((text) => typeof text === "string" && text.trim());
    if (!cueTexts.length) {
      throw responseFormatError("The AI segmentation response contained no valid text cues.", rawText);
    }
    return alignSegmentedCues(cueTexts, windowFragments, language, rawText);
  }

  function requestAiSegmentation(windowFragments, language, settings) {
    const sample = windowFragments.slice(0, 10).map((f) => f.text).join(" ");
    const isCJK = isCjkSubtitleLanguage(language, sample);
    const systemPrompt = [
      "You are a subtitle segmentation expert. Segment the speech transcript into natural, readable sentence or clause cues in the ORIGINAL language.",
      "Rules (strict priority):",
      `1. Length & breath rhythm: Keep each cue concise — at most ${MAX_CUE_WORDS} words (or ${MAX_CUE_CHARS_CJK} characters for CJK). Split at [pause] whenever the preceding words already form a complete sentence or standalone clause; also split long sentences at natural clause boundaries (commas, conjunctions, [pause]).`,
      "2. Hard silence & speaker boundaries: [pause] indicates a short breath; [silence] indicates a clear breath/silence gap; [speaker] indicates a speaker change. NEVER merge words across [silence] or [speaker] into one cue, and NEVER include [pause], [silence], or [speaker] tags in your output.",
      "3. Avoid micro-flashes: Merge brief 1-2 word interjections or lead-ins (e.g. 'Yeah,', 'Oh,', 'Wait,') into the adjacent clause of the same speaker ONLY when there is no [pause], [silence], or [speaker] between them.",
      "4. Faithfulness: Do NOT translate, summarize, paraphrase, or omit any spoken words. Keep all original words in exact order.",
      "5. Punctuation & capitalization: Add natural punctuation (. ? ! ,) and capitalization in the source language.",
      'Return JSON: {"cues":["Sentence one.","Sentence two."]}.',
    ].join(" ");
    const transcript = formatFragmentsForSegmentation(windowFragments);
    const userContent = `Segment this ${isCJK ? "CJK " : ""}transcript (${language || "auto"}):\n${transcript}`;
    return sendProviderRequest(settings, {
      expectedFormat: '{"cues":["Sentence one.","Sentence two."]}',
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
            items: { type: "string" },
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
      "youtube-seg-v4",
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
    const mergedCues = cues.map((cue, index) =>
      attachCueMeta(
        {
          ...cue,
          translation: joinCaptionText(buckets[index]),
          done: true,
        },
        cue.rawEnd,
        cue.speakerChange,
      ),
    );
    return finalizeSubtitleCues(mergedCues);
  }
