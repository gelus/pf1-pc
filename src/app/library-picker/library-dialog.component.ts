import {Component, HostListener, computed, input, output} from '@angular/core';
import {RacePanelComponent} from './race-panel.component';
import {ClassPanelComponent} from './class-panel.component';
import {FeaturePanelComponent} from './feature-panel.component';
import {ItemPanelComponent} from './item-panel.component';

export type LibraryPanelKind = 'race' | 'class' | 'feat' | 'trait' | 'item';

// a picker panel in a dialog of its own, opened from the creation bar or the sheet. the panels are plain components,
// so a full-page creation flow or the level up can hold them inline instead
@Component({
  selector: 'app-library-dialog',
  imports: [RacePanelComponent, ClassPanelComponent, FeaturePanelComponent, ItemPanelComponent],
  template: `
    <div class="pf-scrim library-scrim" (click)="$event.target === $event.currentTarget ? closed.emit() : null">
      <div class="pf-dialog library-dialog" role="dialog" aria-modal="true" aria-labelledby="library-dialog-title">
        <div class="library-dialog__head">
          <h2 class="pf-dialog__title" id="library-dialog-title">{{title()}}</h2>
          <button type="button" class="pf-btn pf-btn--quiet pf-btn--sm" aria-label="Close" (click)="closed.emit()">✕</button>
        </div>
        <div class="library-dialog__body">
        @switch (kind()) {
          @case ('race') { <app-race-panel (taken)="closed.emit()"></app-race-panel> }
          @case ('class') { <app-class-panel></app-class-panel> }
          @case ('feat') { <app-feature-panel kind="feat"></app-feature-panel> }
          @case ('trait') { <app-feature-panel kind="trait"></app-feature-panel> }
          @case ('item') { <app-item-panel></app-item-panel> }
        }
        </div>
      </div>
    </div>`,
  styleUrl: './library-dialog.component.sass',
})
export class LibraryDialogComponent {
  readonly kind = input.required<LibraryPanelKind>();
  readonly closed = output<void>();
  readonly title = computed(() => ({race: 'Pick a race', class: 'Add a class level', feat: 'Pick feats', trait: 'Pick traits and drawbacks', item: 'Take items'})[this.kind()]);

  @HostListener('document:keydown.escape')
  escape(): void {
    this.closed.emit();
  }
}
