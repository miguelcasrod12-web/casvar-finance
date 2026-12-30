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
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
