const fs = require("fs");
const path = require("path");
const { withAndroidManifest } = require("expo/config-plugins");

const FIREBASE_INIT = "com.google.firebase.provider.FirebaseInitProvider";

function hasGoogleServices(projectRoot) {
  return (
    fs.existsSync(path.join(projectRoot, "google-services.json")) ||
    fs.existsSync(path.join(projectRoot, "android", "app", "google-services.json"))
  );
}

/** Drop Firebase's startup provider when google-services.json is not in the build. */
module.exports = function withoutFirebaseInit(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    manifest.$ = manifest.$ ?? {};
    if (!manifest.$["xmlns:tools"]) {
      manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
    }
    const application = manifest.application?.[0];
    if (!application) {
      return config;
    }
    if (!hasGoogleServices(config.modRequest.projectRoot)) {
      const providers = application.provider ?? [];
      const current = providers.find(
        (provider) => provider.$?.["android:name"] === FIREBASE_INIT,
      );
      if (current) {
        current.$["tools:node"] = "remove";
      } else {
        providers.push({
          $: {
            "android:name": FIREBASE_INIT,
            "tools:node": "remove",
          },
        });
      }
      application.provider = providers;
    }
    ensureStartupGate(application);
    cleanQueries(manifest);
    return config;
  });
};

const GATE = ".StartupGateActivity";

function isLauncher(filter) {
  const actions = filter.action ?? [];
  const categories = filter.category ?? [];
  return (
    actions.some((action) => action.$?.["android:name"] === "android.intent.action.MAIN") &&
    categories.some(
      (category) => category.$?.["android:name"] === "android.intent.category.LAUNCHER",
    )
  );
}

function ensureStartupGate(application) {
  const activities = application.activity ?? [];
  let gate = activities.find((activity) => activity.$?.["android:name"] === GATE);
  if (!gate) {
    gate = {
      $: {
        "android:name": GATE,
        "android:exported": "true",
        "android:theme": "@android:style/Theme.DeviceDefault.Light.NoActionBar",
      },
      "intent-filter": [],
    };
    activities.unshift(gate);
  }
  const launcher = {
    action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
    category: [{ $: { "android:name": "android.intent.category.LAUNCHER" } }],
  };
  for (const activity of activities) {
    if (activity === gate) {
      continue;
    }
    const filters = activity["intent-filter"] ?? [];
    activity["intent-filter"] = filters.filter((filter) => !isLauncher(filter));
    if (activity["intent-filter"].length === 0) {
      delete activity["intent-filter"];
    }
  }
  const gateFilters = gate["intent-filter"] ?? [];
  if (!gateFilters.some(isLauncher)) {
    gateFilters.unshift(launcher);
  }
  gate["intent-filter"] = gateFilters;
  application.activity = activities;
}

function cleanQueries(manifest) {
  const blocks = manifest.queries ?? [];
  for (const block of blocks) {
    if (Array.isArray(block.package)) {
      const seen = new Set();
      block.package = block.package.filter((item) => {
        const name = item.$?.["android:name"];
        if (!name || seen.has(name)) {
          return false;
        }
        seen.add(name);
        return true;
      });
    }
    if (!Array.isArray(block.intent)) {
      continue;
    }
    const seen = new Set();
    block.intent = block.intent.filter((intent) => {
      const action = intent.action?.[0]?.$?.["android:name"] ?? "";
      if (!action || action.includes("android.intent.action.android.intent.action")) {
        return false;
      }
      const data = intent.data?.[0]?.$ ?? {};
      const key = `${action}|${data["android:scheme"] ?? ""}|${data["android:mimeType"] ?? ""}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }
}
