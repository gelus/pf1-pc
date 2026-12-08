import {TestBed} from '@angular/core/testing';
import {ApplyCharacterService} from '../apply-character.service';
import {Character} from '../utils/character.class';
import {Feature} from '../interfaces/character.interface';
import {validateAdjustments} from './adjustment-schema';

// a skill checked with another ability in place of its own: the better modifier counts, as a bonus of the difference
describe('ability swaps', () => {
  let service: ApplyCharacterService;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
  });
  const entries = (path: string, origin: string) => (service.adjustmentsMap[path] || []).filter(e => e.origin === origin).map(e => [e.variant, e.value]);
  const treatment = new Feature({name: 'Precise Treatment', adjustments: {
    'skills.heal.value': {value: 1, type: 'trait'}, 'skills.heal.abilities': ['int'],
  }} as any);

  it('adds how much higher the other modifier is, beside a typed bonus of the same feature', () => {
    const char = new Character();
    char.abilityScores.int = 16; char.abilityScores.wis = 12;
    char.traits.push(treatment);
    service.initializeCharacter(char);
    service.applied();
    expect(entries('skills.heal.value', 'Precise Treatment')).toEqual([[undefined, 1], [undefined, 2]]);
  });

  it('adds nothing when its own ability is better', () => {
    const char = new Character();
    char.abilityScores.int = 10; char.abilityScores.wis = 14;
    char.traits.push(treatment);
    service.initializeCharacter(char);
    service.applied();
    expect(entries('skills.heal.value', 'Precise Treatment')).toEqual([[undefined, 1]]);
  });

  it('gives a situation\'s swap as a variant, and takes a family\'s specialty', () => {
    const char = new Character();
    char.abilityScores.str = 18; char.abilityScores.dex = 10; char.abilityScores.wis = 16; char.abilityScores.int = 10;
    char.traits.push(new Feature({name: 'The Flexing Arm', adjustments: {'skills.escape artist.abilities[escaping bonds]': ['str']}} as any));
    char.traits.push(new Feature({name: 'Lotus', adjustments: {'skills.knowledge.subSkills.religion.abilities': ['Wisdom']}} as any));
    service.initializeCharacter(char);
    service.applied();
    expect(entries('skills.escape artist.value', 'The Flexing Arm')).toEqual([['escaping bonds', 4]]);
    expect(entries('skills.knowledge.subSkills.religion.value', 'Lotus')).toEqual([[undefined, 3]]);
  });

  it('reaches every skill a wildcard picks', () => {
    const char = new Character();
    char.abilityScores.wis = 14; char.abilityScores.int = 10;
    char.feats.push(new Feature({name: 'Learned Master', adjustments: {'skills.knowledge.subSkills.*.abilities': ['wis']}} as any));
    service.initializeCharacter(char);
    service.applied();
    expect(entries('skills.knowledge.subSkills.planes.value', 'Learned Master')).toEqual([[undefined, 2]]);
  });

  it('makes initiative, a save, CMB and CMD with another ability, in a situation as a variant', () => {
    const char = new Character();
    char.abilityScores.str = 8; char.abilityScores.dex = 16; char.abilityScores.wis = 10; char.abilityScores.cha = 14;
    char.feats.push(new Feature({name: 'Agile Maneuvers', adjustments: {'abilitiesFor.cmb': ['dex']}} as any));
    char.traits.push(new Feature({name: 'Irrepressible', adjustments: {'abilitiesFor.will[enchantment]': ['cha']}} as any));
    char.traits.push(new Feature({name: 'Clumsy', adjustments: {'abilitiesFor.init': ['str']}} as any));
    service.initializeCharacter(char);
    service.applied();
    expect(entries('cmb', 'Agile Maneuvers')).toEqual([[undefined, 4]]);
    expect(entries('saves.will', 'Irrepressible')).toEqual([['enchantment', 2]]);
    expect(entries('init', 'Clumsy')).toEqual([]);
  });

  it('is a path the validator knows', () => {
    expect(validateAdjustments({'skills.heal.abilities': ['int'], 'skills.*.abilities[escaping bonds]': ['str'],
      'abilitiesFor.cmb': ['dex'], 'abilitiesFor.will[enchantment]': ['cha'], 'melee.@finesse weapons.toHitAbilities': ['dex']})).toEqual([]);
    expect(validateAdjustments({'abilitiesFor.ac': ['wis']}).length).toBe(1);
  });
});
