import React, { useState, useEffect } from 'react';
import { parseMappingCSV } from '../utils/vendorMapping.js';
import { confirmDialog } from './confirmDialog.jsx';
import { IMPORTED_SOURCES, SOURCE_TYPES, API_REPLACES } from '../utils/sources.js';

/**
 * Manages the files behind one year.
 *
 * Each source holds a LIST of files rather than a single one: an Israeli card
 * statement arrives one file per month, and a household can have several bank
 * accounts. Files are kept separately so any one of them can be removed later
 * without re-importing the rest; they are merged when the year loads, and rows
 * that two overlapping exports both contain are counted once.
 */

function Spinner() {
  return (
    <svg className="w-4 h-4 animate-spin text-blue-500" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4"/>
    </svg>
  );
}

const API_NAMES = { moneytor: 'Moneytor', teller: 'Teller', simplefin: 'SimpleFIN' };

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString() : '');

/**
 * Connect to Moneytor and pull this year's Israeli transactions from its API.
 * The token is handed to the main process once and never comes back here.
 */
function MoneytorPanel({ year, onSynced }) {
  const [status,  setStatus]  = useState(null);
  const [token,   setToken]   = useState('');
  const [editing, setEditing] = useState(false);
  const [busy,    setBusy]    = useState(null);   // 'save' | 'test' | 'sync'
  const [message, setMessage] = useState(null);
  const [error,   setError]   = useState(null);

  useEffect(() => {
    window.electronAPI.moneytorStatus().then(setStatus).catch((e) => setError(e.message));
  }, []);

  const run = async (kind, fn) => {
    setBusy(kind); setError(null); setMessage(null);
    try { await fn(); }
    catch (e) { setError(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
    finally { setBusy(null); }
  };

  const saveToken = () => run('save', async () => {
    const s = await window.electronAPI.moneytorSetToken(token);
    setToken(''); setEditing(false); setStatus(s);
    const t = await window.electronAPI.moneytorTest();
    setMessage(`Connected · ${t.bankAccounts.length} bank account${t.bankAccounts.length === 1 ? '' : 's'} found`
      + (t.bankAccounts.length ? `: ${t.bankAccounts.map((b) => b.name).join(', ')}` : ''));
  });

  const test = () => run('test', async () => {
    const t = await window.electronAPI.moneytorTest();
    setMessage(`Connection OK · ${t.bankAccounts.length} bank account${t.bankAccounts.length === 1 ? '' : 's'}`
      + (t.bankAccounts.length ? `: ${t.bankAccounts.map((b) => b.name).join(', ')}` : ''));
  });

  const sync = () => run('sync', async () => {
    const r = await window.electronAPI.moneytorSyncYear(year);
    const mine = r.years.find((y) => String(y.year) === String(year));
    const other = r.years.filter((y) => String(y.year) !== String(year))
      .map((y) => `${y.added} new filed under ${y.year}`);
    setMessage(
      `Fetched ${r.fetched.toLocaleString()} rows from ${r.accounts.length} account${r.accounts.length === 1 ? '' : 's'}`
      + (mine ? ` · ${year}: ${mine.total.toLocaleString()} total, ${mine.added.toLocaleString()} new` : ` · nothing dated ${year}`)
      + (other.length ? ` · ${other.join(', ')}` : '')
    );
    setStatus(await window.electronAPI.moneytorStatus());
    onSynced();
  });

  const clear = () => run('save', async () => {
    setStatus(await window.electronAPI.moneytorClearToken());
    setMessage('Token removed. Synced data is kept.');
  });

  if (!status) return null;
  const showInput = !status.hasToken || editing;
  const yearSync  = status.years?.[year];
  const expired   = status.expiresAt && new Date(status.expiresAt) < new Date();

  return (
    <div className="px-4 pb-3 space-y-2">
      {showInput ? (
        <div className="space-y-1.5">
          <div className="flex gap-2">
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && token.trim()) saveToken(); }}
              placeholder="Paste your Moneytor API token"
              autoComplete="off"
              spellCheck={false}
              className="flex-1 text-xs border border-gray-300 rounded-lg px-2.5 py-1.5 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-300"
            />
            <button
              onClick={saveToken}
              disabled={!token.trim() || busy}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {busy === 'save' ? <Spinner /> : null}
              Connect
            </button>
            {editing && (
              <button onClick={() => { setEditing(false); setToken(''); }} className="text-xs text-gray-500 px-1">Cancel</button>
            )}
          </div>
          <p className="text-[11px] text-gray-400">
            Create a token in Moneytor under Settings → API. It is stored encrypted on this computer
            {status.encrypted ? '' : ' (OS encryption unavailable — stored unencrypted)'} and only sent to moneytor.co.il.
          </p>
        </div>
      ) : (
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={sync}
            disabled={!!busy || expired}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {busy === 'sync' ? <Spinner /> : '⟳'}
            {yearSync ? `Re-sync ${year}` : `Sync ${year}`}
          </button>
          <button onClick={test} disabled={!!busy}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border border-gray-300 text-gray-600 hover:bg-gray-100 disabled:opacity-50">
            {busy === 'test' ? <Spinner /> : null}
            Test
          </button>
          <button onClick={() => setEditing(true)} disabled={!!busy} className="text-xs text-gray-500 hover:text-indigo-600 px-1">
            Replace token
          </button>
          <button onClick={clear} disabled={!!busy} className="text-xs text-gray-400 hover:text-red-500 px-1">
            Remove token
          </button>
          <span className={`ml-auto text-[11px] ${expired ? 'text-red-600' : 'text-gray-400'}`}>
            {status.expiresAt ? `${expired ? 'Token expired' : 'Token expires'} ${new Date(status.expiresAt).toLocaleDateString()}` : ''}
          </span>
        </div>
      )}

      {yearSync && !message && (
        <p className="text-[11px] text-gray-500">Last synced {fmtDate(yearSync.syncedAt)}</p>
      )}
      {message && <p className="text-xs text-emerald-600">{message}</p>}
      {error && <p className="text-xs text-red-600 whitespace-pre-line">{error}</p>}
    </div>
  );
}

const cleanError = (e) =>
  String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/**
 * Connect US accounts (Capital One…) through Teller and pull a year.
 *
 * Three one-time steps, then a Sync button:
 *   1. the App ID from the Teller dashboard
 *   2. certificate.pem + private_key.pem from the teller.zip download
 *   3. Connect a bank — Teller's own sign-in window, where the bank login and
 *      any text-message code are entered. Only a token comes back.
 */
function TellerPanel({ year, onSynced }) {
  const [status,  setStatus]  = useState(null);
  const [appId,   setAppId]   = useState('');
  const [busy,    setBusy]    = useState(null);
  const [message, setMessage] = useState(null);
  const [error,   setError]   = useState(null);
  const [needsRepair, setNeedsRepair] = useState([]);   // enrollment ids

  useEffect(() => {
    window.electronAPI.tellerStatus().then(setStatus).catch((e) => setError(cleanError(e)));
  }, []);

  const run = async (kind, fn) => {
    setBusy(kind); setError(null); setMessage(null);
    try { await fn(); }
    catch (e) { setError(cleanError(e)); }
    finally { setBusy(null); }
  };

  const saveAppId = () => run('app', async () => {
    setStatus(await window.electronAPI.tellerSetAppId(appId));
    setAppId('');
  });

  const pickCerts = () => run('cert', async () => {
    const s = await window.electronAPI.tellerPickCertificates();
    if (s) { setStatus(s); setMessage('Certificate saved.'); }
  });

  const connect = (enrollmentId) => run('connect', async () => {
    const r = await window.electronAPI.tellerConnect(enrollmentId);
    setStatus(await window.electronAPI.tellerStatus());
    if (r?.connected) {
      setNeedsRepair((p) => p.filter((id) => id !== enrollmentId));
      setMessage(`${enrollmentId ? 'Reconnected' : 'Connected'} ${r.institution}. Now click Sync ${year}.`);
    } else if (r?.error) setError(r.error);
  });

  const remove = (e) => run('remove', async () => {
    if (!(await confirmDialog(`Disconnect ${e.institution}? Synced data is kept.`, 'Disconnect'))) return;
    setStatus(await window.electronAPI.tellerRemoveEnrollment(e.id));
  });

  const sync = () => run('sync', async () => {
    const r = await window.electronAPI.tellerSyncYear(year);
    setNeedsRepair(r.problems.filter((p) => p.code?.startsWith('enrollment.disconnected')).map((p) => p.enrollmentId));
    setMessage(
      `Fetched ${r.fetched.toLocaleString()} rows from ${r.accounts.length} account${r.accounts.length === 1 ? '' : 's'}`
      + ` (${r.accounts.join(', ')}) · ${year}: ${r.total.toLocaleString()} total, ${r.added.toLocaleString()} new`
    );
    if (r.problems.length) setError(r.problems.map((p) => `${p.institution}: ${p.message}`).join('\n'));
    setStatus(await window.electronAPI.tellerStatus());
    onSynced();
  });

  if (!status) return null;
  const yearSync = status.years?.[year];
  const btn  = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50';
  const main = `${btn} bg-sky-600 text-white hover:bg-sky-700`;
  const alt  = `${btn} border border-gray-300 text-gray-600 hover:bg-gray-100`;

  return (
    <div className="px-4 pb-3 space-y-2">
      {!status.hasAppId && (
        <div className="space-y-1.5">
          <p className="text-[11px] text-gray-500">
            Step 1 of 3 — sign up free at teller.io, then paste the App ID from the Teller dashboard.
          </p>
          <div className="flex gap-2">
            <input
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && appId.trim()) saveAppId(); }}
              placeholder="app_…"
              spellCheck={false}
              className="flex-1 text-xs border border-gray-300 rounded-lg px-2.5 py-1.5 font-mono focus:outline-none focus:ring-2 focus:ring-sky-300"
            />
            <button onClick={saveAppId} disabled={!appId.trim() || !!busy} className={main}>
              {busy === 'app' ? <Spinner /> : null}Save
            </button>
          </div>
        </div>
      )}

      {status.hasAppId && !status.hasCertificate && (
        <div className="space-y-1.5">
          <p className="text-[11px] text-gray-500">
            Step 2 of 3 — unzip the teller.zip Teller downloaded at sign-up and pick both
            certificate.pem and private_key.pem.
          </p>
          <button onClick={pickCerts} disabled={!!busy} className={main}>
            {busy === 'cert' ? <Spinner /> : null}Choose certificate files
          </button>
        </div>
      )}

      {status.hasAppId && status.hasCertificate && (
        <>
          {status.enrollments.length === 0 && (
            <p className="text-[11px] text-gray-500">
              Step 3 of 3 — click Connect, pick your bank and sign in with your usual bank login
              (and the text-message code if it asks). The sign-in is Teller's page; this app only gets a token.
            </p>
          )}

          {status.enrollments.map((e) => (
            <div key={e.id} className="flex items-center gap-2 text-xs bg-white border border-gray-200 rounded-lg px-2.5 py-1.5">
              <span>🏦</span>
              <span className="flex-1 truncate text-gray-700">
                {e.institution}
                <span className="text-gray-400"> · connected {new Date(e.connectedAt).toLocaleDateString()}</span>
              </span>
              <button onClick={() => connect(e.id)} disabled={!!busy}
                className={`px-1 ${needsRepair.includes(e.id) ? 'text-red-600 font-semibold' : 'text-gray-500 hover:text-sky-600'}`}>
                Reconnect
              </button>
              <button onClick={() => remove(e)} disabled={!!busy} className="text-gray-300 hover:text-red-500 px-1">✕</button>
            </div>
          ))}

          <div className="flex items-center gap-2 flex-wrap">
            {status.enrollments.length > 0 && (
              <button onClick={sync} disabled={!!busy} className={main}>
                {busy === 'sync' ? <Spinner /> : '⟳'}
                {yearSync ? `Re-sync ${year}` : `Sync ${year}`}
              </button>
            )}
            <button onClick={() => connect()} disabled={!!busy}
              className={status.enrollments.length ? alt : main}>
              {busy === 'connect' ? <Spinner /> : null}
              {status.enrollments.length ? 'Connect another bank' : 'Connect your bank'}
            </button>
            <button onClick={pickCerts} disabled={!!busy} className="text-xs text-gray-400 hover:text-sky-600 px-1">
              Replace certificate
            </button>
          </div>
        </>
      )}

      {yearSync && !message && (
        <p className="text-[11px] text-gray-500">Last synced {fmtDate(yearSync.syncedAt)}</p>
      )}
      {message && <p className="text-xs text-emerald-600">{message}</p>}
      {error && <p className="text-xs text-red-600 whitespace-pre-line">{error}</p>}
      <p className="text-[11px] text-gray-400">
        Stored encrypted on this computer{status.encrypted ? '' : ' (OS encryption unavailable — stored unencrypted)'}; only sent to teller.io.
      </p>
    </div>
  );
}

/**
 * Connect US accounts through SimpleFIN Bridge and pull a year.
 *
 * Banks are linked on the Bridge's own site (that's where the Capital One
 * sign-in happens). Here the user pastes one Setup Token, which is exchanged
 * once for an access link kept encrypted in the main process.
 */
function SimpleFINPanel({ year, onSynced }) {
  const [status,  setStatus]  = useState(null);
  const [token,   setToken]   = useState('');
  const [busy,    setBusy]    = useState(null);
  const [message, setMessage] = useState(null);
  const [error,   setError]   = useState(null);

  useEffect(() => {
    window.electronAPI.simplefinStatus().then(setStatus).catch((e) => setError(cleanError(e)));
  }, []);

  const run = async (kind, fn) => {
    setBusy(kind); setError(null); setMessage(null);
    try { await fn(); }
    catch (e) { setError(cleanError(e)); }
    finally { setBusy(null); }
  };

  const describe = (t) => {
    if (!t.accounts.length) return 'Connected, but SimpleFIN has no accounts yet — add Capital One on the SimpleFIN site (it can take up to a day to show up).';
    return `Connected · ${t.accounts.length} account${t.accounts.length === 1 ? '' : 's'}: `
      + t.accounts.map((a) => [a.institution, a.name].filter(Boolean).join(' ')).join(', ');
  };

  const claim = () => run('claim', async () => {
    setStatus(await window.electronAPI.simplefinClaim(token));
    setToken('');
    const t = await window.electronAPI.simplefinTest();
    setMessage(describe(t));
    if (t.messages.length) setError(t.messages.join('\n'));
  });

  const test = () => run('test', async () => {
    const t = await window.electronAPI.simplefinTest();
    setMessage(describe(t));
    if (t.messages.length) setError(t.messages.join('\n'));
  });

  const sync = () => run('sync', async () => {
    const r = await window.electronAPI.simplefinSyncYear(year);
    setMessage(
      `Fetched ${r.fetched.toLocaleString()} ${year} rows from ${r.accounts.length} account${r.accounts.length === 1 ? '' : 's'}`
      + (r.accounts.length ? ` (${r.accounts.join(', ')})` : '')
      + ` · ${r.total.toLocaleString()} total, ${r.added.toLocaleString()} new`
      + (r.earliest ? ` · history from ${new Date(r.earliest).toLocaleDateString()}` : '')
      + ` · ${r.requests} request${r.requests === 1 ? '' : 's'} used`
    );
    if (r.messages.length) setError(r.messages.join('\n'));
    setStatus(await window.electronAPI.simplefinStatus());
    onSynced();
  });

  const forget = () => run('forget', async () => {
    if (!(await confirmDialog('Disconnect this app from SimpleFIN? Synced data is kept.', 'Disconnect'))) return;
    setStatus(await window.electronAPI.simplefinForget());
    setMessage('Disconnected. Also disable the app under "Apps" on the SimpleFIN site.');
  });

  if (!status) return null;
  const yearSync = status.years?.[year];
  const btn  = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50';
  const main = `${btn} bg-sky-600 text-white hover:bg-sky-700`;
  const alt  = `${btn} border border-gray-300 text-gray-600 hover:bg-gray-100`;

  return (
    <div className="px-4 pb-3 space-y-2">
      {!status.connected ? (
        <div className="space-y-1.5">
          <p className="text-[11px] text-gray-500">
            On the SimpleFIN site: add Capital One under “New connection” (you sign in to Capital One there),
            then click “New app connection” and copy the Setup Token. Paste it here — it works once.
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && token.trim()) claim(); }}
              placeholder="Paste the SimpleFIN setup token"
              autoComplete="off"
              spellCheck={false}
              className="flex-1 text-xs border border-gray-300 rounded-lg px-2.5 py-1.5 font-mono focus:outline-none focus:ring-2 focus:ring-sky-300"
            />
            <button onClick={claim} disabled={!token.trim() || !!busy} className={main}>
              {busy === 'claim' ? <Spinner /> : null}Connect
            </button>
          </div>
          <button onClick={() => window.electronAPI.simplefinOpenSite()} className="text-xs text-sky-600 hover:underline">
            Open the SimpleFIN site ↗
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={sync} disabled={!!busy} className={main}>
            {busy === 'sync' ? <Spinner /> : '⟳'}
            {yearSync ? `Re-sync ${year}` : `Sync ${year}`}
          </button>
          <button onClick={test} disabled={!!busy} className={alt}>
            {busy === 'test' ? <Spinner /> : null}Show accounts
          </button>
          <button onClick={() => window.electronAPI.simplefinOpenSite()} className="text-xs text-gray-500 hover:text-sky-600 px-1">
            SimpleFIN site ↗
          </button>
          <button onClick={forget} disabled={!!busy} className="text-xs text-gray-400 hover:text-red-500 px-1">
            Disconnect
          </button>
        </div>
      )}

      {yearSync && !message && (
        <p className="text-[11px] text-gray-500">Last synced {fmtDate(yearSync.syncedAt)}</p>
      )}
      {message && <p className="text-xs text-emerald-600">{message}</p>}
      {error && <p className="text-xs text-amber-700 whitespace-pre-line">{error}</p>}
      <p className="text-[11px] text-gray-400">
        About 24 requests a day are allowed; a full-year sync uses 5. Stored encrypted on this computer
        {status.encrypted ? '' : ' (OS encryption unavailable — stored unencrypted)'}; only sent to simplefin.org.
      </p>
    </div>
  );
}

export default function YearFilesEditor({ year, yearInfo, onClose, onUpdated, mergeInfo }) {
  const [files,       setFiles]       = useState(yearInfo?.files ?? {});
  const [loading,     setLoading]     = useState(null); // source type currently importing
  const [errors,      setErrors]      = useState({});
  const [results,     setResults]     = useState({});   // type -> summary line
  const [mappingName, setMappingName] = useState(null);
  // Which sources count toward this year's totals (the main process resolves defaults)
  const [enabled,     setEnabled]     = useState(yearInfo?.enabledSources ?? []);

  // Close on Escape
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  // Always show what is actually on disk
  const refresh = async () => {
    const list = await window.electronAPI.listYears();
    const info = list.find((y) => y.year === String(year));
    if (info) { setFiles(info.files ?? {}); setEnabled(info.enabledSources ?? []); }
  };
  useEffect(() => { refresh().catch(() => {}); }, [year]);

  const isEnabled = (type) => enabled.includes(type);

  const toggleSource = async (type) => {
    const present = SOURCE_TYPES.filter((t) => (files[t] ?? []).length > 0);
    const on  = present.filter(isEnabled);
    const nextOn = on.includes(type) ? on.filter((t) => t !== type) : [...on, type];
    // Saved as the off-list so a source that gains files later is counted.
    const off = SOURCE_TYPES.filter((t) => !nextOn.includes(t) && present.includes(t));
    setEnabled(nextOn);
    await window.electronAPI.saveDisabledSources(year, off);
    onUpdated();
  };

  const handleSynced = async () => { await refresh(); onUpdated(); };

  const handleAdd = async (type) => {
    setLoading(type);
    setErrors((p)  => ({ ...p, [type]: null }));
    setResults((p) => ({ ...p, [type]: null }));

    try {
      const result = await window.electronAPI.addSourceFiles(year, type);
      if (!result) { setLoading(null); return; }   // picker cancelled

      const { imported, errors: failed, filedElsewhere } = result;

      if (imported.length) {
        const rows  = imported.reduce((n, f) => n + (f.rows || 0), 0);
        // Rows dated to another year are filed there instead — a January card
        // statement carries December's purchases.
        const other = Object.entries(filedElsewhere ?? {})
          .map(([y, n]) => `${n} row${n === 1 ? '' : 's'} filed under ${y}`)
          .join(', ');

        setResults((p) => ({
          ...p,
          [type]: `Added ${imported.length} file${imported.length === 1 ? '' : 's'} · ${rows.toLocaleString()} rows`
            + (other ? ` · ${other}` : ''),
        }));
      }
      if (failed.length) {
        setErrors((p) => ({
          ...p,
          [type]: failed.map((f) => `${f.name}: ${f.message}`).join('\n'),
        }));
      }

      setFiles(await window.electronAPI.listSourceFiles(year));
      if (imported.length) onUpdated();
    } catch (err) {
      setErrors((p) => ({ ...p, [type]: err.message }));
    } finally {
      setLoading(null);
    }
  };

  const handleRemove = async (type, file) => {
    try {
      await window.electronAPI.removeSourceFile(year, type, file.id);
      setFiles(await window.electronAPI.listSourceFiles(year));
      setResults((p) => ({ ...p, [type]: `Removed ${file.name}` }));
      onUpdated();
    } catch (err) {
      setErrors((p) => ({ ...p, [type]: err.message }));
    }
  };

  const handleMapping = async () => {
    setLoading('mapping');
    setErrors((p) => ({ ...p, mapping: null }));
    try {
      const result = await window.electronAPI.pickFile(year, 'mapping');
      if (!result) { setLoading(null); return; }
      await window.electronAPI.saveMappings(year, parseMappingCSV(result.content));
      setMappingName(result.fileName);
      onUpdated();
    } catch (err) {
      setErrors((p) => ({ ...p, mapping: err.message }));
    } finally {
      setLoading(null);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-6"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <div>
            <h2 className="text-base font-bold text-gray-900">{year} Files</h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Add as many files per source as you like — CSV, XLS or XLSX
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg p-1.5 transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12"/>
            </svg>
          </button>
        </div>

        {/* Sources */}
        <div className="p-6 space-y-3 overflow-y-auto">
          {IMPORTED_SOURCES.map((slot) => {
            const list      = files[slot.type] ?? [];
            const present   = list.length > 0;
            const isLoading = loading === slot.type;
            const included  = isEnabled(slot.type);
            const supersededBy = Object.entries(API_REPLACES)
              .find(([api, list]) => list.includes(slot.type) && (files[api] ?? []).length > 0)?.[0];

            return (
              <div
                key={slot.type}
                className={`rounded-xl border transition-all ${
                  present ? 'border-emerald-300 bg-emerald-50/50' : 'border-gray-200 bg-gray-50'
                }`}
              >
                <div className="flex items-center gap-4 px-4 py-3">
                  <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 text-lg ${
                    present ? 'bg-emerald-500' : 'bg-gray-200'
                  }`}>
                    {present
                      ? <span className="text-white text-sm font-bold">{list.length}</span>
                      : slot.icon}
                  </div>

                  <div className="flex-1 min-w-0">
                    <span className={`text-sm font-semibold ${present ? 'text-emerald-700' : 'text-gray-700'}`}>
                      {slot.label}
                    </span>
                    <div className="text-xs text-gray-400 mt-0.5 truncate">
                      {results[slot.type]
                        ? <span className="text-emerald-600">{results[slot.type]}</span>
                        : slot.desc}
                    </div>
                  </div>

                  {present && (
                    <label
                      className="flex items-center gap-1.5 text-[11px] text-gray-500 cursor-pointer select-none flex-shrink-0"
                      title={included ? 'Counted in this year\'s totals' : 'Kept on disk but not counted'}
                    >
                      <input
                        type="checkbox"
                        checked={included}
                        onChange={() => toggleSource(slot.type)}
                        className="accent-emerald-600"
                      />
                      {included ? 'Included' : 'Off'}
                    </label>
                  )}

                  {!slot.api && (
                    <button
                      onClick={() => handleAdd(slot.type)}
                      disabled={isLoading}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex-shrink-0 bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {isLoading ? <Spinner /> : <PlusIcon />}
                      Add files
                    </button>
                  )}
                </div>

                {present && included && supersededBy && (
                  <p className="text-[11px] text-gray-400 px-4 pb-2 -mt-1">
                    Used up to where {API_NAMES[supersededBy]}'s history starts; {API_NAMES[supersededBy]} takes over from there.
                  </p>
                )}

                {slot.type === 'moneytor' && <MoneytorPanel year={year} onSynced={handleSynced} />}
                {slot.type === 'teller'    && <TellerPanel    year={year} onSynced={handleSynced} />}
                {slot.type === 'simplefin' && <SimpleFINPanel year={year} onSynced={handleSynced} />}

                {/* One row per imported file */}
                {present && (
                  <ul className="px-4 pb-3 space-y-1">
                    {list.map((f) => (
                      <li
                        key={f.id}
                        className="flex items-center gap-2 text-xs bg-white border border-gray-200 rounded-lg px-2.5 py-1.5"
                      >
                        <span className="text-gray-400">{f.api ? '🔌' : '📄'}</span>
                        <span className="flex-1 truncate text-gray-700" title={f.name}>
                          {f.name}
                          {f.syncedAt && <span className="text-gray-400"> · {fmtDate(f.syncedAt)}</span>}
                        </span>
                        <button
                          onClick={() => handleRemove(slot.type, f)}
                          title={f.api ? 'Delete the synced data for this year' : 'Remove this file'}
                          className="text-gray-300 hover:text-red-500 transition-colors px-1"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12"/>
                          </svg>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {errors[slot.type] && (
                  <p className="text-xs text-red-600 whitespace-pre-line px-4 pb-3">{errors[slot.type]}</p>
                )}
              </div>
            );
          })}

          {/* Vendor mapping — still a single file */}
          <div className="rounded-xl border border-gray-200 bg-gray-50">
            <div className="flex items-center gap-4 px-4 py-3">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 text-lg ${
                yearInfo?.hasMappings ? 'bg-emerald-500 text-white' : 'bg-gray-200'
              }`}>
                🔀
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold text-gray-700">Vendor Mapping Override</span>
                  <span className="text-[10px] bg-gray-200 text-gray-500 px-1.5 py-0.5 rounded-full uppercase tracking-wide font-medium">
                    optional
                  </span>
                </div>
                <div className="text-xs text-gray-400 mt-0.5 truncate">
                  {mappingName
                    ? <span className="text-emerald-600">✓ {mappingName}</span>
                    : 'Replaces the saved mapping rules for this year'}
                </div>
              </div>
              <button
                onClick={handleMapping}
                disabled={loading === 'mapping'}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium flex-shrink-0 border border-gray-300 text-gray-600 hover:bg-gray-100 disabled:opacity-50"
              >
                {loading === 'mapping' ? <Spinner /> : null}
                Upload
              </button>
            </div>
            {errors.mapping && <p className="text-xs text-red-600 px-4 pb-3">{errors.mapping}</p>}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 pb-5 pt-2 border-t border-gray-100">
          {mergeInfo && (
            <p className="text-xs text-gray-500 mb-3 text-center">
              {mergeInfo.transactions.toLocaleString()} transactions from {mergeInfo.files}{' '}
              file{mergeInfo.files === 1 ? '' : 's'}
              {mergeInfo.handoffs?.map((h) => (
                <span key={h.api} className="block text-gray-400">
                  {API_NAMES[h.api]} used from {h.from}; files before that
                </span>
              ))}
              {mergeInfo.duplicates > 0 && (
                <span className="text-amber-600">
                  {' '}· {mergeInfo.duplicates.toLocaleString()} duplicate
                  {mergeInfo.duplicates === 1 ? '' : 's'} skipped
                </span>
              )}
            </p>
          )}
          <button
            onClick={onClose}
            className="w-full py-2.5 rounded-xl text-sm font-semibold bg-gray-900 hover:bg-gray-700 text-white transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
