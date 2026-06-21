import { useState, useEffect } from 'react';

const API = '/api';
const empty = { name: '', address: '', postal_code: '', city: '', country: 'BELGIQUE', contact_name: '', contact_title: 'Monsieur', language: 'fr', delivery_address: '', billing_address: '' };

export default function Clients() {
  const [clients, setClients] = useState([]);
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState(null);
  const [showForm, setShowForm] = useState(false);

  const load = () => fetch(`${API}/clients`).then(r => r.json()).then(setClients).catch(err => console.error(err));
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!form.name) return alert('Nom requis');
    if (editId) {
      await fetch(`${API}/clients/${editId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
    } else {
      await fetch(`${API}/clients`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
    }
    setForm(empty); setEditId(null); setShowForm(false);
    load();
  };

  const edit = (c) => {
    setEditId(c.id);
    setForm({ name: c.name, address: c.address || '', postal_code: c.postal_code || '', city: c.city || '', country: c.country || 'BELGIQUE', contact_name: c.contact_name || '', contact_title: c.contact_title || 'Monsieur', language: c.language || 'fr', delivery_address: c.delivery_address || '', billing_address: c.billing_address || '' });
    setShowForm(true);
  };

  const del = async (id) => {
    if (!confirm('Supprimer ce client ?')) return;
    await fetch(`${API}/clients/${id}`, { method: 'DELETE' });
    load();
  };

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold text-gray-800">Clients</h2>
        <button onClick={() => { setShowForm(!showForm); setEditId(null); setForm(empty); }}
          className="px-4 py-2 bg-bwt-blue text-white rounded text-sm hover:bg-blue-700">
          {showForm ? 'Fermer' : '+ Nouveau client'}
        </button>
      </div>

      {showForm && (
        <div className="bg-white rounded-lg shadow p-4 mb-6">
          <h3 className="font-semibold text-gray-700 mb-3">{editId ? 'Modifier le client' : 'Nouveau client'}</h3>
          <div className="grid grid-cols-3 gap-3">
            <input placeholder="Nom societe *" value={form.name} onChange={e => set('name', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm" />
            <input placeholder="Adresse" value={form.address} onChange={e => set('address', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <input placeholder="CP" value={form.postal_code} onChange={e => set('postal_code', e.target.value)} className="w-24 border border-gray-300 rounded px-3 py-2 text-sm" />
              <input placeholder="Ville" value={form.city} onChange={e => set('city', e.target.value)} className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-4 gap-3 mt-3">
            <input placeholder="Pays" value={form.country} onChange={e => set('country', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm" />
            <input placeholder="Nom contact" value={form.contact_name} onChange={e => set('contact_name', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm" />
            <select value={form.contact_title} onChange={e => set('contact_title', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm">
              <option value="Monsieur">Monsieur</option>
              <option value="Madame">Madame</option>
              <option value="Beste">Beste</option>
            </select>
            <select value={form.language} onChange={e => set('language', e.target.value)} className="border border-gray-300 rounded px-3 py-2 text-sm">
              <option value="fr">Francais (FR)</option>
              <option value="nl">Nederlands (NL)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <textarea placeholder="Adresse de livraison" value={form.delivery_address} onChange={e => set('delivery_address', e.target.value)} rows={3} className="border border-gray-300 rounded px-3 py-2 text-sm" />
            <textarea placeholder="Adresse de facturation" value={form.billing_address} onChange={e => set('billing_address', e.target.value)} rows={3} className="border border-gray-300 rounded px-3 py-2 text-sm" />
          </div>
          <div className="mt-3 flex gap-2">
            <button onClick={save} className="px-4 py-2 bg-bwt-blue text-white rounded text-sm hover:bg-blue-700">{editId ? 'Modifier' : 'Ajouter'}</button>
            <button onClick={() => { setShowForm(false); setEditId(null); setForm(empty); }} className="px-4 py-2 bg-gray-200 rounded text-sm">Annuler</button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-bwt-light">
            <tr>
              <th className="px-3 py-2 text-left">Nom</th>
              <th className="px-3 py-2 text-left">Ville</th>
              <th className="px-3 py-2 text-left">Pays</th>
              <th className="px-3 py-2 text-left">Contact</th>
              <th className="px-3 py-2 text-center">Langue</th>
              <th className="px-3 py-2 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {clients.map(c => (
              <tr key={c.id} className="hover:bg-gray-50">
                <td className="px-3 py-2 font-medium">{c.name}</td>
                <td className="px-3 py-2">{c.city}</td>
                <td className="px-3 py-2">{c.country}</td>
                <td className="px-3 py-2 text-gray-600">{c.contact_name}</td>
                <td className="px-3 py-2 text-center">
                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${c.language === 'nl' ? 'bg-orange-100 text-orange-700' : 'bg-blue-100 text-blue-700'}`}>
                    {c.language?.toUpperCase()}
                  </span>
                </td>
                <td className="px-3 py-2 text-center">
                  <button onClick={() => edit(c)} className="px-2 py-1 text-xs bg-gray-100 hover:bg-gray-200 rounded mr-1">Editer</button>
                  <button onClick={() => del(c.id)} className="px-2 py-1 text-xs bg-red-100 hover:bg-red-200 text-red-700 rounded">Suppr.</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
