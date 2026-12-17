// Follow the OS light/dark setting before first paint (no flash). A file, not inline, so the CSP can forbid inline scripts.
(() => {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const apply = () => document.documentElement.classList.toggle("dark", mq.matches);
  apply();
  mq.addEventListener("change", apply);
})();
