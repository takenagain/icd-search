#!/usr/bin/env python3
"""Normalize the official ICF, ICHI and eEML exports for offline search."""
import argparse
import csv
import hashlib
import io
import json
import re
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile

from openpyxl import load_workbook


FOUNDATION = "http://id.who.int/icd/entity/"
ICHI_URI = "http://id.who.int/icd/release/11/ichi/"
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def records(folder):
    for shard in sorted(folder.glob("shard-*.ndjson")):
        with shard.open(encoding="utf-8") as stream:
            yield from map(json.loads, stream)


def icf_records(folder, mms, api):
    meta = json.loads((folder / "dataset.json").read_text())
    if meta["linearization"] != "icf" or meta["language"] != "en":
        raise ValueError("Expected an English ICF extraction")
    uri_base = f"http://id.who.int/icd/release/11/{meta['releaseId']}/icf"
    result = []
    for row in records(folder):
        entity_id = row["id"]
        out = {field: row[field] for field in ("id", "c", "k", "t", "d", "pa", "kids", "ix") if row.get(field)}
        out.update(key=entity_id, uri=f"{uri_base}/{entity_id}")
        other = mms.get(entity_id, {})
        if row.get("c") and other.get("c") and row.get("foundation") == FOUNDATION + entity_id:
            request = Request(
                f"{api.rstrip('/')}/icd/release/11/{meta['releaseId']}/mms/{entity_id}",
                headers={"Accept": "application/json", "API-Version": "v2", "Accept-Language": "en"},
            )
            with urlopen(request, timeout=10) as response:
                source = json.load(response)
            if source.get("source") == row["foundation"] and source.get("code") == other["c"]:
                out["icd"] = [other["c"]]
        result.append(out)
    return meta["releaseId"], result


def ichi_records(archive, mms):
    with ZipFile(archive) as zipped, zipped.open("SimpleTabulation-ICHI-en.txt") as member:
        reader = csv.reader(io.TextIOWrapper(member, encoding="utf-8-sig", newline=""), delimiter="\t")
        header = next(reader)
        if header[:6] != ["Foundation URI", "Linearization URI", "Code", "BlockId", "Title", "ClassKind"]:
            raise ValueError("Unsupported ICHI tabulation")
        date = header[-1].removeprefix("Version:")
        release = datetime.strptime(date, "%Y %b %d - %H:%M UTC").date().isoformat()
        result, ancestors = [], []
        for line in reader:
            foundation, uri, code, _, title, kind, *_ = line
            if not uri.startswith(ICHI_URI) or kind not in {"chapter", "block", "category", "window"}:
                raise ValueError(f"Invalid ICHI row {reader.line_num}")
            entity_id = uri.removeprefix(ICHI_URI)
            # The export uses a "- " prefix per level of indentation.
            indentation = re.match(r"^(?:- )*", title).group()
            depth = len(indentation) // 2
            if depth > len(ancestors):
                raise ValueError(f"Invalid ICHI depth at row {reader.line_num}")
            ancestors = ancestors[:depth]
            out = {"id": entity_id, "key": entity_id, "c": code, "k": kind, "t": title[len(indentation):], "uri": uri}
            if ancestors:
                parent = ancestors[-1]
                out["pa"] = parent["id"]
                parent.setdefault("kids", []).append(entity_id)
            # Extension codes shared by WHO-FIC must agree on both code and concept identifier.
            if code.startswith("X") and mms.get(entity_id, {}).get("c") == code and foundation == FOUNDATION + entity_id:
                out["icd"] = [code]
            result.append(out)
            ancestors.append(out)
    return release, result


def normalized(value):
    return " ".join(str(value or "").split())


def word_text(node):
    return "\n".join(
        "".join(text.text or "" for text in paragraph.iter(WORD + "t"))
        for paragraph in node.iter(WORD + "p")
    ).strip()


def medicine_codes(docx):
    with ZipFile(docx) as archive:
        body = ET.fromstring(archive.read("word/document.xml")).find(WORD + "body")
    section = name = ""
    results = defaultdict(list)
    for element in body:
        if element.tag == WORD + "p":
            style = element.find(f"{WORD}pPr/{WORD}pStyle")
            level = style.get(WORD + "val") if style is not None else ""
            if level == "Heading1":
                section = normalized(word_text(element))
            elif level == "Heading2":
                name = normalized(word_text(element))
        elif element.tag == WORD + "tbl":
            fields = {}
            for row in element.findall(WORD + "tr"):
                cells = row.findall(WORD + "tc")
                if len(cells) == 2:
                    fields[word_text(cells[0])] = word_text(cells[1])
            if name and fields.get("Indication"):
                results[(name.casefold(), section, normalized(fields["Indication"]))].append(fields)
    if not results:
        raise ValueError("The eEML Word export contains no indications")
    return results


def medicines_records(xlsx, docx, mms):
    published = medicine_codes(docx)
    mms_codes = {row["c"] for row in mms.values() if row.get("c")}
    workbook = load_workbook(xlsx, read_only=True, data_only=True)
    rows = workbook.active.values
    headers = next(rows)
    required = ("Medicine name", "EML section", "Indication", "Formulations", "ATC codes", "Status")
    if not all(column in headers for column in required):
        raise ValueError("Unsupported eEML Excel export")
    groups = {}
    for cells in rows:
        row = dict(zip(headers, cells))
        if row["Status"] != "Added" or not row["Medicine name"]:
            continue
        name = str(row["Medicine name"])
        key = "medicine-" + hashlib.sha256(name.encode()).hexdigest()[:16]
        entry = groups.setdefault(name, {"id": key, "key": key, "t": name, "ix": [], "icd": [], "fields": []})
        section = normalized(row["EML section"])
        indication = normalized(row["Indication"])
        details = [value for value in (row["EML section"], row["Formulations"]) if value]
        if row["ATC codes"]:
            details.append(f"ATC {row['ATC codes']}")
        for source in published.get((normalized(name).casefold(), section, indication), []):
            codes = [code for code in re.split(r"[,;\s]+", source.get("ICD-11", "")) if code in mms_codes]
            entry["icd"].extend(codes)
            if codes:
                details.append("WHO indication codes " + ", ".join(codes))
            if source.get("List type"):
                details.append(source["List type"])
            if source.get("INN"):
                entry["ix"].append(source["INN"])
        entry["ix"].extend(value for value in (row["Indication"], row["ATC codes"]) if value)
        field = {"label": row["Indication"] or "Listed use", "text": "\n".join(dict.fromkeys(details))}
        if field not in entry["fields"]:
            entry["fields"].append(field)
    workbook.close()
    for entry in groups.values():
        for field in ("ix", "icd"):
            entry[field] = list(dict.fromkeys(entry[field]))
    return list(groups.values())


def write(out, icd_release, name, release, rows):
    if not rows or len({row["key"] for row in rows}) != len(rows):
        raise ValueError(f"{name} is empty or has duplicate entry keys")
    raw = "".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n" for row in rows).encode()
    (out / f"{name}.ndjson").write_bytes(raw)
    linked = sum(bool(row.get("icd")) for row in rows)
    print(f"{name} {release} {len(rows)} entries, {linked} with ICD-11 links, {len(raw)} bytes")
    return {
        "id": name, "release": release, "icdRelease": icd_release, "entries": len(rows),
        "sha256": hashlib.sha256(raw).hexdigest(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("icf", "ichi", "eml-xlsx", "eml-docx"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--mms", type=Path, default=Path("data/icd11-mms-2026-01"))
    parser.add_argument("--api", default="http://127.0.0.1:8111")
    parser.add_argument("--out", type=Path, default=Path("data/catalogs"))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    mms = {row["id"]: row for row in records(args.mms)}
    icd_release = json.loads((args.mms / "dataset.json").read_text())["releaseId"]
    if json.loads((args.icf / "dataset.json").read_text())["releaseId"] != icd_release:
        raise ValueError("ICF and ICD-11 must be extracted from the same WHO release")
    if not mms:
        raise ValueError("ICD-11 source dataset is empty")
    index = [
        write(args.out, icd_release, "icf", *icf_records(args.icf, mms, args.api)),
        write(args.out, icd_release, "medicines", "2025", medicines_records(args.eml_xlsx, args.eml_docx, mms)),
        write(args.out, icd_release, "ichi", *ichi_records(args.ichi, mms)),
    ]
    (args.out / "catalogs.json").write_text(json.dumps(index, indent=2) + "\n")


if __name__ == "__main__":
    main()
