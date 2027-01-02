import re
from urllib.parse import quote

import httpx
from fastapi import APIRouter
from sqlalchemy import select

from ..config import get_settings
from ..deps import ShopUser, DbSession
from ..errors import AppError
from ..models import Product
from ..serializers import serialize_product

router = APIRouter(prefix="/products", tags=["products"])

BARCODE_RE = re.compile(r"^[A-Za-z0-9._-]{4,32}$")
EMPTY_LOOKUP = {"found": False, "source": "none", "product": None}


def _clean_text(value: object, limit: int = 180) -> str | None:
    if not isinstance(value, str):
        return None
    text = " ".join(value.split()).strip()
    return text[:limit] if text else None


def _first_category(value: object) -> str | None:
    text = _clean_text(value, 120)
    if not text:
        return None
    return _clean_text(text.split(",")[0], 120)


@router.get("/lookup/{barcode}")
async def lookup_barcode(barcode: str, _: ShopUser, db: DbSession) -> dict:
    code = barcode.strip()
    if not BARCODE_RE.fullmatch(code):
        raise AppError(422, "INVALID_BARCODE", "Enter a valid barcode (4 to 32 letters or digits).")

    local = db.scalar(select(Product).where(Product.barcode == code))
    if local is not None:
        return {"found": True, "source": "local", "product": serialize_product(local)}

    settings = get_settings()
    url = (
        "https://world.openfoodfacts.org/api/v2/product/"
        f"{quote(code)}.json?fields=product_name,product_name_en,brands,categories,image_front_small_url,image_front_url,code"
    )
    try:
        async with httpx.AsyncClient(
            timeout=settings.off_timeout_seconds,
            follow_redirects=True,
            headers={"User-Agent": "FreshKeep/1.0 (college inventory project)"},
        ) as client:
            response = await client.get(url)
        if response.status_code != 200:
            return EMPTY_LOOKUP
        data = response.json()
        if data.get("status") not in (1, "1", "success"):
            return EMPTY_LOOKUP
        item = data.get("product") or {}
        name = _clean_text(item.get("product_name")) or _clean_text(item.get("product_name_en"))
        if not name:
            return EMPTY_LOOKUP
        brands = _clean_text(item.get("brands"), 120)
        brand = _clean_text(brands.split(",")[0], 120) if brands else None
        image = item.get("image_front_small_url") or item.get("image_front_url")
        image_url = image if isinstance(image, str) and image.startswith("https://") else None
        return {
            "found": True,
            "source": "openfoodfacts",
            "product": {
                "id": None,
                "barcode": code,
                "name": name,
                "brand": brand,
                "category": _first_category(item.get("categories")),
                "image_url": image_url[:500] if image_url else None,
                "is_food": True,
            },
        }
    except Exception:
        # Barcode lookup is a convenience. Batch entry must still work when the external API is unavailable.
        return EMPTY_LOOKUP
