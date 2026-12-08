# writes the library entries of a category's items from one book (public/library/item/<category>/<slug>.json):
# from each item's page as the item parsers read it (parsed/item/<category>/, its text, sources, facts and stats,
# verbatim) and the authoring file (author/item/<category>/<book>.json: what only judgment gives, by the item's name:
# its features, a material's or special ability's rules, a specific item's base and parts, choices, examples).
#   python3 -I gen_item.py <category> <book> [out]
# what the page's numbers give is written from its stats (a weapon's table row, armor's, a price, a weight, a
# quality's bonus, variants as grades); the authoring adds to it or puts it right (a key of its "data" replaces the
# one read). an item is the book's when the Core Rulebook is among its sources and the book is it, else when its first
# source with a notice is the book. an item of the book the authoring file lacks, or one it has that isn't the
# book's, stops it: nothing is written from memory
import glob, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from book_code import BOOKS
from item_pages import slug
from entry_parts import extras

category, book = sys.argv[1], sys.argv[2]
out = sys.argv[3] if len(sys.argv) > 3 else os.path.join(HERE, '..', '..', 'public', 'library')
WHOLE = {'weapon', 'armor', 'shield', 'gear', 'wondrous', 'ring', 'rod', 'staff', 'specific-weapon', 'specific-armor'}


def book_of(item):
    noticed = [s for s in item['sources'] if s['book'] in BOOKS]
    return next((s for s in noticed if s['book'] == 'core-rulebook'), noticed[0] if noticed else None)


# each with its parsed file's own name as its slug: two items of one name (the Core Rulebook's tent and Ultimate
# Equipment's) are two files, the second named for its book by the parser
items = [dict(i, _slug=os.path.basename(p)[:-5]) for p, i in ((p, json.load(open(p))) for p in sorted(glob.glob(os.path.join(HERE, 'parsed', 'item', category, '*.json'))))
         if (book_of(i) or {}).get('book') == book]
# the authoring keys an item by its name, or by its slug when the book has two of that name
named = {}
for i in items: named.setdefault(i['name'], []).append(i)
for i in items: i['_key'] = i['_slug'] if len(named[i['name']]) > 1 else i['name']
where = os.path.join(HERE, 'author', 'item', category, f'{book}.json')
author = json.load(open(where)) if os.path.exists(where) else {}
missing = [i['_key'] for i in items if i['_key'] not in author]
extra = sorted(set(author) - {i['_key'] for i in items})
if missing or extra:
    print('not written:', *(f'no authoring: {m}' for m in missing), *(f'authored but not of the book: {e}' for e in extra), sep='\n  ')
    sys.exit(1)


def read_data(item):
    """what the page's numbers give, in the shape of library-items.ts ItemData"""
    s = item.get('stats') or {}
    data = {'category': category}
    if category in WHOLE:
        if s.get('price') is not None: data['price'] = s['price']
        if s.get('weight') is not None: data['weight'] = s['weight']
        if s.get('slot'): data['slot'] = s['slot']
    if category == 'weapon':
        w = {**({'proficiency': s['proficiency']} if s.get('proficiency') in ('simple', 'martial', 'exotic') else {}), 'use': s['use'], 'damage': (s.get('damage') or {}).get('medium') or '',
             'critical': s.get('critical') or '', 'damageType': s.get('damageType') or '', 'groups': s.get('groups') or [],
             'special': s.get('special') or []}
        if s.get('range'): w['range'] = s['range']
        if s.get('thrown'): w['thrown'] = True
        if s.get('bundle'): w['bundle'] = s['bundle']
        if s.get('double'): w['double'] = s['double']
        # "you can use the Weapon Finesse feat to apply your Dexterity modifier ... with a rapier", "a wielder with Weapon
        # Finesse can apply her Dexterity modifier": a weapon it works with, light or not
        if w['use'] != 'light' and re.search(r"Weapon Finesse\b[^.]*\bDexterity\b", item['text']) and not re.search(r"\b(can(not|'t|’t)|not)\b[^.]*\bWeapon Finesse\b", item['text']):
            w['finesse'] = True
        data['weapon'] = w
    if category in ('armor', 'shield'):
        a = {'category': s['category'], 'bonus': s['bonus'], 'acp': s.get('acp') or 0, 'asf': s.get('asf') or 0}
        if s.get('maxDex') is not None: a['maxDex'] = s['maxDex']
        if category == 'armor' and s.get('speed'): a['speed'] = s['speed']
        data[category] = a
        data.setdefault('slot', 'armor' if category == 'armor' else 'held')
    if category in ('weapon-ability', 'armor-ability'):
        data['ability'] = {'appliesTo': s.get('appliesTo') or [], 'features': [],
                           **({'bonus': s['bonus']} if s.get('bonus') is not None else {}),
                           **({'price': s['price']} if s.get('price') is not None else {}),
                           **({'casterLevel': s['casterLevel']} if s.get('casterLevel') is not None else {}),
                           **({'aura': s['aura']} if s.get('aura') else {})}
    if category in ('wondrous', 'ring', 'rod', 'staff', 'specific-weapon', 'specific-armor'):
        if s.get('casterLevel') is not None: data['casterLevel'] = s['casterLevel']
        if s.get('aura'): data['aura'] = s['aura']
    if item.get('variants'):
        data['grades'] = {v['name']: {k: v[k] for k in ('price', 'weight', 'casterLevel') if v.get(k) is not None} for v in item['variants']}
        data.pop('price', None)
    return data


# what an item does is a feature, as a feat's is: an item with effects (a magic item, a quality, a material) that the
# authoring gives no feature has its page's description as one with no adjustments, so the checks hold the numbers
# its text gives to paths (or to the note saying why none)
EFFECTS = {'wondrous', 'ring', 'rod', 'staff', 'specific-weapon', 'specific-armor', 'weapon-ability', 'armor-ability', 'material'}


def description_of(item):
    """its page's description: the text between **Description** and **Construction**, else its text past the stats"""
    text = item['text']
    m = re.search(r'\*\*Description\*\*\s*(.*?)(?=\n\*\*Construction\*\*|\Z)', text, re.S)
    body = m.group(1) if m else re.sub(r'^.*?\n\n', '', text, count=1, flags=re.S)
    return re.sub(r'\n{3,}', '\n\n', body).strip()


def default_feature(item, data):
    if category not in EFFECTS: return
    holder = data['ability'] if category.endswith('-ability') else data.setdefault('material', {}) if category == 'material' else data
    if holder.get('features'): return
    holder['features'] = [{'name': item['name'], 'description': description_of(item), 'adjustments': {}}]


def merge(read, given):
    """the authoring's data over what was read: a key of it replaces the one read, a part's object (weapon, armor,
    ability, material) is merged key by key"""
    for key, value in given.items():
        if isinstance(value, dict) and isinstance(read.get(key), dict) and key in ('weapon', 'armor', 'shield', 'ability', 'material'):
            read[key] = {**read[key], **value}
        else:
            read[key] = value
    return read


def default_example(item, data):
    """what taking it plainly comes to, when the authoring gives no example: its name, price and weight"""
    grades = list((data.get('grades') or {}).keys())
    if category not in WHOLE: return None
    example = {'expect': {}}
    if grades:
        g = grades[0]
        example['item'] = {'grade': g}
        example['name'] = f"{item['name']} +{g}" if re.fullmatch(r'\d+', g) else f"{item['name']} ({g})"
        if data['grades'][g].get('price') is not None: example['price'] = data['grades'][g]['price']
    else:
        name = item['name']
        # a bundle (arrows (20)) is taken by the bundle, its pieces named without the count and priced as the bundle
        per = (data.get('weapon') or {}).get('bundle') or 1
        if per > 1: name = re.sub(r'\s*\(\d+\)\s*$', '', name)
        example['name'] = name[0].upper() + name[1:].lower() if category in ('weapon', 'armor', 'shield') else name
        if data.get('price') is not None:
            example['price'] = data['price']
    return example


written = skipped = 0
os.makedirs(os.path.join(out, 'item', category), exist_ok=True)
for item in items:
    a = author[item['_key']]
    if a.get('skip'):
        # an item left out after it was written leaves no entry behind (its own file: its slug, of this book)
        stale = os.path.join(out, 'item', category, item['_slug'] + '.json')
        if os.path.exists(stale) and json.load(open(stale)).get('source', {}).get('book') == book: os.remove(stale)
        skipped += 1; continue
    src = book_of(item)
    # a name of its own, when the page's says too little to tell what it is (the shield table's "Light wooden" is a
    # light wooden shield): the page's name is kept as an alias, so a lookup by it still finds the entry
    if a.get('name') and a['name'] != item['name']:
        a = {**a, 'aliases': [item['name']] + [x for x in a.get('aliases', []) if x.lower() != a['name'].lower()]}
        item = {**item, 'name': a['name']}
    data = merge(read_data(item), a.get('data', {}))
    default_feature(item, data)
    # an authored feature's spell-like abilities ("sla": {"spells": [{"name": "Charm Monster", "uses": 3}], "ability":
    # "cha", "casterLevel": 8}, at the item's caster level) and granted feats ("grantsFeat"), written from the rules'
    # own pages as the race and trait generators write them
    cites = set(a.get('cites', []))
    for holder in (data, data.get('ability') or {}, data.get('material') or {}):
        for f in holder.get('features') or []:
            if 'sla' in f or 'grantsFeat' in f:
                f['adjustments'] = extras(f, f['name'], cites)
                f.pop('sla', None); f.pop('grantsFeat', None)
    cites.discard(src['book'])
    examples = a.get('examples') or [e for e in [default_example(item, data)] if e]
    entry = {'id': f"item/{category}/{item['_slug']}", 'kind': 'item', 'name': item['name'],
             **({'aliases': a['aliases']} if a.get('aliases') else {}),
             'source': {'book': src['book'], 'page': src['page'], 'url': item['url']},
             **({'cites': sorted(cites)} if cites else {}), 'schemaVersion': 1, 'text': item['text'],
             **({'tags': a['tags']} if a.get('tags') else {}),
             'facts': {k: v for k, v in (item.get('facts') or {}).items() if v is not None},
             **({'choices': a['choices']} if a.get('choices') else {}),
             'examples': examples, 'data': data}
    with open(os.path.join(out, 'item', category, item['_slug'] + '.json'), 'w') as fh:
        fh.write(json.dumps(entry, indent=1, ensure_ascii=False) + '\n')
    written += 1
print(f'{category} {book}: {written} items written' + (f', {skipped} left out' if skipped else ''))
