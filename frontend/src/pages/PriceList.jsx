import { useState, useEffect } from 'react';

const API = '/api';
const empty = { code_fr: '', code_be: '', code_fourn: '', label_fr: '', label_nl: '', price_2025: '', price_2026: '' };

export default function PriceList() {
  const [prices, setPrices] = useState([]);
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState(null);
  const [search, setSearch] = useState('');

  const load = () => fetch(`${API}/prices`).then(r => r.json()).then(setPrices).catch(err => console.error(err));
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!form.label_fr) return alert('Libelle FR requis');
    const body = { ...form, price_2025: form.price_2025 ? Number(form.price_2025) : null, price_2026: form.price_2026 ? Number(form.price_2026) : null };
    if (editId) {
      await fetch(`${API}/prices/${editId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } else {
      await fetch(`${API}/prices`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    }
    setForm(empty);
    setEditId(null);
    load();
  };

  const edit = (p) => {
    setEditId(p.id);
    setForm({ code_fr: p.code_fr || '', code_be: p.code_be || '', code_fourn: p.code_fourn || '', label_fr: p.label_fr || '', label_nl: p.label_nl || '', price_2025: p.price_2025 || '', price_2026: p.price_2026 || '' });
  };

  const del = async (id) => {
    if (!confirm('Supprimer ce prix ?')) return;
    await fetch(`${API}/prices/${id}`, { method: 'DELETE' });
    load();
  };

  const filtered = prices.filter(p => {
    if (!search) return true;
    const s = search.toLowerCase();
    return (p.label_fr || '').toLowerCase().includes(s) || (p.code_fr || '').toLowerCase().includes(s) || (p.code_be || '').toLowerCase().includes(s);
  });

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-800 mb-6">Liste de prix</h2>

      {/* Add/Edit form */}
      <div className="bg-white rounded-lg shadow p-4 mb-6">
        <h3 className="font-semibold text-gray-700 mb-3">{editId ? 'Modifier' : 'Ajouter un produit'}</h3>
        <div className="grid grid-cols-4 gap-3">
          <input placeholder="Code FR" value={form.code_fr} onChange={e => set('code_fr', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm" />
          <input placeholder="Code BE" value={form.code_be} onChange={e => set('code_be', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm" />
          <input placeholder="Code Fourn." value={form.code_fourn} onChange={e => set('code_fourn', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm" />
          <input placeholder="Prix 2026" type="number" step="0.01" value={form.price_2026} onChange={e => set('price_2026', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm" />
        </div>
        <div className="grid grid-cols-2 gap-3 mt-3">
          <input placeholder="Libelle FR *" value={form.label_fr} onChange={e => set('label_fr', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm" />
          <input placeholder="Libelle NL" value={form.label_nl} onChange={e => set('label_nl', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm" />
        </div>
        <div className="mt-3 flex gap-2">
          <button onClick={save} className="px-4 py-2 bg-bwt-blue text-white rounded text-sm hover:bg-blue-700">
            {editId ? 'Modifier' : 'Ajouter'}
          </button>
          {editId && <button onClick={() => { setEditId(null); setForm(empty); }} className="px-4 py-2 bg-gray-200 rounded text-sm">Annuler</button>}
        </div>
      </div>

      {/* Search */}
      <input placeholder="Rechercher..." value={search} onChange={e => setSearch(e.target.value)}
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-4" />

      {/* Table */}
      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-bwt-light">
            <tr>
              <th className="px-3 py-2 text-left">Code FR</th>
              <th className="px-3 py-2 text-left">Code BE</th>
              <th className="px-3 py-2 text-left">Libelle FR</th>
              <th className="px-3 py-2 text-left">Libelle NL</th>
              <th className="px-3 py-2 text-right">Prix 2026</th>
              <th className="px-3 py-2 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.map(p => (
              <tr key={p.id} className="hover:bg-gray-50">
                <td className="px-3 py-2 font-mono text-xs">{p.code_fr}</td>
                <td className="px-3 py-2 font-mono text-xs">{p.code_be}</td>
                <td className="px-3 py-2">{p.label_fr}</td>
                <td className="px-3 py-2 text-gray-600">{p.label_nl}</td>
                <td className="px-3 py-2 text-right">{p.price_2026 != null ? `${p.price_2026} €` : '-'}</td>
                <td className="px-3 py-2 text-center">
                  <button onClick={() => edit(p)} className="px-2 py-1 text-xs bg-gray-100 hover:bg-gray-200 rounded mr-1">Editer</button>
                  <button onClick={() => del(p.id)} className="px-2 py-1 text-xs bg-red-100 hover:bg-red-200 text-red-700 rounded">Suppr.</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
