import {TestBed} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {Feature} from '../interfaces/character.interface';
import {Character} from '../utils/character.class';
import {ClassLevel} from '../utils/classlevel.class';
import {runAiTool} from '../ai/ai-tools';
import {checkCreationStep} from '../ai/character-check';
import {choiceShapeProblems, classSpellcastingOf, grantedCompanions, owedChoices, withChoice} from './feature-choices';

// a class feature that leaves a pick when it is gained (a druid's nature bond): the audit of a human druid made with
// the AI, whose creation never asked for its bond and ended with no companion
describe('feature choices', () => {
  let service: ApplyCharacterService;
  const run = (name: string, args: object) => runAiTool(name, args as {[name: string]: unknown}, {character: service}) as Promise<any>;
  const bond = (): Feature => new Feature({name: 'Test Bond', description: 'a bond', adjustments: {}, choice: {label: 'the bond', options: [
    {name: 'ward', adjustments: {ac: {value: 2, type: 'deflection'}}},
    {name: 'animal companion', companion: {kind: 'animal companion', levelOffset: -3}},
  ]}});

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    const char = new Character();
    char.abilityScores = {str: 10, dex: 10, con: 12, int: 10, wis: 16, cha: 10};
    service.initializeCharacter(JSON.parse(JSON.stringify(char)));
  });

  it('applies the option the level picked, and owes a pick until it has one', () => {
    const feature = bond();
    const level = new ClassLevel({name: 'Tester', level: 1, hitDice: 8, features: [feature]});
    expect(owedChoices({classLevels: [level]}).map(o => o.options)).toEqual([['ward', 'animal companion']]);
    expect(withChoice(feature, level)).toBe(feature);
    level.choices = {'Test Bond': 'Ward'};
    expect(owedChoices({classLevels: [level]})).toEqual([]);
    expect(withChoice(feature, level).adjustments).toEqual({ac: {value: 2, type: 'deflection'}});
    expect(withChoice(feature, level).description).toContain('Chosen: ward.');
    service.update({classLevels: [level]});
    expect(service.applied().ac).toBe(12);
    // an answer that is none of its options owes the pick still
    level.choices = {'Test Bond': 'a hawk'};
    expect(owedChoices({classLevels: [level]})[0].answer).toBe('a hawk');
  });

  it('says the companions its picks give, at the class\'s levels plus the offset', () => {
    const level = new ClassLevel({name: 'Ranger', level: 4, features: [bond()], choices: {'Test Bond': 'animal companion'}});
    expect(grantedCompanions({classLevels: [level]})).toEqual([{kind: 'animal companion', className: 'Ranger', levelOffset: -3, feature: 'Test Bond'}]);
  });

  it('changes how its class casts by the option picked (a druid\'s domain gives domain slots)', () => {
    const feature = new Feature({name: 'Bond', description: '', adjustments: {}, choice: {label: 'the bond', options: [
      {name: 'domain', spellcasting: {domainSlots: true}}, {name: 'other'},
    ]}});
    const level = new ClassLevel({name: 'Druid', level: 1, features: [feature],
      spellcasting: {origin: 'druid', ability: 'wis', type: 'prepared', arcane: false, table: 'druid'}});
    expect(classSpellcastingOf([level])?.domainSlots).toBeUndefined();
    level.choices = {Bond: 'domain'};
    expect(classSpellcastingOf([level])?.domainSlots).toBeTrue();
  });

  it('refuses a choice out of shape', () => {
    const odd = new Feature({name: 'Odd', description: '', adjustments: {}, choice: {label: '', options: [
      {name: 'pet', companion: {kind: 'dragon'}}, {name: 'Pet', spellcasting: {table: 'wizard'} as any},
    ]}});
    expect(choiceShapeProblems(odd).join(' ')).toContain('"label"');
    expect(choiceShapeProblems(odd).join(' ')).toContain('not "dragon"');
    expect(choiceShapeProblems(odd).join(' ')).toContain('names an option twice');
    expect(choiceShapeProblems(odd).join(' ')).toContain('not table');
  });

  it('refuses a library druid\'s level until the player picked its nature bond, and keeps the pick', async () => {
    await run('set_race', {library_id: 'race/human', choices: JSON.stringify({ability: 'wis'})});
    const without = await run('add_class_level', {library_id: 'class/druid', favored_class_bonus: 'hp'});
    expect(without.problems.join(' ')).toContain('Nature Bond leaves the bond to the player (domain or animal companion)');
    expect(service.raw().classLevels || []).toEqual([]);
    const odd = await run('add_class_level', {library_id: 'class/druid', favored_class_bonus: 'hp', feature_choices: JSON.stringify({'Nature Bond': 'a wolf'})});
    expect(odd.problems.join(' ')).toContain('is one of "domain", "animal companion", not "a wolf"');
    const taken = await run('add_class_level', {library_id: 'class/druid', favored_class_bonus: 'hp', feature_choices: JSON.stringify({'Nature Bond': 'animal companion'})});
    expect(taken.done).withContext(JSON.stringify(taken)).toContain('Druid 1');
    expect(service.raw().classLevels[0].choices).toEqual({'Nature Bond': 'animal companion'});
    expect(grantedCompanions(service.raw()).map(c => c.kind)).toEqual(['animal companion']);
    expect(checkCreationStep(service, 'class').errors.join(' ')).not.toContain('Nature Bond');
  });

  it('asks a domain of a druid that picks the domain', async () => {
    await run('set_race', {library_id: 'race/human', choices: JSON.stringify({ability: 'wis'})});
    const noDomain = await run('add_class_level', {library_id: 'class/druid', favored_class_bonus: 'hp', feature_choices: JSON.stringify({'Nature Bond': 'domain'})});
    expect(noDomain.problems.join(' ')).toContain('domains');
    const taken = await run('add_class_level', {library_id: 'class/druid', favored_class_bonus: 'hp', feature_choices: JSON.stringify({'Nature Bond': 'domain'}), domains: 'Air'});
    expect(taken.done).withContext(JSON.stringify(taken)).toContain('Druid 1');
    expect(service.applied().spells['druid'].domainSlots).toBeTrue();
    expect(service.applied().spells['druid'].domains).toEqual(['Air']);
  });

  it('sets the pick of a level made without one, and the class step owes it until then', async () => {
    const feature = bond();
    service.update({classLevels: [new ClassLevel({name: 'Tester', level: 1, hitDice: 8, features: [feature]})]});
    expect(checkCreationStep(service, 'class').errors.join(' ')).toContain('Test Bond leaves the bond to the player: ward or animal companion');
    expect((await run('set_feature_choice', {feature: 'Test Bond', option: 'a hawk'})).error).toContain('"ward", "animal companion"');
    const set = await run('set_feature_choice', {feature: 'test bond', option: 'Ward'});
    expect(set.done).toContain('Tester 1\'s Test Bond: ward');
    expect(service.raw().classLevels[0].choices).toEqual({'Test Bond': 'ward'});
    expect(service.applied().ac).toBe(12);
    expect(checkCreationStep(service, 'class').errors.join(' ')).not.toContain('Test Bond');
  });
});
