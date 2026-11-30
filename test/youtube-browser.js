export async function runYoutubeBrowserChecks(source) {
  const results = [];
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const check = async (name, run) => { await run(); results.push(`PASS ${name}`); };
  const until = async (condition) => {
    const deadline = performance.now() + 3000;
    while (!condition()) {
      if (performance.now() > deadline) throw new Error("Timed out waiting for the subtitle fixture");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  const videoId = "fixture0001";
  history.replaceState(null, "", `/watch?v=${videoId}`);
  const player = document.querySelector("#movie_player");
  const video = player.querySelector("video");
  const cc = player.querySelector(".ytp-subtitles-button");
  let pauseCalls = 0;
  const nativePause = video.pause.bind(video);
  video.pause = () => { pauseCalls++; return nativePause(); };
  let selected = null;
  const tracks = [
    { baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&kind=asr`, languageCode: "en", kind: "asr", vssId: "a.en", name: { simpleText: "English (auto)" } },
    { baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=ja`, languageCode: "ja", vssId: ".ja", name: { simpleText: "Japanese" } },
  ];
  player.getPlayerResponse = () => ({ videoDetails: { videoId, title: "Fixture Video Title" }, captions: { playerCaptionsTracklistRenderer: {
    captionTracks: tracks, audioTracks: [{ defaultCaptionTrackIndex: 0 }],
  } } });
  player.getOption = () => selected;
  player.getAudioTrack = () => ({ captionTracks: tracks.map((track) => ({ ...track,
    url: track.baseUrl + (cc.getAttribute("aria-pressed") === "true" ? "&pot=enabled-caption-token" : "&pot=initial-caption-token"),
  })) });
  player.toggleSubtitles = () => {
    const on = cc.getAttribute("aria-pressed") !== "true";
    cc.setAttribute("aria-pressed", String(on));
    selected = on ? { languageCode: "en", kind: "asr", vssId: "a.en" } : null;
  };
  Object.defineProperty(video, "currentTime", { configurable: true, writable: true, value: 1 });
  const events = Array.from({ length: 32 }, (_, index) => ({
    tStartMs: index * 5000, dDurationMs: 4000,
    segs: [{ utf8: `A complete caption ${index}.`, tOffsetMs: 0 }],
  }));
  const originalFetch = window.fetch.bind(window);
  let captionLoads = 0;
  let firstCaptionFailure = true;
  window.fetch = (input, options) => {
    const url = input?.url || String(input);
    if (!url.startsWith("https://www.youtube.com/api/timedtext")) return originalFetch(input, options);
    captionLoads++;
    if (firstCaptionFailure) { firstCaptionFailure = false; return Promise.resolve(new Response("", { status: 403 })); }
    return Promise.resolve(new Response(JSON.stringify({ events }), { headers: { "Content-Type": "application/json" } }));
  };
  const settings = { apiFormat: "chat-completions", baseURL: "https://api.example.invalid/v1", model: "fixture-model", apiKey: "fixture-private-secret", targetLanguage: "zh-TW", thinkingLevel: "low" };
  const store = { "settings-v1": { ...settings } };
  const requests = [], menus = [];
  source = source.replace(
    "  // Test interface",
    "  globalThis.youtubeBrowser = { startYoutubeSubtitles, stopYoutubeSubtitles, refreshYoutubePlayer, checkSubtitleTrack, renderSubtitles, captionBridgeRequest, setSubtitleStatus, youtubeRouteInfo, clearSessionCaches, resegmentYoutubeSubtitles, spliceSegmentedCues, pumpSubtitleQueue, getSession: () => subtitleSession, getView: () => subtitleView };\n  // Test interface",
  );
  new Function("GM_getValue", "GM_setValue", "GM_deleteValue", "GM_registerMenuCommand", "GM_setClipboard", "GM_xmlhttpRequest", "GM_info", "GM_addElement", source)(
    (key, fallback) => structuredClone(store[key] ?? fallback),
    (key, value) => { store[key] = structuredClone(value); },
    (key) => { delete store[key]; },
    (label, handler) => { menus.push({ label, handler }); },
    () => {},
    (options) => { const request = { options, aborted: false }; requests.push(request); return { abort() { request.aborted = true; options.onabort?.(); } }; },
    { script: { version: "browser-test" } },
    (tag, attributes) => { const element = Object.assign(document.createElement(tag), attributes); document.head.append(element); return element; },
  );
  const api = globalThis.youtubeBrowser;
  const reply = (request, translation = "測試字幕譯文") => {
    const body = JSON.parse(request.options.data);
    const sys = body.messages[0].content;
    if (sys.includes("segmentation and")) {
      assert(body.reasoning_effort === "low", "Single-stage AI segmentation must cap reasoning_effort at low");
      assert(body.response_format?.json_schema?.name === "youtube_segment_and_translate", "Single-stage AI must use youtube_segment_and_translate schema");
      const content = body.messages[1].content;
      const fragMarker = content.indexOf("TRANSCRIPT:\n");
      const fragSection = fragMarker >= 0 ? content.slice(fragMarker + "TRANSCRIPT:\n".length) : content;
      const afterMarker = fragSection.indexOf("\n\nAFTER ");
      const block = afterMarker >= 0 ? fragSection.slice(0, afterMarker) : fragSection;
      const cues = [];
      for (const line of block.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || /^\[PAUSE\b/.test(trimmed)) continue;
        const src = trimmed.replace(/^\[SPK\]\s*/, "").trim();
        if (src) cues.push({ src, tr: translation });
      }
      request.options.onload({
        status: 200,
        responseText: JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ cues }) } }],
        }),
      });
      return;
    }
    const input = JSON.parse(body.messages[1].content);
    request.options.onload({ status: 200, responseText: JSON.stringify({ choices: [{ finish_reason: "stop", message: {
      content: JSON.stringify({ translations: input.cues.map(() => translation) }),
    } }] }) });
  };
  const finishPrefetch = async (translation) => {
    let completed = 0;
    while (api.getSession()?.running || requests.some((entry) => !entry.answered && !entry.aborted)) {
      const request = requests.find((entry) => !entry.answered && !entry.aborted);
      if (request) { request.answered = true; reply(request, translation); completed++; }
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (completed > 25) throw new Error("The fixture prefetched beyond its window");
    }
  };

  await check("Complete userscript docks next to CC and auto-starts by default without pausing", async () => {
    assert(menus.length === 6, "All six menu commands must initialize");
    const view = api.getView();
    assert(!!view, "The controls must mount on the player");
    assert(!("skipBtn" in view), "Skip buffering hold button must be removed");
    assert(view.statusPill.querySelectorAll("button").length === 1, "Status pill must contain only the Retry button");
    assert(view.trigger.previousElementSibling === cc, "The single trigger button must dock right next to YouTube's CC button");
    assert(view.trigger.getBoundingClientRect().height >= 44, "Trigger button must retain a 44px touch target");
    assert(view.controls.hidden, "Detailed preferences must start closed behind the single trigger button");
    assert(!("smartContext" in view.preferences), "AI smart context must be removed from YouTube preferences");
    assert(view.preferences.waitForNearby === true, "Wait for nearby captions must default to enabled");
    const waitBox = [...view.host.querySelectorAll("label")].find((label) => label.textContent.includes("Wait for nearby captions"))?.querySelector("input");
    assert(Boolean(waitBox) && waitBox.checked === true, "Preferences panel must expose the Wait for nearby captions toggle");
    assert(view.preferences.backdropOpacity === 0.42, "Backdrop opacity must default to 0.42");
    view.trigger.click();
    assert(!view.controls.hidden && view.controls.querySelector('[data-mode-btn="bilingual"]').offsetHeight >= 30, "Clicking the trigger button must open detailed preferences");
    view.trigger.click();
    assert(view.controls.hidden, "Clicking the trigger button again must close detailed preferences");
    view.trigger.click();
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    assert(view.controls.hidden, "Touching anywhere on the screen outside preferences must close preferences");
    view.dismissMs = 40;
    view.trigger.click();
    assert(!view.controls.hidden, "Preferences must reopen before inactivity check");
    await until(() => view.controls.hidden);
    api.setSubtitleStatus("Transient translation error", true);
    assert(view.status.textContent === "Transient translation error" && !view.retry.hidden && !view.statusPill.hidden, "Error status must display inside centered status pill with retry action");
    assert(view.subtitleLayer.contains(view.statusPill) && view.subtitleLayer.contains(view.captions), "Status pill must live in the centered subtitle layer above captions");
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    assert(!view.status.textContent && view.retry.hidden && view.statusPill.hidden, "Touching the screen must dismiss the error status");
    api.setSubtitleStatus("Auto-hiding translation error", true);
    await until(() => !view.status.textContent && view.retry.hidden);
    delete view.dismissMs;
    assert(!window.GM_xmlhttpRequest && !JSON.stringify(window.__touchYoutubeCaptionBridge).includes(settings.apiKey), "The page bridge must not receive privileged APIs or the translation key");
    await until(() => requests.length > 0);
    assert(view.trigger.dataset.active === "true", "Default auto-start must mark the trigger active");
    assert(pauseCalls === 0, "Auto-start must never auto-pause playback");
    api.stopYoutubeSubtitles();
    await new Promise((resolve) => setTimeout(resolve, 20));
    requests.length = 0;
    captionLoads = 0;
    firstCaptionFailure = true;
    pauseCalls = 0;
  });

  await check("Page bridge restricts caption requests and restores only its own CC change", async () => {
    await api.captionBridgeRequest("enable", { videoId, languageCode: "en", kind: "asr" });
    assert(cc.getAttribute("aria-pressed") === "true", "The fallback must be able to enable YouTube CC");
    await api.captionBridgeRequest("restore", { videoId });
    assert(cc.getAttribute("aria-pressed") === "false", "Stopping must restore CC when the plugin enabled it");
    await api.captionBridgeRequest("enable", { videoId, languageCode: "en", kind: "asr" });
    selected = { languageCode: "ja", kind: "", vssId: ".ja" };
    await api.captionBridgeRequest("restore", { videoId });
    assert(cc.getAttribute("aria-pressed") === "true" && selected.languageCode === "ja", "A subsequent user language choice must be preserved");
    selected = null;
    cc.setAttribute("aria-pressed", "false");
    const count = captionLoads;
    try {
      await api.captionBridgeRequest("load", { url: "https://evil.example/api/timedtext?v=" + videoId });
      throw new Error("The bridge accepted an unrelated URL");
    } catch (error) { assert(error.message.includes("Invalid caption request"), "The bridge must reject unrelated URLs"); }
    assert(captionLoads === count, "Rejected bridge requests must not reach the network");
    const controller = new AbortController();
    const cancelled = api.captionBridgeRequest("snapshot", {}, controller.signal);
    controller.abort();
    try { await cancelled; throw new Error("The bridge ignored cancellation"); }
    catch (error) { assert(error.name === "AbortError", "Cancellation must settle the bridge immediately"); }
  });

  await check("Zero-pause start renders baseline immediately, hides calm status pill, and renders plain text safely", async () => {
    pauseCalls = 0;
    await api.startYoutubeSubtitles();
    await until(() => requests.length > 0);
    const view = api.getView();
    assert(pauseCalls === 0, "Starting subtitles must never pause the video");
    assert(captionLoads === 2 && cc.getAttribute("aria-pressed") === "true", "An expired caption token must recover by enabling CC and re-reading the player URL");
    assert(!view.captions.hidden && view.source.textContent.includes("caption 0"), "Source baseline caption must render immediately before AI completes");
    assert(view.statusPill.hidden, "Calm non-error status pill must hide whenever captions are visible");
    // Privacy: video title must never be sent
    assert(!requests[0].options.data.includes("Fixture Video Title"), "Video title must never be sent to the translation API");
    await finishPrefetch('<img src=x onerror="window.subtitleXss=true"> 譯文');
    api.renderSubtitles();
    assert(pauseCalls === 0, "Progressive upgrade must never pause playback");
    assert(view.source.textContent.includes("caption 0"), "The active source caption must render");
    assert(view.translation.textContent.includes("<img"), "API output must render as literal text");
    assert(!view.captions.querySelector("img") && !window.subtitleXss, "Caption text must never become HTML");
    assert(view.statusPill.hidden, "Calm status pill must remain hidden while captions are displayed");
    // Silence gap between translated cues (4.5s sits between 0..4s and 5..9s): status pill must NOT flash!
    video.currentTime = 4.5;
    api.renderSubtitles();
    assert(view.captions.hidden && view.statusPill.hidden, "Status pill must stay hidden during silence gaps between translated cues");
    video.currentTime = 1;
    api.renderSubtitles();
    assert(getComputedStyle(document.querySelector(".ytp-caption-window-container")).visibility === "hidden", "Native page captions must be hidden while the overlay is active");
    assert(requests.length <= 12, "Only the current look-ahead window should be segmented/translated");
    assert(Object.keys(store["youtube-cache-v1"]).length > 0, "Successful batches must be cached");
    assert(!JSON.stringify(store["youtube-cache-v1"]).includes("A complete caption"), "Unnecessary raw text must not leak when avoidable");
  });

  await check("Captions sit at the bottom and rise above visible playback controls", async () => {
    const view = api.getView();
    const chrome = player.querySelector(".ytp-chrome-bottom");
    const gap = () => player.getBoundingClientRect().bottom - view.captions.getBoundingClientRect().bottom;
    player.classList.add("ytp-autohide");
    await until(() => Math.abs(gap() - 8) < 1);
    player.classList.remove("ytp-autohide");
    await until(() => view.captions.getBoundingClientRect().bottom <= chrome.getBoundingClientRect().top - 7);
    assert(gap() >= chrome.getBoundingClientRect().height + 7, "Captions must clear the entire control bar");
    chrome.style.height = "20%";
    player.style.height = "300px";
    await until(() => Math.abs(gap() - 68) < 1);
    chrome.style.height = "";
    player.style.height = "";
    player.classList.add("ytp-autohide");
    await until(() => Math.abs(gap() - 8) < 1);
    player.classList.remove("ytp-autohide");
  });

  await check("Control bar detection respects hidden ancestors", async () => {
    const view = api.getView();
    const chrome = player.querySelector(".ytp-chrome-bottom");
    chrome.hidden = true;
    const wrapper = document.createElement("div");
    const progress = document.createElement("div");
    progress.className = "ytp-progress-bar-container";
    progress.style.cssText = "position:absolute;top:auto;left:0;right:0;bottom:0;height:76px";
    wrapper.style.opacity = "0";
    wrapper.append(progress);
    player.classList.add("ytp-autohide");
    player.append(wrapper);
    const gap = () => player.getBoundingClientRect().bottom - view.captions.getBoundingClientRect().bottom;
    await until(() => Math.abs(gap() - 8) < 1);
    wrapper.style.opacity = "1";
    await until(() => Math.abs(gap() - 84) < 1);
    assert(view.captions.getBoundingClientRect().bottom <= progress.getBoundingClientRect().top - 7, "Captions must clear visible progress controls");
    progress.hidden = true;
    await until(() => Math.abs(gap() - 8) < 1);
    wrapper.remove();
    chrome.hidden = false;
    player.classList.remove("ytp-autohide");
  });

  await check("Display controls and inline API tab update the active player", async () => {
    const view = api.getView();
    const transOnlyBtn = view.controls.querySelector('[data-mode-btn="translationOnly"]');
    const bilingualBtn = view.controls.querySelector('[data-mode-btn="bilingual"]');
    transOnlyBtn.click();
    assert(view.source.hidden, "Translation-only mode must hide the source");
    bilingualBtn.click();
    assert(!view.source.hidden, "Bilingual mode must restore the source above the yellow translation");
    const size = [...view.host.querySelectorAll("label")].find((label) => label.textContent.includes("Text size")).querySelector("input");
    const originalSize = size.value;
    size.value = "30";
    size.dispatchEvent(new Event("input"));
    assert(getComputedStyle(view.captions).fontSize === "30px", "Dragging the size slider must preview the font size immediately on input");
    size.value = "28";
    size.dispatchEvent(new Event("change"));
    assert(getComputedStyle(view.captions).fontSize === "28px", "The size slider must affect the actual rendered text");
    size.value = originalSize;
    size.dispatchEvent(new Event("change"));

    const backdrop = [...view.host.querySelectorAll("label")].find((label) => label.textContent.includes("Backdrop opacity")).querySelector("input");
    backdrop.value = "0";
    backdrop.dispatchEvent(new Event("input"));
    assert(view.captions.dataset.withBackdrop === "false", "Setting backdrop opacity to 0 must disable the backdrop");
    backdrop.value = "0.42";
    backdrop.dispatchEvent(new Event("change"));
    assert(view.captions.dataset.withBackdrop === "true", "Restoring backdrop opacity must re-enable the smoked-glass backdrop");

    // Inline API tab inside popover
    view.trigger.click();
    view.controls.querySelector('[data-tab="api"]').click();
    const apiForm = view.controls.querySelector("form");
    assert(!apiForm.closest(".touch-youtube-translate__pane").hidden, "Clicking API tab must show the inline API settings form");
    view.controls.querySelector('[data-tab="subtitles"]').click();
    view.trigger.click();

    const priorLoads = captionLoads;
    const smartBox = [...view.host.querySelectorAll("label")].find((label) => label.textContent.includes("Smart segmentation")).querySelector("input");
    smartBox.checked = false;
    smartBox.dispatchEvent(new Event("change"));
    await finishPrefetch();
    assert(captionLoads === priorLoads, "Toggling smart segmentation must re-segment in memory without re-downloading YouTube captions");
    smartBox.checked = true;
    smartBox.dispatchEvent(new Event("change"));
    await finishPrefetch();
  });

  await check("Active-cue anti-flicker lock, translationOnly pending indicator, and clearSessionCaches / re-segment", async () => {
    const view = api.getView();
    const session = api.getSession();
    video.currentTime = 1;
    api.renderSubtitles();
    const lockedSource = view.source.textContent;
    const lockedTranslation = view.translation.textContent;
    assert(lockedSource.includes("caption 0") && Boolean(lockedTranslation), "Translated cue 0 must be active before testing anti-flicker lock");

    // Background AI recut changes window 0 cue boundaries mid-read: displayed translated cue must stay locked until end.
    const savedCues = session.cues.map((c) => ({ ...c }));
    api.spliceSegmentedCues(
      session,
      0,
      24000,
      [
        { start: 0, end: 2000, text: "Recut first half." },
        { start: 2000, end: 4000, text: "Recut second half." },
        { start: 5000, end: 9000, text: "Recut caption 1 after lock." },
      ],
      0,
    );
    video.currentTime = 1.5;
    api.renderSubtitles();
    assert(view.source.textContent === lockedSource && view.translation.textContent === lockedTranslation, "Active-cue anti-flicker lock must hold displayed translated cue steady mid-read");

    // Once playhead advances past displayedCue.end (4000ms), lock releases cleanly to the recut cue.
    video.currentTime = 5.5;
    api.renderSubtitles();
    assert(view.source.textContent === "Recut caption 1 after lock.", "Anti-flicker lock must release cleanly after displayed cue ends");
    session.cues = savedCues;
    session.displayedCue = null;

    // translationOnly pending indicator: untranslated cue stays visible with pending="true" and calm pill hidden.
    const transOnlyBtn = view.controls.querySelector('[data-mode-btn="translationOnly"]');
    const bilingualBtn = view.controls.querySelector('[data-mode-btn="bilingual"]');
    transOnlyBtn.click();
    const pendingCue = session.cues.find((c) => !c.done);
    assert(Boolean(pendingCue), "Expected an untranslated cue further ahead in the fixture");
    video.currentTime = (pendingCue.start + 500) / 1000;
    api.setSubtitleStatus("Translating nearby captions…", false);
    api.renderSubtitles();
    assert(view.source.hidden, "translationOnly must hide source line");
    assert(!view.captions.hidden, "translationOnly must keep captions visible while pending");
    assert(view.translation.dataset.pending === "true", "translationOnly must expose pending indicator while awaiting translation");
    assert(view.statusPill.hidden, "Calm status pill must remain hidden while pending caption box is visible");
    bilingualBtn.click();
    video.currentTime = 1;
    session.displayedCue = null;
    api.renderSubtitles();

    // Clear cache menu clears both GM cache, session.cacheSnapshot, and SEGMENTATION_MEM_CACHE, so re-segmenting fires fresh AI segmentation.
    const clearCacheMenu = menus.find((m) => m.label.includes("Clear cache"));
    assert(Boolean(clearCacheMenu), "Clear cache menu command must be registered");
    assert(Object.keys(session.cacheSnapshot || {}).length > 0, "Session memory cache snapshot must be populated");
    const reqCountBeforeHit = requests.length;
    api.resegmentYoutubeSubtitles();
    await finishPrefetch();
    assert(requests.length === reqCountBeforeHit, "Re-segmenting before clearing cache must reuse SEGMENTATION_MEM_CACHE & cacheSnapshot");

    clearCacheMenu.handler();
    assert(!store["youtube-cache-v1"], "Clear cache menu must delete persistent cache");
    assert(Object.keys(session.cacheSnapshot || {}).length === 0, "Clear cache menu must clear session.cacheSnapshot");
    const reqCountAfterClear = requests.length;
    api.resegmentYoutubeSubtitles();
    await until(() => requests.length > reqCountAfterClear);
    const firstAfterClear = JSON.parse(requests[reqCountAfterClear].options.data);
    assert(firstAfterClear.messages[0].content.includes("segmentation and"), "Clearing caches must evict SEGMENTATION_MEM_CACHE so re-segment calls single-stage AI");
    await finishPrefetch("重切後譯文");
    api.renderSubtitles();
    assert(view.translation.textContent.includes("重切後譯文"), "Re-segmented captions must render fresh translations cleanly");
  });

  await check("Seeking aborts obsolete work and rejects a late result without pausing", async () => {
    pauseCalls = 0;
    video.currentTime = 100;
    video.dispatchEvent(new Event("seeking"));
    await until(() => requests.some((entry) => !entry.answered && !entry.aborted));
    const pending = requests.find((entry) => !entry.answered && !entry.aborted);
    const size = Object.keys(store["youtube-cache-v1"]).length;
    video.currentTime = 1;
    video.dispatchEvent(new Event("seeking"));
    assert(pending.aborted, "Seeking must abort the old provider request");
    pending.answered = true;
    reply(pending, "This obsolete reply must not render");
    await new Promise((resolve) => setTimeout(resolve, 260));
    assert(!api.getView().translation.textContent.includes("obsolete"), "A late reply must not replace current captions");
    await finishPrefetch();
    assert(pauseCalls === 0, "Seeking must never auto-pause playback");
    assert(Object.keys(store["youtube-cache-v1"]).length >= size, "Active seek window must settle cleanly");
  });

  await check("Ads hide captions and pause new translation work", async () => {
    const count = requests.length;
    player.classList.add("ad-showing");
    api.refreshYoutubePlayer();
    assert(api.getView().captions.hidden, "Content captions must disappear during ads");
    assert(requests.length === count, "An ad must not start translation work");
    player.classList.remove("ad-showing");
  });

  await check("Changing the YouTube caption language replaces the session", async () => {
    const previous = api.getSession();
    selected = { languageCode: "ja", kind: "", vssId: ".ja" };
    await api.checkSubtitleTrack(previous);
    await until(() => api.getSession() && api.getSession() !== previous && api.getSession().trackKey);
    assert(previous.controller.signal.aborted, "The previous language session must be cancelled");
    assert(api.getSession().trackKey.includes("ja"), "The newly selected caption track must be used");
    await finishPrefetch();
  });

  await check("Native target-language subtitle track merges directly without API calls", async () => {
    const zhTrack = { baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=zh-TW`, languageCode: "zh-TW", vssId: ".zh-TW", name: { simpleText: "Chinese (Taiwan)" } };
    tracks.push(zhTrack);
    selected = { languageCode: "zh-TW", kind: "", vssId: ".zh-TW" };
    const priorRequests = requests.length;
    await api.startYoutubeSubtitles();
    await until(() => api.getSession()?.nativeBilingual);
    api.renderSubtitles();
    const view = api.getView();
    assert(view.host.dataset.paused === String(Boolean(video.paused)), "Host paused state must track video pause state");
    assert(requests.length === priorRequests, "Direct bilingual synthesis must not call the translation API");
    assert(view.source.textContent.includes("caption 0"), "Original source track must be shown even when YouTube selected the target track");
    assert(view.translation.textContent.includes("caption 0"), "Native target track must populate the translation line");
    delete store["youtube-cache-v1"];
    const forceAiBox = [...view.host.querySelectorAll("label")].find((label) => label.textContent.includes("Force AI translation")).querySelector("input");
    forceAiBox.checked = true;
    forceAiBox.dispatchEvent(new Event("change"));
    await until(() => requests.length > priorRequests);
    await finishPrefetch("強制 AI 翻譯");
    api.renderSubtitles();
    assert(!api.getSession()?.nativeBilingual, "Force AI translation must override native track merging");
    assert(view.translation.textContent.includes("強制 AI 翻譯"), "Force AI translation must render the AI-translated line");
    forceAiBox.checked = false;
    forceAiBox.dispatchEvent(new Event("change"));
    await until(() => api.getSession()?.nativeBilingual);
    tracks.pop();
    selected = { languageCode: "ja", kind: "", vssId: ".ja" };
  });

  await check("Shorts and mobile routes resolve and changing API settings stops cleanly", async () => {
    assert(api.youtubeRouteInfo("https://www.youtube.com/shorts/abcdefghijk").mode === "shorts", "Shorts URL must be detected");
    assert(api.youtubeRouteInfo("https://m.youtube.com/watch?v=abcdefghijk").mode === "mobile-watch", "Mobile watch URL must be detected");
    store["settings-v1"].targetLanguage = "en";
    api.refreshYoutubePlayer();
    assert(!api.getSession(), "New API settings must cancel the previous session");
    history.replaceState(null, "", "/");
    api.refreshYoutubePlayer();
    assert(!api.getView(), "Leaving a watch page must remove the controls");
    assert(getComputedStyle(document.querySelector(".ytp-caption-window-container")).visibility !== "hidden", "Stopping must restore the native caption display");
  });
  return results;
}
