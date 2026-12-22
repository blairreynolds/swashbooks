import { useEffect, useState } from 'react'
import { DRINK_TYPES, findMix, splitPremix } from '../../lib/plannerCalc'
import { Field, NumField, SourceSelect, IngredientPicker } from './widgets'

// Pop-up for a new drink: its details and ingredients in one go. Ingredients
// ticked "Pre-mix" become a new mix (Prep tab) and the drink gets one line of
// it; an existing mix can also be picked as an ingredient.

const START = {
  cocktail: { serving: 0, rows: [{ name: '', oz: 1.5, source: 'beam' }] },
  shot: { serving: 1.5, rows: [{ name: '', oz: 1.5, source: 'sponsor' }] },
  beer: { serving: 12, rows: [{ name: '', oz: 12, source: 'nick' }] },
  na: { serving: 0, rows: [{ name: '', oz: 4, source: 'rd' }] },
}
const PREMIX_CATEGORIES = ['syrups', 'juices'] // ticked by default when picked

export default function NewDrinkDialog({ type: startType, plan, catalog, store, onClose, onAdded }) {
  const [type, setType] = useState(startType)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [garnish, setGarnish] = useState('')
  const [serving, setServing] = useState(START[startType].serving)
  const [active, setActive] = useState(true)
  const [rows, setRows] = useState(() => START[startType].rows.map((r) => ({ ...r, premix: false })))
  const [mixName, setMixName] = useState('')
  const [mixNameEdited, setMixNameEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const setRow = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const isMixRow = (r) => !!findMix(plan, r.name)
  const ticked = rows.filter((r) => r.premix && String(r.name ?? '').trim() && Number(r.oz) > 0 && !isMixRow(r))
  const premixOz = ticked.reduce((s, r) => s + Number(r.oz), 0)
  const total = rows.reduce((s, r) => s + (String(r.name ?? '').trim() ? Number(r.oz) || 0 : 0), 0)
  const shownMixName = mixNameEdited ? mixName : (name.trim() ? `${name.trim()} Mix` : '')
  const taken = shownMixName.trim() && findMix(plan, shownMixName)

  async function save(e) {
    e.preventDefault()
    setErr(null)
    if (!name.trim()) return setErr('Give the drink a name.')
    if (ticked.length && !shownMixName.trim()) return setErr('Name the pre-mix.')
    if (ticked.length && taken) return setErr(`There's already a mix called "${taken.name.trim()}". Pick it as an ingredient instead, or give this one another name.`)
    const { mixIngredients, ingredients } = splitPremix(plan, rows, shownMixName)
    if (!ingredients.length) return setErr('Add at least one ingredient with an amount.')
    setBusy(true)
    try {
      const sort = Math.max(-1, ...plan.drinks.map((d) => d.sort_order ?? 0)) + 1
      const base = { event_year_id: plan.settings.event_year_id, notes: '' }
      if (mixIngredients) {
        await store.insert('planner_drinks', {
          ...base, type: 'mix', name: shownMixName.trim(), active: true, serving_oz: 0, description: '', garnish: '',
          ingredients: mixIngredients, sort_order: sort + 1,
        })
      }
      const row = await store.insert('planner_drinks', {
        ...base, type, name: name.trim(), active, serving_oz: Number(serving) > 0 ? Number(serving) : Math.round(total * 100) / 100,
        description: description.trim(), garnish: garnish.trim(), ingredients, sort_order: sort,
      })
      onAdded(row)
    } catch (e2) {
      setErr(e2.message)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 print:hidden" style={{ background: 'rgba(0,0,0,0.6)' }}>
      <form onSubmit={save} role="dialog" aria-label="New drink" className="card w-full max-w-3xl max-h-[92vh] overflow-y-auto flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="section-title">New drink</div>
          <select className="input !w-auto" value={type} onChange={(e) => setType(e.target.value)} aria-label="Drink type">
            {Object.entries(DRINK_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>

        <div className="grid md:grid-cols-[2fr_1fr] gap-3">
          <Field label="Name">
            <input className="input" autoFocus value={name} placeholder="e.g. Gorilla Grog" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Garnish">
            <input className="input" value={garnish} onChange={(e) => setGarnish(e.target.value)} />
          </Field>
        </div>
        <Field label="Menu description">
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>

        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-[1fr_90px_160px_70px_32px] gap-2 text-[10px] uppercase tracking-wider text-faint">
            <span>Ingredient</span><span>oz / serving</span><span>Source</span>
            <span className="text-center" title="Made ahead in a pre-mix (Prep tab) instead of poured at the bar">Pre-mix</span><span />
          </div>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_90px_160px_70px_32px] gap-2 items-center">
              <IngredientPicker
                value={r.name}
                catalog={catalog}
                onChange={(v) => setRow(i, { name: v })}
                onPick={(it) => setRow(i, {
                  name: it.name, source: it.source,
                  premix: it.isMix ? false : r.touched ? r.premix : PREMIX_CATEGORIES.includes(it.category),
                })}
              />
              <NumField value={r.oz} min="0" step="0.25" onChange={(v) => setRow(i, { oz: v })} />
              {isMixRow(r)
                ? <span className="chip chip-gold justify-center" title="An existing mix (Prep tab)">Pre-made mix</span>
                : <SourceSelect value={r.source || 'you'} onChange={(v) => setRow(i, { source: v })} />}
              <span className="flex justify-center">
                {isMixRow(r)
                  ? <span className="text-faint text-xs">—</span>
                  : <input type="checkbox" aria-label={`Pre-mix ${r.name || 'ingredient'}`} checked={!!r.premix} onChange={(e) => setRow(i, { premix: e.target.checked, touched: true })} />}
              </span>
              <button type="button" className="btn btn-sm btn-danger" title="Remove ingredient" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          <div>
            <button type="button" className="btn btn-sm" onClick={() => setRows((rs) => [...rs, { name: '', oz: 1, source: 'rd', premix: false }])}>+ Add ingredient</button>
          </div>
        </div>

        {ticked.length > 0 && (
          <div className="rounded bg-card2 p-3 flex flex-col gap-2">
            <Field label="Pre-mix name">
              <input className="input" value={shownMixName} onChange={(e) => { setMixName(e.target.value); setMixNameEdited(true) }} />
            </Field>
            <div className="text-sm text-muted">
              {premixOz.toLocaleString('en-US')} oz per serving of {ticked.map((r) => r.name.trim()).join(', ')} becomes this pre-mix
              (Prep tab); the drink gets one line of it, and the rest is poured at the bar.
            </div>
            {taken && <div className="text-amber text-xs">A mix with this name already exists — pick it as an ingredient instead, or rename this one.</div>}
          </div>
        )}

        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div className="flex items-end gap-4">
            <Field label="Serving size (oz)">
              <NumField className="!w-28" value={serving} blankZero min="0" step="0.25" placeholder={total ? String(Math.round(total * 100) / 100) : 'auto'} onChange={(v) => setServing(v)} />
            </Field>
            <label className="flex items-center gap-1.5 text-sm text-muted cursor-pointer pb-2">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active
            </label>
          </div>
          <div className="text-right text-faint text-xs pb-2">Total per serving <span className="font-mono text-base text-txt">{total.toFixed(2)} oz</span></div>
        </div>

        {err && <div className="text-coral text-sm">{err}</div>}
        <div className="flex gap-2">
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Adding…' : 'Add drink'}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  )
}
