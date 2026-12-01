import {statTotal} from '../stat-display/stat-total';
import {resolveStat} from '../ai/character-reader';
import {TestBed} from '@angular/core/testing';

import {ApplyCharacterService} from '../apply-character.service';
import {defaultLibrary} from '../ai/library-tools';
import {Character} from '../utils/character.class';
import {LibraryEntry} from './library-entry';
import {ItemEntry, composeItem, spellItem} from './library-items';
import {takeItem, takeSpellItem} from './library-actions';

// items put together from their parts, priced by the rules of magic items, and potions, scrolls and wands made from
// the library's spells at the levels the Core Rulebook's tables price them
describe('library items', () => {
  let service: ApplyCharacterService;
  const entries = new Map<string, LibraryEntry>();
  const lookup = (id: string) => entries.get(id) as ItemEntry | undefined;
  const spell = async (id: string) => (await defaultLibrary.get(id)) as Parameters<typeof spellItem>[1];

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ApplyCharacterService);
    service.initializeCharacter(new Character());
    for (const id of ['item/weapon/longsword', 'item/weapon-ability/flaming', 'item/material/mithral', 'item/armor/chain-shirt', 'item/wondrous/cloak-of-resistance']) {
      entries.set(id, (await defaultLibrary.get(id))!);
    }
  });

  it('refuses a magic weapon the rules don\'t allow, every problem at once', () => {
    expect(composeItem({base: 'item/weapon/longsword', abilities: ['item/weapon-ability/flaming']}, lookup).problems.join(' ')).toContain('at least +1 first');
    expect(composeItem({base: 'item/weapon/longsword', enhancement: 6}, lookup).problems.join(' ')).toContain('+1 to +5');
    expect(composeItem({base: 'item/armor/chain-shirt', abilities: ['item/weapon-ability/flaming'], enhancement: 1}, lookup).problems.join(' ')).toContain('not on this');
    expect(composeItem({base: 'item/weapon-ability/flaming'}, lookup).problems.join(' ')).toContain('a part of another item');
    expect(composeItem({base: 'item/wondrous/cloak-of-resistance'}, lookup).problems.join(' ')).toContain('pick its grade');
    expect(composeItem({base: 'item/wondrous/cloak-of-resistance', grade: '1', enhancement: 1}, lookup).problems.join(' ')).toContain('no weapon, armor or shield');
  });

  it('prices a potion, scroll or wand at the least level and caster level the tables give, its costly component added', async () => {
    const clw = await spell('spell/cure-light-wounds');
    expect(spellItem({spell: 'spell/cure-light-wounds', kind: 'potion'}, clw).price).toBe(50);
    expect(spellItem({spell: 'spell/cure-light-wounds', kind: 'wand'}, clw).price).toBe(750);
    expect(spellItem({spell: 'spell/cure-light-wounds', kind: 'wand', casterLevel: 5}, clw).price).toBe(3750);
    expect(spellItem({spell: 'spell/cure-light-wounds', kind: 'wand'}, clw).item!.casts!.charges!.total).toBe(50);
    expect(spellItem({spell: 'spell/fireball', kind: 'scroll'}, await spell('spell/fireball')).price).toBe(375);
    const stoneskin = await spell('spell/stoneskin');
    expect(spellItem({spell: 'spell/stoneskin', kind: 'scroll'}, stoneskin).price).toBe(950);
    expect(spellItem({spell: 'spell/stoneskin', kind: 'wand'}, stoneskin).price).toBe(21000 + 50 * 250);
    expect(spellItem({spell: 'spell/stoneskin', kind: 'potion'}, stoneskin).problems.join(' ')).toContain('3 at most');
    expect(spellItem({spell: 'spell/fireball', kind: 'scroll', casterLevel: 3}, await spell('spell/fireball')).problems.join(' ')).toContain('at least');
  });

  it('takes a magic weapon and a wand onto the character, each one undo step', async () => {
    const result = await takeItem(service, defaultLibrary, {base: 'item/weapon/longsword', enhancement: 1, abilities: ['item/weapon-ability/flaming'], equip: true});
    expect(result.error).withContext(JSON.stringify(result)).toBeUndefined();
    const sword = service.raw().inventory[0];
    expect(sword.name).toBe('+1 flaming longsword');
    expect(sword.libraryId).toBe('item/weapon/longsword');
    expect(sword.parts).toEqual({base: 'item/weapon/longsword', enhancement: 1, abilities: ['item/weapon-ability/flaming']});
    expect(sword.cost.gp).toBe(8315);
    expect(service.applied().melee[0].result!.damage.expression).toContain('1d6 fire');
    const wand = await takeSpellItem(service, defaultLibrary, {spell: 'spell/cure-light-wounds', kind: 'wand'});
    expect(wand.error).toBeUndefined();
    expect(service.raw().inventory.map(i => i.name)).toEqual(['+1 flaming longsword', 'Wand of Cure Light Wounds']);
    const refused = await takeItem(service, defaultLibrary, {base: 'item/weapon/longsword', enhancement: 9});
    expect(refused.error).toContain('nothing was added');
    expect(service.raw().inventory.length).toBe(2);
  });

  // entries of the shapes phase 2 authors, made here
  const entry = (id: string, data: object, extra: object = {}): ItemEntry => ({id, kind: 'item', name: id.split('/').pop()!.replace(/-/g, ' '),
    source: {book: 'core-rulebook'}, schemaVersion: 1, text: '', data, ...extra} as unknown as ItemEntry);
  const more = (list: ItemEntry[]) => (id: string) => list.find(e => e.id === id) ?? lookup(id);

  it('prices a special ability by its grade, and holds it to the weapons or armor it goes on', () => {
    const fortification = entry('item/armor-ability/fortification', {category: 'armor-ability', ability: {appliesTo: ['armor', 'shield'], features: [],
      grades: {light: {bonus: 1}, moderate: {bonus: 3}, heavy: {bonus: 5}}, gradeChoice: 'fortification'}},
      {choices: [{id: 'fortification', kind: 'text', label: 'its grade', options: ['light', 'moderate', 'heavy']}]});
    const smashing = entry('item/weapon-ability/smashing', {category: 'weapon-ability', ability: {appliesTo: ['melee'], bonus: 1, features: [], only: {damageTypes: ['B']}}});
    const at = more([fortification, smashing]);
    expect(composeItem({base: 'item/armor/chain-shirt', enhancement: 1, abilities: [fortification.id]}, at).problems.join(' ')).toContain('pick its grade');
    expect(composeItem({base: 'item/armor/chain-shirt', enhancement: 1, abilities: [fortification.id], picks: {fortification: 'moderate'}}, at).price)
      .toBe(100 + 150 + 1000 * 16);
    expect(composeItem({base: 'item/weapon/longsword', enhancement: 1, abilities: [smashing.id]}, at).problems.join(' ')).toContain('goes only on B weapons');
  });

  it('gives each end of a double weapon its own special abilities', async () => {
    entries.set('item/weapon/quarterstaff', (await defaultLibrary.get('item/weapon/quarterstaff'))!);
    const built = composeItem({base: 'item/weapon/quarterstaff', enhancement: 1, second: {enhancement: 1, abilities: ['item/weapon-ability/flaming']}}, lookup);
    expect(built.problems).toEqual([]);
    expect(built.price).toBe(600 + 2000 + 8000);
    service.update({inventory: [Object.assign(built.item!, {equipped: true})]});
    const [one, other] = service.applied().melee;
    expect(one.result!.damage.expression).not.toContain('fire');
    expect(other.result!.damage.expression).toContain('1d6 fire');
  });

  it('puts add-ons on armor and a bash on a shield, prices darkwood on top of masterwork, and makes a staff of its spells', async () => {
    const bash = entry('item/weapon/heavy-shield', {category: 'weapon', addOn: {to: ['shield'], price: 0}, weapon: {proficiency: 'martial', use: 'one-handed', damage: '1d4', critical: 'x2', damageType: 'B', groups: ['close'], special: []}});
    const spikes = entry('item/weapon/armor-spikes', {category: 'weapon', addOn: {to: ['armor'], price: 50, weight: 10}, weapon: {proficiency: 'martial', use: 'light', damage: '1d6', critical: 'x2', damageType: 'P', groups: ['close'], special: []}});
    const shield = entry('item/shield/heavy-wooden-shield', {category: 'shield', price: 7, weight: 10, shield: {category: 'heavy', bonus: 2, acp: -2, asf: 15, bash: bash.id}});
    const darkwood = entry('item/material/darkwood', {category: 'material', material: {appliesTo: ['shield', 'weapon'], price: {perPound: 10}, weight: 0.5, acp: 2, masterwork: 'added'}});
    const staff = entry('item/staff/staff-of-fire', {category: 'staff', price: 18950, weight: 5, casterLevel: 8, slot: 'held',
      casts: {kind: 'staff', charges: 10, spells: [{spell: 'spell/fireball', level: 3, charges: 1}]}});
    const fireball = (await defaultLibrary.get('spell/fireball'))! as unknown as ItemEntry;
    const at = more([bash, spikes, shield, darkwood, staff, fireball]);
    expect(composeItem({base: bash.id}, at).problems.join(' ')).toContain('part of shield');
    const shirt = composeItem({base: 'item/armor/chain-shirt', extras: [spikes.id]}, at);
    expect(shirt.price).toBe(150);
    expect(shirt.item!.weight).toBe(35);
    const plain = composeItem({base: shield.id}, at).item!;
    expect(plain.features.some(f => JSON.stringify(f.adjustments).includes('1d4'))).toBeTrue();
    const dark = composeItem({base: shield.id, material: darkwood.id}, at);
    expect(dark.price).toBe(7 + 150 + 100);
    expect(dark.item!.name).toBe('Darkwood heavy wooden shield');
    const made = composeItem({base: staff.id}, at).item!;
    expect(made.casts!.charges!.total).toBe(10);
    expect(made.casts!.spells[0].spell.name).toBe('Fireball');
    expect(made.casts!.spells[0].casterLevel).toBe(8);
  });

  it('takes what a specific item\'s page fixes of its parts: their picks, its other end, its rating, its add-ons, its grade\'s parts', async () => {
    const at = async (id: string) => (await defaultLibrary.get(id)) as ItemEntry | undefined;
    const library = new Map<string, ItemEntry | undefined>();
    const ids = ['item/specific-weapon/dragoncatch-guisarme', 'item/weapon/guisarme', 'item/weapon-ability/bane', 'item/specific-weapon/quarterstaff-of-vaulting',
      'item/weapon/quarterstaff', 'item/material/darkwood', 'item/specific-weapon/oathbow', 'item/weapon/composite-longbow', 'item/specific-weapon/mace-of-smiting',
      'item/weapon/heavy-mace', 'item/material/adamantine', 'item/specific-armor/backbreaker-mail', 'item/armor/splint-mail', 'item/weapon/spiked-armor'];
    for (const id of ids) library.set(id, await at(id));
    const find = (id: string) => library.get(id);
    const attacks = (made: ReturnType<typeof composeItem>) => made.item!.features[0].adjustments['melee'] as unknown as {enhancement: number, compositeRating?: number, end?: number}[];
    // a dragon bane asks nothing: its foe is the page's
    const guisarme = composeItem({base: 'item/specific-weapon/dragoncatch-guisarme'}, find);
    expect(guisarme.problems).toEqual([]);
    expect(JSON.stringify(guisarme.item!.features)).toContain('dragons');
    // a +1/+1 quarterstaff is +1 at both ends
    const staff = composeItem({base: 'item/specific-weapon/quarterstaff-of-vaulting'}, find);
    expect(attacks(staff).map(a => a.enhancement)).toEqual([1, 1]);
    expect(staff.price).toBe(19100);
    // an oathbow is strung at +2, and one strung stronger costs the difference
    const bow = composeItem({base: 'item/specific-weapon/oathbow'}, find);
    expect((bow.item!.features[0].adjustments['ranged'] as unknown as {compositeRating: number}[])[0].compositeRating).toBe(2);
    expect(composeItem({base: 'item/specific-weapon/oathbow', rating: 4}, find).price).toBe(25600 + 2 * 100);
    // a lesser mace of smiting is +1, a mace of smiting +3, each at its own price and named for its grade
    expect(composeItem({base: 'item/specific-weapon/mace-of-smiting'}, find).problems.join(' ')).toContain('pick its grade');
    const lesser = composeItem({base: 'item/specific-weapon/mace-of-smiting', grade: 'lesser'}, find);
    const normal = composeItem({base: 'item/specific-weapon/mace-of-smiting', grade: 'normal'}, find);
    expect([lesser.price, normal.price]).toEqual([16012, 75312]);
    expect([attacks(lesser)[0].enhancement, attacks(normal)[0].enhancement]).toEqual([1, 3]);
    expect(normal.item!.name).toBe('Mace of Smiting (normal)');
    // spiked splint mail has its spikes' attack
    const mail = composeItem({base: 'item/specific-armor/backbreaker-mail'}, find);
    expect(mail.price).toBe(17650);
    expect(mail.item!.features.some(f => (f.adjustments['melee'] as unknown[] | undefined)?.length)).toBeTrue();
  });

  it('gives a material\'s features by what it is made into: armor or a weapon, armor\'s category, a weapon\'s damage type', async () => {
    const library = new Map<string, ItemEntry | undefined>();
    for (const id of ['item/material/adamantine', 'item/material/alchemical-silver', 'item/material/fire-forged-steel', 'item/material/gold', 'item/material/heatstone-plating',
      'item/armor/chain-shirt', 'item/armor/full-plate', 'item/weapon/longsword', 'item/weapon/heavy-mace', 'item/armor/leather']) library.set(id, (await defaultLibrary.get(id)) as ItemEntry);
    const find = (id: string) => library.get(id);
    const adjusted = (order: Parameters<typeof composeItem>[0]) => {
      const made = composeItem(order, find);
      expect(made.problems).withContext(JSON.stringify(order)).toEqual([]);
      return made.item!.features.map(f => f.adjustments).reduce((all, a) => ({...all, ...a}), {} as {[path: string]: unknown});
    };
    expect(adjusted({base: 'item/armor/chain-shirt', material: 'item/material/adamantine'})['damageReduction.-']).toBe(1);
    expect(adjusted({base: 'item/armor/full-plate', material: 'item/material/adamantine'})['damageReduction.-']).toBe(3);
    expect(adjusted({base: 'item/weapon/longsword', material: 'item/material/adamantine'})['damageReduction.-']).toBeUndefined();
    expect(adjusted({base: 'item/armor/chain-shirt', material: 'item/material/adamantine'})['melee.@this.bypasses']).toBeUndefined();
    expect(adjusted({base: 'item/armor/chain-shirt', material: 'item/material/fire-forged-steel'})['energyResistance.fire']).toBe(2);
    expect(adjusted({base: 'item/weapon/longsword', material: 'item/material/fire-forged-steel'})['energyResistance.fire']).toBeUndefined();
    // a silvered slashing sword takes -1 on damage, a silvered mace doesn't
    expect(adjusted({base: 'item/weapon/longsword', material: 'item/material/alchemical-silver'})['melee.@this.damageBonus']).toBe(-1);
    expect(adjusted({base: 'item/weapon/heavy-mace', material: 'item/material/alchemical-silver'})['melee.@this.damageBonus']).toBeUndefined();
    // gold armor's armor bonus is 2 less
    expect((adjusted({base: 'item/armor/chain-shirt', material: 'item/material/gold'})['ac'] as {value: number}).value).toBe(2);
    // heatstone plating isn't sewn into heavy armor
    expect(composeItem({base: 'item/armor/leather', material: 'item/material/heatstone-plating'}, find).problems).toEqual([]);
    expect(composeItem({base: 'item/armor/full-plate', material: 'item/material/heatstone-plating'}, find).problems.join(' ')).toContain('made only into light or medium armor');
  });

  it('gives a quality\'s bonus of its item\'s enhancement bonus ({enhancement})', async () => {
    const swim = () => statTotal(service.applied(), resolveStat(service.applied(), 'swim')!.spec);
    const before = swim();
    const taken = await takeItem(service, defaultLibrary, {base: 'item/weapon/longsword', enhancement: 3, abilities: ['item/weapon-ability/seaborne'], equip: true});
    expect(taken.error).withContext(JSON.stringify(taken)).toBeUndefined();
    // twice its +3
    expect(swim() - before).toBe(6);
    service.initializeCharacter(new Character());
    await takeItem(service, defaultLibrary, {base: 'item/weapon/longsword', enhancement: 2, abilities: ['item/weapon-ability/courageous'], equip: true});
    service.applied();
    const fear = (service.adjustmentsMap['savingThrowBonus'] || []).find(a => a.variant === 'fear');
    expect(Number(fear?.value)).withContext(JSON.stringify(fear)).toBe(2);
  });

  it('gates what an item gives by its wielder\'s alignment and deity', async () => {
    const wielder = (alignment: string, deity = '') => {
      const char = new Character();
      char.alignment = alignment as any;
      char.deity = deity;
      service.initializeCharacter(char);
    };
    const drained = () => (service.applied().conditions || []).filter(c => c.name === 'Energy Drained').length;
    for (const [alignment, levels] of [['CE', 1], ['LG', 0]] as const) {
      wielder(alignment);
      await takeItem(service, defaultLibrary, {base: 'item/weapon/longsword', enhancement: 1, abilities: ['item/weapon-ability/holy'], equip: true});
      expect(drained()).withContext(alignment).toBe(levels);
    }
    // its template's penalties come with it
    wielder('CE');
    const hp = service.applied().hp;
    await takeItem(service, defaultLibrary, {base: 'item/weapon/longsword', enhancement: 1, abilities: ['item/weapon-ability/holy'], equip: true});
    expect(service.applied().hp).toBe(hp - 5);
    for (const [deity, shown] of [['Shelyn', true], ['Gorum', false]] as const) {
      wielder('NG', deity);
      await takeItem(service, defaultLibrary, {base: 'item/wondrous/boots-of-the-eternal-rose', equip: true});
      expect(service.applied().specialQuality.some(f => f.name === 'Daze Monster')).withContext(deity).toBe(shown);
    }
  });

  it('takes a container with what it holds, its grade\'s when its grade says', async () => {
    const bag = (await defaultLibrary.get('item/wondrous/bag-of-holding')) as ItemEntry;
    const made = composeItem({base: bag.id, grade: 'Type III'}, id => (id === bag.id ? bag : lookup(id)));
    expect(made.item!.container).toEqual({capacity: 1000, weightless: true});
    const backpack = (await defaultLibrary.get('item/gear/backpack')) as ItemEntry;
    const pack = composeItem({base: backpack.id, grade: Object.keys(backpack.data.grades!)[0]}, id => (id === backpack.id ? backpack : lookup(id)));
    expect(pack.item!.container).toEqual({});
  });

  it('enchants an add-on as a weapon of its own: +1 human bane armor spikes on a chain shirt', async () => {
    const ids = ['item/armor/chain-shirt', 'item/weapon/spiked-armor', 'item/weapon-ability/bane'];
    const library = new Map<string, ItemEntry>();
    for (const id of ids) library.set(id, (await defaultLibrary.get(id)) as ItemEntry);
    const find = (id: string) => library.get(id);
    const plain = composeItem({base: 'item/armor/chain-shirt', extras: ['item/weapon/spiked-armor']}, find);
    const made = composeItem({base: 'item/armor/chain-shirt', extras: [{id: 'item/weapon/spiked-armor', enhancement: 1, abilities: ['item/weapon-ability/bane']}],
      picks: {foe: 'humanoids (human)'}}, find);
    expect(made.problems).toEqual([]);
    // the spikes masterwork (300) and +2 in all (+1 and bane's +1): 2,000 x 4
    expect(made.price - plain.price).toBe(300 + 8000);
    const spikes = made.item!.features.find(f => /spiked armor/.test(f.name || ''))!;
    expect((spikes.adjustments['melee'] as any)[0]).toEqual(jasmine.objectContaining({enhancement: 1, end: 1}));
    // the bane's on the spikes' end alone
    expect(made.item!.features.some(f => Object.keys(f.adjustments || {}).some(path => path.startsWith('melee.@this:1.')))).toBeTrue();
    // and it takes on a character: the spikes' attack is +1
    service.initializeCharacter(Object.assign(new Character(), {inventory: [Object.assign(made.item!, {equipped: true})]}));
    const attack = service.applied().melee.find(a => /spiked armor/.test(a.name))!;
    expect(attack.enhancement).toBe(1);
    // (its bane's situation named as picked, its dice on the spikes alone)
    expect(attack.result?.notes ?? []).toContain('+2d6 humanoids (human) (Bane)');
  });
});

