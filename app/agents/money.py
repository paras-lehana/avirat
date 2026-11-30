"""Rupees in model text. Tools give US dollars (the simulator's unit); people read rupees with lakh and crore.

The prompts ask Gemini to write rupees, and it mostly does, but it sometimes adds the dollar figure as well
("₹2.07 lakh / $2,350", "$520 per hour (₹45,760)"). `rupeeize` cleans any text deterministically:
1. "$X (₹Y)" keeps ₹Y;  2. "₹Y ($X)" and "₹Y / $X" keep ₹Y;  3. any other "$X" becomes rupees at ₹88 per US$.
"""
import re

from ..sim.catalog import inr

_AMT = r"\$\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(k|K|m|M|million|thousand|mn|bn|billion))?\b"
_USD_THEN_INR = re.compile(_AMT + r"([^()₹$\n]{0,25}?)\s*\((₹[^)]*)\)")      # "$520 per hour (₹45,760 per hour)"
_INR = r"(₹[\d.,]+(?:\s?(?:lakh|crore))?)"
_INR_PAREN_USD = re.compile(_INR + r"\s*\(\s*" + _AMT + r"\s*\)")             # "₹1.83 lakh ($2,080)"
_INR_SLASH_USD = re.compile(_INR + r"\s*/\s*" + _AMT)                          # "₹2.07 lakh / $2,350"
_ANY_USD = re.compile(_AMT)
_MULT = {"k": 1e3, "K": 1e3, "thousand": 1e3, "m": 1e6, "M": 1e6, "million": 1e6, "mn": 1e6, "bn": 1e9, "billion": 1e9}


def _usd(num: str, unit: str | None) -> float:
    return float(num.replace(",", "")) * _MULT.get(unit or "", 1.0)


def rupeeize(text: str) -> str:
    if not isinstance(text, str) or "$" not in text:
        return text
    t = _USD_THEN_INR.sub(lambda m: m.group(4), text)
    t = _INR_PAREN_USD.sub(lambda m: m.group(1), t)
    t = _INR_SLASH_USD.sub(lambda m: m.group(1), t)
    t = _ANY_USD.sub(lambda m: inr(_usd(m.group(1), m.group(2))), t)
    return t


def rupeeize_obj(obj):
    """Apply rupeeize to every string in a nested dict / list (findings, plans, answers)."""
    if isinstance(obj, str):
        return rupeeize(obj)
    if isinstance(obj, list):
        return [rupeeize_obj(x) for x in obj]
    if isinstance(obj, dict):
        return {k: (v if k in ("sql", "rows", "columns") else rupeeize_obj(v)) for k, v in obj.items()}
    return obj
