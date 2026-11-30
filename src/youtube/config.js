  const SCRIPT_NAME = "Touch YouTube Translate";
  const SCRIPT_PREFIX = "touch-youtube-translate";
  const CACHE_KEY = "youtube-cache-v1";
  const CACHE_LIMIT = 2000;
  const PREFERENCES_KEY = "youtube-preferences-v1";
  const ERROR_DIALOG_CLASS = `${SCRIPT_PREFIX}__error`;
  const SETTINGS_DIALOG_CLASS = `${SCRIPT_PREFIX}__settings`;
  const TOAST_CLASS = `${SCRIPT_PREFIX}__toast`;
  const EXPECTED_FORMAT = '{"translations":["..."]}';
  const BRIDGE_CHANNEL = "touch-youtube-translate-v2";
  const CAPTION_MAX_BYTES = 10 * 1024 * 1024;
  const CAPTION_MAX_FRAGMENTS = 50000;
  const MAX_CUE_WORDS = 15;
  const MAX_CUE_CHARS_CJK = 30;
  const PAUSE_TIMEOUT_MS = 1000;
  const MIN_STANDALONE_CUE_MS = 1000;
  const SEGMENT_WINDOW_MS = 18000;
  const SEGMENT_MAX_FRAGMENTS = 55;
  const SEGMENT_MIN_SILENCE_TRIM_MS = 600;
  const SEGMENT_DEAD_AIR_SPLIT_MS = 2500;
  const SEGMENT_LOOKAHEAD_MS = 45000;
  const MAX_CONCURRENT_SEGMENT_WINDOWS = 2;
  const TRANSLATE_LOOKAHEAD_MS = 30000;
  const SEGMENT_MEM_CACHE_LIMIT = 240;
  const TRANSIENT_CUE_RETRY_MS = 10000;
  const TRANSLATE_BATCH_SIZE = 5;
  const MAX_CONCURRENT_TRANSLATE_BATCHES = 3;
  const TRANSLATE_BATCH_CHARS = 2400;
  const SEEK_SETTLE_MS = 200;
  const WAIT_FOR_NEARBY_MAX_MS = 8000;
  const SUBTITLE_DISMISS_MS = 4000;
  const SUBTITLE_RETRY_BASE_MS = 2000;
  const YOUTUBE_BOTTOM_CONTROLS_SELECTOR =
    ".ytp-chrome-bottom, .ytp-progress-bar-container, .player-controls-bottom, ytm-reel-player-overlay-renderer .reel-player-overlay-main-content";
  let subtitleSession = null;
  let subtitleView = null;
  let subtitleIntent = 0;

  function loadSubtitlePreferences() {
    const saved = GM_getValue(PREFERENCES_KEY, {});
    const savedBottom = Number(saved?.bottom);
    const bottom = saved?.positionVersion === 1 || savedBottom !== 12 ? savedBottom : 0;
    const savedOpacity = Number(saved?.backdropOpacity);
    return {
      enabled: saved?.enabled !== false,
      smart: saved?.smart !== false,
      waitForNearby: saved?.waitForNearby !== false,
      forceAi: saved?.forceAi === true,
      translationOnly: saved?.translationOnly === true,
      fontSize: Math.max(14, Math.min(36, Number(saved?.fontSize) || 22)),
      bottom: Math.max(0, Math.min(35, Number.isFinite(bottom) ? bottom : 0)),
      backdropOpacity: Math.max(0, Math.min(0.95, Number.isFinite(savedOpacity) ? savedOpacity : 0.42)),
      positionVersion: 1,
    };
  }