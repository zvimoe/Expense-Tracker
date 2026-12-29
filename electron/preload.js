const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // ── Year / data management ──────────────────────────────────────────────
  /** Returns the path to the data folder (for display purposes). */
  getDataDir:   ()              => ipcRenderer.invoke('data:getDir'),

  /** Returns [{year, hasBank, hasCredit, hasMappings}] sorted newest first. */
  listYears:    ()              => ipcRenderer.invoke('data:listYears'),

  /** Creates a year folder; returns the new year-info object. */
  addYear:      (year)          => ipcRenderer.invoke('data:addYear', year),

  /** Loads all CSV content + mappings for a year. */
  loadYear:     (year)          => ipcRenderer.invoke('data:loadYear', year),

  /**
   * Opens a file-picker for the vendor-mapping CSV, copies it into the year
   * folder, and returns { fileName, content }.
   */
  pickFile:     (year, type)    => ipcRenderer.invoke('data:pickFile', { year, type }),

  // ── Source files (many per source: one per account or export) ───────────
  /**
   * Opens a multi-select picker for a source ('bank'|'credit'|'il-bank'|'il-credit'),
   * converting .xls/.xlsx to CSV on the way in.
   * Returns { imported: [{id, name, rows, skipped, content}], errors: [{name, message}] }.
   */
  addSourceFiles:   (year, type)     => ipcRenderer.invoke('data:addSourceFiles', { year, type }),

  /** Deletes one imported file; returns the source's remaining files. */
  removeSourceFile: (year, type, id) => ipcRenderer.invoke('data:removeSourceFile', { year, type, id }),

  /** Returns { [type]: [{id, name, legacy}] } for a year. */
  listSourceFiles:  (year)           => ipcRenderer.invoke('data:listSourceFiles', year),

  /** Persists the mappings array for a year to disk. */
  saveMappings: (year, mappings) => ipcRenderer.invoke('data:saveMappings', { year, mappings }),

  /** Persists which transaction sources are enabled for a year. */
  saveEnabledSources: (year, enabledSources) => ipcRenderer.invoke('data:saveEnabledSources', { year, enabledSources }),

  /** Persists which sources are switched OFF for a year (the rest are counted). */
  saveDisabledSources: (year, disabledSources) => ipcRenderer.invoke('data:saveDisabledSources', { year, disabledSources }),

  /** Persists transaction-only overrides for a year to disk. */
  saveTransactionOverrides: (year, transactionOverrides) => ipcRenderer.invoke('data:saveTransactionOverrides', { year, transactionOverrides }),

  // ── Cash entries typed by hand ──────────────────────────────────────────
  /** entry: { kind: 'donation'|'income', name, amount, currency, date }; returns { id, year }. */
  addCash:    (entry)    => ipcRenderer.invoke('cash:add', entry),
  removeCash: (year, id) => ipcRenderer.invoke('cash:remove', { year, id }),

  // ── Charity tab (one list each, for every Jewish year) ──────────────────
  /** The yearly pledges, one entry per Jewish year. */
  loadPledges: ()        => ipcRenderer.invoke('charity:loadPledges'),
  savePledges: (pledges) => ipcRenderer.invoke('charity:savePledges', pledges),
  /** Names of income sources left out of the 10%. */
  loadExcludedIncome: ()        => ipcRenderer.invoke('charity:loadExcludedIncome'),
  saveExcludedIncome: (sources) => ipcRenderer.invoke('charity:saveExcludedIncome', sources),

  // ── Moneytor API (Israeli accounts) ─────────────────────────────────────
  // The token goes in once and stays in the main process; it is never read back.
  /** { hasToken, expiresAt, encrypted, years: { [year]: { syncedAt, count } } } */
  moneytorStatus:     ()      => ipcRenderer.invoke('moneytor:status'),
  moneytorSetToken:   (token) => ipcRenderer.invoke('moneytor:setToken', token),
  moneytorClearToken: ()      => ipcRenderer.invoke('moneytor:clearToken'),
  /** Confirms the token works; returns { bankAccounts: [{name}], totalAssets }. */
  moneytorTest:       ()      => ipcRenderer.invoke('moneytor:test'),
  /** Pulls a calendar year; returns { fetched, years: [{year, total, added}], accounts }. */
  moneytorSyncYear:   (year)  => ipcRenderer.invoke('moneytor:syncYear', year),

  // ── Teller API (US accounts) ────────────────────────────────────────────
  // App ID, certificate and bank tokens stay in the main process, encrypted.
  /** { hasAppId, hasCertificate, enrollments: [{id, institution}], years } */
  tellerStatus:           ()      => ipcRenderer.invoke('teller:status'),
  tellerSetAppId:         (appId) => ipcRenderer.invoke('teller:setAppId', appId),
  /** File picker for certificate.pem + private_key.pem; null when cancelled. */
  tellerPickCertificates: ()      => ipcRenderer.invoke('teller:pickCertificates'),
  /** Opens Teller's bank sign-in window; pass an enrollment id to repair one. */
  tellerConnect:          (enrollmentId) => ipcRenderer.invoke('teller:connect', enrollmentId),
  tellerRemoveEnrollment: (id)    => ipcRenderer.invoke('teller:removeEnrollment', id),
  tellerForget:           ()      => ipcRenderer.invoke('teller:forget'),
  tellerInstitutions:     ()      => ipcRenderer.invoke('teller:institutions'),
  /** Pulls a calendar year; returns { fetched, added, total, accounts, problems }. */
  tellerSyncYear:         (year)  => ipcRenderer.invoke('teller:syncYear', year),

  // ── SimpleFIN Bridge (US accounts) ──────────────────────────────────────
  // The setup token is exchanged once for an access URL kept in the main process.
  /** { connected, encrypted, years: { [year]: { syncedAt, count } } } */
  simplefinStatus:   ()      => ipcRenderer.invoke('simplefin:status'),
  simplefinClaim:    (token) => ipcRenderer.invoke('simplefin:claim', token),
  /** { accounts: [{ name, institution, balance }], messages } — one request */
  simplefinTest:     ()      => ipcRenderer.invoke('simplefin:test'),
  simplefinForget:   ()      => ipcRenderer.invoke('simplefin:forget'),
  simplefinOpenSite: ()      => ipcRenderer.invoke('simplefin:openSite'),
  /** Pulls a calendar year; returns { fetched, added, total, earliest, accounts, messages } */
  /** options.recentOnly re-reads only the time since the last sync. */
  simplefinSyncYear: (year, options) => ipcRenderer.invoke('simplefin:syncYear', year, options),

  // ── Generic file dialogs (used by mapping editor CSV export) ───────────
  openFile: () => ipcRenderer.invoke('dialog:openFile'),
  saveFile: (content, defaultName) => ipcRenderer.invoke('dialog:saveFile', { content, defaultName }),
});
