const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const mobileRoot = path.resolve(__dirname, "..");
const androidDir = path.join(mobileRoot, "android");
const sdkDir =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  "C:\\Users\\pc\\AppData\\Local\\Android\\Sdk";
const apiUrl =
  process.env.EXPO_PUBLIC_API_URL || "https://api.delevary.qmenussy.com";

const env = {
  ...process.env,
  EXPO_NO_METRO_WORKSPACE_ROOT: "1",
  EXPO_PUBLIC_API_URL: apiUrl,
  NODE_ENV: "production",
  ANDROID_HOME: sdkDir,
  ANDROID_SDK_ROOT: sdkDir,
};

function bumpAppVersion() {
  const appJsonPath = path.join(mobileRoot, "app.json");
  let raw = fs.readFileSync(appJsonPath, "utf8");
  const versionMatch = raw.match(/"version":\s*"(\d+)\.(\d+)\.(\d+)"/);
  const codeMatch = raw.match(/"versionCode":\s*(\d+)/);
  if (!versionMatch || !codeMatch) {
    console.error("app.json is missing version or versionCode.");
    process.exit(1);
  }
  const version = `${versionMatch[1]}.${versionMatch[2]}.${Number(versionMatch[3]) + 1}`;
  const versionCode = Number(codeMatch[1]) + 1;
  raw = raw.replace(versionMatch[0], `"version": "${version}"`);
  raw = raw.replace(codeMatch[0], `"versionCode": ${versionCode}`);
  fs.writeFileSync(appJsonPath, raw);
  console.log(`version ${version} (${versionCode})`);
  return { version, versionCode };
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: "inherit",
    shell: true,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const release = bumpAppVersion();

run(
  "pnpm",
  ["exec", "expo", "prebuild", "-p", "android", "--no-install"],
  mobileRoot,
);

const wrapperPath = path.join(
  androidDir,
  "gradle",
  "wrapper",
  "gradle-wrapper.properties",
);
const wrapper = fs.readFileSync(wrapperPath, "utf8").replace(
  /distributionUrl=.*/,
  "distributionUrl=https\\://services.gradle.org/distributions/gradle-8.14.3-bin.zip",
);
fs.writeFileSync(wrapperPath, wrapper.endsWith("\n") ? wrapper : `${wrapper}\n`);

fs.writeFileSync(
  path.join(androidDir, "local.properties"),
  `sdk.dir=${sdkDir.replace(/\\/g, "\\\\")}\n`,
);

const gradlePropsPath = path.join(androidDir, "gradle.properties");
let props = fs.readFileSync(gradlePropsPath, "utf8");
if (!props.includes("android.ndkVersion=")) {
  props += "\nandroid.ndkVersion=27.1.12297006\n";
}
if (!props.includes("kotlin.compiler.execution.strategy")) {
  props +=
    "\nkotlin.compiler.execution.strategy=in-process\norg.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1024m -Dfile.encoding=UTF-8 -Duser.language=en -Duser.country=US\n";
}
fs.writeFileSync(gradlePropsPath, props);

const appGradlePath = path.join(androidDir, "app", "build.gradle");
let appGradle = fs.readFileSync(appGradlePath, "utf8");
const hermesDir = path.join(
  process.env.LOCALAPPDATA || "C:\\Users\\pc\\AppData\\Local",
  "delivery-hermesc",
);
fs.mkdirSync(hermesDir, { recursive: true });
const hermesSource = path.join(
  mobileRoot,
  "..",
  "..",
  "node_modules",
  ".pnpm",
);
const hermesExe = fs
  .readdirSync(hermesSource)
  .filter((name) => name.startsWith("react-native@0.81.5"))
  .map((name) =>
    path.join(
      hermesSource,
      name,
      "node_modules",
      "react-native",
      "sdks",
      "hermesc",
      "win64-bin",
      "hermesc.exe",
    ),
  )
  .find((candidate) => fs.existsSync(candidate));
if (!hermesExe) {
  console.error("hermesc.exe was not found in the React Native package.");
  process.exit(1);
}
const hermesDest = path.join(hermesDir, "hermesc.exe");
fs.copyFileSync(hermesExe, hermesDest);
const hermesGradle = `hermesCommand = "${hermesDest.replace(/\\/g, "\\\\")}"`;
appGradle = appGradle.replace(
  /hermesCommand = .*/,
  hermesGradle,
);
appGradle = appGradle.replace(
  /versionCode\s+\d+/,
  `versionCode ${release.versionCode}`,
);
appGradle = appGradle.replace(
  /versionName\s+"[^"]+"/,
  `versionName "${release.version}"`,
);
fs.writeFileSync(appGradlePath, appGradle);

const stringsPath = path.join(
  androidDir,
  "app",
  "src",
  "main",
  "res",
  "values",
  "strings.xml",
);
const strings = fs
  .readFileSync(stringsPath, "utf8")
  .replace(
    /<string name="app_name">[^<]*<\/string>/,
    '<string name="app_name">Delevary Bro</string>',
  );
fs.writeFileSync(stringsPath, strings);

run(
  "gradlew.bat",
  ["assembleRelease", "--no-daemon"],
  androidDir,
);

const apk = path.join(
  androidDir,
  "app",
  "build",
  "outputs",
  "apk",
  "release",
  "app-release.apk",
);
const outDir = path.join(mobileRoot, "build-output");
fs.mkdirSync(outDir, { recursive: true });
const destination = path.join(
  outDir,
  `Delevary-Bro-${release.version}.apk`,
);
fs.copyFileSync(apk, destination);
console.log(`APK: ${destination}`);
