import {missingPicks} from '../utils/choices';
import {ApplyCharacterService} from '../apply-character.service';
import {FavoredClassOption, Feature} from '../interfaces/character.interface';
import {archetypeCasting} from '../ai/spells';
import {formatProblems, validateFeature} from '../rules/adjustment-schema';
import {Character} from '../utils/character.class';
import {ClassLevel} from '../utils/classlevel.class';
import {getByPath} from '../utils/object.util';
import {favoredClassOptionFrom} from '../ai/favored-class';
import {growthProblems} from '../ai/feature-form';
import {mechanicsProblems} from '../ai/mechanics';
import {missingRacialTraits, racialTraitProblems} from '../ai/page-facts';
import {racialStatsIndex} from '../race-modal/race-modal.component';
import {archetypeRuleProblems, archetypeWarnings, traded} from '../rules/archetypes';
import {featureKey} from '../utils/classlevel.class';
import {choiceShapeProblems, optionNamed} from '../rules/feature-choices';
import {ArchetypeData, ClassData, LibraryEntry, LibraryFavoredOption, RaceData, SpellData, choiceProblems, classLevelsOf, entryFeatures, raceFeaturesWith} from './library-entry';
import {LibraryExample, adjustedPaths, entryShapeProblems} from './library-index';
import {nameKey} from './library.service';
import {ITEM_CATEGORIES, ItemEntry, ItemOrder, TAKEN_WHOLE, addOnId, composeItem} from './library-items';
import {sizes} from '../interfaces/character.interface';
import {ARMOR_CATEGORIES, SHIELD_CATEGORIES} from '../utils/item.class';
import {priceInGp} from '../utils/wealth.util';

// what is wrong with an entry of the library, all at once. an entry is the authority where it exists, so it is held
// to everything the AI's own writing is held to and more:
// - its shape (library-index.ts), and picks for its choices in every example
// - the validator (as pf1.validate and the builders), and the builders' reading of its features' text (a number the
//   text gives needs its path, mechanics.ts), its favored class options read as the AI's are (favored-class.ts)
// - its facts (a race's every standard trait there, an alternate one replacing what its race has, page-facts.ts)
// - its own rules text: every feature named in it, every number its adjustments give said in it
// - the engine: applied to a blank character (every ability 10), each example gives what it expects
// a kind whose checks are not written yet is refused, so no entry of it goes in unchecked

const SINGLE_FEATURE = ['feat', 'trait', 'class-option', 'spell'];

const facts = (entry: LibraryEntry): {[fact: string]: string} =>
  Object.fromEntries(Object.entries(entry.facts || {}).map(([fact, value]) => [fact, Array.isArray(value) ? value.join(', ') : value]));

// the numbers an adjustment gives ({"value": 30, "mode": "set"} gives 30, "1/2" a half), as its text would say them,
// not the size (a number for a word)
const numbersOf = (adjustments: {[path: string]: unknown}): {path: string, said: string}[] =>
  Object.entries(adjustments).flatMap(([path, written]) => {
    if (path === 'size') return [];
    const value = written && typeof written === 'object' && !Array.isArray(written) ? (written as {value?: unknown}).value : written;
    if (typeof value === 'number' && value !== 0) return [{path, said: String(Math.abs(value))}];
    if (typeof value === 'string' && /^[+-]?\d+\s*\/\s*\d+$/.test(value.trim())) return [{path, said: value.trim().replace(/^[+-]/, '').replace(/\s/g, '')}];
    return [];
  });

// a number said in the text, a 1 also as "a", "an" or "one" ("gain Endurance as a bonus feat")
// a number as a text says it, in figures or in words ("two additional times")
const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const says = (text: string, number: string): boolean =>
  // (a "/" before a word is no fraction: "DR 5/chaotic", "DR 10/—")
  new RegExp(`(^|[^0-9/])${number.replace('/', '\\/')}([^0-9/]|\\/(?![0-9])|$)`).test(text) || (number === '1' && /\b(a|an|one|once)\b/i.test(text))
  || (NUMBER_WORDS[Number(number)] !== undefined && Number(number) > 0 && new RegExp(`\\b${NUMBER_WORDS[Number(number)]}\\b`, 'i').test(text))
  || (number === '2' && /\btwice\b/i.test(text));

// a spell's text with the text of the spell it functions as ("This spell functions as beast shape II, except ..."), and
// of that one's, so a form or number it takes from it is said: Beast Shape III's Large animal is Beast Shape II's
const withBaseSpellText = (entry: LibraryEntry, library: LibraryEntry[], seen = new Set<string>()): string => {
  seen.add(entry.id);
  const named = /functions (?:as|like)(?: per)? ([a-z][a-z' ,]+?(?: [ivx]+| \d)?)(?:,| except| save| but)/i.exec(entry.text)?.[1];
  const base = named ? library.find(e => e.kind === 'spell' && !seen.has(e.id) && [e.name, ...(e.aliases || [])].some(n => nameKey(n) === nameKey(named))) : undefined;
  return base ? `${entry.text}\n\n${withBaseSpellText(base, library, seen)}` : entry.text;
};

const textProblems = (text: string, features: Feature[], skip: number): string[] => {
  const problems: string[] = [];
  features.forEach((feature, at) => {
    if (at === skip) return;
    // a feat taken for a pick is named with it, "Preferred Spell (cure light wounds)", and its text names the feat alone
    // (a pick with parentheses of its own, "Master Craftsman (craft (weapons))", is the whole of the last ones)
    const named = (name: string) => nameKey(text).includes(nameKey(name));
    if (!named(feature.name || '') && !named((feature.name || '').replace(/\s*\(.*\)$/, ''))) problems.push(`${feature.name}: its rules text does not name it`);
    // a count of the feats it gives is said by naming them ("gains Improved Unarmed Strike and Catch Off-Guard as bonus feats")
    const given = ((feature.adjustments as {feats?: unknown[]}).feats || []).length;
    for (const {path, said} of numbersOf(feature.adjustments as {[path: string]: unknown})) {
      if (path === 'bonusFeats' && Number(said) === given) continue;
      // (a number of another rule its text names, said in its note: haste's +30 feet for "the benefits of haste")
      const note = String((feature as {descriptionOnly?: unknown}).descriptionOnly ?? '');
      if (!says(text, said) && !says(note, said)) problems.push(`${feature.name}: ${path} gives ${said}, which its rules text never says`);
    }
  });
  return problems;
};

// the features as their text is read: with a pick between sets of adjustments ("{choice:benefit}": {"fort": {...},
// "mind": {...}}), every option's adjustments are on them, for the text tells of every option
// a skill picked as the rules write it, "knowledge (nature)", as its path, "knowledge.subSkills.nature"
const skillPathOf = (option: string): string => option.toLowerCase().replace(/^(\w+) \((.+)\)$/, '$1.subSkills.$2');
const withEveryOption = (entry: LibraryEntry, features: Feature[]): Feature[] => {
  // (a feat's feature, or a spell's effect: the shape spells' sizes are choices of sets too)
  const data = entry.data as {feature?: {adjustments?: {[path: string]: unknown}}, spell?: {adjustments?: {[path: string]: unknown}}};
  const written = data.feature?.adjustments ?? data.spell?.adjustments;
  if (!written || features.length !== 1) return features;
  const sets = Object.entries(written).filter(([path, given]) => /^\{choice:[^}]+\}$/.test(path) && given && typeof given === 'object' && !Array.isArray(given));
  const every = Object.assign({}, ...sets.flatMap(([, given]) => Object.values(given as object)));
  // (and a pick in a path, "skills.{choice:skill}.value" of Disguise or Sleight of Hand: the path of every option)
  const options = (id: string) => (entry.choices || []).find(choice => choice.id === id)?.options || [];
  const picked = Object.fromEntries(Object.entries(written).flatMap(([path, given]) => {
    const id = /\{choice:([^}]+)\}/.exec(path)?.[1];
    if (!id || /^\{choice:[^}]+\}$/.test(path)) return [];
    return options(id).map(option => [path.replace(`{choice:${id}}`, skillPathOf(String(option))), given]);
  }));
  if (!sets.length && !Object.keys(picked).length) return features;
  return [new Feature({...features[0], adjustments: {...every, ...picked, ...features[0].adjustments}})];
};

// a race's favored class options read as the AI's are, each held to its own text
const favoredProblems = (entry: LibraryEntry, options: LibraryFavoredOption[]): {options: FavoredClassOption[], problems: string[]} => {
  const problems: string[] = [];
  const read: FavoredClassOption[] = [];
  options.forEach((option, n) => {
    const where = `${entry.id} favored class option ${n + 1} (${option.class})`;
    const from = favoredClassOptionFrom({class: option.class, description: option.description, adjustments: option.adjustments,
      ...(option.descriptionOnly ? {description_only: option.descriptionOnly} : {}), ...(option.choices ? {choices: option.choices} : {})});
    problems.push(...from.problems.map(p => `${where}: ${p}`));
    if (option.source && !option.source.book) problems.push(`${where}: its source book`);
    for (const {path, said} of numbersOf(option.adjustments)) {
      if (!says(option.description, said)) problems.push(`${where}: ${path} gives ${said}, which its text never says`);
    }
    if (from.option) read.push({...from.option, ...(option.name ? {name: option.name} : {})});
  });
  return {options: read, problems};
};

// the applied character's value at a path against what an example expects: null is nothing there (a trait an
// alternate one replaced), a list holds every item expected (any case), anything else is equal
const expectProblems = (applied: Character, example: LibraryExample, where: string): string[] =>
  Object.entries(example.expect || {}).flatMap(([path, wanted]) => {
    const value = getByPath(applied, path);
    const same = wanted === null ? value === undefined || value === null
      : Array.isArray(wanted)
      ? Array.isArray(value) && wanted.every(item => value.some(has => String(has).toLowerCase() === String(item).toLowerCase()))
      : typeof wanted === 'string' ? String(value ?? '').toLowerCase() === wanted.toLowerCase()
      : value === wanted;
    return same ? [] : [`${where}: ${path} is ${JSON.stringify(value)}, the example expects ${JSON.stringify(wanted)}`];
  });

// a blank character to apply an entry to: every ability 10, nothing else
// a spell as a caster keeps it: its school, its level in each class that casts it, its components as the page lists
// them, the lines of its statistics, and its name the entry's
const SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation', 'universal'];
const COMPONENTS = /^(V|S|M|F|DF|F\/DF|M\/DF|M\/F)$/;
const spellProblems = (entry: LibraryEntry): string[] => {
  const {spell, levels} = (entry.data || {}) as SpellData;
  if (!spell || typeof spell !== 'object') return [`${entry.id}: its data is {"spell": {...}, "levels": {...}}`];
  const problems: string[] = [];
  if (spell.name !== entry.name) problems.push(`${entry.id}: its spell is named ${spell.name}, the entry ${entry.name}`);
  if (!SCHOOLS.includes(String(spell.school))) problems.push(`${entry.id}: its school is one of ${SCHOOLS.join(', ')}`);
  const classes = Object.entries(levels || {});
  if (!classes.length) problems.push(`${entry.id}: its level in each class that casts it ("levels": {"wizard": 3})`);
  for (const [cls, level] of classes) {
    if (!Number.isInteger(level) || level < 0 || level > 9) problems.push(`${entry.id}: its ${cls} level is a whole number from 0 to 9`);
    if (cls !== cls.toLowerCase().trim()) problems.push(`${entry.id}: a class of its levels is written in lower case (${cls})`);
  }
  if (!Array.isArray(spell.components) || !spell.components.length || spell.components.some(c => !COMPONENTS.test(c))) {
    problems.push(`${entry.id}: its components are the page's, each one of V, S, M, F, DF, F/DF, M/DF, M/F`);
  }
  for (const field of ['castingTime', 'range', 'duration', 'savingThrow'] as const) {
    if (typeof spell[field] !== 'string' || !spell[field].trim()) problems.push(`${entry.id}: its ${field}, as the page gives it ("none" when it says so)`);
  }
  if (typeof spell.spellResistance !== 'boolean') problems.push(`${entry.id}: its spellResistance, true or false`);
  return problems;
};

const blank = (): Character => {
  const character = new Character();
  character.abilityScores = {str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10};
  return character;
};

// levels of a class taking a favored class option, as an example asks
const favoredLevels = (example: LibraryExample, options: FavoredClassOption[], where: string): {levels: ClassLevel[], problem?: string} => {
  const asked = example.favored;
  if (!asked) return {levels: []};
  const forClass = options.filter(o => nameKey(o.class) === nameKey(asked.class));
  const option = asked.option ? forClass.find(o => nameKey(o.description).startsWith(nameKey(asked.option!))) : forClass.length === 1 ? forClass[0] : undefined;
  if (!option) return {levels: [], problem: `${where}: no one favored class option of ${asked.class}${asked.option ? ` starting "${asked.option}"` : ''}`};
  const missing = missingPicks(option.choices, asked.choices);
  if (missing.length) return {levels: [], problem: `${where}: the favored class option's picks (favored.choices): ${missing.join('; ')}`};
  return {levels: Array.from({length: asked.picks}, (_, i) => new ClassLevel({name: asked.class, level: i + 1, favoredClassBonus: 'other', favoredClassOption: option.id,
    ...(asked.choices ? {favoredClassChoices: asked.choices} : {})}))};
};

// a variant is one kind of situation, named for it alone: "savingThrowBonus[fear]" and "savingThrowBonus[despair]",
// never "savingThrowBonus[vs. fear and despair effects]". bonuses for one situation from different sources then meet
// under one name, where they stack or not by their types
const variantProblems = (entry: LibraryEntry): string[] => {
  const options = entry.kind === 'race' ? (entry.data as RaceData).favoredClassOptions || [] : [];
  const grown = entry.kind === 'class' || entry.kind === 'archetype' ? (entry.data as ClassData | ArchetypeData).features.flatMap(feature => Object.keys(feature.grows || {})) : [];
  return [...new Set([...adjustedPaths(entry.data), ...grown, ...options.flatMap(option => Object.keys(option.adjustments))])].flatMap(path => {
    const label = /\[(.*)\]$/.exec(path)?.[1];
    if (label === undefined) return [];
    if (/^(vs\.?|versus|against|when|while|to)\s/i.test(label)) return [`${entry.id}: ${path}: a variant is the situation alone ("saves.will[fear]", "cmd[trip]")`];
    if (/,|\bor\b(?!\s+(more|fewer|less|larger|smaller|higher|lower)\b)/i.test(label)) return [`${entry.id}: ${path}: one variant for each situation it names ("savingThrowBonus[fear]" and "savingThrowBonus[despair]")`];
    return [];
  });
};

// a number of the class table ("+6/+1" is 6)
const first = (said: string): number => Number(/[+-]?\d+/.exec(said)?.[0] ?? NaN);

// a class held to its page and to what the AI's class features are held to:
// - at every level of its table, the engine's base attack bonus and base saves are the table's (its progressions)
// - its features: the validator, the checks of class features (mechanics.ts, growth.ts), each named in its text, and
//   its tables fitted into formulas (feature-form.ts)
// - each example, at its level: what the engine gives
// an archetype is checked the same way, built on its class (shown: the entry whose examples and text are checked)
const classProblems = (
  entry: LibraryEntry & {kind: 'class'}, service: ApplyCharacterService,
  archetypes: (LibraryEntry & {kind: 'archetype'})[] = [], shown: LibraryEntry = entry,
): string[] => {
  const problems: string[] = [];
  const data = entry.data as ClassData;
  // (with the picks of features that leave one when gained, set on the level that gains each: a druid's nature bond)
  const answered = (built: ReturnType<typeof classLevelsOf>, featureChoices?: {[feature: string]: string}) => {
    for (const level of built.levels) {
      for (const feature of level.features) {
        const answer = Object.entries(featureChoices || {}).find(([named]) => featureKey(named) === featureKey(feature.name || ''))?.[1];
        if (feature.choice && answer) level.choices = {...(level.choices || {}), [feature.name || '']: answer};
      }
    }
    return built;
  };
  const at = (levels: number, picks?: {[choice: string]: string}, scores?: {[ability: string]: number}, featureChoices?: {[feature: string]: string}): ReturnType<typeof classLevelsOf> => {
    const once = answered(classLevelsOf(entry, levels, picks, undefined, archetypes, archetypeCasting), featureChoices);
    const character = blank();
    Object.assign(character.abilityScores, scores || {});
    character.classLevels = once.levels;
    service.initializeCharacter(JSON.parse(JSON.stringify(character)));
    // the uses a day need the character's ability modifiers: built again with them, as a level up does
    const again = answered(classLevelsOf(entry, levels, picks, service.applied(), archetypes, archetypeCasting), featureChoices);
    character.classLevels = again.levels;
    service.initializeCharacter(JSON.parse(JSON.stringify(character)));
    return again;
  };
  const choices = shown.examples?.find(example => example.choices)?.choices ?? entry.examples?.find(example => example.choices)?.choices;
  // an archetype that changes the casting is held to its own tables, not the class's
  const casting = archetypes.some(archetype => archetype.data.archetype.spellcasting) ? undefined : data.preset.spellcasting;
  for (const row of data.table) {
    const built = at(row.level, choices, casting ? {[casting.ability]: 30} : undefined);
    if (row.level === data.table.length) problems.push(...[...new Set(built.problems)].map(p => `${shown.id}: ${p}`));
    const applied = service.applied();
    const wanted = {bab: first(row.bab), fort: first(row.fort), ref: first(row.ref), will: first(row.will)};
    const has = {bab: applied.bab, fort: applied.saves.fort, ref: applied.saves.ref, will: applied.saves.will};
    // a number an archetype changes itself (a cardinal's half base attack, an aquanaut's +1 on Reflex saves) is held to
    // its own adjustments, not the class's table. a variant ("saves.will[fear]") changes no total
    const theirs = new Set(archetypes.flatMap(a => adjustedPaths(a.data.features)));
    const paths = {bab: ['bab'], fort: ['saves.fort', 'savingThrowBonus'], ref: ['saves.ref', 'savingThrowBonus'], will: ['saves.will', 'savingThrowBonus']};
    for (const key of Object.keys(wanted) as (keyof typeof wanted)[]) {
      if (paths[key].some(path => theirs.has(path))) continue;
      if (has[key] !== wanted[key]) problems.push(`${shown.id} level ${row.level}: ${key} is ${has[key]}, its table says ${wanted[key]}`);
    }
    // a caster's spells per day and spells known, as its tables give them (before bonus spells)
    // (an archetype's own casting, or none, is held to its own tables)
    const levels = (applied.spells as {[origin: string]: {spells?: {base?: number, known?: number}[]}})[casting?.origin ?? '']?.spells || [];
    for (const [field, said] of casting ? [['base', row.spells], ['known', row.known]] as const : []) {
      for (const [level, count] of Object.entries(said || {})) {
        const has = levels[Number(level)]?.[field] ?? 0;
        if (has !== count) problems.push(`${shown.id} level ${row.level}: ${field === 'base' ? 'spells per day' : 'spells known'} of level ${level} is ${has}, its table says ${count}`);
      }
    }
  }
  const top = classLevelsOf(entry, data.table.length, choices, undefined, archetypes, archetypeCasting).levels;
  const all = top.flatMap(level => level.features);
  // the rules of archetypes: taken at the class's 1st level, no class feature they trade left at any level
  if (archetypes.length) {
    problems.push(...archetypeRuleProblems([], top[0], archetypes.map(a => a.data.archetype)).map(p => `${shown.id}: ${p}`));
    problems.push(...archetypeWarnings(top).map(p => `${shown.id}: ${p}`));
  }
  // a feature that leaves a pick: its choice in shape, each option's adjustments valid as a feature's
  problems.push(...all.flatMap(choiceShapeProblems).map(p => `${shown.id}: ${p}`));
  const options = all.flatMap(feature => (feature.choice?.options || []).filter(option => option.adjustments)
    .map(option => ({name: `${feature.name}: ${option.name}`, description: option.description || '', adjustments: option.adjustments!})));
  const invalid = [...all, ...options].flatMap((feature, i) => validateFeature(JSON.parse(JSON.stringify(feature)), {reference: service.applied()}, `${feature.name || 'feature'} [${i}]`))
    .filter(problem => problem.severity === 'error');
  problems.push(...formatProblems(invalid).split('\n').filter(Boolean).map(p => `${shown.id}: ${p}`));
  // read as the builders read them, once their tables are fitted (feature-form.ts)
  // an archetype's own features are its to answer for, its class's are checked with the class
  // (by its own text too: a class feature an archetype only tells what it changes, kept beside it, is the class's)
  const mine = archetypes.length ? all.filter(f => archetypes.some(a => a.data.features.some(g => g.name === f.name && g.description === f.description))) : all;
  problems.push(...mechanicsProblems(mine, {classFeatures: true}).map(p => `${shown.id}: ${p}`));
  problems.push(...classPickProblems(mine).map(p => `${shown.id}: ${p}`));
  // (a feature gained again at later levels, an archetype's stages, grows by them: a nine-tailed heir's Magical Tail)
  const again = new Set(mine.map(f => f.name).filter((name, i, names) => names.indexOf(name) !== i));
  problems.push(...mine.filter(f => !again.has(f.name)).flatMap(growthProblems).map(p => `${shown.id}: ${p}`));
  // the shown entry's own features named in its own text (an archetype's, not its class's)
  problems.push(...textProblems(shown.text, mine, -1).map(p => `${shown.id}: ${p}`));
  if (!shown.examples?.length) problems.push(`${shown.id}: an example, what the engine gives at a level of it`);
  // an archetype's example takes its class's picks (a ranger's first favored enemy) where it makes none of its own
  const classPicks = shown === entry ? {} : entry.examples?.find(example => example.choices)?.choices || {};
  (shown.examples || []).forEach((example, n) => {
    const where = `${shown.id} example ${n + 1}`;
    const chosen = {...classPicks, ...(example.choices || {})};
    const picks = choiceProblems([...(shown.choices || []), ...(shown === entry ? [] : entry.choices || [])], chosen);
    if (picks.length) { problems.push(...picks.map(p => `${where}: pick ${p}`)); return; }
    // an example's pick for a feature is one of its options
    for (const [named, answer] of Object.entries(example.featureChoices || {})) {
      const feature = all.find(f => featureKey(f.name || '') === featureKey(named));
      if (!feature?.choice) problems.push(`${where}: featureChoices names ${named}, which leaves no pick`);
      else if (!optionNamed(feature, answer)) problems.push(`${where}: ${named}'s pick is one of ${feature.choice.options.map(o => o.name).join(', ')}, not ${answer}`);
    }
    at(example.level ?? 1, chosen, example.abilityScores, example.featureChoices);
    problems.push(...expectProblems(service.applied(), example, where));
  });
  return problems;
};

// a class feature whose note says the player picks something is held to a way the app asks it and keeps it: a choice (a
// closed set of options, each with what it gives: a druid's nature bond), picks (a value picked at levels: weapon
// mastery's weapon, a perform type), classOptions.<kind> or bonusFeats (picks from a list, counted: rage powers, rogue
// talents, a list's bonus feats), or
// its note saying the pick is made in play, each time it is used. a caster's choices (domains, a school) are the
// caster's, asked by set_caster_choices. a note alone was how a druid's creation never asked its bond
const PICK_NOTE = /\b(pick|picks|picked|choice|choices|chosen|choose|chooses|selects?|selected|selection)\b/i;
const classPickProblems = (features: Feature[]): string[] => features.flatMap(feature => {
  const note = String((feature as {descriptionOnly?: unknown}).descriptionOnly ?? '');
  // (bonus feats picked from a list are counted by bonusFeats and asked at the feats step, as classOptions are)
  if (feature.choice || feature.picks || Object.keys(feature.adjustments || {}).some(path => /^(classOptions\.|bonusFeats$)/.test(path))) return [];
  // (and a feat the player may take in place of a class option, with option_of its kind: counted with those options)
  if (!PICK_NOTE.test(note) || /\bpicked in play\b|\bcaster'?s choices?\b|\boption_of\b/i.test(note)) return [];
  return [`${feature.name}: its note says the player picks ("${note.slice(0, 80)}"), and nothing asks it: give it a choice (its options and what each gives), picks (a value picked at levels), "classOptions.<kind>" (picks from a list, counted, with grows by level), or say "picked in play" in its note when the pick is made each time it is used`];
});

// a feat, trait or racial trait whose note says the player picks something is held to a choice that asks it (and keeps
// the pick, so the creation owes it until it is made), or to its note saying the pick is made in play, each time it is
// used, or asked elsewhere (at the feats step, on a class level, on a companion's sheet). Fey Magic's terrain and spells
// were a note alone, and a half-orc's creation never asked them
const notedPickProblems = (entry: LibraryEntry): string[] => {
  if (!['feat', 'trait', 'racial-trait'].includes(entry.kind) || entry.choices?.length) return [];
  const feature = (entry.data as {feature?: Feature}).feature;
  if (!feature) return [];
  const note = String((feature as {descriptionOnly?: unknown}).descriptionOnly ?? '');
  if (feature.choice || feature.picks || Object.keys(feature.adjustments || {}).some(path => /^(classOptions\.|bonusFeats$)/.test(path))) return [];
  if (!PICK_NOTE.test(note) || /\bpicked in play\b|\basked (at|on|in|with|by)\b|\bcaster'?s choices?\b|\boption_of\b/i.test(note)) return [];
  return [`${entry.id}: its note says the player picks ("${note.slice(0, 90)}"), and nothing asks it: give the entry choices `
    + '(a terrain, spells of a list and level, a skill, a weapon, or text) named as "{choice:<id>}" where the pick goes, '
    + 'or say "picked in play" when it is made each time it is used, or "asked at <where>" when another step asks it'];
};

// a text that leaves a pick to the player ("choose one of the following", "if the form you take is") written with no
// choice gives every option at once, or one option for everyone: a beast shape's Small and Medium bonuses summed. an
// entry leaves the pick to its choices (a choice of sets for options that are sets), unless its note says the pick
// is the table's or names no number
// (a pick made each time it's used, of a creature, an ally or a square, is no pick of the entry: "select one opponent")
const LEAVES_A_PICK = /\b(choose|select) (one|either|between)\b(?! (opponent|creature|target|ally|allies|enemy|foe|square|adjacent|of your allies|of the creatures|of its targets|of them))|\bone of the following\b|\bif the form you (take|assume) is\b|\byou (can|may) (choose|select) (one|an?|either)\b/i;
const pickProblems = (entry: LibraryEntry): string[] => {
  if (entry.choices?.length) return [];
  const data = entry.data as {feature?: Feature, spell?: Feature, features?: Feature[]};
  const features = [data.feature, data.spell, ...(Array.isArray(data.features) ? data.features : [])].filter((f): f is Feature => !!f && typeof f === 'object');
  return features.flatMap(feature => {
    const adjustments = feature.adjustments || {};
    const note = String((feature as {descriptionOnly?: unknown}).descriptionOnly ?? '');
    const said = LEAVES_A_PICK.exec(feature.description || '');
    if (!said || !Object.keys(adjustments).length || JSON.stringify(adjustments).includes('{choice:')) return [];
    if (/\b(pick|picks|picked|choice|chosen|choose|chooses|select\w*|option)\b/i.test(note)) return [];
    return [`${entry.id}: ${feature.name}: its text leaves a pick to the player ("${said[0]}"), but its adjustments have no choice: `
      + 'give the entry choices and write the options as "{choice:<id>}" (a choice of sets when each option is several bonuses), '
      + 'or say in descriptionOnly what the pick is when it changes no number written'];
  });
};

export const entryProblems = (entry: LibraryEntry, service: ApplyCharacterService, library: LibraryEntry[] = []): string[] => {
  const problems = entryShapeProblems(entry);
  if (problems.length) return problems;
  problems.push(...variantProblems(entry), ...pickProblems(entry), ...notedPickProblems(entry));
  if (entry.kind === 'item') return [...problems, ...itemProblems(entry as ItemEntry, service, library)];
  if (entry.kind === 'class') return [...problems, ...classProblems(entry, service)];
  if (entry.kind === 'archetype') {
    const data = entry.data as ArchetypeData;
    const cls = library.find(e => e.id === data.class && e.kind === 'class') as LibraryEntry & {kind: 'class'} | undefined;
    if (!cls) return [...problems, `${entry.id}: its class ${data.class} is no class of the library`];
    // what it trades is a feature of its class, by the names the class page gives them
    const features = new Set((cls.data as ClassData).features.map(f => featureKey(f.name)));
    const unknown = traded(data.archetype).filter(name => !features.has(featureKey(name)));
    if (unknown.length) problems.push(`${entry.id}: it trades ${unknown.join(', ')}, which ${cls.name} has no feature of`);
    // and exactly what its page says it replaces or alters (its facts, read from the page)
    const said = new Set([entry.facts?.['replaced features'] ?? []].flat().map(featureKey));
    const trades = new Set(traded(data.archetype).map(featureKey));
    const left = [...said].filter(name => !trades.has(name));
    const more = [...trades].filter(name => !said.has(name));
    if (left.length || more.length) {
      problems.push(`${entry.id}: its page says it replaces or alters ${[...said].join(', ') || 'nothing'}, its data trades ${[...trades].join(', ') || 'nothing'}`);
    }
    return [...problems, ...classProblems(cls, service, [entry as LibraryEntry & {kind: 'archetype'}], entry)];
  }
  const race = entry.kind === 'race' ? entry
    : entry.kind === 'racial-trait' ? library.find(e => e.kind === 'race' && nameKey(e.name) === nameKey(String(entry.facts?.['race'] ?? ''))) as LibraryEntry & {kind: 'race'} | undefined
    : undefined;
  if (entry.kind === 'racial-trait' && !race) return [`${entry.id}: its race (facts.race) is no race of the library`];
  if (!race && !SINGLE_FEATURE.includes(entry.kind)) return [`${entry.id}: the checks of a ${entry.kind} entry are not written yet`];
  if (entry.kind === 'spell') problems.push(...spellProblems(entry));
  // a metamagic feat keeps the levels its slot takes (Feature.metamagic), or its note says why it is no metamagic of a
  // spell's own (Spell Perfection changes other metamagic): Burning Spell's "a slot two levels higher" went unread
  if (entry.kind === 'feat' && (entry.tags || []).includes('Metamagic')) {
    const feature = (entry.data as {feature?: Feature}).feature;
    if (feature && !feature.metamagic && !/\bno metamagic:/i.test(String((feature as {descriptionOnly?: unknown}).descriptionOnly ?? ''))) {
      problems.push(`${entry.id}: a metamagic feat keeps the levels it raises a spell's slot by (metamagic: {"levels": n}, 0 for none), or says "no metamagic:" and why`);
    }
  }
  const favored = entry.kind === 'race' ? favoredProblems(entry, (entry.data as RaceData).favoredClassOptions || []) : {options: [], problems: []};
  problems.push(...favored.problems);
  if (!entry.examples?.length) problems.push(`${entry.id}: an example, what the engine gives once it is applied`);
  // an alternate racial trait's example takes its race's picks (a human's +2) from the race's own example unless it gives
  // its own, as an archetype's takes its class's
  const racePicks = race && race !== entry ? race.examples?.find(example => example.choices)?.choices || {} : {};
  (entry.examples || []).map(example => ({...example, choices: {...racePicks, ...(example.choices || {})}})).forEach((example, n) => {
    const where = `${entry.id} example ${n + 1}`;
    // a pick is asked for while what it builds still names it: a skill only one option of a set uses (Black Sheep's
    // bitter nobleman) is not asked of the other, as the AI's tools take it
    const own = entryFeatures(entry, example.choices);
    const written = JSON.stringify(own);
    const asked = [...(entry.choices || []), ...(race && race !== entry ? race.choices || [] : [])]
      .filter(choice => written.includes(`{choice:${choice.id}}`) || example.choices?.[choice.id] !== undefined);
    const picks = choiceProblems(asked, example.choices);
    if (picks.length) { problems.push(...picks.map(p => `${where}: pick ${p}`)); return; }
    const features = entry.kind === 'race' ? own : race ? raceFeaturesWith(race, [entry], example.choices) : own;
    const character = blank();
    // (with ability scores other than 10, for what reads them: a skill checked with another ability, Precise Treatment)
    Object.assign(character.abilityScores, example.abilityScores || {});
    if (race) {
      character.race = {...character.race, name: race.name, subtype: (race.data as RaceData).subtype, features, favoredClassOptions: favored.options};
    } else {
      character.feats = own;
    }
    const levels = favoredLevels(example, favored.options, where);
    if (levels.problem) problems.push(levels.problem);
    if (levels.levels.length) {
      character.classLevels = levels.levels;
      character.favoredClasses = [example.favored!.class];
    }
    service.initializeCharacter(JSON.parse(JSON.stringify(character)));
    const invalid = own.flatMap((feature, i) => validateFeature(JSON.parse(JSON.stringify(feature)), {reference: service.applied()}, `${feature.name || 'feature'} [${i}]`))
      .filter(problem => problem.severity === 'error');
    problems.push(...formatProblems(invalid).split('\n').filter(Boolean).map(p => `${where}: ${p}`));
    // the first example is read for what holds whatever the picks (its text, its facts, its features' writing)
    if (n === 0) {
      problems.push(...mechanicsProblems(withEveryOption(entry, own), {spell: entry.kind === 'spell'}).map(p => `${entry.id}: ${p}`));
      if (race) {
        const missing = entry.kind === 'race' ? missingRacialTraits(facts(race), features) : [];
        if (missing.length) problems.push(`${entry.id}: its racial traits fact lists ${missing.join(', ')}, which no feature is`);
        problems.push(...racialTraitProblems(facts(race), features).map(p => `${entry.id}: ${p}`));
      }
      problems.push(...textProblems(entry.kind === 'spell' ? withBaseSpellText(entry, library) : entry.text, own, entry.kind === 'race' ? racialStatsIndex(own) : -1).map(p => `${entry.id}: ${p}`));
    }
    problems.push(...expectProblems(service.applied(), example, where));
  });
  return problems;
};

// an item (library-items.ts): its data in the shape of its category, its stats against its page's (its facts), what it
// gives as any feature is held (the validator, its text, the builders' reading), and every example taken onto a blank
// character, equipped: the name, price and weight it comes to and what the engine gives
const DICE = /^(\d+d\d+|\d+)?$/;
const EFFECTS = ['wondrous', 'ring', 'rod', 'staff', 'specific-weapon', 'specific-armor', 'weapon-ability', 'armor-ability'];
const CRITICAL = /^((1[5-9])-20\/)?x[2-6]$|^(1[5-9])-20$|^x[2-6]$/i;
const USES = ['unarmed', 'light', 'one-handed', 'two-handed', 'ranged', 'ammunition'];
const APPLIES = {material: ['weapon', 'ammunition', 'armor', 'shield'], ability: ['melee', 'ranged', 'ammunition', 'armor', 'shield']};
const itemShapeProblems = (entry: ItemEntry, library: LibraryEntry[]): string[] => {
  const data = entry.data;
  const where = entry.id;
  if (!data || !ITEM_CATEGORIES.includes(data.category)) return [`${where}: its data.category is one of ${ITEM_CATEGORIES.join(', ')}`];
  const problems: string[] = [];
  if (!entry.id.startsWith(`item/${data.category}/`)) problems.push(`${where}: an item's id is item/<its category>/<its name> (item/${data.category}/...)`);
  const whole = TAKEN_WHOLE.includes(data.category);
  if (whole && !(data.price !== undefined && data.price >= 0) && !data.grades && !data.priceNote && !data.addOn) problems.push(`${where}: its price in gp (data.price), 0 for one with none`);
  if (whole && data.category !== 'specific-weapon' && data.category !== 'specific-armor' && !(data.weight !== undefined && data.weight >= 0)
    && !Object.values(data.grades || {}).every(grade => grade.weight !== undefined && grade.weight >= 0)) problems.push(`${where}: its weight in lbs. (data.weight), 0 for one with none`);
  const needs = {weapon: 'weapon', armor: 'armor', shield: 'shield', material: 'material', 'weapon-ability': 'ability', 'armor-ability': 'ability'} as {[c: string]: keyof typeof data};
  if (needs[data.category] && !data[needs[data.category]]) problems.push(`${where}: a ${data.category} has its data.${String(needs[data.category])}`);
  const w = data.weapon;
  if (w) {
    // (ammunition takes the proficiency of what fires it)
    if (!['simple', 'martial', 'exotic'].includes(w.proficiency ?? '') && !(w.use === 'ammunition' && !w.proficiency)) problems.push(`${where}: weapon.proficiency is simple, martial or exotic (left out for ammunition)`);
    if (!USES.includes(w.use)) problems.push(`${where}: weapon.use is one of ${USES.join(', ')}`);
    if (!DICE.test(w.damage ?? '')) problems.push(`${where}: weapon.damage is a Medium weapon's dice ("1d8"), "" for none`);
    // (a weapon dealing no hp damage of its own may have no critical: "—" on its page)
    if (w.damage && w.critical && !CRITICAL.test(w.critical.replace(/[×–]/g, m => m === '×' ? 'x' : '-'))) problems.push(`${where}: weapon.critical as its table gives it ("19-20/x2", "x3")`);
    if (!Array.isArray(w.groups) || !Array.isArray(w.special)) problems.push(`${where}: weapon.groups and weapon.special are lists`);
    if ((w.use === 'ranged' || w.thrown) && !(Number(w.range) > 0)) problems.push(`${where}: a ranged or thrown weapon has its range increment (weapon.range)`);
    if (w.double && !DICE.test(w.double.damage)) problems.push(`${where}: weapon.double.damage is its other end's dice`);
  }
  for (const [stats, categories] of [[data.armor, ARMOR_CATEGORIES], [data.shield, SHIELD_CATEGORIES]] as const) {
    if (!stats) continue;
    if (!(categories as readonly string[]).includes(stats.category)) problems.push(`${where}: its category is one of ${categories.join(', ')}`);
    if (!(stats.bonus >= 0) || !(stats.acp <= 0) || !(stats.asf >= 0)) problems.push(`${where}: its bonus (0 or more), acp (0 or less) and asf (percent)`);
  }
  for (const [part, applies] of [[data.material, APPLIES.material], [data.ability, APPLIES.ability]] as const) {
    if (!part) continue;
    if (!Array.isArray(part.appliesTo) || !part.appliesTo.length || part.appliesTo.some(a => !(applies as string[]).includes(a))) problems.push(`${where}: appliesTo lists what it goes on, of ${applies.join(', ')}`);
  }
  for (const feature of data.material?.features || []) {
    const on = feature.on;
    if (!on) continue;
    if (on.kinds?.some(k => !data.material!.appliesTo.includes(k))) problems.push(`${where}: ${feature.name}'s on.kinds are of what it is made into (${data.material!.appliesTo.join(', ')})`);
    if (on.armorCategories?.some(c => !(ARMOR_CATEGORIES as readonly string[]).includes(c))) problems.push(`${where}: ${feature.name}'s on.armorCategories are of ${ARMOR_CATEGORIES.join(', ')}`);
    if (on.damageTypes?.some(t => !/^[BPS]$/i.test(t))) problems.push(`${where}: ${feature.name}'s on.damageTypes are B, P or S`);
  }
  if (data.ability && data.ability.bonus === undefined && data.ability.price === undefined && !data.ability.grades) problems.push(`${where}: a special ability's price, as a bonus equivalent (ability.bonus) or in gp (ability.price), or its grades'`);
  if (data.ability?.grades) {
    const choice = (entry.choices || []).find(c => c.id === (data.ability!.gradeChoice ?? 'grade'));
    const grades = Object.keys(data.ability.grades);
    if (!choice) problems.push(`${where}: a special ability in grades has a choice of its grade (${data.ability.gradeChoice ?? 'grade'})`);
    else if ((choice.options || []).map(o => o.toLowerCase()).sort().join() !== grades.map(g => g.toLowerCase()).sort().join()) problems.push(`${where}: its grade choice's options are its grades (${grades.join(', ')})`);
  }
  for (const id of data.ability?.only?.requires || []) if (!library.some(e => e.id === id)) problems.push(`${where}: it needs ${id}, no entry of the library`);
  if (data.addOn && !data.addOn.to?.length) problems.push(`${where}: an add-on says what it goes on (addOn.to: armor, shield)`);
  if (data.shield?.bash && !library.some(e => e.id === data.shield!.bash)) problems.push(`${where}: its bash ${data.shield.bash} is no entry of the library`);
  if (data.base && !library.some(e => e.id === data.base)) problems.push(`${where}: its base ${data.base} is no entry of the library`);
  for (const id of [data.madeOf, ...(data.abilities || []), ...(data.contents || []).map(c => 'id' in c ? c.id : c.spell)].filter((id): id is string => !!id)) {
    if (!library.some(e => e.id === id)) problems.push(`${where}: ${id} is no entry of the library`);
  }
  for (const spell of data.casts?.spells || []) if (!library.some(e => e.id === spell.spell)) problems.push(`${where}: its spell ${spell.spell} is no entry of the library`);
  problems.push(...specificPartProblems(entry, library));
  for (const grade of Object.keys(data.container?.byGrade || {})) {
    if (!(grade in (data.grades || {}))) problems.push(`${where}: its container's capacity by grade names ${grade}, no grade of it (${Object.keys(data.grades || {}).join(', ') || 'none'})`);
  }
  if (data.container && !TAKEN_WHOLE.includes(data.category)) problems.push(`${where}: only an item taken whole is a container`);
  return problems;
};

// what a specific weapon or armor fixes of its parts: each pick a choice of one of its parts, and allowed by it; an
// other end on a double weapon; a rating on a composite bow; add-ons of its base's kind; a grade's parts entries. a
// choice of its own with one option that only its parts name is a pick its page fixes, so data.picks
const specificPartProblems = (entry: ItemEntry, library: LibraryEntry[]): string[] => {
  const data = entry.data;
  const where = entry.id;
  const problems: string[] = [];
  const fixes = data.picks || data.second || data.rating !== undefined || data.extras?.length
    || Object.values(data.grades || {}).some(g => g.enhancement !== undefined || g.abilities || g.madeOf || g.picks);
  if (!data.base) {
    if (fixes) problems.push(`${where}: only a specific weapon or armor (one with data.base) fixes its parts`);
    return problems;
  }
  const find = (id: string | undefined) => (id ? library.find(e => e.id === id) as ItemEntry | undefined : undefined);
  const base = find(data.base);
  const rows = Object.values(data.grades || {});
  // (an add-on's own special abilities are parts too: Backbreaker Mail's human bane spikes)
  const addOnAbilities = (data.extras || []).flatMap(addOn => typeof addOn === 'string' ? [] : addOn.abilities || []);
  const partIds = [data.madeOf, ...(data.abilities || []), ...(data.second?.abilities || []), ...addOnAbilities,
    ...rows.flatMap(g => [g.madeOf, ...(g.abilities || [])])].filter((id): id is string => !!id);
  for (const id of [...(data.second?.abilities || []), ...addOnAbilities, ...rows.flatMap(g => [g.madeOf, ...(g.abilities || [])])].filter((id): id is string => !!id)) {
    if (!find(id)) problems.push(`${where}: ${id} is no entry of the library`);
  }
  const partChoices = partIds.flatMap(id => find(id)?.choices || []);
  const ownGrade = rows.length ? ['grade'] : [];
  for (const picks of [data.picks, ...rows.map(g => g.picks)]) {
    if (!picks) continue;
    for (const [id, value] of Object.entries(picks)) {
      const choices = partChoices.filter(c => c.id === id);
      if (!choices.length) { problems.push(`${where}: its pick ${id} is no choice of its parts (${[...new Set(partChoices.map(c => c.id))].join(', ') || 'none'})`); continue; }
      if (ownGrade.includes(id)) problems.push(`${where}: its pick ${id} is named as its own grade is`);
      // (a text pick is the page's word, beyond the part's own list: a demon bane, "a family line"; a graded ability's
      // grade is held by its price, abilityCost)
      if (choices.every(c => c.kind !== 'text' && choiceProblems([c], {[id]: value}).length)) problems.push(`${where}: its pick ${choiceProblems([choices[0]], {[id]: value}).join('; ')}`);
    }
  }
  if (data.second && !base?.data.weapon?.double) problems.push(`${where}: its base ${data.base} is no double weapon: it has no other end (data.second)`);
  if (data.rating !== undefined && base?.data.weapon?.bow !== 'composite') problems.push(`${where}: its base ${data.base} is no composite bow: it has no rating (data.rating)`);
  const kind = base?.data.shield ? 'shield' : 'armor';
  for (const id of (data.extras || []).map(addOnId)) {
    const extra = find(id);
    if (!extra?.data.addOn?.to.includes(kind)) problems.push(`${where}: ${id} is no add-on of ${kind === 'shield' ? 'a shield' : 'armor'}`);
  }
  const partNamed = JSON.stringify(partIds.map(id => find(id)?.choices?.map(c => c.id)));
  for (const choice of entry.choices || []) {
    if ((choice.options || []).length === 1 && partNamed.includes(`"${choice.id}"`) && !(choice.id === 'grade' && rows.length)) {
      problems.push(`${where}: its choice ${choice.id} has one option, a pick its page fixes: data.picks {"${choice.id}": "${choice.options![0]}"}`);
    }
  }
  return problems;
};

// the page's own numbers (its facts, read from the page) against the data: its price and weight, a weapon's damage,
// critical and range, armor's bonus, max Dex, check penalty and spell failure
const factNumber = (text: string | undefined): number | undefined => {
  if (text === undefined) return undefined;
  const t = text.trim();
  if (!t || /^[—–-]+$/.test(t)) return 0;
  // a mixed number, "33-1/2 lbs." or "108 1/2 lbs.", and a fraction, "1/2 lb."
  const mixed = /^(\d[\d,]*)[ -](\d+)\s*\/\s*(\d+)/.exec(t);
  if (mixed) return Number(mixed[1].replace(/,/g, '')) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = /^(\d+)\s*\/\s*(\d+)/.exec(t);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  const n = /[+-]?\d[\d,]*(\.\d+)?/.exec(t.replace(/–/g, '-'));
  if (!n) return undefined;
  const value = Number(n[0].replace(/,/g, ''));
  // (a weight in ounces or tons, in lbs.)
  return /\boz\.?/i.test(t) ? value / 16 : /\btons?\b/i.test(t) ? value * 2000 : value;
};
const itemFactProblems = (entry: ItemEntry): string[] => {
  const f = facts(entry);
  const d = entry.data;
  const problems: string[] = [];
  const same = (fact: string, wanted: number | undefined, given: number | undefined) => {
    if (wanted === undefined || given === undefined) return;
    if (Math.abs(wanted - given) > 1e-6) problems.push(`${entry.id}: its page's ${fact} is ${f[fact]}, its data ${given}`);
  };
  if (f['price'] !== undefined && !d.grades) same('price', /[a-z]/i.test(f['price']) && !/gp|sp|cp|pp/i.test(f['price']) ? undefined : (/^[—–-]+$/.test(f['price'].trim()) ? 0 : priceInGp(f['price'])), d.price);
  same('weight', factNumber(f['weight']), d.weight);
  if (d.weapon) {
    // (a double weapon's page gives both ends, "1d8/1d6"; another weapon's second part is damage of another kind,
    // bottled lightning's "1d8/1" its sonic damage, held in its text)
    const damage = d.weapon.double ? `${d.weapon.damage}/${d.weapon.double.damage}` : d.weapon.damage ?? '';
    // (a page writing its damage in words, "see text", "special", or with its kind, "1d4 fire", gives the dice it
    // names, or none to compare)
    const written = ((f['damage'] ?? '').trim().replace(/^[—–-]$/, '').match(/^[\d/d]*\d/)?.[0]) ?? '';
    const said = /^[—–-]?$|^\d/.test((f['damage'] ?? '').trim());
    // (and a double weapon whose ends deal alike may give it once: a meteor hammer's 1d8)
    const alike = !!d.weapon.double && d.weapon.double.damage === d.weapon.damage && written === d.weapon.damage;
    if (f['damage'] !== undefined && said && written !== damage && !alike && (d.weapon.double || written.split('/')[0] !== damage)) problems.push(`${entry.id}: its page's damage is ${f['damage']}, its data ${d.weapon.damage}`);
    // (a range its page leaves out, "—", that its text gives: a lasso's as a net's)
    if (!/^[—–-]+$/.test((f['range'] ?? '').trim()) || !d.weapon.range) same('range', factNumber(f['range']), d.weapon.range ?? 0);
  }
  const armor = d.armor ?? d.shield;
  if (armor) {
    same('armor bonus', factNumber(f['armor bonus'] ?? f['shield bonus']), armor.bonus);
    if (f['max dex bonus'] !== undefined && !/^[—–-]+$/.test(f['max dex bonus'].trim())) same('max dex bonus', factNumber(f['max dex bonus']), armor.maxDex);
    same('armor check penalty', factNumber(f['armor check penalty']), armor.acp);
    same('arcane spell failure chance', factNumber(f['arcane spell failure chance']), armor.asf);
  }
  return problems;
};

const itemProblems = (entry: ItemEntry, service: ApplyCharacterService, library: LibraryEntry[]): string[] => {
  const problems = itemShapeProblems(entry, library);
  if (problems.length) return problems;
  problems.push(...itemFactProblems(entry));
  // (a staff's spells are entries it is made from too)
  const lookup = (id: string) => (id === entry.id ? entry : library.find(e => e.id === id) as ItemEntry | undefined);
  // what it gives as a feature does: a magic item's, a special ability's, a material's
  const data = entry.data;
  const own = [...(data.features || []), ...(data.ability?.features || []), ...(data.material?.features || [])];
  if (!entry.examples?.length) problems.push(`${entry.id}: an example, what it comes to once taken`);
  // what an item with effects does is its features, as a feat's is: its text's numbers are held to them
  if (EFFECTS.includes(data.category) && !own.length) problems.push(`${entry.id}: what it does, as features (its description, with the adjustments its numbers give, or a note why none)`);
  (entry.examples || []).forEach((example, n) => {
    const where = `${entry.id} example ${n + 1}`;
    const order = {...(example.item || {})} as unknown as ItemOrder;
    if (!TAKEN_WHOLE.includes(data.category)) {
      if (!order.base) { problems.push(`${where}: a ${data.category} is taken on another item: its example's item names that item's base`); return; }
      const field = data.category === 'material' ? 'material' : 'abilities';
      if (field === 'material' && !order.material) order.material = entry.id;
      if (field === 'abilities' && !(order.abilities || []).includes(entry.id)) order.abilities = [...(order.abilities || []), entry.id];
    } else if (data.addOn) {
      // an add-on (armor spikes) is taken on the armor or shield its example names
      if (!order.base) { problems.push(`${where}: an add-on is taken on armor or a shield: its example's item names that base`); return; }
      if (!(order.extras || []).includes(entry.id)) order.extras = [...(order.extras || []), entry.id];
    } else order.base = order.base ?? entry.id;
    order.picks = {...(order.picks || {}), ...(example.choices || {})};
    const wielder = example.wielder ? sizes.indexOf(example.wielder) : 4;
    if (wielder < 0) { problems.push(`${where}: its wielder is no size (${example.wielder})`); return; }
    const built = composeItem(order, lookup, wielder);
    if (!built.item) { problems.push(...built.problems.map(p => `${where}: ${p}`)); return; }
    if (example.name !== undefined && built.item.name !== example.name) problems.push(`${where}: it is named ${built.item.name}, the example expects ${example.name}`);
    if (example.price !== undefined && Math.abs(built.price - example.price) > 0.001) problems.push(`${where}: it costs ${built.price} gp, the example expects ${example.price}`);
    if (example.weight !== undefined && Math.abs(built.item.weight - example.weight) > 0.001) problems.push(`${where}: it weighs ${built.item.weight} lbs., the example expects ${example.weight}`);
    // (with a speed of 30 feet, for what armor does to it)
    const character = blank();
    character.size = wielder;
    character.speed = {...character.speed, land: 30};
    character.inventory = [Object.assign(built.item, {equipped: true})];
    service.initializeCharacter(JSON.parse(JSON.stringify(character)));
    const invalid = built.item.features.flatMap((feature, i) => validateFeature(JSON.parse(JSON.stringify(feature)), {reference: service.applied()}, `${feature.name || 'feature'} [${i}]`))
      .filter(problem => problem.severity === 'error');
    problems.push(...formatProblems(invalid).split('\n').filter(Boolean).map(p => `${where}: ${p}`));
    if (n === 0 && own.length) {
      const features = own.map(f => new Feature({...f, adjustments: f.adjustments || {}}));
      problems.push(...mechanicsProblems(withEveryOption(entry, features)).map(p => `${entry.id}: ${p}`));
      problems.push(...textProblems(entry.text, features, -1).map(p => `${entry.id}: ${p}`));
    }
    problems.push(...expectProblems(service.applied(), example, where));
  });
  return problems;
};
