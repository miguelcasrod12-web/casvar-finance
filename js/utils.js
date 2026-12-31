export const uid = (prefix = 'id') => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

// La app presupuesta en Colombia: evita que UTC cambie el día en la noche.
const APP_TIME_ZONE = 'America/Bogota';

function getLocalDateParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const parts = {};
  formatter.formatToParts(date).forEach(({ type, value }) => {
    if (type !== 'literal') parts[type] = value;
  });
  return parts;
}

export const todayISO = () => {
  const p = getLocalDateParts();
  return `${p.year}-${p.month}-${p.day}`;
};

export const nowLocalDateTime = () => {
  const p = getLocalDateParts();
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

export const formatDateTime = (value) => {
  if (!value) return '—';
  const text = String(value);
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!match) return text;
  const [, year, month, day, hour = '00', minute = '00'] = match;
  return `${day}/${month}/${year} ${hour}:${minute}`;
};

export const formatCOP = (val) => {
  const n = Math.round(Number(val) || 0);
  const sign = n < 0 ? '-' : '';
  return `${sign}$ ${Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
};
