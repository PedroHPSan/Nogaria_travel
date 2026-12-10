// Aplica o tema salvo antes da primeira pintura, para não piscar o tema escuro.
// Arquivo externo (e não <script> inline no index.html) porque a CSP do
// vercel.json é `script-src 'self'` e bloqueia script inline (#134).
// A chave tem de ser igual a THEME_STORAGE_KEY em src/context/ThemeContext.tsx.
(function () {
  try {
    const KEY = 'ANTIGRAVITY_TRAVEL_PLATFORM_V1_theme';
    const stored = localStorage.getItem(KEY);
    const prefersLight =
      window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    const theme = stored === 'light' || stored === 'dark' ? stored : prefersLight ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
  } catch {
    document.documentElement.dataset.theme = 'dark';
  }
})();
