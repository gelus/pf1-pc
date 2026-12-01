import {craftQuote} from '../rules/crafting';
import {payGold} from '../retraining';
import {gpToPurse} from '../utils/wealth.util';
import {rechargeStaff, useSpellItem} from '../spell-items';
import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {LibraryDialogComponent} from '../library-picker/library-dialog.component';
import {containerLoad, containerOf, placeOf, contentsOf, contentsWeight, destinationsFor, isContainer, itemCarried, itemWeight, withoutItem} from '../utils/containers.util';
import {ConditionsService} from '../conditions.service';
import {Character} from '../utils/character.class';
import {ItemModalComponent} from '../item-modal/item-modal.component';
import {Item} from '../utils/item.class';
import {PurseToStringPipe, RemainingStartingWealthPipe} from '../characterPipes/remaining-starting-wealth.pipe';
import {FormsModule} from '@angular/forms';
import {ApplyCharacterService} from '../apply-character.service';
import {LOAD_EFFECTS, Load} from '../utils/encumbrance.util';
import {handsFor, itemsToUnequip} from '../utils/equipment.util';

const signed = (n: number): string => (n > 0 ? '+' : '') + n;


@Component({
  selector: 'app-inventory-list',
  imports: [FormsModule, ItemModalComponent, RemainingStartingWealthPipe, PurseToStringPipe, NgTemplateOutlet, LibraryDialogComponent],
  templateUrl: './inventory-list.component.html',
  styleUrl: './inventory-list.component.sass'
})
export class InventoryListComponent {

  @Output() inventoryChange = new EventEmitter<Partial<Character>>();
  @Input() newCharacterMode: boolean = true;
  // the sheet's search: only the items whose name or slot has it
  @Input() filter = '';

  // an item that casts (rules/spell-items.ts): used from the inventory, its charges or the item itself spent. what
  // came of it is shown under the list
  itemUse = '';
  useItem(item: Item, spellName: string): void {
    const used = useSpellItem(this.character, item.id, spellName);
    this.itemUse = used.done ? [used.done, ...(used.notes || [])].join('. ') : String(used.error);
  }

  // making a magic item by hand (rules/crafting.ts): its quote as it is filled in, added as a plain item (its features
  // and what it casts set in the item editor after), its gold paid only from Pay
  craftOpen = false;
  craft = {name: '', price: 0, masterwork: 0, casterLevel: 1, missing: 0, feat: '', brewedOrScribed: false};
  crafted = '';
  craftPaid = false;
  craftQuoteNow = () => craftQuote(this.character.raw(), this.craft);
  addCrafted(): void {
    const item = Object.assign(new Item(), {name: this.craft.name.trim(), cost: gpToPurse(Number(this.craft.price) || 0)});
    this.character.labelled(`craft ${item.name}`, () => this.character.update({inventory: [...this.character.raw().inventory, item]}));
    this.crafted = `${item.name} is in the inventory: set what it does in its editor.`;
  }
  payCraft(): void {
    const paid = payGold(this.character, this.craftQuoteNow().cost, `crafting ${this.craft.name}`);
    if (paid.done) this.craftPaid = true;
    else this.crafted = String(paid.error);
  }
  closeCraft(): void {
    this.craftOpen = false;
    this.crafted = '';
    this.craftPaid = false;
    this.craft = {name: '', price: 0, masterwork: 0, casterLevel: 1, missing: 0, feat: '', brewedOrScribed: false};
  }

  // a staff recharged from the first caster with a slot of its highest spell's level or above
  recharge(item: Item): void {
    const highest = Math.max(...(item.casts?.spells || []).map(s => s.level));
    const slot = Object.entries(this.character.applied().spells || {}).flatMap(([origin, caster]) => (caster?.spells || [])
      .map((level, index) => ({origin, index, left: level?.perDay?.current ?? 0}))).find(s => s.index >= highest && s.left > 0);
    if (!slot) { this.itemUse = `no caster slot of level ${highest} or higher is left`; return; }
    const done = rechargeStaff(this.character, item.id, slot.origin, slot.index);
    this.itemUse = done.done ? [done.done, ...(done.notes || [])].join('. ') : String(done.error);
  }

  // an item melded into the form the character is in (rules/forms.ts): greyed out, its armor and attacks set aside
  melded(item: {id?: string}): boolean {
    return !!this.character.applied().setAside?.items.some(melded => melded.id === item.id);
  }

  itemShown(item: {name?: string, slot?: string}): boolean {
    const query = this.filter.trim().toLowerCase();
    return !query || [item.name, item.slot].some(text => (text || '').toLowerCase().includes(query));
  }

  anyItemShown(): boolean {
    return (this.character.raw().inventory || []).some(item => this.itemShown(item));
  }

  emitInventoryChange(key: 'inventory'|'wealth') {
    this.inventoryChange.emit({[key]: this.character.raw()[key]});
  }

  constructor(
    public character: ApplyCharacterService
  ) {}

  // what equipping the last item took off, so the player sees why an item is no longer equipped
  equipNotice = '';

  // equipping an item takes off whatever no longer fits its slot (or the character's two hands, for a held item),
  // see itemsToUnequip: the items listed first in the inventory (added first) are taken off first, the notice says
  // which
  equipItem(item: Item) { // item will come in with the new equipped state
    this.equipNotice = '';
    if (item.equipped) {
      // an equipped item is on the character
      item.in = undefined;
      const freed = itemsToUnequip(item, this.character.raw().inventory);
      for (const other of freed) other.equipped = false;
      if (freed.length) {
        const room = item.slot === 'held' ? (handsFor(item) > 1 ? 'both hands' : 'a hand') : `the ${item.slot} slot`;
        this.equipNotice = `Unequipped ${freed.map(other => other.name).join(', ')} to free ${room} for ${item.name}.`;
      }
    }
    this.inventoryChange.emit({inventory: this.character.raw().inventory});
  }

  itemUpdate(item: Item) {
    if (!this.character.raw().inventory.includes(item)) this.character.raw().inventory.push(item);
    this.inventoryChange.emit({inventory: this.character.raw().inventory});
  }

  private conditions = inject(ConditionsService);

  loadGuideOpen = false;

  // the weights the current load spans for this character's carrying capacity
  loadRange(char: Character): string {
    const {light, medium, heavy} = char.carryingCapacity;
    switch (char.load) {
      case 'light': return `up to ${light} lbs.`;
      case 'medium': return `more than ${light}, up to ${medium} lbs.`;
      case 'heavy': return `more than ${medium}, up to ${heavy} lbs.`;
      default: return `more than ${heavy} lbs.`;
    }
  }

  // what the current load actually does to the character
  // a load does not stack with armor, so its max dex bonus, check penalty and speed reduction only show
  // when they apply rather than the armor's
  loadEffects(char: Character): string[] {
    const condition = this.conditions.loadConditions[char.load];
    const effects = LOAD_EFFECTS[char.load];
    if (!condition || !effects) return ['No effects'];

    const map = this.character.adjustmentsMap;
    const applies = (path: string) => (map[path] || []).some(e => e.origin === condition.name && !e.variant && !e.overwritten);
    const speedReducedByOther = (map['speed.land'] || [])
      .some(e => !e.variant && e.value === 'reduced' && e.origin !== condition.name);

    const lines: string[] = [];
    if (applies('maxDexBonus')) lines.push(`Dex bonus to AC capped at ${signed(effects.maxDexBonus)}`);
    if (applies('armorCheckPenalty')) lines.push(`${effects.armorCheckPenalty} check penalty on Str and Dex based skills`);
    if (!speedReducedByOther && (char.speed.land ?? 0) > 0) lines.push(`Speed reduced to ${char.speed.land} ft.`);
    lines.push(`Runs at x${effects.runMultiplier} speed`);
    lines.push(`Counts as ${char.load === 'medium' ? 'medium' : 'heavy'} armor for abilities restricted by armor`);
    if (char.load === 'overloaded') lines.push('Treated as a heavy load by the sheet');
    return lines;
  }

  loadLabel(load: Load): string {
    return load === 'overloaded' ? 'Overloaded' : `${load[0].toUpperCase()}${load.slice(1)} load`;
  }

  // the weight of all of an item there is
  itemWeight = itemWeight;
  isContainer = isContainer;

  // the inventory by where things are: equipped, loose on the character, in each container, at each place. a container
  // is a row where it is, and a section of its own for what is in it
  sections() {
    const raw = this.character.raw();
    const items = raw.inventory || [];
    return [
      {key: 'equipped', kind: 'equipped', name: 'Equipped', always: true, items: items.filter(i => i.equipped)},
      {key: 'on-you', kind: 'on-you', name: 'On you', always: true, items: items.filter(i => !i.equipped && !containerOf(raw, i) && !placeOf(raw, i))},
      ...items.filter(isContainer).map(c => ({key: c.id, kind: 'container', name: c.name, container: c,
        items: contentsOf(raw, c).filter(i => !i.equipped)})),
      ...(raw.places || []).map(p => ({key: p.id, kind: 'place', name: p.name, place: p, items: contentsOf(raw, p).filter(i => !i.equipped)})),
    ] as {key: string, kind: string, name: string, always?: boolean, container?: Item, place?: {id: string, name: string}, items: Item[]}[];
  }
  collapsed = new Set<string>();
  toggleSection(key: string): void {
    if (this.collapsed.has(key)) this.collapsed.delete(key); else this.collapsed.add(key);
  }
  anyShown(items: Item[]): boolean {
    return items.some(item => this.itemShown(item));
  }
  carried = (item: Item) => itemCarried(this.character.raw(), item);
  contents = (container: Item) => contentsWeight(this.character.raw(), container);
  load = (container: Item) => containerLoad(this.character.raw(), container);
  overCapacity = (container: Item) => !!container.container?.capacity && this.contents(container) > container.container.capacity;
  destinations = (item: Item) => destinationsFor(this.character.raw(), item);

  // an item put elsewhere: on the character, in a container, at a place. what the rules warn of is told under the list
  move(item: Item, to: string): void {
    const warnings = this.character.moveItem(item.id, to || undefined);
    this.equipNotice = warnings.join('. ');
  }

  // the library's items, taken in a dialog of their own (library-picker/item-panel)
  libraryOpen = false;

  newPlace = '';
  addPlace(): void {
    if (this.character.addPlace(this.newPlace)) this.newPlace = '';
  }
  removePlace(id: string): void {
    this.equipNotice = this.character.removePlace(id) || '';
  }

  removeItem(item: Item) {
    // (what was in it goes where it was)
    if (this.character.raw().inventory.includes(item)) {
      this.character.raw().inventory = withoutItem(this.character.raw().inventory, item);
      this.inventoryChange.emit({inventory: this.character.raw().inventory});
    }
  }

}
