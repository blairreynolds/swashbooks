-- Shots: a drink poured straight from the bottle (e.g. rum shots at the Pit of
-- Despair). Like beer and N/A, a shot doesn't share the even cocktail split.
-- Two related changes need no schema: the "venue" ingredient source (on the
-- venue's taps, unlimited) and an ingredient's prep ('mix' / 'site') both
-- live in planner_inventory.source / planner_drinks.ingredients, which take
-- any text / json. Safe to run more than once.

alter table public.planner_drinks drop constraint if exists planner_drinks_type_check;
alter table public.planner_drinks add constraint planner_drinks_type_check
  check (type in ('cocktail', 'shot', 'beer', 'na'));
