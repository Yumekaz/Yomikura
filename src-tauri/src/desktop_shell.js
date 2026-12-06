(() => {
  if (window.top !== window || location.origin !== "http://tauri.localhost") return;

  const worker = navigator.serviceWorker;
  const retryKey = "yomikura-retried-shell-startup";
  if (!worker?.controller) {
    sessionStorage.removeItem(retryKey);
    return;
  }
  if (sessionStorage.getItem(retryKey)) return;
  sessionStorage.setItem(retryKey, "1");

  // The cached document can lack the current app's scripts entirely. Stop it
  // before it runs. Unregistering takes effect for the next navigation, so this
  // window needs one reload. The new app removes only its obsolete shell caches.
  window.stop();
  void worker.getRegistration()
    .then((registration) => registration?.unregister())
    .catch((error) => console.error("Could not unregister the old app shell", error))
    .finally(() => location.reload());
})();
