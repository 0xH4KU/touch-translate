  function canRetryTranslation(element) {
    return !translationAfter(element);
  }

  function retryTranslations(elements) {
    translateElements(elements).catch(reportError);
  }

  function extraSettingsFields(field, inputs) {
    const prefs = loadTextPreferences();
    const modeLabel = field("Translation mode", "translationMode", "select", "", false);
    for (const [value, text] of [
      ["bilingual", "Bilingual (below original)"],
      ["translationOnly", "Translation only (replace in place)"],
    ]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = text;
      inputs.translationMode.append(option);
    }
    inputs.translationMode.value = prefs.mode;

    const smartLabel = field("AI Smart Context (page summary)", "smartContext", "checkbox", "", false);
    smartLabel.dataset.checkbox = "true";
    inputs.smartContext.checked = prefs.smartContext;
    return [modeLabel, smartLabel];
  }

  function saveExtraSettings(data, inputs) {
    const mode =
      data.get("translationMode") === "translationOnly"
        ? "translationOnly"
        : "bilingual";
    const smartContext = Boolean(inputs.smartContext?.checked);
    saveTextPreferences({ mode, smartContext });
    if (pageTask) {
      const modeChanged = pageTask.mode !== mode;
      pageTask.mode = mode;
      pageTask.smartContext = smartContext;
      if (modeChanged) switchTaskDisplayMode(pageTask, mode);
      updatePagePill(pageTask);
    }
  }

  // Test interface

  if (globalThis.__TOUCH_TRANSLATE_TEST__) {
    Object.assign(globalThis.__TOUCH_TRANSLATE_TEST__, {
      cleanSettings,
      configureSettings,
      generationConfigFor,
      loadCache,
      saveCache,
      parseImportedSettings,
      readySettings,
      translateElements,
      cancelJob,
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      resetTouches,
      compareViewportPriority,
      endpointFor,
      errorMessageFor,
      groupRecords,
      hashCacheKey,
      contextHashFor,
      canConsumeRightSwipe,
      indicatorFor,
      insertTranslation,
      applyTranslationOnly,
      restoreTranslationOnly,
      isChineseText,
      isPrivateOrLocalHost,
      isRenderedTextNode,
      isSafeHref,
      isTranslatablePageBlock,
      isUsefulPageBlock,
      isWalkBlockedElement,
      usesIconFont,
      collectPageUnitsChunked,
      extractVirtualParagraphUnits,
      materializeVirtualParagraphSplits,
      restoreVirtualSplits,
      extractWebPageContext,
      getOrCreateWebPageSummary,
      splitOversizedText,
      loadTextPreferences,
      saveTextPreferences,
      startPageTranslation,
      stopPageTranslation,
      switchTaskDisplayMode,
      getPageTask: () => pageTask,
      shouldSplitBatch,
      thinkingUnsupported,
      makeBatches,
      movedTooFar,
      normalizeText,
      oversizedBlocksError,
      pageTextLooksUseful,
      parseInlineTranslation,
      parseTranslations,
      pointFor,
      projectedSwipeX,
      recordMatchesElement,
      requestTranslations,
      resolveTargetElement,
      retryDelayFor,
      sourceText,
      translationAfter,
      translationRequestFor,
      structuredOutputUnsupported,
      swipeIntent,
      swipeShouldCommit,
      swipeVelocity,
      swipeElementFor,
      undoPageTranslations,
      viewportPriority,
    });
    return;
  }

  // Initialization

  addStyles();
  const touchTarget =
    typeof globalThis.addEventListener === "function" ? globalThis : document;
  touchTarget.addEventListener("touchstart", onTouchStart, {
    capture: true,
    passive: true,
  });
  touchTarget.addEventListener("touchmove", onTouchMove, {
    capture: true,
    passive: false,
  });
  touchTarget.addEventListener("touchend", onTouchEnd, {
    capture: true,
    passive: false,
  });
  touchTarget.addEventListener("touchcancel", resetTouches, {
    capture: true,
    passive: true,
  });
  globalThis.addEventListener?.("blur", resetTouches);
  document.addEventListener(
    "click",
    (event) => {
      if (
        lastSwipeCommitAt &&
        Date.now() - lastSwipeCommitAt < 400 &&
        !isSuiteUi(event.target)
      ) {
        lastSwipeCommitAt = 0;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
      }
    },
    true,
  );

  registerCommonMenus();
  GM_registerMenuCommand("Touch Translate: Auto-translate page", startPageTranslation);
