  // Touch gestures

  let swipe = null;
  let fourFinger = null;
  let lastSwipeCommitAt = 0;

  function hasNestedTextBlock(element) {
    const descendants = Array.from(element.children || []);
    while (descendants.length) {
      const child = descendants.pop();
      if (child.matches?.(NON_TEXT_SELECTOR)) continue;
      const style = getComputedStyle(child);
      if (style.display === "none" || style.visibility === "hidden") continue;
      if (sourceText(child).length < 2) continue;
      if (
        child.matches?.(BLOCK_SELECTOR) ||
        (style.display !== "contents" && !isInlineDisplay(style.display))
      ) {
        return true;
      }
      descendants.push(...Array.from(child.children || []));
    }
    return false;
  }

  function singleTweetChild(element) {
    const tweets = element?.querySelectorAll?.(TWEET_TEXT_SELECTOR);
    if (tweets?.length !== 1) return null;
    const tweet = tweets[0];
    return sourceText(element) === sourceText(tweet) ? tweet : null;
  }

  function singleProseChild(element) {
    const tweet = singleTweetChild(element);
    if (tweet) return tweet;
    let cur = element;
    const totalText = sourceText(element);
    if (!totalText) return null;
    for (let depth = 0; depth < 8; depth += 1) {
      const blocks = Array.from(cur.children || []).filter((child) => {
        if (child.matches?.(NON_TEXT_SELECTOR)) return false;
        const style = getComputedStyle(child);
        if (style.display === "none" || style.visibility === "hidden") return false;
        return sourceText(child).length >= 2;
      });
      if (blocks.length !== 1) break;
      const only = blocks[0];
      if (sourceText(only) !== totalText) break;
      if (
        only.matches?.(BLOCK_SELECTOR) ||
        only.matches?.(POST_TEXT_SELECTOR) ||
        isBlockBox(only)
      ) {
        if (!hasNestedTextBlock(only)) return only;
        cur = only;
        continue;
      }
      break;
    }
    return cur === element ? null : cur;
  }

  function swipeRunForTarget(container, target) {
    let directChild = target;
    while (directChild && directChild.parentElement !== container) {
      directChild = directChild.parentElement;
    }
    if (!directChild) return null;
    const childNodes = Array.from(container.childNodes || []);
    const idx = childNodes.indexOf(directChild);
    if (idx === -1) return null;

    const isBlockNode = (node) =>
      node &&
      (node.nodeType === 1 || node.tagName) &&
      !isMathAtom(node) &&
      !ATOMIC_INLINE_TAGS.has(node.tagName) &&
      (isBlockBox(node) || hasNestedTextBlock(node));

    if (isBlockNode(directChild)) return null;
    let start = idx;
    while (start > 0 && !isBlockNode(childNodes[start - 1])) start -= 1;
    let end = idx;
    while (end + 1 < childNodes.length && !isBlockNode(childNodes[end + 1])) end += 1;
    const runNodes = childNodes.slice(start, end + 1);
    return buildRunUnit(runNodes, container, "");
  }

  function blockChildAtPoint(container, touch) {
    if (!touch || !Number.isFinite(touch.clientY)) return null;
    const x = touch.clientX;
    const y = touch.clientY;
    const candidates = [];
    for (const child of container.children || []) {
      if (child.matches?.(NON_TEXT_SELECTOR) && !child.matches?.(POST_TEXT_SELECTOR)) continue;
      if (typeof child.getBoundingClientRect !== "function") continue;
      const style = getComputedStyle(child);
      if (style.display === "none" || style.visibility === "hidden") continue;
      if (sourceText(child).length < 2) continue;
      const rect = child.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) continue;
      if (y >= rect.top - 6 && y <= rect.bottom + 6) {
        const horizMatch = x >= rect.left - 8 && x <= rect.right + 8;
        const dist = horizMatch
          ? 0
          : Math.min(Math.abs(x - rect.left), Math.abs(x - rect.right));
        candidates.push({ child, horizMatch, dist, area: rect.width * rect.height });
      }
    }
    if (!candidates.length) return null;
    candidates.sort(
      (a, b) =>
        Number(b.horizMatch) - Number(a.horizMatch) ||
        a.dist - b.dist ||
        a.area - b.area,
    );
    return candidates[0].child;
  }

  function swipeElementFor(target, touch = null) {
    const translation = target?.closest?.(`.${TRANSLATION_CLASS}`);
    if (translation) return translation;
    const swapped = target?.closest?.(`[${SWAPPED_ATTR}]`);
    if (swapped) return swapped;
    const post = target?.closest?.(POST_TEXT_SELECTOR);
    if (post) return post;

    let inline = null;
    for (
      let element = target;
      element;
      element = element.parentElement || element.getRootNode?.().host
    ) {
      if (element === document.body || element === document.documentElement) break;
      if (isSuiteUi(element)) return null;
      if (!sourceText(element)) continue;
      inline ||= element;
      const display = String(getComputedStyle(element).display || "");
      if (element.matches?.(TITLE_BLOCK_SELECTOR) && !hasNestedTextBlock(element)) {
        return element;
      }
      if (
        element.matches?.(BLOCK_SELECTOR) ||
        isBlockBox(element) ||
        (display !== "contents" && display && !isInlineDisplay(display))
      ) {
        if (!hasNestedTextBlock(element)) return element;
        const single = singleProseChild(element);
        if (single) return single;
        if (touch) {
          const hit = blockChildAtPoint(element, touch);
          if (hit && hit !== element) {
            const deeper = swipeElementFor(hit, touch);
            if (deeper) return deeper;
          }
          const runUnit = swipeRunForTarget(element, target);
          if (runUnit) return runUnit;
        }
        return null;
      }
    }
    return inline && !hasNestedTextBlock(inline) ? inline : null;
  }

  function isPageLevelContainer(element) {
    if (
      !element ||
      element === document.documentElement ||
      element === document.body
    ) {
      return true;
    }
    if (element.matches?.(PAGE_CONTAINER_SELECTOR)) return true;
    const main = document.querySelector?.("main, [role='main']");
    if (
      main &&
      typeof element.contains === "function" &&
      element.contains(main)
    ) {
      return true;
    }
    return false;
  }

  function canConsumeRightSwipe(target) {
    for (
      let element = target;
      element;
      element = element.parentElement || element.getRootNode?.().host
    ) {
      const style = getComputedStyle(element);
      if (
        element !== document.body &&
        element !== document.documentElement &&
        element !== document.scrollingElement &&
        element.scrollWidth > element.clientWidth + 1 &&
        /^(?:auto|scroll|overlay)$/.test(style.overflowX) &&
        (style.direction === "rtl"
          ? element.scrollLeft < -1
          : element.scrollLeft > 1)
      ) {
        return true;
      }
      if (element === document.documentElement) break;
    }
    return false;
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

  function isOverlayLink(element) {
    if (!element || element.tagName !== "A") return false;
    if (element.matches?.(OVERLAY_LINK_SELECTOR)) return true;
    const style = getComputedStyle(element);
    if (style.position !== "absolute" && style.position !== "fixed") return false;
    if (typeof element.getBoundingClientRect === "function") {
      const rect = element.getBoundingClientRect();
      if (!sourceText(element) && rect.width >= 40 && rect.height >= 24) {
        return true;
      }
      const parent = element.parentElement;
      if (parent && typeof parent.getBoundingClientRect === "function") {
        const pRect = parent.getBoundingClientRect();
        if (rect.width >= pRect.width * 0.9 && rect.height >= pRect.height * 0.9) {
          return true;
        }
      }
    }
    return false;
  }

  function isOverlayCover(element) {
    if (isOverlayLink(element)) return true;
    if (
      !element ||
      element.matches?.(`input, textarea, select, button, ${BLOCK_SELECTOR}`) ||
      normalizeText(element.innerText ?? element.textContent)
    ) {
      return false;
    }
    const style = getComputedStyle(element);
    if (style?.position !== "absolute" && style?.position !== "fixed") {
      return false;
    }
    const backdrop =
      style?.backdropFilter || style?.webkitBackdropFilter || "none";
    if (/blur\(/i.test(backdrop)) return false;
    const background = style?.backgroundImage || "none";
    const sheerBgImage =
      background === "none" ||
      (!/url\(/i.test(background) &&
        /(?:linear|radial|conic)-gradient\(/i.test(background));
    if (!isSheerBackgroundColor(style?.backgroundColor) || !sheerBgImage) {
      return false;
    }
    const parent = element.parentElement;
    if (
      parent &&
      typeof parent.getBoundingClientRect === "function" &&
      typeof element.getBoundingClientRect === "function"
    ) {
      const pRect = parent.getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      if (
        pRect.width > 0 &&
        pRect.height > 0 &&
        rect.width >= pRect.width * 0.85 &&
        rect.height >= pRect.height * 0.85
      ) {
        return true;
      }
    }
    return false;
  }

  function findDeepestAtPoint(root, x, y, depth = 0) {
    if (!root || depth > 10) return root;
    if (root.shadowRoot) {
      const shadowHit =
        typeof root.shadowRoot.elementFromPoint === "function"
          ? root.shadowRoot.elementFromPoint(x, y)
          : null;
      if (shadowHit && shadowHit !== root) {
        return findDeepestAtPoint(shadowHit, x, y, depth + 1);
      }
    }
    const children = [
      ...(root.shadowRoot?.children || []),
      ...(root.children || []),
    ];
    for (const child of children) {
      if (child.matches?.(NON_TEXT_SELECTOR) && !child.matches?.(POST_TEXT_SELECTOR)) continue;
      if (typeof child.getBoundingClientRect !== "function") continue;
      const style = getComputedStyle(child);
      if (style.display === "none" || style.visibility === "hidden") continue;
      if (style.display === "contents") {
        if (sourceText(child)) {
          const hit = findDeepestAtPoint(child, x, y, depth + 1);
          if (hit !== child || sourceText(hit)) return hit;
        }
        continue;
      }
      const rect = child.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (
        x >= rect.left - 4 &&
        x <= rect.right + 4 &&
        y >= rect.top - 4 &&
        y <= rect.bottom + 4 &&
        sourceText(child)
      ) {
        return findDeepestAtPoint(child, x, y, depth + 1);
      }
    }
    return root;
  }

  function resolveTargetElement(target, touch) {
    if (!target) return null;
    let resolved = target;
    if (
      isOverlayCover(target) &&
      typeof document.elementsFromPoint === "function" &&
      touch
    ) {
      const elements =
        document.elementsFromPoint(touch.clientX, touch.clientY) || [];
      const underlying = elements.find(
        (element) =>
          (typeof Element === "undefined" || element instanceof Element) &&
          element !== target &&
          !isOverlayCover(element) &&
          !isPageLevelContainer(element),
      );
      if (underlying) resolved = underlying;
    }
    if (
      touch &&
      Number.isFinite(touch.clientX) &&
      Number.isFinite(touch.clientY) &&
      !resolved.matches?.(POST_TEXT_SELECTOR)
    ) {
      return findDeepestAtPoint(resolved, touch.clientX, touch.clientY);
    }
    return resolved;
  }

  function isBlockedControl(target, post) {
    const control = target?.closest?.(
      "input, textarea, select, button, [role='button']",
    );
    if (!control) return false;
    if (control.matches?.("input, textarea, select")) return true;
    if (post && control.contains(post)) return false;
    const text = sourceText(control);
    return (
      text.length < 48 &&
      !/[.!?。！？\n]/.test(text) &&
      !hasNestedTextBlock(control)
    );
  }

  function movedTooFar(touches, starts) {
    return Array.from(touches).some((touch) => {
      const start = starts.get(touch.identifier);
      return (
        start &&
        Math.hypot(touch.clientX - start.x, touch.clientY - start.y) >
        FOUR_FINGER_MAX_MOVE
      );
    });
  }

  function restoreGestureIndicator(gesture) {
    const hostEl = gesture?.element?.element || gesture?.element;
    if (indicatorFor(hostEl)?.dataset.state !== "gesture") return;
    if (pendingJobs.has(gesture.element)) {
      showIndicator(hostEl, "loading");
    } else if (gesture.indicatorState) {
      showIndicator(hostEl, gesture.indicatorState);
    } else {
      removeIndicator(hostEl, "gesture");
    }
  }

  function clearSwipe() {
    restoreGestureIndicator(swipe);
    swipe = null;
  }

  function onTouchStart(event) {
    if (isSuiteUi(event.target) || event.composedPath?.().some(isSuiteUi)) {
      resetTouches();
      return;
    }
    if (event.touches.length === 4) {
      clearSwipe();
      fourFinger = {
        at: Date.now(),
        cancelled: false,
        starts: new Map(
          Array.from(event.touches, (touch) => [
            touch.identifier,
            { x: touch.clientX, y: touch.clientY },
          ]),
        ),
      };
      return;
    }
    fourFinger = null;
    if (event.touches.length !== 1) {
      clearSwipe();
      return;
    }
    const touch = event.touches[0];
    const isElementNode = (node) =>
      node?.nodeType === 1 ||
      (typeof Element === "function" && node instanceof Element);
    const rawTarget =
      event.composedPath?.().find(isElementNode) ||
      (isElementNode(event.target)
        ? event.target
        : event.target?.parentElement || null);
    const target = resolveTargetElement(rawTarget, touch);
    const post = target?.closest?.(POST_TEXT_SELECTOR);
    if (
      !target ||
      touch.clientX < SAFARI_EDGE_X ||
      target.isContentEditable ||
      isBlockedControl(target, post) ||
      canConsumeRightSwipe(target)
    ) {
      clearSwipe();
      return;
    }
    const element = swipeElementFor(target, touch);
    if (!element) {
      clearSwipe();
      return;
    }
    const hostEl = element.element || element;
    const root = hostEl.getRootNode?.();
    if (root && root !== document) addStyles(root);
    const now = Date.now();
    const indicator = indicatorFor(hostEl);
    swipe = {
      action: pendingJobs.has(element)
        ? "cancel"
        : hostEl.classList?.contains(TRANSLATION_CLASS) ||
            hostEl.hasAttribute?.(SWAPPED_ATTR) ||
            (element.kind === "run" ? element.translationEl?.isConnected : translationAfter(hostEl))
          ? "remove"
          : indicator?.dataset.state === "error"
            ? "retry"
            : "translate",
      at: now,
      element,
      hostEl,
      identifier: touch.identifier,
      indicatorState: indicator?.dataset.state || null,
      phase: "possible",
      ready: false,
      samples: [{ at: now, x: touch.clientX }],
      x: touch.clientX,
      y: touch.clientY,
    };
  }

  function onTouchMove(event) {
    if (fourFinger) {
      if (movedTooFar(event.touches, fourFinger.starts))
        fourFinger.cancelled = true;
      return;
    }
    if (!swipe) return;
    const touch = pointFor(event.touches, swipe.identifier);
    if (!touch) return;
    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;
    if (swipe.phase === "possible") {
      const intent = swipeIntent(dx, dy);
      if (intent === "horizontal") {
        swipe.phase = "horizontal";
      } else if (intent === "cancel") {
        clearSwipe();
        return;
      }
    }
    if (swipe.phase !== "horizontal") return;
    if (event.cancelable) event.preventDefault();
    const now = Date.now();
    const velocityX = recordSwipeSample(swipe, touch.clientX, now);
    swipe.ready = swipeShouldCommit(dx, velocityX, swipe.ready);
    showIndicator(
      swipe.hostEl || swipe.element,
      "gesture",
      swipe.ready ? 1 : dx / SWIPE_MIN_X,
      swipe.action,
      swipe.ready,
    );
  }

  function onTouchEnd(event) {
    if (fourFinger) {
      if (movedTooFar(event.changedTouches, fourFinger.starts))
        fourFinger.cancelled = true;
      if (event.touches.length === 0) {
        const gesture = fourFinger;
        fourFinger = null;
        if (
          !gesture.cancelled &&
          Date.now() - gesture.at <= FOUR_FINGER_MAX_MS
        ) {
          if (event.cancelable) event.preventDefault();
          lastSwipeCommitAt = Date.now();
          startPageTranslation();
        }
      }
      return;
    }
    if (!swipe || event.touches.length) return;
    const gesture = swipe;
    swipe = null;
    const touch = pointFor(event.changedTouches, gesture.identifier);
    if (!touch) {
      restoreGestureIndicator(gesture);
      return;
    }
    const dx = touch.clientX - gesture.x;
    const now = Date.now();
    const velocityX = recordSwipeSample(
      gesture,
      touch.clientX,
      now,
    );
    if (gesture.phase === "possible") {
      gesture.phase = swipeIntent(dx, touch.clientY - gesture.y);
    }
    if (
      gesture.phase === "horizontal" &&
      swipeShouldCommit(dx, velocityX, gesture.ready)
    ) {
      if (event.cancelable) event.preventDefault();
      lastSwipeCommitAt = now;
      handleSwipe(gesture.element);
    } else {
      restoreGestureIndicator(gesture);
    }
  }

  function resetTouches() {
    clearSwipe();
    fourFinger = null;
  }
