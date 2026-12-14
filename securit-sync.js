(() => {
  'use strict';

  const config = window.SECURIT_SUPABASE || {};
  const STORAGE_KEYS = Object.freeze({
    projects: 'securit-projects-v1',
    quotes: 'securit-quotes-v1',
    queue: 'securit_sync_queue_v1',
    legacyQueue: 'securit-pending-sync-v1',
    device: 'securit_device_id_v1',
    session: 'securit-sync-session-v1',
    bases: 'securit-sync-base-v1'
  });
  const QUOTE_FIELDS = ['glassRate', 'hardwareCost', 'otherCost', 'margin', 'discount', 'leadTime', 'conditions', 'quote', 'pricing'];
  const QUOTE_ROLES = ['devis', 'admin'];

  class SyncConflictError extends Error {
    constructor(message = 'Le dossier a été modifié dans le cloud pendant la synchronisation.') {
      super(message);
      this.name = 'SyncConflictError';
    }
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
      throw new Error(`Impossible de lire les données locales « ${key} ».`, { cause: error });
    }
  }

  function timestamp(value) {
    const parsed = Date.parse(value || '');
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  function deviceId() {
    let value = localStorage.getItem(STORAGE_KEYS.device);
    if (!value) {
      value = `dev-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(STORAGE_KEYS.device, value);
    }
    return value;
  }

  function splitQuote(record) {
    const technical = { ...record };
    const quote = {};
    for (const key of QUOTE_FIELDS) {
      if (Object.hasOwn(technical, key)) {
        quote[key] = technical[key];
        delete technical[key];
      }
    }
    return { technical, quote };
  }

  function configured() {
    return /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(config.url || '') && Boolean(config.anonKey);
  }

  const sessionHeaders = token => ({
    apikey: config.anonKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  });

  async function parseResponse(response) {
    const text = await response.text();
    let body = null;
    if (text) {
      try { body = JSON.parse(text); }
      catch { throw new Error('Réponse inattendue du service Supabase.'); }
    }
    if (!response.ok) throw new Error(body?.msg || body?.message || body?.hint || body?.error_description || `Erreur Supabase (${response.status}).`);
    return body;
  }

  async function authRequest(path, body) {
    if (!configured()) throw new Error('Configurez URL et clé publique anon dans securit-config.js.');
    return parseResponse(await fetch(`${config.url}/auth/v1/${path}`, {
      method: 'POST',
      headers: { apikey: config.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }));
  }

  async function signIn(email, password) {
    const session = await authRequest('token?grant_type=password', { email, password });
    localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(session));
    dispatchEvent(new CustomEvent('securit-auth-change'));
    return session;
  }

  async function signUp(email, password) {
    const result = await authRequest('signup', { email, password });
    if (result.access_token) localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(result));
    dispatchEvent(new CustomEvent('securit-auth-change'));
    return result;
  }

  async function refreshSession(session) {
    if (!session?.refresh_token) throw new Error('Session expirée. Reconnectez-vous.');
    const renewed = await authRequest('token?grant_type=refresh_token', { refresh_token: session.refresh_token });
    localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(renewed));
    return renewed;
  }

  async function currentSession() {
    let session = loadJson(STORAGE_KEYS.session, null);
    if (!session?.access_token || !session.user?.id) return null;
    if (session.expires_at && session.expires_at * 1000 < Date.now() + 30000) session = await refreshSession(session);
    return session;
  }

  async function supabaseRequest(path, options = {}, retry = true) {
    const session = await currentSession();
    if (!session) throw new Error('Connectez-vous pour synchroniser les dossiers.');
    const response = await fetch(`${config.url}/rest/v1/${path}`, {
      ...options,
      headers: { ...sessionHeaders(session.access_token), ...(options.headers || {}) }
    });
    if (response.status === 401 && retry) {
      await refreshSession(session);
      return supabaseRequest(path, options, false);
    }
    return parseResponse(response);
  }

  async function getProfile() {
    const session = await currentSession();
    if (!session) return null;
    const rows = await supabaseRequest(`profiles?select=user_id,organization_id,role&user_id=eq.${encodeURIComponent(session.user.id)}&limit=1`);
    return rows?.[0] || null;
  }

  async function checkProfileRole(kind) {
    const profile = await getProfile();
    if (!profile) throw new Error('Aucun profil SECURIT associé : demandez à un administrateur une affectation à une organisation.');
    if (kind === 'quote' && !QUOTE_ROLES.includes(profile.role)) throw new Error('Votre profil ne permet pas de consulter ou modifier les prix et les marges.');
    if (kind === 'project' && !['metre', 'devis', 'admin'].includes(profile.role)) throw new Error('Votre profil est en lecture seule.');
    return profile;
  }

  const remoteAdapter = {
    async canSync(kind) {
      if (kind === 'quote') {
        const profile = await getProfile();
        return Boolean(profile && QUOTE_ROLES.includes(profile.role));
      }
      const profile = await getProfile();
      return Boolean(profile && ['metre', 'devis', 'admin'].includes(profile.role));
    },
    async fetchAll(kind = 'project') {
      if (kind === 'quote') {
        await checkProfileRole('quote');
        const rows = await supabaseRequest('dossier_quotes?select=id,dossier_id,payload_json,updated_at&order=updated_at.desc');
        return (rows || []).map(row => ({ ...row.payload_json, id: row.id, dossier_id: row.dossier_id, updatedAt: row.updated_at, baseUpdatedAt: row.updated_at }));
      }
      const profile = await getProfile();
      if (!profile) throw new Error('Aucun profil SECURIT associé.');
      const rows = await supabaseRequest('dossiers?select=id,payload_json,status,updated_at,owner_id&order=updated_at.desc');
      return (rows || []).map(row => ({ ...row.payload_json, id: row.id, status: row.status, updatedAt: row.updated_at, baseUpdatedAt: row.updated_at }));
    },
    async get(id, kind = 'project') {
      const table = kind === 'quote' ? 'dossier_quotes' : 'dossiers';
      const rows = await supabaseRequest(`${table}?select=*&id=eq.${encodeURIComponent(id)}&limit=1`);
      const row = rows?.[0];
      if (!row) return null;
      return kind === 'quote'
        ? { ...row.payload_json, id: row.id, dossier_id: row.dossier_id, updatedAt: row.updated_at, baseUpdatedAt: row.updated_at }
        : { ...row.payload_json, id: row.id, status: row.status, updatedAt: row.updated_at, baseUpdatedAt: row.updated_at };
    },
    async upsert(record, { kind = 'project', expectedUpdatedAt = null } = {}) {
      const profile = await checkProfileRole(kind);
      const table = kind === 'quote' ? 'dossier_quotes' : 'dossiers';
      const payload = {
        id: record.id,
        organization_id: profile.organization_id,
        payload_json: record,
        ...(kind === 'quote' ? { dossier_id: record.dossier_id || record.id } : {
          owner_id: (await currentSession()).user.id,
          status: record.status || 'Brouillon'
        })
      };
      let path = table;
      let method = 'POST';
      if (expectedUpdatedAt) {
        delete payload.id;
        delete payload.organization_id;
        delete payload.owner_id;
        delete payload.dossier_id;
        path += `?id=eq.${encodeURIComponent(record.id)}&updated_at=eq.${encodeURIComponent(expectedUpdatedAt)}`;
        method = 'PATCH';
      }
      const rows = await supabaseRequest(path, {
        method,
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload)
      });
      if (!rows?.[0]) throw new SyncConflictError();
      const row = rows[0];
      return kind === 'quote'
        ? { ...row.payload_json, id: row.id, dossier_id: row.dossier_id, updatedAt: row.updated_at, baseUpdatedAt: row.updated_at }
        : { ...row.payload_json, id: row.id, status: row.status, updatedAt: row.updated_at, baseUpdatedAt: row.updated_at };
    },
    async remove(id, { kind = 'project', expectedUpdatedAt = null } = {}) {
      await checkProfileRole(kind);
      const table = kind === 'quote' ? 'dossier_quotes' : 'dossiers';
      const filter = `id=eq.${encodeURIComponent(id)}${expectedUpdatedAt ? `&updated_at=eq.${encodeURIComponent(expectedUpdatedAt)}` : ''}`;
      const rows = await supabaseRequest(`${table}?${filter}&select=id`, {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' }
      });
      if (expectedUpdatedAt && !rows?.length) throw new SyncConflictError();
    }
  };

  class SecuritSyncManager {
    constructor({ remoteAdapter: adapter = null, onConflict = null, onStatusChange = null } = {}) {
      this.remote = adapter;
      this.onConflict = onConflict;
      this.onStatusChange = onStatusChange;
      this.deviceId = deviceId();
      this.syncing = false;
      this.lastSyncAt = null;
      this.lastError = null;
      this.projects = this._readProjects();
      const hasCurrentQueue = localStorage.getItem(STORAGE_KEYS.queue) !== null;
      this.queue = loadJson(STORAGE_KEYS.queue, []);
      this.bases = loadJson(STORAGE_KEYS.bases, {});
      if (!Array.isArray(this.queue)) throw new TypeError('La file d’attente SECURIT est invalide.');
      if (!this.bases || typeof this.bases !== 'object' || Array.isArray(this.bases)) throw new TypeError('Les versions de référence SECURIT sont invalides.');
      this._migrateLegacyQueue(hasCurrentQueue);
      addEventListener('online', () => { this._emitStatus(); this.sync(); });
      addEventListener('offline', () => this._emitStatus());
      this._emitStatus();
    }

    _readProjects() {
      const records = loadJson(STORAGE_KEYS.projects, []);
      if (!Array.isArray(records)) throw new TypeError('Le cache local SECURIT doit être une liste de dossiers.');
      return Object.fromEntries(records.filter(record => record && record.id).map(record => [record.id, record]));
    }

    _migrateLegacyQueue(hasCurrentQueue) {
      if (hasCurrentQueue) {
        localStorage.removeItem(STORAGE_KEYS.legacyQueue);
        return;
      }
      const legacy = loadJson(STORAGE_KEYS.legacyQueue, []);
      if (!Array.isArray(legacy)) throw new TypeError('L’ancienne file d’attente SECURIT est invalide.');
      for (const item of legacy) {
        if (!item || !['project', 'quote'].includes(item.kind) || typeof item.id !== 'string' || !item.id || !item.payload) {
          throw new TypeError('Une opération de l’ancienne file SECURIT est invalide.');
        }
        const record = { ...item.payload, id: item.id };
        this._enqueue(item.kind, 'upsert', record, item.baseUpdatedAt || null);
        if (item.kind === 'project' && item.quote && Object.keys(item.quote).length) {
          this._saveQuoteLocal({ ...item.quote, id: item.id, dossier_id: item.id }, item.baseUpdatedAt || null);
        }
      }
      if (legacy.length) localStorage.setItem(STORAGE_KEYS.queue, JSON.stringify(this.queue));
      localStorage.removeItem(STORAGE_KEYS.legacyQueue);
    }

    _readQuotes() {
      const quotes = loadJson(STORAGE_KEYS.quotes, []);
      if (!Array.isArray(quotes)) throw new TypeError('Le cache de devis SECURIT est invalide.');
      return Object.fromEntries(quotes.filter(record => record && record.id).map(record => [record.id, record]));
    }

    _persist() {
      localStorage.setItem(STORAGE_KEYS.projects, JSON.stringify(this.getAllProjects()));
      localStorage.setItem(STORAGE_KEYS.quotes, JSON.stringify(Object.values(this._readQuotes())));
      localStorage.setItem(STORAGE_KEYS.queue, JSON.stringify(this.queue));
      localStorage.setItem(STORAGE_KEYS.bases, JSON.stringify(this.bases));
      this._emitStatus();
    }

    _emitStatus() {
      if (typeof this.onStatusChange === 'function') {
        this.onStatusChange({
          online: navigator.onLine,
          syncing: this.syncing,
          queueCount: this.queue.length,
          lastSyncAt: this.lastSyncAt,
          error: this.lastError
        });
      }
      updateStatus();
    }

    getAllProjects() {
      return Object.values(this.projects).sort((a, b) => timestamp(b.updatedAt) - timestamp(a.updatedAt));
    }

    getProject(id) {
      return this.projects[id] || null;
    }

    _put(record, kind) {
      if (kind === 'quote') {
        const quotes = this._readQuotes();
        quotes[record.id] = record;
        localStorage.setItem(STORAGE_KEYS.quotes, JSON.stringify(Object.values(quotes)));
        return;
      }
      this.projects[record.id] = record;
    }

    _enqueue(kind, type, record, baseUpdatedAt) {
      const now = new Date().toISOString();
      const operation = {
        opId: `op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind,
        type,
        projectId: record.id,
        baseUpdatedAt: baseUpdatedAt || null,
        queuedAt: now
      };
      this.queue = this.queue.filter(item => !(item.kind === kind && item.projectId === record.id));
      this.queue.push(operation);
      return operation;
    }

    _schedule() {
      if (navigator.onLine && this.remote) setTimeout(() => this.sync(), 0);
    }

    saveProjectLocal(data, existingId = null, actorRole = 'metre') {
      const current = existingId ? this.projects[existingId] : null;
      const id = current?.id || existingId || `PROJ-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const baseUpdatedAt = this.bases[`project:${id}`] || current?.baseUpdatedAt || current?.serverUpdatedAt || null;
      const record = {
        ...(current || {}),
        ...data,
        id,
        status: data.status || current?.status || 'releve_chantier',
        updatedAt: new Date().toISOString(),
        baseUpdatedAt,
        updatedByDevice: this.deviceId,
        updatedByRole: actorRole,
        _deleted: false
      };
      this.projects[id] = record;
      const { technical, quote } = splitQuote(record);
      this._enqueue('project', 'upsert', technical, baseUpdatedAt);
      if (Object.keys(quote).length) this._saveQuoteLocal({ ...quote, id, dossier_id: id }, baseUpdatedAt);
      this._persist();
      this._schedule();
      return record;
    }

    _saveQuoteLocal(record, baseUpdatedAt = null) {
      this._put(record, 'quote');
      this._enqueue('quote', 'upsert', record, baseUpdatedAt);
    }

    deleteProjectLocal(id) {
      const existing = this.projects[id];
      if (!existing) return null;
      const record = {
        ...existing,
        _deleted: true,
        updatedAt: new Date().toISOString(),
        updatedByDevice: this.deviceId
      };
      this.projects[id] = record;
      this._enqueue('project', 'delete', record, record.baseUpdatedAt);
      this._persist();
      this._schedule();
      return record;
    }

    queueProject(project) {
      this.projects = this._readProjects();
      return this.saveProjectLocal(project, project.id, project.updatedByRole || 'metre');
    }

    queueQuote(quote) {
      if (!quote || typeof quote.id !== 'string' || !quote.id) throw new TypeError('Devis sans identifiant valide.');
      const current = this._readQuotes()[quote.id];
      const baseUpdatedAt = this.bases[`quote:${quote.id}`] || current?.baseUpdatedAt || quote.baseUpdatedAt || null;
      const record = {
        ...(current || {}),
        ...quote,
        updatedAt: new Date().toISOString(),
        baseUpdatedAt,
        updatedByDevice: this.deviceId
      };
      this._saveQuoteLocal(record, baseUpdatedAt);
      this._persist();
      this._schedule();
      return record;
    }

    async _resolveConflict(localRecord, remoteRecord, operation) {
      const context = { localRecord, remoteRecord, operation, kind: operation.kind };
      if (typeof this.onConflict === 'function') {
        const choice = await this.onConflict(context);
        if (['local', 'remote', 'duplicate'].includes(choice)) return choice;
        throw new Error('La résolution du conflit a renvoyé un choix invalide.');
      }
      return conflictChoice(context);
    }

    _removeOperation(operation) {
      this.queue = this.queue.filter(item => item.opId !== operation.opId);
    }

    _mergeQuoteInProject(quote) {
      const project = this.projects[quote.id];
      if (!project) return;
      this.projects[quote.id] = { ...project, ...splitQuote(quote).quote };
    }

    _copyConflictingRecord(operation, local, remote) {
      if (!local) throw new Error('Impossible de créer une copie : version locale introuvable.');
      const copyId = `${local.id}-copie-${Date.now()}`;
      const copy = {
        ...local,
        id: copyId,
        name: `${local.name || local.title || local.id} (copie)`,
        title: `${local.title || local.name || local.id} (copie)`,
        updatedAt: new Date().toISOString(),
        baseUpdatedAt: null,
        _deleted: false
      };
      if (operation.kind === 'project') {
        this.projects[copyId] = copy;
        const { technical, quote } = splitQuote(copy);
        this._enqueue('project', 'upsert', technical, null);
        if (Object.keys(quote).length) this._saveQuoteLocal({ ...quote, id: copyId, dossier_id: copyId }, null);
        this.projects[remote.id] = { ...remote, baseUpdatedAt: remote.updatedAt, _deleted: false };
      } else {
        this._put(copy, 'quote');
        this._enqueue('quote', 'upsert', copy, null);
        this._mergeQuoteInProject(remote);
      }
      this.bases[`${operation.kind}:${operation.projectId}`] = remote.updatedAt;
      this._removeOperation(operation);
    }

    _adoptRemoteRecord(operation, remote) {
      if (operation.kind === 'project') {
        this.projects[remote.id] = { ...remote, baseUpdatedAt: remote.updatedAt, _deleted: false };
      } else {
        this._put({ ...remote, baseUpdatedAt: remote.updatedAt }, 'quote');
        this._mergeQuoteInProject(remote);
      }
      this.bases[`${operation.kind}:${operation.projectId}`] = remote.updatedAt;
      this._removeOperation(operation);
    }

    async _applyConflictChoice(operation, local, remote, choice) {
      if (choice === 'remote') {
        this._adoptRemoteRecord(operation, remote);
        return 'resolved';
      }
      if (choice === 'duplicate') {
        this._copyConflictingRecord(operation, local, remote);
        return 'resolved';
      }
      operation.baseUpdatedAt = remote.updatedAt;
      this.bases[`${operation.kind}:${operation.projectId}`] = remote.updatedAt;
      const queueIndex = this.queue.findIndex(item => item.opId === operation.opId);
      if (queueIndex >= 0) this.queue[queueIndex].baseUpdatedAt = remote.updatedAt;
      return 'retry';
    }

    async _writeWithConflictRetry(operation, local, writer) {
      try {
        return { saved: await writer(operation.baseUpdatedAt), resolved: false };
      } catch (error) {
        if (!(error instanceof SyncConflictError)) throw error;
        const remote = await this.remote.get(operation.projectId, operation.kind);
        if (!remote) return { saved: await writer(null), resolved: false };
        const choice = await this._resolveConflict(local, remote, operation);
        const result = await this._applyConflictChoice(operation, local, remote, choice);
        if (result === 'resolved') return { saved: null, resolved: true };
        try {
          return { saved: await writer(remote.updatedAt), resolved: false };
        } catch (retryError) {
          if (retryError instanceof SyncConflictError) {
            throw new SyncConflictError('Le dossier a encore changé pendant la résolution. Réessayez la synchronisation.');
          }
          throw retryError;
        }
      }
    }

    async _syncOperation(operation) {
      const collection = operation.kind === 'quote' ? this._readQuotes() : this.projects;
      let local = collection[operation.projectId];
      if (!local && operation.type !== 'delete') return;
      if (!this.remote) throw new Error('Aucun adaptateur cloud n’est configuré.');

      const remote = await this.remote.get(operation.projectId, operation.kind);
      const base = operation.baseUpdatedAt || this.bases[`${operation.kind}:${operation.projectId}`] || local?.baseUpdatedAt || null;
      const hasConflict = Boolean(remote && (!base || timestamp(remote.updatedAt) > timestamp(base)));
      operation.baseUpdatedAt = base;

      if (hasConflict) {
        const resolution = await this._resolveConflict(local || { id: operation.projectId, _deleted: true }, remote, operation);
        if (await this._applyConflictChoice(operation, local || { id: operation.projectId, _deleted: true }, remote, resolution) === 'resolved') return;
      }

      if (operation.type === 'delete') {
        if (!remote) {
          this._removeOperation(operation);
          delete this.projects[operation.projectId];
          return;
        }
        const result = await this._writeWithConflictRetry(operation, local, expectedUpdatedAt =>
          this.remote.remove(operation.projectId, { kind: operation.kind, expectedUpdatedAt: expectedUpdatedAt || (hasConflict ? remote.updatedAt : base) })
        );
        if (result.resolved) return;
        if (operation.kind === 'project') delete this.projects[operation.projectId];
        else {
          const quotes = this._readQuotes();
          delete quotes[operation.projectId];
          localStorage.setItem(STORAGE_KEYS.quotes, JSON.stringify(Object.values(quotes)));
        }
        delete this.bases[`${operation.kind}:${operation.projectId}`];
      } else {
        const payload = operation.kind === 'project' ? splitQuote(local).technical : local;
        const result = await this._writeWithConflictRetry(operation, local, expectedUpdatedAt =>
          this.remote.upsert(payload, { kind: operation.kind, expectedUpdatedAt: expectedUpdatedAt || (hasConflict ? remote.updatedAt : base) })
        );
        if (result.resolved) return;
        const saved = result.saved;
        if (operation.kind === 'project') {
          const retainedQuote = splitQuote(local).quote;
          this.projects[operation.projectId] = {
            ...payload,
            ...retainedQuote,
            ...saved,
            ...retainedQuote,
            updatedAt: saved.updatedAt || local.updatedAt,
            baseUpdatedAt: saved.updatedAt || local.updatedAt,
            _deleted: false
          };
        } else {
          const quote = { ...saved, baseUpdatedAt: saved.updatedAt || local.updatedAt };
          this._put(quote, 'quote');
          this._mergeQuoteInProject(quote);
        }
        this.bases[`${operation.kind}:${operation.projectId}`] = saved.updatedAt || local.updatedAt;
      }
      this._removeOperation(operation);
    }

    async sync() {
      if (this.syncing || !navigator.onLine || !this.remote) return;
      this.syncing = true;
      this.lastError = null;
      this._emitStatus();
      try {
        const pending = [...this.queue];
        for (const operation of pending) {
          try {
            if (this.remote.canSync && !await this.remote.canSync(operation.kind)) continue;
            await this._syncOperation(operation);
            this._persist();
          } catch (error) {
            this.lastError = error?.message || 'Erreur de synchronisation';
            this._emitStatus();
            if (error instanceof SyncConflictError) continue;
            break;
          }
        }
        if (!this.lastError) {
          for (const kind of ['project', 'quote']) {
            try {
              const records = await this.remote.fetchAll(kind);
              const returnedIds = new Set(records.map(record => record.id));
              for (const record of records) {
                if (this.queue.some(item => item.kind === kind && item.projectId === record.id)) continue;
                const local = kind === 'project' ? this.projects[record.id] : this._readQuotes()[record.id];
                if (!local || timestamp(record.updatedAt) >= timestamp(local.baseUpdatedAt || local.updatedAt)) {
                  if (kind === 'project') this.projects[record.id] = { ...record, baseUpdatedAt: record.updatedAt, _deleted: false };
                  else {
                    this._put({ ...record, baseUpdatedAt: record.updatedAt }, 'quote');
                    this._mergeQuoteInProject(record);
                  }
                  this.bases[`${kind}:${record.id}`] = record.updatedAt;
                }
              }
              const cache = kind === 'project' ? this.projects : this._readQuotes();
              for (const [id, record] of Object.entries(cache)) {
                if (!record.baseUpdatedAt || returnedIds.has(id) || this.queue.some(item => item.kind === kind && item.projectId === id)) continue;
                delete cache[id];
                delete this.bases[`${kind}:${id}`];
              }
              if (kind === 'quote') localStorage.setItem(STORAGE_KEYS.quotes, JSON.stringify(Object.values(cache)));
            } catch (error) {
              if (kind === 'quote' && /profil|rôle|permission/i.test(error.message)) continue;
              throw error;
            }
          }
          this.lastSyncAt = new Date().toISOString();
        }
      } catch (error) {
        this.lastError = error?.message || 'Échec de la synchronisation';
      } finally {
        this.syncing = false;
        this._persist();
        this._emitStatus();
        dispatchEvent(new CustomEvent('securit-sync-complete'));
      }
    }
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  function updateStatus(message) {
    const status = document.getElementById('securit-sync-status');
    const manager = window.securitSyncManager;
    if (!status || !manager) return;
    status.textContent = message || (manager.lastError
      ? `${manager.queue.length} modification(s) en attente · ${manager.lastError}`
      : configured()
      ? manager.queue.length ? `${manager.queue.length} modification(s) en attente` : 'Synchronisation prête'
      : 'Cloud non configuré · mode local');
  }

  function conflictChoice({ localRecord, remoteRecord, operation }) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'securit-conflict';
      const label = localRecord?.name || localRecord?.title || localRecord?.project || localRecord?.id || operation.projectId;
      dialog.innerHTML = `<form method="dialog"><h2>Conflit de synchronisation</h2><p>« ${escapeHtml(label)} » a été modifié sur un autre appareil depuis la version de référence.</p><p>Version locale : ${escapeHtml(localRecord?.updatedAt || 'Suppression')}<br>Version distante : ${escapeHtml(remoteRecord.updatedAt)}</p><div><button value="local">Garder ma version</button><button value="remote">Charger la version distante</button><button value="duplicate">Dupliquer en copie</button></div></form>`;
      dialog.addEventListener('close', () => {
        const choice = dialog.returnValue || 'remote';
        dialog.remove();
        resolve(choice);
      }, { once: true });
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  function mountToolbar() {
    if (!document.body || document.getElementById('securit-sync-tools')) return;
    const style = document.createElement('style');
    style.textContent = `
      #securit-sync-tools{position:fixed;left:14px;bottom:14px;z-index:9998;display:flex;align-items:center;gap:8px;max-width:calc(100vw - 28px);padding:8px 10px;border:1px solid #cbd9d7;border-radius:10px;background:#fff;box-shadow:0 4px 18px #102b3230;font:13px/1.35 system-ui,sans-serif;color:#102b32}
      #securit-sync-tools button{min-height:36px;padding:6px 10px;border:1px solid #b9d1ce;border-radius:7px;background:#f7fbfa;color:#102b32;font:inherit;font-weight:700;cursor:pointer}
      #securit-sync-status{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:min(42vw,360px)}
      .securit-conflict{width:min(560px,calc(100vw - 28px));border:0;border-radius:14px;padding:24px;color:#102b32;box-shadow:0 12px 40px #102b3240}
      .securit-conflict::backdrop{background:#102b3270}.securit-conflict h2{margin-top:0}.securit-conflict form>div{display:grid;gap:8px}
      .securit-conflict button{min-height:44px;padding:8px 12px;border:1px solid #cbd9d7;border-radius:8px;background:#fff;font:inherit;font-weight:700;cursor:pointer}
      .securit-conflict button:hover{border-color:#087f82;color:#066568}
      @media(max-width:600px){#securit-sync-tools{left:8px;bottom:8px;right:8px;justify-content:space-between}#securit-sync-status{max-width:42vw}}
      @media print{#securit-sync-tools,.securit-conflict{display:none!important}}
    `;
    document.head.append(style);
    const bar = document.createElement('div');
    bar.id = 'securit-sync-tools';
    bar.innerHTML = '<a href="login.html" aria-label="Connexion SECURIT">Connexion</a><button type="button" id="securit-sync-button">Synchroniser</button><button type="button" id="securit-signout-button">Déconnexion</button><span id="securit-sync-status" role="status" aria-live="polite"></span>';
    document.body.append(bar);
    document.getElementById('securit-sync-button').addEventListener('click', () => window.securitSyncManager.sync());
    document.getElementById('securit-signout-button').addEventListener('click', signOut);
    updateStatus();
    updateAuthControls();
  }

  async function updateAuthControls() {
    const bar = document.getElementById('securit-sync-tools');
    if (!bar) return;
    const session = loadJson(STORAGE_KEYS.session, null);
    bar.querySelector('a').hidden = Boolean(session?.access_token);
    bar.querySelector('#securit-signout-button').hidden = !session?.access_token;
    if (!configured()) {
      bar.querySelector('a').hidden = true;
      return;
    }
    if (!session?.access_token || !navigator.onLine) return;
    try {
      const profile = await getProfile();
      const role = profile?.role || null;
      bar.querySelector('#securit-sync-status').textContent = profile ? `${session.user.email} · ${profile.role}` : session.user.email;
      dispatchEvent(new CustomEvent('securit-role-change', { detail: { role, authenticated: true } }));
      document.getElementById('securit-role-lock')?.remove();
      if (location.pathname.endsWith('/gestion-devis.html') && !QUOTE_ROLES.includes(role)) {
        const lock = document.createElement('div');
        lock.id = 'securit-role-lock';
        lock.style.cssText = 'position:fixed;inset:0;z-index:10001;display:grid;place-items:center;padding:24px;background:#102b32dd;color:#102b32;font:16px system-ui';
        lock.innerHTML = '<div style="max-width:480px;padding:24px;border-radius:14px;background:white"><h1>Accès réservé au chiffrage</h1><p>Votre rôle SECURIT ne permet pas de consulter les devis, prix ou marges.</p><a href="suivi-projets.html">Ouvrir le suivi de projets</a></div>';
        document.body.append(lock);
      }
    } catch (error) {
      dispatchEvent(new CustomEvent('securit-role-change', { detail: { role: null, authenticated: true } }));
      updateStatus(error.message);
    }
  }

  function signOut() {
    const session = loadJson(STORAGE_KEYS.session, null);
    if (session?.access_token && configured()) {
      fetch(`${config.url}/auth/v1/logout`, { method: 'POST', headers: sessionHeaders(session.access_token) }).catch(() => {});
    }
    localStorage.removeItem(STORAGE_KEYS.session);
    dispatchEvent(new CustomEvent('securit-auth-change'));
    dispatchEvent(new CustomEvent('securit-role-change', { detail: { role: null, authenticated: false } }));
    updateAuthControls();
  }

  const manager = new SecuritSyncManager({ remoteAdapter });
  window.securitSyncManager = manager;
  window.SecuritSyncManager = SecuritSyncManager;
  window.SecuritSyncConflictError = SyncConflictError;
  window.SecuritSync = Object.freeze({
    configured,
    signIn,
    signUp,
    signOut,
    currentSession,
    profile: getProfile,
    syncNow: () => manager.sync(),
    queueProject: project => manager.queueProject(project),
    queueQuote: quote => manager.queueQuote(quote),
    saveProjectLocal: (data, id, role) => manager.saveProjectLocal(data, id, role),
    deleteProjectLocal: id => manager.deleteProjectLocal(id),
    getPending: () => [...manager.queue],
    getAllProjects: () => manager.getAllProjects(),
    getProject: id => manager.getProject(id),
    setRemoteAdapter(adapter) {
      if (!adapter || typeof adapter.fetchAll !== 'function' || typeof adapter.get !== 'function' ||
          typeof adapter.upsert !== 'function' || typeof adapter.remove !== 'function') {
        throw new TypeError('remoteAdapter doit fournir fetchAll, get, upsert et remove.');
      }
      manager.remote = adapter;
    },
    setConflictHandler(handler) {
      if (handler !== null && typeof handler !== 'function') throw new TypeError('onConflict doit être une fonction ou null.');
      manager.onConflict = handler;
    }
  });

  addEventListener('online', () => manager.sync());
  addEventListener('securit-auth-change', () => { updateAuthControls(); manager.sync(); });
  addEventListener('storage', event => {
    if (event.key === STORAGE_KEYS.projects && event.newValue) {
      manager.projects = manager._readProjects();
      updateStatus();
    }
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountToolbar, { once: true });
  else mountToolbar();
  if (configured() && loadJson(STORAGE_KEYS.session, null)) manager.sync();
})();
