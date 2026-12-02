import {ApplyCharacterService} from '../apply-character.service';
import {CREATION_STEPS, CreationStep} from '../ai/creation-script';
import {checkCreationStep, favoredClassesOwed, linkedCompanionKinds} from '../ai/character-check';
import {Character} from '../utils/character.class';
import {Feature, LibraryPick} from '../interfaces/character.interface';
import {ClassLevel, featureKey} from '../utils/classlevel.class';
import {aKind, chosenOption, classSpellcastingOf, grantedCompanions, owedChoiceText, owedChoices, unlinkedCompanions} from '../rules/feature-choices';
import {pickProblemsOf} from '../rules/picks';
import {classOptionCounts, classOptionProblems} from '../rules/class-options';

// where a character's creation stands, worked out from the character alone (no AI, nothing saved but the player's
// confirmations): each step of the Core Rulebook's, done when the app's checks of it pass (character-check.ts) and the
// sheet has what it decides, or the player confirmed it (a concept, no traits). the picks a class feature leaves are
// sub-steps of their own, so a nature bond or a rage power owed holds the creation open as a step would. a creation is
// ready when every step is done: only then may the player finish it. the AI reads the same state and never closes a
// step itself, which is how an AI that skipped around once ended a creation that was not done

// a pick the character made or still owes, shown under its step
export interface CreationSubstep {
  id: string;
  title: string;
  done: boolean;
  // what was picked, once it was
  value?: string;
  // what is still owed, the checks' own words
  owed: string[];
  // how the pick is made by hand, so the step's panel can offer it: a library entry's choice on a copy of it
  // (setLibraryPick), or a class feature's options at the character level that gained it (setFeatureChoice)
  pick?: {kind: 'library', featureId: string, choice: LibraryPick}
    | {kind: 'feature', feature: string, level: number, options: string[]}
    // a favored class level's bonus: its character level, and the bonuses it may take
    | {kind: 'favored', level: number, options: FavoredBonusChoice[]}
    // a companion a pick gives: its name, then made and linked as the AI's create_companion makes it
    | {kind: 'companion', companionKind: string}
    // the favored classes past the first a feature gives (Multitalented): a class, added to them
    | {kind: 'favoredClass', picked: string[]};
}

// a favored class bonus a level may take: +1 hit point and +1 skill rank always, and the race's alternate bonuses for
// the class (a half-orc barbarian's extra round of rage). every one is offered, never only the race's: a player was
// asked about the alternate alone
export interface FavoredBonusChoice {
  bonus: 'hp' | 'skill' | 'other';
  label: string;
  option?: string;
}
export const favoredBonusChoices = (raw: Character, className?: string): FavoredBonusChoice[] => [
  {bonus: 'hp', label: '+1 hit point'},
  {bonus: 'skill', label: '+1 skill rank'},
  ...(raw.race?.favoredClassOptions || []).filter(o => !className || lower(o.class) === lower(className))
    .map(o => ({bonus: 'other' as const, option: o.id, label: `${className ? '' : `${o.class}: `}${o.name || o.description}`})),
];

// a choice made at a step, for its log
export interface CreationChoice {
  label: string;
  value: string;
  // the library entry it came from, to show its text
  libraryId?: string;
  // a feat, trait or drawback the player took, which the step's pop-out removes: its list and id
  remove?: {list: 'feats' | 'traits' | 'drawbacks', id: string};
}

export interface CreationStepState {
  id: string;
  title: string;
  done: boolean;
  // done because the player said so, the sheet having nothing to show for it (a concept, a table with no traits)
  confirmed: boolean;
  // nothing holds it open but the player's word: the sheet shows nothing of it (a concept, no traits taken)
  confirmable: boolean;
  // what the confirmation would say, from the sheet (the gear bought so far)
  summary?: string;
  // what holds it open: the checks' errors (those of its sub-steps are under them), and the step's own missing note
  owed: string[];
  warnings: string[];
  choices: CreationChoice[];
  substeps: CreationSubstep[];
  // the steps it is made from that are not done yet: told, never locked (the player may go to any step)
  waitsFor: string[];
  // the player's own words when the step was confirmed (a concept)
  decision?: string;
}

export interface CreationState {
  steps: CreationStepState[];
  // every step done: the creation may be finished
  ready: boolean;
}

// the steps a step is made from: skill ranks come from the class and Intelligence, a feat count from the race and class
const NEEDS: {[step: string]: string[]} = {
  race: ['ability-scores'],
  class: ['ability-scores', 'race'],
  skills: ['ability-scores', 'race', 'class'],
  feats: ['ability-scores', 'race', 'class'],
  levels: ['class'],
  equipment: ['class'],
  spells: ['ability-scores', 'class'],
  companions: ['class'],
};

const lower = (s: string | undefined): string => (s || '').trim().toLowerCase();

// what a check's error says of an owed sub-step starts with that sub-step's own words (owedChoiceText, pickProblemsOf,
// classOptionProblems): such an error is the sub-step's, not its step's
const coveredBy = (substeps: CreationSubstep[]) => (error: string): boolean =>
  substeps.some(s => s.owed.some(o => error.startsWith(o)));

// the levels of a class, in the order they were taken
const byClass = (levels: ClassLevel[]): Map<string, ClassLevel[]> => {
  const classes = new Map<string, ClassLevel[]>();
  for (const level of levels) {
    const name = lower(level.name);
    if (name) classes.set(name, [...(classes.get(name) || []), level]);
  }
  return classes;
};

// the picks the class levels leave, for the levels the step builds (the 1st at the class step, the others at the
// higher levels step): a feature's choice, a pick made again at levels, the caster's choices, the favored class bonus.
// the class options its features owe (rage powers, rogue talents) are counted over the whole character, at the step
// that builds its last level
const classSubsteps = (raw: Character, applied: Character, levels: ClassLevel[], withOptions: boolean): CreationSubstep[] => {
  const substeps: CreationSubstep[] = [];
  const owed = owedChoices({classLevels: levels});
  const pickProblems = pickProblemsOf(raw);
  const classes = byClass(raw.classLevels || []);
  for (const level of levels) {
    const ofClass = classes.get(lower(level.name)) || [];
    const n = ofClass.indexOf(level) + 1;
    const at = `${level.name} ${level.level > 1 ? `${level.level}` : '1'}`;
    for (const feature of (level.features || []).filter(f => f.choice?.options?.length)) {
      const picked = chosenOption(level, feature);
      const mine = owed.filter(o => o.className === level.name && o.level === level.level && featureKey(o.feature) === featureKey(feature.name || ''));
      substeps.push({
        id: `choice:${lower(level.name)}:${level.level}:${featureKey(feature.name || '')}`, title: `${feature.name} (${at})`,
        done: !!picked, ...(picked ? {value: picked.name} : {}), owed: mine.map(owedChoiceText),
        pick: {kind: 'feature', feature: feature.name || '', level: (raw.classLevels || []).indexOf(level) + 1, options: feature.choice!.options.map(o => o.name)},
      });
    }
    // a pick made again at levels (weapon training's group, favored enemy's creature): the levels its feature says
    for (const feature of ofClass.flatMap(l => l.features || []).filter(f => f.picks && (f.picks.at || []).includes(n))) {
      const key = featureKey(feature.name || '');
      const made = Object.entries(level.picks || {}).find(([named]) => featureKey(named) === key)?.[1];
      const prefix = `${ofClass[0].name} ${n}`;
      const mine = pickProblems.filter(p => p.startsWith(`${prefix} `) || p.startsWith(`${prefix}'s `))
        .filter(p => p.includes(feature.name || ''));
      substeps.push({
        id: `picks:${lower(level.name)}:${n}:${key}`, title: `${feature.name}${feature.picks!.label ? `, ${feature.picks!.label}` : ''} (${prefix})`,
        done: !mine.length, ...(made?.pick?.trim() ? {value: [made.pick, ...(made.raise?.trim() ? [`raises ${made.raise}`] : [])].join(', ')} : {}),
        owed: mine,
      });
    }
  }

  if (withOptions) {
    const problems = classOptionProblems(applied);
    for (const {kind, owed: count, taken} of classOptionCounts(applied).filter(c => c.owed > 0 || c.taken > 0)) {
      const key = lower(kind).replace(/[’']/g, "'").replace(/s$/, '');
      const mine = problems.filter(p => p.includes(` picks of ${key} `));
      substeps.push({id: `options:${key}`, title: kind, done: !mine.length, value: `${taken} of ${count}`, owed: mine});
    }
  }

  // the caster's choices its class makes at its first level (a school, domains)
  for (const [, ofClass] of byClass(levels)) {
    if (ofClass[0].level !== 1) continue;
    const all = classes.get(lower(ofClass[0].name)) || ofClass;
    const info = classSpellcastingOf(all);
    const caster = info && applied.spells?.[info.origin];
    if (!info || !caster) continue;
    const name = ofClass[0].name;
    if (info.specialistSchool) {
      substeps.push({id: `caster:${lower(info.origin)}:school`, title: `${name}'s school`, done: !!caster.school,
        ...(caster.school ? {value: [caster.school, ...(caster.oppositionSchools?.length ? [`opposing ${caster.oppositionSchools.join(', ')}`] : [])].join(', ')} : {}),
        owed: caster.school ? [] : [`${name} specializes in a school`]});
    }
    if (info.domainSlots) {
      const domains = caster.domains || [];
      substeps.push({id: `caster:${lower(info.origin)}:domains`, title: `${name}'s domains`, done: !!domains.length,
        ...(domains.length ? {value: domains.join(', ')} : {}), owed: domains.length ? [] : [`${name} picks domains`]});
    }
  }

  // the favored class bonus of each favored level: +1 hp, +1 skill rank, or one of the race's alternates with its picks
  const favored = (raw.favoredClasses || []).map(lower);
  const options = raw.race?.favoredClassOptions || [];
  for (const level of levels.filter(l => favored.includes(lower(l.name)))) {
    const bonus = level.favoredClassBonus;
    const option = bonus === 'other' ? options.find(o => o.id === level.favoredClassOption) : undefined;
    const missing = (option?.choices || []).filter(c => !level.favoredClassChoices?.[c.id]);
    const value = bonus === 'hp' ? '+1 hit point' : bonus === 'skill' ? '+1 skill rank'
      : option ? [option.name || option.description, ...Object.values(level.favoredClassChoices || {})].join(': ') : undefined;
    const first = (raw.classLevels || [])[0] === level;
    substeps.push({
      id: `favored:${lower(level.name)}:${level.level}`, title: `Favored class bonus (${level.name} ${level.level})`,
      pick: {kind: 'favored', level: (raw.classLevels || []).indexOf(level) + 1, options: favoredBonusChoices(raw, level.name)},
      done: !!value && !missing.length, ...(value ? {value} : {}),
      // (in the class check's own words, so its error is this sub-step's)
      owed: !bonus ? [first ? `${level.name} is the favored class but its level has no favored class bonus` : `${level.name} ${level.level} has no favored class bonus`]
        : bonus === 'other' && !option ? [`${level.name} ${level.level} takes an alternate favored class bonus but names none`]
        : missing.length ? [`${level.name} ${level.level}'s favored class bonus needs the player's picks`] : [],
    });
  }
  return substeps;
};

// the picks of library entries a step's features name (Skill Focus's skill, a human's +2), made or still owed
const libraryChoiceSubsteps = (features: (Feature | undefined)[]): CreationSubstep[] =>
  features.flatMap(feature => (feature?.libraryChoices || []).map(choice => ({
    id: `library:${feature!.id}:${choice.id}`, title: `${feature!.name}: ${choice.label}`, done: !!choice.pick,
    ...(choice.pick ? {value: choice.pick} : {}),
    owed: choice.pick ? [] : [`${feature!.name} needs the player's pick of ${choice.label}${choice.options?.length ? ` (${choice.options.join(', ')})` : ''}`],
    pick: {kind: 'library' as const, featureId: feature!.id!, choice},
  })));

// the favored classes a feature gives past the first (a half-elf's Multitalented): picked, or still owed
const favoredClassSubsteps = (raw: Character, applied: Character): CreationSubstep[] => {
  const count = Math.max(1, Math.floor(Number(applied.favoredClassCount) || 1));
  if (count === 1 || !(raw.classLevels || []).length) return [];
  const picked = raw.favoredClasses || [];
  const owed = favoredClassesOwed(raw, applied);
  return [{
    id: 'favored-classes', title: `Favored classes (${count})`, done: !owed.length, ...(picked.length ? {value: picked.join(', ')} : {}),
    owed, ...(picked.length < count ? {pick: {kind: 'favoredClass' as const, picked}} : {}),
  }];
};

// a companion a pick gives: made and linked, or still owed
const companionSubsteps = (raw: Character): CreationSubstep[] => {
  const unlinked = unlinkedCompanions(raw, linkedCompanionKinds(raw));
  return grantedCompanions(raw).map((granted, i) => {
    const owed = unlinked.includes(granted);
    return {
      id: `companion:${i}:${lower(granted.kind)}`, title: `${granted.className}'s ${granted.kind}`, done: !owed,
      owed: owed ? [`${granted.className}'s ${granted.feature} gives ${aKind(granted.kind)}: name it to make it`] : [],
      ...(owed ? {pick: {kind: 'companion' as const, companionKind: granted.kind}} : {}),
    };
  });
};

// the choices a step made, as its log shows them
const choicesOf = (step: string, raw: Character, applied: Character): CreationChoice[] => {
  const libraryOf = (id?: string) => id ? {libraryId: id} : {};
  const removable = (list: 'feats' | 'traits' | 'drawbacks', feature: Feature) => feature.id ? {remove: {list, id: feature.id}} : {};
  switch (step) {
    case 'race': {
      if (!raw.race?.name) return [];
      const alternates = (raw.race.features || []).filter(f => f.replaces?.length);
      return [
        {label: 'Race', value: raw.race.name, ...libraryOf(raw.race.libraryId)},
        ...alternates.map(f => ({label: 'Alternate trait', value: `${f.name} (replaces ${f.replaces!.join(', ')})`, ...libraryOf(f.libraryId)})),
      ];
    }
    case 'class': case 'levels': {
      const levels = step === 'class' ? (raw.classLevels || []).slice(0, 1) : (raw.classLevels || []).slice(1);
      return levels.flatMap(level => [
        {label: step === 'class' ? 'Class' : `Level ${(raw.classLevels || []).indexOf(level) + 1}`, value: `${level.name} ${level.level}`, ...libraryOf(level.libraryId)},
        ...(level.archetypes || []).map(a => ({label: 'Archetype', value: a.name, ...libraryOf(a.libraryId)})),
        ...(level.abilityIncrease ? [{label: 'Ability increase', value: level.abilityIncrease}] : []),
      ]);
    }
    case 'feats': return (raw.feats || []).map(f => ({label: 'Feat', value: f.name || '', ...libraryOf(f.libraryId), ...removable('feats', f)}));
    case 'traits': return [
      ...(raw.traits || []).map(f => ({label: 'Trait', value: f.name || '', ...libraryOf(f.libraryId), ...removable('traits', f)})),
      ...(raw.drawbacks || []).map(f => ({label: 'Drawback', value: f.name || '', ...libraryOf(f.libraryId), ...removable('drawbacks', f)})),
    ];
    case 'skills': return Object.entries(applied.skills || {}).flatMap(([name, skill]) => [
      ...(skill?.ranks > 0 ? [{label: name, value: `${skill.ranks} rank${skill.ranks > 1 ? 's' : ''}`}] : []),
      ...Object.entries(skill?.subSkills || {}).filter(([, sub]) => sub?.ranks > 0).map(([sub, s]) => ({label: `${name} (${sub})`, value: `${s.ranks} rank${s.ranks > 1 ? 's' : ''}`})),
    ]);
    case 'equipment': return (raw.inventory || []).map(i => ({label: i.equipped ? 'Equipped' : 'Carried', value: i.name}));
    case 'spells': return Object.entries(applied.spells || {}).flatMap(([origin, caster]) => (caster?.spells || []).flatMap((level, n) =>
      (level?.spells || []).map(s => ({label: `${origin} ${n}`, value: s.name, ...libraryOf((s as {libraryId?: string}).libraryId)}))));
    default: return [];
  }
};

// a step is checked by its own requirements, or those it names (the higher levels step by the class's, skills', feats')
const checksOf = (step: CreationStep): string[] => step.checks ? [step.checks].flat() : [step.id];

export const creationState = (service: ApplyCharacterService): CreationState => {
  const raw = service.raw();
  const applied = service.applied();
  const decisions = raw.creation?.decisions || {};
  const steps = CREATION_STEPS.filter(step => !step.ends && !step.skip?.(service));
  const higher = steps.some(step => step.id === 'levels');
  const levels = raw.classLevels || [];
  const substepsOf = (id: string): CreationSubstep[] =>
    id === 'race' ? libraryChoiceSubsteps(raw.race?.features || [])
    : id === 'class' ? [...favoredClassSubsteps(raw, applied), ...classSubsteps(raw, applied, levels.slice(0, 1), !higher), ...libraryChoiceSubsteps(levels.slice(0, 1).flatMap(l => l.features || []))]
    : id === 'levels' ? [...classSubsteps(raw, applied, levels.slice(1), true), ...libraryChoiceSubsteps(levels.slice(1).flatMap(l => l.features || []))]
    : id === 'feats' ? libraryChoiceSubsteps(raw.feats || [])
    : id === 'traits' ? libraryChoiceSubsteps([...(raw.traits || []), ...(raw.drawbacks || [])])
    : id === 'companions' ? companionSubsteps(raw) : [];
  const substeps = new Map(steps.map(step => [step.id, substepsOf(step.id)]));
  // an error a sub-step owns, of any step, is that sub-step's: a rogue talent of the 2nd level is the higher levels'
  const covered = coveredBy([...substeps.values()].flat());
  const states = steps.map(step => {
    const own = substeps.get(step.id) || [];
    const checked = checksOf(step).map(id => checkCreationStep(service, id));
    const missing = step.missing?.(service);
    const owed = [...new Set([...checked.flatMap(c => c.errors), ...(missing ? [missing] : [])])].filter(e => !covered(e));
    const onSheet = step.onSheet?.(service);
    const decision = decisions[step.id];
    // the sheet shows what the step decided, or the player confirmed it: a step whose checks pass on an empty sheet
    // (no traits taken, a concept) is not done until then
    const shown = !!onSheet || (step.id === 'companions' && own.length > 0) || (step.id === 'levels' && !missing);
    const done = !owed.length && own.every(s => s.done) && (shown || !!decision);
    return {
      id: step.id, title: step.title, done, confirmed: !shown && !!decision,
      confirmable: !owed.length && own.every(s => s.done) && !shown && !decision, owed,
      warnings: [...new Set(checked.flatMap(c => c.warnings))], choices: choicesOf(step.id, raw, applied), substeps: own,
      waitsFor: [], ...(decision ? {decision} : {}),
      ...(!decision && step.summary?.(service) ? {summary: step.summary(service)} : {}),
    } as CreationStepState;
  });
  const doneIds = new Set(states.filter(s => s.done).map(s => s.id));
  const shownIds = new Set(states.map(s => s.id));
  for (const state of states) state.waitsFor = (NEEDS[state.id] || []).filter(id => shownIds.has(id) && !doneIds.has(id));
  return {steps: states, ready: states.every(s => s.done)};
};

// what is left of the creation, as the AI is told it with every step: each step not done and what holds it open
export const creationLeft = (state: CreationState): {step: string, title: string, owed: string[]}[] =>
  state.steps.filter(step => !step.done).map(step => ({
    step: step.id, title: step.title,
    owed: [...step.owed, ...step.substeps.filter(s => !s.done).map(s => s.owed[0] || `${s.title}: the player's pick`),
      ...(step.confirmable ? ['the player confirms it (nothing on the sheet shows it): complete it with their words'] : [])],
  }));

// the player's word on a step the sheet shows nothing of (the concept, a table with no traits): kept as the step's
// decision, one undo step. an empty text takes it back
export const setCreationDecision = (service: ApplyCharacterService, step: string, decision: string): {done?: string, error?: string} => {
  const creation = service.raw().creation;
  if (!creation) return {error: 'the character is not being created'};
  if (!CREATION_STEPS.some(s => s.id === step)) return {error: `no step ${step}`};
  const said = decision.trim();
  const decisions = {...creation.decisions};
  if (said) decisions[step] = said; else delete decisions[step];
  const title = CREATION_STEPS.find(s => s.id === step)!.title;
  return service.labelled(`creation: ${title} ${said ? 'confirmed' : 'reopened'}`, () => {
    service.update({creation: {...creation, decisions}});
    return {done: `${title}: ${said || 'reopened'}`};
  });
};

// the step the player has open on the creation bar: the AI asks about it next. no undo step (it changes nothing of
// the character), and only for a character's own creation
export const openCreationStep = (service: ApplyCharacterService, step: string): void => {
  const creation = service.raw().creation;
  if (!creation || creation.script || creation.step === step || !CREATION_STEPS.some(s => s.id === step)) return;
  service.sync({creation: {...creation, step}});
};
