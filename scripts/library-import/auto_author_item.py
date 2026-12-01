# drafts the authoring of a category's items of one book its authoring file lacks (author/item/<category>/<book>.json):
# each by name, and for an item with effects (a magic item, a quality) what draft_adjustments.py reads of its
# description in the rules' fixed forms ("+2 competence bonus on Perception checks", "darkvision 60 feet"), as its
# feature, marked drafted. the library's checks then say what the hand has left to write
#   python3 -I auto_author_item.py <category> <book>
import glob, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from book_code import BOOKS
from draft_adjustments import draft
category, book = sys.argv[1], sys.argv[2]
EFFECTS = {'wondrous', 'ring', 'rod', 'staff', 'specific-weapon', 'specific-armor', 'weapon-ability', 'armor-ability'}


def book_of(item):
    noticed = [s for s in item['sources'] if s['book'] in BOOKS]
    return next((s for s in noticed if s['book'] == 'core-rulebook'), noticed[0] if noticed else None)


def description_of(item):
    m = re.search(r'\*\*Description\*\*\s*(.*?)(?=\n\*\*Construction\*\*|\Z)', item['text'], re.S)
    return (m.group(1) if m else re.sub(r'^.*?\n\n', '', item['text'], count=1, flags=re.S)).strip()


where = os.path.join(HERE, 'author', 'item', category, f'{book}.json')
os.makedirs(os.path.dirname(where), exist_ok=True)
author = json.load(open(where)) if os.path.exists(where) else {}
made = drafted = 0
# keyed as gen_item.py keys them: by name, or by the parsed file's name when the book has two items of that name
mine = [(os.path.basename(p)[:-5], json.load(open(p))) for p in sorted(glob.glob(os.path.join(HERE, 'parsed', 'item', category, '*.json')))]
mine = [(stem, i) for stem, i in mine if (book_of(i) or {}).get('book') == book]
names = [i['name'] for _, i in mine]
for stem, item in mine:
    key = stem if names.count(item['name']) > 1 else item['name']
    if key in author: continue
    entry = {}
    if category in EFFECTS:
        text = description_of(item)
        adj, choices = draft(text)
        if adj:
            feature = {'name': item['name'], 'description': text, 'adjustments': adj}
            entry = {'drafted': True, 'data': {'ability': {'features': [feature]}} if category.endswith('-ability') else {'features': [feature]}}
            if choices: entry['choices'] = choices
            drafted += 1
    author[key] = entry; made += 1
with open(where, 'w') as fh: fh.write(json.dumps(dict(sorted(author.items())), indent=1, ensure_ascii=False) + '\n')
print(f'{category} {book}: {made} drafted ({drafted} with adjustments read), {len(author)} in all')
