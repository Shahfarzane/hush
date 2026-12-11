// Turns what a consent platform stored after Hush answered its banner into
// Hush categories, so the corpus can compare it with the chosen level. Each
// reader returns only the categories that platform can express, or null when
// nothing was stored.

const cookieValue = (cookies, name) =>
  cookies.find((cookie) => cookie.name === name)?.value;

const decode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const cookiebot = ({ cookies }) => {
  const value = cookieValue(cookies, "CookieConsent");
  if (!value) return null;
  const consent = decode(value);
  const flag = (key) => new RegExp(`${key}:(true|false)`).exec(consent)?.[1];
  if (!flag("preferences")) return null;
  return {
    functional: flag("preferences") === "true",
    performance: flag("statistics") === "true",
    advertising: flag("marketing") === "true",
  };
};

// Names consent platforms give their categories, mapped to Hush categories.
// Advertising is checked first so "Measure ad performance" counts as ads.
const classify = (name) => {
  const text = name.replaceAll("_", " ");
  if (/necessary|essential|required/i.test(text)) return null;
  if (/advertis|targeting|marketing|social|werbung|\bads?\b/i.test(text)) {
    return "advertising";
  }
  if (/performance|analytic|statisti|measure|audience|analyse/i.test(text)) {
    return "performance";
  }
  if (/functional|funktion|preference|präferenz|komfort/i.test(text)) {
    return "functional";
  }
  return null;
};

const merge = (entries) => {
  const result = {};
  for (const [category, consented] of entries) {
    if (category) result[category] = Boolean(result[category]) || consented;
  }
  return Object.keys(result).length ? result : null;
};

// OneTrust stores "groups=C0001:1,C0002:0,...". Sites can rename group ids
// (Spotify uses f00, m00, t00), so classify by the group names the page
// exposes and fall back to the standard C000x ids. Groups marked "always
// active" cannot be refused and are skipped.
const ONETRUST_GROUPS = {
  2: "performance",
  3: "functional",
  4: "advertising",
  5: "advertising",
};
const onetrust = ({ cookies, onetrustGroups }) => {
  const value = cookieValue(cookies, "OptanonConsent");
  const groups = value && /(?:^|&)groups=([^&]*)/.exec(decode(value))?.[1];
  if (!groups) return null;
  const names = onetrustGroups &&
    new Map(
      onetrustGroups
        .filter((group) => group.status !== "always active")
        .map((group) => [group.id, group.name]),
    );
  return merge(
    decode(groups).split(",").map((entry) => {
      const [id, state] = entry.split(":");
      const category = names
        ? names.has(id) ? classify(names.get(id)) : null
        : ONETRUST_GROUPS[Number(id.replace(/^C0*/, ""))];
      return [category, state === "1"];
    }),
  );
};

// IAB TCF has no "functional" purpose. Purposes 2-4 and 7 are advertising,
// 8-9 are measurement and research; purpose 1 (store or access information)
// is "other" in Hush.
const tcf = ({ tcData }) => {
  if (!tcData?.purposes) return null;
  const any = (ids) => ids.some((id) => tcData.purposes[id] === true);
  return {
    advertising: any([2, 3, 4, 7]),
    performance: any([8, 9]),
    other: any([1]),
  };
};

// A TCF v2 core string keeps the 24 purpose consents from bit 152 on.
const tcStringPurposes = (value) => {
  const core = value.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
  const bytes = atob(core + "=".repeat((4 - (core.length % 4)) % 4));
  const bit = (index) =>
    (bytes.charCodeAt(index >> 3) >> (7 - (index & 7))) & 1;
  return Object.fromEntries(
    Array.from({ length: 24 }, (_, i) => [i + 1, bit(152 + i) === 1]),
  );
};

// consent.yahoo.com stores its TCF string in the EuConsent cookie.
const yahoo = ({ cookies }) => {
  const value = cookieValue(cookies, "EuConsent");
  return value ? tcf({ tcData: { purposes: tcStringPurposes(value) } }) : null;
};

// Bing keeps the choice as "AD=0&AL=0&SM=0" (advertising, analytics,
// social media) in its BCP cookie.
const bing = ({ cookies }) => {
  const value = cookieValue(cookies, "BCP");
  if (!value) return null;
  const fields = new URLSearchParams(decode(value));
  if (!fields.has("AD")) return null;
  return {
    performance: fields.get("AL") === "1",
    advertising: fields.get("AD") === "1" || fields.get("SM") === "1",
  };
};

// X's d_prefs cookie is base64 "1:1,consent_version:2,..." after Accept all
// and "2:1,..." after Refuse non-essential.
const x = ({ cookies }) => {
  const value = cookieValue(cookies, "d_prefs");
  if (!value) return null;
  const accepted = atob(decode(value)).split(":")[0] === "1";
  return { performance: accepted, advertising: accepted };
};

// MediaMarkt and Saturn keep the choice in pwaconsent: a header, "~", then
// "|"-separated categories, each "name:0|1&" followed by its vendors. Their
// "comfort" category covers both functional uses and statistics.
const mediamarkt = ({ cookies }) => {
  const value = cookieValue(cookies, "pwaconsent");
  if (!value) return null;
  const categories = Object.fromEntries(
    decode(value).split("~")[1]?.split("|")
      .map((category) => category.split("&")[0].split(":")) ?? [],
  );
  if (!("comfort" in categories && "marketing" in categories)) return null;
  const comfort = categories.comfort === "1";
  return {
    functional: comfort,
    performance: comfort,
    advertising: categories.marketing === "1",
  };
};

// Revolut keeps the choice in rev_cookie_consent, JSON with one flag per
// category; "preferences" are its functional cookies.
const revolut = ({ cookies }) => {
  const value = cookieValue(cookies, "rev_cookie_consent");
  if (!value) return null;
  try {
    const choice = JSON.parse(decode(value));
    return {
      functional: choice.preferences === true,
      performance: choice.analytics === true,
      advertising: choice.advertising === true,
    };
  } catch {
    return null;
  }
};

// iubenda keeps the choice in a "_iub_cs-<site id>" cookie, either per
// purpose (1 necessary, 2 basic interactions and functionalities, 3
// experience enhancement, 4 measurement, 5 targeting and advertising) or as
// one "consent" flag. Sites can set other _iub_cs- cookies next to it.
const iubenda = ({ cookies }) => {
  const choice = cookies
    .filter(({ name }) => name.startsWith("_iub_cs-"))
    .map(({ value }) => {
      try {
        return JSON.parse(decode(value));
      } catch {
        return null;
      }
    })
    .find((value) => value?.purposes || typeof value?.consent === "boolean");
  if (!choice) return null;
  const allowed = (id) => choice.purposes?.[id] ?? choice.consent;
  return {
    functional: allowed(2),
    other: allowed(3),
    performance: allowed(4),
    advertising: allowed(5),
  };
};

// Usercentrics categories carry a display name ("Functional", "Marketing",
// or site-specific ones such as "Analytics").
const usercentrics = ({ usercentrics }) =>
  usercentrics?.length
    ? merge(usercentrics.map(({ category, status }) => [
      classify(category),
      status === true,
    ]))
    : null;

// "consentid:...,consent:yes,action:yes,necessary:yes,functional:yes,..."
const cookieyes = ({ cookies }) => {
  const value = cookieValue(cookies, "cookieyes-consent");
  if (!value) return null;
  const fields = Object.fromEntries(
    decode(value).split(",").map((field) => field.split(":")),
  );
  if (fields.action !== "yes") return null;
  return {
    functional: fields.functional === "yes",
    performance: fields.analytics === "yes" || fields.performance === "yes",
    advertising: fields.advertisement === "yes",
  };
};

// Complianz always allows cmplz_functional (necessary); preferences is the
// optional functional category. With Global Privacy Control (or Do Not
// Track) on, it shows no banner and saves only a do_not_track marker, which
// refuses every optional category.
const complianz = ({ cookies }) => {
  const allowed = (name) => cookieValue(cookies, `cmplz_${name}`);
  if (!allowed("marketing")) {
    const saved = decode(cookieValue(cookies, "cmplz_saved_categories") ?? "");
    return saved.includes('"do_not_track"')
      ? { functional: false, performance: false, advertising: false }
      : null;
  }
  return {
    functional: allowed("preferences") === "allow",
    performance: allowed("statistics") === "allow",
    advertising: allowed("marketing") === "allow",
  };
};

const borlabs = ({ cookies }) => {
  const value = cookieValue(cookies, "borlabs-cookie");
  if (!value) return null;
  const { consents } = JSON.parse(decode(value));
  return {
    performance: Boolean(consents.statistics?.length),
    advertising: Boolean(consents.marketing?.length),
  };
};

// TrustArc "notice_preferences" is "0:" (required), "1:" (functional) or
// "2:" (advertising), each level including the ones below it.
const trustarc = ({ cookies }) => {
  const value = cookieValue(cookies, "notice_preferences");
  if (!value) return null;
  const level = Number(decode(value).split(":")[0]);
  return { functional: level >= 1, advertising: level >= 2 };
};

// Audible runs TrustArc with four categories, so notice_preferences level 2
// is functional there, not advertising. notice_gdpr_prefs names each allowed
// category: "0|2:" is required and functional.
const audible = ({ cookies }) => {
  const value = cookieValue(cookies, "notice_gdpr_prefs");
  if (!value) return null;
  const allowed = decode(value).split(":")[0].split("|");
  return {
    performance: allowed.includes("1"),
    functional: allowed.includes("2"),
    advertising: allowed.includes("3"),
  };
};

// Didomi.getUserStatus() lists purpose ids such as "select_basic_ads".
const didomi = ({ didomi }) =>
  didomi
    ? merge([
      ...didomi.enabled.map((id) => [classify(id), true]),
      ...didomi.disabled.map((id) => [classify(id), false]),
    ])
    : null;

const COOKIE_INFORMATION_CATEGORIES = {
  cookie_cat_functional: "functional",
  cookie_cat_statistic: "performance",
  cookie_cat_marketing: "advertising",
  cookie_cat_unclassified: "other",
};
const cookieinformation = ({ cookies }) => {
  const value = cookieValue(cookies, "CookieInformationConsent");
  if (!value) return null;
  const { consents_approved: approved = [], consents_denied: denied = [] } =
    JSON.parse(decode(value));
  // Sites often store only what was approved; the rest was refused.
  return merge(
    Object.entries(COOKIE_INFORMATION_CATEGORIES).map(([id, category]) => [
      category,
      approved.includes(id) && !denied.includes(id),
    ]),
  );
};

// An answered banner writes cookiefirst-consent. With Global Privacy Control
// on, CookieFirst shows no banner and keeps its refusal in
// CookieFirst.consent only.
const cookiefirst = ({ cookies, cookiefirst }) => {
  const value = cookieValue(cookies, "cookiefirst-consent");
  const consent = value ? JSON.parse(decode(value)) : cookiefirst;
  if (!consent) return null;
  return {
    functional: consent.functional === true,
    performance: consent.performance === true,
    advertising: consent.advertising === true,
  };
};

// Osano.cm.getConsent(): { ANALYTICS: "ACCEPT" | "DENY", MARKETING, ... }.
const OSANO_CATEGORIES = {
  ANALYTICS: "performance",
  MARKETING: "advertising",
  PERSONALIZATION: "functional",
};
const osano = ({ osano }) =>
  osano
    ? merge(
      Object.entries(OSANO_CATEGORIES).map(([key, category]) => [
        category,
        osano[key] === "ACCEPT",
      ]),
    )
    : null;

// Termly.getConsentState(): { analytics: true, advertising: false, ... }.
const termly = ({ termly }) =>
  termly
    ? merge([
      ["performance", termly.analytics === true || termly.performance === true],
      [
        "advertising",
        termly.advertising === true || termly.social_networking === true,
      ],
      ["other", termly.unclassified === true],
    ])
    : null;

// ketch("getConsent"): purposes keyed by id, such as "analytics" or
// "targeted_advertising".
const ketch = ({ ketch }) =>
  ketch
    ? merge(
      Object.entries(ketch).map(([id, consented]) => [
        classify(id),
        consented === true,
      ]),
    )
    : null;

// consentmanager.net __cmp("getCMPData"): purpose names with consent flags.
const consentmanager = ({ consentmanager }) =>
  consentmanager?.length
    ? merge(
      consentmanager.map(({ name, consented }) => [classify(name), consented]),
    )
    : null;

// Axeptio stores one flag per vendor; any consented vendor is consent the
// level did not grant, counted under "other".
// Vendors on an Axeptio "info" step are strictly technical and stored as
// true without a choice (CloudFlare on axeptio.eu), so they do not count.
const axeptio = ({ cookies, axeptioInfoVendors }) => {
  const value = cookieValue(cookies, "axeptio_cookies");
  if (!value) return null;
  const required = new Set(axeptioInfoVendors ?? []);
  const vendors = Object.entries(JSON.parse(decode(value)))
    .filter(([key]) => !key.startsWith("$$") && !required.has(key));
  return { other: vendors.some(([, consented]) => consented === true) };
};

// A JSON cookie value, or null when it is missing or not JSON.
const jsonCookie = (cookies, name) => {
  const value = cookieValue(cookies, name);
  if (!value) return null;
  try {
    return JSON.parse(decode(value));
  } catch {
    return null;
  }
};

const getterms = ({ cookies }) => {
  const choice = jsonCookie(cookies, "getterms_cookie_consent")
    ?.cookie_preferences;
  if (!choice) return null;
  return {
    functional: choice.Functional === true,
    performance: choice.Analytics === true,
    advertising: choice.Marketing === true,
    other: choice.Unclassified === true,
  };
};

const nordiblinds = ({ cookies }) => {
  const choice = jsonCookie(cookies, "cookie_prefs_new");
  if (!choice) return null;
  return {
    functional: choice.functional === true,
    performance: choice.analytics === true,
    advertising: choice.marketing === true,
  };
};

const snap = ({ cookies }) => {
  if (!cookieValue(cookies, "sc-cookies-accepted")) return null;
  return {
    functional: cookieValue(cookies, "Preferences") === "true",
    performance: cookieValue(cookies, "Performance") === "true",
    advertising: cookieValue(cookies, "Marketing") === "true",
  };
};

// Universal AV's own banner, not Cookiebot, despite the cookie's name.
const uniav = ({ cookies }) => {
  const groups = jsonCookie(cookies, "CookieConsent")?.groups;
  if (!groups) return null;
  return {
    performance: groups.analytics === "granted",
    advertising: groups.marketing === "granted",
  };
};

// BeTheme's consent bar stores Google consent mode values.
const betheme = ({ cookies }) => {
  const choice = jsonCookie(cookies, "mfnConsent");
  if (!choice) return null;
  return {
    performance: choice.analytics_storage === "granted",
    advertising: choice.ad_storage === "granted",
  };
};

// adidas's own modal keeps the categories it allows in notice_preferences
// as a JSON list, not TrustArc's "2:": 0 is required, 1 "Functional" (which
// also turns on Adobe Analytics), 2 marketing.
const adidas = ({ cookies }) => {
  const allowed = jsonCookie(cookies, "notice_preferences");
  if (!Array.isArray(allowed)) return null;
  return {
    functional: allowed.includes(1),
    performance: allowed.includes(1),
    advertising: allowed.includes(2),
  };
};

// Brandfetch's bf_consent is "<version>.<flags>.<time>" with one flag per
// switch: analytics, marketing, personalization. "1.001.<time>" allows
// personalization only.
const brandfetch = ({ cookies }) => {
  const flags = cookieValue(cookies, "bf_consent")?.split(".")[1];
  if (!/^[01]{3}$/.test(flags ?? "")) return null;
  return {
    performance: flags[0] === "1",
    advertising: flags[1] === "1",
    functional: flags[2] === "1",
  };
};

// MarkIt's own bar asks only about measuring ads: mk_consent is "granted" or
// "denied".
const markit = ({ cookies }) => {
  const value = cookieValue(cookies, "mk_consent");
  if (value !== "granted" && value !== "denied") return null;
  return { advertising: value === "granted" };
};

// Lizard keeps its choice in localStorage "cookie-consent": "all",
// "essential", or the categories kept on, comma separated (analytics,
// replay, marketing). Session replay is analytics too, and needs it.
const lizard = ({ storage }) => {
  const value = storage?.["cookie-consent"];
  if (!value) return null;
  const kept = new Set(value.split(","));
  const all = value === "all";
  return {
    performance: all || kept.has("analytics") || kept.has("replay"),
    advertising: all || kept.has("marketing"),
  };
};

export const readers = {
  // Sites whose stored consent Hush cannot decode.
  none: () => null,
  cookiebot,
  onetrust,
  tcf,
  usercentrics,
  cookieyes,
  complianz,
  borlabs,
  trustarc,
  audible,
  didomi,
  cookieinformation,
  cookiefirst,
  osano,
  termly,
  ketch,
  consentmanager,
  axeptio,
  yahoo,
  bing,
  x,
  iubenda,
  mediamarkt,
  revolut,
  getterms,
  nordiblinds,
  snap,
  uniav,
  betheme,
  adidas,
  brandfetch,
  markit,
  lizard,
};

// Categories the reader reported that differ from the chosen level.
export const mismatches = (stored, categories) =>
  Object.entries(stored)
    .filter(([category, value]) => value !== Boolean(categories[category]))
    .map(([category, value]) => `${category}=${value}`);
