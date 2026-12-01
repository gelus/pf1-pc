import { Feature } from '../interfaces/character.interface';
import { TestBed } from '@angular/core/testing';

import { ApplyCharacterService } from '../apply-character.service';
import { Character } from '../utils/character.class';
import { createFeature } from './builders';
import { addClassLevel } from './level-up';
import { runAiTool } from './ai-tools';
import { mechanicsProblems, normalizedFeature, unsignedEffectProblems, variantNameProblems } from './mechanics';

// the AI writing the rules of a feature as adjustments, shown where the player reads them: a slayer's first level
describe('feature mechanics', () => {
  let service: ApplyCharacterService;
  const slayer = (features: object[]) => addClassLevel(service, {
    class_name: 'Slayer', hit_die: 10, bab: 'full', good_saves: 'fort,ref', skill_ranks: 6, table_row: '{"bab": 1, "fort": 2, "ref": 2, "will": 0}', weapon_proficiencies: 'simple, martial', armor_proficiencies: 'light, medium, shield',
    class_skills: 'perception,survival,bluff', based_on: 'own knowledge', starting_gold: 175,
    // a 1st level's features, gained at 1st unless a spec says otherwise
    features: JSON.stringify(features.map(f => ({gained_at: 1, ...f}))),
  }) as any;
  const studiedTarget = {
    name: 'Studied Target', description: 'move action: bonuses against one creature',
    adjustments: {specialAttack: {
      name: 'Studied Target', description: '+1 attack, damage and some skills vs. the target', active: false,
      adjustments: {'melee.*.toHitBonus': '1+floor({level.slayer}/5)', 'ranged.*.toHitBonus': '1+floor({level.slayer}/5)',
        'skills.perception.value': '1+floor({level.slayer}/5)'},
    }},
  };
  const track = {
    name: 'Track', description: '+1/2 level on Survival to follow tracks',
    adjustments: {
      'skills.survival.value[follow tracks]': 'max(1, floor({level.slayer}/2))',
      specialQuality: {name: 'Track', description: '+1/2 slayer level to follow tracks'},
    },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    service.initializeCharacter(new Character());
  });

  it('refuses class features that adjust nothing, with how to write them', () => {
    const result = slayer([{name: 'Studied Target', description: 'bonuses vs. a target', adjustments: {}}, {name: 'Track', description: 'x'}]);
    expect(result.error).toContain('fix every one of these');
    expect(result.problems.join(' ')).toContain('Studied Target adjusts nothing');
    expect(result.problems.join(' ')).toContain('Track adjusts nothing');
    expect(result.how).toContain('"grows"');
    expect(service.raw().classLevels.length).toBe(0);
  });

  it('refuses a class feature that would not show on the sheet, or whose toggle would hide it', () => {
    // one with no entry is listed by its section, the one its text points to: no copy of it is written
    const added = slayer([{name: 'Track', description: 'adds to Survival to follow tracks', adjustments: {'skills.survival.value[follow tracks]': 1}}]);
    expect(added.problems).toBeUndefined();
    expect(added.done).toContain('Track');
    const track = service.raw().classLevels[0].features[0];
    expect([track.shownIn, (track.adjustments as any).specialQuality]).toEqual(['specialQuality', undefined]);
    expect(service.applied().specialQuality.map(e => e.name)).toContain('Track');
    service.initializeCharacter(new Character());
    // one the player switches on gets its toggle and bonuses moved onto its entry
    expect(slayer([{name: 'Studied Target', description: 'study a foe as a move action', active: false, adjustments: {'skills.perception.value': 1, specialAttack: {name: 'Studied Target'}}}]).done)
      .toContain('Studied Target');
    expect((service.raw().classLevels[0].features[0].adjustments as any).specialAttack)
      .toEqual({name: 'Studied Target', active: false, adjustments: {'skills.perception.value': 1}});
    service.initializeCharacter(new Character());
    // a class feature the player does not switch on can not hide behind a toggle
    const toggled = slayer([{name: 'Iron Skin', active: false, adjustments: {ac: 1, defensiveAbilities: {name: 'Iron Skin'}}}]);
    expect(toggled.problems[0]).toContain('its toggle would hide it');
    // a bonus feat is counted, not shown
    expect(slayer([{name: 'Bonus Feat', adjustments: {bonusFeats: 1}}]).done).toContain('Slayer 1');
  });

  it('takes studied target as a special attack the player switches on, and track as a special quality', async () => {
    expect(slayer([studiedTarget, track]).done).toBe('level 1: Slayer 1 with Studied Target, Track (from memory, check it)');
    let applied = service.applied();
    expect(applied.specialAttack.map(f => [f.name, f.active])).toEqual([['Studied Target', false]]);
    expect(applied.specialQuality.map(f => f.name)).toEqual(['Track']);
    expect(applied.skills.perception.value).toBe(0);
    expect(await runAiTool('set_feature_active', {name: 'Studied Target', active: true}, {character: service} as any))
      .toEqual({done: 'Studied Target is on'});
    applied = service.applied();
    expect(applied.skills.perception.value).toBe(1);
    service.setFeatureActive(applied.specialAttack[0], false);
    expect(service.applied().skills.perception.value).toBe(0);
  });

  it('keeps a feature that changes no number only when it says why, without the mark', () => {
    expect(slayer([{name: 'Weapon Proficiency', adjustments: {}, descriptionOnly: 'the class level gives it'}]).done).toContain('Slayer 1');
    expect(Object.keys(service.raw().classLevels[0].features[0])).not.toContain('descriptionOnly');
    expect((createFeature(service, {list: 'feats', name: 'Mask of Virtue', adjustments: '{}', based_on: 'own knowledge'}) as any).problems[0])
      .toContain('adjusts nothing');
    // spelled the way the tools' arguments are
    expect(mechanicsProblems([normalizedFeature({name: 'Weapon and Armor Proficiency', adjustments: {}, description_only: 'the class level gives it'})]))
      .toEqual([]);
    expect(mechanicsProblems([normalizedFeature({name: 'Elf Blood', description: 'counts as an elf and a human', description_only: true})]))
      .toEqual([]);
  });

  it('refuses description only for a feature whose text gives numbers a path holds', () => {
    const feat = (name: string, description: string, why = 'situational') => createFeature(service, {
      list: 'feats', name, description, adjustments: '{}', description_only: why, based_on: 'own knowledge',
    }) as any;
    expect(feat('Point-Blank Shot', '+1 bonus on attack and damage rolls with ranged weapons within 30 feet').problems[0])
      .toContain('its bonus is a path');
    expect(feat('Spell Focus (Evocation)', '+1 to the DC of evocation spells').problems[0]).toContain('spellSchoolDcBonus');
    expect(feat('Precise Shot', 'no -4 penalty for shooting into melee').done).toContain('Precise Shot');
    // when no path can hold it, the AI says so
    expect(feat('Bloodline Arcana', '+1 damage on each fire spell', 'no path: spell damage').done).toContain('Bloodline Arcana');
    expect(slayer([{name: 'Bonus Feat', description: 'a bonus combat feat', adjustments: {}, descriptionOnly: 'chosen later'}]).problems[0])
      .toContain('"bonusFeats": 1');
  });

  it('refuses a bonus its text says applies only sometimes, written as one that applies always', () => {
    const hardy = (adjustments: object, active?: boolean) => createFeature(service, {
      list: 'traits', name: 'Hardy', description: '+2 on saves vs. poison, spells and spell-like abilities',
      adjustments: JSON.stringify(adjustments), based_on: 'own knowledge', ...(active ? {can_turn_off: true} : {}),
    }) as any;
    expect(hardy({'saves.fort': 2, 'saves.ref': 2, 'saves.will': 2}).problems.join(' ')).toContain('saves.fort, saves.ref, saves.will apply always');
    // on every save, as its text says: all three, or savingThrowBonus
    expect(hardy({'saves.fort[vs. poison]': 2, 'saves.will[vs. spells]': 2}).problems.join(' ')).toContain('only fort, will have it');
    expect(hardy({'savingThrowBonus[vs. poison]': 2, 'savingThrowBonus[vs. spells]': 2}).done).toContain('Hardy');
  });

  it('takes a skill bonus as always on when "while" names the act the skill is for (an elf\'s Spirit of the Waters)', () => {
    const feature = (description: string) => new Feature({name: 'Spirit of the Waters', description, adjustments: {'skills.swim.value': 4}});
    expect(mechanicsProblems([feature('+4 racial bonus on Swim checks, can always take 10 while swimming')])).toEqual([]);
    expect(mechanicsProblems([feature('+4 racial bonus on Swim checks while in fresh water')]).join(' ')).toContain('applies only sometimes');
    const fleet = (description: string) => new Feature({name: 'Fleet-Footed', description, adjustments: {init: 2}});
    expect(mechanicsProblems([fleet('While all elves are naturally lithe and agile, some are speedy. They gain a +2 racial bonus on initiative checks.')])).toEqual([]);
    expect(mechanicsProblems([fleet('While raging, +2 on initiative checks.')]).join(' ')).toContain('applies only sometimes');
    const ac = new Feature({name: 'AC Bonus', adjustments: {ac: 1}, description: 'a +1 bonus to AC. These bonuses to AC apply even against touch attacks.'});
    expect(mechanicsProblems([ac])).toEqual([]);
    const strike = new Feature({name: 'Unarmed Strike', adjustments: {melee: [{name: 'Unarmed Strike', damage: '1d6', toHitAbility: 'str', damageAbility: 'str'}]} as any,
      description: 'An unarmed strike deals 1d6. He has the same choice to deal lethal or nonlethal damage while grappling.'});
    expect(mechanicsProblems([strike]).join(' ')).not.toContain('applies only sometimes');
  });

  it('reads a skill bonus\'s clause as the text does: alternatives picked from, and where the sentence moves on', () => {
    const tongues = new Feature({name: 'Gift of Tongues', adjustments: {'skills.bluff.value': 1, 'skills.diplomacy.value': 1},
      description: 'gain a +1 bonus on Bluff and Diplomacy checks, and they learn one additional language every time they put a rank in the Linguistics skill.'});
    expect(mechanicsProblems([tongues])).toEqual([]);
    const obsessive = (adjustments: object) => new Feature({name: 'Obsessive', adjustments: adjustments as Feature['adjustments'],
      description: 'Gnomes receive a +2 racial bonus on a Craft or Profession skill of their choice.'});
    expect(mechanicsProblems([obsessive({'skills.craft.subSkills.alchemy.value': 2})])).toEqual([]);
    expect(mechanicsProblems([obsessive({'skills.perception.value': 2})]).join(' ')).toContain('craft, profession');
    const both = new Feature({name: 'Rock Climber', adjustments: {'skills.acrobatics.value': 1},
      description: '+1 racial bonus on Acrobatics and Climb checks.'});
    expect(mechanicsProblems([both]).join(' ')).toContain('bonus on climb');
    const intractable = new Feature({name: 'Intractable', adjustments: {'savingThrowBonus[pain]': 2},
      description: 'gains a +2 bonus on saving throws against pain effects, and the DCs of checks to coerce her or demoralize her with Diplomacy or Intimidate increase by 2.'});
    expect(mechanicsProblems([intractable])).toEqual([]);
    const threat = new Feature({name: 'Silent Threat', adjustments: {'skills.intimidate.value': 1},
      description: 'gains a +1 bonus on Intimidate checks, and the DCs of Intimidate checks to demoralize her allies within 30 feet increase by 1.'});
    expect(mechanicsProblems([threat])).toEqual([]);
    const shiftless = new Feature({name: 'Shiftless', adjustments: {'skills.bluff.value': 2, 'skills.sleight of hand.value': 2, 'skills.sleight of hand.classSkill': true},
      description: 'gain a +2 racial bonus on Bluff and Sleight of Hand checks, and Sleight of Hand is always a class skill for them.'});
    expect(mechanicsProblems([shiftless])).toEqual([]);
    const both2 = new Feature({name: 'Two', adjustments: {'skills.bluff.value': 2},
      description: 'Bluff and Stealth are always class skills for them.'});
    expect(mechanicsProblems([both2]).join(' ')).toContain('makes bluff, stealth class skills');
    const versatile = new Feature({name: 'Versatile Performance', adjustments: {}, shownIn: 'specialQuality', descriptionOnly: 'no path: the pick',
      description: 'the bard uses his total Perform skill bonus, including class skill bonus, in place of its associated skill\'s bonus, whether or not he has ranks in that skill or if it is a class skill.'} as any);
    expect(mechanicsProblems([versatile]).join(' ')).not.toContain('class skills');
  });

  it('adds a class feature the player switches on as its entry, toggle on, however the AI wrote it', () => {
    const result = slayer([{name: 'Studied Target', description: 'move action: +1 on attack and damage rolls against the studied target',
      adjustments: {'melee.*.toHitBonus[vs. studied target]': 1, 'ranged.*.toHitBonus[vs. studied target]': 1,
        'melee.*.damageBonus': 1, 'ranged.*.damageBonus': 1}}]);
    expect(result.done).toContain('Studied Target');
    const feature = service.raw().classLevels[0].features[0];
    expect(feature.active).toBeUndefined();
    expect((feature.adjustments as any).specialAttack).toEqual({
      name: 'Studied Target', description: 'move action: +1 on attack and damage rolls against the studied target', active: false,
      adjustments: {'melee.*.toHitBonus': 1, 'ranged.*.toHitBonus': 1, 'melee.*.damageBonus': 1, 'ranged.*.damageBonus': 1},
    });
    expect(service.applied().specialAttack.map(f => [f.name, f.active])).toEqual([['Studied Target', false]]);
  });

  it('refuses a toggled entry whose bonuses are a variant of its own situation', () => {
    // a class feature is put right as it is added
    expect(slayer([{name: 'Studied Target', adjustments: {specialAttack: {name: 'Studied Target', active: false,
      adjustments: {'ranged.*.toHitBonus[vs. studied target]': 1, 'melee.*.toHitBonus[vs. studied target]': 1}}}}]).done).toContain('Studied Target');
    expect((service.raw().classLevels[0].features[0].adjustments as any).specialAttack.adjustments)
      .toEqual({'ranged.*.toHitBonus': 1, 'melee.*.toHitBonus': 1});
    // another feature is refused
    const result = createFeature(service, {list: 'specialAttack', name: 'Challenge', can_turn_off: true, based_on: 'own knowledge',
      adjustments: '{"melee.*.damageBonus[vs. challenge]": 1, "ranged.*.damageBonus[vs. challenge]": 1}'}) as any;
    expect(result.problems[0]).toContain('its bonuses are plain paths');
  });

  it('refuses a feature that only shows on the sheet when its text gives numbers', () => {
    const shown = slayer([{name: 'Studied Target', adjustments: {specialQuality: {name: 'Studied Target',
      description: '+1 on weapon attack and damage rolls against the studied target'}}}]);
    expect(shown.problems[0]).toContain('shows on the sheet but adjusts nothing');
    expect(slayer([{name: 'Weapon Familiarity', adjustments: {specialQuality: {name: 'Weapon Familiarity', description: 'dwarven weapons are martial'}}}]).done)
      .toContain('Weapon Familiarity');
  });

  it('asks no bonus feat of a feature that trades one away or picks from the class\'s list', () => {
    const problems = (name: string, description: string): string =>
      JSON.stringify(slayer([{name, adjustments: {specialQuality: {name, description}}}]).problems || []);
    expect(problems('Steel Net', 'When fighting defensively, his dodge bonus to AC increases by 2. This ability replaces the bonus feat the fighter would normally gain at 8th level.'))
      .not.toContain('bonusFeats');
    expect(problems('Combat Flyer', 'At 2nd level, he may use his fighter bonus feats to select Flyby Attack and Hover. This replaces bravery.'))
      .not.toContain('bonusFeats');
    expect(problems('Hardy', 'In place of bravery, he gains a bonus feat.')).toContain('bonusFeats');
  });

  it('asks for every number a text gives, and a selected weapon\'s bonus on that weapon', () => {
    const only = (description: string, descriptionOnly?: string) => mechanicsProblems([new Feature({name: 'X', description, adjustments: {},
      ...(descriptionOnly ? {descriptionOnly} : {})} as any)]).join(' ');
    // a number no path the check names is still a number: a path, or "no path:"
    expect(only('You get a +3 bonus on all checks involving the chosen skill.')).toContain('its text gives numbers (+3)');
    expect(only('You get a +3 bonus on all checks involving the chosen skill.', 'judged at the table')).toContain('its text gives numbers (+3)');
    expect(only('You get a +3 bonus on all checks involving the chosen skill.', 'no path: x')).toBe('');
    // a formula's terms, a penalty taken away and others' numbers are none of its own
    expect(only('The target must succeed at a Will save (DC = 10 + 1/2 your character level + your Charisma modifier).', 'its rules')).toBe('');
    expect(only('You take no -4 penalty for shooting into melee.', 'its rules')).toBe('');
    // the selected weapon's bonus is that weapon's
    expect(mechanicsProblems([new Feature({name: 'Weapon Focus', description: 'You gain a +1 bonus on all attack rolls you make using the selected weapon.',
      adjustments: {attackRollBonus: 1}} as any)]).join(' ')).toContain('the selected weapon\'s');
  });

  it('reads a bonus as the trait text writes it: a class skill of a pick, a bonus denied, a sum, a check in place of another', () => {
    const problems = (name: string, description: string, adjustments: object): string =>
      JSON.stringify(slayer([{name, adjustments: {...adjustments, specialQuality: {name, description}}}]).problems || []);
    // one of the skills, the player's pick, is made a class skill by any one of them
    expect(problems('Courtesan', 'You gain a +1 trait bonus on Sense Motive checks and Diplomacy checks, and one of these skills (your choice) is always a class skill for you.',
      {'skills.sense motive.value': 1, 'skills.diplomacy.value': 1, 'skills.diplomacy.classSkill': true})).not.toContain('class skills, which no path');
    // others' bonus the text denies, a DC's sum, and checks made in place of others are no bonus of its own
    expect(problems('Fixer', 'You gain a +1 trait bonus on Profession (gambling) checks, and creatures searching you don’t gain the usual +4 bonus on their Perception checks.',
      {'skills.profession.subSkills.gambling.value': 1})).not.toContain('perception');
    expect(problems('Climber', 'You gain a +1 trait bonus on Climb checks. The DC to catch yourself on a wall while falling is equal to the wall’s DC + 10.',
      {'skills.climb.value': 1})).not.toContain('only sometimes');
    expect(problems('Disobedience', 'You gain a +2 trait bonus on Sense Motive checks to detect a lie, and can attempt such checks instead of Perception checks to notice an ambush.',
      {'skills.sense motive.value[detect a lie]': 2})).not.toContain('perception');
    // a caster level bonus for spell-like abilities gives none
    expect(problems('Green Star', 'Treat your caster level as 1 higher when casting spells and spell-like abilities with the mind-affecting descriptor.',
      {'spells.*.casterLevel[mind-affecting]': 1})).not.toContain('spell_like_abilities');
  });

  it('reads no bonus on a skill a check is made against, nor skill ranks a feature trades away', () => {
    const problems = (name: string, description: string, adjustments: object): string =>
      JSON.stringify(slayer([{name, adjustments: {...adjustments, specialQuality: {name, description}}}]).problems || []);
    // Sleight of Hand is what the Perception check notices, and the DC to intimidate is the others'
    expect(problems('Tightfisted', 'They gain a +2 racial bonus on Perception checks to notice Sleight of Hand attempts.',
      {'skills.perception.value[noticing sleight of hand]': 2})).not.toContain('sleight of hand');
    expect(problems('Stoic', 'They gain a +2 racial bonus on saving throws against fear effects, and the DC to intimidate them increases by 2.',
      {'savingThrowBonus[fear]': 2})).not.toContain('intimidate');
    expect(problems('Draconic Heritage', 'They gain darkvision 10 feet. This replaces the bonus skill rank humans receive at each level.',
      {'senses.darkvision': 10})).not.toContain('bonusSkillRanks');
  });

  it('reads the class skills a feature makes, not those it takes away or makes them in place of', () => {
    const problems = (description: string, adjustments: object): string =>
      JSON.stringify(slayer([{name: 'Lore', adjustments: {...adjustments, specialQuality: {name: 'Lore', description}}}]).problems || []);
    // Ride, Diplomacy and Heal are not asked for: only Fly, which the adjustments leave out
    expect(problems('She gains Fly as a class skill instead of Ride, and doesn\'t gain Diplomacy or Heal as class skills.', {'skills.climb.classSkill': true}))
      .toContain('its text makes fly class skills, which no path does');
  });

  it('refuses what the text gives that the adjustments leave out', () => {
    const studied = slayer([{name: 'Studied Target', adjustments: {specialAttack: {name: 'Studied Target', active: false,
      description: '+1 on attack and damage rolls and on Perception and Survival checks against the target',
      adjustments: {'ranged.*.toHitBonus': 1, 'ranged.*.damageBonus': 1, 'skills.perception.value': 1}}}}]);
    expect(studied.problems).toEqual([
      'Studied Target: its text gives the bonus to every attack, but only ranged.*.toHitBonus has it: add melee.*.toHitBonus too',
      'Studied Target: its text gives the bonus to every attack, but only ranged.*.damageBonus has it: add melee.*.damageBonus too',
      'Studied Target: its text gives a bonus on survival, which no path has: add "skills.<skill>.value" for each (every Knowledge: "skills.knowledge.subSkills.*.value", one: "skills.knowledge.subSkills.religion.value")',
    ]);
    const steady = createFeature(service, {list: 'traits', name: 'Slow and Steady', description: 'speed 20 ft., never modified by armor or encumbrance',
      adjustments: '{"speed.land": {"value": 20, "mode": "set"}}', based_on: 'own knowledge'}) as any;
    expect(steady.problems[0]).toContain('speedUnslowedByArmorAndLoad');
  });

  it('makes a combat option feat available instead of writing its numbers', () => {
    const power = (adjustments: object) => createFeature(service, {
      list: 'feats', name: 'Power Attack', adjustments: JSON.stringify(adjustments), based_on: 'own knowledge',
    }) as any;
    expect(power({attackRollBonus: -1}).problems[0]).toContain('"availableCombatOptions.powerAttack": true');
    expect(power({'availableCombatOptions.powerAttack': true}).done).toContain('Power Attack');
  });

  it('takes features written the way the AI writes them: nested groups, the entry next to the adjustments', () => {
    const result = slayer([
      {name: 'Studied Target', description: 'move action', specialAttack: {name: 'Studied Target', active: false,
        adjustments: {'melee.*.toHitBonus': '1+floor({level.slayer}/5)'}}},
      {name: 'Tough', adjustments: {saves: {fort: 1}, '"specialQuality"': {name: 'Tough'}}},
    ]);
    expect(result.done).toContain('Studied Target, Tough');
    expect(service.raw().classLevels[0].features[1].adjustments).toEqual({'saves.fort': 1, specialQuality: {name: 'Tough', adjustments: {}}} as any);
  });

  it('takes a feature the AI marks switched on as its entry, its bonuses plain, and refuses a toggle that would hide it', () => {
    const paths = ['melee.*.toHitBonus', 'melee.*.damageBonus', 'ranged.*.toHitBonus', 'ranged.*.damageBonus', 'skills.bluff.value',
      'skills.knowledge.subSkills.*.value', 'skills.perception.value', 'skills.sense motive.value', 'skills.survival.value'];
    const description = '+2 bonus on Bluff, Knowledge, Perception, Sense Motive and Survival checks and on attack and damage rolls against undead';
    // switched on on the feature itself: it would hide its entry
    const hidden = slayer([{name: 'Favored Enemy', active: true, description,
      adjustments: Object.fromEntries(paths.map(path => [`${path}[vs. undead]`, 2]))}]);
    expect(hidden.problems.join(' ')).toContain('its toggle would hide it');
    // switched on on its entry, as the recipe has it: the variants of its one situation are its plain bonuses
    const result = slayer([{name: 'Favored Enemy', description, adjustments: {specialAttack: {name: 'Favored Enemy', active: false,
      adjustments: Object.fromEntries(paths.map(path => [`${path}[vs. undead]`, 2]))}}}]);
    expect(result.done).toContain('Favored Enemy');
    const entry = (service.raw().classLevels[0].features[0].adjustments as any).specialAttack;
    expect(entry.active).toBeFalse();
    expect(entry.adjustments['melee.*.toHitBonus']).toBe(2);
    expect(Object.keys(entry.adjustments).some(path => path.includes('['))).toBeFalse();
  });

  it('gives rage its rounds a day on its entry and its bonuses their morale type', () => {
    const rage = (extra: object) => ({name: 'Rage', adjustments: {'abilityScores.str': 4, 'abilityScores.con': 4, 'saves.will': 2, ac: -2},
      description: '+4 morale bonus to Strength and Constitution, +2 morale bonus on Will saves, -2 penalty to AC, for 4 + Con modifier rounds per day', ...extra});
    expect(slayer([rage({})]).problems).toEqual([jasmine.stringContaining('Rage: its text gives uses a day')]);
    expect(slayer([rage({charges: 6})]).done).toContain('Rage');
    const entry = (service.raw().classLevels[0].features[0].adjustments as any).specialAttack;
    // 4 + Con modifier for Con 10, whatever the AI said
    expect(entry.charges).toEqual({total: 4, current: 4, label: 'per day', per: 'day'});
    expect(entry.active).toBeFalse();
    expect(entry.adjustments['abilityScores.str']).toEqual({value: 4, type: 'morale'});
    expect(entry.adjustments.ac).toBe(-2);
  });

  it('shows a class feature the player uses on the sheet even with no number, with its uses; spells a day are not uses', () => {
    const channel = {name: 'Channel Energy', description: 'heals 1d6 in a 30-ft. burst, 3 + Cha modifier times per day', description_only: 'healing is rolled at the table'};
    expect(slayer([channel]).problems).toEqual([jasmine.stringContaining('Channel Energy: its text gives uses a day')]);
    const spells = {name: 'Spells', description: 'casts divine spells, spells per day from the table', description_only: 'the rules work out spells'};
    // a class whose features say it casts is refused without its spellcasting
    expect(slayer([channel, spells]).problems.join(' ')).toContain('casts spells (its features say so): give "spellcasting"');
    // its uses written among the adjustments of its entry are the entry's
    expect((addClassLevel(service, {
      class_name: 'Slayer', hit_die: 10, bab: 'full', good_saves: 'fort,ref', skill_ranks: 6, table_row: '{"bab": 1, "fort": 2, "ref": 2, "will": 0}', weapon_proficiencies: 'simple, martial', armor_proficiencies: 'light, medium, shield',
      class_skills: 'perception,survival,bluff', based_on: 'own knowledge', starting_gold: 175,
      spellcasting: '{"ability": "wis", "type": "prepared", "magic": "divine", "table": "cleric"}',
      features: JSON.stringify([{...channel, adjustments: {specialAttack: {name: 'Channel Energy', adjustments: {charges: {total: 4}}}}}, spells].map(f => ({gained_at: 1, ...f}))),
    }) as any).done).toContain('Channel Energy');
    const [channelled, cast] = service.raw().classLevels[0].features;
    expect((channelled.adjustments as any).specialAttack).toEqual(jasmine.objectContaining({name: 'Channel Energy', charges: jasmine.objectContaining({total: 3})}));
    expect(cast.adjustments).toEqual({});
  });

  it('asks for the speed a description-only feature gives', () => {
    const fast = slayer([{name: 'Fast Movement', description: 'land speed is faster by +10 feet', description_only: 'a speed'}]);
    expect(fast.problems[0]).toContain('"speed.land": 10');
  });

  it('asks for each domain\'s granted power, and for the uses a feat adds to another feature', () => {
    const domain = (name: string) => ({name, description: 'a cleric domain', description_only: 'its powers are their own features'});
    const result = slayer([domain('Domain (Healing)'), domain('Domain (Sun)'),
      {name: 'Rebuke Death', description: 'standard action, heal 1d4 + 1 per two levels, 3 + Wis modifier times per day', charges: 6}]);
    expect(result.problems).toEqual([jasmine.stringContaining('1 of 2 are here')]);
    expect(slayer([domain('Domain (Healing)'), domain('Domain (Sun)'),
      {name: 'Rebuke Death', description: 'standard action, heal 1d4, 3 + Wis modifier times per day', charges: 6},
      {name: 'Sun\'s Blessing', description: 'adds the cleric level to channel damage against undead', description_only: 'judged when channeling'}]).done)
      .toContain('Rebuke Death');
    const extra = createFeature(service, {list: 'feats', name: 'Extra Channel', description: 'channel energy two additional times per day',
      adjustments: '{}', description_only: 'more uses', based_on: 'own knowledge'}) as any;
    expect(extra.problems[0]).toContain('"extraUses.channel energy": 2');
  });

  it('works out uses a day from the sheet\'s ability score, not the AI\'s sum', () => {
    service.update({abilityScores: {...service.raw().abilityScores, wis: 18}});
    const result = slayer([{name: 'Rebuke Death', description: 'standard action, heal 1d4, 3 + her Wisdom modifier times per day', charges: 6}]);
    expect(result.notes).toContain('Rebuke Death: 7 per day (3 + wis modifier), not 6');
    const rebuke = service.raw().classLevels[0].features[0];
    expect([rebuke.shownIn, rebuke.charges]).toEqual(['specialAttack', jasmine.objectContaining({total: 7, current: 7})]);
    // the sheet lists it with its uses, the feature's own
    expect(service.applied().specialAttack.find(e => e.name === 'Rebuke Death')!.charges).toEqual(jasmine.objectContaining({total: 7}));
  });

  it('keeps a combat option feat to its option, flattens skills and drops an "untyped" type', () => {
    expect(createFeature(service, {list: 'feats', name: 'Power Attack', based_on: 'own knowledge',
      adjustments: '{"availableCombatOptions.powerAttack": true, "melee.*.damageBonus[melee]": 2}'}).done).toContain('Power Attack');
    expect(service.raw().feats.find(f => f.name === 'Power Attack')!.adjustments).toEqual({'availableCombatOptions.powerAttack': true} as any);
    expect(normalizedFeature({name: 'Intimidating', adjustments: {skills: {intimidate: 2}, ac: {value: -2, type: 'untyped'}}}).adjustments)
      .toEqual({'skills.intimidate.value': 2, ac: -2});
  });

  it('works out rage\'s rounds from the table the AI read, whatever uses it wrote', () => {
    service.update({abilityScores: {...service.raw().abilityScores, con: 15}});
    const result = slayer([{name: 'Rage', description: '+4 Strength, +4 Constitution, +2 Will, -2 AC', charges: 7,
      uses_by_level: {at: {1: 4, 2: 6}, plus: 'con', label: 'rounds'},
      adjustments: {specialAttack: {name: 'Rage', adjustments: {'abilityScores.str': 4}}}}]);
    expect(result.byLevel).toContain('Rage: 6 rounds a day at level 1');
    const rage = service.raw().classLevels[0].features[0] as any;
    expect((rage.charges ?? rage.adjustments.specialAttack.charges).total).toBe(6);
  });

  it('asks a description-only feature for the numbers of what the sheet keeps, and takes one whose numbers no path holds', () => {
    const only = (description: string) => mechanicsProblems([new Feature({name: 'X', description, adjustments: {},
      descriptionOnly: 'its numbers are told'} as any)]);
    // what the sheet keeps: a skill by name, skill or ability checks, an ability by name, saves, attacks, a caster's
    // caster level and concentration (their checks too)
    for (const kept of ['+2 racial bonus on Perception checks', '+1 on all skill checks', '+2 on Strength checks', '+2 on ability checks',
      '+1 on Will saves', '+1 on attack rolls', '+2 racial bonus on caster level checks made to overcome spell resistance',
      '+4 on concentration checks', '+2 caster level']) {
      expect(only(kept).length).withContext(kept).toBe(1);
    }
    expect(only('+2 racial bonus on caster level checks made to overcome spell resistance')[0]).toContain('spells.*.casterLevel');
    // checks it keeps no number of: still numbers, so its description says no path holds them
    for (const none of ['+2 on dispel checks', '+1 on level checks to identify magic items']) {
      expect(only(none).join(' ')).withContext(none).toContain('start descriptionOnly with "no path:"');
      expect(mechanicsProblems([new Feature({name: 'X', description: none, adjustments: {}, descriptionOnly: 'no path: x'} as any)])).withContext(none).toEqual([]);
    }
    // and one whose number no path holds says so, and is taken
    expect(mechanicsProblems([new Feature({name: 'X', description: '+1 on attack rolls', adjustments: {}, descriptionOnly: 'no path: x'} as any)])).toEqual([]);
  });

  it('asks a class feature for the uses a day its text gives, and takes one that says it has none', () => {
    const feature = (extra: object) => new Feature({name: 'Cunning', description: 'counts as Int 13, once per day', adjustments: {}, shownIn: 'specialQuality', ...extra} as any);
    expect(mechanicsProblems([feature({descriptionOnly: 'no numbers'})], {classFeatures: true}).join(' ')).toContain('If it has none, start descriptionOnly with "no uses:"');
    expect(mechanicsProblems([feature({descriptionOnly: 'no uses: the once a day is another feature\'s'})], {classFeatures: true})).toEqual([]);
  });

  // what a text gives with no signed number, in the forms the rules write it in: missed by a draft that read only "+N"
  it('holds a text to the darkvision, DR, resistance and immunity it gives the character, not others\'', () => {
    const problems = (text: string, paths: string[] = [], note?: string) => unsignedEffectProblems('X', text, paths, note).join(' ');
    expect(problems('You gain darkvision with a range of 60 feet.')).toContain('gives darkvision');
    expect(problems('You gain darkvision with a range of 60 feet.', ['senses.darkvision'])).toBe('');
    expect(problems('You gain DR 5/magic.')).toContain('damage reduction');
    expect(problems('You gain fire resistance 5.')).toContain('energy resistance');
    expect(problems('You are immune to the dazzled condition.')).toContain('an immunity');
    expect(problems('You can gain the benefits of haste until the end of your next turn.')).toContain('another spell');
    // others', a condition, what is taken away, and what the note names
    expect(problems('Constructs are immune to this spell.')).toBe('');
    expect(problems('You can\'t gain any benefits from this feat if you are immune to nonlethal damage.')).toBe('');
    expect(problems('Your attacks ignore up to 5 points of DR 10/magic.')).toBe('');
    expect(problems('Affected creatures gain DR 2/—.')).toBe('');
    expect(problems('You gain DR 5/magic.', [], 'the DR is told here')).toBe('');
    expect(problems('You gain DR 5/magic.', [], 'no path: a rule judged at the table')).toBe('');
  });

  it('refuses a situation that is a pronoun, a duration or a piece of the sentence', () => {
    const named = (situation: string) => variantNameProblems('X', [`saves.will[${situation}]`]).join(' ');
    expect(named('it')).toContain('pronoun');
    expect(named('for the duration of the spell')).toContain('how long');
    expect(named('such as judges')).toContain('piece of the sentence');
    expect(named('charging with an ally with this feat')).toContain('piece of the sentence');
    expect(named('fear')).toBe('');
  });

  it('holds uses a week, a month or a year its text gives to charges of that period, or a note saying why there are none', () => {
    const text = 'Once per week on command, the wearer can use atonement. Once per month, it can conjure a storm of vengeance.';
    const entry = (per: string) => ({name: per, description: '', adjustments: {}, charges: {total: 1, current: 1, per, label: `per ${per}`}});
    const problems = (feature: object) => mechanicsProblems([new Feature({name: 'Mitre', description: text, adjustments: {}, descriptionOnly: 'no path: its spells', ...feature} as any)]);
    expect(problems({}).join(' ')).toContain('uses a week and a month');
    expect(problems({adjustments: {specialQuality: [entry('week')]}}).join(' ')).toContain('uses a month');
    expect(problems({adjustments: {specialQuality: [entry('week'), entry('month')]}})).toEqual([]);
    expect(problems({descriptionOnly: 'no path: its spells; no uses: a downtime rule'})).toEqual([]);
  });
});
