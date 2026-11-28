  const SCRIPT_NAME = "Touch YouTube Translate";
  const SCRIPT_PREFIX = "touch-youtube-translate";
  const CACHE_KEY = "youtube-cache-v1";
  const CACHE_LIMIT = 400;
  const SUMMARY_CACHE_KEY = "youtube-summary-v1";
  const SUMMARY_CACHE_LIMIT = 30;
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
  const BREATH_SPLIT_MS = 550;
  const CLAUSE_PAUSE_MS = 350;
  const MIN_STANDALONE_CUE_MS = 800;
  const CUE_READING_HOLD_MS = 850;
  const CUE_MAX_SUSTAIN_MS = 3200;
  const CUE_MIN_READ_MS = 1450;
  const CUE_MAX_READ_HOLD_MS = 2300;
  const CUE_BRIDGE_GAP_MS = 450;
  const SEGMENT_FIRST_WINDOW_MS = 20000;
  const SEGMENT_MIN_WINDOW_MS = 24000;
  const SEGMENT_MAX_WINDOW_MS = 38000;
  const SEGMENT_MAX_FRAGMENTS = 95;
  const SEGMENT_LOOKAHEAD_MS = 45000;
  const URGENT_SEGMENT_LOOKAHEAD_MS = 12000;
  const TRANSLATE_LOOKAHEAD_MS = 30000;
  const FIRST_TRANSLATE_BATCH = 3;
  const TRANSLATE_BATCH_SIZE = 6;
  const TRANSLATE_BATCH_CHARS = 2400;
  const SEEK_SETTLE_MS = 200;
  const VIDEO_SUMMARY_MAX_CHARS = 16000;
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
    return {
      enabled: saved?.enabled !== false,
      smart: saved?.smart !== false,
      smartContext: saved?.smartContext === true,
      forceAi: saved?.forceAi === true,
      translationOnly: saved?.translationOnly === true,
      fontSize: Math.max(14, Math.min(36, Number(saved?.fontSize) || 22)),
      bottom: Math.max(0, Math.min(35, Number.isFinite(bottom) ? bottom : 0)),
      positionVersion: 1,
    };
  }
