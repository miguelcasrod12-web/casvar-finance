import { createEmptyState } from './store.js';
import { uid } from './utils.js';

/**
 * =========================================================================
 * MÓDULO 2: SEED / DATOS DEMO
 * =========================================================================
 */
export function buildDemoState() {
  const s = createEmptyState();
  const now = new Date().toISOString();

  s.accounts = [
    { id: 'acc_eli_ban', name: 'Bancolombia Eli', owner_id: 'eli', is_exempt: true, tax_rate: 0.004, initial_balance: 1500000, created_at: now },
    { id: 'acc_eli_nu', name: 'Nu Eli', owner_id: 'eli', is_exempt: false, tax_rate: 0.004, initial_balance: 800000, created_at: now },
    { id: 'acc_mig_ban', name: 'Bancolombia Miguel', owner_id: 'miguel', is_exempt: true, tax_rate: 0.004, initial_balance: 2200000, created_at: now },
    { id: 'acc_mig_neq', name: 'Nequi Miguel', owner_id: 'miguel', is_exempt: false, tax_rate: 0.004, initial_balance: 450000, created_at: now }
  ];

  s.expense_templates = [
    { id: 'tpl_arr', name: 'Arriendo', is_fixed: true, default_amount: 1600000, default_account_id: 'acc_mig_ban', created_by: 'miguel' },
    { id: 'tpl_int', name: 'Internet', is_fixed: true, default_amount: 95000, default_account_id: 'acc_eli_ban', created_by: 'eli' },
    { id: 'tpl_mer', name: 'Mercado', is_fixed: true, default_amount: 600000, default_account_id: 'acc_eli_ban', created_by: 'eli' },
    { id: 'tpl_ser', name: 'Servicios públicos', is_fixed: true, default_amount: null, default_account_id: 'acc_mig_ban', created_by: 'miguel' },
    { id: 'tpl_sal', name: 'Salidas / Restaurantes', is_fixed: false, default_amount: null, default_account_id: null, created_by: 'eli' },
    { id: 'tpl_tra', name: 'Transporte', is_fixed: false, default_amount: null, default_account_id: 'acc_mig_neq', created_by: 'miguel' }
  ];

  s.quincenas = [
    { id: 'q_open', name: '2Q Dic 2026', status: 'open', start_date: '2026-12-16', end_date: '2026-12-31', created_at: now, closed_at: null },
    { id: 'q_draft', name: '1Q Ene 2027', status: 'draft', start_date: '2027-01-01', end_date: '2027-01-15', created_at: now, closed_at: null }
  ];

  s.quincena_accounts = s.accounts.map(a => ({
    id: uid('qa'),
    quincena_id: 'q_open',
    account_id: a.id,
    opening_balance: a.initial_balance,
    total_income_executed: 0,
    total_expense_executed: 0,
    disponible_real: a.initial_balance,
    sobrante: 0
  }));

  s.programmed_incomes = [
    { id: 'pi_eli', quincena_id: 'q_open', name: 'Salario Eli', programmed_amount: 2400000, created_by: 'eli' },
    { id: 'pi_mig', quincena_id: 'q_open', name: 'Salario Miguel', programmed_amount: 2800000, created_by: 'miguel' }
  ];

  s.programmed_expenses = [
    { id: 'pe_arr', quincena_id: 'q_open', template_id: 'tpl_arr', name: 'Arriendo', programmed_amount: 1600000, default_account_id: 'acc_mig_ban', created_by: 'miguel' },
    { id: 'pe_int', quincena_id: 'q_open', template_id: 'tpl_int', name: 'Internet', programmed_amount: 95000, default_account_id: 'acc_eli_ban', created_by: 'eli' },
    { id: 'pe_mer', quincena_id: 'q_open', template_id: 'tpl_mer', name: 'Mercado', programmed_amount: 600000, default_account_id: 'acc_eli_ban', created_by: 'eli' },
    { id: 'pe_ser', quincena_id: 'q_open', template_id: 'tpl_ser', name: 'Servicios públicos', programmed_amount: 220000, default_account_id: 'acc_mig_ban', created_by: 'miguel' }
  ];

  s.expense_templates.filter(t => t.is_fixed).forEach(t => {
    s.programmed_expenses.push({
      id: uid('pe'),
      quincena_id: 'q_draft',
      template_id: t.id,
      name: t.name,
      programmed_amount: t.default_amount ?? 0,
      default_account_id: t.default_account_id,
      created_by: 'eli'
    });
  });

  s.movements = [
    {
      id: 'ei_1', quincena_id: 'q_open', type: 'ingreso',
      source_account_id: null, destination_account_id: 'acc_eli_ban',
      amount: 2400000, executed_at: '2026-12-16T08:00', responsible_id: 'eli', created_by: 'eli',
      description: 'Pago nómina', programmed_expense_id: null, programmed_income_id: 'pi_eli',
      photo_url: null, is_tax: false, related_movement_id: null
    },
    {
      id: 'ee_1', quincena_id: 'q_open', type: 'gasto',
      source_account_id: 'acc_eli_ban', destination_account_id: null,
      amount: 320000, executed_at: '2026-12-18T10:30', responsible_id: 'miguel', created_by: 'eli',
      description: 'Compra D1 y Fruver', programmed_expense_id: 'pe_mer', programmed_income_id: null,
      photo_url: null, is_tax: false, related_movement_id: null
    },
    {
      id: 'ee_2', quincena_id: 'q_open', type: 'gasto',
      source_account_id: 'acc_eli_nu', destination_account_id: null,
      amount: 85000, executed_at: '2026-12-20T19:15', responsible_id: 'eli', created_by: 'eli',
      description: 'Cena esporádica', programmed_expense_id: null, programmed_income_id: null,
      photo_url: null, is_tax: false, related_movement_id: null
    },
    {
      id: 'ee_2_tax', quincena_id: 'q_open', type: 'gasto',
      source_account_id: 'acc_eli_nu', destination_account_id: null,
      amount: Math.round(85000 * 0.004), executed_at: '2026-12-20T19:15', responsible_id: 'eli', created_by: 'eli',
      description: '4x1000 automático', programmed_expense_id: null, programmed_income_id: null,
      photo_url: null, is_tax: true, related_movement_id: 'ee_2'
    },
    {
      id: 'tr_1', quincena_id: 'q_open', type: 'transferencia',
      source_account_id: 'acc_mig_neq', destination_account_id: 'acc_eli_ban',
      amount: 100000, executed_at: '2026-12-21T11:45', responsible_id: 'miguel', created_by: 'miguel',
      description: 'Aporte mercado', programmed_expense_id: null, programmed_income_id: null,
      photo_url: null, is_tax: false, related_movement_id: null
    },
    {
      id: 'tr_1_tax', quincena_id: 'q_open', type: 'gasto',
      source_account_id: 'acc_mig_neq', destination_account_id: null,
      amount: Math.round(100000 * 0.004), executed_at: '2026-12-21T11:45', responsible_id: 'miguel', created_by: 'miguel',
      description: '4x1000 por transferencia', programmed_expense_id: null, programmed_income_id: null,
      photo_url: null, is_tax: true, related_movement_id: 'tr_1'
    }
  ];

  return s;
}
