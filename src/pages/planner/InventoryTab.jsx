import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useApp } from '../../lib/AppContext'
import { calcNeededIngredients, calcShoppingList, ozPerUnit, isKeg, tapsByKeg, INGREDIENT_CATEGORIES, guessCategory, renameIngredient, setIngredientSource } from '../../lib/plannerCalc'
import { stageOf } from '../../lib/sponsors'
import { NumField, SourceSelect } from './widgets'
import { fmtInt } from '../../lib/format'

function NeededCells({ item, neededOz, bottleOz, onTaps }) {
  // A keg row is one keg on (at most) one tap: needed once it's on a tap.
  if (isKeg(item)) {
    if (!onTaps) return <><td className="td-num text-faint" title="Not on any tap">—</td><td className="td-num text-faint">—</td></>
    const short = Math.max(0, 1 - (Number(item.in_hand) || 0))
    return (
      <>
        <td className="td-num text-muted" title="One keg, on one tap">1</td>
        <td className={`td-num font-semibold ${short > 0 ? 'text-gold' : 'text-grn'}`}>{short > 0 ? `+${short}` : '✓'}</td>
      </>
    )
  }
  // On the venue's taps: unlimited, nothing to bring.
  if (item.source === 'venue') {
    return (
      <>
        <td className="td-num text-muted" title={neededOz > 0 ? `About ${fmtInt(neededOz)} oz poured` : 'Not used by any active recipe yet'}>Unlimited</td>
        <td className="td-num text-faint" title="The venue provides it on tap">venue</td>
      </>
    )
  }
  if (!(neededOz > 0)) {
    return (
      <>
        <td className="td-num text-faint" title="Not used by any active recipe or bar assignment">—</td>
        <td className="td-num text-faint">—</td>
      </>
    )
  }
  const per = ozPerUnit(item.unit, bottleOz)
  if (!per) {
    return (
      <>
        <td className="td-num text-muted">{fmtInt(neededOz)} oz</td>
        <td className="td-num text-faint" title={`Can't convert oz to "${item.unit}" — set the unit to oz or bottles to compare`}>?</td>
      </>
    )
  }
  const neededQty = neededOz / per
  const short = Math.max(0, neededQty - (Number(item.in_hand) || 0))
  return (
    <>
      <td className="td-num text-muted">{neededQty.toFixed(1)}</td>
      <td className={`td-num font-semibold ${short > 0 ? 'text-gold' : 'text-grn'}`}>{short > 0 ? `+${short.toFixed(1)}` : '✓'}</td>
    </>
  )
}

export default function InventoryTab({ store, state }) {
  const { plan } = store
  const { canSee } = useApp()
  const showSponsors = canSee('sponsors')
  const [prospects, setProspects] = useState([])
  const yearId = plan.settings.event_year_id
  useEffect(() => {
    if (!showSponsors) return
    supabase.from('sponsor_prospects').select('id, name, status').eq('event_year_id', yearId).order('name')
      .then(({ data }) => setProspects(data ?? []))
  }, [showSponsors, yearId])
  const usage = tapsByKeg(state)
  const items = [...plan.inventory].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
  const needed = calcNeededIngredients(state)
  const bottleOz = state.event.bottleOz
  const set = (id, patch) => store.update('planner_inventory', id, patch)

  // Ingredients the plan needs that have no inventory row (matched by exact name, any case).
  const tracked = new Set(items.map((i) => i.name.trim().toLowerCase()))
  const shopping = calcShoppingList(state)
  const untracked = Object.values(shopping)
    .flatMap((bySrc) => Object.values(bySrc))
    .filter((it) => it.oz > 0 && it.source !== 'venue' && !tracked.has(it.name.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))

  function addItem(defaults = {}) {
    const sort = Math.max(-1, ...plan.inventory.map((i) => i.sort_order ?? 0)) + 1
    store.insert('planner_inventory', {
      event_year_id: plan.settings.event_year_id, name: '', source: 'you', in_hand: 0, unit: 'bottles', notes: '', sort_order: sort, ...defaults,
    })
  }

  // Renaming an item renames it in this year's drinks too, once you leave the box.
  const nameAtFocus = useRef({})
  const [note, setNote] = useState(null)
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(null), 6000)
    return () => clearTimeout(t)
  }, [note])
  function finishRename(item, to) {
    const from = nameAtFocus.current[item.id]
    delete nameAtFocus.current[item.id]
    const changes = renameIngredient(plan, item.id, from, to)
    changes.forEach((c) => store.update('planner_drinks', c.id, { ingredients: c.ingredients }))
    if (changes.length) setNote({ id: item.id, text: `Renamed in ${changes.length} ${changes.length === 1 ? 'drink' : 'drinks'}.` })
  }

  // Marking an item as on the venue's taps (or taking it off) marks it in the drinks too.
  function setSource(item, source) {
    set(item.id, { source })
    if (source !== 'venue' && item.source !== 'venue') return
    const changes = setIngredientSource(plan, item.name, source)
    changes.forEach((c) => store.update('planner_drinks', c.id, { ingredients: c.ingredients }))
    if (changes.length) setNote({ id: item.id, text: `Source updated in ${changes.length} ${changes.length === 1 ? 'drink' : 'drinks'}.` })
  }

  // A second keg of the same beer is its own row, so it can go on its own tap.
  const anotherKeg = (k) => addItem({
    name: k.name, source: k.source, unit: k.unit, notes: k.notes ?? '',
    sponsor_prospect_id: k.sponsor_prospect_id ?? null, category: k.category ?? null, in_hand: Math.min(1, Number(k.in_hand) || 0),
  })

  return (
    <>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-faint text-sm">
          On hand vs. needed. "Needed" is shown in each item's own unit — oz, or bottles at {bottleOz} oz each. Kegs are one row per keg, and each goes on one tap; In hand is 1 once it's arrived. Source "Venue (on tap)" is unlimited from the venue (soda gun, cola, hot water) and is never bought.
        </p>
        <span className="flex gap-2 print:hidden">
          <button className="btn" onClick={() => addItem({ unit: 'kegs', source: 'sponsor', category: 'beer' })} title="A keg item, ready to put on a bar's taps">+ Add keg</button>
          <button className="btn btn-primary" onClick={() => addItem()}>+ Add item</button>
        </span>
      </div>

      <div className="card overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>Item</th><th>Source</th><th title="Groups the ingredient list on the Drinks tab">Category</th><th className="td-num">In hand</th><th>Unit</th>
              <th className="td-num">Needed</th><th className="td-num">Still need</th>{showSponsors && <th>Sponsor</th>}<th>Notes</th><th />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <input
                    className="input min-w-44"
                    value={item.name}
                    placeholder="Item name"
                    onFocus={() => { nameAtFocus.current[item.id] = item.name }}
                    onBlur={(e) => finishRename(item, e.target.value)}
                    onChange={(e) => set(item.id, { name: e.target.value })}
                  />
                  {note?.id === item.id && <div className="text-grn text-xs mt-0.5" role="status">{note.text}</div>}
                  {isKeg(item) && (
                    <div className="text-faint text-xs mt-0.5">
                      {usage[item.id]?.length
                        ? `On tap: ${usage[item.id][0].barName} ${usage[item.id][0].tap}`
                        : 'Not on a tap yet (Bars tab)'}
                      {' · '}
                      <button type="button" className="text-gold hover:underline print:hidden" title="Another keg of the same thing, as its own row" onClick={() => anotherKeg(item)}>+1 keg</button>
                      {Number(item.in_hand) > 1 && <span className="text-amber"> · One row is one keg — use +1 keg for each extra keg</span>}
                    </div>
                  )}
                </td>
                <td><SourceSelect className="min-w-36" value={item.source} onChange={(v) => setSource(item, v)} /></td>
                <td>
                  <select
                    className={`input min-w-36 ${item.category ? '' : 'text-faint'}`}
                    value={item.category ?? ''}
                    title={item.category ? '' : 'Guessed from the name; pick one to set it'}
                    onChange={(e) => set(item.id, { category: e.target.value || null })}
                  >
                    <option value="">Auto: {INGREDIENT_CATEGORIES.find((c) => c.key === guessCategory(item))?.label}</option>
                    {INGREDIENT_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  </select>
                </td>
                <td><NumField className="!w-24 text-right" value={item.in_hand} min="0" step="0.5" onChange={(v) => set(item.id, { in_hand: v })} /></td>
                <td><input className="input !w-24" value={item.unit} onChange={(e) => set(item.id, { unit: e.target.value })} /></td>
                <NeededCells item={item} neededOz={needed[item.name.trim().toLowerCase()] || 0} bottleOz={bottleOz} onTaps={usage[item.id]?.length ?? 0} />
                {showSponsors && (
                  <td>
                    <select
                      className="input min-w-36"
                      value={item.sponsor_prospect_id ?? ''}
                      title="Who donated it (from the Sponsors page)"
                      onChange={(e) => set(item.id, { sponsor_prospect_id: e.target.value || null })}
                    >
                      <option value="">—</option>
                      {prospects.map((sp) => <option key={sp.id} value={sp.id}>{sp.name} ({stageOf(sp.status).label})</option>)}
                    </select>
                  </td>
                )}
                <td><input className="input min-w-40" value={item.notes ?? ''} placeholder="Notes" onChange={(e) => set(item.id, { notes: e.target.value })} /></td>
                <td>
                  <button type="button" className="btn btn-sm btn-danger" title="Remove item" onClick={() => store.remove('planner_inventory', item.id)}>×</button>
                </td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan={showSponsors ? 10 : 9} className="text-faint text-center py-6">No inventory items yet.</td></tr>}
          </tbody>
        </table>
      </div>

      {untracked.length > 0 && (
        <div className="card flex flex-col gap-2 print:hidden">
          <div className="section-title">Needed but not in inventory</div>
          <p className="text-faint text-xs">
            Recipe ingredients with no inventory row of the exact same name. Add a row to track them —
            or rename an existing row (e.g. "Mai Tai Mix") to match the recipe.
          </p>
          <div className="flex gap-1.5 flex-wrap">
            {untracked.map((it) => (
              <button
                key={`${it.source}:${it.name}`}
                type="button"
                className="btn btn-sm"
                title={`${fmtInt(it.oz)} oz needed — click to add an inventory row`}
                onClick={() => addItem({ name: it.name, source: it.source, unit: it.source === 'beam' || it.source === 'nick' ? 'bottles' : 'oz' })}
              >
                + {it.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
