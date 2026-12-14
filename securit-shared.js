(() => {
  'use strict';

  const BACKUP_FORMAT = 'securit-backup-v1';
  const PROJECT_FORMAT = 'securit-project-v1';
  const PROJECTS_KEY = 'securit-shared-projects-v1';
  let adapter = null;

  function readSharedProjects() {
    try {
      const value = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]');
      if (!Array.isArray(value)) throw new TypeError('Format invalide');
      return value;
    } catch (error) {
      throw new Error('Les configurations partagées sont illisibles.', { cause: error });
    }
  }

  function download(name, content) {
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function mount() {
    if (document.getElementById('securit-data-tools')) return;

    const style = document.createElement('style');
    style.textContent = `
      #securit-data-tools{position:fixed;right:14px;bottom:14px;z-index:10000;font:14px/1.4 system-ui,sans-serif;color:#102b32}
      #securit-data-tools summary{cursor:pointer;padding:9px 13px;border:1px solid #b9d1ce;border-radius:10px;background:#fff;box-shadow:0 4px 18px #102b3230;font-weight:750}
      #securit-data-tools .securit-tools-panel{display:grid;gap:8px;width:min(280px,calc(100vw - 28px));margin-bottom:8px;padding:12px;border:1px solid #dce7e5;border-radius:12px;background:#fff;box-shadow:0 8px 26px #102b3230}
      #securit-data-tools button{min-height:40px;padding:8px 10px;border:1px solid #cbd9d7;border-radius:8px;background:#fff;color:#102b32;font:inherit;font-weight:650;cursor:pointer;text-align:left}
      #securit-data-tools button:hover{border-color:#087f82;color:#066568}
      #securit-data-tools .securit-hint{margin:0;color:#587078;font-size:12px}
      @media print{#securit-data-tools{display:none!important}}
    `;
    document.head.append(style);

    const details = document.createElement('details');
    details.id = 'securit-data-tools';
    details.innerHTML = `
      <summary>SECURIT · Données</summary>
      <div class="securit-tools-panel">
        <button type="button" data-action="export">Exporter toutes les données JSON</button>
        <button type="button" data-action="import">Importer une sauvegarde JSON</button>
        <button type="button" data-action="transfer" hidden>Transférer au suivi de projets</button>
        <input type="file" accept=".json,application/json" hidden>
        <p class="securit-hint">Sauvegarde locale de ce navigateur. L’import ajoute ou remplace les clés contenues dans le fichier.</p>
        <p class="securit-hint" role="status" aria-live="polite"></p>
      </div>`;
    document.body.append(details);

    const file = details.querySelector('input[type="file"]');
    const status = details.querySelector('[role="status"]');
    details.addEventListener('click', async event => {
      const button = event.target.closest('button[data-action]');
      if (!button) return;
      if (button.dataset.action === 'export') {
        const storage = {};
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key !== null && key !== 'securit-sync-session-v1' && !key.endsWith('-auth-token')) storage[key] = localStorage.getItem(key);
        }
        download('securit-sauvegarde-complete.json', JSON.stringify({
          format: BACKUP_FORMAT,
          exportedAt: new Date().toISOString(),
          storage
        }, null, 2));
        status.textContent = 'Sauvegarde complète téléchargée.';
      } else if (button.dataset.action === 'import') {
        file.click();
      } else if (button.dataset.action === 'transfer' && adapter) {
        try {
          const draft = adapter();
          if (!draft || typeof draft.project !== 'string' || !Array.isArray(draft.glazing) ||
              !draft.glazing.every(glass => glass && typeof glass.mark === 'string' &&
                Number.isFinite(Number(glass.width)) && Number(glass.width) > 0 &&
                Number.isFinite(Number(glass.height)) && Number(glass.height) > 0 &&
                Number.isFinite(Number(glass.quantity ?? 1)) && Number(glass.quantity ?? 1) > 0)) {
            throw new Error('La configuration ne respecte pas le schéma SECURIT.');
          }
          const project = {
            format: PROJECT_FORMAT,
            schemaVersion: 1,
            id: draft.id || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
            project: draft.project,
            client: draft.client || '',
            repere: draft.repere || draft.reference || '',
            reference: draft.reference || draft.repere || '',
            application: draft.application || 'Vitrage',
            dimensions: draft.dimensions || {},
            glazing: draft.glazing,
            finish: draft.finish || '',
            hardware: Array.isArray(draft.hardware) ? draft.hardware : [],
            cutouts: Array.isArray(draft.cutouts) ? draft.cutouts : [],
            checklist: Array.isArray(draft.checklist) ? draft.checklist : [],
            surfaceM2: Number(draft.surfaceM2) || 0,
            status: draft.status || 'Relevé préparatoire — à valider sur plan de fabrication',
            source: draft.source || location.pathname,
            updatedAt: new Date().toISOString()
          };
          const projects = readSharedProjects();
          const index = projects.findIndex(item => item.id === project.id);
          if (index >= 0) projects[index] = project;
          else projects.unshift(project);
          localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
          location.href = `suivi-projets.html?configuration=${encodeURIComponent(project.id)}`;
        } catch (error) {
          status.textContent = error.message || 'Transfert impossible.';
        }
      }
    });

    file.addEventListener('change', async () => {
      const selected = file.files?.[0];
      file.value = '';
      if (!selected) return;
      let previous = {};
      try {
        const backup = JSON.parse(await selected.text());
        if (backup?.format !== BACKUP_FORMAT || !backup.storage || typeof backup.storage !== 'object' || Array.isArray(backup.storage)) {
          throw new Error('Fichier invalide : sélectionnez une sauvegarde complète SECURIT.');
        }
        const entries = Object.entries(backup.storage);
        if (entries.some(([key, value]) => !key || key === 'securit-sync-session-v1' || key.endsWith('-auth-token') || typeof value !== 'string')) {
          throw new Error('La sauvegarde contient des données invalides.');
        }
        if (!confirm(`Importer ${entries.length} élément(s) de la sauvegarde ? Les autres données actuelles seront conservées.`)) return;
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key !== null) previous[key] = localStorage.getItem(key);
        }
        try {
          entries.forEach(([key, value]) => localStorage.setItem(key, value));
        } catch (error) {
          localStorage.clear();
          Object.entries(previous).forEach(([key, value]) => localStorage.setItem(key, value));
          throw new Error('Import annulé : espace local insuffisant; les données précédentes ont été restaurées.', { cause: error });
        }
        status.textContent = 'Import réussi. Rechargez la page pour actualiser les données affichées.';
      } catch (error) {
        alert(error.message || 'Import de sauvegarde impossible.');
      }
    });

    const transfer = details.querySelector('[data-action="transfer"]');
    if (adapter) transfer.hidden = false;
  }

  window.SecuritData = Object.freeze({
    schemaVersion: 1,
    projectsKey: PROJECTS_KEY,
    readProjects: readSharedProjects,
    registerAdapter(getProject) {
      if (typeof getProject !== 'function') throw new TypeError('L’adaptateur doit être une fonction.');
      adapter = getProject;
      mount();
      const button = document.querySelector('#securit-data-tools [data-action="transfer"]');
      if (button) button.hidden = false;
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
