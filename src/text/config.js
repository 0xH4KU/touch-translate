  const SCRIPT_NAME = "Touch Translate";
  const SCRIPT_PREFIX = "touch-translate";
  // Constants and defaults

  const TWEET_TEXT_SELECTOR = "[data-testid='tweetText']";
  const YOUTUBE_COMMENT_SELECTOR = [
    "yt-attributed-string#content-text",
    "yt-formatted-string#content-text",
    "ytm-comment-renderer .YtmCommentRendererText",
    "ytm-comment-renderer .comment-text",
  ].join(", ");
  const POST_TEXT_SELECTOR = `${TWEET_TEXT_SELECTOR}, ${YOUTUBE_COMMENT_SELECTOR}`;
  const BLOCK_SELECTOR =
    `p, li, blockquote, figcaption, dt, dd, summary, h1, h2, h3, h4, h5, h6, [role='heading'], [slot='title'], [slot='heading'], [slot='header'], ${POST_TEXT_SELECTOR}`;
  const TITLE_BLOCK_SELECTOR =
    "p, h1, h2, h3, h4, h5, h6, [role='heading'], [slot='title'], [slot='heading'], [slot='header']";
  const OVERLAY_LINK_SELECTOR = [
    "a.stretched-link",
    "a[class*='stretched-link']",
    "a.absolute.inset-0",
    "a[class*='inset-0']",
    "a[class*='overlay']",
    "a[slot*='link']",
  ].join(", ");
  const PAGE_CONTAINER_SELECTOR = [
    "html",
    "body",
    "main",
    "[role='main']",
    "[role='feed']",
    "[role='application']",
  ].join(", ");
  const TRANSLATION_CLASS = "touch-translate__translation";
  const INDICATOR_CLASS = "touch-translate__indicator";
  const PILL_CLASS = "touch-translate__pill";
  const ERROR_DIALOG_CLASS = "touch-translate__error-dialog";
  const SETTINGS_DIALOG_CLASS = "touch-translate__settings-dialog";
  const TOAST_CLASS = "touch-translate__toast";
  const SWAPPED_ATTR = "data-touch-translate-swapped";
  const WALKED_ATTR = "data-touch-translate-walked";
  const PREFERENCES_KEY = "text-preferences-v1";
  const SUMMARY_CACHE_KEY = "summary-v1";
  const SUMMARY_CACHE_LIMIT = 40;
  const SUMMARY_CONTENT_LIMIT = 1800;
  const LOCAL_CONTEXT_BEFORE_CHARS = 360;
  const LOCAL_CONTEXT_AFTER_CHARS = 160;
  const LOCAL_CONTEXT_HEADING_CHARS = 80;
  const CARRY_CONTEXT_MAX_CHARS = 180;
  const NO_TRANSLATE_SENTINEL = "{{NO_TRANSLATION_NEEDED}}";
  const indicators = new WeakMap();
  const removingTranslations = new WeakSet();
  const swappedStates = new WeakMap();
  const virtualSplits = new WeakMap();
  const CACHE_KEY = "cache-v1";
  const CACHE_LIMIT = 500;
  const BATCH_MAX_ITEMS = 12;
  const BATCH_MAX_CHARS = 6000;
  const FIRST_BATCH_MAX_ITEMS = 4;
  const FIRST_BATCH_MAX_CHARS = 1600;
  const SWIPE_BATCH_MS = 80;
  const PAGE_REFRESH_MS = 160;
  const WALK_BUDGET_MS = 12;
  const COMMIT_HOLD_MS = 140;
  const FOUR_FINGER_MAX_MOVE = 24;
  const FOUR_FINGER_MAX_MS = 700;
  const CONTENT_ROOT_SELECTOR = "main, [role='main']";
  const PAGE_CHROME_SELECTOR = [
    "nav",
    "aside",
    "menu",
    "form",
    "[role='navigation']",
    "[role='menu']",
    "[role='menubar']",
    "[role='tablist']",
    "[role='toolbar']",
    "[role='banner']",
    "[role='contentinfo']",
    "[aria-hidden='true']",
  ].join(", ");
  const NON_TEXT_SELECTOR = [
    "[data-touch-translate-ui]",
    `.${TRANSLATION_CLASS}`,
    `.${INDICATOR_CLASS}`,
    "script",
    "style",
    "noscript",
    "template",
    "iframe",
    "object",
    "embed",
    "canvas",
    "video",
    "audio",
    "picture",
    "img",
    "svg",
    "math",
    "input",
    "textarea",
    "select",
    "button",
    "[hidden]",
    "[aria-hidden='true']",
    ".sr-only",
    ".visually-hidden",
    "[class*='screen-reader']",
    "[class*='visually-hidden']",
  ].join(", ");
  const DONT_WALK_TAGS = new Set([
    "HEAD", "TITLE", "HR", "INPUT", "TEXTAREA", "SELECT", "OPTION",
    "IMG", "VIDEO", "AUDIO", "PICTURE", "CANVAS", "SOURCE", "TRACK",
    "META", "SCRIPT", "NOSCRIPT", "STYLE", "LINK", "TEMPLATE",
    "IFRAME", "OBJECT", "EMBED", "RT", "RP", "PRE", "SVG", "MATH",
  ]);
  const ATOMIC_INLINE_TAGS = new Set([
    "CODE", "KBD", "SAMP", "VAR", "TIME", "SUB", "SUP", "ABBR",
  ]);
  const MATH_ATOM_SELECTOR = [
    "math",
    "span.katex",
    ".katex",
    "mjx-container",
    ".MathJax",
    ".MathJax_SVG",
    ".MathJax_CHTML",
    "math-renderer",
    "[aria-labelledby^='MathJax-SVG']",
    ".mwe-math-element",
  ].join(", ");
  const FORCE_BLOCK_TAGS = new Set([
    "BODY", "H1", "H2", "H3", "H4", "H5", "H6", "P", "LI", "DT", "DD",
    "BLOCKQUOTE", "FIGCAPTION", "FIGURE", "SUMMARY", "CAPTION", "TD", "TH",
    "TR", "UL", "OL", "DL", "ARTICLE", "SECTION", "MAIN", "ASIDE",
    "HEADER", "FOOTER", "NAV", "FORM", "FIELDSET", "ADDRESS", "DETAILS",
  ]);
  const ICON_FONT_NAMES = [
    "material icons",
    "material symbols",
    "google symbols",
    "font awesome",
    "fontawesome",
    "codicon",
    "octicons",
  ];

  const EXPECTED_FORMAT = '{"translations":["..."]}';

  function loadTextPreferences() {
    const saved = typeof GM_getValue === "function" ? GM_getValue(PREFERENCES_KEY, {}) : {};
    return {
      mode: saved?.mode === "translationOnly" ? "translationOnly" : "bilingual",
      smartContext: saved?.smartContext === true,
    };
  }

  function saveTextPreferences(patch = {}) {
    const next = {
      ...loadTextPreferences(),
      ...patch,
    };
    next.mode = next.mode === "translationOnly" ? "translationOnly" : "bilingual";
    next.smartContext = next.smartContext === true;
    if (typeof GM_setValue === "function") GM_setValue(PREFERENCES_KEY, next);
    return next;
  }
