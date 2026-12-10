(() => {
  const STORAGE_PREFIXES = {
    quotes: ['INDEX — Gestion devis.html', 'menuiserie-sauvegarde', 'securit'],
    projects: ['securit-projects-v1'],
    shower: ['pd-lib', 'pd-cur', 'paroi-douche'],
    shopfront: ['shopfront-modele'],
    paroi90: ['p90_']
  };

  const money = (value) => Number.isFinite(Number(value))
    ? new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'XOF', maximumFractionDigits: 0 }).format(Number(value))
    : 'Non renseigné';

  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; }
  }

  function collectLocalData() {
    const inventory = [];
    const sources = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      const raw = localStorage.getItem(key);
      let data = null;
      try { data = JSON.parse(raw); } catch (_) { data = raw; }
      let category = 'Autre configuration';
      if (key === 'securit-projects-v1' || key.includes('project')) category = 'Projets';
      else if (key.includes('pd-') || key.includes('paroi-douche')) category = 'Configurations parois';
      else if (key.includes('shopfront')) category = 'Configurations vitrines';
      else if (key.startsWith('p90_')) category = 'Configurations paroi 90°';
      else if (data && (Array.isArray(data.docs) || Array.isArray(data.clients) || Array.isArray(data.mat))) category = 'Devis, clients et matériel';
      inventory.push({ key, category, raw, data, size: new Blob([raw || '']).size });
      sources.push(category);
    }
    return { inventory, categories: [...new Set(sources)] };
  }

  function asArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function findQuoteData(inventory) {
    for (const item of inventory) {
      if (item.data && Array.isArray(item.data.docs)) return item.data;
    }
    return null;
  }

  function findProjects(inventory) {
    for (const item of inventory) {
      if (item.key === 'securit-projects-v1') {
        if (Array.isArray(item.data)) return item.data;
        if (item.data && Array.isArray(item.data.projects)) return item.data.projects;
      }
    }
    return [];
  }

  function parseDate(value) {
    if (!value) return null;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
    const parts = String(value).match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
    if (parts) return new Date(+parts[3], +parts[2] - 1, +parts[1]);
    return null;
  }

  function documentTotal(document) {
    const moneyHeader = document?.h || {};
    if (typeof document.totalTTC === 'number') return document.totalTTC;
    const table = document?.t?.m;
    let total = 0;
    if (Array.isArray(table)) {
      table.forEach(row => {
        const value = row?.[10];
        if (typeof value === 'number' && Number.isFinite(value)) total += value;
      });
    }
    const explicit = ['Total TTC', 'Montant TTC', 'ttc', 'totalTTC'].map(key => moneyHeader[key] ?? document?.[key]).find(value => value !== undefined);
    if (explicit !== undefined && explicit !== '') return Number(explicit) || 0;
    return total;
  }

  function paidAmount(document) {
    const payments = asArray(document?.pay);
    const paymentsSum = payments.reduce((sum, payment) => sum + (Number(payment.m || payment.amount || payment.Montant) || 0), 0);
    return (Number(document?.h?.['Acompte versé']) || 0) + paymentsSum;
  }

  function setText(id, value) { const element = document.getElementById(id); if (element) element.textContent = value; }

  function renderChart(dashboard) {
    const chart = document.getElementById('erp-chart');
    if (!chart) return;
    const months = [];
    const now = new Date();
    for (let offset = 11; offset >= 0; offset--) {
      const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      months.push({ key, label: date.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''), revenue: 0, expense: 0, profit: 0 });
    }
    dashboard.monthly.forEach(item => {
      const month = months.find(value => value.key === item.key);
      if (month) Object.assign(month, item);
    });
    const max = Math.max(...months.flatMap(month => [month.revenue, month.expense]), 1);
    chart.innerHTML = months.map(month => {
      const revenueHeight = Math.max(2, month.revenue / max * 155);
      const expenseHeight = Math.max(2, month.expense / max * 155);
      const profitHeight = Math.max(2, month.profit / max * 155);
      return `<div class="chart-month" title="${month.label} : CA ${money(month.revenue)}, dépenses ${money(month.expense)}, bénéfice ${money(month.profit)}"><div class="chart-bars"><i class="chart-bar" style="height:${revenueHeight}px"></i><i class="chart-bar expense" style="height:${expenseHeight}px"></i><i class="chart-bar profit" style="height:${profitHeight}px"></i></div><span>${month.label}</span></div>`;
    }).join('');
  }

  function refresh() {
    const { inventory, categories } = collectLocalData();
    const quotes = findQuoteData(inventory);
    const documents = quotes ? asArray(quotes.docs) : [];
    const projects = findProjects(inventory);
    const now = new Date();
    const activeQuotes = documents.filter(document => document.h?.['Type de document'] !== 'Facture' && document.h?.Statut !== 'Annulé');
    const waitingQuotes = activeQuotes.filter(document => ['Brouillon', 'Envoyé', 'À envoyer', ''].includes(document.h?.Statut || 'Brouillon'));
    const invoices = documents.filter(document => document.h?.['Type de document'] === 'Facture' && document.h?.Statut !== 'Annulé');
    const unpaidInvoices = invoices.filter(document => paidAmount(document) < documentTotal(document));

    let revenueMonth = null;
    let forecast = null;
    const monthly = [];
    const costKnown = documents.some(document => document.costKnown === true || document.h?.['Coût réel'] !== undefined || document.h?.['Prix d’achat'] !== undefined);

    const monthDocuments = documents.filter(document => {
      const date = parseDate(document.h?.Date || document.date);
      return date && date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
    });
    if (monthDocuments.length) revenueMonth = monthDocuments.filter(document => document.h?.['Type de document'] === 'Facture').reduce((sum, document) => sum + documentTotal(document), 0);
    if (waitingQuotes.length) forecast = waitingQuotes.reduce((sum, document) => sum + documentTotal(document), 0);

    setText('erp-date', now.toLocaleDateString('fr-FR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }));
    setText('kpi-revenue', revenueMonth === null ? 'Non renseigné' : money(revenueMonth));
    setText('kpi-revenue-detail', monthDocuments.length ? `${monthDocuments.length} document(s) ce mois` : 'Aucune facture datée détectée');
    setText('kpi-profit', costKnown ? 'À calculer' : 'Non renseigné');
    setText('kpi-forecast', forecast === null ? 'Non renseigné' : money(forecast));
    setText('kpi-forecast-detail', waitingQuotes.length ? `${waitingQuotes.length} devis en attente` : 'Aucun devis en attente détecté');
    setText('kpi-quotes', String(waitingQuotes.length));
    setText('kpi-quotes-detail', activeQuotes.length ? `${activeQuotes.length} devis actifs au total` : 'Aucun devis actif détecté');
    setText('kpi-invoices', String(unpaidInvoices.length));
    setText('kpi-invoices-detail', unpaidInvoices.length ? `${unpaidInvoices.length} facture(s) avec reste à payer` : 'Aucune facture impayée détectée');

    const activeStatuses = new Set(['En fabrication', 'Nouveau projet', 'Relevé effectué', 'Étude technique', 'Devis accepté', 'Commande fournisseur', 'Matériel réceptionné', 'Prêt à installer', 'Installation', 'À envoyer', 'Envoyé au client', 'Gagné', 'Brouillon']);
    const activeSites = projects.filter(project => activeStatuses.has(project.status));
    const overdue = projects.filter(project => {
      const date = parseDate(project.followup);
      return date && date < now && !['Projet terminé', 'Perdu', 'Annulé'].includes(project.status);
    });
    const reminders = projects.filter(project => {
      const date = parseDate(project.followup);
      return date && date >= now && date <= new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
    });

    setText('kpi-sites', String(activeSites.length));
    setText('kpi-sites-detail', projects.length ? `${projects.length} dossier(s) projet détecté(s)` : 'Aucun projet local détecté');
    setText('kpi-late', String(overdue.length));
    setText('kpi-late-detail', overdue.length ? 'Relance ou mise à jour nécessaire' : 'Aucun retard détecté');
    setText('kpi-reminders', String(reminders.length));
    setText('kpi-reminders-detail', reminders.length ? 'Relances prévues sous 7 jours' : 'Aucune relance prévue sous 7 jours');

    renderChart({ monthly });

    const inventoryElement = document.getElementById('erp-inventory');
    inventoryElement.innerHTML = inventory.length
      ? inventory.map(item => `<div class="inventory-row"><div><strong>${item.category}</strong><br><span>${item.key}</span></div><b class="badge ${item.category === 'Autre configuration' ? 'warn' : ''}">${item.size < 1024 ? item.size + ' o' : Math.round(item.size / 1024) + ' Ko'}</b></div>`).join('')
      : '<div class="inventory-row"><div><strong>Aucune donnée locale</strong><br><span>Ouvrez une application SECURIT pour créer des données.</span></div></div>';

    const quoteCount = documents.length;
    const clientCount = Array.isArray(quotes?.clients) ? quotes.clients.length : 0;
    setText('erp-summary', `${inventory.length} emplacement(s) localStorage inventorié(s) · ${quoteCount} document(s) commercial(aux) · ${clientCount} client(s) · ${projects.length} projet(s). Les bénéfices restent « non renseignés » tant qu’aucun coût réel ou prix d’achat fiable n’est enregistré.`);

    const alert = document.getElementById('erp-alert');
    const warnings = [];
    if (!quotes) warnings.push('Les devis ne sont pas disponibles dans cette session, mais un export peut être importé.');
    if (!costKnown) warnings.push('Les coûts réels ne sont pas centralisés : bénéfices réalisés et dépenses non calculables.');
    if (overdue.length) warnings.push(`${overdue.length} projet(s) ont une date de suivi dépassée.`);
    alert.textContent = warnings.join(' ');
    alert.classList.toggle('show', warnings.length > 0);
  }

  function exportBackup() {
    const snapshot = { format: 'securit-erp-inventory-v1', exportedAt: new Date().toISOString(), localStorage: {} };
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      snapshot.localStorage[key] = localStorage.getItem(key);
    }
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `securit-inventaire-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function importBackup(file) {
    try {
      const snapshot = JSON.parse(await file.text());
      const incoming = snapshot.localStorage;
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw new Error('format');
      if (!confirm(`Importer ${Object.keys(incoming).length} emplacement(s) de stockage local ? Les valeurs existantes portant la même clé seront remplacées.`)) return;
      Object.entries(incoming).forEach(([key, value]) => localStorage.setItem(key, String(value ?? '')));
      refresh();
      document.getElementById('erp-alert').textContent = 'Inventaire importé dans ce navigateur.';
      document.getElementById('erp-alert').classList.add('show');
    } catch (_) {
      alert('Fichier SECURIT ERP invalide.');
    }
  }

  window.SecuritERP = { refresh, collectLocalData, exportBackup, importBackup };
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('erp-refresh')?.addEventListener('click', refresh);
    document.getElementById('erp-export')?.addEventListener('click', exportBackup);
    document.getElementById('erp-import')?.addEventListener('click', () => document.getElementById('erp-file').click());
    document.getElementById('erp-file')?.addEventListener('change', event => {
      const file = event.target.files?.[0];
      if (file) importBackup(file);
      event.target.value = '';
    });
    refresh();
  });
})();
