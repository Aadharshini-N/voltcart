"""Product image storage. Files go to smartstore/uploads/products and are served at /uploads/products/<name>.
The file type is read from the file's first bytes (not from its name or the browser's claim), so only real JPG, PNG
and WebP images are stored. Names are random, so a user's file name is never used."""
import uuid
from pathlib import Path
from fastapi import HTTPException, UploadFile
from .config import ROOT_DIR

UPLOAD_DIR = ROOT_DIR / "uploads"
PRODUCT_DIR = UPLOAD_DIR / "products"
PRODUCT_DIR.mkdir(parents=True, exist_ok=True)
MAX_IMAGES = 8
MAX_BYTES = 2 * 1024 * 1024


def sniff(data: bytes):
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def save_image(upload: UploadFile) -> str:
    data = upload.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(422, "Each image must be 2 MB or smaller.")
    ext = sniff(data)
    if not ext:
        raise HTTPException(422, "Images must be JPG, PNG or WebP files.")
    name = "%s.%s" % (uuid.uuid4().hex, ext)
    (PRODUCT_DIR / name).write_bytes(data)
    return "/uploads/products/" + name


def delete_image(url: str):
    """Removes one stored image. Only files inside the products folder can be removed."""
    path = PRODUCT_DIR / Path(url).name
    if path.parent == PRODUCT_DIR:
        path.unlink(missing_ok=True)
