# Pagewright

A PDF editor that runs in the browser. Click a sentence in a PDF and retype it; the paragraph re-wraps and keeps its font. Files are opened on your own device and are not uploaded.

## What it does

- **Edit**: text, fonts, colours, alignment, line spacing, lists, pictures (resize, turn, flip, arrange), links, cropping, watermarks, headers and page numbers
- **Comment**: highlight, underline, strike out, notes, drawing, shapes, stamps
- **Fill & sign**: fill and create form fields; draw, type or photograph a signature
- **Organize**: reorder, rotate, duplicate, delete, extract, split, combine and remove blank pages
- **Protect**: true redaction, AES-256 passwords and permissions, removal of hidden details
- **Recognize text** in scans, in 31 languages
- A tool finder (Ctrl K) that opens any tool by name
- Find and replace, bookmarks, undo and redo, printing

**Opens** PDF, DOCX, XLSX, XLS, PPTX, ODT, ODS, RTF, CSV, TXT, Markdown, HTML, EPUB, MOBI, FB2, XPS, CBZ, SVG and common image types.
**Saves** PDF, DOCX, XLSX, HTML, TXT, PNG, JPG and SVG, and the pictures inside a file as PNG.

**Fonts**: the fonts inside the PDF, about 2,370 open web fonts, your own TTF, OTF, TTC, WOFF and WOFF2 files, and, in Chrome and Edge, the fonts installed on your computer.

## Limits

- Converting to and from Office formats is approximate. Exported Word files keep text, fonts, colours and pictures, but tables become plain text. Charts, SmartArt and slide animations are not imported.
- Old `.doc` and `.ppt` files and Apple iWork files can't be opened.
- Signatures are pictures of a signature. Certificate-based digital signatures are not created, and editing a signed PDF invalidates its signature.
- An imported SVG becomes a picture.
- A PDF usually holds only the letters it uses. If you type one that is missing, a look-alike font supplies it.
- Vertical text can be viewed but not edited.

## Run it

There is no build step. Serve the `site` folder with any web server:

    npx serve site

Pushing to `main` publishes it with GitHub Pages, once **Settings > Pages > Source** is set to **GitHub Actions**.

The design rules are in [DESIGN.md](DESIGN.md). The landing page is `site/css/home.css` and `site/js/home.js`, and its motion uses [GSAP](https://gsap.com). The editor's colours, including the one accent (`--pen`), are set at the top of `site/css/app.css`.

Checks: `node test/edit.test.mjs` and `node test/design.test.mjs`.

## What goes over the network

The app itself, plus downloads from the jsDelivr CDN when you pick a web font, need one for a script the PDF's fonts lack, or first use text recognition. Your documents are not sent.

## Licence

[AGPL-3.0](LICENSE), because the PDF engine, [MuPDF](https://mupdf.com), is AGPL. GSAP, used only by the landing page, has [its own licence](site/licenses/gsap.txt), which is free but not open source. If you run a changed version for other people, you must offer them its source code. See [THIRD-PARTY.md](THIRD-PARTY.md).
