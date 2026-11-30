  const SUBTITLE_PAUSE_WORDS = new Set([
    "actually", "also", "although", "and", "anyway", "as", "basically",
    "because", "but", "eventually", "frankly", "honestly", "hopefully",
    "however", "if", "instead", "just", "like", "literally", "maybe",
    "meanwhile", "nevertheless", "nonetheless", "now", "okay", "or",
    "otherwise", "perhaps", "personally", "probably", "right", "since",
    "so", "suddenly", "then", "therefore", "though", "thus", "unless",
    "until", "well", "when", "whenever", "where", "whereas", "which",
    "while", "who",
  ]);
  const SYNTACTIC_HANGER_EN_WORDS = new Set([
    "a", "an", "the", "to", "of", "in", "on", "at", "for", "with", "by",
    "from", "into", "about", "as", "than", "that", "which", "who", "whose",
    "and", "or", "nor", "is", "am", "are", "was", "were", "be", "been",
    "have", "has", "had", "do", "does", "did", "will", "would", "shall",
    "should", "can", "could", "may", "might", "must", "i", "you", "he",
    "she", "it", "we", "they", "my", "your", "his", "her", "its", "our",
    "their", "this", "these", "those", "not", "very", "too", "more", "most",
  ]);
  const CJK_HANGER_END_RE = /(?:[はがをにへでとのもやっ]|って|レベル|第|約|超)$/u;
  const CJK_CLAUSE_END_RE =
    /(?:ました|でした|ません|でしょう|だろう|ます|です|だろ|らん|ない|かな|っけ|よね|けど|けれど|から|ので|[ねよわぞぜ])$/u;
  const SUBTITLE_SIGN_RE = /^[[(♪]|^-\s|^>>/;
  const SENTENCE_BREAK_RE = /[,.。?？！!；;…؟۔\n]["'’”)]?$/u;
  const SENTENCE_END_HARD_RE = /[.?!。？！…]["'’”)]?$/u;
  const CLAUSE_PUNCT_END_RE = /[,;:，；：、]["'’”)]?$/u;
  const PUNCT_ONLY_RE = /^[,.!?;:，。！？；：、…)'’"”\]}]+$/u;
  const COMMON_EN_ABBREV_RE = /\b(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|eg|ie|e\.g|i\.e)\.$/i;
  const MUSIC_NOTES_ONLY_RE = /[♪♫🎵🎶]/gu;
  const UNSPACED_SCRIPT_END_RE =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]$/u;
  const UNSPACED_SCRIPT_START_RE =
    /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
  const CJK_TRAILING_PUNCT_RE = /[，。！？；：、」』）】…]$/u;
  const SPEAKER_LABEL_RE =
    /^(?:speaker|narrator|announcer|interviewer|host|guest|man|woman|male|female|person|voice|child|boy|girl)(?:\s+(?:\d+|[a-z]))?$/i;
  const NON_SPEECH_EN_RE =
    /^(?:(?:upbeat|soft|sad|calm|gentle|dramatic|suspenseful|intense|cheerful|slow|fast|loud|quiet|faint|light|heavy|background|instrumental|theme|intro|outro|classical|rock|jazz|pop|piano|guitar|electronic|ambient|ominous|tense|happy|melancholy|mysterious|energetic|relaxing|acoustic|orchestral|dark|bright|warm|playful)\s+)*(?:music|singing|humming|whistling|applause|applauding|clapping|claps?|laughter|laughs?|laughing|chuckles?|chuckling|giggles?|giggling|snickers?|cheering|cheers?|booing|sighs?|sighing|gasps?|gasping|groans?|groaning|coughs?|coughing|clears?\s+throat|sneezes?|sneezing|sniffs?|sniffing|sniffles?|yawns?|yawning|crying|sobs?|sobbing|weeping|screams?|screaming|shouts?|shouting|whispers?|whispering|mumbles?|mumbling|murmuring|panting|breathing|inhales?|exhales?|sound(?:\s+effects?)?|sfx|audio|noise|silence|silent|inaudible|unintelligible|indistinct|crosstalk|overlapping(?:\s+speech)?|foreign(?:\s+language)?|speaking\s+(?:in\s+)?(?:a\s+)?foreign(?:\s+language)?|bleep|beep|beeping|buzzing|static|bell(?:\s+ringing)?|ringing|doorbell|knocking|footsteps|clicking|typing|thud|crash|explosion|gunshot|sirens?|wind|rain|thunder|birds?\s+chirping|dog\s+barking|crowd|audience|no\s+audio|mute|muted)(?:\s+(?:playing|continues|continuing|fades|fading|stops|ends|starts|begins|out|in|off|away|loudly|softly|briefly|quietly))?$/i;
  const NON_SPEECH_CJK_RE =
    /^(?:音樂|音乐|背景音樂|背景音乐|輕音樂|轻音乐|掌聲|掌声|拍手|鼓掌|笑聲|笑声|大笑|輕笑|轻笑|歡呼|欢呼|嘆氣|叹气|歎氣|嘆息|咳嗽|哭聲|哭声|尖叫|靜音|静音|無聲|无声|音效|雜音|杂音|旁白|音楽|笑い|笑い声|歓声|ため息|咳|効果音|無音|음악|박수|웃음|환호|한숨|기침|효과음|무음)(?:\s*\d+)?$/;
  const STANDALONE_STAGE_DIR_PAREN_RE =
    /^(?:(?:[\p{L}\s'-]{1,40}\s+)?(?:playing|fading|fades|continues|stops|ringing|rings|barking|chirping|honking|slamming|slams|creaks|creaking|crying|laughing|cheering|clapping|sighing|coughing|whispering|shouting|screaming|speaking|singing|music|sound|noise|effect|effects|laughter|applause|cheers|groans|gasps|sighs|laughs|chuckles|booing|silence|bell|thunder|gunshot|footsteps|siren|sirens|beep|bleep|static|crosstalk|inaudible|unintelligible)|(?:speaking|talking|whispering|singing|shouting|laughing|crying|mumbling|murmuring|offscreen|off-screen|voiceover|voice-over|on\s+phone|on\s+radio|over\s+intercom)\b[\p{L}\s'-]{0,30})$/iu;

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
        /^[,.!?;:，。！？；：、…)'’\]}」』）】]/u.test(next) ||
        /^'(?:s|re|ve|ll|d|m|t)\b|^n't\b/i.test(next) ||
        /[[({「『（【“‘]$/u.test(text) ||
        CJK_TRAILING_PUNCT_RE.test(text) ||
        (UNSPACED_SCRIPT_END_RE.test(text) && (UNSPACED_SCRIPT_START_RE.test(next) || /^\d/.test(next))) ||
        (/\d$/.test(text) && UNSPACED_SCRIPT_START_RE.test(next));
      return text + (noSpace ? "" : " ") + next;
    }, "");
  }

  function cleanEdgeWord(text, first = true) {
    const parts = String(text || "").trim().split(/\s+/);
    const word = (first ? parts[0] : parts.at(-1)) || "";
    return word.toLowerCase().replace(/^["'‘“(]+|[,.;:!?'"”)]+$/g, "");
  }

  function isSyntacticHanger(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed || SENTENCE_END_HARD_RE.test(trimmed) || CLAUSE_PUNCT_END_RE.test(trimmed)) {
      return false;
    }
    if (CJK_HANGER_END_RE.test(trimmed)) return true;
    const lastWord = cleanEdgeWord(trimmed, false);
    return Boolean(lastWord && SYNTACTIC_HANGER_EN_WORDS.has(lastWord));
  }

  function isClauseBoundaryPair(leftText, rightText) {
    const left = String(leftText || "").trim();
    const right = String(rightText || "").trim();
    if (!left || !right) return false;
    if (CJK_CLAUSE_END_RE.test(left)) return true;
    const nextWord = cleanEdgeWord(right, true);
    return Boolean(nextWord && SUBTITLE_PAUSE_WORDS.has(nextWord));
  }

  function estimatePieceSpeechMs(content, isCJK) {
    const wordCount = subtitleTextLength(content, false);
    const charCount = subtitleTextLength(content, true);
    if (isCJK) {
      return Math.min(4800, Math.max(200, charCount * 160 + 80));
    }
    return Math.min(4800, Math.max(240, wordCount * 280 + Math.min(300, String(content || "").length * 25)));
  }

  function fragmentSpeechGap(prev, next) {
    if (!prev || !next) return 0;
    const prevEnd = Number.isFinite(prev.speechEnd) ? prev.speechEnd : prev.end;
    return next.start - prevEnd;
  }

  function splitCoarseInternalSentences(fragments) {
    if (!Array.isArray(fragments) || !fragments.length) return [];
    const out = [];
    for (const frag of fragments) {
      const text = String(frag?.text || "").trim();
      if (!frag?.coarse || text.length < 12 || !/[.!?。！？…]/.test(text)) {
        out.push(frag);
        continue;
      }
      const parts = [];
      let startPos = 0;
      const re = /([。！？…]+["'’”」』）】)]*|[?!]+["'’”)]*(?=\s|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])|\.(?=["'’”)]*\s+[A-Z\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])["'’”)]*)/gu;
      let match;
      while ((match = re.exec(text)) !== null) {
        const endPos = match.index + match[0].length;
        const candidate = text.slice(startPos, endPos).trim();
        const remaining = text.slice(endPos).trim();
        if (!candidate || !remaining) continue;
        if (match[0].startsWith(".") && (COMMON_EN_ABBREV_RE.test(candidate) || /\d\.$/.test(candidate))) {
          continue;
        }
        parts.push(candidate);
        startPos = endPos;
      }
      const tail = text.slice(startPos).trim();
      if (tail) parts.push(tail);
      if (parts.length <= 1) {
        out.push(frag);
        continue;
      }
      const totalSpan = Math.max(1, frag.end - frag.start);
      const weights = parts.map((p) => Math.max(1, comparableText(p).length || p.length));
      const totalWeight = weights.reduce((sum, w) => sum + w, 0);
      let cursor = frag.start;
      let accWeight = 0;
      for (let i = 0; i < parts.length; i++) {
        const isLast = i === parts.length - 1;
        accWeight += weights[i];
        const partStart = cursor;
        const rawEnd = isLast
          ? frag.end
          : frag.start + Math.round((totalSpan * accWeight) / totalWeight);
        const maxEnd = frag.end - (parts.length - 1 - i);
        const partEnd = isLast ? frag.end : Math.max(partStart + 1, Math.min(maxEnd, rawEnd));
        cursor = partEnd;
        const piece = withCueFlag(
          { start: partStart, end: partEnd, text: parts[i] },
          "speakerChange",
          i === 0 && Boolean(frag.speakerChange),
        );
        if (isLast && Number.isFinite(frag.speechEnd)) {
          withCueFlag(piece, "speechEnd", Math.max(partStart + 1, Math.min(partEnd, frag.speechEnd)));
        }
        out.push(piece);
      }
    }
    return out;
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
      return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(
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

  function isNonSpeechCueInner(inner) {
    const trimmed = String(inner || "").trim();
    if (!trimmed) return false;
    return (
      SPEAKER_LABEL_RE.test(trimmed) ||
      NON_SPEECH_EN_RE.test(trimmed) ||
      NON_SPEECH_CJK_RE.test(trimmed) ||
      trimmed.replace(MUSIC_NOTES_ONLY_RE, "").trim().length === 0
    );
  }

  function stripInlineCaptionNoise(text) {
    if (typeof text !== "string" || !text) return "";
    return text.replace(/(\[[^[\]]{1,48}\]|\([^()]{1,48}\))/g, (match, _group, offset, source) => {
      const inner = match.slice(1, -1).trim();
      if (!isNonSpeechCueInner(inner)) return match;
      if (offset > 0 && /[A-Za-z0-9_]/.test(source[offset - 1]) && !NON_SPEECH_CJK_RE.test(inner)) {
        return match;
      }
      return "";
    });
  }

  function isStandaloneCaptionNoise(text) {
    const trimmed = String(text || "").replace(MUSIC_NOTES_ONLY_RE, "").trim();
    if (!trimmed) return false;
    if (/^\[[^[\]]{1,60}\]$/.test(trimmed)) {
      const inner = trimmed.slice(1, -1).trim();
      if (!inner) return true;
      if (isNonSpeechCueInner(inner)) return true;
      return inner.length >= 2 && !/[0-9,;={}"'<>/*+\\]/.test(inner);
    }
    if (/^\([^()]{1,60}\)$/.test(trimmed)) {
      const inner = trimmed.slice(1, -1).trim();
      if (!inner) return true;
      if (isNonSpeechCueInner(inner)) return true;
      if (/[,;?!.={}"'0-9<>/*+\\]/.test(inner)) return false;
      return STANDALONE_STAGE_DIR_PAREN_RE.test(inner);
    }
    return false;
  }

  function filterCaptionNoiseEvents(events) {
    if (!Array.isArray(events)) return [];
    return events.map((event) => {
      if (!Array.isArray(event?.segs)) return event;
      const joinedRaw = event.segs.map((seg) => (typeof seg?.utf8 === "string" ? seg.utf8 : "")).join("");
      if (isStandaloneCaptionNoise(joinedRaw)) {
        return { ...event, segs: [] };
      }
      const preserveManualNewlines = event.aAppend !== 1;
      const filteredSegs = event.segs
        .map((seg) => ({
          ...seg,
          utf8: typeof seg?.utf8 === "string" ? stripInlineCaptionNoise(seg.utf8) : "",
        }))
        .filter((seg) => {
          if (seg.utf8.replace(MUSIC_NOTES_ONLY_RE, "").trim().length > 0) return true;
          return preserveManualNewlines && !/\S/.test(seg.utf8) && seg.utf8.includes("\n");
        });
      const hasSpoken = filteredSegs.some(
        (seg) => seg.utf8.replace(MUSIC_NOTES_ONLY_RE, "").trim().length > 0,
      );
      return { ...event, segs: hasSpoken ? filteredSegs : [] };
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
      if (ev.wpWinPosId === undefined || !Number.isFinite(ev.tStartMs)) continue;
      let set = byTime.get(ev.tStartMs);
      if (!set) {
        set = new Set();
        byTime.set(ev.tStartMs, set);
      }
      set.add(ev.wpWinPosId);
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
    let multiPosTimestamps = 0;
    for (const set of byTime.values()) {
      if (set.size > 1) {
        multiPosTimestamps += 1;
        if (multiPosTimestamps >= 3) return "karaoke";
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
        if (Number.isFinite(last.speechEnd) || Number.isFinite(item.speechEnd)) {
          const mergedSpeechEnd = Math.min(
            last.end,
            Math.max(last.speechEnd || last.end, item.speechEnd || item.end),
          );
          withCueFlag(last, "speechEnd", mergedSpeechEnd);
        }
        withCueFlag(last, "speakerChange", last.speakerChange || item.speakerChange);
        withCueFlag(last, "coarse", Boolean(last.coarse && item.coarse));
      } else if (last && item.start < last.end && item.text.startsWith(`${last.text} `)) {
        const remainder = item.text.slice(last.text.length).trim();
        last.end = Math.min(last.end, item.start);
        if (Number.isFinite(last.speechEnd) && last.speechEnd > last.end) {
          withCueFlag(last, "speechEnd", last.end);
        }
        if (remainder) {
          const nextItem = withCueFlag(
            { start: item.start, end: item.end, text: remainder },
            "speakerChange",
            item.speakerChange,
          );
          if (Number.isFinite(item.speechEnd)) withCueFlag(nextItem, "speechEnd", item.speechEnd);
          if (item.coarse) withCueFlag(nextItem, "coarse", true);
          combined.push(nextItem);
        }
      } else {
        const nextItem = withCueFlag(
          { start: item.start, end: item.end, text: item.text },
          "speakerChange",
          item.speakerChange,
        );
        if (Number.isFinite(item.speechEnd)) withCueFlag(nextItem, "speechEnd", item.speechEnd);
        if (item.coarse) withCueFlag(nextItem, "coarse", true);
        combined.push(nextItem);
      }
    }
    for (let i = 0; i < combined.length - 1; i++) {
      if (combined[i].end > combined[i + 1].start) {
        combined[i].end = combined[i + 1].start;
        if (Number.isFinite(combined[i].speechEnd) && combined[i].speechEnd > combined[i].end) {
          withCueFlag(combined[i], "speechEnd", combined[i].end);
        }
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
          hasWordOffsets: false,
        };
      }
    }

    const useAsrOffsets = automatic || format === "scrolling-asr";
    const fragments = [];
    const seen = new Map();
    let trackHasWordOffsets = false;
    for (let eventIndex = 0; eventIndex < filteredEvents.length; eventIndex++) {
      const event = filteredEvents[eventIndex];
      if (!Array.isArray(event?.segs) || !event.segs.length) continue;
      if (!Number.isFinite(event.tStartMs) || event.tStartMs < 0) continue;

      let nextTimedStart = null;
      let nextAppendStart = null;
      let nextSpokenStart = null;
      for (let j = eventIndex + 1; j < filteredEvents.length; j++) {
        const candidate = filteredEvents[j];
        const candidateStart = candidate?.tStartMs;
        if (!Number.isFinite(candidateStart)) continue;
        if (nextTimedStart === null && candidateStart > event.tStartMs) {
          nextTimedStart = candidateStart;
        }
        const hasSegs = Array.isArray(candidate?.segs) && candidate.segs.length > 0;
        if (hasSegs) {
          if (nextSpokenStart === null) nextSpokenStart = candidateStart;
          if (nextTimedStart !== null) break;
        } else if (candidate.aAppend === 1 && nextAppendStart === null && nextSpokenStart === null) {
          nextAppendStart = candidateStart;
        }
      }

      let durationMs = event.dDurationMs;
      if (durationMs === undefined) {
        if (nextTimedStart !== null) {
          durationMs = Math.min(5000, nextTimedStart - event.tStartMs);
        } else {
          const fallbackWords = Math.max(
            1,
            event.segs
              .map((s) => s?.utf8 || "")
              .join("")
              .trim()
              .split(/\s+/)
              .filter(Boolean).length,
          );
          durationMs = Math.max(1500, Math.min(5000, fallbackWords * 400 + 800));
        }
      }
      if (!Number.isFinite(durationMs) || durationMs <= 0) continue;
      const eventRawEnd = event.tStartMs + durationMs;

      const eventHasWordOffsets = event.segs.some((seg) => Number(seg?.tOffsetMs) > 0);
      if (eventHasWordOffsets) trackHasWordOffsets = true;
      const hasWordOffsets = useAsrOffsets || eventHasWordOffsets;
      const pieces = [];
      let lastOffset = 0;
      for (const seg of event.segs) {
        if (typeof seg?.utf8 !== "string") continue;
        if (!seg.utf8.trim()) {
          if (!hasWordOffsets && seg.utf8.includes("\n") && pieces.length) {
            pieces.at(-1).text += "\n";
          }
          continue;
        }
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
        const contentIsCjk = isCjkSubtitleLanguage(language, content);
        const isCoarsePiece = !eventHasWordOffsets && pieces.length === 1 && (automatic || format === "scrolling-asr");
        let end;
        let speechEnd;
        if (!isLastPiece) {
          end = event.tStartMs + pieces[index + 1].offset;
          speechEnd = end;
        } else if (format === "scrolling-asr") {
          const wordCount = subtitleTextLength(content, false);
          const charCount = subtitleTextLength(content, true);
          const isShortPiece = contentIsCjk ? charCount <= 6 : wordCount <= 2;
          const isWordOffsetPiece = pieces.length > 1 || piece.offset > 0 || eventHasWordOffsets;
          let capEnd = eventRawEnd;
          if (isShortPiece && isWordOffsetPiece) {
            const wordCapMs = Math.max(900, Math.min(1600, 450 + content.length * 90));
            capEnd = Math.min(capEnd, start + wordCapMs);
            if (nextAppendStart !== null && nextAppendStart > start + 300) {
              capEnd = Math.min(capEnd, nextAppendStart);
            }
          } else {
            const unitCount = contentIsCjk
              ? Math.max(1, Math.ceil(charCount / 3))
              : Math.max(1, wordCount);
            const sentenceCapMs = Math.max(1500, unitCount * 450 + 600);
            capEnd = Math.min(capEnd, start + sentenceCapMs);
          }
          if (nextSpokenStart !== null && nextSpokenStart > start) {
            capEnd = Math.min(capEnd, nextSpokenStart);
          }
          end = Math.max(start + 1, capEnd);
          // Only estimate tight acoustic speechEnd on short word-timed trailing pieces
          // whose scrolling-asr dDurationMs was inflated; never shrink multi-word line chunks.
          if (isShortPiece && isWordOffsetPiece) {
            let speechCap = Math.min(end, start + estimatePieceSpeechMs(content, contentIsCjk));
            if (nextAppendStart !== null && nextAppendStart > start + 180) {
              speechCap = Math.min(speechCap, nextAppendStart);
            }
            speechEnd = Math.max(start + 1, speechCap);
          }
        } else {
          end = Math.max(start + 1, eventRawEnd);
        }
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
        if (PUNCT_ONLY_RE.test(content) && fragments.length) {
          const prev = fragments.at(-1);
          prev.text += content;
          prev.end = Math.max(prev.end, end);
          if (Number.isFinite(speechEnd)) {
            withCueFlag(prev, "speechEnd", Math.min(prev.end, Math.max(prev.speechEnd || prev.start + 1, speechEnd)));
          }
          return;
        }
        const key = `${start}\u0000${content}`;
        if (seen.has(key)) {
          const existing = seen.get(key);
          existing.end = Math.max(existing.end, end);
          if (Number.isFinite(speechEnd)) {
            withCueFlag(existing, "speechEnd", Math.min(existing.end, Math.max(existing.speechEnd || existing.start + 1, speechEnd)));
          }
          withCueFlag(existing, "speakerChange", existing.speakerChange || speakerChange);
          return;
        }
        const fragment = withCueFlag({ start, end, text: content }, "speakerChange", speakerChange);
        if (Number.isFinite(speechEnd)) withCueFlag(fragment, "speechEnd", speechEnd);
        if (isCoarsePiece) withCueFlag(fragment, "coarse", true);
        seen.set(key, fragment);
        fragments.push(fragment);
        if (fragments.length > CAPTION_MAX_FRAGMENTS) {
          throw new Error("This caption track has too many fragments.");
        }
      });
    }

    const combinedValid = combineCaptionItems(fragments);
    const valid = automatic || format === "scrolling-asr"
      ? splitCoarseInternalSentences(combinedValid)
      : combinedValid;
    if (!valid.length) throw new Error("This video has no usable captions.");
    const scrolling =
      format === "scrolling-asr" ? parseScrollingAsrEvents(filteredEvents, language) : [];
    return {
      fragments: valid,
      scrollingCues: scrolling.length ? scrolling : valid.map((f) => ({ ...f })),
      format,
      preSegmented: false,
      hasWordOffsets: trackHasWordOffsets,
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
    const softPauseMinLen = isCJK ? 8 : 5;
    const clauseWordMinLen = isCJK ? 10 : 7;

    const grouped = [];
    let buffer = [];
    let bufferLen = 0;

    const flush = (items = buffer) => {
      if (!items.length) return;
      const last = items.at(-1);
      const cue = withCueFlag(
        {
          start: items[0].start,
          end: last.end,
          text: joinCaptionText(items),
        },
        "speakerChange",
        items[0].speakerChange,
      );
      if (Number.isFinite(last.speechEnd)) withCueFlag(cue, "speechEnd", last.speechEnd);
      grouped.push(cue);
      if (items === buffer) {
        buffer = [];
        bufferLen = 0;
      }
    };

    for (const frag of fragments) {
      const text = String(frag?.text || "").trim();
      if (!text) continue;
      const fragLen = subtitleTextLength(text, isCJK);
      const prev = buffer.at(-1);
      if (prev) {
        const gap = fragmentSpeechGap(prev, frag);
        const hardBreak =
          frag.speakerChange ||
          SUBTITLE_SIGN_RE.test(text) ||
          SENTENCE_END_HARD_RE.test(prev.text) ||
          gap > PAUSE_TIMEOUT_MS;
        const softBreak =
          bufferLen >= softPauseMinLen &&
          (gap >= 480 || CLAUSE_PUNCT_END_RE.test(prev.text));
        const clauseBreak =
          bufferLen >= clauseWordMinLen && isClauseBoundaryPair(prev.text, text);
        if (hardBreak || softBreak || clauseBreak) {
          flush();
        } else if (bufferLen + fragLen > maxLength) {
          // Avoid leaving a trailing syntactic hanger when hitting the length cap.
          let cut = buffer.length;
          while (cut > 1 && buffer.length - cut < 2 && isSyntacticHanger(buffer[cut - 1].text)) {
            cut -= 1;
          }
          if (cut < buffer.length) {
            const prefix = buffer.slice(0, cut);
            const carry = buffer.slice(cut);
            flush(prefix);
            buffer = carry;
            bufferLen = carry.reduce((sum, item) => sum + subtitleTextLength(item.text, isCJK), 0);
          } else {
            flush();
          }
        }
      }
      const copy = withCueFlag({ start: frag.start, end: frag.end, text }, "speakerChange", frag.speakerChange);
      if (Number.isFinite(frag.speechEnd)) withCueFlag(copy, "speechEnd", frag.speechEnd);
      buffer.push(copy);
      bufferLen += fragLen;
    }
    flush();

    if (grouped.length <= 1) return grouped;

    const minTarget = isCJK ? 8 : 4;
    const maxTarget = isCJK ? 25 : 15;
    const briefHardPunctMax = isCJK ? 20 : 12;
    const isMicroCue = (cue, len) =>
      cue.end - cue.start < MIN_STANDALONE_CUE_MS || len <= (isCJK ? 4 : 2);
    const keepBoundary = (left, right, leftLen, rightLen, combinedLen) => {
      const gap = fragmentSpeechGap(left, right);
      if (gap > PAUSE_TIMEOUT_MS) return true;
      if (gap >= 480 && !isMicroCue(left, leftLen) && !isMicroCue(right, rightLen)) return true;
      if (SUBTITLE_SIGN_RE.test(right.text) || Boolean(right.speakerChange)) return true;
      if (SENTENCE_END_HARD_RE.test(left.text)) {
        const allowBriefJoin = (isMicroCue(left, leftLen) || isMicroCue(right, rightLen)) &&
          combinedLen <= briefHardPunctMax;
        return !allowBriefJoin;
      }
      return false;
    };

    const rebalanced = [];
    for (let i = 0; i < grouped.length; i++) {
      let cur = withCueFlag({ ...grouped[i] }, "speakerChange", grouped[i].speakerChange);
      if (Number.isFinite(grouped[i].speechEnd)) withCueFlag(cur, "speechEnd", grouped[i].speechEnd);
      let curLen = subtitleTextLength(cur.text, isCJK);
      while (curLen < minTarget && i + 1 < grouped.length) {
        const next = grouped[i + 1];
        const nextLen = subtitleTextLength(next.text, isCJK);
        const combinedLen = curLen + nextLen;
        if (combinedLen > maxTarget || keepBoundary(cur, next, curLen, nextLen, combinedLen)) break;
        cur = withCueFlag(
          { start: cur.start, end: next.end, text: joinCaptionText([cur, next]) },
          "speakerChange",
          cur.speakerChange,
        );
        if (Number.isFinite(next.speechEnd)) withCueFlag(cur, "speechEnd", next.speechEnd);
        curLen = combinedLen;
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
      const combinedLen = prevLen + curLen;
      if (combinedLen > maxTarget || keepBoundary(prev, cur, prevLen, curLen, combinedLen)) continue;
      const merged = withCueFlag(
        { start: prev.start, end: cur.end, text: joinCaptionText([prev, cur]) },
        "speakerChange",
        prev.speakerChange,
      );
      if (Number.isFinite(cur.speechEnd)) withCueFlag(merged, "speechEnd", cur.speechEnd);
      rebalanced[i - 1] = merged;
      rebalanced.splice(i, 1);
    }

    return rebalanced;
  }

  function mergeOptionalTranslations(left, right) {
    const a = typeof left?.translation === "string" ? left.translation.trim() : "";
    const b = typeof right?.translation === "string" ? right.translation.trim() : "";
    if (a && b) return joinCaptionText([{ text: a }, { text: b }]);
    return a || b || "";
  }

  function postProcessAiCues(cues, language = "") {
    if (!Array.isArray(cues) || !cues.length) return [];
    const cleaned = [];
    for (const cue of cues) {
      const start = Number(cue?.start);
      const end = Number(cue?.end);
      const text = normalizeCaptionText(cue?.text ?? "", false);
      if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      const entry = { start, end, text };
      if (typeof cue?.translation === "string" && cue.translation.trim()) {
        entry.translation = normalizeCaptionText(cue.translation, false);
        entry.done = cue.done !== false;
        entry.failed = false;
      }
      cleaned.push(withCueFlag(entry, "speakerChange", Boolean(cue?.speakerChange)));
    }
    if (!cleaned.length) return [];

    cleaned.sort((a, b) => a.start - b.start || a.end - b.end);
    for (let i = 0; i < cleaned.length - 1; i++) {
      if (cleaned[i].end > cleaned[i + 1].start) {
        cleaned[i].end = cleaned[i + 1].start;
      }
    }
    const list = cleaned.filter((c) => c.end > c.start);
    if (list.length <= 1) return list;

    const sample = list.slice(0, 10).map((c) => c.text).join(" ");
    const isCJK = isCjkSubtitleLanguage(language, sample);
    const normalLimit = isCJK ? MAX_CUE_CHARS_CJK : MAX_CUE_WORDS;
    const briefOverflowLimit = isCJK ? 34 : 17;
    const maxBriefGapMs = Math.min(600, PAUSE_TIMEOUT_MS);

    const evaluateJoin = (left, right, allowOverflow) => {
      const gap = right.start - left.end;
      if (gap > maxBriefGapMs || gap > PAUSE_TIMEOUT_MS) return null;
      if (right.speakerChange || SUBTITLE_SIGN_RE.test(right.text)) return null;
      const mergedText = joinCaptionText([left, right]);
      const combinedLen = subtitleTextLength(mergedText, isCJK);
      const maxAllowed = allowOverflow ? briefOverflowLimit : normalLimit;
      if (combinedLen > maxAllowed) return null;
      return {
        text: mergedText,
        combinedLen,
        withinNormal: combinedLen <= normalLimit,
        crossesPunct: SENTENCE_END_HARD_RE.test(left.text),
        gap,
      };
    };

    const mergePair = (left, right, mergedText) => {
      const merged = { start: left.start, end: right.end, text: mergedText };
      const mergedTr = mergeOptionalTranslations(left, right);
      if (mergedTr) {
        merged.translation = mergedTr;
        merged.done = Boolean((left.done || !left.translation) && (right.done || !right.translation));
        merged.failed = false;
      }
      return withCueFlag(merged, "speakerChange", left.speakerChange);
    };

    let i = 0;
    while (i < list.length) {
      const cur = list[i];
      const dur = cur.end - cur.start;
      const curLen = subtitleTextLength(cur.text, isCJK);
      const underMinDur = dur < MIN_STANDALONE_CUE_MS;
      const isTinyShort =
        !underMinDur &&
        dur < 1200 &&
        (isCJK ? curLen < 4 : curLen < 2) &&
        !SENTENCE_END_HARD_RE.test(cur.text);
      if (!underMinDur && !isTinyShort) {
        i += 1;
        continue;
      }

      const leftOpt = i > 0 ? evaluateJoin(list[i - 1], cur, underMinDur) : null;
      const rightOpt = i + 1 < list.length ? evaluateJoin(cur, list[i + 1], underMinDur) : null;
      if (!leftOpt && !rightOpt) {
        i += 1;
        continue;
      }

      let pickLeft = Boolean(leftOpt && !rightOpt);
      if (leftOpt && rightOpt) {
        if (leftOpt.crossesPunct !== rightOpt.crossesPunct) {
          pickLeft = !leftOpt.crossesPunct;
        } else if (leftOpt.withinNormal !== rightOpt.withinNormal) {
          pickLeft = leftOpt.withinNormal;
        } else if (leftOpt.gap !== rightOpt.gap) {
          pickLeft = leftOpt.gap < rightOpt.gap;
        } else {
          pickLeft = leftOpt.combinedLen <= rightOpt.combinedLen;
        }
      }

      if (pickLeft) {
        list[i - 1] = mergePair(list[i - 1], cur, leftOpt.text);
        list.splice(i, 1);
      } else {
        list[i] = mergePair(cur, list[i + 1], rightOpt.text);
        list.splice(i + 1, 1);
      }
    }

    return list;
  }

  function formatContextText(items) {
    if (!Array.isArray(items) || !items.length) return "";
    const normalized = items
      .map((item) => ({ text: normalizeText(typeof item === "string" ? item : item?.text || "") }))
      .filter((item) => item.text);
    return normalized.length ? joinCaptionText(normalized) : "";
  }

  function formatFragmentsForAi(windowFragments, contextBefore = [], contextAfter = []) {
    const frags = Array.isArray(windowFragments) ? windowFragments : [];
    const blocks = [];
    let current = [];
    const flushCurrent = () => {
      if (!current.length) return;
      const prefix = current[0].speakerChange ? "[SPK] " : "";
      blocks.push(`${prefix}${joinCaptionText(current)}`);
      current = [];
    };
    for (let i = 0; i < frags.length; i++) {
      const frag = frags[i];
      const text = normalizeText(frag?.text || "");
      if (!text) continue;
      if (current.length) {
        const gap = Math.round(frags[i].start - frags[i - 1].end);
        if (gap > 1500) {
          flushCurrent();
          blocks.push(`[PAUSE ${gap}ms]`);
        } else if (frag?.speakerChange) {
          flushCurrent();
        }
      }
      current.push({ text, speakerChange: Boolean(frag?.speakerChange) });
    }
    flushCurrent();

    const sections = [];
    const beforeText = formatContextText(contextBefore);
    if (beforeText) {
      sections.push(`BEFORE (read-only context, do NOT include in output):\n${beforeText}`);
    }
    if (blocks.length) {
      sections.push(`TRANSCRIPT:\n${blocks.join("\n")}`);
    }
    const afterText = formatContextText(contextAfter);
    if (afterText) {
      sections.push(`AFTER (read-only context, do NOT include in output):\n${afterText}`);
    }
    return sections.join("\n\n");
  }

  function buildCharTimeline(windowFragments) {
    const chars = [];
    const entries = [];
    const fragRanges = [];
    for (let fragIdx = 0; fragIdx < windowFragments.length; fragIdx++) {
      const frag = windowFragments[fragIdx];
      const fChars = Array.from(comparableText(frag?.text || ""));
      const charStart = chars.length;
      if (fChars.length > 0 && Number.isFinite(frag?.start) && Number.isFinite(frag?.end) && frag.end > frag.start) {
        const span = frag.end - frag.start;
        for (let j = 0; j < fChars.length; j++) {
          const isFirst = j === 0;
          const isLast = j === fChars.length - 1;
          const cStart = isFirst ? frag.start : frag.start + Math.round((span * j) / fChars.length);
          const rawEnd = isLast ? frag.end : frag.start + Math.round((span * (j + 1)) / fChars.length);
          const cEnd = isLast ? frag.end : Math.min(frag.end, Math.max(cStart + 1, rawEnd));
          chars.push(fChars[j]);
          entries.push({ start: cStart, end: cEnd, fragIdx });
        }
      }
      fragRanges.push({ charStart, charEnd: chars.length });
    }
    return { chars, entries, fragRanges };
  }

  function alignCharSequences(sourceChars, targetChars) {
    const M = sourceChars.length;
    const K = targetChars.length;
    if (M === K && sourceChars.every((ch, idx) => ch === targetChars[idx])) {
      const tToS = new Int32Array(K + 1);
      for (let j = 0; j <= K; j++) tToS[j] = j;
      return { tToS, matches: M };
    }

    const useBanded = M * K > 500000;
    const band = useBanded ? Math.max(64, Math.abs(M - K) + 64) : Math.max(M, K) + 1;
    const width = useBanded ? band * 2 + 1 : K + 1;
    const NEG_INF = -1000000000;
    const prevRow = new Int32Array(width);
    const curRow = new Int32Array(width);
    const dir = new Uint8Array((M + 1) * width);

    const colToIdx = (i, j) => (useBanded ? j - i + band : j);
    const inBand = (i, j) => {
      if (j < 0 || j > K) return false;
      return !useBanded || Math.abs(j - i) <= band;
    };

    prevRow.fill(NEG_INF);
    for (let j = 0; j <= K; j++) {
      if (!inBand(0, j)) continue;
      const idx = colToIdx(0, j);
      prevRow[idx] = -j;
      if (j > 0) dir[idx] = 3;
    }

    for (let i = 1; i <= M; i++) {
      curRow.fill(NEG_INF);
      const jMin = useBanded ? Math.max(0, i - band) : 0;
      const jMax = useBanded ? Math.min(K, i + band) : K;
      const rowOffset = i * width;
      for (let j = jMin; j <= jMax; j++) {
        const idx = colToIdx(i, j);
        let best = NEG_INF;
        let move = 2;
        if (inBand(i - 1, j)) {
          const up = prevRow[colToIdx(i - 1, j)] - 1;
          if (up > best) {
            best = up;
            move = 2;
          }
        }
        if (j > 0 && inBand(i, j - 1)) {
          const left = curRow[colToIdx(i, j - 1)] - 1;
          if (left > best) {
            best = left;
            move = 3;
          }
        }
        if (j > 0 && inBand(i - 1, j - 1)) {
          const diag =
            prevRow[colToIdx(i - 1, j - 1)] + (sourceChars[i - 1] === targetChars[j - 1] ? 2 : -1);
          if (diag >= best) {
            best = diag;
            move = 1;
          }
        }
        curRow[idx] = best;
        dir[rowOffset + idx] = move;
      }
      prevRow.set(curRow);
    }

    const tToS = new Int32Array(K + 1);
    tToS[0] = 0;
    tToS[K] = M;
    let i = M;
    let j = K;
    let matches = 0;
    while (i > 0 || j > 0) {
      const move = inBand(i, j) ? dir[i * width + colToIdx(i, j)] : i > j ? 2 : 3;
      if (move === 1 && i > 0 && j > 0) {
        if (sourceChars[i - 1] === targetChars[j - 1]) matches += 1;
        i -= 1;
        j -= 1;
        tToS[j] = i;
      } else if (move === 2 && i > 0) {
        i -= 1;
        if (j < K) tToS[j] = i;
      } else if (j > 0) {
        j -= 1;
        tToS[j] = i;
      } else {
        i -= 1;
      }
    }
    tToS[0] = 0;
    tToS[K] = M;
    return { tToS, matches };
  }

  function alignSegmentedCues(windowFragments, rawItems, language = "", options = {}) {
    if (!Array.isArray(windowFragments) || !windowFragments.length) return [];
    const requireTranslation = Boolean(options?.requireTranslation);
    const rawDiagnostic = options?.rawText || "";
    const normalized = [];
    for (const item of rawItems || []) {
      const src = normalizeCaptionText(
        typeof item === "string" ? item : item?.src ?? item?.t ?? item?.text ?? "",
        false,
      );
      const tr =
        typeof item === "object" && item !== null
          ? normalizeCaptionText(item?.tr ?? item?.translation ?? "", false)
          : "";
      if (!src) {
        throw responseFormatError("AI segmentation cue is missing source text.", rawDiagnostic);
      }
      if (requireTranslation && !tr) {
        throw responseFormatError("AI segment-and-translate cue is missing translation text.", rawDiagnostic);
      }
      normalized.push({ src, tr, chars: Array.from(comparableText(src)) });
    }
    if (!normalized.length) {
      throw responseFormatError("The AI segmentation response contained no cues.", rawDiagnostic);
    }

    const timeline = buildCharTimeline(windowFragments);
    const M = timeline.chars.length;
    const winStart = windowFragments[0].start;
    const winEnd = windowFragments.at(-1).end;

    if (M === 0) {
      const span = Math.max(1, winEnd - winStart);
      let cursor = winStart;
      const fallbackMapped = normalized.map((item, idx) => {
        const isLast = idx === normalized.length - 1;
        const nextEnd = isLast
          ? winEnd
          : Math.min(winEnd, Math.max(cursor + 1, winStart + Math.round((span * (idx + 1)) / normalized.length)));
        const cue = { start: cursor, end: nextEnd, text: item.src };
        if (item.tr) {
          cue.translation = item.tr;
          cue.done = true;
          cue.failed = false;
        }
        cursor = nextEnd;
        return cue;
      });
      return postProcessAiCues(fallbackMapped, language);
    }

    const targetChars = [];
    const cuts = [0];
    for (const item of normalized) {
      for (const ch of item.chars) targetChars.push(ch);
      cuts.push(targetChars.length);
    }
    const K = targetChars.length;
    if (K === 0) {
      throw responseFormatError("Segmented cues contained no comparable characters.", rawDiagnostic);
    }
    if (M >= 10 && (K < M * 0.55 || K > M * 1.65)) {
      throw responseFormatError("Segmented cues diverged significantly from source length.", rawDiagnostic);
    }

    const { tToS, matches } = alignCharSequences(timeline.chars, targetChars);
    if (M >= 10 && matches / Math.max(M, K) < 0.55) {
      throw responseFormatError("Segmented cues did not match the source transcript.", rawDiagnostic);
    }

    const fragBoundaries = new Set([0, M]);
    for (const range of timeline.fragRanges) {
      fragBoundaries.add(range.charStart);
      fragBoundaries.add(range.charEnd);
    }

    const mappedCuts = new Array(cuts.length).fill(0);
    mappedCuts[0] = 0;
    mappedCuts[cuts.length - 1] = M;
    for (let i = 1; i < cuts.length - 1; i++) {
      let pos = tToS[cuts[i]];
      if (!fragBoundaries.has(pos)) {
        if (pos > mappedCuts[i - 1] && fragBoundaries.has(pos - 1)) pos -= 1;
        else if (pos + 1 <= M && fragBoundaries.has(pos + 1)) pos += 1;
      }
      mappedCuts[i] = Math.max(mappedCuts[i - 1], Math.min(M, pos));
    }

    const deadAirMs = 2200;
    const mapped = [];
    for (let i = 0; i < normalized.length; i++) {
      let pStart = mappedCuts[i];
      let pEnd = mappedCuts[i + 1];
      if (pEnd <= pStart) {
        if (pStart < M) pEnd = pStart + 1;
        else if (pStart > 0) pStart = pEnd - 1;
        else continue;
      }
      let fStart = timeline.entries[pStart].fragIdx;
      let fEnd = timeline.entries[pEnd - 1].fragIdx;

      // Clamp dead-air silence spans (>2.2s) to the dominant side without discarding the window.
      for (let k = fStart; k < fEnd; k++) {
        if (windowFragments[k + 1].start - windowFragments[k].end > deadAirMs) {
          const splitChar = timeline.fragRanges[k].charEnd;
          const leftCount = Math.max(0, splitChar - pStart);
          const rightCount = Math.max(0, pEnd - splitChar);
          if (leftCount >= rightCount && splitChar > pStart) {
            pEnd = splitChar;
            fEnd = k;
            break;
          } else if (splitChar < pEnd) {
            pStart = splitChar;
            fStart = k + 1;
          }
        }
      }

      const start = timeline.entries[pStart].start;
      const end = timeline.entries[pEnd - 1].end;
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      const cue = { start, end, text: normalized[i].src };
      if (normalized[i].tr) {
        cue.translation = normalized[i].tr;
        cue.done = true;
        cue.failed = false;
      }
      mapped.push(withCueFlag(cue, "speakerChange", Boolean(windowFragments[fStart]?.speakerChange)));
    }

    const processed = postProcessAiCues(mapped, language);
    if (!processed.length) {
      throw responseFormatError("AI segmentation produced no valid cues.", rawDiagnostic);
    }
    return processed;
  }

  function parseAiJsonPayload(content) {
    let rawText = String(content || "").trim();
    const thinkMatch = /<\/think>([\s\S]*)/i.exec(rawText);
    if (thinkMatch) rawText = thinkMatch[1].trim();
    rawText = rawText
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .trim()
      .replace(/^```(?:json)?\r?\n?/i, "")
      .replace(/\r?\n?```$/i, "")
      .trim();
    if (!rawText) throw responseFormatError("The AI segmentation output was empty.", rawText);
    let json;
    try {
      json = JSON.parse(rawText);
    } catch (error) {
      throw responseFormatError(`AI segmentation JSON error: ${error.message}`, rawText);
    }
    const parsedCues = Array.isArray(json?.cues) ? json.cues : Array.isArray(json) ? json : null;
    if (!Array.isArray(parsedCues) || !parsedCues.length) {
      throw responseFormatError("The AI segmentation response contained no cues.", rawText);
    }
    return { parsedCues, rawText };
  }

  function reconcileSegmentedCues(content, windowFragments, language = "", options = {}) {
    if (!Array.isArray(windowFragments) || !windowFragments.length) return [];
    const { parsedCues, rawText } = parseAiJsonPayload(content);
    return alignSegmentedCues(windowFragments, parsedCues, language, {
      ...options,
      rawText,
    });
  }

  function reconstructWindowCuesFromTimestamps(windowFragments, cachedSpecs) {
    if (!Array.isArray(windowFragments) || !windowFragments.length || !Array.isArray(cachedSpecs) || !cachedSpecs.length) {
      return [];
    }
    const cues = [];
    for (const spec of cachedSpecs) {
      const start = Number(spec?.s);
      const end = Number(spec?.e);
      const tr = typeof spec?.tr === "string" ? spec.tr.trim() : "";
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !tr) return [];
      const pieces = [];
      let speakerChange = false;
      for (const frag of windowFragments) {
        if (frag.end <= start) continue;
        if (frag.start >= end) break;
        const text = String(frag.text || "");
        if (!text) continue;
        if (frag.start >= start && frag.end <= end) {
          if (!pieces.length && frag.speakerChange) speakerChange = true;
          pieces.push({ text });
        } else {
          const fragDur = Math.max(1, frag.end - frag.start);
          const chars = Array.from(text);
          const from = Math.max(0, Math.min(chars.length, Math.round((chars.length * Math.max(0, start - frag.start)) / fragDur)));
          const to = Math.max(from, Math.min(chars.length, Math.round((chars.length * Math.min(fragDur, end - frag.start)) / fragDur)));
          const sliced = chars.slice(from, to).join("").trim();
          if (sliced) {
            if (!pieces.length && from === 0 && frag.speakerChange) speakerChange = true;
            pieces.push({ text: sliced });
          }
        }
      }
      const reconstructed = joinCaptionText(pieces).trim();
      if (!reconstructed) return [];
      cues.push(
        withCueFlag(
          { start, end, text: reconstructed, translation: tr, done: true, failed: false },
          "speakerChange",
          speakerChange,
        ),
      );
    }
    return cues;
  }

  function subtitleThinkingLevelFor(settings) {
    const configured =
      typeof thinkingLevelFor === "function"
        ? thinkingLevelFor(settings)
        : settings?.thinkingLevel || "low";
    return configured === "minimal" ? "minimal" : "low";
  }

  function segmentationCacheKey(windowFragments, language, settings) {
    return hashString64(
      [
        "youtube-seg-v9",
        settings.apiFormat || "chat-completions",
        settings.baseURL,
        settings.model,
        subtitleThinkingLevelFor(settings),
        language || "",
        formatFragmentsForAi(windowFragments),
      ].join("\u0000"),
    );
  }

  function windowTranslationCacheKey(windowFragments, language, settings) {
    return hashString64(
      [
        "youtube-win-seg-tr-v1",
        settings.apiFormat || "chat-completions",
        settings.baseURL,
        settings.model,
        settings.targetLanguage || "",
        subtitleThinkingLevelFor(settings),
        language || "",
        formatFragmentsForAi(windowFragments),
      ].join("\u0000"),
    );
  }

  function requestAiSegmentAndTranslate(windowFragments, language, settings, options = {}) {
    const targetLanguage = settings?.targetLanguage || "zh-TW";
    const thinkingLevel = subtitleThinkingLevelFor(settings);
    const systemPrompt = [
      `You are a subtitle segmentation and ${targetLanguage} translation expert.`,
      `Split the raw speech transcript in TRANSCRIPT into natural, complete, readable subtitle cues in the ORIGINAL language ("src"), and translate each cue into idiomatic spoken ${targetLanguage} ("tr"; zh-TW means idiomatic Taiwan Traditional Chinese).`,
      "",
      "## Input",
      "- `TRANSCRIPT` contains spoken text from one playback window, with `[PAUSE Xms]` marking long pauses (>1500ms) and `[SPK]` marking speaker changes.",
      "- Optional `BEFORE` and `AFTER` blocks are read-only context for continuity — NEVER include or translate them in output cues.",
      "",
      "## Rules",
      `1. **Clean sentence & clause boundaries**: Put one complete sentence per cue whenever it fits within ${MAX_CUE_WORDS} words (or ${MAX_CUE_CHARS_CJK} characters for Chinese, Japanese, Korean, and unspaced scripts).`,
      "   - NEVER mix the end of one sentence with the start of the next sentence in the same cue (e.g. NEVER output `...brain. At first, I just`).",
      "   - NEVER break mid-phrase or leave a dangling modifier, determiner, preposition, or verb prefix at the end of a cue (e.g. NEVER end on `I just`, `into these`, or `of dopamine`).",
      "   - When a single sentence exceeds the length limit, split it at a natural clause boundary (comma, conjunction, prepositional phrase) so halves stay balanced and grammatically coherent.",
      "2. **Pauses and speakers**: ALWAYS start a new cue at `[SPK]`. Use `[PAUSE ...]` as a boundary between separate sentences, but if a speaker paused mid-phrase, keep the incomplete phrase together with its continuation so the sentence stays intact.",
      "3. **Faithful `src` in original language**: Cover ALL spoken words in `TRANSCRIPT` in exact original order — only add natural punctuation and capitalization in the original language. Never omit, reorder, paraphrase, or translate `src`.",
      `4. **Natural 1-to-1 ` + "`tr`" + `**: Translate each cue's own ` + "`src`" + ` into natural, concise spoken ${targetLanguage} matching that cue's timing and tone. Preserve names, numbers, negation, and humor. Never pull words from neighboring cues or leave foreign prose untranslated.`,
      '5. **Output ONLY JSON**: `{"cues":[{"src":"...","tr":"..."}]}` with no extra text.',
    ].join("\n");
    const payload = formatFragmentsForAi(
      windowFragments,
      options?.contextBefore,
      options?.contextAfter,
    );
    const userContent = `Segment and translate these subtitles:\n\n${payload}`;
    return sendProviderRequest(settings, {
      expectedFormat: '{"cues":[{"src":"Hello world.","tr":"你好世界。"}]}',
      schemaName: "youtube_segment_and_translate",
      allowGenericSchemaFallback: true,
      retryInvalidOutput: true,
      thinkingLevelOverride: thinkingLevel,
      systemPrompt,
      userContent,
      geminiParts: [{ text: userContent }],
      parseResponse: (content) =>
        reconcileSegmentedCues(content, windowFragments, language, { requireTranslation: true }),
      schema: {
        type: "object",
        properties: {
          cues: {
            type: "array",
            items: {
              type: "object",
              properties: {
                src: { type: "string" },
                tr: { type: "string" },
              },
              required: ["src", "tr"],
              additionalProperties: false,
            },
          },
        },
        required: ["cues"],
        additionalProperties: false,
      },
    });
  }

  function requestAiSegmentation(windowFragments, language, settings, options = {}) {
    const thinkingLevel = subtitleThinkingLevelFor(settings);
    const systemPrompt = [
      "You are a subtitle segmentation expert. Split the spoken transcript in TRANSCRIPT into natural, complete subtitle cues in the ORIGINAL language.",
      `- Keep each cue at most ${MAX_CUE_WORDS} words (or ${MAX_CUE_CHARS_CJK} characters for Chinese, Japanese, Korean, and unspaced scripts). Split long sentences at natural clause boundaries.`,
      "- NEVER merge across `[PAUSE ...]` or `[SPK]` markers.",
      "- Cover ALL spoken words in `TRANSCRIPT` in exact original order, only adding natural punctuation and capitalization. Never include `BEFORE` or `AFTER` context.",
      '- Return ONLY JSON: {"cues":["Hello world.","Next sentence."]}.',
    ].join("\n");
    const payload = formatFragmentsForAi(
      windowFragments,
      options?.contextBefore,
      options?.contextAfter,
    );
    const userContent = `Re-segment these subtitles:\n\n${payload}`;
    return sendProviderRequest(settings, {
      expectedFormat: '{"cues":["Hello world."]}',
      schemaName: "youtube_segmentation_cues",
      allowGenericSchemaFallback: true,
      retryInvalidOutput: true,
      thinkingLevelOverride: thinkingLevel,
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

  function parseSubtitleTranslations(content, expectedLength) {
    let raw = String(content || "").trim();
    const thinkMatch = /<\/think>([\s\S]*)/i.exec(raw);
    if (thinkMatch) raw = thinkMatch[1].trim();
    raw = raw
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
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

  function subtitleCueCacheKey(text, settings, sourceLanguage = "") {
    return translationCacheKey(`${sourceLanguage || ""}\u0000${text}`, settings, "youtube-cue-v7");
  }

  function requestSubtitleTranslation(input, settings) {
    const cues = Array.isArray(input)
      ? input.map((item) => (typeof item === "string" ? item : item?.text || ""))
      : (input?.cues || []).map((item) => (typeof item === "string" ? item : item?.text || ""));
    const contextBefore = (!Array.isArray(input) && input?.contextBefore) || [];
    const contextAfter = (!Array.isArray(input) && input?.contextAfter) || [];

    const systemParts = [
      `You are a professional native ${settings.targetLanguage} subtitle translator.`,
      `Use natural spoken rhythm and idiomatic ${settings.targetLanguage} phrasing (zh-TW means idiomatic Taiwan Traditional Chinese). Avoid stiff word-for-word literal translations.`,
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
    const srcList = Array.isArray(sourceFragments) ? sourceFragments : [];
    const tgtList = Array.isArray(targetFragments) ? targetFragments : [];
    const cues = automatic
      ? optimizeSubtitles(srcList, language)
      : srcList.map((f) => ({ ...f }));
    const buckets = cues.map(() => []);
    for (const target of tgtList) {
      if (!Number.isFinite(target?.start) || !Number.isFinite(target?.end) || target.end <= target.start) {
        continue;
      }
      let bestIdx = -1;
      let bestOverlap = 0;
      let bestScore = 0;
      const targetDur = Math.max(1, target.end - target.start);
      const mid = (target.start + target.end) / 2;
      const matchedIndices = new Set();
      for (let i = 0; i < cues.length; i++) {
        const cue = cues[i];
        const overlap = Math.min(cue.end, target.end) - Math.max(cue.start, target.start);
        if (overlap <= 0) continue;
        const cueDur = Math.max(1, cue.end - cue.start);
        if (overlap / cueDur >= 0.5) {
          matchedIndices.add(i);
        }
        const ratio = overlap / Math.min(cueDur, targetDur);
        const containsMid = mid >= cue.start && mid <= cue.end ? 1 : 0;
        const score = overlap * 10 + containsMid * 5 + ratio;
        if (
          (containsMid || ratio >= 0.4) &&
          (overlap > bestOverlap || (overlap === bestOverlap && score > bestScore))
        ) {
          bestOverlap = overlap;
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) matchedIndices.add(bestIdx);
      for (const idx of matchedIndices) {
        buckets[idx].push(target);
      }
    }
    return cues.map((cue, index) => ({
      ...cue,
      translation: joinCaptionText(buckets[index]),
      done: true,
    }));
  }
