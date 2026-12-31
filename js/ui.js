import { isAdminMode, DEFAULT_SUPABASE_URL, DEFAULT_SUPABASE_KEY } from './config.js';
import { Repo } from './store.js';
import { buildDemoState } from './seed.js';
import { uid, nowLocalDateTime, formatDateTime, formatCOP } from './utils.js';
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
  route: 'inicio',
  viewingQuincenaId: null,
  accountOwnerFilter: 'all',
  programadosTipo: 'todos',
  movimientosFiltersOpen: false,
  fabOpen: false,
  fabProgramarOpen: false,
  filters: {
    gastos: 'sin_ejecutados',
    ingresos: 'sin_ejecutados',
    movimientosCuenta: [],
    movimientosPersona: [],
    movimientosTipo: [],
    movimientos4x1000: false
  }
};

export const NAV_ITEMS = [
  { id: 'inicio', label: 'Inicio', icon: '🏠' },
  { id: 'cuentas', label: 'Cuentas', icon: '🏦' },
  { id: 'programados', label: 'Programados', icon: '🗓️' },
  { id: 'movimientos', label: 'Movimientos', icon: '🔄' },
  { id: 'cuenta', label: 'Cuenta', icon: '👤' }
];

export const MOBILE_NAV_ITEMS = [
  { id: 'cuentas', label: 'Cuentas', icon: '🏦' },
  { id: 'programados', label: 'Prog.', icon: '🗓️' },
  { id: 'inicio', label: 'Inicio', icon: '🏠' },
  { id: 'movimientos', label: 'Mov.', icon: '🔄' },
  { id: 'cuenta', label: 'Cuenta', icon: '👤' }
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

  const mobileNavRouteMap = {
    quincena: 'inicio',
    inicio: 'inicio',
    cuentas: 'cuentas',
    programados: 'programados',
    movimientos: 'movimientos',
    cuenta: 'cuenta',
    historial: 'cuenta',
    config: 'cuenta'
  };
  const activeMobileNav = mobileNavRouteMap[UIState.route] || 'inicio';

  document.getElementById('mobileNav').innerHTML = MOBILE_NAV_ITEMS.map(item => `
    <button class="mob-btn ${activeMobileNav === item.id ? 'active' : ''}" data-mobile-nav="${item.id}">
      <span class="mob-icon">${item.icon}</span>
      <span>${item.label}</span>
    </button>
  `).join('');

  document.querySelectorAll('[data-route]').forEach(btn => {
    btn.onclick = () => {
      UIState.route = btn.dataset.route;
      UIState.viewingQuincenaId = null;
      UIState.fabOpen = false;
      UIState.fabProgramarOpen = false;
      if (UIState.route === 'programados') UIState.programadosTipo = 'todos';
      render();
    };
  });

  document.querySelectorAll('[data-mobile-nav]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.mobileNav;
      UIState.fabOpen = false;
      UIState.fabProgramarOpen = false;
      UIState.viewingQuincenaId = null;
      UIState.route = id;
      if (id === 'programados') UIState.programadosTipo = 'todos';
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

/* ---------------- HELPERS DE VISTAS ---------------- */
function renderNoQuincenaCard() {
  const canUseDemo = !Repo.isCloud || isAdminMode();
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

function renderFab() {
  return `
    ${UIState.fabOpen ? '<div class="fab-backdrop" id="fabBackdrop"></div>' : ''}
    <div class="fab-root">
      ${UIState.fabOpen ? `
        <div class="fab-menu" id="fabMenu">
          <div class="fab-submenu-group">
            <button type="button" class="fab-action ${UIState.fabProgramarOpen ? 'active' : ''}" data-fab-action="programar" aria-expanded="${UIState.fabProgramarOpen ? 'true' : 'false'}">
              <span class="fab-action-icon">📋</span> Programar ${UIState.fabProgramarOpen ? '◂' : '▸'}
            </button>
            ${UIState.fabProgramarOpen ? `
              <div class="fab-submenu">
                <button type="button" class="fab-action fab-subaction" data-fab-action="programar-ingreso"><span class="fab-action-icon">💰</span> Ingreso</button>
                <button type="button" class="fab-action fab-subaction" data-fab-action="programar-gasto"><span class="fab-action-icon">💸</span> Gasto</button>
              </div>
            ` : ''}
          </div>
          <button type="button" class="fab-action" data-fab-action="transferencia"><span class="fab-action-icon">↔️</span> Transferir</button>
          <button type="button" class="fab-action" data-fab-action="ingreso"><span class="fab-action-icon">➕</span> Registrar ingreso</button>
          <button type="button" class="fab-action" data-fab-action="gasto"><span class="fab-action-icon">➖</span> Registrar gasto</button>
        </div>
      ` : ''}
      <button type="button" class="fab-btn ${UIState.fabOpen ? 'open' : ''}" id="btnFabToggle" aria-label="${UIState.fabOpen ? 'Cerrar acciones' : 'Registrar movimiento'}" aria-expanded="${UIState.fabOpen ? 'true' : 'false'}">+</button>
    </div>
  `;
}

function renderDetailRow(label, value) {
  return `<div class="detail-row"><span class="detail-label">${label}</span><span class="detail-value">${value ?? '—'}</span></div>`;
}

function renderMovementItem(item) {
  const isTransfer = item.type === 'transferencia';
  const kindClass = item.is_tax ? 'tax' : (isTransfer ? 'transfer' : (item.type === 'ingreso' ? 'ingreso' : 'gasto'));
  let title = '';
  if (item.is_tax) {
    title = '4x1000';
  } else if (isTransfer) {
    title = item.description || 'Transferencia';
  } else if (item.type === 'gasto') {
    const pe = item.programmed_expense_id ? Repo.state.programmed_expenses.find(p => p.id === item.programmed_expense_id) : null;
    title = pe ? pe.name : (item.description || 'Gasto esporádico');
  } else {
    const pi = item.programmed_income_id ? Repo.state.programmed_incomes.find(p => p.id === item.programmed_income_id) : null;
    title = pi ? pi.name : (item.description || 'Ingreso');
  }
  const accountLabel = isTransfer
    ? `${getAccount(item.source_account_id)?.name || 'Origen'} → ${getAccount(item.destination_account_id)?.name || 'Destino'}`
    : (getAccount(item.source_account_id || item.destination_account_id)?.name || 'Cuenta');
  const amountLabel = item.type === 'gasto'
    ? `-${formatCOP(item.amount)}`
    : (item.type === 'ingreso' ? `+${formatCOP(item.amount)}` : formatCOP(item.amount));
  const amountClass = item.type === 'gasto' ? 'text-danger' : (item.type === 'ingreso' ? 'text-success' : '');
  return `
    <div class="entry-card mv-entry ${kindClass}" role="button" tabindex="0" data-open-movement="${item.id}">
      <div class="mv-top">
        <div class="mv-desc">${title}</div>
        <div class="mv-amount ${amountClass}">${amountLabel}</div>
      </div>
      <div class="mv-meta">
        <span>${formatDateTime(item.executed_at)}</span>
        <span class="mv-account">${accountLabel}</span>
      </div>
    </div>
  `;
}

function renderHomeMovementsCard(openQ) {
  const list = Repo.state.movements
    .filter(m => m.quincena_id === openQ.id && !m.is_tax)
    .sort((a, b) => (b.executed_at || '').localeCompare(a.executed_at || ''))
    .slice(0, 10);
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <span class="card-title">Últimos movimientos</span>
          <div class="card-subtitle">Los 10 más recientes</div>
        </div>
      </div>
      ${list.length === 0 ? `<div class="empty">Todavía no hay movimientos registrados.</div>` : `
        <div class="item-list">
          ${list.map(m => renderMovementItem(m)).join('')}
        </div>
      `}
      <div class="btn-group" style="justify-content:center;margin-top:14px;">
        <button class="btn btn-outline btn-sm" id="btnVerMasMovimientos">Ver más</button>
      </div>
    </div>
  `;
}

function getProgrammedDot(st) {
  if (st.lifecycle === 'borrador') return { cls: 'draft', label: 'Borrador' };
  if (st.execStatus === 'completo') return { cls: 'complete', label: 'Completo' };
  if (st.execStatus === 'parcial') return { cls: 'partial', label: 'Parcial' };
  return { cls: 'alert', label: st.execStatus === 'excedido' ? 'Excedido' : 'Pendiente' };
}

function renderProgrammedCard({ kind, id, name, programmed, executed, st, pct }) {
  const typeClass = kind === 'ingreso' ? 'ingreso' : 'gasto';
  const dot = getProgrammedDot(st);
  return `
    <div class="entry-card prog-entry ${typeClass}" role="button" tabindex="0" data-open-programmed="${kind}" data-programmed-id="${id}">
      <span class="status-dot ${dot.cls}" title="Estado: ${dot.label}" aria-label="Estado: ${dot.label}"></span>
      <div class="prog-main">
        <div class="prog-desc">${name}</div>
        <div class="prog-values">
          <span><span class="prog-label">Programado</span> <strong>${formatCOP(programmed)}</strong></span>
          <span><span class="prog-label">Ejecutado</span> <strong>${formatCOP(executed)}</strong></span>
        </div>
      </div>
      <div class="prog-progress"><div class="prog-progress-bar" style="width:${pct}%"></div></div>
    </div>
  `;
}

function renderProgrammedExpensesCard(quincenaId, isReadOnly) {
  const mode = UIState.filters.gastos;
  const allList = Repo.state.programmed_expenses.filter(pe => pe.quincena_id === quincenaId);
  const list = allList.filter(pe => {
    const st = calcProgrammedExpenseStatus(pe);
    if (mode === 'sin_ejecutados') return st.execs.length === 0;
    if (mode === 'con_ejecutados') return st.execs.length > 0;
    return true;
  });
  return `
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
            return renderProgrammedCard({
              kind: 'gasto',
              id: pe.id,
              name: pe.name,
              programmed: pe.programmed_amount,
              executed: st.executedSum,
              st,
              pct
            });
          }).join('')}
        </div>
      `}
    </div>
  `;
}

function renderProgrammedIncomesCard(quincenaId, isReadOnly) {
  const mode = UIState.filters.ingresos;
  const allList = Repo.state.programmed_incomes.filter(pi => pi.quincena_id === quincenaId);
  const list = allList.filter(pi => {
    const st = calcProgrammedIncomeStatus(pi);
    if (mode === 'sin_ejecutados') return st.execs.length === 0;
    if (mode === 'con_ejecutados') return st.execs.length > 0;
    return true;
  });
  return `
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
            return renderProgrammedCard({
              kind: 'ingreso',
              id: pi.id,
              name: pi.name,
              programmed: pi.programmed_amount,
              executed: st.executedSum,
              st,
              pct
            });
          }).join('')}
        </div>
      `}
    </div>
  `;
}

function renderDraftCard(draftQ) {
  const list = Repo.state.programmed_expenses.filter(pe => pe.quincena_id === draftQ.id);
  return `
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
          ${list.map(pe => {
            const st = calcProgrammedExpenseStatus(pe);
            const pct = pe.programmed_amount > 0 ? Math.min(100, Math.round((st.executedSum / pe.programmed_amount) * 100)) : 0;
            return renderProgrammedCard({
              kind: 'gasto',
              id: pe.id,
              name: pe.name,
              programmed: pe.programmed_amount,
              executed: st.executedSum,
              st,
              pct
            });
          }).join('')}
        </div>
      `}
    </div>
  `;
}

/* ---------------- VISTA: INICIO / QUINCENA ACTUAL ---------------- */
export function renderQuincenaView() {
  const openQ = UIState.viewingQuincenaId ? getQuincena(UIState.viewingQuincenaId) : getOpenQuincena();
  if (!openQ) return renderNoQuincenaCard();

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
            <button class="btn btn-primary btn-sm mobile-hide-action" id="btnExecSporadic">Registrar Gasto</button>
            <button class="btn btn-success btn-sm mobile-hide-action" id="btnExecIncome">Registrar Ingreso</button>
            <button class="btn btn-outline btn-sm mobile-hide-action" id="btnTransfer">Transferencia</button>
            <button class="btn btn-danger btn-sm" id="btnCloseQuincena">Cerrar quincena</button>
          </div>
        ` : ''}
      </div>

      <div class="grid grid-4">
        <div class="kpi kpi-total kpi-disponible kpi-clickable" role="button" tabindex="0" data-kpi="total-disponible">
          <div class="kpi-label">Total disponible</div>
          <div class="kpi-value">${formatCOP(totals.globalDisponible)}</div>
        </div>
        <div class="kpi kpi-ejecutado kpi-ing-ejec kpi-clickable" role="button" tabindex="0" data-kpi="ingresos-ejecutados">
          <div class="kpi-label">Ingresos Ejecutados</div>
          <div class="kpi-value">${formatCOP(totals.globalIncomes)}</div>
        </div>
        <div class="kpi kpi-ejecutado kpi-gast-ejec kpi-clickable" role="button" tabindex="0" data-kpi="gastos-ejecutados">
          <div class="kpi-label">Gastos Ejecutados</div>
          <div class="kpi-value">${formatCOP(totals.globalExpenses)}</div>
        </div>
        <div class="kpi kpi-programado kpi-ing-prog kpi-clickable" role="button" tabindex="0" data-kpi="ingresos-programados">
          <div class="kpi-label">Ingresos Programados</div>
          <div class="kpi-value">${formatCOP(totals.progIncSinEjecutados)}</div>
        </div>
        <div class="kpi kpi-programado kpi-gast-prog kpi-clickable" role="button" tabindex="0" data-kpi="gastos-programados">
          <div class="kpi-label">Gastos Programados</div>
          <div class="kpi-value">${formatCOP(totals.progExpSinEjecutados)}</div>
        </div>
        <div class="kpi kpi-total kpi-proyectado kpi-clickable" role="button" tabindex="0" data-kpi="total-proyectado">
          <div class="kpi-label">Total proyectado</div>
          <div class="kpi-value">${formatCOP(totals.totalProyectado)}</div>
        </div>
      </div>
    </div>
  `;

  html += renderHomeMovementsCard(openQ);
  if (!isReadOnly) html += renderFab();
  return html;
}

/* ---------------- VISTA: PROGRAMADOS ---------------- */
export function renderProgramadosView() {
  const openQ = getOpenQuincena();
  const draftQ = getDraftQuincena();
  if (!openQ) return renderNoQuincenaCard();
  const isReadOnly = openQ.status === 'closed';
  const tipo = UIState.programadosTipo || 'todos';
  let html = `
    <div class="filter-chips" style="margin-bottom:14px;" aria-label="Filtrar programados">
      <button type="button" class="filter-chip ${tipo === 'todos' ? 'active' : ''}" data-programados-filter="todos">Todos</button>
      <button type="button" class="filter-chip ${tipo === 'gasto' ? 'active' : ''}" data-programados-filter="gasto">Gastos</button>
      <button type="button" class="filter-chip ${tipo === 'ingreso' ? 'active' : ''}" data-programados-filter="ingreso">Ingresos</button>
    </div>
  `;
  if (tipo !== 'ingreso') html += renderProgrammedExpensesCard(openQ.id, isReadOnly);
  if (tipo !== 'gasto') html += renderProgrammedIncomesCard(openQ.id, isReadOnly);
  if (tipo === 'todos' && !isReadOnly && draftQ) html += renderDraftCard(draftQ);
  if (!isReadOnly) html += renderFab();
  return html;
}

/* ---------------- VISTA: MOVIMIENTOS ---------------- */
export function renderMovimientosView() {
  const openQ = UIState.viewingQuincenaId ? getQuincena(UIState.viewingQuincenaId) : getOpenQuincena();
  if (!openQ) return renderNoQuincenaCard();
  const isReadOnly = openQ.status === 'closed';

  const accountMode = Array.isArray(UIState.filters.movimientosCuenta) ? UIState.filters.movimientosCuenta : [];
  const personMode = Array.isArray(UIState.filters.movimientosPersona) ? UIState.filters.movimientosPersona : [];
  const typeMode = Array.isArray(UIState.filters.movimientosTipo) ? UIState.filters.movimientosTipo : [];
  const includeTax = !!UIState.filters.movimientos4x1000;

  const visibleAccounts = personMode.length === 0
    ? Repo.state.accounts
    : Repo.state.accounts.filter(a => personMode.includes(a.owner_id));
  const selectedAccounts = accountMode.filter(id => visibleAccounts.some(a => a.id === id));
  const activeFilterCount = personMode.length + selectedAccounts.length + typeMode.length + (includeTax ? 1 : 0);

  const allList = Repo.state.movements.filter(m => m.quincena_id === openQ.id);
  const list = allList
    .filter(m => {
      if (selectedAccounts.length > 0 && !selectedAccounts.includes(m.source_account_id) && !selectedAccounts.includes(m.destination_account_id)) return false;
      if (personMode.length > 0 && !personMode.includes(m.responsible_id || '')) return false;
      if (typeMode.length > 0 && !typeMode.includes(m.type)) return false;
      if (!includeTax && m.is_tax) return false;
      return true;
    })
    .sort((a, b) => (b.executed_at || '').localeCompare(a.executed_at || ''));

  let html = `
    <div class="card">
      <div class="card-header" style="flex-wrap:wrap;gap:10px;">
        <span class="card-title">Movimientos (${list.length}${list.length !== allList.length ? ` de ${allList.length}` : ''})</span>
        <div class="btn-group" style="flex-wrap:wrap;align-items:center;">
          ${!isReadOnly ? `
            <button class="btn btn-primary btn-sm mobile-hide-action" id="btnMovGasto">Registrar Gasto</button>
            <button class="btn btn-success btn-sm mobile-hide-action" id="btnMovIngreso">Registrar Ingreso</button>
            <button class="btn btn-outline btn-sm mobile-hide-action" id="btnMovTransfer">Transferencia</button>
          ` : ''}
        </div>
      </div>
      <div class="filter-mobile-bar">
        <button type="button" class="btn btn-outline btn-sm filter-toggle" id="btnToggleMovFilters" aria-controls="movFiltersPanel" aria-expanded="${UIState.movimientosFiltersOpen ? 'true' : 'false'}">
          ⚙️ Filtros${activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
        </button>
        ${activeFilterCount > 0 ? `<button type="button" class="btn btn-ghost btn-sm filter-clear" id="btnClearMovFilters">Limpiar</button>` : ''}
      </div>
      <div class="filter-panel ${UIState.movimientosFiltersOpen ? 'open' : ''}" id="movFiltersPanel">
        <div class="filter-group">
          <span class="filter-group-label">Persona</span>
          <div class="filter-chips" aria-label="Filtrar por persona">
            <button type="button" class="filter-chip ${personMode.length === 0 ? 'active' : ''}" data-mfilter="movimientosPersona" data-value="">Todas</button>
            ${Repo.state.profiles.map(p => `
              <button type="button" class="filter-chip ${personMode.includes(p.id) ? 'active' : ''}" data-mfilter="movimientosPersona" data-value="${p.id}">${p.name}</button>
            `).join('')}
          </div>
        </div>
        <div class="filter-group">
          <span class="filter-group-label">Cuenta</span>
          <div class="filter-chips" aria-label="Filtrar por cuenta">
            <button type="button" class="filter-chip ${selectedAccounts.length === 0 ? 'active' : ''}" data-mfilter="movimientosCuenta" data-value="">Todas</button>
            ${visibleAccounts.map(a => `
              <button type="button" class="filter-chip ${selectedAccounts.includes(a.id) ? 'active' : ''}" data-mfilter="movimientosCuenta" data-value="${a.id}">${a.name}</button>
            `).join('')}
            ${visibleAccounts.length === 0 ? '<span class="filter-empty">Sin cuentas para esta persona</span>' : ''}
          </div>
        </div>
        <div class="filter-group">
          <span class="filter-group-label">Tipo</span>
          <div class="filter-chips" aria-label="Filtrar por tipo de movimiento">
            <button type="button" class="filter-chip ${typeMode.length === 0 ? 'active' : ''}" data-mfilter="movimientosTipo" data-value="">Todos</button>
            <button type="button" class="filter-chip ${typeMode.includes('gasto') ? 'active' : ''}" data-mfilter="movimientosTipo" data-value="gasto">Gasto</button>
            <button type="button" class="filter-chip ${typeMode.includes('ingreso') ? 'active' : ''}" data-mfilter="movimientosTipo" data-value="ingreso">Ingreso</button>
            <button type="button" class="filter-chip ${typeMode.includes('transferencia') ? 'active' : ''}" data-mfilter="movimientosTipo" data-value="transferencia">Transferencia</button>
          </div>
        </div>
        <div class="filter-group">
          <span class="filter-group-label">4x1000</span>
          <div class="filter-chips">
            <label class="checkbox-label" title="Mostrar u ocultar los 4x1000 generados automáticamente">
              <input type="checkbox" data-qfilter="movimientos4x1000" ${includeTax ? 'checked' : ''} /> Mostrar 4x1000
            </label>
          </div>
        </div>
      </div>
      ${list.length === 0 ? `<div class="empty">No hay movimientos con este filtro.</div>` : `
        <div class="item-list">
          ${list.map(item => renderMovementItem(item)).join('')}
        </div>
      `}
    </div>
  `;

  if (!isReadOnly) html += renderFab();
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
              <div class="entry-card account-entry" role="button" tabindex="0" data-open-account="${acc.id}">
                <div class="account-top">
                  <div class="account-name">${acc.name}</div>
                  <div class="account-balance">${formatCOP(sum.disponible_real)}</div>
                </div>
                <div class="account-meta">
                  <span class="account-tax ${acc.is_exempt ? 'exempt' : 'taxed'}" title="${acc.is_exempt ? 'Exenta de 4x1000' : 'No exenta · aplica 4x1000'}">${acc.is_exempt ? '🛡️ Exenta' : '💸 4x1000'}</span>
                  <span class="account-owner">${getProfileName(acc.owner_id)}</span>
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

export function renderCuentaView() {
  const currentId = Repo.state.current_user_id;
  const currentName = getProfileName(currentId);
  const isCloud = Repo.isCloud;
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Mi cuenta</h2>
          <div class="card-subtitle">Perfil, preferencias y datos de la aplicación</div>
        </div>
      </div>
      <div class="item-row">
        <div class="item-top">
          <div>
            <div class="item-title">👤 ${currentName}</div>
            <div class="item-meta">${isCloud ? 'Sesión en la nube · sincronización activa' : 'Modo local · solo este dispositivo'}</div>
          </div>
          ${isCloud ? `<button class="btn btn-outline btn-sm" id="btnAccountLogout">Cerrar sesión</button>` : ''}
        </div>
      </div>
      ${!isCloud ? `
        <div style="margin-top:16px;">
          <div class="card-subtitle" style="margin-bottom:8px;">Usuario actual en este dispositivo</div>
          <div class="btn-group">
            ${Repo.state.profiles.map(p => `<button class="btn ${p.id === currentId ? 'btn-primary' : 'btn-outline'} btn-sm" data-account-user="${p.id}">${p.name}</button>`).join('')}
          </div>
        </div>
      ` : ''}
    </div>
    ${renderConfigView()}
    ${renderHistorialView()}
  `;
}

/* ---------------- MODALES ---------------- */
export function showNewAccountModal(existing = null) {
  const currentOpenQ = getOpenQuincena();
  const currentSummary = existing && currentOpenQ ? calcAccountSummary(currentOpenQ.id, existing.id) : null;
  openModal(existing ? 'Detalle de cuenta' : 'Nueva cuenta', `
    ${currentSummary ? `<div class="detail-box">${renderDetailRow('Saldo disponible actual', formatCOP(currentSummary.disponible_real))}</div>` : ''}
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

export function showMovementModal(quincenaId, options = {}) {
  const programmedExpense = options.programmedExpense || null;
  const programmedIncome = options.programmedIncome || null;
  const isProgrammed = !!programmedExpense || !!programmedIncome;
  let initialType = options.type || (programmedIncome ? 'ingreso' : 'gasto');
  if (programmedExpense) initialType = 'gasto';
  if (programmedIncome) initialType = 'ingreso';

  if (initialType === 'transferencia' && Repo.state.accounts.length < 2) {
    toast('Necesitas al menos 2 cuentas para transferir', 'danger');
    return;
  }
  if (initialType !== 'transferencia' && Repo.state.accounts.length === 0) {
    toast('Primero crea al menos una cuenta', 'danger');
    return;
  }

  const defaultAccObj = programmedExpense?.default_account_id ? getAccount(programmedExpense.default_account_id) : null;
  const defaultOwner = defaultAccObj?.owner_id || Repo.state.current_user_id;
  const defaultAmt = programmedExpense
    ? calcProgrammedExpenseStatus(programmedExpense).pending
    : (programmedIncome ? calcProgrammedIncomeStatus(programmedIncome).pending : '');
  const descOptions = Array.from(new Set([
    ...Repo.state.expense_templates.map(t => t.name),
    ...Repo.state.programmed_expenses.map(p => p.name),
    ...Repo.state.programmed_incomes.map(p => p.name),
    ...Repo.state.movements.filter(m => m.description).map(m => m.description.trim())
  ])).filter(Boolean);

  const title = isProgrammed
    ? (programmedExpense ? `Ejecutar: ${programmedExpense.name}` : `Registrar ingreso: ${programmedIncome.name}`)
    : 'Registrar movimiento';
  const firstAccountId = Repo.state.accounts[0]?.id || '';
  const secondAccountId = Repo.state.accounts.find(a => a.id !== firstAccountId)?.id || '';
  const defaultExecutedAt = nowLocalDateTime();

  openModal(title, `
    <form id="mvForm">
      <div class="form-group">
        <label class="form-label">Tipo de movimiento</label>
        <select class="form-control" name="movement_type" id="mvType" ${isProgrammed ? 'disabled' : ''}>
          <option value="gasto" ${initialType === 'gasto' ? 'selected' : ''}>Gasto (resta dinero)</option>
          <option value="ingreso" ${initialType === 'ingreso' ? 'selected' : ''}>Ingreso (suma dinero)</option>
          <option value="transferencia" ${initialType === 'transferencia' ? 'selected' : ''}>Transferencia (mueve entre cuentas)</option>
        </select>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Responsable</label>
          <select class="form-control" name="responsible_id" id="mvResp">
            ${Repo.state.profiles.map(p => `<option value="${p.id}" ${p.id === defaultOwner ? 'selected' : ''}>${p.name}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" id="mvSingleAccountGroup">
          <label class="form-label" id="mvAccountLabel">Cuenta origen</label>
          <select class="form-control" name="account_id" id="mvAccount"></select>
        </div>
      </div>
      <div class="form-row" id="mvTransferAccounts" style="display:none;">
        <div class="form-group">
          <label class="form-label">Cuenta origen</label>
          <select class="form-control" name="source_account_id" id="mvSource">
            ${Repo.state.accounts.map(a => `<option value="${a.id}" ${a.id === firstAccountId ? 'selected' : ''}>${a.name}${a.is_exempt ? '' : ' · 4x1000'}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Cuenta destino</label>
          <select class="form-control" name="dest_account_id" id="mvDest">
            ${Repo.state.accounts.map(a => `<option value="${a.id}" ${a.id === secondAccountId ? 'selected' : ''}>${a.name}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Descripción</label>
        <input class="form-control" name="description" id="mvDesc" list="mvDescList" autocomplete="off" value="${programmedExpense?.name || programmedIncome?.name || ''}" placeholder="Escribe o selecciona..." />
        <datalist id="mvDescList">
          ${descOptions.map(d => `<option value="${d}"></option>`).join('')}
        </datalist>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Monto (COP)</label>
          <input class="form-control money" type="text" inputmode="numeric" name="amount" id="mvAmount" required value="${defaultAmt !== '' ? formatThousands(defaultAmt) : ''}" placeholder="0" />
        </div>
        <div class="form-group">
          <label class="form-label">Fecha y hora</label>
          <input class="form-control" type="datetime-local" name="executed_at" id="mvExecutedAt" value="${defaultExecutedAt}" />
        </div>
      </div>
      <div class="form-group" id="mvPhotoGroup">
        <label class="form-label">Foto / Soporte (Fase posterior)</label>
        <input class="form-control" type="file" disabled />
      </div>
      <button class="btn btn-primary" id="mvSubmit" style="width:100%;" type="submit">Registrar</button>
    </form>
  `, (body) => {
    const typeSel = body.querySelector('#mvType');
    const respSel = body.querySelector('#mvResp');
    const singleGroup = body.querySelector('#mvSingleAccountGroup');
    const transferGroup = body.querySelector('#mvTransferAccounts');
    const accountLabel = body.querySelector('#mvAccountLabel');
    const accountSel = body.querySelector('#mvAccount');
    const sourceSel = body.querySelector('#mvSource');
    const destSel = body.querySelector('#mvDest');
    const amtInput = body.querySelector('#mvAmount');
    const photoGroup = body.querySelector('#mvPhotoGroup');
    const submitBtn = body.querySelector('#mvSubmit');

    let previousType = typeSel.value;

    const populateAccount = () => {
      const t = typeSel.value;
      if (t === 'transferencia') return;
      populateOwnerAccounts(accountSel, respSel.value, programmedExpense?.default_account_id || null, t === 'gasto');
    };

    const syncVisibility = () => {
      const t = typeSel.value;
      const isTransfer = t === 'transferencia';
      singleGroup.style.display = isTransfer ? 'none' : '';
      transferGroup.style.display = isTransfer ? '' : 'none';
      photoGroup.style.display = t === 'gasto' ? '' : 'none';
      accountLabel.textContent = t === 'gasto' ? 'Cuenta origen' : 'Cuenta destino';
      submitBtn.textContent = t === 'gasto' ? 'Registrar gasto' : (t === 'ingreso' ? 'Registrar ingreso' : 'Registrar transferencia');
      submitBtn.className = `btn ${t === 'ingreso' ? 'btn-success' : 'btn-primary'}`;
      submitBtn.style.width = '100%';
    };

    populateAccount();
    syncVisibility();
    respSel.onchange = () => populateAccount();
    typeSel.onchange = () => {
      if (typeSel.value === 'transferencia' && Repo.state.accounts.length < 2) {
        toast('Necesitas al menos 2 cuentas para transferir', 'danger');
        typeSel.value = previousType;
        return;
      }
      previousType = typeSel.value;
      syncVisibility();
      populateAccount();
    };
    attachMoneyMask(amtInput);

    body.querySelector('#mvForm').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const movementType = typeSel.value;
      const amount = parseCOPInput(fd.get('amount'));
      if (!amount || amount <= 0) {
        toast('Ingresa un monto válido', 'danger');
        return;
      }
      const rawExecutedAt = fd.get('executed_at') || '';
      // Si no se tocó la fecha, se usa el instante exacto de envío (hora Colombia).
      const executed_at = !rawExecutedAt || rawExecutedAt === defaultExecutedAt
        ? nowLocalDateTime()
        : rawExecutedAt;
      const responsible_id = fd.get('responsible_id');
      const description = (fd.get('description') || '').trim();

      let source_account_id = null;
      let destination_account_id = null;
      let programmed_expense_id = null;
      let programmed_income_id = null;

      if (movementType === 'gasto') {
        source_account_id = fd.get('account_id');
        if (!source_account_id || !getAccount(source_account_id)) {
          toast('Selecciona una cuenta válida para este responsable', 'danger');
          return;
        }
        programmed_expense_id = programmedExpense?.id || null;
      } else if (movementType === 'ingreso') {
        destination_account_id = fd.get('account_id');
        if (!destination_account_id || !getAccount(destination_account_id)) {
          toast('Selecciona una cuenta válida para este responsable', 'danger');
          return;
        }
        programmed_income_id = programmedIncome?.id || null;
      } else {
        source_account_id = fd.get('source_account_id');
        destination_account_id = fd.get('dest_account_id');
        if (!source_account_id || !destination_account_id) {
          toast('Selecciona las cuentas de origen y destino', 'danger');
          return;
        }
        if (source_account_id === destination_account_id) {
          toast('La cuenta origen y destino deben ser distintas', 'danger');
          return;
        }
      }

      const id = uid('mv');
      Repo.state.movements.push({
        id,
        quincena_id: quincenaId,
        type: movementType,
        source_account_id,
        destination_account_id,
        amount,
        executed_at,
        responsible_id,
        created_by: Repo.state.current_user_id,
        description,
        programmed_expense_id,
        programmed_income_id,
        photo_url: null,
        is_tax: false,
        related_movement_id: null
      });

      if (movementType === 'gasto') {
        maybeCreateTax(quincenaId, source_account_id, amount, executed_at, responsible_id, id, programmedExpense?.name || description || 'gasto');
      } else if (movementType === 'transferencia') {
        maybeCreateTax(quincenaId, source_account_id, amount, executed_at, responsible_id, id, 'transferencia');
      }

      Repo.save();
      closeModal();
      toast(movementType === 'gasto' ? 'Gasto registrado' : (movementType === 'ingreso' ? 'Ingreso registrado' : 'Transferencia realizada'), 'success');
      render();
    };
  });
}

export function showProgramIncomeModal(quincenaId) {
  const incNames = Array.from(new Set([
    ...Repo.state.programmed_incomes.map(p => p.name),
    ...Repo.state.movements.filter(m => m.type === 'ingreso' && m.description).map(m => m.description.trim())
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

function promptDeleteMovement(id) {
  const item = Repo.state.movements.find(x => x.id === id);
  const isTransfer = item?.type === 'transferencia';
  const isIncome = item?.type === 'ingreso';
  const label = isTransfer
    ? 'esta transferencia'
    : (isIncome
      ? 'este ingreso'
      : `el gasto${item && item.description ? ` "${item.description}"` : ''}`);
  showDeleteConfirmModal(
    `¿Estás seguro que deseas deshacer y eliminar ${label}?`,
    () => {
      Repo.state.movements = Repo.state.movements.filter(x => x.id !== id && x.related_movement_id !== id);
      Repo.save();
      toast(isTransfer ? 'Transferencia deshecha' : (isIncome ? 'Ingreso eliminado' : 'Gasto deshecho'));
      render();
    }
  );
}

export function showProgrammedExpenseDetailModal(pe) {
  if (!pe) return;
  const q = getQuincena(pe.quincena_id);
  const st = calcProgrammedExpenseStatus(pe);
  const isReadOnly = q?.status === 'closed';
  const isDraft = q?.status === 'draft';
  const tpl = pe.template_id ? Repo.state.expense_templates.find(t => t.id === pe.template_id) : null;
  const suggestedAccount = pe.default_account_id ? getAccount(pe.default_account_id)?.name || 'Cuenta' : 'Ninguna';
  const executions = st.execs.length > 0 ? `
    <div class="detail-section">
      <div class="detail-section-title">Movimientos asociados (${st.execs.length})</div>
      <div class="detail-list">
        ${st.execs.map(ex => `
          <div class="detail-exec">
            <span>${formatDateTime(ex.executed_at)} · ${formatCOP(ex.amount)} · ${getAccount(ex.source_account_id)?.name || 'Cuenta'} · ${getProfileName(ex.responsible_id)}${ex.description ? ` · ${ex.description}` : ''}</span>
            ${!isReadOnly ? `<button class="btn btn-ghost btn-sm" type="button" data-detail-del-mv="${ex.id}">Deshacer</button>` : ''}
          </div>
        `).join('')}
      </div>
    </div>
  ` : '';
  openModal('Detalle gasto programado', `
    <div class="detail-box">
      ${renderDetailRow('Descripción', pe.name)}
      ${renderDetailRow('Programado', formatCOP(pe.programmed_amount))}
      ${renderDetailRow('Ejecutado', formatCOP(st.executedSum))}
      ${renderDetailRow('Pendiente', formatCOP(st.pending))}
      ${renderDetailRow('Estado', `${st.lifecycle} · ${st.execStatus}`)}
      ${renderDetailRow('Cuenta sugerida', suggestedAccount)}
      ${renderDetailRow('Gasto fijo', tpl?.is_fixed ? 'Sí' : 'No')}
    </div>
    ${executions}
    <div class="btn-group" style="justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-outline" type="button" id="progDetailClose">Cerrar</button>
      ${isDraft ? `<button class="btn btn-outline" type="button" id="progDetailEdit">Editar monto</button>` : (!isReadOnly ? `<button class="btn btn-primary" type="button" id="progDetailExecute">Ejecutar</button>` : '')}
      ${!isReadOnly ? `<button class="btn btn-danger" type="button" id="progDetailDelete">Eliminar</button>` : ''}
    </div>
  `, (body) => {
    body.querySelector('#progDetailClose').onclick = closeModal;
    const editBtn = body.querySelector('#progDetailEdit');
    if (editBtn) editBtn.onclick = () => { closeModal(); showProgramExpenseModal(pe.quincena_id, pe); };
    const executeBtn = body.querySelector('#progDetailExecute');
    if (executeBtn) executeBtn.onclick = () => { closeModal(); showMovementModal(pe.quincena_id, { type: 'gasto', programmedExpense: pe }); };
    body.querySelectorAll('[data-detail-del-mv]').forEach(btn => {
      btn.onclick = () => { closeModal(); promptDeleteMovement(btn.dataset.detailDelMv); };
    });
    const deleteBtn = body.querySelector('#progDetailDelete');
    if (deleteBtn) deleteBtn.onclick = () => {
      closeModal();
      showDeleteConfirmModal(
        `¿Estás seguro que deseas eliminar el gasto programado "${pe.name}"?`,
        () => {
          Repo.state.programmed_expenses = Repo.state.programmed_expenses.filter(x => x.id !== pe.id);
          Repo.save();
          toast('Gasto programado eliminado');
          render();
        }
      );
    };
  });
}

export function showProgrammedIncomeDetailModal(pi) {
  if (!pi) return;
  const q = getQuincena(pi.quincena_id);
  const st = calcProgrammedIncomeStatus(pi);
  const isReadOnly = q?.status === 'closed';
  const isDraft = q?.status === 'draft';
  const executions = st.execs.length > 0 ? `
    <div class="detail-section">
      <div class="detail-section-title">Movimientos asociados (${st.execs.length})</div>
      <div class="detail-list">
        ${st.execs.map(ex => `
          <div class="detail-exec">
            <span>${formatDateTime(ex.executed_at)} · ${formatCOP(ex.amount)} · ${getAccount(ex.destination_account_id)?.name || 'Cuenta'} · ${getProfileName(ex.responsible_id)}${ex.description ? ` · ${ex.description}` : ''}</span>
            ${!isReadOnly ? `<button class="btn btn-ghost btn-sm" type="button" data-detail-del-mv="${ex.id}">Deshacer</button>` : ''}
          </div>
        `).join('')}
      </div>
    </div>
  ` : '';
  openModal('Detalle ingreso programado', `
    <div class="detail-box">
      ${renderDetailRow('Descripción', pi.name)}
      ${renderDetailRow('Programado', formatCOP(pi.programmed_amount))}
      ${renderDetailRow('Ejecutado', formatCOP(st.executedSum))}
      ${renderDetailRow('Pendiente', formatCOP(st.pending))}
      ${renderDetailRow('Estado', `${st.lifecycle} · ${st.execStatus}`)}
    </div>
    ${executions}
    <div class="btn-group" style="justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-outline" type="button" id="progIncDetailClose">Cerrar</button>
      ${!isReadOnly && !isDraft ? `<button class="btn btn-success" type="button" id="progIncDetailExecute">Registrar</button>` : ''}
      ${!isReadOnly ? `<button class="btn btn-danger" type="button" id="progIncDetailDelete">Eliminar</button>` : ''}
    </div>
  `, (body) => {
    body.querySelector('#progIncDetailClose').onclick = closeModal;
    const executeBtn = body.querySelector('#progIncDetailExecute');
    if (executeBtn) executeBtn.onclick = () => { closeModal(); showMovementModal(pi.quincena_id, { type: 'ingreso', programmedIncome: pi }); };
    body.querySelectorAll('[data-detail-del-mv]').forEach(btn => {
      btn.onclick = () => { closeModal(); promptDeleteMovement(btn.dataset.detailDelMv); };
    });
    const deleteBtn = body.querySelector('#progIncDetailDelete');
    if (deleteBtn) deleteBtn.onclick = () => {
      closeModal();
      showDeleteConfirmModal(
        `¿Estás seguro que deseas eliminar el ingreso programado "${pi.name}"?`,
        () => {
          Repo.state.programmed_incomes = Repo.state.programmed_incomes.filter(x => x.id !== pi.id);
          Repo.save();
          toast('Ingreso programado eliminado');
          render();
        }
      );
    };
  });
}

export function showMovementDetailModal(movement) {
  if (!movement) return;
  const q = getQuincena(movement.quincena_id);
  const isReadOnly = q?.status === 'closed';
  const isTransfer = movement.type === 'transferencia';
  const source = getAccount(movement.source_account_id);
  const destination = getAccount(movement.destination_account_id);
  const typeLabel = movement.is_tax
    ? 'Gasto · 4x1000'
    : (movement.type === 'gasto' ? 'Gasto' : (movement.type === 'ingreso' ? 'Ingreso' : 'Transferencia'));
  const rows = [
    renderDetailRow('Tipo', typeLabel),
    renderDetailRow('Monto', formatCOP(movement.amount)),
    renderDetailRow('Fecha y hora', formatDateTime(movement.executed_at))
  ];
  if (isTransfer) {
    rows.push(renderDetailRow('Cuenta origen', source?.name || '—'));
    rows.push(renderDetailRow('Cuenta destino', destination?.name || '—'));
  } else if (movement.type === 'gasto') {
    rows.push(renderDetailRow('Cuenta', source?.name || '—'));
  } else {
    rows.push(renderDetailRow('Cuenta', destination?.name || '—'));
  }
  rows.push(renderDetailRow('Responsable', getProfileName(movement.responsible_id)));
  rows.push(renderDetailRow('Creado por', getProfileName(movement.created_by)));
  if (movement.description) rows.push(renderDetailRow('Descripción', movement.description));
  if (movement.programmed_expense_id) {
    const pe = Repo.state.programmed_expenses.find(p => p.id === movement.programmed_expense_id);
    rows.push(renderDetailRow('Gasto programado', pe ? pe.name : '—'));
  }
  if (movement.programmed_income_id) {
    const pi = Repo.state.programmed_incomes.find(p => p.id === movement.programmed_income_id);
    rows.push(renderDetailRow('Ingreso programado', pi ? pi.name : '—'));
  }
  if (movement.related_movement_id) {
    const related = Repo.state.movements.find(m => m.id === movement.related_movement_id);
    rows.push(renderDetailRow('Movimiento relacionado', related ? `${related.description || related.type} · ${formatCOP(related.amount)}` : '—'));
  }
  const linkedTax = Repo.state.movements.find(m => m.is_tax && m.related_movement_id === movement.id);
  if (linkedTax) rows.push(renderDetailRow('4x1000 asociado', formatCOP(linkedTax.amount)));

  openModal('Detalle del movimiento', `
    <div class="detail-box">
      ${rows.join('')}
    </div>
    <div class="btn-group" style="justify-content:flex-end;margin-top:16px;">
      <button class="btn btn-outline" type="button" id="mvDetailClose">Cerrar</button>
      ${!isReadOnly && !movement.is_tax ? `<button class="btn btn-danger" type="button" id="mvDetailDelete">${movement.type === 'ingreso' ? 'Eliminar' : 'Deshacer'}</button>` : ''}
    </div>
  `, (body) => {
    body.querySelector('#mvDetailClose').onclick = closeModal;
    const deleteBtn = body.querySelector('#mvDetailDelete');
    if (deleteBtn) deleteBtn.onclick = () => { closeModal(); promptDeleteMovement(movement.id); };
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

  document.querySelectorAll('[data-qfilter]').forEach(sel => {
    sel.onchange = () => {
      const key = sel.dataset.qfilter;
      UIState.filters[key] = sel.type === 'checkbox' ? sel.checked : sel.value;
      render();
    };
  });

  document.querySelectorAll('[data-mfilter]').forEach(btn => {
    btn.onclick = () => {
      const key = btn.dataset.mfilter;
      const value = btn.dataset.value || '';
      const current = Array.isArray(UIState.filters[key]) ? UIState.filters[key] : [];
      if (!value) {
        UIState.filters[key] = [];
      } else {
        UIState.filters[key] = current.includes(value)
          ? current.filter(v => v !== value)
          : [...current, value];
      }
      if (key === 'movimientosPersona') {
        const persons = UIState.filters.movimientosPersona;
        const allowedAccountIds = Repo.state.accounts
          .filter(a => persons.length === 0 || persons.includes(a.owner_id))
          .map(a => a.id);
        UIState.filters.movimientosCuenta = (UIState.filters.movimientosCuenta || [])
          .filter(id => allowedAccountIds.includes(id));
      }
      render();
    };
  });

  document.querySelectorAll('[data-programados-filter]').forEach(btn => {
    btn.onclick = () => {
      UIState.programadosTipo = btn.dataset.programadosFilter;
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

  on('btnToggleMovFilters', () => {
    UIState.movimientosFiltersOpen = !UIState.movimientosFiltersOpen;
    render();
  });

  on('btnClearMovFilters', () => {
    UIState.filters.movimientosPersona = [];
    UIState.filters.movimientosCuenta = [];
    UIState.filters.movimientosTipo = [];
    UIState.filters.movimientos4x1000 = false;
    render();
  });

  on('brandHome', (e) => {
    e.preventDefault();
    UIState.route = 'inicio';
    UIState.viewingQuincenaId = null;
    UIState.fabOpen = false;
    UIState.fabProgramarOpen = false;
    render();
  });

  on('btnVerMasMovimientos', () => {
    UIState.route = 'movimientos';
    UIState.fabOpen = false;
    UIState.fabProgramarOpen = false;
    render();
  });

  document.querySelectorAll('[data-account-user]').forEach(btn => {
    btn.onclick = () => {
      Repo.state.current_user_id = btn.dataset.accountUser;
      Repo.save();
      toast(`Usuario actual: ${getProfileName(btn.dataset.accountUser)}`);
      render();
    };
  });

  on('btnAccountLogout', () => hooks.doLogout());

  on('btnFabToggle', () => {
    UIState.fabOpen = !UIState.fabOpen;
    if (!UIState.fabOpen) UIState.fabProgramarOpen = false;
    render();
  });

  on('fabBackdrop', () => {
    UIState.fabOpen = false;
    UIState.fabProgramarOpen = false;
    render();
  });

  document.querySelectorAll('[data-fab-action]').forEach(btn => {
    btn.onclick = () => {
      const action = btn.dataset.fabAction;
      if (action === 'programar') {
        UIState.fabOpen = true;
        UIState.fabProgramarOpen = !UIState.fabProgramarOpen;
        render();
        return;
      }
      UIState.fabOpen = false;
      UIState.fabProgramarOpen = false;
      render();
      if (!openQ) return;
      if (action === 'gasto') showMovementModal(openQ.id, { type: 'gasto' });
      else if (action === 'ingreso') showMovementModal(openQ.id, { type: 'ingreso' });
      else if (action === 'transferencia') showMovementModal(openQ.id, { type: 'transferencia' });
      else if (action === 'programar-gasto') showProgramExpenseModal(openQ.id);
      else if (action === 'programar-ingreso') showProgramIncomeModal(openQ.id);
    };
  });

  on('btnNewQuincena', () => showNewQuincenaModal());
  on('btnNewQuincenaHist', () => showNewQuincenaModal());
  on('btnEditQuincena', () => openQ && showNewQuincenaModal(openQ));
  on('btnExecSporadic', () => openQ && showMovementModal(openQ.id, { type: 'gasto' }));
  on('btnExecIncome', () => openQ && showMovementModal(openQ.id, { type: 'ingreso' }));
  on('btnTransfer', () => openQ && showMovementModal(openQ.id, { type: 'transferencia' }));
  on('btnMovGasto', () => openQ && showMovementModal(openQ.id, { type: 'gasto' }));
  on('btnMovIngreso', () => openQ && showMovementModal(openQ.id, { type: 'ingreso' }));
  on('btnMovTransfer', () => openQ && showMovementModal(openQ.id, { type: 'transferencia' }));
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
      UIState.route = 'inicio';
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

  const activateCard = (el, fn) => {
    el.onclick = fn;
    el.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fn();
      }
    };
  };

  document.querySelectorAll('[data-kpi]').forEach(el => {
    activateCard(el, () => {
      const action = el.dataset.kpi;
      UIState.viewingQuincenaId = null;
      UIState.fabOpen = false;
      UIState.fabProgramarOpen = false;
      if (action === 'total-disponible') {
        UIState.route = 'cuentas';
        UIState.accountOwnerFilter = 'all';
      } else if (action === 'ingresos-ejecutados' || action === 'gastos-ejecutados') {
        UIState.route = 'movimientos';
        UIState.filters.movimientosPersona = [];
        UIState.filters.movimientosCuenta = [];
        UIState.filters.movimientosTipo = [action === 'ingresos-ejecutados' ? 'ingreso' : 'gasto'];
        UIState.filters.movimientos4x1000 = action === 'gastos-ejecutados';
      } else if (action === 'ingresos-programados') {
        UIState.route = 'programados';
        UIState.programadosTipo = 'ingreso';
      } else if (action === 'gastos-programados') {
        UIState.route = 'programados';
        UIState.programadosTipo = 'gasto';
      } else if (action === 'total-proyectado') {
        UIState.route = 'programados';
        UIState.programadosTipo = 'todos';
      }
      render();
    });
  });

  document.querySelectorAll('[data-open-account]').forEach(el => {
    activateCard(el, () => {
      const acc = getAccount(el.dataset.openAccount);
      if (acc) showNewAccountModal(acc);
    });
  });

  document.querySelectorAll('[data-open-programmed]').forEach(el => {
    activateCard(el, () => {
      const id = el.dataset.programmedId;
      if (el.dataset.openProgrammed === 'ingreso') {
        const pi = Repo.state.programmed_incomes.find(x => x.id === id);
        if (pi) showProgrammedIncomeDetailModal(pi);
      } else {
        const pe = Repo.state.programmed_expenses.find(x => x.id === id);
        if (pe) showProgrammedExpenseDetailModal(pe);
      }
    });
  });

  document.querySelectorAll('[data-open-movement]').forEach(el => {
    activateCard(el, () => {
      const mv = Repo.state.movements.find(x => x.id === el.dataset.openMovement);
      if (mv) showMovementDetailModal(mv);
    });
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
    b.onclick = () => { UIState.viewingQuincenaId = b.dataset.viewQ; UIState.route = 'inicio'; render(); };
  });
  document.querySelectorAll('[data-unlock-q]').forEach(b => {
    b.onclick = () => {
      const q = getQuincena(b.dataset.unlockQ);
      showConfirmModal(
        `Desbloquear "${q.name}"`,
        'Esto puede afectar quincenas posteriores. Al volver a cerrar se recalcularán los sobrantes.',
        () => { unlockQuincena(q.id); UIState.route = 'inicio'; toast('Quincena desbloqueada', 'success'); render(); },
        'Desbloquear',
        'btn-warning'
      );
    };
  });
}

export function render() {
  renderHeaderAndNav();
  const app = document.getElementById('app');
  if (UIState.route === 'inicio' || UIState.route === 'quincena') app.innerHTML = renderQuincenaView();
  else if (UIState.route === 'cuentas') app.innerHTML = renderCuentasView();
  else if (UIState.route === 'programados') app.innerHTML = renderProgramadosView();
  else if (UIState.route === 'movimientos') app.innerHTML = renderMovimientosView();
  else if (UIState.route === 'cuenta') app.innerHTML = renderCuentaView();
  else if (UIState.route === 'plantillas') app.innerHTML = renderPlantillasView();
  else if (UIState.route === 'historial') app.innerHTML = renderHistorialView();
  else if (UIState.route === 'config') app.innerHTML = renderConfigView();
  bindEvents();
}
