  function imageContentBox(
    naturalWidth,
    naturalHeight,
    clientWidth,
    clientHeight,
    objectFit = "fill",
    objectPosition = "50% 50%",
  ) {
    const cw = Math.max(0, Number(clientWidth) || 0);
    const ch = Math.max(0, Number(clientHeight) || 0);
    const nw = Math.max(0, Number(naturalWidth) || 0);
    const nh = Math.max(0, Number(naturalHeight) || 0);
    if (!cw || !ch || !nw || !nh) {
      return { height: ch, left: 0, top: 0, width: cw };
    }
    const fit = String(objectFit || "fill").trim().toLowerCase();
    let width = cw;
    let height = ch;
    if (["contain", "cover", "scale-down", "none"].includes(fit)) {
      let scale =
        fit === "cover"
          ? Math.max(cw / nw, ch / nh)
          : Math.min(cw / nw, ch / nh);
      if (fit === "none") scale = 1;
      if (fit === "scale-down") scale = Math.min(1, scale);
      width = nw * scale;
      height = nh * scale;
    }
    const positions =
      String(objectPosition || "50% 50%").match(/calc\([^)]*\)|[^\s]+/g) || [];
    if (/^(top|bottom)$/.test(positions[0])) {
      if (positions.length === 1) positions.unshift("50%");
      else positions.reverse();
    }
    const offset = (value, space) => {
      const position =
        {
          left: "0%",
          top: "0%",
          center: "50%",
          right: "100%",
          bottom: "100%",
        }[value] ||
        value ||
        "50%";
      const terms =
        position.replace(/\s+/g, "").match(/[+-]?(?:\d*\.)?\d+(?:%|px)/g) ||
        [];
      return terms.reduce(
        (sum, term) =>
          sum + parseFloat(term) * (term.endsWith("%") ? space / 100 : 1),
        0,
      );
    };
    return {
      height,
      left: offset(positions[0], cw - width),
      top: offset(positions[1], ch - height),
      width,
    };
  }

  function computeRegionBoxLayout(width, height, regions) {
    if (
      !Array.isArray(regions) ||
      !regions.length ||
      !(width > 4) ||
      !(height > 4)
    ) {
      return [];
    }
    const strokeWidth = clampNumber(
      Math.round(Math.min(width, height) / 360),
      2,
      4,
    );
    const labelHeight = 28;
    const roundCoord = (value) => Math.round(value * 100) / 100;
    const items = [];
    regions.forEach((region, index) => {
      const label = String(index + 1);
      const [ymin, xmin, ymax, xmax] = region.box_2d;
      const x = clampNumber(roundCoord((xmin / 1000) * width), 0, width - 1);
      const y = clampNumber(roundCoord((ymin / 1000) * height), 0, height - 1);
      const boxWidth = clampNumber(
        roundCoord(((xmax - xmin) / 1000) * width),
        1,
        width - x,
      );
      const boxHeight = clampNumber(
        roundCoord(((ymax - ymin) / 1000) * height),
        1,
        height - y,
      );
      const labelWidth = Math.max(
        labelHeight,
        Math.round(labelHeight * (0.72 + label.length * 0.42)),
      );
      const hasLeftSpace = x >= labelWidth + 3;
      let labelX = clampNumber(
        roundCoord(hasLeftSpace ? x - labelWidth : x),
        1,
        Math.max(1, width - labelWidth - 1),
      );
      let labelY = roundCoord(
        hasLeftSpace
          ? y
          : y >= labelHeight + 3
            ? y - labelHeight
            : y,
      );
      const maxLabelY = Math.max(1, height - labelHeight - 1);
      let nudged = false;
      for (let pass = 0; pass < 6; pass += 1) {
        const hit = items.find(
          (placed) =>
            Math.abs(labelX - placed.labelX) < (labelWidth + placed.labelWidth) / 2 + 2 &&
            Math.abs(labelY - placed.labelY) < labelHeight + 2,
        );
        if (!hit) break;
        nudged = true;
        const nextY = roundCoord(hit.labelY + labelHeight + 2);
        if (nextY <= maxLabelY) {
          labelY = nextY;
        } else {
          labelX = clampNumber(
            roundCoord(hit.labelX + hit.labelWidth + 2),
            1,
            Math.max(1, width - labelWidth - 1),
          );
          labelY = clampNumber(y, 1, maxLabelY);
        }
      }
      const fontSize = Math.round(
        labelHeight * (label.length > 1 ? 0.46 : 0.56),
      );
      items.push({
        boxHeight,
        boxWidth,
        fontSize,
        index: index + 1,
        label,
        labelHeight,
        labelWidth,
        labelX,
        labelY,
        nudged,
        strokeWidth,
        x,
        y,
      });
    });
    return items;
  }

  function clampNumber(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  // DOM helpers

  function imageAnchor(img) {
    if (!img) return null;
    const picture = img.closest?.("picture") || img;
    const link = picture.closest?.("a");
    if (link && !normalizeText(link.innerText ?? link.textContent)) return link;
    return picture;
  }

  function isTranslatableImage(img) {
    if (
      !img?.isConnected ||
      isSuiteUi(img) ||
      img.tagName !== "IMG" ||
      img.closest?.(
        `.${IMAGE_VIEWER_CLASS}, .${ERROR_DIALOG_CLASS}, .${SETTINGS_DIALOG_CLASS}, nav, menu, [role='navigation'], [role='menu'], [aria-hidden='true'], [hidden]`,
      ) ||
      !isVisible(img)
    ) {
      return false;
    }
    const src = String(img.currentSrc || img.src || "").trim();
    if (
      !src ||
      /^data:image\/svg\+xml/i.test(src) ||
      !/^(?:https?:|blob:|data:image\/)/i.test(src)
    ) {
      return false;
    }
    const rect = img.getBoundingClientRect?.();
    if (
      !rect ||
      rect.width < IMAGE_MIN_WIDTH ||
      rect.height < IMAGE_MIN_HEIGHT
    ) {
      return false;
    }
    if (
      img.complete &&
      img.naturalWidth > 0 &&
      img.naturalHeight > 0 &&
      (img.naturalWidth < 80 || img.naturalHeight < 60)
    ) {
      return false;
    }
    return true;
  }


  function isSheerBackgroundColor(color) {
    const value = String(color || "transparent").trim();
    if (!value || value === "transparent") return true;
    const alphaMatch =
      /^rgba\([^)]*,\s*([+-]?(?:\d*\.)?\d+%?)\s*\)$/i.exec(value) ||
      /\/\s*([+-]?(?:\d*\.)?\d+%?)\s*\)$/.exec(value);
    if (!alphaMatch) return false;
    const raw = alphaMatch[1];
    const alpha = raw.endsWith("%") ? parseFloat(raw) / 100 : parseFloat(raw);
    return Number.isFinite(alpha) && alpha <= 0.12;
  }

  function resolveTargetImage(target, touch) {
    if (isSuiteUi(target)) return null;
    if (
      target?.closest?.(
        `.${IMAGE_VIEWER_CLASS}, .${ERROR_DIALOG_CLASS}, .${SETTINGS_DIALOG_CLASS}`,
      )
    ) {
      return null;
    }
    const isEligibleImage = (node) =>
      Boolean(
        node?.tagName === "IMG" &&
          (isTranslatableImage(node) ||
            imageStates.get(node)?.job ||
            imageStates.get(node)?.result),
      );
    if (isEligibleImage(target)) return target;
    if (!Number.isFinite(touch?.clientX) || !Number.isFinite(touch?.clientY)) {
      return null;
    }
    const elements = typeof document.elementsFromPoint === "function"
      ? document.elementsFromPoint(touch.clientX, touch.clientY)
      : [target];
    // Document hit testing may expose only the host of a shadow tree.
    if (target && !elements.includes(target)) elements.unshift(target);
    const containsPoint = (rect) =>
      touch.clientX >= rect.left &&
      touch.clientX <= (rect.right ?? rect.left + rect.width) &&
      touch.clientY >= rect.top &&
      touch.clientY <= (rect.bottom ?? rect.top + rect.height);
    const unobstructed = (img) => {
      const ancestors = new Set();
      for (let node = img; node; node = node.assignedSlot || node.parentElement || node.getRootNode?.().host) {
        ancestors.add(node);
      }
      for (const element of elements) {
        if (element === img) return true;
        if (ancestors.has(element) || element.closest?.(`.${IMAGE_OVERLAY_CLASS}`)) continue;
        const style = getComputedStyle(element);
        if (Number(style?.opacity) === 0) continue;
        if (/^(?:img|svg|canvas|video|iframe|object|embed)$/i.test(element.tagName || "")) return false;
        const backdrop =
          style?.backdropFilter || style?.webkitBackdropFilter || "none";
        if (/blur\(/i.test(backdrop)) return false;
        const background = style?.backgroundImage || "none";
        const src = String(img.currentSrc || img.src || "");
        if (src && background.includes(src)) continue;
        const sheerBgImage =
          background === "none" ||
          (!/url\(/i.test(background) &&
            /(?:linear|radial|conic)-gradient\(/i.test(background));
        if (!isSheerBackgroundColor(style?.backgroundColor) || !sheerBgImage) {
          return false;
        }
        if (normalizeText(element.innerText ?? element.textContent)) {
          if (typeof document.createRange !== "function") return false;
          const range = document.createRange();
          for (const child of element.childNodes) {
            if (child.nodeType !== 3 || !normalizeText(child.nodeValue)) continue;
            range.selectNodeContents(child);
            if ([...range.getClientRects()].some(containsPoint)) return false;
          }
        }
      }
      return true;
    };
    for (
      let scope = target;
      scope && scope !== document.body && scope !== document.documentElement;
      scope = scope.parentElement || scope.getRootNode?.().host
    ) {
      if (scope.matches?.("main, [role='main'], [role='feed'], [role='application']")) break;
      for (const candidate of scope.querySelectorAll?.("img") || []) {
        if (!isEligibleImage(candidate)) continue;
        if (containsPoint(candidate.getBoundingClientRect()) && unobstructed(candidate)) {
          return candidate;
        }
      }
      if (scope.matches?.("article, [role='article']")) break;
    }
    return null;
  }

  function createSvgElement(tagName, attributes = {}) {
    const element =
      typeof document.createElementNS === "function"
        ? document.createElementNS("http://www.w3.org/2000/svg", tagName)
        : document.createElement(tagName);
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute?.(name, String(value));
    }
    return element;
  }

  function createImageButtonIcon() {
    const svg = createSvgElement("svg", {
      "aria-hidden": "true",
      focusable: "false",
      viewBox: "0 0 24 24",
    });
    const paths = [
      {
        d: "M5 8h7M8.5 6v2c0 2.5-1.5 4.8-3.5 6",
        fill: "none",
        stroke: "currentColor",
        "stroke-linecap": "round",
        "stroke-width": "1.8",
      },
      {
        d: "M6.5 11c.8 1.2 2 2.3 3.5 3",
        fill: "none",
        stroke: "currentColor",
        "stroke-linecap": "round",
        "stroke-width": "1.8",
      },
      {
        d: "M13 18l3-8 3 8M14 15.5h4",
        fill: "none",
        stroke: "currentColor",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "stroke-width": "1.8",
      },
    ];
    svg.append?.(...paths.map((attrs) => createSvgElement("path", attrs)));
    return svg;
  }

  function setImageButtonState(
    img,
    state,
    progress = 0,
    action = "translate",
    ready = false,
  ) {
    const record = imageStates.get(img);
    const button = record?.button;
    if (!button) return;
    button.dataset.state = state;
    if (state === "gesture") {
      const turn = Math.min(Math.max(progress, 0), 1);
      button.style?.setProperty?.(
        "--touch-image-translate-progress",
        `${Math.round(turn * 360)}deg`,
        "important",
      );
      button.dataset.action = action;
      if (ready) button.dataset.ready = "true";
      else delete button.dataset.ready;
    } else {
      delete button.dataset.action;
      delete button.dataset.ready;
      button.style?.removeProperty?.("--touch-image-translate-progress");
    }
    const labels = {
      done: "View image translation",
      error: "Retry image translation",
      gesture: "Two-finger swipe right to translate image",
      idle: "Translate image",
      loading: "Cancel image translation",
    };
    button.setAttribute("aria-label", labels[state] || labels.idle);
    button.title = labels[state] || labels.idle;
    const isIdle = state === "idle";
    button.hidden = isIdle;
    if (record?.overlay) {
      record.overlay.hidden = isIdle;
      if (!isIdle && !record.positioned) {
        syncImageOverlay(img);
      }
    }
  }

  function pinVisuals(isActive, hasSelection) {
    return {
      badgeOpacity: isActive ? "1" : hasSelection ? "0.64" : "0.94",
      boxColor: "#fbbf24",
      pinFill: isActive ? "#f59e0b" : "rgba(20, 22, 30, 0.78)",
      pinStroke: isActive ? "#ffffff" : "rgba(255, 255, 255, 0.56)",
      textColor: isActive ? "#111216" : "#ffffff",
    };
  }

  function applySpotlightToSvg(svgRoot, activeLabel = "") {
    if (!svgRoot) return;
    const active = String(activeLabel || "");
    const hasSelection = Boolean(active);
    for (const group of svgRoot.querySelectorAll?.(
      `.${IMAGE_REGION_CLASS}`,
    ) || []) {
      const region =
        group.dataset?.region || group.getAttribute?.("data-region");
      const isActive = Boolean(active && region === active);
      if (isActive) group.setAttribute?.("data-active", "true");
      else group.removeAttribute?.("data-active");
      const { boxColor, pinFill, pinStroke, badgeOpacity, textColor } =
        pinVisuals(isActive, hasSelection);
      const rects = group.querySelectorAll?.("rect") || [];
      if (rects[0]) {
        rects[0].setAttribute?.("fill", boxColor);
        rects[0].setAttribute?.("fill-opacity", isActive ? "0.16" : "0");
        rects[0].setAttribute?.("stroke", boxColor);
        rects[0].setAttribute?.("stroke-opacity", isActive ? "0.96" : "0");
      }
      if (rects[1]) {
        rects[1].setAttribute?.("fill", pinFill);
        rects[1].setAttribute?.("stroke", pinStroke);
        rects[1].setAttribute?.("opacity", badgeOpacity);
      }
      const textNode = group.querySelector?.("text");
      if (textNode) {
        textNode.setAttribute?.("fill", textColor);
        textNode.setAttribute?.("opacity", badgeOpacity);
      }
    }
  }

  function setActiveImageRegion(img, regionLabel = "", { toggle = true } = {}) {
    const state = imageStates.get(img);
    if (!state) return;
    const requested = String(regionLabel || "");
    const next =
      toggle && state.activeRegion === requested ? "" : requested;
    state.activeRegion = next;
    if (activeImageViewer?.img === img) {
      activeImageViewer.syncActiveRegion(next);
    }
  }

  function closeImageViewer(invalidateIntent = true) {
    if (invalidateIntent) imageViewerIntent += 1;
    if (!activeImageViewer) return false;
    const viewer = activeImageViewer;
    activeImageViewer = null;
    viewer.cleanup?.();
    if (typeof viewer.dialog?.close === "function" && viewer.dialog.open) {
      viewer.dialog.close();
    }
    viewer.dialog?.remove?.();
    return true;
  }

  function removeImageTranslation(img) {
    const state = imageStates.get(img);
    if (!state) return false;
    state.activeRegion = "";
    state.regions = [];
    state.result = null;
    if (activeImageViewer?.img === img) {
      closeImageViewer(false);
    }
    if (!state.job) {
      setImageButtonState(img, "idle");
    }
    return true;
  }

  function buildSpotlightSvgElement(img, width, height, regions, activeRegion) {
    const items = computeRegionBoxLayout(width, height, regions);
    if (!items.length) return null;
    const active = String(activeRegion || "");
    const hasSelection = Boolean(active);
    const svg = createSvgElement("svg", {
      class: IMAGE_REGIONS_CLASS,
      viewBox: `0 0 ${width} ${height}`,
    });
    const filterId = `${SCRIPT_PREFIX}-pin-shadow`;
    const defs = createSvgElement("defs");
    const filter = createSvgElement("filter", {
      id: filterId,
      x: "-30%",
      y: "-30%",
      width: "160%",
      height: "180%",
    });
    const dropShadow = createSvgElement("feDropShadow", {
      dx: "0",
      dy: "2",
      stdDeviation: "2.6",
      "flood-color": "#000000",
      "flood-opacity": "0.42",
    });
    filter.append?.(dropShadow);
    defs.append?.(filter);
    svg.append?.(defs);

    const groups = items.map((item) => {
      const isActive = active === item.label;
      const { boxColor, pinFill, pinStroke, badgeOpacity, textColor } =
        pinVisuals(isActive, hasSelection);
      const groupAttrs = {
        class: IMAGE_REGION_CLASS,
        "data-region": item.label,
      };
      if (isActive) groupAttrs["data-active"] = "true";
      const group = createSvgElement("g", groupAttrs);
      if (group.dataset) group.dataset.region = item.label;
      const boxRect = createSvgElement("rect", {
        fill: boxColor,
        "fill-opacity": isActive ? "0.16" : "0",
        height: item.boxHeight,
        rx: 8,
        stroke: boxColor,
        "stroke-opacity": isActive ? "0.96" : "0",
        "stroke-width": item.strokeWidth,
        width: item.boxWidth,
        x: item.x,
        y: item.y,
      });
      const labelRect = createSvgElement("rect", {
        fill: pinFill,
        filter: `url(#${filterId})`,
        height: item.labelHeight,
        opacity: badgeOpacity,
        rx: Math.round(item.labelHeight / 2),
        stroke: pinStroke,
        "stroke-width": Math.max(1.5, item.strokeWidth - 0.5),
        width: item.labelWidth,
        x: item.labelX,
        y: item.labelY,
      });
      const textY =
        item.labelY +
        item.labelHeight / 2 +
        Math.round(item.fontSize * 0.35);
      const text = createSvgElement("text", {
        fill: textColor,
        "font-family": "-apple-system, BlinkMacSystemFont, sans-serif",
        "font-size": item.fontSize,
        "font-weight": 700,
        opacity: badgeOpacity,
        "text-anchor": "middle",
        x: item.labelX + item.labelWidth / 2,
        y: textY,
      });
      text.textContent = item.label;
      const hitRect = createSvgElement("rect", {
        "aria-hidden": "true",
        fill: "transparent",
        "pointer-events": "all",
        width: 44,
        height: 44,
        x: item.labelX + (item.labelWidth - 44) / 2,
        y: item.labelY + (item.labelHeight - 44) / 2,
      });
      const pin = createSvgElement("g", {
        "data-pin-x": item.nudged ? item.labelX : item.x,
        "data-pin-y": item.nudged ? item.labelY : item.y,
      });
      pin.append?.(labelRect, text, hitRect);
      group.append?.(boxRect, pin);
      group.addEventListener?.("click", (event) => {
        event.preventDefault?.();
        event.stopPropagation?.();
        setActiveImageRegion(img, item.label, { toggle: true });
      });
      return group;
    });
    svg.append?.(...groups);
    return svg;
  }


  function syncImageOverlay(img) {
    const state = imageStates.get(img);
    if (!state?.overlay) return false;
    const src = String(img.currentSrc || img.src || "").trim();
    if (!img.isConnected || state.src !== src) {
      state.src = src;
      cancelImageJob(img);
      removeImageTranslation(img);
    }
    if (!img.isConnected) {
      state.overlay.remove?.();
      trackedImages.delete(img);
      return false;
    }
    trackedImages.add(img);
    const eligible =
      isTranslatableImage(img) ||
      Boolean(state.job) ||
      Boolean(state.result);
    if (!eligible) {
      if (!state.overlay.hidden) state.overlay.hidden = true;
      return false;
    }
    const anchor = imageAnchor(img);
    let reparented = false;
    if (
      anchor?.parentElement &&
      state.overlay.nextElementSibling !== anchor
    ) {
      anchor.insertAdjacentElement("beforebegin", state.overlay);
      reparented = true;
    }
    const isIdle =
      (state.button?.dataset?.state || "idle") === "idle" &&
      !state.job &&
      !state.result;
    if (state.button) state.button.hidden = isIdle;
    state.overlay.hidden = isIdle;
    if (isIdle) return true;
    const rect = img.getBoundingClientRect?.() || {
      height: 0,
      left: 0,
      top: 0,
      width: 0,
    };
    const imageStyle = getComputedStyle(img);
    const box = imageContentBox(
      img.naturalWidth,
      img.naturalHeight,
      rect.width,
      rect.height,
      imageStyle?.objectFit,
      imageStyle?.objectPosition,
    );
    const targetX = Number(rect.left) || 0;
    const targetY = Number(rect.top) || 0;
    const currentRect = state.overlay.getBoundingClientRect?.();
    const needsPositionUpdate =
      reparented ||
      !currentRect ||
      !state.positioned ||
      Math.abs((Number(currentRect.left) || 0) - targetX) > 0.5 ||
      Math.abs((Number(currentRect.top) || 0) - targetY) > 0.5 ||
      Math.abs((Number(currentRect.width) || 0) - rect.width) > 0.5 ||
      Math.abs((Number(currentRect.height) || 0) - rect.height) > 0.5;
    if (needsPositionUpdate) {
      let left = targetX;
      let top = targetY;
      if (currentRect) {
        if (state.positioned && !reparented) {
          left = state.left + (targetX - (Number(currentRect.left) || 0));
          top = state.top + (targetY - (Number(currentRect.top) || 0));
        } else {
          state.overlay.style?.setProperty?.("left", "0px", "important");
          state.overlay.style?.setProperty?.("top", "0px", "important");
          const originRect = state.overlay.getBoundingClientRect?.() || {
            left: 0,
            top: 0,
          };
          left = targetX - (Number(originRect.left) || 0);
          top = targetY - (Number(originRect.top) || 0);
        }
      }
      left = Math.round(left * 100) / 100;
      top = Math.round(top * 100) / 100;
      const width = Math.max(0, Math.round(rect.width * 100) / 100);
      const height = Math.max(0, Math.round(rect.height * 100) / 100);
      state.left = left;
      state.top = top;
      state.overlay.style?.setProperty?.("left", `${left}px`, "important");
      state.overlay.style?.setProperty?.("top", `${top}px`, "important");
      state.overlay.style?.setProperty?.("width", `${width}px`, "important");
      state.overlay.style?.setProperty?.("height", `${height}px`, "important");
      state.positioned = true;
    }
    const buttonTop = Math.max(8, Math.round(box.top + 8));
    const buttonRight = Math.max(
      8,
      Math.round(rect.width - (box.left + box.width) + 8),
    );
    if (state.buttonTop !== buttonTop || state.buttonRight !== buttonRight) {
      state.buttonTop = buttonTop;
      state.buttonRight = buttonRight;
      state.button?.style?.setProperty?.("top", `${buttonTop}px`, "important");
      state.button?.style?.setProperty?.(
        "right",
        `${buttonRight}px`,
        "important",
      );
    }
    return true;
  }

  function ensureImageOverlay(img) {
    if (!img?.isConnected) return null;
    let state = imageStates.get(img);
    if (!state) {
      const overlay = document.createElement("div");
      overlay.className = IMAGE_OVERLAY_CLASS;
      const button = document.createElement("button");
      button.type = "button";
      button.className = IMAGE_BUTTON_CLASS;
      button.append?.(createImageButtonIcon());
      button.addEventListener?.("click", (event) => {
        handleImageButtonClick(img, event);
      });
      overlay.append?.(button);
      state = {
        activeRegion: "",
        button,
        buttonRight: null,
        buttonTop: null,
        job: null,
        left: 0,
        overlay,
        positioned: false,
        regions: [],
        result: null,
        src: String(img.currentSrc || img.src || "").trim(),
        top: 0,
      };
      imageStates.set(img, state);
      setImageButtonState(img, "idle");
    }
    syncImageOverlay(img);
    return state;
  }

  // Image extraction & normalization

  function normalizedImageDimensions(
    width,
    height,
    maxEdge = IMAGE_MAX_EDGE,
    maxArea = IMAGE_MAX_AREA,
  ) {
    const w = Number(width) || 0;
    const h = Number(height) || 0;
    if (w <= 0 || h <= 0) return { height: 0, width: 0 };
    const scale = Math.min(
      1,
      maxEdge / Math.max(w, h),
      Math.sqrt(maxArea / (w * h)),
    );
    if (scale >= 1) {
      return { height: Math.round(h), width: Math.round(w) };
    }
    return {
      height: Math.max(1, Math.round(h * scale)),
      width: Math.max(1, Math.round(w * scale)),
    };
  }

  function parseDataUrlImage(dataUrl) {
    const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(
      String(dataUrl || "").trim(),
    );
    if (!match) return null;
    const mimeType = match[1].toLowerCase();
    const base64 = match[2].replace(/\s+/g, "");
    if (!base64) return null;
    const byteLength = Math.floor((base64.length * 3) / 4);
    return { base64, byteLength, mimeType };
  }

  function bytesToBase64(bytes) {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < view.length; i += chunkSize) {
      binary += String.fromCharCode(...view.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function detectImageMimeType(bytes, headers = "", src = "") {
    const view =
      bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (
      view.length >= 4 &&
      view[0] === 0x89 &&
      view[1] === 0x50 &&
      view[2] === 0x4e &&
      view[3] === 0x47
    ) {
      return "image/png";
    }
    if (
      view.length >= 3 &&
      view[0] === 0xff &&
      view[1] === 0xd8 &&
      view[2] === 0xff
    ) {
      return "image/jpeg";
    }
    if (
      view.length >= 12 &&
      view[0] === 0x52 &&
      view[1] === 0x49 &&
      view[2] === 0x46 &&
      view[3] === 0x46 &&
      view[8] === 0x57 &&
      view[9] === 0x45 &&
      view[10] === 0x42 &&
      view[11] === 0x50
    ) {
      return "image/webp";
    }
    if (
      view.length >= 4 &&
      view[0] === 0x47 &&
      view[1] === 0x49 &&
      view[2] === 0x46 &&
      view[3] === 0x38
    ) {
      return "image/gif";
    }
    const headerMatch = /content-type:\s*(image\/[a-z0-9.+-]+)/i.exec(
      String(headers || ""),
    );
    if (headerMatch) return headerMatch[1].toLowerCase();
    if (/\.png(?:$|[?#])/i.test(src)) return "image/png";
    if (/\.webp(?:$|[?#])/i.test(src)) return "image/webp";
    if (/\.gif(?:$|[?#])/i.test(src)) return "image/gif";
    return "image/jpeg";
  }

  function canvasHasTransparency(ctx, width, height) {
    if (typeof ctx?.getImageData !== "function") return true;
    const { data } = ctx.getImageData(0, 0, width, height);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 255) return true;
    }
    return false;
  }

  function rasterizeDrawableToBase64(drawable, width, height, opaque = false) {
    try {
      const dims = normalizedImageDimensions(width, height);
      if (!dims.width || !dims.height) return null;
      const canvas = document.createElement?.("canvas");
      if (!canvas || typeof canvas.getContext !== "function") return null;
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext("2d");
      if (!ctx || typeof ctx.drawImage !== "function") return null;
      ctx.drawImage(drawable, 0, 0, dims.width, dims.height);
      const usePng =
        !opaque && canvasHasTransparency(ctx, dims.width, dims.height);
      const dataUrl = usePng
        ? canvas.toDataURL("image/png")
        : canvas.toDataURL("image/jpeg", IMAGE_JPEG_QUALITY);
      const parsed = parseDataUrlImage(dataUrl);
      if (!parsed) return null;
      return {
        ...parsed,
        height: dims.height,
        width: dims.width,
      };
    } catch {
      return null;
    }
  }

  async function extractNormalizedImage(img, onCancelReady) {
    const src = String(img?.currentSrc || img?.src || "").trim();
    if (!src) throw new Error("Image has no source URL");
    const parsedDataUrl = parseDataUrlImage(src);
    if (parsedDataUrl) {
      if (parsedDataUrl.byteLength > IMAGE_MAX_BYTES) {
        throw new Error("Image is too large to translate (limit: 10 MB).");
      }
      if (img?.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const dims = normalizedImageDimensions(
          img.naturalWidth,
          img.naturalHeight,
        );
        if (
          dims.width === img.naturalWidth &&
          dims.height === img.naturalHeight &&
          parsedDataUrl.byteLength <= IMAGE_PASSTHROUGH_BYTES
        ) {
          return { ...parsedDataUrl, height: dims.height, width: dims.width };
        }
        const rasterized = rasterizeDrawableToBase64(
          img,
          img.naturalWidth,
          img.naturalHeight,
          parsedDataUrl.mimeType === "image/jpeg",
        );
        if (rasterized) return rasterized;
      }
      return parsedDataUrl;
    }

    if (img?.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const rasterized = rasterizeDrawableToBase64(
        img,
        img.naturalWidth,
        img.naturalHeight,
        /\.jpe?g(?:$|[?#])/i.test(src),
      );
      if (rasterized && rasterized.byteLength <= IMAGE_MAX_BYTES) {
        return rasterized;
      }
    }

    const response = await new Promise((resolve, reject) => {
      let request;
      try {
        request = GM_xmlhttpRequest({
          method: "GET",
          url: src,
          responseType: "arraybuffer",
          timeout: 30000,
          onload: resolve,
          onerror: () => reject(new Error("Could not load the image.")),
          ontimeout: () => reject(new Error("Loading the image timed out.")),
          onabort: () => reject(cancelledError()),
        });
      } catch (error) {
        reject(error);
        return;
      }
      onCancelReady?.(() => request?.abort?.());
    });

    if (response.status && (response.status < 200 || response.status >= 300)) {
      throw new Error(`Could not load the image (HTTP ${response.status}).`);
    }

    let rawBytes = null;
    const payload = response.response ?? response.responseText;
    if (ArrayBuffer.isView(payload)) {
      rawBytes = new Uint8Array(
        payload.buffer,
        payload.byteOffset,
        payload.byteLength,
      );
    } else if (
      payload instanceof ArrayBuffer ||
      Object.prototype.toString.call(payload) === "[object ArrayBuffer]" ||
      (payload &&
        typeof payload === "object" &&
        typeof payload.byteLength === "number")
    ) {
      rawBytes = new Uint8Array(payload);
    } else if (typeof Blob !== "undefined" && payload instanceof Blob) {
      if (payload.size > IMAGE_MAX_BYTES) {
        throw new Error("Image is too large to translate (limit: 10 MB).");
      }
      rawBytes = new Uint8Array(await payload.arrayBuffer());
    } else if (typeof payload === "string" && payload) {
      const parsed = parseDataUrlImage(payload);
      if (parsed) return parsed;
    }

    if (!rawBytes || !rawBytes.byteLength) {
      throw new Error("The downloaded image was empty.");
    }
    if (rawBytes.byteLength > IMAGE_MAX_BYTES) {
      throw new Error("Image is too large to translate (limit: 10 MB).");
    }

    const mimeType = detectImageMimeType(
      rawBytes,
      response.responseHeaders,
      src,
    );
    if (
      typeof createImageBitmap === "function" &&
      typeof Blob === "function"
    ) {
      try {
        const bitmap = await createImageBitmap(
          new Blob([rawBytes], { type: mimeType }),
        );
        try {
          if (bitmap.width * bitmap.height > IMAGE_MAX_PIXELS * 4) {
            throw new Error("Image dimensions are too large to translate.");
          }
          const dims = normalizedImageDimensions(bitmap.width, bitmap.height);
          if (
            dims.width === bitmap.width &&
            dims.height === bitmap.height &&
            rawBytes.byteLength <= IMAGE_PASSTHROUGH_BYTES &&
            /^image\/(?:jpeg|png|webp)$/.test(mimeType)
          ) {
            return {
              base64: bytesToBase64(rawBytes),
              byteLength: rawBytes.byteLength,
              height: bitmap.height,
              mimeType,
              width: bitmap.width,
            };
          }
          const rasterized = rasterizeDrawableToBase64(
            bitmap,
            bitmap.width,
            bitmap.height,
            mimeType === "image/jpeg",
          );
          if (rasterized) return rasterized;
        } finally {
          bitmap.close?.();
        }
      } catch (error) {
        if (/dimensions are too large/i.test(error?.message || "")) throw error;
      }
    }

    const base64 = bytesToBase64(rawBytes);
    return {
      base64,
      byteLength: rawBytes.byteLength,
      mimeType,
    };
  }
