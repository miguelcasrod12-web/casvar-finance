import { hooks } from './hooks.js';
import { toast, updateSyncIndicator, showConflictModal, render } from './ui.js';
import { doLogout, boot } from './auth.js';

hooks.toast = toast;
hooks.updateSyncIndicator = updateSyncIndicator;
hooks.showConflictModal = showConflictModal;
hooks.render = render;
hooks.doLogout = doLogout;

boot();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const hadController = !!navigator.serviceWorker.controller;
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then((registration) => registration.update())
      .catch(() => {});
  });
}
