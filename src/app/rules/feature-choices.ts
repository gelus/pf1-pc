import {Character} from '../utils/character.class';
import {ClassLevel, featureKey} from '../utils/classlevel.class';
import {ChoiceOption, ClassSpellcasting, Feature} from '../interfaces/character.interface';
import {COMPANION_KINDS, CompanionKind} from './companions';

// a feature that leaves a pick to the player when it is gained (Feature.choice): a druid's nature bond (a domain or an
// animal companion), a ranger's hunter's bond, a wizard's arcane bond, a paladin's divine bond, a ranger's combat
// style. the level that gains the feature keeps the answer (ClassLevel.choices), and what the picked option gives is
// data of a few kinds: adjustments the feature makes, a companion linked to the character, a change to the class's
// casting. no feature is known here by its name

const lower = (value: string | undefined): string => (value || '').trim().toLowerCase();

// the option of a feature's choice a name picks ("Animal Companion", "animal companion")
export const optionNamed = (feature: Pick<Feature, 'choice'>, name: string | undefined): ChoiceOption | undefined =>
  name?.trim() ? feature.choice?.options.find(option => lower(option.name) === lower(name)) : undefined;

// what a level answered for one of its features, by the feature's name as class tables name it ("Nature Bond")
export const answerOf = (level: Pick<ClassLevel, 'choices'>, feature: Pick<Feature, 'name'>): string | undefined =>
  Object.entries(level.choices || {}).find(([named]) => featureKey(named) === featureKey(feature.name || ''))?.[1];

// the option a level picked for a feature it gains, when it picked one of its options
export const chosenOption = (level: Pick<ClassLevel, 'choices'>, feature: Feature): ChoiceOption | undefined =>
  feature.choice ? optionNamed(feature, answerOf(level, feature)) : undefined;

// the feature as the level's answer makes it: the option's adjustments with its own, and the pick told in its text.
// the raw feature is left as it is (its id kept, so the sheet still finds it)
export const withChoice = (feature: Feature, level: Pick<ClassLevel, 'choices'>): Feature => {
  const option = chosenOption(level, feature);
  if (!option) return feature;
  return {
    ...feature,
    adjustments: {...(feature.adjustments || {}), ...(option.adjustments || {})},
    description: `Chosen: ${option.name}.${feature.description ? `\n\n${feature.description}` : ''}`,
  };
};

// how a class casts: its first level's spellcasting, with what its levels' picks change (a druid's domain gives it
// domain slots). undefined for a class that does not cast
export const classSpellcastingOf = (levels: ClassLevel[]): ClassSpellcasting | undefined => {
  const info = levels.find(level => level.spellcasting?.origin)?.spellcasting;
  if (!info) return undefined;
  const changes = levels.flatMap(level => (level.features || []).map(feature => chosenOption(level, feature)?.spellcasting))
    .filter((change): change is Partial<ClassSpellcasting> => !!change);
  return changes.length ? Object.assign({}, info, ...changes) : info;
};

// a pick a level still owes: a feature it gains with a choice and no answer of its options
export interface OwedChoice {className: string, level: number, feature: string, label: string, options: string[], answer?: string}

export const owedChoices = (char: Pick<Character, 'classLevels'>): OwedChoice[] =>
  (char.classLevels || []).flatMap(level => (level.features || [])
    .filter(feature => feature.choice?.options?.length && !chosenOption(level, feature))
    .map(feature => ({
      className: level.name, level: level.level, feature: feature.name || 'a feature', label: feature.choice!.label,
      options: feature.choice!.options.map(option => option.name), answer: answerOf(level, feature),
    })));

// what the checks and the AI say of one
export const owedChoiceText = (owed: OwedChoice): string =>
  `${owed.className} ${owed.level}'s ${owed.feature} leaves ${owed.label} to the player: ${owed.options.join(' or ')}`
  + (owed.answer ? ` ("${owed.answer}" is none of them)` : '');

// the companions the character's picks give (a druid's animal companion), with the class whose levels they count
export interface GrantedCompanion {kind: string, className: string, levelOffset: number, feature: string}

export const grantedCompanions = (char: Pick<Character, 'classLevels'>): GrantedCompanion[] =>
  (char.classLevels || []).flatMap(level => (level.features || []).flatMap(feature => {
    const companion = chosenOption(level, feature)?.companion;
    return companion ? [{kind: companion.kind, className: level.name, levelOffset: companion.levelOffset ?? 0, feature: feature.name || ''}] : [];
  }));

// the changes to a class's casting an option may make: those the app knows how to cast with
const CASTING_CHANGES = ['domainSlots', 'specialistSchool', 'casterLevelOffset', 'perDayChange', 'ability'];

// what a choice must be to be asked and kept: a label, two options or more, each named once, a companion of a kind the
// app keeps, and a casting change it knows
export const choiceShapeProblems = (feature: Feature): string[] => {
  const choice = feature.choice;
  if (!choice) return [];
  const name = feature.name || 'a feature';
  const problems: string[] = [];
  if (!choice.label?.trim()) problems.push(`${name}: its choice says what is picked, "label": "the bond"`);
  const options = Array.isArray(choice.options) ? choice.options : [];
  if (options.length < 2) problems.push(`${name}: its choice has two options or more, each {"name": "..."}`);
  const names = options.map(option => lower(option?.name));
  if (names.some(n => !n)) problems.push(`${name}: every option of its choice has a name`);
  if (new Set(names).size !== names.length) problems.push(`${name}: its choice names an option twice`);
  for (const option of options) {
    if (option?.companion && !COMPANION_KINDS.includes(option.companion.kind as CompanionKind)) {
      problems.push(`${name}: ${option.name}'s companion is one of ${COMPANION_KINDS.join(', ')}, not "${option.companion.kind}"`);
    }
    for (const change of Object.keys(option?.spellcasting || {})) {
      if (!CASTING_CHANGES.includes(change)) problems.push(`${name}: ${option.name} changes the casting by ${CASTING_CHANGES.join(', ')}, not ${change}`);
    }
  }
  return problems;
};

// a kind of companion with its article: "an animal companion", "a familiar"
export const aKind = (kind: string): string => `${/^[aeiou]/i.test(kind) ? 'an' : 'a'} ${kind}`;

// the companions the picks give that the character has none of yet: each granted one matched by a linked companion of
// its kind (the kinds of the character's companions, as their links say them)
export const unlinkedCompanions = (char: Pick<Character, 'classLevels'>, linkedKinds: string[]): GrantedCompanion[] => {
  const left = linkedKinds.map(lower);
  return grantedCompanions(char).filter(granted => {
    const at = left.indexOf(lower(granted.kind));
    if (at < 0) return true;
    left.splice(at, 1);
    return false;
  });
};
