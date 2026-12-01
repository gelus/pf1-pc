import {Component, computed, effect, inject, output, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ApplyCharacterService} from '../apply-character.service';
import {LibraryService} from '../library/library.service';
import {LibraryEntry} from '../library/library-entry';
import {LibraryChoice} from '../library/library-index';
import {LibraryIndexRow} from '../library/library-index';
import {ComposedItem, ItemEntry, SpellItemOrder, TAKEN_WHOLE, composeItem, spellItem} from '../library/library-items';
import {TakeResult, takeItem, takeSpellItem} from '../library/library-actions';
import {payGold} from '../retraining';
import {sizes} from '../interfaces/character.interface';
import {isContainer} from '../utils/containers.util';
import {LibraryPickerComponent, PickerFilter} from './library-picker.component';
import {EntryTextComponent} from './entry-text.component';
import {ChoicePickComponent} from './choice-pick.component';

// the categories of what is taken whole, as chips (a material or special ability is a part of a weapon or armor, picked
// in its builder, never on its own)
const CATEGORIES: PickerFilter[] = [
  {label: 'Weapons', prefixes: ['item/weapon/']}, {label: 'Armor', prefixes: ['item/armor/']}, {label: 'Shields', prefixes: ['item/shield/']},
  {label: 'Gear', prefixes: ['item/gear/']}, {label: 'Wondrous', prefixes: ['item/wondrous/']}, {label: 'Rings', prefixes: ['item/ring/']},
  {label: 'Rods', prefixes: ['item/rod/']}, {label: 'Staves', prefixes: ['item/staff/']},
  {label: 'Specific weapons', prefixes: ['item/specific-weapon/']}, {label: 'Specific armor', prefixes: ['item/specific-armor/']},
];
const WHOLE = TAKEN_WHOLE.map(category => `item/${category}/`);

// items of the library taken by hand (library/library-items.ts): one is picked by its category and name, a weapon or
// armor is put together (masterwork, enhancement, material, special abilities, a bow's rating, a double weapon's other
// end) with its price, weight and every problem told as it is, a graded item takes its grade, a pick its parts leave is
// asked. a potion, scroll or wand is made of a spell. it goes where the player says (equipped, on the character, a
// container, a place), and taking it never pays: Pay does, after (payGold)
@Component({
  selector: 'app-item-panel',
  imports: [FormsModule, LibraryPickerComponent, EntryTextComponent, ChoicePickComponent],
  templateUrl: './item-panel.component.html',
  styleUrls: ['./picker-panel.sass', './item-panel.sass'],
})
export class ItemPanelComponent {
  private library = inject(LibraryService);
  readonly character = inject(ApplyCharacterService);
  readonly taken = output<string>();

  readonly mode = signal<'item' | 'spell'>('item');
  readonly categories = CATEGORIES;
  readonly whole = WHOLE;

  // ---- an item of the library
  readonly row = signal<LibraryIndexRow | undefined>(undefined);
  readonly entry = signal<ItemEntry | undefined>(undefined);
  // the entries an order is made of, by id (its base, a specific item's base and parts, the parts picked)
  private readonly parts = signal<Map<string, ItemEntry>>(new Map());
  readonly order = signal<{masterwork: boolean, enhancement: number, material: string, abilities: string[], secondEnhancement: number,
    rating: number, grade: string, picks: {[choice: string]: string}, quantity: number, sizedFor: string, where: string,
    addOns: {id: string, enhancement: number, abilities: string[]}[]}>(this.blankOrder());
  readonly result = signal<{kind: 'done' | 'error' | 'warn', text: string, problems?: string[], price?: number} | undefined>(undefined);
  readonly paid = signal(false);

  // the materials and special abilities of the library, for the builder's selects
  readonly materials = signal<LibraryIndexRow[]>([]);
  readonly weaponAbilities = signal<LibraryIndexRow[]>([]);
  readonly armorAbilities = signal<LibraryIndexRow[]>([]);
  // the add-ons of armor and of shields (armor spikes, shield spikes), by the tag the index gives them
  readonly armorAddOns = signal<LibraryIndexRow[]>([]);
  readonly shieldAddOns = signal<LibraryIndexRow[]>([]);

  constructor() {
    this.library.loadIndex().then(index => {
      const sorted = (prefix: string) => index.entries.filter(r => r.id.startsWith(prefix)).sort((a, b) => a.name.localeCompare(b.name));
      this.materials.set(sorted('item/material/'));
      this.weaponAbilities.set(sorted('item/weapon-ability/'));
      this.armorAbilities.set(sorted('item/armor-ability/'));
      const tagged = (tag: string) => index.entries.filter(r => r.tags.includes(tag)).sort((a, b) => a.name.localeCompare(b.name));
      this.armorAddOns.set(tagged('Armor add-on'));
      this.shieldAddOns.set(tagged('Shield add-on'));
    });
    effect(async () => {
      const row = this.row();
      this.order.set(this.blankOrder());
      this.result.set(undefined);
      if (!row) return this.entry.set(undefined);
      const entry = await this.library.get(row.id) as ItemEntry | undefined;
      this.entry.set(entry);
      await this.load([row.id]);
      const grades = Object.keys(entry?.data.grades || {});
      if (grades.length) this.set({grade: grades[0]});
    });
  }

  private blankOrder() {
    return {masterwork: false, enhancement: 0, material: '', abilities: [] as string[], secondEnhancement: 0, rating: 0, grade: '', picks: {}, quantity: 1, sizedFor: '', where: '',
      addOns: [] as {id: string, enhancement: number, abilities: string[]}[]};
  }
  set(change: Partial<ReturnType<ItemPanelComponent['blankOrder']>>): void {
    this.order.set({...this.order(), ...change});
    this.result.set(undefined);
    this.load([this.order().material, ...this.order().abilities, ...this.order().addOns.flatMap(a => [a.id, ...a.abilities])].filter(Boolean));
  }

  // the entries named, and what they are made of, read once each
  private async load(ids: string[]): Promise<void> {
    const map = new Map(this.parts());
    const queue = ids.filter(id => !map.has(id));
    if (!queue.length) return;
    while (queue.length) {
      const id = queue.shift()!;
      if (map.has(id)) continue;
      const entry = await this.library.get(id);
      if (entry?.kind !== 'item') continue;
      const item = entry as ItemEntry;
      map.set(id, item);
      queue.push(...[item.data.base, item.data.madeOf, ...(item.data.abilities || []), ...(item.data.shield?.bash ? [item.data.shield.bash] : [])]
        .filter((more): more is string => !!more && !map.has(more)));
      for (const cast of item.data.casts?.spells || []) if (!map.has(cast.spell)) map.set(cast.spell, (await this.library.get(cast.spell)) as unknown as ItemEntry);
    }
    this.parts.set(map);
  }

  // what kind of thing it is, for its builder: a weapon, armor or a shield put together of parts
  readonly arms = computed(() => {
    const data = this.entry()?.data;
    if (!data || data.addOn) return undefined;
    return data.weapon ? 'weapon' : data.armor ? 'armor' : data.shield ? 'shield' : undefined;
  });
  readonly abilityRows = computed(() => this.arms() === 'weapon' ? this.weaponAbilities() : this.armorAbilities());
  readonly double = computed(() => !!this.entry()?.data.weapon?.double);
  readonly composite = computed(() => this.entry()?.data.weapon?.bow === 'composite');
  readonly grades = computed(() => Object.keys(this.entry()?.data.grades || {}));

  // the order as library-items.ts takes it
  private readonly itemOrder = computed(() => {
    const entry = this.entry();
    const o = this.order();
    if (!entry) return undefined;
    const arms = !!this.arms();
    return {
      base: entry.id,
      ...(arms && o.masterwork ? {masterwork: true} : {}),
      ...(arms && o.enhancement ? {enhancement: o.enhancement} : {}),
      ...(arms && o.material ? {material: o.material} : {}),
      ...(arms && o.abilities.length ? {abilities: o.abilities} : {}),
      ...(arms && this.double() && o.secondEnhancement ? {second: {enhancement: o.secondEnhancement}} : {}),
      ...(this.composite() && o.rating ? {rating: o.rating} : {}),
      ...(arms && o.addOns.length ? {extras: o.addOns.map(a => a.enhancement || a.abilities.length
        ? {id: a.id, ...(a.enhancement ? {enhancement: a.enhancement} : {}), ...(a.abilities.length ? {abilities: a.abilities} : {})} : a.id)} : {}),
      ...(o.grade ? {grade: o.grade} : {}),
      ...(Object.keys(o.picks).length ? {picks: o.picks} : {}),
      quantity: Math.max(1, Math.floor(o.quantity || 1)),
      ...(o.sizedFor ? {sizedFor: o.sizedFor as never} : {}),
    };
  });

  // what it comes to as it is now: its name, price, weight and every problem at once (a kit's contents are its own)
  readonly preview = computed((): ComposedItem | undefined => {
    const order = this.itemOrder();
    const parts = this.parts();
    if (!order || !parts.has(order.base)) return undefined;
    if (this.entry()?.data.contents?.length) return {price: this.entry()!.data.price ?? 0, problems: []};
    return composeItem(order, id => parts.get(id), Number(this.character.applied().size ?? 4));
  });

  // the picks its parts leave (a bane's foe, a material's energy), as the composer asks them
  readonly choices = computed((): LibraryChoice[] => {
    const parts = this.parts();
    const o = this.order();
    const ids = [this.entry()?.id, o.material, ...o.abilities, ...o.addOns.flatMap(a => a.abilities)].filter((id): id is string => !!id);
    const all = ids.flatMap(id => (parts.get(id) as LibraryEntry | undefined)?.choices || []);
    // (a grade is asked by its own select)
    return all.filter((c, i) => all.findIndex(d => d.id === c.id) === i && !(c.id === 'grade' && this.grades().length));
  });
  pick(id: string, value: string): void {
    this.set({picks: {...this.order().picks, [id]: value}});
  }
  addAbility(id: string): void {
    if (id && !this.order().abilities.includes(id)) this.set({abilities: [...this.order().abilities, id]});
  }
  removeAbility(id: string): void {
    this.set({abilities: this.order().abilities.filter(a => a !== id)});
  }
  abilityName = (id: string): string => [...this.abilityRows(), ...this.weaponAbilities()].find(r => r.id === id)?.name ?? id;

  // armor's or a shield's add-ons (armor spikes), each with an enhancement and special abilities of its own, enchanted
  // as a weapon apart from the armor
  readonly addOnRows = computed(() => this.arms() === 'shield' ? this.shieldAddOns() : this.arms() === 'armor' ? this.armorAddOns() : []);
  addOnName = (id: string): string => this.addOnRows().find(r => r.id === id)?.name ?? id;
  addAddOn(id: string): void {
    if (id && !this.order().addOns.some(a => a.id === id)) this.set({addOns: [...this.order().addOns, {id, enhancement: 0, abilities: []}]});
  }
  addAddOnAbility(addOnId: string, ability: string): void {
    const addOn = this.order().addOns.find(a => a.id === addOnId);
    if (addOn && ability && !addOn.abilities.includes(ability)) this.setAddOn(addOnId, {abilities: [...addOn.abilities, ability]});
  }
  removeAddOnAbility(addOnId: string, ability: string): void {
    const addOn = this.order().addOns.find(a => a.id === addOnId);
    if (addOn) this.setAddOn(addOnId, {abilities: addOn.abilities.filter(a => a !== ability)});
  }
  hasAddOn = (id: string): boolean => this.order().addOns.some(a => a.id === id);
  removeAddOn(id: string): void {
    this.set({addOns: this.order().addOns.filter(a => a.id !== id)});
  }
  setAddOn(id: string, change: Partial<{enhancement: number, abilities: string[]}>): void {
    this.set({addOns: this.order().addOns.map(a => a.id === id ? {...a, ...change} : a)});
  }

  // where it may go: equipped (what is worn or held), on the character, a container, a place
  readonly destinations = computed(() => {
    const raw = this.character.raw();
    return [
      {id: 'equip', name: 'Equipped'}, {id: '', name: 'On you'},
      ...(raw.inventory || []).filter(isContainer).map(c => ({id: c.id, name: c.name})),
      ...(raw.places || []).map(p => ({id: p.id, name: p.name})),
    ];
  });
  readonly sizes = sizes.filter((s, i) => sizes.indexOf(s) === i);

  async take(): Promise<void> {
    const order = this.itemOrder();
    if (!order) return;
    const where = this.order().where;
    this.paid.set(false);
    this.show(await takeItem(this.character, this.library, {...order, equip: where === 'equip', ...(where && where !== 'equip' ? {into: where} : {})}));
  }

  private show(taken: TakeResult): void {
    this.result.set(taken.error
      ? {kind: 'error', text: taken.error, problems: taken.problems}
      : {kind: 'done', text: [taken.done, ...(taken.notes || [])].filter(Boolean).join('. '), price: taken.price});
    if (taken.done) this.taken.emit(taken.done);
  }

  // the gold for what was taken, from the purse: the player's to press, never done by taking it
  pay(): void {
    const result = this.result();
    if (!result?.price) return;
    const paid = payGold(this.character, result.price, `buying ${this.entry()?.name ?? this.spellEntry()?.name ?? 'an item'}`);
    if (paid.done) this.paid.set(true);
    else this.result.set({...result, kind: 'warn', text: `${result.text}. ${paid.error}`});
  }

  // ---- a potion, scroll or wand of a spell of the library
  readonly spellText = signal('');
  readonly spellRows = signal<LibraryIndexRow[]>([]);
  readonly spellEntry = signal<LibraryEntry | undefined>(undefined);
  readonly spellOrder = signal<{kind: 'potion' | 'scroll' | 'wand', casterLevel: number, quantity: number, where: string}>({kind: 'potion', casterLevel: 0, quantity: 1, where: ''});
  async searchSpells(text: string): Promise<void> {
    this.spellText.set(text);
    this.spellRows.set(text.trim() ? await this.library.search({text, kind: 'spell', limit: 12}) : []);
  }
  async pickSpell(row: LibraryIndexRow): Promise<void> {
    this.spellEntry.set(await this.library.get(row.id));
    this.spellRows.set([]);
    this.spellText.set(row.name);
    this.result.set(undefined);
  }
  setSpell(change: Partial<ReturnType<ItemPanelComponent['spellOrder']>>): void {
    this.spellOrder.set({...this.spellOrder(), ...change});
    this.result.set(undefined);
  }
  private readonly spellItemOrder = computed((): SpellItemOrder | undefined => {
    const entry = this.spellEntry();
    const o = this.spellOrder();
    return entry ? {spell: entry.id, kind: o.kind, ...(o.casterLevel ? {casterLevel: o.casterLevel} : {}), quantity: Math.max(1, Math.floor(o.quantity || 1))} : undefined;
  });
  readonly spellPreview = computed(() => {
    const order = this.spellItemOrder();
    return order ? spellItem(order, this.spellEntry() as Parameters<typeof spellItem>[1]) : undefined;
  });
  async takeSpell(): Promise<void> {
    const order = this.spellItemOrder();
    if (!order) return;
    const where = this.spellOrder().where;
    this.paid.set(false);
    this.show(await takeSpellItem(this.character, this.library, {...order, ...(where && where !== 'equip' ? {into: where} : {})}));
  }
}
