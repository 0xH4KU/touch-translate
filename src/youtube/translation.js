  const VIDEO_SUMMARY_MEM = new Map();
  const PENDING_VIDEO_SUMMARIES = new Map();

  const SUBTITLE_PAUSE_WORDS = new Set([
    "actually", "also", "although", "and", "anyway", "as", "basically",
    "because", "but", "eventually", "frankly", "honestly", "hopefully",
    "however", "if", "instead", "just", "like", "literally", "maybe",
    "meanwhile", "nevertheless", "nonetheless", "now", "okay", "or",
    "otherwise", "perhaps", "personally", "probably", "right", "since",
    "so", "suddenly", "that", "then", "therefore", "though", "thus",
    "unless", "until", "well", "when", "where", "which", "while", "who",
  ]);
  const SUBTITLE_SIGN_RE = /^[[(♪]|^-\s|^>>/;
  const SUBTITLE_END_RE = /[.!?。！？…；;؟۔]["'’”)]?$/u;
  const CLAUSE_END_RE = /[,;，；、：:—–]["'’”)]?$/u;
  const PUNCT_ONLY_RE = /^[,.!?;:，。！？；：、…)'’"”\]}]+$/u;
  const CJK_CLAUSE_STARTERS_RE =
    /^(?:但是|不過|然而|因為|所以|如果|要是|而且|並且|然後|其實|けれど|しかし|だから|なので|そして|でも|だけど|それから|하지만|그래서|그런데|그리고)/;
  const JP_BUNSETSU_END_RE =
    /(?:[はがをにでとてやもへ、]|から|けど|けれど|ので|のに|たら|れば|ながら)$/u;
  const JP_DANGLING_END_RE = /[のこのそのあのどの]$/u;
  const DANGLING_END_WORDS = new Set([
    "a", "an", "the", "to", "of", "in", "on", "for", "with", "at", "by", "from",
    "my", "your", "his", "her", "its", "our", "their", "this", "that", "these", "those",
    "is", "are", "was", "were", "be", "been", "have", "has", "had", "do", "does", "did",
    "will", "would", "could", "should", "can", "may", "might", "i", "we", "they", "he", "she",
  ]);
  const NOISE_ONLY_RE =
    /^\[(?:music|applause|laughter|cheering|sighs?|groans?|silence|inaudible|音樂|音楽|拍手|笑声|笑聲)\]$|^[♪♫\s]+$/i;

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

  function estimateSpeechDurationMs(text) {
    const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text);
    if (cjk) {
      const units = text.replace(/\s+/g, "").length;
      return Math.min(2000, Math.max(360, units * 200 + 120));
    }
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words <= 1) return Math.min(700, Math.max(420, text.length * 75));
    return Math.min(2400, Math.max(words * 420, text.length * 75));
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
          rawCues: special.map((c) => ({ ...c })),
          format,
          preSegmented: format === "animated",
        };
      }
    }

    const useAsrOffsets = automatic || format === "scrolling-asr";
    const fragments = [];
    const rawEvents = [];
    const seen = new Map();
    for (let eventIndex = 0; eventIndex < data.events.length; eventIndex++) {
      const event = data.events[eventIndex];
      const hasSpokenSegs =
        Array.isArray(event?.segs) &&
        event.segs.some((seg) => typeof seg?.utf8 === "string" && seg.utf8.trim());
      if (event?.aAppend === 1 && !hasSpokenSegs) {
        if (Number.isFinite(event.tStartMs)) {
          for (const tail of [fragments.at(-1), rawEvents.at(-1)]) {
            if (tail && event.tStartMs >= tail.start + 600 && event.tStartMs < tail.end) {
              tail.end = event.tStartMs;
            }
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
      const eventPieces = [];
      pieces.forEach((piece, index) => {
        const speakerChange = /^(?:>>|-\s)/.test(piece.text.trim());
        const content = normalizeCaptionText(piece.text, hasWordOffsets);
        if (!content || NOISE_ONLY_RE.test(content)) return;
        eventPieces.push({ text: content, speakerChange });
        const start = event.tStartMs + piece.offset;
        const isLastPiece = index === pieces.length - 1;
        const nextBoundary = isLastPiece
          ? Math.max(start + 250, eventRawEnd)
          : event.tStartMs + pieces[index + 1].offset;
        // Apply speech-duration cap uniformly across all offset pieces so intra-event pauses appear.
        const end = hasWordOffsets
          ? Math.min(nextBoundary, start + estimateSpeechDurationMs(content))
          : Math.max(start + 1, nextBoundary);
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
      if (eventPieces.length) {
        const rawText = joinCaptionText(eventPieces);
        if (rawText) {
          const rawStart = event.tStartMs + (pieces[0]?.offset || 0);
          const rawEnd = Math.max(rawStart + 250, eventRawEnd);
          rawEvents.push(
            withCueFlag(
              { start: rawStart, end: rawEnd, text: rawText },
              "speakerChange",
              eventPieces[0].speakerChange,
            ),
          );
        }
      }
    }

    const valid = combineCaptionItems(fragments);
    if (!valid.length) throw new Error("This video has no usable captions.");
    const rawCues = combineCaptionItems(rawEvents);
    void language;
    return {
      fragments: valid,
      rawCues: rawCues.length ? rawCues : valid.map((f) => ({ ...f })),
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
    const minSoft = isCJK ? 6 : 3;
    const result = [];
    let buffer = [];
    let bufferLen = 0;

    const flushSlice = (count = buffer.length) => {
      if (count <= 0 || !buffer.length) return;
      const chunk = buffer.slice(0, count);
      const lastItem = chunk.at(-1);
      result.push(
        withCueFlag(
          { start: chunk[0].start, end: lastItem.end, text: joinCaptionText(chunk) },
          "speakerChange",
          chunk[0].speakerChange,
        ),
      );
      buffer = buffer.slice(count);
      bufferLen = buffer.reduce((sum, item) => sum + subtitleTextLength(item.text, isCJK), 0);
    };

    const bestSplitInBuffer = (nextFrag) => {
      const minK = Math.max(1, Math.floor(buffer.length * 0.35));
      const maxK = Math.max(minK, Math.min(buffer.length, Math.ceil(buffer.length * 0.85)));
      let bestK = buffer.length;
      let bestScore = -Infinity;
      for (let k = minK; k <= maxK; k++) {
        const left = buffer[k - 1];
        const right = k < buffer.length ? buffer[k] : nextFrag;
        const gap = Math.max(0, right.start - left.end);
        let score = Math.min(600, gap) + k * 0.5;
        if (CLAUSE_END_RE.test(left.text)) score += 320;
        const rFirst = cleanEdgeWord(right.text, true);
        const lLast = cleanEdgeWord(left.text, false);
        if (
          (!isCJK && SUBTITLE_PAUSE_WORDS.has(rFirst)) ||
          (isCJK && (CJK_CLAUSE_STARTERS_RE.test(right.text) || JP_BUNSETSU_END_RE.test(left.text)))
        ) {
          score += 180;
        }
        if ((!isCJK && DANGLING_END_WORDS.has(lLast)) || (isCJK && JP_DANGLING_END_RE.test(left.text))) {
          score -= 350;
        }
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
        const gap = frag.start - prev.end;
        const firstWord = cleanEdgeWord(text, true);
        const lastWord = cleanEdgeWord(prev.text, false);
        const hardBreak =
          frag.speakerChange ||
          SUBTITLE_END_RE.test(prev.text) ||
          gap >= HARD_PAUSE_MS ||
          SUBTITLE_SIGN_RE.test(text);
        const notDangling = isCJK
          ? !JP_DANGLING_END_RE.test(prev.text)
          : !DANGLING_END_WORDS.has(lastWord);
        const isStarter =
          (!isCJK && SUBTITLE_PAUSE_WORDS.has(firstWord)) ||
          (isCJK && CJK_CLAUSE_STARTERS_RE.test(text));
        const isJpBunsetsu = isCJK && JP_BUNSETSU_END_RE.test(prev.text);
        const elapsed = prev.end - buffer[0].start;
        const softBreak =
          notDangling &&
          ((bufferLen >= minSoft && (gap >= CLAUSE_PAUSE_MS || CLAUSE_END_RE.test(prev.text))) ||
            ((bufferLen >= (isCJK ? 12 : 6) || elapsed >= 2200) &&
              (gap >= 100 || isStarter || isJpBunsetsu)));
        if (hardBreak || softBreak) {
          flushSlice();
        } else if (
          bufferLen + fragLen > maxLength ||
          (buffer.length > 1 && frag.end - buffer[0].start > MAX_CUE_DURATION_MS)
        ) {
          flushSlice(bestSplitInBuffer(frag));
        }
      }
      buffer.push(withCueFlag({ start: frag.start, end: frag.end, text }, "speakerChange", frag.speakerChange));
      bufferLen += fragLen;
    }
    flushSlice();

    // Merge tiny orphan tokens only when spoken contiguously (<=180ms gap); never cross a real pause.
    const tinyLen = isCJK ? 2 : 1;
    for (let i = 0; i < result.length; ) {
      const cue = result[i];
      const len = subtitleTextLength(cue.text, isCJK);
      if (len > tinyLen || SUBTITLE_END_RE.test(cue.text) || SUBTITLE_SIGN_RE.test(cue.text)) {
        i += 1;
        continue;
      }
      const prev = i > 0 ? result[i - 1] : null;
      const next = i + 1 < result.length ? result[i + 1] : null;
      const prevGap = prev ? cue.start - prev.end : Infinity;
      const nextGap = next ? next.start - cue.end : Infinity;
      const canPrev =
        prev &&
        !cue.speakerChange &&
        !SUBTITLE_END_RE.test(prev.text) &&
        prevGap <= 180 &&
        subtitleTextLength(prev.text, isCJK) + len <= maxLength + 2;
      const canNext =
        next &&
        !next.speakerChange &&
        !SUBTITLE_SIGN_RE.test(next.text) &&
        nextGap <= 180 &&
        len + subtitleTextLength(next.text, isCJK) <= maxLength + 2;
      if (canPrev && (!canNext || prevGap <= nextGap)) {
        result[i - 1] = withCueFlag(
          { start: prev.start, end: cue.end, text: joinCaptionText([prev, cue]) },
          "speakerChange",
          prev.speakerChange,
        );
        result.splice(i, 1);
      } else if (canNext) {
        result[i] = withCueFlag(
          { start: cue.start, end: next.end, text: joinCaptionText([cue, next]) },
          "speakerChange",
          cue.speakerChange,
        );
        result.splice(i + 1, 1);
      } else {
        i += 1;
      }
    }
    return result;
  }

  function finalizeSubtitleCues(cues) {
    if (!Array.isArray(cues) || !cues.length) return [];
    const sorted = cues
      .filter((c) => c && Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start)
      .map((c) => withCueFlag({ ...c }, "speechEnd", c.speechEnd))
      .sort((a, b) => a.start - b.start);
    const finalized = [];
    for (let i = 0; i < sorted.length; i++) {
      const cue = sorted[i];
      const baseEnd = Number.isFinite(cue.speechEnd) ? cue.speechEnd : cue.end;
      const nextStart = i + 1 < sorted.length ? sorted[i + 1].start : Infinity;
      const speechEnd = Math.min(baseEnd, nextStart);
      if (speechEnd <= cue.start) continue;
      const targetEnd = Math.min(
        speechEnd + CUE_MAX_HOLD_MS,
        Math.max(speechEnd + CUE_READING_HOLD_MS, cue.start + CUE_MIN_READ_MS),
      );
      const end =
        nextStart - targetEnd > 0 && nextStart - targetEnd <= CUE_BRIDGE_GAP_MS
          ? nextStart
          : Math.min(nextStart, targetEnd);
      const out = withCueFlag({ ...cue, end }, "speechEnd", speechEnd);
      finalized.push(withCueFlag(out, "speakerChange", cue.speakerChange));
    }
    return finalized;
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
      "youtube-cue-v4",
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
      "Each item in \"cues\" may be a short phrase from continuous speech; translate ONLY the spoken content of that cue so it matches what is being said at that moment—never pull meaning from contextAfter into an earlier cue or repeat content already translated in contextBefore.",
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
    const mergedCues = cues.map((cue, index) => ({
      ...cue,
      translation: joinCaptionText(buckets[index]),
      done: true,
    }));
    return automatic ? finalizeSubtitleCues(mergedCues) : mergedCues;
  }
