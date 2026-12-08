import {TestBed} from '@angular/core/testing';
import {ApplyCharacterService} from '../apply-character.service';
import {Character} from '../utils/character.class';
import {ClassLevel} from '../utils/classlevel.class';
import {Attack} from '../utils/attack.class';
import {Feature} from '../interfaces/character.interface';
import {pickProblemsOf} from './picks';

// a class feature picked for again as the class levels: weapon training's groups, favored enemy's creatures
describe('picks of a class feature', () => {
  let service: ApplyCharacterService;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
  });
  const levels = (name: string, count: number, first: Feature, picks: {[level: number]: ClassLevel['picks']}) =>
    Array.from({length: count}, (_, i) => new ClassLevel({name, level: i + 1, features: i === 0 ? [first] : [], ...(picks[i + 1] ? {picks: picks[i + 1]} : {})}));

  const training = new Feature({name: 'Weapon Training', adjustments: {
    'melee.@{pick}.toHitBonus': '{pick.amount}', 'melee.@{pick}.damageBonus': '{pick.amount}', 'cmb[{pick}]': '{pick.amount}',
  }, picks: {at: [5, 9, 13, 17], first: 1, by: 1, more: 'all', label: 'a weapon group'}} as any);

  it('gives every earlier weapon group one more with each new one', () => {
    const char = new Character();
    char.classLevels = levels('Fighter', 9, training, {5: {'Weapon Training': {pick: 'heavy blades'}}, 9: {'Weapon Training': {pick: 'bows'}}});
    char.feats.push(new Feature({name: 'Weapons', adjustments: {melee: [Object.assign(new Attack(), {name: 'Longsword', weapon: 'longsword', groups: ['heavy blades'], damage: '1d8'})]}}));
    service.initializeCharacter(char);
    const sword = service.applied().melee[0] as any;
    expect(sword.result.toHit.parts.find((p: any) => p.origin === 'Weapon Training')?.value).toBe(2);
    expect(service.adjustmentsMap['cmb'].filter(e => e.origin === 'Weapon Training').map(e => [e.variant, e.value])).toEqual([['heavy blades', 2], ['bows', 1]]);
    expect(pickProblemsOf(char)).toEqual([]);
  });

  it('raises the favored enemy a later level names, and tells a level owed its pick', () => {
    const enemy = new Feature({name: 'Favored Enemy', adjustments: {'attackRollBonus[{pick}]': '{pick.amount}', 'skills.survival.value[{pick}]': '{pick.amount}'},
      picks: {at: [1, 5, 10, 15, 20], first: 2, by: 2, more: 'one', label: 'a creature type'}} as any);
    const char = new Character();
    char.classLevels = levels('Ranger', 10, enemy, {1: {'Favored Enemy': {pick: 'undead'}}, 5: {'Favored Enemy': {pick: 'humanoid (orc)', raise: 'undead'}}});
    service.initializeCharacter(char);
    service.applied();
    expect(service.adjustmentsMap['attackRollBonus'].filter(e => e.origin === 'Favored Enemy').map(e => [e.variant, e.value])).toEqual([['undead', 4], ['humanoid (orc)', 2]]);
    expect(pickProblemsOf(char)).toEqual(['Ranger 10 gives a pick of Favored Enemy (a creature type) it has not made (add_class_level picks, or the class level form)']);
  });

  const terrain = new Feature({name: 'Favored Terrain', adjustments: {'init[{pick}]': '{pick.amount}'},
    picks: {at: [3, 8, 13, 18], first: 2, by: 2, more: 'one', label: 'a terrain'}} as any);

  it('writes a feat once for every pick of another feature (any of its favored terrains)', () => {
    const char = new Character();
    char.classLevels = levels('Ranger', 8, new Feature({name: 'Track', adjustments: {}}), {3: {'Favored Terrain': {pick: 'forest'}}, 8: {'Favored Terrain': {pick: 'desert', raise: 'forest'}}});
    char.classLevels[2].features = [terrain];
    char.feats.push(new Feature({name: 'Natural Pathseeker', adjustments: {'skills.climb.value[{pick:Favored Terrain}]': 'floor({pick.amount} / 2)'}}));
    service.initializeCharacter(char);
    service.applied();
    expect(service.adjustmentsMap['skills.climb.value'].filter(e => e.origin === 'Natural Pathseeker').map(e => [e.variant, e.value])).toEqual([['forest', 'floor(4 / 2)'], ['desert', 'floor(2 / 2)']]);
  });

  it('lets a raise go to another feature that takes it in place of a pick\'s', () => {
    const char = new Character();
    char.classLevels = levels('Ranger', 8, new Feature({name: 'Track', adjustments: {}}), {3: {'Favored Terrain': {pick: 'forest'}}, 8: {'Favored Terrain': {pick: 'desert', raise: 'Born to the Fire'}}});
    char.classLevels[2].features = [terrain, new Feature({name: 'Born to the Fire', adjustments: {'saves.fort[heat]': '2 + 2 * {raises:Favored Terrain}'}})];
    service.initializeCharacter(char);
    expect(service.applied().saves.fort).toBeDefined();
    expect(service.adjustmentsMap['saves.fort'].find(e => e.origin === 'Born to the Fire')?.value).toBe('2 + 2 * 1');
    expect(service.adjustmentsMap['init'].filter(e => e.origin === 'Favored Terrain').map(e => e.value)).toEqual([2, 2]);
    expect(pickProblemsOf(char)).toEqual([]);
  });

  it('writes a pick into a skill\'s path, a skill of a family as its subSkills (a phantom thief\'s skills)', () => {
    const education = new Feature({name: 'Refined Education', adjustments: {'skills.{pick}.value': 'floor({level.rogue} / 2)'},
      picks: {at: [1, 3], first: 0, by: 0, more: 'all', label: 'a rogue class skill'}} as any);
    const char = new Character();
    char.classLevels = levels('Rogue', 4, education, {1: {'Refined Education': {pick: 'Stealth'}}, 3: {'Refined Education': {pick: 'Knowledge (arcana)'}}});
    service.initializeCharacter(char);
    service.applied();
    expect(service.adjustmentsMap['skills.stealth.value']?.find(e => e.origin === 'Refined Education')?.value).toBe('floor({level.rogue} / 2)');
    expect(service.adjustmentsMap['skills.knowledge.subSkills.arcana.value']?.find(e => e.origin === 'Refined Education')?.value).toBe('floor({level.rogue} / 2)');
  });

  it('counts the picks of a feature, a pick of "none" answering its level with nothing (a vested power for a bonus feat)', () => {
    const vested = new Feature({name: 'Vested Power (Ex or Sp)', adjustments: {bonusFeats: '-{picks:Vested Power}'},
      picks: {at: [2, 6], first: 0, by: 0, more: 'all', label: 'a vested power, or "none"'}} as any);
    const char = new Character();
    char.classLevels = levels('Monk', 6, vested, {2: {'Vested Power (Ex or Sp)': {pick: 'Commanding Presence'}}, 6: {'Vested Power (Ex or Sp)': {pick: 'none'}}});
    service.initializeCharacter(char);
    service.applied();
    expect(service.adjustmentsMap['bonusFeats']?.find(e => e.origin === 'Vested Power (Ex or Sp)')?.value).toBe('-1');
    expect(pickProblemsOf(char)).toEqual([]);
  });
});
