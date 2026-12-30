import { LOCAL_KEY, CLOUD_STATE_ID, SCHEMA_VERSION, getSupabaseClient } from './config.js';
import { hooks } from './hooks.js';

export function createEmptyState() {
  return {
    schema_version: SCHEMA_VERSION,
    current_user_id: 'eli',
    profiles: [
      { id: 'eli', name: 'Eli' },
      { id: 'miguel', name: 'Miguel' }
    ],
    accounts: [],
    expense_templates: [],
    quincenas: [],
    quincena_accounts: [],
    programmed_expenses: [],
    programmed_incomes: [],
    executed_expenses: [],
    executed_incomes: [],
    transfers: []
  };
}

export const Repo = {
  state: createEmptyState(),
  isCloud: false,
  supabase: null,
  currentAuthUser: null,
  currentMember: null,
  remoteUpdatedAt: null,
  remoteUpdatedBy: null,
  syncStatus: 'local', // local | synced | saving | conflict | error
  lastError: null,
  _pushQueue: Promise.resolve(),
  _conflictPromptShown: false,
  _needsInitialPush: false,

  loadLocal() {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.state = { ...createEmptyState(), ...parsed };
      } else {
        this.state = createEmptyState();
        this.saveLocalOnly();
      }
    } catch (err) {
      console.error('Error cargando localStorage:', err);
      this.state = createEmptyState();
    }
    return this.state;
  },

  saveLocalOnly() {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(this.state));
    } catch (err) {
      console.error('Error guardando localStorage:', err);
      hooks.toast('Error guardando datos en el navegador', 'danger');
    }
  },

  save(opts = {}) {
    this.saveLocalOnly();
    if (this.isCloud) {
      this.pushCloud(opts);
    }
  },

  initCloud(config) {
    this.supabase = getSupabaseClient(config);
    this.isCloud = true;
    this.syncStatus = 'synced';
  },

  async loadFromCloud() {
    const sb = this.supabase;
    let { data: row, error } = await sb
      .from('workspace_state')
      .select('data, updated_at, updated_by')
      .eq('id', CLOUD_STATE_ID)
      .maybeSingle();

    if (error) throw error;

    if (!row) {
      const { data: inserted, error: insErr } = await sb
        .from('workspace_state')
        .insert({ id: CLOUD_STATE_ID, data: {} })
        .select('data, updated_at, updated_by')
        .single();
      if (insErr) throw insErr;
      row = inserted;
    }

    const remoteData = row.data && typeof row.data === 'object' ? row.data : {};
    let state = createEmptyState();

    if (Object.keys(remoteData).length > 0) {
      state = { ...state, ...remoteData };
    } else {
      // Nube vacía: intentar migrar datos locales de la v0.1 si existen
      try {
        const localRaw = localStorage.getItem(LOCAL_KEY);
        if (localRaw) {
          const parsed = JSON.parse(localRaw);
          if (parsed && (parsed.accounts?.length || parsed.quincenas?.length || parsed.expense_templates?.length)) {
            state = { ...state, ...parsed };
            this._needsInitialPush = true;
          }
        }
      } catch (_) {}
    }

    this.state = state;
    this.remoteUpdatedAt = row.updated_at;
    this.remoteUpdatedBy = row.updated_by;
    if (this.currentMember) this.state.current_user_id = this.currentMember.id;
    this.saveLocalOnly();
  },

  pushCloud({ force = false } = {}) {
    if (!this.isCloud || !this.supabase) return Promise.resolve();
    const run = async () => {
      const sb = this.supabase;
      this.syncStatus = 'saving';
      hooks.updateSyncIndicator();
      try {
        const { data: remoteRow, error: fetchErr } = await sb
          .from('workspace_state')
          .select('updated_at, updated_by')
          .eq('id', CLOUD_STATE_ID)
          .maybeSingle();
        if (fetchErr) throw fetchErr;

        if (
          !force &&
          remoteRow &&
          this.remoteUpdatedAt &&
          new Date(remoteRow.updated_at).getTime() > new Date(this.remoteUpdatedAt).getTime() + 500
        ) {
          this.syncStatus = 'conflict';
          hooks.updateSyncIndicator();
          if (!this._conflictPromptShown) {
            this._conflictPromptShown = true;
            hooks.showConflictModal(remoteRow);
          }
          return;
        }

        const { data: savedRow, error: upsertErr } = await sb
          .from('workspace_state')
          .upsert({ id: CLOUD_STATE_ID, data: this.state })
          .select('updated_at, updated_by')
          .single();
        if (upsertErr) throw upsertErr;

        this.remoteUpdatedAt = savedRow.updated_at;
        this.remoteUpdatedBy = savedRow.updated_by;
        this.syncStatus = 'synced';
        this.lastError = null;
        this._conflictPromptShown = false;
        hooks.updateSyncIndicator();
      } catch (err) {
        console.error('Error sincronizando con Supabase:', err);
        this.syncStatus = 'error';
        this.lastError = err.message || String(err);
        hooks.updateSyncIndicator();
        hooks.toast(`Error al sincronizar: ${this.lastError}`, 'danger');
      }
    };
    this._pushQueue = this._pushQueue.then(run, run);
    return this._pushQueue;
  },

  async syncFromCloud(manual = false) {
    if (!this.isCloud || !this.supabase) return;
    this.syncStatus = 'saving';
    hooks.updateSyncIndicator();
    try {
      const { data: row, error } = await this.supabase
        .from('workspace_state')
        .select('data, updated_at, updated_by')
        .eq('id', CLOUD_STATE_ID)
        .maybeSingle();
      if (error) throw error;
      if (!row) {
        hooks.toast('No hay datos en la nube', 'danger');
        return;
      }
      const remoteData = row.data && typeof row.data === 'object' ? row.data : {};
      const newState = { ...createEmptyState(), ...remoteData };
      if (this.currentMember) newState.current_user_id = this.currentMember.id;
      this.state = newState;
      this.remoteUpdatedAt = row.updated_at;
      this.remoteUpdatedBy = row.updated_by;
      this.saveLocalOnly();
      this.syncStatus = 'synced';
      this.lastError = null;
      this._conflictPromptShown = false;
      hooks.updateSyncIndicator();
      if (manual) hooks.toast('Datos sincronizados', 'success');
      hooks.render();
    } catch (err) {
      console.error('Error recargando de Supabase:', err);
      this.syncStatus = 'error';
      this.lastError = err.message || String(err);
      hooks.updateSyncIndicator();
      hooks.toast(`Error al recargar: ${this.lastError}`, 'danger');
    }
  },

  replaceAll(newState, opts = {}) {
    const currentUserId = this.currentMember
      ? this.currentMember.id
      : (this.state.current_user_id || 'eli');
    this.state = { ...createEmptyState(), ...newState, current_user_id: currentUserId };
    this.save(opts);
  },

  reset(opts = {}) {
    const currentUserId = this.currentMember
      ? this.currentMember.id
      : (this.state.current_user_id || 'eli');
    this.state = createEmptyState();
    this.state.current_user_id = currentUserId;
    this.save(opts);
  }
};

