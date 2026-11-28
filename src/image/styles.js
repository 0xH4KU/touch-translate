  function addStyles(root = document.documentElement) {
    if (root.querySelector("style[data-touch-image-translate]")) return;
    const style = document.createElement("style");
    style.dataset.touchImageTranslate = "";
    style.textContent = `${COMMON_STYLES}
      @keyframes touch-image-translate-breathe {
        from { opacity: 0.44; transform: scale(0.7); }
        to { opacity: 0.9; transform: scale(1.15); }
      }
      @keyframes touch-image-translate-ring {
        from { opacity: 0.22; }
        to { opacity: 0.52; }
      }
      .${IMAGE_OVERLAY_CLASS} {
        position: absolute !important;
        z-index: 2147483645 !important;
        box-sizing: border-box !important;
        margin: 0 !important;
        padding: 0 !important;
        border: 0 !important;
        background: transparent !important;
        pointer-events: none !important;
        overflow: hidden !important;
        user-select: none !important;
        -webkit-user-select: none !important;
      }
      .${IMAGE_OVERLAY_CLASS}[hidden],
      .${IMAGE_BUTTON_CLASS}[hidden] {
        display: none !important;
      }
      .${IMAGE_BUTTON_CLASS} {
        --touch-image-translate-progress: 0deg;
        -webkit-appearance: none !important;
        appearance: none !important;
        position: absolute !important;
        top: 8px !important;
        right: 8px !important;
        z-index: 2 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        width: 34px !important;
        height: 34px !important;
        margin: 0 !important;
        padding: 0 !important;
        border: 1px solid rgba(255, 255, 255, 0.2) !important;
        border-radius: 50% !important;
        box-sizing: border-box !important;
        background: rgba(18, 18, 22, 0.68) !important;
        color: #f3f3f5 !important;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.12) !important;
        -webkit-backdrop-filter: blur(16px) saturate(180%) !important;
        backdrop-filter: blur(16px) saturate(180%) !important;
        cursor: pointer !important;
        pointer-events: auto !important;
        touch-action: manipulation !important;
        transition: opacity 150ms ease-out, transform 120ms ease-out, background-color 150ms ease-out, border-color 150ms ease-out !important;
      }
      .${IMAGE_BUTTON_CLASS}:active {
        transform: scale(0.92) !important;
      }
      .${IMAGE_BUTTON_CLASS} > svg {
        width: 16px !important;
        height: 16px !important;
        display: block !important;
        pointer-events: none !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="gesture"] {
        pointer-events: none !important;
        opacity: 0.94 !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="gesture"]::before {
        content: "" !important;
        position: absolute !important;
        inset: 1px !important;
        border-radius: 50% !important;
        background: conic-gradient(
          #ffffff 0 var(--touch-image-translate-progress),
          rgba(255, 255, 255, 0.18) var(--touch-image-translate-progress) 1turn
        ) !important;
        -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px)) !important;
        mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px)) !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="gesture"][data-ready="true"] {
        background: #ff0033 !important;
        border-color: rgba(255, 255, 255, 0.65) !important;
        transform: scale(1.08) !important;
        opacity: 1 !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="gesture"][data-action="cancel"][data-ready="true"] {
        background: rgba(200, 69, 60, 0.95) !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="loading"] > svg,
      .${IMAGE_BUTTON_CLASS}[data-state="error"] > svg {
        display: none !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="done"] {
        background: rgba(18, 18, 22, 0.72) !important;
        border-color: #ff2a55 !important;
        box-shadow: 0 0 0 1px rgba(255, 42, 85, 0.35), 0 4px 14px rgba(0, 0, 0, 0.5) !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="loading"]::before {
        content: "" !important;
        position: absolute !important;
        width: 6px !important;
        height: 6px !important;
        border-radius: 50% !important;
        background: #ff2a55 !important;
        animation: touch-image-translate-breathe 760ms ease-in-out infinite alternate !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="loading"]::after {
        content: "" !important;
        position: absolute !important;
        width: 17px !important;
        height: 17px !important;
        border: 1.5px solid rgba(255, 255, 255, 0.85) !important;
        border-radius: 50% !important;
        box-sizing: border-box !important;
        animation: touch-image-translate-ring 760ms ease-in-out infinite alternate !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="error"] {
        background: #c8453c !important;
        border-color: rgba(255, 255, 255, 0.32) !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="error"]::after {
        content: "" !important;
        position: absolute !important;
        width: 10px !important;
        height: 10px !important;
        inset: 50% auto auto 50% !important;
        background:
          linear-gradient(45deg, transparent 42%, currentColor 42% 58%, transparent 58%),
          linear-gradient(-45deg, transparent 42%, currentColor 42% 58%, transparent 58%) !important;
        transform: translate(-50%, -50%) !important;
      }
      .${IMAGE_VIEWER_CLASS} {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw !important;
        max-width: 100vw !important;
        height: 100dvh !important;
        max-height: 100dvh !important;
        margin: 0 !important;
        padding: 0 !important;
        border: 0 !important;
        background: rgba(10, 10, 14, 0.78) !important;
        -webkit-backdrop-filter: blur(24px) saturate(160%) !important;
        backdrop-filter: blur(24px) saturate(160%) !important;
        color: #f3f3f5 !important;
        font: 14px/1.48 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "PingFang SC", sans-serif !important;
        overflow: hidden !important;
        display: flex !important;
        flex-direction: column !important;
        z-index: 2147483647 !important;
        user-select: none !important;
        -webkit-user-select: none !important;
        -webkit-font-smoothing: antialiased !important;
      }
      .${IMAGE_VIEWER_CLASS}:not([open]) {
        display: none !important;
      }
      .${IMAGE_VIEWER_CLASS}::backdrop {
        background: rgba(0, 0, 0, 0.88) !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} {
        position: relative !important;
        z-index: 3 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 8px !important;
        padding: max(10px, env(safe-area-inset-top, 10px)) 14px 10px !important;
        background: rgba(18, 18, 22, 0.68) !important;
        border-bottom: 1px solid rgba(255, 255, 255, 0.12) !important;
        -webkit-backdrop-filter: blur(20px) saturate(180%) !important;
        backdrop-filter: blur(20px) saturate(180%) !important;
      }
      .${SCRIPT_PREFIX}__viewer-status {
        display: inline-flex !important;
        align-items: center !important;
        gap: 8px !important;
        min-width: 0 !important;
        padding: 5px 11px !important;
        border-radius: 999px !important;
        background: rgba(255, 255, 255, 0.06) !important;
        border: 1px solid rgba(255, 255, 255, 0.09) !important;
      }
      .${SCRIPT_PREFIX}__viewer-status > [data-viewer-counter] {
        min-width: 0 !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        white-space: nowrap !important;
        font: 600 12.5px/1.2 -apple-system, BlinkMacSystemFont, sans-serif !important;
        font-variant-numeric: tabular-nums !important;
        color: #f3f3f5 !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} > div:last-child {
        display: flex !important;
        align-items: center !important;
        flex-shrink: 0 !important;
        gap: 6px !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} button,
      .${IMAGE_VIEWER_SHEET_CLASS} button {
        -webkit-appearance: none !important;
        appearance: none !important;
        min-height: 36px !important;
        padding: 0 11px !important;
        border: 1px solid rgba(255, 255, 255, 0.12) !important;
        border-radius: 9px !important;
        background: rgba(255, 255, 255, 0.09) !important;
        color: #f3f3f5 !important;
        font: 500 12px/1 -apple-system, BlinkMacSystemFont, sans-serif !important;
        white-space: nowrap !important;
        cursor: pointer !important;
        touch-action: manipulation !important;
        transition: background 140ms ease, border-color 140ms ease !important;
      }
      @media (pointer: coarse) {
        .${IMAGE_VIEWER_BAR_CLASS} button,
        .${IMAGE_VIEWER_SHEET_CLASS} button {
          min-height: 40px !important;
        }
      }
      .${IMAGE_VIEWER_BAR_CLASS} button:hover,
      .${IMAGE_VIEWER_SHEET_CLASS} button:hover {
        background: rgba(255, 255, 255, 0.18) !important;
        border-color: rgba(255, 255, 255, 0.24) !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} button[aria-pressed="true"],
      .${IMAGE_VIEWER_SHEET_CLASS} button[aria-pressed="true"] {
        background: rgba(255, 255, 255, 0.2) !important;
        border-color: rgba(255, 255, 255, 0.3) !important;
        color: #ffffff !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} button[data-action="clear"] {
        color: #ffb4ab !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} button[data-action="close"] {
        min-width: 36px !important;
        padding: 0 10px !important;
        border-radius: 999px !important;
        background: rgba(255, 255, 255, 0.14) !important;
        border-color: rgba(255, 255, 255, 0.2) !important;
      }
      @media (max-width: 400px) {
        .${IMAGE_VIEWER_BAR_CLASS} {
          padding-inline: 10px !important;
        }
        .${IMAGE_VIEWER_BAR_CLASS} > div:last-child {
          gap: 4px !important;
        }
        .${IMAGE_VIEWER_BAR_CLASS} button {
          padding: 0 9px !important;
        }
      }
      .${IMAGE_VIEWER_BAR_CLASS} button[hidden],
      .${IMAGE_VIEWER_SHEET_CLASS} [hidden] {
        display: none !important;
      }
      .${IMAGE_VIEWER_STAGE_CLASS} {
        position: relative !important;
        flex: 1 1 auto !important;
        min-height: 0 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        overflow: hidden !important;
        touch-action: none !important;
      }
      .${IMAGE_VIEWER_CANVAS_CLASS} {
        position: relative !important;
        display: inline-block !important;
        max-width: 96vw !important;
        max-height: 66dvh !important;
        transform-origin: center center !important;
      }
      .${IMAGE_VIEWER_IMG_CLASS} {
        display: block !important;
        max-width: 96vw !important;
        max-height: 66dvh !important;
        width: auto !important;
        height: auto !important;
        object-fit: contain !important;
        pointer-events: none !important;
      }
      .${IMAGE_REGIONS_CLASS} {
        position: absolute !important;
        inset: 0 !important;
        width: 100% !important;
        height: 100% !important;
        display: block !important;
        overflow: visible !important;
        pointer-events: none !important;
      }
      .${IMAGE_VIEWER_CLASS}[data-hide-pins="true"] .${IMAGE_REGIONS_CLASS} {
        display: none !important;
      }
      .${IMAGE_REGION_CLASS} {
        cursor: pointer !important;
        pointer-events: auto !important;
      }
      .${IMAGE_VIEWER_SHEET_CLASS} {
        position: relative !important;
        z-index: 3 !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 9px !important;
        width: 100% !important;
        max-height: 44dvh !important;
        box-sizing: border-box !important;
        padding: 8px 14px max(14px, env(safe-area-inset-bottom, 14px)) !important;
        background: rgba(18, 18, 22, 0.72) !important;
        border-top: 1px solid rgba(255, 255, 255, 0.16) !important;
        border-radius: 18px 18px 0 0 !important;
        box-shadow: 0 -10px 36px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.1) !important;
        -webkit-backdrop-filter: blur(24px) saturate(180%) !important;
        backdrop-filter: blur(24px) saturate(180%) !important;
        user-select: text !important;
        -webkit-user-select: text !important;
      }
      @media (min-width: 720px) {
        .${IMAGE_VIEWER_SHEET_CLASS} {
          width: min(720px, calc(100vw - 32px)) !important;
          margin: 0 auto 14px !important;
          padding: 10px 16px 14px !important;
          border: 1px solid rgba(255, 255, 255, 0.16) !important;
          border-radius: 16px !important;
          box-shadow: 0 20px 56px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.1) !important;
        }
      }
      .${SCRIPT_PREFIX}__sheet-handle {
        width: 36px !important;
        height: 4px !important;
        margin: 0 auto 2px !important;
        border-radius: 999px !important;
        background: rgba(255, 255, 255, 0.18) !important;
        flex-shrink: 0 !important;
      }
      .${IMAGE_VIEWER_CLASS}[data-expanded="true"] .${IMAGE_VIEWER_SHEET_CLASS} {
        max-height: 64dvh !important;
      }
      .${IMAGE_VIEWER_SHEET_CLASS} > [data-sheet-header]:not([hidden]) {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 8px !important;
      }
      .${IMAGE_VIEWER_SHEET_CLASS} > [data-sheet-header] > div {
        display: flex !important;
        align-items: center !important;
        gap: 6px !important;
      }
      .${IMAGE_VIEWER_ACTIVE_CLASS} {
        display: flex !important;
        align-items: flex-start !important;
        gap: 10px !important;
        padding: 10px 12px !important;
        border-radius: 12px !important;
        background: rgba(255, 255, 255, 0.045) !important;
        border: 1px solid rgba(245, 158, 11, 0.38) !important;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05) !important;
        max-height: 20dvh !important;
        overflow-y: auto !important;
      }
      .${IMAGE_VIEWER_ACTIVE_CLASS} > .${IMAGE_BADGE_CLASS} {
        background: #f59e0b !important;
        color: #101014 !important;
      }
      .${SCRIPT_PREFIX}__copy-btn {
        flex: 0 0 auto !important;
        min-height: 30px !important;
        padding: 0 10px !important;
        border-radius: 8px !important;
        font-size: 11.5px !important;
        align-self: flex-start !important;
      }
      .${IMAGE_VIEWER_LIST_CLASS} {
        display: flex !important;
        flex-direction: column !important;
        gap: 6px !important;
        overflow-y: auto !important;
        max-height: 34dvh !important;
        padding-top: 6px !important;
        border-top: 1px solid rgba(255, 255, 255, 0.08) !important;
        scrollbar-width: thin !important;
        scrollbar-color: rgba(255, 255, 255, 0.22) transparent !important;
      }
      .${IMAGE_ITEM_CLASS} {
        display: flex !important;
        align-items: baseline !important;
        gap: 9px !important;
        padding: 8px 10px !important;
        border-radius: 10px !important;
        background: rgba(255, 255, 255, 0.025) !important;
        border: 1px solid rgba(255, 255, 255, 0.05) !important;
        cursor: pointer !important;
        transition: background 140ms ease, border-color 140ms ease !important;
      }
      .${IMAGE_ITEM_CLASS}:hover {
        background: rgba(255, 255, 255, 0.06) !important;
      }
      .${IMAGE_ITEM_CLASS}[data-active="true"] {
        background: rgba(245, 158, 11, 0.14) !important;
        border-color: rgba(245, 158, 11, 0.35) !important;
      }
      .${IMAGE_BADGE_CLASS} {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        min-width: 22px !important;
        height: 22px !important;
        padding: 0 6px !important;
        border-radius: 999px !important;
        box-sizing: border-box !important;
        background: rgba(255, 255, 255, 0.14) !important;
        color: #f3f3f5 !important;
        font: 700 11.5px/1 -apple-system, BlinkMacSystemFont, sans-serif !important;
        font-variant-numeric: tabular-nums !important;
        flex-shrink: 0 !important;
      }
      .${IMAGE_ITEM_CLASS}[data-active="true"] > .${IMAGE_BADGE_CLASS} {
        background: #f59e0b !important;
        color: #101014 !important;
      }
      .${IMAGE_VIEWER_ACTIVE_CLASS} > div,
      .${IMAGE_ITEM_CLASS} > div {
        flex: 1 1 auto !important;
        min-width: 0 !important;
      }
      .${IMAGE_SOURCE_CLASS} {
        display: none !important;
        margin-bottom: 4px !important;
        color: rgba(243, 243, 245, 0.62) !important;
        font: 12px/1.4 -apple-system, BlinkMacSystemFont, sans-serif !important;
        overflow-wrap: anywhere !important;
      }
      .${IMAGE_VIEWER_CLASS}[data-show-source="true"] .${IMAGE_SOURCE_CLASS}:not([hidden]) {
        display: block !important;
      }
      .${IMAGE_TEXT_CLASS} {
        flex: 1 1 auto !important;
        min-width: 0 !important;
        overflow-wrap: anywhere !important;
        color: #f5f5f7 !important;
        font: 14px/1.5 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "PingFang SC", sans-serif !important;
      }
      @media (prefers-reduced-motion: reduce) {
        .${IMAGE_BUTTON_CLASS} { transition: none !important; }
        .${IMAGE_BUTTON_CLASS}[data-state="loading"]::before,
        .${IMAGE_BUTTON_CLASS}[data-state="loading"]::after { animation: none !important; }
      }
      @media (prefers-reduced-transparency: reduce) {
        .${IMAGE_BUTTON_CLASS},
        .${IMAGE_BUTTON_CLASS}[data-state="done"],
        .${IMAGE_VIEWER_CLASS},
        .${IMAGE_VIEWER_BAR_CLASS},
        .${IMAGE_VIEWER_SHEET_CLASS} {
          background: rgb(18, 18, 22) !important;
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
        }
      }
    `;
    root.append(style);
  }