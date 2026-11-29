import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createHarness, cacheSettings, googleBaseURL } from "./fixtures.mjs";

const { youtubeApi: api, context, transport, storage } = createHarness();
const plain = (value) => JSON.parse(JSON.stringify(value));
const settings = api.cleanSettings({
  ...cacheSettings,
  apiFormat: "chat-completions",
  apiKey: "synthetic-subtitle-secret",
});
const json3 = (events) => JSON.stringify({ events });
const event = (start, duration, text, extra = {}) => ({
  tStartMs: start,
  dDurationMs: duration,
  segs: [{ utf8: text }],
  ...extra,
});
const replySegCues = (options, cues) =>
  options.onload({
    status: 200,
    responseText: JSON.stringify({
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify({ cues }) },
        },
      ],
    }),
  });
const replyRawChat = (options, content) =>
  options.onload({
    status: 200,
    responseText: JSON.stringify({
      choices: [{ finish_reason: "stop", message: { content } }],
    }),
  });
const replyTranslations = (options, translations) =>
  options.onload({
    status: 200,
    responseText: JSON.stringify({
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify({ translations }) },
        },
      ],
    }),
  });
const flushMicrotasks = async (turns = 16) => {
  for (let i = 0; i < turns; i++) await Promise.resolve();
};

// 1. Route & Video ID detection (desktop, m.youtube.com, and Shorts).
assert.equal(api.youtubeVideoId("https://www.youtube.com/watch?v=abcdefghijk"), "abcdefghijk");
assert.equal(api.youtubeVideoId("https://m.youtube.com/watch?v=abcdefghijk"), "abcdefghijk");
assert.equal(api.youtubeVideoId("https://www.youtube.com/shorts/abcdefghijk"), "abcdefghijk");
assert.equal(api.youtubeVideoId("https://m.youtube.com/shorts/abcdefghijk"), "abcdefghijk");
assert.equal(api.youtubeRouteInfo("https://m.youtube.com/watch?v=abcdefghijk").mode, "mobile-watch");
assert.equal(api.youtubeRouteInfo("https://www.youtube.com/shorts/abcdefghijk").mode, "shorts");
assert.equal(api.youtubeVideoId("https://vimeo.com/watch?v=abcdefghijk"), null);

// 2. Narrowed noise filtering, format-aware parsing, CJK/unspaced script joining, & karaoke thresholds.
const raw = api.parseYoutubeCaptions(
  json3([
    event(0, 0, "Zero duration"),
    event(500, 300, "[Music]"),
    {
      tStartMs: 1000,
      dDurationMs: 2000,
      segs: [
        { utf8: "[Speaker 1] When", tOffsetMs: 0 },
        { utf8: " we (laughs)", tOffsetMs: 420 },
        { utf8: " arrived", tOffsetMs: 840 },
        { utf8: " ♪", tOffsetMs: 1100 },
      ],
    },
    event(2500, 1800, "we sat down."),
    event(7000, 1500, "Again."),
  ]),
);
assert.deepEqual(plain(raw), [
  { start: 1000, end: 1420, text: "When" },
  { start: 1420, end: 1840, text: "we" },
  { start: 1840, end: 2500, text: "arrived" },
  { start: 2500, end: 4300, text: "we sat down." },
  { start: 7000, end: 8500, text: "Again." },
]);

// Narrowed noise filter preserves code/technical tokens & prose parentheses while stripping stage cues.
const codeTrack = api.parseYoutubeCaptions(
  json3([
    event(0, 800, "[Music]"),
    event(900, 500, "♪ ♫"),
    event(1500, 1500, "Read array[0] and f(x) in Python (3.12) (well, mostly) [Speaker 1] (laughs)."),
    event(3500, 1200, "Access items[i] safely [Applause]."),
  ]),
  false,
);
assert.deepEqual(plain(codeTrack), [
  { start: 1500, end: 3000, text: "Read array[0] and f(x) in Python (3.12) (well, mostly) ." },
  { start: 3500, end: 4700, text: "Access items[i] safely ." },
]);

// Manual multi-seg newline preservation ({ utf8: "\n" }) & single-seg dialogue newlines.
assert.equal(
  api.parseYoutubeCaptions(json3([event(1000, 2000, "- Really?\n- Yes!")]), false)[0].text,
  "- Really?\n- Yes!",
);
const manualMultiSegTrack = api.parseYoutubeCaptionTrack(
  json3([
    {
      tStartMs: 1000,
      dDurationMs: 2200,
      segs: [{ utf8: "- First speaker" }, { utf8: "\n" }, { utf8: "- Second speaker" }],
    },
  ]),
  false,
  "en",
);
assert.equal(manualMultiSegTrack.hasWordOffsets, false);
assert.equal(manualMultiSegTrack.fragments[0].text, "- First speaker\n- Second speaker");

// joinCaptionText: English, CJK punctuation without stray space, CJK-adjacent digits, Thai unspaced, Hangul spaced.
assert.equal(api.joinCaptionText(raw.slice(0, 4)), "When we arrived we sat down.");
assert.equal(api.joinCaptionText([{ text: "你好" }, { text: "世界" }]), "你好世界");
assert.equal(api.joinCaptionText([{ text: "當我們到達時，" }, { text: "便坐了下來。" }]), "當我們到達時，便坐了下來。");
assert.equal(api.joinCaptionText([{ text: "2" }, { text: "やからね。" }]), "2やからね。");
assert.equal(api.joinCaptionText([{ text: "สวัสดี" }, { text: "ครับ" }]), "สวัสดีครับ");
assert.equal(api.joinCaptionText([{ text: "안녕" }, { text: "하세요" }]), "안녕 하세요");
assert.throws(() => api.parseYoutubeCaptions("<html>error</html>"));

// Karaoke requires >= 3 distinct multi-pos timestamps; dual-speaker single collision stays standard.
const dualSpeakerTrack = api.parseYoutubeCaptionTrack(
  json3([
    { tStartMs: 1000, dDurationMs: 2000, wpWinPosId: 1, segs: [{ utf8: "Speaker A" }] },
    { tStartMs: 1000, dDurationMs: 2000, wpWinPosId: 3, segs: [{ utf8: "Speaker B" }] },
    { tStartMs: 3500, dDurationMs: 1500, wpWinPosId: 3, segs: [{ utf8: "Next line" }] },
  ]),
  false,
);
assert.equal(dualSpeakerTrack.format, "standard");

const karaokeTrack = api.parseYoutubeCaptionTrack(
  json3([
    { tStartMs: 1000, dDurationMs: 1000, wpWinPosId: 1, segs: [{ utf8: "furigana 1" }] },
    { tStartMs: 1000, dDurationMs: 1000, wpWinPosId: 3, segs: [{ utf8: "漢字" }] },
    { tStartMs: 2000, dDurationMs: 1000, wpWinPosId: 1, segs: [{ utf8: "furigana 2" }] },
    { tStartMs: 2000, dDurationMs: 1000, wpWinPosId: 3, segs: [{ utf8: "漢字" }] },
    { tStartMs: 3000, dDurationMs: 1500, wpWinPosId: 1, segs: [{ utf8: "furigana 3" }] },
    { tStartMs: 3000, dDurationMs: 1500, wpWinPosId: 3, segs: [{ utf8: "漢字" }] },
  ]),
  false,
);
assert.equal(karaokeTrack.format, "karaoke");
assert.equal(karaokeTrack.hasWordOffsets, false);
assert.deepEqual(plain(karaokeTrack.fragments), [{ start: 1000, end: 4500, text: "漢字" }]);

// karaoke-stylized beats karaoke when both match, and strips '/' markers.
const stylizedBothEvents = [
  { tStartMs: 1000, dDurationMs: 300, wpWinPosId: 1, segs: [{ utf8: "top1" }] },
  { tStartMs: 1000, dDurationMs: 300, wpWinPosId: 3, segs: [{ utf8: "he/" }] },
  { tStartMs: 1250, dDurationMs: 300, wpWinPosId: 1, segs: [{ utf8: "top2" }] },
  { tStartMs: 1250, dDurationMs: 300, wpWinPosId: 3, segs: [{ utf8: "hel/" }] },
  { tStartMs: 1500, dDurationMs: 300, wpWinPosId: 1, segs: [{ utf8: "top3" }] },
  { tStartMs: 1500, dDurationMs: 300, wpWinPosId: 3, segs: [{ utf8: "hell/" }] },
  { tStartMs: 1750, dDurationMs: 300, wpWinPosId: 3, segs: [{ utf8: "hello/" }] },
];
assert.equal(api.detectYoutubeCaptionFormat(stylizedBothEvents), "karaoke-stylized");
const stylizedParsed = api.parseYoutubeCaptionTrack(json3(stylizedBothEvents), false);
assert.equal(stylizedParsed.format, "karaoke-stylized");
assert.ok(stylizedParsed.fragments.every((f) => !f.text.includes("/")));

// scrolling-asr: dDurationMs inflation cap reveals true silence pause + missing final dDurationMs synthesized.
const scrollingTrack = api.parseYoutubeCaptionTrack(
  json3([
    {
      tStartMs: 0,
      dDurationMs: 2000,
      wWinId: 1,
      segs: [
        { utf8: "Hello", tOffsetMs: 0 },
        { utf8: " world.", tOffsetMs: 500 },
      ],
    },
    { tStartMs: 1800, dDurationMs: 900, wWinId: 1, aAppend: 1, segs: [{ utf8: "\n" }] },
    { tStartMs: 3000, dDurationMs: 1200, wWinId: 1, segs: [{ utf8: "Next", tOffsetMs: 0 }] },
    { tStartMs: 4200, dDurationMs: 1500, wWinId: 1, aAppend: 1, segs: [{ utf8: " line.", tOffsetMs: 0 }] },
  ]),
  true,
  "en",
);
assert.equal(scrollingTrack.format, "scrolling-asr");
assert.equal(scrollingTrack.hasWordOffsets, true);
assert.deepEqual(plain(scrollingTrack.scrollingCues), [
  { start: 0, end: 2700, text: "Hello world." },
  { start: 3000, end: 5700, text: "Next line." },
]);

const inflatedScrolling = api.parseYoutubeCaptionTrack(
  json3([
    {
      tStartMs: 2500,
      dDurationMs: 5500, // inflated to 8000ms screen lifetime
      wWinId: 1,
      segs: [
        { utf8: "I", tOffsetMs: 0 },
        { utf8: " thought", tOffsetMs: 500 },
        { utf8: " so", tOffsetMs: 1050 },
      ],
    },
    { tStartMs: 4400, dDurationMs: 100, wWinId: 1, aAppend: 1, segs: [{ utf8: "\n" }] },
    {
      tStartMs: 8500,
      // Missing dDurationMs on the final event must be synthesized, not dropped!
      wWinId: 1,
      segs: [{ utf8: "After a long silence." }],
    },
  ]),
  true,
  "en",
);
assert.equal(inflatedScrolling.format, "scrolling-asr");
const soFrag = inflatedScrolling.fragments.find((f) => f.text === "so");
const finalFrag = inflatedScrolling.fragments.at(-1);
assert.ok(soFrag, 'Expected "so" fragment');
assert.ok(soFrag.end <= 4500, `Expected inflated dDurationMs cap on "so", got end=${soFrag.end}`);
assert.ok(finalFrag.text === "After a long silence.", "Final event missing dDurationMs must not be dropped");
assert.ok(
  finalFrag.end - finalFrag.start >= 1500 && finalFrag.end - finalFrag.start <= 5000,
  `Expected synthesized final duration in [1500, 5000], got ${finalFrag.end - finalFrag.start}`,
);
assert.ok(
  finalFrag.start - soFrag.end > 1000,
  `Expected true >1000ms silence revealed, got ${finalFrag.start - soFrag.end}ms`,
);
assert.match(api.formatFragmentsForAi(inflatedScrolling.fragments), /\[PAUSE \d+ms\]/);

// Manual Auto-Sync track with tOffsetMs > 0 sets hasWordOffsets: true and triggers optimization + AI segmentation.
const autoSyncManualTrack = api.parseYoutubeCaptionTrack(
  json3([
    {
      tStartMs: 1000,
      dDurationMs: 2400,
      segs: [
        { utf8: "Manual", tOffsetMs: 0 },
        { utf8: " synced", tOffsetMs: 600 },
        { utf8: " words", tOffsetMs: 1200 },
        { utf8: " here.", tOffsetMs: 1800 },
      ],
    },
  ]),
  false,
  "en",
);
assert.equal(autoSyncManualTrack.hasWordOffsets, true);
assert.equal(autoSyncManualTrack.fragments.length, 4);
const autoSyncSession = {
  rawFragments: autoSyncManualTrack.fragments,
  scrollingFragments: autoSyncManualTrack.scrollingCues,
  sourceLanguage: "en",
  automatic: false,
  needsSegmentation: true,
  preSegmented: false,
  preferences: { smart: true },
};
const autoSyncBaselineCues = api.buildYoutubeCues(autoSyncSession);
assert.equal(autoSyncBaselineCues.length, 1);
assert.equal(autoSyncBaselineCues[0].text, "Manual synced words here.");
assert.ok(api.findNextSegmentationWindow(autoSyncSession, 1200, 1) !== null);

// Regular manual track without tOffsetMs keeps manual cues untouched and skips AI segmentation.
const plainManualSession = {
  rawFragments: manualMultiSegTrack.fragments,
  scrollingFragments: manualMultiSegTrack.scrollingCues,
  sourceLanguage: "en",
  automatic: false,
  needsSegmentation: false,
  preSegmented: false,
  preferences: { smart: true },
};
assert.deepEqual(
  plain(api.buildYoutubeCues(plainManualSession).map((c) => c.text)),
  ["- First speaker\n- Second speaker"],
);
assert.equal(api.findNextSegmentationWindow(plainManualSession, 1200, 1), null);

// 3. Baseline optimizeSubtitles & dedicated postProcessAiCues.
const optimized = api.optimizeSubtitles(raw, "en");
assert.deepEqual(plain(optimized), [
  { start: 1000, end: 4300, text: "When we arrived we sat down." },
  { start: 7000, end: 8500, text: "Again." },
]);

const rebalancedShortSentences = api.optimizeSubtitles(
  [
    { start: 1000, end: 2100, text: "Moses had died." },
    { start: 2100, end: 3800, text: "I thought the story was about him." },
    { start: 5500, end: 7000, text: "After the long pause." },
  ],
  "en",
);
assert.deepEqual(plain(rebalancedShortSentences), [
  { start: 1000, end: 3800, text: "Moses had died. I thought the story was about him." },
  { start: 5500, end: 7000, text: "After the long pause." },
]);

const hugeRun = Array.from({ length: 22 }, (_, i) => ({
  start: i * 1000,
  end: i * 1000 + 950,
  text: i === 8 ? "because" : "supercalifragilisticexpialidociousword",
}));
const hugeOptimized = api.optimizeSubtitles(hugeRun, "en");
assert.ok(hugeOptimized.length >= 2);
assert.ok(hugeOptimized.every((c) => c.text.split(/\s+/).length <= 15));

// postProcessAiCues: preserves Prompt Example 1 as 2 separate cues, respects 15-word cap, merges <1000ms flash cue,
// and never crosses >1000ms silence or speakerChange.
const promptExample1 = api.postProcessAiCues(
  [
    { start: 1000, end: 2200, text: ">> Moses had died." },
    { start: 2200, end: 3600, text: "I thought so.\u200B" },
  ],
  "en",
);
assert.deepEqual(plain(promptExample1), [
  { start: 1000, end: 2200, text: "Moses had died." },
  { start: 2200, end: 3600, text: "I thought so." },
]);

const fifteenWordCapCues = api.postProcessAiCues(
  [
    { start: 0, end: 2500, text: "One two three four five six seven eight nine ten." },
    { start: 2500, end: 5000, text: "Eleven twelve thirteen fourteen fifteen sixteen." },
  ],
  "en",
);
assert.equal(fifteenWordCapCues.length, 2);

const jaBriefMerge = api.postProcessAiCues(
  [
    { start: 0, end: 3200, text: "前回の発行よりなんなら余裕悪くね?どう?今回ちょっとイン価がレベル" },
    { start: 24881, end: 25081, text: "2" }, // 200ms flash cue after >21s pause
    { start: 25081, end: 28000, text: "やからね。もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。" },
  ],
  "ja",
);
assert.deepEqual(plain(jaBriefMerge), [
  { start: 0, end: 3200, text: "前回の発行よりなんなら余裕悪くね?どう?今回ちょっとイン価がレベル" },
  { start: 24881, end: 28000, text: "2やからね。もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。" },
]);

const protectedBriefCues = api.postProcessAiCues(
  [
    { start: 0, end: 2000, text: "Before pause." },
    { start: 3500, end: 3900, text: "Oh" }, // <1000ms, isolated by >1000ms silence before & speakerChange after
    { start: 4000, end: 6000, text: "Next speaker line.", speakerChange: true },
  ],
  "en",
);
assert.equal(protectedBriefCues.length, 3);

// 4. Hybrid deterministic index-range AI segmentation: payload schema, thinkingLevelOverride, fallbacks, & reconciliation.
const highThinkingSettings = { ...settings, thinkingLevel: "high" };
const segHandle = api.requestAiSegmentation(
  [
    { start: 1000, end: 1600, text: "hello", speakerChange: true },
    { start: 3200, end: 4000, text: "world" },
  ],
  "en",
  highThinkingSettings,
  { contextBefore: [{ text: "Previous line." }], contextAfter: [{ text: "Following line." }] },
);
const segReqPayload = JSON.parse(transport.options.data);
assert.equal(segReqPayload.reasoning_effort, "minimal");
assert.equal(segReqPayload.temperature, undefined);
assert.equal(segReqPayload.response_format.type, "json_schema");
assert.equal(segReqPayload.response_format.json_schema.name, "youtube_segmentation_cues");
assert.equal(segReqPayload.response_format.json_schema.strict, true);
assert.ok(segReqPayload.messages[1].content.includes("BEFORE (read-only context"));
assert.ok(segReqPayload.messages[1].content.includes("0: [SPK] hello"));
assert.ok(segReqPayload.messages[1].content.includes("[PAUSE 1600ms]"));
assert.ok(segReqPayload.messages[1].content.includes("AFTER (read-only context"));
segHandle.abort();
await assert.rejects(segHandle.promise, { name: "AbortError" });

// Gemini native: thinkingLevelOverride: "minimal", responseJsonSchema, and allowGenericSchemaFallback on HTTP 400.
const geminiSegSettings = api.cleanSettings({
  ...settings,
  apiFormat: "gemini-native",
  baseURL: googleBaseURL,
  model: "gemini-seg-fallback-model",
  thinkingLevel: "high",
});
const geminiSegHandle = api.requestAiSegmentation(
  [{ start: 1000, end: 2500, text: "hello world" }],
  "en",
  geminiSegSettings,
);
const geminiFirstPayload = JSON.parse(transport.options.data);
assert.equal(geminiFirstPayload.generationConfig.temperature, undefined);
assert.equal(geminiFirstPayload.generationConfig.thinkingConfig.thinkingLevel, "minimal");
assert.equal(geminiFirstPayload.generationConfig.responseMimeType, "application/json");
assert.deepEqual(geminiFirstPayload.generationConfig.responseJsonSchema.required, ["cues"]);
transport.options.onload({
  status: 400,
  responseText: JSON.stringify({ error: { message: "Generic bad request on schema" } }),
});
const geminiFallbackPayload = JSON.parse(transport.options.data);
assert.equal("responseJsonSchema" in geminiFallbackPayload.generationConfig, false);
transport.options.onload({
  status: 200,
  responseText: JSON.stringify({
    candidates: [
      {
        finishReason: "STOP",
        content: { parts: [{ text: JSON.stringify({ cues: [{ s: 0, e: 0, t: "Hello world." }] }) }] },
      },
    ],
  }),
});
const geminiSegResult = await geminiSegHandle.promise;
assert.deepEqual(plain(geminiSegResult), [{ start: 1000, end: 2500, text: "Hello world." }]);

// retryInvalidOutput: invalid structured output automatically retries once without response_format.
const retryInvalidSettings = { ...settings, model: "seg-retry-invalid-model" };
const retryInvalidHandle = api.requestAiSegmentation(
  [{ start: 1000, end: 2500, text: "hello world" }],
  "en",
  retryInvalidSettings,
);
assert.ok(JSON.parse(transport.options.data).response_format);
replyRawChat(transport.options, "not json");
assert.equal("response_format" in JSON.parse(transport.options.data), false);
replySegCues(transport.options, [{ s: 0, e: 0, t: "Hello world." }]);
assert.deepEqual(plain(await retryInvalidHandle.promise), [{ start: 1000, end: 2500, text: "Hello world." }]);

// reconcileSegmentedCues: ±1..2 lexical boundary auto-snap.
const snapFrags = [
  { start: 0, end: 400, text: "Moses" },
  { start: 400, end: 800, text: "had" },
  { start: 800, end: 1300, text: "died" },
  { start: 1300, end: 1700, text: "I" },
  { start: 1700, end: 2200, text: "thought" },
  { start: 2200, end: 2800, text: "so" },
];
const snappedCues = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      { s: 0, e: 3, t: "Moses had died." }, // off by +1 at end
      { s: 4, e: 5, t: "I thought so." }, // off by +1 at start
    ],
  }),
  snapFrags,
  "en",
);
assert.deepEqual(plain(snappedCues), [
  { start: 0, end: 1300, text: "Moses had died." },
  { start: 1300, end: 2800, text: "I thought so." },
]);

const snapTwoFrags = [
  { start: 0, end: 400, text: "First" },
  { start: 400, end: 800, text: "word" },
  { start: 800, end: 1200, text: "ends" },
  { start: 1200, end: 1600, text: "here" },
  { start: 1600, end: 2000, text: "next" },
  { start: 2000, end: 2500, text: "part" },
  { start: 2500, end: 3100, text: "finishes" },
];
const snappedTwo = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      { s: 0, e: 1, t: "First word ends here." }, // off by -2 at end
      { s: 4, e: 6, t: "Next part finishes." },
    ],
  }),
  snapTwoFrags,
  "en",
);
assert.deepEqual(plain(snappedTwo), [
  { start: 0, end: 1600, text: "First word ends here." },
  { start: 1600, end: 3100, text: "Next part finishes." },
]);

// Verifier regression #3: auto-snap repairs invalid overlapping/pause-crossing origin ranges while still rejecting genuine pause crossings.
const overlapSnapFrags = [
  { start: 0, end: 500, text: "I" },
  { start: 500, end: 1000, text: "thought" },
  { start: 1000, end: 1500, text: "so" },
  { start: 1500, end: 2000, text: "so" },
  { start: 2000, end: 2500, text: "bout" },
  { start: 2500, end: 3000, text: "that" },
];
const overlapRepaired = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      { s: 0, e: 2, t: "I thought so." },
      { s: 2, e: 5, t: "So about that." }, // invalid overlap s=2 <= prev.e=2 + minor typo fix
    ],
  }),
  overlapSnapFrags,
  "en",
);
assert.deepEqual(plain(overlapRepaired), [
  { start: 0, end: 1500, text: "I thought so." },
  { start: 1500, end: 3000, text: "So about that." },
]);

const pauseBoundaryFrags = [
  { start: 0, end: 500, text: "Hello" },
  { start: 500, end: 1000, text: "world" },
  { start: 2500, end: 3000, text: "world" }, // repeated word across >1000ms silence
  { start: 3000, end: 3500, text: "again" },
];
assert.throws(
  () =>
    api.reconcileSegmentedCues(
      JSON.stringify({ cues: [{ s: 0, e: 3, t: "Hello world world again." }] }),
      pauseBoundaryFrags,
      "en",
    ),
  /silence gap/,
);

// reconcileSegmentedCues: [i, i] single over-long fragment proportional sub-split.
const singleLongFrags = [
  {
    start: 10000,
    end: 16000,
    text: "First short clause and then a much longer second clause with extra words here",
  },
  { start: 17500, end: 19500, text: "after a clear silence" },
];
const subSplitCues = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      { s: 0, e: 0, t: "First short clause," },
      { s: 0, e: 0, t: "and then a much longer second clause with extra words here." },
      { s: 1, e: 1, t: "After a clear silence." },
    ],
  }),
  singleLongFrags,
  "en",
);
assert.equal(subSplitCues.length, 3);
assert.equal(subSplitCues[0].start, 10000);
assert.equal(subSplitCues[0].end, subSplitCues[1].start);
assert.equal(subSplitCues[1].end, 16000);
assert.ok(subSplitCues[0].end - subSplitCues[0].start >= 200);
assert.ok(
  subSplitCues[1].end - subSplitCues[1].start > subSplitCues[0].end - subSplitCues[0].start,
  "Proportional sub-split must allocate more time to the longer clause",
);
assert.equal(subSplitCues[2].start, 17500);
assert.equal(subSplitCues[2].end, 19500);

// reconcileSegmentedCues: hard >1000ms silence rejection, invalid index rejection, length divergence, & >2000ms timing gap.
assert.throws(
  () =>
    api.reconcileSegmentedCues(
      JSON.stringify({
        cues: [{ s: 0, e: 1, t: "First short clause and then a much longer second clause with extra words here after a clear silence." }],
      }),
      singleLongFrags,
      "en",
    ),
  /silence gap/,
);
assert.throws(
  () => api.reconcileSegmentedCues(JSON.stringify({ cues: [{ s: 0, e: 5, t: "Out of bounds." }] }), singleLongFrags, "en"),
  /missing valid s\/e\/t/,
);
assert.throws(
  () => api.reconcileSegmentedCues(JSON.stringify({ cues: [{ s: 0, e: 0, t: "x" }, { s: 1, e: 1, t: "y" }] }), singleLongFrags, "en"),
  /diverged/,
);

// hasTimingCoverageGap direct & via reconcileSegmentedCues (>2000ms hole despite >=85% fragment count & >=65% text length).
const gapFrags = [
  ...Array.from({ length: 19 }, (_, i) => ({
    start: i * 400,
    end: i * 400 + 380,
    text: `word${i}`,
  })),
  { start: 8000, end: 11200, text: "omitted" }, // 3200ms > 2000ms gap
];
assert.equal(
  api.hasTimingCoverageGap(gapFrags, [{ start: 0, end: 7580, text: "covered" }], 2000),
  true,
);
assert.equal(
  api.hasTimingCoverageGap(
    gapFrags,
    [
      { start: 0, end: 7580, text: "covered" },
      { start: 8000, end: 11200, text: "omitted" },
    ],
    2000,
  ),
  false,
);
assert.throws(
  () =>
    api.reconcileSegmentedCues(
      JSON.stringify({
        cues: [{ s: 0, e: 18, t: gapFrags.slice(0, 19).map((f) => f.text).join(" ") }],
      }),
      gapFrags,
      "en",
    ),
  /timing gap/,
);

// 5. Deterministic anchor windows (buildSegmentWindows), per-window baseline, & segmentationCacheKey (youtube-seg-v8).
// 5a. Ignores 1ms inter-word jitter in tail trim and breaks on terminal punctuation instead.
const jitterFrags = Array.from({ length: 90 }, (_, i) => ({
  start: i * 300 + (i > 0 ? 1 : 0), // 1ms jitter gap after every word
  end: (i + 1) * 300,
  text: i === 65 ? "sentence." : `w${i}`,
}));
const jitterWindows = api.buildSegmentWindows(jitterFrags);
assert.equal(jitterWindows[0].endIdx, 65, "Tail trim must ignore 1ms jitter and break on terminal punctuation");

// 5b. Priority order: >1000ms silence > >=600ms silence > speakerChange > terminal punctuation.
const makePriorityFrags = ({ hardSilenceAt = -1, softSilenceAt = -1, speakerAt = -1, punctAt = -1 }) => {
  const list = [];
  let t = 0;
  for (let i = 0; i < 90; i++) {
    if (i === hardSilenceAt + 1 && hardSilenceAt >= 0) t += 1200;
    else if (i === softSilenceAt + 1 && softSilenceAt >= 0) t += 700;
    else if (i > 0) t += 2; // 2ms jitter
    const start = t;
    const end = t + 200;
    t = end;
    list.push({
      start,
      end,
      text: i === punctAt ? "done." : `tok${i}`,
      ...(i === speakerAt ? { speakerChange: true } : {}),
    });
  }
  return list;
};
// Inside [75%, 100%] of 80-frag window => indices [60..79]:
assert.equal(
  api.buildSegmentWindows(
    makePriorityFrags({ hardSilenceAt: 62, softSilenceAt: 68, speakerAt: 72, punctAt: 76 }),
  )[0].endIdx,
  62,
  ">1000ms silence must beat >=600ms silence, speakerChange, and punctuation",
);
assert.equal(
  api.buildSegmentWindows(makePriorityFrags({ softSilenceAt: 64, speakerAt: 72, punctAt: 76 }))[0].endIdx,
  64,
  ">=600ms silence must beat speakerChange and punctuation",
);
assert.equal(
  api.buildSegmentWindows(makePriorityFrags({ speakerAt: 69, punctAt: 76 }))[0].endIdx,
  68,
  "speakerChange on next fragment (69) must end window at 68 and beat punctuation",
);
assert.equal(
  api.buildSegmentWindows(makePriorityFrags({ punctAt: 73 }))[0].endIdx,
  73,
  "Terminal punctuation must be used when no >=600ms silence or speakerChange exists",
);

// 5c. Per-window baseline prevents straddling-cue deletion on splice.
const twoWinFrags = Array.from({ length: 100 }, (_, i) => ({
  start: i * 350,
  end: i * 350 + 340,
  text: `token${i}`,
}));
const perWinSession = {
  rawFragments: twoWinFrags,
  scrollingFragments: twoWinFrags,
  sourceLanguage: "en",
  automatic: true,
  needsSegmentation: true,
  preSegmented: false,
  preferences: { smart: true },
};
const perWinCues = api.buildYoutubeCues(perWinSession);
assert.ok(perWinSession.segmentWindows.length >= 2);
const win0 = perWinSession.segmentWindows[0];
const win1CuesBefore = perWinCues.filter((c) => c.windowIndex === 1).map((c) => ({ ...c }));
assert.ok(win1CuesBefore.length > 0);
assert.ok(
  perWinCues.filter((c) => c.windowIndex === 0).every((c) => c.end <= win0.end),
  "Window 0 baseline cues must not straddle into window 1",
);
perWinSession.cues = perWinCues;
api.spliceSegmentedCues(
  perWinSession,
  win0.start,
  win0.end,
  [{ start: win0.start, end: win0.end, text: "Segmented window zero." }],
  0,
);
const win1CuesAfter = perWinSession.cues.filter((c) => c.windowIndex === 1);
assert.deepEqual(
  win1CuesAfter.map((c) => c.text),
  win1CuesBefore.map((c) => c.text),
  "Splicing window 0 must preserve every window 1 baseline cue intact",
);

// 5d. segmentationCacheKey (youtube-seg-v8) is independent of targetLanguage and thinkingLevel.
const segKeyA = api.segmentationCacheKey(raw.slice(0, 4), "en", {
  ...settings,
  targetLanguage: "zh-TW",
  thinkingLevel: "high",
});
const segKeyB = api.segmentationCacheKey(raw.slice(0, 4), "en", {
  ...settings,
  targetLanguage: "ja",
  thinkingLevel: "low",
});
const segKeyDiffLang = api.segmentationCacheKey(raw.slice(0, 4), "de", settings);
assert.equal(segKeyA, segKeyB);
assert.notEqual(segKeyA, segKeyDiffLang);

// 6. Track selection, caption URLs, and native bilingual merge (many-to-one & 1-to-many).
const videoId = "abcdefghijk";
const baseUrl = `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&kind=asr`;
const track = { baseUrl, languageCode: "en", kind: "asr", vssId: "a.en" };
const zhTwTrack = {
  baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=zh-TW`,
  languageCode: "zh-TW",
  kind: "",
  vssId: ".zh-TW",
};
const snapshot = { videoId, tracks: [track, zhTwTrack], audioUrls: [`${baseUrl}&pot=tok1`], observedUrls: [] };

assert.equal(api.selectYoutubeTrack(snapshot, "zh-TW"), track);
assert.equal(api.selectTargetYoutubeTrack(snapshot, track, "zh-TW"), zhTwTrack);
assert.equal(api.selectTargetYoutubeTrack(snapshot, track, "zh-TW", true), null);
assert.equal(new URL(api.youtubeCaptionUrl(track, snapshot)).searchParams.get("pot"), "tok1");
assert.throws(() => api.youtubeCaptionUrl({ ...track, baseUrl: `${baseUrl}&tlang=fr` }, snapshot), /Invalid/);

const merged = api.mergeBilingualCaptions(
  raw.slice(0, 4),
  [
    { start: 1000, end: 2500, text: "當我們到達時，" },
    { start: 2500, end: 4300, text: "便坐了下來。" },
  ],
  true,
  "en",
);
assert.equal(merged[0].text, "When we arrived we sat down.");
assert.equal(merged[0].translation, "當我們到達時，便坐了下來。");

// 1 target cue spanning 2 source cues populates both source cues (>= 50% overlap each).
const mergedOneToMany = api.mergeBilingualCaptions(
  [
    { start: 0, end: 2000, text: "First sentence." },
    { start: 2000, end: 4000, text: "Second sentence." },
  ],
  [{ start: 0, end: 4000, text: "第一句與第二句。" }],
  false,
  "en",
);
assert.equal(mergedOneToMany[0].translation, "第一句與第二句。");
assert.equal(mergedOneToMany[1].translation, "第一句與第二句。");

// 7. Preferences, privacy, parseSubtitleTranslations <think> stripping, & subtitleCueCacheKey (youtube-cue-v7).
delete storage["youtube-preferences-v1"];
const defaultPrefs = api.loadSubtitlePreferences();
assert.equal("smartContext" in defaultPrefs, false);
assert.equal(defaultPrefs.backdropOpacity, 0.42);

const noCtxHandle = api.requestSubtitleTranslation(
  {
    cues: ["Hello world."],
    contextBefore: ["Intro"],
    contextAfter: ["Next"],
    videoTitle: "Secret Video Title",
    videoSummary: "Secret Summary",
  },
  settings,
);
const noCtxReq = JSON.parse(transport.options.data);
assert.ok(!noCtxReq.messages[0].content.includes("Secret Video Title"));
assert.ok(!noCtxReq.messages[0].content.includes("Secret Summary"));
assert.ok(noCtxReq.messages[1].content.includes("contextBefore"));
noCtxHandle.abort();
await assert.rejects(noCtxHandle.promise, { name: "AbortError" });

// parseSubtitleTranslations strips inline <think>...</think> (and fenced JSON).
assert.deepEqual(
  plain(api.parseSubtitleTranslations('<think>reasoning\nstep 2</think>\n```json\n{"translations":["譯文一","譯文二"]}\n```', 2)),
  ["譯文一", "譯文二"],
);

// subtitleCueCacheKey (youtube-cue-v7) distinguishes sourceLanguage.
assert.notEqual(
  api.subtitleCueCacheKey("Gift", settings, "en"),
  api.subtitleCueCacheKey("Gift", settings, "de"),
);
assert.notEqual(
  api.subtitleCueCacheKey("手紙", settings, "zh"),
  api.subtitleCueCacheKey("手紙", settings, "ja"),
);
assert.equal(
  api.subtitleCueCacheKey("Gift", settings, "en"),
  api.subtitleCueCacheKey("Gift", settings, "en"),
);

// 8. Zero-pause progressive pipeline, 1.2s grace window, imminent fallback cap, bisect retry,
//    full-batch fill, contextBefore/After, single-batch error isolation, & identity guard.
const makeSession = (
  frags,
  { currentTime = 1.2, paused = false, smart = true, graceUntil = undefined, modelSettings = settings } = {},
) => {
  const video = {
    currentTime,
    playbackRate: 1,
    paused,
    ended: false,
    pauseCount: 0,
    playCount: 0,
    pause() {
      this.paused = true;
      this.pauseCount += 1;
    },
    play() {
      this.paused = false;
      this.playCount += 1;
      return Promise.resolve();
    },
  };
  const s = {
    video,
    player: { classList: { contains: () => false } },
    rawFragments: frags,
    scrollingFragments: frags,
    cues: [],
    segmentWindows: [],
    segmentedWindows: new Set(),
    failedSegmentWindows: new Set(),
    segmentedStarts: new Set(),
    failedSegmentStarts: new Set(),
    translatePromises: new Set(),
    activeRequests: new Set(),
    segmentPromise: null,
    automatic: true,
    needsSegmentation: true,
    preSegmented: false,
    sourceLanguage: "en",
    settings: modelSettings,
    preferences: { smart },
    generation: 0,
    running: false,
    error: null,
    seekTimer: null,
    graceTimer: null,
    transientRetryTimer: null,
    graceUntil,
    displayedCue: null,
    cacheSnapshot: {},
    controller: new AbortController(),
  };
  s.cues = api.buildYoutubeCues(s);
  return s;
};

// 8a. Zero-pause start + 1.2s grace prevents premature baseline translation, then translates AI cues cleanly.
delete storage["youtube-cache-v1"];
api.clearSessionCaches();
const twoStageSession = makeSession(raw.slice(0, 4), { currentTime: 1.2, paused: false, smart: true });
api.setSession(twoStageSession);
const runPromise = api.pumpSubtitleQueue(twoStageSession);
assert.equal(twoStageSession.video.paused, false, "Playback must NEVER be auto-paused");
assert.equal(twoStageSession.video.pauseCount, 0);
assert.ok(twoStageSession.graceUntil > Date.now(), "1.2s grace window must be armed");
assert.equal(api.isCueBlockedBySegmentation(twoStageSession, twoStageSession.cues[0], 1200), true);
assert.equal(twoStageSession.translatePromises.size, 0, "Baseline translation must wait during grace window");
assert.ok(transport.options.data.includes("Re-segment these subtitles"));
replySegCues(transport.options, [{ s: 0, e: 3, t: "When we arrived, we sat down." }]);
await flushMicrotasks();
assert.equal(twoStageSession.video.paused, false);
replyTranslations(transport.options, ["我們到達後便坐下。"]);
await runPromise;
assert.equal(twoStageSession.cues[0].translation, "我們到達後便坐下。");
assert.equal(twoStageSession.video.pauseCount, 0);
// Privacy check: no raw source text persisted in GM_setValue cache.
assert.ok(Object.keys(storage["youtube-cache-v1"]).length > 0);
assert.ok(!JSON.stringify(storage["youtube-cache-v1"]).includes("When we arrived"));

// 8b. After 1.2s grace expires while AI is still pending, ONLY imminent <=2 cues within 4s are released.
const graceFrags = Array.from({ length: 6 }, (_, i) => ({
  start: 1000 + i * 1600,
  end: 2400 + i * 1600,
  text: `Sentence number ${i} with enough words so optimizer keeps every single cue completely separate.`,
}));
const graceSession = makeSession(graceFrags, {
  currentTime: 1.0,
  paused: false,
  smart: true,
  graceUntil: Date.now() + 5000,
});
assert.equal(api.nextTranslationBatch(graceSession, 1000, 1).length, 0);
graceSession.graceUntil = Date.now() - 1; // grace expired
assert.equal(api.isCueBlockedBySegmentation(graceSession, graceSession.cues[0], 1000), false);
assert.equal(api.isCueBlockedBySegmentation(graceSession, graceSession.cues[5], 1000), true);
const fallbackBatch = api.nextTranslationBatch(graceSession, 1000, 1);
assert.equal(fallbackBatch.length, 2, "Post-grace fallback must cap at IMMINENT_FALLBACK_MAX_CUES = 2");
assert.equal(fallbackBatch[0].start, 1000);
assert.equal(fallbackBatch[1].start, 2600);

// 8c. Full-batch fill packs past 30s lookahead edge once triggered inside 30s.
const edgeFrags = [
  { start: 28000, end: 30000, text: "First cue inside the thirty second lookahead window right here." },
  { start: 31000, end: 33000, text: "Second cue just past thirty seconds should pack into batch." },
  { start: 34000, end: 36000, text: "Third cue past thirty seconds should also pack into batch." },
  { start: 37000, end: 39000, text: "Fourth cue past thirty seconds should also pack into batch." },
  { start: 40000, end: 42000, text: "Fifth cue past thirty seconds fills the five cue batch." },
  { start: 43000, end: 45000, text: "Sixth cue waits for the next batch after five cues." },
];
const edgeSession = makeSession(edgeFrags, { currentTime: 0, paused: true, smart: false });
const packedBatch = api.nextTranslationBatch(edgeSession, 0, 1);
assert.equal(packedBatch.length, 5, "Full-batch fill must pack all 5 cues across the 30s lookahead edge");

// 8d. dispatchTranslationBatches passes contextBefore & contextAfter (2 before, 2 after).
delete storage["youtube-cache-v1"];
const ctxFrags = Array.from({ length: 9 }, (_, i) => ({
  start: i * 2500,
  end: i * 2500 + 2000,
  text: `Context test sentence number ${i} long enough to remain an independent subtitle cue.`,
}));
const ctxSession = makeSession(ctxFrags, { currentTime: 5.0, paused: true, smart: false });
ctxSession.cues[0].done = true;
ctxSession.cues[0].translation = "前文0";
ctxSession.cues[1].done = true;
ctxSession.cues[1].translation = "前文1";
api.setSession(ctxSession);
const ctxBeforeCount = transport.history.length;
const ctxRun = api.pumpSubtitleQueue(ctxSession);
const ctxBatches = transport.history.slice(ctxBeforeCount);
assert.equal(ctxBatches.length, 2);
const ctxPayload0 = JSON.parse(JSON.parse(ctxBatches[0].data).messages[1].content);
assert.deepEqual(ctxPayload0.contextBefore, [ctxSession.cues[0].text, ctxSession.cues[1].text]);
assert.equal(ctxPayload0.cues.length, 5);
assert.deepEqual(ctxPayload0.contextAfter, [ctxSession.cues[7].text, ctxSession.cues[8].text]);
replyTranslations(ctxBatches[0], ["譯2", "譯3", "譯4", "譯5", "譯6"]);
replyTranslations(ctxBatches[1], ["譯7", "譯8"]);
await ctxRun;
assert.equal(ctxSession.cues[2].translation, "譯2");
assert.equal(ctxSession.cues[8].translation, "譯8");

// 8e. Live half-chunk bisect retry in ensureSegmentationLoop (>=12 fragments, splits at internal silence).
delete storage["youtube-cache-v1"];
api.clearSessionCaches();
const bisectFrags = Array.from({ length: 14 }, (_, i) => {
  const offset = i >= 7 ? 1200 : 0; // 1200ms silence between index 6 and index 7
  return {
    start: i * 500 + offset,
    end: i * 500 + 420 + offset,
    text: `part${i}`,
  };
});
const bisectSettings = { ...settings, model: "bisect-test-model" };
const bisectSession = makeSession(bisectFrags, {
  currentTime: 0.2,
  paused: false,
  smart: true,
  modelSettings: bisectSettings,
});
api.setSession(bisectSession);
const bisectHistStart = transport.history.length;
const bisectRun = api.pumpSubtitleQueue(bisectSession);
// Full window attempt 1 (schema) + attempt 2 (retryInvalidOutput fallback) both fail with invalid output:
replyRawChat(transport.options, "not valid json 1");
await flushMicrotasks();
replyRawChat(transport.options, "not valid json 2");
await flushMicrotasks();
// Now bisect fires left half (indices 0..6, 7 fragments):
const leftReqPayload = JSON.parse(transport.options.data);
assert.ok(leftReqPayload.messages[1].content.includes("cover indices 0 to 6"));
assert.ok(leftReqPayload.messages[1].content.includes("AFTER (read-only context"));
replySegCues(transport.options, [{ s: 0, e: 6, t: "part0 part1 part2 part3 part4 part5 part6." }]);
await flushMicrotasks();
// Right half (indices 0..6 representing original 7..13) fails both attempts -> falls back to optimizeSubtitles!
const rightReqPayload = JSON.parse(transport.options.data);
assert.ok(rightReqPayload.messages[1].content.includes("BEFORE (read-only context"));
assert.ok(rightReqPayload.messages[1].content.includes("part7"));
replyRawChat(transport.options, "bad right 1");
await flushMicrotasks();
replyRawChat(transport.options, "bad right 2");
await flushMicrotasks();
// Bisect spliced left AI cue + right baseline cue -> translation batch fires for both:
assert.equal(bisectSession.segmentedWindows.has(0), true);
assert.equal(bisectSession.cues.length, 2);
assert.equal(bisectSession.cues[0].text, "part0 part1 part2 part3 part4 part5 part6.");
assert.ok(bisectSession.cues[1].text.includes("part7"));
replyTranslations(transport.options, ["前半譯文。", "後半基線譯文。"]);
await bisectRun;
assert.equal(bisectSession.cues[0].translation, "前半譯文。");
assert.equal(bisectSession.cues[1].translation, "後半基線譯文。");
assert.ok(transport.history.length > bisectHistStart + 4);

// 8f. Small window (<12 frags) invalid AI segmentation falls back cleanly to local baseline without pausing.
delete storage["youtube-cache-v1"];
api.clearSessionCaches();
const fbFrags = raw.slice(0, 4).map((f) => ({ ...f, start: f.start + 200, end: f.end + 200 }));
const fbSettings = { ...settings, model: "small-fallback-model" };
const fallbackSession = makeSession(fbFrags, {
  currentTime: 1.4,
  paused: false,
  smart: true,
  modelSettings: fbSettings,
});
api.setSession(fallbackSession);
const fbRun = api.pumpSubtitleQueue(fallbackSession);
replyRawChat(transport.options, "not valid json");
await flushMicrotasks();
replyRawChat(transport.options, "still not valid json");
await flushMicrotasks();
assert.ok(fallbackSession.failedSegmentWindows.has(0));
assert.ok(fallbackSession.failedSegmentStarts.has(fbFrags[0].start));
replyTranslations(transport.options, ["基線譯文。"]);
await fbRun;
assert.equal(fallbackSession.cues[0].translation, "基線譯文。");
assert.equal(fallbackSession.video.paused, false);
assert.equal(fallbackSession.video.pauseCount, 0);

// 8g. Single-batch error isolation + partialTranslations + single-cue fallback (does NOT abort healthy concurrent batch).
delete storage["youtube-cache-v1"];
const eightCues = Array.from({ length: 8 }, (_, i) => ({
  start: 1000 + i * 2500,
  end: 3000 + i * 2500,
  text: `Independent long sentence number ${i} with plenty of words so optimizer keeps each cue distinct.`,
}));
const isolatedSession = makeSession(eightCues, { currentTime: 0.5, paused: false, smart: false });
api.setSession(isolatedSession);
const isoHistBefore = transport.history.length;
const isoRun = api.pumpSubtitleQueue(isolatedSession);
const [batch0Req, batch1Req] = transport.history.slice(isoHistBefore);
assert.ok(batch0Req && batch1Req, "Both concurrent batches must be in-flight");
let batch1Aborted = false;
batch1Req.onabort = () => {
  batch1Aborted = true;
};
// batch0 returns partial empty translation (index 1 missing) -> applies 0,2,3,4 immediately and retries ONLY cue 1!
replyTranslations(batch0Req, ["譯0", "", "譯2", "譯3", "譯4"]);
await flushMicrotasks();
assert.equal(batch1Aborted, false, "Single-batch format error must NEVER abort healthy concurrent batch");
assert.equal(isolatedSession.error, null);
assert.equal(isolatedSession.cues[0].translation, "譯0");
assert.equal(isolatedSession.cues[2].translation, "譯2");
// Single-cue fallback request is now in-flight for cue 1 only:
const singleFallbackReq = transport.options;
assert.equal(JSON.parse(JSON.parse(singleFallbackReq.data).messages[1].content).cues.length, 1);
replyTranslations(singleFallbackReq, ["單句備援譯1"]);
replyTranslations(batch1Req, ["譯5", "譯6", "譯7"]);
await isoRun;
assert.equal(isolatedSession.cues[1].translation, "單句備援譯1");
assert.equal(isolatedSession.cues[5].translation, "譯5");
assert.equal(isolatedSession.cues[7].translation, "譯7");
assert.equal(isolatedSession.error, null);

// Transient HTTP 500 on one batch marks retryAfter without aborting healthy concurrent batch or setting session.error.
delete storage["youtube-cache-v1"];
const transientSession = makeSession(eightCues, { currentTime: 0.5, paused: false, smart: false });
api.setSession(transientSession);
const transHistBefore = transport.history.length;
const transRun = api.pumpSubtitleQueue(transientSession);
const [tBatch0, tBatch1] = transport.history.slice(transHistBefore);
let tBatch1Aborted = false;
tBatch1.onabort = () => {
  tBatch1Aborted = true;
};
// Exhaust 503 with immediate non-retryable network error mock (HTTP 500 with status that fails after retries -> use HTTP 400 non-permanent).
tBatch0.onload({ status: 400, responseText: JSON.stringify({ error: { message: "Temporary upstream hiccup" } }) });
await flushMicrotasks();
assert.equal(tBatch1Aborted, false, "Transient batch error must not abort healthy concurrent batch");
assert.equal(transientSession.error, null);
replyTranslations(tBatch1, ["健康譯5", "健康譯6", "健康譯7"]);
await transRun;
assert.ok(transientSession.cues[0].retryAfter > Date.now(), "Failed transient cues must schedule retryAfter");
assert.equal(transientSession.cues[5].translation, "健康譯5");
assert.equal(transientSession.error, null);
clearTimeout(transientSession.transientRetryTimer);

// 8h. Permanent 401/403 triggers session error, redacts secrets, and never pauses playback.
assert.equal(api.isPermanentProviderError(new Error("Translation API error (HTTP 401).")), true);
assert.equal(api.isPermanentProviderError(new Error("Translation API error (HTTP 403).")), true);
assert.equal(api.isPermanentProviderError(Object.assign(new Error("mismatch"), { code: "TRANSLATION_RESPONSE_ERROR" })), false);
delete storage["youtube-cache-v1"];
const failing = {
  ...makeSession(raw.slice(0, 3), { currentTime: 1.0, paused: false, smart: false }),
  retryBaseMs: 20,
};
api.setSession(failing);
const failRun = api.pumpSubtitleQueue(failing);
assert.equal(failing.video.paused, false);
transport.options.onload({ status: 401, responseText: '{"error":{"message":"bad synthetic-subtitle-secret"}}' });
await failRun;
assert.equal(failing.cues[0].failed, true);
assert.equal(failing.retryCount, 1);
assert.equal(failing.video.paused, false);
assert.equal(failing.video.pauseCount, 0);
assert.doesNotMatch(failing.error.message, /synthetic-subtitle-secret/);
clearTimeout(failing.retryTimer);

// 8i. Cancelled seek drops late response.
delete storage["youtube-cache-v1"];
const seeking = makeSession(raw.slice(0, 4), { currentTime: 1.5, paused: true, smart: false });
api.setSession(seeking);
const inFlight = api.pumpSubtitleQueue(seeking);
const late = transport.options;
api.cancelSubtitleRequest(seeking);
seeking.video.currentTime = 1000;
replyTranslations(late, ["不應套用的舊譯文"]);
await inFlight;
assert.equal(seeking.cues[0].done, false);

// 8j. In-flight identity guard: stale translation still caches, never mutates recut cues in session.cues.
delete storage["youtube-cache-v1"];
const guardSession = makeSession(raw.slice(0, 4), { currentTime: 1.2, paused: false, smart: false });
api.setSession(guardSession);
const origBaselineText = guardSession.cues[0].text;
const guardRun = api.pumpSubtitleQueue(guardSession);
const oldTransReq = transport.options;
// Background recut replaces cue 0 with two different cues while oldTransReq is in flight:
api.spliceSegmentedCues(
  guardSession,
  1000,
  4300,
  [
    { start: 1000, end: 2500, text: "When we arrived," },
    { start: 2500, end: 4300, text: "we sat down." },
  ],
);
replyTranslations(oldTransReq, ["舊基準譯文"]);
await flushMicrotasks();
// The recut cues now trigger a fresh batch; reply to finish pumpSubtitleQueue:
replyTranslations(transport.options, ["到達時，", "便坐下了。"]);
await guardRun;
assert.equal(guardSession.cues.length, 2);
assert.equal(guardSession.cues[0].translation, "到達時，");
assert.equal(guardSession.cues[1].translation, "便坐下了。");
const oldCacheKey = api.subtitleCueCacheKey(origBaselineText, settings, "en");
assert.equal(storage["youtube-cache-v1"][oldCacheKey]?.translation, "舊基準譯文");

// 9. resegmentYoutubeSubtitles() synchronous race safety when paused + clearSessionCaches().
delete storage["youtube-cache-v1"];
api.clearSessionCaches();
const resegSession = makeSession(raw.slice(0, 4), {
  currentTime: 1.2,
  paused: true,
  smart: true,
  modelSettings: { ...settings, model: "reseg-race-model" },
});
api.setSession(resegSession);
const stalePump = api.pumpSubtitleQueue(resegSession);
const oldSegReq = transport.options;
let oldSegAborted = false;
oldSegReq.onabort = () => {
  oldSegAborted = true;
};
assert.ok(resegSession.segmentPromise !== null, "Old segmentation must be in-flight");
// Synchronously toggle smart=false and resegment while video is paused and old request is in-flight:
resegSession.preferences.smart = false;
const histBeforeReseg = transport.history.length;
api.resegmentYoutubeSubtitles();
assert.equal(oldSegAborted, true, "Old in-flight segmentation must be aborted synchronously");
assert.equal(transport.history.length, histBeforeReseg + 1, "New translation must dispatch synchronously even when paused");
const newTransReq = transport.options;
replyTranslations(newTransReq, ["暫停下即時重切譯文。"]);
await stalePump;
await flushMicrotasks();
assert.equal(resegSession.cues[0].translation, "暫停下即時重切譯文。");

// Now verify SEGMENTATION_MEM_CACHE hit across targetLanguage change + clearSessionCaches() eviction.
delete storage["youtube-cache-v1"];
api.clearSessionCaches();
const cacheMemSettingsA = { ...settings, model: "mem-cache-model", targetLanguage: "zh-TW" };
const cacheMemSettingsB = { ...settings, model: "mem-cache-model", targetLanguage: "ja" };
const memSession = makeSession(raw.slice(0, 4), {
  currentTime: 1.2,
  paused: true,
  smart: true,
  modelSettings: cacheMemSettingsA,
});
api.setSession(memSession);
const memRun1 = api.pumpSubtitleQueue(memSession);
replySegCues(transport.options, [{ s: 0, e: 3, t: "When we arrived, we sat down." }]);
await flushMicrotasks();
replyTranslations(transport.options, ["中文譯文。"]);
await memRun1;

// Switch targetLanguage to "ja" and resegment -> hits SEGMENTATION_MEM_CACHE (0 new segmentation requests!).
memSession.settings = cacheMemSettingsB;
const histBeforeMemHit = transport.history.length;
api.resegmentYoutubeSubtitles();
await flushMicrotasks();
const postHitReqs = transport.history.slice(histBeforeMemHit);
assert.equal(postHitReqs.length, 1, "Switching targetLanguage must reuse SEGMENTATION_MEM_CACHE and only translate");
assert.ok(!postHitReqs[0].data.includes("Re-segment these subtitles"));
replyTranslations(postHitReqs[0], ["日本語訳。"]);
await flushMicrotasks();
assert.equal(memSession.cues[0].translation, "日本語訳。");

// clearSessionCaches() clears BOTH SEGMENTATION_MEM_CACHE and session.cacheSnapshot.
assert.ok(Object.keys(memSession.cacheSnapshot).length > 0);
api.clearSessionCaches();
assert.deepEqual(plain(memSession.cacheSnapshot), {});
const histBeforeCleared = transport.history.length;
api.resegmentYoutubeSubtitles();
await flushMicrotasks();
const postClearReqs = transport.history.slice(histBeforeCleared);
assert.ok(postClearReqs[0].data.includes("Re-segment these subtitles"), "clearSessionCaches must evict SEGMENTATION_MEM_CACHE");
api.cancelSubtitleRequest(memSession);

// 10. Active-cue anti-flicker lock, calm status pill, & translationOnly pending indicator (renderSubtitles unit check).
{
  const makeEl = () => ({
    textContent: "",
    hidden: true,
    dataset: {},
    style: { setProperty() {}, getPropertyValue: () => "" },
  });
  const renderSandbox = vm.runInNewContext(
    `${readFileSync(new URL("../src/shared/utils.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/config.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/content.js", import.meta.url), "utf8")}
    ({
      renderSubtitles,
      setSubtitleStatus,
      setSession: (s) => { subtitleSession = s; },
      setView: (v) => { subtitleView = v; },
    })`,
    {
      URL, clearTimeout, setTimeout,
      location: { href: "https://www.youtube.com/watch?v=abcdefghijk" },
      GM_getValue: (_k, d) => d,
      GM_setValue() {},
    },
  );
  const view = {
    host: makeEl(),
    controls: makeEl(),
    statusPill: makeEl(),
    status: makeEl(),
    retry: makeEl(),
    captions: makeEl(),
    source: makeEl(),
    translation: makeEl(),
  };
  view.controls.hidden = true;
  renderSandbox.setView(view);
  const renderSession = {
    video: { currentTime: 1.5, playbackRate: 1, paused: true, ended: false },
    player: { classList: { contains: () => false } },
    cues: [{ start: 1000, end: 4000, text: "Original cue.", translation: "", done: false }],
    preferences: { translationOnly: false },
    nativeBilingual: false,
    displayedCue: null,
    lastRenderedCueStart: null,
    renderTimer: null,
  };
  renderSandbox.setSession(renderSession);

  // Calm status pill: non-error status hides when captions are visible; error pill stays visible.
  renderSandbox.setSubtitleStatus("Translating nearby captions…", false);
  renderSandbox.renderSubtitles(renderSession);
  assert.equal(view.captions.hidden, false);
  assert.equal(view.statusPill.hidden, true, "Calm status pill must hide when captions are visible");
  assert.equal(view.translation.dataset.pending, "true");

  // Pending -> resolved transition sets one-shot data-resolved="true" when cue wasn't locked yet.
  renderSession.cues[0].translation = "基準譯文。";
  renderSession.cues[0].done = true;
  renderSandbox.renderSubtitles(renderSession);
  assert.equal(view.translation.textContent, "基準譯文。");
  assert.equal(view.translation.dataset.pending, undefined);
  assert.equal(view.translation.dataset.resolved, "true");

  // Active-cue anti-flicker lock: background AI recut changes session.cues mid-read -> holds displayedCue until end!
  renderSession.cues = [
    { start: 1000, end: 2400, text: "Recut part 1.", translation: "重切第一段。", done: true },
    { start: 2400, end: 4000, text: "Recut part 2.", translation: "重切第二段。", done: true },
  ];
  renderSession.video.currentTime = 2.0;
  renderSandbox.renderSubtitles(renderSession);
  assert.equal(view.source.textContent, "Original cue.", "Anti-flicker lock must hold displayed cue mid-read");
  assert.equal(view.translation.textContent, "基準譯文。");

  // Once playhead passes displayedCue.end (4000ms), lock releases cleanly to the new cue.
  renderSession.cues.push({ start: 4000, end: 6000, text: "Next cue.", translation: "下一句。", done: true });
  renderSession.video.currentTime = 4.1;
  renderSandbox.renderSubtitles(renderSession);
  assert.equal(view.source.textContent, "Next cue.");
  assert.equal(view.translation.textContent, "下一句。");

  // translationOnly pending indicator: captions stay visible with pending="true" while cue is translating.
  renderSession.preferences.translationOnly = true;
  renderSession.displayedCue = null;
  renderSession.cues.push({ start: 7000, end: 9000, text: "Pending line.", translation: "", done: false });
  renderSession.video.currentTime = 7.5;
  renderSandbox.renderSubtitles(renderSession);
  assert.equal(view.source.hidden, true);
  assert.equal(view.captions.hidden, false, "translationOnly must remain visible to show pending indicator");
  assert.equal(view.translation.dataset.pending, "true");

  // Error pill remains visible even while captions are visible.
  renderSandbox.setSubtitleStatus("API auth failed", true);
  assert.equal(view.statusPill.hidden, false);
  assert.equal(view.retry.hidden, false);
  clearTimeout(view.errorTimer);
}

// 10b. Verifier regressions #1 & #2: no status-pill flash on silence gaps during active lookahead,
//      plus 1ms-early setTimeout clock-skew safety on graceTimer & staggered transientRetryTimer.
{
  let fakeNow = 100000;
  let nextTimerId = 1;
  const timers = new Map();
  const fakeSetTimeout = (fn, ms) => {
    const id = nextTimerId++;
    timers.set(id, { fn, due: fakeNow + Math.max(0, Number(ms) || 0) });
    return id;
  };
  const fakeClearTimeout = (id) => {
    timers.delete(id);
  };
  const makeEl = () => ({
    textContent: "",
    hidden: true,
    dataset: {},
    style: { setProperty() {}, getPropertyValue: () => "" },
  });
  const reqQueue = [];
  const fakeDate = class extends Date {
    static now() {
      return fakeNow;
    }
  };
  const clockSandbox = vm.runInNewContext(
    `${readFileSync(new URL("../src/shared/utils.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/config.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/content.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/jobs.js", import.meta.url), "utf8")}
    ({
      pumpSubtitleQueue,
      renderSubtitles,
      setSubtitleStatus,
      buildYoutubeCues,
      setSession: (s) => { subtitleSession = s; },
      setView: (v) => { subtitleView = v; },
    })`,
    {
      AbortController,
      Date: fakeDate,
      URL,
      setTimeout: fakeSetTimeout,
      clearTimeout: fakeClearTimeout,
      location: { href: "https://www.youtube.com/watch?v=abcdefghijk" },
      GM_getValue: (_k, d) => d,
      GM_setValue() {},
      loadCache: () => ({}),
      saveCache: (entries) => ({ ...entries }),
      optimizeSubtitles: api.optimizeSubtitles,
      segmentationCacheKey: api.segmentationCacheKey,
      subtitleCueCacheKey: api.subtitleCueCacheKey,
      requestAiSegmentation: (frags) => {
        let resolveReq, rejectReq;
        const promise = new Promise((res, rej) => {
          resolveReq = res;
          rejectReq = rej;
        });
        const handle = { kind: "seg", frags, promise, resolve: resolveReq, reject: rejectReq, abort() {} };
        reqQueue.push(handle);
        return handle;
      },
      requestSubtitleTranslation: (input) => {
        let resolveReq, rejectReq;
        const promise = new Promise((res, rej) => {
          resolveReq = res;
          rejectReq = rej;
        });
        const handle = { kind: "trans", input, promise, resolve: resolveReq, reject: rejectReq, abort() {} };
        reqQueue.push(handle);
        return handle;
      },
      redactProviderDiagnostic: (m) => m,
    },
  );

  const view = {
    host: makeEl(),
    controls: makeEl(),
    statusPill: makeEl(),
    status: makeEl(),
    retry: makeEl(),
    captions: makeEl(),
    source: makeEl(),
    translation: makeEl(),
  };
  view.controls.hidden = true;
  clockSandbox.setView(view);

  // Part A: Status pill must NOT flash on silence gap (t=3.0s) between translated cues while Window 1 lookahead is still segmenting.
  const pillSession = {
    video: { currentTime: 1.0, playbackRate: 1, paused: false, ended: false },
    player: { classList: { contains: () => false } },
    rawFragments: [
      { start: 0, end: 2500, text: "First translated cue right here." },
      { start: 4000, end: 6500, text: "Second translated cue after pause." },
      { start: 30000, end: 33000, text: "Far lookahead window one cue." },
    ],
    cues: [],
    segmentWindows: [],
    segmentedWindows: new Set(),
    failedSegmentWindows: new Set(),
    segmentedStarts: new Set(),
    failedSegmentStarts: new Set(),
    translatePromises: new Set(),
    activeRequests: new Set(),
    segmentPromise: null,
    automatic: true,
    needsSegmentation: true,
    preSegmented: false,
    sourceLanguage: "en",
    settings,
    preferences: { smart: true, translationOnly: false },
    generation: 0,
    running: false,
    error: null,
    seekTimer: null,
    graceTimer: null,
    transientRetryTimer: null,
    graceUntil: undefined,
    displayedCue: null,
    cacheSnapshot: {},
    controller: new AbortController(),
  };
  pillSession.cues = clockSandbox.buildYoutubeCues(pillSession);
  clockSandbox.setSession(pillSession);
  clockSandbox.setSubtitleStatus("Translating nearby captions…", false);
  const pillPump = clockSandbox.pumpSubtitleQueue(pillSession);

  // Window 0 segmentation completes -> Window 1 segmentation starts immediately (stays in-flight!) AND Window 0 translation starts.
  const win0Seg = reqQueue.shift();
  assert.equal(win0Seg.kind, "seg");
  win0Seg.resolve([
    { start: 0, end: 2500, text: "First translated cue right here." },
    { start: 4000, end: 6500, text: "Second translated cue after pause." },
  ]);
  await flushMicrotasks();
  const win0Trans = reqQueue.find((r) => r.kind === "trans");
  const win1Seg = reqQueue.find((r) => r.kind === "seg");
  assert.ok(win0Trans && win1Seg, "Window 0 translation and Window 1 lookahead segmentation must both be active");
  win0Trans.resolve(["第一句譯文。", "第二句譯文。"]);
  await flushMicrotasks();
  // Window 1 is STILL segmenting (pillSession.segmentPromise !== null), yet non-error status must already be cleared!
  assert.ok(pillSession.segmentPromise !== null);
  assert.equal(view.status.textContent, "", "Non-error status must clear once nearby translations apply");
  // Move playhead into the 2500..4000ms silence gap: captions hide AND statusPill must stay hidden (no flash!).
  pillSession.video.currentTime = 3.0;
  clockSandbox.renderSubtitles(pillSession);
  assert.equal(view.captions.hidden, true);
  assert.equal(view.statusPill.hidden, true, "Status pill must NEVER flash during silence gaps while lookahead prefetches");
  // Clean up pillSession:
  win1Seg.resolve([{ start: 30000, end: 33000, text: "Far lookahead window one cue." }]);
  await flushMicrotasks();
  const win1Trans = reqQueue.find((r) => r.kind === "trans" && r !== win0Trans);
  if (win1Trans) win1Trans.resolve(["遠端視窗譯文。"]);
  await pillPump;
  reqQueue.length = 0;
  timers.clear();

  // Part B: 1ms-early graceTimer must still set graceUntil=0 and dispatch imminent fallback cues.
  const skewSession = {
    ...pillSession,
    video: { currentTime: 0.5, playbackRate: 1, paused: false, ended: false },
    rawFragments: [
      { start: 0, end: 2000, text: "Imminent sentence one with enough words to stay separate." },
      { start: 2200, end: 3800, text: "Imminent sentence two with enough words to stay separate." },
      { start: 6000, end: 8000, text: "Later sentence three outside imminent fallback window." },
    ],
    cues: [],
    segmentWindows: [],
    segmentedWindows: new Set(),
    failedSegmentWindows: new Set(),
    segmentedStarts: new Set(),
    failedSegmentStarts: new Set(),
    translatePromises: new Set(),
    activeRequests: new Set(),
    segmentPromise: null,
    graceTimer: null,
    transientRetryTimer: null,
    graceUntil: undefined,
    displayedCue: null,
    cacheSnapshot: {},
    controller: new AbortController(),
  };
  skewSession.cues = clockSandbox.buildYoutubeCues(skewSession);
  clockSandbox.setSession(skewSession);
  const skewPump = clockSandbox.pumpSubtitleQueue(skewSession);
  assert.equal(reqQueue.length, 1);
  assert.equal(reqQueue[0].kind, "seg");
  const graceId = skewSession.graceTimer;
  assert.ok(timers.has(graceId), "graceTimer must be scheduled");
  // Simulate setTimeout firing 1ms EARLY (fakeNow === graceUntil - 1):
  fakeNow = skewSession.graceUntil - 1;
  const graceEntry = timers.get(graceId);
  timers.delete(graceId);
  graceEntry.fn();
  assert.equal(skewSession.graceUntil, 0, "graceTimer callback must zero graceUntil against 1ms clock skew");
  const earlyFallbackTrans = reqQueue.find((r) => r.kind === "trans");
  assert.ok(earlyFallbackTrans, "1ms-early graceTimer must still dispatch imminent fallback translation");
  assert.equal(earlyFallbackTrans.input.cues.length, 2);

  // Part C: 1ms-early transientRetryTimer + staggered retryAfter re-arms automatically for later cues.
  skewSession.cues[2].retryAfter = fakeNow + 15000;
  // Fail the fallback batch with a transient error (sets retryAfter = fakeNow + 10000 on cues[0..1]):
  earlyFallbackTrans.reject(new Error("Temporary upstream hiccup"));
  await flushMicrotasks();
  const retryId = skewSession.transientRetryTimer;
  assert.ok(timers.has(retryId), "transientRetryTimer must be armed");
  const cue0RetryAt = skewSession.cues[0].retryAfter;
  // Fire transientRetryTimer 1ms EARLY relative to cue0RetryAt:
  fakeNow = cue0RetryAt - 1;
  const retryEntry = timers.get(retryId);
  timers.delete(retryId);
  retryEntry.fn();
  assert.equal(skewSession.cues[0].retryAfter, undefined, "1ms-early transientRetryTimer must clear skewed retryAfter");
  assert.ok(
    reqQueue.filter((r) => r.kind === "trans").length >= 2,
    "1ms-early transientRetryTimer must immediately re-dispatch ready cues",
  );
  assert.ok(
    skewSession.transientRetryTimer !== null && timers.has(skewSession.transientRetryTimer),
    "transientRetryTimer must re-arm automatically for staggered later retryAfter cues",
  );
  // Settle open promises cleanly:
  skewSession.controller.abort();
  for (const r of reqQueue) r.reject(Object.assign(new Error("cancelled"), { name: "AbortError" }));
  await skewPump;
  timers.clear();
}

// 11. Auto-start skips same-language Chinese videos unless forceAi is enabled; Auto-Sync manual track loads with needsSegmentation=true.
{
  const zhSnapshot = {
    videoId,
    tracks: [
      {
        baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=zh-CN`,
        languageCode: "zh-CN",
        kind: "",
        vssId: ".zh-CN",
      },
    ],
  };
  const autoCalls = [];
  const sandbox = vm.runInNewContext(
    `${readFileSync(new URL("../src/shared/utils.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/config.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/jobs.js", import.meta.url), "utf8")}
    ({
      startYoutubeSubtitles,
      loadYoutubeCaptions,
      getSession: () => subtitleSession,
      setView: (v) => { subtitleView = v; },
    })`,
    {
      AbortController, URL, clearTimeout, setTimeout,
      GM_getValue: (_k, d) => d,
      loadSettings: () => settings,
      requireReadySettings: (s) => s,
      youtubeVideoId: () => videoId,
      youtubeRouteInfo: () => ({ videoId, mode: "watch" }),
      captionBridgeRequest: async (action) => (action === "snapshot" ? zhSnapshot : null),
      selectYoutubeTrack: api.selectYoutubeTrack,
      selectTargetYoutubeTrack: api.selectTargetYoutubeTrack,
      sameLanguage: api.sameLanguage,
      setSubtitleStatus() {},
      cancelledError: () => Object.assign(new Error("cancelled"), { name: "AbortError" }),
      requestSubtitleTranslation: () => {
        autoCalls.push(1);
        return { promise: Promise.resolve([]), abort() {} };
      },
    },
  );
  sandbox.setView({
    player: { classList: { add() {}, remove() {}, contains: () => false }, style: {} },
    video: { currentTime: 0, playbackRate: 1, paused: true, addEventListener() {}, removeEventListener() {} },
    trigger: { dataset: {} },
    toggle: { textContent: "", setAttribute() {} },
    status: { dataset: {} },
    retry: {},
    captions: {},
    source: {},
    translation: { dataset: {} },
    host: { dataset: {} },
    preferences: { enabled: true, smart: true, forceAi: false, translationOnly: false },
  });
  await sandbox.startYoutubeSubtitles(true);
  assert.equal(sandbox.getSession(), null);
  assert.equal(autoCalls.length, 0);

  // Verify loadYoutubeCaptions detects manual Auto-Sync track (kind: "" + tOffsetMs > 0) and sets needsSegmentation=true.
  const autoSyncSnapshot = {
    videoId,
    tracks: [
      {
        baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en`,
        languageCode: "en",
        kind: "",
        vssId: ".en",
      },
    ],
    audioUrls: [],
    observedUrls: [],
  };
  const autoSyncBody = json3([
    {
      tStartMs: 1000,
      dDurationMs: 2400,
      segs: [
        { utf8: "Auto", tOffsetMs: 0 },
        { utf8: " sync", tOffsetMs: 600 },
        { utf8: " manual", tOffsetMs: 1200 },
        { utf8: " track.", tOffsetMs: 1800 },
      ],
    },
  ]);
  const loadSandbox = vm.runInNewContext(
    `${readFileSync(new URL("../src/shared/utils.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/config.js", import.meta.url), "utf8")}
    ${readFileSync(new URL("../src/youtube/jobs.js", import.meta.url), "utf8")}
    ({ loadYoutubeCaptions })`,
    {
      AbortController, URL, clearTimeout, setTimeout,
      GM_getValue: (_k, d) => d,
      youtubeVideoId: () => videoId,
      captionBridgeRequest: async (action) => (action === "snapshot" ? autoSyncSnapshot : autoSyncBody),
      selectYoutubeTrack: api.selectYoutubeTrack,
      selectTargetYoutubeTrack: api.selectTargetYoutubeTrack,
      sameLanguage: api.sameLanguage,
      youtubeCaptionUrl: api.youtubeCaptionUrl,
      youtubeTrackKey: api.youtubeTrackKey,
      parseYoutubeCaptionTrack: api.parseYoutubeCaptionTrack,
      optimizeSubtitles: api.optimizeSubtitles,
      setSubtitleStatus() {},
      cancelledError: () => Object.assign(new Error("cancelled"), { name: "AbortError" }),
    },
  );
  const autoSyncLoadSession = {
    videoId,
    auto: false,
    settings,
    preferences: { smart: true, forceAi: false },
    controller: new AbortController(),
  };
  const loadedAutoSync = await loadSandbox.loadYoutubeCaptions(autoSyncLoadSession);
  assert.equal(autoSyncLoadSession.needsSegmentation, true);
  assert.equal(autoSyncLoadSession.segmentWindows.length, 1);
  assert.equal(loadedAutoSync.cues.length, 1);
  assert.equal(loadedAutoSync.cues[0].text, "Auto sync manual track.");
}

api.setSession(null);
void context;
console.log("YouTube subtitle checks passed");
