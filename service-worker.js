function enableActionClickSidePanel() {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
    // The side panel API is available in Chrome 114+.
  });
}

chrome.runtime.onInstalled.addListener(enableActionClickSidePanel);
chrome.runtime.onStartup.addListener(enableActionClickSidePanel);
