"""Text documents into rows: a PDF statement becomes the same rows a spreadsheet would give, label first, figures after."""
import base64
import binascii
import io
import re

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from pypdf import PdfReader
from pypdf.errors import PdfReadError

router = APIRouter()

# A figure as statements print it: 1,234.56  (1,234)  -12  —  -
FIGURE = re.compile(r"^\(?-?[^\d\s(]{0,3}\d[\d,]*(\.\d+)?\)?%?$|^[-–—]$")
MAX_PAGES = 60


class PdfRequest(BaseModel):
    content: str
    password: str | None = None


def split_line(line: str) -> list[str]:
    """Columns are separated by runs of spaces in layout text; when they are not, trailing figures are peeled off."""
    cells = [c.strip() for c in re.split(r"\s{2,}", line.strip()) if c.strip()]
    if len(cells) > 1:
        return cells
    tokens = line.split()
    figures: list[str] = []
    while len(tokens) > 1 and FIGURE.match(tokens[-1]):
        figures.insert(0, tokens.pop())
    return [" ".join(tokens), *figures] if figures else cells


@router.post("/v1/documents/pdf-table")
def pdf_table(req: PdfRequest) -> dict:
    try:
        data = base64.b64decode(req.content, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "The file is not valid base64.") from None
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(req.password or ""):
            raise HTTPException(422, "The PDF is password protected.")
        pages = reader.pages[:MAX_PAGES]
        texts = [page.extract_text(extraction_mode="layout") or "" for page in pages]
    except PdfReadError as error:
        raise HTTPException(422, f"The PDF could not be read: {error}") from error
    rows = [split_line(line) for text in texts for line in text.splitlines() if line.strip()]
    if not any(rows):
        raise HTTPException(422, "No text was found. The PDF is probably a scanned image, and no OCR service is connected.")
    return {"rows": rows, "pages": len(pages), "truncated": len(reader.pages) > MAX_PAGES}
