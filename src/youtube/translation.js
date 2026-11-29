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
  const SENTENCE_END_HARD_RE = /[.?!。？！…]["'’”)]?$/u;
  const PUNCT_ONLY_RE = /^[,.!?;:，。！？；：、…)'’"”\]}]+$/u;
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
        let end;
        if (!isLastPiece) {
          end = event.tStartMs + pieces[index + 1].offset;
        } else if (format === "scrolling-asr") {
          const contentIsCjk = isCjkSubtitleLanguage(language, content);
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
        } else {
          end = Math.max(start + 1, eventRawEnd);
        }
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
    const maxTarget = isCJK ? 25 : 15;
    const hardPunctMax = isCJK ? 20 : 12;
    const keepBoundary = (left, right, combinedLen) =>
      right.start - left.end > PAUSE_TIMEOUT_MS ||
      SUBTITLE_SIGN_RE.test(right.text) ||
      Boolean(right.speakerChange) ||
      (SENTENCE_END_HARD_RE.test(left.text) && combinedLen > hardPunctMax);

    const rebalanced = [];
    for (let i = 0; i < grouped.length; i++) {
      let cur = withCueFlag({ ...grouped[i] }, "speakerChange", grouped[i].speakerChange);
      let curLen = subtitleTextLength(cur.text, isCJK);
      while (curLen < minTarget && i + 1 < grouped.length) {
        const next = grouped[i + 1];
        const nextLen = subtitleTextLength(next.text, isCJK);
        const combinedLen = curLen + nextLen;
        if (combinedLen > maxTarget || keepBoundary(cur, next, combinedLen)) break;
        cur = withCueFlag(
          { start: cur.start, end: next.end, text: joinCaptionText([cur, next]) },
          "speakerChange",
          cur.speakerChange,
        );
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
      if (combinedLen > maxTarget || keepBoundary(prev, cur, combinedLen)) continue;
      rebalanced[i - 1] = withCueFlag(
        { start: prev.start, end: cur.end, text: joinCaptionText([prev, cur]) },
        "speakerChange",
        prev.speakerChange,
      );
      rebalanced.splice(i, 1);
    }

    return rebalanced;
  }

  function postProcessAiCues(cues, language = "") {
    if (!Array.isArray(cues) || !cues.length) return [];
    const cleaned = [];
    for (const cue of cues) {
      const start = Number(cue?.start);
      const end = Number(cue?.end);
      const text = normalizeCaptionText(cue?.text ?? "", false);
      if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      cleaned.push(withCueFlag({ start, end, text }, "speakerChange", Boolean(cue?.speakerChange)));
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
        const prev = list[i - 1];
        list[i - 1] = withCueFlag(
          { start: prev.start, end: cur.end, text: leftOpt.text },
          "speakerChange",
          prev.speakerChange,
        );
        list.splice(i, 1);
      } else {
        const next = list[i + 1];
        list[i] = withCueFlag(
          { start: cur.start, end: next.end, text: rightOpt.text },
          "speakerChange",
          cur.speakerChange,
        );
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
    const lines = [];
    for (let i = 0; i < frags.length; i++) {
      const frag = frags[i];
      if (i > 0) {
        const gap = Math.round(frag.start - frags[i - 1].end);
        if (gap > PAUSE_TIMEOUT_MS) lines.push(`[PAUSE ${gap}ms]`);
      }
      const spk = frag?.speakerChange ? "[SPK] " : "";
      lines.push(`${i}: ${spk}${normalizeText(frag?.text || "")}`);
    }
    const sections = [];
    const beforeText = formatContextText(contextBefore);
    if (beforeText) {
      sections.push(`BEFORE (read-only context, do NOT include in output):\n${beforeText}`);
    }
    if (frags.length) {
      sections.push(`FRAGMENTS (cover indices 0 to ${frags.length - 1} in order):\n${lines.join("\n")}`);
    }
    const afterText = formatContextText(contextAfter);
    if (afterText) {
      sections.push(`AFTER (read-only context, do NOT include in output):\n${afterText}`);
    }
    return sections.join("\n\n");
  }

  function hasTimingCoverageGap(sourceFragments, segmentedCues, maxGapMs = 2000) {
    if (!Array.isArray(sourceFragments) || !sourceFragments.length) return false;
    const srcIntervals = sourceFragments
      .filter((f) => Number.isFinite(f?.start) && Number.isFinite(f?.end) && f.end > f.start)
      .map((f) => ({ start: f.start, end: f.end }))
      .sort((a, b) => a.start - b.start);
    if (!srcIntervals.length) return false;
    if (!Array.isArray(segmentedCues) || !segmentedCues.length) return true;

    const mergedSource = [{ ...srcIntervals[0] }];
    for (let i = 1; i < srcIntervals.length; i++) {
      const cur = srcIntervals[i];
      const prev = mergedSource.at(-1);
      if (cur.start - prev.end <= 500) prev.end = Math.max(prev.end, cur.end);
      else mergedSource.push({ ...cur });
    }

    const outIntervals = segmentedCues
      .filter((c) => Number.isFinite(c?.start) && Number.isFinite(c?.end) && c.end > c.start)
      .map((c) => ({ start: c.start, end: c.end }))
      .sort((a, b) => a.start - b.start);
    if (!outIntervals.length) return true;

    const mergedOut = [{ ...outIntervals[0] }];
    for (let i = 1; i < outIntervals.length; i++) {
      const cur = outIntervals[i];
      const prev = mergedOut.at(-1);
      if (cur.start <= prev.end) prev.end = Math.max(prev.end, cur.end);
      else mergedOut.push({ ...cur });
    }

    for (const span of mergedSource) {
      let cursor = span.start;
      for (const cov of mergedOut) {
        if (cov.end <= cursor) continue;
        if (cov.start >= span.end) break;
        if (cov.start - cursor > maxGapMs) return true;
        cursor = Math.max(cursor, Math.min(span.end, cov.end));
        if (cursor >= span.end) break;
      }
      if (span.end - cursor > maxGapMs) return true;
    }
    return false;
  }

  function commonPrefixLength(a, b) {
    const limit = Math.min(a.length, b.length);
    let i = 0;
    while (i < limit && a[i] === b[i]) i += 1;
    return i;
  }

  function commonSuffixLength(a, b) {
    const limit = Math.min(a.length, b.length);
    let i = 0;
    while (i < limit && a[a.length - 1 - i] === b[b.length - 1 - i]) i += 1;
    return i;
  }

  function reconcileSegmentedCues(content, windowFragments, language = "") {
    if (!Array.isArray(windowFragments) || !windowFragments.length) return [];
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

    const N = windowFragments.length;
    const rawEntries = [];
    for (const item of parsedCues) {
      const text = normalizeCaptionText(item?.t ?? item?.text ?? "", false);
      const s = item?.s;
      const e = item?.e;
      if (!text || !Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e < s || e >= N) {
        throw responseFormatError("AI segmentation cue is missing valid s/e/t indices.", rawText);
      }
      const prev = rawEntries.at(-1);
      if (prev && (s < prev.s || e < prev.e)) {
        throw responseFormatError("AI segmentation cue indices are not monotonic.", rawText);
      }
      rawEntries.push({ s, e, text, norm: comparableText(text) });
    }

    const fragNorm = windowFragments.map((f) => comparableText(f.text));
    const sliceNorm = (s, e) => {
      let out = "";
      for (let k = s; k <= e; k++) out += fragNorm[k];
      return out;
    };
    const hasInternalPause = (s, e) => {
      for (let k = s; k < e; k++) {
        if (windowFragments[k + 1].start - windowFragments[k].end > PAUSE_TIMEOUT_MS) return true;
      }
      return false;
    };
    const hasInternalSpeakerChange = (s, e) => {
      for (let k = s + 1; k <= e; k++) {
        if (windowFragments[k].speakerChange) return true;
      }
      return false;
    };
    const scoreRange = (s, e, cueNorm, origS, origE) => {
      const joined = sliceNorm(s, e);
      if (!joined || !cueNorm) return -Infinity;
      const exact = joined === cueNorm ? 1000 : 0;
      const startMatch = fragNorm[s].length > 0 && cueNorm.startsWith(fragNorm[s]);
      const endMatch = fragNorm[e].length > 0 && cueNorm.endsWith(fragNorm[e]);
      const prefix = commonPrefixLength(cueNorm, joined);
      const suffix = commonSuffixLength(cueNorm, joined);
      const lenDiff = Math.abs(joined.length - cueNorm.length);
      const dist = Math.abs(s - origS) + Math.abs(e - origE);
      return (
        exact +
        (startMatch ? 40 : 0) +
        (endMatch ? 40 : 0) +
        Math.min(prefix, 16) * 3 +
        Math.min(suffix, 16) * 3 -
        lenDiff * 2 -
        dist
      );
    };

    const snapped = [];
    for (let idx = 0; idx < rawEntries.length; idx++) {
      const entry = rawEntries[idx];
      const prev = idx > 0 ? snapped[idx - 1] : null;
      const nextRaw = idx + 1 < rawEntries.length ? rawEntries[idx + 1] : null;
      const isSingleSubSplit =
        entry.s === entry.e &&
        ((prev && prev.s === entry.s && prev.e === entry.s) ||
          (nextRaw && nextRaw.s === entry.s && nextRaw.e === entry.s) ||
          ((!prev || entry.s > prev.e) &&
            entry.norm.length > 0 &&
            fragNorm[entry.s].includes(entry.norm) &&
            entry.norm.length < fragNorm[entry.s].length));

      if (isSingleSubSplit || !entry.norm) {
        snapped.push({ s: entry.s, e: entry.e, text: entry.text, norm: entry.norm });
        continue;
      }

      const origJoined = sliceNorm(entry.s, entry.e);
      const origValid =
        (!prev || entry.s > prev.e) &&
        !hasInternalPause(entry.s, entry.e) &&
        !hasInternalSpeakerChange(entry.s, entry.e);
      if (origValid && origJoined === entry.norm) {
        snapped.push({ s: entry.s, e: entry.e, text: entry.text, norm: entry.norm });
        continue;
      }

      const origPrefix = commonPrefixLength(entry.norm, origJoined);
      const origSuffix = commonSuffixLength(entry.norm, origJoined);
      const origScore = scoreRange(entry.s, entry.e, entry.norm, entry.s, entry.e);
      const origLenDiff = Math.abs(origJoined.length - entry.norm.length);
      let bestS = entry.s;
      let bestE = entry.e;
      let bestScore = origValid ? origScore : -Infinity;

      for (let ds = -2; ds <= 2; ds++) {
        for (let de = -2; de <= 2; de++) {
          if (ds === 0 && de === 0) continue;
          const cs = entry.s + ds;
          const ce = entry.e + de;
          if (cs < 0 || ce >= N || cs > ce) continue;
          if (prev && cs <= prev.e) continue;
          if (hasInternalPause(cs, ce) || hasInternalSpeakerChange(cs, ce)) continue;
          const cJoined = sliceNorm(cs, ce);
          const sImproved =
            cs === entry.s ||
            (fragNorm[cs].length > 0 && entry.norm.startsWith(fragNorm[cs])) ||
            commonPrefixLength(entry.norm, cJoined) > origPrefix;
          const eImproved =
            ce === entry.e ||
            (fragNorm[ce].length > 0 && entry.norm.endsWith(fragNorm[ce])) ||
            commonSuffixLength(entry.norm, cJoined) > origSuffix;
          if (!sImproved || !eImproved) continue;
          const score = scoreRange(cs, ce, entry.norm, entry.s, entry.e);
          if (!origValid) {
            const cLenDiff = Math.abs(cJoined.length - entry.norm.length);
            const lengthPlausible =
              (cJoined.length >= entry.norm.length * 0.65 &&
                cJoined.length <= entry.norm.length * 1.55) ||
              cLenDiff <= origLenDiff + 2;
            if (!lengthPlausible || score < origScore - 20) continue;
          }
          if (score > bestScore) {
            bestScore = score;
            bestS = cs;
            bestE = ce;
          }
        }
      }

      snapped.push({ s: bestS, e: bestE, text: entry.text, norm: entry.norm });
    }

    for (let i = 0; i < snapped.length; i++) {
      const cur = snapped[i];
      if (i > 0) {
        const prev = snapped[i - 1];
        const sameSingleFrag = cur.s === cur.e && prev.s === prev.e && cur.s === prev.s;
        if (!sameSingleFrag && cur.s <= prev.e) {
          throw responseFormatError("AI segmentation cue indices overlap or are out of order.", rawText);
        }
      }
      if (hasInternalPause(cur.s, cur.e)) {
        throw responseFormatError("AI segmentation cue spans a silence gap.", rawText);
      }
    }

    const mapped = [];
    for (let i = 0; i < snapped.length; ) {
      let runEnd = i + 1;
      if (snapped[i].s === snapped[i].e) {
        while (
          runEnd < snapped.length &&
          snapped[runEnd].s === snapped[i].s &&
          snapped[runEnd].e === snapped[i].e
        ) {
          runEnd += 1;
        }
      }
      const runLen = runEnd - i;
      if (runLen === 1) {
        const cur = snapped[i];
        const start = windowFragments[cur.s].start;
        const end = windowFragments[cur.e].end;
        const sourceDur = windowFragments[cur.s].end - windowFragments[cur.s].start;
        const minDur = cur.s === cur.e && sourceDur <= 1 ? 1 : 2;
        if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < minDur) {
          throw responseFormatError("AI segmentation cue has invalid duration.", rawText);
        }
        mapped.push(
          withCueFlag(
            { start, end, text: cur.text },
            "speakerChange",
            Boolean(windowFragments[cur.s].speakerChange),
          ),
        );
      } else {
        const frag = windowFragments[snapped[i].s];
        const spanStart = frag.start;
        const spanEnd = frag.end;
        const totalMs = spanEnd - spanStart;
        if (!Number.isFinite(totalMs) || totalMs < runLen) {
          throw responseFormatError("AI segmentation sub-split fragment is too short.", rawText);
        }
        const run = snapped.slice(i, runEnd);
        const allowMin200 = totalMs >= runLen * 200;
        const durs = new Array(runLen).fill(0);
        if (allowMin200) {
          const weights = run.map((c) => Math.max(1, c.norm.length));
          const pinned = new Array(runLen).fill(false);
          let remainingMs = totalMs;
          let remainingWeight = weights.reduce((sum, w) => sum + w, 0);
          let changed = true;
          while (changed) {
            changed = false;
            for (let j = 0; j < runLen; j++) {
              if (pinned[j]) continue;
              const share = (remainingMs * weights[j]) / Math.max(1, remainingWeight);
              if (share < 200) {
                pinned[j] = true;
                durs[j] = 200;
                remainingMs -= 200;
                remainingWeight -= weights[j];
                changed = true;
              }
            }
          }
          for (let j = 0; j < runLen; j++) {
            if (!pinned[j]) {
              durs[j] = (remainingMs * weights[j]) / Math.max(1, remainingWeight);
            }
          }
        } else {
          durs.fill(totalMs / runLen);
        }
        const minPart = allowMin200 ? 200 : 1;
        let cursor = spanStart;
        for (let j = 0; j < runLen; j++) {
          const isLast = j === runLen - 1;
          const maxAllowed = spanEnd - cursor - (runLen - 1 - j) * minPart;
          const partDur = isLast
            ? spanEnd - cursor
            : Math.max(minPart, Math.min(maxAllowed, Math.round(durs[j])));
          const partStart = cursor;
          const partEnd = isLast ? spanEnd : cursor + partDur;
          cursor = partEnd;
          if (partEnd <= partStart) {
            throw responseFormatError("AI segmentation sub-split produced empty timing.", rawText);
          }
          mapped.push(
            withCueFlag(
              { start: partStart, end: partEnd, text: run[j].text },
              "speakerChange",
              j === 0 && Boolean(frag.speakerChange),
            ),
          );
        }
      }
      i = runEnd;
    }

    const winStart = windowFragments[0].start;
    const winEnd = windowFragments.at(-1).end;
    for (let i = 0; i < mapped.length; i++) {
      const cur = mapped[i];
      if (cur.start < winStart || cur.end > winEnd || cur.end <= cur.start) {
        throw responseFormatError("AI segmentation timestamp is outside the window bounds.", rawText);
      }
      if (i > 0 && cur.start < mapped[i - 1].end) {
        throw responseFormatError("AI segmentation cues overlap in time.", rawText);
      }
    }

    const covered = new Set();
    for (const cur of snapped) {
      for (let k = cur.s; k <= cur.e; k++) covered.add(k);
    }
    if (covered.size / N < 0.85) {
      throw responseFormatError("AI segmentation omitted too many source fragments.", rawText);
    }

    const sourceNorm = comparableText(windowFragments.map((f) => f.text).join(""));
    const segNorm = comparableText(mapped.map((c) => c.text).join(""));
    if (
      sourceNorm.length >= 12 &&
      (segNorm.length < sourceNorm.length * 0.65 || segNorm.length > sourceNorm.length * 1.55)
    ) {
      throw responseFormatError("Segmented cues diverged significantly from source length.", rawText);
    }

    if (hasTimingCoverageGap(windowFragments, mapped, 2000)) {
      throw responseFormatError("AI segmentation left an uncovered timing gap.", rawText);
    }

    const processed = postProcessAiCues(mapped, language);
    if (!processed.length) {
      throw responseFormatError("AI segmentation produced no valid cues.", rawText);
    }
    return processed;
  }

  function segmentationCacheKey(windowFragments, language, settings) {
    return hashString64(
      [
        "youtube-seg-v8",
        settings.apiFormat || "chat-completions",
        settings.baseURL,
        settings.model,
        "minimal",
        language || "",
        formatFragmentsForAi(windowFragments),
      ].join("\u0000"),
    );
  }

  function requestAiSegmentation(windowFragments, language, settings, options = {}) {
    const systemPrompt = [
      "You are a subtitle segmentation expert. Group indexed subtitle fragments into natural, readable sentence-based JSON cues.",
      "",
      "## Input",
      "Numbered fragment lines (`i: text`, with optional `[SPK]` marking a speaker change) and `[PAUSE Xms]` markers showing silence gaps longer than 1000 ms between fragments.",
      "Optional `BEFORE` and `AFTER` blocks are read-only context for continuity — NEVER include their text in output cues.",
      "",
      "## Output",
      'Return ONLY JSON matching: {"cues":[{"s":0,"e":2,"t":"Hello world."}]} (no explanations).',
      "- s: integer index of the FIRST fragment in the cue (0 <= s <= e < N)",
      "- e: integer index of the LAST fragment in the cue",
      "- t: cue text in the ORIGINAL language with natural punctuation and capitalization",
      "",
      "## Rules (strict priority — earlier rules always win)",
      `1. **Length limit**: At most ${MAX_CUE_WORDS} words per cue (or ${MAX_CUE_CHARS_CJK} characters for Chinese, Japanese, Korean, and unspaced scripts). This beats every rule below:`,
      "   - Never merge fragments past this limit, even if that leaves a clause incomplete.",
      "   - Split long sentences at the most natural clause boundary (comma, conjunction, pause) so halves stay balanced.",
      "   - If a single input fragment already exceeds the limit on its own, either keep it unchanged as `[i, i]` OR split it into balanced cues sharing the same index `[i, i]` (timing splits proportionally by text length). Never attach other fragments to it except for the brief-cue exception below.",
      `   - **Hard boundaries (` + "`[PAUSE ...]` and `[SPK]`" + `)**: NEVER put fragments separated by a ` + "`[PAUSE]`" + ` (> ${PAUSE_TIMEOUT_MS} ms silence) or a ` + "`[SPK]`" + ` speaker change in the same cue. This beats every other rule, including the brief-cue exception and repeated lines — a line repeated after a pause is a second cue, never collapse it into the first.`,
      `   - **Brief-cue exception**: A cue lasting less than ${MIN_STANDALONE_CUE_MS} ms (e.g. an isolated short word or number next to a neighbor) must NOT stand alone — merge it into the neighboring cue it belongs to grammatically as long as no ` + "`[PAUSE]`" + ` or ` + "`[SPK]`" + ` sits between them, even if that slightly exceeds the limit or joins an over-long fragment. When either side works, pick the side that stays within the limit and avoids crossing terminal punctuation.`,
      "2. **Complete thoughts**: Within the length limit, each cue should be a complete, standalone sentence expressing a full thought. Merge an incomplete clause with the clause it depends on when it fits the limit. Signs of an incomplete clause:",
      "   - Sets up a condition, time, or reason without stating the result/consequence",
      "   - Ends with a conjunction or leaves an expectation unfulfilled",
      "   - Would sound unfinished if spoken alone",
      '   Example: "When Moses left Egypt" is INCOMPLETE — it sets up a time without saying what happened, so merge it with what follows if the result fits the limit.',
      "3. **Exact index alignment & full coverage**: Cover EVERY fragment index from 0 to N-1 in order with no omissions and no overlap (except identical `[i, i]` when sub-splitting a single over-long fragment). Never include `BEFORE` or `AFTER` text.",
      "4. **Original language, punctuation & capitalization**: Add natural punctuation (. ? ! ,) and capitalization in the ORIGINAL language. Do NOT translate, paraphrase, or omit spoken words.",
      "",
      "## Critical Example 1: English — Exact Index Alignment",
      "Input:",
      "FRAGMENTS (cover indices 0 to 9 in order):",
      "0: Moses",
      "1: had",
      "2: died",
      "3: I",
      "4: thought",
      "5: the",
      "6: story",
      "7: was",
      "8: about",
      "9: him",
      "",
      "WRONG (index boundary shifted — cue 0 grabs index 3):",
      '{"cues":[{"s":0,"e":3,"t":"Moses had died."},{"s":3,"e":9,"t":"I thought the story was about him."}]}',
      "",
      "CORRECT (each cue uses its own first index s and last index e):",
      '{"cues":[{"s":0,"e":2,"t":"Moses had died."},{"s":3,"e":9,"t":"I thought the story was about him."}]}',
      "",
      "## Critical Example 2: Japanese CJK — Length Beats Completeness, Brief Cues Still Join",
      "Input (limit 30 characters; fragments 0 and 2 already exceed 30 chars, fragment 1 lasts 200 ms after a pause):",
      "FRAGMENTS (cover indices 0 to 2 in order):",
      "0: 前回の発行よりなんなら余裕悪くね?どう?今回ちょっとイン価がレベル",
      "[PAUSE 21681ms]",
      "1: 2",
      "2: やからね。もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。",
      "",
      "WRONG (merged across [PAUSE] and over the limit — 67 characters):",
      '{"cues":[{"s":0,"e":2,"t":"前回の発行よりなんなら余裕悪くね?どう?今回ちょっとイン価がレベル2やからね。もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。"}]}',
      "",
      'WRONG (brief 200 ms fragment "2" left alone as a flash cue):',
      '{"cues":[{"s":0,"e":0,"t":"前回の発行よりなんなら余裕悪くね?どう?今回ちょっとイン価がレベル"},{"s":1,"e":1,"t":"2"},{"s":2,"e":2,"t":"やからね。もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。"}]}',
      "",
      'CORRECT (fragment 0 stays before [PAUSE]; brief "2" joins fragment 2):',
      '{"cues":[{"s":0,"e":0,"t":"前回の発行よりなんなら余裕悪くね?どう?今回ちょっとイン価がレベル"},{"s":1,"e":2,"t":"2やからね。もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。"}]}',
      "",
      "## Final check before you answer",
      `- No cue exceeds ${MAX_CUE_WORDS} words or ${MAX_CUE_CHARS_CJK} characters, except an already over-long single fragment or a cue absorbing a brief <${MIN_STANDALONE_CUE_MS} ms fragment.`,
      `- No brief <${MIN_STANDALONE_CUE_MS} ms fragment stands alone unless isolated by [PAUSE] or [SPK] on both sides.`,
      "- No cue crosses a [PAUSE] or [SPK] boundary.",
      "- Every index 0..N-1 is covered in order (s = first fragment index, e = last fragment index), and BEFORE/AFTER context is excluded.",
    ].join("\n");
    const payload = formatFragmentsForAi(
      windowFragments,
      options?.contextBefore,
      options?.contextAfter,
    );
    const userContent = `Re-segment these subtitles:\n\n${payload}`;
    return sendProviderRequest(settings, {
      expectedFormat: '{"cues":[{"s":0,"e":2,"t":"Hello world."}]}',
      schemaName: "youtube_segmentation_cues",
      allowGenericSchemaFallback: true,
      retryInvalidOutput: true,
      thinkingLevelOverride: "minimal",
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
