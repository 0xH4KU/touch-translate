  const summaryMemoryCache = new Map();
  const pendingSummaries = new Map();

  function shouldSplitBatch(error) {
    return error?.code === "TRANSLATION_RESPONSE_ERROR";
  }

  function contextHashFor(context) {
    if (!context?.smartContext) return "";
    const parts = [
      context.summary || context.description || "",
      context.heading || "",
      context.before || "",
      context.after || "",
    ].filter(Boolean);
    return parts.length ? hashString64(parts.join("\u0000")) : "";
  }

  function hashCacheKey(text, settings, contextKey = "") {
    if (contextKey) {
      return translationCacheKey(`${contextKey}\u0000${text}`, settings, "prompt-v9");
    }
    return translationCacheKey(text, settings, "prompt-v8");
  }

  function splitOversizedText(text, maxChars = BATCH_MAX_CHARS) {
    const raw = String(text || "");
    if (!raw || raw.length <= maxChars) return raw ? [raw] : [];
    const chunks = [];
    const pushPiece = (piece) => {
      const value = piece.trim();
      if (!value) return;
      if (value.length <= maxChars) {
        const last = chunks[chunks.length - 1];
        if (last && last.length + value.length + 2 <= maxChars) {
          chunks[chunks.length - 1] = `${last}\n${value}`;
        } else {
          chunks.push(value);
        }
        return;
      }
      const sentences = value.split(/(?<=[.!?。！？；;])\s+|(?<=[。！？；])/u).filter(Boolean);
      if (sentences.length > 1) {
        let cur = "";
        for (const s of sentences) {
          if (cur && cur.length + s.length + 1 <= maxChars) {
            cur += (/\s$/.test(cur) || /^[,.!?。！？]/.test(s) ? "" : " ") + s;
          } else {
            if (cur) pushPiece(cur);
            cur = s.length <= maxChars ? s : "";
            if (s.length > maxChars) {
              for (const part of splitByWordsOrLength(s, maxChars)) chunks.push(part);
            }
          }
        }
        if (cur) chunks.push(cur);
        return;
      }
      for (const part of splitByWordsOrLength(value, maxChars)) chunks.push(part);
    };
    for (const para of raw.split(/\n{2,}/)) {
      if (para.length <= maxChars) {
        const last = chunks[chunks.length - 1];
        if (last && last.length + para.length + 2 <= maxChars) {
          chunks[chunks.length - 1] = `${last}\n\n${para}`;
        } else {
          chunks.push(para);
        }
      } else {
        for (const line of para.split(/\n/)) pushPiece(line);
      }
    }
    return chunks.filter(Boolean);
  }

  function splitByWordsOrLength(text, maxChars) {
    const out = [];
    const words = text.split(/(\s+)/);
    let cur = "";
    for (const token of words) {
      if (cur.length + token.length <= maxChars) {
        cur += token;
      } else {
        if (cur.trim()) out.push(cur.trim());
        if (token.length > maxChars) {
          for (let i = 0; i < token.length; i += maxChars) {
            const slice = token.slice(i, i + maxChars).trim();
            if (slice) out.push(slice);
          }
          cur = "";
        } else {
          cur = token.trimStart();
        }
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function makeBatches(records, prioritizeFirst = false) {
    const batches = [];
    let batch = [];
    let characters = 0;
    for (const record of records) {
      const firstBatch = prioritizeFirst && !batches.length;
      if (
        batch.length &&
        (batch.length >=
          (firstBatch ? FIRST_BATCH_MAX_ITEMS : BATCH_MAX_ITEMS) ||
          characters + (record.requestText || record.text).length >
          (firstBatch ? FIRST_BATCH_MAX_CHARS : BATCH_MAX_CHARS))
      ) {
        batches.push(batch);
        batch = [];
        characters = 0;
      }
      batch.push(record);
      characters += (record.requestText || record.text).length;
    }
    if (batch.length) batches.push(batch);
    return batches;
  }

  function groupRecords(records) {
    const groups = new Map();
    for (const record of records) {
      let group = groups.get(record.key);
      if (!group) {
        group = {
          formatKey: record.formatKey,
          key: record.key,
          requestText: record.requestText,
          segmentCount: record.segmentCount,
          text: record.text,
          entries: [],
        };
        groups.set(record.key, group);
      } else if (!group.segmentCount && record.segmentCount) {
        group.formatKey = record.formatKey;
        group.requestText = record.requestText;
        group.segmentCount = record.segmentCount;
      }
      group.entries.push(record);
    }
    return [...groups.values()];
  }

  function pageTextLooksUseful(text) {
    const value = normalizeText(text);
    return (
      value.length >= 4 &&
      /\p{L}/u.test(value) &&
      !/^(?:https?:\/\/|www\.)\S+$/i.test(value)
    );
  }

  function viewportPriority(rect, viewportHeight) {
    if (rect.bottom >= 0 && rect.top <= viewportHeight) {
      return [0, Math.max(0, rect.top)];
    }
    if (rect.top > viewportHeight) return [1, rect.top - viewportHeight];
    return [2, -rect.bottom];
  }

  function compareViewportPriority(a, b, viewportHeight) {
    const [aZone, aDistance] = viewportPriority(a, viewportHeight);
    const [bZone, bDistance] = viewportPriority(b, viewportHeight);
    return aZone - bZone || aDistance - bDistance;
  }

  function parseTranslations(content, expectedLength) {
    const text = String(content || "")
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    if (!text) {
      throw responseFormatError("The AI output was empty.", text);
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw responseFormatError(`JSON error: ${error.message}`, text);
    }
    const translations = Array.isArray(parsed) ? parsed : parsed?.translations;
    if (!Array.isArray(translations)) {
      throw responseFormatError(
        'The response is missing a "translations" array.',
        text,
      );
    }
    if (translations.length !== expectedLength) {
      throw responseFormatError(
        `Expected ${expectedLength} translations, received ${translations.length}.`,
        text,
      );
    }
    const normalized = translations.map((item) =>
      typeof item === "string" ? normalizeLineBreaks(item) : "",
    );
    const invalidIndices = [];
    normalized.forEach((item, index) => {
      if (!item) invalidIndices.push(index);
    });
    if (invalidIndices.length) {
      const error = responseFormatError(
        `Translation ${invalidIndices[0] + 1} is empty or is not text.`,
        text,
      );
      if (invalidIndices.length < normalized.length) {
        error.partialTranslations = normalized.map((item, index) =>
          invalidIndices.includes(index) ? null : item,
        );
      }
      throw error;
    }
    return normalized;
  }

  function inlineSegmentText(children) {
    return children
      .map((child) =>
        typeof child === "string" ? child : inlineSegmentText(child.children),
      )
      .join("");
  }

  function parseInlineTranslation(value, expectedSegments = 0) {
    const raw = String(value || "")
      .trim()
      .replace(
        /[<＜]\s*(\/?)\s*(\d+)\s*(\/?)\s*[>＞]/g,
        (_, closing, id, selfClosing) => (selfClosing ? "" : `<${closing}${id}>`),
      );
    const tagPattern = /<(\/?)(\d+)>/g;
    const translation = raw.replace(tagPattern, "").trim();
    if (!expectedSegments) return { translation, segments: null };

    const root = [];
    const stack = [{ index: -1, children: root }];
    const opened = new Set();
    const closed = new Set();
    let lastIndex = 0;
    let match;
    while ((match = tagPattern.exec(raw))) {
      if (match.index > lastIndex) {
        stack[stack.length - 1].children.push(
          raw.slice(lastIndex, match.index),
        );
      }
      lastIndex = tagPattern.lastIndex;
      const isClosing = Boolean(match[1]);
      const index = Number(match[2]);
      if (!isClosing) {
        if (index >= expectedSegments || opened.has(index)) {
          return { translation, segments: null };
        }
        opened.add(index);
        const segment = { index, children: [] };
        stack[stack.length - 1].children.push(segment);
        stack.push(segment);
      } else {
        if (stack.length <= 1 || stack[stack.length - 1].index !== index) {
          return { translation, segments: null };
        }
        const segment = stack.pop();
        if (!inlineSegmentText(segment.children).trim()) {
          return { translation, segments: null };
        }
        closed.add(index);
      }
    }
    if (lastIndex < raw.length) {
      stack[stack.length - 1].children.push(raw.slice(lastIndex));
    }
    if (stack.length !== 1 || closed.size !== expectedSegments) {
      return { translation, segments: null };
    }
    return { translation, segments: root };
  }

  function isSafeHref(value) {
    const raw = String(value || "").trim();
    if (!raw) return false;
    try {
      const url = new URL(raw, "https://example.invalid");
      return /^(?:https?:|mailto:|tel:)$/i.test(url.protocol);
    } catch {
      return false;
    }
  }

  function oversizedBlocksError(lengths) {
    const count = lengths.length;
    const largest = Math.max(...lengths);
    const subject =
      count === 1 ? "This text block is" : `${count} text blocks are`;
    return new Error(
      `${subject} too long to translate safely. Largest: ${largest} characters; limit: ${BATCH_MAX_CHARS}.`,
    );
  }

  function extractWebPageContext() {
    const description = normalizeText(
      document
        .querySelector?.('meta[name="description"], meta[property="og:description"]')
        ?.getAttribute?.("content") || "",
    );
    const candidates = [
      ...(document.querySelectorAll?.("article, main, [role='main']") || []),
    ].filter((el) => typeof isVisible === "function" ? isVisible(el) : true);
    const root = candidates[0] || document.body || document.documentElement;
    if (!root) return { description, content: "" };

    const proseLimit = Math.round(SUMMARY_CONTENT_LIMIT * 0.72);
    const chunks = [];
    let total = 0;
    const collect = (node) => {
      if (total >= proseLimit || !node) return;
      if (node.nodeType === 3) {
        const val = normalizeText(node.nodeValue);
        if (val) {
          const remaining = proseLimit - total;
          const slice = val.slice(0, remaining);
          chunks.push(slice);
          total += slice.length + 1;
        }
        return;
      }
      if (node.nodeType !== 1 && !node.tagName) return;
      if (
        node.matches?.(NON_TEXT_SELECTOR) ||
        node.matches?.(PAGE_CHROME_SELECTOR) ||
        node.hasAttribute?.(SWAPPED_ATTR)
      ) {
        if (node.hasAttribute?.(SWAPPED_ATTR)) {
          const state = swappedStates.get(node);
          if (state?.sourceText) {
            const remaining = proseLimit - total;
            const slice = state.sourceText.slice(0, remaining);
            chunks.push(slice);
            total += slice.length + 1;
          }
        }
        return;
      }
      if (typeof getComputedStyle === "function") {
        const style = getComputedStyle(node);
        if (
          style?.display === "none" ||
          style?.visibility === "hidden" ||
          style?.visibility === "collapse"
        ) {
          return;
        }
      }
      for (const child of node.childNodes || node.children || []) {
        collect(child);
        if (total >= proseLimit) break;
      }
    };
    collect(root);

    const prose = chunks.join(" ").slice(0, proseLimit).trim();
    const headingBudget = Math.max(0, SUMMARY_CONTENT_LIMIT - prose.length - 12);
    const headings = [];
    let headingChars = 0;
    if (headingBudget > 40) {
      for (const h of root.querySelectorAll?.("h1, h2, h3") || []) {
        if (typeof isVisible === "function" && !isVisible(h)) continue;
        const text = normalizeText(h.innerText ?? h.textContent);
        if (!text || prose.includes(text) || headings.includes(text)) continue;
        if (headingChars + text.length + 3 > headingBudget) break;
        headings.push(text);
        headingChars += text.length + 3;
      }
    }
    const content = [
      prose,
      headings.length ? `Sections: ${headings.join(" | ")}` : "",
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, SUMMARY_CONTENT_LIMIT)
      .trim();

    return {
      description,
      content,
    };
  }

  function loadSummaryCache() {
    if (typeof GM_getValue !== "function") return {};
    const saved = GM_getValue(SUMMARY_CACHE_KEY, {});
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  }

  function saveSummaryCache(key, summary) {
    if (typeof GM_setValue !== "function" || !summary) return;
    const cache = loadSummaryCache();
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

  function requestWebPageSummary(content, settings) {
    const systemPrompt =
      "Summarize the topic, domain, key proper nouns/terminology, and tone of this excerpt in ONE concise sentence (max 45 words) to guide translation. Return JSON {\"summary\":\"...\"}.";
    const userContent = String(content || "").slice(0, SUMMARY_CONTENT_LIMIT).trim();
    return sendProviderRequest(settings, {
      expectedFormat: '{"summary":"..."}',
      schemaName: "webpage_summary",
      allowGenericSchemaFallback: true,
      thinkingLevelOverride: "minimal",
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
          const parsed = JSON.parse(cleaned);
          return normalizeText(parsed?.summary || "");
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

  function getCachedWebPageSummary(settings) {
    const context = extractWebPageContext();
    if (!context.content || context.content.length < 80) {
      return context.description || "";
    }
    const cacheKey = translationCacheKey(
      context.content,
      settings,
      "web-summary-v2",
    );
    if (summaryMemoryCache.has(cacheKey)) {
      return summaryMemoryCache.get(cacheKey);
    }
    const stored = loadSummaryCache()[cacheKey];
    if (typeof stored?.summary === "string" && stored.summary) {
      summaryMemoryCache.set(cacheKey, stored.summary);
      return stored.summary;
    }
    return "";
  }

  async function getOrCreateWebPageSummary(settings, signal) {
    const context = extractWebPageContext();
    if (!context.content || context.content.length < 80) {
      return { ...context, summary: context.description || "", smartContext: true };
    }
    const cacheKey = translationCacheKey(
      context.content,
      settings,
      "web-summary-v2",
    );
    if (summaryMemoryCache.has(cacheKey)) {
      return { ...context, summary: summaryMemoryCache.get(cacheKey), smartContext: true };
    }
    const stored = loadSummaryCache()[cacheKey];
    if (typeof stored?.summary === "string" && stored.summary) {
      summaryMemoryCache.set(cacheKey, stored.summary);
      return { ...context, summary: stored.summary, smartContext: true };
    }

    let pending = pendingSummaries.get(cacheKey);
    if (!pending) {
      const req = requestWebPageSummary(context.content, settings);
      pending = req.promise
        .then((summary) => {
          if (summary) {
            summaryMemoryCache.set(cacheKey, summary);
            saveSummaryCache(cacheKey, summary);
          }
          return summary || context.description || "";
        })
        .catch((error) => {
          if (error?.name === "AbortError") throw error;
          return context.description || "";
        })
        .finally(() => {
          pendingSummaries.delete(cacheKey);
        });
      pendingSummaries.set(cacheKey, pending);
      if (signal) {
        signal.addEventListener("abort", () => req.abort(), { once: true });
      }
    }
    const summary = await pending;
    return { ...context, summary, smartContext: true };
  }

  function isNoTranslationResult(translation, source, autoPage) {
    const trimmed = String(translation || "").trim();
    if (!trimmed) return false;
    if (trimmed === NO_TRANSLATE_SENTINEL) return true;
    if (!autoPage) return false;
    return typeof comparableText === "function"
      ? comparableText(trimmed) === comparableText(source)
      : trimmed === source;
  }

  function requestTranslations(texts, settings, context = null) {
    const hasInlineTags = texts.some((text) => /<\d+>/.test(text));
    const hasAtoms = texts.some((text) => /⟪\d+⟫/.test(text));
    const contextLines = context?.smartContext
      ? [
          context.summary
            ? `Topic: ${context.summary}`
            : context.description
              ? `Topic: ${context.description}`
              : "",
          context.heading ? `Section: ${context.heading}` : "",
          context.before ? `Before: ${context.before}` : "",
          context.after ? `After: ${context.after}` : "",
        ].filter(Boolean)
      : [];
    const hasSmartContext = contextLines.length > 0;

    const systemPromptParts = [
      translationRulesFor(settings.targetLanguage),
      `Translate every input string completely into ${settings.targetLanguage}, including foreign-language parts in mixed-language blocks and converting script variants (such as Simplified Chinese to zh-TW).`,
      texts.length > 1
        ? "Read all strings in the input array together as a coherent sequence from the same page so terminology, names, pronouns, and tone stay consistent across slots, while strictly keeping each result in its original 1-to-1 slot."
        : "Read the whole block before translating so terminology, pronouns, and register stay consistent.",
      "Preserve paragraph breaks and line breaks within each block. Never merge, split, or move content between array slots.",
    ];
    if (hasInlineTags) {
      systemPromptParts.push(
        "When an input string contains numbered tags like <0>...</0>, preserve those exact tags balanced around the corresponding translated phrases in natural target-language word order; never add tags to strings that do not contain them.",
      );
    }
    if (hasAtoms) {
      systemPromptParts.push(
        "When an input string contains opaque formula/code placeholders like ⟪0⟫, keep those exact placeholders verbatim in natural target-language word order without translating or altering them.",
      );
    }
    if (context?.allowSentinel) {
      systemPromptParts.push(
        `If an input string consists solely of ${settings.targetLanguage} text or non-translatable brand names, handles, URLs, numbers, or code, output "${NO_TRANSLATE_SENTINEL}" for that slot; never skip foreign-language phrases.`,
      );
    }
    if (hasSmartContext) {
      systemPromptParts.push(
        "A read-only [Context] section is provided solely to resolve ambiguity, terminology, pronouns, and register; never translate, repeat, or mention it.",
      );
    }
    systemPromptParts.push(
      'Return a JSON object with a "translations" array in the same order and length as the input array.',
    );
    const systemPrompt = systemPromptParts.join(" ");
    const userParts = [];
    if (hasSmartContext) {
      userParts.push(`[Context - read-only, do not translate]\n${contextLines.join("\n")}`);
    }
    userParts.push(`Translate the following web page content into ${settings.targetLanguage}:`);
    userParts.push(JSON.stringify(texts));
    const userPrompt = userParts.join("\n\n");
    return sendProviderRequest(settings, {
      schemaName: "translation_batch",
      systemPrompt,
      userContent: userPrompt,
      geminiParts: [{ text: userPrompt }],
      parseResponse: (content) => parseTranslations(content, texts.length),
      schema: {
        type: "object",
        properties: {
          translations: {
            type: "array", items: { type: "string" },
            minItems: texts.length, maxItems: texts.length,
          },
        },
        required: ["translations"], additionalProperties: false,
      },
    });
  }