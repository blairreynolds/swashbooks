import { useState } from 'react'
import { SOURCES, VESSELS, TAP_EQUIPMENT, hasTaps, calcShoppingList, calcByBar, calcServingsAtBar, findInventory, calcPrep } from '../../lib/plannerCalc'
import { SourceBadge } from './widgets'
import { fmtInt } from '../../lib/format'

const OUTPUTS = [
  { key: 'beam', label: 'Beam-Suntory Order' },
  { key: 'shopping', label: 'Shopping List' },
  { key: 'distribution', label: 'Distribution' },
  { key: 'preplist', label: 'Prep List' },
  { key: 'barsheet', label: 'Bar Sheets' },
  { key: 'menubrief', label: 'Menu Brief' },
]

const Empty = ({ children }) => <div className="card text-faint text-sm text-center py-8">{children}</div>

const byOzDesc = (a, b) => b.oz - a.oz

// The bar's assigned drinks that are switched on (inactive ones are hidden everywhere).
const activeDrinks = (state, bar) => bar.drinks
  .map((a) => ({ a, d: state.drinks.find((x) => x.id === a.drinkId) }))
  .filter(({ d }) => d?.active)

// Every tap on a bar, in order, with the keg's name (or null if it's empty).
function tapList(state, bar) {
  if (!hasTaps(bar.equipment) || !bar.tapCount) return []
  return Array.from({ length: bar.tapCount }, (_, i) => {
    const t = bar.taps.find((x) => x.tap === i + 1)
    return { tap: i + 1, name: state.inventory.find((it) => it.id === t?.inventoryId)?.name || null }
  })
}

function TapLines({ taps }) {
  if (!taps.length) return null
  return (
    <div className="mb-3">
      <div className="text-faint text-[10px] uppercase tracking-widest font-semibold mb-1">On tap</div>
      <div className="flex flex-col gap-0.5 text-sm">
        {taps.map((t) => (
          <div key={t.tap}><span className="text-faint font-mono text-xs mr-2">{t.tap}</span>{t.name ?? <span className="text-faint italic">empty</span>}</div>
        ))}
      </div>
    </div>
  )
}

function BeamOrder({ state }) {
  const items = Object.values(calcShoppingList(state).beam || {}).sort(byOzDesc)
  const { bottleOz, attendees, drinksPer, overageSpirits, name } = state.event
  if (!items.length) return <Empty>No Beam-Suntory items found. Tag ingredients with the "Beam-Suntory" source.</Empty>
  return (
    <div className="card">
      <div className="mb-3">
        <div className="font-display text-lg">{name} — Beam-Suntory Sponsorship Request</div>
        <div className="text-faint text-xs">Based on {attendees} attendees × {drinksPer} drinks, {overageSpirits}% overage buffer</div>
      </div>
      <table className="tbl">
        <thead>
          <tr><th>Spirit / product</th><th className="td-num">Total oz needed</th><th className="td-num">750ml bottles</th><th className="td-num">Cases (12-pk)</th><th>Notes</th></tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const bottles = Math.ceil(item.oz / bottleOz)
            const inv = findInventory(state, item.name)
            const inHand = inv ? inv.inHand : 0
            const stillNeed = Math.max(0, bottles - inHand)
            return (
              <tr key={item.name}>
                <td className="font-semibold">{item.name}</td>
                <td className="td-num">{fmtInt(item.oz)}</td>
                <td className="td-num">{bottles} <span className="text-faint text-xs">({inHand} on hand)</span></td>
                <td className={`td-num font-semibold ${stillNeed > 0 ? 'text-gold' : 'text-grn'}`}>
                  {stillNeed > 0 ? `${Math.ceil(stillNeed / 12)} cases` : '✓ covered'}
                </td>
                <td className="text-faint text-xs">{inv?.notes || ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

const SHOPPING_SECTIONS = [
  { key: 'you', label: 'You Buy (BG Reynolds + specialty)' },
  { key: 'rd', label: 'Restaurant Depot' },
  { key: 'nick', label: 'Bar Manager (Nick) supplies' },
  { key: 'sponsor', label: 'Sponsored / Provided' },
]

function ShoppingList({ state }) {
  const list = calcShoppingList(state)
  const { bottleOz, snpOz } = state.event
  const sections = SHOPPING_SECTIONS
    .map((sec) => ({ ...sec, items: Object.values(list[sec.key] || {}).sort(byOzDesc) }))
    .filter((sec) => sec.items.length)
  const venue = Object.values(list.venue || {}).filter((it) => it.oz > 0).sort(byOzDesc)
  if (!sections.length && !venue.length) return <Empty>Add drinks with ingredients to generate a shopping list.</Empty>
  return <>{sections.map((sec) => (
    <div key={sec.key} className="card">
      <div className="flex items-baseline justify-between mb-2">
        <span className="font-semibold" style={{ color: SOURCES[sec.key].color }}>{sec.label}</span>
        <span className="text-faint text-xs">{sec.items.length} items</span>
      </div>
      <table className="tbl">
        <thead>
          <tr><th>Item</th><th className="td-num">oz needed</th><th className="td-num">Bottles / containers</th><th className="td-num">Stor'n Pours ({snpOz} oz)</th><th>Notes</th></tr>
        </thead>
        <tbody>
          {sec.items.map((item) => (
            <tr key={item.name}>
              <td className="font-semibold">{item.name}</td>
              <td className="td-num">{fmtInt(item.oz)}</td>
              <td className="td-num">{Math.ceil(item.oz / bottleOz)}</td>
              <td className="td-num">{Math.ceil(item.oz / snpOz)}</td>
              <td className="text-faint text-xs">{findInventory(state, item.name)?.notes || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ))}
    {venue.length > 0 && (
      <div className="card">
        <div className="flex items-baseline justify-between mb-2">
          <span className="font-semibold" style={{ color: SOURCES.venue.color }}>From the venue's taps — unlimited, nothing to buy</span>
          <span className="text-faint text-xs">{venue.length} items</span>
        </div>
        <div className="text-sm text-muted">{venue.map((it) => `${it.name} (about ${fmtInt(it.oz)} oz)`).join(' · ')}</div>
      </div>
    )}
  </>
}

// Every mix to make: its ingredients for the whole event and the containers
// to fill. Container counts are the bars' counts added up (each bar's are
// rounded up on their own, so that's what actually gets filled).
const gal = (oz) => (oz / 128).toFixed(oz >= 1280 ? 0 : 1)
const ozGal = (oz) => (oz >= 64 ? `${fmtInt(oz)} oz · ${gal(oz)} gal` : `${(Math.round(oz * 10) / 10).toLocaleString('en-US')} oz`)
const VESSEL_ORDER = ['snp', 'gallon', 'bucket']
function containerTotals(bars) {
  const by = {}
  for (const r of bars) by[r.vessel] = { vessel: r.vessel, vesselOz: r.vesselOz, count: (by[r.vessel]?.count ?? 0) + r.containers }
  return VESSEL_ORDER.map((v) => by[v]).filter(Boolean)
}
const containerText = (list) => list.map((c) => `${c.count} × ${VESSELS[c.vessel] ?? c.vessel} (${fmtInt(c.vesselOz)} oz)`).join(' + ')

function PrepList({ state }) {
  const mixes = calcPrep(state).filter((m) => m.totalOz > 0)
  if (!mixes.length) return <Empty>No mixes to make yet. Add mixes on the Prep tab and pick them as an ingredient in active drinks.</Empty>
  const all = containerTotals(mixes.flatMap((m) => m.bars))
  const totalOz = mixes.reduce((s, m) => s + m.totalOz, 0)
  return (
    <>
      <div className="card">
        <div className="font-display text-lg">{state.event.name} — Prep List</div>
        <div className="text-faint text-sm">
          {mixes.length} mixes · {gal(totalOz)} gal in all, incl. the {state.event.overageMix}% mix overage
        </div>
        {all.length > 0 && <div className="text-sm mt-2"><span className="text-faint">Containers to have ready:</span> <span className="font-semibold">{containerText(all)}</span></div>}
      </div>
      {mixes.map((m) => {
        const containers = containerTotals(m.bars)
        return (
          <div key={m.mix.id} className="card break-inside-avoid">
            <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2">
              <div>
                <div className="font-display text-xl">{m.mix.name.trim() || '(unnamed mix)'}</div>
                <div className="text-faint text-sm">For {m.uses.map((u) => u.drink.name.trim()).join(', ')} · {fmtInt(m.servings)} servings</div>
              </div>
              <div className="text-right">
                <div className="font-mono text-lg">{gal(m.totalOz)} gal</div>
                <div className="text-faint text-xs">{fmtInt(m.totalOz)} oz</div>
              </div>
            </div>
            {m.hasRecipe ? (
              <table className="tbl">
                <thead>
                  <tr><th>Ingredient</th><th>Source</th><th className="td-num">Per gallon</th><th className="td-num">Total to use</th></tr>
                </thead>
                <tbody>
                  {m.ingredients.map((ing) => (
                    <tr key={ing.name}>
                      <td className="font-semibold">{ing.name}</td>
                      <td><SourceBadge source={ing.source} /></td>
                      <td className="td-num">{(Math.round(ing.perGallon * 10) / 10).toLocaleString('en-US')} oz</td>
                      <td className="td-num">{ozGal(ing.totalOz)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="text-amber text-sm">No recipe yet — add its ingredients on the Prep tab.</div>
            )}
            <div className="mt-3 pt-2 border-t border-bdr text-sm">
              <span className="text-faint">Containers:</span>{' '}
              {containers.length
                ? <><span className="font-semibold">{containerText(containers)}</span><span className="text-faint"> — {m.bars.map((r) => `${r.bar.name} ${r.containers}`).join(', ')}</span></>
                : <span className="text-faint">not on a bar yet</span>}
            </div>
            {m.mix.notes && <div className="text-faint text-xs mt-1">📌 {m.mix.notes}</div>}
          </div>
        )
      })}
    </>
  )
}

function Distribution({ state }) {
  const rows = calcByBar(state).filter((b) => b.ingredients.length)
  const { bottleOz, snpOz, galOz } = state.event
  if (!rows.length) return <Empty>Assign drinks to bars (Bars tab) to generate a distribution list. Servings are calculated automatically from attendee count.</Empty>
  return rows.map(({ bar, ingredients }) => (
    <div key={bar.id} className="card">
      <div className="flex items-baseline justify-between mb-2">
        <span className="font-display text-lg">{bar.name}</span>
        <span className="text-faint text-sm">{bar.location}</span>
      </div>
      <div className="flex gap-1.5 flex-wrap mb-2">
        {activeDrinks(state, bar).map(({ a, d }) => {
          const srv = a.override > 0 ? a.override : Math.round(calcServingsAtBar(state, a.drinkId, bar.id))
          return <span key={a.id} className="chip chip-green">{d.name}: {srv} srv</span>
        })}
      </div>
      <table className="tbl">
        <thead>
          <tr><th>Ingredient</th><th>Source</th><th className="td-num">oz total</th><th className="td-num">Bottles</th><th className="td-num">Stor'n Pours</th><th className="td-num">Backup gallons</th></tr>
        </thead>
        <tbody>
          {[...ingredients].sort(byOzDesc).map((ing) => {
            if (ing.source === 'venue') {
              return (
                <tr key={ing.name}>
                  <td className="font-semibold">{ing.name}</td>
                  <td><SourceBadge source={ing.source} /></td>
                  <td className="td-num text-faint">{fmtInt(ing.oz)}</td>
                  <td colSpan={3} className="text-faint text-xs">On the venue's tap — nothing to send</td>
                </tr>
              )
            }
            const isLiquid = ing.isMix || !['beam', 'nick'].includes(ing.source) || ing.name.toLowerCase().includes('mix')
            return (
              <tr key={ing.name}>
                <td className="font-semibold">{ing.name}</td>
                <td>{ing.isMix ? <span className="chip chip-gold whitespace-nowrap" title="Made ahead (Prep tab)">Pre-made mix</span> : <SourceBadge source={ing.source} />}</td>
                <td className="td-num">{fmtInt(ing.oz)}</td>
                <td className="td-num">{isLiquid ? '—' : Math.ceil(ing.oz / bottleOz)}</td>
                <td className="td-num">{isLiquid ? Math.ceil(ing.oz / snpOz) : '—'}</td>
                <td className="td-num text-faint">{isLiquid ? Math.ceil(ing.oz / galOz) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {bar.notes && <div className="text-faint text-xs mt-2 pt-2 border-t border-bdr">📌 {bar.notes}</div>}
    </div>
  ))
}

function BarSheets({ state }) {
  if (!state.bars.length) return <Empty>No bars yet.</Empty>
  return state.bars.map((bar) => {
    const drinks = activeDrinks(state, bar).map(({ d }) => d)
    return (
      <div key={bar.id} className="card break-inside-avoid">
        <div className="flex justify-between items-baseline mb-3 gap-4">
          <div>
            <div className="font-display text-xl">{bar.name}</div>
            <div className="text-faint text-sm">{bar.location}</div>
          </div>
          <div className="text-right text-xs text-muted">
            <div>Shift 1: {bar.shift1}</div>
            <div>Shift 2: {bar.shift2}</div>
          </div>
        </div>
        {bar.equipment.length > 0 && (
          <div className="flex gap-1.5 flex-wrap mb-3">
            {bar.equipment.map((e) => <span key={e} className="chip chip-muted">{e}{TAP_EQUIPMENT.includes(e) ? ` (${bar.tapCount})` : ''}</span>)}
          </div>
        )}
        <TapLines taps={tapList(state, bar)} />
        {drinks.length ? (
          <>
            <div className="text-faint text-[10px] uppercase tracking-widest font-semibold mb-1">Menu</div>
            {drinks.map((d, i) => (
              <div key={`${d.id}-${i}`} className="py-2 border-b border-bdr">
                <div className="flex justify-between items-baseline gap-3">
                  <div className="font-semibold">{d.name}</div>
                  <div className="text-xs text-muted">{d.servingOz} oz serving · {d.garnish || 'no garnish'}</div>
                </div>
                {d.description && <div className="text-sm text-muted mt-0.5">{d.description}</div>}
                <div className="flex gap-1.5 flex-wrap mt-1.5">
                  {d.ingredients.map((ing, j) => (
                    <span key={j} className="chip chip-muted font-normal">{ing.oz} oz {ing.name}</span>
                  ))}
                </div>
              </div>
            ))}
          </>
        ) : <div className="text-faint text-sm">No drinks assigned</div>}
        {bar.notes && <div className="mt-3 p-2 rounded bg-card2 text-sm text-muted">📌 {bar.notes}</div>}
      </div>
    )
  })
}

function MenuBrief({ state }) {
  const bars = state.bars
    .map((bar) => ({
      bar,
      drinks: activeDrinks(state, bar).map(({ d }) => d),
      onTap: tapList(state, bar).filter((t) => t.name),
    }))
    .filter((b) => b.drinks.length || b.onTap.length)
  if (!bars.length) return <Empty>Assign drinks or kegs to bars to generate the menu brief.</Empty>
  return (
    <>
      <div className="card">
        <div className="font-display text-lg">{state.event.name} — Menu Brief</div>
        <div className="text-faint text-sm">For graphic design. Each bar's assigned drinks with full descriptions and garnish.</div>
      </div>
      {bars.map(({ bar, drinks, onTap }) => (
        <div key={bar.id} className="card break-inside-avoid">
          <div className="flex items-baseline justify-between gap-3 mb-3 pb-2 border-b border-bdr flex-wrap">
            <div>
              <div className="font-display text-xl">{bar.name}</div>
              <div className="text-faint text-sm">{bar.location}</div>
            </div>
            <div className="flex gap-1.5 flex-wrap">
              {bar.equipment.map((e) => <span key={e} className="chip chip-muted">{e}</span>)}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            {drinks.map((d, i) => {
              const isNA = d.type === 'na'
              return (
                <div
                  key={`${d.id}-${i}`}
                  className="grid grid-cols-[1fr_auto] gap-4 p-3 rounded bg-card2"
                  style={{ borderLeft: `3px solid ${isNA ? SOURCES.rd.color : 'var(--gold)'}` }}
                >
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-semibold">{d.name}</span>
                      {isNA && <SourceBadge source="rd" />}
                    </div>
                    {d.description
                      ? <div className="text-sm text-muted">{d.description}</div>
                      : <div className="text-xs text-faint italic">No description added</div>}
                  </div>
                  <div className="text-right">
                    {d.garnish && (
                      <>
                        <div className="text-[10px] uppercase tracking-wider text-faint font-semibold">Garnish</div>
                        <div className="text-sm">{d.garnish}</div>
                      </>
                    )}
                    <div className="text-xs text-faint mt-1">{d.servingOz} oz</div>
                  </div>
                </div>
              )
            })}
          </div>
          {onTap.length > 0 && (
            <div className={`p-3 rounded bg-card2 ${drinks.length ? 'mt-2' : ''}`} style={{ borderLeft: '3px solid var(--amber)' }}>
              <div className="text-[10px] uppercase tracking-wider text-faint font-semibold mb-1">On tap</div>
              <div className="text-sm">{[...new Set(onTap.map((t) => t.name))].join(' · ')}</div>
            </div>
          )}
          {bar.notes && <div className="text-faint text-xs mt-3 pt-2 border-t border-bdr">📌 {bar.notes}</div>}
        </div>
      ))}
    </>
  )
}

const VIEWS = { beam: BeamOrder, shopping: ShoppingList, distribution: Distribution, preplist: PrepList, barsheet: BarSheets, menubrief: MenuBrief }

export default function OutputsTab({ state }) {
  const [which, setWhich] = useState('beam')
  const View = VIEWS[which]
  return (
    <>
      <div className="flex items-center justify-between gap-3 flex-wrap print:hidden">
        <div className="flex gap-1 flex-wrap">
          {OUTPUTS.map((o) => (
            <button key={o.key} className={`btn btn-sm ${which === o.key ? 'btn-primary' : ''}`} onClick={() => setWhich(o.key)}>
              {o.label}
            </button>
          ))}
        </div>
        <button className="btn" onClick={() => window.print()}>Print</button>
      </div>
      <View state={state} />
    </>
  )
}
