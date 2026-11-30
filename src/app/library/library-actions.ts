import {ApplyCharacterService} from '../apply-character.service';
import {FeatureList} from '../ai/builders';
import {AddLevelOptions, addClassLevel} from '../ai/level-up';
import {classLevelFromLibrary, featureFromLibrary, raceFromLibrary} from '../ai/library-tools';
import {unmetPrerequisitesOf} from '../rules/prerequisites';
import {Character} from '../utils/character.class';
import {LibraryEntry} from './library-entry';
import {LibraryService} from './library.service';

// taking an entry of the library onto the character: a race, a class level, a feat, trait or drawback. the same code
// for the player (the pickers of library-picker/) and the AI (its set_race, add_class_level and create_feature with
// library_id), each one named undo step. what differs is held to the one taking it: the AI is refused until every pick
// is given and a feat's prerequisites are met; the player may leave picks for later (each a sub-step of the creation,
// creation-steps.ts) and is warned of unmet prerequisites, never refused (a GM may allow it)

// the player's picks by the choices' ids ({"ability": "str"}), or the AI's as JSON text
export type Picks = {[choice: string]: string} | string;
export interface TakeResult {
  done?: string;
  error?: string;
  problems?: string[];
  warnings?: string[];
  notes?: string[];
}

export interface TakeRace {
  raceId: string;
  // alternate racial traits of the race, by their ids
  alternates?: string[];
  picks?: Picks;
}

export const takeRace = async (service: ApplyCharacterService, library: LibraryService, take: TakeRace, later = true): Promise<TakeResult> =>
  await raceFromLibrary(service, library, {
    library_id: take.raceId, alternate_traits: take.alternates || [], choices: take.picks || {}, picks_later: later,
  }) as TakeResult;

export interface TakeClassLevel {
  classId: string;
  // archetypes of the class taken at this level, by their ids
  archetypes?: string[];
  // picks of the library's choices the level's features name (a ranger's favored enemy)
  picks?: Picks;
  // picks of the features it gains that leave one ({"Nature Bond": "animal companion"})
  featureChoices?: Picks;
  favored?: {bonus: 'hp' | 'skill' | 'other', option?: string, choices?: Picks};
  // the hit die rolled for a level past the character's 1st
  rolledHp?: number;
  abilityIncrease?: string;
}

export const takeClassLevel = async (
  service: ApplyCharacterService, library: LibraryService, take: TakeClassLevel, options: AddLevelOptions = {picksLater: true},
): Promise<TakeResult> => {
  const args: {[name: string]: unknown} = {
    library_id: take.classId, library_archetypes: take.archetypes || [], choices: take.picks || {}, picks_later: !!options.picksLater,
    ...(take.featureChoices && Object.keys(take.featureChoices).length ? {feature_choices: take.featureChoices} : {}),
    ...(take.favored ? {favored_class_bonus: take.favored.bonus, favored_class_option: take.favored.option, favored_class_choices: take.favored.choices} : {}),
    ...(take.rolledHp ? {rolled_hp: take.rolledHp} : {}),
    ...(take.abilityIncrease ? {ability_increase: take.abilityIncrease} : {}),
  };
  const built = await classLevelFromLibrary(service, library, args);
  if (!built.level) return {error: built.error};
  return addClassLevel(service, {...args, class_name: built.level.entry.name}, built.level, options) as TakeResult;
};

export interface TakeFeature {
  entryId: string;
  // the list it goes in: a trait's traits, a drawback's drawbacks, a feat's feats unless said
  list?: FeatureList;
  picks?: Picks;
}

// where an entry goes when no list is said
export const listOf = (entry: Pick<LibraryEntry, 'kind' | 'facts'>): FeatureList =>
  entry.kind === 'trait' ? (entry.facts?.['category'] === 'Drawback' ? 'drawbacks' : 'traits') : 'feats';

// a feat's prerequisites the character doesn't meet, by its prerequisites text
export const unmetOf = (applied: Character, prerequisites: unknown): string[] => {
  const text = Array.isArray(prerequisites) ? prerequisites.join(', ') : String(prerequisites ?? '').trim();
  return text && !/^none$/i.test(text) ? unmetPrerequisitesOf(applied, text) : [];
};

export const takeFeature = async (
  service: ApplyCharacterService, library: LibraryService, take: TakeFeature, options: {refuseUnmet?: boolean, picksLater?: boolean} = {picksLater: true},
): Promise<TakeResult> => {
  const taken = await featureFromLibrary(library, {library_id: take.entryId, choices: take.picks || {}, picks_later: !!options.picksLater});
  if (!('features' in taken) || !taken.features || !taken.entry) return taken as TakeResult;
  const {features, entry} = taken;
  const list = take.list || listOf(entry);
  const unmet = list === 'feats' ? features.flatMap(f => unmetOf(service.applied(), f.prerequisites)) : [];
  if (options.refuseUnmet && unmet.length) {
    return {error: `nothing was added: the character does not meet the prerequisites of ${entry.name}: ${unmet.join('; ')}. Tell the player and suggest a feat it qualifies for`};
  }
  return service.labelled(`add ${entry.name}`, () => {
    for (const feature of features) service.consumeFeature({feature, destination: list});
    return {
      done: `added ${entry.name} from the library`,
      ...(unmet.length ? {warnings: [`the character does not meet the prerequisites of ${entry.name}: ${unmet.join('; ')}`]} : {}),
    };
  });
};
