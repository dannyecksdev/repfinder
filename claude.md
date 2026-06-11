# RepFinder — Project Context

## What This Is
A personal rep/streetwear product finder. Ingests messy community Google Sheets, 
normalizes into a clean Supabase database, displays as a searchable visual grid with 
cart and Acbuy link converter.

## Current Stage
Ingestion pipeline working. UI functional. Photos missing (see roadmap).

## File Structure
```
repfinder/
  config.js          ← ALL keys live here. Edit this, nothing else.
  extract.js         ← Node script: pulls Google Sheet → Supabase
  index.html         ← The app. Open in browser.
  PROJECT_CONTEXT.md ← This file
  README.md          ← Setup guide
```

## Database Schema (Supabase)
Table: items
- id (uuid)
- name (text)
- category (text)
- price_usd (numeric)
- price_cny (numeric)
- link (text)
- photo_url (text)
- qc_rating (text)
- source_sheet (text)
- created_at (timestamp)

## Key Technical Facts
- Google Sheets API with includeGridData=true extracts hidden hyperlinks
- XLSX files are ZIP archives: xl/media/ has images, xl/drawings/ maps them to cells
- Google Sheets floating images NOT extractable via API (need Playwright)
- Acbuy URL format: https://www.acbuy.com/product?url=ENCODED_PRODUCT_URL
- Supported platforms for Acbuy conversion: taobao.com, weidian.com, 1688.com, tmall.com

## Sheet IDs We Have
- 1YjUW3H2ZUndYpYsy6hHAGc8I1cjPh5pbtMD4PMq8_s4 (big archive/IG brands sheet)
- 1ZGSNZvae6n93r9ut9IRp7qoZjQU96OIcmxt4agzEQHo
- 12-Xi9M_gJ7_vLQVka9-PokRguwLDTXcOOc5_XMcL-mA
- Also have 3 CSVs: Rosapercs, GILLYS, BEST_SPREADSHEET_2025

## Known Issues To Fix
1. XLSX image extraction not built yet (priority)
2. Category detection can still miss some headers
3. No deduplication when running extractor multiple times

## V2 Features Planned
- XLSX floating image extraction (unzip + drawing XML parser)
- Playwright image extraction for Google Sheets
- Saved hauls (named cart collections)
- Multi-agent link converter (Acbuy, Sugargoo, Kakobuy, CNFans dropdown)
- Price range filter + sort
- Dead link detector
- No-terminal sheet importer (paste URL in app, triggers extraction)
- Deduplication

## Philosophy
- Personal tool first, public product later
- Rule-based parsing over AI where possible (faster, cheaper, more reliable)
- No auth, no mobile app, no microservices until genuinely needed
- Claude Code handles file editing, Claude Chat handles planning/architecture
