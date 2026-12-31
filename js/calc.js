import { Repo } from './store.js';
import { uid, todayISO } from './utils.js';

export const getProfileName = (id) => Repo.state.profiles.find(p => p.id === id)?.name || id || '—';
export const getAccount = (id) => Repo.state.accounts.find(a => a.id === id);
export const getQuincena = (id) => Repo.state.quincenas.find(q => q.id === id);
export const getOpenQuincena = () => Repo.state.quincenas.find(q => q.status === 'open');
export const getDraftQuincena = () => Repo.state.quincenas.find(q => q.status === 'draft');

export function getOpeningBalance(quincenaId, accountId) {
  const qa = Repo.state.quincena_accounts.find(x => x.quincena_id === quincenaId && x.account_id === accountId);
  if (qa) return Number(qa.opening_balance) || 0;
  const acc = getAccount(accountId);
  return acc ? Number(acc.initial_balance) || 0 : 0;
}

export function ensureQuincenaAccount(quincenaId, accountId, defaultOpening = null) {
  let qa = Repo.state.quincena_accounts.find(x => x.quincena_id === quincenaId && x.account_id === accountId);
  if (!qa) {
    const acc = getAccount(accountId);
    const opening = defaultOpening !== null ? defaultOpening : (acc ? Number(acc.initial_balance) || 0 : 0);
    qa = {
      id: uid('qa'),
      quincena_id: quincenaId,
      account_id: accountId,
      opening_balance: opening,
      total_income_executed: 0,
      total_expense_executed: 0,
      disponible_real: opening,
      sobrante: opening
    };
    Repo.state.quincena_accounts.push(qa);
  }
  return qa;
}

export function calcAccountSummary(quincenaId, accountId) {
  const opening = getOpeningBalance(quincenaId, accountId);
  const movements = Repo.state.movements.filter(m => m.quincena_id === quincenaId);

  const incomes = movements
    .filter(m => m.type === 'ingreso' && m.destination_account_id === accountId)
    .reduce((s, e) => s + (Number(e.amount) || 0), 0);

  const expenses = movements
    .filter(m => m.type === 'gasto' && m.source_account_id === accountId)
    .reduce((s, e) => s + (Number(e.amount) || 0), 0);

  const taxExpenses = movements
    .filter(m => m.type === 'gasto' && m.source_account_id === accountId && m.is_tax)
    .reduce((s, e) => s + (Number(e.amount) || 0), 0);

  const transfersOut = movements
    .filter(m => m.type === 'transferencia' && m.source_account_id === accountId)
    .reduce((s, t) => s + (Number(t.amount) || 0), 0);

  const transfersIn = movements
    .filter(m => m.type === 'transferencia' && m.destination_account_id === accountId)
    .reduce((s, t) => s + (Number(t.amount) || 0), 0);

  const disponible_real = opening + incomes - expenses - transfersOut + transfersIn;
  return { opening, incomes, expenses, taxExpenses, transfersOut, transfersIn, disponible_real };
}

export function calcProgrammedExpenseStatus(pe) {
  const q = getQuincena(pe.quincena_id);
  const execs = Repo.state.movements.filter(m => m.type === 'gasto' && m.programmed_expense_id === pe.id && !m.is_tax);
  const executedSum = execs.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const prog = Number(pe.programmed_amount) || 0;
  const pending = Math.max(0, prog - executedSum);

  let lifecycle = 'activo';
  if (!q || q.status === 'draft') lifecycle = 'borrador';
  else if (q.status === 'closed') lifecycle = 'cerrado';
  else lifecycle = execs.length > 0 ? 'precerrado' : 'activo';

  let execStatus = 'pendiente';
  if (executedSum === 0) execStatus = 'pendiente';
  else if (executedSum < prog) execStatus = 'parcial';
  else if (executedSum === prog) execStatus = 'completo';
  else execStatus = 'excedido';

  return { execs, executedSum, pending, lifecycle, execStatus };
}

export function calcProgrammedIncomeStatus(pi) {
  const q = getQuincena(pi.quincena_id);
  const execs = Repo.state.movements.filter(m => m.type === 'ingreso' && m.programmed_income_id === pi.id);
  const executedSum = execs.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const prog = Number(pi.programmed_amount) || 0;
  const pending = Math.max(0, prog - executedSum);

  let lifecycle = 'activo';
  if (!q || q.status === 'draft') lifecycle = 'borrador';
  else if (q.status === 'closed') lifecycle = 'cerrado';
  else lifecycle = execs.length > 0 ? 'precerrado' : 'activo';

  let execStatus = 'pendiente';
  if (executedSum === 0) execStatus = 'pendiente';
  else if (executedSum < prog) execStatus = 'parcial';
  else if (executedSum === prog) execStatus = 'completo';
  else execStatus = 'excedido';

  return { execs, executedSum, pending, lifecycle, execStatus };
}

export function calcQuincenaTotals(quincenaId) {
  const accounts = Repo.state.accounts;
  const byAccount = accounts.map(acc => ({
    account: acc,
    ...calcAccountSummary(quincenaId, acc.id)
  }));

  const byPerson = Repo.state.profiles.map(p => {
    const accs = byAccount.filter(x => x.account.owner_id === p.id);
    return {
      profile: p,
      incomes: accs.reduce((s, x) => s + x.incomes, 0),
      expenses: accs.reduce((s, x) => s + x.expenses, 0),
      disponible_real: accs.reduce((s, x) => s + x.disponible_real, 0)
    };
  });

  const globalDisponible = byAccount.reduce((s, x) => s + x.disponible_real, 0);
  const globalExpenses = byAccount.reduce((s, x) => s + x.expenses, 0);
  const globalIncomes = byAccount.reduce((s, x) => s + x.incomes, 0);

  const progExpPending = Repo.state.programmed_expenses
    .filter(pe => pe.quincena_id === quincenaId)
    .reduce((s, pe) => s + calcProgrammedExpenseStatus(pe).pending, 0);

  const progIncPending = Repo.state.programmed_incomes
    .filter(pi => pi.quincena_id === quincenaId)
    .reduce((s, pi) => s + calcProgrammedIncomeStatus(pi).pending, 0);

  const progExpSinEjecutados = Repo.state.programmed_expenses
    .filter(pe => pe.quincena_id === quincenaId)
    .filter(pe => calcProgrammedExpenseStatus(pe).execs.length === 0)
    .reduce((s, pe) => s + (Number(pe.programmed_amount) || 0), 0);

  const progIncSinEjecutados = Repo.state.programmed_incomes
    .filter(pi => pi.quincena_id === quincenaId)
    .filter(pi => calcProgrammedIncomeStatus(pi).execs.length === 0)
    .reduce((s, pi) => s + (Number(pi.programmed_amount) || 0), 0);

  // Ojo: interpreté el último signo como "-" (restar gastos programados pendientes).
  // Si querías incluir el sobrante anterior, usa:
  // const totalProyectado = globalDisponible + progIncSinEjecutados - progExpSinEjecutados;
  const totalProyectado = progIncSinEjecutados + globalIncomes - globalExpenses - progExpSinEjecutados;

  return {
    byAccount,
    byPerson,
    globalDisponible,
    globalExpenses,
    globalIncomes,
    progExpPending,
    progIncPending,
    progExpSinEjecutados,
    progIncSinEjecutados,
    totalProyectado
  };

}
export function maybeCreateTax(quincenaId, accountId, baseAmount, executedAt, responsibleId, relatedId, label) {
  const acc = getAccount(accountId);
  if (!acc || acc.is_exempt) return;
  const rate = Number(acc.tax_rate) || 0;
  const taxAmount = Math.round(baseAmount * rate);
  if (taxAmount <= 0) return;

  Repo.state.movements.push({
    id: uid('tax'),
    quincena_id: quincenaId,
    type: 'gasto',
    source_account_id: accountId,
    destination_account_id: null,
    amount: taxAmount,
    executed_at: executedAt,
    responsible_id: responsibleId,
    created_by: Repo.state.current_user_id,
    description: `4x1000 automático (${label})`,
    programmed_expense_id: null,
    programmed_income_id: null,
    photo_url: null,
    is_tax: true,
    related_movement_id: relatedId
  });
}

export function instantiateFixedExpenses(draftQuincenaId) {
  const fixedTemplates = Repo.state.expense_templates.filter(t => t.is_fixed);
  fixedTemplates.forEach(t => {
    Repo.state.programmed_expenses.push({
      id: uid('pe'),
      quincena_id: draftQuincenaId,
      template_id: t.id,
      name: t.name,
      programmed_amount: t.default_amount !== null && t.default_amount !== undefined ? Number(t.default_amount) : 0,
      default_account_id: t.default_account_id || null,
      created_by: Repo.state.current_user_id
    });
  });
}

export function suggestNextQuincenaName(currentName) {
  return `Siguiente (${currentName})`;
}

export function closeQuincena(quincenaId) {
  const q = getQuincena(quincenaId);
  if (!q || q.status !== 'open') return;

  const sobrantesByAccount = {};
  Repo.state.accounts.forEach(acc => {
    const sum = calcAccountSummary(q.id, acc.id);
    const qa = ensureQuincenaAccount(q.id, acc.id);
    qa.total_income_executed = sum.incomes;
    qa.total_expense_executed = sum.expenses;
    qa.disponible_real = sum.disponible_real;
    qa.sobrante = sum.disponible_real;
    sobrantesByAccount[acc.id] = sum.disponible_real;
  });

  q.status = 'closed';
  q.closed_at = new Date().toISOString();

  let nextOpen = getDraftQuincena();
  if (nextOpen) {
    nextOpen.status = 'open';
  } else {
    nextOpen = {
      id: uid('q'),
      name: suggestNextQuincenaName(q.name),
      status: 'open',
      start_date: '',
      end_date: '',
      created_at: new Date().toISOString(),
      closed_at: null
    };
    Repo.state.quincenas.push(nextOpen);
  }

  Repo.state.accounts.forEach(acc => {
    const qaNext = ensureQuincenaAccount(nextOpen.id, acc.id, sobrantesByAccount[acc.id]);
    qaNext.opening_balance = sobrantesByAccount[acc.id];
  });

  if (!getDraftQuincena()) {
    const newDraft = {
      id: uid('q'),
      name: `Borrador tras ${nextOpen.name}`,
      status: 'draft',
      start_date: '',
      end_date: '',
      created_at: new Date().toISOString(),
      closed_at: null
    };
    Repo.state.quincenas.push(newDraft);
    instantiateFixedExpenses(newDraft.id);
  }

  Repo.save();
}

export function unlockQuincena(quincenaId) {
  const q = getQuincena(quincenaId);
  if (!q || q.status !== 'closed') return;
  const currentOpen = getOpenQuincena();
  if (currentOpen && currentOpen.id !== q.id) {
    currentOpen.status = 'draft';
  }
  q.status = 'open';
  q.closed_at = null;
  Repo.save();
}
