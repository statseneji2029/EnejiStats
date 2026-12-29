"""
site_pages.py
=============
Server rendering of the public (visitor-facing) pages.

Every public page is a thin Jinja2 shell (templates/<page>.html extending
templates/_site_base.html).  The shell carries what search engines and link
previews need in the first response — title, description, canonical address,
Open Graph / Twitter tags, structured data and readable content with real
links — and loads the page's code from the Vite build
(backend/frontend-src/site, see app/vite_assets.py).

    import site_pages
    site_pages.setup(vite_assets, _TEMPLATES_DIR)
    return site_pages.render("about")

Settings (host environment variables, all optional):
    PUBLIC_SITE_URL            canonical origin, e.g. https://enejistats.com
    GOOGLE_SITE_VERIFICATION   value of Google's "google-site-verification" tag
    BING_SITE_VERIFICATION     value of Bing's "msvalidate.01" tag
    YANDEX_SITE_VERIFICATION   value of Yandex's "yandex-verification" tag
    INDEXNOW_KEY               optional; see seo_indexnow.py (Bing and Yandex instant indexing)
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi.responses import HTMLResponse
from jinja2 import Environment, FileSystemLoader, select_autoescape
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS (PART 1)
# ==============================================================================
logger = logging.getLogger(__name__)

SITE_NAME = "EnejiStats"
BRAND_LOGO = "/static/images/eneji-stats-branding.png"
DEFAULT_DESCRIPTION = (
    "EnejiStats is Africa's football intelligence platform: verified player and club statistics, "
    "live scores, leaderboards and scouting tools for players, clubs, scouts and agents."
)

_vite_assets = None
_templates_dir: Optional[Path] = None
_env: Optional[Environment] = None
# SECTION END: CONFIGURATION AND CONSTANTS (PART 1)


# ==============================================================================
# SECTION START: HELPERS (PART 1)
# ==============================================================================
def site_url() -> str:
    """Canonical origin of the public site, without a trailing slash.

    PUBLIC_SITE_URL when it is set; otherwise the address the visitor is using
    (see seo_canonical.py), so canonical tags never point at another domain.
    """
    configured = os.getenv("PUBLIC_SITE_URL", "").strip().rstrip("/")
    if configured:
        return configured
    try:
        from core import seo_canonical
        origin = seo_canonical.request_origin.get()
        if origin:
            return origin
    except Exception:  # outside a request (start-up, scripts)
        pass
    return "https://enejistats.onrender.com"


def absolute(path: str) -> str:
    if path.startswith(("http://", "https://")):
        return path
    return f"{site_url()}/{path.lstrip('/')}" if path != "/" else f"{site_url()}/"
# SECTION END: HELPERS (PART 1)


# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS (PART 2)
# ==============================================================================
# name → what the shell needs. `index` False keeps a page out of search results and the sitemap.
PAGES: Dict[str, Dict[str, Any]] = {
    "index": {
        "path": "/", "title": "EnejiStats — Verified Football Statistics for African Players and Clubs",
        "description": DEFAULT_DESCRIPTION,
        "heading": "Africa's football intelligence platform",
        "intro": "Verified match statistics, live scores and leaderboards that connect players, clubs, scouts and agents.",
        "index": True, "priority": "1.0", "changefreq": "daily",
    },
    "about": {
        "path": "/about", "title": "About EnejiStats — Our Mission, Story and Team",
        "description": "How EnejiStats collects and verifies football data across Africa, who we are and what we offer players, clubs, scouts and agents.",
        "heading": "About EnejiStats", "intro": "Tracking football talent with precision, integrity and reliability.",
        "index": True, "priority": "0.6", "changefreq": "monthly",
    },
    "browse": {
        "path": "/browse", "title": "Browse Football Players and Clubs — EnejiStats",
        "description": "Search verified football players and clubs by name, position and location. Open any profile to see statistics and match history.",
        "heading": "Browse players and clubs", "intro": "Search every registered player and club and open their verified profiles.",
        "index": True, "priority": "0.9", "changefreq": "daily",
    },
    "leaderboard": {
        "path": "/leaderboard", "title": "Football Leaderboard — Top Players and Clubs | EnejiStats",
        "description": "The highest-rated players and clubs on EnejiStats, ranked from verified match statistics. Filter by period, state and position.",
        "heading": "Leaderboard", "intro": "Top players and clubs ranked from verified match data.",
        "index": True, "priority": "0.8", "changefreq": "daily",
    },
    "competitions": {
        "path": "/competitions", "title": "Football Competitions, Tournaments and Trials — EnejiStats",
        "description": "Upcoming football tournaments, leagues and trials. See dates, venues and fees, and register your team online.",
        "heading": "Competitions", "intro": "Tournaments, leagues and trials you can register your team for.",
        "index": True, "priority": "0.8", "changefreq": "daily",
    },
    "contact": {
        "path": "/contact", "title": "Contact EnejiStats — Support and Enquiries",
        "description": "Get in touch with the EnejiStats team for account support, partnerships and general enquiries.",
        "heading": "Contact us", "intro": "Send us a message and the team will reply.",
        "index": True, "priority": "0.5", "changefreq": "yearly",
    },
    "pricing": {
        "path": "/pricing", "title": "Pricing — Subscriptions and Tokens | EnejiStats",
        "description": "Subscription plans and token packages for players, clubs, scouts and agents on EnejiStats.",
        "heading": "Pricing", "intro": "Plans and token packages for every role.",
        "index": True, "priority": "0.7", "changefreq": "weekly",
    },
    "livescore": {
        "path": "/livescore", "title": "Live Football Scores, Fixtures and Results — EnejiStats",
        "description": "Live scores, fixtures and results of matches tracked by EnejiStats data officers, updated as they happen.",
        "heading": "Livescore", "intro": "Fixtures, live matches and results.",
        "index": True, "priority": "0.9", "changefreq": "hourly",
    },
    "player-profile": {
        "path": "/player-profile", "title": "Player Profile — EnejiStats",
        "description": "Verified football statistics, match history and performance data of a player on EnejiStats.",
        "heading": "Player profile", "intro": "Verified statistics and match history.", "index": False,
    },
    "club-profile": {
        "path": "/club-profile", "title": "Club Profile — EnejiStats",
        "description": "Squad, results and verified statistics of a football club on EnejiStats.",
        "heading": "Club profile", "intro": "Squad, results and verified statistics.", "index": False,
    },
    "login": {
        "path": "/login", "title": "Sign In — EnejiStats", "description": "Sign in to your EnejiStats dashboard.",
        "heading": "Sign in", "intro": "Open your EnejiStats dashboard.", "index": False,
    },
    "forgot-password": {
        "path": "/forgot-password", "title": "Reset Your Password — EnejiStats", "description": "Reset the password of your EnejiStats account with a code sent to your email.",
        "heading": "Reset your password", "intro": "We will email you a code to choose a new password.", "index": False,
    },
    "register": {
        "path": "/register", "title": "Create Your EnejiStats Account — Players, Clubs, Scouts and Agents",
        "description": "Register as a player, club, scout, agent or data officer and build a verified football profile on EnejiStats.",
        "heading": "Create your account", "intro": "Register as a player, club, scout, agent or data officer.",
        "index": True, "priority": "0.7", "changefreq": "monthly",
    },
    "cookies": {
        "path": "/cookies", "title": "Cookie Policy — EnejiStats", "description": "Which cookies EnejiStats uses, why, and how to control them.",
        "heading": "Cookie policy", "intro": "How and why EnejiStats uses cookies.", "index": True, "priority": "0.2", "changefreq": "yearly",
    },
    "privacy-terms": {
        "path": "/privacy-terms", "title": "Privacy Policy and Terms — EnejiStats", "description": "How EnejiStats collects, uses and protects personal data, and the terms that apply to your account.",
        "heading": "Privacy policy and terms", "intro": "How your data is handled on EnejiStats.", "index": True, "priority": "0.2", "changefreq": "yearly",
    },
    "terms-privacy": {
        "path": "/terms-privacy", "title": "Terms of Service and Privacy Policy — EnejiStats", "description": "The terms of service and the privacy policy that apply when you use EnejiStats.",
        "heading": "Terms of service and privacy policy", "intro": "The rules for using EnejiStats.", "index": True, "priority": "0.2", "changefreq": "yearly",
    },
}

#: Links rendered in the server shell of every page, so crawlers always find the main sections.
NAV_LINKS = [
    ("/", "Home"), ("/browse", "Players & Clubs"), ("/leaderboard", "Leaderboard"), ("/livescore", "Livescore"),
    ("/competitions", "Competitions"), ("/pricing", "Pricing"), ("/about", "About"), ("/contact", "Contact"),
]
FOOTER_LINKS = [
    ("/players", "All players"), ("/clubs", "All clubs"), ("/matches", "Fixtures & results"), ("/register", "Create an account"), ("/login", "Sign in"),
    ("/terms-privacy", "Terms"), ("/privacy-terms", "Privacy"), ("/cookies", "Cookies"),
]
# SECTION END: CONFIGURATION AND CONSTANTS (PART 2)


# ==============================================================================
# SECTION START: HELPERS (PART 2)
# ==============================================================================
def setup(vite_assets: Any, templates_dir: Path) -> None:
    global _vite_assets, _templates_dir, _env
    _vite_assets = vite_assets
    _templates_dir = Path(templates_dir)
    _env = Environment(
        loader=FileSystemLoader(str(_templates_dir)),
        autoescape=select_autoescape(["html", "xml"]),
        auto_reload=True,
    )


def json_for_script(value: Any) -> str:
    """Serialize JSON so it cannot close a <script> element or start markup."""
    return (
        json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str)
        .replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
        .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    )


def organization_schema() -> Dict[str, Any]:
    return {
        "@context": "https://schema.org", "@type": "Organization", "@id": f"{site_url()}/#organization",
        "name": SITE_NAME, "url": f"{site_url()}/", "logo": absolute(BRAND_LOGO),
        "description": DEFAULT_DESCRIPTION,
    }


def website_schema() -> Dict[str, Any]:
    return {
        "@context": "https://schema.org", "@type": "WebSite", "@id": f"{site_url()}/#website",
        "name": SITE_NAME, "url": f"{site_url()}/", "publisher": {"@id": f"{site_url()}/#organization"},
        "potentialAction": {
            "@type": "SearchAction",
            "target": {"@type": "EntryPoint", "urlTemplate": f"{site_url()}/browse?q={{search_term_string}}"},
            "query-input": "required name=search_term_string",
        },
    }


def breadcrumb_schema(trail: List[tuple]) -> Dict[str, Any]:
    """`trail` is a list of (name, path) from the home page to the current page."""
    return {
        "@context": "https://schema.org", "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": position, "name": name, "item": absolute(path)}
            for position, (name, path) in enumerate(trail, start=1)
        ],
    }


def _verification() -> Dict[str, str]:
    return {
        key: value for key, value in {
            "google-site-verification": os.getenv(
                "GOOGLE_SITE_VERIFICATION", "2z02s7BIAjwSZ5GXdKOjWcsxzBewc5oIrWzR2Y0M6Sc"
            ).strip(),
            "msvalidate.01": os.getenv(
                "BING_SITE_VERIFICATION", "5F3C752C537A8C4006212DB4D910FCB4"
            ).strip(),
            "yandex-verification": os.getenv(
                "YANDEX_SITE_VERIFICATION", "4750f9f1b73f3902"
            ).strip(),
        }.items() if value
    }


def _clip(text: str, limit: int) -> str:
    text = " ".join(str(text or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip(" ,.;:-") + "…"


def render(
    page: str,
    *,
    template: Optional[str] = None,
    title: Optional[str] = None,
    description: Optional[str] = None,
    path: Optional[str] = None,
    heading: Optional[str] = None,
    intro: Optional[str] = None,
    index: Optional[bool] = None,
    og_type: str = "website",
    image: Optional[str] = None,
    json_ld: Optional[List[Dict[str, Any]]] = None,
    breadcrumbs: Optional[List[tuple]] = None,
    embed: Optional[Dict[str, Any]] = None,
    context: Optional[Dict[str, Any]] = None,
    prev_url: Optional[str] = None,
    next_url: Optional[str] = None,
    status_code: int = 200,
    cache: str = "public, max-age=300, stale-while-revalidate=600",
    with_script: bool = True,
    image_alt: Optional[str] = None,
    twitter_card: Optional[str] = None,
    meta_extra: Optional[List[tuple]] = None,
    modified: Optional[str] = None,
) -> HTMLResponse:
    """Render one public page shell with its search-engine tags and build assets."""
    if _env is None or _vite_assets is None:
        raise RuntimeError("site_pages.setup() has not been called")
    meta = PAGES.get(page, {})
    page_path = path or meta.get("path") or "/"
    indexable = meta.get("index", True) if index is None else index
    page_title = _clip(title or meta.get("title") or SITE_NAME, 70)
    page_description = _clip(description or meta.get("description") or DEFAULT_DESCRIPTION, 165)
    # The brand logo is square: a small card shows it whole, a large card would crop it.
    card = twitter_card or ("summary_large_image" if image else "summary")
    canonical = absolute(page_path)

    assets: Dict[str, List[str]] = {"scripts": [], "styles": [], "preloads": []}
    if with_script:
        try:
            assets = _vite_assets.site_page_assets(page)
        except Exception as exc:  # the readable server content is still served
            logger.error("Public site bundle is missing (%s). Build it with: cd backend && npm install && npm run build", exc)

    blocks: List[Dict[str, Any]] = [organization_schema()]
    if page_path == "/":
        blocks.append(website_schema())
    trail = breadcrumbs if breadcrumbs is not None else ([("Home", "/"), (meta.get("heading") or page_title, page_path)] if page_path != "/" else [])
    if trail:
        blocks.append(breadcrumb_schema(trail))
    blocks.extend(json_ld or [])

    html = _env.get_template(template or f"{page}.html").render(
        page=page,
        seo={
            "title": page_title, "description": page_description, "canonical": canonical,
            "robots": "index,follow,max-image-preview:large,max-snippet:-1" if indexable else "noindex,follow",
            "og_type": og_type, "image": absolute(image or BRAND_LOGO), "site_name": SITE_NAME,
            "json_ld": [json_for_script(block) for block in blocks],
            "verification": _verification(), "prev": prev_url, "next": next_url,
            "image_alt": _clip(image_alt or page_title, 120), "twitter_card": card,
            # (attribute, name, content): page-specific tags such as profile:first_name.
            "extra": [(a, n, str(c)) for a, n, c in (meta_extra or []) if c not in (None, "")],
            "modified": modified or "",
        },
        heading=heading or meta.get("heading") or page_title,
        intro=intro if intro is not None else meta.get("intro", ""),
        breadcrumbs=trail,
        nav_links=NAV_LINKS, footer_links=FOOTER_LINKS,
        assets=assets, brand_logo=BRAND_LOGO, site_url=site_url(),
        embed={name: json_for_script(value) for name, value in (embed or {}).items()},
        **(context or {}),
    )
    headers = {
        "Cache-Control": cache,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
    }
    if not indexable:
        headers["X-Robots-Tag"] = "noindex, follow"
    if modified:
        try:
            from datetime import datetime as _dt, timezone as _tz
            from email.utils import format_datetime
            stamp = _dt.fromisoformat(modified.replace("Z", "+00:00"))
            stamp = stamp.replace(tzinfo=_tz.utc) if stamp.tzinfo is None else stamp.astimezone(_tz.utc)
            headers["Last-Modified"] = format_datetime(stamp, usegmt=True)
        except Exception:
            pass
    return HTMLResponse(html, status_code=status_code, headers=headers)


def sitemap_pages() -> List[Dict[str, str]]:
    """Static pages that belong in the sitemap."""
    return [
        {"loc": absolute(meta["path"]), "priority": meta.get("priority", "0.5"), "changefreq": meta.get("changefreq", "weekly")}
        for meta in PAGES.values() if meta.get("index")
    ]
# SECTION END: HELPERS (PART 2)
