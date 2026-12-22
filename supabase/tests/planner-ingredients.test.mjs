// Migration 014 (inventory category) on the real 001–014 chain, the name-based
// category guess over every ingredient name in the 2027 plan, and the Drinks
// tab's ingredient catalog. In-memory Postgres (PGlite). Run: npm run test:db
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rowsToState, stateToPayload } from '../../src/lib/plannerModel.js'
import { guessCategory, categoryOf, ingredientCatalog, renameIngredient } from '../../src/lib/plannerCalc.js'

let pass = 0, fails = 0
const out = []
const check = (label, cond, detail = '') => { cond ? pass++ : fails++; out.push(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  [' + detail + ']' : ''}`) }

// ── The guess, on the names the 2027 plan actually uses (Inventory + drinks, 2026-12-22) ──
const EXPECT = {
  spirits: ['Cruzan Dark Rum', 'Overproof Rum', 'Whiskey (Jim Beam Black)', 'Vodka (Effen)', 'Gin', 'Kilbeggan Whiskey',
    'Hornitos Tequila', 'Just Rum White', 'OTR Mai Tai'],
  syrups: ['Hurricane Mix', 'Mai Tai Mix', 'Bloody Mix', 'Honey Mix', "Shark's Tooth Mix", 'Grenadine', 'Peach Syrup/Puree',
    'Passion Fruit Syrup', 'Toddy Mix (Honey + Lemon)', 'Sparkle Mix (Negroni base)', 'BG Reynolds Mai Tai Mix',
    'BG Reynolds Falernum', 'BG Reynolds Zombie Punch', 'BG Reynolds Ginger Syrup', 'BG Reynolds Hibiscus Grenadine',
    'BG Reynolds Cinnamon Syrup'],
  juices: ['Lime Juice', 'Lemon Juice', 'Pineapple Juice', 'Orange Juice', 'Grapefruit Juice', 'POG Juice'],
  mixers: ['Cola', 'Seltzer', 'Soda Water', 'Water', 'Hot Water', 'Ginger Cult GB'],
  beer: ['-196 Seltzer', 'Prosecco'],
}
const wrong = []
for (const [cat, names] of Object.entries(EXPECT)) for (const n of names) if (guessCategory({ name: n }) !== cat) wrong.push(`${n} -> ${guessCategory({ name: n })}`)
check('Every 2027 ingredient name lands in the right category', !wrong.length, wrong.join('; '))
check('A keg row is beer whatever its name', guessCategory({ name: 'Breakside', unit: 'kegs' }) === 'beer')
check('An unknown name is Other', guessCategory({ name: 'Fairy powder' }) === 'other')
check('A stored category beats the guess', categoryOf({ name: 'Lime Juice', category: 'garnish' }) === 'garnish')
check('A bad stored category falls back to the guess', categoryOf({ name: 'Lime Juice', category: 'nonsense' }) === 'juices')

// ── The catalog the Drinks tab pickers use ──
const cat = ingredientCatalog({
  inventory: [
    { name: 'Lime Juice', source: 'rd', unit: 'oz', category: null },
    { name: 'Cruzan Dark Rum', source: 'beam', unit: 'bottles', category: 'spirits' },
    { name: 'Gin', source: 'beam', unit: 'bottles', category: 'other' },
  ],
  drinks: [
    { ingredients: [{ name: 'lime juice', source: 'you' }, { name: 'Soda Water', source: 'you' }, { name: ' ', source: 'you' }] },
    { ingredients: [{ name: 'Soda Water', source: 'rd' }, { name: 'Soda Water', source: 'rd' }, { name: 'Cruzan Dark Rum', source: 'beam' }] },
  ],
})
const byName = Object.fromEntries(cat.map((c) => [c.name, c]))
check('Catalog: one entry per name, any case; blanks skipped', cat.map((c) => c.name).join() === 'Cruzan Dark Rum,Gin,Lime Juice,Soda Water', cat.map((c) => c.name).join())
check('Catalog: Inventory wins over drink usage (source + flag)', byName['Lime Juice'].source === 'rd' && byName['Lime Juice'].inInventory)
check('Catalog: a drink-only name takes its most-used source', byName['Soda Water'].source === 'rd' && !byName['Soda Water'].inInventory)
check('Catalog: stored category used, else guessed', byName['Gin'].category === 'other' && byName['Lime Juice'].category === 'juices' && byName['Soda Water'].category === 'mixers')

// ── Renaming an Inventory item carries over to drinks ──
const plan = {
  inventory: [{ id: 'lime', name: 'Fresh Lime Juice' }, { id: 'k1', name: 'Breakside IPA' }, { id: 'k2', name: 'Breakside IPA' }],
  drinks: [
    { id: 'a', ingredients: [{ name: 'Lime Juice', oz: 0.5, source: 'rd' }, { name: 'Cruzan Dark Rum', oz: 1.5, source: 'beam' }] },
    { id: 'b', ingredients: [{ name: ' lime juice ', oz: 0.75, source: 'you' }] },
    { id: 'c', ingredients: [{ name: 'Cola', oz: 4, source: 'nick' }] },
  ],
}
let ch = renameIngredient(plan, 'lime', 'Lime Juice', 'Fresh Lime Juice')
check('Rename reaches every drink using the old name (any case/spacing), and only those', ch.map((c) => c.id).join() === 'a,b', ch.map((c) => c.id).join())
check('Rename changes only the name, keeping oz, source and the other ingredients',
  JSON.stringify(ch[0].ingredients) === JSON.stringify([{ name: 'Fresh Lime Juice', oz: 0.5, source: 'rd' }, { name: 'Cruzan Dark Rum', oz: 1.5, source: 'beam' }])
  && JSON.stringify(ch[1].ingredients) === JSON.stringify([{ name: 'Fresh Lime Juice', oz: 0.75, source: 'you' }]))
check('Rename trims the new name', renameIngredient(plan, 'lime', 'Lime Juice', '  Fresh Lime Juice ')[0].ingredients[0].name === 'Fresh Lime Juice')
check('A case-only rename still updates the drinks', renameIngredient(plan, 'lime', 'Lime Juice', 'lime juice').length === 2)
check('No change when the name is unchanged', renameIngredient(plan, 'lime', 'Lime Juice', 'Lime Juice ').length === 0)
check('No change for a brand-new row (blank old name)', renameIngredient(plan, 'lime', '', 'Lime Juice').length === 0)
check('No change when the box is cleared (blank new name)', renameIngredient(plan, 'lime', 'Lime Juice', '  ').length === 0)
check('No change when another Inventory row still has the old name', renameIngredient(plan, 'k2', 'Breakside IPA', 'Breakside Pils').length === 0)
check('Nothing to do when no drink uses the old name', renameIngredient(plan, 'lime', 'Orgeat', 'BG Reynolds Orgeat').length === 0)

// ── Database: the column, its check, and the year copy ──
const REPO = fileURLToPath(new URL('../..', import.meta.url))
const read = (p) => readFileSync(`${REPO}${p}`, 'utf8').replace(/\r/g, '')
const db = new PGlite()
await db.exec(`
  create role authenticated nologin; create role anon nologin; create role service_role nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
`)
for (const m of ['001_init', '002_import_presets', '003_planner', '004_crew_budget_lines', '005_sponsors', '006_tab_permissions',
  '007_function_hardening', '008_sponsor_stage_follow_ups', '009_sponsor_email', '011_pitch_voice', '012_planner_taps',
  '013_one_tap_per_keg', '014_inventory_category']) await db.exec(read(`supabase/migrations/${m}.sql`))
await db.exec(read('supabase/migrations/014_inventory_category.sql')) // re-runnable
await db.exec(`grant usage on schema public, auth, storage to authenticated, anon;
  grant all on all tables in schema public to authenticated, anon;`)
const PLANNER = 'b0000000-0000-0000-0000-000000000002'
await db.exec(`insert into auth.users (id, email) values ('a0000000-0000-0000-0000-000000000001', 'admin@x'), ('${PLANNER}', 'p@x');
  update profiles set tabs = '{planner}' where id = '${PLANNER}';
  insert into event_years (label, event_date) values ('Ball 2027', '2027-01-16'), ('Ball 2028', '2028-01-15');`)
const Y27 = (await db.query(`select id from event_years where label = 'Ball 2027'`)).rows[0].id
const Y28 = (await db.query(`select id from event_years where label = 'Ball 2028'`)).rows[0].id
async function as(who, sql, params) {
  await db.exec('begin')
  try {
    await db.exec('set local role authenticated')
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })])
    const r = await db.query(sql, params)
    await db.exec('commit')
    return { ok: true, rows: r.rows }
  } catch (e) { await db.exec('rollback'); return { ok: false, error: e.message } }
}

const state = {
  event: {}, bars: [], drinks: [],
  inventory: [
    { name: 'Lime Juice', source: 'rd', inHand: 0, unit: 'oz', category: 'juices' },
    { name: 'Gin', source: 'beam', inHand: 24, unit: 'bottles', category: null },
    { name: 'Odd', source: 'you', inHand: 1, unit: 'bottles', category: 'made-up' },
  ],
}
let r = await as(PLANNER, 'select planner_replace($1, $2)', [Y27, JSON.stringify(stateToPayload(state))])
check('Planner crew can save inventory with categories', r.ok, r.error)
const rows = async (y) => (await db.query('select name, category from planner_inventory where event_year_id = $1 order by sort_order', [y])).rows
const r27 = await rows(Y27)
check('Category saved; empty stays empty; an unknown one is dropped', r27.map((x) => `${x.name}:${x.category}`).join() === 'Lime Juice:juices,Gin:null,Odd:null', r27.map((x) => `${x.name}:${x.category}`).join())
r = await as(PLANNER, `update planner_inventory set category = 'spirits' where name = 'Gin'`)
check('A category can be set on a row', r.ok, r.error)
r = await as(PLANNER, `update planner_inventory set category = 'snacks' where name = 'Gin'`)
check('A category outside the list is refused', !r.ok)

const full = async (y) => ({
  settings: (await db.query('select * from planner_settings where event_year_id = $1', [y])).rows[0],
  bars: [], drinks: [], assignments: [], taps: [],
  inventory: (await db.query('select * from planner_inventory where event_year_id = $1', [y])).rows,
})
const s27 = rowsToState(await full(Y27), { label: 'Ball 2027' })
r = await as(PLANNER, 'select planner_replace($1, $2)', [Y28, JSON.stringify(stateToPayload(s27))])
const r28 = await rows(Y28)
check('Copying the plan to another year keeps the categories', r.ok && r28.map((x) => `${x.name}:${x.category}`).join() === 'Lime Juice:juices,Gin:spirits,Odd:null', r.error || r28.map((x) => `${x.name}:${x.category}`).join())

console.log(out.join('\n'))
console.log(`\n${pass} passed, ${fails} failed`)
process.exit(fails ? 1 : 0)
