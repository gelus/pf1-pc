# reads the Archives of Nethys pages of wondrous items, rings, rods and staves into parsed items
# (parsed/item/{wondrous,ring,rod,staff}/<slug>.json), verbatim: the text, sources, the statistics as written (facts),
# their numbers (stats), and for an item its page prices several ways (a cloak of resistance +1 to +5), its variants.
# nothing is judged here
#
#   python3 -I parse_items_magic.py
#
# the lists: wondrous items by slot (MagicWondrous.aspx?FinalSlot=...), rings, rods (metamagic and other) and staves.
# a graded item is listed once a grade ("Cloak of Resistance (+1)" ... "(+5)", each its own page of the same text): the
# grades of one name are read from one page when its first and last grade's pages are the same text, else every page
# is read and each text is an item of its own (a ring of climbing and an improved one). altars, favors and thrones are
# no carried items: they are only counted
import collections, html as H, json, os, re, shutil, sys
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from item_pages import PARSED, fetch, item_text, sources, field, number, gp, write, slug, url_of, noticed

SLOTS = ['Belts', 'Body', 'Chest', 'Eyes', 'Feet', 'Hands', 'Head', 'Headband', 'Ioun', 'Neck', 'Other', 'Shoulders', 'Wrist']
LISTS = [('wondrous', 'MagicWondrous.aspx?FinalSlot=' + s, 'MagicWondrousDisplay.aspx') for s in SLOTS] + [
    ('ring', 'MagicRings.aspx', 'MagicRingsDisplay.aspx'),
    ('rod', 'MagicRods.aspx?Category=Metamagic', 'MagicRodsDisplay.aspx'),
    ('rod', 'MagicRods.aspx?Category=Other', 'MagicRodsDisplay.aspx'),
    ('staff', 'MagicStaves.aspx', 'MagicStavesDisplay.aspx'),
]
NOT_CARRIED = ['Altars', 'Favors', 'Thrones']
FOLDER = {'wondrous': 'wondrous', 'ring': 'rings', 'rod': 'rods', 'staff': 'staves'}

# the page's slot names, as the library's Slot names them
SLOT = {'belt': 'belt', 'belts': 'belt', 'body': 'body', 'chest': 'chest', 'eyes': 'eyes', 'feet': 'feet',
        'hands': 'hands', 'head': 'head', 'headband': 'headband', 'neck': 'neck', 'shoulders': 'shoulders',
        'shoulder': 'shoulders', 'wrist': 'wrists', 'wrists': 'wrists', 'none': 'slotless', '—': 'slotless',
        'ring': 'ring', 'rings': 'ring', 'armor': 'armor', 'shield': 'held'}


def listed():
    """the groups of display pages the lists link to: {(category, name): [(page, the list's name), ...]} in order"""
    groups = collections.OrderedDict()
    seen = set()
    for category, page, display in LISTS:
        html_text, _ = fetch(page, 'lists-magic')
        for link, label in re.findall(r'<a href="(' + re.escape(display) + r'\?[^"]+)">(.*?)</a>', html_text):
            link = H.unescape(link)
            label = H.unescape(re.sub(r'<[^>]+>', '', label)).strip()
            if link in seen: continue
            seen.add(link)
            final = link.split('=', 1)[1]
            # a grade's page is the name and its grade run together ("Cloak of Resistance1"), listed "Name (+1)"
            m = re.match(r'^(.*) \(([^()]*)\)$', label)
            key = m.group(1) if m and final.startswith(m.group(1)) and final != m.group(1) else final
            groups.setdefault((category, key), []).append((link, label))
    return groups


def not_carried():
    out = {}
    for kind in NOT_CARRIED:
        html_text, _ = fetch('Magic%s.aspx' % kind, 'lists-magic')
        out[kind] = len(set(re.findall(r'href="(Magic%sDisplay\.aspx\?[^"]+)"' % kind, html_text)))
    return out


def text_of(page, category):
    _, txt = fetch(page, FOLDER[category])
    return item_text(txt)


def body(text):
    """an item's text without its heading, to tell whether two grades' pages are the same text"""
    return text.split('\n', 1)[1] if '\n' in text else text


def pages(groups):
    """the pages read, each group's first and last first; a group whose two differ is read whole.
    gives [(category, page, label, text, grades)] one per distinct text, grades the labels sharing it"""
    def read(args):
        try: return text_of(args[1], args[0])
        except Exception as e: return 'ERROR %s' % e
    with ThreadPoolExecutor(4) as pool:
        ends = {}
        jobs = []
        for (category, key), members in groups.items():
            for link, _ in {members[0], members[-1]}: jobs.append((category, link))
        for job, text in zip(jobs, pool.map(read, jobs)): ends[job] = text
        out = []
        whole = []
        for (category, key), members in groups.items():
            first, last = ends[(category, members[0][0])], ends[(category, members[-1][0])]
            if len(members) == 1 or body(first) == body(last):
                out.append((category, members[0][0], members[0][1], first, [l for _, l in members]))
            else:
                whole.append((category, key, members))
        jobs = [(c, link) for c, _, members in whole for link, _ in members]
        texts = dict(zip(jobs, pool.map(read, jobs)))
        for category, key, members in whole:
            by_text = collections.OrderedDict()
            for link, label in members:
                by_text.setdefault(body(texts[(category, link)]), []).append((link, label))
            for same in by_text.values():
                out.append((category, same[0][0], same[0][1], texts[(category, same[0][0])], [l for _, l in same]))
    return out


ALSO_SLOT = {'amulet': 'neck', 'necklace': 'neck', 'hand': 'hands', 'gloves': 'hands', 'waist': 'belt', 'boots': 'feet',
             'mask': 'head', 'face': 'head'}


def slot_of(written, category):
    """the library's slot for the page's ("wrist" wrists, "none" slotless); a rod or staff is held. None for a slot the
    page leaves open ("neck or shoulder", "see text")"""
    if category in ('rod', 'staff'): return 'held'
    if written is None: return None
    w = written.strip().lower()
    return SLOT.get(w) or ALSO_SLOT.get(w)


def by_grade(written):
    """a statistic written grade by grade, "1,000 gp ( +1), 4,000 gp ( +2)": [(grade, value as written)], [] for one
    written once"""
    parts = re.findall(r'\s*(?:or\s+)?([^()]+?)\s*\(\s*([^()]*?)\s*\)\s*(?:,|$)', written or '')
    return parts if len(parts) > 1 else []


def grade_name(written):
    """a grade as the page names it, a bonus by its number alone ("+1" 1, "+2 bonus" 2)"""
    m = re.fullmatch(r'\+\s*(\d+)(?: bonus)?', written.strip())
    return m.group(1) if m else written.strip()


def weight_of(written):
    """a weight as written, None for one the page gives as no number ("varies", "15+ lbs.": a bag of holding's by type
    is in its table)"""
    if written is None or re.search(r'\d\+|varies', written): return None
    return number(written)


def cl_of(written):
    if written is None: return None
    m = re.match(r'\s*(\d+)', written)
    return int(m.group(1)) if m else None


def staff_spells(text):
    """a staff's spells as its page lists them: "- Create water (1 charge)" {"name": "Create water", "charges": 1}; what
    else the parenthesis says is its note ("- Fireball (heightened to 5th level, 1 charge)"). a list line that runs on
    into the next one or into the text ("... (1 charge) Prying eyes (3 charges)") is read for each spell in it"""
    out = []
    for line in re.findall(r'^\s*[-\u2022*]\s*(.+)$', text, flags=re.M):
        for name, inside in re.findall(r'\s*([^()]+?)\s*\(([^()]*\bcharges?\b[^()]*)\)', line):
            m = re.search(r'(\d+)\s+charges?', inside)
            # a spell's name, not a sentence of the text a list line ran on into
            if not m or len(name) > 50 or re.search(r'[.:]\s', name + ' '): continue
            # the site marks a spell of another book after its name ("harmISG", "physique IUM")
            spell = {'name': re.sub(r'(?<=[a-z])(?:ISG|APG|ACG|UM|UC|OA|UI|ARG|HA|UW|ISWG|MA|PA)$|(?<= I)(?:UM|APG|ACG)$', '', name.strip()), 'charges': int(m.group(1))}
            note = re.sub(r'[,;]?\s*\d+\s+charges?', '', inside).strip(' ,;')
            if note: spell['note'] = note
            out.append(spell)
    return out


def staff_charges(text):
    m = re.search(r'\b(\d+) charges\b(?![^\n]*\))', re.sub(r'^\s*[-•*].*$', '', text, flags=re.M))
    return int(m.group(1)) if m else None


def sections(txt):
    """the items a page holds: its "# " headings past the site's menu (an ioun stone's page has one per strength)"""
    lines = txt.split('\n')
    return [l.strip() for l in lines if l.startswith('# ') and '|' not in l]


def facts_of(text):
    keys = [('price', 'Price'), ('weight', 'Weight'), ('aura', 'Aura'), ('cl', 'CL'), ('slot', 'Slot'),
            ('requirements', 'Requirements'), ('cost', 'Cost')]
    return {k: field(text, name) for k, name in keys if field(text, name) is not None}


def parse(category, page, label, txt, grades):
    heads = sections(txt)
    if len(heads) > 1:
        # one page of several strengths (an ioun stone's cracked, flawed and normal): one item, each a variant
        texts = [item_text(txt, h) for h in heads]
        main = next((i for i, h in enumerate(heads) if '(Normal)' in h), len(heads) - 1)
        name = re.sub(r'\s*\(Normal\)', '', heads[main][2:]).strip()
        text = '\n'.join(texts)
        facts = facts_of(texts[main])
        variants = []
        for h, t in zip(heads, texts):
            m = re.search(r'\(([^()]*)\)', h)
            f = facts_of(t)
            v = {'name': (m.group(1) if m else h[2:]).lower(), 'price': gp(f.get('price')), 'weight': weight_of(f.get('weight'))}
            if cl_of(f.get('cl')) != cl_of(facts.get('cl')): v['casterLevel'] = cl_of(f.get('cl'))
            if f.get('cost'): v['cost'] = gp(f['cost'])
            variants.append(v)
    else:
        text = item_text(txt)
        name = heads[0][2:].strip() if heads else label
        # an ioun stone's page of its normal strength alone is headed "Northern Star (Normal) Ioun Stone"
        name = re.sub(r'\s*\(Normal\)(?= Ioun Stone$)', '', name)
        facts = facts_of(text)
        variants = []
        prices = by_grade(facts.get('price'))
        if prices:
            weights = {g.lower(): weight_of(w) for w, g in by_grade(facts.get('weight'))}
            cls = {g.lower(): cl_of(c) for c, g in by_grade(facts.get('cl'))}
            costs = {g.lower(): gp(c) for c, g in by_grade(facts.get('cost'))}
            for price, grade in prices:
                v = {'name': grade_name(grade), 'price': gp(price),
                     'weight': weights.get(grade.lower(), weight_of(facts.get('weight')) if not weights else None)}
                if grade.lower() in cls: v['casterLevel'] = cls[grade.lower()]
                if grade.lower() in costs: v['cost'] = costs[grade.lower()]
                variants.append(v)
    item = {'name': name, 'category': category, 'url': url_of(page), 'sources': sources(text), 'text': text,
            'facts': facts}
    stats = {'price': None if variants else gp(facts.get('price')),
             'weight': None if by_grade(facts.get('weight')) else weight_of(facts.get('weight')),
             'slot': slot_of(facts.get('slot'), category), 'aura': facts.get('aura'),
             'casterLevel': None if by_grade(facts.get('cl')) else cl_of(facts.get('cl'))}
    if category == 'staff':
        stats['spells'] = staff_spells(text)
        stats['charges'] = staff_charges(text)
    item['stats'] = stats
    if variants: item['variants'] = variants
    return item


def main():
    for category in FOLDER:
        shutil.rmtree(os.path.join(PARSED, category), ignore_errors=True)
    groups = listed()
    written, left, unread = collections.Counter(), collections.Counter(), []
    names = {}
    left_items = 0
    for category, page, label, _, grades in pages(groups):
        _, txt = fetch(page, FOLDER[category])
        try:
            item = parse(category, page, label, txt, grades)
        except Exception as e:
            unread.append((page, repr(e))); continue
        if not item['sources']:
            unread.append((page, 'no source line')); continue
        # two items of one name (Whispering Gloves of two books): the second is named with its list's words
        key = (category, slug(item['name']))
        if key in names and names[key] != page:
            m = re.search(r'\(([^()]*)\)$', label)
            item['name'] += ' (%s)' % (m.group(1) if m else item['sources'][0]['book'])
        if write(item):
            written[category] += 1
            names.setdefault((category, slug(item['name'])), page)
        else:
            left_items += 1
            for s in item['sources']: left[s['name']] += 1
    print('written', dict(written), sum(written.values()))
    print('not carried (not read)', not_carried())
    print('left out, no notice:', left_items, 'items; by each book they name:')
    for book, n in left.most_common(): print('  %4d %s' % (n, book))
    print('unread', len(unread))
    for page, why in unread: print('  ', page, why)


if __name__ == '__main__':
    main()
