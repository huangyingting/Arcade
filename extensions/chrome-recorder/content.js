(() => {
  if (window.__showreelRecorderInstalled) return;
  window.__showreelRecorderInstalled = true;

  function extractLabel(target) {
    if (!target || !(target instanceof Element)) return '';
    const interactive = target.closest('button,a,[role="button"],input,select,textarea,label') || target;
    const raw =
      interactive.getAttribute('aria-label') ||
      interactive.getAttribute('title') ||
      interactive.getAttribute('placeholder') ||
      interactive.textContent ||
      interactive.tagName;
    return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  }

  window.addEventListener(
    'click',
    (event) => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const x = Math.max(0.02, Math.min(0.98, event.clientX / vw));
      const y = Math.max(0.02, Math.min(0.98, event.clientY / vh));
      chrome.runtime.sendMessage({
        type: 'CONTENT_CLICK',
        payload: {
          x: Number(x.toFixed(4)),
          y: Number(y.toFixed(4)),
          label: extractLabel(event.target),
          width: vw,
          height: vh,
        },
      });
    },
    true,
  );
})();
