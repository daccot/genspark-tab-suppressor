const MESSAGE_TYPES = {
  GET_PANEL_DATA: "GET_PANEL_DATA"
};

const elements = {
  panelStatus: document.getElementById("panel-status"),
  recentUrls: document.getElementById("recent-urls")
};

document.addEventListener("DOMContentLoaded", () => {
  void refreshPanel();
});

async function refreshPanel() {
  const response = await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.GET_PANEL_DATA
  });

  if (!response?.ok) {
    elements.panelStatus.textContent = response?.error || "状態の取得に失敗しました。";
    return;
  }

  const paused = Number(response.state.pausedUntil || 0) > Date.now();
  elements.panelStatus.textContent = paused
    ? `現在は停止中です。${new Date(response.state.pausedUntil).toLocaleTimeString("ja-JP", {
        hour: "2-digit",
        minute: "2-digit"
      })} まで抑制しません。`
    : `現在は稼働中です。モード: ${response.settings.suppressMode}`;

  if (!response.recentUrls.length) {
    elements.recentUrls.innerHTML = "<p class=\"empty\">まだ記録がありません。</p>";
    return;
  }

  elements.recentUrls.innerHTML = `<ul>${response.recentUrls.map((url) => {
    return `<li>${escapeHtml(url)}</li>`;
  }).join("")}</ul>`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
