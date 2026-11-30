import {ApplyCharacterService} from '../apply-character.service';
import {Feature, LibraryPick} from '../interfaces/character.interface';
import {withChoices} from '../utils/choices';
import {LibraryChoice} from './library-index';
import {LibraryEntry, SpellData, choiceProblems, entryFeatures, spellPicksOf} from './library-entry';
import {LibraryKind} from './library-index';

// the library as these read it: an entry by its id, a spell by its name
export interface LibraryReader {
  get: (id: string) => Promise<LibraryEntry | undefined>;
  find: (name: string, kind?: LibraryKind) => Promise<LibraryEntry | undefined>;
}

// the spells picked for an entry's spell choices, each a spell of the library on the choice's list at its level
// (Fey Magic's three 0-level druid spells)
export const spellPickProblems = async (
  library: LibraryReader, choices: Pick<LibraryChoice, 'id' | 'kind' | 'list' | 'level'>[] = [], picks: {[choice: string]: string} = {},
): Promise<string[]> => {
  const problems: string[] = [];
  for (const choice of choices.filter(c => c.kind === 'spell' && String(picks[c.id] ?? '').trim())) {
    for (const name of spellPicksOf(String(picks[choice.id]))) {
      const entry = await library.find(name, 'spell');
      if (!entry || entry.kind !== 'spell') { problems.push(`${choice.id}: ${name} is no spell of the library`); continue; }
      const levels = (entry.data as SpellData).levels || {};
      const list = choice.list?.toLowerCase();
      const level = list ? Object.entries(levels).find(([cls]) => cls.toLowerCase() === list)?.[1] : undefined;
      if (list && level !== choice.level) {
        problems.push(`${choice.id}: ${entry.name} is ${level === undefined ? `on no ${list} list` : `a ${list} ${level} spell`}, not ${list} ${choice.level}`);
      }
    }
  }
  return problems;
};

// the spell-like abilities of the features with every spell written out from its library entry: a spell a choice
// picked is copied by its name alone (withChoices), and keeps its own uses
export const withLibrarySpells = async <T extends {adjustments?: object}>(features: T[], library: LibraryReader): Promise<T[]> => {
  for (const feature of features) {
    for (const [path, caster] of Object.entries(feature.adjustments || {})) {
      if (!path.startsWith('spellLikeAbilities.') || !caster || typeof caster !== 'object' || !Array.isArray((caster as {spells?: unknown}).spells)) continue;
      for (const level of (caster as {spells: {spells?: {[key: string]: unknown}[]}[]}).spells) {
        if (!Array.isArray(level?.spells)) continue;
        for (let i = 0; i < level.spells.length; i++) {
          const spell = level.spells[i];
          if (!spell || spell['school'] || /\{choice:/.test(String(spell['name']))) continue;
          const entry = await library.find(String(spell['name']), 'spell');
          if (entry?.kind !== 'spell') continue;
          const {descriptionOnly: _note, ...written} = (entry.data as SpellData).spell;
          level.spells[i] = {...JSON.parse(JSON.stringify(written)), ...(spell['uses'] ? {uses: spell['uses']} : {})};
        }
      }
    }
  }
  return features;
};

// the choices of a library entry a copy of it names (Skill Focus's skill, a human's +2, a trait's weapon), kept on the
// copy with the player's pick: an unmade pick leaves {choice:<id>} in the copy, and the creation owes it as a step
// (creation/creation-steps.ts) until it is made. the copy keeps what it asks, so a pick is made or shown with no entry
// read; one changed is read again from its entry

// each built feature with the choices its unfilled copy names (the same features, in the same order, built with no
// picks), and the picks made of them
export const withLibraryChoices = (
  built: Feature[], unfilled: Feature[], choices: LibraryChoice[] | undefined, picks: {[choice: string]: string} = {},
): Feature[] => {
  if (!choices?.length) return built;
  built.forEach((feature, i) => {
    const written = JSON.stringify(unfilled[i] ?? feature);
    const named = choices.filter(choice => written.includes(`{choice:${choice.id}}`));
    if (!named.length) return;
    feature.libraryChoices = named.map(choice => ({
      id: choice.id, label: choice.label, kind: choice.kind, ...(choice.options?.length ? {options: [...choice.options]} : {}),
      ...(choice.list ? {list: choice.list} : {}), ...(choice.level !== undefined ? {level: choice.level} : {}),
      ...(choice.count ? {count: choice.count} : {}),
      ...(String(picks[choice.id] ?? '').trim() ? {pick: String(picks[choice.id]).trim()} : {}),
    }));
  });
  return built;
};

// the picks a copy was made with
const picksOf = (feature: Feature): {[choice: string]: string} =>
  Object.fromEntries((feature.libraryChoices || []).filter(c => c.pick).map(c => [c.id, c.pick!]));

// makes or changes the player's pick of one of a library copy's choices, as one undo step. an unmade pick is filled in
// the copy; a pick made before is taken again from its entry with the new pick (its other picks kept). a class
// feature's pick changed takes its level again (its tables are fitted at the level)
export const setLibraryPick = async (
  service: ApplyCharacterService, library: LibraryReader,
  featureId: string, choiceId: string, pick: string,
): Promise<{done?: string, error?: string}> => {
  const feature = service.rawFeature({id: featureId} as Feature);
  if (feature.name === undefined) return {error: 'no such feature'};
  const choice = (feature.libraryChoices || []).find(c => c.id === choiceId);
  if (!choice) return {error: `${feature.name} asks no ${choiceId}`};
  const picked = pick.trim();
  const problems = [...choiceProblems([choice as LibraryChoice], {[choiceId]: picked}),
    ...await spellPickProblems(library, [choice as LibraryChoice], {[choiceId]: picked})];
  if (problems.length) return {error: problems.join('; ')};
  const picks = {...picksOf(feature), [choiceId]: picked};
  let made: Feature;
  if (!choice.pick) {
    made = withChoices(feature, {[choiceId]: picked});
  } else {
    const entry = feature.libraryId ? await library.get(feature.libraryId) : undefined;
    if (!entry || entry.kind === 'class' || entry.kind === 'archetype') return {error: `${feature.name}'s ${choice.label} was picked: take it again from the library to change it`};
    const before = picksOf(feature);
    const template = entryFeatures(entry, {}).find(t => withChoices(t, before).name === feature.name);
    if (!template) return {error: `${feature.name} is not in ${entry.name} as it was taken: take it again from the library`};
    made = withChoices(template, picks);
  }
  await withLibrarySpells([made], library);
  const asks: LibraryPick[] = (feature.libraryChoices || []).map(c => picks[c.id] ? {...c, pick: picks[c.id]} : c);
  const was = choice.pick;
  return service.labelled(`${feature.name}: ${choice.label} ${picked}`, () => {
    // the copy changed in place, so the sheet and the undo history find it by its id
    const keep = {id: feature.id, libraryId: feature.libraryId, ...(feature.active !== undefined ? {active: feature.active} : {})};
    for (const key of Object.keys(feature)) delete (feature as unknown as {[k: string]: unknown})[key];
    Object.assign(feature, made, keep, {libraryChoices: asks});
    service.update();
    return {done: `${feature.name}: ${choice.label} ${was ? `${was} -> ` : ''}${picked}`};
  });
};
