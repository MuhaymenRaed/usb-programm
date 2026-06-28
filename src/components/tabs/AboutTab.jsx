import React from "react";
import { useLang } from "../../context/LangContext.jsx";
import { LAYOUT } from "../../data/catalog.js";

// Real, app-derived figures for the About stats (no marketing numbers).
// "Categories" counts every sub-category across all tabs (the section headers);
// "Collections" counts the main tab groups they roll up into.
const COLLECTION_COUNT = Object.keys(LAYOUT).length;
const CATEGORY_COUNT = Object.values(LAYOUT).reduce((sum, secs) => sum + secs.length, 0);
const APP_COUNT = new Set(
  Object.values(LAYOUT).flat().flatMap((sec) => sec.ids)
).size;

const MAPS_URL =
  "https://www.bing.com/maps/search?v=2&pc=FACEBK&mid=8100&mkt=en-US&FORM=FBKPL1&q=%D8%B4%D8%A7%D8%B1%D8%B9+%D8%A7%D9%84%D8%B5%D9%86%D8%A7%D8%B9%D8%A9%2C+Baghdad%2C+Iraq%2C+10069&cp=33.307148%7E44.452574&lvl=16&style=r";
const FACEBOOK_URL =
  "https://www.facebook.com/p/%D9%85%D9%83%D8%AA%D8%A8-%D8%B3%D8%AC%D8%A7%D8%AF-%D8%A7%D9%84%D8%AA%D9%82%D9%86%D9%8A-61560587197199/";
const WEBSITE_URL = "https://sinaalink.com";

export default function AboutTab() {
  const { t } = useLang();

  const openLink = (url) => {
    if (window.serviceFlash) {
      window.serviceFlash.openExternal(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div>
      <div className="about-hero">
        <div className="about-logo">
          <i className="ti ti-usb" aria-hidden="true"></i>
        </div>
        <div>
          <div className="about-name">Sajjad Tech</div>
          <div className="about-name-ar">{t.appNameAr}</div>
          <div className="about-tagline">{t.aboutTagline}</div>
        </div>
      </div>

      <div className="about-stats">
        <div className="stat-card">
          <i className="ti ti-layout-grid stat-icon" aria-hidden="true"></i>
          <div className="stat-num">{APP_COUNT}</div>
          <div className="stat-label">{t.statApps}</div>
        </div>
        <div className="stat-card">
          <i className="ti ti-category stat-icon" aria-hidden="true"></i>
          <div className="stat-num">{CATEGORY_COUNT}</div>
          <div className="stat-label">{t.statCategories}</div>
        </div>
        <div className="stat-card">
          <i className="ti ti-stack-2 stat-icon" aria-hidden="true"></i>
          <div className="stat-num">{COLLECTION_COUNT}</div>
          <div className="stat-label">{t.statSections}</div>
        </div>
      </div>

      <div className="about-info">
        <div
          className="info-row"
          onClick={() => openLink(MAPS_URL)}
          style={{ cursor: "pointer" }}
        >
          <div className="info-icon-wrap">
            <i className="ti ti-map-pin" aria-hidden="true"></i>
          </div>
          <span>{t.infoLocation}</span>
          <span className="info-val accent">شارع الصناعة، بغداد</span>
        </div>
        <div
          className="info-row"
          onClick={() => openLink("mailto:sajadnaeem2024@gmail.com")}
          style={{ cursor: "pointer" }}
        >
          <div className="info-icon-wrap">
            <i className="ti ti-mail" aria-hidden="true"></i>
          </div>
          <span>{t.infoContact}</span>
          <span className="info-val accent">sajadnaeem2024@gmail.com</span>
        </div>
        <div
          className="info-row"
          onClick={() => openLink(FACEBOOK_URL)}
          style={{ cursor: "pointer" }}
        >
          <div className="info-icon-wrap">
            <i className="ti ti-brand-facebook" aria-hidden="true"></i>
          </div>
          <span>{t.infoFacebook}</span>
          <span className="info-val accent">مكتب سجاد التقني</span>
        </div>
        <div
          className="info-row"
          onClick={() => openLink("tel:+9647877333915")}
          style={{ cursor: "pointer" }}
        >
          <div className="info-icon-wrap">
            <i className="ti ti-phone" aria-hidden="true"></i>
          </div>
          <span>{t.infoPhone}</span>
          <span className="info-val accent">
            <bdi dir="ltr">0787 733 3915</bdi>
          </span>
        </div>
        <div
          className="info-row"
          onClick={() => openLink(WEBSITE_URL)}
          style={{ cursor: "pointer" }}
        >
          <div className="info-icon-wrap">
            <i className="ti ti-world" aria-hidden="true"></i>
          </div>
          <span>{t.infoWebsite}</span>
          <span className="info-val accent">sinaalink.com</span>
        </div>
        <div className="info-row">
          <div className="info-icon-wrap">
            <i className="ti ti-usb" aria-hidden="true"></i>
          </div>
          <span>{t.infoProduct}</span>
          <span className="info-val">Service Flash USB 2026</span>
        </div>
        <div className="info-row">
          <div className="info-icon-wrap">
            <i className="ti ti-license" aria-hidden="true"></i>
          </div>
          <span>{t.infoLicense}</span>
          <span className="info-val">{t.licenseValue}</span>
        </div>
      </div>
    </div>
  );
}
