const MESSAGE_TYPES = {
  GET_STATUS: "GET_STATUS",
  SET_MAIN_TAB: "SET_MAIN_TAB",
  CLEAR_MAIN_TAB: "CLEAR_MAIN_TAB",
  PAUSE_FOR_TEN_MINUTES: "PAUSE_FOR_TEN_MINUTES",
  ADD_TEMP_WHITELIST_FOR_CURRENT_TAB: "ADD_TEMP_WHITELIST_FOR_CURRENT_TAB"
};

const elements = {
  pauseStatus: document.getElementById("pause-status"),
  settingsSummary: document.getElementById("settings-summary"),
  mainTabStatus: document.getElementById("main-tab-status"),
  setMainTabButton: document.getElementById("set-main-tab-button"),
  clearMainTabButton: document.getElementById("clear-main-tab-button"),
  pauseButton: document.getElementById("pause-button"),
  temporaryWhitelistStatus: document.getElementById("temporary-whitelist-status"),
  tempWhitelistButton: document.getElementById("temp-whitelist-button"),
  recentLogs: document.getElementById("recent-logs")
};

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  void refreshPopup();
});

function bindEvents() {
  elements.setMainTabButton.addEventListener("click", async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      return;
    }
    await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.SET_MAIN_TAB,
      payload: { tabId: tab.id }
    });
    await refreshPopup();
  });

  elements.clearMainTabButton.addEventListener("click", async () => {
    await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.CLEAR_MAIN_TAB
    });
    await refreshPopup();
  });

  elements.pauseButton.addEventListener("click", async () => {
    await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.PAUSE_FOR_TEN_MINUTES
    });
    await refreshPopup();
  });

  elements.tempWhitelistButton.addEventListener("click", async () => {
    const response = await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.ADD_TEMP_WHITELIST_FOR_CURRENT_TAB
    });

    if (!response?.ok) {
      renderError(response?.error || "一時ホワイトリストの追加に失敗しました。");
      return;
    }

    await refreshPopup();
  });
}

async function refreshPopup() {
  const response = await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.GET_STATUS
  });

  if (!response?.ok) {
    renderError(response?.error || "状態の取得に失敗しました。");
    return;
  }

  renderStatus(response.settings, response.state, response.recentLogs);

  if (response.settings.openSidePanelOnAction) {
    const currentWindow = await chrome.windows.getCurrent();
    await chrome.sidePanel.open({ windowId: currentWindow.id }).catch(() => null);
  }
}

function renderStatus(settings, state, logs) {
  const now = Date.now();
  const paused = Number(state.pausedUntil || 0) > now;
  elements.pauseStatus.textContent = paused
    ? `停止中 ${formatTime(state.pausedUntil)}まで`
    : "稼働中";
  elements.pauseStatus.style.background = paused ? "#fee2e2" : "#dbeafe";
  elements.pauseStatus.style.color = paused ? "#b91c1c" : "#1d4ed8";

  elements.settingsSummary.innerHTML = [
    `抑制モード: ${labelSuppressMode(settings.suppressMode)}`,
    `猶予時間: ${settings.graceMs}ms`,
    `ログ件数上限: ${settings.maxLogEntries}`
  ].map((item) => `<li>${escapeHtml(item)}</li>`).join("");

  elements.mainTabStatus.textContent = state.mainTabId
    ? `メインタブ ID: ${state.mainTabId}`
    : "未設定です。";

  elements.temporaryWhitelistStatus.textContent = state.temporaryWhitelistEntries?.length
    ? `有効件数: ${state.temporaryWhitelistEntries.length}件`
    : "有効な一時許可はありません。";

  if (!logs.length) {
    elements.recentLogs.innerHTML = "<p class=\"empty\">ログはありません。</p>";
    return;
  }

  elements.recentLogs.innerHTML = logs.map((log) => {
    return `
      <div class="log-item">
        <strong>${escapeHtml(new Date(log.timestamp).toLocaleString("ja-JP", {
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit"
        }))}</strong><br>
        <span class="muted">source #${log.sourceTabId} → target #${log.targetTabId}</span><br>
        <span class="muted">${escapeHtml(log.reason)}</span>
      </div>
    `;
  }).join("");
}

function renderError(message) {
  elements.recentLogs.innerHTML = `<p class="empty">${escapeHtml(message)}</p>`;
}

function labelSuppressMode(value) {
  const labels = {
    strict: "strict",
    workspace: "workspace",
    domain: "domain"
  };
  return labels[value] || value;
}

function formatTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString("ja-JP", {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
