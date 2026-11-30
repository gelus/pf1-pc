import {Component, computed, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ApplyCharacterService} from '../apply-character.service';
import {AbilityModAlgorithm} from '../ability-mod.pipe';
import {setAbilityScores, tableRollsScores} from '../ai/creation';
import {PointBuyWidgetComponent} from '../ai-chat/point-buy-widget.component';
import {ABILITIES} from '../rules/class-progression';
import {POINT_BUY_MAX, POINT_BUY_MIN} from '../rules/point-buy';

// the base ability scores set by hand: a point buy (the chat's widget, at the points the concept gives or 20), or the
// scores entered as they are (rolled, or given by the table). each set is one undo step, by the same code the AI's
// set_ability_scores runs, so the creation's Ability scores step ticks either way
@Component({
  selector: 'app-ability-scores-panel',
  imports: [FormsModule, PointBuyWidgetComponent],
  templateUrl: './ability-scores-panel.component.html',
  styleUrl: './ability-scores-panel.component.sass',
})
export class AbilityScoresPanelComponent {
  readonly character = inject(ApplyCharacterService);
  readonly abilities = ABILITIES;

  // a table that rolls opens on entering them, any other on the point buy
  readonly method = signal<'point buy' | 'entered'>(tableRollsScores(this.character) ? 'entered' : 'point buy');
  readonly message = signal<{kind: 'done' | 'error', text: string} | undefined>(undefined);

  readonly base = computed(() => Object.fromEntries(ABILITIES.map(a => [a, Number(this.character.raw().abilityScores?.[a]) || 10])));
  // the point buy starts from the scores set (each kept within what a point buy allows) and the concept's points
  readonly pointBuyScores = computed(() => Object.fromEntries(ABILITIES.map(a => [a, Math.min(POINT_BUY_MAX, Math.max(POINT_BUY_MIN, this.base()[a]))])));
  readonly budget = computed(() => {
    const said = /(\d+)[\s-]*(point|pt)/i.exec(this.character.raw().creation?.decisions?.['concept'] || '');
    return said ? Number(said[1]) : 20;
  });
  // the scores as entered, and what race and features make of them
  readonly entered = signal<{[ability: string]: number}>({});
  readonly final = computed(() => this.character.applied().abilityScores);

  constructor() {
    this.entered.set({...this.base()});
  }

  setPointBuy(chosen: {scores: {[ability: string]: number}, budget: number}): void {
    this.report(setAbilityScores(this.character, {scores: JSON.stringify(chosen.scores), method: `point buy ${chosen.budget}`}, true));
  }

  setEntered(): void {
    this.report(setAbilityScores(this.character, {scores: JSON.stringify(this.entered()), method: 'rolled'}, true));
  }

  enter(ability: string, value: unknown): void {
    this.entered.update(scores => ({...scores, [ability]: Math.floor(Number(value))}));
  }

  modifier(score: number): string {
    const mod = AbilityModAlgorithm(score);
    return mod >= 0 ? `+${mod}` : `${mod}`;
  }

  private report(result: {done?: unknown, error?: unknown}): void {
    this.message.set(result.error ? {kind: 'error', text: String(result.error)} : {kind: 'done', text: 'Ability scores set'});
    if (!result.error) this.entered.set({...this.base()});
  }
}
