import { chromium, expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { mockSdk } from "../../src/api/graphql/mockSdk";

const backend = "http://127.0.0.1:45677";
const evidence = ".cache/visual-upgrade-2026-10-24/screens";
const longCollection = "Evening reading and chapters to pick up over the weekend";

async function libraryFixture(page: Page, count: number, baseURL: string, theme = "dark", missingCovers = false) {
  await page.addInitScript(({ backend, theme }) => {
    localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: backend, mockMode: false, themeMode: theme, connectionStatus: "connected", profiles: [{ id: "visual", name: "Reading room", url: backend }], activeProfileId: "visual" } }));
  }, { backend, theme });
  const books = Array.from({ length: count }, (_, index) => ({ id: index + 1, author: index === 19 ? "Nightfold Studio" : null, title: `Book ${String(index + 1).padStart(3, "0")}`, thumbnailUrl: `${baseURL}/demo/${index % 2 ? "paper-garden" : "moonlit-courier"}.webp`, unreadCount: index % 4, downloadCount: 0, lastReadChapter: null, categories: { nodes: count === 512 ? [{ id: 55 }] : [] } }));
  if (missingCovers) {
    Object.assign(books[0], { thumbnailUrl: "", unreadCount: 0 });
    Object.assign(books[1], { thumbnailUrl: baseURL + "/missing-cover-fixture.webp" });
    await page.route("**/missing-cover-fixture.webp", route => route.fulfill({ status: 404 }));
  }
  await page.route("**/api/graphql", async (route) => {
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
    let data: unknown;
    if (name === "GetCategories" && count === 512) data = { categories: { nodes: Array.from({ length: 56 }, (_, id) => ({ id, name: id === 55 ? longCollection : "Collection " + id, order: id })) } };
    else if (name === "GetLibrary") data = { mangas: { nodes: books, pageInfo: { hasNextPage: false, endCursor: null } } };
    else if (name === "GetHistory") data = { chapters: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } };
    else { const method = (mockSdk as unknown as Record<string, (input: unknown) => Promise<unknown>>)[name]; data = method ? await method(variables) : { __typename: "Query" }; }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  if (count) await expect(page.getByRole("link", { name: "Book 001", exact: true })).toBeVisible();
  await mkdir(evidence, { recursive: true });
}

for (const width of [1440, 1280, 1024, 768, 390]) {
  test(`book covers retain their proportions without overflow at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 1024 });
    await libraryFixture(page, 200, baseURL!);
    const geometry = await page.locator(".yomi-book-cover").evaluateAll((elements) => elements.map((element) => { const box = element.getBoundingClientRect(); return { width: box.width, height: box.height }; }));
    expect(geometry.length).toBeGreaterThan(2);
    for (const box of geometry) { expect(Math.abs(box.height / box.width - 1.5)).toBeLessThan(.01); expect(box.width).toBeGreaterThan(100); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${evidence}/library-200-${width}.png` });
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.getByRole("link", { name: "Book 200", exact: true })).toBeVisible();
  });
}
for (const count of [0, 1, 20]) {
  test(`library composition with ${count} books`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 1024 });
    await libraryFixture(page, count, baseURL!);
    if (!count) {
      const discover = page.getByRole("link", { name: "Discover books", exact: true });
      await expect(discover).toBeVisible();
      await expect(page.locator(".shelf-painting img")).toHaveAttribute("src", "identity/spirit-reading-ember.webp");
      await expect(page.getByRole("searchbox", { name: "Search library" })).toHaveCount(0);
      const alignment = await discover.locator(".lucide-arrow-right").evaluate((icon) => {
        const box = icon.getBoundingClientRect(), button = icon.parentElement!.getBoundingClientRect();
        return { size: box.width, centerOffset: Math.abs((box.top + box.height / 2) - (button.top + button.height / 2)) };
      });
      expect(alignment.size).toBeLessThanOrEqual(18);
      expect(alignment.centerOffset).toBeLessThan(2);
    }
    await page.screenshot({ path: `${evidence}/library-${count}-1440.png` });
  });
}
test("search has a useful empty state and restores the collection", async ({ page, baseURL }) => {
  await libraryFixture(page, 20, baseURL!);
  await page.getByRole("searchbox", { name: "Search library" }).fill("No matching book");
  await expect(page.getByRole("heading", { name: "No books found", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(page.getByRole("link", { name: "Book 001", exact: true })).toBeVisible();
});
test("keyboard access can continue beyond the virtualized rows", async ({ page, baseURL }) => {
  await libraryFixture(page, 200, baseURL!);
  await page.getByRole("link", { name: "Book 001", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Book 200", exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Book 002", exact: true })).toBeFocused();
});
test("light theme and reduced motion retain the reading-room controls", async ({ page, baseURL }) => {
  await libraryFixture(page, 20, baseURL!, "light");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveClass(/light-theme/);
  const duration = await page.locator(".yomi-book-cover").first().evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(duration.split(",").every((item) => parseFloat(item) < .01)).toBe(true);
  await page.screenshot({ path: `${evidence}/library-light.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${evidence}/library-light-mobile.png` });
});
test("compact navigation keeps primary links wide and restores focus after dismissal", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await libraryFixture(page, 1, baseURL!);
  const nav = page.getByRole("navigation", { name: "Mobile navigation" });
  for (const name of ["Library", "Discover", "Updates", "Downloads"]) {
    const link = nav.getByRole("link", { name, exact: true });
    await expect(link).toBeVisible();
    expect((await link.boundingBox())?.width).toBeGreaterThanOrEqual(44);
  }
  await expect(nav.getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-current", "page");
  const more = nav.getByRole("button", { name: "More", exact: true });
  const dialog = page.getByRole("dialog", { name: "More destinations", exact: true });
  await more.press("Enter");
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  for (const name of ["History", "Settings"]) await expect(dialog.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Statistics", exact: true })).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("link", { name: "Settings", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.press("Enter");
  await dialog.getByRole("link", { name: "Settings", exact: true }).press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Appearance and theme", exact: true })).toBeVisible();
  await page.screenshot({ path: `${evidence}/settings-mobile.png` });
});

test("compact Library keeps Collection and Sort readable with 512 books and a long collection", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await libraryFixture(page, 512, baseURL!);
  const collections = page.getByRole("combobox", { name: "Collection", exact: true });
  const sort = page.getByRole("combobox", { name: "Sort library", exact: true });
  for (const trigger of [collections, sort]) {
    await expect(trigger).toBeVisible();
    const label = await trigger.locator("span").first().evaluate((span) => ({ width: span.clientWidth, content: span.scrollWidth }));
    expect(label.width).toBeGreaterThan(0);
    expect(label.content).toBeLessThanOrEqual(label.width + 1);
  }
  expect(await page.getByRole("link", { name: /^Book / }).count()).toBeLessThan(512);
  await collections.press("Enter");
  const menu = page.getByRole("listbox", { name: "Collection", exact: true });
  const reading = menu.getByRole("group", { name: "Reading status", exact: true });
  const saved = menu.getByRole("group", { name: "Saved books", exact: true });
  await expect(reading.getByRole("option", { name: "Reading", exact: true })).toBeVisible();
  await expect(saved.getByRole("option", { name: "Downloaded", exact: true })).toBeVisible();
  await expect(menu.getByRole("option", { name: /^(Reading status|Saved books)$/i })).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expect(reading.getByRole("option", { name: "Reading", exact: true })).toBeFocused();
  const last = page.getByRole("option", { name: longCollection, exact: true });
  await page.keyboard.press("End");
  await expect(last).toBeFocused();
  const popup = (await page.getByRole("listbox", { name: "Collection", exact: true }).boundingBox())!;
  expect(popup.x).toBeGreaterThanOrEqual(0);
  expect(popup.x + popup.width).toBeLessThanOrEqual(321);
  await page.keyboard.press("Enter");
  await expect(collections).toContainText(longCollection);
  await expect(collections).toBeFocused();
  await expect(page.getByRole("link", { name: "Book 001", exact: true })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search library" }).fill("Book 512");
  await expect(page.getByRole("link", { name: "Book 512", exact: true })).toBeVisible();

  await page.getByRole("searchbox", { name: "Search library" }).fill("");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByRole("button", { name: "List view", exact: true }).click();
  await page.keyboard.press("Escape");
  const lastBook = page.getByRole("link", { name: /^Book 512\b/ });
  await expect(lastBook.locator("img")).toHaveAttribute("loading", "lazy");
  await lastBook.scrollIntoViewIfNeeded();
  await expect(lastBook).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("desktop Library keeps its controls on screen and remembers the icon rail", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await libraryFixture(page, 200, baseURL!);
  await page.mouse.move(800, 580);
  await page.mouse.wheel(0, 1600);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(800);
  await expect(page.getByRole("searchbox", { name: "Search library" })).toBeInViewport();
  await expect(page.getByRole("combobox", { name: "Sort library" })).toBeInViewport();
  await expect(page.getByRole("combobox", { name: "Collection" })).toBeInViewport();
  const rail = page.locator(".yomi-sidebar");
  const toggle = rail.getByRole("button", { name: /sidebar$/ });
  const library = rail.getByRole("link", { name: "Library", exact: true });
  const history = rail.getByRole("link", { name: "History", exact: true });
  await expect(library).toHaveAttribute("aria-current", "page");
  for (const item of [
    library,
    rail.getByRole("link", { name: "Settings", exact: true }),
    rail.getByRole("switch", { name: "Incognito reading", exact: true }),
  ]) {
    await expect(item).toHaveCSS("font-size", "16px");
  }
  await expect(history).toHaveCSS("border-radius", "14px");
  await history.hover();
  await expect(history).not.toHaveCSS("box-shadow", "none");
  await expect(library).toHaveCSS("box-shadow", "none");
  await expect.poll(() => library.evaluate(element => getComputedStyle(element, "::before").height)).toBe("22px");
  const confirmMotion = async (from: number, to: number) => {
    const frames = await toggle.evaluate(async (button, target) => {
      const rail = button.closest("aside")!;
      const main = document.querySelector(".yomi-main")!;
      const measure = () => ({ width: rail.getBoundingClientRect().width, inset: parseFloat(getComputedStyle(main).paddingLeft) });
      const samples = [measure()];
      (button as HTMLButtonElement).click();
      for (let frame = 0; frame < 60 && samples.at(-1)!.width !== target; frame++) {
        await new Promise(requestAnimationFrame);
        samples.push(measure());
      }
      return samples;
    }, to);
    expect(frames[0].width).toBe(from);
    expect(frames.some(({ width }) => width > Math.min(from, to) && width < Math.max(from, to))).toBe(true);
    expect(frames.at(-1)?.width).toBe(to);
    for (const { width, inset } of frames) expect(Math.abs(width - inset)).toBeLessThan(1);
  };
  await confirmMotion(240, 70);
  await expect(rail.locator(".yomi-sidebar-companion")).toBeHidden();
  await expect(rail.getByRole("link", { name: "Statistics", exact: true })).toHaveCount(0);
  for (const height of [800, 600, 480, 420]) {
    await page.setViewportSize({ width: 1280, height });
    await expect.poll(() => rail.evaluate((element) => ({
      inline: element.scrollWidth - element.clientWidth,
      block: element.scrollHeight - element.clientHeight,
    }))).toEqual({ inline: 0, block: 0 });
    for (const name of ["Library", "Discover", "Updates", "Downloads", "History", "Settings"]) {
      await expect(rail.getByRole("link", { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
  }
  await page.setViewportSize({ width: 1280, height: 290 });
  const settings = rail.getByRole("link", { name: "Settings", exact: true });
  await settings.focus();
  await expect(settings).toBeInViewport({ ratio: 1 });
  expect(await rail.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute("aria-expanded", "false");
  await confirmMotion(70, 240);
  await expect(rail.locator(".yomi-sidebar-companion")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => rail.evaluate(element => parseFloat(getComputedStyle(element).transitionDuration))).toBeLessThan(0.01);
  await toggle.press("Enter");
  await expect(rail).toHaveCSS("width", "70px");
  await expect(toggle).toBeFocused();
});

test("sidebar icons respond to destination changes and respect reduced motion", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await libraryFixture(page, 8, baseURL!, "light");
  const navigation = page.getByRole("navigation", { name: "Primary navigation" });
  const link = (name: string) => navigation.getByRole("link", { name, exact: true });
  const glyph = (name: string) => link(name).locator("svg");
  await expect(glyph("Library")).toHaveCSS("animation-name", "none");
  await expect(glyph("Updates")).toHaveClass(/lucide-newspaper/);
  await expect(glyph("History")).toHaveClass(/lucide-history/);

  let previous = "Library";
  for (const destination of ["Updates", "History", "Discover", "Downloads", "Library"]) {
    await link(destination).click();
    await expect(link(destination)).toHaveAttribute("aria-current", "page");
    await expect(glyph(destination)).toHaveCSS("animation-name", "yomi-nav-icon-enter");
    await expect(glyph(previous)).toHaveCSS("animation-name", "yomi-nav-icon-leave");
    previous = destination;
  }

  await page.emulateMedia({ reducedMotion: "reduce" });
  await link("Updates").click();
  await expect(link("Updates")).toHaveAttribute("aria-current", "page");
  await expect(glyph("Updates")).toHaveCSS("animation-name", "none");

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("button", { name: "Appearance", exact: true }).click();
  await settings.getByRole("checkbox", { name: "Reduce motion", exact: true }).check();
  await settings.getByRole("button", { name: "Close", exact: true }).click();
  await link("History").click();
  await expect(link("History")).toHaveAttribute("aria-current", "page");
  await expect(glyph("History")).toHaveCSS("animation-name", "none");
  await link("Library").click();
  await link("Updates").hover();
  await page.locator(".yomi-sidebar").screenshot({ path: evidence + "/sidebar-rounded-light.png" });
});

test("custom tooltips follow mouse and keyboard without taking focus", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await libraryFixture(page, 8, baseURL!, "light");
  await expect(page.locator("#root [title]")).toHaveCount(0);

  const rail = page.locator(".yomi-sidebar");
  const history = rail.getByRole("link", { name: "History", exact: true });
  const tooltip = page.getByRole("tooltip");
  await history.hover();
  await expect(tooltip).toHaveText("History");
  const [triggerBox, tooltipBox] = await Promise.all([history.boundingBox(), tooltip.boundingBox()]);
  expect(tooltipBox!.x).toBeGreaterThanOrEqual(triggerBox!.x + triggerBox!.width - 1);
  await page.mouse.move(tooltipBox!.x + tooltipBox!.width / 2, tooltipBox!.y + tooltipBox!.height / 2, { steps: 8 });
  await expect(tooltip).toHaveText("History");
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);

  await page.mouse.move(800, 580);
  const collapse = rail.getByRole("button", { name: "Collapse sidebar", exact: true });
  await collapse.focus();
  await expect(tooltip).toHaveText("Collapse sidebar");
  await expect(collapse).toBeFocused();
  await expect(collapse).toHaveAttribute("aria-describedby", (await tooltip.getAttribute("id"))!);
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
  await expect(collapse).toBeFocused();
  await expect(collapse).not.toHaveAttribute("aria-describedby", /.+/);
  await page.keyboard.press("Enter");
  await expect(rail.getByRole("button", { name: "Expand sidebar", exact: true })).toBeFocused();
});

test("the Incognito notice fits the desktop content pane in both rail widths", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await libraryFixture(page, 40, baseURL!, "light");
  const rail = page.locator(".yomi-sidebar");
  const toolbar = page.locator(".yomi-library-tools");
  const notice = page.locator(".yomi-main > .yomi-incognito-banner");
  const switchControl = rail.getByRole("switch", { name: "Incognito reading", exact: true });
  await switchControl.click();
  await expect(notice).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 480, behavior: "instant" }));

  const verifyPlacement = async () => {
    const [railBox, noticeBox, toolbarBox] = await Promise.all([rail.boundingBox(), notice.boundingBox(), toolbar.boundingBox()]);
    expect(railBox!.y).toBe(0);
    expect(noticeBox!.y).toBe(0);
    expect(noticeBox!.x).toBeCloseTo(railBox!.x + railBox!.width, 0);
    expect(noticeBox!.x + noticeBox!.width).toBeCloseTo(await page.evaluate(() => document.documentElement.clientWidth), 0);
    expect(toolbarBox!.y).toBeCloseTo(noticeBox!.y + noticeBox!.height, 0);
  };
  await verifyPlacement();
  await rail.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await expect(rail).toHaveCSS("width", "70px");
  await verifyPlacement();
  await notice.getByRole("button", { name: "Turn off Incognito", exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(switchControl).toBeFocused();
  expect((await toolbar.boundingBox())!.y).toBe(0);
});

test("missing and failed covers use the branded cover while real art stays intact", async ({ page, baseURL }) => {
  await libraryFixture(page, 3, baseURL!, "dark", true);
  for (const name of ["Book 001", "Book 002"]) {
    const art = page.getByRole("link", { name, exact: true }).locator("img");
    await expect(art).toHaveAttribute("src", /identity\/missing-cover\.webp$/);
    await expect.poll(() => art.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
  await expect(page.getByRole("link", { name: "Book 003", exact: true }).locator("img")).toHaveAttribute("src", /demo\/moonlit-courier\.webp$/);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("button", { name: "Appearance", exact: true }).click();
  await settings.getByRole("button", { name: "Sakura", exact: true }).click();

  for (const appearance of ["Dark", "Light"]) {
    await settings.getByRole("button", { name: appearance, exact: true }).click();
    for (const name of ["Book 001", "Book 002"]) {
      const art = page.locator(".yomi-book-grid").locator(`a[aria-label="${name}"] img`);
      await expect(art).toHaveAttribute("src", /identity\/missing-cover-sakura\.webp$/);
      await expect.poll(() => art.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    }
  }
  await settings.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("link", { name: "Book 003", exact: true }).locator("img")).toHaveAttribute("src", /demo\/moonlit-courier\.webp$/);
  await expect(page.getByText("Ready to read", { exact: true })).toHaveCount(0);
});

test("cold loading shows Yomikura artwork without motion when reduced motion is enabled", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let unblock = () => {};
  const resume = new Promise<void>(resolve => { unblock = resolve; });
  await page.route(/\/assets\/[^/]+\.js$/, async (route) => {
    await resume;
    await route.continue();
  });
  try {
    await page.goto("/library", { waitUntil: "commit" });
    const art = page.getByRole("status", { name: "Loading Yomikura", exact: true }).locator("img");
    await expect(art).toBeVisible();
    await expect(art).toHaveCSS("animation-name", "none");
  } finally { unblock(); }
});

test("Library toolbar groups actions, restores focus and respects reduced motion", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await libraryFixture(page, 40, baseURL!);
  const filter = page.getByRole("button", { name: "Filters", exact: true });
  const panel = page.getByRole("region", { name: "Filters", exact: true });
  await filter.press("Enter");
  await expect(panel).toBeFocused();
  await expect.poll(() => panel.evaluate(element => parseFloat(getComputedStyle(element).transitionDuration))).toBeGreaterThan(0.1);
  await panel.getByRole("button", { name: "Read status: Unread", exact: true }).click();
  await expect(filter).toHaveAttribute("aria-expanded", "true");
  await expect(panel.getByRole("button", { name: "Read status: Unread", exact: true })).toHaveAttribute("aria-pressed", "true");
  const activeFilter = panel.getByRole("button", { name: "Read status: Unread", exact: true });
  await expect.poll(() => activeFilter.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
  const genre = panel.getByRole("combobox", { name: "Genre", exact: true });
  await genre.press("Enter");
  await expect(page.getByRole("listbox", { name: "Genre", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(genre).toBeFocused();
  await expect(filter).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(filter).toBeFocused();
  await expect(panel).toBeHidden();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await filter.click();
  await expect.poll(() => panel.evaluate(element => parseFloat(getComputedStyle(element).transitionDuration))).toBeLessThan(0.01);
  await page.keyboard.press("Escape");
  const search = page.getByRole("searchbox", { name: "Search library" });
  await search.fill("Nightfold Studio");
  await expect(page.getByRole("link", { name: "Book 020", exact: true })).toBeVisible();
  const actions = page.getByRole("button", { name: "Library actions", exact: true });
  await actions.click();
  await page.getByRole("button", { name: "Surprise me", exact: true }).click();
  await expect(page).toHaveURL(/\/manga\/20$/);
});

test("Library menus keep page geometry stable with classic scrollbars", async ({ baseURL }, testInfo) => {
  const { launchOptions, channel } = testInfo.project.use;
  const browser = await chromium.launch({
    ...launchOptions,
    channel,
    ignoreDefaultArgs: ["--hide-scrollbars"],
    args: [...(launchOptions?.args ?? []), "--disable-features=OverlayScrollbar,FluentOverlayScrollbars"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 660 }, reducedMotion: "reduce" });
    await libraryFixture(page, 40, baseURL!);
    const glass = page.locator(".yomi-library-tools");
    const appearance = () => glass.evaluate(element => {
      const style = getComputedStyle(element, "::before");
      return { border: style.borderBottomColor, shadow: style.boxShadow, filter: style.backdropFilter };
    });
    await expect.poll(appearance).toMatchObject({ border: "rgba(0, 0, 0, 0)", shadow: "none", filter: "blur(14px) saturate(1.4)" });
    await page.evaluate(() => window.scrollTo({ top: 320, behavior: "instant" }));
    await expect(glass).toHaveAttribute("data-scrolled", "");
    await expect.poll(async () => (await appearance()).shadow).not.toBe("none");
    await expect.poll(async () => (await appearance()).border).not.toBe("rgba(0, 0, 0, 0)");
    const libraryGeometry = () => page.evaluate(() => {
      const box = (selector: string) => {
        const { x, y, width } = document.querySelector(selector)!.getBoundingClientRect();
        return { x, y, width };
      };
      return { scroll: window.scrollY, toolbar: box(".yomi-shelf-controls"), grid: box(".yomi-book-grid") };
    });
    const baseline = await libraryGeometry();
    expect(baseline.scroll).toBeGreaterThan(0);
    const toolbarBox = (await glass.boundingBox())!;
    expect(toolbarBox.y).toBe(0);
    expect(toolbarBox.x).toBeCloseTo(await page.locator(".yomi-sidebar").evaluate(rail => rail.getBoundingClientRect().right), 0);
    expect(toolbarBox.x + toolbarBox.width).toBeCloseTo(await page.evaluate(() => document.documentElement.clientWidth), 0);

    for (const name of ["Sort library", "Collection", "Filters", "Display", "Library actions"]) {
      const isSelect = name === "Sort library" || name === "Collection";
      const trigger = page.getByRole(isSelect ? "combobox" : "button", { name, exact: true });
      await trigger.click();
      const panel = page.getByRole(isSelect ? "listbox" : "region", { name, exact: true });
      await expect(panel).toBeVisible();
      await expect.poll(libraryGeometry).toEqual(baseline);
      if (name === "Filters") {
        for (const field of ["Genre", "Source", "Tracking status"]) {
          await panel.getByRole("combobox", { name: field, exact: true }).click();
          await expect(page.getByRole("listbox", { name: field, exact: true })).toBeVisible();
          await expect.poll(libraryGeometry).toEqual(baseline);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("listbox", { name: field, exact: true })).toBeHidden();
          await expect(panel).toBeVisible();
        }
      }
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect.poll(libraryGeometry).toEqual(baseline);
    }

    await page.getByRole("link", { name: "Settings", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await expect(settings).toBeVisible();
    const settingsGeometry = await libraryGeometry();
    await settings.getByRole("combobox", { name: "Language", exact: true }).click();
    await expect(page.getByRole("listbox", { name: "Language", exact: true })).toBeVisible();
    await expect.poll(libraryGeometry).toEqual(settingsGeometry);
    await page.keyboard.press("Escape");
    await expect(settings).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await expect.poll(libraryGeometry).toEqual(baseline);
  } finally {
    await browser.close();
  }
});

test("Library glass spans ultrawide and phone viewports while controls align with books", async ({ page, baseURL }) => {
  await libraryFixture(page, 40, baseURL!);
  const glass = page.locator(".yomi-library-tools");
  const controls = page.locator(".yomi-shelf-controls");
  const grid = page.locator(".yomi-book-grid");

  for (const width of [2200, 390]) {
    await page.setViewportSize({ width, height: 720 });
    await page.evaluate(() => window.scrollTo({ top: 320, behavior: "instant" }));
    await expect.poll(async () => (await glass.boundingBox())?.y).toBe(0);
    const pane = await page.locator(".yomi-library-page").boundingBox();
    const toolbar = (await glass.boundingBox())!;
    const books = (await grid.boundingBox())!;
    const content = (await controls.boundingBox())!;
    expect(toolbar.y).toBe(0);
    expect(toolbar.x).toBe(pane?.x);
    expect(toolbar.width).toBe(pane?.width);
    expect(content.x).toBe(books.x);
    expect(content.width).toBe(books.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }

  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const filters = page.getByRole("region", { name: "Filters", exact: true });
  await expect(filters).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(glass).not.toHaveAttribute("data-scrolled", "");
});

test("collection arrows, direct selection and finder keep the active shelf centered",async ({page,baseURL})=>{
  await libraryFixture(page,512,baseURL!);
  const rail=page.getByRole("group",{name:"Library views"});
  const centered=async(name:string)=>{
    const tab=rail.getByRole("button",{name,exact:true});
    await expect(tab).toHaveAttribute("aria-pressed","true");
    await expect.poll(()=>tab.evaluate(el=>{
      const r=el.getBoundingClientRect(), box=el.closest(".collection-strip")!.getBoundingClientRect();
      return Math.abs(r.left+r.width/2-box.left-box.width/2);
    })).toBeLessThan(1.5);
  };
  await centered("All");
  await page.getByRole("button",{name:"Next collection",exact:true}).click();
  await centered("Collection 0");
  await expect(page.locator(".yomi-book")).toHaveCount(0);
  await page.getByRole("button",{name:"Previous collection",exact:true}).click();
  await centered("All");
  await rail.getByRole("button",{name:"Collection 1",exact:true}).click();
  await centered("Collection 1");
  await page.getByRole("combobox",{name:"Collection",exact:true}).click();
  const find=page.getByRole("searchbox",{name:"Find a collection"});
  await find.fill("weekend");
  await expect(page.getByRole("option",{name:longCollection})).toContainText("512");
  await find.press("Enter");
  await expect(page.getByRole("dialog", {name:"Collections"})).toHaveCount(0);
  await expect(page.getByRole("combobox",{name:"Collection",exact:true})).toBeFocused();
  await centered(longCollection);
  await expect(page.locator(".yomi-book").first()).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await centered(longCollection);
  await expect(rail).toHaveCSS("scrollbar-width","none");
  await page.emulateMedia({reducedMotion:"reduce"});
  await rail.getByRole("button",{name:longCollection}).press("ArrowLeft");
  await centered("Collection 54");
  await page.getByRole("combobox", {name:"Collection", exact:true}).click();
  await expect(page.getByRole("option",{name:"Collection 54",exact:true})).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog",{name:"Collections"})).toHaveCount(0);
});
