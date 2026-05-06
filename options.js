const MESSAGE_TYPES = {
  GET_OPTIONS: "GET_OPTIONS",
  SAVE_OPTIONS: "SAVE_OPTIONS"
};

const fields = {
  suppressMode: document.getElementById("suppress-mode"),
  graceMs: document.getElementById("grace-ms"),
  maxLogEntries: document.getElementById("max-log-entries"),
  whitelistPatterns: document.getElementById("whitelist-patterns"),
  openSidePanelOnAction: document.getElementById("open-sidepanel-on-action"),
  saveButton: document.getElementById("save-button"),
  status: document.getElementById("status")
};

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  void loadOptions();
});

function bindEvents() {
  fields.saveButton.addEventListener("click", async () => {
    const payload = {
      suppressMode: fields.suppressMode.value,
      graceMs: Number(fields.graceMs.value),
      maxLogEntries: Number(fields.maxLogEntries.value),
      whitelistPatterns: fields.whitelistPatterns.value
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean),
      openSidePanelOnAction: fields.openSidePanelOnAction.checked
    };

    const response = await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.SAVE_OPTIONS,
      payload
    });

    fields.status.textContent = response?.ok
      ? "設定を保存しました。"
      : (response?.error || "設定の保存に失敗しました。");
  });
}

async function loadOptions() {
  const response = await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.GET_OPTIONS
  });

  if (!response?.ok) {
    fields.status.textContent = response?.error || "設定の読込に失敗しました。";
    return;
  }

  const settings = response.settings;
  fields.suppressMode.value = settings.suppressMode;
  fields.graceMs.value = String(settings.graceMs);
  fields.maxLogEntries.value = String(settings.maxLogEntries);
  fields.whitelistPatterns.value = (settings.whitelistPatterns || []).join("\n");
  fields.openSidePanelOnAction.checked = Boolean(settings.openSidePanelOnAction);
}
