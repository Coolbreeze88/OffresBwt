import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import LineItemEditor from '../components/LineItemEditor';

const API = '/api';

export default function NewOffer() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;

  const [clients, setClients] = useState([]);
  const [form, setForm] = useState({
    offer_number: '', revision: '01', client_id: '', client_reference: '',
    date: new Date().toISOString().split('T')[0], status: 'En cours',
    validity: '1 mois', delivery_time: '2-4 semaines', remarks: '',
    custom_body: '', po_number: '',
    offer_type: 'offre', intervention_dates: '',
  });
  const [lines, setLines] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch(`${API}/clients`).then(r => r.json()).then(setClients);
    if (isEdit) {
      fetch(`${API}/offers/${id}`).then(r => r.json()).then(data => {
        setForm({
          offer_number: data.offer_number, revision: data.revision,
          client_id: data.client_id, client_reference: data.client_reference || '',
          date: data.date, status: data.status,
          validity: data.validity || '1 mois', delivery_time: data.delivery_time || '2-4 semaines',
          remarks: data.remarks || '', custom_body: data.custom_body || '',
          po_number: data.po_number || '',
          offer_type: data.offer_type || 'offre',
          intervention_dates: data.intervention_dates || '',
        });
        setLines(data.lines || []);
      });
    } else {
      fetch(`${API}/offers/next-number`).then(r => r.json()).then(d => setForm(f => ({ ...f, offer_number: d.offer_number })));
    }
  }, [id]);

  const total = (() => {
    let sum = 0;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.is_discount) {
        if (l.discount_type === 'percent') {
          sum -= sum * ((l.unit_price || 0) / 100);
        } else {
          sum -= (l.unit_price || 0);
        }
      } else {
        sum += (l.quantity || 0) * (l.unit_price || 0);
      }
    }
    return sum;
  })();

  const save = async (andGenerate = false) => {
    if (!form.client_id) return alert('Selectionnez un client');
    if (lines.length === 0) return alert('Ajoutez au moins une ligne');
    setSaving(true);
    try {
      const body = { ...form, client_id: Number(form.client_id), lines };
      const url = isEdit ? `${API}/offers/${id}` : `${API}/offers`;
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) {
        alert('Erreur: ' + (data.error || 'Erreur inconnue'));
        setSaving(false);
        return;
      }
      if (andGenerate) {
        const offerId = isEdit ? id : data.id;
        window.open(`${API}/generate/${offerId}`, '_blank');
      }
      navigate('/');
    } catch (err) {
      alert('Erreur de connexion: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div className="max-w-5xl">
      <h2 className="text-2xl font-bold text-gray-800 mb-6">{isEdit ? 'Modifier l\'offre' : 'Nouvelle offre'}</h2>

      <div className="bg-white rounded-lg shadow p-6 space-y-4">
        {/* Header fields */}
        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">N° Offre</label>
            <input value={form.offer_number} onChange={e => set('offer_number', e.target.value)}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Revision</label>
            <input value={form.revision} onChange={e => set('revision', e.target.value)}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Date</label>
            <input type="date" value={form.date} onChange={e => set('date', e.target.value)}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Client</label>
            <select value={form.client_id} onChange={e => set('client_id', Number(e.target.value))}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm">
              <option value="">-- Choisir --</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name} ({c.language?.toUpperCase()})</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Reference client</label>
            <input value={form.client_reference} onChange={e => set('client_reference', e.target.value)}
              placeholder="Ex: Remplacement joint et coeur de cellule B2"
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Validite</label>
            <input value={form.validity} onChange={e => set('validity', e.target.value)}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Delai de livraison</label>
            <input value={form.delivery_time} onChange={e => set('delivery_time', e.target.value)}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">N° bon de commande</label>
            <input value={form.po_number} onChange={e => set('po_number', e.target.value)}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
          </div>
        </div>

        {/* Internal fields: type + intervention dates (non imprimes sur l'offre) */}
        <div className="grid grid-cols-2 gap-4 p-3 bg-amber-50/50 border border-amber-100 rounded">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Type <span className="text-gray-400">(interne, statistiques)</span>
            </label>
            <select value={form.offer_type} onChange={e => set('offer_type', e.target.value)}
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm bg-white">
              <option value="offre">Demande d'offre</option>
              <option value="bon_commande">Bon de commande</option>
            </select>
          </div>
          {form.offer_type === 'bon_commande' && (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Date(s) d'intervention <span className="text-gray-400">(interne)</span>
              </label>
              <input value={form.intervention_dates} onChange={e => set('intervention_dates', e.target.value)}
                placeholder="Ex: 12/05/2026 ou 12/05/2026 - 14/05/2026"
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Corps de lettre personnalise (optionnel)</label>
          <textarea value={form.custom_body} onChange={e => set('custom_body', e.target.value)} rows={3}
            placeholder="Laisser vide pour le texte standard"
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Remarques</label>
          <input value={form.remarks} onChange={e => set('remarks', e.target.value)}
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
        </div>

        {/* Line items */}
        <div className="border-t pt-4">
          <h3 className="font-semibold text-gray-700 mb-3">Lignes de l'offre</h3>
          <LineItemEditor lines={lines} setLines={setLines} clientLang={clients.find(c => c.id === form.client_id)?.language || 'fr'} />
        </div>

        {/* Total */}
        <div className="border-t pt-4 flex justify-between items-center">
          <div className="text-lg font-bold text-gray-800">
            Total H.T : {total.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €
          </div>
          <div className="flex gap-2">
            <button onClick={() => save(false)} disabled={saving}
              className="px-4 py-2 bg-gray-600 text-white rounded hover:bg-gray-700 text-sm disabled:opacity-50">
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
            <button onClick={() => save(true)} disabled={saving}
              className="px-4 py-2 bg-bwt-blue text-white rounded hover:bg-blue-700 text-sm disabled:opacity-50">
              Enregistrer & Generer Word
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
