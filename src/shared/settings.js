  let settingsPrompt;

  const SETTINGS_KEY = "settings-v1";
  const THINKING_LEVELS = ["minimal", "low", "medium", "high"];
  const DEFAULT_SETTINGS = {
    apiFormat: "chat-completions",
    baseURL: "https://api.openai.com/v1",
    model: "",
    apiKey: "",
    targetLanguage: globalThis.navigator?.language || "English",
    thinkingLevel: "low",
  };


  function isPrivateOrLocalHost(hostname) {
    const host = String(hostname || "")
      .replace(/^\[|\]$/g, "")
      .toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.endsWith(".lan") ||
      host.endsWith(".home.arpa")
    ) {
      return true;
    }
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ipv4) {
      const [, a, b] = ipv4.map(Number);
      if (a === 0 || a === 127) return true;
      if (a === 10) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 169 && b === 254) return true;
      return false;
    }
    if (
      host === "::1" ||
      host === "0:0:0:0:0:0:0:1" ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      /^f[cd][0-9a-f]{2}:/i.test(host)
    ) {
      return true;
    }
    return false;
  }

  function cleanSettings(input = {}, fallback = DEFAULT_SETTINGS) {
    let thinkingLevel = THINKING_LEVELS.includes(fallback.thinkingLevel)
      ? fallback.thinkingLevel
      : DEFAULT_SETTINGS.thinkingLevel;
    if (
      input.thinkingLevel !== undefined &&
      input.thinkingLevel !== null &&
      input.thinkingLevel !== ""
    ) {
      const normalized = String(input.thinkingLevel).trim().toLowerCase();
      if (!THINKING_LEVELS.includes(normalized)) {
        throw new Error(
          "Thinking level must be minimal, low, medium, or high.",
        );
      }
      thinkingLevel = normalized;
    }

    const value = {
      // Older settings without a format default to Chat Completions.
      apiFormat: input.apiFormat ?? DEFAULT_SETTINGS.apiFormat,
      baseURL:
        typeof input.baseURL === "string"
          ? input.baseURL.trim()
          : fallback.baseURL,
      model:
        typeof input.model === "string" ? input.model.trim() : fallback.model,
      apiKey:
        typeof input.apiKey === "string"
          ? input.apiKey.trim()
          : fallback.apiKey,
      targetLanguage:
        typeof input.targetLanguage === "string"
          ? input.targetLanguage.trim()
          : fallback.targetLanguage,
      thinkingLevel,
    };

    if (!["chat-completions", "gemini-native"].includes(value.apiFormat)) {
      throw new Error("API format must be Chat Completions or Gemini (native).");
    }
    if (value.baseURL) {
      const url = new URL(value.baseURL);
      const localHTTP =
        url.protocol === "http:" && isPrivateOrLocalHost(url.hostname);
      if (url.protocol !== "https:" && !localHTTP) {
        throw new Error(
          "Base URL must use HTTPS; localhost or private network is the only exception.",
        );
      }
      value.baseURL = url.href.replace(/\/$/, "");
    }
    return value;
  }

  function requireReadySettings(settings) {
    if (
      !settings.baseURL ||
      !settings.model ||
      !settings.apiKey ||
      !settings.targetLanguage
    ) {
      throw new Error("Complete the API setup first.");
    }
    endpointFor(settings.baseURL, settings.model, settings.apiFormat);
    return settings;
  }

  function parseImportedSettings(payload, current = DEFAULT_SETTINGS) {
    if (payload?.version !== undefined && payload.version !== 1) {
      throw new Error("Unsupported settings file format.");
    }
    const rawSettings =
      payload?.version === 1 &&
      payload.settings &&
      typeof payload.settings === "object" &&
      !Array.isArray(payload.settings)
        ? payload.settings
        : payload &&
            typeof payload === "object" &&
            !Array.isArray(payload) &&
            ("baseURL" in payload || "model" in payload || "apiFormat" in payload)
          ? payload
          : null;
    if (!rawSettings) {
      throw new Error("Unsupported settings file format.");
    }
    const next = cleanSettings(rawSettings, current);
    if (
      typeof rawSettings.apiKey !== "string" &&
      (next.baseURL !== current.baseURL || next.apiFormat !== current.apiFormat)
    ) {
      next.apiKey = "";
    }
    if (!next.baseURL || !next.model || !next.targetLanguage) {
      throw new Error(
        "The settings file is missing the Base URL, model, or target language.",
      );
    }
    return next;
  }

  function loadSettings() {
    try {
      return cleanSettings(GM_getValue(SETTINGS_KEY, {}), DEFAULT_SETTINGS);
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function configureSettings(options = {}) {
    if (settingsPrompt && options?.initialTab && typeof settingsPrompt.setTab === "function") {
      settingsPrompt.setTab(options.initialTab);
      return settingsPrompt;
    }
    if (!settingsPrompt) {
      const promise = showSettingsDialog(options).finally(() => {
        if (settingsPrompt === promise) settingsPrompt = null;
      });
      settingsPrompt = promise;
    }
    return settingsPrompt;
  }

  function buildApiSettingsSection(current, { idPrefix = "settings" } = {}) {
    const inputs = {};
    const makeInputField = (labelText, name, type, value, required = true, placeholder = "") => {
      const wrap = document.createElement("label");
      wrap.className = `${SCRIPT_PREFIX}__field`;
      const id = `${SCRIPT_PREFIX}-${idPrefix}-${name}`;
      wrap.htmlFor = id;

      const labelSpan = document.createElement("span");
      labelSpan.className = `${SCRIPT_PREFIX}__sublabel`;
      labelSpan.textContent = labelText;

      const input = document.createElement("input");
      input.id = id;
      input.name = name;
      input.type = type;
      input.value = value;
      input.required = required;
      if (placeholder) input.placeholder = placeholder;
      input.autocomplete = "off";
      input.spellcheck = false;
      if (name !== "targetLanguage") {
        input.setAttribute("autocapitalize", "none");
      }
      inputs[name] = input;
      const control = type === "password" ? createPasswordField(input) : input;
      wrap.append(labelSpan, control);
      return wrap;
    };

    const makeCard = (titleText) => {
      const card = document.createElement("div");
      card.className = `${SCRIPT_PREFIX}__card`;
      if (titleText) {
        const heading = document.createElement("div");
        heading.className = `${SCRIPT_PREFIX}__card-title`;
        heading.textContent = titleText;
        card.append(heading);
      }
      return card;
    };

    // Card 1: Connection
    const connCard = makeCard("API Connection");
    const formatField = document.createElement("div");
    formatField.className = `${SCRIPT_PREFIX}__field`;
    const formatLabel = document.createElement("span");
    formatLabel.className = `${SCRIPT_PREFIX}__sublabel`;
    formatLabel.textContent = "API format";
    const formatSeg = createSegmentedSelect(
      "apiFormat",
      [
        ["chat-completions", "Chat Completions"],
        ["gemini-native", "Gemini (native)"],
      ],
      current.apiFormat,
      { id: `${SCRIPT_PREFIX}-${idPrefix}-apiFormat` },
    );
    inputs.apiFormat = formatSeg.select;
    formatField.append(formatLabel, formatSeg.wrap);

    const baseURL = makeInputField(
      "Base URL",
      "baseURL",
      "url",
      current.baseURL,
      true,
      "https://api.openai.com/v1",
    );
    const apiKey = makeInputField(
      "API Key",
      "apiKey",
      "password",
      "",
      !current.apiKey,
      current.apiKey ? "Leave blank to keep current key" : "Enter API key",
    );
    connCard.append(formatField, baseURL, apiKey);

    // Card 2: Model & Language
    const modelCard = makeCard("Model & Language");
    const grid = document.createElement("div");
    grid.className = `${SCRIPT_PREFIX}__grid-2`;
    const model = makeInputField("Model", "model", "text", current.model, true, "gpt-4o-mini / gemini");
    const targetLanguage = makeInputField(
      "Target language",
      "targetLanguage",
      "text",
      current.targetLanguage,
      true,
      "zh-TW",
    );
    grid.append(model, targetLanguage);

    const thinkField = document.createElement("div");
    thinkField.className = `${SCRIPT_PREFIX}__field`;
    const thinkLabel = document.createElement("span");
    thinkLabel.className = `${SCRIPT_PREFIX}__sublabel`;
    thinkLabel.textContent = "Thinking level";
    const thinkSeg = createSegmentedSelect(
      "thinkingLevel",
      [
        ["minimal", "Minimal"],
        ["low", "Low"],
        ["medium", "Medium"],
        ["high", "High"],
      ],
      current.thinkingLevel,
      { id: `${SCRIPT_PREFIX}-${idPrefix}-thinkingLevel` },
    );
    inputs.thinkingLevel = thinkSeg.select;
    thinkField.append(thinkLabel, thinkSeg.wrap);
    modelCard.append(grid, thinkField);

    const readValues = (data) =>
      requireReadySettings(
        cleanSettings(
          {
            apiFormat: data.get("apiFormat"),
            baseURL: data.get("baseURL"),
            model: data.get("model"),
            targetLanguage: data.get("targetLanguage"),
            thinkingLevel: data.get("thinkingLevel"),
            apiKey: data.get("apiKey") || current.apiKey,
          },
          current,
        ),
      );

    return {
      cards: [connCard, modelCard],
      inputs,
      readValues,
      syncSegmented: () => {
        formatSeg.syncButtons();
        thinkSeg.syncButtons();
      },
    };
  }

  async function showSettingsDialog(options = {}) {
    const current = loadSettings();
    const dialog = document.createElement("dialog");
    dialog.className = SETTINGS_DIALOG_CLASS;
    dialog.dataset.touchTranslateUi = "";
    dialog.setAttribute("aria-labelledby", `${SCRIPT_PREFIX}-settings-title`);

    // Header
    const header = document.createElement("div");
    header.className = `${SCRIPT_PREFIX}__dialog-header`;
    const topRow = document.createElement("div");
    topRow.className = `${SCRIPT_PREFIX}__dialog-top`;
    const brand = document.createElement("div");
    brand.className = `${SCRIPT_PREFIX}__dialog-brand`;
    const title = document.createElement("h2");
    title.id = `${SCRIPT_PREFIX}-settings-title`;
    title.textContent = `${SCRIPT_NAME} Settings`;
    brand.append(createSuiteBrandSvg(), title);

    const closeIcon = document.createElement("button");
    closeIcon.type = "button";
    closeIcon.className = `${SCRIPT_PREFIX}__icon-close`;
    closeIcon.setAttribute("aria-label", "Close settings");
    closeIcon.textContent = "✕";
    topRow.append(brand, closeIcon);
    header.append(topRow);

    const body = document.createElement("div");
    body.className = `${SCRIPT_PREFIX}__dialog-body`;

    const apiSection = buildApiSettingsSection(current, { idPrefix: "settings" });
    const inputs = apiSection.inputs;

    const legacyField = (labelText, name, type, value, required = true) => {
      const wrap = document.createElement("label");
      wrap.className = `${SCRIPT_PREFIX}__field`;
      const input = document.createElement(type === "select" ? "select" : "input");
      const id = `${SCRIPT_PREFIX}-settings-${name}`;
      wrap.htmlFor = id;
      const span = document.createElement("span");
      span.className = `${SCRIPT_PREFIX}__sublabel`;
      span.textContent = labelText;
      input.id = id;
      input.name = name;
      if (type !== "select") input.type = type;
      input.value = value;
      input.required = required;
      input.autocomplete = "off";
      input.spellcheck = false;
      wrap.append(span, input);
      inputs[name] = input;
      return wrap;
    };

    const form = document.createElement("form");
    const extraNodes =
      typeof extraSettingsFields === "function"
        ? extraSettingsFields(legacyField, inputs, current) || []
        : [];

    const apiError = document.createElement("p");
    apiError.dataset.error = "";
    apiError.setAttribute("role", "alert");
    apiError.hidden = true;
    const actions = document.createElement("div");
    actions.className = `${SCRIPT_PREFIX}__dialog-actions`;
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    const save = document.createElement("button");
    save.type = "submit";
    save.dataset.action = "save";
    save.textContent = "Save";
    actions.append(cancel, save);
    form.append(...apiSection.cards, ...extraNodes, apiError, actions);

    const extraTabs =
      typeof extraSettingsTabs === "function"
        ? extraSettingsTabs({ closeDialog: () => closeDialog(), toast }) || []
        : [];

    let switchTab = null;
    if (extraTabs.length) {
      const tabBar = document.createElement("div");
      tabBar.className = `${SCRIPT_PREFIX}__tabs`;
      tabBar.setAttribute("role", "tablist");
      tabBar.style.setProperty("--seg-cols", String(1 + extraTabs.length));

      const panes = new Map();
      const tabButtons = new Map();

      const addTab = (id, label, paneNode) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `${SCRIPT_PREFIX}__tab-btn`;
        btn.setAttribute("role", "tab");
        btn.dataset.tab = id;
        btn.textContent = label;
        btn.addEventListener("click", () => switchTab(id));
        tabButtons.set(id, btn);
        panes.set(id, paneNode);
        tabBar.append(btn);
        body.append(paneNode);
      };

      switchTab = (activeId) => {
        for (const [id, btn] of tabButtons.entries()) {
          const isActive = id === activeId;
          btn.classList?.toggle?.(`${SCRIPT_PREFIX}__active`, isActive);
          btn.setAttribute("aria-selected", String(isActive));
        }
        for (const [id, pane] of panes.entries()) {
          pane.hidden = id !== activeId;
        }
      };

      addTab("api", "API", form);
      for (const tab of extraTabs) {
        const pane = tab.buildPane(() => closeDialog());
        addTab(tab.id, tab.label, pane);
      }
      header.append(tabBar);
      const initialTab = options?.initialTab && panes.has(options.initialTab) ? options.initialTab : "api";
      switchTab(initialTab);
    } else {
      body.append(form);
    }

    dialog.append(header, body);
    (document.body || document.documentElement).append(dialog);

    let closeDialog;
    return new Promise((resolve) => {
      let result = null;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        dialog.remove();
        resolve(result);
      };
      closeDialog = () => {
        if (typeof dialog.close === "function") dialog.close();
        else finish();
      };
      cancel.addEventListener("click", closeDialog);
      closeIcon.addEventListener("click", closeDialog);
      dialog.addEventListener("close", finish, { once: true });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const data = new FormData(form);
        try {
          result = apiSection.readValues(data);
          GM_setValue(SETTINGS_KEY, result);
          if (typeof saveExtraSettings === "function") {
            saveExtraSettings(data, inputs);
          }
          closeDialog();
          toast("API settings saved");
        } catch (settingsError) {
          apiError.textContent = errorMessageFor(settingsError);
          apiError.hidden = false;
        }
      });
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      if (options?.initialTab && options.initialTab !== "api") {
        const activePane = body.querySelector("form:not([hidden]), div:not([hidden])");
        activePane?.querySelector?.("input, select, button")?.focus?.();
      } else {
        (current.apiKey ? inputs.model : inputs.apiKey).focus();
      }
    });
  }

  async function readySettings() {
    try {
      return requireReadySettings(loadSettings());
    } catch {
      return configureSettings();
    }
  }

  async function exportSettings() {
    const settings = loadSettings();
    if (!settings.baseURL || !settings.model) {
      alert("There are no complete settings to export.");
      return;
    }
    const includeKey =
      Boolean(settings.apiKey) &&
      confirm("Include the API key as plain text in the export?");
    const exportedSettings = {
      apiFormat: settings.apiFormat,
      baseURL: settings.baseURL,
      model: settings.model,
      targetLanguage: settings.targetLanguage,
      thinkingLevel: settings.thinkingLevel || "low",
    };
    if (includeKey) exportedSettings.apiKey = settings.apiKey;
    const json = JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: exportedSettings,
      },
      null,
      2,
    );
    const file = new File([json], "touch-translate.settings.json", {
      type: "application/json",
    });

    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: "Touch Translate settings",
        });
        return;
      }
    } catch (error) {
      if (error.name === "AbortError") return;
    }
    if (typeof GM_setClipboard === "function") {
      GM_setClipboard(json, "text");
      alert(
        "This browser cannot share files. The settings JSON was copied to the clipboard.",
      );
      return;
    }
    const blob = new Blob([`${json}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "touch-translate.settings.json";
    link.style.display = "none";
    (document.body || document.documentElement).append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Settings exported");
  }

  function importSettings() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.addEventListener(
      "change",
      async () => {
        try {
          const file = input.files?.[0];
          if (!file) return;
          const payload = JSON.parse(await file.text());
          const next = parseImportedSettings(payload, loadSettings());
          GM_setValue(SETTINGS_KEY, next);
          alert(
            next.apiKey
              ? "Settings imported."
              : "Settings imported. Configure the API key separately.",
          );
        } catch (error) {
          alert(`Import failed: ${error.message}`);
        }
      },
      { once: true },
    );
    input.click();
  }

  function registerCommonMenus() {
    GM_registerMenuCommand(`${SCRIPT_NAME}: Configure API`, configureSettings);
    GM_registerMenuCommand(`${SCRIPT_NAME}: Clear API settings`, () => {
      if (!confirm("Remove the saved API format, Base URL, model, target language, and API key?")) return;
      GM_deleteValue(SETTINGS_KEY);
      toast("API settings cleared");
    });
    GM_registerMenuCommand(`${SCRIPT_NAME}: Export settings`, () => {
      showMenuAction("Export settings", exportSettings);
    });
    GM_registerMenuCommand(`${SCRIPT_NAME}: Import settings`, () => {
      showMenuAction("Choose settings file", importSettings);
    });
    GM_registerMenuCommand(`${SCRIPT_NAME}: Clear cache`, () => {
      GM_deleteValue(CACHE_KEY);
      if (typeof clearSessionCaches === "function") clearSessionCaches();
      toast("Translation cache cleared");
    });
  }