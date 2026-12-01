# Library import

How the library's entries (`public/library/`) are written from the rules pages. Nothing in an entry is written from
memory: the rules text, sources and what a trait replaces are read from the page verbatim, and only the judgment
(adjustments, where a feature shows, choices, examples) is authored by hand.

- `html2text.py` reads an Archives of Nethys page as text.
- `parse_race.py <page.txt> <books.json>` reads a race page into its standard traits, alternate racial traits (with
  what they replace) and favored class options, each with its source. Only books whose OGL notice is in
  `public/library/books.json` are kept; the rest are listed as skipped.
- `books.py` reads the section 15 notices of Paizo's OGL page (legacy.aonprd.com/openGameLicense.html) into
  `books.json`.
- `rules_pages.py` reads (and caches in `.pages/`) the spell and feat pages an entry refers to: the spells of a
  spell-like ability, the feat a trait grants.
- `gen_race.py <parsed> <author> public/library` writes a race's entries from its parse (`parsed/`) and its authoring
  file (`author/`). An item of the page the authoring file lacks, or one it has that the page doesn't, stops it.

- `auto_author_race.py <race>` drafts the items of a race's page its authoring file lacks (a book whose notice was
  added): each on the sheet, no adjustments. The library spec then flags those whose text gives numbers;
  `flagged_race.py <race>` prints them with their text (from `.pages/race-problems.txt`, the spec's race lines), and
  `patch_race.py <race> <patch.json>` merges what is written for them (`--where-present` for a patch of
  traits several races share). A favored class option is keyed by its class, or by its class and the start of its text
  when the class has several. An alternate the race can't take as its page says is left out with `"skip": "<reason>"`.
- An authored spell-like ability may leave its spells to a choice: `{"sla": {"spells": [{"choice": "cantrips",
  "level": 0, "uses": 1}]}}` with the entry's choice `{"id": "cantrips", "kind": "spell", "list": "druid", "level": 0,
  "count": 3}`. A feat or trait taken for a pick that names no path is named with it: `"as": "Improved Critical
  ({choice:weapon})"`.
- `book_code.py` gives a source's book code as `books.json` keys it, whatever spelling of the title the page uses.

Traits and feats, by book (only books with a notice):

- `parse_traits.py` reads the Archives of Nethys trait lists (`.pages/traits/`, one page a category) into
  `parsed/trait/`; `fetch_feats.py` reads every feat's page (the feat list, `.pages/feat-list.html`) and
  `parse_feat.py` reads them into `parsed/feat/`. Both cut the site's book marks ("emotionUM") and editor's notes.
- `auto_author_trait.py <book>` / `auto_author_feat.py <book>` draft the book's authoring file (`author/trait/`,
  `author/feat/`) with every item it lacks; `gen_trait.py <book>` / `gen_feat.py <book>` write the entries.
- `draft_flagged.py <kind> <book> [--all]` writes what `draft_adjustments.py` reads of the flagged items' text (the
  rules' fixed forms: "+1 trait bonus on Bluff and Diplomacy checks", "... to notice traps or ambushes", "one of these
  skills (your choice) is a class skill", and with no signed number "darkvision 60 feet", "DR 5/magic", "fire
  resistance 10", "immune to poison", "a fly speed of 60 feet (good)"); an item whose text gives no number is told so
  in its description. It reads only sentences about the one who has the feature (not an ally's, an animal
  companion's, a weapon's or, for a feat, the target's), and leaves a text with a pick ("choose one of the following")
  to the hand, who writes it as a choice. The rest
  is written by hand: `patch_items.py <kind> <patch.json>` (by slug or name, in whichever book has it).
  The drafter only reads the plainest forms: a bonus with words after it (a pick, an option the character "can choose
  to" take) is left for the hand, and a flagged item is noted as giving no number only when its text has none.
- `classify_noted.py <kind>` notes "no path:" on the flagged items whose every number is other creatures' or an
  action's taken at the table; a style, a stance or a plain bonus of its own is left for the hand.

A patch is a scratch file of corrections by name, merged once into the authoring files that hold those items and
then thrown away: the authoring files are the source, and git their history. Patches are not kept.

To change an entry, edit its authoring file and run `gen_race.py` again, then `npm run library` and `npm test`: the
library spec holds every entry to the validator, the AI's own checks, its text and its examples on the engine.

Fetching a race page:

    curl -sL -A "Mozilla/5.0" -o .pages/dwarf.html "https://aonprd.com/RacesDisplay.aspx?ItemName=Dwarf"
    python3 -I html2text.py .pages/dwarf.html > .pages/dwarf.txt
    python3 -I parse_race.py .pages/dwarf.txt ../../public/library/books.json > parsed/dwarf.parsed.json

Spells, by book (only books with a notice):

- `fetch_spells.py` reads every spell's page (the spell list, `.pages/spell-list.html`), `parse_spell.py` reads them
  into `parsed/spell/` (school, each class's level, the statistics and text, verbatim; a "sorcerer/wizard 3" is both).
  A page shows a family of spells, the base one first (Restoration, then its Greater and Lesser; Summon Monster 1 to
  9): each page is read for the section headed with the name it was fetched for. A numbered spell is also named in
  Roman numerals ("Summon Monster 2" is "Summon Monster II"), `gen_spell.py`'s aliases.
- A spell's book is its first source with a notice: a notice added later (the Archives of Nethys' licenses) can make
  an earlier book its own. `gen_spell.py` then stops on it ("authored but not of the book"): move its authoring.
- `auto_author_spell.py <book>` drafts the book's authoring file (`author/spell/<book>.json`, by spell name): the
  effect its text gives in the rules' fixed forms (`draft_adjustments.py`), and a note on a spell whose every number is
  its damage, healing, DCs or saves against it. `--redo` drafts again what the drafter wrote, keeping the hand's.
  `gen_spell.py <book>` writes the entries; `check_spells.py <book>` finds most of what the library spec would.
- A spell's effect is what it does to the creature it affects, as a condition its cast puts on: its adjustments, the
  same paths as a feature's. Its bonuses with their types (Bless: `attackRollBonus` morale +1 and
  `savingThrowBonus[fear]` morale +1); a debuff's penalties as negative numbers (Bane: `attackRollBonus` -1); what
  grows with caster level as a formula of `{casterLevel}` (Shield of Faith: `"min(5, 2 + floor({casterLevel} / 6))"`
  deflection); a form's or a size's numbers (`size` set, size bonuses to abilities, `natural armor`); a speed
  (`speed.climb` set). A pick the spell leaves (Beast Shape's size, Bestow Curse's curse) is a choice of sets
  (`"{choice:size}": {"small": {...}, "medium": {...}}`) with an example picking one.
- Every signed number its text gives is held by its effect or named in its note. A number that is no effect on the
  creature it affects (damage, healing, a DC, the target's save against it, the hit points or attacks of what it
  creates, an area's numbers) is noted: `descriptionOnly` starting "no path:" when the spell has no effect, else a note
  naming the number ("+2, +1 more for every six caster levels, +5 at most").

Items (library-items.ts), by category:

- `item_pages.py` is what the item parsers share: a page fetched and cached (`.pages/items/`), its text as the library
  keeps it (book marks cut), its sources, statistics, numbers, weights and prices, and a parsed item written to
  `parsed/item/<category>/<slug>.json` (an item of no book with a notice is left out).
- The parsers read the Archives of Nethys lists and every item's page, each rerunnable from the cache:
  `parse_items_arms.py` (weapon, armor, shield, material), `parse_items_gear.py` (gear),
  `parse_items_magic_arms.py` (weapon-ability, armor-ability, specific-weapon, specific-armor),
  `parse_items_magic.py` (wondrous, ring, rod, staff). A page pricing several items (a backpack's kinds, a cloak's
  grades) is one item with `variants`.
- `gen_item.py <category> <book>` writes the entries of a category's items of one book from their parse and the
  authoring file (`author/item/<category>/<book>.json`, by name): the page's numbers give the data (a weapon's table
  row, armor's, a price, variants as grades), the authoring adds what only judgment gives (features, a material's or
  special ability's rules, a specific item's base and parts, choices, examples) and puts the rest right. An item is
  the Core Rulebook's when it is among its sources, else its first book's with a notice.
