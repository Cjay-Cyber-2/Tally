"""
Builds the final proposal: appends the complete Tally source code as section
5.5 "Complete System Source Code" and applies one consistent format to the
whole document. The original proposal is never modified; a copy is written.

Document format
  * All text: Times New Roman, 12 pt, 1.5 line spacing (body, headings,
    tables, captions, references, table of contents, footer).
  * Existing alignment and indentation are kept (body justified, headings
    left/centred, references with hanging indents).
  * Table of contents: right-aligned page numbers on a dot-leader tab stop.
  * Footer: centred page number (not shown on the title page).
  * Program code is the one deliberate exception: it is set compactly in a
    monospaced font (Courier New) at CODE_PT, single-spaced, two columns, so
    the complete source fits in far fewer pages. Every line is reproduced.

Usage
  python -I append_source.py --proposal IN.docx --root PROJECT_DIR --out OUT.docx
  python -I append_source.py --toc-pages pages.json --out OUT.docx   (pass 2)

Pass 2 takes the page numbers Word measured (measure-pages.ps1) and writes
them into the table of contents.
"""
import argparse
import copy
import json
import os
import re
import sys

import docx
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt

BODY_FONT = "Times New Roman"
BODY_PT = 12
LINE_SPACING = 1.5
CODE_FONT = "Courier New"
CODE_PT = 6
CODE_BLANK_PT = 3        # empty code lines are kept, at half height
CODE_LINE_PT = 6.5           # exact line height for code (single spacing is ~6.8 pt)
CODE_COLUMNS = 2
CODE_COLUMN_GAP_TWIPS = 216  # 0.15 inch
CODE_HANG = Inches(0.06)     # continuation indent for a wrapped code line

# ---------------------------------------------------------------------------
# Which files make up "the complete source code", in reading order
# ---------------------------------------------------------------------------
SOURCES = [
    "package.json", "next.config.js", "jsconfig.json", ".env.example", ".gitignore", "server.js",
    "src/server/db",
    "src/server/config.js", "src/server/app.js", "src/server/lib", "src/server/middleware",
    "src/server/services",
    "src/server/routes",
    "src/lib", "src/components",
    "src/app",
    "scripts",
    "tests",
]
CODE_EXT = {".js", ".jsx", ".mjs", ".cjs", ".json", ".sql", ".css", ".ps1", ".py", ""}
EXCLUDE_DIRS = {"node_modules", ".next", ".git", ".local-pg", ".test-pg", "__pycache__", "coverage"}
EXCLUDE_FILES = {"package-lock.json"}
SECRET_KEYS = re.compile(r"^(\s*(JWT_SECRET|QR_TOKEN_SECRET|SEED_PASSWORD|DATABASE_URL)\s*=\s*)(.*)$")


def collect(root):
    seen, files = set(), []
    for entry in SOURCES:
        path = os.path.join(root, entry)
        if os.path.isfile(path):
            candidates = [entry]
        elif os.path.isdir(path):
            candidates = []
            for d, dirs, names in os.walk(path):
                dirs[:] = sorted(x for x in dirs if x not in EXCLUDE_DIRS)
                for n in sorted(names):
                    candidates.append(os.path.relpath(os.path.join(d, n), root).replace(os.sep, "/"))
        else:
            raise SystemExit(f"missing source entry: {entry}")
        for rel in candidates:
            name = os.path.basename(rel)
            ext = os.path.splitext(name)[1] if not name.startswith(".") else ""
            if name.endswith(".example"):
                ext = ""
            if name in EXCLUDE_FILES or ext not in CODE_EXT or rel in seen:
                continue
            seen.add(rel)
            files.append(rel)
    return files


def read_source(root, rel):
    with open(os.path.join(root, rel), "r", encoding="utf-8") as fh:
        text = fh.read()
    lines = []
    for line in text.replace("\r\n", "\n").rstrip("\n").split("\n"):
        line = line.replace("\t", "  ")
        line = "".join(ch for ch in line if ord(ch) >= 0x20)  # XML-safe
        if rel.endswith(".env.example"):
            m = SECRET_KEYS.match(line)
            if m and m.group(3).strip():
                line = m.group(1) + "<REDACTED>"
        lines.append(line)
    return lines


# ---------------------------------------------------------------------------
# Formatting helpers
# ---------------------------------------------------------------------------
def set_run_font(run, name, size_pt):
    run.font.name = name
    run.font.size = Pt(size_pt)
    rpr = run._r.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.insert(0, fonts)
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        fonts.set(qn(attr), name)
    for attr in ("w:asciiTheme", "w:hAnsiTheme", "w:cstheme", "w:eastAsiaTheme"):
        if fonts.get(qn(attr)) is not None:
            del fonts.attrib[qn(attr)]
    szcs = rpr.find(qn("w:szCs"))
    if szcs is None:
        szcs = OxmlElement("w:szCs")
        rpr.append(szcs)
    szcs.set(qn("w:val"), str(int(size_pt * 2)))


def is_code(para):
    runs = [r for r in para.runs if r.text]
    return bool(runs) and all(r.font.name == CODE_FONT for r in runs)


def body_format(para):
    """Times New Roman 12 pt with true 1.5 line spacing; alignment kept."""
    para.paragraph_format.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
    for run in para.runs:
        set_run_font(run, BODY_FONT, BODY_PT)
    set_mark_font(para, BODY_FONT, BODY_PT)


def set_mark_font(para, name, size_pt):
    """Font of the paragraph mark, which sets the height of the paragraph's
    last line (and of an empty paragraph)."""
    size_half_points = str(int(round(size_pt * 2)))
    ppr = para._p.get_or_add_pPr()
    rpr = ppr.find(qn("w:rPr"))
    if rpr is None:
        rpr = OxmlElement("w:rPr")
        ppr.append(rpr)
    for tag in ("w:rFonts", "w:sz", "w:szCs"):
        el = rpr.find(qn(tag))
        if el is not None:
            rpr.remove(el)
    fonts = OxmlElement("w:rFonts")
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        fonts.set(qn(attr), name)
    sz = OxmlElement("w:sz")
    sz.set(qn("w:val"), size_half_points)
    szcs = OxmlElement("w:szCs")
    szcs.set(qn("w:val"), size_half_points)
    rpr.insert(0, fonts)
    rpr.append(sz)
    rpr.append(szcs)


def code_format(para, text_present=True):
    pf = para.paragraph_format
    pf.alignment = WD_ALIGN_PARAGRAPH.LEFT
    if text_present:
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        pf.line_spacing = Pt(CODE_LINE_PT)
    else:
        pf.line_spacing_rule = WD_LINE_SPACING.SINGLE
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    pf.left_indent = CODE_HANG
    pf.first_line_indent = -CODE_HANG
    pf.keep_with_next = False
    size = CODE_PT if text_present else CODE_BLANK_PT
    for run in para.runs:
        set_run_font(run, CODE_FONT, size)
    set_mark_font(para, CODE_FONT, size)


def clone(template, text):
    el = copy.deepcopy(template._p)
    for r in el.findall(qn("w:r"))[1:]:
        el.remove(r)
    for child in list(el):
        if child.tag in (qn("w:hyperlink"), qn("w:bookmarkStart"), qn("w:bookmarkEnd")):
            el.remove(child)
    ppr = el.find(qn("w:pPr"))
    if ppr is not None:
        for tag in ("w:sectPr", "w:pageBreakBefore"):
            x = ppr.find(qn(tag))
            if x is not None:
                ppr.remove(x)
    para = docx.text.paragraph.Paragraph(el, template._parent)
    run = para.runs[0]
    for t in run._r.findall(qn("w:t")) + run._r.findall(qn("w:br")) + run._r.findall(qn("w:tab")):
        run._r.remove(t)
    run.text = text
    return para


def set_text(para, text):
    runs = para.runs
    runs[0].text = text
    for r in runs[1:]:
        r._r.getparent().remove(r._r)


def find(doc, text, start=0):
    for i, p in enumerate(doc.paragraphs):
        if i >= start and p.text.strip() == text:
            return i
    raise SystemExit(f"paragraph not found: {text!r}")


def section_props(base, columns, continuous, keep_headers):
    """A copy of the document's section properties for a new section."""
    sp = copy.deepcopy(base)
    if not keep_headers:
        for tag in ("w:headerReference", "w:footerReference", "w:titlePg"):
            for el in sp.findall(qn(tag)):
                sp.remove(el)
    pg = sp.find(qn("w:pgNumType"))
    if pg is not None and pg.get(qn("w:start")) is not None:
        del pg.attrib[qn("w:start")]
    t = sp.find(qn("w:type"))
    if t is not None:
        sp.remove(t)
    if continuous:
        t = OxmlElement("w:type")
        t.set(qn("w:val"), "continuous")
        sp.insert(0, t)
    cols = sp.find(qn("w:cols"))
    if cols is None:
        cols = OxmlElement("w:cols")
        grid = sp.find(qn("w:docGrid"))
        (grid.addprevious if grid is not None else sp.append)(cols)
    for a in list(cols.attrib):
        del cols.attrib[a]
    if columns > 1:
        cols.set(qn("w:num"), str(columns))
        cols.set(qn("w:space"), str(CODE_COLUMN_GAP_TWIPS))
    else:
        cols.set(qn("w:space"), "708")
    return sp


def add_page_numbers(doc):
    """Centred PAGE field in the footer; the title page shows none."""
    sec = doc.sections[0]
    sec.different_first_page_header_footer = True
    footer = sec.footer
    footer.is_linked_to_previous = False
    p = footer.paragraphs[0] if footer.paragraphs else footer.add_paragraph()
    for r in list(p.runs):
        r._r.getparent().remove(r._r)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for kind, text in (("begin", None), (None, " PAGE "), ("separate", None), (None, "1"), ("end", None)):
        run = p.add_run()
        if kind:
            fc = OxmlElement("w:fldChar")
            fc.set(qn("w:fldCharType"), kind)
            run._r.append(fc)
        elif text == " PAGE ":
            it = OxmlElement("w:instrText")
            it.set(qn("xml:space"), "preserve")
            it.text = text
            run._r.append(it)
        else:
            run.text = text
        set_run_font(run, BODY_FONT, BODY_PT)


TOC_LINE = re.compile(r"^(.*?\S)\s*(?:\.{3,}\s*|\t)(\d*)\s*$")


def toc_paragraphs(doc):
    P = doc.paragraphs
    start = find(doc, "TABLE OF CONTENTS")
    end = find(doc, "CHAPTER ONE", start=start)
    return [p for p in P[start + 1:end] if TOC_LINE.match(p.text)]


def toc_set(para, title, number, text_width):
    """'Title<TAB>N' on a right-aligned dot-leader tab stop at the margin."""
    set_text(para, f"{title}\t{number}")
    tabs = para._p.get_or_add_pPr().find(qn("w:tabs"))
    if tabs is not None:
        tabs.getparent().remove(tabs)
    para.paragraph_format.tab_stops.add_tab_stop(text_width, WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
    para.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT


# ---------------------------------------------------------------------------
# Pass 1
# ---------------------------------------------------------------------------
def pass_one(args):
    doc = docx.Document(args.proposal)
    sec = doc.sections[0]
    text_width = sec.page_width - sec.left_margin - sec.right_margin

    # 1. Default style, then every non-code paragraph (body and tables).
    normal = doc.styles["Normal"]
    normal.font.name = BODY_FONT
    normal.font.size = Pt(BODY_PT)
    normal.element.get_or_add_rPr()
    normal.paragraph_format.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
    rfonts = normal.element.rPr.find(qn("w:rFonts"))
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        rfonts.set(qn(attr), BODY_FONT)

    body_paras = list(doc.paragraphs)
    code_flags = [is_code(p) for p in body_paras]
    existing_code = 0
    for i, p in enumerate(body_paras):
        if code_flags[i]:
            code_format(p)
            existing_code += 1
        elif not p.text.strip() and 0 < i < len(body_paras) - 1 and code_flags[i - 1] and code_flags[i + 1]:
            code_format(p, text_present=False)  # blank line inside an existing listing
        else:
            body_format(p)
    for t in doc.tables:
        for row in t.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    body_format(p)

    # 2. Table of contents: aligned page numbers on a dot-leader tab.
    for p in toc_paragraphs(doc):
        m = TOC_LINE.match(p.text)
        toc_set(p, m.group(1), m.group(2) or "0", text_width)

    # 3. Section 5.5 after the last paragraph of 5.4.
    P = doc.paragraphs
    h54 = find(doc, "5.4 Proposed Core Source Code", start=100)
    refs = find(doc, "REFERENCES", start=h54)
    tpl_heading = P[h54]
    tpl_caption = next(p for p in P[h54:refs] if p.text.startswith("Listing 5."))
    tpl_code = next(p for p in P[h54:refs] if is_code(p))
    anchor = P[max(i for i in range(h54, refs) if P[i].text.strip())]._p

    def add(para):
        nonlocal anchor
        anchor.addnext(para._p)
        anchor = para._p
        return para

    base = doc.sections[-1]._sectPr
    heading = add(clone(tpl_heading, "5.5 Complete System Source Code"))
    heading.paragraph_format.keep_with_next = True
    # Single-column section ends at the 5.5 heading; the code follows in a
    # continuous two-column section on the same page.
    heading._p.get_or_add_pPr().append(section_props(base, 1, continuous=False, keep_headers=True))

    files = collect(args.root)
    listing = 3  # the proposal already has Listings 5.1 and 5.2
    lines_total = 0
    last = None
    for rel in files:
        cap = add(clone(tpl_caption, f"Listing 5.{listing}: {rel}"))
        cap.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT
        cap.paragraph_format.keep_with_next = True
        cap.paragraph_format.space_before = Pt(6)
        cap.paragraph_format.space_after = Pt(0)
        body_format(cap)
        listing += 1
        for line in read_source(args.root, rel):
            last = add(clone(tpl_code, line))
            code_format(last, text_present=bool(line.strip()))
            lines_total += 1
    last._p.get_or_add_pPr().append(section_props(base, CODE_COLUMNS, continuous=True, keep_headers=False))

    # The final section (References onward) continues straight on; REFERENCES
    # already starts on a new page.
    final = doc.sections[-1]._sectPr
    for t in final.findall(qn("w:type")):
        final.remove(t)
    t = OxmlElement("w:type")
    t.set(qn("w:val"), "continuous")
    final.insert(0, t)

    # 4. Table of contents line for 5.5 (page filled in by pass 2).
    toc = toc_paragraphs(doc)
    toc54 = next(p for p in toc if p.text.startswith("5.4 "))
    new = clone(toc54, "")
    toc54._p.addnext(new._p)
    toc_set(new, "5.5 Complete System Source Code", "0", text_width)

    # 5. Page numbers in the footer.
    add_page_numbers(doc)

    doc.save(args.out)
    print(json.dumps({"files": len(files), "codeLines": lines_total, "listings": listing - 3,
                      "existingCodeParagraphsRestyled": existing_code}))


# ---------------------------------------------------------------------------
# Pass 2
# ---------------------------------------------------------------------------
def pass_two(args):
    with open(args.toc_pages, "r", encoding="utf-8-sig") as fh:
        measured = json.load(fh)["headings"]
    measured = {k.upper(): v for k, v in measured.items()}
    measured.setdefault("TITLE PAGE", 1)
    doc = docx.Document(args.out)
    sec = doc.sections[0]
    text_width = sec.page_width - sec.left_margin - sec.right_margin
    changed, missing = [], []
    for p in toc_paragraphs(doc):
        m = TOC_LINE.match(p.text)
        title = m.group(1)
        key = (title.split(":")[0] if title.upper().startswith("CHAPTER") else title).strip().upper()
        if key not in measured:
            missing.append(title)
            continue
        if m.group(2) != str(measured[key]):
            changed.append(f"{title}: {m.group(2)} -> {measured[key]}")
        toc_set(p, title, measured[key], text_width)
    doc.save(args.out)
    print(json.dumps({"changed": changed, "missing": missing}, ensure_ascii=False))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--proposal")
    ap.add_argument("--root")
    ap.add_argument("--out", required=True)
    ap.add_argument("--toc-pages")
    a = ap.parse_args()
    if a.toc_pages:
        pass_two(a)
    elif a.proposal and a.root:
        pass_one(a)
    else:
        sys.exit("give --proposal and --root (pass 1) or --toc-pages (pass 2)")
