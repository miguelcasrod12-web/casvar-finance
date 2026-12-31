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
    movements: []
  };
}

/**
 * Unifica el modelo anterior (executed_expenses / executed_incomes / transfers)
 * en una sola colección `movements`. Es idempotente: si ya existe `movements`,
 * conserva esos registros y solo incorpora los que falten de las colecciones
 * antiguas.
 */
export function migrateState(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const state = { ...createEmptyState(), ...source };
  const movements = [];
  const seen = new Set();

  const add = (movement) => {
    if (!movement || !movement.id || seen.has(movement.id)) return;
    seen.add(movement.id);
    movements.push(movement);
  };

  if (Array.isArray(source.movements)) {
    source.movements.forEach(m => {
      if (!m) return;
      add({
        ...m,
        type: m.type || (m.source_account_id && m.destination_account_id ? 'transferencia' : 'gasto'),
        source_account_id: m.source_account_id || null,
        destination_account_id: m.destination_account_id || null,
        programmed_expense_id: m.programmed_expense_id || null,
        programmed_income_id: m.programmed_income_id || null,
        is_tax: !!m.is_tax,
        related_movement_id: m.related_movement_id || m.related_executed_id || null
      });
    });
  }

  if (Array.isArray(source.executed_expenses)) {
    source.executed_expenses.forEach(e => {
      if (!e) return;
      add({
        id: e.id,
        quincena_id: e.quincena_id,
        type: 'gasto',
        source_account_id: e.account_id || null,
        destination_account_id: null,
        amount: Number(e.amount) || 0,
        executed_at: e.executed_at || null,
        responsible_id: e.responsible_id || null,
        created_by: e.created_by || null,
        description: e.description || '',
        programmed_expense_id: e.programmed_expense_id || null,
        programmed_income_id: null,
        photo_url: e.photo_url || null,
        is_tax: !!e.is_tax,
        related_movement_id: e.related_executed_id || null
      });
    });
  }

  if (Array.isArray(source.executed_incomes)) {
    source.executed_incomes.forEach(i => {
      if (!i) return;
      add({
        id: i.id,
        quincena_id: i.quincena_id,
        type: 'ingreso',
        source_account_id: null,
        destination_account_id: i.account_id || null,
        amount: Number(i.amount) || 0,
        executed_at: i.executed_at || null,
        responsible_id: i.responsible_id || null,
        created_by: i.created_by || null,
        description: i.description || '',
        programmed_expense_id: null,
        programmed_income_id: i.programmed_income_id || null,
        photo_url: null,
        is_tax: false,
        related_movement_id: null
      });
    });
  }

  if (Array.isArray(source.transfers)) {
    source.transfers.forEach(t => {
      if (!t) return;
      add({
        id: t.id,
        quincena_id: t.quincena_id,
        type: 'transferencia',
        source_account_id: t.source_account_id || null,
        destination_account_id: t.dest_account_id || null,
        amount: Number(t.amount) || 0,
        executed_at: t.executed_at || null,
        responsible_id: t.responsible_id || null,
        created_by: t.created_by || null,
        description: t.description || '',
        programmed_expense_id: null,
        programmed_income_id: null,
        photo_url: null,
        is_tax: false,
        related_movement_id: null
      });
    });
  }

  state.movements = movements;
  delete state.executed_expenses;
  delete state.executed_incomes;
  delete state.transfers;
  state.schema_version = SCHEMA_VERSION;
  return state;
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
        this.state = migrateState(parsed);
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

    this.state = migrateState(state);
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
      const newState = migrateState(remoteData);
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
    this.state = migrateState({ ...newState, current_user_id: currentUserId });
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
