import {TestBed} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {Character} from '../utils/character.class';
import {Feature} from '../interfaces/character.interface';
import {Item} from '../utils/item.class';
import {ClassLevel} from '../utils/classlevel.class';
import {runAiTool} from './ai-tools';
import {setCharacterDetails} from './creation';
import {CreationConversation, completeCreationStep, creationGate, getCreationStep} from './creation-script';
import {setSkillRanks} from './level-up';
import {pageFactProblems} from './page-facts';
import {destinationOf} from './library-tools';
import {alignmentSaid} from '../rules/alignments';
import {levelUpAvailable} from '../rules/experience';
import {checkCreationStep} from './character-check';
import {creationState} from '../creation/creation-steps';

// what a test run of three AI creations (a druid and its wolf, a fighter archer, a dwarf oracle) found, each fixed by
// its mechanism: the gate that took a companion's name for the character's details, a concept's name lost with its
// gold, a wolf made of the library's Human, skill ranks the player never named, arrows counted by the bundle, ...
describe('a creation test run (2026-12-02)', () => {
  let service: ApplyCharacterService;
  let conversation: CreationConversation;
  const run = (name: string, args: object) => runAiTool(name, args as {[name: string]: unknown}, {character: service}) as Promise<any>;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    service.initializeCharacter(JSON.parse(JSON.stringify(new Character())));
    conversation = {playerTurns: 1};
  });

  it('reads the alignment a player said, by its two words or its code, never a bare "neutral"', () => {
    expect(alignmentSaid(['A grim fighter, lawful neutral'])).toBe('LN');
    expect(alignmentSaid(['she is NG', 'actually chaotic good'])).toBe('CG');
    expect(alignmentSaid(['true neutral'])).toBe('N');
    expect(alignmentSaid(['a neutral stance', 'ng'])).toBeUndefined();
  });

  it('holds the details to the alignment the player said: the default N is no answer', () => {
    conversation.playerMessages = ['Kestrel Vane, a lawful neutral archer'];
    service.update({name: 'Kestrel Vane', creation: {step: 'details', decisions: {}}});
    const done = completeCreationStep(service, conversation, {step: 'details', decisions: 'Kestrel'});
    expect(done.error).toContain('the alignment is LN, the sheet has N');
    service.update({alignment: 'LN'});
    expect(completeCreationStep(service, conversation, {step: 'details', decisions: 'Kestrel'}).error ?? '').not.toContain('alignment');
  });

  it('sets the rest of the details when the starting gold comes before the first class level', () => {
    const set = setCharacterDetails(service, {name: 'Wren Ashgrove', alignment: 'NG', starting_gold: 120});
    expect(set.done).toContain('named Wren Ashgrove');
    expect(set['note']).toContain('starting_gold was left out');
    expect(service.raw().name).toBe('Wren Ashgrove');
    expect(service.raw().alignment).toBe('NG');
  });

  it('takes a companion\'s name as the answer to the companions step, not the character\'s details', () => {
    service.update({creation: {step: 'companions', decisions: {}}});
    conversation.playerMessages = ['The wolf is named Ember'];
    conversation.asked = {step: 'companions', turn: 0};
    expect(creationGate(service.raw().creation, 'create_companion', conversation, {kind: 'animal companion', name: 'Ember'})).toBeUndefined();
  });

  it('counts a quote of the player\'s latest message for a step its answers have no shape of', () => {
    // the AI had finished the higher levels and asked for gear, the app still at the higher levels
    service.update({creation: {step: 'equipment', decisions: {}}});
    conversation.playerMessages = ['longbow, 40 arrows, a longsword and scale mail'];
    conversation.asked = {step: 'levels', turn: 0};
    expect(creationGate(service.raw().creation, 'take_item', conversation, {library_id: 'item/weapon/longbow', player_answer: 'longbow, 40 arrows'})).toBeUndefined();
  });

  it('reads "favored class options" as no request for suggestions', () => {
    service.update({creation: {step: 'class', decisions: {}}});
    conversation.playerMessages = ['I\'ll take the race\'s favored class options one, the CMD one'];
    getCreationStep(service, conversation);
    expect(creationGate(service.raw().creation, 'look_up_rules', conversation, {}) ?? '').not.toContain('suggest');
  });

  it('holds skill ranks to the skills the player named, and tells the ranks other skills keep', () => {
    service.update({classLevels: [new ClassLevel({name: 'Fighter', level: 1, hitDice: 10, skillRanks: 2, classSkills: ['climb', 'ride']})],
      creation: {step: 'skills', decisions: {}}});
    conversation.playerMessages = ['Perception and Climb please'];
    conversation.asked = {step: 'skills', turn: 0};
    const held = creationGate(service.raw().creation, 'set_skill_ranks', conversation, {ranks: '{"climb": 1, "ride": 1}'}, service);
    expect(held).toContain('never named ride');
    expect(creationGate(service.raw().creation, 'set_skill_ranks', conversation, {ranks: '{"climb": 1, "perception": 1}'}, service)).toBeUndefined();
    // ride's ranks from before stay: the refusal says so
    service.update({creation: undefined, skills: {...service.raw().skills, ride: {...service.raw().skills['ride'], ranks: 1}}});
    expect(setSkillRanks(service, {ranks: '{"climb": 1, "perception": 1}'}).error).toContain('ride 1');
  });

  it('refuses a companion\'s creature made of a people\'s race, and a library race under another name', async () => {
    service.update({master: {masterId: 'm', kind: 'animal companion'}});
    expect((await run('set_race', {library_id: 'race/human', name: 'Wolf'})).error).toContain('is a companion');
    service.update({master: undefined});
    expect((await run('set_race', {library_id: 'race/human', name: 'Wolf'})).error).toContain('is the Human, not Wolf');
  });

  it('counts a bundle\'s order in bundles: two of Arrows (20) are 40 arrows for 2 gp', async () => {
    const taken = await run('take_item', {library_id: 'item/weapon/arrows-20', quantity: 2});
    const arrows = service.raw().inventory.find(i => i.name === 'Arrows')!;
    expect(arrows.quantity).toBe(40);
    expect(taken.pay?.gp ?? taken.price).toBe(2);
  });

  it('takes what the library has from it: a hand-written scale mail and a made-up trait are refused', async () => {
    expect((await run('create_item', {name: 'Scale mail', type: 'armor', armor_category: 'medium', cost_gp: 50, based_on: 'own knowledge'})).error)
      .toContain('take_item "item/armor/scale-mail"');
    service.update({creation: {step: 'traits', decisions: {}}});
    expect((await run('create_feature', {list: 'traits', name: 'Temple Foundling', based_on: 'own knowledge', description: 'raised in a temple',
      description_only: 'no path: flavor'})).error).toContain('is in no library entry');
  });

  it('puts an item in a container named without its grade', () => {
    const pack = Object.assign(new Item(), {id: 'pack', name: 'Backpack (common)', container: {capacity: 60}});
    service.update({inventory: [pack]});
    expect(destinationOf(service, 'Backpack')).toEqual({into: 'pack'});
  });

  it('holds a class whose page casts to its spellcasting', () => {
    const facts = {'spellcasting': 'divine, spontaneous, Charisma'};
    expect(pageFactProblems(facts, {casts: false}).join(' ')).toContain('spellcasting');
    expect(pageFactProblems(facts, {casts: true})).toEqual([]);
    expect(pageFactProblems({'spellcasting': 'divine, prepared, Wisdom, from 4th level'}, {casts: false})).toEqual([]);
  });

  it('gives a sense set at a range its longest range, never the sum of two', () => {
    service.update({race: {...service.raw().race, features: [new Feature({name: 'Darkvision', adjustments: {'senses.darkvision': 60}})]},
      feats: [new Feature({name: 'Curse', adjustments: {'senses.darkvision': {value: 60, mode: 'set'}}})]});
    expect(service.applied().senses['darkvision']).toBe(60);
  });

  it('lifts its armor\'s max Dex with armor training, never the load\'s', () => {
    const armor = Object.assign(new Item(), {id: 'a', name: 'Chain shirt', type: 'armor', equipped: true, weight: 0,
      features: [new Feature({name: 'Chain shirt', adjustments: {maxDexBonus: {value: 4, mode: 'min'}}})]});
    const rock = Object.assign(new Item(), {id: 'r', name: 'Rock', weight: 60});
    service.update({inventory: [armor, rock], feats: [new Feature({name: 'Armor Training', adjustments: {maxDexBonus: {value: 1, mode: 'raise'}}})]});
    expect(service.applied().load).toBe('medium');
    expect(service.applied().maxDexBonus).toBe(3);
  });

  it('holds a half-elf to the two favored classes Multitalented gives, a sub-step of the class step', async () => {
    service.update({abilityScores: {str: 10, dex: 14, con: 14, int: 10, wis: 16, cha: 8}});
    await run('set_race', {library_id: 'race/half-elf', choices: '{"ability": "wis", "skill-focus": "perception"}'});
    expect(service.applied().favoredClassCount).toBe(2);
    service.update({creation: {step: 'class', decisions: {}}});
    await run('add_class_level', {library_id: 'class/druid', feature_choices: '{"Nature Bond": "animal companion"}', favored_class_bonus: 'hp'});
    expect(checkCreationStep(service, 'class').errors.join(' ')).toContain('2 favored classes and 1 picked');
    const sub = creationState(service).steps.find(s => s.id === 'class')!.substeps.find(s => s.id === 'favored-classes')!;
    expect(sub.done).toBeFalse();
    expect(sub.pick).toEqual({kind: 'favoredClass', picked: ['Druid']});
    setCharacterDetails(service, {favored_classes: 'Druid, Ranger'});
    expect(checkCreationStep(service, 'class').errors.join(' ')).not.toContain('favored classes');
  });

  it('offers the alternate favored class bonus of the class the concept named, before the class is taken', () => {
    service.update({race: {...service.raw().race, name: 'Human', favoredClassOptions: [
      {id: 'f', class: 'Fighter', description: '+1 CMD against two maneuvers', adjustments: {}},
      {id: 'w', class: 'Wizard', description: 'one more spell', adjustments: {}}]} as any});
    conversation.playerMessages = ['a human fighter archer'];
    service.update({creation: {step: 'class', decisions: {concept: 'Kestrel, a human fighter archer'}}});
    const offered: string[] = (getCreationStep(service, conversation) as any).favoredClassBonusChoices;
    expect(offered).toEqual(['+1 hit point', '+1 skill rank', 'Fighter: +1 CMD against two maneuvers (other, favored_class_option)']);
  });

  it('counts no library answer against the turn\'s page lookups, and finds a kit in one library search', async () => {
    const names = ['Longsword', 'Backpack', 'Bedroll', 'Waterskin', 'Trail rations', 'Chain shirt', 'Longbow'];
    for (const name of names) expect((await run('look_up_rules', {name, kind: 'item'})).error ?? '').not.toContain('lookups this turn');
    const found = await run('search_library', {names: 'longsword, chain shirt, backpack', kind: 'item'});
    expect(found.results.length).toBe(3);
    expect(found.results[1].found.map((r: any) => r.id)).toContain('item/armor/chain-shirt');
  });

  it('lets a rolled starting gold replace the class\'s average while nothing is bought', async () => {
    service.update({creation: {step: 'class', decisions: {}}});
    const added = await run('add_class_level', {library_id: 'class/fighter', favored_class_bonus: 'hp', starting_gold: 150});
    expect(added.startingGold).toContain('175 gp (the class\'s, not the 150 gp given');
    setCharacterDetails(service, {starting_gold: 150});
    expect(service.raw().classLevels[0].startingWealth).toBe(150);
  });

  it('offers no level up to a character with no class level yet', () => {
    expect(levelUpAvailable({classLevels: [], experience: 5000, advancementTrack: 'medium'})).toBeFalse();
  });
});
