import {Component, computed, effect, inject, input, output, signal} from '@angular/core';
import {ApplyCharacterService} from '../apply-character.service';
import {LibraryService} from '../library/library.service';
import {LibraryEntry} from '../library/library-entry';
import {LibraryIndexRow} from '../library/library-index';
import {listOf, takeFeature, unmetOf} from '../library/library-actions';
import {availableFeats, featsTaken} from '../rules/class-progression';
import {LibraryPickerComponent, PickerFilter} from './library-picker.component';
import {EntryTextComponent} from './entry-text.component';
import {ChoicePickComponent} from './choice-pick.component';

// the feats' types and the traits' categories offered as chips, the commonest first
const FEAT_TYPES = ['Combat', 'Metamagic', 'Item Creation', 'Teamwork', 'Style', 'Critical', 'Story'];
const TRAIT_CATEGORIES = ['Combat', 'Faith', 'Magic', 'Social', 'Race', 'Regional', 'Religion', 'Campaign', 'Family', 'Mount', 'Equipment', 'Drawback'];

// feats, traits and drawbacks of the library taken by hand, one after another: how many feats are owed and the trait
// categories taken (two traits of one category are told), its prerequisites the character doesn't meet (told, never
// refused: a GM may allow it), its picks (left for later when not made), each taken one undo step
@Component({
  selector: 'app-feature-panel',
  imports: [LibraryPickerComponent, EntryTextComponent, ChoicePickComponent],
  templateUrl: './feature-panel.component.html',
  styleUrl: './picker-panel.sass',
})
export class FeaturePanelComponent {
  private library = inject(LibraryService);
  readonly character = inject(ApplyCharacterService);
  readonly kind = input<'feat' | 'trait'>('feat');
  readonly taken = output<string>();

  readonly row = signal<LibraryIndexRow | undefined>(undefined);
  readonly entry = signal<LibraryEntry | undefined>(undefined);
  readonly picks = signal<{[choice: string]: string}>({});
  readonly message = signal<{kind: 'done' | 'error' | 'warn', text: string} | undefined>(undefined);

  constructor() {
    effect(async () => {
      const row = this.row();
      this.picks.set({});
      if (!row) return this.entry.set(undefined);
      this.entry.set(await this.library.get(row.id));
    });
  }

  readonly filters = computed<PickerFilter[]>(() => this.kind() === 'feat'
    ? FEAT_TYPES.map(type => ({label: type, facts: {type}}))
    : TRAIT_CATEGORIES.map(category => ({label: category, facts: {category}})));

  // the entries the character has, by their library ids
  readonly takenIds = computed(() => {
    const raw = this.character.raw();
    const features = this.kind() === 'feat' ? raw.feats || [] : [...(raw.traits || []), ...(raw.drawbacks || [])];
    return features.map(f => f.libraryId).filter((id): id is string => !!id);
  });
  readonly featsLeft = computed(() => availableFeats(this.character.applied()) - featsTaken(this.character.applied()));
  // the trait categories taken, from the library's traits
  private readonly categories = signal<{[id: string]: string}>({});
  readonly status = computed(() => {
    if (this.kind() === 'feat') {
      const left = this.featsLeft();
      return left > 0 ? `${left} feat${left > 1 ? 's' : ''} to pick` : left < 0 ? `${-left} feat${left < -1 ? 's' : ''} more than the character has` : 'every feat is picked';
    }
    const raw = this.character.raw();
    return `${(raw.traits || []).length} trait${(raw.traits || []).length === 1 ? '' : 's'}, ${(raw.drawbacks || []).length} drawback${(raw.drawbacks || []).length === 1 ? '' : 's'}`;
  });
  readonly unmet = computed(() => this.entry()?.kind === 'feat' ? unmetOf(this.character.applied(), this.entry()!.facts?.['prerequisites']) : []);
  // a trait of a category the character has one of already
  readonly sameCategory = computed(() => {
    const entry = this.entry();
    if (entry?.kind !== 'trait') return undefined;
    const category = entry.facts?.['category'];
    const ids = this.takenIds();
    return category && category !== 'Drawback' && Object.entries(this.categories()).some(([id, c]) => ids.includes(id) && c === category) ? String(category) : undefined;
  });

  private readonly readCategories = effect(async () => {
    if (this.kind() !== 'trait') return;
    const ids = this.takenIds();
    const rows = (await this.library.loadIndex()).entries.filter(r => ids.includes(r.id));
    this.categories.set(Object.fromEntries(rows.map(r => [r.id, String(r.facts?.['category'] ?? '')])));
  });

  pick(choice: string, value: string): void {
    this.picks.set({...this.picks(), [choice]: value});
  }

  async take(): Promise<void> {
    const entry = this.entry();
    if (!entry) return;
    const result = await takeFeature(this.character, this.library, {entryId: entry.id, list: listOf(entry), picks: this.picks()});
    if (result.error) {
      this.message.set({kind: 'error', text: [result.error, ...(result.problems || [])].join(' · ')});
      return;
    }
    this.message.set(result.warnings?.length ? {kind: 'warn', text: `${entry.name} taken. ${result.warnings.join(' ')}`} : {kind: 'done', text: `${entry.name} taken`});
    this.picks.set({});
    this.taken.emit(entry.name);
  }
}
