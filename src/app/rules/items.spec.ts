import {TestBed} from '@angular/core/testing';
import {ApplyCharacterService} from '../apply-character.service';
import {Feature} from '../interfaces/character.interface';
import {MeleeAttack, RangeAttack} from '../utils/attack.class';
import {Character} from '../utils/character.class';
import {Armor, Item, Weapon} from '../utils/item.class';
import {attacksRule} from './attacks';
import {handsFor} from '../utils/equipment.util';

// what an item is to the engine beyond its features: the enhancement of armor, its own attacks (@this), the size it
// is made for
describe('items', () => {
  let service: ApplyCharacterService;

  const apply = (char: Character): Character => {
    service.ruleModules = [attacksRule];
    service.initializeCharacter(char);
    return service.applied();
  };

  const longsword = (fields: Partial<Item> = {}, attack: Partial<MeleeAttack> = {}): Weapon => Object.assign(new Weapon(), {
    name: 'Longsword', equipped: true, hands: 1,
    features: [new Feature({name: 'Longsword', adjustments: {melee: [Object.assign(new MeleeAttack(), {
      name: 'Longsword', damage: '1d8', sizedFor: 'Medium', toHitAbility: 'str', damageAbility: 'str', weapon: 'longsword', ...attack,
    })]}})],
  }, fields);

  const chainShirt = (enhancement = 0): Armor => Object.assign(new Armor(), {
    name: 'Chain Shirt', equipped: true, armorCategory: 'light',
    features: [new Feature({name: 'Chain Shirt', adjustments: {
      ac: {value: 4, type: 'armor'}, maxDexBonus: {value: 4, mode: 'min'}, armorCheckPenalty: -2,
      ...(enhancement ? {armorEnhancement: {value: enhancement, type: 'enhancement'}} : {}),
    }})],
  });

  const character = (inventory: Item[], size = 4): Character => {
    const char = new Character();
    char.bab = 1;
    char.size = size;
    char.inventory = inventory;
    return char;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
  });

  it('adds armor\'s enhancement to its armor bonus, as one bonus that a spell\'s enhancement replaces and bracers beat whole', () => {
    expect(apply(character([chainShirt(1)])).ac).toBe(15);
    expect(apply(character([chainShirt(1)])).touchAc).toBe(10);
    // magic vestment +3 on a +1 shirt: +3 counts, not +4
    const vested = character([chainShirt(1)]);
    vested.conditions.push(new Feature({name: 'Magic Vestment', adjustments: {armorEnhancement: {value: 3, type: 'enhancement'}}}));
    expect(apply(vested).ac).toBe(17);
    // bracers of armor +6 beat the +1 shirt's armor +5 whole, not its +4 alone
    const bracers = Object.assign(new Item(), {name: 'Bracers of Armor +6', slot: 'wrists', equipped: true,
      features: [new Feature({name: 'Bracers of Armor +6', adjustments: {ac: {value: 6, type: 'armor'}}})]});
    expect(apply(character([chainShirt(1), bracers])).ac).toBe(16);
    // an enhancement with no armor on enhances nothing
    const bare = character([]);
    bare.conditions.push(new Feature({name: 'Magic Vestment', adjustments: {armorEnhancement: {value: 3, type: 'enhancement'}}}));
    expect(apply(bare).ac).toBe(10);
  });

  it('gives what an item\'s feature writes with @this to that item\'s attacks alone, melee and ranged both', () => {
    const dagger = Object.assign(new Weapon(), {name: 'Flaming Dagger', equipped: true, features: [new Feature({name: 'Flaming Dagger', adjustments: {
      melee: [Object.assign(new MeleeAttack(), {name: 'Flaming Dagger', damage: '1d4', sizedFor: 'Medium', light: true})],
      ranged: [Object.assign(new RangeAttack(), {name: 'Flaming Dagger', damage: '1d4', sizedFor: 'Medium', thrown: true, range: 10})],
      'melee.@this.damageDice': '1d6 fire',
      'melee.@this.toHitBonus': 1,
    }})]});
    const applied = apply(character([dagger, longsword({equipped: false}, {})]));
    const melee = applied.melee.find(a => a.name === 'Flaming Dagger')!;
    expect(melee.result!.damage.expression).toContain('1d6 fire');
    expect(applied.ranged[0].result!.damage.expression).toContain('1d6 fire');
    expect(melee.result!.toHit.total).toBe(2);
    const withSword = apply(character([dagger, longsword()]));
    const sword = withSword.melee.find(a => a.name === 'Longsword')!;
    expect(sword.result!.damage.expression).not.toContain('fire');
    expect(sword.result!.toHit.total).toBe(1);
  });

  it('wields a weapon made for its own size with that size\'s dice, and one made for another at -2 a size, a step harder', () => {
    // a halfling's longsword made for it: a Small longsword's dice
    const own = apply(character([longsword()], 3)).melee[0];
    expect(own.result!.damage.dice).toBe('1d6');
    // (the size rule is not loaded: no size modifier)
    expect(own.result!.toHit.total).toBe(1);
    // a Medium longsword in a halfling's hands: its own dice, -2, held in two hands
    const big = longsword({sizedFor: 'Medium'});
    const applied = apply(character([big], 3)).melee[0];
    expect(applied.result!.damage.dice).toBe('1d8');
    expect(applied.result!.toHit.total).toBe(-1);
    expect(applied.hand).toBe('two-handed');
    expect(handsFor(big, 3)).toBe(2);
    expect(handsFor(big, 4)).toBe(1);
    // a Large longsword for a Medium human: 1d8 grown to 2d6, -2, two-handed
    const large = apply(character([longsword({sizedFor: 'Large'})])).melee[0];
    expect(large.result!.damage.dice).toBe('2d6');
    expect(large.hand).toBe('two-handed');
    // a Medium greatsword is too large for a halfling to wield at all
    const greatsword = Object.assign(longsword({sizedFor: 'Medium', hands: 2}, {name: 'Greatsword', damage: '2d6', hand: 'two-handed'}), {name: 'Greatsword'});
    expect(apply(character([greatsword], 3)).melee[0].result!.notes.join(' ')).toContain('too large');
  });

  it('forgets the size every old weapon was saved with, which never meant the size it is made for', () => {
    const old = longsword() as Item & {size?: string};
    old.size = 'Medium';
    const applied = apply(character([old], 3));
    expect(service.raw().inventory[0].sizedFor).toBeUndefined();
    expect('size' in service.raw().inventory[0]).toBeFalse();
    expect(applied.melee[0].result!.damage.dice).toBe('1d6');
  });
});
