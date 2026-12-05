"""The links in a text asset, read as the API's link detection reads them (its
``textLinkDetection(collectLinks([], text))``): web links, ``www.`` hosts and bare hosts on a real
or test top-level domain, never email addresses, with ``https://`` added where the scheme was left
out, links OCR or a line break split joined first, and each link listed once. ``testdata/
text-links.json`` checks this reading against the API's own."""

from __future__ import annotations

import re

from ._mock_top_level_domains import MOCK_TOP_LEVEL_DOMAINS

# ASCII word characters and boundaries, and JavaScript's whitespace (``\s``), as the API's patterns
# have them.
_FLAGS = re.IGNORECASE | re.ASCII
_S = "\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_EMAIL = r"[\w.%+-]+@[\w-]+(?:\.[\w-]+)+"
_LINK = (rf"\b(?:https?://|www\.)[^{_S}<>\"'`]+"
         rf"|\b((?:[a-z0-9](?:[a-z0-9-]{{0,61}}[a-z0-9])?\.)+(xn--[a-z0-9-]{{1,59}}|[a-z]{{2,63}}))\b(/[^{_S}<>\"'`]*)?")
# An email first, so neither its local part nor its domain is read as a bare host. Without an ``@``
# no email can match, and skipping that alternative keeps a long run of letters from taking time
# quadratic in its length.
_LINK_OR_EMAIL = re.compile(f"({_EMAIL})|{_LINK}", _FLAGS)
_LINK_ONLY = re.compile(f"(){_LINK}", _FLAGS)
_TRAILING_PUNCTUATION = re.compile(r"[.,;:!?)\]}'\"]+$")
# Reserved for documentation and testing (RFC 2606, RFC 6761).
_RESERVED_TEST_DOMAINS = frozenset({"example", "test"})
# Top-level domains that are also file extensions: a link only with a path or a subdomain.
_FILE_EXTENSION_DOMAINS = frozenset({"md", "mov", "py", "rs", "sh", "zip"})
# A link a line ends partway through, and the next line, unless that starts a link of its own.
_WRAPPED_LINK_LINE = re.compile(
    rf"\b((?:https?://|www\.)[^{_S}<>\"'`]*)[ \t]*\n[ \t]*(?!(?:https?:|www\.))([a-z0-9][^{_S}<>\"'`]*)", _FLAGS)
_UNFINISHED_LINK_END = re.compile(r"[-/_?=&#%~+]$")
#: The most links a text asset lists.
_MAX_TEXT_ASSET_LINKS = 1000


def _known_domain(domain: str) -> bool:
    return domain in MOCK_TOP_LEVEL_DOMAINS or domain in _RESERVED_TEST_DOMAINS


def _bare_host_link(host: str, tld: str, path: str | None) -> bool:
    """Whether a bare host (no scheme or ``www.``) is a link."""
    domain = tld.lower()
    # ``Hello.World`` is a sentence missing its space, not a host.
    if tld != domain and tld != tld.upper():
        return False
    if not _known_domain(domain):
        return False
    return domain not in _FILE_EXTENSION_DOMAINS or bool(path) or len(host.split(".")) > 2


def _unfinished_link(link: str) -> bool:
    """Whether ``link`` stops partway: it ends on a joining character or its host lacks a domain."""
    if _UNFINISHED_LINK_END.search(link):
        return True
    rest = _TRAILING_PUNCTUATION.sub("", re.sub(r"^https?://", "", link, flags=_FLAGS))
    if re.search(r"[/?#]", rest):
        return False
    labels = re.sub(r"^www\.", "", rest, flags=_FLAGS).split(".")
    return len(labels) < 2 or not _known_domain(labels[-1].lower())


def _repair_split_links(text: str) -> str:
    """``text`` with the links OCR split around punctuation or a line ends partway through joined."""
    repaired = re.sub(rf"\b(https?):[{_S}]*//[{_S}]*", r"\1://", text, flags=_FLAGS)
    repaired = re.sub(rf"\b((?:https?://|www\.)[a-z0-9-]+)\.[{_S}]+([a-z0-9-]+)", r"\1.\2", repaired, flags=_FLAGS)
    repaired = re.sub(rf"\b((?:https?://|www\.)[^{_S}<>\"'`]*[a-z0-9-])[{_S}]+\.([a-z0-9-]+)", r"\1.\2", repaired,
                      flags=_FLAGS)
    previous = None
    while previous != repaired:
        previous = repaired
        repaired = _WRAPPED_LINK_LINE.sub(
            lambda match: match[1] + match[2] if _unfinished_link(match[1]) else match[0], repaired)
    return repaired


def text_links(text: str) -> list[str]:
    """The links the API's link detection lists for a text asset with this text."""
    seen: set[str] = set()
    links: list[str] = []
    repaired = _repair_split_links(text)
    for match in (_LINK_OR_EMAIL if "@" in repaired else _LINK_ONLY).finditer(repaired):
        email, host, tld, path = match.group(1, 2, 3, 4)
        if email:
            continue
        if host and tld and not _bare_host_link(host, tld, path):
            continue
        link = _TRAILING_PUNCTUATION.sub("", match[0])
        url = link if re.match(r"https?://", link, _FLAGS) else f"https://{link}"
        if url.lower() in seen:
            continue
        seen.add(url.lower())
        links.append(url)
    return links[:_MAX_TEXT_ASSET_LINKS]
