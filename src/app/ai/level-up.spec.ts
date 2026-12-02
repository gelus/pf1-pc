import { TestBed } from '@angular/core/testing';

import { ApplyCharacterService } from '../apply-character.service';
import { Character } from '../utils/character.class';
import example from '../example-character.json';
import { CLASS_FEATURE_RECIPE } from './mechanics';
import { clearLookups, lookUpRule } from './rules-lookup';
import { addClassLevel, chooseAbilityIncrease, levelUpStatus, setSkillRanks } from './level-up';

// leveling the example barbarian (level 1) up with the AI's tools
describe('level up', () => {
  let service: ApplyCharacterService;
  const status = () => levelUpStatus(service) as any;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    service.initializeCharacter(JSON.parse(JSON.stringify(example)));
  });

  it('says what the next level needs', () => {
    expect(status().level).toBe(1);
    expect(status().classes).toEqual([{name: 'Barbarian', levels: 1}]);
    expect(status().coreClasses).toContain('Fighter');
    expect(status().nextLevelGets).toEqual(['a class level (its hit die, skill ranks, bab and saves come with it)']);
    expect(status().skillRanks.maxPerSkill).toBe(1);
  });

  it('adds the next barbarian level with the rolled hit die and its class features, as one step', () => {
    const before = service.applied();
    expect((addClassLevel(service, {class_name: 'barbarian', features: '[]'}) as any).problems.join(' ')).toContain('rolled_hp is the d12');
    const result = addClassLevel(service, {
      class_name: 'barbarian', rolled_hp: 7, based_on: 'player description',
      features: '[{"name": "Uncanny Dodge", "gained_at": 2, "description": "Can not be caught flat-footed", "adjustments": {"defensiveAbilities": {"name": "Uncanny Dodge"}}}]',
    }) as any;
    expect(result.done).toBe('level 2: Barbarian 2 with Uncanny Dodge');
    const after = service.applied();
    expect(after.hp).toBe(before.hp + 7 + Math.floor((after.abilityScores.con - 10) / 2));
    expect(after.bab).toBe(Number(before.bab) + 1);
    expect(service.raw().classLevels[1]).toEqual(jasmine.objectContaining({name: 'Barbarian', level: 2, rolledHp: 7, hitDice: 12}));
    expect(result.stillToDo.join(' ')).toContain('skill ranks to spend');
    expect(service.history.undoLabel()).toBe('level 2: Barbarian 2');
    service.undo();
    expect(service.raw().classLevels.length).toBe(1);
  });

  it('multiclasses into a core class from its preset, and into another class described by its page', () => {
    // a class's first level gives class features: none written means they were left out
    expect((addClassLevel(service, {class_name: 'Fighter', rolled_hp: 6, features: '[]'}) as any).problems.join(' ')).toContain('gives class features');
    expect(addClassLevel(service, {
      class_name: 'Fighter', rolled_hp: 6, based_on: 'own knowledge',
      features: '[{"name": "Bonus Feat", "gained_at": 1, "description": "a combat feat", "adjustments": {"bonusFeats": 1}}]',
    }).done).toBe('level 2: Fighter 1 with Bonus Feat (from memory, check it)');
    expect(service.raw().classLevels[1]).toEqual(jasmine.objectContaining({hitDice: 10, babProgression: 'full', startingWealth: 0}));
    expect((addClassLevel(service, {class_name: 'Slayer', rolled_hp: 5, features: '[]'}) as any).problems.join(' ')).toContain('not a core class');
    expect(addClassLevel(service, {
      class_name: 'Slayer', rolled_hp: 5, features: 'none', hit_die: 10, bab: 'full', good_saves: 'fort,ref', skill_ranks: 6, table_row: '{"bab": 1, "fort": 2, "ref": 2, "will": 0}', weapon_proficiencies: 'simple, martial', armor_proficiencies: 'light, medium, shield',
      class_skills: 'climb,stealth',
    }).done).toBe('level 3: Slayer 1');
    expect(service.raw().classLevels[2]).toEqual(jasmine.objectContaining({goodSaves: ['fort', 'ref'], classSkills: ['climb', 'stealth']}));
  });

  it('refuses class features the engine would get wrong, and adds nothing', () => {
    const result = addClassLevel(service, {class_name: 'Barbarian', rolled_hp: 7, based_on: 'own knowledge', features: '[{"name": "Bad", "adjustments": {"acc": 1}}]'}) as any;
    expect(result.error).toContain('nothing was changed');
    expect(result.problems.join(' ')).toContain('acc');
    expect(service.raw().classLevels.length).toBe(1);
  });

  it('needs to know where class features come from, and marks those from memory', () => {
    const features = '[{"name": "Rage Power", "gained_at": 2, "adjustments": {}, "descriptionOnly": "chosen next"}]';
    expect((addClassLevel(service, {class_name: 'Barbarian', rolled_hp: 7, features}) as any).problems.join(' ')).toContain('based_on is one of');
    expect(addClassLevel(service, {class_name: 'Barbarian', rolled_hp: 7, features, based_on: 'own knowledge'}).done)
      .toBe('level 2: Barbarian 2 with Rage Power (from memory, check it)');
  });

  it('owes an ability increase every 4th level until one is chosen', () => {
    addClassLevel(service, {class_name: 'Barbarian', rolled_hp: 6, features: '[]'});
    // an increase at a level that gets none is left out, the level is still added
    expect((addClassLevel(service, {class_name: 'Barbarian', rolled_hp: 6, ability_increase: 'str', features: '[]'}) as any).notes)
      .toEqual(['level 3 gives no ability increase (every 4th level does), ability_increase was left out']);
    addClassLevel(service, {class_name: 'Barbarian', rolled_hp: 6, features: '[]'});
    expect(status().abilityIncreasesOwed).toEqual([4]);
    const str = service.applied().abilityScores.str;
    expect(chooseAbilityIncrease(service, {ability: 'str'}).done).toBe('+1 str for level 4');
    expect(service.applied().abilityScores.str).toBe(str + 1);
    expect(status().abilityIncreasesOwed).toEqual([]);
    expect(chooseAbilityIncrease(service, {ability: 'dex'}).error).toBe('no ability increase is owed');
  });

  it('sets skill ranks within the ranks the character has and one per level', () => {
    // the example barbarian spent its 2 ranks, its second level gives 2 more (4 - 2 for Int 7)
    addClassLevel(service, {class_name: 'Barbarian', rolled_hp: 6, features: '[]'});
    const left = status().skillRanks.left;
    expect(left).toBe(2);
    expect(setSkillRanks(service, {ranks: '{"climb": 3}'}).error).toBe('climb can have 2 ranks at most, one per character level');
    expect(setSkillRanks(service, {ranks: '{"knowledge": 1}'}).error).toContain('name the specialty');
    expect(setSkillRanks(service, {ranks: '{"swimming": 1}'}).error).toBe('there is no skill "swimming"');
    const result = setSkillRanks(service, {ranks: '{"swim": 1, "knowledge (nature)": 1}'}) as any;
    expect(result.done).toBe('skill ranks: swim 1, knowledge (nature) 1');
    expect(service.raw().skills['knowledge'].subSkills!['nature'].ranks).toBe(1);
    expect(status().skillRanks.left).toBe(left - 2);
  });

  it('makes the class of a first level the favored one, and reports every problem at once', () => {
    service.initializeCharacter(new Character());
    const result = addClassLevel(service, {
      class_name: 'Slayer', hit_die: 10, bab: 'full', good_saves: 'fort,ref', skill_ranks: 6, table_row: '{"bab": 1, "fort": 2, "ref": 2, "will": 0}', weapon_proficiencies: 'simple, martial', armor_proficiencies: 'light, medium, shield', favored_class_bonus: 'skill', starting_gold: 175,
      based_on: 'looked up', features: '[{"name": "Studied Target", "gained_at": 1, "adjustments": {"damageRollBonus": 1}}, {"name": "Track", "gained_at": 1}]',
    }) as any;
    const problems = result.problems.join('\n');
    expect(problems).toContain('based_on "looked up" needs the source_url');
    expect(problems).toContain('melee.*.damageBonus');
    expect(problems).toContain('Track adjusts nothing');
    const added = addClassLevel(service, {
      class_name: 'Slayer', hit_die: 10, bab: 'full', good_saves: 'fort,ref', skill_ranks: 6, table_row: '{"bab": 1, "fort": 2, "ref": 2, "will": 0}', weapon_proficiencies: 'simple, martial', armor_proficiencies: 'light, medium, shield', favored_class_bonus: 'skill', starting_gold: 175,
      based_on: 'own knowledge', features: '[{"name": "Track", "gained_at": 1, "adjustments": {"skills.survival.value[follow tracks]": 1, "specialQuality": {"name": "Track"}}}]',
    }) as any;
    expect(added.notes).toEqual(['Slayer is the favored class now']);
    expect(service.raw().favoredClasses).toEqual(['Slayer']);
    expect(service.raw().classLevels[0].favoredClassBonus).toBe('skill');
  });

  it('refuses to spend more ranks than there are', () => {
    const many = Object.fromEntries(['climb', 'swim', 'ride', 'survival', 'intimidate', 'perception', 'bluff', 'heal', 'fly']
      .map(skill => [skill, 1]));
    expect(setSkillRanks(service, {ranks: JSON.stringify(many)}).error).toContain('too many');
  });

  it('gives a class with no preset the proficiencies of its page, and asks for them', () => {
    service.initializeCharacter(new Character());
    const slayer = {class_name: 'Slayer', hit_die: 10, bab: 'full', good_saves: 'fort,ref', skill_ranks: 6, table_row: '{"bab": 1, "fort": 2, "ref": 2, "will": 0}', features: 'none', starting_gold: 175};
    expect((addClassLevel(service, slayer) as any).problems.join(' ')).toContain('weapon_proficiencies and armor_proficiencies');
    const added = addClassLevel(service, {...slayer, weapon_proficiencies: 'simple weapons, martial weapons', armor_proficiencies: 'light armor, medium armor, shields (except tower shields)'});
    expect(added.done ?? JSON.stringify(added)).toContain('Slayer 1');
    expect(service.applied().proficiencies).toEqual({weapons: ['simple', 'martial'], armor: ['light', 'medium', 'shield']});
  });

  it('accepts the class features as the recipe writes them, and writes their formulas from the tables', () => {
    service.initializeCharacter(new Character());
    // the examples of the recipe, as it gives them to the AI
    const examples = [...CLASS_FEATURE_RECIPE.matchAll(/: (\{"name": "(?:Track|Studied Target)".*?\}\}\})(?=[ .(])/g)].map(m => JSON.parse(m[1]));
    expect(examples.map(e => e.name)).toEqual(['Track', 'Studied Target']);
    const added = addClassLevel(service, {
      class_name: 'Slayer', hit_die: 10, bab: 'full', good_saves: 'fort,ref', skill_ranks: 6, table_row: '{"bab": 1, "fort": 2, "ref": 2, "will": 0}', starting_gold: 175,
      weapon_proficiencies: 'simple, martial', armor_proficiencies: 'light, medium, shield', based_on: 'own knowledge',
      features: JSON.stringify(examples),
    }) as any;
    expect(added.done ?? JSON.stringify(added)).toContain('Track, Studied Target');
    const [track, studied] = service.raw().classLevels[0].features as any[];
    expect(track.adjustments['skills.survival.value[follow tracks]']).toBe('max(1, floor({level.slayer}/2))');
    expect(studied.adjustments.specialAttack.adjustments['melee.*.toHitBonus']).toBe('1+floor({level.slayer}/5)');
    expect(added.byLevel).toContain('Track skills.survival.value[follow tracks]: max(1, floor({level.slayer}/2)) (1st 1, 2nd 1, 3rd 1, 4th 2, 5th 2, 10th 5, 15th 7, 20th 10)');
    const applied: any = service.applied();
    expect(applied.specialAttack.map((e: any) => [e.name, e.active])).toEqual([['Studied Target', false]]);
  });




  it('holds the bab and saves to the class table\'s row, taking the one progression that fits it', () => {
    service.initializeCharacter(new Character());
    const slayer = (row: string, bab = 'threeQuarters') => addClassLevel(service, {class_name: 'Slayer', hit_die: 10, bab, good_saves: 'fort,ref',
      skill_ranks: 6, starting_gold: 175, weapon_proficiencies: 'simple, martial', armor_proficiencies: 'light, medium', features: 'none', table_row: row}) as any;
    // +1 at 1st is only a full bab, will +2 only a good save
    const added = slayer('{"bab": "+1", "fort": 2, "ref": 2, "will": 2}');
    expect(added.notes).toEqual(jasmine.arrayContaining(['bab is "full", not "threeQuarters": the class table gives +1 at level 1', 'will is a good save: the class table gives +2 at level 1']));
    expect(service.raw().classLevels[0]).toEqual(jasmine.objectContaining({babProgression: 'full', goodSaves: ['fort', 'ref', 'will']}));
    service.initializeCharacter(new Character());
    // +0 at 1st is three quarters or half: the rows to the 4th tell which (an oracle went in as half)
    expect(slayer('{"bab": 0, "fort": 2, "ref": 2, "will": 0}', 'half').problems.join(' ')).toContain('rows from its 1st to its 4th level');
    const rows = '[{"bab": 0, "fort": 2, "ref": 2, "will": 0}, {"bab": 1, "fort": 3, "ref": 3, "will": 0}, {"bab": 2, "fort": 3, "ref": 3, "will": 1}, {"bab": 3, "fort": 4, "ref": 4, "will": 1}]';
    expect(slayer(rows, 'half').notes).toContain('bab is "threeQuarters", not "half": the class table gives +0, +1, +2, +3 from level 1');
    expect(service.raw().classLevels[0]).toEqual(jasmine.objectContaining({babProgression: 'threeQuarters', level: 1}));
    service.initializeCharacter(new Character());
    expect(slayer('{"bab": 1, "fort": 1, "ref": 2, "will": 0}', 'full').problems.join(' ')).toContain('read the row again');
  });

  it('tells every problem of a class level in one refusal: what the class is missing and what each feature leaves out', () => {
    service.initializeCharacter(new Character());
    // the first call of a saved log: no proficiencies, no table row, Studied Target with no numbers
    const result = addClassLevel(service, {class_name: 'Slayer', hit_die: 10, bab: 'full', good_saves: 'fort,ref', skill_ranks: 6, starting_gold: 175,
      based_on: 'own knowledge', features: JSON.stringify([{name: 'Studied Target', gained_at: 1,
        description: '+1 bonus on Bluff, Knowledge, Perception, Sense Motive, and Survival checks, and +1 on attack and damage rolls against one studied target.',
        adjustments: {specialAttack: {name: 'Studied Target', description: '+1 vs. studied target'}}}])}) as any;
    const problems = result.problems.join('\n');
    expect(problems).toContain('weapon_proficiencies and armor_proficiencies');
    expect(problems).toContain('table_row');
    expect(problems).toContain('Studied Target shows on the sheet but adjusts nothing');
    // every path its text names, Knowledge included, in that one refusal
    for (const path of ['melee.*.toHitBonus', 'ranged.*.damageBonus', 'skills.bluff.value', 'skills.knowledge.subSkills.*.value', 'skills.sense motive.value', 'skills.survival.value']) {
      expect(problems).toContain(path);
    }
  });

  describe('from a saved log (varis windrunner)', () => {
    const brawler = (unarmed: object) => {
      service.initializeCharacter(new Character());
      return addClassLevel(service, {class_name: 'Brawler', hit_die: 10, bab: 'full', good_saves: 'fort,ref', skill_ranks: 4, starting_gold: 105,
        weapon_proficiencies: 'simple, close weapons', armor_proficiencies: 'light, shield', table_row: '{"bab": 1, "fort": 2, "ref": 2, "will": 0}',
        based_on: 'own knowledge', features: JSON.stringify([{name: 'Unarmed Strike', gained_at: 1, shown_in: 'specialAttack',
          description: 'Treated as armed. Deal nonlethal damage (or lethal with no penalty). Damage: 1d6 (for Medium size).', ...unarmed}])}) as any;
    };

    it('asks an unarmed strike for the attack it makes, and puts it on the sheet', () => {
      expect(brawler({adjustments: {}}).problems.join(' ')).toContain('"melee": [{"name": "Unarmed Strike"');
      expect(brawler({adjustments: {melee: [{name: 'Unarmed Strike', damage: '1d6', toHitAbility: 'str', damageAbility: 'str'}]}}).done).toContain('Unarmed Strike');
      expect((service.applied().melee as any[]).map(a => a.name)).toContain('Unarmed Strike');
    });

    it('takes extra damage dice (sneak attack) as no attack of its own', () => {
      expect(brawler({name: 'Sneak Attack', description: '+1d6 precision damage when flanking', adjustments: {}}).problems ?? []).not.toContain(jasmine.stringContaining('melee'));
    });
  });

  describe('from a saved log (karkrak)', () => {
    const slayer = (features: object[], extra: object = {}) => addClassLevel(service, {class_name: 'Slayer', hit_die: 10, bab: 'full',
      good_saves: 'fort,ref', skill_ranks: 6, starting_gold: 175, weapon_proficiencies: 'simple, martial', armor_proficiencies: 'light, medium',
      table_row: '{"bab": 1, "fort": 2, "ref": 2, "will": 0}', based_on: 'own knowledge', features: JSON.stringify(features), ...extra}) as any;
    const track = (table: object) => ({name: 'Track', gained_at: 1, adjustments: {specialQuality: {name: 'Track',
      description: 'Add 1/2 level (min 1) as a bonus on Survival checks to follow tracks.'}}, grows: {'skills.survival.value[follow tracks]': table}});
    beforeEach(() => service.initializeCharacter(new Character()));

    it('refuses a half-level table that rounds up', () => {
      const up = Object.fromEntries(Array.from({length: 20}, (_, i) => [String(i + 1), Math.ceil((i + 1) / 2)]));
      expect(slayer([track(up)]).problems.join(' ')).toContain('at level 3 that is 1, the table says 2');
      const down = Object.fromEntries(Array.from({length: 20}, (_, i) => [String(i + 1), Math.max(1, Math.floor((i + 1) / 2))]));
      expect(slayer([track(down)]).done).toContain('Track');
    });

    it('holds a feature to the rules its page gave, not only to the description the AI wrote', async () => {
      const page = 'https://aonprd.com/ClassDisplay.aspx?ItemName=Slayer';
      await lookUpRule({name: 'fake', startSession: () => ({}) as any, readPages: async () => ({pages: [], text:
        `FOUND ${page}\n*   **Studied Target:** Move action. Gain +1 bonus on Bluff, Knowledge, Perception, Sense Motive, and Survival checks against them, and +1 bonus on weapon attack and damage rolls.`})},
        {name: 'Slayer', kind: 'class'});
      const studied = {name: 'Studied Target', gained_at: 1, adjustments: {specialAttack: {name: 'Studied Target', description: 'move action for +1 attack/damage and skill bonuses', active: false}},
        grows: Object.fromEntries(['melee.*.toHitBonus', 'melee.*.damageBonus', 'ranged.*.toHitBonus', 'ranged.*.damageBonus', 'skills.bluff.value',
          'skills.perception.value', 'skills.sense motive.value', 'skills.survival.value'].map(path => [path, {1: 1, 5: 2, 10: 3, 15: 4, 20: 5}]))};
      const result = slayer([studied], {based_on: 'looked up', source_url: page});
      expect(result.problems.join(' ')).toContain('knowledge');
      clearLookups();
    });

    it('takes grows only on the paths of the numbers, never the sheet entry', () => {
      const result = slayer([{name: 'Studied Target', gained_at: 1, adjustments: {specialAttack: {name: 'Studied Target', active: false}},
        grows: {'specialAttack.Studied Target.bonus': {1: 1, 5: 2}}}]);
      expect(result.problems.join(' ')).toContain('never the sheet entry');
    });
  });
});
