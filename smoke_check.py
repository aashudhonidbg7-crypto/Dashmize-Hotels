"""Check all deployed entry pages, relative asset paths and sitemap without dependencies."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit, unquote
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent.parent
HOST = 'https://hotel.dashmize.in/'
class Page(HTMLParser):
    def __init__(self):
        super().__init__(); self.refs=[]; self.canonical=None; self.base='.'
    def handle_starttag(self, tag, pairs):
        a=dict(pairs)
        if tag=='base': self.base=a.get('href','.')
        if tag=='link' and a.get('rel')=='canonical': self.canonical=a.get('href')
        if tag in ('script','img','link','a'):
            val=a.get('src') or a.get('href')
            if val:self.refs.append(val)
for route in ('','login/','signup/'):
    path=ROOT/route/'index.html'; page=Page();page.feed(path.read_text())
    assert page.canonical==HOST+route, (path,page.canonical)
    for ref in page.refs:
        u=urlsplit(ref)
        if u.scheme or u.netloc or not u.path:continue
        if u.path.startswith('/'):target=ROOT/unquote(u.path.lstrip('/'))
        else:target=path.parent/page.base/unquote(u.path)
        if target.is_dir():target=target/'index.html'
        assert target.is_file(),(path,ref)
    print('PASS:',route or '/',len(page.refs),'references')
sitemap=ElementTree.parse(ROOT/'sitemap.xml')
assert {n.text for n in sitemap.findall('.//{*}loc')}=={HOST,HOST+'login/',HOST+'signup/'}
assert (ROOT/'favicon.ico').is_file()
assert (ROOT/'.nojekyll').is_file()
print('PASS: sitemap, favicon and GitHub Pages marker')
