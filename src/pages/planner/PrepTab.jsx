import { useEffect, useRef, useState } from 'react'
import { calcPrep, ingredientCatalog, isMix, renameIngredient } from '../../lib/plannerCalc'
import { NumField, ConfirmButton, SourceSelect, IngredientPicker } from './widgets'
import { fmtInt } from '../../lib/format'

// The pre-made mixes: each mix's recipe (its sub-ingredients), how much to
// make for the event, and the containers that go to each bar. Drinks use a mix
// by picking it as an ingredient on the Drinks tab. The bars get the mix;
// the Shopping List and Inventory count what's in it.

const oz1 = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US')
const gal = (oz) => (oz / 128).toFixed(oz >= 1280 ? 0 : 1)
const amount = (oz) => (oz >= 64 ? `${fmtInt(oz)} oz · ${gal(oz)} gal` : `${oz1(oz)} oz`)
const label = (s) => String(s ?? '').trim() || '(unnamed)'

function MixCard({ row, m, plan, store, catalog, snpOz }) {
  const set = (patch) => store.update('planner_drinks', row.id, patch)
  const ingredients = row.ingredients ?? []
  const setIng = (i, patch) => set({ ingredients: ingredients.map((ing, j) => (j === i ? { ...ing, ...patch } : ing)) })
  const partsOz = ingredients.reduce((s, i) => s + (String(i.name ?? '').trim() && Number(i.oz) > 0 ? Number(i.oz) : 0), 0)

  // Renaming the mix renames it in the drinks that use it, once you leave the box.
  const nameAtFocus = useRef(null)
  const [note, setNote] = useState(null)
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(null), 6000)
    return () => clearTimeout(t)
  }, [note])
  function finishRename(to) {
    const from = nameAtFocus.current
    nameAtFocus.current = null
    const changes = renameIngredient({ inventory: plan.drinks.filter(isMix), drinks: plan.drinks.filter((d) => !isMix(d)) }, row.id, from, to)
    changes.forEach((c) => store.update('planner_drinks', c.id, { ingredients: c.ingredients }))
    if (changes.length) setNote(`Renamed in ${changes.length} ${changes.length === 1 ? 'drink' : 'drinks'}.`)
  }

  return (
    <div id={`mix-${row.id}`} className="card relative focus-within:z-20 break-inside-avoid flex flex-col gap-3 scroll-mt-20">
      <div className="flex items-start gap-3 flex-wrap">
        <div className="flex-1 min-w-56">
          <input
            className="input font-display !text-lg"
            value={row.name}
            placeholder="Mix name"
            onFocus={() => { nameAtFocus.current = row.name }}
            onBlur={(e) => finishRename(e.target.value)}
            onChange={(e) => set({ name: e.target.value })}
          />
          {note && <div className="text-grn text-xs mt-0.5" role="status">{note}</div>}
          <div className="text-faint text-sm mt-1">
            {m.uses.length
              ? `${fmtInt(m.servings)} servings · used in ${m.uses.map((u) => label(u.drink.name)).join(', ')}`
              : 'Not used by an active drink yet — pick it as an ingredient on the Drinks tab.'}
          </div>
        </div>
        <div className="text-right">
          <div className="text-faint text-xs">Make</div>
          <div className="font-mono text-lg">{gal(m.totalOz)} gal</div>
          <div className="text-faint text-xs">{fmtInt(m.totalOz)} oz</div>
        </div>
        <span className="print:hidden">
          <ConfirmButton
            prompt={m.uses.length ? `Used in ${m.uses.length} — remove?` : 'Confirm remove?'}
            onConfirm={() => store.remove('planner_drinks', row.id)}
          >Remove mix</ConfirmButton>
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="grid grid-cols-[1fr_90px_160px_110px_150px_32px] gap-2 text-[10px] uppercase tracking-wider text-faint">
          <span>Ingredient</span>
          <span title="For one batch, any size — only the proportions matter">Amount (oz)</span>
          <span>Source</span><span className="text-right">Per gallon</span><span className="text-right">For the event</span><span />
        </div>
        {ingredients.map((ing, i) => {
          const share = String(ing.name ?? '').trim() && Number(ing.oz) > 0 && partsOz ? Number(ing.oz) / partsOz : 0
          return (
            <div key={i} className="grid grid-cols-[1fr_90px_160px_110px_150px_32px] gap-2 items-center">
              <IngredientPicker
                value={ing.name}
                catalog={catalog}
                onChange={(name) => setIng(i, { name })}
                onPick={(it) => setIng(i, { name: it.name, source: it.source })}
              />
              <NumField value={ing.oz} min="0" step="0.25" onChange={(v) => setIng(i, { oz: v })} />
              <SourceSelect value={ing.source || 'you'} onChange={(v) => setIng(i, { source: v })} />
              <span className="font-mono text-sm text-right">{share ? `${oz1(share * 128)} oz` : '—'}</span>
              <span className="font-mono text-sm text-right text-muted">{share && m.totalOz ? amount(share * m.totalOz) : '—'}</span>
              <button
                type="button"
                className="btn btn-sm btn-danger print:hidden"
                title="Remove ingredient"
                onClick={() => set({ ingredients: ingredients.filter((_, j) => j !== i) })}
              >×</button>
            </div>
          )
        })}
        {!m.hasRecipe && (
          <div className="text-amber text-xs">No recipe yet — until it has one, the Shopping List counts the mix itself.</div>
        )}
        <div className="print:hidden">
          <button type="button" className="btn btn-sm" onClick={() => set({ ingredients: [...ingredients, { name: '', oz: 1, source: 'rd' }] })}>
            + Add ingredient
          </button>
        </div>
      </div>

      {m.uses.length > 0 && (
        <div>
          <div className="text-faint text-[10px] uppercase tracking-widest font-semibold mb-1">At the bar, per serving</div>
          <div className="flex flex-col gap-0.5 text-sm">
            {m.uses.map(({ drink, mixOz, others }) => (
              <div key={drink.id}>
                <span className="font-semibold">{label(drink.name)}:</span> {oz1(mixOz)} oz mix
                {others.map((ing, i) => (
                  <span key={i}>
                    {' + '}{oz1(Number(ing.oz))} oz {ing.name.trim()}
                    {ing.source === 'venue' && <span className="text-faint"> (venue tap)</span>}
                  </span>
                ))}
                {drink.garnish ? <span className="text-faint"> · {drink.garnish}</span> : null}
              </div>
            ))}
          </div>
        </div>
      )}

      {m.uses.length > 0 && (
        <div>
          <div className="text-faint text-[10px] uppercase tracking-widest font-semibold mb-1">
            Containers to fill — one Stor'n Pour per bar ({fmtInt(snpOz)} oz), the rest in backup gallon jugs
          </div>
          {m.bars.length ? (
            <table className="tbl">
              <thead>
                <tr><th>Bar</th><th className="td-num">Stor'n Pour</th><th className="td-num">Backup gallon jugs</th><th className="td-num">Mix</th></tr>
              </thead>
              <tbody>
                {m.bars.map((r) => (
                  <tr key={r.bar.id}>
                    <td className="font-semibold">{r.bar.name}</td>
                    <td className="td-num font-semibold">{r.snp}</td>
                    <td className="td-num font-semibold">{r.gallons}</td>
                    <td className="td-num text-muted">{amount(r.oz)}</td>
                  </tr>
                ))}
                {m.bars.length > 1 && (
                  <tr>
                    <td className="text-faint">All bars</td>
                    <td className="td-num font-semibold">{m.snp}</td>
                    <td className="td-num font-semibold">{m.gallons}</td>
                    <td className="td-num text-muted">{amount(m.totalOz)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <div className="text-faint text-sm">Not on a bar yet — the total above is its full share of servings.</div>
          )}
        </div>
      )}

      <input className="input text-sm" value={row.notes ?? ''} placeholder="Prep notes (method, how long it keeps…)" onChange={(e) => set({ notes: e.target.value })} />
    </div>
  )
}

export default function PrepTab({ store, state }) {
  const { plan } = store
  const prep = calcPrep(state)
  const rows = Object.fromEntries(plan.drinks.filter(isMix).map((d) => [d.id, d]))
  const catalog = ingredientCatalog(plan, { mixes: false }) // no mixes inside mixes
  const totalOz = prep.reduce((s, m) => s + m.totalOz, 0)

  async function addMix() {
    const sort = Math.max(-1, ...plan.drinks.map((d) => d.sort_order ?? 0)) + 1
    const row = await store.insert('planner_drinks', {
      event_year_id: plan.settings.event_year_id, type: 'mix', name: 'New mix', active: true, serving_oz: 0,
      description: '', garnish: '', notes: '', sort_order: sort, ingredients: [{ name: '', oz: 1, source: 'rd' }],
    })
    setTimeout(() => document.getElementById(`mix-${row.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-faint text-sm max-w-3xl">
          Pre-made mixes, made ahead and sent to the bars. A drink uses one by picking it as an ingredient (Drinks tab);
          the bars get the mix, and the Shopping List counts what's in it. Totals include the {state.event.overageMix}% mix overage.
        </p>
        <span className="flex gap-2 print:hidden">
          <button className="btn" onClick={() => window.print()}>Print</button>
          <button className="btn btn-primary" onClick={addMix}>+ Add mix</button>
        </span>
      </div>

      {prep.length > 0 ? (
        <div className="card flex gap-6 flex-wrap">
          <div><div className="text-faint text-xs">Mixes</div><div className="font-mono text-lg">{prep.length}</div></div>
          <div><div className="text-faint text-xs">All mixes together</div><div className="font-mono text-lg">{gal(totalOz)} gal</div></div>
        </div>
      ) : (
        <div className="card text-faint text-sm text-center py-8">No mixes yet. Add one, then pick it as an ingredient in a drink.</div>
      )}

      {prep.map((m) => rows[m.mix.id] && (
        <MixCard key={m.mix.id} row={rows[m.mix.id]} m={m} plan={plan} store={store} catalog={catalog} snpOz={state.event.snpOz} />
      ))}
    </>
  )
}
