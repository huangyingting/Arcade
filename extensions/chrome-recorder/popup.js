const serverUrlInput = document.getElementById('serverUrl');
const tokenInput = document.getElementById('captureToken');
const nameInput = document.getElementById('demoName');
const idleActions = document.getElementById('idleActions');
const activeActions = document.getElementById('activeActions');
const pauseBtn = document.getElementById('pauseBtn');
const statusBox = document.getElementById('status');

function setStatus(text, isError = false) {
  statusBox.textContent = text;
  statusBox.className = isError ? 'status error' : 'status';
}

function render(state) {
  if (state.recording) {
    idleActions.style.display = 'none';
    activeActions.style.display = 'block';
    pauseBtn.textContent = state.paused ? 'Resume' : 'Pause';
    setStatus(state.paused ? `Paused · ${state.count} steps captured.` : `Recording · ${state.count} steps captured. Click through your app.`);
  } else {
    idleActions.style.display = 'block';
    activeActions.style.display = 'none';
  }
}

chrome.storage.local.get(['serverUrl', 'captureToken'], (saved) => {
  if (saved.serverUrl) serverUrlInput.value = saved.serverUrl;
  if (saved.captureToken) tokenInput.value = saved.captureToken;
});

function persistConfig() {
  chrome.storage.local.set({
    serverUrl: serverUrlInput.value.trim(),
    captureToken: tokenInput.value.trim(),
  });
}

serverUrlInput.addEventListener('change', persistConfig);
tokenInput.addEventListener('change', persistConfig);

chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
  if (state) render(state);
});

document.getElementById('startBtn').addEventListener('click', () => {
  persistConfig();
  if (!serverUrlInput.value.trim() || !tokenInput.value.trim()) {
    setStatus('Enter both your Arcade Server URL and Capture Token first.', true);
    return;
  }
  chrome.runtime.sendMessage({ type: 'START_RECORDING', name: nameInput.value.trim() }, (res) => {
    if (!res?.ok) setStatus(res?.error || 'Could not start recording.', true);
    else render({ recording: true, paused: false, count: res.count || 1 });
  });
});

pauseBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'TOGGLE_PAUSE' }, (res) => {
    chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
      if (state) render(state);
      else if (res) pauseBtn.textContent = res.paused ? 'Resume' : 'Pause';
    });
  });
});

document.getElementById('discardBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'DISCARD_RECORDING' }, () => {
    render({ recording: false, paused: false, count: 0 });
    setStatus('Recording discarded.');
  });
});

document.getElementById('finishBtn').addEventListener('click', () => {
  persistConfig();
  setStatus('Uploading captured screenshots to Arcade Studio…');
  chrome.runtime.sendMessage({ type: 'FINISH_AND_UPLOAD', name: nameInput.value.trim() }, (res) => {
    if (!res?.ok) setStatus(res?.error || 'Upload failed.', true);
    else {
      render({ recording: false, paused: false, count: 0 });
      setStatus(`Uploaded ${res.stepsCount} steps. Opened editor in a new tab.`);
    }
  });
});
