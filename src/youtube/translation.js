  function joinCaptionText(fragments) {
    return fragments.reduce((text, fragment) => {
      const next = fragment.text;
      const noSpace = !text || /^[,.!?;:，。！？；：、…)'’\]}]/u.test(next) ||
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u.test(text) &&
        /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(next);
      return text + (noSpace ? "" : " ") + next;
    }, "");
  }

  function normalizeCaptionText(value, automatic = true) {
    if (automatic) return normalizeText(value);
    return String(value || "")
      .replace(/\r\n?/g, "\n")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{2,}/g, "\n")
      .trim();
  }

  function parseYoutubeCaptions(text, automatic = true) {
    if (typeof text !== "string" || text.length > CAPTION_MAX_BYTES) throw new Error("YouTube captions are too large or invalid.");
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error("YouTube returned no usable captions. Start playback, turn on CC, and try again."); }
    if (!Array.isArray(data?.events) || data.events.length > 100000) throw new Error("Invalid YouTube caption events.");
    const fragments = [];
    const seen = new Map();
    for (let eventIndex = 0; eventIndex < data.events.length; eventIndex++) {
      const event = data.events[eventIndex];
      if (!Array.isArray(event?.segs) || !event.segs.some((seg) => typeof seg?.utf8 === "string" && seg.utf8.trim())) continue;
      if (!Number.isFinite(event.tStartMs) || event.tStartMs < 0) continue;
      const nextEvent = data.events[eventIndex + 1];
      const durationMs = event.dDurationMs === undefined
        ? (Number.isFinite(nextEvent?.tStartMs) && nextEvent.tStartMs > event.tStartMs ? Math.min(5000, nextEvent.tStartMs - event.tStartMs) : 0)
        : event.dDurationMs;
      if (!Number.isFinite(durationMs) || durationMs <= 0) continue;
      const pieces = [];
      for (const seg of event.segs) {
        if (typeof seg?.utf8 !== "string" || !seg.utf8.trim()) continue;
        const offset = automatic ? seg.tOffsetMs ?? 0 : 0;
        if (!Number.isFinite(offset) || offset < 0 || offset >= durationMs) continue;
        const last = pieces.at(-1);
        if (last && offset <= last.offset) last.text += seg.utf8;
        else pieces.push({ offset, text: seg.utf8 });
      }
      pieces.forEach((piece, index) => {
        const content = normalizeCaptionText(piece.text, automatic);
        if (!content) return;
        const start = event.tStartMs + piece.offset;
        let end;
        if (automatic && index === pieces.length - 1) {
          // ASR dDurationMs reflects display lifetime and would otherwise swallow inter-event pauses.
          const remaining = durationMs - piece.offset;
          const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(content);
          const cap = pieces.length > 1
            ? Math.min(1200, Math.max(450, Math.round((piece.offset / index) * 2), content.length * (cjk ? 180 : 80)))
            : (!/\s/.test(content) ? Math.max(1500, content.length * (cjk ? 220 : 90)) : remaining);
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
        if (fragments.length > CAPTION_MAX_FRAGMENTS) throw new Error("This caption track has too many fragments.");
      });
    }
    fragments.sort((a, b) => a.start - b.start);
    const combined = [];
    for (const fragment of fragments) {
      const last = combined.at(-1);
      if (last?.start === fragment.start) {
        if (fragment.text.startsWith(last.text)) last.text = fragment.text;
        else if (!last.text.startsWith(fragment.text)) last.text = joinCaptionText([last, fragment]);
        last.end = Math.max(last.end, fragment.end);
      } else combined.push({ ...fragment });
    }
    combined.forEach((fragment, index) => {
      const next = combined[index + 1];
      if (next && fragment.end > next.start) fragment.end = next.start;
    });
    const valid = combined.filter((fragment) => fragment.end > fragment.start);
    if (!valid.length) throw new Error("This video has no usable captions.");
    return valid;
  }

  function ruleSubtitleGroups(fragments, automatic) {
    const groups = [];
    for (let index = 0; index < fragments.length; index++) {
      const last = groups.at(-1);
      const fragment = fragments[index];
      const previous = fragments[index - 1];
      const duration = last ? fragment.end - fragments[last.from].start : 0;
      const pause = previous ? fragment.start - previous.end : 0;
      const chars = last ? joinCaptionText(fragments.slice(last.from, index + 1)).length : 0;
      const terminal = previous ? /[.!?。！？…]["'’”)]?$/u.test(previous.text) : false;
      const clauseBreak = (pause >= SUBTITLE_CLAUSE_PAUSE_MS && (duration >= SUBTITLE_CLAUSE_MS || chars >= SUBTITLE_CLAUSE_CHARS || pause >= 600)) ||
        (/[,;，；、：:]["'’”)]?$/u.test(previous?.text || "") && (duration >= 2500 || chars >= 45));
      if (automatic && last && duration <= SUBTITLE_MAX_MS && pause <= SUBTITLE_PAUSE_MS &&
        !clauseBreak && !terminal && chars <= SUBTITLE_MAX_CHARS) {
        last.to = index;
        continue;
      }
      let split = 0;
      if (automatic && last && pause <= SUBTITLE_PAUSE_MS && !clauseBreak && !terminal) {
        let bestPause = 120;
        let punctSplit = 0;
        for (let k = Math.max(last.from + 1, Math.ceil((last.from + index) / 2)); k < index; k++) {
          const gap = fragments[k].start - fragments[k - 1].end;
          if (gap >= bestPause) {
            bestPause = gap;
            split = k;
          }
          if (/[,;，；、：:]["'’”)]?$/u.test(fragments[k - 1].text)) punctSplit = k;
        }
        if (!split) split = punctSplit;
      }
      if (split > last?.from && fragment.end - fragments[split].start <= SUBTITLE_MAX_MS &&
        joinCaptionText(fragments.slice(split, index + 1)).length <= SUBTITLE_MAX_CHARS) {
        last.to = split - 1;
        groups.push({ from: split, to: index });
      } else groups.push({ from: index, to: index });
    }
    return groups;
  }

  function subtitleGroupsFromRanges(ranges, fragments) {
    return ranges.map((range) => ({
      ...range,
      start: fragments[range.from].start,
      end: fragments[range.to].end,
      text: joinCaptionText(fragments.slice(range.from, range.to + 1)),
    }));
  }

  function makeSubtitleChunks(fragments, automatic) {
    const chunks = [];
    let chunk = null;
    for (const group of ruleSubtitleGroups(fragments, automatic)) {
      const entries = fragments.slice(group.from, group.to + 1);
      const chars = entries.reduce((sum, fragment) => sum + fragment.text.length, 0);
      if (chars > SUBTITLE_BATCH_CHARS) throw new Error("A subtitle cue is too long to translate safely.");
      const first = !chunk ? !chunks.length : chunks.length === 1;
      const maxMs = first ? SUBTITLE_FIRST_BATCH_MS : SUBTITLE_BATCH_MS;
      const maxChars = first ? SUBTITLE_FIRST_BATCH_CHARS : SUBTITLE_BATCH_CHARS;
      if (!chunk || entries.at(-1).end - chunk.start > maxMs ||
        chunk.chars + chars > maxChars || chunk.fragments.length + entries.length > SUBTITLE_BATCH_FRAGMENTS) {
        chunk = { start: entries[0].start, end: entries.at(-1).end, chars: 0, fragments: [], automatic, done: false, failed: false, rawFrom: group.from };
        chunks.push(chunk);
      }
      chunk.fragments.push(...entries);
      chunk.chars += chars;
      chunk.end = entries.at(-1).end;
    }
    chunks.forEach((entry, index) => {
      const rawEnd = entry.rawFrom + entry.fragments.length;
      entry.context = joinCaptionText(fragments.slice(Math.max(0, entry.rawFrom - 30), entry.rawFrom)
        .filter((fragment) => fragment.end > entry.start - 5000));
      entry.followingContext = joinCaptionText(fragments.slice(rawEnd, rawEnd + 20)
        .filter((fragment) => fragment.start < entry.end + 5000));
      entry.groups = subtitleGroupsFromRanges(ruleSubtitleGroups(entry.fragments, automatic), entry.fragments);
      entry.index = index;
    });
    return chunks;
  }

  function mergeBilingualCaptions(sourceFragments, targetFragments, automatic = false) {
    const bestTarget = (fragment) => {
      const mid = (fragment.start + fragment.end) / 2;
      let best = -1, bestScore = 0;
      for (let i = 0; i < targetFragments.length; i++) {
        const target = targetFragments[i];
        const overlap = Math.min(fragment.end, target.end) - Math.max(fragment.start, target.start);
        if (overlap > bestScore) { bestScore = overlap; best = i; }
        else if (bestScore === 0 && mid >= target.start - 300 && mid <= target.end + 300) best = i;
      }
      return best;
    };
    return makeSubtitleChunks(sourceFragments, automatic).map((chunk) => {
      const { fragments } = chunk;
      const targets = fragments.map(bestTarget);
      const ranges = [];
      for (let i = 0; i < fragments.length; i++) {
        const last = ranges.at(-1);
        const fragment = fragments[i], prev = fragments[i - 1];
        const sameTarget = last && targets[i] >= 0 && targets[i] === targets[last.from];
        if (automatic && last && fragment.end - fragments[last.from].start <= SUBTITLE_HARD_MAX_MS &&
          fragment.start - prev.end <= SUBTITLE_PAUSE_MS &&
          joinCaptionText(fragments.slice(last.from, i + 1)).length <= SUBTITLE_HARD_MAX_CHARS &&
          (sameTarget || (targets[i] < 0 && targets[last.from] < 0 && !/[.!?。！？…]["'’”)]?$/u.test(prev.text)))) {
          last.to = i;
        } else ranges.push({ from: i, to: i });
      }
      chunk.groups = subtitleGroupsFromRanges(ranges.map((range) => {
        const start = fragments[range.from].start, end = fragments[range.to].end;
        const matched = targetFragments.filter((target, idx) => {
          const overlap = Math.min(end, target.end) - Math.max(start, target.start);
          const mid = (target.start + target.end) / 2;
          return overlap > 0 && (idx === targets[range.from] || idx === targets[range.to] ||
            (mid >= start && mid <= end) || overlap >= Math.min(end - start, target.end - target.start) * 0.4);
        });
        return { ...range, translation: joinCaptionText(matched) };
      }), fragments);
      chunk.done = true;
      return chunk;
    });
  }

  function parseSubtitleGroups(content, chunk, smart) {
    const fail = (reason) => {
      const error = responseFormatError(reason, content);
      error.code = "SUBTITLE_SEGMENTATION_ERROR";
      throw error;
    };
    let value;
    try { value = typeof content === "string" ? JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")) : content; }
    catch { fail("The subtitle response is not valid JSON."); }
    const groups = value?.groups;
    const { fragments } = chunk;
    const fixed = ruleSubtitleGroups(fragments, chunk.automatic);
    const maxMs = smart && chunk.automatic ? SUBTITLE_HARD_MAX_MS : SUBTITLE_MAX_MS;
    const maxChars = smart && chunk.automatic ? SUBTITLE_HARD_MAX_CHARS : SUBTITLE_MAX_CHARS;
    const maxPause = smart && chunk.automatic ? SUBTITLE_HARD_PAUSE_MS : SUBTITLE_PAUSE_MS;
    if (!Array.isArray(groups) || !groups.length || groups.length > fragments.length) fail("Invalid subtitle group count.");
    let next = 0;
    groups.forEach((group, index) => {
      if (!Number.isInteger(group?.from) || !Number.isInteger(group.to) || group.from !== next ||
        group.to < group.from || group.to >= fragments.length) fail("Subtitle groups must cover every fragment exactly once in order.");
      if (typeof group.translation !== "string" || !group.translation.trim() || group.translation.length > 12000) fail("A subtitle translation is empty or too long.");
      if ((!smart || !chunk.automatic) && (fixed[index]?.from !== group.from || fixed[index]?.to !== group.to)) fail("The translation changed a fixed subtitle boundary.");
      if (group.to > group.from) {
        if (fragments[group.to].end - fragments[group.from].start > maxMs ||
          joinCaptionText(fragments.slice(group.from, group.to + 1)).length > maxChars) fail("A subtitle group exceeds the reading limit.");
        for (let i = group.from + 1; i <= group.to; i++) {
          if (fragments[i].start - fragments[i - 1].end > maxPause) fail("A subtitle crosses a long silence.");
        }
      }
      next = group.to + 1;
    });
    if (next !== fragments.length) fail("The subtitle response omitted the end of the batch.");
    return subtitleGroupsFromRanges(groups.map(({ from, to, translation }) => ({ from, to, translation: translation.trim() })), fragments);
  }

  function subtitleCacheKey(chunk, settings, smart) {
    return translationCacheKey(JSON.stringify({
      fragments: chunk.fragments.map((fragment, index) => [fragment.text, fragment.end - fragment.start,
        index ? fragment.start - chunk.fragments[index - 1].end : 0]),
      context: chunk.context,
      ...(chunk.followingContext ? { followingContext: chunk.followingContext } : {}),
    }), settings, `youtube-v2-${chunk.automatic}-${smart}`);
  }

  function requestSubtitleTranslation(chunk, settings, smart) {
    const fixed = ruleSubtitleGroups(chunk.fragments, chunk.automatic);
    const systemPrompt = [
      translationRulesFor(settings.targetLanguage),
      "Translate these video captions. Input IDs are local fragment indexes, not timestamps.",
      ...(chunk.automatic ? [
        "The source comes from auto-generated speech recognition (ASR) and may lack punctuation or contain minor homophone or transcription errors; infer the intended spoken meaning from context.",
      ] : []),
      smart && chunk.automatic
        ? `Group consecutive fragments into natural sentences or clauses before translating. Each group must span at most ${SUBTITLE_MAX_MS} milliseconds and ${SUBTITLE_MAX_CHARS} source characters; an individually longer fragment must remain alone. Never group across a gap over ${SUBTITLE_PAUSE_MS} milliseconds. Use gapBeforeMs (only shown for pauses) as a boundary cue. Because from/to are inclusive, keep a sentence's final word in that group's to ID rather than pushing it to the start of the next group.`
        : "Keep exactly the supplied fixedGroups boundaries; translate each complete group using the neighboring groups as context.",
      "Use every input ID exactly once, in order, without omissions or overlaps. Return only groups with inclusive integer from/to IDs and a nonempty translation. Do not return timestamps or rewrite the original captions.",
      "context and followingContext are read-only surrounding context; never translate them as additional groups.",
    ].join(" ");
    const fragmentLines = chunk.fragments.map((fragment, id) => {
      const gap = id ? fragment.start - chunk.fragments[id - 1].end : 0;
      return `  ${JSON.stringify({ id, text: fragment.text, durationMs: fragment.end - fragment.start, ...(gap >= 150 ? { gapBeforeMs: gap } : {}) })}`;
    });
    const payloadEntries = [
      `"context":${JSON.stringify(chunk.context)}`,
      ...(chunk.followingContext ? [`"followingContext":${JSON.stringify(chunk.followingContext)}`] : []),
      `"fragments":[\n${fragmentLines.join(",\n")}\n]`,
      ...(!smart || !chunk.automatic ? [`"fixedGroups":${JSON.stringify(fixed)}`] : []),
    ];
    const userContent = `{\n${payloadEntries.join(",\n")}\n}`;
    return sendProviderRequest(settings, {
      schemaName: "youtube_subtitles", systemPrompt, userContent,
      allowGenericSchemaFallback: true,
      geminiParts: [{ text: userContent }],
      parseResponse: (content) => parseSubtitleGroups(content, chunk, smart),
      schema: {
        type: "object", properties: {
          groups: { type: "array", items: {
            type: "object", properties: {
              from: { type: "integer" }, to: { type: "integer" }, translation: { type: "string" },
            }, required: ["from", "to", "translation"], additionalProperties: false,
          } },
        }, required: ["groups"], additionalProperties: false,
      },
    });
  }
