import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOverrides, buildRules } from "./rules.js";
import rules from "../../data/vendor/consent-o-matic-rules.json" with {
  type: "json",
};
import overrides from "../../data/consent-o-matic-overrides.json" with {
  type: "json",
};
import hushRules from "../../data/consent-rules.json" with { type: "json" };
import siteRules from "../../data/site-rules.json" with { type: "json" };
import { siteRuleFor } from "./site-rules/answer.js";
import autoconsentRules from "../../data/vendor/autoconsent-rules.json" with {
  type: "json",
};

const methodNames = (rule) => rule.methods.map((method) => method.name);

const consentsOf = (node, found = []) => {
  if (Array.isArray(node)) node.forEach((child) => consentsOf(child, found));
  else if (node && typeof node === "object") {
    if (node.type === "consent") found.push(...node.consents);
    Object.values(node).forEach((child) => consentsOf(child, found));
  }
  return found;
};

const selectorsOf = (consent) =>
  JSON.stringify({ ...consent, type: undefined });

const ADS =
  /advert|marketing|\bads?\b|targeting|werbung|annonc|publicit|reklam|social/i;
const STATS = /statist|analytic|performance|measure|mesure|leistung|analys/i;
const FUNCTIONAL =
  /functional|preference|komfort|fonctionn|funktion|präferenz/i;

test("Overrides replace only the named method", () => {
  const result = applyOverrides(
    {
      cmp: {
        detectors: [],
        methods: [{ name: "A", v: 1 }, { name: "B", v: 1 }],
      },
      other: { detectors: [], methods: [{ name: "A", v: 1 }] },
    },
    { cmp: { methods: [{ name: "B", v: 2 }] } },
  );
  assert.deepEqual(result.cmp.methods, [
    { name: "A", v: 1 },
    { name: "B", v: 2 },
  ]);
  assert.deepEqual(result.other.methods, [{ name: "A", v: 1 }]);
});

test("An override can replace a rule's detectors", () => {
  const result = applyOverrides(
    {
      cmp: { detectors: [{ present: 1 }], methods: [] },
      other: { detectors: [{ present: 1 }], methods: [] },
    },
    { cmp: { detectors: [{ present: 2 }] } },
  );
  assert.deepEqual(result.cmp.detectors, [{ present: 2 }]);
  assert.deepEqual(result.other.detectors, [{ present: 1 }]);
});

test("Retype changes the category of matching consents only", () => {
  const consent = (selector, type) => ({
    matcher: { type: "css", target: { selector } },
    type,
  });
  const result = applyOverrides(
    {
      cmp: {
        detectors: [],
        methods: [{
          name: "DO_CONSENT",
          action: {
            type: "consent",
            consents: [consent("#ads", "A"), consent("#prefs", "A")],
          },
        }],
      },
    },
    { cmp: { retype: { "#ads": "F" } } },
  );
  assert.deepEqual(
    result.cmp.methods[0].action.consents.map((c) => c.type),
    ["F", "A"],
  );
});

test("Amazon's advertising control is not treated as functional", () => {
  const types = consentsOf(applyOverrides(rules, overrides).amazon.methods)
    .filter((c) => selectorsOf(c).includes("ADVERTISING"))
    .map((c) => c.type);
  assert.deepEqual(types, ["F"]);
});

// Vendored rules sometimes label advertising or analytics controls as
// functional, which would switch them on at the "functional only" level.
// Reviewed exceptions: flysas calls its functionality tab "Performance".
test("No functional consent controls advertising or analytics", () => {
  const reviewed = ["flysas"];
  const mislabelled = Object.entries(buildRules(rules, overrides, hushRules))
    .filter(([name]) => !reviewed.includes(name))
    .flatMap(([name, rule]) =>
      consentsOf(rule.methods)
        .filter((c) => {
          const text = selectorsOf(c);
          if (c.type === "A") {
            return (ADS.test(text) || STATS.test(text)) &&
              !FUNCTIONAL.test(text);
          }
          if (c.type === "B") return ADS.test(text) && !STATS.test(text);
          return false;
        })
        .map((c) => `${name}: ${c.type} ${selectorsOf(c).slice(0, 80)}`)
    );
  assert.deepEqual(mislabelled, []);
});

test("Every override targets an existing vendored method", () => {
  for (const [name, { methods = [] }] of Object.entries(overrides)) {
    assert.deepEqual(name in rules, true, name);
    for (const { name: method } of methods) {
      assert.deepEqual(
        methodNames(rules[name]).includes(method),
        true,
        `${name}.${method}`,
      );
    }
  }
});

test("Cookiebot saves the selection without clicking Deny after it", () => {
  const save = applyOverrides(rules, overrides).cookiebot.methods
    .find((method) => method.name === "SAVE_CONSENT").action;
  const allowSelection = save.actions[1];
  assert.deepEqual(
    allowSelection.trueAction.target.selector,
    "#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowallSelection",
  );
  assert.deepEqual(
    JSON.stringify(allowSelection.trueAction).includes("Decline"),
    false,
  );
});

test("Quantcast only saves from the options view, never Accept", () => {
  const methods = applyOverrides(rules, overrides).quantcast2b.methods;
  const save = methods.find((method) => method.name === "SAVE_CONSENT").action;
  assert.deepEqual(save.type, "click");
  assert.deepEqual(save.target.displayFilter, true);
  // The summary screen's primary button is Agree; it has no footer links.
  assert.deepEqual(
    save.target.selector.split(", "),
    [
      "#save-and-exit",
      '.qc-cmp2-footer:has(.qc-cmp2-footer-links) button[mode="primary"]',
    ],
  );
  assert.deepEqual(JSON.stringify(save).includes("accept"), false);
});

test("Hush rules keep vendored names free and define every step", () => {
  const steps = ["HIDE_CMP", "OPEN_OPTIONS", "DO_CONSENT", "SAVE_CONSENT"];
  for (const [name, rule] of Object.entries(hushRules)) {
    assert.deepEqual(name in rules, false, `${name} shadows a vendored rule`);
    assert.deepEqual(methodNames(rule), steps, name);
    assert.deepEqual(rule.detectors.length > 0, true, name);
  }
});

test("Didomi treats Functionality as functional, not device storage", () => {
  const branches = applyOverrides(rules, overrides)["didomi.io"].methods
    .find((method) => method.name === "DO_CONSENT").action.actions
    .find((action) => action.type === "foreach").action.actions;
  const typeFor = (text) =>
    branches.find((branch) => branch.target.textFilter?.includes(text))
      ?.trueAction.consents[0].type;
  assert.deepEqual(typeFor("Functionality"), "A");
  assert.deepEqual(typeFor("Store and/or access information on a device"), "D");
});

test("A disabled rule is left out", () => {
  const result = applyOverrides(
    { kept: { methods: [] }, dropped: { methods: [] } },
    { dropped: { disable: true } },
  );
  assert.deepEqual(Object.keys(result), ["kept"]);
});

test("Yahoo's consent page is answered by Hush's own site rule", () => {
  const built = buildRules(rules, overrides, hushRules);
  assert.deepEqual("yahoo_consent" in built, false);
  assert.deepEqual("yahoo_popup" in built, false);
  const yahoo = siteRuleFor(siteRules, "consent.yahoo.com");
  assert.deepEqual(yahoo?.reject, "#consent-page button[value='reject']");
  // Only the consent page: Yahoo's other hosts show Didomi or no banner.
  assert.deepEqual(siteRuleFor(siteRules, "se.yahoo.com"), null);
});

// How autoconsent finds the refusal changes between its releases (by text
// until 19.4.0, by structure since), so this checks only what Hush relies on:
// the rule is there, refuses, and never presses Accept, the last choice.
test("Sirdata is left to the autoconsent fallback", () => {
  const built = buildRules(rules, overrides, hushRules);
  assert.deepEqual("Sirdata" in built, false);
  const sirdata = autoconsentRules.autoconsent.find((rule) =>
    rule.name === "Sirdata"
  );
  assert.deepEqual(sirdata?.detectCmp, [{ exists: "#sd-cmp" }]);
  assert.deepEqual(sirdata.optOut.length > 0, true);
  const accept = "button:last-child > [data-sd-override='choiceButtons']";
  assert.deepEqual(JSON.stringify(sirdata.optIn).includes(accept), true);
  assert.deepEqual(JSON.stringify(sirdata.optOut).includes(accept), false);
});

test("Bing rejects when Save stays disabled, otherwise saves", () => {
  const save = applyOverrides(rules, overrides).bing.methods
    .find((method) => method.name === "SAVE_CONSENT").action;
  assert.deepEqual(save.target.selector, "#mcp_savesettings.disabledbtn");
  assert.deepEqual(save.trueAction.target.selector, "#bnp_btn_reject");
  assert.deepEqual(save.falseAction.target.selector, "#mcp_savesettings");
});

test("X refuses unless every category is allowed", () => {
  const consent = hushRules["x.com"].methods
    .find((method) => method.name === "DO_CONSENT").action;
  assert.deepEqual(consent.type, "ifallowall");
  assert.deepEqual(
    consent.falseAction.target.selector.endsWith(":last-of-type"),
    true,
  );
});

test("iubenda's classic rule waits for the preferences panel", () => {
  const open = applyOverrides(rules, overrides).iubuenda.methods
    .find((method) => method.name === "OPEN_OPTIONS").action;
  assert.deepEqual(open.actions[1], {
    type: "waitcss",
    target: { selector: "#iubFooterBtn" },
    retries: 20,
    waitTime: 250,
  });
});

test("iubenda's tb-banner rejects unless every category is allowed", () => {
  const consent = hushRules["iubenda-tb"].methods
    .find((method) => method.name === "DO_CONSENT").action;
  assert.deepEqual(consent.type, "ifallowall");
  assert.deepEqual(
    JSON.stringify(consent.falseAction).includes("button.reject-button"),
    true,
  );
});

test("Didomi saves with Save preferences, not the Reject all toggle", () => {
  const { methods } = applyOverrides(rules, overrides)["didomi.io"];
  const consent = methods.find((method) => method.name === "DO_CONSENT");
  const last = consent.action.actions.at(-1);
  assert.deepEqual(
    last.trueAction.target.selector.endsWith("#btn-toggle-save"),
    true,
  );
  const save = methods.find((method) => method.name === "SAVE_CONSENT");
  assert.deepEqual(
    save.action.trueAction.target.selector.endsWith("#btn-toggle-save"),
    true,
  );
});

test("TrustArc's popup hider leaves the shadow root dialog alone", () => {
  const [detector] = applyOverrides(rules, overrides).trustarc_popup_hider
    .detectors;
  for (const matcher of [detector.presentMatcher, detector.showingMatcher]) {
    assert.deepEqual(
      matcher[0].target.selector,
      ".truste_box_overlay:not(:has(.trustarc_newcm_container))",
    );
  }
});

test("TrustArc's dialog sets each category and never accepts by itself", () => {
  const rule = hushRules.trustarc_newcm;
  const step = (name) =>
    rule.methods.find((method) => method.name === name).action;
  assert.deepEqual(
    consentsOf(step("DO_CONSENT")).map((consent) => consent.type),
    ["A", "B", "F"],
  );
  // The rows go in with empty titles, which match no category.
  const [, titles] = step("OPEN_OPTIONS").action.actions;
  assert.deepEqual(titles.target.selector, ".cookiecat h3:empty");
  assert.deepEqual(titles.negated, true);
  const save = step("SAVE_CONSENT").action;
  // Submitting swaps in a confirmation; only Close releases the page.
  assert.deepEqual(
    save.trueAction.actions.map((action) => action.target.selector),
    [".submit", ".close", ".close"],
  );
  const allow = save.falseAction;
  assert.deepEqual(allow.type, "ifallowall");
  assert.deepEqual(allow.trueAction.target.selector, ".call");
  assert.deepEqual(allow.falseAction.target.selector, ".required");
});

test("OneTrust's banner rule opens settings and never clicks Accept", () => {
  const utility = applyOverrides(rules, overrides).onetrust_banner.methods
    .find((method) => method.name === "UTILITY").action;
  assert.deepEqual(JSON.stringify(utility).includes("accept"), false);
  const open = utility.actions.find((action) => action.type === "ifcss");
  assert.deepEqual(
    open.trueAction.target.selector.includes(".optanon-show-settings"),
    true,
  );
  assert.deepEqual(
    open.falseAction.target.selector,
    "#onetrust-reject-all-handler",
  );
});
