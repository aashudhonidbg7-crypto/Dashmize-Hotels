#!/usr/bin/env python3
"""Regenerate static account pages after editing the shared root index.html.
No packages or build system required; deployed pages already exist in the ZIP."""
import re
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
source=(ROOT/'index.html').read_text()
HOST='https://hotel.dashmize.in/'
pages=[
 ('login','Sign In | Dashmize Hotels – AI-Powered Hotel ERP','Sign in to your Dashmize Hotels workspace to manage reservations, guests, operations and billing.'),
 ('signup','Sign Up | Dashmize Hotels – AI-Powered Hotel ERP','Create your Dashmize Hotels account to manage rooms, bookings, guests, billing and hotel operations.'),
]
for route,title,description in pages:
 html=source.replace('data-auth-page="home"',f'data-auth-page="{route}"').replace('data-page-title="Dashmize Hotels | AI-Powered Hotel ERP"',f'data-page-title="{title}"')
 html=html.replace('<base href="./">','<base href="../">')
 html=re.sub(r'<title id="pageTitle">.*?</title>',f'<title id="pageTitle">{title}</title>',html,count=1)
 html=re.sub(r'<meta name="description" content="[^"]*">',f'<meta name="description" content="{description}">',html,count=1)
 html=re.sub(r'<link rel="canonical" href="[^"]*">',f'<link rel="canonical" href="{HOST}{route}/">',html,count=1)
 html=re.sub(r'<meta property="og:title" content="[^"]*">',f'<meta property="og:title" content="{title}">',html,count=1)
 html=re.sub(r'<meta property="og:description" content="[^"]*">',f'<meta property="og:description" content="{description}">',html,count=1)
 html=re.sub(r'<meta property="og:url" content="[^"]*">',f'<meta property="og:url" content="{HOST}{route}/">',html,count=1)
 if route=='signup':
  html=html.replace('<section id="loginFormBox" class="dm-auth-pane">','<section id="loginFormBox" class="dm-auth-pane" hidden>').replace('<section id="signupFormBox" class="dm-auth-pane" hidden>','<section id="signupFormBox" class="dm-auth-pane">')
 else:
  html=html.replace('<h2>Welcome back</h2>','<h2>Welcome back</h2>',1)
 # Site-name WebSite structured data belongs on the home page. 
 html=re.sub(r'<script type="application/ld\+json">\{"@context":"https://schema.org","@type":"WebSite".*?</script>\s*','',html,count=1)
 (ROOT/route).mkdir(exist_ok=True)
 (ROOT/route/'index.html').write_text(html)
 print('Generated',route+'/index.html')
