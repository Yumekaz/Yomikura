void (async () => {
  const url = new URL(window.location.href);
  // Suwayomi's relay appends '?' to the requested return URL. Yomikura
  // requests a fragment so the provider response never reaches access logs.
  const params = new URLSearchParams(url.hash.slice(1));
  window.history.replaceState(null, '', url.pathname);
  const message = document.querySelector('#result');
  try {
    const state = JSON.parse(params.get('state') ?? '');
    if (!/^[a-f0-9]{32}$/.test(state?.nonce) || ![1, 2, 4, 5].includes(state?.trackerId) ||
        ['state', 'code', 'access_token', 'error'].some((key) => params.getAll(key).length > 1)) throw new Error();
    const result = { nonce: state.nonce, trackerId: state.trackerId };
    if (params.has('error')) result.denied = true;
    else {
      result.value = params.get(state.trackerId === 2 ? 'access_token' : 'code');
      if (!result.value || result.value.length > 8192 || /[\s&#]/.test(result.value)) throw new Error();
    }
    if (url.hostname === '127.0.0.1' && url.pathname === '/desktop-tracker-return.html') {
      const response = await fetch('/tracker-result', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(result),
      });
      if (!response.ok) throw new Error();
    } else {
      const channel = new BroadcastChannel('yomikura-tracker-' + result.nonce);
      try {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(reject, 1800);
          channel.onmessage = (event) => {
            if (event.data !== 'received') return;
            clearTimeout(timer);
            resolve();
          };
          channel.postMessage(result);
        });
      } finally { channel.close(); }
    }
    message.textContent = 'Return to Yomikura to see the sign-in result. You can close this tab.';
  } catch {
    message.textContent = 'This sign-in request is no longer available. Start again from Yomikura’s tracker settings.';
  }
})();
