import { isAdminMode, DEFAULT_SUPABASE_URL, DEFAULT_SUPABASE_KEY } from './config.js';
import { Repo } from './store.js';
import { buildDemoState } from './seed.js';
import { uid, todayISO, formatCOP } from './utils.js';
import { hooks } from './hooks.js';
import {
  getProfileName,
  getAccount,
  getQuincena,
  getOpenQuincena,
  getDraftQuincena,
  getOpeningBalance,
  ensureQuincenaAccount,
  calcAccountSummary,
  calcProgrammedExpenseStatus,
  calcProgrammedIncomeStatus,
  calcQuincenaTotals,
  maybeCreateTax,
  instantiateFixedExpenses,
  suggestNextQuincenaName,
  closeQuincena,
  unlockQuincena
} from './calc.js';

/**
 * =========================================================================
 * MÓDULO 4: UI / RENDERIZADO Y MODALES
 * =========================================================================
 */
export const UIState = {
  route: 'quincena',
  quincenaTab: 'gastos',
  viewingQuincenaId: null,
  accountOwnerFilter: 'all',
  filters: {
    gastos: 'sin_ejecutados',
    ingresos: 'sin_ejecutados',
    ejecutados: 'sin_4x1000',
    ejecutadosPersona: 'todos',
    ejecutadosTipo: 'ambos'
  }
};

export const NAV_ITEMS = [
  { id: 'quincena', label: 'Quincena', icon: '📅' },
  { id: 'cuentas', label: 'Cuentas', icon: '🏦' },
  { id: 'historial', label: 'Historial', icon: '🗂️' },
  { id: 'config', label: 'Config', icon: '⚙️' }
];

export function toast(message, type = 'default') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  document.getElementById('toastRoot').appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

export function timeAgo(iso) {
  if (!iso) return '—';
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const s = Math.floor(diff / 1000);
  if (s < 60) return 'hace instantes';
  const m = Math.floor(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h} h`;
  return new Date(iso).toLocaleDateString();
}

export function updateSyncIndicator() {
  const el = document.getElementById('syncIndicator');
  if (!el) return;
  if (!Repo.isCloud) { el.textContent = ''; return; }
  if (Repo.syncStatus === 'saving') el.textContent = '⏳ Guardando...';
  else if (Repo.syncStatus === 'conflict') el.textContent = '⚠️ Conflicto';
  else if (Repo.syncStatus === 'error') el.textContent = '❌ Error sync';
  else el.textContent = `✅ ${timeAgo(Repo.remoteUpdatedAt)}`;
}

export function openModal(title, bodyHTML, onMount = null) {
  const root = document.getElementById('modalRoot');
  root.innerHTML = `
    <div class="modal-backdrop" id="modalBackdrop">
      <div class="modal">
        <div class="modal-title">
          <span>${title}</span>
          <button class="btn btn-ghost btn-sm" id="closeModalBtn" aria-label="Cerrar">✕</button>
        </div>
        <div id="modalBody">${bodyHTML}</div>
      </div>
    </div>
  `;
  document.getElementById('closeModalBtn').onclick = closeModal;
  document.getElementById('modalBackdrop').onclick = (e) => {
    if (e.target.id === 'modalBackdrop') closeModal();
  };
  if (onMount) onMount(document.getElementById('modalBody'));
}

let _deleteConfirmTimer = null;

export function closeModal() {
  if (_deleteConfirmTimer) {
    clearInterval(_deleteConfirmTimer);
    _deleteConfirmTimer = null;
  }
  document.getElementById('modalRoot').innerHTML = '';
  Repo._conflictPromptShown = false;
}

export function showDeleteConfirmModal(message, onConfirm, seconds = 8) {
  let remaining = seconds;
  openModal('Confirmar eliminación', `
    <p style="font-size:14px;margin-bottom:16px;">${message}</p>
    <div class="btn-group" style="justify-content:flex-end;">
      <button class="btn btn-outline" id="delConfirmCancel" type="button">Cancelar</button>
      <button class="btn btn-danger" id="delConfirmOk" type="button" disabled>Sí (${remaining}s)</button>
    </div>
  `, (body) => {
    const okBtn = body.querySelector('#delConfirmOk');
    const cancelBtn = body.querySelector('#delConfirmCancel');
    cancelBtn.onclick = closeModal;
    _deleteConfirmTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(_deleteConfirmTimer);
        _deleteConfirmTimer = null;
        okBtn.disabled = false;
        okBtn.textContent = 'Sí';
      } else {
        okBtn.textContent = `Sí (${remaining}s)`;
      }
    }, 1000);
    okBtn.onclick = () => {
      if (okBtn.disabled) return;
      closeModal();
      onConfirm();
    };
  });
}

export function showConflictModal(remoteRow) {
  const updatedByMe = Repo.currentAuthUser && remoteRow.updated_by === Repo.currentAuthUser.id;
  const when = remoteRow.updated_at ? new Date(remoteRow.updated_at).toLocaleString() : '—';
  openModal('⚠️ Conflicto de sincronización', `
    <p style="font-size:14px;margin-bottom:12px;">
      Hay cambios en la nube más recientes ${updatedByMe ? '(de tu propia sesión en otro dispositivo)' : '(probablemente hechos por tu pareja)'}
      el <strong>${when}</strong>.
    </p>
    <p class="card-subtitle" style="margin-bottom:16px;">
      Si sobrescribes, tus cambios locales reemplazarán lo que está en la nube para ambos.
      Si recargas, descartas tus cambios locales recientes y traes la versión de la nube.
    </p>
    <div class="btn-group" style="justify-content:flex-end;">
      <button class="btn btn-outline" id="conflictReload">Recargar de la nube</button>
      <button class="btn btn-danger" id="conflictOverwrite">Sobrescribir con mis cambios</button>
    </div>
  `, (body) => {
    body.querySelector('#conflictReload').onclick = () => {
      closeModal();
      Repo.syncFromCloud(true);
    };
    body.querySelector('#conflictOverwrite').onclick = () => {
      closeModal();
      Repo._conflictPromptShown = false;
      Repo.pushCloud({ force: true }).then(() => {
        toast('Cambios sobrescritos en la nube', 'success');
      });
    };
  });
}

export function renderHeaderAndNav() {
  const sub = document.getElementById('brandSubtitle');
  if (sub) sub.textContent = Repo.isCloud ? 'Eli & Miguel · Nube sincronizada' : 'Eli & Miguel · v0.2 Local';

  const sw = document.getElementById('userSwitcher');
  if (Repo.isCloud && Repo.currentMember) {
    sw.innerHTML = `
      <span class="badge badge-open" title="Sesión iniciada">👤 ${Repo.currentMember.name}</span>
      <span id="syncIndicator" class="card-subtitle" style="padding:0 4px;font-size:11px;"></span>
      <button class="btn btn-outline btn-sm" id="btnSyncNow" title="Traer últimos cambios de la nube">🔄 Sincronizar</button>
      <button class="btn btn-ghost btn-sm" id="btnLogout">Salir</button>
    `;
    document.getElementById('btnSyncNow').onclick = () => Repo.syncFromCloud(true);
    document.getElementById('btnLogout').onclick = () => hooks.doLogout();
    updateSyncIndicator();
  } else {
    sw.innerHTML = Repo.state.profiles.map(p => `
      <button class="user-pill ${Repo.state.current_user_id === p.id ? 'active' : ''}" data-user="${p.id}">
        ${p.name}
      </button>
    `).join('');
    sw.querySelectorAll('[data-user]').forEach(btn => {
      btn.onclick = () => {
        Repo.state.current_user_id = btn.dataset.user;
        Repo.save();
        toast(`Usuario actual: ${getProfileName(btn.dataset.user)}`);
        render();
      };
    });
  }

  document.getElementById('desktopNav').innerHTML = NAV_ITEMS.map(item => `
    <button class="nav-btn ${UIState.route === item.id ? 'active' : ''}" data-route="${item.id}">
      <span>${item.icon}</span> ${item.label}
    </button>
  `).join('');

  document.getElementById('mobileNav').innerHTML = NAV_ITEMS.map(item => `
    <button class="mob-btn ${UIState.route === item.id ? 'active' : ''}" data-route="${item.id}">
      <span class="mob-icon">${item.icon}</span>
      <span>${item.label}</span>
    </button>
  `).join('');

  document.querySelectorAll('[data-route]').forEach(btn => {
    btn.onclick = () => {
      UIState.route = btn.dataset.route;
      UIState.viewingQuincenaId = null;
      render();
    };
  });

  const totalsBar = document.getElementById('ownerTotalsBar');
  if (totalsBar) {
    const openQ = getOpenQuincena();
    const ownerButtons = Repo.state.profiles.map(p => {
      const total = Repo.state.accounts
        .filter(a => a.owner_id === p.id)
        .reduce((sum, acc) => {
          const val = openQ
            ? calcAccountSummary(openQ.id, acc.id).disponible_real
            : (Number(acc.initial_balance) || 0);
          return sum + val;
        }, 0);
      const isActive = UIState.route === 'cuentas' && UIState.accountOwnerFilter === p.id;
      return `
        <button class="owner-total-btn ${isActive ? 'active' : ''}" data-owner-total="${p.id}" title="Ver cuentas de ${p.name}">
          <span class="owner-name">Total ${p.name}</span>
          <span class="owner-amount money">${formatCOP(total)}</span>
        </button>
      `;
    }).join('');
    totalsBar.innerHTML = ownerButtons;
    totalsBar.querySelectorAll('[data-owner-total]').forEach(btn => {
      btn.onclick = () => {
        UIState.route = 'cuentas';
        UIState.accountOwnerFilter = btn.dataset.ownerTotal;
        UIState.viewingQuincenaId = null;
        render();
      };
    });
  }
}

/* ---------------- VISTA: QUINCENA ACTUAL ---------------- */
export function renderQuincenaView() {
  const openQ = UIState.viewingQuincenaId ? getQuincena(UIState.viewingQuincenaId) : getOpenQuincena();
  const draftQ = getDraftQuincena();
  const canUseDemo = !Repo.isCloud || isAdminMode();

  if (!openQ) {
    return `
      <div class="card">
        <div class="empty">
          <p><strong>No hay una quincena activa.</strong></p>
          <p class="help-text" style="margin:8px 0 16px;">Crea una nueva quincena manualmente${canUseDemo ? ' o carga los datos demo para probar la aplicación' : ''}.</p>
          <div class="btn-group" style="justify-content:center;">
            <button class="btn btn-primary" id="btnNewQuincena">+ Nueva quincena</button>
            ${canUseDemo ? `<button class="btn btn-outline" id="btnLoadDemoQuick">Cargar datos demo</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  const isReadOnly = openQ.status === 'closed';
  const totals = calcQuincenaTotals(openQ.id);

  let html = '';

  if (isReadOnly) {
    html += `
      <div class="banner banner-warn">
        <span>Estás viendo una quincena <strong>cerrada</strong> en modo solo lectura (${openQ.name}).</span>
        <div class="btn-group">
          <button class="btn btn-warning btn-sm" id="btnUnlockCurrent">Desbloquear</button>
          <button class="btn btn-outline btn-sm" id="btnBackToOpen">Volver</button>
        </div>
      </div>
    `;
  }

  html += `
    <div class="card">
      <div class="card-header">
        <div>
          <div class="item-title">
            <h2 style="font-size:20px;font-weight:800;">${openQ.name}</h2>
            <span class="badge badge-${openQ.status}">${openQ.status === 'open' ? 'Activa' : openQ.status}</span>
          </div>
          <div class="card-subtitle">
            ${openQ.start_date || openQ.end_date ? `${openQ.start_date || '—'} al ${openQ.end_date || '—'}` : 'Sin fechas definidas (opcional)'}
            ${!isReadOnly ? `· <button class="btn btn-ghost btn-sm" id="btnEditQuincena" style="padding:2px 6px;">Editar</button>` : ''}
          </div>
        </div>
        ${!isReadOnly ? `
          <div class="btn-group">
            <button class="btn btn-primary btn-sm" id="btnExecSporadic">Ejecutar gasto</button>
            <button class="btn btn-success btn-sm" id="btnExecIncome">Registrar ingreso</button>
            <button class="btn btn-outline btn-sm" id="btnTransfer">Transferir</button>
            <button class="btn btn-danger btn-sm" id="btnCloseQuincena">Cerrar quincena</button>
          </div>
        ` : ''}
      </div>

       <div class="grid grid-4">
        <div class="kpi primary">
          <div class="kpi-label">Disponible global</div>
          <div class="kpi-value">${formatCOP(totals.globalDisponible)}</div>
          <div class="kpi-sub">Ingresos ejec.: ${formatCOP(totals.globalIncomes)}</div>
        </div>
        <div class="kpi warning">
          <div class="kpi-label">Ejecutado global</div>
          <div class="kpi-value">${formatCOP(totals.globalExpenses)}</div>
          <div class="kpi-sub">Incluye 4x1000 automático</div>
        </div>
        <div class="kpi purple">
          <div class="kpi-label">Programado pendiente</div>
          <div class="kpi-value">${formatCOP(totals.progExpPending)}</div>
          <div class="kpi-sub">Ingresos pend.: ${formatCOP(totals.progIncPending)}</div>
        </div>
        <div class="kpi success">
          <div class="kpi-label">Total proyectado</div>
          <div class="kpi-value">${formatCOP(totals.totalProyectado)}</div>
          <div class="kpi-sub">+Ing. prog sin ejec: ${formatCOP(totals.progIncSinEjecutados)} · -Gastos prog sin ejec: ${formatCOP(totals.progExpSinEjecutados)}</div>
        </div>
      </div>
    </div>

    <div class="tabs">
      <button class="tab-btn ${UIState.quincenaTab === 'gastos' ? 'active' : ''}" data-qtab="gastos">Gastos programados</button>
      <button class="tab-btn ${UIState.quincenaTab === 'ingresos' ? 'active' : ''}" data-qtab="ingresos">Ingresos programados</button>
      <button class="tab-btn ${UIState.quincenaTab === 'ejecutados' ? 'active' : ''}" data-qtab="ejecutados">Todos los ejecutados</button>
      <button class="tab-btn ${UIState.quincenaTab === 'transferencias' ? 'active' : ''}" data-qtab="transferencias">Transferencias</button>
      ${!isReadOnly && draftQ ? `<button class="tab-btn ${UIState.quincenaTab === 'borrador' ? 'active' : ''}" data-qtab="borrador">Borrador: ${draftQ.name}</button>` : ''}
    </div>
  `;

  if (UIState.quincenaTab === 'gastos') {
    const mode = UIState.filters.gastos;
    const allList = Repo.state.programmed_expenses.filter(pe => pe.quincena_id === openQ.id);
    const list = allList.filter(pe => {
      const st = calcProgrammedExpenseStatus(pe);
      if (mode === 'sin_ejecutados') return st.execs.length === 0;
      if (mode === 'con_ejecutados') return st.execs.length > 0;
      return true;
    });
    html += `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="card-title">Gastos programados (${list.length}${list.length !== allList.length ? ` de ${allList.length}` : ''})</span>
          </div>
          <div class="btn-group" style="align-items:center;">
            <select class="form-control" style="max-width:220px;" data-qfilter="gastos">
              <option value="sin_ejecutados" ${mode === 'sin_ejecutados' ? 'selected' : ''}>Sin ejecutados (por defecto)</option>
              <option value="con_ejecutados" ${mode === 'con_ejecutados' ? 'selected' : ''}>Con ejecutados</option>
              <option value="todos" ${mode === 'todos' ? 'selected' : ''}>Todos</option>
            </select>
            ${!isReadOnly ? `<button class="btn btn-primary btn-sm" id="btnNewProgExp">+ Programar gasto</button>` : ''}
          </div>
        </div>
        ${list.length === 0 ? `<div class="empty">No hay gastos programados con este filtro.</div>` : `
          <div class="item-list">
            ${list.map(pe => {
              const st = calcProgrammedExpenseStatus(pe);
              const pct = pe.programmed_amount > 0 ? Math.min(100, Math.round((st.executedSum / pe.programmed_amount) * 100)) : 0;
              const sugAcc = pe.default_account_id ? getAccount(pe.default_account_id)?.name : null;
              return `
                <div class="item-row">
                  <div class="item-top">
                    <div>
                      <div class="item-title">
                        ${pe.name}
                        <span class="badge badge-${st.lifecycle}">${st.lifecycle}</span>
                        <span class="badge badge-${st.execStatus}">${st.execStatus}</span>
                      </div>
                      <div class="item-meta">
                        Programado: <strong>${formatCOP(pe.programmed_amount)}</strong>
                        ${sugAcc ? ` · Sugerida: ${sugAcc}` : ''}
                        ${st.pending > 0 ? ` · Pendiente: ${formatCOP(st.pending)}` : ''}
                      </div>
                    </div>
                    <div style="text-align:right;">
                      <div class="item-amount">${formatCOP(st.executedSum)}</div>
                      ${!isReadOnly ? `
                        <div class="btn-group" style="margin-top:6px;justify-content:flex-end;">
                          <button class="btn btn-primary btn-sm" data-exec-pe="${pe.id}">Ejecutar</button>
                          <button class="btn btn-ghost btn-sm" data-del-pe="${pe.id}" title="Eliminar">🗑️</button>
                        </div>
                      ` : ''}
                    </div>
                  </div>
                  <div class="progress-wrap">
                    <div class="progress-bar ${st.execStatus}" style="width:${pct}%"></div>
                  </div>
                  ${st.execs.length > 0 ? `
                    <div class="item-sub-execs">
                      ${st.execs.map(ex => `
                        <div class="exec-chip">
                          <span>
                            <strong>${formatCOP(ex.amount)}</strong> · ${getAccount(ex.account_id)?.name || 'Cuenta'}
                            · Resp: ${getProfileName(ex.responsible_id)}
                            ${ex.description ? ` · ${ex.description}` : ''}
                          </span>
                          ${!isReadOnly ? `<button class="btn btn-ghost btn-sm" data-del-ee="${ex.id}" title="Deshacer">✕</button>` : ''}
                        </div>
                      `).join('')}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  }

  if (UIState.quincenaTab === 'ingresos') {
    const mode = UIState.filters.ingresos;
    const allList = Repo.state.programmed_incomes.filter(pi => pi.quincena_id === openQ.id);
    const list = allList.filter(pi => {
      const st = calcProgrammedIncomeStatus(pi);
      if (mode === 'sin_ejecutados') return st.execs.length === 0;
      if (mode === 'con_ejecutados') return st.execs.length > 0;
      return true;
    });
    html += `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="card-title">Ingresos programados (${list.length}${list.length !== allList.length ? ` de ${allList.length}` : ''})</span>
          </div>
          <div class="btn-group" style="align-items:center;">
            <select class="form-control" style="max-width:220px;" data-qfilter="ingresos">
              <option value="sin_ejecutados" ${mode === 'sin_ejecutados' ? 'selected' : ''}>Sin ejecutados (por defecto)</option>
              <option value="con_ejecutados" ${mode === 'con_ejecutados' ? 'selected' : ''}>Con ejecutados</option>
              <option value="todos" ${mode === 'todos' ? 'selected' : ''}>Todos</option>
            </select>
            ${!isReadOnly ? `<button class="btn btn-success btn-sm" id="btnNewProgInc">+ Programar ingreso</button>` : ''}
          </div>
        </div>
        ${list.length === 0 ? `<div class="empty">No hay ingresos programados con este filtro.</div>` : `
          <div class="item-list">
            ${list.map(pi => {
              const st = calcProgrammedIncomeStatus(pi);
              const pct = pi.programmed_amount > 0 ? Math.min(100, Math.round((st.executedSum / pi.programmed_amount) * 100)) : 0;
              return `
                <div class="item-row">
                  <div class="item-top">
                    <div>
                      <div class="item-title">
                        ${pi.name}
                        <span class="badge badge-${st.lifecycle}">${st.lifecycle}</span>
                        <span class="badge badge-${st.execStatus}">${st.execStatus}</span>
                      </div>
                      <div class="item-meta">Programado: <strong>${formatCOP(pi.programmed_amount)}</strong></div>
                    </div>
                    <div style="text-align:right;">
                      <div class="item-amount text-success">${formatCOP(st.executedSum)}</div>
                      ${!isReadOnly ? `
                        <div class="btn-group" style="margin-top:6px;justify-content:flex-end;">
                          <button class="btn btn-success btn-sm" data-exec-pi="${pi.id}">Registrar</button>
                          <button class="btn btn-ghost btn-sm" data-del-pi="${pi.id}">🗑️</button>
                        </div>
                      ` : ''}
                    </div>
                  </div>
                  <div class="progress-wrap"><div class="progress-bar ${st.execStatus}" style="width:${pct}%"></div></div>
                  ${st.execs.length > 0 ? `
                    <div class="item-sub-execs">
                      ${st.execs.map(ex => `
                        <div class="exec-chip">
                          <span>
                            <strong>${formatCOP(ex.amount)}</strong> · ${getAccount(ex.account_id)?.name || 'Cuenta'}
                            · Resp: ${getProfileName(ex.responsible_id)}
                          </span>
                          ${!isReadOnly ? `<button class="btn btn-ghost btn-sm" data-del-ei="${ex.id}">✕</button>` : ''}
                        </div>
                      `).join('')}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  }

  if (UIState.quincenaTab === 'ejecutados') {
    const taxMode = UIState.filters.ejecutados || 'sin_4x1000';
    const personMode = UIState.filters.ejecutadosPersona || 'todos';
    const typeMode = UIState.filters.ejecutadosTipo || 'ambos';

    const expList = Repo.state.executed_expenses
      .filter(e => e.quincena_id === openQ.id)
      .map(e => ({ ...e, _kind: 'gasto' }));
    const incList = Repo.state.executed_incomes
      .filter(i => i.quincena_id === openQ.id)
      .map(i => ({ ...i, _kind: 'ingreso' }));

    const list = [...expList, ...incList]
      .filter(item => {
        if (typeMode !== 'ambos' && item._kind !== typeMode) return false;
        if (personMode !== 'todos' && (item.responsible_id || '') !== personMode) return false;
        if (taxMode === 'sin_4x1000' && item._kind === 'gasto' && item.is_tax) return false;
        if (taxMode === 'solo_4x1000' && !(item._kind === 'gasto' && item.is_tax)) return false;
        return true;
      })
      .sort((a, b) => (b.executed_at || '').localeCompare(a.executed_at || ''));

    html += `
      <div class="card">
        <div class="card-header" style="flex-wrap:wrap;gap:10px;">
          <span class="card-title">Todos los ejecutados (${list.length})</span>
          <div class="btn-group" style="flex-wrap:wrap;align-items:center;">
            ${!isReadOnly ? `
              <button class="btn btn-outline btn-sm" id="btnExecIncomeTab">+ Registrar ingreso</button>
              <button class="btn btn-primary btn-sm" id="btnExecSporadicTab">+ Ejecutar gasto</button>
            ` : ''}
          </div>
        </div>
        <div class="btn-group" style="flex-wrap:wrap;gap:8px;margin-bottom:14px;">
          <select class="form-control" style="width:auto;min-width:140px;padding:6px 10px;font-size:13px;" data-qfilter="ejecutadosPersona" aria-label="Filtrar por persona">
            <option value="todos" ${personMode === 'todos' ? 'selected' : ''}>Persona: Todos</option>
            ${Repo.state.profiles.map(p => `<option value="${p.id}" ${personMode === p.id ? 'selected' : ''}>${p.name}</option>`).join('')}
          </select>
          <select class="form-control" style="width:auto;min-width:140px;padding:6px 10px;font-size:13px;" data-qfilter="ejecutadosTipo" aria-label="Filtrar por tipo">
            <option value="ambos" ${typeMode === 'ambos' ? 'selected' : ''}>Tipo: Ambos</option>
            <option value="gasto" ${typeMode === 'gasto' ? 'selected' : ''}>Gasto</option>
            <option value="ingreso" ${typeMode === 'ingreso' ? 'selected' : ''}>Ingreso</option>
          </select>
          <select class="form-control" style="width:auto;min-width:170px;padding:6px 10px;font-size:13px;" data-qfilter="ejecutados" aria-label="Filtrar 4x1000">
            <option value="sin_4x1000" ${taxMode === 'sin_4x1000' ? 'selected' : ''}>Sin 4x1000</option>
            <option value="solo_4x1000" ${taxMode === 'solo_4x1000' ? 'selected' : ''}>Solo 4x1000</option>
            <option value="todos" ${taxMode === 'todos' ? 'selected' : ''}>Todos (incluye 4x1000)</option>
          </select>
        </div>
        ${list.length === 0 ? `<div class="empty">No hay movimientos ejecutados con este filtro.</div>` : `
          <div class="item-list">
            ${list.map(item => {
              const acc = getAccount(item.account_id);
              if (item._kind === 'gasto') {
                const pe = item.programmed_expense_id ? Repo.state.programmed_expenses.find(p => p.id === item.programmed_expense_id) : null;
                return `
                  <div class="item-row ${item.is_tax ? 'tax-row' : ''}">
                    <div class="item-top">
                      <div>
                        <div class="item-title">
                          ${item.is_tax ? '<span class="badge badge-tax">4x1000</span>' : ''}
                          ${pe ? pe.name : (item.description || 'Gasto esporádico')}
                        </div>
                        <div class="item-meta">
                          Gasto · ${item.executed_at || '—'} · ${acc?.name || 'Cuenta'} (${getProfileName(acc?.owner_id)})
                          · Resp: ${getProfileName(item.responsible_id)}
                          · Creado por: ${getProfileName(item.created_by)}
                        </div>
                      </div>
                      <div style="text-align:right;">
                        <div class="item-amount text-danger">-${formatCOP(item.amount)}</div>
                        ${!isReadOnly && !item.is_tax ? `<button class="btn btn-ghost btn-sm" data-del-ee="${item.id}">Deshacer</button>` : ''}
                      </div>
                    </div>
                  </div>
                `;
              }
              const pi = item.programmed_income_id ? Repo.state.programmed_incomes.find(p => p.id === item.programmed_income_id) : null;
              return `
                <div class="item-row">
                  <div class="item-top">
                    <div>
                      <div class="item-title">${pi ? pi.name : (item.description || 'Ingreso')}</div>
                      <div class="item-meta">
                        Ingreso · ${item.executed_at || '—'} · ${acc?.name || 'Cuenta'} (${getProfileName(acc?.owner_id)})
                        · Resp: ${getProfileName(item.responsible_id)}
                        · Creado por: ${getProfileName(item.created_by)}
                      </div>
                    </div>
                    <div style="text-align:right;">
                      <div class="item-amount text-success">+${formatCOP(item.amount)}</div>
                      ${!isReadOnly ? `<button class="btn btn-ghost btn-sm" data-del-ei="${item.id}">Eliminar</button>` : ''}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  }

  if (UIState.quincenaTab === 'transferencias') {
    const list = Repo.state.transfers.filter(t => t.quincena_id === openQ.id);
    html += `
      <div class="card">
        <div class="card-header">
          <span class="card-title">Transferencias entre cuentas (${list.length})</span>
          ${!isReadOnly ? `<button class="btn btn-outline btn-sm" id="btnTransfer2">+ Transferir</button>` : ''}
        </div>
        ${list.length === 0 ? `<div class="empty">No hay transferencias registradas.</div>` : `
          <div class="item-list">
            ${list.map(t => `
              <div class="item-row">
                <div class="item-top">
                  <div>
                    <div class="item-title">${getAccount(t.source_account_id)?.name || 'Origen'} → ${getAccount(t.dest_account_id)?.name || 'Destino'}</div>
                    <div class="item-meta">${t.executed_at || '—'} · Resp: ${getProfileName(t.responsible_id)}${t.description ? ` · ${t.description}` : ''}</div>
                  </div>
                  <div style="text-align:right;">
                    <div class="item-amount">${formatCOP(t.amount)}</div>
                    ${!isReadOnly ? `<button class="btn btn-ghost btn-sm" data-del-tr="${t.id}">Deshacer</button>` : ''}
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;
  }
  
  if (UIState.quincenaTab === 'borrador' && draftQ) {
    const list = Repo.state.programmed_expenses.filter(pe => pe.quincena_id === draftQ.id);
    html += `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="card-title">Borrador siguiente: ${draftQ.name}</span>
            <div class="card-subtitle">Los gastos fijos se instancian aquí automáticamente al cerrar la quincena activa.</div>
          </div>
          <button class="btn btn-primary btn-sm" id="btnNewDraftExp">+ Agregar al borrador</button>
        </div>
        ${list.length === 0 ? `<div class="empty">El borrador está vacío.</div>` : `
          <div class="item-list">
            ${list.map(pe => `
              <div class="item-row">
                <div class="item-top">
                  <div>
                    <div class="item-title">${pe.name} <span class="badge badge-draft">borrador</span></div>
                    <div class="item-meta">${pe.default_account_id ? `Sugerida: ${getAccount(pe.default_account_id)?.name}` : 'Sin cuenta sugerida'}</div>
                  </div>
                  <div style="text-align:right;">
                    <div class="item-amount">${formatCOP(pe.programmed_amount)}</div>
                    <div class="btn-group" style="margin-top:4px;justify-content:flex-end;">
                      <button class="btn btn-outline btn-sm" data-edit-pe="${pe.id}">Editar monto</button>
                      <button class="btn btn-ghost btn-sm" data-del-pe="${pe.id}">🗑️</button>
                    </div>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;
  }

  return html;
}

/* ---------------- VISTA: CUENTAS ---------------- */
export function renderCuentasView() {
  const openQ = getOpenQuincena();
  const ownerFilter = UIState.accountOwnerFilter || 'all';
  const accs = ownerFilter === 'all'
    ? Repo.state.accounts
    : Repo.state.accounts.filter(a => a.owner_id === ownerFilter);
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Cuentas (${accs.length})${ownerFilter !== 'all' ? ` · ${getProfileName(ownerFilter)}` : ''}</h2>
          <div class="card-subtitle">Un propietario por cuenta. El 4x1000 aplica solo a cuentas no exentas.</div>
        </div>
        <div class="btn-group" style="align-items:center;">
          <select id="cuentasOwnerFilter" class="form-control" style="width:auto;padding:6px 10px;font-size:13px;" aria-label="Filtrar por propietario">
            <option value="all" ${ownerFilter === 'all' ? 'selected' : ''}>Todas</option>
            ${Repo.state.profiles.map(p => `<option value="${p.id}" ${ownerFilter === p.id ? 'selected' : ''}>${p.name}</option>`).join('')}
          </select>
          <button class="btn btn-primary btn-sm" id="btnNewAccount">+ Nueva cuenta</button>
        </div>
      </div>
      ${accs.length === 0 ? `<div class="empty">No hay cuentas creadas todavía.</div>` : `
        <div class="grid grid-2">
          ${accs.map(acc => {
            const sum = openQ ? calcAccountSummary(openQ.id, acc.id) : { opening: acc.initial_balance, incomes: 0, expenses: 0, taxExpenses: 0, disponible_real: acc.initial_balance };
            return `
              <div class="item-row">
                <div class="item-top">
                  <div>
                    <div class="item-title">${acc.name}</div>
                    <div class="item-meta">
                      Propietario: <strong>${getProfileName(acc.owner_id)}</strong>
                      · ${acc.is_exempt ? '<span class="text-success">Exenta 4x1000</span>' : `Tasa: ${(acc.tax_rate * 100).toFixed(2)}%`}
                    </div>
                  </div>
                  <button class="btn btn-ghost btn-sm" data-edit-acc="${acc.id}">Editar</button>
                </div>
                <div style="margin-top:12px;display:flex;justify-content:space-between;align-items:baseline;">
                  <span class="card-subtitle">Disponible real ${openQ ? `(${openQ.name})` : ''}</span>
                  <span class="item-amount" style="font-size:18px;color:var(--primary);">${formatCOP(sum.disponible_real)}</span>
                </div>
                <div class="card-subtitle" style="margin-top:4px;">
                  Inicial: ${formatCOP(sum.opening)} · +Ing: ${formatCOP(sum.incomes)} · -Gastos: ${formatCOP(sum.expenses)}
                  ${sum.taxExpenses > 0 ? ` (4x1000: ${formatCOP(sum.taxExpenses)})` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

/* ---------------- VISTA: PLANTILLAS ---------------- */
export function renderPlantillasView() {
  const list = Repo.state.expense_templates;
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Plantillas de gasto (${list.length})</h2>
          <div class="card-subtitle">Los gastos marcados como fijos se auto-programan en cada borrador al cerrar una quincena.</div>
        </div>
        <button class="btn btn-primary btn-sm" id="btnNewTemplate">+ Nueva plantilla</button>
      </div>
      ${list.length === 0 ? `<div class="empty">No hay plantillas guardadas.</div>` : `
        <div class="item-list">
          ${list.map(t => `
            <div class="item-row">
              <div class="item-top">
                <div>
                  <div class="item-title">
                    ${t.name}
                    ${t.is_fixed ? '<span class="badge badge-fixed">Fijo</span>' : '<span class="badge badge-draft">Variable</span>'}
                  </div>
                  <div class="item-meta">
                    Monto default: ${t.default_amount !== null ? formatCOP(t.default_amount) : 'No definido'}
                    · Cuenta sugerida: ${t.default_account_id ? getAccount(t.default_account_id)?.name : 'Ninguna'}
                  </div>
                </div>
                <button class="btn btn-ghost btn-sm" data-del-tpl="${t.id}">🗑️</button>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>
  `;
}

/* ---------------- VISTA: HISTORIAL ---------------- */
export function renderHistorialView() {
  const closed = Repo.state.quincenas.filter(q => q.status === 'closed');
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Historial de quincenas cerradas (${closed.length})</h2>
          <div class="card-subtitle">Solo lectura. Puedes desbloquear una quincena si necesitas corregirla.</div>
        </div>
        <button class="btn btn-outline btn-sm" id="btnNewQuincenaHist">+ Nueva quincena</button>
      </div>
      ${closed.length === 0 ? `<div class="empty">Aún no hay quincenas cerradas.</div>` : `
        <div class="item-list">
          ${closed.map(q => {
            const totals = calcQuincenaTotals(q.id);
            return `
              <div class="item-row">
                <div class="item-top">
                  <div>
                    <div class="item-title">${q.name} <span class="badge badge-closed">cerrada</span></div>
                    <div class="item-meta">Sobrante global: <strong>${formatCOP(totals.globalDisponible)}</strong> · Ejecutado: ${formatCOP(totals.globalExpenses)}</div>
                  </div>
                  <div class="btn-group">
                    <button class="btn btn-outline btn-sm" data-view-q="${q.id}">Ver</button>
                    <button class="btn btn-warning btn-sm" data-unlock-q="${q.id}">Desbloquear</button>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

/* ---------------- VISTA: CONFIGURACIÓN ---------------- */
export function renderConfigView() {
  const admin = isAdminMode() || !Repo.isCloud;
  return `
    <div class="card">
      <h2 class="card-title" style="margin-bottom:6px;">Configuración</h2>
      <p class="card-subtitle" style="margin-bottom:16px;">
        ${Repo.isCloud
          ? 'Sincronización activa con Supabase. Los datos se comparten entre Eli y Miguel.'
          : 'Modo local (sin sincronización). Los datos solo existen en este navegador.'}
      </p>
      ${admin ? `
        <div class="banner banner-warn" style="margin-bottom:12px;">
          <span>⚠️ Modo administrador activo. Los botones de abajo <strong>afectan a ambos usuarios</strong> si estás en modo nube.</span>
        </div>
        <div class="btn-group">
          <button class="btn btn-primary" id="btnLoadDemo">Cargar datos demo (sobrescribe)</button>
          <button class="btn btn-danger" id="btnClearDemo">Borrar todos los datos</button>
        </div>
      ` : `
        <div class="card-subtitle">
          Para acciones administrativas (cargar demo, borrar todo), añade <code>?admin=1</code> a la URL.
        </div>
      `}
    </div>
  `;
}

/* ---------------- MODALES ---------------- */
export function showNewAccountModal(existing = null) {
  openModal(existing ? 'Editar cuenta' : 'Nueva cuenta', `
    <form id="accForm">
      <div class="form-group">
        <label class="form-label">Nombre de la cuenta</label>
        <input class="form-control" name="name" required value="${existing?.name || ''}" placeholder="Ej. Bancolombia Eli" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Propietario</label>
          <select class="form-control" name="owner_id">
            ${Repo.state.profiles.map(p => `<option value="${p.id}" ${existing?.owner_id === p.id ? 'selected' : ''}>${p.name}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Saldo inicial (COP)</label>
          <input class="form-control" type="number" step="1" name="initial_balance" value="${existing?.initial_balance ?? 0}" />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Tasa 4x1000</label>
          <input class="form-control" type="number" step="0.0001" name="tax_rate" value="${existing?.tax_rate ?? 0.004}" />
        </div>
        <div class="form-group" style="display:flex;align-items:flex-end;padding-bottom:8px;">
          <label class="checkbox-label">
            <input type="checkbox" name="is_exempt" ${existing?.is_exempt ? 'checked' : ''} /> Exenta de 4x1000
          </label>
        </div>
      </div>
      <button class="btn btn-primary" style="width:100%;" type="submit">${existing ? 'Guardar cambios' : 'Crear cuenta'}</button>
    </form>
  `, (body) => {
    body.querySelector('#accForm').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      if (existing) {
        existing.name = fd.get('name').trim();
        existing.owner_id = fd.get('owner_id');
        existing.initial_balance = Math.round(Number(fd.get('initial_balance')) || 0);
        existing.tax_rate = Number(fd.get('tax_rate')) || 0.004;
        existing.is_exempt = fd.get('is_exempt') === 'on';
      } else {
        const newAcc = {
          id: uid('acc'),
          name: fd.get('name').trim(),
          owner_id: fd.get('owner_id'),
          initial_balance: Math.round(Number(fd.get('initial_balance')) || 0),
          tax_rate: Number(fd.get('tax_rate')) || 0.004,
          is_exempt: fd.get('is_exempt') === 'on',
          created_at: new Date().toISOString()
        };
        Repo.state.accounts.push(newAcc);
        const openQ = getOpenQuincena();
        if (openQ) ensureQuincenaAccount(openQ.id, newAcc.id, newAcc.initial_balance);
      }
      Repo.save();
      closeModal();
      toast('Cuenta guardada', 'success');
      render();
    };
  });
}

export function showNewTemplateModal() {
  openModal('Nueva plantilla de gasto', `
    <form id="tplForm">
      <div class="form-group">
        <label class="form-label">Nombre</label>
        <input class="form-control" name="name" required placeholder="Ej. Arriendo" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Monto default (opcional)</label>
          <input class="form-control" type="number" step="1" name="default_amount" placeholder="Vacío si varía" />
        </div>
        <div class="form-group">
          <label class="form-label">Cuenta sugerida</label>
          <select class="form-control" name="default_account_id">
            <option value="">Ninguna</option>
            ${Repo.state.accounts.map(a => `<option value="${a.id}">${a.name}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group">
        <label class="checkbox-label">
          <input type="checkbox" name="is_fixed" checked /> Gasto fijo (auto-programar en cada borrador)
        </label>
      </div>
      <button class="btn btn-primary" style="width:100%;" type="submit">Guardar plantilla</button>
    </form>
  `, (body) => {
    body.querySelector('#tplForm').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      Repo.state.expense_templates.push({
        id: uid('tpl'),
        name: fd.get('name').trim(),
        is_fixed: fd.get('is_fixed') === 'on',
        default_amount: fd.get('default_amount') ? Math.round(Number(fd.get('default_amount'))) : null,
        default_account_id: fd.get('default_account_id') || null,
        created_by: Repo.state.current_user_id
      });
      Repo.save();
      closeModal();
      toast('Plantilla creada', 'success');
      render();
    };
  });
}

export function showNewQuincenaModal(existing = null) {
  openModal(existing ? 'Editar quincena' : 'Nueva quincena', `
    <form id="qForm">
      <div class="form-group">
        <label class="form-label">Nombre</label>
        <input class="form-control" name="name" required value="${existing?.name || ''}" placeholder="Ej. 1Q Ene 2027" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Fecha inicio (opcional)</label>
          <input class="form-control" type="date" name="start_date" value="${existing?.start_date || ''}" />
        </div>
        <div class="form-group">
          <label class="form-label">Fecha fin (opcional)</label>
          <input class="form-control" type="date" name="end_date" value="${existing?.end_date || ''}" />
        </div>
      </div>
      <button class="btn btn-primary" style="width:100%;" type="submit">${existing ? 'Guardar' : 'Crear quincena'}</button>
    </form>
  `, (body) => {
    body.querySelector('#qForm').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      if (existing) {
        existing.name = fd.get('name').trim();
        existing.start_date = fd.get('start_date') || '';
        existing.end_date = fd.get('end_date') || '';
      } else {
        const hasOpen = !!getOpenQuincena();
        const q = {
          id: uid('q'),
          name: fd.get('name').trim(),
          status: hasOpen ? 'draft' : 'open',
          start_date: fd.get('start_date') || '',
          end_date: fd.get('end_date') || '',
          created_at: new Date().toISOString(),
          closed_at: null
        };
        Repo.state.quincenas.push(q);
        if (!hasOpen) {
          Repo.state.accounts.forEach(a => ensureQuincenaAccount(q.id, a.id, a.initial_balance));
        } else {
          instantiateFixedExpenses(q.id);
        }
      }
      Repo.save();
      closeModal();
      toast('Quincena guardada', 'success');
      render();
    };
  });
}

export function showProgramExpenseModal(quincenaId, existing = null) {
  const existingTpl = existing?.template_id
    ? Repo.state.expense_templates.find(t => t.id === existing.template_id)
    : null;
  openModal(existing ? 'Editar gasto programado' : 'Programar gasto', `
    <form id="peForm">
      <div class="form-group">
        <label class="form-label">Concepto (escribe uno nuevo o elige uno existente)</label>
        <input class="form-control" name="name" id="peName" list="expenseTemplatesList" autocomplete="off" required value="${existing?.name || ''}" placeholder="Ej. Arriendo, Internet, Mercado..." />
        <datalist id="expenseTemplatesList">
          ${Repo.state.expense_templates.map(t => `<option value="${t.name}"></option>`).join('')}
        </datalist>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Monto programado (COP)</label>
          <input class="form-control" type="number" step="1" name="programmed_amount" id="peAmount" required value="${existing?.programmed_amount ?? ''}" />
        </div>
        <div class="form-group">
          <label class="form-label">Cuenta sugerida</label>
          <select class="form-control" name="default_account_id" id="peAcc">
            <option value="">Ninguna</option>
            ${Repo.state.accounts.map(a => `<option value="${a.id}" ${existing?.default_account_id === a.id ? 'selected' : ''}>${a.name}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group">
        <label class="checkbox-label">
          <input type="checkbox" name="is_fixed" id="peFixed" ${existingTpl?.is_fixed ? 'checked' : ''} />
          Gasto fijo (repetir automáticamente en cada quincena)
        </label>
      </div>
      <button class="btn btn-primary" style="width:100%;" type="submit">Guardar</button>
    </form>
  `, (body) => {
    const nameInput = body.querySelector('#peName');
    const amountInput = body.querySelector('#peAmount');
    const accSelect = body.querySelector('#peAcc');
    const fixedCheck = body.querySelector('#peFixed');
    const findTpl = (name) => {
      const norm = (name || '').trim().toLowerCase();
      if (!norm) return null;
      return Repo.state.expense_templates.find(x => x.name.trim().toLowerCase() === norm) || null;
    };
    nameInput.oninput = () => {
      const t = findTpl(nameInput.value);
      if (t) {
        if (t.default_amount !== null && t.default_amount !== undefined) amountInput.value = t.default_amount;
        if (t.default_account_id) accSelect.value = t.default_account_id;
        fixedCheck.checked = !!t.is_fixed;
      }
    };
    body.querySelector('#peForm').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const name = fd.get('name').trim();
      const amount = Math.round(Number(fd.get('programmed_amount')) || 0);
      const defaultAccountId = fd.get('default_account_id') || null;
      const isFixed = fd.get('is_fixed') === 'on';

      // Comportamiento many2one: reutiliza concepto existente o lo crea automáticamente
      let tpl = findTpl(name);
      if (!tpl) {
        tpl = {
          id: uid('tpl'),
          name,
          is_fixed: isFixed,
          default_amount: amount,
          default_account_id: defaultAccountId,
          created_by: Repo.state.current_user_id
        };
        Repo.state.expense_templates.push(tpl);
      } else {
        tpl.is_fixed = isFixed;
        tpl.default_amount = amount;
        tpl.default_account_id = defaultAccountId;
      }

      if (existing) {
        existing.template_id = tpl.id;
        existing.name = name;
        existing.programmed_amount = amount;
        existing.default_account_id = defaultAccountId;
      } else {
        Repo.state.programmed_expenses.push({
          id: uid('pe'),
          quincena_id: quincenaId,
          template_id: tpl.id,
          name,
          programmed_amount: amount,
          default_account_id: defaultAccountId,
          created_by: Repo.state.current_user_id
        });
      }
      Repo.save();
      closeModal();
      toast('Gasto programado guardado', 'success');
      render();
    };
  });
}

function formatThousands(val) {
  const digits = String(val ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function parseCOPInput(val) {
  const digits = String(val ?? '').replace(/\D/g, '');
  return digits ? Math.round(Number(digits)) : 0;
}

function attachMoneyMask(inputEl) {
  if (!inputEl) return;
  if (inputEl.value) inputEl.value = formatThousands(inputEl.value);
  inputEl.addEventListener('input', () => {
    const start = inputEl.value;
    inputEl.value = formatThousands(start);
  });
}

function populateOwnerAccounts(selectEl, ownerId, selectedAccId = null, showTax = true) {
  const accs = Repo.state.accounts.filter(a => a.owner_id === ownerId);
  if (accs.length === 0) {
    selectEl.innerHTML = `<option value="">Sin cuentas para ${getProfileName(ownerId)}</option>`;
    return;
  }
  const hasSelected = selectedAccId && accs.some(a => a.id === selectedAccId);
  selectEl.innerHTML = accs.map(a =>
    `<option value="${a.id}" ${(hasSelected ? a.id === selectedAccId : false) ? 'selected' : ''}>${a.name}${showTax && !a.is_exempt ? ' · 4x1000' : ''}</option>`
  ).join('');
}

export function showExecuteExpenseModal(quincenaId, programmedExpense = null) {
  if (Repo.state.accounts.length === 0) {
    toast('Primero crea al menos una cuenta', 'danger');
    return;
  }
  const defaultAccObj = programmedExpense?.default_account_id ? getAccount(programmedExpense.default_account_id) : null;
  const defaultOwner = defaultAccObj?.owner_id || Repo.state.current_user_id;
  const defaultAmt = programmedExpense ? calcProgrammedExpenseStatus(programmedExpense).pending : '';
  const descOptions = Array.from(new Set([
    ...Repo.state.expense_templates.map(t => t.name),
    ...Repo.state.executed_expenses.filter(e => !e.is_tax && e.description).map(e => e.description.trim())
  ])).filter(Boolean);

  openModal(programmedExpense ? `Ejecutar: ${programmedExpense.name}` : 'Ejecutar gasto esporádico', `
    <form id="eeForm">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Responsable</label>
          <select class="form-control" name="responsible_id" id="eeResp">
            ${Repo.state.profiles.map(p => `<option value="${p.id}" ${p.id === defaultOwner ? 'selected' : ''}>${p.name}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Cuenta</label>
          <select class="form-control" name="account_id" id="eeAcc" required></select>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Descripción</label>
        <input class="form-control" name="description" id="eeDesc" list="eeDescList" autocomplete="off" value="${programmedExpense?.name || ''}" placeholder="Escribe o selecciona..." />
        <datalist id="eeDescList">
          ${descOptions.map(d => `<option value="${d}"></option>`).join('')}
        </datalist>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Monto (COP)</label>
          <input class="form-control money" type="text" inputmode="numeric" name="amount" id="eeAmount" required value="${defaultAmt !== '' ? formatThousands(defaultAmt) : ''}" placeholder="0" />
        </div>
        <div class="form-group">
          <label class="form-label">Fecha</label>
          <input class="form-control" type="date" name="executed_at" value="${todayISO()}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Foto / Soporte (Fase posterior)</label>
        <input class="form-control" type="file" disabled />
      </div>
      <button class="btn btn-primary" style="width:100%;" type="submit">Registrar ejecución</button>
    </form>
  `, (body) => {
    const respSel = body.querySelector('#eeResp');
    const accSel = body.querySelector('#eeAcc');
    const amtInput = body.querySelector('#eeAmount');
    populateOwnerAccounts(accSel, respSel.value, programmedExpense?.default_account_id || null, true);
    respSel.onchange = () => populateOwnerAccounts(accSel, respSel.value, null, true);
    attachMoneyMask(amtInput);

    body.querySelector('#eeForm').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const id = uid('ee');
      const account_id = fd.get('account_id');
      if (!account_id) {
        toast('Selecciona una cuenta válida para este responsable', 'danger');
        return;
      }
      const amount = parseCOPInput(fd.get('amount'));
      const executed_at = fd.get('executed_at') || todayISO();
      const responsible_id = fd.get('responsible_id');
      const description = (fd.get('description') || '').trim();

      Repo.state.executed_expenses.push({
        id,
        quincena_id: quincenaId,
        account_id,
        programmed_expense_id: programmedExpense?.id || null,
        amount,
        executed_at,
        responsible_id,
        created_by: Repo.state.current_user_id,
        photo_url: null,
        is_tax: false,
        related_executed_id: null,
        description
      });
      maybeCreateTax(quincenaId, account_id, amount, executed_at, responsible_id, id, programmedExpense?.name || description || 'gasto');
      Repo.save();
      closeModal();
      toast('Gasto ejecutado', 'success');
      render();
    };
  });
}

export function showProgramIncomeModal(quincenaId) {
  const incNames = Array.from(new Set([
    ...Repo.state.programmed_incomes.map(p => p.name),
    ...Repo.state.executed_incomes.filter(i => i.description).map(i => i.description.trim())
  ])).filter(Boolean);

  openModal('Programar ingreso', `
    <form id="piForm">
      <div class="form-group">
        <label class="form-label">Concepto</label>
        <input class="form-control" name="name" list="piDescList" autocomplete="off" required placeholder="Ej. Salario Eli" />
        <datalist id="piDescList">
          ${incNames.map(d => `<option value="${d}"></option>`).join('')}
        </datalist>
      </div>
      <div class="form-group">
        <label class="form-label">Monto programado (COP)</label>
        <input class="form-control money" type="text" inputmode="numeric" name="programmed_amount" id="piAmount" required placeholder="0" />
      </div>
      <button class="btn btn-success" style="width:100%;" type="submit">Guardar</button>
    </form>
  `, (body) => {
    attachMoneyMask(body.querySelector('#piAmount'));
    body.querySelector('#piForm').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      Repo.state.programmed_incomes.push({
        id: uid('pi'),
        quincena_id: quincenaId,
        name: fd.get('name').trim(),
        programmed_amount: parseCOPInput(fd.get('programmed_amount')),
        created_by: Repo.state.current_user_id
      });
      Repo.save();
      closeModal();
      toast('Ingreso programado', 'success');
      render();
    };
  });
}

export function showExecuteIncomeModal(quincenaId, programmedIncome = null) {
  if (Repo.state.accounts.length === 0) {
    toast('Primero crea al menos una cuenta', 'danger');
    return;
  }
  const defaultAmt = programmedIncome ? calcProgrammedIncomeStatus(programmedIncome).pending : '';
  const descOptions = Array.from(new Set([
    ...Repo.state.programmed_incomes.map(p => p.name),
    ...Repo.state.executed_incomes.filter(i => i.description).map(i => i.description.trim())
  ])).filter(Boolean);

  openModal(programmedIncome ? `Registrar ingreso: ${programmedIncome.name}` : 'Registrar ingreso', `
    <form id="eiForm">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Responsable</label>
          <select class="form-control" name="responsible_id" id="eiResp">
            ${Repo.state.profiles.map(p => `<option value="${p.id}" ${p.id === Repo.state.current_user_id ? 'selected' : ''}>${p.name}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Cuenta destino</label>
          <select class="form-control" name="account_id" id="eiAcc" required></select>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Descripción</label>
        <input class="form-control" name="description" list="eiDescList" autocomplete="off" value="${programmedIncome?.name || ''}" placeholder="Escribe o selecciona..." />
        <datalist id="eiDescList">
          ${descOptions.map(d => `<option value="${d}"></option>`).join('')}
        </datalist>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Monto (COP)</label>
          <input class="form-control money" type="text" inputmode="numeric" name="amount" id="eiAmount" required value="${defaultAmt !== '' ? formatThousands(defaultAmt) : ''}" placeholder="0" />
        </div>
        <div class="form-group">
          <label class="form-label">Fecha</label>
          <input class="form-control" type="date" name="executed_at" value="${todayISO()}" />
        </div>
      </div>
      <button class="btn btn-success" style="width:100%;" type="submit">Registrar ingreso</button>
    </form>
  `, (body) => {
    const respSel = body.querySelector('#eiResp');
    const accSel = body.querySelector('#eiAcc');
    const amtInput = body.querySelector('#eiAmount');
    populateOwnerAccounts(accSel, respSel.value, null, false);
    respSel.onchange = () => populateOwnerAccounts(accSel, respSel.value, null, false);
    attachMoneyMask(amtInput);

    body.querySelector('#eiForm').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const account_id = fd.get('account_id');
      if (!account_id) {
        toast('Selecciona una cuenta válida para este responsable', 'danger');
        return;
      }
      Repo.state.executed_incomes.push({
        id: uid('ei'),
        quincena_id: quincenaId,
        account_id,
        programmed_income_id: programmedIncome?.id || null,
        amount: parseCOPInput(fd.get('amount')),
        executed_at: fd.get('executed_at') || todayISO(),
        responsible_id: fd.get('responsible_id'),
        created_by: Repo.state.current_user_id,
        description: (fd.get('description') || '').trim()
      });
      Repo.save();
      closeModal();
      toast('Ingreso registrado', 'success');
      render();
    };
  });
}

export function showTransferModal(quincenaId) {
  if (Repo.state.accounts.length < 2) {
    toast('Necesitas al menos 2 cuentas para transferir', 'danger');
    return;
  }
  openModal('Transferir entre cuentas', `
    <form id="trForm">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Origen</label>
          <select class="form-control" name="source_account_id">
            ${Repo.state.accounts.map(a => `<option value="${a.id}">${a.name}${a.is_exempt ? '' : ' · 4x1000'}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Destino</label>
          <select class="form-control" name="dest_account_id">
            ${Repo.state.accounts.map((a, i) => `<option value="${a.id}" ${i === 1 ? 'selected' : ''}>${a.name}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Monto (COP)</label>
          <input class="form-control" type="number" step="1" name="amount" required />
        </div>
        <div class="form-group">
          <label class="form-label">Fecha</label>
          <input class="form-control" type="date" name="executed_at" value="${todayISO()}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Descripción</label>
        <input class="form-control" name="description" />
      </div>
      <button class="btn btn-primary" style="width:100%;" type="submit">Transferir</button>
    </form>
  `, (body) => {
    body.querySelector('#trForm').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const source_account_id = fd.get('source_account_id');
      const dest_account_id = fd.get('dest_account_id');
      if (source_account_id === dest_account_id) {
        toast('La cuenta origen y destino deben ser distintas', 'danger');
        return;
      }
      const id = uid('tr');
      const amount = Math.round(Number(fd.get('amount')) || 0);
      const executed_at = fd.get('executed_at') || todayISO();
      Repo.state.transfers.push({
        id,
        quincena_id: quincenaId,
        source_account_id,
        dest_account_id,
        amount,
        executed_at,
        responsible_id: Repo.state.current_user_id,
        created_by: Repo.state.current_user_id,
        description: fd.get('description').trim()
      });
      maybeCreateTax(quincenaId, source_account_id, amount, executed_at, Repo.state.current_user_id, id, 'transferencia');
      Repo.save();
      closeModal();
      toast('Transferencia realizada', 'success');
      render();
    };
  });
}

export function showConfirmModal(title, message, onConfirm, btnText = 'Confirmar', btnClass = 'btn-danger') {
  openModal(title, `
    <p style="font-size:14px;margin-bottom:18px;color:var(--text);">${message}</p>
    <div class="btn-group" style="justify-content:flex-end;">
      <button class="btn btn-outline" id="cancelConfirm">Cancelar</button>
      <button class="btn ${btnClass}" id="okConfirm">${btnText}</button>
    </div>
  `, (body) => {
    body.querySelector('#cancelConfirm').onclick = closeModal;
    body.querySelector('#okConfirm').onclick = () => {
      closeModal();
      onConfirm();
    };
  });
}

export function showTypedConfirmModal(title, message, confirmText, onConfirm) {
  openModal(title, `
    <p style="font-size:14px;margin-bottom:12px;color:var(--text);">${message}</p>
    <div class="form-group">
      <label class="form-label">Escribe <code>${confirmText}</code> para confirmar</label>
      <input class="form-control" id="typedConfirmInput" autocomplete="off" />
    </div>
    <div class="btn-group" style="justify-content:flex-end;">
      <button class="btn btn-outline" id="cancelConfirm">Cancelar</button>
      <button class="btn btn-danger" id="okConfirm" disabled>Confirmar</button>
    </div>
  `, (body) => {
    const input = body.querySelector('#typedConfirmInput');
    const ok = body.querySelector('#okConfirm');
    input.oninput = () => { ok.disabled = input.value.trim() !== confirmText; };
    body.querySelector('#cancelConfirm').onclick = closeModal;
    ok.onclick = () => {
      if (input.value.trim() === confirmText) {
        closeModal();
        onConfirm();
      }
    };
  });
}

/* ---------------- BINDINGS ---------------- */
export function bindEvents() {
  const openQ = UIState.viewingQuincenaId ? getQuincena(UIState.viewingQuincenaId) : getOpenQuincena();
  const draftQ = getDraftQuincena();

  document.querySelectorAll('[data-qtab]').forEach(b => {
    b.onclick = () => { UIState.quincenaTab = b.dataset.qtab; render(); };
  });

  document.querySelectorAll('[data-qfilter]').forEach(sel => {
    sel.onchange = () => {
      const key = sel.dataset.qfilter;
      UIState.filters[key] = sel.value;
      render();
    };
  });

  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };

  const ownerFilterEl = document.getElementById('cuentasOwnerFilter');
  if (ownerFilterEl) {
    ownerFilterEl.onchange = () => {
      UIState.accountOwnerFilter = ownerFilterEl.value;
      render();
    };
  }

  on('btnNewQuincena', () => showNewQuincenaModal());
  on('btnNewQuincenaHist', () => showNewQuincenaModal());
  on('btnEditQuincena', () => openQ && showNewQuincenaModal(openQ));
  on('btnExecSporadic', () => openQ && showExecuteExpenseModal(openQ.id));
  on('btnExecIncome', () => openQ && showExecuteIncomeModal(openQ.id));
  on('btnExecSporadicTab', () => openQ && showExecuteExpenseModal(openQ.id));
  on('btnExecIncomeTab', () => openQ && showExecuteIncomeModal(openQ.id));
  on('btnTransfer', () => openQ && showTransferModal(openQ.id));
  on('btnTransfer2', () => openQ && showTransferModal(openQ.id));
  on('btnNewProgExp', () => openQ && showProgramExpenseModal(openQ.id));
  on('btnNewDraftExp', () => draftQ && showProgramExpenseModal(draftQ.id));
  on('btnNewProgInc', () => openQ && showProgramIncomeModal(openQ.id));
  on('btnNewAccount', () => showNewAccountModal());
  on('btnNewTemplate', () => showNewTemplateModal());

  on('btnResetKey', () => {
    showTypedConfirmModal('Olvidar Publishable key', 'Se borrará la key guardada en este navegador. La próxima recarga pedirá configurarla de nuevo.', 'OLVIDAR', () => {
      localStorage.removeItem('supabase_publishable_key');
      localStorage.removeItem('supabase_url');
      location.reload();
    });
  });

  on('btnCloseQuincena', () => {
    if (!openQ) return;
    showConfirmModal(
      `Cerrar "${openQ.name}"`,
      'Al cerrar la quincena se bloquearán los movimientos, se copiará el sobrante por cuenta a la siguiente quincena y el borrador pasará a activa.',
      () => { closeQuincena(openQ.id); toast('Quincena cerrada', 'success'); render(); },
      'Cerrar quincena',
      'btn-danger'
    );
  });

  on('btnUnlockCurrent', () => {
    if (!openQ) return;
    showConfirmModal(
      `Desbloquear "${openQ.name}"`,
      'Esto puede afectar los saldos de quincenas posteriores. Al volver a cerrar se recalcularán los sobrantes.',
      () => { unlockQuincena(openQ.id); UIState.viewingQuincenaId = null; toast('Quincena desbloqueada', 'success'); render(); },
      'Desbloquear',
      'btn-warning'
    );
  });

  on('btnBackToOpen', () => { UIState.viewingQuincenaId = null; render(); });

  on('btnLoadDemo', () => {
    showTypedConfirmModal('Cargar datos demo', 'Esto sobrescribe TODOS los datos actuales (en la nube si estás conectado).', 'CARGAR DEMO', () => {
      Repo.replaceAll(buildDemoState(), { force: true });
      toast('Datos demo cargados', 'success');
      UIState.route = 'quincena';
      render();
    });
  });

  on('btnLoadDemoQuick', () => {
    Repo.replaceAll(buildDemoState(), { force: true });
    toast('Datos demo cargados', 'success');
    render();
  });

  on('btnClearDemo', () => {
    showTypedConfirmModal('Borrar todos los datos', 'Se eliminará toda la información. Esta acción NO se puede deshacer.', 'BORRAR TODO', () => {
      Repo.reset({ force: true });
      toast('Datos eliminados', 'success');
      render();
    });
  });

  document.querySelectorAll('[data-exec-pe]').forEach(b => {
    b.onclick = () => openQ && showExecuteExpenseModal(openQ.id, Repo.state.programmed_expenses.find(x => x.id === b.dataset.execPe));
  });
  document.querySelectorAll('[data-edit-pe]').forEach(b => {
    b.onclick = () => draftQ && showProgramExpenseModal(draftQ.id, Repo.state.programmed_expenses.find(x => x.id === b.dataset.editPe));
  });
  document.querySelectorAll('[data-del-pe]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.delPe;
      const item = Repo.state.programmed_expenses.find(x => x.id === id);
      showDeleteConfirmModal(
        `¿Estás seguro que deseas eliminar el gasto programado${item ? ` "${item.name}"` : ''}?`,
        () => {
          Repo.state.programmed_expenses = Repo.state.programmed_expenses.filter(x => x.id !== id);
          Repo.save(); toast('Gasto programado eliminado'); render();
        }
      );
    };
  });
  document.querySelectorAll('[data-exec-pi]').forEach(b => {
    b.onclick = () => openQ && showExecuteIncomeModal(openQ.id, Repo.state.programmed_incomes.find(x => x.id === b.dataset.execPi));
  });
  document.querySelectorAll('[data-del-pi]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.delPi;
      const item = Repo.state.programmed_incomes.find(x => x.id === id);
      showDeleteConfirmModal(
        `¿Estás seguro que deseas eliminar el ingreso programado${item ? ` "${item.name}"` : ''}?`,
        () => {
          Repo.state.programmed_incomes = Repo.state.programmed_incomes.filter(x => x.id !== id);
          Repo.save(); toast('Ingreso programado eliminado'); render();
        }
      );
    };
  });
  document.querySelectorAll('[data-del-ee]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.delEe;
      const item = Repo.state.executed_expenses.find(x => x.id === id);
      showDeleteConfirmModal(
        `¿Estás seguro que deseas eliminar el gasto${item ? ` "${item.description || item.name || ''}"` : ''}?`,
        () => {
          Repo.state.executed_expenses = Repo.state.executed_expenses.filter(x => x.id !== id && x.related_executed_id !== id);
          Repo.save(); toast('Ejecución deshecha'); render();
        }
      );
    };
  });
  document.querySelectorAll('[data-del-ei]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.delEi;
      showDeleteConfirmModal(
        '¿Estás seguro que deseas eliminar este ingreso?',
        () => {
          Repo.state.executed_incomes = Repo.state.executed_incomes.filter(x => x.id !== id);
          Repo.save(); toast('Ingreso eliminado'); render();
        }
      );
    };
  });
  document.querySelectorAll('[data-del-tr]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.delTr;
      showDeleteConfirmModal(
        '¿Estás seguro que deseas deshacer y eliminar esta transferencia?',
        () => {
          Repo.state.transfers = Repo.state.transfers.filter(x => x.id !== id);
          Repo.state.executed_expenses = Repo.state.executed_expenses.filter(x => x.related_executed_id !== id);
          Repo.save(); toast('Transferencia deshecha'); render();
        }
      );
    };
  });
  document.querySelectorAll('[data-edit-acc]').forEach(b => {
    b.onclick = () => showNewAccountModal(getAccount(b.dataset.editAcc));
  });
  document.querySelectorAll('[data-del-tpl]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.delTpl;
      showDeleteConfirmModal(
        '¿Estás seguro que deseas eliminar esta plantilla?',
        () => {
          Repo.state.expense_templates = Repo.state.expense_templates.filter(x => x.id !== id);
          Repo.save(); toast('Plantilla eliminada'); render();
        }
      );
    };
  });
  document.querySelectorAll('[data-view-q]').forEach(b => {
    b.onclick = () => { UIState.viewingQuincenaId = b.dataset.viewQ; UIState.route = 'quincena'; render(); };
  });
  document.querySelectorAll('[data-unlock-q]').forEach(b => {
    b.onclick = () => {
      const q = getQuincena(b.dataset.unlockQ);
      showConfirmModal(
        `Desbloquear "${q.name}"`,
        'Esto puede afectar quincenas posteriores. Al volver a cerrar se recalcularán los sobrantes.',
        () => { unlockQuincena(q.id); UIState.route = 'quincena'; toast('Quincena desbloqueada', 'success'); render(); },
        'Desbloquear',
        'btn-warning'
      );
    };
  });
}

export function render() {
  renderHeaderAndNav();
  const app = document.getElementById('app');
  if (UIState.route === 'quincena') app.innerHTML = renderQuincenaView();
  else if (UIState.route === 'cuentas') app.innerHTML = renderCuentasView();
  else if (UIState.route === 'plantillas') app.innerHTML = renderPlantillasView();
  else if (UIState.route === 'historial') app.innerHTML = renderHistorialView();
  else if (UIState.route === 'config') app.innerHTML = renderConfigView();
  bindEvents();
}

