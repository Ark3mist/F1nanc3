// Day / night. A classic script in <head>, so the page never flashes the wrong
// colours. The choice is kept outside the vault because the lock screen needs
// it. It is the only thing this app stores unencrypted besides its own files.
(() => {
  const KEY = 'safevault-theme';
  const device = matchMedia('(prefers-color-scheme: light)');
  const read = () => { try { return localStorage.getItem(KEY) ?? 'night'; } catch { return 'night'; } };
  const apply = () => {
    const choice = read();
    const light = choice === 'day' || (choice === 'auto' && device.matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#ffffff' : '#121a22');
  };
  globalThis.appTheme = {
    get: read,
    set(choice) { try { localStorage.setItem(KEY, choice); } catch { /* private mode: lasts until reload */ } apply(); },
  };
  device.addEventListener('change', apply);
  addEventListener('storage', (e) => { if (e.key === KEY) apply(); });
  apply();
})();
