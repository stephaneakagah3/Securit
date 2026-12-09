(() => {
  let viewport = document.querySelector('meta[name="viewport"]');
  if (!viewport) {
    viewport = document.createElement('meta');
    viewport.name = 'viewport';
    document.head.prepend(viewport);
  }
  viewport.content = 'width=device-width, initial-scale=1, viewport-fit=cover';

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('responsive.css', document.baseURI).href;
  document.head.appendChild(css);

  const fit = () => {
    document.documentElement.style.setProperty('--viewport-height', `${window.innerHeight}px`);
    document.querySelectorAll('table').forEach(table => {
      if (!table.parentElement?.classList.contains('tablewrap') &&
          !table.parentElement?.classList.contains('wrap') &&
          !table.parentElement?.classList.contains('sc')) {
        table.parentElement?.classList.add('tablewrap');
      }
    });
  };

  fit();
  window.addEventListener('resize', fit, { passive: true });
})();
