import {Component, computed, inject, input, model, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ApplyCharacterService} from '../apply-character.service';
import {LibraryService, searchIndex} from '../library/library.service';
import {LibraryIndex, LibraryIndexRow, LibraryKind} from '../library/library-index';
import {unmetOf} from '../library/library-actions';

// a filter the picker offers as a chip: a feat's type, a trait's category
export interface PickerFilter {
  label: string;
  facts?: {[fact: string]: string};
  tags?: string[];
  // ids starting with one of these (an item category's: "item/weapon/")
  prefixes?: string[];
}

// the book an entry is from, in words: core-rulebook is Core Rulebook
export const bookName = (code: string | undefined): string =>
  (code || '').split('-').map(word => word ? word[0].toUpperCase() + word.slice(1) : word).join(' ');

// a list of the library's entries of a kind to pick one from: words of a name, chips to narrow it, each row with its
// book and tags, and for a feat the prerequisites the character doesn't meet (told, never hidden unless asked: a GM may
// allow it). the panel that holds it shows the entry picked and takes it (race-panel, class-panel, feature-panel)
@Component({
  selector: 'app-library-picker',
  imports: [FormsModule],
  templateUrl: './library-picker.component.html',
  styleUrl: './library-picker.component.sass',
})
export class LibraryPickerComponent {
  private library = inject(LibraryService);
  private character = inject(ApplyCharacterService);

  readonly kind = input.required<LibraryKind>();
  // facts every row must hold ({"race": "Dwarf"})
  readonly facts = input<{[fact: string]: string} | undefined>(undefined);
  // the ids it lists at all, by their start (the items taken whole, not a material or special ability alone)
  readonly prefixes = input<string[] | undefined>(undefined);
  readonly filters = input<PickerFilter[]>([]);
  // ids shown as taken already (a feat the character has)
  readonly taken = input<string[]>([]);
  readonly selected = model<LibraryIndexRow | undefined>(undefined);

  readonly text = signal('');
  readonly filter = signal<PickerFilter | undefined>(undefined);
  readonly qualifiedOnly = signal(false);
  private readonly index = signal<LibraryIndex | undefined>(undefined);
  readonly loading = computed(() => !this.index());
  readonly LIMIT = 100;

  constructor() {
    this.library.loadIndex().then(index => this.index.set(index));
  }

  // the rows found, each with what the character lacks for it
  readonly rows = computed(() => {
    const index = this.index();
    if (!index) return [];
    const chip = this.filter();
    const found = searchIndex(index, {
      text: this.text(), kind: this.kind(), facts: {...(this.facts() || {}), ...(chip?.facts || {})}, tags: chip?.tags,
      prefixes: chip?.prefixes ?? this.prefixes(),
      limit: this.qualifiedOnly() ? 2000 : this.LIMIT,
    });
    const applied = this.character.applied();
    const rows = found.map(row => ({row, unmet: row.kind === 'feat' ? unmetOf(applied, row.facts?.['prerequisites']) : []}));
    return (this.qualifiedOnly() ? rows.filter(r => !r.unmet.length) : rows).slice(0, this.LIMIT);
  });

  readonly bookName = bookName;
  isTaken = (row: LibraryIndexRow): boolean => this.taken().includes(row.id);
  toggleFilter(chip: PickerFilter): void {
    this.filter.set(this.filter() === chip ? undefined : chip);
  }
}
