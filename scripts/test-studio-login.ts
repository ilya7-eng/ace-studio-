import { strict as assert } from "node:assert";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runTest } from "./auth";

const appUrl = process.env.APP_URL || "http://localhost:4173";
const convexUrl = process.env.STUDIO_CONVEX_URL || process.env.VITE_CONVEX_URL;
const evidence = process.env.STUDIO_EVIDENCE_DIR || "tmp/studio-login";
if (!convexUrl)
  throw new Error("STUDIO_CONVEX_URL or VITE_CONVEX_URL is required");

await runTest("Ace Studio sign-in and shared Library", async helper => {
  await mkdir(evidence, { recursive: true });
  const anonymous = await helper.browser.newContext();
  try {
    const page = await anonymous.newPage();
    await page.goto(`${appUrl}/library`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Sign in with Viktor/ }).waitFor();
    assert(
      !(await page
        .getByRole("heading", { name: "Library", exact: true })
        .count()),
    );
    assert(!(await page.locator("#video-prompt").count()));
    await page.screenshot({
      path: join(evidence, "signed-out-page.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: join(evidence, "signed-out-phone.png"),
      fullPage: true,
    });

    const denials = [];
    for (const [type, path, args] of [
      ["query", "jobs:list", { limit: 200 }],
      ["mutation", "jobs:generateUploadUrl", {}],
      [
        "mutation",
        "jobs:createVideo",
        {
          prompt: "Access denial probe, must never render",
          format: "draft",
          seconds: 3,
          realism: false,
          coach: false,
        },
      ],
      ["action", "viktorMembership:recheck", {}],
    ] as const) {
      const response = await anonymous.request.post(
        `${convexUrl}/api/${type}`,
        {
          data: { path, args, format: "json" },
        },
      );
      const body = await response.json();
      assert.equal(
        body.status,
        "error",
        `${path} unexpectedly admitted an anonymous caller`,
      );
      assert.match(body.errorMessage || "", /Not authenticated/);
      denials.push({
        path,
        status: response.status(),
        result: body.status,
        message: "Not authenticated",
      });
    }
    await writeFile(
      join(evidence, "anonymous-backend-denials.json"),
      JSON.stringify(denials, null, 2),
    );
  } finally {
    await anonymous.close();
  }

  await helper.goto("/library");
  await helper.page
    .getByRole("heading", { name: "Library", exact: true })
    .waitFor({ timeout: 30000 });
  const token = await helper.page.evaluate(() => {
    const key = Object.keys(localStorage).find(name =>
      name.startsWith("__convexAuthJWT"),
    );
    return key ? localStorage.getItem(key) : null;
  });
  assert(token, "Authenticated browser has no Convex JWT");
  const inventory: Record<string, string[]> = {};
  for (const [name, path, args] of [
    ["jobs", "jobs:list", { limit: 200 }],
    ["storyboards", "storyboards:list", {}],
  ] as const) {
    const response = await helper.page.request.post(`${convexUrl}/api/query`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { path, args, format: "json" },
    });
    const body = await response.json();
    assert.equal(body.status, "success", `${path} denied the allowed account`);
    inventory[name] = body.value.map((row: { _id: string }) => row._id).sort();
  }
  if (process.env.STUDIO_EXPECTED_JOBS) {
    assert.deepEqual(
      inventory.jobs,
      JSON.parse(process.env.STUDIO_EXPECTED_JOBS).sort(),
    );
  }
  if (process.env.STUDIO_EXPECTED_STORYBOARDS) {
    assert.deepEqual(
      inventory.storyboards,
      JSON.parse(process.env.STUDIO_EXPECTED_STORYBOARDS).sort(),
    );
  }
  await writeFile(
    join(evidence, "allowed-library-ids.json"),
    JSON.stringify(inventory, null, 2),
  );
  await helper.page.screenshot({
    path: join(evidence, "allowed-shared-library.png"),
    fullPage: true,
  });
  console.log(
    `Verified shared Library: ${inventory.jobs.length} existing jobs, ${inventory.storyboards.length} existing storyboards. No render was started.`,
  );
});
