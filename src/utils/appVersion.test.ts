import { expect, it } from "vitest";
import { resolveReleaseChannel } from "./appVersion";

it.each([
  ["stable", "stable"], ["preview", "preview"], [undefined, "development"], ["unrecognized", "development"],
])("labels the build from its declared channel (%s)", (channel, label) => {
  expect(resolveReleaseChannel(channel)).toBe(label);
});
