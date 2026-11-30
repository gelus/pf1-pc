import {Character} from '../utils/character.class';
import {Feature} from '../interfaces/character.interface';

// the class options a character picks from a list (a barbarian's rage powers, a rogue's talents, a witch's hexes, a
// lore warden's swords secrets): its class features say how many of a kind it is owed (classOptions.<kind>, by level
// as its table gives them), and each option taken is a feature with optionOf its kind. as bonus feats are counted
// against the feats taken. no kind is known here by its name

const key = (kind: string): string => kind.trim().toLowerCase().replace(/[’']/g, "'").replace(/s$/, '');

// every feature the character has taken: its lists, the features its class levels and race give, and those nested
const featuresOf = (char: Character): Feature[] => {
  const lists = [char.feats, char.traits, char.specialAttack, char.defensiveAbilities, char.specialQuality, char.race?.features,
    ...(char.classLevels || []).map(level => level.features)];
  const seen = new Set<string>();
  return lists.flatMap(list => Array.isArray(list) ? list : []).filter(f => {
    if (!f || typeof f !== 'object' || (f.id && seen.has(f.id))) return false;
    if (f.id) seen.add(f.id);
    return true;
  });
};

// what the character is owed and has taken of each kind
export const classOptionCounts = (applied: Character): {kind: string, owed: number, taken: number}[] => {
  const taken = new Map<string, number>();
  for (const feature of featuresOf(applied)) {
    if (feature.optionOf?.trim()) taken.set(key(feature.optionOf), (taken.get(key(feature.optionOf)) || 0) + 1);
  }
  const kinds = new Map<string, {kind: string, owed: number}>();
  for (const [kind, owed] of Object.entries(applied.classOptions || {})) {
    const k = key(kind);
    kinds.set(k, {kind, owed: (kinds.get(k)?.owed || 0) + (Number(owed) || 0)});
  }
  for (const k of taken.keys()) if (!kinds.has(k)) kinds.set(k, {kind: k, owed: 0});
  return [...kinds].map(([k, {kind, owed}]) => ({kind, owed, taken: taken.get(k) || 0}));
};

export const classOptionProblems = (applied: Character): string[] => classOptionCounts(applied).flatMap(({kind, owed, taken}) =>
  taken < owed ? [`${owed - taken} of ${owed} picks of ${key(kind)} are not taken: the player picks each, then create_feature with option_of "${key(kind)}"`]
  : taken > owed ? [`${taken} picks of ${key(kind)} are taken, the character has ${owed}`] : []);
