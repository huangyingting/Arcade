const state = {
  recording: false,
  paused: false,
  tabId: null,
  name: '',
  steps: [],
};

function updateBadge() {
  if (!state.recording) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }
  chrome.action.setBadgeBackgroundColor({ color: state.paused ? '#64748b' : '#b95030' });
  chrome.action.setBadgeText({ text: state.paused ? 'II' : String(state.steps.length) });
}

async function captureStep(tab, clickMeta) {
  if (!state.recording || state.paused || state.steps.length >= 30) return;
  try {
    const screenshotDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    state.steps.push({
      screenshotDataUrl,
      title: clickMeta?.label ? `Click "${clickMeta.label}"` : (tab.title || `Step ${state.steps.length + 1}`),
      label: clickMeta?.label || '',
      url: tab.url || '',
      width: clickMeta?.width || 1440,
      height: clickMeta?.height || 900,
      click: clickMeta && typeof clickMeta.x === 'number' && typeof clickMeta.y === 'number'
        ? { x: clickMeta.x, y: clickMeta.y }
        : null,
    });
    updateBadge();
  } catch (error) {
    console.warn('Showreel capture failed:', error);
  }
}

async function injectIntoTab(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  } catch (error) {
    console.warn('Could not inject recorder content script:', error);
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (state.recording && tabId === state.tabId && changeInfo.status === 'complete') {
    void injectIntoTab(tabId);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_STATE') {
    sendResponse({ recording: state.recording, paused: state.paused, count: state.steps.length, name: state.name });
    return false;
  }

  if (message.type === 'START_RECORDING') {
    (async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) {
        sendResponse({ ok: false, error: 'No active browser tab found.' });
        return;
      }
      state.recording = true;
      state.paused = false;
      state.tabId = tab.id;
      state.name = message.name || tab.title || 'Recorded walkthrough';
      state.steps = [];
      await injectIntoTab(tab.id);
      await captureStep(tab, { label: 'Start screen', width: tab.width || 1440, height: tab.height || 900 });
      updateBadge();
      sendResponse({ ok: true, count: state.steps.length });
    })();
    return true;
  }

  if (message.type === 'TOGGLE_PAUSE') {
    state.paused = !state.paused;
    updateBadge();
    sendResponse({ ok: true, paused: state.paused });
    return false;
  }

  if (message.type === 'DISCARD_RECORDING') {
    state.recording = false;
    state.paused = false;
    state.tabId = null;
    state.steps = [];
    updateBadge();
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'CONTENT_CLICK') {
    if (state.recording && !state.paused && sender.tab && sender.tab.id === state.tabId) {
      void captureStep(sender.tab, message.payload);
    }
    return false;
  }

  if (message.type === 'FINISH_AND_UPLOAD') {
    (async () => {
      try {
        const { serverUrl, captureToken } = await chrome.storage.local.get(['serverUrl', 'captureToken']);
        if (!serverUrl || !captureToken) {
          sendResponse({ ok: false, error: 'Configure your Showreel Server URL and Capture Token first.' });
          return;
        }
        if (!state.steps.length) {
          sendResponse({ ok: false, error: 'No steps have been recorded yet.' });
          return;
        }
        const endpoint = `${serverUrl.replace(/\/+$/, '')}/api/flows/ingest-recording`;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${captureToken.trim()}`,
          },
          body: JSON.stringify({
            name: message.name || state.name || 'Recorded walkthrough',
            steps: state.steps,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          sendResponse({ ok: false, error: data.error || `Upload failed (HTTP ${response.status}).` });
          return;
        }
        const editUrl = `${serverUrl.replace(/\/+$/, '')}${data.editUrl}`;
        state.recording = false;
        state.paused = false;
        state.tabId = null;
        state.steps = [];
        updateBadge();
        await chrome.tabs.create({ url: editUrl });
        sendResponse({ ok: true, editUrl, stepsCount: data.stepsCount });
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Upload failed.' });
      }
    })();
    return true;
  }

  return false;
});
