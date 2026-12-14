import { expect, test } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";

test("hosted setup suggests only this origin and waits for consent before binding the library", async ({ page, baseURL }) => {
  const operations: string[] = [];
  const origin = new URL(baseURL!).origin;
  await page.context().addCookies([{ name: "fixture", value: "reader", url: origin }]);
  await page.route("**/api/graphql", async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== origin) return route.abort();
    const { query, operationName, variables } = request.postDataJSON();
    const name = operationName || /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    operations.push(name);
    if (name === "DetectHostedLibrary") {
      expect(await request.headerValue("cookie")).toBeNull();
      expect(await request.headerValue("authorization")).toBeNull();
      expect(await request.headerValue("referer")).toBeNull();
      return route.fulfill({ json: { data: { aboutServer: { name: "Suwayomi-Server", version: "2.4.2373" } } } });
    }
    const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name];
    return route.fulfill({ json: { data: method ? await method(variables ?? {}) : { __typename: "Query" } } });
  });
  await page.goto("/library");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByLabel("Server address")).toHaveValue(origin);
  await expect(page.getByText("Suwayomi detected at this address")).toBeVisible();
  expect(operations).toEqual(["DetectHostedLibrary"]);
  await page.getByRole("button", { name: "Connect to library" }).click();
  await expect(page.getByRole("heading", { name: "You’re all set." })).toBeVisible();
  expect(operations.filter(name => name === "ConnectionTest")).toHaveLength(2);
  await page.getByRole("button", { name: "Change appearance" }).click();
  await page.getByRole("button", { name: /Forest/ }).click();
  await page.getByRole("button", { name: "Back to summary" }).click();
  await expect(page.locator(".room-summary")).toContainText("Forest");
  await page.getByRole("button", { name: "Open my reading room" }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
});

test("late detection cannot replace a typed address", async ({ page, baseURL }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const origin = new URL(baseURL!).origin;
  await page.route("**/api/graphql", async route => {
    if (new URL(route.request().url()).origin !== origin) return route.abort();
    await gate;
    await route.fulfill({ json: { data: { aboutServer: { name: "Suwayomi-Server", version: "2.4.2373" } } } });
  });
  await page.goto("/library");
  const detected = page.waitForRequest(origin + "/api/graphql");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const request = await detected;
  const address = page.getByLabel("Server address");
  await address.fill("https://example.org/library");
  release();
  await request.response();
  await expect(address).toHaveValue("https://example.org/library");
  await expect(page.getByRole("button", { name: "Connect to library" })).toBeDisabled();
});

test("hosted setup leaves a different GraphQL service unselected", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route("**/api/graphql", async route => {
    if (new URL(route.request().url()).origin !== origin) return route.abort();
    await route.fulfill({ json: { data: { __typename: "Query", aboutServer: { name: "Other", version: "1" } } } });
  });
  await page.goto("/library");
  const response = page.waitForResponse(origin + "/api/graphql");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await (await response).finished();
  await expect(page.getByLabel("Server address")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Connect to library" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "View setup guide" })).toBeVisible();
});
