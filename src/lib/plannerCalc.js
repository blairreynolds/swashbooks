// Bar-program calculation engine, ported from the standalone planner
// (event-planner/swashball-planner.html). Every function is pure over a
// `state` in the original planner's shape:
//   event:     { name, date, attendees, drinksPer, snpOz, galOz, bucketOz, bottleOz,
//                overageSpirits, overageMix, overageGarnish }
//   bars[]:    { id, name, location, shift1, shift2, equipment[], notes, volumeWeight,
//                drinks[{ id, drinkId, vessel, override }],
//                tapCount, taps[{ tap, inventoryId }] }
//   drinks[]:  { id, type, name, active, servingOz, description, garnish, notes,
//                ingredients[{ name, oz, source }] }
//   inventory[]: { id, name, source, inHand, unit, notes, sponsorId }
//
// Model:
//   Total cocktail servings = attendees × drinksPer
//   Each active cocktail gets totalServings / numActiveCocktails
//   Each bar serving that cocktail gets cocktailServings × (bar weight / sum of weights
//   of bars serving it); a per-assignment override replaces the calculated number.
//   Active cocktails assigned to no bar count at their full allocation.

export const SOURCES = {
  beam:    { label: 'Beam-Suntory', color: '#e8a020' },
  rd:      { label: 'Restaurant Depot', color: '#5ba0d0' },
  you:     { label: 'You Buy', color: '#3d8c5e' },
  nick:    { label: 'Bar Manager', color: '#9060c0' },
  sponsor: { label: 'Sponsored', color: '#c87030' },
  // Unlimited, on tap from the venue (soda gun, cola, hot water): never bought or counted.
  venue:   { label: 'Venue (on tap)', color: '#3aa6a0' },
}
export const isVenue = (x) => x?.source === 'venue'
// The source an ingredient counts under: its own, unless its Inventory row
// (same name, any case) is on the venue's taps.
export function sourceOf(state, ing) {
  const name = String(ing?.name ?? '').trim().toLowerCase()
  const inv = name && state?.inventory?.find((i) => String(i.name ?? '').trim().toLowerCase() === name)
  return isVenue(inv) ? 'venue' : (ing?.source || 'you')
}

// Shots are poured straight from the bottle; like beer and N/A they don't
// share the even cocktail split.
export const DRINK_TYPES = { cocktail: 'Cocktail', shot: 'Shot', beer: 'Beer/Wine', na: 'Non-Alcoholic' }

// ── Pre-made mixes ──
// A mix is a planner_drinks row of type 'mix' whose ingredients are its
// sub-ingredients (amounts for one batch; only the proportions matter). A
// drink uses a mix by naming it as an ingredient (same name, any case). The
// bars get the mix itself (Distribution, Bar Sheets); buying (Shopping List,
// Beam order, Inventory) counts what's in it. A mix with no recipe yet counts
// as itself everywhere. Mixes aren't nested: a mix inside a mix is plain.
export const isMix = (d) => d?.type === 'mix'
const nameKey = (s) => String(s ?? '').trim().toLowerCase()
export function findMix(state, name) {
  const k = nameKey(name)
  return k ? state.drinks.find((d) => isMix(d) && nameKey(d.name) === k) : undefined
}
const partsOf = (mix) => (mix?.ingredients ?? []).filter((i) => nameKey(i.name) && Number(i.oz) > 0)
// What one drink ingredient is made of: itself, or a mix's sub-ingredients
// scaled to the amount of mix used.
export function expandIngredient(state, ing) {
  const parts = partsOf(findMix(state, ing.name))
  const total = parts.reduce((s, p) => s + Number(p.oz), 0)
  if (!total) return [ing]
  return parts.map((p) => ({ ...p, name: p.name.trim(), oz: (Number(p.oz) / total) * Number(ing.oz) }))
}

export const TAPS = 'Taps'
export const KEGERATOR = 'Kegerator' // a portable tap: same tap count and kegs as Taps
export const TAP_EQUIPMENT = [KEGERATOR, TAPS]
export const hasTaps = (equipment) => (equipment ?? []).some((e) => TAP_EQUIPMENT.includes(e))
// "Taps", "Kegerator", or "Taps & kegerator" for whichever the bar has.
export const tapsLabel = (equipment) => {
  const on = TAP_EQUIPMENT.filter((e) => (equipment ?? []).includes(e))
  return on.length === 2 ? 'Taps & kegerator' : (on[0] ?? TAPS)
}
export const EQUIPMENT_OPTIONS = [
  KEGERATOR, TAPS, 'Slushee Machine', 'Air Pot', 'Portable Bar',
  'Ice Bin/Cooler', 'Dump Bucket', "Stor'n Pour Station", 'Speed Rail', 'POS Terminal',
]

// Kegs are inventory items counted in kegs ("kegs", "1/2 bbl kegs", …).
export const isKeg = (item) => /\bkegs?\b/i.test(item?.unit ?? '')

// What kind of ingredient an item is. Inventory rows store one (category);
// anything without one is guessed from its name.
export const INGREDIENT_CATEGORIES = [
  { key: 'spirits', label: 'Spirits' },
  { key: 'syrups', label: 'Syrups & mixes' },
  { key: 'juices', label: 'Juices' },
  { key: 'mixers', label: 'Mixers & soda' },
  { key: 'beer', label: 'Beer, wine & seltzer' },
  { key: 'garnish', label: 'Garnish' },
  { key: 'other', label: 'Other' },
]
export const CATEGORY_KEYS = INGREDIENT_CATEGORIES.map((c) => c.key)

export function guessCategory(item) {
  const n = String(item?.name ?? '').toLowerCase()
  if (isKeg(item) || /-196|\b(beer|ale|ipa|lager|pils(ner)?|stout|porter|cider|mead|wine|prosecco|champagne|cava|hard seltzer)\b/.test(n)) return 'beer'
  if (/syrup|cordial/.test(n)) return 'syrups'
  if (/juice|\bpog\b|pur[eé]e|nectar/.test(n)) return 'juices'
  if (/ginger beer|\bgb\b|\bcola\b|\bcoke\b|soda|tonic|seltzer|sparkling|\bwater\b|lemonade/.test(n)) return 'mixers'
  if (/\bmix\b|grenadine|falernum|orgeat|bitters|\bpunch\b|fassionola|bg reynolds|\bhoney\b|demerara/.test(n)) return 'syrups'
  if (/\brum\b|vodka|\bgin\b|whisk|bourbon|tequila|mezcal|brandy|cognac|liqueur|cura[cç]ao|amaro|vermouth|overproof|absinthe|pernod|herbsaint|aperol|campari|effen|hornitos|cruzan|jim beam|kilbeggan|gordon|\botr\b|on the rocks/.test(n)) return 'spirits'
  if (/garnish|wedge|wheel|peel|twist|\bmint\b|cherr|orchid|glitter|fairy dust|celery|cinnamon stick|umbrella/.test(n)) return 'garnish'
  return 'other'
}

export const categoryOf = (item) => (CATEGORY_KEYS.includes(item?.category) ? item.category : guessCategory(item))

// Renaming an Inventory item carries over to the drinks that use it (names
// match trimmed, any case, the same way the Inventory compare does). Returns
// [{ id, ingredients }] for each drink that changes; [] when nothing should.
// Skipped when the old name is blank, unchanged, or still on another
// Inventory row (then the drinks already match that row).
export function renameIngredient({ inventory = [], drinks = [] }, itemId, from, to) {
  const key = (s) => String(s ?? '').trim().toLowerCase()
  const next = String(to ?? '').trim()
  if (!key(from) || !next || String(from).trim() === next) return []
  if (inventory.some((it) => it.id !== itemId && key(it.name) === key(from))) return []
  const out = []
  for (const d of drinks) {
    const ings = d.ingredients ?? []
    if (!ings.some((ing) => key(ing.name) === key(from))) continue
    out.push({ id: d.id, ingredients: ings.map((ing) => (key(ing.name) === key(from) ? { ...ing, name: next } : ing)) })
  }
  return out
}

// Marking an Inventory item as on the venue's taps (or taking it off) carries
// over to the drinks that use it, so their Source shows it too. Returns
// [{ id, ingredients }] for each drink that changes.
export function setIngredientSource({ drinks = [] }, name, source) {
  const key = (s) => String(s ?? '').trim().toLowerCase()
  if (!key(name) || !source) return []
  const out = []
  for (const d of drinks) {
    const ings = d.ingredients ?? []
    if (!ings.some((ing) => key(ing.name) === key(name) && ing.source !== source)) continue
    out.push({ id: d.id, ingredients: ings.map((ing) => (key(ing.name) === key(name) ? { ...ing, source } : ing)) })
  }
  return out
}

// Every ingredient the plan knows: Inventory items first, then names used in
// drinks that have no Inventory row (matched by name, any case). Works on rows
// or state. -> [{ name, source, category, inInventory }], sorted by name.
export function ingredientCatalog({ inventory = [], drinks = [] }, { mixes = true } = {}) {
  const out = new Map()
  for (const m of drinks) {
    const name = String(m.name ?? '').trim()
    if (!isMix(m) || !name || out.has(name.toLowerCase())) continue
    if (mixes) out.set(name.toLowerCase(), { name, source: 'you', category: 'mix', inInventory: false, isMix: true })
    else out.set(name.toLowerCase(), null) // keep its name out of a mix's own picker
  }
  for (const it of inventory) {
    const name = String(it.name ?? '').trim()
    if (!name || out.has(name.toLowerCase())) continue
    out.set(name.toLowerCase(), { name, source: it.source || 'you', category: categoryOf(it), inInventory: true })
  }
  const used = new Map() // lowercased name -> { name, sources: { source: count } }
  for (const d of drinks) {
    for (const ing of d.ingredients ?? []) {
      const name = String(ing.name ?? '').trim()
      const key = name.toLowerCase()
      if (!name || out.has(key)) continue
      const u = used.get(key) ?? { name, sources: {} }
      u.sources[ing.source || 'you'] = (u.sources[ing.source || 'you'] ?? 0) + 1
      used.set(key, u)
    }
  }
  for (const [key, u] of used) {
    const source = Object.entries(u.sources).sort((a, b) => b[1] - a[1])[0][0]
    out.set(key, { name: u.name, source, category: guessCategory({ name: u.name }), inInventory: false })
  }
  return [...out.values()].filter(Boolean).sort((a, b) => a.name.localeCompare(b.name))
}

// Where each keg is tapped: inventoryId -> [{ barId, barName, tap }], in bar order.
export function tapsByKeg(state) {
  const out = {}
  for (const bar of state.bars) {
    if (!hasTaps(bar.equipment)) continue
    for (const t of bar.taps ?? []) {
      if (!t.inventoryId || t.tap > bar.tapCount) continue
      ;(out[t.inventoryId] ??= []).push({ barId: bar.id, barName: bar.name, tap: t.tap })
    }
  }
  return out
}

export const VESSELS = {
  snp: "Stor'n Pour", gallon: 'Gallon jug', bucket: 'Bucket', bottle: 'Bottle', keg: 'Keg', can: 'Cans',
}

export function getActiveCocktails(state) {
  return state.drinks.filter((d) => d.active && d.type === 'cocktail')
}

export function getTotalServings(state) {
  const { attendees, drinksPer } = state.event
  return attendees * drinksPer
}

export function getServingsPerCocktail(state) {
  const active = getActiveCocktails(state)
  if (!active.length) return 0
  return getTotalServings(state) / active.length
}

export function getBarsServingDrink(state, drinkId) {
  return state.bars.filter((bar) => (bar.drinks || []).some((a) => a.drinkId === drinkId))
}

// Calculated servings of drinkId at barId (before override)
export function calcServingsAtBar(state, drinkId, barId) {
  const drink = state.drinks.find((d) => d.id === drinkId)
  if (!drink || !drink.active) return 0
  const srvPerCocktail = getServingsPerCocktail(state)
  const servingBars = getBarsServingDrink(state, drinkId)
  if (!servingBars.length) return srvPerCocktail
  const totalWeight = servingBars.reduce((s, b) => s + (b.volumeWeight || 1), 0)
  const bar = state.bars.find((b) => b.id === barId)
  const weight = bar ? (bar.volumeWeight || 1) : 1
  return srvPerCocktail * (weight / totalWeight)
}

export function effectiveServings(state, assignment, barId) {
  // An inactive drink serves nothing, even with an override (the Bars tab hides it).
  if (!state.drinks.find((d) => d.id === assignment.drinkId)?.active) return 0
  if (assignment.override > 0) return assignment.override
  return calcServingsAtBar(state, assignment.drinkId, barId)
}

function overageFor(state, source) {
  const { overageSpirits, overageMix } = state.event
  const isSpirit = ['beam', 'nick'].includes(source)
  return 1 + (isSpirit ? overageSpirits : overageMix) / 100
}

// { lowercased ingredient name: oz needed incl. overage }
export function calcNeededIngredients(state) {
  const needed = {}
  const addOne = (ing, servings) => {
    const key = nameKey(ing.name) // trimmed, any case — as the Inventory compare
    if (!key) return
    needed[key] = (needed[key] || 0) + ing.oz * servings * overageFor(state, ing.source)
  }
  const add = (ing, servings) => {
    const parts = expandIngredient(state, ing)
    if (parts[0] !== ing) addOne({ ...ing, source: 'you' }, servings) // the made mix (mix overage)
    parts.forEach((p) => addOne(p, servings))
  }

  state.bars.forEach((bar) => {
    (bar.drinks || []).forEach((a) => {
      const drink = state.drinks.find((d) => d.id === a.drinkId)
      if (!drink) return
      const servings = effectiveServings(state, a, bar.id)
      if (!servings) return // inactive drink: nothing to list
      ;(drink.ingredients || []).forEach((ing) => add(ing, servings))
    })
  })

  getActiveCocktails(state).forEach((drink) => {
    if (getBarsServingDrink(state, drink.id).length) return
    const servings = getServingsPerCocktail(state)
    ;(drink.ingredients || []).forEach((ing) => add(ing, servings))
  })

  return needed
}

// [{ bar, ingredients: [{ name, source, oz, isMix }] }] — what goes out to each bar (mixes whole)
export function calcByBar(state) {
  return state.bars.map((bar) => {
    const ingredients = {}
    ;(bar.drinks || []).forEach((a) => {
      const drink = state.drinks.find((d) => d.id === a.drinkId)
      if (!drink) return
      const servings = effectiveServings(state, a, bar.id)
      if (!servings) return // inactive drink: nothing to list
      ;(drink.ingredients || []).forEach((ing) => {
        if (!ing.name) return
        const key = ing.name
        const mix = !!findMix(state, ing.name)
        const src = mix ? 'you' : sourceOf(state, ing)
        if (!ingredients[key]) ingredients[key] = { name: key, source: src, oz: 0, isMix: mix }
        ingredients[key].oz += ing.oz * servings * overageFor(state, src)
      })
    })
    return { bar, ingredients: Object.values(ingredients) }
  })
}

// { source: { ingredient name: { name, oz, source } } } — what to buy (mixes broken down)
export function calcShoppingList(state) {
  const bySource = {}
  Object.keys(SOURCES).forEach((k) => { bySource[k] = {} })

  const addIng = (whole, servings) => expandIngredient(state, whole).forEach((ing) => addOne(ing, servings))
  const addOne = (ing, servings) => {
    if (!ing.name) return
    const src = sourceOf(state, ing)
    if (!bySource[src]) bySource[src] = {}
    if (!bySource[src][ing.name]) bySource[src][ing.name] = { name: ing.name, oz: 0, source: src }
    bySource[src][ing.name].oz += ing.oz * servings * overageFor(state, src)
  }

  state.bars.forEach((bar) => {
    (bar.drinks || []).forEach((a) => {
      const drink = state.drinks.find((d) => d.id === a.drinkId)
      if (!drink) return
      const servings = effectiveServings(state, a, bar.id)
      if (!servings) return // inactive drink: nothing to list
      ;(drink.ingredients || []).forEach((ing) => addIng(ing, servings))
    })
  })

  getActiveCocktails(state).forEach((drink) => {
    if (getBarsServingDrink(state, drink.id).length) return
    const servings = getServingsPerCocktail(state)
    ;(drink.ingredients || []).forEach((ing) => addIng(ing, servings))
  })

  return bySource
}

// All the pre-made mix to make, incl. the mix overage (Setup stat).
export function calcTotalMixOz(state) {
  return calcPrep(state).reduce((s, m) => s + m.totalOz, 0)
}

// Inventory is counted in its own unit; needed amounts are in oz. Returns oz
// per one unit of `unit`, or null when the unit can't be converted (e.g. cans).
export function ozPerUnit(unit, bottleOz) {
  const u = String(unit || '').trim().toLowerCase()
  if (u === 'oz' || u === 'ounces') return 1
  if (u === 'bottles' || u === 'bottle') return bottleOz
  return null
}

export function findInventory(state, name) {
  return state.inventory.find((i) => i.name.toLowerCase() === name.toLowerCase())
}

// ── Prep: how much of each mix to make, and where it goes ──
// Each bar gets one Stor'n Pour of each mix it pours, and the rest in gallon
// jugs as backup (to refill the Stor'n Pour from).
export function mixContainers(event, oz) {
  if (!(oz > 0)) return { snp: 0, gallons: 0 }
  return { snp: 1, gallons: Math.ceil(Math.max(0, oz - event.snpOz) / event.galOz - 1e-9) }
}

// One entry per mix, in the mixes' order:
//   { mix, hasRecipe, servings, totalOz (incl. mix overage),
//     ingredients: [{ name, source, oz (for one batch), perGallon, totalOz }],
//     uses: [{ drink, mixOz, others: [ingredient], servings }],
//     bars: [{ bar, oz, servings, snp, gallons }],   (mixContainers, per bar)
//     snp, gallons }                                  (all bars together)
// Servings come from the bar assignments (as everywhere else); an active
// cocktail on no bar counts at its full share.
export function calcPrep(state) {
  const over = 1 + (Number(state.event.overageMix) || 0) / 100
  const drinks = state.drinks.filter((d) => d.active && !isMix(d))
  return state.drinks.filter(isMix).map((mix) => { // state.drinks is already in sort order
    const parts = partsOf(mix)
    const partsOz = parts.reduce((s, p) => s + Number(p.oz), 0)
    const uses = []
    const bars = new Map()
    for (const drink of drinks) {
      const ings = drink.ingredients ?? []
      const mixOz = ings.filter((i) => nameKey(i.name) === nameKey(mix.name)).reduce((s, i) => s + (Number(i.oz) || 0), 0)
      if (!(mixOz > 0)) continue
      let servings = 0
      for (const bar of state.bars) {
        for (const a of bar.drinks ?? []) {
          if (a.drinkId !== drink.id) continue
          const srv = effectiveServings(state, a, bar.id)
          if (!srv) continue
          servings += srv
          const row = bars.get(bar.id) ?? { bar, oz: 0, servings: 0 }
          row.oz += srv * mixOz * over
          row.servings += srv
          bars.set(bar.id, row)
        }
      }
      if (!servings && drink.type === 'cocktail' && !getBarsServingDrink(state, drink.id).length) servings = getServingsPerCocktail(state)
      uses.push({ drink, mixOz, servings, others: ings.filter((i) => nameKey(i.name) && nameKey(i.name) !== nameKey(mix.name) && Number(i.oz) > 0) })
    }
    const totalOz = uses.reduce((s, u) => s + u.servings * u.mixOz * over, 0)
    const barRows = [...bars.values()].map((r) => ({ ...r, ...mixContainers(state.event, r.oz) }))
    return {
      mix,
      hasRecipe: partsOz > 0,
      servings: uses.reduce((s, u) => s + u.servings, 0),
      totalOz,
      ingredients: parts.map((p) => ({
        name: p.name.trim(), source: sourceOf(state, p), oz: Number(p.oz),
        perGallon: (Number(p.oz) / partsOz) * 128, totalOz: (Number(p.oz) / partsOz) * totalOz,
      })),
      uses,
      bars: barRows,
      snp: barRows.reduce((s, r) => s + r.snp, 0),
      gallons: barRows.reduce((s, r) => s + r.gallons, 0),
    }
  })
}

// New-drink pop-up: the ingredient rows ticked "Pre-mix" become a new mix's
// sub-ingredients, and the drink gets one line of that mix where the first
// ticked row was. Blank rows are dropped; a row naming an existing mix is a
// plain line. -> { mixIngredients (null if none ticked), ingredients }
export function splitPremix(state, rows, mixName) {
  const clean = (rows ?? []).filter((r) => nameKey(r.name) && Number(r.oz) > 0)
    .map((r) => ({ ...r, name: r.name.trim(), oz: Number(r.oz), source: r.source || 'you' }))
  const ticked = clean.filter((r) => r.premix && !findMix(state, r.name))
  const strip = ({ name, oz, source }) => ({ name, oz, source })
  if (!ticked.length) return { mixIngredients: null, ingredients: clean.map(strip) }
  const line = { name: String(mixName ?? '').trim(), oz: Math.round(ticked.reduce((s, r) => s + r.oz, 0) * 1e4) / 1e4, source: 'you' }
  const ingredients = []
  for (const r of clean) {
    if (!ticked.includes(r)) ingredients.push(strip(r))
    else if (r === ticked[0]) ingredients.push(line)
  }
  return { mixIngredients: ticked.map(strip), ingredients }
}
