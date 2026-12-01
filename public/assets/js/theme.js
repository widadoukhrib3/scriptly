(() => {
  const storageKey = 'scriptly-dark-mode';
  try { document.body.classList.toggle('theme-light', localStorage.getItem(storageKey) === 'false'); }
  catch { document.body.classList.remove('theme-light'); }
})();
