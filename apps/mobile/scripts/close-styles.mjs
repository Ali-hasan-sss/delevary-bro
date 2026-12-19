import fs from "node:fs";

const files = [
  "App.tsx",
  "controller.tsx",
  "chrome.tsx",
  "app-update.tsx",
  "captain-map.tsx",
  "invoice-share.tsx",
  "map-pick.tsx",
  "loading.tsx",
];

function matchBrace(src, openIndex) {
  let depth = 0;
  let i = openIndex;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "/" && src[i + 1] === "/") {
      const next = src.indexOf("\n", i);
      i = next < 0 ? src.length : next + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < src.length) {
        if (src[i] === "\\") {
          i += 2;
          continue;
        }
        if (src[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return i + 1;
      }
    }
    i += 1;
  }
  throw new Error("unbalanced");
}

for (const file of files) {
  const path = new URL(`../${file}`, import.meta.url);
  let src = fs.readFileSync(path, "utf8");
  const marker = "const useStyles = createStyles((theme) => ({";
  const at = src.indexOf(marker);
  if (at < 0) {
    throw new Error(`missing ${file}`);
  }
  const open = src.indexOf("{", at);
  const end = matchBrace(src, open);
  const tail = src.slice(end, end + 6);
  if (tail.startsWith("));")) {
    console.log("already", file);
    continue;
  }
  if (!tail.startsWith(");")) {
    throw new Error(`${file} tail ${JSON.stringify(tail)}`);
  }
  src = src.slice(0, end) + ")" + src.slice(end);
  fs.writeFileSync(path, src);
  console.log("closed", file);
}
