  function addStyles(root = document.documentElement) {
    if (root.querySelector("style[data-touch-image-translate]")) return;
    const style = document.createElement("style");
    style.dataset.touchImageTranslate = "";
    style.textContent = `${COMMON_STYLES}
      @keyframes touch-image-translate-breathe {
        from { opacity: 0.44; transform: scale(0.7); }
        to { opacity: 0.92; transform: scale(1.15); }
      }
      @keyframes touch-image-translate-ring {
        from { opacity: 0.24; }
        to { opacity: 0.56; }
      }
      @keyframes touch-image-translate-viewer-in {
        from { opacity: 0; transform: scale(0.985); }
        to { opacity: 1; transform: scale(1); }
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
        width: 36px !important;
        height: 36px !important;
        margin: 0 !important;
        padding: 0 !important;
        border: 1px solid rgba(255, 255, 255, 0.24) !important;
        border-radius: 50% !important;
        box-sizing: border-box !important;
        background: linear-gradient(155deg, rgba(46, 48, 60, 0.62) 0%, rgba(18, 20, 28, 0.72) 100%) !important;
        color: #f8f9fb !important;
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.34) !important;
        -webkit-backdrop-filter: blur(20px) saturate(200%) !important;
        backdrop-filter: blur(20px) saturate(200%) !important;
        cursor: pointer !important;
        pointer-events: auto !important;
        touch-action: manipulation !important;
        transition: opacity 150ms ease-out, transform 120ms ease-out, background 150ms ease-out, border-color 150ms ease-out, box-shadow 150ms ease-out !important;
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
        opacity: 0.96 !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="gesture"]::before {
        content: "" !important;
        position: absolute !important;
        inset: 2px !important;
        border-radius: 50% !important;
        background: conic-gradient(
          #ffffff 0 var(--touch-image-translate-progress),
          rgba(255, 255, 255, 0.18) var(--touch-image-translate-progress) 1turn
        ) !important;
        -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px)) !important;
        mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px)) !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="gesture"][data-ready="true"] {
        background: linear-gradient(155deg, rgba(255, 42, 85, 0.92) 0%, rgba(217, 15, 58, 0.95) 100%) !important;
        border-color: rgba(255, 255, 255, 0.7) !important;
        box-shadow: 0 8px 24px rgba(255, 0, 51, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.42) !important;
        transform: scale(1.08) !important;
        opacity: 1 !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="gesture"][data-action="cancel"][data-ready="true"] {
        background: linear-gradient(155deg, rgba(220, 78, 68, 0.94) 0%, rgba(180, 48, 40, 0.96) 100%) !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="loading"] > svg,
      .${IMAGE_BUTTON_CLASS}[data-state="error"] > svg {
        display: none !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="done"] {
        background: linear-gradient(155deg, rgba(46, 48, 60, 0.66) 0%, rgba(18, 20, 28, 0.76) 100%) !important;
        border-color: rgba(245, 158, 11, 0.78) !important;
        box-shadow: 0 0 0 1px rgba(245, 158, 11, 0.34), 0 8px 22px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.28) !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="loading"]::before {
        content: "" !important;
        position: absolute !important;
        inset: 0 !important;
        margin: auto !important;
        width: 6px !important;
        height: 6px !important;
        border-radius: 50% !important;
        background: #ff2a55 !important;
        transform-origin: center !important;
        animation: touch-image-translate-breathe 760ms ease-in-out infinite alternate !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="loading"]::after {
        content: "" !important;
        position: absolute !important;
        inset: 0 !important;
        margin: auto !important;
        width: 18px !important;
        height: 18px !important;
        border: 1.5px solid rgba(255, 255, 255, 0.88) !important;
        border-radius: 50% !important;
        box-sizing: border-box !important;
        animation: touch-image-translate-ring 760ms ease-in-out infinite alternate !important;
      }
      .${IMAGE_BUTTON_CLASS}[data-state="error"] {
        background: linear-gradient(155deg, rgba(214, 72, 64, 0.86) 0%, rgba(168, 42, 36, 0.92) 100%) !important;
        border-color: rgba(255, 255, 255, 0.38) !important;
        box-shadow: 0 8px 22px rgba(180, 40, 35, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.3) !important;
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
        background: radial-gradient(ellipse at 50% 42%, rgba(22, 24, 34, 0.44) 0%, rgba(10, 11, 18, 0.72) 100%) !important;
        -webkit-backdrop-filter: blur(30px) saturate(175%) !important;
        backdrop-filter: blur(30px) saturate(175%) !important;
        color: #f5f5f7 !important;
        font: 14px/1.48 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "PingFang SC", sans-serif !important;
        overflow: hidden !important;
        display: block !important;
        z-index: 2147483647 !important;
        user-select: none !important;
        -webkit-user-select: none !important;
        -webkit-font-smoothing: antialiased !important;
        animation: touch-image-translate-viewer-in 180ms cubic-bezier(0.22, 1, 0.36, 1) both !important;
      }
      .${IMAGE_VIEWER_CLASS}:not([open]) {
        display: none !important;
      }
      .${IMAGE_VIEWER_CLASS}::backdrop {
        background: rgba(6, 8, 14, 0.34) !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} {
        position: absolute !important;
        top: 0 !important;
        left: 0 !important;
        right: 0 !important;
        z-index: 4 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 10px !important;
        padding: max(12px, env(safe-area-inset-top, 12px)) 14px 10px !important;
        background: transparent !important;
        border: 0 !important;
        pointer-events: none !important;
      }
      .${SCRIPT_PREFIX}__viewer-status,
      .${SCRIPT_PREFIX}__viewer-pill-group,
      .${IMAGE_VIEWER_BAR_CLASS} button[data-action="close"] {
        pointer-events: auto !important;
        background: linear-gradient(160deg, rgba(44, 46, 58, 0.56) 0%, rgba(20, 22, 30, 0.66) 100%) !important;
        -webkit-backdrop-filter: blur(26px) saturate(200%) !important;
        backdrop-filter: blur(26px) saturate(200%) !important;
        border: 1px solid rgba(255, 255, 255, 0.2) !important;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.28) !important;
      }
      .${SCRIPT_PREFIX}__viewer-status {
        display: inline-flex !important;
        align-items: center !important;
        gap: 8px !important;
        min-width: 0 !important;
        min-height: 36px !important;
        box-sizing: border-box !important;
        padding: 0 13px !important;
        border-radius: 999px !important;
      }
      .${SCRIPT_PREFIX}__viewer-status > [data-viewer-counter] {
        min-width: 0 !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        white-space: nowrap !important;
        font: 600 12.5px/1.2 -apple-system, BlinkMacSystemFont, sans-serif !important;
        font-variant-numeric: tabular-nums !important;
        color: #f8f9fb !important;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.28) !important;
      }
      .${SCRIPT_PREFIX}__viewer-actions {
        display: flex !important;
        align-items: center !important;
        flex-shrink: 0 !important;
        gap: 8px !important;
        pointer-events: none !important;
      }
      .${SCRIPT_PREFIX}__viewer-pill-group {
        display: inline-flex !important;
        align-items: center !important;
        gap: 2px !important;
        padding: 3px !important;
        border-radius: 999px !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} button,
      .${IMAGE_VIEWER_SHEET_CLASS} button {
        -webkit-appearance: none !important;
        appearance: none !important;
        min-height: 32px !important;
        padding: 0 12px !important;
        border: 1px solid rgba(255, 255, 255, 0.14) !important;
        border-radius: 999px !important;
        background: rgba(255, 255, 255, 0.08) !important;
        color: #f5f5f7 !important;
        font: 500 12px/1 -apple-system, BlinkMacSystemFont, sans-serif !important;
        white-space: nowrap !important;
        cursor: pointer !important;
        pointer-events: auto !important;
        touch-action: manipulation !important;
        transition: background 140ms ease, border-color 140ms ease, transform 100ms ease-out, box-shadow 140ms ease !important;
      }
      .${SCRIPT_PREFIX}__viewer-pill-group button {
        min-height: 30px !important;
        padding: 0 11px !important;
        border-color: transparent !important;
        background: transparent !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} button:active,
      .${IMAGE_VIEWER_SHEET_CLASS} button:active {
        transform: scale(0.95) !important;
      }
      @media (pointer: coarse) {
        .${IMAGE_VIEWER_BAR_CLASS} button,
        .${IMAGE_VIEWER_SHEET_CLASS} button {
          min-height: 38px !important;
        }
        .${SCRIPT_PREFIX}__viewer-pill-group button {
          min-height: 34px !important;
        }
        .${SCRIPT_PREFIX}__viewer-status {
          min-height: 40px !important;
        }
      }
      .${IMAGE_VIEWER_BAR_CLASS} button:hover,
      .${IMAGE_VIEWER_SHEET_CLASS} button:hover {
        background: rgba(255, 255, 255, 0.16) !important;
        border-color: rgba(255, 255, 255, 0.24) !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} button[aria-pressed="true"],
      .${IMAGE_VIEWER_SHEET_CLASS} button[aria-pressed="true"] {
        background: rgba(255, 255, 255, 0.22) !important;
        border-color: rgba(255, 255, 255, 0.28) !important;
        color: #ffffff !important;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24) !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} button[data-action="clear"] {
        color: #ffb4ab !important;
      }
      .${IMAGE_VIEWER_BAR_CLASS} button[data-action="close"] {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        width: 38px !important;
        min-width: 38px !important;
        height: 38px !important;
        min-height: 38px !important;
        padding: 0 !important;
        border-radius: 999px !important;
        font-size: 13.5px !important;
        font-weight: 600 !important;
        color: #ffffff !important;
      }
      @media (pointer: coarse) {
        .${IMAGE_VIEWER_BAR_CLASS} button[data-action="close"] {
          width: 42px !important;
          min-width: 42px !important;
          height: 42px !important;
          min-height: 42px !important;
        }
      }
      @media (max-width: 420px) {
        .${IMAGE_VIEWER_BAR_CLASS} {
          gap: 6px !important;
          padding-inline: 10px !important;
        }
        .${SCRIPT_PREFIX}__viewer-status {
          padding: 0 10px !important;
          gap: 6px !important;
        }
        .${SCRIPT_PREFIX}__viewer-actions {
          gap: 6px !important;
        }
        .${SCRIPT_PREFIX}__viewer-pill-group button {
          padding: 0 9px !important;
          font-size: 11.5px !important;
        }
      }
      .${IMAGE_VIEWER_BAR_CLASS} button[hidden],
      .${IMAGE_VIEWER_SHEET_CLASS} [hidden] {
        display: none !important;
      }
      .${IMAGE_VIEWER_STAGE_CLASS} {
        position: absolute !important;
        inset: 0 !important;
        z-index: 1 !important;
        box-sizing: border-box !important;
        padding: max(68px, calc(env(safe-area-inset-top, 12px) + 56px)) 16px max(188px, calc(env(safe-area-inset-bottom, 14px) + 174px)) !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        overflow: hidden !important;
        touch-action: none !important;
      }
      .${IMAGE_VIEWER_CLASS}[data-zoomed="true"] .${IMAGE_VIEWER_STAGE_CLASS} {
        cursor: grab !important;
      }
      .${IMAGE_VIEWER_CLASS}[data-zoomed="true"] .${IMAGE_VIEWER_STAGE_CLASS}[data-dragging="true"] {
        cursor: grabbing !important;
      }
      .${IMAGE_VIEWER_CANVAS_CLASS} {
        position: relative !important;
        display: inline-block !important;
        max-width: 100% !important;
        max-height: 100% !important;
        transform-origin: center center !important;
      }
      .${IMAGE_VIEWER_IMG_CLASS} {
        display: block !important;
        max-width: min(94vw, 1080px) !important;
        max-height: min(68dvh, calc(100dvh - 256px)) !important;
        width: auto !important;
        height: auto !important;
        object-fit: contain !important;
        border-radius: 12px !important;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.1) !important;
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
      .${IMAGE_REGION_CLASS} rect,
      .${IMAGE_REGION_CLASS} text {
        transition: opacity 150ms ease, fill 150ms ease, stroke 150ms ease, fill-opacity 150ms ease, stroke-opacity 150ms ease !important;
      }
      .${IMAGE_VIEWER_SHEET_CLASS} {
        position: absolute !important;
        left: 50% !important;
        transform: translateX(-50%) !important;
        bottom: max(12px, env(safe-area-inset-bottom, 12px)) !important;
        z-index: 4 !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 9px !important;
        width: min(680px, calc(100vw - 20px)) !important;
        max-height: 44dvh !important;
        box-sizing: border-box !important;
        padding: 9px 14px 14px !important;
        background: linear-gradient(165deg, rgba(42, 45, 58, 0.58) 0%, rgba(18, 20, 28, 0.7) 100%) !important;
        border: 1px solid rgba(255, 255, 255, 0.2) !important;
        border-radius: 24px !important;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.52), 0 4px 16px rgba(0, 0, 0, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.3), inset 0 -1px 0 rgba(255, 255, 255, 0.05) !important;
        -webkit-backdrop-filter: blur(36px) saturate(200%) !important;
        backdrop-filter: blur(36px) saturate(200%) !important;
        user-select: text !important;
        -webkit-user-select: text !important;
      }
      @media (min-width: 720px) {
        .${IMAGE_VIEWER_SHEET_CLASS} {
          padding: 10px 16px 15px !important;
        }
      }
      .${SCRIPT_PREFIX}__sheet-handle {
        width: 32px !important;
        height: 3.5px !important;
        margin: 0 auto 1px !important;
        border-radius: 999px !important;
        background: rgba(255, 255, 255, 0.28) !important;
        flex-shrink: 0 !important;
      }
      .${IMAGE_VIEWER_CLASS}[data-expanded="true"] .${IMAGE_VIEWER_SHEET_CLASS} {
        max-height: 66dvh !important;
      }
      .${IMAGE_VIEWER_SHEET_CLASS} > [data-sheet-header]:not([hidden]) {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 8px !important;
      }
      .${SCRIPT_PREFIX}__viewer-stepper,
      .${SCRIPT_PREFIX}__viewer-sheet-actions {
        display: flex !important;
        align-items: center !important;
        gap: 6px !important;
      }
      .${SCRIPT_PREFIX}__viewer-stepper {
        padding: 2px !important;
        border-radius: 999px !important;
        background: rgba(255, 255, 255, 0.06) !important;
        border: 1px solid rgba(255, 255, 255, 0.1) !important;
        gap: 2px !important;
      }
      .${SCRIPT_PREFIX}__viewer-stepper button {
        min-height: 28px !important;
        padding: 0 11px !important;
        border-color: transparent !important;
        background: transparent !important;
      }
      @media (pointer: coarse) {
        .${SCRIPT_PREFIX}__viewer-stepper button {
          min-height: 34px !important;
        }
      }
      .${IMAGE_VIEWER_ACTIVE_CLASS} {
        display: flex !important;
        align-items: flex-start !important;
        gap: 11px !important;
        padding: 11px 13px !important;
        border-radius: 16px !important;
        background: rgba(255, 255, 255, 0.075) !important;
        border: 1px solid rgba(255, 255, 255, 0.14) !important;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
        max-height: 20dvh !important;
        overflow-y: auto !important;
      }
      .${IMAGE_VIEWER_ACTIVE_CLASS}[data-active="true"] {
        border-color: rgba(245, 158, 11, 0.42) !important;
      }
      .${IMAGE_VIEWER_ACTIVE_CLASS} > .${IMAGE_BADGE_CLASS} {
        background: #f59e0b !important;
        color: #111216 !important;
        box-shadow: 0 2px 10px rgba(245, 158, 11, 0.4) !important;
      }
      .${SCRIPT_PREFIX}__copy-btn {
        flex: 0 0 auto !important;
        min-height: 28px !important;
        padding: 0 11px !important;
        border-radius: 999px !important;
        font-size: 11.5px !important;
        align-self: flex-start !important;
        background: rgba(255, 255, 255, 0.1) !important;
        border-color: rgba(255, 255, 255, 0.16) !important;
      }
      .${SCRIPT_PREFIX}__copy-btn[data-copied="true"] {
        background: rgba(245, 158, 11, 0.24) !important;
        border-color: rgba(251, 191, 36, 0.56) !important;
        color: #fde68a !important;
      }
      .${IMAGE_VIEWER_LIST_CLASS} {
        display: flex !important;
        flex-direction: column !important;
        gap: 6px !important;
        overflow-y: auto !important;
        max-height: 36dvh !important;
        padding-top: 8px !important;
        border-top: 1px solid rgba(255, 255, 255, 0.1) !important;
        scrollbar-width: thin !important;
        scrollbar-color: rgba(255, 255, 255, 0.24) transparent !important;
      }
      .${IMAGE_ITEM_CLASS} {
        display: flex !important;
        align-items: baseline !important;
        gap: 10px !important;
        padding: 9px 11px !important;
        border-radius: 14px !important;
        background: rgba(255, 255, 255, 0.045) !important;
        border: 1px solid rgba(255, 255, 255, 0.08) !important;
        cursor: pointer !important;
        transition: background 140ms ease, border-color 140ms ease !important;
      }
      .${IMAGE_ITEM_CLASS}:hover {
        background: rgba(255, 255, 255, 0.1) !important;
        border-color: rgba(255, 255, 255, 0.16) !important;
      }
      .${IMAGE_ITEM_CLASS}[data-active="true"] {
        background: rgba(245, 158, 11, 0.16) !important;
        border-color: rgba(245, 158, 11, 0.42) !important;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12) !important;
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
        background: rgba(255, 255, 255, 0.16) !important;
        color: #f8f9fb !important;
        font: 700 11.5px/1 -apple-system, BlinkMacSystemFont, sans-serif !important;
        font-variant-numeric: tabular-nums !important;
        flex-shrink: 0 !important;
      }
      .${IMAGE_ITEM_CLASS}[data-active="true"] > .${IMAGE_BADGE_CLASS} {
        background: #f59e0b !important;
        color: #111216 !important;
      }
      .${IMAGE_VIEWER_ACTIVE_CLASS} > div,
      .${IMAGE_ITEM_CLASS} > div {
        flex: 1 1 auto !important;
        min-width: 0 !important;
      }
      .${IMAGE_SOURCE_CLASS} {
        display: none !important;
        margin-bottom: 4px !important;
        color: rgba(245, 245, 247, 0.72) !important;
        font: 12px/1.4 -apple-system, BlinkMacSystemFont, sans-serif !important;
        letter-spacing: 0.01em !important;
        overflow-wrap: anywhere !important;
      }
      .${IMAGE_VIEWER_CLASS}[data-show-source="true"] .${IMAGE_SOURCE_CLASS}:not([hidden]) {
        display: block !important;
      }
      .${IMAGE_TEXT_CLASS} {
        flex: 1 1 auto !important;
        min-width: 0 !important;
        overflow-wrap: anywhere !important;
        color: #f8f9fb !important;
        font: 450 14.5px/1.55 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "PingFang SC", sans-serif !important;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.28) !important;
      }
      @media (prefers-reduced-motion: reduce) {
        .${IMAGE_VIEWER_CLASS},
        .${IMAGE_BUTTON_CLASS},
        .${IMAGE_VIEWER_BAR_CLASS} button,
        .${IMAGE_VIEWER_SHEET_CLASS} button,
        .${IMAGE_ITEM_CLASS},
        .${IMAGE_REGION_CLASS} rect,
        .${IMAGE_REGION_CLASS} text {
          animation: none !important;
          transition: none !important;
        }
        .${IMAGE_BUTTON_CLASS}[data-state="loading"]::before,
        .${IMAGE_BUTTON_CLASS}[data-state="loading"]::after { animation: none !important; }
      }
      @media (prefers-reduced-transparency: reduce) {
        .${IMAGE_BUTTON_CLASS},
        .${IMAGE_BUTTON_CLASS}[data-state="done"],
        .${IMAGE_VIEWER_CLASS},
        .${SCRIPT_PREFIX}__viewer-status,
        .${SCRIPT_PREFIX}__viewer-pill-group,
        .${IMAGE_VIEWER_BAR_CLASS} button[data-action="close"],
        .${IMAGE_VIEWER_SHEET_CLASS} {
          background: rgb(20, 20, 26) !important;
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
        }
      }
      @media (prefers-contrast: more) {
        .${IMAGE_BUTTON_CLASS},
        .${SCRIPT_PREFIX}__viewer-status,
        .${SCRIPT_PREFIX}__viewer-pill-group,
        .${IMAGE_VIEWER_BAR_CLASS} button[data-action="close"],
        .${IMAGE_VIEWER_SHEET_CLASS} {
          background: rgba(14, 14, 20, 0.92) !important;
          border-color: rgba(255, 255, 255, 0.38) !important;
        }
        .${IMAGE_VIEWER_ACTIVE_CLASS},
        .${IMAGE_ITEM_CLASS} {
          border-color: rgba(255, 255, 255, 0.32) !important;
        }
      }
    `;
    root.append(style);
  }