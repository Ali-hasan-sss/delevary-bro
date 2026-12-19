const { getDefaultConfig } = require("expo/metro-config");
const fs = require("fs");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const config = getDefaultConfig(projectRoot);

function packageDir(moduleName) {
  const candidates = [
    path.resolve(projectRoot, "node_modules", moduleName),
    path.resolve(workspaceRoot, "node_modules", moduleName),
  ];
  const expoDir = path.resolve(projectRoot, "node_modules", "expo");
  if (fs.existsSync(expoDir)) {
    try {
      const expoReal = fs.realpathSync(expoDir);
      candidates.push(path.resolve(expoReal, "..", moduleName));
      candidates.push(path.resolve(expoReal, "node_modules", moduleName));
    } catch {
      // ignore broken links
    }
  }
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "package.json"))) {
      return candidate;
    }
  }
  return null;
}

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];

const extraNodeModules = {};
for (const name of [
  "expo-modules-core",
  "react-native-safe-area-context",
  "react",
  "react-dom",
  "react-native",
]) {
  const dir = packageDir(name);
  if (dir) {
    extraNodeModules[name] = dir;
  }
}
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules ?? {}),
  ...extraNodeModules,
};

// The admin app uses another React. Metro watches the whole repo, so both
// copies were bundled and hooks crashed on startup.
const blockedRoots = ["apps/admin/node_modules", "apps/api/node_modules"].map(
  (segment) =>
    new RegExp(
      `${path.resolve(workspaceRoot, segment).replace(/[/\\]/g, "[\\\\/]")}[\\\\/].*`,
    ),
);
const currentBlockList = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(currentBlockList)
    ? currentBlockList
    : currentBlockList
      ? [currentBlockList]
      : []),
  ...blockedRoots,
];

// Shared source uses NodeNext ".js" specifiers that point at ".ts" files.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName === "react" ||
    moduleName === "react-dom" ||
    moduleName === "react-native" ||
    moduleName.startsWith("react/") ||
    moduleName.startsWith("react-dom/")
  ) {
    return {
      type: "sourceFile",
      filePath: require.resolve(moduleName, { paths: [projectRoot] }),
    };
  }
  const fromShared = context.originModulePath.includes(
    `${path.sep}packages${path.sep}shared${path.sep}src${path.sep}`,
  );
  if (fromShared && moduleName.startsWith(".") && moduleName.endsWith(".js")) {
    const base = path.resolve(path.dirname(context.originModulePath), moduleName.slice(0, -3));
    const typescriptName = fs.existsSync(`${base}.tsx`)
      ? moduleName.replace(/\.js$/, ".tsx")
      : fs.existsSync(`${base}.ts`)
        ? moduleName.replace(/\.js$/, ".ts")
        : null;
    if (typescriptName) {
      return context.resolveRequest(context, typescriptName, platform);
    }
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
