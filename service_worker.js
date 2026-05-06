const SETTINGS_KEY = "gtsSettings";
const STATE_KEY = "gtsState";
const LOG_KEY = "gtsLogs";
const RECENT_URLS_KEY = "gtsRecentUrls";

const MESSAGE_TYPES = {
  GET_STATUS: "GET_STATUS",
  SET_MAIN_TAB: "SET_MAIN_TAB",
  CLEAR_MAIN_TAB: "CLEAR_MAIN_TAB",
  PAUSE_FOR_TEN_MINUTES: "PAUSE_FOR_TEN_MINUTES",
  ADD_TEMP_WHITELIST_FOR_CURRENT_TAB: "ADD_TEMP_WHITELIST_FOR_CURRENT_TAB",
  GET_OPTIONS: "GET_OPTIONS",
  SAVE_OPTIONS: "SAVE_OPTIONS",
  GET_PANEL_DATA: "GET_PANEL_DATA"
};

const DEFAULT_SETTINGS = {
  suppressMode: "workspace",
  graceMs: 800,
  maxLogEntries: 100,
  whitelistPatterns: [
    "/login*",
    "/auth*",
    "/billing*",
    "/help*",
    "/support*"
  ],
  openSidePanelOnAction: false
};

const DEFAULT_STATE = {
  mainTabId: null,
  pausedUntil: 0,
  temporaryWhitelistEntries: []
};

const TRACKING_PREFIXES = ["utm_", "fbclid", "gclid", "ref", "source"];
const TEMP_WHITELIST_DURATION_MS = 30 * 60 * 1000;
const MAIN_TAB_IDLE_EXPIRE_MS = 6 * 60 * 60 * 1000;
const recentTabMeta = new Map();
const pendingSuppressions = new Map();

chrome.runtime.onInstalled.addListener(() => {
  void ensureDefaults();
});

chrome.runtime.onStartup.addListener(() => {
  void ensureDefaults();
});

chrome.tabs.onCreated.addListener((tab) => {
  recentTabMeta.set(tab.id, {
    createdAt: Date.now(),
    openerTabId: tab.openerTabId ?? null
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  recentTabMeta.delete(tabId);
  clearPendingSuppression(tabId);
  void clearMainTabIfMatches(tabId, "closed");
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = changeInfo.url || tab.url;
  if (!url) {
    return;
  }

  void updateSidePanelForTab(tabId, url);
  void validateMainTabState();

  if (isGensparkUrl(url)) {
    void saveRecentGensparkUrl(url);
  }

  if (!shouldWatchUrl(url)) {
    return;
  }

  if (changeInfo.url || changeInfo.status === "complete") {
    void scheduleSuppression(tabId, url, "tabs.onUpdated");
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await updateSidePanelForTab(tabId, tab.url || "");
    await validateMainTabState();
  } catch (error) {
    console.warn("Failed to update side panel on activation.", error);
  }
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  if (!shouldWatchUrl(details.url)) {
    return;
  }
  void saveRecentGensparkUrl(details.url);
  void scheduleSuppression(details.tabId, details.url, "webNavigation.onHistoryStateUpdated");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) {
    return false;
  }

  void (async () => {
    try {
      switch (message.type) {
        case MESSAGE_TYPES.GET_STATUS: {
          const payload = await buildStatusPayload();
          sendResponse({ ok: true, ...payload });
          return;
        }
        case MESSAGE_TYPES.SET_MAIN_TAB: {
          const targetTabId = Number(message.payload?.tabId);
          if (!Number.isFinite(targetTabId)) {
            sendResponse({ ok: false, error: "タブ ID が不正です。" });
            return;
          }
          await updateState({ mainTabId: targetTabId });
          sendResponse({ ok: true });
          return;
        }
        case MESSAGE_TYPES.CLEAR_MAIN_TAB: {
          await updateState({ mainTabId: null });
          sendResponse({ ok: true });
          return;
        }
        case MESSAGE_TYPES.PAUSE_FOR_TEN_MINUTES: {
          await updateState({ pausedUntil: Date.now() + 10 * 60 * 1000 });
          sendResponse({ ok: true });
          return;
        }
        case MESSAGE_TYPES.ADD_TEMP_WHITELIST_FOR_CURRENT_TAB: {
          const entry = await addTemporaryWhitelistForCurrentTab();
          sendResponse({ ok: true, entry });
          return;
        }
        case MESSAGE_TYPES.GET_OPTIONS: {
          const settings = await loadSettings();
          sendResponse({ ok: true, settings });
          return;
        }
        case MESSAGE_TYPES.SAVE_OPTIONS: {
          const settings = await saveSettings(message.payload || {});
          sendResponse({ ok: true, settings });
          return;
        }
        case MESSAGE_TYPES.GET_PANEL_DATA: {
          const [payload, recentUrls] = await Promise.all([
            buildStatusPayload(),
            loadRecentUrls()
          ]);
          sendResponse({ ok: true, ...payload, recentUrls });
          return;
        }
        default:
          sendResponse({ ok: false, error: "未対応のメッセージです。" });
      }
    } catch (error) {
      console.error("Message handling failed.", error);
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : "予期しないエラーが発生しました。"
      });
    }
  })();

  return true;
});

async function ensureDefaults() {
  const settings = await loadSettings();
  await saveSettings(settings);
  const state = await loadState();
  await saveState(state);
}

async function scheduleSuppression(tabId, rawUrl, trigger) {
  try {
    const settings = await loadSettings();
    if (!shouldWatchUrl(rawUrl)) {
      return;
    }

    clearPendingSuppression(tabId);
    const timeoutId = setTimeout(() => {
      void suppressIfNeeded(tabId, rawUrl, trigger);
    }, Math.max(100, Number(settings.graceMs) || DEFAULT_SETTINGS.graceMs));

    pendingSuppressions.set(tabId, timeoutId);
  } catch (error) {
    console.warn("Failed to schedule suppression.", error);
  }
}

function clearPendingSuppression(tabId) {
  const timeoutId = pendingSuppressions.get(tabId);
  if (timeoutId) {
    clearTimeout(timeoutId);
    pendingSuppressions.delete(tabId);
  }
}

async function suppressIfNeeded(sourceTabId, expectedUrl, trigger) {
  clearPendingSuppression(sourceTabId);

  try {
    const [settings, state] = await Promise.all([loadSettings(), validateMainTabState()]);

    if (Date.now() < Number(state.pausedUntil || 0)) {
      return;
    }

    const sourceTab = await chrome.tabs.get(sourceTabId).catch(() => null);
    if (!sourceTab || !sourceTab.url || !isGensparkUrl(sourceTab.url)) {
      return;
    }

    if (isWhitelistedUrl(sourceTab.url, settings.whitelistPatterns, state.temporaryWhitelistEntries)) {
      return;
    }

    const meta = recentTabMeta.get(sourceTabId);
    if (!meta) {
      return;
    }

    const tabAge = Date.now() - meta.createdAt;
    if (tabAge > Math.max(20000, settings.graceMs * 10)) {
      return;
    }

    if (expectedUrl && normalizeUrl(sourceTab.url) !== normalizeUrl(expectedUrl)) {
      return;
    }

    const allTabs = await chrome.tabs.query({});
    const candidates = allTabs.filter((tab) => {
      if (!tab.id || tab.id === sourceTabId || !tab.url) {
        return false;
      }
      if (!isGensparkUrl(tab.url)) {
        return false;
      }
      if (isWhitelistedUrl(tab.url, settings.whitelistPatterns, state.temporaryWhitelistEntries)) {
        return false;
      }
      return getPurposeKey(tab.url, settings.suppressMode) === getPurposeKey(sourceTab.url, settings.suppressMode);
    });

    if (!candidates.length) {
      return;
    }

    const targetTab = chooseBestCandidate(candidates, state.mainTabId);
    if (!targetTab || !targetTab.id) {
      return;
    }

    const targetNeedsUpdate = normalizeUrl(targetTab.url || "") !== normalizeUrl(sourceTab.url);
    if (targetNeedsUpdate) {
      await chrome.tabs.update(targetTab.id, { url: sourceTab.url }).catch(() => null);
    }

    await chrome.tabs.update(targetTab.id, { active: true }).catch(() => null);
    if (typeof targetTab.windowId === "number") {
      await chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => null);
    }

    await appendLogEntry({
      timestamp: Date.now(),
      sourceTabId,
      targetTabId: targetTab.id,
      sourceUrl: sourceTab.url,
      targetUrl: targetNeedsUpdate ? sourceTab.url : (targetTab.url || ""),
      reason: `${trigger}:${settings.suppressMode}`
    });

    await chrome.tabs.remove(sourceTabId).catch(() => null);
  } catch (error) {
    console.warn("Suppression skipped due to error.", error);
  }
}

function chooseBestCandidate(candidates, mainTabId) {
  const sorted = [...candidates].sort((left, right) => {
    const leftMain = left.id === mainTabId ? 1 : 0;
    const rightMain = right.id === mainTabId ? 1 : 0;
    if (leftMain !== rightMain) {
      return rightMain - leftMain;
    }

    const leftActive = left.active ? 1 : 0;
    const rightActive = right.active ? 1 : 0;
    if (leftActive !== rightActive) {
      return rightActive - leftActive;
    }

    return (right.lastAccessed || 0) - (left.lastAccessed || 0);
  });

  return sorted[0] || null;
}

function shouldWatchUrl(url) {
  return isGensparkUrl(url);
}

function isGensparkUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname.endsWith(".genspark.ai");
  } catch (error) {
    return false;
  }
}

function normalizeUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    parsed.hash = "";

    const keptParams = [...parsed.searchParams.entries()]
      .filter(([key]) => {
        return !TRACKING_PREFIXES.some((prefix) => key === prefix || key.startsWith(prefix));
      })
      .sort(([left], [right]) => left.localeCompare(right));

    parsed.search = "";
    keptParams.forEach(([key, value]) => {
      parsed.searchParams.append(key, value);
    });

    return parsed.toString();
  } catch (error) {
    return rawUrl;
  }
}

function getPurposeKey(rawUrl, suppressMode) {
  try {
    const parsed = new URL(normalizeUrl(rawUrl));
    const pathSegments = parsed.pathname.split("/").filter(Boolean);

    if (suppressMode === "strict") {
      return `${parsed.origin}${parsed.pathname}${parsed.search}`;
    }

    if (suppressMode === "domain") {
      const firstSegment = pathSegments[0] || "";
      return `${parsed.origin}/${firstSegment}`;
    }

    return `${parsed.origin}${parsed.pathname}`;
  } catch (error) {
    return rawUrl;
  }
}

function isWhitelistedUrl(rawUrl, patterns, temporaryEntries) {
  if (!isGensparkUrl(rawUrl)) {
    return true;
  }

  try {
    const parsed = new URL(rawUrl);
    const activeTemporaryPatterns = (temporaryEntries || [])
      .filter((entry) => Number(entry.expiresAt || 0) > Date.now())
      .map((entry) => entry.pattern);
    const mergedPatterns = [...(patterns || []), ...activeTemporaryPatterns];

    return mergedPatterns.some((pattern) => {
      const trimmed = String(pattern || "").trim();
      if (!trimmed) {
        return false;
      }
      if (trimmed.startsWith("/")) {
        return wildcardMatch(trimmed, parsed.pathname);
      }
      return wildcardMatch(trimmed, parsed.href);
    });
  } catch (error) {
    return true;
  }
}

function wildcardMatch(pattern, value) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`, "i").test(value);
}

async function updateSidePanelForTab(tabId, url) {
  try {
    await chrome.sidePanel.setOptions({
      tabId,
      path: "sidepanel.html",
      enabled: isGensparkUrl(url)
    });
  } catch (error) {
    console.warn("Failed to update side panel options.", error);
  }
}

async function buildStatusPayload() {
  const [settings, state, logs] = await Promise.all([
    loadSettings(),
    validateMainTabState(),
    loadLogs()
  ]);

  return {
    settings,
    state,
    recentLogs: logs.slice(0, 3),
    temporaryWhitelistCount: state.temporaryWhitelistEntries.length
  };
}

async function loadSettings() {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return {
    ...DEFAULT_SETTINGS,
    ...(stored[SETTINGS_KEY] || {})
  };
}

async function saveSettings(patch) {
  const current = await loadSettings();
  const next = {
    ...current,
    ...patch,
    graceMs: Math.max(100, Number(patch.graceMs ?? current.graceMs)),
    maxLogEntries: Math.max(10, Number(patch.maxLogEntries ?? current.maxLogEntries)),
    whitelistPatterns: Array.isArray(patch.whitelistPatterns)
      ? patch.whitelistPatterns
      : current.whitelistPatterns
  };

  await chrome.storage.local.set({
    [SETTINGS_KEY]: next
  });
  return next;
}

async function loadState() {
  const stored = await chrome.storage.local.get(STATE_KEY);
  const merged = {
    ...DEFAULT_STATE,
    ...(stored[STATE_KEY] || {})
  };
  merged.temporaryWhitelistEntries = normalizeTemporaryWhitelistEntries(merged.temporaryWhitelistEntries);
  return merged;
}

function normalizeTemporaryWhitelistEntries(entries) {
  return Array.isArray(entries)
    ? entries.filter((entry) => entry && entry.pattern && Number(entry.expiresAt || 0) > Date.now())
    : [];
}

async function updateState(patch) {
  const current = await validateMainTabState();
  const next = {
    ...current,
    ...patch
  };
  if (Object.prototype.hasOwnProperty.call(next, "temporaryWhitelistEntries")) {
    next.temporaryWhitelistEntries = normalizeTemporaryWhitelistEntries(next.temporaryWhitelistEntries);
  }
  await saveState(next);
  return next;
}

async function saveState(state) {
  await chrome.storage.local.set({
    [STATE_KEY]: state
  });
}

async function loadLogs() {
  const stored = await chrome.storage.local.get(LOG_KEY);
  return Array.isArray(stored[LOG_KEY]) ? stored[LOG_KEY] : [];
}

async function appendLogEntry(entry) {
  const settings = await loadSettings();
  const current = await loadLogs();
  const next = [entry, ...current].slice(0, settings.maxLogEntries);
  await chrome.storage.local.set({
    [LOG_KEY]: next
  });
}

async function saveRecentGensparkUrl(url) {
  const normalized = normalizeUrl(url);
  const stored = await loadRecentUrls();
  const deduped = [normalized, ...stored.filter((item) => item !== normalized)].slice(0, 5);
  await chrome.storage.local.set({
    [RECENT_URLS_KEY]: deduped
  });
}

async function loadRecentUrls() {
  const stored = await chrome.storage.local.get(RECENT_URLS_KEY);
  return Array.isArray(stored[RECENT_URLS_KEY]) ? stored[RECENT_URLS_KEY] : [];
}

async function validateMainTabState() {
  const [state, settings] = await Promise.all([loadState(), loadSettings()]);
  const nextState = {
    ...state,
    temporaryWhitelistEntries: normalizeTemporaryWhitelistEntries(state.temporaryWhitelistEntries)
  };

  let changed = nextState.temporaryWhitelistEntries.length !== (state.temporaryWhitelistEntries || []).length;

  if (nextState.mainTabId) {
    const mainTab = await chrome.tabs.get(nextState.mainTabId).catch(() => null);
    const mainTabInvalid = !mainTab ||
      !mainTab.url ||
      !isGensparkUrl(mainTab.url) ||
      isWhitelistedUrl(mainTab.url, settings.whitelistPatterns, nextState.temporaryWhitelistEntries) ||
      Date.now() - Number(mainTab.lastAccessed || 0) > MAIN_TAB_IDLE_EXPIRE_MS;

    if (mainTabInvalid) {
      nextState.mainTabId = null;
      changed = true;
    }
  }

  if (changed) {
    await saveState(nextState);
  }

  return nextState;
}

async function clearMainTabIfMatches(tabId, reason) {
  const state = await loadState();
  if (state.mainTabId !== tabId) {
    return;
  }

  await appendLogEntry({
    timestamp: Date.now(),
    sourceTabId: tabId,
    targetTabId: null,
    sourceUrl: "",
    targetUrl: "",
    reason: `mainTabExpired:${reason}`
  });

  await saveState({
    ...state,
    mainTabId: null
  });
}

async function addTemporaryWhitelistForCurrentTab() {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });

  if (!tab?.url || !isGensparkUrl(tab.url)) {
    throw new Error("現在のタブは Genspark 対象 URL ではありません。");
  }

  const state = await loadState();
  const pattern = buildTemporaryWhitelistPattern(tab.url);
  const nextEntry = {
    pattern,
    createdAt: Date.now(),
    expiresAt: Date.now() + TEMP_WHITELIST_DURATION_MS,
    sourceUrl: normalizeUrl(tab.url)
  };

  const entries = normalizeTemporaryWhitelistEntries(state.temporaryWhitelistEntries)
    .filter((entry) => entry.pattern !== pattern);
  entries.unshift(nextEntry);

  await saveState({
    ...state,
    temporaryWhitelistEntries: entries.slice(0, 20)
  });

  return nextEntry;
}

function buildTemporaryWhitelistPattern(rawUrl) {
  const parsed = new URL(normalizeUrl(rawUrl));
  return `${parsed.origin}${parsed.pathname}*`;
}
