  const OCR_SETTINGS_KEY = "ocr-settings-v1";
  const OCR_PROVIDERS = ["none", "google", "azure"];
  let ocrSettingsPrompt;

  function cleanOcrSettings(input = {}, fallback = {}) {
    const provider = String(input.provider ?? fallback.provider ?? "none");
    if (!OCR_PROVIDERS.includes(provider)) {
      throw new Error("OCR provider must be None, Google Cloud Vision, or Azure AI Vision.");
    }
    const value = {
      provider,
      apiKey: String(input.apiKey ?? fallback.apiKey ?? "").trim(),
      endpoint: String(input.endpoint ?? fallback.endpoint ?? "").trim(),
    };
    if (provider === "none") return value;
    if (!value.apiKey) throw new Error("Enter the OCR API key.");
    if (provider === "azure") {
      let url;
      try {
        url = new URL(value.endpoint);
      } catch {
        throw new Error("Enter the Azure endpoint, such as https://<name>.cognitiveservices.azure.com.");
      }
      if (url.protocol !== "https:") throw new Error("The Azure endpoint must use HTTPS.");
      value.endpoint = url.origin;
    }
    return value;
  }

  function loadOcrSettings() {
    try {
      return cleanOcrSettings(GM_getValue(OCR_SETTINGS_KEY, {}));
    } catch {
      return { provider: "none", apiKey: "", endpoint: "" };
    }
  }

  function configureOcrSettings() {
    if (typeof configureSettings === "function") {
      return configureSettings({ initialTab: "ocr" });
    }
    ocrSettingsPrompt ||= showOcrSettingsDialog().finally(() => {
      ocrSettingsPrompt = null;
    });
    return ocrSettingsPrompt;
  }

  function buildOcrSettingsForm(onClose) {
    const current = loadOcrSettings();
    const form = document.createElement("form");

    const card = document.createElement("div");
    card.className = `${SCRIPT_PREFIX}__card`;
    const cardTitle = document.createElement("div");
    cardTitle.className = `${SCRIPT_PREFIX}__card-title`;
    cardTitle.textContent = "Text Box Detection (OCR)";

    const providerField = document.createElement("div");
    providerField.className = `${SCRIPT_PREFIX}__field`;
    const providerLabel = document.createElement("span");
    providerLabel.className = `${SCRIPT_PREFIX}__sublabel`;
    providerLabel.textContent = "OCR provider";

    const endpointField = document.createElement("label");
    endpointField.className = `${SCRIPT_PREFIX}__field`;
    endpointField.htmlFor = `${SCRIPT_PREFIX}-ocr-endpoint`;
    const endpointLabel = document.createElement("span");
    endpointLabel.className = `${SCRIPT_PREFIX}__sublabel`;
    endpointLabel.textContent = "Azure endpoint";
    const endpointInput = document.createElement("input");
    endpointInput.id = `${SCRIPT_PREFIX}-ocr-endpoint`;
    endpointInput.name = "endpoint";
    endpointInput.type = "url";
    endpointInput.value = current.endpoint;
    endpointInput.placeholder = "https://<name>.cognitiveservices.azure.com";
    endpointInput.autocomplete = "off";
    endpointInput.spellcheck = false;
    endpointInput.setAttribute("autocapitalize", "none");
    endpointField.append(endpointLabel, endpointInput);

    const keyField = document.createElement("label");
    keyField.className = `${SCRIPT_PREFIX}__field`;
    keyField.htmlFor = `${SCRIPT_PREFIX}-ocr-apiKey`;
    const keyLabel = document.createElement("span");
    keyLabel.className = `${SCRIPT_PREFIX}__sublabel`;
    keyLabel.textContent = "OCR API key";
    const keyInput = document.createElement("input");
    keyInput.id = `${SCRIPT_PREFIX}-ocr-apiKey`;
    keyInput.name = "apiKey";
    keyInput.type = "password";
    keyInput.placeholder = current.apiKey ? "Leave blank to keep current key" : "Enter OCR API key";
    keyInput.autocomplete = "off";
    keyInput.spellcheck = false;
    keyInput.setAttribute("autocapitalize", "none");
    keyField.append(keyLabel, createPasswordField(keyInput));

    const syncFields = (val) => {
      endpointField.hidden = val !== "azure";
      keyField.hidden = val === "none";
    };

    const providerSeg = createSegmentedSelect(
      "provider",
      [
        ["none", "None (AI)"],
        ["google", "Google Vision"],
        ["azure", "Azure Vision"],
      ],
      current.provider,
      { id: `${SCRIPT_PREFIX}-ocr-provider`, onChange: syncFields },
    );
    providerField.append(providerLabel, providerSeg.wrap);
    syncFields(current.provider);

    card.append(cardTitle, providerField, endpointField, keyField);

    const error = document.createElement("p");
    error.dataset.error = "";
    error.setAttribute("role", "alert");
    error.hidden = true;
    const actions = document.createElement("div");
    actions.className = `${SCRIPT_PREFIX}__dialog-actions`;
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    const save = document.createElement("button");
    save.type = "submit";
    save.dataset.action = "save";
    save.textContent = "Save OCR";
    actions.append(cancel, save);

    cancel.addEventListener("click", () => onClose?.(null));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      try {
        const sameProvider = providerSeg.select.value === current.provider;
        const result = cleanOcrSettings({
          provider: providerSeg.select.value,
          endpoint: endpointInput.value,
          // A stored key belongs to its provider; switching providers needs a new key.
          apiKey: keyInput.value || (sameProvider ? current.apiKey : ""),
        });
        GM_setValue(OCR_SETTINGS_KEY, result);
        error.hidden = true;
        onClose?.(result);
        toast("OCR settings saved");
      } catch (settingsError) {
        error.textContent = errorMessageFor(settingsError);
        error.hidden = false;
      }
    });

    form.append(card, error, actions);
    return form;
  }

  function extraSettingsTabs() {
    return [
      {
        id: "ocr",
        label: "OCR",
        buildPane: (closeDialog) => buildOcrSettingsForm(() => closeDialog()),
      },
    ];
  }

  function showOcrSettingsDialog() {
    return showSettingsDialog({ initialTab: "ocr" });
  }

  function polygonToBox(points, width, height) {
    const xs = points.map((point) => Number(point?.x) || 0);
    const ys = points.map((point) => Number(point?.y) || 0);
    const scale = (value, size) => clampNumber(Math.round((value / size) * 1000), 0, 1000);
    const box = [
      scale(Math.min(...ys), height),
      scale(Math.min(...xs), width),
      scale(Math.max(...ys), height),
      scale(Math.max(...xs), width),
    ];
    return box[0] < box[2] && box[1] < box[3] ? box : null;
  }

  // Google returns paragraphs; Azure returns lines. Both become numbered units with 0-1000 boxes.
  function parseOcrResponse(provider, body, fallbackSize = {}) {
    const units = [];
    const push = (text, points, width, height) => {
      const clean = String(text || "").trim();
      if (!clean || !Array.isArray(points) || !points.length || !(width > 0) || !(height > 0)) return;
      const box = polygonToBox(points, width, height);
      if (box) units.push({ id: units.length + 1, text: clean, box_2d: box });
    };
    if (provider === "google") {
      const response = body?.responses?.[0];
      if (response?.error?.message) throw new Error(`Google Cloud Vision error: ${response.error.message}`);
      const breaks = { SPACE: " ", SURE_SPACE: " ", EOL_SURE_SPACE: "\n", LINE_BREAK: "\n" };
      for (const page of response?.fullTextAnnotation?.pages || []) {
        const width = Number(page.width) || fallbackSize.width;
        const height = Number(page.height) || fallbackSize.height;
        for (const block of page.blocks || []) {
          for (const paragraph of block.paragraphs || []) {
            const text = (paragraph.words || [])
              .flatMap((word) => word.symbols || [])
              .map((symbol) => `${symbol.text || ""}${breaks[symbol.property?.detectedBreak?.type] || ""}`)
              .join("");
            push(text, paragraph.boundingBox?.vertices, width, height);
          }
        }
      }
    } else if (provider === "azure") {
      if (body?.error?.message) throw new Error(`Azure AI Vision error: ${body.error.message}`);
      const width = Number(body?.metadata?.width) || fallbackSize.width;
      const height = Number(body?.metadata?.height) || fallbackSize.height;
      for (const block of body?.readResult?.blocks || []) {
        for (const line of block.lines || []) push(line.text, line.boundingPolygon, width, height);
      }
    }
    return units;
  }

  function requestOcr(imageData, ocr) {
    const base64 = String(imageData?.base64 || "");
    let options;
    if (ocr.provider === "google") {
      options = {
        url: "https://vision.googleapis.com/v1/images:annotate",
        headers: { "Content-Type": "application/json", "x-goog-api-key": ocr.apiKey },
        data: JSON.stringify({
          requests: [{ image: { content: base64 }, features: [{ type: "DOCUMENT_TEXT_DETECTION" }] }],
        }),
      };
    } else if (ocr.provider === "azure") {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      options = {
        url: `${ocr.endpoint}/computervision/imageanalysis:analyze?api-version=2024-02-01&features=read`,
        headers: { "Content-Type": "application/octet-stream", "Ocp-Apim-Subscription-Key": ocr.apiKey },
        data: typeof Blob === "function" ? new Blob([bytes], { type: "application/octet-stream" }) : bytes.buffer,
      };
    } else {
      throw new Error("No OCR provider is configured.");
    }
    let currentRequest;
    let retryTimer;
    let settled = false;
    let rejectPromise;
    let attempt = 0;
    const promise = new Promise((resolve, reject) => {
      rejectPromise = reject;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(retryTimer);
        callback(value);
      };
      const fail = (message) =>
        finish(reject, new Error(redactProviderDiagnostic(message, ocr.apiKey)));
      const retry = (response) => {
        if (attempt >= MAX_RETRIES || settled) return false;
        const delay = retryDelayFor(response, attempt++);
        retryTimer = setTimeout(send, delay);
        return true;
      };
      const send = () => {
        if (settled) return;
        currentRequest = GM_xmlhttpRequest({
          method: "POST",
          anonymous: true,
          timeout: REQUEST_TIMEOUT_MS,
          ...options,
          onload(response) {
            currentRequest = null;
            if (settled) return;
            let body;
            try {
              body = JSON.parse(response.responseText || "{}");
            } catch {
              body = null;
            }
            const status = Number(response.status) || 0;
            if (status < 200 || status >= 300) {
              const detail = extractErrorMessage(response.responseText);
              if (
                (status === 429 || (status >= 500 && status < 600)) &&
                !/quota|insufficient_quota|billing/i.test(detail) &&
                retry(response)
              ) {
                return;
              }
              fail(`OCR request failed (HTTP ${status}).\n${detail}`);
              return;
            }
            try {
              finish(resolve, parseOcrResponse(ocr.provider, body, imageData));
            } catch (error) {
              fail(errorMessageFor(error));
            }
          },
          onerror() {
            currentRequest = null;
            if (!retry()) fail("Could not connect to the OCR API.");
          },
          ontimeout() {
            currentRequest = null;
            if (!retry()) fail("The OCR API timed out.");
          },
          onabort: () => finish(reject, cancelledError()),
        });
      };
      send();
    });
    return {
      promise,
      abort() {
        if (settled) return;
        settled = true;
        clearTimeout(retryTimer);
        rejectPromise?.(cancelledError());
        try { currentRequest?.abort?.(); } catch { /* Already settled. */ }
      },
    };
  }
