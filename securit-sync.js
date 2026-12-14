(() => {
  'use strict';

  const config = window.SECURIT_SUPABASE || {};
  const SESSION_KEY = 'securit-sync-session-v1';
  const QUEUE_KEY = 'securit-pending-sync-v1';
  const BASE_KEY = 'securit-sync-base-v1';
  const PROJECTS_KEY = 'securit-projects-v1';
  const QUOTE_KEY = 'securit-quotes-v1';
  const QUOTE_FIELDS = ['glassRate', 'hardwareCost', 'otherCost', 'margin', 'discount', 'leadTime', 'conditions', 'quote', 'pricing'];
  let syncTimer;
  let syncInProgress = false;

  const configured = () => /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(config.url || '') && Boolean(config.anonKey);
  const readJson = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)); }
    catch (error) { throw new Error(`Données locales invalides (${key}).`, { cause: error }); }
  };
  const writeJson = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  const readSession = () => readJson(SESSION_KEY, null);
  const queue = () => readJson(QUEUE_KEY, []);
  const bases = () => readJson(BASE_KEY, {});
  const authHeaders = token => ({
    apikey: config.anonKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  });

  async function responseJson(response) {
    const body = await response.text();
    let data = null;
    if (body) {
      try { data = JSON.parse(body); }
      catch { throw new Error('Réponse inattendue du service Supabase.'); }
    }
    if (!response.ok) throw new Error(data?.msg || data?.message || data?.hint || data?.error_description || `Erreur Supabase (${response.status}).`);
    return data;
  }

  async function authRequest(path, body) {
    if (!configured()) throw new Error('Configurez URL et clé anon Supabase dans securit-config.js.');
    return responseJson(await fetch(`${config.url}/auth/v1/${path}`, {
      method: 'POST',
      headers: { apikey: config.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }));
  }

  async function signIn(email, password) {
    const session = await authRequest('token?grant_type=password', { email, password });
    writeJson(SESSION_KEY, session);
    dispatchEvent(new CustomEvent('securit-auth-change'));
    return session;
  }

  async function signUp(email, password) {
    const result = await authRequest('signup', { email, password });
    if (result.access_token) writeJson(SESSION_KEY, result);
    dispatchEvent(new CustomEvent('securit-auth-change'));
    return result;
  }

  async function refreshSession(session) {
    if (!session?.refresh_token) throw new Error('Session expirée. Reconnectez-vous.');
    const renewed = await authRequest('token?grant_type=refresh_token', { refresh_token: session.refresh_token });
    writeJson(SESSION_KEY, renewed);
    return renewed;
  }

  async function currentSession() {
    let session = readSession();
    if (!session?.access_token || !session.user?.id) return null;
    if (session.expires_at && session.expires_at * 1000 < Date.now() + 30000) session = await refreshSession(session);
    return session;
  }

  async function api(path, options = {}, retry = true) {
    const session = await currentSession();
    if (!session) throw new Error('Connectez-vous pour synchroniser les dossiers.');
    const response = await fetch(`${config.url}/rest/v1/${path}`, {
      ...options,
      headers: { ...authHeaders(session.access_token), ...(options.headers || {}) }
    });
    if (response.status === 401 && retry) {
      await refreshSession(session);
      return api(path, options, false);
    }
    return responseJson(response);
  }

  async function profile() {
    const session = await currentSession();
    if (!session) return null;
    const rows = await api(`profiles?select=user_id,organization_id,role&user_id=eq.${encodeURIComponent(session.user.id)}&limit=1`);
    return rows?.[0] || null;
  }

  function removeQuoteFields(project) {
    const technical = { ...project };
    const quote = {};
    QUOTE_FIELDS.forEach(key => {
      if (Object.hasOwn(technical, key)) {
        quote[key] = technical[key];
        delete technical[key];
      }
    });
    return { technical, quote };
  }

  function enqueue(kind, record) {
    if (!record || typeof record.id !== 'string' || !record.id) throw new TypeError('Dossier sans identifiant valide.');
    const items = queue();
    const { technical, quote } = kind === 'project' ? removeQuoteFields(record) : { technical: record, quote: null };
    const next = {
      kind,
      id: record.id,
      payload: kind === 'project' ? technical : record,
      quote: kind === 'project' ? quote : null,
      baseUpdatedAt: bases()[`${kind}:${record.id}`] || record.baseUpdatedAt || null,
      updatedAt: new Date().toISOString()
    };
    const index = items.findIndex(item => item.kind === kind && item.id === record.id);
    if (index >= 0) items[index] = { ...items[index], ...next };
    else items.push(next);
    writeJson(QUEUE_KEY, items);
    updateStatus();
    scheduleSync();
  }

  function enqueueProject(project) {
    const { quote } = removeQuoteFields(project);
    if (Object.keys(quote).length) {
      const quotes = readJson(QUOTE_KEY, []);
      const index = quotes.findIndex(item => item.id === project.id);
      const record = { ...quote, id: project.id, dossier_id: project.id };
      if (index < 0) quotes.push(record);
      else quotes[index] = record;
      writeJson(QUOTE_KEY, quotes);
    }
    enqueue('project', project);
  }
  function enqueueQuote(quote) {
    const quotes = readJson(QUOTE_KEY, []);
    const index = quotes.findIndex(item => item.id === quote.id);
    if (index < 0) quotes.push(quote);
    else quotes[index] = quote;
    writeJson(QUOTE_KEY, quotes);
    enqueue('quote', quote);
  }

  function updateStatus(message) {
    const el = document.getElementById('securit-sync-status');
    if (!el) return;
    const waiting = queue().length;
    el.textContent = message || (configured() ? waiting ? `${waiting} modification(s) en attente` : 'Synchronisation prête' : 'Cloud non configuré · mode local');
  }

  function scheduleSync() {
    clearTimeout(syncTimer);
    if (!navigator.onLine || !configured() || !readSession()) return;
    syncTimer = setTimeout(() => syncNow().catch(error => updateStatus(`Échec de synchronisation : ${error.message}`)), 1200);
  }

  function upsertQueueItem(item, changes) {
    const items = queue();
    const index = items.findIndex(entry => entry.kind === item.kind && entry.id === item.id);
    if (index < 0) return;
    items[index] = { ...items[index], ...changes };
    writeJson(QUEUE_KEY, items);
  }

  function removeQueueItem(item) {
    writeJson(QUEUE_KEY, queue().filter(entry => !(entry.kind === item.kind && entry.id === item.id)));
  }

  function conflictChoice(item) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'securit-conflict';
      dialog.innerHTML = `<form method="dialog"><h2>Conflit de synchronisation</h2><p>« ${escapeHtml(item.payload?.name || item.payload?.project || item.id)} » a été modifié dans le cloud depuis votre dernière synchronisation.</p><div><button value="local">Garder ma version</button><button value="remote">Charger la version distante</button><button value="copy">Dupliquer en copie</button></div></form>`;
      dialog.addEventListener('close', () => { const choice = dialog.returnValue || 'remote'; dialog.remove(); resolve(choice); }, { once: true });
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  function endpoint(item) {
    return item.kind === 'quote' ? 'dossier_quotes' : 'dossiers';
  }

  async function remoteById(item) {
    const rows = await api(`${endpoint(item)}?select=*&id=eq.${encodeURIComponent(item.id)}&limit=1`);
    return rows?.[0] || null;
  }

  function projectQuotePayload(item) {
    return item.kind === 'quote' ? item.payload : item.quote;
  }

  async function writeRemote(item, remote, session, orgId) {
    const table = endpoint(item);
    const isQuote = item.kind === 'quote';
    const payload = {
      id: item.id,
      organization_id: orgId,
      payload_json: item.payload,
      ...(isQuote ? { dossier_id: item.payload.dossier_id || null } : {
        owner_id: session.user.id,
        status: item.payload.status || 'Brouillon'
      })
    };
    let path = table;
    let method = 'POST';
    if (remote) {
      delete payload.id;
      delete payload.organization_id;
      if (isQuote) delete payload.dossier_id;
      else delete payload.owner_id;
      path += `?id=eq.${encodeURIComponent(item.id)}&updated_at=eq.${encodeURIComponent(remote.updated_at)}`;
      method = 'PATCH';
    }
    const rows = await api(path, {
      method,
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(payload)
    });
    return rows?.[0] || null;
  }

  async function applyRemoteProject(row, item) {
    const localProjects = readJson(PROJECTS_KEY, []);
    const remoteProject = { ...row.payload_json, id: row.id, updatedAt: row.updated_at, baseUpdatedAt: row.updated_at };
    const index = localProjects.findIndex(project => project.id === row.id);
    if (index < 0) localProjects.push(remoteProject);
    else localProjects[index] = remoteProject;
    writeJson(PROJECTS_KEY, localProjects);
    const localQuotes = readJson(QUOTE_KEY, []);
    const merged = { ...remoteProject, ...(localQuotes.find(quote => quote.id === row.id) || {}) };
    const projectQuote = item ? item.quote : null;
    if (projectQuote) Object.assign(merged, projectQuote);
    if (index >= 0) localProjects[index] = merged;
    else localProjects[localProjects.length - 1] = merged;
    writeJson(PROJECTS_KEY, localProjects);
  }

  async function loadRemote(profileInfo) {
    const rows = await api('dossiers?select=id,payload_json,status,updated_at,owner_id&order=updated_at.desc');
    const localProjects = readJson(PROJECTS_KEY, []);
    const baseMap = bases();
    const pending = new Set(queue().filter(item => item.kind === 'project').map(item => item.id));
    const quotes = profileInfo.role === 'devis' || profileInfo.role === 'admin'
      ? await api('dossier_quotes?select=id,dossier_id,payload_json,updated_at')
      : [];
    if (quotes.length) {
      const localQuotes = readJson(QUOTE_KEY, []);
      for (const row of quotes) {
        const index = localQuotes.findIndex(quote => quote.id === row.id);
        const remoteQuote = { ...row.payload_json, id: row.id, dossier_id: row.dossier_id, updatedAt: row.updated_at, baseUpdatedAt: row.updated_at };
        if (index < 0) localQuotes.push(remoteQuote);
        else if (!queue().some(item => item.kind === 'quote' && item.id === row.id)) localQuotes[index] = remoteQuote;
        baseMap[`quote:${row.id}`] = row.updated_at;
      }
      writeJson(QUOTE_KEY, localQuotes);
    }
    for (const row of rows || []) {
      if (pending.has(row.id)) continue;
      const index = localProjects.findIndex(project => project.id === row.id);
      const local = localProjects[index];
      if (local?.updatedAt && Date.parse(local.updatedAt) > Date.parse(row.updated_at)) continue;
      const quoteRow = quotes.find(quote => quote.dossier_id === row.id);
      const project = { ...row.payload_json, id: row.id, status: row.status, updatedAt: row.updated_at, baseUpdatedAt: row.updated_at };
      if (quoteRow?.payload_json && (profileInfo.role === 'devis' || profileInfo.role === 'admin')) Object.assign(project, quoteRow.payload_json);
      if (index < 0) localProjects.push(project);
      else localProjects[index] = project;
      baseMap[`project:${row.id}`] = row.updated_at;
    }
    writeJson(PROJECTS_KEY, localProjects);
    writeJson(BASE_KEY, baseMap);
  }

  async function syncNow() {
    if (syncInProgress) return;
    if (!configured()) throw new Error('Configurez URL et clé anon Supabase dans securit-config.js.');
    if (!navigator.onLine) { updateStatus('Hors ligne · modifications conservées localement'); return; }
    syncInProgress = true;
    updateStatus('Synchronisation en cours…');
    try {
      const session = await currentSession();
      if (!session) throw new Error('Connectez-vous pour synchroniser les dossiers.');
      const profileInfo = await profile();
      if (!profileInfo) throw new Error('Aucun profil SECURIT associé : demandez à un administrateur de vous affecter à une organisation.');
      const canQuote = profileInfo.role === 'devis' || profileInfo.role === 'admin';
      for (const item of queue()) {
        if (item.kind === 'quote' && !canQuote) continue;
        const remote = await remoteById(item);
        const base = bases()[`${item.kind}:${item.id}`] || item.baseUpdatedAt;
        if (remote && (!base || Date.parse(remote.updated_at) > Date.parse(base))) {
          const choice = await conflictChoice(item);
          if (choice === 'remote') {
            if (item.kind === 'project') await applyRemoteProject(remote, null);
            else {
              const quotes = readJson(QUOTE_KEY, []);
              const index = quotes.findIndex(quote => quote.id === item.id);
              const incoming = { ...remote.payload_json, id: item.id, baseUpdatedAt: remote.updated_at };
              if (index < 0) quotes.push(incoming); else quotes[index] = incoming;
              writeJson(QUOTE_KEY, quotes);
            }
            const baseMap = bases();
            baseMap[`${item.kind}:${item.id}`] = remote.updated_at;
            writeJson(BASE_KEY, baseMap);
            removeQueueItem(item);
            continue;
          }
          if (choice === 'copy') {
            const copy = { ...item, id: `${item.id}-copie-${Date.now()}`, baseUpdatedAt: null };
            if (copy.kind === 'project') copy.payload = { ...copy.payload, id: copy.id, name: `${copy.payload.name || 'Projet'} (copie)` };
            else copy.payload = { ...copy.payload, id: copy.id };
            removeQueueItem(item);
            enqueue(copy.kind, copy.payload);
            if (copy.kind === 'project') {
              if (canQuote && item.quote && Object.keys(item.quote).length) {
                enqueue('quote', { ...item.quote, id: copy.id, dossier_id: copy.id });
              }
              const localProjects = readJson(PROJECTS_KEY, []);
              localProjects.push(copy.payload);
              writeJson(PROJECTS_KEY, localProjects);
            } else {
              const localQuotes = readJson(QUOTE_KEY, []);
              localQuotes.push(copy.payload);
              writeJson(QUOTE_KEY, localQuotes);
            }
            continue;
          }
          upsertQueueItem(item, { baseUpdatedAt: remote.updated_at });
        }
        const latest = remote && (!base || Date.parse(remote.updated_at) > Date.parse(base)) ? remote : await remoteById(item);
        const written = await writeRemote(item, latest, session, profileInfo.organization_id);
        if (!written) throw new Error(`Écriture concurrente détectée pour ${item.id}; relancez la synchronisation.`);
        const baseMap = bases();
        baseMap[`${item.kind}:${item.id}`] = written.updated_at;
        writeJson(BASE_KEY, baseMap);
        if (item.kind === 'project') {
          await applyRemoteProject(written, item);
          const quote = projectQuotePayload(item);
          if (canQuote && quote && Object.keys(quote).length) {
            enqueue('quote', { ...quote, id: item.id, dossier_id: item.id });
          }
        }
        removeQueueItem(item);
      }
      await loadRemote(profileInfo);
      const remaining = queue();
      if (remaining.length && (canQuote || remaining.some(item => item.kind === 'project'))) scheduleSync();
      updateStatus('Synchronisation terminée');
      dispatchEvent(new CustomEvent('securit-sync-complete'));
    } finally {
      syncInProgress = false;
      updateStatus();
    }
  }

  function mountToolbar() {
    if (!document.body || document.getElementById('securit-sync-tools')) return;
    const style = document.createElement('style');
    style.textContent = `
      #securit-sync-tools{position:fixed;left:14px;bottom:14px;z-index:9998;display:flex;align-items:center;gap:8px;max-width:calc(100vw - 28px);padding:8px 10px;border:1px solid #cbd9d7;border-radius:10px;background:#fff;box-shadow:0 4px 18px #102b3230;font:13px/1.35 system-ui,sans-serif;color:#102b32}
      #securit-sync-tools button{min-height:36px;padding:6px 10px;border:1px solid #b9d1ce;border-radius:7px;background:#f7fbfa;color:#102b32;font:inherit;font-weight:700;cursor:pointer}
      #securit-sync-status{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:min(42vw,360px)}
      .securit-conflict{width:min(560px,calc(100vw - 28px));border:0;border-radius:14px;padding:24px;color:#102b32;box-shadow:0 12px 40px #102b3240}
      .securit-conflict::backdrop{background:#102b3270}
      .securit-conflict h2{margin-top:0}
      .securit-conflict form>div{display:grid;gap:8px}
      .securit-conflict button{min-height:44px;padding:8px 12px;border:1px solid #cbd9d7;border-radius:8px;background:#fff;font:inherit;font-weight:700;cursor:pointer}
      .securit-conflict button:hover{border-color:#087f82;color:#066568}
      @media(max-width:600px){#securit-sync-tools{left:8px;bottom:8px;right:8px;justify-content:space-between}#securit-sync-status{max-width:42vw}}
      @media print{#securit-sync-tools,.securit-conflict{display:none!important}}
    `;
    document.head.append(style);
    const bar = document.createElement('div');
    bar.id = 'securit-sync-tools';
    bar.innerHTML = `<a href="login.html" aria-label="Connexion SECURIT">Connexion</a><button type="button" id="securit-sync-button">Synchroniser</button><button type="button" id="securit-signout-button">Déconnexion</button><span id="securit-sync-status" role="status" aria-live="polite"></span>`;
    document.body.append(bar);
    document.getElementById('securit-sync-button').addEventListener('click', () => syncNow().catch(error => updateStatus(`Échec : ${error.message}`)));
    document.getElementById('securit-signout-button').addEventListener('click', signOut);
    updateStatus();
    updateAuthControls();
  }

  async function updateAuthControls() {
    const bar = document.getElementById('securit-sync-tools');
    if (!bar) return;
    const session = readSession();
    bar.querySelector('a').hidden = Boolean(session?.access_token);
    bar.querySelector('#securit-signout-button').hidden = !session?.access_token;
    if (!configured()) {
      bar.querySelector('a').hidden = true;
      return;
    }
    if (session?.access_token && navigator.onLine) {
      try {
        const profileInfo = await profile();
        const identity = profileInfo ? `${session.user.email} · ${profileInfo.role}` : session.user.email;
        bar.querySelector('#securit-sync-status').textContent = identity;
        const role = profileInfo?.role || null;
        dispatchEvent(new CustomEvent('securit-role-change', { detail: { role, authenticated: true } }));
        const restricted = location.pathname.endsWith('/gestion-devis.html') && !['devis', 'admin'].includes(role);
        document.getElementById('securit-role-lock')?.remove();
        if (restricted) {
          const lock = document.createElement('div');
          lock.id = 'securit-role-lock';
          lock.style.cssText = 'position:fixed;inset:0;z-index:10001;display:grid;place-items:center;padding:24px;background:#102b32dd;color:#102b32;font:16px system-ui';
          lock.innerHTML = '<div style="max-width:480px;padding:24px;border-radius:14px;background:white"><h1>Accès réservé au chiffrage</h1><p>Votre rôle SECURIT ne permet pas de consulter les devis, prix ou marges. Les dossiers techniques restent accessibles depuis le suivi de projets.</p><a href="suivi-projets.html">Ouvrir le suivi de projets</a></div>';
          document.body.append(lock);
        }
      } catch (error) {
        dispatchEvent(new CustomEvent('securit-role-change', { detail: { role: null, authenticated: true } }));
        updateStatus(error.message);
      }
    }
  }

  function signOut() {
    const session = readSession();
    if (session?.access_token && configured()) {
      fetch(`${config.url}/auth/v1/logout`, { method: 'POST', headers: authHeaders(session.access_token) }).catch(() => {});
    }
    localStorage.removeItem(SESSION_KEY);
    dispatchEvent(new CustomEvent('securit-auth-change'));
    dispatchEvent(new CustomEvent('securit-role-change', { detail: { role: null, authenticated: false } }));
    updateAuthControls();
  }

  window.SecuritSync = Object.freeze({
    configured,
    signIn,
    signUp,
    signOut,
    currentSession,
    profile,
    syncNow,
    queueProject: enqueueProject,
    queueQuote: enqueueQuote,
    getPending: queue
  });

  addEventListener('online', scheduleSync);
  addEventListener('securit-auth-change', () => { updateAuthControls(); scheduleSync(); });
  addEventListener('storage', event => { if (event.key === PROJECTS_KEY && event.newValue) scheduleSync(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountToolbar, { once: true });
  else mountToolbar();
  scheduleSync();
})();
