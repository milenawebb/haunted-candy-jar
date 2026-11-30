/**
 * A visitor who opened an older build keeps seeing it until the new service
 * worker takes over. The worker already activates at once (autoUpdate), so
 * this reloads the page once when it does, but never while a dialog is open
 * (it waits for the dialog to close so nothing typed is lost).
 * Side effects live here, in a service file.
 */
export function reloadWhenUpdated(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  // No controller yet means a first visit: the worker taking over is not an update.
  if (!navigator.serviceWorker.controller) return
  let reloaded = false
  const reload = () => {
    if (reloaded) return
    if (document.querySelector('[role="dialog"]')) {
      window.setTimeout(reload, 1500)
      return
    }
    reloaded = true
    window.location.reload()
  }
  navigator.serviceWorker.addEventListener('controllerchange', reload)
}
