const PALETTE = [
  { color: '#b9a6ff', soft: 'rgba(185, 166, 255, 0.18)' },
  { color: '#5ee0c5', soft: 'rgba(94, 224, 197, 0.18)' },
  { color: '#f0a36b', soft: 'rgba(240, 163, 107, 0.18)' },
  { color: '#7eb6ff', soft: 'rgba(126, 182, 255, 0.18)' },
  { color: '#f08bb4', soft: 'rgba(240, 139, 180, 0.18)' },
  { color: '#d4c36a', soft: 'rgba(212, 195, 106, 0.18)' },
];

function svg(paths) {
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export const ACTIVITY_ICONS = [
  { id: 'book', label: 'Livro', icon: svg('<path d="M12 5.5C9.5 3.5 5.5 3.5 2 4.5v15c3.5-1 7.5-1 10 1 2.5-2 6.5-2 10-1v-15c-3.5-1-7.5-1-10 1Z"/><path d="M12 5.5v15"/>') },
  { id: 'pencil', label: 'Escrita', icon: svg('<path d="m16 3 5 5-12 12-6 1 1-6Z"/><path d="m14 5 5 5M4 15l5 5"/>') },
  { id: 'fitness', label: 'Exercício', icon: svg('<rect x="5" y="5" width="4" height="14" rx="1"/><rect x="15" y="5" width="4" height="14" rx="1"/><path d="M9 12h6M2 9v6m20-6v6"/>') },
  { id: 'code', label: 'Programação', icon: svg('<path d="m7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18"/>') },
  { id: 'study', label: 'Estudo', icon: svg('<path d="m2 9 10-5 10 5-10 5Z"/><path d="M6 11v6c4 3 8 3 12 0v-6m4-2v8"/>') },
  { id: 'work', label: 'Trabalho', icon: svg('<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12c6 4 12 4 18 0m-9 1v3"/>') },
  { id: 'music', label: 'Música', icon: svg('<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="18" cy="16" rx="3" ry="3"/>') },
  { id: 'health', label: 'Bem-estar', icon: svg('<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>') },
];
const DEFAULT_ICON = svg('<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>');

export function activityIconId(activity) {
  if (ACTIVITY_ICONS.some(option => option.id === activity?.icon)) return activity.icon;
  const name = String(activity?.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const rules = [
    ['code', /program|codig|codigo|code|desenvolv|software/],
    ['pencil', /escrit|escrev|redacao|diario/],
    ['book', /leitur|livro|ler\b/],
    ['fitness', /trein|exerc|fisic|academia|corrida|caminhad|esport|muscul|pedal|natacao/],
    ['study', /estud|aula|curso|pesquisa|aprend/],
    ['work', /trabalh|projeto/],
    ['music', /music|piano|violao|guitarra|canto/],
    ['health', /medita|saude|yoga|bem.estar/],
  ];
  return rules.find(([, pattern]) => pattern.test(name))?.[0] || null;
}

function hashId(id) {
  let h = 0;
  const s = String(id || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function activityLook(activity) {
  const h = hashId(typeof activity === 'object' ? activity?.id : activity);
  const palette = PALETTE[h % PALETTE.length];
  return {
    color: palette.color,
    soft: palette.soft,
    icon: ACTIVITY_ICONS.find(option => option.id === activityIconId(activity))?.icon || DEFAULT_ICON,
  };
}

export function lookStyle(id) {
  const look = activityLook(id);
  return `--act-color:${look.color};--act-soft:${look.soft}`;
}
