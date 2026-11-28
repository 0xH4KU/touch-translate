  const pendingJobs = new WeakMap();
  const swipeBatch = new Map();
  let swipeBatchTimer;

  function unitHostElement(unitOrElement) {
    return unitOrElement?.element || unitOrElement;
  }

  function unitKeyFor(unitOrElement) {
    if (unitOrElement?.kind === "run" || unitOrElement?.kind === "virtual") {
      return unitOrElement;
    }
    return unitOrElement?.element || unitOrElement;
  }

  function unitHasTranslation(unit) {
    if (!unit) return false;
    if (unit.kind === "run" || unit.kind === "virtual") {
      return Boolean(
        unit.translationEl?.isConnected ||
          (typeof swappedStates !== "undefined" && swappedStates.has(unit)),
      );
    }
    const el = unitHostElement(unit);
    return Boolean(typeof translationAfter === "function" && translationAfter(el));
  }

  function trackJob(job, task) {
    job.task = task;
    task.jobs.add(job);
  }

  function detachJob(job, abortWhenUnused = false) {
    job.task?.jobs.delete(job);
    job.task = undefined;
    const request = job.request;
    job.request = undefined;
    if (!request) return;
    request.jobs.delete(job);
    if (abortWhenUnused && !request.jobs.size) request.abort();
  }

  function beginJob(unitOrElement, committed = false) {
    const key = unitKeyFor(unitOrElement);
    const hostEl = unitHostElement(unitOrElement);
    const existing = pendingJobs.get(key);
    if (existing) return existing;
    const job = {
      ariaBusy: hostEl.getAttribute("aria-busy"),
      cancelled: false,
      element: hostEl,
      key,
      unit: unitOrElement?.kind ? unitOrElement : { kind: "element", element: hostEl },
      indicatorTimer: undefined,
      request: undefined,
      task: undefined,
    };
    pendingJobs.set(key, job);
    hostEl.setAttribute("aria-busy", "true");
    if (committed) {
      showIndicator(hostEl, "committed");
      job.indicatorTimer = setTimeout(() => {
        if (pendingJobs.get(key) === job) showIndicator(hostEl, "loading");
      }, COMMIT_HOLD_MS);
    } else {
      showIndicator(hostEl, "loading");
    }
    return job;
  }

  function settleJob(job, state = "done") {
    const key = job.key || job.element;
    if (pendingJobs.get(key) !== job) return;
    clearTimeout(job.indicatorTimer);
    pendingJobs.delete(key);
    detachJob(job);
    restoreAriaBusy(job);
    if (state === "error") {
      showIndicator(job.element, "error");
    } else {
      removeIndicator(job.element);
    }
  }

  function cancelJob(unitOrElement) {
    const key = unitKeyFor(unitOrElement);
    const job = pendingJobs.get(key);
    if (!job) return false;
    job.cancelled = true;
    clearTimeout(job.indicatorTimer);
    pendingJobs.delete(key);
    swipeBatch.delete(key);
    detachJob(job, true);
    restoreAriaBusy(job);
    removeIndicator(job.element);
    if (!swipeBatch.size && swipeBatchTimer) {
      clearTimeout(swipeBatchTimer);
      swipeBatchTimer = undefined;
    }
    return true;
  }

  function applyResolvedUnit(unit, result, mode, task) {
    if (mode === "translationOnly" && typeof applyTranslationOnly === "function") {
      applyTranslationOnly(unit, result, task?.swapped);
    } else if (
      (unit.kind === "run" || unit.kind === "virtual") &&
      typeof insertRunTranslation === "function"
    ) {
      insertRunTranslation(unit, result, task?.translations);
    } else {
      insertTranslation(unit.element, result, task?.translations);
    }
    if (task?.results) {
      task.results.set(unitKeyFor(unit), { unit, result });
    }
  }

  function switchTaskDisplayMode(task, nextMode) {
    if (!task?.results) return;
    for (const entry of task.results.values()) {
      const { unit, result } = entry;
      if (!unit?.element?.isConnected) continue;
      if (typeof restoreTranslationOnly === "function") {
        restoreTranslationOnly(unitKeyFor(unit));
      }
      if (unit.kind === "run" || unit.kind === "virtual") {
        if (unit.translationEl?.isConnected) unit.translationEl.remove();
        unit.translationEl = null;
      } else {
        const existing = translationAfter(unit.element);
        if (existing && existing !== unit.element && existing.isConnected) {
          existing.remove();
        }
      }
      applyResolvedUnit(unit, result, nextMode, task);
    }
  }

  async function translateElements(
    elements,
    { claimedJobs = new Map(), showProgress = false, task } = {},
  ) {
    const currentTask = task || { cancelled: false, jobs: new Set() };
    claimedJobs.forEach((job) => trackJob(job, currentTask));
    const settings = await readySettings();
    if (!settings) {
      [...currentTask.jobs].forEach((job) => settleJob(job));
      return;
    }

    const prefs =
      typeof loadTextPreferences === "function"
        ? loadTextPreferences()
        : { mode: "bilingual", smartContext: false };
    const activeMode = currentTask.mode || prefs.mode;
    const useSmartContext =
      currentTask.smartContext !== undefined
        ? currentTask.smartContext
        : prefs.smartContext;

    const expandedUnits = [];
    for (const item of elements) {
      if (item?.kind) {
        expandedUnits.push(item);
        continue;
      }
      const textLen = (sourceText(item) || "").length;
      if (
        item &&
        !item.matches?.(POST_TEXT_SELECTOR) &&
        typeof extractVirtualParagraphUnits === "function" &&
        typeof materializeVirtualParagraphSplits === "function" &&
        textLen >= 240 &&
        extractVirtualParagraphUnits(item)
      ) {
        const split = materializeVirtualParagraphSplits(item);
        if (split?.units?.length >= 2) {
          currentTask.virtualElements?.add(item);
          const claimed = claimedJobs.get(item);
          if (claimed) settleJob(claimed);
          expandedUnits.push(...split.units);
          continue;
        }
      }
      expandedUnits.push({ kind: "element", element: item });
    }

    let smartContext = null;
    if (useSmartContext) {
      if (!currentTask.autoPage) {
        const localCtx =
          typeof extractLocalBlockContext === "function"
            ? extractLocalBlockContext(expandedUnits)
            : { heading: "", before: "", after: "" };
        if (localCtx.heading || localCtx.before || localCtx.after) {
          smartContext = { ...localCtx, smartContext: true };
        }
      } else {
        const cachedSummary =
          currentTask.pageSummary ||
          (typeof getCachedWebPageSummary === "function"
            ? getCachedWebPageSummary(settings)
            : "");
        if (cachedSummary) currentTask.pageSummary = cachedSummary;
        else if (
          !currentTask.summaryStarted &&
          typeof getOrCreateWebPageSummary === "function"
        ) {
          currentTask.summaryStarted = true;
          void getOrCreateWebPageSummary(
            settings,
            currentTask.abortController?.signal,
          )
            .then((res) => {
              if (res?.summary) currentTask.pageSummary = res.summary;
            })
            .catch(() => {});
        }
        const carryBefore = currentTask.lastBatchTail || "";
        const localCtx =
          !cachedSummary && typeof extractLocalBlockContext === "function"
            ? extractLocalBlockContext(expandedUnits)
            : { heading: "", before: "", after: "" };
        if (cachedSummary || carryBefore || localCtx.heading || localCtx.before) {
          smartContext = {
            summary: cachedSummary || "",
            heading: localCtx.heading || "",
            before: carryBefore || localCtx.before || "",
            after: localCtx.after || "",
            smartContext: true,
          };
        }
      }
    }
    if (currentTask.cancelled) {
      [...currentTask.jobs].forEach((job) => settleJob(job));
      return;
    }
    const requestContext = smartContext
      ? { ...smartContext, smartContext: true, allowSentinel: Boolean(currentTask.autoPage) }
      : currentTask.autoPage
        ? { smartContext: false, allowSentinel: true }
        : null;
    const contextKey =
      typeof contextHashFor === "function" ? contextHashFor(requestContext) : "";

    let cache = loadCache();
    const records = [];
    const chunkedAssemblies = new Map();
    const oversized = [];
    let completed = 0;

    for (const unit of expandedUnits) {
      const element = unitHostElement(unit);
      const keyObj = unitKeyFor(unit);
      const claimedJob = claimedJobs.get(keyObj) || claimedJobs.get(element);
      if (!element?.isConnected || unitHasTranslation(unit)) {
        if (claimedJob) settleJob(claimedJob);
        continue;
      }
      const currentJob = pendingJobs.get(keyObj);
      if (currentJob && currentJob !== claimedJob) continue;
      const text = sourceText(unit.kind === "element" ? element : unit);
      if (!text || text.length < 2) {
        if (claimedJob) settleJob(claimedJob);
        continue;
      }
      const key = hashCacheKey(text, settings, contextKey);
      const { requestText, segmentCount } = translationRequestFor(
        unit.kind === "element" ? element : unit,
        text,
      );
      const formatKey = hashCacheKey(requestText, settings, contextKey);
      const cached = cache[key];
      if (
        typeof cached?.translation === "string" &&
        cached.translation &&
        (!segmentCount || cached.formatKey === formatKey)
      ) {
        applyResolvedUnit(
          unit,
          {
            translation: cached.translation,
            segments:
              cached.formatKey === formatKey && Array.isArray(cached.segments)
                ? cached.segments
                : null,
          },
          activeMode,
          currentTask,
        );
        if (claimedJob) settleJob(claimedJob);
        completed += 1;
      } else if (requestText.length > BATCH_MAX_CHARS) {
        if (typeof splitOversizedText === "function") {
          const parts = splitOversizedText(text, BATCH_MAX_CHARS);
          if (parts.length > 1) {
            const job = claimedJob || beginJob(unit);
            if (!claimedJob) trackJob(job, currentTask);
            const assembly = {
              unit,
              job,
              key,
              formatKey,
              parts: new Array(parts.length),
              remaining: parts.length,
            };
            chunkedAssemblies.set(unit, assembly);
            parts.forEach((partText, partIndex) => {
              const partKey = hashCacheKey(partText, settings, contextKey);
              records.push({
                element,
                unit,
                formatKey: partKey,
                job,
                key: partKey,
                requestText: partText,
                segmentCount: 0,
                text: partText,
                assembly,
                partIndex,
              });
            });
            continue;
          }
        }
        const job = claimedJob || beginJob(unit);
        if (!claimedJob) trackJob(job, currentTask);
        settleJob(job, "error");
        oversized.push(requestText.length);
      } else {
        records.push({
          element,
          unit,
          formatKey,
          job: claimedJob,
          key,
          requestText,
          segmentCount,
          text,
        });
      }
    }

    const seenUnits = new Set();
    for (const r of records) seenUnits.add(r.unit || r.element);
    const total = completed + seenUnits.size;

    if (!total) {
      if (oversized.length) throw oversizedBlocksError(oversized);
      if (showProgress) toast("No new translatable blocks found");
      return;
    }
    let activeTotal = total;
    if (showProgress) {
      toast(`Translating ${completed}/${activeTotal}`, 0);
    }
    if (currentTask.pill) updatePagePill(currentTask, completed, activeTotal);

    const applyResolvedPairs = (pairs) => {
      const cacheEntries = {};
      for (const [group, rawTranslation] of pairs) {
        const result = parseInlineTranslation(
          rawTranslation,
          group.segmentCount,
        );
        const unchanged =
          typeof isNoTranslationResult === "function"
            ? isNoTranslationResult(result.translation, group.text, currentTask.autoPage)
            : typeof comparableText === "function"
              ? comparableText(result.translation) === comparableText(group.text)
              : result.translation === group.text;
        if (!unchanged) {
          cacheEntries[group.key] = {
            ...result,
            formatKey: group.formatKey,
            at: Date.now(),
          };
        }
        for (const record of group.entries) {
          const { element, unit, formatKey, job, assembly, partIndex } = record;
          const jobKey = unitKeyFor(unit || element);
          if (pendingJobs.get(jobKey) !== job || job.cancelled) {
            if (!assembly) activeTotal -= 1;
            continue;
          }
          if (assembly) {
            assembly.parts[partIndex] = unchanged ? record.text : result.translation;
            assembly.remaining -= 1;
            if (assembly.remaining <= 0) {
              const combined = assembly.parts.join("\n\n");
              const finalResult = { translation: combined, segments: null };
              cacheEntries[assembly.key] = {
                ...finalResult,
                formatKey: assembly.formatKey,
                at: Date.now(),
              };
              const liveMode = currentTask.mode || activeMode;
              applyResolvedUnit(assembly.unit, finalResult, liveMode, currentTask);
              settleJob(job);
              completed += 1;
            }
            continue;
          }
          if (!recordMatchesElement(record, settings, contextKey)) {
            settleJob(job);
            activeTotal -= 1;
            continue;
          }
          if (!unchanged || !currentTask.autoPage) {
            const liveMode = currentTask.mode || activeMode;
            applyResolvedUnit(
              unit || { kind: "element", element },
              {
                translation: result.translation,
                segments:
                  formatKey === group.formatKey ? result.segments : null,
              },
              liveMode,
              currentTask,
            );
          }
          settleJob(job);
          completed += 1;
        }
      }
      if (Object.keys(cacheEntries).length) {
        cache = saveCache(cacheEntries);
      }
      if (showProgress) {
        toast(`Translating ${completed}/${activeTotal}`, 0);
      }
      if (currentTask.pill) updatePagePill(currentTask, completed, activeTotal);
    };

    const batches = makeBatches(groupRecords(records), showProgress);
    const failedJobs = [];
    let responseError;
    try {
      for (let batchIndex = 0; batchIndex < batches.length; batchIndex += 1) {
        const batch = batches[batchIndex];
        if (currentTask.cancelled) return;
        const activeBatch = [];
        for (const group of batch) {
          const entries = [];
          for (const record of group.entries) {
            const { element, unit } = record;
            const jobKey = unitKeyFor(unit || element);
            let { job } = record;
            if (!element.isConnected) {
              if (job) settleJob(job);
              if (!record.assembly) activeTotal -= 1;
              continue;
            }
            if (!record.assembly && unitHasTranslation(unit || element)) {
              if (job) settleJob(job);
              completed += 1;
              continue;
            }
            if (!record.assembly && !recordMatchesElement(record, settings, contextKey)) {
              if (job) settleJob(job);
              activeTotal -= 1;
              continue;
            }
            const currentJob = pendingJobs.get(jobKey);
            if (job) {
              if (currentJob !== job) {
                if (!record.assembly) activeTotal -= 1;
                continue;
              }
            } else {
              if (currentJob) {
                if (!record.assembly) activeTotal -= 1;
                continue;
              }
              job = beginJob(unit || element);
              trackJob(job, currentTask);
            }
            entries.push({ ...record, job });
          }
          if (entries.length) activeBatch.push({ ...group, entries });
        }
        if (!activeBatch.length) continue;

        const request = requestTranslations(
          activeBatch.map((group) => group.requestText || group.text),
          settings,
          requestContext,
        );
        const activeRequest = { abort: request.abort, jobs: new Set() };
        activeBatch.forEach((group) =>
          group.entries.forEach(({ job }) => {
            job.request = activeRequest;
            activeRequest.jobs.add(job);
          }),
        );
        let translations;
        try {
          translations = await request.promise;
        } catch (error) {
          if (currentTask.cancelled) return;
          if (error?.name === "AbortError") {
            activeBatch.forEach((group) =>
              group.entries.forEach(({ job }) => {
                settleJob(job);
                activeTotal -= 1;
              }),
            );
            continue;
          }
          if (!shouldSplitBatch(error)) throw error;
          const partial =
            Array.isArray(error?.partialTranslations) &&
            error.partialTranslations.length === activeBatch.length
              ? error.partialTranslations
              : null;
          if (partial) {
            const validPairs = [];
            const failedGroups = [];
            activeBatch.forEach((group, index) => {
              if (typeof partial[index] === "string") {
                validPairs.push([group, partial[index]]);
              } else {
                failedGroups.push(group);
              }
            });
            if (validPairs.length) applyResolvedPairs(validPairs);
            if (failedGroups.length) {
              batches.splice(
                batchIndex + 1, 0, ...failedGroups.map((group) => [group]),
              );
            }
          } else if (activeBatch.length > 1) {
            batches.splice(
              batchIndex + 1, 0, ...activeBatch.map((group) => [group]),
            );
          } else {
            responseError ||= error;
            activeBatch[0].entries.forEach(({ job }) => {
              if (pendingJobs.get(job.key || job.element) !== job || job.cancelled) return;
              failedJobs.push(job);
              settleJob(job, "error");
              activeTotal -= 1;
            });
          }
          continue;
        } finally {
          activeRequest.jobs.forEach((job) => {
            if (job.request === activeRequest) job.request = undefined;
          });
          activeRequest.jobs.clear();
        }
        if (currentTask.cancelled) return;
        if (currentTask.autoPage && activeBatch.length) {
          const tailSource = activeBatch[activeBatch.length - 1]?.text || "";
          if (tailSource) {
            currentTask.lastBatchTail =
              typeof trimContextTail === "function"
                ? trimContextTail(tailSource, CARRY_CONTEXT_MAX_CHARS)
                : tailSource.slice(-180);
          }
        }
        applyResolvedPairs(
          translations.map((rawTranslation, index) => [
            activeBatch[index],
            rawTranslation,
          ]),
        );
      }
      if (responseError && !currentTask.autoPage) throw responseError;
    } catch (error) {
      if (error?.name === "AbortError") {
        [...currentTask.jobs].forEach((job) => settleJob(job));
        return;
      }
      const remainingJobs = [...currentTask.jobs];
      const failedElements = [...failedJobs, ...remainingJobs]
        .filter((job) => !pendingJobs.has(job.key || job.element) || pendingJobs.get(job.key || job.element) === job)
        .map((job) => job.element)
        .filter((element) => element?.isConnected && !translationAfter(element));
      remainingJobs.forEach((job) => settleJob(job, "error"));
      const failure =
        error instanceof Error ? error : new Error(errorMessageFor(error));
      failure.retryElements = failedElements;
      throw failure;
    }
    if (oversized.length && !currentTask.autoPage) throw oversizedBlocksError(oversized);
    if (showProgress && !currentTask.cancelled) {
      toast(`Translated ${completed} blocks`);
    }
    if (currentTask.pill && !currentTask.cancelled) {
      updatePagePill(currentTask);
    }
  }

  function flushSwipeBatch() {
    swipeBatchTimer = undefined;
    const claimedJobs = new Map(
      [...swipeBatch].filter(
        ([key, job]) => pendingJobs.get(key) === job,
      ),
    );
    swipeBatch.clear();
    if (!claimedJobs.size) return;
    const targets = [...claimedJobs.values()].map((job) => job.unit || job.element);
    translateElements(targets, { claimedJobs }).catch(reportError);
  }

  function scheduleTranslation(unitOrElement) {
    const key = unitKeyFor(unitOrElement);
    const job = beginJob(unitOrElement, true);
    swipeBatch.set(key, job);
    clearTimeout(swipeBatchTimer);
    swipeBatchTimer = setTimeout(flushSwipeBatch, SWIPE_BATCH_MS);
  }

  function handleSwipe(unitOrElement) {
    const hostEl = unitHostElement(unitOrElement);
    if (!hostEl?.isConnected) return;
    if (hostEl.classList?.contains(TRANSLATION_CLASS)) {
      removeTranslation(hostEl);
      return;
    }
    if (typeof restoreTranslationOnly === "function" && restoreTranslationOnly(unitKeyFor(unitOrElement))) {
      removeIndicator(hostEl);
      return;
    }
    if (cancelJob(unitOrElement)) return;
    if (unitOrElement.kind === "run") {
      if (unitOrElement.translationEl?.isConnected) {
        removeTranslation(unitOrElement.translationEl);
        unitOrElement.translationEl = null;
        removeIndicator(hostEl);
        return;
      }
      scheduleTranslation(unitOrElement);
      return;
    }
    const existing = translationAfter(hostEl);
    if (existing) {
      removeTranslation(existing);
      removeIndicator(hostEl);
      return;
    }
    scheduleTranslation(unitOrElement);
  }

  let pageTask;
  function undoPageTranslations(task) {
    task.translations?.forEach(removeTranslation);
    task.translations?.clear();
    if (typeof restoreTranslationOnly === "function") {
      task.swapped?.forEach((target) => restoreTranslationOnly(target));
      task.swapped?.clear();
    }
    if (typeof restoreVirtualSplits === "function") {
      task.virtualElements?.forEach((el) => restoreVirtualSplits(el));
      task.virtualElements?.clear();
    }
    task.results?.clear();
  }

  function collectRenderedBoxes(element, out = []) {
    for (const child of [
      ...(element.children || []),
      ...(element.shadowRoot?.children || []),
    ]) {
      if (child.getClientRects?.().length) out.push(child);
      else collectRenderedBoxes(child, out);
    }
    return out;
  }

  function observeUnitWithViewport(task, unit) {
    const el = unit.element;
    if (!el?.isConnected) return;
    if (unit.kind === "element" && (el.getClientRects?.().length || 0) > 0) {
      task.elementToUnit.set(el, unit);
      task.intersectionObserver.observe(el);
      return;
    }
    const boxes =
      (el.getClientRects?.().length || 0) > 0
        ? [el]
        : collectRenderedBoxes(el);
    const targets = boxes.length ? boxes : [el];
    for (const box of targets) {
      let set = task.boxToUnits.get(box);
      if (!set) {
        set = new Set();
        task.boxToUnits.set(box, set);
      }
      set.add(unit);
      task.boxObserver.observe(box);
    }
  }

  function expandVirtualUnitForPage(task, unit) {
    if (
      unit.kind !== "element" ||
      unit.element.matches?.(POST_TEXT_SELECTOR) ||
      typeof extractVirtualParagraphUnits !== "function" ||
      typeof materializeVirtualParagraphSplits !== "function"
    ) {
      return [unit];
    }
    const len = sourceText(unit.element).length;
    if (len < 280) return [unit];
    if (!extractVirtualParagraphUnits(unit.element)) return [unit];
    const split = materializeVirtualParagraphSplits(unit.element);
    if (!split?.units?.length || split.units.length < 2) return [unit];
    task.virtualElements.add(unit.element);
    return split.units;
  }

  async function observePageBlocks(task) {
    if (task.observing || task.cancelled) return 0;
    task.observing = true;
    try {
      const roots = [document.body || document.documentElement].filter(Boolean);
      let count = 0;
      const targetLanguage = task.settings?.targetLanguage || "";
      const walkGenId = `${task.walkId}-${++task.walkPass}`;

      const collected = [];
      for (const root of roots) {
        if (typeof collectPageUnitsChunked === "function") {
          const units = await collectPageUnitsChunked(root, {
            pageMode: true,
            targetLanguage,
            walkId: walkGenId,
            onBlocked: (el) => task.blockedElements.add(el),
            shouldContinue: () => !task.cancelled,
          });
          if (!units || task.cancelled) return count;
          collected.push(...units);
        }
      }

      for (const unit of collected) {
        if (task.cancelled) return count;
        if (unit.kind === "element") {
          if (task.observedElements.has(unit.element)) continue;
          task.observedElements.add(unit.element);
          if (unit.element.getRootNode?.() instanceof ShadowRoot) {
            addStyles(unit.element.getRootNode());
          }
          // Huge virtual containers split before viewport observation so they translate incrementally on scroll
          const expanded =
            sourceText(unit.element).length > BATCH_MAX_CHARS
              ? expandVirtualUnitForPage(task, unit)
              : [unit];
          for (const subUnit of expanded) {
            observeUnitWithViewport(task, subUnit);
            count += 1;
          }
        } else {
          const runSig = `${unit.nodes?.[0]?.nodeValue || ""}\u0000${unit.text}`;
          let seenRuns = task.observedRuns.get(unit.element);
          if (!seenRuns) {
            seenRuns = new Set();
            task.observedRuns.set(unit.element, seenRuns);
          }
          if (seenRuns.has(runSig)) continue;
          seenRuns.add(runSig);
          observeUnitWithViewport(task, unit);
          count += 1;
        }
      }
      if (task.pill) updatePagePill(task);
      return count;
    } finally {
      task.observing = false;
    }
  }

  function updatePagePill(task, done = null, total = null) {
    const pill = task?.pill;
    if (!pill?.isConnected) return;
    const dot = pill.querySelector('[data-role="dot"]');
    const status = pill.querySelector('[data-role="status"]');
    const modeBtn = pill.querySelector('[data-action="mode"]');
    const ctxBtn = pill.querySelector('[data-action="context"]');
    const isBusy = done !== null && total !== null && done < total;
    if (dot) {
      dot.dataset.busy = String(isBusy);
    }
    if (status) {
      const count = task.results?.size || 0;
      status.textContent = isBusy
        ? `譯 ${done}/${total}`
        : count > 0
          ? `已譯 ${count}`
          : "翻譯中";
    }
    if (modeBtn) {
      modeBtn.textContent = task.mode === "translationOnly" ? "譯文" : "雙語";
      modeBtn.setAttribute("aria-pressed", String(task.mode === "translationOnly"));
    }
    if (ctxBtn) {
      ctxBtn.setAttribute("aria-pressed", String(Boolean(task.smartContext)));
    }
  }

  function mountPagePill(task) {
    removePagePill(task);
    const pill = document.createElement("div");
    pill.className = PILL_CLASS;
    pill.dataset.touchTranslateUi = "";
    pill.setAttribute("role", "region");
    pill.setAttribute("aria-label", "Touch Translate page controls");

    const statusWrap = document.createElement("span");
    statusWrap.className = `${SCRIPT_PREFIX}__pill-status`;
    const dot = document.createElement("span");
    dot.className = `${SCRIPT_PREFIX}__toast-dot`;
    dot.dataset.role = "dot";
    dot.setAttribute("aria-hidden", "true");
    const status = document.createElement("span");
    status.dataset.role = "status";
    status.textContent = "準備中";
    statusWrap.append(dot, status);

    const modeBtn = document.createElement("button");
    modeBtn.type = "button";
    modeBtn.dataset.action = "mode";
    modeBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      if (task.cancelled) return;
      task.mode = task.mode === "translationOnly" ? "bilingual" : "translationOnly";
      if (typeof saveTextPreferences === "function") {
        saveTextPreferences({ mode: task.mode });
      }
      switchTaskDisplayMode(task, task.mode);
      updatePagePill(task);
      toast(task.mode === "translationOnly" ? "Switched to translation-only" : "Switched to bilingual");
    });

    const ctxBtn = document.createElement("button");
    ctxBtn.type = "button";
    ctxBtn.dataset.action = "context";
    ctxBtn.textContent = "上下文";
    ctxBtn.title = "Toggle AI Smart Context";
    ctxBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      if (task.cancelled) return;
      task.smartContext = !task.smartContext;
      if (typeof saveTextPreferences === "function") {
        saveTextPreferences({ smartContext: task.smartContext });
      }
      updatePagePill(task);
      toast(
        task.smartContext
          ? "Smart Context enabled (applies to new blocks)"
          : "Smart Context disabled",
      );
      if (task.smartContext && !task.pageSummary && typeof getOrCreateWebPageSummary === "function") {
        task.summaryStarted = true;
        void getOrCreateWebPageSummary(task.settings, task.abortController?.signal)
          .then((res) => { if (res?.summary) task.pageSummary = res.summary; })
          .catch(() => {});
      }
    });

    const stopBtn = document.createElement("button");
    stopBtn.type = "button";
    stopBtn.dataset.action = "stop";
    stopBtn.setAttribute("aria-label", "Stop page translation");
    stopBtn.textContent = "✕";
    stopBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      stopPageTranslation(task, "Automatic page translation undone", true);
    });

    pill.append(statusWrap, modeBtn, ctxBtn, stopBtn);
    document.documentElement.dataset.touchTranslatePillActive = "true";
    document.documentElement.append(pill);
    task.pill = pill;
    updatePagePill(task);
  }

  function removePagePill(task) {
    if (task?.pill?.isConnected) task.pill.remove();
    if (task) task.pill = null;
    delete document.documentElement?.dataset?.touchTranslatePillActive;
  }

  function stopPageTranslation(
    task,
    message = "",
    removeTranslations = false,
  ) {
    if (pageTask === task) pageTask = undefined;
    task.cancelled = true;
    task.abortController?.abort();
    clearTimeout(task.refreshTimer);
    clearTimeout(task.scheduleTimer);
    task.observer?.disconnect();
    task.intersectionObserver?.disconnect();
    task.boxObserver?.disconnect();
    removePagePill(task);
    [...task.jobs].forEach((job) => cancelJob(job.key || job.element));
    if (removeTranslations) undoPageTranslations(task);
    if (message) toast(message);
  }

  function runPageTranslation(task, showProgress = false) {
    if (task.cancelled) return;
    if (task.running) {
      task.rerun = true;
      return;
    }
    const viewportHeight =
      innerHeight || document.documentElement.clientHeight;
    const units = [...task.pendingUnits]
      .filter((unit) => {
        const el = unit.element;
        return Boolean(el?.isConnected && !unitHasTranslation(unit));
      })
      .map((unit) => ({
        unit,
        rect: unit.element.getBoundingClientRect(),
      }))
      .sort((a, b) =>
        compareViewportPriority(a.rect, b.rect, viewportHeight),
      )
      .map(({ unit }) => unit);
    task.pendingUnits.clear();
    if (!units.length) return;
    task.running = translateElements(units, {
      showProgress,
      task,
    })
      .catch((error) => {
        if (task.cancelled) return;
        stopPageTranslation(task);
        reportError(error);
      })
      .finally(() => {
        task.running = null;
        if (task.rerun && !task.cancelled) {
          task.rerun = false;
          runPageTranslation(task);
        }
      });
  }

  async function startPageTranslation() {
    if (pageTask) {
      stopPageTranslation(
        pageTask,
        "Automatic page translation undone",
        true,
      );
      return;
    }
    const settings = await readySettings();
    if (!settings) return;
    const prefs =
      typeof loadTextPreferences === "function"
        ? loadTextPreferences()
        : { mode: "bilingual", smartContext: false };
    const task = {
      autoPage: true,
      cancelled: false,
      abortController: typeof AbortController === "function" ? new AbortController() : null,
      initialRun: true,
      jobs: new Set(),
      mode: prefs.mode,
      smartContext: prefs.smartContext,
      walkId: `w${Date.now().toString(36)}`,
      walkPass: 0,
      observedElements: new WeakSet(),
      observedRuns: new WeakMap(),
      blockedElements: new Set(),
      elementToUnit: new WeakMap(),
      boxToUnits: new WeakMap(),
      pendingUnits: new Set(),
      results: new Map(),
      rerun: false,
      settings,
      translations: new Set(),
      swapped: new Set(),
      virtualElements: new Set(),
    };
    task.schedule = () => {
      clearTimeout(task.scheduleTimer);
      const delay = task.initialRun ? 16 : 60;
      task.scheduleTimer = setTimeout(() => {
        const isFirst = task.initialRun;
        task.initialRun = false;
        runPageTranslation(task, isFirst);
      }, delay);
    };
    const isOwnNode = (node) =>
      node?.nodeType === 1 &&
      (isSuiteUi(node) ||
        node.classList?.contains(TRANSLATION_CLASS) ||
        node.classList?.contains(INDICATOR_CLASS) ||
        node.classList?.contains(PILL_CLASS));
    const isOwnMutation = (record) => {
      if (
        isOwnNode(record.target) ||
        record.target?.closest?.(`.${TRANSLATION_CLASS}`)
      ) {
        return true;
      }
      if (record.type === "attributes") {
        return record.attributeName === "aria-busy";
      }
      if (record.type === "childList") {
        const changed = [...record.addedNodes, ...record.removedNodes];
        return changed.length > 0 && changed.every(isOwnNode);
      }
      return false;
    };
    task.refresh = (records) => {
      if (
        Array.isArray(records) &&
        records.length &&
        records.every(isOwnMutation)
      ) {
        return;
      }
      clearTimeout(task.refreshTimer);
      task.refreshTimer = setTimeout(() => {
        if (!task.cancelled) void observePageBlocks(task);
      }, PAGE_REFRESH_MS);
    };
    task.observer = new MutationObserver(task.refresh);
    task.observer.observe(document.body || document.documentElement, {
      attributes: true,
      attributeFilter: [
        "aria-expanded",
        "aria-hidden",
        "aria-selected",
        "class",
        "data-state",
        "hidden",
        "open",
        "role",
        "style",
      ],
      childList: true,
      subtree: true,
    });
    task.intersectionObserver = new IntersectionObserver(
      (entries) => {
        let hasNew = false;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const unit = task.elementToUnit.get(entry.target);
          task.intersectionObserver.unobserve(entry.target);
          if (unit) {
            task.pendingUnits.add(unit);
            hasNew = true;
          }
        }
        if (hasNew && !task.cancelled) {
          task.schedule();
        }
      },
      { rootMargin: "100% 0px 100% 0px" },
    );
    task.boxObserver = new IntersectionObserver(
      (entries) => {
        let hasNew = false;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const units = task.boxToUnits.get(entry.target);
          task.boxObserver.unobserve(entry.target);
          if (units) {
            for (const u of units) task.pendingUnits.add(u);
            task.boxToUnits.delete(entry.target);
            hasNew = true;
          }
        }
        if (hasNew && !task.cancelled) {
          task.schedule();
        }
      },
      { rootMargin: "100% 0px 100% 0px" },
    );

    pageTask = task;
    mountPagePill(task);
    if (task.smartContext && typeof getOrCreateWebPageSummary === "function") {
      const cached = typeof getCachedWebPageSummary === "function" ? getCachedWebPageSummary(settings) : "";
      if (cached) task.pageSummary = cached;
      else {
        task.summaryStarted = true;
        void getOrCreateWebPageSummary(settings, task.abortController?.signal)
          .then((res) => { if (res?.summary) task.pageSummary = res.summary; })
          .catch(() => {});
      }
    }
    const observedCount = await observePageBlocks(task);
    if (!observedCount && !task.cancelled) {
      toast("No new translatable blocks found");
    }
  }
