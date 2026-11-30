import {Component, input, signal} from '@angular/core';
import {ChatMarkdownComponent} from '../ai-chat/chat-markdown.component';
import {LibraryEntry} from '../library/library-entry';
import {bookName} from './library-picker.component';

// an entry of the library as the player reads it before taking it: its name, its book and page, and its rules text
// (markdown, folded after its first lines when long)
@Component({
  selector: 'app-entry-text',
  imports: [ChatMarkdownComponent],
  template: `
    <header class="entry__head">
      <h3 class="entry__name">{{entry().name}}</h3>
      <span class="pf-small pf-muted">{{bookName(entry().source.book)}}@if (entry().source.page) { p. {{entry().source.page}} }</span>
    </header>
    <div class="entry__text" [class.folded]="folded() && entry().text.length > 900">
      <app-chat-markdown [text]="entry().text"></app-chat-markdown>
    </div>
    @if (entry().text.length > 900) {
      <button type="button" class="pf-btn pf-btn--quiet pf-btn--sm" (click)="folded.set(!folded())">{{folded() ? 'Read all' : 'Fold'}}</button>
    }`,
  styleUrl: './entry-text.component.sass',
})
export class EntryTextComponent {
  readonly entry = input.required<LibraryEntry>();
  readonly folded = signal(true);
  readonly bookName = bookName;
}
