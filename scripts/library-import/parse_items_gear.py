# reads the Archives of Nethys gear pages (EquipmentMisc.aspx and its categories) into parsed items
# (parsed/item/gear/<slug>.json), verbatim: adventuring gear, alchemical items, tools, clothing, kits, animal gear,
# mounts and pets, vehicles that are sold, food and drink, and the like. what is no item (lodging and services) is
# left out and counted. a page pricing several things (a backpack: carrier, common, hydration, ...) is one item with
# variants. nothing here judges a rule
#
#   python3 -I parse_items_gear.py    (its report, counts and what it could not read: .pages/items/gear/report.json)
#
# a parsed gear item, beside item_pages.py's shape:
#   stats: {"price" (gp, null when it has variants or the page gives none), "weight" (lbs., null the same),
#           "gearCategory" (the list it is on, the first when several), "gearCategories" (every list it is on),
#           "bundle" (what one is sold as when its name says a count: "1 piece", "bag of 20"; null otherwise),
#           "contents" (a kit's items as its text lists them: [{"name", "quantity"}]), "slot" (when the page gives one)}
#   facts: the page's statistics as written ("price", "weight", "craft dc", "slot", ...), and the columns its list
#          rows give (an alchemical weapon's "damage", "critical", "range", ...), each as written
import html, json, os, re, sys, time
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from item_pages import url_of, PAGES, AON, PARSED, fetch, field, gp, item_text, links, noticed, number, slug, sources, write

FOLDER = 'gear'
CATEGORY = 'gear'

# the lists of EquipmentMisc.aspx whose items a character carries or owns, by the name the site gives them
TAKEN = {
    'AdventuringGear': 'Adventuring Gear', 'AlchemicalRemedies': 'Alchemical Remedies',
    'AlchemicalTools': 'Alchemical Tools', 'AlchemicalWeapons': 'Alchemical Weapons', 'AnimalGear': 'Animal Gear',
    'BlackMarket': 'Black Market', 'ChannelFoci': 'Channel Foci', 'Clothing': 'Clothing', 'Concoction': 'Concoctions',
    'Dragoncraft': 'Dragoncraft', 'DungeonGuides': 'Dungeon Guides', 'Entertainment': 'Entertainment',
    'FoodDrink': 'Food/Drink', 'Herbs': 'Herbs', 'Kit': 'Kits', 'MountsPets': 'Mounts/Pets',
    'PFChronicle': 'Pathfinder Chronicles', 'Tincture': 'Tinctures', 'Tools': 'Tools', 'Torture': 'Torture Implements',
    'TransportAir': 'Transport, Air', 'TransportLand': 'Transport, Land', 'TransportSea': 'Transport, Sea',
}
# lists of no item: services bought, not owned
LEFT_OUT = {'LodgingServices': 'Lodging/Services'}
# a page of several items under "## Name" headings, no display pages (Alchemy Manual's fungal grafts)
HEADED = {'FungalGrafts.aspx': 'Fungal Grafts'}

# a transport list's row whose only price is a fare (coach cab, ship's passage): a ride, no item
FARE_ONLY = 'price of passage (per mile)'


def cell_text(cell):
    """a table cell's text, its footnote marks (<sup>) apart"""
    marks = re.findall(r'<sup>(.*?)</sup>', cell)
    cell = re.sub(r'<sup>.*?</sup>', '', cell)
    return html.unescape(re.sub(r'<[^>]+>', '', cell)).replace('\xa0', ' ').strip(), [re.sub(r'<[^>]+>', '', m) for m in marks]


def list_rows(page_html):
    """the rows of a list page's table: [(display page, {column: text}, footnote marks)], columns lower case"""
    m = re.search(r'<tr[^>]*>\s*(<th.*?)</tr>', page_html, re.S)
    if not m: return []
    heads = [cell_text(h)[0].lower() for h in re.findall(r'<th[^>]*>(.*?)</th>', m.group(1), re.S)]
    out = []
    for row in re.findall(r'<tr[^>]*>(.*?)</tr>', page_html[m.end():], re.S):
        cells = re.findall(r'<td[^>]*>(.*?)</td>', row, re.S)
        a = re.search(r'href="(EquipmentMiscDisplay\.aspx\?[^"]+)"', row)
        if not cells or not a: continue
        values, marks = {}, []
        for h, c in zip(heads, cells):
            t, mk = cell_text(c)
            values[h] = t
            marks += mk
        out.append((html.unescape(a.group(1)), values, marks))
    return out


# a list column's name as the facts key it is (the brief's names: damage, critical, range)
COLUMN_KEYS = {'cost': 'price', 'dmg': 'damage', 'name': None, 'guide title': None}


def split_top(text):
    """a statistic's parts split at commas outside parentheses: "25 gp (carrier), 2 gp (heavy, trained)" """
    parts, depth, cur = [], 0, ''
    for ch in text:
        if ch == '(': depth += 1
        elif ch == ')': depth -= 1
        if ch == ',' and depth == 0:
            parts.append(cur); cur = ''
        else: cur += ch
    parts.append(cur)
    # a comma of a number (1,200 lbs.) has no space after it: join it back
    out = []
    for p in parts:
        if out and re.match(r'\d{3}\b', p) and re.search(r'\d$', out[-1]): out[-1] += ',' + p
        else: out.append(p)
    return [p.strip() for p in out if p.strip()]


def by_variant(text, item_name=''):
    """a statistic given per variant: [(variant, value text)], None for one value. the page writes it
    "25 gp (carrier), 2 gp (common)", or with its plain one first and unnamed, "1 gp , 2,501 gp (mithral)" (named
    then for the item), or with names after the values, "15 gp Black cumin, 20 gp Flaming sumac" (spices), or by the
    measure, "1 gp/gallon, 4 sp/mug" """
    if not text: return None
    parts = split_top(text)
    if len(parts) < 2: return None
    got = []
    for i, p in enumerate(parts):
        m = re.match(r'^(.*?\S)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)$', p)
        after = re.match(r'^([\d,/.\s-]+\s*(?:pp|gp|sp|cp|lbs?\.?|oz\.?)|[—–-])\s+([A-Za-z].*)$', p)
        per = re.match(r'^([\d,.]+\s*(?:pp|gp|sp|cp|lbs?\.?))\s*/\s*(\w+)$', p)
        if m: got.append((m.group(2).strip(), m.group(1).strip()))
        elif per: got.append((per.group(2), per.group(1)))
        elif after: got.append((after.group(2).strip(), after.group(1).strip()))
        elif i == 0: got.append((item_name.lower(), p))
        else: return None
    return got


RANGE = re.compile(r'\S\s*[–-]\s*\d')


def price_of(text):
    """a price in gp and what it is for: "15 gp" (15, None), "5 sp/ gallon" (0.5, "gallon"), "10 gp/cup" (10, "cup").
    none for a range ("1 sp–10 gp"), an amount added to another item ("+5 gp"), "varies" or "special" """
    if text is None: return None, None
    t = text.strip()
    if t.startswith('+') or RANGE.search(t): return None, None
    per = re.match(r'^(.*?)\s*/\s*(\w+)\b', t)
    if per and gp(per.group(1)) is not None: return gp(per.group(1)), per.group(2)
    return gp(t), None


def lbs(text):
    """a weight in lbs.: "1/2 lb." 0.5, "1-1/2 lbs." 1.5, "108 1/2 lbs." 108.5, "10 oz." 0.625, "5 tons" 10000,
    "—" 0, "2 lbs. (or 10 lbs.)" 2; none for a range ("100–300 lbs."), "varies" """
    if text is None: return None, None
    t = text.strip().replace('–', '-')
    # "—" alone, or before the variant's name as some pages write it ("— Black powder (dose)")
    if re.fullmatch(r'[—-]+', t) or t.startswith('—'): return 0, None
    per = re.match(r'^(.*?)\s*/\s*(gallon|cup|mug|day|dose|week)$', t)
    unit = None
    if per: t, unit = per.group(1), per.group(2)
    m = re.match(r'^(-?)(\d[\d,]*)(?:(?:\s+|-)(\d+)/(\d+))?(?:/(\d+))?\s*(lbs?\.?|oz\.?|tons?)?', t)
    if not m or re.match(r'^\d[\d,]*\s*(?:lbs?\.?|oz\.?)?\s*-\s*\d+(?![\d/])', t): return None, None
    whole = int(m.group(2).replace(',', ''))
    if m.group(5): value = whole / int(m.group(5))
    else: value = whole + (int(m.group(3)) / int(m.group(4)) if m.group(3) else 0)
    if m.group(1): value = -value
    measure = (m.group(6) or '').rstrip('.')
    if measure == 'oz': value = value / 16
    elif measure.startswith('ton'): value = value * 2000
    value = round(value, 4)
    return (int(value) if float(value).is_integer() else value), unit


def page_name(text):
    return re.match(r'\*\*(.*?)\*\*', text).group(1).strip()


# statistics of the page's own lines: "**Key** value" pairs on its stat lines (before its description) and in its
# construction or recipe sections, kept as written
SKIP_KEYS = {'source', 'description', 'category', 'construction', 'alchemical recipe', 'cultivation requirements', 'power component'}


def stat_facts(text):
    facts = {}
    lines = text.split('\n')
    in_stats = True
    for i, line in enumerate(lines[1:], 1):
        stripped = line.strip()
        if stripped in ('**Description**',):
            in_stats = False; continue
        if stripped in ('**Construction**', '**Alchemical Recipe**', '**Cultivation Requirements**', '**Construction Requirements**'):
            in_stats = True; continue
        if not in_stats or '**' not in stripped: continue
        # a section line opening on unbolded text (a fungal graft's "Craft (alchemy) 12 ranks; **Skill** ...")
        lead = re.match(r'^([^*;]+);', stripped)
        if lead and not stripped.startswith('**'): facts.setdefault('requirements', lead.group(1).strip())
        for m in re.finditer(r'\*\*([^*]+?)\*\*\s*([^*;]*?)\s*(?=;|\*\*|$)', stripped):
            key, value = m.group(1).strip().lower(), m.group(2).strip()
            if key in SKIP_KEYS or key.endswith(':') or value.startswith(':') or not value: continue
            facts.setdefault(key, value)
    return facts


# a kit's contents, as its text lists them: an equipment package's "**Weapons**: ...", "**Other Gear**: ..." lines, or
# the list after "includes", "contains", "consisting of" ("a lantern with 4 flasks of oil, a hammer and 8 pitons, ...").
# a sentence that only describes ("all manner of items useful for smashing down doors") is no list
KIT_LIST = re.compile(r'(?:includes?|including|contains?|consists? of|consisting of|comes? with)\s*(?:the following(?: items)?\s*:?)?\s*(.*?)(?:\.\s|\.$|$)', re.I | re.S)
KIT_LIST_WEAK = re.compile(r'(?:holds?|has)\s*(.*?)(?:\.\s|\.$|$)', re.I | re.S)
PACKAGE_LINE = re.compile(r'^\*\*(Weapons|Armor|Combat Gear|Other Gear|Gear|Tools|Equipment)\*\*:?\s*(.*)$', re.M)
WORD_NUMBERS = {'a': 1, 'an': 1, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7,
                'eight': 8, 'nine': 9, 'ten': 10, 'twelve': 12, 'twenty': 20, 'fifty': 50, 'a pair of': 1, 'a set of': 1}
# the site's superscript book marks run into the word before them ("candlesticksUE")
BOOK_MARK = re.compile(r'(?<=[a-z\u2019\')])(UE|APG|ACG|UM|UC|ARG|OA|UI|UW|ISWG|ISG|AA|MA|HA|B1|B2|B3|PU|VC|UI|HA|ISE|ISM)\b')


def kit_parts(listed):
    listed = re.sub(r'\s+', ' ', listed).strip().rstrip('.')
    parts = [p.strip() for p in re.split(r',\s*(?:and\s+|plus\s+)?(?![^()]*\))', listed) if p.strip()]
    out = []
    for p in parts:
        p = BOOK_MARK.sub('', p)
        q = re.match(r'^(a pair of|a set of|\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|fifty)\s+(.*)$', p, re.I)
        name, quantity = (q.group(2).strip(), int(q.group(1)) if q.group(1).isdigit() else WORD_NUMBERS[q.group(1).lower()]) if q else (p, 1)
        n = re.match(r'^(.*?)\s*\((\d+)\)$', name)
        if n: name, quantity = n.group(1), quantity * int(n.group(2))
        out.append({'name': name, 'quantity': quantity})
    return out


def kit_contents(text):
    desc = text.split('**Description**', 1)[-1]
    package = PACKAGE_LINE.findall(desc)
    if package:
        return [part for _, listed in package for part in kit_parts(listed)]
    # "includes", "contains", "consists of" before "holds", "has" ("holds equipment for exploring underground,
    # consisting of a lantern with 4 flasks of oil, ..."); a part's words are counted without its parenthesis
    best = None
    for pattern in (KIT_LIST, KIT_LIST_WEAK):
        for m in pattern.finditer(desc):
            parts = kit_parts(m.group(1))
            if len(parts) < 2: continue
            words = sorted(len(re.sub(r'\([^)]*\)', '', p['name']).split()) for p in parts)
            if words[len(words) // 2] > 4 or words[-1] > 12: continue
            if not best or len(parts) > len(best): best = parts
        if best: break
    return best


def bundle_of(name):
    """what one is sold as when its name says a count: "Chalk (1 piece)" "1 piece", "Caltrops (bag of 20)" "bag of 20" """
    m = re.search(r'\(([^()]*\d[^()]*)\)\s*$', name)
    if m and re.fullmatch(r'\d+', m.group(1).strip()): return m.group(1).strip()
    if m and re.search(r'\b(piece|pieces|bag|box|bundle|pack|set|sheet|sheets|vial|vials|flask|stick|sticks|ft\.|feet|pint|gallon|day|days|lb\.|lbs\.|ounce|oz|dozen|of \d+|\d+ \w+)\b', m.group(1)):
        return m.group(1).strip()
    return None


def main():
    started = time.time()
    lists, left_out = {}, {}
    rows_of = {}          # display page -> [(list name, row values, marks)]
    for code, name in TAKEN.items():
        h, _ = fetch('EquipmentMisc.aspx?Category=' + code, FOLDER)
        rows = list_rows(h)
        lists[name] = len(rows)
        seen = set()
        for page, values, marks in rows:
            seen.add(page)
            if FARE_ONLY in values and values.get('cost', '').strip() in ('—', ''):
                left_out.setdefault(name + ' (fare only)', []).append(values.get('name'))
                continue
            rows_of.setdefault(page, []).append((name, values, marks))
        # a link outside the table (none expected): taken with no row
        for page in links(h, 'EquipmentMiscDisplay.aspx'):
            if page not in seen: rows_of.setdefault(page, []).append((name, {}, []))
    for code, name in LEFT_OUT.items():
        h, _ = fetch('EquipmentMisc.aspx?Category=' + code, FOLDER)
        left_out[name] = [v.get('name') for _, v, _ in list_rows(h)]

    pages = sorted(rows_of)
    with ThreadPoolExecutor(4) as pool:
        fetched = dict(zip(pages, pool.map(lambda p: fetch(p, FOLDER), pages)))

    # pages of one item (a backpack's carrier and common rows lead to one page) grouped by the page they show
    groups, unread = {}, []
    for page in pages:
        _, txt = fetched[page]
        # the page's items, each under a "# Name" heading with a Source line: most pages have one; a sidebar after
        # it has no Source (Blightburn paste's Blightburn); a livestock page has the animal's food entry first
        # (Goat: a Food/Drink row with no description, then the Mounts/Pets one)
        found = []
        lines = txt.split('\n')
        starts = [i for i, l in enumerate(lines) if l.startswith('# ') and '|' not in l]
        for i in starts:
            # from its own heading on (two of a page may have one name: Goat's food entry and its animal)
            text = item_text('\n'.join(lines[i:]), lines[i].strip())
            if '**Source**' in text: found.append(text)
        if not found:
            unread.append((page, 'no item with a Source line on the page')); continue
        for list_name, _, _ in rows_of[page]:
            # the item of the list that links the page: the one its Category line names, else the first
            text = next((t for t in found if (field(t, 'Category') or '').strip() == list_name), found[0])
            name = page_name(text)
            # the variants of one item each have a display page of their own, showing the item under that variant's
            # sources and its own statistics past the price (a craft DC): one item, known by its name and price line
            price_line = re.search(r'^\*\*Price\*\*[^\n]*', text, re.M)
            key = (name.lower(), price_line.group(0) if price_line else text)
            g = groups.setdefault(key, {'name': name, 'texts': {}, 'pages': [], 'lists': []})
            if page not in g['pages']: g['pages'].append(page)
            g['texts'][page] = text
            if list_name not in g['lists']: g['lists'].append(list_name)

    for g in groups.values():
        # the text kept is the Core Rulebook's page's, else the page's whose sources are the most; the item's sources
        # are every page's, in the order they come
        best = max(g['pages'], key=lambda p: (any(x['book'] == 'core-rulebook' for x in sources(g['texts'][p])), len(sources(g['texts'][p])), -g['pages'].index(p)))
        g['text'], g['best'] = g['texts'][best], best
        g['sources'] = []
        for page in [best] + [p for p in g['pages'] if p != best]:
            for src in sources(g['texts'][page]):
                if src not in g['sources']: g['sources'].append(src)

    # headed pages (fungal grafts): one item a "## Name"
    headed = []
    for page, list_name in HEADED.items():
        _, txt = fetch(page, FOLDER)
        for h2 in re.findall(r'^## .*$', txt, re.M):
            text = item_text(txt, h2.strip())
            if '**Source**' not in text: continue
            headed.append({'name': page_name(text), 'text': text, 'pages': [page + '#' + h2[3:].strip()], 'lists': [list_name], 'url': AON + page})
            lists[list_name] = lists.get(list_name, 0) + 1

    # clear the old output so a rerun writes every item again and none stale
    where = os.path.join(PARSED, CATEGORY)
    if os.path.isdir(where):
        for f in os.listdir(where):
            if f.endswith('.json'): os.remove(os.path.join(where, f))

    written, no_notice, per_list, slugs, two_lists, problems, clashes = 0, {}, {}, {}, [], [], []
    for g in list(groups.values()) + headed:
        item = parse(g, rows_of)
        if len(g['lists']) > 1: two_lists.append((item['name'], g['lists']))
        s = slug(item['name'])
        if s in slugs and noticed(item):
            # two items of one name (the Core Rulebook's tent and Ultimate Equipment's tents by size): the name stays
            # the page's, the file is told apart by the book of its first source
            s = s + '-' + (item['sources'][0]['book'] if item['sources'] else 'other')
            clashes.append(f"{item['name']}: a second item of this name, written as {s}.json beside {slug(item['name'])}.json")
        if write_as(item, s):
            slugs[s] = True
            written += 1
            per_list[g['lists'][0]] = per_list.get(g['lists'][0], 0) + 1
            for p in check(item): problems.append(f"{item['name']}: {p}")
        else:
            for s_ in item['sources'] or [{'book': '(no source)'}]:
                no_notice[s_['book']] = no_notice.get(s_['book'], 0) + 1
                break

    report = {
        'runtime_s': round(time.time() - started, 1), 'written': written, 'per_list': per_list, 'list_rows': lists,
        'no_notice_by_first_book': dict(sorted(no_notice.items(), key=lambda kv: -kv[1])),
        'left_out': {k: len(v) for k, v in left_out.items()}, 'left_out_names': left_out,
        'unread': unread, 'two_lists': two_lists, 'clashes': clashes, 'problems': problems,
    }
    with open(os.path.join(PAGES, FOLDER, 'report.json'), 'w') as fh:
        fh.write(json.dumps(report, indent=1, ensure_ascii=False) + '\n')
    print(json.dumps({k: v for k, v in report.items() if k not in ('left_out_names', 'two_lists', 'problems', 'unread')}, indent=1))
    print('unread', len(unread), 'two lists', len(two_lists), 'problems', len(problems))


def write_as(item, name_slug):
    """item_pages.write under a file name of its own: two items of one name each keep it"""
    if not noticed(item): return False
    where = os.path.join(PARSED, item['category'])
    os.makedirs(where, exist_ok=True)
    with open(os.path.join(where, name_slug + '.json'), 'w') as fh:
        fh.write(json.dumps(item, indent=1, ensure_ascii=False) + '\n')
    return True


def parse(g, rows_of):
    text, name = g['text'], g['name']
    facts = stat_facts(text)
    # the list rows' columns, as written, for statistics the page itself doesn't write (an alchemical weapon's damage)
    rows = [r for p in g['pages'] for r in rows_of.get(p.split('#')[0], [])]
    if len(g['pages']) == 1 and rows:
        for col, value in rows[0][1].items():
            key = COLUMN_KEYS.get(col, col)
            if key and value and key not in facts: facts[key] = value
    marks = sorted({m for r in rows for m in r[2]})
    if marks: facts['small weight note'] = marks[0]

    price_text, weight_text = facts.get('price'), facts.get('weight')
    vp, vw = by_variant(price_text, name), by_variant(weight_text, name)
    stats = {'price': None, 'weight': None, 'gearCategory': g['lists'][0], 'gearCategories': g['lists'],
             'bundle': bundle_of(name), 'contents': None, 'slot': facts.get('slot')}
    item = {'name': name, 'category': CATEGORY, 'url': g.get('url') or url_of(g['best']),
            'sources': g.get('sources') or sources(text), 'text': text, 'facts': facts, 'stats': stats}
    if vp or vw:
        names = [n for n, _ in (vp or vw)]
        weights = dict(vw or [])
        prices = dict(vp or [])
        variants = []
        for n in names + [n for n in weights if n not in names]:
            pt = prices[n] if n in prices else price_text if not vp else None
            wt = weights[n] if n in weights else weight_text if not vw else None
            v = {'name': n, 'price': price_of(pt)[0], 'weight': lbs(wt)[0]}
            if price_of(pt)[1]: v['per'] = price_of(pt)[1]
            # the sources of the variant's own display page ("Backpack (carrier)"), when they differ from the item's
            own = [p for p in g['pages'] if re.search(r'\(' + re.escape(n) + r'\)\s*$', html.unescape(p), re.I)]
            if own and 'texts' in g:
                vs = sources(g['texts'][own[0]])
                if {(x['book'], x['page']) for x in vs} != {(x['book'], x['page']) for x in item['sources']}: v['sources'] = vs
                # what the variant's own page or list row writes otherwise than the item's (a craft DC, a damage)
                own_facts = stat_facts(g['texts'][own[0]])
                for _, values, _ in rows_of.get(own[0], []):
                    for col, value in values.items():
                        key = COLUMN_KEYS.get(col, col)
                        if key and value: own_facts.setdefault(key, value)
                v['facts'] = own_facts
            variants.append(v)
        # a statistic the variants' pages write differently (dust knuckles' craft DC 15, 20, 25) is each variant's,
        # not the item's; one they all write alike stays the item's alone
        keys = {k for v in variants for k in v.get('facts', {}) if k not in ('price', 'weight')}
        varying = {k for k in keys if len({json.dumps(v.get('facts', {}).get(k)) for v in variants}) > 1}
        for k in varying: facts.pop(k, None)
        for v in variants:
            own = {k: x for k, x in v.pop('facts', {}).items() if k in varying}
            if own: v['facts'] = own
        item['variants'] = variants
    else:
        stats['price'], per = price_of(price_text)
        stats['weight'], wper = lbs(weight_text)
        # a price for a measure of it ("5 sp/ gallon", "10 gp/cup")
        if per or wper: stats['per'] = per or wper
    if 'Kits' in g['lists'] or re.match(r'^kit\b|\bkit$|\bkit\b', name, re.I):
        stats['contents'] = kit_contents(text)
    return item


def check(item):
    out = []
    if not item['sources']: out.append('no sources')
    if 'price' not in item['facts']: out.append('no price on the page')
    elif not item.get('variants') and item['stats']['price'] is None:
        t = item['facts']['price'].strip()
        why = 'added to another item' if t.startswith('+') else 'a range' if RANGE.search(t) else 'no amount'
        out.append(f"price {why}: {t}")
    if item.get('variants'):
        for v in item['variants']:
            if v['price'] is None: out.append(f"variant {v['name']}: price not read")
            if v['weight'] is None: out.append(f"variant {v['name']}: weight not read")
    elif 'weight' in item['facts'] and item['stats']['weight'] is None: out.append(f"weight not read: {item['facts']['weight']}")
    if 'Kits' in item['stats']['gearCategories'] and not item['stats']['contents']: out.append('kit contents not read')
    return out


if __name__ == '__main__':
    main()
