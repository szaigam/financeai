import base64

import pytest
from fastapi import HTTPException

from app.plugins.documents import PdfRequest, pdf_table, split_line


def make_pdf(lines: list[str]) -> bytes:
    """A one-page PDF with each line placed at the left margin, written by hand so the test needs no PDF writer."""
    stream = "BT /F1 10 Tf 12 TL 50 750 Td " + " ".join(f"({line}) Tj T*" for line in lines) + " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
        f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream",
    ]
    out = "%PDF-1.4\n"
    offsets = []
    for n, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{n} 0 obj\n{body}\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n" + "".join(f"{o:010d} 00000 n \n" for o in offsets)
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    return out.encode("latin-1")


def test_a_statement_pdf_becomes_rows_of_label_and_figures():
    pdf = make_pdf([
        "Income statement          2025        2024",
        "Revenue                 12,500      10,000",
        "Cost of sales           (7,000)     (6,000)",
        "Profit                   5,500       4,000",
    ])
    result = pdf_table(PdfRequest(content=base64.b64encode(pdf).decode()))
    assert result["pages"] == 1
    assert ["Revenue", "12,500", "10,000"] in result["rows"]
    assert ["Cost of sales", "(7,000)", "(6,000)"] in result["rows"]
    assert ["Income statement", "2025", "2024"] in result["rows"]


def test_trailing_figures_are_split_when_columns_are_close():
    assert split_line("Other income 1,200 (300)") == ["Other income", "1,200", "(300)"]
    assert split_line("Notes to the accounts") == ["Notes to the accounts"]


def test_a_pdf_without_text_is_refused_plainly():
    with pytest.raises(HTTPException) as refused:
        pdf_table(PdfRequest(content=base64.b64encode(make_pdf([])).decode()))
    assert "scanned" in refused.value.detail


def test_garbage_is_refused():
    with pytest.raises(HTTPException):
        pdf_table(PdfRequest(content=base64.b64encode(b"not a pdf").decode()))
