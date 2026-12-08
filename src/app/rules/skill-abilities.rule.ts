import {Feature} from '../interfaces/character.interface';
import {abilityModifier} from '../ability-mod.pipe';
import {abilities} from './adjustment-schema';
import {RuleModule, ruleFeature} from './rule-module';

// a skill checked with another ability in place of its own: "you may use your Intelligence modifier on Heal checks
// instead of your Wisdom modifier" (Precise Treatment), "Dexterity instead of Strength on Climb and Swim" (Graceful
// Athlete). a feature gives the abilities a skill may use, "skills.heal.abilities": ["int"], in a situation as a
// variant ("skills.escape artist.abilities[escaping bonds]": ["str"]: The Flexing Arm). the check takes the best
// modifier of its own and those, so the swap is a bonus of how much higher the other modifier is, under the name of the
// feature that gave it (a variant's in the same situation). its own ability still decides what else follows from it:
// armor check penalty, and the skills skills.@dex picks. a swap of its own path, so a typed bonus the same feature
// gives the skill (Precise Treatment's +1 trait) is not in its way

// an ability as a feature names it: "int", "Intelligence"
const abilityOf = (named: unknown): string | undefined => {
  const word = String(named ?? '').trim().toLowerCase();
  return (abilities as readonly string[]).find(ability => word === ability || word.startsWith(ability) && word.length > 3 && ability === word.slice(0, 3));
};

export const skillAbilitiesRule: RuleModule = {
  name: 'skill abilities',
  final(_raw, applied, context): Feature[] {
    // the best swap of each skill (and each situation of it): two features letting a skill use Intelligence add once
    const best = new Map<string, {skill: string, variant?: string, origin: string, bonus: number}>();
    for (const [path, entries] of Object.entries(context.adjustmentsMap)) {
      const skillPath = /^(skills\..+)\.abilities$/.exec(path)?.[1];
      if (!skillPath) continue;
      const keys = skillPath.split('.').slice(1);
      const skill = keys.reduce((at: any, key) => at?.[key], applied.skills);
      // (a specialty of a family checks with the family's ability when it names none: knowledge (arcana) is Int)
      const own = String(skill?.baseAbility || (applied.skills as any)?.[keys[0]]?.baseAbility || '').toLowerCase();
      if (!skill || !own) continue;
      for (const entry of entries) {
        if (entry.overwritten) continue;
        const named = (Array.isArray(entry.value) ? entry.value : [entry.value]).map(abilityOf).filter((a): a is string => !!a);
        const bonus = Math.max(0, ...named.map(ability => abilityModifier(applied, ability) - abilityModifier(applied, own)));
        if (bonus <= 0) continue;
        const key = `${skillPath}[${(entry.variant || '').trim().toLowerCase()}]`;
        if ((best.get(key)?.bonus ?? 0) < bonus) best.set(key, {skill: skillPath, variant: entry.variant, origin: entry.origin, bonus});
      }
    }
    const byOrigin = new Map<string, Feature['adjustments']>();
    for (const {skill, variant, origin, bonus} of best.values()) {
      byOrigin.set(origin, {...byOrigin.get(origin), [`${skill}.value${variant ? `[${variant}]` : ''}`]: bonus});
    }
    return [...byOrigin].map(([origin, adjustments]) => ruleFeature(origin, adjustments));
  },
};
