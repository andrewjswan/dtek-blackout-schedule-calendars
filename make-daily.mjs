import fs from "fs";
import path from "path";
import { DateTime } from "luxon";
import createCalendar from "./create-daily-calendar.mjs";

const SOURCE_DIR = "./source-data/data";
const DOCS_DIR = "./docs";
const CALENDARS_DIR = path.join(DOCS_DIR, "calendars");
const REGIONS_DIR = path.join(DOCS_DIR, "regions");

const SITE_BASE_URL = "https://andrewjswan.github.io/dtek-blackout-schedule-calendars";
const UPSTREAM_RAW_BASE = "https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main";
const UPSTREAM_BLOB_BASE = "https://github.com/uapowerguardkit/outage-data-ua/blob/main";

const PINNED_REGIONS = ["kyiv", "kyiv-region"];

fs.rmSync(CALENDARS_DIR, { recursive: true, force: true });
fs.rmSync(REGIONS_DIR, { recursive: true, force: true });
fs.mkdirSync(CALENDARS_DIR, { recursive: true });
fs.mkdirSync(REGIONS_DIR, { recursive: true });

const regionFiles = fs
  .readdirSync(SOURCE_DIR)
  .filter((file) => path.extname(file) === ".json");

const regionsMeta = [];

for (const regionFile of regionFiles) {
  const regionSlug = path.basename(regionFile, ".json");
  const filePath = path.join(SOURCE_DIR, regionFile);
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));

  const calendars = createCalendar(raw, regionSlug);
  const groupNames = Object.keys(calendars).sort((a, b) =>
    a.localeCompare(b, "uk", { numeric: true })
  );

  if (groupNames.length === 0) {
    continue;
  }

  const regionCalDir = path.join(CALENDARS_DIR, regionSlug);
  fs.mkdirSync(regionCalDir, { recursive: true });

  for (const group of groupNames) {
    fs.writeFileSync(
      path.join(regionCalDir, `${group}.ical`),
      calendars[group].toString()
    );
  }

  const regionTitle = raw.regionAffiliation || regionSlug;
  const scheduleUpdated = raw.fact?.update || "—";
  const sourceChecked = raw.lastUpdated
    ? DateTime.fromISO(raw.lastUpdated, { zone: "Europe/Kyiv" }).toFormat("dd.MM.yyyy HH:mm")
    : "—";
  const attentionText = raw.attention?.text?.trim() || "";
  const schNames = raw.preset?.sch_names || {};

  regionsMeta.push({
    slug: regionSlug,
    title: regionTitle,
    groupsCount: groupNames.length,
    scheduleUpdated,
    sourceChecked
  });

  const regionPageLines = [
    `# ${regionTitle}`,
    "",
    `- :material-clock-edit-outline: **Графік оновлено:** \`${scheduleUpdated}\``,
    `- :material-sync: **Перевірено джерелом:** \`${sourceChecked}\``,
    `- :material-code-json: **Дані регіону:** [JSON (GitHub)](${UPSTREAM_BLOB_BASE}/data/${regionSlug}.json) · [Raw JSON](${UPSTREAM_RAW_BASE}/data/${regionSlug}.json)`,
    `- :material-image-multiple-outline: **Усі черги на сьогодні:** [gpv-all-today.png](${UPSTREAM_RAW_BASE}/images/${regionSlug}/gpv-all-today.png)`,
    ""
  ];

  if (attentionText) {
    regionPageLines.push('!!! warning "Повідомлення оператора"', "");
    for (const line of attentionText.split(/\r?\n/)) {
      regionPageLines.push(`    ${line}`);
    }
    regionPageLines.push("");
  }

  regionPageLines.push("## Черги відключень", "", '<div class="grid cards" markdown>', "");

  for (const group of groupNames) {
    const rawKey = `GPV${group}`;
    const displayName = schNames[rawKey] || schNames[group] || `Черга ${group}`;
    const pngSlug = `gpv-${group.replace(/\./g, "-")}-emergency`;
    const icalUrl = `${SITE_BASE_URL}/calendars/${regionSlug}/${group}.ical`;
    const pngUrl = `${UPSTREAM_RAW_BASE}/images/${regionSlug}/${pngSlug}.png`;
    const diffPngUrl = `${UPSTREAM_RAW_BASE}/images/${regionSlug}/${pngSlug}-diff.png`;

    regionPageLines.push(
      `- :material-calendar-clock: __${displayName}__`,
      "",
      "    ---",
      "",
      `    [:material-calendar-plus: Підписатися (.ical)](../calendars/${regionSlug}/${group}.ical) · [:material-image: Графік (PNG)](${pngUrl}) · [:material-image-edit: Зміни (diff)](${diffPngUrl})`,
      "",
      "    ```text",
      `    ${icalUrl}`,
      "    ```",
      ""
    );
  }

  regionPageLines.push("</div>", "");
  fs.writeFileSync(
    path.join(REGIONS_DIR, `${regionSlug}.md`),
    regionPageLines.join("\n")
  );
}

regionsMeta.sort((a, b) => {
  const indexA = PINNED_REGIONS.indexOf(a.slug);
  const indexB = PINNED_REGIONS.indexOf(b.slug);
  if (indexA !== -1 && indexB !== -1) return indexA - indexB;
  if (indexA !== -1) return -1;
  if (indexB !== -1) return 1;
  return a.title.localeCompare(b.title, "uk");
});

const navLines = [
  "title: Регіони",
  "nav:",
  ...regionsMeta.map((region) => `  - ${region.slug}.md`),
  ""
];
fs.writeFileSync(path.join(REGIONS_DIR, ".nav.yml"), navLines.join("\n"));

const indexLines = [
  "# Графіки відключень електроенергії (iCal)",
  "",
  "Автоматично оновлювані календарі планових та можливих відключень електроенергії у форматі `.ical` для всіх регіонів України.",
  "",
  "Визначити свою чергу відключень можна за допомогою сервісів у розділі [**Мапи та сервіси (SvitloBot)**](https://andrewjswan.github.io/svitlobot/maps-services/). Детальніше про підключення календаря читайте в [інструкції](instructions.md).",
  "",
  "## Регіони",
  "",
  '<div class="grid cards" markdown>',
  ""
];

for (const region of regionsMeta) {
  const jsonUrl = `${UPSTREAM_BLOB_BASE}/data/${region.slug}.json`;
  const allPngUrl = `${UPSTREAM_RAW_BASE}/images/${region.slug}/gpv-all-today.png`;

  indexLines.push(
    `- :material-map-marker: __[${region.title}](regions/${region.slug}.md)__`,
    "",
    "    ---",
    "",
    `    Черг: **${region.groupsCount}** · Оновлено: \`${region.scheduleUpdated}\` · Перевірено: \`${region.sourceChecked}\``,
    "",
    `    [:material-calendar-multiple: Календарі](regions/${region.slug}.md) · [:material-code-json: JSON](${jsonUrl}) · [:material-image: PNG](${allPngUrl})`,
    ""
  );
}

indexLines.push("</div>", "");
fs.writeFileSync(path.join(DOCS_DIR, "index.md"), indexLines.join("\n"));
