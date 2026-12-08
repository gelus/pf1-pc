import {Feature} from '../interfaces/character.interface';
import {abilityModifier} from '../ability-mod.pipe';
import {abilities} from './adjustment-schema';
import {RuleModule, ruleFeature} from './rule-module';

// a number made with another ability in place of its own: "you may use your Intelligence modifier on Heal checks
// instead of your Wisdom modifier" (Precise Treatment), "your Dexterity bonus instead of your Strength bonus when
// determining your Combat Maneuver Bonus" (Agile Maneuvers), "Charisma in place of Wisdom on Will saves against
// enchantments" (Irrepressible). a feature gives the abilities it may use:
//  - a skill's, "skills.heal.abilities": ["int"]
//  - initiative's, a save's, CMB's and CMD's (its Strength), "abilitiesFor.cmb": ["dex"]
// in a situation as a variant ("abilitiesFor.will[enchantment]": ["cha"]). the number takes the best modifier of its
// own and those, so the swap is a bonus of how much higher the other modifier is, under the name of the feature that
// gave it (a variant's in the same situation). its own ability still decides what else follows from it: armor check
// penalty, and the skills skills.@dex picks. a swap of its own path, so a typed bonus the same feature gives (Precise
// Treatment's +1 trait) is not in its way. an attack's are its own fields (toHitAbilities, damageAbilities: the
// attacks rule)

// the numbers abilitiesFor reaches, each with its path and its own ability
export const ABILITY_SWAP_STATS: {[stat: string]: {path: string, own: string}} = {
  init: {path: 'init', own: 'dex'},
  fort: {path: 'saves.fort', own: 'con'},
  ref: {path: 'saves.ref', own: 'dex'},
  will: {path: 'saves.will', own: 'wis'},
  cmb: {path: 'cmb', own: 'str'},
  cmd: {path: 'cmd', own: 'str'},
};

// an ability as a feature names it: "int", "Intelligence"
export const abilityNamed = (named: unknown): string | undefined => {
  const word = String(named ?? '').trim().toLowerCase();
  return (abilities as readonly string[]).find(ability => word === ability || word.length > 3 && word.slice(0, 3) === ability && word.startsWith(ability));
};

// the number a path of abilities swaps and its own ability: a skill's (a specialty's own, else its family's), or a stat's
const swappedOf = (path: string, applied: any): {target: string, own: string} | undefined => {
  const skillPath = /^(skills\..+)\.abilities$/.exec(path)?.[1];
  if (skillPath) {
    const keys = skillPath.split('.').slice(1);
    const skill = keys.reduce((at: any, key) => at?.[key], applied.skills);
    const own = String(skill?.baseAbility || applied.skills?.[keys[0]]?.baseAbility || '').toLowerCase();
    return skill && own ? {target: `${skillPath}.value`, own} : undefined;
  }
  const stat = ABILITY_SWAP_STATS[/^abilitiesFor\.([^.]+)$/.exec(path)?.[1] ?? ''];
  return stat ? {target: stat.path, own: stat.own} : undefined;
};

export const abilitySwapsRule: RuleModule = {
  name: 'ability swaps',
  final(_raw, applied, context): Feature[] {
    // the best swap of each number (and each situation of it): two features letting a skill use Intelligence add once
    const best = new Map<string, {target: string, variant?: string, origin: string, bonus: number}>();
    for (const [path, entries] of Object.entries(context.adjustmentsMap)) {
      const swapped = swappedOf(path, applied);
      if (!swapped) continue;
      for (const entry of entries) {
        if (entry.overwritten) continue;
        const named = (Array.isArray(entry.value) ? entry.value : [entry.value]).map(abilityNamed).filter((a): a is string => !!a);
        const bonus = Math.max(0, ...named.map(ability => abilityModifier(applied, ability) - abilityModifier(applied, swapped.own)));
        if (bonus <= 0) continue;
        const key = `${swapped.target}[${(entry.variant || '').trim().toLowerCase()}]`;
        if ((best.get(key)?.bonus ?? 0) < bonus) best.set(key, {target: swapped.target, variant: entry.variant, origin: entry.origin, bonus});
      }
    }
    const byOrigin = new Map<string, Feature['adjustments']>();
    for (const {target, variant, origin, bonus} of best.values()) {
      byOrigin.set(origin, {...byOrigin.get(origin), [`${target}${variant ? `[${variant}]` : ''}`]: bonus});
    }
    return [...byOrigin].map(([origin, adjustments]) => ruleFeature(origin, adjustments));
  },
};
