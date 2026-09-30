import { expect, test } from "./helpers/fixtures";
import { gotoOk } from "./helpers/assertions";
import {
  ensureClientReportScenario,
  type ClientReportScenario,
} from "./helpers/client-report";

const TEXTS = {
  reportItems: [
    /Limpieza de la piscina|Pool cleaning/,
    /Nivelación química del agua|Water chemistry balancing/,
    /Revisión y mantenimiento de equipos|Pool equipment inspection/,
    /Limpieza del filtro|Filter cleaning/,
  ],
  completedTime: /12:31/,
  anyTime: /\d{1,2}:\d{2}/,
  filterCleaned: /Se limpió el filtro en esta visita|The filter was cleaned on this visit/,
  fixPackages: /Corregir paquetes|Fix packages/,
  packagesFixed: /ya tienen el paquete contratado|now have the package contracted/,
} as const;

let scenario: ClientReportScenario;

test.beforeAll(async () => {
  scenario = await ensureClientReportScenario();
});

test.describe("client service report", () => {
  test.use({ role: "CUSTOMER" });

  test("a completed service shows the four points, the real time and the contracted package", async ({
    page,
  }) => {
    await gotoOk(page, `/client/jobs/${scenario.completedJobId}`);

    const report = page.getByTestId("client-service-report");
    await expect(report).toBeVisible();
    for (const item of TEXTS.reportItems) {
      await expect(report).toContainText(item);
    }
    const main = page.locator("main");
    await expect(main).toContainText(TEXTS.completedTime);
    // El trabajo lleva otro paquete: el cliente ve el que contrató.
    await expect(main).toContainText(scenario.contractedTierName);
  });

  test("a scheduled service shows the date without a time and no report", async ({
    page,
    seedJobId,
  }) => {
    await gotoOk(page, `/client/jobs/${seedJobId}`);

    await expect(page.getByTestId("client-service-report")).toHaveCount(0);
    const summary = page.locator("main section").first();
    await expect(summary).toContainText(scenario.contractedTierName);
    await expect(summary).not.toContainText(TEXTS.anyTime);
  });
});

test.describe("technician job form", () => {
  test.use({ role: "TECH" });

  test("offers the filter cleaning checkbox, unchecked by default", async ({
    page,
    seedJobId,
  }) => {
    await gotoOk(page, `/tech/jobs/${seedJobId}`);

    const option = page.getByTestId("tech-filter-cleaned");
    await expect(option).toContainText(TEXTS.filterCleaned);
    await expect(option.getByRole("checkbox")).not.toBeChecked();
  });
});

test.describe("admin package sync", () => {
  test.use({ role: "ADMIN" });

  test("fixes the jobs whose package differs from the contracted one", async ({ page }) => {
    // El aviso vive en la pestaña "Paquetes" de Ajustes.
    await gotoOk(page, "/admin/settings?tab=tiers");

    const card = page.getByTestId("service-tier-sync");
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: TEXTS.fixPackages }).click();

    await expect(page.getByText(TEXTS.packagesFixed)).toBeVisible();
    await expect(card).toHaveCount(0);
  });
});
