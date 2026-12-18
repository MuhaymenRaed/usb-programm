import React, { useCallback, useState } from "react";
import { useLang } from "../../context/LangContext.jsx";
import { useCatalog } from "../../context/CatalogContext.jsx";
import { APP_ICON, BRAND } from "../../lib/brand.js";

const MAPS_URL =
  "https://www.bing.com/maps/search?v=2&pc=FACEBK&mid=8100&mkt=en-US&FORM=FBKPL1&q=%D8%B4%D8%A7%D8%B1%D8%B9+%D8%A7%D9%84%D8%B5%D9%86%D8%A7%D8%B9%D8%A9%2C+Baghdad%2C+Iraq%2C+10069&cp=33.307148%7E44.452574&lvl=16&style=r";
const FACEBOOK_URL =
  "https://www.facebook.com/p/%D9%85%D9%83%D8%AA%D8%A8-%D8%B3%D8%AC%D8%A7%D8%AF-%D8%A7%D9%84%D8%AA%D9%82%D9%86%D9%8A-61560587197199/";
const WEBSITE_URL = "https://sinaalink.com";
const OFFICE_EMAIL = "sajadnaeem2024@gmail.com";

// Contact numbers are stored as digits and formatted once, so the dial string
// and the label can never drift apart. Iraqi mobile numbers are written locally
// with a leading 0 and dialled internationally as +964 without it.
const OFFICE_PHONE = "07717333838";
const SUPPORT_PHONE = "07848754040";
const SUPPORT_EMAIL = "muhaymenengdev313@gmail.com";

const telHref = (local) => `tel:+964${local.replace(/^0/, "")}`;
const prettyPhone = (local) => local.replace(/^(\d{4})(\d{3})(\d{4})$/, "$1 $2 $3");

export default function AboutTab() {
  const { t, lang } = useLang();
  // Live figures straight from the catalog — these move when the technician
  // adds folders to the drive, so they are never a stale marketing number.
  const { appCount, categories } = useCatalog();
  const [copied, setCopied] = useState(null);

  const ar = lang === "ar";

  const openLink = useCallback((url) => {
    if (window.serviceFlash) {
      window.serviceFlash.openExternal(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }, []);

  /**
   * Copying is the fallback that always works.
   *
   * A service PC often has no mail client and no dialler registered, so
   * `mailto:`/`tel:` can quietly do nothing. The support card therefore offers
   * the address itself: one click opens the handler, and the copy button next
   * to it puts the address on the clipboard so it can be used from a phone.
   */
  const copy = useCallback(async (value, key) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied((current) => (current === key ? null : current)), 1800);
    } catch {
      /* clipboard denied — the address is on screen either way */
    }
  }, []);

  const links = [
    { icon: "ti-map-pin", label: t.infoLocation, value: "شارع الصناعة، بغداد", href: MAPS_URL, valueLang: "ar" },
    { icon: "ti-mail", label: t.infoContact, value: OFFICE_EMAIL, href: `mailto:${OFFICE_EMAIL}`, ltr: true },
    // The page's own name on Facebook, exactly as it appears there.
    { icon: "ti-brand-facebook", label: t.infoFacebook, value: "مكتب سجاد التقني", href: FACEBOOK_URL, valueLang: "ar" },
    { icon: "ti-phone", label: t.infoPhone, value: prettyPhone(OFFICE_PHONE), href: telHref(OFFICE_PHONE), ltr: true },
    { icon: "ti-world", label: t.infoWebsite, value: "sinaalink.com", href: WEBSITE_URL, ltr: true },
  ];

  return (
    <div className="about">
      <div className="about__grid">
        {/* Who we are: the portrait, the name and the live figures, as one card.
            On a wide window it stands beside the support and contact column. */}
        <section className="about-id">
          <div className="about-hero">
            <img className="about-logo" src={APP_ICON} alt={`${BRAND.en} — ${BRAND.ar}`} draggable="false" />
            <h2 className="about-name" lang="ar" dir="rtl">{BRAND.ar}</h2>
            <p className="about-name-en" lang="en" dir="ltr">{BRAND.en}</p>
            <p className="about-tagline">{t.aboutTagline}</p>
          </div>

          <dl className="about-stats">
            <div className="stat-card">
              <dt className="stat-label">{t.statApps}</dt>
              <dd className="stat-num">{appCount}</dd>
            </div>
            <div className="stat-card">
              <dt className="stat-label">{t.statCategories}</dt>
              <dd className="stat-num">{categories.length}</dd>
            </div>
            <div className="stat-card">
              <dt className="stat-label">{t.statOffline}</dt>
              <dd className="stat-num">100%</dd>
            </div>
          </dl>
        </section>

        {/* ── Technical support ───────────────────────────────────────── */}
        <section className="support" aria-labelledby="support-title">
          <span className="support__icon" aria-hidden="true">
            <i className="ti ti-lifebuoy" />
          </span>
          <div className="support__text">
            <h3 className="support__title" id="support-title">{t.supportTitle}</h3>
            <p className="support__sub">{t.supportDesc}</p>
          </div>

          <div className="support__actions">
            <button
              type="button"
              className="btn btn--primary support__btn"
              onClick={() => openLink(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`${BRAND.en} — support`)}`)}
              title={SUPPORT_EMAIL}
            >
              <i className="ti ti-mail" aria-hidden="true" />
              <span className="support__btnlabel">
                {t.supportEmail}
                <bdi className="support__value">{SUPPORT_EMAIL}</bdi>
              </span>
            </button>

            <button
              type="button"
              className="btn btn--ghost support__btn"
              onClick={() => openLink(telHref(SUPPORT_PHONE))}
              title={SUPPORT_PHONE}
            >
              <i className="ti ti-phone-call" aria-hidden="true" />
              <span className="support__btnlabel">
                {t.supportCall}
                <bdi className="support__value" dir="ltr">{prettyPhone(SUPPORT_PHONE)}</bdi>
              </span>
            </button>

            <button
              type="button"
              className="icon-btn support__copy"
              onClick={() => copy(`${SUPPORT_EMAIL} · ${SUPPORT_PHONE}`, "support")}
              title={ar ? "نسخ بيانات الدعم" : "Copy support details"}
              aria-label={ar ? "نسخ بيانات الدعم" : "Copy support details"}
            >
              <i className={`ti ${copied === "support" ? "ti-check" : "ti-copy"}`} aria-hidden="true" />
            </button>
          </div>
        </section>

        <div className="about-info">
          {links.map((link) => (
            <button
              key={link.label}
              type="button"
              className="info-row"
              onClick={() => openLink(link.href)}
            >
              <span className="info-icon-wrap" aria-hidden="true">
                <i className={`ti ${link.icon}`} />
              </span>
              <span className="info-label">{link.label}</span>
              <bdi className="info-val accent" dir={link.ltr ? "ltr" : undefined} lang={link.valueLang}>
                {link.value}
              </bdi>
            </button>
          ))}
          <div className="info-row">
            <span className="info-icon-wrap" aria-hidden="true">
              <i className="ti ti-usb" />
            </span>
            <span className="info-label">{t.infoProduct}</span>
            <span className="info-val">{t.productValue}</span>
          </div>
          <div className="info-row">
            <span className="info-icon-wrap" aria-hidden="true">
              <i className="ti ti-license" />
            </span>
            <span className="info-label">{t.infoLicense}</span>
            <span className="info-val">{t.licenseValue}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
