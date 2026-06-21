import { useState, useEffect, useRef } from 'react';

const API = '/api';

export default function LineItemEditor({ lines, setLines, clientLang }) {
  const [prices, setPrices] = useState([]);
  const [search, setSearch] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);

  useEffect(() => {
    fetch(`${API}/prices`).then(r => r.json()).then(setPrices).catch(err => console.error(err));
  }, []);

  const addLine = (product) => {
    const isNl = clientLang === 'nl';
    const ref = product.code_fr || '';
    const desc = isNl ? (product.label_nl || product.label_fr) : product.label_fr;
    const price = product.price_2026 || product.price_2025 || 0;
    setLines(prev => [...prev, { article_ref: ref, description: desc, quantity: 1, unit_price: price, is_discount: false }]);
    setSearch('');
    setShowDropdown(false);
  };

  const addBlankLine = () => {
    setLines(prev => [...prev, { article_ref: '', description: '', quantity: 1, unit_price: 0, is_discount: false }]);
  };

  const addDiscountLine = () => {
    setLines(prev => [...prev, { article_ref: '', description: 'Remise commerciale', quantity: 0, unit_price: 0, is_discount: true, discount_type: 'percent' }]);
  };

  const updateLine = (idx, field, value) => {
    setLines(prev => prev.map((l, i) => i === idx ? { ...l, [field]: value } : l));
  };

  const removeLine = (idx) => {
    setLines(prev => prev.filter((_, i) => i !== idx));
  };

  const moveLine = (idx, dir) => {
    const newLines = [...lines];
    const target = idx + dir;
    if (target < 0 || target >= newLines.length) return;
    [newLines[idx], newLines[target]] = [newLines[target], newLines[idx]];
    setLines(newLines);
  };

  const filtered = prices.filter(p => {
    if (!search) return false;
    const s = search.toLowerCase();
    return (p.label_fr || '').toLowerCase().includes(s) ||
           (p.label_nl || '').toLowerCase().includes(s) ||
           (p.code_fr || '').toLowerCase().includes(s) ||
           (p.code_be || '').toLowerCase().includes(s);
  });

  // Calculate running subtotal for % discounts
  const getDiscountAmount = (idx) => {
    const line = lines[idx];
    if (!line.is_discount) return 0;
    // Subtotal of all non-discount lines before this discount
    let subtotalBefore = 0;
    for (let i = 0; i < idx; i++) {
      if (lines[i].is_discount) {
        subtotalBefore -= getDiscountAmount(i);
      } else {
        subtotalBefore += (lines[i].quantity || 0) * (lines[i].unit_price || 0);
      }
    }
    if (line.discount_type === 'percent') {
      return subtotalBefore * (line.unit_price / 100);
    }
    return line.unit_price || 0;
  };

  // Calculate total
  const total = lines.reduce((sum, l, idx) => {
    if (l.is_discount) {
      return sum - getDiscountAmount(idx);
    }
    return sum + (l.quantity || 0) * (l.unit_price || 0);
  }, 0);

  return (
    <div>
      {/* Search bar */}
      <div className="relative mb-3">
        <div className="flex gap-2">
          <div className="flex-1 relative">
            <input
              value={search}
              onChange={e => { setSearch(e.target.value); setShowDropdown(true); }}
              onFocus={() => search && setShowDropdown(true)}
              placeholder="Rechercher un produit (nom, code)..."
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm"
            />
            {showDropdown && filtered.length > 0 && (
              <div className="absolute z-10 w-full bg-white border border-gray-200 rounded-b shadow-lg max-h-60 overflow-auto">
                {filtered.map(p => (
                  <button key={p.id} onClick={() => addLine(p)}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-bwt-light flex justify-between border-b border-gray-50">
                    <span>
                      <span className="font-mono text-xs text-gray-500 mr-2">{p.code_fr || p.code_be}</span>
                      {clientLang === 'nl' ? (p.label_nl || p.label_fr) : p.label_fr}
                    </span>
                    <span className="text-gray-600 font-medium">{p.price_2026 ? `${p.price_2026} €` : '-'}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button onClick={addBlankLine}
            className="px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded text-sm border border-gray-300 whitespace-nowrap">
            + Ligne
          </button>
          <button onClick={addDiscountLine}
            className="px-3 py-2 bg-amber-50 hover:bg-amber-100 rounded text-sm border border-amber-300 text-amber-800 whitespace-nowrap">
            + Remise
          </button>
        </div>
      </div>

      {/* Lines table */}
      {lines.length > 0 && (
        <table className="w-full text-sm border border-gray-200 rounded">
          <thead className="bg-bwt-light">
            <tr>
              <th className="px-2 py-1.5 text-left w-8"></th>
              <th className="px-2 py-1.5 text-left" style={{ width: 120 }}>Ref.</th>
              <th className="px-2 py-1.5 text-left">Designation</th>
              <th className="px-2 py-1.5 text-right" style={{ width: 70 }}>Qte</th>
              <th className="px-2 py-1.5 text-right" style={{ width: 130 }}>Valeur</th>
              <th className="px-2 py-1.5 text-right" style={{ width: 100 }}>Total HT</th>
              <th className="px-2 py-1.5 w-8"></th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              if (l.is_discount) {
                const discountAmt = getDiscountAmount(i);
                return (
                  <tr key={i} className="border-t border-amber-200 bg-amber-50/50">
                    <td className="px-1 py-1 text-center">
                      <div className="flex flex-col gap-0.5">
                        <button onClick={() => moveLine(i, -1)} className="text-xs text-gray-400 hover:text-gray-700 leading-none">▲</button>
                        <button onClick={() => moveLine(i, 1)} className="text-xs text-gray-400 hover:text-gray-700 leading-none">▼</button>
                      </div>
                    </td>
                    <td className="px-2 py-1">
                      <span className="text-xs text-amber-600 font-medium">REMISE</span>
                    </td>
                    <td className="px-2 py-1">
                      <input value={l.description} onChange={e => updateLine(i, 'description', e.target.value)}
                        className="w-full border border-amber-200 rounded px-2 py-1 text-sm bg-amber-50" />
                    </td>
                    <td className="px-2 py-1">
                      <select value={l.discount_type || 'percent'} onChange={e => updateLine(i, 'discount_type', e.target.value)}
                        className="w-full border border-amber-200 rounded px-1 py-1 text-sm bg-amber-50 text-center">
                        <option value="percent">%</option>
                        <option value="fixed">€</option>
                      </select>
                    </td>
                    <td className="px-2 py-1">
                      <div className="flex items-center gap-1">
                        <input type="number" min="0" step="0.01" value={l.unit_price}
                          onChange={e => updateLine(i, 'unit_price', parseFloat(e.target.value) || 0)}
                          className="w-full border border-amber-200 rounded px-2 py-1 text-sm text-right bg-amber-50" />
                        <span className="text-xs text-amber-600 font-medium">{l.discount_type === 'percent' ? '%' : '€'}</span>
                      </div>
                    </td>
                    <td className="px-2 py-1 text-right font-medium text-red-600">
                      -{discountAmt.toLocaleString('fr-FR', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-1 py-1 text-center">
                      <button onClick={() => removeLine(i)} className="text-red-400 hover:text-red-600 text-lg leading-none">×</button>
                    </td>
                  </tr>
                );
              }

              return (
                <tr key={i} className="border-t border-gray-100">
                  <td className="px-1 py-1 text-center">
                    <div className="flex flex-col gap-0.5">
                      <button onClick={() => moveLine(i, -1)} className="text-xs text-gray-400 hover:text-gray-700 leading-none">▲</button>
                      <button onClick={() => moveLine(i, 1)} className="text-xs text-gray-400 hover:text-gray-700 leading-none">▼</button>
                    </div>
                  </td>
                  <td className="px-2 py-1">
                    <input value={l.article_ref} onChange={e => updateLine(i, 'article_ref', e.target.value)}
                      className="w-full border border-gray-200 rounded px-2 py-1 text-xs font-mono" />
                  </td>
                  <td className="px-2 py-1">
                    <input value={l.description} onChange={e => updateLine(i, 'description', e.target.value)}
                      className="w-full border border-gray-200 rounded px-2 py-1 text-sm" />
                  </td>
                  <td className="px-2 py-1">
                    <input type="number" min="0" step="1" value={l.quantity}
                      onChange={e => updateLine(i, 'quantity', parseFloat(e.target.value) || 0)}
                      className="w-full border border-gray-200 rounded px-2 py-1 text-sm text-right" />
                  </td>
                  <td className="px-2 py-1">
                    <input type="number" min="0" step="0.01" value={l.unit_price}
                      onChange={e => updateLine(i, 'unit_price', parseFloat(e.target.value) || 0)}
                      className="w-full border border-gray-200 rounded px-2 py-1 text-sm text-right" />
                  </td>
                  <td className="px-2 py-1 text-right font-medium">
                    {((l.quantity || 0) * (l.unit_price || 0)).toLocaleString('fr-FR', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-1 py-1 text-center">
                    <button onClick={() => removeLine(i)} className="text-red-400 hover:text-red-600 text-lg leading-none">×</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
