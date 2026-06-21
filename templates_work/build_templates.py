import re, zipfile, os, shutil, subprocess

SKILLS_DIR = r"C:\Users\Nico\AppData\Roaming\Claude\local-agent-mode-sessions\skills-plugin\58c49fb0-66a8-4ee6-a8ec-22d9ad8ff661\c57aaae0-f611-4e77-b860-d4871129cd9f\skills\docx"
WORK = "D:/www/offres/templates_work"
OUT = "D:/www/offres/backend/data/templates"

SOURCES = {
    "fr": r"C:\Users\Nico\Downloads\BWT PB DVI - Novo Nordisk - NALB20260042-02.docx",
    "nl": r"C:\Users\Nico\Downloads\BWT PB DVI - Janssen Pharma Beerse - NALB20260045-01.docx",
}

def unpack(src, dest):
    if os.path.exists(dest):
        shutil.rmtree(dest)
    subprocess.run(["python", os.path.join(SKILLS_DIR, "scripts/office/unpack.py"), src, dest], check=True)

def replace_in_xml(xml, old, new, count=1):
    """Replace with verification"""
    if old not in xml:
        return xml, False
    return xml.replace(old, new, count), True

def replace_text_element(xml, needle, placeholder):
    """Find a <w:t> containing needle and replace entire text content"""
    idx = xml.find(needle)
    if idx < 0:
        return xml, False
    t_start = xml.rfind('<w:t', idx - 100, idx)
    if t_start < 0:
        return xml, False
    t_end = xml.find('</w:t>', idx) + len('</w:t>')
    old = xml[t_start:t_end]
    # Keep the <w:t...> tag, replace text
    tag_end = old.find('>') + 1
    new = old[:tag_end] + placeholder + '</w:t>'
    return xml[:t_start] + new + xml[t_end:], True

def process(lang):
    src = SOURCES[lang]
    work_dir = os.path.join(WORK, f"tpl_{lang}")
    unpack(src, work_dir)

    doc_path = os.path.join(work_dir, "word", "document.xml")
    with open(doc_path, 'r', encoding='utf-8') as f:
        xml = f.read()

    ok_count = 0
    fail_list = []

    def do(name, old, new, count=1):
        nonlocal xml, ok_count
        x, found = replace_in_xml(xml, old, new, count)
        if found:
            xml = x
            ok_count += 1
        else:
            fail_list.append(name + " (exact)")

    def do_text(name, needle, placeholder):
        nonlocal xml, ok_count
        x, found = replace_text_element(xml, needle, placeholder)
        if found:
            xml = x
            ok_count += 1
        else:
            fail_list.append(name + " (text)")

    # === CLIENT NAME (with trailing space, xml:space="preserve") ===
    if lang == 'fr':
        do("CLIENT_NAME", "Novo Nordisk </w:t>", "{{CLIENT_NAME}} </w:t>")
        do("CLIENT_ADDRESS", ">Font St Landry 10</w:t>", ">{{CLIENT_ADDRESS}}</w:t>")
        do("CLIENT_POSTAL_CITY", ">1120 Bruxelles</w:t>", ">{{CLIENT_POSTAL_CITY}}</w:t>")
        do("DATE_LINE", ">Bruxelles, le 15/04/2026</w:t>", ">{{DATE_LINE}}</w:t>")
        do_text("CLIENT_REFERENCE", "Remplacement Septron", "{{CLIENT_REFERENCE}}")
        do("OFFER_FULL_NUMBER", " NALB20260042-02</w:t>", " {{OFFER_FULL_NUMBER}}</w:t>")
        do_text("GREETING", "Monsieur David Bochkoltz,", "{{GREETING}}")
        do_text("BODY_TEXT", "Nous vous remercions", "{{BODY_TEXT}}")
        do_text("CLOSING", "Souhaitant avoir", "{{CLOSING}}")
        do("VALIDITY", " 1 mois</w:t>", " {{VALIDITY}}</w:t>")
        do_text("DELIVERY_TIME", "2 de stock sous reserve", "{{DELIVERY_TIME}}")
        do("REMARKS", ": NA</w:t>", ": {{REMARKS}}</w:t>")
        do("DELIVERY_LINE1", ">Novo Nordisk Production Belgium SA</w:t>", ">{{DELIVERY_LINE1}}</w:t>")
        do("DELIVERY_LINE2", ">Font St Landry 10</w:t>", ">{{DELIVERY_LINE2}}</w:t>")
        do("DELIVERY_LINE3", ">1120 Neder-over-Hembeek</w:t>", ">{{DELIVERY_LINE3}}</w:t>")
        first_ref, first_desc, first_qty, first_unit, first_total = 'P0977059A', 'Module EDI SMH20', '2', '15 826.00', '31 652.00'
        subtotal_val = '23 613.00'
    else:
        do("CLIENT_NAME", "Janssen Pharma Beerse </w:t>", "{{CLIENT_NAME}} </w:t>")
        do("CLIENT_ADDRESS", ">Turnoutseweg 30</w:t>", ">{{CLIENT_ADDRESS}}</w:t>")
        do("CLIENT_POSTAL_CITY", ">2340 Beerse</w:t>", ">{{CLIENT_POSTAL_CITY}}</w:t>")
        do("DATE_LINE", ">Brussel, op 15/04/2026</w:t>", ">{{DATE_LINE}}</w:t>")
        do_text("CLIENT_REFERENCE", "Aanvraag bestelbon", "{{CLIENT_REFERENCE}}")
        do("OFFER_FULL_NUMBER", " NALB20260045-01</w:t>", " {{OFFER_FULL_NUMBER}}</w:t>")
        do("GREETING", " Beste,</w:t>", " {{GREETING}}</w:t>")
        do_text("BODY_TEXT", "Wij danken u voor uw aanvraag", "{{BODY_TEXT}}")
        do_text("CLOSING", "In de hoop dat wij", "{{CLOSING}}")
        do("VALIDITY", " 1 maand</w:t>", " {{VALIDITY}}</w:t>")
        do_text("DELIVERY_TIME", "Interventie van 7,8", "{{DELIVERY_TIME}}")
        do("REMARKS", ": NA</w:t>", ": {{REMARKS}}</w:t>")
        do("DELIVERY_LINE1", ">Janssen Pharma Beerse</w:t>", ">{{DELIVERY_LINE1}}</w:t>")
        do("DELIVERY_LINE2", ">Turnoutseweg 30</w:t>", ">{{DELIVERY_LINE2}}</w:t>")
        do("DELIVERY_LINE3", ">2340 Beerse</w:t>", ">{{DELIVERY_LINE3}}</w:t>")
        first_ref, first_desc, first_qty, first_unit, first_total = 'P00MOHPE', 'Arbeidsloon', '28', '135.00', '3 780.00'
        subtotal_val = '5 172.00'

    # Country
    do("CLIENT_COUNTRY", ">BELGIQUE</w:t>", ">{{CLIENT_COUNTRY}}</w:t>")

    # === TABLE ROWS ===
    tr_positions = []
    pos = 0
    while True:
        start = xml.find('<w:tr ', pos)
        if start == -1: break
        end = xml.find('</w:tr>', start) + len('</w:tr>')
        row_xml = xml[start:end]
        texts = ' '.join(re.findall(r'<w:t[^>]*>(.*?)</w:t>', row_xml))
        tr_positions.append((start, end, texts, row_xml))
        pos = end

    subtotal_idx = None
    for i, (s, e, t, _) in enumerate(tr_positions):
        if 'Sous-total' in t or 'Subtotaal' in t:
            subtotal_idx = i
            break

    if subtotal_idx and subtotal_idx > 2:
        data_rows = list(range(2, subtotal_idx))
        template_row = tr_positions[2][3]

        # Placeholders in template row
        template_row = template_row.replace('>' + first_ref + '</w:t>', '>{{ROW_REF}}</w:t>', 1)
        # Description might have special chars
        idx = template_row.find(first_desc)
        if idx > 0:
            ts = template_row.rfind('<w:t', idx-80, idx)
            te = template_row.find('</w:t>', idx) + len('</w:t>')
            tag_end = template_row[ts:te].find('>') + ts + 1
            template_row = template_row[:tag_end] + '{{ROW_DESC}}' + template_row[te-len('</w:t>'):]

        template_row = template_row.replace('>' + first_qty + '</w:t>', '>{{ROW_QTY}}</w:t>', 1)
        template_row = template_row.replace('>' + first_unit + '</w:t>', '>{{ROW_UNIT}}</w:t>', 1)
        template_row = template_row.replace('>' + first_total + '</w:t>', '>{{ROW_TOTAL}}</w:t>', 1)

        # Remove extra data rows (backwards)
        for i in reversed(data_rows[1:]):
            s, e = tr_positions[i][0], tr_positions[i][1]
            xml = xml[:s] + xml[e:]

        # Replace first data row
        s, e = tr_positions[2][0], tr_positions[2][1]
        xml = xml[:s] + '<!--ROWS_START-->' + template_row + '<!--ROWS_END-->' + xml[e:]

        ok_count += 5  # ROW_*

        # Subtotal & Total
        do("SUBTOTAL", '>' + subtotal_val + '</w:t>', '>{{SUBTOTAL}}</w:t>')
        do("TOTAL_HT", '>' + subtotal_val + '</w:t>', '>{{TOTAL_HT}}</w:t>')

    # Last BELGIQUE = delivery country
    do("DELIVERY_LINE4", ">BELGIQUE</w:t>", ">{{DELIVERY_LINE4}}</w:t>")

    # Save
    with open(doc_path, 'w', encoding='utf-8') as f:
        f.write(xml)

    # Verify
    placeholders = sorted(set(re.findall(r'\{\{(\w+)\}\}', xml)))
    expected = ['BODY_TEXT', 'CLIENT_ADDRESS', 'CLIENT_COUNTRY', 'CLIENT_NAME',
                'CLIENT_POSTAL_CITY', 'CLIENT_REFERENCE', 'CLOSING', 'DATE_LINE',
                'DELIVERY_LINE1', 'DELIVERY_LINE2', 'DELIVERY_LINE3', 'DELIVERY_LINE4',
                'DELIVERY_TIME', 'GREETING', 'OFFER_FULL_NUMBER',
                'REMARKS', 'ROW_DESC', 'ROW_QTY', 'ROW_REF', 'ROW_TOTAL', 'ROW_UNIT',
                'SUBTOTAL', 'TOTAL_HT', 'VALIDITY']
    missing = [e for e in expected if e not in placeholders]
    print(f"  OK: {ok_count}, Failed: {fail_list}")
    print(f"  Placeholders ({len(placeholders)}): {placeholders}")
    if missing:
        print(f"  MISSING: {missing}")
    else:
        print("  All OK!")

    # Pack
    output = os.path.join(OUT, f"template_{lang}.docx")
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as zf:
        for root, dirs, files in os.walk(work_dir):
            for file in files:
                fp = os.path.join(root, file)
                zf.write(fp, os.path.relpath(fp, work_dir))
    print(f"  Packed: {os.path.getsize(output)} bytes\n")

print("=== Building FR template ===")
process('fr')
print("=== Building NL template ===")
process('nl')
