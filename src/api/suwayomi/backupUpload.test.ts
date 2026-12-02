import { describe, expect, it, vi } from "vitest";
import { stripIgnoredCharacters } from "graphql";
import { restoreBackupUpload, validateBackupUpload } from "./backupUpload";

describe("Suwayomi backup upload contract", () => {
  it("places the upload in a top-level variable supported by the server parser", async () => {
    const file = new File([new Uint8Array([0x1f, 0x8b])], "fixture.tachibk");
    const request = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ data: { restoreBackup: { id: "job" } } })));
    expect((await restoreBackupUpload("http://localhost:4567/api/graphql", file, request)).id).toBe("job");
    const body = request.mock.calls[0][1]!.body as FormData;
    const operations = JSON.parse(body.get("operations") as string);
    expect(operations.variables).toEqual({ backup: null });
    const query = stripIgnoredCharacters(operations.query);
    expect(query).toContain("$backup:Upload!");
    expect(query).toContain("input:{backup:$backup flags:$flags}");
    expect(JSON.parse(body.get("map") as string)).toEqual({ "0": ["variables.backup"] });
    const uploaded = body.get("0") as File;
    expect(uploaded.name).toBe(file.name);
    expect(new Uint8Array(await uploaded.arrayBuffer())).toEqual(new Uint8Array(await file.arrayBuffer()));
  });

  it("includes false flags so excluded sections do not fall back to server defaults", async () => {
    const flags = { includeManga: false, includeCategories: true, includeChapters: false,
      includeHistory: false, includeTracking: false, includeClientData: false, includeServerSettings: false };
    const file = new File(["fixture"], "fixture.tachibk");
    const request = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ data: { restoreBackup: { id: "job" } } })));
    await restoreBackupUpload("http://localhost/api/graphql", file, request, flags);
    const form = request.mock.calls[0][1]!.body as FormData;
    expect(JSON.parse(form.get("operations") as string).variables).toEqual({ backup: null, flags });
    expect(JSON.parse(form.get("map") as string)).toEqual({ "0": ["variables.backup"] });
  });

  it("requires a restore job ID and preserves a server-reported upload failure", async () => {
    const file = new File(["fixture"], "fixture.tachibk");
    await expect(restoreBackupUpload("http://localhost/api/graphql", file, async () => new Response(JSON.stringify({ data: { restoreBackup: {} } })))).rejects.toThrow("job ID");
    await expect(restoreBackupUpload("http://localhost/api/graphql", file, async () => new Response(JSON.stringify({ errors: [{ message: "Upload rejected" }] })))).rejects.toThrow("Upload rejected");
  });

  it("preflights with a query that reports dependencies without requesting a restore", async () => {
    const file = new File(["fixture"], "fixture.tachibk");
    const data = { missingSources: [{ name: "Test catalog" }], missingTrackers: [] };
    const request = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ data: { validateBackup: data } })));
    await expect(validateBackupUpload("http://localhost/api/graphql", file, request)).resolves.toEqual(data);
    const options = request.mock.calls[0][1]!;
    const form = options.body as FormData;
    expect(options.redirect).toBe("error");
    expect(JSON.parse(form.get("operations") as string)).toMatchObject({ variables: { backup: null } });
    expect(JSON.parse(form.get("operations") as string).query).toContain("query ValidateBackup");
    expect(JSON.parse(form.get("map") as string)).toEqual({ "0": ["variables.backup"] });
  });

  it("requires a confirmed validation result", async () => {
    const file = new File(["fixture"], "fixture.tachibk");
    await expect(validateBackupUpload("http://localhost/api/graphql", file,
      async () => new Response(JSON.stringify({ data: { validateBackup: { missingSources: [] } } })),
    )).rejects.toThrow("did not confirm backup validation");
    await expect(validateBackupUpload("http://localhost/api/graphql", file,
      async () => new Response(JSON.stringify({ errors: [{ message: "Invalid backup" }] })),
    )).rejects.toThrow("could not validate");
  });
});
