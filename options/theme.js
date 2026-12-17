// Applies the saved theme ("light", "dark", or none = follow the system) before the page paints.
(() => {
  const t = localStorage.getItem('songRankerTheme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
})();
