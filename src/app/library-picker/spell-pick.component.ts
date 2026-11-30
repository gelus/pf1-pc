import {Component, computed, effect, inject, input, output, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {LibraryService} from '../library/library.service';
import {LibraryIndexRow} from '../library/library-index';
import {SpellData, spellPicksOf} from '../library/library-entry';
import {Spell} from '../interfaces/character.interface';
import {TipDirective} from '../tip/tip.directive';

// spells picked from the library's, of a list at a level, as many as a pick takes (Fey Magic's three 0-level druid
// spells): a search that drops a list of the spells it finds, each hovered for its rules and statistics, and those
// picked as chips to take back. the pick is made once there are enough
@Component({
  selector: 'app-spell-pick',
  imports: [FormsModule, TipDirective],
  templateUrl: './spell-pick.component.html',
  styleUrl: './spell-pick.component.sass',
})
export class SpellPickComponent {
  private library = inject(LibraryService);

  readonly label = input('');
  readonly list = input<string | undefined>(undefined);
  readonly level = input<number | undefined>(undefined);
  readonly count = input<number | undefined>(undefined);
  readonly value = input<string | undefined>(undefined);
  readonly picked = output<string>();

  readonly text = signal('');
  readonly open = signal(false);
  readonly chosen = signal<string[]>([]);
  readonly needed = computed(() => this.count() ?? 1);
  private readonly rows = signal<LibraryIndexRow[]>([]);
  // each spell as its entry writes it, read as the list is shown, for its tooltip
  private readonly spells = signal<{[name: string]: Spell}>({});

  readonly found = computed(() => {
    const words = this.text().trim().toLowerCase();
    return this.rows().filter(r => !this.chosen().includes(r.name) && (!words || r.name.toLowerCase().includes(words)));
  });

  constructor() {
    effect(async () => {
      const list = (this.list() || '').toLowerCase();
      const level = this.level();
      const rows = await this.library.search({kind: 'spell', limit: 3000, ...(list && level !== undefined ? {facts: {levels: `${list} ${level}`}} : {})});
      // "druid 1" is in "druid 10"'s words too: held to the list's own level
      const own = rows.filter(r => !list || level === undefined
        || String(r.facts?.['levels'] ?? '').split(',').some(l => l.trim().toLowerCase() === `${list} ${level}`));
      this.rows.set(own);
      // a list of one level is a few dozen spells, read once and kept by the library
      const read = await Promise.all(own.slice(0, 400).map(r => this.library.get(r.id)));
      this.spells.set(Object.fromEntries(read.filter(e => e?.kind === 'spell').map(e => [e!.name, (e!.data as SpellData).spell as unknown as Spell])));
    });
    effect(() => this.chosen.set(spellPicksOf(this.value() || '')));
  }

  // the rules of a spell, and its statistics as a line above them
  describe = (name: string): string => this.spells()[name]?.description || '';
  stats(name: string): string {
    const spell = this.spells()[name];
    if (!spell) return '';
    const level = this.list() && this.level() !== undefined ? `${this.list()} ${this.level()}` : '';
    return [
      [spell.school + (spell.subSchool ? ` (${spell.subSchool})` : ''), level].filter(Boolean).join(', '),
      `casting time ${spell.castingTime}`, `components ${(spell.components || []).join(', ')}`, `range ${spell.range}`,
      spell.target ? `target ${spell.target}` : '', `duration ${spell.duration}`, `save ${spell.savingThrow}`,
      `spell resistance ${spell.spellResistance ? 'yes' : 'no'}`,
    ].filter(Boolean).join(' · ');
  }

  add(name: string): void {
    if (this.chosen().length >= this.needed() || this.chosen().includes(name)) return;
    const next = [...this.chosen(), name];
    this.chosen.set(next);
    this.text.set('');
    if (next.length === this.needed()) {
      this.open.set(false);
      this.picked.emit(next.join(', '));
    }
  }

  remove(name: string): void {
    this.chosen.set(this.chosen().filter(n => n !== name));
  }
}
