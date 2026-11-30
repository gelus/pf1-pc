# what every item parser shares (parse_items_*.py): reading an Archives of Nethys page (cached in .pages/items/), its
# rules text as the library keeps it, its sources with their book codes, and writing a parsed item
# (parsed/item/<category>/<slug>.json). nothing here judges a rule: it reads the page verbatim
#
# a parsed item:
#   {"name", "category" (library-items.ts ItemCategory), "url", "sources": [{"book", "name", "page"}] in the page's
#    order, "text" (markdown, verbatim), "facts": {"price", "weight", ...} (the page's statistics as it writes them,
#    lower case keys), "stats": {...} (what the category's numbers read, see the parser), and for an item the page
#    prices several ways, "variants": [{"name", "price", "weight", ...}]}
import html, json, os, re, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from book_code import BOOKS, code_of

PAGES = os.path.join(HERE, '.pages', 'items')
PARSED = os.path.join(HERE, 'parsed', 'item')
AON = 'https://aonprd.com/'


def slug(name):
    return re.sub(r'[^a-z0-9]+', '-', name.lower().replace('’', '').replace("'", '')).strip('-')


def url_of(page):
    """the page's url: a path of the site ("EquipmentWeaponsDisplay.aspx?ItemName=Longsword"), spaces escaped"""
    return AON + html.unescape(page).replace(' ', '%20')


def fetch(page, folder):
    """the page's html and its text (html2text.py), cached in .pages/items/<folder>/"""
    where = os.path.join(PAGES, folder)
    os.makedirs(where, exist_ok=True)
    name = re.sub(r'[^A-Za-z0-9]+', '_', html.unescape(page))[:150]
    raw, txt = os.path.join(where, name + '.html'), os.path.join(where, name + '.txt')
    if not (os.path.exists(txt) and os.path.getsize(txt) > 200):
        body = ''
        for attempt in range(3):
            body = subprocess.run(['/usr/bin/curl', '-sL', '--max-time', '60', '-A', 'Mozilla/5.0', url_of(page)], capture_output=True, text=True).stdout
            if 'Source' in body: break
            time.sleep(3)
        open(raw, 'w').write(body)
        open(txt, 'w').write(subprocess.run([sys.executable, '-I', os.path.join(HERE, 'html2text.py'), raw], capture_output=True, text=True).stdout)
        time.sleep(0.3)
    return open(raw).read(), open(txt).read()


def links(html_text, display):
    """the pages a list page links to by one display page ("EquipmentWeaponsDisplay.aspx"), each once, in order"""
    seen, out = set(), []
    for m in re.finditer(r'href="(' + re.escape(display) + r'\?[^"]+)"', html_text):
        page = html.unescape(m.group(1))
        if page not in seen: seen.add(page); out.append(page)
    return out


def item_text(txt, heading=None):
    """an item's rules text from its page's text: from its "# Name" heading (or the "## Name" one given) to the site's
    footer or the next item of a page listing several, its headings bold, as the library keeps it"""
    lines = txt.split('\n')
    if heading:
        start = next(i for i, l in enumerate(lines) if l.strip() == heading)
    else:
        start = max(i for i, l in enumerate(lines) if l.startswith('# ') and '|' not in l)
    level = len(lines[start]) - len(lines[start].lstrip('#'))
    out = []
    for i, l in enumerate(lines[start:]):
        if 'Site Owner:' in l: break
        if i and re.match(r'^#{1,%d} ' % level, l): break
        out.append(l.strip())
    text = re.sub(r'\n{3,}', '\n\n', '\n'.join(out)).strip()
    text = re.sub(r'^#+ (.*)$', r'**\1**', text, count=1, flags=re.M)
    text = text.replace('**\n**Source', '**\n\n**Source', 1)
    text = re.sub(r'^#+ (.*)$', r'**\1**', text, flags=re.M)
    text = re.sub(r'^\s*\|\s*$\n?', '', text, flags=re.M)
    # the site marks the book a rule is from on its name ("candlesticksUE", "stanchingUE", as parse_feat.py cuts them):
    # the rule's own text has no mark
    text = BOOK_MARK.sub('', text)
    return text.strip() + '\n'


BOOK_MARK = re.compile(r'(?<=[a-z])(?:APG|ACG|ARG|UC|UE|UI|UM|UW|OA|HA|MA|PA|AG|ISG|ISWG|ISR|B[1-6]|TG|MC|ACO|PPC|CRB)\b')


def sources(text):
    """the books of its "**Source**" line, in order: [{"book", "name", "page"}]"""
    m = re.search(r'\*\*Source\*\*\s*([^\n]*)', text)
    out = []
    for part in re.split(r',\s*(?=[A-Z#])', m.group(1).strip()) if m else []:
        n = re.match(r'(.*?)\s+pg\.\s*(\S+)', part.strip())
        name, page = (n.group(1), n.group(2)) if n else (part.strip(), '')
        out.append({'book': code_of(name), 'name': name, 'page': page})
    return out


def noticed(item):
    """whether a book its page names has a section 15 notice (books.json): only those are taken"""
    return any(s['book'] in BOOKS for s in item['sources'])


def field(text, name):
    """a statistic as the page writes it: "**Cost** 15 gp **Weight** 4 lbs." gives "15 gp" for Cost"""
    m = re.search(r'\*\*' + re.escape(name) + r'\*\*\s*(.*?)\s*(?=;|\*\*|\n|$)', text)
    return m.group(1).strip() if m else None


def number(text):
    """a number as a statistic writes it: "1,500 gp" 1500, "1/2 lb." 0.5, "1-1/2 lbs." 1.5, "+4" 4, "-2" -2, "—" 0;
    None for none (a weight in ounces or tons is weight()'s)"""
    if text is None: return None
    t = text.strip().replace('–', '-').replace('−', '-')
    if not t or re.fullmatch(r'[—-]+', t): return 0
    # a mixed number, "1-1/2 lbs." or "108 1/2 lbs.", and a fraction, "1/2 lb."
    mixed = re.match(r'(\d[\d,]*)[ -](\d+)\s*/\s*(\d+)', t)
    if mixed: return int(mixed.group(1).replace(',', '')) + int(mixed.group(2)) / int(mixed.group(3))
    f = re.match(r'(\d+)\s*/\s*(\d+)', t)
    if f: return int(f.group(1)) / int(f.group(2))
    m = re.search(r'[+-]?\d[\d,]*(\.\d+)?', t)
    if not m: return None
    v = float(m.group(0).replace(',', ''))
    return int(v) if v.is_integer() else v


def weight(text):
    """a weight in lbs.: "4 lbs." 4, "1-1/2 lbs." 1.5, "10 oz." 0.625, "5 tons" 10000, "—" 0; None for none"""
    if text is None: return None
    n = number(text)
    if n is None: return None
    if re.search(r'\boz\.?', text, re.I): return round(n / 16, 4)
    if re.search(r'\btons?\b', text, re.I): return n * 2000
    return n


def gp(text):
    """a price in gp: "15 gp" 15, "5 sp" 0.5, "2 cp" 0.02, "—" 0; None for one that is no price ("+1 bonus")"""
    if text is None: return None
    t = text.strip()
    if re.fullmatch(r'[—–-]+', t): return 0
    m = re.match(r'([\d,]+(?:\.\d+)?)\s*(pp|gp|sp|cp)\b', t)
    if not m: return None
    v = float(m.group(1).replace(',', '')) * {'pp': 10, 'gp': 1, 'sp': 0.1, 'cp': 0.01}[m.group(2)]
    return int(v) if v.is_integer() else round(v, 2)


def write(item):
    """writes a parsed item to parsed/item/<category>/<slug>.json; an item of no book with a notice is left out"""
    if not noticed(item): return False
    where = os.path.join(PARSED, item['category'])
    os.makedirs(where, exist_ok=True)
    with open(os.path.join(where, slug(item['name']) + '.json'), 'w') as fh:
        fh.write(json.dumps(item, indent=1, ensure_ascii=False) + '\n')
    return True
