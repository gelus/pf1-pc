import {Component, computed, effect, inject, output, signal} from '@angular/core';
import {ApplyCharacterService} from '../apply-character.service';
import {LibraryService, nameKey} from '../library/library.service';
import {ClassData, LibraryEntry} from '../library/library-entry';
import {LibraryIndexRow} from '../library/library-index';
import {takeClassLevel} from '../library/library-actions';
import {favoredBonusChoices} from '../creation/creation-steps';
import {ABILITIES} from '../rules/ability-damage';
import {featureKey} from '../utils/classlevel.class';
import {LibraryPickerComponent} from './library-picker.component';
import {EntryTextComponent} from './entry-text.component';
import {ChoicePickComponent} from './choice-pick.component';

const list = (value: string | string[] | undefined): string[] => Array.isArray(value) ? value : value ? [value] : [];

// the next class level taken by hand from the library: a new class, or the next level of one the character has. its
// archetypes (two that trade the same feature never together, nor with one the class has), the favored class bonus
// (every one offered: +1 hit point, +1 skill rank and the race's for the class), the hit die rolled past the 1st level
// and an ability increase on a 4th. a feature's pick (a nature bond, a favored enemy) is made after, on the creation
// bar or the class level form; the level is never held back for it
@Component({
  selector: 'app-class-panel',
  imports: [LibraryPickerComponent, EntryTextComponent, ChoicePickComponent],
  templateUrl: './class-panel.component.html',
  styleUrl: './picker-panel.sass',
})
export class ClassPanelComponent {
  private library = inject(LibraryService);
  readonly character = inject(ApplyCharacterService);
  readonly taken = output<string>();

  readonly row = signal<LibraryIndexRow | undefined>(undefined);
  readonly entry = signal<LibraryEntry | undefined>(undefined);
  readonly archetypes = signal<LibraryIndexRow[]>([]);
  readonly chosen = signal<string[]>([]);
  readonly favored = signal<string | undefined>(undefined);
  readonly rolled = signal<number | undefined>(undefined);
  readonly increase = signal<string | undefined>(undefined);
  readonly message = signal<{kind: 'done' | 'error', text: string} | undefined>(undefined);
  readonly abilities = [...ABILITIES];

  constructor() {
    effect(async () => {
      const row = this.row();
      this.chosen.set([]);
      this.favored.set(undefined);
      this.rolled.set(undefined);
      this.message.set(undefined);
      if (!row) return this.entry.set(undefined);
      const entry = await this.library.get(row.id);
      this.entry.set(entry);
      const found = entry ? await this.library.search({kind: 'archetype', facts: {class: entry.name}, limit: 1000}) : [];
      this.archetypes.set(found.filter(a => nameKey(String(a.facts?.['class'] ?? '')) === nameKey(entry!.name)));
    });
  }

  // the classes the character has from the library, offered for their next level
  readonly classes = computed(() => {
    const levels = this.character.raw().classLevels || [];
    const ids = [...new Set(levels.map(l => l.libraryId).filter((id): id is string => !!id))];
    return ids.map(id => {
      const ofClass = levels.filter(l => l.libraryId === id);
      return {id, name: ofClass[0].name, level: ofClass.length};
    });
  });
  readonly characterLevel = computed(() => (this.character.raw().classLevels || []).length);
  readonly hitDie = computed(() => (this.entry()?.data as ClassData | undefined)?.preset.hitDice);
  // the level of the class this one is
  readonly level = computed(() => {
    const name = this.entry()?.name;
    return name ? (this.character.raw().classLevels || []).filter(l => nameKey(l.name) === nameKey(name)).length + 1 : 1;
  });
  // the archetypes the class has already, by their library ids
  readonly had = computed(() => (this.character.raw().classLevels || []).flatMap(l => (l.archetypes || []).map(a => a.libraryId)).filter(Boolean));
  // a favored class level: the class is one, or the character's first level makes it one
  readonly favoredLevel = computed(() => {
    const name = this.entry()?.name;
    const favored = this.character.raw().favoredClasses || [];
    return !!name && (favored.length ? favored.some(f => nameKey(f) === nameKey(name)) : this.characterLevel() === 0);
  });
  readonly favoredChoices = computed(() => this.entry() ? favoredBonusChoices(this.character.raw(), this.entry()!.name) : []);
  readonly favoredLabels = computed(() => this.favoredChoices().map(c => c.label));
  readonly increaseOwed = computed(() => (this.characterLevel() + 1) % 4 === 0);

  next(id: string): void {
    this.library.search({text: '', kind: 'class', limit: 50}).then(rows => this.row.set(rows.find(r => r.id === id)));
  }

  // an archetype that trades a feature another one picked, or one the class has, trades already
  clashOf(row: LibraryIndexRow): string | undefined {
    if (this.had().includes(row.id)) return 'taken already';
    const own = list(row.facts?.['replaced features']).map(featureKey);
    const other = this.archetypes().find(a => a.id !== row.id && (this.chosen().includes(a.id) || this.had().includes(a.id))
      && list(a.facts?.['replaced features']).some(r => own.includes(featureKey(r))));
    return other ? `${other.name} replaces ${list(other.facts?.['replaced features']).filter(r => own.includes(featureKey(r))).join(', ')} already` : undefined;
  }

  toggle(row: LibraryIndexRow, on: boolean): void {
    this.chosen.set(on ? [...this.chosen(), row.id] : this.chosen().filter(id => id !== row.id));
  }

  listOf = list;

  async take(): Promise<void> {
    const entry = this.entry();
    if (!entry) return;
    const favored = this.favoredChoices().find(c => c.label === this.favored());
    const result = await takeClassLevel(this.character, this.library, {
      classId: entry.id, archetypes: this.chosen(),
      ...(favored && this.favoredLevel() ? {favored: {bonus: favored.bonus, option: favored.option}} : {}),
      ...(this.characterLevel() && this.rolled() ? {rolledHp: this.rolled()} : {}),
      ...(this.increase() ? {abilityIncrease: this.increase()} : {}),
    });
    if (result.error) {
      this.message.set({kind: 'error', text: [result.error, ...(result.problems || [])].join(' · ')});
      return;
    }
    this.message.set({kind: 'done', text: result.done || `${entry.name} ${this.level() - 1} taken`});
    this.chosen.set([]);
    this.rolled.set(undefined);
    this.increase.set(undefined);
    this.taken.emit(entry.name);
  }

}
