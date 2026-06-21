import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';

const API = '/api';

const statusColors = {
  'En cours': 'bg-blue-100 text-blue-800',
  'Gagne': 'bg-green-100 text-green-800',
  'Perdu': 'bg-red-100 text-red-800',
  'Partiel': 'bg-amber-100 text-amber-800',
};

// Seuil de relance (jours). Stocké en localStorage pour être ajustable.
const DEFAULT_THRESHOLD = 14;

// Nombre de jours entre une date ISO (YYYY-MM-DD) et aujourd'hui.
const daysSince = (isoDate) => {
  if (!isoDate) return null;
  const d = new Date(isoDate + 'T00:00:00');
  if (isNaN(d)) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.floor((today - d) / 86400000);
};

// Calcule l'état de relance d'une offre "En cours".
// Référence = dernière relance si elle existe, sinon date d'envoi.
function followupInfo(offer, threshold) {
  if (offer.status !== 'En cours') return { relevant: false };
  const refDate = offer.last_followup || offer.date;
  const age = daysSince(refDate);
  if (age === null) return { relevant: true, age: null, level: 'unknown', refDate: null };
  let level = 'ok';
  if (age >= threshold * 2) level = 'urgent';
  else if (age >= threshold) level = 'due';
  return {
    relevant: true,
    age,
    level,
    refDate,
    sinceFollowup: !!offer.last_followup,
  };
}

export default function Dashboard() {
  const [offers, setOffers] = useState([]);
  const [clients, setClients] = useState([]);
  const [filter, setFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState({});
  const [partialModal, setPartialModal] = useState(null); // { offer, lines, accepted: Set<id> }
  const [followupModal, setFollowupModal] = useState(null); // { offer, history: [], date, channel, note }
  const [threshold, setThreshold] = useState(() => {
    const v = parseInt(localStorage.getItem('followupThreshold') || '', 10);
    return isNaN(v) ? DEFAULT_THRESHOLD : v;
  });
  const [showFollowups, setShowFollowups] = useState(true);

  const updateThreshold = (v) => {
    const n = Math.max(1, parseInt(v, 10) || DEFAULT_THRESHOLD);
    setThreshold(n);
    localStorage.setItem('followupThreshold', String(n));
  };

  const load = () => {
    setLoading(true);
    Promise.all([
      fetch(`${API}/offers`).then(r => r.json()),
      fetch(`${API}/clients`).then(r => r.json()),
    ]).then(([o, c]) => {
      setOffers(o);
      setClients(c);
    }).catch(err => console.error(err))
    .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const resetFilters = () => {
    setFilter(''); setTypeFilter(''); setClientFilter('');
    setMonthFilter(''); setDateFrom(''); setDateTo('');
  };

  const buildFiltersQuery = () => {
    const params = new URLSearchParams();
    if (filter) params.set('status', filter);
    if (typeFilter) params.set('type', typeFilter);
    if (clientFilter) params.set('client_id', clientFilter);
    if (monthFilter) params.set('month', monthFilter);
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    return params.toString();
  };

  const exportXlsx = () => {
    const qs = buildFiltersQuery();
    window.location.href = `${API}/offers/export${qs ? '?' + qs : ''}`;
  };

  const exportStatsPdf = () => {
    const qs = buildFiltersQuery();
    window.open(`${API}/offers/stats-pdf${qs ? '?' + qs : ''}`, '_blank');
  };

  const changeStatus = async (id, status) => {
    const offer = offers.find(o => o.id === id);
    if (status === 'Partiel') {
      // Fetch full offer with lines and open modal
      const res = await fetch(`${API}/offers/${id}`);
      const data = await res.json();
      const previouslyAccepted = (() => {
        try { return new Set((JSON.parse(data.accepted_line_ids || '[]') || []).map(String)); }
        catch { return new Set(); }
      })();
      const productLines = (data.lines || []).filter(l => !l.is_discount);
      const initialAccepted = previouslyAccepted.size > 0
        ? new Set(productLines.filter(l => previouslyAccepted.has(String(l.id))).map(l => l.id))
        : new Set(productLines.map(l => l.id));
      setPartialModal({ offer: data, lines: data.lines || [], accepted: initialAccepted });
      return;
    }
    const body = { status };
    if (status === 'Gagne') body.won_amount = offer.total_ht;
    if (status !== 'Gagne') body.won_amount = 0;
    await fetch(`${API}/offers/${id}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    load();
  };

  // Compute won amount preview client-side using the same rule as backend
  const computeAcceptedAmount = (lines, acceptedSet) => {
    let subtotalAll = 0, subtotalAccepted = 0;
    for (const l of lines) {
      if (l.is_discount) continue;
      const lt = (l.quantity || 0) * (l.unit_price || 0);
      subtotalAll += lt;
      if (acceptedSet.has(l.id)) subtotalAccepted += lt;
    }
    if (subtotalAll === 0) return 0;
    const ratio = subtotalAccepted / subtotalAll;
    let total = subtotalAccepted;
    for (const l of lines) {
      if (!l.is_discount) continue;
      if (l.discount_type === 'percent') {
        total -= subtotalAccepted * ((l.unit_price || 0) / 100);
      } else {
        total -= (l.unit_price || 0) * ratio;
      }
    }
    return Math.max(0, total);
  };

  const togglePartialLine = (lineId) => {
    setPartialModal(m => {
      const acc = new Set(m.accepted);
      if (acc.has(lineId)) acc.delete(lineId); else acc.add(lineId);
      return { ...m, accepted: acc };
    });
  };

  const savePartial = async () => {
    const { offer, accepted } = partialModal;
    const body = { status: 'Partiel', accepted_line_ids: Array.from(accepted) };
    const res = await fetch(`${API}/offers/${offer.id}/status`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (!res.ok) {
      const data = await res.json();
      return alert('Erreur: ' + (data.error || 'Erreur inconnue'));
    }
    setPartialModal(null);
    load();
  };

  const duplicate = async (id) => {
    const res = await fetch(`${API}/offers/${id}/duplicate`, { method: 'POST' });
    const data = await res.json();
    alert(`Offre dupliquee : ${data.offer_number}`);
    load();
  };

  const newVersion = async (id) => {
    const res = await fetch(`${API}/offers/${id}/new-version`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) return alert('Erreur: ' + (data.error || 'Erreur inconnue'));
    window.location.href = `/edit/${data.id}`;
  };

  const download = (id) => {
    window.open(`${API}/generate/${id}`, '_blank');
  };

  const deleteOffer = async (id) => {
    if (!confirm('Supprimer cette offre ?')) return;
    const res = await fetch(`${API}/offers/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json();
      return alert('Erreur: ' + (data.error || 'Erreur inconnue'));
    }
    load();
  };

  const toggleExpand = (offerNumber) => {
    setExpanded(prev => ({ ...prev, [offerNumber]: !prev[offerNumber] }));
  };

  // Ouvre la modale du journal des relances pour une offre
  const openFollowups = async (offer) => {
    const res = await fetch(`${API}/offers/${offer.id}/followups`);
    const history = res.ok ? await res.json() : [];
    setFollowupModal({
      offer,
      history,
      date: new Date().toISOString().split('T')[0],
      channel: 'email',
      note: '',
    });
  };

  const saveFollowup = async () => {
    const { offer, date, channel, note } = followupModal;
    const res = await fetch(`${API}/offers/${offer.id}/followups`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, channel, note }),
    });
    if (!res.ok) {
      const data = await res.json();
      return alert('Erreur: ' + (data.error || 'Erreur inconnue'));
    }
    // Recharge l'historique de la modale + le tableau
    const histRes = await fetch(`${API}/offers/${offer.id}/followups`);
    const history = histRes.ok ? await histRes.json() : [];
    setFollowupModal(m => ({ ...m, history, note: '' }));
    load();
  };

  const deleteFollowup = async (followupId) => {
    const { offer } = followupModal;
    await fetch(`${API}/offers/${offer.id}/followups/${followupId}`, { method: 'DELETE' });
    const histRes = await fetch(`${API}/offers/${offer.id}/followups`);
    const history = histRes.ok ? await histRes.json() : [];
    setFollowupModal(m => ({ ...m, history }));
    load();
  };

  // Group offers by offer_number
  const grouped = {};
  for (const o of offers) {
    if (!grouped[o.offer_number]) grouped[o.offer_number] = [];
    grouped[o.offer_number].push(o);
  }
  for (const key of Object.keys(grouped)) {
    grouped[key].sort((a, b) => parseInt(b.revision) - parseInt(a.revision));
  }

  // Sort groups by latest version date
  const offerNumbers = Object.keys(grouped).sort((a, b) => {
    const latestA = grouped[a][0];
    const latestB = grouped[b][0];
    return (latestB.date || '').localeCompare(latestA.date || '') || b.localeCompare(a);
  });

  // Apply all filters on the latest version of each group
  const filteredNumbers = offerNumbers.filter(num => {
    const latest = grouped[num][0];
    if (filter && latest.status !== filter) return false;
    if (typeFilter && (latest.offer_type || 'offre') !== typeFilter) return false;
    if (clientFilter && String(latest.client_id) !== String(clientFilter)) return false;
    if (monthFilter && !(latest.date || '').startsWith(monthFilter)) return false;
    if (dateFrom && (latest.date || '') < dateFrom) return false;
    if (dateTo && (latest.date || '') > dateTo) return false;
    return true;
  });

  // Recompute stats from filtered set (latest version per group)
  // Partiel: won_amount va dans gagne, (total_ht - won_amount) va dans perdu.
  const stats = { gagne: 0, perdu: 0, en_cours: 0, counts: {} };
  for (const num of filteredNumbers) {
    const l = grouped[num][0];
    stats.counts[l.status] = (stats.counts[l.status] || 0) + 1;
    if (l.status === 'Gagne') stats.gagne += l.won_amount || 0;
    else if (l.status === 'Perdu') stats.perdu += l.total_ht || 0;
    else if (l.status === 'En cours') stats.en_cours += l.total_ht || 0;
    else if (l.status === 'Partiel') {
      stats.gagne += l.won_amount || 0;
      stats.perdu += Math.max(0, (l.total_ht || 0) - (l.won_amount || 0));
    }
  }

  // Offres "En cours" à relancer (seuil dépassé), triées par âge décroissant
  const followupList = filteredNumbers
    .map(num => grouped[num][0])
    .map(o => ({ offer: o, info: followupInfo(o, threshold) }))
    .filter(x => x.info.relevant && (x.info.level === 'due' || x.info.level === 'urgent'))
    .sort((a, b) => (b.info.age || 0) - (a.info.age || 0));

  const urgentCount = followupList.filter(x => x.info.level === 'urgent').length;

  const fmt = (n) => (n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

  // Badge âge/relance pour la colonne du tableau
  const renderAge = (o) => {
    const info = followupInfo(o, threshold);
    if (!info.relevant) return <span className="text-gray-300">—</span>;
    if (info.age === null) return <span className="text-xs text-gray-400 italic">pas de date</span>;
    const colors = {
      ok: 'bg-green-50 text-green-700',
      due: 'bg-amber-100 text-amber-800',
      urgent: 'bg-red-100 text-red-800',
    };
    return (
      <div className="flex flex-col items-start gap-0.5">
        <span className={`text-[11px] px-1.5 py-0.5 rounded font-medium ${colors[info.level] || ''}`}>
          {info.age} j
        </span>
        {o.followup_count > 0 && (
          <span className="text-[10px] text-gray-400">
            {o.followup_count}× · {o.last_followup}
          </span>
        )}
      </div>
    );
  };

  const renderType = (o) => {
    const t = o.offer_type || 'offre';
    if (t === 'bon_commande') {
      return (
        <div>
          <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-purple-100 text-purple-800">BC</span>
          {o.intervention_dates && <div className="text-[11px] text-gray-500 mt-0.5">{o.intervention_dates}</div>}
        </div>
      );
    }
    return <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-gray-100 text-gray-700">Offre</span>;
  };

  const actionButtons = (o, showNewVersion = true) => (
    <div className="flex gap-1 justify-center flex-wrap">
      <Link to={`/edit/${o.id}`} className="px-2 py-1 text-xs bg-gray-100 hover:bg-gray-200 rounded">Editer</Link>
      {showNewVersion && (
        <button onClick={() => newVersion(o.id)} className="px-2 py-1 text-xs bg-amber-100 hover:bg-amber-200 text-amber-800 rounded" title="Nouvelle version">v+</button>
      )}
      {o.status === 'En cours' && (
        <button onClick={() => openFollowups(o)} className="px-2 py-1 text-xs bg-orange-100 hover:bg-orange-200 text-orange-800 rounded" title="Journal des relances">Relance</button>
      )}
      <button onClick={() => duplicate(o.id)} className="px-2 py-1 text-xs bg-gray-100 hover:bg-gray-200 rounded">Dupli.</button>
      <button onClick={() => download(o.id)} className="px-2 py-1 text-xs bg-bwt-blue text-white hover:bg-blue-700 rounded">Word</button>
      <button onClick={() => deleteOffer(o.id)} className="px-2 py-1 text-xs bg-red-100 hover:bg-red-200 text-red-700 rounded">Suppr.</button>
    </div>
  );

  const renderGroup = (num) => {
    const versions = grouped[num];
    const latest = versions[0];
    const hasMultipleVersions = versions.length > 1;
    const isExpanded = expanded[num];

    if (!hasMultipleVersions) {
      // Single version: flat row
      return (
        <tr key={latest.id} className="hover:bg-gray-50">
          <td className="px-3 py-2 font-mono text-xs">{num}-{latest.revision}</td>
          <td className="px-3 py-2">{latest.client_name} <span className="text-xs text-gray-400">{latest.client_language?.toUpperCase()}</span></td>
          <td className="px-3 py-2 text-gray-600 max-w-[200px] truncate">{latest.client_reference}</td>
          <td className="px-3 py-2">{renderType(latest)}</td>
          <td className="px-3 py-2 text-gray-600">{latest.date}</td>
          <td className="px-3 py-2">{renderAge(latest)}</td>
          <td className="px-3 py-2 text-right font-medium">
            {fmt(latest.total_ht)}
            {latest.status === 'Partiel' && (
              <div className="text-[11px] text-amber-700 font-normal">{fmt(latest.won_amount)} gagne</div>
            )}
          </td>
          <td className="px-3 py-2 text-center">
            <select value={latest.status} onChange={e => changeStatus(latest.id, e.target.value)}
              className={`text-xs px-2 py-1 rounded-full font-medium border-0 cursor-pointer ${statusColors[latest.status] || ''}`}>
              <option>En cours</option>
              <option>Gagne</option>
              <option>Partiel</option>
              <option>Perdu</option>
            </select>
          </td>
          <td className="px-3 py-2 text-center">{actionButtons(latest)}</td>
        </tr>
      );
    }

    // Multiple versions: group header + sub-rows
    const rows = [];

    // Group header row
    rows.push(
      <tr key={`header-${num}`} className="bg-gray-50/80 cursor-pointer hover:bg-gray-100" onClick={() => toggleExpand(num)}>
        <td className="px-3 py-2 font-mono text-xs font-semibold">
          <span className="mr-1.5 text-gray-400 inline-block w-4 text-center">{isExpanded ? '▼' : '▶'}</span>
          {num}
          <span className="ml-2 text-xs font-normal text-gray-400 bg-gray-200 px-1.5 py-0.5 rounded">{versions.length} versions</span>
        </td>
        <td className="px-3 py-2 font-medium">{latest.client_name} <span className="text-xs text-gray-400">{latest.client_language?.toUpperCase()}</span></td>
        <td className="px-3 py-2 text-gray-600 max-w-[200px] truncate">{latest.client_reference}</td>
        <td className="px-3 py-2">{renderType(latest)}</td>
        <td className="px-3 py-2 text-gray-600">{latest.date}</td>
        <td className="px-3 py-2">{renderAge(latest)}</td>
        <td className="px-3 py-2 text-right font-medium">
          {fmt(latest.total_ht)}
          {latest.status === 'Partiel' && (
            <div className="text-[11px] text-amber-700 font-normal">{fmt(latest.won_amount)} gagne</div>
          )}
        </td>
        <td className="px-3 py-2 text-center">
          <span className={`text-xs px-2 py-1 rounded-full font-medium ${statusColors[latest.status] || ''}`}>{latest.status}</span>
        </td>
        <td className="px-3 py-2 text-center">
          <button onClick={(e) => { e.stopPropagation(); newVersion(latest.id); }}
            className="px-2 py-1 text-xs bg-amber-100 hover:bg-amber-200 text-amber-800 rounded" title="Nouvelle version">v+</button>
        </td>
      </tr>
    );

    // Sub-rows (all versions, visible when expanded)
    if (isExpanded) {
      versions.forEach((v, i) => {
        const isLatest = i === 0;
        rows.push(
          <tr key={v.id} className={`hover:bg-gray-50 ${isLatest ? 'bg-blue-50/30' : ''}`}>
            <td className="px-3 py-1.5 font-mono text-xs pl-10">
              <span className="text-gray-300 mr-1">└</span>
              <span className={isLatest ? 'font-semibold' : 'text-gray-500'}>
                v{v.revision}
              </span>
              {isLatest && <span className="ml-1.5 text-[10px] text-blue-500 font-medium">actuelle</span>}
            </td>
            <td className="px-3 py-1.5"></td>
            <td className="px-3 py-1.5 text-gray-500 text-xs max-w-[200px] truncate">{v.client_reference}</td>
            <td className="px-3 py-1.5">{renderType(v)}</td>
            <td className="px-3 py-1.5 text-gray-500 text-xs">{v.date}</td>
            <td className="px-3 py-1.5">{isLatest ? renderAge(v) : <span className="text-gray-300">—</span>}</td>
            <td className="px-3 py-1.5 text-right text-xs">
              {fmt(v.total_ht)}
              {v.status === 'Partiel' && (
                <div className="text-[10px] text-amber-700">{fmt(v.won_amount)} gagne</div>
              )}
            </td>
            <td className="px-3 py-1.5 text-center">
              <select value={v.status} onChange={e => changeStatus(v.id, e.target.value)}
                className={`text-[11px] px-1.5 py-0.5 rounded-full font-medium border-0 cursor-pointer ${statusColors[v.status] || ''}`}>
                <option>En cours</option>
                <option>Gagne</option>
                <option>Partiel</option>
                <option>Perdu</option>
              </select>
            </td>
            <td className="px-3 py-1.5 text-center">{actionButtons(v, false)}</td>
          </tr>
        );
      });
    }

    return rows;
  };

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-800 mb-6">Tableau de bord</h2>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="bg-green-50 border border-green-200 rounded-lg p-4">
          <p className="text-sm text-green-600 font-medium">Gagne</p>
          <p className="text-2xl font-bold text-green-700">{fmt(stats.gagne)}</p>
          <p className="text-xs text-green-500">{stats.counts['Gagne'] || 0} offres</p>
        </div>
        <div className="bg-red-50 border border-red-200 rounded-lg p-4">
          <p className="text-sm text-red-600 font-medium">Perdu</p>
          <p className="text-2xl font-bold text-red-700">{fmt(stats.perdu)}</p>
          <p className="text-xs text-red-500">{stats.counts['Perdu'] || 0} offres</p>
        </div>
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
          <p className="text-sm text-blue-600 font-medium">En cours</p>
          <p className="text-2xl font-bold text-blue-700">{fmt(stats.en_cours)}</p>
          <p className="text-xs text-blue-500">{stats.counts['En cours'] || 0} offres</p>
        </div>
      </div>

      {/* Relances à faire */}
      <div className="bg-white rounded-lg shadow mb-6 border-l-4 border-orange-400">
        <div className="flex items-center justify-between px-4 py-3 cursor-pointer" onClick={() => setShowFollowups(s => !s)}>
          <div className="flex items-center gap-3">
            <span className="text-gray-400 text-xs">{showFollowups ? '▼' : '▶'}</span>
            <h3 className="font-semibold text-gray-800">Relances à faire</h3>
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${followupList.length ? 'bg-orange-100 text-orange-800' : 'bg-gray-100 text-gray-500'}`}>
              {followupList.length} offre{followupList.length > 1 ? 's' : ''}
            </span>
            {urgentCount > 0 && (
              <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-red-100 text-red-800">
                {urgentCount} urgent{urgentCount > 1 ? 's' : ''}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-gray-500" onClick={e => e.stopPropagation()}>
            <label>Seuil de relance :</label>
            <input type="number" min="1" value={threshold} onChange={e => updateThreshold(e.target.value)}
              className="w-16 border border-gray-300 rounded px-2 py-1 text-sm" />
            <span>jours</span>
          </div>
        </div>
        {showFollowups && (
          <div className="px-4 pb-3">
            {followupList.length === 0 ? (
              <p className="text-sm text-gray-400 py-2">Aucune relance en attente. 🎉</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {followupList.map(({ offer, info }) => (
                  <div key={offer.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className={`text-[11px] px-2 py-0.5 rounded font-medium shrink-0 ${info.level === 'urgent' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>
                      {info.age} j
                    </span>
                    <span className="font-mono text-xs text-gray-500 shrink-0 w-32">{offer.offer_number}-{offer.revision}</span>
                    <span className="font-medium text-gray-800 truncate flex-1">{offer.client_name}</span>
                    <span className="text-gray-500 text-xs truncate hidden sm:block flex-1">{offer.client_reference}</span>
                    <span className="text-gray-600 text-xs shrink-0 hidden md:block">{fmt(offer.total_ht)}</span>
                    <span className="text-[11px] text-gray-400 shrink-0 hidden lg:block">
                      {offer.followup_count > 0 ? `${offer.followup_count}× · ${offer.last_followup}` : `envoyé ${offer.date}`}
                    </span>
                    <button onClick={() => openFollowups(offer)}
                      className="px-2 py-1 text-xs bg-orange-100 hover:bg-orange-200 text-orange-800 rounded shrink-0">
                      Relancer
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-lg shadow p-3 mb-4 space-y-3">
        <div className="flex gap-2 flex-wrap items-center">
          <span className="text-xs font-medium text-gray-500 mr-1">Statut:</span>
          {['', 'En cours', 'Gagne', 'Partiel', 'Perdu'].map(s => (
            <button key={s} onClick={() => setFilter(s)}
              className={`px-3 py-1.5 rounded text-sm ${filter === s ? 'bg-bwt-blue text-white' : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
              {s || 'Tous'}
            </button>
          ))}
          <span className="text-xs font-medium text-gray-500 ml-3 mr-1">Type:</span>
          {[['', 'Tous'], ['offre', "Demande d'offre"], ['bon_commande', 'Bon de commande']].map(([v, lbl]) => (
            <button key={v} onClick={() => setTypeFilter(v)}
              className={`px-3 py-1.5 rounded text-sm ${typeFilter === v ? 'bg-bwt-blue text-white' : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
              {lbl}
            </button>
          ))}
        </div>
        <div className="flex gap-3 flex-wrap items-end">
          <div>
            <label className="block text-[11px] font-medium text-gray-500 mb-0.5">Client</label>
            <select value={clientFilter} onChange={e => setClientFilter(e.target.value)}
              className="border border-gray-300 rounded px-2 py-1 text-sm">
              <option value="">Tous</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-gray-500 mb-0.5">Mois</label>
            <input type="month" value={monthFilter} onChange={e => setMonthFilter(e.target.value)}
              className="border border-gray-300 rounded px-2 py-1 text-sm" />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-gray-500 mb-0.5">Du</label>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              className="border border-gray-300 rounded px-2 py-1 text-sm" />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-gray-500 mb-0.5">Au</label>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
              className="border border-gray-300 rounded px-2 py-1 text-sm" />
          </div>
          <button onClick={resetFilters}
            className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded">
            Reinitialiser
          </button>
          <button onClick={exportXlsx}
            className="px-3 py-1 text-sm bg-emerald-600 text-white hover:bg-emerald-700 rounded inline-flex items-center gap-1"
            title="Exporter les offres filtrees en Excel">
            <span>Export Excel</span>
          </button>
          <button onClick={exportStatsPdf}
            className="px-3 py-1 text-sm bg-rose-600 text-white hover:bg-rose-700 rounded inline-flex items-center gap-1"
            title="Generer un rapport statistique PDF a partir des filtres">
            <span>Stats PDF</span>
          </button>
          <span className="ml-auto text-xs text-gray-500">
            {filteredNumbers.length} offre{filteredNumbers.length > 1 ? 's' : ''}
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-bwt-light">
            <tr>
              <th className="px-3 py-2 text-left font-semibold">N° Offre</th>
              <th className="px-3 py-2 text-left font-semibold">Client</th>
              <th className="px-3 py-2 text-left font-semibold">Reference</th>
              <th className="px-3 py-2 text-left font-semibold">Type</th>
              <th className="px-3 py-2 text-left font-semibold">Date</th>
              <th className="px-3 py-2 text-left font-semibold">Âge / Relance</th>
              <th className="px-3 py-2 text-right font-semibold">Montant HT</th>
              <th className="px-3 py-2 text-center font-semibold">Statut</th>
              <th className="px-3 py-2 text-center font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filteredNumbers.map(num => renderGroup(num))}
          </tbody>
        </table>
        {filteredNumbers.length === 0 && <p className="text-center py-8 text-gray-400">Aucune offre</p>}
      </div>

      {/* Modal validation partielle */}
      {partialModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setPartialModal(null)}>
          <div className="bg-white rounded-lg shadow-xl max-w-3xl w-full max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-3 border-b">
              <h3 className="text-lg font-semibold text-gray-800">
                Validation partielle - {partialModal.offer.offer_number}-{partialModal.offer.revision}
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Cochez les lignes acceptees par le client. Les remises seront appliquees au prorata.
              </p>
            </div>
            <div className="px-5 py-3 overflow-auto flex-1">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-2 py-1.5 text-center w-8"></th>
                    <th className="px-2 py-1.5 text-left">Ref.</th>
                    <th className="px-2 py-1.5 text-left">Designation</th>
                    <th className="px-2 py-1.5 text-right">Qte</th>
                    <th className="px-2 py-1.5 text-right">PU</th>
                    <th className="px-2 py-1.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {partialModal.lines.map(l => {
                    if (l.is_discount) {
                      return (
                        <tr key={l.id} className="border-t border-amber-100 bg-amber-50/50 text-amber-800">
                          <td className="px-2 py-1.5 text-center text-xs italic">auto</td>
                          <td className="px-2 py-1.5 text-xs font-medium">REMISE</td>
                          <td className="px-2 py-1.5 text-xs">{l.description}</td>
                          <td className="px-2 py-1.5 text-right text-xs">-</td>
                          <td className="px-2 py-1.5 text-right text-xs">
                            {l.unit_price}{l.discount_type === 'percent' ? '%' : ' €'}
                          </td>
                          <td className="px-2 py-1.5 text-right text-xs italic">au prorata</td>
                        </tr>
                      );
                    }
                    const lineTotal = (l.quantity || 0) * (l.unit_price || 0);
                    const checked = partialModal.accepted.has(l.id);
                    return (
                      <tr key={l.id} className={`border-t border-gray-100 cursor-pointer ${checked ? 'bg-green-50/40' : 'opacity-60'}`}
                        onClick={() => togglePartialLine(l.id)}>
                        <td className="px-2 py-1.5 text-center">
                          <input type="checkbox" checked={checked} onChange={() => togglePartialLine(l.id)}
                            onClick={e => e.stopPropagation()} />
                        </td>
                        <td className="px-2 py-1.5 text-xs font-mono text-gray-500">{l.article_ref}</td>
                        <td className="px-2 py-1.5">{l.description}</td>
                        <td className="px-2 py-1.5 text-right">{l.quantity}</td>
                        <td className="px-2 py-1.5 text-right">{fmt(l.unit_price)}</td>
                        <td className="px-2 py-1.5 text-right font-medium">{fmt(lineTotal)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3 border-t bg-gray-50 flex items-center justify-between">
              <div className="text-sm">
                <div className="text-gray-500">Total offre : <span className="font-medium text-gray-700">{fmt(partialModal.offer.total_ht)}</span></div>
                <div className="text-green-700 font-semibold">
                  Montant gagne : {fmt(computeAcceptedAmount(partialModal.lines, partialModal.accepted))}
                </div>
                <div className="text-red-600 text-xs">
                  Montant perdu : {fmt(Math.max(0, (partialModal.offer.total_ht || 0) - computeAcceptedAmount(partialModal.lines, partialModal.accepted)))}
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => setPartialModal(null)}
                  className="px-3 py-2 text-sm bg-gray-200 hover:bg-gray-300 rounded">Annuler</button>
                <button onClick={savePartial}
                  className="px-3 py-2 text-sm bg-amber-600 text-white hover:bg-amber-700 rounded">Valider partiellement</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal journal des relances */}
      {followupModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setFollowupModal(null)}>
          <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-3 border-b">
              <h3 className="text-lg font-semibold text-gray-800">
                Relances — {followupModal.offer.offer_number}-{followupModal.offer.revision}
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                {followupModal.offer.client_name} · envoyé le {followupModal.offer.date || '—'}
                {(() => {
                  const age = daysSince(followupModal.offer.date);
                  return age !== null ? ` · il y a ${age} jours` : '';
                })()}
              </p>
            </div>

            {/* Nouvelle relance */}
            <div className="px-5 py-3 border-b bg-gray-50 space-y-2">
              <p className="text-xs font-medium text-gray-600">Enregistrer une relance</p>
              <div className="flex gap-2 flex-wrap items-end">
                <div>
                  <label className="block text-[11px] text-gray-500 mb-0.5">Date</label>
                  <input type="date" value={followupModal.date}
                    onChange={e => setFollowupModal(m => ({ ...m, date: e.target.value }))}
                    className="border border-gray-300 rounded px-2 py-1 text-sm" />
                </div>
                <div>
                  <label className="block text-[11px] text-gray-500 mb-0.5">Canal</label>
                  <select value={followupModal.channel}
                    onChange={e => setFollowupModal(m => ({ ...m, channel: e.target.value }))}
                    className="border border-gray-300 rounded px-2 py-1 text-sm">
                    <option value="email">Email</option>
                    <option value="telephone">Téléphone</option>
                    <option value="visite">Visite</option>
                    <option value="autre">Autre</option>
                  </select>
                </div>
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-[11px] text-gray-500 mb-0.5">Note</label>
                  <input type="text" value={followupModal.note} placeholder="ex: relance, en attente du BC..."
                    onChange={e => setFollowupModal(m => ({ ...m, note: e.target.value }))}
                    onKeyDown={e => { if (e.key === 'Enter') saveFollowup(); }}
                    className="w-full border border-gray-300 rounded px-2 py-1 text-sm" />
                </div>
                <button onClick={saveFollowup}
                  className="px-3 py-1.5 text-sm bg-orange-600 text-white hover:bg-orange-700 rounded">
                  Ajouter
                </button>
              </div>
            </div>

            {/* Historique */}
            <div className="px-5 py-3 overflow-auto flex-1">
              <p className="text-xs font-medium text-gray-600 mb-2">
                Historique ({followupModal.history.length})
              </p>
              {followupModal.history.length === 0 ? (
                <p className="text-sm text-gray-400 py-2">Aucune relance enregistrée pour l'instant.</p>
              ) : (
                <ul className="space-y-1.5">
                  {followupModal.history.map(f => (
                    <li key={f.id} className="flex items-start gap-3 text-sm border border-gray-100 rounded px-3 py-2">
                      <span className="font-medium text-gray-700 shrink-0 w-24">{f.date}</span>
                      <span className="text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 shrink-0 capitalize">{f.channel}</span>
                      <span className="text-gray-600 flex-1">{f.note || <span className="text-gray-300 italic">sans note</span>}</span>
                      <button onClick={() => deleteFollowup(f.id)}
                        className="text-xs text-red-500 hover:text-red-700 shrink-0">Suppr.</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="px-5 py-3 border-t bg-gray-50 flex justify-end">
              <button onClick={() => setFollowupModal(null)}
                className="px-3 py-2 text-sm bg-gray-200 hover:bg-gray-300 rounded">Fermer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
