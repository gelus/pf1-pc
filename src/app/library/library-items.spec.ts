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
});
