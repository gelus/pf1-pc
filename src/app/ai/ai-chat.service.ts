import {LibraryService} from '../library/library.service';
import {Router} from '@angular/router';
import {CharacterRegistry} from '../character-registry.service';
import {Injectable, InjectionToken, computed, inject, signal} from '@angular/core';
import {ApplyCharacterService} from '../apply-character.service';
import {aiConfig} from './ai-config';
import {AiError, AiInput, AiProvider, AiSession, AiToolCall} from './ai-provider';
import {AiMode, aiModeOf, aiTools, aiToolsFor, runAiTool} from './ai-tools';
import {AiAuthService} from './ai-auth.service';
import {CREATION_STEPS, CreationConversation, PointBuyOffer, answeredInWords, completeCreationStep, completedBy, creationGate, creationOpener, progressOf, startingProgress, suggestionLookup, unfinishedStepNote} from './creation-script';
import {setAbilityScores} from './creation';
import {ABILITIES} from '../rules/class-progression';
import {pointBuyTotal} from '../rules/point-buy';
import {GeminiFirebaseProvider} from './gemini-firebase.provider';
import {PATHS_GUIDE} from './mechanics';
import {ActionResult} from './play-actions';

// the chat with the AI on the sheet: it sends what the player writes, runs the tools the AI asks for against the
// character and sends their results back, until the AI answers. one conversation per character, it starts over when
// another character is opened

export interface ChatMessage {
  role: 'player' | 'ai' | 'tool' | 'action' | 'source' | 'error' | 'pointBuy' | 'pay' | 'next';
  text: string;
  // a player's message: what the AI is sent, when it is more than what the player sees (a point buy they confirmed)
  sent?: string;
  // a point buy the AI suggested (offer_point_buy), for the player to change and confirm in the chat
  pointBuy?: PointBuyOffer & {confirmed?: boolean};
  // the gold a retraining costs (retrain), for the player to pay from the purse in the chat, or not
  pay?: {gp: number, what: string, paid?: boolean};
  // a character to create next, once this one's creation is done (a companion its class feature gave): opened in the
  // chat only when the player clicks, so this one's summary stays in view
  next?: {id: string, name: string};
  // an action: the step of the undo history it made, and whether the chat's undo took it back
  stepId?: number;
  undone?: boolean;
}

// one entry of the conversation's log (exportLog)
export interface TraceEntry {
  at: string;
  // note: what the app told the AI between its rounds (a step it left open)
  kind: 'player' | 'reply' | 'tool' | 'error' | 'note';
  round?: number;
  text?: string;
  toolCalls?: {name: string, args: unknown}[];
  name?: string;
  args?: unknown;
  result?: unknown;
  heldBy?: string;
}

// gives the provider to talk to, null when none is set up (see ai-config.ts). a spec gives a fake one
export const AI_PROVIDER = new InjectionToken<() => AiProvider | null>('AI_PROVIDER', {
  providedIn: 'root',
  factory: () => () => {
    const config = aiConfig();
    return config ? new GeminiFirebaseProvider(config) : null;
  },
});

// the most rounds of tool calls one answer takes before the chat gives up on it (a level up reads, builds and checks)
export const maxToolRounds = 16;

// the tools that only price or offer what the AI suggests, and how often a turn may call each: past that it is trying
// spread after spread (14 point buy prices for one answer) instead of answering
const pricingTools: {[name: string]: number} = {offer_point_buy: 1, price_gear: 3};
// how often one change may be refused in a turn before the AI is stopped (a race set 15 times over): the same
// problems twice over (it is not getting closer), or this many refusals in all. a refusal for new problems is progress
// (a class level refused for three different things got right the fourth time)
export const maxRefusals = 6;
export const maxSameRefusals = 2;

// why a change was refused, short, for the player: its first problem, or its error
// a reply that tells the player something was not made ("I couldn't", "was refused", "no such condition"): one that
// does not, over a change refused, is sent back to say so
const TELLS_REFUSAL = /\b(could ?n[o']t|can ?n[o']t|was ?n[o']t|were ?n[o']t|did ?n[o']t|is ?n[o']t|not (be )?(made|added|set|created|taken|possible)|refused|rejected|failed|unable|no such|problem|error|isn't|aren't|wasn't|couldn't|can't|didn't)/i;

export const refusalOf = (result: object): string | undefined => {
  const {error, problems} = result as {error?: unknown, problems?: unknown};
  if (typeof error !== 'string') return undefined;
  const first = Array.isArray(problems) && typeof problems[0] === 'string' ? problems[0] : error.replace(/^nothing was (changed|added):\s*/i, '');
  const more = Array.isArray(problems) && problems.length > 1 ? ` (+${problems.length - 1} more)` : '';
  return `${first.length > 160 ? `${first.slice(0, 157)}…` : first}${more}`;
};

export const pricedTooOften = (name: string, calls: number): string | undefined =>
  pricingTools[name] !== undefined && calls > pricingTools[name]
    ? `${name} was called ${pricingTools[name] > 1 ? `${pricingTools[name]} times` : 'already'} this turn: the player has it, stop and end your message`
    : undefined;

// what the AI is told at the start of a conversation: the core in every mode, then what the mode needs (see
// aiModeOf). it is sent again with every request, so it is kept short
const corePrompt = [
  'You are the companion of a Pathfinder 1st edition player, inside their character sheet app: you answer questions',
  'about their character and the rules, and change the character with your tools.',
  '',
  'The app works out every number with its own rules engine, from the features of the character (class levels, race,',
  'feats, items, conditions). Never work a number out yourself: read it with the tools, and when you explain one, name',
  'the features it comes from as the tools give them. When a tool gives an error, fix the call and try again, or say',
  'what you could not find.',
  '',
  'Rules questions are Pathfinder 1st edition (not 2nd edition, not D&D); say when a ruling is up to the GM. Look a',
  'rule up (look_up_rules) for two reasons only: the player asks about that rule, or it is about to be added. Suggest',
  'from what you know, never look up to suggest. Several rules at once go in one call (names).',
  'Name and suggest only what Paizo published for Pathfinder 1st edition, never another game\'s (a goliath or a',
  'dragonborn is D&D\'s): what a lookup did not find is not offered as a rule.',
  '',
  'To add something (a feat, trait, item, a buff or condition the rules do not have): look it up first when it is a',
  'published rule (look_up_rules), read get_adjustment_reference once, then create_feature or create_item with',
  'source_url. Every number the rules give goes in adjustments; a bonus that applies only sometimes (one maneuver, one',
  'weapon, vs. fear) is a variant like cmb[grapple], never the plain path. When the lookup finds nothing, ask for a',
  'link; build from your own knowledge only when the player says to go ahead without one. Never mark something looked',
  'up that you did not read. When a check refuses it, fix every problem it lists and call again (never the same call',
  'twice), then say what it adjusts. A refused change did not happen: never tell the player it did.',
  'An item the library has (search_library kind item) is taken with take_item, a potion, scroll or wand with',
  'take_spell_item: their price and weight are the library\'s, and taking never pays (the player has a Pay button).',
  'Where things are: move_item puts one on the character, in a container or at a place (add_place), and the load follows.',
  'Change or remove what the character has with edit_feature, edit_item, remove_feature and remove_item when asked;',
  'read it first (get_feature, get_item) so you keep what should stay.',
  '',
  'Class features from a class page go in add_class_level: each with "gained_at", its numbers as adjustments, and a',
  'number that grows by level in "grows" as the table lists it (never a formula of your own: the app writes it and',
  'gives it back by level to check), and "shown_in" for its section of the sheet (specialAttack, defensiveAbilities;',
  'specialQuality when left out); one the player switches on (studied target, a stance) keeps its entry with "active":',
  'false and the bonuses it turns on. Racial traits take "shown_in" too. A synthesist\'s class feature that applies while',
  'fused with its eidolon (Shielded Meld) has "if": "Fused" on each adjustment. A class feature that is a',
  'choice (a rage power, a bloodline, a bonus feat) is asked for first, then looked up.',
  '',
  'Each round of tool calls is a request against a per-minute limit: call the tools you need together in one round,',
  'and do not call a tool again for what it already gave you.',
  '',
  'Keep answers short, the player is often in the middle of a game. Plain text with short lists, no tables. Check',
  'before you write and never correct yourself in the chat ("wait, ..."); totals (a skill, an attack, the gold left)',
  'come from the tools, never your own sums.',
];

const creationPrompt = [
  '',
  'The character has no class levels: it is being created by a script of steps (the Core Rulebook\'s). Call',
  'get_creation_step and do one step at a time: ask its questions, suggesting answers from what the player said so far',
  'and why, then stop and wait; never make a choice for the player, and call no change before they agreed (it is',
  'refused, and wastes a request). Once they answered, make the step\'s changes and',
  'complete_creation_step with what they decided, which gives the next step: ask its questions in the same message.',
  'Players often answer a step before it comes up (the race with the concept, the name early): then make its changes',
  'without asking again, with player_answer quoting their words. A point buy goes to the player with offer_point_buy, once.',
  'The player sees the steps on the creation bar above the sheet and may do any of them by hand, or open another step',
  'there: get_creation_step gives the step they are at and creationLeft, what is not done yet. Never tell the player the',
  'character is finished: they end the creation with Done on the bar once every step is done.',
  PATHS_GUIDE,
];

const playPrompt = [
  '',
  'During play, change the character with the play actions when the player says what happened (damage, healing,',
  'conditions, a feature turned on or off, uses spent, combat options, spells cast, rest), at once without asking: each',
  'shows in the chat with an undo. Use only the numbers the player gives (they roll and take off damage reduction); ask',
  'for a missing one. After acting, say in a few words what changed from what the action gave back (hp 16 -> 4), never',
  'more. Rules the app does not track (rounds of rage, durations) are up to the player.',
  '',
  'Leveling up goes by a script of steps, as the creation did: when the player wants to level up, call',
  'get_level_up_step and do one step at a time: ask its questions (the class, the hit die they rolled, the favored',
  'class bonus; then ability, skills, feat and spells as the level needs them), suggesting answers, then stop and wait;',
  'never make a choice for the player. Once they answered, make the step\'s changes and complete_level_up_step with',
  'what they decided, which gives the next step. One level per level up: a second is a level up of its own.',
  '',
  'Retraining (a feat, class feature choice, skill ranks, an ability increase, hit points, a spell known, a class',
  'level, an archetype, a racial trait, a language): look the new choice up, then retrain. It is never refused for',
  'time or gold: tell the player the days and the gold it gives back, and that the Pay button takes the gold, and',
  'what the rules say of it (a feat that needed the old one). remove_class_level takes back a level built wrong.',
  '',
  'Changing shape (a polymorph spell, wild shape): build the form once as a condition with form (create_feature),',
  'from the spell\'s page (what it gives at that size, which abilities it allows) and the creature\'s (its attacks,',
  'speeds, senses), then switch it on with set_feature_active when the character changes, off when it ends. One form',
  'is on at a time. The app sets aside the melded gear and the original form\'s attacks, movement and senses.',
];

export const systemPromptFor = (mode: AiMode): string =>
  [...corePrompt, ...(mode === 'creation' ? creationPrompt : playPrompt)].join('\n');

@Injectable({providedIn: 'root'})
export class AiChatService {
  private character = inject(ApplyCharacterService);
  private library = inject(LibraryService);
  private registry = inject(CharacterRegistry);
  private router = inject(Router, {optional: true});
  private providerFactory = inject(AI_PROVIDER);

  readonly auth = inject(AiAuthService);
  readonly messages = signal<ChatMessage[]>([]);
  readonly busy = signal(false);
  // everything the conversation did, for the player to download and look into (or send on): what was asked, what
  // the AI answered and called, and each tool's result in full. kept in the page only, until a new chat
  private trace: TraceEntry[] = [];
  private session?: AiSession;
  // the mode the session's tools and instructions are for, see aiModeOf
  private sessionMode?: AiMode;
  // the player's messages and the creation step last asked, see creation-script.ts
  private conversation: CreationConversation = {playerTurns: 0};
  private provider?: AiProvider | null;
  private characterId?: string;

  // whether there is an AI to talk to, the chat explains how to set one up when there is not
  readonly available = computed(() => {
    this.messages();
    return !!this.currentProvider();
  });

  // the AI answers signed in players only, and no one is: the chat offers to sign in. it starts listening to who is
  // signed in the first time it asks
  readonly signInNeeded = computed(() => {
    this.messages();
    if (!this.currentProvider()?.requiresSignIn) return false;
    void this.auth.start();
    return !this.auth.player();
  });

  private currentProvider(): AiProvider | null {
    if (this.provider === undefined) this.provider = this.providerFactory();
    return this.provider;
  }

  // starts the conversation over, with the provider as it is set up now
  reset(): void {
    this.trace = [];
    this.session = undefined;
    this.sessionMode = undefined;
    this.provider = undefined;
    this.characterId = undefined;
    this.pendingNotes = [];
    this.conversation = {playerTurns: 0};
    this.messages.set([]);
  }

  // the conversation is about one character: another one starts it over
  private forCurrentCharacter(): void {
    const id = this.character.raw().id;
    if (this.characterId !== id) {
      this.reset();
      this.characterId = id;
    }
  }

  // opens the creation of a character with no class levels: the app asks the first question itself (no request to
  // the AI), with what the sheet already has, and the player's answer goes on from there. nothing when the chat
  // already has a conversation or the character has class levels
  startCreation(): void {
    this.forCurrentCharacter();
    // a creation left midway goes on, class levels or not
    const raw = this.character.raw();
    if (this.messages().length || ((raw.classLevels || []).length && !raw.creation)) return;
    this.add({role: 'ai', text: creationOpener(this.character)});
    // the opener asks the concept's question, or those of the step a creation left midway is at: the player's answer
    // to it counts
    const step = this.character.raw().creation?.step ?? startingProgress(this.character.raw()).step;
    this.conversation.asked = {step, turn: this.conversation.playerTurns};
  }

  // sent: what the AI is told, when it is more than the player's words (what the app did for them)
  // byApp: the text shown is the app's, written for the player (a point buy confirmed): it is not the player's words,
  // which the creation's choices are held to (its "Str 17" counted as the player putting a human's +2 on Strength)
  async send(text: string, sent?: string, byApp = false): Promise<void> {
    const shown = text.trim();
    if (!shown || this.busy()) return;
    const question = sent?.trim() || shown;
    this.forCurrentCharacter();
    const provider = this.currentProvider();
    const wasCreating = !!this.character.raw().creation;
    this.add({role: 'player', text: shown, ...(sent ? {sent: question} : {})});
    this.record({kind: 'player', text: question});
    this.conversation.playerTurns++;
    // one message a turn, the app's as nothing (its words are not the player's): a step asked at a turn is read from
    // the messages since that turn, and the app's confirmed point buy left them one behind, so a human's "+2 in wis",
    // answered right after it, was never read and the player was asked three times
    (this.conversation.playerMessages ??= []).push(byApp ? '' : shown);
    if (!provider) {
      this.add({role: 'error', text: 'The AI is not set up yet, see src/app/ai/ai-config.ts'});
      return;
    }
    if (provider.requiresSignIn) {
      await this.auth.start();
      if (!this.auth.player()) {
        this.add({role: 'error', text: 'Sign in to use the AI: it is for the players the owner of the app added.'});
        return;
      }
    }
    this.busy.set(true);
    let widgets: ChatMessage[] = [];
    try {
      // a session started again after one failed goes on from what was said, not from nothing
      const said: {role: 'player' | 'ai', text: string}[] = [];
      // a conversation the app opened (startCreation) begins with the AI's question, Gemini's history with the player
      if (this.messages()[0]?.role === 'ai') said.push({role: 'player', text: '[the player asked to create a character with the AI]'});
      for (const m of this.messages().slice(0, -1)) {
        if (m.role === 'player') said.push({role: 'player', text: m.sent ?? m.text});
        else if (m.role === 'ai') said.push({role: 'ai', text: m.text});
        // what the app did goes on the player's side, as context: written as the AI's, the AI copies it instead of acting
        else if (m.role === 'action') said.push({role: 'player', text: `[the app had done: ${m.text}${m.undone ? ', then the player undid it' : ''}]`});
      }
      // the tools and instructions of the mode the character is in now: a creation that ended goes on as play. a
      // session that can not change them is started again from what was said
      const mode = aiModeOf(this.character.raw());
      const setup = {system: systemPromptFor(mode), tools: aiToolsFor(mode)};
      if (this.session && this.sessionMode !== mode) {
        if (this.session.update) this.session.update(setup);
        else this.session = undefined;
      }
      this.sessionMode = mode;
      this.session ??= provider.startSession({
        ...setup, history: said,
        // waiting out a rate limit shows, so a slow answer does not look stuck
        onStatus: text => this.add({role: 'tool', text}),
      });
      const notes = this.pendingNotes.splice(0);
      let input: AiInput = {kind: 'text', text: notes.length ? `${notes.join('\n')}\n\n${question}` : question};
      const callsOf: {[name: string]: number} = {};
      let heldLookups = 0;
      let waitForPlayer = false;
      // the changes refused this turn, by tool: the same change refused again and again is stopped
      // count: how often; same: how often in a row with the problems of the time before (no progress); last: those
      const refusedOf: {[name: string]: {count: number, same: number, last: string}} = {};
      // the tools that changed the character this turn, and whether the AI was sent back to finish its step
      const changedTools: string[] = [];
      let sentBack = false;
      // the changes refused this turn that no later call of the same tool made: the AI told the player "Hilde is set as
      // an oracle" and "Wren is fully created" over refusals, so a turn ending on one is sent back to say so (once)
      const stillRefused = new Map<string, string>();
      let toldRefused = false;
      for (let round = 0; ; round++) {
        const turn = await this.session.send(input);
        this.record({kind: 'reply', round, text: turn.text, toolCalls: turn.toolCalls.map(c => ({name: c.name, args: c.args}))});
        if (turn.text.trim()) this.add({role: 'ai', text: turn.text.trim()});
        if (!turn.toolCalls.length) {
          // a change refused and never made: the player is told plainly, not told it was done
          if (stillRefused.size && !toldRefused && round < maxToolRounds && !TELLS_REFUSAL.test(turn.text)) {
            toldRefused = true;
            const note = `[app] these changes were refused and nothing of them was made: ${[...stillRefused].map(([name, why]) => `${name} (${why})`).join('; ')}. `
              + 'If your message said or implied they were done, correct it now in one short message: tell the player what was not made and why, '
              + 'and fix it or ask them how to go on.';
            this.record({kind: 'note', text: note});
            input = {kind: 'text', text: note};
            continue;
          }
          // a creation step left open at the end of the turn: the AI finishes it, or asks what is left (once)
          const note = !sentBack && !waitForPlayer ? unfinishedStepNote(this.character, changedTools, turn.text) : undefined;
          if (!note || round >= maxToolRounds) break;
          sentBack = true;
          this.record({kind: 'note', text: note});
          input = {kind: 'text', text: note};
          continue;
        }
        if (round >= maxToolRounds) {
          this.add({role: 'error', text: 'The AI kept looking things up without answering, ask again in other words'});
          this.record({kind: 'error', text: `stopped after ${maxToolRounds} rounds of tool calls`});
          break;
        }
        // one after the other: an action reads the character as the one before it left it
        const results: {call: AiToolCall, result: object}[] = [];
        for (const call of turn.toolCalls) {
          const tool = aiTools.find(t => t.name === call.name);
          const stepBefore = this.character.history.lastStepId();
          // a character being created goes step by step: the creation holds back changes the player did not answer for
          const raw = this.character.raw();
          const progress = progressOf(raw) ?? ((raw.classLevels || []).length ? undefined : startingProgress(raw));
          const held = tool?.changes ? creationGate(progress, call.name, this.conversation, call.args || {}, this.character) : undefined;
          // a lookup to suggest from is held, and after one held the turn's lookups stop: answer with what it knows
          const notLookedUp = call.name !== 'look_up_rules' ? undefined
            : heldLookups > 0 ? {error: 'not looked up: no more lookups this turn. Suggest from what you know, write your answer and end your message'}
            : suggestionLookup(progress, this.conversation, call.args || {});
          if (notLookedUp) heldLookups++;
          callsOf[call.name] = (callsOf[call.name] ?? 0) + 1;
          const tooOften = pricedTooOften(call.name, callsOf[call.name])
            ?? ((refusedOf[call.name]?.same ?? 0) >= maxSameRefusals || (refusedOf[call.name]?.count ?? 0) >= maxRefusals
              ? `${call.name} was refused ${refusedOf[call.name]!.same >= maxSameRefusals ? 'for the same problems again' : `${maxRefusals} times`} this turn: stop calling it. Tell the player plainly what you could not get right (the problems it gave), and ask how to go on`
              : undefined);
          // told to wait for the player's answer, the turn makes no more changes (it tried again and again before)
          // (a change carrying the player's answer of this very turn is no guess: it was refused for words its first
          // call left out, and the player was asked again what they had just said)
          const answersNow = typeof call.args?.['player_answer'] === 'string'
            && answeredInWords(call.args['player_answer'], {...this.conversation, playerMessages: (this.conversation.playerMessages || []).slice(-1)});
          const waiting = waitForPlayer && !answersNow && (tool?.changes || ['complete_creation_step', 'get_creation_step', 'complete_level_up_step', 'get_level_up_step'].includes(call.name))
            ? 'nothing was changed: the player has to answer first. Ask your question and end your message, calling no more tools' : undefined;
          let result: object = waiting ? {error: waiting} : held ? {error: held} : notLookedUp ? notLookedUp : tooOften ? {error: tooOften}
            : await runAiTool(call.name, call.args, {character: this.character, provider, conversation: this.conversation, library: this.library, registry: this.registry});
          const done = (result as {done?: unknown}).done;
          if (tool?.changes && typeof done === 'string') { changedTools.push(call.name); stillRefused.delete(call.name); }
          // (held by the gate it waits for the player's answer: the AI is told that already, and asks)
          else if (tool?.changes && !held && !waiting) {
            const why = refusalOf(result);
            if (why) stillRefused.set(call.name, String(why).slice(0, 200));
          }
          const stepId = this.character.history.lastStepId();
          const found = result as {found?: boolean, url?: string, results?: {found?: boolean, url?: string}[]};
          if (call.name === 'look_up_rules' && found.results) {
            const urls = found.results.filter(r => r.found && r.url).map(r => r.url!);
            if (urls.length) urls.forEach(url => this.add({role: 'source', text: url}));
            else this.add({role: 'tool', text: tool!.label(call.args)});
          } else if (call.name === 'look_up_rules' && found.found && found.url) {
            this.add({role: 'source', text: found.url});
          } else if (call.name === 'offer_point_buy' && (result as {offered?: PointBuyOffer}).offered) {
            this.add({role: 'tool', text: tool!.label(call.args)});
            // shown under the AI's message, the last thing of its answer: it is what the player acts on next
            widgets.push({role: 'pointBuy', text: 'point buy', pointBuy: {...(result as {offered: PointBuyOffer}).offered}});

          } else if (tool?.changes && typeof done === 'string') {
            // undo_last_change makes no step of its own, its message has nothing to undo
            this.add({role: 'action', text: done, ...(stepId !== stepBefore && stepId !== undefined && call.name !== 'undo_last_change' ? {stepId} : {})});
          } else {
            // a change refused says why, so the player sees what the AI is stuck on
            const refused = tool?.changes && !held && !tooOften ? refusalOf(result) : undefined;
            if (refused) {
              const problems = JSON.stringify((result as {problems?: unknown}).problems ?? (result as {error?: unknown}).error);
              const was = refusedOf[call.name];
              refusedOf[call.name] = {count: (was?.count ?? 0) + 1, same: was && was.last === problems ? was.same + 1 : 0, last: problems};
            }
            this.add({role: 'tool', text: `${tool ? tool.label(call.args) : call.name}${refused ? `: refused, ${refused}` : ''}`});
          }
          // a retraining's cost: the chat offers to pay it, under the AI's answer
          const pay = (result as {pay?: {gp: number, what: string}}).pay;
          if (pay && pay.gp > 0) widgets.push({role: 'pay', text: `pay ${pay.gp} gp`, pay: {...pay}});
          // a change that finished its creation step completes it, the AI goes on with the next step it is given
          const completed = progress && typeof done === 'string'
            ? completedBy(this.character, this.conversation, progress.step, call.name, call.args || {}, done) : undefined;
          if (completed) {
            const completedStep = this.character.history.lastStepId();
            this.add({role: 'action', text: String(completed.done), ...(completedStep !== undefined && completedStep !== stepId ? {stepId: completedStep} : {})});
            result = {...result, stepCompleted: completed};
          }
          results.push({call, result});
          const said = (result as {error?: unknown}).error;
          if (typeof said === 'string' && /\bend your message\b/i.test(said)) waitForPlayer = true;
          this.record({kind: 'tool', round, name: call.name, args: call.args, result,
            ...(held ? {heldBy: 'creation gate'} : tooOften ? {heldBy: 'too many calls'} : {})});
        }
        input = {kind: 'toolResults', results};
      }
    } catch (e) {
      // a session that failed midway can not take the results it was waiting for, the next message starts a new one
      this.session = undefined;
      this.add({role: 'error', text: e instanceof AiError ? e.message : `Something went wrong: ${(e as Error).message}`});
      this.record({kind: 'error', text: e instanceof AiError ? e.message : String((e as Error)?.stack || e)});
    } finally {
      widgets.forEach(widget => this.add(widget));
      // a creation that ended with a companion still to create (its class feature's pick made it): offered next
      if (wasCreating && !this.character.raw().creation) this.offerNextCreation();
      this.busy.set(false);
    }
  }

  // the first companion of the character whose own creation is under way (create_companion starts it)
  private offerNextCreation(): void {
    for (const id of this.character.raw().companions || []) {
      const companion = this.registry.serviceFor(id)?.raw();
      if (!companion?.creation) continue;
      this.add({role: 'next', text: `${companion.name}'s creation`, next: {id, name: companion.name || 'the companion'}});
      return;
    }
  }

  // opens a character's creation in the chat (a companion offered next)
  openNext(message: ChatMessage): void {
    if (!message.next || this.busy()) return;
    void this.router?.navigate(['/', message.next.id], {queryParams: {create: 'ai', at: Date.now()}});
  }

  // the player confirmed a point buy in the chat: the app sets the scores (no AI in between), completes the step the
  // creation is at with them (the concept too, when the AI offered it there), and tells the AI to go on
  async confirmPointBuy(message: ChatMessage, scores: {[ability: string]: number}, budget: number): Promise<string | undefined> {
    if (this.busy() || !message.pointBuy || message.pointBuy.confirmed) return undefined;
    const total = pointBuyTotal(scores);
    if (Number.isNaN(total) || total > budget) return `those scores cost ${total} points, more than ${budget}`;
    if (this.character.raw().creation?.step === 'concept') {
      const said = (this.conversation.playerMessages || []).join(' / ').slice(0, 400);
      this.recordAction(completeCreationStep(this.character, this.conversation, {step: 'concept', decisions: said || 'a point buy'}, true));
    }
    const set = setAbilityScores(this.character, {scores: JSON.stringify(scores), method: `point buy ${budget}`}, true);
    if (set.error) return String(set.error);
    this.recordAction(set);
    let completed: ActionResult | undefined;
    if (this.character.raw().creation?.step === 'ability-scores') {
      completed = completeCreationStep(this.character, this.conversation, {step: 'ability-scores', decisions: String(set.done)}, true);
      this.recordAction(completed);
    }
    this.messages.update(messages => messages.map(m => m === message ? {...m, pointBuy: {scores, budget, confirmed: true}} : m));
    const spread = ABILITIES.map(a => `${a[0].toUpperCase()}${a.slice(1)} ${scores[a]}`).join(', ');
    const left = budget - total;
    const next = CREATION_STEPS.find(s => s.id === this.character.raw().creation?.step);
    await this.send(
      `Confirmed my ${budget}-point buy: ${spread}${left ? ` (${left} point${left > 1 ? 's' : ''} left unspent)` : ''}.`,
      `[the player confirmed the point buy in the chat: the app set the base ability scores ${spread} (${total} of ${budget} points)`
      + `${completed?.done ? ' and completed the Ability scores step' : ''}. Do not set or price them again. Say in a sentence `
      + `what was set${next ? `, then go on with "${next.title}": ${JSON.stringify((completed as {next?: unknown})?.next ?? next.ask)}` : ''}]`,
      true,
    );
    return undefined;
  }

  private record(entry: Omit<TraceEntry, 'at'>): void {
    // a copy: the results are objects the tools may hand out again
    let copy: Omit<TraceEntry, 'at'>;
    try { copy = JSON.parse(JSON.stringify(entry)); } catch { copy = {kind: entry.kind, text: String(entry.text ?? '')}; }
    this.trace.push({at: new Date().toISOString(), ...copy});
  }

  // the conversation's log as a file to save: the character it was about, the AI, the mode it ended in, and every
  // entry. no keys or tokens are in it, only what the chat and its tools said
  exportLog(): string {
    const raw = this.character.raw();
    return JSON.stringify({
      exported: new Date().toISOString(),
      provider: this.provider?.name ?? null,
      character: {id: raw.id, name: raw.name, mode: aiModeOf(raw), creationStep: raw.creation?.step ?? null},
      messages: this.messages().map(({role, text, sent}) => ({role, text, ...(sent ? {sent} : {})})),
      trace: this.trace,
    }, null, 2);
  }

  // a change the app made itself, shown with its undo like the AI's
  private recordAction(result: ActionResult): void {
    this.record({kind: 'tool', name: 'app (point buy confirmed)', result});
    if (typeof result.done !== 'string') return;
    const stepId = this.character.history.lastStepId();
    this.add({role: 'action', text: result.done, ...(stepId !== undefined ? {stepId} : {})});
  }

  // whether the chat can still undo the action of a message: it is the last change to the character
  canUndo(message: ChatMessage): boolean {
    return message.stepId !== undefined && !message.undone && this.character.history.lastStepId() === message.stepId;
  }

  undo(message: ChatMessage): void {
    if (!this.canUndo(message)) return;
    this.character.undo();
    this.messages.update(messages => messages.map(m => m === message ? {...m, undone: true} : m));
    // the AI read the character before the undo, it hears of it with the next message
    this.pendingNotes.push(`(the player undid: ${message.text})`);
  }

  private pendingNotes: string[] = [];

  private add(message: ChatMessage): void {
    this.messages.update(messages => [...messages, message]);
  }
}
