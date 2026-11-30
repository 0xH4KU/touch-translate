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

// 2b. scrolling-asr separates tight acoustic speechEnd from display end, revealing real breath pauses
//     while coarse multi-sentence ASR fragments pre-split at internal hard terminal punctuation.
const breathPauseTrack = api.parseYoutubeCaptionTrack(
  json3([
    {
      tStartMs: 1000,
      dDurationMs: 5000,
      wWinId: 1,
      segs: [
        { utf8: "When", tOffsetMs: 0 },
        { utf8: " Moses", tOffsetMs: 250 },
        { utf8: " finally", tOffsetMs: 500 },
        { utf8: " had", tOffsetMs: 750 },
        { utf8: " died", tOffsetMs: 1000 },
      ],
    },
    { tStartMs: 2850, dDurationMs: 100, wWinId: 1, aAppend: 1, segs: [{ utf8: "\n" }] },
    {
      tStartMs: 2900,
      dDurationMs: 2000,
      wWinId: 1,
      segs: [
        { utf8: "I", tOffsetMs: 0 },
        { utf8: " thought", tOffsetMs: 250 },
        { utf8: " so", tOffsetMs: 550 },
      ],
    },
  ]),
  true,
  "en",
);
const diedFrag = breathPauseTrack.fragments.find((f) => f.text === "died");
const iFrag = breathPauseTrack.fragments.find((f) => f.text === "I");
assert.ok(diedFrag && iFrag);
assert.equal(diedFrag.end, 2850, "Display end stays comfortable up to append/cap");
assert.ok(
  api.fragmentSpeechGap(diedFrag, iFrag) >= 480,
  `Expected tight speechEnd to reveal >=480ms breath pause, got ${api.fragmentSpeechGap(diedFrag, iFrag)}ms`,
);
const breathOptimized = api.optimizeSubtitles(breathPauseTrack.fragments, "en");
assert.equal(breathOptimized.length, 2, "Breath pause >=480ms after >=5 words must break into 2 cues");

// Regression from live logs: slow multi-word line chunks (9-14 words over 4.5-5.5s) must NEVER fabricate fake [PAUSE] markers!
const slowEssayTrack = api.parseYoutubeCaptionTrack(
  json3([
    {
      tStartMs: 10000,
      dDurationMs: 5415,
      segs: [{ utf8: "All in an attempt to fix my moldy, over-stimulated brain. At first, I just" }],
    },
    {
      tStartMs: 15415,
      dDurationMs: 4520,
      segs: [{ utf8: "wanted a break. The further I traveled into these" }],
    },
    {
      tStartMs: 19935,
      dDurationMs: 4200,
      segs: [{ utf8: "lonely, isolated worlds, the more something became clear." }],
    },
  ]),
  true,
  "en",
);
const essayFormatted = api.formatFragmentsForAi(slowEssayTrack.fragments);
assert.ok(
  !/\[PAUSE\b/.test(essayFormatted),
  `Slow multi-word continuous narration must NOT emit fake [PAUSE] markers, got:\n${essayFormatted}`,
);
const essayAligned = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      { src: "All in an attempt to fix my moldy, over-stimulated brain.", tr: "這一切都是為了修復我那發霉、過度刺激的大腦。" },
      { src: "At first, I just wanted a break.", tr: "起初，我只是想休息一下。" },
      { src: "The further I traveled into these lonely, isolated worlds, the more something became clear.", tr: "隨著我越深入這些孤獨、與世隔絕的世界，有件事變得越來越清晰。" },
    ],
  }),
  slowEssayTrack.fragments,
  "en",
  { requireTranslation: true },
);
assert.equal(essayAligned.length, 3);
assert.equal(essayAligned[0].start, 10000);
assert.equal(essayAligned[1].start, essayAligned[0].end);
assert.equal(essayAligned[2].start, essayAligned[1].end);
assert.equal(essayAligned[2].end, 24135);

const coarseJaTrack = api.parseYoutubeCaptionTrack(
  json3([
    event(0, 3500, "前回の発行よりなんなら余裕悪くね?どう?今回ちょっとイン価がレベル"),
    event(3500, 200, "2"),
    event(3700, 3500, "やからね。もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。"),
  ]),
  true,
  "ja",
);
assert.equal(
  coarseJaTrack.fragments.length,
  6,
  "Coarse multi-sentence ASR fragments must pre-split on internal hard terminal punctuation",
);
assert.equal(coarseJaTrack.fragments[0].text, "前回の発行よりなんなら余裕悪くね?");
assert.equal(coarseJaTrack.fragments[1].text, "どう?");
assert.equal(coarseJaTrack.fragments[2].text, "今回ちょっとイン価がレベル");
assert.equal(coarseJaTrack.fragments[3].text, "2");
assert.equal(coarseJaTrack.fragments[4].text, "やからね。");
assert.equal(coarseJaTrack.fragments[5].text, "もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。");

// 3. Baseline optimizeSubtitles & dedicated postProcessAiCues.
const optimized = api.optimizeSubtitles(raw, "en");
assert.deepEqual(plain(optimized), [
  { start: 1000, end: 4300, text: "When we arrived we sat down." },
  { start: 7000, end: 8500, text: "Again." },
]);

// optimizeSubtitles must NOT glue two independent complete sentences across hard terminal punctuation.
const separateSentences = api.optimizeSubtitles(
  [
    { start: 1000, end: 2100, text: "Moses had died." },
    { start: 2100, end: 3800, text: "I thought the story was about him." },
    { start: 5500, end: 7000, text: "After the long pause." },
  ],
  "en",
);
assert.deepEqual(plain(separateSentences), [
  { start: 1000, end: 2100, text: "Moses had died." },
  { start: 2100, end: 3800, text: "I thought the story was about him." },
  { start: 5500, end: 7000, text: "After the long pause." },
]);

// optimizeSubtitles breaks naturally on clause starters (fixing dead >250 char guard) and avoids trailing hangers.
const clauseWords = "Today we are going to talk about layouts because modern browsers render frames quickly when scrolling the page"
  .split(" ")
  .map((word, i) => ({ start: i * 250, end: (i + 1) * 250, text: word }));
const clauseOptimized = api.optimizeSubtitles(clauseWords, "en");
assert.ok(clauseOptimized.length >= 2);
assert.ok(clauseOptimized[0].text.endsWith("layouts"), `Expected clause split before "because", got "${clauseOptimized[0].text}"`);
assert.ok(clauseOptimized[1].text.startsWith("because"), `Expected second cue to start with "because", got "${clauseOptimized[1].text}"`);

const hugeRun = Array.from({ length: 22 }, (_, i) => ({
  start: i * 1000,
  end: i * 1000 + 950,
  text: i === 8 ? "because" : "supercalifragilisticexpialidociousword",
}));
const hugeOptimized = api.optimizeSubtitles(hugeRun, "en");
assert.ok(hugeOptimized.length >= 2);
assert.ok(hugeOptimized.every((c) => c.text.split(/\s+/).length <= 15));

// postProcessAiCues: preserves Prompt Example 1 as 2 separate cues, respects 15-word cap, merges <1000ms flash cue
// (including merging translations!), and never crosses >1000ms silence or speakerChange.
const promptExample1 = api.postProcessAiCues(
  [
    { start: 1000, end: 2200, text: ">> Moses had died.", translation: "摩西已經過世了。", done: true },
    { start: 2200, end: 3600, text: "I thought so.\u200B", translation: "我還以為如此。", done: true },
  ],
  "en",
);
assert.deepEqual(plain(promptExample1), [
  { start: 1000, end: 2200, text: "Moses had died.", translation: "摩西已經過世了。", done: true, failed: false },
  { start: 2200, end: 3600, text: "I thought so.", translation: "我還以為如此。", done: true, failed: false },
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
    { start: 0, end: 3200, text: "前回の発行よりなんなら余裕悪くね?どう?今回ちょっとイン価がレベル", translation: "第一句", done: true },
    { start: 24881, end: 25081, text: "2", translation: "2", done: true }, // 200ms flash cue after >21s pause
    { start: 25081, end: 28000, text: "やからね。もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。", translation: "級嘛，傷害可能很痛。", done: true },
  ],
  "ja",
);
assert.deepEqual(plain(jaBriefMerge), [
  { start: 0, end: 3200, text: "前回の発行よりなんなら余裕悪くね?どう?今回ちょっとイン価がレベル", translation: "第一句", done: true, failed: false },
  { start: 24881, end: 28000, text: "2やからね。もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。", translation: "2級嘛，傷害可能很痛。", done: true, failed: false },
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

// 4. Single-stage AI segment-and-translate + character-stream monotonic alignment (word-level, coarse cross-fragment, & DP tolerance).
const highThinkingSettings = { ...settings, thinkingLevel: "high" };
const segHandle = api.requestAiSegmentAndTranslate(
  [
    { start: 1000, end: 1600, text: "hello", speakerChange: true },
    { start: 3200, end: 4000, text: "world" },
  ],
  "en",
  highThinkingSettings,
  { contextBefore: [{ text: "Previous line." }], contextAfter: [{ text: "Following line." }] },
);
const segReqPayload = JSON.parse(transport.options.data);
assert.equal(segReqPayload.reasoning_effort, "low", "High thinking must cap at low for fast real-time subtitles");
assert.equal(segReqPayload.temperature, undefined);
assert.equal(segReqPayload.response_format.type, "json_schema");
assert.equal(segReqPayload.response_format.json_schema.name, "youtube_segment_and_translate");
assert.equal(segReqPayload.response_format.json_schema.strict, true);
assert.ok(segReqPayload.messages[1].content.includes("BEFORE (read-only context"));
assert.ok(segReqPayload.messages[1].content.includes("[SPK] hello"));
assert.ok(segReqPayload.messages[1].content.includes("[PAUSE 1600ms]"));
assert.ok(segReqPayload.messages[1].content.includes("AFTER (read-only context"));
segHandle.abort();
await assert.rejects(segHandle.promise, { name: "AbortError" });

// Minimal thinking preference is preserved verbatim.
const minimalHandle = api.requestAiSegmentAndTranslate(
  [{ start: 1000, end: 2500, text: "hello world" }],
  "en",
  { ...settings, thinkingLevel: "minimal" },
);
assert.equal(JSON.parse(transport.options.data).reasoning_effort, "minimal");
minimalHandle.abort();
await assert.rejects(minimalHandle.promise, { name: "AbortError" });

// Gemini native: capped low thinking, responseJsonSchema, and allowGenericSchemaFallback on HTTP 400.
const geminiSegSettings = api.cleanSettings({
  ...settings,
  apiFormat: "gemini-native",
  baseURL: googleBaseURL,
  model: "gemini-seg-fallback-model",
  thinkingLevel: "high",
});
const geminiSegHandle = api.requestAiSegmentAndTranslate(
  [{ start: 1000, end: 2500, text: "hello world" }],
  "en",
  geminiSegSettings,
);
const geminiFirstPayload = JSON.parse(transport.options.data);
assert.equal(geminiFirstPayload.generationConfig.temperature, undefined);
assert.equal(geminiFirstPayload.generationConfig.thinkingConfig.thinkingLevel, "low");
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
        content: {
          parts: [{ text: JSON.stringify({ cues: [{ src: "Hello world.", tr: "你好世界。" }] }) }],
        },
      },
    ],
  }),
});
const geminiSegResult = await geminiSegHandle.promise;
assert.deepEqual(plain(geminiSegResult), [
  { start: 1000, end: 2500, text: "Hello world.", translation: "你好世界。", done: true, failed: false },
]);

// retryInvalidOutput: invalid structured output automatically retries once without response_format.
const retryInvalidSettings = { ...settings, model: "seg-retry-invalid-model" };
const retryInvalidHandle = api.requestAiSegmentAndTranslate(
  [{ start: 1000, end: 2500, text: "hello world" }],
  "en",
  retryInvalidSettings,
);
assert.ok(JSON.parse(transport.options.data).response_format);
replyRawChat(transport.options, "not json");
assert.equal("response_format" in JSON.parse(transport.options.data), false);
replySegCues(transport.options, [{ src: "Hello world.", tr: "你好世界。" }]);
assert.deepEqual(plain(await retryInvalidHandle.promise), [
  { start: 1000, end: 2500, text: "Hello world.", translation: "你好世界。", done: true, failed: false },
]);

// alignSegmentedCues: exact word-level timestamps without any integer index counting.
const snapFrags = [
  { start: 0, end: 400, text: "Moses" },
  { start: 400, end: 800, text: "had" },
  { start: 800, end: 1300, text: "died" },
  { start: 1300, end: 1700, text: "I" },
  { start: 1700, end: 2200, text: "thought" },
  { start: 2200, end: 2800, text: "so" },
];
const alignedExact = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      { src: "Moses had died.", tr: "摩西已經過世了。" },
      { src: "I thought so.", tr: "我也是這麼想的。" },
    ],
  }),
  snapFrags,
  "en",
  { requireTranslation: true },
);
assert.deepEqual(plain(alignedExact), [
  { start: 0, end: 1300, text: "Moses had died.", translation: "摩西已經過世了。", done: true, failed: false },
  { start: 1300, end: 2800, text: "I thought so.", translation: "我也是這麼想的。", done: true, failed: false },
]);

// alignSegmentedCues: DP tolerates minor ASR typo fixes ("bout" -> "about") and dropped stutters ("so so") while snapping to exact word boundaries!
const dpFrags = [
  { start: 0, end: 500, text: "I" },
  { start: 500, end: 1000, text: "thought" },
  { start: 1000, end: 1500, text: "so" },
  { start: 1500, end: 2000, text: "so" },
  { start: 2000, end: 2500, text: "bout" },
  { start: 2500, end: 3000, text: "that" },
];
const dpAligned = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      { src: "I thought so.", tr: "我就這樣覺得。" },
      { src: "So about that.", tr: "說到那件事。" },
    ],
  }),
  dpFrags,
  "en",
  { requireTranslation: true },
);
assert.deepEqual(plain(dpAligned), [
  { start: 0, end: 1500, text: "I thought so.", translation: "我就這樣覺得。", done: true, failed: false },
  { start: 1500, end: 3000, text: "So about that.", translation: "說到那件事。", done: true, failed: false },
]);

// alignSegmentedCues: Coarse Japanese fragments can split mid-fragment and recombine across fragments cleanly!
const coarseJaFrags = [
  { start: 0, end: 3500, text: "前回の発行よりなんなら余裕悪くね?どう?今回ちょっとイン価がレベル" },
  { start: 3500, end: 3700, text: "2" },
  { start: 3700, end: 7200, text: "やからね。もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。" },
];
const jaCrossFrag = api.reconcileSegmentedCues(
  JSON.stringify({
    cues: [
      { src: "前回の発行よりなんなら余裕悪くね？どう？", tr: "比起上次是不是輕鬆多了？你覺得呢？" },
      { src: "今回ちょっとイン価がレベル2やからね。", tr: "畢竟這次印記是等級 2 嘛。" },
      { src: "もしかしたらその価ダメージがめちゃめちゃ強いかもしらん。", tr: "說不定那個傷害會超級痛。" },
    ],
  }),
  coarseJaFrags,
  "ja",
  { requireTranslation: true },
);
assert.equal(jaCrossFrag.length, 3);
assert.equal(jaCrossFrag[0].start, 0);
assert.ok(jaCrossFrag[0].end > 1500 && jaCrossFrag[0].end < 2500);
assert.equal(jaCrossFrag[1].start, jaCrossFrag[0].end, "Mid-fragment split must be seamless");
assert.ok(jaCrossFrag[1].end > 3700 && jaCrossFrag[1].end < 4600, "Middle sentence must cross Fragment 0 + 1 + head of Fragment 2");
assert.equal(jaCrossFrag[2].start, jaCrossFrag[1].end);
assert.equal(jaCrossFrag[2].end, 7200);

// alignSegmentedCues: dead-air silence clamp (>2.2s gap) clamps without discarding the window,
// while hallucinated/wrong-language src is rejected cleanly.
const deadAirFrags = [
  { start: 0, end: 1500, text: "Hello there friend" },
  { start: 6000, end: 6400, text: "ok" },
];
const deadAirClamped = api.alignSegmentedCues(
  deadAirFrags,
  [{ src: "Hello there friend ok", tr: "哈囉朋友好的" }],
  "en",
  { requireTranslation: true },
);
assert.equal(deadAirClamped.length, 1);
assert.equal(deadAirClamped[0].start, 0);
assert.equal(deadAirClamped[0].end, 1500, "Cue crossing >2.2s dead-air gap must clamp to dominant side instead of freezing across silence");

assert.throws(
  () =>
    api.reconcileSegmentedCues(
      JSON.stringify({ cues: [{ src: "完全不相關的中文胡言亂語測試內容", tr: "譯文" }] }),
      snapFrags,
      "en",
      { requireTranslation: true },
    ),
  /did not match|diverged/,
);
assert.throws(
  () =>
    api.reconcileSegmentedCues(
      JSON.stringify({ cues: [{ src: "Moses had died." }] }),
      snapFrags,
      "en",
      { requireTranslation: true },
    ),
  /missing translation/,
);

// reconstructWindowCuesFromTimestamps restores source slices from zero-source-text persistent cache entries.
const reconstructed = api.reconstructWindowCuesFromTimestamps(snapFrags, [
  { s: 0, e: 1300, tr: "摩西已經過世了。" },
  { s: 1300, e: 2800, tr: "我也是這麼想的。" },
]);
assert.deepEqual(plain(reconstructed), [
  { start: 0, end: 1300, text: "Moses had died", translation: "摩西已經過世了。", done: true, failed: false },
  { start: 1300, end: 2800, text: "I thought so", translation: "我也是這麼想的。", done: true, failed: false },
]);

// 5. Prosodic anchor windows (buildSegmentWindows), dead-air split, hanger avoidance, & cache keys.
// 5a. Ignores 1ms inter-word jitter in tail trim and breaks on terminal punctuation instead.
const jitterFrags = Array.from({ length: 65 }, (_, i) => ({
  start: i * 250 + (i > 0 ? 1 : 0), // 1ms jitter gap after every word
  end: (i + 1) * 250,
  text: i === 45 ? "sentence." : `w${i}`,
}));
const jitterWindows = api.buildSegmentWindows(jitterFrags);
assert.equal(jitterWindows[0].endIdx, 45, "Tail trim must ignore 1ms jitter and break on terminal punctuation");

// 5b. Priority order: >1000ms silence > >=600ms silence > speakerChange > terminal punctuation.
const makePriorityFrags = ({ hardSilenceAt = -1, softSilenceAt = -1, speakerAt = -1, punctAt = -1 }) => {
  const list = [];
  let t = 0;
  for (let i = 0; i < 65; i++) {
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
// Inside [55%, 100%] of 55-frag window => indices [30..54]:
assert.equal(
  api.buildSegmentWindows(
    makePriorityFrags({ hardSilenceAt: 36, softSilenceAt: 42, speakerAt: 46, punctAt: 50 }),
  )[0].endIdx,
  36,
  ">1000ms silence must beat >=600ms silence, speakerChange, and punctuation",
);
assert.equal(
  api.buildSegmentWindows(makePriorityFrags({ softSilenceAt: 38, speakerAt: 46, punctAt: 50 }))[0].endIdx,
  38,
  ">=600ms silence must beat speakerChange and punctuation",
);
assert.equal(
  api.buildSegmentWindows(makePriorityFrags({ speakerAt: 43, punctAt: 50 }))[0].endIdx,
  42,
  "speakerChange on next fragment (43) must end window at 42 and beat punctuation",
);
assert.equal(
  api.buildSegmentWindows(makePriorityFrags({ punctAt: 47 }))[0].endIdx,
  47,
  "Terminal punctuation must be used when no >=600ms silence or speakerChange exists",
);

// 5b2. Jump-cut unpunctuated ASR avoids guillotining right after a syntactic hanger ("the") and breaks cleanly on dead air >=2.5s.
const hangerFrags = Array.from({ length: 65 }, (_, i) => ({
  start: i * 250,
  end: (i + 1) * 250,
  text: i === 54 ? "the" : i === 53 ? "at" : i === 52 ? "look" : `word${i}`,
}));
const hangerWindows = api.buildSegmentWindows(hangerFrags);
assert.notEqual(hangerWindows[0].endIdx, 54, "Window tail must never cut right after determiner 'the'");
assert.notEqual(hangerWindows[0].endIdx, 53, "Window tail must never cut right after preposition 'at'");
assert.equal(hangerWindows[0].endIdx, 52);

const deadAirWindowFrags = [
  { start: 0, end: 1000, text: "First island." },
  { start: 4000, end: 5000, text: "Second island after 3s silence." },
];
const deadAirWindows = api.buildSegmentWindows(deadAirWindowFrags);
assert.equal(deadAirWindows.length, 2, "Dead air >=2.5s must split into separate windows immediately");

// 5c. Per-window baseline prevents straddling-cue deletion on splice.
const twoWinFrags = Array.from({ length: 80 }, (_, i) => ({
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
  [{ start: win0.start, end: win0.end, text: "Segmented window zero.", translation: "視窗零譯文。", done: true }],
  0,
);
const win1CuesAfter = perWinSession.cues.filter((c) => c.windowIndex === 1);
assert.deepEqual(
  win1CuesAfter.map((c) => c.text),
  win1CuesBefore.map((c) => c.text),
  "Splicing window 0 must preserve every window 1 baseline cue intact",
);
assert.equal(perWinSession.cues[0].done, true);
assert.equal(perWinSession.cues[0].translation, "視窗零譯文。");

// 5d. segmentationCacheKey (youtube-seg-v9) is independent of targetLanguage while windowTranslationCacheKey distinguishes targetLanguage.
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
assert.notEqual(
  api.windowTranslationCacheKey(raw.slice(0, 4), "en", { ...settings, targetLanguage: "zh-TW" }),
  api.windowTranslationCacheKey(raw.slice(0, 4), "en", { ...settings, targetLanguage: "ja" }),
);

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
assert.equal(defaultPrefs.waitForNearby, true, "Wait for nearby captions must default to enabled");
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

// 8. Zero-pause single-stage concurrent pipeline, zero-source-text persistent reload cache,
//    automatic two-stage fallback, full-batch fill, contextBefore/After, single-batch error isolation, & identity guard.
const makeSession = (
  frags,
  { currentTime = 1.2, paused = false, smart = true, modelSettings = settings } = {},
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
    segmentPromises: new Set(),
    inFlightWindows: new Set(),
    translatePromises: new Set(),
    activeRequests: new Set(),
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
    waitTimer: null,
    transientRetryTimer: null,
    waitingForNearby: false,
    pendingNearbyHold: false,
    displayedCue: null,
    cacheSnapshot: {},
    controller: new AbortController(),
  };
  s.cues = api.buildYoutubeCues(s);
  return s;
};

// 8a. Optional waitForNearby (enabled by default): holds playback briefly while uncached nearby cue resolves,
//     auto-resumes immediately once ready, never pauses on cache hit, and skips hold when waitForNearby=false.
delete storage["youtube-cache-v1"];
api.clearSessionCaches();
const waitSession = makeSession(raw.slice(0, 4), { currentTime: 1.2, paused: false, smart: true });
waitSession.preferences.waitForNearby = true;
waitSession.pendingNearbyHold = true;
api.setSession(waitSession);
const histBeforeSingle = transport.history.length;
const runPromise = api.pumpSubtitleQueue(waitSession);
assert.equal(waitSession.waitingForNearby, true, "Active playback with uncached nearby cue must hold when waitForNearby=true");
assert.equal(waitSession.video.paused, true);
assert.equal(waitSession.video.pauseCount, 1);
assert.equal(waitSession.translatePromises.size, 0, "Unsegmented window must not race a duplicate translation batch");
assert.equal(waitSession.segmentPromises.size, 1);
assert.ok(transport.options.data.includes("Segment and translate these subtitles"));
replySegCues(transport.options, [{ src: "When we arrived, we sat down.", tr: "我們到達後便坐下。" }]);
await runPromise;
assert.equal(transport.history.length, histBeforeSingle + 1, "Single-stage must finish in ONE API request");
assert.equal(waitSession.waitingForNearby, false, "Hold must release immediately once nearby window completes");
assert.equal(waitSession.video.paused, false, "Playback must auto-resume once nearby caption is ready");
assert.equal(waitSession.video.playCount, 1);
assert.equal(waitSession.cues[0].text, "When we arrived, we sat down.");
assert.equal(waitSession.cues[0].translation, "我們到達後便坐下。");
assert.equal(waitSession.cues[0].done, true);
// Privacy check: no raw source text persisted in GM_setValue cache.
assert.ok(Object.keys(storage["youtube-cache-v1"]).length > 0);
assert.ok(!JSON.stringify(storage["youtube-cache-v1"]).includes("When we arrived"));

// When waitForNearby=false, playback is never paused even for uncached windows.
delete storage["youtube-cache-v1"];
api.clearSessionCaches();
const noWaitSession = makeSession(raw.slice(0, 4), { currentTime: 1.2, paused: false, smart: true });
noWaitSession.preferences.waitForNearby = false;
noWaitSession.pendingNearbyHold = true;
api.setSession(noWaitSession);
const noWaitRun = api.pumpSubtitleQueue(noWaitSession);
assert.equal(noWaitSession.waitingForNearby, false);
assert.equal(noWaitSession.video.paused, false);
assert.equal(noWaitSession.video.pauseCount, 0);
replySegCues(transport.options, [{ src: "When we arrived, we sat down.", tr: "我們到達後便坐下。" }]);
await noWaitRun;

// 8b. Simulated page reload: clearing SEGMENTATION_MEM_CACHE still restores segmented + translated cues in 0ms
//     from persistent cache AND does not pause even with waitForNearby=true!
api.clearSessionCaches();
const reloadSession = makeSession(raw.slice(0, 4), { currentTime: 1.2, paused: false, smart: true });
reloadSession.preferences.waitForNearby = true;
reloadSession.pendingNearbyHold = true;
reloadSession.cacheSnapshot = null; // triggers loadCache() from storage["youtube-cache-v1"]
api.setSession(reloadSession);
const histBeforeReload = transport.history.length;
await api.pumpSubtitleQueue(reloadSession);
assert.equal(transport.history.length, histBeforeReload, "Reload must hit zero-source-text persistent window cache with 0 API calls");
assert.equal(reloadSession.video.pauseCount, 0, "Cached reload must never pause playback");
assert.equal(reloadSession.waitingForNearby, false);
assert.equal(reloadSession.cues[0].translation, "我們到達後便坐下。");
assert.equal(reloadSession.cues[0].done, true);

// 8b2. Concurrent 2-window dispatch: two windows in lookahead launch in parallel without duplicate picks.
delete storage["youtube-cache-v1"];
api.clearSessionCaches();
const twoIslandFrags = [
  { start: 0, end: 1500, text: "First island sentence." },
  { start: 6000, end: 8000, text: "Second island after dead air." },
];
const concSession = makeSession(twoIslandFrags, { currentTime: 0.2, paused: false, smart: true });
assert.equal(concSession.segmentWindows.length, 2);
api.setSession(concSession);
const histBeforeConc = transport.history.length;
const concRun = api.pumpSubtitleQueue(concSession);
const concReqs = transport.history.slice(histBeforeConc);
assert.equal(concReqs.length, 2, "Up to MAX_CONCURRENT_SEGMENT_WINDOWS=2 windows must dispatch in parallel");
replySegCues(concReqs[0], [{ src: "First island sentence.", tr: "第一段。" }]);
replySegCues(concReqs[1], [{ src: "Second island after dead air.", tr: "第二段。" }]);
await concRun;
assert.equal(concSession.cues[0].translation, "第一段。");
assert.equal(concSession.cues[1].translation, "第二段。");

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

// 8e. Automatic Two-Stage fallback: invalid single-stage output falls back cleanly to local optimizeSubtitles + 1-to-1 translation batch!
delete storage["youtube-cache-v1"];
api.clearSessionCaches();
const fbFrags = raw.slice(0, 4).map((f) => ({ ...f, start: f.start + 200, end: f.end + 200 }));
const fbSettings = { ...settings, model: "single-fallback-model" };
const fallbackSession = makeSession(fbFrags, {
  currentTime: 1.4,
  paused: false,
  smart: true,
  modelSettings: fbSettings,
});
api.setSession(fallbackSession);
const fbRun = api.pumpSubtitleQueue(fallbackSession);
// Attempt 1 (schema) + Attempt 2 (retryInvalidOutput without schema) both return invalid JSON:
replyRawChat(transport.options, "not valid json");
await flushMicrotasks();
replyRawChat(transport.options, "still not valid json");
await flushMicrotasks();
assert.ok(fallbackSession.failedSegmentWindows.has(0));
assert.ok(fallbackSession.failedSegmentStarts.has(fbFrags[0].start));
// Two-stage 1-to-1 translation batch automatically fires for the local baseline cue:
replyTranslations(transport.options, ["自動雙階段保底譯文。"]);
await fbRun;
assert.equal(fallbackSession.cues[0].translation, "自動雙階段保底譯文。");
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
assert.ok(resegSession.segmentPromises.size > 0, "Old segmentation must be in-flight");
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
replySegCues(transport.options, [{ src: "When we arrived, we sat down.", tr: "中文譯文。" }]);
await memRun1;
assert.equal(memSession.cues[0].translation, "中文譯文。");

// Switch targetLanguage to "ja" and resegment -> hits SEGMENTATION_MEM_CACHE (0 new segmentation requests!).
memSession.settings = cacheMemSettingsB;
const histBeforeMemHit = transport.history.length;
api.resegmentYoutubeSubtitles();
await flushMicrotasks();
const postHitReqs = transport.history.slice(histBeforeMemHit);
assert.equal(postHitReqs.length, 1, "Switching targetLanguage must reuse SEGMENTATION_MEM_CACHE and only translate");
assert.ok(!postHitReqs[0].data.includes("Segment and translate these subtitles"));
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
assert.ok(postClearReqs[0].data.includes("Segment and translate these subtitles"), "clearSessionCaches must evict SEGMENTATION_MEM_CACHE");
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
//      plus 1ms-early setTimeout clock-skew safety on staggered transientRetryTimer.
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
      windowTranslationCacheKey: api.windowTranslationCacheKey,
      reconstructWindowCuesFromTimestamps: api.reconstructWindowCuesFromTimestamps,
      subtitleCueCacheKey: api.subtitleCueCacheKey,
      requestAiSegmentAndTranslate: (frags) => {
        let resolveReq, rejectReq;
        const promise = new Promise((res, rej) => {
          resolveReq = res;
          rejectReq = rej;
        });
        const handle = { kind: "segtr", frags, promise, resolve: resolveReq, reject: rejectReq, abort() {} };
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

  // Part A: Status pill must NOT flash on silence gap (t=3.0s) between translated cues while Window 1 lookahead is still in flight.
  const pillSession = {
    video: { currentTime: 1.0, playbackRate: 1, paused: false, ended: false },
    player: { classList: { contains: () => false } },
    rawFragments: [
      { start: 0, end: 2500, text: "First translated cue right here." },
      { start: 4000, end: 6500, text: "Second translated cue after pause." },
      { start: 25000, end: 28000, text: "Far lookahead window one cue." },
    ],
    cues: [],
    segmentWindows: [],
    segmentedWindows: new Set(),
    failedSegmentWindows: new Set(),
    segmentedStarts: new Set(),
    failedSegmentStarts: new Set(),
    segmentPromises: new Set(),
    inFlightWindows: new Set(),
    translatePromises: new Set(),
    activeRequests: new Set(),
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
    waitTimer: null,
    transientRetryTimer: null,
    waitingForNearby: false,
    pendingNearbyHold: false,
    displayedCue: null,
    cacheSnapshot: {},
    controller: new AbortController(),
  };
  pillSession.cues = clockSandbox.buildYoutubeCues(pillSession);
  clockSandbox.setSession(pillSession);
  clockSandbox.setSubtitleStatus("Translating nearby captions…", false);
  const pillPump = clockSandbox.pumpSubtitleQueue(pillSession);

  // Both Window 0 and Window 1 single-stage requests launch concurrently!
  assert.equal(reqQueue.length, 2, "Window 0 and Window 1 must launch concurrently");
  const [win0Req, win1Req] = reqQueue;
  win0Req.resolve([
    { start: 0, end: 2500, text: "First translated cue right here.", translation: "第一句譯文。", done: true, failed: false },
    { start: 4000, end: 6500, text: "Second translated cue after pause.", translation: "第二句譯文。", done: true, failed: false },
  ]);
  await flushMicrotasks();
  // Window 1 is STILL in flight, yet non-error status must already be cleared!
  assert.equal(pillSession.segmentPromises.size, 1);
  assert.equal(view.status.textContent, "", "Non-error status must clear once Window 0 completes");
  // Move playhead into the 2500..4000ms silence gap: captions hide AND statusPill must stay hidden (no flash!).
  pillSession.video.currentTime = 3.0;
  clockSandbox.renderSubtitles(pillSession);
  assert.equal(view.captions.hidden, true);
  assert.equal(view.statusPill.hidden, true, "Status pill must NEVER flash during silence gaps while lookahead prefetches");
  win1Req.resolve([
    { start: 25000, end: 28000, text: "Far lookahead window one cue.", translation: "遠端視窗譯文。", done: true, failed: false },
  ]);
  await pillPump;
  reqQueue.length = 0;
  timers.clear();

  // Part B: 1ms-early transientRetryTimer + staggered retryAfter re-arms automatically for later cues.
  const skewSession = {
    ...pillSession,
    video: { currentTime: 0.5, playbackRate: 1, paused: false, ended: false },
    rawFragments: [
      { start: 0, end: 2000, text: "Imminent sentence one with enough words to stay separate." },
      { start: 2200, end: 3800, text: "Imminent sentence two with enough words to stay separate." },
      { start: 6000, end: 8000, text: "Later sentence three outside first batch." },
    ],
    cues: [],
    segmentWindows: [],
    segmentedWindows: new Set(),
    failedSegmentWindows: new Set(),
    segmentedStarts: new Set(),
    failedSegmentStarts: new Set(),
    segmentPromises: new Set(),
    inFlightWindows: new Set(),
    translatePromises: new Set(),
    activeRequests: new Set(),
    preferences: { smart: false, translationOnly: false },
    transientRetryTimer: null,
    displayedCue: null,
    cacheSnapshot: {},
    controller: new AbortController(),
  };
  skewSession.cues = clockSandbox.buildYoutubeCues(skewSession);
  clockSandbox.setSession(skewSession);
  const skewPump = clockSandbox.pumpSubtitleQueue(skewSession);
  assert.equal(reqQueue.length, 1);
  const firstTrans = reqQueue[0];
  assert.equal(firstTrans.kind, "trans");
  // Stagger cue 2 retryAfter manually after failing cues 0..2:
  firstTrans.reject(new Error("Temporary upstream hiccup"));
  await flushMicrotasks();
  skewSession.cues[2].retryAfter = fakeNow + 15000;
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
