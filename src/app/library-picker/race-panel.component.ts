import {Component, computed, effect, inject, output, signal} from '@angular/core';
import {ApplyCharacterService} from '../apply-character.service';
import {LibraryService, nameKey} from '../library/library.service';
import {LibraryEntry, RaceData} from '../library/library-entry';
import {LibraryIndexRow} from '../library/library-index';
import {takeRace} from '../library/library-actions';
import {featureKey} from '../utils/classlevel.class';
import {LibraryPickerComponent} from './library-picker.component';
import {EntryTextComponent} from './entry-text.component';
import {ChoicePickComponent} from './choice-pick.component';
import {TipDirective} from '../tip/tip.directive';

const list = (value: string | string[] | undefined): string[] => Array.isArray(value) ? value : value ? [value] : [];

// a race of the library taken by hand: the race, its alternate racial traits (each in place of the traits it
// replaces, two that replace the same one never together), its picks (a human's +2, left for later when not made), and
// its favored class options to read. taking it is one undo step, a race the character had replaced
@Component({
  selector: 'app-race-panel',
  imports: [LibraryPickerComponent, EntryTextComponent, ChoicePickComponent, TipDirective],
  templateUrl: './race-panel.component.html',
  styleUrl: './picker-panel.sass',
})
export class RacePanelComponent {
  private library = inject(LibraryService);
  readonly character = inject(ApplyCharacterService);
  readonly taken = output<string>();

  readonly row = signal<LibraryIndexRow | undefined>(undefined);
  readonly entry = signal<LibraryEntry | undefined>(undefined);
  readonly alternates = signal<LibraryIndexRow[]>([]);
  readonly chosen = signal<string[]>([]);
  private readonly chosenEntries = signal<LibraryEntry[]>([]);
  readonly alternateEntries = signal<{[id: string]: LibraryEntry}>({});
  readonly picks = signal<{[choice: string]: string}>({});
  readonly message = signal<{kind: 'done' | 'error', text: string} | undefined>(undefined);

  constructor() {
    // the race picked: its entry and alternate racial traits, the last race's picks dropped
    effect(async () => {
      const row = this.row();
      this.chosen.set([]);
      this.picks.set({});
      this.message.set(undefined);
      if (!row) return this.entry.set(undefined);
      const entry = await this.library.get(row.id);
      this.entry.set(entry);
      // the race's own: a search for the elf's finds the half-elf's too
      const found = entry ? await this.library.search({kind: 'racial-trait', facts: {race: entry.name}, limit: 1000}) : [];
      const own = found.filter(a => nameKey(String(a.facts?.['race'] ?? '')) === nameKey(entry!.name));
      this.alternates.set(own);
      // each alternate's text, for its tooltip and for the racial traits once it is picked
      const read = await Promise.all(own.map(a => this.library.get(a.id)));
      this.alternateEntries.set(Object.fromEntries(read.filter((e): e is LibraryEntry => !!e).map(e => [e.id, e])));
    });
    effect(async () => {
      const ids = this.chosen();
      const entries = await Promise.all(ids.map(id => this.library.get(id)));
      this.chosenEntries.set(entries.filter((e): e is LibraryEntry => !!e));
    });
  }

  // the race the character has, from the library
  readonly takenRace = computed(() => this.character.raw().race.libraryId ? [this.character.raw().race.libraryId!] : []);
  readonly data = computed(() => this.entry()?.data as RaceData | undefined);
  // the race's traits as taking it would give them: the standard ones, each greyed out when an alternate picked replaces
  // it (and by which), then the alternates picked, with their text
  readonly traits = computed(() => {
    const picked = this.alternates().filter(a => this.chosen().includes(a.id));
    const replacedBy = (name: string) => picked.find(a => list(a.facts?.['replaces']).some(r => featureKey(r) === featureKey(name)))?.name;
    return [
      ...(this.data()?.features || []).map(f => ({name: f.name, description: f.description, replacedBy: replacedBy(f.name), alternate: false})),
      ...picked.map(a => ({name: a.name, description: this.describe(a), replacedBy: undefined, alternate: true})),
    ];
  });

  // an alternate racial trait's rules, as its entry gives them
  describe(row: LibraryIndexRow): string {
    const entry = this.alternateEntries()[row.id];
    return (entry?.data as {feature?: {description?: string}} | undefined)?.feature?.description || entry?.text || '';
  }
  // the choices to pick: the race's own and those of the alternates picked
  readonly choices = computed(() => [...(this.entry()?.choices || []), ...this.chosenEntries().flatMap(e => e.choices || [])]);

  // an alternate that replaces a trait another one picked replaces already
  clashOf(row: LibraryIndexRow): string | undefined {
    const own = list(row.facts?.['replaces']).map(featureKey);
    const other = this.alternates().find(a => a.id !== row.id && this.chosen().includes(a.id)
      && list(a.facts?.['replaces']).some(r => own.includes(featureKey(r))));
    return other ? `both replace ${list(row.facts?.['replaces']).join(', ')}: ${other.name} is picked` : undefined;
  }

  toggle(row: LibraryIndexRow, on: boolean): void {
    this.chosen.set(on ? [...this.chosen(), row.id] : this.chosen().filter(id => id !== row.id));
  }

  pick(choice: string, value: string): void {
    this.picks.set({...this.picks(), [choice]: value});
  }

  listOf = list;
  readonly Object = Object;

  async take(): Promise<void> {
    const entry = this.entry();
    if (!entry) return;
    const result = await takeRace(this.character, this.library, {raceId: entry.id, alternates: this.chosen(), picks: this.picks()});
    if (result.error) {
      this.message.set({kind: 'error', text: [result.error, ...(result.problems || [])].join(' · ')});
      return;
    }
    this.message.set({kind: 'done', text: `${entry.name} taken`});
    this.taken.emit(entry.name);
  }
}
