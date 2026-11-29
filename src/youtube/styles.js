  function addStyles() {
    if (document.querySelector(`style[data-${SCRIPT_PREFIX}]`)) return;
    const style = document.createElement("style");
    style.setAttribute(`data-${SCRIPT_PREFIX}`, "");
    style.textContent = `${COMMON_STYLES}
      .${SCRIPT_PREFIX}__host { position:absolute !important; inset:0 !important; z-index:65 !important; pointer-events:none !important; font:13px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang TC","PingFang SC",sans-serif !important; color:#f3f3f5 !important; text-align:start !important; -webkit-font-smoothing:antialiased !important; }
      .${SCRIPT_PREFIX}__host [hidden] { display:none !important; }
      .${SCRIPT_PREFIX}__toolbar { position:absolute !important; bottom:12px !important; right:12px !important; left:12px !important; display:flex !important; align-items:center !important; justify-content:flex-end !important; flex-wrap:wrap !important; gap:6px !important; pointer-events:none !important; transition:opacity 180ms ease-out !important; }
      .${SCRIPT_PREFIX}__host[data-mode="shorts"] .${SCRIPT_PREFIX}__toolbar { top:12px !important; bottom:auto !important; }
      .ytp-autohide .${SCRIPT_PREFIX}__host[data-idle=true] .${SCRIPT_PREFIX}__toolbar, .${SCRIPT_PREFIX}__host[data-autohide=true][data-idle=true] .${SCRIPT_PREFIX}__toolbar { opacity:0 !important; }
      .ytp-autohide .${SCRIPT_PREFIX}__host[data-idle=true] .${SCRIPT_PREFIX}__toolbar *, .${SCRIPT_PREFIX}__host[data-autohide=true][data-idle=true] .${SCRIPT_PREFIX}__toolbar * { pointer-events:none !important; }
      .${SCRIPT_PREFIX}__trigger { position:relative !important; display:inline-flex !important; align-items:center !important; justify-content:center !important; vertical-align:top !important; appearance:none !important; box-sizing:border-box !important; min-width:44px !important; min-height:44px !important; margin:0 !important; padding:8px !important; border:1px solid rgba(255,255,255,0.16) !important; border-radius:10px !important; background:rgba(18,18,22,0.68) !important; -webkit-backdrop-filter:blur(16px) saturate(180%) !important; backdrop-filter:blur(16px) saturate(180%) !important; color:#fff !important; cursor:pointer !important; pointer-events:auto !important; touch-action:manipulation !important; }
      .${SCRIPT_PREFIX}__trigger > svg { width:22px !important; height:22px !important; display:block !important; pointer-events:none !important; transition:opacity 150ms ease !important; }
      .${SCRIPT_PREFIX}__trigger[data-docked=control] { width:48px !important; min-width:48px !important; height:100% !important; min-height:44px !important; padding:0 !important; border:0 !important; border-radius:0 !important; background:transparent !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important; }
      .${SCRIPT_PREFIX}__trigger[data-docked=control] > svg { width:100% !important; height:100% !important; }
      .${SCRIPT_PREFIX}__trigger[data-active=false] > svg { opacity:0.58 !important; }
      .${SCRIPT_PREFIX}__trigger[data-active=true]::after { content:"" !important; position:absolute !important; bottom:6px !important; left:24% !important; right:24% !important; height:3px !important; background:#ff0033 !important; border-radius:2px !important; pointer-events:none !important; }
      .${SCRIPT_PREFIX}__trigger[aria-expanded=true]::after { content:"" !important; position:absolute !important; bottom:6px !important; left:26% !important; right:26% !important; height:3px !important; background:#f1f1f1 !important; border-radius:2px !important; pointer-events:none !important; }
      .${SCRIPT_PREFIX}__trigger:focus-visible, .${SCRIPT_PREFIX}__preferences button:focus-visible, .${SCRIPT_PREFIX}__preferences input:focus-visible, .${SCRIPT_PREFIX}__status-btn:focus-visible { outline:2px solid rgba(255,255,255,0.45) !important; outline-offset:2px !important; }
      .${SCRIPT_PREFIX}__popover-open .ytp-chrome-bottom, .${SCRIPT_PREFIX}__popover-open .ytp-gradient-bottom { opacity:1 !important; display:block !important; }

      /* Popover Panel (Frosted Glass Obsidian Dark) */
      .${SCRIPT_PREFIX}__preferences { position:absolute !important; bottom:var(--pref-offset,62px) !important; right:var(--pref-right,12px) !important; width:min(352px, calc(100% - 20px)) !important; max-height:calc(100% - var(--pref-offset,62px) - 10px) !important; display:flex !important; flex-direction:column !important; box-sizing:border-box !important; background:rgba(18,18,22,0.74) !important; border:1px solid rgba(255,255,255,0.16) !important; border-radius:14px !important; box-shadow:0 20px 56px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.1), 0 0 0 1px rgba(0,0,0,0.4) !important; -webkit-backdrop-filter:blur(24px) saturate(180%) !important; backdrop-filter:blur(24px) saturate(180%) !important; color:#f3f3f5 !important; overflow:hidden !important; pointer-events:auto !important; z-index:2002 !important; user-select:none !important; animation:${SCRIPT_PREFIX}-dialog-in 160ms cubic-bezier(0.22,1,0.36,1) both !important; }
      .${SCRIPT_PREFIX}__host[data-mode="shorts"] .${SCRIPT_PREFIX}__preferences { top:62px !important; bottom:auto !important; max-height:calc(100% - 76px) !important; }
      .${SCRIPT_PREFIX}__popover-header { display:flex !important; flex-direction:column !important; gap:9px !important; padding:11px 14px 9px !important; border-bottom:1px solid rgba(255,255,255,0.06) !important; background:linear-gradient(180deg, rgba(255,255,255,0.035) 0%, transparent 100%) !important; flex-shrink:0 !important; }
      .${SCRIPT_PREFIX}__brand-row { display:flex !important; align-items:center !important; justify-content:space-between !important; gap:8px !important; }
      .${SCRIPT_PREFIX}__brand-left { display:inline-flex !important; align-items:center !important; gap:7px !important; font:600 13.5px/1.2 -apple-system,BlinkMacSystemFont,sans-serif !important; letter-spacing:0.02em !important; color:#ffffff !important; }
      .${SCRIPT_PREFIX}__brand-left > svg { width:18px !important; height:18px !important; flex-shrink:0 !important; }
      .${SCRIPT_PREFIX}__popover-body { padding:10px 14px 14px !important; overflow-y:auto !important; scrollbar-width:thin !important; scrollbar-color:rgba(255,255,255,0.22) transparent !important; }
      .${SCRIPT_PREFIX}__pane { display:flex !important; flex-direction:column !important; gap:10px !important; }
      .${SCRIPT_PREFIX}__api-form { display:flex !important; flex-direction:column !important; gap:10px !important; margin:0 !important; }
      .${SCRIPT_PREFIX}__api-form input:not([type="checkbox"]):not([type="range"]) { -webkit-appearance:none !important; appearance:none !important; width:100% !important; min-height:34px !important; padding:6px 10px !important; border:1px solid rgba(255,255,255,0.12) !important; border-radius:8px !important; box-sizing:border-box !important; background:rgba(10,10,14,0.65) !important; color:#f3f3f5 !important; font:13px/1.25 -apple-system,BlinkMacSystemFont,sans-serif !important; outline:none !important; }
      .${SCRIPT_PREFIX}__api-form input:not([type="checkbox"]):focus { border-color:rgba(255,255,255,0.38) !important; background:rgba(10,10,14,0.88) !important; }
      .${SCRIPT_PREFIX}__api-form [data-error] { margin:0 !important; padding:7px 10px !important; border-radius:8px !important; background:rgba(255,59,48,0.14) !important; border:1px solid rgba(255,105,97,0.3) !important; color:#ffb4ab !important; font:12px/1.35 -apple-system,BlinkMacSystemFont,sans-serif !important; }
      .${SCRIPT_PREFIX}__slider-row { display:flex !important; flex-direction:column !important; gap:4px !important; margin:0 !important; }
      .${SCRIPT_PREFIX}__row-header { display:flex !important; align-items:center !important; justify-content:space-between !important; gap:8px !important; }
      .${SCRIPT_PREFIX}__value-badge { -webkit-appearance:none !important; appearance:none !important; font:500 11.5px/1.3 -apple-system,BlinkMacSystemFont,sans-serif !important; font-variant-numeric:tabular-nums !important; color:#e4e4e8 !important; background:rgba(255,255,255,0.09) !important; border:1px solid rgba(255,255,255,0.08) !important; padding:1px 8px !important; border-radius:999px !important; cursor:pointer !important; touch-action:manipulation !important; transition:background 120ms ease, color 120ms ease !important; }
      .${SCRIPT_PREFIX}__value-badge:hover { background:rgba(255,255,255,0.18) !important; color:#ffffff !important; }
      .${SCRIPT_PREFIX}__slider { -webkit-appearance:none !important; appearance:none !important; width:100% !important; height:5px !important; border-radius:999px !important; background:rgba(255,255,255,0.18) !important; outline:none !important; margin:6px 0 4px !important; cursor:pointer !important; }
      .${SCRIPT_PREFIX}__slider::-webkit-slider-thumb { -webkit-appearance:none !important; appearance:none !important; width:15px !important; height:15px !important; border-radius:50% !important; background:#ffffff !important; box-shadow:0 1px 5px rgba(0,0,0,0.55) !important; cursor:pointer !important; transition:transform 120ms ease !important; }
      .${SCRIPT_PREFIX}__slider::-webkit-slider-thumb:hover { transform:scale(1.12) !important; }

      /* Centered Subtitle Layer (Status Pill above + frosted smoked-glass Captions below) */
      .${SCRIPT_PREFIX}__subtitle-layer { position:absolute !important; left:6% !important; right:6% !important; bottom:max(calc(var(--subtitle-bottom,0%) + 8px),var(--subtitle-controls-bottom,0px)) !important; z-index:66 !important; display:flex !important; flex-direction:column !important; align-items:center !important; pointer-events:none !important; }
      .${SCRIPT_PREFIX}__status-pill { pointer-events:auto !important; margin-bottom:8px !important; padding:6px 12px !important; border-radius:10px !important; background:rgba(18,18,22,0.7) !important; border:1px solid rgba(255,255,255,0.16) !important; box-shadow:0 8px 24px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.09) !important; -webkit-backdrop-filter:blur(18px) saturate(180%) !important; backdrop-filter:blur(18px) saturate(180%) !important; color:#f3f3f5 !important; font:500 12.5px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang TC","PingFang SC",sans-serif !important; font-variant-numeric:tabular-nums !important; display:inline-flex !important; align-items:center !important; gap:9px !important; max-width:min(92%, 560px) !important; }
      .${SCRIPT_PREFIX}__status-dot { width:7px !important; height:7px !important; border-radius:50% !important; background:#ff2a55 !important; flex-shrink:0 !important; }
      .${SCRIPT_PREFIX}__status { min-width:0 !important; white-space:pre-wrap !important; overflow-wrap:anywhere !important; }
      .${SCRIPT_PREFIX}__status[data-error=true] { color:#ffb4ab !important; max-height:110px !important; overflow:auto !important; }
      .${SCRIPT_PREFIX}__status-btn { -webkit-appearance:none !important; appearance:none !important; border:1px solid rgba(255,255,255,0.14) !important; background:rgba(255,255,255,0.1) !important; color:#ffffff !important; font:500 11.5px/1.2 -apple-system,BlinkMacSystemFont,sans-serif !important; padding:4px 10px !important; min-height:26px !important; border-radius:6px !important; cursor:pointer !important; flex-shrink:0 !important; touch-action:manipulation !important; transition:background 140ms ease, border-color 140ms ease !important; }
      .${SCRIPT_PREFIX}__status-btn:hover { background:rgba(255,255,255,0.2) !important; border-color:rgba(255,255,255,0.28) !important; }

      .${SCRIPT_PREFIX}__captions { max-width:min(86%, 980px) !important; width:fit-content !important; box-sizing:border-box !important; margin:0 auto !important; padding:6px 14px !important; border-radius:8px !important; background:rgba(10,10,14,var(--subtitle-backdrop-alpha,0.42)) !important; border:1px solid rgba(255,255,255,calc(var(--subtitle-backdrop-alpha,0.42) * 0.22)) !important; box-shadow:0 4px 18px rgba(0,0,0,calc(var(--subtitle-backdrop-alpha,0.42) * 0.55)), inset 0 1px 0 rgba(255,255,255,calc(var(--subtitle-backdrop-alpha,0.42) * 0.22)) !important; -webkit-backdrop-filter:blur(16px) saturate(175%) !important; backdrop-filter:blur(16px) saturate(175%) !important; display:flex !important; flex-direction:column !important; align-items:center !important; gap:3px !important; text-align:center !important; text-wrap:balance !important; font:500 var(--subtitle-size,22px)/1.38 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang TC","PingFang SC",sans-serif !important; white-space:pre-line !important; overflow-wrap:anywhere !important; transition:background 150ms ease, box-shadow 150ms ease !important; }
      .${SCRIPT_PREFIX}__captions[data-with-backdrop="false"] { background:transparent !important; border-color:transparent !important; box-shadow:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important; }
      .${SCRIPT_PREFIX}__captions > div { max-width:100% !important; box-sizing:border-box !important; margin:0 !important; padding:0 !important; background:transparent !important; color:rgba(255,255,255,0.84) !important; font-weight:400 !important; font-size:0.86em !important; text-shadow:0 1px 2px rgba(0,0,0,0.92), 0 0 2px rgba(0,0,0,0.8) !important; }
      .${SCRIPT_PREFIX}__host[data-paused=true] .${SCRIPT_PREFIX}__captions, .${SCRIPT_PREFIX}__host[data-paused=true] .${SCRIPT_PREFIX}__captions > div { pointer-events:auto !important; -webkit-user-select:text !important; user-select:text !important; cursor:text !important; }
      .${SCRIPT_PREFIX}__captions > div:empty:not([data-pending=true]) { display:none !important; }
      .${SCRIPT_PREFIX}__captions > .${SCRIPT_PREFIX}__translation { color:#ffedab !important; font-weight:500 !important; letter-spacing:0.01em !important; font-size:1em !important; min-height:1.35em !important; text-shadow:0 1px 3px rgba(0,0,0,0.94), 0 0 2px rgba(0,0,0,0.85) !important; }
      .${SCRIPT_PREFIX}__captions > .${SCRIPT_PREFIX}__translation[data-pending=true]::after { content:"…" !important; opacity:0.55 !important; }
      .${SCRIPT_PREFIX}__captions > .${SCRIPT_PREFIX}__translation[data-resolved=true] { animation:${SCRIPT_PREFIX}-fade-in 160ms ease-out !important; }
      @keyframes ${SCRIPT_PREFIX}-fade-in { from { opacity:0.55; } to { opacity:1; } }
      .${SCRIPT_PREFIX}__active .ytp-caption-window-container,
      .${SCRIPT_PREFIX}__active .ytm-caption-window-container,
      .${SCRIPT_PREFIX}__active .captions-text { visibility:hidden !important; }
      @media (prefers-reduced-motion: reduce) {
        .${SCRIPT_PREFIX}__preferences { animation:none !important; }
        .${SCRIPT_PREFIX}__captions { transition:none !important; }
        .${SCRIPT_PREFIX}__captions > .${SCRIPT_PREFIX}__translation[data-resolved=true] { animation:none !important; }
      }
      @media (prefers-reduced-transparency: reduce) {
        .${SCRIPT_PREFIX}__trigger:not([data-docked=control]),
        .${SCRIPT_PREFIX}__preferences,
        .${SCRIPT_PREFIX}__status-pill {
          background:rgb(18,18,22) !important;
          -webkit-backdrop-filter:none !important;
          backdrop-filter:none !important;
        }
        .${SCRIPT_PREFIX}__captions:not([data-with-backdrop="false"]) {
          -webkit-backdrop-filter:none !important;
          backdrop-filter:none !important;
        }
      }
    `;
    document.documentElement.append(style);
  }