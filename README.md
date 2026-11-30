# Touch Translate

A private, touch-first bilingual translation userscript suite for iOS Safari and Tampermonkey:

- **[Touch Translate (`touch-translate.user.js`)](https://raw.githubusercontent.com/0xH4KU/touch-translate/main/touch-translate.user.js)** — Text translation via right-swipe on blocks and four-finger tap for full-page translation. Uses a deep layout-aware DOM walker, supports live **Bilingual** and **Translation-Only** modes, hybrid opt-in **AI Smart Context** (zero-latency local DOM neighbor context on swipes + non-blocking minimal-thinking summary on full-page), and a compact Obsidian Dark mini control pill visible only during active four-finger translation.
- **[Touch Image Translate (`touch-image-translate.user.js`)](https://raw.githubusercontent.com/0xH4KU/touch-translate/main/touch-image-translate.user.js)** — Standalone Babel Lens image translation userscript triggered by a two-finger right-swipe on an image, featuring dense macro-block merging, Spotlight Mode with pill pins, one-tap copy, and a unified Obsidian Dark zoomable lightbox viewer.
- **[Touch YouTube Translate (`touch-youtube-translate.user.js`)](https://raw.githubusercontent.com/0xH4KU/touch-translate/main/touch-youtube-translate.user.js)** — YouTube bilingual captions using acoustic speech-end pause detection, prosodic anchor windows, character-stream monotonic alignment, single-stage AI sentence segmentation + translation (`{"cues":[{"src","tr"}]}`) with automatic two-stage fallback, zero-pause progressive display with an active-cue anti-flicker lock, native-style player icon with a two-tab **Subtitles / API** popover, and a quiet centered status pill above a smoked-glass subtitle backdrop (source on top, yellow translation below). Runs on `www.youtube.com/watch`, `m.youtube.com/watch`, and Shorts (`/shorts/<id>`).

## Text Translation (`touch-translate.user.js`)

- Swipe right on a visible HTML text block (paragraphs, headings, generic `<div>` cards, mixed inline+block text runs, `display: contents`, open Shadow DOM content, linked headlines, and long prose inside buttons). A 60px drag or a shorter deliberate flick commits it; initial finger drift and a small release correction are tolerated once the rightward gesture is clear. Sheer non-text overlays and links over card text are pierced, and trailing ghost clicks after a committed swipe are suppressed.
- Swipe the same block again while it is loading to cancel. The network request is also aborted when no other block shares it. Swipe again after the translation appears to remove it.
- Quickly tap with four fingers to start automatic page translation. A time-budgeted chunked post-order walker and `IntersectionObserver` scheduler translate visible blocks and prefetch nearby ones without stalling scrolling, splitting virtual paragraphs delimited by blank lines (`\n\n` or `<br><br>`) and preserving math/formula atoms (`<math>`, KaTeX, MathJax). Repeat the gesture or tap `✕` on the active mini pill to stop and remove translations added by that automatic run.
- Zero idle UI: while four-finger page translation is active, a compact frosted-glass mini pill (`touch-translate__pill`) lets you switch live between **Bilingual** (translation block below original) and **Translation-Only** (in-place text swap preserving inline framework wrappers), toggle opt-in **AI Smart Context**, or stop translation. Both **Display mode** and **AI Smart Context** are also configurable in Tampermonkey **Configure API**.
- Translation errors open a dialog with the provider or response-format details. HTTP errors also show the API format, script version, request and response URLs, and Cloudflare request identifiers when available; diagnostic URLs omit credentials and query parameters. Retry the failed blocks from the dialog or close it and leave the red status indicator in place.
- Use the Tampermonkey menu to configure or clear the API settings, translate the page, import or export settings, and clear the cache.

Text blocks are translated with their paragraphs and line breaks intact, rather than sending each line as a separate translation item. The prompt uses related blocks for terminology and references while keeping each result in its original slot. If part of a batch fails response validation, already-valid items are applied immediately and only the failing items are retried individually. Table cells (`<td>`, `<th>`, `<caption>`), `<summary>`, and horizontal flex/multi-column grid items insert their translation inside the block so table columns and row layouts stay intact.

Swipes starting within 12px of the left screen edge are ignored to avoid triggering Safari's back gesture. Native horizontal scrolling takes priority while a scrollable table or other horizontal region can move with the gesture; a right swipe at its leading edge translates normally. Container gaps that would select multiple nested text blocks are ignored.

Page translation skips navigation, UI buttons, icon-font ligatures, forms, page headers and footers outside article/dialog containers, plain URLs, short link-dominated labels, echoed identical output, and (when your target language is Chinese) blocks already written in Simplified or Traditional Chinese. Repeated text shares a single API call, blocks exceeding 6,000 characters are automatically split cleanly at sentence or newline boundaries, and enabling **AI Smart Context** (off by default) uses a fast hybrid strategy—extracting local DOM neighbor blocks + nearest section heading synchronously on manual swipes (zero extra API calls), and generating a lightweight `minimal`-thinking background summary (`<= 1,800` chars, omitting page title) plus cross-batch tail context during full-page translation. Manual swipes bypass page-level content filters so you remain in control.

YouTube comment text is recognized on both desktop and mobile pages, including mobile comments wrapped in buttons. Open the comments panel first; automatic translation picks up newly loaded comments and replies. Desktop translations appear below the comment expander so they are not clipped by “Show more”.

## Image Translation (`touch-image-translate.user.js`)

- **Two-Finger Right-Swipe on an Image**: Swipe right with two fingers on any content image (`>= 120×90px`) to translate visible text in the image without conflicting with single-finger social media image carousels. Idle images have **zero floating buttons**, keeping your view completely unobstructed while browsing. Transparent links within the same image card work even when the image itself cannot receive touches; opaque notices and text overlays are ignored.
- **Macro-Block Merging**: Dense text (paragraphs, consecutive list items, speech bubbles, UI panels, or multi-line sections) is grouped into coarse logical regions with internal line breaks (`\n`) rather than boxing individual lines.
- **Full-Screen Zoomable Viewer**: When translation completes, a dedicated full-screen viewer opens automatically. Pinch to zoom (`1x`–`5x`), drag to pan, or double-tap to zoom (`1x` ↔ `2.4x`). Closing the viewer returns immediately to your exact reading position on the page; swiping right with two fingers on the image again (or tapping its `done` badge) re-opens the viewer from cache without re-requesting the API.
- **Spotlight Mode & Floating Sheet**: Unselected regions show only compact numbered badges (`1`, `2`, ...) with no bounding box clutter. Only the active region illuminates its full amber bounding box (`#f59e0b`) and displays its translation in the bottom floating card, with `Prev` / `Next` navigation, an `All (N)` expandable list of all regions, and a `Hide pins` toggle to inspect the raw image.

Region pins keep a readable size and a 44px touch area while zooming, and follow the displayed image when the screen rotates.

### Optional OCR for precise boxes

By default the vision model predicts each region's box, which can drift. For exact boxes, open the Tampermonkey **Configure OCR** menu and pick a provider:

- **Google Cloud Vision**: an API key with the Cloud Vision API enabled. Uses `DOCUMENT_TEXT_DETECTION` and returns paragraphs.
- **Azure AI Vision**: your resource endpoint (`https://<name>.cognitiveservices.azure.com`) and key. Uses Image Analysis 4.0 `read` and returns lines.

With OCR on, the image goes to the OCR API first (with automatic backoff retry on transient rate limits and 5xx errors). OCR supplies the boxes and source text, and the translation model groups spatially adjacent OCR unit ids and translates them, using the image and unit bounds as context without predicting coordinates. UI noise and echoed source text are dropped, and the viewer adds an `Original` toggle to inspect the extracted source text alongside each translation. OCR settings are stored separately from the API settings and are not included in settings export.

When multiple images are loading, only the most recent image action can open the viewer automatically. Other completed results remain available from their image badges. Gestures inside either plugin's controls are excluded from page translation gestures.

## YouTube Subtitles (`touch-youtube-translate.user.js`)

1. Install the YouTube script and reload the YouTube page so its caption observer can start early.
2. Open a regular video or Short on `www.youtube.com/watch`, `m.youtube.com/watch`, or `/shorts/<id>`. On desktop/iPad watch pages, a native-style caption translation icon docks right next to YouTube's native **CC** button (and mounts cleanly on mobile/Shorts players too). Tap the icon to open the two-tab **Subtitles / API** popover, or use the Tampermonkey **Configure API** menu, to configure a text model. The existing settings export/import format works here too; each script keeps its own API settings.
3. Bilingual captions are **enabled by default** and start automatically when you open a video (Shorts without exposed captions fail silently without showing an intrusive error banner). Simplified and Traditional Chinese are treated as compatible by default: if the video's main caption track is already Chinese when your target language is Chinese, auto-start leaves the original YouTube captions untouched without calling the API; and when the video provides a human Chinese track alongside a foreign source track, the script combines both tracks into bilingual captions directly (preferring your exact script when available). Enable **Force AI translation** in the **Subtitles** tab to override this and translate with your API. Otherwise, it reads the currently selected source caption track (falling back to the player's default track, then a human-created track, then automatic captions) and runs the translation pipeline. If YouTube returns empty captions, it tries enabling CC; otherwise, turn on YouTube CC yourself and press **Retry** in the centered status pill.
4. Tap the player icon to switch display modes (**Bilingual** / **Translation** / **Off**), toggle **Smart segmentation**, **Wait for nearby captions** (enabled by default: briefly holds playback at start or seek until the nearby window finishes translating, resuming immediately on ready or manual play, and never pausing on cache hits), or **Force AI translation**, adjust text size, bottom position, or smoked-glass backdrop opacity (default 42%), or configure your **API** inline without leaving fullscreen. Captions keep source text above warm-yellow (`#ffedab`) translations, allow selecting or looking up text while paused, default to an 8px bottom margin, and automatically rise above visible playback controls (including mobile and Shorts chrome), with a quiet centered status pill (`Retry` on errors) that automatically hides while captions are visible.
5. Choosing **Off** in the popover (or **Toggle captions** in the Tampermonkey menu) cancels requests, remembers your off preference, and restores the original caption display. If the script enabled CC, it restores the previous off state unless you subsequently chose a different caption language.

Touch YouTube Translate preserves YouTube's natural timing across every stage:
- **Stage 1 (Noise-filtered `json3` parse, acoustic `speechEnd` & prosodic anchor windows):** Strips non-speech stage annotations (`[Music]`, `[Applause]`, `(laughs)`, note-only `♪` segments) while keeping technical bracket notation (`array[0]`, `f(x)`), separates tight acoustic utterance end (`speechEnd`) from comfortable on-screen reading hold (`end`) so real 350–1200ms breath pauses stay visible, pre-splits coarse multi-sentence ASR fragments at internal terminal punctuation, detects `json3` caption styles (`animated`, `karaoke-stylized`, `karaoke`, `scrolling-asr`, `standard`) plus word-level `tOffsetMs` tracks (including manual Auto-Sync captions), and partitions raw fragments into `<=18s` / `<=55`-fragment prosodic windows (splitting immediately on `>=2.5s` dead air and scoring tail boundaries with silence, speaker changes, punctuation, clause boundaries, and syntactic hanger avoidance). Normal human-created caption boundaries without word offsets are preserved untouched.
- **Stage 2 (Single-stage AI segmentation + translation with character-stream alignment):** When **Smart segmentation** is enabled (default) on automatic or word-timed captions, up to 2 concurrent windows send clean transcript text with `[PAUSE Xms]`, `[SPK]`, and read-only `BEFORE`/`AFTER` neighbor context using strict JSON Schema (`{"cues":[{"src":"...","tr":"..."}]}`) at capped `low` thinking (preserving `minimal` when configured) to segment and translate in a single round-trip. Deterministic character-stream monotonic alignment (`alignSegmentedCues`) preserves exact YouTube word timestamps on word-timed tracks while allowing coarse CJK/ASR fragments to split mid-fragment and recombine cleanly across boundaries, tolerates minor ASR typo/stutter edits, clamps dead-air spans, and merges `<1,000ms` flash cues (joining both source and translation). If a window fails format validation, it gracefully falls back to the improved local baseline (`optimizeSubtitles`) + 1-to-1 batch translation (`requestSubtitleTranslation`).
- **Stage 3 (Zero-pause progressive display, dual-layer zero-source-text cache & anti-flicker lock):** Playback is never paused automatically. Baseline captions render immediately while single-stage windows resolve directly into translated cues (no premature baseline-translation race). Manual tracks, `Smart segmentation = Off`, and fallback/target-language-switched cues run up to 3 concurrent 5-cue translation batches (`<=2,400` source chars per batch) with read-only `contextBefore`/`contextAfter` neighbor lines, batch-level error isolation, and single-cue fallback. An active-cue anti-flicker lock keeps already-translated on-screen cues steady until their end time if a background recut finishes mid-read, while persistent window cache entries (`youtube-cache-v1`) store only hashes, `{ s, e, tr }` timestamps, and translations—reconstructing source slices from YouTube fragments on page reload with zero API calls and zero stored source text.

The page bridge (`dom-v3`) observes YouTube's caption requests and reads player metadata scoped to the active `videoId` across desktop, mobile (`m.youtube.com`), and Shorts players to reuse the current caption URL and its playback token. It can fetch only YouTube's caption endpoint for the current video, and receives no translation API key or GM APIs. API requests contain only nearby caption text—omitting video title, URL, account, and viewing history. Original captions and signed caption URLs remain in page memory, segmented source cues stay in session memory only, and persistent cache entries (`youtube-cache-v1`, up to `2,000` entries) store only hashes, translated text, and timestamps—never raw source text (removable with **Clear cache**, which also clears session segmentation caches).

Embeds, live captions, videos without exposed captions, speech recognition, and the native YouTube app are outside this version. YouTube's internal player and caption format can change; playback-token failures or page-script injection restrictions are reported in the player rather than sending the video to a third-party transcript service.

## Installation

1. Install and enable Tampermonkey in Safari.
2. Open the direct install link for [Touch Translate](https://raw.githubusercontent.com/0xH4KU/touch-translate/main/touch-translate.user.js), [Touch Image Translate](https://raw.githubusercontent.com/0xH4KU/touch-translate/main/touch-image-translate.user.js), or [Touch YouTube Translate](https://raw.githubusercontent.com/0xH4KU/touch-translate/main/touch-youtube-translate.user.js) and confirm the installation in Tampermonkey.
3. Open the Tampermonkey script menu and run the API setup command. Choose **Chat Completions** (default) or **Gemini (native)** under API format.

For Chat Completions, use a Base URL such as `https://api.openai.com/v1`. The script appends `/chat/completions`; you may also enter a complete `/chat/completions` URL. Local and private network HTTP endpoints (e.g. `http://localhost:11434`, `http://127.0.0.1:11434`, `http://192.168.x.x`, or `http://*.local`) are also supported for self-hosted setups (Ollama, LocalAI, vLLM). Requests use Bearer authentication. Model names and domains never switch the selected API format.

The scripts prefer strict JSON Schema output and automatically retry with exponential backoff on HTTP 429 rate limits and 5xx server errors, respecting `Retry-After` when provided. Quota and billing errors stop immediately. Thinking level defaults to `low` (configurable between `minimal`, `low`, `medium`, and `high`) and is sent as `reasoning_effort` in Chat Completions and `thinkingConfig.thinkingLevel` in Gemini (native); if a model or endpoint rejects the thinking parameter with HTTP 400/422, the script automatically retries without it and remembers that compatibility fallback for the model.

Image translation requires a model that accepts image input. Images are scaled within a 2.56 MP pixel budget (up to a 3,200-pixel long edge so tall screenshots and webtoons stay readable) and encoded as JPEG when opaque or PNG when transparency is present. Changing an image's source cancels its pending request and clears its previous translation.

For Gemini native image requests, `touch-image-translate.user.js` uses a small output schema and validates region bounds locally. If the API returns HTTP 400 `INVALID_ARGUMENT`, it retries once in JSON mode without the output schema.

### Gemini native configuration

Select **Gemini (native)** to enable the native request and response format, including:

- Set the five adjustable content filters (harassment, hate speech, sexually explicit, dangerous content, and civic integrity) to `OFF`.
- Send the source strings as JSON and request JSON Schema output, retaining JSON mode if schema support is unavailable.
- Send the configured thinking level (`minimal`, `low`, `medium`, or `high`, defaulting to `low`) in `generationConfig.thinkingConfig.thinkingLevel`.

All three plugins use shared instructions for natural phrasing, regional language usage, consistent terminology, and faithful handling of negation, tone, names, numbers, and code. Image translation also reads the whole scene for context and keeps different speakers and panels separate. Thought parts are excluded from the answer; blocked or incomplete responses are reported without treating them as successful translations.

For Google directly, use Base URL `https://generativelanguage.googleapis.com/v1beta` and your Google API key. The script appends `/models/{model}:generateContent` and sends `safetySettings` with `x-goog-api-key` authentication. Native proxies can use their own Base URL. An explicit `/v1` or `/v1beta` is preserved; `/v1beta` is added when neither is present. Google's `/v1beta/openai` URL belongs to Chat Completions and is not rewritten to the native API.

For [Cloudflare AI Gateway](https://developers.cloudflare.com/ai-gateway/usage/providers/google-ai-studio/), select **Gemini (native)** and use Base URL `https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_id}/google-ai-studio`. With a [custom domain](https://developers.cloudflare.com/ai-gateway/configuration/custom-domains/), use `https://ai.example.com/google-ai-studio`; omit the account and gateway IDs. Do not insert `/compat` before `/google-ai-studio`; native mode rejects this mixed route. Set Model to `gemini-3.5-flash-lite` and API key to your Cloudflare AI Gateway token. The script appends `/v1beta/models/{model}:generateContent` and authenticates with `cf-aig-authorization`. Store your Google key in the gateway (BYOK), or use Unified Billing.

Chat Completions always uses generic parameters and `reasoning_effort` for the configured thinking level, even for models named `gemini`. It never sends Gemini safety settings. In native mode, the script never retries by dropping safety settings. `OFF` disables the adjustable filters; [Google's built-in protections remain](https://ai.google.dev/gemini-api/docs/safety-settings).

The selected API format is saved and included in settings exports. Older settings and imports without this field default to Chat Completions; select Gemini (native) explicitly when using a native endpoint.

The three plugins keep separate settings so text, image and subtitle models can differ. All accept the same versioned export or a flat settings object. Importing another provider endpoint or API format without an API key clears the previous key; enter the new provider's key separately.

## Privacy

- **AI Smart Context is off by default** in Touch Translate. When off, API requests contain only extracted plain text (or the normalized image when you explicitly swipe right on an image), nearby caption text on YouTube, the selected model, and the translation instruction—omitting the page/video title, URL, description, and history.
- Only when you explicitly enable **AI Smart Context** in Touch Translate does the script include local neighbor paragraphs/section heading (on swipes) or a truncated text excerpt (`<=1,800` chars, omitting webpage title) to generate a concise 1-sentence background summary for terminology and pronoun consistency. The API provider may still receive normal network metadata such as your IP address.
- API requests use Tampermonkey's `anonymous` mode.
- Provider error diagnostics omit URL credentials, query strings, and fragments, and redact the configured API key before displaying or logging them.
- The scripts include no analytics, tracking, or unrelated external requests.
- The API key is entered in a masked field and stored in Tampermonkey storage, not in the userscript source. Use the clear API settings menu command to delete it and the other API settings.
- Persistent translation caches (`cache-v1`, `image-cache-v1`, `youtube-cache-v1`) store only 64-bit hashes of the settings/context and source text or image URL plus the translation and a timestamp; they never store raw source text. AI-segmented YouTube cue groups live only in session memory. When opt-in **AI Smart Context** is enabled, generated summaries are cached by context hash alongside a timestamp.
- `@connect *` allows custom API domains and cross-origin image fetching when you trigger image translation.
- Settings exports omit the API key by default in all plugins.

## Limitations

Browser-protected pages, frames that deny extension access, closed Shadow DOM, Canvas, PDFs, and non-YouTube video subtitles remain inaccessible to the text script because they do not expose ordinary HTML text. The separate YouTube script reads YouTube's exposed caption tracks; it limits a track to 10 MB and 50,000 fragments. API requests are limited to 6,000 source characters per batch (`>6,000`-character text blocks are automatically split cleanly at sentence or newline boundaries), 2,400 source characters per YouTube subtitle batch, and 10 MB per image. API responses are never inserted as HTML.

## Development and self-check

The root `.user.js` files are generated install artifacts. Edit `src/` and rebuild; do not edit the generated files directly. No package installation or external runtime dependency is needed.

- `src/shared/`: settings, provider transport and diagnostics, cache, gesture helpers, notifications and common styles.
- `src/text/` and `src/image/`: matching `config`, `content`, `translation`, `jobs`, `gestures`, `styles`, and `index` files. Image translation adds `viewer.js`.
- `src/youtube/`: caption bridge, parsing and segmentation, playback queue, overlay, configuration, styles and initialization. Uses the shared provider, settings and cache without loading text/image gestures.
- `test/`: separate text, image, YouTube and shared regression suites. `test.mjs` remains the entry point.

Build after source changes:

```sh
node scripts/build.mjs
```

Check that the install artifacts match their source, validate syntax, and run the regression checks:

```sh
node scripts/build.mjs --check
node --check touch-translate.user.js
node --check touch-image-translate.user.js
node --check touch-youtube-translate.user.js
node test.mjs
```

For real DOM and gesture integration checks, run `node scripts/serve-tests.mjs` and open [the suite browser fixture](http://127.0.0.1:8765/test/browser.html). It loads all three complete userscripts with separate mock GM stores and synthetic responses, covering normal initialization, concurrent cache writes, viewer ordering, gesture isolation, settings and automatic page translation. The [YouTube browser fixture](http://127.0.0.1:8765/test/youtube-browser.html) additionally exercises the page bridge, explicit activation, caption display, seeking, ads, language changes, settings changes and navigation. Both fixtures use synthetic credentials and no paid requests. They validate browser behavior with simulated YouTube responses; actual YouTube playback, Tampermonkey injection on Safari, and translation quality on real model output still require device and provider checks.

Prompt and generation-profile changes use new cache keys, so previously cached translations are refreshed when requested again.
