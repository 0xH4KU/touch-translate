  let toastTimer;
  let dialogRetryElements = [];

  function createSvgNode(tag, attrs = {}) {
    const node =
      typeof document.createElementNS === "function"
        ? document.createElementNS("http://www.w3.org/2000/svg", tag)
        : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute?.(k, String(v));
    }
    return node;
  }

  function createSuiteBrandSvg() {
    const svg = createSvgNode("svg", {
      "aria-hidden": "true",
      focusable: "false",
      viewBox: "0 0 24 24",
      width: "18",
      height: "18",
    });
    const rect = createSvgNode("rect", {
      x: "2.5",
      y: "3.5",
      width: "19",
      height: "17",
      rx: "4.5",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.8",
    });
    const p1 = createSvgNode("path", {
      d: "M6.5 9.2h5.2M9.1 7.6v1.6c0 1.9-1.1 3.5-2.6 4.4M7.7 11.4c.6.9 1.4 1.6 2.5 2.1",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.6",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });
    const p2 = createSvgNode("path", {
      d: "M13.3 16.2l2.1-5.6 2.1 5.6M14 14.4h2.8",
      fill: "none",
      stroke: "#ff2a55",
      "stroke-width": "1.7",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });
    svg.append?.(rect, p1, p2);
    return svg;
  }

  function createSegmentedSelect(name, options, initialValue, { id, onChange } = {}) {
    const wrap = document.createElement("div");
    wrap.className = `${SCRIPT_PREFIX}__seg-wrap`;

    const select = document.createElement("select");
    select.className = `${SCRIPT_PREFIX}__sr-select`;
    if (id) select.id = id;
    select.name = name;
    for (const [value, label] of options) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      select.append(option);
    }
    select.value = initialValue;

    const group = document.createElement("div");
    group.className = `${SCRIPT_PREFIX}__segmented`;
    group.setAttribute("role", "group");
    group.style.setProperty("--seg-cols", String(options.length));

    const buttons = new Map();
    const syncButtons = () => {
      const currentVal = select.value;
      for (const [val, btn] of buttons.entries()) {
        const active = val === currentVal;
        btn.setAttribute("aria-pressed", String(active));
        btn.classList?.toggle?.(`${SCRIPT_PREFIX}__active`, active);
      }
    };

    for (const [value, label] of options) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `${SCRIPT_PREFIX}__seg-btn`;
      btn.dataset.value = value;
      btn.textContent = label;
      btn.addEventListener("click", () => {
        if (select.value !== value) {
          select.value = value;
          syncButtons();
          select.dispatchEvent(new Event("change", { bubbles: true }));
          onChange?.(value);
        }
      });
      buttons.set(value, btn);
      group.append(btn);
    }

    select.addEventListener("change", () => {
      syncButtons();
      onChange?.(select.value);
    });
    syncButtons();
    wrap.append(select, group);
    return { wrap, select, group, syncButtons };
  }

  function createSwitchRow(labelText, name, checked, { hint = "", id, onChange } = {}) {
    const row = document.createElement("label");
    row.className = `${SCRIPT_PREFIX}__switch-row`;
    if (id) row.htmlFor = id;

    const textCol = document.createElement("span");
    textCol.className = `${SCRIPT_PREFIX}__switch-copy`;
    const titleSpan = document.createElement("span");
    titleSpan.className = `${SCRIPT_PREFIX}__label`;
    titleSpan.textContent = labelText;
    textCol.append(titleSpan);
    if (hint) {
      const hintSpan = document.createElement("span");
      hintSpan.className = `${SCRIPT_PREFIX}__hint`;
      hintSpan.textContent = hint;
      textCol.append(hintSpan);
    }

    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = `${SCRIPT_PREFIX}__switch-input`;
    if (id) input.id = id;
    if (name) input.name = name;
    input.checked = Boolean(checked);
    if (onChange) {
      input.addEventListener("change", () => onChange(input.checked));
    }

    row.append(textCol, input);
    return { row, input };
  }

  function createPasswordField(input) {
    const wrap = document.createElement("div");
    wrap.className = `${SCRIPT_PREFIX}__password-wrap`;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = `${SCRIPT_PREFIX}__eye-btn`;
    toggle.textContent = "Show";
    toggle.setAttribute("aria-label", "Show API key");
    toggle.setAttribute("aria-pressed", "false");
    toggle.addEventListener("click", () => {
      const revealed = input.type === "text";
      input.type = revealed ? "password" : "text";
      toggle.textContent = revealed ? "Show" : "Hide";
      toggle.setAttribute("aria-label", revealed ? "Show API key" : "Hide API key");
      toggle.setAttribute("aria-pressed", String(!revealed));
    });
    wrap.append(input, toggle);
    return wrap;
  }

  function toast(message, timeout = 1800) {
    let element = document.querySelector(`.${TOAST_CLASS}`);
    if (!element) {
      element = document.createElement("div");
      element.className = TOAST_CLASS;
      element.dataset.touchTranslateUi = "";
      element.setAttribute("aria-atomic", "true");
      document.documentElement.append(element);
    }
    const dot = document.createElement("span");
    dot.className = `${SCRIPT_PREFIX}__toast-dot`;
    dot.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.textContent = message;
    element.replaceChildren(dot, text);
    element.setAttribute("role", "status");
    element.setAttribute("aria-live", "polite");
    element.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = timeout
      ? setTimeout(() => {
        element.hidden = true;
      }, timeout)
      : undefined;
    return element;
  }

  function showErrorDialog(error, retryElements = []) {
    let dialog = document.querySelector(`.${ERROR_DIALOG_CLASS}`);
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.className = ERROR_DIALOG_CLASS;
      dialog.dataset.touchTranslateUi = "";
      dialog.setAttribute("aria-labelledby", `${SCRIPT_PREFIX}-error-title`);
      dialog.setAttribute("aria-describedby", `${SCRIPT_PREFIX}-error-details`);

      const header = document.createElement("div");
      header.className = `${SCRIPT_PREFIX}__dialog-header`;
      const brand = document.createElement("div");
      brand.className = `${SCRIPT_PREFIX}__dialog-brand`;
      const dot = document.createElement("span");
      dot.className = `${SCRIPT_PREFIX}__toast-dot`;
      dot.setAttribute("aria-hidden", "true");
      const title = document.createElement("h2");
      title.id = `${SCRIPT_PREFIX}-error-title`;
      title.textContent = `${SCRIPT_NAME}: translation failed`;
      brand.append(dot, title);

      const closeIcon = document.createElement("button");
      closeIcon.type = "button";
      closeIcon.className = `${SCRIPT_PREFIX}__icon-close`;
      closeIcon.setAttribute("aria-label", "Close");
      closeIcon.textContent = "✕";
      header.append(brand, closeIcon);

      const body = document.createElement("div");
      body.className = `${SCRIPT_PREFIX}__dialog-body`;

      const details = document.createElement("pre");
      details.id = `${SCRIPT_PREFIX}-error-details`;

      const actions = document.createElement("div");
      actions.className = `${SCRIPT_PREFIX}__dialog-actions`;
      const close = document.createElement("button");
      close.type = "button";
      close.dataset.action = "close";
      close.textContent = "Close";
      close.autofocus = true;

      const retry = document.createElement("button");
      retry.type = "button";
      retry.dataset.action = "retry";
      retry.textContent = "Retry";

      const closeDialog = () => {
        dialogRetryElements = [];
        if (typeof dialog.close === "function") dialog.close();
        else dialog.removeAttribute("open");
      };
      close.addEventListener("click", closeDialog);
      closeIcon.addEventListener("click", closeDialog);
      dialog.addEventListener("cancel", () => {
        dialogRetryElements = [];
      });
      retry.addEventListener("click", () => {
        const elements = dialogRetryElements.filter(
          (element) => element?.isConnected && canRetryTranslation(element),
        );
        closeDialog();
        if (elements.length) retryTranslations(elements);
      });

      actions.append(close, retry);
      body.append(details, actions);
      dialog.append(header, body);
      (document.body || document.documentElement).append(dialog);
    }

    dialogRetryElements = [...new Set(retryElements || [])].filter(
      (element) => element?.isConnected && canRetryTranslation(element),
    );
    dialog.querySelector("pre").textContent = errorMessageFor(error);
    dialog.querySelector('[data-action="retry"]').disabled =
      !dialogRetryElements.length;
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
    dialog.querySelector('[data-action="close"]').focus();
  }

  function reportError(error) {
    console.error(`[${SCRIPT_NAME}]`, error);
    const notification = document.querySelector(`.${TOAST_CLASS}`);
    if (notification) notification.hidden = true;
    showErrorDialog(error, error?.retryElements);
  }

  function showMenuAction(label, action) {
    const dot = document.createElement("span");
    dot.className = `${SCRIPT_PREFIX}__toast-dot`;
    dot.setAttribute("aria-hidden", "true");
    const button = document.createElement("button");
    button.type = "button";
    button.className = `${SCRIPT_PREFIX}__toast-btn`;
    button.textContent = label;
    button.addEventListener(
      "click",
      () => {
        button.parentElement.hidden = true;
        action();
      },
      { once: true },
    );
    const element = toast("", 15000);
    element.replaceChildren(dot, button);
    element.removeAttribute("role");
    element.removeAttribute("aria-live");
    button.focus();
  }

  const COMMON_STYLES = `
      .${ERROR_DIALOG_CLASS},
      .${SETTINGS_DIALOG_CLASS} {
        position: fixed !important;
        inset: 0 !important;
        width: min(92vw, 440px) !important;
        max-width: 440px !important;
        max-height: min(86dvh, 680px) !important;
        margin: auto !important;
        padding: 0 !important;
        border: 1px solid rgba(255, 255, 255, 0.16) !important;
        border-radius: 16px !important;
        box-sizing: border-box !important;
        background: rgba(18, 18, 22, 0.76) !important;
        color: #f3f3f5 !important;
        font: 13px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "PingFang SC", sans-serif !important;
        letter-spacing: 0 !important;
        text-align: start !important;
        overflow: hidden !important;
        display: flex !important;
        flex-direction: column !important;
        box-shadow: 0 20px 56px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 0 0 1px rgba(0, 0, 0, 0.4) !important;
        -webkit-backdrop-filter: blur(24px) saturate(180%) !important;
        backdrop-filter: blur(24px) saturate(180%) !important;
        -webkit-font-smoothing: antialiased !important;
        animation: ${SCRIPT_PREFIX}-dialog-in 160ms cubic-bezier(0.22, 1, 0.36, 1) both !important;
      }
      .${ERROR_DIALOG_CLASS}:not([open]),
      .${SETTINGS_DIALOG_CLASS}:not([open]) {
        display: none !important;
      }
      .${ERROR_DIALOG_CLASS}::backdrop,
      .${SETTINGS_DIALOG_CLASS}::backdrop {
        background: rgba(0, 0, 0, 0.6) !important;
        -webkit-backdrop-filter: blur(4px) !important;
        backdrop-filter: blur(4px) !important;
      }
      .${SCRIPT_PREFIX}__dialog-header {
        display: flex !important;
        flex-direction: column !important;
        gap: 10px !important;
        padding: 13px 16px 11px !important;
        border-bottom: 1px solid rgba(255, 255, 255, 0.07) !important;
        background: linear-gradient(180deg, rgba(255, 255, 255, 0.035) 0%, transparent 100%) !important;
        flex-shrink: 0 !important;
      }
      .${SCRIPT_PREFIX}__dialog-top {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 10px !important;
      }
      .${SCRIPT_PREFIX}__dialog-brand {
        display: inline-flex !important;
        align-items: center !important;
        gap: 8px !important;
        min-width: 0 !important;
        color: #ffffff !important;
      }
      .${SCRIPT_PREFIX}__dialog-brand svg {
        width: 18px !important;
        height: 18px !important;
        flex-shrink: 0 !important;
      }
      .${ERROR_DIALOG_CLASS} h2,
      .${SETTINGS_DIALOG_CLASS} h2 {
        margin: 0 !important;
        color: #ffffff !important;
        font: 600 14.5px/1.25 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "PingFang SC", sans-serif !important;
        letter-spacing: 0.01em !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        white-space: nowrap !important;
      }
      .${SCRIPT_PREFIX}__icon-close {
        -webkit-appearance: none !important;
        appearance: none !important;
        flex: 0 0 auto !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        width: 28px !important;
        height: 28px !important;
        min-height: 28px !important;
        padding: 0 !important;
        margin: 0 !important;
        border: 1px solid rgba(255, 255, 255, 0.1) !important;
        border-radius: 999px !important;
        background: rgba(255, 255, 255, 0.08) !important;
        color: rgba(255, 255, 255, 0.8) !important;
        font: 600 13px/1 -apple-system, BlinkMacSystemFont, sans-serif !important;
        cursor: pointer !important;
        touch-action: manipulation !important;
        transition: background 140ms ease, color 140ms ease !important;
      }
      .${SCRIPT_PREFIX}__icon-close:hover {
        background: rgba(255, 255, 255, 0.18) !important;
        color: #ffffff !important;
      }
      .${SCRIPT_PREFIX}__dialog-body {
        padding: 12px 16px 16px !important;
        overflow-y: auto !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 10px !important;
        scrollbar-width: thin !important;
        scrollbar-color: rgba(255, 255, 255, 0.22) transparent !important;
      }
      .${SETTINGS_DIALOG_CLASS} form {
        display: flex !important;
        flex-direction: column !important;
        gap: 10px !important;
        margin: 0 !important;
      }
      .${SETTINGS_DIALOG_CLASS} form[hidden],
      .${SCRIPT_PREFIX}__pane[hidden] {
        display: none !important;
      }
      .${SCRIPT_PREFIX}__card {
        display: flex !important;
        flex-direction: column !important;
        gap: 9px !important;
        padding: 11px 12px !important;
        border-radius: 12px !important;
        background: rgba(255, 255, 255, 0.04) !important;
        border: 1px solid rgba(255, 255, 255, 0.065) !important;
        box-sizing: border-box !important;
      }
      .${SCRIPT_PREFIX}__card-title {
        font: 600 11.5px/1.2 -apple-system, BlinkMacSystemFont, sans-serif !important;
        color: rgba(255, 255, 255, 0.54) !important;
        letter-spacing: 0.02em !important;
      }
      .${SCRIPT_PREFIX}__grid-2 {
        display: grid !important;
        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        gap: 8px !important;
      }
      @media (max-width: 400px) {
        .${SCRIPT_PREFIX}__grid-2 {
          grid-template-columns: 1fr !important;
        }
      }
      .${SCRIPT_PREFIX}__field {
        display: flex !important;
        flex-direction: column !important;
        gap: 5px !important;
        margin: 0 !important;
        min-width: 0 !important;
      }
      .${SCRIPT_PREFIX}__sublabel {
        font: 500 11.5px/1.25 -apple-system, BlinkMacSystemFont, sans-serif !important;
        color: rgba(255, 255, 255, 0.58) !important;
      }
      .${SCRIPT_PREFIX}__label {
        font: 500 12.5px/1.3 -apple-system, BlinkMacSystemFont, sans-serif !important;
        color: #ededf0 !important;
      }
      .${SCRIPT_PREFIX}__hint {
        display: block !important;
        font: 400 11px/1.3 -apple-system, BlinkMacSystemFont, sans-serif !important;
        color: rgba(255, 255, 255, 0.5) !important;
      }
      .${SCRIPT_PREFIX}__sr-select {
        position: absolute !important;
        width: 1px !important;
        height: 1px !important;
        padding: 0 !important;
        margin: -1px !important;
        overflow: hidden !important;
        clip: rect(0, 0, 0, 0) !important;
        white-space: nowrap !important;
        border: 0 !important;
        opacity: 0 !important;
        pointer-events: none !important;
      }
      .${SCRIPT_PREFIX}__seg-wrap {
        position: relative !important;
      }
      .${SCRIPT_PREFIX}__tabs,
      .${SCRIPT_PREFIX}__segmented {
        display: grid !important;
        grid-template-columns: repeat(var(--seg-cols, 2), minmax(0, 1fr)) !important;
        background: rgba(0, 0, 0, 0.35) !important;
        border: 1px solid rgba(255, 255, 255, 0.06) !important;
        border-radius: 10px !important;
        padding: 3px !important;
        gap: 3px !important;
        box-sizing: border-box !important;
      }
      .${SCRIPT_PREFIX}__tab-btn,
      .${SCRIPT_PREFIX}__seg-btn {
        -webkit-appearance: none !important;
        appearance: none !important;
        height: 30px !important;
        min-height: 30px !important;
        margin: 0 !important;
        padding: 0 8px !important;
        border: none !important;
        border-radius: 7px !important;
        background: transparent !important;
        color: rgba(255, 255, 255, 0.62) !important;
        font: 500 12px/1 -apple-system, BlinkMacSystemFont, sans-serif !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        cursor: pointer !important;
        touch-action: manipulation !important;
        transition: background 140ms ease, color 140ms ease, box-shadow 140ms ease !important;
      }
      .${SCRIPT_PREFIX}__tab-btn:hover,
      .${SCRIPT_PREFIX}__seg-btn:hover {
        color: #ffffff !important;
      }
      .${SCRIPT_PREFIX}__tab-btn.${SCRIPT_PREFIX}__active,
      .${SCRIPT_PREFIX}__seg-btn.${SCRIPT_PREFIX}__active {
        background: rgba(255, 255, 255, 0.16) !important;
        color: #ffffff !important;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.12) !important;
      }
      .${SCRIPT_PREFIX}__switch-row {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        min-height: 32px !important;
        gap: 12px !important;
        margin: 0 !important;
        cursor: pointer !important;
      }
      .${SCRIPT_PREFIX}__switch-copy {
        display: flex !important;
        flex-direction: column !important;
        gap: 2px !important;
        min-width: 0 !important;
      }
      .${SCRIPT_PREFIX}__switch-input {
        -webkit-appearance: none !important;
        appearance: none !important;
        position: relative !important;
        width: 36px !important;
        height: 20px !important;
        min-height: 20px !important;
        flex: 0 0 auto !important;
        margin: 0 !important;
        padding: 0 !important;
        border-radius: 999px !important;
        border: 1px solid rgba(255, 255, 255, 0.08) !important;
        background: rgba(255, 255, 255, 0.18) !important;
        outline: none !important;
        cursor: pointer !important;
        touch-action: manipulation !important;
        transition: background 180ms ease, border-color 180ms ease !important;
      }
      .${SCRIPT_PREFIX}__switch-input::after {
        content: "" !important;
        position: absolute !important;
        top: 2px !important;
        left: 2px !important;
        width: 14px !important;
        height: 14px !important;
        border-radius: 50% !important;
        background: #ffffff !important;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4) !important;
        transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1) !important;
      }
      .${SCRIPT_PREFIX}__switch-input:checked {
        background: #ff0033 !important;
        border-color: #ff2a55 !important;
      }
      .${SCRIPT_PREFIX}__switch-input:checked::after {
        transform: translateX(16px) !important;
      }
      .${SCRIPT_PREFIX}__password-wrap {
        position: relative !important;
        display: flex !important;
        align-items: center !important;
      }
      .${SCRIPT_PREFIX}__password-wrap input {
        padding-right: 54px !important;
      }
      .${SCRIPT_PREFIX}__eye-btn {
        -webkit-appearance: none !important;
        appearance: none !important;
        position: absolute !important;
        right: 5px !important;
        top: 50% !important;
        transform: translateY(-50%) !important;
        height: 26px !important;
        min-height: 26px !important;
        padding: 0 8px !important;
        margin: 0 !important;
        border: 1px solid rgba(255, 255, 255, 0.12) !important;
        border-radius: 6px !important;
        background: rgba(255, 255, 255, 0.08) !important;
        color: rgba(255, 255, 255, 0.78) !important;
        font: 500 11px/1 -apple-system, BlinkMacSystemFont, sans-serif !important;
        cursor: pointer !important;
        touch-action: manipulation !important;
      }
      .${SCRIPT_PREFIX}__eye-btn:hover {
        background: rgba(255, 255, 255, 0.16) !important;
        color: #ffffff !important;
      }
      .${SETTINGS_DIALOG_CLASS} input:not([type="checkbox"]):not([type="range"]),
      .${SETTINGS_DIALOG_CLASS} select:not(.${SCRIPT_PREFIX}__sr-select) {
        -webkit-appearance: none !important;
        appearance: none !important;
        width: 100% !important;
        min-height: 36px !important;
        margin: 0 !important;
        padding: 7px 10px !important;
        border: 1px solid rgba(255, 255, 255, 0.12) !important;
        border-radius: 8px !important;
        box-sizing: border-box !important;
        background: rgba(10, 10, 14, 0.65) !important;
        color: #f3f3f5 !important;
        font: 14px/1.25 -apple-system, BlinkMacSystemFont, sans-serif !important;
        letter-spacing: 0 !important;
        outline: none !important;
        transition: border-color 140ms ease, background 140ms ease !important;
      }
      @media (pointer: coarse) {
        .${SETTINGS_DIALOG_CLASS} input:not([type="checkbox"]):not([type="range"]),
        .${SETTINGS_DIALOG_CLASS} select:not(.${SCRIPT_PREFIX}__sr-select) {
          font-size: 16px !important;
          min-height: 40px !important;
        }
      }
      .${SETTINGS_DIALOG_CLASS} input:not([type="checkbox"]):focus,
      .${SETTINGS_DIALOG_CLASS} select:not(.${SCRIPT_PREFIX}__sr-select):focus {
        border-color: rgba(255, 255, 255, 0.38) !important;
        background: rgba(10, 10, 14, 0.88) !important;
      }
      .${SETTINGS_DIALOG_CLASS} input::placeholder {
        color: rgba(255, 255, 255, 0.36) !important;
      }
      .${SETTINGS_DIALOG_CLASS} [data-error] {
        margin: 0 !important;
        padding: 8px 10px !important;
        border-radius: 8px !important;
        background: rgba(255, 59, 48, 0.14) !important;
        border: 1px solid rgba(255, 105, 97, 0.3) !important;
        color: #ffb4ab !important;
        font: 12.5px/1.35 -apple-system, BlinkMacSystemFont, sans-serif !important;
      }
      .${SETTINGS_DIALOG_CLASS} [data-error][hidden] {
        display: none !important;
      }
      .${SCRIPT_PREFIX}__dialog-actions {
        display: flex !important;
        flex-wrap: wrap !important;
        gap: 8px !important;
        margin-top: 2px !important;
      }
      .${ERROR_DIALOG_CLASS} pre {
        max-height: min(44dvh, 340px) !important;
        margin: 0 !important;
        padding: 12px !important;
        border-radius: 10px !important;
        border: 1px solid rgba(255, 255, 255, 0.08) !important;
        background: rgba(10, 10, 14, 0.65) !important;
        color: rgba(243, 243, 245, 0.9) !important;
        font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace !important;
        letter-spacing: 0 !important;
        overflow: auto !important;
        overflow-wrap: anywhere !important;
        white-space: pre-wrap !important;
      }
      .${SCRIPT_PREFIX}__dialog-actions > button {
        -webkit-appearance: none !important;
        appearance: none !important;
        flex: 1 1 110px !important;
        min-height: 38px !important;
        padding: 0 14px !important;
        border: 1px solid rgba(255, 255, 255, 0.14) !important;
        border-radius: 9px !important;
        box-sizing: border-box !important;
        background: rgba(255, 255, 255, 0.1) !important;
        color: #ffffff !important;
        font: 600 13px/1.2 -apple-system, BlinkMacSystemFont, sans-serif !important;
        letter-spacing: 0 !important;
        cursor: pointer !important;
        touch-action: manipulation !important;
        transition: background 140ms ease, border-color 140ms ease, opacity 120ms ease !important;
      }
      .${SCRIPT_PREFIX}__dialog-actions > button:hover {
        background: rgba(255, 255, 255, 0.18) !important;
        border-color: rgba(255, 255, 255, 0.24) !important;
      }
      .${SCRIPT_PREFIX}__dialog-actions > button[data-action="retry"],
      .${SCRIPT_PREFIX}__dialog-actions > button[data-action="save"] {
        border-color: #f5f5f7 !important;
        background: #f5f5f7 !important;
        color: #101014 !important;
      }
      .${SCRIPT_PREFIX}__dialog-actions > button[data-action="retry"]:hover,
      .${SCRIPT_PREFIX}__dialog-actions > button[data-action="save"]:hover {
        background: #ffffff !important;
      }
      .${SCRIPT_PREFIX}__dialog-actions > button:active,
      .${SCRIPT_PREFIX}__tab-btn:active,
      .${SCRIPT_PREFIX}__seg-btn:active {
        opacity: 0.78 !important;
      }
      .${ERROR_DIALOG_CLASS} button:focus-visible,
      .${SETTINGS_DIALOG_CLASS} button:focus-visible,
      .${SETTINGS_DIALOG_CLASS} input:focus-visible {
        outline: 2px solid rgba(255, 255, 255, 0.45) !important;
        outline-offset: 2px !important;
      }
      .${SCRIPT_PREFIX}__dialog-actions > button:disabled {
        cursor: default !important;
        opacity: 0.4 !important;
      }
      .${TOAST_CLASS} {
        position: fixed !important;
        z-index: 2147483647 !important;
        left: 50% !important;
        bottom: max(22px, calc(env(safe-area-inset-bottom, 0px) + 12px)) !important;
        transform: translateX(-50%) !important;
        max-width: min(86vw, 420px) !important;
        padding: 7px 13px !important;
        border: 1px solid rgba(255, 255, 255, 0.16) !important;
        border-radius: 10px !important;
        background: rgba(18, 18, 22, 0.72) !important;
        color: #f3f3f5 !important;
        font: 500 12.5px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "PingFang SC", sans-serif !important;
        font-variant-numeric: tabular-nums !important;
        letter-spacing: 0 !important;
        display: inline-flex !important;
        align-items: center !important;
        gap: 8px !important;
        text-align: start !important;
        overflow-wrap: anywhere !important;
        white-space: pre-wrap !important;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.09) !important;
        -webkit-backdrop-filter: blur(18px) saturate(180%) !important;
        backdrop-filter: blur(18px) saturate(180%) !important;
        animation: ${SCRIPT_PREFIX}-toast-in 160ms cubic-bezier(0.22, 1, 0.36, 1) both !important;
      }
      .${SCRIPT_PREFIX}__toast-dot {
        width: 7px !important;
        height: 7px !important;
        border-radius: 50% !important;
        background: #ff2a55 !important;
        flex-shrink: 0 !important;
      }
      .${SCRIPT_PREFIX}__toast-btn {
        -webkit-appearance: none !important;
        appearance: none !important;
        box-sizing: border-box !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        min-height: 30px !important;
        max-width: 100% !important;
        padding: 4px 12px !important;
        border: 1px solid rgba(255, 255, 255, 0.16) !important;
        border-radius: 7px !important;
        background: rgba(255, 255, 255, 0.12) !important;
        color: #ffffff !important;
        font: 600 12.5px/1.2 -apple-system, BlinkMacSystemFont, sans-serif !important;
        letter-spacing: 0 !important;
        white-space: normal !important;
        cursor: pointer !important;
        pointer-events: auto !important;
        touch-action: manipulation !important;
        transition: background 140ms ease, transform 100ms ease-out !important;
      }
      .${SCRIPT_PREFIX}__toast-btn:hover {
        background: rgba(255, 255, 255, 0.22) !important;
      }
      .${SCRIPT_PREFIX}__toast-btn:active {
        opacity: 0.78 !important;
        transform: scale(0.97) !important;
      }
      .${TOAST_CLASS}[hidden] {
        display: none !important;
      }
      @keyframes ${SCRIPT_PREFIX}-toast-in {
        from { opacity: 0; translate: 0 5px; scale: 0.98; }
        to { opacity: 1; translate: 0; scale: 1; }
      }
      @keyframes ${SCRIPT_PREFIX}-dialog-in {
        from { opacity: 0; translate: 0 8px; scale: 0.98; }
        to { opacity: 1; translate: 0; scale: 1; }
      }
      @media (prefers-reduced-motion: reduce) {
        .${TOAST_CLASS},
        .${ERROR_DIALOG_CLASS},
        .${SETTINGS_DIALOG_CLASS} { animation: none !important; }
        .${SCRIPT_PREFIX}__toast-btn,
        .${SCRIPT_PREFIX}__switch-input,
        .${SCRIPT_PREFIX}__switch-input::after { transition: none !important; }
      }
      @media (prefers-reduced-transparency: reduce) {
        .${TOAST_CLASS},
        .${ERROR_DIALOG_CLASS},
        .${SETTINGS_DIALOG_CLASS} {
          background: rgb(16, 16, 20) !important;
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
        }
      }
  `;