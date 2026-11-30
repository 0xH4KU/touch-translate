  // Test interface
  if (globalThis.__TOUCH_YOUTUBE_TRANSLATE_TEST__) {
    Object.assign(globalThis.__TOUCH_YOUTUBE_TRANSLATE_TEST__, {
      parseYoutubeCaptions, parseYoutubeCaptionTrack, detectYoutubeCaptionFormat,
      parseScrollingAsrEvents, optimizeSubtitles, postProcessAiCues, buildYoutubeCues,
      fragmentSpeechGap, buildCharTimeline, alignSegmentedCues,
      reconstructWindowCuesFromTimestamps, formatFragmentsForAi,
      reconcileSegmentedCues, requestAiSegmentAndTranslate, requestAiSegmentation,
      segmentationCacheKey, windowTranslationCacheKey,
      buildSegmentWindows, findNextSegmentationWindow, findNextSegmentationChunk,
      spliceSegmentedCues, clearSessionCaches,
      needsNearbyCaption, holdPlaybackForNearby, releaseNearbyHold,
      requestSubtitleTranslation, parseSubtitleTranslations,
      subtitleCueCacheKey, mergeBilingualCaptions, joinCaptionText, normalizeCaptionText,
      youtubeRouteInfo, youtubeVideoId, selectYoutubeTrack, selectTargetYoutubeTrack,
      sameLanguage, youtubeCaptionUrl, youtubeTrackKey,
      captionBridgeRequest, youtubeCaptionBridge, installCaptionBridge,
      subtitleAtTime, nextSubtitleBoundaryMs, nextTranslationBatch,
      isPermanentProviderError,
      subtitleRetryDelay, cancelSubtitleRequest, pumpSubtitleQueue, loadYoutubeCaptions,
      loadSubtitlePreferences, startYoutubeSubtitles, stopYoutubeSubtitles,
      retryYoutubeSubtitles, resegmentYoutubeSubtitles, restartYoutubeSubtitles,
      checkSubtitleTrack, mountSubtitleView, renderSubtitles, refreshYoutubePlayer,
      setSubtitleStatus, setPreferencesOpen,
      cleanSettings, parseImportedSettings, endpointFor, loadCache, saveCache,
      getSession: () => subtitleSession, getView: () => subtitleView,
      setSession: (session) => {
        clearTimeout(subtitleSession?.retryTimer);
        clearTimeout(subtitleSession?.seekTimer);
        clearTimeout(subtitleSession?.waitTimer);
        clearTimeout(subtitleSession?.transientRetryTimer);
        clearTimeout(subtitleSession?.renderTimer);
        subtitleSession = session;
      },
    });
    return;
  }

  function findYoutubeVideoAndPlayer(route) {
    if (!route?.videoId) return { video: null, player: null };
    if (route.mode === "shorts") {
      const shortsPlayer =
        document.querySelector("#shorts-player") ||
        document.querySelector("#reel-overlay-container .html5-video-player") ||
        document.querySelector("ytd-reel-video-renderer[is-active] .html5-video-player") ||
        document.querySelector("ytm-reel-player-renderer .html5-video-player");
      const video =
        shortsPlayer?.querySelector("video") ||
        document.querySelector("ytd-reel-video-renderer[is-active] video, ytm-reel-player-renderer video, ytd-shorts video");
      const player = shortsPlayer || video?.closest(".html5-video-player, ytd-player, ytm-reel-player-renderer") || video?.parentElement || null;
      return { video, player };
    }
    const video =
      document.querySelector("#movie_player video") ||
      document.querySelector("video.html5-main-video") ||
      document.querySelector("video");
    const player =
      video?.closest("#movie_player, .html5-video-player, #player-container-id, .player-container") ||
      video?.parentElement ||
      null;
    return { video, player };
  }

  function refreshYoutubePlayer() {
    const route = youtubeRouteInfo();
    const videoId = route?.videoId || null;
    if (!videoId && !subtitleView && !subtitleSession) return;
    if (document.hidden && subtitleView && subtitleView.videoId === videoId) return;
    const { video, player } = findYoutubeVideoAndPlayer(route);
    if (subtitleView && (!videoId || subtitleView.video !== video || !subtitleView.host.isConnected ||
      subtitleView.videoId !== videoId)) {
      stopYoutubeSubtitles();
      subtitleView.cleanup();
      if (subtitleView.player.style.position === "relative") subtitleView.player.style.position = subtitleView.position;
      subtitleView.trigger?.remove();
      subtitleView.host.remove();
      subtitleView = null;
    }
    if (player && video && !subtitleView) {
      mountSubtitleView(player, video, route.mode);
      subtitleView.videoId = videoId;
      if (subtitleView.preferences.enabled) void startYoutubeSubtitles(true);
    }
    if (subtitleView) {
      syncSubtitleTriggerDock(subtitleView);
    }
    const session = subtitleSession;
    if (session) {
      if (JSON.stringify(session.settings) !== JSON.stringify(loadSettings())) {
        stopYoutubeSubtitles("API settings changed. Enable captions again.");
        return;
      }
      renderSubtitles(session);
      void pumpSubtitleQueue(session);
      void checkSubtitleTrack(session);
    }
  }

  installCaptionBridge();
  function initializeYoutubeSubtitles() {
    installCaptionBridge();
    addStyles();
    registerCommonMenus();
    GM_registerMenuCommand(`${SCRIPT_NAME}: Toggle captions`, toggleYoutubeSubtitles);
    refreshYoutubePlayer();
    setInterval(refreshYoutubePlayer, 1000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refreshYoutubePlayer();
    });
    document.addEventListener("yt-navigate-start", () => stopYoutubeSubtitles());
    document.addEventListener("yt-navigate-finish", refreshYoutubePlayer);
    window.addEventListener("popstate", refreshYoutubePlayer);
    window.addEventListener("pagehide", () => stopYoutubeSubtitles());
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initializeYoutubeSubtitles, { once: true });
  else initializeYoutubeSubtitles();
