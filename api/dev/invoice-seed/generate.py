#!/usr/bin/env python3
"""
Generates a generous invoicing dataset for local development (specs/invoicing.md, INV-009):
three properties, three issuers (one archived), ~150 bookings over 2025-2026 with their charges,
invoices (simplified and complete) and rectifying invoices, plus one simple PDF per invoice.

Outputs:
  out/seed.sql      inserts everything (one transaction)
  out/cleanup.sql   removes everything it inserted (invoices are immutable: it disables the
                    triggers for the duration of the transaction)
  <documents>/...   the invoice PDFs, where LocalDocumentStorage reads them (data/documents
                    relative to the API's working directory)

The API must run WITHOUT BUCKET_PRIVATE so it reads the PDFs from disk. Deterministic: the same
arguments always produce the same ids, numbers and files.

Usage:
  python3 generate.py --account-id <uuid> --user-id <uuid> [--documents DIR ...] [--today YYYY-MM-DD]
"""

import argparse
import datetime as dt
import hashlib
import json
import os
import random
import uuid
from decimal import ROUND_HALF_UP, Decimal

HERE = os.path.dirname(os.path.abspath(__file__))
NS = uuid.UUID("6b0b8a52-6a43-4c55-9d1e-6f1f3b2a9c10")
REFORM = dt.date(2026, 12, 1)  # IVA 10% on tourist stays from this date (RDL 29/2026)

SPAIN = "dada84ee-9f57-4c74-954e-8287748a669a"
GEO = {
    "malaga_prov": "040d8378-164b-433e-8be3-7faca8b51efe",
    "madrid_prov": "651615ca-93c9-451b-b4c7-3339f6dd5e1d",
    "nerja": "51c5f7c4-3168-4a78-8922-78adc6658705",
    "malaga": "ed89e94b-0f6f-4122-adcd-d294facea355",
    "madrid": "93a02dcb-f8cb-47b8-a4b8-e05d68667dce",
}


def uid(*parts) -> str:
    return str(uuid.uuid5(NS, "/".join(str(p) for p in parts)))


def q(value) -> str:
    """SQL literal."""
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, Decimal)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def jq(obj) -> str:
    return q(json.dumps(obj, ensure_ascii=False)) + "::jsonb"


def half_up(value: Decimal) -> int:
    return int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


# --- Issuers and properties --------------------------------------------------------------------

ISSUERS = [
    {
        "key": "laura",
        "type": "individual",
        "legal_name": "Laura Martín Ruiz",
        "tax_id": "12345678Z",
        "address": "Calle Pintada 14",
        "postal_code": "29780",
        "city": "Nerja",
        "province": "Málaga",
        "province_id": GEO["malaga_prov"],
        "city_id": GEO["nerja"],
        "email": "laura@example.com",
        "phone": "+34 600 111 222",
        "footer_text": "Inscrita en el Registro de Turismo de Andalucía.",
        "default": True,
        "archived": False,
    },
    {
        "key": "solymar",
        "type": "company",
        "legal_name": "Alojamientos Sol y Mar SL",
        "tax_id": "B93456785",
        "address": "Calle Fuencarral 120, 3º",
        "postal_code": "28010",
        "city": "Madrid",
        "province": "Madrid",
        "province_id": GEO["madrid_prov"],
        "city_id": GEO["madrid"],
        "email": "facturas@solymar.example",
        "phone": "+34 910 000 000",
        "footer_text": "Alojamientos Sol y Mar SL · Registro Mercantil de Madrid, tomo 1, folio 1, hoja M-1.",
        "default": False,
        "archived": False,
    },
    {
        # Invoiced the Ático until mid-2025, then archived: its book can still be exported.
        "key": "cb",
        "type": "community",
        "legal_name": "Martín Ruiz y Otro CB",
        "tax_id": "E29876543",
        "address": "Paseo de Reding 3",
        "postal_code": "29016",
        "city": "Málaga",
        "province": "Málaga",
        "province_id": GEO["malaga_prov"],
        "city_id": GEO["malaga"],
        "email": None,
        "phone": None,
        "footer_text": None,
        "default": False,
        "archived": True,
    },
]

PROPERTIES = [
    {
        "key": "azul",
        "name": "Casa Azul (seed)",
        "address": "Calle Carabeo 22",
        "zipcode": "29780",
        "city": "Nerja",
        "province_id": GEO["malaga_prov"],
        "city_id": GEO["nerja"],
        "license": "VFT/MA/48211",
        "issuer": None,  # the default (Laura)
        "price_night": (9000, 16000),
    },
    {
        "key": "atico",
        "name": "Ático Malagueta (seed)",
        "address": "Paseo Marítimo Ciudad de Melilla 9, 7ºB",
        "zipcode": "29016",
        "city": "Málaga",
        "province_id": GEO["malaga_prov"],
        "city_id": GEO["malaga"],
        "license": "VFT/MA/30177",
        "issuer": None,  # the default now; the CB until 2025-06-30
        "price_night": (11000, 21000),
    },
    {
        "key": "loft",
        "name": "Loft Chamberí (seed)",
        "address": "Calle de Eloy Gonzalo 27, 2º",
        "zipcode": "28010",
        "city": "Madrid",
        "province_id": GEO["madrid_prov"],
        "city_id": GEO["madrid"],
        "license": "VT-6512",
        "issuer": "solymar",
        "price_night": (8500, 14000),
    },
]

FIRST_NAMES = ["John", "Emma", "Lukas", "Sofia", "Pierre", "Giulia", "Lars", "Ana", "Javier", "Marta", "Olivia", "Noah",
               "Hannah", "Mateo", "Chloé", "Jan", "Eva", "Tom", "Inés", "Pablo"]
LAST_NAMES = ["Smith", "Müller", "Rossi", "Dubois", "Jensen", "García", "López", "Novak", "Brown", "Fernández",
              "Schmidt", "Bianchi", "Martin", "Svensson", "Pérez", "Wilson", "Moreau", "Kowalski"]
FOREIGN = [("GB", "London", "1 High Street", "SW1A 1AA"), ("DE", "Berlin", "Unter den Linden 5", "10117"),
           ("FR", "Paris", "12 Rue de Rivoli", "75001"), ("IT", "Milano", "Via Torino 8", "20123"),
           ("NL", "Amsterdam", "Damrak 20", "1012 LG"), ("SE", "Stockholm", "Drottninggatan 3", "111 51")]
COMPANIES = [("Acme Consulting GmbH", "DE", "DE811907980", "Friedrichstraße 100", "10117", "Berlin"),
             ("Nordic Travel AB", "SE", "SE556677889901", "Kungsgatan 12", "111 43", "Stockholm"),
             ("Innovatech Soluciones SL", "ES", "B85123459", "Calle Serrano 45", "28001", "Madrid"),
             ("Eventos del Sur SA", "ES", "A29111117", "Calle Larios 2", "29005", "Málaga")]
EXTRAS = [  # description, category, unit price (VAT included)
    ("Alquiler de bicicletas", "standard", 2500, 21),
    ("Desayuno", "food_and_beverage", 1200, 10),
    ("Traslado al aeropuerto", "passenger_transport", 4500, 10),
    ("Late check-out", "standard", 3000, 21),
    ("Cuna y trona", "standard", 1500, 21),
]
CHANNELS = ["airbnb"] * 5 + ["booking"] * 3 + ["direct"] * 2 + ["vrbo"]


def line_amounts(quantity: int, unit: int, includes_tax: bool, rate: int):
    """(amount, base, tax) as booking-charges computes them."""
    if rate == 0:
        total = quantity * unit
        return total, total, 0
    if includes_tax:
        amount = quantity * unit
        tax = half_up(Decimal(amount) * rate / (100 + rate))
        return amount, amount - tax, tax
    base = quantity * unit
    tax = half_up(Decimal(base) * rate / 100)
    return base + tax, base, tax


def make_line(ltype, description, category, quantity, unit, includes_tax, stay_rate, nights):
    """A charge line with its VAT treatment (CHG rules: before the reform, long stays)."""
    follows_stay = ltype in ("stay", "stay_cleaning", "tourist_tax")
    exemption = None
    if follows_stay and nights >= 31:
        exemption = "long_stay"
    elif follows_stay and stay_rate == 0:
        exemption = "before_reform"
    if exemption:
        amount, base, tax = line_amounts(quantity, unit, True, 0)
        return dict(type=ltype, description=description, category=category, quantity=quantity, unit=unit,
                    includes_tax=True, treatment="exempt", exemption=exemption, regime=None, rate=Decimal("0.00"),
                    amount=amount, base=base, tax=tax)
    rate = stay_rate if follows_stay else {"standard": 21}.get(category, 10)
    amount, base, tax = line_amounts(quantity, unit, includes_tax, rate)
    return dict(type=ltype, description=description, category=category, quantity=quantity, unit=unit,
                includes_tax=includes_tax, treatment="taxable", exemption=None, regime="iva",
                rate=Decimal(rate).quantize(Decimal("0.01")), amount=amount, base=base, tax=tax)


def negate(line):
    return {**line, "unit": -line["unit"], "amount": -line["amount"], "base": -line["base"], "tax": -line["tax"]}


# --- A tiny PDF writer (Helvetica, cp1252) ------------------------------------------------------

def pdf(lines_of_text) -> bytes:
    def esc(text):
        return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    ops = ["BT", "/F1 10 Tf", "14 TL", "50 790 Td"]
    for i, (size, text) in enumerate(lines_of_text):
        ops.append(f"/F1 {size} Tf")
        ops.append(f"({esc(text)}) Tj T*" if i else f"({esc(text)}) Tj T*")
    ops.append("ET")
    stream = "\n".join(ops).encode("cp1252", errors="replace")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for n, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{n} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


def money(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    cents = abs(cents)
    euros = f"{cents // 100:,}".replace(",", ".")
    return f"{sign}{euros},{cents % 100:02d} EUR"


def invoice_pdf(inv) -> bytes:
    title = {"invoice": "FACTURA", "rectifying": "FACTURA RECTIFICATIVA"}[inv["kind"]]
    if inv["type"] == "simplified":
        title += " SIMPLIFICADA"
    text = [(16, title), (9, "Documento de prueba generado por api/dev/invoice-seed (no es una factura real)"), (10, "")]
    issuer = inv["issuer_snapshot"]
    text += [(10, f"Emisor: {issuer['legal_name']} - NIF {issuer['tax_id']}"),
             (10, f"Numero: {inv['full_number']}    Fecha de expedicion: {inv['issue_date'].strftime('%d/%m/%Y')}")]
    if inv["rectifies_number"]:
        text.append((10, f"Rectifica a: {inv['rectifies_number']} ({inv['reason']})"))
    rec = inv["recipient"]
    if rec:
        doc = f" - {rec['tax_id']['number']}" if rec.get("tax_id") else ""
        text.append((10, f"Cliente: {rec['name']}{doc}"))
    b = inv["booking_snapshot"]
    text += [(10, f"Estancia: {b['property_name']}, {b['check_in']} -> {b['check_out']} ({b['nights']} noches)"), (10, "")]
    for line in inv["lines"]:
        label = line["description"] or {"stay": "Alojamiento", "stay_cleaning": "Limpieza", "tourist_tax": "Tasa turistica",
                                        "extra": "Extra"}[line["type"]]
        tag = {"cancelled": "[ANULADO] ", "new": "[NUEVO] ", "original": ""}[line["source"]]
        rate = "Exento" if line["treatment"] == "exempt" else f"{line['rate']:f}".rstrip("0").rstrip(".") + " %"
        text.append((10, f"{tag}{label} x{line['quantity']}: base {money(line['base'])}, IVA {rate} {money(line['tax'])}"))
    text += [(10, ""), (12, f"TOTAL: {money(inv['total'])}")]
    return pdf(text)


# --- The dataset ---------------------------------------------------------------------------------

def build(account_id, user_id, today):
    rnd = random.Random(20261211)
    issuers = {i["key"]: {**i, "id": uid("issuer", i["key"])} for i in ISSUERS}
    properties = {p["key"]: {**p, "id": uid("property", p["key"])} for p in PROPERTIES}

    bookings = []
    for prop in PROPERTIES:
        day = dt.date(2025, 1, 3) + dt.timedelta(days=rnd.randint(0, 6))
        n = 0
        while day < today + dt.timedelta(days=40):
            n += 1
            long_stay = rnd.random() < 0.03
            nights = rnd.randint(31, 45) if long_stay else rnd.choice([2, 2, 3, 3, 4, 5, 7, 7, 10, 14])
            check_in, check_out = day, day + dt.timedelta(days=nights)
            bookings.append(dict(prop=prop["key"], n=n, check_in=check_in, check_out=check_out, nights=nights,
                                 channel=rnd.choice(CHANNELS)))
            day = check_out + dt.timedelta(days=rnd.randint(1, 9))

    invoices, charges, cancelled_bookings = [], {}, set()
    for b in bookings:
        prop = properties[b["prop"]]
        bid = uid("booking", b["prop"], b["n"])
        b["id"] = bid
        b["event_id"] = uid("event", b["prop"], b["n"])
        b["channel_id"] = (f"HM{rnd.randint(10_000_000, 99_999_999)}" if b["channel"] == "airbnb"
                           else str(rnd.randint(4_000_000_000, 4_999_999_999)) if b["channel"] == "booking"
                           else f"SEED{rnd.randint(100000, 999999)}")
        b["first"], b["last"] = rnd.choice(FIRST_NAMES), rnd.choice(LAST_NAMES)
        b["adults"] = rnd.randint(1, 4)
        stay_rate = 10 if b["check_in"] >= REFORM else 0
        includes_tax = b["channel"] != "direct" or rnd.random() < 0.4
        price = rnd.randint(*prop["price_night"]) // 100 * 100
        lines = [make_line("stay", None, "accommodation_and_services", b["nights"], price, includes_tax, stay_rate, b["nights"])]
        if b["nights"] >= 7 and rnd.random() < 0.5:
            lines.append(make_line("stay_cleaning", "Limpieza a mitad de estancia", "accommodation_and_services", 1, 4500,
                                   includes_tax, stay_rate, b["nights"]))
        if prop["key"] != "loft" and rnd.random() < 0.35:
            lines.append(make_line("tourist_tax", None, "accommodation_and_services", b["adults"] * min(b["nights"], 7), 200,
                                   True, stay_rate, b["nights"]))
        for desc, cat, unit, _ in rnd.sample(EXTRAS, k=rnd.choice([0, 0, 0, 1, 1, 2])):
            qty = b["nights"] if desc == "Desayuno" else 1
            lines.append(make_line("extra", desc, cat, qty, unit, True, stay_rate, b["nights"]))
        b["lines"] = lines
        b["tax_point"] = b["check_in"]

        # Invoiced at check-out (or a few days later); future stays aren't invoiced yet.
        issue = b["check_out"] + dt.timedelta(days=rnd.choice([0, 0, 1, 2, 3]))
        if issue > today:
            charges[bid] = dict(lines=lines, locked_at=None, tax_point=b["tax_point"])
            continue
        if prop["key"] == "atico" and issue <= dt.date(2025, 6, 30):
            issuer = issuers["cb"]
        elif prop["issuer"]:
            issuer = issuers[prop["issuer"]]
        else:
            issuer = issuers["laura"]
        total = sum(l["amount"] for l in lines)
        recipient = None
        if total > 40000 or rnd.random() < 0.3:
            r = rnd.random()
            if r < 0.15:
                name, country, vat, addr, pc, city = rnd.choice(COMPANIES)
                recipient = {"kind": "company", "name": name,
                             "tax_id": {"type": "nif" if country == "ES" else "vat_number", "number": vat, "country": country},
                             "address": addr, "postal_code": pc, "city": city, "country": country}
            elif r < 0.35:
                recipient = {"kind": "person", "name": f"{b['first']} {b['last']}",
                             "tax_id": {"type": "nif", "number": f"{rnd.randint(10_000_000, 99_999_999)}{'TRWAGMYFPDXBNJZSQVHLCKE'[0]}",
                                        "country": "ES"},
                             "address": "Calle Mayor 10", "postal_code": "28013", "city": "Madrid", "country": "ES"}
                num = int(recipient["tax_id"]["number"][:8])
                recipient["tax_id"]["number"] = f"{num}{'TRWAGMYFPDXBNJZSQVHLCKE'[num % 23]}"
            else:
                country, city, addr, pc = rnd.choice(FOREIGN)
                recipient = {"kind": "person", "name": f"{b['first']} {b['last']}",
                             "tax_id": {"type": "passport", "number": f"P{rnd.randint(1_000_000, 9_999_999)}", "country": country},
                             "address": addr, "postal_code": pc, "city": city, "country": country}
        itype = "complete" if recipient else "simplified"
        snapshot = dict(property_name=prop["name"], property_address=prop["address"], property_postal_code=prop["zipcode"],
                        property_city=prop["city"], tourist_license_number=prop["license"],
                        check_in=b["check_in"].isoformat(), check_out=b["check_out"].isoformat(), nights=b["nights"],
                        channel=b["channel"].capitalize(), channel_reference=b["channel_id"])
        original = dict(id=uid("invoice", bid, 0), booking=b, issuer=issuer, kind="invoice", type=itype,
                        issue_date=issue, recipient=recipient, booking_snapshot=snapshot, rectifies=None, reason=None,
                        note=None, lines=[{**l, "source": "original"} for l in lines])
        invoices.append(original)
        current = lines
        charges[bid] = dict(lines=lines, locked_at=issue, tax_point=b["tax_point"])

        # Some get a rectifying invoice, sometimes in a later quarter.
        roll = rnd.random()
        if roll < 0.12:
            rect_date = min(issue + dt.timedelta(days=rnd.choice([2, 10, 35, 60])), today)
            if roll < 0.04:
                reason, new, rec = "booking_cancelled", [], recipient
                cancelled_bookings.add(bid)
            elif roll < 0.09:
                reason = "amounts_changed"
                factor = Decimal(rnd.choice(["0.85", "0.9", "1.1"]))
                new = [make_line(l["type"], l["description"], l["category"], l["quantity"],
                                 half_up(Decimal(l["unit"]) * factor), l["includes_tax"],
                                 0 if l["treatment"] == "exempt" else int(l["rate"]), b["nights"]) for l in current]
                rec = recipient
            else:
                reason, new = "recipient_changed", current
                country, city, addr, pc = rnd.choice(FOREIGN)
                rec = {"kind": "person", "name": f"{b['first']} {b['last']}",
                       "tax_id": {"type": "passport", "number": f"P{rnd.randint(1_000_000, 9_999_999)}", "country": country},
                       "address": addr, "postal_code": pc, "city": city, "country": country}
            new_total = sum(l["amount"] for l in new)
            rtype = "complete" if (itype == "complete" or new_total > 40000 or reason == "recipient_changed") else itype
            if reason == "recipient_changed":
                rtype = itype  # keeps the type (no canje)
            if rtype == "complete" and rec is None:
                country, city, addr, pc = rnd.choice(FOREIGN)
                rec = {"kind": "person", "name": f"{b['first']} {b['last']}",
                       "tax_id": {"type": "passport", "number": f"P{rnd.randint(1_000_000, 9_999_999)}", "country": country},
                       "address": addr, "postal_code": pc, "city": city, "country": country}
            rlines = [{**negate(l), "source": "cancelled"} for l in current] + [{**l, "source": "new"} for l in new]
            invoices.append(dict(id=uid("invoice", bid, 1), booking=b, issuer=issuer, kind="rectifying", type=rtype,
                                 issue_date=rect_date, recipient=rec, booking_snapshot=snapshot, rectifies=original,
                                 reason=reason, note=None, lines=rlines))
            if new:
                charges[bid] = dict(lines=new, locked_at=rect_date, tax_point=b["tax_point"])

    # Number per issuer, kind and year, in order of issue; chain each issuer's invoices.
    invoices.sort(key=lambda i: (i["issue_date"], i["kind"] == "rectifying", i["booking"]["check_in"], i["id"]))
    counters, previous, series, per_day = {}, {}, {}, {}
    for inv in invoices:
        year = inv["issue_date"].year
        key = (inv["issuer"]["key"], inv["kind"], year)
        counters[key] = counters.get(key, 0) + 1
        series[key] = uid("series", *key)
        inv["series_id"] = series[key]
        inv["number"] = counters[key]
        inv["full_number"] = f"{'R' if inv['kind'] == 'rectifying' else ''}{year}-{counters[key]:04d}"
        # Later invoices of the same day get a later time: the order of issue is the order here.
        nth = per_day[inv["issue_date"]] = per_day.get(inv["issue_date"], -1) + 1
        inv["issued_at"] = f"{inv['issue_date'].isoformat()} {9 + nth // 60:02d}:{nth % 60:02d}:00 Europe/Madrid"
        inv["previous"] = previous.get(inv["issuer"]["key"])
        previous[inv["issuer"]["key"]] = inv["id"]
        inv["rectifies_number"] = inv["rectifies"]["full_number"] if inv["rectifies"] else None
        inv["base"] = sum(l["base"] for l in inv["lines"])
        inv["tax"] = sum(l["tax"] for l in inv["lines"])
        inv["total"] = sum(l["amount"] for l in inv["lines"])
        iss = inv["issuer"]
        inv["issuer_snapshot"] = {k: v for k, v in dict(
            type=iss["type"], legal_name=iss["legal_name"], tax_id=iss["tax_id"], address=iss["address"],
            postal_code=iss["postal_code"], city=iss["city"], province=iss["province"], country="ES",
            country_name_es="España", country_name_en="Spain", email=iss["email"], phone=iss["phone"],
            footer_text=iss["footer_text"]).items() if v is not None}
        inv["pdf_key"] = f"accounts/{account_id}/invoices/{iss['id']}/{year}/{inv['full_number']}-{inv['id']}.pdf"
        inv["pdf"] = invoice_pdf(inv)
    return issuers, properties, bookings, charges, cancelled_bookings, invoices, counters, series


def sql(account_id, user_id, issuers, properties, bookings, charges, cancelled, invoices, counters, series):
    out = ["-- Invoicing seed (api/dev/invoice-seed/generate.py). Remove it with cleanup.sql.",
           "-- Needs the API running WITHOUT BUCKET_PRIVATE so the PDFs are read from data/documents.",
           "BEGIN;", ""]
    out.append("-- Issuers")
    for i in issuers.values():
        out.append(
            "INSERT INTO issuers (id, account_id, type, legal_name, tax_id, address, postal_code, city, province, province_id, "
            "city_id, country_id, email, phone, footer_text, is_default, archived_at) VALUES ("
            + ", ".join([q(i["id"]), q(account_id), q(i["type"]), q(i["legal_name"]), q(i["tax_id"]), q(i["address"]),
                         q(i["postal_code"]), q(i["city"]), q(i["province"]), q(i["province_id"]), q(i["city_id"]), q(SPAIN),
                         q(i["email"]), q(i["phone"]), q(i["footer_text"]), q(i["default"]),
                         "'2025-07-01 09:00:00 Europe/Madrid'" if i["archived"] else "NULL"]) + ");")
    out += ["", "-- Properties"]
    for p in properties.values():
        issuer_id = issuers[p["issuer"]]["id"] if p["issuer"] else None
        out.append(
            "INSERT INTO properties (id, account_id, name, address, city, zipcode, tzone, created_by_id, default_cleaner_id, "
            "country_id, province_id, city_id, currency, issuer_id, tourist_license_number, checkin_time, checkout_time) VALUES ("
            + ", ".join([q(p["id"]), q(account_id), q(p["name"]), q(p["address"]), q(p["city"]), q(p["zipcode"]),
                         q("Europe/Madrid"), q(user_id), q(user_id), q(SPAIN), q(p["province_id"]), q(p["city_id"]), q("EUR"),
                         q(issuer_id), q(p["license"]), q("16:00"), q("11:00")]) + ");")
    out += ["", "-- Bookings, their calendar events and charges"]
    for b in bookings:
        pid = properties[b["prop"]]["id"]
        status = "cancelled" if b["id"] in cancelled else "confirmed"
        out.append(
            "INSERT INTO calendar_events (id, property_id, from_datetime, to_datetime, type, created_at, updated_at) VALUES ("
            f"{q(b['event_id'])}, {q(pid)}, '{b['check_in']} 16:00:00', '{b['check_out']} 11:00:00', 'booking', now(), now());")
        out.append(
            "INSERT INTO bookings (id, calendar_event_id, property_id, channel, channel_id, status, payment_type, "
            "guest_first_name, guest_last_name, adults_count, children_count, infants_count, cancelled_at, created_at, updated_at) VALUES ("
            + ", ".join([q(b["id"]), q(b["event_id"]), q(pid), q(b["channel"]), q(b["channel_id"]), q(status),
                         q("bank_transfer" if b["channel"] == "direct" else "platform"), q(b["first"]), q(b["last"]),
                         str(b["adults"]), "0", "0", "now()" if status == "cancelled" else "NULL", "now()", "now()"]) + ");")
        c = charges.get(b["id"])
        if not c:
            continue
        lines = c["lines"]
        out.append(
            "INSERT INTO booking_charges (booking_id, currency, total_cents, base_cents, tax_cents, tax_point_date, locked_at, "
            "updated_by) VALUES ("
            + ", ".join([q(b["id"]), q("EUR"), str(sum(l["amount"] for l in lines)), str(sum(l["base"] for l in lines)),
                         str(sum(l["tax"] for l in lines)), q(c["tax_point"].isoformat()),
                         f"'{c['locked_at']} 08:00:00 Europe/Madrid'" if c["locked_at"] else "NULL", q(user_id)]) + ");")
        for pos, l in enumerate(lines, start=1):
            out.append(
                "INSERT INTO booking_charge_lines (booking_id, position, type, description, amount_cents, treatment, "
                "exemption_reason, tax_category, tax_regime, tax_rate, base_cents, tax_cents, quantity, unit_price_cents, "
                "price_includes_tax) VALUES ("
                + ", ".join([q(b["id"]), str(pos), q(l["type"]), q(l["description"]), str(l["amount"]), q(l["treatment"]),
                             q(l["exemption"]), q(l["category"]), q(l["regime"]), str(l["rate"]), str(l["base"]),
                             str(l["tax"]), str(l["quantity"]), str(l["unit"]), q(l["includes_tax"])]) + ");")
    out += ["", "-- Invoice series"]
    for key, sid in series.items():
        issuer, kind, year = key
        out.append(f"INSERT INTO invoice_series (id, issuer_id, kind, year, prefix, next_number) VALUES ({q(sid)}, "
                   f"{q(issuers[issuer]['id'])}, {q(kind)}, {year}, {q('R' if kind == 'rectifying' else '')}, {counters[key] + 1});")
    out += ["", "-- Invoices and their lines, in order of issue"]
    for inv in invoices:
        b = inv["booking"]
        out.append(
            "INSERT INTO invoices (id, issuer_id, booking_id, property_id, series_id, number, full_number, kind, type, "
            "rectifies_invoice_id, rectification_reason, issue_date, operation_date, issued_at, issued_by, currency, base_cents, "
            "tax_cents, total_cents, issuer_snapshot, recipient_snapshot, booking_snapshot, pdf_key, pdf_sha256, pdf_size_bytes, "
            "previous_invoice_id, created_at) VALUES ("
            + ", ".join([q(inv["id"]), q(inv["issuer"]["id"]), q(b["id"]), q(properties[b["prop"]]["id"]), q(inv["series_id"]),
                         str(inv["number"]), q(inv["full_number"]), q(inv["kind"]), q(inv["type"]),
                         q(inv["rectifies"]["id"] if inv["rectifies"] else None), q(inv["reason"]),
                         q(inv["issue_date"].isoformat()), q(b["tax_point"].isoformat()), q(inv["issued_at"]), q(user_id),
                         q("EUR"), str(inv["base"]), str(inv["tax"]), str(inv["total"]), jq(inv["issuer_snapshot"]),
                         jq(inv["recipient"]) if inv["recipient"] else "NULL", jq(inv["booking_snapshot"]), q(inv["pdf_key"]),
                         q(hashlib.sha256(inv["pdf"]).hexdigest()), str(len(inv["pdf"])), q(inv["previous"]),
                         q(inv["issued_at"])]) + ");")
        for pos, l in enumerate(inv["lines"], start=1):
            out.append(
                "INSERT INTO invoice_lines (invoice_id, position, source, type, description, amount_cents, quantity, "
                "unit_price_cents, price_includes_tax, treatment, exemption_reason, tax_category, tax_regime, tax_rate, "
                "base_cents, tax_cents) VALUES ("
                + ", ".join([q(inv["id"]), str(pos), q(l["source"]), q(l["type"]), q(l["description"]), str(l["amount"]),
                             str(l["quantity"]), str(l["unit"]), q(l["includes_tax"]), q(l["treatment"]), q(l["exemption"]),
                             q(l["category"]), q(l["regime"]), str(l["rate"]), str(l["base"]), str(l["tax"])]) + ");")
    out += ["", "COMMIT;", ""]
    return "\n".join(out)


def cleanup(issuers, properties, bookings):
    ids = lambda xs: ", ".join(q(x) for x in xs)
    issuer_ids = ids(i["id"] for i in issuers.values())
    property_ids = ids(p["id"] for p in properties.values())
    booking_ids = ids(b["id"] for b in bookings)
    event_ids = ids(b["event_id"] for b in bookings)
    return f"""-- Removes the invoicing seed (api/dev/invoice-seed/generate.py). Invoices are immutable, so the
-- triggers that protect them are disabled for this transaction only. The PDFs in data/documents
-- are not removed: delete accounts/<account>/invoices/<issuer> for the seed issuers by hand.
BEGIN;
ALTER TABLE invoices DISABLE TRIGGER trg_invoices_immutable;
ALTER TABLE invoice_lines DISABLE TRIGGER trg_invoice_lines_immutable;
DELETE FROM invoice_lines WHERE invoice_id IN (SELECT id FROM invoices WHERE issuer_id IN ({issuer_ids}));
-- One statement: the references between them (rectifies, previous) go with them.
DELETE FROM invoices WHERE issuer_id IN ({issuer_ids});
DELETE FROM invoice_series WHERE issuer_id IN ({issuer_ids});
ALTER TABLE invoices ENABLE TRIGGER trg_invoices_immutable;
ALTER TABLE invoice_lines ENABLE TRIGGER trg_invoice_lines_immutable;
DELETE FROM booking_charge_lines WHERE booking_id IN ({booking_ids});
DELETE FROM booking_charges WHERE booking_id IN ({booking_ids});
DELETE FROM tasks WHERE booking_id IN ({booking_ids});
DELETE FROM booking_access_codes WHERE booking_id IN ({booking_ids});
DELETE FROM guest_registry_entries WHERE booking_id IN ({booking_ids});
DELETE FROM guests WHERE booking_id IN ({booking_ids});
DELETE FROM ses_hospedajes_submissions WHERE booking_id IN ({booking_ids});
DELETE FROM ses_communication WHERE booking_id IN ({booking_ids});
DELETE FROM bookings WHERE id IN ({booking_ids});
DELETE FROM calendar_events WHERE id IN ({event_ids});
DELETE FROM properties WHERE id IN ({property_ids});
DELETE FROM issuers WHERE id IN ({issuer_ids});
COMMIT;
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--account-id", required=True)
    parser.add_argument("--user-id", required=True, help="Creates the properties and issues the invoices")
    parser.add_argument("--documents", action="append",
                        help="Where LocalDocumentStorage reads (data/documents under the API's working directory). Repeatable.")
    parser.add_argument("--today", default=dt.date.today().isoformat(), help="Nothing is issued after this date")
    args = parser.parse_args()
    today = dt.date.fromisoformat(args.today)
    documents = args.documents or [os.path.join(HERE, "..", "..", "data", "documents")]

    issuers, properties, bookings, charges, cancelled, invoices, counters, series = build(args.account_id, args.user_id, today)
    os.makedirs(os.path.join(HERE, "out"), exist_ok=True)
    with open(os.path.join(HERE, "out", "seed.sql"), "w", encoding="utf-8") as f:
        f.write(sql(args.account_id, args.user_id, issuers, properties, bookings, charges, cancelled, invoices, counters, series))
    with open(os.path.join(HERE, "out", "cleanup.sql"), "w", encoding="utf-8") as f:
        f.write(cleanup(issuers, properties, bookings))
    for root in documents:
        for inv in invoices:
            path = os.path.join(root, inv["pdf_key"])
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(inv["pdf"])

    by_issuer = {}
    for inv in invoices:
        by_issuer.setdefault(inv["issuer"]["legal_name"], [0, 0])[0 if inv["kind"] == "invoice" else 1] += 1
    print(f"{len(bookings)} bookings, {len(invoices)} invoices -> out/seed.sql, out/cleanup.sql")
    for name, (orig, rect) in by_issuer.items():
        print(f"  {name}: {orig} invoices, {rect} rectifying")
    print("PDFs written under: " + ", ".join(os.path.abspath(d) for d in documents))


if __name__ == "__main__":
    main()
