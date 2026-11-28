  function normalizeLineBreaks(value) {
    return String(value || "")
      .replace(/\r\n?/g, "\n")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function usesIconFont(fontFamily) {
    if (!fontFamily || typeof fontFamily !== "string") return false;
    const primary = fontFamily
      .split(",")[0]
      .trim()
      .replace(/^(["'])(.*)\1$/, "$2")
      .toLowerCase();
    return ICON_FONT_NAMES.some(
      (name) => primary === name || primary.startsWith(`${name} `),
    );
  }

  function isPlainTextDocument() {
    return /^(?:text\/plain|text\/(?:x-)?markdown)$/i.test(
      document.contentType || "",
    );
  }

  function isInlineDisplay(display) {
    const value = String(display || "").trim().toLowerCase();
    if (!value) return false;
    return (
      value.startsWith("inline") ||
      /^(?:ruby|ruby-base|ruby-text|ruby-base-container|ruby-text-container)$/.test(
        value,
      )
    );
  }

  function isMathAtom(element) {
    if (!element || (element.nodeType !== 1 && !element.tagName)) return false;
    return element.localName === "math" || Boolean(element.matches?.(MATH_ATOM_SELECTOR));
  }

  function isRenderedTextNode(node, root) {
    for (
      let element = node?.tagName ? node : node?.parentElement;
      element;
      element = element.parentElement
    ) {
      // Mobile YouTube repeats the visible comment in its button's aria-label.
      if (
        element.matches?.(NON_TEXT_SELECTOR) &&
        !(
          element === root &&
          (element.matches?.(YOUTUBE_COMMENT_SELECTOR) ||
            element.classList?.contains?.(TRANSLATION_CLASS) ||
            (element.tagName === "BUTTON" &&
              !element.matches?.(
                "[hidden], [aria-hidden='true'], [data-touch-translate-ui]",
              )))
        )
      ) {
        return false;
      }
      const style = getComputedStyle(element);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        style.contentVisibility === "hidden" ||
        usesIconFont(style.fontFamily)
      ) {
        return false;
      }
      if (element === root) return true;
    }
    return false;
  }

  // Page content and rendering

  function preservesNewlines(node, root) {
    let sawWhiteSpace = false;
    for (
      let element = node?.parentElement || root;
      element;
      element = element === root ? null : element.parentElement || root
    ) {
      const whiteSpace =
        typeof getComputedStyle === "function"
          ? getComputedStyle(element)?.whiteSpace
          : "";
      if (whiteSpace) {
        sawWhiteSpace = true;
        if (/^(?:pre|pre-wrap|pre-line|break-spaces)$/i.test(whiteSpace)) {
          return true;
        }
      }
    }
    return !sawWhiteSpace && /\r?\n/.test(root?.innerText || "");
  }

  function isBlockBox(element) {
    if (!element || typeof getComputedStyle !== "function") return false;
    if (element.matches?.(POST_TEXT_SELECTOR)) return true;
    const style = getComputedStyle(element);
    const display = String(style?.display || "").trim().toLowerCase();
    if (
      style?.float === "left" &&
      normalizeText(element.textContent).length <= 2 &&
      element.nextSibling
    ) {
      return false;
    }
    if (display === "contents") {
      return element.tagName === "DIV" || FORCE_BLOCK_TAGS.has(element.tagName || "");
    }
    if (display && !isInlineDisplay(display)) return true;
    return FORCE_BLOCK_TAGS.has(String(element.tagName || "").toUpperCase());
  }

  function nearestBlockAncestor(node, root) {
    for (
      let element = node?.parentElement;
      element && element !== root;
      element = element.parentElement
    ) {
      if (isBlockBox(element)) return element;
    }
    return root;
  }

  function isBareSpan(element) {
    return (
      element?.tagName === "SPAN" &&
      typeof element.getAttribute === "function" &&
      !element.getAttribute("style") &&
      !element.getAttribute("class") &&
      !element.className
    );
  }

  function inlineAncestors(node, root) {
    const stop = nearestBlockAncestor(node, root);
    const chain = [];
    for (
      let element = node?.parentElement;
      element && element !== stop && element !== root;
      element = element.parentElement
    ) {
      if (!isBlockBox(element) && !isBareSpan(element)) chain.unshift(element);
    }
    return { chain, stop };
  }

  function extractInlineStructureFromNodes(nodes, root) {
    if (!nodes.length) {
      return {
        container: root,
        plainText: "",
        requestText: "",
        wrappers: [],
        atoms: [],
      };
    }
    const entries = [];
    const textEntries = [];
    for (const node of nodes) {
      if (node?.tagName === "BR") {
        entries.push({ node, isBreak: true, ...inlineAncestors(node, root) });
        continue;
      }
      if (isMathAtom(node)) {
        const entry = { node, isAtom: true, ...inlineAncestors(node, root) };
        entries.push(entry);
        textEntries.push(entry);
        continue;
      }
      const keepNewlines = preservesNewlines(node, root);
      const value = keepNewlines
        ? normalizeLineBreaks(node.nodeValue)
        : normalizeText(node.nodeValue);
      if (value) {
        const entry = { node, isBreak: false, ...inlineAncestors(node, root) };
        entries.push(entry);
        textEntries.push(entry);
      }
    }
    if (!textEntries.length) {
      return {
        container: root,
        plainText: "",
        requestText: "",
        wrappers: [],
        atoms: [],
      };
    }

    const stopBlock = textEntries[0].stop;
    const singleStop = entries.every((entry) => entry.stop === stopBlock);
    let commonPrefix = 0;
    if (singleStop) {
      const firstChain = textEntries[0].chain;
      while (
        commonPrefix < firstChain.length &&
        textEntries.every(
          (entry) => entry.chain[commonPrefix] === firstChain[commonPrefix],
        )
      ) {
        commonPrefix += 1;
      }
    }
    const container =
      commonPrefix > 0
        ? textEntries[0].chain[commonPrefix - 1]
        : singleStop
          ? stopBlock
          : root;

    const counts = new Map();
    for (const entry of textEntries) {
      entry.trimmedChain = entry.chain.slice(commonPrefix);
      for (const ancestor of entry.trimmedChain) {
        counts.set(ancestor, (counts.get(ancestor) || 0) + 1);
      }
    }

    const unitsByNode = new Map();
    for (const entry of textEntries) {
      const units = [];
      for (const ancestor of entry.trimmedChain) {
        const prev = units[units.length - 1];
        if (prev && counts.get(prev.key) === counts.get(ancestor)) {
          prev.elements.push(ancestor);
        } else {
          units.push({ key: ancestor, elements: [ancestor] });
        }
      }
      unitsByNode.set(entry.node, units);
    }

    const wrappers = [];
    const atoms = [];
    const openUnits = [];
    let plainResult = "";
    let taggedResult = "";
    let previousText = null;
    let previousValue = "";

    const closeOpenUnits = (targetLength = 0) => {
      while (openUnits.length > targetLength) {
        const closed = openUnits.pop();
        taggedResult += `</${closed.id}>`;
      }
    };

    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index];
      if (node?.tagName === "BR") {
        if (plainResult && !plainResult.endsWith("\n\n")) {
          closeOpenUnits(0);
          plainResult = `${plainResult.replace(/ +$/, "")}\n`;
          taggedResult = `${taggedResult.replace(/ +$/, "")}\n`;
        }
        continue;
      }
      if (isMathAtom(node)) {
        const atomIndex = atoms.push(node) - 1;
        const token = `⟪${atomIndex}⟫`;
        const plainAtom = normalizeText(node.textContent || "") || token;
        const sep = plainResult && !/\s$/.test(plainResult) ? " " : "";
        closeOpenUnits(0);
        plainResult += sep + plainAtom;
        taggedResult += sep + token;
        previousText = node;
        previousValue = plainAtom;
        continue;
      }
      const rawValue = String(node?.nodeValue || "");
      const keepNewlines = preservesNewlines(node, root);
      const value = keepNewlines
        ? normalizeLineBreaks(rawValue)
        : normalizeText(rawValue);
      if (!value) {
        if (keepNewlines && plainResult) {
          const breaks = (rawValue.match(/\r?\n/g) || []).length;
          if (breaks > 0) {
            closeOpenUnits(0);
            const brk = breaks >= 2 ? "\n\n" : "\n";
            plainResult = `${plainResult.replace(/ +$/, "")}${brk}`;
            taggedResult = `${taggedResult.replace(/ +$/, "")}${brk}`;
          }
        }
        continue;
      }
      let separator = "";
      if (plainResult && !plainResult.endsWith("\n")) {
        const prevBlock = previousText
          ? nearestBlockAncestor(previousText, root)
          : root;
        const currBlock = nearestBlockAncestor(node, root);
        const boundaryText =
          (previousText?.nodeValue?.match(/\s*$/)?.[0] || "") +
          (rawValue.match(/^\s*/)?.[0] || "");
        const boundaryBreaks =
          keepNewlines ||
          (previousText && preservesNewlines(previousText, root))
            ? (boundaryText.match(/\r?\n/g) || []).length
            : 0;
        if (boundaryBreaks >= 2) {
          separator = "\n\n";
        } else if (boundaryBreaks === 1) {
          separator = "\n";
        } else if (previousText && prevBlock !== currBlock) {
          separator =
            prevBlock?.tagName === "P" || currBlock?.tagName === "P"
              ? "\n\n"
              : "\n";
        } else if (
          /\s$/.test(previousText?.nodeValue || "") ||
          /^\s/.test(rawValue) ||
          (/[0-9A-Za-z]$/.test(previousValue) && /^[0-9A-Za-z]/.test(value))
        ) {
          separator = " ";
        }
      }

      const units = unitsByNode.get(node) || [];
      let common = 0;
      if (!separator.includes("\n")) {
        while (
          common < openUnits.length &&
          common < units.length &&
          openUnits[common].key === units[common].key
        ) {
          common += 1;
        }
      }
      closeOpenUnits(common);
      plainResult += separator;
      taggedResult += separator;
      for (let uIndex = common; uIndex < units.length; uIndex += 1) {
        const unit = units[uIndex];
        const id = wrappers.push(unit.elements) - 1;
        openUnits.push({ ...unit, id });
        taggedResult += `<${id}>`;
      }
      plainResult += value;
      if (value.includes("\n") && openUnits.length) {
        const parts = value.split(/(\n+)/);
        for (let pIndex = 0; pIndex < parts.length; pIndex += 1) {
          const part = parts[pIndex];
          if (pIndex % 2 === 1) {
            closeOpenUnits(0);
            taggedResult += part;
            for (const unit of units) {
              const id = wrappers.push(unit.elements) - 1;
              openUnits.push({ ...unit, id });
              taggedResult += `<${id}>`;
            }
          } else {
            taggedResult += part;
          }
        }
      } else {
        taggedResult += value;
      }
      previousText = node;
      previousValue = value;
    }
    closeOpenUnits(0);

    const plainText = normalizeLineBreaks(plainResult);
    const taggedText = normalizeLineBreaks(taggedResult);
    const plainWithAtoms = plainText;
    // shortcut: skip inline tagging past 16 segments or literal <N> text, upgrade if rich-text tables need higher limits
    if (
      !wrappers.length ||
      wrappers.length > 16 ||
      /<\/?\d+>/.test(plainText) ||
      (wrappers.length === 1 && taggedText === `<0>${plainText}</0>` && !atoms.length)
    ) {
      return {
        container,
        plainText: plainWithAtoms,
        requestText: atoms.length ? taggedText.replace(/<\/?\d+>/g, "") : plainWithAtoms,
        wrappers: [],
        atoms,
      };
    }
    return {
      container,
      plainText: plainWithAtoms,
      requestText: taggedText,
      wrappers,
      atoms,
    };
  }

  function extractInlineStructure(element) {
    const nodes = contentNodes(element);
    return extractInlineStructureFromNodes(nodes, element);
  }

  function contentNodesForRun(runNodes, root) {
    const nodes = [];
    const visit = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        if (!isRenderedTextNode(node, root)) return;
        if (
          normalizeText(node.nodeValue) ||
          (/\r?\n/.test(node.nodeValue) && preservesNewlines(node, root))
        ) {
          nodes.push(node);
        }
        return;
      }
      if (node.nodeType !== 1 && !node.tagName) return;
      if (node.tagName === "BR") {
        if (isRenderedTextNode(node, root)) nodes.push(node);
        return;
      }
      if (isMathAtom(node)) {
        if (isRenderedTextNode(node, root)) nodes.push(node);
        return;
      }
      if (node.matches?.(NON_TEXT_SELECTOR)) return;
      const style = getComputedStyle(node);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        style.contentVisibility === "hidden" ||
        usesIconFont(style.fontFamily)
      ) {
        return;
      }
      for (const child of node.childNodes || node.children || []) {
        visit(child);
      }
    };
    for (const node of runNodes) visit(node);
    return nodes;
  }

  function contentNodes(element) {
    const nodes = [];
    const whatToShow =
      NodeFilter.SHOW_TEXT |
      (typeof NodeFilter.SHOW_ELEMENT === "number"
        ? NodeFilter.SHOW_ELEMENT
        : 0);
    const walker = document.createTreeWalker(element, whatToShow, {
      acceptNode: (node) => {
        if (node.tagName === "BR") {
          return isRenderedTextNode(node, element)
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT;
        }
        if (isMathAtom(node)) {
          return isRenderedTextNode(node, element)
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT;
        }
        if (node.nodeType === 1 || node.tagName) {
          if (node !== element && isMathAtom(node.parentElement)) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_SKIP ?? 3;
        }
        if (node.parentElement && node.parentElement !== element && node.parentElement.closest?.(MATH_ATOM_SELECTOR)) {
          return NodeFilter.FILTER_REJECT;
        }
        if (!isRenderedTextNode(node, element)) {
          return NodeFilter.FILTER_REJECT;
        }
        if (normalizeText(node.nodeValue)) {
          return NodeFilter.FILTER_ACCEPT;
        }
        return /\r?\n/.test(node.nodeValue) && preservesNewlines(node, element)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT;
      },
    });
    while (walker.nextNode()) nodes.push(walker.currentNode);
    return nodes;
  }

  let inlineStructureCache = new WeakMap();
  let inlineStructureClearScheduled = false;

  function cachedInlineStructure(element) {
    const textContent = element.textContent;
    const cached = inlineStructureCache.get(element);
    if (cached && cached.textContent === textContent) return cached.structure;
    const structure = extractInlineStructure(element);
    inlineStructureCache.set(element, { textContent, structure });
    if (!inlineStructureClearScheduled) {
      inlineStructureClearScheduled = true;
      queueMicrotask(() => {
        inlineStructureCache = new WeakMap();
        inlineStructureClearScheduled = false;
      });
    }
    return structure;
  }

  function sourceText(element) {
    if (!element) return "";
    if (element.kind === "run") return element.text || "";
    if (element.kind === "virtual") return element.text || "";
    if (typeof Node === "function" && element instanceof Node) {
      if (!String(element.textContent || "").trim()) return "";
      return cachedInlineStructure(element).plainText;
    }
    const raw = normalizeLineBreaks(element?.innerText ?? element?.textContent);
    if (!raw) return "";
    if (Array.isArray(element?.textNodes)) {
      return extractInlineStructure(element).plainText;
    }
    return raw;
  }

  function translationRequestFor(target, text) {
    if (target?.kind === "run") {
      return {
        requestText: target.requestText || target.text || text,
        segmentCount: target.wrappers?.length || 0,
        atoms: target.atoms || [],
      };
    }
    if (target?.kind === "virtual") {
      return {
        requestText: target.text || text,
        segmentCount: 0,
        atoms: [],
      };
    }
    const { requestText, wrappers, atoms } =
      typeof Node === "function" && target instanceof Node
        ? cachedInlineStructure(target)
        : extractInlineStructure(target);
    return {
      requestText: requestText || text,
      segmentCount: wrappers.length,
      atoms,
    };
  }

  function recordMatchesElement(record, settings, contextKey = "") {
    if (record.unit?.kind === "run") {
      return record.unit.nodes.some((node) => node.isConnected);
    }
    if (record.unit?.kind === "virtual") {
      return Boolean(record.element?.isConnected);
    }
    const text = sourceText(record.element);
    if (text !== record.text) return false;
    const { requestText } = translationRequestFor(record.element, text);
    return hashCacheKey(requestText, settings, contextKey) === record.formatKey;
  }

  function translationAnchor(source) {
    // Avoid clipping and keep the note outside mobile's labelled button.
    return source.matches?.(YOUTUBE_COMMENT_SELECTOR)
      ? source.closest("ytd-expander, ytm-comment-renderer") || source
      : source;
  }

  function shouldInsertTranslationInside(anchor) {
    if (/^(?:TD|TH|CAPTION|SUMMARY)$/i.test(anchor?.tagName || "")) return true;
    const parent = anchor?.parentElement;
    if (!parent || typeof getComputedStyle !== "function") return false;
    const style = getComputedStyle(parent);
    const display = String(style?.display || "");
    if (/^(?:flex|inline-flex)$/i.test(display)) {
      return !/^column/i.test(String(style.flexDirection || ""));
    }
    if (/^(?:grid|inline-grid)$/i.test(display)) {
      const cols = String(style.gridTemplateColumns || "").trim();
      return Boolean(cols && cols !== "none" && cols.split(/\s+/).length > 1);
    }
    return false;
  }

  function translationAfter(source) {
    if (!source) return null;
    if (source.hasAttribute?.(SWAPPED_ATTR) || swappedStates.has(source)) {
      return source;
    }
    const anchor = translationAnchor(source);
    const next = anchor.nextElementSibling;
    if (next?.classList?.contains?.(TRANSLATION_CLASS)) return next;
    const children = anchor?.children;
    if (children) {
      for (let i = children.length - 1; i >= 0; i -= 1) {
        if (children[i]?.classList?.contains?.(TRANSLATION_CLASS)) {
          return children[i];
        }
      }
    }
    return null;
  }

  function indicatorFor(element) {
    const indicator = element && indicators.get(element);
    if (indicator?.isConnected) return indicator;
    if (element) indicators.delete(element);
    return null;
  }

  function showIndicator(
    element,
    state,
    progress = 0,
    action = "",
    ready = false,
  ) {
    if (!element?.isConnected) return null;
    let indicator = indicatorFor(element);
    if (state === "loading" && indicator?.dataset.state !== "loading") {
      removeIndicator(element);
      indicator = null;
    }
    const created = !indicator;
    if (!indicator) {
      indicator = document.createElement("span");
      indicator.className = INDICATOR_CLASS;
      indicator.setAttribute("aria-hidden", "true");
      indicators.set(element, indicator);
    }
    if (indicator.parentElement !== element) element.append(indicator);
    if (created) indicator.style.color = getComputedStyle(element).color;
    indicator.dataset.state = state;
    if (state === "gesture") {
      indicator.dataset.action = action;
      indicator.dataset.ready = String(ready);
      indicator.style.setProperty(
        "--touch-translate-progress",
        `${Math.max(0, Math.min(1, progress)) * 360}deg`,
      );
    } else {
      delete indicator.dataset.action;
      delete indicator.dataset.ready;
      indicator.style.removeProperty("--touch-translate-progress");
    }
    return indicator;
  }

  function removeIndicator(element, state) {
    const indicator = indicatorFor(element);
    if (indicator && (!state || indicator.dataset.state === state)) {
      indicators.delete(element);
      indicator.remove();
    }
  }

  function hasValidInlineSegments(segments, wrapperCount) {
    if (!Array.isArray(segments) || !segments.length || !wrapperCount) {
      return false;
    }
    let sawTag = false;
    const check = (items) =>
      items.every((item) => {
        if (typeof item === "string") return true;
        if (
          !item ||
          typeof item.index !== "number" ||
          item.index < 0 ||
          item.index >= wrapperCount ||
          !Array.isArray(item.children)
        ) {
          return false;
        }
        sawTag = true;
        return check(item.children);
      });
    return check(segments) && sawTag;
  }

  function appendTextWithBreaksAndAtoms(parts, text, atoms = []) {
    if (!atoms?.length || !/⟪\d+⟫/.test(text)) {
      appendTextWithBreaks(parts, text);
      return;
    }
    const pieces = String(text || "").split(/(⟪\d+⟫)/g);
    for (const piece of pieces) {
      const atomMatch = /^⟪(\d+)⟫$/.exec(piece);
      if (atomMatch) {
        const atom = atoms[Number(atomMatch[1])];
        if (atom?.cloneNode) {
          parts.push(atom.cloneNode(true));
          continue;
        }
      }
      if (piece) appendTextWithBreaks(parts, piece);
    }
  }

  function renderInlineSegments(container, segments, wrappers, atoms = []) {
    const buildNodes = (items) => {
      const parts = [];
      for (const item of items) {
        if (typeof item === "string") {
          appendTextWithBreaksAndAtoms(parts, item, atoms);
          continue;
        }
        const chain = wrappers[item.index];
        let outer = null;
        let inner = null;
        for (const sourceElement of chain) {
          const clone = sourceElement.tagName?.includes("-")
            ? document.createElement("span")
            : sourceElement.cloneNode(false);
          if (sourceElement.tagName?.includes("-")) {
            clone.className = sourceElement.className;
            clone.style.cssText = sourceElement.style.cssText;
          }
          if (!outer) outer = clone;
          else inner.append(clone);
          inner = clone;
        }
        inner.append(...buildNodes(item.children));
        parts.push(outer);
      }
      return parts;
    };
    container.replaceChildren(...buildNodes(segments));
  }

  function sanitizeTranslatedClone(translated) {
    translated
      .querySelectorAll(NON_TEXT_SELECTOR)
      .forEach((node) => node.remove());
    const unsafeAttributes = new Set([
      "id",
      "name",
      "role",
      "href",
      "src",
      "srcset",
      "action",
      "formaction",
      "target",
      "rel",
      "download",
      "tabindex",
      "contenteditable",
      "autofocus",
      "for",
    ]);
    for (const element of [translated, ...translated.querySelectorAll("*")]) {
      if (
        element !== translated &&
        element.tagName?.includes("-") &&
        typeof element.replaceWith === "function"
      ) {
        const span = document.createElement("span");
        span.className = element.className;
        span.style.cssText = element.style.cssText;
        span.append(...Array.from(element.childNodes || []));
        element.replaceWith(span);
        continue;
      }
      const keepLink =
        element.tagName === "A" && isSafeHref(element.getAttribute("href"));
      for (const attribute of Array.from(element.attributes || [])) {
        const name = attribute.name.toLowerCase();
        if (
          keepLink &&
          (name === "href" || name === "target" || name === "rel")
        ) {
          continue;
        }
        if (
          unsafeAttributes.has(name) ||
          name.startsWith("aria-") ||
          name.startsWith("on")
        ) {
          element.removeAttribute(attribute.name);
        }
      }
      if (
        keepLink &&
        /^_blank$/i.test(element.getAttribute("target") || "")
      ) {
        const rel = new Set(
          String(element.getAttribute("rel") || "")
            .split(/\s+/)
            .filter(Boolean),
        );
        rel.add("noopener");
        rel.add("noreferrer");
        element.setAttribute("rel", [...rel].join(" "));
      }
    }
  }

  function insertTranslation(source, result, translations) {
    if (!source?.isConnected || translationAfter(source)) return null;
    const translation =
      typeof result === "string" ? result : result?.translation;
    if (!normalizeText(translation)) return null;

    const anchor = translationAnchor(source);
    const insertInside =
      anchor === source && shouldInsertTranslationInside(anchor);
    // A custom element clone can rerender itself and erase the translation;
    // table cells and flex/grid items insert a clean inner div instead of adding siblings.
    const usePlainDiv = source.tagName?.includes("-") || insertInside;
    const translated = usePlainDiv
      ? document.createElement("div")
      : source.cloneNode(true);
    if (usePlainDiv) {
      if (!insertInside) {
        translated.className = source.className || "";
        translated.style.cssText = source.style?.cssText || "";
      }
      translated.append(
        ...Array.from(
          source.childNodes || source.children || [],
          (node) => node.cloneNode(true),
        ),
      );
    }
    sanitizeTranslatedClone(translated);
    translated.classList.add(TRANSLATION_CLASS);
    translated.setAttribute("dir", "auto");
    translated.setAttribute("role", "note");
    const animateIn = !globalThis.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (animateIn) translated.style.setProperty("opacity", "0", "important");

    if (!insertInside && (anchor !== source || source.tagName?.includes("-"))) {
      const style = getComputedStyle(source);
      translated.style.font = style.font;
      translated.style.color = style.color;
    }
    if (insertInside) anchor.append(translated);
    else anchor.insertAdjacentElement("afterend", translated);
    translations?.add(translated);
    const { container, wrappers } = extractInlineStructure(translated);
    const { atoms = [] } =
      typeof Node === "function" && source instanceof Node
        ? cachedInlineStructure(source)
        : {};
    const segments = Array.isArray(result?.segments) ? result.segments : null;
    if (hasValidInlineSegments(segments, wrappers.length)) {
      renderInlineSegments(container, segments, wrappers, atoms);
    } else if (atoms.length && /⟪\d+⟫/.test(translation)) {
      const parts = [];
      appendTextWithBreaksAndAtoms(parts, translation, atoms);
      container.replaceChildren(...parts);
    } else {
      assembleTranslatedContent(container, translation);
    }
    if (animateIn) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (translated.isConnected && !removingTranslations.has(translated)) {
            translated.style.removeProperty("opacity");
          }
        });
      });
    }
    return translated;
  }

  function liftInsertionAnchor(node, root) {
    let cur = node;
    while (cur && cur.parentElement && cur.parentElement !== root) {
      const parent = cur.parentElement;
      if (isBlockBox(parent)) break;
      let hasFollowing = false;
      for (let sib = cur.nextSibling; sib; sib = sib.nextSibling) {
        if (sib.nodeType === 3 && !normalizeText(sib.nodeValue)) continue;
        if (sib.nodeType === 1 && sib.classList?.contains(TRANSLATION_CLASS)) continue;
        hasFollowing = true;
        break;
      }
      if (hasFollowing) break;
      cur = parent;
    }
    return cur;
  }

  function insertRunTranslation(unit, result, translations) {
    const rawLast = [...(unit.nodes || [])].reverse().find((n) => n?.isConnected);
    if (!rawLast?.parentNode) return null;
    const anchorNode = liftInsertionAnchor(rawLast, unit.element) || rawLast;
    if (!anchorNode?.parentNode) return null;
    if (
      anchorNode.nextSibling?.nodeType === 1 &&
      anchorNode.nextSibling.classList?.contains(TRANSLATION_CLASS)
    ) {
      return null;
    }
    const translation =
      typeof result === "string" ? result : result?.translation;
    if (!normalizeText(translation)) return null;

    const translated = document.createElement("div");
    translated.className = TRANSLATION_CLASS;
    const parentStyle =
      typeof getComputedStyle === "function" ? getComputedStyle(unit.element) : null;
    const isRowFlex =
      /^(?:flex|inline-flex)$/i.test(String(parentStyle?.display || "")) &&
      !/^column/i.test(String(parentStyle?.flexDirection || ""));
    translated.dataset.inlineRun = isRowFlex ? "inline" : "true";
    translated.setAttribute("dir", "auto");
    translated.setAttribute("role", "note");
    const segments = Array.isArray(result?.segments) ? result.segments : null;
    if (
      hasValidInlineSegments(segments, unit.wrappers?.length || 0) &&
      unit.wrappers?.length
    ) {
      renderInlineSegments(
        translated,
        segments,
        unit.wrappers,
        unit.atoms || [],
      );
    } else if (unit.atoms?.length && /⟪\d+⟫/.test(translation)) {
      const parts = [];
      appendTextWithBreaksAndAtoms(parts, translation, unit.atoms);
      translated.replaceChildren(...parts);
    } else {
      assembleTranslatedContent(translated, translation);
    }
    anchorNode.parentNode.insertBefore(translated, anchorNode.nextSibling);
    translations?.add(translated);
    unit.translationEl = translated;
    return translated;
  }

  function collectTextNodesForSwap(nodes, root) {
    const out = [];
    const visit = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        if (isRenderedTextNode(node, root) && normalizeText(node.nodeValue)) {
          out.push(node);
        }
        return;
      }
      if (node.nodeType !== 1 && !node.tagName) return;
      if ((node !== root && node.matches?.(NON_TEXT_SELECTOR)) || isMathAtom(node)) return;
      const style = getComputedStyle(node);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        style.contentVisibility === "hidden" ||
        usesIconFont(style.fontFamily)
      ) {
        return;
      }
      for (const child of node.childNodes || node.children || []) {
        visit(child);
      }
    };
    for (const node of nodes) visit(node);
    return out;
  }

  function isMonotonicSegments(segments, expectedCount) {
    if (!Array.isArray(segments) || !expectedCount) return false;
    const order = [];
    const walk = (items) => {
      for (const item of items) {
        if (typeof item === "string") continue;
        order.push(item.index);
        walk(item.children);
      }
    };
    walk(segments);
    if (order.length !== expectedCount) return false;
    return order.every((value, idx) => value === idx);
  }

  const swappedRefCounts = new WeakMap();

  function applyTranslationOnly(unit, result, swappedSet) {
    const element = unit.element || unit;
    if (!element?.isConnected) return null;
    const translation =
      typeof result === "string" ? result : result?.translation;
    if (!normalizeText(translation)) return null;
    const isSubUnit = unit.kind === "run" || unit.kind === "virtual";
    const stateKey = isSubUnit ? unit : element;
    if (swappedStates.has(stateKey)) return stateKey;

    const targetNodes = isSubUnit
      ? collectTextNodesForSwap(unit.nodes, element)
      : collectTextNodesForSwap([element], element);
    if (!targetNodes.length) {
      // Mock element fallback (textNodes array in tests)
      if (!isSubUnit && Array.isArray(element.textNodes) && element.textNodes.length) {
        const snapshots = element.textNodes.map((node) => ({
          node,
          originalValue: node.nodeValue,
        }));
        swappedStates.set(element, {
          element,
          snapshots,
          prevDir: element.getAttribute("dir"),
          sourceText: sourceText(element),
        });
        swappedRefCounts.set(element, (swappedRefCounts.get(element) || 0) + 1);
        element.setAttribute(SWAPPED_ATTR, "");
        element.setAttribute("dir", "auto");
        element.textNodes[0].nodeValue = translation;
        for (let i = 1; i < element.textNodes.length; i++) {
          element.textNodes[i].nodeValue = "";
        }
        swappedSet?.add(element);
        return element;
      }
      return null;
    }

    const snapshots = targetNodes.map((node) => ({
      node,
      originalValue: node.nodeValue,
    }));

    const { container, wrappers, atoms } =
      isSubUnit
        ? {
            container: element,
            wrappers: unit.wrappers || [],
            atoms: unit.atoms || [],
          }
        : extractInlineStructure(element);
    const segments = Array.isArray(result?.segments) ? result.segments : null;
    let savedChildNodes = null;

    if (
      !isSubUnit &&
      wrappers.length &&
      hasValidInlineSegments(segments, wrappers.length)
    ) {
      if (isMonotonicSegments(segments, wrappers.length)) {
        // Monotonic wrappers: mutate text inside each wrapper chain + gaps without removing framework nodes.
        const usedNodes = new Set();
        const assignItems = (items) => {
          const textBuf = [];
          for (const item of items) {
            if (typeof item === "string") {
              textBuf.push(item);
              continue;
            }
            const wrapperEl = wrappers[item.index]?.[0];
            const innerTexts = wrapperEl
              ? collectTextNodesForSwap([wrapperEl], wrapperEl)
              : [];
            const innerStr = inlineSegmentText(item.children);
            if (innerTexts.length) {
              innerTexts[0].nodeValue = innerStr;
              usedNodes.add(innerTexts[0]);
              for (let k = 1; k < innerTexts.length; k++) {
                innerTexts[k].nodeValue = "";
                usedNodes.add(innerTexts[k]);
              }
            }
            textBuf.push("__WRAP__");
          }
          return textBuf;
        };
        const gapParts = assignItems(segments).join("").split("__WRAP__");
        const outerTexts = targetNodes.filter((n) => !usedNodes.has(n));
        if (outerTexts.length && gapParts.some(Boolean)) {
          outerTexts.forEach((node, i) => {
            node.nodeValue =
              i < gapParts.length
                ? i === outerTexts.length - 1
                  ? gapParts.slice(i).join("")
                  : gapParts[i]
                : "";
          });
        } else if (usedNodes.size === 0) {
          targetNodes[0].nodeValue = translation;
          for (let i = 1; i < targetNodes.length; i++) targetNodes[i].nodeValue = "";
        }
      } else {
        // Reordered inline wrappers: snapshot original childNodes and render reordered segments.
        savedChildNodes = Array.from(container.childNodes || []);
        renderInlineSegments(container, segments, wrappers, atoms);
      }
    } else {
      targetNodes[0].nodeValue = translation;
      for (let i = 1; i < targetNodes.length; i++) {
        targetNodes[i].nodeValue = "";
      }
    }

    swappedStates.set(stateKey, {
      element,
      container: savedChildNodes ? container : null,
      savedChildNodes,
      snapshots,
      prevDir: element.getAttribute?.("dir") ?? null,
      sourceText: sourceText(unit),
    });
    swappedRefCounts.set(element, (swappedRefCounts.get(element) || 0) + 1);
    element.setAttribute?.(SWAPPED_ATTR, "");
    element.setAttribute?.("dir", "auto");
    swappedSet?.add(stateKey);
    return stateKey;
  }

  function restoreTranslationOnly(target) {
    const state = swappedStates.get(target);
    if (!state) return false;
    swappedStates.delete(target);
    if (state.container && state.savedChildNodes) {
      state.container.replaceChildren(...state.savedChildNodes);
    }
    for (const { node, originalValue } of state.snapshots) {
      node.nodeValue = originalValue;
    }
    const element = state.element;
    const remaining = Math.max(0, (swappedRefCounts.get(element) || 1) - 1);
    if (remaining === 0) swappedRefCounts.delete(element);
    else swappedRefCounts.set(element, remaining);
    if (element?.isConnected && remaining === 0) {
      element.removeAttribute?.(SWAPPED_ATTR);
      if (state.prevDir === null) element.removeAttribute?.("dir");
      else element.setAttribute?.("dir", state.prevDir);
    }
    return true;
  }

  function removeTranslation(element) {
    if (!element) return;
    if (restoreTranslationOnly(element)) return;
    if (!element.isConnected || removingTranslations.has(element)) return;
    if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      element.remove();
      return;
    }
    removingTranslations.add(element);
    element.style.setProperty(
      "transition",
      "opacity 140ms ease-in",
      "important",
    );
    element.style.setProperty("opacity", "0", "important");
    setTimeout(() => element.remove(), 140);
  }

  function pageContentRoots() {
    const main = [...document.querySelectorAll(CONTENT_ROOT_SELECTOR)].filter(
      isVisible,
    );
    if (main.length) return main;
    const articles = [...document.querySelectorAll("article")].filter(isVisible);
    return articles.length
      ? articles
      : [document.body || document.documentElement];
  }

  function isChineseText(value) {
    const text = normalizeText(value);
    if (
      !text ||
      /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)
    ) {
      return false;
    }
    const letters = text.match(/\p{L}/gu);
    if (!letters?.length) return false;
    const han = text.match(/\p{Script=Han}/gu) || [];
    if (han.length < 2 || han.length / letters.length < 0.6) return false;
    return (
      han.length >= 12 ||
      /[的了是在有不這这个們们為为與与對对從从給给讓让把被沒没很就還还說说會会要能可]/u.test(
        text,
      )
    );
  }

  function proseLooksLikeHeadlineOrSentence(text) {
    if (text.length >= 40 || /[.!?。！？:：,，;；]/.test(text)) return true;
    const cjk = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || [];
    if (cjk.length >= 6) return true;
    const words = text.split(/\s+/).filter((w) => /\p{L}/u.test(w));
    return words.length >= 4;
  }

  function isUsefulPageBlock(element, text, targetLanguage = "") {
    const chrome = element?.matches?.(YOUTUBE_COMMENT_SELECTOR)
      ? element.parentElement?.closest?.(PAGE_CHROME_SELECTOR)
      : element?.closest?.(PAGE_CHROME_SELECTOR);
    if (
      !pageTextLooksUseful(text) ||
      chrome ||
      (isChineseLanguage(targetLanguage) && isChineseText(text))
    ) {
      return false;
    }
    const outerChrome = element?.closest?.("header, footer");
    if (
      outerChrome &&
      !outerChrome.closest?.("article, main, [role='main'], dialog, [role='dialog']")
    ) {
      return false;
    }
    if (element?.matches?.(TITLE_BLOCK_SELECTOR)) return true;
    const linkedCharacters = element?.closest?.("a")
      ? text.length
      : [...(element?.querySelectorAll?.("a") || [])].reduce(
        (sum, link) => sum + sourceText(link).length,
        0,
      );
    if (text.length >= 160 || linkedCharacters / text.length <= 0.8) return true;
    return proseLooksLikeHeadlineOrSentence(text);
  }

  function isTranslatablePageBlock(element, roots, text, targetLanguage = "") {
    if (
      !element?.isConnected ||
      isSuiteUi(element) ||
      !roots.some((root) => root.contains(element)) ||
      element.closest?.(`.${TRANSLATION_CLASS}`) ||
      element.parentElement?.closest?.(POST_TEXT_SELECTOR) ||
      (!element.matches?.(POST_TEXT_SELECTOR) && element.querySelector?.(BLOCK_SELECTOR)) ||
      (!element.matches?.(TITLE_BLOCK_SELECTOR) &&
        !element.matches?.(POST_TEXT_SELECTOR) &&
        hasNestedTextBlock(element)) ||
      translationAfter(element) ||
      !isVisible(element)
    ) {
      return false;
    }
    return isUsefulPageBlock(element, text ?? sourceText(element), targetLanguage);
  }

  function isWalkBlockedElement(element, { pageMode = true, onBlocked } = {}) {
    if (!element || (element.nodeType !== 1 && !element.tagName)) return true;
    if (
      element.matches?.(
        "[data-touch-translate-ui], [class*='touch-image-translate__'], [class*='touch-youtube-translate__']",
      ) ||
      element.classList?.contains(TRANSLATION_CLASS) ||
      element.classList?.contains(INDICATOR_CLASS)
    ) {
      return true;
    }
    if (element.tagName === "PRE") {
      const allowPlainPre =
        pageMode && isPlainTextDocument() && !element.closest?.("article, main, nav");
      if (!allowPlainPre) return true;
    } else if (DONT_WALK_TAGS.has(element.tagName)) {
      return true;
    }
    if (
      element.getAttribute?.("hidden")?.toLowerCase() === "until-found" ||
      element.getAttribute?.("aria-hidden") === "true" ||
      element.classList?.contains("sr-only") ||
      element.classList?.contains("visually-hidden") ||
      /(?:^|\s)(?:screen-reader|visually-hidden)/i.test(element.className || "") ||
      element.isContentEditable ||
      element.getAttribute?.("contenteditable") === "true"
    ) {
      return true;
    }
    if (pageMode) {
      if (
        element.matches?.(PAGE_CHROME_SELECTOR) &&
        !element.matches?.(YOUTUBE_COMMENT_SELECTOR)
      ) {
        return true;
      }
      if (
        (element.tagName === "HEADER" || element.tagName === "FOOTER") &&
        !element.closest?.("article, main, [role='main'], dialog, [role='dialog']")
      ) {
        return true;
      }
      if (
        (element.tagName === "BUTTON" || element.getAttribute?.("role") === "button") &&
        !element.matches?.(YOUTUBE_COMMENT_SELECTOR) &&
        !element.querySelector?.(POST_TEXT_SELECTOR)
      ) {
        const btnText = normalizeText(element.textContent);
        if (
          btnText.length < 48 &&
          !/[.!?。！？\n]/.test(btnText) &&
          !hasNestedTextBlock(element)
        ) {
          return true;
        }
      }
    }
    const style = typeof getComputedStyle === "function" ? getComputedStyle(element) : null;
    if (style) {
      if (usesIconFont(style.fontFamily)) return true;
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        style.contentVisibility === "hidden"
      ) {
        onBlocked?.(element);
        return true;
      }
    }
    return false;
  }

  function buildRunUnit(runNodes, containerElement, targetLanguage) {
    const content = contentNodesForRun(runNodes, containerElement);
    if (!content.length) return null;
    const structure = extractInlineStructureFromNodes(content, containerElement);
    const text = structure.plainText;
    if (!text || !isUsefulPageBlock(containerElement, text, targetLanguage)) {
      return null;
    }
    return {
      kind: "run",
      element: containerElement,
      nodes: [...runNodes],
      text,
      requestText: structure.requestText || text,
      wrappers: structure.wrappers,
      atoms: structure.atoms,
      segmentCount: structure.wrappers.length,
    };
  }

  function* walkUnitsGenerator(element, { pageMode = true, targetLanguage = "", onBlocked, walkId = "" } = {}) {
    yield;
    if (isWalkBlockedElement(element, { pageMode, onBlocked })) {
      return { hasBlockDescendant: false, units: [] };
    }
    if (walkId && element.setAttribute) {
      element.setAttribute(WALKED_ATTR, walkId);
    }

    const shadowUnits = [];
    if (element.shadowRoot) {
      for (const child of [...element.shadowRoot.children]) {
        const res = yield* walkUnitsGenerator(child, {
          pageMode,
          targetLanguage,
          onBlocked,
          walkId,
        });
        shadowUnits.push(...res.units);
      }
    }

    if (element.matches?.(POST_TEXT_SELECTOR)) {
      const text = sourceText(element);
      const valid = text && isUsefulPageBlock(element, text, targetLanguage) && !translationAfter(element);
      return {
        hasBlockDescendant: true,
        units: [...(valid ? [{ kind: "element", element }] : []), ...shadowUnits],
      };
    }

    const children = [...(element.childNodes?.length ? element.childNodes : element.children || [])];
    const collectedUnits = [];
    let currentRun = [];
    let hasBlockDescendant = false;

    const flushRun = () => {
      if (!currentRun.length) return;
      const runUnit = buildRunUnit(currentRun, element, targetLanguage);
      currentRun = [];
      if (runUnit) collectedUnits.push(runUnit);
    };

    for (const child of children) {
      if (child.nodeType === 3) {
        currentRun.push(child);
        continue;
      }
      if (child.nodeType !== 1 && !child.tagName) continue;
      if (isWalkBlockedElement(child, { pageMode, onBlocked })) continue;
      if (isMathAtom(child) || ATOMIC_INLINE_TAGS.has(child.tagName)) {
        currentRun.push(child);
        continue;
      }
      const res = yield* walkUnitsGenerator(child, {
        pageMode,
        targetLanguage,
        onBlocked,
        walkId,
      });
      const childIsBlock = isBlockBox(child) || res.hasBlockDescendant;
      if (childIsBlock) {
        hasBlockDescendant = true;
        flushRun();
        collectedUnits.push(...res.units);
      } else {
        currentRun.push(child);
      }
    }

    const isDocumentShell =
      element === document.body || element === document.documentElement;
    if (hasBlockDescendant || isDocumentShell) {
      flushRun();
      return {
        hasBlockDescendant: true,
        units: [...collectedUnits, ...shadowUnits],
      };
    }

    if (isBlockBox(element)) {
      const text = sourceText(element);
      const valid =
        text &&
        !translationAfter(element) &&
        isUsefulPageBlock(element, text, targetLanguage);
      return {
        hasBlockDescendant: true,
        units: [...(valid ? [{ kind: "element", element }] : []), ...shadowUnits],
      };
    }

    return { hasBlockDescendant: false, units: shadowUnits };
  }

  const nowMs = () =>
    typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();

  async function collectPageUnitsChunked(root, options = {}) {
    const { budgetMs = WALK_BUDGET_MS, shouldContinue = () => true } = options;
    const gen = walkUnitsGenerator(root, options);
    let deadline = nowMs() + budgetMs;
    let ops = 0;
    let step = gen.next();
    while (!step.done) {
      ops += 1;
      if (ops % 32 === 0 && nowMs() >= deadline) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (!shouldContinue()) return null;
        deadline = nowMs() + budgetMs;
      }
      step = gen.next();
    }
    return step.value.units;
  }

  function extractVirtualParagraphUnits(element) {
    if (!element || element.nodeType !== 1) return null;
    const nodes = contentNodes(element);
    if (!nodes.length) return null;

    // Detect blank-line delimiters either via preserved \n\n in text nodes or consecutive <br><br>
    const keepNewlines = preservesNewlines(nodes[0], element);
    const segments = [];
    let current = [];
    let brStreak = 0;

    const flushSegment = () => {
      const text = extractInlineStructureFromNodes(current, element).plainText;
      if (text && pageTextLooksUseful(text)) {
        segments.push({ text, nodes: [...current] });
      }
      current = [];
    };

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (node.tagName === "BR") {
        brStreak += 1;
        if (brStreak >= 2) {
          flushSegment();
        } else {
          current.push(node);
        }
        continue;
      }
      brStreak = 0;
      const raw = String(node.nodeValue || "");
      if (keepNewlines && /\r?\n[^\S\r\n]*\r?\n/.test(raw) && typeof node.splitText === "function") {
        // Record split points only; actual DOM splitting happens right before translation
        const parts = raw.split(/(\r?\n[^\S\r\n]*\r?\n+)/);
        let offset = 0;
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          const len = part.length;
          if (p % 2 === 1) {
            flushSegment();
          } else if (normalizeLineBreaks(part)) {
            current.push({
              isTextSlice: true,
              node,
              startOffset: offset,
              endOffset: offset + len,
              nodeValue: part,
              parentElement: node.parentElement,
              tagName: node.tagName,
            });
          }
          offset += len;
        }
        continue;
      }
      current.push(node);
    }
    flushSegment();
    return segments.length >= 2 ? segments : null;
  }

  function materializeVirtualParagraphSplits(element) {
    if (virtualSplits.has(element)) return virtualSplits.get(element);
    const rawSegments = extractVirtualParagraphUnits(element);
    if (!rawSegments) return null;

    // Split text nodes from end to start so earlier offsets remain valid
    const splitTargets = new Map();
    for (const seg of rawSegments) {
      for (const item of seg.nodes) {
        if (item?.isTextSlice) {
          let list = splitTargets.get(item.node);
          if (!list) {
            list = [];
            splitTargets.set(item.node, list);
          }
          list.push(item);
        }
      }
    }

    const records = [];
    for (const [textNode, slices] of splitTargets) {
      const parent = textNode.parentNode;
      if (!parent) continue;
      const originalValue = textNode.data;
      const tails = [];
      const sorted = [...slices].sort((a, b) => b.startOffset - a.startOffset);
      for (const slice of sorted) {
        if (slice.endOffset < textNode.data.length) {
          tails.unshift(textNode.splitText(slice.endOffset));
        }
        if (slice.startOffset > 0) {
          const piece = textNode.splitText(slice.startOffset);
          tails.unshift(piece);
          slice.liveNode = piece;
        } else {
          slice.liveNode = textNode;
        }
      }
      records.push({ node: textNode, parent, originalValue, tails });
    }

    const units = rawSegments.map((seg, idx) => {
      const liveNodes = seg.nodes.map((item) => (item?.isTextSlice ? item.liveNode : item));
      return {
        kind: "virtual",
        element,
        id: idx,
        nodes: liveNodes,
        text: seg.text,
        requestText: seg.text,
        segmentCount: 0,
      };
    });
    const entry = { element, records, units };
    virtualSplits.set(element, entry);
    return entry;
  }

  function restoreVirtualSplits(element) {
    const entry = virtualSplits.get(element);
    if (!entry) return;
    virtualSplits.delete(element);
    for (const rec of entry.records) {
      for (const tail of rec.tails) {
        if (tail.parentNode) tail.remove();
      }
      if (rec.node.parentNode) rec.node.data = rec.originalValue;
    }
  }

  function trimContextTail(text, maxChars) {
    const clean = normalizeText(text);
    if (!clean || clean.length <= maxChars) return clean;
    let slice = clean.slice(-maxChars);
    const boundary = slice.search(/[.!?。！？\n]\s+|\s+/);
    if (boundary > 0 && boundary < slice.length - 20) {
      slice = slice.slice(boundary).trim();
    }
    return slice.trim();
  }

  function trimContextHead(text, maxChars) {
    const clean = normalizeText(text);
    if (!clean || clean.length <= maxChars) return clean;
    const slice = clean.slice(0, maxChars);
    const lastSpace = slice.lastIndexOf(" ");
    if (lastSpace > maxChars * 0.6) {
      return slice.slice(0, lastSpace).trim();
    }
    return slice.trim();
  }

  function extractLocalBlockContext(units, { excludeTexts = [] } = {}) {
    const targetElements = new Set();
    let anchorEl = null;
    for (const item of units || []) {
      const el = item?.element || item;
      if (el && el.nodeType === 1) {
        targetElements.add(el);
        if (!anchorEl && el.isConnected !== false) anchorEl = el;
      }
    }
    if (!anchorEl) return { heading: "", before: "", after: "" };

    const container =
      anchorEl.closest?.("article, main, [role='main'], [role='article'], section") ||
      document.body ||
      document.documentElement ||
      anchorEl.parentElement;
    if (!container) return { heading: "", before: "", after: "" };

    const excludeSet = new Set(
      (excludeTexts || []).map((t) => normalizeText(t)).filter(Boolean),
    );
    for (const el of targetElements) {
      const t = normalizeText(sourceText(el));
      if (t) excludeSet.add(t);
    }

    const entries = [];
    let firstTargetIdx = -1;
    let lastTargetIdx = -1;
    const HEADING_SEL = "h1, h2, h3, h4, [role='heading']";

    const scan = (node) => {
      if (!node || (node.nodeType !== 1 && !node.tagName)) return;
      if (targetElements.has(node)) {
        const idx = entries.length;
        entries.push({ target: true });
        if (firstTargetIdx < 0) firstTargetIdx = idx;
        lastTargetIdx = idx;
        return;
      }
      if (isWalkBlockedElement(node, { pageMode: true })) return;
      if (node.matches?.(HEADING_SEL)) {
        const text = normalizeText(sourceText(node));
        if (text) entries.push({ text, isHeading: true });
        return;
      }
      const isCandidate =
        node.matches?.(BLOCK_SELECTOR) ||
        (isBlockBox(node) && !hasNestedTextBlock(node));
      if (
        isCandidate &&
        !node.querySelector?.(BLOCK_SELECTOR) &&
        !hasNestedTextBlock(node)
      ) {
        const text = normalizeText(sourceText(node));
        if (text) entries.push({ text, isHeading: false });
        return;
      }
      for (const child of node.children || []) {
        scan(child);
      }
    };
    scan(container);

    if (firstTargetIdx < 0) return { heading: "", before: "", after: "" };

    const beforeParts = [];
    let heading = "";
    for (let i = firstTargetIdx - 1; i >= 0 && i >= firstTargetIdx - 32; i--) {
      const item = entries[i];
      if (!item || item.target) continue;
      if (item.isHeading) {
        if (!heading && !excludeSet.has(item.text)) {
          heading = trimContextHead(item.text, LOCAL_CONTEXT_HEADING_CHARS);
        }
        continue;
      }
      if (beforeParts.length < 2 && !excludeSet.has(item.text)) {
        beforeParts.unshift(item.text);
      }
      if (beforeParts.length >= 2 && heading) break;
    }

    let after = "";
    for (let i = lastTargetIdx + 1; i < entries.length && i <= lastTargetIdx + 8; i++) {
      const item = entries[i];
      if (!item || item.target || item.isHeading) continue;
      if (!excludeSet.has(item.text)) {
        after = trimContextHead(item.text, LOCAL_CONTEXT_AFTER_CHARS);
        break;
      }
    }

    const before = trimContextTail(beforeParts.join(" "), LOCAL_CONTEXT_BEFORE_CHARS);
    if (heading && (before.includes(heading) || excludeSet.has(heading))) {
      heading = "";
    }
    return { heading, before, after };
  }
